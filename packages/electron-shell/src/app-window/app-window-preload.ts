import { APP_WINDOW } from "@vibefield/contracts/registries";
import { contextBridge, ipcRenderer } from "electron";
import { AppWindowPreloadBridge } from "./app-window-bridge";

// IN-2 (2026-12-03) — the app's window's strip: its preload, as narrow as the Vitals window's. It exposes two things:
// hearing the frame main sends (whole, each time) and saying a press by name. No daemon token, no product door, no
// path. The app's own page has no preload at all: it is another view, on its own partition.

const bridge = new AppWindowPreloadBridge((act) => ipcRenderer.send(APP_WINDOW.ACT_CHANNEL, act));
ipcRenderer.on(APP_WINDOW.FRAME_CHANNEL, (_event, frame: unknown) => bridge.accept(frame));

contextBridge.exposeInMainWorld("vibefieldAppWindow", {
  subscribe: (listener: (frame: unknown) => void): (() => void) => bridge.subscribe(listener),
  act: (act: unknown): void => bridge.act(act),
});
