/* The Universe Shifter's ball as real geometry, drawn over its backdrop
   (profile-theme-shaders.ts). Every part is a surface of its own: the shell,
   the hollow, the lip, the shoulder, the ribbons winding down to the core.
   Nothing is lit. Each surface wears a strip of painted strokes
   (singularity-paint.webp) that runs along it for ever, and where on the
   ball a stroke lies decides how light it is, so every light and shadow is a
   whole brush stroke. The torn ink is painted pieces standing in depth
   (singularity-ink.webp).

   Units: 1300 across as on the painting it was first made for, x right and
   y down there, the ball's middle at 380, 455, half-axes 313 x 392 x 300;
   z comes out toward the viewer. */

import type { ThemeOverlay } from "./profile-theme-petals";

type V3 = [number, number, number];
type Rgb = [number, number, number];
interface Piece { at: [number, number, number, number]; box: [number, number, number, number] }

const INK_SHEET = {"w": 2048, "h": 2016, "pieces": {"root": {"at": [0, 0, 531, 1120], "box": [-75.6, 74.4, 331.9, 700.0]}, "tendril0": {"at": [535, 0, 359, 789], "box": [20.0, -278.8, 224.4, 493.1]}, "tendril1": {"at": [898, 0, 296, 766], "box": [103.1, -278.8, 185.0, 478.8]}, "tendril2": {"at": [1198, 0, 192, 724], "box": [185.0, -279.4, 120.0, 452.5]}, "tendril3": {"at": [1394, 0, 204, 702], "box": [216.2, -280.6, 127.5, 438.8]}, "wisp": {"at": [1602, 0, 150, 459], "box": [28.8, 571.9, 93.8, 286.9]}, "tendril4": {"at": [1756, 0, 133, 394], "box": [180.0, -67.5, 83.1, 246.2]}, "arm": {"at": [0, 1124, 849, 315], "box": [-340.0, 306.2, 530.6, 196.9]}, "arm2": {"at": [853, 1124, 477, 313], "box": [-119.4, 163.1, 298.1, 195.6]}, "low2": {"at": [1334, 1124, 305, 308], "box": [-60.6, 538.1, 190.6, 192.5]}, "spike": {"at": [0, 1443, 407, 297], "box": [-90.6, 286.9, 254.4, 185.6]}, "low": {"at": [411, 1443, 462, 292], "box": [-120.6, 475.0, 288.8, 182.5]}, "hook": {"at": [877, 1443, 312, 275], "box": [-28.8, 237.5, 195.0, 171.9]}, "splash": {"at": [1193, 1443, 421, 273], "box": [115.6, 661.2, 263.1, 170.6]}, "top": {"at": [1618, 1443, 382, 269], "box": [-25.6, 73.1, 238.8, 168.1]}, "embers": {"at": [0, 1744, 205, 262], "box": [-51.9, 376.9, 128.1, 163.8]}}} as unknown as { w: number; h: number; pieces: Record<string, Piece> };
const STRIPS = { shell: [0, 704], hollow: [704, 256], bowl: [960, 256], lip: [1216, 256], shoulder: [1472, 192], ribbon: [1664, 160], left: [1824, 128], line: [1952, 64] } as const;
const PAINT_H = 2016;
type Strip = keyof typeof STRIPS;

const CX = 380, CY = 455, RX = 313, RY = 392, RZ = 300;
const CORE: V3 = [337, 476, 40];
const EYE = 2600;

/* What each surface's strokes are mixed from, dark to light. */
const RAMPS: Record<string, [number, string][]> = {
  shell: [[0, "#010208"], [0.2, "#04082a"], [0.4, "#081350"], [0.6, "#0f2a9c"], [0.8, "#2559dc"], [0.92, "#4f8cf0"], [1, "#a4ccff"]],
  hollow: [[0, "#000104"], [0.5, "#02040f"], [0.75, "#050a26"], [1, "#0c1c58"]],
  bowl: [[0, "#010208"], [0.25, "#040c26"], [0.5, "#0a1f5e"], [0.75, "#1440a8"], [1, "#4f8cf0"]],
  lip: [[0, "#020620"], [0.18, "#071a72"], [0.4, "#0d2ba6"], [0.6, "#1f45cc"], [0.8, "#4a6fe6"], [1, "#a4b8ff"]],
  shoulder: [[0, "#010208"], [0.35, "#030618"], [0.6, "#081350"], [0.85, "#1a30b0"], [1, "#3f66e8"]],
  blue: [[0, "#050a50"], [0.3, "#0a16c8"], [0.65, "#1a2cff"], [1, "#6a98ff"]],
  pink: [[0, "#a51ee6"], [0.3, "#ff30bc"], [0.7, "#ff5ad8"], [1, "#ffc8f6"]],
  left: [[0, "#1c2cff"], [0.3, "#8a4cff"], [0.55, "#f05adc"], [0.8, "#ff9cea"], [1, "#ffffff"]],
  cyan: [[0, "#5ab4ff"], [1, "#e6f8ff"]],
  violet: [[0, "#5a1ee0"], [0.5, "#a050ff"], [1, "#f0b8ff"]],
  white: [[0, "#e8d8ff"], [0.4, "#ffffff"], [1, "#ffffff"]],
  azure: [[0, "#1226c0"], [0.5, "#2a4dff"], [1, "#6aa0ff"]],
  red: [[0, "#7a0a10"], [0.5, "#d0161a"], [1, "#ff5a3a"]],
  black: [[0, "#000104"], [1, "#040820"]],
  drip: [[0, "#04072c"], [0.35, "#0a1a78"], [0.5, "#ff1f6a"], [0.85, "#ff5a96"], [1, "#ffd0e8"]],
};
const RAMP_ROWS = Object.keys(RAMPS);

