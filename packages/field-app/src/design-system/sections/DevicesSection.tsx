import type { ReactElement } from "react";
import { Section, Specimen } from "../catalog-ui";
import { DevicesPlate } from "../DevicesPreview";

// The Devices map (track DV, DV-D2 A; DESIGN.md §8 "The Devices map — the frame's third popup"): the frame's third
// popup on fixture homes — the shipping view on a busy day, with a desktop asleep, and while this Mac is alone.

export function DevicesSection(): ReactElement {
  return (
    <Section
      id="devices"
      index="11c"
      eyebrow="Devices"
      title="The frame's third popup"
      description="Every desktop you connect is a home for agents. Your face at the centre, each desktop on a wire around it, its own profile's meter with its machine in the middle, its other profiles beside it and its sessions orbiting; a phone tethered to its home. The card says the chosen device."
    >
      <Specimen
        title="A busy day — three desktops and a phone"
        source="devices/DevicesView.tsx"
        bleed
      >
        <DevicesPlate state="busy" />
      </Specimen>
      <Specimen
        title="One desktop asleep, drawn from the reading this window kept"
        source="devices/homes.ts · devices/home-reads.ts"
        bleed
      >
        <DevicesPlate state="asleep" />
      </Specimen>
      <Specimen
        title="This Mac alone, with the onboarding's ghosts"
        source="devices/map-layout.ts"
        bleed
      >
        <DevicesPlate state="alone" />
      </Specimen>
    </Section>
  );
}
