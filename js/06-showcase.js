/* Manhwa shelf - Showcase carousel, engine, palette, region picker, zoom/pan, colour-role editor */
(() => {
  const q=$('#q'),clean=() => {
    if(location.hash) history.replaceState(null,'',location.pathname+location.search)
  };

  addEventListener('keydown',e => {
    const t=document.activeElement.tagName;
    if(e.key==='/'&&!e.metaKey&&!e.ctrlKey&&!/^(INPUT|TEXTAREA|SELECT)$/.test(t)) {
      e.preventDefault();
      q.focus();
      q.select()
    } else if(e.key==='Escape'&&document.activeElement===q) q.blur()
  });

  // Search also needs to refresh the library when no title/page hash is active.
  // Debouncing keeps rapid typing from rebuilding the full library DOM on every key.
  let searchTimer=0;
  q.addEventListener('input',() => {
    if(location.hash) clean();
    if(searchTimer) clearTimeout(searchTimer);
    searchTimer=setTimeout(() => { searchTimer=0; draw() },120)
  });

  $('#nav').addEventListener('click',e => {
    const b=e.target.closest('[data-nav]');
    if(!b) return;
    const k=b.dataset.nav;
    if(k!=='an') scrollTo(0,0);
    if(k==='trends'||k==='profile') {
      selOn=false;
      sel.clear();
      location.hash=k;
      return
    }
    clean();
    insOn=k==='an';
    draw();
    if(insOn) goTo('#ins')
  });

  $('#nav .wm').addEventListener('click',e => {
    e.preventDefault();
    clean();
    draw()
  })
})();

const MN=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],gsg=v => Math.abs(v)<.05? '±0':(v>=0? '+':'−')+f1(Math.abs(v)),gcl=v => Math.abs(v)<.05? 'eq':v>0? 'up':'dn',mean=a => a.length? a.reduce((s,v) => s+v,0)/a.length:null,wl=(n,w) => n+' '+w+(n===1? '':'s');


/**
 * Draws the Trends page.
 */
function renderTrends() {

  const el=$('#trends'),now=Date.now(),span=trR? trR*30.44*864e5:0,all=[];

  list.forEach((m,i) => (!window.TRK||TRK.ok(m))&&m.reviews.forEach(x => {
    const a=avg(x);
    if(a!==null) all.push({ m,i,a,x,t: +x.t||0 })
  }));

  const dated=all.filter(r => r.t>0),cur=dated.filter(r => !trR||r.t>=now-span).sort((a,b) => a.t-b.t),prev=trR? dated.filter(r => r.t<now-span&&r.t>=now-2*span):[];

  const ca=mean(cur.map(r => r.a)),pa=mean(prev.map(r => r.a)),key=t => {
    const d=new Date(t);
    return d.getFullYear()*12+d.getMonth()
  };

  const seg=[[3,'3M'],[6,'6M'],[12,'12M'],[0,'All']].map(([v,l]) => `<button data-tr="${v}" aria-pressed="${trR===v}">${l}</button>`).join('');

  const head=`<div class="vh"><div><h2>Trends</h2><small>How your scores have moved over time</small></div><div class="seg">${seg}</div></div>`;

  if(!cur.length) {
    el.innerHTML=head+`<section class="jd"><p class="empty">No dated reviews in this range. Log reviews as you read and your trend builds here.${all.length>dated.length? ' '+wl(all.length-dated.length,'review')+' without a date are left out.':''}</p></section>`;
    return
  }

  const k1=key(now);
  let k0=trR? k1-trR:key(cur[0].t);
  if(k1-k0>23) k0=k1-23;

  const B=[];
  for(let k=k0;k<=k1;k++)B.push({ k,n: 0,s: 0 });
  cur.forEach(r => {
    const b=B[key(r.t)-k0];
    if(b) {
      b.n++;
      b.s+=r.a
    }
  });

  const av=B.filter(b => b.n).map(b => b.s/b.n),lo=Math.max(0,Math.floor(Math.min(...av))-1),hi=10,W=640,H=210,pl=30,pr=8,pt=10,pb=24,pw=W-pl-pr,ph=H-pt-pb,bw=pw/B.length,ys=v => pt+ph*(1-(v-lo)/(hi-lo)),mx=Math.max(...B.map(b => b.n)),st=hi-lo>6? 2:1;

  let g='';
  for(let v=lo;v<=hi;v+=st)g+=`<line x1="${pl}" x2="${W-pr}" y1="${ys(v)}" y2="${ys(v)}" class="gl"/><text x="${pl-6}" y="${ys(v)+4}" text-anchor="end">${v}</text>`;

  const ev=Math.ceil(B.length/12),pts=[];
  let bars='',xl='',dots='';

  B.forEach((b,i) => {
    const x=pl+(i+.5)*bw,mo=b.k%12,yr=Math.floor(b.k/12);
    if(b.n) {
      const h=ph*.28*b.n/mx;
      bars+=`<rect x="${x-Math.min(bw*.3,12)}" y="${pt+ph-h}" width="${Math.min(bw*.6,24)}" height="${h}" rx="2" class="cb"><title>${wl(b.n,'review')}</title></rect>`;
      const y=ys(b.s/b.n);
      pts.push(x+','+y);
      dots+=`<circle cx="${x}" cy="${y}" r="3.5" class="cd"><title>${MN[mo]} ${yr}: ${f1(b.s/b.n)} average, ${wl(b.n,'review')}</title></circle>`
    }

    if((B.length-1-i)%ev===0) xl+=`<text x="${x}" y="${H-6}" text-anchor="middle">${MN[mo]}${mo===0||i===0? ' '+String(yr).slice(2):''}</text>`
  });

  const svg=`<svg viewBox="0 0 ${W} ${H}" class="tc" role="img" aria-label="Average review score by month">${g}${bars}${pts.length>1? `<polyline points="${pts.join(' ')}" class="cl"/>`:''}${dots}${xl}</svg>`;

  const best=B.filter(b => b.n>=2).sort((a,b) => b.s/b.n-a.s/a.n)[0],ti=new Set(cur.map(r => r.i)).size,dl=pa!==null? `<small class="${gcl(ca-pa)}">${gsg(ca-pa)} vs previous</small>`:'';

  const wells=`<div class="nums"><div><b>${cur.length}</b><span>Reviews logged</span></div><div><b>${f1(ca)} ${dl}</b><span>Average score</span></div><div><b>${ti}</b><span>Titles reviewed</span></div><div><b>${best? f1(best.s/best.n):'–'}</b><span>${best? 'Best month · '+MN[best.k%12]+' '+Math.floor(best.k/12):'Best month'}</span></div></div>`;

  const gp=new Map();
  cur.forEach(r => {
    if(!gp.has(r.i)) gp.set(r.i,[]);
    gp.get(r.i).push(r)
  });

  const mv=[...gp.values()].filter(a => a.length>1).map(a => ({ i: a[0].i,m: a[0].m,f: a[0].a,l: a.at(-1).a,d: a.at(-1).a-a[0].a })),row=x => `<li><a href="#t-${x.i}">${esc(x.m.title)}</a><span class="sm">${f1(x.f)} → ${f1(x.l)}</span><b class="${gcl(x.d)}">${gsg(x.d)}</b></li>`;

  const ris=mv.filter(x => x.d>=.05).sort((a,b) => b.d-a.d).slice(0,5),fal=mv.filter(x => x.d<=-.05).sort((a,b) => a.d-b.d).slice(0,5),lst=a => a.length? `<ul class="rl">${a.map(row).join('')}</ul>`:'<p class="empty">Nothing here yet. A title needs two reviews in this range.</p>';

  let dr='';
  if(cur.length>=4) {
    const h=Math.floor(cur.length/2);
    dr=CATS.map(k => {
      const e=mean(cur.slice(0,h).map(r => r.x[k]).filter(v => v!==''&&v!=null).map(Number)),l=mean(cur.slice(h).map(r => r.x[k]).filter(v => v!==''&&v!=null).map(Number));
      return e===null||l===null? '':`<div class="pc"><span class="ml">${CS[k]}</span><b>${f1(l)}<small>/10</small></b><span class="pd ${gcl(l-e)}">${gsg(l-e)} from ${f1(e)}</span></div>`
    }).join('')
  }

  el.innerHTML=head+wells+`<section class="jd"><div class="jh"><h4 class="ml">Average score by month</h4><span class="sm lg"><i class="ld"></i>Average <i class="lb"></i>Reviews logged</span></div>${svg}${all.length>dated.length? `<p class="cap">${wl(all.length-dated.length,'review')} without a date are left out.</p>`:''}</section><div class="vg"><section class="jd"><h4 class="ml">Rising</h4>${lst(ris)}</section><section class="jd"><h4 class="ml">Falling</h4>${lst(fal)}</section></div>${dr? `<section class="jd"><h4 class="ml">Pillar drift · first half vs second half of this range</h4><div class="pcs">${dr}</div></section>`:''}`
}

$('#trends').onclick=e => {
  const b=e.target.closest('[data-tr]');
  if(b) {
    trR=+b.dataset.tr;
    renderTrends()
  }
};


/**
 * Draws the Profile page.
 */
