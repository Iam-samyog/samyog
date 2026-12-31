import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { landFiles } from './land';
import { GLSL_NOISE, V, rng } from './util';

// Heights and surface maps carved by tools/mountains.c
export async function loadLand(renderer, name) {
  const [bin, blob] = await landFiles[name];
  const img = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  // Six grey tiles become two textures: slope x/z, open sky, sunlight; then snow and gullies
  const W = img.width / 2, H = img.height / 3;
  const sheet = new THREE.Texture(img);
  sheet.flipY = false; sheet.generateMipmaps = false; sheet.minFilter = sheet.magFilter = THREE.NearestFilter; sheet.needsUpdate = true;
  const cam = new THREE.Camera();
  const pack = (list) => {
    const pick = [0, 1, 2, 3].map((k) => (k in list ? `texture2D(uSheet,(vUv+vec2(${list[k] % 2}.,${list[k] >> 1}.))/vec2(2.,3.)).r` : '0.'));
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uSheet: { value: sheet } }, depthTest: false, blending: THREE.NoBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `varying vec2 vUv; uniform sampler2D uSheet; void main(){ gl_FragColor=vec4(${pick.join(',')}); }`,
    }));
    quad.frustumCulled = false;
    const t = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
    renderer.setRenderTarget(t);
    renderer.render(quad, cam);
    renderer.setRenderTarget(null);
    quad.geometry.dispose(); quad.material.dispose();
    return t.texture;
  };
  const out = { heights: new Uint16Array(bin), shape: pack([0, 1, 2, 3]), cover: pack([4, 5]) };
  sheet.dispose(); img.close();
  return out;
}

const LAND = `
varying vec3 vWp; varying vec2 vLand; uniform sampler2D uShape,uCover; uniform float uWild; float gSun,gSky; ${GLSL_NOISE}`;

