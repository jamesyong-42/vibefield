import { type ReactElement, useEffect } from "react";
import { ChatPreview } from "./ChatPreview";
import { ComposerLinePlate } from "./ComposerLinePreview";
import { CHAT_STATES, type ChatState } from "./chat-fixtures";
import { HeadPlate } from "./HeadPreview";

// THE GPU PIECES' LAB (GP-0, 2026-12-03; docs/UI_SYSTEM.md). The catalog's page with `?lab=<scene>` in its address
// mounts ONE scene alone, filling the window, in place of the catalog: a shipping view on its catalog fixture, with
// nothing else on the page to draw. `scripts/perf-gpu-pieces.mjs` opens it in two builds, a base and a change, and
// reads what the scene costs in each (the main thread's work, the renderer's and the GPU process's share of a core,
// the frames, and every canvas's size). The scenes are the pieces the window draws on a GPU surface of their own:
//
//   chat      Chat's panel (`ChatPreview`, any of its states by `&state=`): live faces on their stage, the stills, and
//             with no thread chosen the night.
//   chrome    the head and the line over a ground that moves, as a desk under a pan does: what the floating pieces'
//             material costs each frame.
//
// A scene is the catalog's own plate, so it is the product's markup and CSS by the catalog's law; the lab adds only
// the window-sized box (`styles/gpu-lab.css`). `&theme=dark` turns the page's theme.

export const GPU_LAB_SCENES = ["chat", "chrome"] as const;
export type GpuLabScene = (typeof GPU_LAB_SCENES)[number];

export interface GpuLabAsk {
  readonly scene: GpuLabScene;
  /** Chat's state where the scene is Chat; the list where the address names none it knows */
  readonly chat: ChatState;
  readonly dark: boolean;
}

/** What a page's query asks of the lab, or null where it asks for the catalog. PURE. */
export function gpuLabAskOf(search: string): GpuLabAsk | null {
  const query = new URLSearchParams(search);
  const scene = GPU_LAB_SCENES.find((each) => each === query.get("lab"));
  if (scene === undefined) return null;
  const chat = CHAT_STATES.find((each) => each === query.get("state")) ?? "list";
  return { scene, chat, dark: query.get("theme") === "dark" };
}

export function GpuLab({ ask }: { ask: GpuLabAsk }): ReactElement {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", ask.dark);
    root.setAttribute("data-theme", ask.dark ? "dark" : "light");
  }, [ask.dark]);
  return (
    <div className="vf-ds-gpu-lab" data-scene={ask.scene}>
      {ask.scene === "chat" ? (
        <div className="vf-ds-chat-plate" data-state={ask.chat}>
          <ChatPreview state={ask.chat} />
        </div>
      ) : (
        <>
          <div className="vf-ds-gpu-lab__ground" aria-hidden="true" />
          <HeadPlate state="top" />
          <ComposerLinePlate state="rest" />
        </>
      )}
    </div>
  );
}
