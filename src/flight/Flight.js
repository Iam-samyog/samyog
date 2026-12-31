import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { V, rng, sun } from './util';
import { gate, makeBaker } from './bake';
import { bakeSpace, makeSky, makePuffs } from './sky';
import { makeRocket, solidText } from './rocket';
import { loadLand, makePad, makeSummit } from './earth';
import { worldMakers, makeEarth, makeAsteroids, makeGalaxy, starSpot } from './worlds';
import { makeBlackHole } from './blackhole';
import { Sound } from './sound';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;

// One stop per page section. `side` is where the subject sits: -1 left, 1 right, 0 centre.
const WORLD_AT = [V(58, 158, -90), V(-58, 172, -180), V(58, 160, -270), V(-58, 176, -360)];
const GALAXY = V(30, 150, -500);
const HOLE = V(-20, 190, -650);
const STOPS = [
  { rocket: V(0, 0, 0), eye: V(-1.5, -2.2, 23.5), look: V(0, 4.1, 0), side: 0 },
  { rocket: V(1, 98, 0), eye: V(0, 96, 27), look: V(0, 99, 0), side: 1, lift: -0.16 },
  ...WORLD_AT.map((p, i) => {
    const side = i % 2 ? 1 : -1;
    return { rocket: p.clone().add(V(side * 4.6, -5.6, 12)), eye: p.clone().add(V(0, 3, 42)), look: p, side };
  }),
  { rocket: GALAXY.clone().add(V(13, 9, 9)), eye: GALAXY.clone().add(V(0, 43, 50)), look: GALAXY.clone(), side: 0.62 },
  { rocket: HOLE.clone().add(V(-8.5, 9.5, 11)), eye: HOLE.clone().add(V(0, 5, 48)), look: HOLE.clone(), side: -1 },
];
const LAST = STOPS.length - 1;

const spline = (key) => {
  const P = STOPS.map((s) => s[key]);
  return (v, out) => {
    const i = Math.min(LAST - 1, Math.floor(v));
    const f = v - i;
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(LAST, i + 2)];
    for (const k of ['x', 'y', 'z']) {
      const m0 = (c[k] - a[k]) * 0.32;
      const m1 = (d[k] - b[k]) * 0.32;
      const f2 = f * f, f3 = f2 * f;
      out[k] = (2 * f3 - 3 * f2 + 1) * b[k] + (f3 - 2 * f2 + f) * m0 + (3 * f2 - 2 * f3) * c[k] + (f3 - f2) * m1;
    }
    return out;
  };
};

const UP = V(0, 1, 0);

