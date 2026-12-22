// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
//
// Dyed cloth in moving air, lit from behind. One small mesh for each cloth, bent as air.js says; the fragment shader works out
// how much light comes through: more dye in the way means a deeper colour, so folds and hems darken by themselves, and
// where a wave tilts the cloth its light and its folds go along. Without WebGL the page shows plain dyed strips instead (style.css).

const CLOTH_VERTEX = `
attribute vec2 a; attribute vec4 bend;   // bend: how far it stands out, how far it is lifted, its slope down and across
uniform vec2 res; uniform vec4 box; uniform float t, wind, seed, kind, tide[49];
varying vec2 uv; varying float level; varying vec4 air;
void main() {
  uv = a;
  air = bend;
  int k = int(floor(a.x * 47.999));
  level = kind > 2.5 ? mix(tide[k], tide[k + 1], fract(a.x * 47.999)) : 0.0;
  vec2 p = box.xy + a * box.zw;
  if (kind > 2.5) {
    p.y += (1.0 - a.y) * abs(sin(a.x * 3.14159 * 9.0)) * 7.0 + a.y * (sin(a.x * 21.0) * 2.4 + sin(a.x * 9.0) * 3.0);
  } else if (kind < 0.5) {
    float v = a.y, u = a.x;
    p.x -= (u - 0.5) * box.z * 0.05 * (1.0 - cos(v * 2.6 + seed)) * v;
    p.y += (1.0 - v) * abs(sin(u * 3.14159 * 3.0)) * 5.0;
    p.y += v * v * (sin(u * 7.0 + seed) * 1.8 + sin(u * 3.0 + seed * 3.0) * 2.0);
    // seen a little from the side: what comes nearer also moves across, and grows
    p.x += bend.x * 0.36 + (u - 0.5) * bend.x * 0.12;
    p.y -= bend.y + bend.x * 0.07 * v;
  }
  gl_Position = vec4(p.x / res.x * 2.0 - 1.0, 1.0 - p.y / res.y * 2.0, 0.0, 1.0);
}`;

