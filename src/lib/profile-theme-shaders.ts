import type { SupporterProfileThemeId } from "./supporter-profile-themes";

/* The backdrops of the supporter profile themes, one GLSL ES 3.0 fragment
   shader each, drawn full-bleed behind a profile (profile-theme-gl.ts runs
   them). Every one defines `vec3 theme(vec2 uv, vec2 p, float t)`: `uv` runs
   0..1 over the canvas with y up, `p` is centred and measured in canvas
   heights, `t` is seconds. Shared inputs:
   - u_scroll: how far the page has scrolled, in viewport heights, so a
     backdrop can drift by at its own depth (0 where there is no page);
   - u_pointer: the pointer over the canvas, 0..1 with y up, eased;
   - PX: one canvas pixel in `p` units, to keep small things from vanishing
     in a thumbnail.
   They stay dark: white text and the page's panels sit on top. */

export const PROFILE_THEME_VERTEX = `#version 300 es
in vec2 a_position;
void main() { gl_Position = vec4(a_position, 0., 1.); }
`;

// language=GLSL
export const PROFILE_THEME_PRELUDE = `#version 300 es
precision highp float;
uniform float u_time;
uniform vec2 u_res;
uniform vec2 u_pointer;
uniform float u_scroll;
out vec4 fragColor;
float PX;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + 7.1;
    a *= .5;
  }
  return v;
}

// Value noise on an integer hash. The float hash above is chaotic in the
// last bit of its input, and some phone GPUs (Adreno) round the corner two
// cells share differently from each side, so its noise tears along its grid:
// the Universe Shifter's ink came out in boxes cut along rings, and Sakura's
// canopy in squares. Integer maths gives every GPU the same bits, once ints
// are full precision: a fragment shader's default is mediump, 16 bits on
// phones, where the multiplies overflow and every value comes out the same.
// Shifted positive before the uint conversion, which is undefined for
// negatives. Themes tuned on the float noise keep it; new ones use these.
precision highp int;

float ihash(ivec2 c) {
  uvec2 q = uvec2(c + 0x40000000) * uvec2(1597334673u, 3812015801u);
  return float(((q.x ^ q.y) * 1597334673u) >> 8) * (1. / 16777216.);
}

float inoise(vec2 p) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(ihash(i), ihash(i + ivec2(1, 0)), f.x), mix(ihash(i + ivec2(0, 1)), ihash(i + ivec2(1, 1)), f.x), f.y);
}

float ifbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 5; i++) {
    v += a * inoise(p);
    p = p * 2.03 + 7.1;
    a *= .5;
  }
  return v;
}

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

vec2 pointerP() {
  return (u_pointer - .5) * vec2(u_res.x / u_res.y, 1.);
}

/* Twinkling points: \`scale\` cells per unit, \`density\` the share of cells lit.
   Each layer's grid is turned its own way and a star sits anywhere in its
   cell, mostly tiny with now and then a bigger one, so no rows show. */
float stars(vec2 p, float scale, float density, float t) {
  vec2 cell = rot(scale * 1.37) * p * scale;
  vec2 id = floor(cell);
  vec2 f = fract(cell);
  float h = hash(id);
  if (h > density) return 0.;
  float size = pow(hash(id + 7.7), 5.);
  // a pixel or two across, whatever the layer: brighter stars are a touch bigger, never a disc
  float r = max(.02, PX * scale * (1.3 + 1.3 * size));
  vec2 o = r + vec2(hash(id + 1.3), hash(id + 2.7)) * (1. - 2. * r);
  float tw = .7 + .3 * sin(t * (.6 + 2.4 * hash(id + 5.)) + h * 40.);
  // a crisp point, not a soft disc
  return smoothstep(r, r * .35, length(f - o)) * tw * (.3 + .55 * hash(id + 9.1) + .5 * size) * min(1., .06 / r);
}

/* Distance between the nearest and second nearest cell points: 0 on a cell's edge. */
float voronoiEdge(vec2 x) {
  vec2 n = floor(x), f = fract(x);
  float m1 = 8., m2 = 8.;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = vec2(hash(n + g), hash(n + g + 7.3));
      float d = length(g + o - f);
      if (d < m1) { m2 = m1; m1 = d; } else if (d < m2) { m2 = d; }
    }
  }
  return m2 - m1;
}
`;

export const PROFILE_THEME_MAIN = `
void main() {
  PX = 1. / u_res.y;
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 p = (gl_FragCoord.xy - .5 * u_res) / u_res.y;
  vec3 col = theme(uv, p, u_time);
  // a touch of noise, so the dark gradients do not band
  col += (hash(gl_FragCoord.xy + fract(u_time) * 31.) - .5) / 180.;
  fragColor = vec4(max(col, 0.), 1.);
}
`;

const shader = (body: string) => `${PROFILE_THEME_PRELUDE}\n${body}\n${PROFILE_THEME_MAIN}`;

// language=GLSL
/* What the themes rendered in Blender share: where a pixel looks on the picture,
   the moving lights, a drifting sky, cutting a sprite from the stack. */
const BAKED_SCENE = `
// A baked scene (u_sprite): the 2048 x 1152 picture on top; below it at half size each moving light's share of the light (left)
// and nearness, flow and the open sky (right); then a theme's own sprites. BK_H is the whole stack's height.
uniform sampler2D u_sprite;

float bkS(float a, float b, float x) { return smoothstep(a, b, x); }

// Where a pixel looks on the picture, 0..1 from the bottom left: cover-fitted a touch larger than the screen. A phone centres on focus.
vec2 bkAt(vec2 p, float zoom, float focus, float lift) {
  float aspect = u_res.x / u_res.y, wide = max(1., aspect / 1.7778);
  vec2 f = vec2(p.x / (1.7778 * wide), p.y / wide) / zoom + .5;
  f.x += (focus - .5) * (1. - bkS(.6, 1.6, aspect));
  f.y += lift + min(u_scroll, 3.) * .010;
  return f;
}
vec4 bkMap(vec2 f, float lod) { return textureLod(u_sprite, vec2(.5 + clamp(f.x, .002, .998) * .5, (1152.5 + (1. - clamp(f.y, .002, .998)) * 575.) / BK_H), lod); }
vec3 bkShare(vec2 f) { return textureLod(u_sprite, vec2(clamp(f.x, .002, .998) * .5, (1152.5 + (1. - clamp(f.y, .002, .998)) * 575.) / BK_H), 0.).rgb; }
vec3 bkPic(vec2 f) { return texture(u_sprite, vec2(clamp(f.x, .001, .999), (1. - clamp(f.y, .001, .999)) * 1151. / BK_H)).rgb; }
// Near things slide further than far ones as the pointer moves.
vec2 bkLean(vec2 f, vec2 k) { vec2 l = pointerP() * k; return clamp(f + l * (.35 + .65 * bkMap(f + l * .5, 3.).r), .001, .999); }
// The picture drifting along vel (picture widths a second) without ever running out: two copies half a turn apart, each fading while it restarts.
vec3 bkDrift(vec2 f, vec2 vel, float turn, float t) {
  float a = fract(t / turn), b = fract(a + .5);
  return mix(bkPic(f - vel * turn * (a - .5)), bkPic(f - vel * turn * (b - .5)), abs(a * 2. - 1.));
}
// The same drift over the sky's own plate (1024 x 576, from row top down), which has nothing standing in it.
vec3 bkPlate(vec2 f, float top) { return textureLod(u_sprite, vec2(clamp(f.x, .002, .998) * .5, (top + .5 + (1. - clamp(f.y, .002, .998)) * 575.) / BK_H), 0.).rgb; }
vec3 bkSky(vec2 f, vec2 vel, float turn, float t, float top) {
  float a = fract(t / turn), b = fract(a + .5);
  return mix(bkPlate(f - vel * turn * (a - .5), top), bkPlate(f - vel * turn * (b - .5), top), abs(a * 2. - 1.));
}
// The scene relit: on is each group's strength now, 1 as it was rendered.
vec3 bkLight(vec3 col, vec2 f, vec3 on) { vec3 s = bkShare(f); return col * pow(max(max(1. - dot(s, vec3(1.)), 0.) + dot(s, on), 0.), .62); }
// A sprite from the stack: q 0..1 across it (y up), r its left, top, width and height in pixels.
vec4 bkCut(vec2 q, vec4 r, float lod) {
  if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) return vec4(0.);
  float in_ = lod > .01 ? exp2(ceil(lod)) : .5;                       // keep off the edge by what this size blurs together, or the sprite stored next to it shows as a thin line
  return textureLod(u_sprite, (r.xy + clamp(.5 + vec2(q.x, 1. - q.y) * (r.zw - 1.), vec2(in_), r.zw - in_)) / vec2(2048., BK_H), lod);
}
// Shade behind the name and avatar; a phone has them across most of its top.
vec3 bkShade(vec3 col, vec2 p, float k, float phone) {
  float aspect = u_res.x / u_res.y, narrow = bkS(.5, 1.3, aspect);
  col *= 1. - k * bkS(.12, -.22, p.x / aspect) * bkS(-.16, .12, p.y) * narrow;
  return col * (1. - phone * bkS(-.10, .22, p.y) * (1. - narrow));
}`;

export const PROFILE_THEME_SHADERS: Record<SupporterProfileThemeId, string> = {
  // Aurora: curtains of light hung high over a still lake, seen from its
  // shore: ribbons crossing the sky, bright along the lower edge, fading up
  // from green into violet, and again in the water. They gather toward the
  // pointer.
  aurora: shader(`
/* Aurora: curtains of light hung high over a still lake, seen from its
   shore. They run across the sky in ribbons, bright along the lower edge and
   fading upward from green into violet, fine rays standing in them. */
const float AU_HZ = -.15;   // where the far shore sits on the page

/* How much of ribbon k hangs over the point P of the sky (x across, y away
   from the eye), and how bright its rays are there. wide is how far a sight
   line moves across the sky between one height and the next, so a ribbon far
   off stays a ribbon instead of breaking into copies. */
float auRibbon(vec2 P, float t, float k, float wide) {
  float mid = 1.9 + k * 1.7 + (.32 - k * .3) * P.x + 1.05 * sin(P.x * .62 + k * 2.3 + t * .05) + .5 * sin(P.x * 1.55 - k * 1.1 - t * .08) + .7 * (inoise(vec2(P.x * .55 + t * .03, k * 5.)) - .5);
  float w = .17 + .09 * sin(P.x * .5 + k * 1.7 + t * .04);
  float we = sqrt(w * w + wide * wide);
  float d = (P.y - mid) / we;
  if (abs(d) > 2.6) return 0.;
  float far = smoothstep(4., 16., length(P));
  float rays = inoise(vec2(P.x * 6.5 + t * .22 * (k == 1. ? -1. : 1.), k * 7. + t * .06));
  rays = mix(.12 + 2.1 * rays * rays * rays, .5, far);
  // brightness travels along it in slow swells
  float swell = .4 + .6 * (.5 + .5 * sin(P.x * .6 - t * .28 + k * 2.));
  return exp(-d * d) * (w / we) * rays * swell;
}

/* The curtains' light along a sight line: the sky sampled at a few heights
   between their lower edge and their tops. */
vec3 auCurtains(vec3 rd, float t, int steps, float jitter) {
  vec3 sum = vec3(0.);
  float run = length(rd.xz) / rd.y;
  for (int j = 0; j < 12; j++) {
    if (j >= steps) break;
    float a = (float(j) + jitter) / float(steps);
    float h = mix(1., 2.4, a);
    vec2 P = rd.xz / rd.y * h;
    float wide = run * 1.4 / float(steps);
    float glow = auRibbon(P, t, 0., wide) + auRibbon(P, t, 1., wide) * .8 + auRibbon(P, t, 2., wide) * .6;
    vec3 tint = mix(vec3(.16, 1., .5), vec3(.62, .26, 1.), smoothstep(.2, .8, a));
    tint = mix(tint, vec3(.9, 1., .75), smoothstep(.12, 0., a) * .5);
    sum += tint * glow * (exp(-a * 5.) * 1.6 + exp(-a * 1.3) * .7) / (1. + dot(P, P) * .01);
  }
  return sum * 7.6 / float(steps) * smoothstep(.015, .16, rd.y);
}

/* The night sky behind them. */
vec3 auSky(vec2 p, float y, float t) {
  vec3 col = mix(vec3(.02, .06, .09), vec3(.004, .012, .035), smoothstep(0., .5, y));
  // the Milky Way, faint and aslant
  vec2 m = rot(.5) * p;
  float way = exp(-pow(m.y * 3.2 - .3, 2.)) * (.4 + .6 * ifbm(m * 3. + 7.));
  col += vec3(.05, .06, .1) * way * .6;
  col += vec3(.8, .88, 1.) * (stars(p, 28., .16, t) + .6 * stars(p + 3.1, 60., .2 + .2 * way, t)) * smoothstep(0., .12, y);
  return col;
}

/* A line of spruce: how far the tops reach above the ground at x. */
float auSpruce(float x, float y, float scale, float seed) {
  float c = x * scale + seed * 13.;
  float id = floor(c), f = fract(c) - .5;
  float tall = (.35 + .65 * hash(vec2(id, seed))) * (.5 + 1.1 * inoise(vec2(x * 2.3, seed * 3.))) / scale * 2.1;
  float up = y / tall;
  if (up > 1. || up < 0.) return up < 0. ? 1. : 0.;
  // boughs: the outline steps in and out on the way up
  float half_ = .5 * (1. - up) * (.6 + .4 * fract(up * 6. + hash(vec2(id, seed + 1.))));
  return smoothstep(half_ + PX * scale, half_ - PX * scale, abs(f));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float sc = min(u_scroll, 3.);
  vec2 ptr = pointerP();
  // the shore drifts up a little as the page scrolls
  float hz = AU_HZ + sc * .07;
  float y = p.y - hz;
  float jitter = .5 + (hash(gl_FragCoord.xy) - .5) * .12;
  vec3 col;
  if (y > 0.) {
    vec3 rd = normalize(vec3(p.x, y, 1.05));
    col = auSky(p, y, t);
    vec3 glow = auCurtains(rd, t, 12, jitter);
    // they gather toward the pointer
    col += glow * (1. + .6 * exp(-length(p - ptr) * 3.));
    // far hills, then the spruce along the shore
    float hill = .018 + .05 * ifbm(vec2(p.x * 1.7, 2.));
    col = mix(col, vec3(.012, .03, .045) + glow * .04, smoothstep(PX, -PX, y - hill));
    float trees = max(max(auSpruce(p.x, y - .008, 40., 1.) * .85, auSpruce(p.x + .013, y - .003, 27., 3.)), auSpruce(p.x, y, 17., 2.));
    col = mix(col, vec3(.003, .008, .012), trees);
  } else {
    // the lake: the sky upside down, drawn out and broken by the water
    float dy = -y;
    float rip = inoise(vec2(p.x * 9., dy * 70. - t * .25)) - .5;
    vec2 pr = vec2(p.x + rip * (.012 + dy * .05), dy * (.92 + .1 * rip));
    vec3 rd = normalize(vec3(pr.x, pr.y, 1.05));
    col = auSky(vec2(pr.x, hz + pr.y), pr.y, t) * .5;
    col += auCurtains(rd, t, 6, jitter) * .8 * (1. + .6 * exp(-length(vec2(p.x, hz + dy) - ptr) * 3.));
    float hill = .018 + .05 * ifbm(vec2(pr.x * 1.7, 2.));
    float trees = max(max(max(auSpruce(pr.x, pr.y - .008, 40., 1.) * .85, auSpruce(pr.x + .013, pr.y - .003, 27., 3.)), auSpruce(pr.x, pr.y, 17., 2.)), smoothstep(PX * 3., -PX * 3., pr.y - hill) * .8);
    col = mix(col, vec3(.003, .008, .012), trees);
    // the water itself, darker toward the near shore, a pale line where it meets the far one
    col *= .55 + .45 * exp(-dy * 2.2);
    col += vec3(.03, .09, .09) * exp(-dy * 60.) * .5;
    col += vec3(.01, .02, .03) * smoothstep(.05, .6, dy);
  }
  col *= 1. - .25 * dot(p, p);
  return col;
}
`),

  // Sakura: dusk under a soft blossom canopy along the top of the hero,
  // with lantern glows far behind. The petals falling through it are real
  // geometry, drawn over this by profile-theme-petals.ts.
  sakura: shader(`
vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  vec3 col = mix(vec3(.04, .012, .03), vec3(.11, .035, .075), smoothstep(-.5, .55, p.y));
  col += vec3(.17, .05, .1) * exp(-length(p - vec2(.35, .45)) * 1.8);
  // a blossom canopy far out of focus along the top of the hero, thickest
  // in its right corner, riding away with it: just a soft pink haze
  float top = p.y - u_scroll - .5;
  float clump = ifbm(vec2(p.x * 1.8 + t * .01, (p.y - u_scroll) * 1.8));
  float reach = .18 + .14 * smoothstep(-.2, .6, p.x / aspect) + .12 * (clump - .5);
  float canopy = smoothstep(-reach - .08, -reach + .1, top);
  vec3 bloom = mix(vec3(.36, .1, .22), vec3(.85, .45, .62), smoothstep(.35, .75, clump));
  col = mix(col, bloom * .6, canopy * .8);
  // a few lantern glows far behind, very soft
  vec2 bq = (p - vec2(0., u_scroll * .4)) * 1.6 + vec2(t * .02, 0.);
  vec2 bid = floor(bq);
  vec2 bf = fract(bq) - .5 - (vec2(hash(bid + 2.), hash(bid + 4.)) - .5) * .4;
  float bok = exp(-dot(bf, bf) * 30.) * step(.75, hash(bid));
  col += mix(vec3(1., .5, .65), vec3(1., .75, .55), hash(bid + 6.)) * bok * .06;
  return col;
}`),

  // Synthwave: a striped sun over a neon grid racing toward you; the sky
  // scrolls away with the hero until the grid is all there is. The grid
  // steers after the pointer.
  synthwave: shader(`
vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  // the sky and sun belong to the hero and scroll away with it, leaving the grid
  float hz = .05 + min(u_scroll, 1.);
  // the grid, worked out for every pixel so its derivatives hold at the horizon.
  // Its horizon stops just above the top edge: one sitting higher would bring
  // the floor so close that a cell outgrows the screen, leaving one line
  // standing and single lines flashing past.
  float dy = max(min(hz, .58) - p.y, 1e-3);
  // past the hero the cells shrink, so the grid behind the content stays a grid
  float z = .3 / dy * mix(1., 3., smoothstep(.3, 1.3, u_scroll));
  vec2 g = vec2((p.x - (u_pointer.x - .5) * .25) * z * 1.6, z + t * 1.4);
  vec2 a = abs(fract(g - .5) - .5) / max(fwidth(g), 1e-4);
  vec3 col;
  if (p.y > hz) {
    float h = p.y - hz;
    col = mix(vec3(.4, .05, .32), vec3(.05, .01, .13), smoothstep(0., .45, h));
    col += vec3(.75, .85, 1.) * stars(p, 40., .12, t) * smoothstep(.05, .35, h) * .7;
    vec2 c = vec2(aspect * .27, hz + .2);
    float r = .13;
    float d = length(p - c);
    float y = (p.y - c.y) / r;
    float cut = step(.5, fract(y * 5.5 + t * .35)) + step(.15, y);
    float sun = smoothstep(r + PX * 2., r - PX * 2., d) * min(cut + step(-.05, y), 1.);
    vec3 sunCol = mix(vec3(1., .2, .55), vec3(1., .86, .32), smoothstep(-r, r, p.y - c.y));
    col = mix(col, sunCol, sun);
    col += vec3(1., .3, .5) * exp(-max(d - r, 0.) * 7.) * .35;
  } else {
    float line = 1. - min(min(a.x, a.y), 1.);
    float glow = exp(-min(a.x, a.y) * .25) * .35;
    float fade = smoothstep(0., .22, dy);
    col = vec3(.035, .0, .07) + vec3(.25, .05, .3) * exp(-dy * 6.);
    col += mix(vec3(1., .2, .75), vec3(.25, .8, 1.), smoothstep(.0, .5, dy)) * (line + glow) * fade * .8;
  }
  col += vec3(1., .35, .7) * exp(-abs(p.y - hz) * 22.) * .55;
  return col;
}`),

  // Deep sea: caustic light near the surface, slanted god rays, bubbles
  // rising; the water darkens as the page scrolls deeper.
  abyss: shader(`
float caustic(vec2 uv, float time) {
  vec2 p = uv * 6.28318 - 250.;
  vec2 i = p;
  float c = 1.;
  float inten = .005;
  for (int n = 0; n < 4; n++) {
    float tt = time * (1. - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1. / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
  }
  c /= 4.;
  c = 1.17 - pow(c, 1.4);
  return pow(abs(c), 8.);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float sc = u_scroll;
  float depth = max(.5 - p.y + sc * .55, 0.);
  vec3 col = mix(vec3(.02, .17, .24), vec3(.0, .01, .025), smoothstep(0., 1.7, depth));
  float c = caustic(p * .9 + vec2(0., sc * .5), t * .35 + 23.);
  col += vec3(.3, .85, 1.) * min(c, 1.2) * exp(-depth * 2.) * .35;
  float slant = p.x + p.y * .35;
  float rays = smoothstep(.45, .9, fbm(vec2(slant * 5., t * .1)));
  col += vec3(.2, .6, .75) * rays * exp(-depth * 1.3) * .3;
  // bubbles in three depths, tiny and many far off, few and large up close.
  // Each column has one size, so one rise speed: bigger bubbles climb faster
  // and sway wider, and the biggest flatten and wobble as they go. An air
  // bubble in water mirrors the lit water at its edge, so the rim is a bright
  // silver that fades inward, with a sharp window of light at the top and a
  // soft crescent where that light leaves at the bottom. The near layer is out
  // of focus. Some columns are streams, strings of small bubbles on one path.
  float lit = .3 + .7 * exp(-depth * .7) + rays * .6;
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float s = 20. / (1. + fl * 1.6);
    vec2 q = p * s;
    float cx = floor(q.x);
    float hc = hash(vec2(cx, fl * 13.));
    float stream = step(.86, hash(vec2(cx, fl * 13. + 5.)));
    // radius in cell units, mostly small
    float r = mix(.09 + .2 * pow(hc, 3.), .07 + .04 * hc, stream);
    float rw = r / s;
    float speed = (.04 + .5 * sqrt(rw)) * (1. + fl * .15);
    float yShift = t * speed * s + sc * s * (.2 + fl * .13);
    q.y -= yShift;
    vec2 id = vec2(cx, floor(q.y));
    float h = hash(id + fl * 31.);
    if (h > mix(.13, .62, stream)) continue;
    float blur = fl * fl * .025;
    float wob = smoothstep(.012, .05, rw);
    float room = .5 - r * (1.25 + blur);
    // where along its own wavering path the bubble is
    float yw = id.y + .5 + yShift;
    float ph = yw * mix((2.2 - 1.2 * wob) / (1. + r * 4.), .35, stream) + hc * 40. + t * .5 * stream;
    float sway = min(room, mix(.03 + r * .7, .22, stream));
    vec2 c = vec2(.5 + sin(ph) * sway, .5 + (hash(id + 3.3) - .5) * room * mix(1.6, .5, stream));
    r *= mix(.9 + .2 * hash(id + 7.), .6 + .8 * hash(id + 7.), stream);
    vec2 e = (fract(q) - c) / r;
    // big ones flatten, tilt with the sway and quiver
    e = rot(cos(ph) * .35 * wob) * e;
    float squash = 1. + wob * (.14 + .07 * sin(t * 9. + h * 60.));
    e *= vec2(1. / squash, squash);
    float n = length(e);
    float aa = PX * s / r * 1.4 + blur;
    float inside = smoothstep(1. + aa * .5, 1. - aa * .5, n);
    if (inside <= 0.) continue;
    float rim = pow(min(n, 1.), 6.) + .55 * smoothstep(1. - aa - .12, 1. - aa * .3, n);
    float window = smoothstep(.2 + aa * .4, .08, length((e - vec2(-.32, .44)) * vec2(1., 1.5)));
    float crescent = smoothstep(.45, .9, n) * smoothstep(1., .8, n) * smoothstep(-.1, -.75, e.y);
    float glint = smoothstep(.1 + aa * .3, .03, length(e - vec2(.42, -.5)));
    float fade = (.5 + fl * .25) * lit * (1. - blur * 2.);
    col *= 1. - inside * .18;
    col += vec3(.45, .8, .95) * inside * (rim * .55 + crescent * .5) * fade;
    col += vec3(.85, .97, 1.) * (window + glint * .35) * inside * fade * (1. - blur * 3.);
  }
  // marine snow
  col += vec3(.5, .75, .8) * stars(p + vec2(t * .006, t * .012 - sc * .4), 46., .12, t * .3) * .35;
  return col;
}`),

  // Nebula: clouds of violet and rose gas, four layers of stars at their own
  // depths, a shooting star now and then; the gas brightens near the pointer.
  cosmos: shader(`
vec3 theme(vec2 uv, vec2 p, float t) {
  float sc = u_scroll;
  vec2 np = p * 1.5 + vec2(t * .012, -sc * .1);
  float w1 = fbm(np + vec2(t * .015, 0.));
  float w2 = fbm(np * 1.3 + w1 * 1.8 + vec2(-t * .012, t * .008));
  float neb = smoothstep(.28, .78, w2);
  vec3 nebCol = mix(vec3(.12, .3, .85), vec3(.42, .14, .7), smoothstep(.3, .7, w1));
  nebCol = mix(nebCol, vec3(.95, .32, .55), smoothstep(.62, .9, w2));
  vec3 col = vec3(.008, .006, .022) + nebCol * neb * .75 + nebCol * pow(neb, 4.) * .5;
  col *= .55 + .45 * smoothstep(.2, .6, fbm(np * 2.4 + 5.));
  col += mix(vec3(.05, .03, .14), vec3(.12, .03, .1), smoothstep(.3, .7, w1)) * smoothstep(.2, .7, w1);
  col += nebCol * neb * .3 * exp(-length(p - pointerP()) * 2.6);
  col += vec3(.85, .9, 1.) * stars(p - vec2(0., sc * .05), 22., .12, t);
  col += vec3(.8, .85, 1.) * stars(p - vec2(0., sc * .12) + 1.7, 44., .16, t) * .65;
  col += vec3(.75, .8, 1.) * stars(p - vec2(0., sc * .24) + 4.3, 84., .22, t) * .4;
  // a few nearer, brighter ones
  col += vec3(.95, .9, 1.) * stars(p - vec2(0., sc * .08) + 9.1, 9., .18, t);
  // shooting star
  float period = 7.;
  float seed = floor(t / period);
  float ph = fract(t / period);
  vec2 dir = normalize(vec2(-.85, -.42));
  vec2 start = vec2((hash(vec2(seed, 1.)) * .9 + .1) * u_res.x / u_res.y * .5, .25 + .2 * hash(vec2(seed, 2.)));
  float run = ph / .12;
  if (run < 1.) {
    vec2 head = start + dir * run * .9;
    vec2 tail = head - dir * .28;
    vec2 pa = p - tail, ba = head - tail;
    float k = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
    float d = length(pa - ba * k);
    col += vec3(.85, .9, 1.) * exp(-d / max(PX * 1.2, .0015)) * k * k * sin(run * 3.14159) * 1.2;
  }
  return col;
}`),

  // Code rain: columns of flickering glyphs falling, brightest at the head;
  // the glyphs under the pointer light up.
  terminal: shader(`
vec3 theme(vec2 uv, vec2 p, float t) {
  vec3 col = vec3(.002, .012, .006);
  vec2 cell = vec2(.014, .02);
  vec2 q = vec2(p.x, .5 - p.y + u_scroll * .5) / cell;
  vec2 id = floor(q);
  vec2 f = fract(q);
  float cs = hash(vec2(id.x, 3.7));
  float live = step(.3, hash(vec2(id.x, 5.1)));
  float speed = 10. + 18. * cs;
  float len = 14. + 30. * hash(vec2(id.x, 9.1));
  float period = 70. + 60. * hash(vec2(id.x, 1.3));
  float head = mod(t * speed + cs * 300., period + len);
  float d = head - mod(id.y, period + len);
  float trail = (d >= 0. && d < len) ? pow(1. - d / len, 1.7) : 0.;
  vec2 g = floor(f * vec2(5., 7.));
  float flip = floor(t * (1.5 + 5. * hash(id + 1.)) + hash(id) * 10.);
  float on = step(.5, hash(id * 1.31 + g * 7.17 + flip * .37));
  on *= step(.12, f.x) * step(f.x, .88) * step(.1, f.y) * step(f.y, .9);
  vec3 green = vec3(.18, 1., .42);
  col += green * on * trail * live * .5;
  col += vec3(.75, 1., .82) * on * live * step(0., d) * step(d, 1.) * .85;
  col += green * on * .028;
  col += green * on * .3 * exp(-length(p - pointerP()) * 9.);
  col += green * .025 * exp(-abs(fract(uv.y + t * .06) - .5) * 30.);
  col *= .7 + .3 * smoothstep(.95, .2, length(p * vec2(.75, 1.)));
  return col;
}`),

  // Inferno: a lava field creeping toward the eye. Black crust broken into
  // plates, molten channels braided through it with a skin forming and
  // tearing, sparks lifting off into the smoke.
  inferno: shader(`
/* Inferno: a lava field creeping toward the eye, seen from above and a
   little ahead. Black crust broken into plates, molten channels braided
   through it, sparks lifting off into the smoke. */

/* How hot something glows: black, dull red, orange, yellow, near white. */
vec3 ifGlow(float T) {
  return vec3(clamp(T * 2.4, 0., 1.), clamp(T * T * 1.45, 0., 1.) * .95, clamp(pow(T, 5.) * .75, 0., 1.));
}

/* Sparks: one layer of them, rising and swaying, each drawn out along its
   path with a soft glow round it. */
float ifSparks(vec2 p, float t, float scale, float seed) {
  vec2 q = p * scale + vec2(seed * 7.3, -t * (.55 + .2 * seed));
  q.x += .25 * sin(q.y * .5 + seed * 4.);
  vec2 id = floor(q), f = fract(q) - .5;
  float h = hash(id + seed * 13.);
  if (h > .16) return 0.;
  vec2 d = f - (vec2(hash(id + 3.1), hash(id + 5.7)) - .5) * .5;
  float size = pow(hash(id + 8.), 2.5);
  float r = .018 + .04 * size + PX * scale * .8;
  // it flares and gutters as it rises
  float lit = .55 + .45 * sin(t * (3. + 5. * hash(id + 4.)) + h * 50.);
  lit *= smoothstep(0., .2, h / .16);
  float core = smoothstep(r, r * .25, length(d * vec2(1., .55)));
  float halo = exp(-dot(d, d) / (r * r * 9.)) * .35;
  return (core + halo) * lit * (.5 + size);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 ptr = pointerP();
  // heat off the lava bends the view, more the further off
  vec2 ps = p + (.3 + uv.y) * .0035 * (vec2(inoise(p * 11. + vec2(0., -t * 1.4)), inoise(p * 11. + vec2(7., -t * 1.4))) - .5);
  // the eye: one unit over the field, tipped down
  const float F = 1.25, CS = .777, SN = .629;
  vec3 rd = vec3(ps.x + ptr.x * .03, ps.y * CS - F * SN + ptr.y * .02, ps.y * SN + F * CS);
  float k = 1. / -rd.y;
  vec2 wp = vec2(rd.x, rd.z) * k;
  float far = smoothstep(.5, 3.4, wp.y);
  float foot = k * PX * 1.6;
  // where the pointer rests on the field: the crust breaks open under it
  vec3 prd = vec3(ptr.x * 1.03, ptr.y * (CS + .02) - F * SN, ptr.y * SN + F * CS);
  vec2 away = wp - prd.xz / -prd.y;
  float stir = exp(-dot(away, away) / .07);
  // the whole field creeps toward the eye
  wp.y += t * .035 - u_scroll * .5;
  vec2 warp = vec2(ifbm(wp * 1.4), ifbm(wp * 1.4 + 5.2)) - .5;
  vec2 q = wp + warp * .5;
  // molten channels, braided along the flow
  float n1 = inoise(vec2(q.x * 1.15 + 11., q.y * .42));
  float n2 = inoise(vec2(q.x * 2.3 - 4., q.y * .85 + 3.));
  float ridge = 1. - abs(2. * n1 - 1.);
  float ridge2 = 1. - abs(2. * n2 - 1.);
  float H = smoothstep(.76, 1., ridge) + .4 * smoothstep(.8, 1., ridge2) * smoothstep(.4, .8, ridge);
  H *= .82 + .18 * sin(t * .5 + inoise(wp * .7) * 9.);
  H = clamp(H + stir * .3, 0., 1.);
  // the crust: plates with wandering edges, cracked finer inside
  float e = voronoiEdge(q * 3.6);
  float e2 = voronoiEdge(q * 11. + 3.);
  float cw = mix(.016, .52, pow(H, 1.3)) + foot * 3.6;
  float crack = 1. - smoothstep(cw * .55, cw, e);
  // what flows in the channels: bright threads drawn out along the stream, running faster than the crust
  float thread = ifbm(vec2(q.x * 4., q.y * 1.3 + t * .22) + warp * 2.);
  // heat comes down the cracks in slow surges
  float surge = smoothstep(.5, .85, inoise(wp * .9 - vec2(t * .04, t * .1)));
  float T = crack * mix(.3, .7, H) * (.58 + .52 * thread) * (1. + .7 * surge * (1. - H));
  // where it runs open a skin keeps forming and tearing: dull rafts, bright seams between them
  float open = smoothstep(.3, .85, H) * crack;
  vec2 sq = vec2(q.x * 12., q.y * 6.5 + t * .26) + warp * 5.;
  float se = voronoiEdge(sq);
  float raft = smoothstep(.03, .16, se) * smoothstep(.36, .6, ifbm(sq * .3 + 9.));
  T = mix(T, T * (.42 + .25 * thread), raft * open);
  T += open * (1. - smoothstep(0., .06 + foot * 20., se)) * .2 * (.4 + thread);
  // hairline cracks glow where the rock is still hot underneath
  float hair = (1. - smoothstep(.0, .035 + foot * 9., e2)) * (1. - far * .7);
  T = max(T, hair * (.16 + .5 * H) * (1. - crack));
  // the plates: dark, rough, their rims lit by the lava beside them
  float rough = ifbm(q * 9.);
  vec3 rock = vec3(.05, .04, .04) * (.35 + 1.1 * rough * rough) + vec3(.022, .024, .03) * smoothstep(.1, .5, e) * rough;
  float rim = smoothstep(cw * 3.2 + .05, cw, e) * (.25 + H);
  rock += vec3(.9, .22, .03) * rim * .34 * (.6 + .8 * rough);
  rock += vec3(.5, .06, .0) * H * H * .22;
  vec3 col = mix(rock, ifGlow(T), smoothstep(.02, .26, T));
  // smoke and glow hang over the far field
  float smoke = ifbm(vec2(p.x * 1.6 + t * .03, p.y * 2.4 - t * .05) + warp);
  vec3 haze = vec3(.32, .06, .012) * (.4 + .6 * H) + vec3(.03, .012, .01);
  col = mix(col, haze, far * (.3 + .45 * smoke));
  col *= 1. - .6 * smoothstep(.42, .75, smoke) * (.25 + .75 * far);
  // the far glow, through the smoke
  col += vec3(.34, .07, .015) * pow(far, 2.5) * (.35 + .65 * smoke);
  // sparks, near ones large and soft
  float sp = ifSparks(p, t, 5., 1.) + ifSparks(p + 3., t, 9., 2.) * .8 + ifSparks(p - 5., t, 15., 3.) * .6;
  col += vec3(1., .5, .12) * sp;
  col *= 1. - .32 * dot(p, p);
  return col;
}
`),

  // Frost: a frozen lake at blue hour. Clear black ice, its cracks hanging in
  // the depth like sheets of glass, snow in the air, a ring round the moon.
  // Scrolling tips the eye down until the ice fills the page.
  frost: shader(`
/* Frost: a frozen lake at blue hour, seen from a little over the ice. Clear
   black ice, its cracks hanging in the depth like sheets of glass, snow
   blowing across, a ring round the moon. */
const float FR_H = .5;    // the eye's height over the ice
const float FR_N = 1.31;  // how much ice bends light

float frRidge(float x, float seed) {
  float v = 0., a = .5;
  x += seed * 17.3;
  for (int i = 0; i < 5; i++) {
    float r = 1. - abs(2. * inoise(vec2(x, seed * 3.7 + float(i))) - 1.);
    v += a * r * r;
    x = x * 2.07 + 3.3;
    a *= .5;
  }
  return v;
}

/* How far x is from the nearest wall between two cells. */
float frEdge(vec2 x) {
  ivec2 n = ivec2(floor(x));
  vec2 f = fract(x);
  float m1 = 8., m2 = 8.;
  vec2 p1 = vec2(0.), p2 = vec2(0.);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 g = ivec2(i, j);
      vec2 o = vec2(g) + vec2(ihash(n + g), ihash(n + g + ivec2(57, 113))) - f;
      float d = dot(o, o);
      if (d < m1) { m2 = m1; p2 = p1; m1 = d; p1 = o; } else if (d < m2) { m2 = d; p2 = o; }
    }
  }
  return (m2 - m1) / (2. * max(length(p2 - p1), 1e-3));
}

/* One family of cracks in the ice, straight runs meeting at corners. x is
   the crack on the surface, y its wall hanging below, seen through the ice in
   front of it: o is how far a ray runs on for each unit it sinks, D how deep
   the crack goes. */
vec3 frCrack(vec2 wp, vec2 o, float freq, float seed, float foot, float D) {
  vec2 q = rot(seed) * wp * freq + seed * 7.;
  q += .06 * (vec2(inoise(q * 4.), inoise(q * 4. + 9.)) - .5);
  vec2 oq = rot(seed) * o * freq;
  float e = frEdge(q);
  float line = smoothstep((.0016 + foot * 1.5) * freq, foot * .3 * freq, e);
  const float S = .035;
  float slope = (frEdge(q + oq * S) - e) / S;
  float wall = 0.;
  float ds = e / max(-slope, 1e-3);
  if (slope < -.03 && ds < D) {
    vec2 hit = q + oq * ds;
    float k = ds / D;
    // feathered like the inside of a crack: streaks running down it, ripples across
    float fine = smoothstep(.02, .004, foot);
    wall = smoothstep(.02, .2, -slope) * pow(1. - k, .7) * mix(.6, (.2 + .8 * inoise(hit * 34.)) * (.78 + .22 * sin(k * 24. + inoise(hit * 9.) * 6.)), fine);
  }
  // some runs of it are faint, some bright
  float strength = .15 + .85 * smoothstep(.35, .65, inoise(q * .7 + 40.));
  return vec3(line, wall, smoothstep(.16, 0., e)) * strength;
}

/* The sky and the mountains under it, y the height over the horizon. soft
   blurs it, for its reflection in the ice. */
vec3 frSky(vec2 p, float y, float t, float soft) {
  float A = u_res.x / u_res.y;
  vec2 moon = vec2(A * .27, .245);
  vec3 col = mix(vec3(.1, .23, .32), vec3(.012, .03, .07), smoothstep(0., .4, y));
  col += vec3(.09, .05, .13) * exp(-pow((y - .12) / .09, 2.));
  col += vec3(.2, .34, .38) * exp(-y * 13.) * (.35 + .65 * exp(-pow((p.x - moon.x) * 1.1, 2.)));
  col += vec3(.8, .9, 1.) * (stars(p, 24., .14, t) + .6 * stars(p + 7., 46., .12, t)) * smoothstep(.06, .3, y) * (1. - soft * 8.);
  // thin high cloud
  col += vec3(.1, .16, .2) * smoothstep(.5, .85, ifbm(vec2(p.x * 1.4 + t * .006, y * 9.))) * smoothstep(.02, .2, y) * .5;
  // the moon, and the ring the ice in the air draws round it
  vec2 dm = vec2(p.x - moon.x, y - moon.y);
  float dn = length(dm);
  col += vec3(.92, .96, 1.) * smoothstep(.022 + soft + PX, .022 - soft - PX, dn) * (.78 + .22 * smoothstep(.35, .6, inoise(dm * 90. + 5.)));
  col += vec3(.3, .46, .56) * (exp(-dn * 10.) * .7 + exp(-pow((dn - .15) / (.01 + soft), 2.)) * .13 + exp(-dn * 2.5) * .12);
  // far mountains, pale with the air between; nearer ones, moonlit snow on the faces turned to it
  float h1 = .025 + .12 * frRidge(p.x * 1.9, 1.);
  col = mix(col, mix(vec3(.05, .1, .15), vec3(.085, .16, .22), smoothstep(0., h1, y)), smoothstep(PX + soft, -PX - soft, y - h1));
  float dip = .3 + .7 * smoothstep(.1, .9, abs(p.x - moon.x * .45));
  float h2 = (.012 + .2 * frRidge(p.x * 2.1, 2.)) * dip;
  // its faces: spurs running down from the ridge, the side toward the moon lit
  vec2 mq = vec2(p.x * 11., (y - h2) * 12. + p.x * 2.);
  float m = ifbm(mq);
  float lit = smoothstep(-.012, .012, (m - ifbm(mq + vec2(.07 * sign(moon.x - p.x), .03))));
  float cover = smoothstep(.15, .6, y / max(h2, 1e-3) + .5 * m - .25);
  vec3 rock = mix(vec3(.012, .026, .04), mix(vec3(.05, .095, .13), vec3(.15, .24, .3), lit), cover);
  col = mix(col, rock, smoothstep(PX + soft, -PX - soft, y - h2));
  return col;
}

/* Snow in the air: one layer of flakes. */
float frFlakes(vec2 p, float t, float scale, float seed) {
  vec2 q = p * scale + vec2(t * .22 + seed * 5., t * (.45 + .15 * seed));
  q.x += .3 * sin(q.y * .8 + seed);
  vec2 id = floor(q), f = fract(q) - .5;
  float h = hash(id + seed * 17.);
  if (h > .3) return 0.;
  vec2 d = f - (vec2(hash(id + 1.3), hash(id + 2.7)) - .5) * .6;
  d.x += .07 * sin(t * (1. + h * 9.) + h * 40.);
  float r = .03 + .05 * hash(id + 4.) + PX * scale;
  return smoothstep(r, r * .3, length(d)) * (.35 + .65 * hash(id + 6.));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float A = u_res.x / u_res.y;
  vec2 ptr = pointerP();
  // scrolling tips the eye down: the sky leaves and the ice fills the page
  float hz = .17 + min(u_scroll, 1.2) * .55;
  float y = p.y - hz;
  vec3 col;
  if (y >= 0.) {
    col = frSky(p, y, t, 0.);
  } else {
    float dy = -y;
    float z = FR_H / max(dy, 1e-3);
    vec3 v = normalize(vec3(p.x, -dy, 1.));
    // the eye drifts forward over the lake
    vec2 wp = vec2(p.x * z + ptr.x * .12, z + t * .018);
    float foot = z * PX;
    // which way, and how far, a ray runs on under the ice for each unit it sinks
    float si = length(v.xz) / FR_N;
    vec2 o = normalize(v.xz) * si / sqrt(1. - si * si);
    float near = smoothstep(11., 2.2, z);
    // milky ice down in the dark
    float cloud = ifbm(wp * 1.3 + o * .12);
    vec3 ice = mix(vec3(.003, .022, .038), vec3(.01, .075, .1), cloud * cloud * 1.6);
    // the cracks: long ones crossing the lake, shorter ones between them
    vec3 c1 = frCrack(wp, o, 1.5, 1., foot, .28);
    vec3 c2 = frCrack(wp, o, 3.4, 2.3, foot, .12) * .5;
    float line = max(c1.x, c2.x);
    float wall = max(c1.y, c2.y);
    ice += vec3(.012, .1, .14) * c1.z * near;
    ice += vec3(.15, .58, .74) * wall * near * 1.15;
    ice += vec3(.75, .93, 1.) * line * .85 * near;
    // air caught as it froze: beads stacked one under another
    for (int k = 0; k < 3; k++) {
      vec2 bq = wp * 13. + o * 13. * (.02 + .035 * float(k));
      vec2 id = floor(bq);
      if (hash(id) < .05) {
        vec2 d = fract(bq) - .5 - (vec2(hash(id + 1.), hash(id + 2.)) - .5) * .5;
        float r = (.13 - .03 * float(k)) * (.5 + hash(id + 3.));
        ice += vec3(.5, .75, .85) * smoothstep(r, r * .5, length(d)) * (.3 - .08 * float(k)) * near;
      }
    }
    // the pointer is a lamp held under the ice
    float pz = FR_H / max(hz - ptr.y, .03);
    vec2 away = wp - vec2(ptr.x * pz + ptr.x * .12, pz + t * .018);
    float lamp = exp(-dot(away, away) / .12) * smoothstep(.02, .12, hz - ptr.y);
    ice = ice * (1. + 1.4 * lamp) + vec3(.01, .06, .085) * lamp;
    // moonlight in the ice under the moon
    float path = exp(-pow((p.x - A * .27) / (.1 + dy * .7), 2.));
    ice *= .75 + 1.1 * path;
    // drifts of snow lying on it, more of them further out
    float sn = ifbm(vec2(wp.x * .8 + wp.y * .12, wp.y * .2) + 3.);
    float snow = smoothstep(.5, .66, sn + smoothstep(2., 16., z) * .22 - .03);
    vec3 snowCol = vec3(.16, .25, .32) * (.7 + .5 * inoise(wp * 9.)) * (.7 + .8 * path);
    snowCol += vec3(.8, .95, 1.) * step(.985, hash(floor(wp * 90.))) * (.5 + .5 * sin(t * 3. + hash(floor(wp * 90.) + 1.) * 40.)) * near * .5;
    col = mix(ice, snowCol, snow);
    // the sky in the ice, a mirror out toward the horizon
    float fres = .04 + .96 * pow(1. - (-v.y), 5.);
    vec3 refl = frSky(vec2(p.x, 0.), dy * .95, t, .004 + dy * .03);
    col = mix(col, refl, fres * (1. - snow * .85));
    // snow blowing over it in thin snakes
    float wisp = ifbm(vec2(wp.x * .6 - t * .3, wp.y * 1.4 + .3 * sin(wp.x * .7)));
    col += vec3(.4, .55, .64) * pow(smoothstep(.5, .9, wisp), 2.) * .22 * smoothstep(16., 3., z) * smoothstep(.3, 1.2, z);
    // the far shore lost in the cold air
    col = mix(col, vec3(.07, .15, .2), smoothstep(8., 60., z) * .7);
  }
  // snow in the air
  float fl = frFlakes(p, t, 6., 1.) + frFlakes(p + 2., t, 11., 2.) * .7 + frFlakes(p - 4., t, 19., 3.) * .5;
  col += vec3(.7, .85, .95) * fl * .5;
  col *= 1. - .3 * dot(p, p);
  return col;
}
`),

  // Note highway: an osu!mania playfield in perspective, notes streaming down
  // the lanes and lighting the keys as they land; it leans after the pointer.
  // With the player's replay skin it plays their keymode with their notes.
  highway: shader(`
// A player's replay skin, when they have one (use-highway-notes.ts): the lane
// count, each lane's tap note side by side in u_notes with its height over
// width, and each lane's note colour. Without one: 4 lanes, our own notes.
uniform float u_lanes;
uniform float u_noteArt;
uniform float u_noteColors;
uniform float u_noteAspect[10];
uniform vec3 u_noteColor[10];
uniform sampler2D u_notes;
// The playfield's colour: blue, or the colour of the player's notes.
uniform vec3 u_accent;
// A real chart (use-highway-chart.ts), when the owner switched it on: notes
// as (start, end) ms texels, lane after lane; per lane and bucket the first
// note still sounding; the loop's length; the bucket's ms and count; and
// where each lane's notes end.
uniform float u_chart;
uniform sampler2D u_chartNotes;
uniform sampler2D u_chartIndex;
uniform float u_chartPeriod;
uniform vec2 u_chartBucket;
uniform float u_chartLaneEnd[10];
// A visitor playing the chart (use-highway-play.ts): per lane, the key held,
// seconds since it went down and since it hit a note, and the start of the
// last note it hit, which is gone from the lane.
uniform float u_play;
uniform float u_keyDown[10];
uniform float u_pressAge[10];
uniform float u_hitAge[10];
uniform float u_hitUntil[10];

float noteAt(float lane, float n, float lanes) {
  return step(clamp(1. - 2. / lanes, .5, .8), hash(vec2(lane * 7.1 + 1., n)));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec3 col = vec3(.008, .01, .03);
  // stage lights sweeping behind, where the window is
  float beam = pow(max(0., cos((p.x - .5 * sin(t * .3)) * 2.)), 30.) * smoothstep(-.5, .5, p.y);
  vec3 A = u_accent;
  col += A * .3 * beam * .25;
  // The playfield belongs to the hero: it sits in the hero's empty right
  // side, keys along its foot, and scrolls away with it.
  p.y -= u_scroll;
  float N = u_lanes > 0. ? u_lanes : 4.;
  float aspect = u_res.x / u_res.y;
  float vpY = .72, judge = .18, W = .16 * sqrt(N / 4.);
  float cx = aspect * .3;
  float vpX = aspect * .2 + (u_pointer.x - .5) * .2;
  float k = (vpY - p.y) / (vpY - judge);
  float u = (p.x - mix(vpX, cx, k)) / (W * k);
  float s = 1. / k - 1.;
  float fog = exp(-max(s, 0.) * .3);
  // the keys: a short strip under the judgement line, where the playfield ends
  float keys = judge - .045;
  if (abs(u) < 1. && p.y > keys) {
    float lane = min(floor((u + 1.) * .5 * N), N - 1.);
    float lx = (u + 1.) * .5 * N - lane - .5;
    int li = int(lane);
    col = mix(col, A * .06 + .01, .85) + A * .09 * fog;
    // our own colours mirror like a mania skin's: white, blue, ... and a yellow middle
    float mirror = min(lane, N - 1. - lane);
    vec3 noteCol = (mod(N, 2.) > .5 && lane == floor(N * .5)) ? vec3(1., .85, .35)
      : mod(mirror, 2.) < .5 ? vec3(.88, .92, 1.) : vec3(.35, .68, 1.);
    if (u_noteColors > .5) noteCol = u_noteColor[li];
    float dt = .19, speed = 2.1;
    // a note's half-length along the track: a skin's art keeps its proportions, our bars are flat
    float half_ = u_noteArt > .5 ? clamp(u_noteAspect[li] * (W / N) / (vpY - judge), .012, .17) : .055;
    float hit = 0.;
    // where this pixel's note head sits (along the track, from the pixel) and
    // whether a hold's body passes through it
    float headAt = 9., held = 0.;
    if (u_chart > .5) {
      // A real chart, looping: the lane's notes come from the index
      // (first note still sounding per bucket) and the notes texture.
      float now = mod(t * 1000., u_chartPeriod);
      float laneStart = li == 0 ? 0. : u_chartLaneEnd[li - 1];
      float laneEnd = u_chartLaneEnd[li];
      float age = 9.;
      int b0 = int(clamp(floor(now / u_chartBucket.x), 0., u_chartBucket.y - 1.));
      float i0 = texelFetch(u_chartIndex, ivec2(b0, li), 0).r;
      float from0 = i0 >= 0. ? i0 - 1. : laneEnd - 1.;
      for (int j = 0; j < 4; j++) {
        float idx = from0 + float(j);
        if (idx < laneStart || idx >= laneEnd) continue;
        vec2 note = texelFetch(u_chartNotes, ivec2(int(mod(idx, 1024.)), int(idx / 1024.)), 0).rg;
        if (note.x <= now) age = min(age, now < note.y ? 0. : (now - note.y) / 1000.);
      }
      hit = exp(-age * 7.);
      // played: the keys light when the visitor presses them, not when a note lands
      if (u_play > .5) hit = max(u_keyDown[li] * .75, exp(-u_pressAge[li] * 9.));
      if (s >= 0.) {
        float halfMs = half_ / speed * 1000.;
        float tp = now + s / speed * 1000.;
        if (tp >= u_chartPeriod) tp -= u_chartPeriod;
        int b1 = int(clamp(floor(max(tp - halfMs, 0.) / u_chartBucket.x), 0., u_chartBucket.y - 1.));
        float i1 = texelFetch(u_chartIndex, ivec2(b1, li), 0).r;
        if (i1 >= 0.) {
          for (int j = 0; j < 4; j++) {
            float idx = i1 + float(j);
            if (idx >= laneEnd) break;
            vec2 note = texelFetch(u_chartNotes, ivec2(int(mod(idx, 1024.)), int(idx / 1024.)), 0).rg;
            if (note.x - tp > halfMs) break;
            float off = (tp - note.x) / 1000. * speed;
            // a note the visitor already hit (a little early, so it is still above the line) is gone
            bool gone = u_play > .5 && note.x <= u_hitUntil[li] && note.x > now - 400.;
            if (!gone && abs(off) < abs(headAt)) headAt = off;
            if (note.y > note.x + 1. && tp >= note.x && tp <= note.y) held = 1.;
          }
        }
      }
    } else {
      // made-up notes: every lane, every dt, a coin toss
      float age = 9.;
      float n0 = floor(t / dt);
      for (int i = 0; i < 4; i++) {
        float n = n0 - float(i);
        if (noteAt(lane, n, N) > .5) { age = t - n * dt; break; }
      }
      hit = exp(-age * 7.);
      float n = floor((max(s, 0.) / speed + t) / dt + .5);
      float ns = (n * dt - t) * speed;
      if (ns >= -.01 && noteAt(lane, n, N) > .5) headAt = s - ns;
    }
    // the last note this lane hit lights the key and the lane above it
    col += noteCol * hit * exp(-max(s, 0.) * 2.2) * .35;
    // a hit bursts on the judgement line
    if (u_play > .5) col += mix(noteCol, vec3(1.), .55) * exp(-u_hitAge[li] * 11.) * exp(-abs(s) * 7.) * step(abs(lx), .47) * .9;
    // a hold's body, then the head over it
    col = mix(col, mix(noteCol, A, .3) * .55 * (.6 + .4 * fog), held * step(abs(lx), .36) * fog);
    float inside = step(abs(headAt), half_);
    if (u_noteArt > .5) {
      vec2 cell = vec2((lane + clamp(lx + .5, 0., 1.)) / N, .5 - headAt / (2. * half_));
      vec4 art = texture(u_notes, cell);
      col = mix(col, art.rgb * (.65 + .35 * fog), art.a * inside * fog);
    } else {
      col = mix(col, noteCol * (.6 + .4 * fog), inside * step(abs(lx), .4) * fog);
    }
    // lane lines, the judgement line and the keys
    float lw = PX / (2. * W * k / N);
    col += A * .8 * smoothstep(lw * 1.5, 0., .5 - abs(lx)) * .25 * fog;
    col += mix(A, vec3(1.), .6) * smoothstep(PX * 2., 0., abs(p.y - judge)) * .6;
    if (p.y < judge) {
      col = mix(col, A * .08 + .02 + noteCol * hit * .45, .8);
    }
  }
  float edge = abs(abs(u) - 1.) * W * k;
  float stage = step(keys, p.y);
  col += A * exp(-edge / max(PX * 2., .002)) * .6 * fog * stage;
  col += A * .6 * exp(-edge * 25.) * .15 * fog * stage;
  col += A * exp(-abs(p.y - keys) / max(PX * 2., .002)) * step(abs(u), 1.) * .4;
  return col;
}`),

  // Thunderstorm: a heavy storm deck over a dark ridge at night. The clouds
  // billow (warped noise eroding a ragged underside) and a strike lights them
  // from inside, brightest around it, so their structure shows only in the
  // flash; between strikes, sheet lightning glows somewhere in the deck. The
  // bolt drops out of the cloud base to the ridge in kinked segments with a
  // few dying branches, pulsing two or three times like a real return stroke.
  // Rain hangs in curtains far off and streaks past up close. The clouds rise
  // as the page scrolls.
  storm: shader(`
/* Piecewise-linear noise in -1..1: straight runs with sharp kinks, a bolt's shape. */
float jag(float y, float s) {
  float i = floor(y);
  int si = int(s);
  return mix(ihash(ivec2(int(i), si)), ihash(ivec2(int(i) + 1, si)), fract(y)) * 2. - 1.;
}

float boltX(float y, float s) {
  return .085 * jag(y * 7., s) + .03 * jag(y * 23., s + 1.) + .008 * jag(y * 61., s + 2.);
}

/* Four octaves of the integer noise, enough for cloud at this size. */
float cloudFbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 4; i++) {
    v += a * inoise(p);
    p = p * 2.07 + 5.3;
    a *= .5;
  }
  return v;
}

/* A strike's brightness \`age\` seconds after it began: two or three return strokes, each fading fast. */
float strokes(float age, float s) {
  if (age < 0. || age > 1.2) return 0.;
  float f = exp(-age * 30.);
  float t2 = .07 + .06 * ihash(ivec2(int(s), 41));
  f += step(t2, age) * .8 * exp(-(age - t2) * 26.);
  float t3 = t2 + .12 + .1 * ihash(ivec2(int(s), 42));
  f += step(.4, ihash(ivec2(int(s), 43))) * step(t3, age) * .6 * exp(-(age - t3) * 14.);
  return f;
}

/* Distance to the bolt: a trunk from the cloud base to the ridge, and three branches that thin to nothing. */
float boltDist(vec2 p, float bx, float top, float ground, float lean, float s, out float fade) {
  fade = 1.;
  float y = clamp(p.y, ground, top);
  float x = bx + lean * (top - y) + boltX(y, s);
  float slope = (boltX(y + .002, s) - boltX(y - .002, s)) / .004 - lean;
  float d = length(vec2((p.x - x) / sqrt(1. + slope * slope), p.y - y));
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float h1 = ihash(ivec2(int(s), 50 + k)), h2 = ihash(ivec2(int(s), 60 + k)), h3 = ihash(ivec2(int(s), 70 + k));
    float yk = top - (.12 + .5 * h1) * (top - ground);
    float len = .06 + .12 * h2;
    float dir = h3 < .5 ? -1. : 1.;
    float spread = dir * (.7 + .9 * fract(h3 * 7.));
    float by = clamp(p.y, yk - len, yk);
    float xk = bx + lean * (top - yk) + boltX(yk, s);
    float bs = s + 10. + fk;
    float bxp = xk + spread * (yk - by) + .8 * (boltX(by * 1.7, bs) - boltX(yk * 1.7, bs));
    float bslope = -spread + .8 * 1.7 * (boltX(by * 1.7 + .003, bs) - boltX(by * 1.7 - .003, bs)) / .006;
    float bd = length(vec2((p.x - bxp) / sqrt(1. + bslope * bslope), p.y - by));
    float along = (yk - by) / len;
    bd += along * .004;
    if (bd < d) { d = bd; fade = 1. - along * .8; }
  }
  return d;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float sc = u_scroll;
  float aspect = u_res.x / u_res.y;
  vec2 cp = p - vec2(0., sc * .32);
  vec2 gp = p - vec2(0., sc * .55);

  // a strike every six to nine seconds, somewhere across the width; one is
  // mid-flash at the swatches' still moment (6.5 s)
  float period = 7.3;
  float ts = t + .83;
  float si = floor(ts / period);
  float age = ts - si * period - 1.5 * ihash(ivec2(int(si), 1));
  float strike = strokes(age, si);
  float bx = (ihash(ivec2(int(si), 2)) - .5) * aspect * .8;
  float lean = (ihash(ivec2(int(si), 3)) - .5) * .25;
  // sheet lightning in between, inside the deck, no bolt
  float sp = 2.9;
  float ss = floor(t / sp) + 100.;
  float sheetOn = step(.45, ihash(ivec2(int(ss), 4)));
  float sheet = strokes(t - (ss - 100.) * sp - 1.4 * ihash(ivec2(int(ss), 5)), ss) * sheetOn * .55;
  vec2 sheetPos = vec2((ihash(ivec2(int(ss), 6)) - .5) * aspect, .1 + .25 * ihash(ivec2(int(ss), 7)));

  // the ridge, and the deck's ragged base above it
  float ridge = -.43 + .11 * inoise(vec2(gp.x * 1.3, 3.)) + .045 * inoise(vec2(gp.x * 4.1, 8.)) + .016 * inoise(vec2(gp.x * 13., 2.)) + .006 * inoise(vec2(gp.x * 41., 6.)) + .002 * inoise(vec2(gp.x * 130., 9.));
  float base = -.08 + .07 * inoise(vec2(cp.x * 1.1 + 3., 1.)) - .04 * inoise(vec2(cp.x * 2.9, 4.));

  // the sky between: near black, a low glow at the horizon
  vec3 col = mix(vec3(.085, .09, .13), vec3(.016, .018, .028), smoothstep(ridge - .02, base + .1, gp.y));

  // the clouds: warped billows, a ragged underside, relief from the noise's slope
  vec2 q = vec2(cp.x * 1.25 + t * .01, cp.y * 1.9);
  vec2 w = vec2(cloudFbm(q * 1.3 + vec2(t * .012, 0.)), cloudFbm(q * 1.3 + vec2(5.2, 1.3 - t * .01)));
  vec2 cq = q * 2.2 + w * 1.05;
  float n = cloudFbm(cq);
  // the light: the strike while it lasts, else the sheet, else the faint sky above
  vec2 fpos = vec2(bx, base + .06);
  vec2 lightPos = strike > sheet ? fpos : sheetPos;
  vec2 toLight = normalize(lightPos - cp + vec2(0., .001));
  float nL = cloudFbm(cq + toLight * vec2(1.25, 1.9) * .05);
  float nUp = cloudFbm(cq + vec2(0., .1));
  float m = smoothstep(-.05, .22, cp.y - base + (n - .5) * .4);
  float lit = strike * (exp(-length((cp - fpos) * vec2(.9, 1.4)) * 2.6) * 1.3 + .14);
  lit += sheet * exp(-length((cp - sheetPos) * vec2(.7, 1.1)) * 3.);
  // puffs facing the light catch it, the rest stays in shade
  float facing = clamp(.35 + (n - nL) * 9., 0., 1.);
  float top = clamp(.4 + (n - nUp) * 5., 0., 1.);
  vec3 cloud = vec3(.05, .055, .08) * (.35 + 1.1 * top) * (.45 + 1.1 * n);
  cloud += vec3(.035, .037, .055) * smoothstep(base + .3, base, cp.y) * (.5 + facing);
  cloud += vec3(.45, .5, .78) * lit * (.12 + 1.2 * facing * n) * (1.3 - .6 * m);
  col = mix(col, cloud, m);
  // the underside glows where light leaks out of it
  col += vec3(.3, .33, .55) * lit * smoothstep(.0, .15, m) * smoothstep(.75, .15, m) * .3;

  // rain curtains hanging from the base, far off
  float shaft = smoothstep(.42, .75, inoise(vec2(cp.x * 1.4 + t * .02, 7.)));
  float rx = p.x + p.y * .2;
  float streak = .45 + .55 * inoise(vec2(rx * 60., p.y * 1.2 + t * 4.)) * inoise(vec2(rx * 17. + 7., p.y * .7 + t * 2.));
  float curtain = shaft * streak * smoothstep(base + .04, base - .12, cp.y) * smoothstep(ridge - .01, ridge + .12, gp.y);
  col += vec3(.04, .045, .068) * curtain * (.6 + 3.5 * (strike + sheet * .5));

  // the bolt: a white core, a violet-blue bloom, hidden inside the cloud
  float fade;
  float d = boltDist(cp, bx, base + .03, ridge + sc * .23, lean, si * 7. + 3., fade);
  float bolt = clamp(strike * 1.4, 0., 1.) * step(age, .5);
  float core = smoothstep(max(PX * 1.1, .0012) * (.6 + .4 * fade), 0., d) * (.5 + .5 * fade);
  vec3 boltCol = vec3(1.) * core + vec3(.55, .6, 1.) * (exp(-d / .008) * .55 + exp(-d / .05) * .16) * fade;
  col += boltCol * bolt * (1. - .9 * smoothstep(.15, .6, m));

  // the ridge: a black silhouette with a rim where the flash catches it
  float land = smoothstep(ridge + PX, ridge - PX, gp.y);
  vec3 ground = vec3(.008, .009, .014) + vec3(.03, .033, .05) * strike * smoothstep(-.6, ridge, gp.y);
  ground += vec3(.35, .38, .6) * exp(-max(ridge - gp.y, 0.) / .004) * strike * .4 * (.15 + exp(-abs(gp.x - bx) * 2.5));
  col = mix(col, ground, land);

  // rain: long thin streaks falling at a slant, four depths. Each column has
  // its own speed and spacing so no rows line up; a streak is brightest at
  // its head and fades up its tail; the near ones are sparse, longer, softer
  // and quicker, the far ones fine and dense. They catch the flash.
  vec2 rp = vec2(p.x + p.y * .2, p.y);
  // a thumbnail's streaks are a few of its pixels wide, so they go lighter there
  float rainLit = (1. + (strike + sheet * .4) * 3.) * clamp(u_res.y / 700., .4, 1.);
  for (int l = 0; l < 4; l++) {
    float fl = float(l) / 3.;
    float s = mix(7., 55., fl * fl);
    float cx = rp.x * s;
    int ic = int(floor(cx)) + l * 4099;
    float speed = mix(2.8, 1.3, fl) * (.85 + .3 * ihash(ivec2(ic, 12)));
    float seg = mix(1.1, .45, fl) * (.8 + .4 * ihash(ivec2(ic, 13)));
    float v = (p.y + t * speed - sc * mix(.5, .2, fl)) / seg + 10. * ihash(ivec2(ic, 14));
    int vi = int(floor(v));
    float fv = fract(v);
    if (ihash(ivec2(ic, vi * 7 + l)) > mix(.5, .75, fl)) continue;
    float ox = .25 + .5 * ihash(ivec2(ic, vi * 7 + 3));
    float len = mix(.32, .14, fl) / seg * (.6 + .7 * ihash(ivec2(ic, vi * 7 + 5)));
    float tail = clamp(1. - fv / len, 0., 1.);
    float head = smoothstep(0., .02 / seg, fv);
    float width = PX * mix(1.7, .75, fl);
    float across = smoothstep(width, 0., abs(fract(cx) - ox) / s);
    col += vec3(.36, .4, .55) * across * tail * sqrt(tail) * head * mix(.38, .24, fl) * rainLit;
  }

  col *= 1. - .3 * dot(p * vec2(.55, .9), p * vec2(.55, .9));
  col += (ihash(ivec2(gl_FragCoord.xy) + ivec2(int(t * 24.) * 7, 0)) - .5) * .008;
  return col;
}`),

  // Noir: rain on a window at night. Drops slide down the glass in fits and
  // starts, wiping clear trails through the fogged pane and showing the street
  // sharp through themselves; behind it the city's lights blur at three depths.
  // The glass leans a little after the pointer, and the street sinks as the
  // page scrolls. Black and white, with film grain.
  noir: shader(`
vec4 rainLayer(vec2 UV, float t) {
  vec2 aspect = vec2(2., 1.);
  vec2 uv = UV * aspect;
  uv.y += t * .75;
  vec2 gv = fract(uv) - .5;
  vec2 id = floor(uv);
  float n = hash(id);
  t += n * 6.2831;
  float w = UV.y * 10.;
  float x = (n - .5) * .8;
  x += (.4 - abs(x)) * sin(3. * w) * pow(sin(w), 6.) * .45;
  float y = -sin(t + sin(t + sin(t) * .5)) * .45;
  y -= (gv.x - x) * (gv.x - x);
  vec2 dropPos = (gv - vec2(x, y)) / aspect;
  float drop = smoothstep(.05, .03, length(dropPos));
  vec2 trailPos = (gv - vec2(x, t * .25)) / aspect;
  trailPos.y = (fract(trailPos.y * 8.) - .5) / 8.;
  float trail = smoothstep(.03, .01, length(trailPos));
  float fogTrail = smoothstep(-.05, .05, dropPos.y);
  fogTrail *= smoothstep(.5, y, gv.y);
  trail *= fogTrail;
  fogTrail *= smoothstep(.05, .04, abs(dropPos.x));
  return vec4(drop * dropPos + trail * trailPos, fogTrail, max(drop, trail * .6));
}
float city(vec2 p, float t, float sharp) {
  // the street below: a glow rising from the bottom, and lights at three depths
  float v = .07 * smoothstep(.45, -.55, p.y);
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float s = 4. + fl * 4.;
    vec2 q = p * s + vec2(t * .012 * (fl + 1.), fl * 3.1);
    vec2 id = floor(q);
    vec2 c = fract(q) - .5;
    float h = hash(id + fl * 9.);
    if (h < .35) continue;
    vec2 o = c - (vec2(hash(id + 1.), hash(id + 2.)) - .5) * .55;
    float r = .1 + .16 * hash(id + 3.);
    float edge = mix(.25, .85, sharp);
    v += smoothstep(r, r * edge, length(o)) * (.1 + .35 * hash(id + 4.)) * (.85 + .15 * sin(t * .6 + h * 20.)) * smoothstep(.65, -.4, p.y + fl * .08);
  }
  return v;
}
vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 UV = p * 1.4 - pointerP() * .03 + vec2(0., u_scroll * .15);
  float tt = t * .5;
  vec4 a = rainLayer(UV, tt);
  vec4 b = rainLayer(UV * 1.35 + 7.54, tt);
  vec2 offs = a.xy + b.xy;
  float clear = clamp(a.z + b.z, 0., 1.);
  float drops = clamp(a.w + b.w, 0., 1.);
  // through a drop the street shows sharp and upside down-ish (the offset), and a bit brighter
  float v = .014 + city(p + offs * 3. + vec2(0., u_scroll * .25), t, max(clear, drops)) * (.6 + .4 * clear + .35 * drops);
  // fogged glass: a pale haze except where the drops wiped it
  v = mix(v, v * .75 + .022, (1. - max(clear, drops)) * .55);
  // a thin bright rim on each drop, where it catches the light
  v += drops * (1. - drops) * .12;
  v *= 1. - .5 * dot(p * vec2(.75, 1.), p * vec2(.75, 1.));
  v += (hash(gl_FragCoord.xy + floor(t * 24.) * .731) - .5) * .028;
  return vec3(v);
}`),

  // Golden hour: the sun going down behind ridge after ridge of hills, cloud
  // lit gold from below, birds going home, wind moving through long grass in
  // front; the horizon scrolls away with the hero.
  sunset: shader(`
/* Golden hour: the sun going down behind ridge after ridge of hills, each
   paler with the air between, cloud lit gold from below, and wind moving
   through a field of long grass in front. */

float ghHills(float x, float seed) {
  return inoise(vec2(x, seed)) * .6 + inoise(vec2(x * 2.3 + 5., seed + 3.)) * .28 + inoise(vec2(x * 5.1 + 9., seed + 7.)) * .12;
}

/* A row of long grass standing on the line y = ground: x is how much of this
   point its blades cover (all of it below the line), y how far up a blade it
   is. across is blades to a unit, tall their height; each leans its own way
   and further when a gust (0..1) is on it. */
vec2 ghGrass(vec2 p, float ground, float across, float tall, float gust, float t, float seed) {
  float up = (p.y - ground) / tall;
  if (up < 0.) return vec2(1., 0.);
  if (up > 1.2) return vec2(0.);
  float cx = p.x * across, first = floor(cx), aa = PX * across * 1.2;
  vec2 res = vec2(0.);
  for (int i = -2; i <= 2; i++) {
    float id = first + float(i);
    float v = up / (.5 + .7 * hash(vec2(id, seed)));
    if (v > 1.) continue;
    float lean = (hash(vec2(id, seed + 1.)) - .5) * 1.3 + (.5 + .9 * gust) * (.6 + .4 * sin(t * 1.6 + id * .7 + seed));
    float mid = id + .5 + (hash(vec2(id, seed + 2.)) - .5) * .7 + lean * v * v;
    float cover = smoothstep(aa, -aa, abs(cx - mid) - (.03 + .26 * (1. - v)));
    if (cover > res.x) res = vec2(cover, v);
  }
  return res;
}

/* Dust and seed heads adrift in the low light: one layer. */
float ghMotes(vec2 p, float t, float scale, float seed) {
  vec2 q = p * scale + vec2(t * .05 + seed * 5., -t * (.04 + .02 * seed));
  q.x += .3 * sin(q.y * .9 + seed * 3. + t * .1);
  vec2 id = floor(q), f = fract(q) - .5;
  float h = hash(id + seed * 17.);
  if (h > .2) return 0.;
  vec2 d = f - (vec2(hash(id + 1.3), hash(id + 2.7)) - .5) * .6;
  float r = .025 + .07 * pow(hash(id + 4.), 3.) + PX * scale;
  return smoothstep(r, r * .2, length(d)) * (.3 + .7 * hash(id + 6.)) * (.6 + .4 * sin(t * (.6 + 2. * hash(id + 8.)) + h * 60.));
}

/* A few birds going home across the sun's side of the sky. */
float ghBirds(vec2 p, float t, vec2 sp) {
  float m = 0.;
  vec2 flock = sp + vec2(.55 - mod(t * .011, 1.9), .12 + .02 * sin(t * .13));
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    vec2 d = p - flock - vec2(abs(fi - 2.) * .028 + .01 * hash(vec2(fi, 3.)), (fi - 2.) * .013 + .006 * sin(t * .4 + fi));
    float span = .009 + .003 * hash(vec2(fi, 5.));
    if (abs(d.x) > span * 1.3 || abs(d.y) > span * 1.3) continue;
    float beat = sin(t * (3.4 + hash(vec2(fi, 7.))) + fi * 2.);
    float wing = d.y - (.25 + .55 * beat) * abs(d.x) + span * .12 * beat;
    m = max(m, smoothstep(.0011 + PX, .0004, abs(wing)) * smoothstep(span, span * .8, abs(d.x)));
  }
  return m;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float A = u_res.x / u_res.y;
  vec2 ptr = pointerP();
  // the horizon sits along the foot of the hero and scrolls away with it
  float H = .15 + min(u_scroll, 1.5);
  float y = p.y - H;
  vec2 sp = vec2(A * .27, H + .06);
  vec2 ds = p - sp;
  float d = length(ds);
  vec3 col = mix(vec3(1., .56, .2), vec3(.86, .28, .34), smoothstep(-.02, .15, y));
  col = mix(col, vec3(.36, .12, .34), smoothstep(.1, .32, y));
  col = mix(col, vec3(.08, .045, .2), smoothstep(.28, .6, y));
  // the sun's warmth pooling round it, and shafts fanning out between the clouds
  col += vec3(1., .5, .18) * exp(-d * 3.2) * .5 + vec3(1., .75, .4) * exp(-d * 9.) * .5;
  float ang = atan(ds.y, ds.x);
  float shafts = inoise(vec2(ang * 7., t * .05)) * inoise(vec2(ang * 19. + 4., -t * .03));
  col += vec3(1., .6, .28) * shafts * exp(-d * 2.4) * smoothstep(.06, .22, d) * .45;
  // thin cloud high up, still pink
  float cirrus = smoothstep(.5, .8, ifbm(vec2(p.x * .9 + t * .008, y * 9. + p.x * .6))) * smoothstep(.12, .3, y);
  col = mix(col, mix(vec3(.75, .3, .4), vec3(1., .62, .45), exp(-d * 1.6)), cirrus * .45);
  // the sun, then a bank of cloud across it, its edges toward the sun lit gold
  col = mix(col, mix(vec3(1.3, 1.16, .8), vec3(1.25, .95, .5), smoothstep(0., .062, d)), smoothstep(.062 + PX * 1.5, .062 - PX * 1.5, d));
  vec2 cq = vec2(p.x * 1.25 + t * .012, y * 6.5);
  float cb = ifbm(cq);
  float bank = smoothstep(.46, .7, cb) * smoothstep(0., .06, y) * smoothstep(.34, .1, y);
  float edge = clamp((cb - ifbm(cq - normalize(ds) * vec2(1.25, 6.5) * .035)) * 7. + .35, 0., 1.);
  vec3 cloud = mix(vec3(.3, .1, .24), vec3(1., .7, .36), edge * (.35 + .65 * exp(-d * 1.8)));
  cloud += vec3(1., .85, .55) * pow(edge, 3.) * exp(-d * 3.) * .6;
  col = mix(col, cloud, bank * .85);
  col = mix(col, vec3(.06, .02, .05), ghBirds(p, t, sp) * .85);
  // ridge after ridge, the far ones pale with haze, mist lying at each one's foot
  float top = 0.;
  for (int i = 0; i < 4; i++) {
    float fi = float(i), near = fi / 3.;
    float x = p.x + ptr.x * .012 * (fi + 1.);
    top = H + .07 - fi * .033 + (.05 + .03 * near) * (ghHills(x * (1.2 + fi * .8) + fi * 31., fi) - .5) * 2.;
    float under = top - p.y;
    float sunward = exp(-abs(x - sp.x) * 2.2);
    vec3 hill = mix(vec3(.6, .25, .2), vec3(.05, .022, .045), pow(near, .6));
    hill += vec3(.5, .2, .04) * sunward * (1. - near) * .6;
    hill = mix(hill, vec3(.95, .5, .28), smoothstep(0., .08, under) * .3 * (1. - near));
    hill += vec3(1., .65, .3) * smoothstep(.006, 0., under) * sunward * .5;
    col = mix(col, hill, smoothstep(-PX, PX, under));
  }
  // the meadow in front: a few low rises one behind another, short grass along
  // each crest, and the sun's light lying on their shoulders where a gust has
  // laid the grass over
  float sheen = exp(-abs(p.x - sp.x) * 1.2);
  for (int k = 0; k < 4; k++) {
    float fk = float(k), near = fk / 3.;
    float ground = k == 0 ? top - .003 : H - .05 - fk * .105 + .075 * (ghHills(p.x * (1. + .25 * fk) + fk * 17. + ptr.x * .02 * fk, 10. + fk) - .5) * 2.;
    float tall = mix(.013, .03, near);
    if (p.y > ground + tall * 1.2) continue;
    float gust = smoothstep(.3, .7, ifbm(vec2(p.x * 1.3 - t * .2 + fk * 3.1, fk * 2.7 + t * .03)));
    vec2 blade = ghGrass(p, ground, mix(330., 190., near), tall, gust, t, fk * 5.);
    vec2 more = ghGrass(p + vec2(.37, 0.), ground, mix(250., 150., near), tall * .7, gust, t, fk * 5. + 2.5);
    if (more.x > blade.x) blade = more;
    float under = max(ground - p.y, 0.);
    float grain = .75 + .5 * (inoise(p * vec2(90., 130.) + fk * 9.) * .65 + inoise(p * vec2(190., 260.)) * .35);
    vec3 dark = vec3(.06, .027, .042) * (1. - .17 * near);
    vec3 lit = vec3(.62, .3, .09) * (.12 + .88 * sheen) * (.25 + .75 * gust) * (1. - .3 * near);
    vec3 body = dark + lit * grain * (exp(-under * 26.) * .7 + exp(-under * 7.) * .22);
    col = mix(col, mix(body, lit * 1.5 + dark, pow(blade.y, 1.5)), blade.x);
  }
  // dust and seeds adrift, lit where they cross the low sun
  float motes = ghMotes(p, t, 7., 1.) + ghMotes(p + 3., t, 13., 2.) * .7;
  col += vec3(1., .72, .4) * motes * (.12 + .5 * exp(-d * 2.)) * smoothstep(.5, .1, y);
  return col * .78;
}
`),

  // Judgement rain: every judgement drawing the site has, falling at random,
  // mostly the good ones. A player with a replay skin has their own judgements
  // in it too, two drops in five. u_seed is new on each visit.
  judgements: shader(`
uniform sampler2D u_sprite;
uniform sampler2D u_judgements;
uniform float u_ownJudgements;
uniform float u_seed;

float jrRand(vec2 id, float salt) {
  return ihash(ivec2(id) * ivec2(7, 13) + ivec2(int(salt) * 1013, int(salt) * 577 + int(u_seed * 65536.)));
}

/* Judgement k (0 MAX .. 5 MISS) in drawing n, local 0..1 with y up; n below 0 is the player's own. */
vec4 jrArt(float k, float n, vec2 local, float lod) {
  if (n < 0.) {
    // their cells are a little narrower than the site's (256 against 288)
    float x = (local.x - .5) * 1.125 + .5;
    return x < 0. || x > 1. ? vec4(0.) : textureLod(u_judgements, vec2((k + x) / 6., 1. - local.y), lod);
  }
  vec2 cell = vec2(mod(n, 8.), k * 2. + floor(n / 8.));
  return textureLod(u_sprite, (cell + vec2(local.x, 1. - local.y)) / vec2(8., 12.), lod);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 s = vec2(p.x + p.y * .1, p.y);
  float cloud = ifbm(vec2(p.x * 1.3 + t * .02, p.y * 2.4 + 5.));
  vec3 col = mix(vec3(.026, .018, .042), vec3(.088, .058, .14), smoothstep(-.5, .55, p.y));
  col += vec3(.13, .075, .19) * smoothstep(.35, .8, cloud) * smoothstep(-.2, .5, p.y);
  float fit = mix(.62, 1., smoothstep(.45, 1.3, u_res.x / u_res.y));
  // dimmer on the left of a wide screen, where the profile's name and numbers sit
  float calm = mix(1., mix(.42, 1., smoothstep(.3, .52, uv.x)), smoothstep(1., 1.4, u_res.x / u_res.y));
  for (int l = 0; l < 5; l++) {
    float d = float(l) / 4., L = float(l) * 9.;
    float size = mix(.115, .37, d * d * .45 + d * .55) * fit, tall = size * 112. / 288.;
    float w = size * 1.16, h = tall * 3.4;
    vec2 q = s;
    q.x += (u_pointer.x - .5) * -.03 * d + float(l) * .37;
    q.y -= u_scroll * mix(.08, .5, d);
    float c = floor(q.x / w), r = jrRand(vec2(c, 0.), L + 2.);
    q.y += t * mix(.075, .3, d) * (.8 + .45 * r) + r * 40.;
    vec2 id = vec2(c, floor(q.y / h));
    if (jrRand(id, L + 3.) > .54) continue;
    vec2 off = vec2(jrRand(id, L + 4.), jrRand(id, L + 5.));
    vec2 at = vec2((off.x - .5) * size * .1, tall * .72 + off.y * (h - tall * 2.1));
    vec2 e = vec2((fract(q.x / w) - .5) * w, fract(q.y / h) * h) - at;
    float g = jrRand(id, L + 6.);
    float k = g < .34 ? 0. : g < .64 ? 1. : g < .8 ? 2. : g < .9 ? 3. : g < .95 ? 4. : 5.;
    float many = k == 0. ? 13. : k == 1. ? 15. : k == 2. ? 13. : k == 3. ? 14. : k == 4. ? 12. : 12.;
    float n = floor(jrRand(id, L + 8.) * many);
    // a skin can leave a judgement blank (often MAX): the site's falls there instead
    if (jrRand(id, L + 1.) < u_ownJudgements * .4 && textureLod(u_judgements, vec2((k + .5) / 6., .5), 5.).a > .03) n = -1.;
    float light = mix(.3, mix(.36, 1., calm), d), lod = max(0., log2(288. * PX / size));
    float a = (jrRand(id, L + 7.) - .5) * .2 + sin(t * (.7 + off.x * .6) + off.y * 6.28) * .045;
    mat2 turn = rot(a);
    vec2 box = vec2(size, tall);
    // the nearest two depths smear a little as they fall
    if (l > 2) {
      vec4 blur = vec4(0.);
      for (int j = 1; j < 9; j++) {
        float up = float(j) * .1;
        vec2 b = turn * (e - vec2(0., up * tall * 1.1)) / box + .5;
        vec2 edge = smoothstep(vec2(0.), vec2(.08), b) * smoothstep(vec2(0.), vec2(.08), 1. - b);
        blur += jrArt(k, n, clamp(b, 0., 1.), 4.3) * edge.x * edge.y * (1. - up / .9);
      }
      blur *= .125 * light;
      col = col * (1. - blur.a * .4) + blur.rgb * .6;
    }
    vec2 b = turn * e / box + .5;
    if (b.x < 0. || b.y < 0. || b.x > 1. || b.y > 1.) continue;
    vec4 art = jrArt(k, n, b, lod);
    col = col * (1. - art.a) + mix(vec3(.075, .05, .12) * art.a, art.rgb, light);
  }
  return col;
}
`),

  // Koi pond, from straight above: light falls through leaves in pools and
  // the koi glow as they cross one; lily pads and lotus float on top, and a
  // ring spreads where a koi comes up. All drawn here, no sprite.
  koi: shader(`
/* Koi pond, from straight above: light falls through leaves in pools, and
   the koi glow as they cross one. */
const int KP_N = 7;
const float KP_TAU = 6.2831853;
const vec2 KP_SUN = vec2(-.53, .85);
/* Which variety koi i is: kohaku, ogon, tancho, showa, kohaku, asagi, ki utsuri.
   (Tables here are chains of ifs: a constant array read by a loop's index is
   rebuilt on every read by some drivers, and cost more than everything else.) */
int kpVariety(int i) {
  return i == 0 ? 0 : i == 1 ? 3 : i == 2 ? 2 : i == 3 ? 1 : i == 4 ? 0 : i == 5 ? 4 : 5;
}
/* Koi i's loop: where it is centred (in half widths of the pond, and
   heights), its radii (same units), which way it is turned (cos, sin), and
   its length, its pace, how often it changes pace and which way round it goes. */
void kpLoop(int i, out vec2 home, out vec2 rad, out vec2 turn, out vec4 gait) {
  if (i == 0) { home = vec2(-.5, .16); rad = vec2(.52, .3); turn = vec2(1., 0.); gait = vec4(.25, .27, .23, 1.); }
  else if (i == 1) { home = vec2(.12, .2); rad = vec2(.44, .37); turn = vec2(.454, .891); gait = vec4(.2, .22, .29, -1.); }
  else if (i == 2) { home = vec2(.5, -.1); rad = vec2(.66, .27); turn = vec2(-.589, .808); gait = vec4(.235, .3, .21, 1.); }
  else if (i == 3) { home = vec2(-.25, -.17); rad = vec2(.58, .34); turn = vec2(-.987, -.158); gait = vec4(.19, .24, .26, -1.); }
  else if (i == 4) { home = vec2(.3, .08); rad = vec2(.42, .39); turn = vec2(-.307, -.952); gait = vec4(.26, .2, .3, -1.); }
  else if (i == 5) { home = vec2(-.05, -.02); rad = vec2(.7, .25); turn = vec2(.709, -.706); gait = vec4(.215, .28, .24, 1.); }
  else { home = vec2(.62, .22); rad = vec2(.5, .32); turn = vec2(.95, .312); gait = vec4(.23, .25, .22, -1.); }
}

/* Koi i at time t: its head, its heading, how hard it is turning, where its
   tail beat is, and its length. */
void kpFrame(int i, float t, out vec2 c, out vec2 dir, out float kappa, out float beat, out float len) {
  float fi = float(i);
  float A = max(u_res.x / u_res.y, 1.15);
  vec2 home, rad, turn; vec4 gait;
  kpLoop(i, home, rad, turn, gait);
  len = gait.x * clamp(u_res.x / u_res.y / 1.3, .68, 1.);
  rad *= vec2(A * .5, 1.);
  // it glides, puts on a little speed, glides again
  float a = gait.w * (t * gait.y + .45 * sin(t * gait.z + fi * 3.)) + fi * 2.4;
  float s1 = sin(a), c1 = cos(a), s2 = sin(2. * a + fi * 1.7), c2 = cos(2. * a + fi * 1.7);
  // the same wobble a little out of step, for the other axis
  float s3 = -.416 * s2 + .909 * c2, c3 = -.416 * c2 - .909 * s2;
  vec2 e = rad * vec2(c1 + .07 * s2, s1 + .07 * s3);
  vec2 v = rad * vec2(-s1 + .14 * c2, c1 + .14 * c3);
  vec2 ac = rad * vec2(-c1 - .28 * s2, -s1 - .28 * s3);
  mat2 R = mat2(turn.x, turn.y, -turn.y, turn.x);
  c = home * vec2(A * .5, 1.) + R * e;
  v = R * v * gait.w;
  ac = R * ac;
  float speed = max(length(v), 1e-4);
  dir = v / speed;
  kappa = clamp((v.x * ac.y - v.y * ac.x) / (speed * speed * speed), -.75 / len, .75 / len);
  beat = a * gait.w * 11. + fi * 5.;
}

/* A point d from the head, in the koi's own frame: u from nose (0) to tail
   root (1), x sideways, both in body lengths, the spine straightened out. */
bool kpLocal(vec2 d, vec2 dir, float kappa, float beat, float len, out float u, out float x) {
  if (dot(d, d) > len * len * 2.7) return false;
  u = -dot(d, dir) / len;
  if (u < -.05 || u > 1.42) return false;
  float um = max(u, 0.);
  float spine = kappa * len * um * um * .5 + (.006 + .08 * um * um) * sin(beat - u * 4.6);
  x = dot(d, vec2(-dir.y, dir.x)) / len - spine;
  return true;
}

float kpWidth(float u) {
  float nose = 1. - min(u / .17, 1.);
  return .142 * sqrt(max(0., 1. - nose * nose)) * mix(.78, 1., smoothstep(.06, .38, u)) * mix(1., .2, pow(smoothstep(.38, 1., u), 1.7));
}

/* Koi i at (u, x): colour and cover. aa is the edge softness in body
   lengths, side how much its left flank faces the light. With shadow set,
   just its outline. */
vec4 kpKoi(int i, float u, float x, float beat, float aa, float side, bool shadow) {
  float fi = float(i), ax = abs(x);
  int variety = kpVariety(i);
  float W = kpWidth(clamp(u, 0., 1.));
  float body = smoothstep(aa, -aa, ax - W) * step(0., u) * step(u, 1.);
  vec3 finCol = variety == 3 ? vec3(1., .8, .42) : variety == 1 || variety == 5 ? vec3(.5, .46, .44) : variety == 4 ? vec3(.92, .62, .5) : vec3(.96, .94, .9);
  vec3 col = vec3(0.);
  float cover = 0.;
  // the tail: a forked fan, thin enough to see through, its rays spreading from the root
  float s = (u - .9) / .44;
  if (s > 0. && s < 1.1) {
    float spread = (.016 + .2 * pow(s, .82)) * (1. - .22 * smoothstep(.7, 1., s));
    float lobe = clamp(ax / spread, 0., 1.);
    float fin = smoothstep(aa, -aa, ax - spread) * smoothstep(aa * 2.3, -aa * 2.3, s - (.58 + .42 * pow(lobe, 1.25)));
    float rays = .8 + .2 * sin(x / (u - .84) * 44.);
    col = finCol * rays * (.95 - .3 * s);
    cover = fin * mix(.8, .32, s);
  }
  // the fins at its sides, fanning back and feathering as it swims
  for (int k = 0; k < 2; k++) {
    float u0 = k == 0 ? .27 : .58, L = k == 0 ? .25 : .11, hw = k == 0 ? .078 : .034;
    float th = (k == 0 ? .95 : .6) + .2 * sin(beat * .5 + float(k));
    vec2 d = vec2(u - u0, ax - kpWidth(u0) * .75);
    float f = dot(d, vec2(cos(th), sin(th))), g = dot(d, vec2(-sin(th), cos(th)));
    float fs = clamp(f / L, 0., 1.);
    float fin = smoothstep(aa, -aa, abs(g) - hw * sin(3.14159 * pow(fs, 1.35))) * step(0., f) * step(f, L);
    float rays = .82 + .18 * sin(g / (f + .04) * 26.);
    vec3 fc = finCol * rays * (1. - .25 * fs);
    float fa = fin * mix(.8, .4, fs);
    col = mix(col, fc, fa * (1. - cover * .5));
    cover = max(cover, fa);
  }
  if (shadow) return vec4(0., 0., 0., max(body, cover * .6));
  if (body > 0.) {
    float r = clamp(x / max(W, 1e-3), -1., 1.);
    float seed = fi * 7.31;
    vec2 pc = vec2(u * 4.4, x * 6.5) + seed;
    float n1 = inoise(pc) * .75 + inoise(pc * 2.3 + 9.) * .25;
    float n2 = inoise(pc * 1.3 + 31.);
    float e = .03 + aa * 4.;
    vec3 white = vec3(.97, .95, .9), red = vec3(.9, .2, .07), black = vec3(.05, .05, .06);
    vec3 b = white;
    if (variety == 0) {
      float m = smoothstep(.46 - e, .46 + e, n1 + .08 * sin(u * 9. + seed)) * smoothstep(.02, .09, u) * (1. - smoothstep(.84, .95, u));
      b = mix(white, red, m);
    } else if (variety == 1) {
      b = mix(black, red, smoothstep(.52 - e, .52 + e, n1));
      b = mix(b, white, smoothstep(.56 - e, .56 + e, n2) * (1. - smoothstep(.5 - e, .5 + e, n1)));
    } else if (variety == 2) {
      b = mix(white, red, smoothstep(.052 + e * .2, .052 - e * .2, length(vec2(u - .125, x * 1.15))));
    } else if (variety == 3) {
      b = mix(vec3(.96, .62, .14), vec3(1., .84, .42), smoothstep(.9, .1, abs(r)) * .7 + .3 * n2);
    } else if (variety == 4) {
      b = mix(vec3(.3, .42, .58), vec3(.93, .93, .9), smoothstep(.2, .1, u));
      b = mix(b, vec3(.93, .4, .2), smoothstep(.62, .9, abs(r)) * smoothstep(.12, .3, u));
    } else {
      b = mix(black, vec3(.98, .74, .16), smoothstep(.47 - e, .47 + e, n1));
    }
    // scales, row on row, faint except on the blue back that is known for them
    vec2 sq = vec2(u * 36., x * 36.);
    sq.y += .5 * mod(floor(sq.x), 2.);
    float scale = smoothstep(.62, .25, length(fract(sq) - vec2(.3, .5))) * smoothstep(.17, .3, u) * smoothstep(.006, .002, aa);
    b *= 1. - (variety == 4 ? .5 : .13) * (1. - scale) * smoothstep(1., .5, abs(r));
    // a round back: darker down the flanks, a wet sheen along the side that faces the light
    float nz = sqrt(1. - r * r);
    b *= .5 + .5 * nz + .22 * r * side;
    b += vec3(1., .98, .92) * exp(-pow((r - side * .42) / .2, 2.)) * .2 * smoothstep(.02, .2, u) * (1. - smoothstep(.6, .95, u));
    // the fin along its back, the gill covers, the eyes
    float dorsal = smoothstep(.009 + aa, .003, abs(x - .014 * sin(beat - u * 4.6 - .9))) * smoothstep(.34, .42, u) * (1. - smoothstep(.58, .7, u));
    b = mix(b, b * .7 + finCol * .1, dorsal * .6);
    b *= 1. - .3 * smoothstep(.007 + aa, 0., abs(u - .2 - .05 * r * r)) * smoothstep(.2, .5, abs(r));
    float eye = smoothstep(.013 + aa, .013 - aa, length(vec2(u - .105, ax - kpWidth(.105) * .76)));
    b = mix(b, vec3(.02), eye);
    col = mix(col, b, body);
    cover = max(cover, body);
  }
  return vec4(col, cover);
}

/* Light the surface gathers on what lies under it: bright wandering threads. */
float kpCaustic(vec2 x, float tm) {
  vec2 q = x * KP_TAU - 250.;
  vec2 i = q;
  float c = 1.;
  for (int n = 0; n < 4; n++) {
    float tt = tm * (1. - (3.5 / float(n + 1)));
    i = q + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1. / length(vec2(q.x / (sin(i.x + tt) / .005), q.y / (cos(i.y + tt) / .005)));
  }
  c = 1.17 - pow(c / 4., 1.4);
  return clamp(pow(abs(c), 8.), 0., 1.);
}

/* The surface's slope: slow swells that never quite line up, and the rings a
   koi leaves where it came up (ring: where, and how long ago). */
vec2 kpSlope(vec2 w, float t, vec3 ring[3]) {
  float b = inoise(w * 1.7 + t * .05) * 3.;
  vec2 g = vec2(.8, .3) * cos(dot(w, vec2(.8, .3)) * 11. + t * .7 + b) * .5;
  g += vec2(-.4, .9) * cos(dot(w, vec2(-.4, .9)) * 17. - t * .9 + b * 1.3) * .35;
  g += vec2(.6, -.7) * cos(dot(w, vec2(.6, -.7)) * 29. + t * 1.3 - b) * .22;
  for (int r = 0; r < 3; r++) {
    vec2 dl = w - ring[r].xy;
    float d = length(dl), age = ring[r].z;
    float x = d - (.015 + age * .075);
    float env = exp(-x * x * 420.) * exp(-age * .45) * smoothstep(0., .3, age);
    g += dl / max(d, 1e-4) * sin(x * 150.) * env * 1.5;
  }
  return g;
}

const int KP_PADS = 11;
/* Pad i: where (x in half widths of the page, y), how big, which way its notch points. */
vec4 kpPadAt(int i) {
  return i == 0 ? vec4(.60, .37, .1, .5) : i == 1 ? vec4(.79, .25, .07, 2.3) : i == 2 ? vec4(.93, .42, .085, 4.1) : i == 3 ? vec4(.71, .52, .06, 5.5)
    : i == 4 ? vec4(-.92, .45, .095, 1.2) : i == 5 ? vec4(-.74, .5, .06, 3.4) : i == 6 ? vec4(-.9, -.2, .08, 5.)
    : i == 7 ? vec4(.33, -.37, .1, 2.7) : i == 8 ? vec4(.51, -.46, .068, .9) : i == 9 ? vec4(.16, -.49, .056, 4.4) : vec4(-.38, -.62, .09, 3.);
}

/* A lily pad of radius R at q, its notch along +x: colour and cover. sun is
   the light's direction turned into the pad's frame. */
vec4 kpPad(vec2 q, float R, float fi, vec2 sun, float aa, bool shadow) {
  float r = length(q), th = atan(q.y, q.x);
  float edge = R * (1. + .028 * sin(th * 5. + fi * 3.) + .012 * sin(th * 13. + fi));
  float cover = smoothstep(aa, -aa, r - edge) * smoothstep(-aa, aa, r * (abs(th) - .13) + .012 * R);
  if (shadow || cover <= 0.) return vec4(0., 0., 0., cover);
  float k = r / R;
  vec3 col = mix(vec3(.06, .22, .11), vec3(.15, .36, .14), k * k);
  col = mix(col, vec3(.2, .3, .08), .5 * hash(vec2(fi, 3.)));
  col *= .85 + .3 * inoise(q / R * 3. + fi * 9.);
  // veins fanning from the stalk, a paler spot where it joins
  float vein = smoothstep(.04 + aa / R * 4., .0, abs(sin(th * 8. + fi)) * k) * smoothstep(1., .5, k);
  col += vec3(.12, .2, .08) * vein + vec3(.1, .15, .05) * smoothstep(.2, 0., k);
  // the rim turns up: lit where it faces the light, dark where it faces away
  float facing = dot(q / max(r, 1e-4), sun);
  col *= 1. + .22 * k * facing + smoothstep(.8, .97, k) * .8 * facing;
  col += vec3(.3, .42, .24) * smoothstep(.93, 1., k) * max(facing, 0.) * .6;
  // a bead or two of water sitting on it
  for (int j = 0; j < 2; j++) {
    vec2 bc = R * .55 * (vec2(hash(vec2(fi, 5. + float(j))), hash(vec2(fi, 8. + float(j)))) - .5) - vec2(.3 * R, 0.);
    float bd = length(q - bc) / (R * (.045 + .03 * hash(vec2(fi, 11. + float(j)))));
    col = mix(col, col * .55, smoothstep(1.2, .9, bd));
    col += vec3(.7, .85, .8) * smoothstep(.5, .1, length((q - bc) / (R * .06) - sun * .35)) * step(bd, 1.);
  }
  return vec4(col, cover);
}

/* A lotus of radius R at q: three rings of pointed petals round a gold heart. */
vec4 kpLotus(vec2 q, float R, float aa, float pale) {
  float r = length(q) / R, th = atan(q.y, q.x);
  if (r > 1.05) return vec4(0.);
  vec3 col = vec3(0.);
  float cover = 0.;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float pr = 1. - fk * .26;
    float c = abs(fract((th + fk * .41) / KP_TAU * 8.) - .5) * 2.;
    float inside = smoothstep(aa / R, -aa / R, r - pr * (1. - .5 * pow(c, 1.6)));
    vec3 pc = mix(vec3(1., .95, .93), mix(vec3(.98, .48, .64), vec3(1., .9, .86), pale), smoothstep(.25, 1., r / pr));
    // each petal cupped: dim at its edges and where the ring inside it shades it
    pc *= (.66 + .34 * smoothstep(1., .25, c)) * (.74 + fk * .13) * (fk < 2. ? .72 + .28 * smoothstep(pr * .62, pr * .95, r) : 1.);
    col = mix(col, pc, inside);
    cover = max(cover, inside);
  }
  col = mix(col, vec3(1., .8, .25) * (.8 + .2 * sin(th * 14.)), smoothstep(.2, .15, r));
  return vec4(col, cover);
}

/* The pads (and their blossoms) over w, and in shade how much of them lies over ws. */
vec4 kpPads(vec2 w, vec2 ws, float t, out float shade) {
  float A = u_res.x / u_res.y;
  float small = clamp(A / 1.6, .6, 1.);
  vec2 sun = normalize(KP_SUN);
  vec4 res = vec4(0.);
  shade = 0.;
  w.y = mod(w.y + .8, 1.6) - .8;
  ws.y = mod(ws.y + .8, 1.6) - .8;
  for (int i = 0; i < KP_PADS; i++) {
    vec4 pd = kpPadAt(i);
    float R = pd.z * small, reach = (R + .03) * (R + .03) * 1.3;
    vec2 c = vec2(pd.x * A * .5, pd.y);
    vec2 d = w - c, dsh = ws - c;
    bool on = dot(d, d) < reach, under = dot(dsh, dsh) < reach;
    if (!on && !under) continue;
    float fi = float(i);
    vec2 drift = .008 * vec2(sin(t * .23 + fi * 2.), cos(t * .19 + fi * 3.));
    mat2 turn = rot(-pd.w - .12 * sin(t * .11 + fi * 1.7));
    if (under) shade = max(shade, kpPad(turn * (dsh - drift), R, fi, sun, PX * 1.2 + .012, true).a);
    if (!on) continue;
    d -= drift;
    vec4 pad = kpPad(turn * d, R, fi, turn * sun, PX * 1.2, false);
    res.rgb = mix(res.rgb, pad.rgb, pad.a);
    res.a = max(res.a, pad.a);
    if (i == 0 || i == 7 || i == 4) {
      vec2 at = d - R * vec2(.25, -.3);
      vec4 lotus = kpLotus(rot(fi) * at, R * (i == 4 ? .4 : .52), PX * 1.2, i == 7 ? 1. : 0.);
      res.rgb = mix(res.rgb * (1. - .5 * smoothstep(R * .75, R * .4, length(at + sun * R * .08)) * (1. - lotus.a)), lotus.rgb, lotus.a);
      res.a = max(res.a, lotus.a);
    }
  }
  return res;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 sun = normalize(KP_SUN);
  vec2 ptr = pointerP();
  float sc = u_scroll;
  // the surface drifts by as the page scrolls; the koi stay in view
  vec2 w = p + vec2(0., sc * .3) + ptr * .016;
  vec2 fp = p + vec2(0., sc * .06) + ptr * .008;
  vec2 shift = w - fp;
  // now and then a koi comes up, and a ring spreads from where it broke the surface
  vec3 ring[3];
  int riser[3], nextRiser[3];
  for (int r = 0; r < 3; r++) {
    float fr = float(r);
    float cyc = t / 6. + fr * .37;
    float id = floor(cyc);
    int k = int(hash(vec2(id, fr + 2.)) * float(KP_N)) % KP_N;
    vec2 c, dir; float kap, beat, len;
    kpFrame(k, (id - fr * .37) * 6., c, dir, kap, beat, len);
    ring[r] = vec3(c + shift, fract(cyc) * 6.);
    riser[r] = k;
    nextRiser[r] = int(hash(vec2(id + 1., fr + 2.)) * float(KP_N)) % KP_N;
  }
  vec2 g = kpSlope(w, t, ring);
  // light through the leaves overhead, in pools that sway a little
  vec2 lw = w + .03 * vec2(sin(t * .31 + w.y * 3.), cos(t * .27 + w.x * 3.));
  float pool = ifbm(lw * 1.45 + vec2(t * .012, 4.));
  float dap = smoothstep(.4, .64, pool);
  // the floor, seen bent through the surface: silt, and smooth stones
  vec2 fw = p + vec2(0., sc * .2) - ptr * .01 - g * .014;
  float silt = ifbm(fw * 2.6 + 3.);
  vec3 col = mix(vec3(.008, .035, .04), vec3(.03, .1, .09), silt);
  float caustic = kpCaustic(fw * .9, t * .25 + 31.);
  // shadows of the pads lie on the floor, further from the pad the deeper it is
  float padShade;
  vec4 pads = kpPads(w, w + sun * .035 - g * .01, t, padShade);
  float light = (.3 + .7 * dap) * (1. - .6 * padShade);
  col *= .35 + 1.5 * light;
  col += vec3(.2, .62, .5) * caustic * (.06 + dap) * (1. - padShade) * .7;
  vec3 deep = vec3(.008, .05, .058);
  // the koi, deepest first, each with its shadow on the floor
  for (int i = 0; i < KP_N; i++) {
    vec2 c, dir; float kap, beat, len;
    kpFrame(i, t, c, dir, kap, beat, len);
    float depth = .62 - .075 * float(i);
    for (int r = 0; r < 3; r++) {
      if (riser[r] == i) depth *= 1. - .8 * smoothstep(1.6, .2, ring[r].z);
      if (nextRiser[r] == i) depth *= 1. - .8 * smoothstep(1.4, 0., 6. - ring[r].z);
    }
    float u, x;
    // shadow
    if (kpLocal(fp - g * .012 + sun * (.012 + .05 * (1. - depth)) - c, dir, kap, beat, len, u, x)) {
      float sh = kpKoi(i, u, x, beat, .02 + .03 * (1. - depth), 0., true).a;
      col *= 1. - sh * (.2 + .5 * dap) * (1. - padShade);
    }
    if (kpLocal(fp - g * (.004 + .012 * depth) - c, dir, kap, beat, len, u, x)) {
      vec4 k = kpKoi(i, u, x, beat, PX / len * 1.1 + depth * .012, dot(vec2(-dir.y, dir.x), sun), false);
      if (k.a > 0.) {
        vec3 fish = k.rgb * (.3 + .8 * light) * (1. + caustic * dap * .5);
        fish = mix(fish * vec3(.82, .97, .95), deep * (1. + 2. * light), depth * .75);
        col = mix(col, fish, k.a);
      }
    }
  }
  // the surface: each swell faintly bright on the side tilted to the light, sparks where one catches it
  float tilt = dot(g, sun);
  col += vec3(.1, .2, .2) * min(max(tilt, 0.), 1.2) * .1 * (.4 + dap);
  col *= 1. - .16 * min(max(-tilt, 0.), 1.2);
  col += vec3(.8, .95, .95) * smoothstep(.7, 1.1, tilt) * smoothstep(.45, .8, inoise(w * 40. + t * .5)) * .3 * (.25 + dap);
  // lily pads lie on it, unbent, some with a lotus open
  col = mix(col, pads.rgb * (.62 + .9 * dap), pads.a);
  // a few fallen petals drifting across
  float A = max(u_res.x / u_res.y, 1.15);
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    vec2 pc = vec2(mod(hash(vec2(fi, 21.)) * A * 1.3 + t * (.004 + .004 * hash(vec2(fi, 22.))), A * 1.3) - A * .65, mod(hash(vec2(fi, 23.)) * 1.6 + .01 * sin(t * .2 + fi), 1.6) - .8);
    vec2 d = rot(fi * 2.1 + t * .05 + g.x * .1) * (vec2(w.x, mod(w.y + .8, 1.6) - .8) - pc);
    float pe = smoothstep(PX * 1.5, -PX * 1.5, length(d * vec2(1., 1.55 + 22. * d.x)) - .012);
    col = mix(col, mix(vec3(.95, .62, .7), vec3(1., .9, .9), smoothstep(-.012, .012, d.x)) * (.45 + .65 * dap), pe * (1. - pads.a));
  }
  col *= 1. - .3 * dot(p, p);
  return col;
}
`),

  // Hanabi: fireworks over a river on a summer festival night: shells climb
  // from the far bank and open as balls of stars (chrysanthemums, peonies with
  // a second colour at the heart, gold willows that hang), their smoke and
  // colours lying on the water; lights along the bank, paper lanterns adrift,
  // and a string of lanterns across the top of the hero (lantern.png).
  hanabi: shader(`
/* Hanabi: fireworks over a river on a summer festival night. Shells climb
   from the far bank and open as balls of stars: chrysanthemums that turn
   colour as they spread, peonies with a second colour at the heart, gold
   willows that hang and glitter; their smoke stays lit by the next ones, and
   the river holds it all in broken streaks. Lights along the far bank, paper
   lanterns adrift on the water, and a string of them across the top of the
   page (the sprite, lantern.png). */
uniform sampler2D u_sprite;

const float HB_HZ = -.2;     // the far bank's waterline
const int HB_STARS = 60;

vec3 hbColour(float h) {
  return h < .17 ? vec3(1., .3, .35) : h < .34 ? vec3(1., .78, .3) : h < .5 ? vec3(.35, .85, 1.)
    : h < .67 ? vec3(1., .45, .85) : h < .84 ? vec3(.45, 1., .55) : vec3(.75, .6, 1.);
}

/* Where a star thrown from the middle of a burst has got to after a
   seconds: out along dir, slowing in the air, and falling. */
vec2 hbStar(vec2 dir, float a, float reach, float fall) {
  a = max(a, 0.);
  return dir * reach * (1. - exp(-a * 2.7)) - vec2(0., fall * a * a);
}

/* A soft glow that is gone entirely by 12 w from its source. (A star's light
   has to end somewhere: each point only visits the stars thrown its way, and
   a glow that never quite reached nothing showed where the others stopped.) */
float hbGlow(float d, float w) {
  float k = max(1. - d / (12. * w), 0.);
  return k * k * k;
}

/* A streak of light from a to b at x, brightest at b. It dims back from b over
   its own length, or over its glow's reach when it is shorter than that: a
   short streak that dimmed over its length cut its glow off at a flat line. */
float hbStreak(vec2 x, vec2 a, vec2 b, float w) {
  vec2 pa = x - a, ba = b - a;
  float len = sqrt(max(dot(ba, ba), 1e-7));
  float along = dot(pa, ba) / len;
  float d = length(pa - ba * clamp(along / len, 0., 1.));
  float h = clamp(1. - (len - along) / max(len, 12. * w), 0., 1.);
  return (exp(-d / w) + hbGlow(d, w) * .22) * (.15 + .85 * h * h);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  // the river scene sinks away slower than the page; the lantern string goes with it
  vec2 q = vec2(p.x, p.y - u_scroll * .5);
  float below = HB_HZ - q.y;

  // night sky, a little warm haze over the far bank
  vec3 col = mix(vec3(.035, .03, .09), vec3(.008, .008, .03), smoothstep(HB_HZ, .5, q.y));
  col += vec3(.1, .045, .06) * exp(-max(q.y - HB_HZ, 0.) * 9.);
  col += vec3(.8, .85, 1.) * stars(q, 40., .1, t) * .45 * smoothstep(HB_HZ + .05, .2, q.y);
  // the river, lying flat away from the eye: its ripples are fine lines out by
  // the far bank and broad swells up close. A light on it is a column under
  // the light, pushed side to side by the slope of each ripple (more the
  // nearer), and brightest on the faces that tilt toward the eye.
  float sway = 0., glint = 0.;
  if (below > 0.) {
    float z = .05 / (below + .01);
    vec2 wq = vec2(q.x * z, z) * 7.;
    float swell = noise(vec2(wq.x * 1.3, wq.y * 7. + t * .5)), chop = noise(vec2(wq.x * 3.6 + 5., wq.y * 21. - t * .8));
    // out by the bank they are finer than a pixel: let them even out there
    float calm = smoothstep(.004, .03, below);
    float slope = ((swell - .5) * 1.3 + (chop - .5) * .7) * calm;
    sway = slope * (.006 + below * .16);
    glint = mix(.5, smoothstep(.35, .75, chop * .7 + swell * .3), calm);
    col = mix(vec3(.03, .024, .07), vec3(.006, .006, .02), smoothstep(0., .3, below));
    col += vec3(.05, .025, .04) * exp(-below * 12.) * (.5 + slope) + vec3(.014, .012, .03) * glint * exp(-below * 4.);
  }

  // the shells: six going, each on its own clock
  for (int k = 0; k < 6; k++) {
    float fk = float(k);
    float period = 3.7 + .43 * fk;
    float run = (t + fk * 2.17) / period;
    float id = floor(run) * 6. + fk;
    float a = fract(run) * period;
    float kind = hash(vec2(id, 7.));           // < .4 chrysanthemum, < .72 peony, else willow
    bool willow = kind >= .72;
    vec2 B = vec2((hash(vec2(id, 1.)) - .44) * aspect * .78, .08 + .22 * hash(vec2(id, 2.)));
    vec3 c = willow ? vec3(1., .72, .32) : hbColour(hash(vec2(id, 3.)));
    vec3 c2 = hbColour(fract(hash(vec2(id, 3.)) + .37));
    const float RISE = .8;
    if (a < RISE) {
      // climbing from the bank, wavering, a short tail behind it
      float e = 1. - pow(1. - a / RISE, 2.2), e0 = 1. - pow(1. - max(a - .09, 0.) / RISE, 2.2);
      vec2 from = vec2(B.x + .06 * (hash(vec2(id, 5.)) - .5), HB_HZ);
      vec2 head = mix(from, B, e) + vec2(.004 * sin(a * 30. + id), 0.);
      vec2 tail = mix(from, B, e0) + vec2(.004 * sin((a - .09) * 30. + id), 0.);
      float w = max(PX * 1.3, .0012);
      col += vec3(1., .82, .55) * hbStreak(q, tail, head, w) * (1. - a / RISE * .5);
      // and its light on the water
      if (below > 0.) col += vec3(1., .8, .5) * exp(-abs(q.x - head.x + sway) * 90.) * exp(-below * 5.) * (.25 + .75 * glint) * .12;
      continue;
    }
    float age = a - RISE;
    float life = willow ? 3.8 : 2.8;
    if (age > life) continue;
    float reach = (willow ? .24 : .26 + .12 * hash(vec2(id, 4.))) * min(1., .25 + aspect * .6);
    float fall = willow ? .034 : .016;
    float fade = willow ? exp(-age * .6) * smoothstep(life, life - 1.2, age) : exp(-age * .95) * smoothstep(life, life - .8, age);
    vec2 dq = q - B;
    // the flash, and the smoke it leaves, lit by the burst as it thins and drifts
    col += mix(vec3(1.), c, .6) * exp(-length(dq) * 2.4) * exp(-age * 4.) * .3;
    float near = exp(-dot(dq, dq) / (reach * reach * 1.3));
    if (near > .02) {
      vec2 sq = dq * 5.5 + vec2(id, age * .12);
      col += (c * .5 + vec3(.25, .22, .3)) * (noise(sq) * .65 + noise(sq * 2.3 + 4.) * .35) * near * exp(-age * .8) * smoothstep(0., .25, age) * .1;
    }
    // on the water: its colours, pulled down into streaks
    if (below > 0.) {
      vec2 m = (q + vec2(sway * 1.6, 0.) - vec2(B.x, 2. * HB_HZ - B.y + fall * age * age)) / (vec2(1., 2.1) * (reach * (1. - exp(-age * 2.7)) + .05));
      col += mix(c, c2, .25) * exp(-dot(m, m) * 1.3) * (.18 + .82 * glint) * fade * .5;
    }
    // the burst's own frame, falling with its stars: there every star's head
    // lies on a straight line out from the middle
    vec2 sh = dq + vec2(0., fall * age * age);
    float rad = length(sh);
    if (rad > reach * 1.12 + .02 && sh.y < 0.) continue;
    if (rad > reach * 1.12 + (willow ? .2 : .06)) continue;
    float turn = hash(vec2(id, 9.)) * 6.28;
    // a chrysanthemum's stars draw lines out from the middle, a peony's are points, a willow's hang
    bool peony = !willow && kind >= .4;
    float tail = willow ? .6 : peony ? .07 : .42;
    // as it opens the stars are all on top of each other: hold them down, the flash is enough
    float open = smoothstep(0., .22, age);
    float w = max(PX * 1.25, .0012);
    float n = float(HB_STARS);
    float before = max(age - tail, 0.);
    float out1 = 1. - exp(-age * 2.7), out0 = 1. - exp(-before * 2.7);
    // how far above its head the far end of a star's tail hangs, in this frame
    vec2 lag = vec2(0., fall * (age * age - before * before));
    // the stars are dealt round the ball in order, so only those thrown this
    // point's way can reach it; near the middle, all of them
    int span = rad < max(willow ? .12 : .05, w * 44.) ? HB_STARS : willow ? 21 : 7;
    float first = span == HB_STARS ? 0. : floor((atan(sh.y, sh.x) - turn) / 6.2832 * n + .5) - float(span / 2);
    vec3 lit = vec3(0.);
    for (int j = 0; j < HB_STARS; j++) {
      if (j >= span) break;
      float fi = mod(first + float(j), n);
      float ang = (fi + (hash(vec2(fi, id + 2.)) - .5) * .7) / n * 6.2832 + turn;
      // spread over a ball, seen from the side: crowded at the rim, sparse in the middle
      float z = 2. * hash(vec2(fi, id + 5.)) - 1.;
      vec2 dir = sqrt(1. - z * z) * vec2(cos(ang), sin(ang));
      // a peony's heart: every fourth star stays in close, in the second colour
      bool heart = peony && mod(fi, 4.) < 1.;
      float r = reach * (heart ? .42 : .9 + .16 * hash(vec2(fi, id)));
      vec2 head = dir * r * out1, end = dir * r * out0 + lag;
      vec2 dh = sh - head;
      // a chrysanthemum's stars start white-gold and take their colour as they cool
      vec3 sc = heart ? c2 : mix(vec3(1., .9, .7), c, willow ? .2 : smoothstep(.05, .5, age));
      // near the end they gutter
      float gutter = age > life * .55 ? step(.35, hash(vec2(fi + id, floor(t * 18.)))) : 1.;
      float light = hbStreak(sh, end, head, peony ? w * 1.3 : w) * (.6 + .5 * z * z) * (peony ? 1.5 : 1.);
      // the star itself, a soft point at the streak's head
      light += hbGlow(length(dh), w * .8) * .5;
      if (willow) light += step(.72, hash(vec2(fi * 3. + id, floor(t * 14.)))) * exp(-length(sh - mix(end, head, hash(vec2(fi, floor(t * 14.))))) / (w * 1.4)) * .8;
      lit += sc * light * gutter;
    }
    // where the stars crowd together the light eases off, so the middle never burns out to a blob
    lit *= fade * open * 2.2;
    col += lit / (1. + .8 * max(lit.r, max(lit.g, lit.b)));
  }

  // the far bank: hills, then roofs and trees against them, lights strung along the water
  float land = q.y - HB_HZ;
  if (land > 0.) {
    float hills = .03 + .05 * noise(vec2(q.x * 1.6 + 3., 1.)) + .015 * noise(vec2(q.x * 7., 2.));
    col = mix(col, vec3(.014, .014, .04), smoothstep(PX, -PX, land - hills) * .85);
    float roofs = .008 + .02 * hash(vec2(floor(q.x * 46.), 3.)) * step(.45, hash(vec2(floor(q.x * 46.), 4.))) + .012 * noise(vec2(q.x * 30., 5.));
    col = mix(col, vec3(.006, .006, .016), smoothstep(PX, -PX, land - roofs));
  }
  float cellW = .028;
  for (int k = -1; k <= 1; k++) {
    float li = floor(q.x / cellW) + float(k);
    float h = hash(vec2(li, 11.));
    if (h > .62) continue;
    vec2 lp = vec2((li + .2 + .6 * hash(vec2(li, 12.))) * cellW, HB_HZ + .003 + .009 * hash(vec2(li, 13.)));
    vec3 lc = h < .12 ? vec3(1., .3, .25) : h < .2 ? vec3(.5, .9, 1.) : vec3(1., .72, .4);
    float tw = .7 + .3 * sin(t * (1. + 3. * h) + li);
    float d = length(q - lp);
    col += lc * (smoothstep(max(.0022, PX * 1.6), 0., d) + exp(-d * 120.) * .2) * tw * .8;
    if (below > 0.) col += lc * exp(-abs(q.x - lp.x + sway * .7) * 260.) * exp(-below * 16.) * (.3 + .7 * glint) * tw * .4;
  }

  // paper lanterns set adrift on the river, their light under them
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float near = hash(vec2(fi, 21.));
    float s = mix(.006, .017, near);
    float span = aspect + .3;
    vec2 lp = vec2(mod(hash(vec2(fi, 22.)) * span + t * mix(.004, .011, near), span) - span * .5, HB_HZ - .025 - .27 * near * near + .0015 * sin(t * 1.3 + fi));
    vec2 d = q - lp;
    if (abs(d.x) > .08 || d.y > .06 || d.y < -.14) continue;
    float flick = .85 + .15 * sin(t * (5. + fi) + fi * 3.);
    vec2 bx = abs(d) - vec2(s * .8, s);
    float box = smoothstep(PX, -PX, max(bx.x, bx.y));
    col = mix(col, vec3(1., .66, .3) * (1.1 - .4 * length(d / s)) * flick * (abs(d.y) > s * .78 ? .45 : 1.), box);
    col += vec3(1., .5, .2) * exp(-length(d) / (s * 2.4)) * .22 * flick;
    if (d.y < -s) col += vec3(1., .55, .22) * exp(-abs(d.x + sway * .5) / (s * .8)) * exp((d.y + s) / (s * 5.)) * (.35 + .65 * glint) * .5 * flick;
  }

  // paper lanterns (the sprite, 256x400, cord loop at the top middle) hung
  // from a sagging rope across the top of the hero, each swaying from its
  // hook, tinted red or orange, its candle flickering
  vec2 u = vec2(p.x, p.y - u_scroll);
  float halfW = aspect * .5;
  float ropeY = .46 - .03 * (1. - pow(u.x / halfW, 2.));
  col += vec3(.25, .12, .08) * smoothstep(PX * 2., 0., abs(u.y - ropeY)) * .5;
  float spacing = .17;
  float li = floor(u.x / spacing + .5);
  float lx = li * spacing;
  vec2 hook = vec2(lx, .46 - .03 * (1. - pow(lx / halfW, 2.)) + .004);
  float H = .12, W = H * .64;
  vec2 ld = rot(sin(t * 1.3 + li) * .08) * (u - hook);
  vec2 cell = vec2(.5 + ld.x / W, -ld.y / H);
  float inside = step(0., cell.x) * step(cell.x, 1.) * step(0., cell.y) * step(cell.y, 1.);
  vec4 lantern = texture(u_sprite, clamp(cell, 0., 1.)) * inside;
  vec3 warm = hash(vec2(li, 5.)) > .5 ? vec3(1., .34, .16) : vec3(1., .62, .24);
  float flicker = .88 + .08 * sin(t * 2. + li) + .04 * sin(t * 9.3 + li * 3.);
  col = col * (1. - lantern.a) + lantern.rgb * warm * flicker * 1.15;
  // each lantern's glow, from its own neighbours too, so it never ends at a cell's edge
  for (int k = -1; k <= 1; k++) {
    float lk = li + float(k);
    float gx = lk * spacing;
    vec2 gHook = vec2(gx, .46 - .03 * (1. - pow(gx / halfW, 2.)) + .004);
    vec2 centre = gHook + rot(-sin(t * 1.3 + lk) * .08) * vec2(0., -H * .42);
    float d = length(u - centre);
    vec3 gWarm = hash(vec2(lk, 5.)) > .5 ? vec3(1., .34, .16) : vec3(1., .62, .24);
    float gFlicker = .88 + .08 * sin(t * 2. + lk) + .04 * sin(t * 9.3 + lk * 3.);
    col += gWarm * exp(-d * 18.) * smoothstep(.22, .04, d) * .22 * gFlicker;
  }
  return col;
}
`),

  // Vaporwave: a pastel sunset over a calm sea, the sun's reflection
  // shimmering on the water, palms framing the hero; it all scrolls away
  // with the hero.
  vaporwave: shader(`
uniform sampler2D u_sprite;

/* A palm silhouette (the sprite, 519x880, trunk foot at the bottom middle)
   standing at base, height tall, mirrored when flip is -1. The trunk hardly
   moves; the wind is in the fronds, each turning about the crown on its own
   beat, further the nearer its tip, all leaning downwind when a gust comes
   through. seed tells the palms apart. */
float palm(vec2 q, vec2 base, float height, float flip, float t, float seed) {
  // The sprite's gradients, taken here while every pixel is still running: a
  // texture() after the early returns below gets no derivatives along the
  // sprite's box, picks a far mip there, and on phone GPUs that drew the box's
  // outline round each palm.
  vec2 scale = vec2(flip / (519. / 880.), -1.) / height;
  vec2 gx = dFdx(q) * scale, gy = dFdy(q) * scale;
  vec2 l = (q - base) / height;
  l.x *= flip;
  if (abs(l.x) > .34 || l.y < 0. || l.y > 1.02) return 0.;
  // gusts come and go, reaching each palm at its own time
  float gust = .35 + .65 * smoothstep(.25, .8, noise(vec2(t * .22 - base.x * .6, seed)));
  l.x -= (.002 + .005 * gust) * l.y * l.y * (.6 + .4 * sin(t * .5 + seed * 4.));
  // the crown: fronds fan out from here
  vec2 d = l - vec2(0., .705);
  float r = length(d), reach = min(r / .3, 1.2);
  float th = atan(d.y, d.x);
  // the trunk below the crown stays put (it leans a little, left of the crown at its foot)
  float trunk = smoothstep(.08, .05, abs(d.x - .05 * d.y)) * smoothstep(0., -.04, d.y);
  float frond = smoothstep(.02, .1, r) * (1. - smoothstep(.36, .43, r)) * (1. - trunk);
  float beat = 2.5 * sin(2. * th + seed) + 1.7 * sin(3. * th + 2. * seed);
  float turn = (.028 * sin(t * 1.15 + beat) + .012 * sin(t * 2.7 + beat * 1.7 + r * 14.)) * gust;
  turn += .006 * sin(t * 6.3 + th * 9. + r * 30.) * reach * gust;
  d = rot(turn * reach * frond) * d;
  d.x -= .02 * gust * reach * reach * frond;
  l = d + vec2(0., .705);
  vec2 cell = vec2(.5 + l.x / (519. / 880.), 1. - l.y);
  if (cell.x < 0. || cell.x > 1. || cell.y < 0. || cell.y > 1.) return 0.;
  return textureGrad(u_sprite, cell, gx, gy).a;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  float H = .03 + min(u_scroll, 1.2);
  vec2 q = vec2(p.x, p.y);
  float y = q.y - H;
  vec3 col;
  vec2 sp = vec2(aspect * .27, H + .14);
  if (y > 0.) {
    col = mix(vec3(1., .66, .55), vec3(.9, .45, .68), smoothstep(0., .14, y));
    col = mix(col, vec3(.42, .22, .55), smoothstep(.12, .32, y));
    col = mix(col, vec3(.12, .07, .22), smoothstep(.3, .55, y));
    float d = length(q - sp);
    // the stripes slide down through the sun's lower half
    float cut = (q.y < sp.y - .02 && fract((sp.y - q.y) * 32. - t * .4) < .3 * smoothstep(sp.y, sp.y - .13, q.y) + .05) ? 0. : 1.;
    vec3 sunCol = mix(vec3(1., .5, .7), vec3(1., .9, .55), smoothstep(-.13, .13, q.y - sp.y));
    col = mix(col, sunCol, smoothstep(.13 + PX * 2., .13 - PX * 2., d) * cut);
    col += vec3(1., .6, .75) * exp(-max(d - .13, 0.) * 8.) * .25;
    // stars coming out high up
    col += vec3(1., .9, 1.) * stars(q, 40., .12, t) * smoothstep(.2, .45, y) * .8;
    // soft pastel clouds drifting by
    float cl = fbm(vec2(q.x * 1.5 + t * .04, y * 6. + sin(t * .1) * .2));
    col = mix(col, vec3(1., .8, .9), smoothstep(.55, .8, cl) * smoothstep(.04, .12, y) * .35);
  } else {
    // the sea, with the sun's broken reflection
    col = mix(vec3(.26, .14, .36), vec3(.07, .04, .12), smoothstep(0., -.35, y));
    // waves roll in toward the viewer: closer rows are wider apart and move faster
    float depth = .02 / max(-y, .002);
    float wave = sin(depth * 40. + t * 1.6 + noise(vec2(q.x * 6. * depth, depth * 3. + t * .3)) * 4.);
    float streak = .5 + .5 * wave;
    // the sun's reflection breaks into glints that flicker as the waves pass
    // flecks wider than tall, as sun on water breaks up
    float glint = smoothstep(.75, 1., streak) * step(.4, noise(vec2(q.x * 22., y * 140. + depth * 8. - t * 2.)));
    float column = exp(-abs(q.x - sp.x) / (.06 + -y * .3)) * exp(y * 10.);
    // Away from the horizon depth hardly changes, so the wave rows widen into
    // flat blotches and the glints into vertical bars: the light stays in the
    // thin rows near the horizon and the sea below settles into plain dark water.
    float near = smoothstep(-.14, -.03, y);
    col += vec3(1., .7, .75) * column * (smoothstep(.5, 1., streak) * .45 + glint * .8) * near;
    col += vec3(.6, .5, .9) * smoothstep(.85, 1., streak) * exp(y * 5.) * .18 * near;
  }
  col += vec3(1., .75, .85) * exp(-abs(y) * 60.) * .4;
  // palms framing the hero, their fronds stirring in the sea breeze
  float trees = palm(q, vec2(-aspect * .5 + .1, H - .03), .58, 1., t, 1.);
  trees = max(trees, palm(q, vec2(aspect * .5 - .12, H - .03), .62, -1., t, 2.7));
  trees = max(trees, palm(q, vec2(aspect * .5 - .32, H - .03), .4, 1., t, 4.3));
  col = mix(col, vec3(.08, .03, .12), trees);
  // a VHS line rolling down
  col += vec3(.6, .5, .8) * exp(-abs(fract(uv.y + t * .05) - .5) * 80.) * .04;
  return col * .72;
}`),

  // Shattered stars: a black void where six-pointed stars swell, flinch back,
  // turn red, throw out white beams and burst into shards, and red warning
  // lines (sometimes turning) snap into white slashes that crack diamonds
  // out along the cut; now and then a roar of red streaks rushes across it.
  // Flat white, red and mauve on black, on the game's low-res pixel grid.
  knight: shader(`
/* Signed distance to a six-pointed star of outer radius r. */
float hexagram(vec2 p, float r) {
  const vec4 k = vec4(-.5, .8660254, .5773503, 1.7320508);
  p = abs(p);
  p -= 2. * min(dot(k.xy, p), 0.) * k.xy;
  p -= 2. * min(dot(k.yx, p), 0.) * k.yx;
  p -= vec2(clamp(p.x, r * k.z, r * k.w), r);
  return length(p) * sign(p.y);
}

float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.));
}

/* Signed distance to a small diamond pointing along d. */
float diamond(vec2 p, vec2 d, float len, float wid) {
  vec2 q = vec2(dot(p, d), dot(p, vec2(-d.y, d.x)));
  q = abs(q);
  return (q.x / len + q.y / wid - 1.) * min(len, wid) * .7;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  // drawn on the game's low-res pixel grid
  p = (floor(p * 200.) + .5) / 200.;
  float sc = u_scroll;
  float aspect = u_res.x / u_res.y;
  float aa = .001;
  vec3 col = vec3(.006, .004, .01);
  // a low mauve haze, the colour of its starry beam, rising off as the page scrolls
  col += vec3(.16, .05, .16) * pow(max(0., 1. - (p.y + .5 + sc * .3) * 1.4), 3.) * (.55 + .45 * noise(vec2(p.x * 2. + t * .05, t * .1)));
  // fine white specks, far off
  col += vec3(.7, .65, .8) * stars(p - vec2(0., sc * .06), 60., .08, t) * .35;
  // the stars: each on its own cycle
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float period = 5. + 2. * hash(vec2(fi, 1.));
    float cyc = t / period + hash(vec2(fi, 2.));
    float id = floor(cyc), a = fract(cyc) * period;
    vec2 c = (vec2(hash(vec2(id, fi)), hash(vec2(id, fi + 7.))) - .5) * vec2(aspect * .9, .8);
    vec2 drift = normalize(vec2(hash(vec2(id, fi + 3.)) - .5, hash(vec2(id, fi + 4.)) - .5) + 1e-3) * .025;
    // swell and drift, a flinch back, red, beams, then shards
    float grow = smoothstep(0., 2.2, a);
    float back = smoothstep(2.4, 2.6, a) - smoothstep(2.6, 2.9, a);
    vec2 at = c + drift * (a - back * 1.5) - vec2(0., sc * .1);
    float r = mix(.008, .05, grow) * (1. - smoothstep(3.25, 3.3, a));
    bool red = a > 2.6;
    float spin = a * .3 + fi;
    vec2 q = rot(spin) * (p - at);
    if (r > .001) {
      float d = hexagram(q, r);
      float body = smoothstep(aa, -aa, d);
      float rim = smoothstep(aa, -aa, abs(d + r * .12) - r * .1);
      vec3 ink = red ? vec3(.95, .12, .16) : vec3(.95, .92, 1.);
      col = mix(col, vec3(.02, .0, .02), body);
      col = mix(col, ink, rim);
    }
    // beams from its six points just before it bursts
    if (a > 2.95 && a < 3.25) {
      float k = (a - 2.95) / .3;
      for (int j = 0; j < 6; j++) {
        vec2 dir = vec2(sin(spin + float(j) * 1.0472), cos(spin + float(j) * 1.0472));
        dir = vec2(dir.x, dir.y);
        float d = segDist(rot(-spin) * q, dir * .05, dir * (.05 + .6 * k));
        col = mix(col, vec3(1.), step(d, .004) * (1. - k * .5));
      }
    }
    // shards flying out
    if (a > 3.25 && a < 4.3) {
      float k = (a - 3.25) / 1.05;
      for (int j = 0; j < 6; j++) {
        vec2 dir = rot(-spin) * vec2(sin(float(j) * 1.0472), cos(float(j) * 1.0472));
        vec2 sp = at + dir * (.03 + .32 * (1. - (1. - k) * (1. - k)));
        float d = diamond(p - sp, dir, .024 * (1. - k * .5), .01 * (1. - k * .5));
        col = mix(col, vec3(.95, .2, .25), smoothstep(aa, -aa, d));
      }
    }
  }
  // slashes: a red warning line, then a white cut, then diamonds out of the cut
  for (int s = 0; s < 2; s++) {
    float fs = float(s);
    float period = 3.4 + fs * 1.3;
    float cyc = t / period + fs * .45;
    float id = floor(cyc), a = fract(cyc) * period;
    float turning = step(.66, hash(vec2(id, fs + 9.)));
    float ang0 = hash(vec2(id, fs + 1.)) * 3.1416;
    float ang = ang0 + turning * min(a, .6) * 1.4;
    vec2 n = vec2(-sin(ang), cos(ang));
    vec2 o = (vec2(hash(vec2(id, fs + 2.)), hash(vec2(id, fs + 3.))) - .5) * vec2(aspect * .6, .5);
    float across = dot(p - o, n);
    float along = dot(p - o, vec2(n.y, -n.x));
    if (a < .6) {
      // the warning: a thin red line, flickering
      float on = .55 + .45 * step(.5, fract(a * 14.));
      col = mix(col, vec3(.85, .08, .12), step(abs(across), .003) * on * smoothstep(0., .08, a));
    } else if (a < 1.05) {
      // the cut: a white blade of light, widest in the middle, tapering to the ends, then thinning out
      float k = (a - .6) / .45;
      float halfLen = aspect * .9;
      float taper = max(0., 1. - pow(along / halfLen, 2.));
      float width = (.012 * taper) * (1. - k) + PX * .5;
      col = mix(col, vec3(1.), smoothstep(width + aa, width, abs(across)) * (1. - k * k));
      // diamonds out of the cut, half each way
      for (int j = 0; j < 8; j++) {
        float fj = float(j);
        float pos = (hash(vec2(id + fj, fs + 4.)) - .5) * aspect * 1.4;
        float side = j < 4 ? 1. : -1.;
        float speed = .18 + .25 * hash(vec2(id + fj, fs + 5.));
        vec2 dp = o + vec2(n.y, -n.x) * pos + n * side * speed * k;
        float d = diamond(p - dp, n, .02, .009);
        col = mix(col, vec3(.95, .9, 1.), smoothstep(aa, -aa, d) * (1. - k));
      }
    }
  }
  // now and then the roar: red streaks rushing out from off to the right, the void flushing red
  float rc = t / 11. + .3;
  float ra = fract(rc) * 11.;
  if (ra < 1.2) {
    vec2 from = vec2(aspect * (.3 + .12 * hash(vec2(floor(rc), 1.))), .05 - sc * .2);
    vec2 d = p - from;
    float dist = length(d);
    col += vec3(.1, .0, .02) * (1. - ra / 1.2) * smoothstep(1.3, 0., dist);
    float bins = 56.;
    float ang = (atan(d.y, d.x) / 6.2832 + .5) * bins;
    float bin = floor(ang);
    float hb = hash(vec2(bin, floor(rc)));
    float head = (ra - hb * .25) * (1.1 + .9 * hash(vec2(bin, 3.)));
    float len = .1 + .25 * hash(vec2(bin, 4.));
    float on = step(.35, hb) * step(head - len, dist) * step(dist, head) * step(.08, dist);
    float thin = abs(fract(ang) - .5) * 6.2832 / bins * dist;
    float wid = (.0025 + .003 * hash(vec2(bin, 5.))) * (1. - ra / 1.2);
    col = mix(col, vec3(.92, .1, .16), on * smoothstep(wid + aa, wid, thin));
  }
  col *= 1. - .3 * dot(p * vec2(.7, 1.), p * vec2(.7, 1.));
  return col;
}`),

  // Bullet hell: a boss fight with no boss in it. A smoky glow turns from
  // violet to deep blue to the red of a roar, light streaming out of a
  // white-hot point in its middle (no figure there: one was tried and read as
  // an eye). Star bullets drift past, the far ones smeared into scanlines,
  // the near ones leaving the light one by one (they used to circle it,
  // which looked like a carousel round an empty point); now and then a flurry of
  // white shards falls; the red SOUL keeps dodging. All drawn here.
  // The bullets follow the fight they nod to: upright stars, much wider than
  // tall, ONE thick outline round a darker middle with a white diamond at the
  // heart, and a small barb standing off each of the four side points (ten
  // tips in all). No second outline inside and no spin: thin crossed lines
  // turning on the spot read as a different, unrelated symbol.
  knightfight: shader(`
float hexagram(vec2 p, float r) {
  const vec4 k = vec4(-.5, .8660254, .5773503, 1.7320508);
  p = abs(p);
  p -= 2. * min(dot(k.xy, p), 0.) * k.xy;
  p -= 2. * min(dot(k.yx, p), 0.) * k.yx;
  p -= vec2(clamp(p.x, r * k.z, r * k.w), r);
  return length(p) * sign(p.y);
}

/* A star bullet (its tips reach 2r up and down, 2.4r sideways): x = the
   thick outline, y = the darker middle inside it, z = the diamond at its heart. */
vec3 starParts(vec2 q, float r) {
  // the barb on each side point: a small spike off its flat edge, the same in all four corners
  vec2 a = abs(q) / r;
  float barb = step(.9, a.y) * step(.86 * (a.y - 1.) - .36 * (a.x - 1.1), 0.) * step(0., .2 * (a.y - 1.) - .36 * (a.x - 1.84));
  q.x /= 1.4;
  float d = hexagram(q, r);
  float rim = max(step(abs(d + r * .15), r * .15), barb);
  float inside = step(d, -r * .3);
  float core = step(abs(q.x) * 1.15 + abs(q.y), r * .4);
  return vec3(rim, inside, core);
}

/* The same as one coverage, for the far ones: the outline and the diamond. */
float starBullet(vec2 q, float r) {
  vec3 s = starParts(q, r);
  return max(s.x, s.z);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float sc = u_scroll;
  float aspect = u_res.x / u_res.y;
  // the fight's three moods on a loop: violet, deep blue, then the red roar
  float cyc = mod(t, 30.);
  float wB = smoothstep(11., 13., cyc) * (1. - smoothstep(20., 21.5, cyc));
  float wR = smoothstep(20., 21.5, cyc) * (1. - smoothstep(28.5, 30., cyc));
  float wP = 1. - wB - wR;
  vec3 tint = vec3(.46, .14, .7) * wP + vec3(.1, .16, .78) * wB + vec3(.75, .05, .08) * wR;
  vec3 pale = vec3(.85, .74, 1.) * wP + vec3(.75, .82, 1.) * wB + vec3(1., .8, .8) * wR;
  vec2 kp = vec2(aspect * .2, .1 + sc * .35) + vec2(sin(t * .7) * .012, sin(t * 1.1) * .01);
  // smoke swirling round it, lit from the Knight
  vec2 d = p - kp;
  vec2 w = p * 1.6 + vec2(0., sc * .3);
  float smoke = fbm(w + vec2(fbm(w * 1.3 + t * .05), fbm(w * 1.3 + 4. - t * .04)) * 1.6 + t * .02);
  float glow = exp(-length(d * vec2(.8, 1.)) * 2.6);
  vec3 col = tint * (.05 + .55 * glow) * (.45 + 1.1 * smoke);
  col += tint * .12 * smoothstep(.45, .8, smoke);
  // light streaming out from behind it
  float ang = atan(d.y, d.x);
  float rays = pow(.5 + .5 * sin(ang * 11. + noise(vec2(ang * 3., t * .3)) * 4.), 5.) * exp(-length(d) * 3.2);
  col += mix(tint, pale, .5) * rays * .35 * smoothstep(0., .07, length(d));
  // the point it streams from: a small white-hot core and a thin flare across it
  float dl = length(d * vec2(.9, 1.));
  col += pale * (exp(-dl * 26.) * .85 + exp(-dl * 9.) * .22);
  col += pale * exp(-abs(d.y) * 90.) * exp(-abs(d.x) * 7.) * .3;
  // far star bullets, smeared sideways into scanlines
  for (int l = 0; l < 2; l++) {
    float fl = float(l);
    float cell = .36 - fl * .1;
    vec2 q = p * vec2(1., 1.) + vec2(t * (.03 + fl * .02), -t * .015 - sc * (.15 + fl * .1));
    vec2 home = floor(q / cell);
    float smear = 0.;
    // a star reaches past its own cell (tips at 2r, jitter, smear), so the
    // neighbours are checked too, or it gets clipped square at the cell edge
    for (int j = 0; j < 9; j++) {
      vec2 id = home + vec2(float(j - j / 3 * 3) - 1., float(j / 3) - 1.);
      if (hash(id + fl * 7.) < .72) continue;
      vec2 c = (id + .5 + (vec2(hash(id + 1.), hash(id + 2.)) - .5) * .5) * cell;
      float r = cell * (.15 + .08 * hash(id + 5.));
      if (length(q - c) > r * 3.3) continue;
      vec2 s = q - c;
      for (int k = 0; k < 4; k++) smear = max(smear, starBullet(s + vec2(float(k) * r * .22, 0.), r) * (1. - float(k) * .25));
    }
    float scan = step(.5, fract(gl_FragCoord.y / 3.));
    col = mix(col, pale * .8, smear * scan * (.22 + fl * .1));
  }
  vec2 pp = (floor(p * 210.) + .5) / 210.;
  // nearer star bullets streaming out of the light, crisp. Each of the
  // fourteen keeps its own clock and, every time it leaves, draws a new
  // heading, curl, reach and size (and sometimes sits a turn out), so no two
  // passes match and nothing lines up into a ring: rings of eight on one
  // clock read as a predictable pattern. They grow as they come and fade
  // before the edge. On a finer grid than the shards and the SOUL (the barbs
  // need the pixels), and light, not solid: the outline lets the glow through
  // and the middle is only a shade darker than what is behind it.
  vec2 ps = (floor(p * 330.) + .5) / 330.;
  for (int i = 0; i < 14; i++) {
    float fi = float(i);
    float cyc = t / (7. + 6. * hash(vec2(fi, 3.))) + hash(vec2(fi, 5.)) * 9.;
    float n = floor(cyc), u = fract(cyc);
    if (hash(vec2(fi + 40., n)) < .22) continue;
    float h1 = hash(vec2(fi, n)), h2 = hash(vec2(fi + 9., n)), h3 = hash(vec2(n, fi + 21.));
    float a = h1 * 6.2832 + (h2 - .5) * 1.8 * u;
    vec2 c = kp + vec2(cos(a) * 1.35, sin(a)) * (.03 + pow(u, .8 + .5 * h2) * (.7 + .5 * h3));
    float r = (.011 + .02 * u) * (.75 + .6 * h3);
    vec2 sd = ps - c;
    if (abs(sd.x) > r * 2.6 || abs(sd.y) > r * 2.2) continue;
    vec3 b = starParts(sd, r) * smoothstep(.02, .12, u) * (1. - smoothstep(.72, 1., u));
    col = mix(col, col * .55, b.y * .7);
    col = mix(col, pale, b.x * .62);
    col = mix(col, mix(pale, vec3(1.), .6), b.z * .85);
  }
  // now and then a flurry of white shards falls through
  float fz = mod(t, 30.);
  if (fz > 4. && fz < 9.5) {
    float k = fz - 4.;
    vec2 q = pp * vec2(1., 1.) + vec2(0., k * .25);
    vec2 id = floor(q / .15);
    if (hash(id + 11.) > .84) {
      vec2 f = fract(q / .15) - .5 - (vec2(hash(id + 12.), hash(id + 13.)) - .5) * .3;
      f = rot(hash(id) * 6.28 + k * (hash(id + 14.) - .5) * 3.) * f;
      // a chunky, jagged-edged shard, pointed at one end
      float blob = step(max(abs(f.x) * 1.6 + f.y * .9, -f.y * 1.4) + (noise(f * 22. + id * 3.) - .5) * .12, .2);
      float fade = smoothstep(4., 5., fz) * (1. - smoothstep(8.5, 9.5, fz));
      col = mix(col, vec3(1.), blob * fade);
    }
  }
  // the SOUL, dodging below and to the left
  vec2 hp = kp + vec2(-.3 + .05 * sin(t * 1.3), -.2 + .04 * sin(t * 1.9 + 1.));
  vec2 hq = (pp - hp) / .017;
  hq.y = -hq.y;
  float heart = step(length(vec2(abs(hq.x) - .5, hq.y + .2)), .62) + step(abs(hq.x) + hq.y * 1.1, 1.05) * step(-.2, hq.y);
  col = mix(col, vec3(1., 0., 0.), clamp(heart, 0., 1.));
  col *= 1. - .3 * dot(p * vec2(.6, 1.), p * vec2(.6, 1.));
  return col;
}`),

  // Black hole: a Schwarzschild hole, ray traced. Each pixel near it follows
  // its light back through the curved space (units of M: horizon at 2, photon
  // sphere at 3), so the far side of the disk arches over and under the
  // shadow, a thin photon ring rims it and the stars behind smear into arcs.
  // The disk turns at Kepler speed (inner streaks lap the outer ones), is
  // hotter inward, and is brighter and bluer on the side coming at us. Rays
  // that pass far away get the weak-field bend in closed form instead.
  blackhole: shader(`
const float BH_PI = 3.14159265, BH_TAU = 6.2831853;
const float BH_D = 55.;     // camera distance
const float BH_K = .72;     // ray angle (radians) per canvas height
const float BH_RIN = 6., BH_ROUT = 19.;
const float BH_TRACE = 23.; // impact parameter inside which rays are traced
// How much of the bend the starfield shows: all of it smears the stars into
// streaks half a screen away, as if the stars sat just behind the hole.
const float BH_SKYBEND = .4;

// fbm without its finest octave (1/32 of the whole), for the nebula: the
// thresholds it goes through wash that octave out, and the sky is drawn on
// nearly every pixel
float bhFbm4(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + 7.1;
    a *= .5;
  }
  return v + .015;
}

// The sky behind the hole: blue and rose nebula, richest near the hole so
// the lensing has something to bend, and stars, a few of them bright.
vec3 bhSky(vec2 q, vec2 c, float t) {
  vec3 col = vec3(.006, .004, .012);
  float n1 = bhFbm4(q * 1.3 + vec2(t * .004, 0.));
  float n2 = bhFbm4(q * 2.7 - 3.1 + vec2(0., t * .003));
  float near = .45 + 1.3 * exp(-length(q - c) * 1.7);
  col += (vec3(.03, .09, .22) * smoothstep(.42, .85, n1) + vec3(.2, .05, .14) * smoothstep(.48, .9, n2) * n1) * near;
  vec2 sq = q - vec2(0., u_scroll * .05);
  col += vec3(.85, .9, 1.) * stars(sq, 36., .14, t);
  col += vec3(.8, .85, 1.) * stars(sq + 2.3, 80., .2, t) * .5;
  col += mix(vec3(1., .85, .7), vec3(.7, .85, 1.), step(.5, hash(floor(sq * 12.)))) * stars(sq - 5.7, 12., .05, t) * 1.8;
  return col;
}

// Glow colour for a relative temperature: ember red, orange, gold, white, blue-white.
vec3 bhHeat(float T) {
  vec3 c = mix(vec3(.3, .025, .008), vec3(1., .3, .05), smoothstep(.12, .45, T));
  c = mix(c, vec3(1., .66, .3), smoothstep(.4, .72, T));
  c = mix(c, vec3(1., .92, .8), smoothstep(.68, 1., T));
  return mix(c, vec3(.8, .88, 1.), smoothstep(1., 1.45, T));
}

// Disk streaks around the ring, seamless where the angle wraps.
float bhStreak(float a, float lr, vec2 f) {
  float w = (BH_PI - a) / BH_TAU;
  return mix(fbm(vec2(a, lr) * f), fbm(vec2(a + BH_TAU, lr) * f), w);
}

// The disk where a ray crosses its plane: light (premultiplied) and cover.
vec4 bhDisk(vec3 hit, vec3 dir, float t) {
  float r = length(hit.xz);
  if (r < BH_RIN * .92 || r > BH_ROUT) return vec4(0.);
  float a = atan(hit.z, hit.x) - t * 3.2 * pow(r, -1.5);
  a = mod(a + BH_PI, BH_TAU) - BH_PI;
  float lr = log(r);
  float coarse = bhStreak(a, lr, vec2(2., 11.));
  float fine = bhStreak(a, lr, vec2(5., 38.));
  float dens = smoothstep(.2, .85, coarse * .75 + fine * .45);
  float lane = smoothstep(.56, .7, fine) * smoothstep(.4, .6, coarse);
  // hot knots riding the flow
  float knot = smoothstep(.68, .88, bhStreak(a, lr, vec2(8., 70.))) * smoothstep(.45, .7, coarse);
  // brightest a little outside the inner edge, falling off outward
  float x = BH_RIN / r;
  float prof = pow(x, 3.) * max(1. - sqrt(x), 0.) / .057 + .25 * smoothstep(BH_RIN * .92, BH_RIN, r) * smoothstep(BH_RIN * 1.4, BH_RIN, r);
  // orbital speed seen by a static observer, Doppler shift and the climb out
  float beta = min(1. / sqrt(max(r - 2., 1.)), .55);
  float cosT = dot(normalize(vec3(-hit.z, 0., hit.x)), -dir);
  float g = sqrt(1. - 2. / r) / (inversesqrt(1. - beta * beta) * (1. - beta * cosT));
  float T = .8 * pow(prof, .25) * mix(1., g, .85);
  float beam = mix(1., g * g * g, .8);
  float edge = smoothstep(BH_ROUT, BH_ROUT - 6., r) * smoothstep(BH_RIN * .92, BH_RIN * 1.05, r);
  vec3 light = bhHeat(T + .25 * knot) * prof * beam * (.45 + 1.1 * dens + 1.6 * knot) * (1. - .7 * lane) * 2.;
  float cover = clamp(.4 + dens * .7 - lane * .3, 0., .97) * edge;
  return vec4(light * cover, cover);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  // right of centre with the whole disk on screen, centred on a narrow one
  vec2 c = vec2(max(min(aspect * .2, aspect * .5 - .5), 0.), .24 + u_scroll);
  // the pointer turns the view a few degrees around the hole
  vec2 pp = pointerP();
  float incl = .1 + pp.y * .07;
  float yaw = pp.x * .08;
  float roll = -.2;
  vec2 q = rot(roll) * (p - c);
  float qLen = length(q);
  vec2 qDir = q / max(qLen, 1e-5);
  float b = qLen * BH_D * BH_K; // impact parameter
  // weak-field bend toward the hole, for a camera at BH_D
  float bb = max(b, 1.);
  float bend = (4. / bb + 11.8 / (bb * bb)) * .5 * (1. + BH_D / sqrt(BH_D * BH_D + bb * bb));
  vec2 bg = q - qDir * min(bend, 1.5) * BH_SKYBEND / BH_K;
  vec3 disk = vec3(0.);
  float cover = 0.;
  float dark = 0.;
  vec3 haze = vec3(0.);
  if (b < BH_TRACE) {
    vec3 cam = BH_D * vec3(sin(yaw) * cos(incl), sin(incl), -cos(yaw) * cos(incl));
    vec3 fwd = -cam / BH_D;
    vec3 right = normalize(cross(vec3(0., 1., 0.), fwd));
    vec3 up = cross(fwd, right);
    float a0 = qLen * BH_K;
    vec3 dir = fwd * cos(a0) + (qDir.x * right + qDir.y * up) * sin(a0);
    // straight in to r = 30, where the bending starts to matter
    vec3 pos = cam;
    float along = -dot(pos, dir);
    vec3 near = pos + dir * along;
    pos = near - dir * sqrt(max(900. - dot(near, near), 0.));
    vec3 hv = cross(pos, dir);
    float h2 = dot(hv, hv);
    bool out_ = false;
    for (int i = 0; i < 180; i++) {
      float r2 = dot(pos, pos);
      float r = sqrt(r2);
      float dt = clamp(.07 * r, .04, 2.) * mix(.4, 1., smoothstep(2.6, 5., r));
      vec3 prev = pos;
      // the light's path in Schwarzschild space, as a force in flat space:
      // a = -3 M h^2 x / r^5 (M = 1), stepped leapfrog
      // (r^5 multiplied out: pow() twice a step was most of the loop's cost)
      dir -= 1.5 * h2 * dt / (r2 * r2 * r) * pos;
      pos += dir * dt;
      r2 = dot(pos, pos);
      r = sqrt(r2);
      dir -= 1.5 * h2 * dt / (r2 * r2 * r) * pos;
      if (prev.y * pos.y < 0.) {
        vec4 d = bhDisk(mix(prev, pos, prev.y / (prev.y - pos.y)), normalize(dir), t);
        disk += (1. - cover) * d.rgb;
        cover += (1. - cover) * d.a;
      }
      // a thin warm haze hugging the disk, so it has some depth
      haze += (1. - cover) * vec3(1., .48, .18) * exp(-pos.y * pos.y * .9) * smoothstep(21., 8., r) * smoothstep(4.5, 7.5, r) * dt * .016;
      if (r < 2.02 || cover > .985) break;
      if (r > 31. && dot(pos, dir) > 0.) { out_ = true; break; }
    }
    if (!out_) dark = 1.;
    // haze on a ray that falls in would fog the shadow
    if (out_) disk += haze;
    // where the ray left for, in the same screen units
    vec3 v = normalize(dir);
    vec2 side = vec2(dot(v, right), dot(v, up));
    vec2 traced = side / max(length(side), 1e-5) * atan(length(side), dot(v, fwd)) / BH_K;
    bg = mix(q + (traced - q) * BH_SKYBEND, bg, smoothstep(BH_TRACE - 6., BH_TRACE - .5, b));
  }
  // the sky only where some of it shows: inside the shadow, or behind solid
  // disk, its two fbm fields and three star layers would be multiplied away
  float skyShows = (1. - dark) * (1. - cover);
  vec3 col = (skyShows > .002 ? bhSky(rot(-roll) * bg + c, c, t) * skyShows : vec3(0.)) + disk;
  // the photon ring: light that circled the hole before escaping piles up
  // just outside the shadow (b = 3 sqrt 3)
  col += vec3(1., .8, .55) * exp(-abs(b - 5.25) * 5.) * .5 * (1. - cover);
  // light spilling off the disk: a halo round the shadow and a flare along
  // the disk's plane, stronger on the side coming at us (left)
  col += vec3(1., .5, .2) * exp(-max(b - 5.2, 0.) * .18) * smoothstep(4.6, 5.3, b) * .09 * (1. - cover);
  vec2 qd = vec2(q.x, (q.y + .012) / max(sin(incl) + .06, .06)) * BH_D * BH_K;
  float flare = exp(-abs(qd.y) * .09) * exp(-abs(qd.x) * .08) * (1. - .45 * clamp(q.x * 6., -1., 1.));
  col += vec3(1., .55, .25) * flare * .1 * (1. - cover);
  // jets: thin blue plasma flowing out along the spin axis, both ways, behind
  // the disk where it crosses them
  float ay = abs(q.y);
  float jw = .008 + .045 * ay;
  float jflow = .45 + .9 * noise(vec2(q.x / jw * 1.5 + sign(q.y) * 7., ay * 9. - t * 2.2));
  float jet = exp(-q.x * q.x / (jw * jw)) * smoothstep(.1, .2, ay) * exp(-ay * 2.6) * jflow;
  col += vec3(.5, .72, 1.) * jet * .3 * (1. - cover) * (1. - dark * step(q.y, 0.));
  return 1. - exp(-col * 1.25);
}`),

  // Singularity: after the Parallel Universe Shifter jacket. A ray-marched
  // ball of cobalt glass, lit from the glare off to its right, whose front
  // falls in as a whirlpool: its skin is cut into three thick strips that
  // spiral down a funnel to a molten core, with the dark hollow inside showing
  // between them. The strips' cut edges are painted pink and blue, and the
  // core's red light reaches only the walls near it. Black paint bursts off
  // its dark side up and left; a drip hangs from its underside, swells and
  // lets go, with red drops falling past. Behind it a tunnel of light rushes
  // out, with arcs of light swirling in a pool below. It fades to deep blue
  // toward the rest of the page and scrolls away with the hero.
  singularity: shader(`
const float SG_PI = 3.14159265, SG_TAU = 6.2831853;
const float SG_R = .22; // the orb's radius, canvas heights
// The whirlpool's axis, tipped toward us and a little left; the core sits at
// the bottom of the funnel, just short of the ball's centre.
const vec3 SG_AX = vec3(-.46, .14, .877);
const vec3 SG_CORE = SG_AX * .2;
// the whirlpool's own frame round its axis, worked out once rather than per step
const vec3 SG_B1 = normalize(cross(SG_AX, vec3(0., 1., 0.)));
const vec3 SG_B2 = cross(SG_AX, SG_B1);
// How far the whole ball is turned from facing us, radians.
const float SG_YAW = .3;
// The key light: the glare off to the right.
const vec3 SG_KEY = vec3(.72, .3, .62);
// The march's step budget.
const int SG_STEPS = 80;

// Light rushing out past the orb, in direction ca at log-distance lr.
float sgStreaks(vec2 ca, float lr, float t) {
  vec2 flow = vec2(lr * 1.6 - t * 1.1, 0.);
  return pow(inoise(ca * 22. + flow), 3.) * .9 + pow(inoise(ca * 64. + flow * 1.4 + 3.), 6.) * 2.2 + pow(inoise(ca * 150. + flow * 1.8 + 7.), 9.) * 2.;
}

vec3 sgTunnel(vec2 d, float t) {
  vec2 o = d - vec2(.05, .03);
  float r = length(o);
  vec2 ca = o / max(r, 1e-4);
  vec3 col = mix(vec3(.006, .015, .1), vec3(.03, .2, .85), smoothstep(1.3, .15, r));
  float near = smoothstep(.12, .45, r) * (.2 + .8 * exp(-r * 1.3));
  col += vec3(.4, .75, 1.) * sgStreaks(ca, log(max(r, 1e-3)), t) * near;
  float sect = smoothstep(.35, .9, dot(ca, vec2(.8, .6)));
  col += vec3(1., .1, .3) * pow(inoise(ca * 30. + vec2(log(max(r, 1e-3)) * 1.9 - t * 1.3, 11.)), 4.) * 4. * sect * near;
  col += vec3(.8, .93, 1.) * exp(-length((d - vec2(.7, -.08)) * vec2(.7, 1.5)) * 2.6);
  // bright light right behind the ball, so it stands out dark against it
  col += vec3(.45, .75, 1.) * exp(-max(length(d) - SG_R, 0.) * 5.) * .45;
  return col;
}

// Arcs of light winding in a pool under the orb.
vec3 sgPool(vec2 d, float t) {
  vec2 f = d - vec2(-.02, -.5);
  f.y /= .34;
  float fr = length(f);
  float fa = atan(f.y, f.x);
  float u = fr * 3.2 + fa / SG_TAU * 3. + t * .12;
  float arc = exp(-abs(fract(u) - .5) * 18.) * smoothstep(1.4, .3, fr) * smoothstep(.05, .25, fr);
  // each arc brightens and fades along its length, never cut off, and fades
  // before the tight turns at the pool's ends, which read as corners
  arc *= smoothstep(.3, .8, inoise(vec2(cos(fa), sin(fa)) * 2. + vec2(fr * 1.5 - t * .3, 0.)));
  arc *= smoothstep(.97, .55, abs(cos(fa)));
  float pink = smoothstep(.55, .75, inoise(vec2(cos(fa), sin(fa)) * 1.5 + vec2(fr * 2. + 9., 0.)));
  return mix(vec3(.6, .9, 1.), vec3(1., .3, .62), pink) * arc * smoothstep(-.1, -.35, d.y);
}

// Where a point sits in the whirlpool: x = along the spiral (its fraction is
// across a strip), y = angle from the axis. Given the point's direction and
// that angle.
vec2 sgSwirlAt(vec3 pn, float th, float t) {
  float ph = atan(dot(pn, SG_B2), dot(pn, SG_B1));
  // (clamped short of the far pole, where tan blows up and the march would NaN)
  return vec2(ph * 2. / SG_TAU + log(clamp(tan(min(th, 2.9) * .5), 1e-3, 1e3)) * .55 - t * .05, th);
}

// The same, from the point alone.
vec2 sgSwirl(vec3 p, float t) {
  vec3 pn = normalize(p);
  return sgSwirlAt(pn, acos(clamp(dot(pn, SG_AX), -1., 1.)), t);
}

// The skin's radius at angle th from the axis: the ball's, falling in toward
// the core near the front.
float sgFunnel(float th) {
  return mix(.28, 1., smoothstep(.05, 1.15, th));
}

float sgRoundCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a;
  float h = clamp(dot(p - a, ba) / dot(ba, ba), 0., 1.);
  return length(p - a - ba * h) - mix(r1, r2, h);
}

float sgSmin(float a, float b, float k) {
  float h = clamp(.5 + .5 * (b - a) / k, 0., 1.);
  return mix(b, a, h) - k * h * (1. - h);
}

// The angle round the ball, counted on past straight left: the ink spans it,
// so a seam there would cut through it.
float sgAngle(vec2 p) {
  float a = atan(p.y, p.x);
  return a < -1.5 ? a + SG_TAU : a;
}

// Value noise along the throw, x round the ball and y out from it, with each
// column of the grid slid outward by its own fraction of a cell. Value noise
// peaks on its grid, so unslid, the brightest stretch of every streak sits on
// the same ring, and the rings sweep outward as y scrolls.
float sgThrowColumn(int i, float y) {
  y += ihash(ivec2(i, 17));
  int j = int(floor(y));
  float g = fract(y);
  return mix(ihash(ivec2(i, j)), ihash(ivec2(i, j + 1)), g * g * (3. - 2. * g));
}

float sgThrowNoise(float x, float y) {
  int i = int(floor(x));
  float f = fract(x);
  return mix(sgThrowColumn(i, y), sgThrowColumn(i + 1, y), f * f * (3. - 2. * f));
}

// The ink: the ball's own liquid pulled out of its silhouette, up and left,
// and torn into chunks smeared outward along the throw, thick at the root and
// breaking up further out. A slab of the same liquid facing us, tapering
// toward its tips, unioned smoothly into the skin so the two are one surface
// under the same light. Returns a distance estimate (the outline is a noise
// field, bounded only loosely, so the march steps through it gently).
// Its outline as a field over the sheet, at rxy from the ball's middle and
// angle a round it: above zero inside the ink.
float sgInkField(float rxy, float a, float t) {
  float sect = smoothstep(1.75, 2.3, a) * smoothstep(3.75, 3.15, a);
  float al = rxy - 1.;
  float across = a * 1.3; // (by angle, so a chunk keeps its width as it flies)
  // (no finer than this: cells a few pixels wide by the ball cut every edge
  // there into a comb)
  float field = inoise(vec2(across * 8., al * 1.2 - t * .06)) * .6 + inoise(vec2(across * 13., al * 2.6 - t * .1) + 7.) * .3 + .05;
  return field - .34 - .4 * smoothstep(.04, 1.2, al) - .6 * (1. - sect) + .05 / rxy;
}

// Half the sheet's thickness at rxy.
float sgInkThick(float rxy) {
  return .03 + .22 * (1. - smoothstep(0., 1.1, rxy - 1.));
}

float sgInk(vec3 p, float t) {
  float rxy = length(p.xy);
  float a = sgAngle(p.xy);
  float ad = max(1.6 - a, a - 3.9);
  float bound = max(max(rxy - 2.6, .85 - rxy), max(ad > 0. ? rxy * sin(min(ad, 1.5)) : 0., abs(p.z + .05) - .3));
  if (bound > .06) return bound;
  return max(max(-sgInkField(rxy, a, t) * rxy / 16., abs(p.z + .05) - sgInkThick(rxy)), bound);
}

// The scene in ball radii: x = distance, y = what was hit (0 skin, 1 a
// strip's cut edge, 2 the core, 3 the drip, 4 the ink).
// The drip: a neck from the underside thinning to a strand, a drop swelling
// at its end until it lets go and falls; then the strand springs back up and
// a new drop beads, ending the cycle where it began. Its shape this frame,
// worked out once a pixel (sgDripAt) rather than at every step of the march.
const vec3 SG_DRIP_A = vec3(.06, -.93, .2);
vec3 sgDripB;
float sgDripBead, sgDropY;

void sgDripAt(float t) {
  float ph = fract(t / 6.);
  float swell = smoothstep(0., .8, ph) * (1. - smoothstep(.85, 1., ph));
  sgDripBead = ph < .85 ? .04 + .035 * smoothstep(0., .8, ph) : .04 * smoothstep(.85, 1., ph);
  sgDripB = SG_DRIP_A + vec3(.02, -.26 - .22 * swell, 0.);
  // the drop that let go, falling clear of the picture before the next
  // (none while the drop still hangs)
  float fall = max(ph - .85, 0.) / .15;
  sgDropY = fall > 0. ? -1.44 - fall * fall * 3.2 : 1e3;
}

// How far the march may step from the last point sgMap looked at: its
// distance, but measured truly over the ball's plain outside, where sgMap's
// own (halved, for the funnel) would crawl. The shading keeps sgMap's.
float sgStep;

vec2 sgMap(vec3 p, float t) {
  float r = length(p);
  // the skin, a shell sinking into the funnel at the front
  vec3 pn = p / r;
  float th = acos(clamp(dot(pn, SG_AX), -1., 1.));
  float shell = (abs(r - sgFunnel(th)) - .09) * .5;
  // cut into three strips spiralling down the funnel; the gaps close up over
  // the back so the hollow inside stays dark
  // (the gaps taper out to a sliver: closing them short leaves a blunt end)
  // (well clear of the skin the strips are never nearer than it, so the march
  // steps by the skin alone there and skips the spiral's sums)
  float strips = shell, cut = -1.;
  // (outside the ball over its back and sides the skin is a plain sphere)
  float outside = r > 1.09 && th > 1.25 ? 2. : 1.;
  float stripsStep = shell * outside;
  if (shell < .3) {
    vec2 sw = sgSwirlAt(pn, th, t);
    float w = mix(.6, 1.05, smoothstep(.75, 1.75, th));
    float q = fract(sw.x);
    float gd = q > w ? min(q - w, 1. - q) : -min(q, w - q);
    cut = gd * r * max(sin(th), .05) / .64 * .6;
    // the strips' edges rounded like liquid, not cut like blocks; open at the
    // throat onto the core
    strips = max(-sgSmin(-shell, -cut, .035), (.52 - th) * r);
    stripsStep = max(-sgSmin(-stripsStep, -cut, .035), (.52 - th) * r);
  }
  float core = length(p - SG_CORE) - .23;
  // (the drip from afar: past its reach, the distance to a ball round it)
  float drip = length(p - vec3(.07, -1.2, .2)) - .5;
  if (drip < .2) drip = sgSmin(sgRoundCone(p, SG_DRIP_A, sgDripB, .14, .03), length(p - sgDripB - vec3(0., -.03, 0.)) - sgDripBead, .05);
  drip = min(drip, length(p - vec3(.08, sgDropY, .2)) - .075);
  float ink = sgInk(p, t);
  float body = sgSmin(sgSmin(strips, drip, .06), ink, .12);
  sgStep = min(sgSmin(sgSmin(stripsStep, drip, .06), ink, .12), core);
  float m = core < body ? 2. : ink < min(strips, drip) ? 4. : drip < strips ? 3. : cut > shell - .02 ? 1. : 0.;
  return vec2(min(body, core), m);
}

/* The surface's normal at p, from the four corners of a tetrahedron round
   it, and in ao how open the space is a little way out along it. One call
   site for sgMap, in a loop the compiler can't unroll (its start isn't a
   constant): written out, sgMap was copied five more times into the
   program, which made it slow to compile. */
vec3 sgNormal(vec3 p, float t, out float ao) {
  vec3 n = vec3(0.);
  ao = 0.;
  for (int i = min(int(u_time), 0); i < 5; i++) {
    vec3 e = 2. * vec3((((i + 3) >> 1) & 1), ((i >> 1) & 1), (i & 1)) - 1.;
    vec3 q = i < 4 ? p + e * .003 : p + normalize(n) * .14;
    float d = sgMap(q, t).x;
    if (i < 4) n += e * d; else ao = clamp(.3 + 5.5 * d, 0., 1.);
  }
  return normalize(n);
}

// What the glass mirrors: near black below and left, deep cobalt toward the
// glare on the right, the glare itself, a cold light above, magenta below.
vec3 sgEnv(vec3 R, float t) {
  vec3 env = mix(vec3(0., .002, .025), vec3(.015, .1, 1.5), smoothstep(.15, 1.2, R.x * .8 + R.y * .1 - R.z * .25));
  // the tunnel's light smeared across the glass: soft patches, and long
  // bright streaks lying across it like studio light strips
  env += vec3(.3, .65, 1.) * pow(inoise(R.xy * 2.5 + vec2(R.z * 1.5 - t * .4, 0.)), 3.) * 1.2 * smoothstep(-.5, .5, R.x + R.y * .2);
  env += vec3(.55, .82, 1.) * pow(inoise(vec2(R.x * 2. - t * .3, R.y * 11. + R.z * 3.)), 5.) * 5. * smoothstep(-.3, .6, R.x + R.y * .3);
  float key = max(dot(R, SG_KEY), 0.);
  env += vec3(.85, .95, 1.) * (pow(key, 7.) * 1.2 + pow(key, 90.) * 6.);
  env += vec3(.55, .78, 1.) * pow(max(dot(R, normalize(vec3(-.15, .9, .4))), 0.), 30.) * 1.6;
  env += vec3(1., .12, .5) * pow(max(dot(R, normalize(vec3(-.45, -.8, .4))), 0.), 8.) * 1.2;
  return env;
}

// The torn ink's colour: near black navy, the glass's reflections dimmed,
// gloss streaked along the throw.
vec3 sgInkColor(vec3 p, vec3 n, vec3 env, float fres, float t) {
  float ia = sgAngle(p.xy);
  float il = length(p.xy);
  vec3 col = vec3(.003, .008, .05) + env * fres * .85;
  return col + vec3(.3, .58, 1.2) * pow(sgThrowNoise(ia * 30., il * 2. - t * .2), 6.) * 2.5 * fres * smoothstep(-.3, .6, dot(n, SG_KEY));
}

// The ball, ray marched: colour and coverage; past the edge, the glow a lens
// would bloom round it.
vec4 sgOrb(vec2 d, float t) {
  vec2 s = d / SG_R;
  float rs = length(s);
  if (rs > 2.7 && (s.y > -1. || abs(s.x) > .6)) return vec4(0.);
  // a ray that can reach nothing (clear of the ball, outside the ink's
  // sector and away from the drip) skips the march: its halo comes straight
  // from the ball's distance
  // (the drip and its strand hang within .3 of the middle, down to 1.6 below
  // it; past that only the falling drop, in its own band)
  float sa = sgAngle(s);
  sgDripAt(t);
  bool dripRay = s.y < -.85 && abs(s.x) < .45 && (rs < 1.4 || abs(s.x - .01) < .3 && (s.y > -1.65 || abs(s.y - sgDropY) < .25));
  if (rs > 1.2 && (sa < 1.5 || sa > 4. || rs > 2.7) && !dripRay) {
    return vec4(vec3(.5, .75, 1.) * exp(-(rs - 1.09) * .5 * 6.) * .55 * smoothstep(1.4, 1., rs), 0.);
  }
  vec3 ro = vec3(s, 3.), rd = vec3(0., 0., -1.);
  // the ball turned a little to its own right (our left), so it is seen
  // slightly from the side rather than square on
  mat2 yaw = rot(SG_YAW);
  ro.xz = yaw * ro.xz;
  rd.xz = yaw * rd.xz;
  vec3 V = -rd;
  // March only through the space the scene fills: the ball inside 1.2 of
  // its middle, the ink in a sheet from .4 in front of the middle to .45
  // behind it, the drip from .5 in front
  float pz = ro.z / -rd.z;
  float z = min(pz - (dripRay ? .5 : .4) / -rd.z, rs < 1.2 ? 3. - sqrt(1.44 - rs * rs) : 1e3);
  float zEnd = pz + (rs < 1.2 ? 1.15 : .45) / -rd.z;
  float near = 1e3, zNear = z, edge = PX * 1.5 / SG_R;
  vec2 h = vec2(1e3, 0.), hNear = h;
  for (int i = 0; i < SG_STEPS; i++) {
    h = sgMap(ro + rd * z, t);
    if (h.x < near) { near = h.x; zNear = z; hNear = h; }
    if (h.x < .0008 || z > zEnd) break;
    z += sgStep;
  }
  // a ray that only grazed an edge is shaded where it came closest, not
  // where it gave up: that point lies on the surface's edge
  z = zNear;
  h = hNear;
  // (only round the ball itself: the ink's loose bounds would spread it)
  vec3 halo = vec3(.5, .75, 1.) * exp(-near * 6.) * .55 * smoothstep(1.4, 1., rs);
  if (h.y > 3.5) {
    // The ink's distance is a loose one, its outline's field scaled by a
    // fixed slope. An edge taken from it comes out soft where the field is
    // shallow and jagged where it is steep, so past the root, where the ink
    // is its own outline, the edge is measured truly: the field over its
    // slope here, taken across half a pixel.
    vec3 pe = ro + rd * z;
    float e = .5 * PX / SG_R;
    float re = length(pe.xy);
    float v0 = sgInkField(re, sgAngle(pe.xy), t);
    vec2 ex = pe.xy + vec2(e, 0.), ey = pe.xy + vec2(0., e);
    vec2 slope = vec2(sgInkField(length(ex), sgAngle(ex), t), sgInkField(length(ey), sgAngle(ey), t)) - v0;
    float wall = -v0 * e / max(length(slope), 1e-6);
    near = mix(near, max(wall, abs(pe.z + .05) - sgInkThick(re)), smoothstep(1.1, 1.25, re));
  }
  float cover = smoothstep(edge, 0., near);
  if (cover <= 0.) return vec4(halo, 0.);
  vec3 p = ro + rd * z;
  float ao;
  vec3 n = sgNormal(p, t, ao);
  vec3 L = SG_CORE - p;
  float ld = length(L);
  L /= ld;
  if (h.y > 1.5 && h.y < 2.5) {
    // the core: a white-hot ball (its glow is added over everything later)
    return vec4(vec3(6.), cover);
  }
  // how close the skin is to where the ink leaves it: there the strips take
  // on the ink's colour, turn to face us as its sheet does (so the ball's
  // edge catches no glancing light), and lose their rim light and the shadow
  // of the crease, so the two meet with no line between them
  // (on the ink itself, only its root right by the ball)
  float join = h.y > 3.5 ? smoothstep(.25, 0., length(p.xy) - 1.) : h.y > 2.5 ? 0. : smoothstep(.22, 0., sgInk(p, t));
  n = normalize(mix(n, V, join * .85));
  // the liquid isn't perfectly smooth: slow ripples break up its reflections
  n = normalize(n + .14 * (vec3(inoise(p.xy * 5. + t * .1), inoise(p.yz * 5. - t * .1), inoise(p.zx * 5.)) - .5));
  vec3 R = reflect(rd, n);
  // what the glass mirrors, worked out once: every surface below reuses it
  vec3 env = sgEnv(R, t);
  float fres = .4 + .6 * pow(1. - max(dot(n, V), 0.), 2.);
  float key = max(dot(n, SG_KEY), 0.);
  vec3 col;
  if (h.y > .5 && h.y < 1.5) {
    // a strip's cut edge, painted: pink where a strip begins, blue where it ends
    vec2 sw = sgSwirl(p, t);
    vec3 paint = fract(sw.x) < .3 ? vec3(1., .1, .7) : vec3(.12, .3, 1.);
    col = paint * (.15 + .6 * key) + env * fres * .25;
    col = mix(col, sgInkColor(p, n, env, fres, t), join);
  } else {
    vec2 sw = sgSwirl(p, t);
    bool outside = length(p) > sgFunnel(sw.y) || h.y > 2.5;
    // the outer skin is cobalt glass; the inside of the hollow is near black
    col = outside ? vec3(.006, .02, .42) * (.03 + .97 * key * key) + env * fres : vec3(.002, .003, .012);
    if (!outside) {
      // inside the hollow: the core's red catches the strips' edges in thin lines
      float q = fract(sw.x);
      float w = mix(.6, 1.05, smoothstep(.75, 1.75, sw.y));
      float rim = exp(-q * 60.) + exp(-abs(w - q) * 60.);
      col += vec3(1., .1, .06) * rim * exp(-(ld - .23) * 2.5) * 1.4;
    }
    if (outside && h.y < 2.5) {
      // wet gloss in strokes running along the strips, brightest where the
      // glass faces the glare
      // (in sw.x around a circle: sw.x jumps by 2 where the angle wraps, so
      // anything not periodic in it would show a seam there)
      vec2 around = vec2(cos(SG_PI * sw.x), sin(SG_PI * sw.x));
      float stroke = pow(inoise(around * 8. + vec2(sw.y * 2.5 - t * .15, 0.)), 6.) * 4. + pow(inoise(around * 20. + vec2(0., sw.y * 6.) + 4.), 9.) * 5.;
      col += vec3(.3, .58, 1.2) * stroke * fres * smoothstep(-.2, .7, dot(n, SG_KEY)) * smoothstep(1.7, 1.1, sw.y);
      // broad bands of paint along each strip's edges: pink where it begins,
      // blue where it ends, fading out over the back
      float q = fract(sw.x);
      float w = mix(.6, 1.05, smoothstep(.75, 1.75, sw.y));
      float front = smoothstep(1.6, 1.1, sw.y);
      float pink = smoothstep(.0, .01, q) * smoothstep(.065, .045, q) * front;
      float blue = smoothstep(w, w - .015, q) * smoothstep(w - .11, w - .07, q) * front;
      // neon: hot at its middle
      float hot = exp(-abs(q - .028) * 90.);
      col = mix(col, vec3(1., .1, .7) * (.9 + .9 * key) + vec3(.9, .45, 1.) * hot * 1.8 + env * fres * .3, pink);
      col = mix(col, vec3(.06, .22, 1.) * (.3 + .8 * key) + env * fres * .3, blue);
    }
    if (h.y > 3.5) {
      // the torn ink: the same liquid, darker where it thins out, with gloss
      // streaked along the throw and embers of the core's red caught in it
      float ia = sgAngle(p.xy);
      float il = length(p.xy);
      col = sgInkColor(p, n, env, fres, t);
      col += vec3(1., .2, .05) * smoothstep(.74, .82, sgThrowNoise(ia * 40., il * 5. - t * .3)) * smoothstep(.3, -.4, p.y) * smoothstep(1.8, 1.05, il) * 1.4;
    } else if (outside && h.y < 2.5) {
      // where a strip runs into the ink it darkens into it, so the two read
      // as one pour of liquid rather than glass meeting a separate sheet
      col = mix(col, sgInkColor(p, n, env, fres, t), join);
    }
  }
  col *= mix(ao, 1., join);
  // the core's light: red, on the walls close to it only
  col += vec3(1., .3, .08) * (.15 + .85 * max(dot(n, L), 0.)) * exp(-(ld - .23) * 22.) * .5;
  // backlight: the tunnel behind wraps a thin rim of light round the edge
  col += vec3(.4, .65, 1.) * pow(1. - abs(dot(n, V)), 6.) * 1.3 * (1. - join);
  return vec4(col, cover);
}

// Drops of ink thrown past the sheets, streaked along the throw.
float sgSpray(vec2 d, float t) {
  vec2 s = d / SG_R;
  float r = length(s);
  if (r < 1.15 || r > 3.2 || s.x > .3 || s.y < -1.) return 0.;
  float aa = PX * 2. / SG_R;
  float a = sgAngle(s);
  float sect = smoothstep(1.75, 2.3, a) * smoothstep(3.75, 3.15, a);
  vec2 cell = vec2(a * 24., r * 6. - t * .3);
  vec2 id = floor(cell);
  vec2 g = fract(cell) - .5 - (vec2(hash(id + 1.), hash(id + 2.)) - .5) * .6;
  float size = .06 + .16 * hash(id + 3.);
  return step(hash(id), .2) * smoothstep(size, size - aa * 6., length(g * vec2(2.4, .6))) * smoothstep(3.2, 1.6, r) * sect;
}

// Red drops falling past the drip.
vec3 sgDrops(vec2 d, float t) {
  vec2 s = d / SG_R;
  vec3 col = vec3(0.);
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float ph = fract(t * (.12 + .04 * fi) + hash(vec2(fi, 31.)));
    vec2 c = vec2(-.35 + .3 * fi + .15 * hash(vec2(fi, 32.)), -1.05 - ph * 1.4);
    float rad = .02 + .02 * hash(vec2(fi, 33.));
    float dd = length((s - c) * vec2(1., .75));
    col += vec3(1., .12, .3) * smoothstep(rad, rad * .6, dd) * smoothstep(0., .1, ph) * smoothstep(1., .8, ph) * 1.4;
  }
  return col;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  vec2 c = vec2(max(min(aspect * .2, aspect * .5 - .45), 0.), .13 + u_scroll) + pointerP() * .025;
  vec2 d = p - c;
  // (once: splitting it red out and blue in cost three tunnels a pixel)
  vec3 col = sgTunnel(d, t);
  col += sgPool(d, t);
  vec4 orb = sgOrb(d, t);
  col = orb.a > 0. ? mix(col, orb.rgb, orb.a) : col + orb.rgb;
  // the spray: the ink's navy, with a glint of the glare
  float spray = sgSpray(d, t);
  col = mix(col, vec3(.01, .025, .11) + vec3(.3, .55, 1.) * .25, spray);
  col += sgDrops(d, t);
  // the core's glow, fitted to the jacket's (measured from its centre, in
  // ball radii): white to .25, peach, orange, red by .31, gone by .41. Each
  // channel falls off at its own rate, set through the tone curve below
  vec2 k = d - SG_CORE.xy * SG_R;
  float e = max(length(k) / SG_R, .2);
  col += vec3(2.2 * exp(-(e - .285) / .032), 2.2 * exp(-(e - .215) / .03), .9 * exp(-(e - .235) / .017));
  // fade to deep blue away from the orb, so the page below stays readable
  col = mix(col, vec3(.01, .02, .07), smoothstep(.25, 1.2, length(d * vec2(.75, 1.))) * .85);
  col = 1. - exp(-col * 1.1);
  // the jacket's colours are saturated: give back what the tone curve took
  return clamp(mix(vec3(dot(col, vec3(.299, .587, .114))), col, 1.3), 0., 1.);
}`),
  // Sketchbook: the Sketch crown's world, white dry brush on near-black paper.
  // Loose swooshes over the hero, a crown doodled inside a scribbled ring, a
  // patch of hatching in a corner, and little brush crosses and dots round the
  // page, one jumping now and then. Every line boils at 8 drawings a second,
  // as hand-drawn animation does.
  sketch: shader(`
const vec3 SK_INK = vec3(.965, .957, .94);

/* The paper moves under the lines 8 times a second: the same seed for a
   whole drawing, a new one for the next. */
vec2 skBoil(vec2 p, float t, float amt) {
  float s = floor(t * 8.);
  vec2 n = vec2(noise(p * 9. + s * 7.1), noise(p * 9. + s * 3.7 + 11.)) - .5;
  n += .5 * (vec2(noise(p * 60. + s * 5.3), noise(p * 60. + s * 2.9 + 4.)) - .5);
  return p + amt * n;
}

/* Dry brush: the stroke's body, eaten by bristle streaks running along it,
   more so as the brush runs dry toward the end (u = 0..1 along). */
float skBrush(float d, float w, float u, float seed) {
  if (w <= 0. || d > w * 1.5) return 0.;
  float x = d / w;
  float rag = .9 + .2 * noise(vec2(u * 14., seed));
  float body = smoothstep(rag, rag * .8, x);
  float streak = fbm(vec2(u * 5. + seed, x * 7. + seed * 1.7));
  float dryness = .2 + .4 * smoothstep(.5, 1., u) + .25 * x;
  return body * smoothstep(dryness, dryness + .1, streak + .2);
}

float skSeg(vec2 p, vec2 a, vec2 b, out float h) {
  vec2 pa = p - a, ba = b - a;
  h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
  return length(pa - ba * h);
}

/* A swoosh along y = c.y + a sin(k x + ph) between x0 and x1, pressing
   harder early and lifting off dry at the end. */
float skSwoosh(vec2 p, float x0, float x1, float cy, float a, float k, float ph, float w, float seed) {
  float u = (p.x - x0) / (x1 - x0);
  if (u < 0. || u > 1.) return 0.;
  float y = cy + a * sin(k * p.x + ph);
  float dy = a * k * cos(k * p.x + ph);
  float d = abs(p.y - y) / sqrt(1. + dy * dy);
  float press = smoothstep(0., .08, u) * mix(1., .35, smoothstep(.55, 1., u));
  return skBrush(d, w * press, u, seed);
}

/* A scribbled ring: three loose passes round an ellipse, none quite closing. */
float skRing(vec2 p, vec2 c, vec2 r, float w, float seed) {
  float v = 0.;
  vec2 q = (p - c) / r;
  float ang = atan(q.y, q.x);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float wob = 1. + .07 * sin(ang * 2. + fi * 2.1 + seed) + .03 * sin(ang * 5. + fi);
    float d = abs(length(q) - wob) * min(r.x, r.y);
    float u = fract((ang + 3.14159) / 6.28318 + fi * .31 + seed * .1);
    float lift = smoothstep(0., .05, u) * smoothstep(1., .85, u);
    v = max(v, skBrush(d, w * lift * (1. - fi * .25), u, seed + fi * 3.));
  }
  return v;
}

/* The crown, doodled: a band and five points in one zigzag. */
float skCrown(vec2 p, vec2 c, float s, float w, float seed) {
  vec2 P[7] = vec2[7](vec2(-.95, -.45), vec2(-1.1, .75), vec2(-.48, .05), vec2(0., 1.), vec2(.48, .05), vec2(1.1, .75), vec2(.95, -.45));
  float v = 0., h;
  for (int i = 0; i < 6; i++) {
    float d = skSeg((p - c) / s, P[i], P[i + 1], h) * s;
    v = max(v, skBrush(d, w, (float(i) + h) / 6., seed + float(i)));
  }
  float d = skSeg((p - c) / s, vec2(-1.02, -.45), vec2(1.06, -.47), h) * s;
  return max(v, skBrush(d, w * 1.15, h, seed + 9.));
}

/* A little brush cross: two quick strokes, the second a touch shorter. */
float skCross(vec2 p, vec2 c, float r, float w, float seed) {
  float h, v;
  vec2 a = vec2(r, r * (.85 + .3 * hash(vec2(seed, 1.))));
  float d = skSeg(p, c - a, c + a, h);
  v = skBrush(d, w, h, seed);
  vec2 b2 = vec2(r * .85, -r * (.9 + .2 * hash(vec2(seed, 2.))));
  d = skSeg(p, c - b2, c + b2, h);
  return max(v, skBrush(d, w * .9, h, seed + 1.));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  // paper: near black, a fibre grain, a little lighter where the light falls
  vec3 col = vec3(.047, .043, .059);
  col += vec3(.014) * (fbm(p * vec2(260., 45.)) - .5);
  col += vec3(.016, .015, .018) * exp(-length(p - vec2(-.2 * aspect, .45)) * 1.6);
  vec2 h = vec2(p.x, p.y - u_scroll);
  vec2 b = skBoil(h, t, .007);
  float ink = 0.;
  // two swooshes over the hero and an underline below it
  ink = max(ink, skSwoosh(b, aspect * .04, aspect * .48, .37, .03, 4.2, .6, .022, 1.));
  ink = max(ink, skSwoosh(b, aspect * .14, aspect * .45, .3, .018, 6.1, 2.2, .012, 4.));
  ink = max(ink, skSwoosh(b, -aspect * .47, -aspect * .1, -.1, .012, 7.3, 1.1, .011, 7.) * .8);
  // a crown doodled inside a scribbled ring on the right
  vec2 rc = vec2(aspect * .34, .1);
  ink = max(ink, skRing(b, rc, vec2(.15, .1), .009, 2.));
  ink = max(ink, skCrown(b, rc - vec2(0., .006), .062, .0072, 5.));
  // hatching in the lower right: short parallel strokes, each its own length
  vec2 hq = rot(.75) * (b - vec2(aspect * .5, -.5)) * vec2(85., 9.);
  float line = floor(hq.x);
  float seg = fract(hq.y + hash(vec2(line, 1.)) * 3.);
  float hatch = skBrush(abs(fract(hq.x) - .5) / 85., .0016, seg, line) * step(.25, seg) * step(seg, .9);
  float corner = smoothstep(.0, .3, b.x - aspect * .18) * smoothstep(-.05, -.4, b.y);
  corner *= step(.42, noise(vec2(line * .3, 2.)) + corner * .3);
  ink = max(ink, hatch * corner * .7);
  // crosses and dots round the page; each jumps once a cycle
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    vec2 c = vec2((hash(vec2(fi, 1.)) - .5) * aspect * .95, mix(-.4, .46, hash(vec2(fi, 2.))));
    float k = fract(t / 7. + hash(vec2(fi, 3.)));
    float jump = smoothstep(0., .03, k) * smoothstep(.12, .04, k);
    c.y += .012 * jump;
    if (hash(vec2(fi, 5.)) < .6) ink = max(ink, skCross(b, c, .011 + .006 * hash(vec2(fi, 4.)), .0045, fi + 9.));
    else ink = max(ink, smoothstep(.0075, .0055, length(b - c)) * .9);
  }
  // the pointer carries a small cross
  ink = max(ink, skCross(skBoil(p, t, .004), pointerP(), .01, .0035, 21.) * .6);
  return mix(col, SK_INK, clamp(ink, 0., 1.) * .93);
}`),
  // Red tree: a tree of flat blocks on a mound in still dark water, a nod to
  // the blocky red trees of a certain dark world: a compact crimson and
  // magenta crown on a short dark trunk, mirrored below in broken rows, more
  // of them small and dim far off. Drawn on a coarse pixel grid.
  // No sprite.
  redtree: shader(`
/* Red tree: a tree of flat blocks standing on a mound in still dark water,
   a nod to the blocky red trees of a certain dark world. A compact crown of
   big blocks, crimson where the light reaches and magenta in its own shade,
   on a short dark trunk that leans a little; the water holds it upside down
   in broken rows; more of them stand far off on mounds of their own. Drawn on
   a coarse pixel grid like a sprite: the blocks shift a cell or two as the
   wind passes through, further in a gust, and part round the pointer; leaves
   come down to lie on the mound or float off, and bits are carried away
   across the dark. The blocks and the trunk's limbs are one
   call each (no tables). */
const vec3 RT_ROSE = vec3(1., .26, .36);
const float RT_WL = -9.;   // the waterline, in a tree's own cells
const float RT_HZ = 60.;   // the horizon, in the near tree's cells

/* How high the mound a tree stands on is at x. */
float rtMound(float x) {
  float d = (x - 4.) / 46.;
  return 3. - 12. * d * d;
}

/* One block of the crown at cell c: r is its corner and size in cells, w the
   wind (time, gust) and the pointer's cell. Sets k to its layer and which
   row of it this is. Its corners are knocked off.
   The wind crosses the crown as one slow wave, so neighbours move together:
   the top blocks give a cell either way, those by the trunk stay put, and a
   gust leans the whole crown downwind, most at the top. Now and then a block's
   downwind end flicks out a cell, as leaves do. */
void rtSlab(vec2 c, vec4 w, vec4 r, int layer, inout float k) {
  float lift = clamp((r.y + r.w * .5 - 30.) / 46., 0., 1.);
  vec2 mid = r.xy + r.zw * .5;
  float wave = sin(w.x * 1.15 - mid.x * .03 - mid.y * .022);
  float dx = lift * (.8 * wave + w.y * (2.4 + .45 * sin(w.x * 6.5 + mid.x * .2)));
  vec2 d = mid - w.zw;
  // the pointer parts them a cell, no more, and not at all where it sits right on one
  dx += 1.5 * (d.x / 14.) * exp(-dot(d, d) / 420.);
  float flick = step(.82, sin(w.x * 2.1 + r.x * 1.7 + r.y * 2.3)) * step(.25, lift);
  vec2 l = c - r.xy - vec2(floor(dx + .5), 0.);
  float wd = r.z + flick;
  if (l.x < 0. || l.y < 0. || l.x >= wd || l.y >= r.w) return;
  bool top = l.y >= r.w - 1., bottom = l.y < 1.;
  if ((l.x < 1. || l.x >= wd - 1.) && (top || bottom)) return;
  k = float(layer) * 4. + (top ? 1. : bottom ? 2. : 0.);
}

/* One limb of the trunk at x: from s.xy to s.zw, as thick as rr at each end.
   Sets side to how far across it x is, -1 (left) to 1 (right). */
void rtLimb(vec2 x, vec4 s, vec2 rr, inout float side) {
  vec2 d = s.zw - s.xy;
  float k = clamp(dot(x - s.xy, d) / dot(d, d), 0., 1.);
  vec2 pq = x - s.xy - d * k;
  float r = mix(rr.x, rr.y, k);
  if (dot(pq, pq) > r * r) return;
  float sd = (pq.x * d.y - pq.y * d.x) / (length(d) * r);
  if (abs(sd) < abs(side)) side = sd;
}

vec3 rtLeaf(float k) {
  int layer = int(k) / 4, row = int(k) - layer * 4;
  vec3 body = layer == 0 ? vec3(.35, .11, .385) : layer == 1 ? vec3(.705, .095, .5) : layer == 2 ? vec3(.885, .14, .25) : vec3(1., .425, .375);
  return row == 1 ? body * 1.16 + .035 : row == 2 ? body * .77 : body;
}

/* The trunk at cell c: dark, its right side catching the crown's light. */
vec4 rtTrunk(vec2 c) {
  if (c.x < -18. || c.x > 34. || c.y < -8. || c.y > 41.) return vec4(0.);
  float side = 9.;
  vec2 x = c + .5;
  rtLimb(x, vec4(0., 0., 2., 8.), vec2(6.4, 5.6), side);
  rtLimb(x, vec4(2., 8., 6., 16.), vec2(5.6, 4.8), side);
  rtLimb(x, vec4(6., 16., 9., 25.), vec2(4.8, 4.2), side);
  rtLimb(x, vec4(9., 25., 18., 38.), vec2(3.4, 2.0), side);
  rtLimb(x, vec4(8., 20., -9., 32.), vec2(3.2, 1.8), side);
  rtLimb(x, vec4(9., 22., 30., 33.), vec2(2.8, 1.6), side);
  rtLimb(x, vec4(0., 3., -13., -2.), vec2(3.4, 1.2), side);
  rtLimb(x, vec4(2., 3., 15., -3.), vec2(3.4, 1.2), side);
  rtLimb(x, vec4(0., 2., -4., -6.), vec2(3.0, 1.2), side);
  rtLimb(x, vec4(3., 2., 8., -6.), vec2(2.6, 1.0), side);
  if (side > 8.) return vec4(0.);
  return vec4(side > .45 ? vec3(.5, .16, .47) : side < -.5 ? vec3(.055, .042, .14) : vec3(.11, .088, .225), 1.);
}

/* The crown at cell c. */
vec4 rtCrown(vec2 c, vec4 w) {
  if (c.x < -43. || c.x > 65. || c.y < 25. || c.y > 87.) return vec4(0.);
  float k = -1.;
  rtSlab(c, w, vec4(-6., 27., 25., 9.), 0, k);
  rtSlab(c, w, vec4(-22., 31., 23., 8.), 0, k);
  rtSlab(c, w, vec4(-16., 33., 22., 8.), 0, k);
  rtSlab(c, w, vec4(-33., 42., 23., 10.), 0, k);
  rtSlab(c, w, vec4(-34., 49., 27., 8.), 0, k);
  rtSlab(c, w, vec4(19., 30., 22., 8.), 1, k);
  rtSlab(c, w, vec4(3., 30., 23., 10.), 1, k);
  rtSlab(c, w, vec4(7., 30., 21., 9.), 1, k);
  rtSlab(c, w, vec4(22., 34., 29., 9.), 1, k);
  rtSlab(c, w, vec4(13., 35., 29., 12.), 1, k);
  rtSlab(c, w, vec4(-24., 40., 37., 11.), 1, k);
  rtSlab(c, w, vec4(-17., 41., 36., 11.), 1, k);
  rtSlab(c, w, vec4(-7., 44., 32., 11.), 1, k);
  rtSlab(c, w, vec4(-7., 45., 43., 13.), 1, k);
  rtSlab(c, w, vec4(-11., 50., 32., 13.), 1, k);
  rtSlab(c, w, vec4(-16., 51., 42., 12.), 1, k);
  rtSlab(c, w, vec4(-27., 54., 35., 12.), 1, k);
  rtSlab(c, w, vec4(36., 44., 19., 10.), 2, k);
  rtSlab(c, w, vec4(14., 50., 32., 10.), 2, k);
  rtSlab(c, w, vec4(6., 51., 28., 11.), 2, k);
  rtSlab(c, w, vec4(15., 52., 28., 10.), 2, k);
  rtSlab(c, w, vec4(11., 57., 37., 12.), 2, k);
  rtSlab(c, w, vec4(27., 59., 29., 8.), 2, k);
  rtSlab(c, w, vec4(-13., 60., 26., 10.), 2, k);
  rtSlab(c, w, vec4(24., 61., 27., 10.), 2, k);
  rtSlab(c, w, vec4(-20., 65., 29., 10.), 2, k);
  rtSlab(c, w, vec4(2., 67., 24., 10.), 2, k);
  rtSlab(c, w, vec4(4., 68., 22., 10.), 2, k);
  rtSlab(c, w, vec4(22., 70., 22., 8.), 2, k);
  rtSlab(c, w, vec4(-5., 74., 27., 8.), 2, k);
  rtSlab(c, w, vec4(25., 75., 16., 10.), 2, k);
  return k < 0. ? vec4(0.) : vec4(rtLeaf(k), 1.);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  float wide = smoothstep(.7, 1.4, aspect);
  // one cell of the grid, in canvas heights: coarser on a narrow screen, so the tree still fits across
  float px = min(1. / 172., aspect / 170.);
  // where the trunk meets the ground; the scene drifts up with the page, slower than it
  vec2 g = vec2(mix(-14. * px, aspect * .2, wide), mix(-.2, -.11, wide));
  vec2 q = vec2(p.x, p.y - u_scroll * .5);
  vec2 c = floor((q - g) / px);
  vec2 ptr = floor((pointerP() + vec2(0., -u_scroll * .5) - g) / px);
  // a gust every 11 s leans the crown over and lets it rock back
  float gk = fract(t / 11. + .3);
  float gust = smoothstep(0., .12, gk) * (1. - smoothstep(.12, .6, gk));
  // the crown moves in frames, six a second, like a sprite
  float tf = floor(t * 6.) / 6.;
  vec4 w = vec4(tf, gust, ptr);

  // night sky over still water, a paler band where they meet
  vec3 col;
  float off = (c.y - RT_HZ) * px;
  if (off >= 0.) {
    col = mix(vec3(.075, .028, .09), vec3(.02, .012, .03), smoothstep(0., .42, off));
    float star = ihash(ivec2(c) + 91);
    if (star > .9984) col += vec3(.5, .36, .6) * (.5 + .5 * sin(t * (.6 + 2. * fract(star * 731.)) + star * 900.));
  } else {
    col = mix(vec3(.06, .024, .075), vec3(.018, .01, .028), smoothstep(0., .5, -off));
    // glints lying on it, sliding slowly
    float glint = ihash(ivec2(int(floor((c.x + t * (1.5 + mod(c.y, 3.))) / 8.)), int(c.y)));
    if (glint > .95 && mod(c.y, 2.) < 1.) col += vec3(.05, .02, .07);
  }
  // a little of the crown's colour hangs in the air round it, and lies on the water under it
  vec2 crown = (c - vec2(14., 52.)) * px;
  col += vec3(.2, .035, .15) * .3 * exp(-length(crown * vec2(.8, 1.)) * 2.4);
  col += RT_ROSE * .09 * exp(-length(crown * vec2(.75, 1.2)) * 5.5);
  vec2 under = (c - vec2(14., RT_WL - 40.)) * px;
  col += RT_ROSE * .045 * exp(-length(under * vec2(.6, 1.3)) * 4.5);

  // which tree this cell belongs to: the near one, or one of those far off,
  // drawn at half or a third the size
  vec2 fc = c;
  float far = 0.;
  if (c.x < -92.) {
    if (c.x > -146.) { fc = (c - vec2(-118., 40.)) * 3.; far = .22; }
    else if (c.x > -232.) { fc = (c - vec2(-186., 14.)) * 2.; far = .36; }
    else { fc = (c - vec2(-268., 46.)) * 3.; far = .18; }
  }
  // below its waterline a tree is seen again upside down, its rows slipping sideways
  float mirror = 1.;
  if (fc.y < RT_WL) {
    float depth = RT_WL - fc.y;
    // (and squashed, as water seen from low down shows it)
    fc = vec2(fc.x + floor(1.7 * sin(depth * .5 + t * 1.4) * min(depth / 8., 1.) + .5), RT_WL + floor(depth * 1.5) - 1.);
    mirror = (mod(c.y, 2.) < 1. ? .55 : .36) * exp(-depth / 60.);
  }
  vec4 obj = vec4(0.);
  // the mound: dark earth, a skin of dull purple grass
  float top = rtMound(fc.x);
  if (fc.y >= RT_WL && fc.y < top) {
    float speck = ihash(ivec2(fc) + 400);
    obj = vec4((fc.y >= top - 2. ? vec3(.43, .19, .46) : fc.y >= top - 4. ? vec3(.3, .13, .34) : vec3(.17, .075, .21)) * (speck > .95 ? 1.2 : speck < .05 ? .82 : 1.), 1.);
  }
  // an egg, left at the foot of the near tree
  vec2 eg = fc - vec2(21., 1.);
  if (far == 0. && eg.x >= 0. && eg.x < 4. && eg.y >= 0. && eg.y < 5. && !((eg.x < 1. || eg.x >= 3.) && (eg.y < 1. || eg.y >= 4.))) {
    obj = vec4(eg.x >= 3. || eg.y < 1. ? vec3(.74, .66, .62) : eg.x == 1. && eg.y == 3. ? vec3(1.) : vec3(.95, .91, .84), 1.);
  }
  vec4 wood = rtTrunk(fc);
  obj = mix(obj, wood, wood.a);
  vec4 leaves = rtCrown(fc, far > 0. ? vec4(tf + far * 40., gust * .7, vec2(1e4)) : w);
  obj = mix(obj, leaves, leaves.a);
  col = mix(col, obj.rgb, obj.a * mirror * (far > 0. ? far : 1.));

  // leaves: some come down to lie on the mound or float off on the water, some are carried away across the dark
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    float period = (i < 7 ? 9. : 15.) + 7. * hash(vec2(fi, 1.));
    float run = t / period + hash(vec2(fi, 2.));
    float k = fract(run), cyc = floor(run);
    vec2 from = vec2(-24. + 80. * hash(vec2(fi, cyc + 3.)), 30. + 46. * hash(vec2(fi, cyc + 5.)));
    vec2 at;
    float lit = 1.;
    bool down = i < 7 && k > .55;
    if (i < 7) {
      // see-sawing down
      float lx = from.x - 34. + 22. * hash(vec2(fi, cyc + 6.));
      float ly = max(RT_WL, floor(rtMound(lx)));
      float kk = min(k / .55, 1.);
      at = mix(from, vec2(lx, ly), kk) + vec2(5. * sin(kk * 9. + fi * 2.) * (1. - kk), 0.);
      if (down && ly <= RT_WL) at.x -= (k - .55) * 30.;
      lit = smoothstep(0., .04, k) * (1. - smoothstep(.9, .97, k));
    } else {
      // away on the wind, dimming as it goes
      at = from + vec2(-k * (230. + 90. * hash(vec2(fi, 8.))), 9. * sin(k * 7. + fi * 3.) - 34. * k + 30. * k * k);
      lit = smoothstep(0., .04, k) * mix(.95, .2, k) * (1. - smoothstep(.9, 1., k));
    }
    vec2 l = c - floor(at);
    // two cells, lying flat or on end as it turns
    bool flat_ = down || mod(floor(t * 2.5 + fi), 2.) < 1.;
    if (l.x >= 0. && l.y >= 0. && l.x < (flat_ ? 2. : 1.) && l.y < (flat_ ? 1. : 2.)) {
      col = mix(col, mod(fi, 3.) < 1. ? vec3(.705, .095, .5) : vec3(.885, .14, .25), lit);
    }
  }

  // a soft vignette keeps the corners quiet under the page
  return col * (1. - .3 * smoothstep(.55, 1.4, length(p * vec2(.75, 1.))));
}
`),
  fireflies: shader(`
// Firefly forest: a blue-hour clearing (our own Blender render) with old
// mossy trees, ferns and grass, a stump and a log in warm pools of light,
// low mist and a gap of sky. Fireflies rise from the grass at real depths,
// hidden behind whatever stands nearer; the pools breathe with their swarms;
// every 5 s a wave of light ripples across the field, then rests.
// u_sprite (2048 x 1760): rows 0-1151 the render, 16:9; rows 1184-1759,
// columns 0-1023 its depth pass at half size (white near, ~3 m; black far,
// ~80 m and the sky; log scale).
uniform sampler2D u_sprite;

const float FF_IA = 16. / 9.;
const vec3 FF_WARM = vec3(1., .86, .5);
const vec3 FF_GLOW = vec3(.78, 1., .32);

/* The render at f (0..1 across it, y up). */
vec3 ffScene(vec2 f, float lod) {
  f = clamp(f, vec2(.001), vec2(.999, .996));
  return textureLod(u_sprite, vec2(f.x, (1. - f.y) * 1152. / 1760.), lod).rgb;
}

/* Its depth at f: 1 near, 0 far. */
float ffDepth(vec2 f, float lod) {
  f = clamp(f, vec2(.004), vec2(.996));
  return textureLod(u_sprite, vec2(f.x * .5, (1184. + (1. - f.y) * 576.) / 1760.), lod).r;
}

/* The wave: 0 at rest, rising as it passes x (0..1 across the field). */
float ffWave(float x, float t) {
  float k = (fract((t - 5.3) / 5.) - x * .3) * 5.;
  return step(0., k) * smoothstep(0., .25, k) * exp(-max(k - .25, 0.) * 1.1);
}

/* A swarm's breathing: slow, never quite out. */
float ffSwarm(float ph, float t) {
  return .5 + .3 * sin(t * .55 + ph) + .2 * sin(t * 1.3 + ph * 2.7);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  // cover-fit, a touch zoomed so it can drift; a phone keeps the stump, its
  // glow and the gap of sky in view
  float s = max(1., aspect / FF_IA) * 1.035;
  float halfW = aspect / (2. * s * FF_IA);
  vec2 sc = vec2(s * FF_IA, s);
  vec2 ctr = vec2(clamp(.6, halfW + .012, 1. - halfW - .012), .5);
  ctr += vec2(.005 * sin(t * .045), .003 * sin(t * .037 + 1.));
  vec2 f0 = p / sc + ctr;
  // parallax: near things shift more than far ones with the pointer and scroll
  vec2 ptr = pointerP();
  vec2 par = ptr * vec2(.005, .004) + vec2(0., min(u_scroll, 1.) * .005);
  float dp = ffDepth(f0, 2.);
  vec2 f = f0 + par * (dp - .4);

  vec3 col = ffScene(f, 0.);
  float dS = ffDepth(f, .5);

  // the warm pools round the stump, the log and the grass on the left breathe
  // with the swarms in them, and swell as the wave passes
  float wave = ffWave(f.x, t);
  vec3 c4 = ffScene(f, 4.);
  float warm = smoothstep(.02, .14, c4.r - c4.b) * smoothstep(.12, .4, dot(c4, vec3(.3, .6, .1)));
  vec2 kA = (f - vec2(.655, .4)) * vec2(1., 1.6), kB = (f - vec2(.77, .37)) * vec2(1., 1.6), kC = (f - vec2(.33, .33)) * vec2(1., 1.6);
  float pulse = ffSwarm(0., t) * exp(-dot(kA, kA) * 60.) + ffSwarm(2.1, t) * exp(-dot(kB, kB) * 60.) + ffSwarm(4.4, t) * exp(-dot(kC, kC) * 60.);
  col *= 1. + warm * (.32 * (pulse - .5) + .22 * wave);

  // low mist drifting through the clearing, never over the near ferns, lit
  // warm near the pools
  float inClr = smoothstep(.12, .3, dS) * smoothstep(.78, .6, dS) * smoothstep(.26, .36, f.y) * smoothstep(.62, .46, f.y);
  float m = .6 * inoise(vec2(f.x * 6. - t * .03, f.y * 16. + t * .008)) + .4 * inoise(vec2(f.x * 13. + t * .02, f.y * 34.));
  vec3 c6 = ffScene(f, 6.);
  vec3 mistCol = vec3(.05, .07, .09) + FF_WARM * max(c6.r - c6.b, 0.) * (1.2 + .8 * pulse);
  col += mistCol * inClr * smoothstep(.38, .85, m) * .7;

  // fireflies, each at its own depth, hidden where something stands nearer:
  // swarms over the pools, others across the field, a few tiny far ones in
  // the trees, and a few drifting right past the eye, out of focus
  for (int i = 0; i < 52; i++) {
    float fi = float(i);
    float h1 = ihash(ivec2(i, 11)), h2 = ihash(ivec2(i, 12)), h3 = ihash(ivec2(i, 13)), h4 = ihash(ivec2(i, 14));
    vec3 home;
    if (i < 11) home = vec3(.655 + (h1 - .5) * .13, .4 + .045 * h2, .48 + .08 * h3);
    else if (i < 17) home = vec3(.77 + (h1 - .5) * .11, .37 + .04 * h2, .53 + .06 * h3);
    else if (i < 23) home = vec3(.33 + (h1 - .5) * .13, .335 + .045 * h2, .64 + .08 * h3);
    else if (i < 38) home = vec3(.22 + .74 * h1, .34 + .17 * h2 * h2, .36 + .24 * h3);
    // a few low among the ferns, close
    else if (i < 42) home = vec3(.15 + .8 * h1, .14 + .14 * h2, .8 + .08 * h3);
    else if (i < 48) home = vec3(.2 + .75 * h1, .47 + .13 * h2, .12 + .14 * h3);
    else home = vec3(.35 + .6 * h1, .3 + .35 * h2, .97);
    bool bokeh = i >= 48;
    // rising slowly from the grass, fading in as it leaves and out up high
    float life = bokeh ? .5 : fract(t / (14. + 10. * h4) + h2 * 3.);
    float rise = bokeh ? 0. : life * (.05 + .07 * h3) * (1.1 - home.z);
    float sp = bokeh ? .35 : 1.;
    vec2 at = home.xy + vec2(.012 * sin(t * (.2 + .1 * h3) * sp + fi * 2.1) + .004 * sin(t * .9 * sp + fi * 5.),
      rise + .006 * sin(t * (.25 + .1 * h4) * sp + fi * 1.3));
    vec2 pos = (at - ctr - par * (home.z - .4)) * sc;
    vec2 d = p - pos;
    // size from the distance (log scale, 3 m to 80 m)
    float meters = 3. * exp((1. - home.z) * 3.28);
    float R = bokeh ? .03 + .015 * h1 : max(.045 / meters * (.75 + .5 * h2), PX * 1.2);
    if (dot(d, d) > R * R * (bokeh ? 1.6 : 30.)) continue;
    float dd = length(d);
    float per = 2.5 + 3. * h4;
    float k = fract(t / per + h1 * 7.) * per;
    float own = smoothstep(0., .3, k) * exp(-max(k - .3, 0.) * 1.2);
    float lb = max(max(own, ffWave(at.x, t)), .12) * smoothstep(0., .12, life) * smoothstep(1., .75, life);
    if (bokeh) {
      // a soft out-of-focus glow, its edge split a touch: warm out, green in
      lb = .55 + .3 * sin(t * .3 + fi * 2.);
      vec3 e = dd / (R * vec3(1.05, 1., .95));
      col += mix(FF_GLOW, FF_WARM, .4) * exp(-e * e * 2.4) * lb * .22;
      continue;
    }
    // hidden behind anything nearer than it, softly so leaf edges do not alias
    float vis = smoothstep(-.06, -.01, home.z - dS);
    float haze = mix(.45, 1., smoothstep(.1, .6, home.z));
    col += vis * haze * lb * (vec3(.95, 1., .62) * smoothstep(R * .8, R * .1, dd) * 1.25 + FF_GLOW * exp(-dd / R * .9) * .45);
  }

  // quiet behind the name and avatar, up on the left
  vec2 ul = (p - vec2(-aspect * .5 + .2, .36)) * vec2(.75, 1.);
  col *= 1. - .35 * exp(-dot(ul, ul) * 4.);
  return col;
}
`),
  crystal: shader(`
// Crystal cave: a composed wall. One big cluster of amethyst points in the
// lower right, the brightest, a few medium ones, small ones receding up
// toward the dark upper left, among rounded, fractured masses of stone and an
// overhang; every cluster grows out of its own mass, and its light spills
// violet over the rock around it. Each point is a hexagonal prism with a pyramid tip: flat
// facets, a frosted smoky base clearing toward the tip, streaks and an
// earlier tip inside, back edges seen through it. A key light drifts and a
// few crystals breathe light; every 6.5 s a band of light crosses the wall,
// catching the facets one after another and leaving glints on the tips.
const float CC_SEG = 1.04719755; // a sixth of a turn: one prism face

// The scene, back to front by z, as two tables (chains of ifs: a constant
// array read by a loop's index is rebuilt on every read by some drivers). A: where the root sits (across the screen,
// -1..1 each way), size in canvas heights, the way the cluster grows. B: z,
// the rock mass's width and height over the size, how much light the
// cluster gives off (0: a bare rock mass). The first is the hero; the
// rest are rock: the floor, deep masses, two clusters hanging from the
// ceiling into the top of the page, and last the two slabs of that ceiling.
const int CC_N = 16;
vec4 ccA(int i) {
  return
    i == 0 ? vec4(.74, -.86, .56, 1.78) : i == 1 ? vec4(.1, -.66, .3, 1.5) : i == 2 ? vec4(.86, .04, .27, 2.05) : i == 3 ? vec4(-.56, -.8, .26, 1.36) :
    i == 4 ? vec4(.44, .3, .17, 1.82) : i == 5 ? vec4(-.14, -.16, .15, 1.45) : i == 6 ? vec4(-.78, -.34, .12, 1.25) : i == 7 ? vec4(.1, .4, .1, 1.7) :
    i == 8 ? vec4(-.4, .1, .085, 1.6) : i == 9 ? vec4(.62, .94, .36, -1.75) : i == 10 ? vec4(-1.02, -1., .5, 1.3) : i == 11 ? vec4(.36, -.22, .36, 1.62) :
    i == 12 ? vec4(-.72, .62, .42, 1.5) : i == 13 ? vec4(.1, .93, .3, -1.48) : i == 14 ? vec4(-.5, .93, .5, -1.5) : vec4(.55, 1.02, .5, -1.66);
}
vec4 ccB(int i) {
  return
    i == 0 ? vec4(10., 1.2, .85, 1.) : i == 1 ? vec4(8., 1.15, .9, .5) : i == 2 ? vec4(7., 1.1, 1.1, .45) : i == 3 ? vec4(7.5, 1.25, 1., .4) :
    i == 4 ? vec4(5., 1.3, 1.1, .28) : i == 5 ? vec4(5.5, 1.4, 1.2, .25) : i == 6 ? vec4(4.5, 1.5, 1.3, .28) : i == 7 ? vec4(4., 1.6, 1.4, .26) :
    i == 8 ? vec4(3.5, 1.7, 1.4, .24) : i == 9 ? vec4(6., 1.6, 1., .8) : i == 10 ? vec4(9., 1.3, 1.2, 0.) : i == 11 ? vec4(3., 1.5, 1.1, 0.) :
    i == 12 ? vec4(2., 1.5, 1.1, 0.) : i == 13 ? vec4(2.5, 1.7, 1., .6) : i == 14 ? vec4(1.2, 2.3, 1., 0.) : vec4(1.4, 2.2, 1., 0.);
}

// where the sweep has reached: 0 at the left edge, 1 at the right, leaning
float ccSweepAt(vec2 x, float aspect) { return (x.x / aspect + .5) * .85 + (x.y + .5) * .15; }

// how far from the dark upper left a point is: 0 there, 1 out at the rim
float ccWall(vec2 x, float aspect) {
  vec2 q = x / vec2(.5 * aspect, .5) - vec2(-.6, .52);
  return smoothstep(.35, 1.75, length(q * vec2(1., 1.05)));
}

// smooth stone: three octaves of integer value noise, each turned its own
// way so no grid shows, fine detail left out
float ccStone(vec2 x) {
  return inoise(x) * .55 + inoise(mat2(.8, -.6, .6, .8) * x * 2.1 + 3.1) * .3
       + inoise(mat2(-.5, -.87, .87, -.5) * x * 4.4 + 7.3) * .15;
}

// dust adrift in the cave, one layer: seen only where it crosses light
float ccMotes(vec2 p, float t, float scale, float seed) {
  vec2 q = p * scale + vec2(t * .03 + seed * 5., t * (.025 + .01 * seed));
  q.x += .3 * sin(q.y * .9 + seed * 3. + t * .07);
  vec2 id = floor(q), f = fract(q) - .5;
  float h = hash(id + seed * 17.);
  if (h > .22) return 0.;
  vec2 d = f - (vec2(hash(id + 1.3), hash(id + 2.7)) - .5) * .6;
  float r = .02 + .05 * pow(hash(id + 4.), 3.) + PX * scale;
  return smoothstep(r, r * .2, length(d)) * (.3 + .7 * hash(id + 6.)) * (.55 + .45 * sin(t * (.5 + 1.5 * hash(id + 8.)) + h * 60.));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  vec2 x = p + vec2(0., u_scroll * .18);
  float wallHere = ccWall(p, aspect);
  // on a narrow screen everything is smaller, so the scene still fits across
  float sz = mix(.62, 1., smoothstep(.5, 1.4, aspect));
  vec2 qs = vec2(.5 * aspect - .02, .5);

  // the key light drifts slowly over the upper right
  float la = .85 + .5 * sin(t * .06) + .2 * sin(t * .023 + 1.);
  vec3 L = normalize(vec3(cos(la) * .42, sin(la) * .42, .9));
  // and a lower key from the same side shapes the facets, one lit, the next dark
  vec3 K = normalize(vec3(cos(la - .25) * .85, sin(la - .25) * .85, .4));

  // stone relief, shared by every mass and the far wall: a smooth height
  // and its slope
  vec2 sq = x * 2.6;
  float r0 = ccStone(sq);
  vec2 rg = vec2(ccStone(sq + vec2(.06, 0.)), ccStone(sq + vec2(0., .06))) - r0;
  vec2 fq = mat2(.6, .8, -.8, .6) * x * 11. + 1.7;
  float fine = inoise(fq);
  vec2 fg = vec2(inoise(fq + vec2(.12, 0.)), inoise(fq + vec2(0., .12))) - fine;
  vec2 rn = rg * 10. + fg * 3.4;

  // the sweep: every 6.5 s a band of light crosses the wall, then rests
  // phased so the reduced-motion still (t = 6.5) holds the band across the right of the wall
  float ph = fract((t + 2.2) / 6.5);
  float sweep = mix(-.3, 1.3, smoothstep(0., .55, ph));
  float band = exp(-pow((sweep - ccSweepAt(p, aspect)) / .09, 2.));

  // the pointer: crystals near it light up from within, as if a lamp passed by
  vec2 hp = p - pointerP();
  float hover = exp(-dot(hp, hp) / .07);

  // walk the scene: the frontmost rock or crystal under x, the light the
  // clusters throw on what is around them, the glints on their tips
  float bestZ = -1., hitD = 9., spark = 0., spZ = 0., glow = 0.;
  bool isRock = false;
  float mD[16];
  vec2 gdir = vec2(0.);
  vec4 F = vec4(0.); // the front crystal's shape: both ends grown, broken, where and how slanted
  vec4 A = vec4(0.), B = vec4(0.);
  vec2 C = vec2(0.), back = vec2(9.), mO = vec2(0., 1.);
  for (int i = 0; i < CC_N; i++) {
    vec4 a = ccA(i), b = ccB(i);
    vec2 root = a.xy * qs;
    float size = a.z * sz;
    vec2 md = vec2(cos(a.w), sin(a.w)), mp = vec2(-md.y, md.x);
    vec2 dr = x - root;
    glow += b.w * exp(-length(dr - md * size * .35) / (size * .9));

    // its rock: a rounded, fractured mass under the root, the root buried
    // a little in it; the stone's own relief bends its outline
    float rxm = size * b.y, rym = size * b.z;
    vec2 mq = dr + md * rym * .92;
    vec2 lq = vec2(dot(mq, mp) / rxm, dot(mq, md) / rym);
    float fi = float(i);
    float an = atan(lq.y, lq.x);
    float bl = length(lq) / (1. + .1 * sin(an * 3. + fi * 1.7) + .05 * sin(an * 5. + fi * 4.1));
    float d = (bl - 1.) * rym + (r0 - .5) * min(rym, .25) * .4 + (abs(fine - .5) - .25) * min(rym, .25) * .32;
    mD[i] = d;
    // the crystals' light falls on the rock from where they stand
    vec2 toC = root + md * size * .35 - x;
    float gl = b.w * exp(-length(toC) / (size * .9));
    gdir += toC / max(length(toC), .001) * gl;
    if (d < PX && b.x + .5 > bestZ) {
      bestZ = b.x + .5;
      isRock = true;
      hitD = d;
      mO = (mp * lq.x * rym / rxm + md * lq.y) / max(bl, .001);
      C = vec2(b.x, smoothstep(.45, 1., bl));
    }

    if (b.w == 0. || dot(dr, dr) > size * size * 1.15) continue;
    // a real cluster: a leader, a second about 1.3x shorter, a couple
    // leaning in across them, the rest fanning out, small ones at the foot;
    // a few lie loose with both ends grown, a few have broken tips
    int nk = i == 0 ? 9 : a.z > .2 ? 6 : 4;
    for (int k = 0; k < 9; k++) {
      if (k >= nk) break;
      float hk = ihash(ivec2(i * 16 + k, 19));
      float h2 = fract(hk * 17.3), h3 = fract(hk * 41.9), h4 = fract(hk * 7.9);
      float id = fract(hk * 5.3 + fi * .37);
      float side = h2 > .5 ? 1. : -1.;
      float fk = float(k);
      float len, ang, ro;
      if (k == 0) { len = size; ang = a.w + (h2 - .5) * .12; ro = 0.; }
      else if (k == 1) { len = size / 1.3; ang = a.w + side * (.22 + .12 * h4); ro = side * .1; }
      else if (k < 4) { len = size * (.45 + .2 * h4); ang = a.w - side * (.18 + .14 * h4); ro = side * (.2 + .1 * h4); }
      else { float sm = (fk - 4.) / max(float(nk) - 4., 1.); len = size * mix(.55, .2, sm) * (.8 + .4 * h4); ang = a.w + side * (.45 + .6 * sm + .25 * h3); ro = side * (.14 + .34 * h4); }
      float dbl = k >= 4 && h3 > .8 ? 1. : 0.;
      float cut = k >= 4 && dbl == 0. && fract(hk * 23.1) > .6 ? 1. : 0.;
      if (dbl > 0.) { ang = a.w + side * (1. + .4 * h4); len = size * (.22 + .12 * h4); }
      vec2 dir = vec2(cos(ang), sin(ang));
      float w = len * (k == 0 ? .12 : .12 + .08 * h3);
      // the roots spread along the rock; a loose one rests on it, lower tip showing
      vec2 dd = dr + dir * len * (dbl > 0. ? -.08 : .06) + mp * ro * size - md * dbl * size * .02;
      float u = dot(dd, dir), v = dot(dd, vec2(-dir.y, dir.x));
      float tl = w * (1.2 + .7 * fract(id * 7.7)), ts = len - tl;
      float wu = w * min(1., (len - u) / tl);
      if (dbl > 0.) wu = min(wu, w * u / tl);
      // a broken tip snaps off on a slant
      float slant = (h3 > .5 ? 1. : -1.) * (.9 + .8 * h4);
      float uc = cut > 0. ? ts - tl * .1 + v * slant : len;
      float e = max(abs(v) - wu, max(-u, u - uc));
      // the small ones at the foot stand nearest, the leaders further back
      float z = b.x + (fract(hk * 91.7) + dbl * 1.2 + (k >= 4 ? 1.5 : k >= 2 ? .8 : 0.)) * .03;
      // a glint on the tip, just after the sweep has passed it
      float ds = sweep - ccSweepAt(x - dd + dir * len * .9, aspect);
      if (h3 > .45 && cut == 0. && ds > 0. && ds < .3) {
        float r = length(dd - dir * len * .9) / (PX * (2.2 + 4. * a.z));
        float sp = smoothstep(0., .02, ds) * exp(-ds * 8.) * smoothstep(.3, .15, ds) * (smoothstep(1., .1, r) + exp(-r * .45) * .35) * b.w;
        if (sp > spark) { spark = sp; spZ = z; }
      }
      if (e < 0. && z <= bestZ && !isRock) back.x = min(back.x, -e);
      if (e < PX && z > bestZ) {
        back.x = min(back.x, max(-hitD, 0.));
        hitD = e;
        isRock = false;
        bestZ = z;
        A = vec4(u, v, w, len);
        B = vec4(dir, fract(hk * 63.1) * CC_SEG, id);
        C = vec2(b.x, b.w);
        F = vec4(dbl, cut, ts - tl * .1, slant);
      }
    }
  }
  glow = min(glow, 2.);
  // whatever is under x sits in the shadow of the rock in front of it
  float shade = 1.;
  for (int i = 0; i < CC_N; i++) {
    float ms = ccA(i).z * sz;
    if (ccB(i).x + .5 > bestZ) shade *= mix(.3, 1., smoothstep(0., .02 * ms + 2. * PX, mD[i])) * mix(.6, 1., smoothstep(0., .16 * ms, mD[i]));
  }

  // a pool of light rests on the hero and wanders a little around it
  vec2 pc = ccA(0).xy * qs + vec2(-.12 + .06 * sin(t * .05), .16 + .05 * cos(t * .041));
  float pool = exp(-length((p - pc) * vec2(.8, 1.)) * 1.8);
  vec3 violet = vec3(.24, .07, .42);

  // the far wall: faint rock everywhere, even in the dark upper left
  vec2 gd2 = gdir / max(length(gdir), .001);
  vec3 wn = normalize(vec3(rn, 1.));
  float litW = max(dot(wn, normalize(K + vec3(0., .3, .5))), 0.);
  vec3 col = vec3(.014, .01, .022) * (.55 + .9 * r0) + vec3(.045, .032, .06) * pow(litW, 4.) * r0;
  col += violet * glow * .07 * (.4 + .6 * r0) * (.5 + .8 * max(dot(wn.xy, gd2), 0.));
  col += vec3(.05, .016, .085) * exp(-length((p - vec2(.42 * aspect, -.38)) * vec2(.7, 1.)) * 2.2);

  if (bestZ > -.5 && isRock) {
    // a rock mass: rounded, turning away at its edge, smooth stone relief,
    // lit mostly by the violet light of the crystals near it and a little
    // by the key; a few druzy points glitter where that light is strong
    vec3 bn = normalize(vec3(mO * C.y * 1.5 + rn, 1.));
    float lit = max(dot(bn, normalize(K + vec3(0., .3, .5))), 0.);
    float spill = .4 + .6 * max(dot(bn.xy, gd2), 0.);
    float tone = .35 + 1.1 * r0 + .5 * (fine - .5);
    vec3 rock = vec3(.014, .01, .02) * tone + vec3(.05, .04, .065) * pow(lit, 3.) * tone;
    rock += violet * glow * pow(spill, 1.5) * .55 * tone;
    rock *= mix(1., .45, smoothstep(.7, 1., C.y) * smoothstep(.2, -.6, mO.y));
    rock += vec3(.62, .48, 1.) * stars(x + 5.1, 110., .12, t * .4) * min(glow, 1.) * spill * .8;
    rock += vec3(.12, .26, .38) * smoothstep(-3. * PX, -.5 * PX, hitD) * smoothstep(.5, .95, mO.y) * pow(lit, 3.) * smoothstep(.45, .7, r0) * (.2 + 1.2 * band);
    rock += vec3(.05, .025, .09) * band * tone * .5 * smoothstep(-.3, .5, mO.y);
    rock *= mix(.55, 1., smoothstep(3., 10., C.x)) * mix(.75, 1.05, pool);
    // the ceiling's lip catches the light of what hangs from it and stands under it
    rock += violet * (.08 + .6 * min(glow, 1.)) * pow(C.y, 2.) * tone * smoothstep(.1, -.5, mO.y);
    col = mix(col, rock, smoothstep(PX, -PX, hitD));
  }

  if (bestZ > -.5 && !isRock) {
    float px = PX;
    float cover = smoothstep(px, -px, hitD);
    float u = A.x, v = A.y, w = A.z, len = A.w;
    vec2 dir = B.xy;
    float phi = B.z, id = B.w;
    vec2 perp = vec2(-dir.y, dir.x);
    float tl = w * (1.2 + .7 * fract(id * 7.7)), ts = len - tl;
    bool tip = u > ts, foot = F.x > 0. && u < tl;
    float wu = w * min(1., (len - u) / tl);
    if (foot) wu = min(wu, w * u / tl);
    float s = clamp(v / wu, -1., 1.);
    float alpha = acos(s);
    float fa = (alpha - phi) / CC_SEG;
    float fi = floor(fa), fr = fa - fi;
    float th = phi + (fi + .5) * CC_SEG;
    vec3 nrm = normalize(vec3(perp * cos(th), max(sin(th), .05)));
    float tb = w / tl;
    if (tip) nrm = normalize(nrm * (.55 + .25 * tb) + vec3(dir, 0.) * .62);
    if (foot) nrm = normalize(nrm * (.55 + .25 * tb) - vec3(dir, 0.) * .62);
    // flat facets: lit as planes, a glint when one turns to the light
    float lam = max(dot(nrm, K), 0.);
    // facets are not quite flat mirrors: the reflection bends a little
    // along each, so a glint slides over it as the light drifts
    float along = u / len;
    vec3 R = reflect(vec3(0., 0., -1.), nrm);
    R = normalize(R + vec3(dir * (along - .6) * .5 + perp * s * .15, 0.));
    float rr = max(dot(R, L), 0.);
    float spec = pow(rr, 40.) + pow(rr, 6.) * .25;
    float bounce = pow(max(dot(R, normalize(vec3(-.5, -.7, .5))), 0.), 5.);
    float fres = pow(1. - nrm.z, 3.);

    // most are amethyst, redder or bluer, richer or paler; one in twenty is teal ice
    float teal = step(.95, id);
    float hue = fract(id * 13.1), sat = .65 + .45 * fract(id * 29.7);
    vec3 deep = mix(mix(vec3(.05, .01, .1), vec3(.032, .012, .11), hue), vec3(.012, .06, .09), teal);
    vec3 mid = mix(mix(vec3(.55, .12, .76), vec3(.34, .16, .88), hue), vec3(.2, .66, .85), teal);
    mid = mix(vec3(dot(mid, vec3(.33))), mid, sat);
    vec3 pale = mix(vec3(.88, .76, 1.), vec3(.68, .96, 1.), teal);
    float lum = (.55 + .65 * fract(id * 5.7)) * (1. + .5 * teal);

    // translucency: smoky and dark at the base, clearing toward a bright tip;
    // light let in by the lit side glows out of the middle, through veils
    float thick = sqrt(1. - s * s);
    float clear = smoothstep(.12, .95, along);
    float lsd = dot(L.xy, perp);
    // streaks run the length of the crystal, the way it grew
    float veil = inoise(vec2(along * 3.4 + id * 17., s * 4.6 + along * 1.5 + id * 31.));
    // the glowing core sways slowly from side to side, so light shifts inside
    float sway = .3 * sin(t * .33 + id * 40.);
    float inner = exp(-pow((s + lsd * .7 + sway) * 1.5, 2.)) * thick * (.35 + 1.3 * veil * veil);
    float tipGlow = smoothstep(.5, 1., along) * (1. - .6 * abs(s));
    vec3 smoke = vec3(.03, .022, .04);
    vec3 cc = mix(smoke, deep, clear) * (.6 + .6 * thick) * (.7 + .6 * veil);
    cc += mid * (inner * (.06 + .4 * clear) + tipGlow * .26) * lum;
    // veils and a phantom: the outline of an earlier tip, grown over
    cc += mix(mid, pale, .5) * smoothstep(.62, .85, veil) * thick * clear * .16 * lum;
    float phl = len * (.1 + .12 * fract(id * 3.3));
    float pw = w * (len - phl - u) / tl;
    float phantom = smoothstep(1.4 * px, 0., abs(abs(v) - pw)) * step(ts - phl, u) * step(0., pw) * step(.5, fract(id * 9.1));
    cc += mix(mid, pale, .5) * phantom * .1 * lum;
    // facets reflect as flat planes, a glint when one turns to the light
    cc += mix(mid, pale, .15) * pow(lam, 2.) * .5 * (.7 + .3 * lum) * (.5 + .5 * clear);
    cc += pale * fres * .06 + pale * spec * 1.1;
    cc += vec3(.1, .4, .5) * bounce * .12 * lum;
    // a few breathe slowly, light swelling and ebbing inside them
    float breathe = step(.65, fract(id * 21.3)) * pow(.5 + .5 * sin(t * .55 + id * 60.), 3.);
    cc += mix(mid, pale, .2) * breathe * (.3 + .7 * thick) * clear * .36 * lum;
    cc += mix(mid, pale, .4) * hover * (.45 + 2.2 * inner + 1.2 * tipGlow) * (.4 + .6 * clear) * (.5 + .5 * lum);
    // the back edges, and any crystal behind, seen through it
    float ink = 0.;
    for (int k = 0; k < 6; k++) {
      float g = phi + float(k) * CC_SEG;
      if (sin(g) < 0.) ink += smoothstep(1.5 * px, 0., abs(s - cos(g)) * wu);
    }
    ink += smoothstep(1.6 * px, 0., abs(back.x - 1.5 * px)) * .8;
    cc += mix(mid, pale, .3) * ink * .1 * (.3 + .7 * clear);
    // facet edges catch the light; the seam where the tip begins
    float ea = min(fr, 1. - fr) * CC_SEG * wu * max(thick, .12);
    float edge = smoothstep(1.3 * px, 0., ea);
    float uc = F.y > 0. ? F.z + v * F.w : len;
    edge = max(edge, smoothstep(1.3 * px, 0., abs(u - ts)) * step(abs(s), .995) * step(u, uc));
    if (F.x > 0.) edge = max(edge, smoothstep(1.3 * px, 0., abs(u - tl)) * step(abs(s), .995));
    // a broken tip: a rough pale fracture across the end
    float brk = smoothstep(2.5 * px, 0., uc - u) * F.y;
    edge = max(edge, brk);
    float sil = smoothstep(1.3 * px, 0., (wu - abs(v)) * .8);
    // a glinting edge splits a little, rose to ice along its length
    vec3 prism = mix(vec3(1., .62, .9), vec3(.62, .88, 1.), smoothstep(.2, .8, fract(along * 1.3 + id * 3.)));
    cc += pale * prism * edge * (.015 + .8 * pow(lam, 4.) + 1.4 * spec) * .55 + mid * sil * .04;

    // the sweep catches each facet in turn, and its light passes through
    // the crystal as a soft glow
    vec2 root = p - dir * u - perp * v;
    vec2 fc = root + dir * (tip ? ts + tl * .3 : ts * .55) + perp * cos(th) * w * .7;
    float sf = ccSweepAt(fc, aspect);
    float face = max(dot(nrm, normalize(vec3(-.3, .3, .9))), 0.);
    float catchL = exp(-pow((sweep - sf) / .06, 2.));
    float through = exp(-pow((sweep - ccSweepAt(root + dir * len * .6, aspect)) / .1, 2.));
    cc *= mix(.42, 1.05, pool);
    cc += mid * through * (.15 + .4 * thick) * clear * lum + mix(mid, pale, .7) * catchL * face * face * 1.05;

    // the root is frosted, rough and milky, clearing as it grows
    float frost = inoise(vec2(u, v) / w * 7. + id * 50.);
    float fAmt = smoothstep(min(.5 * len, 4. * w), .2 * w, u);
    cc = mix(cc, vec3(.085, .07, .115) * (.55 + .9 * frost) * (.45 + .7 * lam) * mix(.42, 1.05, pool), fAmt * .6);
    // it rises out of the rock's shadow; far clusters are dimmer, the hero brightest
    cc *= .3 + .7 * smoothstep(0., min(.2 * len, 1.6 * w), u);
    // each cluster glows from within by how much light it gives: the hero most
    cc += mid * (inner * .8 + tipGlow * .45) * clear * C.y * C.y * lum;
    cc *= mix(.75, 1., smoothstep(3., 10., C.x)) * (.85 + .2 * C.y);
    col = mix(col, cc, cover);
  }

  col *= shade;
  // a glint shows only if nothing stands in front of its tip
  col += vec3(.92, .84, 1.) * min(spark, 1.4) * .8 * step(bestZ, spZ + .001);
  // a faint violet haze in the air around the clusters
  col += violet * glow * .035;
  col += violet * hover * min(glow, 1.) * .14;
  // dust in the air, showing where it drifts through the crystals' light
  col += vec3(.72, .58, 1.) * (ccMotes(x, t, 8., 1.) + .7 * ccMotes(x + 3., t, 15., 2.)) * (.03 + .4 * min(glow, 1.3));

  // the edges fall into shadow, the upper left stays darkest
  vec2 e = (uv - .5) * 2.;
  col *= 1. - .5 * pow(clamp(length(e) * .72, 0., 1.), 2.5);
  col *= .4 + .6 * wallHere;
  return col;
}
`),
  maple: shader(`
// Autumn maple: a forest path in peak autumn, sunbeams slanting in from the
// upper right through warm haze. The forest is a scene built and rendered in
// Blender (u_sprite, maple-built-2.webp: the 2048 x 1152 render on top; below
// it at half size, its depth on the left and on the right a sway mask from
// the same scene, white on the leaves, faint on the maple limbs, black on the
// trunks and the ground). The crowns sway in the wind here, harder in a gust
// every few seconds, and the near ones more; the beams shimmer, and the
// falling leaves are real geometry, drawn over this by profile-theme-maple.ts.
uniform sampler2D u_sprite;

// The depth (x) and sway mask (y) at a point of the render.
vec2 mpLayers(vec2 f) {
  float y = (1184. + (1. - f.y) * 576.) / 1760.;
  return vec2(textureLod(u_sprite, vec2(f.x * .5, y), 1.).r, textureLod(u_sprite, vec2(.5 + f.x * .5, y), 1.).r);
}

// How hard the wind blows: a light breeze, and a gust every 7 s that rises in
// about a second and dies away over two.
float mpGust(float t) {
  float ph = fract(t / 7. + .3);
  return .3 + .7 * smoothstep(0., .14, ph) * smoothstep(.5, .16, ph);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  float sc = min(u_scroll, 3.);
  float narrow = mix(.72, 1., smoothstep(.5, 1.3, aspect));

  // the photo, cover-fitted a touch larger than the screen (a phone shows
  // its middle, where the path glows); it drifts a little, and leans with
  // the page and the pointer
  float ph = max(1., aspect / 1.7778);
  float hw = .5 * aspect / (1.7778 * ph) / 1.05;
  float cx = clamp(.5, hw + .006, 1. - hw - .006);
  vec2 drift = vec2(sin(t * .05) * .004, cos(t * .037) * .003) + vec2(0., sc * .005) + pointerP() * .006;
  vec2 f = clamp(vec2(p.x / (1.7778 * ph), p.y / ph) / 1.05 + vec2(cx, .5) + drift, .001, .999);
  // the wind: each crown leans downwind and springs back as the gusts pass,
  // in slow swells that roll across the scene, with a finer flutter of the
  // leaves on top; the near crowns move the most, the far ones barely
  vec2 lay = mpLayers(f);
  float g = mpGust(t);
  float reach = lay.y * (.25 + .75 * lay.x);
  float swell = inoise(f * vec2(3.2, 2.4) + vec2(-t * .32, t * .05)) - .5;
  float flutter = inoise(f * vec2(26., 20.) + vec2(-t * 1.6, t * .4)) - .5;
  vec2 wind = vec2(g * .55 + swell * (.6 + g) + flutter * .35 * (.4 + g), swell * .25 * (.6 + g) + flutter * .3);
  // The ground, laid out in metres from the depth pass (2 m near to 70 m
  // far, on a log scale): the canopy's moving shadow falls across it, sun
  // spots breaking through the leaves that drift with the swell and slide
  // downwind in a gust, and the near litter stirs as a gust passes.
  float dist = 2. * pow(35., 1. - lay.x);
  float ground = (1. - lay.y) * smoothstep(.62, .44, f.y) * smoothstep(34., 10., dist);
  vec2 gq = vec2((f.x - .5) * 1.15 * dist, dist * 1.6);
  float stir = inoise(gq * 2.2 + vec2(-t * 1.1, t * .3)) - .5;
  f += ground * smoothstep(9., 3., dist) * g * stir * vec2(.0014, .0005);
  f = clamp(f - wind * reach * .003, .001, .999);
  // the render fills the top 1152 of the texture's 1760 rows
  vec3 col = texture(u_sprite, vec2(f.x, (1. - f.y) * (1152. / 1760.))).rgb;
  // and the sun flickers through the moving leaves
  col *= 1. + reach * flutter * .16 * (.5 + g);
  vec2 gs = gq * .8 + vec2(-t * .06 - g * .7 + swell * 1.4, t * .025 + swell * .5);
  float spots = smoothstep(.54, .74, inoise(gs) * .62 + inoise(gs * 2.4 + 4.1) * .38);
  col *= 1. + ground * (spots - .3) * .34;
  col += vec3(1., .72, .4) * ground * spots * .05 * (.6 + .4 * g);
  // graded gently golden
  col = mix(vec3(dot(col, vec3(.3, .55, .15))), col, 1.06) * vec3(1.04, 1., .93);

  // the sun above the frame, top right, its beams shimmering down through the haze
  vec2 sun = (vec2(.64, 1.12) - vec2(cx, .5) - drift) * 1.05 * vec2(1.7778 * ph, ph);
  vec2 sd = p - sun;
  float r = length(sd);
  float ray = inoise(sd / max(r, 1e-3) * 5. + vec2(t * .02, -t * .014));
  float rays = smoothstep(.42, .9, ray) * exp(-r * .9) * smoothstep(.3, -.5, sd.y / max(r, 1e-3));
  col += vec3(1., .8, .48) * rays * .12 * (.8 + .2 * sin(t * .31 - .45)) * (1. - col * .5);
  col += vec3(.9, .68, .4) * (inoise(p * 1.3 + vec2(t * .016, t * .005)) - .45) * .05 * exp(-r * 1.2);

  // shade behind the name and avatar, top left; a phone has the name across
  // most of its top, so it is shaded there too
  float ulz = smoothstep(.12, -.32, p.x / aspect) * smoothstep(-.22, .3, p.y);
  col *= (1. - .55 * ulz) * .86;
  col *= 1. - (1. - narrow * narrow) * .6 * smoothstep(.0, .42, p.y);
  return col;
}
`),
  chrome: shader(`
// Liquid chrome: a sheet of mirror-black metal rolling in slow, heavy swells.
// Long studio softboxes trace crisp lines along the crests, a thin film turns
// oil-slick where the surface tips away, and every 5 s a drop lands off-centre
// and one soft ring swells out, bending the reflections, before the sheet rests.
// The lights hang over the lower right, so the upper left stays dark; the
// lights lean after the pointer, and the sheet drifts as the page scrolls.
// No noise lookups: the surface and its slope are a handful of analytic waves.

// The swells: a few long waves with sharpened crests (exp of a sine), summed
// with their slope worked out alongside, so no extra surface evaluations.
vec3 lcSwell(vec2 q, vec2 k, float w, float ph, float a, float t) {
  float th = dot(q, k) + w * t + ph;
  float s = exp(sin(th) - 1.);
  return vec3(s, s * cos(th) * k) * a;
}

// The swells run as long folds across the sheet, their ridges along LC_R.
const vec2 LC_K = vec2(-.42, .91);
const vec2 LC_R = vec2(.91, .42);

// Height in x, slope in yz.
vec3 lcSurface(vec2 p, float t) {
  // a slow, smooth bend of the whole sheet, so the folds curve and never run straight
  vec2 q = p;
  q += .14 * LC_K * sin(dot(p, LC_R) * 2.6 + t * .1 + 1.3) + .05 * LC_R * sin(dot(p, LC_K) * 3.4 - t * .08);
  q += .018 * vec2(sin(q.y * 5.3 - t * .15), sin(q.x * 4.7 + t * .12 + 2.));
  vec3 h = lcSwell(q, rot(.07) * LC_K * 5.1, .3, 0., .18, t);
  h += lcSwell(q, rot(-.06) * LC_K * 7.3, -.24, 1.7, .1, t);
  h += lcSwell(q, rot(.12) * LC_K * 10.9, .37, 4.1, .017, t);
  h += lcSwell(q, rot(-.14) * LC_K * 16.8, -.45, 2.6, .004, t);
  return h;
}

// The drop: every 5 s one soft ring swells out from a point off-centre, gone before the next.
vec2 lcRipple(vec2 p, float t) {
  // timed so the still frame (t = 6.5) catches a late ring, wide and faint
  float k = floor((t + 1.7) / 5.);
  float tau = t + 1.7 - k * 5.;
  float aspect = u_res.x / u_res.y;
  vec2 c = vec2(mix(.1, .5, ihash(ivec2(int(k), 3))) * aspect, mix(-.38, -.05, ihash(ivec2(int(k), 21))));
  vec2 o = p - c;
  float r = length(o) + 1e-4;
  float R = .05 + .17 * tau;
  float d = r - R;
  // one broad, low swell running outward as a ring, with a gentler trough
  // behind it, quickly damped: so wide and soft that its curvature stays well
  // under the folds', and a line it crosses bends smoothly, never kinks
  float w = .18 + .04 * tau;
  float amp = .032 * smoothstep(0., 1.2, tau) * exp(-tau * .5) * smoothstep(4.9, 3.2, tau) / sqrt(1. + r * 2.);
  float x = d / w, y = x + 1.6;
  float dh = amp / w * (-2. * x * exp(-x * x) + .7 * y * exp(-y * y));
  // (and none at the very centre, where the ring's direction is undefined)
  return dh * smoothstep(0., .15, r) * o / r;
}

// A strip of light across x, centred on c with half-width hw, box-filtered
// over the pixel's footprint fw: crisp when it is wide, and a fine line
// thinner than a pixel dims rather than breaking into steps.
float lcStrip(float x, float c, float hw, float fw) {
  return clamp((x - c + hw) / fw + .5, 0., 1.) - clamp((x - c - hw) / fw + .5, 0., 1.);
}

// The studio, seen in direction r from a point at p. x: the key softbox,
// y: the room and a big dim panel, z: the two side strips and the far wall,
// met at steeper angles, where the film shows, w: the glow round the lights.
vec4 lcStudio(vec3 r, vec2 p, float hero) {
  // where the ray meets the ceiling, the lights hung nearer over the lower
  // right and leaning a little after the pointer
  vec2 s = r.xy / max(r.z, .15) - p * .3 - vec2(0., .45) - pointerP() * .12;
  // across and along the folds
  vec2 sk = vec2(dot(s, LC_K), dot(s, LC_R));
  // the pixel's footprint, widened: fwidth is shared by each 2x2 block of
  // pixels, and a bare footprint leaves steps along the steepest edges
  vec2 fw = fwidth(sk) * 1.75 + 1e-4;
  // every light is laid along the folds and fades toward its ends
  float len = smoothstep(1.8, .3, abs(sk.y - .2));
  // the room: black straight overhead, so the flat crests and troughs stay mirror-dark
  // the big soft light the folds' bodies catch: nothing facing straight up,
  // rising across each flank toward the key, so every fold shows its curve
  float body = smoothstep(-.32, .34, sk.x);
  float room = .002 + .15 * body * body * smoothstep(1.05, .6, sk.x) * smoothstep(3., .2, abs(sk.y - .3));
  // and on the far side a dimmer sheen rising toward the far strip, so its line sits on a body too
  float far = smoothstep(-.22, -.79, sk.x);
  room += .15 * far * far * smoothstep(-1.05, -.8, sk.x) * smoothstep(2.2, .4, abs(sk.y - .3));
  // the key: a wide softbox, hot along its far edge and falling away across
  // it, so each crest carries a broad sheet of light with one crisp bright
  // edge; a thin strip beyond it and one on the other side put a fine line
  // down the steeper flanks
  // over the hero fold the key hangs lowest, so that fold catches its hot edge squarely
  float kx = sk.x + .24 * hero;
  float ka = clamp((kx - .32) / .5, 0., 1.);
  float key = lcStrip(kx, .57, .25, fw.x + .008);
  // the softbox's frame bars show as two crisp dark bands across the sheet
  float bars = 1. - .85 * lcStrip(kx, .575, .012, fw.x + .004) - .6 * lcStrip(kx, .47, .008, fw.x + .004);
  // (its near edge has a faint frame, so even a broad, magnified sheet of it keeps a clean outline)
  float a = key * (.1 + .38 * ka * sqrt(ka)) * bars * (.75 + .5 * hero) + .5 * lcStrip(kx, .785, .035, fw.x + .012) + .07 * lcStrip(kx, .335, .01, fw.x + .004);
  // the hot spot: where the hero fold meets the key's hot edge most squarely, a
  // near-white glint and a small soft bloom round it
  float hx = (kx - .79) / .05;
  a += hero * hero * (2.2 * exp(-hx * hx) + .14 * exp(-abs(hx) * .5));
  float b = lcStrip(sk.x, -.8, .028, fw.x + .005);
  float c = lcStrip(sk.x, 1.22, .018, fw.x + .004);
  // the glow just past each light and the key's dim side, where the film's colour shows
  float halo = key * (.08 + .1 * hero) * (1. - ka) + .08 * exp(-abs(kx - .82) * 7.) + .07 * exp(-abs(sk.x - 1.22) * 11.) + .05 * exp(-abs(sk.x + .8) * 11.);
  // and a short one across them, for the odd cross glint
  float d = lcStrip(sk.y, 1.05, .03, fw.y + .005) * smoothstep(.6, .4, abs(sk.x - .1));
  float wall = smoothstep(1.2, 2.2, abs(sk.x)) * smoothstep(4.5, 2.6, abs(sk.x)) * .05;
  // the two side strips and the soft glow round them, met on the steep flanks, where the film shows
  float steep = b * 2.6 + c * 2.4 + (.1 + .08 * hero) * exp(-abs(sk.x - 1.22) * (5. - 2. * hero)) + .06 * exp(-abs(sk.x + .8) * 6.);
  return vec4((a * 6.5 + d * 2.5) * len, room, steep * len + wall, halo * len);
}

// The film's colour at thickness x: violet, teal and gold in turn.
vec3 lcFilm(float x) {
  vec3 w = .5 + .5 * cos(6.2832 * (x - vec3(0., .3333, .6667)));
  w *= w;
  return (vec3(.42, .26, .95) * w.x + vec3(.12, .78, .74) * w.y + vec3(1., .74, .3) * w.z) / (w.x + w.y + w.z);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  // a portrait screen sees the sheet from further back, so it still gets two or three folds
  float zoom = mix(1.55, 1., smoothstep(.6, 1.5, u_res.x / u_res.y));
  vec2 P = p * zoom + vec2(0., u_scroll * .12);
  vec3 h = lcSurface(P, t);
  vec2 g = h.yz + lcRipple(P, t);
  vec3 n = normalize(vec3(-g, 1.));
  vec3 v = normalize(vec3(0., .22, -1.));
  vec3 r = reflect(v, n);
  float cosv = clamp(-dot(v, n), 0., 1.);
  float graze = 1. - cosv;
  // chrome: a high, slightly cool reflectance that climbs toward grazing
  float F = .62 + .38 * pow(graze, 5.);
  // the hero fold: the lights sit nearest over the lower right
  float hero = exp(-dot((uv - vec2(.78, .3)) * vec2(1.3, 1.), (uv - vec2(.78, .3)) * vec2(1.3, 1.)) * 4.5);
  vec4 env = lcStudio(r, P, hero);
  // a thin film over the metal, its thickness drifting with the swells; its
  // colour tints the glow round the lights, and the rest only where it tips away
  vec3 irid = lcFilm(h.x * 4.5 + length(g) * 1.2 + dot(P, LC_R) * .45 + t * .015);
  float sheen = smoothstep(.2, .65, length(g));
  vec3 col = vec3(.95, .97, 1.) * env.x * F;
  col += env.w * F * mix(vec3(.9), irid * 2., .45 + .55 * sheen);
  col += env.y * F * mix(vec3(1.), irid * 1.7, sheen * .7);
  col += env.z * F * mix(vec3(.95, .97, 1.), irid * 1.7, .14 + .46 * sheen);
  // the troughs sit in their own shadow, so the folds read as folds
  col *= mix(.4, 1., smoothstep(.045, .14, h.x));
  // the light falls away from the upper left, where the name sits
  float pool = smoothstep(.06, .95, dot(uv - vec2(.05, .95), normalize(vec2(1., -.8))));
  // a soft shoulder, so the hot lines roll off rather than clip
  col = 1. - exp(-col * 1.05);
  col *= .05 + .95 * pool;
  col *= 1. - .35 * dot(uv - .5, uv - .5);
  return col;
}
`),
  // Aero: Frutiger Aero, up close. Glossy green leaves beaded with water drops
  // against a soft aqua bokeh (our own Blender render, theme-aero/
  // build_aero_macro.py), graded down for the page. Glass bubbles with a
  // soap-film rim (rendered there too) rise at three depths, the far ones
  // passing behind the leaves; light ripples over the leaves as through
  // water; everything shifts with depth under the pointer and on scroll.
  // u_sprite (2048 x 1760): rows 0-1151 the render, 16:9; rows 1184-1759,
  // columns 0-1023 its depth pass at half size (white near, black far);
  // columns 1024-2047 eight bubbles in 256 px cells, 4 x 2, on black.
  aero: shader(`
uniform sampler2D u_sprite;

const float AE_IA = 16. / 9.;

vec3 aeScene(vec2 f, float lod) {
  f = clamp(f, vec2(.001), vec2(.999, .996));
  return textureLod(u_sprite, vec2(f.x, (1. - f.y) * 1152. / 1760.), lod).rgb;
}

float aeDepth(vec2 f, float lod) {
  f = clamp(f, vec2(.004), vec2(.996));
  return textureLod(u_sprite, vec2(f.x * .5, (1184. + (1. - f.y) * 576.) / 1760.), lod).r;
}

/* Bubble k (0..7) at q, the bubble's own disc running -1..1. */
vec3 aeBubble(float k, vec2 q) {
  if (dot(q, q) > 1.) return vec3(0.);
  vec2 c = vec2(mod(k, 4.), floor(k / 4.));
  vec2 g = q * .43 + .5;
  return texture(u_sprite, vec2((1024. + (c.x + g.x) * 256.) / 2048., (1184. + (c.y + 1. - g.y) * 256.) / 1760.)).rgb;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  // cover-fit, a touch zoomed so it can drift
  float s = max(1., aspect / AE_IA) * 1.04;
  float halfW = aspect / (2. * s * AE_IA);
  vec2 sc = vec2(s * AE_IA, s);
  vec2 ctr = vec2(clamp(.55, halfW + .012, 1. - halfW - .012), .5);
  ctr += vec2(.006 * sin(t * .05), .004 * sin(t * .041 + 1.));
  vec2 f0 = p / sc + ctr;
  vec2 par = pointerP() * vec2(.007, .005) + vec2(0., min(u_scroll, 1.) * .008);
  float dp = aeDepth(f0, 2.);
  vec2 f = f0 + par * (dp - .35);
  vec3 col = aeScene(f, 0.);
  float d = aeDepth(f, .5);

  // light rippling over the leaves, as if through water above them
  float leaf = smoothstep(.35, .6, d);
  vec2 cq = f * vec2(9., 5.) + vec2(t * .05, -t * .04);
  float caustic = pow(abs(sin(cq.x + 1.7 * noise(cq * .8 + t * .1)) * sin(cq.y + 1.3 * noise(cq * .7 - t * .08))), 3.);
  col *= 1. + leaf * caustic * .35;

  // down for the page, cooler in the shadows
  col = col * .55;
  col = mix(col, col * vec3(.82, 1., 1.08), .6);

  // Soap bubbles rising at three depths; the far ones pass behind the leaves.
  // Each one wobbles as it rises (its outline squashing and stretching), sways
  // on its own slow path, bends the scene behind it like a lens, and its film
  // colours drift.
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float gs = 3.2 - fl * .9;
    vec2 q = p * gs;
    q.y -= t * (.05 + .035 * fl) + u_scroll * gs * (.1 + .08 * fl);
    vec2 id = floor(q + vec2(0., 0.));
    // sway: each column drifts on its own slow path
    float sway = sin(t * (.35 + .2 * hash(vec2(id.x, fl))) + q.y * 1.1 + hash(vec2(id.x, fl + 9.)) * 6.28) * .07;
    q.x += sway;
    id = floor(q);
    if (hash(id + fl * 31.) < .62) continue;
    vec2 c = id + .5 + (vec2(hash(id + 1.), hash(id + 2.)) - .5) * .4;
    float r = (.11 + .1 * hash(id + 3.)) * (.75 + .25 * fl);
    float ph = hash(id + 6.) * 6.28;
    // the wobble: a squash and stretch that turns slowly, plus a faint ripple of the rim
    float wa = t * (1.1 + .6 * hash(id + 7.)) + ph;
    float sq = .07 * sin(wa) + .03 * sin(wa * 2.3 + 1.);
    float ang = .6 * sin(t * .3 + ph);
    mat2 R = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
    vec2 bq = R * ((q - c) / r);
    bq *= vec2(1. + sq, 1. - sq);
    bq = transpose(R) * bq;
    float a = atan(bq.y, bq.x);
    bq *= 1. + .025 * sin(a * 3. + wa * 1.7) + .015 * sin(a * 5. - wa * 2.1);
    float rr = dot(bq, bq);
    if (rr > 1.) continue;
    bq.x *= hash(id + 5.) < .5 ? 1. : -1.;
    float k = floor(hash(id + 4.) * 8.);
    float layerDepth = .25 + .25 * fl;
    float hidden = l == 0 ? smoothstep(layerDepth, layerDepth + .15, d) : 0.;
    float show = (.55 + .2 * fl) * (1. - hidden);
    // the lens: the scene behind seen slightly magnified and bent toward the rim
    vec2 lensF = f - (bq * r / gs / sc) * (.35 + .5 * rr);
    vec3 behind = aeScene(lensF, 1.5) * .55;
    behind = mix(behind, behind * vec3(.82, 1., 1.08), .6);
    col = mix(col, behind, .5 * (1. - hidden) * smoothstep(1., .85, rr));
    // the film: the rendered bubble, its colours drifting a little
    vec3 b = aeBubble(k, bq);
    vec3 drift = .85 + .3 * cos(6.2832 * (t * .07 + ph * .2 + rr * .6 + vec3(0., .33, .67)));
    col += b * drift * show;
  }

  col *= 1. - .3 * dot(uv - .5, uv - .5);
  return col;
}`),

  // Aero glass: the other half of Frutiger Aero, the desktop itself. Ribbons of
  // light sweep up from the lower left over deep water blue, each a strip of
  // silk that twists (its width swings through zero), lit along one edge with
  // fine threads trailing it; now and then a glint runs a ribbon's length.
  // Glass orbs rise in front at three depths, each magnifying the ribbons
  // behind it, with the gloss cap of the era on top. All drawn here, no sprite.
  aeroglass: shader(`
const vec3 AG_GREEN = vec3(.40, .95, .28);
const vec3 AG_AQUA = vec3(.08, .82, .80);
const vec3 AG_BLUE = vec3(.14, .44, 1.);

/* A ribbon's colour along its length: aqua, turning green, then blue. */
vec3 agHue(float k) {
  float g = .5 + .5 * sin(k);
  float b = .5 + .5 * sin(k * .63 + 2.1);
  return mix(mix(AG_AQUA, AG_GREEN, g * g), AG_BLUE, b * b * .8);
}

/* Ribbon i (0..3) at q, whose x runs along the ribbons. */
vec3 agRibbon(vec2 q, float t, float i) {
  float h1 = ihash(ivec2(int(i), 3)), h2 = ihash(ivec2(int(i), 11)), h3 = ihash(ivec2(int(i), 29));
  float x = q.x;
  // the lit edge: the ribbons fan out to the right
  float lit = (i - 1.5) * (.085 + .11 * (x + .9))
    + .13 * sin(x * (1. + .5 * h1) + t * (.05 + .03 * h2) + h1 * 6.283)
    + .04 * sin(x * 2.9 - t * .07 + h2 * 6.283);
  float d = abs(q.y - lit);
  // nothing of it reaches this far
  if (d > .42) return vec3(0.);
  // the strip hangs off that edge; its width swinging through zero is a twist
  float full = .13 + .15 * h3;
  float w = full * sin(x * (1. + .7 * h2) - t * (.045 + .03 * h1) + h3 * 6.283);
  float aw = max(abs(w), 1e-4);
  float v = (q.y - lit) / (w >= 0. ? aw : -aw);
  vec3 hue = agHue(x * 1.4 + i * 1.9 + t * .04);
  // every other ribbon leans green
  hue = mix(hue, AG_GREEN, mod(i, 2.) * (.4 + .25 * sin(x * .8 + t * .03 + i)));
  // a glint runs the ribbon's length, then it rests
  float gx = mod(t * .11 + i * .61, 2.6) - 1.3;
  float glint = exp(-(x - gx) * (x - gx) * 39.);
  vec3 col = vec3(0.);
  if (v > 0. && v < 1.) {
    float aa = min(1.5 * PX / aw, .5);
    float silk = .72 + .28 * sin(v * 34. + i * 2.) * sin(v * 11. + 1.);
    // narrower is brighter, as the same cloth gathers
    float pinch = sqrt(full / (aw + .3 * full));
    float band = smoothstep(0., aa, v) * pow(1. - v, 1.7) * silk * pinch;
    // its back is bluer and dimmer
    col += (w >= 0. ? hue : mix(hue, AG_BLUE, .6) * .55) * band * (.62 + .4 * glint);
  }
  col += mix(hue, vec3(1.), .55) * exp(-d / (1.3 * PX)) * (.35 + .65 * glint);
  col += hue * exp(-d * 13.) * .1;
  // threads trailing the edge
  float above = q.y - lit;
  if (above > 0. && above < .075) {
    float gap = .014 + .008 * sin(x * 1.9 + i * 3.);
    for (int k = 1; k <= 3; k++) {
      float fk = float(k);
      col += hue * exp(-abs(above - fk * gap) / (1.1 * PX)) * .16 / fk;
    }
  }
  return col;
}

vec3 agScene(vec2 p, float t) {
  // deep water blue, lit from the lower right, a little green in the other corner
  vec3 col = mix(vec3(0., .055, .075), vec3(.004, .018, .034), smoothstep(-.55, .55, p.y));
  vec2 g1 = p - vec2(.42, -.34);
  col += vec3(0., .2, .25) * exp(-dot(g1, g1) * 2.2);
  vec2 g2 = p - vec2(-.5, -.6);
  col += vec3(.035, .12, .02) * exp(-dot(g2, g2) * 3.5);
  vec2 q = rot(.42) * (p - vec2(-.1, -.12));
  q.x += u_scroll * .06;
  vec3 rib = vec3(0.);
  for (int i = 0; i < 4; i++) rib += agRibbon(q, t, float(i));
  col += rib;
  return 1. - exp(-col * 1.2);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 pp = pointerP();
  // The orbs first: which one covers this pixel (the nearest wins), and how
  // far it bends the view, so the scene behind is drawn once, through it.
  vec2 lens = vec2(0.), bn = vec2(0.);
  float ba = 0.;
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float gs = 5.2 - fl * 1.5;
    vec2 q = (p - pp * (.006 + .008 * fl)) * gs + vec2(fl * 17.3, 0.);
    q.x += .06 * sin(q.y * 1.3 + t * .25 + fl * 2.);
    float column = floor(q.x);
    q.y -= (t * (.018 + .012 * fl) * (.7 + .6 * ihash(ivec2(int(column), l + 50))) + u_scroll * (.12 + .1 * fl)) * gs;
    ivec2 id = ivec2(floor(q)) + ivec2(l * 37, 0);
    if (ihash(id) > .17 - .03 * fl) continue;
    float r = mix(.16, .4, pow(ihash(id + ivec2(5, 1)), 2.));
    vec2 c = floor(q) + .5 + (vec2(ihash(id + ivec2(9, 2)), ihash(id + ivec2(3, 7))) - .5) * (1. - 2. * r) * .9;
    vec2 bq = (q - c) / r;
    float rr = dot(bq, bq);
    if (rr >= 1.) continue;
    float rp = r / gs;
    // far ones sit out of focus
    float soft = max(3. * PX / rp, .12 - .06 * fl);
    float edge = smoothstep(1., 1. - soft, rr);
    lens = bq * rp * (.4 * rr - .4) * edge;
    bn = bq;
    ba = edge * (.55 + .2 * fl);
  }
  vec3 col = agScene(p + lens, t);
  if (ba > 0.) {
    float rr = dot(bn, bn);
    // the glass darkens toward its rim, which catches sky above and grass below
    col *= 1. - ba * .2 * smoothstep(.3, 1., rr);
    vec3 rim = mix(vec3(.45, 1., .5), vec3(.55, .85, 1.), smoothstep(-.6, .6, bn.y));
    // brightest where the light comes in and where it leaves
    float lit = .35 + .65 * pow(abs(dot(normalize(bn + 1e-4), normalize(vec2(-.6, .8)))), 2.);
    col += ba * rim * (pow(rr, 3.) * .22 + smoothstep(.86, .97, rr) * .32) * lit;
    // the gloss cap, tipped toward the upper left
    vec2 g = rot(.6) * bn;
    vec2 m = (g - vec2(0., .5)) / vec2(.6, .3);
    float cap = smoothstep(1., .55, length(m)) * (.35 + .65 * smoothstep(-1., 1., m.y));
    col += ba * vec3(.85, 1., 1.) * cap * .38;
    // light gathering on the far side, low
    float bounce = smoothstep(.35, .95, rr) * pow(max(dot(normalize(bn + 1e-4), normalize(vec2(.55, -.83))), 0.), 4.);
    col += ba * vec3(.3, .95, .7) * bounce * .22;
  }
  // darker toward the upper left, where the name sits
  float pool = smoothstep(-.25, .75, dot(uv - vec2(0., 1.), normalize(vec2(1., -.75))));
  col *= .3 + .7 * pool;
  col *= 1. - .3 * dot(uv - .5, uv - .5);
  return col;
}`),

  // Clockwork: worn copper and steel wheels meshed in trains that step one
  // tooth a second, held by bridges, with a balance wheel swinging and foil
  // diamonds drifting through. The viewpoint shifts with the pointer.
  clockwork: shader(`
// Clockwork: inside a big old movement. The wheels, the bridges that hold them
// and the plate behind were modelled in Blender (u_sprite); the wheels turn
// here, one tooth a second, so what is stored for each is its shape, not its
// light. It is matte, worn metal: dirt, rust, scratches and rubbed edges drawn
// on each wheel and turning with it, lit flat, with no shine.
//   sheet, 2048 x 1888: eight cells of 512 on top (red and green the slope,
//   blue the distance to the edge, alpha how open the spot is), then the
//   bridges (1536 x 864) with the plate (512 x 288) at their lower right.
// Wheels are walked front to back and a pixel stops at the first solid one:
// a read or two for each wheel it lies under.
uniform sampler2D u_sprite;
const vec2 CK_SHEET = vec2(2048., 1888.);
const float CK_CAM = 2.6000;

float ckTick, ckBeat;       // teeth turned so far; 1 at each tick, dying away
vec2 ckEye, ckLamp;         // where the viewer stands, how the lamp has moved
vec2 ckP;                   // the pixel on the screen
float ckBlur, ckThick;      // the layer's softness and its wheels' thickness
vec4 ckA; vec3 ckB; float ckGot, ckShade, ckEdge; vec2 ckLocal; int ckKind;

float ckStep(float t) {
  float k = floor(t), x = (t - k) / .32;
  return mod(k, 5040.) + (x >= 1. ? 1. : 1. - cos(x * 4.712) * pow(1. - x, 1.6));
}

// A layer z above the middle one, seen from where the viewer stands.
vec2 ckPlane(float z) { return ckP * (1. - z / CK_CAM) + ckEye * (z / CK_CAM); }

vec4 ckCell(vec2 q, int cell, float lod) {
  vec2 c = vec2(float(cell - cell / 4 * 4), float(cell / 4)) * 512. + 256.;
  return textureLod(u_sprite, (c + clamp(vec2(q.x, -q.y) * 222.6, -250., 250.)) / CK_SHEET, lod);
}

// One wheel: q from its middle, r its radius, a its angle, then cell and metal.
void ckGear(vec2 q, float r, float a, int cell, int metal) {
  if (ckGot > .98) return;
  float reach = r * 1.10 + ckBlur + .03;
  if (dot(q, q) > reach * reach) return;
  float c = cos(a), s = sin(a);
  mat2 turn = mat2(c, -s, s, c);
  float lod = clamp(log2(PX * 222.6 / r * 1.35 + ckBlur * 60.), 0., 2.);
  vec4 tex = ckCell(turn * q / r, cell, lod);
  float px = r * 24. / 222.6;                                // blue's full reach, in screen units
  float sd = (tex.b / tex.a * 2. - 1.) * px;
  float b = max(PX * .75, ckBlur);
  float top = smoothstep(-b, b, sd), all_ = top;
  // where its face misses, its side may still show: the same wheel lower down
  if (top < .98 && ckThick > 0.) {
    vec2 q2 = q + (ckP - ckEye) * (ckThick / CK_CAM);
    vec4 low = ckCell(turn * q2 / r, cell, lod);
    float sl = (low.b / low.a * 2. - 1.) * px;
    all_ = max(top, smoothstep(-b, b, max(sl, (sl + sd) * .5 + length(q2 - q) * .5)));
  }
  if (all_ > .01 && ckGot <= 0.) {
    vec2 n = tex.rg / tex.a * 2. - 1.;
    n *= smoothstep(.012, .05, length(n));                   // flat is flat, whatever 8 bits say
    ckA = vec4(n * turn, (tex.a - .4) / .6, top / all_);     // slopes turned back to the room
    ckB = vec3(q / r, r);
    ckKind = metal; ckEdge = sd; ckLocal = turn * q / r;
  }
  if (all_ > .01) ckGot = max(ckGot, all_);
  // it darkens whatever lies close behind it, holes and teeth included
  ckShade *= 1. - .55 * smoothstep(-px, px * .4, sd) * (1. - all_);
}

const vec2 CK_L = vec2(-.57, .82);

vec3 ckInk(float shade, float layer) {
  vec2 n = ckA.xy, l = ckLocal * ckB.z * 9. + float(ckKind) * 5.;
  float slope = length(n), open = clamp(ckA.z, 0., 1.);
  vec3 tone = ckKind == 0 ? vec3(.40, .175, .100) : ckKind == 1 ? vec3(.285, .265, .245) : ckKind == 2 ? vec3(.105, .082, .098) : vec3(.36, .235, .095);
  float grime = ifbm(l * 1.1), fine = inoise(l * 9.), pit = inoise(l * 31.);
  // old paint of dirt in broad patches, thicker in the corners
  float spk = inoise(l * 17.), dirt = smoothstep(.47, .57, grime * .75 + .20 * fine + .14 * spk + .50 * (1. - open) - .03);
  vec3 col = tone * (.78 + .50 * fine * (1. - dirt));
  col = mix(col, tone * vec3(.46, .40, .46) * (.8 + .4 * spk), dirt * .80);
  col *= 1. - .45 * smoothstep(.70, .80, pit) * smoothstep(.5, .7, fine);                 // pits
  col = mix(col, vec3(.21, .085, .035), smoothstep(.60, .68, inoise(l * 1.9 + 9.) * .8 + spk * .2) * .50);
  // straight scratches, none of them round
  vec2 sc = rot(1.1 + float(ckKind)) * l;
  col += tone * .9 * smoothstep(.80, .90, inoise(vec2(sc.x * 1.1, sc.y * 46.))) * step(.45, inoise(sc * .9 + 4.));
  // flat light: a cut facing the lamp is a step lighter, one facing away a step darker
  float f = dot(n, CK_L);
  col *= 1. + .55 * smoothstep(.25, .45, f) - .62 * smoothstep(.25, .45, -f);
  // edges rubbed back to bare metal, in places
  float rub = smoothstep(.0052, .0016, abs(ckEdge - .0022)) * smoothstep(.42, .60, fine * .6 + grime * .6);
  col = mix(col, tone * 2.1 + .05, rub * .75);
  col = mix(tone * .16, col, ckA.w) * mix(.16, 1., shade) * (.26 + .80 * open);
  return layer < .5 ? col * .16 : layer < 1.5 ? col : layer < 2.5 ? mix(col * .46, vec3(.030, .020, .024), .25) : mix(col * .26, vec3(.026, .018, .022), .5);
}
// A diamond of foil: little squares in two tones, each with a fan of light
// round its own middle. q from its middle, s its half diagonal, k squares a side.
vec4 ckFoil(vec2 q, float s, float k, float turn, float silver, float px) {
  float a = smoothstep(s + px, s - px, abs(q.x) + abs(q.y));
  if (a <= 0.) return vec4(0.);
  vec2 c = (vec2(q.x + q.y, q.x - q.y) / s * .5 + .5) * k, id = floor(c), f = fract(c) - .5;
  float alt = mod(id.x + id.y, 2.);
  float fan = cos(atan(f.y, f.x) + turn + alt * 1.2 + ihash(ivec2(id) + int(k)) * .5);
  fan *= fan; fan *= fan; fan *= fan;
  vec3 tone = silver > .5 ? mix(vec3(.60, .59, .60), vec3(.28, .27, .29), alt) : mix(vec3(.80, .52, .16), vec3(.40, .22, .05), alt);
  vec2 e = .5 - abs(f);
  vec3 col = tone * (.20 + .42 * fan) * (.55 + .45 * smoothstep(0., .07, min(e.x, e.y)));
  return vec4(col, a);
}

// Loose flecks of foil on one layer, tipping over slowly so they thin and flash.
vec4 ckFlecks(vec2 p, float scale, float share, float t, int seed) {
  vec2 q = p * scale + vec2(t * .035, -t * .05) + float(seed) * 17.3, id = floor(q), f = fract(q) - .5;
  ivec2 ii = ivec2(id) + seed * 31;
  float h = ihash(ii);
  if (h > share) return vec4(0.);
  float s = mix(.13, .32, ihash(ii + 11) * ihash(ii + 11));
  f -= (vec2(ihash(ii + 3), ihash(ii + 7)) - .5) * (1. - 2. * s) * .9;
  f.x /= .35 + .65 * abs(cos(t * (.25 + .4 * ihash(ii + 5)) + h * 60.));
  return ckFoil(f, s, s > .22 ? 4. : s > .17 ? 3. : 2., t * .5 + h * 30., step(.5, ihash(ii + 9)), PX * scale);
}

// Thin wires swept round a far-off middle, broken where they turn from the light.
vec3 ckWires(vec2 p, float t) {
  vec2 q = (p - vec2(.05, -.03)) * vec2(.93, 1.);
  float r = length(q);
  if (r < .42 || r > 1.02) return vec3(0.);
  float th = atan(q.y, q.x), x = (r + .012 * sin(th * 2. + .6) + .006 * sin(th * 5. + 2.)) / .0145, k = floor(x), h = ihash(ivec2(int(k), 5));
  if (h > .50) return vec3(0.);
  float w = PX * (.65 + .8 * h) / .0145;
  return mix(vec3(.95, .62, .25), vec3(.75, .72, .68), step(.34, h)) * smoothstep(w * 1.8, w * .5, abs(fract(x) - .5))
    * smoothstep(.40, .78, inoise(vec2(th * 1.6 + h * 40. + t * .03 * (h > .25 ? 1. : -1.), k))) * .6;
}

// Dust hanging in the light: a soft round mote in some cells of a drifting grid.
float ckDust(vec2 p, float scale, float size, float t, int seed) {
  vec2 q = p * scale + vec2(t * .045 + .3 * sin(t * .11 + p.y * 3.), t * .03 + .2 * sin(t * .13 + p.x * 4.)) * (1. + float(seed) * .4), id = floor(q);
  float h = ihash(ivec2(id) + seed * 57);
  if (h > .34) return 0.;
  vec2 f = fract(q) - .5 - (vec2(ihash(ivec2(id) + 3), ihash(ivec2(id) + 9)) - .5) * .7;
  float r = max(size * (.5 + h * 3.), PX * scale * 1.1);
  return smoothstep(r, r * .35, length(f)) * (.35 + .65 * sin(t * (.4 + h * 2.) + h * 50.) * sin(t * .3 + h * 20.));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, wide = smoothstep(.5, 1.2, aspect), sc = min(u_scroll, 4.);
  // a phone stands further back and over to the balance wheel's side
  // and a very wide screen comes closer, so the bridges run off its sides
  float zoom = mix(1.22, 1., wide) * min(1., 2.12 / aspect);
  ckP = p * zoom + vec2(mix(.36, 0., wide), 0.);
  PX *= zoom;
  ckEye = pointerP() * .34 + vec2(.05 * sin(t * .13), .04 * sin(t * .17) - sc * .55);
  ckTick = ckStep(t);
  ckBeat = exp(-fract(t) * 5.5);
  // the lamp swings round slowly, and every reflection in the place slides with it
  float swing = t * .22;
  ckLamp = vec2(.17 * sin(swing) + .05, .13 * cos(swing * .83) - .04) + pointerP() * .05;

  vec3 sum = vec3(0.);
  float through = 1.;                                        // light still to come from further back
  ckShade = 1.;
  vec2 w;

  // out of focus, close to the glass
  w = ckPlane(.42); ckGot = 0.; ckBlur = .016; ckThick = 0.;
  ckGear(w - vec2(-1.0200, -0.5000), 0.5000, 0.2000 + -1. * ckTick * 0.1047, 0, 2);
  ckGear(w - vec2(1.1000, 0.6000), 0.4000, 0.5000 + 1. * ckTick * 0.1745, 2, 2);
  if (ckGot > 0.) { sum += ckInk(1., 0.) * ckGot; through *= 1. - ckGot; }
  ckShade = mix(1., ckShade, .4);

  // the bridges, drawn as they were rendered
  float zb = 0.0750;
  w = ckPlane(zb) / (1. - zb / CK_CAM);
  vec2 bu = vec2(w.x / 2.3, -w.y / (2.3 * .5625)) + .5;
  if (through > .02 && bu.x > .002 && bu.x < .998 && bu.y > .004 && bu.y < .996) {
    float bl = log2(max(1., PX * 1536. / 2.3));
    vec4 br = textureLod(u_sprite, (vec2(0., 1024.) + bu * vec2(1536., 864.)) / CK_SHEET, bl);
    vec3 bc = br.rgb * br.rgb / max(br.a, .004); { float bl_ = dot(bc, vec3(.33)); float red = smoothstep(.10, .25, bc.r - bc.g * 2.2); float gr = ifbm(w * 13.); vec3 bt = w.x > .3 && w.y > .20 ? vec3(.30, .20, .085) : vec3(.21, .195, .185); bc = mix(bt * (.45 + .75 * gr + .25 * inoise(w * 90.)) * (.55 + .5 * smoothstep(.02, .30, bl_)), vec3(.30, .02, .03), red) * br.a; }
    sum += bc * through; through *= 1. - br.a;
    // and the shadow they drop on the wheels
    vec2 su = clamp(bu + vec2(-.0085, -.016), .012, .985);
    ckShade *= 1. - .62 * textureLod(u_sprite, (vec2(0., 1024.) + su * vec2(1536., 864.)) / CK_SHEET, 3.6).a;
  }

  // the balance: it swings there and back every two seconds, its spring breathing with it
  ckBlur = 0.;
  if (through > .02) {
    float th = 2.1 * sin(3.14159 * t);
    w = ckPlane(0.0300) - vec2(0.4350, 0.2550); ckGot = 0.; ckThick = .02;
    ckGear(w, 0.1280, th, 5, 3);
    if (ckGot > 0.) { sum += ckInk(ckShade, 1.) * ckGot * through; through *= 1. - ckGot; }
    ckGot = 0.; ckThick = 0.;
    ckGear(w, 0.1280 * .60, th * .5, 6, 1);
    if (ckGot > 0.) { sum += ckInk(ckShade, 1.) * ckGot * through; through *= 1. - ckGot; }
  }

  // foil lying on the front wheels
  w = ckPlane(.05);
  if (through > .02) {
    float sway = .006 * sin(t * .4);
    vec4 d = ckFoil(w - vec2(-.745, -.345 - sway), .098, 5., -t * .2 + 1., 1., PX), o;
    o = ckFoil(w - vec2(-.86, -.205 + sway), .150, 5., t * .16, 0., PX); d = o.a > d.a ? o : d;
    o = ckFoil(w - vec2(.955, -.21 - sway), .085, 4., t * .22 + 2., 1., PX); d = o.a > d.a ? o : d;
    o = ckFoil(w - vec2(.90, .345 + sway), .060, 4., -t * .25, 0., PX); d = o.a > d.a ? o : d;
    if (d.a <= 0.) d = ckFlecks(w, 5.5, .10, t, 1);
    sum += d.rgb * d.a * through * mix(.45, 1., ckShade); through *= 1. - d.a;
  }

  // the front train, small wheels riding on the arbors of big ones
  if (through > .02) {
    ckGot = 0.; ckThick = .030; w = ckPlane(.035);
  ckGear(w - vec2(-0.6000, 0.0700), 0.1134, 0.1000 + 1. * ckTick * 0.1496, 4, 3);
  ckGear(w - vec2(0.8416, -0.4461), 0.1134, 0.1309 + -1. * ckTick * 0.1496, 4, 3);
  ckGear(w - vec2(0.1926, -0.4612), 0.1080, 1.1137 + 1. * ckTick * 0.1047, 4, 3);
    if (ckGot > 0.) { sum += ckInk(ckShade, 1.) * ckGot * through; through *= 1. - ckGot; }
  }
  if (through > .02) {
    float sh = ckShade;
    ckGot = 0.; ckThick = .042; w = ckPlane(0.);
  ckGear(w - vec2(-0.6000, 0.0700), 0.3150, 0.1000 + 1. * ckTick * 0.1496, 1, 0);
  ckGear(w - vec2(-0.2457, 0.4775), 0.2250, 4.9494 + -1. * ckTick * 0.2094, 3, 1);
  ckGear(w - vec2(-0.3750, -0.3197), 0.1350, 5.5263 + -1. * ckTick * 0.3491, 4, 2);
  ckGear(w - vec2(0.1926, -0.4612), 0.4500, 1.1137 + 1. * ckTick * 0.1047, 0, 1);
  ckGear(w - vec2(-1.1722, 0.1916), 0.2700, 3.0075 + -1. * ckTick * 0.1745, 2, 2);
  ckGear(w - vec2(0.7400, 0.1300), 0.2700, 0.4000 + 1. * ckTick * 0.1745, 2, 1);
  ckGear(w - vec2(0.8416, -0.4461), 0.3150, 0.1309 + -1. * ckTick * 0.1496, 1, 0);
  ckGear(w - vec2(0.5546, 0.5890), 0.2250, 0.5742 + -1. * ckTick * 0.2094, 3, 0);
  ckGear(w - vec2(1.2964, 0.3108), 0.3150, 3.3074 + -1. * ckTick * 0.1496, 1, 2);
    if (ckGot > 0.) { sum += ckInk(sh, 1.) * ckGot * through; through *= 1. - ckGot; }
  }

  // further in the air thickens, warm where the lamp reaches
  vec3 haze = mix(vec3(.010, .006, .009), vec3(.060, .030, .017), exp(-dot(ckP - vec2(-.5, .42), ckP - vec2(-.5, .42)) * 1.7));
  sum += haze * .10 * through;
  if (through > .02) { w = ckPlane(-.07); sum += ckWires(w, t) * through; }
  if (through > .02) {
    float sh = ckShade;
    ckGot = 0.; ckThick = .040; ckBlur = .0012; w = ckPlane(-.13);
  ckGear(w - vec2(-0.2000, 0.3400), 0.2625, 0.0000 + 1. * ckTick * 0.1496, 1, 1);
  ckGear(w - vec2(0.1816, 0.1015), 0.1875, 1.6965 + -1. * ckTick * 0.2094, 3, 0);
  ckGear(w - vec2(0.2404, -0.4579), 0.3750, 0.0419 + 1. * ckTick * 0.1047, 0, 2);
  ckGear(w - vec2(0.4557, 0.2236), 0.1125, 1.2566 + 1. * ckTick * 0.3491, 4, 1);
  ckGear(w - vec2(0.7881, 0.1650), 0.2250, 2.1642 + -1. * ckTick * 0.1745, 2, 3);
  ckGear(w - vec2(-1.0000, -0.3200), 0.2625, 0.0000 + 1. * ckTick * 0.1496, 1, 0);
  ckGear(w - vec2(-0.6454, -0.5970), 0.1875, 1.4451 + -1. * ckTick * 0.2094, 3, 1);
    if (ckGot > 0.) { sum += ckInk(sh, 2.) * ckGot * through; through *= 1. - ckGot; }
  }
  if (through > .02) {
    float sh = ckShade;
    ckGot = 0.; ckThick = 0.; ckBlur = .0055; w = ckPlane(-.36);
  ckGear(w - vec2(0.2200, -0.0400), 0.6900, 0.0000 + 1. * ckTick * 0.1047, 0, 2);
  ckGear(w - vec2(-0.8157, 0.5107), 0.4830, 3.2264 + -1. * ckTick * 0.1496, 1, 2);
  ckGear(w - vec2(1.2286, 0.4090), 0.4140, 4.1713 + -1. * ckTick * 0.1745, 2, 2);
  ckGear(w - vec2(-0.1677, -0.9996), 0.3450, 3.4558 + -1. * ckTick * 0.2094, 3, 2);
    if (ckGot > 0.) { sum += ckInk(sh, 3.) * ckGot * through; through *= 1. - ckGot; }
  }
  if (through > .02) {
    w = ckPlane(-.50) / (1. + .50 / CK_CAM);
    vec2 pu = clamp(vec2(w.x / 2.3, -w.y / (2.3 * .5625)) + .5, .012, .985);
    vec3 pl = textureLod(u_sprite, (vec2(1536., 1536.) + pu * vec2(512., 288.)) / CK_SHEET, 0.).rgb;
    sum += mix(pl * .16 * (.5 + ifbm(w * 7.)) * ckShade, haze, .3) * through;
  }

  // the lamp's beam, falling from the upper left and drifting as it swings, with dust in it
  vec2 bd = normalize(vec2(.80 + .10 * sin(swing), -.60)), bo = ckP - vec2(-.95, .70);
  float along = dot(bo, bd), across = dot(bo, vec2(-bd.y, bd.x));
  float shaft = exp(-pow(across / (.12 + .22 * max(along, 0.)), 2.)) * smoothstep(-.1, .25, along) * exp(-max(along, 0.) * .85);
  shaft *= .72 + .56 * inoise(vec2(across * 9. / (.4 + max(along, 0.)) + t * .05, t * .07));
  float dust = ckDust(ckPlane(.22), 13., .045, t, 1) + ckDust(ckPlane(.50), 6., .050, t, 2) * .55;
  // kept low behind the page's column, so text reads over it
  float room = mix(1., .60, smoothstep(.86, .60, abs(p.x)) * wide) * mix(.56, 1., wide);
  sum *= .86 + .75 * shaft;
  sum += vec3(.9, .55, .30) * shaft * .028 + vec3(1., .8, .6) * max(dust, 0.) * (.03 + .30 * shaft);
  sum *= room * (1. - .42 * smoothstep(.55, 1.25, length(p * vec2(.75, 1.))));
  // a printed, slightly faded picture: lifted plum blacks and grain
  vec3 o = pow(max(sum, 0.), vec3(.56));
  o = mix(vec3(dot(o, vec3(.3, .55, .15))), o, .88) * .94 + vec3(.028, .016, .026);
  return o + (hash(floor(p / PX * .8) + floor(t * 12.)) - .5) * .045;
}`),

  // Matsuri: a lane of festival stalls at night, rows of paper lanterns lighting
  // in turn over wet stone, pinwheels turning at the sides.
  matsuri: shader(`
// Matsuri: a lane of festival stalls at night, striped awnings down both
// sides and rows of paper lanterns strung over wet stone. The street is a
// scene built and rendered in Blender (u_sprite: the 2048 x 1152 picture on
// top; below it at half size, how much of each spot's light comes from each
// of three groups of lantern rows on the left, and distance and sway on the
// right; then four paper pinwheels). Here the lanterns swell and fade row by
// row, so their light runs down the lane and over the stones with it; they
// and the banners sway, and the pinwheels turn in the breeze.
uniform sampler2D u_sprite;
const float MT_H = 1984.;

// A breeze: light, with a gust every nine seconds that dies away slowly.
float mtGust(float t) {
  float ph = fract(t / 9. + .55);
  return .35 + .65 * smoothstep(0., .12, ph) * smoothstep(.62, .16, ph);
}

// One group of rows: up quickly, down slowly, never dark. g is its turn of three.
float mtBeat(float t, float g) {
  float ph = fract(t / 3.6 - g / 3.);
  return .50 + 1.05 * smoothstep(0., .13, ph) * (1. - smoothstep(.10, .78, ph));
}

// A rack of pinwheels: q counts wheels across and up from the first one.
vec4 mtWheels(vec2 f, vec2 o, vec2 sx, vec2 sy, float t, float seed) {
  vec2 d = f - o;
  vec2 q = vec2(d.x * sy.y - d.y * sy.x, sx.x * d.y - sx.y * d.x) / (sx.x * sy.y - sx.y * sy.x);
  vec2 id = floor(q + .5);
  if (id.x < 0. || id.y < 0. || id.x > 2. || id.y > 2.) return vec4(0.);
  vec2 l = (q - id) / .50;
  if (dot(l, l) > .98) return vec4(0.);
  float h = ihash(ivec2(id) + ivec2(int(seed), 7));
  // each one turns at its own pace and quickens in the gust
  float a = (t * (1.1 + 1.3 * h) - 1.9 * cos(6.28318 * (t / 9. + .30 + h * .06))) * (h > .5 ? 1. : -1.) + h * 6.;
  l = rot(a) * l;
  float k = mod(id.x + id.y * 2. + seed, 4.);
  vec2 at = vec2((k + .5 + l.x * .488) * 256., 1728. + 128. - l.y * 125.);
  return textureLod(u_sprite, at / vec2(2048., MT_H), max(0., log2(250. * PX / max(sy.y, 1e-3))));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, sc = min(u_scroll, 3.);
  // the picture, cover-fitted a touch larger than the screen; a phone shows
  // the middle of the lane
  float ph = max(1., aspect / 1.7778);
  vec2 f = vec2(p.x / (1.7778 * ph), p.y / ph) / 1.06 + vec2(.5, .524);   // sat low, clear of the site's bar
  f.y += sc * .010;                                                   // scrolling moves the whole picture as one
  vec2 lean = pointerP() * vec2(.010, .006) + vec2(sin(t * .07) * .0022, 0.);
  vec2 g = clamp(f + lean * .5, .001, .999);
  vec2 lay = textureLod(u_sprite, vec2(.5 + g.x * .5, (1152. + (1. - g.y) * 576.) / MT_H), 3.5).rg;   // soft: a hard edge in it tears the picture
  // near things slide further than far ones as the eye moves
  f = clamp(f + lean * (.55 + .45 * lay.x), .001, .999);           // near things move a little more: enough for depth, not enough to bend them
  // each lantern swings on its own cord, the near ones widest
  float gust = mtGust(t), lane = f.y * 2.4;                     // the rows swing a little out of step; neighbours together
  float swing = sin(t * 1.25 + f.x * 3. + lane * 1.7) * .6 + sin(t * 2.1 + f.x * 5. + lane) * .25 * gust + .35 * gust;
  f.x = clamp(f.x - swing * lay.y * gust * (.0012 + .0030 * lay.x), .001, .999);
  f.y = clamp(f.y - abs(swing) * lay.y * .0006, .001, .999);

  vec3 col = texture(u_sprite, vec2(f.x, (1. - f.y) * 1152. / MT_H)).rgb;
  vec3 share = textureLod(u_sprite, vec2(clamp(f.x, .002, .998) * .5, (1152.5 + (1. - f.y) * 575.) / MT_H), 0.).rgb;
  vec3 beat = vec3(mtBeat(t, 0.), mtBeat(t, 1.), mtBeat(t, 2.));
  // a candle's unsteadiness, a little different in each lantern
  float flick = 1. + .10 * (inoise(vec2(f.x * 22., f.y * 22. + t * 2.6)) - .5) * lay.y;
  float light = max(1. - dot(share, vec3(1.)), 0.) + dot(share, beat) * flick;
  col *= pow(light, .62) * mix(vec3(1.10, .84, .66), vec3(1.), clamp((light - .45) / .55, 0., 1.));   // a low flame burns redder
  // the glow round the lit rows
  col += vec3(.30, .085, .025) * dot(share, beat - .5) * .10 * (1. - lay.x);

  // the pinwheels, lit by the lane
  vec4 w = f.x < .5 ? mtWheels(f, vec2(-0.00053, 0.03834), vec2(0.07350, 0.00000), vec2(0.01075, 0.13543), t, 1.) : mtWheels(f, vec2(0.80918, 0.06855), vec2(0.06428, 0.00000), vec2(-0.00582, 0.11820), t, 2.);
  float lane_light = .50 + .30 * dot(beat, vec3(.45, .35, .20));
  col = col * (1. - w.a) + w.rgb * vec3(1., .86, .74) * lane_light;

  // sparks off a grill, drifting up the lane
  for (int i = 0; i < 2; i++) {
    float fi = float(i), s = 5.5 + fi * 3.5;
    vec2 c = vec2(p.x + .05 * sin(t * .5 + p.y * 4. + fi * 2.), p.y - t * (.050 - .012 * fi)) * s + fi * 5.3;
    ivec2 id = ivec2(floor(c));
    float h = ihash(id + 31 * i);
    if (h < .26) {
      vec2 at = vec2(.25 + .5 * ihash(id + 71), .25 + .5 * ihash(id + 113));
      float r = max(.016, PX * s * .9), dd = length(fract(c) - at);
      float tw = .45 + .55 * sin(t * (1.5 + 3. * h) + h * 50.);
      col += vec3(1., .42, .12) * (smoothstep(r, r * .2, dd) + .16 * smoothstep(r * 6., 0., dd)) * max(tw, 0.) * smoothstep(.52, .1, p.y);
    }
  }

  // shade behind the name and avatar; a phone has them across most of its top
  float narrow = smoothstep(.5, 1.3, aspect);
  float ul = smoothstep(.12, -.22, p.x / aspect) * smoothstep(-.16, .12, p.y);
  col *= 1. - .64 * ul * narrow;
  col *= 1. - (1. - narrow) * .60 * smoothstep(-.10, .22, p.y);
  return col * .90;
}
`),

  // Arcade: an aisle of cabinets in a dark game center, a chart playing on
  // every screen under pulsing neon.
  arcade: shader(`
// Arcade: an aisle of old cabinets in a dark game center, neon chevrons over
// a patterned carpet, and a chart playing on every screen. The room is a
// scene built and rendered in Blender (u_sprite: the 2048 x 1152 picture on
// top; below it at half size, how much of each spot's light comes from each
// of three groups of neon, signs and screens on the left, and distance and a
// screen mask on the right; below that, where on which screen each spot is).
// Here the groups pulse in turn so the light runs down the aisle, and the
// notes fall.
uniform sampler2D u_sprite;
const float AR_H = 2304.;

// One group's light: a kick on its beat, a steady hum between.
float arBeat(float t, float g) {
  float ph = fract(t / 2.4 - g / 3.);
  return .62 + .72 * smoothstep(0., .06, ph) * (1. - smoothstep(.05, .80, ph));
}

// Whether lane l of machine id has a note in row r: sometimes a stair, at times
// a chord, now and then nothing.
float arNote(float r, float l, float id, float lanes) {
  int bar = int(floor(r / 8.)), k = int(id);
  float kind = ihash(ivec2(bar * 3 + 11, k * 7 + 5));
  float at = floor(ihash(ivec2(int(r) + 37, k * 13)) * lanes);
  float run = mod(r + floor(kind * 40.), lanes);
  float on = kind < .55 ? step(abs(run - l), .5) : step(abs(at - l), .5);
  return max(on, step(.80, ihash(ivec2(int(r) * 5 + int(l) + 3, k + 91))) * step(.5, mod(r, 2.)));
}

// A screen at s (0..1 across and up), machine id; fine is how much of it the
// eye can make out, so the far ones settle to a glow instead of shimmering.
vec3 arScreen(vec2 s, float id, float t, float fine) {
  float h = ihash(ivec2(int(id), 17)), lanes = mod(id, 2.) < .5 ? 4. : 7.;
  vec3 tone = h < .34 ? vec3(.25, .62, 1.) : h < .67 ? vec3(1., .30, .62) : vec3(.35, 1., .72);
  vec3 back = mix(vec3(.060, .035, .13), tone * .34, s.y * s.y);
  // the field in the middle, the song's picture as a soft drift behind it
  back += tone * .22 * smoothstep(.35, .75, inoise(s * vec2(3., 2.) + vec2(id * 3.7, t * .25)));
  float hw = lanes > 5. ? .37 : .25, x = (s.x - .5) / (2. * hw) + .5;
  float inside = step(0., x) * step(x, 1.);
  float lane = floor(x * lanes), fx = fract(x * lanes);
  float speed = 3.2 + 1.4 * h, row = (s.y - .16) * 6. + t * speed;
  vec3 col = mix(back, vec3(.022, .020, .050), inside * .84);
  float gap = smoothstep(.0, .07 + .25 * (1. - fine), fx) * smoothstep(1., .93 - .25 * (1. - fine), fx);
  // the notes, white and blue by turns, the middle one amber
  float mid = floor(lanes * .5), odd = mod(lane, 2.);
  vec3 nc = lanes > 5. && lane == mid ? vec3(1., .74, .22) : (lanes > 5. ? odd > .5 : (lane == 1. || lane == 2.)) ? vec3(.30, .72, 1.) : vec3(1., .95, .98);
  float on = arNote(floor(row), lane, id, lanes) * step(.16, s.y);
  float fy = fract(row), edge = .04 + .3 * (1. - fine);
  col += nc * on * inside * gap * smoothstep(.12 - edge, .12 + edge, fy) * smoothstep(.66 + edge, .66 - edge, fy) * 1.25;
  // the keys light as their notes land, and the beam goes up the lane
  float due = t * speed, hit = arNote(floor(due), lane, id, lanes) * exp(-max(fract(due) - .3, 0.) * 5.) * step(.3, fract(due));
  hit = max(hit, arNote(floor(due) - 1., lane, id, lanes) * exp(-(fract(due) + .7) * 5.));
  col += inside * gap * nc * hit * exp(-max(s.y - .16, 0.) * 5.) * step(.16, s.y) * .55;
  col += inside * smoothstep(.022, .0, abs(s.y - .15)) * tone * .9;
  col += inside * gap * step(s.y, .13) * (vec3(.07) + nc * hit * .8);
  // a life bar and a score ticking over
  col += tone * step(abs(s.x - .5 - hw - .03), .010) * step(.16, s.y) * step(s.y, .60 + .25 * sin(t * .4 + id)) * .8;
  vec2 d = (s - vec2(lanes > 5. ? .5 : .875, .90)) / vec2(.11, .05);
  if (abs(d.x) < 1. && abs(d.y) < 1. && fine > .3) {
    vec2 q = vec2((d.x * .5 + .5) * 12., (d.y * .5 + .5) * 5.);
    col += tone * step(.5, ihash(ivec2(floor(q)) + ivec2(int(floor(t * (q.x > 9. ? 8. : q.x > 6. ? 2. : .2))) * 19, int(id)))) * step(mod(q.x, 3.), 2.) * .8 * fine;
  }
  // an old tube: lines, darker corners, a faint roll
  vec2 c = s - .5;
  col *= 1. - .16 * fine * (.5 + .5 * cos(s.y * 377.));
  col *= 1. - 1.1 * dot(c, c);
  return col * (.95 + .05 * sin(t * 9. + id * 2.));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, sc = min(u_scroll, 3.);
  // cover-fitted a touch larger than the screen; a phone shows not the middle
  float ph = max(1., aspect / 1.7778);
  // of the aisle, or rather the near machines down its left side
  float narrow = smoothstep(.5, 1.3, aspect);
  vec2 f = vec2(p.x / (1.7778 * ph), p.y / ph) / 1.06 + vec2(mix(.225, .5, narrow), .5);
  f.y += sc * .010;                                                   // scrolling moves the whole picture as one
  vec2 lean = pointerP() * vec2(.012, .006) + vec2(sin(t * .07) * .0026, 0.);
  vec2 g = clamp(f + lean * .5, .001, .999);
  float near = textureLod(u_sprite, vec2(.5 + g.x * .5, (1152.5 + (1. - g.y) * 575.) / AR_H), 2.).r;
  f = clamp(f + lean * (.55 + .45 * near), .001, .999);             // near things move a little more: enough for depth, not enough to bend them

  vec3 col = texture(u_sprite, vec2(f.x, (1. - f.y) * 1152. / AR_H)).rgb;
  float row = 1152.5 + (1. - f.y) * 575.;
  vec3 share = textureLod(u_sprite, vec2(clamp(f.x, .002, .998) * .5, row / AR_H), 0.).rgb;
  vec3 beat = vec3(arBeat(t, 0.), arBeat(t, 1.), arBeat(t, 2.));
  // one tired tube in the back flickers
  beat.z *= 1. - .35 * step(.86, inoise(vec2(t * 7., 3.))) * step(.6, inoise(vec2(t * .35, 9.)));
  float light = max(1. - dot(share, vec3(1.)), 0.) + dot(share, beat);
  col *= pow(light, .66);

  // the screens
  float mask = textureLod(u_sprite, vec2(.5 + clamp(f.x, .002, .998) * .5, row / AR_H), 0.).g;
  if (mask > .04) {
    vec2 at = vec2(clamp(f.x, .002, .998) * 1024., 576. * 3. + clamp((1. - f.y) * 576., 1., 575.));
    vec3 s = textureLod(u_sprite, at / vec2(2048., AR_H), 0.).rgb;
    float id = floor(texelFetch(u_sprite, ivec2(at), 0).b * 25.5 + .5);
    vec3 pic = arScreen((s.rg - .1) / .8, id, t, smoothstep(.42, .72, near));
    col = mix(col, pic + col * .30, smoothstep(.1, .9, mask));
  }

  // dust in the light of the tubes
  for (int i = 0; i < 2; i++) {
    float s = 7. + 5. * float(i);
    vec2 c = (p + vec2(t * .008, -t * .006 * float(1 + i)) + lean * 2.) * s + float(i) * 4.7;
    ivec2 id = ivec2(floor(c)); float h = ihash(id + 19 * i);
    if (h < .30) {
      float d = length(fract(c) - .25 - .5 * vec2(ihash(id + 71), ihash(id + 113))), r = max(.012, PX * s * .8);
      col += vec3(.62, .55, 1.) * smoothstep(r, 0., d) * (.10 + .16 * sin(t * (.4 + h * 2.) + h * 40.)) * smoothstep(-.25, .3, p.y);
    }
  }

  // shade behind the name and avatar; a phone has them across most of its top
  col *= 1. - .60 * smoothstep(.10, -.20, p.x / aspect) * smoothstep(-.16, .06, p.y) * narrow;
  col *= 1. - (1. - narrow) * .70 * smoothstep(-.10, .12, p.y);
  return col * .95;
}
`),

  // Moonlit falls: the sea pours over a great waterfall into the stars, and a
  // galleon has seen it too late.
  worldedge: shader(`
// Moonlit falls: the water slides over the lip, falls past the rocks and
// comes apart into stars; a galleon has seen it too late. A moon stands
// behind the falls.
// Everything is drawn here but the ship (u_sprite).
uniform sampler2D u_sprite;
const vec2 WE_C = vec2(-210., 500.);        // the middle of the curve the lip follows, from under the eye
const float WE_R = 400., WE_EYE = 34., WE_HALF = .60;
const vec4 WE_SHIP = vec4(0.60990, 0.46019, 0.89323, 0.87407);                 // where the ship sits on the picture
const vec2 WE_MOON = vec2(.300, .047);      // azimuth, elevation
const float WE_MR = .104;

float weS(float a, float b, float x) { return smoothstep(a, b, x); }
float weH(vec2 c) { return ihash(ivec2(floor(c))); }
float weN1(float x, int y) {                                       // inoise along a line: half the work
  float i = floor(x), f = x - i; ivec2 c = ivec2(int(i), y);
  return mix(ihash(c), ihash(c + ivec2(1, 0)), f * f * (3. - 2. * f));
}
vec3 weH3(vec2 c) {                                                // three numbers for a cell, from one hash
  uvec2 q = uvec2(ivec2(floor(c)) + 0x40000000) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; n ^= n >> 15; n *= 2246822519u; n ^= n >> 13;
  return vec3(uvec3(n, n >> 11, n >> 22) & uvec3(2047u, 2047u, 1023u)) / vec3(2047., 2047., 1023.);
}
float weN3(vec2 p) { return inoise(p) * .5 + inoise(p * 2.03 + 7.1) * .27 + inoise(p * 4.12 + 21.5) * .20; }

float weStars(vec2 q, float n, float t) {      // mostly dust, a few that burn
  float v = 0., dim = clamp(.0010 / PX, .25, 1.);          // on few pixels the dust would read as snow
  for (int i = 0; i < 4; i++) {
    vec2 g = q * n, c = floor(g); vec3 h = weH3(c); vec2 f = fract(g) - .5 - (h.xy - .5) * .55;
    float px = n * PX, big = pow(h.x, 9.), d = length(f), r = px * (.55 + 1.5 * big + .5 * h.y);
    float tw = .72 + .28 * sin(t * (.8 + 2. * h.x) + h.y * 40.), on = step(i == 0 ? .55 : .42, h.z);
    v += on * tw * (smoothstep(r + px * .8, r - px * .4, d) * (.30 + .70 * h.y) * mix(dim, 1., big) + big * exp(-d * d / (px * px * 11.)) * .5 * weS(.24, .10, d));
    n *= 1.75; q += 3.7;
  }
  return v;
}

// The night all round: painted once (sky.glsl), with the stars alive in it.
vec3 weNight(vec2 f, vec2 q, float az, float el, float t) {
  vec3 c = textureLod(u_sprite, vec2((f.x + .1) / 1.2, (1.1 - f.y) / 1.2 * 0.716864), 0.).rgb;
  float g = length(vec2(az, el) - WE_MOON);
  float s = weStars(q, 11., t) * (1. - .75 * exp(-g * 6.)) * step(WE_MR, g);
  // behind the clouds that lie along the rim
  s *= 1. - .6 * weS(.020, .06, el) * weS(.150, .085, el) * exp(-g * 2.);
  return c + mix(vec3(.80, .88, 1.), vec3(1., .86, .74), weH(floor(q * 11.))) * s;
}

vec3 weSea(vec2 P, float D, float az, float t) {
  vec2 k = P - WE_C; float r = length(k), th = atan(k.y, k.x), e = WE_R - r, s = th * WE_R;
  float far = weS(140., 700., D);
  // swells drawn out by the pull of the edge
  float pull = exp(-e / 34.);
  vec2 a = P * vec2(.034, .085) + vec2(t * .05, -t * .02), b = P * vec2(.10, .27) + vec2(-t * .09, t * .05), c = P * vec2(.28, .80) + vec2(t * .16, -t * .10);
  float n = inoise(a) * .50 + inoise(b) * mix(.32, .20, far) + inoise(c) * mix(.20, .02, weS(120., 330., D));
  n += .10 * far * (.5 - inoise(b * .4));
  float run = inoise(vec2(s * .30, e * .050 + t * .55)) * .6 + inoise(vec2(s * .85, e * .11 + t * 1.1)) * .26 + inoise(vec2(s * 2.2, e * .20 + t * 1.7)) * .14;
  n = mix(n, run, weS(.12, .75, pull));
  vec3 deep = mix(vec3(.018, .090, .160), vec3(.050, .100, .215), far), mid = mix(vec3(.030, .205, .270), vec3(.105, .165, .310), far), lite = mix(vec3(.120, .430, .450), vec3(.290, .290, .440), far);
  float side = weS(-.62, .36, az);
  vec3 col = mix(deep, mid, weS(.46, .52, n) * (.35 + .65 * side));
  col = mix(col, lite, weS(.605, .645, n) * (.20 + .80 * side));
  // the moon's road, broken into strokes
  float w = az - WE_MOON.x, road = exp(-w * w / (.0052 + .020 * weS(500., 130., D)));
  float gl = weS(.60 - .22 * road, .66 - .22 * road, inoise(P * vec2(.055, .30) + vec2(t * .10, -t * .22)) * .62 + inoise(P * vec2(.17, .75) + vec2(-t * .2, t * .1)) * .38);
  col = mix(col, vec3(1., .800, .600), gl * road * .92);
  col += vec3(.36, .19, .20) * road * .30;
  // white water at the lip
  float foam = weS(.70 - .62 * pull, .78 - .55 * pull, run + .15 * pull);
  col = mix(col, mix(vec3(.42, .68, .74), vec3(.97, .93, .85), side), foam * weS(.10, .55, pull) * (.35 + .65 * side));
  return mix(col, vec3(.40, .245, .385), weS(320., 900., D) * .72);
}

// One curtain of falling water at arc s and depth d: colour and how much is left of it.
vec4 weFall(float s, float d, float lit, float t, float seed, float px) {
  float v = sqrt(d + 1.5);
  float sw = s + .8 * inoise(vec2(s * .30, v * .6 - t * .3));
  float big = inoise(vec2(s * .060 + seed, v * .20 - t * .16)), a = inoise(vec2(sw * .30 + seed, v * .40 - t * .55)), b = inoise(vec2(sw * .95, v * .72 - t * 1.1 + seed)), c = mix(inoise(vec2(sw * 2.4, v * 1.15 - t * 1.9)), .5, weS(.35, 1.1, px * 2.4)), e = clamp(px * .055, 0., .04);
  b = mix(b, .5, weS(.45, 1.5, px * .95));      // nothing finer than a pixel, or it breaks into steps
  float n = big * .26 + a * .30 + b * .27 + c * .17;
  float body = weN1(s * .036 + seed * 3., 2) * .62 + weN1(s * .13 + seed, 5) * .38;       // where the sea pours hardest
  float left = 1.10 + 1.15 * (body - .5) - d / 74. + 1.35 * (n - .5) * weS(0., 30., d);
  float den = weS(.30, .46, left);
  vec3 dark = mix(vec3(.020, .100, .190), vec3(.060, .200, .320), lit), mid = mix(vec3(.040, .220, .330), vec3(.180, .480, .560), lit), lite = mix(vec3(.140, .430, .520), vec3(.640, .850, .820), lit), foam = mix(vec3(.420, .660, .740), vec3(1., .930, .820), lit);
  float k = n + .10 * exp(-d / 9.) + .10 * (body - .5);
  vec3 col = mix(dark, mid, weS(.405 - e, .435 + e, k)); col = mix(col, lite, weS(.515 - e, .540 + e, k)); col = mix(col, foam, weS(.610 - e, .635 + e, k));
  col = mix(col, foam, exp(-d / 2.2) * .75);
  col = mix(col, lite * 1.05, weS(.62, .32, left) * .6);                 // it glows where it thins
  return vec4(col, den);
}

float weHit(vec3 ro, vec3 rd, float R) {                               // nearest way into a drum of radius R
  vec2 o = ro.xy - WE_C; float A = dot(rd.xy, rd.xy), B = dot(o, rd.xy), D = B * B - A * (dot(o, o) - R * R);
  return D < 0. ? -1. : (-B - sqrt(D)) / A;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, sc = min(u_scroll, 3.);
  float ph = max(1., aspect / 1.7778), narrow = weS(.5, 1.3, aspect);
  vec2 f = vec2(p.x / (1.7778 * ph), p.y / ph) / 1.04 + vec2(mix(.735, .5, narrow), .5 + .012);
  vec2 ptr = pointerP();
  f += ptr * vec2(.006, .004); f.y -= sc * .02;
  vec2 q = (f - .5) * 2. * WE_HALF * vec2(1., .5625);
  // a hand's wobble on every edge, so nothing is ruled
  vec2 wob = (vec2(inoise(q * 95.), inoise(q * 95. + 31.)) - .5) * .0030;
  wob.x *= .55;
  vec2 qq = q + wob * weS(.04, -.10, q.y - .06);
  const float cp = .98481, sp = .17365;
  vec3 ro = vec3(0., 0., WE_EYE), rd = normalize(vec3(qq.x, cp + qq.y * sp, -sp + qq.y * cp));
  float az = atan(rd.x, rd.y);
  // front to back: whatever is covered is never drawn
  vec3 col = vec3(0.), drops = vec3(0.);
  float open = 1.;

  float ts = rd.z < 0. ? -ro.z / rd.z : -1.;
  vec2 P = ro.xy + rd.xy * ts;
  float in_ = WE_R - length(P - WE_C), fw = fwidth(in_), cov = ts > 0. && in_ > -60. ? clamp(in_ / max(fw, 1e-4) + .5, 0., 1.) : 0.;      // the lip, soft over one pixel; past -60 is the horizon, where the slope means nothing
  if (cov > 0.) { col = weSea(P, ts, az, t) * cov; open = 1. - cov; }
  if (open > .004 && rd.z < 0.02) {
    // two curtains, the near one first
    for (int i = 1; i >= 0; i--) {
      if (open < .02) break;
      float g = i == 0 ? -3. : 0., R = WE_R + g; float hh = weHit(ro, rd, R), d = 0.;
      for (int j = 0; j < 2; j++) { if (hh < 0.) break; d = max(0., WE_EYE + -rd.z * hh - 2. * WE_EYE); R = WE_R + g + 7. * (1. - exp(-d / 10.)); hh = weHit(ro, rd, R); }
      if (hh < 0.) continue;
      vec3 X = ro + rd * hh; vec2 k = X.xy - WE_C; float th = atan(k.y, k.x), s = th * WE_R; d = max(0., -X.z);
      if (X.z > 1.) continue;
      float lit = weS(-1.05, .22, dot(k / R, vec2(sin(WE_MOON.x), cos(WE_MOON.x))));
      vec4 w = weFall(s, d, lit, t, float(1 - i) * 13.7, .65 * hh * PX / max(.12, -dot(k / R, rd.xy)));
      if (i == 0) w.rgb = mix(w.rgb * .62, vec3(.07, .10, .24), .25);
      // spray hanging off the face
      if (d > 12.) {
      float mist = weN3(vec2(s * .045 + t * .02, sqrt(d + 1.) * .5 - t * .10) + float(i) * 5.) * 1.03;
      w.rgb = mix(w.rgb, mix(vec3(.12, .20, .36), vec3(.62, .58, .66), lit), weS(12., 70., d) * weS(.42, .62, mist) * .55); }
      vec2 oc = ro.xy - WE_C; float side = abs(oc.x * rd.y - oc.y * rd.x) / length(rd.xy);
      w.a *= (i == 0 ? .92 : 1.) * clamp((min(R, WE_R + g) - side) / (.65 * length(oc) * PX), 0., 1.);      // its far side, soft over one pixel
      col += w.rgb * w.a * open; open *= 1. - w.a;
      // and what is left of the water goes on as stars
      vec2 c = vec2(s * .42, sqrt(d + 1.5) * 3.2 - t * .50), id = floor(c); vec3 hf = weH3(id); vec2 o = fract(c) - .5 - (hf.xy - .5) * .6;
      float px = .42 * hh * PX * 1.2, st = smoothstep(.10 * hf.x + .03 + px, .03, length(o * vec2(1., .75))) * step(.58, hf.z);
      if (d > 18.) drops += mix(vec3(.55, .85, 1.), vec3(1., .88, .72), lit * hf.y) * st * weS(18., 48., d) * weS(190., 80., d) * (.55 + .6 * lit);
    }
    // the rocks behind the water
    float h = open > .02 ? weHit(ro, rd, WE_R - 7.) : -1.;
    if (h > 0.) {
      vec3 X = ro + rd * h; vec2 k = X.xy - WE_C; float s = atan(k.y, k.x) * WE_R, d = -X.z;
      float low = 30. + 46. * weN1(s * .030, 1) + 22. * abs(weN1(s * .11, 3) * 2. - 1.) + 7. * weN1(s * .5, 7);
      float ro_ = inoise(vec2(s * .10 + d * .03, d * .16)) * .6 + inoise(vec2(s * .33, d * .40)) * .4, face = weS(-.3, .5, k.x / WE_R - .55);
      vec3 rk = mix(vec3(.040, .040, .105), vec3(.100, .085, .180), weS(.42, .47, ro_)); rk = mix(rk, vec3(.235, .165, .255), weS(.60, .64, ro_) * (.3 + .7 * face));
      rk = mix(rk, vec3(.09, .08, .20), weS(20., 80., d) * .6);
      float ra = d > -.5 ? weS(low + .8, low - .8, d) : 0.;
      col += rk * ra * open; open *= 1. - ra;
    }
  }
  if (open > .004) { vec3 sd = normalize(vec3(q.x, cp + q.y * sp, -sp + q.y * cp)); col += weNight(f, q, atan(sd.x, sd.y), asin(sd.z), t) * open; }
  col += drops;

  // the ship, and the water breaking round her
  vec2 roll = vec2(sin(t * .42), sin(t * .31 + 1.)) * vec2(.0008, .0016);
  vec2 sf = (f - roll - WE_SHIP.xy) / (WE_SHIP.zw - WE_SHIP.xy);
  vec2 hq = vec2(sf.x, sf.y * 0.8217);                          // her own ruler: one unit is her length
  bool wet = hq.x > -.08 && hq.x < .75 && hq.y > -.12 && hq.y < .20; float over = 0.; vec4 sh = vec4(0.);
  if (all(greaterThan(sf, vec2(0.))) && all(lessThan(sf, vec2(1.)))) sh = texture(u_sprite, vec2(sf.x * 0.265625, 0.721842 + (1. - sf.y) * 0.278158));
  if (!wet) col = mix(col, sh.rgb, sh.a);
  if (wet) {
    float hp = PX / (1.04 * (WE_SHIP.w - WE_SHIP.y)) * 0.8217 * ph;      // a pixel, on that ruler
    float wl = .1162 - .0802 * (hq.x - .057), kl = .0720 - .1405 * (hq.x - .248);      // where the sea cuts her, and her keel past the lip
    float lip = .0880 + .2260 * (hq.x - .248), n1 = weN1(hq.x * 15. + t * .45, 1) * .62 + weN1(hq.x * 41. + t * .80, 4) * .38;
    // her shade: on the sea along her side, on the falls under her keel
    float us = weS(-.03, .08, hq.x) * weS(.37, .30, hq.x) * weS(-.052, -.006, hq.y - wl + .018 * (n1 - .5)) * step(hq.y, wl + .01);
    float uk = weS(.25, .40, hq.x) * weS(.74, .60, hq.x) * weS(-.100, .0, hq.y - kl) * step(hq.y, kl + .02);
    col = mix(col, col * vec3(.34, .50, .62), max(us * .62, uk * .66));
    // the falls close over her keel where the sea gives out, along one leaning line
    float dn = lip - hq.y, sx = hq.x - .62 * dn - .345 - .016 * (weN1(dn * 30. - t * .9, 6) - .5) * weS(.0, .02, dn);
    over = weS(hp, -hp, sx) * weS(-hp, hp, dn); float curl = weS(.0105 + hp, .0105 - hp, abs(sx + .004) + .10 * max(0., dn - .015)) * weS(-.004, .004, dn);
    col = mix(col, sh.rgb, sh.a * (1. - over));
    col = mix(col, vec3(.985, .93, .85), curl * weS(-.004, .010, hq.y - kl + .006) * step(hq.x, .5));
    // the water she pushes: one brushed line of white along her side, torn off where it lifts
    if (hq.x < .40) {
      float h = hq.y - wl + .55 * max(0., hq.x - .325), am = weS(-.07, .10, hq.x) * weS(.385, .345, hq.x);
      float top = am * (.004 + .026 * weS(.25, .80, n1)), low = -am * (.005 + .010 * weN1(hq.x * 19. + t * .3, 9));
      float in1 = weS(hp, -hp, h - top) * weS(-hp, hp, h - low), br = inoise(vec2(hq.x * 24. + t * .7, h * 95. - t * .25)) * .6 + inoise(vec2(hq.x * 60. + t * 1.1, h * 190.)) * .4;
      vec3 fo = mix(vec3(.60, .75, .80), vec3(.985, .93, .85), weS(.36, .46, br + .30 * weS(.3, 1., h / max(top, .001))));
      col = mix(col, fo, in1 * weS(.0, .12, am));
    }
  }
  // her lamps
  vec2 l1 = mix(WE_SHIP.xy, WE_SHIP.zw, vec2(.035, 0.4430)) + roll; float fl = .85 + .15 * weN1(t * 3.1, 2);
  float e1 = length((f - l1) * vec2(1.7778, 1.));
  col += vec3(1., .55, .20) * fl * (exp(-e1 * 46.) * .75 + 0.); col = mix(col, vec3(1., .93, .70), smoothstep(.0052, .0030, e1));
  // light air: the moon's haze over everything near it, a darker near corner
  float gm = length(vec2(az - WE_MOON.x, asin(rd.z) - WE_MOON.y));
  col = mix(col, vec3(.98, .64, .52), .20 * exp(-gm * 5.));
  col *= 1. - .30 * weS(.35, 1.05, length((f - vec2(.68, .55)) * vec2(1., .9)));
  // shade behind the name and avatar; a phone has them across its top
  col *= 1. - .50 * weS(.10, -.20, p.x / aspect) * weS(-.16, .06, p.y) * narrow;
  col *= 1. - (1. - narrow) * .42 * weS(-.10, .14, p.y);
  return col + (weH(floor(p / PX) + 3.) - .5) * .012;
}
`),

  // Treasure cave: a wrecked galleon in a flooded cavern, a shaft of daylight
  // on its spilled gold.
  treasure: shader(`
// Treasure cave: a wrecked galleon in a flooded cavern, a shaft of daylight
// falling through the roof onto its spilled gold. The cave is a scene built
// and rendered in Blender (u_sprite: the 2048 x 1152 picture on top; below it
// at half size, how much of each spot's light is the sun's, the water's and
// the lanterns' on the left, and distance, open water and gold on the right;
// below that the flag on its own, and what stands in front of it).
// Here the water ripples and throws its light up the walls, dust drifts in
// the shaft, the lanterns burn unsteadily, the flag stirs and coins glint.
uniform sampler2D u_sprite;
const float TC_H = 2003.;
const float TC_HZ = .690, TC_EYE = 3.05;   // the eye's horizon on the picture, and its height over the water

// The net of light that water throws: bright where two slow noises agree.
float tcNet(vec2 q, float t) {
  q += .30 * vec2(sin(q.y * 1.7 + t * .62), cos(q.x * 1.5 - t * .54));
  float d = inoise(q + vec2(t * .16, -t * .07)) - inoise(q * 1.13 + vec2(5.3 - t * .12, 9.1 + t * .10));
  return exp(-abs(d) * 9.);
}

// The water's slope at P (metres across, metres away).
vec2 tcSlope(vec2 P, float t) {
  vec2 a = P * vec2(.85, 1.25) + vec2(t * .10, -t * .34), b = P * vec2(2.1, 2.7) + vec2(-t * .33, t * .21);
  float n0 = inoise(a), n1 = inoise(b);
  vec2 s = vec2(inoise(a + vec2(.35, 0.)) - n0, inoise(a + vec2(0., .35)) - n0) * 1.5;
  return s + vec2(inoise(b + vec2(.4, 0.)) - n1, inoise(b + vec2(0., .4)) - n1) * .55;
}

vec4 tcMaps(vec2 f, float lod) {
  return textureLod(u_sprite, vec2(.5 + clamp(f.x, .002, .998) * .5, (1152.5 + (1. - clamp(f.y, .002, .998)) * 575.) / TC_H), lod);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, sc = min(u_scroll, 3.);
  // cover-fitted a touch larger than the screen; a phone looks at the gold
  // under the shaft, with the opening over it
  float ph = max(1., aspect / 1.7778);
  float narrow = smoothstep(.5, 1.3, aspect);
  vec2 f = vec2(p.x / (1.7778 * ph), p.y / ph) / 1.06 + vec2(mix(.600, .5, narrow), .512);
  f.y += sc * .010;                                                   // scrolling moves the whole picture as one
  vec2 ptr = pointerP();
  vec2 lean = ptr * vec2(.012, .006) + vec2(sin(t * .07) * .0026, 0.);
  float nr = tcMaps(f + lean * .5, 3.).r;
  f = clamp(f + lean * (.45 + .55 * nr), .001, .999);                // near things move a little more

  vec4 m = tcMaps(f, 0.);
  float z = 5. * exp((1. - tcMaps(f, 1.).r) * 2.4849);
  vec2 at = f, P = vec2(0.);
  float ripple = 0.;
  if (m.g > .02) {
    // open water: what stands in it wavers
    float D = TC_EYE / (.6975 * max(TC_HZ - f.y, .02));
    P = vec2((f.x - .5) * 1.2414 * D, D);
    vec2 s = tcSlope(P, t);
    float calm = 1. / (1. + D * D * .0022);
    vec2 off = vec2(s.x * .020, s.y * .060 * (.45 + .55 * calm)) * smoothstep(60., 14., D);
    off *= tcMaps(f + off, 0.).g * m.g;                               // but never borrows from the shore
    at = clamp(f + off, .001, .999);
    ripple = s.y;
  }
  vec3 col = texture(u_sprite, vec2(at.x, (1. - at.y) * 1152. / TC_H)).rgb;
  vec3 share = textureLod(u_sprite, vec2(clamp(at.x, .002, .998) * .5, (1152.5 + (1. - at.y) * 575.) / TC_H), 0.).rgb;

  // the lights: a thin cloud now and then over the sun, the net off the
  // water, and flames that never quite hold still
  float sun = .84 + .30 * smoothstep(.22, .72, inoise(vec2(t * .10, 4.)));
  vec3 X = vec3((f.x - .5) * 1.2414 * z, z, TC_EYE + (f.y - TC_HZ) * .6975 * z);
  float net = m.g > .5 ? 1. : share.g < .03 ? .34 : tcNet(vec2(X.x * .50 + X.y * .22, X.z * .55 - X.y * .10), t);
  float sea = m.g > .5 ? 1. : .58 + 1.15 * net;
  float flame = 1. + .20 * (inoise(vec2(floor(f.x * 9.) * 3.7, t * 5.)) - .5) + .16 * (inoise(vec2(t * 1.7, floor(f.x * 9.))) - .5);
  float light = max(1. - dot(share, vec3(1.)), 0.) + share.r * sun + share.g * sea + share.b * flame;
  col *= pow(max(light, 0.), .74);
  col += vec3(.006, .050, .048) * share.g * net * (1. - m.g);

  // the flag, flying from its mast: a wave runs out along the cloth, wider
  // toward its free end; the ropes and the rail in front of it hold still
  const vec4 FB = vec4(0.82297, 0.79279, 0.90258, 0.95158);
  if (f.x > FB.x && f.x < FB.z && f.y > FB.y && f.y < FB.w) {
    vec2 b = (f - FB.xy) / (FB.zw - FB.xy);
    float u = clamp((f.x - vec2(0.82961, 0.06634).x) / vec2(0.82961, 0.06634).y, 0., 1.15), hold = smoothstep(.0, .55, u) * (.35 + .65 * u);
    float run = u * 6.4 - t * 2.5 + b.y * .7;
    vec2 q = b - hold * vec2(.016 * sin(run + 1.2), .058 * sin(run) + .020 * sin(run * 1.9 + 1.));
    vec4 c = textureLod(u_sprite, vec2(clamp(q.x, .004, .996) * vec2(244., 275.).x / 2048., (1728. + (1. - clamp(q.y, .004, .996)) * vec2(244., 275.).y) / TC_H), 0.);
    float over = textureLod(u_sprite, vec2(.5 + b.x * vec2(244., 275.).x / 2048., (1728. + (1. - b.y) * vec2(244., 275.).y) / TC_H), 0.).r;
    c *= (1. - over) * step(0., q.x) * step(q.x, 1.) * step(0., q.y) * step(q.y, 1.);
    col = col * (1. - c.a) + c.rgb * (1. + .30 * hold * cos(run)) * mix(1., flame, .3);
  }

  // the pool under the shaft: the same net, seen from above, and a sheen
  // where a ripple tips toward the opening
  if (m.g > .02) {
    vec2 q = (P - vec2(1., 21.)) / vec2(9.5, 7.5);
    float pool = exp(-dot(q, q) * 1.1);
    if (pool > .02) col += vec3(.10, .52, .44) * tcNet(P * vec2(.95, .75), t * 1.15) * pool * .50 * sun * m.g;
    col += vec3(.16, .34, .40) * smoothstep(.10, .34, ripple) * (.10 + .5 * pool) * m.g * smoothstep(34., 12., P.y);
  }

  // the shaft itself, from the opening down to the gold: streaks that slide
  // across it as leaves move above, nothing in front of what stands nearer
  vec2 A = vec2(0.4627, 0.9470), ax = (vec2(0.5336, 0.5798) - A) * vec2(1.7778, 1.);
  float len = length(ax); ax /= len;
  vec2 d = (f - A) * vec2(1.7778, 1.);
  float s = dot(d, ax) / len, w = (d.x * ax.y - d.y * ax.x) / mix(.055, .175, clamp(s, -.2, 1.2));
  float shaft = 0., front = smoothstep(-3.5, .5, z - mix(40., 24.5, clamp(s, 0., 1.)));
  if (abs(w) < 2. && s > -.10 && s < 1.30) {
  float streak = .50 + .85 * inoise(vec2(w * 2.6 + 3., t * .10)) * inoise(vec2(w * 6. - t * .05, t * .13 + 5.)) * 2.;
  shaft = exp(-w * w * 1.5) * streak * smoothstep(-.10, .06, s) * smoothstep(1.30, .80, s) * mix(1., .62, clamp(s, 0., 1.));
  shaft *= sun * front * (1. - m.g * step(f.y, .52));
  }
  vec3 day = vec3(1., .87, .62);
  col += day * shaft * .50 * (1. - col * .75);
  vec2 h = d / vec2(.21, .17);
  col += vec3(.80, .90, .70) * exp(-dot(h, h) * 1.8) * .13 * sun;

  // dust turning over in the light
  for (int i = 0; i < 2; i++) {
    float fi = float(i), k = 15. + 11. * fi;
    vec2 c = (f * vec2(1.7778, 1.) + vec2(.012 * sin(t * .21 + f.y * 9. + fi), t * (.0065 - .0025 * fi)) + lean * (1. + fi)) * k + fi * 7.3;
    ivec2 id = ivec2(floor(c));
    float r0 = ihash(id + 19 * i);
    if (r0 < .55) {
      float r = max(.030 + .035 * ihash(id + 5), PX * k * .75), dd = length(fract(c) - .25 - .5 * vec2(ihash(id + 71), ihash(id + 113)));
      col += day * smoothstep(r, 0., dd) * (.45 + .55 * sin(t * (.5 + r0 * 2.) + r0 * 60.)) * (shaft * 1.15 + .035 * front);
    }
  }

  // coins catching the light, each for a moment; the pointer has no say in it, or a moving mouse sets off glitter
  if (m.b > .25) {
    float k = tcMaps(f, 3.).r > .52 ? 62. : 150.;
    vec2 c = f * vec2(1.7778, 1.) * k;
    ivec2 id = ivec2(floor(c));
    float r0 = ihash(id + 401), ph_ = t * (.35 + .5 * r0) + r0 * 91.;
    float on = pow(max(sin(ph_), 0.), 60.) * step(r0, .42) * (.25 + 1.1 * share.r * sun + .5 * share.b);
    float dd = length(fract(c) - .3 - .4 * vec2(ihash(id + 77), ihash(id + 131))) / k / PX;    // in screen pixels
    col += vec3(1., .90, .62) * on * (exp(-dd * dd * .35) + .30 * exp(-dd * dd * .035)) * smoothstep(.25, .7, m.b);
  }

  // shade behind the name and avatar; a phone has them across most of its top
  col *= 1. - .52 * smoothstep(.10, -.20, p.x / aspect) * smoothstep(-.16, .06, p.y) * narrow;
  col *= 1. - (1. - narrow) * .55 * smoothstep(-.02, .20, p.y);
  return col * 1.02;
}
`),

  // Terminal: an amber screen split into panes, each running something: a
  // doughnut turning, shaded in characters (the pointer tips it), a log
  // scrolling by with its last line still being typed, and a spectrum of
  // bars keeping time. The characters are 5x7 dot patterns held in the shader.
  tty: shader(`
/* Terminal: an amber screen split into panes, each running something. A
   doughnut turning, shaded in characters; a log scrolling by, its last line
   still being typed; a spectrum of bars keeping time along the bottom. */
const float TT_ROWS = 44.;
const vec3 TT_AMBER = vec3(1., .62, .1);

/* The dots of character g, 5 across and 7 down, a bit each: rows 0 to 3 in x,
   4 to 6 in y. In order: space . , - ~ : ; = ! * # $ @ (the shades a doughnut
   is drawn in, dark to bright), 0 to 9, a to f, then x o n u t v > _ / [ ] |
   and a solid block. (A chain of ifs: a constant array read by a variable
   index is rebuilt on every read by some drivers.) */
ivec2 ttGlyph(int g) {
  return
    g == 0 ? ivec2(0, 0) : g == 1 ? ivec2(0, 6336) : g == 2 ? ivec2(0, 2246) : g == 3 ? ivec2(1015808, 0) :
    g == 4 ? ivec2(690176, 8) : g == 5 ? ivec2(6336, 198) : g == 6 ? ivec2(6336, 2246) : g == 7 ? ivec2(31744, 31) :
    g == 8 ? ivec2(135300, 4100) : g == 9 ? ivec2(1030816, 686) : g == 10 ? ivec2(359754, 10591) : g == 11 ? ivec2(464836, 4596) :
    g == 12 ? ivec2(718382, 30781) : g == 13 ? ivec2(714286, 14899) : g == 14 ? ivec2(135364, 14468) : g == 15 ? ivec2(279086, 31812) :
    g == 16 ? ivec2(266527, 14896) : g == 17 ? ivec2(305544, 8479) : g == 18 ? ivec2(539711, 14896) : g == 19 ? ivec2(492620, 14897) :
    g == 20 ? ivec2(139807, 2114) : g == 21 ? ivec2(476718, 14897) : g == 22 ? ivec2(1001006, 6416) : g == 23 ? ivec2(538624, 31294) :
    g == 24 ? ivec2(635937, 15921) : g == 25 ? ivec2(47104, 14881) : g == 26 ? ivec2(842256, 31281) : g == 27 ? ivec2(571392, 14399) :
    g == 28 ? ivec2(232012, 2114) : g == 29 ? ivec2(345088, 17732) : g == 30 ? ivec2(571392, 14897) : g == 31 ? ivec2(635904, 17969) :
    g == 32 ? ivec2(574464, 23345) : g == 33 ? ivec2(72770, 12866) : g == 34 ? ivec2(574464, 4433) : g == 35 ? ivec2(266305, 1092) :
    g == 36 ? ivec2(0, 31744) : g == 37 ? ivec2(139792, 1058) : g == 38 ? ivec2(67662, 14402) : g == 39 ? ivec2(270606, 14600) :
    g == 40 ? ivec2(135300, 4228) : g == 41 ? ivec2(1048575, 32767) :
    ivec2(0);
}

/* How lit the point f of a cell (0..1, y down) is when it shows character g:
   its dots, in rows with a dark line between like a tube's scan lines. */
float ttInk(int g, vec2 f) {
  vec2 q = f * vec2(6., 9.) - vec2(.5, 1.);
  ivec2 ip = ivec2(floor(q));
  if (ip.x < 0 || ip.x > 4 || ip.y < 0 || ip.y > 6) return 0.;
  ivec2 bits = ttGlyph(g);
  int n = ip.y * 5 + ip.x;
  if ((n < 20 ? (bits.x >> n) & 1 : (bits.y >> (n - 20)) & 1) == 0) return 0.;
  // too small to tell dots apart (a thumbnail): an even grey instead of a shimmer
  float fine = smoothstep(.9, 2.2, 1. / (TT_ROWS * 9. * PX));
  return mix(.5, smoothstep(.5, .28, abs(fract(q.y) - .5)), fine);
}

/* The doughnut at d (its own units, y up): which shade its surface shows
   there, 1 to 12, or 0 off it. The pointer tips it. */
float ttDoughnut(vec2 d, float t, vec2 ptr) {
  if (dot(d, d) > 2.2) return 0.;
  mat2 ra = rot(t * .55 + ptr.y * 2.5), rb = rot(t * .33 + ptr.x * 2.5);
  float s = 1.4;
  vec3 q = vec3(0.);
  bool hit = false;
  for (int i = 0; i < 26; i++) {
    q = vec3(d, s - 3.);
    q.yz = ra * q.yz;
    q.xy = rb * q.xy;
    float dist = length(vec2(length(q.xz) - 1., q.y)) - .45;
    if (dist < .012) { hit = true; break; }
    s += dist;
    if (s > 4.6) break;
  }
  if (!hit) return 0.;
  vec3 n = normalize(q - vec3(q.x, 0., q.z) / max(length(q.xz), 1e-4));
  vec3 light = normalize(vec3(0., 1., -1.));
  light.yz = ra * light.yz;
  light.xy = rb * light.xy;
  float lum = dot(n, light);
  return lum > 0. ? 1. + floor(min(lum * 12., 11.)) : 1.;
}

/* The prompt over the doughnut, "$ ./donut", a character at a time. */
int ttPrompt(int k) {
  return k == 0 ? 11 : k == 2 ? 1 : k == 3 ? 37 : k == 4 ? 26 : k == 5 ? 30 : k == 6 ? 31 : k == 7 ? 32 : k == 8 ? 33 : 0;
}

/* The outline of a pane from a to b (cells), at g. */
float ttFrame(vec2 g, vec2 a, vec2 b, vec2 cell) {
  vec2 c = (a + b) * .5, h = (b - a) * .5 - .5;
  vec2 d = (abs(g - c) - h) * cell;
  float sd = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - cell.y * .35;
  return smoothstep(PX * 1.5 + .0006, .0003, abs(sd));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float A = u_res.x / u_res.y;
  vec2 ptr = pointerP();
  vec2 cell = vec2(.6, 1.) / TT_ROWS;
  // the screen moves up a few lines as the page scrolls
  vec2 g = vec2((p.x + A * .5) / cell.x, (.5 - p.y) / cell.y + min(u_scroll, 1.5) * 8.);
  ivec2 c = ivec2(floor(g));
  vec2 f = fract(g);
  int cols = int(A / cell.x), rows = int(TT_ROWS);
  // a wide screen has the log beside the doughnut; a narrow one, the doughnut alone
  int split = cols >= 72 ? int(float(cols) * .4) : 0;
  int mid = 25;
  int glyph = 0;
  float lit = 0.;
  bool inTop = c.y >= 2 && c.y < mid - 1;
  if (inTop && c.x > split + 1 && c.x < cols - 2) {
    // the doughnut, in the middle of its pane
    vec2 centre = vec2(float(split + cols) * .5, float(mid + 1) * .5 + .5);
    float radius = min(10.5 * cell.y, float(cols - split - 4) * cell.x * .5);
    vec2 d = (vec2(c) + .5 - centre) * cell * vec2(1., -1.) / radius * 1.5;
    float shade = ttDoughnut(d, t, ptr);
    if (shade > 0.) { glyph = int(shade); lit = .4 + .75 * shade / 12.; }
    if (c.y == 2 && c.x - split - 3 >= 0 && c.x - split - 3 < 9) { glyph = ttPrompt(c.x - split - 3); lit = .55; }
  } else if (inTop && c.x > 1 && c.x < split - 1) {
    // the log: lines come up from the bottom, the newest still being written
    int k = c.x - 2, wide = split - 5;
    int line = c.y + int(floor(t * 1.7));
    float seed = ihash(ivec2(line, 7));
    float len = seed < .1 ? 0. : 6. + floor(ihash(ivec2(line, 11)) * float(wide - 16));
    bool newest = c.y == mid - 2;
    float typed = newest ? floor(fract(t * 1.7) * (len + 14.) * 1.5) : 1e4;
    lit = (ihash(ivec2(line, 3)) > .88 ? .85 : .36) * (newest ? 1.4 : 1.);
    if (float(k) < typed && len > 0.) {
      if (k == 0) glyph = 38;
      else if (k < 5) glyph = 13 + (line / (k == 1 ? 1000 : k == 2 ? 100 : k == 3 ? 10 : 1)) % 10;
      else if (k == 5) glyph = 1;
      else if (k < 9) glyph = 13 + int(ihash(ivec2(line, k)) * 9.99);
      else if (k == 9) glyph = 39;
      else if (k > 10 && float(k - 11) < len && (k - 11) % 5 != 4) glyph = 13 + int(ihash(ivec2(line, k + 20)) * 15.99);
    }
    if (newest && float(k) == min(typed, len + 11.) && fract(t * 1.2) < .6) { glyph = 41; lit = .9; }
  } else if (c.y > mid + 1 && c.y < rows - 2 && c.x > 1 && c.x < cols - 2) {
    // the spectrum: bars two cells wide, the low notes on the left kicking with the beat
    {
      int k = c.x - 3;
      float bar = floor(float(k) / 3.), along = bar / (float(cols - 6) / 3.);
      float room = float(rows - 3 - (mid + 3));
      float beat = exp(-fract(t * 2.9) * 5.);
      float h = .1 + .75 * pow(inoise(vec2(bar * .42, t * (1.6 + 3.5 * along))), 1.3) + .55 * beat * (1. - along) * (1. - along) * (.5 + .5 * ihash(ivec2(int(bar), int(floor(t * 2.9)))));
      h = min(h, 1.) * room;
      float level = float(rows - 3 - c.y);
      if (k >= 0 && k % 3 != 2) {
        if (level < floor(h)) { glyph = 41; lit = .3 + .6 * level / room; }
        else if (level < h) { float part = fract(h); glyph = part > .66 ? 10 : part > .33 ? 7 : 36; lit = .45 + .5 * level / room; }
      }
    }
  }
  float ink = glyph > 0 ? ttInk(glyph, f) : 0.;
  vec3 col = vec3(.022, .012, .004);
  // a lit character, the brightest of them nearly white, and the glow it throws round itself
  col += mix(TT_AMBER, vec3(1., .86, .55), smoothstep(.7, 1.2, lit)) * ink * lit;
  col += TT_AMBER * lit * (glyph > 0 ? .1 : 0.) * (1. - pow(2. * f.x - 1., 2.)) * (1. - pow(2. * f.y - 1., 2.));
  // the panes' outlines
  float frame = ttFrame(g, vec2(split > 0 ? float(split) + .5 : .5, 1.), vec2(float(cols) - .5, float(mid)), cell);
  if (split > 0) frame = max(frame, ttFrame(g, vec2(.5, 1.), vec2(float(split) - .5, float(mid)), cell));
  frame = max(frame, ttFrame(g, vec2(.5, float(mid) + 1.), vec2(float(cols) - .5, float(rows) - 1.), cell));
  col += TT_AMBER * frame * .2;
  // the tube: a band of the picture being redrawn rolls down it, and it is dimmer toward its corners
  col *= 1. + .12 * exp(-abs(fract(uv.y + t * .07) - .5) * 14.);
  col *= .96 + .04 * sin(t * 47.);
  col *= 1. - .4 * pow(length(p * vec2(.8 / max(A, 1.) * 1.6, 1.)), 2.4);
  return col;
}
`),

  // Galaxy: a spiral seen at a tilt, turning slowly: a warm bulge, two blue
  // arms with dust along their inner edges and pink knots of new stars, its
  // own stars a fine glitter. The pointer tips it.
  galaxy: shader(`
/* Galaxy: a spiral seen at a tilt, turning slowly. A warm bulge of old
   stars, two blue arms winding out of it with dark dust along their inner
   edges and pink knots where stars are being born, its own stars resolved
   as a fine glitter, the rest of space behind. The pointer tips it a
   little, never far enough to show it edge on. */
vec3 theme(vec2 uv, vec2 p, float t) {
  float A = u_res.x / u_res.y;
  vec2 ptr = pointerP();
  float sc = min(u_scroll, 2.);
  // smaller on a narrow screen, and in the middle of it
  float size = mix(.6, 1., smoothstep(.5, 1.4, A)) * 1.5;
  vec2 c = vec2(A * .17 * smoothstep(.8, 1.3, A), .1 + sc * .14);
  // space behind: stars at three depths, a few warm ones, a little far gas
  vec2 sp = p + vec2(0., sc * .05) + ptr * .006;
  vec3 col = vec3(.005, .006, .014) + vec3(.02, .012, .04) * smoothstep(.4, .8, ifbm(sp * 1.4 + 4.));
  col += vec3(.8, .87, 1.) * (stars(sp, 34., .16, t) * .8 + stars(sp + 3.7, 70., .22, t) * .45);
  col += vec3(1., .82, .65) * stars(sp + 9.1, 17., .05, t) * .9;
  // the disc, laid flat: how far out, and which way round
  float tip = 1.02 + ptr.y * .07;
  vec2 q = rot(.42 - ptr.x * .06) * (p - c) / size;
  vec2 d = vec2(q.x, q.y / cos(tip));
  float r = length(d), th = atan(d.y, d.x);
  float turn = t * .012;
  vec2 rd = rot(turn) * d;
  // two arms winding out, bent a little by the gas they are made of
  float warp = ifbm(rd * 5.) - .5;
  float clump = ifbm(rd * 26. + 7.);
  float ph = 2. * (th + turn) - 5.4 * log(r + .002) + 1.2 * warp;
  float out_ = smoothstep(.03, .15, r);
  float wave = .5 + .5 * cos(ph);
  float arm = pow(wave, 2.4) * out_;
  // the young blue stars keep to a narrow lane down each arm
  float spine = pow(wave, 9.) * out_;
  float spur = pow(.5 + .5 * cos(ph * 2. + 1.3 + 3. * warp), 4.) * out_ * .28;
  float disc = exp(-r / .19) * smoothstep(.66, .3, r);
  // dust lies along the inside of each arm, in lanes and knots
  float lane = pow(.5 + .5 * cos(ph + .95 + 1.8 * (clump - .5)), 7.) * out_ * smoothstep(.55, .2, r);
  float dust = min(lane * smoothstep(.28, .6, ifbm(rd * 15. + 3.)) * 1.5, 1.);
  vec3 old = vec3(1., .78, .55), young = mix(vec3(.26, .5, 1.), vec3(.76, .86, 1.), clump);
  // fine grain, so the arms read as stars and not as cloud
  float grain = .6 + .8 * inoise(rd * 90.) * inoise(rd * 47. + 3.);
  vec3 light = old * disc * .2 + young * disc * (arm + spur) * (.7 + .55 * clump) * grain * 1.7;
  light += vec3(.7, .84, 1.) * disc * spine * (.5 + clump) * grain * 1.2;
  // where stars are being born
  light += vec3(1., .3, .5) * (smoothstep(.55, .85, inoise(rd * 22.)) * .45 + stars(rd + 4.3, 30., .4, t * .3) * 3.) * arm * disc * 1.8;
  light *= 1. - .9 * dust;
  light += vec3(.45, .2, .1) * dust * disc * .22;
  // its own stars, too many to tell apart except as a glitter
  light += mix(young, vec3(1.), .4) * (stars(rd, 95., .55, t) + stars(rd + 2.2, 170., .5, t) * .7) * disc * (.5 + 2.2 * arm) * 2.6;
  // it has depth: old stars in a thicker layer than the arms, and a ball of
  // them at the middle, which the dust on the near side crosses in front of
  vec2 thick = vec2(q.x, q.y / mix(cos(tip), 1., .32));
  light += old * exp(-length(thick) / .12) * .13;
  vec2 b = vec2(q.x, q.y / mix(cos(tip), 1., .62));
  float rb = length(b);
  float nearSide = smoothstep(.01, -.05, q.y);
  light += vec3(1., .86, .66) * (exp(-rb * rb / .0009) * 1.2 + exp(-rb / .04) * .6) * (1. - .75 * dust * nearSide);
  // a faint halo round it all
  light += vec3(.2, .26, .45) * exp(-r / .34) * .05;
  // the brightest parts ease off instead of burning out
  col += light * 1.2 / (1. + light * .4);
  col *= 1. - .3 * dot(p, p);
  return col;
}
`),








  // Lighthouse: a banded tower on a rock in heavy seas, its beam going round under the storm. Tower, rock and sea were modelled and
  // rendered in Blender; the beam turns, the swell heaves, spray goes up and rain blows through here.










  // Seaside town: houses stacked up a cliff over a small harbour at blue hour. Town, boats and water were modelled and rendered in
  // Blender; the water moves, windows go on and off, lamps glow, boats ride the swell and gulls drift here.


















  // Eruption: an island volcano seen across the water at night. Island, ash and sea were modelled and rendered in Blender; the lava
  // creeps, the column climbs and flickers, the vent throws sparks, boats rock and everything's reflection breaks up on the water here.






















  // Desert camp: striped tents in a hollow of the dunes as the last light goes. Dunes, tents and palms were modelled and rendered in
  // Blender; the lamps and the fire burn, palms and cloth move, sand smokes off the crests and the stars come out here.



























  // Jungle falls: a waterfall into a blue pool deep in the forest. Modelled and rendered in Blender; the water falls, spreads and glitters
  // here, mist drifts off it through the sunbeams, leaves stir and blue butterflies cross.

  // Live show: a full arena seen from the crowd. Hall, stage, truss and people were modelled and rendered in Blender; the screens,
  // the moving lights and a sea of light sticks swinging in time are drawn here.



  // Mountain pass: a road folded up a mountainside at dusk. Mountain, road and pines were modelled and rendered in Blender along with a map
  // of the road; here the cars run on it, white coming down and red going up, clouds slide off the peaks and fog breathes in the trees.







  // Greenhouse: iron and wet glass at night, benches of pots, ferns and a lemon tree under strung bulbs. Modelled and rendered in Blender;
  // the rain, the drops running down the panes, the swaying leaves and the swinging bulbs' light are drawn here.

  // Tape deck: a reel to reel machine in a wall of walnut, tapes and trailing plants. Modelled and rendered in Blender; the reels turning,
  // the needles, the tubes and the speaker keeping time with the music are done here.



  // Launch pad: a rocket's pad on a marshy coast at dusk. Coast, tower, rocket and billows of smoke were modelled and rendered in Blender;
  // the flight is flown here: it lifts off through its own smoke, the smoke blows out to sea, and the rocket comes back and lands.

  // Ice cave: under a glacier, blue ice with the day coming through it. Modelled and rendered in Blender; the light moving inside the ice, the
  // stream's running, the drips and their rings, and the frost in the air are done here.



  // Departures: a railway hall at dusk with a split-flap board. The hall was modelled and rendered in Blender; the board's letters flap
  // over here whenever a train leaves and the list moves up. Its destinations are other themes.



  // Blueprint: a steam locomotive on a draughtsman's sheet. The still lines were plotted once, each knowing when the pen reaches it; the
  // pen goes round them here, the wheels and rods turn, and the smoke is drawn in contour lines.

  // Space colony: the inside of a turning cylinder, valleys along its length and windows between them. The land was modelled and rendered
  // in Blender; the stars and the planet rolling past the glass, the clouds round the axis, the shafts of sun and the trains are worked here.

  // Lagoon: huts on a boardwalk inside the reef, an island behind. Modelled and rendered in Blender; the light net on the sea floor, the
  // glints, the swell on the reef, cloud shadows and the outrigger that sails round behind the island are worked here.

  // Woodblock rain: a river town in an evening shower, laid out like an old colour print. The scene was modelled in Blender, inked and
  // printed by grade.py; the rain, the rings on the river, the people crossing and the boat are printed over it here, a few times a second.

  // Roller coaster: two trains on a steel coaster in a green valley. The park was modelled and rendered in Blender, with a second picture
  // that says how far along the ride every bit of the space over the track is; the trains are worked here from a timetable of real speeds.

  // Savanna: a red sun going down behind flat-topped trees. Land, trees, water and the giraffe were modelled and rendered in Blender (the
  // giraffe in 32 steps of its walk); the sun, its path on the water, the herd's crossing, the grass and the birds are worked here.

  // Mars base: evening in a crater's shelter. Ground, domes, huts and lander were modelled and rendered in Blender; the small sun and the
  // blue it makes in the dust, the stars, the rover on its rounds, dust devils and blown sand are worked here.

  // Floating market: a canal from straight above. Landings, lilies and ten laden boats were modelled and rendered in Blender; the water,
  // the wakes and the boats threading past each other in four lanes are worked here.

  // Funicular: two cars on one cable up through an old town, changing places halfway. Town and car were modelled and rendered in Blender;
  // the cars, the windows, the lamps and the light on the sea are worked here.


  // Torchlight run: skiers coming down a moonlit mountain in one long line, a torch each. Mountain, pines and lodge were modelled and
  // rendered in Blender; a third picture says how far down the line every patch of snow lies, and the torches and their light come from it.

  // Harbor cranes: three cranes emptying a ship at sundown. Ship, quay, cranes, boxes and trucks were modelled and rendered in Blender
  // without perspective, so everything that moves is placed here by its position in metres: trolleys, spreaders, boxes and trucks.



  // Kite festival: kites over the dunes on a windy afternoon. Shore, clouds and kites were modelled and rendered in Blender; the kites
  // ride the wind here, with their tails, their strings down to the pegs in the sand, and a row of flags along the beach.

  // Donut factory: five belts of donuts going from oven to glaze to sprinkles. Floor, belts, machines and donuts were modelled and
  // rendered in Blender without perspective, so each donut is set down here by its place on its belt.

  // Paper layers: fourteen sheets of coloured card laid over each other, each with its own opening cut out of it, going down into a deep
  // blue pool. The cuts creep, so the coast keeps changing; every sheet throws its shadow on the ones below.

  // Hot spring: a pool of scalding water from the hillside, ringed by the colours of what lives in it. Pool, crust, boardwalk and pines
  // were modelled and rendered in Blender; the steam coming off the water and the water itself move here.


  // Harvest: three combines going up a wheat field one behind the other, a tractor keeping beside the first to take its grain. Machines,
  // wheat and stubble were modelled and rendered in Blender without perspective; the field runs past underneath them here for good.

  // Roadside diner: a steel dining car in the desert at dusk under a great lit sign. Diner, sign, cars and buttes were modelled and
  // rendered in Blender; the sign spells itself out, its bulbs run down the arrow, clouds move and cars go by here.

  // Listening array: radio dishes on a high plain under the Milky Way, all swinging over to a new part of the sky together, holding, and
  // swinging back. Plain and dish were modelled and rendered in Blender, the dish at 32 headings; the sky is drawn here.

  // Regatta: a fleet running before the wind across a bay. Headlands, town, clouds and boats were modelled and rendered in Blender; the
  // water, the boats' riding on it, their wakes and reflections are worked out here.

  // Print shop: a web of paper running through a four colour press. Press, rolls and drums were modelled and rendered in Blender with the
  // paper and plate cylinders blank; the pictures are laid on them here, one ink more after every unit.

  // Slot cars: a toy track on the living room floor. Track, books, rug and cars were modelled and rendered in Blender, the cars a frame at a
  // time along their own lanes, through the loop and under the hump; here they are put back where each frame was taken.

  // Crystal mine: a hill cut open, three levels of workings off one shaft. The hill, cart, cage and winding wheel were modelled and rendered
  // in Blender; the haulage runs here: a full cart comes in, rides the cage up and away, and an empty one goes back down for more.

  // Submarine: a research boat under way with its near side off, every room lit. Boat, screw, sea bed and fish were modelled and rendered in
  // Blender; the water, its light, the bubbles and the two floodlights are drawn here.

  // Basalt coast: steps of six sided stone going down into a cold sea, a cliff of it with a fall coming over. Stone, stacks and sky were
  // modelled and rendered in Blender, every step carrying its own height; the swell, the surf running over the steps, the fall and the
  // spray are worked out here.

  // Drum machine: a step sequencer playing itself. The machine was modelled and rendered in Blender with every lamp out; the pads, the light
  // they throw on the case, the rings round the knobs, the meters and the screen all follow one running pattern here.

  // Icebound: a ship shut in by the pack in the polar night. Ship, ice and camp were modelled and rendered in Blender, with the light the sky
  // throws on them kept apart; the aurora is worked out here as sheets standing over the plain, and the ice brightens and dims with it.

  // Potter's wheel: clay being thrown, one form drawn up out of the last and never quite finished. The workshop was modelled and rendered in
  // Blender; the clay is a turned solid worked out here, lit by the same low sun through the same window.

  // Canal lock: narrowboats working up and down through it. Lock, cottage, country, gates and boats were modelled and rendered in Blender;
  // the water in the chamber, the swing of the four gate leaves and the traffic are worked here, one boat up and one boat down each turn.

  // Painted hills: badlands in bands of clay, cloud shadows sliding across them and a freight train doubling back along the one line through.
  // Hills, sky and train were modelled and rendered in Blender, the train place by place along the track; here it runs.

  // Orrery: a brass machine of the planets going round its lamp in a study at night. Room, table, books and the wheels were modelled and
  // rendered in Blender; the seven worlds, their arms, the turning of it all and the shadows they send over the wall are worked out here.

  // Swing ride: a chair swing at full tilt on a cliff-top fairground, the sea and its islands behind.
  // Fairground, sky and ride were modelled and rendered in Blender, the ride step by step through the twelfth of a turn after which it looks the same again.

  // Flamingos: a flooded salt flat at dusk with the whole sky lying in it, a flock wading and another passing over.
  // Flat, birds and sky were modelled and rendered in Blender, the flying bird at sixteen steps of its beat; here the flock crosses and the water answers.

  // Umbrellas: a street crossing in the rain from straight above. The crowd gathers, crosses both ways, and then it is the cars' turn.
  // Street, trees, cars and umbrellas were modelled and rendered in Blender; who goes when, the rain and the wet are worked out here.


  // Duck pond: clear water over stones from straight above, a duck leading her young round it and a few koi underneath.
  // Pond, pads, birds and fish were modelled and rendered in Blender; the swimming, the wakes and the light in the water are worked out here.

  // Eclipse: a telescope camp over a mountain valley. The moon crosses the sun, the day goes out for a while and comes back.
  // Valley and camp were modelled and rendered in Blender by day, by dusk and by lamplight; the sky, the sun and the hours are worked out here.

  // Watermill: a stone mill in blossom time, its wheel turned by the water off the flume.
  // Mill, valley and wheel were modelled and rendered in Blender, the wheel at twelve steps of the twelfth of a turn after which it repeats; the turning and the water are worked out here.

  // Hedge maze: a garden maze at dusk from high up, three people finding their way to the fountain by lantern light.
  // Garden and walkers were modelled and rendered in Blender, the walkers step by step along their ways; here they walk, and carry their light with them.

  // Metro: a tiled underground station seen from the side. A train slides in, opens its doors, waits and goes.
  // Station and train were modelled and rendered in Blender; the timetable, the doors and the shine on the floor are worked out here.

  // Bowling: a retro alley with painted boards over the pins. A ball rolls in and takes all ten, and the machine sets them again.
  // Alley, ball and pins were modelled and rendered in Blender, the strike worked out with its physics and rendered moment by moment; here it plays, and the bulbs run.

  // Bamboo fountain: a mossy garden by a bamboo grove. The pipe fills, tips, empties into the stone basin and knocks back.
  // Garden and fountain were modelled and rendered in Blender, the pipe at 24 angles over its own part of the picture; its timing and the water are worked out here.

  // Hot spring: a rainbow pool from the air, a boardwalk beside it and pines beyond.
  // Pool, crust and forest were modelled and rendered in Blender; the steam, the shimmer and the runoff creeping outward are worked out here.

  // Karst river: green towers of rock in the morning mist and a bamboo raft poling up the river between them.
  // Land, sky and raft were modelled and rendered in Blender; the water, the mist and the raft's way are worked out here.

  // Wind farm: rolling farmland in low sun, white turbines turning along the ridges.
  // Land, sky, towers and rotor were modelled and rendered in Blender; the turning, the drifting sky and the cloud shadows are worked out here.

  // Icebreaker: sea ice from straight above and a red ship breaking a channel through it. Once it has gone the ice closes again.
  // Ice, whole and broken, and ship were modelled and rendered in Blender; the breaking, the jostling floes and the smoke are worked out here.















































  // Dan dan dan: it rains dan logos. All 221 plain ones share one sheet, and
  // every drop picks its logo at random as it comes in at the top; u_seed is
  // new on each visit, so no two rains are the same.
  dandan: shader(`
uniform sampler2D u_sprite;
uniform float u_seed;
const float DD_COLS = 17., DD_ROWS = 13., DD_COUNT = 221.;

float ddRand(vec2 id, float salt) {
  return ihash(ivec2(id) * ivec2(7, 13) + ivec2(int(salt) * 1013, int(salt) * 577 + int(u_seed * 65536.)));
}

/* Logo n of the sheet, local 0..1 with y up. */
vec4 ddLogo(float n, vec2 local, float lod) {
  vec2 cell = vec2(mod(n, DD_COLS), floor(n / DD_COLS));
  return textureLod(u_sprite, (cell + vec2(local.x, 1. - local.y)) / vec2(DD_COLS, DD_ROWS), lod);
}

/* Fine rain behind the logos: thin slanted strokes, each column at its own pace. */
float ddRain(vec2 p, float t, float scale, float salt) {
  float x = p.x * scale, col = floor(x);
  float r = ddRand(vec2(col, 0.), salt);
  float y = p.y * (1.1 + r * .5) + t * (1.5 + r * .9) + r * 17.;
  float row = floor(y), f = fract(y);
  float on = step(.62, ddRand(vec2(col, row), salt + 1.));
  float w = max(PX * scale * .8, .05);
  return on * smoothstep(w, 0., abs(fract(x) - .5)) * smoothstep(0., .02, f) * smoothstep(.22, .02, f);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  // everything falls along the same slant
  vec2 s = vec2(p.x - p.y * .09, p.y);
  float cloud = ifbm(vec2(p.x * 1.3 - t * .02, p.y * 2.6 + 3.));
  vec3 col = mix(vec3(.022, .03, .06), vec3(.06, .088, .17), smoothstep(-.5, .55, p.y));
  col += vec3(.09, .125, .21) * smoothstep(.35, .8, cloud) * smoothstep(-.15, .5, p.y);
  col += vec3(.3, .4, .62) * (ddRain(s + vec2(0., -u_scroll * .1), t, 46., 71.) * .16 + ddRain(s + vec2(.3, -u_scroll * .2), t * 1.25, 27., 83.) * .26);

  // a phone is narrow, so they come smaller there
  float fit = mix(.68, 1., smoothstep(.45, 1.3, u_res.x / u_res.y));
  // five depths of logos, far to near: bigger, brighter and faster
  for (int l = 0; l < 5; l++) {
    float k = float(l) / 4.;
    float size = mix(.05, .165, k * k * .45 + k * .55) * fit;
    float w = size * 1.5, h = size * 3.2;
    vec2 q = s;
    q.x += (u_pointer.x - .5) * -.03 * k + float(l) * .37;
    q.y -= u_scroll * mix(.08, .5, k);
    float c = floor(q.x / w);
    float r = ddRand(vec2(c, 0.), float(l) * 9. + 2.);
    q.y += t * mix(.075, .3, k) * (.8 + .45 * r) + r * 40.;
    float row = floor(q.y / h);
    vec2 id = vec2(c, row);
    if (ddRand(id, float(l) * 9. + 3.) > .7) continue;
    vec2 off = vec2(ddRand(id, float(l) * 9. + 4.), ddRand(id, float(l) * 9. + 5.));
    vec2 at = vec2((off.x - .5) * (w - size * 1.12), size * .56 + off.y * (h - size * 1.95));
    vec2 d = vec2((fract(q.x / w) - .5) * w, fract(q.y / h) * h) - at;
    float n = floor(ddRand(id, float(l) * 9. + 6.) * DD_COUNT);
    float light = mix(.34, 1., k);
    float lod = max(0., log2(160. * PX / size));
    // it swings a little on the way down
    float a = (ddRand(id, float(l) * 9. + 7.) - .5) * .34 + sin(t * (.7 + off.x * .6) + off.y * 6.28) * .09;
    vec2 local = rot(a) * d / size + .5;
    // the nearest two depths fall fast enough to smear: a short soft blur of the logo itself, above it
    if (l > 2 && d.y > -size * .5) {
      vec4 blur = vec4(0.);
      for (int j = 1; j < 9; j++) {
        float up = float(j) * .1;
        vec2 g = rot(a) * (d / size - vec2(0., up)) + .5;
        vec2 edge = smoothstep(vec2(0.), vec2(.1), g) * smoothstep(vec2(0.), vec2(.1), 1. - g);
        blur += ddLogo(n, clamp(g, 0., 1.), 3.4 + up * .8) * edge.x * edge.y * (1. - up / .9);
      }
      blur *= .125 * light;
      col = col * (1. - blur.a * .6) + blur.rgb * .75;
    }
    if (local.x < 0. || local.y < 0. || local.x > 1. || local.y > 1.) continue;
    vec4 logo = ddLogo(n, local, lod);
    // the far ones sink into the night
    vec3 ink = mix(vec3(.045, .062, .12) * logo.a, logo.rgb, light);
    col = col * (1. - logo.a) + ink;
  }
  return col;
}
`),

  // Seaside funfair: a big wheel turning over a pier at dusk, all of it again in the water. The pier, the wheel, its legs and one car
  // were modelled and rendered in Blender; the wheel turns, its lamps change and the water moves here.
  ferris: shader(`
const float BK_H = 2688.;
${BAKED_SCENE}
const vec2 FW_C = vec2(0.70000, 0.80051);      // the wheel's middle on the picture
const float FW_U = 58.;                        // one picture width in the scene's own units
const float FW_R = 7.8, FW_SEA = 0.43575, FW_SHORE = 0.41;

vec3 fwPal(float k) {
  k = mod(k, 4.);
  return k < .5 ? vec3(1., .22, .50) : k < 1.5 ? vec3(1., .66, .16) : k < 2.5 ? vec3(.18, .86, .92) : vec3(.62, .36, 1.);
}
// How the lamps are lit at r (0 the hub, 1 the rim) and a (turns): one colour runs over the last, outward, then round, then out again.
vec3 fwLamps(float r, float a, float t) {
  float T = t / 5.5, k = floor(T), g = fract(T); g = g * g * (3. - 2. * g) * 1.25;
  float x = mod(k, 2.) < .5 ? r : fract(a + .25);
  float on = bkS(.0, .05, g - x), edge = exp(-abs(g - x - .03) * 22.) * step(.001, g) * step(g, 1.2);
  return mix(fwPal(k), fwPal(k + 1.), on) * (.80 + .20 * on) + vec3(1., .92, .85) * edge * .8;
}
// The wheel over whatever is behind it; q is in the scene's units from its middle.
vec3 fwWheel(vec3 col, vec2 q, float t, float px, float far) {
  float d = length(q); if (d > 13.) return col;
  float turn = -t * .055, lod = clamp(log2(px * 960. / 16.8), 0., 5.);
  vec2 w = rot(-turn) * q; float a = atan(w.y, w.x) / 6.2831853, r = d / FW_R;
  vec3 lamp = fwLamps(clamp(r, 0., 1.), atan(q.y, q.x) / 6.2831853 + .5, t);
  vec4 s = bkCut(w / 16.8 + .5, vec4(0., 1728., 960., 960.), lod);
  col = col * (1. - s.a) + s.rgb * (vec3(.16, .13, .22) + lamp * .34) * step(d, 8.4);
  // lamps along the spokes and round both rims
  float sp = (fract(a * 16. + .5) - .5) / 16. * 6.2831853 * d, along = fract(d / .52) - .5, dotr = max(.085, px * 1.1);
  float b = bkS(dotr + px, dotr - px * .5, length(vec2(sp, along * .52))) * step(1.2, d) * step(d, FW_R * .9);
  float ring = min(abs(d - FW_R), abs(d - FW_R * .36)), n = d > 5. ? 96. : 40., ra = (fract(a * n) - .5) / n * 6.2831853 * d;
  b = max(b, bkS(dotr + px, dotr - px * .5, length(vec2(ring, ra))));
  float halo = exp(-abs(sp) * 5.) * bkS(8., 6., d) * bkS(.8, 2., d) + exp(-ring * 2.6) * .9;
  col += lamp * (b * 1.15 + halo * .20) + vec3(1., .9, .8) * b * .35;
  // the cars hang level from the rim
  vec2 up = q + vec2(0., .78); float slot = floor((atan(up.y, up.x) - turn) / 6.2831853 * 16. + .5), ca = slot / 16. * 6.2831853 + turn;
  vec2 h = q - FW_R * vec2(cos(ca), sin(ca)); h = rot(.05 * sin(t * .9 + slot * 1.7)) * h;
  vec4 c = bkCut((h + vec2(1.1, 1.88)) / 2.2, vec4(1728., 1728., 256., 256.), clamp(log2(px * 256. / 2.2), 0., 5.));
  float id = mod(slot + 16., 4.); vec3 paint = id < .5 ? vec3(.92, .16, .24) : id < 1.5 ? vec3(.98, .70, .18) : id < 2.5 ? vec3(.12, .62, .66) : vec3(.90, .84, .76);
  float open = bkS(-.52, -.56, h.y) * bkS(-1.02, -.98, h.y);
  c.rgb *= mix(paint * (vec3(.46, .36, .50) + lamp * .22), vec3(1., .86, .66), open);
  col = col * (1. - c.a) + c.rgb + vec3(1., .55, .22) * exp(-dot(h + vec2(0., .8), h + vec2(0., .8)) * 1.1) * .14;
  if (far > 0.) return col;
  vec4 g = bkCut((q + vec2(6.7, 5.95 + 6.4)) / 13.4, vec4(964., 1728., 760., 760.), clamp(log2(px * 760. / 13.4), 0., 5.));
  return col * (1. - g.a) + g.rgb * (vec3(.30, .22, .34) + lamp * .26 * exp(-d * .12));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.04, FW_C.x, 0.); f = bkLean(f, vec2(.008, .004));
  float px = FW_U * PX / (1.7778 * max(1., u_res.x / u_res.y / 1.7778) * 1.04);
  float sea = bkS(.30, .55, bkMap(f, 0.).g), mine = step(f.y, FW_SHORE);
  vec2 at = f; float dep = clamp((FW_SHORE + .10 - f.y) / .45, 0., 1.);
  if (sea > .01) {                                                 // the water wavers, wider the nearer it is
    float k = mix(150., 34., dep);
    float n = inoise(vec2(f.x * k * .45 + t * .25, f.y * k * 2.6 + t * .9)) + .5 * inoise(vec2(f.x * k - t * .4, f.y * k * 5. + t * 1.4)) - .75;
    at += vec2(n * .010, n * .012) * sea * (.10 + .90 * dep);
    at.y = mix(at.y, min(at.y, f.y + .02), 1.);
  }
  vec3 on = vec3(.92 + .10 * inoise(vec2(t * 1.3, floor(f.x * 11.) * 7.)), 1., .85 + .3 * inoise(vec2(floor(f.x * 260.), t * .9)));
  vec3 lampnow = fwLamps(.8, .75, t);
  vec3 share = bkShare(at), pic = bkPic(at);
  vec3 col = pic * pow(max(max(1. - dot(share, vec3(1.)), 0.) + dot(share, on), 0.), .62);
  col *= mix(vec3(1.), lampnow * 1.15 + .12, share.g * .75);
  vec2 q = (f - FW_C) * vec2(FW_U, FW_U / 1.7778);
  if (sea * mine < .5) col = fwWheel(col, q, t, px, 0.);
  else {                                                           // and again, upside down, broken by the ripples
    vec2 m = vec2(at.x, 2. * FW_SEA - at.y); vec2 mq = (m - FW_C) * vec2(FW_U, FW_U / 1.7778);
    vec3 r = fwWheel(vec3(0.), mq, t, px * 2., 1.);
    col += r * .62 * bkS(-FW_R - 1.6, -FW_R + 3., mq.y) * sea;
  }
  col += lampnow * exp(-dot(q, q) * .012) * .085;                  // the glow round it all
  return bkShade(col, p, .50, .38) * .90;
}
`),

  // Sky whale: a humpback swims over a sea of clouds at last light. Clouds and whale were modelled and rendered in Blender, the whale's body at 8 moments of one beat, its flippers at 24 and its tail at 72, each apart;
  // the clouds drift here, and the moments are bent into each other, so the beat runs without a step.
  whale: shader(`
const float BK_H = 6184.;
${BAKED_SCENE}
const vec2 SW_O = vec2(0.51200, 0.50000), SW_X = vec2(0.03532, 0.00312), SW_Z = vec2(0.00454, 0.07594); const mat2 SW_M = mat2(28.46465, -1.16916, -1.70294, 13.23886); const float SW_K = .2617994;     // on the whale's own frame: the middle, a metre ahead, a metre up, and back again; a step of the beat

// one layer at moment k: box is where it lies on the frame, row how many to a row and where the first one is
vec4 swCell(vec2 q, float k, vec4 box, vec3 row, float lod) { vec2 c = (vec2(q.x * 1024., (1. - q.y) * 512.) - box.xy) / box.zw; return bkCut(vec2(c.x, 1. - c.y), vec4(row.y + mod(k, row.x) * box.z, row.z + floor(k / row.x) * box.w, box.zw), lod); }
// where a bit of skin is, m metres ahead along the spine and h above it, ph into the beat
vec2 swSkin(float m, float h, float ph) {
  float x = m * .1, s = sin(ph), c = cos(ph), z = -0.06116 + x * (0.38928 + x * (-0.52214 + x * (-0.40127 + x * (0.47123 + x * (0.16451 + x * (-0.23238)))))) + (0.09808 + x * (-0.01879 + x * (-0.52013 + x * (1.14830 + x * (-0.81050 + x * (-0.23952 + x * (0.26822))))))) * s + (-0.26466 + x * (0.69181 + x * (-1.07324 + x * (0.48705 + x * (0.52119 + x * (-0.46151 + x * (0.03025))))))) * c, d = 0.03893 + x * (-0.10443 + x * (-0.12038 + x * (0.18849 + x * (0.08225 + x * (-0.13943))))) + (-0.00188 + x * (-0.10403 + x * (0.34449 + x * (-0.32420 + x * (-0.11976 + x * (0.16093)))))) * s + (0.06918 + x * (-0.21465 + x * (0.14612 + x * (0.20848 + x * (-0.23076 + x * (0.01815)))))) * c, r = inversesqrt(1. + d * d);
  return vec2(m + (0.00427 + x * (-0.00710 + x * (0.03182 + x * (-0.03157 + x * (0.00211))))) * s + (0.00266 + x * (-0.03659 + x * (0.05888 + x * (0.00730 + x * (-0.03384))))) * c + (-0.00231 + x * (-0.00680 + x * (0.04957 + x * (-0.06655 + x * (0.02547))))) * sin(2. * ph) + (0.00141 + x * (-0.03511 + x * (0.03813 + x * (0.07881 + x * (-0.08699))))) * cos(2. * ph) - h * d * r, z + h * r);
}
struct SwJoint { vec2 a, s, c, t, d; };
vec2 swAt(SwJoint j, float ph) { return j.a + j.s * sin(ph) + j.c * cos(ph) + j.t * sin(2. * ph) + j.d * cos(2. * ph); }
// a fin's middle line runs through three joints: how far a place beside it has moved from moment k to ph, and (z) how near the line it is
vec3 swFin(vec2 q, float ph, float k, vec2 a, vec2 as, vec2 ac, vec2 at, vec2 ad, vec2 b, vec2 bs, vec2 bc, vec2 bt, vec2 bd, vec2 c, vec2 cs, vec2 cc, vec2 ct, vec2 cd) {
  SwJoint J0 = SwJoint(a, as, ac, at, ad), J1 = SwJoint(b, bs, bc, bt, bd), J2 = SwJoint(c, cs, cc, ct, cd); vec2 A = swAt(J0, ph), B = swAt(J1, ph), C = swAt(J2, ph), l = (C - A) * vec2(2., 1.);
  float u = clamp(dot((q - A) * vec2(2., 1.), l) / max(dot(l, l), 1e-4), 0., 1.05), w0 = (1. - u) * (1. - 2. * u), w1 = 4. * u * (1. - u), w2 = u * (2. * u - 1.); vec2 on = A * w0 + B * w1 + C * w2, r = (q - on) * vec2(2., 1.);
  return vec3(on - (swAt(J0, k) * w0 + swAt(J1, k) * w1 + swAt(J2, k) * w2), 1. / (dot(r, r) + 1e-4));
}
// the tail at moment k of 72, in a box that goes with it
vec4 swTail(vec2 q, float k, float lod) { k = mod(k, 72.); vec2 c = (vec2(q.x * 1024., (1. - q.y) * 512.) - swAt(SwJoint(vec2(139.05903, 288.27431), vec2(-3.25108, 76.21570), vec2(-0.31049, 14.92914), vec2(-1.37158, 1.21469), vec2(2.62388, 0.19183)), k * SW_K / 3.)) * 1.41996 / vec2(292., 224.) + .5; return bkCut(vec2(c.x, 1. - c.y), vec4(mod(k, 7.) * 292., 3720. + floor(k / 7.) * 224., 292., 224.), lod); }
vec4 swOver(vec4 under, vec4 v) { return under * (1. - v.a) + v; }
vec4 swWhale(vec2 q, float ph, float lod) {
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) return vec4(0.);
  vec2 w = SW_M * (q - SW_O); float m = clamp(w.x, -11., 10.); vec2 n = swSkin(m, 0., ph); float h = w.y - n.y; n = swSkin(m, h, ph); m = clamp(m - (n.x - w.x), -11., 10.); h += w.y - n.y; n = swSkin(m, h, ph);
  float i = ph / SW_K, a = floor(i), t = bkS(.0, 1., i - a); vec4 body = vec4(0.), near = body, far = body, tail = body;
  for (int j = 0; j < 2; j++) {
    float k = a + float(j), p = k * SW_K, g = j == 0 ? 1. - t : t; float c = mod(k, 24.);
    vec3 f = swFin(q, ph, p, vec2(0.61858, 0.47008), vec2(-0.00004, 0.00320), vec2(-0.00010, -0.01137), vec2(-0.00010, 0.00006), vec2(-0.00002, -0.00004), vec2(0.51369, 0.44009), vec2(-0.00449, 0.07894), vec2(0.00108, -0.00855), vec2(-0.00011, 0.00051), vec2(-0.00164, -0.00052), vec2(0.40491, 0.40648), vec2(-0.00738, 0.12322), vec2(0.00639, -0.05741), vec2(-0.00163, 0.00064), vec2(-0.00133, -0.00194)); near += g * swCell(q - f.xy, c, vec4(386., 208., 272., 184.), vec3(7., 0., 2984.), max(lod, 0.));
    f = swFin(q, ph, p, vec2(0.65632, 0.41835), vec2(0.00007, 0.00306), vec2(-0.00021, -0.01122), vec2(0.00005, -0.00015), vec2(-0.00001, -0.00005), vec2(0.63171, 0.27831), vec2(0.00930, 0.06004), vec2(0.00257, -0.01059), vec2(-0.00025, 0.00071), vec2(0.00100, -0.00414), vec2(0.58838, 0.15496), vec2(0.01534, 0.09207), vec2(0.00249, -0.05207), vec2(0.00055, -0.00235), vec2(0.00080, -0.00485)); far += g * swCell(q - f.xy, c, vec4(562., 272., 152., 232.), c < 12. ? vec3(3., 1536., 1728.) : vec3(24., -1824., 2752.), max(lod, 0.));
  }
  i = ph / SW_K / 3.; a = floor(i); t = bkS(.0, 1., i - a);
  for (int j = 0; j < 2; j++) { float k = a + float(j); vec2 d = n - swSkin(m, h, k * SW_K * 3.); body += (j == 0 ? 1. - t : t) * swCell(q - SW_X * d.x - SW_Z * d.y, mod(k, 8.), vec4(140., 144., 768., 256.), vec3(2., 0., 1728.), max(lod, 0.)); }
  i = ph / SW_K * 3.; a = floor(i); t = bkS(.2, .8, i - a); float fine = clamp(lod + log2(1.41996), 0., 4.);
  for (int j = 0; j < 2; j++) {
    float k = a + float(j), p = k * SW_K / 3.; vec3 f = swFin(q, ph, p, vec2(0.18478, 0.43657), vec2(-0.00455, -0.11197), vec2(-0.00493, -0.11506), vec2(0.00397, 0.00066), vec2(-0.00235, -0.00033), vec2(0.12315, 0.47958), vec2(-0.00661, -0.13751), vec2(-0.00237, -0.07315), vec2(-0.00031, 0.00028), vec2(-0.00119, -0.00009), vec2(0.05729, 0.51774), vec2(-0.00853, -0.16328), vec2(0.00187, -0.00284), vec2(-0.00689, -0.00117), vec2(0.00284, -0.00051)), f2 = swFin(q, ph, p, vec2(0.18478, 0.43657), vec2(-0.00455, -0.11197), vec2(-0.00493, -0.11506), vec2(0.00397, 0.00066), vec2(-0.00235, -0.00033), vec2(0.18682, 0.39230), vec2(-0.00663, -0.13749), vec2(-0.00243, -0.07307), vec2(-0.00037, 0.00036), vec2(-0.00128, 0.00002), vec2(0.17927, 0.35052), vec2(-0.00875, -0.16298), vec2(0.00119, -0.00190), vec2(-0.00799, 0.00033), vec2(0.00130, 0.00161)); float w1 = f.z * f.z, w2 = f2.z * f2.z; tail += (j == 0 ? 1. - t : t) * swTail(q - (f.xy * w1 + f2.xy * w2) / (w1 + w2), k, fine);
  }
  return swOver(swOver(swOver(far, body), tail), near);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.05, .66, .0); f = bkLean(f, vec2(.012, .006));
  float near = bkMap(f, 0.).r;
  // far clouds hardly move, near ones slide past under it
  float sky = bkS(.60, .72, f.y);
  float sp = mix(.0058, .0018, bkS(.40, .75, f.y));
  vec3 col = bkDrift(f, vec2(-sp, sp * .06), 20., t);
  vec3 on = vec3(.94 + .10 * sin(t * .13), 1., 1.);
  col = bkLight(col, f, on);

  // the whale, right of the middle, rising a little and settling
  float aspect = u_res.x / u_res.y, wide_ = max(1., aspect / 1.7778), narrow = bkS(.6, 1.6, aspect);
  vec2 c = vec2(.655 + .022 * sin(t * .11), .5 + .235 / wide_ + .016 * sin(t * .17)) + pointerP() * vec2(-.006, -.004);
  float len = mix(.29, .60, narrow) / pow(wide_, .75), ph = t * 1.02 + .30 * sin(t * 1.02) + 3.4;                    // a beat every six seconds, quicker going down than coming up
  c += vec2(.012 * sin(ph - 2.2), .004 * sin(ph - 1.)) * len;                                       // each stroke pushes it on a little
  vec2 q = (f - c) * vec2(1., .5625); q = rot(.15 + .035 * sin(t * .19 + .9)) * q / len; q = vec2(q.x, q.y * 2.) + .5;
  vec4 w = swWhale(q, mod(ph, 6.2831853), log2(PX / (1.05 * 1.7778 * len * wide_) * 1024.));
  // it lies in the evening air: a little haze from behind, warmer toward the sun
  vec3 air = mix(vec3(.12, .20, .34), vec3(.82, .60, .40), bkS(.3, 1.1, f.x));
  col = col * (1. - w.a) + mix(w.rgb * 1.10, air * w.a, .09);

  // wisps passing in front, between it and us
  vec2 g = vec2(f.x * 3.2 + t * .035, f.y * 9.);
  float wisp = bkS(.52, .86, ifbm(g + vec2(0., inoise(g * .5) * 1.5))) * bkS(.38, .52, f.y) * bkS(.74, .56, f.y);
  col = mix(col, mix(vec3(.34, .42, .52), vec3(.96, .78, .54), bkS(.2, 1., f.x)), wisp * .34);
  // motes of late light
  for (int i = 0; i < 2; i++) {
    float k = 9. + 8. * float(i); vec2 d = (f * vec2(1.7778, 1.) + vec2(t * .010, -t * .004) * (1. + float(i))) * k; ivec2 id = ivec2(floor(d));
    float h = ihash(id + 31 * i); if (h > .30) continue;
    float r = max(.02, PX * k * .8), e = length(fract(d) - .25 - .5 * vec2(ihash(id + 7), ihash(id + 13)));
    col += vec3(1., .72, .46) * bkS(r, 0., e) * (.35 + .35 * sin(t * (.5 + h * 3.) + h * 70.)) * bkS(.35, .6, f.y);
  }
  return bkShade(col, p, .42, .38) * .95;
}
`),

  // Rice terraces: flooded paddies stepping down a valley at sunrise. The valley was modelled and rendered in Blender; the water
  // ripples and catches the sun, mist slides through the valley and the huts' lamps flicker here.
  terraces: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.05, .66, .012); f = bkLean(f, vec2(.012, .006));
  vec4 m = bkMap(f, 0.); float wet = m.g, near = m.r;
  // still water, touched by a breath of wind that crosses the valley
  float gust = bkS(.42, .72, inoise(vec2(f.x * 3.2 - t * .09, f.y * 4. + t * .03)));
  float k = mix(230., 60., near); vec2 r = vec2(inoise(vec2(f.x * k * .6 + t * .5, f.y * k * 2.2 - t * .8)), inoise(vec2(f.x * k * 1.1 - t * .6, f.y * k * 3.1 + t * .5))) - .5;
  vec2 at = f + r * vec2(.0030, .0052) * wet * (.25 + .9 * gust) * (.4 + near);
  at = mix(f, at, step(.4, bkMap(at, 0.).g));                       // never borrows from a bank
  vec3 on = vec3(.92 + .14 * inoise(vec2(t * .10, 3.)), .86 + .24 * inoise(vec2(floor(f.x * 14.) * 5., t * 2.2)), 1.);
  vec3 col = bkPic(at); col = bkLight(col, at, on);
  // the sky moving over the water: long soft clouds, seen only in the paddies
  vec2 s = vec2(f.x * 1.7778, f.y) / mix(.35, 1.25, near);
  float sky = ifbm(vec2(s.x * 1.5 + t * .018, s.y * 4.2 - t * .006));
  col = mix(col, vec3(1., .66, .42) * (.52 + .5 * f.y), wet * bkS(.40, .70, sky) * .55);
  col += vec3(.05, .07, .16) * wet * bkS(.50, .28, sky) * .5;
  // sparks where a ripple tips toward the sun
  vec2 g = f * vec2(1.7778, 1.) * mix(260., 120., near); ivec2 id = ivec2(floor(g)); float h = ihash(id);
  float on2 = pow(max(sin(t * (.8 + 1.6 * h) + h * 80.), 0.), 18.) * step(h, .30 + .25 * gust) * bkS(.25, 1., f.x) * wet;
  float dd = length(fract(g) - .3 - .4 * vec2(ihash(id + 7), ihash(id + 19))) / mix(260., 120., near) / PX;
  col += vec3(1., .82, .58) * on2 * exp(-dd * dd * .45) * .8;
  // mist: sheets sliding across, thick far away and down in the folds, lit from the sun's side
  float d = 1. - near;
  float a = ifbm(vec2(f.x * 2.6 + t * .022, f.y * 7. - t * .004)), b = ifbm(vec2(f.x * 4.2 - t * .015 + 9., f.y * 11. + t * .006));
  float mist = bkS(.42, .78, a * .6 + b * .5) * bkS(.18, .75, d) * bkS(.30, .62, f.y) * bkS(1.02, .80, f.y);
  col = mix(col, mix(vec3(.62, .60, .62), vec3(1., .84, .62), bkS(.2, .95, f.x)), mist * .52);
  // the sun, just out of the picture up on the right
  vec2 q = (f - vec2(.90, 1.04)) * vec2(1.7778, 1.); float e = length(q), an = atan(q.y, q.x);
  col += vec3(1., .62, .32) * exp(-e * 2.3) * .30 + vec3(1., .66, .36) * exp(-e * 1.5) * bkS(.45, .85, inoise(vec2(an * 9., t * .06)) * .6 + inoise(vec2(an * 23., t * .09)) * .4) * .16;
  return bkShade(col, p, .36, .40) * 1.05;
}
`),

  // Balloon valley: hot air balloons over a desert of stone chimneys as the sun comes up. Valley and balloons were modelled and
  // rendered in Blender; the balloons float, their burners flare and the dust in the valley moves here.
  balloons: shader(`
const float BK_H = 3030.;
${BAKED_SCENE}

// Each balloon: where it hangs (picture widths, y up), how tall it is, how far (1 near, 0 far). Farthest first.
vec4 bvAt(int i) {
  return i == 0 ? vec4(.485, .640, .034, .0) : i == 1 ? vec4(.905, .655, .040, .05) : i == 2 ? vec4(.548, .765, .052, .15) : i == 3 ? vec4(.300, .690, .046, .1)
    : i == 4 ? vec4(.960, .800, .085, .35) : i == 5 ? vec4(.592, .655, .080, .3) : i == 6 ? vec4(.450, .860, .100, .45) : i == 7 ? vec4(.075, .740, .120, .5)
    : i == 8 ? vec4(.835, .690, .150, .7) : vec4(.690, .840, .250, 1.);
}
vec3 bvBalloons(vec3 col, vec2 f, float t, float px) {
  for (int i = 0; i < 10; i++) {
    vec4 b = bvAt(i); float n = float(i), h1 = ihash(ivec2(i, 5)), h2 = ihash(ivec2(i, 9));
    // rising while its burner is lit, sinking a little after, and drifting with the air at its height
    float T = t * (.045 + .02 * h1) + h2 * 7., k = fract(T), lit = bkS(.0, .03, k) * bkS(.30, .20, k);
    float rise = bkS(.02, .42, k) * bkS(1., .46, k);
    vec2 c = b.xy + vec2(sin(t * .021 * (1. + h1) + n * 2.) * .016, rise * .016 - .008) + pointerP() * vec2(-.014, -.006) * b.w;
    vec2 q = (f - c) * vec2(1.7778, 1.) / (b.z * 1.7778);
    if (abs(q.x) > .40 || abs(q.y) > .54) continue;
    q = rot(.030 * sin(t * .23 + n * 3.)) * q;
    float cell = mod(n * 3. + 7., 8.), lod = clamp(log2(362. * px / (b.z * 1.7778)), 0., 5.);
    vec2 o = vec2(mod(cell, 4.) * 256., 1728. + floor(cell / 4.) * 362.5), s = q / vec2(.7064, 1.) + .5;
    if (s.x < .01 || s.x > .99 || s.y < .005 || s.y > .995) continue;
    vec4 day = bkCut(s, vec4(o, 256., 362.), lod), fire = bkCut(s, vec4(o + vec2(1024., 0.), 256., 362.), lod);
    float fl = lit * (.80 + .35 * inoise(vec2(t * 9., n * 7.)));
    vec3 c3 = day.rgb * .92 + fire.rgb * fl * .75;
    c3 = mix(c3, vec3(.80, .46, .38) * day.a, .50 * (1. - b.w) * (1. - b.w));   // the farther, the more morning air in front of it
    col = col * (1. - day.a) + c3;
    vec2 w = q - vec2(0., -.335); col += vec3(1., .72, .34) * fl * (exp(-dot(w, w) * 900.) * 1.1 + exp(-dot(w, w) * 60.) * .16);
  }
  return col;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float wide = max(1., u_res.x / u_res.y / 1.7778);
  vec2 f = bkAt(p, 1.05, .69, .0); f = bkLean(f, vec2(.012, .005));
  vec4 m = bkMap(f, 0.); float near = m.r, sky = bkS(.4, .95, m.b);
  vec3 col = mix(bkPic(f), bkSky(f, vec2(.0016, 0.), 40., t, 2454.), sky);
  vec3 on = vec3(.95 + .08 * sin(t * .17), .88 + .22 * inoise(vec2(floor(f.x * 30.) * 3., t * 2.4)), 1.);
  col = bkLight(col, f, on);
  // dust and morning mist lying in the valley, moving down it
  float a = ifbm(vec2(f.x * 3.2 - t * .020, f.y * 9. + t * .004)), b = ifbm(vec2(f.x * 6. - t * .034 + 4., f.y * 15.));
  float mist = bkS(.44, .80, a * .62 + b * .46) * bkS(.92, .45, near) * bkS(.58, .46, f.y) * bkS(.10, .34, f.y);
  col = mix(col, mix(vec3(.62, .32, .30), vec3(1., .62, .38), bkS(.15, .95, f.x)), mist * .46);
  vec2 q = (f - vec2(.88, .57)) * vec2(1.7778, 1.); col += vec3(1., .52, .24) * exp(-length(q) * 3.2) * .30;
  col = bvBalloons(col, f, t, PX / (1.05 * wide));
  return bkShade(col, p, .42, .38) * .86;
}
`),

  // Night train: a stone viaduct across a snowed-in valley, a lit train crossing it. Valley and train were modelled and rendered in
  // Blender; the train runs, its windows light the snow as it passes, its smoke trails and the snow falls here.
  viaduct: shader(`
const float BK_H = 2660.;
${BAKED_SCENE}
const float VT_W = 103.5;                      // one picture width in the scene's own units, on the rails
const vec2 VT_RAIL = vec2(.5, .5585);            // the middle of the rails
const float VT_LEN = 62.55, VT_TURN = 38.;     // the train's length, and the seconds from one crossing to the next

vec3 theme(vec2 uv, vec2 p, float t) {
  float wide = max(1., u_res.x / u_res.y / 1.7778);
  vec2 f = bkAt(p, 1.09, .60, -.035); vec2 g0 = f; f = bkLean(f, vec2(.010, .005));
  vec4 m = bkMap(f, 0.); float near = m.r, sky = bkS(.4, .95, m.b);
  // the river under the ice: the reflections stir
  vec2 at = f + vec2(inoise(vec2(f.x * 60., f.y * 160. - t * .9)) - .5, inoise(vec2(f.x * 40. + 5., f.y * 130. + t * .7)) - .5) * vec2(.004, .006) * m.g;
  vec3 pic = mix(bkPic(at), bkSky(f, vec2(.0014, 0.), 44., t, 2084.), sky);

  // where the engine's nose is now: in from the right, away to the left; it starts so the still shows it mid-bridge
  float run = fract((t + 3.6) / VT_TURN), head = 58. - run * 178.;
  vec2 q = vec2((f.x - VT_RAIL.x) * VT_W - head, (f.y - VT_RAIL.y) * VT_W / 1.7778);
  float along = bkS(6., 16., q.x) * bkS(VT_LEN + 3., VT_LEN - 8., q.x);
  vec3 on = vec3(1., along * (.82 + .36 * bkS(.35, .6, inoise(vec2(q.x * .42, 1.)))), .88 + .22 * inoise(vec2(floor(f.x * 60.) * 3., t * 1.7)));
  vec3 col = bkLight(pic, at, on);

  // moon and stars, behind the clouds
  float lum = dot(pic, vec3(.3, .5, .2)), clear = sky * bkS(.46, .26, lum);
  vec2 mq = (f - vec2(.60, .835)) * vec2(1.7778, 1.); float md = length(mq), aa = PX * 1.2;
  float disc = bkS(.046 + aa, .046 - aa, md), sea = ifbm(mq * 22. + 3.);
  float haze = bkS(.30, .62, lum) * sky;
  vec3 moon = mix(vec3(.98, .97, .92), vec3(.70, .75, .86), bkS(.46, .62, sea)) * (1. - .25 * bkS(.02, .046, md));
  col = mix(col, moon, disc * sky * (1. - .72 * haze));
  col += vec3(.42, .56, .95) * (exp(-md * 9.) * .42 + exp(-md * 2.6) * .16) * (.35 + .65 * sky);
  col += vec3(.80, .88, 1.) * stars(f * vec2(1.7778, 1.), 26., .30, t) * clear * bkS(.05, .16, md);

  // the train
  float px = VT_W * PX / (1.7778 * wide * 1.09), lod = clamp(log2(px * 2048. / VT_LEN), 0., 4.);
  float bob = .02 * sin(t * 7. + q.x * .3);
  vec2 s = vec2((q.x + 1.) / VT_LEN, (q.y + bob + .7) / 5.375);
  if (s.x > 0. && s.x < 1. && s.y > 0. && s.y < .938) {             // stops short of the strip's empty top rows: what's stored next to them would show as a thin line
    vec4 c = bkCut(s, vec4(0., 1728., 2048., 176.), lod), l = bkCut(s, vec4(0., 1908., 2048., 176.), lod);
    l *= bkS(.06, .12, s.y); float someone = .75 + .25 * step(.35, ihash(ivec2(int(floor(q.x * .64)), 3)));
    col = col * (1. - c.a) + c.rgb * vec3(.80, .86, 1.) * .85 + l.rgb * someone * (.95 + .05 * sin(t * 13. + floor(q.x / 9.8)));
  }
  // its lamp down the line, and the windows' glow in the cold air
  vec2 hl = q - vec2(.2, 2.55); float cone = bkS(0., -1., hl.x) * exp(hl.x * .085) * exp(-pow(hl.y + hl.x * .012, 2.) / (.10 + hl.x * hl.x * .010));
  col += vec3(1., .80, .52) * (cone * .50 + exp(-dot(hl, hl) * 1.6) * .8);
  col += vec3(1., .56, .24) * along * exp(-pow(q.y - 2., 2.) * .10) * .13;
  // smoke, blown back over the coaches and thinning out
  float u = q.x - .9;
  if (u > 0. && u < 62. && q.y > 3. && q.y < 22.) {
    float rise = 4.6 + 5.6 * (1. - exp(-u * .10)) + u * .035, w = .45 + 3.2 * (1. - exp(-u * .08)) + u * .030;
    vec2 sq = vec2(u * .22 + t * 1.05, q.y * .30); float n = ifbm(sq + vec2(0., inoise(sq * .6 + t * .1)));
    float v = (q.y - rise) / w + (n - .5) * 1.5, body = exp(-v * v * .9) * bkS(.10, .52, n + .30 * exp(-u * .06)) * bkS(62., 14., u) * bkS(0., .5, u);
    vec3 lit = mix(vec3(.30, .37, .58), vec3(.66, .74, .94), bkS(-.5, 1., v)); lit = mix(lit, vec3(1., .56, .26), .55 * exp(-u * .28) + .18 * bkS(.2, -1., v) * along);
    col = mix(col, lit, min(body * 1.1, .86));
  }
  // snow, three depths of it
  for (int i = 0; i < 3; i++) {
    float fi = float(i), k = 34. - 11. * fi; vec2 d = f * vec2(1.7778, 1.) + pointerP() * .010 * fi;
    d.x += t * (.010 + .007 * fi) + .012 * sin(t * .5 + d.y * 5. + fi * 2.); d.y += t * (.030 + .020 * fi); d *= k;
    ivec2 id = ivec2(floor(d)); float h = ihash(id + 57 * i); if (h > .46) continue;
    float r = max(.035 + .05 * h, PX * k * .8), e = length(fract(d) - .2 - .6 * vec2(ihash(id + 11), ihash(id + 23)));
    col += vec3(.72, .82, 1.) * bkS(r, r * .2, e) * (.26 + .12 * fi);
  }
  return bkShade(col, p, .46, .36) * .92;
}
`),

  // Castle in the clouds: a walled castle on a crag above a sea of morning mist. Castle, crag and clouds were modelled and rendered in
  // Blender; the mist rolls, the flags fly, birds circle the towers and the lamps burn here.
  castle: shader(`
const float BK_H = 2304.;
${BAKED_SCENE}

vec3 caFlag(vec3 col, vec2 f, vec2 at, float size, vec3 paint, float t, float seed) {
  vec2 q = (f - at) * vec2(1.7778, 1.) / size; if (q.x < -.05 || q.x > 1.1 || abs(q.y) > .7) return col;
  float hold = bkS(0., .5, q.x), run = q.x * 6.5 - t * 4.2 + seed; q.y += hold * (.10 * sin(run) + .04 * sin(run * 1.7)) + q.x * .10;
  float w = .30 * (1. - q.x * .55), px = PX / size;
  float a = bkS(w + px, w - px, abs(q.y)) * step(0., q.x) * bkS(1. + px, 1. - px, q.x + abs(q.y) * -.35 + .10);
  return mix(col, paint * (.78 + .30 * cos(run) * hold), a);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.05, .645, .0); f = bkLean(f, vec2(.012, .006));
  vec4 m = bkMap(f, 0.);
  // open sky and mist move, stone does not
  float low = bkS(.36, .22, f.y), sky = bkS(.4, .95, m.b);
  vec3 still = bkPic(f), col = still;
  if (sky > .01) col = mix(still, bkSky(f, vec2(mix(.0020, .0042, low), 0.), 30., t, 1728.), sky);
  vec3 on = vec3(.94 + .10 * bkS(.3, .7, inoise(vec2(t * .08, 2.))), .84 + .26 * inoise(vec2(floor(f.x * 90.) + floor(f.y * 60.) * 7., t * 2.1)), 1.);
  col = bkLight(col, f, on);
  // flags on the high towers
  col = caFlag(col, f, vec2(0.63056, 0.52457), 0.03, vec3(.72, .10, .12), t, 0.0);
  col = caFlag(col, f, vec2(0.54289, 0.61031), 0.028, vec3(.86, .60, .16), t, 2.1);
  col = caFlag(col, f, vec2(0.58256, 0.90105), 0.028, vec3(.72, .10, .12), t, 4.2);
  col = caFlag(col, f, vec2(0.61020, 0.98202), 0.034, vec3(.72, .10, .12), t, 6.3);
  col = caFlag(col, f, vec2(0.22878, 0.59225), 0.03, vec3(.86, .60, .16), t, 8.4);
  // mist climbing the crag and sliding past the bridge
  float a = ifbm(vec2(f.x * 3. - t * .028, f.y * 6. + t * .012)), b = ifbm(vec2(f.x * 5.5 - t * .045 + 7., f.y * 10. - t * .008));
  float mist = bkS(.36, .78, a * .6 + b * .5 + (.30 - f.y) * .9) * bkS(.50, .16, f.y);
  col = mix(col, mix(vec3(.62, .60, .62), vec3(.98, .84, .68), bkS(.9, .1, f.x) * .8 + .2), mist * .62);
  float veil = bkS(.50, .85, ifbm(vec2(f.x * 2.2 - t * .016 + 20., f.y * 5.))) * bkS(.30, .48, f.y) * bkS(.80, .52, f.y) * sky;
  col = mix(col, vec3(.94, .80, .66), veil * .12);
  // birds, turning round the keep
  for (int i = 0; i < 7; i++) {
    float n = float(i), w = t * (.16 + .02 * n) + n * 1.9; vec2 c = vec2(.625, .80) + vec2(cos(w) * (.075 + .012 * n), sin(w) * .030 + .010 * n - .03);
    float s = .0062 * (1. + .35 * sin(w)), beat = sin(t * (6. + n * .4) + n * 2.) * bkS(-.3, .5, sin(t * .5 + n * 2.3)); vec2 q = (f - c) * vec2(1.7778, 1.) / s;
    if (abs(q.x) > 1.3 || abs(q.y) > 1.3 || (sin(w) > .0 && m.b < .5)) continue;
    float y = abs(q.x) * (.35 + .45 * beat) - q.x * q.x * .35, th = .16 * (1. - abs(q.x)) + .02, e = PX / s;
    col = mix(col, vec3(.10, .11, .15), bkS(th + e, th - e * .4, abs(q.y - y)) * step(abs(q.x), 1.) * .85);
  }
  // the sun, low on the left behind it all
  col += vec3(1., .70, .40) * exp(-length((f - vec2(.10, .52)) * vec2(1.7778, 1.)) * 2.2) * .16;
  return bkShade(col, p, .34, .36) * .86;
}
`),

  // Star trails: an observatory on a bare ridge, the whole sky turning over it the way a long exposure shows it. The ridge was modelled
  // and rendered in Blender; the stars are drawn here.
  startrails: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}
const vec2 ST_POLE = vec2(1.232, .845);        // the still point of the sky, in picture heights

// One shell of rings: how bright the trails are at radius r and angle a (turns). Each ring holds a few stars, each dragging its arc.
vec3 stShell(float r, float a, float n, float t, float expo, float seed) {
  float k = r * n, id = floor(k), y = fract(k) - .5; vec3 c = vec3(0.);
  float px = PX * n, slots = 2. + floor(min(id, 60.) * .16);
  vec3 h = vec3(ihash(ivec2(int(id), int(seed))), ihash(ivec2(int(id), int(seed) + 7)), ihash(ivec2(int(id), int(seed) + 13)));
  if (h.x > .86) return c;
  float s = a * slots + h.y * 17. - t * .0021 * slots, slot = floor(s), u = fract(s);   // u runs back from the star's head along its trail
  float g = ihash(ivec2(int(id) * 31 + int(mod(slot, slots)), int(seed) + 3)), len = expo * (.45 + .55 * g) * slots * .30;
  float along = 1. - u; float on = bkS(len, len * .25, along) * bkS(0., .004 * slots / max(r, .05), along);
  float w = max(.035 + .15 * g * g * g, px * .62); float line = bkS(w + px * .8, max(w - px * .8, 0.), abs(y - (h.z - .5) * .5));
  float head = exp(-along * 6.2831853 * r / slots * 260.) * .9;
  vec3 tint = h.z < .24 ? vec3(1., .66, .38) : h.z < .62 ? vec3(.62, .78, 1.) : h.z < .74 ? vec3(1., .86, .56) : vec3(.95, .95, .97);
  return tint * line * on * (.10 + .85 * g * g * g + head * (.3 + .7 * g)) * min(1., .16 / max(px, .01));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.22, .66, -.088); vec2 far = f; f = bkLean(f, vec2(.012, .006));
  vec4 m = bkMap(f, 0.); float sky = bkS(.35, .85, m.b);
  vec3 on = vec3(.86 + .16 * inoise(vec2(t * .7, 1.)), 1., .80 + .4 * inoise(vec2(floor(f.x * 300.), t * 1.1)));
  vec3 col = bkLight(bkPic(f), f, on);
  if (sky > .01) {
    vec2 q = far * vec2(1.7778, 1.) - ST_POLE; float r = length(q), a = atan(q.y, q.x) / 6.2831853 + .5;
    // the shutter stays open a minute and a half, closes, and opens again
    float T = t / 48. + .62, g = fract(T), expo = mix(.05, 1., 1. - pow(1. - g, 2.)) * bkS(1., .955, g) + .05 * bkS(.955, 1., g);
    vec3 s = stShell(r, a, 58., t, expo, 11.) + stShell(r + .003, a + .37, 101., t, expo, 47.) * .75 + stShell(r + .001, a + .71, 163., t, expo, 83.) * .45;
    float up = bkS(.30, .52, f.y);
    // the milky way, smeared round with it
    float band = ifbm(vec2(r * 7. + 3., 2. + 1.6 * sin((a - t * .0021) * 6.2831853) + r * 2.)); col += vec3(.10, .12, .26) * bkS(.42, .80, band) * up * sky * .55;
    col += s * sky * (.25 + .75 * up) * .72;
    float pd = length(q); col += vec3(1., .96, .88) * (bkS(.0030 + PX, .0022, pd) + exp(-pd * pd * 9000.) * .35) * sky;
  }
  // the dome's red light breathing on the air above its shutter
  vec2 d = (f - vec2(0.693, 0.600)) * vec2(1.7778, 1.); d = rot(-.42) * d; float beam = bkS(0., .02, d.y) * exp(-d.y * 4.2) * exp(-d.x * d.x / (.0009 + d.y * d.y * .035));
  col += vec3(1., .24, .10) * beam * .13 * on.x;
  // ground mist in the valley
  float mist = bkS(.45, .8, ifbm(vec2(f.x * 3.4 - t * .012, f.y * 14.))) * bkS(.50, .28, m.r) * bkS(.05, .12, m.r) * bkS(.58, .40, f.y) * (1. - sky);
  col = mix(col, vec3(.16, .17, .28), mist * .5);
  return bkShade(col, p, .42, .34) * .95;
}
`),

  // Tulip fields: bands of tulips under a spring sky, windmills turning along a canal. Fields, mills and clouds were modelled and
  // rendered in Blender; the sails turn, the wind runs over the flowers, cloud shadows pass and petals blow by here.
  tulips: shader(`
const float BK_H = 3072.;
${BAKED_SCENE}

vec3 tuSails(vec3 col, vec2 f, vec2 at, float half_, float turn, float dim, float px) {
  vec2 q = (f - at) * vec2(1.7778, 1.) / (half_ * 1.7778); if (dot(q, q) > 1.02) return col;
  vec4 s = bkCut(rot(turn) * q * .5 + .5, vec4(4., 1732., 760., 760.), clamp(log2(px * 760. / (2. * half_ * 1.7778)), 0., 5.));
  return col * (1. - s.a) + mix(s.rgb, vec3(.52, .58, .60) * s.a, dim);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float wide = max(1., u_res.x / u_res.y / 1.7778), px = PX / (1.05 * wide);
  vec2 f = bkAt(p, 1.05, .665, .0); f = bkLean(f, vec2(.010, .004));
  vec4 m = bkMap(f, 0.); float near = m.r, sky = bkS(.4, .95, m.b);
  float field = bkS(.375, .350, f.y) * (1. - sky);
  // gusts cross the field: the heads lean together, and show their light side
  float z = 1. / max(.392 - f.y, .02), gust = inoise(vec2((f.x - .5) * z * .55 - t * .42, z * .50 + t * .05)) * .65 + inoise(vec2((f.x - .5) * z * 1.6 - t * .85, z * 1.3)) * .35;
  vec2 at = f + field * vec2((gust - .5) * .0050 + .0011 * sin(t * 2.3 + f.x * 260. + f.y * 400.), (gust - .5) * -.0012) * (.30 + near);
  vec3 col = bkPic(at);
  if (sky > .01) col = mix(col, bkSky(f, vec2(.0024, 0.), 26., t, 2496.), sky);
  col *= 1. + field * (gust - .48) * .42;
  // the shadows of the clouds
  float sh = bkS(.44, .64, ifbm(vec2((f.x - .5) * z * .10 - t * .020, z * .16 + 3.)));
  col *= 1. - (1. - sky) * sh * .34 * bkS(.42, .30, f.y);
  // the canal
  col += vec3(.10, .13, .14) * m.g * inoise(vec2(f.x * 90. + t * .6, f.y * 420. - t));
  float T = t * .34;
  col = tuSails(col, f, vec2(.51007, .56046), .0494, T * .9 + 1.1, .42, px);
  col = tuSails(col, f, vec2(.86709, .59297), .0741, T * 1.1 + .3, .24, px);
  col = tuSails(col, f, vec2(.37515, .58464), .0761, T * .95 + .7, .18, px);
  col = tuSails(col, f, vec2(.66446, .62641), .1077, T + .2, .04, px);
  // petals on the wind
  for (int i = 0; i < 3; i++) {
    float fi = float(i), k = 7. - 1.7 * fi; vec2 d = f * vec2(1.7778, 1.) + pointerP() * .012 * fi;
    d.x -= t * (.050 + .022 * fi); d.y += t * .008 + .020 * sin(t * .7 + d.x * 5. + fi * 2.); d *= k;
    ivec2 id = ivec2(floor(d)); float h = ihash(id + 57 * i); if (h > .30) continue;
    vec2 q = fract(d) - .25 - .5 * vec2(ihash(id + 11), ihash(id + 23)); q = rot(t * (1. + 2. * h) + h * 40.) * q; float r = .026 + .07 * h;
    float a = bkS(r + PX * k, r - PX * k, length(vec2(q.x + q.y * q.y * 9. * (h * 6. - 1.), q.y * (1.7 + .9 * sin(t * 2.1 + h * 50.)) * (1. + q.x * 9.)))) * bkS(.10, .30, f.y);
    vec3 c = h < .10 ? vec3(.88, .20, .30) : h < .20 ? vec3(.96, .56, .14) : vec3(.92, .52, .64); col = mix(col, c * (.75 + .25 * sin(t * 2.1 + h * 50.)), a * .88);
  }
  return bkShade(col, p, .34, .36) * .90;
}
`),

  // Sky islands: slabs of meadow and rock hanging in an evening sky, water pouring off their edges into the clouds. All of it was
  // modelled and rendered in Blender; the water falls, the clouds roll and birds pass here.
  islands: shader(`
const float BK_H = 3328.;
${BAKED_SCENE}

// exactly how near the scene is here
float skNear(vec2 f) { return textureLod(u_sprite, vec2(clamp(f.x, .001, .999), (2304.5 + (1. - clamp(f.y, .112, .999)) * 1152.) / BK_H), 0.).r; }
// a fall from lip to foot, w half its width at the lip, near how close it hangs: threads that part as they speed up, then spray, then a drift of mist
vec3 skFall(vec3 col, vec2 f, vec2 lip, vec2 foot, float w, float near, float t, float seed) {
  float v = (lip.y - f.y) / (lip.y - foot.y); if (v < -.02 || v > 1.25) return col; float s = sqrt(max(v, 0.)), mid = lip.x + (foot.x - lip.x) * s + .5 * w * sin(v * 5. - t * .5 + seed) * v, open = 1. + 1.1 * v + 2.6 * v * v, x = (f.x - mid) / (w * open); if (abs(x) > 3.) return col;
  float seen = bkS(.012, .004, skNear(f) - near), fine = clamp(w * 2.0 / (PX * 5.), .25, 1.), fell = s * 7. - t * 1.15;                      // seen: nothing nearer in the way
  float a = inoise(vec2(x * 3.2 + seed, fell * 1.1)), b = inoise(vec2(x * 8.5 + seed * 3., fell * 2.1 + 4.)), c = inoise(vec2(x * 19. + seed * 7., fell * 3.6)); float th = mix(.62, a * .42 + b * .36 + c * .22, fine);
  float ragged = abs(x) + (b - .5) * (.18 + .5 * v), body = bkS(1.02, .80 - .25 * v, ragged) * bkS(-.012, .012, v), gap = bkS(.05 + .62 * bkS(.10, .85, v), .30 + .62 * bkS(.10, .85, v), th + .16), water = body * mix(1., gap, bkS(.04, .30, v)) * bkS(.92, .42, v);
  vec3 lit = mix(vec3(.50, .60, .74), vec3(1., .965, .93), bkS(.28, .74, th + .20 * (x * -.6 + .2))); lit *= .84 + .16 * bkS(.9, -.6, x); lit = mix(lit, vec3(.96, .80, .78), bkS(.25, .95, v) * .55); lit = mix(lit, col, (1. - near) * .30);
  col = mix(col, lit, water * .95 * seen);
  float mv = ifbm(vec2(x * .9 + seed, v * 5. - t * .22)), mist = exp(-x * x * .55) * bkS(.22, .66, v) * bkS(1.22, .74, v) * bkS(.24, .72, mv + .12); return mix(col, vec3(.97, .83, .82), mist * .62 * seen * mix(.7, 1., near));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float wide = max(1., u_res.x / u_res.y / 1.7778);
  vec2 f = bkAt(p, 1.06, .62, .0); f = bkLean(f, vec2(.016, .008));
  // everything floats: near islands bob a little, each part of the sky in its own time
  float near0 = bkMap(f, 3.).r; f.y += sin(t * .27 + floor(near0 * 6.) * 2.1) * .0016 * near0;
  vec4 m = bkMap(f, 0.); float sky = bkS(.4, .95, m.b), fall = m.g * (1. - bkS(.4, .95, m.b));
  vec3 col = bkPic(f);
  if (sky > .01) col = mix(col, bkSky(f, vec2(mix(.0020, .0036, bkS(.35, .15, f.y)), 0.), 28., t, 1728.), sky);
  // the streams running to the lips
  if (fall > .2) { float a = inoise(vec2(f.x * 420., f.y * 300. + t * 2.)); col += vec3(.16, .20, .20) * bkS(.55, .85, a) * bkS(.2, .5, fall); }
  col = bkLight(col, f, vec3(.93 + .10 * inoise(vec2(t * .09, 2.)), 1., 1.));
  col = skFall(col, f, vec2(0.44400, 0.62021), vec2(0.44446, 0.37096), 0.00332, 0.5147, t, 0.0);
  col = skFall(col, f, vec2(0.84189, 0.60398), vec2(0.84573, 0.29971), 0.00484, 0.5446, t, 3.7);
  col = skFall(col, f, vec2(0.13094, 0.63696), vec2(0.12605, 0.31627), 0.00502, 0.6171, t, 7.4);
  col = skFall(col, f, vec2(0.52116, 0.85982), vec2(0.52301, 0.53466), 0.00336, 0.6259, t, 11.1);
  col = skFall(col, f, vec2(0.79126, 0.82520), vec2(0.78957, 0.52084), 0.00403, 0.7258, t, 14.8);
  col = skFall(col, f, vec2(0.31538, 0.69783), vec2(0.31505, 0.29013), 0.00553, 0.7767, t, 18.5);
  col = skFall(col, f, vec2(0.48272, 0.64356), vec2(0.46324, 0.29412), 0.00220, 0.9042, t, 22.2);
  col = skFall(col, f, vec2(0.79386, 0.64551), vec2(0.81296, 0.17658), 0.00247, 0.9512, t, 25.9);
  col = skFall(col, f, vec2(0.58994, 0.66535), vec2(0.58106, -0.10840), 0.01365, 0.9752, t, 29.6);
  // mist rising off the clouds and round the lower rocks
  float a = ifbm(vec2(f.x * 3. - t * .024, f.y * 7. + t * .008)), b = ifbm(vec2(f.x * 6. - t * .04 + 4., f.y * 12.));
  float mist = bkS(.42, .80, a * .6 + b * .5 + (.26 - f.y) * .7) * bkS(.46, .12, f.y);
  col = mix(col, vec3(.93, .66, .60), mist * .50);
  // birds in a loose line
  for (int i = 0; i < 6; i++) {
    float n = float(i), T = t * .013 + .52 - n * .011 + .003 * sin(n * 5.); vec2 c = vec2(fract(T) * 1.3 - .15, .80 + .05 * sin(T * 9.) - abs(n - 2.) * .008);
    float s = .0075, beat = sin(t * 5.2 + n * 1.7); vec2 q = (f - c) * vec2(1.7778, 1.) / s; if (abs(q.x) > 1.3 || abs(q.y) > 1.3) continue;
    float y = abs(q.x) * (.32 + .42 * beat) - q.x * q.x * .30, th = .15 * (1. - abs(q.x)) + .02, e = PX / s; col = mix(col, vec3(.93, .95, .94), bkS(th + e, th - e * .4, abs(q.y - y)) * step(abs(q.x), 1.) * .9);
  }
  col += vec3(1., .72, .42) * exp(-length((f - vec2(.06, 1.05)) * vec2(1.7778, 1.)) * 1.9) * .16;
  return bkShade(col, p, .44, .40) * .92;
}
`),

  // Ringed planet: a banded giant and its rings standing over the shore of a frozen moon. The moon's rocks, ice, lake and crystals were
  // modelled and rendered in Blender; the planet, its rings, their reflection in the lake and the stars are drawn here.
  ringed: shader(`
const float BK_H = 2304.;
${BAKED_SCENE}
// where the lake is, to the pixel
float rpLake(vec2 f) { return f.y > .495 ? 0. : bkS(.35, .75, textureLod(u_sprite, vec2(clamp(f.x, .001, .999), (1728. + clamp(1152. * (1. - f.y) - 576., .6, 575.4)) / BK_H), 0.).r); }
const vec2 RP_C = vec2(1.130, .735);           // the planet's middle on the picture, in picture heights
const float RP_R = .235, RP_IN = 1.32, RP_OUT = 2.35, RP_SQ = .235;

float rpRing(float r) {                                             // how thick the rings are at r planet radii
  if (r < RP_IN || r > RP_OUT) return 0.;
  float x = (r - RP_IN) / (RP_OUT - RP_IN), a = inoise(vec2(x * 26., 2.)) * .55 + inoise(vec2(x * 90., 5.)) * .30 + inoise(vec2(x * 260., 9.)) * .15;
  float d = bkS(.0, .10, x) * bkS(1., .97, x) * (.35 + .85 * a) * mix(.55, 1., bkS(.12, .30, x));
  return d * (1. - .92 * bkS(.018, .008, abs(x - .63))) * (1. - .7 * bkS(.007, .002, abs(x - .86)));
}
// The sky at q (picture heights): stars, planet, rings. aa is a pixel.
vec3 rpSky(vec2 q, float t, float aa, float st) {
  vec3 L = normalize(vec3(-.80, .30, .42)); vec2 d = rot(.36) * (q - RP_C) / RP_R; float r2 = dot(d, d), px = aa / RP_R;
  vec3 col = vec3(0.); float hit = bkS(1. + px, 1. - px, sqrt(r2));
  // the ring plane, tipped toward us: near half in front of the planet, far half behind
  vec2 e = vec2(d.x, d.y / RP_SQ); float rr = length(e), ring = rpRing(rr); bool front = d.y < 0.;
  if (hit < 1. && st > 0.) { col += (vec3(.80, .90, 1.) * stars(q, 24., .30, t) + vec3(1., .86, .70) * stars(q + 5., 11., .20, t)) * st * (1. - ring * .85); }
  // rings: lit on their sunny side, dark where the planet's shadow falls across them
  vec3 rp = vec3(e.x, -e.y * sqrt(1. - RP_SQ * RP_SQ), e.y * RP_SQ); rp = vec3(d.x, d.y, -e.y * sqrt(1. - RP_SQ * RP_SQ)); float along = dot(rp, L), off = length(rp - L * along);
  float shade = along < 0. ? bkS(.94, 1.05, off) : 1.; float x = clamp((rr - RP_IN) / (RP_OUT - RP_IN), 0., 1.);
  vec3 rc = mix(vec3(.52, .43, .34), vec3(.96, .86, .70), inoise(vec2(x * 34., 13.))); rc = mix(rc, vec3(.62, .74, .72), bkS(.55, 1., x) * .5) * (.10 + .90 * shade) * .86;
  float glit = .9 + .2 * inoise(vec2(atan(e.y, e.x) * 60. + t * .25, x * 40.)); rc *= glit;
  if (!front) col = mix(col, rc, ring * (1. - hit));
  if (hit > 0.) {
    vec3 n = vec3(d, sqrt(max(1. - r2, 0.))); float c = cos(1.33), s = sin(1.33); float lat = n.y * s + n.z * -c * .0 + n.z * .235, lon = atan(n.x, n.z) + t * .010;
    // cloud bands, their edges curling into each other
    float w = (ifbm(vec2(lon * 3.2 + 40., lat * 9.)) - .5) * .13 + (inoise(vec2(lon * 11. + 90., lat * 26.)) - .5) * .035, b = lat + w * (1. - .5 * abs(lat));
    float n1 = inoise(vec2(b * 9., 3.)), n2 = inoise(vec2(b * 24., 7.)), n3 = inoise(vec2(b * 60., 1.));
    vec3 pc = mix(vec3(.10, .27, .28), vec3(.86, .80, .64), bkS(.30, .72, n1 * .6 + n2 * .4)); pc = mix(pc, vec3(.70, .37, .20), bkS(.60, .84, n2 * .6 + n3 * .4) * .75); pc = mix(pc, vec3(.05, .20, .23), bkS(.42, .95, abs(lat)));
    vec2 so = vec2(mod(lon - 40. + 3.14159, 6.28318) - 3.14159 + .35, (lat + .30) * 2.2); float spot = length(so); pc = mix(pc, mix(vec3(.88, .56, .34), vec3(.52, .20, .12), bkS(.10, .20, abs(spot - .17))), bkS(.30, .24, spot) * .85);
    float nl = dot(n, L), day = bkS(-.10, .75, nl), limb = pow(1. - n.z, 3.);
    vec3 pl = pc * (.012 + 1.10 * day) + vec3(.30, .62, .62) * limb * (.10 + .75 * bkS(-.2, .6, nl));
    // the rings' shadow, a dark band bent over the clouds
    vec3 N = vec3(0., sqrt(1. - RP_SQ * RP_SQ), RP_SQ); float dn = dot(L, N), h = -dot(n, N) / dn; if (h > 0.) pl *= 1. - .72 * rpRing(length(n + L * h));
    pl += vec3(.02, .035, .04) * (1. - day);                        // moonlight off the rings on the night side
    col = mix(col, pl, hit);
  }
  col += vec3(.24, .52, .52) * exp(-max(sqrt(r2) - 1., 0.) * 7.) * (1. - hit) * bkS(-1.1, .9, dot(normalize(d + 1e-4), normalize(L.xy))) * .34;
  if (front) col = mix(col, rc, ring);
  // two small moons
  vec2 a1 = q - RP_C - vec2(-.640, .115) - vec2(sin(t * .012), 0.) * .02; float ra = .0145; if (dot(a1, a1) < ra * ra * 1.4) { vec3 n = vec3(a1 / ra, sqrt(max(1. - dot(a1, a1) / ra / ra, 0.))); col = mix(col, vec3(.72, .70, .64) * (.04 + bkS(-.05, .8, dot(n, L))) * (.8 + .3 * inoise(n.xy * 5.)), bkS(ra + aa, ra - aa, length(a1))); }
  vec2 a2 = q - RP_C - vec2(.335, -.030); float rb = .0072; col = mix(col, vec3(.80, .62, .46) * (.1 + bkS(rb, -rb, a2.x * .8 - a2.y * .3)), bkS(rb + aa, rb - aa, length(a2)));
  return col;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float wide = max(1., u_res.x / u_res.y / 1.7778), aa = PX / (1.05 * wide);
  vec2 f = bkAt(p, 1.05, .64, .0); vec2 far = f + pointerP() * .003; f = bkLean(f, vec2(.012, .006));
  vec4 m = bkMap(f, 0.); float sky = bkS(.35, .85, m.b), lake = rpLake(f);
  vec2 at = f, r = vec2(0.);
  if (lake > .01) { float k = mix(300., 70., m.r); r = vec2(inoise(vec2(f.x * k * .4 + t * .12, f.y * k * 2.4 - t * .30)), inoise(vec2(f.x * k * .7 - t * .16, f.y * k * 3.4 + t * .24))) - .5; at = f + r * vec2(.0022, .0036) * lake; at = mix(f, at, rpLake(at)); }
  vec3 on = vec3(1., .72 + .34 * sin(t * .8 + f.x * 11.), 1.);             // the crystals' own light, coming and going
  vec3 pic = bkPic(at), col = bkLight(pic, at, on) * .92;
  if (sky > .01) { float low = bkS(.52, .72, f.y); col = mix(col, col * .62 + rpSky(far * vec2(1.7778, 1.), t, aa, low) * mix(.70, 1., low), sky); }
  // the lake holds it all upside down, where nothing on the far shore stands in the way
  if (lake > .01) {
    vec2 u = vec2(at.x, 2. * 0.3470 - at.y) + r * vec2(.010, .030); float open = bkMap(u, 1.).b, seen = bkS(.5, .95, open) * bkS(1.02, .96, u.y);
    if (seen > .01) col += rpSky(u * vec2(1.7778, 1.), t, aa * 2.5, 0.) * lake * seen * .50;
  }
  // haze on the ice, drifting
  float mist = bkS(.44, .80, ifbm(vec2(f.x * 3. - t * .010, f.y * 13.))) * bkS(.40, .16, m.r) * bkS(.02, .06, m.r) * (1. - sky); col = mix(col, vec3(.26, .36, .35), mist * .40);
  return bkShade(col, p, .40, .36) * .95;
}
`),

  // Jellyfish: a bloom of them rising through dark water. The three kinds were modelled and rendered in Blender; they pulse, trail and
  // drift here, and the water, its light and its motes are drawn here.
  jelly: shader(`
uniform sampler2D u_sprite;
float jS(float a, float b, float x) { return smoothstep(a, b, x); }

// One jelly: q from the top of its bell, in its own heights, x to the right and y down. ph is its beat (0..1), quick in and slow out.
vec4 jJelly(vec2 q, float kind, float t, float ph, float seed, float lod) {
  float squeeze = ph < .32 ? jS(0., .32, ph) : 1. - jS(.32, 1., ph);
  float bell = kind > 1.5 ? .19 : .215, y = q.y;
  // the bell narrows and lengthens as it closes; what hangs below follows late and is flung a little
  float below = max(y - bell * .8, 0.);
  float late = fract(ph - min(below * .55, .8)), pull = late < .32 ? jS(0., .32, late) : 1. - jS(.32, 1., late);
  float wide = mix(1. + .14 * (1. - squeeze) - .20 * squeeze * jS(.0, bell, y), 1. + .20 * (1. - pull) - .16 * pull, jS(bell * .7, bell * 1.3, y));
  float sway = below * below * .34 * sin(t * .42 + seed - y * 3.) + below * .055 * sin(t * .95 + seed * 2. - y * 9.) + .010 * below * sin(t * 1.7 + seed - y * 24.);
  vec2 s = vec2((q.x - sway) / wide, y * (1. - .10 * squeeze * jS(0., bell, y)) - .012 * squeeze + .018 * pull * jS(.2, .5, y));
  vec2 c = vec2(s.x * 2. + .5, s.y + .045); if (c.x < .01 || c.x > .99 || c.y < .003 || c.y > .996) return vec4(0.);
  vec4 k = textureLod(u_sprite, vec2((2. + 680. * (kind + c.x)) / 2048., c.y), lod);
  // the crown is wet glass: a soft window of light high on one side, a thin one along the other
  vec2 b = vec2(s.x / .140, (s.y + .012 - bell * .50) / (bell * .56)); float in_ = jS(1.02, .86, length(b * vec2(1., b.y < 0. ? 1. : .8))) * jS(bell * 1.02, bell * .80, s.y); vec2 h = rot(.55) * (b - vec2(-.40, -.36)); float gl = jS(1., .0, length(h * vec2(1.7, 4.2))) * .55 + jS(.10, .0, abs(length(b - vec2(-.06, .02)) - .86)) * jS(.15, .8, dot(normalize(b + 1e-4), vec2(.72, -.55))) * .30;
  k.rgb += vec3(.80, .90, 1.) * gl * in_ * jS(.04, .30, k.a) * (.55 + .45 * squeeze) * .55; return k;
}
// Where each one hangs, how tall it is and how near; farthest first.
vec4 jAt(int i) {
  return i == 0 ? vec4(0.300, 0.900, 0.09, 0.00)
    : i == 1 ? vec4(0.440, 0.740, 0.10, 0.00)
    : i == 2 ? vec4(0.620, 0.860, 0.10, 0.00)
    : i == 3 ? vec4(0.700, 0.620, 0.11, 0.00)
    : i == 4 ? vec4(0.900, 0.930, 0.14, 0.04)
    : i == 5 ? vec4(0.220, 0.560, 0.13, 0.05)
    : i == 6 ? vec4(0.520, 0.620, 0.15, 0.08)
    : i == 7 ? vec4(0.100, 0.360, 0.15, 0.08)
    : i == 8 ? vec4(0.360, 0.400, 0.16, 0.10)
    : i == 9 ? vec4(0.170, 0.950, 0.18, 0.15)
    : i == 10 ? vec4(0.670, 0.990, 0.20, 0.20)
    : i == 11 ? vec4(0.050, 0.700, 0.26, 0.35)
    : i == 12 ? vec4(0.470, 0.985, 0.25, 0.30)
    : i == 13 ? vec4(0.460, 0.300, 0.30, 0.40)
    : i == 14 ? vec4(0.975, 0.820, 0.42, 0.55)
    : i == 15 ? vec4(0.255, 0.400, 0.52, 0.65)
    : i == 16 ? vec4(0.600, 0.900, 0.50, 0.75)
    : vec4(0.795, 0.955, 0.86, 1.00);
}
float jKind(int i) { return i == 1 || i == 4 || i == 7 || i == 11 || i == 17 ? 0. : i == 0 || i == 2 || i == 6 || i == 9 || i == 10 || i == 13 || i == 14 ? 1. : 2.; }
vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, narrow = jS(.6, 1.5, aspect), sc = min(u_scroll, 3.); vec2 ptr = pointerP();
  // dark water, a cold light coming down from the right
  vec2 q = p + vec2(0., sc * .02); vec2 L = vec2(.42 * min(aspect, 1.8), .74); float up = jS(-.6, .7, p.y);
  vec3 col = mix(vec3(.014, .012, .062), vec3(.046, .062, .235), up); vec2 d = q - L; float dl = length(d);
  col += vec3(.10, .24, .58) * exp(-dl * 1.35) + vec3(.26, .10, .40) * exp(-length(p - vec2(.25 * aspect, .12)) * 2.2) * .42;
  float an = atan(d.x, -d.y), ray = inoise(vec2(an * 7. + t * .030, 1.)) * .6 + inoise(vec2(an * 17. - t * .045, 6.)) * .4; col += vec3(.16, .24, .60) * jS(.46, .86, ray) * exp(-dl * 1.05) * .62;
  float murk = ifbm(p * 1.6 + vec2(t * .010, -t * .016)); col *= .72 + .56 * murk;
  // motes, falling slowly
  for (int i = 0; i < 3; i++) {
    float n = float(i), k = 9. + 7. * n; vec2 g = (p + ptr * .012 * (3. - n) + vec2(.02 * sin(t * .2 + n), t * (.010 - .002 * n))) * k + n * 7.3; ivec2 id = ivec2(floor(g)); float h = ihash(id + 31 * i); if (h > .5) continue;
    float r = max(.018 + .03 * h, PX * k * .8), e = length(fract(g) - .2 - .6 * vec2(ihash(id + 5), ihash(id + 9))); col += vec3(.52, .62, 1.) * jS(r, r * .2, e) * (.10 + .20 * h) * (1. + .6 * sin(t * .8 + h * 60.));
  }
  for (int i = 0; i < 18; i++) {
    vec4 b = jAt(i); float n = float(i), h = ihash(ivec2(i, 3)), kind = jKind(i);
    // each beat carries it up a little; it sinks back in between, and over minutes it wanders
    float rate = .20 + .07 * h - .05 * b.w, beat = t * rate + h * 5., ph = fract(beat), lift = (ph < .32 ? jS(0., .40, ph) : 1. - jS(.32, 1., ph)) * .035 * b.z;
    float across = mix(.5 + (b.x - .80) * 1.4, b.x, narrow); vec2 c = vec2((across - .5) * max(aspect, .9) + .020 * sin(t * .061 + n * 2.1), b.y - .5 + lift + .020 * sin(t * .083 + n) + sc * (.02 + .05 * b.w)) + ptr * -.030 * b.w;
    vec2 w = p - c; if (abs(w.x) > b.z * .46 || w.y > b.z * .34 || w.y < -b.z * 1.12) continue;
    w = rot(.10 * sin(t * .13 + n * 1.7) + (h - .5) * .20) * w; float lod = clamp(log2(1360. * PX / b.z), 0., 5.) + (1. - b.w) * .5;
    vec4 j = jJelly(vec2(w.x, -w.y) / b.z, kind, t, ph, n * 1.9, lod);
    // light runs through it on the beat
    float glow = .74 + .50 * (ph < .32 ? jS(0., .32, ph) : 1. - jS(.32, .9, ph)) * exp(w.y / b.z * 3.);
    vec3 far = vec3(.050, .055, .20); vec3 cj = mix(j.rgb * glow * 1.15, far * j.a, .50 * (1. - b.w) * (1. - b.w));
    col = col * (1. - j.a * .72) + cj;
    vec3 tint = kind < .5 ? vec3(.80, .22, .60) : kind < 1.5 ? vec3(.95, .38, .16) : vec3(.20, .42, .95); vec2 o = vec2(w.x, w.y + b.z * .11) / b.z; col += tint * exp(-dot(o, o) * 26.) * .13 * glow * (.3 + .7 * b.w);
  }
  float shade = jS(.12, -.22, p.x / aspect) * jS(-.16, .12, p.y) * jS(.5, 1.3, aspect);
  col *= 1. - .34 * shade; col *= 1. - .34 * jS(-.10, .22, p.y) * (1. - jS(.5, 1.3, aspect));
  return col;
}
`),

  // Coral reef: a slope of coral in clear shallow water, fish going about their day. Reef and fish were modelled and rendered in
  // Blender; the fish swim, the sun's net plays over the coral, soft things sway and the light comes down through the water here.
  reef: shader(`
const float BK_H = 2248.;
${BAKED_SCENE}

// A fish: q in its own lengths, facing +x. It bends from the shoulders back.
vec4 rfFish(vec2 q, float kind, float t, float lod) {
  float back = max(.22 - q.x, 0.); q.y += back * back * .30 * sin(t - back * 5.); q.x /= 1. - .05 * abs(sin(t)) * step(q.x, .1);
  vec2 c = q * vec2(.62, 1.02) + .5; if (c.x < .01 || c.x > .99 || c.y < .02 || c.y > .98) return vec4(0.);
  return bkCut(c, vec4(mod(kind, 3.) * 400., 1728. + floor(kind / 3.) * 260., 400., 260.), lod);
}
float rfNet(vec2 q, float t) {                                      // the net of light sun and surface throw on everything below
  q += .32 * vec2(sin(q.y * 1.7 + t * .8), cos(q.x * 1.5 - t * .7)); float d = inoise(q + vec2(t * .20, -t * .10)) - inoise(q * 1.13 + vec2(5.3 - t * .16, 9.1 + t * .13)); return exp(-abs(d) * 7.5);
}
// Where the i-th roaming fish is: x and y on the picture, length, heading.
vec4 rfAt(float n, float t) {
  float h = ihash(ivec2(int(n), 5)), g = ihash(ivec2(int(n), 9)), dir = h < .5 ? 1. : -1., len = .034 + .030 * g, T = t * (.0085 + .006 * h) / (len * 18.) + g * 7.;
  float x = fract(T) * 1.3 - .15; if (dir < 0.) x = 1. - x; float y = .36 + .56 * fract(h * 7.3 + floor(T) * .37) + .020 * sin(T * 40. + h * 9.) ; return vec4(x, y, len, dir);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float wide = max(1., u_res.x / u_res.y / 1.7778), px = PX / (1.06 * wide);
  vec2 f = bkAt(p, 1.06, .72, .0); f = bkLean(f, vec2(.016, .008));
  vec4 m = bkMap(f, 0.); float near = m.r, sky = bkS(.35, .9, m.b), soft_ = m.g;
  vec2 at = f + soft_ * vec2(sin(t * .8 + f.x * 26. + f.y * 9.) + .5 * sin(t * 1.5 + f.x * 60.), .3 * sin(t * .9 + f.x * 40.)) * .0026 * (.4 + near);
  at += vec2(sin(f.y * 34. + t * .7), cos(f.x * 30. - t * .6)) * .00035;
  vec3 col = bkPic(at);
  // the net, laid over whatever faces up, finer with distance
  float d = mix(8., 26., bkS(.02, .62, f.y)); vec2 nq = vec2((f.x - .45) * d * 1.7, log(1. + f.y * 5.) * 15.); float net = .7 * rfNet(nq, t) + .4 * rfNet(nq * .53 + 7., t * .8);
  col *= 1. + (1. - sky) * (net * .95 - .24) * (.35 + .65 * bkS(.15, .5, near)) * bkS(.05, .45, dot(col, vec3(.33)));
  // open water: brighter toward the sun, shafts coming down through it
  vec2 s = (f - vec2(.60, 1.10)) * vec2(1.7778, 1.); float ds = length(s), an = atan(s.x, -s.y);
  float ray = inoise(vec2(an * 11. + t * .07, 2.)) * .55 + inoise(vec2(an * 27. - t * .10, 7.)) * .45, depth = 1. - near;
  col += vec3(.42, .92, .80) * (exp(-ds * 3.4) * .34 + bkS(.48, .86, ray) * exp(-ds * 1.7) * .34 * (.35 + .65 * depth));
  // a school of small silver fish, turning together
  for (int i = 0; i < 2; i++) {
    float n = float(i), T = t * (.030 - .008 * n) + n * 2.6; vec2 c = vec2(.44 + .34 * n + sin(T) * .20, .70 - .10 * n + .07 * sin(T * 1.9)), v = vec2(cos(T) * .20 * .030, cos(T * 1.9) * .07 * .057 * .5625); float dir = v.x > 0. ? 1. : -1., turn = bkS(.0, .0022, abs(v.x));
    vec2 q = (f - c) * vec2(1.7778, 1.); if (abs(q.x) > .30 || abs(q.y) > .16) continue;
    float cell = .036 - .008 * n; vec2 g = q / vec2(cell, cell * .46); g.x += .5 * mod(floor(g.y), 2.) + sin(floor(g.y) * 2.3) * .4; ivec2 id = ivec2(floor(g)); vec2 h = vec2(ihash(id + 5), ihash(id + 77 + i)); vec2 o = (floor(g) + .5 - vec2(.5 * mod(floor(g.y), 2.) + sin(floor(g.y) * 2.3) * .4, 0.)) * vec2(cell, cell * .46);
    float in_ = bkS(1., .72, length(o / vec2(.25, .115)) + .30 * (h.x - .5)); if (in_ < .02) continue;
    vec2 w = (fract(g) - .5 - (h - .5) * vec2(.62, .56)) * vec2(cell, cell * .46); w = rot(-atan(v.y, abs(v.x)) * dir * .8) * w; w.x *= dir / mix(.35, 1., turn);
    vec4 k = rfFish(w / (cell * .56 * (.75 + .5 * h.y)), 4., t * 9. + h.x * 40., clamp(log2(px * 400. * .62 / (cell * .56 * (.75 + .5 * h.y))), 0., 5.)); float flash = .72 + .7 * pow(.5 + .5 * sin(t * .9 + o.x * 22. + n), 6.);
    col = mix(col, k.rgb / max(k.a, .01) * flash * vec3(.75, .95, 1.), k.a * in_ * (.86 - .2 * n) * (1. - .9 * bkS(.55, .75, near)));
  }
  // and the rest, each on its own errand
  for (int i = 0; i < 9; i++) {
    float n = float(i); vec4 a = rfAt(n, t); vec2 w = (f - a.xy) * vec2(1.7778, 1.) / (a.z * 1.7778); if (abs(w.x) > .85 || abs(w.y) > .5) continue; w.x *= a.w; w = rot(.10 * sin(t * .5 + n)) * w;
    float kind = mod(n * 2. + 1., 6.); kind = kind == 4. ? 0. : kind == 1. && n > 5. ? 5. : kind; if (mod(n, 4.) == 2.) kind = 2.; if (n == 8.) kind = 0.;
    vec4 k = rfFish(w, kind, t * (5. + 2. * ihash(ivec2(i, 2))) + n, clamp(log2(px * 400. * .62 / (a.z * 1.7778)), 0., 5.)); float far = bkS(.064, .034, a.z);
    col = mix(col, mix(k.rgb / max(k.a, .01) * (.78 + .30 * net), vec3(.03, .30, .38), .40 * far), k.a);
  }
  // motes
  vec2 g = (f * vec2(1.7778, 1.) + vec2(t * .006, t * .004)) * 26.; ivec2 id = ivec2(floor(g)); float h = ihash(id); if (h < .3) { float r = max(.03, PX * 26. * .8); col += vec3(.6, .9, .9) * bkS(r, 0., length(fract(g) - .2 - .6 * vec2(ihash(id + 3), ihash(id + 8)))) * .22; }
  return bkShade(col, p, .42, .36) * .84;
}
`),

  // Glowing mushrooms: the forest floor at night from an ant's height, caps the size of houses. Mushrooms and forest were modelled and
  // rendered in Blender; each colour's glow swells and sinks on its own, spores leave the gills and mist crosses the floor here.
  mushrooms: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.16, .67, -.062); f = bkLean(f, vec2(.020, .010));
  vec4 m = bkMap(f, 0.); float near = m.r;
  f.x += m.g * .0014 * sin(t * .9 + f.x * 30. + f.y * 12.);
  vec3 col = bkPic(f);
  // a slow pulse runs across the wood from one mushroom to the next
  float wave = f.x * 5. + f.y * 1.6, br = .5 + .5 * sin(t * .75 - wave), br2 = .5 + .5 * sin(t * .75 - wave - 2.1), br3 = .5 + .5 * sin(t * .75 - wave - 4.2);
  col = bkLight(col, f, vec3(.45 + 1.10 * br * br * (3. - 2. * br), .45 + 1.10 * br2 * br2 * (3. - 2. * br2), .50 + 1.0 * br3 * br3 * (3. - 2. * br3)));
  // mist between the trunks and along the floor
  float a = ifbm(vec2(f.x * 3.2 - t * .030, f.y * 7. + t * .012)), b = ifbm(vec2(f.x * 6. + t * .022 + 9., f.y * 12.));
  float mist = bkS(.38, .85, a * .65 + b * .45) * bkS(.62, .26, abs(f.y - .20) * 1.6) * (1. - .75 * near); vec3 glow = textureLod(u_sprite, vec2(clamp(f.x, .02, .98), (1. - clamp(f.y + .10, .02, .98)) * 1151. / BK_H), 6.).rgb;
  col += (glow * .9 + vec3(.02, .05, .07)) * mist * .55;
  // spores: three depths of them, drifting up and round; the near ones are out of focus
  for (int i = 0; i < 3; i++) {
    float n = float(i), s = n == 0. ? 34. : n == 1. ? 19. : 7.; vec2 g = f * vec2(1.7778, 1.) + pointerP() * (.004 + .012 * n); g += vec2(.012 * sin(t * .4 + f.y * 9. + n * 2.), -t * (.010 + .006 * n)); g *= s; ivec2 id = ivec2(floor(g)) + 60 * i; float h = ihash(id); if (h > (n == 2. ? .16 : .42)) continue;
    vec2 o = .25 + .5 * vec2(ihash(id + 5), ihash(id + 11)) + .16 * vec2(sin(t * .6 + h * 90.), cos(t * .5 + h * 50.)); float d = length(fract(g) - o), r = n == 0. ? .055 : n == 1. ? .060 : .13, tw = .55 + .45 * sin(t * (1.1 + h * 2.) + h * 70.);
    vec3 c = fract(h * 37.) < .5 ? vec3(.35, 1., .86) : fract(h * 37.) < .8 ? vec3(.74, .50, 1.) : vec3(1., .66, .30); float k = n == 2. ? bkS(r, r * .55, d) * .10 : bkS(max(r, PX * s), 0., d) * .95 + exp(-d * d * 60.) * .16; col += c * k * tw * bkS(.05, .25, f.y) * (n == 2. ? 1. : bkS(.98, .55, f.y));
  }
  return bkShade(col, p, .34, .40) * 1.04;
}
`),

  // Supercell: one rotating storm the size of a county over wheat at the end of the day. Storm, farm and fields were modelled and
  // rendered in Blender; here the storm turns, lightning goes off inside it and now and then reaches the ground, and wind crosses the crop.
  supercell: shader(`
const float BK_H = 2304.;
${BAKED_SCENE}
const float SC_BASE = .47;                    // where the storm's foot sits on the picture

// One discharge every "every" seconds or so: a hard flicker, then an afterglow. Returns how lit it is.
float scFlash(float t, float every, float seed) {
  float n = floor(t / every + seed), h = ihash(ivec2(int(n), 31 + int(seed * 100.))), x = (fract(t / every + seed) - h * .55) * every; if (x < 0.) return 0.;
  float beat = .55 + .45 * step(.5, ihash(ivec2(int(x * 22.), int(n)))); return exp(-x * 3.2) * mix(1., beat, bkS(.5, .0, x));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.05, .64, .0); f = bkLean(f, vec2(.012, .006));
  vec4 m = bkMap(f, 0.);
  // the storm turns: its near face goes by left to right, quickest in the middle and still at the edge, so the outline holds
  float y = f.y - SC_BASE, half_ = mix(.12, .27, bkS(.0, .16, y)) - .03 * bkS(.18, .32, y) * bkS(.52, .34, y) + .17 * bkS(.34, .66, y), x = (f.x - .572) / half_, face = pow(max(1. - x * x, 0.), .8);
  float sky = m.b * (1. - bkS(.02, .10, bkShare(f).g));
  // wind in the wheat: long waves running away over the field
  vec2 w = f; float crop = m.g * bkS(.50, .30, f.y), gust = ifbm(vec2(f.x * 5. / max(.53 - f.y, .08) * .22 - t * .32, log(max(.53 - f.y, .012)) * 2.2 + t * .10));
  w.x += crop * (.0022 * sin(t * 1.9 + f.x * 60. + f.y * 90.) + .0065 * (gust - .45)) * (1.2 - 1.8 * f.y); w.y -= crop * .0035 * (gust - .45);
  vec3 col = sky > .01 ? mix(bkPic(w), bkSky(f, vec2(.0058 * face * mix(1., .55, bkS(.3, .6, y)), .0004 * face), 11., t, 1728.), sky) : bkPic(w);
  col *= 1. + crop * (gust - .48) * 1.1;
  // lightning. The still (reduced motion) has the bolt half way down its fade
  float a = scFlash(t, 5.3, .13), b = scFlash(t, 8.6, .285), still = exp(-abs(t - 6.5) * 3.) * .55; b = max(b, still); a = max(a, .5 * still);
  col = bkLight(col, f, vec3(.10 + 2.6 * a + 1.1 * b, .02 + 2.9 * b, 1.));
  col += vec3(.45, .58, .80) * (a * .10 + b * .14) * sky;
  // dust off the road and chaff on the wind
  for (int i = 0; i < 2; i++) { float s = 15. + 13. * float(i); vec2 g = (f * vec2(1.7778, 1.) - vec2(t * (.10 - .03 * float(i)), .012 * sin(t * .7))) * s; ivec2 id = ivec2(floor(g)) + 40 * i; float h = ihash(id); if (h < .22) col += vec3(1., .74, .40) * bkS(max(.05, PX * s), 0., length((fract(g) - .2 - .6 * vec2(ihash(id + 3), ihash(id + 9))) * vec2(.45, 1.))) * .34 * bkS(.74, .42, f.y); }
  return bkShade(col, p, .40, .40) * .95;
}
`),

  // Dandelions: a meadow from the height of the grass as the sun goes. Every seed head was modelled and rendered in Blender; here the
  // wind crosses the grass, takes seeds off the biggest head and carries them away, and the last light burns through the trees.
  dandelions: shader(`
const float BK_H = 2128.;
${BAKED_SCENE}

vec4 ddSeed(vec2 q, float kind, float lod) { return bkCut(q * vec2(1., 1.) + .5, vec4(kind * 400., 1728., 400., 400.), lod); }

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.06, .68, .0); f = bkLean(f, vec2(.022, .010)); float px = PX / 1.06;
  vec4 m = bkMap(f, 0.);
  // gusts: a front crosses the meadow, everything bows a little and comes back
  float gust = .5 + .5 * sin(t * .55 - f.x * 2.2) , puff = bkS(.35, 1., gust), bend = m.g * bkS(-.05, .75, f.y + .25);
  vec2 w = f; w.x -= bend * (.0050 * puff + .0016 * sin(t * 2.1 + f.x * 34.) + .0009 * sin(t * 3.7 + f.x * 80. + f.y * 40.)); w.y -= bend * .0010 * sin(t * 1.7 + f.x * 26.);
  vec3 col = bkPic(w);
  // the sun behind the trees: its glow breathes a little as leaves move across it
  vec2 s = (f - vec2(.555, .285)) * vec2(1.7778, 1.); float ds = length(s), an = atan(s.y, s.x), ray = .5 + .5 * sin(an * 9. + t * .13 + 2. * sin(an * 4. - t * .09));
  col += vec3(1., .56, .20) * (exp(-ds * 7.) * .62 + exp(-ds * 2.2) * .20 * (.75 + .5 * ray)) * (.92 + .08 * sin(t * .9));
  // seeds on the wind: near ones large and soft, far ones small; they leave the great head and cross to the right and up
  for (int i = 0; i < 13; i++) {
    float n = float(i), h = ihash(ivec2(i, 3)), g = ihash(ivec2(i, 7)), k = ihash(ivec2(i, 13)), life = 15. + 9. * h, T = t / life + g, c = floor(T), a = fract(T); float r = ihash(ivec2(i, int(c) + 20));
    float near = i < 3 ? 1. : 0., size = near > 0. ? .20 + .08 * h : .050 + .055 * k * k; vec2 from = i < 7 ? vec2(.72, .72) + .07 * vec2(cos(r * 6.3), sin(r * 6.3)) : vec2(-.10, .20 + .55 * r);
    vec2 at = from + vec2(a * (.42 + .3 * h) * (i < 7 ? 1. : 2.4), .16 * a * (r - .15) + .045 * sin(a * 9. + h * 9.) * a * (1. - .3 * h)); float turn = .45 * sin(t * (.5 + .4 * k) + h * 20.) - .35 - .25 * puff;
    vec2 q = rot(turn) * ((f - at) * vec2(1.7778, 1.)) / size; if (abs(q.x) > .47 || abs(q.y) > .46) continue;
    float lod = max(near > 0. ? 4.2 : 0., log2(px * 400. / size)); vec4 e = ddSeed(q, mod(n, 3.), lod); float in_ = bkS(0., .07, a) * bkS(1., .90, a);
    col = mix(col, e.rgb / max(e.a, .02) * vec3(1., .90, .72) * (.92 + .5 * exp(-ds * 3.)), min(e.a, 1.) * in_ * (near > 0. ? .42 : .95));
  }
  // midges and dust in the light
  for (int i = 0; i < 2; i++) { float s2 = 18. + 14. * float(i); vec2 g = (f * vec2(1.7778, 1.) + vec2(-t * .012, .010 * sin(t * .5 + float(i)))) * s2; ivec2 id = ivec2(floor(g)) + 30 * i; float h = ihash(id); if (h < .3) { vec2 o = .3 + .4 * vec2(ihash(id + 4), ihash(id + 9)) + .22 * vec2(sin(t * (.6 + h) + h * 60.), cos(t * (.5 + h) + h * 90.)); col += vec3(1., .72, .36) * bkS(max(.05, PX * s2), 0., length(fract(g) - o)) * .50 * bkS(.62, .2, f.y) * (.5 + .5 * sin(t * 1.3 + h * 80.)); } }
  return bkShade(col, p, .24, .36) * .86;
}
`),

  // Wisteria pond: an old wisteria trained out over still water on a clear morning. Tree, bridge and pond were modelled and rendered
  // in Blender; the curtains of flowers stir, petals come loose and drift down, and the water wrinkles here.
  wisteria: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.06, .60, .0); f = bkLean(f, vec2(.018, .008));
  vec4 m = bkMap(f, 0.); float move = m.g, water_ = move * bkS(.33, .27, f.y);
  float flower = move * bkS(.27, .36, f.y), hang = bkS(.98, .45, f.y);
  // a slow breath of wind goes along the arbour, longer curtains swing further at the tip
  float wind = .6 + .4 * sin(t * .37 - f.x * 3.); vec2 w = f;
  w.x += flower * hang * wind * (.0030 * sin(t * 1.05 - f.x * 7. + f.y * 2.) + .0012 * sin(t * 2.3 + f.x * 40.)); w.y += flower * .0006 * sin(t * 2.1 + f.x * 60.);
  // the pond: small wrinkles, and rings where something touched it
  float dep = max(.335 - f.y, .01); vec2 wq = vec2(f.x * 3. / (dep + .10), log(dep + .02) * 9.);
  w += water_ * vec2(inoise(wq * 2.2 + vec2(t * .25, t * .5)) - .5, inoise(wq * 2.7 + vec2(7. - t * .2, t * .6)) - .5) * vec2(.006, .010) * (.25 + 2.2 * dep);
  float ring = 0.;
  for (int i = 0; i < 4; i++) { float n = float(i), T = t / 6.5 + n * .27, c = floor(T), a = fract(T); vec2 o = vec2(.12 + .74 * ihash(ivec2(i, int(c))), .05 + .20 * ihash(ivec2(i + 9, int(c)))); vec2 q = (f - o) * vec2(1.7778, 1. / (.22 + o.y * -.2)); float r = length(q), k = a * .26; ring += sin((r - k) * 190.) * exp(-pow((r - k) * 34., 2.)) * (1. - a) * (1. - a); }
  w.y += ring * .0035 * water_;
  vec3 col = bkPic(w); float sk = bkS(.5, 1., m.b); col = mix(col, col * vec3(1.16, .98, .92) + vec3(.05, .015, .0), sk); col += ring * water_ * vec3(.10, .11, .13);
  // light coming through from the left
  vec2 s = (f - vec2(-.05, 1.08)) * vec2(1.7778, 1.); float an = atan(s.y, s.x), ray = inoise(vec2(an * 13. + t * .04, 3.)) * .6 + inoise(vec2(an * 31. - t * .06, 8.)) * .4;
  col += vec3(1., .80, .56) * bkS(.42, .85, ray) * exp(-length(s) * 1.15) * .34 * (1. - .6 * m.r);
  // petals: they fall in slow zigzags, tumbling
  for (int i = 0; i < 3; i++) {
    float n = float(i), k = 17. - 5. * n; vec2 g = f * vec2(1.7778, 1.) + pointerP() * .010 * n; g.y += t * (.022 + .010 * n); g.x += .020 * sin(t * .55 + g.y * 9. + n * 2.) - t * .006; g *= k; ivec2 id = ivec2(floor(g)) + 70 * i; float h = ihash(id); if (h > .20) continue;
    vec2 q = fract(g) - .3 - .4 * vec2(ihash(id + 3), ihash(id + 8)); q = rot(t * (.5 + h * 3.) + h * 60.) * q; float tw = cos(t * (1.1 + h * 5.) + h * 90.); q.y /= .35 + .65 * abs(tw); float r = .074 + .026 * ihash(id + 5), e = PX * k * 1.2;
    float d = length(q * vec2(1., 1.35) + vec2(0., .25 * q.x * q.x / r)) - r; col = mix(col, mix(vec3(.62, .44, .92), vec3(.95, .84, 1.), .5 + .5 * tw) * .92, bkS(e, -e, d) * bkS(.16, .34, f.y) * bkS(1.02, .80, f.y) * .92);
  }
  return bkShade(col, p, .26, .36) * .94;
}
`),

  // Winter village: chalets on a snowy hillside at blue hour with the last sun on the peaks. Village, mountains and the cable car were
  // modelled and rendered in Blender; the car goes up and another comes down, chimneys smoke, windows go on and off and it snows here.
  village: shader(`
const float BK_H = 2880.;
${BAKED_SCENE}

// The cable: four masts as x, y on the picture and distance, sagging between them. Returns x, y, distance.
vec3 vgLine(float s) {
  s *= 3.; vec3 a = s < 1. ? vec3(.13169, .40964, 73.6) : s < 2. ? vec3(.35624, .56245, 131.4) : vec3(.44775, .75127, 194.2), b = s < 1. ? vec3(.35624, .56245, 131.4) : s < 2. ? vec3(.44775, .75127, 194.2) : vec3(.50091, .81241, 268.2);
  float k = min(s - floor(min(s, 2.)), 1.), z = mix(a.z, b.z, k); return vec3((mix(a.xy * a.z, b.xy * b.z, k) - vec2(0., 3.556 * sin(3.1416 * k))) / z, z);
}
// how near the scene is just here, sharp to the pixel, over the part of the picture the cable crosses
float vgNear(vec2 f) { vec2 q = vec2(f.x * 2048. - 205., (1. - f.y) * 1152. - 161.); if (q.x < 1. || q.y < 1. || q.x > 959. || q.y > 575.) return 0.; return textureLod(u_sprite, vec2((448. + q.x) / 2048., (2304. + q.y) / BK_H), 0.).r; }
vec3 vgCar(vec3 col, vec2 f, float s, float side) {
  vec3 c = vgLine(s); c.x -= side * 3.167 / c.z; float w = 8.4 / c.z; vec2 q = (f - c.xy) * vec2(1., .5625) / w; q = rot(.05 * sin(s * 90.)) * q;
  if (abs(q.x) > .5 || q.y > .22 || q.y < -.76) return col;
  float mine = 1. - log(c.z / 28.810) / log(500. / 28.810), show = bkS(.006, .001, vgNear(f) - mine - .010);   // only what really stands before the car hides it
  vec4 k = bkCut(q + vec2(.5, .773), vec4(0., 2304., 440., 440.), max(0., log2(PX * 440. / (w * 1.7778)))); return mix(col, k.rgb / max(k.a, .01) * .92, k.a * show);
}
float vgSmoke(vec2 f, vec2 at, float size, float t, float seed) {
  vec2 q = (f - at) * vec2(1.7778, 1.) / size; if (q.y < 0. || q.y > 3.6 || abs(q.x - .4 * q.y) > 1.6) return 0.;
  float w = .10 + .22 * q.y, x = (q.x - .10 * q.y * q.y - .10 * sin(q.y * 2.6 - t * .8 + seed) * q.y) / w, n = ifbm(vec2(q.x * 2.2 + seed, q.y * 1.5 - t * .55)); return exp(-x * x * 1.4) * bkS(.22, .70, n + .28 - .05 * q.y) * bkS(3.6, .8, q.y) * bkS(0., .12, q.y);
}

// one window: c its middle, h half its size; k when it goes dark
float vgPane(vec2 f, vec2 c, vec2 h, float t, float k) { vec2 d = abs(f - c) - h; return bkS(.0006, -.0004, max(d.x, d.y * .5625)) * bkS(.15, .35, sin(t * (.07 + .05 * fract(k * 1.7)) + k * 9.)); }

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.10, .62, .02); f = bkLean(f, vec2(.014, .007));
  vec4 m = bkMap(f, 0.); float sky = bkS(.4, .95, m.b);
  vec3 col = mix(bkPic(f), bkSky(f, vec2(.0016, 0.), 40., t, 1728.), sky);
  // people coming and going: a few windows change, lamps flicker a little; the peaks lose and find the sun as clouds pass
  float lum = dot(col, vec3(.4, .4, .2)), pane = bkS(.62, .86, lum) * (1. - sky) * bkS(.25, .6, bkShare(f).g), off = 0.;
  off = max(off, vgPane(f, vec2(0.52840, 0.17394), vec2(0.00624, 0.01484), t, 0.40));
  off = max(off, vgPane(f, vec2(0.61812, 0.17562), vec2(0.00612, 0.01476), t, 1.77));
  off = max(off, vgPane(f, vec2(0.73327, 0.29084), vec2(0.00473, 0.01390), t, 3.14));
  off = max(off, vgPane(f, vec2(0.75734, 0.29313), vec2(0.00460, 0.01373), t, 4.51));
  off = max(off, vgPane(f, vec2(0.80382, 0.29755), vec2(0.00436, 0.01341), t, 5.88));
  off = max(off, vgPane(f, vec2(0.92981, 0.24091), vec2(0.00536, 0.01410), t, 7.25));
  off = max(off, vgPane(f, vec2(0.95559, 0.24171), vec2(0.00531, 0.01406), t, 8.62));
  off = max(off, vgPane(f, vec2(0.98120, 0.24251), vec2(0.00526, 0.01401), t, 9.99));
  off = max(off, vgPane(f, vec2(0.48380, 0.24891), vec2(0.00469, 0.01091), t, 14.10));
  off = max(off, vgPane(f, vec2(0.73044, 0.51308), vec2(0.00310, 0.00823), t, 33.28));
  off = max(off, vgPane(f, vec2(0.83310, 0.52430), vec2(0.00349, 0.00819), t, 34.65));
  off = max(off, vgPane(f, vec2(0.85206, 0.52434), vec2(0.00349, 0.00820), t, 36.02));
  off = max(off, vgPane(f, vec2(0.78433, 0.58376), vec2(0.00260, 0.00672), t, 45.61));
  off = max(off, vgPane(f, vec2(0.58054, 0.51906), vec2(0.00250, 0.00605), t, 46.98));
  off = max(off, vgPane(f, vec2(0.80016, 0.62420), vec2(0.00245, 0.00590), t, 49.72));
  col = bkLight(col, f, vec3(.86 + .34 * bkS(.32, .68, inoise(vec2(f.x * 1.6 - t * .035, 4.))), .97 + .04 * sin(t * 2.3), .96 + .07 * inoise(vec2(t * 1.7 + f.x * 60., 1.))));
  col = mix(col, col * vec3(1.10, .80, .50) + vec3(.06, .01, 0.), pane); col = mix(col, col * col * (3. - 2. * col), .45); col = mix(col, vec3(.055, .060, .095) + col * .10, off);
  // first stars
  float dark = sky * bkS(.42, .20, dot(col, vec3(.33))); col += stars(f * vec2(1.7778, 1.), 22., .22, t) * dark * vec3(.8, .86, 1.) * bkS(.6, .9, f.y);
  // the cable car: one up, one down, slowing into each end
  float run = t / 46., s = .5 - .5 * cos(3.1416 * (run + .30)); col = vgCar(col, f, clamp(s, .02, .985), 0.); col = vgCar(col, f, clamp(1. - s, .02, .985), 1.);
  // chimney smoke
  float puff = 0.; puff = max(puff, vgSmoke(f, vec2(.6058, .4164), .062, t, 1.)); puff = max(puff, vgSmoke(f, vec2(.9406, .4678), .060, t, 4.)); puff = max(puff, vgSmoke(f, vec2(.7466, .5063), .046, t, 7.)); puff = max(puff, vgSmoke(f, vec2(.6279, .5118), .038, t, 11.)); puff = max(puff, vgSmoke(f, vec2(.8613, .6023), .036, t, 15.)); puff = max(puff, vgSmoke(f, vec2(.7570, .6524), .032, t, 19.)); puff = max(puff, vgSmoke(f, vec2(.1310, .3744), .036, t, 23.));
  col = mix(col, vec3(.62, .60, .78), puff * .72);
  // snow
  for (int i = 0; i < 3; i++) {
    float n = float(i), k = 36. - 12. * n; vec2 d = f * vec2(1.7778, 1.) + pointerP() * .010 * n; d.x += t * (.006 + .005 * n) + .012 * sin(t * .5 + d.y * 5. + n * 2.); d.y += t * (.026 + .017 * n); d *= k; ivec2 id = ivec2(floor(d)); float h = ihash(id + 57 * i); if (h > .42) continue;
    float r = max(.035 + .05 * h, PX * k * .8), e = length(fract(d) - .2 - .6 * vec2(ihash(id + 11), ihash(id + 23))); col += vec3(.80, .84, 1.) * bkS(r, r * .2, e) * (.26 + .12 * n);
  }
  return bkShade(col, p, .34, .36) * .92;
}
`),

  // Low orbit: a station going round an invented planet on its night side, just before sunrise. The station was modelled and rendered in
  // Blender; the planet is a map of its land, cities and weather wrapped round a sphere here, with the thin air lit along its edge.
  orbit: shader(`
uniform sampler2D u_sprite;                   // 2048 x 2236: land by moonlight, then city light, cloud and land, then the station
const float OR_H = 2236., OR_UP = .105;       // how high it flies, in planet radii

float orS(float a, float b, float x) { return smoothstep(a, b, x); }
vec2 orUV(vec2 q) { q *= vec2(1300., 1300.); return vec2(fract(q.x / 2048.) * 2048., 8. + abs(fract(q.y / 1504.) * 2. - 1.) * 750.); }
vec4 orAt(vec2 q, float row, vec2 gx, vec2 gy) { vec2 k = orUV(q); return textureGrad(u_sprite, vec2(k.x / 2048., (row + 1. + k.y) / OR_H), gx, gy); }

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, narrow = orS(.5, 1.4, aspect); vec2 lean = pointerP() * .012;
  p.y -= min(u_scroll, 3.) * .010; vec2 s = rot(-.13) * (p + lean);
  // looking along the way it goes, down to where the planet falls away
  vec3 ro = vec3(0., 0., 1. + OR_UP); float dip = acos(1. / ro.z), a0 = -dip - .10; float fov = .86;
  vec3 d = normalize(vec3(s.x * fov, 1., s.y * fov)); d.yz = mat2(cos(a0), sin(a0), -sin(a0), cos(a0)) * d.yz;
  float b = dot(ro, d), disc = b * b - (ro.z * ro.z - 1.); vec3 near_ = ro + d * max(-b, 0.); float alt = length(near_) - 1.;
  vec3 col = vec3(.004, .006, .014); float sunX = .62 * narrow + .16, sd = s.x - sunX, dawn = exp(-sd * sd * 1.5);
  // the planet
  if (disc > 0.) {
    float r = -b - sqrt(disc); vec3 n = ro + d * r; vec2 q = vec2(atan(n.x, n.z), asin(clamp(n.y, -1., 1.))); q = rot(.5) * q + vec2(t * .0042, 0.) + vec2(.90, .20);
    vec2 gx = dFdx(q) * vec2(1300. / 2048., 1300. / OR_H), gy = dFdy(q) * vec2(1300. / 2048., 1300. / OR_H); float ext = max(length(gx), length(gy)); if (ext > .02) { gx = vec2(.01, 0.); gy = vec2(0., .01); }
    float edge = -dot(n, d), far = 1. - edge; vec3 land = orAt(q, 0., gx, gy).rgb; land *= land; vec4 k = orAt(q, 768., gx, gy); vec4 kb = orAt(q, 768., gx * 6. + vec2(.0022, 0.), gy * 6. + vec2(0., .0022));
    float grain = inoise(q * 5200.) * .5 + inoise(q * 9100. + 7.) * .5, city = k.r * k.r * (.45 + 1.5 * orS(.38, .72, grain)) * 6.; city *= .85 + .15 * sin(t * 2. + grain * 40.);
    float cloud = k.g; vec3 lamp = mix(vec3(1., .50, .16), vec3(1., .82, .54), orS(.5, 1.2, city));
    col = land * vec3(.42, .62, .95) * 1.0; col += lamp * city * (1. - .93 * orS(.1, .7, cloud)); col += vec3(1., .55, .22) * kb.r * kb.r * 1.5;
    float shade = .5 + .5 * orS(-.25, .35, k.g - orAt(q + vec2(.006, .003), 768., gx, gy).g + .05); col = mix(col, vec3(.085, .125, .21) * (.45 + .9 * shade) + vec3(1., .55, .22) * kb.r * .22, orS(.04, .85, cloud) * .92);
    // lightning in the storms
    vec2 g = floor(q * 26.); float hh = hash(g), T = t * .55 + hh * 9., x = fract(T); float hit = step(hash(g + floor(T)), .16) * exp(-x * 9.) * (.5 + .5 * step(.5, hash(vec2(floor(x * 30.), hh)))); vec2 o = (fract(q * 26.) - .5); col += vec3(.60, .72, 1.) * hit * exp(-dot(o, o) * 16.) * orS(.25, .8, cloud) * 1.3;
    // sunrise reaches the cloud tops first; the air thickens toward the edge
    col += vec3(1., .46, .20) * dawn * orS(.72, .99, far) * (.20 + .8 * cloud) * .34;
    float air = pow(far, 5.); col = mix(col, vec3(.050, .15, .34) + vec3(.75, .36, .16) * dawn * .8, air * .78);
  } else {
    vec2 q = s * 1.; vec3 st = stars(q + vec2(t * .0009, -t * .0006), 24., .26, t) * vec3(.9, .95, 1.) + stars(q + vec2(t * .0009, -t * .0006) + 5., 52., .30, t) * .45 * vec3(.8, .88, 1.); float milk = fbm(rot(.7) * s * vec2(1.2, 4.) + 3.); st += vec3(.055, .065, .11) * orS(.35, .85, milk) * orS(.75, .0, abs((rot(.7) * s).y - .05));
    col += st * orS(.004, .05, alt);
  }
  // the air edge on: blue close in, a green thread of airglow above it, gold and white where the sun is coming
  float h = disc > 0. ? 0. : alt; vec3 rim = vec3(.10, .36, 1.) * exp(-h / .0055) * .85 + vec3(.05, .16, .42) * exp(-h / .018) * .55 + vec3(.16, .62, .28) * exp(-pow((h - .021) / .0032, 2.)) * .20 + vec3(.50, .12, .10) * exp(-pow((h - .034) / .010, 2.)) * .07;
  rim += dawn * (vec3(1., .80, .52) * exp(-h / .0028) * 1.1 + vec3(1., .42, .14) * exp(-h / .009) * .75 + vec3(.45, .22, .40) * exp(-h / .026) * .28); col += rim * (disc > 0. ? orS(.115, .0, sqrt(disc)) : 1.);
  vec2 sq = vec2(sd, (disc > 0. ? -sqrt(disc) : alt * 2.)); col += vec3(1., .74, .46) * exp(-length(sq * vec2(1., 3.2)) * 7.) * (.55 + .05 * sin(t * .7));
  // the station, holding still while the world goes by
  vec2 c = mix(vec2(.02, .20), vec2(.44, .232), narrow) + vec2(.004 * sin(t * .21), .003 * sin(t * .27)) - lean * 1.6; float size = mix(.62, .84, narrow) * 1.108; vec2 w = rot(-.03 + .006 * sin(t * .16)) * (p - c) / size;
  if (abs(w.x) < .497 && abs(w.y) < .247) {
    vec4 k = textureLod(u_sprite, vec2((w.x + .5) * 1400. / 2048., (1536.5 + (.5 - w.y * 2.) * 699.) / OR_H), max(0., log2(PX * 1400. / size))); float beat = exp(-fract(t * .62) * 9.);
    col = mix(col, k.rgb / max(k.a, .003), k.a); vec2 e1 = (w - vec2(.0, -.20)) * size, e2 = (w - vec2(-.47, .035)) * size; col += vec3(1., .16, .10) * beat * (exp(-dot(e1, e1) * 26000.) + exp(-dot(e1, e1) * 1500.) * .28); beat = exp(-fract(t * .62 + .5) * 9.); col += vec3(.3, 1., .5) * beat * (exp(-dot(e2, e2) * 26000.) + exp(-dot(e2, e2) * 1500.) * .22);
  }
  col *= 1. - .26 * orS(.12, -.22, p.x / aspect) * orS(-.16, .12, p.y) * narrow;
  return col * (1. - .22 * orS(-.10, .22, p.y) * (1. - narrow));
}
`),

  // Paper sea: a toy theatre cut from card. Sky, sun, ship, clouds and every row of waves is a sheet modelled and rendered on its own in
  // Blender; here somebody turns the handle: the rows slide against each other, the ship rides them, the sun goes round on its pin.
  papersea: shader(`
uniform sampler2D u_sprite;                   // 2048 x 3212: the sky, then hills, three rows of waves, then ship, sun, clouds and gull
const float PS_H = 3212.;

float psS(float a, float b, float x) { return smoothstep(a, b, x); }
vec4 psGet(vec2 q, vec4 r, float lod) {       // q in pixels from the piece's middle, y up; r: its left, top, width, height
  vec2 c = vec2(q.x, -q.y) + r.zw * .5; if (c.x < 1.5 || c.y < 1.5 || c.x > r.z - 1.5 || c.y > r.w - 1.5) return vec4(0.); vec2 e = min(c, r.zw - c); float m = exp2(lod); return textureLod(u_sprite, (r.xy + c) / vec2(2048., PS_H), lod) * (lod > 2.5 ? psS(m * .5, m * 1.6, min(e.x, e.y)) : 1.);
}
// Lays a piece on the scene with the shadow it throws on what is behind it; deep: how far in front it stands.
vec3 psLay(vec3 col, vec2 q, vec4 r, float lod, float deep, float tone) {
  vec2 o = vec2(-7., 8.) * deep; float s = psGet(q + o, r, 3.2).a * .55 + psGet(q + o * 1.7, r, 4.6).a * .45; col *= 1. - .52 * s; vec4 k = psGet(q, r, lod); return mix(col, k.rgb * tone, k.a);
}
vec3 psWave(vec3 col, vec2 f, float row, float top, float slide, float scale, float tone, float lod) {
  vec2 q = (f - vec2(1024. + slide, top)) / scale; float y0 = 1582. + 270. * row; if (q.y > 40.) return col;
  if (q.y < -215.) { vec3 k = textureLod(u_sprite, vec2(.5 + q.x / 2600., y0 + 235. + 12. * sin(q.y * .013)) / vec2(1., PS_H), lod).rgb; return k * tone; }
  return psLay(col, vec2(q.x, q.y + 108.), vec4(0., y0, 2048., 270.), lod, 1.5, tone);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, wide = max(1., aspect / 1.7778), narrow = psS(.6, 1.6, aspect); vec2 lean = pointerP();
  // f: pixels of the sky picture, from its bottom left, a touch larger than the screen
  vec2 f = (vec2(p.x / (1.7778 * wide), p.y / wide) / 1.09 + .5) * vec2(2048., 1152.); f.x += (.675 - .5) * 2048. * (1. - narrow); f.y += min(u_scroll, 3.) * 11. - 88.; float lod = max(0., log2(PX * 1152. / (1.09 * wide)));
  vec2 g = f + lean * 5.; vec3 col = textureLod(u_sprite, vec2(clamp(g.x, 2., 2046.) / 2048., clamp(1152. - g.y - 88., 2., 1150.) / PS_H), lod).rgb;
  // the sun on its pin, turned in small steps by a ratchet
  float n = floor(t / 1.6), a = fract(t / 1.6), turn = (n + psS(0., .28, a) + .10 * sin(psS(.28, .62, a) * 9.42) * (1. - psS(.28, .62, a))) * .1745; col = psLay(col, rot(turn) * (f + lean * 8. - vec2(1430., 772. + 6. * sin(t * .5))) / .84, vec4(820., 2392., 640., 640.), lod + .4, 1.2, 1.);
  // clouds on strings
  for (int i = 0; i < 4; i++) {
    float k = float(i), s = i == 0 ? .86 : i == 1 ? .62 : i == 2 ? .72 : .50; vec2 c = i == 0 ? vec2(1790., 905.) : i == 1 ? vec2(1030., 1010.) : i == 2 ? vec2(330., 860.) : vec2(700., 640.); c += vec2(46. * sin(t * (.16 + .03 * k) + k * 2.), 5. * sin(t * .7 + k * 3.));
    vec2 q = f + lean * (9. + 3. * k) - c; col = mix(col, vec3(.93, .88, .82) * .55, psS(1.6 + PX * 900., .6, abs(q.x - 6.)) * step(20. * s, q.y) * .8); q = rot(.03 * sin(t * .6 + k)) * q; col = psLay(col, q / s, mod(k, 2.) < .5 ? vec4(1460., 2392., 588., 270.) : vec4(1460., 2662., 588., 230.), lod + .5, 1.4, .97);
  }
  col = psLay(col, f + lean * 9. - vec2(1024., 520.), vec4(0., 1152., 2048., 430.), lod, 1.2, 1.);
  // gulls on wires
  for (int i = 0; i < 3; i++) { float k = float(i); vec2 c = vec2(900. + 330. * k, 800. + 90. * sin(k * 2.2)) + vec2(70. * sin(t * .23 + k * 2.1), 14. * sin(t * .9 + k * 1.7)); vec2 q = (f + lean * 14. - c) / (.16 + .05 * k); q.y -= abs(q.x) * .34 * sin(t * 2.6 + k * 2.) - 12.; q = rot(.10 * sin(t * .4 + k)) * q; col = psLay(col, q, vec4(1460., 2892., 588., 200.), 2., 1.6, 1.); }
  // rows of waves worked by cranks: neighbours go opposite ways. The ship sits between the second and the third
  float w = t * .85; f += lean * 12.;
  col = psWave(col, f, 0., 566. + 6. * cos(w), 34. * sin(w), 1.03, 1., lod);
  col = psWave(col, f, 0., 512. + 8. * cos(w + 2.6), 40. * sin(w + 2.6), 1.07, .86, lod);
  vec2 sq = f + lean * 4. - vec2(1330. + 14. * sin(w * .5), 664. + 13. * cos(w + 1.2)); sq = rot(.050 * sin(w + 2.4)) * (sq + vec2(0., 150.)) - vec2(0., 150.); col = psLay(col, sq / .74, vec4(0., 2392., 820., 820.), lod + .3, 1.5, 1.);
  col = psWave(col, f, 1., 452. + 10. * cos(w + .9), 46. * sin(w + .9), 1.05, 1., lod); f += lean * 8.;
  col = psWave(col, f, 1., 366. + 11. * cos(w + 3.6), 50. * sin(w + 3.6), 1.14, .82, lod);
  col = psWave(col, f, 2., 270. + 12. * cos(w + 1.9), 56. * sin(w + 1.9), 1.08, .95, lod); f += lean * 8.;
  col = psWave(col, f, 2., 140. + 13. * cos(w + 4.7), 60. * sin(w + 4.7), 1.3, .74, lod);
  col *= 1. - .26 * psS(.12, -.22, p.x / aspect) * psS(-.16, .12, p.y) * narrow;
  return col * (1. - .34 * psS(-.10, .22, p.y) * (1. - narrow)) * 1.06;
}
`),

  // Little city: a toy-sized city from high up as the lights come on, sharp in the middle and soft at the edges. City and river were
  // modelled and rendered in Blender; the traffic, which stops and goes with the lights, the boats and the windows are worked here.
  minicity: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}
const float LC_U = 15.;                        // from one street to the next
const float LC_BEAT = 5.2;                     // seconds for the lights to go round

// One lane: a runs along it, across is off its middle. Cars wait between crossings and all move on a block when their light is green.
vec4 lcLane(float a, float across, float lane, float phase, float dir, float t, float soft_) {
  if (abs(across) > 2.) return vec4(0.); a *= dir; float slot = LC_U * .5;
  float T = t / LC_BEAT + phase, g = fract(T), go = floor(T) + bkS(.02, .42, g), x = a - go * LC_U; float n = floor(x / slot), h = ihash(ivec2(int(n), int(lane) + 200)); if (h > .60) return vec4(0.);
  vec2 q = vec2(x - (n + .5) * slot - (fract(h * 53.) - .5) * 1.4, across); float bus = step(h, .06), L = mix(.92, 1.75, bus), W = mix(.40, .50, bus), e = .05 + soft_;
  float body = bkS(L + e, L - e, abs(q.x)) * bkS(W + e, W - e, abs(q.y)), top = bkS(L * .55 + e, L * .55 - e, abs(q.x + L * .10)) * bkS(W * .78 + e, W * .78 - e, abs(q.y)); float k = fract(h * 91.);
  vec3 paint = bus > .5 ? vec3(.70, .30, .08) : k < .25 ? vec3(.62, .62, .64) : k < .45 ? vec3(.46, .06, .05) : k < .6 ? vec3(.06, .16, .34) : k < .75 ? vec3(.62, .46, .10) : k < .9 ? vec3(.09, .10, .12) : vec3(.10, .28, .22);
  vec3 c = mix(paint * .62, vec3(.035, .045, .065), top * .75) * body; float run = bkS(.0, .12, g) * bkS(.45, .3, g), stop_ = 1. - bkS(-.02, .06, g) * bkS(.40, .30, g);
  vec2 l = vec2(q.x - L, abs(q.y) - W * .62); c += vec3(1., .86, .62) * exp(-dot(l, l) / (.012 + soft_ * soft_)) * 1.1 * 1.5 / (1. + 30. * soft_ * soft_); l.x = q.x + L; c += vec3(1., .07, .03) * exp(-dot(l, l) / (.012 + soft_ * soft_)) * (.55 + .75 * stop_) / (1. + 30. * soft_ * soft_);
  float ahead = q.x - L; c += (1. - body) * vec3(1., .74, .42) * bkS(0., .3, ahead) * exp(-max(ahead, 0.) * .75) * exp(-q.y * q.y / (.10 + max(ahead, 0.) * .22)) * .50; c += (1. - body) * vec3(1., .10, .04) * exp(-dot(l, l) * 1.6) * .16 * (.4 + stop_);
  float shade = bkS(L + .45, L - .1, abs(q.x)) * bkS(W + .40, W - .05, abs(q.y)); return vec4(c, max(body, shade * .5));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.30, .64, -.105); f = bkLean(f, vec2(.007, .004)); vec4 m = bkMap(f, 0.); float street = bkS(.62, .92, m.b);
  vec2 at = f + m.g * (1. - street) * vec2(sin(t * 1.1 + f.x * 90.), cos(t * .9 + f.y * 70.)) * .0005;
  vec3 col = bkPic(at);
  float lum = dot(col, vec3(.4, .4, .2)), pane = bkS(.50, .78, lum) * bkS(.2, .5, bkShare(f).g);
  col = mix(col, col * vec3(1.10, .86, .58) + vec3(.05, .01, 0.), pane * .8);
  if (street > .01) {
    // where this pixel meets the ground
    vec2 s = (f - .5) * vec2(.81818, .46023); vec3 d = vec3(.911108, .239919, -.335143) * vec3(1.); vec3 rx = vec3(.911108, .239919, -.335143), ry = vec3(-.412168, .530348, -.740843), rz = vec3(0., .813124, .582091), v = vec3(s, -1.); d = vec3(dot(rx, v), dot(ry, v), dot(rz, v));
    float k = -66. / d.z; vec2 g = vec2(-34., -78.) + d.xy * k; float soft_ = .10 + min(abs(k * length(d) - 112.) * .0065, .5);
    vec2 cell = floor(g / LC_U), o = g - (cell + .5) * LC_U; float river = bkS(5.4, 5.0, abs(g.y - 30.));
    // the lamps' light lying on the road
    vec2 z = abs(o); col += street * (1. - river) * vec3(1., .50, .18) * (.030 + .075 * exp(-dot(z - 2.4, z - 2.4) * .10) + .03 * inoise(g * .3));
    vec4 a = lcLane(g.x, o.y + 1.05, cell.y * 2. + 40., 0., 1., t, soft_), b = lcLane(g.x, o.y - 1.05, cell.y * 2. + 41., 0., -1., t, soft_), c = lcLane(g.y, o.x - 1.05, cell.x * 2. + 140., .5, 1., t, soft_), e = lcLane(g.y, o.x + 1.05, cell.x * 2. + 141., .5, -1., t, soft_);
    float dry = street * (1. - bkS(5.6, 6.2, 11.8 - abs(g.y - 30.))) ; dry = street * bkS(6.0, 6.5, abs(g.y - 30.)); col = col * (1. - dry * max(max(a.a, b.a), max(c.a, e.a)) * .85) + dry * (a.rgb + b.rgb + c.rgb + e.rgb);
    // the river: lights stretched out on it, and boats that keep to the right
    vec2 w = vec2(g.x * .5, g.y * 1.5); col += river * street * vec3(1., .62, .30) * pow(inoise(vec2(g.x * 1.1, g.y * .35 + t * .25)) * inoise(w * 2.4 + vec2(t * .5, -t * .3)), 2.) * .55;
    for (int i = 0; i < 2; i++) { float dr = i == 0 ? 1. : -1., x = g.x * dr - t * 1.35 + 30. * float(i), n = floor(x / 46.); vec2 q = vec2(x - (n + .5) * 46., (g.y - 30.) * dr + 2.2); float L = 3.6, wd = .95 * (1. - .75 * bkS(1.4, 3.6, q.x)), bd = bkS(L + soft_, L - soft_, abs(q.x)) * bkS(wd + soft_, wd - soft_, abs(q.y)), cab = bkS(1.7 + soft_, 1.7 - soft_, abs(q.x + .7)) * bkS(.62 + soft_, .62 - soft_, abs(q.y)); vec3 h = mix(vec3(.34, .34, .36), vec3(1., .70, .36) * (.55 + .45 * step(.35, fract(q.x * 1.6))), cab); col = mix(col, h * .9, bd * river * street); float wake = exp(q.x * .16) * step(q.x, -3.) * bkS(.32, .0, abs(abs(q.y) - .5 + q.x * .16)); col += wake * river * street * vec3(.20, .24, .32); }
  }
  // red lamps on the tall ones
  float beat = pow(.5 + .5 * sin(t * 2.4), 6.); vec2 q0 = (f - vec2(.2555, .8068)) * vec2(1.7778, 1.); col += vec3(1., .10, .06) * beat * (exp(-dot(q0, q0) * 60000.) + .30 * exp(-dot(q0, q0) * 5000.));
  return bkShade(col, p, .50, .46) * .98;
}
`),

  // Soap film: a film of soapy water stretched in front of the dark, its thickness worked out as it drains and swirls, and coloured by
  // how light bounced off its two faces adds up. All of it is drawn here.
  soap: shader(`
float sfS(float a, float b, float x) { return smoothstep(a, b, x); }
// What light comes back from a film this many nanometres thick, for red, green and blue, each averaged over the band the eye takes in.
vec3 sfFilm(float nm) {
  vec3 l = vec3(612., 546., 455.), ph = 4. * 3.14159 * 1.33 * nm / l, wide = exp(-pow(nm * vec3(.00068, .00064, .00072), vec3(2.)) * 1.1); vec3 c = .5 - .5 * cos(ph) * wide; return vec3(dot(c, vec3(.80, .16, .10)), dot(c, vec3(.26, .56, .16)), dot(c, vec3(.16, .14, .80)));
}
vec2 sfCurl(vec2 q, float t) { float e = .02; float a = inoise(q + vec2(0., e) + t), b = inoise(q - vec2(0., e) + t), c = inoise(q + vec2(e, 0.) + t), d = inoise(q - vec2(e, 0.) + t); return vec2(a - b, d - c) / (2. * e); }

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, narrow = sfS(.5, 1.3, aspect); vec2 q = p + pointerP() * .03; q.y -= min(u_scroll, 3.) * .012;
  // stirred: big slow eddies carry smaller ones, and a pair of whirls sits right of the middle
  vec2 w = q * 1.15; w += .30 * sfCurl(w * .9 + 3., t * .035) * .5; w += .17 * sfCurl(w * 2.0 + 11., t * .05) * .5;
  vec2 c = vec2(.42 * narrow, .16) + .03 * vec2(sin(t * .13), cos(t * .17)), d = w - c; float r = length(d); d = rot(3.4 * exp(-r * r * 7.) + .10 * sin(t * .12)) * d; w = c + d;
  c = vec2(.02 - .30 * (1. - narrow), -.22) + .04 * vec2(cos(t * .11), sin(t * .15)); d = w - c; r = length(d); d = rot(-2.1 * exp(-r * r * 13.)) * d; w = c + d;
  w += .055 * sfCurl(w * 5. + 7., t * .08) * .5;
  // thickness: it drains, so it's thin at the top and thick at the foot; plumes of thin film rise through it
  float sheet = ifbm(vec2(w.x * 2.1 + 4., w.y * 1.3 - t * .022)), fine = ifbm(vec2(w.x * 6.5, w.y * 3.2 - t * .05) + 9.), nm = 390. - w.y * 330. + (sheet - .5) * 560. + (fine - .5) * 120.;
  float plume = sfS(.52, .80, ifbm(vec2(w.x * 3.1 - 6., w.y * 1.1 - t * .045))); nm = max(mix(nm, nm * .36, plume), 6.);
  vec3 col = sfFilm(nm); col = max(mix(vec3(dot(col, vec3(.33))), col, 1.25), 0.); col = pow(col, vec3(1.75)) * vec3(1.05, .86, 1.06);
  // the light it's catching: a soft window, brightest right of the middle, and a sheen where the film leans to it
  float lean = inoise(w * 3. + 2.) - inoise(w * 3. + 2.05), soft = .10 + .95 * exp(-dot((q - vec2(.40 * narrow, .15)) * vec2(.85, 1.25), (q - vec2(.40 * narrow, .15)) * vec2(.85, 1.25)) * 1.7); col *= soft * (.72 + 5. * lean + .30 * sheet);
  // the very thin film goes black, with bright islands floating in it
  col *= sfS(18., 95., nm); vec2 g = w * 26. + vec2(0., -t * .10); ivec2 id = ivec2(floor(g)); float h = ihash(id), e = length(fract(g) - .5 - .28 * (vec2(ihash(id + 3), ihash(id + 8)) - .5)), size = .07 + .16 * ihash(id + 5);
  col += sfFilm(210. + 160. * h) * sfFilm(210. + 160. * h) * step(h, .30) * sfS(size, size * .7, e) * sfS(150., 40., nm) * soft * .55;
  col += vec3(.012, .010, .020); col *= 1. - .34 * sfS(.12, -.22, p.x / aspect) * sfS(-.16, .12, p.y) * narrow; col *= 1. - .30 * sfS(-.10, .22, p.y) * (1. - narrow);
  return 1. - exp(-col * 1.45);
}
`),

  // Glowing tide: a bay where the sea lights up blue wherever it's stirred. Bay, rocks and hut were modelled and rendered in Blender;
  // here the swell comes in, breaks and glows, runs up the sand and fades, and the galaxy stands over it.
  tide: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}

float tdShore(float y) { return -7. + 9. * sin((y + 46.) / 62.) - 26. * pow(clamp((y + 10.) / 210., 0., 2.), 1.4); }

// Foam: a web of threads round dark cells, stretched along the crest and torn finer with detail.
float tdLace(vec2 q, float t) {
  q += .55 * vec2(inoise(q * .7 + t * .12) - .5, inoise(q * .7 + vec2(7., -t * .10)) - .5) * 2.; float a = 1. - abs(inoise(q) * 2. - 1.), b = 1. - abs(inoise(q * 2.3 + 5.) * 2. - 1.), c = 1. - abs(inoise(q * 4.9 + vec2(t * .2, 11.)) * 2. - 1.); return pow(a, 3.) * .50 + pow(b, 3.) * .38 + pow(c, 2.) * .26;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.06, .62, .0); f = bkLean(f, vec2(.010, .005)); vec4 m = bkMap(f, 0.); float sky = bkS(.4, .95, m.b), wet = m.g;
  // where this pixel meets the water, in the bay's own metres
  vec3 v = vec3((f - .5) * vec2(1.33333, .75), -1.), d = vec3(dot(vec3(0.988619, 0.038156, -0.145523), v), dot(vec3(-0.150442, 0.250739, -0.956293), v), dot(vec3(-0.000000, 0.967302, 0.253626), v));
  float k = d.z < -.002 ? -19. / d.z : 5000.; vec2 g = vec2(0., -46.) + d.xy * k; float away = min(k, 900.), out_ = g.x - tdShore(g.y);
  vec2 at = f; float fine = 1. / (1. + away * .02); at += wet * vec2(inoise(g * vec2(.5, .22) + t * .5) - .5, inoise(g * vec2(.42, .2) + vec2(4., t * .6)) - .5) * vec2(.008, .012) * fine;
  vec3 col = bkPic(at); float surge = 0., glow = 0., core = 0., sheet = 0.;
  if (d.z < -.002 && sky < .5) {
    // the swell: crests march in, bend with the bay, stand up as it shoals and break
    float along = g.y * .055, wob = (inoise(vec2(g.y * .07, t * .05)) - .5) * 5. + (inoise(vec2(g.y * .22, t * .09 + 5.)) - .5) * 1.6, s = out_ + wob, period = 6.4, span = 8.5;
    for (int i = 0; i < 5; i++) {
      float n = float(i), T = t / period + n / 5. * 0. + along * .35, c = floor(T), a = fract(T), u = n + 1. - a, pos = u * span * (.90 + .10 * u) - 1.5, x = s - pos, id = n + c;   // this crest's distance out; it comes in as a grows
      float h = ihash(ivec2(int(id), 7)), near_ = bkS(30., 6., pos), patch_ = bkS(.22, .62, inoise(vec2(g.y * .09 + h * 40., id * 3.))), broke = near_ * mix(patch_, 1., bkS(12., 3., pos)) * bkS(-1.4, 2.4, pos); if (pos < -1.4) continue;
      float lace = tdLace(g * vec2(.75, .42) + vec2(id * 5. + x * .1, 0.), t), torn = (inoise(vec2(g.y * .9, id * 7. + t * .4)) - .5) * 1.3, y = x + torn, thick = .55 + .9 * bkS(9., 2., pos), front = bkS(-.35, .15, y) * exp(-max(y, 0.) / thick), trail = bkS(-.2, .5, y) * exp(-max(y, 0.) * (.20 + .22 * bkS(4., 16., pos)));
      core += broke * front * bkS(.10, .75, lace + .34 * exp(-abs(y) * 1.8)) * 1.05; glow += broke * trail * (.16 + 1.25 * bkS(.18, .85, lace)); surge += broke * exp(-abs(x + .6) * .6) * .8;
    }
    // the run up the sand: a thin sheet slides up and back, a torn bright edge on it, and leaves sparks where it was
    float phase = t / period + along * .35, reach = -1.4 - 3.0 * pow(.5 + .5 * sin(6.2832 * (phase - .10)), 1.4) + .75 * wob * .6 + .5 * (inoise(vec2(g.y * .8, 3.)) - .5), x = out_ - reach; float lace = tdLace(g * vec2(1.1, .7) + 20., t); sheet = bkS(-.05, .35, x) * bkS(4.6, 2.2, out_);
    core += bkS(-.10, .10, x) * exp(-max(x, 0.) * 2.6) * bkS(.16, .7, lace + .15) * .95; glow += sheet * (.10 + .75 * bkS(.22, .85, lace)) * exp(-max(x, 0.) * .22);
    vec2 z = g * 2.3; ivec2 id = ivec2(floor(z)); float h = ihash(id), tw = pow(.5 + .5 * sin(t * (.9 + h * 1.6) + h * 80.), 5.); core += step(h, .16) * tw * bkS(.26, .05, length(fract(z) - .5 - .3 * (vec2(ihash(id + 3), ihash(id + 8)) - .5))) * bkS(-8., -3.5, out_) * bkS(0., -2.5, out_) * .7 * bkS(110., 30., away);
    // farther out: slow streaks where currents rub, and rings of light round the rocks
    float deep = bkS(10., 26., out_), streak = bkS(.60, .86, ifbm(g * vec2(.045, .10) + vec2(t * .015, 0.)) + .10 * inoise(g * .6 + t * .2)); glow += deep * streak * .26 * bkS(420., 120., away); core += deep * bkS(.80, .97, inoise(g * vec2(1.1, .6) + t * .3)) * streak * .35 * bkS(160., 50., away);
    float ring = 9.; ring = min(ring, abs(length((g - vec2(17.5, 8.)) * vec2(.83, 1.)) - 5.6)); ring = min(ring, abs(length((g - vec2(24.5, 14.)) * vec2(.83, 1.)) - 3.6)); ring = min(ring, abs(length((g - vec2(30., 2.)) * vec2(.83, 1.)) - 2.2)); ring = min(ring, abs(length((g - vec2(21., -8.)) * vec2(.83, 1.)) - 1.9)); ring = min(ring, abs(length((g - vec2(11.5, 17.)) * vec2(.83, 1.)) - 2.5)); ring = min(ring, abs(length((g - vec2(33., 34.)) * vec2(.83, 1.)) - 6.2));
    float lap = ring + (inoise(g * .8 + t * .35) - .5) * 1.6 - .5 * sin(t * .9 + g.x * .3), web = tdLace(g * 1.3 + 40., t); glow += exp(-max(lap, 0.) * 1.0) * bkS(.15, .8, web) * .95 * step(8., out_ + 2.); core += exp(-abs(lap) * 2.6) * bkS(.25, .8, web + .1) * .75;
  }
  // the beach ends where the hills come down to the sea: no surf runs up them
  float beach = bkS(98., 74., g.y); sheet *= beach; float water_ = max(wet, bkS(1.5, -.5, out_) * bkS(-9., -4., out_) * beach) * (1. - sky);
  col = bkLight(col, f, vec3(.55 + .95 * bkS(.2, .8, .5 + .5 * sin(6.2832 * (t / 6.4 + .15))) , .95 + .05 * sin(t * 1.7), 1.));
  col = mix(col, vec3(.010, .030, .070) + .35 * bkPic(vec2(at.x, .66)) * .30, sheet * .72 * (1. - sky));
  col += water_ * (vec3(.015, .30, .85) * min(glow, 1.4) * .62 + vec3(.28, .82, 1.) * min(core, 1.5) * .80 + vec3(.0, .05, .16) * surge);
  // the fire on the sand: a flicker on its glow, sparks going up
  vec2 fr = (f - vec2(0.29518, 0.36743)) * vec2(1.7778, 1.); col += vec3(1., .42, .12) * exp(-length(fr) * 26.) * (.16 + .10 * inoise(vec2(t * 7., 3.)) + .08 * sin(t * 11.) * inoise(vec2(t * 3., 9.)));
  for (int i = 0; i < 9; i++) { float h = ihash(ivec2(i, 77)), v = fract(t * (.22 + .16 * h) + h * 7.); vec2 o = vec2((h - .5) * .030 * v + .006 * sin(v * 9. + h * 40.), .010 + .085 * v); col += vec3(1., .55, .18) * bkS(.0020, .0006, length(fr - o)) * (1. - v) * .9; }
  // the galaxy over the sea, and stars everywhere
  vec2 q = (f - vec2(.70, .66)) * vec2(1.7778, 1.); q = rot(-1.02) * q; float band = exp(-q.y * q.y * 40.), dust = ifbm(q * vec2(2.4, 6.) + 3.), rift = bkS(.40, .66, ifbm(q * vec2(3.2, 11.) + 11.)) * exp(-pow(q.y * 7.5 + .15, 2.)); float air = bkS(.60, .86, f.y);
  col += sky * air * band * (vec3(.22, .26, .44) * (.35 + .9 * dust) + vec3(.34, .22, .20) * exp(-q.x * q.x * 5.) * .5) * (1. - .85 * rift) * .34;
  vec2 st = f * vec2(1.7778, 1.); col += sky * bkS(.58, .72, f.y) * vec3(.88, .93, 1.) * (stars(st, 20., .34, t) + .7 * stars(st + 4., 44., .30 + .30 * band, t) + band * .5 * stars(st + 9., 90., .5, t));
  return bkShade(col, p, .30, .36) * 1.02;
}
`),

  // Great library: a round reading room seven storeys high with evening in its window. The room was modelled and rendered in Blender;
  // the lamps breathe, clouds cross the glass, dust hangs in the light and now and then a loose page comes down here.
  library: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.07, .56, .015); f = bkLean(f, vec2(.022, .012)); vec4 m = bkMap(f, 0.); float sky = bkS(.4, .95, m.b);
  vec3 col = bkPic(f);
  // clouds going by outside, and their shadow coming and going on everything the window lights
  float cl = ifbm(vec2(f.x * 5. - t * .030, f.y * 9. + 3.)); col *= 1. + sky * (cl - .5) * 1.1; float day = .80 + .42 * bkS(.30, .70, inoise(vec2(t * .07, 4.)));
  vec2 cell = floor(f * vec2(11., 7.)); float lamp = .95 + .07 * sin(t * (.7 + ihash(ivec2(cell)) * .6) + ihash(ivec2(cell) + 9) * 40.) + .05 * inoise(vec2(cell.x * 5. + cell.y * 13., t * 2.4)), ring = .96 + .06 * inoise(vec2(t * 1.5, 1.)) + .03 * sin(t * .9);
  col = bkLight(col, f, vec3(day, lamp, ring));
  // the shaft from the window: falls forward to the right, dust turning in it
  vec2 q = (f - vec2(.485, .55)) * vec2(1.7778, 1.); float run = q.x * .55 - q.y, side = q.x + q.y * .62, shaft = bkS(-.10, .25, run) * bkS(1.1, .35, run) * bkS(.24, .06, abs(side - .10)), bars = .72 + .28 * bkS(.25, .75, inoise(vec2(side * 21. + 3., t * .05)));
  col += vec3(1., .66, .42) * shaft * bars * .085 * day * (1. - sky);
  for (int i = 0; i < 3; i++) {
    float n = float(i), s = 30. - 9. * n; vec2 w = f * vec2(1.7778, 1.) + pointerP() * .012 * n; w += vec2(.014 * sin(t * .23 + w.y * 7. + n), .010 * sin(t * .19 + w.x * 6.) - t * -.0022 * (1. + n)); w *= s; ivec2 id = ivec2(floor(w)) + 50 * i; float h = ihash(id); if (h > .40) continue;
    vec2 o = .3 + .4 * vec2(ihash(id + 3), ihash(id + 8)) + .15 * vec2(sin(t * .5 + h * 60.), cos(t * .4 + h * 90.)); float r = .045 + .03 * n, d = length(fract(w) - o); col += vec3(1., .80, .52) * bkS(max(r, PX * s), 0., d) * (.16 + .55 * shaft + .22 * exp(-dot(f - vec2(.56, .78), f - vec2(.56, .78)) * 20.)) * (.55 + .45 * sin(t * (.8 + h) + h * 90.)) * (n == 2. ? .5 : 1.);
  }
  // a page or two on its way down, swinging side to side
  for (int i = 0; i < 3; i++) {
    float n = float(i), T = t / 17. + n * .37 + .10, c = floor(T), a = fract(T), h = hash(vec2(c, n + 2.)); vec2 at = vec2(.40 + .48 * h + .055 * sin(a * 21. + h * 9.) + .05 * a, 1.08 - a * 1.25); vec2 w = (f - at) * vec2(1.7778, 1.); if (abs(w.x) + abs(w.y) > .05) continue;
    float swing = cos(a * 21. + h * 9.), sz = .017 + .006 * h; w = rot(.55 * swing + .3 * sin(a * 9.)) * w / sz; w.y /= .30 + .45 * abs(swing); w.y += .16 * w.x * w.x - .06; float e = PX / sz, page = bkS(.72 + e, .72 - e, abs(w.x)) * bkS(1. + e, 1. - e, abs(w.y)), lines = step(.45, fract(w.y * 5.)) * step(abs(w.x), .56) * step(abs(w.y), .82) * .16; col = mix(col, vec3(.86, .77, .60) * (.62 + .30 * swing * sign(w.x + .01) * .4 + .10) * (1. - lines), page);
  }
  return bkShade(col, p, .34, .40) * .92;
}
`),

  // Marble run: maple tracks on a green pegboard. Board, tracks, chimes and lamps were modelled and rendered in Blender; the marbles
  // roll, turn and drop here, each chime lights as one runs over it and a lift carries them back to the top.
  marbles: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}
const float MR_T = 24.5590, MR_N = 11., MR_R = .200;   // seconds once round, marbles on the track, a marble's radius (a hundred pixels to the unit)

// One piece of track: a ramp, a half turn down round a hub, a level push or the lift. Returns where the marble's middle is.
vec2 mrSeg(float kind, vec4 e, float a, float v0, float side) {
  if (kind < .5) { float s = v0 * a + (1. - v0) * a * a; return mix(e.xy, e.zw, s); }
  if (kind < 1.5) { float r = (e.y - e.w) * .5, q = a * 3.14159; return vec2(e.x + side * r * sin(q), (e.y + e.w) * .5 + r * cos(q)); }
  if (kind < 2.5) return mix(e.xy, e.zw, a * a * (3. - 2. * a)); return mix(e.xy, e.zw, a);
}
vec2 mrAt(float u) {
  if (u < 2.4105) return mrSeg(0., vec4(18.550, 10.420, 9.750, 9.860), (u - 0.0000) / 2.4105, 0.7107, -1.0);
  if (u < 2.9341) return mrSeg(1., vec4(9.750, 9.860, 9.749, 8.660), (u - 2.4105) / 0.5236, 1.0000, -1.0);
  if (u < 5.1024) return mrSeg(0., vec4(9.750, 8.660, 17.350, 8.100), (u - 2.9341) / 2.1683, 0.7398, 1.0);
  if (u < 5.6260) return mrSeg(1., vec4(17.350, 8.100, 17.351, 6.900), (u - 5.1024) / 0.5236, 1.0000, 1.0);
  if (u < 8.2625) return mrSeg(0., vec4(17.350, 6.900, 7.350, 6.160), (u - 5.6260) / 2.6365, 0.6836, -1.0);
  if (u < 8.7861) return mrSeg(1., vec4(7.350, 6.160, 7.349, 4.960), (u - 8.2625) / 0.5236, 1.0000, -1.0);
  if (u < 11.1399) return mrSeg(0., vec4(7.350, 4.960, 15.850, 4.260), (u - 8.7861) / 2.3538, 0.7175, 1.0);
  if (u < 11.6198) return mrSeg(1., vec4(15.850, 4.260, 15.851, 3.160), (u - 11.1399) / 0.4800, 1.0000, 1.0);
  if (u < 14.6716) return mrSeg(0., vec4(15.850, 3.160, 3.350, 2.460), (u - 11.6198) / 3.0518, 0.6338, -1.0);
  if (u < 15.1080) return mrSeg(1., vec4(3.350, 2.460, 3.349, 1.460), (u - 14.6716) / 0.4363, 1.0000, -1.0);
  if (u < 18.5190) return mrSeg(0., vec4(3.350, 1.460, 18.350, 0.800), (u - 15.1080) / 3.4110, 0.5907, 1.0);
  if (u < 18.9390) return mrSeg(2., vec4(18.350, 0.800, 19.350, 0.800), (u - 18.5190) / 0.4200, 1.0000, 1.0);
  if (u < 24.1390) return mrSeg(3., vec4(19.350, 0.800, 19.350, 10.420), (u - 18.9390) / 5.2000, 1.0000, -1.0);
  if (u < 24.5590) return mrSeg(2., vec4(19.350, 10.420, 18.550, 10.420), (u - 24.1390) / 0.4200, 1.0000, -1.0);

  return vec2(18.55, 10.42);
}
vec3 mrGlass(float k) { return k < .5 ? vec3(.05, .30, .75) : k < 1.5 ? vec3(.80, .10, .06) : k < 2.5 ? vec3(.10, .55, .26) : k < 3.5 ? vec3(.90, .52, .05) : k < 4.5 ? vec3(.48, .14, .66) : vec3(.72, .74, .78); }

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.03, .66, .0); f = clamp(f, .001, .999); vec2 g = f * vec2(20.48, 11.52); float px = 20.48 * PX / (1.7778 * 1.03);
  vec3 col = bkPic(f); vec2 lean = pointerP() * .05;
  // the bulbs sway in brightness a little, like old ones do
  vec2 c4 = g - vec2(7.35, 4.96); float bar = floor(c4.x / 8.5 * 15.), ring_ = 0.; float inBar = step(0., c4.x) * step(c4.x, 8.5) * bkS(.02, -.03, c4.y + .0824 * c4.x + .29) * bkS(-.03, .03, c4.y + .0824 * c4.x + 1.83 - .073 * c4.x);
  vec3 add = vec3(0.); float shade = 0.;
  for (int i = 0; i < 11; i++) {
    float n = float(i), u = fract(t / MR_T + n / MR_N) * MR_T; vec2 c = mrAt(u), v = (mrAt(min(u + .02, MR_T - .001)) - c) / .02, q = g - c;
    // it rings the chime it's on; the light dies off over the next few
    if (c.y < 5.05 && c.y > 4.2 && abs(c.y - (4.96 - .0824 * (c.x - 7.35))) < .03 && c.x > 7.35 && c.x < 15.9) { float at = (c.x - 7.35) / 8.5 * 15.; ring_ = max(ring_, bkS(-.15, .15, at - bar) * exp(-max(at - bar - .5, 0.) * .85)); }
    if (abs(q.x - .1) > 1.1 || abs(q.y + .1) > 1.1) continue;
    vec2 sh = q - vec2(.17, -.20); shade = max(shade, bkS(MR_R * 1.75, MR_R * .35, length(sh)) * .62);
    float r = length(q), a = bkS(MR_R + px, MR_R - px, r); if (r > MR_R + px * 2.) continue;
    vec2 w = q / MR_R; float z = sqrt(max(1. - dot(w, w), 0.)); vec3 nr = vec3(w, z), glass = mrGlass(mod(n * 5. + 1., 6.));
    // a twist of white inside, turning as it rolls
    float roll = (c.x + 0. * v.x) / MR_R; vec3 s = nr * .82 + vec3(0., 0., -.1); s.xy = rot(roll) * s.xy; s.yz = rot(n * 1.3 + .5) * s.yz; float tw = atan(s.y, s.x) + s.z * 3.2, band = bkS(.55, .95, sin(tw * 2.)) * bkS(.95, .35, length(s.xy)); vec3 body = mix(glass * (.30 + .55 * (1. - z) + .40 * bkS(.2, -.9, w.y + w.x * .5)), vec3(.92, .90, .84) * (.5 + .4 * z), band * .82);
    float hi = pow(max(dot(nr, normalize(vec3(-.45 - lean.x, .62 - lean.y, .72))), 0.), 60.), warm = pow(max(dot(nr, normalize(vec3(.35, .75, .55))), 0.), 22.); body += vec3(1., .97, .90) * hi * 1.1 + vec3(1., .66, .34) * warm * .30 + glass * pow(max(dot(nr, normalize(vec3(.55, -.70, .30))), 0.), 5.) * .75; body *= mix(1., .55, pow(1. - z, 3.));
    add = mix(add, body, a); shade = mix(shade, -1., a); if (a > .98) { col = body; }  else { col = mix(col * (1. - max(shade, 0.)), body, a); } shade = a > .02 ? -1. : shade;
  }
  if (shade > 0.) col *= 1. - shade;
  float flick = .94 + .08 * inoise(vec2(floor(f.x * 14.) * 3. + floor(f.y * 8.) * 7., t * 1.3)); col = bkLight(col, f, vec3(1. + 2.6 * ring_ * inBar, flick, 1.)); col += bkPic(f) * ring_ * inBar * .55;
  col += vec3(.30, .16, .03) * bkS(.72, .95, min(col.r, min(col.g, col.b)));
  // the lift: cups going up behind its front rails
  vec2 l = g - vec2(19.35, 0.); if (abs(l.x) < .40 && g.y > .35 && g.y < 10.9) { float s = MR_T / MR_N * (10.42 - .80) / 5.2, y = g.y - .80 - fract(t / MR_T * MR_N) * s; float k = abs(fract(y / s + .5) - .5) * s; y = (fract(y / s + .5) - .5) * s + MR_R + .045; col = mix(col, vec3(.62, .42, .22) * (.75 + .5 * bkS(-.05, .05, y)), bkS(.045 + px, .045 - px, abs(y)) * bkS(.32 + px, .32 - px, abs(l.x)) * bkS(10.6, 10.3, g.y)); }
  return bkShade(col, p, .36, .40) * .96;
}
`),

  // Iron hand: what's left of a giant machine in a flowering valley, a cherry tree grown up in its palm. Modelled and rendered in Blender;
  // wind runs over the meadow, clouds and their shadows go by, petals come off the tree and three lamps on the arm still count.
  ironhand: shader(`
const float BK_H = 2304.;
${BAKED_SCENE}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.07, .60, .0); f = bkLean(f, vec2(.014, .006));
  // gusts: broad waves crossing the field, each leaning what grows and letting it spring back
  float near0 = bkMap(f, 2.).r, y0 = 1. / max(.50 - f.y, .035); vec2 land = vec2((f.x - .5) * y0, y0); float gust = bkS(.38, .80, inoise(vec2(land.x * .55 - t * .55, land.y * .30 + t * .06))), sway = bkMap(f, 1.).g;
  vec2 bend = vec2(.0030 * gust + .0008 * sin(t * 2.1 + land.x * 3.1 + f.y * 40.) + .0004 * sin(t * 5.3 + f.x * 260.), -.0010 * gust) * sway * (.25 + near0); vec2 at = f - bend;
  vec4 m = bkMap(at, 0.); float sky = bkS(.4, .95, m.b); vec3 col = bkPic(at);
  if (sky > .01) col = mix(col, bkSky(f, vec2(.0030, 0.), 26., t, 1728.), sky);
  col *= 1. + sway * (1. - sky) * .24 * (gust - .35) * bkS(.55, .35, f.y);
  // cloud shadows sliding down the valley; the lamps go one, two, three and rest
  float shade = bkS(.42, .62, ifbm(vec2(land.x * .11 - t * .032, land.y * .085 + 3.))), beat = fract(t / 4.); vec3 on = vec3(1.06 - .40 * shade * bkS(.52, .40, f.y) - .16 * bkS(.5, .7, inoise(vec2(t * .06, 8.))) * bkS(.40, .52, f.y), .12 + 1.5 * (bkS(0., .03, beat) - bkS(.10, .15, beat) + bkS(.2, .23, beat) - bkS(.30, .35, beat) + bkS(.4, .43, beat) - bkS(.62, .80, beat)), 1.);
  col = bkLight(col, f, on);
  // petals off the tree, carried away downwind
  for (int i = 0; i < 16; i++) {
    float n = float(i), T = t / (11. + 5. * hash(vec2(n, 1.))) + hash(vec2(n, 4.)), a = fract(T), h = hash(vec2(floor(T), n)), far_ = .6 + .9 * hash(vec2(n, 9.)); vec2 c = vec2(.575, .70) + vec2(.10, .055) * (vec2(h, hash(vec2(n, floor(T) + 3.))) - .5) + vec2(a * (.30 + .28 * h) , -a * a * (.34 + .16 * h) + .025 * sin(a * 19. + n)) ; c.x += .012 * sin(a * 23. + n * 2.);
    vec2 q = (at - c) * vec2(1.7778, 1.) / (.0055 * far_); if (abs(q.x) + abs(q.y) > 2.2) continue; q = rot(a * 21. + n) * q; q.y /= .30 + .70 * abs(sin(a * 31. + n * 3.)); float e = PX / (.0055 * far_), petal = bkS(1. + e, 1. - e, length(q * vec2(1., 1.45 + .5 * q.x)));
    col = mix(col, vec3(.90, .47, .56) * (.75 + .35 * sin(a * 31. + n)), petal * bkS(0., .05, a) * bkS(1., .86, a));
  }
  // seeds and gnats in the sun over the grass
  vec2 g = f * vec2(1.7778, 1.) * 15. + vec2(-t * .10, sin(t * .2) * .3); ivec2 id = ivec2(floor(g)); float h = ihash(id); vec2 o = .5 + .32 * vec2(sin(t * .7 + h * 50.), cos(t * .55 + h * 80.)); col += vec3(1., .88, .55) * step(h, .30) * bkS(.055, .0, length(fract(g) - o)) * bkS(.56, .40, f.y) * bkS(.06, .2, f.y) * .45 * (.6 + .4 * sin(t * 1.4 + h * 70.));
  // a flock going over
  for (int i = 0; i < 5; i++) {
    float n = float(i), T = t * .011 + .47 - n * .010; vec2 c = vec2(fract(T) * 1.3 - .15, .885 + .03 * sin(T * 11.) - abs(n - 2.) * .007); float s = .0065, beat2 = sin(t * 5.6 + n * 1.9); vec2 q = (f - c) * vec2(1.7778, 1.) / s; if (abs(q.x) > 1.3 || abs(q.y) > 1.3) continue;
    float y = abs(q.x) * (.30 + .44 * beat2) - q.x * q.x * .30, th = .15 * (1. - abs(q.x)) + .02, e = PX / s; col = mix(col, vec3(.13, .16, .20), bkS(th + e, th - e * .4, abs(q.y - y)) * step(abs(q.x), 1.) * .85);
  }
  return bkShade(col, p, .32, .40) * .98;
}
`),

  // Sky lanterns: a river town at nightfall lets hundreds of paper lanterns go. The river, the hills and a lantern were modelled and
  // rendered in Blender; the lanterns rise, sway and light the water here.
  lanterns: shader(`
const float BK_H = 3264.;
${BAKED_SCENE}
const float LN_Y = .452;   // the far waterline

// One depth of lanterns: a slow lattice drifting up, one lantern to a cell at most. at is the place looked at, s cells to the picture's height.
vec4 lnLayer(vec2 at, float s, float n, float t, float many, float lod) {
  vec2 g = vec2(at.x * 1.7778 - t * .0045 / (1. + n * .3) + n * 3.7, at.y - t * (.0050 + .0105 * (8. / s))) * s; g.x += .16 * sin(t * .22 + floor(g.y) * 1.7 + n); ivec2 id = ivec2(floor(g)); int k = int(n) * 57; float h = ihash(id + k); if (h > many) return vec4(0.);
  float a = ihash(id + k + 7), b = ihash(id + k + 19), sz = .30 + .11 * a; vec2 o = vec2(.5) + vec2(.5 - sz * .78, .5 - sz * .9) * (vec2(a, b) * 2. - 1.) * .9 + .035 * vec2(sin(t * .8 + h * 90.), sin(t * .6 + b * 70.)), q = fract(g) - o; float tilt = .10 * sin(t * .7 + h * 60.); vec2 w = rot(tilt) * q / sz;
  vec4 c = bkCut(vec2(w.x * .5 + .5, w.y * .5 + .5), vec4(512. * floor(b * 3.99) + 2., 1728., 508., 512.), lod); float burn = .86 + .16 * sin(t * (2.2 + a) + h * 40.) * sin(t * 1.3 + b * 30.); float halo = exp(-dot(q, q) * 26.) * bkS(.5, .30, max(abs(q.x), abs(q.y)));
  return vec4(c.rgb * vec3(1.10, .92, .70) * burn * 1.10 + vec3(1., .40, .12) * halo * .30 * burn, c.a);
}
// how near the scene is, to the pixel: 1 where nothing stands before a lantern that far off
float lnClear(vec2 f, float near) { return bkS(.010, .002, textureLod(u_sprite, vec2(clamp(f.x, .001, .999), (2240.5 + clamp(1. - f.y, .001, .999) * 1152. - 0.) / BK_H), 0.).r - near) ; }
vec3 lnOver(vec3 col, vec4 c, float k) { return col * (1. - c.a * k) + c.rgb * k; }

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f0 = bkAt(p, 1.06, .62, .0), lean = pointerP(), f = bkLean(f0, vec2(.012, .005)); vec4 m = bkMap(f, 0.); float wet = m.g, d = max(LN_Y - f.y, 0.);
  // the river: long slow ripples, tighter toward the far bank
  float y = 1. / (d + .035); vec2 rip = vec2(inoise(vec2(f.x * 16. * (1. + y * .08), y * 5. + t * .8)) - .5, inoise(vec2(f.x * 9. * (1. + y * .08) + 5., y * 8. - t * 1.1)) - .5) * wet; vec2 at = f + rip * vec2(.004, .016) * (.25 + d * 2.2);
  vec3 col = bkPic(at); float beat = inoise(vec2(t * 1.1, 3.)); vec2 cell = floor(f * vec2(34., 20.)); col = bkLight(col, f, vec3(.93 + .12 * sin(t * (.7 + ihash(ivec2(cell))) + ihash(ivec2(cell) + 5) * 50.), .9 + .25 * inoise(vec2(t * .3, 1.)), 1.));
  vec3 e = vec3(.0); float px = u_res.y, up = bkS(LN_Y - .01, LN_Y + .10, f.y);
  // far to near; the ones beyond the houses stay behind them
  float o1 = lnClear(f, 0.2857), o2 = lnClear(f, 0.4795), o3 = lnClear(f, 0.7119);
  col = lnOver(col, lnLayer(f0, 26., 1., t, .34, 2.6), up * o1); col = lnOver(col, lnLayer(f0 + lean * .003, 15., 2., t, .30, 1.6), up * o2);
  // what the water gives back of them
  // the water gives them back as long broken streaks of light
  if (wet > .02 && d > 0.) {
    float lines = .35 + 1.1 * bkS(.34, .72, inoise(vec2(f.x * 30. + rip.x * 14., y * 13. + t * 1.1))) * bkS(.25, .6, inoise(vec2(f.x * 75., y * 30. - t * 1.6))); vec3 g_ = vec3(0.);
    for (int i = 0; i < 6; i++) { float k = (float(i) - 2.5) / 2.5, w = 1. - .7 * k * k; vec2 r = vec2(f0.x + rip.x * (.010 + .045 * d), LN_Y + d * 1.04 + k * (.012 + .075 * d) + rip.y * .03); g_ += w * (lnLayer(r, 15., 2., t, .30, 4.5).rgb * .8 + lnLayer(r, 8.5, 3., t, .26, 5.).rgb * 1.1); }
    col += g_ * .105 * lines * wet * bkS(.0, .02, d) * bkS(.50, .10, d);
  }
  col = lnOver(col, lnLayer(f0 + lean * .008, 8.5, 3., t, .26, .5), bkS(LN_Y - .10, LN_Y + .04, f.y) * o3); vec4 big = lnLayer(f0 + lean * .020, 4.1, 4., t, .22, 0.); col = lnOver(col, big, 1.);
  vec2 st = f * vec2(1.7778, 1.); col += bkS(.4, .95, m.b) * vec3(.85, .9, 1.) * stars(st, 26., .30, t) * bkS(.6, .8, f.y) * (1. - big.a);
  return bkShade(col, p, .34, .40) * 1.04;
}
`),

  // Tung tung tung: under the porch roof of a night watch post, a street lamp out in the fog, a hollow log and a baseball bat hanging from the beam.
  // Porch, street, log and bat were modelled and rendered in Blender; the breeze that stirs those two, the fog, the lamp and the moths are worked out here.
  tung: shader(`
const float BK_H = 2752.;
${BAKED_SCENE}
const vec4 TG_D = vec4(0.61993, 0.98406, 0.20463, 0.72757), TG_B = vec4(0.50000, 0.99304, 0.20778, 0.73877); const vec2 TG_LAMP = vec2(0.34167, 0.65131);

vec4 tgHang(vec2 f, vec4 at, float turn, float cell, float wide) { vec2 q = (f - at.xy) * vec2(1.7778, 1.); q = rot(-turn) * q / vec2(1.7778, 1.); vec2 c = vec2(q.x / at.z + .5, (q.y + at.w * .955) / at.w); if (c.x < .004 || c.y < .004 || c.x > .996 || c.y > .996) return vec4(0.); return bkCut(c, vec4(cell * 512., 1728., 512., 1024.), clamp(log2(1024. / at.w * PX / (1.03 * wide)), 0., 4.)); }

vec3 theme(vec2 uv, vec2 p, float t) {
  float wide = max(1., u_res.x / u_res.y / 1.7778); vec2 A = vec2(1.7778, 1.), f = bkLean(bkAt(p, 1.03, .66, .0), vec2(.010, .004)); vec4 m = bkMap(f, 0.);
  // an old bulb: a soft unsteadiness, a short dip now and then
  float hum = .97 + .03 * inoise(vec2(t * 7., 1.)) - .22 * bkS(.90, .97, inoise(vec2(t * 1.7, 7.))) * (.6 + .4 * inoise(vec2(t * 21., 3.)));
  vec3 col = bkLight(bkPic(f), f, vec3(1., 1., hum));
  // the two that hang from the beam, a breath of wind in them
  float gust = .6 + .4 * sin(t * .23);
  vec4 v = tgHang(f, TG_D, (.008 * sin(t * .95) + .003 * sin(t * .41)) * gust, 0., wide); col = col * (1. - v.a) + v.rgb; v = tgHang(f, TG_B, (.026 * sin(t * 1.22 + .8) + .008 * sin(t * .53)) * gust, 1., wide); col = col * (1. - v.a) + v.rgb;
  // fog rolling through the lamplight, out in the street
  float n1 = ifbm(vec2(f.x * 2.6 - t * .030, f.y * 6. + t * .008)), n2 = ifbm(vec2(f.x * 5.4 + t * .022 + 7., f.y * 11.)), fog = bkS(.34, .78, n1 * .6 + n2 * .5), out_ = bkS(.62, .40, m.r) * (1. - v.a); vec2 l1 = (f - TG_LAMP) * A;
  col = mix(col, col * .80 + vec3(.52, .28, .12) * .42, fog * bkS(.62, .30, f.y) * .38 * out_); col += vec3(1., .54, .20) * exp(-length(l1 * vec2(1., .72)) * 5.2) * (.08 + .20 * fog) * hum * bkS(.05, -.02, l1.y) * mix(.35, 1., out_);
  // moths round the lamp
  for (int i = 0; i < 7; i++) { float h = ihash(ivec2(i, 21)), w = t * (1.3 + 1.6 * h) + h * 40., R = .034 * (.55 + .8 * h); vec2 o = TG_LAMP + vec2(cos(w) * R + sin(w * 2.7) * R * .4, (sin(w * 1.3) * .62 + .25 * cos(w * 3.1)) * R * 1.4 - .010); float a = bkS(.0030, .0009, length((f - o) * A * vec2(1., 1.5 + sin(t * 40. + h * 9.)))); col = mix(col, vec3(1., .82, .52), a * .85 * (1. - v.a)); }
  return bkShade(col, p, .30, .38) * 1.06;
}
`),

  // Airship harbor: a town built up a pillar of rock over the clouds, a great airship tied to its mast. Town, piers and ships were
  // modelled and rendered in Blender; here the tied ship rides at its lines, two others come and go, clouds roll and bunting flaps.
  airships: shader(`
const float BK_H = 2944.;
${BAKED_SCENE}

// A passing ship: which one (0, 1), its middle, its width on the picture, which way it's heading.
vec4 ahShip(vec2 f, float which, vec2 c, float w, float dir, float tilt) { vec2 q = (f - c) * vec2(1.7778, 1.) / w; if (abs(q.x) > .56 || abs(q.y) > .36) return vec4(0.); q = rot(tilt) * q; q.x *= dir; return bkCut(vec2(q.x + .5, q.y / .625 + .5), vec4(which * 1024. + 1., 2304., 1022., 640.), 0.); }

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f0 = bkAt(p, 1.06, .655, .0), f = bkLean(f0, vec2(.014, .007));
  // the great ship lifts and settles, held at the nose
  float tied = bkS(.402, .24, f.x) * bkS(.46, .53, f.y); vec2 at = f + vec2(.0010 * sin(t * .37), .0045 * sin(t * .52) + .0018 * sin(t * .83 + 1.)) * tied;
  vec4 m = bkMap(at, 0.); float flag = m.g; at += flag * vec2(.0012 * sin(t * 6. + f.x * 260.), .0022 * sin(t * 5. + f.x * 210. + f.y * 60.));
  vec3 col = bkPic(at); m = bkMap(at, 0.); float sky = bkS(.4, .95, m.b), far_ = bkS(.40, .30, m.r);
  if (sky > .01) col = mix(col, bkSky(f, vec2(mix(.0022, .0062, bkS(.42, .10, f.y)), 0.), 24., t, 1728.), sky);
  vec2 cell = floor(f * vec2(60., 36.)); col = bkLight(col, f, vec3(.94 + .10 * inoise(vec2(t * .08, 2.)), .92 + .12 * sin(t * (.6 + ihash(ivec2(cell))) + ihash(ivec2(cell) + 7) * 40.), 1.));
  // a small one far away over the hills, a nearer one coming through below
  vec3 air = vec3(.80, .72, .56); float a = fract(t / 96. + .40), b = fract(t / 74. + .27);
  vec4 s1 = ahShip(f0, 1., vec2(a * 1.5 - .25, .845 + .012 * sin(t * .3) + .03 * a), .150, 1., .02 * sin(t * .4)); col = mix(col, mix(s1.rgb, air, .34), s1.a * max(sky, far_ * .0));
  vec4 s2 = ahShip(f0, 0., vec2(1.35 - b * 1.7, .315 + .016 * sin(t * .42) - .03 * b), .36, -1., .025 * sin(t * .33 + 1.)); col = mix(col, s2.rgb * vec3(1.02, .96, .90), s2.a * max(sky, far_));
  // wisps in front of everything low down
  float w = ifbm(vec2(f.x * 3.2 + t * .040, f.y * 8. + t * .006)) * .65 + ifbm(vec2(f.x * 7. + t * .07, f.y * 15. + 6.)) * .40, wisp = bkS(.50, .82, w + .22 * bkS(.30, .0, f.y)) * bkS(.40, .10, f.y); col = mix(col, vec3(.86, .74, .58), wisp * .55);
  // gulls wheeling round the rock
  for (int i = 0; i < 7; i++) {
    float n = float(i), T = t * (.16 + .03 * hash(vec2(n, 1.))) + n * 1.7, r = .10 + .07 * hash(vec2(n, 5.)); vec2 c = vec2(.63 + r * cos(T), .70 + .10 * hash(vec2(n, 3.)) - .05 * n * .4 + r * .28 * sin(T)); float s = .0052 * (1. - .30 * sin(T)), beat = sin(t * (4.6 + hash(vec2(n, 8.))) + n * 2.) * bkS(-.3, .5, sin(t * .7 + n)); vec2 q = (f - c) * vec2(1.7778, 1.) / s; if (abs(q.x) > 1.3 || abs(q.y) > 1.3) continue;
    float y = abs(q.x) * (.28 + .40 * beat) - q.x * q.x * .28, th = .14 * (1. - abs(q.x)) + .03, e = PX / s; col = mix(col, vec3(.97, .93, .86), bkS(th + e, th - e * .4, abs(q.y - y)) * step(abs(q.x), 1.) * .92);
  }
  return bkShade(col, p, .44, .42) * .98;
}
`),

  // Pool day: a tiled pool from straight above on a hot afternoon. Pool, deck, parasols and everything afloat were modelled and rendered
  // in Blender; the water bends the tiles, throws its net of light and carries the floats about here.
  pool: shader(`
const float BK_H = 2752.;
${BAKED_SCENE}

// The net light makes on the bottom: three crossing sets of folds, drawn thin where they meet.
float pdNet(vec2 q, float t) { float a = 0.; vec2 w = q; for (int i = 0; i < 3; i++) { float n = float(i); w = rot(1.1) * w * 1.18 + vec2(t * .11, -t * .07); w += .42 * vec2(sin(w.y * 1.9 + t * .7 + n), cos(w.x * 1.7 - t * .6 + n * 2.)); a += 1. - abs(inoise(w * 1.25) * 2. - 1.); } return pow(a / 3., 7.) * 3.2; }
// One floating thing: where it is now, its turn, how big; drawn from its cell of the sheet.
vec3 pdAt(float n, float t) { vec2 home = n < 1. ? vec2(.60, .40) : n < 2. ? vec2(.80, .22) : n < 3. ? vec2(.40, .235) : n < 4. ? vec2(.17, .36) : n < 5. ? vec2(.735, .43) : n < 6. ? vec2(.575, .10) : n < 7. ? vec2(.955, .335) : vec2(.44, .475); float a = t * (.055 + .012 * hash(vec2(n, 2.))) + n * 1.9; return vec3(home + vec2(.042, .036) * vec2(sin(a) + .4 * sin(a * 2.3 + n), cos(a * 1.13) + .4 * sin(a * 1.9)), .16 * n + .55 * sin(a * .8 + n) + .03 * t * (mod(n, 2.) * 2. - 1.)); }

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.22, .60, -.075), lean = pointerP() * .006; f = clamp(f + lean, .001, .999); vec4 m = bkMap(f, 0.); float g = m.g, water = m.b, leaf = bkS(.72, .92, g);
  vec2 w = f * vec2(1.7778, 1.) * 8.2; float e = .06, h0 = inoise(w * 1.1 + t * .32) + .5 * inoise(w * 2.3 - vec2(t * .5, t * .3)), hx = inoise((w + vec2(e, 0.)) * 1.1 + t * .32) + .5 * inoise((w + vec2(e, 0.)) * 2.3 - vec2(t * .5, t * .3)), hy = inoise((w + vec2(0., e)) * 1.1 + t * .32) + .5 * inoise((w + vec2(0., e)) * 2.3 - vec2(t * .5, t * .3)); vec2 dh = vec2(hx - h0, hy - h0) / e;
  // rings pushed out by whatever is floating
  vec3 at0; vec4 top = vec4(0.); float shade = 0., rim = 0.; vec2 push = vec2(0.);
  for (int i = 0; i < 8; i++) {
    float n = float(i); vec3 a = pdAt(n, t); float sz = (n > 3.5 && n < 4.5) ? .165 : n > 6.5 ? .175 : .185; vec2 d = (f - a.xy) * vec2(1.7778, 1.), sun = d - vec2(.062, -.050) - dh * .006; float r = length(d) / sz;
    if (length(sun) < sz * .8) { vec2 q = rot(-a.z) * sun / (2. * sz) * 1.0 + .5; float col_ = mod(n, 4.), row = floor(n / 4.); shade = max(shade, bkCut(q, vec4(col_ * 512. + 1., 1728. + row * 512. + 1., 510., 510.), 3.2).a); }
    if (r < 2.2) push += normalize(d + 1e-4) * sin(r * 13. - t * 2.2) * exp(-r * 1.7) * .22;
    if (r < .8) { vec2 q = rot(-a.z + .02 * sin(t * 1.1 + n)) * d / (2. * sz) + .5; float col_ = mod(n, 4.), row = floor(n / 4.); vec4 c = bkCut(q, vec4(col_ * 512. + 1., 1728. + row * 512. + 1., 510., 510.), .0); top = mix(top, vec4(c.rgb, 1.), c.a * (1. - top.a * 0.)); rim = max(rim, bkCut(q, vec4(col_ * 512. + 1., 1728. + row * 512. + 1., 510., 510.), 3.6).a); }
  }
  dh += push * 2.4; vec2 bent = f + dh * vec2(.0036, .0064) * water, sway = leaf * vec2(.0011 * sin(t * 1.5 + f.y * 60. + f.x * 23.), .0014 * sin(t * 1.9 + f.x * 71.)); vec3 col = bkPic(bent + sway); float lit = bkShare(bent).r;
  if (water > .01) {
    float net = pdNet(w * .62 + dh * .10, t); vec3 c = col; c *= mix(vec3(.80, .92, .96), vec3(1.05, 1.03, 1.), lit); c *= 1. - .52 * shade; c += vec3(.62, .92, .86) * net * (.20 + .80 * lit) * (1. - .75 * shade) * .62;
    float sky = bkS(.55, 1.5, dot(dh, vec2(-.62, .78))), glint = bkS(1.75, 2.3, dot(dh, vec2(-.75, .66))); c += vec3(.62, .80, .92) * sky * .10 + vec3(1., .97, .86) * glint * .55; c = mix(c, c * .80 + vec3(.02, .05, .06), rim * .55); col = mix(col, c, water);
  }
  col = bkLight(col, f, vec3(.95 + .09 * inoise(vec2(t * .11, 4.)), 1., 1.)); col = mix(col, top.rgb, top.a * bkS(.05, .35, water + top.a * 0. + bkS(.62, .55, f.y)));
  // a gull's shadow going over once in a while
  float T = fract(t / 31. + .7); vec2 q = (f - vec2(T * 2.2 - .5, .35 + .5 * T)) * vec2(1.7778, 1.) / .055; q = rot(-.42) * q; float beat = .75 + .25 * sin(t * 2.2), wing = bkS(.24, .02, abs(q.x + .45 * abs(q.y) / beat - .1) + .10 * abs(q.y)) * bkS(1.05, .85, abs(q.y) / beat), body = bkS(.16, .06, length(q * vec2(.34, 1.3))); col *= 1. - .30 * max(wing, body);
  return bkShade(col, p, .42, .36) * .80;
}
`),

  // Circuit board: a mainboard from the height of its capacitors. Board, chips and traces were modelled and rendered in Blender along with
  // a map of every trace; here signals run along them, green for the most part and amber on the wide buses, and the memory lights breathe.
  circuit: shader(`
const float BK_H = 2880.;
${BAKED_SCENE}

vec3 cbPath(vec2 f, float lod) { return textureLod(u_sprite, vec2(clamp(f.x, .001, .999), (1728.5 + (1. - clamp(f.y, .001, .999)) * 1151.) / BK_H), lod).rgb; }
// a signal: a bright head, a tail that thins out behind it; not every slot carries one
vec3 cbRun(vec3 r, float t) {
  float k = bkS(.16, .40, r.b) * bkS(.26, .42, length(r.rg - .5)); if (k <= 0.) return vec3(0.); float wide = step(.75, r.b), a = fract(atan(r.g - .5, r.r - .5) / 6.2832 - t * mix(.17, .26, wide)), b = 1. - a;
  float s = exp(-b * 13.) * .85 + exp(-min(a, b) * 60.) * 1.5; return k * s * mix(vec3(.16, 1., .62), vec3(1., .62, .18), wide);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.22, .585, -.082); f = bkLean(f, vec2(.016, .008)); vec4 m = bkMap(f, 0.); vec3 col = bkPic(f), sh = bkShare(f);
  // the memory's light runs along the sticks and falls on what's near; a slow drift in the lamp beside the board
  float wave = .62 + .38 * sin(t * 1.25 - f.x * 13. + f.y * 7.); col = bkLight(col, f, vec3(wave * 1.10, .90 + .16 * sin(t * .23), 1.)); col = mix(col, col * mix(vec3(1.), vec3(.55, 1.1, 1.5), .5 + .5 * sin(t * .21 + f.x * 5.)), bkS(.25, .8, sh.r) * .55);
  // processor working: bursts leave it and the whole board answers
  float burst = pow(.5 + .5 * sin(t * .785), 6.); vec3 r = cbPath(f, 0.), run = cbRun(r, t); float on = bkS(.08, .28, r.b); col += on * vec3(.02, .14, .10) * (.30 + .7 * burst); col += run * (.95 + .35 * burst);
  // glow spilled on the mask and on the feet of the parts
  vec3 g = vec3(0.); for (int i = 0; i < 10; i++) { float n = float(i), a = n * 2.39996, w = .0016 + .0011 * n * (.45 + .55 * m.r); g += cbRun(cbPath(f + vec2(cos(a), sin(a) * 1.5) * w, 1.), t) * (1.15 - .09 * n); } col += g * (.050 + .34 * dot(col, vec3(.33)));
  // motes near the lens
  for (int i = 0; i < 2; i++) { float n = float(i), s = 9. - 3.5 * n; vec2 w = f * vec2(1.7778, 1.) * s + vec2(t * .035 + n * 4., -t * .018 + .3 * sin(t * .1)); ivec2 id = ivec2(floor(w)) + 40 * i; float h = ihash(id); vec2 o = .3 + .4 * vec2(ihash(id + 3), ihash(id + 8)); float d = length(fract(w) - o), rad = .035 + .09 * ihash(id + 5); col += step(h, .34) * bkS(rad, rad * .72, d) * (.55 + .45 * bkS(rad * .5, rad, d)) * mix(vec3(.25, .9, .7), vec3(1., .7, .35), step(.24, h)) * .050 * (.6 + .4 * sin(t * .7 + h * 60.)); }
  return bkShade(col, p, .34, .40) * 1.04;
}
`),

  // Sushi belt: a counter seat at a conveyor sushi bar. The bar and ten plates were modelled and rendered in Blender; the belt runs, the
  // plates come round on it, tea steams and the neon hums here.
  sushi: shader(`
const float BK_H = 2496.;
${BAKED_SCENE}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.16, .60, -.062); f = clamp(f + pointerP() * .004, .001, .999); vec4 m = bkMap(f, 0.); vec3 col = bkPic(f), sh = bkShare(f);
  float hum = .93 + .05 * sin(t * 2.3) + .05 * inoise(vec2(t * 5., 1.)), dip = 1. - .45 * step(.985, hash(vec2(floor(t * 9.), 3.))) * step(.6, hash(vec2(floor(t * .5), 5.))), wx = (f.x - .5) * 25.6;
  col = bkLight(col, f, vec3(.97 + .05 * sin(t * .7 + floor((wx + 10.6) / 5.7 + .5) * 2.1), hum * dip, 1.));
  // the belt: metal scales sliding by, each lapping the next
  vec2 g = vec2(wx, (f.y - .58) * 14.4 / .454); float run = t * .82, belt = bkS(-1.44, -1.40, g.y) * bkS(1.44, 1.40, g.y);
  if (belt > 0.) { float x = g.x - run, r = x / 1.02 - .36 * (1. - g.y * g.y * .47), a = fract(r), e = PX * 25.6 / 1.7778; float lap = bkS(.0, .16, a), edge_ = bkS(.03 + e, .0, a) + bkS(.97 - e, 1., a) * .6; vec3 c = col * (.62 + .55 * lap + .22 * bkS(.35, .75, a) * bkS(1., .7, a)); c += vec3(1., .74, .46) * bkS(.05, .10, a) * bkS(.17, .11, a) * .10 * (.6 + .4 * cos((wx - .8) * 1.102)); c *= 1. - .55 * edge_; col = mix(col, c, belt); }
  // plates: ten kinds in no fixed order, a gap now and then
  float s = 3.10, u = (g.x - run) / s, up = (f.y - .58) * 14.4, lamp = .92 + .16 * cos((wx - .8) * 1.102);
  for (int i = 0; i < 2; i++) {
    float n = floor(u) + float(i) - step(fract(u), .5) , h = hash(vec2(n, 7.)), x = (u - n - .5) * s + s * .5 - s * .5; if (h > .90 || abs(x) > 1.9) continue; float k = floor(hash(vec2(n, 2.)) * 9.99), wob = .012 * sin(t * 7. + n * 3.);
    vec2 sq = vec2((x - .10) / 1.28, (up + .16) / .56); col *= 1. - .62 * bkS(1.12, .55, length(sq)) * belt;
    vec4 c = bkCut(vec2((x + 1.4) / 2.8, (up + 1.0 - wob) / 2.25), vec4(409.6 * mod(k, 5.) + 1., 1728. + 20. + 384. * floor(k / 5.), 407.6, 330.), 0.); col = mix(col, c.rgb * vec3(1.06, .97, .86) * lamp * (1. - .0 * h), c.a);
  }
  // steam off the cups on the counter, and a little from the kitchen side
  for (int i = 0; i < 7; i++) {
    float n = float(i); vec2 c = n < 1. ? vec2(-4.6, -4.9) : n < 2. ? vec2(3.4, -4.7) : n < 3. ? vec2(10.2, -5.0) : n < 4. ? vec2(-11.2, -4.8) : n < 5. ? vec2(-7.6, -10.4) : n < 6. ? vec2(1.6, -9.8) : vec2(8.4, -10.8); vec2 q = vec2(wx - c.x, (f.y - .58) * 14.4 - c.y * .454 - .75); if (abs(q.x) > 1. || q.y < -.05 || q.y > 2.6) continue;
    float y = q.y, a = q.x - .24 * sin(y * 2.4 - t * 1.1 + n * 2.) * y * .55 - .10 * sin(y * 5.1 - t * 1.9 + n), w = .10 + .17 * y, wisp = bkS(.30, .75, inoise(vec2(a / w * 1.1 + n * 9., y * 1.5 - t * .75))) ; col += vec3(1., .86, .70) * exp(-a * a / (w * w)) * wisp * bkS(-.05, .35, y) * bkS(2.5, .6, y) * .17;
  }
  return bkShade(col, p, .40, .42) * .96;
}
`),

  // Pinball: a table from the player's end. Table and flippers were modelled and rendered in Blender; one ball was played on its plan by
  // the laws of motion, and that game runs here piece by piece, lighting what it hits, scoring on the display, then the next ball is shot.
  pinball: shader(`
const float BK_H = 2304.;
${BAKED_SCENE}
const float PB_T = 27.1793;

// The game so far: the last bounce, the ball's place and speed then, what it struck, the score.
void pbGame(float u, out float t0, out vec4 m, out float what, out float sum) {
  t0 = 25.5793; m = vec4(0., -9., 0., 0.); what = 15.; sum = 27140.0;
  if (u < 0.8000) { t0 = 0.0000; m = vec4(9.300, 1.400, 0.000, 27.500); what = 0.0; sum = 0.0; }
  else if (u < 1.0960) { t0 = 0.8000; m = vec4(9.300, 19.240, -13.305, -0.587); what = 2.0; sum = 50.0; }
  else if (u < 1.4693) { t0 = 1.0960; m = vec4(5.362, 18.497, -11.103, 9.674); what = 10.0; sum = 1050.0; }
  else if (u < 1.7013) { t0 = 1.4693; m = vec4(1.217, 21.202, -11.103, -2.651); what = 1.0; sum = 1050.0; }
  else if (u < 1.8727) { t0 = 1.7013; m = vec4(-1.359, 20.237, -3.794, 6.733); what = 14.0; sum = 1060.0; }
  else if (u < 2.1767) { t0 = 1.8727; m = vec4(-2.009, 21.200, -3.794, -2.478); what = 1.0; sum = 1060.0; }
  else if (u < 2.4820) { t0 = 2.1767; m = vec4(-3.163, 19.846, 4.336, -1.620); what = 14.0; sum = 1070.0; }
  else if (u < 2.9633) { t0 = 2.4820; m = vec4(-1.839, 18.745, -3.115, 3.087); what = 14.0; sum = 1080.0; }
  else if (u < 4.7533) { t0 = 2.9633; m = vec4(-3.338, 18.725, 1.629, 2.223); what = 14.0; sum = 1090.0; }
  else if (u < 5.4353) { t0 = 4.7533; m = vec4(-0.412, 1.882, 2.168, 22.059); what = 3.0; sum = 1090.0; }
  else if (u < 6.0827) { t0 = 5.4353; m = vec4(1.067, 13.903, -0.692, -14.022); what = 9.0; sum = 2090.0; }
  else if (u < 6.5780) { t0 = 6.0827; m = vec4(0.612, 2.115, 7.169, 22.132); what = 4.0; sum = 2090.0; }
  else if (u < 7.0200) { t0 = 6.5780; m = vec4(4.163, 11.482, -3.547, -16.626); what = 11.0; sum = 3090.0; }
  else if (u < 7.6007) { t0 = 7.0200; m = vec4(2.590, 2.878, -2.319, 22.730); what = 4.0; sum = 3090.0; }
  else if (u < 8.1953) { t0 = 7.6007; m = vec4(1.243, 13.885, -3.991, -15.624); what = 9.0; sum = 4090.0; }
  else if (u < 8.7807) { t0 = 8.1953; m = vec4(-1.123, 2.314, -12.613, 19.367); what = 3.0; sum = 4090.0; }
  else if (u < 9.7727) { t0 = 8.7807; m = vec4(-8.506, 11.423, 9.081, 11.758); what = 8.0; sum = 6590.0; }
  else if (u < 10.2387) { t0 = 9.7727; m = vec4(0.503, 16.690, 4.539, 12.714); what = 9.0; sum = 7590.0; }
  else if (u < 10.6693) { t0 = 10.2387; m = vec4(2.618, 21.203, 4.539, -3.661); what = 1.0; sum = 7590.0; }
  else if (u < 10.9067) { t0 = 10.6693; m = vec4(4.573, 18.421, -2.426, 13.280); what = 10.0; sum = 8590.0; }
  else if (u < 11.4620) { t0 = 10.9067; m = vec4(3.997, 21.207, -2.426, -5.607); what = 1.0; sum = 8590.0; }
  else if (u < 11.6707) { t0 = 11.4620; m = vec4(2.649, 16.088, 11.829, -6.924); what = 9.0; sum = 9590.0; }
  else if (u < 11.8667) { t0 = 11.6707; m = vec4(5.118, 14.361, 15.743, 2.966); what = 11.0; sum = 10590.0; }
  else if (u < 12.1787) { t0 = 11.8667; m = vec4(8.204, 14.692, -8.659, 0.418); what = 1.0; sum = 10590.0; }
  else if (u < 12.2820) { t0 = 12.1787; m = vec4(5.502, 14.190, -1.224, 13.444); what = 11.0; sum = 11590.0; }
  else if (u < 12.3967) { t0 = 12.2820; m = vec4(5.375, 15.510, 3.765, -12.964); what = 10.0; sum = 12590.0; }
  else if (u < 12.5553) { t0 = 12.3967; m = vec4(5.807, 13.938, 15.124, -4.155); what = 11.0; sum = 13590.0; }
  else if (u < 13.4627) { t0 = 12.5553; m = vec4(8.207, 13.115, -8.318, -6.218); what = 1.0; sum = 13590.0; }
  else if (u < 13.9947) { t0 = 13.4627; m = vec4(0.655, 2.134, -7.056, 21.232); what = 4.0; sum = 13590.0; }
  else if (u < 14.3953) { t0 = 13.9947; m = vec4(-3.099, 11.589, -5.409, -8.286); what = 12.0; sum = 14090.0; }
  else if (u < 14.9553) { t0 = 14.3953; m = vec4(-5.266, 7.226, 17.711, 3.232); what = 5.0; sum = 14200.0; }
  else if (u < 15.4427) { t0 = 14.9553; m = vec4(4.652, 6.997, -14.246, 15.929); what = 6.0; sum = 14310.0; }
  else if (u < 16.4513) { t0 = 15.4427; m = vec4(-2.291, 13.217, -3.261, 10.137); what = 12.0; sum = 14810.0; }
  else if (u < 16.8913) { t0 = 16.4513; m = vec4(-5.580, 16.828, 0.256, 2.725); what = 13.0; sum = 15310.0; }
  else if (u < 17.6887) { t0 = 16.8913; m = vec4(-5.467, 16.769, 1.802, 0.474); what = 13.0; sum = 15810.0; }
  else if (u < 18.2253) { t0 = 17.6887; m = vec4(-4.030, 13.015, -4.919, -3.829); what = 12.0; sum = 16310.0; }
  else if (u < 18.4240) { t0 = 18.2253; m = vec4(-6.670, 9.088, -9.214, 15.932); what = 5.0; sum = 16420.0; }
  else if (u < 18.6967) { t0 = 18.4240; m = vec4(-8.501, 11.997, 6.634, 13.349); what = 8.0; sum = 18920.0; }
  else if (u < 19.0040) { t0 = 18.6967; m = vec4(-6.692, 15.154, -5.893, -4.375); what = 13.0; sum = 19420.0; }
  else if (u < 19.3900) { t0 = 19.0040; m = vec4(-8.503, 13.195, 4.243, -8.370); what = 8.0; sum = 21920.0; }
  else if (u < 19.4993) { t0 = 19.3900; m = vec4(-6.865, 8.996, -15.015, 11.078); what = 5.0; sum = 22030.0; }
  else if (u < 20.5520) { t0 = 19.4993; m = vec4(-8.507, 10.129, 12.898, 4.623); what = 8.0; sum = 24530.0; }
  else if (u < 21.3767) { t0 = 20.5520; m = vec4(5.071, 7.793, -16.461, 9.536); what = 6.0; sum = 24640.0; }
  else if (u < 22.3960) { t0 = 21.3767; m = vec4(-8.504, 11.236, 11.852, -1.185); what = 8.0; sum = 27140.0; }
  else if (u < 24.0900) { t0 = 22.3960; m = vec4(3.577, 3.275, -0.113, 10.958); what = 1.0; sum = 27140.0; }
  else if (u < 24.7507) { t0 = 24.0900; m = vec4(3.385, 3.185, -6.693, 2.902); what = 1.0; sum = 27140.0; }
  else if (u < 25.5793) { t0 = 24.7507; m = vec4(-1.037, 2.265, 2.353, 1.200); what = 7.0; sum = 27140.0; }
}
vec2 pbBall(float u, float t0, vec4 m) { float a = u - t0; return m.xy + m.zw * a - vec2(0., 6.5) * a * a; }
// the table's slope onto the picture, and how far from the eye
vec3 pbSee(vec2 q) { vec3 w = vec3(q, 1.); return vec3(vec2(dot(vec3(0.053561, 0.015219, 0.569709), w), dot(vec3(0.005484, 0.076132, -0.131608), w)) / dot(vec3(0.002734, 0.037957, 1.000000), w), dot(vec3(0.05656, 0.78575, 20.70225), w)); }
// what a strike lights: a flash at its place, dying off
float pbFlash(vec2 f, float which, float age) {
  if (age < 0. || age > 1.4) return 0.; vec2 c; float s = 60.; if (which > 8.5 && which < 11.5) c = which < 9.5 ? vec2(0.5510, 0.7049) : which < 10.5 ? vec2(0.6666, 0.7615) : vec2(0.6806, 0.6294); else if (which == 5.) c = vec2(0.2760, 0.3052); else if (which == 6.) c = vec2(0.7672, 0.3484); else if (which == 8.) { c = vec2(0.1893, 0.5341); s = 90.; } else return 0.;
  vec2 d = (f - c) * vec2(1.7778, 1.15); return exp(-dot(d, d) * s) * exp(-age * 4.2) * (.75 + .25 * cos(age * 40.));
}
// one numeral in seven bars
float pbDigit(vec2 q, float n) {
  if (abs(q.x) > .62 || abs(q.y) > 1.12) return 0.; n = floor(n + .5); vec2 a = abs(q); float hx = bkS(.10, .05, abs(q.y)) * bkS(.44, .39, a.x), e = .05; float A = bkS(.10, .05, abs(q.y - 1.)) * bkS(.46, .41, a.x), D = bkS(.10, .05, abs(q.y + 1.)) * bkS(.46, .41, a.x), up = step(0., q.y) * bkS(.46, .41, abs(q.y - .5)), dn = step(q.y, 0.) * bkS(.46, .41, abs(q.y + .5)), L = bkS(.10, .05, abs(q.x + .5)), R = bkS(.10, .05, abs(q.x - .5));
  bool n0 = n == 0., n1 = n == 1., n2 = n == 2., n3 = n == 3., n4 = n == 4., n5 = n == 5., n6 = n == 6., n7 = n == 7.; float o = 0.;
  if (!n1 && !n4) o = max(o, A); if (!n0 && !n1 && !n7) o = max(o, hx); if (!n1 && !n4 && !n7) o = max(o, D); if (!n1 && !n2 && !n3 && !n7) o = max(o, up * L); if (!n5 && !n6) o = max(o, up * R); if (n0 || n2 || n6 || n == 8.) o = max(o, dn * L); if (!n2) o = max(o, dn * R); return o;
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.05, .67, .0); f = clamp(f + pointerP() * .004, .001, .999); vec4 mp = bkMap(f, 0.); vec3 sh = bkShare(f); float e = PX / 1.05;
  float u = mod(t + 1.2, PB_T), t0, what, sum, t1, w1, s1, t2, w2, s2; vec4 m, m1; pbGame(u, t0, m, what, sum); pbGame(max(t0 - .002, 0.), t1, m1, w1, s1); vec4 mm; pbGame(max(t1 - .002, 0.), t2, mm, w2, s2);
  // flippers: up for a moment round each shot, each its own side
  float th, wh, sh_; vec4 mh; pbGame(u + .035, th, mh, wh, sh_); float lift = bkS(.17, .13, u + .035 - th), side = step(f.x, (vec4(0.35693, 0.00000, 0.73535, 0.23524)).x * .5 + (vec4(0.35693, 0.00000, 0.73535, 0.23524)).z * .5), up = lift * (wh == 3. ? side : wh == 4. ? 1. - side : 0.);
  vec3 col = bkPic(f); vec4 fr = vec4(0.35693, 0.00000, 0.73535, 0.23524); vec2 fq = (f - fr.xy) / (fr.zw - fr.xy); if (up > 0. && fq.x > 0. && fq.y > 0. && fq.x < 1. && fq.y < 1.) { vec3 k = textureLod(u_sprite, vec2(fq.x * .5 + .5 / 2048. * (1. - 2. * fq.x), (1728.5 + (1. - fq.y) * 575.) / BK_H), 0.).rgb; col = mix(col, k, up * bkS(0., .02, min(min(fq.x, 1. - fq.x), 1. - fq.y))); }
  // lamps in the field run in patterns, quicker after a hit; the caps breathe
  float busy = exp(-(u - t0) * 1.6) * step(1.5, what), chase = .5 + .5 * sin(f.y * 34. + abs(f.x - .5) * 22. - t * 3.6), blink = .5 + .5 * sin(floor(t * 3.) * 2.1 + floor(f.x * 9.) * 1.9 + floor(f.y * 7.) * 2.7); float ins = mix(.30 + .95 * chase, .55 + .8 * blink, .35) + .5 * busy;
  float hit = max(pbFlash(f, what, u - t0), max(pbFlash(f, w1, u - t1), pbFlash(f, w2, u - t2))); col = bkLight(col, f, vec3(ins, .86 + .10 * sin(t * 1.4) + 3.6 * hit, 1.)); col += hit * (vec3(1., .62, .28) * .16 + col * .55);
  // the display
  vec2 a = mix(vec2(0.3436, 0.8577), vec2(0.3384, 0.9525), .5), b = mix(vec2(0.6380, 0.8753), vec2(0.6425, 0.9691), .5), dq = f - mix(a, b, clamp((f.x - a.x) / (b.x - a.x), 0., 1.)); float hh = (vec2(0.3384, 0.9525) - vec2(0.3436, 0.8577)).y * .5, along = (f.x - a.x) / (b.x - a.x);
  if (along > .02 && along < .98 && abs(dq.y) < hh) {
    float shown = floor(mix(s1, sum, bkS(0., .35, u - t0)) / 10.) * 10. + 727000. * 0.; vec2 c = vec2(along * 9. - 1., dq.y / hh * 1.42); float i = floor(c.x), place = 6. - i; vec2 g = vec2((fract(c.x) - .5) * 1.75, c.y); g.x -= g.y * .10; float v = i < 0. || i > 6. ? -1. : mod(floor(shown / pow(10., place) + .001), 10.), lit = v < 0. ? 0. : (shown >= pow(10., place) || place < 1.5 ? pbDigit(g, v) : 0.); float ghost = v < 0. ? 0. : pbDigit(g, 8.); col = vec3(.020, .006, .004) + vec3(1., .34, .06) * (lit * (1.05 + .3 * busy) + ghost * .035);
  }
  // the ball: polished steel, the table turned over in it
  vec2 q = pbBall(u, t0, m); vec3 c = pbSee(q); if (q.y > -1.6) {
    float r = .40 * 39. / 36. / c.z * 1.7778; vec2 d = (f - c.xy) * vec2(1.7778, 1.), sd = (f - pbSee(q + vec2(.28, -.16)).xy + vec2(0., r * .55)) * vec2(1.7778, 1.7); float z = 14. + mp.b * 26., front = bkS(.9, .5, c.z - z); col *= 1. - .62 * bkS(r * 1.35, r * .55, length(sd)) * front;
    float l = length(d); if (l < r + e * 2.) { vec3 n = vec3(d / r, sqrt(max(1. - l * l / (r * r), 0.))); vec3 env = textureLod(u_sprite, vec2(clamp(c.x + n.x * .10, .01, .99), (1. - clamp(c.y + .02 - n.y * .10, .01, .99)) * 1151. / BK_H), 2.).rgb; vec3 k = env * (.55 + .75 * n.z) + vec3(.30, .31, .35) * bkS(-.2, .9, n.y) * .8; k = mix(k, vec3(.05, .04, .06), bkS(.62, 1., l / r) * .75); k += vec3(1., .95, .86) * (pow(max(dot(n, normalize(vec3(-.42, .55, .72))), 0.), 70.) * 1.6 + pow(max(dot(n, normalize(vec3(.50, .62, .60))), 0.), 40.) * .5) + vec3(1., .5, .2) * hit * .5; col = mix(col, k, bkS(r + e, r - e, l) * front); }
  }
  return bkShade(col, p, .36, .40) * .94;
}
`),

  // Sand table: a steel ball rolling through sand, drawing one long line that never lifts. It winds out into a flower, winds back in over it
  // as the next, and so on. The groove, its banks and the grains are all worked out here.
  sand: shader(`
const float SD_R = .98, SD_N = 17., SD_T = 52.;
float sdS(float a, float b, float x) { return smoothstep(a, b, x); }
// Each drawing: how many petals, how deep, how much it twists toward the middle, and the finer beat laid over it.
vec4 sdKind(float n) { n = mod(n, 6.); return n < .5 ? vec4(7., .15, 2.4, .000) : n < 1.5 ? vec4(5., .10, -4.2, .030) : n < 2.5 ? vec4(8., .11, 0., .040) : n < 3.5 ? vec4(3., .24, 5.2, .000) : n < 4.5 ? vec4(11., .06, 3.0, .025) : vec4(4., .20, -2.6, .035); }
// how far the line reaches at this bearing, as a share of a plain spiral
float sdWave(vec4 k, float a, float r) { float w = k.x * a + k.z * (r - SD_R) ; return 1. - k.y * (.5 - .5 * cos(w)) * 2. * sdS(.0, .35, r) - k.w * (.5 - .5 * cos(w * 2.)); }
// one drawing's sand at q, made by the turns lo..hi of its line: height, and how much of the ground there is its own
vec2 sdLine(vec2 q, vec4 k, float lo, float hi) {
  float r = length(q), a = atan(q.y, q.x) / 6.28318; a = a < 0. ? a + 1. : a; float m = sdWave(k, a * 6.28318, r), s = r / m * SD_N / SD_R - a, n = floor(s + .5), own = 1.; if (n + a > hi) { n -= 1.; own = 0.; } else if (n + a < lo) { n += 1.; own = 0.; } if (n + a > hi || n + a < lo) return vec2(0.);
  float gap = SD_R / SD_N * m, d = (s - n) * gap, sl = k.x * k.y * sin(k.x * a * 6.28318 + k.z * (r - SD_R)) * sdS(0., .35, r) / m; d *= inversesqrt(1. + sl * sl);
  float e = abs(d); return vec2(-.0150 * exp(-e * e / .00019) + .0085 * exp(-(e - .0245) * (e - .0245) / .00011), max(own, sdS(.052, .030, e)));
}
// the ball at a turn of the line
vec2 sdBall(float turn, vec4 k) { float a = turn * 6.28318, r = turn * SD_R / SD_N; float m = 1.; for (int i = 0; i < 5; i++) m = sdWave(k, a, r * m); return r * m * vec2(cos(a), sin(a)); }
float sdTurn(float n, float f) { return SD_N * sqrt(mod(n, 2.) < .5 ? max(f, 0.) : max(1. - f, 0.)); }
// the sand now: the new drawing where the ball has been, the last one where it hasn't, long low ripples round them
float sdH(vec2 q, vec4 k, vec4 was, float turn, float outward) {
  vec2 a = outward > .5 ? sdLine(q, k, 0., turn) : sdLine(q, k, turn, SD_N), b = sdLine(q, was, 0., SD_N); float edge = length(q) - SD_R;
  float flat_ = .0052 * sin((q.y + .10 * sin(q.x * 2.3 + 1.) + .035 * sin(q.x * 6. + q.y * 2.)) * 62.) * sdS(.03, .16, edge); return mix(mix(flat_, b.x, b.y), a.x, a.y);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, narrow = sdS(.5, 1.3, aspect); vec2 l = pointerP(); 
  // the table from a chair beside it: the plane falls away toward the top
  vec2 c = vec2(.40 * narrow, .13); vec2 s = p - l * .012; s.y -= min(u_scroll, 3.) * .010; float w = 1. / (1. - .42 * (s.y - .1)), z = mix(1.40, 1.70, 1. - narrow); vec2 q = vec2((s.x - c.x) * w, (s.y - c.y) * w * 1.28) * z; q = rot(.35) * q;
  float u = (t + 28.) / SD_T, n = floor(u), f = fract(u), outward = 1. - mod(n, 2.), turn = sdTurn(n, f); vec4 k = sdKind(n), was = sdKind(n - 1.);
  // slope of the sand, and a lamp low at one side that goes slowly round
  float e = .0022, h = sdH(q, k, was, turn, outward), hx = sdH(q + vec2(e, 0.), k, was, turn, outward), hy = sdH(q + vec2(0., e), k, was, turn, outward); vec2 grad = vec2(hx - h, hy - h) / e;
  float g1 = noise(q * 420.), g2 = noise(q * 230. + 9.), wide = noise(q * 2.2 + 3.); grad += (vec2(g1, g2) - .5) * .34; vec3 nn = normalize(vec3(-grad, 1.));
  float la = 2.25 + .55 * sin(t * .045); vec2 ld = vec2(cos(la), sin(la)); vec3 L = normalize(vec3(ld, .36)), L2 = normalize(vec3(-ld.y, ld.x, .55));
  // its shadow falls off the banks into the grooves
  float sh = 1.; for (int i = 1; i < 5; i++) { float d = float(i) * .0105; sh = min(sh, 1. - sdS(.0, .0045, sdH(q + ld * d, k, was, turn, outward) - h - d * .46)); }
  float key = max(dot(nn, L), 0.) * sh, fill = max(dot(nn, L2), 0.); vec2 lamp = q - ld * 1.5; float fall = 1.5 / (1. + .55 * dot(lamp, lamp));
  vec3 sand = mix(vec3(.66, .52, .42), vec3(.78, .66, .54), wide) * (.86 + .28 * g2); vec3 col = sand * (vec3(1.0, .70, .44) * key * 1.22 * fall + vec3(.13, .20, .40) * (.34 + .80 * fill) + vec3(.06, .045, .07));
  col += vec3(1., .85, .6) * step(.985, hash(floor(q * 300.))) * pow(max(dot(reflect(-L, normalize(vec3(-grad * 1.8, 1.))), vec3(0., -.5, .86)), 0.), 6.) * .8 * sh;
  // the ball
  vec2 b = sdBall(turn, k), d = q - b; float r = .040, below = dot(d, ld); float sd = length(vec2(dot(d, vec2(-ld.y, ld.x)), below + .040)); vec2 sq = vec2(dot(d, vec2(-ld.y, ld.x)), (below + .055) * .52); col *= 1. - .72 * sdS(r * 1.15, r * .55, length(sq)) * step(below, .02);
  vec2 up = rot(.35) * vec2(0., 1.); vec2 o = d - up * .018; float ln = length(o), px = PX * z * 1.2;
  if (ln < r + px * 2.) {
    vec3 m = vec3(o / r, sqrt(max(1. - ln * ln / (r * r), 0.))); float sky = dot(m.xy, up); vec3 rf = reflect(vec3(-up * .55, -.83), m); vec3 kk = mix(sand * vec3(.42, .30, .24), vec3(.10, .14, .24), sdS(-.15, .35, rf.z)); kk *= .75 + .5 * noise(b * 50. + m.xy * 5.); kk += vec3(1.2, .86, .55) * pow(max(dot(rf, normalize(vec3(ld, .55))), 0.), 26.) * 1.9 + vec3(.45, .60, .95) * pow(max(dot(rf, L2), 0.), 9.) * .45; kk *= .55 + .45 * sdS(1., .7, ln / r); col = mix(col, kk, sdS(r + px, r - px, ln));
  }
  col *= mix(1., .62, sdS(.9, 1.9, length(q * vec2(.8, 1.)))); col *= 1. - .40 * sdS(.12, -.22, p.x / aspect) * sdS(-.16, .12, p.y) * narrow; col *= 1. - .34 * sdS(-.10, .22, p.y) * (1. - narrow);
  return 1. - exp(-col * 1.40);
}
`),

  // Slot canyon: sandstone cut by floods, the sun reaching the floor in three places. Rock and light were modelled and rendered in Blender;
  // clouds passing over the slit, the shafts, the dust in them and the sand running off a ledge are drawn here.
  canyon: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}

// A shaft from its gap (a, from.xy) to where it lands (b), its edges ragged like the gap it came through; z is how far off it stands.
float slShaft(vec2 f, vec2 a, vec2 b, float w, float z, float far, float t, float n) {
  float y = (f.y - b.y) / (a.y - b.y); vec2 c = mix(b, a, y); float x = (f.x - c.x) / w, e = abs(x); if (e > 1.6 || y < -.12) return 0.;
  float rays = .55 + .45 * inoise(vec2(x * 3.1 + n * 7., t * .10)) + .35 * (inoise(vec2(x * 9. + n * 3., t * .16 + 5.)) - .5), dust = .60 + .80 * ifbm(vec2(x * 1.3 - t * .02, y * 3.2 - t * .045 + n * 5.));
  return bkS(1.35, .25, e) * rays * dust * bkS(-.10, .10, y) * bkS(z - .02, z + .05, far);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.09, .60, .0); f = clamp(f + pointerP() * vec2(.012, .006) * (1.1 - textureLod(u_sprite, vec2(.5 + f.x * .5, (1152.5 + (1. - f.y) * 575.) / BK_H), 3.).r), .001, .999); vec4 m = bkMap(f, 0.); vec3 col = bkPic(f);
  // a cloud crosses the slit now and then: light goes from the far end first and comes back the same way
  float cl = bkS(.60, .74, inoise(vec2((t + 13.5) * .055 + 1.7 - m.r * .10, 4.))), s1 = 1. - .45 * cl; col = bkLight(col, f, vec3(s1, 1., 1.)); col *= mix(vec3(1.), vec3(.90, .92, 1.06), cl * .7);
  float a = slShaft(f, vec2(.611, 1.059), vec2(.638, .087), .056, .26, m.r, t, 1.), b = slShaft(f, vec2(.593, .824), vec2(.609, .133), .034, .47, m.r, t, 2.), c = slShaft(f, vec2(.535, .663), vec2(.531, .161), .022, .72, m.r, t, 3.);
  vec3 beam = vec3(1., .74, .46) * a * .50 + vec3(1., .68, .40) * b * .52 + vec3(1., .62, .36) * c * .40; col = 1. - (1. - col) * (1. - min(beam * s1, .92));
  // dust turning in the light: seen only inside a shaft, or faintly near the lens
  for (int i = 0; i < 3; i++) {
    float n = float(i), sc = 15. + 11. * n; vec2 w = f * vec2(1.7778, 1.) * sc + vec2(.35 * sin(t * .13 + n * 2.) + t * .04, t * (.11 - .03 * n) + .25 * sin(t * .21 + n)); ivec2 id = ivec2(floor(w)) + 60 * i; float h = ihash(id); vec2 o = .25 + .5 * vec2(ihash(id + 3), ihash(id + 8)) + .16 * vec2(sin(t * .5 + h * 40.), cos(t * .4 + h * 30.)); float d = length(fract(w) - o), r = .035 + .035 * ihash(id + 5);
    col += vec3(1., .82, .56) * step(h, .55) * bkS(r, r * .3, d) * (.03 + 1.5 * (a + b) * s1) * (.45 + .55 * sin(t * (.6 + h) + h * 50.)) * .55;
  }
  // sand running off a ledge on the left wall
  vec2 q = vec2((f.x - .4315) * 1.7778, .515 - f.y); if (abs(q.x) < .05 && q.y > -.02) { float y = max(q.y, 0.), gust = .004 * sin(t * .7 + y * 6.) * y * 4., w = .0030 + .018 * y, x = (q.x - gust - .035 * sqrt(y)) / w, v = sqrt(y + .004) * 3.2 - t * 1.15, str = .45 + .85 * noise(vec2(x * 3. + 4., v * 9.)) * noise(vec2(x * 7., v * 26.)) * 1.8, run = .72 + .28 * sin(t * .31); col = mix(col, vec3(1., .66, .38) * (.50 + .34 * s1), exp(-x * x * 1.1) * str * bkS(-.004, .006, q.y) * bkS(.38, .22, y) * .50 * run); }
  return bkShade(col, p, .40, .42);
}
`),

  // Snow globe: a village under glass on a window sill at blue hour. The room was modelled and rendered in Blender; the snow is drawn here.
  // Every half minute the globe is given a turn: the snow whirls up off the hill, slows, and settles again.
  snowglobe: shader(`
const float BK_H = 1728., SN_T = 34.;
${BAKED_SCENE}

// One drum of flakes turning about the globe's own axis, near side or far (s = 1, -1): q in globe radii from its centre.
float snDrum(vec2 q, float r, float s, float turn, float drop, float up, float n, float lod) {
  if (abs(q.x) > r * .985) return 0.; float a = asin(q.x / r), k = 5.6 + 1.2 * n; vec2 w = vec2((s * a * r + turn * (1.12 - .5 * r)) * k, (q.y + .06 * s * sqrt(max(r * r - q.x * q.x, 0.)) + drop) * k); w.y += .35 * sin(floor(w.x) * 2.4); ivec2 id = ivec2(floor(w)) + 97 * int(n) + (s > 0. ? 0 : 4001);
  float h = ihash(id); if (h > up) return 0.; vec2 o = .22 + .56 * vec2(ihash(id + 3), ihash(id + 8)); vec2 d = fract(w) - o; d.x *= cos(a); float e = .045 + .085 * ihash(id + 5) * ihash(id + 6) + .02; return bkS(up, up - .05, h) * bkS(e, e * .35 - lod, length(d)) * (.55 + .45 * s * .5 + .25);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.09, .715, -.030); f = bkLean(f, vec2(.012, .006)); vec4 m = bkMap(f, 0.); vec3 col = bkPic(f), sh = bkShare(f);
  // lamps in the village steady, candle and fairy lights each at their own pace
  float fl = .90 + .10 * inoise(vec2(t * 2.6, 3.)) + .06 * sin(t * 1.7), tw = .80 + .28 * sin(t * .9 + f.x * 47.); col = bkLight(col, f, vec3(.96 + .06 * sin(t * 1.1 + f.x * 60.), mix(tw, fl, bkS(.75, .55, f.y)), 1.));
  // it's snowing outside too, far past the focus
  float out_ = m.b; if (out_ > .02) for (int i = 0; i < 2; i++) { float n = float(i); vec2 w = f * vec2(1.7778, 1.) * (5.5 + 3. * n) + vec2(t * .05 + .25 * sin(t * .2 + n), t * (.34 + .1 * n)); w.x += .3 * sin(floor(w.y) * 3.1); ivec2 id = ivec2(floor(w)) + 300 + 50 * i; vec2 o = .3 + .4 * vec2(ihash(id + 3), ihash(id + 8)); float r = .13 + .08 * ihash(id + 5); col += vec3(.42, .50, .80) * step(ihash(id), .6) * bkS(r, r * .72, length(fract(w) - o)) * .085 * out_; }
  // the turn: it spins fast at first and runs down, never stepping back
  float u = (t + 31.) / SN_T, n = floor(u), a = fract(u) * SN_T, run = 1. - exp(-a / 5.5), whole = 1. - exp(-SN_T / 5.5), turn = (n * whole + run) * 5.2 + t * .012, wake = bkS(0., 1.6, a), old = 1. - bkS(0., 1.6, a), aloft = mix(.10, .10 + .74 * exp(-pow(a / 17., 2.)), wake) , rise = .55 * (n + bkS(0., 4., a)) ;
  float drop = t * .060 + mix(0., 1., 1.) * (a * .035 + n * SN_T * .035) - rise;
  vec2 c = vec2(.725, .645), q = (f - c) * vec2(1.7778, 1.) / .386; float r = length(q), in_ = bkS(1.0, .97, r) * bkS(-.80, -.74, q.y);
  if (in_ > 0.) {
    float far = 0., near = 0.; for (int i = 0; i < 6; i++) { float k = float(i), rr = .32 + .125 * k; far += snDrum(q, rr, -1., turn, drop, aloft, k, 0.); near += snDrum(q, rr, 1., turn, drop, aloft, k, 0.); }
    vec3 lit = mix(vec3(.62, .70, .98), vec3(1., .78, .50), bkS(-.10, -.62, q.y) * .75) * (.55 + .35 * bkS(.2, -.6, q.y)); float open_ = bkS(.72, .60, m.r); col += lit * (far * .62 * open_ + near * .95) * in_;
    // a gleam slides over the glass as it turns
    float g = bkS(.10, .0, abs(q.x * .8 + q.y * .6 - 1.6 + 3.4 * bkS(0., 5., a) )) * bkS(.55, .95, r) ; col += vec3(.60, .72, 1.) * g * .22 * in_;
  }
  return bkShade(col, p, .36, .40);
}
`),

  // Lava lamps: three of them on a sideboard against printed wallpaper. Everything but the wax was modelled and rendered in Blender; the
  // wax rises, pinches off, meets and sinks back here, and the room takes its light.
  lava: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}

float lvMin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
// the wax in one lamp: distance to it, q across -1..1 (at the widest) and up 0..h
float lvWax(vec2 q, float h, float t, float n) {
  float d = q.y - .20 - .05 * sin(q.x * 3. + t * .5 + n), top = h - q.y - .05; d = lvMin(d, top + .06, .10);
  for (int i = 0; i < 7; i++) {
    float k = float(i), s = hash(vec2(k, n)), per = 17. + 16. * hash(vec2(k, n + 3.)), a = t / per + s * 9. + k * .37, u = .5 - .5 * cos(6.28318 * a); u = mix(u, u * u * (3. - 2. * u), .7); float r = .19 + .22 * hash(vec2(k, n + 6.)), wide = mix(1., .60, u);
    vec2 c = vec2((hash(vec2(k, n + 9.)) - .5) * 1.0 * wide + .13 * sin(a * 9. + k), .02 + u * (h - .06)); float up = sin(6.28318 * a), st = 1. + .22 * abs(up); vec2 e = (q - c) * vec2(sqrt(st), 1. / st); d = lvMin(d, length(e) - r * (1. - .16 * u), .34);
  }
  return d;
}
vec4 lvLamp(vec2 f, vec4 l, float r1, float t, float n, vec3 wax, vec3 liq) {
  float v = (f.y - l.y) / (l.z - l.y), R = mix(l.w, r1, clamp(v, 0., 1.)); vec2 q = vec2((f.x - l.x) / l.w, (f.y - l.y) / (l.w * 1.7778)); float e = PX / (l.w * 1.7778), x = (f.x - l.x) / R; if (abs(x) > 1.04 || v < -.12 || v > 1.02) return vec4(0.);
  float lip = .10 * sqrt(max(1. - x * x, 0.)); float in_ = bkS(1.0, 1. - e * 1.6 * l.w / R, abs(x)) * bkS(-e, e, q.y + lip) * bkS(1.0, .995, v); if (in_ <= 0.) return vec4(0.);
  // the round glass bends what's behind it
  float bend = asin(clamp(x, -1., 1.)) * .6366; vec2 w = vec2(mix(x, bend, .55) * R / l.w, q.y); float h = (l.z - l.y) / (l.w * 1.7778), d = lvWax(w, h, t, n), g = .012; vec2 gr = vec2(lvWax(w + vec2(g, 0.), h, t, n) - d, lvWax(w + vec2(0., g), h, t, n) - d) / g;
  float deep = clamp(-d / .22, 0., 1.), nz = sqrt(deep * (2. - deep)); vec3 N = normalize(vec3(gr * (1. - nz), nz + .05)); float under = bkS(1.15, -.15, v), core = 1. - x * x;
  vec3 c = liq * (.22 + 1.05 * under * under + .10 * core) ; c += wax * exp(-max(d, 0.) * 6.) * .24;
  vec3 k = wax * (.34 + .95 * under + .55 * max(-N.y, 0.) * (.6 + under) + .20 * nz); k = mix(k, k * vec3(1.15, 1.05, .8) + wax.yzx * .06, max(-N.y, 0.)); k += vec3(1., .9, .8) * pow(max(dot(N, normalize(vec3(-.5, .55, .7))), 0.), 24.) * .28; k *= .70 + .30 * nz;
  c = mix(c, k, bkS(e * 1.4, -e * 1.4, d)); c *= .52 + .48 * sqrt(max(core, 0.));
  // window light down the glass, a darker edge
  c += vec3(1., .86, .74) * (bkS(.10, .0, abs(x + .66 - .05 * v)) * .20 * bkS(.02, .12, v) * bkS(.98, .84, v) + bkS(.035, .0, abs(x - .78)) * .16 * bkS(.1, .3, v) * bkS(.95, .6, v)); c = mix(c, c * .45, bkS(.90, 1., abs(x))); return vec4(c, in_);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.06, .645, -.0); f = bkLean(f, vec2(.007, .003)); vec3 col = bkPic(f);
  vec3 lv = vec3(1.) + .10 * vec3(sin(t * .37), sin(t * .29 + 2.), sin(t * .43 + 4.)) + .05 * vec3(sin(t * .91), sin(t * .77 + 1.), sin(t * 1.03 + 3.)); col = bkLight(col, f, lv);
  vec4 a = lvLamp(f, vec4(0.64762, 0.49171, 0.88714, 0.04500), 0.02657, t + 40., 1., vec3(1., .13, .055), vec3(.95, .30, .045)), b = lvLamp(f, vec4(0.81429, 0.45349, 0.76106, 0.03500), 0.02067, t * .92 + 11., 2., vec3(1., .22, .62), vec3(.30, .085, .72)), c = lvLamp(f, vec4(0.48333, 0.44255, 0.71496, 0.03100), 0.01830, t * .96 + 71., 3., vec3(.72, .92, .16), vec3(.03, .42, .40));
  col = mix(col, 1. - exp(-c.rgb * 2.0), c.a); col = mix(col, 1. - exp(-b.rgb * 2.0), b.a); col = mix(col, 1. - exp(-a.rgb * 2.0), a.a);
  return bkShade(col, p, .34, .40);
}
`),

  // Autumn river: a clear river bending through red and gold woods toward the hills. Modelled and rendered in Blender; the water's running,
  // the leaves coming down and riding it, the light moving in the crowns and the drifting sky are done here.
  autumn: shader(`
const float BK_H = 2304.;
${BAKED_SCENE}

vec2 auRiver(vec2 f) { vec3 w = vec3(f, 1.); return vec2(dot(vec3(14.89705, 4.09078, -9.69925), w), dot(vec3(-1.96991, 31.08892, -6.38850), w)) / dot(vec3(-.00004, -1.62500, 1.), w); }
float auBend(float y) { return 1.6 + 5.5 * sin(y * .058 - .55) + 1.2 * sin(y * .15 + 1.); }
// a leaf: a blade folded along its rib, tumbling; q in its own lengths. Returns colour and cover.
vec4 auLeaf(vec2 q, float a, float flip, float h) { q = rot(a) * q; q.x /= max(abs(flip), .16); float w = .30 * (1. - pow(abs(q.y) * 1.02, 1.7)), e = bkS(.05, -.03, abs(q.x) - w) * step(abs(q.y), .98); vec3 c = h < .35 ? vec3(.80, .20, .03) : h < .65 ? vec3(.88, .46, .06) : h < .85 ? vec3(.66, .07, .03) : vec3(.62, .50, .09); return vec4(c * (.62 + .38 * step(0., q.x * flip)) * (1. - .25 * bkS(.05, .0, abs(q.x))), e); }

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.09, .60, -.030); f = bkLean(f, vec2(.012, .005)); vec4 m = bkMap(f, 0.); vec2 g = f; float hor = .598;
  // the river: ripples ride the flow, long and slow far off
  float wet = bkS(.45, .85, m.g) * step(f.y, hor - .05); vec2 w = auRiver(f), r = vec2(w.x - auBend(w.y), w.y + t * 1.25); float far = clamp((w.y + 12.) / 60., 0., 1.);
  if (wet > 0.) { float a = noise(vec2(r.x * 2.2, r.y * .9)) + .5 * noise(vec2(r.x * 5.5 + 4., r.y * 2.1)), b = noise(vec2(r.x * 2.2 + 9., r.y * .9 + 5.)); g += wet * vec2(a - .75, (b - .5) * 1.6) * mix(.0085, .0014, bkS(0., .8, far)); }
  // crowns stirring
  float crown = (1. - wet) * bkS(.40, .55, f.y) * bkS(.15, .5, m.r) * (1. - m.b); g += crown * vec2(.0011 * sin(t * 1.1 + f.x * 30. + f.y * 18.), .0009 * sin(t * 1.5 + f.x * 44.)); g = clamp(g, .001, .999);
  vec3 col = bkPic(g); col = mix(col, bkSky(f, vec2(.0011, 0.), 90., t, 1728.) , m.b * bkS(.55, .68, f.y));
  // sun coming and going through the leaves
  float s = .88 + .22 * inoise(vec2(f.x * 3. + t * .06, f.y * 3. - t * .03)); col = bkLight(col, f, vec3(s, 1., 1.)); vec2 sun = (f - vec2(.98, 1.18)) * vec2(1.7778, 1.); float an = atan(sun.x, -sun.y); col += vec3(1., .66, .34) * (.55 + .45 * inoise(vec2(an * 13., t * .07))) * (.5 + .5 * inoise(vec2(an * 34. + 7., t * .10))) * exp(-length(sun) * 1.5) * .34 * (1. - .6 * m.r);
  // sparkle where the water's rough
  if (wet > 0.) { float k = noise(vec2(r.x * 6., r.y * 3.)) * noise(vec2(r.x * 9. + 3., r.y * 4.5 + t)); col += vec3(1., .80, .58) * wet * bkS(.42, .72, k) * .30 * bkS(-.6, .5, dot(col, vec3(.6)));
    // leaves riding it down
    for (int i = 0; i < 2; i++) { float n = float(i), sc = mix(.85, .55, n); vec2 v = vec2(r.x * sc + n * 3., (w.y + t * (1.05 + .2 * n)) * sc * .55); v.x += .22 * sin(v.y * 1.7 + n); ivec2 id = ivec2(floor(v)) + 80 * i; float h = ihash(id); if (h > .42) continue; vec2 o = .3 + .4 * vec2(ihash(id + 3), ihash(id + 8)), d = (fract(v) - o) / vec2(sc, sc * .55); float L = .17 + .10 * ihash(id + 5); vec4 l = auLeaf(d / L, h * 40. + t * .25 * (h - .2), .8, fract(h * 7.7)); col = mix(col, l.rgb * (.40 + .5 * s) * (1. - .5 * far), l.a * wet * bkS(1., .55, far)); } }
  // leaves coming down through the air, near ones larger
  for (int i = 0; i < 4; i++) {
    float n = float(i), sc = 3.2 + 1.9 * n; vec2 v = f * vec2(1.7778, 1.) * sc; v += vec2(-t * (.22 + .05 * n) + .5 * sin(t * .33 + n * 2.), t * (.34 + .07 * n)); ivec2 id = ivec2(floor(v)) + 200 + 60 * i; float h = ihash(id); if (h > .30) continue; float ph = h * 90., sw = t * (.9 + h * 2.) + ph; vec2 o = .5 + vec2(.20 * sin(sw), .07 * cos(sw * 2.)), d = fract(v) - o; float L = .105 + .045 * ihash(id + 5); vec4 l = auLeaf(d / L, .9 * cos(sw) + ph, sin(sw * 1.3 + ph), fract(h * 13.)); col = mix(col, l.rgb * (.55 + .55 * s), l.a * (n > 2.5 ? .8 : 1.));
  }
  return bkShade(col, p, .40, .42);
}
`),

  // Flip dots: a wall of small discs, black on one side and yellow on the other, turned over by magnets to draw a sunset, mountains,
  // a bouncing ball and rings on a pond, one scene sweeping in over the last. Every disc is drawn here.
  flipdots: shader(`
const float FD_N = 58., FD_TICK = 5.5, FD_T = 13.;
float fdS(float a, float b, float x) { return smoothstep(a, b, x); }
// Bayer's 4 x 4 order: which discs turn first as a patch of the picture gets brighter
float fdOrder(vec2 c) { ivec2 q = ivec2(mod(c, 4.)); int x = q.x ^ q.y, y = q.y; return (float(((x & 1) << 3) | ((y & 1) << 2) | (x & 2) | ((y & 2) >> 1)) + .5) / 16.; }
float fdRidge(float x, float s) { return .55 * inoise(vec2(x, s)) + .28 * inoise(vec2(x * 2.3, s + 3.)) + .17 * inoise(vec2(x * 5.1, s + 7.)); }
// each scene as light, 0..1, over the board (y up, -1..1 over the height, x to the right from the middle)
float fdScene(vec2 c, float t, float k) {
  vec2 q = c / 29.; k = mod(k, 5.); float v = 0.;
  if (k < .5) {                                                        // the sun going down into a swell
    vec2 s = q - vec2(.62, .50); float r = length(s); v = .10 + .20 * fdS(1.4, .2, r) + .22 * fdS(-.1, .5, q.y) * inoise(vec2(q.x * 1.6 - t * .12, q.y * 9.)); v = max(v, 1.1 * fdS(.345, .325, r)); if (q.y < .30) { float d = .32 - q.y, z = 1. / (d + .10); float w = sin(z * 9. + t * 2.6 + 1.6 * sin(q.x * z * 1.1 + t * .7) + 3. * inoise(vec2(q.x * 4., z * 2. + t * .4))) * .5 + .5; v = w * w * (.30 + 1.1 * exp(-pow(s.x / (.18 + d * .42), 2.))) + .05; }
  } else if (k < 1.5) {                                                // ranges going by under a moon
    vec2 s = q - vec2(.66, .70); v = .95 * step(length(s), .20) * step(.17, length(s - vec2(-.09, .05))) + step(.985, hash(c + 3.)) * .9; for (int i = 0; i < 4; i++) { float n = float(i), x = q.x * (.9 - .12 * n) + t * (.05 + .10 * n * n * .6) + n * 9.; float h = .26 - .36 * n + (.80 - .10 * n) * (fdRidge(x, n * 5. + 1.) - .5) * 1.5; float d = h - q.y; if (d > 0.) v = mix(.92, .10, fdS(.0, .42 - .04 * n, d)) * (.75 + .10 * n) * step(.030, d); }
  } else if (k < 2.5) {                                                // a ball rolling along, light on it
    float R = .52, x = mod(t * .34 + .9, 4.4) - 2.2; vec2 o = vec2(x, -.02 + .55 * abs(sin(t * 1.7)) * 1.); vec2 s = (q - o) / R; float r = length(s); v = q.y < -.48 ? .30 * fdS(-1.2, -.5, q.y) * fdS(.0, .5, length((q - vec2(o.x + .1, -.60)) * vec2(1. / (.5 + (o.y + .02) * .5), 5.))) + .06 : .0; if (r < 1.) { vec3 n = vec3(s, sqrt(1. - r * r)); float a = -t * .74; vec3 m = vec3(cos(a) * n.x - sin(a) * n.y, sin(a) * n.x + cos(a) * n.y, n.z); float beach = step(.5, fract(atan(m.y, m.z) / 6.2832 * 6.)); v = (.12 + .95 * max(dot(n, normalize(vec3(-.45, .65, .6))), 0.)) * mix(.34, 1.05, beach); } else if (r < 1.05) v = 0.;
  } else if (k < 3.5) {                                                // rings on a pond, two drops at a time
    for (int i = 0; i < 4; i++) { float n = float(i), T = t * .42 + n * .25, j = floor(T), u = fract(T); vec2 o = (vec2(hash(vec2(j, n)), hash(vec2(n, j + 4.))) - .5) * vec2(3., 1.5) + vec2(.3, 0.); float r = length((q - o) * vec2(1., 1.7)), w = r - u * 1.7; v += (1. - u) * exp(-w * w * 60.) * 1.5 * (.5 + .5 * cos(w * 30.)) + .6 * exp(-r * r * 90.) * fdS(.18, .0, u); } v += .06 + .05 * sin(q.y * 26. + sin(q.x * 6. + t) + t * .8);
  } else {                                                             // looking down a turning funnel
    vec2 s = q - vec2(.55, .20); float r = length(s) + .02, a = atan(s.y, s.x); v = (.5 + .5 * sin(a * 3. + log(r) * 5.6 - t * 2.4)); v = v * v * fdS(.03, .55, r) * 1.05 * fdS(2.6, .8, r);
  }
  return step(fdOrder(c), v);
}
// the disc's face at a tick, with the change of scene running across from the right
float fdFace(vec2 c, float n) { float t = n / FD_TICK, k = floor(t / FD_T), a = t - k * FD_T, d = (52. - c.x) * .018 + .22 * hash(c + 4.) + .10 * sin(c.y * .24); float sc = a < d ? k - 1. : k; return fdScene(c, t, sc); }

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, narrow = fdS(.5, 1.3, aspect); vec2 q = p + pointerP() * .010; q.y -= min(u_scroll, 3.) * .008; q.x += (1. - narrow) * .16;
  float n = mix(46., FD_N, narrow); vec2 g = q * n, c = floor(g) + 0., f = fract(g) - .5; float e = PX * n; vec2 id = c;
  // each disc answers a hair after its neighbour, turns over fast, and settles
  float lag = .35 * hash(c + 9.), tk = t * FD_TICK + 731. - lag, k = floor(tk), a = (tk - k) / FD_TICK; float now = fdFace(id, k), was = fdFace(id, k - 1.), u = clamp(a / .150, 0., 1.), turn = now == was ? 0. : (1. - u) * (1. - u) * (1. + u * .0); float ang = 3.14159 * turn; ang += now == was ? 0. : .22 * sin(min(a / .150 - 1., 3.) * 9.) * exp(-max(a / .150 - 1., 0.) * 5.) * step(1., a / .150);
  float face = cos(ang) >= 0. ? now : was, sq = max(abs(cos(ang)), .05), lean = sin(ang) * (now > .5 ? 1. : -1.);
  // the light over the board: warm from the upper right, falling off to the left
  vec2 lp = q - vec2(.52 * narrow, .34); float lamp = .34 + 1.45 * exp(-dot(lp * vec2(.80, 1.1), lp * vec2(.80, 1.1)) * 1.35); vec2 L = normalize(vec2(.5, .8));
  // panel, socket, shadow
  vec2 cell = abs(f); float gap = fdS(.5, .5 - .045 - e, max(cell.x, cell.y)); vec3 col = vec3(.052, .053, .058) * (.70 + .50 * gap) + vec3(.012) * fdS(.45, .47, f.y) ; float r = length(f); col *= 1. - .55 * fdS(.47 + e, .43, r); float gr = noise(q * 210.); col *= .88 + .24 * gr;
  vec2 ax = vec2(.7071, .7071), d = vec2(dot(f, ax), dot(f, vec2(-ax.y, ax.x))), sh = d - vec2(.0, .035) * (1. + abs(lean) * 2.); col *= 1. - .6 * fdS(.43, .36, length(vec2(sh.x, sh.y / max(sq, .3))));
  vec2 dd = vec2(d.x, d.y / sq); float rr = length(dd), R = .425, in_ = fdS(R + e / sq, R - e, rr); vec3 yel = vec3(1.0, .84, .13), blk = vec3(.085, .087, .096); vec3 s = face > .5 ? yel : blk; float tint = hash(c + 1.); s *= face > .5 ? (.90 + .16 * tint) : (.85 + .3 * tint);
  float tilt = .92 + .30 * lean + .10 * dot(f, L) * 2.; s *= tilt; s += vec3(1., .95, .8) * fdS(R - .055 - e, R - .012, rr) * fdS(R, R - .02, rr) * max(dot(normalize(f + 1e-4), L), 0.) * (face > .5 ? .20 : .12); s += vec3(1., .96, .85) * pow(max(1. - abs(abs(lean) - .55) * 2., 0.), 3.) * (face > .5 ? .35 : .20); s *= 1. - .5 * fdS(.075, .045, length(f - vec2(.30, -.30))) * step(sq, .98) * 0.;
  col = mix(col, s, in_); // the magnet's notch
  col = mix(col, vec3(.016), fdS(.085 + e, .085 - e, length(f - vec2(.33, -.33)))); col *= lamp * vec3(1.05, 1., .92);
  // yellow thrown on the panel round lit discs
  col += vec3(.10, .085, .008) * (1. - in_) * face * lamp * .5;
  float dim = 1. - .52 * fdS(.12, -.22, p.x / aspect) * fdS(-.16, .12, p.y) * narrow; dim *= 1. - .46 * fdS(-.10, .22, p.y) * (1. - narrow); return (1. - exp(-col * 1.15 * dim));
}
`),

  // Pixel valley: a farm under a waterfall, drawn 480 pixels wide on a palette of 44 colours. Land, mountains and clouds were modelled in
  // Blender and rendered without smoothing; the water's colours cycle, the mill turns and the clouds go by a pixel at a time here.
  pixel: shader(`
const float BK_H = 270.;
${BAKED_SCENE}

vec4 pxAt(ivec2 q, int x0, int w) { return q.y < 0 || q.y > 269 ? vec4(0.) : texelFetch(u_sprite, ivec2(x0 + (((q.x % w) + w) % w), q.y), 0); }
float pxBayer(ivec2 q) { int x = q.x & 3, y = q.y & 3, v = x ^ y; return (float(((v & 1) << 3) | ((y & 1) << 2) | ((v & 2)) | ((y & 2) >> 1)) + .5) / 16.; }
vec3 pxSky(float v, ivec2 q) { float k = floor(clamp(v, 0., .999) * 8. + pxBayer(q) - .5); return k < 1. ? vec3(.105, .080, .235) : k < 2. ? vec3(.150, .100, .305) : k < 3. ? vec3(.225, .130, .375) : k < 4. ? vec3(.335, .170, .430) : k < 5. ? vec3(.470, .220, .455) : k < 6. ? vec3(.625, .290, .455) : k < 7. ? vec3(.780, .390, .440) : vec3(.900, .530, .440); }
vec3 pxWater(float k) { return k < 1. ? vec3(.140, .150, .345) : k < 2. ? vec3(.200, .225, .455) : k < 3. ? vec3(.300, .310, .560) : k < 4. ? vec3(.470, .400, .640) : k < 5. ? vec3(.690, .530, .700) : vec3(.930, .770, .800); }

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.04, .60, -.012); f = clamp(f, .0005, .9995); ivec2 q = ivec2(floor(f.x * 480.), floor((1. - f.y) * 270.)); vec2 c = vec2(q) + .5, l = pointerP(); float bay = pxBayer(q);
  // sky, a few stars, two decks of cloud: the far one slower and dimmer
  vec3 col = pxSky(c.y / 118., q); float h = hash(c); if (h > .9965 && c.y < 62.) col += vec3(.55, .50, .62) * step(.35, sin(t * (.7 + 2. * hash(c + 3.)) + h * 9000.)) * step(c.y / 62., hash(c + 7.));
  ivec2 o1 = ivec2(int(floor(t * 1.1 + 560. - l.x * 3.)), 138), o2 = ivec2(int(floor(t * 3.0 + 60. - l.x * 7.)), 58); vec4 s = pxAt(q + o1 * ivec2(1, 1), 960, 960); if (s.a > .5) col = mix(s.rgb, pxSky(c.y / 118., q), .5); s = pxAt(q + ivec2(o2.x, o2.y + 60), 960, 960); if (s.a > .5) col = s.rgb;
  // a skein of birds crossing now and then
  float bt = mod(t, 47.), fr = step(.5, fract(t * 2.2)); for (int i = 0; i < 5; i++) { float n = float(i); vec2 b = floor(vec2(520. - bt * 15. + abs(n - 2.) * 11., 34. + n * 6. + 5. * sin(t * .5 + n * .4))); vec2 d = abs(c - b - vec2(.5)); float up = mix(d.x * .5, 2. - d.x * .5, step(.5, fract(t * 2.2 + n * .23))); if (d.x < 4. && abs(c.y - b.y - .5 + up) < .6) col = vec3(.13, .09, .24); }
  s = pxAt(q + ivec2(int(floor(-l.x * 1.5 + .5)), 0), 480, 480); if (q.x + 2 < 480 && s.a > .5) col = s.rgb;
  // the land; cloud shadows slide over it
  vec4 a = pxAt(q, 0, 480); bool lit = a.r > .93 && a.b < .5 && a.g > .7;
  if (a.a > .5) {
    if (a.b > .99 && a.r < .01) {
      if (a.g > .5) {                                                  // the fall: long threads, broken as they go
        float x = floor(c.x / 1.), v = noise(vec2(x * .42, (c.y - t * 44.) * .055)) * .62 + noise(vec2(x * .95 + 5., (c.y - t * 60.) * .10)) * .38, foot = bkS(128., 147., c.y); col = pxWater(clamp(floor(-.2 + v * 5.6 + foot * 1.8 + bay * .7 - .9 * bkS(.30, .50, abs(c.x - 283.) / 34.)), 0., 5.)); }
      else if (c.y < 96.) col = pxWater(3. + floor(2.4 * noise(vec2(c.x * .3 + t * 3., c.y * 1.6))));
      else {                                                           // the river: bands pulled out along the flow, widening toward the eye
        float d = 1. / max(c.y - 118., 4.), y = d * 3400. , x = (c.x - 290.) * d * 26.; float v = noise(vec2(x * .55 + .6 * sin(y * .06), y * .115 + t * 1.5)) * .65 + noise(vec2(x * 1.5 + 3., y * .27 + t * 2.4)) * .35; float glow = bkS(210., 140., c.y); col = pxWater(clamp(floor(.1 + v * 4.6 + glow * 1.3 + bay * .7), 0., 5.)); float foam = noise(vec2(c.x * .25, c.y * .3 - t * 3.)); if (c.y < 156. && foam * bkS(158., 144., c.y) > .33 + bay * .2) col = pxWater(5.); }
    } else {
      col = a.rgb; float sh = inoise(vec2((c.x + t * 5.) * .010, c.y * .022 + 3.)); if (!lit && sh > .52 + bay * .035) col *= vec3(.74, .72, .84); if (lit) col *= .92 + .12 * step(.5, inoise(vec2(t * 1.3, floor(c.x / 14.)))); }
  }
  // spray at the foot of the fall
  vec2 m = c - vec2(283.3, 166.8); float mist = noise(vec2(m.x * .13 + t * .5, m.y * .15 + t * 1.6)) * exp(-(m.x * m.x) / 620. - pow((m.y + 5.) / 11., 2.)); if (mist > .24 + bay * .34) col = mix(col, vec3(.93, .78, .82), .72);
  // smoke from the farmhouse, puff by puff
  vec2 ch = vec2(160.0, 144.4); for (int i = 0; i < 7; i++) { float n = float(i), u = fract(t * .075 + n / 7.), r = 1.5 + 6.5 * u; vec2 b = ch + vec2(26. * u * u + 3. * sin(u * 9. + t * .3 + n), -46. * u); if (length(floor(c - b) + .5) < r && u < .25 + .75 * (1. - bay)) col = length(c - b - vec2(-r * .3, -r * .3)) < r * .75 ? vec3(.80, .64, .74) : vec3(.56, .42, .62); }
  // the mill's sails step round
  vec2 g = c - vec2(203.0, 145.8); float R = 33.5; if (dot(g, g) < (R + 2.) * (R + 2.)) {
    float an = floor(t * 7.) * 6.28318 / 56.; vec2 e = rot(an) * g; float quad = floor(atan(e.y, e.x) / 1.5708 + .5); e = rot(quad * 1.5708) * e; float al = e.x, of = e.y;
    if (al > 0. && al < R && abs(of) < .75) col = vec3(.30, .17, .30); if (al > R * .24 && al < R && of > .75 && of < 5.8) { bool rib = mod(al, 5.) < 1. || of > 4.9; col = rib ? vec3(.42, .25, .36) : vec3(.93, .76, .66); } if (dot(g, g) < 6.) col = vec3(.22, .12, .24); }
  return bkShade(col, p, .30, .40);
}
`),

  // Knitted winter: a jumper's front with mountains, pines and a cabin worked into it. The chart is one pixel a stitch; every stitch is
  // two strands of wool drawn here, and the snow, the stars and the smoke are stitches changing yarn.
  knit: shader(`
const float BK_H = 160.;
${BAKED_SCENE}
const float KN_W = 200., KN_S = .80;

vec3 knYarn(float i) { return texelFetch(u_sprite, ivec2(int(i) * 8 + 4, 156), 0).rgb; }
float knChart(vec2 c) { c.y += 27.; if (c.y > 149.) c.y = 112. + mod(c.y - 112., 24.); return floor(texelFetch(u_sprite, ivec2(int(clamp(c.x, 0., 199.)), int(clamp(c.y, 0., 149.))), 0).r * 255. / 20. - .2); }
// The yarn at a stitch now: 0 night 1 dusk 2 sky 3 snow 4 shade 5 pine 6 pine 7 red 8 gold 9 wood 10 dark
float knNow(vec2 c, float t) {
  float k = knChart(c); if (k > 2.5) { if (k == 4. || k == 3. || k > 7.5) return k; }
  if (k < 2.5) {
    if (hash(c + 41.) > .986 && c.y < 60.) { if (sin(t * (.5 + hash(c)) + hash(c + 2.) * 40.) > .1) return 3.; }
    float w = c.y - 36. - 6. * sin(c.x * .045 + t * .11) - 3. * sin(c.x * .11 - t * .17), len = 6. + 5. * inoise(vec2(c.x * .13 + t * .08, 3.)); if (w > -len && w < 1.5 && mod(c.x + floor(c.y * .5), 2.) < 1. + step(-3., w)) k = w > -2. ? 6. : w > -len * .55 ? 5. : 2.;
    // smoke off the cabin
    vec2 s = c - vec2(157., 53.); float a = -s.y; if (a > 0. && a < 24.) { float x = s.x - a * .42 - 1.6 * sin(a * .42 - t * 1.4); if (abs(x) < 1. + a * .10 && hash(vec2(floor(a * .5 - t * 1.8), floor(x))) > .30 + a * .022) return a < 12. ? 4. : 2.; }
  }
  // snow comes down a stitch at a time, wandering a stitch to the side
  for (int i = 0; i < 2; i++) { float n = float(i), v = floor(t * (3.2 + 1.7 * n)), y = c.y - v; vec2 g = vec2(9. + 4. * n, 11. + 4. * n), id = floor(vec2(c.x, y) / g); vec2 o = floor(vec2(1. + (g.x - 3.) * hash(id + n * 9. + 1.), g.y * hash(id + n * 9. + 5.))); o.x += step(.5, fract(v * .13 + hash(id + 3.))); if (hash(id + n * 9.) > .35 && mod(c.x, g.x) == o.x && floor(mod(y, g.y)) == o.y && c.y < 88.) return 3.; }
  return k;
}
// One strand of wool: q along and across in half widths. Height, and the light across its twist.
vec2 knStrand(vec2 q, float len, float wide, float seed) { float e = abs(q.y) / wide, x = q.x / len; if (e > 1.) return vec2(-1., 0.); float h = sqrt(1. - e * e) * (1. - .35 * x * x); float tw = sin((q.x * 26. + q.y * 17.) + seed * 6.) * .5 + .5; return vec2(h, tw); }

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, narrow = bkS(.6, 1.6, aspect), wide = max(1., aspect / 1.7778); vec2 l = pointerP(), f = p / wide; f.y -= min(u_scroll, 3.) * .010; f.x += .18 * (1. - narrow) * 1.7778;
  // the cloth hangs and breathes: long soft folds
  float fold = sin(f.x * 3.1 + f.y * 1.3 + t * .22) * .5 + sin(f.x * 5.3 - f.y * 2.2 - t * .16 + 2.) * .3 + (inoise(f * 2.3 + vec2(t * .03, 0.)) - .5) * .9, e = .01; vec2 g = f + vec2(e, 0.); float fx = sin(g.x * 3.1 + g.y * 1.3 + t * .22) * .5 + sin(g.x * 5.3 - g.y * 2.2 - t * .16 + 2.) * .3 + (inoise(g * 2.3 + vec2(t * .03, 0.)) - .5) * .9; float slope = (fx - fold) / e; f += vec2(slope * .0022, fold * .004);
  vec2 s = vec2((f.x / 1.7778 + .5) * KN_W, (.5 - f.y) * KN_W * .5625 / KN_S), c = floor(s), u = fract(s) - .5; u.y = -u.y;
  float best = -1.; vec3 col = vec3(0.), nn = vec3(0., 0., 1.); float px = PX * 112.5 / wide;
  // the strands that can reach this point: this stitch's and the ones above and below
  for (int i = -1; i < 2; i++) {
    vec2 id = c + vec2(0., float(i)); vec2 q = u + vec2(0., float(i)); q.y *= KN_S; float side = q.x < 0. ? -1. : 1.; q.x *= side; vec2 a = q - vec2(.235, .06), d = normalize(vec2(.40, .92)); vec2 r = vec2(dot(a, d), dot(a, vec2(d.y, -d.x))); r.y += .10 * (r.x + .1) * (r.x + .1); if (abs(r.x) > .66) continue; vec2 h = knStrand(r, .80, .245, hash(id) + side); if (h.x < 0.) continue; float z = h.x * .8 - float(i) * .42 - r.x * .55;
    if (z > best) { best = z; vec3 y = knYarn(knNow(id, t)); float fiber = noise(vec2(r.x * 24. + r.y * 30., r.y * 60. + hash(id) * 90.)); vec2 nr = vec2(d.y, -d.x) * r.y / .245 ; nn = normalize(vec3(nr.x * side, nr.y * 1., .55)); col = pow(y, vec3(1.5)) * (.72 + .36 * h.y * bkS(1.2, .3, px * 8.)) * (.82 + .32 * fiber) * (.38 + .62 * h.x) * (.93 + .14 * hash(id + 7.)); }
  }
  if (best < -.9) col = knYarn(0.) * .05;
  vec3 L = normalize(vec3(.45, .62, .62)); float dif = max(dot(nn, L), 0.), soft = .40 + .82 * dif; col *= soft * (1. + clamp(slope * .16, -.45, .45)) * vec3(1.06, 1., .93); col += .010 * vec3(1., .9, .8) * pow(1. - abs(nn.z), 2.);
  // lamplight from the right; windows warm
  float k = knChart(c); vec2 w = (s - vec2(144., 78.)) * vec2(1., KN_S); col *= .80 + .50 * exp(-dot((p - vec2(.45, .2)), (p - vec2(.45, .2))) * 1.6); if (k == 8. && c.y < 92.) col *= 1.75 + .15 * sin(t * 2.3); col += vec3(1., .55, .18) * exp(-dot(w, w) * .0055) * .035;
  col *= 1. - .40 * bkS(.12, -.22, p.x / aspect) * bkS(-.16, .12, p.y) * narrow; col *= 1. - .42 * bkS(-.10, .22, p.y) * (1. - narrow); return 1. - exp(-col * 2.0);
}
`),

  // Dominoes: a long run winding into a spiral. Every tile is a real block here, leaning on the next the way a falling run does; the run goes over from the
  // outside in, then stands itself up again from the middle out. The bare table was rendered in Blender.
  dominoes: shader(`
const float BK_H = 1458.;
uniform sampler2D u_sprite;
float bkS(float a, float b, float x) { return smoothstep(a, b, x); }
const int DM_N = 158; const ivec4 DM_R = ivec4(1154, 1298, 8, 12); const ivec2 DM_K = ivec2(5, 5); const vec3 DM_E = vec3(-3.50000, -17.50000, 14.50000), DM_F = vec3(0.18632, 0.79680, -0.57480), DM_X = vec3(1.13079, -0.26441, 0.00000), DM_U = vec3(0.08549, 0.36561, 0.53453), DM_L = vec3(-0.69575, 0.35412, 0.62492), DM_G = vec3(-13.00, -14.50, 27.00); const vec3 DM_S = vec3(.22, 1.16, 2.05);   // thick, wide, tall
const float DM_FALL = .070, DM_RISE = .046;

ivec3 dmGet(ivec2 p) { return ivec3(texelFetch(u_sprite, p, 0).rgb * 255. + .5); }
// how far over tile i is: the run passes it, and it settles on the next
float dmLean(int i, float t) {
  float n = float(DM_N), T = n * (DM_FALL + DM_RISE) + 5.4, m = mod(t, T), u = min((m - .9) / DM_FALL - float(i), (n * DM_FALL + 2.7 - m) / DM_RISE + n - float(i) + 6.);
  if (u <= 0.) return 0.; ivec3 q = dmGet(ivec2(int(min(u / 16., 1.) * 1023.), 1153)); return float(q.x * 256 + q.y) / 65535. * 1.5;
}
// tile i as a frame: where its hinge is, and how the world turns into it
void dmTile(int i, float t, out vec3 at, out mat3 to) {
  ivec3 a = dmGet(ivec2(2 * i, 1152)), b = dmGet(ivec2(2 * i + 1, 1152)); at = vec3(vec2(a.x * 256 + a.y, a.z * 256 + b.x) / 65535. * 32. - 16., 0.); float r = float(b.y * 256 + b.z) / 65535. * 6.2831853 - 3.1415927, l = dmLean(i, t), c = cos(r), s = sin(r), k = cos(l), h = sin(l);
  to = mat3(vec3(c * k, -s, c * h), vec3(s * k, c, s * h), vec3(-h, 0., k));                  // columns: world x, y, z seen from the tile
}
// a ray through a block: in and out, x > y when it misses
vec2 dmBlock(vec3 o, vec3 d, float grow) { vec3 m = 1. / d, c = vec3(-DM_S.x * .5, 0., DM_S.z * .5), a = -(o - c) * m, k = abs(m) * (DM_S * .5 + grow); vec3 n = a - k, f = a + k; return vec2(max(max(n.x, n.y), n.z), min(min(f.x, f.y), f.z)); }
// how much of the lamp a place sees
float dmShade(vec3 p, int self, float t) {
  vec2 g = (p.xy - DM_L.xy * p.z / DM_L.z - DM_G.xy) / DM_G.z; if (g.x < 0. || g.y < 0. || g.x > .999 || g.y > .999) return 1.; ivec2 c = ivec2(g * 160.); float lit = 1.;
  for (int j = 0; j < DM_K.y; j++) { ivec3 q = dmGet(ivec2(j % DM_R.w * 160 + c.x, DM_R.y + j / DM_R.w * 160 + c.y)); if (q.x == 0) break;
    for (int h = 0; h < 3; h++) { int i = q[h] - 1; if (i < 0) break; if (i == self) continue; vec3 at; mat3 to; dmTile(i, t, at, to); vec2 s = dmBlock(to * (p - at), to * DM_L, .0); if (s.y > .02 && s.y > s.x) lit *= 1. - clamp((s.y - max(s.x, 0.)) / (.10 + .10 * max(s.x, 0.)), 0., 1.); } }
  return lit;
}
vec3 dmTone(int i) {
  float u = mod(float(i) / float(DM_N) * 12., 8.), f = fract(u); f = f * f * (3. - 2. * f); int a = int(u); vec3 c[2];
  for (int k = 0; k < 2; k++) { int q = (a + k) % 8; c[k] = q == 0 ? vec3(.93, .20, .15) : q == 1 ? vec3(.98, .47, .10) : q == 2 ? vec3(.98, .76, .13) : q == 3 ? vec3(.36, .74, .34) : q == 4 ? vec3(.10, .66, .70) : q == 5 ? vec3(.17, .42, .88) : q == 6 ? vec3(.55, .28, .82) : vec3(.92, .20, .58); }
  return mix(c[0], c[1], f);
}
// the ivory on a face: a line across, one to six pips on each half
float dmPips(vec2 q, int i, float e) {
  float w = bkS(.018 + e, .018 - e, abs(q.y - DM_S.z * .5)) * bkS(.47 + e, .47 - e, abs(q.x)); int h = q.y > DM_S.z * .5 ? 1 : 0, v = (i * 7 + h * 3 + i / 9) % 6 + 1; vec2 p = vec2(q.x, q.y - DM_S.z * (.25 + .5 * float(h))); vec2 a = abs(p); float d = 9.;
  if (v % 2 == 1) d = length(p); if (v > 3) d = min(d, length(a - vec2(.30, .27))); else if (v > 1) { vec2 r = p.x * p.y < 0. ? a : vec2(9.); d = min(d, length(r - vec2(.30, .27))); } if (v == 6) d = min(d, length(vec2(a.x - .30, p.y))); return max(w, bkS(.098 + e, .098 - e, d));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, wide = max(1., aspect / 1.7778); vec2 f = vec2(p.x / (1.7778 * wide), p.y / wide) / 1.24 + .5; f.x += .10 * (1. - bkS(.6, 1.6, aspect)); f.y += .012 + min(u_scroll, 3.) * .010; f = clamp(f, .001, .999);
  vec2 lean = pointerP(); vec3 eye = DM_E + vec3(lean.x * .55, 0., lean.y * .35), d = DM_F + DM_X * (f.x - .5) + DM_U * (f.y - .5); vec3 aim = DM_E + d * (-DM_E.z / d.z) * 1.; if (d.z < -.02) d = (aim - eye) / length(aim - eye) * length(d);   // the head moves, the table stays
  d = normalize(d); float now = t + 3.6, px = PX / (1.24 * wide) * 1.7778 * .66; vec3 back = texture(u_sprite, vec2(f.x, (1. - f.y) * 1151. / BK_H)).rgb, w = eye + d * (-eye.z / d.z); float tb = -eye.z / d.z;
  // the nearest block, and the one behind it to show through its edge
  float n1 = 1e4, n2 = 1e4, c1 = 0., c2 = 0.; int i1 = -1, i2 = -1; ivec2 c = ivec2(f.x * 256., (1. - f.y) * 144.);
  for (int j = 0; j < DM_K.x; j++) { ivec3 q = dmGet(ivec2(j % DM_R.z * 256 + c.x, DM_R.x + j / DM_R.z * 144 + c.y)); if (q.x == 0) break;
    for (int h = 0; h < 3; h++) { int i = q[h] - 1; if (i < 0) break; vec3 at; mat3 to; dmTile(i, now, at, to); vec2 s = dmBlock(to * (eye - at), to * d, 0.); float k = clamp((s.y - s.x) / (px * s.x * 3.6), 0., 1.); if (s.y <= s.x || s.x < 0.) continue;
      if (s.x < n1) { n2 = n1; i2 = i1; c2 = c1; n1 = s.x; i1 = i; c1 = k; } else if (s.x < n2) { n2 = s.x; i2 = i; c2 = k; } } }
  vec2 lp = w.xy - vec2(4.2 + 1.6 * sin(t * .17), 4.6 + 1.2 * cos(t * .21)); float pool = .62 + .55 * exp(-dot(lp, lp) * .010);
  vec3 col = back * (.42 + .68 * dmShade(w, -1, now)) * pool * 1.15;
  for (int k = 0; k < 2; k++) {                                     // behind first, then the front one over it
    int i = k == 0 ? i2 : i1; float n = k == 0 ? n2 : n1, cov = k == 0 ? c2 : c1; if (i < 0 || (k == 0 && c1 > .999)) continue;
    vec3 at; mat3 to; dmTile(i, now, at, to); vec3 P = eye + d * n, q = to * (P - at), h = (q - vec3(-DM_S.x * .5, 0., DM_S.z * .5)) / (DM_S * .5), a = abs(h), r = (1. - a) * DM_S * .5, N = vec3(0.); float e = px * n, bv = .055;
    if (a.x > a.y && a.x > a.z) N = vec3(sign(h.x), 0., 0.); else if (a.y > a.z) N = vec3(0., sign(h.y), 0.); else N = vec3(0., 0., sign(h.z));
    vec3 soft = sign(h) * max(1. - r / bv, 0.); vec3 M = normalize(N + soft * .55); vec3 g = transpose(to) * M;                       // rounded edges catch the light
    float face = N.x == 0. ? 0. : dmPips(vec2(q.y, q.z), i, e); vec3 base = mix(dmTone(i), vec3(.97, .94, .86), face), V = -d, H = normalize(DM_L + V), L2 = normalize(vec3(.62, -.58, .62)), H2 = normalize(L2 + V);
    float lit = dmShade(P + transpose(to) * N * .012, i, now), deep = mix(.62, 1., bkS(0., 1.4, P.z)) * mix(.72, 1., abs(N.x) < .5 ? 1. : bkS(.0, 1.2, q.z)); vec3 up = mix(vec3(.25, .20, .34), vec3(.42, .41, .58), g.z * .5 + .5);
    vec3 s = base * (up * deep + vec3(1.05, .86, .66) * max(dot(g, DM_L), 0.) * lit + vec3(.20, .24, .44) * max(dot(g, L2), 0.) * deep); s += vec3(1., .90, .74) * pow(max(dot(g, H), 0.), 70.) * .55 * lit + vec3(.55, .62, 1.) * pow(max(dot(g, H2), 0.), 40.) * .16;
    vec2 lq = P.xy - vec2(4.2 + 1.6 * sin(t * .17), 4.6 + 1.2 * cos(t * .21)); s *= .70 + .46 * exp(-dot(lq, lq) * .010); s = s / (1. + .20 * dot(s, vec3(.33))); col = mix(col, s, cov);
  }
  float narrow = bkS(.5, 1.3, aspect); col *= 1. - .34 * bkS(.12, -.22, p.x / aspect) * bkS(-.16, .12, p.y) * narrow; return col * (1. - .38 * bkS(-.10, .22, p.y) * (1. - narrow));
}
`),

  // Block waves: a field of painted wooden blocks standing side by side, pushed up and let down from below in slow swells. Every block is
  // walked to and lit here; a swell starts in the middle, runs to the edge and the next one follows it.
  blocks: shader(`
float bwS(float a, float b, float x) { return smoothstep(a, b, x); }
// how high block c stands at time t
float bwH(vec2 c, float t) {
  vec2 q = c - vec2(3., 4.); float r = length(q * vec2(1., 1.)), a = atan(q.y, q.x); float beat = t * .16, h = 0.;
  // rings that swell, travel out and sink
  float w = r * .34 - t * 1.05 + .55 * sin(a * 3. + t * .12) * bwS(1., 7., r); float env = .55 + .45 * sin(t * .21 + r * .05); h += pow(.5 + .5 * sin(w), 1.7) * 3.1 * env * bwS(34., 6., r);
  float d = dot(c, normalize(vec2(1., .62))); h += pow(.5 + .5 * sin(d * .27 + t * .62 + 1.3 * sin(dot(c, vec2(-.07, .11)) + t * .17)), 2.) * 2.3 * (1. - .5 * env); h += .22 * ihash(ivec2(c) + 90);
  return floor(h * 8. + .5) / 8. * .35 + h * .65;
}
vec3 bwPaint(vec2 c, float h, float t) {
  float k = clamp(h / 4.6 + .10 * (ihash(ivec2(c) + 7) - .5), 0., 1.); vec3 a = vec3(.012, .070, .105), b = vec3(.030, .250, .270), d = vec3(.560, .480, .330), e = vec3(.690, .185, .070); vec3 col = mix(a, b, bwS(0., .30, k)); col = mix(col, d, bwS(.34, .58, k)); return mix(col, e, bwS(.56, .80, k));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, narrow = bwS(.6, 1.6, aspect), wide = max(1., aspect / 1.7778); vec2 l = pointerP(); float t0 = t + 8.;
  // an eye without perspective, high on one side
  float az = .66 + l.x * .03, el = .66 + l.y * .02; vec3 fw = normalize(vec3(cos(az) * cos(el), sin(az) * cos(el), -sin(el))), rt = vec3(-sin(az) * -1., cos(az) * -1., 0.), up = cross(rt, fw); vec2 s = p / wide; s.x -= .30 * narrow; s.y -= min(u_scroll, 3.) * .02 + .10; vec3 ro = (rt * s.x + up * s.y) * 23. - fw * 30. + vec3(3., 4., 2.), rd = fw;
  // drop to the top of the tallest block, then walk block by block
  float k0 = (ro.z - 5.6) / -rd.z; vec3 o = ro + rd * k0; vec2 c = floor(o.xy), st = sign(rd.xy), inv = 1. / abs(rd.xy), side = (st * (c - o.xy) + .5 + .5 * st) * inv; float far = 0., hit = -1.; vec3 n = vec3(0., 0., 1.), pos = o; float h = 0.;
  for (int i = 0; i < 64; i++) {
    h = bwH(c, t0); float zin = o.z + rd.z * far; float nx = min(side.x, side.y), zout = o.z + rd.z * nx;
    if (zin <= h) { hit = far; break; }                                   // came in through the side
    if (zout <= h) { hit = (h - o.z) / rd.z; n = vec3(0., 0., 1.); break; } // landed on top
    if (side.x < side.y) { far = side.x; side.x += inv.x; c.x += st.x; n = vec3(-st.x, 0., 0.); } else { far = side.y; side.y += inv.y; c.y += st.y; n = vec3(0., -st.y, 0.); }
  }
  if (hit < 0.) return vec3(.01, .02, .03); pos = o + rd * hit; vec2 u = fract(pos.xy) - .5; vec3 pt = bwPaint(c, h, t0);
  bool top = n.z > .5; vec2 q = top ? u : vec2(n.x != 0. ? u.y : u.x, pos.z); float px = PX * 23. / wide;
  // end grain on top, long grain down the sides, both under paint worn at the edges
  float seed = ihash(ivec2(c) + 31) * 40.; float g = top ? inoise(vec2(length(u + vec2(.8, .3) + seed * .01) * 22. + seed, 3.)) : inoise(vec2(q.x * 17. + seed, q.y * 1.3)); pt *= .86 + .24 * g; vec3 bare = mix(vec3(.36, .22, .115), vec3(.52, .34, .18), g);
  float e = top ? .5 - max(abs(u.x), abs(u.y)) : min(.5 - abs(q.x), h - pos.z); float worn = bwS(.060, .012, e + .050 * (inoise(pos.xy * 7. + pos.z * 5. + seed) - .35)); pt = mix(pt, bare * .85, worn * .75);
  // light from the left, low and warm; the sky from above, cool
  vec3 L = normalize(vec3(-.62, .34, .62)); vec3 nn = n; float bev = bwS(.075, .0, e); if (top) nn = normalize(n + bev * .8 * (abs(u.x) > abs(u.y) ? vec3(sign(u.x), 0., 0.) : vec3(0., sign(u.y), 0.))); else nn = normalize(n + bwS(.075, .0, h - pos.z) * vec3(0., 0., .9));
  float dif = max(dot(nn, L), 0.), sh = 1.; { vec3 sp = pos + n * .003; vec2 sc = c; vec2 ss = sign(L.xy), si = 1. / abs(L.xy), sd = (ss * (sc - sp.xy) + .5 + .5 * ss) * si; for (int i = 0; i < 12; i++) { float a; if (sd.x < sd.y) { a = sd.x; sd.x += si.x; sc.x += ss.x; } else { a = sd.y; sd.y += si.y; sc.y += ss.y; } float z = sp.z + L.z * a; if (z > 5.6) break; float hh = bwH(sc, t0); if (hh > z) { sh = 1. - bwS(.0, .10, hh - z); if (sh < .02) break; } } }
  // corners: darker where neighbours stand higher (tops) and toward the foot (sides)
  float ao = 1.; if (top) { float a = bwH(c + vec2(1., 0.), t0), b = bwH(c - vec2(1., 0.), t0), d = bwH(c + vec2(0., 1.), t0), f = bwH(c - vec2(0., 1.), t0); ao *= 1. - .50 * clamp(a - h, 0., 1.) * exp(-(.5 - u.x) * 3.2); ao *= 1. - .50 * clamp(b - h, 0., 1.) * exp(-(.5 + u.x) * 3.2); ao *= 1. - .50 * clamp(d - h, 0., 1.) * exp(-(.5 - u.y) * 3.2); ao *= 1. - .50 * clamp(f - h, 0., 1.) * exp(-(.5 + u.y) * 3.2); } else { vec2 o2 = c + n.xy; float a = bwH(o2, t0); ao = mix(.34, 1., bwS(0., 1.5, pos.z - a)); }
  vec3 col = pt * (vec3(1.18, .92, .66) * dif * sh * 2.0 + vec3(.26, .36, .50) * (.42 + .58 * nn.z) * ao * .85 + vec3(.40, .20, .10) * max(-nn.x * .2 + .1, 0.) * ao);
  float gap = bwS(.012 + px * .6, .004, top ? e : .5 - abs(q.x)); col *= 1. - .65 * gap; col = 1. - exp(-col * 1.75);
  // the middle of the field in the light, the rim falling off
  float r = length((p / wide - vec2(.30 * narrow, .12)) * vec2(.8, 1.)); col *= mix(1.05, .42, bwS(.25, 1.15, r)); col *= 1. - .42 * bwS(.12, -.22, p.x / aspect) * bwS(-.16, .12, p.y) * narrow; return col * (1. - .40 * bwS(-.10, .22, p.y) * (1. - narrow));
}
`),

  // Endless stairs: nine balls hopping up a flight that comes back to where it began. The building was modelled and rendered in Blender
  // without perspective, which is what lets the flight close; the balls are placed here by the step they are on.
  stairs: shader(`
const float BK_H = 1152.;
${BAKED_SCENE}
const vec2 ES_O = vec2(0.35402, 0.76222), ES_X = vec2(0.0228100, -0.0234100), ES_Y = vec2(0.0228100, 0.0234100), ES_Z = vec2(0.0000000, 0.0468300); const float ES_A = 12., ES_B = 6., ES_C = 5., ES_E = 13., ES_H = 0.194444;

// step i of the flight in the picture; the step after the last one is the first
vec2 esStep(float i) {
  i = mod(i, ES_A + ES_B + ES_C + ES_E); vec2 q = i < ES_A ? vec2(i, 0.) : i < ES_A + ES_B ? vec2(ES_A, i - ES_A) : i < ES_A + ES_B + ES_C ? vec2(ES_A - (i - ES_A - ES_B), ES_B) : vec2(ES_A - ES_C, ES_B - (i - ES_A - ES_B - ES_C)); return ES_O + ES_X * q.x + ES_Y * q.y + ES_Z * i * ES_H;
}
// long flat clouds in layers
float esCloud(vec2 q, float y, float s, float seed, float t) { float x = q.x * s + seed + t; float c = .5 * inoise(vec2(x, seed)) + .3 * inoise(vec2(x * 2.3, seed + 3.)) + .2 * inoise(vec2(x * 5.1, seed + 7.)); return bkS(.0, .0022, y + (c - .42) * .16 - q.y) * bkS(.40, .52, c + .06); }

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.04, .62, .0); vec2 g = f * vec2(1.7778, 1.), l = pointerP() * .006;
  // evening: a graded sky, a large low sun, sheets of cloud going by at different speeds
  vec3 col = mix(vec3(.70, .37, .36), vec3(.80, .50, .42), bkS(-.02, .30, g.y)); col = mix(col, vec3(.60, .32, .42), bkS(.26, .60, g.y)); col = mix(col, vec3(.29, .17, .34), bkS(.50, 1.02, g.y));
  vec2 su = g - vec2(.42, .60) - l; float r = length(su); col = mix(col, vec3(.97, .72, .52), .9 * bkS(.1512, .1500, r)); col += vec3(.22, .09, .04) * exp(-r * 4.2) * (1. - bkS(.1512, .15, r));
  for (int i = 0; i < 4; i++) { float n = float(i), v = .006 + .005 * n; vec2 q = g - l * (1. + n); float top = .665 - .125 * n; float c = esCloud(q, top, 1.5 - .16 * n, 13.7 * n + 2., t * v * 1.6), foot = bkS(top - .11, top - .02, q.y); vec3 k = i == 0 ? vec3(.77, .43, .42) : i == 1 ? vec3(.86, .56, .46) : i == 2 ? vec3(.74, .40, .41) : vec3(.62, .30, .37); col = mix(col, k, c * mix(.35, .92, foot)); }
  { vec2 q = g; float st = 0.; vec3 s1 = vec3(1., .86, .80) * stars(q, 22., .30, t); col += s1 * bkS(.68, .95, g.y) * .8; }
  // birds, far off, in a loose line
  for (int i = 0; i < 6; i++) { float n = float(i); vec2 c = vec2(mod(t * .022 + .30 + n * .035 + .012 * sin(n * 5.), 2.3) - .25, .79 + .018 * sin(n * 2.4) + .012 * sin(t * .3 + n)); vec2 q = (g - c) / .0085; float w = sin(t * 5.5 + n * 1.9) * .5 + .12; float d = abs(q.y - abs(q.x) * w + .25 * q.x * q.x) ; col = mix(col, vec3(.25, .11, .24), bkS(.20, .06, d) * bkS(1.05, .85, abs(q.x))); }
  vec4 b = textureLod(u_sprite, vec2(clamp(f.x, .001, .999), 1. - clamp(f.y, .001, .999)), 0.); vec3 bc = b.rgb;
  // the balls: rest, crouch, leap to the next step, land
  float N = ES_A + ES_B + ES_C + ES_E, R = length(ES_Z * vec2(1.7778, 1.)) * .40; vec3 ball = vec3(0.); float cov = 0.;
  for (int i = 0; i < 9; i++) {
    float n = float(i), T = t / 1.15 + n / 9., s = floor(T), u = fract(T), j = clamp((u - .30) / .56, 0., 1.), e = j * j * (3. - 2. * j) * .35 + j * .65; float at = n * N / 9. + s; vec2 a = esStep(at), c = esStep(at + 1.); vec2 foot = mix(a, c, e), pos = foot + ES_Z * 1.28 * 4. * j * (1. - j) * .62;
    float cr = bkS(.10, .28, u) * bkS(.36, .29, u) + .85 * bkS(.85, .90, u) * bkS(1.02, .90, u) + .85 * 0.; float fl = sin(j * 3.1416) * .10; vec2 sq = vec2(1. + .20 * cr - fl * .5, 1. - .26 * cr + fl);
    vec2 sh = (g - (foot * vec2(1.7778, 1.))) / R; float hgt = 4. * j * (1. - j); sh.y *= 1.75; bc = mix(bc, vec3(.30, .10, .20) * b.a, .62 * bkS(1.05 - .25 * hgt, .55 - .45 * hgt, length(sh)) * (1. - .45 * hgt));
    vec2 q = (g - pos * vec2(1.7778, 1.)) / R - vec2(0., .92 * sq.y); q /= sq; float d = length(q); if (d > 1.15) continue; float aa = PX / R; vec3 nn = vec3(q, sqrt(max(0., 1. - d * d))); float li = dot(nn, normalize(vec3(-.52, .70, .50))); float hue = mod(n, 3.); vec3 hi = hue < .5 ? vec3(.99, .80, .42) : hue < 1.5 ? vec3(.36, .72, .70) : vec3(.98, .90, .78), lo = hue < .5 ? vec3(.80, .36, .24) : hue < 1.5 ? vec3(.10, .33, .42) : vec3(.68, .42, .42); vec3 k = mix(lo * .72, mix(lo, hi, bkS(.05, .85, li)), bkS(-.55, .15, li)); k += .18 * bkS(.90, .97, li); float m = bkS(1. + aa, 1. - aa, d); ball = mix(ball, k, m); cov = max(cov, m);
  }
  // the foot of everything sinks into the haze
  float hz = bkS(.40, -.02, f.y) * .90; vec3 fog = col; bc = mix(bc, fog * b.a, hz); col = col * (1. - b.a) + bc; col = mix(col, ball, cov);
  col *= .97 + .05 * inoise(f * vec2(620., 350.));
  return bkShade(col, p, .42, .42);
}
`),

  // Honeycomb: a sheet of wax cells seen from low over it, lit from behind. Honey wells up in them one after another, a cap of new wax
  // closes over the full ones from the rim inward, and later it opens again and the honey sinks.
  honey: shader(`
float hcS(float a, float b, float x) { return smoothstep(a, b, x); }
const vec2 HC_A = vec2(1., 0.), HC_B = vec2(.5, .8660254), HC_C = vec2(-.5, .8660254);
// the cell a point lies in: its middle (xy) and the point seen from there (zw)
vec4 hcCell(vec2 p) { const vec2 s = vec2(1., 1.7320508); vec2 a = mod(p, s) - s * .5, b = mod(p - s * .5, s) - s * .5; vec2 q = dot(a, a) < dot(b, b) ? a : b; return vec4(p - q, q); }
float hcEdge(vec2 q) { return .5 - max(abs(dot(q, HC_A)), max(abs(dot(q, HC_B)), abs(dot(q, HC_C)))); }
float hcId(vec2 c, float s) { return ihash(ivec2(floor(c * vec2(2., 1.1547) + .5)) + ivec2(37, 11) * int(s)); }
// how full a cell is (0..1) and how far its cap has closed (0..1)
vec2 hcFill(vec2 c, float t) {
  float ph = dot(c, vec2(.034, -.048)) + .16 * sin(c.x * .5 + 1.) + .13 * sin(c.y * .62 + c.x * .2) + hcId(c, 1.) * .16; float u = fract(t / 56. - ph); return vec2(hcS(.04, .22, u) * hcS(.98, .86, u), hcS(.34, .46, u) * hcS(.80, .70, u));
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y, narrow = hcS(.6, 1.6, aspect), wide = max(1., aspect / 1.7778); vec2 l = pointerP(); float t0 = t + 11.5;
  float el = .88 + l.y * .02, az = .30 + l.x * .03; vec3 fw = normalize(vec3(sin(az) * cos(el), cos(az) * cos(el), -sin(el))), rt = normalize(cross(fw, vec3(0., 0., 1.))), up = cross(rt, fw); vec2 s = p / wide; s.y -= min(u_scroll, 3.) * .02; vec3 ro = vec3(0., 0., 6.4), rd = normalize(fw * 1.55 + rt * s.x + up * s.y);
  float k = ro.z / -rd.z; vec2 w = ro.xy + rd.xy * k + vec2(61.3, 47.7 + t * .02); float px = PX * k / 1.55 / wide; w += .055 * vec2(sin(w.y * 1.3 + 1.), sin(w.x * 1.1)) + .03 * vec2(inoise(w * 1.7), inoise(w * 1.7 + 9.));
  vec4 h = hcCell(w); vec2 c = h.xy, q = h.zw; float e = hcEdge(q), wall = .060 + .016 * inoise(w * 3. + 4.) + .010 * hcId(c, 3.); vec2 fc = hcFill(c, t0); float sd = hcId(c, 5.);
  vec3 L = normalize(vec3(-.50, .62, .60)), V = -rd; vec3 lamp = vec3(1.25, 1.02, .72); float behind = exp(-dot(s - vec2(.42 * narrow, .20), s - vec2(.42 * narrow, .20)) * 1.5);
  vec3 wax = mix(vec3(.62, .36, .105), vec3(.80, .53, .20), inoise(w * 2.3 + 3.)); vec3 col;
  // inside the cell: down to the honey, or to a wall, or to the floor of three faces
  float ap = .5 - wall; vec2 d2 = rd.xy / -rd.z; float dn = 1e3; vec2 wn = vec2(0.);
  for (int i = 0; i < 3; i++) { vec2 a = i == 0 ? HC_A : i == 1 ? HC_B : HC_C; float v = dot(d2, a); if (abs(v) < 2e-4) v = v < 0. ? -2e-4 : 2e-4; float o = dot(q, a), x = (ap * sign(v) - o) / v; if (x < dn) { dn = x; wn = -a * sign(v); } }
  float deep = 1.25, lev = mix(deep + .2, .07 + .05 * sd, fc.x), z = min(dn, min(lev, deep)); vec2 at = q + d2 * max(z, 0.); float ea = hcEdge(at) - wall;
  vec3 glow = vec3(1., .47, .075) * (.30 + 1.5 * behind);
  if (dn < min(lev, deep)) {                                                                                                  // the wall: thin wax, light coming through it
    float dif = max(dot(vec3(wn, .0), L), 0.) * hcS(.9, .0, dn), cor = hcS(0., .14, abs(ea) * 0. + .5 - abs(fract(atan(at.y, at.x) / 1.0471975 + .5) - .5)); col = wax * (dif * lamp * 1.1 + vec3(.10, .09, .10)) + wax * glow * (.40 * exp(-dn * 1.1) + .16); col *= mix(.55, 1., cor); col *= mix(1., .45, hcS(.1, 1.1, dn)); col += glow * .35 * hcS(.22, .0, lev - dn) * fc.x;
  } else if (lev < deep) {                                                                                                    // honey: amber, thickest in the middle, a lip climbing the wall, one clear glint
    vec2 g = at + .02 * vec2(sin(t * .6 + sd * 40.), cos(t * .5 + sd * 30.)); float th = hcS(1.35, .1, lev); vec3 nn = normalize(vec3(-at * hcS(.13, .0, ea) * 2.2 - at * .16, 1.)); float fr = pow(1. - max(dot(nn, V), 0.), 4.); vec3 hon = mix(vec3(.50, .155, .008), vec3(.95, .42, .035), hcS(-.35, .45, dot(at, normalize(vec2(.5, -.62))) + .25 * behind)); col = hon * (.34 + 1.05 * behind) * (.62 + .5 * th); col += glow * .30 * hcS(.10, .0, ea);
    vec3 H = normalize(L + V); float sp = dot(nn, H); col += lamp * (hcS(.9935, .9975, sp) * .75 + pow(max(sp, 0.), 40.) * .10) * hcS(.0, .04, ea); col += vec3(.55, .40, .30) * fr * .8; vec2 b = at - .22 * vec2(cos(sd * 40.), sin(sd * 40.)); float r = .022 + .02 * hcId(c, 7.); col += lamp * .35 * hcS(.012, .0, abs(length(b) - r)) * step(.45, sd) * hcS(-.2, 1., dot(b, L.xy) / r);
  } else { float a = atan(at.y, at.x) + .5236, f = floor(mod(a / 2.0943951, 3.)); float fa = f < .5 ? .62 : f < 1.5 ? .40 : .82, ridge = hcS(.05, .0, abs(fract(a / 2.0943951 + .5) - .5) * length(at) * 2.); col = wax * fa * (vec3(.10, .08, .08) + glow * .30) * (.7 + .5 * ridge); col *= .7 + .3 * hcS(.0, .2, ea); }
  col *= mix(1., .62 + .38 * hcS(.0, .16, e - wall), step(.05, lev) * .8);
  // the cap: closing over the honey from the rim inward, dull and a little puckered
  float into = e - wall, cp = fc.y * .46 - into + .025 * (inoise(at * 9. + c * 3.) - .5) * hcS(0., .1, into);
  if (fc.y > .002 && cp > 0. && into > -.02) { vec2 g = q * 8. + c * 5.; vec2 gr = vec2(inoise(g + vec2(.12, 0.)) - inoise(g - vec2(.12, 0.)), inoise(g + vec2(0., .12)) - inoise(g - vec2(0., .12))); vec3 n = normalize(vec3(q * 1.05 - gr * .75, 1.)); float df = max(dot(n, L), 0.); vec3 cw = mix(vec3(.70, .44, .17), vec3(.86, .64, .34), inoise(c * 1.7 + q)); vec3 k = cw * (df * lamp * .92 + vec3(.13, .10, .10)) + cw * glow * .26; k *= .72 + .28 * hcS(.0, .10, into); k *= 1. + .25 * hcS(.03, .0, cp); col = mix(col * (1. - .5 * fc.y), k, hcS(-.004, .012 + px, cp)); }
  // the rim of the cells: rounded, catching the lamp on one side
  float rm = hcS(wall + px * .8, wall - px * .8 - .006, e); if (rm > 0.) { float a1 = abs(dot(q, HC_A)), a2 = abs(dot(q, HC_B)), a3 = abs(dot(q, HC_C)); vec2 dir = a1 > a2 && a1 > a3 ? HC_A * sign(dot(q, HC_A)) : a2 > a3 ? HC_B * sign(dot(q, HC_B)) : HC_C * sign(dot(q, HC_C)); float x = 1. - e / wall; vec3 n = normalize(vec3(-dir * (1. - x) * 1.25 + .35 * (vec2(inoise(w * 13.), inoise(w * 13. + 5.)) - .5), 1.)); float df = max(dot(n, L), 0.); vec3 r = wax * 1.18 * (df * df * lamp * 1.25 + vec3(.11, .09, .10)) + wax * glow * .42; r += lamp * .16 * pow(max(dot(n, normalize(L + V)), 0.), 30.); col = mix(col, r, rm); }
  // the far cells softer and darker, the near ones out of the light
  col *= mix(.40, 1.12, hcS(1.35, .15, length((s - vec2(.40 * narrow, .16)) * vec2(.75, 1.05)))); col = 1. - exp(-col * 1.45); col = pow(col, vec3(1.08, 1.12, 1.16));
  col *= 1. - .46 * hcS(.12, -.22, p.x / aspect) * hcS(-.16, .12, p.y) * narrow; return col * (1. - .42 * hcS(-.10, .22, p.y) * (1. - narrow));
}
`),

  // Treehouses: a village up in giant trees at the end of the day. Trees, huts, bridges and lanterns were modelled and rendered in
  // Blender; the light coming through the haze, the leaves on the air, the birds and the lantern flames move here.
  treehouse: shader(`
const float BK_H = 1728.;
${BAKED_SCENE}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.14, .60, -.055); f = bkLean(f, vec2(.014, .006)); vec4 m = bkMap(f, 0.); float far = bkS(.60, .12, bkMap(f, 4.5).r);
  // leaves on the near boughs stirring
  vec3 c0 = bkPic(f); float leaf = bkS(.02, .10, c0.g - max(c0.r, c0.b * 1.05)); vec2 st = vec2(inoise(vec2(f.x * 26. + t * .7, f.y * 30.)) - .5, inoise(vec2(f.x * 24. + 9., f.y * 28. - t * .6)) - .5); vec3 col = mix(c0, bkPic(f + st * .0026), leaf);
  // lantern flames, each with its own unrest
  vec2 id = floor(f * vec2(22., 13.)); float fl = .90 + .14 * inoise(vec2(t * 3.1 + hash(id) * 40., 2.)) + .05 * sin(t * 11. + hash(id) * 30.); col = bkLight(col, f, vec3(1., 1., fl));
  vec2 g = f * vec2(1.7778, 1.);
  // shafts slanting down through the haze from the upper right, wide ones slow and thin ones slower
  vec2 s = g - vec2(2.35, 1.75); float a = atan(s.y, s.x), r = length(s); float ray = .55 * inoise(vec2(a * 17. + t * .045, 2.)) + .45 * inoise(vec2(a * 41. - t * .06, 7.)); float mist = .55 + .75 * ifbm(vec2(g.x * 2.2 - t * .035, g.y * 3. + t * .012)); col += vec3(1., .66, .32) * bkS(.50, .86, ray) * bkS(2.7, .7, r) * mist * (.05 + .26 * far);
  col = mix(col, vec3(.86, .60, .34), far * .20 * bkS(.55, 1.15, mist) * bkS(.75, .1, f.y));
  // birds crossing between the far trunks
  for (int i = 0; i < 5; i++) { float n = float(i); float T = t * .030 + .12 + n * .021; vec2 c = vec2(fract(T) * 2.3 - .25, .60 + .055 * sin(fract(T) * 5. + n) + .02 * sin(n * 7.)); vec2 q = (g - c) / .0075; if (abs(q.x) < 1.1 && abs(q.y) < 1.4) { float w = sin(t * 7. + n * 2.1) * .6 + .1; float d = abs(q.y - abs(q.x) * w + .3 * q.x * q.x); col = mix(col, vec3(.15, .09, .05), bkS(.24, .08, d) * bkS(1.05, .8, abs(q.x)) * far); } }
  // motes in the light, leaves coming down
  for (int k = 0; k < 2; k++) { float n = float(k), sc = 15. + 11. * n; vec2 q = g * sc + vec2(-t * .16 * (1. + n), t * .07) + n * 13.; q += .3 * vec2(sin(t * .3 + q.y * .7), cos(t * .26 + q.x * .6)); ivec2 c = ivec2(floor(q)); float h = ihash(c + 77 * k); if (h < .55) { float d = length(fract(q) - .25 - .5 * vec2(ihash(c + 5), ihash(c + 9))); col += vec3(1., .74, .40) * bkS(.055, .0, d) * (.25 + .75 * pow(.5 + .5 * sin(t * .9 + h * 60.), 3.)) * (.25 + .75 * far) * .75; } }
  for (int k = 0; k < 3; k++) { float n = float(k), sc = 4.4 + 1.8 * n; vec2 q = g * sc; float cx = floor(q.x), h = ihash(ivec2(int(cx), 40 + k)); float v = .16 + .09 * h, y = q.y + t * v * sc * .34 + h * 17.; float cy = floor(y / 3.), h2 = ihash(ivec2(int(cx) * 7 + k, int(cy))); if (h2 > .60) continue; vec2 o = vec2(fract(q.x) - .5 - .28 * sin(y * 1.9 + h * 30.), mod(y, 3.) - 1.5); float an = 1.4 * sin(y * 1.9 + h * 30. + .8) + h2 * 6.; o = rot(an) * o; float tw = .35 + .65 * abs(cos(t * 1.7 + h2 * 50.)); o.y /= tw; float w = .036; float d = length(vec2(o.x, abs(o.y) + .040)) - .072; col = mix(col, mix(vec3(.42, .46, .10), vec3(.86, .50, .12), h2 * 1.6) * (.55 + .55 * tw), bkS(.010, -.010, d) * (.92 - .2 * n)); }
  return bkShade(col, p, .32, .36) * .94;
}
`),

  // Chess: a board on a garden table, playing through a game from London, 1851, and setting itself up again.
  // Table, board and pieces were modelled and rendered in Blender under a tree in two winds; the game and the leaf shade are run here.
  chess: shader(`
const float BK_H = 3264.;
${BAKED_SCENE}
const int CH_N = 45;                                                                         // moves
const vec2 CH_O = vec2(0.67742, 0.61948), CH_X = vec2(0.04509, 0.03483), CH_Y = vec2(-0.02928, 0.05363), CH_Z = vec2(0.00000, 0.07102);                                    // the board's middle and one square along each way, on the picture
const float CH_P = 1.75;

// where they all stand after each move, four to a word
void chBoard(int s, out uvec4 a, out uvec4 b) {
  switch (s) {
    case 0: a = uvec4(50462976u, 117835012u, 185207048u, 252579084u); b = uvec4(858927408u, 926299444u, 993671480u, 1061043516u); break;
    case 1: a = uvec4(50462976u, 117835012u, 185207048u, 252579100u); b = uvec4(858927408u, 926299444u, 993671480u, 1061043516u); break;
    case 2: a = uvec4(50462976u, 117835012u, 185207048u, 252579100u); b = uvec4(858927408u, 926299428u, 993671480u, 1061043516u); break;
    case 3: a = uvec4(50462976u, 117835012u, 185207048u, 252583196u); b = uvec4(858927408u, 926299428u, 993671480u, 1061043516u); break;
    case 4: a = uvec4(50462976u, 117835012u, 185207048u, 252592156u); b = uvec4(858927408u, 926299421u, 993671480u, 1061043516u); break;
    case 5: a = uvec4(50462976u, 117840388u, 185207048u, 252592156u); b = uvec4(858927408u, 926299421u, 993671480u, 1061043516u); break;
    case 6: a = uvec4(50462976u, 117840388u, 185207048u, 252592156u); b = uvec4(858927408u, 926299421u, 523909432u, 1061043516u); break;
    case 7: a = uvec4(50462976u, 117840389u, 185207048u, 252592156u); b = uvec4(858927408u, 926299421u, 523909432u, 1061043516u); break;
    case 8: a = uvec4(50462976u, 117840389u, 185207048u, 252592156u); b = uvec4(858923312u, 926299421u, 523909432u, 1061043516u); break;
    case 9: a = uvec4(50462976u, 117842181u, 185207048u, 252592156u); b = uvec4(858933296u, 926299421u, 523909432u, 1061043516u); break;
    case 10: a = uvec4(50462976u, 117842181u, 185207048u, 252592156u); b = uvec4(858933296u, 926299421u, 523909432u, 1059929404u); break;
    case 11: a = uvec4(50462976u, 118825221u, 185207048u, 252592156u); b = uvec4(858933296u, 926299421u, 523909432u, 1059929404u); break;
    case 12: a = uvec4(50462976u, 118825221u, 185207048u, 252592156u); b = uvec4(858933296u, 926299421u, 792344888u, 1059929404u); break;
    case 13: a = uvec4(50462976u, 118825221u, 319424776u, 252592156u); b = uvec4(858933296u, 926299421u, 792344888u, 1059929404u); break;
    case 14: a = uvec4(50462976u, 118825221u, 319424776u, 252592156u); b = uvec4(858933296u, 926299421u, 792344888u, 1059536188u); break;
    case 15: a = uvec4(50462976u, 119480581u, 319424776u, 252592156u); b = uvec4(858933296u, 926299421u, 792344888u, 1059536188u); break;
    case 16: a = uvec4(50462976u, 119480581u, 319424776u, 252592156u); b = uvec4(858933296u, 926299421u, 641349944u, 1059536188u); break;
    case 17: a = uvec4(50462976u, 119873797u, 319424776u, 252592156u); b = uvec4(858933296u, 926299421u, 641349944u, 1059536188u); break;
    case 18: a = uvec4(50462976u, 119873797u, 319424776u, 252592156u); b = uvec4(858409008u, 926299421u, 641349944u, 1059536188u); break;
    case 19: a = uvec4(50462976u, 119873797u, 319424776u, 253640732u); b = uvec4(858409008u, 926299421u, 641349944u, 1059536188u); break;
    case 20: a = uvec4(50462976u, 119873797u, 319424776u, 253640732u); b = uvec4(858409008u, 926299421u, 641349944u, 1059929404u); break;
    case 21: a = uvec4(50462976u, 103096581u, 319424776u, 253640732u); b = uvec4(858409008u, 926299421u, 641349944u, 1059929404u); break;
    case 22: a = uvec4(50462976u, 103104773u, 319424776u, 253640732u); b = uvec4(857819184u, 926299421u, 641349944u, 1059929404u); break;
    case 23: a = uvec4(50462976u, 103104773u, 319424776u, 522076188u); b = uvec4(857819184u, 926299421u, 641349944u, 1059929404u); break;
    case 24: a = uvec4(50462976u, 103104773u, 319424776u, 522076188u); b = uvec4(857819184u, 926299421u, 775567672u, 1059929404u); break;
    case 25: a = uvec4(50462976u, 103104773u, 319424776u, 656293916u); b = uvec4(857819184u, 926299421u, 775567672u, 1059929404u); break;
    case 26: a = uvec4(50462976u, 103104773u, 319424776u, 656293916u); b = uvec4(857819184u, 926299421u, 641349944u, 1059929404u); break;
    case 27: a = uvec4(352452864u, 103104773u, 319424776u, 656293916u); b = uvec4(857819184u, 926299421u, 641349944u, 1059929404u); break;
    case 28: a = uvec4(352452864u, 103104773u, 319424776u, 656293916u); b = uvec4(857819184u, 926299421u, 641349944u, 1061043516u); break;
    case 29: a = uvec4(354222336u, 103104773u, 319424776u, 656293916u); b = uvec4(857819184u, 926299465u, 641349944u, 1061043516u); break;
    case 30: a = uvec4(354222336u, 103104773u, 319424776u, 656293916u); b = uvec4(857819184u, 926299465u, 758790456u, 1061043516u); break;
    case 31: a = uvec4(354226688u, 103104773u, 319424776u, 656293916u); b = uvec4(857819184u, 926299465u, 758790456u, 1061043516u); break;
    case 32: a = uvec4(354226688u, 103104773u, 319424776u, 656293916u); b = uvec4(857819184u, 926299465u, 758790456u, 1061036604u); break;
    case 33: a = uvec4(354231040u, 103104773u, 319424776u, 656293916u); b = uvec4(857819184u, 926299465u, 758790456u, 1061036604u); break;
    case 34: a = uvec4(354231040u, 103104773u, 319439368u, 656293916u); b = uvec4(857819184u, 926299465u, 154810680u, 1061036604u); break;
    case 35: a = uvec4(355148544u, 103104773u, 319439368u, 656293916u); b = uvec4(857819184u, 926299465u, 154810680u, 1061036604u); break;
    case 36: a = uvec4(355148544u, 1126514949u, 319439368u, 656293916u); b = uvec4(857819184u, 926299465u, 154810680u, 1061029436u); break;
    case 37: a = uvec4(355148544u, 1126514949u, 319439368u, 656293924u); b = uvec4(857819184u, 926299465u, 154810680u, 1061029436u); break;
    case 38: a = uvec4(355148612u, 1126514949u, 319439368u, 656293924u); b = uvec4(857819184u, 926299465u, 3815736u, 1061029436u); break;
    case 39: a = uvec4(355148612u, 1126514956u, 319439368u, 656293924u); b = uvec4(857819184u, 926299465u, 3815736u, 1061029436u); break;
    case 40: a = uvec4(355148612u, 1126514956u, 319439368u, 656293924u); b = uvec4(857819184u, 926299465u, 3811384u, 1061029436u); break;
    case 41: a = uvec4(355148612u, 1127629068u, 319439368u, 656293924u); b = uvec4(857819184u, 927610185u, 3811384u, 1061029436u); break;
    case 42: a = uvec4(355148612u, 1127629068u, 319439368u, 656293924u); b = uvec4(857819184u, 927610185u, 3811384u, 1061029435u); break;
    case 43: a = uvec4(757801796u, 1127629068u, 319439368u, 656293924u); b = uvec4(857819184u, 927610185u, 3811384u, 1061029435u); break;
    case 44: a = uvec4(1160454980u, 1127629068u, 319439368u, 656293924u); b = uvec4(857819184u, 927610185u, 3811384u, 1059915323u); break;
    case 45: a = uvec4(1161044804u, 1127629068u, 319439368u, 656293924u); b = uvec4(857819184u, 927610185u, 3811384u, 1059915323u); break;
    default: a = uvec4(0u); b = a;
  }
}
int chSq(uvec4 a, uvec4 b, int i) { int w = i >> 2; uvec4 v = w < 4 ? a : b; w &= 3; return int(((w == 0 ? v.x : w == 1 ? v.y : w == 2 ? v.z : v.w) >> uint(8 * (i & 3))) & 255u); }
int chKind(int i) { bool d = i >= 16; int k = d ? 31 - i : i; k = k > 7 ? 0 : k == 0 || k == 7 ? 1 : k == 1 || k == 6 ? 2 : k == 2 || k == 5 ? 3 : (k == 3) != d ? 4 : 5; return d ? k + 6 : k; }
vec3 chAt(int q) { if (q < 64) return vec3(float(q & 7) - 3.5, float(q >> 3) - 3.5, 0.); float k = float(q & 7); return q < 72 ? vec3(5.35, 3.3 - k * .92, -.34) : vec3(-5.40, 3.3 - k * .92, -.34); }
vec2 chPic(vec3 p) { return CH_O + CH_X * p.x + CH_Y * p.y + CH_Z * p.z; }
vec4 chCell(vec2 q, int k, float lod) { return bkCut(q, vec4(float(k % 5) * 384. + 2., 1730. + float(k / 5) * 384., 380., 380.), lod); }

vec3 theme(vec2 uv, vec2 p, float t) {
  float wide = max(1., u_res.x / u_res.y / 1.7778); vec2 f = bkAt(p, 1.10, .66, -.018) + pointerP() * vec2(.003, .002); float T = float(CH_N) * CH_P + 13., u = mod(t + 45.6, T), sw = .85 * sin(t * .62) * (.6 + .4 * sin(t * .23 + 1.)) + .12 * sin(t * 1.9); vec2 on = vec2(1. + sw, 1. - sw);
  vec3 col = bkLight(bkPic(f), f, vec3(on, 1.));
  // which move, and how far into it; after the mate everything goes home
  float mv = floor(u / CH_P), k = u / CH_P - mv; int s0 = min(int(mv), CH_N), s1 = min(s0 + 1, CH_N); float back = u - float(CH_N) * CH_P - 6.; if (back > 0.) { s0 = CH_N; s1 = 0; }
  uvec4 a0, b0, a1, b1; chBoard(s0, a0, b0); chBoard(s1, a1, b1); float lod = clamp(log2(384. * PX / (0.287 * wide)) + .1, 0., 4.); vec4 hit[7]; float key[7]; int n = 0; float dark = 1.;
  for (int i = 0; i < 32; i++) {
    int a = chSq(a0, b0, i), z = chSq(a1, b1, i); vec3 A = chAt(a), w = A; int kd = chKind(i); float h = 0., lean = 0.;
    if (a != z) { float e; vec3 Z = chAt(z); if (back > 0.) { float g = clamp((back - float((i * 7) % 32) * .075) / 1.5, 0., 1.); e = g * g * (3. - 2. * g); h = 1.5 * sin(3.14159 * e); } else if (z >= 64) { e = bkS(.34, .98, k); h = 1.9 * sin(3.14159 * e) + .15 * bkS(.30, .36, k) * bkS(.98, .6, k); } else { e = bkS(.10, .56, k); float hop = kd % 6 == 2 ? 1.25 : .30; h = hop * pow(max(sin(3.14159 * bkS(.04, .60, k)), 0.), .7); lean = (kd % 6 == 2 ? .10 : .16) * sin(6.28318 * bkS(.06, .58, k)); } w = mix(A, Z, e); }
    if (u > float(CH_N) * CH_P + .7 && back < 0. && kd == 11) { float q = u - float(CH_N) * CH_P - .7; lean = -.10 * sin(q * 5.) * exp(-q * 1.1); }      // the beaten king rocks
    vec2 b = chPic(w), c = b + vec2(0., 0.0908), sp = (chPic(vec3(w.xy + vec2(.333, -.593) * h, w.z)) + vec2(0., 0.0908)); vec2 r = (f - sp) / vec2(0.16129, 0.28674) + .5; if (r.x > .0 && r.y > .0 && r.x < 1. && r.y < 1.) dark *= 1. - .74 * chCell(r, 12 + kd % 6, lod + min(h * 1.6, 3.)).a / (1. + .5 * h);
    c = b + CH_Z * h; vec2 d = (f - c) * vec2(1.7778, 1.); d = rot(lean * sign(chAt(z).x - A.x + .01)) * d; vec2 q = (d / vec2(1.7778, 1.) - vec2(0., 0.0908)) / vec2(0.16129, 0.28674) + .5; if (q.x < .1 || q.y < .02 || q.x > .9 || q.y > .98) continue; vec4 v = chCell(q, kd, lod); if (v.a < .004 || n > 6) continue;
    vec3 g = bkShare(b); float lit = .40 + .72 * bkS(.10, .66, dot(g.rg, on)); v.rgb *= lit; float y = dot(w.xy, vec2(.5446, .8387)) - h * .3; int j = n++; for (; j > 0 && key[j - 1] < y; j--) { key[j] = key[j - 1]; hit[j] = hit[j - 1]; } key[j] = y; hit[j] = v;
  }
  vec3 sun = bkShare(f); col *= mix(1., dark, .30 + .70 * bkS(.05, .5, sun.r + sun.g)); for (int i = 0; i < n; i++) col = col * (1. - hit[i].a) + hit[i].rgb;
  // steam off the tea
  { vec2 q = (f - chPic(vec3(-7.6, -2.9, .30))) * vec2(1.7778, 1.); float y = q.y / .20; if (y > 0. && y < 1.) { float x = q.x + .018 * y * sin(y * 7. - t * 1.1) + .012 * (inoise(vec2(y * 5. - t * .8, 3.)) - .5); col += vec3(.9, .85, .78) * bkS(.020 + .035 * y, 0., abs(x)) * bkS(0., .15, y) * bkS(1., .3, y) * .16 * (.5 + inoise(vec2(q.x * 60., y * 5. - t * 1.2))); } }
  // a leaf coming down now and then
  { float P = 11., c = floor(t / P), v = fract(t / P) * 1.5; vec2 a = vec2(.30 + .5 * ihash(ivec2(int(c), 4)), 1.12 - v * 1.25) + vec2(.045 * sin(v * 9. + c), 0.), q = rot(sin(v * 9. + c + 1.) * 1.1 + c) * ((f - a) * vec2(1.7778, 1.)) / .020; q.y /= .35 + .65 * abs(cos(v * 11. + c)); float r = length(vec2(q.x / (.55 + .1 * q.y), q.y)); col = mix(col, mix(vec3(.62, .30, .06), vec3(.72, .50, .10), bkS(-.1, .1, q.x)), bkS(1.05, .95, r)); }
  return bkShade(col, p, .34, .40) * .95;
}
`),

  // Sakura 2: inside the blossom. Limbs, flowers and the turning petals were modelled and rendered in Blender, the near sprays on a
  // picture of their own. Here a breeze goes through them, the light flickers between the flowers, and loose petals tumble past.
  sakurarealm: shader(`
const float BK_H = 3392.;
${BAKED_SCENE}

// How the wind bends a place: slow swells that travel from the light across the picture, and a quick shiver on top while a gust passes.
vec2 skWind(vec2 f, float t, float gust) {
  float a = t * .62 - (1. - f.x) * 2.6 + f.y * 1.2;
  vec2 w = vec2(sin(a) + .45 * sin(a * 1.93 + 1.7), .55 * sin(a * 1.21 + .6));
  vec2 q = vec2(sin(t * 3.1 + f.x * 31. + f.y * 17.), sin(t * 2.7 + f.x * 23. - f.y * 37.));
  return w * (.6 + .7 * gust) + q * (.10 + .30 * gust);
}
// One petal: 32 steps of a full turn, the two nearest mixed. q is centred, -.5 to .5; v which petal, k turns.
vec4 skPetal(vec2 q, float v, float k, float lod) {
  float s = fract(k) * 32., i = floor(s), j = mod(i + 1., 32.);
  vec4 r = vec4(0., 2880. + v * 256., 128., 128.); q += .5;
  return mix(bkCut(q, r + vec4(mod(i, 16.) * 128., floor(i / 16.) * 128., 0., 0.), lod), bkCut(q, r + vec4(mod(j, 16.) * 128., floor(j / 16.) * 128., 0., 0.), lod), s - i);
}
// A depth of falling petals: cells n to the screen's height, each with at most one. They drift down and to the left on the wind.
vec3 skFall(vec3 col, vec2 p, vec2 f, float n, float speed, float share, float size, float blur, float t, int seed) {
  vec2 g = p + pointerP() * vec2(.10, .06) / n * 4.; g.y += t * speed + u_scroll * 2. / n; g.x += t * speed * .62 + .022 * sin(t * .5 + g.y * 5. + float(seed)); g *= n;
  ivec2 id = ivec2(floor(g)) + seed * 57; float h = ihash(id); if (h > share) return col;
  float a = ihash(id + 5), c = ihash(id + 11), d = ihash(id + 23); vec2 q = fract(g) - .5 - .68 * (1. - size) * (vec2(a, c) - .5);
  q += (1. - size) * .16 * vec2(sin(t * (.7 + a) + c * 40.), .5 * cos(t * (1.4 + 2. * a) + c * 80.)); q = rot(d * 6.28 + .5 * sin(t * (.6 + c) + a * 30.)) * q / size;
  vec4 s = skPetal(q, step(.5, d), t * (.16 + .22 * a) * (c > .5 ? 1. : -1.) + a * 9., max(log2(128. * n / (size * u_res.y)), 0.) + blur);
  float lit = exp(-dot((f - vec2(.73, .80)) * vec2(1.7778, 1.), (f - vec2(.73, .80)) * vec2(1.7778, 1.)) * 1.7);
  return col * (1. - s.a) + s.rgb * mix(vec3(.50, .33, .58), vec3(1.12, .93, .95), lit);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  vec2 f = bkAt(p, 1.07, .47, .0), l = pointerP(); float gust = bkS(.35, 1., .5 + .5 * sin(t * .41 + .8 * sin(t * .17)));
  // behind: the limbs keep still, the flowers on them stir, the nearer ones more
  vec2 b = bkLean(f, vec2(.010, .006)); vec4 m = bkMap(b, 1.); vec2 w = skWind(b, t, gust);
  vec2 bw = b + w * bkS(.55, 1., m.g) * vec2(.0016, .0011) * (.35 + 1.1 * m.r);
  vec3 col = bkPic(bw);
  // light finding its way between moving flowers: patches of it wander over everything the sun reaches
  float dap = inoise(b * vec2(7.1, 4.) + vec2(-t * .16, t * .11)) * .65 + inoise(b * vec2(16., 9.) + vec2(t * .22, -t * .15) + w * .12) * .35;
  float sun = (dap - .5) * 1.9; col = bkLight(col, bw, vec3(1. + sun * .85, 1. + .12 * sin(t * .5), 1.));
  vec3 dim = 1. + min(sun, 0.) * vec3(.02, .26, .16);                 // out of the light a white petal goes pink, not grey
  col = col * dim + vec3(1., .52, .50) * m.b * .05 * sun;
  // shafts of it, fanning out from the opening
  vec2 s = (f - vec2(.80, 1.02)) * vec2(1.7778, 1.); float an = atan(s.x, -s.y), sl = length(s);
  float ray = inoise(vec2(an * 5. + t * .05, 2. + t * .03)) * .6 + inoise(vec2(an * 13. - t * .07, 9.)) * .4;
  float beam = bkS(.42, .82, ray) * exp(-sl * 1.5) * bkS(.05, .30, sl) * (1. - .85 * m.b);
  col += vec3(1., .60, .56) * beam * .30;
  col = skFall(col, p, f, 9., .030, .30, .34, .0, t, 1);
  col = skFall(col, p, f, 5.6, .046, .30, .36, .0, t, 2);
  // the near sprays hang from outside the picture, so they swing more the further in they reach
  vec2 e = min(f, 1. - f); float hang = .35 + bkS(.0, .30, min(e.x, e.y)); vec2 nw = clamp(f + l * vec2(.019, .012) + skWind(f + .13, t + .5, gust) * vec2(.0044, .0034) * hang, .0005, .9995);
  vec4 near = texture(u_sprite, vec2(nw.x, (1728.5 + (1. - nw.y) * 1151.) / BK_H));
  col = col * (1. - near.a) + near.rgb * mix(vec3(1.), dim * (1. + .22 * max(sun, 0.) + .10 * min(sun, 0.)), bkS(.30, .75, f.x)) + vec3(1., .60, .56) * beam * .10 * near.a;
  col = skFall(col, p, f, 3.4, .070, .24, .38, .0, t, 3);
  // the ones right at the lens would cover a phone's stats: wide screens only
  col = skFall(col, p, f, 1.9, .115, .14 * bkS(.7, 1.2, u_res.x / u_res.y), .36, .9, t, 4);
  return bkShade(col, p, .22, .34);
}
`),
};

/* The custom theme editor's yardstick for cost (custom-theme-editor-gl.ts):
   Black hole exactly as it was when the limit was set, 2026-10-30. The live
   Black hole has since been made cheaper; timing against it would move the
   limit for every custom theme, so the yardstick keeps the old one. Never edit. */
export const COST_REFERENCE_SHADER = shader(`
const float BH_PI = 3.14159265, BH_TAU = 6.2831853;
const float BH_D = 55.;     // camera distance
const float BH_K = .72;     // ray angle (radians) per canvas height
const float BH_RIN = 6., BH_ROUT = 19.;
const float BH_TRACE = 23.; // impact parameter inside which rays are traced
// How much of the bend the starfield shows: all of it smears the stars into
// streaks half a screen away, as if the stars sat just behind the hole.
const float BH_SKYBEND = .4;

// The sky behind the hole: blue and rose nebula, richest near the hole so
// the lensing has something to bend, and stars, a few of them bright.
vec3 bhSky(vec2 q, vec2 c, float t) {
  vec3 col = vec3(.006, .004, .012);
  float n1 = fbm(q * 1.3 + vec2(t * .004, 0.));
  float n2 = fbm(q * 2.7 - 3.1 + vec2(0., t * .003));
  float near = .45 + 1.3 * exp(-length(q - c) * 1.7);
  col += (vec3(.03, .09, .22) * smoothstep(.42, .85, n1) + vec3(.2, .05, .14) * smoothstep(.48, .9, n2) * n1) * near;
  vec2 sq = q - vec2(0., u_scroll * .05);
  col += vec3(.85, .9, 1.) * stars(sq, 36., .14, t);
  col += vec3(.8, .85, 1.) * stars(sq + 2.3, 80., .2, t) * .5;
  col += mix(vec3(1., .85, .7), vec3(.7, .85, 1.), step(.5, hash(floor(sq * 12.)))) * stars(sq - 5.7, 12., .05, t) * 1.8;
  return col;
}

// Glow colour for a relative temperature: ember red, orange, gold, white, blue-white.
vec3 bhHeat(float T) {
  vec3 c = mix(vec3(.3, .025, .008), vec3(1., .3, .05), smoothstep(.12, .45, T));
  c = mix(c, vec3(1., .66, .3), smoothstep(.4, .72, T));
  c = mix(c, vec3(1., .92, .8), smoothstep(.68, 1., T));
  return mix(c, vec3(.8, .88, 1.), smoothstep(1., 1.45, T));
}

// Disk streaks around the ring, seamless where the angle wraps.
float bhStreak(float a, float lr, vec2 f) {
  float w = (BH_PI - a) / BH_TAU;
  return mix(fbm(vec2(a, lr) * f), fbm(vec2(a + BH_TAU, lr) * f), w);
}

// The disk where a ray crosses its plane: light (premultiplied) and cover.
vec4 bhDisk(vec3 hit, vec3 dir, float t) {
  float r = length(hit.xz);
  if (r < BH_RIN * .92 || r > BH_ROUT) return vec4(0.);
  float a = atan(hit.z, hit.x) - t * 3.2 * pow(r, -1.5);
  a = mod(a + BH_PI, BH_TAU) - BH_PI;
  float lr = log(r);
  float coarse = bhStreak(a, lr, vec2(2., 11.));
  float fine = bhStreak(a, lr, vec2(5., 38.));
  float dens = smoothstep(.2, .85, coarse * .75 + fine * .45);
  float lane = smoothstep(.56, .7, fine) * smoothstep(.4, .6, coarse);
  // hot knots riding the flow
  float knot = smoothstep(.68, .88, bhStreak(a, lr, vec2(8., 70.))) * smoothstep(.45, .7, coarse);
  // brightest a little outside the inner edge, falling off outward
  float x = BH_RIN / r;
  float prof = pow(x, 3.) * max(1. - sqrt(x), 0.) / .057 + .25 * smoothstep(BH_RIN * .92, BH_RIN, r) * smoothstep(BH_RIN * 1.4, BH_RIN, r);
  // orbital speed seen by a static observer, Doppler shift and the climb out
  float beta = min(1. / sqrt(max(r - 2., 1.)), .55);
  float cosT = dot(normalize(vec3(-hit.z, 0., hit.x)), -dir);
  float g = sqrt(1. - 2. / r) / (inversesqrt(1. - beta * beta) * (1. - beta * cosT));
  float T = .8 * pow(prof, .25) * mix(1., g, .85);
  float beam = mix(1., g * g * g, .8);
  float edge = smoothstep(BH_ROUT, BH_ROUT - 6., r) * smoothstep(BH_RIN * .92, BH_RIN * 1.05, r);
  vec3 light = bhHeat(T + .25 * knot) * prof * beam * (.45 + 1.1 * dens + 1.6 * knot) * (1. - .7 * lane) * 2.;
  float cover = clamp(.4 + dens * .7 - lane * .3, 0., .97) * edge;
  return vec4(light * cover, cover);
}

vec3 theme(vec2 uv, vec2 p, float t) {
  float aspect = u_res.x / u_res.y;
  // right of centre with the whole disk on screen, centred on a narrow one
  vec2 c = vec2(max(min(aspect * .2, aspect * .5 - .5), 0.), .24 + u_scroll);
  // the pointer turns the view a few degrees around the hole
  vec2 pp = pointerP();
  float incl = .1 + pp.y * .07;
  float yaw = pp.x * .08;
  float roll = -.2;
  vec2 q = rot(roll) * (p - c);
  float qLen = length(q);
  vec2 qDir = q / max(qLen, 1e-5);
  float b = qLen * BH_D * BH_K; // impact parameter
  // weak-field bend toward the hole, for a camera at BH_D
  float bb = max(b, 1.);
  float bend = (4. / bb + 11.8 / (bb * bb)) * .5 * (1. + BH_D / sqrt(BH_D * BH_D + bb * bb));
  vec2 bg = q - qDir * min(bend, 1.5) * BH_SKYBEND / BH_K;
  vec3 disk = vec3(0.);
  float cover = 0.;
  float dark = 0.;
  vec3 haze = vec3(0.);
  if (b < BH_TRACE) {
    vec3 cam = BH_D * vec3(sin(yaw) * cos(incl), sin(incl), -cos(yaw) * cos(incl));
    vec3 fwd = -cam / BH_D;
    vec3 right = normalize(cross(vec3(0., 1., 0.), fwd));
    vec3 up = cross(fwd, right);
    float a0 = qLen * BH_K;
    vec3 dir = fwd * cos(a0) + (qDir.x * right + qDir.y * up) * sin(a0);
    // straight in to r = 30, where the bending starts to matter
    vec3 pos = cam;
    float along = -dot(pos, dir);
    vec3 near = pos + dir * along;
    pos = near - dir * sqrt(max(900. - dot(near, near), 0.));
    vec3 hv = cross(pos, dir);
    float h2 = dot(hv, hv);
    bool out_ = false;
    for (int i = 0; i < 180; i++) {
      float r = length(pos);
      float dt = clamp(.07 * r, .04, 2.) * mix(.4, 1., smoothstep(2.6, 5., r));
      vec3 prev = pos;
      // the light's path in Schwarzschild space, as a force in flat space:
      // a = -3 M h^2 x / r^5 (M = 1), stepped leapfrog
      dir -= 3. * h2 * pos / pow(r, 5.) * dt * .5;
      pos += dir * dt;
      r = length(pos);
      dir -= 3. * h2 * pos / pow(r, 5.) * dt * .5;
      if (prev.y * pos.y < 0.) {
        vec4 d = bhDisk(mix(prev, pos, prev.y / (prev.y - pos.y)), normalize(dir), t);
        disk += (1. - cover) * d.rgb;
        cover += (1. - cover) * d.a;
      }
      // a thin warm haze hugging the disk, so it has some depth
      haze += (1. - cover) * vec3(1., .48, .18) * exp(-pos.y * pos.y * .9) * smoothstep(21., 8., r) * smoothstep(4.5, 7.5, r) * dt * .016;
      if (r < 2.02 || cover > .985) break;
      if (r > 31. && dot(pos, dir) > 0.) { out_ = true; break; }
    }
    if (!out_) dark = 1.;
    // haze on a ray that falls in would fog the shadow
    if (out_) disk += haze;
    // where the ray left for, in the same screen units
    vec3 v = normalize(dir);
    vec2 side = vec2(dot(v, right), dot(v, up));
    vec2 traced = side / max(length(side), 1e-5) * atan(length(side), dot(v, fwd)) / BH_K;
    bg = mix(q + (traced - q) * BH_SKYBEND, bg, smoothstep(BH_TRACE - 6., BH_TRACE - .5, b));
  }
  vec3 col = bhSky(rot(-roll) * bg + c, c, t) * (1. - dark) * (1. - cover) + disk;
  // the photon ring: light that circled the hole before escaping piles up
  // just outside the shadow (b = 3 sqrt 3)
  col += vec3(1., .8, .55) * exp(-abs(b - 5.25) * 5.) * .5 * (1. - cover);
  // light spilling off the disk: a halo round the shadow and a flare along
  // the disk's plane, stronger on the side coming at us (left)
  col += vec3(1., .5, .2) * exp(-max(b - 5.2, 0.) * .18) * smoothstep(4.6, 5.3, b) * .09 * (1. - cover);
  vec2 qd = vec2(q.x, (q.y + .012) / max(sin(incl) + .06, .06)) * BH_D * BH_K;
  float flare = exp(-abs(qd.y) * .09) * exp(-abs(qd.x) * .08) * (1. - .45 * clamp(q.x * 6., -1., 1.));
  col += vec3(1., .55, .25) * flare * .1 * (1. - cover);
  // jets: thin blue plasma flowing out along the spin axis, both ways, behind
  // the disk where it crosses them
  float ay = abs(q.y);
  float jw = .008 + .045 * ay;
  float jflow = .45 + .9 * noise(vec2(q.x / jw * 1.5 + sign(q.y) * 7., ay * 9. - t * 2.2));
  float jet = exp(-q.x * q.x / (jw * jw)) * smoothstep(.1, .2, ay) * exp(-ay * 2.6) * jflow;
  col += vec3(.5, .72, 1.) * jet * .3 * (1. - cover) * (1. - dark * step(q.y, 0.));
  return 1. - exp(-col * 1.25);
}`);
