import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLSL_NOISE, V, rng } from './util';

// Heights along the rocket, engine bells at 0
const CORE = { r: 0.74, from: 1.15, to: 7.9 };
const SIDE = { r: 0.5, from: 1.05, to: 5.0, x: 1.31 };
const FAIR = { r: 0.92, from: 7.9, to: 11.3 };
const TAU = Math.PI * 2;

// Paint, relief and gloss for one skin, drawn together so that they line up.
// `u` runs 0..1 around the body and `y` is height in rocket units.
function skin(W, H, part, k, draw) {
  const layer = (bg) => {
    const c = document.createElement('canvas');
    c.width = W * k; c.height = H * k;
    const x = c.getContext('2d');
    x.scale(k, k);
    x.fillStyle = bg;
    x.fillRect(0, 0, W, H);
    return x;
  };
  const paint = layer('#e4e3df'), relief = layer('#808080'), rough = layer('#5c5c5c');
  const Y = (y) => (1 - (y - part.from) / (part.to - part.from)) * H;
  const ux = W / (TAU * part.r), uy = H / (part.to - part.from);
  draw({ paint, relief, rough, W, H, Y, ux, uy });
  const tex = (x, srgb) => {
    const t = new THREE.CanvasTexture(x.canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.wrapS = THREE.RepeatWrapping;
    return t;
  };
  return new THREE.MeshPhysicalMaterial({
    map: tex(paint, true), bumpMap: tex(relief), bumpScale: 1.6, roughnessMap: tex(rough), roughness: 1, metalness: 0.05, clearcoat: 0.25, clearcoatRoughness: 0.35,
  });
}

// Barrel sections: ring welds, a seam per barrel, a faint change of tone, and fasteners at the frames
function barrels({ paint, relief, W, Y, uy }, ys, r) {
  for (let i = 0; i < ys.length - 1; i++) {
    const top = Y(ys[i + 1]), h = Y(ys[i]) - top;
    paint.fillStyle = r() < 0.5 ? `rgba(60,66,80,${0.02 + r() * 0.05})` : `rgba(255,250,238,${r() * 0.12})`;
    paint.fillRect(0, top, W, h);
    paint.fillStyle = 'rgba(38,42,52,.38)';
    paint.fillRect(0, top - 1, W, 2);
    relief.fillStyle = '#b0b0b0'; relief.fillRect(0, top - 5, W, 10);
    relief.fillStyle = '#4c4c4c'; relief.fillRect(0, top - 1.5, W, 3);
    const seam = r() * W;
    paint.fillStyle = 'rgba(38,42,52,.22)'; paint.fillRect(seam, top, 1.5, h);
    relief.fillStyle = '#a4a4a4'; relief.fillRect(seam - 2, top, 5, h);
    for (let x = 6; x < W; x += 15) {
      relief.fillStyle = '#c8c8c8'; relief.fillRect(x, top + uy * 0.035, 4, 4);
      paint.fillStyle = 'rgba(40,44,54,.3)'; paint.fillRect(x, top + uy * 0.035, 3, 3);
    }
  }
}

// Soot climbs from the engines and streaks upward past every edge.
function soot({ paint, rough, W, H, uy }, r, tall, dark) {
  for (const [x, c, a] of [[paint, '24,20,18', dark], [rough, '225,225,225', 0.85]]) {
    const g = x.createLinearGradient(0, H, 0, H - tall * uy);
    g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(0.35, `rgba(${c},${a * 0.5})`); g.addColorStop(1, `rgba(${c},0)`);
    x.fillStyle = g; x.fillRect(0, H - tall * uy, W, tall * uy);
  }
  for (let i = 0; i < 320; i++) {
    const h = (0.3 + Math.pow(r(), 2) * tall * 1.2) * uy, x = r() * W, w = 3 + r() * 16;
    const g = paint.createLinearGradient(0, H, 0, H - h);
    g.addColorStop(0, `rgba(26,21,18,${r() * 0.34})`); g.addColorStop(1, 'rgba(26,21,18,0)');
    paint.fillStyle = g; paint.fillRect(x, H - h, w, h);
  }
}

function grime({ paint, W, H }, r, n) {
  for (let i = 0; i < n; i++) {
    const x = r() * W, y = r() * H, h = 40 + r() * 340;
    const g = paint.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, `rgba(72,62,54,${r() * 0.17})`); g.addColorStop(1, 'rgba(72,62,54,0)');
    paint.fillStyle = g; paint.fillRect(x, y, 1 + r() * 5, h);
  }
}

