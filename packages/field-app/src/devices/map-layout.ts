import type { Home, PhoneDevice } from "./homes";

// DV-D2 A (DESIGN.md §8 "The Devices map", "Where each stands") — WHERE EACH DEVICE STANDS ON THE MAP, pure: your face
// at the centre, this desktop at its left, the others on the right half of an ellipse about your face, a phone above
// the midpoint between your face and its home. Every number is the entry's; the page placed its three desktops and one
// phone by hand, and this is the lead's rule for any number of them.

/** The map's own sizes (§8): a desktop's circle 68 (its middle up to 28), its other profiles' 38 at 76 from its
 * centre, its sessions' ring 44 from its centre; your face 62 across. */
export const MAP = Object.freeze({
  face: 62,
  home: 68,
  homeMiddle: 28,
  moon: 38,
  moonAt: 76,
  moonAngles: [-36, 4, 44, 84, -76] as readonly number[],
  ring: 44,
  bead: 2.7,
  phone: 44,
  phoneMark: 24,
  ghost: 48,
  edge: 6,
});

export interface Spot {
  readonly x: number;
  readonly y: number;
}

export interface MapLayout {
  readonly face: Spot;
  /** each desktop's centre, by roster id */
  readonly homes: ReadonlyMap<string, Spot>;
  /** each phone's centre, by roster id */
  readonly phones: ReadonlyMap<string, Spot>;
  /** while this Mac is alone (TS-D7): the onboarding's two ghosts */
  readonly ghosts: readonly (Spot & {
    readonly name: string;
    readonly kind: "phone" | "computer";
  })[];
}

const rad = (deg: number): number => (deg * Math.PI) / 180;

/** A point `r` from `c` at `deg` (0° is to the right, angles grow clockwise on screen). */
export function around(c: Spot, r: number, deg: number): Spot {
  return { x: c.x + r * Math.cos(rad(deg)), y: c.y + r * Math.sin(rad(deg)) };
}

/** The peers' angles on the right: two at ±40°, widening 10° for each more, to ±80°; one alone at 0°. */
export function peerAngles(count: number): number[] {
  if (count <= 0) return [];
  if (count === 1) return [0];
  const span = Math.min(80, 40 + 10 * (count - 2));
  return Array.from({ length: count }, (_, i) => -span + (2 * span * i) / (count - 1));
}

export function mapLayout(
  width: number,
  height: number,
  homes: readonly Pick<Home, "id" | "self">[],
  phones: readonly Pick<PhoneDevice, "id" | "home">[],
  alone: boolean,
): MapLayout {
  const face: Spot = { x: width * 0.5, y: height * 0.47 };
  const rx = width * 0.31;
  const ry = height * 0.36;
  const placed = new Map<string, Spot>();
  const self = homes.find((home) => home.self);
  if (self !== undefined) placed.set(self.id, { x: face.x - rx, y: face.y });
  const peers = homes.filter((home) => !home.self);
  peerAngles(peers.length).forEach((deg, i) => {
    const peer = peers[i];
    if (peer !== undefined)
      placed.set(peer.id, {
        x: face.x + rx * Math.cos(rad(deg)),
        y: face.y + ry * Math.sin(rad(deg)),
      });
  });
  const phoneSpots = new Map<string, Spot>();
  const top = height * 0.1;
  const taken = new Map<number, number>();
  phones.forEach((phone, i) => {
    const home = phone.home === undefined ? undefined : placed.get(phone.home);
    const x =
      home === undefined
        ? face.x + (i % 2 === 0 ? -1 : 1) * 70 * Math.ceil(i / 2)
        : (face.x + home.x) / 2;
    // two phones over one point stand 70 apart
    const key = Math.round(x);
    const seen = taken.get(key) ?? 0;
    taken.set(key, seen + 1);
    phoneSpots.set(phone.id, { x: x + seen * 70, y: top });
  });
  const ghosts = alone
    ? [
        { x: width * 0.79, y: height * 0.25, name: "Your phone", kind: "phone" as const },
        { x: width * 0.77, y: height * 0.71, name: "Another computer", kind: "computer" as const },
      ]
    : [];
  return { face, homes: placed, phones: phoneSpots, ghosts };
}

/** A label's shift to stay inside the map's 6 edge, from an estimate of its width (13/600 names at ~7.3 a character,
 * 11.5 lines at ~6.2). */
export function labelShift(x: number, name: string, line: string, width: number): number {
  const half = Math.max(name.length * 7.3, line.length * 6.2) / 2;
  if (x - half < MAP.edge) return MAP.edge - (x - half);
  if (x + half > width - MAP.edge) return width - MAP.edge - (x + half);
  return 0;
}

/** A wire from `a`'s edge (radius `ra`) to `b`'s (radius `rb`), as two points. */
export function wire(a: Spot, ra: number, b: Spot, rb: number): readonly [Spot, Spot] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  return [
    { x: a.x + (dx / length) * ra, y: a.y + (dy / length) * ra },
    { x: b.x - (dx / length) * rb, y: b.y - (dy / length) * rb },
  ];
}
