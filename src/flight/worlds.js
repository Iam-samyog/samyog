import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { surface } from './bake';
import { makeAtmosphere, haze } from './sky';
import { rng, V } from './util';

const O = new THREE.Object3D();
const C = new THREE.Color();

const onSphere = (i, n) => {
  const y = 1 - ((i + 0.5) / n) * 2;
  const r = Math.sqrt(1 - y * y);
  const a = i * 2.399963;
  return V(Math.cos(a) * r, y, Math.sin(a) * r);
};

const instances = (geo, mat, n, fn, shadow = true) => {
  const m = new THREE.InstancedMesh(geo, mat, n);
  for (let i = 0; i < n; i++) {
    O.position.set(0, 0, 0); O.rotation.set(0, 0, 0); O.scale.set(1, 1, 1);
    const c = fn(O, i);
    O.updateMatrix();
    m.setMatrixAt(i, O.matrix);
    if (c) m.setColorAt(i, C.set(c));
  }
  m.frustumCulled = false;
  m.castShadow = m.receiveShadow = shadow;
  return m;
};

const ball = (r, mat, shadow = true) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 128, 96), mat);
  m.castShadow = m.receiveShadow = shadow;
  return m;
};

const cloudLayer = (r, map) => {
  const m = ball(r, new THREE.MeshStandardMaterial({ color: '#ffffff', alphaMap: map, transparent: true, depthWrite: false, roughness: 1 }), false);
  m.receiveShadow = true;
  return m;
};

export function makeEarth(bake, R) {
  const g = new THREE.Group();
  const t = bake({ kind: 0, seed: 2, size: 4096, colours: ['#020d24', '#1d3316', '#80683f', '#574a3f'] });
  const land = ball(R, surface(t, { bump: 6 }), false);
  const clouds = cloudLayer(R * 1.006, bake({ kind: 4, seed: 6, size: 4096 }));
  g.add(land, clouds, new THREE.Mesh(new THREE.SphereGeometry(R * 1.008, 128, 96), haze('#4f9bff', 0.9)), makeAtmosphere(R, '#4a94ff', 1.5, 1.05));
  // Turn the ice cap away: the visible limb should be ocean and weather
  g.rotation.set(1.25, 0, 0.5);
  g.userData.tick = (s) => { land.rotation.y = 2.2 + s * 0.003; clouds.rotation.y = s * 0.0042; };
  return g;
}

// Projects: a living planet inside a swarm of screenshots.
function pictures(bake, images) {
  const g = new THREE.Group();
  const land = ball(6.2, surface(bake({ kind: 0, seed: 5, colours: ['#04182e', '#28451f', '#9a7a48', '#6b5a4c'] }), { bump: 2.4 }));
  const clouds = cloudLayer(6.3, bake({ kind: 4, seed: 9 }));
  g.add(land, clouds, new THREE.Mesh(new THREE.SphereGeometry(6.33, 96, 64), haze('#5aa8ff', 1)), makeAtmosphere(6.2, '#4d9bff', 1.3));
  const r = rng(4);
  const frame = new RoundedBoxGeometry(1, 1, 1, 3, 0.03);
  const shells = [0, 1, 2].map((k) => {
    const s = new THREE.Group();
    s.rotation.set(0.35 - k * 0.5, 0, 0.5 - k * 0.55);
    g.add(s);
    return s;
  });
  images.forEach((map, k) => {
    const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: 0.42, roughness: 0.5, metalness: 0 });
    shells.forEach((s, j) => {
      const n = 5 + j;
      s.add(instances(frame, mat, n, (o, i) => {
        const a = ((i * images.length + k + r() * 0.35) / (n * images.length)) * Math.PI * 2;
        const R = 8.6 + j * 1.35;
        o.position.set(Math.cos(a) * R, (r() - 0.5) * 2.1, Math.sin(a) * R);
        o.lookAt(o.position.clone().multiplyScalar(3));
        o.rotateZ((r() - 0.5) * 0.3);
        const z = 0.85 + r() * 0.75;
        o.scale.set(1.55 * z, z, 0.05);
      }));
    });
  });
  g.userData.tick = (t) => {
    land.rotation.y = t * 0.03; clouds.rotation.y = t * 0.045;
    shells.forEach((s, j) => { s.rotation.y = t * (0.09 - j * 0.02) * (j % 2 ? -1 : 1); });
  };
  return g;
}

