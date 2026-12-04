import { type ComposeOptions, defineStruct } from "@vibecook/ice/desk/engine";
import { kitWgsl, type ShaderText } from "@vibecook/ice/desk/kit";
import { AT_WORK_ATLAS, AT_WORK_STICKER } from "./at-work-atlas";
import { AT_WORK } from "./at-work-model";
import { AT_WORK_ROWS, AT_WORK_SHADER, glslFloat } from "./at-work-shader";

/**
 * THE AT-WORK SHADER IN WGSL (GP-6c V1, 2026-12-03; DESIGN.md §8 "At work on the mat", §5 "The ink's light"). The marks
 * drawn by the desk's host pass (`at-work-pass.ts`, ICE petition I63) inside ICE's own frame, on ICE's device.
 *
 * TWO SHADERS, FOR NOW. This is a port of `at-work-shader.ts`'s `AT_WORK_VS` and `AT_WORK_FS`, which the overlay still
 * draws with: the layer switches over to the host pass in the next slice (V3), and the GLSL retires with its WebGL2
 * path then. Until it does, both stand, and a change to the look is made in both.
 *
 * THE SAME MATHS IN THE SAME ORDER. Every function below carries the lines of `at-work-shader.ts` it ports. What
 * differs is WGSL's, never the look's:
 * - the rows are a storage `array<vec4f>` read by index (`row(r, t)` = `rows[r · ROW_TEXELS + t]`) where the GLSL
 *   fetched texels of an RGBA32F texture; `packAtWork` writes them unchanged;
 * - the vertex and instance are WGSL's builtins; the draw is the GLSL's own 4-vertex strip an instance
 *   (`triangle-strip`, the corner `(vertex & 1, vertex >> 1)`), the pass's topology;
 * - the GLSL's uniforms are ONE struct, `AtWorkUniforms` (`aw`); its `out` and `inout` parameters are returned vectors
 *   or `ptr<function, …>`; its `mod` is `gmod` (WGSL's `%` truncates, GLSL's `mod` floors), its ternaries `select` or
 *   `if`, its `atan(y, x)` `atan2`;
 * - its `hash12` and `valueNoise` are the kit's `hash12` and `value_noise`, the same maths number for number
 *   (`mat.wgsl`): composed through `kitWgsl`, a second declaration of either would not compile.
 *
 * ONE INTENDED DIFFERENCE: THE LIGHT (DESIGN.md §5, amended 2026-12-03). The GLSL lit every mark at one constant gobo,
 * the lit mat's mean light 0.71 (`AT_WORK_MEAN_LIGHT`). Here each fragment reads the mat's own: the kit's `lit_gobo` at
 * the fragment's world point, through the root slot's view block `u` and its gobo, composed with the kit's `view` and
 * `light` pieces, as an object reads it. The world point is found from THIS target's camera in `aw.camera`, never `u`'s:
 * in a held frame the root view block holds the hand's camera (ICE's hand-off, "TWO HAZARDS"), so `u` is bound for the
 * light alone. Under a flat, fully lit mat the gobo is 1 and the two shaders agree with the GLSL lit at 1; under a
 * plate's shadow the mark darkens with the objects beside it.
 *
 * NO INK IS WRITTEN HERE, as in the GLSL: every colour is a uniform read from a root token, an ink in the rows, a
 * printed star's palette in the atlas, or the theme's light. The only colours spelled are light: 0 and 1, and the
 * printed star's warm eyes by night, `EYE_NIGHT`, named once (`at-work-shader.test.ts` holds this text to it too).
 */

const R = AT_WORK_ROWS;
const L = AT_WORK_SHADER;
const A = AT_WORK_ATLAS;
const S = AT_WORK_STICKER;
const SEAT = AT_WORK.seat;
const f = glslFloat;

/** GP-6c (2026-12-03): the GLSL's uniforms as one block, field for uniform (`uView` → `view`, …), plus `camera`: THIS
 * target's camera, which places each fragment on the desk for the mat's light. `castDay` is the GLSL's `uCast` (`cast`
 * is a word WGSL keeps); `light.x` is the night, and `light.y`, the overlay's constant, is not read here. */
export const AtWorkUniforms = defineStruct("AtWorkUniforms", [
  // the view, CSS px (width, height), its device px per CSS px, —
  ["view", "vec4f"],
  // the view's world top-left and its zoom (HostFrame.view): a fragment's world point is camera.xy + screen / zoom
  ["camera", "vec4f"],
  // the theme's night, —, —, —
  ["light", "vec4f"],
  // the theme's night model: lux, exposure, snow, fill; the Moon, the rods, the Eigengrau
  ["moonlight", "vec4f"],
  ["moon", "vec3f"],
  ["rod", "vec3f"],
  ["eigen", "vec3f"],
  // the root tokens (`atWorkShaderColours`)
  ["print", "vec3f"],
  ["castDay", "vec3f"],
  ["castNight", "vec3f"],
  ["paper", "vec3f"],
  ["cut", "vec4f"],
  // where the marks keep off the pencil, and the silhouette of the object in hand
  ["pencilBox", "vec4f"],
  ["pencilTurn", "vec4f"],
  ["handBox", "vec4f"],
  ["handTurn", "vec4f"],
  // the atlas's cells a row and its rows; the draw's objects, seats and first seat row
  ["atlasGrid", "vec2f"],
  ["objects", "i32"],
  ["seats", "i32"],
  ["firstSeat", "i32"],
] as const);

/** The pass's bindings, in `at-work-pass.ts`'s layout order. */
export const AT_WORK_BINDING = {
  view: 0,
  gobo: 1,
  goboSampler: 2,
  noise: 3,
  noiseSampler: 4,
  uniforms: 5,
  rows: 6,
  atlas: 7,
  atlasSampler: 8,
} as const;

const B = AT_WORK_BINDING;

/** GP-6c V1 (2026-12-03): the marks' own WGSL — the GLSL's constants, the bindings, every function and both entries.
 * What the kit composes before it (`atWorkShader`): `MatUniforms` and `AtWorkUniforms`, then `mat.wgsl`'s light. */