function renderProfile() {
  const FP=scopedList();

  const el=$('#profile'),n=FP.length,R=list.map((m,i) => ({ m,i,a: avg(m) })).filter(x => !window.TRK||TRK.ok(x.m)).filter(x => x.a!==null).sort((x,y) => y.a-x.a),cnt=s => FP.filter(m => m.status===s).length,done=cnt('Completed'),drop=cnt('Dropped');

  const head=`<div class="vh"><div><h2>Profile</h2><small>Your taste as a reader, across everything you’ve scored</small></div></div>`;

  if(!R.length) {
    el.innerHTML=head+'<section class="jd"><p class="empty">Rate a few titles and your taste profile builds here.</p></section>';
    return
  }

  const P=CATS.map(k => {
    const v=FP.map(m => m[k]).filter(v => v!==''&&v!=null).map(Number);
    return { k,v: mean(v),n: v.length }
  }).filter(p => p.v!==null),hiP=[...P].sort((a,b) => b.v-a.v)[0],loP=[...P].sort((a,b) => a.v-b.v)[0];

  const sum=P.length>1&&hiP.k!==loP.k? `You score ${CN[hiP.k].toLowerCase()} highest (${f1(hiP.v)}) and ${CN[loP.k].toLowerCase()} lowest (${f1(loP.v)}).`:'';

  const fin=done+drop? Math.round(done/(done+drop)*100)+'%':'–',gen=Math.round(R.filter(x => x.a>=8).length/R.length*100),mr=[...FP].sort((a,b) => b.reviews.length-a.reviews.length)[0],tr=FP.reduce((t,m) => t+m.reviews.length,0);

  const wells=`<div class="nums"><div><b>${fin}</b><span>Finish rate</span></div><div><b>${gen}%</b><span>Scored 8 or higher</span></div><div><b>${f1(mean(R.map(x => x.a)))}</b><span>Average score given</span></div><div><b>${tr}</b><span>Reviews written</span></div></div>`;

  const fp=P.map(p => `<div class="br"><span>${CS[p.k]}</span><div class="t"><i style="${barCss(p.v)}"></i></div><b>${f1(p.v)}</b></div>`).join('');

  const G=new Map();
  FP.forEach(m => GS(m).forEach(g => {
    const o=G.get(g)||{ n: 0,s: [] };
    o.n++;
    const a=avg(m);
    if(a!==null) o.s.push(a);
    G.set(g,o)
  }));

  const gl=[...G].sort((a,b) => b[1].n-a[1].n).slice(0,8),gm=gl.length? gl[0][1].n:1,gr=gl.map(([g,o]) => `<div class="gr"><span>${esc(g)}</span><div class="gb"><u style="width:${o.n/gm*100}%"></u></div><b>${o.n}</b><span class="am">${o.s.length? '★ '+f1(mean(o.s)):'–'}</span></div>`).join('');

  const li=x => {
    const u=src(x.m);
    return `<li>${u? `<img loading="lazy" decoding="async" src="${u}" alt="">`:'<span class="th"></span>'}<a href="#t-${x.i}">${esc(x.m.title)}</a><span class="sb s-${x.m.status.toLowerCase()}">${x.m.status}</span><b class="am">★ ${f1(x.a)}</b></li>`
  },top=R.slice(0,5),low=R.length>=8? R.slice(-3).reverse():[];

  el.innerHTML=head+(sum? `<p class="lead">${sum}</p>`:'')+wells+`<div class="vg"><section class="jd"><h4 class="ml">Taste fingerprint</h4>${fp}<p class="cap">Average of your latest score on each pillar, across ${wl(R.length,'rated title')}.</p></section><section class="jd"><h4 class="ml">Genres</h4>${gr||'<p class="empty">Add genres to your titles to see them here.</p>'}<p class="cap">Title count, with your average score in each genre.</p></section></div><div class="vg"><section class="jd"><h4 class="ml">Hall of fame</h4><ul class="rl hf">${top.map(li).join('')}</ul></section>${low.length? `<section class="jd"><h4 class="ml">Toughest scores</h4><ul class="rl hf">${low.map(li).join('')}</ul></section>`:''}</div>${mr&&mr.reviews.length>1? `<p class="cap">Most reviewed: <a href="#t-${list.indexOf(mr)}">${esc(mr.title)}</a> (${mr.reviews.length} reviews).</p>`:''}`
}
const ICN={chart:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V11M10 20V4M16 20v-6M22 20H2"/></svg>',refresh:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 11-3-6.7M21 4v5h-5"/></svg>',plus:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',sliders:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>',check:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',trend:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8M15 7h6v6"/></svg>',pie:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v9h9"/><path d="M20.5 15.5A9 9 0 1111 3.5"/></svg>',theme:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 100 18c1.5 0 2.2-1 1.7-2.2-.5-1.3.3-2.5 1.7-2.5H17a4 4 0 004-4c0-5-4-9.3-9-9.3z"/><circle cx="7.8" cy="11" r=".9"/><circle cx="10.5" cy="7.2" r=".9"/><circle cx="15" cy="7.6" r=".9"/></svg>',sections:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/></svg>',grid:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.2"/><rect x="13" y="4" width="7" height="7" rx="1.2"/><rect x="4" y="13" width="7" height="7" rx="1.2"/><rect x="13" y="13" width="7" height="7" rx="1.2"/></svg>',list:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',sharp:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 9-9 9-9-9z"/></svg>',feather:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c4 4 6 7 6 10a6 6 0 01-12 0c0-3 2-6 6-10z"/></svg>',palette:'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 100 18c1.5 0 2.2-1 1.7-2.2-.5-1.3.3-2.5 1.7-2.5H17a4 4 0 004-4c0-5-4-9.3-9-9.3z"/></svg>'};
/* ---- Showcase carousel ---- */

const SC={ n: 0,i: 0,items: [],sig: '',w: 0,hold: 0,t: null,manage: false,bg: 0 };

const scAll=() => {
  try {
    const j=JSON.parse(covers.showcase||'[]');
    return Array.isArray(j)? j.filter(x => x&&/^[\w-]+$/.test(x.id)&&x.w>0&&x.h>0&&/^data:image\//.test(covers[x.id+'t']||'')):[]
  } catch(e) {
    return []
  }
};
/* each image belongs to one page (tracker); the All page shows every image */
const scVis=x => !window.TRK||TRK.showOk(x);
const scMan=() => scAll().filter(scVis);
const scSave=m => {
  const keep=scAll().filter(x => !scVis(x)),dk=window.TRK? TRK.def():'';
  return putCover('showcase',JSON.stringify([...keep,...m.map(({ id,w,h,k }) => ({ id,w,h,k: k||dk }))]))
};

const thumbOf=im => {
  const c=document.createElement('canvas'),mx=Math.max(im.width,im.height),mn=Math.min(im.width,im.height),k=Math.min(1,Math.max(560/mx,320/mn));
  c.width=Math.max(1,Math.round(im.width*k));
  c.height=Math.max(1,Math.round(im.height*k));
  const x=c.getContext('2d');
  x.fillStyle='#fff';
  x.fillRect(0,0,c.width,c.height);
  x.drawImage(im,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',.72)
};

const softOf=im => {
  const c=document.createElement('canvas'),mn=Math.min(im.width,im.height),k=Math.min(1,56/mn);
  c.width=Math.max(8,Math.round(im.width*k));
  c.height=Math.max(8,Math.round(im.height*k));
  const x=c.getContext('2d');
  x.fillStyle='#fff';
  x.fillRect(0,0,c.width,c.height);
  x.imageSmoothingQuality='high';
  x.drawImage(im,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',.6)
},scPend=new Set();

const midOf=im => {
  const mx=Math.max(im.width,im.height),mn=Math.min(im.width,im.height),k=Math.min(1,1900/mx,Math.max(760/mx,700/mn)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(im.width*k));
  c.height=Math.max(1,Math.round(im.height*k));
  const x=c.getContext('2d');
  x.fillStyle='#fff';
  x.fillRect(0,0,c.width,c.height);
  x.imageSmoothingQuality='high';
  x.drawImage(im,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',.82)
},scMidPend=new Set();

function ensureMid(x) {
  if(covers[x.id+'m']||scMidPend.has(x.id)) return;
  const d=covers[x.id]||covers[x.id+'t'];
  if(!/^data:image\//.test(d||'')) return;
  scMidPend.add(x.id);
  const im=new Image();
  im.onload=async() => {
    try { await putCover(x.id+'m',midOf(im)) }
    finally { scMidPend.delete(x.id) }
  };
  im.onerror=() => scMidPend.delete(x.id);
  im.src=d
}

function ensureSoft(x) {
  if(covers[x.id+'s']||scPend.has(x.id)) return;
  scPend.add(x.id);
  const im=new Image();
  im.onload=async() => {
    try { await putCover(x.id+'s',softOf(im)) }
    finally { scPend.delete(x.id) }
  };
  im.onerror=() => scPend.delete(x.id);
  im.src=covers[x.id+'t']
}


/**
 * Draws the image showcase.
 */
function renderShowcase() {

  const el=$('#sc');
  if(!el) return;
  const it=scMan(),sig=JSON.stringify(it.map(x => [x.id,x.w,x.h]));

  if(sig!==SC.sig) {
    const keep=SC.items[SC.i];
    SC.sig=sig;
    SC.items=it;
    SC.n=it.length;

    let idx=keep? it.findIndex(x => x.id===keep.id):-1;
    if(idx<0) idx=Math.min(SC.i,Math.max(0,SC.n-1));
    SC.i=Math.max(0,idx);

    $('#sc_stage').hidden=!SC.n;
    $('#sc_studio').hidden=!SC.n;
    $('#sc_man').hidden=!SC.n;
    $('#scc').textContent=SC.n? SC.n+(SC.n>1? ' images':' image'):'';
    $('#sc_hint').hidden=!!SC.n;

    if(!SC.n) {
      SC.manage=false;
      el.classList.remove('mg');
      $('#sc_mt').hidden=true
    }

    it.forEach(ensureMid);

    SC.built=false;
    SC.pos=SC.i;
    SC.vel=0;
    SC.goal=null;

    $('#sc_order').innerHTML=it.map((x,j) => `<figure data-id="${esc(x.id)}"><img loading="lazy" decoding="async" alt="" draggable="false" src="${esc(covers[x.id+'t'])}"><span>${j+1}</span></figure>`).join('');

    $('#sc_order').hidden=!(SC.manage&&SC.n>1);

    SC.w=0;
    SC.cx=[];
    clearInterval(SC.t);
    if(SC.n>1&&!matchMedia('(prefers-reduced-motion:reduce)').matches) SC.t=setInterval(() => {
      if(document.hidden||Date.now()<SC.hold||SC.manage||!$('#sc_stage').offsetParent) return;
      scGo(1)
    },4500)
  }

  const st=$('#sc_stage');
  if(SC.n&&st.clientWidth&&st.clientWidth!==SC.w) scLay(); else if(SC.n) scRefresh()
}
/* ---- Showcase engine ----
   A transform-driven coverflow. Position is one float (pos, in cards); every card is placed from it each frame,
   so dragging, flicking, clicking and autoplay all share one spring. A fixed pool of cards is recycled around
   the centre, so the strip loops forever and always reaches both screen edges. Images are cached as blob URLs. */
const scMod=(a,n) => ((a%n)+n)%n,scU=new Map();

function scUrl(key) {
  const d=covers[key];
  if(!/^data:image\//.test(d||'')) return '';
  const c=scU.get(key);
  if(c&&c.d===d) return c.u;
  let u=d;
  try {
    const i=d.indexOf(',');
    if(i>0&&/;base64$/.test(d.slice(0,i))) {
      const bin=atob(d.slice(i+1)),a=new Uint8Array(bin.length);
      for(let q=0;q<bin.length;q++) a[q]=bin.charCodeAt(q);
      u=URL.createObjectURL(new Blob([a],{ type: d.slice(5,d.indexOf(';')) }))
    }
  } catch(e) {
    u=d
  }
  if(c&&c.u.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(c.u),4000);
  scU.set(key,{ d,u });
  return u
}

const scKey=j => { const x=SC.items[j]; return covers[x.id+'m']? x.id+'m':x.id+'t' };

function scSet(el,a) {
  const n=SC.n,j=scMod(a,n),m=SC.items[j],u=scUrl(scKey(j)),w=SC.wd[j];
  el.dataset.a=a;
  el.dataset.i=j;
  el._u=u;
  el._f=0;
  el.style.width=w+'px';
  el.style.height=SC.AH+'px';
  el.style.margin=(-SC.AH/2)+'px 0 0 '+(-w/2)+'px';
  el.sf.src=u;
  el.fl.src=u;
  el.fl.alt=''
}

/* a picture finished generating (or changed): swap it in without rebuilding anything */
function scRefresh() {
  if(!SC.el||!SC.n) return;
  SC.el.forEach(el => {
    if(el._f||el.dataset.a==null) return;
    const u=scUrl(scKey(scMod(+el.dataset.a,SC.n)));
    if(u&&u!==el._u) {
      el._u=u;
      el.sf.src=u;
      el.fl.src=u
    }
  })
}

function scLay() {
  const st=$('#sc_stage'),tr=$('#sc_track');
  if(!SC.n||!st.clientWidth) return;
  st.style.removeProperty('--ah');
  st.style.removeProperty('--sh');
  const W=SC.w=st.clientWidth,cs=getComputedStyle(st),AH0=parseFloat(cs.getPropertyValue('--ah')),SH0=parseFloat(cs.getPropertyValue('--sh')),k=SC.k=SH0/AH0,G=SC.G=W<=600? 8:14;
  /* size the cards so the centre one plus about three each side fill the strip edge to edge */
  const as=SC.items.map(m => Math.min(2.6,Math.max(.6,m.w/m.h))).sort((x,y) => x-y),ab=as[as.length>>1]||.7,sides=document.documentElement.classList.contains('scmode')? (W<=600? .6:.8):(W<=600? 1.7:3.2);
  let AH=AH0;
  if(SC.n>1) AH=Math.round(Math.max(W<=600? 150:170,Math.min(AH0,((W/2-sides*G)/(.5+sides*k))/ab)));
  SC.AH=AH;
  st.style.setProperty('--ah',AH+'px');
  st.style.setProperty('--sh',(AH*k).toFixed(1)+'px');
  SC.wd=SC.items.map(m => Math.round(Math.min(Math.min(2.6,Math.max(.6,m.w/m.h))*AH,W*.9)));
  const ws=[...SC.wd].sort((x,y) => x-y),med=ws[ws.length>>1]||AH*.7;
  SC.step=med*(1+k)/2+G;
  const K=SC.n>1? Math.max(3,Math.min(9,Math.ceil((W/2)/(med*k+G))+2)):0,S=2*K+1;

  if(!SC.built||K!==SC.K) {
    SC.K=K;
    SC.S=S;
    tr.innerHTML=Array.from({ length: S },() => '<figure class="sci showcase-item"><img class="sf" alt="" draggable="false" decoding="async"><img class="fl" alt="" draggable="false" decoding="async"><i class="scd"></i></figure>').join('');
    SC.el=[...tr.children];
    SC.el.forEach(e => {
      e.sf=e.querySelector('.sf');
      e.fl=e.querySelector('.fl');
      e.dm=e.querySelector('.scd')
    });
    SC.built=true
  }

  SC.sa=new Array(SC.S).fill(null);
  if(SC.pos==null) SC.pos=SC.i;
  scPlace();
  scSettle()
}

function scPlace() {
  const n=SC.n,S=SC.S,els=SC.el;
  if(!n||!els||!S||!SC.wd||!SC.built) return;
  const k=SC.k,G=SC.G,W=SC.w,K=SC.K,pos=SC.pos,f=Math.floor(pos),t=pos-f,a0=Math.round(pos);

  for(let i=0;i<S;i++) {
    const a=S>1? i+S*Math.round((pos-i)/S):a0;
    if(SC.sa[i]!==a) {
      SC.sa[i]=a;
      scSet(els[i],a)
    }
  }

  const lo=a0-K,hi=a0+K,sc=a => k+(1-k)*Math.max(0,1-Math.abs(a-pos)),wd=a => SC.wd[scMod(a,n)]*sc(a),X={};
  X[f]=0;

  if(hi>f) {
    X[f+1]=(wd(f)+wd(f+1))/2+G;
    for(let a=f+2;a<=hi;a++) X[a]=X[a-1]+(wd(a-1)+wd(a))/2+G
  }

  for(let a=f-1;a>=lo;a--) X[a]=X[a+1]-(wd(a)+wd(a+1))/2-G;
  const c=hi>f? t*X[f+1]:0;

  for(let a=lo;a<=hi;a++) {
    const el=els[scMod(a,S)],d=Math.abs(a-pos),s=sc(a),p=Math.max(0,1-d),x=X[a]-c,hide=Math.abs(x)-wd(a)/2>W/2+12;
    el.style.visibility=hide? 'hidden':'';
    if(hide) continue;
    el.style.transform='translate3d('+x.toFixed(1)+'px,0,0) scale('+s.toFixed(4)+')';
    el.style.zIndex=Math.max(0,60-Math.round(d*6));
    el.fl.style.opacity=p.toFixed(3);
    el.dm.style.opacity=(1-p).toFixed(3);
    const on=a===a0;
    if(el.classList.contains('on')!==on) el.classList.toggle('on',on)
  }
  scUi(a0)
}
/** Keeps the "1 of N" pill in step with the centred image. */
function scUi(a0) {
  const pill=document.getElementById('sc_pill');
  if(!pill||!SC.n) return;
  const j=scMod(a0,SC.n),k=j+'|'+SC.sig;
  if(SC.uiK===k) return;
  if(SC.uiJ!==j) document.getElementById('sc').classList.remove('zm');
  SC.uiK=k;
  SC.uiJ=SC.ci=j;
  pill.textContent=(j+1)+' of '+SC.n;
}

function scTick(now) {
  SC.raf=0;
  const dt=SC.lt? Math.min(.034,(now-SC.lt)/1000):.016;
  SC.lt=now;
  let more=false;

  if(SC.drag) more=true;
  else if(SC.goal!=null) {
    const w=10,h=dt/2;
    for(let q=0;q<2;q++) {
      SC.vel+=(-w*w*(SC.pos-SC.goal)-2*w*SC.vel)*h;
      SC.pos+=SC.vel*h
    }
    if(Math.abs(SC.pos-SC.goal)<.0008&&Math.abs(SC.vel)<.01) {
      SC.pos=SC.goal;
      SC.vel=0;
      SC.goal=null
    } else more=true
  }

  scPlace();
  if(more) SC.raf=requestAnimationFrame(scTick); else scSettleSoon()
}

function scKick() {
  if(!SC.raf) {
    SC.lt=0;
    SC.raf=requestAnimationFrame(scTick)
  }
}

function scTo(a) {
  if(!SC.S||SC.n<2) return;
  SC.drag=false;
  SC.goal=a;
  SC.i=scMod(a,SC.n);
  scKick()
}

function scGo(d) {
  if(SC.n<2||!d) return;
  scTo((SC.goal!=null? SC.goal:Math.round(SC.pos))+d)
}

function scSettleSoon() {
  clearTimeout(SC.st);
  SC.st=setTimeout(scSettle,120)
}

/* heavy work waits until the strip has stopped: full-size swap for the centre card, palette theme, warming neighbours */
function scSettle() {
  if(!SC.n||!SC.el||SC.drag||SC.goal!=null) return;
  SC.i=scMod(Math.round(SC.pos),SC.n);
  scFull();
  scTheme(SC.items[SC.i]);
  const K=SC.K+1,w=[];

  for(let o=-K;o<=K;o++) {
    const u=scUrl(scKey(scMod(SC.i+o,SC.n)));
    if(!u) continue;
    const im=new Image();
    im.src=u;
    if(im.decode) im.decode().catch(() => { });
    w.push(im)
  }
  SC.warm=w
}

function scFull() {
  const n=SC.n,S=SC.S;
  if(!n||!SC.el) return;
  const a=Math.round(SC.pos),act=SC.el[scMod(a,S)];
  SC.el.forEach(el => {
    if(el._f&&el!==act) {
      el._f=0;
      el.fl.src=el._u
    }
  });
  if(!act||+act.dataset.a!==a) return;
  const m=SC.items[scMod(a,n)],u=scUrl(m.id);
  if(!u||act._f===m.id||covers[m.id]===covers[m.id+'m']) return;
  const im=new Image();
  im.src=u;
  (im.decode? im.decode():Promise.resolve()).catch(() => { }).then(() => {
    if(+act.dataset.a===a&&Math.round(SC.pos)===a&&!SC.drag) {
      act.fl.src=u;
      act._f=m.id
    }
  })
}

(() => {
  const st=$('#sc_stage'),smp=[];

  st.addEventListener('pointerdown',e => {
    if(SC.n<2||(e.pointerType==='mouse'&&e.button!==0)||e.target.closest('[data-sc],.sccapbox')) return;
    SC.dn={ x: e.clientX,y: e.clientY,p0: SC.pos,id: e.pointerId,mv: false };
    smp.length=0
  });

  st.addEventListener('pointermove',e => {
    const d=SC.dn;
    if(!d||e.pointerId!==d.id) return;
    const dx=e.clientX-d.x,dy=e.clientY-d.y;

    if(!d.mv) {
      if(Math.abs(dx)<6) return;
      if(Math.abs(dy)>Math.abs(dx)) {
        SC.dn=null;
        return
      }
      d.mv=true;
      SC.drag=true;
      SC.goal=null;
      SC.vel=0;
      d.p0=SC.pos;
      d.x=e.clientX;
      try {
        st.setPointerCapture(e.pointerId)
      } catch(x) { }
      scKick();
      return
    }

    SC.pos=d.p0-(e.clientX-d.x)/SC.step;
    SC.hold=Date.now()+8000;
    const t=performance.now();
    smp.push([t,SC.pos]);
    while(smp.length>2&&t-smp[0][0]>140) smp.shift();
    scKick()
  });

  const up=e => {
    const d=SC.dn;
    if(!d||e.pointerId!==d.id) return;
    SC.dn=null;
    if(!d.mv) return;
    SC.drag=false;
    SC.sup=true;
    setTimeout(() => SC.sup=false,60);
    const t=performance.now(),last=smp[smp.length-1];
    let v=0;

    if(last&&t-last[0]<90&&smp.length>1) {
      const b=smp[0],dt=(last[0]-b[0])/1000;
      if(dt>.012) v=(last[1]-b[1])/dt
    }

    v=Math.max(-14,Math.min(14,v));
    SC.vel=v;
    SC.goal=Math.round(SC.pos+v*.18);
    SC.i=scMod(SC.goal,SC.n);
    scKick()
  };

  st.addEventListener('pointerup',up);
  st.addEventListener('pointercancel',up);

  st.addEventListener('click',e => {
    if(SC.sup) {
      e.stopPropagation();
      e.preventDefault()
    }
  },true);

  st.addEventListener('wheel',e => {
    if(SC.n<2||Math.abs(e.deltaX)<=Math.abs(e.deltaY)) return;
    e.preventDefault();
    SC.goal=null;
    SC.vel=0;
    SC.drag=true;
    SC.pos+=e.deltaX/SC.step*.9;
    SC.hold=Date.now()+8000;
    scKick();
    clearTimeout(SC.wt);
    SC.wt=setTimeout(() => {
      SC.drag=false;
      SC.goal=Math.round(SC.pos);
      SC.i=scMod(SC.goal,SC.n);
      scKick()
    },120)
  },{ passive: false })
})();
/* ---- Showcase palette + generated backgrounds ---- */

const scLs=(k,v) => {
  try {
    if(v===undefined) return localStorage.getItem('shelf.dev.'+k);
    localStorage.setItem('shelf.dev.'+k,v)
  } catch(e) {
    return null
  }
};

const scJ=(k,d) => {
  try {
    return JSON.parse(scLs(k))||d
  } catch(e) {
    return d
  }
};

const SCP={ tpl: [1,2,3,4,5].includes(+scLs('sc.tpl'))? +scLs('sc.tpl'):3,pal: scJ('sc.pal2',{}),tok: null };
SCP.rg=scJ('sc.rg',{});
SCP.ov=scJ('sc.ov',{});

const scHex=(r,g,b) => '#'+[r,g,b].map(v => Math.round(Math.max(0,Math.min(255,v))).toString(16).padStart(2,'0')).join('');

const scRgb2hsl=(r,g,b) => {
  r/=255;
  g/=255;
  b/=255;
  const M=Math.max(r,g,b),m=Math.min(r,g,b),l=(M+m)/2,d=M-m;
  let h=0,s=0;
  if(d) {
    s=d/(1-Math.abs(2*l-1));
    h=M===r? (g-b)/d+(g<b? 6:0):M===g? (b-r)/d+2:(r-g)/d+4;
    h*=60
  }
  return [h,s,l]
};

const scHsl2hex=(h,s,l) => {
  h=((h%360)+360)%360;
  s=Math.max(0,Math.min(1,s));
  l=Math.max(0,Math.min(1,l));
  const a=s*Math.min(l,1-l),f=n => {
    const k=(n+h/30)%12;
    return l-a*Math.max(-1,Math.min(k-3,9-k,1))
  };
  return scHex(f(0)*255,f(8)*255,f(4)*255)
};

const scHex2hsl=h => scRgb2hsl(parseInt(h.substr(1,2),16),parseInt(h.substr(3,2),16),parseInt(h.substr(5,2),16));

const scLuma=(r,g,b) => (.2126*r+.7152*g+.0722*b)/255;

const scRel=h => {
  const c=[1,3,5].map(i => parseInt(h.substr(i,2),16)/255).map(v => v<=.03928? v/12.92:((v+.055)/1.055)**2.4);
  return .2126*c[0]+.7152*c[1]+.0722*c[2]
};

const scText=h => scRel(h)>.4? '#1a1c22':'#ffffff';

const scMix=(a,b,t) => scHex(...[1,3,5].map(i => parseInt(a.substr(i,2),16)*(1-t)+parseInt(b.substr(i,2),16)*t));

const scCl=(v,a,b) => Math.max(a,Math.min(b,v));

function scDerive(h,s,l) {
  const o={ primary: scHsl2hex(h,s,l),secondary: scHsl2hex(h+20,s,l+.1),accent: scHsl2hex(h,Math.min(1,s+.25),.58),highlight: scHsl2hex(h+10,.6,.8) };
  return o
}

const scGrey=l => ({ primary: scHsl2hex(0,0,l),secondary: scHsl2hex(0,0,l+.12),accent: scHsl2hex(0,0,.66),highlight: scHsl2hex(0,0,.84) });
/* pure: RGBA pixel array -> {primary,secondary,accent,highlight} */

function scFromPixels(d) {

  const B=new Map();
  let tot=0,n=0,ar=0,ag=0,ab=0;

  for(let i=0;i<d.length;i+=4) {
    if(d[i+3]<125) continue;
    const r=d[i],g=d[i+1],b=d[i+2];
    n++;
    ar+=r;
    ag+=g;
    ab+=b;

    const L=scLuma(r,g,b);
    if(L<.18||L>.92) continue;
    tot++;

    const [h,s,l]=scRgb2hsl(r,g,b),k=(Math.max(r,g,b)-Math.min(r,g,b))<16? 'n'+Math.floor(l*5):Math.floor(h/20)+'-'+Math.min(2,s*3|0)+'-'+Math.min(2,l*3|0);

    let o=B.get(k);
    if(!o) B.set(k,o={ n: 0,r: 0,g: 0,b: 0,c: 0 });
    o.n++;
    o.c+=Math.max(r,g,b)-Math.min(r,g,b);
    o.r+=r;
    o.g+=g;
    o.b+=b
  }

  if(!n) return null;

  if(tot<n*.03) {
    const [h,s,l]=scRgb2hsl(ar/n,ag/n,ab/n);
    return (Math.max(ar,ag,ab)-Math.min(ar,ag,ab))/n/255<.06? scGrey(scCl(l,.24,.5)):scDerive(h,s,scCl(l,.32,.5))
  }

  const A=[...B.values()].map(o => {
    const r=o.r/o.n,g=o.g/o.n,b=o.b/o.n,[h,s,l]=scRgb2hsl(r,g,b),f=o.n/tot;
    return { r,g,b,h,s,l,f,c: o.c/o.n/255,sc: f*(.35+s*1.65) }
  }).sort((a,b) => b.sc-a.sc);

  const D=(a,b) => Math.hypot(a.r-b.r,a.g-b.g,a.b-b.b),P=A[0],S=A.find(a => a!==P&&D(a,P)>60);

  if(A.reduce((t,x) => t+x.c*x.f,0)<.06) return scGrey(scCl(P.l,.24,.5));

  const vib=a => a.s*(1-Math.abs(a.l-.55)*1.3)*(.55+Math.min(a.f*10,.45)),pool=A.filter(a => a.f>=.004),byV=pool.slice().sort((a,b) => vib(b)-vib(a));

  const Ac=byV.find(a => D(a,P)>45&&(!S||D(a,S)>45))||byV.find(a => D(a,P)>45)||byV[0]||P;

  const Hl=pool.filter(a => a.s>.2).sort((a,b) => (b.l*.65+b.s*.35)-(a.l*.65+a.s*.35))[0]||Ac;

  const o={    
primary: scHsl2hex(P.h,P.s,scCl(P.l,.26,.6)),
    secondary: S? scHsl2hex(S.h,S.s,scCl(S.l,.28,.62)):scHsl2hex(P.h+30,P.s,scCl(P.l+.1,.3,.62)),
    accent: scHsl2hex(Ac.h,Math.max(Ac.s,.55),scCl(Ac.l,.45,.66)),
    highlight: scHsl2hex(Hl.h,Math.max(Hl.s,.55),Math.max(Hl.l,.72))  
};

  {
    const hx=h => [1,3,5].map(i => parseInt(h.substr(i,2),16)),u=hx(o.highlight),v=hx(o.accent);
    if(Math.hypot(u[0]-v[0],u[1]-v[1],u[2]-v[2])<60) o.highlight=scHsl2hex(Hl.h+35,.65,.8)
  }

  return o
}

const scImg=src => new Promise((ok,no) => {
  const im=new Image();
  if(!/^(data|blob):/.test(src)) im.crossOrigin='anonymous';
  im.onload=() => ok(im);
  im.onerror=no;
  im.src=src
});

async function scPaletteFromUrl(src) {
  const im=await scImg(src),k=Math.min(1,64/Math.max(im.width,im.height)),w=Math.max(1,Math.round(im.width*k)),h=Math.max(1,Math.round(im.height*k)),c=document.createElement('canvas');
  c.width=w;
  c.height=h;
  const x=c.getContext('2d',{ willReadFrequently: true });
  x.drawImage(im,0,0,w,h);
  const p=scFromPixels(x.getImageData(0,0,w,h).data);
  c.width=c.height=0;
  if(!p) throw new Error('blank read');
  return p
}

window.scPaletteFromUrl=scPaletteFromUrl;

async function scPalette(m) {
  if(SCP.rg[m.id]&&SCP.rg[m.id].p) return SCP.rg[m.id].p;
  if(SCP.pal[m.id]) return SCP.pal[m.id];
  let p;
  for(const k of ['t','m','']) {
    if(!covers[m.id+k]) continue;
    try {
      p=await scPaletteFromUrl(covers[m.id+k]);
      break
    } catch(e) { }
  }
  if(!p) throw new Error('no palette');
  SCP.pal[m.id]=p;
  const ids=new Set(scAll().map(x => x.id));
  for(const k of Object.keys(SCP.pal)) if(!ids.has(k)) delete SCP.pal[k];
  scLs('sc.pal2',JSON.stringify(SCP.pal));
  return p
}

function scTokens(p) {
  const [h,s]=scHex2hsl(p.primary),base=scHsl2hex(h,Math.min(s,.55),.12);
  return { '--color-primary': p.primary,'--color-secondary': p.secondary,'--color-accent': p.accent,'--color-highlight': p.highlight,'--bg-base': base,'--text-primary': scText(scMix(base,p.primary,.35)),'--text-on-accent': scText(p.accent) }
}
/* templates */

const svgUri=s => 'data:image/svg+xml,'+encodeURIComponent(s);

const GRAIN=svgUri("<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(#n)'/></svg>");

const WISP_D=['M-60 330C180 110 380 400 640 210S960 40 1080 120','M-60 360C220 190 420 410 700 250S980 110 1080 170'];

const wispUri=c => svgUri(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1000 400' preserveAspectRatio='none'><defs><filter id='b' x='-20%' y='-20%' width='140%' height='140%'><feGaussianBlur stdDeviation='12'/></filter></defs><g filter='url(#b)' fill='none' stroke='${c}' stroke-linecap='round' opacity='.55'><path d='${WISP_D[0]}' stroke-width='16'/><path d='${WISP_D[1]}' stroke-width='5'/></g></svg>`);

const WISP=`<svg class="wisp" viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden="true"><path d="${WISP_D[0]}" stroke-width="16"/><path d="${WISP_D[1]}" stroke-width="5" opacity=".6"/></svg>`;

/* Sky: swirling cloud look. Three self-contained SVG layers (palette-neutral white rims, black shading, stars) blended over palette-coloured gradients. */
const skyArm=(cx,cy,R,ph,turns) => {
  let d='';
  for(let i=0;i<=64;i++) {
    const t=i/64,a=ph+t*turns*6.2832,r=R*Math.pow(1-t,.85)+5;
    d+=(i? 'L':'M')+(cx+r*Math.cos(a)).toFixed(1)+' '+(cy+r*.8*Math.sin(a)).toFixed(1)
  }
  return d
};

const skyArms=(cx,cy,R,n,off,sw,op,col) => Array.from({ length: n },(_,k) => `<path d='${skyArm(cx,cy,R,off+k*6.2832/n,1.15)}' stroke='${col}' stroke-width='${sw}' stroke-opacity='${op}'/>`).join('');

const SKY_HEAD="<svg xmlns='http://www.w3.org/2000/svg' width='1400' height='700' viewBox='0 0 1400 700'>";

const SKY_RIM=svgUri(SKY_HEAD+`<defs><filter id='w' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='.0024 .0075' numOctaves='3' seed='4' stitchTiles='stitch' result='wp'/><feTurbulence type='fractalNoise' baseFrequency='.0032 .011' numOctaves='3' seed='11' stitchTiles='stitch' result='nz'/><feDisplacementMap in='nz' in2='wp' scale='300' xChannelSelector='R' yChannelSelector='G' result='d'/><feColorMatrix in='d' values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 2.6 0 0 0 -1.15'/><feGaussianBlur stdDeviation='9'/></filter><filter id='e' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='.0024 .0075' numOctaves='3' seed='4' stitchTiles='stitch' result='wp'/><feTurbulence type='fractalNoise' baseFrequency='.0032 .011' numOctaves='3' seed='11' stitchTiles='stitch' result='nz'/><feDisplacementMap in='nz' in2='wp' scale='300' xChannelSelector='R' yChannelSelector='G' result='d'/><feColorMatrix in='d' values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 1 0 0 0 0' result='a'/><feComponentTransfer in='a' result='b'><feFuncA type='table' tableValues='0 0 0 0 .3 1 .3 0 0 0 0'/></feComponentTransfer><feTurbulence type='fractalNoise' baseFrequency='.0035 .005' numOctaves='1' seed='2' stitchTiles='stitch' result='pt'/><feColorMatrix in='pt' values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 5 0 0 0 -3.1' result='pm'/><feComposite in='b' in2='pm' operator='in'/><feGaussianBlur stdDeviation='1.6'/></filter></defs><rect width='100%' height='100%' filter='url(#w)' opacity='.14'/><rect width='100%' height='100%' filter='url(#e)' opacity='.9'/></svg>`);

const SKY_SHADE=svgUri(SKY_HEAD+`<defs><filter id='s' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='.0016 .0048' numOctaves='3' seed='21' stitchTiles='stitch' result='w'/><feTurbulence type='fractalNoise' baseFrequency='.0026 .0072' numOctaves='2' seed='14' stitchTiles='stitch' result='n'/><feDisplacementMap in='n' in2='w' scale='320' xChannelSelector='R' yChannelSelector='G' result='d'/><feColorMatrix in='d' values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 2 0 0 0 -.85'/><feGaussianBlur stdDeviation='14'/></filter><filter id='u' x='-30%' y='-30%' width='160%' height='160%'><feGaussianBlur stdDeviation='26' result='b'/><feTurbulence type='fractalNoise' baseFrequency='.008' numOctaves='2' seed='6' result='t'/><feDisplacementMap in='b' in2='t' scale='70' xChannelSelector='R' yChannelSelector='G'/></filter></defs><rect width='100%' height='100%' filter='url(#s)' opacity='.12'/><g fill='none' stroke-linecap='round' filter='url(#u)'>${skyArms(1010,300,300,4,.6,70,.06,'#000')}</g></svg>`);

const SKY_STARS=svgUri(SKY_HEAD+"<defs><filter id='t' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='.55' numOctaves='1' seed='8' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 90 0 0 0 -72'/></filter><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='.3' stop-color='#fff'/><stop offset='.75' stop-color='#000'/></linearGradient><mask id='m'><rect width='100%' height='100%' fill='url(#g)'/></mask></defs><rect width='100%' height='100%' filter='url(#t)' mask='url(#m)'/></svg>");

const SKY_KF='@keyframes scsky{from{background-position:34% 45%,38% 45%,0 0,66% 45%,0 0,0 0}to{background-position:66% 45%,62% 45%,0 0,34% 45%,0 0,0 0}}';

const AURA_KF='@keyframes scaura{0%{background-position:0% 0%,100% 100%,0 0}100%{background-position:100% 100%,0% 0%,0 0}}';

const SCT={
  1: { css: 'radial-gradient(at 18% 22%,var(--color-primary) 0,transparent 55%),radial-gradient(at 82% 18%,var(--color-secondary) 0,transparent 52%),radial-gradient(at 70% 88%,var(--color-accent) 0,transparent 55%),radial-gradient(at 8% 85%,var(--color-secondary) 0,transparent 50%),var(--bg-base)' },
  2: { css: 'linear-gradient(118deg,var(--bg-base) 0%,var(--color-primary) 16%,color-mix(in srgb,var(--color-accent) 75%,var(--color-primary)) 31%,var(--color-primary) 44%,var(--color-secondary) 60%,color-mix(in srgb,var(--color-highlight) 40%,var(--color-secondary)) 68%,var(--color-primary) 80%,var(--bg-base) 100%)' },
  3: { css: 'repeating-conic-gradient(from 188deg at 80% -16%,color-mix(in srgb,var(--color-highlight) 26%,transparent) 0deg,transparent 2.5deg,transparent 6deg,color-mix(in srgb,var(--color-highlight) 14%,transparent) 8deg,transparent 10deg),radial-gradient(ellipse 80% 70% at 80% -5%,color-mix(in srgb,var(--color-accent) 75%,transparent),transparent 70%),var(--bg-base)' },
  4: { css: 'radial-gradient(ellipse 65% 85% at 50% 38%,var(--color-accent) 0%,var(--color-primary) 34%,var(--bg-base) 82%)' },
  5: { css: 'var(--sk-stars,url("'+SKY_STARS+'")),var(--sk-rim,url("'+SKY_RIM+'")),radial-gradient(circle min(60vmax,430px) at 27% 70%,#fff 0,color-mix(in srgb,var(--color-highlight) 90%,#fff) 2.5%,color-mix(in srgb,var(--color-highlight) 70%,transparent) 7%,color-mix(in srgb,var(--color-highlight) 35%,transparent) 22%,transparent 46%),var(--sk-shade,url("'+SKY_SHADE+'")),radial-gradient(ellipse 60% 60% at 82% 22%,color-mix(in srgb,var(--color-primary) 90%,#000) 0,transparent 70%),linear-gradient(180deg,color-mix(in srgb,var(--color-primary) 85%,#000) 0%,var(--color-primary) 30%,color-mix(in srgb,var(--color-primary) 60%,var(--color-accent)) 55%,var(--color-accent) 80%,color-mix(in srgb,var(--color-accent) 80%,#000) 100%)',x: 'background-size:cover,cover,auto,cover,auto,auto;background-repeat:no-repeat;background-position:34% 45%,38% 45%,0 0,66% 45%,0 0,0 0;background-blend-mode:screen,screen,normal,multiply,normal,normal;animation:scsky 90s ease-in-out infinite alternate;' }
};

(() => {
  const s=document.createElement('style');
  s.textContent=Object.entries(SCT).map(([k,t]) => `.sctb[data-t="${k}"]{background:${t.css};${t.x||''}}`).join('')+AURA_KF+SKY_KF+`.sctb::before{background:url("${GRAIN}")}`;
  document.head.appendChild(s)
})();

/* Bake the sky layers to small bitmaps once (iPad Safari then scrolls cheap bitmaps instead of re-running SVG filters). Falls back to the inline SVGs if anything fails. */
(() => {
  const bake=(uri,w,h) => new Promise(res => {
    const im=new Image();
    im.onload=() => {
      try {
        const c=document.createElement('canvas'),x=c.getContext('2d');
        c.width=w;c.height=h;
        x.drawImage(im,0,0,w,h);
        const d=x.getImageData(0,0,w,h).data;
        let a=0;
        for(let i=3;i<d.length;i+=64) a+=d[i];
        if(!a) return res(null);
        c.toBlob(b => res(b? URL.createObjectURL(b):null),'image/png')
      } catch(e) { res(null) }
    };
    im.onerror=() => res(null);
    im.src=uri
  });
  const go=async () => {
    for(const [k,u] of [['--sk-rim',SKY_RIM],['--sk-shade',SKY_SHADE],['--sk-stars',SKY_STARS]]) {
      const b=await bake(u,1600,800);
      if(b) document.documentElement.style.setProperty(k,'url("'+b+'")')
    }
  };
  /* Only bake when the Sky template is in use (it cost ~0.6s of main-thread time on every launch). */
  let baked=false;
  window.skyBake=() => {
    if(baked) return;
    baked=true;
    (window.requestIdleCallback||(f => setTimeout(f,400)))(go)
  };
  if(SCP.tpl===5) window.skyBake()
})();
/* ---- pick the palette from part of the image: brush or box an area and the colours come only from there ---- */
const RG_N=192,RG_ROLES=['primary','secondary','accent','highlight'],RG={ id: null,w: 0,h: 0,px: null,mc: null,im: null,hist: [],redo: [],tool: 'brush',tok: 0,any: false,fs: false,ph: null,view: { z: 1,tx: 0,ty: 0 },q: 1,zt: 0 },SCPOOL={};
const rgM=() => SC.items[SC.i%Math.max(1,SC.n)];
const rgCap=k => k[0].toUpperCase()+k.slice(1);
/** Best-quality copy of a showcase image (full size first, thumbnail last). */
async function scBest(m) {
  for(const k of ['','m','t']) {
    if(!covers[m.id+k]) continue;
    try { return await scImg(covers[m.id+k]) } catch(e) { }
  }
  throw new Error('no image')
}
const scGridOf=im => { const k=RG_N/Math.max(im.width,im.height); return [Math.max(1,Math.round(im.width*k)),Math.max(1,Math.round(im.height*k))] };
function scSample(im,w,h) {
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  const x=c.getContext('2d',{ willReadFrequently: true });
  x.imageSmoothingQuality='high';
  x.drawImage(im,0,0,w,h);
  const d=x.getImageData(0,0,w,h).data;
  c.width=c.height=0;
  return d
}
/** Copy of the pixels with everything outside the mask made transparent, which the palette code skips. */
const scCut=(px,md) => { const d=new Uint8ClampedArray(px); for(let i=3;i<d.length;i+=4) if(md[i]<128) d[i]=0; return d };
async function scSavedMask(m,w,h) {
  const r=SCP.rg[m.id];
  if(!r) return null;
  const im=await scImg(r.m),c=document.createElement('canvas');
  c.width=w;c.height=h;
  const x=c.getContext('2d',{ willReadFrequently: true });
  x.drawImage(im,0,0,w,h);
  const d=x.getImageData(0,0,w,h).data;
  c.width=c.height=0;
  return d
}
/** Distinct dominant colours of the (optionally region-cut) pixels, most common first, for the role editor. */
function scPoolFromPixels(d) {
  const B=new Map();
  let tot=0;
  for(let i=0;i<d.length;i+=4) {
    if(d[i+3]<125) continue;
    const r=d[i],g=d[i+1],b=d[i+2],L=scLuma(r,g,b);
    if(L<.1||L>.96) continue;
    tot++;
    const [h,s,l]=scRgb2hsl(r,g,b),k=(Math.max(r,g,b)-Math.min(r,g,b))<15? 'n'+Math.floor(l*6):Math.floor(h/15)+'-'+Math.min(3,s*4|0)+'-'+Math.min(3,l*4|0);
    let o=B.get(k);
    if(!o) B.set(k,o={ n: 0,r: 0,g: 0,b: 0 });
    o.n++;o.r+=r;o.g+=g;o.b+=b
  }
  const A=[...B.values()].filter(o => o.n>=Math.max(2,tot*.002)).map(o => ({ r: o.r/o.n,g: o.g/o.n,b: o.b/o.n,n: o.n })).sort((a,b) => b.n-a.n),out=[];
  for(const a of A) {
    if(out.length>=10) break;
    if(out.every(o => Math.hypot(o.r-a.r,o.g-a.g,o.b-a.b)>38)) out.push(a)
  }
  return out.map(a => scHex(a.r,a.g,a.b))
}
async function scPool(m) {
  if(SCPOOL[m.id]) return SCPOOL[m.id];
  let out=[];
  try {
    const im=await scBest(m),[w,h]=scGridOf(im),px=scSample(im,w,h),md=await scSavedMask(m,w,h);
    out=scPoolFromPixels(md? scCut(px,md):px)
  } catch(e) { }
  return SCPOOL[m.id]=out
}
/* ---- contrast ---- */
const scCr=(a,b) => { const x=scRel(a),y=scRel(b); return (Math.max(x,y)+.05)/(Math.min(x,y)+.05) };
const scVerdict=r => r>=7? ['AAA','ok']:r>=4.5? ['AA','ok']:r>=3? ['Large text only','mid']:['Fail','bad'];
/** Nearest lightness of `hex` (same hue and saturation) for which ok(candidate) passes, or null. */
function scNudge(hex,ok) {
  const [h,s,l]=scHex2hsl(hex);
  for(let d=0;d<=.6;d+=.01) for(const sg of [-1,1]) {
    const q=scHsl2hex(h,s,scCl(l+sg*d,.05,.95));
    if(ok(q)) return q
  }
  return null
}
const scFixText=p => scNudge(p.primary,q => { const T=scTokens({ ...p,primary: q }); return Math.min(scCr(T['--text-primary'],T['--bg-base']),scCr(T['--text-primary'],q))>=4.5 });
const scFixButton=p => scNudge(p.accent,q => scCr(scText(q),q)>=4.5);
/* ---- zoom and pan (full screen) ---- */
function rgView(z,tx,ty) {
  const st=$('#rg_stage'),w=st.clientWidth,h=st.clientHeight;
  z=Math.max(1,Math.min(8,z));
  tx=Math.min(0,Math.max(w-w*z,tx));
  ty=Math.min(0,Math.max(h-h*z,ty));
  if(z<=1.001) { z=1; tx=0; ty=0 }
  RG.view={ z,tx,ty };
  $('#rg_zoom').style.transform=`translate(${tx}px,${ty}px) scale(${z})`;
  const pill=$('#rg_z');
  pill.hidden=z<=1.01;
  pill.textContent=z.toFixed(1)+'×';
  clearTimeout(RG.zt);
  RG.zt=setTimeout(() => { if(Math.abs(Math.min(3,z)-RG.q)>.4) rgLayout() },160)
}
function rgZoomAt(mx,my,k) {
  const v=RG.view,z1=Math.max(1,Math.min(8,v.z*k)),ux=(mx-v.tx)/v.z,uy=(my-v.ty)/v.z;
  rgView(z1,mx-ux*z1,my-uy*z1)
}
function rgLayout() {
  const st=$('#rg_stage'),im=$('#rg_img'),ov=$('#rg_ov');
  if(!RG.im||!st) return;
  const wrap=st.parentElement,asp=RG.w/RG.h,aw=wrap.clientWidth||320,ah=RG.fs? (wrap.clientHeight||400):Math.max(180,innerHeight*.5),cw=Math.min(aw,ah*asp),ch=cw/asp,dp=Math.min(2,devicePixelRatio||1);
  st.style.width=cw+'px';
  st.style.height=ch+'px';
  const q=Math.min(3,Math.max(1,RG.view.z)),k=Math.min(q*dp,4096/Math.max(cw,ch));
  RG.q=q;
  [im,ov].forEach(c => { c.width=Math.round(cw*k); c.height=Math.round(ch*k) });
  const x=im.getContext('2d');
  x.imageSmoothingQuality='high';
  x.drawImage(RG.im,0,0,im.width,im.height);
  rgOverlay();
  rgView(RG.view.z,RG.view.tx,RG.view.ty)
}
function rgOverlay() {
  const ov=$('#rg_ov'),c=ov.getContext('2d');
  c.globalCompositeOperation='source-over';
  c.clearRect(0,0,ov.width,ov.height);
  if(!RG.mc||!RG.any) return;
  c.fillStyle='rgba(8,10,14,.62)';
  c.fillRect(0,0,ov.width,ov.height);
  c.globalCompositeOperation='destination-out';
  c.imageSmoothingQuality='high';
  c.drawImage(RG.mc,0,0,ov.width,ov.height);
  c.globalCompositeOperation='source-over'
}
function rgHint(msg) {
  const h=$('#rg_h');
  if(!h) return;
  const m=rgM(),on=!!m&&RG.id===m.id;
  h.textContent=msg||(RG.tool==='eye'? `Tap or drag over the image to set ${SCP.sel||'primary'} from that spot.`:!m? 'Add an image to the showcase first.':on&&RG.any? 'Colours come only from the bright area. Keep painting to add more.':'Nothing selected, so the whole image sets the colours. Paint or box the part you want.');
  $('#rg_undo').disabled=!on||!RG.hist.length;
  $('#rg_redo').disabled=!on||!RG.redo.length;
  $('#rg_clear').disabled=!on||!RG.any
}
function rgStrip() {
  const p=SCP.cur,el=$('#rg_strip');
  el.innerHTML=p? RG_ROLES.map(k => `<button type="button" data-er="${k}" aria-pressed="${SCP.sel===k}" style="background:${p[k]};color:${scText(p[k])}" title="${k} ${p[k].toUpperCase()}">${rgCap(k)}</button>`).join(''):''
}
async function rgLoad() {
  const m=rgM(),box=$('#sc_rg');
  if(!m||!box||!box.open) return;
  if(RG.id===m.id&&RG.px) { rgLayout(); return }
  const tok=++RG.tok;
  RG.id=m.id;RG.px=null;RG.im=null;RG.hist=[];RG.redo=[];RG.any=false;
  rgView(1,0,0);
  try {
    const im=await scBest(m),[w,h]=scGridOf(im),px=scSample(im,w,h),md=await scSavedMask(m,w,h);
    if(tok!==RG.tok) return;
    RG.w=w;RG.h=h;RG.px=px;RG.im=im;
    RG.mc=document.createElement('canvas');
    RG.mc.width=w;RG.mc.height=h;
    if(md) { RG.mc.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(md),w,h),0,0); RG.any=true }
    rgLayout();
    rgHint()
  } catch(e) { if(tok===RG.tok) rgHint('Couldn’t load this image.') }
}
function rgSync() {
  if(!$('#sc_rg')) return;
  rgHint();
  rgStrip();
  rgLoad()
}
const rgSnap=() => RG.mc.getContext('2d').getImageData(0,0,RG.w,RG.h);
const rgPush=() => { RG.hist.push(rgSnap()); RG.redo=[]; if(RG.hist.length>20) RG.hist.shift() };
function rgDab(a,b) {
  const x=RG.mc.getContext('2d');
  x.globalCompositeOperation='source-over';
  x.strokeStyle='#fff';
  x.lineCap=x.lineJoin='round';
  x.lineWidth=Math.max(.6,+$('#rg_size').value/RG.view.z);
  x.beginPath();
  x.moveTo(a[0],a[1]);
  x.lineTo(b[0]+.01,b[1]);
  x.stroke();
  RG.any=true
}
/** Nothing selected: drop the region (and any role edits made on top of it) so the whole-image palette is back. */
async function rgClear(keep) {
  const id=RG.id||(rgM()||{}).id;
  if(!id) return;
  if(RG.mc&&RG.id===id) RG.mc.getContext('2d').clearRect(0,0,RG.w,RG.h);
  RG.any=false;
  if(!keep) { RG.hist=[]; RG.redo=[] }
  delete SCP.rg[id];
  delete SCP.ov[id];
  delete SCPOOL[id];
  scLs('sc.rg',JSON.stringify(SCP.rg));
  scLs('sc.ov',JSON.stringify(SCP.ov));
  if(RG.mc) rgOverlay();
  const m=SC.items.find(x => x.id===id);
  try {
    const p=m&&await scPalette(m),c=rgM();
    if(p&&c&&c.id===id) scApply(p)
  } catch(e) { }
  rgHint()
}
function rgCommit(fromHist) {
  const md=rgSnap().data,id=RG.id;
  let n=0;
  for(let i=3;i<md.length;i+=4) if(md[i]>=128) n++;
  if(!n) { RG.any=false; rgOverlay(); rgClear(true); return }
  const p=n>=24? scFromPixels(scCut(RG.px,md)):null;
  if(!p) {
    if(fromHist) { RG.mc.getContext('2d').clearRect(0,0,RG.w,RG.h); rgClear(true); return }
    const s=RG.hist.pop();
    if(s) RG.mc.getContext('2d').putImageData(s,0,0);
    RG.any=!!SCP.rg[id];
    rgOverlay();
    rgHint('There isn’t enough colour in that area. Try a bigger one.');
    return
  }
  RG.any=true;
  rgOverlay();
  SCP.rg[id]={ m: RG.mc.toDataURL('image/png'),p };
  delete SCP.ov[id];
  delete SCPOOL[id];
  const ids=new Set(scAll().map(x => x.id));
  for(const k of Object.keys(SCP.rg)) if(!ids.has(k)) delete SCP.rg[k];
  scLs('sc.rg',JSON.stringify(SCP.rg));
  scLs('sc.ov',JSON.stringify(SCP.ov));
  const c=rgM();
  if(c&&c.id===id) scApply(p); else rgHint()
}
/** Full-screen editor. Moved to <body> while open because the showcase has a transformed ancestor that would trap position:fixed. */
function rgFull(on) {
  const ui=$('#rg_ui');
  if(!ui||on===RG.fs) return;
  if(on) {
    RG.ph=document.createComment('rg');
    ui.parentNode.insertBefore(RG.ph,ui);
    document.body.appendChild(ui);
    ui.classList.add('fs');
    document.documentElement.style.overflow='hidden'
  } else {
    if(RG.ph&&RG.ph.parentNode) { RG.ph.parentNode.insertBefore(ui,RG.ph); RG.ph.remove() }
    ui.classList.remove('fs');
    document.documentElement.style.overflow=''
  }
  RG.fs=on;
  rgView(1,0,0);
  $('#rg_fs').setAttribute('aria-label',on? 'Exit full screen':'Full screen');
  requestAnimationFrame(() => { rgLayout(); requestAnimationFrame(rgLayout) })
}
/* ---- colour role editor: swap roles, rotate them, or assign any colour from the picked area ---- */
function scEdSet(next) {
  const m=rgM();
  if(!m) return;
  SCP.ov[m.id]=next;
  const ids=new Set(scAll().map(x => x.id));
  for(const k of Object.keys(SCP.ov)) if(!ids.has(k)) delete SCP.ov[k];
  scLs('sc.ov',JSON.stringify(SCP.ov));
  scApply(next)
}
function scEdRender() {
  const box=$('#sc_ed');
  if(!box) return;
  const p=SCP.cur,m=rgM();
  rgStrip();
  $('#ed_roles').innerHTML=p? RG_ROLES.map(k => `<button type="button" data-er="${k}" aria-pressed="${SCP.sel===k}" style="background:${p[k]};color:${scText(p[k])}">${rgCap(k)}<b>${p[k].toUpperCase()}</b></button>`).join(''):'';
  $('#ed_h').textContent=SCP.sel? `Tap a colour to use for ${SCP.sel}, or tap another role to swap them.`:'Tap a role, then a colour. Tap two roles to swap them.';
  $('#ed_reset').disabled=!m||!SCP.ov[m.id];
  const T=SCP.tok;
  if(T) {
    const rows=[['Text on background',Math.min(scCr(T['--text-primary'],T['--bg-base']),scCr(T['--text-primary'],T['--color-primary'])),'text'],['Button label',scCr(T['--text-on-accent'],T['--color-accent']),'btn']];
    $('#ed_cc').innerHTML=rows.map(([n,r,k]) => { const v=scVerdict(r); return `<div class="ed-ccr"><span>${n}</span><b class="${v[1]}">${r.toFixed(1)}:1</b><em>${v[0]}</em>${r<4.5? `<button type="button" data-fix="${k}">Fix</button>`:''}</div>` }).join('');
    $('#ed_warn').hidden=rows.every(x => x[1]>=4.5)
  }
  if(!box.open||!m) return;
  const id=m.id;
  scPool(m).then(pool => {
    const c=rgM();
    if(!c||c.id!==id) return;
    $('#ed_pool').innerHTML=pool.length? pool.map(h => `<button type="button" data-ep="${h}" style="background:${h}" aria-label="Use ${h.toUpperCase()}" title="${h.toUpperCase()}"></button>`).join(''):'<small>No colours found.</small>'
  })
}

/* apply */

function scApply(p) {
  if(!p) return;
  SCP.cur=p;
  const T=SCP.tok=scTokens(p),r=$('#sc');
  for(const k in T) r.style.setProperty(k,T[k]);

  const lab={ primary: 'Primary',secondary: 'Secondary',accent: 'Accent',highlight: 'Highlight' };

  $('#sc_sw').innerHTML=[...Object.keys(lab).map(k => [lab[k],p[k]]),['Base',T['--bg-base']]].map(([n,h]) => `<button type="button" data-hex="${h}" style="background:${h};color:${scText(h)}" aria-label="Copy ${n} ${h}"><span>${n}</span><b>${h.toUpperCase()}</b></button>`).join('');

  scLs('sc.last',JSON.stringify(p));
  scEdRender();
  rgSync()
}

function scTheme(m) {
  if(!m) return;
  scPalette(m).then(p => {
    const c=SC.items[SC.i%Math.max(1,SC.n)];
    if(c&&c.id===m.id) scApply(SCP.ov[m.id]||p)
  }).catch(() => { })
}

function scSetTpl(n,fade) {
  SCP.tpl=n;
  if(n===5&&window.skyBake) skyBake();
  scLs('sc.tpl',String(n));
  for(const e of [$('#sc_bg'),$('#sc_mock')]) {
    e.dataset.t=n;
    if(fade&&e.animate) e.animate([{ opacity: .15 },{ opacity: 1 }],{ duration: 800,easing: 'ease' })
  }

  document.querySelectorAll('#sc_tabs button').forEach(b => b.setAttribute('aria-pressed',+b.dataset.tp===n))
}

function scExport() {
  const T=SCP.tok;
  if(!T) return '';
  const t=SCT[SCP.tpl],q=s => s.replace(/\n$/,'');

  return q(`:root {\n${Object.entries(T).map(([k,v]) => `  ${k}: ${v};`).join('\n')}\n}\n\n/* Put your content inside .hero-bg; direct children sit above the grain. */\n.hero-bg {\n  position: relative;\n  isolation: isolate;\n  overflow: hidden;\n  color: var(--text-primary);\n  background-color: var(--bg-base);\n  background: ${t.css};\n${t.x? '  '+t.x.split(';').filter(Boolean).join(';\n  ')+';\n':''}}\n.hero-bg > * { position: relative; z-index: 1; }\n.hero-bg::before {\n  content: "";\n  position: absolute;\n  inset: 0;\n  z-index: 0;\n  pointer-events: none;\n  opacity: .22;\n  mix-blend-mode: overlay;\n  background: url("${GRAIN}");\n}\n${false? `.hero-bg::after {\n  content: "";\n  position: absolute;\n  inset: 0;\n  z-index: 0;\n  pointer-events: none;\n  mix-blend-mode: screen;\n  background: url("${wispUri(T['--color-highlight'])}") center / 100% 100% no-repeat;\n}\n`:''}${false? AURA_KF+'\n@media (prefers-reduced-motion: reduce) { .hero-bg { animation: none; } }\n':''}`)
}

async function scCopy(txt,done) {
  try {
    await navigator.clipboard.writeText(txt)
  } catch(e) {
    const a=document.createElement('textarea');
    a.value=txt;
    a.style.cssText='position:fixed;opacity:0';
    document.body.appendChild(a);
    a.select();
    try {
      document.execCommand('copy')
    } catch(_) { }
    a.remove()
  }
  done&&done()
}

(() => {
  const ov=$('#rg_ov'),stage=$('#rg_stage'),loupe=$('#rg_loupe'),ptrs=new Map();
  let drag=null,gest=null;
  const pt=e => { const r=ov.getBoundingClientRect(); return [(e.clientX-r.left)/r.width*RG.w,(e.clientY-r.top)/r.height*RG.h] };
  const sampleAt=p => {
    const x0=Math.floor(p[0]),y0=Math.floor(p[1]);
    let r=0,g=0,b=0,n=0;
    for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
      const x=x0+dx,y=y0+dy;
      if(x<0||y<0||x>=RG.w||y>=RG.h) continue;
      const i=(y*RG.w+x)*4;
      if(RG.px[i+3]<125) continue;
      r+=RG.px[i];g+=RG.px[i+1];b+=RG.px[i+2];n++
    }
    return n? scHex(r/n,g/n,b/n):null
  };
  const eyeAt=e => {
    const h=sampleAt(pt(e));
    if(!h) return;
    drag.hex=h;
    const r=stage.getBoundingClientRect();
    loupe.dataset.hex=h.toUpperCase();
    loupe.style.cssText=`display:block;left:${Math.max(28,Math.min(r.width-28,e.clientX-r.left))}px;top:${Math.max(28,e.clientY-r.top-58)}px;background:${h}`
  };
  const two=() => { const a=[...ptrs.values()].slice(0,2); return { m: [(a[0][0]+a[1][0])/2,(a[0][1]+a[1][1])/2],d: Math.hypot(a[0][0]-a[1][0],a[0][1]-a[1][1])||1 } };
  ov.addEventListener('pointerdown',e => {
    if(!RG.px) return;
    ptrs.set(e.pointerId,[e.clientX,e.clientY]);
    try { ov.setPointerCapture(e.pointerId) } catch(_) { }
    e.preventDefault();
    if(RG.fs&&ptrs.size===2) {
      if(drag) {
        if(!drag.eye) { const s=RG.hist.pop(); if(s) RG.mc.getContext('2d').putImageData(s,0,0); RG.any=drag.any0; rgOverlay() }
        loupe.style.display='none';
        drag=null
      }
      gest=two();
      return
    }
    if(ptrs.size>1) return;
    if(RG.fs&&e.altKey&&RG.view.z>1) { gest={ pan: [e.clientX,e.clientY] }; return }
    if((e.button||0)>0) return;
    if(RG.tool==='eye') { drag={ eye: true,hex: null }; eyeAt(e); return }
    rgPush();
    const p=pt(e);
    drag={ p0: p,last: p,any0: RG.any,snap: RG.tool==='box'? rgSnap():null };
    if(RG.tool!=='box') { rgDab(p,p); rgOverlay() }
  });
  ov.addEventListener('pointermove',e => {
    if(ptrs.has(e.pointerId)) ptrs.set(e.pointerId,[e.clientX,e.clientY]);
    if(gest) {
      const sr=stage.getBoundingClientRect(),v=RG.view;
      if(gest.pan) {
        rgView(v.z,v.tx+e.clientX-gest.pan[0],v.ty+e.clientY-gest.pan[1]);
        gest.pan=[e.clientX,e.clientY]
      } else if(ptrs.size>=2) {
        const n=two(),z1=Math.max(1,Math.min(8,v.z*n.d/gest.d)),ux=(gest.m[0]-sr.left-v.tx)/v.z,uy=(gest.m[1]-sr.top-v.ty)/v.z;
        rgView(z1,n.m[0]-sr.left-ux*z1,n.m[1]-sr.top-uy*z1);
        gest=n
      }
      return
    }
    if(!drag) return;
    if(drag.eye) { eyeAt(e); return }
    const p=pt(e),x=RG.mc.getContext('2d');
    if(RG.tool==='box') {
      x.putImageData(drag.snap,0,0);
      x.globalCompositeOperation='source-over';
      x.fillStyle='#fff';
      x.fillRect(Math.min(drag.p0[0],p[0]),Math.min(drag.p0[1],p[1]),Math.abs(p[0]-drag.p0[0]),Math.abs(p[1]-drag.p0[1]));
      RG.any=true
    } else { rgDab(drag.last,p); drag.last=p }
    rgOverlay()
  });
  const end=e => {
    ptrs.delete(e.pointerId);
    if(gest) { if(gest.pan||ptrs.size<2) gest=null; return }
    if(!drag) return;
    const d=drag;
    drag=null;
    if(d.eye) {
      loupe.style.display='none';
      if(d.hex&&SCP.cur) { if(!SCP.sel) SCP.sel='primary'; scEdSet({ ...SCP.cur,[SCP.sel]: d.hex }) }
      return
    }
    rgCommit()
  };
  ov.addEventListener('pointerup',end);
  ov.addEventListener('pointercancel',end);
  stage.addEventListener('wheel',e => {
    if(!RG.fs||!RG.px) return;
    e.preventDefault();
    const sr=stage.getBoundingClientRect();
    rgZoomAt(e.clientX-sr.left,e.clientY-sr.top,Math.exp(-e.deltaY*(e.ctrlKey? .012:.0018)))
  },{ passive: false });
  $('#rg_z').addEventListener('click',() => rgView(1,0,0));
  $('#rg_tools').addEventListener('click',e => {
    const b=e.target.closest('[data-rt]');
    if(!b) return;
    RG.tool=b.dataset.rt;
    if(RG.tool==='eye'&&!SCP.sel) SCP.sel='primary';
    document.querySelectorAll('#rg_tools button').forEach(x => x.setAttribute('aria-pressed',x===b));
    scEdRender();
    rgHint()
  });
  $('#rg_strip').addEventListener('click',e => {
    const b=e.target.closest('[data-er]');
    if(!b) return;
    SCP.sel=SCP.sel===b.dataset.er? null:b.dataset.er;
    scEdRender();
    rgHint()
  });
  $('#ed_cc').addEventListener('click',e => {
    const b=e.target.closest('[data-fix]');
    if(!b||!SCP.cur) return;
    const t=b.dataset.fix==='text',q=t? scFixText(SCP.cur):scFixButton(SCP.cur);
    if(!q) { $('#ed_h').textContent='Couldn’t find a fix by changing just this colour.'; return }
    scEdSet(t? { ...SCP.cur,primary: q }:{ ...SCP.cur,accent: q })
  });
  $('#rg_undo').addEventListener('click',() => {
    const s=RG.hist.pop();
    if(!s) return;
    RG.redo.push(rgSnap());
    RG.mc.getContext('2d').putImageData(s,0,0);
    rgCommit(true)
  });
  $('#rg_redo').addEventListener('click',() => {
    const s=RG.redo.pop();
    if(!s) return;
    RG.hist.push(rgSnap());
    RG.mc.getContext('2d').putImageData(s,0,0);
    rgCommit(true)
  });
  $('#rg_clear').addEventListener('click',() => {
    if(!RG.px||!RG.any) return;
    rgPush();
    rgClear(true)
  });
  $('#rg_fs').addEventListener('click',() => rgFull(!RG.fs));
  $('#rg_done').addEventListener('click',() => rgFull(false));
  addEventListener('keydown',e => { if(e.key==='Escape'&&RG.fs) rgFull(false) });
  $('#sc_rg').addEventListener('toggle',rgSync);
  addEventListener('resize',() => { if($('#sc_rg').open) rgLayout() });

  /* role editor */
  $('#sc_ed').addEventListener('toggle',scEdRender);
  $('#ed_roles').addEventListener('click',e => {
    const b=e.target.closest('[data-er]');
    if(!b||!SCP.cur) return;
    const k=b.dataset.er;
    if(!SCP.sel) SCP.sel=k;
    else if(SCP.sel===k) SCP.sel=null;
    else {
      const a=SCP.sel,n={ ...SCP.cur };
      [n[a],n[k]]=[n[k],n[a]];
      SCP.sel=null;
      scEdSet(n);
      return
    }
    scEdRender()
  });
  const assign=h => {
    if(!SCP.cur) return;
    if(!SCP.sel) { $('#ed_h').textContent='Tap a role first, then choose its colour.'; return }
    scEdSet({ ...SCP.cur,[SCP.sel]: h })
  };
  $('#ed_pool').addEventListener('click',e => { const b=e.target.closest('[data-ep]'); if(b) assign(b.dataset.ep) });
  $('#ed_col').addEventListener('change',e => assign(e.target.value));
  $('#ed_rot').addEventListener('click',() => {
    const p=SCP.cur;
    if(!p) return;
    scEdSet({ primary: p.highlight,secondary: p.primary,accent: p.secondary,highlight: p.accent })
  });
  $('#ed_reset').addEventListener('click',async () => {
    const m=rgM();
    if(!m||!SCP.ov[m.id]) return;
    delete SCP.ov[m.id];
    SCP.sel=null;
    scLs('sc.ov',JSON.stringify(SCP.ov));
    try { const p=await scPalette(m),c=rgM(); if(c&&c.id===m.id) scApply(p) } catch(e) { }
  });

  /* keep the carousel from auto-advancing to another image while a picker or editor is open */
  setInterval(() => { if($('#sc_rg').open||$('#sc_ed').open||RG.fs) SC.hold=Date.now()+8000 },2000)
})();

(() => {
  for(const id of ['#sc_bg','#sc_mock']) $(id).insertAdjacentHTML('afterbegin',WISP);

  scSetTpl(SCP.tpl,false);
  const last=scJ('sc.last',null);
  if(last&&last.primary) scApply(last);

  $('#sc_tabs').onclick=e => {
    const b=e.target.closest('[data-tp]');
    if(b&&+b.dataset.tp!==SCP.tpl) scSetTpl(+b.dataset.tp,true)
  };

  $('#sc_sw').onclick=e => {
    const b=e.target.closest('[data-hex]');
    if(!b) return;
    const v=b.querySelector('b'),o=v.textContent;
    scCopy(b.dataset.hex,() => {
      v.textContent='Copied';
      setTimeout(() => v.textContent=o,1100)
    })
  };

  $('#sc_css').onclick=e => {
    const b=e.currentTarget,css=scExport();
    if(!css) return;
    scCopy(css,() => {
      b.textContent='Copied';
      setTimeout(() => b.textContent='Copy production CSS',1400)
    })
  };

  const sec=$('#sc'),hasF=e => [...(e.dataTransfer?.types||[])].includes('Files');

  ['dragenter','dragover'].forEach(t => sec.addEventListener(t,e => {
    if(hasF(e)) {
      e.preventDefault();
      sec.classList.add('dz')
    }
  }));

  sec.addEventListener('dragleave',e => {
    if(!sec.contains(e.relatedTarget)) sec.classList.remove('dz')
  });

  sec.addEventListener('drop',e => {
    if(!hasF(e)) return;
    e.preventDefault();
    sec.classList.remove('dz');
    window.scAdd&&window.scAdd([...e.dataTransfer.files].filter(f => f.type.startsWith('image/')))
  })
})();

(() => {
  const st=$('#sc_stage'),fi=$('#sc_f');
  let x0=null,mv=false;

  addEventListener('resize',() => {
    if(SC.n&&st.clientWidth&&st.clientWidth!==SC.w) scLay()
  });
  if(window.ResizeObserver) new ResizeObserver(() => {
    if(SC.n&&st.clientWidth&&st.clientWidth!==SC.w) scLay(false)
  }).observe(st);

  ['pointerdown','touchstart','wheel'].forEach(t => st.addEventListener(t,() => {
    SC.hold=Date.now()+8000;
    SC.tgt=null
  },{ passive: true }));



  st.addEventListener('mouseenter',() => SC.hold=Date.now()+8000);
  st.addEventListener('focusin',() => SC.hold=Date.now()+8000);

  st.addEventListener('keydown',e => {
    if(e.target.closest('.sccapbox')) return;
    if(e.key==='ArrowRight') scGo(1); else if(e.key==='ArrowLeft') scGo(-1); else if(e.key==='Enter') scOpen()
  });

  st.addEventListener('click',e => {
    const n=e.target.closest('[data-sc]');
    if(n) {
      scGo(+n.dataset.sc);
      return
    }
    const f=e.target.closest('.sci');
    if(!f) return;
    if(f.classList.contains('on')) {
      if(!SC.manage) scOpen(); else $('#sc').classList.toggle('zm')
    } else scTo(+f.dataset.a)
  });

  $('#sc_add').onclick=() => fi.click();

  $('#sc_man').onclick=() => {
    SC.manage=!SC.manage;
    $('#sc').classList.toggle('mg',SC.manage);
    $('#sc_mt').hidden=!SC.manage;
    $('#sc_man').innerHTML=SC.manage? ICN.check+' Done':ICN.sliders+' Manage';
    $('#sc_order').hidden=!(SC.manage&&SC.n>1);
    if(!SC.manage) $('#sc').classList.remove('zm');
    SC.uiK='';
    scUi(Math.round(SC.pos))
  };

  if(window.Sortable) Sortable.create($('#sc_order'),{    
draggable: 'figure',animation: 150,delay: 150,delayOnTouchOnly: true,forceFallback: true,fallbackOnBody: true,
    onEnd: async e => {
      if(e.oldIndex===e.newIndex) return;
      const ids=[...e.to.querySelectorAll('figure')].map(f => f.dataset.id),man=scMan(),by=new Map(man.map(x => [x.id,x])),nx=ids.map(id => by.get(id)).filter(Boolean);
      if(nx.length===man.length) await scSave(nx)
    }  
});

  const scAdd=async fs => {
    if(!fs.length||!ready) return;
    const man=scMan(),b=$('#sc_add');
    b.disabled=true;
    let k=0;

    for(const f of fs) {
      b.textContent='…';b.title=`Adding ${++k} of ${fs.length}`;
      let im=null;
      try {
        im=await createImageBitmap(f);
        const mx=Math.max(im.width,im.height),mn=Math.min(im.width,im.height),id='s'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),
          full=f.type==='image/gif'
            // GIFs are stored untouched: compressing would keep only the first frame.
            ? await new Promise((ok,no) => {
              if(f.size>15e6) return no(new Error('GIF over 15 MB'));
              const r=new FileReader();
              r.onload=() => ok(r.result);
              r.onerror=no;
              r.readAsDataURL(f)
            })
            : await shrink(f,{ lim: 800000,maxd: Math.min(mx,Math.max(2200,1100*mx/mn)) });
        if(!await putCovers([[id+'t',thumbOf(im)],[id+'m',midOf(im)],[id,full]])) throw new Error('image save failed');
        man.push({ id,w: im.width,h: im.height })
      } catch(x) {
        warn('One image couldn’t be added. GIFs must be under 15 MB.')
      } finally {
        if(im&&typeof im.close==='function') im.close()
      }
    }

    if(!await scSave(man)) warn('The showcase list couldn’t be saved. Any successfully stored images are still in storage; retry saving the showcase.');
    b.disabled=false;
    b.textContent='+'
  };
  window.scAdd=scAdd;
  fi.onchange=e => {
    const fs=[...e.target.files];
    e.target.value='';
    scAdd(fs)
  };

  $('#sc_mt').onclick=async e => {
    const a=e.target.closest('[data-sm]')?.dataset.sm;
    if(!a||!SC.n) return;
    const man=scMan(),j=SC.i%SC.n;
    let gone=[],removed=new Map();

    if(a==='del') {
      if(!confirm('Remove this image from the showcase?')) return;
      const [r]=man.splice(j,1);
      gone=[r.id,r.id+'t',r.id+'s',r.id+'m'];
      for(const k of gone) { removed.set(k,covers[k]); delete covers[k] }
    }

    if(!await scSave(man)) {
      removed.forEach((v,k) => { if(v!==undefined) covers[k]=v });
      warn('The Showcase could not be updated; the image has not been removed.');
      return
    }

    if(covRef) for(const k of gone) {
      try {
        await covRef.doc(k).delete()
      } catch(e) { }
    }
  };

  const v=$('#sc_view');

  window.scOpen=() => {
    if(!SC.n) return;
    scShow();
    if(!v.open) v.showModal()
  };

  window.scShow=() => {
    const m=SC.items[SC.i%SC.n],d=covers[m.id]||covers[m.id+'t'],im=$('#sc_vi');
    im.src=d;
    im.alt='';
    $('#sc_vc').textContent=(SC.i%SC.n+1)+' / '+SC.n;
    $('#sc_vb').classList.toggle('tall',m.w/m.h<.6)
  };

  v.addEventListener('click',e => {
    const a=e.target.closest('[data-v]')?.dataset.v;
    if(a==='x'||e.target===v||e.target.id==='sc_vb') v.close(); else if(a==='p'||a==='n') {
      scGo(a==='n'? 1:-1);
      scShow()
    }
  });

  v.addEventListener('keydown',e => {
    if(e.key==='ArrowRight') {
      scGo(1);
      scShow()
    } else if(e.key==='ArrowLeft') {
      scGo(-1);
      scShow()
    }
  });

  renderShowcase()
})();
