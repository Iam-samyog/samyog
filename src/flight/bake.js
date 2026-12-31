import * as THREE from 'three';
import { GLSL_NOISE } from './util';

// Planet surfaces are painted once by the GPU, then used as ordinary textures.
const FRAG = `
precision highp float;
in vec2 vUv;
layout(location=0) out vec4 oMap;
#if OUTS > 1
layout(location=1) out vec4 oRelief;
#endif
#if OUTS > 2
layout(location=2) out vec4 oGlow;
#endif
uniform float uSeed;
uniform vec3 uA, uB, uC, uD;
${GLSL_NOISE}
vec3 h33(vec3 p){ return h3(p)*.5+.5; }
vec2 craters(vec3 p){
  vec3 i=floor(p), f=fract(p); float h=0., ray=0.;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
    vec3 g=vec3(x,y,z), o=h33(i+g); float r=.18+.3*o.x*o.y; float d=length(g+o-f)/r;
    if(d<1.6){ h += (d<1. ? (d*d-1.)*.9 : 0.) + .55*exp(-pow((d-1.02)*5.,2.)); ray += exp(-d*d*2.)*.4; }
  }
  return vec2(h, ray);
}
void main(){
  float ph=vUv.x*6.2831853, th=(1.-vUv.y)*3.14159265;
  vec3 d=vec3(-cos(ph)*sin(th), cos(th), sin(ph)*sin(th));
  vec3 p=d+uSeed*3.17, col=vec3(0.), em=vec3(0.); float h=.5, ro=.9;
#if KIND == 0
  { // oceans and continents
    vec3 w=vec3(fbm(p*1.6,5),fbm(p*1.6+9.,5),fbm(p*1.6+19.,5));
    float c=fbm(p*1.35+w*.9,9)+.02, m=ridge(p*4.+w,8);
    float land=smoothstep(.0,.012,c);
    float dry=smoothstep(-.15,.25,fbm(p*2.3+4.,5)+.25-abs(d.y)*.5);
    vec3 g=mix(uB,uC,dry); g=mix(g,uD,smoothstep(.45,.8,m)*.8); g*=.75+.6*fbm(p*18.,5)+.3*m;
    vec3 sea=mix(uA,uA*2.6+vec3(0.,.03,.03),smoothstep(-.09,0.,c));
    col=mix(sea,g,land);
    float ice=smoothstep(.76,.84,abs(d.y)+fbm(p*5.,5)*.22); col=mix(col,vec3(.8,.86,.92),ice);
    h=.35+land*(.12+m*.4*smoothstep(0.,.2,c)); ro=mix(.32,.92,max(land,ice));
  }
#elif KIND == 1
  { // gas giant
    float y=d.y; vec3 q=vec3(d.x,d.y*3.,d.z)*1.4+uSeed;
    float tw=fbm(q*1.6,6)*.13+fbm(q*5.+fbm(q*3.,4)*2.,6)*.05;
    float l=y+tw*(1.-y*y*.6);
    float b1=sin(l*17.+uSeed)*.5+.5, b2=sin(l*41.+2.)*.5+.5, b3=gn(vec3(l*60.,uSeed,1.))*.5+.5;
    col=mix(uA,uB,smoothstep(.2,.8,b1)); col=mix(col,uC,b2*.42); col=mix(col,uD,smoothstep(.55,.9,b3)*.5);
    float fine=fbm(vec3(d.x*4.,l*46.,d.z*4.)+fbm(q*7.,4),6); col*=1.+fine*.7;
    vec3 sc=normalize(vec3(-.35,-.32,.86)); vec3 dd=d-sc; dd.y*=1.9; float s=length(dd);
    float sw=fbm(vec3(atan(dd.y,dd.x)*1.+s*22.,s*16.,1.),5);
    col=mix(col,mix(uD,uA*1.2,.5+sw),smoothstep(.27,.17,s)*.9); col*=1.-.4*exp(-pow((s-.25)*24.,2.));
    col=mix(col,col*.55,smoothstep(.75,1.,abs(y))); h=.5+fine*.12; ro=.85;
  }
#elif KIND == 2
  { // cratered rock
    vec2 c=craters(p*3.)*1.+craters(p*7.+5.)*.5+craters(p*17.+2.)*.25; float f=fbm(p*3.,8);
    h=.5+c.x*.22+f*.3; col=mix(uA,uB,smoothstep(-.25,.25,f+fbm(p*1.1,4)))*(1.+c.x*.35+c.y*.5+fbm(p*30.,4)*.5); ro=.95;
  }
#elif KIND == 3
  { // city planet, brightest at night
    float dens=smoothstep(-.1,.38,fbm(p*2.2,6)+.13), f=fbm(p*7.,7);
    col=mix(uA,uB,dens)*(.8+f); vec3 c=p*26.; vec3 e1=abs(fract(c+fbm(p*6.,3)*1.5)-.5);
    float road=1.-smoothstep(0.,.055,min(e1.x,min(e1.y,e1.z)));
    float lights=step(.62,h33(floor(p*150.)).x)*h33(floor(p*150.)+3.).y;
    float hub=pow(smoothstep(.1,.5,fbm(p*3.6+2.,6)+.18),2.);
    em=(mix(uC,uD,h33(floor(p*60.)).z)*lights*1.6*dens+uC*road*.9*dens)*(.25+hub*2.4); h=.5+f*.12; ro=.55;
  }
#else
  { // cloud cover
    vec3 w=vec3(fbm(p*2.,5),fbm(p*2.+5.,5),fbm(p*2.+11.,5));
    float c=fbm(p*2.2+w*1.7+vec3(0.,d.y*2.,0.),9); col=vec3(pow(smoothstep(.03,.46,c),1.2));
  }
#endif
  oMap=vec4(max(col,0.),1.);
#if OUTS > 1
  oRelief=vec4(h,ro,h,1.);
#endif
#if OUTS > 2
  oGlow=vec4(em,1.);
#endif
}`;

