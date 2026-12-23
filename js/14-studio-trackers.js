/* Manhwa shelf - Customise studio: title-page layout editor and separate trackers */
/* Customise studio: title-page layout editor + separate trackers (webnovels, anime, ...) */
(() => {
const $1=s => document.querySelector(s),$$=(s,r=document) => [...r.querySelectorAll(s)];
const LK='shelf.dev.ui.layout',VK='shelf.dev.ui.vis',TKK=KEY+'.trackers',TKC=KEY+'.trackerCur';
const jget=(k,d) => { try { const v=JSON.parse(localStorage.getItem(k)||''); return v&&typeof v==='object'? v:d } catch(_) { return d } };
const jset=(k,v) => { try { localStorage.setItem(k,JSON.stringify(v)) } catch(_) { } };
const EYE='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYEOFF='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10.5 7 10.5 7a17 17 0 01-3.2 3.9M6.6 6.6A17 17 0 001.5 12S5.5 19 12 19a10 10 0 004.2-.9"/></svg>';
const COG='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>';
const PEN='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>';
const LBL={ hd: 'Header card',desc: 'Description',journey: 'Rating journey',ai: 'AI overview',reviews: 'Reviews',props: 'Details panel',edit: 'Edit button','p-read': 'Current chapter','p-latest': 'Latest chapter','p-total': 'Total chapters','p-genre': 'Genres','p-added': 'Added','p-upd': 'Last updated','p-kind': 'Tracker' };
const SW=['#1f2937','#14332a','#1d2a4a','#3b1f3f','#46301a','#4a1f26','#2b2f36','#0f4c5c'];

/* ---------- trackers ---------- */
const PRESETS=[['Webnovel','Chapter','📚'],['Anime','Episode','📺'],['Novel','Chapter','📖'],['Comic','Issue','🦸'],['Light novel','Volume','📕'],['Manga','Chapter','🈶']];
let TR=jget(TKK,null);
if(!Array.isArray(TR)||!TR.length) TR=[{ id: 'manhwa',name: 'Manhwa',unit: 'Chapter',icon: '📖' }];
let curT=localStorage.getItem(TKC)||'';
if(curT&&!TR.some(t => t.id===curT)) curT='';
const trOf=m => TR.find(t => t.id===(m&&m.kind))||TR[0];
const saveTR=() => { jset(TKK,TR); localStorage.setItem(TKC,curT) };
const srcOf=t => (t&&t.src)||(/novel/i.test((t&&t.name)||'')? 'mal':'anilist');
const kOf=x => TR.some(t => t.id===(x&&x.k))? x.k:TR[0].id;
window.TRK={
  ok: m => !curT||trOf(m).id===curT,
  cur: () => curT,
  showOk: x => !curT||kOf(x)===curT,
  def: () => curT||TR[0].id,
  name: () => curT? (TR.find(t => t.id===curT)||{}).name||'':'',
  nov: m => srcOf(m? trOf(m):(curT? TR.find(t => t.id===curT):null))==='mal'
};

function trkBar() {
  const tabs=$1('#tabs'); if(!tabs) return;
  let el=$1('#trk');
  if(!el) { el=document.createElement('div'); el.id='trk'; const wm=$1('#nav .wm'); if(wm) wm.after(el); else tabs.before(el) }
  el.innerHTML=`<button data-trk="" aria-pressed="${!curT}">All</button>`+TR.map(t => `<button data-trk="${esc(t.id)}" aria-pressed="${curT===t.id}">${esc(t.icon||'')} ${esc(t.name)}</button>`).join('')+`<button data-stu="trackers" class="trk-add" aria-label="Add or edit trackers">＋</button>`
}

/* ---------- title-page layout ---------- */
let LAY=jget(LK,{ blocks: {},order: {} }); LAY.blocks=LAY.blocks||{}; LAY.order=LAY.order||{};
let editOn=false;
const saveLay=() => jset(LK,LAY);
const isHidden=id => !!jget(VK,{})['tp_'+id];
const pg=() => $1('#page');
const mk=(t,c,h) => { const e=document.createElement(t); e.className=c; e.innerHTML=h; return e };
const obs=new MutationObserver(() => run());
const watch=() => { const p=pg(); if(p) obs.observe(p,{ childList: true }) };

function tag(p) {
  p.querySelector('.hd').dataset.blk='hd';
  const mc=p.querySelector('.mc'),as=p.querySelector('.cols>aside');
  if(mc) {
    mc.dataset.lay='mc';
    [...mc.children].forEach(c => {
      let id='';
      if(c.matches('details.dsc')) id='desc';
      else if(c.matches('.jd')) id='journey';
      else if(c.matches('section.sx')) { const t=(c.querySelector('.sx-t b')||{}).textContent||''; id=/AI overview/i.test(t)? 'ai':/Reviews/i.test(t)? 'reviews':'sx-'+t.toLowerCase().replace(/\W+/g,'') }
      if(id) c.dataset.blk=id
    })
  }
  if(as) {
    as.dataset.lay='aside';
    const m=list[+location.hash.slice(3)],T=trOf(m),u=T.unit.toLowerCase();
    [...as.children].forEach(c => {
      if(c.matches('.props')) {
        c.dataset.blk='props'; c.dataset.lay='props';
        if(!c.querySelector('[data-f="kind"]')) {
          const l=document.createElement('label');
          l.innerHTML='Tracker<select data-f="kind" aria-label="Tracker">'+TR.map(t => `<option value="${esc(t.id)}" ${t.id===T.id? 'selected':''}>${esc((t.icon||'')+' '+t.name)}</option>`).join('')+'</select>';
          const g=c.querySelector('[data-f="genre"]'); (g? g.closest('label'):c.lastElementChild).after(l)
        }
        [...c.children].forEach(r => {
          if(r.tagName!=='LABEL') return;
          const f=(r.querySelector('[data-f]')||{ dataset: {} }).dataset.f,tx=(r.firstChild&&r.firstChild.nodeType===3)? r.firstChild:null;
          let id='';
          if(f==='read') { id='p-read'; if(tx) tx.nodeValue='Current '+u }
          else if(f==='latest') { id='p-latest'; if(tx) tx.nodeValue='Latest '+u }
          else if(f==='total') { id='p-total'; if(tx) tx.nodeValue='Total '+u+'s' }
          else if(f==='genre') id='p-genre';
          else if(f==='kind') id='p-kind';
          else if(/^Added/.test(r.textContent)) id='p-added';
          else if(/^Last updated/.test(r.textContent)) id='p-upd';
          if(id) r.dataset.blk=id
        })
      } else if(c.matches('.bar')) c.dataset.blk='edit'
    })
  }
  $$('[data-lay]',p).forEach(c => {
    const saved=LAY.order[c.dataset.lay]||[],kids=[...c.children].filter(k => k.dataset.blk);
    const at=id => { const i=saved.indexOf(id); return i<0? 1e3+kids.findIndex(k => k.dataset.blk===id):i };
    kids.slice().sort((a,b) => at(a.dataset.blk)-at(b.dataset.blk)).forEach(k => c.appendChild(k))
  });
  $$('[data-blk]',p).forEach(applyBlock);
  p.querySelectorAll(':scope>.lay-open').forEach(x => x.remove())
}

function applyBlock(el) {
  const b=LAY.blocks[el.dataset.blk]||{};
  el.classList.toggle('lay-plain',b.style==='plain');
  el.classList.toggle('lay-col',b.style==='colour');
  if(b.style==='colour'&&b.color) el.style.setProperty('--lc',b.color); else el.style.removeProperty('--lc');
  el.style.maxHeight=b.h? b.h+'px':''; el.style.overflowY=b.h? 'auto':'';
  el.style.width=b.w&&b.w<100? b.w+'%':'';
  const stat=b.open==='always';
  el.classList.toggle('lay-static',stat);
  if(stat) {
    if(el.matches('details')) el.open=true;
    else if(el.matches('section.sx.min')) { const t=el.querySelector('.sx-t[data-ai]:not(.static)'); if(t) setTimeout(() => t.click(),0) }
  }
}

function decorate() {
  const p=pg(); if(!p||!p.querySelector('.hd')) return;
  obs.disconnect();
  try {
    $$('.lay-strip,.lay-top',p).forEach(x => x.remove());
    p.classList.toggle('lay-edit',editOn);
    const op=p.querySelector(':scope>.lay-open'); if(op) op.classList.toggle('on',editOn);
    if(!editOn) return;
    const bk=p.querySelector(':scope>.back');
    (bk||p.firstElementChild).after(mk('div','lay-top','<b>Editing this page</b><span>Move, hide or restyle any block</span><button data-stu="reset">Reset</button><button data-stu="toggle" class="main">Done</button>'));
    $$('[data-blk]',p).forEach(el => {
      const id=el.dataset.blk,hid=isHidden(id),par=el.parentElement,row=par.dataset.lay==='props',mv=par.dataset.lay&&par.dataset.lay!=='';
      const kids=[...par.children].filter(k => k.dataset.blk),ix=kids.indexOf(el);
      const st=mk('div','lay-strip'+(row? ' sm':'')+(hid? ' off':''),`<span>${esc(LBL[id]||id)}</span>`+(mv&&ix>0? `<button data-stu="up" data-id="${id}" aria-label="Move up">↑</button>`:'')+(mv&&ix<kids.length-1? `<button data-stu="down" data-id="${id}" aria-label="Move down">↓</button>`:'')+`<button data-stu="hide" data-id="${id}" aria-label="${hid? 'Show':'Hide'}">${hid? EYE:EYEOFF}</button>`+(row? '':`<button data-stu="cfg" data-id="${id}" aria-label="Box settings">${COG}</button>`));
      el.before(st)
    })
  } finally { watch() }
}

function run() {
  const p=pg(); if(!p) return;
  const hd=p.querySelector('.hd'); if(!hd||hd.dataset.blk) return;
  obs.disconnect();
  try { tag(p) } catch(e) { console.error(e) }
  watch(); decorate()
}

function move(id,dir) {
  const p=pg(),el=p.querySelector(`[data-blk="${id}"]`); if(!el) return;
  let s=dir<0? el.previousElementSibling:el.nextElementSibling;
  while(s&&!s.dataset.blk) s=dir<0? s.previousElementSibling:s.nextElementSibling;
  if(!s) return;
  obs.disconnect(); dir<0? s.before(el):s.after(el);
  const par=el.parentElement; LAY.order[par.dataset.lay]=[...par.children].filter(c => c.dataset.blk).map(c => c.dataset.blk); saveLay(); decorate()
}

function toggleHide(id) {
  const o=jget(VK,{}); o['tp_'+id]=!o['tp_'+id]; jset(VK,o);
  if(window.VIS) VIS.apply();
  decorate()
}

function resetLay() {
  LAY={ blocks: {},order: {} }; saveLay();
  const o=jget(VK,{}); Object.keys(o).forEach(k => { if(k.startsWith('tp_')) delete o[k] }); jset(VK,o);
  if(window.VIS) VIS.apply();
  draw()
}

/* ---------- dialogs ---------- */
document.body.insertAdjacentHTML('beforeend','<dialog id="lay_dlg" class="stu"></dialog><dialog id="trk_dlg" class="stu"></dialog>');
const dlgs=() => [$1('#lay_dlg'),$1('#trk_dlg')];

function cfgHtml(id) {
  const b=LAY.blocks[id]||{},st=b.style||'default',op=b.open||'drop',h=b.h||0,w=b.w||100;
  const seg=(k,v,l,on) => `<button data-lc="${k}:${v}" aria-pressed="${on}">${l}</button>`;
  return `<h3>${esc(LBL[id]||id)}</h3><p class="mut">Changes apply instantly.</p>
<div class="g">Box style</div><div class="seg2">${seg('style','default','Default',st==='default')}${seg('style','plain','No box',st==='plain')}${seg('style','colour','Coloured',st==='colour')}</div>
${st==='colour'? `<div class="sw">${SW.map(c => `<button data-lc="color:${c}" style="background:${c}" aria-pressed="${b.color===c}" aria-label="${c}"></button>`).join('')}<input type="color" data-lcc value="${b.color||'#1f2937'}" aria-label="Custom colour"></div>`:''}
<div class="g">Opens as</div><div class="seg2">${seg('open','drop','Dropdown',op==='drop')}${seg('open','always','Always open',op==='always')}</div>
<div class="g">Height</div><div class="seg2">${[[0,'Auto'],[120,'Short'],[220,'Medium'],[360,'Tall']].map(([v,l]) => seg('h',v,l,h===v)).join('')}</div>
<input type="range" min="60" max="600" step="10" value="${h||220}" data-lcr="h" aria-label="Custom height">
<div class="g">Width</div><div class="seg2">${[[100,'Full'],[75,'¾'],[50,'½']].map(([v,l]) => seg('w',v,l,w===v)).join('')}</div>
<div class="row2"><button data-lc="reset:1">Reset this block</button><button data-lc="close:1" class="main">Done</button></div>`
}
let cfgId='';
function openCfg(id) { cfgId=id; const d=$1('#lay_dlg'); d.innerHTML=cfgHtml(id); if(!d.open) d.showModal() }
function setB(k,v) {
  const b=LAY.blocks[cfgId]=LAY.blocks[cfgId]||{};
  if(k==='h'||k==='w') v=+v;
  if(k==='color') b.style='colour';
  if(k==='h'&&!v) delete b.h; else if(k==='w'&&v>=100) delete b.w; else b[k]=v;
  saveLay();
  const el=pg().querySelector(`[data-blk="${cfgId}"]`); if(el) applyBlock(el)
}

function trkHtml() {
  const rows=TR.map((t,i) => `<div class="trow"><input data-tr="icon" data-i="${i}" value="${esc(t.icon||'')}" maxlength="2" aria-label="Icon"><input data-tr="name" data-i="${i}" value="${esc(t.name)}" aria-label="Name"><select data-tr="unit" data-i="${i}" aria-label="Unit">${['Chapter','Episode','Volume','Issue','Page'].map(u => `<option ${u===t.unit? 'selected':''}>${u}</option>`).join('')}</select><select data-tr="src" data-i="${i}" aria-label="Search and sync source"><option value="anilist" ${srcOf(t)==='anilist'? 'selected':''}>AniList</option><option value="mal" ${srcOf(t)==='mal'? 'selected':''}>Novels (MyAnimeList)</option></select>${TR.length>1? `<button data-stu="trdel" data-i="${i}" aria-label="Delete tracker">×</button>`:''}</div>`).join('');
  return `<h3>Trackers</h3><p class="mut">Separate shelves inside this site. Each title belongs to one tracker; the unit changes the wording on its page.</p>${rows}<div class="g">Add a tracker</div><div class="chips">${PRESETS.map((p,i) => `<button data-stu="tradd" data-i="${i}">${p[2]} ${p[0]}</button>`).join('')}<button data-stu="tradd" data-i="-1">＋ Custom</button></div><div class="row2"><button data-stu="trclose" class="main">Done</button></div>`
}
function openTrk() { const d=$1('#trk_dlg'); d.innerHTML=trkHtml(); if(!d.open) d.showModal() }

function openLayout() {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  if(!/^#t-\d+$/.test(location.hash)) {
    if(!list.length) { warn('Add a title first, then you can edit its page layout.'); return }
    location.hash='#t-0'
  }
  editOn=true; setTimeout(() => { run(); decorate() },50)
}

/* ---------- events ---------- */
document.addEventListener('click',e => {
  const t=e.target;
  const sum=t.closest&&t.closest('.lay-static>summary,.lay-static .sx-t[data-ai]');
  if(sum) { e.preventDefault(); e.stopPropagation(); return }
  const tb=t.closest&&t.closest('[data-trk]');
  if(tb) { curT=tb.dataset.trk; saveTR(); trkBar(); draw(); return }
  const lc=t.closest&&t.closest('[data-lc]');
  if(lc) {
    const [k,v]=lc.dataset.lc.split(':');
    if(k==='close') { $1('#lay_dlg').close(); return }
    if(k==='reset') { delete LAY.blocks[cfgId]; saveLay(); const el=pg().querySelector(`[data-blk="${cfgId}"]`); if(el) { el.removeAttribute('style'); el.classList.remove('lay-plain','lay-col','lay-static'); applyBlock(el) } }
    else setB(k,v);
    $1('#lay_dlg').innerHTML=cfgHtml(cfgId); return
  }
  const a=t.closest&&t.closest('[data-stu]'); if(!a) return;
  const act=a.dataset.stu,id=a.dataset.id,i=+a.dataset.i;
  if(act==='layout') openLayout();
  else if(act==='toggle') { editOn=!editOn; decorate() }
  else if(act==='reset') { if(confirm('Reset this page layout to the default?')) resetLay() }
  else if(act==='resetlay') { if(confirm('Reset the title-page layout to the default?')) resetLay() }
  else if(act==='up') move(id,-1);
  else if(act==='down') move(id,1);
  else if(act==='hide') toggleHide(id);
  else if(act==='cfg') openCfg(id);
  else if(act==='trackers') openTrk();
  else if(act==='trclose') { $1('#trk_dlg').close() }
  else if(act==='tradd') {
    const p=i>=0? PRESETS[i]:['New tracker','Chapter','🗂️'];
    TR.push({ id: 't'+Date.now().toString(36),name: p[0],unit: p[1],icon: p[2] }); saveTR(); trkBar(); draw(); openTrk()
  } else if(act==='trdel') {
    const x=TR[i]; if(!x||TR.length<2) return;
    if(!confirm('Delete the "'+x.name+'" tracker? Its titles move to "'+(i? TR[0].name:TR[1].name)+'".')) return;
    const fall=i? TR[0].id:TR[1].id; list.forEach(m => { if(trOf(m).id===x.id) m.kind=fall });
    TR.splice(i,1); if(curT===x.id) curT=''; saveTR(); trkBar(); save(); openTrk()
  }
});
document.addEventListener('input',e => {
  const r=e.target.closest&&e.target.closest('[data-lcr]');
  if(r) { setB('h',r.value); return }
  if(e.target.matches&&e.target.matches('[data-lcc]')) { setB('color',e.target.value) }
});
document.addEventListener('change',e => {
  const x=e.target.closest&&e.target.closest('[data-tr]'); if(!x) return;
  const t=TR[+x.dataset.i]; if(!t) return;
  t[x.dataset.tr]=x.value.trim()||t[x.dataset.tr]; saveTR(); trkBar(); draw()
});
/* a block that is always open: dropdown arrows stay out of the way */
addEventListener('hashchange',() => { if(!/^#t-\d+$/.test(location.hash)) { editOn=false } });

/* ---------- layout: pages in the top bar, Select/Sync beside settings, Add beside the folder tabs ---------- */
{
  const um=$1('#nav .um'),gear=$1('#um_set');
  if(um&&gear) ['all_b','sel_b','sv_b','sync_b'].forEach(id => { const b=document.getElementById(id); if(b) um.insertBefore(b,gear) });
  const tabs=$1('#tabs'),add=$1('#add');
  if(tabs&&add&&!$1('#tabrow')) { const row=document.createElement('div'); row.id='tabrow'; tabs.before(row); row.append(tabs,add) }
  const st=document.createElement('style');
  st.textContent=`
#nav #trk{display:flex;flex-wrap:nowrap;gap:2px;margin:0 0 0 14px;padding:3px;border:1px solid var(--line,#242C3A);border-radius:10px;overflow-x:auto;scrollbar-width:none;max-width:44vw;flex:0 1 auto}
#nav #trk::-webkit-scrollbar{display:none}
#nav #trk button{flex:none;white-space:nowrap;border:0;border-radius:7px;padding:5px 11px;font-size:13px;background:none;color:var(--t2,#a8b0ba)}
#nav #trk button[aria-pressed="true"]{background:var(--well,#161B24);color:var(--t1,#eef0f2)}
#nav .um{align-items:center}
#nav .um>.main{width:auto;height:34px;border-radius:10px;padding:0 13px;font-size:13px;display:inline-flex;align-items:center;justify-content:center}
#nav .um>.main.ic1{width:38px;padding:0}
#nav .um>[hidden]{display:none!important}
#tabrow{display:flex;align-items:center;gap:10px;flex-wrap:nowrap}
#tabrow{margin:0 0 12px}
#tabrow #tabs{flex:0 1 auto;min-width:0;overflow-x:auto;margin:0}
#tabrow #add{margin-left:auto;flex:none}
@media(max-width:700px){
#nav{flex-wrap:wrap;height:auto!important;row-gap:8px;padding-top:8px;padding-bottom:8px}
#nav .wm{display:none}
#nav #trk{order:1;margin:0;flex:1 1 0;min-width:0;max-width:none}
#nav .um{order:2;margin-left:8px}
#nav .sch{order:3;flex:1 1 100%;margin:0;min-width:0}}`;
  document.head.appendChild(st)
}
trkBar(); watch(); run();
window.STUDIO={ openLayout,openTrk,trkBar };
})();
