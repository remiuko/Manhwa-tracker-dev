/* Manhwa shelf - Add/edit form: AniList search, release-status checks, cover controls */
/** Add/edit form: AniList search in the title bar, release-status checks, cover controls. */
(() => {
const F=$('#f'),RM={ RELEASING: 'Ongoing',HIATUS: 'Hiatus',FINISHED: 'Completed',CANCELLED: 'Cancelled' },API='https://graphql.anilist.co';
let FX=null,found=[],tm=0,ac=null,seq=0,fetchingId=0;
const gql=(query,variables,signal) => fetch(API,{ method: 'POST',signal,headers: { 'Content-Type': 'application/json',Accept: 'application/json' },body: JSON.stringify({ query,variables }) }).then(r => { if(!r.ok) throw new Error('AniList replied '+r.status); return r.json() }).then(j => { if(!j.data) throw new Error('AniList returned no data'); return j.data });
const el=id => document.getElementById(id);
const hide=() => { const b=el('ts_res'); if(b) b.hidden=true };

function zsync() {
  const z=F.elements.zoom,v=el('zv');
  if(!z) return;
  if(v) v.textContent=(+z.value).toFixed(2).replace(/0$/,'').replace(/\.0$/,'')+'×';
  z.style.setProperty('--p',((z.value-1)/2*100)+'%')
}
function fitSync() {
  const v=F.elements.fit&&F.elements.fit.value;
  F.querySelectorAll('[data-fit]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.fit===v)))
}

/** Release-status logic: completed + reading fills the total; ongoing + reading says if you're caught up. */
function relCheck() {
  const f=F.elements,n=el('f_rn');
  if(!n||!f.rel) return;
  const st=f.status.value,rel=f.rel.value,rd=+f.read.value||0,ch=(FX&&FX.chapters)||+f.latest.value||0;
  let msg='';
  if(rel==='Completed') {
    if(st==='Reading'&&ch&&(!(+f.total.value>0)||f.total.dataset.auto==='1')) { f.total.value=ch; f.total.dataset.auto='1' }
    const tot=+f.total.value||ch;
    if(tot) msg='Completed series, '+tot+' chapters.'+(rd&&st==='Reading'? (rd>=tot? ' You’ve read it all.':' '+(tot-rd)+' to go.'):'')
  } else if(rel==='Ongoing'&&st==='Reading') {
    if(ch) msg=rd>=ch? 'Up to date. The latest chapter is '+ch+'.':(rd? (ch-rd)+(ch-rd===1? ' chapter':' chapters')+' behind. The latest is '+ch+'.':'The latest chapter is '+ch+'.');
    else if(FX) msg='AniList doesn’t list a latest chapter for this one yet.'
  }
  n.textContent=msg
}
/** An existing title with an AniList link: fetch its release info once, so the checks above can run. */
async function ensureFX() {
  const f=F.elements,id=+(f.al&&f.al.value)||0;
  if(FX||!id||fetchingId===id||!['Reading'].includes(f.status.value)) return;
  fetchingId=id;
  try {
    const d=await gql('query($id:Int){Media(id:$id,type:MANGA){id status chapters}}',{ id });
    if(+f.al.value!==id) return;
    FX={ id,status: RM[d.Media.status]||'',chapters: d.Media.chapters||0 };
    if(!f.rel.value&&FX.status) f.rel.value=FX.status;
    if(FX.chapters&&!(+f.latest.value>0)) f.latest.value=FX.chapters
  } catch(e) {} finally { fetchingId=0 }
  relCheck()
}

async function search(q) {
  const b=el('ts_res');
  if(!b) return;
  const nvq=!!(window.NOVEL&&window.TRK&&TRK.nov(editing!==null? list[editing]:null));
  const my=++seq;
  if(ac) ac.abort();
  ac=new AbortController();
  b.hidden=false;
  b.innerHTML='<p>Searching '+(nvq? 'novels':'AniList')+'…</p>';
  try {
    const d=nvq? { Page: { media: await window.NOVEL.search(q,ac.signal) } }:await gql('query($s:String){Page(perPage:6){media(search:$s,type:MANGA,sort:SEARCH_MATCH){id status chapters genres title{romaji english} coverImage{large medium}}}}',{ s: q },ac.signal);
    if(my!==seq) return;
    found=d.Page.media
  } catch(x) {
    if(my!==seq||(x&&x.name==='AbortError')) return;
    b.innerHTML='<p>Couldn’t reach '+(nvq? 'Kitsu or MyAnimeList':'AniList')+'. You can still save the title as typed.</p>';
    return
  }
  b.innerHTML=found.length? found.map((x,i) => { const t=x.title.english||x.title.romaji,have=list.some((m,k) => (nvq? (m.mal&&String(m.mal)===String(x.id)):+m.al===x.id)&&k!==editing);
    return `<button type="button" data-i="${i}">${x.coverImage.medium? `<img src="${esc(x.coverImage.medium)}" alt="" loading="lazy">`:'<i></i>'}<span><b>${esc(t)}</b><small>${esc([RM[x.status]||'',x.chapters? x.chapters+' ch':'',(x.genres||[]).slice(0,3).join(', ')].filter(Boolean).join(' · '))}</small>${have? '<em>Already in your library</em>':''}</span></button>` }).join(''):'<p>No matches. You can still save the title as typed.</p>'
}

F.addEventListener('input',e => {
  const n=e.target.name;
  if(n==='title') {
    FX=null;
    clearTimeout(tm);
    const q=e.target.value.trim();
    if(q.length<2) { hide(); return }
    tm=setTimeout(() => search(q),350)
  } else if(n==='zoom') zsync();
  else if(n==='read') { relCheck(); ensureFX() }
  else if(n==='total') e.target.dataset.auto=''
});
F.addEventListener('change',e => {
  if(['status','rel'].includes(e.target.name)) { relCheck(); ensureFX() }
});
F.addEventListener('click',async e => {
  const q=e.target.closest('[data-cq]');
  if(q) {
    try { localStorage.setItem('manhwaShelf.dev.cq',q.dataset.cq) } catch(_) {}
    F.querySelectorAll('[data-cq]').forEach(b => b.setAttribute('aria-pressed',String(b===q)));
    return
  }
  const ft=e.target.closest('[data-fit]');
  if(ft) { F.elements.fit.value=ft.dataset.fit; fitSync(); reframe(); return }
  if(e.target.closest('#rs')) { zsync(); fitSync(); return }
  const b=e.target.closest('#ts_res [data-i]');
  if(!b) { if(!e.target.closest('.tsw')) hide(); return }
  e.preventDefault();
  const x=found[+b.dataset.i],f=F.elements,t=x.title.english||x.title.romaji;
  f.title.value=t;
  FX={ id: x.id,status: RM[x.status]||'',chapters: x.chapters||0 };
  const nvx=!!(window.NOVEL&&window.TRK&&TRK.nov(editing!==null? list[editing]:null));
  if(!list.some((m,k) => (nvx? (m.mal&&String(m.mal)===String(x.id)):+m.al===x.id)&&k!==editing)) (nvx? f.mal:f.al).value=x.id;
  const cur=String(f.genre.value).split(',').map(g => g.trim()).filter(Boolean),add=(x.genres||[]).filter(g => !cur.some(c => c.toLowerCase()===g.toLowerCase()));
  f.genre.value=[...cur,...add].join(', ');
  if(FX.status) f.rel.value=FX.status;
  if(FX.chapters) f.latest.value=FX.chapters;
  f.total.dataset.auto=f.total.dataset.auto==='1'? '1':'';
  hide();
  relCheck();
  if($('#prev').hidden&&!(pic&&pic.length)&&x.coverImage&&x.coverImage.large) {
    try {
      const d=await shrink(await (await fetch(x.coverImage.large)).blob());
      pic.push(d);
      $('#prev').src=d;
      $('#prev').hidden=false;
      $('#picn').textContent='Cover from AniList ready, tap Save'
    } catch(_) {}
  }
});
document.addEventListener('keydown',e => { if(e.key==='Escape'&&el('ts_res')&&!el('ts_res').hidden) { hide(); e.stopPropagation() } },true);
/* every time the form is rebuilt for a new title */
new MutationObserver(() => { FX=null; found=[]; zsync(); fitSync(); relCheck(); ensureFX() }).observe(F,{ childList: true });
})();
