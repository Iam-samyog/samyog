import * as THREE from 'three';
import { GLSL_NOISE, sun, V, rng } from './util';
import { gate, tiles } from './bake';

const SPACE = `
varying vec3 vD;
${GLSL_NOISE}
float cell(vec3 d, float s, float cut){
  vec3 p=d*s, i=floor(p); vec3 o=h3(i)*.5+.5; vec3 c=i+.25+.5*o; float k=fract(o.x*91.7+o.y*17.3);
  return k<cut ? 0. : exp(-dot(p-c,p-c)*60.)*pow((k-cut)/(1.-cut),3.);
}
void main(){
  vec3 d=normalize(vD);
  vec3 w=vec3(fbm(d*1.5,5),fbm(d*1.5+7.,5),fbm(d*1.5+13.,5));
  float a=fbm(d*1.9+w*1.7,9), b=fbm(d*2.6-w*1.4+20.,9), f=ridge(d*2.6+w*1.5,8);
  float band=exp(-pow(dot(d,normalize(vec3(.25,.9,.35)))*2.6+w.x*.7,2.));
  vec3 c=vec3(.0022,.003,.0075);
  float n1=pow(smoothstep(-.02,.5,a+.1*band),2.6), n2=pow(smoothstep(.02,.5,b),2.6);
  vec3 hueA=mix(vec3(.05,.13,.42),vec3(.42,.07,.30),smoothstep(-.4,.4,w.y+d.x*.5));
  vec3 hueB=mix(vec3(.03,.30,.32),vec3(.62,.22,.06),smoothstep(-.4,.4,w.z-d.z*.4));
  c+=hueA*n1*(.35+f*1.3)*.62+hueB*n2*(.25+f*1.5)*.5;
  c+=vec3(.9,.72,.6)*pow(n1*n2,.8)*f*.6;
  c+=vec3(.045,.045,.07)*band*(.2+f*.8);
  c*=mix(1.,.16,smoothstep(.02,.34,fbm(d*3.4+w*2.2+40.,8))*band); // dust lanes
  float s=cell(d,150.,.9)*2.4+cell(d,75.,.975)*5.+cell(d,230.,.72)*(.5+band*2.);
  c+=s*mix(vec3(1.,.72,.5),vec3(.65,.8,1.),h3(floor(d*60.)).x*.5+.5);
  gl_FragColor=vec4(c,1.);
}`;

export function bakeSpace(renderer, small, queue) {
  const rt = new THREE.WebGLCubeRenderTarget(small ? 768 : 1536, { type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter });
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: SPACE,
  })));
  const eye = new THREE.CubeCamera(0.1, 10, rt);
  eye.coordinateSystem = renderer.coordinateSystem;
  eye.updateCoordinateSystem();
  eye.updateMatrixWorld(true);
  renderer.initRenderTarget(rt);
  renderer.setRenderTarget(rt);
  const built = renderer.compileAsync(s, eye.children[0]);
  renderer.setRenderTarget(null);
  queue.push(gate(built), ...tiles(renderer, rt, small ? 384 : 512, (f) => renderer.render(s, eye.children[f]), 6));
  return rt.texture;
}