export const AT_WORK_WGSL = `// ---- the rows' layout and the shader's numbers (at-work-shader.ts 357–391, 507–534: HEAD's and the stages' consts)
const ROW_TEXELS: i32 = ${R.texels};
const O_FRAME: i32 = ${R.object.frame};
const O_TURN: i32 = ${R.object.turn};
const O_STROKES: i32 = ${R.object.strokes};
const S_MOTION: i32 = ${R.stroke.motion};
const S_INK: i32 = ${R.stroke.ink};
const S_DEEP: i32 = ${R.stroke.deep};
const S_LEAN_A: i32 = ${R.stroke.leanA};
const S_LEAN_B: i32 = ${R.stroke.leanB};
const S_HAND: i32 = ${R.stroke.hand};
const S_WIDTH: i32 = ${R.stroke.width};
const E_PLACE: i32 = ${R.seat.place};
const E_INK: i32 = ${R.seat.ink};
const E_LEAN_A: i32 = ${R.seat.leanA};
const E_LEAN_B: i32 = ${R.seat.leanB};
const E_HAND: i32 = ${R.seat.hand};
const E_RING: i32 = ${R.seat.ring};
const E_CREW: i32 = ${R.seat.crew};
const E_CREW_INK: i32 = ${R.seat.crewInk};
const E_CREW_A: i32 = ${R.seat.crewLeanA};
const E_CREW_B: i32 = ${R.seat.crewLeanB};
const PIECES: i32 = ${R.pieces};
const MOST: i32 = ${R.strokes};
const FORM_STARLIGHT: f32 = ${f(R.form.starlight)};
const FORM_LINE: f32 = ${f(R.form.line)};
const SEAT_COUNT: f32 = ${f(R.seatForm.count)};
const SEAT_STAR: f32 = ${f(R.seatForm.star)};
const QUAD_REACH: f32 = ${f(L.quadReach)};
const SEAT_REACH: f32 = ${f(L.seatReach)};
const PI: f32 = 3.14159265359;
const IRID: f32 = ${f(L.irid)};
const BAND_REACH: f32 = ${f(L.bandReach)};
const PENCIL_BAND: f32 = ${f(L.pencilBand)};
const TOOTH: f32 = ${f(L.tooth)};
const FLECK: f32 = ${f(L.fleck)};
const TO_LIGHT = vec2f(${f(L.toLight[0])}, ${f(L.toLight[1])});
const STROKE_SHADOW = vec2f(${f(L.strokeShadow[0])}, ${f(L.strokeShadow[1])});
// a sticker cell is 160 texels for a 72-texel (24-unit) mark, its fields reaching 42 texels
const CELL_UNITS: f32 = ${f(A.cell / (A.mark / A.units))};
const MARK_UNITS: f32 = ${f(A.units)};
const SPREAD_FRAC: f32 = ${f(A.spread / A.cell)};
const STICKER: f32 = ${f(S.scale)};
const FOIL: f32 = ${f(S.foil)};
const EDGE: f32 = ${f(S.edge)};
const CUT: f32 = ${f(S.cut)};
// a worn star: its cell in ink px (its radius is 36 texels of 160), its channel, its fillet, its own lean
const CREW_BOX: f32 = ${f((A.cell / A.star) * S.crew.radius)};
const CREW_CHAN: f32 = ${f(S.crew.channel)};
const CREW_FILLET: f32 = ${f(S.crew.fillet)};
const CREW_TILT: f32 = ${f((S.crew.tilt * Math.PI) / 180)};
// the seats down the object's right side (the model's AT_WORK.seat)
const SEAT_FIRST: f32 = ${f(SEAT.first)};
const SEAT_APART: f32 = ${f(SEAT.apart)};
const SEAT_DEEPEST: f32 = ${f(SEAT.deepest)};
// the printed star's eyes by night: a warm light, not ink, the code's own number as the press
// keeps its lamp (DESIGN.md §5)
const EYE_NIGHT = vec3f(1.0, 0.99, 0.965);

// ---- the bindings: the root slot's view block and its gobo and noise for the light alone; the marks' own block, rows
// and atlas
@group(0) @binding(${B.view}) var<uniform> u: MatUniforms;
@group(0) @binding(${B.gobo}) var gobo_tex: texture_2d<f32>;
@group(0) @binding(${B.goboSampler}) var gobo_samp: sampler;
@group(0) @binding(${B.noise}) var noise_tex: texture_2d<f32>;
@group(0) @binding(${B.noiseSampler}) var noise_samp: sampler;
@group(0) @binding(${B.uniforms}) var<uniform> aw: AtWorkUniforms;
@group(0) @binding(${B.rows}) var<storage, read> rows: array<vec4f>;
@group(0) @binding(${B.atlas}) var atlas_tex: texture_2d<f32>;
@group(0) @binding(${B.atlasSampler}) var atlas_samp: sampler;

// at-work-shader.ts 395: one texel of a record
fn row(r: i32, t: i32) -> vec4f { return rows[r * ROW_TEXELS + t]; }

// ---- the vertex stage (at-work-shader.ts 400–480)
struct AtWorkVarying {
  @builtin(position) clip: vec4f,
  @location(0) @interpolate(flat) kind: i32,
  @location(1) @interpolate(flat) record: i32,
  @location(2) local: vec2f,
  @location(3) screen: vec2f,
}

const SQRT_HALF: f32 = 0.70710678;
// the eight pieces: the top, right, bottom and left edges, then the corners clockwise from the top right
const SIDES = array<vec2f, 8>(
  vec2f(0.0, -1.0), vec2f(1.0, 0.0), vec2f(0.0, 1.0), vec2f(-1.0, 0.0),
  vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0), vec2f(-1.0, -1.0)
);

// at-work-shader.ts 415–420: one axis of a piece: the strip out on its side, or the span between
fn spanOf(side: f32, inner: f32, outer: f32) -> vec2f {
  if (side < -0.5) { return vec2f(-outer, -inner); }
  if (side > 0.5) { return vec2f(inner, outer); }
  return vec2f(-inner, inner);
}

// at-work-shader.ts 422–479: each instance is a band piece or a seat; it lays its quad in its object's turn and hands
// the fragment its ink-px coordinate there
@vertex
fn vs(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> AtWorkVarying {
  var out: AtWorkVarying;
  let corner = vec2f(f32(vid & 1u), f32(vid >> 1u));
  let instance = i32(iid);
  let bands = aw.objects * PIECES;
  var centre: vec2f;
  var turn: vec4f;
  var local: vec2f;
  if (instance < bands) {
    let o = instance / PIECES;
    let piece = instance - o * PIECES;
    let frame = row(o, O_FRAME);
    turn = row(o, O_TURN);
    let strokes = row(o, O_STROKES);
    let zs = max(turn.w, 0.1);
    let B = frame.zw / zs;
    let r = min(turn.z / zs, min(B.x, B.y));
    let n = i32(strokes.x + 0.5);
    let first = i32(strokes.y + 0.5);
    var lo = 1e9;
    var hi = -1e9;
    for (var k = 0; k < MOST; k++) {
      if (k >= n) { break; }
      let g = row(first + k, S_MOTION).y;
      lo = min(lo, g);
      hi = max(hi, g);
    }
    out.kind = 0;
    out.record = o;
    if (n <= 0) {
      // nothing to draw round it: the quad folds to a point
      out.local = vec2f(0.0);
      out.screen = vec2f(0.0);
      out.clip = vec4f(0.0, 0.0, 0.0, 1.0);
      return out;
    }
    // how far in from the edge the band reaches, and the inner box that keeps clear of it even at a round corner
    let din = max(QUAD_REACH - lo, 0.0);
    let inset = max(din, r * (1.0 - SQRT_HALF) + din * SQRT_HALF);
    let inner = max(B - inset, vec2f(0.0));
    let outer = B + hi + QUAD_REACH;
    let side = SIDES[piece];
    let sx = spanOf(side.x, inner.x, outer.x);
    let sy = spanOf(side.y, inner.y, outer.y);
    local = vec2f(mix(sx.x, sx.y, corner.x), mix(sy.x, sy.y, corner.y));
    centre = frame.xy;
  } else {
    let s = aw.firstSeat + instance - bands;
    let place = row(s, E_PLACE);
    turn = row(i32(place.z + 0.5), O_TURN);
    out.kind = 1;
    out.record = s;
    local = (corner * 2.0 - 1.0) * SEAT_REACH;
    centre = place.xy;
  }
  out.local = local;
  let p = local * max(turn.w, 0.1);
  out.screen = centre + vec2f(turn.x * p.x - turn.y * p.y, turn.y * p.x + turn.x * p.y);
  out.clip = vec4f(out.screen.x / aw.view.x * 2.0 - 1.0, 1.0 - out.screen.y / aw.view.y * 2.0, 0.0, 1.0);
  return out;
}

// ---- small tools (at-work-shader.ts 536–571; hash12 and valueNoise are the kit's hash12 and value_noise)
// at-work-shader.ts 541–546
fn hash11(p0: f32) -> f32 {
  var p = fract(p0 * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
// at-work-shader.ts 555–560
fn n1(x: f32) -> f32 {
  let i = floor(x);
  var f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash11(i), hash11(i + 1.0), f);
}
// at-work-shader.ts 561
fn linstep(a: f32, b: f32, x: f32) -> f32 { return clamp((x - a) / max(b - a, 1e-5), 0.0, 1.0); }
// at-work-shader.ts 562–563: pow(x, 2.0) as a square
fn sq(x: f32) -> f32 { return x * x; }
// at-work-shader.ts 564–565: luma, as arithmetic
fn luma(c: vec3f) -> f32 { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
// GLSL's mod, which floors (WGSL's % truncates): x − y·floor(x / y)
fn gmod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
// at-work-shader.ts 567–571: premultiplied: lay colour c at alpha a over what lies here
fn lay(acc: ptr<function, vec4f>, c: vec3f, a: f32) {
  let k = clamp(a, 0.0, 1.0);
  *acc = vec4f(c * k, k) + *acc * (1.0 - k);
}

// ---- the light: the mat's own gobo by day, the theme's night model by night (at-work-shader.ts 573–603)
// at-work-shader.ts 574
fn sunDOf(gobo: f32) -> f32 { return pow(mix(1.0, 0.5 + 0.5 * gobo, 0.975), 1.0 / 2.2); }
// at-work-shader.ts 575–578
fn toLinear1(c: f32) -> f32 {
  if (c <= 0.04045) { return c / 12.92; }
  return pow((c + 0.055) / 1.055, 2.4);
}
fn toLinear(c: vec3f) -> vec3f { return vec3f(toLinear1(c.r), toLinear1(c.g), toLinear1(c.b)); }
fn encode1(c: f32) -> f32 {
  if (c < 0.0031308) { return c * 12.92; }
  return 1.055 * pow(c, 1.0 / 2.4) - 0.055;
}
fn encode(c: vec3f) -> vec3f { return vec3f(encode1(c.r), encode1(c.g), encode1(c.b)); }
// at-work-shader.ts 579–588
fn photopic(c: vec3f) -> f32 { return 0.2126729 * c.r + 0.7151522 * c.g + 0.072175 * c.b; }
fn scotopic(c: vec3f) -> f32 {
  let x = 0.4124564 * c.r + 0.3575761 * c.g + 0.1804375 * c.b;
  let y = photopic(c);
  let z = 0.0193339 * c.r + 0.119192 * c.g + 0.9503041 * c.b;
  return y * (1.33 * (1.0 + (y + z) / max(x, 1e-6)) - 1.68);
}
fn mesopic(lum: f32) -> f32 {
  return clamp(0.767 + 0.3334 * log(max(lum, 1e-9)) * 0.4342944819, 0.0, 1.0);
}
// at-work-shader.ts 589–597: the mat's night model on a linear albedo, as the theme's MatLight states it
fn moonlit(albedo: vec3f, gobo: f32, noise: f32) -> vec3f {
  let shade = aw.moonlight.w + (1.0 - aw.moonlight.w) * gobo;
  let cone = albedo * aw.moon * shade;
  let rod = max(scotopic(cone), 0.0) / scotopic(vec3f(1.0));
  let lum = aw.moonlight.x * photopic(cone) * 0.3183098862;
  let see = mix(rod * aw.rod, cone, mesopic(lum));
  return encode(aw.eigen + see * aw.moonlight.y) + (noise - 0.5) * aw.moonlight.z;
}
// at-work-shader.ts 598–603: a sticker's paper under the one light, untinted (no token holds a shade's tint)
fn litPaper(a: vec3f, gobo: f32, night: f32, noise: f32) -> vec3f {
  let day = a * sunDOf(gobo);
  if (night <= 0.0) { return day; }
  return mix(day, moonlit(toLinear(a), gobo, noise), night);
}

// ---- the rounded box: its distance, its outward normal, the length along it (at-work-shader.ts 605–647)
// at-work-shader.ts 606–610
fn sdRoundBox(p: vec2f, b: vec2f, r0: f32) -> f32 {
  let r = min(r0, min(b.x, b.y));
  let q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2f(0.0))) - r;
}
// at-work-shader.ts 611–619
fn gradRoundBox(p: vec2f, b: vec2f, r0: f32) -> vec2f {
  let r = min(r0, min(b.x, b.y));
  let w = abs(p) - (b - r);
  let s = vec2f(select(1.0, -1.0, p.x < 0.0), select(1.0, -1.0, p.y < 0.0));
  let q = max(w, vec2f(0.0));
  let l = length(q);
  if (max(w.x, w.y) > 0.0 && l > 1e-5) { return s * q / l; }
  return s * select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), w.x > w.y);
}
// at-work-shader.ts 620–647: arc length along the rounded box (half B, corner R), clockwise on screen from the top's
// centre → x; its perimeter P → y (the GLSL's \`out float P\`)
fn arcS(p: vec2f, B: vec2f, R0: f32) -> vec2f {
  let R = min(R0, min(B.x, B.y));
  let c = max(B - R, vec2f(1e-3));
  let qc = 1.5707963 * R;
  let P = 4.0 * (c.x + c.y) + 4.0 * qc;
  let a = abs(p);
  let corner = a.x > c.x && a.y > c.y;
  if (!corner) {
    var horiz = (B.y - a.y) < (B.x - a.x);
    if (a.x <= c.x && a.y > c.y) {
      horiz = true;
    } else if (a.y <= c.y && a.x > c.x) {
      horiz = false;
    }
    if (horiz) {
      let x = clamp(p.x, -c.x, c.x);
      if (p.y < 0.0) {
        if (x >= 0.0) { return vec2f(x, P); }
        return vec2f(P + x, P);
      }
      return vec2f(c.x + 2.0 * qc + 2.0 * c.y + (c.x - x), P);
    }
    let y = clamp(p.y, -c.y, c.y);
    if (p.x > 0.0) { return vec2f(c.x + qc + (y + c.y), P); }
    return vec2f(3.0 * c.x + 3.0 * qc + 2.0 * c.y + (c.y - y), P);
  }
  let v = p - c * sign(p);
  let th = atan2(v.y, v.x);
  if (p.x > 0.0 && p.y < 0.0) { return vec2f(c.x + R * (th + 1.5707963), P); }
  if (p.x > 0.0) { return vec2f(c.x + qc + 2.0 * c.y + R * th, P); }
  if (p.y > 0.0) { return vec2f(3.0 * c.x + 2.0 * qc + 2.0 * c.y + R * (th - 1.5707963), P); }
  return vec2f(3.0 * c.x + 3.0 * qc + 4.0 * c.y + R * (th + PI), P);
}

// ---- iridescence: four stops round the ink (itself, a lean, a pearl, the other lean) (at-work-shader.ts 649–659)
fn irid(C: vec3f, Ia: vec3f, Ib: vec3f, ph: f32) -> vec3f {
  let a = fract(ph) * 4.0;
  var t = fract(a);
  t = t * t * (3.0 - 2.0 * t);
  let pearl = mix(C, vec3f(1.0), 0.7);
  if (a < 1.0) { return mix(C, Ia, t); }
  if (a < 2.0) { return mix(Ia, pearl, t); }
  if (a < 3.0) { return mix(pearl, Ib, t); }
  return mix(Ib, C, t);
}

// ---- where a stroke starts: under its own seat (at-work-shader.ts 661–669)
fn seamOff(rank: f32, hb: vec2f, r: f32) -> f32 {
  let cy = max(hb.y - min(r, min(hb.x, hb.y)), 1.0);
  return min(SEAT_FIRST + SEAT_APART * rank, SEAT_DEEPEST * cy);
}
fn seamS(rank: f32, hb: vec2f, r: f32, B: vec2f, R: f32) -> f32 {
  let Rm = min(R, min(B.x, B.y));
  return max(B.x - Rm, 1e-3) + 1.5707963 * Rm + seamOff(rank, hb, r);
}

// ---- the sticker's fields, cells laid in a grid (at-work-shader.ts 671–698)
// at-work-shader.ts 672–677
fn cellUv(cell: f32, uv: vec2f) -> vec2f {
  let cols = max(aw.atlasGrid.x, 1.0);
  let col = gmod(cell, cols);
  let rank = floor(cell / cols);
  return vec2f((col + uv.x) / cols, (rank + uv.y) / max(aw.atlasGrid.y, 1.0));
}
// at-work-shader.ts 678–684: printed: the mark itself (R); else its silhouette with its holes filled (G)
fn glyphField(cell: f32, v: vec2f, box: f32, printed: bool) -> f32 {
  let uv = v / box + 0.5;
  if (uv.x <= 0.004 || uv.x >= 0.996 || uv.y <= 0.004 || uv.y >= 0.996) { return SPREAD_FRAC * box; }
  let tx = textureSampleLevel(atlas_tex, atlas_samp, cellUv(cell, uv), 0.0).rg;
  return (0.5 - select(tx.g, tx.r, printed)) * 2.0 * SPREAD_FRAC * box;
}
// at-work-shader.ts 685–693: a printed star's eyes (x) and outline (y), ink px; outside its cell it is far away
fn starField(cell: f32, v: vec2f, box: f32) -> vec2f {
  let uv = v / box + 0.5;
  if (uv.x <= 0.004 || uv.x >= 0.996 || uv.y <= 0.004 || uv.y >= 0.996) { return vec2f(1e3); }
  let tx = textureSampleLevel(atlas_tex, atlas_samp, cellUv(cell, uv), 0.0).rg;
  var d = (0.5 - tx) * 2.0 * SPREAD_FRAC * box;
  if (tx.g < 0.02) { d.y = 1e3; }
  return d;
}
// at-work-shader.ts 694–698: two shapes joined with a fillet of k where they meet
fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
  return min(a, b) - h * h * k * 0.25;
}

// ---- the marker (at-work-shader.ts 700–926)
// at-work-shader.ts 700–713: the hand at arc position tau: how far it strays → x, how wide the nib lies → y (the GLSL's
// \`out wob\`, \`out hw\`)
fn hand(tau: f32, P: f32, Tend: f32, seed: f32, turn: f32, nib: f32, hw0: f32, spk: f32) -> vec2f {
  var wob = 4.4 * (n1(tau / 150.0 + seed * 17.31) - 0.5) + 1.8 * (n1(tau / 41.0 + seed * 5.77) - 0.5)
    + 0.6 * (n1(tau / 11.0 + seed * 9.1) - 0.5);
  wob += 1.0 * sin(6.2831853 * 3.0 * tau / P + seed * 4.7);
  wob -= turn;
  // it does not close on itself: the end comes in wide of the start, crosses over it, and runs on a little
  wob += (3.2 * smoothstep(P - 80.0, P, tau) * (1.0 - 2.1 * smoothstep(P, Tend, tau))
    - 1.6 * (1.0 - smoothstep(0.0, 60.0, tau))) * (1.0 - spk);
  var hw = hw0 * (0.87 + 0.26 * n1(tau / 57.0 + seed * 3.1)) * nib;
  hw *= 1.0 + 0.2 * (1.0 - smoothstep(0.0, 9.0, tau));
  hw *= mix(mix(0.5, 1.0, smoothstep(0.0, 26.0, Tend - tau)), 1.0, spk);
  return vec2f(wob, hw);
}
// at-work-shader.ts 714–722: the wet stretch: the nib while a line is drawn or wiped, the pass over it while work runs
fn beadAt(A: vec4f, t: f32, P: f32, Tend: f32) -> f32 {
  if (A.w <= 0.001) { return 0.0; }
  var head = gmod(A.z, P);
  if (A.x < 0.999) { head = gmod(A.x * Tend, P); }
  let dl = gmod(head - t + P, P);
  let nh = min(dl, P - dl);
  return A.w * (exp(-(nh * nh) / 170.0)
    + 0.7 * exp(-dl / 180.0) * (1.0 - smoothstep(0.5 * P, 0.8 * P, dl)));
}
// at-work-shader.ts 723–732: the ink film across the line: raised at both rims, streaked by the nib's fibres, broken
// where it ran dry → x its height, y the fibre, z the rim (the GLSL's \`out fib\`, \`out rim\`)
fn film(v: f32, x: f32, tau: f32, seed: f32, dry: f32) -> vec3f {
  let av = abs(v);
  let rim = exp(-sq((av - 0.86) / 0.11));
  let f1 = value_noise(vec2f(x / 2.2 + seed * 7.0, tau / 76.0));
  let f2 = value_noise(vec2f(x / 0.95 + seed * 3.0, tau / 29.0));
  let fib = smoothstep(0.18, 0.82, 0.5 * f1 + 0.5 * f2);
  let gaps = mix(1.0, smoothstep(0.3, 0.52, 0.4 * f1 + 0.6 * f2 + 0.2 * rim - 0.14 * dry), dry);
  let h = (0.78 + 0.22 * rim) * (0.7 + 0.3 * fib) * gaps * (1.0 - smoothstep(0.92, 1.08, av));
  return vec3f(h, fib, rim);
}

// at-work-shader.ts 734–909: one stroke at this fragment
fn marker(s: i32, q0: vec2f, hb: vec2f, r: f32, cs: vec2f, aa: f32, night: f32, sunD: f32, clock: f32,
          acc: ptr<function, vec4f>, glow: ptr<function, vec3f>) {
  let A = row(s, S_MOTION);
  if (A.x <= 0.0005) { return; }
  let ink = row(s, S_INK);
  let dp = row(s, S_DEEP);
  let la = row(s, S_LEAN_A);
  let lb = row(s, S_LEAN_B);
  let hd = row(s, S_HAND);
  let C = ink.rgb;
  let deep = dp.rgb;
  let Ia = la.rgb;
  let Ib = lb.rgb;
  let level = ink.w;
  let seed = hd.x;
  let quiet = la.w;
  let op = hd.w;
  let hw0 = row(s, S_WIDTH).x;
  let gap = A.y;
  let Bx = hb + gap;
  let R = r + gap;
  var q = q0;
  q.x += hd.y;
  let d = sdRoundBox(q, Bx, R);
  if (abs(d) > BAND_REACH) { return; }
  let arcP = arcS(q, Bx, R);
  let P = arcP.y;
  let arc = arcP.x;
  let t = gmod(arc - seamS(dp.w, hb, r, Bx, R) + P, P);
  let Tend = P + lb.w;
  let T1 = A.x * Tend;
  let day = 1.0 - night;

  // the far band: a plain thin line in the ink, drawn on as the stroke is
  if (hd.z > FORM_LINE - 0.5) {
    // (DESIGN.md §8 "Zoom": under 24 px on screen only a 2 px line remains)
    let lineVis = 1.0 - smoothstep(T1 - 1.5, T1 + 1.5, t);
    let lineA = (1.0 - smoothstep(-aa, aa, abs(d) - hw0)) * lineVis * op;
    let lineC = mix(C, vec3f(luma(C)) * 0.86 + C * 0.06, 0.74 * quiet) * mix(1.0, sunD, 0.55 * day);
    lay(acc, lineC, lineA);
    return;
  }

  let Rm = min(R, min(Bx.x, Bx.y));
  let cw = abs(q) - (Bx - Rm);
  var bump = 0.0;
  if (cw.x > 0.0 && cw.y > 0.0) { bump = 2.0 * cw.x * cw.y / max(dot(cw, cw), 1e-3); }
  let ci = select(0.0, 1.0, q.x > 0.0) + select(0.0, 2.0, q.y > 0.0);
  let turn = (hash11(seed * 7.3 + ci * 1.91) - 0.3) * 3.6 * bump;
  let spk = select(0.0, 1.0, hd.z > FORM_STARLIGHT - 0.5);
  let Nl = gradRoundBox(q, Bx, R);
  let Ns = vec2f(cs.x * Nl.x - cs.y * Nl.y, cs.y * Nl.x + cs.x * Nl.y);
  // the nib is a chisel held at an angle: wider across it than along it
  let cr = 0.53 * Ns.y - 0.848 * Ns.x;
  let nib = (1.0 + 0.13 * (2.0 * cr * cr - 1.0)) * (1.0 + 0.08 * bump);
  let Ll = dot(Ns, TO_LIGHT);
  let shOff = dot(Ns, STROKE_SHADOW);
  var c0 = 0.0;
  var c1 = 0.0;
  var x0 = 0.0;
  var x1 = 0.0;
  var h0 = hw0;
  var h1 = hw0;
  var t0 = t;
  var t1 = t;
  var k0 = 0.5;
  var k1 = 0.5;
  var sh = 0.0;
  var gd = 60.0;
  for (var lap = 0; lap < 2; lap++) {
    let tau = t + f32(lap) * P;
    if (tau > Tend + 2.0) { continue; }
    let wh = hand(tau, P, Tend, seed, turn, nib, hw0, spk);
    let wob = wh.x;
    let hw = wh.y;
    // a felt nib leaves no straight edge
    let ro = 0.5 * (n1(tau / 13.0 + seed * 11.0) - 0.5)
      + 0.42 * (n1(tau / 4.7 + seed * 31.0) - 0.5) + 0.26 * (n1(tau / 1.9 + seed * 53.0) - 0.5);
    let ri = 0.5 * (n1(tau / 12.0 + seed * 23.0) - 0.5)
      + 0.42 * (n1(tau / 4.3 + seed * 43.0) - 0.5) + 0.26 * (n1(tau / 2.1 + seed * 61.0) - 0.5);
    let vis = 1.0 - smoothstep(T1 - 1.5, T1 + 1.5, tau);
    let x = d - wob;
    // the tooth under the nib, in the stroke's own coordinates (across, along), never the screen's (DESIGN.md §8)
    let tooth = value_noise(vec2f(x, tau) / TOOTH);
    var e = -x - (hw + ri);
    if (x > 0.0) { e = x - (hw + ro); }
    e += (tooth - 0.5) * 0.5;
    let c = (1.0 - smoothstep(-aa, aa, e)) * vis;
    if (lap == 0) {
      c0 = c;
      x0 = x;
      h0 = hw;
      t0 = tau;
      k0 = tooth;
    } else {
      c1 = c;
      x1 = x;
      h1 = hw;
      t1 = tau;
      k1 = tooth;
    }
    sh = max(sh, (1.0 - smoothstep(-0.7, 1.7, abs(x - shOff) - hw)) * vis);
    gd = min(gd, mix(60.0, max(e, 0.0), vis));
  }
  let cov = 1.0 - (1.0 - c0) * (1.0 - c1);
  if (cov <= 0.001 && sh <= 0.001 && gd > 32.0) { return; }
  // where the loop closed, the later lap lies on top
  let top = c1 > 0.02;
  let xs = select(x0, x1, top);
  let hws = select(h0, h1, top);
  let taus = select(t0, t1, top);
  let toothS = select(k0, k1, top);
  let twice = c0 * c1;
  let wet = beadAt(A, t, P, Tend);
  let w1 = clamp(wet, 0.0, 1.0);

  // where the nib ran dry: late in a long pull, and as it lifts; never at a corner, nor under the wet stretch
  let v = clamp(xs / max(hws, 0.5), -1.3, 1.3);
  var dry = smoothstep(0.5, 0.84, n1(taus / 160.0 + seed * 2.2));
  dry = max(dry, 0.9 * (1.0 - smoothstep(4.0, 34.0, Tend - taus)) * (1.0 - spk));
  dry *= (1.0 - 0.8 * bump) * (1.0 - clamp(wet * 1.6, 0.0, 1.0)) * smoothstep(10.0, 40.0, taus)
    * (1.0 - 0.7 * twice);
  let filmC = film(v, xs, taus, seed, dry);
  let hC = filmC.x;
  let fib = filmC.y;
  let rim = filmC.z;
  let dv = 0.16;
  let hP = film(v + dv, xs + dv * hws, taus, seed, dry).x;
  let hM = film(v - dv, xs - dv * hws, taus, seed, dry).x;
  let slope = (hP - hM) / (2.0 * dv);
  // how much of the mat it hides: all of it at the rims, less through the middle, none where the nib skipped
  let opq = clamp(0.7 + 0.26 * fib + 0.14 * rim + 0.3 * twice + 0.3 * w1, 0.0, 1.0);
  let aT = select(cov, c1, top) * smoothstep(0.02, 0.36, hC) * opq * (0.86 + 0.14 * toothS);
  let alpha = 1.0 - (1.0 - aT) * (1.0 - select(0.0, c0 * 0.9, top));

  // its colour: the ink, leaning through its neighbours as the film thins and the stroke turns; the rims stay true
  let dirPh = atan2(Ns.y, Ns.x) / 6.2831853 + seed * 0.37;
  let ph = dirPh + 0.6 * (fib - 0.5) + 0.3 * n1(taus / 130.0 + seed * 8.3) + 0.1 * v;
  var base = mix(C, irid(C, Ia, Ib, ph), 0.78 * IRID * (1.0 - 0.6 * rim));
  base *= 0.92 + 0.12 * fib + 0.03 * rim;
  base = mix(base, deep, 0.16 * twice * (1.0 - rim));
  // the film has a body: each rim has a flank toward the light and one away from it
  let rel = clamp(-slope * Ll * 0.5, -1.0, 1.0);
  let gloss = mix(0.1, 0.85, w1);
  var inkC = base * (1.0 + 0.16 * max(rel, 0.0) * day);
  inkC = mix(inkC, deep, 0.42 * max(-rel, 0.0) * day);
  inkC *= mix(1.0, sunD, 0.55 * day);
  inkC += mix(vec3f(1.0), irid(C, Ia, Ib, ph + 0.31), 0.6 * IRID) * pow(max(rel, 0.0), 1.5) * gloss
    * mix(sunD, 0.3, night);
  // wet: glossier, and the sheen runs through its colours along the line
  let sheen = irid(C, Ia, Ib, ph + taus / 90.0 - clock * 0.45);
  inkC = mix(inkC, sheen * (0.96 + 0.14 * day * sunD), 0.55 * w1 * IRID);
  inkC += vec3f(1.0) * 0.3 * smoothstep(0.8, 1.3, wet) * (1.0 - min(abs(v), 1.0))
    * mix(sunD, 0.5, night);
  // by night it is light, brightest where the ink is thickest
  let lum = base * (0.66 + 0.46 * hC + 0.3 * w1) + vec3f(1.0) * 0.05 * rim;
  inkC = mix(inkC, lum, night * clamp(0.35 + level, 0.0, 1.0));
  // the person's hand on it: matte and quiet
  inkC = mix(inkC, vec3f(luma(inkC)) * 0.86 + base * 0.06, 0.74 * quiet);

  let castC = mix(aw.castDay, aw.castNight, night);
  lay(acc, castC, sh * (1.0 - cov) * 0.46 * (1.0 - 0.7 * night) * op);
  lay(acc, inkC, alpha * op);

  // flecks in the ink that catch the light, a few at a time, by night only (DESIGN.md §5)
  let cellp = floor(vec2f(xs, taus) / FLECK);
  let hsh = hash12(cellp + seed * 13.0);
  var tw = 0.5 + 0.5 * sin(clock * (0.9 + 2.6 * fract(hsh * 17.0)) + hsh * 50.0);
  tw *= tw * tw;
  let catchL = 0.55 * night;
  *glow += irid(C, Ia, Ib, hsh * 9.0) * step(0.945, hsh) * tw * alpha * catchL * (0.3 + 0.9 * w1)
    * IRID * (1.0 - quiet) * op;
  // its light (DESIGN.md §5): a tight lip and a wide glow, added; by day the edge stays crisp
  let lip = pow(1.0 - linstep(0.0, 5.0, gd), 3.0);
  let spill = pow(1.0 - linstep(0.0, 30.0, gd), 4.0);
  let fringe = mix(C, irid(C, Ia, Ib, dirPh + taus / 400.0 + 0.4), 0.5 * IRID);
  *glow += (C * lip * 0.36 * mix(0.2, 1.0, night) + fringe * spill * 0.3 * mix(0.3, 1.0, night))
    * level * (1.0 + 1.8 * w1) * (1.0 - quiet) * op;
}

// at-work-shader.ts 911–926: every stroke of a band piece's object; its light the mat's own gobo here (GP-6c)
fn bandFrag(o: i32, q: vec2f, aaCss: f32, gobo: f32, acc: ptr<function, vec4f>, glow: ptr<function, vec3f>) {
  let frame = row(o, O_FRAME);
  let turn = row(o, O_TURN);
  let strokes = row(o, O_STROKES);
  let zs = max(turn.w, 0.1);
  let hb = frame.zw / zs;
  let r = turn.z / zs;
  let night = aw.light.x;
  let sunD = sunDOf(gobo);
  let n = i32(strokes.x + 0.5);
  let first = i32(strokes.y + 0.5);
  for (var k = 0; k < MOST; k++) {
    if (k >= n) { break; }
    marker(first + k, q, hb, r, turn.xy, aaCss / zs, night, sunD, strokes.z, acc, glow);
  }
}

// ---- the sticker (at-work-shader.ts 928–1077): the agent's mark die-cut on foil in its ink, printed in the print
// ink, a paper edge, a cut line, a shadow, its own small angle; a count is paper alone; a spark's free star throws only
// its shadow. Its light the mat's own gobo here (GP-6c)
fn seatFrag(s: i32, local: vec2f, aaCss: f32, gobo: f32, acc: ptr<function, vec4f>, glow: ptr<function, vec3f>) {
  let place = row(s, E_PLACE);
  let ink = row(s, E_INK);
  let pres = ink.w;
  if (pres <= 0.001) { return; }
  let o = i32(place.z + 0.5);
  let form = place.w;
  let turn = row(o, O_TURN);
  let zs = max(turn.w, 0.1);
  let aa = aaCss / zs;
  let clock = row(o, O_STROKES).z;
  let night = aw.light.x;
  let sunD = sunDOf(gobo);
  let la = row(s, E_LEAN_A);
  let lb = row(s, E_LEAN_B);
  let hd = row(s, E_HAND);
  let rg = row(s, E_RING);
  let crew = row(s, E_CREW);
  var v = local + vec2f(hd.z, 0.0);
  if (dot(v, v) > SEAT_REACH * SEAT_REACH) { return; }
  let seed = hd.x;
  let cell = floor(hd.y + 0.5);
  let quiet = hd.w;
  let lift = la.w;
  let sweep = lb.w;
  let op = rg.z;
  let isCount = select(0.0, 1.0, abs(form - SEAT_COUNT) < 0.5);
  let C = ink.rgb;
  let Ia = la.rgb;
  let Ib = lb.rgb;
  let show = clamp(pres * 1.7, 0.0, 1.0);
  let castC = mix(aw.castDay, aw.castNight, night);

  // it asks for you: a ring leaves it every 2.4 s (its phase is the model's)
  if (rg.y > 0.001) {
    let rp = rg.x;
    let ring = (1.0 - smoothstep(0.7, 1.7, abs(length(v) - (14.0 + 24.0 * rp))))
      * (1.0 - rp) * (1.0 - rp) * rg.y * show;
    lay(acc, mix(C, vec3f(1.0), 0.35), ring * 0.85);
    *glow += C * ring * 0.6 * mix(0.45, 1.0, night);
  }
  if (form > SEAT_STAR - 0.5) {
    // a spark's own star is drawn by its stage over this layer; here is only the shadow it throws, a little off the
    // mat, once it is seated
    let dd = v - vec2f(1.4, 4.4) * (1.0 + 0.8 * lift);
    let blob = exp(-dot(dd, dd) / 103.7) * 0.36 * (1.0 - 0.4 * night) * show * rg.w;
    lay(acc, castC, blob);
    *acc *= op;
    *glow *= op;
    return;
  }
  // its own small angle, relaxed as it lifts
  let ang = (hash11(seed * 3.7) - 0.5) * 0.19 * (1.0 - 0.65 * lift);
  let ca = cos(ang);
  let sa = sin(ang);
  v = vec2f(ca * v.x + sa * v.y, -sa * v.x + ca * v.y);
  let grow = mix(0.55, 1.0, min(pres, 1.25)) * (1.0 + 0.08 * lift);
  let box = STICKER * grow * CELL_UNITS;
  let reach = SPREAD_FRAC * box;
  let pad = FOIL * grow;
  let edge = EDGE * grow;
  let so = vec2f(0.6, 1.5) * (1.0 + 1.9 * lift);
  // the star it wears when a spark started it: on the mark's shoulder, part of the same sheet; it buds from the
  // mark's side, so the paper round the two is one sheet from the first frame
  let starCell = floor(crew.x + 0.5);
  var worn = 0.0;
  if (crew.x > -0.5 && isCount < 0.5) { worn = smoothstep(0.0, 0.3, crew.y); }
  var sdStar = 1e3;
  var sdEye = 1e3;
  var sdStarS = 1e3;
  if (worn > 0.001) {
    let sbox = CREW_BOX * grow * mix(0.4, 1.0, crew.y);
    let sc = crew.zw * grow * mix(0.55, 1.0, min(crew.y, 1.0));
    let ct = cos(CREW_TILT);
    let st = sin(CREW_TILT);
    let away = (1.0 - worn) * 10.0;
    var sv = v - sc;
    sv = vec2f(ct * sv.x + st * sv.y, -st * sv.x + ct * sv.y);
    let sf = starField(starCell, sv, sbox);
    sdEye = sf.x;
    sdStar = sf.y + away;
    var ss = v - so - sc;
    ss = vec2f(ct * ss.x + st * ss.y, -st * ss.x + ct * ss.y);
    sdStarS = starField(starCell, ss, sbox).y + away;
  }
  let sdS = glyphField(cell, v - so, box, false);
  let sheetS = smin(sdS - pad, sdStarS, CREW_FILLET) - edge;
  let shadowFar = min(2.2 + 2.2 * lift, 0.94 * reach - pad - edge);
  let shadow = (1.0 - smoothstep(-1.2, shadowFar, sheetS)) * 0.38 * (1.0 - 0.45 * night) * show;
  lay(acc, castC, shadow);
  let sdB = glyphField(cell, v, box, false);
  let sdG = glyphField(cell, v, box, true);
  // one sheet of paper under both, and one cut round it
  let sheet = smin(sdB - pad, sdStar, CREW_FILLET) - edge;
  let cut = (1.0 - smoothstep(-aa, aa, sheet - CUT)) * show;
  lay(acc, aw.cut.rgb, cut * aw.cut.a);
  let back = (1.0 - smoothstep(-aa, aa, sheet)) * show;
  // the night's snow on the paper, in the sticker's own coordinates (a device pixel's cell), never the screen's
  let noise = hash12(floor(v * zs * max(aw.view.z, 1.0)) * 0.37 + seed);
  let paper = litPaper(aw.paper, gobo, night * 0.72, noise);
  lay(acc, paper, back);
  // a sticker lies over the ink's light, it does not shine through
  *glow *= 1.0 - back;
  // the foil: the ink leaning across the sticker's face, one soft band of light on it and a second crossing it while
  // its agent works; where a star sits, the foil stands back from it by a little bare paper
  let sdF = -smin(pad - sdB, sdStar - CREW_CHAN * worn, 0.9);
  let body = (1.0 - smoothstep(-aa, aa, sdF)) * show * (1.0 - isCount);
  let across = dot(v, vec2f(0.78, 0.62)) / (STICKER * grow * MARK_UNITS);
  let ph = across * 1.1 + seed * 0.61 + 0.05 * sin(clock * 0.7 + seed);
  var foil = mix(C, irid(C, Ia, Ib, ph), 0.72 * IRID);
  foil += (vec3f(1.0) - foil) * exp(-sq((across + 0.2) / 0.2)) * 0.22;
  let bandAt = mix(-1.0, 1.0, fract(clock * 0.42 + seed * 0.13));
  let band = exp(-sq((across - bandAt) / 0.14)) * sweep;
  foil = mix(foil, mix(vec3f(1.0), irid(C, Ia, Ib, ph + 0.4), 0.4 * IRID), band * 0.8);
  // the print deepens a little toward its cut
  foil *= 1.0 - 0.16 * smoothstep(-1.4, 0.0, sdF);
  var fc = mix(foil * mix(1.0, sunD, 0.5), mix(foil, vec3f(1.0), 0.06), night);
  fc = mix(fc, vec3f(luma(fc)) * 0.82, 0.75 * quiet);
  lay(acc, fc, body);
  let fill = (1.0 - smoothstep(-aa, aa, sdG)) * show;
  lay(acc, aw.print, fill * 0.95);
  *glow += C * pow(1.0 - linstep(0.0, 5.0 * grow, max(sdB - pad, 0.0)), 3.0)
    * smoothstep(-0.5, 0.5, sdB - pad) * 0.24 * night * show * (1.0 - quiet) * (1.0 - isCount);
  // the star: foil in its own flat colour (S-2: a palette colours the star, nothing else), its eyes left as paper
  if (worn > 0.001) {
    let Cs = row(s, E_CREW_INK).rgb;
    let Sa = row(s, E_CREW_A).rgb;
    let Sb = row(s, E_CREW_B).rgb;
    let star = (1.0 - smoothstep(-aa, aa, sdStar)) * show;
    var sfoil = mix(Cs, irid(Cs, Sa, Sb, ph + 0.31), 0.45 * IRID);
    sfoil += (vec3f(1.0) - sfoil) * exp(-sq((across + 0.2) / 0.2)) * 0.22;
    sfoil = mix(sfoil, mix(vec3f(1.0), irid(Cs, Sa, Sb, ph + 0.71), 0.4 * IRID), band * 0.8);
    sfoil *= 1.0 - 0.16 * smoothstep(-1.2, 0.0, sdStar);
    var sc2 = mix(sfoil * mix(1.0, sunD, 0.5), mix(sfoil, vec3f(1.0), 0.06), night);
    sc2 = mix(sc2, vec3f(luma(sc2)) * 0.82, 0.75 * quiet);
    lay(acc, sc2, star);
    // its eyes are bare paper by day; by night they stay lit, as the star's own are, with a little light round them
    let lit = night * (1.0 - 0.6 * quiet);
    let eyeM = (1.0 - smoothstep(-aa, aa, sdEye)) * star;
    lay(acc, vec3f(1.0), exp(-max(sdEye, 0.0) / (0.5 * grow)) * 0.3 * lit * star * (1.0 - eyeM));
    lay(acc, mix(paper, EYE_NIGHT, lit), eyeM);
    *glow += Sa * pow(1.0 - linstep(0.0, 4.0 * grow, max(sdStar, 0.0)), 3.0)
      * smoothstep(-0.5, 0.5, sdStar) * 0.2 * night * show * worn * (1.0 - quiet);
  }
  *acc *= op;
  *glow *= op;
}

// ---- the pencil (at-work-shader.ts 1079–1091): the marks keep off a band along the selection's brackets, so the
// pencil shows through (DESIGN.md §7): 2.5 px keeps off the 1.5 px pencil and its edge
fn pencilMask(p: vec2f, aaCss: f32) -> f32 {
  if (aw.pencilBox.z <= 0.0) { return 1.0; }
  let w = p - aw.pencilBox.xy;
  let c = aw.pencilTurn.xy;
  let l = vec2f(c.x * w.x + c.y * w.y, -c.y * w.x + c.x * w.y);
  let d = sdRoundBox(l, aw.pencilBox.zw, aw.pencilTurn.z);
  let h = 0.5 * PENCIL_BAND;
  let outer = aw.pencilTurn.w + h;
  let inBand = smoothstep(-h - aaCss, -h, d) * (1.0 - smoothstep(outer, outer + aaCss, d));
  return 1.0 - inBand;
}

// ---- the hand's cover (at-work-shader.ts 1093–1101): an object under the hand is not drawn where the object in hand
// lies over it
fn handMask(o: i32, p: vec2f, aaCss: f32) -> f32 {
  if (aw.handBox.z <= 0.0 || row(o, O_STROKES).w < 0.5) { return 1.0; }
  let w = p - aw.handBox.xy;
  let c = aw.handTurn.xy;
  let l = vec2f(c.x * w.x + c.y * w.y, -c.y * w.x + c.x * w.y);
  let d = sdRoundBox(l, aw.handBox.zw, aw.handTurn.z);
  return smoothstep(-aaCss, aaCss, d);
}

// ---- the fragment stage (at-work-shader.ts 1103–1120)
@fragment
fn fs(in: AtWorkVarying) -> @location(0) vec4f {
  let dpr = max(aw.view.z, 1.0);
  // a close picture is the same desk seen larger, so its edges stay as fine
  var aaCss = 0.5 + 0.5 / dpr;
  if (dpr > 2.0) { aaCss = 1.5 / dpr; }
  // THE LIGHT (GP-6c): the mat's own where this fragment lies — its world point through THIS target's camera, the gobo
  // read through the root's view block as an object reads it (in place of the GLSL's mean light, 0.71)
  let world = aw.camera.xy + in.screen / max(aw.camera.z, 1e-12);
  let bn = textureSampleLevel(noise_tex, noise_samp, in.clip.xy * u.noise.z + u.noise.xy, 0.0);
  let gobo = lit_gobo(u, gobo_tex, gobo_samp, world, 0.0, desk_of(u, world), bn.z);
  var acc = vec4f(0.0);
  var glow = vec3f(0.0);
  if (in.kind == 0) {
    bandFrag(in.record, in.local, aaCss, gobo, &acc, &glow);
  } else {
    seatFrag(in.record, in.local, aaCss, gobo, &acc, &glow);
  }
  // light is added, as the laser's is: over this layer's own ink and paper a screen, over the desk added
  let light = clamp(glow / (1.0 + 0.45 * glow), vec3f(0.0), vec3f(1.0));
  // a band piece's object is its row; a seat's is the row its place names
  var o = in.record;
  if (in.kind != 0) { o = i32(row(in.record, E_PLACE).z + 0.5); }
  return vec4f(acc.rgb + light * (1.0 - acc.rgb), acc.a) * pencilMask(in.screen, aaCss)
    * handMask(o, in.screen, aaCss);
}
`;

/** GP-6c V1 (2026-12-03): the marks' program, the kit's `view` (`MatUniforms`) and `light` (`mat.wgsl`: `lit_gobo`,
 * `desk_of`, `hash12`, `value_noise`) by name before its own block and text. `text` is the host's `ShaderText` (the
 * desk's generated module by default, as a kind's). */
export function atWorkShader(text?: ShaderText): ComposeOptions {
  return kitWgsl(
    ["view", "light"],
    { structs: [AtWorkUniforms], entry: { label: "at-work/at-work.wgsl", text: AT_WORK_WGSL } },
    text,
  );
}