// Algorithms and System Design: a machine with a tree on its face, passing messages to smaller machines.
function machine() {
  const g = new THREE.Group();
  const n = 13, s = 1.03, c = (n - 1) / 2;
  const art = ['....#....', '....#....', '..#####..', '..#...#..', '..#...#..', '.###.###.', '.#.#.#.#.', '.#.#.#.#.', '.........'];
  const r = rng(11);
  const cells = [];
  const lit = [];
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) {
    const e = [x, y, z].filter((v) => v === 0 || v === n - 1).length;
    if (!e || (e > 1 && r() < 0.35)) continue;
    const row = art[n - 3 - y];
    if (z === n - 1 && row && row[x - 2] === '#') lit.push([x, y, z]);
    else if (z === n - 1 || r() > 0.05) cells.push([x, y, z]);
  }
  const metal = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.38, metalness: 0.62, envMapIntensity: 2.6 });
  const tones = ['#4f8a8c', '#36626a', '#6fa3a2', '#2c4d57', '#93b5b1'];
  g.add(new THREE.Mesh(new THREE.BoxGeometry(12.25, 12.25, 12.25), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.01, 0.62, 0.42) })));
  g.add(instances(new RoundedBoxGeometry(1, 1, 1, 1, 0.05), metal, cells.length, (o, i) => {
    const p = cells[i].map((v) => (v - c) * s);
    const k = cells[i].findIndex((v) => v === 0 || v === n - 1);
    p[k] += Math.sign(p[k]) * (r() * r() * 0.55);
    o.position.set(...p);
    o.scale.setScalar(r() < 0.8 ? 1.012 : 0.95);
    return tones[Math.floor(r() * 5)];
  }));
  g.add(instances(new RoundedBoxGeometry(0.9, 0.9, 0.9, 3, 0.07), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.15, 0.5, 0.05) }), lit.length, (o, i) => {
    o.position.set(...lit[i].map((v) => (v - c) * s));
    o.position.z += 0.42;
  }, false));
  // Surface plumbing
  g.add(instances(new THREE.BoxGeometry(1, 1, 1), metal, 340, (o) => {
    const f = Math.floor(r() * 5);
    const a = (r() - 0.5) * 12, b = (r() - 0.5) * 12, d = 6.75 + r() * 0.35;
    const w = 0.08 + r() * 0.3, l = 0.1 + r() * 1.3;
    if (f < 2) { o.position.set(f ? d : -d, a, b); o.scale.set(0.35, w, l); } else if (f < 4) { o.position.set(a, f === 2 ? d : -d, b); o.scale.set(w, 0.35, l); } else { o.position.set(a, b, -d); o.scale.set(w, l, 0.35); }
    return tones[Math.floor(r() * 5)];
  }));
  g.scale.setScalar(0.74);
  const all = new THREE.Group();
  const net = new THREE.Group();
  net.rotation.set(0.42, 0, -0.2);
  all.add(g, net);
  const N = 7;
  const nodes = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * 6.283, R = 10.4 + (i % 2) * 1.7;
    return V(Math.cos(a) * R, ((i * 37) % 10) * 0.42 - 1.9, Math.sin(a) * R);
  });
  const small = new RoundedBoxGeometry(1, 1, 1, 3, 0.08);
  net.add(instances(small, metal, N * 3, (o, i) => {
    o.position.copy(nodes[Math.floor(i / 3)]); o.position.y += ((i % 3) - 1) * 0.62;
    o.scale.set(1.75, 0.54, 1.75);
    return tones[i % 5];
  }));
  net.add(instances(small, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.02, 1.0, 0.68) }), N * 2, (o, i) => {
    o.position.copy(nodes[Math.floor(i / 2)]); o.position.y += (i % 2) * 0.62 - 0.31;
    o.scale.set(1.6, 0.12, 1.6);
  }, false));
  const links = nodes.flatMap((p, i) => [[p.clone().setLength(4.6), p], [p, nodes[(i + 1) % N]]]);
  const wire = new THREE.CylinderGeometry(0.022, 0.022, 1, 6).rotateX(Math.PI / 2);
  net.add(instances(wire, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.5, 0.4) }), links.length, (o, i) => {
    const [a, b] = links[i];
    o.position.copy(a).lerp(b, 0.5); o.lookAt(b); o.scale.z = a.distanceTo(b);
  }, false));
  const mail = instances(new THREE.SphereGeometry(0.13, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.95, 0.12) }), links.length * 2, () => {}, false);
  net.add(mail);
  all.userData.tick = (t) => {
    g.rotation.set(0.3 + Math.sin(t * 0.3) * 0.05, -0.4 + Math.sin(t * 0.2) * 0.2, 0.08);
    net.rotation.y = t * 0.07;
    O.rotation.set(0, 0, 0); O.scale.set(1, 1, 1);
    for (let i = 0; i < links.length * 2; i++) {
      const [a, b] = links[i >> 1], k = (t * (0.22 + (i % 5) * 0.04) + i * 0.37) % 1;
      O.position.copy(a).lerp(b, i % 2 ? k : 1 - k); O.updateMatrix(); mail.setMatrixAt(i, O.matrix);
    }
    mail.instanceMatrix.needsUpdate = true;
  };
  return all;
}