// Ice on the skin of the cold oxygen tank
function frost({ paint, rough, relief, W, Y, uy }, r, from, to) {
  for (let i = 0; i < 1500; i++) {
    const y = from + (to - from) * (0.5 + (r() + r() + r() - 1.5) * 0.36);
    const x = r() * W, s = 6 + r() * 34, a = 0.05 + r() * 0.13;
    for (const [c, col] of [[paint, '250,253,255'], [rough, '245,245,245'], [relief, '190,190,190']]) {
      c.fillStyle = `rgba(${col},${a})`;
      c.beginPath(); c.ellipse(x, Y(y), s, s * (0.5 + r() * 1.6) * (uy / 460), 0, 0, 7); c.fill();
    }
  }
}

const upText = (x, text, px, py, size, sx = 1) => {
  x.save(); x.translate(px, py); x.scale(sx, 1); x.rotate(-Math.PI / 2);
  x.font = `800 ${size}px Figtree, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 0, 0); x.restore();
};

function coreSkin(k) {
  return skin(2048, 3072, CORE, k, (c) => {
    const { paint, relief, rough, W, Y, ux, uy } = c;
    const r = rng(6);
    barrels(c, [1.15, 1.7, 2.35, 3.0, 3.65, 4.3, 4.95, 5.6, 5.9, 6.8, 7.3, 7.9], r);
    grime(c, r, 380);
    frost(c, r, 3.7, 5.6);
    frost(c, r, 6.85, 7.8);
    // Interstage: bare carbon fibre with stiffening ribs
    const top = Y(6.8), h = Y(5.9) - top;
    paint.fillStyle = '#1b1c20'; paint.fillRect(0, top, W, h);
    rough.fillStyle = '#747474'; rough.fillRect(0, top, W, h);
    for (let x = 0; x < W; x += 32) {
      relief.fillStyle = '#b4b4b4'; relief.fillRect(x, top + 26, 9, h - 52);
      paint.fillStyle = 'rgba(255,255,255,.05)'; paint.fillRect(x, top + 26, 9, h - 52);
    }
    paint.fillStyle = '#b3261a'; paint.fillRect(0, Y(6.98), W, uy * 0.13);
    paint.fillStyle = '#b3261a'; paint.fillRect(0, Y(5.86), W, uy * 0.1);
    // Markings
    paint.fillStyle = '#15171c';
    for (const u of [0.035, 0.535]) upText(paint, 'SAMYOG', u * W, Y(4.2), 0.58 * ux);
    paint.fillStyle = 'rgba(21,23,28,.8)';
    for (const u of [0.13, 0.9, 0.63, 0.4]) {
      upText(paint, 'SM-01', u * W, Y(5.35), 0.1 * ux);
      upText(paint, 'LOX', u * W, Y(4.55), 0.075 * ux);
      upText(paint, 'RP-1', u * W, Y(2.6), 0.075 * ux);
    }
    // Access hatches
    for (const [u, y] of [[0.11, 5.05], [0.92, 2.9], [0.6, 5.05], [0.14, 7.45], [0.93, 7.1]]) {
      const w = 0.2 * ux, hh = 0.26 * uy;
      relief.strokeStyle = '#3c3c3c'; relief.lineWidth = 4; relief.strokeRect(u * W, Y(y), w, hh);
      paint.strokeStyle = 'rgba(38,42,52,.5)'; paint.lineWidth = 2; paint.strokeRect(u * W, Y(y), w, hh);
    }
    soot(c, r, 2.6, 0.72);
  });
}

function sideSkin(k) {
  return skin(1024, 2048, SIDE, k, (c) => {
    const { paint, W, Y, uy } = c;
    const r = rng(21);
    barrels(c, [1.05, 1.6, 2.2, 2.8, 3.4, 4.0, 4.6, 5.0], r);
    grime(c, r, 240);
    frost(c, r, 3.1, 4.7);
    paint.fillStyle = '#b3261a'; paint.fillRect(0, Y(4.86), W, uy * 0.1);
    paint.fillStyle = '#15171c';
    soot(c, r, 2.4, 0.8);
  });
}

function fairingSkin(k) {
  return skin(2048, 1280, FAIR, k, (c) => {
    const { paint, relief, W, H, Y, uy } = c;
    const r = rng(33);
    barrels(c, [7.9, 8.16, 9.3, 10.2], r);
    grime(c, r, 160);
    // The two halves split along this seam to release the payload
    for (const u of [0.2, 0.7]) {
      paint.fillStyle = 'rgba(30,33,42,.6)'; paint.fillRect(u * W, 0, 3, H);
      relief.fillStyle = '#d0d0d0'; relief.fillRect(u * W - 12, 0, 27, H);
      relief.fillStyle = '#303030'; relief.fillRect(u * W - 1, 0, 5, H);
      for (let y = 10; y < H; y += 26) { paint.fillStyle = 'rgba(40,44,54,.4)'; paint.fillRect(u * W - 9, y, 4, 4); paint.fillRect(u * W + 9, y, 4, 4); }
    }
    for (let i = 0; i < 24; i++) {
      paint.fillStyle = '#1a1c22'; paint.beginPath(); paint.arc((i + 0.5) / 24 * W, Y(8.28), 7, 0, 7); paint.fill();
    }
    paint.fillStyle = '#b3261a'; paint.fillRect(0, Y(9.34), W, uy * 0.07);
  });
}

const flameU = { uT: { value: 0 }, uP: { value: 0 }, uAir: { value: 1 } };
const makeFlame = (r, len, gain, hot) => {
  const pts = Array.from({ length: 48 }, (_, i) => {
    const k = i / 47;
    return new THREE.Vector2(r * (0.72 + Math.sin(Math.min(1, k * 2.6) * 1.57) * 0.4) * Math.pow(1 - k, 0.7) + 0.001, -k * len);
  });
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { ...flameU, uG: { value: gain }, uHot: { value: new THREE.Color(hot) } },
    // Without air pressing on it, the plume spreads wide.
    vertexShader: 'varying vec3 vN,vW,vL; varying float vK; uniform float uAir; void main(){ vK=uv.y; vL=position; vec3 p=position; p.xz*=1.+(1.-uAir)*vK*2.6; vec4 w=modelMatrix*vec4(p,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 vN,vW,vL; varying float vK; uniform float uT,uP,uG,uAir; uniform vec3 uHot; ${GLSL_NOISE}
      void main(){ float f=pow(abs(dot(normalize(vN),normalize(cameraPosition-vW))),1.7);
        float n=.75+.9*gn(vec3(vL.x*3.2,vL.y*1.2+uT*19.,vL.z*3.2)); float dia=1.+.8*uAir*pow(.5+.5*sin(vK*62.),3.)*exp(-vK*3.5);
        float i=f*n*dia*pow(1.-vK,1.35)*smoothstep(0.,.02,vK)*mix(.62,1.,uAir);
        vec3 c=mix(vec3(1.,.93,.8),uHot,smoothstep(0.,.45,vK)); gl_FragColor=vec4(c*i*uG*uP,1.); }`,
  }));
  m.frustumCulled = false;
  return m;
};

