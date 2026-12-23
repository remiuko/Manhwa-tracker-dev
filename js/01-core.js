/* Manhwa shelf - Seed data, helpers, fuzzy search, sorting, drag-to-reorder, sparklines */
const SEED=[],KEY='manhwaShelf.dev.v1',FIELDS=['zoom','fit','pos','gallery','added','updated','readAt','cover','title','genre','status','rel','read','total','latest','al','characters','art','story','world','notes','reviews','reviewDraft','doneAt','desc','unfollow','bm','kind','mal','link'],
  ST=['Reading','Backlog','Completed','Dropped'],CATS=['characters','art','story','world'],RELS=['Ongoing','Hiatus','Completed','Cancelled'],RC={ Ongoing: '#22C55E',Hiatus: '#64748B',Completed: '#94A3B8',Cancelled: '#EF4444' },TABS=['Reading','Backlog','Completed','Dropped'],L=s => s,GS=m => String(m.genre||'').split(',').map(t => t.trim()).filter(Boolean),$=s => document.querySelector(s);

let covers={},covRef=null,pic=null,list=SEED,canSave=true,editing=null;

const esc=v => String(v??'').replace(/[&<>"']/g,c => '&#'+c.charCodeAt(0)+';');

/**
 * Smoothly scrolls an element to just under the sticky top bar.
 * Waits two frames so a section that was only just drawn has its final position.
 *
 * Args:
 *   sel (string|Element): Selector or element to scroll to.
 *   gap (number): Extra space left above it, in pixels.
 */
function goTo(sel,gap=12) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const e=typeof sel==='string'? document.querySelector(sel):sel;
    if(!e||e.hidden||!e.getClientRects().length) return;
    const nav=document.getElementById('nav'),top=nav? nav.getBoundingClientRect().height:0;
    scrollTo({ top: Math.max(0,e.getBoundingClientRect().top+scrollY-top-gap),behavior: 'smooth' })
  }))
}

/* ---- fuzzy search (Fuse.js; falls back to plain substring match if its script hasn't loaded) ---- */

let fzNames=null,fz=null;

function fuzzy(q,getNames) {
  q=String(q||'').trim();
  if(!q) return null;
  const ql=q.toLowerCase(),names=getNames(),out=new Map();

  names.forEach((n,i) => {
    if(String(n).toLowerCase().includes(ql)) out.set(i,-1)
  });

  if(window.Fuse&&ql.length>=3) {
    if(!fz||names!==fzNames) {
      fz=new Fuse(names.map((t,i) => ({ t: String(t),i })),{ keys: ['t'],threshold: .35,ignoreLocation: true,minMatchCharLength: 2,includeScore: true });
      fzNames=names
    }

    for(const r of fz.search(q)) if(!out.has(r.item.i)) out.set(r.item.i,r.score)
  }

  return out
}
/* ---- drag to reorder (Sortable.js). Order only changes under the "My order" sort. ---- */

let lsort=null,dragAt=0;

const sortOn=() => so==='manual'&&!selOn;

function setupSort() {
  const el=$('#list');
  if(!el) return;

  // The drag library only runs while "My order" is the sort. In every other mode it is
  // removed, so tapping titles (including in Select mode) never reaches code from another site.
  if(!(sortOn()&&window.Sortable)) {
    if(lsort) {
      try { lsort.destroy() } catch(e) { }
      lsort=null
    }
    return
  }

  if(lsort) return;

  if(!el.dataset.dg) {
    el.dataset.dg=1;
    el.addEventListener('click',e => {
      if(Date.now()-dragAt<400) {
        e.preventDefault();
        e.stopImmediatePropagation()
      }
    },true)
  }

  try {
    lsort=Sortable.create(el,{
      draggable: 'article',animation: 160,delay: 220,delayOnTouchOnly: true,touchStartThreshold: 6,forceFallback: true,fallbackOnBody: true,fallbackTolerance: 4,
      onEnd(e) {
        dragAt=Date.now();
        if(e.oldIndex!==e.newIndex) reorderTo([...el.querySelectorAll(':scope>article')].map(a => +a.dataset.open))
      }
    })
  } catch(e) {
    lsort=null
  }
}

function reorderTo(order) {
  if(!ready) {
    draw();
    return
  }

  const slots=[...order].sort((a,b) => a-b),old=list.slice(),to=new Map();

  order.forEach((idx,k) => {
    list[slots[k]]=old[idx];
    to.set(idx,slots[k])
  });

  sel=new Set([...sel].map(i => to.has(i)? to.get(i):i));
  save()
}
/* ---- hand-written SVG sparklines ---- */