// Paints a render target a square at a time, one square per job, so no single frame has to wait for all of it.
export function tiles(renderer, target, size, draw, faces = 1) {
  const jobs = [], { width: W, height: H } = target;
  const maps = target.textures;
  maps.forEach((t) => { t.generateMipmaps = false; });
  for (let f = 0; f < faces; f++) for (let y = 0; y < H; y += size) for (let x = 0; x < W; x += size) {
    jobs.push(() => {
      // Mipmaps are made once, along with the last square
      if (f === faces - 1 && y + size >= H && x + size >= W) maps.forEach((t) => { t.generateMipmaps = true; });
      target.scissorTest = true;
      target.scissor.set(x, y, size, size);
      renderer.setRenderTarget(target, f);
      draw(f);
      renderer.setRenderTarget(null);
    });
  }
  return jobs;
}

// A job that holds the queue until the driver has finished preparing something in the background
export function gate(promise) {
  const job = () => {};
  job.wait = true;
  promise.catch(() => {}).then(() => { job.wait = false; });
  return job;
}

export function makeBaker(renderer, small, queue) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const cam = new THREE.Camera();
  const base = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: 'out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    depthTest: false,
  });
  return ({ kind, seed = 1, colours = ['#000', '#000', '#000', '#000'], size = 2048, emissive }) => {
    const w = small ? size / 2 : size;
    const count = kind === 4 ? 1 : emissive ? 3 : 2;
    const mat = base.clone();
    mat.defines = { KIND: kind, OUTS: count };
    mat.fragmentShader = FRAG;
    mat.uniforms = { uSeed: { value: seed } };
    ['uA', 'uB', 'uC', 'uD'].forEach((k, i) => { mat.uniforms[k] = { value: new THREE.Color(colours[i]) }; });
    const target = new THREE.WebGLRenderTarget(w, w / 2, {
      count, type: THREE.HalfFloatType, minFilter: THREE.LinearMipmapLinearFilter,
      wrapS: THREE.RepeatWrapping, depthBuffer: false, anisotropy: 8,
    });
    quad.material = mat;
    renderer.setRenderTarget(target);
    const built = renderer.compileAsync(quad, cam);
    renderer.setRenderTarget(null);
    queue.push(gate(built), ...tiles(renderer, target, small ? 256 : 512, () => { quad.material = mat; renderer.render(quad, cam); }), () => mat.dispose());
    const [map, relief, glow] = target.textures;
    return kind === 4 ? map : { map, relief, emissive: glow };
  };
}

export const surface = (t, { bump = 1, ...rest } = {}) => new THREE.MeshStandardMaterial({
  map: t.map, bumpMap: t.relief, bumpScale: bump, roughnessMap: t.relief, roughness: 1, metalness: 0, envMapIntensity: 0.25,
  ...(t.emissive && { emissiveMap: t.emissive, emissive: '#ffffff' }), ...rest,
});
