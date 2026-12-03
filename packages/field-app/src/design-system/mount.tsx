import { createRoot } from "react-dom/client";
import "../tw.css";
import { DesignSystemPage } from "./DesignSystemPage";
import { GpuLab, gpuLabAskOf } from "./GpuLab";
import type { DesignSystemStudioController } from "./studio-controller";
import "./design-system.css";

export function mountDesignSystem(
  container: HTMLElement,
  options: { studio?: DesignSystemStudioController } = {},
): void {
  // GP-0 (2026-12-03): an address that asks for the GPU pieces' lab mounts its one scene in the catalog's place
  const lab = gpuLabAskOf(window.location.search);
  createRoot(container).render(
    lab === null ? (
      <DesignSystemPage {...(options.studio === undefined ? {} : { studio: options.studio })} />
    ) : (
      <GpuLab ask={lab} />
    ),
  );
}

export type { DesignSystemStudioController, DesignSystemStudioState } from "./studio-controller";
