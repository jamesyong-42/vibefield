import { createRoot } from "react-dom/client";
import "@vibefield/design-kit/tokens.css";
import { AppWindow, type AppWindowDoor } from "./AppWindow";

// IN-2 (2026-12-03) — the app's window's entry: the strip's own document (electron-shell's `app-window.html`). It is
// not the product: it mounts no desk, holds no daemon token and imports none of the product's chunks. The theme is
// the app's own, which main sets for every window of Chromium's (`nativeTheme`), so the document follows the system's
// colour scheme as Chromium reports it.

export function mountAppWindow(container: HTMLElement, options: { door: AppWindowDoor }): void {
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  const theme = (): void => {
    document.documentElement.classList.toggle("dark", scheme.matches);
  };
  document.documentElement.classList.add("vf-appwin-document");
  theme();
  scheme.addEventListener("change", theme);
  createRoot(container).render(<AppWindow door={options.door} />);
}

export type { AppWindowDoor } from "./AppWindow";
