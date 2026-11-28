// React-free authoring and binding door for ICE behaviors (plugin spec §8.8,
// §12.7 / PRC-4d). Definition modules are imported by manifest generation, so
// this file must never reach the SDK root, ./canvas, React, or renderer hooks.

import {
  type BehaviorHandle,
  describeBehavior,
  defineBehavior as iceDefineBehavior,
} from "@vibecook/ice";
import type { BehaviorContribution } from "@vibefield/contracts";
import {
  BehaviorContribution as BehaviorContributionSchema,
  isWellFormedPluginId,
} from "@vibefield/contracts";

export type {
  AnyBehaviorAttachSpec,
  AnyBehaviorDef,
  BehaviorAttachSpec,
  BehaviorChanges,
  BehaviorCtxFor,
  BehaviorDescription,
  BehaviorFrame,
  BehaviorHandle,
  BehaviorHooks,
  BehaviorPhase,
  BehaviorQuery,
  BehaviorQuerySpec,
  BehaviorRead,
  BehaviorSchema,
  BehaviorSpec,
  BehaviorStore,
  DataOf,
  DurableBehaviorCtx,
  EphemeralBehaviorCtx,
  RuntimeBehaviorCtx,
} from "@vibecook/ice";
/** The complete React-free authoring vocabulary. Core read targets are
 * repeated from the canvas door so a definitions-only module need not import
 * the React-bearing `./canvas` subpath. (`MeasuredSize` left with ICE 0.14.0 —
 * every effective size is `Size` now; DK-2.) */
export {
  CameraLimits,
  ChildOf,
  describeBehavior,
  Position,
  PrefabId,
  p,
  Selected,
  Size,
  Viewport,
  Wire,
  WireFrom,
  WirePorts,
  WireTo,
} from "@vibecook/ice";
export type { BehaviorContribution } from "@vibefield/contracts";

/**
 * ICE's `defineBehavior`, refused for a name whose namespace no plugin id can hold (WO mend A, 2026-11-28, E9). Behavior
 * names are process-global, and ICE 0.23.0 hands back the defined handle for a second definition of a name with the same
 * shape, so a plugin that named the host's own behaviors (`vibefield_host:home`, the home of a where-made object, and
 * `vibefield_host:moved`) would be handed their cells. A plugin's behaviors live in its own namespace, which the
 * manifest's law already holds a declared row to; this holds the door itself.
 */
export const defineBehavior: typeof iceDefineBehavior = ((name: string, spec: never) => {
  const namespace = name.includes(":") ? name.slice(0, name.indexOf(":")) : name;
  if (!isWellFormedPluginId(namespace))
    throw new Error(
      `defineBehavior("${name}"): its namespace "${namespace}" is no plugin's; name a behavior in your plugin's own`,
    );
  return iceDefineBehavior(name, spec);
}) as typeof iceDefineBehavior;

export interface BehaviorDeclarationOptions {
  /** Required by manifest validation when the behavior declares a tick hook. */
  readonly reason?: string;
}

/** Produce the one signed data descriptor from an ICE handle. ICE remains the
 * semantic oracle; contracts only verifies that its version-pinned JSON shape
 * is safe to place in a manifest. */
export function declareBehavior<Data>(
  behavior: BehaviorHandle<Data>,
  options: BehaviorDeclarationOptions = {},
): BehaviorContribution {
  const { id, ...definition } = describeBehavior(behavior);
  return BehaviorContributionSchema.parse({
    id,
    ...(options.reason !== undefined ? { reason: options.reason } : {}),
    definition,
  });
}

/** Synchronous, identity-bound inverse. Binding is candidate-local and inert;
 * it never registers an ICE guest or invokes a behavior hook. */
export interface BehaviorBindingDisposable {
  dispose(): void;
}

/** Renderer activation's sealed declaration/code mirror. The host accepts
 * exactly one matching handle for every manifest row before publication. */
export interface PluginBehaviorBindingAPI {
  bind<Data>(id: string, behavior: BehaviorHandle<Data>): BehaviorBindingDisposable;
}