// language=GLSL
const VERTEX = `#version 300 es
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec3 a_normal;
layout(location = 2) in vec4 a_paint; // along (repeats), across 0..1, how light, how far strokes differ
layout(location = 3) in vec4 a_look;  // ramp row, strip top, strip height, pace
layout(location = 4) in vec3 a_give;  // how much of the core's red it takes, rough edge, sinks into the core's light
uniform vec4 u_place; // the ball's middle on the canvas (canvas heights), scale, aspect
uniform vec2 u_turn;  // yaw, pitch
uniform vec4 u_drop;  // where the drop on the strand is, how swollen, time, height of the lift
uniform sampler2D u_paint;
out vec3 v_at;
out vec3 v_normal;
out vec4 v_paint;
flat out vec4 v_look;
out vec3 v_give;
out float v_z;
vec3 turn(vec3 p) {
  float c = cos(u_turn.x), s = sin(u_turn.x);
  p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
  c = cos(u_turn.y); s = sin(u_turn.y);
  return vec3(p.x, p.y * c - p.z * s, p.z * c + p.y * s);
}
vec4 place(vec3 p) {
  float w = 1. - p.z / ${EYE}.;
  return vec4((u_place.x * w + p.x * u_place.z) * 2. / u_place.w, (u_place.y * w + p.y * u_place.z) * 2., -p.z / 1400. * w, w);
}
void main() {
  vec3 p = a_pos;
  if (a_look.w < 0.) {
    // the strand: the drop on its way down swells it
    float k = u_drop.y * exp(-pow((p.y - u_drop.x) / 17., 2.));
    p.xz += a_normal.xz * k * 7.;
  }
  float along = a_paint.x - u_drop.z * abs(a_look.w);
  // wet paint is not smooth: the strokes stand up a little and break the outline
  float rough = textureLod(u_paint, vec2(along, (a_look.y + a_paint.y * a_look.z) / ${PAINT_H}.), 3.).r - .5;
  p += a_normal * rough * a_give.y;
  v_at = p;
  v_normal = turn(a_normal);
  v_paint = vec4(along, a_paint.yzw);
  v_look = a_look;
  v_give = a_give;
  vec3 q = turn(p);
  v_z = q.z;
  gl_Position = place(q);
}
`;

// language=GLSL
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 v_at;
in vec3 v_normal;
in vec4 v_paint;
flat in vec4 v_look;
in vec3 v_give;
in float v_z;
uniform sampler2D u_paint;
uniform sampler2D u_ramp;
uniform vec3 u_core;
uniform float u_beat;
out vec4 fragColor;
void main() {
  float m = 1.5 / v_look.z;
  float s = texture(u_paint, vec2(v_paint.x, (v_look.y + clamp(v_paint.y, m, 1. - m) * v_look.z) / ${PAINT_H}.)).r;
  float x = clamp(v_paint.z + (s - .47) * v_paint.w, 0., 1.);
  vec3 c = texture(u_ramp, vec2((x * 255. + .5) / 256., (v_look.x + .5) / ${RAMP_ROWS.length + 1}.)).rgb;
  // the paint turns dark where the ball does, a stroke at a time
  float face = abs(normalize(v_normal).z);
  c *= 1. - v_give.z * (1. - smoothstep(.08, .42, face + (s - .47) * .5));
  // the core's red, on what is near it
  float d = length(v_at - u_core) - 82.;
  float heat = v_give.x * exp(-max(d, 0.) / (46. + 14. * u_beat)) * (.75 + (s - .47) * .9);
  c = mix(c, vec3(.95, .06, .02), clamp(heat * 1.1, 0., .92)) + vec3(1., .42, .06) * v_give.x * exp(-max(d, 0.) / 13.) * .9;
  fragColor = vec4(min(c, 1.), 1.);
}
`;

// language=GLSL
const INK_VERTEX = `#version 300 es
layout(location = 0) in vec3 a_pos;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in vec4 a_how; // how far it swings, which piece, how much it stands out, the root's distance
uniform vec4 u_place;
uniform vec2 u_turn;
uniform float u_time;
uniform sampler2D u_ink;
out vec2 v_uv;
vec3 turn(vec3 p) {
  float c = cos(u_turn.x), s = sin(u_turn.x);
  p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
  c = cos(u_turn.y); s = sin(u_turn.y);
  return vec3(p.x, p.y * c - p.z * s, p.z * c + p.y * s);
}
void main() {
  vec3 p = a_pos;
  p.z += textureLod(u_ink, a_uv, 5.).a * a_how.z;
  float off = length(p.xy / vec2(313., 392.)), loose = smoothstep(1.06, 1.95, off) * a_how.x;
  vec2 away = normalize(p.xy + 1e-3);
  float k = a_how.y * 1.7;
  p.xy += away * loose * (14. * sin(u_time * .7 + k) + 5. * sin(u_time * 1.3 + k * 2.3));
  p.xy += vec2(-away.y, away.x) * loose * (15. * sin(u_time * .9 - off * 4. + k) + 5. * sin(u_time * 2.1 - off * 9. + k));
  p.z += loose * 26. * sin(u_time * .8 + k * 1.9 - off * 3.);
  v_uv = a_uv;
  p = turn(p);
  float w = 1. - p.z / ${EYE}.;
  gl_Position = vec4((u_place.x * w + p.x * u_place.z) * 2. / u_place.w, (u_place.y * w + p.y * u_place.z) * 2., -p.z / 1400. * w, w);
}
`;
// language=GLSL
const INK_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_ink;
out vec4 fragColor;
void main() {
  vec4 c = texture(u_ink, v_uv);
  if (c.a < .02) discard;
  fragColor = c;
}
`;

