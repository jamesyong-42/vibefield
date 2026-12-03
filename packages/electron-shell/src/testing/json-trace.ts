import { closeSync, openSync, writeSync } from "node:fs";

// THE JSON TRACE, RECORDED THROUGH CHROMIUM'S OWN DEVTOOLS PROTOCOL (the Electron 45 upgrade, 2026-12-02).
//
// Electron's `contentTracing` wrote Chromium's JSON trace through Electron 43. From Electron 45 it writes Perfetto's
// protobuf and no JSON. The terminal lab's reducer (`@vibefield/terminal-perf/trace-analysis`) reads JSON events:
// async begin/end pairs matched by their process and id. So the lab records through `Tracing.start` on its window's
// debugger, which still serves them.
//
// Measured on Electron 45.5.0 (Chromium 156.0.8078.109), an offscreen page with keys sent to it: one recording
// started on the page's debugger holds every process (four), with the browser's `InputLatency::RawKeyDown`, `::Char`
// and `::KeyUp` pairs, `EventLatency`, `PipelineReporter` and `LatencyInfo.Flow`. The stream is
// `{"traceEvents":[…],"metadata":{…}}`, not compressed, which the lab's driver already reads.
//
// The lab's own run on the pin, Electron 45.6.0 (2026-12-03, `echo-probe` traced, one 4 s arm, 12 probe keys):
// 679,938 events in 118 MB, no event dropped, and the reducer read its five rows (`InputLatency::RawKeyDown` 13
// pairs, p50 23.3 ms). Main's lab on 43.1.1 the same minute, through `contentTracing`: 680,873 events, the same
// rows (13 pairs, p50 22.5 ms).
//
// `ReturnAsStream`: Chromium keeps the recording and hands back a stream, read here in pieces straight into the
// file. A keystroke trace of a ten-second run is about 190 MB, and it never stands in main's memory.

/** The part of Electron's `webContents.debugger` used here (electron.d.ts, `Debugger`). */
export interface TraceDebugger {
  isAttached(): boolean;
  attach(protocolVersion?: string): void;
  detach(): void;
  sendCommand(method: string, commandParams?: unknown): Promise<unknown>;
  on(
    event: "message",
    listener: (event: unknown, method: string, params: unknown) => void,
  ): unknown;
  removeListener(
    event: "message",
    listener: (event: unknown, method: string, params: unknown) => void,
  ): unknown;
}

/** Where the recording is written, a piece at a time. */
export interface TraceSink {
  open(path: string): { write(piece: string | Uint8Array): void; close(): void };
}

export interface JsonTraceSaved {
  readonly path: string;
  readonly bytes: number;
  /** Chromium's own word: the buffer filled and events were dropped. A reduced trace then undercounts. */
  readonly dataLossOccurred: boolean;
}

export interface JsonTraceRecording {
  /** Ends the recording and writes it whole to `path`. Once: a second call rejects. */
  stop(path: string): Promise<JsonTraceSaved>;
}

export interface JsonTraceOptions {
  readonly sink?: TraceSink;
  /** how long Chromium may take to say the recording is complete after it is ended */
  readonly completeWithinMs?: number;
  /** the size asked of each read of the stream */
  readonly readBytes?: number;
  readonly setTimer?: (fn: () => void, ms: number) => unknown;
  readonly clearTimer?: (timer: unknown) => void;
}

const fileSink: TraceSink = {
  open(path) {
    const fd = openSync(path, "w");
    return {
      write: (piece) => {
        if (typeof piece === "string") writeSync(fd, piece);
        else writeSync(fd, piece);
      },
      close: () => closeSync(fd),
    };
  },
};

const PROTOCOL_VERSION = "1.3";
const COMPLETE_WITHIN_MS = 120_000;
const READ_BYTES = 1024 * 1024;

interface TracingComplete {
  dataLossOccurred?: unknown;
  stream?: unknown;
  traceFormat?: unknown;
  streamCompression?: unknown;
}

interface StreamPiece {
  data?: unknown;
  eof?: unknown;
  base64Encoded?: unknown;
}

/** Starts a recording of `categories`, and of nothing else, on every process. The debugger is attached here when
 * nothing holds it, and given back at the end; one already attached is used as it stands and left attached. */
export async function startJsonTrace(
  dbg: TraceDebugger,
  categories: readonly string[],
  options: JsonTraceOptions = {},
): Promise<JsonTraceRecording> {
  const sink = options.sink ?? fileSink;
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer =
    options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const attachedHere = !dbg.isAttached();
  if (attachedHere) dbg.attach(PROTOCOL_VERSION);

  let sayComplete: (complete: TracingComplete) => void = () => undefined;
  const completeSaid = new Promise<TracingComplete>((resolve) => {
    sayComplete = resolve;
  });
  const listener = (_event: unknown, method: string, params: unknown): void => {
    if (method === "Tracing.tracingComplete") sayComplete((params ?? {}) as TracingComplete);
  };
  dbg.on("message", listener);
  const release = (): void => {
    dbg.removeListener("message", listener);
    if (attachedHere && dbg.isAttached()) dbg.detach();
  };

  try {
    await dbg.sendCommand("Tracing.start", {
      transferMode: "ReturnAsStream",
      streamFormat: "json",
      traceConfig: { includedCategories: [...categories] },
    });
  } catch (error) {
    release();
    throw error;
  }

  let stopped = false;
  return {
    async stop(path) {
      if (stopped) throw new Error("the trace was already stopped");
      stopped = true;
      try {
        await dbg.sendCommand("Tracing.end");
        const within = options.completeWithinMs ?? COMPLETE_WITHIN_MS;
        let timer: unknown;
        const complete = await Promise.race([
          completeSaid,
          new Promise<never>((_resolve, reject) => {
            timer = setTimer(
              () =>
                reject(new Error(`Chromium did not say the trace is complete within ${within} ms`)),
              within,
            );
          }),
        ]).finally(() => clearTimer(timer));
        if (typeof complete.stream !== "string") {
          throw new Error("Chromium completed the trace and handed back no stream");
        }
        if (complete.traceFormat !== undefined && complete.traceFormat !== "json") {
          throw new Error(`the trace came back as ${String(complete.traceFormat)}, not json`);
        }
        if (complete.streamCompression !== undefined && complete.streamCompression !== "none") {
          throw new Error(
            `the trace came back compressed (${String(complete.streamCompression)}), which nothing here opens`,
          );
        }
        const handle = complete.stream;
        const file = sink.open(path);
        let bytes = 0;
        try {
          for (;;) {
            const piece = (await dbg.sendCommand("IO.read", {
              handle,
              size: options.readBytes ?? READ_BYTES,
            })) as StreamPiece;
            if (typeof piece.data !== "string") {
              throw new Error("a read of the trace's stream answered with no data");
            }
            if (piece.data.length > 0) {
              const written =
                piece.base64Encoded === true ? Buffer.from(piece.data, "base64") : piece.data;
              file.write(written);
              bytes +=
                typeof written === "string" ? Buffer.byteLength(written) : written.byteLength;
            }
            if (piece.eof === true) break;
          }
        } finally {
          file.close();
          await dbg.sendCommand("IO.close", { handle }).catch(() => undefined);
        }
        return { path, bytes, dataLossOccurred: complete.dataLossOccurred === true };
      } finally {
        release();
      }
    },
  };
}