const CLOTH_FRAGMENT = `
precision highp float;
varying vec2 uv; varying float level; varying vec4 air;
uniform vec4 box; uniform float t, wind, seed, kind, pattern, lit, open, day, slit;
uniform vec3 ca, cb, cc, cw; uniform sampler2D pic; uniform vec3 picAt;   // picAt: the middle of the picture (its height on the cloth), points to a unit, 0 none, 1, 2 where it grows from the hem

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.03 + 7.1) * 0.3 + noise(p * 4.1 + 3.3) * 0.15; }
float soft(float d, float w) { return 1.0 - smoothstep(-w, w, d); }

// 0 = dyed, 1 = kept clear of the dye. p is in points from the middle of the cloth's top edge.
float motif(vec2 p, vec2 size, out float warm) {
  warm = 0.0;
  vec2 q = p + (vec2(fbm(p * 0.02 + seed), fbm(p * 0.02 + 9.0 + seed)) - 0.5) * 9.0;
  float bleed = noise(p * 0.22) * 2.2 + noise(p * 0.55) * 1.0;   // where the dye crept a little further along a thread
  float v = p.y / size.y;
  if (pattern < 0.5) {                      // rain: threads of water, each with its drop
    float m = 0.0;
    for (int l = 0; l < 2; l++) {
      float s = l == 0 ? 17.0 : 6.0, f = float(l);
      float c = floor(p.x / s + f * 0.37), r = hash(vec2(c, 3.0 + f)), r2 = hash(vec2(c, 8.0 + f));
      float len = 90.0 + 190.0 * r;
      float y = p.y + r2 * 400.0 - t * (5.0 + 7.0 * r) * (0.5 + wind) * (1.0 - 0.5 * f);
      float k = fract(y / len), n = hash(vec2(c, floor(y / len) + 20.0));
      float x = abs((fract(p.x / s + f * 0.37) - 0.5) * s + (r - 0.5) * s * 0.4 + sin(p.y * 0.012 + r * 6.0) * 1.4);
      float tail = soft(x - 0.35 - 0.5 * k, 0.75) * smoothstep(0.1, 0.96, k) * (1.0 - step(0.955, k));
      vec2 e = vec2(x, (k - 0.955) * len);
      float drop = soft(length(vec2(e.x / (0.25 + 0.75 * smoothstep(-9.0, 1.5, e.y)), e.y * (e.y < 0.0 ? 0.42 : 1.0))) - 3.3, 0.8) * (0.72 + 0.28 * soft(length(e - vec2(-1.2, -0.4)) - 0.9, 0.6));
      m = max(m, (l == 0 ? max(tail * 0.9, drop) : tail * 0.42) * step(l == 0 ? 0.22 : 0.45, n));
    }
    return min(1.0, m + smoothstep(0.5, 0.0, v) * 0.16);
  }
  if (pattern < 1.5) {                      // morning: a low sun, and the dye climbing from the hem
    float rays = 0.5 + 0.5 * sin(atan(p.x, size.y * 0.66 - p.y) * 26.0 + fbm(p * 0.02) * 3.0);
    return clamp(smoothstep(0.66, 0.0, v) * 0.5 + rays * 0.16 * smoothstep(0.62, 0.3, v) + soft(abs(q.y - size.y * 0.8 - 5.0 * sin(p.x * 0.05)) - 0.6, 1.2) * 0.4 + soft(abs(q.y - size.y * 0.87 - 4.0 * sin(p.x * 0.06 + 2.0)) - 0.6, 1.2) * 0.25, 0.0, 1.0);
  }
  if (pattern < 2.5) {                      // night: tied dots, thick and thin along a slanting river of them
    vec2 w = p + (vec2(noise(p * 0.016 + seed), noise(p * 0.016 + 4.0)) - 0.5) * 6.0;
    vec2 g = mat2(0.7071, 0.7071, -0.7071, 0.7071) * w / 11.5;
    vec2 i = floor(g), f = (fract(g) - 0.5) * 11.5; float r = hash(i + 2.0);
    float d = length(f);
    float river = exp(-pow((p.x * 0.55 + p.y - size.y * 0.5 + (fbm(p * 0.012 + seed) - 0.5) * 190.0) / (size.y * 0.2), 2.0));
    float there = clamp(river * 1.05 + 0.1, 0.0, 1.0);
    float twinkle = 0.8 + 0.2 * sin(t * (0.3 + r) + r * 40.0);
    float ring = soft(abs(d - 2.7) - 0.45, 0.8) * smoothstep(0.1, 0.9, there + (r - 0.5) * 0.5);
    float star = soft(d - 1.1 - 1.3 * step(0.95, r), 0.8) * step(0.8 - 0.35 * river, r) * twinkle;
    return max(ring * 0.75, star);
  }
  if (pattern < 5.5) {                      // garden: leaves in the light
    float m = 0.0;
    for (int l = 0; l < 2; l++) {
      float s = l == 0 ? 44.0 : 30.0;
      vec2 g = q / s + float(l) * 4.3; vec2 i = floor(g), f = (fract(g) - 0.5) * s;
      float r = hash(i + float(l) * 7.0), an = r * 6.28 + sin(t * 0.4 + r * 6.0) * 0.12 * wind;
      f = mat2(cos(an), -sin(an), sin(an), cos(an)) * f;
      float w = s * 0.15 * (1.0 - pow(abs(f.x) / (s * 0.42), 2.0));
      float leaf = soft(abs(f.y) - w, 1.0) * step(abs(f.x), s * 0.42);
      m = max(m, leaf * (1.0 - soft(abs(f.y) - 0.5, 0.6) * 0.8) * step(0.3, r) * (l == 0 ? 0.62 : 0.34));
    }
    return m * (1.0 - 0.75 * smoothstep(0.62, 0.8, v));
  }
  if (pattern < 6.5) {                      // ethereal: folded and dipped, clouds in a row
    vec2 g = vec2(abs(q.x) , q.y);
    float m = 0.0;
    for (int k = 0; k < 4; k++) {
      float y = size.y * (0.14 + 0.25 * float(k));
      float d = length((g - vec2(0.0, y)) * vec2(1.0, 0.8)) - 30.0 - 26.0 * sin(float(k) * 1.9 + 1.0 + t * 0.09);
      m = max(m, smoothstep(34.0, -26.0, d + (fbm(q * 0.03 + t * 0.02) - 0.5) * 44.0));
    }
    return m * 0.95;
  }
  if (pattern < 7.5) {                      // veil: gauze, with rows of threads pulled out, and hardly any dye
    float row = fract(p.y / 74.0) * 74.0;
    float lace = soft(abs(row - 20.0) - 6.0, 0.8) * (0.45 + 0.55 * soft(abs(fract(p.x / 6.0) - 0.5) * 6.0 - 1.7, 0.7));
    float seam = soft(abs(abs(row - 20.0) - 8.0) - 0.4, 0.7);
    return clamp(0.12 + 0.42 * fbm(q * 0.011 + t * 0.03) + lace * 0.55 - seam * 0.2, 0.0, 1.0);
  }
  if (pattern < 8.5) {                      // alley: signs on both sides, smaller the further they are, and the wet ground
    float ground = 0.74;
    float wet = step(ground, v);
    float y = wet > 0.5 ? 2.0 * ground - v - (v - ground) * 0.35 : v;
    vec2 e0 = vec2(p.x / size.x, y);
    if (wet > 0.5) e0.x += (noise(vec2(p.x * 0.05, p.y * 0.35 - t * 0.35)) - 0.5) * 0.035;
    float m = 0.0;
    for (int k = 0; k < 9; k++) {
      float f = float(k), r = hash(vec2(f, 1.7)), r2 = hash(vec2(f, 5.1));
      float side = mod(f, 2.0) < 0.5 ? -1.0 : 1.0;
      float near = pow(0.8, f);                                  // 1 at the front, small at the far end
      vec2 c = vec2(side * (0.05 + 0.37 * near), ground - 0.1 - (0.1 + 0.42 * r2) * near);
      vec2 h = vec2(0.012 + 0.03 * near * (0.6 + 0.7 * r), (0.035 + 0.1 * near * (0.5 + r2)));
      vec2 a = (abs(e0 - c) - h) * size;
      float d = max(a.x, a.y);
      float on = 0.85 + 0.15 * sin(t * (0.4 + r) + r2 * 9.0);
      if (k == 3) on *= 0.55 + 0.45 * step(0.12, noise(vec2(t * 1.7, 2.0)));  // the one that never works properly
      float marks = step(0.3, fract((e0.y - c.y) * size.y / (5.0 + 8.0 * near))) * step(abs(e0.x - c.x), h.x * 0.62);
      float face = soft(d, 0.9) * (0.62 + 0.38 * marks);
      float x = max(face, exp(-max(d, 0.0) / (7.0 + 20.0 * near)) * 0.3) * on;
      if (x > m) { m = x; warm = r > 0.62 ? 1.0 : 0.0; }
    }
    float far = exp(-pow(p.x / (size.x * 0.05), 2.0)) * smoothstep(0.42, ground, y) * 0.5;   // light at the end
    m = max(m, far);
    if (wet > 0.5) m *= (0.62 - 1.2 * (v - ground)) * (0.55 + 0.75 * noise(vec2(p.x * 0.09, p.y * 0.55 - t * 0.5)));
    float drizzle = step(0.93, hash(vec2(floor(p.x / 3.0), floor((p.y - t * 60.0) / 26.0)))) * soft(abs(fract(p.x / 3.0) - 0.5) * 3.0 - 0.3, 0.5) * 0.1;
    return m + drizzle;
  }
  if (pattern < 9.5) {                      // cavern: ink rings around a small light
    vec2 c = q - vec2(0.0, size.y * 0.8);
    float d = length(c * vec2(1.0, 1.9)) + (fbm(q * 0.017 + seed) - 0.5) * 26.0;
    float rings = soft(abs(fract(d / 19.0 - t * 0.012) - 0.5) * 19.0 - 1.3, 1.6);
    return clamp(rings * 0.6 * exp(-d / 150.0) + smoothstep(30.0, 0.0, d) * 0.75, 0.0, 1.0);
  }
  if (pattern < 12.5) {                     // space: pinholes
    vec2 g = q / 15.0, i = floor(g), f = (fract(g) - 0.5) * 15.0; float r = hash(i + 3.0);
    f += (vec2(hash(i), hash(i + 8.0)) - 0.5) * 9.0;
    return soft(length(f) - 0.4 - 1.5 * pow(r, 9.0), 0.8) * step(0.55, r);
  }
  return 0.16 * fbm(q * 0.02);
}

// reentry: one dark curve, its edge alight, and the glow under it down to the blue
vec3 reentryDye(vec2 p, vec2 size, out float m) {
  float x = p.x / size.x, e = size.y * (0.4 - 0.13 * x + 0.2 * x * x) + (fbm(p * 0.03 + seed) - 0.5) * 7.0;
  float d = (p.y - e) / size.y;
  float edge = exp(-pow(d / 0.014, 2.0)), below = step(0.0, d);
  float breath = 1.0 + 0.1 * sin(t * 0.5) + (fbm(vec2(p.x * 0.012, p.y * 0.02 - t * 0.1)) - 0.5) * 0.35;
  vec3 glow = mix(mix(cb, cw, smoothstep(0.0, 0.1, d * breath)), mix(vec3(0.61, 0.48, 0.86), cc, smoothstep(0.24, 0.46, d)), smoothstep(0.08, 0.26, d * breath));
  float cloud = soft(abs(p.y - size.y * 0.8 - 6.0 * sin(p.x * 0.03 + 1.0)) - 1.0, 1.6) + soft(abs(p.y - size.y * 0.88 - 5.0 * sin(p.x * 0.04)) - 0.8, 1.4) * 0.7;
  glow = mix(glow, vec3(0.93, 0.96, 1.0), cloud * 0.5 * smoothstep(0.2, 0.45, fract(p.x / 90.0 + 0.3)) * below);
  vec2 g = p / 17.0, i = floor(g), f = (fract(g) - 0.5) * 17.0; float r = hash(i + 5.0);
  float star = soft(length(f + (vec2(hash(i), hash(i + 8.0)) - 0.5) * 9.0) - 0.4 - pow(r, 9.0), 0.8) * step(0.72, r) * (1.0 - below);
  m = max(edge, max(star * 0.8, below * 0.5 * smoothstep(0.3, 0.0, d)));
  return mix(mix(ca, vec3(0.9, 0.9, 1.0), star), mix(glow, cb, edge * 0.8), max(below, edge));
}

// the long cloth of "How it breathes": hung over the water, with the dye as high as the tide
void tideCloth(vec2 size) {
  vec2 p = uv * size;
  float ph = p.x * 0.034 + sin(uv.y * 1.8) * 0.9 + noise(vec2(p.x * 0.006, uv.y * 1.3 - t * 0.04)) * 5.0;
  float fold = sin(ph) * 0.6 + sin(ph * 1.7 + 1.0) * 0.4, slope = cos(ph) * 0.6 + cos(ph * 1.7 + 1.0) * 0.68;
  float slub = noise(vec2(p.x * 1.1, p.y * 0.03)) + noise(vec2(p.x * 0.03, p.y * 1.1)) - 1.0 + (fbm(p * 0.007) - 0.5) * 1.1;
  // each thread drinks a little higher or lower than the next
  float creep = (fbm(vec2(p.x * 0.03, p.y * 0.012)) - 0.5) * 26.0 + (noise(vec2(p.x * 0.55, p.y * 0.02)) - 0.5) * 5.0;
  float line = size.y * (0.83 - 0.58 * level) - p.y + creep;       // < 0: under the water line
  float in1 = 1.0 - smoothstep(-3.0, 5.0, line);
  float deep = 1.0 - smoothstep(-size.y * 0.3, 0.0, line);
  float rim = exp(-pow((line + 1.0) / 5.0, 2.0));                  // where the water stood, the dye is darkest
  float old = exp(-pow((line - 17.0) / 3.5, 2.0)) * 0.3;
  float pad = smoothstep(size.y * 0.86 - 2.0, size.y * 0.86 + 3.0, p.y + (noise(vec2(p.x * 0.05, 3.0)) - 0.5) * 5.0);
  vec3 linen = mix(vec3(0.9, 0.86, 0.79), cb, 0.22);
  vec3 dye = mix(linen, ca, clamp(in1 * (0.7 + 0.2 * deep) + rim * 0.3 + old + pad * 0.5, 0.0, 1.0));
  float density = 1.0 + fold * 0.34 + slub * 0.22 + rim * 0.3 + pad * 0.75;
  vec3 c = pow(max(dye, vec3(0.012)), vec3(max(density, 0.2)));
  // at night the lamp is behind the wet part, and the dry linen above it stays in the dark
  float night = (0.16 + 0.1 * exp(-max(line, 0.0) / 60.0) + in1 * (0.55 + 0.5 * lit) * (0.75 + 0.45 * exp(-pow((uv.y - 0.72) / 0.22, 2.0)))) * (1.0 + pad * 0.35);
  float lamp = mix(night, 1.02, day);
  c = c * lamp + slope * 0.022;
  float a = 0.94 * smoothstep(0.0, 1.5, size.y - p.y);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0) * a, a);
}

void main() {
  vec2 size = box.zw;
  if (kind > 2.5) { tideCloth(size); return; }
  if (kind > 1.5) {                         // the light it throws on the floor
    float x = (uv.x - 0.5) * 2.0;
    float w = 0.42 + 0.5 * uv.y;
    float shape = exp(-pow(x / w, 2.0) * 3.2) * pow(1.0 - uv.y, 1.6) * smoothstep(0.0, 0.16, uv.y);
    float streak = 0.72 + 0.5 * noise(vec2(x * 7.0 / w + seed, uv.y * 1.2 + t * 0.05 * wind));
    float k = shape * streak * lit;
    vec3 c = mix(mix(ca, cc, 0.6), cb, 0.35);
    gl_FragColor = mix(vec4(c * k * 0.55, 0.0), vec4(c, 1.0) * k * 0.42, day);
    return;
  }
  if (kind > 0.5) {                         // the glow of the open cloth on the wall around it
    vec2 q = (uv - 0.5) * 2.0;
    float k = pow(max(0.0, 1.0 - dot(q, q)), 2.0) * lit;
    vec3 c = mix(mix(ca, cc, 0.5), cb, 0.25);
    gl_FragColor = mix(vec4(c * k * 0.3, 0.0), vec4(c, 1.0) * k * 0.3, day);
    return;
  }
  vec2 p = vec2((uv.x - 0.5) * size.x, uv.y * size.y);
  float v = uv.y;

  // folds: they gather when the cloth is narrow and flatten when it opens
  float amp = mix(0.62, 0.36, open);
  float ph = p.x * mix(0.1, 0.05, open) + sin(v * 2.4 + seed) * 1.2 + noise(vec2(p.x * 0.012 + seed, v * 1.6 - t * 0.05 * wind)) * 3.4 + air.x * 0.045;
  float fold = sin(ph) * 0.65 + sin(ph * 1.83 + seed * 1.7) * 0.35;
  float slope = cos(ph) * 0.65 + cos(ph * 1.83 + seed * 1.7) * 0.64;

  float warm;
  float m = 0.0;
  vec3 clear = cb, dye;
  if (pattern > 12.5 && pattern < 13.5) dye = reentryDye(p, size, m);
  else {
    m = motif(p, size, warm);
    clear = mix(cb, cw, warm);
    dye = mix(mix(ca, cc, smoothstep(0.05, 1.0, v)), clear, m);
  }
  if (picAt.z > 0.0) {                      // the mood's picture, painted on: it takes the folds and the threads with it
    vec2 b = vec2(50.0, 30.0) + (p + (vec2(noise(p * 0.3), noise(p * 0.3 + 5.0)) - 0.5) * 1.3 - vec2(0.0, picAt.x)) / picAt.y;
    if (b.x > 0.0 && b.x < 100.0 && b.y > 0.0 && b.y < 60.0) {
      vec4 paint = texture2D(pic, b / vec2(100.0, 60.0));
      paint *= smoothstep(0.0, 2.5, min(b.x, 100.0 - b.x)) * max(smoothstep(0.0, 15.0, 60.0 - b.y), picAt.z - 1.0);   // no hard end to a glow
      dye = dye * (1.0 - paint.a) + paint.rgb;
      m = max(m * (1.0 - paint.a), paint.a * 0.55 * dot(paint.rgb, vec3(0.33)));
      clear = mix(clear, paint.rgb / max(paint.a, 0.01), paint.a);
    }
  }
  // linen: thick and thin threads both ways
  float slub = noise(vec2(p.x * 1.1, p.y * 0.03 + seed)) + noise(vec2(p.x * 0.03 + seed, p.y * 1.1)) - 1.0;
  slub += (fbm(p * 0.006 + seed * 3.0) - 0.5) * 1.1;                // and the dye never takes quite evenly

  float hem = smoothstep(size.y - 13.0, size.y - 11.5, p.y);
  float side = smoothstep(5.0, 3.5, size.x * 0.5 - abs(p.x));
  float density = 1.0 + fold * amp + hem * 0.55 + side * 0.35 + slub * 0.2;
  density += pattern > 6.5 && pattern < 7.5 ? fold * 0.5 : 0.0;
  vec3 through = pow(max(dye, vec3(0.012)), vec3(max(density, 0.15)));

  // where the light behind it stands
  float lampY = 0.6;
  float lamp = 0.42 + 0.75 * exp(-pow((v - lampY) / 0.42, 2.0));
  float power = mix(mix(0.5, 1.22, lit), mix(0.95, 1.16, lit), day);
  lamp = mix(lamp, 0.86 + 0.16 * lamp, day);
  // a wave: the side that turns to the lamp is brighter, and the light runs down with it
  float tilt = clamp(air.z * 1.5 + air.w * 0.9, -0.42, 0.55);
  lamp *= 1.0 + tilt * mix(0.85, 0.42, day);
  vec3 c = through * lamp * power;
  c += (slope * 0.03 + max(tilt, 0.0) * 0.07 + 0.012) * mix(vec3(1.0), dye, 0.5) * (0.6 + 0.6 * lit);
  c += pow(max(m, 0.0), 2.0) * clear * 0.16 * lit * (1.0 - day);
  c = c / (1.0 + max(c - 0.82, 0.0) * 0.55);

  float a = mix(0.93, 0.9, day);
  if (pattern > 6.5 && pattern < 7.5) a = mix(0.36, 0.86, clamp(density * 0.8 - 0.35, 0.0, 1.0)) * (1.0 - 0.4 * m);
  // edges, and the slit of a doorway cloth
  float e = min(size.x * 0.5 - abs(p.x), size.y - p.y);
  a *= smoothstep(0.0, 1.4, e);
  if (pattern > 7.5 && pattern < 8.5) {
    float gap = smoothstep(0.42, 1.0, v) * (1.6 + slit) + 0.4;
    a *= mix(1.0, smoothstep(gap - 0.8, gap + 0.8, abs(p.x)), step(0.42, v));
  }
  gl_FragColor = vec4(clamp(c, 0.0, 1.0) * a, a);
}`;