// Air near the ground, thinning to vacuum, with the nebulae behind it.
export function makeSky(space) {
  const u = { uSpace: { value: space }, uHigh: { value: 0 }, uOut: { value: 0 }, uTurn: { value: new THREE.Matrix3() }, uDim: { value: 1 } };
  const m = new THREE.Mesh(new THREE.SphereGeometry(700, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: u,
    vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
      varying vec3 vD; uniform samplerCube uSpace; uniform float uHigh,uOut,uDim; uniform mat3 uTurn;
      void main(){
        vec3 d=normalize(vD); float y=max(d.y,0.), h=uHigh;
        vec3 zen=mix(vec3(.05,.17,.5),vec3(.006,.022,.10),h), hor=mix(vec3(.5,.68,.9),vec3(.30,.56,.92),h);
        vec3 c=mix(zen,hor,exp(-y*mix(4.2,7.5,h)));
        // The daytime sun stands high behind the camera, so only its glow ever reaches the frame
        float g=max(dot(d,normalize(vec3(-.75,.8,.42))),0.);
        c+=(vec3(.9,.85,.7)*pow(g,8.)*.25+vec3(9.,8.4,7.2)*pow(g,900.))*(1.-h);
        vec3 s=textureCube(uSpace,uTurn*d).rgb;
        c=mix(c+s*.3*smoothstep(.2,.9,y)*h,s*uDim,uOut);
        gl_FragColor=vec4(c,1.);
      }`,
  }));
  m.renderOrder = -10;
  m.frustumCulled = false;
  m.userData.u = u;
  return m;
}

export function makeAtmosphere(radius, colour, strength = 1, thick = 1.16) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius * thick, 64, 48), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uC: { value: new THREE.Color(colour) }, uK: { value: strength }, uR: { value: radius }, uSun: sun, uMid: { value: V(0, 0, 0) } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `
      varying vec3 vW; uniform vec3 uC,uSun,uMid; uniform float uK,uR;
      void main(){
        // How close this line of sight passes to the surface decides how much air it crosses.
        vec3 r=normalize(vW-cameraPosition), o=cameraPosition-uMid; float b=dot(o,r); vec3 q=o-b*r; float d=length(q)/uR;
        float a=exp(-max(d-1.,0.)*26./${(thick - 1).toFixed(3)}*.16)*smoothstep(${thick.toFixed(3)},1.,d);
        float l=smoothstep(-.35,.7,dot(normalize(q),uSun));
        gl_FragColor=vec4(uC*a*uK*(.05+l*1.5),1.);
      }`,
  }));
  m.onBeforeRender = () => { m.material.uniforms.uMid.value.setFromMatrixPosition(m.matrixWorld); };
  return m;
}

export function haze(colour, strength = 1) {
  // Air seen over the disc of the planet itself, thickest at the limb.
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uC: { value: new THREE.Color(colour) }, uK: { value: strength }, uSun: sun },
    vertexShader: 'varying vec3 vN,vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 vN,vW; uniform vec3 uC,uSun; uniform float uK;
      void main(){ vec3 n=normalize(vN); float f=pow(1.-max(dot(n,normalize(cameraPosition-vW)),0.),2.6);
        gl_FragColor=vec4(uC*f*uK*smoothstep(-.25,.6,dot(n,uSun)),1.); }`,
  });
}

// Soft lit puffs used for cloud decks, launch smoke and exhaust.
let puffMap;
function puffTexture() {
  if (puffMap) return puffMap;
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d');
  const r = rng(12);
  x.fillStyle = '#000';
  x.fillRect(0, 0, n, n);
  x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 420; i++) {
    const a = r() * 6.283;
    const R = Math.pow(r(), 0.7) * 78;
    const s = 8 + r() * 34 * (1 - R / 120);
    const px = 128 + Math.cos(a) * R;
    const py = 128 + Math.sin(a) * R * 0.85;
    const g = x.createRadialGradient(px, py, 0, px, py, s);
    const k = 0.05 + r() * 0.1;
    g.addColorStop(0, `rgba(255,255,255,${k})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, n, n);
  }
  puffMap = new THREE.CanvasTexture(c);
  return puffMap;
}

export function makePuffs(count, { lit, shade, alpha = 1, add = false }) {
  const m = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 12), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uMap: { value: puffTexture() }, uLit: { value: new THREE.Color(lit) }, uShade: { value: new THREE.Color(shade) }, uA: { value: alpha } },
    vertexShader: `
      varying vec2 vUv,vP; varying vec3 vK; varying float vF;
      void main(){
        vec4 c=viewMatrix*modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        vec2 s=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
        vP=position.xy; float a=float(gl_InstanceID)*2.4; vec2 q=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy*.72; vUv=q*.5+.5;
        vK=vec3(1.,0.,0.);
        #ifdef USE_INSTANCING_COLOR
          vK=instanceColor;
        #endif
        c.xy+=position.xy*s; vF=smoothstep(1.5,14.,-c.z); gl_Position=projectionMatrix*c;
      }`,
    fragmentShader: `
      varying vec2 vUv,vP; varying vec3 vK; varying float vF; uniform sampler2D uMap; uniform vec3 uLit,uShade; uniform float uA;
      void main(){
        float t=texture2D(uMap,vUv).r, e=1.-smoothstep(.55,1.,length(vP));
        float a=smoothstep(.10,.75,t)*e*uA*vK.r*vF; if(a<.004) discard;
        float l=smoothstep(-.75,.8,vP.y*.8-vP.x*.35+(t-.5)*1.1);
        gl_FragColor=vec4(mix(uShade,uLit,l)+vec3(3.2,1.15,.28)*vK.g,a);
      }`,
  }), count);
  m.frustumCulled = false;
  return m;
}
