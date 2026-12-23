/* Manhwa shelf - Effect sliders, Animate setting, live WebGL sky */
/* FX: per-effect sliders (speed, intensity, backdrop dim), the Animate setting, and a live WebGL sky */
const FX=(() => {
  const KEY='shelf.fx.v1',DEF={ s: 50,i: 50,d: 0 },NAMES={ 1: 'Gradient',2: 'Silk',3: 'Light rays',4: 'Spotlight',5: 'Sky' },
    INT={ 1: 'Colour spread',2: 'Fold depth',3: 'Beam strength',4: 'Light size',5: 'Cloud cover & shear' },
    SPD={ 1: 'Flow speed',2: 'Flow speed',3: 'Sweep speed',4: 'Drift speed',5: 'Wind speed' },
    root=document.documentElement,mq=window.matchMedia? matchMedia('(prefers-reduced-motion:reduce)'):null;
  const rd=(k,d) => { try { const v=localStorage.getItem(k); return v==null? d:v } catch(_) { return d } };
  let vals={}; try { vals=JSON.parse(rd(KEY,'{}'))||{} } catch(_) { vals={} }
  const tpl=() => (typeof SCP!=='undefined'&&SCP.tpl)||3;
  const cur=() => Object.assign({},DEF,vals[tpl()]||{});
  const reduced=() => !!(mq&&mq.matches),animOn=() => { const v=rd('shelf.dev.ui.anim',null); return v==='on'||(v===null&&!reduced()) };  /* an explicit choice wins over the device's Reduce Motion; with no choice, Reduce Motion keeps it still */
  const save=() => { try { localStorage.setItem(KEY,JSON.stringify(vals)) } catch(_) { } };

  /* ---- CSS side: dim, intensity filter, drift speed, animate on/off ---- */
  function applyCss() {
    const v=cur(),k=v.i/50,m=v.s/50,set=(n,x) => root.style.setProperty(n,x);
    set('--fx-dim',(v.d/100*.75).toFixed(3));
    set('--fx-filter',Math.abs(k-1)<.01? 'none':`saturate(${(.4+.6*k).toFixed(3)}) contrast(${(.85+.15*k).toFixed(3)})`);
    set('--fx-dur',m>0? ((tpl()===4? 24:33)/m).toFixed(2)+'s':'1s');
    set('--fx-play',m>0? 'running':'paused');
    root.classList.toggle('fx-anim',animOn())
  }

  /* ---- live sky (WebGL), adapted from the reference: real time input, low-res render, gentle drift ---- */
  const VS='attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}';
  const FS=`precision highp float;
uniform vec2 uRes;uniform float uTime;uniform float uIntensity;uniform float uDim;
uniform vec3 uZenith;uniform vec3 uMid;uniform vec3 uCloudLit;uniform vec3 uSun;uniform vec3 uHorizon;
const mat2 M2=mat2(1.6,1.2,-1.2,1.6);
vec2 hash2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return -1.0+2.0*fract(sin(p)*43758.5453123);}
float noise2(in vec2 p){const float K1=0.366025404;const float K2=0.211324865;
 vec2 i=floor(p+(p.x+p.y)*K1);vec2 a=p-i+(i.x+i.y)*K2;vec2 o=(a.x>a.y)?vec2(1.0,0.0):vec2(0.0,1.0);
 vec2 b=a-o+K2;vec2 c=a-1.0+2.0*K2;vec3 h=max(0.5-vec3(dot(a,a),dot(b,b),dot(c,c)),0.0);
 vec3 n=h*h*h*h*vec3(dot(a,hash2(i+0.0)),dot(b,hash2(i+o)),dot(c,hash2(i+1.0)));return dot(n,vec3(70.0));}
float fbm2(vec2 n){float total=0.0,amplitude=0.1;for(int i=0;i<7;i++){total+=noise2(n)*amplitude;n=M2*n;amplitude*=0.4;}return total;}
float hashS(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec2 wd(float a){return vec2(cos(a),sin(a));}
vec2 strch(vec2 p,vec2 d,float k){vec2 n=vec2(-d.y,d.x);return d*(dot(p,d)*k)+n*dot(p,n);}
/* round, soft stars: many faint and few bright, blue-white to orange, with scintillation that grows toward the horizon */
vec3 starL(vec2 g,float dens,float sz,float b0,float b1,float alt,float tm,float pxc,float spk){
 vec2 id=floor(g),f=fract(g)-0.5;
 float h=hashS(id);if(h>dens)return vec3(0.0);
 float h2=hashS(id+17.3),h3=hashS(id+41.7),h4=hashS(id+7.1),t=hashS(id+93.9);
 vec2 d=f-(vec2(h2,h3)-0.5)*0.55;
 float mag=h4*h4*h4;float b=mix(b0,b1,mag);
 float sg=max(sz*(0.8+0.6*mag),0.85*pxc);float r2=dot(d,d);
 float core=exp(-r2/(2.0*sg*sg));
 vec3 tc=t<0.28? mix(vec3(0.72,0.82,1.0),vec3(1.0),t/0.28):(t<0.8? mix(vec3(1.0),vec3(1.0,0.93,0.8),(t-0.28)/0.52):mix(vec3(1.0,0.93,0.8),vec3(1.0,0.74,0.52),(t-0.8)/0.2));
 float warm=smoothstep(0.5,1.0,t),low=1.0-smoothstep(0.0,0.65,alt),ph=h*311.0;
 float amp=(0.18+0.5*low)*(0.4+0.6*mag);
 float tw=1.0+amp*(0.6*sin(tm*3.1+ph)+0.4*sin(tm*7.3+ph*1.7)*sin(tm*1.3+ph*0.6));
 float ca=(0.08+0.35*low)*(1.0-0.75*warm)*(0.4+0.6*mag);                 /* warm stars lack the cool colour flashes */
 vec3 fl=1.0+ca*vec3(sin(tm*5.1+ph*2.3),sin(tm*5.1+ph*2.3+2.1),sin(tm*5.1+ph*2.3+4.2));
 return tc*fl*b*core*max(tw,0.2);
}
void main(){
 vec2 p=gl_FragCoord.xy/uRes.xy;float asp=uRes.x/uRes.y;vec2 uv0=p*vec2(asp,1.0);
 /* uTime already runs at the Speed slider's pace. Real clouds are carried by the wind at their own height:
    low = slow, main deck = medium, high = fastest; the wind also veers with height (shear), and Intensity strengthens that shear */
 float tt=uTime-7.5;float I=clamp(uIntensity,0.0,2.0);float ob=clamp(uDim/0.75,0.0,1.0);
 float shear=0.12+0.30*I;
 vec2 wLow=wd(0.10)*0.55,wMid=wd(0.10+shear),dH=wd(0.10+2.0*shear),wHi=dH*1.8;
 float k0=0.0147;vec2 aM=wMid*tt*k0;
 float e0=0.6;float evo=e0+tt*0.0045*(0.6+0.4*I);  /* slow growth and decay, far slower than the wind */
 vec2 rise=vec2(0.0,0.5)*tt*k0*(0.6+0.4*I);        /* billows climb faster than they spread */
 float cs=1.1;
 float q=fbm2(uv0*cs*0.5-aM*0.5);
 vec2 uv=uv0*cs-q+e0-aM;float r=0.0;float w=0.8;
 for(int i=0;i<8;i++){r+=abs(w*noise2(uv));uv=M2*uv+evo;w*=0.7;}
 vec2 sp=vec2(0.28*min(asp,1.4)/asp,0.2);float sd=length((p-sp)*vec2(asp,1.0));
 vec2 ld=sp*vec2(asp,1.0)-uv0;ld=ld/max(length(ld),0.001);          /* direction toward the sun */
 vec2 st0=uv0*cs-q+e0-aM;float f=0.0,f4=0.0;uv=st0;w=0.7;
 for(int i=0;i<8;i++){f+=w*noise2(uv);uv=M2*uv+evo;w*=0.6;if(i==3)f4=f;}
 float f4s=0.0;uv=st0+ld*0.07*cs;w=0.7;                             /* same cloud body, sampled a step toward the sun */
 for(int i=0;i<4;i++){f4s+=w*noise2(uv);uv=M2*uv+evo;w*=0.6;}
 f*=r+f;
 float c=0.0;float t2=evo*2.0;uv=(uv0-mix(wLow,wMid,0.6)*tt*k0-rise)*cs*2.0-q+e0*2.0;w=0.4;
 for(int i=0;i<7;i++){c+=w*noise2(uv);uv=M2*uv+t2;w*=0.6;}
 float c1=0.0;float t3=evo*3.0;float kst=clamp(1.0-0.38*I,0.3,1.0);
 uv=strch(uv0-wHi*tt*k0,dH,kst)*cs*3.0-q+e0*3.0;w=0.4;   /* high wisps: fastest, stretched along the wind by shear */
 for(int i=0;i<7;i++){c1+=abs(w*noise2(uv));uv=M2*uv+t3;w*=0.6;}
 c+=c1;
 float cover=-0.12+(uIntensity-1.0)*0.2+0.04*sin(tt*0.011+1.0);  /* cover breathes as cloud forms and dissipates */
 f=cover+8.0*f*r;
 float a=clamp(f+c,0.0,1.0);
 vec3 sky=mix(uHorizon,uMid,smoothstep(0.0,0.55,p.y));sky=mix(sky,uZenith,smoothstep(0.5,1.0,p.y));
 sky=mix(sky,sky*sky,0.35);                                          /* a deeper sky so the clouds read against it */
 float sunV=(1.0-0.8*a)*(1.0-0.5*ob);                                /* clouds pass in front of the sun; thicker cover (dim) mutes it */
 sky+=mix(uSun,uHorizon,0.2)*(0.55*exp(-sd*3.0)+0.25*exp(-sd*9.0))*sunV;
 float lit=clamp(0.55+1.5*(f4-f4s),0.0,1.0);                          /* sun-facing side of each billow is bright, the far side shaded */
 vec3 litC=mix(vec3(0.97,0.955,0.93),mix(uCloudLit,uSun,0.4),0.16);   /* mostly white, only a hint of palette */
 litC=mix(litC,uSun*1.1+0.2,0.32*exp(-sd*2.2));                      /* warm tint only close to the sun */
 vec3 mz=mix(uZenith,uMid,0.6);float g=dot(mz,vec3(0.3,0.59,0.11));
 vec3 shC=mix(vec3(g)*vec3(0.88,0.93,1.03)+0.17,mz,0.42);            /* cool grey-blue shadows with a touch of palette */
 float lt=smoothstep(0.02,1.0,clamp(0.22+0.38*lit+0.68*c,0.0,1.0))*(1.0-0.3*ob);
 lt*=1.0-0.2*a*(1.0-lit);                                           /* thick cores keep darker undersides */
 vec3 cloudcol=mix(shC,litC,lt);
 float hz=1.0-smoothstep(0.0,0.45,p.y);                              /* distance: low clouds melt into the horizon haze */
 cloudcol=mix(cloudcol,mix(uHorizon,vec3(1.0),0.35),hz*0.4);
 vec3 res=mix(sky,clamp(0.18*sky+cloudcol,0.0,1.0),a*(1.0-0.2*hz));
 res+=mix(uSun,vec3(1.0),0.4)*exp(-sd*5.0)*a*(1.0-a)*1.7*(1.0-0.5*ob);  /* silver lining where thin cloud crosses the sun */
 res=mix(res,vec3(1.0,0.97,0.88),smoothstep(0.03,0.02,sd)*(1.0-0.9*a)*(1.0-0.4*ob));
 float lumS=dot(sky,vec3(0.3,0.59,0.11));                              /* stars wash out against a bright sky, behind cloud, and in the sun's glare */
 float vis=mix(0.4,1.0,1.0-smoothstep(0.28,0.7,lumS))*(1.0-a)*smoothstep(0.05,0.5,sd)*(0.4+0.6*smoothstep(0.0,0.6,p.y));
 vec2 sgp=p*vec2(asp,1.0);
 vec3 st=starL(sgp*46.0,0.07,0.045,0.2,0.8,p.y,uTime,46.0/uRes.y,0.0)+starL(sgp*17.0,0.10,0.032,0.7,1.4,p.y,uTime,17.0/uRes.y,0.0);
 res+=st*vis*0.9;
 res*=1.0-uDim;
 gl_FragColor=vec4(clamp(res,0.0,1.0),1.0);}`;
  const COMMON=`precision highp float;
uniform vec2 uRes;uniform float uTime;uniform float uIntensity;uniform float uDim;
uniform vec3 uZenith;uniform vec3 uMid;uniform vec3 uCloudLit;uniform vec3 uSun;uniform vec3 uHorizon;
const mat2 RM=mat2(1.6,1.2,-1.2,1.6);
float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec2 h22(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(h21(i),h21(i+vec2(1.0,0.0)),f.x),mix(h21(i+vec2(0.0,1.0)),h21(i+vec2(1.0,1.0)),f.x),f.y);}
float fbm(vec2 p){float a=0.5,s=0.0;for(int i=0;i<5;i++){s+=a*vn(p);p=RM*p;a*=0.5;}return s;}
vec3 fin(vec3 c,vec2 fc){c+=(h21(fc+fract(uTime)*91.7)-0.5)*0.014;c*=1.0-uDim;return clamp(c,0.0,1.0);}
`;
  const SH_G=COMMON+`float bw(vec2 q,vec2 c,float sg){vec2 d=q-c;return exp(-dot(d,d)/(sg*sg));}
void main(){
 vec2 p=gl_FragCoord.xy/uRes.xy;float asp=uRes.x/uRes.y;
 float t=uTime*0.12;float I=clamp(uIntensity,0.0,2.0);
 vec2 q=vec2(p.x*asp,p.y);
 q+=0.07*vec2(fbm(q*1.1+t*0.5),fbm(q*1.1+5.0-t*0.4))-0.035;
 float sg=0.20+0.11*I;
 vec2 c0=vec2(asp*(0.18+0.12*sin(t*1.1)),0.25+0.15*cos(t*0.9));
 vec2 c1=vec2(asp*(0.82+0.10*cos(t*0.8)),0.20+0.12*sin(t*1.3));
 vec2 c2=vec2(asp*(0.66+0.15*sin(t*0.7+1.0)),0.86+0.08*cos(t*1.1));
 vec2 c3=vec2(asp*(0.14+0.10*cos(t*1.2+2.0)),0.82+0.10*sin(t*0.6));
 vec2 c4=vec2(asp*(0.50+0.20*sin(t*0.5+3.0)),0.52+0.20*cos(t*0.7+1.0));
 vec3 col=mix(uZenith*0.50,uZenith*0.80,p.y);
 col=mix(col,uHorizon,bw(q,c3,sg)*1.0);
 col=mix(col,uMid,bw(q,c0,sg*1.1)*1.0);
 col=mix(col,uCloudLit,bw(q,c1,sg*1.15)*1.0);
 col=mix(col,mix(uSun,uCloudLit,0.45),bw(q,c2,sg)*0.95);
 col=mix(col,mix(uMid,uHorizon,0.5),bw(q,c4,sg*0.8)*0.55);
 col*=1.0-0.22*dot(p-0.5,p-0.5)*2.0;
 gl_FragColor=vec4(fin(col,gl_FragCoord.xy),1.0);}`;
  const SH_S=COMMON+`float fold(vec2 q,float t,float k){
 q+=0.38*vec2(sin(q.y*1.25+t*0.21),cos(q.x*1.05-t*0.17));
 q+=0.2*vec2(sin(q.y*2.6-t*0.29+1.3),cos(q.x*2.2+t*0.23));
 float h=0.6*sin(q.x*1.8+q.y*0.9+t*0.12)+0.4*sin(q.x*0.7-q.y*2.0-t*0.09);
 h+=0.12*sin((q.x+q.y)*6.5+sin(q.x*3.0)*1.8);
 return h*k;}
void main(){
 vec2 p=gl_FragCoord.xy/uRes.xy;float asp=uRes.x/uRes.y;
 vec2 q=(p-0.5)*vec2(asp,1.0)*1.8;float t=uTime*0.6;float I=clamp(uIntensity,0.0,2.0);
 float k=0.55+0.5*I,e=0.012;
 float h=fold(q,t,k),hx=fold(q+vec2(e,0.0),t,k),hy=fold(q+vec2(0.0,e),t,k);
 vec3 n=normalize(vec3(-(hx-h)/e*0.55,-(hy-h)/e*0.55,1.0));
 vec3 L=normalize(vec3(-0.45,0.55,0.7));vec3 H=normalize(L+vec3(0.0,0.0,1.0));
 float dif=clamp(dot(n,L)*0.5+0.5,0.0,1.0);
 float nh=max(dot(n,H),0.0);float sp1=pow(nh,18.0),sp2=pow(nh,120.0);
 float ao=smoothstep(-0.9,0.6,h);
 vec3 col=mix(uZenith*0.55,uMid,smoothstep(0.1,0.9,dif));
 col=mix(col,uCloudLit,smoothstep(0.55,1.0,dif)*0.55)*(0.45+0.75*ao);
 col+=uCloudLit*sp1*0.35+uSun*sp2*0.9+uHorizon*0.22*pow(1.0-n.z,1.5);
 col*=1.0-0.7*dot(p-0.5,p-0.5);
 gl_FragColor=vec4(fin(col,gl_FragCoord.xy),1.0);}`;
  const SH_R=COMMON+`float dust(vec2 q,float sc,float spd,float t){
 vec2 g=q*sc+vec2(sin(t*0.07)*0.6,t*0.07*spd);
 vec2 id=floor(g),f=fract(g)-0.5;float h=h21(id);if(h>0.3)return 0.0;
 vec2 o=(h22(id+3.0)-0.5)*0.5+0.12*vec2(sin(t*0.5+h*40.0),cos(t*0.4+h*70.0));
 float d=length(f-o);float sg=max(0.05+0.05*h21(id+9.0),0.9*sc/uRes.y);
 return exp(-d*d/(2.0*sg*sg))*(0.35+0.65*(0.5+0.5*sin(t*1.3+h*60.0)));}
void main(){
 vec2 p=gl_FragCoord.xy/uRes.xy;float asp=uRes.x/uRes.y;
 float t=uTime;float I=clamp(uIntensity,0.0,2.0);
 vec2 q=p*vec2(asp,1.0);vec2 src=vec2(0.80*asp,1.20);
 vec2 dv=q-src;float dist=length(dv);float a=atan(dv.y,dv.x)+0.05*sin(t*0.11);
 float rays=0.5*vn(vec2(a*9.0+t*0.05,1.7))+0.3*vn(vec2(a*22.0-t*0.08,5.3))+0.2*vn(vec2(a*54.0+t*0.11,9.1));
 rays=smoothstep(0.34-0.08*(I-1.0),0.82,rays);
 float patch=0.5+1.0*fbm(vec2(dist*2.6-t*0.04,a*3.0+t*0.02));
 float fall=exp(-dist*(1.45-0.3*I));
 float beam=rays*patch*fall;
 vec3 bg=mix(uZenith*0.22,uHorizon*0.2,1.0-p.y);
 vec3 res=bg+mix(uSun,uCloudLit,smoothstep(0.2,1.6,dist))*beam*(0.8+0.7*I);
 res+=uSun*(0.45+0.4*I)*exp(-dist*3.0)+uCloudLit*0.25*exp(-dist*1.1);
 float lit=clamp(beam*2.2+exp(-dist*3.0),0.0,1.5);
 float ds=dust(q,22.0,1.0,t)*0.8+dust(q,40.0,1.6,t)*0.6;
 res+=mix(uSun,vec3(1.0),0.5)*ds*lit*1.3;
 res=1.0-exp(-res*1.4);
 gl_FragColor=vec4(fin(res,gl_FragCoord.xy),1.0);}`;
  const SH_P=COMMON+`void main(){
 vec2 p=gl_FragCoord.xy/uRes.xy;float asp=uRes.x/uRes.y;
 float t=uTime*0.08;float I=clamp(uIntensity,0.0,2.0);
 vec2 q=(p-0.5)*vec2(asp,1.0);
 vec2 c=vec2(0.14*sin(t*1.3),0.20+0.05*cos(t*0.9));
 vec2 d=(q-c)*vec2(1.0,1.2);float r=length(d);
 float sz=0.50+0.28*I;
 float core=exp(-r*r/(sz*sz*0.30));
 float halo=exp(-r/(sz*0.85));
 vec3 base=uZenith*0.40;
 vec3 col=mix(base,uMid*0.95,smoothstep(0.0,1.0,halo*1.05));
 col=mix(col,mix(uCloudLit,uSun,0.35),core*0.85);
 col+=uSun*0.10*exp(-r*r/(sz*sz*0.04));
 col+=uHorizon*0.12*exp(-length(q-vec2(-0.45*asp,-0.45))*2.2);
 col*=1.0-0.55*smoothstep(0.30,1.15,length(q*vec2(0.9,1.1)));
 col+=(fbm(q*2.0+t)-0.5)*0.035*(0.4+halo);
 gl_FragColor=vec4(fin(col,gl_FragCoord.xy),1.0);}`;
  const SH={ 1: SH_G,2: SH_S,3: SH_R,4: SH_P,5: FS };
  const RATE={ 1: 1,2: 1,3: 1,4: 1,5: 1.47 };
  const UN=['uRes','uTime','uIntensity','uDim','uZenith','uMid','uCloudLit','uSun','uHorizon'];
  let cv,gl,U,vsh,ok=null,curT=0,progs={},bad={},gone=false,ro,io,host=null,raf=0,last=0,T=0,vis=true,cs=null,tgt=null,origSync=null;
  const cc=document.createElement('canvas').getContext('2d');
  const rgb=c => { cc.fillStyle='#000'; cc.fillStyle=c; const h=cc.fillStyle; return [1,3,5].map(i => parseInt(h.substr(i,2),16)/255) };
  const tokens=() => {
    let t=null; try { t=typeof SCP!=='undefined'&&SCP.tok } catch(_) { }
    if(!t) { try { const q=JSON.parse(localStorage.getItem('shelf.sc.last')); if(q&&q.primary) t=scTokens(q) } catch(_) { } }
    return t||null
  };
  const palette=t => { const pr=t['--color-primary'],se=t['--color-secondary'],ac=t['--color-accent'],hi=t['--color-highlight'];
    return [scMix(pr,'#000000',.15),scMix(pr,ac,.4),ac,scMix(hi,'#ffffff',.55),scMix(scMix(pr,ac,.5),se,.2)].map(rgb) };
  function init() {
    if(ok!==null) return ok;
    try {
      cv=document.createElement('canvas'); cv.className='fxcv'; cv.setAttribute('aria-hidden','true');
      gl=cv.getContext('webgl',{ antialias: false,alpha: false,preserveDrawingBuffer: true,powerPreference: 'low-power' });
      if(!gl) throw 0;
      vsh=gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vsh,VS); gl.compileShader(vsh); if(!gl.getShaderParameter(vsh,gl.COMPILE_STATUS)) throw 0;
      const b=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,b);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
      cv.addEventListener('webglcontextlost',e => { e.preventDefault(); gone=true; detach(); if(origSync&&window.GLSKY) { GLSKY.sync=origSync; origSync() } });
      ro=new ResizeObserver(() => { fit(); schedule() });
      io=new IntersectionObserver(es => { vis=es[es.length-1].isIntersecting; if(vis) schedule() });
      document.addEventListener('visibilitychange',() => { if(!document.hidden) schedule() });
      if(window.GLSKY&&GLSKY.sync) { origSync=GLSKY.sync; GLSKY.sync=function() { } }
      ok=true
    } catch(e) { ok=false }
    return ok
  }
  function fit() {
    if(!host||!cv) return;
    const w=host.clientWidth,h=host.clientHeight; if(!w||!h) return;
    const dpr=Math.min(window.devicePixelRatio||1,2),sc=animOn()? .6:1;
    let cw=Math.round(w*dpr*sc),ch=Math.round(h*dpr*sc);
    if(cw>2000) { ch=Math.round(ch*2000/cw); cw=2000 }
    if(ch>2000) { cw=Math.round(cw*2000/ch); ch=2000 }
    cw=Math.max(2,cw); ch=Math.max(2,ch);
    if(cv.width!==cw||cv.height!==ch) { cv.width=cw; cv.height=ch; gl.viewport(0,0,cw,ch); if(U&&cs) draw(cur()) }
  }
  function draw(v) {
    gl.uniform2f(U.uRes,cv.width,cv.height); gl.uniform1f(U.uTime,T+7.5);
    gl.uniform1f(U.uIntensity,v.i/50); gl.uniform1f(U.uDim,v.d/100*.75);
    gl.uniform3fv(U.uZenith,cs[0]); gl.uniform3fv(U.uMid,cs[1]); gl.uniform3fv(U.uCloudLit,cs[2]); gl.uniform3fv(U.uSun,cs[3]); gl.uniform3fv(U.uHorizon,cs[4]);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4)
  }
  const gust=n => { const q=n/1000; return 1+.2*Math.sin(q*.13)+.1*Math.sin(q*.31+1.7)+.05*Math.sin(q*.77+.4) };  /* wind is never perfectly steady */
  function frame(now) {
    raf=0;
    if(!host||!vis||document.hidden||!cs) return;
    const v=cur(),m=v.s/50,moving=animOn()&&m>0;
    if(moving&&(now-last<32||root.classList.contains('is-scrolling'))) { raf=requestAnimationFrame(frame); return }  /* about 30 frames a second is plenty for slow clouds */
    const dt=Math.min(.1,(now-last)/1000||0.016); last=now;
    if(moving) T+=dt*m*(RATE[curT]||1)*(curT===5? gust(now):1);
    let fading=false; const k=1-Math.exp(-dt*7);
    for(let i=0;i<5;i++) for(let j=0;j<3;j++) { const d=tgt[i][j]-cs[i][j]; if(Math.abs(d)>.002) { cs[i][j]+=d*k; fading=true } else cs[i][j]=tgt[i][j] }
    draw(v);
    if(moving||fading) raf=requestAnimationFrame(frame)
  }
  const schedule=() => { if(!raf&&host) raf=requestAnimationFrame(frame) };
  /* one compiled program per effect, built the first time its tab is used; a failure falls back to the CSS background */
  function prog(t) {
    if(progs[t]) return progs[t];
    if(bad[t]||!SH[t]) return null;
    try {
      const f=gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(f,SH[t]); gl.compileShader(f);
      if(!gl.getShaderParameter(f,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(f));
      const pr=gl.createProgram(); gl.bindAttribLocation(pr,0,'aPos'); gl.attachShader(pr,vsh); gl.attachShader(pr,f); gl.linkProgram(pr);
      if(!gl.getProgramParameter(pr,gl.LINK_STATUS)) throw new Error('link');
      const u={}; UN.forEach(n => u[n]=gl.getUniformLocation(pr,n));
      return progs[t]={ pr,u }
    } catch(e) { bad[t]=String(e&&e.message||e); return null }
  }
  function detach() {
    if(raf) { cancelAnimationFrame(raf); raf=0 }
    if(host) { host.removeAttribute('data-live'); try { ro.unobserve(host); io.unobserve(host) } catch(_) { } if(cv) cv.remove(); host=null }
  }
  function useSky() {
    const t=tokens();
    const tp=tpl();
    if(!SH[tp]||!t||gone||!init()||!prog(tp)) return detach();
    const h=root.classList.contains('pgm')? document.getElementById('pgbg'):document.getElementById('sc_bg');
    if(!h) return detach();
    if(host!==h) { detach(); host=h; h.prepend(cv); h.setAttribute('data-live','1'); ro.observe(h); io.observe(h); vis=true }
    if(curT!==tp) { gl.useProgram(progs[tp].pr); U=progs[tp].u; curT=tp }
    tgt=palette(t); if(!cs) cs=tgt.map(a => a.slice());
    fit(); schedule()
  }

  /* ---- panel in the studio: three sliders for whichever effect tab is active ---- */
  function label() {
    const t=tpl(),v=cur(),$=id => document.getElementById(id);
    if(!$('fx_panel')) return;
    $('fx_t').textContent=NAMES[t]+' effect';
    $('fx_s_l').textContent=SPD[t]; $('fx_i_l').textContent=INT[t]||'Intensity'; $('fx_d_l').textContent='Backdrop dim';
    $('fx_s').value=v.s; $('fx_i').value=v.i; $('fx_d').value=v.d;
    $('fx_s_v').textContent=(v.s/50).toFixed(1)+'×'; $('fx_i_v').textContent=v.i+'%'; $('fx_d_v').textContent=v.d+'%';
    const on=animOn(),b=$('fx_anim');
    b.setAttribute('aria-pressed',String(on)); b.textContent=on? 'Animated':'Still';
    $('fx_n').textContent=on? '':(reduced()&&rd('shelf.dev.ui.anim',null)===null? 'Reduce Motion is on for this device, so effects stay still. Tap Still above to switch to Animated.':'Speed shows once Animate is on (here or in Settings).')
  }
  function build() {
    const sw=document.getElementById('sc_sw'); if(!sw||document.getElementById('fx_panel')) return;
    const d=document.createElement('div'); d.id='fx_panel'; d.className='fxp';
    d.innerHTML='<div class="fxh"><b id="fx_t"></b><span class="fxa"><button type="button" id="fx_anim" aria-pressed="false"></button><button type="button" id="fx_reset">Reset</button></span></div><div class="fxg">'+
      [['s','fx_s'],['i','fx_i'],['d','fx_d']].map(([k,id]) => `<label class="fxr"><span><i id="${id}_l"></i><em id="${id}_v"></em></span><input type="range" id="${id}" min="0" max="100" step="1" data-k="${k}"></label>`).join('')+
      '</div><small class="fxn" id="fx_n"></small>';
    sw.after(d);
    d.addEventListener('input',e => {
      const k=e.target.dataset&&e.target.dataset.k; if(!k) return;
      const t=tpl(); vals[t]=Object.assign({},DEF,vals[t]||{},{ [k]: +e.target.value }); save(); sync()
    });
    d.addEventListener('click',e => {
      const b=e.target.closest('button'); if(!b) return;
      if(b.id==='fx_reset') { delete vals[tpl()]; save(); sync() }
      if(b.id==='fx_anim') { try { localStorage.setItem('shelf.dev.ui.anim',animOn()? 'off':'on') } catch(_) { } sync() }
    })
  }
  function sync() { build(); applyCss(); label(); useSky() }
  return { sync,animOn }
})();
window.FX=FX;
(() => {
  const a0=scApply; scApply=function() { const r=a0.apply(this,arguments); FX.sync(); return r };
  const t0=scSetTpl; scSetTpl=function() { const r=t0.apply(this,arguments); FX.sync(); return r };
  FX.sync();
  addEventListener('load',() => FX.sync())
})();
