/* Manhwa shelf - Show/hide buttons and features */
/* Visibility settings: show or hide buttons and features. Choices persist per device. */
window.VIS=(function(){
const SK='shelf.dev.ui.vis';
/* d = hidden by default. h = CSS to hide. w = CSS to force-show (for things the app hides itself). */
const G=[
['Navigation',[
 ['nav','Library / Analytics / Trends / Profile links',1,'#nav .nl{display:none!important}','#nav .nl{display:flex!important}'],
 ['sync','Sync status button',0,'#sync_b{display:none!important}']]],
['Library actions',[
 ['add','Add title (+)',0,'#add{display:none!important}'],
 ['al','Find on AniList',0,'#al_b{display:none!important}'],
 ['face','Face-Off',0,'#ar_b{display:none!important}'],
 ['sel','Select',0,'#sel_b{display:none!important}'],
 ['filt','Advanced filters',0,'#fb{display:none!important}'],
 ['views','Grid / list view switch',0,'#views{display:none!important}']]],
['Library tabs',[
 ['rated','★ Rated',0,'#tabs [data-r]{display:none!important}'],
 ['newch','● New chapters',0,'#tabs [data-n]{display:none!important}']]],
['Sorting options',[
 ['s_elo','Rankings',0,'#sorts [data-s="elo"]{display:none!important}'],
 ['s_read','Most read',0,'#sorts [data-s="read"]{display:none!important}'],
 ['s_left','Nearly caught up',0,'#sorts [data-s="left"]{display:none!important}'],
 ['s_title','A to Z',0,'#sorts [data-s="title"]{display:none!important}'],
 ['s_man','My order (drag to reorder)',1,'#sorts [data-s="manual"]{display:none!important}']]],
['Title page',[
 ['tp_back','Back to library button',0,'#page>.back{display:none!important}'],
 ['tp_hd','Header card (cover, title, status)',0,'#page [data-blk="hd"]{display:none!important}'],
 ['tp_cover','Cover button (opens images)',0,'#page .hd .cv{display:none!important}'],
 ['tp_share','Share icon',0,'#page [data-share]{display:none!important}'],
 ['tp_stepbtn','Chapter − / + buttons',1,'#page .step button[data-p]{display:none!important}','#page .step button[data-p]{display:inline-flex!important}'],
 ['tp_rel','Release status dropdown',0,'#page .jctl [data-f="rel"]{display:none!important}'],
 ['tp_stat','Reading status dropdown',0,'#page .jctl [data-f="status"]{display:none!important}'],
 ['tp_genres','Genre tags',0,'#page .hd .gn{display:none!important}'],
 ['tp_reviewed','Reviewed-at box',0,'#page .rvch{display:none!important}'],
 ['tp_desc','Description',0,'#page [data-blk="desc"]{display:none!important}'],
 ['tp_journey','Rating journey',0,'#page [data-blk="journey"]{display:none!important}'],
 ['tp_ai','AI overview',0,'#page [data-blk="ai"]{display:none!important}'],
 ['tp_aigo','AI Generate / Regenerate button',0,'#page [data-ai="go"]{display:none!important}'],
 ['tp_reviews','Reviews section',0,'#page [data-blk="reviews"]{display:none!important}'],
 ['tp_write','Write review button',0,'#page [data-ai="compose"]{display:none!important}'],
 ['tp_pin','Review: Pin',0,'#page [data-rv^="pin:"]{display:none!important}'],
 ['tp_ed','Review: Edit',0,'#page [data-rv^="ed:"]{display:none!important}'],
 ['tp_del','Review: Delete',0,'#page [data-rv^="del:"]{display:none!important}'],
 ['tp_props','Details panel',0,'#page [data-blk="props"]{display:none!important}'],
 ['tp_p-read','Row: Current chapter',0,'#page [data-blk="p-read"]{display:none!important}'],
 ['tp_p-latest','Row: Latest chapter',0,'#page [data-blk="p-latest"]{display:none!important}'],
 ['tp_p-total','Row: Total chapters',0,'#page [data-blk="p-total"]{display:none!important}'],
 ['tp_p-genre','Row: Genres',0,'#page [data-blk="p-genre"]{display:none!important}'],
 ['tp_p-kind','Row: Tracker',0,'#page [data-blk="p-kind"]{display:none!important}'],
 ['tp_p-added','Row: Added',0,'#page [data-blk="p-added"]{display:none!important}'],
 ['tp_p-upd','Row: Last updated',0,'#page [data-blk="p-upd"]{display:none!important}'],
 ['tp_edit','Edit title and cover button',0,'#page [data-blk="edit"]{display:none!important}']]],
['Home sections',[
 ['stats','Stats summary',0,'#stats{display:none!important}'],
 ['sc','Showcase',0,'#sc{display:none!important}']]]];
const ALL=G.flatMap(g=>g[1]);
const EYE='<svg viewBox="0 0 24 24"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',EYEOFF='<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10.5 7 10.5 7a17 17 0 01-3.2 3.9M6.6 6.6A17 17 0 001.5 12S5.5 19 12 19a10 10 0 004.2-.9"/></svg>';
const load=()=>{try{return JSON.parse(localStorage.getItem(SK)||'{}')}catch(e){return{}}};
const save_=o=>{try{localStorage.setItem(SK,JSON.stringify(o))}catch(e){}};
const hiddenNow=(it,o)=>it[0] in o?!!o[it[0]]:!!it[2];
function apply(){const o=load();let st=document.getElementById('vis_rules');if(!st){st=document.createElement('style');st.id='vis_rules';document.head.append(st)}
 st.textContent=ALL.map(it=>hiddenNow(it,o)?it[3]:(it[4]||'')).join('\n');
 /* if the active sort was just hidden, fall back so the list doesn't look stuck */
 try{const m={s_elo:'elo',s_read:'read',s_left:'left',s_title:'title',s_man:'manual'};ALL.forEach(it=>{if(m[it[0]]&&hiddenNow(it,o)&&so===m[it[0]]){so='score';draw()}})}catch(e){}}
function count(){const o=load();return ALL.filter(it=>hiddenNow(it,o)).length}
const ORDER_KEY='shelf.dev.ui.vis.order';
const orderRead=()=>{try{return JSON.parse(localStorage.getItem(ORDER_KEY)||'{}')||{}}catch(e){return{}}};
const orderWrite=o=>{try{localStorage.setItem(ORDER_KEY,JSON.stringify(o))}catch(e){}};
const ordered=(gi,items)=>{const saved=orderRead()[String(gi)]||[],map=new Map(items.map(x=>[x[0],x]));return [...saved.filter(k=>map.has(k)).map(k=>map.get(k)),...items.filter(x=>!saved.includes(x[0]))]};
function panel(c){
 const o=load();
 return `<div class="vis" id="vis" style="${c?'margin-top:0':''}">${c?'':'<h3>Buttons &amp; features</h3>'}<div class="mut vis-help" style="font-size:12px;color:var(--t3,#6b7681)">Eye icons show or hide items. Use the arrows to change their order.</div>`+
 G.map((g,gi)=>{const items=ordered(gi,g[1]);return `<div class="g">${g[0]}</div>`+items.map((it,i)=>{const h=hiddenNow(it,o);return `<div class="vrow${h?' off':''}" data-vis-row="${it[0]}"><span>${it[1]}</span>${it[2]?'<small>off by default</small>':''}<div class="vis-actions"><button class="vis-move" data-vis-mv="${it[0]}:-1" aria-label="Move ${it[1].replace(/"/g,'')} up" ${i?'':'disabled'}>↑</button><button class="vis-move" data-vis-mv="${it[0]}:1" aria-label="Move ${it[1].replace(/"/g,'')} down" ${i<items.length-1?'':'disabled'}>↓</button><button class="veye" data-vis="${it[0]}" aria-pressed="${!h}" aria-label="Show or hide ${it[1].replace(/"/g,'')}">${h?EYEOFF:EYE}</button></div></div>`}).join('')}).join('')+
 `<div class="g">Workspace tools</div><div class="vrow"><span>Edit a title page layout<br><small>Move, hide, resize, recolour blocks</small></span><button data-stu="layout">Open</button></div><div class="vrow"><span>Trackers<br><small>Webnovels, anime and more</small></span><button data-stu="trackers">Manage</button></div><div class="vrow"><span>Reset title-page layout</span><button data-stu="resetlay">Reset</button></div><button data-visreset="1">Reset visibility</button></div>`
}

document.addEventListener('click',e=>{const c=e.target.closest&&e.target.closest('[data-vis]');if(!c)return;const o=load(),id=c.dataset.vis,it=ALL.find(x=>x[0]===id);if(!it)return;const h=!hiddenNow(it,o);o[id]=h;save_(o);apply();c.setAttribute('aria-pressed',String(!h));c.innerHTML=h?EYEOFF:EYE;c.parentNode.classList.toggle('off',h)});
document.addEventListener('click',e=>{
 const b=e.target.closest&&e.target.closest('[data-vis-mv]');if(!b)return;
 const [id,delta]=b.dataset.visMv.split(':'),gi=G.findIndex(g=>g[1].some(it=>it[0]===id));if(gi<0)return;
 const items=ordered(gi,G[gi][1]),from=items.findIndex(it=>it[0]===id),to=from+Number(delta);
 if(to<0||to>=items.length)return;
 const [moved]=items.splice(from,1);items.splice(to,0,moved);
 const all=orderRead();all[String(gi)]=items.map(it=>it[0]);orderWrite(all);
 const p=document.getElementById('vis');if(p){const compact=!!p.closest('.um-body');p.outerHTML=panel(compact)}
});
document.addEventListener('click',e=>{if(!e.target.closest||!e.target.closest('[data-visreset]'))return;save_({});apply();const p=document.getElementById('vis');if(p)p.outerHTML=panel(!!p.closest('.um-body'))});
apply();
/* sort buttons are redrawn on every draw(), the CSS rules above keep them hidden without extra work */
return{panel,apply,count}})();
