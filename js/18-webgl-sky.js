/* Manhwa shelf - WebGL swirl sky, baked to a bitmap */
/* WebGL swirl sky (twin vortices, billowing clouds, sun, stars), rendered once per palette and baked to a bitmap */
const GLSKY=(() => {
  const VS='attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
  const FS=`precision highp float;
uniform vec2 uRes;uniform float uTime;uniform float uIntensity;
uniform vec3 uZenith;uniform vec3 uMid;uniform vec3 uCloudLit;uniform vec3 uSun;uniform vec3 uHorizon;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);
 return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);}
float fbm(vec2 p){float v=0.0;float a=0.5;mat2 m=mat2(0.8,0.6,-0.6,0.8);
 for(int i=0;i<6;i++){v+=a*noise(p);p=m*p*2.03;a*=0.5;}return v;}
vec2 swirl(vec2 uv,vec2 c,float radius,float strength){vec2 d=uv-c;float r=length(d);
 float fo=smoothstep(radius,0.0,r);float ang=strength*fo*fo;float s=sin(ang);float co=cos(ang);
 d=mat2(co,-s,s,co)*d;return c+d;}
void main(){
 vec2 uv=gl_FragCoord.xy/uRes.xy;float aspect=uRes.x/max(uRes.y,1.0);
 vec2 p=vec2((uv.x-0.5)*aspect,uv.y-0.5);float t=uTime*0.14;
 vec3 col=mix(uHorizon,uMid,smoothstep(0.04,0.48,uv.y));
 col=mix(col,uZenith,smoothstep(0.42,0.96,uv.y));
 vec2 wp=p;
 wp=swirl(wp,vec2(-0.36*aspect*0.65,0.30),0.62,3.8*uIntensity+sin(t*0.9)*0.45);
 wp=swirl(wp,vec2(0.24*aspect*0.72,0.24),0.74,-4.6*uIntensity+cos(t*0.75)*0.55);
 wp=swirl(wp,vec2(0.06,-0.04),0.48,1.6*uIntensity);
 vec2 q=vec2(fbm(wp*2.1+vec2(t*0.6,-t*0.25)),fbm(wp*2.1+vec2(5.2-t*0.35,1.3+t*0.2)));
 vec2 sp=vec2(wp.x*1.4,wp.y*4.4);
 float body=fbm(wp*2.7+q*1.5-vec2(t*0.18,0.0));
 float streak=fbm(sp*1.9+q*2.2+vec2(t*0.2,0.0));
 float c=body*0.62+streak*0.38;
 float ws=fbm(sp*3.6+q*2.0+vec2(t*0.3,5.0));
 vec2 sunPos=vec2(-0.14*aspect,-0.22);float sunDist=length(p-sunPos);
 float sunLight=clamp(0.35+0.9*exp(-sunDist*1.4),0.0,1.0);
 vec3 lit=mix(uCloudLit,uSun,0.55);
 float thr=0.505;
 float cloudA=smoothstep(thr-0.008,thr+0.010,c);
 float inner=smoothstep(thr+0.02,thr+0.22,c);
 float rim=smoothstep(thr-0.010,thr+0.006,c)*(1.0-smoothstep(thr+0.012,thr+0.07,c));
 float thr2=thr+0.13;
 float rim2=smoothstep(thr2-0.008,thr2+0.004,c)*(1.0-smoothstep(thr2+0.008,thr2+0.05,c));
 vec3 cloudTone=mix(col,uCloudLit,0.22)*(0.96-0.22*inner);
 vec3 litb=mix(lit,vec3(1.0),0.25);
 col=mix(col,cloudTone,cloudA*0.7);
 col=mix(col,litb,rim*sunLight);
 col=mix(col,litb,rim2*sunLight*0.6*cloudA);
 float wisp=smoothstep(0.585,0.615,ws)*(1.0-smoothstep(0.635,0.70,ws));
 col=mix(col,mix(lit,vec3(1.0),0.3),wisp*0.6*sunLight*smoothstep(0.1,0.35,uv.y));
 float sunGlow=exp(-sunDist*3.2)*0.9;float sunCore=smoothstep(0.055,0.040,sunDist);
 col+=mix(uSun,uHorizon,0.2)*sunGlow*0.55*(1.0-cloudA*0.55);
 col=mix(col,vec3(1.0,0.98,0.9),sunCore);
 vec2 sg=floor(gl_FragCoord.xy/4.0);float sh=hash(sg);
 if(sh>0.9972&&uv.y>0.16){float tw=0.45+0.55*sin(uTime*2.2+sh*200.0);
  col+=vec3(1.0,0.97,0.92)*tw*smoothstep(0.16,0.62,uv.y)*(1.0-cloudA*0.7)*0.9;}
 gl_FragColor=vec4(clamp(col,0.0,1.0),1.0);}`;
  let gl,cv,U,dead=false;
  const cache=new Map(),cc=document.createElement('canvas').getContext('2d');
  const rgb=c => { cc.fillStyle='#000'; cc.fillStyle=c; const h=cc.fillStyle; return [1,3,5].map(i => parseInt(h.substr(i,2),16)/255) };
  function init() {
    if(gl||dead) return !dead;
    try {
      cv=document.createElement('canvas'); cv.width=2000; cv.height=1000;
      gl=cv.getContext('webgl',{ preserveDrawingBuffer: true,antialias: false });
      if(!gl) throw 0;
      const sh=(t,s) => { const o=gl.createShader(t); gl.shaderSource(o,s); gl.compileShader(o); if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)) throw 0; return o };
      const pr=gl.createProgram(); gl.attachShader(pr,sh(gl.VERTEX_SHADER,VS)); gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,FS)); gl.linkProgram(pr);
      if(!gl.getProgramParameter(pr,gl.LINK_STATUS)) throw 0;
      gl.useProgram(pr);
      const b=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,b);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
      const a=gl.getAttribLocation(pr,'aPos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
      U={}; for(const n of ['uRes','uTime','uIntensity','uZenith','uMid','uCloudLit','uSun','uHorizon']) U[n]=gl.getUniformLocation(pr,n);
      gl.viewport(0,0,cv.width,cv.height);
      return true
    } catch(e) { dead=true; return false }
  }
  function bake(T) {
    const mix=typeof scMix==='function'? scMix:(a => a);
    const pr=T['--color-primary'],se=T['--color-secondary'],ac=T['--color-accent'],hi=T['--color-highlight'];
    const cols={ zenith: mix(pr,'#000000',.15),mid: mix(pr,ac,.4),cloudLit: ac,sun: mix(hi,'#ffffff',.55),horizon: mix(mix(pr,ac,.5),se,.2) };
    const key=Object.values(cols).join('|');
    if(cache.has(key)) return Promise.resolve(cache.get(key));
    if(!init()) return Promise.resolve(null);
    gl.uniform2f(U.uRes,cv.width,cv.height); gl.uniform1f(U.uTime,7.5); gl.uniform1f(U.uIntensity,1);
    gl.uniform3fv(U.uZenith,rgb(cols.zenith)); gl.uniform3fv(U.uMid,rgb(cols.mid)); gl.uniform3fv(U.uCloudLit,rgb(cols.cloudLit));
    gl.uniform3fv(U.uSun,rgb(cols.sun)); gl.uniform3fv(U.uHorizon,rgb(cols.horizon));
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    return new Promise(res => cv.toBlob(b => { const u=b? URL.createObjectURL(b):null; if(u) { cache.set(key,u); if(cache.size>8) { const k=cache.keys().next().value; URL.revokeObjectURL(cache.get(k)); cache.delete(k) } } res(u) },'image/jpeg',.95))
  }
  let seq=0;
  async function sync() {
    const my=++seq,els=[document.getElementById('sc'),document.getElementById('pgbg')].filter(Boolean);
    const off=() => els.forEach(e => { e.removeAttribute('data-gl') });
    try {
      if(typeof SCP==='undefined'||SCP.tpl!==5) return off();
      let T=SCP.tok;
      if(!T) { try { const q=JSON.parse(localStorage.getItem('shelf.dev.sc.last')); if(q&&q.primary) T=scTokens(q) } catch(_) { } }
      if(!T) return off();
      const u=await bake(T);
      if(my!==seq) return;
      if(!u) return off();
      els.forEach(e => { e.style.setProperty('--sk-gl','url("'+u+'")'); e.setAttribute('data-gl','1') })
    } catch(e) { els.forEach(x => x.removeAttribute('data-gl')) }
  }
  return { sync,bake };
})();
window.GLSKY=GLSKY;
(() => {
  const a0=scApply; scApply=function() { const r=a0.apply(this,arguments); GLSKY.sync(); return r };
  const t0=scSetTpl; scSetTpl=function() { const r=t0.apply(this,arguments); GLSKY.sync(); return r };
  GLSKY.sync()
})();
