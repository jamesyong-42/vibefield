import type { FrameView } from "@vibefield/contracts";
import { useFielddClient } from "@vibefield/fieldd-client/react";
import {
  type KeyboardEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { useAccountSnapshot } from "../account/use-account";
import { useLinkDoor } from "../account/use-link-door";
import { useGodviewFindDoor } from "../frame/find-door";
import { type FrameSurface, foldSurface } from "../frame/frame-surface";
import { pluginsLayout } from "../frame/plugins/plugins-model";
import { type DevicesAccount, DevicesView } from "./DevicesView";
import { homesPortOver } from "./home-reads";
import type { Home } from "./homes";
import { showDeskInGodview } from "./show-in-godview";
import { useHomes } from "./use-homes";

// DV-4 (DESIGN.md §8 "The Devices map — the frame's third popup"; DV-D1 A, DV-D2 A) — THE DEVICES POPUP'S CONTROLLER.
// One of the frame's open surfaces (`devices`): opening it folds the others, and any of them, Settings or a change of
// view folds it; the field goes inert and recedes under it (`field.tsx`'s modal rule). While it stands it holds the
// homes' reads (PF6: the roster, each awake desktop's profiles and meters, and the field board across the mesh), and
// it lets go of every one as it folds. Each opening plays the arrival (§6, TS-D8) and starts on this Mac chosen. Esc on
// the window's capture phase and a click on the scrim fold it; the keyboard goes back where it was.

const reducedMotionQuery = (): MediaQueryList | null =>
  typeof window === "undefined" || typeof window.matchMedia !== "function"
    ? null
    : window.matchMedia("(prefers-reduced-motion: reduce)");

function subscribeReducedMotion(listener: () => void): () => void {
  const query = reducedMotionQuery();
  query?.addEventListener("change", listener);
  return () => query?.removeEventListener("change", listener);
}

const readReducedMotion = (): boolean => reducedMotionQuery()?.matches ?? false;

/** The window it fits: the Plugins popup's box (MK-E1), as the window is now. */
function windowBox(): { width: number; height: number } {
  return typeof window === "undefined"
    ? { width: 1180, height: 780 }
    : { width: window.innerWidth, height: window.innerHeight };
}

/** How often the words read the clock again while it stands: "last heard" and a kept reading's age move by the minute. */
const CLOCK_MS = 60_000;

export interface FrameDevicesProps {
  readonly view: FrameView;
  readonly surface: FrameSurface | null;
  readonly onSurfaceChange: (next: FrameSurface | null) => void;
  /** Settings → Devices (the head's gear and Add a device) */
  readonly onOpenDevicesSettings: () => void;
}

export function FrameDevices({
  view,
  surface,
  onSurfaceChange,
  onOpenDevicesSettings,
}: FrameDevicesProps): ReactElement | null {
  const open = surface === "devices";
  const fieldd = useFielddClient();
  const port = useMemo(() => homesPortOver(fieldd), [fieldd]);
  const homes = useHomes(port, open);
  const account = useAccountSnapshot();
  const door = useLinkDoor();
  const godview = useGodviewFindDoor();
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    readReducedMotion,
    () => false,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [arrival, setArrival] = useState(0);
  const [box, setBox] = useState(windowBox);
  const [now, setNow] = useState(() => Date.now());
  const returnFocus = useRef<Element | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const fold = useCallback(
    () => onSurfaceChange(foldSurface(surface, "devices")),
    [onSurfaceChange, surface],
  );

  // each opening: the arrival again, this Mac chosen, the clock read, and where the keyboard was (read before this
  // render commits: the field goes inert under the popup)
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setArrival((n) => n + 1);
      setChosen(null);
      setNow(Date.now());
      setBox(windowBox());
      const before = typeof document === "undefined" ? null : document.activeElement;
      returnFocus.current = before !== null && before !== document.body ? before : null;
    }
  }

  // the keyboard: close on open, and back where it was on a fold
  useLayoutEffect(() => {
    if (open) closeRef.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (open) return;
    const back = returnFocus.current;
    returnFocus.current = null;
    if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
  }, [open]);

  // while open, Esc is the popup's before anything else hears it
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      fold();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, fold]);

  // QL-D2: over Godview, the stage holds its keys while the popup stands
  const hold = open && view === "godview" ? godview?.holdKeys : undefined;
  useEffect(() => {
    if (hold === undefined) return;
    return hold();
  }, [hold]);

  // the window it fits, as it resizes; the clock by the minute
  useEffect(() => {
    if (!open) return;
    const onResize = (): void => setBox(windowBox());
    window.addEventListener("resize", onResize);
    const timer = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => {
      window.removeEventListener("resize", onResize);
      window.clearInterval(timer);
    };
  }, [open]);
  const layout = useMemo(() => pluginsLayout(box.width, box.height), [box]);

  const me = account.me;
  const alone = me?.canLink === true;
  const accountLine: DevicesAccount = {
    words: me?.detail ?? "",
    login: me?.detailIsLogin === true,
    connected: me !== null && !alone && me.detailIsLogin,
  };

  const onShowInGodview = useCallback(
    (home: Home) => {
      fold();
      // with one desktop there is no desktop filter to choose (DS-3): Godview shows everything
      void showDeskInGodview(homes.homes.length > 1 ? home.id : null);
    },
    [fold, homes.homes.length],
  );
  const onConnect = useCallback(() => {
    fold();
    void door.begin();
  }, [fold, door]);
  const onSettings = useCallback(() => {
    fold();
    onOpenDevicesSettings();
  }, [fold, onOpenDevicesSettings]);

  // ← → ↑ ↓ walk the devices in the map's order, as Tab does
  const onKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    const nodes = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(".vf-dmap-node"),
    );
    const at = nodes.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    nodes[(at + step + nodes.length) % nodes.length]?.focus({ preventScroll: true });
  }, []);

  if (typeof document === "undefined") return null;
  return createPortal(
    <DevicesView
      open={open}
      layout={layout}
      face={me === null ? null : { face: me.face, seed: me.userId }}
      account={accountLine}
      homes={homes}
      alone={alone}
      chosen={chosen}
      arrival={arrival}
      reducedMotion={reducedMotion}
      now={now}
      closeRef={closeRef}
      onChoose={setChosen}
      onClose={fold}
      onAddDevice={onSettings}
      onSettings={onSettings}
      onShowInGodview={onShowInGodview}
      onConnect={onConnect}
      onKeyDown={onKeyDown}
    />,
    document.body,
  );
}
