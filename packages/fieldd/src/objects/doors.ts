import {
  type CallerContext,
  ObjectIntentAnswer,
  ObjectsGrantsParams,
  ObjectsHandParams,
  ObjectsHeldParams,
  ObjectsHomeGetParams,
  ObjectsHomeSetParams,
  ObjectsHomeSubscribeParams,
  ObjectsIntentsSubscribeParams,
  ObjectsRefParams,
  ObjectsResolveParams,
  ObjectsRunParams,
} from "@vibefield/contracts";
import { createNoopLogger, type Logger } from "@vibefield/logging";
import { RpcCallError } from "../native-link";
import { wholeValueDoor } from "../projection";
import type { ToolPlaneAudit } from "../tool-plane";
import type { DeskObjects } from "./desk-objects";
import { isNoAnswer } from "./intents";

// OB-3, OB-4 (thinking-objects-at-work.md §5.5) — the window's door to the desk's state, the ten `objects.*` rows (and,
// WO-3 2026-11-27, the per-Mac store's three `objects.home.*` rows at the end, held the same way).
// Every one is held to a window's own token: `objects.window` is minted only into window tokens, and this holds it
// again, because a scope is not "the person's window" (EL7) and `clientKind` is only self-declared. The person's acts
// (a hand, an undo, a take-back) are audited; what objects hold never enters a line.
// OB custody (C5; OB-D19 A): a hand and a take-back answer only once whoever outlives fieldd was told the grants' count
// (a bounded wait that refuses nothing), so that by the time the person is told, an older grants file put back is
// already stale. A take-back answers `taken: true` whatever the disk said, with `kept: false` beside it when the
// grants file does not hold it yet. Its audit line names the holders it took the object from (holders are no
// secret), so that whoever reads the line can see when fieldd took it back from more than the one named.
// Item 526 (2026-11-18): a take-back always takes, even when its attempt record cannot be written, as the token
// revocations do. It goes through the audit's `revoke`, which owes the evidence and answers AUDIT_UNAVAILABLE with the
// act applied. A hand and an undo stay `required`: refusing them leaves nothing open.

/** The audit the doors call (audit-service.ts): `required` for an act that gives or changes, `revoke` for one that
 * ends a grant. */
export interface ObjectDoorsAudit extends ToolPlaneAudit {
  revoke<T>(
    ctx: CallerContext,
    mutation: {
      action: string;
      target: { kind: string; id: string };
      attrs?: Record<string, string | number | boolean>;
    },
    effect: () => Promise<T> | T,
    describeOutcome?: (value: T) => {
      outcome?: "succeeded" | "failed" | "denied";
      attrs?: Record<string, string | number | boolean>;
    },
  ): Promise<T>;
}

export interface ObjectDoorsDeps {
  readonly objects: DeskObjects;
  readonly audit: ObjectDoorsAudit;
  /** whether fieldd holds a board (item 521; `boardKnownIn`) */
  readonly boardKnown: (docId: string) => boolean;
  /** a window's own token, by its id */
  isWindowToken(tokenId: string): boolean;
  /** WO-3 (2026-11-27): this desktop's stable id (`DeviceService.localDeviceId`, which no link, unlink or relink moves),
   * as the `objects.home.*` doors tell the window: it is what the window's home stamp names. WO mend A, 2026-11-28 (A4):
   * undefined when the data folder does not keep it (`durableLocalDeviceId`): the doors then say UNAVAILABLE. */
  device(): string | undefined;
  /** WO-3: where the per-Mac store's changes are said, by the board, the key and the props' names (never a value) */
  readonly logger?: Logger;
  /** the product API's stream floor on `objects.presence.subscribe` (tests) */
  readonly presenceIntervalMs?: number;
}

type Handler = (ctx: CallerContext, params: unknown) => unknown | Promise<unknown>;
type SubscriptionHandler = (
  ctx: CallerContext,
  params: unknown,
  emit: (payload: unknown, kind?: "delta" | "snapshot") => void,
) => { snapshot: unknown; start?: () => void; dispose: () => void };

