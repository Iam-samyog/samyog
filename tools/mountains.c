/* Carves the two mountain ranges by simulating uplift, rivers, rockfall and rain,
   then writes what the page needs: public/land/<name>.bin (heights) and <name>.webp (surface maps).
   Run from the project root:
     clang -O3 -ffast-math -o /tmp/mountains tools/mountains.c -lm
     for n in pad summit; do (/tmp/mountains /tmp $n && cwebp -q 38 -m 6 /tmp/$n.pgm -o public/land/$n.webp && cp /tmp/$n.bin public/land/) & done; wait */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>

typedef struct { const char *name; int W, H; float w, d, cx, cz, high, sun[3], snow, snowSlope; int seed; } Land;
#define F(i) for (int i = 0; i < n; i++)
static float clampf(float v, float a, float b) { return v < a ? a : v > b ? b : v; }
static float S(float v, float a, float b) { float t = clampf((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
static uint32_t rs = 1;
static float rnd(void) { rs ^= rs << 13; rs ^= rs >> 17; rs ^= rs << 5; return (rs & 0xffffff) / 16777216.f; }
static int seed0;
static float hg(int x, int y, float fx, float fy) {
  uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + (uint32_t)seed0 * 2147483647u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16;
  float a = (h & 0xffff) / 65536.f * 6.28318f; return cosf(a) * fx + sinf(a) * fy;
}
static float noise(float x, float y) {
  int i = floorf(x), j = floorf(y); float u = x - i, v = y - j, a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10);
  float p = hg(i, j, u, v), q = hg(i + 1, j, u - 1, v), r = hg(i, j + 1, u, v - 1), s = hg(i + 1, j + 1, u - 1, v - 1);
  return 1.5f * ((p + (q - p) * a) * (1 - b) + (r + (s - r) * a) * b);
}
static float fbm(float x, float y, int o) { float a = .5f, s = 0; while (o--) { s += a * noise(x, y); float t = x; x = (.8f * x - .6f * y) * 2.03f + 9.1f; y = (.6f * t + .8f * y) * 2.03f - 4.7f; a *= .5f; } return s; }
static float ridged(float x, float y, int o) { float a = .5f, s = 0; while (o--) { float v = 1 - fabsf(noise(x, y)); s += a * v * v; float t = x; x = (.8f * x - .6f * y) * 2.03f + 9.1f; y = (.6f * t + .8f * y) * 2.03f - 4.7f; a *= .5f; } return s; }
static float bump(float x, float z, float a, float b, float rx, float rz) { float u = (x - a) / rx, v = (z - b) / rz; return expf(-u * u - v * v); }

/* How hard the ground is pushed up at each place. This is the only art direction. */
static float uplift(const Land *L, float x, float z) {
  float wx = x + 14 * fbm(x * .018f + 3, z * .018f, 4), wz = z + 14 * fbm(x * .018f, z * .018f + 8, 4);
  if (L->name[0] == 'p') {
    float away = fmaxf(S(-wz, 34, 78), S(fabsf(wx), 52, 105) * S(-wz, -30, 30));
    float u = .16f + 1.05f * bump(wx, wz, -66, -118, 32, 28) + .62f * bump(wx, wz, -36, -150, 30, 26) + .42f * bump(wx, wz, 14, -140, 26, 22)
      - .13f * bump(wx, wz, 72, -130, 30, 70) + .9f * bump(wx, wz, 136, -122, 28, 34) + .6f * bump(wx, wz, -140, -80, 40, 40) + .5f * bump(wx, wz, 175, -60, 40, 40);
    return away * u;
  }
  /* Everest behind Nuptse's wall, Lhotse to its right, lesser summits around them */
  return .1f + 1.0f * bump(wx, wz, -22, -12, 26, 24) + .74f * bump(wx, wz, 16, -2, 22, 18) + .5f * bump(wx, wz, -56, 22, 24, 16) + .4f * bump(wx, wz, 26, 50, 15, 13)
    + .5f * bump(wx, wz, 84, -30, 26, 26) + .56f * bump(wx, wz, -110, -34, 30, 26) + .45f * bump(wx, wz, 140, 0, 30, 30) + .4f * bump(wx, wz, -170, 10, 34, 30) + .4f * bump(wx, wz, 50, -80, 26, 14) + .4f * bump(wx, wz, -70, -84, 30, 14);
}

/* Where the rock is strong enough to stand as a steep pyramid */
static float strong(const Land *L, float x, float z) {
  if (L->name[0] == 'p') return bump(x, z, -66, -118, 20, 20) + .7f * bump(x, z, -34, -150, 16, 16) + .5f * bump(x, z, 14, -142, 14, 14) + .9f * bump(x, z, 134, -122, 20, 20);
  return bump(x, z, -22, -12, 20, 20) + .7f * bump(x, z, 18, -2, 14, 14) + .7f * bump(x, z, 26, 50, 12, 12) + .7f * bump(x, z, -110, -34, 16, 16) + .7f * bump(x, z, 84, -30, 16, 16) + .4f * bump(x, z, -56, 22, 14, 12);
}

static void make(const Land *L, const char *out) {
  seed0 = L->seed; rs = 7919 * L->seed;
  /* 1. Uplift against rivers cutting down, until the two balance */
  int w = L->W / 2, h = L->H / 2, n = w * h; float dx = L->w / w;
  float *hard = calloc(n, 4), *z = calloc(n, 4), *U = calloc(n, 4), *A = calloc(n, 4), *T = calloc(n, 4);
  int *rc = calloc(n, 4), *head = calloc(n, 4), *nx = calloc(n, 4), *st = calloc(n, 4);
  F(i) { float x = (i % w + .5f) * dx - L->w / 2 + L->cx, y = (i / w + .5f) * L->d / h - L->d / 2 + L->cz; U[i] = uplift(L, x, y); hard[i] = strong(L, x, y); z[i] = U[i] * .5f + (U[i] > .004f ? .15f * rnd() : 0) + .6f * U[i] * fbm(x * .06f, y * .06f, 5); }
  const int ox[8] = {1, 1, 0, -1, -1, -1, 0, 1}, oy[8] = {0, 1, 1, 1, 0, -1, -1, -1};
  for (int it = 0; it < 420; it++) {
    float peak = 1; F(i) peak = fmaxf(peak, z[i]);
    F(i) head[i] = -1;
    F(i) { int x = i % w, y = i / w; rc[i] = i; float best = 0; if (x && y && x < w - 1 && y < h - 1 && U[i] > .004f) for (int k = 0; k < 8; k++) { int j = i + ox[k] + oy[k] * w; float s = (z[i] - z[j]) / (k & 1 ? 1.4142f : 1); if (s > best) { best = s; rc[i] = j; } } }
    F(i) if (rc[i] != i) { nx[i] = head[rc[i]]; head[rc[i]] = i; }
    int m = 0; F(i) if (rc[i] == i) { int q = m; st[m++] = i; while (q < m) { for (int c = head[st[q]]; c >= 0; c = nx[c]) st[m++] = c; q++; } }
    F(i) A[i] = dx * dx; for (int q = m - 1; q >= 0; q--) if (rc[st[q]] != st[q]) A[rc[st[q]]] += A[st[q]];
    for (int q = 0; q < m; q++) { int i = st[q], j = rc[i]; if (i == j) { int ex = i % w, ey = i / w; if (U[i] > .004f && ex && ey && ex < w - 1 && ey < h - 1) z[i] += U[i] * .12f; continue; }
      float d = (i % w != j % w && i / w != j / w) ? dx * 1.4142f : dx, f = .085f * powf(A[i], .46f) * (.06f + .94f * S(A[i], 3, 26)) / d; /* small basins shed rock, not water */ z[i] = (z[i] + U[i] * .12f + f * z[j]) / (1 + f); }
    /* Rockfall: nothing stands steeper than its strength allows */
    for (int q = 0; q < m; q++) { int i = st[q], j = rc[i]; if (i == j) continue; float d = (i % w != j % w && i / w != j / w) ? dx * 1.4142f : dx, lim = z[j] + d * peak / L->high * (1.12f + 1.0f * hard[i] + .45f * noise(i % w * .045f, i / w * .045f) + .3f * noise(i % w * .16f, i / w * .16f)); if (z[i] > lim) z[i] = lim; }
    memcpy(T, z, n * 4);
    for (int y = 1; y < h - 1; y++) for (int x = 1; x < w - 1; x++) { int i = y * w + x; z[i] += .02f * (T[i - 1] + T[i + 1] + T[i - w] + T[i + w] - 4 * T[i]); }
  }
  float top = 0; F(i) top = fmaxf(top, z[i]); printf("%s raw top %.1f\n", L->name, top);

  /* 2. Double the resolution and add broken rock to the steep faces */
  int W = L->W, H = L->H; n = W * H; float D = L->w / W;
  float *g = calloc(n, 4), *b = calloc(n, 4), *flow = calloc(n, 4);
#define ZC(x, y) z[(int)clampf(y, 0, h - 1) * w + (int)clampf(x, 0, w - 1)]
  F(i) { float u = (i % W + .5f) / 2 - .5f, v = (i / W + .5f) / 2 - .5f; int x = floorf(u), y = floorf(v); u -= x; v -= y; float r = 0;
    float cu[4] = {(1-u)*(1-u)*(1-u)/6, (3*u*u*u-6*u*u+4)/6, (-3*u*u*u+3*u*u+3*u+1)/6, u*u*u/6}, cv[4] = {(1-v)*(1-v)*(1-v)/6, (3*v*v*v-6*v*v+4)/6, (-3*v*v*v+3*v*v+3*v+1)/6, v*v*v/6};
    for (int a = 0; a < 4; a++) for (int c = 0; c < 4; c++) r += cv[a] * cu[c] * ZC(x + c - 1, y + a - 1);
    g[i] = r * L->high / top; }
#define G(x, y) g[(int)clampf(y, 0, H - 1) * W + (int)clampf(x, 0, W - 1)]
  F(i) { int x = i % W, y = i / W; float sx = (G(x + 2, y) - G(x - 2, y)) / (4 * D), sy = (G(x, y + 2) - G(x, y - 2)) / (4 * D), sl = sqrtf(sx * sx + sy * sy), px = x * D, py = y * D;
    float rough = S(sl, .35f, 1.3f);
    b[i] = g[i] + rough * (1.3f * (ridged(px * .07f, py * .07f, 6) - .55f) + .3f * sinf(g[i] * 3.1f + 5 * fbm(px * .05f, py * .05f, 3)))
      + (1 - rough) * S(g[i], .5f, 5) * .5f * fbm(px * .2f, py * .2f, 4); }
  memcpy(g, b, n * 4);

  /* 3. Rain: droplets carry rock down the gullies and drop it as scree */
  F(i) g[i] /= D;
  for (int k = 0; k < 900000; k++) {
    float x = 2 + rnd() * (W - 5), y = 2 + rnd() * (H - 5), vx = 0, vy = 0, sp = 1, wa = 1, sed = 0;
    for (int s = 0; s < 70; s++) {
      int i = (int)y * W + (int)x; float u = x - (int)x, v = y - (int)y, a = g[i], c = g[i + 1], d = g[i + W], e = g[i + W + 1];
      float gx = (c - a) * (1 - v) + (e - d) * v, gy = (d - a) * (1 - u) + (e - c) * u, h0 = a * (1 - u) * (1 - v) + c * u * (1 - v) + d * (1 - u) * v + e * u * v;
      vx = vx * .1f - gx * .9f; vy = vy * .1f - gy * .9f; float l = sqrtf(vx * vx + vy * vy); if (l < 1e-5f) break; vx /= l; vy /= l; x += vx; y += vy;
      if (x < 2 || y < 2 || x > W - 3 || y > H - 3) break;
      int j = (int)y * W + (int)x; float U1 = x - (int)x, V1 = y - (int)y, h1 = g[j] * (1 - U1) * (1 - V1) + g[j + 1] * U1 * (1 - V1) + g[j + W] * (1 - U1) * V1 + g[j + W + 1] * U1 * V1, dh = h1 - h0;
      flow[i] += wa; float cap = fmaxf(-dh, .01f) * sp * wa * 1.1f;
      if (sed > cap || dh > 0) { float q = dh > 0 ? fminf(dh, sed) : (sed - cap) * .25f; sed -= q; g[i] += q * (1 - u) * (1 - v); g[i + 1] += q * u * (1 - v); g[i + W] += q * (1 - u) * v; g[i + W + 1] += q * u * v; }
      else { float q = fminf((cap - sed) * .12f, -dh * .5f); sed += q; for (int m = -1; m <= 1; m++) for (int o = -1; o <= 1; o++) g[i + m * W + o] -= q * (m || o ? .085f : .32f); }
      sp = sqrtf(fmaxf(.05f, fminf(9, sp * sp - dh))); wa *= .97f;
    }
  }
  F(i) g[i] *= D;

  /* 4. Surface maps, as six grey tiles: slope x, slope z, open sky, sunlight, snow, gullies */
  uint8_t *o = calloc(n * 6, 1); int AW = W * 2;
#define PUT(t, i, v) o[((t) / 2 * H + (i) / W) * AW + (t) % 2 * W + (i) % W] = clampf((v) * 255 + .5f, 0, 255)
  float sl = sqrtf(L->sun[0] * L->sun[0] + L->sun[2] * L->sun[2]), sx = L->sun[0] / sl, sz = L->sun[2] / sl, st1 = L->sun[1] / sl;
  float *snow = calloc(n, 4);
  F(i) {
    int x = i % W, y = i / W; float px = x * D, py = y * D;
    float ax = -(G(x + 1, y) - G(x - 1, y)) / (2 * D), az = -(G(x, y + 1) - G(x, y - 1)) / (2 * D), l = sqrtf(ax * ax + az * az + 1);
    PUT(0, i, ax / l * .5f + .5f); PUT(1, i, az / l * .5f + .5f);
    float sky = 0; for (int k = 0; k < 14; k++) { float a = k * 6.28318f / 14, m = 0; for (float t = 1.5f; t < 90; t *= 1.55f) m = fmaxf(m, (G(x + cosf(a) * t, y + sinf(a) * t) - g[i]) / (t * D)); sky += 1 - m / sqrtf(1 + m * m); }
    PUT(2, i, sky / 14);
    float lit = 1; for (float t = 2; t * D < 150 && lit > 0; t += 1 + t * .02f) { float qx = x + sx * t, qy = y + sz * t; if (qx < 0 || qy < 0 || qx > W - 1 || qy > H - 1) break; lit = fminf(lit, .5f + (g[i] + st1 * t * D - G(qx, qy)) / (.14f * t * D + .5f)); }
    PUT(3, i, lit);
    float bx = (G(x + 4, y) - G(x - 4, y)) / (8 * D), bz = (G(x, y + 4) - G(x, y - 4)) / (8 * D);
    float ny = .7f / sqrtf(bx * bx + bz * bz + 1) + .3f / l, wob = fbm(px * .06f, py * .06f, 5), fine = fbm(px * .7f, py * .7f, 4);
    float B = 0; for (int k = 0; k < 8; k++) B += G(x + ox[k] * 3, y + oy[k] * 3) / 8; float hollow = clampf((B - g[i]) * 1.4f, -.5f, .8f);
    snow[i] = S(g[i] + wob * 16 + hollow * 9, L->snow - 4, L->snow + 5) * S(ny + hollow * .12f + fine * .1f + wob * .3f + S(g[i], L->snow, L->high) * .08f, L->snowSlope - .1f, L->snowSlope + .1f);
    PUT(4, i, snow[i]);
    PUT(5, i, clampf(logf(1 + flow[i]) / 6, 0, 1));
  }
  char p[256]; snprintf(p, 256, "%s/%s.pgm", out, L->name); FILE *f = fopen(p, "wb"); fprintf(f, "P5\n%d %d\n255\n", AW, H * 3); fwrite(o, 1, n * 6, f); fclose(f);
  /* 5. Heights at the mesh's own corners, in 1/500ths of a unit */
  int MW = 512, MH = L->H / 3; snprintf(p, 256, "%s/%s.bin", out, L->name); f = fopen(p, "wb"); float mn = 1e9, mx = -1e9;
  for (int y = 0; y < MH; y++) for (int x = 0; x < MW; x++) { float u = x / (MW - 1.f) * (W - 1), v = y / (MH - 1.f) * (H - 1), s = 0; for (int a = 0; a < 2; a++) for (int c = 0; c < 2; c++) s += (a ? v - floorf(v) : 1 - v + floorf(v)) * (c ? u - floorf(u) : 1 - u + floorf(u)) * G(floorf(u) + c, floorf(v) + a);
    mn = fminf(mn, s); mx = fmaxf(mx, s); uint16_t q = clampf((s + 10) * 500, 0, 65535); fwrite(&q, 2, 1, f); }
  fclose(f); printf("%s mesh %dx%d heights %.1f..%.1f\n", L->name, MW, MH, mn, mx);
}

int main(int c, char **v) {
  Land a = {"pad", 1536, 768, 460, 230, 0, -80, 54, {-.75f, .8f, .42f}, 9, .6f, 5};
  Land b = {"summit", 1536, 624, 520, 210, 0, 0, 66, {-.75f, .42f, .55f}, -20, .51f, 23};
  make(c > 2 && v[2][0] == 's' ? &b : &a, c > 1 ? v[1] : ".");
}
