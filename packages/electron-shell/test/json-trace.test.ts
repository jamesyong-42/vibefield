import { describe, expect, it } from "vitest";
import { startJsonTrace, type TraceDebugger, type TraceSink } from "../src/testing/json-trace";

// The lab's JSON trace, recorded through Chromium's DevTools protocol since Electron 45's `contentTracing` writes
// no JSON. Driven with a fake debugger: the commands in their order, the stream read in pieces to the file, the
// debugger given back only when it was taken here, and every way Chromium can answer that is not a JSON stream.

type Listener = (event: unknown, method: string, params: unknown) => void;

class FakeDebugger implements TraceDebugger {
  attached: boolean;
  calls: Array<{ method: string; params: unknown }> = [];
  attaches: Array<string | undefined> = [];
  detaches = 0;
  listeners: Listener[] = [];
  /** the pieces `IO.read` hands back, in order */
  pieces: Array<{ data: string; eof?: boolean; base64Encoded?: boolean }> = [];
  /** what `Tracing.end` makes Chromium say; null says nothing */
  complete: Record<string, unknown> | null = {
    stream: "7",
    traceFormat: "json",
    streamCompression: "none",
    dataLossOccurred: false,
  };
  failStart = false;

  constructor(attached = false) {
    this.attached = attached;
  }
  isAttached = (): boolean => this.attached;
  attach = (version?: string): void => {
    this.attaches.push(version);
    this.attached = true;
  };
  detach = (): void => {
    this.detaches++;
    this.attached = false;
  };
  on = (_event: "message", listener: Listener): void => {
    this.listeners.push(listener);
  };
  removeListener = (_event: "message", listener: Listener): void => {
    this.listeners = this.listeners.filter((entry) => entry !== listener);
  };
  sendCommand = async (method: string, params?: unknown): Promise<unknown> => {
    this.calls.push({ method, params });
    if (method === "Tracing.start" && this.failStart) throw new Error("tracing is busy");
    if (method === "Tracing.end" && this.complete !== null) {
      for (const listener of [...this.listeners]) {
        listener({}, "Tracing.tracingComplete", this.complete);
      }
    }
    if (method === "IO.read") return this.pieces.shift() ?? { data: "", eof: true };
    return {};
  };
}

class MemorySink implements TraceSink {
  files = new Map<string, { pieces: Array<string | Uint8Array>; closed: boolean }>();
  open(path: string) {
    const file = { pieces: [] as Array<string | Uint8Array>, closed: false };
    this.files.set(path, file);
    return {
      write: (piece: string | Uint8Array) => {
        file.pieces.push(piece);
      },
      close: () => {
        file.closed = true;
      },
    };
  }
  text(path: string): string {
    return (this.files.get(path)?.pieces ?? [])
      .map((piece) => (typeof piece === "string" ? piece : Buffer.from(piece).toString("utf8")))
      .join("");
  }
}

const CATEGORIES = ["input", "latencyInfo"];