const spark=(v,o={}) => {
  v=v.filter(Number.isFinite);
  if(v.length<2) return '';
  const mn=Math.min(...v),mx=Math.max(...v);
  if(mx===mn) return '';

  const W=o.w||120,H=o.h||24,p=3,X=i => p+i*(W-2*p)/(v.length-1),Y=a => H-p-(a-mn)/(mx-mn)*(H-2*p),pts=v.map((a,i) => [X(i),Y(a)]),
    d=pts.map((q,i) => (i? 'L':'M')+q[0].toFixed(1)+' '+q[1].toFixed(1)).join(''),e=pts[pts.length-1];

  return `<svg class="spk" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.label||'Trend')}" style="--c:${o.c||'var(--t3)'}"><path class="a" d="${d}L${e[0].toFixed(1)} ${H}L${pts[0][0].toFixed(1)} ${H}Z"/><path class="l" d="${d}"/><circle cx="${e[0].toFixed(1)}" cy="${e[1].toFixed(1)}" r="2.2"/></svg>`
};
/* monthly buckets over the last `span` months: 'count' per month, 'cum' running total, 'avg' mean of months that have data */

const MS=(rows,mode,span=12) => {
  const k=t => {
    const d=new Date(t);
    return d.getFullYear()*12+d.getMonth()
  },now=k(Date.now()),b=[];
  for(let i=0;i<span;i++)b.push({ n: 0,s: 0 });
  let base=0;

  rows.forEach(r => {
    if(!(r.t>0)) return;
    const o=now-k(r.t);
    if(o<0) return;
    if(o>=span) {
      base++;
      return
    }
    const x=b[span-1-o];
    x.n++;
    x.s+=r.v||0
  });

  if(mode==='avg') return b.filter(x => x.n).map(x => x.s/x.n);

  if(mode==='cum') {
    let c=base;
    return b.map(x => c+=x.n)
  }

  return b.map(x => x.n)
};

const barT=v => {
  v=+v;
  return v>0? `transform:scaleX(${Math.min(10,v)/10});background:${v<6? '#EF4444':v<7.5? '#F59E0B':'#22C55E'}`:'transform:scaleX(0)'
};
/* ---- AI overview ----
   AI_URL is your proxy. On Netlify it is the function in netlify/functions/overview.mjs.
   If the app is hosted elsewhere (e.g. GitHub Pages), use the full Netlify address,
   e.g. 'https://YOUR-SITE.netlify.app/.netlify/functions/overview'. */

const AI_URL='/.netlify/functions/overview',AI_KEY=KEY+'.ai',AI_FIELDS=['trajectory_archetype','score_summary','headline','journey_analysis','looking_ahead'];

let aiS={ t: '',busy: false,err: '' };

const aiLoad=() => {
  try {
    return JSON.parse(localStorage.getItem(AI_KEY)||'{}')||{}
  } catch(e) {
    return {}
  }
};

const aiSave=o => {
  try {
    localStorage.setItem(AI_KEY,JSON.stringify(o))
  } catch(e) { }
};

const aiHash=s => {
  let h=5381;
  for(let i=0;i<s.length;i++)h=(h*33^s.charCodeAt(i))>>>0;
  return h.toString(36)
};

function aiPayload(m) {

  const P=m.reviews.filter(x => avg(x)!==null).sort((a,b) => a.t-b.t||(+a.ch||0)-(+b.ch||0));

  if(!P.length) return null;

  const B=baseline(m),r1=v => Math.round(v*10)/10,sc=v => v===''||v==null? null:+v;

  return {    
title: m.title,genres: GS(m),user_genre_avg: B? r1(B.v):null,user_genre_avg_basis: B? B.label:null,
    logs: P.map((x,i) => {

      const o={        
context: x.context||(x.ch!==''&&x.ch!=null? 'Ch. '+x.ch:''),status: i===P.length-1? m.status:x.mode,overall_score: r1(avg(x)),
        sub_scores: { chars: sc(x.characters),art: sc(x.art),story: sc(x.story),world: sc(x.world) },positive_tags: x.good,negative_tags: x.bad      
};

      if(x.ch!==''&&x.ch!=null) o.chapter=+x.ch;

      if(x.text&&x.text.trim()) o.note=x.text.trim().slice(0,600);

      return o
    })  
}
}

let aiOpen=false,rvOpen=false,cmpOpen=false,rvDesc=true;
try {
  rvDesc=localStorage.getItem(KEY+'.rvOrder')!=='asc'
} catch(e) { }

