import * as THREE from 'three';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One sun for everything: lights, atmospheres and clouds all read this.
export const sun = { value: V(-0.75, 0.35, 0.5).normalize() };

export const GLSL_NOISE = `
vec3 h3(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx)*2.-1.; }
float gn(vec3 p){
  vec3 i = floor(p), f = fract(p), u = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(dot(h3(i),f), dot(h3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),
                 mix(dot(h3(i+vec3(0,1,0)),f-vec3(0,1,0)), dot(h3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
             mix(mix(dot(h3(i+vec3(0,0,1)),f-vec3(0,0,1)), dot(h3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),
                 mix(dot(h3(i+vec3(0,1,1)),f-vec3(0,1,1)), dot(h3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z);
}
float fbm(vec3 p, int n){ float a=.5, s=0.; for(int i=0;i<10;i++){ if(i>=n) break; s+=a*gn(p); p=p*2.03+7.1; a*=.5; } return s; }
float ridge(vec3 p, int n){ float a=.5, s=0., w=1.; for(int i=0;i<10;i++){ if(i>=n) break; float v=1.-abs(gn(p))*1.6; v*=v*w; w=clamp(v*1.6,0.,1.); s+=a*v; p=p*2.07+3.7; a*=.5; } return s; }
`;
