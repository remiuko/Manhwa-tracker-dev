/* Manhwa shelf - Library rendering, sorts, selection bar, insights, progress */
/**
 * Compresses an image to fit size limits.
 *
 * Args:
 *   file (Blob): Source image.
 *   o (Object): Optional limits.
 *
 * Returns:
 *   Promise<string>: Image data URL.
 */
async function shrink(file,o={}) {
  const hi=cq()==='high',LIM=o.lim||(hi? 800000:400000),MAXD=o.maxd||(hi? 1800:1400);
  let im=null,c=null;
  try {
    im=await createImageBitmap(file);
    const side=Math.max(im.width,im.height);

    if(/^image\/(jpeg|png|webp)$/.test(file.type)&&file.size*1.37<LIM&&side<=MAXD) {
      const d=await new Promise((ok,no) => {
        const r=new FileReader();
        r.onload=() => ok(r.result);
        r.onerror=no;
        r.readAsDataURL(file)
      });
      if(/^data:image\//.test(d)) return d
    }

    c=document.createElement('canvas');
    const x=c.getContext('2d');
    let max=MAXD,q=.92,out;

    for(let n=0;n<16;n++) {
      const k=Math.min(1,max/side);
      c.width=Math.round(im.width*k);
      c.height=Math.round(im.height*k);
      x.fillStyle='#fff';
      x.fillRect(0,0,c.width,c.height);
      x.imageSmoothingQuality='high';
      x.drawImage(im,0,0,c.width,c.height);
      out=await canvasDataURL(c,q);
      if(out.length<=LIM||max<500) break;
      if(q>.81) q-=.04; else max*=.9
    }

    return out
  } finally {
    // ImageBitmap owns decoded pixel memory; release it even on the no-compression path.
    if(im&&typeof im.close==='function') im.close();
    // Drop the canvas backing store promptly instead of waiting for garbage collection.
    if(c) { c.width=0; c.height=0 }
  }
}

const src=m => {
  const d=covers[m.cover];
  return /^data:image\//.test(d)? esc(d):''
};

const avg=m => {
  const a=CATS.map(k => m[k]).filter(v => v!==''&&v!=null).map(Number).filter(Number.isFinite);
  return a.length? a.reduce((x,y) => x+y,0)/a.length:null
};

// Reuse parsed genres while a title's genre text is unchanged.
const genreCache=new WeakMap();
function cachedGenres(m) {
  const raw=String(m.genre||''),hit=genreCache.get(m);
  if(hit&&hit.raw===raw) return hit.value;
  const value=GS(m);
  genreCache.set(m,{raw,value});
  return value
}

// Cache averages by object and category values; edits invalidate the entry.
const averageCache=new WeakMap();
function cachedAverage(m) {
  const signature=JSON.stringify(CATS.map(k => m[k]));
  const hit=averageCache.get(m);
  if(hit&&hit.signature===signature) return hit.value;
  const value=avg(m);
  averageCache.set(m,{signature,value});
  return value
}

function tone() {
  return ''
}

let onlyNew=false,trR=12,stOpen=false,tab='',rated=false,so='score',view='grid',insOn=false,selOn=false,onlySel=false,askDel=false,sel=new Set(),searchNamesSource=null,searchNames=[];
try {
  view=localStorage.getItem(KEY+'.v')||view
} catch(e) { }

const SORTS={ score: 'Top rated',elo: 'Rankings',read: 'Most read',left: 'Nearly caught up',title: 'A to Z',manual: 'My order' },HUE={ Reading: '#22C55E',Backlog: '#64748B',Completed: '#94A3B8',Dropped: '#EF4444' };

const ago=t => {
  if(!+t) return '';
  const h=(Date.now()-t)/36e5;
  return h<1? 'just now':h<24? Math.floor(h)+'h ago':Math.floor(h/24)+'d ago'
};

const btn=(a,k,on,t) => `<button data-${a}="${k}" aria-pressed="${on}">${t}</button>`;


/**
 * Redraws the library view using the current filters and sort.
 */
const behind=m => +m.latest>(+m.read||0)&&m.status!=='Completed';

function scopedList() { return window.TRK? list.filter(TRK.ok):list }

// Keep each title's average score with its original library index for one render pass.
// The same values feed filtering, sorting and the summary stats below.
function libraryRows(source,include=() => true) {
  return source.map((m,i) => ({ m,i,a: cachedAverage(m),genres: cachedGenres(m) })).filter(x => include(x.m))
}

function draw(refreshInsights=true) {
  const FL=libraryRows(list,m => !window.TRK||TRK.ok(m));
  const q=$('#q').value.toLowerCase(),min=$('#min').value,nc=$('#nc').checked;

  const genres=[...new Set(FL.flatMap(x => x.genres))].sort(),g=genres.includes($('#fg').value)? $('#fg').value:'';

  $('#fg').innerHTML='<option value="">Any</option>'+genres.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  $('#fg').value=g;

  $('#fs').innerHTML='<option value="">Any</option>'+TABS.map(x => `<option value="${x}">${L(x)}</option>`).join('');
  $('#fs').value=tab;

  if(refreshInsights||searchNamesSource!==list) { searchNamesSource=list; searchNames=list.map(m => m.title) }
  const hits=fuzzy(q,() => searchNames);
  let v=FL.filter(x => (!tab||x.m.status===tab)&&(!onlyNew||behind(x.m))&&(!rated||x.a!==null)&&(!hits||hits.has(x.i))&&(!g||x.genres.includes(g))&&(!(selOn&&onlySel)||sel.has(x.i))&&(!nc||!src(x.m))&&(!min||(min==='none'? x.a===null:x.a!==null&&x.a>=+min)));

  const od=so,rem=m => {
    const t=+m.latest>0? +m.latest:+m.total;
    return m.status==='Completed'||!(t>0)? 1e9:Math.max(0,t-(+m.read||0))
  };
  v.sort((x,y) => od==='manual'? x.i-y.i:od==='title'? x.m.title.localeCompare(y.m.title):od==='score'? (y.a??-1)-(x.a??-1):od==='elo'? (window.ARENA&&ARENA.unlocked()?ARENA.eloOf(y.m)-ARENA.eloOf(x.m):(y.a??-1)-(x.a??-1)):od==='left'? rem(x.m)-rem(y.m):od==='read'? (+y.m.read||0)-(+x.m.read||0):(+y.m[od]||0)-(+x.m[od]||0)||(od==='added'? y.i-x.i:0));

  if(hits&&od!=='manual') v.sort((x,y) => hits.get(x.i)-hits.get(y.i));

  if(refreshInsights) {
    const all=FL.map(x => x.a).filter(a => a!==null),count=s => FL.filter(x => x.m.status===s).length;
  
    const rr=FL.flatMap(({m}) => m.reviews.map(x => ({ t: +x.t,v: cachedAverage(x) }))).filter(r => r.v!==null),av12=MS(rr,'avg'),avC=av12.length>1&&av12[av12.length-1]<av12[0]? 'var(--rd)':'var(--g)';
  
    const num=(n,l,sp='') => `<div><b>${n}</b><span>${l}</span>${sp}</div>`;
  
    $('#stats').innerHTML=`<div class="nums">${num(FL.length,'Titles',spark(MS(FL.map(({m}) => ({ t: +m.added })),'cum'),{ c: 'var(--t2)',label: 'Titles added over the last 12 months' }))}${num(Math.round(FL.reduce((t,{m}) => t+(+m.read||0),0)).toLocaleString(),'Chapters read')}${num(all.length? (all.reduce((a,b) => a+b,0)/all.length).toFixed(2):'–','Average score',spark(av12,{ c: avC,label: 'Average review score by month' }))}${num(all.length+' / '+FL.length,'Rated',spark(MS(rr,'count'),{ c: 'var(--g)',label: 'Reviews logged per month' }))}</div>`;
  }

  $('#tabs').innerHTML=btn('t','',!tab,'All')+TABS.map(s => btn('t',s,tab===s,L(s))).join('')+`<button data-r="1" class="rt" aria-pressed="${rated}">★ Rated</button><button data-n="1" class="rt" aria-pressed="${onlyNew}" title="Titles with chapters you haven’t read">● New chapters${FL.some(x => behind(x.m))? ' ('+FL.filter(x => behind(x.m)).length+')':''}</button>`;

  $('#shown').textContent=(v.length===FL.length? FL.length+' titles':v.length+' of '+FL.length+' titles')+(sortOn()&&window.Sortable? ' · drag to reorder (long-press on touch)':'');

  $('#sorts').innerHTML=Object.keys(SORTS).map(k => btn('s',k,so===k,(so===k&&k!=='manual'? '↓ ':'')+SORTS[k])).join('');

  [...$('#views').children].forEach(b => b.setAttribute('aria-pressed',b.dataset.v===view));

  const pic_=(m,i) => {
    const L2=+m.latest,bh=L2-(+m.read||0);
    return `<div class="cv">${src(m)? `<img loading="lazy" decoding="async" draggable="false" data-th="${esc(m.cover)}" src="${thumb(m)}" alt="" style="${look(m)}">`:'<span class="ph"></span>'}<div class="bd">${m.rel? `<span class="rl" style="--d:${RC[m.rel]}">${m.rel}</span>`:''}${L2>0? (bh<=0? '<span class="ok">Up to date</span>':`<span>${bh} new</span>`):''}</div>${selOn? `<i class="ck">${sel.has(i)? '✓':''}</i>`:''}</div>`
  };

  $('#list').className=(view==='rows'? 'rows':'')+(sortOn()&&window.Sortable? ' sortable-on':'');

  $('#list').innerHTML=v.map(({ m,i,a }) => {
    const info=`<div class="meta"><span class="ch">Ch. ${prog(m)}</span>${score(a)}</div><h2><a href="#t-${i}">${esc(m.title)}</a></h2>`;
    return `<article class="${view==='rows'? 'row':''}${selOn? ' pick':''}${sel.has(i)? ' on':''}" data-open="${i}">${pic_(m,i)}${view==='rows'? `<div>${info}</div>`:info}</article>`
  }).join('')||'<p>No titles match. Clear the filters or add one.</p>';

  setupSort();
  if(refreshInsights) insights();
  page(refreshInsights);
  selbar()
}

function selbar() {
  $('#sel_b').textContent=selOn? 'Cancel':'Select';
  $('#all_b').hidden=!selOn;
  const b=$('#selbar'),n=sel.size,allBm=n>0&&[...sel].every(i => list[i]&&list[i].bm);
  b.hidden=!selOn||!$('#page').hidden||/^#(trends|profile)$/.test(location.hash);

  b.innerHTML=askDel? `<span class="q">Delete ${n} title${n>1? 's':''}?</span><button data-sa="yes" class="dng">Delete</button><button data-sa="no">Keep</button>`:`<span class="stw"><button data-sa="status" aria-expanded="${stOpen&&n>0}" ${n? '':'disabled'}>Status</button>${stOpen&&n? `<div class="stmenu">${TABS.map(x => `<button data-sa="set:${x}">${x}</button>`).join('')}</div>`:''}</span><button data-sa="show">${onlySel? 'Show all':`Show Selected (${n})`}</button><button data-sa="genre" ${n? '':'disabled'}>Genres</button><button data-sa="alg" ${n? '':'disabled'}>AniList genres</button><button data-sa="bm" class="rnd" aria-label="${allBm? 'Remove bookmark':'Bookmark selected'}" title="Bookmark" ${n? '':'disabled'}><svg width="22" height="22" viewBox="0 0 24 24" fill="${allBm? 'currentColor':'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg></button><button data-sa="trash" class="rnd" aria-label="Delete selected" ${n? '':'disabled'}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>`
}


/**
 * Renders the statistics panel.
 */
function insights() {
  const list=scopedList();
  const el=$('#ins');
  el.hidden=!insOn;
  document.querySelectorAll('#nav [data-nav]').forEach(b => b.classList.toggle('on',b.dataset.nav===(/^#(trends|profile)$/.test(location.hash)? location.hash.slice(1):insOn&&!/^#t-/.test(location.hash)? 'an':'lib')));
  if(!insOn) return;
  const n=list.length;
  if(!n) {
    el.innerHTML='<div>Add a few titles to see your insights.</div>';
    return
  }

  const br=(l,x,mx,c,t) => `<div class="br"><span>${esc(l)}</span><div class="t"><i style="width:${mx? Math.min(100,x/mx*100):0}%;background:${c}"></i></div><b>${t??x}</b></div>`,sc=list.map(cachedAverage).filter(a => a!==null),cnt=s => list.filter(m => m.status===s).length;

  const hist=Array.from({ length: 10 },(_,k) => sc.filter(a => Math.min(9,Math.floor(a))===k).length),hm=Math.max(1,...hist),G={};
  list.forEach(m => cachedGenres(m).forEach(g => G[g]=(G[g]||0)+1));

  const top=Object.entries(G).sort((a,b) => b[1]-a[1]).slice(0,6),read=list.reduce((t,m) => t+(+m.read||0),0),kn=list.filter(m => +m.total>0),kr=kn.reduce((t,m) => t+Math.min(+m.read||0,+m.total),0),kt=kn.reduce((t,m) => t+ +m.total,0),best=list.map((m,i) => ({ m,a: cachedAverage(m) })).filter(x => x.a!==null).sort((x,y) => y.a-x.a)[0];

  el.innerHTML=`<div data-g="i"><h3>Status</h3><div class="stack">${TABS.map(s => `<i style="flex:${cnt(s)};background:${HUE[s]}"></i>`).join('')}</div>${TABS.map(s => br(L(s),cnt(s),n,HUE[s])).join('')}</div>
<div data-g="a"><h3>Score spread</h3><div class="hist">${hist.map((c,k) => `<div><i style="height:${c/hm*70}px"></i>${k}</div>`).join('')}</div><p class="cap">${sc.length} rated${sc.length? ` · average ${(sc.reduce((a,b) => a+b,0)/sc.length).toFixed(2)}`:''}</p></div>
<div data-g="a"><h3>Average by category</h3>${CATS.map(k => {
    const v=list.map(m => m[k]).filter(x => x!=='');
    return br(k[0].toUpperCase()+k.slice(1),v.length? v.reduce((a,b) => a+b,0)/v.length:0,10,'#d9a441',v.length? (v.reduce((a,b) => a+b,0)/v.length).toFixed(1):'–')
  }).join('')}</div>
<div data-g="i"><h3>Top genres</h3>${top.length? top.map(([g,c]) => br(g,c,top[0][1],'#b57bd8')).join(''):'<p class="cap">Add genres to your titles to see them here.</p>'}</div>
<div data-g="i"><h3>Progress</h3>${br('Known chapters',kr,kt,'#5dc269',kt? Math.round(kr/kt*100)+'%':'–')}${br('Completed',cnt('Completed'),n,'#4a90d9',Math.round(cnt('Completed')/n*100)+'%')}<p class="cap">${read.toLocaleString()} chapters read · ${Math.round(read/n)} per title${best? ` · top score ${best.a.toFixed(2)}, ${esc(best.m.title)}`:''}</p></div>`
}

const prog=m => {
  const x=m.read===''? '–':m.read;
  return +m.total>0? `${x} / ${m.total}`:`${x}`
},chap=m => +m.total>0? `${m.read===''? '–':m.read} / ${m.total}`:`${m.read===''? '–':m.read}`,score=a => `<span class="tile" ${tone(a)} title="Score">${a===null? '–':a.toFixed(2)}</span>`;

const CS={ characters: 'Chars',art: 'Art',story: 'Story',world: 'World' };

const UIO={ desc: '',jd: '' };
document.addEventListener('toggle',e => {
  const k=e.target&&e.target.dataset&&e.target.dataset.uio;
  if(k) UIO[k]=e.target.open? location.hash:''
},true);

const descBox=m => {
  const t=String(m.desc||'').trim();
  if(!t) return '';
  const short=t.replace(/\s+/g,' ');
  const tip='<svg class="dch" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  return `<details class="dsc" data-uio="desc"${UIO.desc===location.hash? ' open':''}><summary aria-label="Show or hide full description"><span class="dsc-c">${esc(short.slice(0,170))}${short.length>170? '…':''}</span><span class="dsc-o">${esc(m.desc)}</span>${tip}</summary></details>`
};

function dash(m) {

  const P=m.reviews.filter(x => cachedAverage(x)!==null).sort((a,b) => a.t-b.t||(+a.ch||0)-(+b.ch||0));

  if(!P.length) return '<section class="jd jslim"><p class="empty">Log a review to see this title’s rating journey.</p></section>';

  const o=P.map(cachedAverage),F=o[0],La=o[o.length-1],net=La-F,sg=v => (v>=0? '+':'−')+f1(Math.abs(v)),cl=v => Math.abs(v)<.05? 'eq':v>0? 'up':'dn';

  const arch=P.length>1? archetype(o,P.map(x => x.ch)):'First impression';

  const pil=CATS.map(k => {
    const v=P.map(x => x[k]).filter(x => x!==''&&x!=null).map(Number);
    if(!v.length) return `<div class="pc"><span class="ml">${CS[k]}</span><b class="eq">–</b></div>`;
    const c=v[v.length-1],pk=Math.max(...v),d=c-pk;
    return `<div class="pc"><span class="ml">${CS[k]}</span><b>${f1(c)}<small>/10</small></b><i class="bar"><u style="${barCss(c)}"></u></i><span class="pd ${d>-.05? 'eq':'dn'}">${d>-.05? 'At peak':sg(d)+' from peak '+f1(pk)}</span></div>`
  }).join('');

  const tc=k => {
    const c={};
    P.forEach(x => x[k].forEach(t => c[t]=(c[t]||0)+1));
    return Object.entries(c).sort((a,b) => b[1]-a[1]).slice(0,8).map(([t,n]) => `<span class="tag ${k}">${esc(t)}${n>1? `<b>${n}</b>`:''}</span>`).join('')
  };

  const tg=tc('good')+tc('bad');

  const tl=P.map((x,i) => {
    const d=i? o[i]-o[i-1]:null,c=d===null||Math.abs(d)<.05? '#64748B':d>0? '#22C55E':'#EF4444',lb=x.context||(x.ch!==''&&x.ch!=null? 'Ch. '+x.ch:when(x.t)||'Review '+(i+1));
    return `<li style="--c:${c}"><b>${f1(o[i])}</b><span>${esc(lb)}</span>${d===null? '':`<span class="${cl(d)}">${sg(d)}</span>`}</li>`
  }).join('');

  const chips=`<span class="cp">${esc(arch)}</span>${P.length>1? `<span class="net ${cl(net)}">Net ${sg(net)}</span><span class="sm">${f1(F)} → ${f1(La)}</span>${spark(o,{ w: 64,h: 18,c: net>=.05? 'var(--g)':net<=-.05? 'var(--rd)':'var(--t3)',label: 'Score trend across reviews' })}`:''}`;

  return `<details class="jd jbox" data-uio="jd"${UIO.jd===location.hash? ' open':''}><summary><span class="dot" style="--c:#6b7a89"></span><b>Rating journey</b><span class="jsm">${chips}</span>${sxChev}</summary><div class="jbody"><div class="pcs">${pil}</div>${tg? `<h4 class="ml">Sentiment</h4><div class="tgs">${tg}</div>`:''}<h4 class="ml">Timeline</h4><ol class="tl">${tl}</ol></div></details>`
}


/**
 * Shows the page that matches the address: a title, trends, profile or library.
 */
function page(refreshShowcase=true) {
  if(refreshShowcase) window.renderShowcase&&renderShowcase();
  const rt=/^#(trends|profile)$/.exec(location.hash);
  $('#trends').hidden=!rt||rt[1]!=='trends';
  $('#profile').hidden=!rt||rt[1]!=='profile';
  if(rt) {
    $('#lib').hidden=$('#page').hidden=true;
    window[rt[1]==='trends'? 'renderTrends':'renderProfile']?.();
    return
  }
  const h=/^#t-(\d+)$/.exec(location.hash),i=h? +h[1]:-1,m=list[i];
  $('#lib').hidden=!!m;
  $('#page').hidden=!m;
  if(!m) return;

  const a=cachedAverage(m),c=split(m.notes),N={ characters: 'Characters',art: 'Art',story: 'Story',world: 'Worldbuilding' },day=t => +t? new Date(+t).toLocaleDateString('en-GB'):'–';

  const row=(k,l,x='type="number" min="0" step="any" inputmode="decimal"',st='') => `<label>${l}<input data-f="${k}" value="${esc(m[k])}" placeholder="–" ${x} ${st}></label>`;

  const block=(k,t,icon) => c[k].length? `<h3>${t} (${c[k].length})</h3>`+c[k].map(x => `<div class="com ${k}"><b aria-hidden="true">${icon}</b><div>${esc(x)}</div></div>`).join(''):'';

  const fa=document.activeElement,fk=fa&&fa.dataset&&fa.dataset.d,fp=fa&&fa.selectionStart;
  $('#page').innerHTML=`<button class="back" data-p="back">← Library</button><div class="hd"><button class="cv" data-p="cover" aria-label="Cover images">${src(m)? `<img src="${src(m)}" alt="" style="${look(m)}">`:'<span class="ph">Add cover</span>'}</button><div><h2>${esc(m.title)}</h2><p>${score(a)} overall score</p><div class="step"><button data-p="-1" aria-label="One chapter back">−</button><span>Ch. ${chap(m)}</span><button data-p="1" aria-label="One chapter forward">+</button></div>${journey(m)}</div>${revBox(m)}</div>
<div class="cols"><div class="mc">${descBox(m)}${dash(m)}${reviewsUI(m)}</div><aside><div class="props"><div class="props-head"><b>Quick properties</b><button type="button" data-p="edit" aria-label="Open full title and cover editor">Cover &amp; more</button></div>${row('read','Current chapter')}${m.rel==='Ongoing'? '':row('latest','Latest chapter')+row('total','Total chapters')}${row('genre','Genres','type="text"')}${row('link','Link','type="url" inputmode="url"')}${/^https?:\/\//i.test(m.link||'')? `<a class="lnk" href="${esc(m.link)}" target="_blank" rel="noopener noreferrer">Open link ↗</a>`:''}<label>Added<span>${day(m.added)}</span></label><label>Last updated<span>${day(m.updated)}</span></label></div><div class="bar"><button data-p="edit">Edit title and cover</button></div></aside></div>`;
  if(fk) {
    const e=$('#page [data-d="'+fk+'"]');
    if(e) {
      e.focus();
      try {
        e.setSelectionRange(fp,fp)
      } catch(x) { }
    }
  }
}

function split(n) {
  const r={ good: [],bad: [],other: [] };
  String(n).split('\n').forEach(line => {
    let k='other';
    line.split('•').forEach(p => {
      let t=p.trim();
      const c=t.charAt(0);
      if(c&&'✔✓+'.includes(c)) {
        k='good';
        t=t.slice(1)
      } else if(c&&'✘✗-'.includes(c)) {
        k='bad';
        t=t.slice(1)
      }
      t=t.replace(/^\uFE0F/,'').trim();
      if(t) r[k].push(t)
    })
  });
  return r
}

const xy=p => {
  const n=({ top: '50 0',bottom: '50 100',left: '0 50',right: '100 50' }[p]||String(p||'')).split(' ').map(parseFloat);
  return n.length===2&&n.every(v => v>=0&&v<=100)? n:[50,50]
};

const zoomOf=m => Math.max(1,Math.min(3,+m.zoom||1));

const look=m => {
  const [x,y]=xy(m.pos);
  return `object-fit:${m.fit==='contain'? 'contain':'cover'};object-position:${x}% ${y}%;transform:scale(${zoomOf(m)});transform-origin:${x}% ${y}%`
};

let drag=null;

const reframe=() => {
  const f=$('#f').elements;
  $('#prev').style.cssText=look({ fit: f.fit.value,pos: f.pos.value,zoom: f.zoom.value })
};

$('#f').oninput=e => {
  if(['zoom','fit'].includes(e.target.name)) reframe()
};

$('#f').onpointerdown=e => {
  if(e.target.id!=='prev') return;
  e.preventDefault();
  e.target.setPointerCapture(e.pointerId);
  drag={ x: e.clientX,y: e.clientY,p: xy($('#f').elements.pos.value) }
};

$('#f').onpointermove=e => {
  if(!drag) return;
  const b=$('#frame').getBoundingClientRect(),c=v => Math.round(Math.max(0,Math.min(100,v)));
  $('#f').elements.pos.value=c(drag.p[0]-(e.clientX-drag.x)/b.width*100)+' '+c(drag.p[1]-(e.clientY-drag.y)/b.height*100);
  reframe()
};

$('#f').onpointerup=$('#f').onpointercancel=() => {
  drag=null
};

$('#f').addEventListener('click',e => {
  if(e.target.id!=='rs') return;
  const f=$('#f').elements;
  f.zoom.value=1;
  f.pos.value='50 50';
  f.fit.value='cover';
  reframe()
});

function open_(i) {
  if(!ready) return;
  editing=i;
  const m=i===null? clean({}):list[i];

  const inp=(k,l,x='type="number" min="0" step="any"') => `<label>${l}<input name="${k}" value="${esc(m[k])}" ${x}></label>`;

  pic=[];

  $('#f').innerHTML=`<label>Title<div class="tsw"><input name="title" value="${esc(m.title)}" required autocomplete="off" placeholder="Type to search ${window.TRK&&(editing===null? TRK.nov():TRK.nov(m))? 'novels':'AniList'}"><span class="tsi" aria-hidden="true">⌕</span><div id="ts_res" hidden></div></div></label><input type="hidden" name="genre" value="${esc(m.genre)}"><input type="hidden" name="al" value="${esc(m.al||'')}"><input type="hidden" name="mal" value="${esc(m.mal||'')}"><input type="hidden" name="latest" value="${esc(m.latest)}"><div id="frame"><img id="prev" alt="Cover preview, drag to reposition" draggable="false" style="${look(m)}" ${src(m)? `src="${src(m)}"`:'hidden'}></div><input type="hidden" name="pos" value="${xy(m.pos).join(' ')}"><input type="hidden" name="fit" value="${m.fit==='contain'? 'contain':'cover'}"><div class="cvp"><div class="cvr"><small>Drag the preview to reposition</small><button type="button" id="rs" class="ghost">Reset</button></div><div class="cvr"><span>Cover size</span><div class="seg" role="group" aria-label="Cover size"><button type="button" data-fit="cover" aria-pressed="${m.fit==='contain'? 'false':'true'}">Fill</button><button type="button" data-fit="contain" aria-pressed="${m.fit==='contain'? 'true':'false'}">Fit</button></div></div><div class="zrow"><div class="cvr"><span>Zoom</span><b id="zv"></b></div><input type="range" class="zr" name="zoom" min="1" max="3" step="0.05" value="${zoomOf(m)}" aria-label="Zoom"></div><div class="cvr"><span>Cover quality</span><div class="seg" role="group" aria-label="Cover quality"><button type="button" data-cq="standard" title="Up to about 400 KB" aria-pressed="${cq()==='high'? 'false':'true'}">Standard</button><button type="button" data-cq="high" title="Up to about 800 KB" aria-pressed="${cq()==='high'? 'true':'false'}">High</button></div></div></div><label class="addpic"><span class="plus" aria-hidden="true">+</span><span class="at">${src(m)? 'Add more images':'Add cover and images'}</span><input type="file" id="pic" accept="image/*" multiple></label><small id="picn"></small><div class="two"><label>Status<select name="status">${TABS.map(s => `<option value="${s}" ${s===m.status? 'selected':''}>${L(s)}</option>`).join('')}</select></label><label>Release<select name="rel"><option value="">Unknown</option>${RELS.map(r => `<option value="${r}" ${r===m.rel? 'selected':''}>${r}</option>`).join('')}</select></label></div><div class="two">${inp('read','Chapters read')}${inp('total','Total chapters')}</div><label>Link (where you read it)<input name="link" type="url" inputmode="url" autocomplete="off" placeholder="Paste a page link" value="${esc(m.link||'')}"></label><small id="f_rn"></small>
<div class="bar"><button class="main" value="save">Save title</button><button value="x" formnovalidate>Cancel</button>${i===null? '':'<button type="button" id="del">Delete</button>'}</div>`;

  $('#dlg').returnValue='';
  $('#dlg').showModal()
}

$('#dlg').onclose=async() => {
  if($('#dlg').returnValue!=='save') return;
  const fd=Object.fromEntries(new FormData($('#f'))),join=(k,mark) => {
    const a=String(fd[k]||'').split('\n').map(t => t.trim()).filter(Boolean);
    return a.length? mark+a.join(' • '):''
  };
  fd.notes=[join('good','✔ '),join('bad','✘ '),join('other','')].filter(Boolean).join('\n');
  const prior=list[editing]||{},m=clean({ ...prior,...fd });
  if(!m.title) return;
  const keys=[prior.cover,...extra(prior)].filter(Boolean);
  m.cover=prior.cover||'';
  m.gallery=prior.gallery||'';

  if(pic&&pic.length&&ready) {
    const entries=pic.map((data,n)=>[
      'c'+Date.now().toString(36)+n+Math.random().toString(36).slice(2,6),data
    ]);
    if(!await putCovers(entries)){
      warn('One or more images could not be saved. The title was not changed. Reopen the editor and add the images again.');
      return
    }
    keys.push(...entries.map(([key])=>key));
    m.cover=keys[0];
    m.gallery=keys.slice(1).join(',')
  }

  const o=list[editing]||{},t=Date.now();
  m.added=editing===null? t:o.added;
  m.updated=t;
  m.readAt=m.read!==(editing===null? '':o.read)? t:o.readAt;

  if(editing===null&&window.TRK&&TRK.cur()) m.kind=TRK.cur();
  editing===null? list.push(m):list[editing]=m;
  save()
};

$('#f').addEventListener('change',e => {
  if(!e.target||e.target.name!=='link') return;
  const t=$('#f [name=title]'),v=e.target.value.trim();
  if(!t||t.value.trim()||!/^https?:\/\//i.test(v)) return;
  try {
    const seg=new URL(v).pathname.split('/').filter(Boolean).filter(x => !/^(novel|novels|book|series|read|chapter|ch)$/i.test(x)&&!/^\d+$/.test(x)).pop()||'';
    t.value=decodeURIComponent(seg).replace(/\.[a-z]{2,4}$/i,'').replace(/[-_]+/g,' ').replace(/\b\w/g,c => c.toUpperCase()).trim()
  } catch(_) { }
});

$('#f').onchange=async e => {
  if(e.target.id!=='pic'||!e.target.files.length) return;
  const files=[...e.target.files],target=pic,save_=$('#f button.main')||$('#f button[value=save]');
  if(save_) save_.disabled=true;
  $('#picn').textContent='Preparing images…';

  for(const f of files) {
    try {
      target.push(await shrink(f))
    } catch(x) {
      warn('One image couldn’t be read.')
    }
  }

  if(save_) save_.disabled=false;
  $('#picn').textContent=target.length+' ready, tap Save';
  if(target[0]&&$('#prev').hidden) {
    $('#prev').src=target[0];
    $('#prev').hidden=false
  }
};

$('#f').onclick=e => {
  if(e.target.id==='del') {
    if(!e.target.dataset.sure) {
      e.target.dataset.sure=1;
      e.target.textContent='Tap again to delete';
      return
    }
    list.splice(editing,1);
    leave();
    $('#dlg').close();
    save()
  }
};

$('#list').onclick=e => {
  const c=e.target.closest('[data-open]');
  if(c) {
    e.preventDefault();
    if(selOn) {
      const k=+c.dataset.open,on=!sel.has(k);
      on? sel.add(k):sel.delete(k);
      if(onlySel) draw(false);
      else {
        c.classList.toggle('on',on);
        const ck=c.querySelector('.ck');
        if(ck) ck.textContent=on? '✓':'';
        selbar()
      }
    } else {
      location.hash='t-'+c.dataset.open;
      scrollTo(0,0)
    }
  }
};

const cur=() => +location.hash.slice(3),leave=() => {
  draft=null;
  history.replaceState(null,'',location.pathname+location.search)
};

addEventListener('hashchange',draw);

$('#page').onclick=e => {
  const b=e.target.closest('[data-p]');
  if(!b) return;
  const a=b.dataset.p,i=cur(),m=list[i];

  if(a==='back') {
    leave();
    draw()
  } else if(a==='cover') {
    imgs(m).length? lightbox(i):open_(i)
  } else if(a==='edit') open_(i);
  else {
    if(!ready) return;
    const was=+m.read||0,n=Math.max(0,+m.total>0&&+a>0? Math.min(was+ +a,Math.max(+m.total,was)):was+ +a);
    if(n!==was) {
      m.read=n;
      m.updated=m.readAt=Date.now();
      save()
    }
  }
};

$('#page').onchange=e => {
  const k=e.target.dataset.f;
  if(!k||!ready) return;
  const m=list[cur()],n=clean({ ...m,[k]: e.target.value });
  if(n[k]!==m[k]) {
    m[k]=n[k];
    m.updated=Date.now();
    if(k==='read') m.readAt=m.updated;
    if(k==='status') m.doneAt=n.status==='Completed'? (m.read!==''? m.read:m.total):'';
    save()
  } else draw()
};

$('#sel_b').onclick=() => {
  selOn=!selOn;
  sel.clear();
  onlySel=askDel=false;
  draw()
};

$('#all_b').onclick=() => {
  document.querySelectorAll('#list [data-open]').forEach(c => sel.add(+c.dataset.open));
  draw()
};

$('#selbar').onclick=e => {
  const a=e.target.closest('[data-sa]')?.dataset.sa;
  if(!a) return;
  if(a!=='status') stOpen=false;
  if(a==='status') {
    stOpen=!stOpen&&sel.size>0
  } else if(a.startsWith('set:')) {
    if(!ready||!sel.size) return;
    const t=a.slice(4),now=Date.now(),c=sel.size;
    sel.forEach(i => {
      const m=list[i];
      if(m&&m.status!==t) {
        m.status=t;
        m.updated=now;
        m.doneAt=t==='Completed'? (m.read!==''? m.read:m.total):''
      }
    });
    $('#note').textContent=`Moved ${c} title${c>1? 's':''} to ${t}.`;
    sel.clear();
    onlySel=false;
    save();
    return
  } else if(a==='genre') {
    if(!ready||!sel.size) return;
    const t=(prompt('Genres for '+sel.size+' title'+(sel.size>1? 's':'')+'. Comma separated; start one with - to remove it (for example: Action, Romance, -Comedy)')||'').trim();
    if(!t) return;
    const add=[],rm=[],now=Date.now();
    t.split(',').map(x => x.trim()).filter(Boolean).forEach(x => x[0]==='-'? rm.push(x.slice(1).trim().toLowerCase()):add.push(x));
    sel.forEach(i => {
      const m=list[i];
      if(!m) return;
      const g=GS(m).filter(x => !rm.includes(x.toLowerCase()));
      add.forEach(x => { if(!g.some(y => y.toLowerCase()===x.toLowerCase())) g.push(x) });
      m.genre=g.join(', ');
      m.updated=now
    });
    $('#note').textContent='Updated genres on '+sel.size+' title'+(sel.size>1? 's':'')+'.';
    sel.clear();
    onlySel=false;
    save();
    return
  } else if(a==='alg') {
    if(!ready||!sel.size) return;
    window.shelfAlg([...sel].map(i => list[i]).filter(Boolean));
    return
  } else if(a==='bm') {
    if(!ready||!sel.size) return;
    const on=![...sel].every(i => list[i]&&list[i].bm),c=sel.size;
    sel.forEach(i => {
      if(list[i]) list[i].bm=on? 1:''
    });
    $('#note').textContent=on? `Bookmarked ${c} title${c>1? 's':''}. Find them under Followed titles.`:`Removed ${c} bookmark${c>1? 's':''}.`;
    sel.clear();
    onlySel=false;
    save();
    return
  } else if(a==='show') onlySel=!onlySel; else if(a==='trash'&&sel.size) askDel=true; else if(a==='no') askDel=false; else if(a==='yes') {
    if(!ready) return;
    [...sel].sort((x,y) => y-x).forEach(i => list.splice(i,1));
    sel.clear();
    selOn=onlySel=askDel=false;
    save();
    return
  }
  draw()
};

async function syncRun() {
  if(!ready) return;
  const ids=list.filter(m => m.al),n=$('#note');
  if(!ids.length) {
    n.textContent='Import your Comix spreadsheet first, so each title is linked to AniList.';
    return
  }

  n.textContent='Checking AniList…';
  const M={ RELEASING: 'Ongoing',HIATUS: 'Hiatus',FINISHED: 'Completed',CANCELLED: 'Cancelled' },found={};

  try {
    for(let i=0;i<ids.length;i+=50) {
      const r=await fetch('https://graphql.anilist.co',{ method: 'POST',headers: { 'Content-Type': 'application/json',Accept: 'application/json' },body: JSON.stringify({ query: 'query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:MANGA){id status chapters genres description(asHtml:false) coverImage{large}}}}',variables: { ids: ids.slice(i,i+50).map(m => +m.al) } }) });
      if(!r.ok) throw new Error('AniList replied '+r.status);
      (await r.json()).data.Page.media.forEach(x => found[x.id]=x)
    }
  } catch(e) {
    SYNC.ae=true;
    n.textContent='Couldn’t reach AniList ('+((e&&e.message)||'request blocked')+'), so nothing was changed. If you’re in the preview inside Claude, open your own website address in Safari and try again there.';
    return
  }

  let ch=0;
  list.forEach(m => {
    const x=found[m.al];
    if(!x) return;
    const rel=M[x.status]||m.rel,lt=x.status==='FINISHED'&&x.chapters>0? x.chapters:m.latest;
    if(rel!==m.rel||lt!==m.latest) {
      m.rel=rel;
      m.latest=lt;
      ch++
    }
  });
  const plain=h => (new DOMParser().parseFromString(String(h||'').replace(/<br\s*\/?>/gi,'\n'),'text/html').body.textContent||'').replace(/\n{3,}/g,'\n\n').trim();
  let ds=0,cv=0,bad=0,gn=0;
  for(const m of list) {
    const x=found[m.al];
    if(!x) continue;
    if(!GS(m).length&&(x.genres||[]).length) {
      m.genre=x.genres.join(', ');
      gn++
    }
    const d=plain(x.description);
    if(!m.desc&&d) {
      m.desc=d;
      ds++
    }
    const u=x.coverImage&&x.coverImage.large;
    if(!m.cover&&u) {
      n.textContent=`Adding covers… ${cv+1}`;
      try {
        const r=await fetch(u);
        if(!r.ok) throw 0;
        const data=await shrink(await r.blob()),k='c'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
        if(!await putCover(k,data)) throw new Error('cover save failed');
        if(!m.cover) {
          m.cover=k;
          cv++
        }
      } catch(e) {
        bad++
      }
    }
  }

  const un=list.length-ids.length,tail=un? ` ${un} title${un>1? 's have':' has'} no AniList link.`:'';
  n.textContent=(ch? `Updated ${ch} of ${ids.length} linked titles from AniList.`:'Everything linked was already up to date.')+tail+` Added ${cv} covers, ${ds} descriptions and ${gn} genre lists.`+(bad? ` ${bad} covers couldn’t be downloaded.`:'');
  if(ch||ds||cv||gn) {
    save();
    draw();
    page()
  }
}
$('#sync_b').onclick=async () => {
  if(SYNC.al) return;
  SYNC.al=1;
  SYNC.ae=false;
  syncUI();
  try { await syncRun() } finally { SYNC.al=0; syncUI() }
};
syncUI();

$('#add').onclick=() => open_(null);
$('#fs').onchange=e => {
  tab=e.target.value;
  draw(false)
};
['q','min','nc','fg'].forEach(id => $('#'+id).oninput=() => draw(false));

$('#tabs').onclick=e => {
  if(e.target.closest('[data-n]')) {
    onlyNew=!onlyNew;
    draw(false);
    return
  }
  if(e.target.closest('[data-r]')) {
    rated=!rated;
    draw(false);
    return
  }
  const b=e.target.closest('[data-t]');
  if(b) {
    tab=b.dataset.t;
    draw(false)
  }
};

$('#sorts').onclick=e => {
  const b=e.target.closest('[data-s]');
  if(b) {
    so=b.dataset.s;
    draw(false)
  }
};

$('#views').onclick=e => {
  const b=e.target.closest('[data-v]');
  if(b) {
    view=b.dataset.v;
    try {
      localStorage.setItem(KEY+'.v',view)
    } catch(x) { }
    draw(false)
  }
};

$('#fb').onclick=() => {
  const h=$('#more').hidden=!$('#more').hidden;
  $('#fb').setAttribute('aria-expanded',!h)
};


