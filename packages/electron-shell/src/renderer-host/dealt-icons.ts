import { installDealtIconDrawHost } from "@vibefield/field-app/dealt-icons";
import { drainPanelMeasures } from "./dev-measure-drain";

// AP-2 (2026-12-03) — the drawing document of the dealt icons (DESIGN.md §8 "The dealt icon"): Electron main loads it
// in a hidden window of its own (`main/dealt-icons/painter.ts`) and asks it for pictures. Nothing of the product
// mounts here, and the window holds no preload. It mounts no React either; the drain stands as every document's does
// (dev-measure-drain.test.ts), so a module the drawing reaches can never grow it unseen.
if (import.meta.env.DEV) drainPanelMeasures();
installDealtIconDrawHost(document);