// language=GLSL
const GLOW_VERTEX = `#version 300 es
layout(location = 0) in vec2 a_pos;
uniform vec4 u_place;
uniform vec4 u_at; // middle after turning, half size
out vec2 v_q;
void main() {
  v_q = a_pos * u_at.w;
  vec3 p = u_at.xyz + vec3(v_q, 0.);
  float w = 1. - p.z / ${EYE}.;
  gl_Position = vec4((u_place.x * w + p.x * u_place.z) * 2. / u_place.w, (u_place.y * w + p.y * u_place.z) * 2., -p.z / 1400. * w, w);
}
`;
// language=GLSL
const GLOW_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_q;
uniform int u_part;
uniform float u_beat;
out vec4 fragColor;
void main() {
  float r = length(v_q) / (76. + 2.5 * u_beat);
  if (u_part == 0) {
    // the core: white, then yellow, orange and red in a narrow rim
    vec3 c = vec3(smoothstep(1.7, 1.2, r), smoothstep(1.2, .94, r), smoothstep(1.03, .86, r));
    float a = smoothstep(1.5, 1.08, r);
    // and a red haze that fills the hollow
    fragColor = vec4(c * a + vec3(.62, .03, .0) * exp(-max(r - 1.05, 0.) * 2.1) * (1. - a) * smoothstep(3.1, 2., r) * (.75 + .25 * u_beat), a);
  } else if (u_part == 1) {
    // what it throws over the paint in front of it
    float g = exp(-max(r - .8, 0.) * 3.2) * (.1 + .08 * u_beat);
    fragColor = vec4(vec3(1., .3, .08) * g, 0.);
  } else {
    fragColor = vec4(1., .13, .42, 1.) * smoothstep(1., .82, length(v_q / vec2(6.5, 10.)));
  }
}
`;

const FINAL_VERTEX = `#version 300 es
layout(location = 0) in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0., 1.); }
`;
const FINAL_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D u_layer;
uniform float u_dim;
out vec4 fragColor;
void main() { vec4 c = texelFetch(u_layer, ivec2(gl_FragCoord.xy), 0); fragColor = vec4(c.rgb * u_dim, c.a); }
`;

// ---------- the model ----------

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const step = (a: number, b: number, x: number) => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const bell = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) => Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);
/* The ball is no perfect egg: how much further out it goes at each angle, by the outline it was first painted with. */
const OUTLINE: [number, number][] = [[62, 470], [48, 590], [62, 690], [116, 768], [232, 834], [380, 849], [530, 806], [640, 695], [694, 520], [692, 385], [655, 248], [566, 134], [455, 77], [335, 62], [236, 84], [156, 140], [102, 222], [70, 340]];
const BULGE = OUTLINE.map(([x, y]) => { const a = (x - CX) / RX, b = (y - CY) / RY; return [Math.atan2(b, a), Math.hypot(a, b)] as [number, number]; }).sort((a, b) => a[0] - b[0]);
function bulge(x: number, y: number): number {
  const a = Math.atan2(y, x), n = BULGE.length;
  let i = BULGE.findIndex(([b]) => b > a); if (i < 0) i = 0;
  const p = BULGE[(i + n - 1) % n]!, q = BULGE[i]!, span = (q[0] - p[0] + Math.PI * 2) % (Math.PI * 2), k = ((a - p[0] + Math.PI * 2) % (Math.PI * 2)) / span;
  return mix(p[1], q[1], k * k * (3 - 2 * k));
}
/* How far out the ball's skin is at a place on the painting. */
const skin = (x: number, y: number) => { const a = (x - CX) / RX, b = (y - CY) / RY, r = Math.hypot(a, b) / bulge(a, b); return RZ * Math.sqrt(Math.max(0, 1 - r * r)); };

/* A smooth curve through the points, n samples evenly spaced along it. */
function curve(points: V3[], n: number): V3[] {
  const p = [points[0]!, ...points, points[points.length - 1]!].map((v) => [...v] as V3);
  for (const k of [0, 1, 2]) { p[0]![k] = 2 * p[1]![k] - p[2]![k]; p[p.length - 1]![k] = 2 * p[p.length - 2]![k] - p[p.length - 3]![k]; }
  const fine: V3[] = [];
  const gap = (a: V3, b: V3) => Math.max(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) ** 0.5, 1e-3);
  for (let i = 1; i < p.length - 2; i++) {
    const [a, b, c, d] = [p[i - 1]!, p[i]!, p[i + 1]!, p[i + 2]!], t1 = gap(a, b), t2 = t1 + gap(b, c), t3 = t2 + gap(c, d);
    for (let j = 0; j < 24; j++) {
      const t = mix(t1, t2, j / 24);
      fine.push([0, 1, 2].map((k) => {
        const a1 = mix(a[k]!, b[k]!, t / t1), a2 = mix(b[k]!, c[k]!, (t - t1) / (t2 - t1)), a3 = mix(c[k]!, d[k]!, (t - t2) / (t3 - t2));
        return mix(mix(a1, a2, t / t2), mix(a2, a3, (t - t1) / (t3 - t1)), (t - t1) / (t2 - t1));
      }) as V3);
    }
  }
  fine.push(points[points.length - 1]!);
  const at = [0];
  for (let i = 1; i < fine.length; i++) at.push(at[i - 1]! + Math.hypot(fine[i]![0] - fine[i - 1]![0], fine[i]![1] - fine[i - 1]![1], fine[i]![2] - fine[i - 1]![2]));
  const out: V3[] = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const want = (at[at.length - 1]! * i) / (n - 1);
    while (k < at.length - 2 && at[k + 1]! < want) k++;
    const f = clamp01((want - at[k]!) / Math.max(at[k + 1]! - at[k]!, 1e-6));
    out.push([0, 1, 2].map((j) => mix(fine[k]![j]!, fine[k + 1]![j]!, f)) as V3);
  }
  return out;
}

interface Wear {
  ramp: string;
  strip: Strip;
  /** How many times its strip repeats along it, and strips a second it runs at. */
  repeat: number;
  pace: number;
  /** How light it is there: u along, v across, and the place on the painting. */
  tone: (u: number, v: number, x: number, y: number) => number;
  spread: number;
  heat?: number;
  rough?: number;
  shade?: number;
  slant?: number;
}