addEventListener('hashchange',() => {
  aiOpen=rvOpen=cmpOpen=false
});

const scol=v => v>=7.495? '#22C55E':v>=5.995? '#F59E0B':'#EF4444';

const sxChev='<svg class="chv" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

const sx=o => `<section class="sx${o.open? '':' min'}"><div class="sx-h"><button class="sx-t" data-ai="${o.act}" aria-expanded="${!!o.open}"><span class="dot" style="--c:${o.dot}"></span><b>${o.title}</b>${o.count!=null? `<span class="ct">${o.count}</span>`:''}<span class="pv">${o.open&&!o.pvAlways? '':esc(o.pv||'')}</span>${sxChev}</button>${o.side||''}</div>${o.body&&(o.open||o.always)? `<div class="sx-b">${o.body}</div>`:''}</section>`;

const aiHas=m => {
  const c=aiLoad()[m.title];
  return !!(c&&c.data)
};

function aiBlock(m) {

  const p=aiPayload(m);
  if(!p) return '';

  const key=m.title,sig=aiHash(JSON.stringify(p)),c=aiLoad()[key],has=!!(c&&c.data),fresh=has&&c.sig===sig,busy=aiS.busy&&aiS.t===key,d=has? c.data:null;

  const err=aiS.t===key&&aiS.err? `<p class="ai-e">${esc(aiS.err)}</p>`:'';

  const btn=`<button class="sx-a" data-ai="go" ${busy? 'disabled':''}>${busy? 'Reading your logs…':has? (fresh? 'Regenerate':'Update overview'):'Generate'}</button>`;

  if(!has) return `<section class="sx"><div class="sx-h"><div class="sx-t static"><span class="dot" style="--c:#a78bda"></span><b>AI overview</b><span class="pv">Not generated yet</span></div>${btn}</div>${err? `<div class="sx-b">${err}</div>`:''}</section>`;

  const body=`<div class="ak"><span class="cp">${esc(d.trajectory_archetype)}</span><span class="sm">${esc(d.score_summary)}</span></div><p class="wr-h">${esc(d.headline)}</p><p class="wr-s">${esc(d.journey_analysis)}</p><p class="wr-s">${esc(d.looking_ahead)}</p>${fresh? '':'<p class="ai-n">Your reviews have changed since this was written.</p>'}${err}<div class="sx-f">${btn}</div>`;

  return sx({ title: 'AI overview',dot: '#a78bda',pv: d.trajectory_archetype+' · '+d.score_summary,open: aiOpen,act: 'toggle',body })
}

document.addEventListener('click',async e => {

  const b=e.target.closest('[data-ai]');
  if(!b) return;
  const act=b.dataset.ai;

  if(act==='toggle') {
    aiOpen=!aiOpen;
    page();
    return
  }

  if(act==='rtoggle') {
    rvOpen=!rvOpen;
    page();
    return
  }

  if(act==='order') {
    rvDesc=!rvDesc;
    try {
      localStorage.setItem(KEY+'.rvOrder',rvDesc? 'desc':'asc')
    } catch(x) { }
    page();
    return
  }

  if(act==='compose') {
    if(cmpOpen||(draft&&draft.id)) {
      cmpOpen=false;
      if(draft&&draft.id) draft={ ...blank(cur()),i: cur() }
    } else cmpOpen=true;
    page();
    return
  }

  if(act!=='go'||aiS.busy) return;

  const m=list[cur()];
  if(!m) return;
  const p=aiPayload(m);
  if(!p) return;

  const key=m.title,sig=aiHash(JSON.stringify(p));
  aiS={ t: key,busy: true,err: '' };
  page();

  try {

    const r=await fetch(AI_URL,{ method: 'POST',headers: { 'Content-Type': 'application/json' },body: JSON.stringify(p) });

    if(!r.ok) {
      let t='';
      try {
        t=(await r.json()).error||''
      } catch(_) { }
      throw new Error(t||'server replied '+r.status)
    }

    const d=await r.json();

    if(!AI_FIELDS.every(k => typeof d[k]==='string'&&d[k].trim())) throw new Error('the reply was missing fields');

    const all=aiLoad();
    all[key]={ sig,t: Date.now(),data: Object.fromEntries(AI_FIELDS.map(k => [k,d[k].trim()])) };
    aiSave(all);
    aiS={ t: key,busy: false,err: '' };

  } catch(x) {
    aiS={ t: key,busy: false,err: 'Couldn’t get an AI overview ('+((x&&x.message)||'network error')+').' }
  }

  page()
});