export interface ObjectDoorsApi {
  register(method: string, handler: Handler): void;
  registerSubscription(method: string, handler: SubscriptionHandler): void;
}

/** A board fieldd holds (item 521, 2026-11-18): one its document service lists, so a deleted board, or one living on
 * another desktop, is not one. Read once per `objects.intents.subscribe` (a desk's mount, or the client's replay after a
 * reconnect), never per intent: `list()` walks the registry, with one cheap read for a `local` board. */
export const boardKnownIn =
  (docs: { list(): readonly { readonly docId: string }[] }) =>
  (docId: string): boolean =>
    docs.list().some((entry) => entry.docId === docId);

const bad = (shape: string): RpcCallError =>
  new RpcCallError("PRECONDITION_FAILED", `expected ${shape}`, false);

const target = (ref: string) => ({ kind: "object", id: ref });

export function registerObjectDoors(api: ObjectDoorsApi, deps: ObjectDoorsDeps): void {
  const { objects, audit, isWindowToken, boardKnown } = deps;

  const windowToken = (ctx: CallerContext, method: string): string => {
    if (ctx.principal.kind === "local-token" && isWindowToken(ctx.principal.tokenId))
      return ctx.principal.tokenId;
    throw new RpcCallError("FORBIDDEN_SCOPE", `${method} is the window's own`, false);
  };

  api.registerSubscription("objects.intents.subscribe", (ctx, params, emit) => {
    const tokenId = windowToken(ctx, "objects.intents.subscribe");
    const parsed = ObjectsIntentsSubscribeParams.safeParse(params ?? {});
    if (!parsed.success) throw bad("{ docId }");
    const { docId } = parsed.data;
    // item 521: a board fieldd does not hold is refused before anything is installed, so the method is admitted by its
    // board (`things`, subscription-admission.ts), never by a bound of its own
    if (!boardKnown(docId)) throw new RpcCallError("NOT_FOUND", `no such board: ${docId}`, false);
    // the door opens only once the window holds its subId: an intent sent sooner would be dropped by the client
    let close: (() => void) | undefined;
    return {
      snapshot: { docId },
      start: () => {
        close = objects.subscribeDesk(docId, tokenId, (intent) => emit(intent, "delta"));
      },
      dispose: () => close?.(),
    };
  });

  api.register("objects.intent.answer", (ctx, params) => {
    const tokenId = windowToken(ctx, "objects.intent.answer");
    const parsed = ObjectIntentAnswer.safeParse(params);
    if (!parsed.success) throw bad("{ intent, ok, value | fact, text }");
    return objects.intents.answer(parsed.data, tokenId);
  });

  api.register("objects.ref", (ctx, params) => {
    windowToken(ctx, "objects.ref");
    const parsed = ObjectsRefParams.safeParse(params);
    if (!parsed.success) throw bad("{ docId, key, kind? }");
    const { docId, key, kind } = parsed.data;
    return { ref: objects.registry.refFor(docId, key, kind) };
  });

  api.register("objects.hand", (ctx, params) => {
    windowToken(ctx, "objects.hand");
    const parsed = ObjectsHandParams.safeParse(params);
    if (!parsed.success) throw bad("{ ref, run }");
    const { ref, run } = parsed.data;
    objects.registry.readable();
    return audit.required(
      ctx,
      { action: "objects.hand", target: target(ref), attrs: { run } },
      async () => {
        const handed = objects.hand(ref, run);
        await objects.settled();
        return handed;
      },
      (value) => ({ outcome: value.handed ? "succeeded" : "denied" }),
    );
  });

  api.register("objects.undoAgent", (ctx, params) => {
    windowToken(ctx, "objects.undoAgent");
    const parsed = ObjectsRunParams.safeParse(params);
    if (!parsed.success) throw bad("{ ref, run }");
    const { ref, run } = parsed.data;
    return audit
      .required(
        ctx,
        { action: "objects.undo_agent", target: target(ref), attrs: { run } },
        () => objects.undoAgent(ref, run),
        (value) => ({ outcome: value.undone ? "succeeded" : "denied" }),
        undefined,
        (error) => (isNoAnswer(error) ? "effect-unknown" : "failed"),
      )
      .catch((error: unknown) => {
        // item 559, 2026-11-18: the inverse left and no answer came. The trail says its effect is unknown (LOG-45),
        // never `denied`; the window hears an undo not done, in words that say it may have happened
        if (isNoAnswer(error)) return { undone: false as const, reason: (error as Error).message };
        throw error;
      });
  });

  api.register("objects.takeBack", (ctx, params) => {
    windowToken(ctx, "objects.takeBack");
    const parsed = ObjectsRunParams.safeParse(params);
    if (!parsed.success) throw bad("{ ref, run }");
    const { ref, run } = parsed.data;
    objects.registry.readable();
    let holders: string[] = [];
    return audit.revoke(
      ctx,
      { action: "objects.take_back", target: target(ref), attrs: { run } },
      async (): Promise<{ taken: true; kept?: false }> => {
        holders = objects.takeBack(ref, run);
        await objects.settled();
        // taken, whatever the disk said: `kept: false` says the grants file does not hold it yet
        return objects.kept ? { taken: true } : { taken: true, kept: false };
      },
      (value) => {
        // `kept` first: a line over the audit's bound loses its last attrs first
        const attrs: Record<string, string | boolean> = {};
        if (value.kept === false) attrs.kept = false;
        if (holders.length > 0) attrs.holders = holders.join(",");
        return { attrs };
      },
    );
  });

  api.register("objects.resolve", (ctx, params) => {
    windowToken(ctx, "objects.resolve");
    const parsed = ObjectsResolveParams.safeParse(params);
    if (!parsed.success) throw bad("{ ref }");
    const at = objects.resolve(parsed.data.ref);
    return at === undefined ? { found: false } : { found: true, ...at };
  });

  api.register("objects.grants", (ctx, params) => {
    windowToken(ctx, "objects.grants");
    const parsed = ObjectsGrantsParams.safeParse(params ?? {});
    if (!parsed.success) throw bad("{ ref? }");
    return { grants: objects.grants(parsed.data.ref) };
  });

  api.register("objects.held", (ctx, params) => {
    windowToken(ctx, "objects.held");
    const parsed = ObjectsHeldParams.safeParse(params);
    if (!parsed.success) throw bad("{ docId, key, held }");
    const { docId, key, held } = parsed.data;
    objects.held(docId, key, held);
    return {};
  });

  api.registerSubscription("objects.presence.subscribe", (ctx, _params, emit) => {
    windowToken(ctx, "objects.presence.subscribe");
    const door = wholeValueDoor(
      {
        read: () => objects.presence.snapshot(),
        onChange: (listener) => objects.presence.onChange(listener),
      },
      emit,
      deps.presenceIntervalMs !== undefined ? { minIntervalMs: deps.presenceIntervalMs } : {},
    );
    return { snapshot: door.snapshot, dispose: door.dispose };
  });

  // ── WO-3 (2026-11-27): the per-Mac store ─────────────────────────────────────────────────────────────────────────
  // A where-made object's props that stay on this desktop, kept on the object's own record (registry.ts). Each door is
  // held to a window's own token, as every row above: an agent's token (its MCP session, or a loopback token that is no
  // window's), a plugin's, the shell's, and another desktop's window (a peer daemon forwarding it, the tailnet) are each
  // refused, since none is a local window token of this fieldd (EL7). A board fieldd does not hold is
  // refused before anything is kept. A line names the board, the key and the props' NAMES, never a value; nothing here
  // is audited, because nothing here grants (the values are the person's own, and an audit attr is a value).
  const homeLog = deps.logger ?? createNoopLogger();
  const knownBoard = (docId: string): void => {
    if (!boardKnown(docId)) throw new RpcCallError("NOT_FOUND", `no such board: ${docId}`, false);
  };
  /** WO mend A, 2026-11-28 (A4): the desktop a home names, or UNAVAILABLE (the honest state): a data folder that keeps no
   * id mints a new one each boot, and a home stamped with it would read as another desktop's after a restart */
  const deviceKept = (): string => {
    const device = deps.device();
    if (device === undefined)
      throw new RpcCallError(
        "UNAVAILABLE",
        "this desktop's id is not kept in its data folder, so where-made objects cannot be homed here",
        false,
        { service: "objects.home", state: "device-id-not-kept" },
      );
    return device;
  };

  api.register("objects.home.get", (ctx, params) => {
    windowToken(ctx, "objects.home.get");
    const parsed = ObjectsHomeGetParams.safeParse(params);
    if (!parsed.success) throw bad("{ docId, key }");
    const { docId, key } = parsed.data;
    knownBoard(docId);
    const device = deviceKept();
    objects.registry.readable();
    return { device, entry: objects.registry.homeOf(docId, key) ?? null };
  });

  api.register("objects.home.set", (ctx, params) => {
    windowToken(ctx, "objects.home.set");
    const parsed = ObjectsHomeSetParams.safeParse(params);
    if (!parsed.success) throw bad("{ docId, key, patch?, moved? } or { docId, key, drop: true }");
    const { docId, key, patch, moved, drop, gone, took } = parsed.data;
    knownBoard(docId);
    deviceKept();
    objects.registry.readable();
    if (drop === true) {
      if (objects.registry.dropHome(docId, key))
        homeLog.info(
          "fieldd.objects.home_dropped",
          "A where-made object's kept props were dropped",
          {
            docId,
            key,
          },
        );
      return { entry: null };
    }
    // WO mend A, 2026-11-28 (A11): the gone mark alone changes nothing else; it is refused for an object kept nothing for
    if (patch === undefined && moved === undefined && gone !== undefined) {
      const entry = objects.registry.markHomeGone(docId, key, gone);
      if (entry === undefined)
        throw new RpcCallError("NOT_FOUND", "this desktop keeps nothing for that object", false);
      homeLog.info("fieldd.objects.home_gone", "A where-made object's kept props were marked", {
        docId,
        key,
        gone,
      });
      return { entry };
    }
    const entry = objects.registry.setHome(docId, key, {
      ...(patch !== undefined ? { patch } : {}),
      ...(moved === true ? { moved } : {}),
      ...(gone !== undefined ? { gone } : {}),
      ...(took !== undefined ? { took } : {}),
    });
    homeLog.info("fieldd.objects.home_set", "A where-made object's kept props changed", {
      docId,
      key,
      props: Object.keys(patch ?? {})
        .sort()
        .join(","),
      version: entry.version,
      ...(moved === true ? { moved: true } : {}),
    });
    return { entry };
  });

  api.registerSubscription("objects.home.subscribe", (ctx, params, emit) => {
    windowToken(ctx, "objects.home.subscribe");
    const parsed = ObjectsHomeSubscribeParams.safeParse(params ?? {});
    if (!parsed.success) throw bad("{ docId }");
    const { docId } = parsed.data;
    knownBoard(docId);
    const device = deviceKept();
    objects.registry.readable();
    const frame = () => {
      // WO mend A2 (R7): the objects whose kept props this build cannot read, named so the window leaves them alone
      const unread = objects.registry.unreadOn(docId);
      return {
        docId,
        device,
        entries: objects.registry.homesOn(docId),
        ...(unread.length > 0 ? { unread } : {}),
      };
    };
    let off: (() => void) | undefined;
    return {
      snapshot: frame(),
      start: () => {
        off = objects.registry.onHomeChange((changed) => {
          if (changed === docId) emit(frame(), "delta");
        });
      },
      dispose: () => off?.(),
    };
  });
}