function terrain({ heights, shape, cover }, { w, d, small, wild }) {
  const nx = 512, nz = heights.length / nx, step = small ? 2 : 1;
  const cols = Math.ceil(nx / step), rows = Math.ceil(nz / step);
  const g = new THREE.PlaneGeometry(w, d, cols - 1, rows - 1).rotateX(-Math.PI / 2);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = Math.min(nx - 1, i * step), b = Math.min(nz - 1, j * step), n = j * cols + i;
    p.setXYZ(n, (a / (nx - 1) - 0.5) * w, heights[b * nx + a] / 500 - 10, (b / (nz - 1) - 0.5) * d);
    uv.setXY(n, a / (nx - 1), b / (nz - 1));
  }
  g.computeBoundingSphere();
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.8 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uShape: { value: shape }, uCover: { value: cover }, uWild: { value: wild } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec2 vLand;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp=(modelMatrix*vec4(position,1.)).xyz; vLand=uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${LAND}`)
      .replace('#include <color_fragment>', `
        vec4 shp=texture2D(uShape,vLand), cov=texture2D(uCover,vLand);
        vec3 wn=vec3(shp.xy*2.-1.,0.); wn=vec3(wn.x,sqrt(max(.02,1.-dot(wn.xy,wn.xy))),wn.y);
        gSky=shp.b; gSun=shp.a;
        float nearby=clamp(1.-length(vViewPosition)/120.,0.,1.);
        float steep=smoothstep(.93,.6,wn.y);
        float grain=fbm(vWp*vec3(1.3,1.3,1.3),5), broad=gn(vWp*.11);
        // Tilted beds of darker and paler rock, broken up by the noise
        float bed=vWp.y*.62+vWp.x*.13+broad*2.6+grain*1.3;
        float strata=gn(vec3(bed*1.1,2.,5.))*.6+gn(vec3(bed*3.7,8.,1.))*.4;
        vec3 rock=mix(vec3(.075,.068,.07),vec3(.235,.2,.18),clamp(.5+strata*1.1+broad*.4,0.,1.));
        vec3 scree=mix(vec3(.15,.128,.11),vec3(.24,.205,.17),clamp(.5+grain*1.4,0.,1.));
        vec3 land=mix(scree,rock,clamp(steep+strata*.35,0.,1.));
        land=mix(land,vec3(.25,.21,.175),cov.g*cov.g*(1.-steep)*.6);
        land*=1.+.8*grain;
        // Snow edge follows the rock's own roughness
        float snow=smoothstep(.36,.62,cov.r+grain*.55*uWild-strata*.12);
        diffuseColor.rgb=mix(land,vec3(.86,.89,.94)*(1.+grain*.08),snow);
        diffuseColor.rgb*=mix(1.,.55+.45*gSky,.6);`)
      .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize((viewMatrix*vec4(wn,0.)).xyz); vec3 nonPerturbedNormal=normal;')
      .replace('#include <normal_fragment_maps>', `
        { // Finer relief than the maps hold: tilt by the slope of the grain between neighbouring pixels
          vec3 px=dFdx(-vViewPosition), py=dFdy(-vViewPosition);
          vec3 r1=cross(py,normal), r2=cross(normal,px); float det=dot(px,r1);
          vec3 gr=sign(det)*(dFdx(grain)*r1+dFdy(grain)*r2)/max(abs(det),1e-6); float gl=length(gr);
          normal=normalize(normal-gr*min(1.,2./max(gl,1e-4))*(.12+.55*nearby)*(1.-snow*.75)); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.96,.62,snow);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directDiffuse*=gSun; reflectedLight.directSpecular*=gSun;
        // Light bounced around inside the snow keeps its shadows blue rather than black
        reflectedLight.indirectDiffuse*=gSky*(1.+snow*.35); reflectedLight.indirectSpecular*=gSky*gSky;`);
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  return mesh;
}

export function makePad(small, maps, far) {
  const g = new THREE.Group();
  const land = terrain(maps, { w: 460, d: 230, small, wild: 1 });
  land.position.y = -4.35;
  land.position.z = -80;
  g.add(land);
  // A second range beyond the first, half lost in the morning haze
  const back = terrain(far, { w: 900, d: 300, small: true, wild: 1 });
  back.scale.y = 0.72; back.position.set(60, -24, -330);
  g.add(back);

  const r = rng(7);
  const rock = mergeVertices(new THREE.IcosahedronGeometry(1, 4).deleteAttribute('uv').deleteAttribute('normal'));
  const rp = rock.attributes.position;
  const rn = new SimplexNoise({ random: rng(5) });
  for (let i = 0; i < rp.count; i++) {
    const v = V(0, 0, 0).fromBufferAttribute(rp, i);
    v.multiplyScalar(1 + rn.noise3d(v.x * 1.3, v.y * 1.3, v.z * 1.3) * 0.4);
    rp.setXYZ(i, v.x, v.y * 0.7, v.z);
  }
  rock.computeVertexNormals();
  const rocks = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({ color: '#5d5047', roughness: 0.95 }), 420);
  const o = new THREE.Object3D();
  for (let i = 0; i < 420; i++) {
    const a = r() * 6.283, R = 7.5 + r() * r() * 60;
    o.position.set(Math.cos(a) * R * 1.4, -4.25, Math.sin(a) * R - 8);
    o.scale.setScalar(0.06 + Math.pow(r(), 5) * 1.3);
    o.rotation.set(r() * 3, r() * 6, r() * 3);
    o.updateMatrix();
    rocks.setMatrixAt(i, o.matrix);
  }
  rocks.castShadow = rocks.receiveShadow = true;
  g.add(rocks);

  const concrete = new THREE.MeshStandardMaterial({ color: '#8d8880', roughness: 0.88 });
  const steel = new THREE.MeshStandardMaterial({ color: '#8f2b1c', roughness: 0.5, metalness: 0.55 });
  const grey = new THREE.MeshStandardMaterial({ color: '#80858c', roughness: 0.4, metalness: 0.9 });
  // Everything fixed to the ground is merged into one mesh per material
  const parts = new Map();
  const keep = (geo, mat) => parts.set(mat, [...(parts.get(mat) || []), geo]);
  const rubber = new THREE.MeshStandardMaterial({ color: '#17181b', roughness: 0.6 });
  const put = (geo, mat, x, y, z) => keep(geo.translate(x, y, z), mat);
  put(new THREE.CylinderGeometry(5.6, 6.4, 0.5, 64), concrete, 0, -4.15, 0);
  put(new THREE.CylinderGeometry(2.6, 2.8, 0.35, 48), grey, 0, -3.8, 0);
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 3.6, 1.6) });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 6.283;
    put(new THREE.SphereGeometry(0.06, 10, 8), lamp, Math.cos(a) * 5.3, -3.86, Math.sin(a) * 5.3);
  }

  const beam = (a, b, rad = 0.05, mat = steel) => {
    const d = V(0, 0, 0).subVectors(b, a);
    const mid = a.clone().addScaledVector(d, 0.5);
    const geo = new THREE.CylinderGeometry(rad, rad, d.length(), 8);
    keep(geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize())).translate(mid.x, mid.y, mid.z), mat);
  };
  // Launch tower
  const tx = 4.1, h = 0.62, bays = 10, rise = 1.12, y0 = -4;
  const corner = (i, y) => V(tx + (i % 2 ? h : -h), y, i < 2 ? -h : h);
  for (let i = 0; i < 4; i++) beam(corner(i, y0), corner(i, y0 + bays * rise), 0.085);
  for (let k = 0; k < bays; k++) {
    const y = y0 + k * rise;
    for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0]]) {
      beam(corner(a, y + rise), corner(b, y + rise), 0.045);
      beam(corner(k % 2 ? a : b, y), corner(k % 2 ? b : a, y + rise), 0.032);
    }
    if (k % 3 === 2) put(new THREE.BoxGeometry(1.5, 0.05, 1.5), grey, tx, y + rise, 0);
  }
  const top = y0 + bays * rise;
  // Access arms, with the fuel and power lines that feed the rocket
  for (const [y, x0] of [[0.4, 1.85], [3.6, 0.8]]) {
    const len = tx - h - x0;
    put(new THREE.BoxGeometry(len, 0.07, 0.5), grey, x0 + len / 2, y, 0);
    for (const z of [-0.25, 0.25]) {
      beam(V(x0, y + 0.45, z), V(tx - h, y + 0.45, z), 0.022, grey);
      for (let q = 0; q <= 4; q++) beam(V(x0 + (q / 4) * len, y, z), V(x0 + (q / 4) * len, y + 0.45, z), 0.016, grey);
      beam(V(x0 + 0.1, y - 0.03, z), V(tx - h, y - 0.7, z), 0.028);
    }
    for (const [z, sag, rad] of [[0.12, 0.5, 0.05], [-0.05, 0.75, 0.038], [0.2, 0.95, 0.026]]) {
      const curve = new THREE.QuadraticBezierCurve3(V(x0 - 0.05, y - 0.2, z), V(x0 + len * 0.45, y - 0.3 - sag, z + 0.1), V(tx - h, y - 0.15, z));
      put(new THREE.TubeGeometry(curve, 24, rad, 8), rubber, 0, 0, 0);
    }
  }
  beam(V(tx, top, 0), V(tx, top + 2.2, 0), 0.03, grey);
  put(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 0.6, 0.3) }), tx, top + 2.25, 0);

  // Prayer flags
  const colours = ['#1f4fa8', '#e8e2d4', '#b3261a', '#1f7a43', '#e0a21c'];
  const flags = [];
  const cloth = new THREE.PlaneGeometry(0.44, 0.5, 6, 6).translate(0, -0.25, 0);
  for (const [end, n] of [[V(18, -4, 6), 30], [V(-17, -4, -9), 38], [V(26, -4, -14), 36]]) {
    const start = V(tx, top, 0);
    const at = (t) => start.clone().lerp(end, t).add(V(0, -Math.sin(Math.PI * t) * 1.6, 0));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.7) / (n + 0.6);
      const f = new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ color: colours[i % 5], roughness: 0.9, side: THREE.DoubleSide, emissive: colours[i % 5], emissiveIntensity: 0.12 }));
      f.position.copy(at(t));
      f.rotation.y = -Math.atan2(end.z, end.x - tx);
      f.userData.phase = i * 0.7;
      f.castShadow = true;
      flags.push(f);
      g.add(f);
      if (i < n - 1) beam(at(t), at((i + 1.7) / (n + 0.6)), 0.008, grey);
    }
  }
  for (const [mat, list] of parts) {
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = m.receiveShadow = !mat.isMeshBasicMaterial;
    g.add(m);
  }
  g.userData.flags = flags;
  return g;
}

export function makeSummit(small, maps) {
  const m = terrain(maps, { w: 520, d: 210, small, wild: 0.6 });
  m.position.set(10, 50, -140);
  return m;
}