// VideoScoop: a planet wound in its own film, with everything that moves picked out in boxes.
function filmStrip() {
  const n = 12, w = 340, h = 256;
  const c = document.createElement('canvas');
  c.width = n * w; c.height = h;
  const x = c.getContext('2d');
  const r = rng(51);
  const skies = [['#17324f', '#4d86a8'], ['#3a2348', '#c0705a'], ['#12343a', '#5fa08c'], ['#26304c', '#d09a5a']];
  x.fillStyle = '#0b0c10';
  x.fillRect(0, 0, c.width, h);
  for (let i = 0; i < n; i++) {
    const X = i * w + 10, Y = 34, W = w - 20, H = h - 68;
    x.save();
    x.beginPath(); x.roundRect(X, Y, W, H, 8); x.clip();
    const g = x.createLinearGradient(0, Y, 0, Y + H);
    skies[i % 4].forEach((s, k) => g.addColorStop(k, s));
    x.fillStyle = g; x.fillRect(X, Y, W, H);
    // A street: buildings, pavement, passers-by
    for (let k = 0; k < 9; k++) {
      const bh = 40 + r() * 75, bx = X + k * 38 - 8;
      x.fillStyle = `rgba(12,18,32,${0.45 + r() * 0.3})`; x.fillRect(bx, Y + 128 - bh, 34, bh);
      x.fillStyle = 'rgba(255,214,140,.75)';
      for (let q = 0; q < 7; q++) x.fillRect(bx + 5 + Math.floor(r() * 4) * 7, Y + 134 - bh + Math.floor(r() * 5) * 11, 4, 5);
    }
    x.fillStyle = 'rgba(10,14,24,.72)'; x.fillRect(X, Y + 126, W, H);
    for (let k = 0; k < 3; k++) {
      const px = X + 45 + k * 95 + r() * 30, s = 0.8 + r() * 0.5, py = Y + 176;
      x.fillStyle = ['#e8d6b8', '#d9694f', '#8fc7d8'][(k + i) % 3];
      x.beginPath(); x.arc(px, py - 62 * s, 9 * s, 0, 7); x.fill();
      x.beginPath(); x.roundRect(px - 11 * s, py - 51 * s, 22 * s, 32 * s, 8 * s); x.fill();
      x.fillRect(px - 9 * s, py - 24 * s, 7 * s, 24 * s); x.fillRect(px + 2 * s, py - 24 * s, 7 * s, 24 * s);
      if (r() < 0.75) {
        x.strokeStyle = '#ffc23d'; x.lineWidth = 3;
        x.strokeRect(px - 20 * s, py - 78 * s, 40 * s, 82 * s);
      }
    }
    x.restore();
    x.fillStyle = '#d9d2c2';
    for (let k = 0; k < 10; k++) for (const y of [9, h - 25]) { x.beginPath(); x.roundRect(i * w + 8 + k * 34, y, 17, 16, 4); x.fill(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 16;
  return t;
}

function footage(bake) {
  const g = new THREE.Group();
  const giant = ball(5.7, surface(bake({ kind: 1, seed: 7.7, colours: ['#14405a', '#7fb6b8', '#d8e6da', '#1d2550'] }), { bump: 0.35 }));
  giant.rotation.z = 0.25;
  g.add(giant, new THREE.Mesh(new THREE.SphereGeometry(5.75, 96, 64), haze('#7fd0e0', 0.55)), makeAtmosphere(5.7, '#5fc0dc', 0.8));
  const map = filmStrip();
  const reels = [[7.6, 1.75, 0.3, 0.32], [9.5, 1.55, -0.42, -0.3], [11.4, 1.35, 0.12, 0.62]].map(([R, h, rx, rz], k) => {
    const m = map.clone();
    // Keep every frame in proportion, whatever the size of the reel
    m.repeat.set(Math.round(((2 * Math.PI * R) / h) * (256 / 340)) / 12, 1);
    const film = new THREE.Mesh(new THREE.CylinderGeometry(R, R, h, 200, 1, true), new THREE.MeshStandardMaterial({ map: m, emissiveMap: m, emissive: '#ffffff', emissiveIntensity: 0.6, roughness: 0.32, side: THREE.DoubleSide }));
    film.castShadow = film.receiveShadow = true;
    const tilt = new THREE.Group();
    tilt.rotation.set(rx, 0, rz);
    tilt.add(film);
    g.add(tilt);
    return [film, (k % 2 ? -1 : 1) * (0.1 - k * 0.02)];
  });
  g.userData.tick = (t) => {
    giant.rotation.y = t * 0.05;
    for (const [film, w] of reels) film.rotation.y = t * w;
  };
  return g;
}

// UT Arlington: a planet that is one continuous campus at night.
function towers(bake, small) {
  const g = new THREE.Group();
  const city = surface(bake({ kind: 3, seed: 2.2, colours: ['#0d1216', '#30353a', '#ffb060', '#bfdcff'], emissive: true }), { bump: 1.5, emissiveIntensity: 1.5 });
  g.add(ball(5.6, city), new THREE.Mesh(new THREE.SphereGeometry(5.66, 96, 64), haze('#ffb46a', 0.35)), makeAtmosphere(5.6, '#e89a5a', 0.7, 1.3));
  const r = rng(41);
  const mk = (bg) => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = bg;
    x.fillRect(0, 0, 64, 256);
    return [c, x];
  };
  const [ce, xe] = mk('#000');
  for (let j = 0; j < 42; j++) for (let i = 0; i < 9; i++) if (r() < 0.42) {
    xe.fillStyle = r() < 0.7 ? `rgba(255,${180 + r() * 50},${110 + r() * 60},${0.4 + r() * 0.6})` : `rgba(180,215,255,${0.4 + r() * 0.6})`;
    xe.fillRect(4 + i * 6.4, 4 + j * 6, 3.6, 3);
  }
  const em = new THREE.CanvasTexture(ce);
  em.colorSpace = THREE.SRGBColorSpace;
  em.anisotropy = 8;
  // Up the tower is +z after lookAt, so the window texture runs along it.
  const box = new THREE.BoxGeometry(1, 1, 1).rotateX(Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, metalness: 0.35, emissiveMap: em, emissive: '#ffffff', emissiveIntensity: 2.1, envMapIntensity: 1.6 });
  const N = small ? 600 : 1150;
  const sn = new SimplexNoise({ random: rng(8) });
  g.add(instances(box, mat, N, (o, i) => {
    const p = onSphere(i, N);
    const k = Math.max(0, sn.noise3d(p.x * 2.1, p.y * 2.1, p.z * 2.1));
    const h = 0.12 + r() * 0.3 + Math.pow(k, 1.5) * (0.8 + r() * 2.6);
    o.position.copy(p).multiplyScalar(5.5 + h / 2);
    o.lookAt(p.multiplyScalar(40));
    o.rotateZ(r() * 0.2);
    o.scale.set(0.16 + r() * 0.24, 0.16 + r() * 0.24, h);
    return ['#69778a', '#94887a', '#44505c', '#aab4bd'][Math.floor(r() * 4)];
  }));
  g.userData.tick = (t) => { g.rotation.set(0.3, 0.6 + t * 0.06, 0.2); };
  return g;
}

// In route order. Each is built only when its turn comes, to keep the frames in between smooth.
export const worldMakers = (bake, images, small) => [() => towers(bake, small), () => footage(bake), () => pictures(bake, images), machine];

export function makeAsteroids(spots) {
  const g = new THREE.Group();
  const r = rng(63);
  const tex = 3;
  for (let k = 0; k < tex; k++) {
    const sn = new SimplexNoise({ random: rng(100 + k) });
    const geo = new THREE.IcosahedronGeometry(1, 7);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const v = V(0, 0, 0).fromBufferAttribute(p, i);
      let d = 1, f = 0.9, a = 0.3;
      for (let j = 0; j < 5; j++) { d += sn.noise3d(v.x * f, v.y * f, v.z * f) * a; f *= 2.2; a *= 0.45; }
      d -= Math.max(0, sn.noise3d(v.x * 2.3 + 9, v.y * 2.3, v.z * 2.3) - 0.35) * 0.5;
      p.setXYZ(i, v.x * d * 1.25, v.y * d * 0.85, v.z * d);
    }
    // Shared vertices are split in this geometry, so take smooth normals from position.
    geo.deleteAttribute('uv');
    geo.deleteAttribute('normal');
    const merged = mergeByPosition(geo);
    merged.computeVertexNormals();
    const mine = spots.filter((_, i) => i % tex === k);
    g.add(instances(merged, new THREE.MeshStandardMaterial({ color: '#7d7168', roughness: 0.94, envMapIntensity: 1.3 }), mine.length, (o, i) => {
      o.position.copy(mine[i].p);
      o.scale.setScalar(mine[i].s);
      o.rotation.set(r() * 6, r() * 6, r() * 6);
      return ['#b3a497', '#948a83', '#c2ab94'][i % 3];
    }, false));
  }
  return g;
}

