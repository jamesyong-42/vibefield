import { AppWindowAct, AppWindowFrame } from "@vibefield/contracts";
import { mountAppWindow } from "@vibefield/field-app/app-window";
import { drainPanelMeasures } from "./dev-measure-drain";

// IN-2 (2026-12-03) — the app's window's strip document: field-app's strip over the one door its preload hands it.
// Nothing of the product mounts here, and the app's page is not this document: it is a view of its own under it.
// The preload passes what main sends; here each frame is read with contracts' own schema (one this build cannot read
// is dropped, and the last good one stands), and each press is said as the contract names it.

// a strip that stays open all day must not grow by its own redraw: see dev-measure-drain.ts
if (import.meta.env.DEV) drainPanelMeasures();
const root = document.getElementById("root");
if (root === null) throw new Error("App window: #root missing from app-window.html");
const preload = window.vibefieldAppWindow;
mountAppWindow(root, {
  door: {
    subscribe: (listener) =>
      preload.subscribe((raw) => {
        const frame = AppWindowFrame.safeParse(raw);
        if (frame.success) listener(frame.data);
      }),
    act: (raw) => {
      const act = AppWindowAct.safeParse(raw);
      if (act.success) preload.act(act.data);
    },
  },
});
