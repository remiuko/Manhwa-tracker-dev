/* Manhwa shelf - Elo Arena */
/* Manhwa Shelf — Elo Arena (eloVersion 2). Decoupled from pillar scores: never writes to characters/art/story/world. */
window.ARENA=(function(){
const PIL=['art','story','characters','world'],LBL={art:'Art & Visuals',story:'Story & Plot',characters:'Characters & Cast',world:'World & Setting'};
const MIN_G=15,MIN_P=8,MIN_S=5,SK='manhwa.arena.v2',BASE=1500,S=400;
let db={eloVersion:2,series:{},log:[],unlockedOnce:false},cur=null,st={};
try{const r=JSON.parse(localStorage.getItem(SK)||'null');if(r&&r.eloVersion===2)db=r}catch(e){}
const persist=()=>{try{localStorage.setItem(SK,JSON.stringify(db))}catch(e){warn('Couldn’t save Arena data. Export a backup.')}};
const sid=m=>m.added?'a'+m.added:'t'+m.title;
const P=m=>{const v=avg(m);return v};
const isRated=m=>{const p=P(m);return Number.isFinite(p)&&p>0&&PIL.every(k=>m[k]!==''&&m[k]!=null&&Number.isFinite(+m[k]))};
const blank=()=>({elo:BASE,matches:0,wins:0,losses:0,draws:0});
const rec=m=>{const k=sid(m);if(!db.series[k]){db.series[k]={...blank(),pillarElo:Object.fromEntries(PIL.map(p=>[p,blank()]))}}return db.series[k]};
const pool=()=>list.filter(isRated);
const rated=()=>new Set(pool().map(sid));
const valid=()=>{const R=rated();return db.log.filter(l=>l.outcome!=='SKIP'&&R.has(l.aId)&&R.has(l.bId))};
const pdu=p=>valid().filter(l=>l.pillar===p).length;
const unlocked=()=>{const n=valid().length;if(n>=MIN_G)db.unlockedOnce=true;else if(db.unlockedOnce&&n<MIN_G-3)db.unlockedOnce=false;return db.unlockedOnce||n>=MIN_G};
const eloOf=m=>isRated(m)?rec(m).elo:-1;
const rnd=a=>a[Math.floor(Math.random()*a.length)];
function roulette(items,w){const t=w.reduce((a,b)=>a+b,0);let r=Math.random()*t;for(let i=0;i<items.length;i++){r-=w[i];if(r<=0)return items[i]}return items[items.length-1]}
function pickPillar(){const V=valid();const w=PIL.map(p=>1/(1+V.filter(l=>l.pillar===p).length*.25));return roulette(PIL,w.map(x=>Math.exp(x/Math.max(...w))))}
function pickPair(){
 const pl=pool(),p=pickPillar();if(pl.length<2)return null;
 let bw=.6,cand=[];
 const build=()=>{cand=[];for(let i=0;i<pl.length;i++)for(let j=i+1;j<pl.length;j++){const a=pl[i],b=pl[j];if(Math.abs(a[p]-b[p])<=bw)cand.push([a,b])}};
 build();while(cand.length<6&&bw<2){bw=Math.round((bw+.4)*10)/10;build()}
 if(!cand.length)return null;
 const now=Date.now(),sc=cand.map(([a,b])=>{
  const ka=sid(a),kb=sid(b),h=db.log.filter(l=>l.pillar===p&&((l.aId===ka&&l.bId===kb)||(l.aId===kb&&l.bId===ka)));
  const pen=h.reduce((t,l)=>t+Math.exp(-((now-l.timestamp)/864e5)/14),0)+.5*h.length;
  const ra=rec(a).pillarElo[p],rb=rec(b).pillarElo[p];
  let v=-pen;if(Math.min(ra.matches,rb.matches)<5)v+=1;if(Math.abs(ra.elo-rb.elo)<120)v+=1;v+=2/(1+Math.min(ra.matches,rb.matches))+Math.max(0,1-Math.abs(ra.elo-rb.elo)/250);return v});
 const mx=Math.max(...sc);const pair=roulette(cand,sc.map(v=>Math.exp(v-mx)));
 return Math.random()<.5?{a:pair[0],b:pair[1],p}:{a:pair[1],b:pair[0],p}}
const K=(n,draw)=>(n<5?48:Math.max(12,32*(1-.5*Math.min(n,30)/30)))*(draw?.5:1);
const exp_=(ra,rb)=>1/(1+Math.pow(10,(rb-ra)/S));
let sess=0;const VAL={slight:.65,win:.85,strong:1},MOV={slight:.9,win:1,strong:1.25};
function duel(out,str){str=str||'win';
 if(!cur)return;const{a,b,p}=cur,A=rec(a),B=rec(b),ka=sid(a),kb=sid(b);
 const e={id:Date.now()+'-'+Math.random().toString(36).slice(2,6),aId:ka,bId:kb,pillar:p,scoreA:+a[p],scoreB:+b[p],outcome:out,strength:str,timestamp:Date.now(),globalDeltaA:0,globalDeltaB:0,pillarDeltaA:0,pillarDeltaB:0,eloABefore:A.elo,eloBBefore:B.elo,pillarEloABefore:{...A.pillarElo[p]},pillarEloBBefore:{...B.pillarElo[p]},globalBeforeA:{...A,pillarElo:undefined},globalBeforeB:{...B,pillarElo:undefined}};
 if(out!=='SKIP'){
  const OA=out==='A'?VAL[str]:out==='B'?1-VAL[str]:.5,OB=1-OA,mv=out==='DRAW'?1:MOV[str],d=out==='DRAW',gap=Math.min(1,Math.max(.55,1-.12*Math.max(0,Math.abs(e.scoreA-e.scoreB)-.5)));
  const pa=A.pillarElo[p],pb=B.pillarElo[p],Ep=exp_(pa.elo,pb.elo),Eg=exp_(A.elo,B.elo);
  e.pillarDeltaA=mv*K(pa.matches,d)*gap*(OA-Ep);e.pillarDeltaB=mv*K(pb.matches,d)*gap*(OB-(1-Ep));
  e.globalDeltaA=.35*mv*K(A.matches,d)*gap*(OA-Eg);e.globalDeltaB=.35*mv*K(B.matches,d)*gap*(OB-(1-Eg));
  const up=(o,x,del,O)=>{o.elo+=del;o.matches++;if(d)o.draws++;else if(O>.5)o.wins++;else o.losses++};
  up(pa,0,e.pillarDeltaA,OA);up(pb,0,e.pillarDeltaB,OB);up(A,0,e.globalDeltaA,OA);up(B,0,e.globalDeltaB,OB)}
 db.log.push(e);if(out!=='SKIP')sess++;persist();cur=null;next();render();if(window.draw)draw()}
function undo(){const e=db.log.pop();if(!e)return;if(e.outcome!=='SKIP'){const ma=list.find(m=>sid(m)===e.aId),mb=list.find(m=>sid(m)===e.bId);
  [[e.aId,e.pillarEloABefore,e.globalBeforeA],[e.bId,e.pillarEloBBefore,e.globalBeforeB]].forEach(([k,pb,gb])=>{const r=db.series[k];if(!r)return;Object.assign(r.pillarElo[e.pillar],pb);r.elo=gb.elo;r.matches=gb.matches;r.wins=gb.wins;r.losses=gb.losses;r.draws=gb.draws})}
 persist();cur=null;next();render();if(window.draw)draw()}
function next(){cur=pickPair()}
/* ranking */
function ranks(){const R=pool().map(m=>({m,r:rec(m),P:P(m)}));
 const wr=x=>x.r.wins/Math.max(x.r.matches,1);
 const byE=[...R].sort((x,y)=>y.r.elo-x.r.elo||wr(y)-wr(x)||y.P-x.P),byP=[...R].sort((x,y)=>y.P-x.P);
 byE.forEach((x,i)=>x.eloRank=i+1);byP.forEach((x,i)=>x.pRank=i+1);
 const n=R.length,mean=a=>a.reduce((t,v)=>t+v,0)/(a.length||1),sd=(a,m)=>Math.sqrt(mean(a.map(v=>(v-m)**2)));
 const mP=mean(R.map(x=>x.P)),sP=sd(R.map(x=>x.P),mP),mE=mean(R.map(x=>x.r.elo)),sE=sd(R.map(x=>x.r.elo),mE);
 R.forEach(x=>{x.div=x.pRank-x.eloRank;const w=.45*Math.min(1,x.r.matches/10);x.blend=(1-w)*((x.P-mP)/Math.max(sP,1e-6))+w*((x.r.elo-mE)/Math.max(sE,1e-6))});
 return byE}
function drift(){const o={};PIL.forEach(p=>{let c=0;valid().filter(l=>l.pillar===p&&l.outcome!=='DRAW').forEach(l=>{const w=l.outcome==='A'?l.scoreA:l.scoreB,lo=l.outcome==='A'?l.scoreB:l.scoreA;if(lo-w>=.8)c++});o[p]=c});return o}
function gaps(){const R=pool(),out=[];PIL.forEach(p=>{if(pdu(p)<MIN_P)return;const a=[...R].sort((x,y)=>rec(y).pillarElo[p].elo-rec(x).pillarElo[p].elo),b=[...R].sort((x,y)=>y[p]-x[p]);a.forEach((m,i)=>{const d=b.indexOf(m)-i;if(Math.abs(d)>=3)out.push(`${m.title}: ${LBL[p]} ${d>0?'outperforms':'underperforms'} its score by ${Math.abs(d)} spots`)})});return out}
/* UI */
const E=t=>esc(String(t));
function topPanel(){const el=$('#ar_top');if(!el)return;
 document.body.classList.toggle('ar_rk',so==='elo');
 if(so!=='elo'){el.hidden=true;return}
 el.hidden=false;
 if(!unlocked()){const V=valid().length;el.innerHTML=`<div class="ar_box"><h3>Rankings</h3><div class="ar_bar"><i style="width:${Math.min(100,V/MIN_G*100)}%"></i></div><div class="mut">${V} / ${MIN_G} duels to unlock. Rated titles will be placed here.</div><div class="ar_row"><button class="main" data-open="1">Start a Face-Off</button></div></div>`;return}
 const R=ranks();
 el.innerHTML=R.length?'<div class="ar_grid">'+R.map(x=>{const d=x.div,mv=d>0?`<span class="ar_dv up">+${d}</span>`:d<0?`<span class="ar_dv dn">−${-d}</span>`:`<span class="ar_dv">＝</span>`;
  return `<article class="ar_gc"><div class="ar_cov">${src(x.m)?`<img alt="" src="${E(src(x.m))}">`:''}<span class="ar_num">${x.eloRank}</span></div><h2>${E(x.m.title)}</h2><div class="ar_meta"><span>${Math.round(x.r.elo)} Elo${x.r.matches<MIN_S?'*':''}</span>${mv}</div></article>`}).join('')+'</div><div class="mut" style="margin-top:8px">Rated titles only. +/− = places moved vs your rating order. * = provisional.</div>':'<p class="mut">No rated titles yet.</p>'}
function card(m,p,k){return `<div class="ar_c"><button class="ar_cv" data-pick="${k}">${src(m)?`<img alt="" src="${E(src(m))}">`:''}<b>${E(m.title)}</b><small>${LBL[p]}: ${(+m[p]).toFixed(1)} · Overall ${P(m).toFixed(1)}</small></button><div class="ar_st"><button data-s="${k}:slight">Slightly</button><button data-s="${k}:strong">Strongly</button></div></div>`}
function render(){const d=$('#ar_dlg');if(!d||!d.open)return;
 const n=pool().length,V=valid().length,u=unlocked(),pct=Math.min(100,V/MIN_G*100);
 let h=`<h3>Face-Off</h3><div class="mut">Duels never change your pillar scores. Only fully rated titles take part.</div>`;
 h+=u?`<div class="ar_bar"><i style="width:100%"></i></div><div class="mut">Top Rankings unlocked · ${V} duels</div>`:`<div class="ar_bar"><i style="width:${pct}%"></i></div><div class="mut">${V} / ${MIN_G} duels to unlock Top Rankings</div>`;
 h+=`<div class="ar_chips">${PIL.map(p=>{const c=pdu(p);return `<span class="${c>=MIN_P?'ok':''}">${LBL[p].split(' ')[0]}: ${Math.min(c,MIN_P)}/${MIN_P}</span>`}).join('')}</div>`;
 if(n<2)h+=`<p>Rate at least 2 titles (all four pillars) to start a Face-Off.</p>`;
 else if(!cur)h+=`<p>No eligible pairs right now.</p>`;
 else h+=`<div class="ar_q">Which title has better <b>${LBL[cur.p]}</b>?</div><div class="ar_duel">${card(cur.a,cur.p,'A')}${card(cur.b,cur.p,'B')}</div><div class="mut" style="text-align:center;margin-top:8px">Tap a cover for a clear pick, or choose Slightly / Strongly. ${sess?sess+' this session':''}</div><div class="ar_row"><button data-o="DRAW">Equal</button><button data-o="SKIP">Skip</button><button data-o="UNDO">Undo last</button></div>`;
 if(u){const R=ranks();h+=`<h3 style="margin-top:16px">Diagnostics</h3>`;
  const dr=drift(),flag=PIL.filter(p=>dr[p]>=2&&pdu(p)>=MIN_P).map(p=>`${LBL[p]}: lower-scored titles won ${dr[p]} duels. Consider revisiting your rubric.`),g=gaps();
  h+=(flag.concat(g).map(t=>`<p class="mut">• ${E(t)}</p>`).join(''))||`<p class="mut">No divergences flagged yet. Per-pillar flags unlock at ${MIN_P} duels each.</p>`;
  h+=`<div class="mut" style="margin-top:8px">Top blended picks: ${E([...R].sort((x,y)=>y.blend-x.blend).slice(0,3).map(x=>x.m.title).join(' · '))}</div>`}
 h+=`<div class="ar_row"><button data-o="CLOSE">Close</button></div>`;d.innerHTML=h}
function open(){const d=$('#ar_dlg');if(!cur)next();d.showModal();render()}
function mount(){
 if($('#ar_b'))return;const add=$('#add');if(!add)return;
 const b=document.createElement('button');b.id='ar_b';b.className='main ic1';b.setAttribute('aria-label','Face-Off');b.title='Face-Off';b.innerHTML='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="13.2" width="5" height="7.5" rx="1.4" style="fill:currentColor;stroke:none"/><rect x="17" y="9.5" width="5" height="11.3" rx="1.4" style="fill:currentColor;stroke:none"/><path d="M12 21.5V4.6M8.5 7.2L12 4.6l3.5 2.6" style="fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round"/></svg>';add.before(b);b.onclick=open;
 const d=document.createElement('dialog');d.id='ar_dlg';document.body.append(d);
 d.onclick=e=>{const t=e.target.closest('button');if(!t)return;if(t.dataset.pick)duel(t.dataset.pick,'win');else if(t.dataset.s){const q=t.dataset.s.split(':');duel(q[0],q[1])}else if(t.dataset.o==='CLOSE')d.close();else if(t.dataset.o==='UNDO')undo();else if(t.dataset.o)duel(t.dataset.o)};
 const tp=document.createElement('div');tp.id='ar_top';tp.hidden=true;$('#list').before(tp);tp.onclick=e=>{if(e.target.closest('[data-open]'))open()}}
/* keep Top Rankings panel in sync after every redraw, without touching an in-progress duel */
const od=window.draw;if(typeof draw==='function'){const o=draw;draw=function(){const r=o.apply(this,arguments);try{mount();topPanel()}catch(e){}return r}}
mount();
return{eloOf,unlocked,export:()=>db,import:o=>{if(o&&o.eloVersion===2){db=o;persist()}}}})();
