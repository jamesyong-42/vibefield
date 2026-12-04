import type { ReactElement, ReactNode } from "react";

// The stage (DESIGN.md §2.10). Since GP-5b (2026-12-03) every live face draws on a canvas of its own, in its own box,
// and the window's one worker draws them all (./gpu/stage-client.ts): a face is live wherever it is, and nothing can
// draw it over a menu or a sheet that covers it. A stage no longer draws anything. It stays a plain element with its
// class, so the compositions and the catalog that wrap their faces in one keep their markup and their place.

export interface SparkStageProps {
  children: ReactNode;
  className?: string | undefined;
}

export function SparkStage({ children, className }: SparkStageProps): ReactElement {
  return (
    <div className={className ? `vf-spark-stage ${className}` : "vf-spark-stage"}>{children}</div>
  );
}
