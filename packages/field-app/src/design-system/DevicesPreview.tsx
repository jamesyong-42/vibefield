import { type ReactElement, useState } from "react";
import { DevicesView } from "../devices/DevicesView";
import { pluginsLayout } from "../frame/plugins/plugins-model";
import { DEVICES_FIXTURE_NOW, devicesFixtureHomes } from "./devices-fixtures";

// The Devices map — the frame's third popup, in the catalog (track DV; DESIGN.md §8 "The Devices map — the frame's
// third popup"; docs/UI_SYSTEM.md, Catalog fidelity): the SHIPPING view (`devices/DevicesView.tsx`) over fixture
// homes (`devices-fixtures.ts`), drawn open in a plate the size of the default window. The plate is the window: the
// scrim and the popup are drawn in it. A click on a device chooses it, as the product's does; its acts go nowhere.
// Plates: a busy day (three desktops and a phone), one desktop asleep with the reading this window kept, and this Mac
// not connected yet, with the onboarding's ghosts (TS-D7).

export type DevicesPlateState = "busy" | "asleep" | "alone";

const FACE = { face: { emoji: "🦊" }, seed: "catalog-you" };

export function DevicesPlate({ state }: { state: DevicesPlateState }): ReactElement {
  const [chosen, setChosen] = useState<string | null>(state === "asleep" ? "dev-tower" : null);
  const homes = devicesFixtureHomes(state);
  const alone = state === "alone";
  return (
    <div className="vf-ds-history-plate" data-state={`devices-${state}`}>
      <DevicesView
        open
        layout={pluginsLayout(1180, 780)}
        face={FACE}
        account={
          alone
            ? { words: "This Mac only", login: false, connected: false }
            : { words: "you@example.com", login: true, connected: true }
        }
        homes={homes}
        alone={alone}
        chosen={chosen}
        arrival={0}
        reducedMotion
        now={DEVICES_FIXTURE_NOW}
        onChoose={setChosen}
        onClose={() => undefined}
        onAddDevice={() => undefined}
        onSettings={() => undefined}
        onShowInGodview={() => undefined}
        onConnect={() => undefined}
      />
    </div>
  );
}