function mergeByPosition(geo) {
  const p = geo.attributes.position;
  const seen = new Map();
  const pos = [];
  const index = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    if (!seen.has(key)) { seen.set(key, pos.length / 3); pos.push(p.getX(i), p.getY(i), p.getZ(i)); }
    index.push(seen.get(key));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setIndex(index);
  return out;
}

export const starSpot = (i, n) => {
  const arm = i % 2;
  const k = Math.floor(i / 2) / (n / 2 - 1);
  const r = 11.5 + k * 21;
  const a = arm * Math.PI + r * 0.115 + 0.35;
  return V(Math.cos(a) * r, 0.6, Math.sin(a) * r);
};

export function makeGalaxy(skillCount, small) {
  const g = new THREE.Group();
  g.scale.setScalar(0.76);
  const r = rng(77);
  const gauss = () => (r() + r() + r() + r() - 2) / 1.2;
  const pal = ['#ffe2b0', '#ffb877', '#e88a7a', '#86a8ff', '#7f9dff'].map((c) => new THREE.Color(c));
  const u = { uPx: { value: 1 } };
  const cloud = (N, make, frag, blend) => {
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const [p, c, s] = make(i);
      p.toArray(pos, i * 3); c.toArray(col, i * 3); size[i] = s;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('colour', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const m = new THREE.Points(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: blend, uniforms: u,
      vertexShader: `attribute vec3 colour; attribute float size; uniform float uPx; varying vec3 vC;
        void main(){ vC=colour; vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; gl_PointSize=clamp(size*uPx*170./-m.z,1.,220.); }`,
      fragmentShader: `varying vec3 vC; void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; ${frag} }`,
    }));
    m.frustumCulled = false;
    g.add(m);
  };
  const at = (i, spreadK, thick) => {
    const R = Math.pow(r(), 1.35) * 44;
    const spread = 0.13 + 2.2 / (R + 3);
    const field = r() < 0.25 ? r() * 6.283 : (i % 2) * Math.PI + R * 0.115 + 0.35 + gauss() * spread * spreadK;
    return [R, V(Math.cos(field) * R + gauss() * 0.7, gauss() * (thick + 4.4 * Math.exp(-R / 4.5)), Math.sin(field) * R + gauss() * 0.7)];
  };
  const tone = (R) => {
    const t = Math.min(3.99, (R / 44) * 4 + r() * 0.8);
    return C.copy(pal[Math.floor(t)]).lerp(pal[Math.floor(t) + 1], t % 1).clone();
  };
  // Glowing gas, then dark dust along the inside of the arms, then stars
  cloud(small ? 900 : 1900, (i) => { const [R, p] = at(i, 1.5, 0.3); return [p, tone(R).multiplyScalar(0.02 + 0.02 * Math.exp(-R / 9)), 9 + r() * 13]; },
    'gl_FragColor=vec4(vC*pow(1.-d,1.7),1.);', THREE.AdditiveBlending);
  cloud(small ? 28000 : 70000, (i) => { const [R, p] = at(i, 1.9, 0.5); const b = Math.pow(r(), 9); return [p, tone(R).multiplyScalar((0.2 + r() * 0.4 + b * 2.4) * (R < 9 ? 0.3 + R / 13 : 1)), 0.32 + b * 2.4]; },
    'gl_FragColor=vec4(vC*pow(1.-d,1.4),1.);', THREE.AdditiveBlending);
  cloud(1, () => [V(0, 0, 0), new THREE.Color(0.55, 0.38, 0.22), 50], 'gl_FragColor=vec4(vC*(pow(1.-d,3.2)*1.1),1.);', THREE.AdditiveBlending);
  cloud(skillCount, (i) => [starSpot(i, skillCount), new THREE.Color(5, 4.6, 4), 3.4],
    'vec2 q=abs(gl_PointCoord-.5)*2.; float s=exp(-d*7.)*1.5+exp(-q.x*22.)*exp(-q.y*3.4)*.7+exp(-q.y*22.)*exp(-q.x*3.4)*.7; gl_FragColor=vec4(vC*s*(1.-d),1.);', THREE.AdditiveBlending);
  g.userData.px = u.uPx;
  return g;
}
