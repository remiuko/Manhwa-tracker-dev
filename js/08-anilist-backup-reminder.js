/* Manhwa shelf - AniList search-and-add and the backup reminder */
/** AniList search-and-add, and the backup reminder. */
(() => {
const dlg=$('#al_dlg'),res=$('#al_res'),M={ RELEASING: 'Ongoing',HIATUS: 'Hiatus',FINISHED: 'Completed',CANCELLED: 'Cancelled' };
const plain=h => (new DOMParser().parseFromString(String(h||'').replace(/<br\s*\/?>/gi,'\n'),'text/html').body.textContent||'').replace(/\n{3,}/g,'\n\n').trim();
let found=[],gm=null;
/** Open the AniList search to pick a match for one title; only its genres are handed back, nothing is added to the library. */
window.alGenres=(title,cb) => {
  gm=cb;
  dlg.querySelector('h3').textContent='Get genres from AniList';
  res.innerHTML='<p>Pick the matching title. Only its genres are used. Your cover and everything else stay as they are.</p>';
  $('#al_q').value=title||'';
  dlg.showModal();
  if(String(title||'').trim()) $('#al_f').requestSubmit(); else if(!matchMedia('(pointer:coarse)').matches) $('#al_q').focus()
};
$('#f').addEventListener('click',e => {
  if(!e.target.closest('#f_ag')) return;
  const f=$('#f');
  window.alGenres(f.elements.title.value,x => {
    const gi=f.elements.genre,n=$('#f_agn'),cur=String(gi.value).split(',').map(t => t.trim()).filter(Boolean),all=x.genres||[],add=all.filter(g => !cur.some(c => c.toLowerCase()===g.toLowerCase()));
    gi.value=[...cur,...add].join(', ');
    if(f.elements.al&&!(+f.elements.al.value>0)&&!list.some((t,i) => +t.al===x.id&&i!==editing)) f.elements.al.value=x.id;
    n.textContent=!all.length? 'AniList has no genres listed for that title.':add.length? 'Added '+add.join(', ')+'. Press Save title to keep it.':'This title already has all of AniList’s genres.'
  })
});
$('#al_b').onclick=() => { gm=null; dlg.querySelector('h3').textContent='Find on AniList'; res.innerHTML='<p>Pick a result to add it with its cover, genres and chapter count.</p>'; dlg.showModal(); if(!matchMedia('(pointer:coarse)').matches) $('#al_q').focus() };
dlg.addEventListener('click',e => { if(e.target===dlg||e.target.closest('[data-alx]')) dlg.close() });
$('#al_f').onsubmit=async e => {
  e.preventDefault();
  const q=$('#al_q').value.trim();
  if(!q) return;
  res.innerHTML='<p>Searching…</p>';
  try {
    const r=await fetch('https://graphql.anilist.co',{ method: 'POST',headers: { 'Content-Type': 'application/json',Accept: 'application/json' },body: JSON.stringify({ query: 'query($s:String){Page(perPage:8){media(search:$s,type:MANGA,sort:SEARCH_MATCH){id status chapters genres description(asHtml:false) title{romaji english} coverImage{large medium}}}}',variables: { s: q } }) });
    if(!r.ok) throw new Error('AniList replied '+r.status);
    found=(await r.json()).data.Page.media
  } catch(x) {
    res.innerHTML='<p>Couldn’t reach AniList ('+esc((x&&x.message)||'request blocked')+'). If you’re in the preview inside Claude, open your own website address in Safari and try again there.</p>';
    return
  }
  res.innerHTML=found.length? found.map((x,i) => { const t=x.title.english||x.title.romaji,have=list.some(m => +m.al===x.id);
    return `<button class="alr" data-i="${i}">${x.coverImage.medium? `<img src="${esc(x.coverImage.medium)}" alt="" loading="lazy">`:'<i></i>'}<span><b>${esc(t)}</b><small>${esc([M[x.status]||'',x.chapters? x.chapters+' ch':'',(x.genres||[]).slice(0,3).join(', ')].filter(Boolean).join(' · '))}</small>${have&&!gm? '<br><em>Already in your library</em>':''}</span></button>` }).join(''):'<p>No matches. Try another spelling.</p>'
};
res.onclick=async e => {
  const b=e.target.closest('[data-i]');
  if(!b||!ready) return;
  const x=found[+b.dataset.i],t=x.title.english||x.title.romaji;
  if(gm) { const f=gm; gm=null; dlg.close(); f(x); return }
  if(list.some(m => +m.al===x.id)) { $('#note').textContent=t+' is already in your library.'; dlg.close(); return }
  b.disabled=true;
  const now=Date.now(),fin=x.status==='FINISHED'&&x.chapters>0,m=clean({ title: t,al: x.id,genre: (x.genres||[]).join(', '),status: 'Backlog',rel: M[x.status]||'',latest: fin? x.chapters:'',total: fin? x.chapters:'',read: 0,desc: plain(x.description),added: now,updated: now });
  let cv=false;
  try {
    const bl=await (await fetch(x.coverImage.large)).blob(),d=await new Promise((ok,no) => { const f=new FileReader(); f.onload=() => ok(f.result); f.onerror=no; f.readAsDataURL(bl) }),k='c'+now.toString(36)+Math.random().toString(36).slice(2,6);
    if(await putCover(k,d)) { m.cover=k; cv=true }
  } catch(_) { }
  list.push(m);
  save();
  $('#note').textContent='Added '+t+(cv? '.':' without a cover (it couldn’t be downloaded).');
  dlg.close()
};

/* ---- backup reminder: after 7 days or 25 changes since the last JSON export ---- */
const K='shelf.bk.',g=(k,d) => { try { return localStorage.getItem(K+k)??d } catch(_) { return d } },p=(k,v) => { try { localStorage.setItem(K+k,v) } catch(_) { } };
if(!g('last','')) p('last',Date.now());
const bk=$('#bk');
const show=() => {
  const days=(Date.now()-(+g('last',Date.now())))/864e5,ch=+g('chg',0),snooze=+g('snz',0);
  bk.hidden=!(list.length&&Date.now()>snooze&&(days>=7||ch>=25));
  if(bk.hidden) return;
  bk.innerHTML=`<span>${ch? ch+' change'+(ch>1? 's':'')+' since':'Last backup:'} ${days<1? 'today':Math.floor(days)+' day'+(Math.floor(days)===1? '':'s')+' ago'}. Titles and covers live only on this device, so keep a copy somewhere safe.</span><button class="main" data-bk="now">Back up now</button><button data-bk="later">Later</button>`
};
const sv=save;
save=function() { sv.apply(this,arguments); p('chg',+g('chg',0)+1); show() };
bk.onclick=e => {
  const a=e.target.closest('[data-bk]')?.dataset.bk;
  if(a==='now') $('#xj').click();
  if(a==='later') { p('snz',Date.now()+864e5); bk.hidden=true }
};
$('#xj').addEventListener('click',() => { p('last',Date.now()); p('chg',0); p('snz',0); bk.hidden=true });
setTimeout(show,1500);
/* ---- smart collections: saved filter combinations shown as chips ---- */
const sk='shelf.dev.ui.smart',sl=() => { try { return JSON.parse(localStorage.getItem(sk)||'[]') } catch(_) { return [] } },ss=a => { try { localStorage.setItem(sk,JSON.stringify(a)) } catch(_) { } };
const cur=() => ({ tab,rated,onlyNew,so,min: $('#min').value,g: $('#fg').value,nc: $('#nc').checked,q: $('#q').value.trim() });
const same=(a,b) => ['tab','rated','onlyNew','so','min','g','nc','q'].every(k => (a[k]||false)===(b[k]||false));
const svb=$('#sv');
function renderSv() {
  const c=cur(),a=sl();
  svb.innerHTML=a.map((v,i) => `<span style="display:inline-flex"><button class="c" data-ap="${i}" aria-pressed="${same(v,c)}">${esc(v.n)}</button><button class="x" data-srm="${i}" aria-label="Delete ${esc(v.n)}">×</button></span>`).join('')
}
$('#sv_b').onclick=() => {
  const n=(prompt('Name this view (for example “Backlog, 8+”)')||'').trim();
  if(!n) return;
  ss([...sl().filter(x => x.n!==n),{ n,...cur() }]);
  renderSv();
  $('#note').textContent='Saved view “'+n+'”.'
};
svb.onclick=e => {
  const b=e.target.closest('button');
  if(!b) return;
  const a=sl();
  if(b.dataset.sv) {
    const n=(prompt('Name this view (for example “Backlog, 8+”)')||'').trim();
    if(n) { ss([...a.filter(x => x.n!==n),{ n,...cur() }]); renderSv() }
  } else if(b.dataset.srm) { a.splice(+b.dataset.srm,1); ss(a); renderSv() }
  else if(b.dataset.ap) {
    const v=a[+b.dataset.ap];
    tab=v.tab||'';rated=!!v.rated;onlyNew=!!v.onlyNew;so=v.so||so;
    $('#min').value=v.min||'';$('#fg').value=v.g||'';$('#nc').checked=!!v.nc;$('#q').value=v.q||'';
    draw()
  }
};
const dr=draw;
draw=function() { dr.apply(this,arguments); renderSv() };
renderSv();
/* ---- reading log: counts chapters added to "read" per day, for pace, streaks and the yearly summary ---- */
const lk='shelf.log',ll=() => { try { return JSON.parse(localStorage.getItem(lk)||'{}') } catch(_) { return {} } },day=t => { const d=new Date(t); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0') };
const tot=() => list.reduce((t,m) => t+(+m.read||0),0);
let pT=null,pN=0,snap='',undoSnap='',undoCb=null;
const iv=setInterval(() => { if(ready) { pT=tot(); pN=list.length; snap=JSON.stringify(list); if(!localStorage.getItem(lk+'.since')) { try { localStorage.setItem(lk+'.since',Date.now()) } catch(_) { } } clearInterval(iv) } },300);
const ud=document.createElement('div');ud.id='ud';ud.hidden=true;bk.after(ud);let udT=0;
window.shelfUndo=showUndo;
function showUndo(n,msg,s,cb) {
  undoSnap=s||snap;
  undoCb=cb||null;
  ud.innerHTML=`<span>${msg? esc(msg):`Removed ${n} title${n>1? 's':''}.`}</span><button class="main" data-ud="1">Undo</button><button data-ud="0">Dismiss</button>`;
  ud.hidden=false;
  clearTimeout(udT);
  udT=setTimeout(() => ud.hidden=true,30000)
}
ud.onclick=e => {
  const a=e.target.closest('[data-ud]')?.dataset.ud;
  if(!a) return;
  if(a==='1'&&undoSnap&&ready) { try { list.splice(0,list.length,...JSON.parse(undoSnap)); undoSnap=''; if(undoCb) { try { undoCb() } catch(_) { } } undoCb=null; save(); $('#note').textContent='Restored.' } catch(_) { } }
  ud.hidden=true
};
/* ---- merge duplicates ---- */
const dpd=$('#dp_dlg'),dpr=$('#dp_res'),nk=m => (+m.al>0? 'al'+m.al:'t'+String(m.title).toLowerCase().replace(/[^a-z0-9\u00c0-\uffff]+/g,''));
const groups=() => { const G={}; list.forEach((m,i) => (G[nk(m)]=G[nk(m)]||[]).push(i)); return Object.values(G).filter(a => a.length>1) };
function dupUI() {
  const G=groups();
  dpr.innerHTML=G.length? '<p>These look like the same title. Merging keeps the furthest progress, all reviews, the cover and every genre. You can undo it right after.</p>'+G.map((a,k) => `<div class="alr" style="cursor:default"><span><b>${esc(list[a[0]].title)}</b><small>${a.length} copies · ${a.map(i => 'Ch. '+(list[i].read||0)).join(', ')}</small></span><button class="main" data-mg="${k}" style="margin-left:auto">Merge</button></div>`).join(''):'<p>No duplicates found. Titles are compared by name and AniList link.</p>';
  dpr.onclick=e => {
    const b=e.target.closest('[data-mg]');
    if(!b||!ready) return;
    const a=groups()[+b.dataset.mg];
    if(!a) return;
    const sc=m => (m.cover? 4:0)+(m.reviews||[]).length+(+m.read||0)/1e3,pi=[...a].sort((x,y) => sc(list[y])-sc(list[x]))[0],P=list[pi],o=a.filter(i => i!==pi).map(i => list[i]);
    const mx=k => Math.max(...[P,...o].map(m => +m[k]||0))||'',ids=new Set(),rv=[...P.reviews||[],...o.flatMap(m => m.reviews||[])].filter(r => { const k=r.id+'|'+r.t; return ids.has(k)? false:ids.add(k) });
    const gl=[...new Set([P,...o].flatMap(GS))].join(', '),gal=[...new Set([P,...o].flatMap(m => String(m.gallery||'').split(',')).filter(Boolean))].join(',');
    const M=clean({ ...P,read: mx('read'),total: mx('total'),latest: mx('latest'),genre: gl,gallery: gal,cover: P.cover||o.map(m => m.cover).find(Boolean)||'',desc: P.desc||o.map(m => m.desc).find(Boolean)||'',al: P.al||o.map(m => m.al).find(Boolean)||'',bm: [P,...o].some(m => m.bm)? 1:'',added: (a => Number.isFinite(a)? a:Date.now())(Math.min(...[P,...o].map(m => +m.added||Infinity))),updated: Date.now(),reviews: rv });
    list[pi]=M;
    [...a].filter(i => i!==pi).sort((x,y) => y-x).forEach(i => list.splice(i,1));
    sel.clear();
    save();
    dupUI()
  }
}
window.shelfDup=() => { dupUI(); dpd.showModal() };
dpd.addEventListener('click',e => { if(e.target===dpd||e.target.closest('[data-dpx]')) dpd.close() });
/* ---- update from AniList: link unlinked titles, then fill blanks. One undo restores everything. ---- */
(() => {
const au=$('#au_dlg'),body=$('#au_body'),foot=$('#au_foot');
const AM={ RELEASING: 'Ongoing',HIATUS: 'Hiatus',FINISHED: 'Completed',CANCELLED: 'Cancelled' },CO={ KR: 'Korea',JP: 'Japan',CN: 'China',TW: 'Taiwan' };
const AF='id status chapters genres description(asHtml:false) format countryOfOrigin startDate{year} title{romaji english native} synonyms coverImage{large medium}';
const nrm=s => String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,'');
const unb=s => String(s||'').replace(/\s*[(\[][^)\]]*[)\]]\s*/g,' ').trim();
const nm=x => x.title.english||x.title.romaji||x.title.native||'Untitled';
const names=x => [x.title.romaji,x.title.english,x.title.native,...(x.synonyms||[])].map(nrm).filter(Boolean);
const meta=x => [CO[x.countryOfOrigin]||x.countryOfOrigin||'',x.format&&x.format!=='MANGA'? x.format.replace('_',' ').toLowerCase():'',x.startDate&&x.startDate.year||'',x.chapters? x.chapters+' ch':'',AM[x.status]||''].filter(Boolean).join(' · ');
const gk=a => [...a].map(t => String(t).trim().toLowerCase()).sort().join('|');
const blank=v => v===''||v==null;
const sleep=ms => new Promise(r => setTimeout(r,ms));
const plu=(n,w) => n+' '+w+(n===1? '':'s');
let S=null,stop=false,SCOPE=null,GONLY=false;

const prog=(t,v) => { const a=$('#au_pt'),b=$('#au_pb'); if(a) a.textContent=t; if(b&&v!=null) b.value=v };
async function gql(query,variables) {
  for(let t=0;;t++) {
    if(stop) throw new Error('cancelled');
    const r=await fetch('https://graphql.anilist.co',{ method: 'POST',headers: { 'Content-Type': 'application/json',Accept: 'application/json' },body: JSON.stringify({ query,variables }) });
    if(r.status===429&&t<4) {
      const w=Math.min(70,Math.max(5,+r.headers.get('Retry-After')||30));
      for(let n=w;n>0;n--) { if(stop) throw new Error('cancelled'); prog('AniList asked us to slow down. Continuing in '+n+'s…'); await sleep(1000) }
      continue
    }
    if(!r.ok) throw new Error('AniList replied '+r.status);
    const j=await r.json();
    if(!j.data) throw new Error((j.errors&&j.errors[0]&&j.errors[0].message)||'AniList returned no data');
    return j.data
  }
}

/** What AniList could add to one title. Only ever fills blanks, except genres when the refresh option is on. */
function diff(m,x,rf) {
  const d={},g=x.genres||[],have=GS(m);
  if(g.length) {
    if(!have.length) d.genre=g.join(', ');
    else if(rf&&gk(g)!==gk(have)) { d.genre=g.join(', '); d.gr=1 }
  }
  const ds=plain(x.description);
  if(!String(m.desc||'').trim()&&ds) d.desc=ds;
  if(!m.rel&&AM[x.status]) d.rel=AM[x.status];
  const ch=+x.chapters>0? +x.chapters:0;
  if(ch) {
    if(blank(m.latest)) d.latest=ch;
    if(blank(m.total)&&x.status==='FINISHED') d.total=ch
  }
  if(!m.cover&&x.coverImage&&x.coverImage.large) d.cover=x.coverImage.large;
  if(GONLY) return d.genre? { genre: d.genre,gr: d.gr }:{};
  return d
}
const needs=m => !GS(m).length||!m.cover||!String(m.desc||'').trim()||!m.rel||blank(m.latest)||(blank(m.total)&&m.rel!=='Ongoing');

function busy(t) {
  body.innerHTML=`<p id="au_pt">${esc(t)}</p><progress id="au_pb" max="100" value="0"></progress>`;
  foot.innerHTML='<button data-au="stop">Cancel</button>'
}
function intro(msg) {
  stop=false;
  if(GONLY) {
    const n=SCOPE.size;
    body.innerHTML=`<p>Finds ${n===1? 'the selected title':'the '+n+' selected titles'} on AniList and adds their genres. Covers, scores, progress and everything else are left exactly as they are, so your own covers are safe.</p><p>Titles that already have genres are skipped. You review every match before anything changes, and you can undo it afterwards.</p><label class="aur"><input type="checkbox" id="au_rf"><span><b>Also refresh genres on titles that already have them</b><small>Replaces the genre list with AniList’s. Off by default.</small></span></label>${msg? `<p class="aur2">${esc(msg)}</p>`:''}`;
    foot.innerHTML='<button data-au="close">Close</button><button class="main" data-au="scan">Search AniList</button>';
    return
  }
  const un=list.filter(m => !(+m.al>0)).length,ln=list.length-un;
  body.innerHTML=`<p>Links titles that aren’t on AniList yet, then fills in whatever is blank: genres, cover, description, release status and chapter count.</p><p>You review everything before anything changes. Scores, reviews, progress, your reading status and anything you’ve typed are never overwritten, and you can undo the whole update afterwards.</p><label class="aur"><input type="checkbox" id="au_rf"><span><b>Also refresh genres on titles that already have them</b><small>Replaces the genre list with AniList’s. Off by default.</small></span></label><small>${un} not linked · ${ln} linked</small>${msg? `<p class="aur2">${esc(msg)}</p>`:''}`;
  foot.innerHTML='<button data-au="close">Close</button><button class="main" data-au="scan">Scan library</button>'
}

async function scan() {
  const rf=!!($('#au_rf')&&$('#au_rf').checked);
  stop=false;
  S={ rf,u: [],lk: [],taken: new Map(list.filter(m => +m.al>0).map(m => [+m.al,m])) };
  busy('Searching AniList…');
  try {
    const inS=m => !SCOPE||SCOPE.has(m),un=list.filter(m => inS(m)&&!(+m.al>0)&&String(m.title||'').trim()&&(!GONLY||rf||!GS(m).length)),ln=list.filter(m => inS(m)&&+m.al>0&&(GONLY? (rf||!GS(m).length):(rf||needs(m))));
    const steps=Math.ceil(un.length/5)+Math.ceil(ln.length/50)||1;
    let done=0;
    for(let i=0;i<un.length;i+=5) {
      const ch=un.slice(i,i+5);
      prog(`Searching titles ${Math.min(i+5,un.length)} of ${un.length}…`,done/steps*100);
      const q='query('+ch.map((_,j) => `$s${j}:String`).join(',')+'){'+ch.map((_,j) => `q${j}:Page(perPage:5){media(search:$s${j},type:MANGA,sort:SEARCH_MATCH){${AF}}}`).join(' ')+'}',v={};
      ch.forEach((m,j) => v['s'+j]=unb(m.title)||String(m.title));
      const data=await gql(q,v);
      ch.forEach((m,j) => {
        let cs=(data['q'+j]&&data['q'+j].media)||[];
        const vr=[nrm(m.title),nrm(unb(m.title))].filter(Boolean),ex=cs.filter(x => names(x).some(n => vr.includes(n)));
        cs=[...ex,...cs.filter(x => !ex.includes(x))];
        S.u.push({ m,cs,ex: ex.length,pick: -1,on: true,auto: false })
      });
      done++;
      await sleep(1100)
    }
    // Only a single, exact, non-novel match that nothing else claims is linked without asking.
    S.u.forEach(it => { const x=it.cs[0]; it.auto=!!x&&it.ex===1&&x.format!=='NOVEL'&&!S.taken.has(x.id) });
    const cnt={};
    S.u.filter(it => it.auto).forEach(it => cnt[it.cs[0].id]=(cnt[it.cs[0].id]||0)+1);
    S.u.forEach(it => { if(it.auto&&cnt[it.cs[0].id]>1) it.auto=false; if(it.auto) it.pick=0 });
    const by={};
    for(let i=0;i<ln.length;i+=50) {
      prog(`Checking linked titles ${Math.min(i+50,ln.length)} of ${ln.length}…`,done/steps*100);
      const data=await gql(`query($ids:[Int]){Page(perPage:50){media(id_in:$ids,type:MANGA){${AF}}}}`,{ ids: ln.slice(i,i+50).map(m => +m.al) });
      data.Page.media.forEach(x => by[x.id]=x);
      done++;
      await sleep(1100)
    }
    S.lk=ln.map(m => ({ m,x: by[+m.al] })).filter(r => r.x)
  } catch(e) {
    if(!au.open) return;
    intro(e&&e.message==='cancelled'? 'Cancelled. Nothing was changed.':'Couldn’t reach AniList ('+((e&&e.message)||'request blocked')+'), so nothing was changed. If you’re in the preview inside Claude, open your own website address in Safari and try again there.');
    return
  }
  review()
}

const why=it => {
  const x=it.cs[0];
  if(it.ex>1) return 'Several AniList entries share this name.';
  if(it.ex===1) return S.taken.has(x.id)? 'The exact match is already linked to “'+S.taken.get(x.id).title+'”.':x.format==='NOVEL'? 'The exact match is a novel.':'Another title in your library matches the same entry.';
  return 'No exact name match, so these are the closest results.'
};
const thumb=x => x.coverImage&&x.coverImage.medium? `<img src="${esc(x.coverImage.medium)}" alt="" loading="lazy">`:'<i></i>';
const cand=(x,k,i) => { const t=S.taken.get(x.id); return `<label class="alr"><input type="radio" name="p${k}" value="${i}">${thumb(x)}<span><b>${esc(nm(x))}</b><small>${esc(meta(x))}</small>${t? `<br><em>Already linked to ${esc(t.title)}</em>`:''}</span></label>` };

function review() {
  const all=S.u.map((it,k) => [it,k]),conf=all.filter(([it]) => !it.auto&&it.cs.length),auto=all.filter(([it]) => it.auto),none=S.u.filter(it => !it.cs.length);
  let h='<div id="au_sum" class="aum"></div>';
  if(conf.length) h+=`<h4>Confirm these matches (${conf.length})</h4><p>Nothing is linked unless you pick it.</p>`+conf.map(([it,k]) => `<div class="aug"><div class="aun">${esc(it.m.title)}<small>${esc(why(it))}</small></div>${it.cs.slice(0,5).map((x,i) => cand(x,k,i)).join('')}<label class="alr aus"><input type="radio" name="p${k}" value="-1" checked><span><b>Don’t link</b></span></label></div>`).join('');
  if(auto.length) h+=`<details><summary>Linked automatically by exact name (${auto.length})</summary><div>${auto.map(([it,k]) => `<label class="alr"><input type="checkbox" data-a="${k}" checked>${thumb(it.cs[0])}<span><b>${esc(it.m.title)}</b><small>→ ${esc(nm(it.cs[0]))}${meta(it.cs[0])? ' · '+esc(meta(it.cs[0])):''}</small></span></label>`).join('')}</div></details>`;
  if(none.length) h+=`<details><summary>No match found (${none.length})</summary><div>${none.map(it => `<small>${esc(it.m.title)}</small>`).join('')}</div></details>`;
  body.innerHTML=h;
  foot.innerHTML='<button data-au="intro">Back</button><button class="main" id="au_ap" data-au="apply">Apply</button>';
  sum()
}

function plan() {
  const R=[];
  S.u.forEach(it => { if(it.pick>=0&&it.on!==false) R.push({ m: it.m,x: it.cs[it.pick],link: true }) });
  S.lk.forEach(r => R.push({ m: r.m,x: r.x,link: false }));
  return R
}
function sum() {
  const c={ link: 0,genre: 0,gr: 0,desc: 0,rel: 0,ch: 0,cover: 0 },ti=new Set();
  plan().forEach(r => {
    const d=diff(r.m,r.x,S.rf);
    let n=r.link? 1:0;
    if(r.link) c.link++;
    if(d.genre) { d.gr? c.gr++:c.genre++; n=1 }
    if(d.desc) { c.desc++; n=1 }
    if(d.rel) { c.rel++; n=1 }
    if(d.latest!==undefined||d.total!==undefined) { c.ch++; n=1 }
    if(d.cover) { c.cover++; n=1 }
    if(n) ti.add(r.m)
  });
  const parts=[c.link&&`link ${plu(c.link,'title')}`,c.genre&&`add genres to ${c.genre}`,c.gr&&`refresh genres on ${c.gr}`,c.cover&&`add ${plu(c.cover,'cover')}`,c.desc&&`add ${plu(c.desc,'description')}`,c.rel&&`set release status on ${c.rel}`,c.ch&&`add chapter counts to ${c.ch}`].filter(Boolean);
  $('#au_sum').innerHTML=ti.size? `<b>${plu(ti.size,'title')} will change</b><small>${esc(parts.join(' · '))}</small>`:'<b>Nothing to change yet</b><small>Everything that can be filled is already filled.</small>';
  const b=$('#au_ap');
  if(b) { b.disabled=!ti.size; b.textContent=ti.size? 'Apply to '+plu(ti.size,'title'):'Apply' }
  return ti.size
}

async function apply() {
  stop=false;
  const R=plan(),need=R.filter(r => diff(r.m,r.x,S.rf).cover),got=new Map();
  busy('Downloading covers…');
  let bad=0,ix=0,fin=0;
  await Promise.all([0,1,2].map(async () => {
    while(!stop&&ix<need.length) {
      const r=need[ix++];
      try {
        const res=await fetch(r.x.coverImage.large);
        if(!res.ok) throw 0;
        got.set(r.m,await shrink(await res.blob()))
      } catch(_) { bad++ }
      fin++;
      prog(`Downloading covers… ${fin} of ${need.length}`,fin/need.length*100)
    }
  }));
  if(!au.open) return;
  if(stop) { intro('Cancelled. Nothing was changed.'); return }
  // Everything below changes the library, so snapshot it first. Undo restores this exact snapshot.
  const before=JSON.stringify(list),c={ link: 0,genre: 0,gr: 0,cover: 0,desc: 0,rel: 0,ch: 0 },ti=new Set(),keys=[],coverEntries=[],coverTargets=[];
  for(const r of R) {
    const m=r.m,d=diff(m,r.x,S.rf);
    if(r.link&&!(+m.al>0)) { m.al=r.x.id; c.link++; ti.add(m) }
    if(d.genre) { m.genre=d.genre; d.gr? c.gr++:c.genre++; ti.add(m) }
    if(d.desc) { m.desc=d.desc; c.desc++; ti.add(m) }
    if(d.rel) { m.rel=d.rel; c.rel++; ti.add(m) }
    if(d.latest!==undefined||d.total!==undefined) {
      if(d.latest!==undefined) m.latest=d.latest;
      if(d.total!==undefined) m.total=d.total;
      c.ch++; ti.add(m)
    }
    if(d.cover&&got.has(m)) {
      const k='c'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
      coverEntries.push([k,got.get(m)]);
      if(!m.cover) coverTargets.push({ m,k })
    }
  }
  if(coverEntries.length) {
    if(await putCovers(coverEntries)) {
      coverTargets.forEach(({ m,k }) => { m.cover=k; keys.push(k); c.cover++; ti.add(m) })
    } else bad+=coverEntries.length
  }
  if(!ti.size) { intro(bad? bad+' cover'+(bad===1?'':'s')+' couldn’t be saved. Nothing else was changed.':'Nothing needed changing.'); return }
  const parts=[c.link&&`${c.link} linked`,c.genre&&`${plu(c.genre,'genre list')} filled`,c.gr&&`${plu(c.gr,'genre list')} refreshed`,c.cover&&plu(c.cover,'cover'),c.desc&&plu(c.desc,'description'),c.rel&&`${c.rel} status${c.rel===1? '':'es'}`,c.ch&&plu(c.ch,'chapter count')].filter(Boolean);
  const msg=`Updated ${plu(ti.size,'title')} from AniList: ${parts.join(', ')}.`+(bad? ` ${plu(bad,'cover')} couldn’t be downloaded.`:'');
  save();
  au.close();
  if(/^#me\//.test(location.hash)) location.hash='';
  // Undo also drops the covers this run added, so they don't linger unused.
  showUndo(0,msg,before,() => {
    keys.forEach(k => {
      Object.keys(covers).filter(x => x===k||x.startsWith(k+'_th')).forEach(x => delete covers[x]);
      if(covRef) { try { const q=covRef.doc(k).delete(); if(q&&q.catch) q.catch(() => { }) } catch(_) { } }
    });
    if(!covRef) { try { localStorage.setItem(KEY+'.c',JSON.stringify(covers)) } catch(_) { } }
  });
  setTimeout(() => { try { ud.scrollIntoView({ behavior: 'smooth',block: 'nearest' }) } catch(_) { } },100)
}

body.addEventListener('change',e => {
  const t=e.target;
  if(!S) return;
  if(t.type==='radio'&&/^p\d+$/.test(t.name)) S.u[+t.name.slice(1)].pick=+t.value;
  else if(t.dataset.a!==undefined) S.u[+t.dataset.a].on=t.checked;
  else return;
  sum()
});
au.addEventListener('click',e => {
  if(e.target===au||e.target.closest('[data-aux]')) { au.close(); return }
  const a=e.target.closest('[data-au]')?.dataset.au;
  if(!a) return;
  if(a==='close') au.close();
  else if(a==='intro') intro();
  else if(a==='scan') scan();
  else if(a==='apply') { if(sum()) apply() }
  else if(a==='stop') { stop=true; intro('Cancelled. Nothing was changed.') }
});
au.addEventListener('close',() => { stop=true });
window.shelfAlg=ms => {
  if(!ready) { $('#note').textContent='Still loading, so try again in a moment.'; return }
  SCOPE=new Set(ms);
  GONLY=true;
  intro();
  au.showModal()
};
window.shelfAlu=() => {
  if(!ready) { $('#note').textContent='Still loading, so try again in a moment.'; return }
  SCOPE=null;
  GONLY=false;
  intro();
  au.showModal()
};
})();

const sv2=save;
save=function() {
  if(ready&&pT!==null) {
    const t=tot(),d=t-pT;
    // Imports, deletes and bulk edits change the title count, so they are not logged as reading.
    if(d>0&&list.length===pN&&d<=200) { const L=ll(),k=day(Date.now()); L[k]=(L[k]||0)+d; try { localStorage.setItem(lk,JSON.stringify(L)) } catch(_) { } }
    if(list.length<pN) showUndo(pN-list.length);
    pT=t; pN=list.length; snap=JSON.stringify(list)
  }
  return sv2.apply(this,arguments)
};
/** Counts titles added in a year and finds the highest-rated eligible title in one pass. */
function annualTitleMetrics(items,year) {
  let added=0,top=null;
  for(const m of items) {
    const timestamp=+m.added;
    if(!timestamp||new Date(timestamp).getFullYear()!==year) continue;
    added++;
    const score=avg(m);
    if(score!==null&&(!top||score>top.score)) top={ m,score };
  }
  return { added,top };
}

const ins0=insights;
insights=function() {
  ins0.apply(this,arguments);
  const el=$('#ins');
  if(!insOn||!list.length||!el) return;
  const L=ll(),now=new Date(),sum=(a,b) => { let n=0; for(let i=a;i<b;i++) n+=L[day(Date.now()-i*864e5)]||0; return n },
    wk=Array.from({ length: 8 },(_,i) => sum((7-i)*7,(8-i)*7)),wm=Math.max(1,...wk);
  let st=0,i=L[day(Date.now())]? 0:1;
  while(L[day(Date.now()-i*864e5)]) { st++; i++ }
  let best=0,run=0;
  Object.keys(L).sort().forEach((k,j,a) => { if(!L[k]) return; const pv=a[j-1]; run=pv&&L[pv]&&Math.round((new Date(k)-new Date(pv))/864e5)===1? run+1:1; best=Math.max(best,run) });
  const yr=now.getFullYear(),yl=Object.entries(L).filter(([k]) => k.startsWith(yr+'-')).reduce((t,[,v]) => t+v,0),annual=annualTitleMetrics(list,yr),added=annual.added,top=annual.top,since=+localStorage.getItem(lk+'.since')||0;
  const c=document.createElement('div');
  c.setAttribute('data-g','a'); c.innerHTML=`<h3>Reading pace</h3><div class="hist">${wk.map((n,j) => `<div><i style="height:${n/wm*70}px"></i>${j===7? 'now':(7-j)+'w'}</div>`).join('')}</div><p class="cap">${sum(0,7)} chapters in the last 7 days · ${sum(0,30)} in 30 days</p><p class="cap">Streak ${st} day${st===1? '':'s'} · best ${best}${since? ' · tracking since '+new Date(since).toLocaleDateString():''}</p>`;
  const y=document.createElement('div');
  y.setAttribute('data-g','i'); y.innerHTML=`<h3>${yr} so far</h3><p class="cap">${yl} chapter${yl===1? '':'s'} logged · ${added} title${added===1? '':'s'} added</p>${top? `<p class="cap">Top-rated new title: ${esc(top.m.title)} (${top.score.toFixed(2)})</p>`:''}<p class="cap">Chapter history starts the day this was added, so older reading isn’t counted.</p>`;
  el.append(c,y)
};
/* ---- new-chapter check: runs the AniList refresh on open, at most every 12 hours ---- */
setTimeout(async () => {
  if(!ready||!list.some(m => m.al)||navigator.onLine===false||Date.now()-(+g('chk',0))<432e5) return;
  $('#sync_b').click();
  const t0=Date.now();
  while(SYNC.al&&Date.now()-t0<12e4) await new Promise(r => setTimeout(r,500));
  if(!SYNC.ae) p('chk',Date.now())
},3000)
})();