describe("startJsonTrace", () => {
  it("records the categories asked and no others, as a JSON stream, on a debugger it attaches", async () => {
    const dbg = new FakeDebugger();
    await startJsonTrace(dbg, CATEGORIES, { sink: new MemorySink() });
    expect(dbg.attaches).toEqual(["1.3"]);
    expect(dbg.calls).toEqual([
      {
        method: "Tracing.start",
        params: {
          transferMode: "ReturnAsStream",
          streamFormat: "json",
          traceConfig: { includedCategories: ["input", "latencyInfo"] },
        },
      },
    ]);
  });

  it("reads the stream in pieces into the file, plain and base64, and gives the debugger back", async () => {
    const dbg = new FakeDebugger();
    const sink = new MemorySink();
    dbg.pieces = [
      { data: '{"traceEvents":[' },
      { data: Buffer.from('{"name":"é"}').toString("base64"), base64Encoded: true },
      { data: "" },
      { data: "]}", eof: true },
    ];
    const recording = await startJsonTrace(dbg, CATEGORIES, { sink, readBytes: 64 });
    const saved = await recording.stop("/run/trace.json");
    expect(sink.text("/run/trace.json")).toBe('{"traceEvents":[{"name":"é"}]}');
    expect(JSON.parse(sink.text("/run/trace.json"))).toEqual({ traceEvents: [{ name: "é" }] });
    // bytes as written: the é is two
    expect(saved).toEqual({
      path: "/run/trace.json",
      bytes: Buffer.byteLength('{"traceEvents":[{"name":"é"}]}'),
      dataLossOccurred: false,
    });
    expect(sink.files.get("/run/trace.json")?.closed).toBe(true);
    expect(dbg.calls.map((call) => call.method)).toEqual([
      "Tracing.start",
      "Tracing.end",
      "IO.read",
      "IO.read",
      "IO.read",
      "IO.read",
      "IO.close",
    ]);
    expect(dbg.calls[2]?.params).toEqual({ handle: "7", size: 64 });
    expect(dbg.calls.at(-1)?.params).toEqual({ handle: "7" });
    expect(dbg.detaches).toBe(1);
    expect(dbg.listeners).toEqual([]);
  });

  it("says when Chromium dropped events", async () => {
    const dbg = new FakeDebugger();
    dbg.complete = { stream: "1", traceFormat: "json", dataLossOccurred: true };
    dbg.pieces = [{ data: "{}", eof: true }];
    const recording = await startJsonTrace(dbg, CATEGORIES, { sink: new MemorySink() });
    await expect(recording.stop("/t.json")).resolves.toMatchObject({ dataLossOccurred: true });
  });

  it("uses a debugger already attached as it stands, and leaves it attached", async () => {
    const dbg = new FakeDebugger(true);
    dbg.pieces = [{ data: "{}", eof: true }];
    const recording = await startJsonTrace(dbg, CATEGORIES, { sink: new MemorySink() });
    await recording.stop("/t.json");
    expect(dbg.attaches).toEqual([]);
    expect(dbg.detaches).toBe(0);
    expect(dbg.attached).toBe(true);
    expect(dbg.listeners).toEqual([]);
  });

  it("gives the debugger back when the recording will not start", async () => {
    const dbg = new FakeDebugger();
    dbg.failStart = true;
    await expect(startJsonTrace(dbg, CATEGORIES, { sink: new MemorySink() })).rejects.toThrow(
      /tracing is busy/,
    );
    expect(dbg.detaches).toBe(1);
    expect(dbg.listeners).toEqual([]);
  });

  it("refuses what is not an uncompressed JSON stream, writing no file", async () => {
    const answers: Array<[Record<string, unknown>, RegExp]> = [
      [{ dataLossOccurred: false }, /handed back no stream/],
      [{ stream: "1", traceFormat: "proto" }, /came back as proto, not json/],
      [{ stream: "1", traceFormat: "json", streamCompression: "gzip" }, /compressed \(gzip\)/],
    ];
    for (const [complete, words] of answers) {
      const dbg = new FakeDebugger();
      const sink = new MemorySink();
      dbg.complete = complete;
      const recording = await startJsonTrace(dbg, CATEGORIES, { sink });
      await expect(recording.stop("/t.json")).rejects.toThrow(words);
      expect(sink.files.size).toBe(0);
      expect(dbg.detaches).toBe(1);
    }
  });

  it("closes the file and the stream when a read fails", async () => {
    const dbg = new FakeDebugger();
    const sink = new MemorySink();
    dbg.pieces = [{ data: "{" }, { data: 7 as unknown as string }];
    const recording = await startJsonTrace(dbg, CATEGORIES, { sink });
    await expect(recording.stop("/t.json")).rejects.toThrow(/answered with no data/);
    expect(sink.files.get("/t.json")?.closed).toBe(true);
    expect(dbg.calls.at(-1)?.method).toBe("IO.close");
    expect(dbg.detaches).toBe(1);
  });

  it("waits a bounded time for Chromium to say the recording is complete, and stops once", async () => {
    const dbg = new FakeDebugger();
    dbg.complete = null;
    let fire: (() => void) | undefined;
    const cleared: unknown[] = [];
    const recording = await startJsonTrace(dbg, CATEGORIES, {
      sink: new MemorySink(),
      completeWithinMs: 5_000,
      setTimer: (fn, ms) => {
        expect(ms).toBe(5_000);
        fire = fn;
        return "timer";
      },
      clearTimer: (timer) => cleared.push(timer),
    });
    const stopping = recording.stop("/t.json");
    await expect(Promise.race([stopping, Promise.resolve("still waiting")])).resolves.toBe(
      "still waiting",
    );
    // the fake's `sendCommand` settles a tick later than this race, so the timer is armed after it
    await new Promise((resolve) => setImmediate(resolve));
    fire?.();
    await expect(stopping).rejects.toThrow(/did not say the trace is complete within 5000 ms/);
    expect(cleared).toEqual(["timer"]);
    expect(dbg.detaches).toBe(1);
    await expect(recording.stop("/t.json")).rejects.toThrow(/already stopped/);
  });
});