const LENS = {
  uniforms: { tDiffuse: { value: null }, uRush: { value: 0 }, uT: { value: 0 }, uMid: { value: new THREE.Vector2(0.5, 0.5) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uRush,uT; uniform vec2 uMid;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5); }
    void main(){
      vec2 d=vUv-uMid; vec3 c=vec3(0.);
      float r2=dot(d,d), blur=uRush*.075*smoothstep(.02,.4,r2), j=h(gl_FragCoord.xy+fract(uT)*61.);
      // Blur outwards from the direction of travel; colours separate slightly at the edges.
      if(blur>.0008){ for(int i=0;i<7;i++){ float k=(float(i)+j)/7.; c+=texture2D(tDiffuse,vUv-d*blur*k).rgb; } c/=7.; }
      else c=texture2D(tDiffuse,vUv).rgb;
      float ca=(.0004+uRush*.005)*r2*4.; c.r=mix(c.r,texture2D(tDiffuse,vUv-d*ca).r,.8); c.b=mix(c.b,texture2D(tDiffuse,vUv+d*ca).b,.8);
      vec2 e=vUv-.5; c*=1.-dot(e,e)*.75; c*=1.+(j-.5)*.07;
      gl_FragColor=vec4(c,1.);
    }`,
};

export class Flight {
  constructor({ canvas, page, stars, onStop, onHeight, onReady, onFail }) {
    Object.assign(this, { canvas, page, starEls: stars, onStop, onHeight });
    this.small = innerWidth < 800;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = 0.95;
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(40, 1, 0.5, 1500);
    this.ac = new AbortController();
    this.mouse = { x: 0, y: 0, sx: 0, sy: 0 };
    this.v = this.progress();
    this.lastV = this.v;
    this.speed = 0;
    this.roll = 0;
    this.quality = 1;
    this.slow = 0;
    this.paths = { rocket: spline('rocket'), eye: spline('eye'), look: spline('look') };
    this.t = 0;
    this.tmp = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)];
    this.start(onReady).catch(onFail);
  }

  async start(onReady) {
    const fonts = Promise.all([document.fonts.load('200px "Dela Gothic One"', 'SAMYOG'), document.fonts.load('800 150px Figtree', 'SAMYOG')]).catch(() => {});
    [this.padLand, this.summitLand] = await Promise.all([loadLand(this.r, 'pad'), loadLand(this.r, 'summit'), fonts]);
    if (this.ac.signal.aborted) return;
    this.build();
    const { signal } = this.ac;
    addEventListener('resize', () => this.resize(), { signal });
    addEventListener('pointermove', (e) => {
      this.mouse.x = (e.clientX / innerWidth) * 2 - 1;
      this.mouse.y = (e.clientY / innerHeight) * 2 - 1;
    }, { signal, passive: true });
    this.resize();
    // Let the driver prepare the opening view in the background before anything is drawn
    await Promise.all([this.pad, this.rocket, this.sky, this.wisps].map((o) => this.compile(o)));
    if (this.ac.signal.aborted) return;
    this.clock = performance.now();
    this.r.setAnimationLoop((t) => this.frame(t));
    onReady();
    this.prepare();
  }

  // Shaders are built for where they will be drawn, so this has to match the real thing.
  compile(o) {
    this.r.setRenderTarget(this.warm);
    this.scene.environment ??= this.envs[0];
    const done = this.r.compileAsync(o, this.cam, this.scene);
    this.r.setRenderTarget(null);
    return done.catch(() => {});
  }

  // Draw something once, very small, so its textures and shapes are on the GPU before it is needed.
  warmUp(o) {
    const kids = this.scene.children, was = kids.map((k) => k.visible), culled = [];
    kids.forEach((k) => { k.visible = k === o || !!k.isLight || k === this.key.target; });
    o.traverse((m) => { if (m.frustumCulled) { m.frustumCulled = false; culled.push(m); } });
    this.r.setRenderTarget(this.warm);
    this.r.render(this.scene, this.cam);
    this.r.setRenderTarget(null);
    culled.forEach((m) => { m.frustumCulled = true; });
    kids.forEach((k, i) => { k.visible = was[i]; });
  }

  // Everything past the launchpad is made ready in route order, one small job per frame.
  prepare() {
    const { jobs } = this;
    const late = jobs.splice(0);
    const warm = (o) => [gate(this.compile(o)), () => { this.warmUp(o); o.userData.done = true; }];
    jobs.push(...[this.through, this.smoke, this.trail, this.summit, this.deck].flatMap(warm), ...late);
    jobs.push(() => {
      // The same sky, seen from space, for reflections
      const box = new THREE.Scene();
      const u = this.skyU;
      u.uHigh.value = u.uOut.value = u.uDim.value = 1;
      u.uTurn.value.identity();
      this.sky.position.set(0, 0, 0);
      box.add(this.sky);
      this.envs[2] = this.pm.fromScene(box, 0, 0.1, 1000).texture;
      this.scene.add(this.sky);
      this.pm.dispose();
    }, ...[this.earth, this.rocks, this.galaxy, this.hole].flatMap(warm));
    this.loadWorlds(warm);
  }

  setSound(on) {
    if (on && !this.sound) this.sound = new Sound();
    this.sound?.toggle(on);
  }

  // Section tops are the stops. Hold at each one, then travel as its text scrolls away.
  progress() {
    const tops = [...this.page.children].map((s) => s.offsetTop);
    const y = scrollY;
    let i = 0;
    while (i < tops.length - 1 && y >= tops[i + 1]) i++;
    if (i >= LAST) return LAST;
    const f = clamp((y - tops[i]) / (tops[i + 1] - tops[i]), 0, 1);
    if (this.still) return f > 0.6 ? i + 1 : i;
    const hold = i === 0 ? 0 : 0.28;
    return i + smooth(f, hold, 0.98);
  }

  build() {
    const s = this.scene;
    const { small } = this;
    this.jobs = [];
    this.warm = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: small ? 0 : 2 });
    this.bake = makeBaker(this.r, small, this.jobs);
    const space = bakeSpace(this.r, small, this.jobs);
    this.sky = makeSky(space);
    this.skyU = this.sky.userData.u;
    s.add(this.sky);

    // Reflections: the daytime sky on the ground, then high up. Space comes later.
    const pm = this.pm = new THREE.PMREMGenerator(this.r);
    const box = new THREE.Scene();
    box.add(this.sky);
    this.envs = [pm.fromScene(box, 0, 0.1, 1000).texture];
    this.skyU.uHigh.value = 1;
    this.envs.push(pm.fromScene(box, 0, 0.1, 1000).texture);
    this.skyU.uHigh.value = 0;
    s.add(this.sky);

    this.key = new THREE.DirectionalLight('#ffd2a1', 4);
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(small ? 1024 : 2048);
    const sc = this.key.shadow.camera;
    sc.left = sc.bottom = -19; sc.right = sc.top = 19; sc.near = 1; sc.far = 160;
    this.key.shadow.normalBias = 0.05;
    this.key.shadow.bias = -0.0004;
    s.add(this.key, this.key.target);
    s.fog = new THREE.FogExp2('#a9c6e6', 0.0037);

    this.rocket = makeRocket(small);
    s.add(this.rocket);
    this.pad = makePad(small, this.padLand, this.summitLand);
    this.pad.add(this.makeName());
    s.add(this.pad);
    this.summit = makeSummit(small, this.summitLand);
    s.add(this.summit);

    const o = (this.o = new THREE.Object3D());
    const r = rng(9);
    // Drawn far to near, because the camera always looks down -z
    const place = (n, fn) => Array.from({ length: n }, fn).sort((a, b) => a[2] - b[2]);
    const fill = (mesh, list) => list.forEach(([x, y, z, w, h, a], i) => {
      o.position.set(x, y, z); o.scale.set(w, h, 1); o.rotation.set(0, 0, 0); o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, new THREE.Color(a, 0, 0));
    });
    const N = small ? 200 : 290;
    this.deck = makePuffs(N, { lit: '#fff6ec', shade: '#7f97bd', alpha: 0.85 });
    fill(this.deck, place(N, () => {
      const z = 18 - Math.pow(r(), 0.75) * 270;
      const k = 12 + r() * 15 + -z * 0.055;
      return [(r() - 0.5) * (120 - z * 1.5), 71 + r() * 9 + z * 0.02, z, k * 1.5, k * (0.5 + r() * 0.2), 0.55 + r() * 0.45];
    }));
    this.wisps = makePuffs(120, { lit: '#ffffff', shade: '#a9bdd8', alpha: 0.5 });
    fill(this.wisps, place(120, (_, i) => {
      const c = i % 9;
      const cx = [-90, 60, 120, -40, -150, 20, 170, -10, 90][c], cy = [62, 74, 48, 88, 50, 60, 70, 46, 92][c];
      const z = -150 - c * 9 + (r() - 0.5) * 20;
      return [cx + (r() - 0.5) * 70, cy + (r() - 0.5) * 7, z, 12 + r() * 16, 3 + r() * 4, 0.3 + r() * 0.5];
    }));
    // The layer you punch through on the way up
    this.through = makePuffs(90, { lit: '#fff3e6', shade: '#8fa3c4', alpha: 0.6 });
    fill(this.through, place(90, () => [(r() - 0.5) * 70, 40 + r() * 28, 12 - r() * 45, 10 + r() * 12, 6 + r() * 7, 0.5 + r() * 0.4]));
    this.wisps.renderOrder = -3;
    s.add(this.wisps, this.deck, this.through);

    this.smoke = makePuffs(170, { lit: '#fffaf2', shade: '#7f8894', alpha: 0.75 });
    this.smokeSeed = Array.from({ length: 170 }, () => [r() * 6.283, r(), r()]).sort((a, b) => Math.sin(a[0]) - Math.sin(b[0]));
    s.add(this.smoke);
    // Cold oxygen boiling off while the rocket waits
    this.vapour = makePuffs(70, { lit: '#ffffff', shade: '#b4c3d6', alpha: 0.34 });
    this.vapourSeed = Array.from({ length: 70 }, () => [r(), r(), r()]);
    s.add(this.vapour);
    this.trail = makePuffs(140, { lit: '#fff0e0', shade: '#5a6078', alpha: 0.42 });
    this.puffs = Array.from({ length: 140 }, () => ({ p: V(0, 0, 0), age: 9, k: 1 }));
    this.nextPuff = 0;
    s.add(this.trail);

    this.earth = makeEarth(this.bake, 300);
    this.earth.position.set(-150, -212, -250);
    this.galaxy = makeGalaxy(this.starEls.length, small);
    this.galaxy.position.copy(GALAXY);
    this.hole = makeBlackHole(space, this.skyU.uTurn, small);
    this.hole.position.copy(HOLE);
    s.add(this.earth, this.galaxy, this.hole);

    // Asteroids line the route, never sitting in the flight lane or on a planet
    const spots = [];
    const a = V(0, 0, 0), b = V(0, 0, 0);
    while (spots.length < (small ? 170 : 340)) {
      const v = 1.75 + r() * 3.9;
      this.paths.rocket(v, a);
      const ang = r() * 6.283, R = 7 + Math.pow(r(), 1.6) * 60;
      const p = a.clone().add(V(Math.cos(ang) * R, Math.sin(ang) * R * 0.7, (r() - 0.5) * 20));
      const size = 0.1 + Math.pow(r(), 5) * 2.4 * Math.min(1, R / 16);
      let ok = WORLD_AT.every((w) => w.distanceTo(p) > 19 + size);
      for (let q = Math.max(1.6, v - 0.5); ok && q < v + 0.5; q += 0.05) {
        ok = this.paths.rocket(q, b).distanceTo(p) > 4.5 + size * 1.6;
        const stop = Math.round(q);
        if (ok && Math.abs(q - stop) < 0.06) ok = this.paths.eye(q, b).distanceTo(p) > 9 + size * 2;
      }
      // Keep the view at each stop clear for the planet and its text
      ok &&= STOPS.every((q) => p.z > q.eye.z + 2 || p.z < q.eye.z - 62 || Math.abs(p.x - q.eye.x) > 34);
      if (ok) spots.push({ p, s: size });
    }
    this.rocks = makeAsteroids(spots);
    s.add(this.rocks);

    this.makeStars();

    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: small ? 0 : 2 });
    this.fx = new EffectComposer(this.r, target);
    this.fx.addPass(new RenderPass(s, this.cam));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.55, 1);
    this.fx.addPass(this.bloom);
    this.lens = new ShaderPass(LENS);
    this.fx.addPass(this.lens);
    this.fx.addPass(new OutputPass());
  }

  // The name hangs in the sky as solid letters, lit by the same sunrise as everything else.
  makeName() {
    const { geo, tall } = solidText(['SAMYOG', 'MAHARJAN'], '"Dela Gothic One", sans-serif', 0.02);
    const front = new THREE.MeshStandardMaterial({ color: '#fff6e6', roughness: 0.9, emissive: '#ffe9cc', emissiveIntensity: 0.3 });
    const edge = new THREE.MeshStandardMaterial({ color: '#a01c10', roughness: 0.6, metalness: 0, emissive: '#a81c10', emissiveIntensity: 0.22 });
    this.sign = new THREE.Mesh(geo, [front, edge]);
    this.sign.userData.tall = tall;
    return this.sign;
  }

  async loadWorlds(warm) {
    // Screenshots are large, so each one is shrunk before it goes to the GPU.
    const urls = [...this.page.querySelectorAll('[data-shot]')].map((e) => e.dataset.shot);
    const maps = await Promise.all(urls.map((url) => new Promise((ok) => {
      const c = document.createElement('canvas');
      c.width = 768; c.height = 496;
      const x = c.getContext('2d');
      x.fillStyle = '#fff1d6';
      x.fillRect(0, 0, 768, 496);
      const done = () => {
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        ok(t);
      };
      const img = new Image();
      img.onload = () => {
        const k = Math.max(768 / img.width, 496 / img.height);
        x.drawImage(img, (768 - img.width * k) / 2, 0, img.width * k, img.height * k);
        done();
      };
      img.onerror = done;
      img.src = url;
    })));
    if (this.ac.signal.aborted) return;
    this.worlds = [];
    worldMakers(this.bake, maps, this.small).forEach((make, i) => this.jobs.push(() => {
      const from = this.jobs.length;
      const w = make();
      w.position.copy(WORLD_AT[i]);
      w.visible = false;
      this.scene.add(w);
      this.worlds[i] = w;
      // Paint and warm this one before starting the next
      this.jobs.unshift(...this.jobs.splice(from), ...warm(w));
    }));
  }

  makeStars() {
    const n = 1500;
    const r = rng(55);
    const pos = new Float32Array(n * 6);
    const end = new Float32Array(n * 2);
    const dots = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const p = [(r() - 0.5) * 420, 165 + (r() - 0.5) * 300, 60 - r() * 1050];
      pos.set([...p, ...p], i * 6);
      dots.set(p, i * 3);
      end[i * 2 + 1] = 1;
    }
    this.starU = { uTail: { value: V(0, 0, 0) }, uA: { value: 0 }, uPx: { value: 1 } };
    const base = { transparent: true, depthWrite: false, uniforms: this.starU };
    const g1 = new THREE.BufferGeometry();
    g1.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g1.setAttribute('end', new THREE.BufferAttribute(end, 1));
    // At speed every star is drawn out along the direction of travel.
    const streaks = new THREE.LineSegments(g1, new THREE.ShaderMaterial({
      ...base,
      vertexShader: 'attribute float end; uniform vec3 uTail; varying float vE; void main(){ vE = end; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + uTail*end, 1.); }',
      fragmentShader: 'uniform float uA; varying float vE; void main(){ gl_FragColor = vec4(vec3(1.3,1.4,1.7), uA*(1.-vE)); }',
    }));
    const g2 = new THREE.BufferGeometry();
    g2.setAttribute('position', new THREE.BufferAttribute(dots, 3));
    const points = new THREE.Points(g2, new THREE.ShaderMaterial({
      ...base,
      vertexShader: 'uniform float uPx; void main(){ vec4 m = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*m; gl_PointSize = uPx*clamp(260./-m.z, 1.3, 4.5); }',
      fragmentShader: 'uniform float uA; void main(){ if(length(gl_PointCoord-.5)>.5) discard; gl_FragColor = vec4(vec3(1.5,1.5,1.7), uA); }',
    }));
    streaks.frustumCulled = points.frustumCulled = false;
    this.scene.add(streaks, points);
  }

  resize() {
    this.w = document.documentElement.clientWidth;
    this.h = this.canvas.clientHeight || innerHeight;
    this.narrow = this.w < 800;
    this.cam.aspect = this.w / this.h;
    // Very large windows get slightly fewer pixels each, so they cost no more than a laptop's
    this.dpr = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(3.2e6 / (this.w * this.h))) * this.quality;
    this.r.setPixelRatio(this.dpr);
    this.r.setSize(this.w, this.h, false);
    this.fx.setPixelRatio(this.dpr);
    this.fx.setSize(this.w, this.h);
    // Glow is soft anyway, so half size looks the same
    this.bloom.setSize((this.w * this.dpr) / 2, (this.h * this.dpr) / 2);
    this.starU.uPx.value = this.dpr;
    this.galaxy.userData.px.value = this.dpr * (this.h / 800);
    // Fit the name to the width of the view, in the open sky above the rocket
    const far = STOPS[0].eye.z * this.backAt(0) + 96;
    const wide = 2 * far * Math.tan(0.349) * this.cam.aspect;
    const w = Math.min(wide * (this.narrow ? 0.92 : 0.68), 130);
    this.sign.scale.setScalar(w);
    const { eye, look } = STOPS[0];
    const pitch = Math.atan((look.y - eye.y) / eye.z);
    const up = Math.atan((this.cam.aspect < 1.3 ? 0.45 : 0.665) * 0.364);
    this.sign.position.set(0, eye.y + far * Math.tan(pitch + up), -96);
  }

  backAt(centred) {
    const wideShot = this.narrow ? 1.5 : Math.max(1, 1.5 / this.cam.aspect);
    return centred ? Math.max(1, (this.narrow ? 1.12 : 1.3) / this.cam.aspect) : wideShot;
  }

  // Trade sharpness for smoothness on slower machines.
  adapt(dt) {
    // Start-up is always slow, and one-off hitches barely move the average.
    if (this.t < 4) return;
    this.slow = lerp(this.slow, dt > 0.0235 ? 1 : 0, 0.02);
    if (this.slow > 0.65 && this.quality > 0.6) {
      this.quality -= 0.15;
      this.slow = 0;
      this.resize();
    }
  }

  frame(now) {
    const dt = clamp((now - this.clock) / 1000, 0.001, 0.05);
    this.clock = now;
    if (!this.still) this.t += dt;
    const { t, cam, rocket, mouse } = this;
    const [pos, eye, look, ahead] = this.tmp;

    const goal = this.progress();
    this.v = this.still ? goal : this.v + (goal - this.v) * (1 - Math.exp(-dt * 5));
    const v = clamp(this.v, 0, LAST);
    this.speed = lerp(this.speed, (v - this.lastV) / dt, 1 - Math.exp(-dt * 8));
    this.lastV = v;
    const rush = Math.min(1, Math.abs(this.speed) / 0.9);
    const i = Math.min(LAST - 1, Math.floor(v));
    const f = v - i;

    mouse.sx = lerp(mouse.sx, this.still ? 0 : mouse.x, 1 - Math.exp(-dt * 4));
    mouse.sy = lerp(mouse.sy, this.still ? 0 : mouse.y, 1 - Math.exp(-dt * 4));

    // Rocket
    this.paths.rocket(v, pos);
    const free = smooth(v, 0.05, 0.6);
    this.paths.rocket(Math.min(LAST, v + 0.02), ahead);
    if (v > LAST - 0.02) ahead.copy(HOLE);
    const dir = ahead.sub(pos).normalize();
    if (v < 0.02) dir.copy(UP);
    // At a stop the rocket holds a readable pose instead of pointing straight at the next one.
    const poseSide = -STOPS[Math.round(v)].side || 1;
    const rest = (1 - smooth(Math.abs(v - Math.round(v)), 0, 0.22)) * smooth(v, 0.5, 1) * (1 - smooth(v, LAST - 0.4, LAST));
    dir.x = lerp(dir.x, poseSide * 0.62, rest); dir.y = lerp(dir.y, 0.68, rest); dir.z = lerp(dir.z, -0.3, rest);
    dir.normalize();
    this.aim ??= new THREE.Quaternion();
    this.aim.setFromUnitVectors(UP, dir);
    rocket.quaternion.slerp(this.aim, this.still ? 1 : 1 - Math.exp(-dt * 7));
    rocket.position.copy(pos);
    rocket.position.x += mouse.sx * 1.8 * free;
    rocket.position.y += (-mouse.sy * 1.2 + Math.sin(t * 1.3) * 0.3) * free;
    const { hull } = rocket.userData;
    hull.rotation.y = 0.2 + mouse.sx * 0.5 * free + t * 0.12 * free;
    // Too close to the black hole, the rocket is pulled long and thin.
    const pull = smooth(v, LAST - 0.35, LAST);
    const size = 1 - 0.4 * smooth(v, 1.2, 1.9);
    rocket.scale.set(1 - pull * 0.42, 1 + pull * 0.75, 1 - pull * 0.42).multiplyScalar(size);
    const burn = smooth(v, 0.003, 0.04) * (v < 1 ? 1 : 0.32) + rush * 0.75;
    rocket.userData.burn(burn, t, smooth(v, 0.9, 1.7));
    this.sound?.set(Math.min(1, burn), smooth(v, 0.8, 1.6));

    // Camera
    this.paths.eye(v, eye);
    this.paths.look(v, look);
    const side = lerp(STOPS[i].side, STOPS[i + 1].side, smooth(f, 0.15, 0.85));
    const centred = 1 - Math.abs(side);
    eye.sub(look).multiplyScalar(lerp(this.backAt(1), this.backAt(0), centred)).add(look);
    // Between stops, drop in behind the rocket and fly with it
    this.paths.rocket(Math.min(LAST, v + 0.03), ahead).sub(this.paths.rocket(Math.max(0, v - 0.03), this.b ??= V(0, 0, 0))).normalize();
    const chase = i >= 1 && !this.still ? smooth(f, 0.1, 0.42) * (1 - smooth(f, 0.58, 0.92)) : 0;
    eye.lerp((this.c ??= V(0, 0, 0)).copy(rocket.position).addScaledVector(ahead, -17).add(this.b.set(mouse.sx * 3, 4.6 - mouse.sy * 2, 0)), chase);
    look.lerp(this.c.copy(rocket.position).addScaledVector(ahead, 26), chase);
    const buzz = this.still ? 0 : smooth(v, 0.003, 0.03) * (1 - smooth(v, 0.25, 0.7)) * 0.13 + rush * 0.05 * smooth(v, 1, 1.2);
    eye.x += Math.sin(t * 61) * buzz + Math.sin(t * 0.37) * 0.35 * (this.still ? 0 : 1) + mouse.sx * 1.4 * (1 - chase);
    eye.y += Math.sin(t * 73) * buzz + Math.sin(t * 0.29) * 0.25 * (this.still ? 0 : 1) - mouse.sy * 0.9 * (1 - chase);
    if (v < 0.5) eye.y = Math.max(eye.y, -3.2);
    cam.position.copy(eye);
    this.roll = lerp(this.roll, this.still ? 0 : clamp(ahead.x * this.speed * 0.34, -0.3, 0.3), 1 - Math.exp(-dt * 3));
    cam.up.set(this.roll, 1, 0);
    cam.lookAt(look);
    cam.fov = 40 + rush * 22;
    const lift = (s) => s.lift ?? (s.side ? 0.23 : 0);
    const shift = 1 - chase;
    if (this.narrow) cam.setViewOffset(this.w, this.h, 0, this.h * lerp(lift(STOPS[i]), lift(STOPS[i + 1]), smooth(f, 0.15, 0.85)) * shift, this.w, this.h);
    else cam.setViewOffset(this.w, this.h, -this.w * 0.2 * side * shift, 0, this.w, this.h);
    cam.updateMatrixWorld();
    // Keep the name centred behind the rocket as the view drifts
    this.sign.position.x = -cam.position.x * (96 / Math.max(10, cam.position.z)) * 0.95;

    // Light, air and backdrop
    const high = smooth(v, 0.25, 0.95);
    const out = smooth(v, 1.05, 1.6);
    this.sky.position.copy(cam.position);
    this.skyU.uHigh.value = high;
    this.skyU.uOut.value = out;
    this.skyU.uDim.value = lerp(0.95, 0.5, smooth(v, 5.2, 6));
    this.hole.material.uniforms.uDim.value = this.skyU.uDim.value;
    this.skyU.uTurn.value.setFromMatrix4((this.m4 ??= new THREE.Matrix4()).makeRotationFromEuler((this.eu ??= new THREE.Euler()).set(0.25, v * 0.85 + 0.4, 0.1)));
    sun.value.set(-0.75, lerp(0.8, 0.42, high), lerp(0.42, 0.55, high)).normalize();
    this.key.color.set('#fff3e0').lerp(this.white ??= new THREE.Color('#fff4e6'), high);
    this.key.intensity = lerp(4.4, 3.4, high) * (1 - 0.75 * smooth(v, 6.3, 6.9));
    const near = v < 1 || Math.abs(v - Math.round(v)) > 0.3 ? rocket.position : STOPS[Math.round(v)].look;
    this.key.target.position.copy(v < 0.4 ? this.c.set(2, 1, 0) : near);
    this.key.position.copy(this.key.target.position).addScaledVector(sun.value, 80);
    const env = v < 0.5 ? 0 : v < 1.35 ? 1 : 2;
    this.scene.environment = this.envs[env] ?? this.envs[1];
    this.scene.environmentIntensity = [0.75, 0.75, 1.6][env];
    this.scene.fog.density = v < 0.6 ? 0.0037 : 0.0042 * (1 - out);
    this.scene.fog.color.set('#a9c6e6').lerp(this.blue ??= new THREE.Color('#7fa9dc'), smooth(v, 0.3, 0.6));

    // Scenery
    this.pad.visible = v < 0.75;
    this.summit.visible = v > 0.42 && v < 1.75;
    this.deck.visible = v > 0.42 && v < 1.75;
    this.deck.material.uniforms.uA.value = 0.85 * (1 - smooth(v, 1.25, 1.6)) * smooth(v, 0.42, 0.6);
    this.wisps.visible = v < 0.75;
    this.through.visible = v > 0.02 && v < 0.98;
    this.through.material.uniforms.uA.value = 0.6 * smooth(v, 0.1, 0.3);
    this.earth.visible = !!this.earth.userData.done && v > 1.3 && v < 3.2;
    if (this.earth.visible) this.earth.userData.tick(t);
    this.rocks.visible = v > 1.4 && v < 6.2;
    for (const fl of this.pad.userData.flags) fl.rotation.x = Math.sin(t * 3 + fl.userData.phase) * 0.35 + 0.12;
    this.worlds?.forEach((w, k) => {
      w.visible = !!w.userData.done && Math.abs(v - (k + 2)) < 2.2 && v > 1.02;
      if (w.visible) w.userData.tick(t);
    });
    this.galaxy.visible = v > 4.2 && v < 6.95;
    this.galaxy.rotation.y = Math.sin(t * 0.12) * 0.07 + (v - 6) * 0.7;
    this.hole.visible = v > 5.6;
    if (this.hole.visible) this.hole.userData.tick(t, cam);

    this.drawSmoke(v, t);
    this.drawVapour(v, t);
    this.drawTrail(dt, v, rush, dir);

    const starA = smooth(v, 1.1, 1.7) * 0.8;
    this.starU.uA.value = starA;
    this.starU.uTail.value.copy(dir).multiplyScalar(-clamp(this.speed, -2, 2) * 20);

    // The view rushes outward from wherever the rocket is heading
    this.c.copy(rocket.position).addScaledVector(ahead, 60).project(cam);
    const lu = this.lens.uniforms;
    lu.uMid.value.lerp((this.v2 ??= new THREE.Vector2()).set(clamp(this.c.x * 0.5 + 0.5, 0.2, 0.8), clamp(this.c.y * 0.5 + 0.5, 0.2, 0.8)), 0.1);
    lu.uRush.value = this.still ? 0 : rush;
    lu.uT.value = this.still ? 0 : t;
    this.fx.render(dt);
    // Work faster if the visitor is already on the way
    for (let k = v > 0.3 ? 3 : 1; k > 0 && this.jobs.length && !this.jobs[0].wait; k--) this.jobs.shift()();
    this.adapt(dt);
    this.drawLabels(v);
    this.report(v);
  }

  drawVapour(v, t) {
    this.vapour.visible = v < 0.12;
    if (!this.vapour.visible) return;
    const { o } = this;
    this.k3 ??= new THREE.Color();
    this.vapourSeed.forEach(([a, b, c], k) => {
      const q = (a + t * (0.05 + b * 0.05)) % 1;
      const low = k % 3 === 0;
      const from = low ? [(b - 0.5) * 3, -3.1] : [k % 2 ? 0.72 : -1.7, k % 2 ? 2.2 : 1.1];
      o.position.set(from[0] + q * (2.2 + c * 2.6), from[1] - q * (low ? 0.5 : 2.6 + b * 2), 0.5 + c * 0.6 - q);
      o.scale.setScalar(0.12 + q * (low ? 1.5 : 1.05));
      o.rotation.set(0, 0, 0);
      o.updateMatrix();
      this.vapour.setMatrixAt(k, o.matrix);
      this.vapour.setColorAt(k, this.k3.setRGB(Math.sin(q * Math.PI) * (1 - smooth(v, 0, 0.1)), 0, 0));
    });
    this.vapour.instanceColor.needsUpdate = true;
    this.vapour.instanceMatrix.needsUpdate = true;
  }

  drawSmoke(v, t) {
    const o = (this.o ??= new THREE.Object3D());
    const p = smooth(v, 0.002, 0.3);
    this.smoke.visible = p > 0 && v < 0.75;
    if (!this.smoke.visible) return;
    this.k1 ??= new THREE.Color();
    this.smokeSeed.forEach(([a, b, c], k) => {
      const q = clamp(p * 1.6 - b * 0.5, 0, 1);
      const R = 1 + q * (5 + c * 24);
      const s = q * (2.2 + c * 5.5) * (1 + 0.04 * Math.sin(t + k));
      o.position.set(Math.cos(a) * R, -4 + s * 0.42 + q * b * 5, Math.sin(a) * R * 0.75);
      o.scale.set(Math.max(0.0001, s * 1.15), Math.max(0.0001, s), 1);
      o.rotation.set(0, 0, 0);
      o.updateMatrix();
      this.smoke.setMatrixAt(k, o.matrix);
      this.smoke.setColorAt(k, this.k1.setRGB(1 - q * 0.45, Math.max(0, 1 - R / 9) * (1 - q) * 0.9 * (1 - smooth(v, 0.15, 0.3)), 0));
    });
    this.smoke.instanceColor.needsUpdate = true;
    this.smoke.instanceMatrix.needsUpdate = true;
  }

  drawTrail(dt, v, rush, dir) {
    const o = (this.o ??= new THREE.Object3D());
    this.k2 ??= new THREE.Color();
    const airless = lerp(1, 0.4, smooth(v, 1.05, 1.5));
    this.gap = (this.gap || 0) + dt * (14 + rush * 90);
    while (this.gap > 1 && v > 0.03 && !this.still) {
      this.gap -= 1;
      const p = this.puffs[this.nextPuff];
      this.nextPuff = (this.nextPuff + 1) % this.puffs.length;
      p.p.copy(this.rocket.position).addScaledVector(dir, -6 - Math.random() * 1.4);
      p.p.x += Math.random() * 0.5 - 0.25;
      p.age = 0;
      p.k = 0.5 + Math.random() * 0.5;
    }
    this.gap = Math.min(this.gap, 1);
    this.puffs.forEach((p, k) => {
      p.age = v < 0.04 ? 9 : p.age + dt;
      const life = p.age / 1.7;
      p.p.addScaledVector(dir, -dt * 1.6);
      o.position.copy(p.p);
      o.scale.setScalar(life < 1 ? p.k * (0.7 + life * 2.6) * airless : 0.0001);
      o.rotation.set(0, 0, 0);
      o.updateMatrix();
      this.trail.setMatrixAt(k, o.matrix);
      this.trail.setColorAt(k, this.k2.setRGB(life < 1 ? (1 - life) * (airless < 1 ? 0.35 : 0.8) : 0, Math.max(0, 0.3 - life * 3), 0));
    });
    this.trail.instanceColor.needsUpdate = true;
    this.trail.instanceMatrix.needsUpdate = true;
  }

  drawLabels(v) {
    const a = this.narrow ? 0 : 1 - smooth(Math.abs(v - 6), 0.12, 0.35);
    if (a === 0 && this.labelsOff) return;
    this.labelsOff = a === 0;
    const p = this.tmp[0];
    this.starEls.forEach((el, i) => {
      if (this.narrow) { el.style.cssText = ''; return; }
      p.copy(starSpot(i, this.starEls.length)).applyMatrix4(this.galaxy.matrixWorld).project(this.cam);
      el.style.transform = `translate3d(${((p.x + 1) / 2) * this.w + 12}px, ${((1 - p.y) / 2) * this.h - ({ 3: 46, 4: 0, 6: 20 }[i] ?? (i % 4 === 3 ? 34 : 13))}px, 0)`;
      el.style.opacity = a;
    });
  }

  report(v) {
    const stop = Math.round(v);
    if (stop !== this.stop) { this.stop = stop; this.onStop(stop); }
    // Kathmandu to past the summit of Everest, then on to the edge of space.
    const m = v < 1 ? lerp(1350, 9400, v) : lerp(9400, 100000, smooth(v, 1, 1.6));
    const text = v < 1.6 ? `${(Math.round(m / 10) * 10).toLocaleString('en-US')} m` : '';
    if (text !== this.text) { this.text = text; this.onHeight(text); }
  }

  destroy() {
    this.ac.abort();
    this.r.setAnimationLoop(null);
    this.sound?.close();
    this.scene.traverse((o) => { o.geometry?.dispose(); [o.material].flat().forEach((m) => m?.dispose?.()); });
    this.r.dispose();
  }
}