class Mesh {
  data: number[] = [];
  index: number[] = [];
  /* A grid of places (as on the painting) becomes a surface. */
  grid(n: number, m: number, at: (u: number, v: number) => V3, wear: Wear) {
    const first = this.data.length / 17, p: V3[] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) p.push(at(i / (n - 1), j / (m - 1)));
    const [top, height] = STRIPS[wear.strip], row = RAMP_ROWS.indexOf(wear.ramp);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const q = p[i * m + j]!, a = p[Math.min(i + 1, n - 1) * m + j]!, b = p[Math.max(i - 1, 0) * m + j]!, c = p[i * m + Math.min(j + 1, m - 1)]!, d = p[i * m + Math.max(j - 1, 0)]!;
      const e = [a[0] - b[0], b[1] - a[1], a[2] - b[2]], f = [c[0] - d[0], d[1] - c[1], c[2] - d[2]];
      let nx = e[1]! * f[2]! - e[2]! * f[1]!, ny = e[2]! * f[0]! - e[0]! * f[2]!, nz = e[0]! * f[1]! - e[1]! * f[0]!;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      // outward from the ball's middle
      if (nx * (q[0] - CX) + ny * (CY - q[1]) + nz * (q[2] + 1) < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const u = i / (n - 1), v = j / (m - 1);
      this.data.push(q[0] - CX, CY - q[1], q[2], nx, ny, nz, (u + (wear.slant ?? 0) * v) * wear.repeat, v, wear.tone(u, v, q[0], q[1]), wear.spread, row, top, height, wear.pace, wear.heat ?? 0, wear.rough ?? 0, wear.shade ?? 0);
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < m - 1; j++) { const a = first + i * m + j, b = a + 1, c = a + m, d = c + 1; this.index.push(a, b, c, b, d, c); }
  }
  /* The band between two curves, swelling out by puff in its middle. */
  loft(A: V3[], B: V3[], puff: number, wear: Wear, n = 72, m = 10) {
    const a = curve(A, n), b = curve(B, n);
    this.grid(n, m, (u, v) => {
      const i = Math.round(u * (n - 1)), p = a[i]!, q = b[i]!, wide = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      return [mix(p[0], q[0], v), mix(p[1], q[1], v), mix(p[2], q[2], v) + Math.min(puff, wide * 0.5) * Math.sqrt(Math.max(0, 4 * v * (1 - v)))];
    }, wear);
  }
  /* A thin stroke along a curve, thinning at both ends. */
  stroke(P: V3[], width: number, wear: Wear, ends: [number, number] = [0.4, 0.5], n = 56) {
    const p = curve(P, n);
    this.grid(n, 4, (u, v) => {
      const i = Math.round(u * (n - 1)), a = p[Math.max(i - 1, 0)]!, b = p[Math.min(i + 1, n - 1)]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const w = width * Math.min(1, u / ends[0]) ** 0.8 * Math.min(1, (1 - u) / ends[1]) ** 0.8 * (v - 0.5);
      return [p[i]![0] - ((b[1] - a[1]) / l) * w, p[i]![1] + ((b[0] - a[0]) / l) * w, p[i]![2] + width * 0.35 * (1 - (2 * v - 1) ** 2)];
    }, wear);
  }
}

function hex(c: string): Rgb { return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as Rgb; }