export function makeRocket(small) {
  const g = new THREE.Group();
  // One mesh per material keeps all this detail cheap to draw
  const parts = new Map();
  const add = (geo, mat, x = 0, y = 0, z = 0) => {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    parts.set(mat, [...(parts.get(mat) || []), flat.translate(x, y, z)]);
  };
  // Place something built at the origin, facing +z, on the surface of a body
  const stick = (geo, mat, a, r, y, x = 0) => add(geo.translate(0, 0, r).rotateY(a), mat, x, y, 0);
  const k = small ? 0.5 : 1;
  const lathe = (list, n = 96) => new THREE.LatheGeometry(list.map(([r, y]) => new THREE.Vector2(r, y)), n);
  const tube = (part, n = 40) => Array.from({ length: n }, (_, i) => [part.r, part.from + (i / (n - 1)) * (part.to - part.from)]);

  const red = new THREE.MeshPhysicalMaterial({ color: '#9e1b11', roughness: 0.36, metalness: 0.1, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  const white = new THREE.MeshStandardMaterial({ color: '#cfcdc8', roughness: 0.45, metalness: 0.1 });
  const steel = new THREE.MeshStandardMaterial({ color: '#8f949c', roughness: 0.34, metalness: 1 });
  const carbon = new THREE.MeshStandardMaterial({ color: '#1d1e22', roughness: 0.48, metalness: 0.25 });
  const burnt = new THREE.MeshStandardMaterial({ color: '#34302d', roughness: 0.7, metalness: 0.6 });
  const bellMat = new THREE.MeshStandardMaterial({ color: '#77695f', roughness: 0.32, metalness: 1, side: THREE.DoubleSide, emissive: '#ff4a12', emissiveIntensity: 0 });

  // Core stage and fairing
  const core = coreSkin(k);
  add(lathe(tube(CORE)), core);
  const fair = Array.from({ length: 80 }, (_, i) => {
    const y = FAIR.from + (i / 79) * (FAIR.to - FAIR.from);
    const boat = CORE.r + (FAIR.r - CORE.r) * THREE.MathUtils.smoothstep(y, 7.9, 8.16);
    const q = Math.max(0, (y - 9.3) / (FAIR.to - 9.3));
    return [boat * Math.sqrt(Math.max(0, 1 - Math.pow(q, 1.9))) * (1 - 0.06 * q) + 0.001, y];
  });
  add(lathe(fair), fairingSkin(k));
  for (const [y, mat, s] of [[5.9, steel, 0.024], [6.8, steel, 0.024], [7.88, carbon, 0.03], [1.16, burnt, 0.04]]) add(new THREE.TorusGeometry(CORE.r, s, 10, 96).rotateX(Math.PI / 2), mat, 0, y);

  // Engine bells, plumbing and the plate that carries them
  const bell = Array.from({ length: 22 }, (_, i) => [0.07 + Math.pow(i / 21, 0.58) * 0.13, -(i / 21) * 0.52]);
  const engine = (x, z, s) => {
    add(lathe(bell, 28).scale(s, s * 1.1, s), bellMat, x, 0.72, z);
    for (const q of [0.35, 0.62, 0.86]) add(new THREE.TorusGeometry((0.075 + Math.pow(q, 0.58) * 0.13) * s, 0.009, 6, 28).rotateX(Math.PI / 2), steel, x, 0.72 - q * 0.57 * s, z);
    add(new THREE.CylinderGeometry(0.06 * s, 0.085 * s, 0.26, 14), steel, x, 0.82, z);
    add(new THREE.CylinderGeometry(0.022, 0.026, 0.5, 8), burnt, x + 0.12 * s, 0.62, z + 0.05);
  };
  add(lathe([[0.001, 0.86], [CORE.r - 0.05, 0.86], [CORE.r + 0.015, 0.93], [CORE.r + 0.015, 1.16]], 64), burnt);
  for (let i = 0; i < 9; i++) {
    const a = (i / 8) * TAU, d = i === 8 ? 0 : 0.49;
    engine(Math.cos(a) * d, Math.sin(a) * d, 0.93);
  }

  // Side boosters
  const side = sideSkin(k);
  for (const s of [-1, 1]) {
    const x = s * SIDE.x;
    add(lathe(tube(SIDE), 72), side, x);
    const cap = Array.from({ length: 36 }, (_, i) => {
      const q = i / 35;
      return [SIDE.r * Math.sqrt(Math.max(0, 1 - Math.pow(q, 1.8))) * (1 - 0.1 * q) + 0.001, SIDE.to + q * 1.2];
    });
    add(lathe(cap, 72), red, x);
    add(new THREE.TorusGeometry(SIDE.r, 0.022, 10, 72).rotateX(Math.PI / 2), steel, x, SIDE.to);
    add(lathe([[0.001, 0.82], [SIDE.r - 0.03, 0.82], [SIDE.r + 0.02, 0.88], [SIDE.r + 0.02, 1.07]], 48), burnt, x);
    for (let i = 0; i < 5; i++) {
      const a = (i / 4) * TAU + 0.785, d = i === 4 ? 0 : 0.3;
      engine(x + Math.cos(a) * d, Math.sin(a) * d, 0.86);
    }
    // Struts that hold it to the core, and the cable run down its outside
    for (const y of [1.55, 4.75]) for (const z of [-0.24, 0, 0.24]) add(new THREE.CylinderGeometry(0.035, 0.035, 0.34, 10).rotateZ(Math.PI / 2 + (z ? 0 : 0.5)), steel, s * 0.77, y + (z ? 0 : 0.14), z);
    for (const y of [1.55, 4.75]) stick(new THREE.BoxGeometry(0.62, 0.12, 0.07), carbon, -s * Math.PI / 2, SIDE.r - 0.02, y, x);
    stick(new THREE.CapsuleGeometry(0.045, 3.3, 4, 10), white, 0.75 * s, SIDE.r, 3, x);
    for (let y = 1.6; y < 4.7; y += 0.5) stick(new THREE.BoxGeometry(0.14, 0.05, 0.1), steel, 0.75 * s, SIDE.r, y, x);
    // Steering fins at the tail
    const fin = new THREE.Shape([[0, 1.0], [0.5, 0.3], [0.5, 0], [0, 0.08]].map(([a, b]) => new THREE.Vector2(a, b)));
    for (const a of [-0.62, 0.62]) add(new THREE.ExtrudeGeometry(fin, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 2 }).translate(SIDE.r - 0.03, 0, -0.015).rotateY(s > 0 ? a : Math.PI + a), carbon, x, 0.98);
  }

  // Cable raceways down the core
  for (const a of [0.62, Math.PI + 0.62]) {
    stick(new THREE.CapsuleGeometry(0.055, 4.3, 4, 12), white, a, CORE.r, 3.6);
    for (let y = 1.6; y < 5.8; y += 0.45) stick(new THREE.BoxGeometry(0.17, 0.05, 0.12), steel, a, CORE.r, y);
    stick(new THREE.CapsuleGeometry(0.04, 0.75, 4, 10), white, a, CORE.r, 7.35);
  }
  // Folded landing legs
  const leg = new THREE.Shape([[-0.2, 0], [0.2, 0], [0.13, 1.5], [0.05, 1.85], [-0.05, 1.85], [-0.13, 1.5]].map(([a, b]) => new THREE.Vector2(a, b)));
  for (const a of [-0.5, Math.PI - 0.5]) {
    stick(new THREE.ExtrudeGeometry(leg, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3 }), carbon, a, CORE.r - 0.05, 1.05);
    stick(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 10), steel, a, CORE.r + 0.1, 1.85);
  }
  // Grid fins, folded flat against the interstage
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.33, r = CORE.r + 0.07;
    for (let q = -3; q <= 3; q++) {
      stick(new THREE.BoxGeometry(0.014, 0.62, 0.07).translate(q * 0.075, 0, 0), steel, a, r, 6.36);
      stick(new THREE.BoxGeometry(0.46, 0.014, 0.07).translate(0, q * 0.1, 0), steel, a, r, 6.36);
    }
    stick(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 14).rotateX(Math.PI / 2), steel, a, CORE.r, 5.99);
  }
  // Thruster pods and a camera housing
  for (const a of [-0.35, Math.PI - 0.35]) {
    stick(new THREE.BoxGeometry(0.2, 0.26, 0.1), white, a, CORE.r + 0.02, 7.5);
    for (const y of [-0.06, 0.06]) stick(new THREE.CylinderGeometry(0.03, 0.018, 0.06, 12).rotateX(Math.PI / 2), burnt, a, CORE.r + 0.09, 7.5 + y);
    stick(new THREE.CapsuleGeometry(0.05, 0.16, 4, 10), white, a + 0.45, CORE.r, 5.7);
  }

  for (const [mat, list] of parts) {
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }

  const fire = new THREE.Group();
  for (const [x, s] of [[0, 1], [-SIDE.x, 0.72], [SIDE.x, 0.72]]) {
    const f = new THREE.Group();
    f.add(makeFlame(0.86, 10, 0.55, '#ff5a14'), makeFlame(0.6, 7, 1.0, '#ff9a3a'), makeFlame(0.34, 4, 1.7, '#ffd9a8'));
    f.position.x = x;
    f.scale.set(s, 0.6 + s * 0.4, s);
    fire.add(f);
  }
  fire.position.y = 0.16;
  g.add(fire);
  const glow = new THREE.PointLight('#ff8a3c', 0, 60, 1.6);
  glow.position.y = -1.6;
  g.add(glow);

  g.children.forEach((c) => { c.position.y -= 3.6; });
  const body = new THREE.Group();
  body.add(g);
  body.userData = {
    hull: g,
    burn(p, t, space) {
      fire.visible = p > 0.02;
      flameU.uT.value = t; flameU.uP.value = Math.min(1.4, p * 1.25); flameU.uAir.value = 1 - space;
      fire.scale.y = (0.25 + p * 0.8) * (1 + 0.05 * Math.sin(t * 53));
      glow.intensity = p * 80 * (1 + 0.15 * Math.sin(t * 41));
      bellMat.emissiveIntensity = p * 1.3;
    },
  };
  return body;
}

