import * as T from 'three';

export function motionUniforms() {
  return {
    clock: { value: 0 },
    flash: { value: 0 },
    scan: { value: 1000 },
    grow: { value: -2 },
    seal: { value: 0 },
    xray: { value: 0 },
    fade: { value: 1 },
    polish: { value: 0 },
    focus: { value: new T.Vector3() },
    normalAxis: { value: new T.Vector3() },
  };
}
type Uniforms = ReturnType<typeof motionUniforms>;
const uniforms = `uniform float clock,flash,scan,grow,seal,xray,fade,polish;uniform vec3 focus,normalAxis;`;
const common = `
float rand(vec2 p){return fract(52.982 * fract(dot(p,vec2(.06711056,.00583715))));}
float sat(float a){return clamp(a,0.,1.);}
float sq(float a){return a*a;}
float tri(float a){return abs(fract(a)-.5);}
float lattice(float v){float w=fwidth(v);return (1.-smoothstep(0.,max(.001,w),tri(v)))*(1.-smoothstep(.19,.54,w));}
float ridge(float d,float r){return r*r/(r*r+d*d);}
float axis(vec3 p){return dot(p-focus,vec3(-.1,-.32,.94));}
`;
const vertexShader = `attribute float cavity;varying float occlusion;varying vec3 vN,vP,home;
void main(){occlusion=cavity;vN=normalize(mat3(modelMatrix)*normal);vP=(modelMatrix*vec4(position,1.)).xyz;home=position;
gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}`;
export function chalk(knobs: Uniforms, part = false) {
  return new T.ShaderMaterial({
    uniforms: knobs,
    vertexShader,
    fragmentShader: `
  ${uniforms} ${common}
  varying float occlusion;varying vec3 vN,vP,home;
  void main(){
    vec3 V=normalize(cameraPosition-vP),N=normalize(vN),P=vP;
    float grain=rand(gl_FragCoord.xy)-.5;
    float ao=sat(occlusion);
    float fres=pow(sat(1.-dot(N,V)),3.);
    float l=sat(.23+.79*dot(N,normalize(vec3(-.69,.76,.64))));
    float r=pow(sat(dot(N,normalize(vec3(.93,.38,-.63)))),2.);
    float rim=pow(sat(dot(N,normalize(vec3(-.50,.81,-.82)))),1.7);
    float fill=sat(dot(N,normalize(vec3(.12,.08,1.))));
    float belt=ridge(P.y+.33*P.x-(polish*930.-180.),70.);
    vec3 clay=vec3(.175,.175,.18)+vec3(.73,.671,.567)*l+vec3(.108,.092,.087)*fill+
      vec3(.38,.437,.46)*r+vec3(.30,.32,.35)*rim+fres*vec3(.12,.13,.16);
    clay+=belt*(.07+.18*l)*vec3(1.,.91,.74);
    clay*=.21+.79*pow(ao,.66);
    float d0=dot(P-focus,normalAxis);
    float d=length(P-focus-normalAxis*d0);
    float z=P.y+.16*P.x-.09*P.z-scan;
    float grid=max(lattice(P.x*.175-P.z*.17),lattice(P.y*.173));
    vec3 optics=vec3(.36,.90,1.);
    vec3 coral=vec3(1.,.39,.22);
    float plane=1.-smoothstep(.15,.85,abs(z));
    float halo=ridge(z,15.);
    vec3 col=clay;
    col=mix(col,vec3(.05,.10,.125)+optics*(.22*l+.28*grid+.4*fres),xray*.91*sat(1.43-d/96.));
    col+=optics*(halo*(.22+.35*grid)+plane*.52);
    float socket=1.-smoothstep(18.,39.,d);
    float pulse=ridge(d0,2.5)*socket;
    col=mix(col,coral*(.7+.36*l),pulse*flash*.9);
    col+=coral*ridge(d0,10.)*flash*socket*.2;
    ${
      part
        ? `
    float w=axis(home)-grow;
    if(w < -2.)discard;
    float appear=smoothstep(-2.,5.,w);
    vec3 metal=(vec3(.07,.16,.20)+optics*(.46*l+.47*fres+.14*grid))*(.38+.67*ao);
    col=mix(metal,clay,seal);
    col=mix(vec3(.06,.13,.17),col,appear)+optics*(ridge(w-1.,2.)*.58+ridge(w,11.)*.22);
    `
        : ''
    }
    float sparkle=ridge(d0,1.6)*(1.-smoothstep(22.,45.,d))*fade;
    col+=vec3(.58,.91,1.)*(sparkle+.32*ridge(d0,14.)*socket*fade);
    col+=grain*.018;
    gl_FragColor=vec4(col,1.);
  }`,
  });
}
export function threads(knobs: Uniforms) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: knobs,
    wireframe: true,
    vertexShader,
    fragmentShader: `${uniforms} ${common} varying vec3 vP,vN,home;
    void main(){float w=axis(home)-grow;if(w < -19.||w>13.)discard;
    float a=(1.-smoothstep(0.,14.,abs(w+4.)))*smoothstep(.0,.36,dot(normalize(vN),normalize(cameraPosition-vP)));
    gl_FragColor=vec4(.43,.86,1.,a*.16);}`,
  });
}
export function cloud(knobs: Uniforms, raw: T.BufferGeometry) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', raw.attributes.position);
  g.setAttribute('normal', raw.attributes.normal);
  const dotMat = new T.ShaderMaterial({
    uniforms: knobs,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `${uniforms} varying float power;varying float sparkle;
    float rnd(float v){return fract(sin(v)*43758.5453);}
    void main(){
      float key=float(gl_VertexID);
      float a=rnd(key*.0171),b=rnd(key*1.43+10.),c=rnd(key*1.04+11.);
      float reveal=smoothstep(3.02,5.56,clock-.9*b+.56*position.z/70.);
      vec3 p=position;
      float u=1.-reveal;
      float theta=a*6.283+u*3.+.25*clock;
      vec3 flight=vec3(cos(theta)*74.-98.,sin(theta)*92.+4.,(c-.5)*94.);
      p+=u*u*flight+normal*u*(17.+12.*a);
      vec4 world=modelMatrix*vec4(p,1.);
      vec3 V=normalize(cameraPosition-world.xyz);
      float rim=max(0.,dot(normalize(mat3(modelMatrix)*normal),V));
      float projection=dot(position-focus,vec3(-.1,-.32,.94));
      float deposited=smoothstep(-12.,4.,projection-grow);
      power=(.14+.56*c)*(.10+.71*rim)*(1.-deposited)*smoothstep(3.02,4.58,clock-.63*a+.37*c);
      sparkle=step(.985,b);
      gl_Position=projectionMatrix*viewMatrix*world;
      gl_PointSize=(1.1+1.5*a+sparkle*2.9)*(1.+.52*u);
    }`,
    fragmentShader: `varying float power;varying float sparkle;
    void main(){float l=length(gl_PointCoord-.5);if(l>.5)discard;
      gl_FragColor=vec4(mix(vec3(.38,.85,1.),vec3(.96,.99,1.),sparkle),power*(1.-smoothstep(.05,.50,l)));}`,
  });
  const points = new T.Points(g, dotMat);
  points.frustumCulled = false;
  points.renderOrder = 3;
  return points;
}
export function bg(knobs: Uniforms) {
  const mat = new T.ShaderMaterial({
    uniforms: knobs,
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 p;void main(){p=position.xy;gl_Position=vec4(p,1.,1.);}`,
    fragmentShader: `${uniforms} ${common} varying vec2 p;
    void main(){
      float dust=rand(gl_FragCoord.xy)-.5;
      vec2 v=p*vec2(1.25,1.);
      float g=exp(-dot(v,v)*1.9);
      float haze=exp(-sq(v.y+.3)*4.-sq(v.x)*1.55);
      vec3 col=vec3(.047,.054,.068)+vec3(.069,.08,.089)*g+vec3(.072,.076,.077)*haze;
      float factor=smoothstep(.95,1.65,clock)*(1.-smoothstep(13.4,16.6,clock));
      col+=vec3(.01,.038,.052)*factor*exp(-dot(v+.32,v+.32)*2.);
      float ground=smoothstep(.45,.88,-p.y);
      col+=vec3(.065,.059,.043)*ground*g*3.5;
      col*=1.-(.66*exp(-sq(p.x*6.0)-sq((p.y+.735)*30.))+.25*exp(-sq((p.x-.12)*3.)-sq((p.y+.738)*16.)))*(1.-factor);
      col+=dust*.013;
      gl_FragColor=vec4(col,1.);
    }`,
  });
  const m = new T.Mesh(new T.PlaneGeometry(2, 2), mat);
  m.renderOrder = -1000;
  m.frustumCulled = false;
  return m;
}