function buildBall(): Mesh {
  const mesh = new Mesh();
  // the mouth of the hollow, clockwise from the left: the shell stops there
  const rim: V3[] = [[62, 478, 40], [70, 380, 45], [98, 265, 60], [150, 165, 85], [205, 104, 70], [262, 74, 40], [380, 66, 50], [480, 100, 88], [575, 185, 116], [615, 300, 165], [628, 430, 185], [570, 537, 230], [470, 634, 252], [345, 692, 237], [215, 702, 171], [105, 655, 40], [58, 580, 22], [62, 478, 40]];
  const N = 320, edge = curve(rim, N);
  const lights = (x: number, y: number) => 0.62 * bell(x, y, 560, 700, 120, 80) + 0.4 * bell(x, y, 668, 520, 46, 130) + 0.42 * bell(x, y, 400, 765, 120, 60) + 0.26 * bell(x, y, 160, 745, 80, 60) + 0.2 * bell(x, y, 690, 380, 30, 120);
  mesh.grid(N, 40, (u, v) => {
    // from the mouth over the ball's side and round to its back
    const p = edge[Math.round(u * (N - 1))]!, d: V3 = [(p[0] - CX) / RX, (p[1] - CY) / RY, p[2] / RZ], l = Math.hypot(...d), e = d.map((x) => x / l) as V3, back: V3 = [0.16, 0.1, -0.98], b = back.map((x) => x / Math.hypot(...back)) as V3;
    const angle = Math.acos(Math.max(-1, Math.min(1, e[0] * b[0] + e[1] * b[1] + e[2] * b[2]))), a = angle * v ** 1.15, s = Math.sin(angle) || 1e-3, k = mix(l, 1, step(0, 0.16, v));
    const q = e.map((x, i) => (x * Math.sin(angle - a)) / s + (b[i]! * Math.sin(a)) / s) as V3;
    const wide = mix(k, bulge(q[0], q[1]), step(0, 0.16, v) * Math.min(1, Math.hypot(q[0], q[1])));
    return [CX + q[0] * RX * wide, CY + q[1] * RY * wide, q[2] * RZ * k];
  }, { ramp: "shell", strip: "shell", repeat: -1, pace: 0.011, slant: 0.22, spread: 0.78, rough: 9, shade: 0.8, tone: (_u, v, x, y) => 0.15 + lights(x, y) * 0.95 - 0.1 * step(420, 200, y) - 0.06 * step(200, 60, x) - 0.12 * step(0.55, 0.8, v) });
  // the hollow behind everything, a dark bowl down to behind the core
  mesh.grid(120, 16, (u, v) => {
    const p = edge[Math.round(u * (N - 1))]!, k = 1 - v;
    return [mix(337, mix(p[0], 345, 0.02), k ** 0.75), mix(470, p[1], k ** 0.75), mix(-185, p[2] - 16, (1 - Math.sqrt(1 - k * k)))];
  }, { ramp: "hollow", strip: "hollow", repeat: -2, pace: 0.03, slant: 0.5, spread: 0.9, heat: 1, tone: (_u, v) => 0.42 - 0.2 * v });
  // the bowl under the core: the hollow's near wall, seen from inside
  mesh.loft([[128, 498, -60], [146, 560, -40], [212, 612, -10], [310, 630, 10], [400, 600, 30], [474, 545, 70], [530, 470, 120]], [[56, 575, 26], [104, 658, 46], [214, 706, 176], [345, 696, 242], [472, 638, 256], [574, 540, 234], [634, 430, 188]], 0, { ramp: "bowl", strip: "bowl", repeat: -1.2, pace: 0.028, spread: 0.72, heat: 0.8, rough: 10, tone: (u, v) => 0.14 + 0.34 * v * Math.exp(-(((u - 0.32) / 0.3) ** 2)) + 0.22 * Math.exp(-(((u - 0.08) / 0.1) ** 2)) + 0.12 * v }, 90, 14);
  // the shoulder: black gloss rolling from the shell down into the core
  mesh.loft([[196, 108, 74], [262, 72, 40], [380, 64, 52], [482, 98, 90], [577, 184, 120], [616, 300, 168], [592, 402, 226], [524, 480, 215], [430, 524, 100]], [[178, 140, 88], [240, 122, 110], [330, 132, 150], [404, 196, 172], [456, 296, 176], [484, 392, 146], [486, 440, 118], [472, 484, 96], [424, 512, 78]], 34, { ramp: "shoulder", strip: "shoulder", repeat: 1, pace: 0.03, spread: 0.72, heat: 0.7, rough: 8, shade: 0.4, tone: (u, v) => 0.08 + 0.3 * Math.exp(-(((v - 0.12) / 0.14) ** 2)) * u + 0.1 * Math.exp(-(((v - 0.6) / 0.2) ** 2)) }, 90, 14);
  // the lip: broad and blue, pale where it dives, with a dark edge turned inward
  const outer: V3[] = [[60, 486, 46], [68, 380, 52], [96, 263, 72], [152, 163, 104], [240, 110, 152], [335, 126, 178], [414, 194, 202], [467, 295, 204], [493, 392, 170], [488, 454, 134], [462, 496, 104]];
  const inner: V3[] = [[158, 466, -10], [112, 440, -26], [118, 350, -30], [182, 250, -6], [266, 200, 40], [342, 212, 78], [404, 262, 104], [446, 335, 106], [466, 412, 96], [468, 455, 90], [456, 494, 86]];
  mesh.loft(outer, inner, 22, { ramp: "lip", strip: "lip", repeat: 0.8, pace: 0.024, spread: 0.72, heat: 0.45, rough: 7, tone: (u, v) => 0.2 + 0.3 * u + 0.3 * step(0.6, 0.92, u) - 0.24 * Math.exp(-(((u - 0.2) / 0.16) ** 2)) * (1 - v) + 0.24 * (v - 0.35) - 0.3 * step(0.2, 0, v) + 0.14 * Math.exp(-(((u - 0.45) / 0.12) ** 2) - ((v - 0.6) / 0.25) ** 2) }, 100, 16);
  mesh.loft(inner, inner.map(([x, y, z]) => [mix(x, 330, 0.02), mix(y, 420, 0.02), z - 46] as V3), 0, { ramp: "black", strip: "line", repeat: 1, pace: 0.036, spread: 0.8, heat: 0.8, tone: () => 0.5 }, 100, 4);
  // the great ribbon: blue, then pink, off the shoulder and down to the core
  const up = (p: V3[], z: number) => p.map(([x, y, q]) => [x, y, q + z] as V3);
  mesh.loft(up([[520, 128, 100], [590, 215, 132], [612, 305, 172], [592, 385, 222], [537, 452, 236], [470, 500, 190], [362, 520, 24]], 10), up([[500, 118, 92], [548, 200, 152], [556, 300, 200], [540, 372, 218], [505, 430, 204], [455, 482, 165], [362, 517, 24]], 10), 16, { ramp: "blue", strip: "ribbon", repeat: 0.8, pace: 0.05, spread: 0.8, rough: 3, heat: 0.12, tone: (u, v) => 0.62 - 0.4 * v + 0.1 * u }, 90, 10);
  mesh.loft(up([[545, 138, 82], [612, 212, 104], [642, 300, 140], [624, 388, 205], [566, 462, 238], [490, 512, 200], [356, 522, 14]], 26), up([[560, 170, 118], [596, 236, 150], [602, 312, 190], [582, 384, 226], [530, 450, 236], [466, 502, 192], [356, 519, 14]], 26), 22, { ramp: "pink", strip: "ribbon", repeat: 0.8, pace: 0.05, spread: 0.7, rough: 3, tone: (u, v) => 0.36 + 0.24 * v + 0.16 * u - 0.2 * step(0.2, 0, v) }, 90, 10);
  const thin = (ramp: string, tone: number, pace = 0.05, more: Partial<Wear> = {}): Wear => ({ ramp, strip: "line", repeat: 0.8, pace, spread: 0.7, tone: () => tone, ...more });
  mesh.stroke(up([[575, 200, 142], [601, 262, 172], [600, 330, 208], [572, 396, 240], [512, 464, 232], [440, 512, 170], [356, 520, 8]], 34), 8, thin("cyan", 0.45));
  mesh.stroke(up([[500, 474, 222], [450, 508, 176], [352, 520, 0]], 40), 6, thin("white", 0.6), [0.5, 0.3]);
  mesh.stroke(up([[556, 150, 92], [628, 235, 104], [647, 312, 140], [626, 396, 205], [570, 470, 240], [505, 514, 205]], 24), 6, thin("azure", 0.55));
  mesh.stroke(up([[548, 138, 84], [606, 190, 104], [642, 262, 112]], 28), 5, thin("cyan", 0.8));
  // the thinner ribbon behind it, and the blue ones at the ball's side
  mesh.stroke(up([[654, 250, 30], [658, 340, 112], [630, 430, 184], [572, 512, 232], [498, 566, 256]], 8), 20, thin("black", 0.4));
  mesh.stroke(up([[664, 300, 56], [651, 380, 142], [613, 462, 202], [549, 538, 246], [460, 606, 264], [370, 668, 252]], 16), 14, thin("violet", 0.42, 0.04), [0.35, 0.6]);
  mesh.stroke(up([[656, 370, 134], [613, 465, 204], [549, 541, 247], [462, 609, 264], [375, 668, 252]], 24), 6, thin("white", 0.2, 0.04), [0.5, 0.5]);
  mesh.stroke(up([[670, 300, 44], [667, 372, 112], [632, 452, 182]], 14), 7, thin("azure", 0.6, 0.04)); mesh.stroke(up([[664, 262, 10], [680, 336, 40], [678, 420, 70], [656, 505, 132]], 12), 9, thin("azure", 0.35, 0.04));
  // out of the core to the left, then folding under
  mesh.loft([[318, 446, 24], [225, 427, 134], [160, 451, 142], [104, 507, 126], [60, 585, 92], [47, 665, 44], [70, 756, 0]], [[318, 449, 24], [232, 443, 130], [178, 471, 138], [128, 523, 124], [91, 588, 96], [74, 660, 52], [76, 756, 4]], 18, { ramp: "left", strip: "left", repeat: -0.8, pace: 0.05, spread: 0.72, rough: 3, tone: (_u, v) => 0.66 - 0.6 * Math.abs(v - 0.42) }, 90, 10);
  mesh.stroke(up([[318, 447, 14], [222, 433, 138], [160, 458, 148], [108, 514, 134], [68, 588, 102], [55, 662, 58]], 16), 6, thin("white", 0.6, -0), [0.05, 0.8]);
  mesh.stroke(up([[240, 446, 112], [182, 476, 122], [134, 526, 112], [97, 590, 90], [80, 655, 54], [84, 716, 22]], 2), 13, thin("azure", 0.3)); mesh.stroke(up([[214, 420, 112], [150, 445, 130], [98, 494, 116], [58, 560, 84]], 6), 9, thin("azure", 0.35));
  mesh.stroke([[176, 482, 60], [142, 530, 44], [124, 590, 30], [132, 640, 60]], 9, thin("azure", 0.05)); mesh.stroke([[190, 490, 50], [160, 535, 40], [150, 585, 30]], 5, thin("azure", 0.6));
  // red threads in the hollow and over the shoulder
  mesh.stroke([[215, 412, -60], [232, 360, -70], [275, 312, -70], [345, 292, -60], [398, 296, -30]], 4, thin("red", 0.5)); mesh.stroke([[228, 380, -50], [262, 330, -54], [310, 303, -50]], 3, thin("red", 1));
  mesh.stroke(up([[372, 90, 98], [430, 138, 134], [482, 213, 176], [518, 300, 200], [524, 372, 206], [508, 428, 190]], 32), 7, thin("red", 0.45)); mesh.stroke(up([[440, 152, 146], [486, 224, 180], [514, 300, 202], [520, 350, 208]], 38), 3.4, thin("red", 1));
  // the bowl's rim
  mesh.stroke(up([[96, 640, 52], [165, 694, 132], [265, 712, 206], [365, 696, 246], [462, 640, 262]], 10), 9, thin("azure", 0.7, 0.03)); mesh.stroke(up([[120, 652, 72], [200, 688, 156], [300, 698, 220]], 14), 4.6, thin("cyan", 0.2, 0.03));
  // the drip: a neck drawn out of the ball's underside into a strand
  mesh.grid(64, 14, (u, v) => {
    const a = v * Math.PI * 2, y = 834 + u * 150, r = 74 * Math.exp(-u * 10.5) + 5.6 * (1 - u) + 1.1;
    return [337 + Math.cos(a) * r + 6 * Math.exp(-u * 9), y, 20 + Math.sin(a) * r];
  }, { ramp: "drip", strip: "line", repeat: 0.4, pace: -0.03, spread: 0.34, tone: (u, v) => 0.14 + 0.5 * step(0.05, 0.3, u) * bell(v, 0, 0.28, 0, 0.07 + 0.1 * u, 1) + 0.24 * bell(v, 0, 0.24, 0, 0.03, 1) });
  return mesh;
}

