import * as THREE from 'three';
import { GLSL_NOISE } from './util';

const RS = 2.15; // event horizon, world units
const REACH = 25;

// Each pixel follows a ray of light as gravity bends it, so the far side of the disc
// appears above and below the hole and the stars behind it are smeared into arcs.
export function makeBlackHole(space, turn, small) {
  const u = { uT: { value: 0 }, uSpace: { value: space }, uTurn: turn, uMid: { value: new THREE.Vector3() }, uDim: { value: 1 } };
  const tilt = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.07, 0, -0.2))).transpose();
  u.uTilt = { value: tilt };
  const m = new THREE.Mesh(new THREE.SphereGeometry(REACH, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: u, defines: { STEPS: small ? 64 : 110 },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `
      varying vec3 vW; uniform float uT,uDim; uniform vec3 uMid; uniform samplerCube uSpace; uniform mat3 uTurn,uTilt;
      ${GLSL_NOISE}
      vec4 disc(vec3 p, vec3 rd){
        float r=length(p.xz); float k=(r-2.7)/(8.2-2.7); if(k<0.||k>1.) return vec4(0.);
        float om=1.9*pow(r,-1.5), a=atan(p.z,p.x);
        // Two phases cross-faded, so the gas shears for ever without winding up.
        float s=0.; for(int i=0;i<2;i++){ float ph=fract(uT*.045+float(i)*.5), w=1.-abs(ph*2.-1.); float an=a+om*(ph*22.+float(i)*9.);
          vec3 q=vec3(cos(an)*r*.55,sin(an)*r*.55,r*3.4+float(i)*7.); s+=w*(.55+.9*fbm(q,5)+.45*gn(vec3(r*11.,cos(an)*1.4,sin(an)*1.4))); }
        float edge=smoothstep(0.,.05,k)*pow(1.-k,1.5);
        float d=clamp(s,0.,1.6)*edge;
        vec3 vel=normalize(vec3(-p.z,0.,p.x)); float dop=pow(1./(1.+dot(vel,rd)*.52*pow(2.7/r,.5)),2.5);
        float heat=pow(1.-k,1.6);
        vec3 c=mix(vec3(1.,.16,.02),vec3(1.,.50,.16),smoothstep(.0,.5,heat)); c=mix(c,vec3(1.,.86,.66),smoothstep(.45,1.,heat*min(dop,1.6)));
        return vec4(c*d*dop*(.3+heat*1.15), clamp(d*1.7,0.,.97));
      }
      void main(){
        vec3 ro=(cameraPosition-uMid)/${RS.toFixed(2)}, rd=normalize(vW-cameraPosition), rd0=rd;
        float R=${(REACH / RS).toFixed(3)}, b=dot(ro,rd), h=b*b-dot(ro,ro)+R*R; if(h<0.) discard;
        vec3 p=ro+rd*max(-b-sqrt(h),0.);
        float imp=length(ro-b*rd)/R;
        p=uTilt*p; vec3 v=uTilt*rd; float h2=dot(cross(p,v),cross(p,v));
        vec3 col=vec3(0.); float T=1.; bool gone=false;
        for(int i=0;i<STEPS;i++){
          float r=length(p); if(r<1.){ gone=true; break; } if(r>R*1.02&&dot(p,v)>0.) break;
          float dt=clamp((r-.85)*.13,.035,.62);
          vec3 a=-1.5*h2*p/pow(r,5.); vec3 q=p+v*dt+.5*a*dt*dt; v+=a*dt;
          if(p.y*q.y<0.){ vec3 x=mix(p,q,p.y/(p.y-q.y)); vec4 g=disc(x,normalize(v)); col+=T*g.rgb; T*=1.-g.a; if(T<.02) break; }
          // Thin glow of gas around the disc plane
          float rr=length(q.xz); col+=T*vec3(1.,.38,.1)*.003*dt*exp(-abs(q.y)*5.)*smoothstep(9.,3.,rr)*step(2.2,rr);
          p=q;
        }
        if(!gone){ vec3 o=normalize(mix(normalize(v*uTilt),rd0,smoothstep(.62,.98,imp))); col+=T*textureCube(uSpace,uTurn*o).rgb*uDim; }
        gl_FragColor=vec4(col,1.);
      }`,
  }));
  m.renderOrder = -5;
  m.userData.tick = (t) => { u.uT.value = t; u.uMid.value.copy(m.position); };
  return m;
}