class Cloths {
  /** Throws when there is no WebGL. */
  constructor(canvas, columns = SHEET.NX) {
    this.canvas = canvas;
    this.columns = columns;
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    this.setup();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.setup(); });
  }

  setup() {
    const { gl } = this;
    const shader = (type, text) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, CLOTH_VERTEX));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, CLOTH_FRAGMENT));
    gl.linkProgram(p);
    gl.useProgram(p);
    this.at = Object.fromEntries(['res', 'box', 't', 'wind', 'seed', 'kind', 'pattern', 'lit', 'open', 'day', 'ca', 'cb', 'cc', 'cw', 'pic', 'picAt', 'tide', 'slit'].map((n) => [n, gl.getUniformLocation(p, n)]));
    const NX = this.columns, NY = SHEET.NY, points = [], order = [];
    for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) points.push(x / NX, y / NY);
    for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) { const i = y * (NX + 1) + x; order.push(i, i + 1, i + NX + 1, i + 1, i + NX + 2, i + NX + 1); }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(order), gl.STATIC_DRAW);
    this.count = order.length;
    const a = gl.getAttribLocation(p, 'a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    this.bend = gl.getAttribLocation(p, 'bend');
    this.bent = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bent);
    gl.bufferData(gl.ARRAY_BUFFER, (NX + 1) * (NY + 1) * 16, gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(this.bend, 4, gl.FLOAT, false, 0, 0);
    this.textures = new Map();
    this.none = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  texture() {
    const { gl } = this, x = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, x);
    for (const [k, v] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v]);
    return x;
  }

  /** The picture on a cloth has changed. */
  paint(canvas) {
    const { gl } = this;
    if (this.lost) return;
    if (!this.textures.has(canvas)) this.textures.set(canvas, this.texture());
    gl.bindTexture(gl.TEXTURE_2D, this.textures.get(canvas));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
  }

  begin(t, day) {
    const { gl, at } = this;
    if (this.lost || !this.w) return false;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(at.res, this.w, this.h);
    gl.uniform1f(at.t, t);
    gl.uniform1f(at.day, day);
    gl.uniform3f(at.picAt, 0, 1, 0);
    gl.bindTexture(gl.TEXTURE_2D, this.none);
    return true;
  }

  /** The long cloth over the whole canvas; look: {a, b} as [r, g, b] 0–1; tide: 49 heights, 0–1, from left to right. */
  drawTide(tide, look, lit, t, day) {
    const { gl, at } = this;
    if (!this.begin(t, day)) return;
    gl.disableVertexAttribArray(this.bend);
    gl.vertexAttrib4f(this.bend, 0, 0, 0, 0);
    gl.uniform4f(at.box, -8, 0, this.w + 16, this.h - 8);
    gl.uniform1f(at.kind, 3);
    gl.uniform1f(at.lit, lit);
    gl.uniform3fv(at.ca, look.a);
    gl.uniform3fv(at.cb, look.b);
    gl.uniform1fv(at.tide, tide);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
  }

  /**
   * @param {{x, y, w, h, look, seed, lit, open, floor, t, slit, bend: Float32Array, picture: {canvas, y, scale}|null}[]} list lit and open 0–1; t: its own clock; bend: Sheet.shape(); floor: how far its light reaches below it
   * @param {number} day 0: by lamplight, 1: by day
   */
  draw(list, day) {
    const { gl, at } = this;
    if (!this.begin(0, day)) return;
    gl.disableVertexAttribArray(this.bend);
    gl.vertexAttrib4f(this.bend, 0, 0, 0, 0);
    const one = (c, kind, x, y, w, h) => {
      gl.uniform4f(at.box, x, y, w, h);
      gl.uniform1f(at.kind, kind);
      gl.uniform1f(at.t, c.t);
      gl.uniform1f(at.slit, c.slit);
      gl.uniform1f(at.seed, c.seed);
      gl.uniform1f(at.wind, c.look.wind);
      gl.uniform1f(at.pattern, c.look.pattern);
      gl.uniform1f(at.lit, c.lit);
      gl.uniform1f(at.open, c.open);
      gl.uniform3fv(at.ca, hexRgb(c.look.a));
      gl.uniform3fv(at.cb, hexRgb(c.look.b));
      gl.uniform3fv(at.cc, hexRgb(c.look.c));
      gl.uniform3fv(at.cw, hexRgb(c.look.w || c.look.b));
      const tex = kind === 0 && c.picture && this.textures.get(c.picture.canvas);
      gl.uniform3f(at.picAt, tex ? c.picture.y : 0, tex ? c.picture.scale : 1, tex ? (c.picture.hem ? 2 : 1) : 0);
      if (tex) gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    };
    for (const c of list) if (c.open > 0.01) one({ ...c, lit: c.open * c.lit }, 1, c.x - c.w * 1.1, c.y - c.h * 0.2, c.w * 3.2, c.h * 1.5);
    for (const c of list) if (c.floor) one(c, 2, c.x - c.w * 0.45, c.y + c.h - 6, c.w * 1.9, c.floor);
    gl.enableVertexAttribArray(this.bend);
    for (const c of list) {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, c.bend);
      one(c, 0, c.x, c.y, c.w, c.h);
    }
  }
}