/* Splinters of glass hanging round the core, and grains of paint everywhere in the mouth. */
interface Bit { p: V3; size: number; stretch: number; color: Rgb; turn: number; spin: number; orbit: number }
function makeBits(): Bit[] {
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const bits: Bit[] = [];
  const add = (p: V3, size: number, stretch: number, color: string, orbit: number) => bits.push({ p, size, stretch, color: hex(color), turn: rnd() * 6.28, spin: (rnd() - 0.5) * 1.1, orbit });
  add([325, 626, 150], 22, 3.2, "#f2dbe6", 0.35); add([182, 481, 130], 13, 3, "#e9a8d8", 0.5); add([306, 556, 175], 14, 2.5, "#f3b6b4", 0.6); add([241, 466, 150], 9, 1.8, "#2a1a5a", 0.6); add([322, 378, 120], 10, 2.4, "#170308", 0.7); add([446, 566, 170], 9, 4, "#9a5cf0", 0.5); add([410, 350, 60], 8, 2.2, "#ffd0c0", 0.7);
  for (let i = 0; i < 74; i++) {
    const a = rnd() * 6.28, r = 110 + rnd() * 185;
    add([337 + Math.cos(a) * r * 0.9, 470 + Math.sin(a) * r, -60 + rnd() * 330], 1.6 + rnd() * 2.6, 1.5, ["#7fb4ff", "#3a6cf0", "#dff0ff", "#ff4aa8"][Math.floor(rnd() * 4)]!, 0.4 + rnd() * 0.6);
  }
  return bits;
}

/* The pieces of ink: how deep each one's root is, how far it comes forward (or goes back) by its tip, how much it swings. */
const INK_DEPTH: [name: string, z: number, slope: number, swing: number, puff: number][] = [
  ["tendril0", -60, -0.45, 1, 30], ["tendril2", -90, -0.35, 1, 30], ["root", -150, 0.1, 0.35, 60], ["low2", -110, -0.2, 0.8, 40], ["arm2", -120, -0.4, 0.9, 50], ["top", -110, 0.2, 0.8, 30], ["tendril4", -60, 0, 1, 24], ["tendril1", -60, 0.35, 1, 36], ["tendril3", -50, 0.4, 1, 36],
  ["hook", -80, 0.3, 0.6, 30], ["arm", -100, 0.6, 1, 64], ["low", -90, 0.5, 0.9, 50], ["spike", -80, 0.3, 0.9, 40], ["embers", 18, -0.1, 0.3, 0], ["wisp", 10, 0, 0.8, 10],
];