// Outlines of drawn text, so the name can be built as solid letters in the page's own typeface.
export function solidText(rows, face, depth) {
  const W = 1400, c = document.createElement('canvas');
  const x = c.getContext('2d', { willReadFrequently: true });
  const fit = rows.map((t) => { x.font = `100px ${face}`; const m = x.measureText(t); return { t, m, size: (100 * (W - 40)) / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) }; });
  const gap = 34;
  const high = fit.map(({ m, size }) => ((m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) * size) / 100);
  c.width = W; c.height = Math.ceil(high.reduce((a, b) => a + b + gap, 6));
  x.fillStyle = '#fff';
  let y = 20;
  fit.forEach(({ t, m, size }, i) => {
    x.font = `${size}px ${face}`;
    x.fillText(t, 20 + (m.actualBoundingBoxLeft * size) / 100, y + (m.actualBoundingBoxAscent * size) / 100);
    y += high[i] + gap;
  });
  const H = c.height, d = x.getImageData(0, 0, W, H).data;
  const at = (i, j) => d[(j * W + i) * 4 + 3];
  // Marching squares: each crossing edge leads to exactly one next edge
  const next = new Map(), pos = new Map();
  const cut = (i, j, across) => {
    const key = (j * W + i) * 2 + (across ? 0 : 1);
    if (!pos.has(key)) {
      const a = at(i, j), b = across ? at(i + 1, j) : at(i, j + 1), q = (127.5 - a) / (b - a);
      pos.set(key, new THREE.Vector2(i + (across ? q : 0), j + (across ? 0 : q)));
    }
    return key;
  };
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const s = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)].map((v) => v > 127.5);
    if (s[0] === s[1] && s[1] === s[2] && s[2] === s[3]) continue;
    const e = [() => cut(i, j, true), () => cut(i + 1, j, false), () => cut(i, j + 1, true), () => cut(i, j, false)];
    // Walk the four sides; leave the ink on one and re-enter on the following crossing
    const outs = [], ins = [];
    for (let q = 0; q < 4; q++) if (s[q] !== s[(q + 1) % 4]) (s[q] ? outs : ins).push(q);
    outs.forEach((o) => { const n = ins.length > 1 ? ins.find((v) => v === (o + 1) % 4) : ins[0]; next.set(e[o](), e[n]()); });
  }
  const loops = [];
  while (next.size) {
    const first = next.keys().next().value;
    const loop = [];
    for (let q = first; next.has(q);) { loop.push(pos.get(q)); const n = next.get(q); next.delete(q); q = n; }
    if (loop.length > 12) loops.push(tidy(loop));
  }
  const area = (l) => THREE.ShapeUtils.area(l);
  const biggest = loops.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a));
  const sign = Math.sign(area(biggest));
  const flip = (l) => l.map((p) => new THREE.Vector2(p.x / W - 0.5, (H / 2 - p.y) / W));
  const inside = (p, l) => { let k = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i].y > p.y) !== (l[j].y > p.y) && p.x < ((l[j].x - l[i].x) * (p.y - l[i].y)) / (l[j].y - l[i].y) + l[i].x) k = !k; return k; };
  const shapes = loops.filter((l) => Math.sign(area(l)) === sign).map((l) => {
    const s = new THREE.Shape(flip(l));
    s.holes = loops.filter((h) => Math.sign(area(h)) !== sign && inside(h[0], l)).map((h) => new THREE.Path(flip(h)));
    return s;
  });
  return { geo: new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.0022, bevelSegments: 3, curveSegments: 1 }), tall: H / W };
}

// Drop points that sit on a straight line (Ramer–Douglas–Peucker)
function tidy(loop) {
  const keep = (a, b) => {
    let far = 0, at = -1;
    const p = loop[a], q = loop[b], v = V(q.x - p.x, q.y - p.y, 0), n = v.length() || 1;
    for (let i = a + 1; i < b; i++) {
      const e = Math.abs((loop[i].x - p.x) * v.y - (loop[i].y - p.y) * v.x) / n;
      if (e > far) { far = e; at = i; }
    }
    return far > 0.22 ? [...keep(a, at), ...keep(at, b)] : [loop[a]];
  };
  const half = loop.length >> 1;
  return [...keep(0, half), ...keep(half, loop.length - 1)];
}
