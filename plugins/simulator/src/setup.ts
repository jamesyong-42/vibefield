import type { LiveSimulatorBinding, SimulatorRuntimeOption } from "@vibefield/plugin-sdk/desk";
import { bindingOf } from "./binding";
import { PROP } from "./ids";

export const iosLabel = (runtime: string): string =>
  runtime.replace("com.apple.CoreSimulator.SimRuntime.iOS-", "iOS ").replaceAll("-", ".");

/** Only pairs reported by Xcode can reach the document. */
export function simulatorChoice(
  options: readonly SimulatorRuntimeOption[],
  runtime: string,
  deviceType: string,
): LiveSimulatorBinding | undefined {
  return options
    .find((row) => row.runtime === runtime)
    ?.models.some((model) => model.deviceType === deviceType)
    ? { deviceType, runtime }
    : undefined;
}

/**
 * What a setup writes for `choice` on a phone whose props (as its record reads them) are `props`, or undefined: nothing to
 * write. WO-5 (2026-11-27; DESIGN.md §8 "An object that lives on another desktop", WO-D2 A): split by where each prop
 * lives. Its model goes on the board (`board`: it travels, an undo step as before); its binding stays on its Mac (`stays`:
 * kept in that desktop's store, never the board, and so no undo step).
 */
export function configurationPatch(
  props: Readonly<Record<string, unknown>>,
  choice: LiveSimulatorBinding,
):
  | {
      readonly board: { readonly model: string };
      readonly stays: {
        readonly binding: { deviceType: string; runtime: string; dedicated: true };
      };
    }
  | undefined {
  const prior = bindingOf(props);
  if (
    prior?.dedicated &&
    prior.deviceType === choice.deviceType &&
    prior.runtime === choice.runtime &&
    props[PROP.model] === choice.deviceType
  )
    return undefined;
  return {
    board: { model: choice.deviceType },
    stays: {
      binding: { deviceType: choice.deviceType, runtime: choice.runtime, dedicated: true },
    },
  };
}