export function createSingularityBall(gl: WebGL2RenderingContext): ThemeOverlay | null {
  const program = (vertex: string, fragment: string) => {
    const made = gl.createProgram();
    if (!made) return null;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { if (import.meta.env.DEV) console.warn("singularity ball", gl.getShaderInfoLog(shader)); return null; }
      gl.attachShader(made, shader);
    }
    gl.linkProgram(made);
    return gl.getProgramParameter(made, gl.LINK_STATUS) ? made : null;
  };
  const ball = program(VERTEX, FRAGMENT), ink = program(INK_VERTEX, INK_FRAGMENT), glow = program(GLOW_VERTEX, GLOW_FRAGMENT), final = program(FINAL_VERTEX, FINAL_FRAGMENT);
  if (!ball || !ink || !glow || !final) return null;
  const at = (p: WebGLProgram, name: string) => gl.getUniformLocation(p, name);

  const vao = (data: Float32Array, index: Uint32Array | null, sizes: number[], usage: number = gl.STATIC_DRAW) => {
    const array = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(array); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    const stride = sizes.reduce((a, b) => a + b, 0) * 4; let offset = 0;
    sizes.forEach((size, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, offset); offset += size * 4; });
    if (index) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); }
    gl.bindVertexArray(null);
    return { array, buffer };
  };
  const mesh = buildBall();
  const ballVao = vao(new Float32Array(mesh.data), new Uint32Array(mesh.index), [3, 3, 4, 4, 3]), ballCount = mesh.index.length;

  // the pieces of ink, each a sheet of cells standing in depth; the splash lies on the ball's skin
  const inkData: number[] = [], inkIndex: number[] = [];
  const sheet = (name: string, z: (x: number, y: number) => number, swing: number, puff: number, id: number) => {
    const piece = INK_SHEET.pieces[name];
    if (!piece) return;
    const [ax, ay, aw, ah] = piece.at, [bx, by, bw, bh] = piece.box, first = inkData.length / 9, n = 18;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = bx + (bw * i) / n, y = by + (bh * j) / n;
      inkData.push(x - CX, CY - y, z(x, y), (ax + (aw * i) / n) / INK_SHEET.w, (ay + (ah * j) / n) / INK_SHEET.h, swing, id, puff, 0);
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = first + j * (n + 1) + i; inkIndex.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
  };
  INK_DEPTH.forEach(([name, z, slope, swing, puff], id) => sheet(name, (x, y) => z + slope * Math.max(0, Math.hypot(x - 90, (y - 430) * 0.8) - 60), swing, puff, id));
  sheet("splash", (x, y) => skin(x, y) + 13, 0, 0, 20);
  const inkVao = vao(new Float32Array(inkData), new Uint32Array(inkIndex), [3, 2, 4]);
  const quad = vao(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), null, [2]);

  // the bits are drawn with the ball's own program: flat colours of a row of their own
  const bits = makeBits();
  const bitVao = vao(new Float32Array(bits.length * 6 * 17), null, [3, 3, 4, 4, 3], gl.DYNAMIC_DRAW), bitData = new Float32Array(bits.length * 6 * 17);

  const rows = RAMP_ROWS.length + 1, ramp = new Uint8Array(256 * rows * 4);
  RAMP_ROWS.forEach((name, row) => {
    const stops = RAMPS[name]!;
    for (let i = 0; i < 256; i++) {
      const x = i / 255; let k = 0;
      while (k < stops.length - 2 && stops[k + 1]![0] < x) k++;
      const [x0, c0] = stops[k]!, [x1, c1] = stops[k + 1]!, f = clamp01((x - x0) / (x1 - x0)), a = hex(c0), b = hex(c1);
      ramp.set([mix(a[0], b[0], f), mix(a[1], b[1], f), mix(a[2], b[2], f), 255], (row * 256 + i) * 4);
    }
  });
  bits.forEach((bit, i) => ramp.set([...bit.color, 255], ((rows - 1) * 256 + i) * 4));
  const texture = (unit: number, repeat: boolean, mips: boolean) => {
    const made = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return made;
  };
  const UNIT = 13;
  const rampTexture = texture(UNIT, false, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, ramp);
  let paint: WebGLTexture | null = null, inkTexture: WebGLTexture | null = null;
  const load = (url: string, done: (image: HTMLImageElement) => void) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => void image.decode().catch(() => {}).then(() => { done(image); gl.activeTexture(gl.TEXTURE0); });
    image.src = url;
  };
  const wide = gl.getExtension("EXT_texture_filter_anisotropic");
  load("/images/profile-themes/singularity-paint.webp?v=d5ac5e73", (image) => {
    const made = texture(UNIT, true, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
    if (wide) gl.texParameteri(gl.TEXTURE_2D, wide.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    paint = made;
  });
  load("/images/profile-themes/singularity-ink.webp?v=9a90ad49", (image) => {
    const made = texture(UNIT, false, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    inkTexture = made;
  });

  // drawn on a smoothed layer of its own, then laid over the backdrop: the page's canvas has jagged edges
  const many = gl.createFramebuffer(), one = gl.createFramebuffer(), color = gl.createRenderbuffer(), depth = gl.createRenderbuffer(), layer = gl.createTexture();
  let size = [0, 0];
  // (it only grows: backdrops of different sizes can share this context and take turns)
  const fit = (width: number, height: number) => {
    if (size[0]! >= width && size[1]! >= height) return;
    const w = Math.max(size[0]!, width), h = Math.max(size[1]!, height);
    size = [w, h];
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    gl.bindRenderbuffer(gl.RENDERBUFFER, color); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, many);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.activeTexture(gl.TEXTURE0 + UNIT); gl.bindTexture(gl.TEXTURE_2D, layer);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, one); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, layer, 0);
  };

  const turned = (x: number, y: number, z: number, yaw: number, pitch: number): V3 => {
    const c = Math.cos(yaw), s = Math.sin(yaw), x1 = x * c + z * s, z1 = z * c - x * s, d = Math.cos(pitch), e = Math.sin(pitch);
    return [x1, y * d - z1 * e, z1 * d + y * e];
  };

  return {
    ready: () => paint !== null && inkTexture !== null,
    draw(width, height, time, pointer, scroll) {
      if (!paint || !inkTexture) return;
      const aspect = width / height, cover = Math.max(1, aspect / 1.7778), unit = 1080 / cover / 1.05, narrow = 1 - step(0.6, 1.6, aspect);
      const lean = [(pointer[0] - 0.5) * aspect, pointer[1] - 0.5], scale = (0.74 * mix(1, 0.92, narrow)) / unit;
      const x = (1365 - lean[0]! * 34 - 960 - mix(0, 405, narrow)) / unit, y = -(356 + lean[1]! * 34 - scroll * 330 - 540) / unit;
      if (y - 1.1 > 0.5) return;
      // it rolls slowly on its own and faces after the pointer
      const yaw = 0.16 * Math.sin(time * 0.42) + 0.05 * Math.sin(time * 0.97 + 1) + (pointer[0] - 0.5) * 0.42;
      const pitch = 0.06 * Math.sin(time * 0.31 + 2) - (pointer[1] - 0.5) * 0.24;
      const beat = 0.5 + 0.5 * Math.sin(time * 1.5), cycle = (time / 5.2) % 1, slide = step(0, 0.62, cycle);
      const frame = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
      fit(width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, many);
      gl.viewport(0, 0, width, height); gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      const bind = (unitAt: number, made: WebGLTexture | null) => { gl.activeTexture(gl.TEXTURE0 + unitAt); gl.bindTexture(gl.TEXTURE_2D, made); };
      bind(UNIT, paint); bind(UNIT + 1, rampTexture);
      gl.useProgram(ball);
      gl.uniform4f(at(ball, "u_place"), x, y, scale, aspect); gl.uniform2f(at(ball, "u_turn"), yaw, pitch);
      gl.uniform4f(at(ball, "u_drop"), CY - mix(872, 978, slide * slide), cycle < 0.62 ? step(0, 0.12, cycle) : 0, time, 0);
      gl.uniform1i(at(ball, "u_paint"), UNIT); gl.uniform1i(at(ball, "u_ramp"), UNIT + 1); gl.uniform3f(at(ball, "u_core"), CORE[0] - CX, CY - CORE[1], CORE[2]); gl.uniform1f(at(ball, "u_beat"), beat);
      gl.bindVertexArray(ballVao.array); gl.drawElements(gl.TRIANGLES, ballCount, gl.UNSIGNED_INT, 0);
      // grains and splinters circling the core
      bits.forEach((bit, i) => {
        const a = time * 0.11 * bit.orbit, dx = bit.p[0] - CORE[0], dy = bit.p[1] - CORE[1], c = Math.cos(a), s = Math.sin(a), px = CORE[0] + dx * c - dy * s, py = CORE[1] + dx * s + dy * c, w = Math.cos(bit.turn + time * bit.spin), h = Math.sin(bit.turn + time * bit.spin), flip = 0.35 + 0.65 * Math.abs(Math.cos(time * bit.spin * 1.7 + i));
        const corner = (k: number): V3 => { const [ex, ey] = [[-1, 0], [-0.1, -0.5], [1, -0.08], [0.2, 0.5]][k]!, lx = ex! * bit.size, ly = (ey! * bit.size * 2 * flip) / bit.stretch; return [px - CX + lx * w - ly * h, CY - py + lx * h + ly * w, bit.p[2]]; };
        [0, 1, 2, 0, 2, 3].forEach((k, j) => bitData.set([...corner(k), 0, 0, 1, 0, 0.5, i / 255, 0, rows - 1, 1952, 64, 0, 0, 0, 0], (i * 6 + j) * 17));
      });
      gl.bindVertexArray(bitVao.array); gl.bindBuffer(gl.ARRAY_BUFFER, bitVao.buffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, bitData); gl.drawArrays(gl.TRIANGLES, 0, bits.length * 6);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      // the ink, back to front
      bind(UNIT, inkTexture);
      gl.useProgram(ink);
      gl.uniform4f(at(ink, "u_place"), x, y, scale, aspect); gl.uniform2f(at(ink, "u_turn"), yaw, pitch); gl.uniform1f(at(ink, "u_time"), time); gl.uniform1i(at(ink, "u_ink"), UNIT);
      gl.bindVertexArray(inkVao.array); gl.drawElements(gl.TRIANGLES, inkIndex.length, gl.UNSIGNED_INT, 0);
      // the core, its light over what is in front, and the drop that has let go
      gl.useProgram(glow); gl.bindVertexArray(quad.array);
      gl.uniform4f(at(glow, "u_place"), x, y, scale, aspect); gl.uniform1f(at(glow, "u_beat"), beat);
      const c = turned(CORE[0] - CX, CY - CORE[1], CORE[2], yaw, pitch);
      gl.uniform1i(at(glow, "u_part"), 0); gl.uniform4f(at(glow, "u_at"), c[0], c[1], c[2] + 30, 262); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1i(at(glow, "u_part"), 1); gl.uniform4f(at(glow, "u_at"), c[0], c[1], c[2], 260); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const fall = (cycle - 0.62) / 0.1;
      if (fall > 0 && fall < 1) { const d = turned(337 - CX, CY - mix(985, 1062, fall * fall), 20, yaw, pitch); gl.uniform1i(at(glow, "u_part"), 2); gl.uniform4f(at(glow, "u_at"), d[0], d[1], d[2], 12); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      // smoothed, then over the backdrop
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, many); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, one);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      bind(UNIT, layer);
      gl.useProgram(final); gl.uniform1i(at(final, "u_layer"), UNIT); gl.uniform1f(at(final, "u_dim"), 1 - 0.2 * narrow); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0);
    },
  };
}
