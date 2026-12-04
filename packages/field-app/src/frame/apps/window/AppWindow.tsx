import type { AppWindowAct, AppWindowFrame } from "@vibefield/contracts";
import { FieldGlyph } from "@vibefield/design-kit/glyphs";
import {
  type CSSProperties,
  type ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { SignInQr } from "../../../account/door/sign-in-qr";
import "../made-apps.css";
import "./app-window.css";
import { MadeAppFallbackIcon } from "../MadeAppTile";
import { madeAppInitial } from "../made-apps";
import {
  askWords,
  dayWords,
  faceWords,
  MENU_WORDS,
  madeByWords,
  refusedWords,
  shareWords,
  starWords,
} from "./app-window-words";

// IN-2 (2026-12-03; AW-D1…D8 (a)) — THE APP'S WINDOW ON THE MAC: its strip, its card, ⋯ and its faces (DESIGN.md §8
// "The app's window"). This is the whole of what VibeField draws in an app's window; the app's page is a view of its
// own under it, and this document never touches it. Electron-free: the window's host (electron-shell) hands it a
// door — the frame, whole each time, and a way to say a press — and the catalog hands it a fixture door.
//  - The strip, 38 tall: the Mac's own lights at its left (the host draws them), the name in the middle with the
//    app's icon and its chevron (pressing it opens the card, AW-D1 (a)), "· Public" by the name when shared and
//    nothing when private, the star right after it (AW-D6 (a); Keep renamed, AW-D7 (a)), ⋯ at its right.
//  - The bands take the page's colour and the ink reads on it (AW-D3 (a), AW-D8 (a)); until the page has painted,
//    the strip stands on the window's own ground.
//  - The card is drawn INSIDE the window, over the page (IN-D2 (c): an installed app's window holds no child window):
//    its head (icon, name, who made it and where), Share at its head with the QR first once shared (AW-D4 (a),
//    AW-D5 (a)), the day at its foot.
//  - While a card, ⋯ or the link-out ask stands, the host grows this view over the page (`overlay`); a press outside
//    them, or Escape, closes them.

export interface AppWindowDoor {
  /** The frame, now and at every change; answers its own stop. */
  subscribe(listener: (frame: AppWindowFrame) => void): () => void;
  /** A press, said to the host. */
  act(act: AppWindowAct): void;
}

type Overlay = "card" | "menu" | null;

/** The window's document: the frame the door says, drawn by the shipping view. */
export function AppWindow({ door }: { door: AppWindowDoor }): ReactElement | null {
  const [frame, setFrame] = useState<AppWindowFrame | null>(null);
  useEffect(() => door.subscribe(setFrame), [door]);
  const act = useCallback((a: AppWindowAct) => door.act(a), [door]);
  if (frame === null) return null;
  return <AppWindowView frame={frame} act={act} />;
}

/** One app's icon at a size: its dealt picture once the icons say one, else the fallback squircle. */
function AppIcon({ frame, size }: { frame: AppWindowFrame; size: number }): ReactElement {
  const style = { "--vf-appwin-icon": `${size}px` } as CSSProperties;
  return (
    <span className="vf-appwin-icon" style={style} aria-hidden="true">
      {frame.iconUrl !== undefined ? (
        <img src={frame.iconUrl} alt="" draggable={false} />
      ) : (
        <MadeAppFallbackIcon
          initial={madeAppInitial({ title: frame.title, filename: "" })}
          ink={frame.ink}
        />
      )}
    </span>
  );
}

function Star({
  on,
  act,
  size,
}: {
  on: boolean;
  act: (a: AppWindowAct) => void;
  size: "strip" | "card";
}): ReactElement {
  const words = starWords(on);
  const [popped, setPopped] = useState(false);
  return (
    <button
      type="button"
      className="vf-appwin-star"
      data-size={size}
      data-pop={popped ? "true" : undefined}
      aria-pressed={on}
      aria-label={words}
      title={words}
      onClick={() => {
        if (!on) setPopped(true);
        act({ act: "favorite", on: !on });
      }}
      onAnimationEnd={() => setPopped(false)}
    >
      <FieldGlyph name="star" size={size === "strip" ? 16 : 15} />
    </button>
  );
}

function Card({
  frame,
  act,
}: {
  frame: AppWindowFrame;
  act: (a: AppWindowAct) => void;
}): ReactElement {
  const share = frame.share;
  const words = shareWords(share, frame.desktop);
  const day = dayWords(frame.day);
  return (
    <div className="vf-appwin-card" role="dialog" aria-label={frame.title}>
      <div className="vf-appwin-card__head">
        <AppIcon frame={frame} size={36} />
        <div className="vf-appwin-card__who">
          <b>{frame.title}</b>
          <span>{madeByWords(frame)}</span>
        </div>
      </div>
      <div className="vf-appwin-card__share">
        {words.need !== undefined ? (
          <p className="vf-appwin-card__need">
            <b>{words.need.head}</b>
            {words.need.line}
          </p>
        ) : null}
        {share.state === "on" ? (
          <>
            <div className="vf-appwin-card__qr">
              <SignInQr text={share.code} size={136} label={`QR code for ${share.link}`} />
            </div>
            <div className="vf-appwin-card__url">
              <span>{share.link}</span>
              <button type="button" onClick={() => act({ act: "copy-link" })}>
                Copy
              </button>
            </div>
            <div className="vf-appwin-card__acts">
              <button type="button" onClick={() => act({ act: "send" })}>
                <FieldGlyph name="outward" size={14} />
                Send…
              </button>
              <button type="button" onClick={() => act({ act: "share-stop" })}>
                Stop sharing
              </button>
            </div>
          </>
        ) : null}
        {words.wait !== undefined ? (
          <p className="vf-appwin-card__wait">
            <i className="vf-appwin-spin" aria-hidden="true" />
            {words.wait}
          </p>
        ) : null}
        {words.go !== undefined ? (
          <button
            type="button"
            className="vf-appwin-card__go"
            disabled={share.state === "unready"}
            onClick={() => act({ act: "share" })}
          >
            <FieldGlyph name="globe" size={15} />
            {words.go}
          </button>
        ) : null}
        {words.line !== undefined ? <p className="vf-appwin-card__line">{words.line}</p> : null}
      </div>
      {day !== undefined ? <p className="vf-appwin-card__foot">{day}</p> : null}
    </div>
  );
}

function Menu({
  frame,
  act,
  close,
}: {
  frame: AppWindowFrame;
  act: (a: AppWindowAct) => void;
  close: () => void;
}): ReactElement {
  const press = (a: AppWindowAct) => () => {
    close();
    act(a);
  };
  const install =
    frame.install === "installing"
      ? MENU_WORDS.installing
      : frame.install === "installed"
        ? MENU_WORDS.installed
        : MENU_WORDS.install;
  return (
    <div className="vf-appwin-menu" role="menu" aria-label="More">
      <button type="button" role="menuitem" onClick={press({ act: "reload" })}>
        {MENU_WORDS.reload}
        <kbd>⌘R</kbd>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={!frame.versions}
        onClick={press({ act: "versions" })}
      >
        {MENU_WORDS.versions}
      </button>
      <hr />
      <button type="button" role="menuitem" onClick={press({ act: "browser" })}>
        {MENU_WORDS.browser}
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={frame.install !== "available"}
        onClick={press({ act: "install" })}
      >
        {install}
      </button>
    </div>
  );
}

/** The shipping view. `overlay` pins the card or ⋯ open (the catalog's plates); unset, the person opens them. */
export function AppWindowView({
  frame,
  act,
  overlay: pinned,
}: {
  frame: AppWindowFrame;
  act: (a: AppWindowAct) => void;
  overlay?: Overlay;
}): ReactElement {
  const [own, setOwn] = useState<Overlay>(null);
  const overlay = pinned !== undefined ? pinned : own;
  const said = useRef<boolean>(false);
  const open = useCallback(
    (next: Overlay) => {
      setOwn(next);
      const growing = next !== null;
      if (said.current !== growing) {
        said.current = growing;
        act({ act: "overlay", open: growing });
      }
    },
    [act],
  );
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (frame.ask !== undefined) act({ act: "ask", open: false });
      else if (overlay !== null) open(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act, frame.ask, open, overlay]);

  const band = frame.band;
  const style =
    band === undefined ? undefined : ({ "--vf-appwin-band": band.color } as CSSProperties);
  const face = frame.page === "shown" ? null : faceWords(frame);
  const refusal = refusedWords(frame);
  const ask = frame.ask === undefined ? null : askWords(frame.ask.host, frame.title);
  const shared = frame.share.state === "on";
  return (
    <div
      className="vf-appwin"
      data-band={band === undefined ? "ground" : "page"}
      data-ink={band?.ink ?? "ground"}
      data-overlay={overlay ?? (ask !== null ? "ask" : undefined)}
      data-page={frame.page}
      style={style}
    >
      {face !== null ? (
        <div className="vf-appwin-face" role="status">
          <AppIcon frame={frame} size={92} />
          <p className="vf-appwin-face__title">{face.title}</p>
          {face.line !== undefined ? <p className="vf-appwin-face__line">{face.line}</p> : null}
          {face.retry ? (
            <button type="button" onClick={() => act({ act: "retry" })}>
              Try Again
            </button>
          ) : null}
        </div>
      ) : null}
      {overlay !== null ? (
        <button
          type="button"
          className="vf-appwin-dismiss"
          aria-label="Close"
          tabIndex={-1}
          onClick={() => open(null)}
        />
      ) : null}
      <div className="vf-appwin-strip">
        <div className="vf-appwin-strip__middle">
          <button
            type="button"
            className="vf-appwin-name"
            aria-haspopup="dialog"
            aria-expanded={overlay === "card"}
            onClick={() => open(overlay === "card" ? null : "card")}
          >
            <AppIcon frame={frame} size={18} />
            <b>{frame.title}</b>
            {shared ? <em>· Public</em> : null}
            <FieldGlyph name="chevron" size={11} turn={90} className="vf-appwin-name__chev" />
          </button>
          {frame.favorite !== undefined ? (
            <Star on={frame.favorite} act={act} size="strip" />
          ) : null}
        </div>
        <button
          type="button"
          className="vf-appwin-more"
          aria-label="More"
          aria-haspopup="menu"
          aria-expanded={overlay === "menu"}
          onClick={() => open(overlay === "menu" ? null : "menu")}
        >
          <FieldGlyph name="ellipsis" size={18} />
        </button>
      </div>
      {overlay === "card" ? <Card frame={frame} act={act} /> : null}
      {overlay === "menu" ? <Menu frame={frame} act={act} close={() => open(null)} /> : null}
      {ask !== null ? (
        <div className="vf-appwin-ask" role="dialog" aria-label="A link out">
          <b>{ask.head}</b>
          <p>{ask.line}</p>
          <div>
            <button type="button" onClick={() => act({ act: "ask", open: false })}>
              Cancel
            </button>
            <button
              type="button"
              className="vf-appwin-ask__go"
              onClick={() => act({ act: "ask", open: true })}
            >
              Open in Browser
            </button>
          </div>
        </div>
      ) : null}
      {refusal !== undefined ? (
        <p className="vf-appwin-toast" role="status" aria-live="polite">
          {refusal}
        </p>
      ) : null}
    </div>
  );
}
