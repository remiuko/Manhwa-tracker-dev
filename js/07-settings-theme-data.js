/* Manhwa shelf - Theme palette, One Data page, settings pop-up, home section order */
/**
 * Menus, sidebar pages, themes and collections. Wrapped so its names stay private.
 */
(() => {
const get=(k,d)=>{try{return localStorage.getItem('shelf.dev.ui.'+k)??d}catch(e){return d}},put=(k,v)=>{try{localStorage.setItem('shelf.dev.ui.'+k,v)}catch(e){}};
const cols=()=>{try{return JSON.parse(get('cols','[]'))}catch(e){return[]}},saveCols=c=>put('cols',JSON.stringify(c));
const THEMES={"Main":{"dark":["#0F131A","#161B24","#11151C","#242C3A","#66e3f5","#F1F5F9","#94A3B8","#66e3f5"],"light":["#F4F7FA","#FFFFFF","#14181F","#475263","#0B7285","#6366F1"]},"Comick":{"light":["#F8FAFC","#FFFFFF","#0F172A","#64748B","#0284C7","#6366F1"],"dark":["#0F172A","#1E293B","#E2E8F0","#94A3B8","#38BDF8","#818CF8"]},"MangaDex":{"light":["#FFFFFF","#F0F1F2","#191A1C","#5C6066","#FF6740","#2C7BE5"],"dark":["#191A1C","#24262A","#F0F1F2","#A3A8B0","#FF7A59","#529CFF"]},"Bato.to":{"light":["#F3F4F6","#FFFFFF","#111827","#6B7280","#4F46E5","#EC4899"],"dark":["#111827","#1F2937","#F9FAFB","#9CA3AF","#818CF8","#F472B6"]},"Tappytoon":{"light":["#F4F6FB","#FFFFFF","#141923","#5B6577","#14B8A6","#6366F1"],"dark":["#0E1117","#191F2B","#EDF2F7","#94A0B5","#2DD4BF","#818CF8"]},"Ink / Paper Sepia":{"light":["#F4EFE6","#FBF8F3","#2B2622","#736B62","#B86B35","#5C7A67"],"dark":["#181614","#24211E","#EBE5DC","#A39A90","#DDA06B","#84A991"]},"GitHub":{"light":["#FFFFFF","#F6F8FA","#1F2328","#59636E","#0969DA","#1F883D"],"dark":["#0D1117","#161B22","#E6EDF3","#8D96A0","#2F81F7","#3FB950"]},"Notion":{"light":["#FFFFFF","#F7F6F3","#37352F","#787774","#2383E2","#D9730D"],"dark":["#191919","#252525","#E6E5E3","#9B9A97","#529CCA","#FFA344"]},"Letterboxd":{"light":["#E8EDF2","#F1F5F9","#14181C","#52606D","#00B020","#FF6700"],"dark":["#14181C","#1C232B","#DDE6EE","#8999A8","#00E054","#FF8000"]},"Spotify":{"light":["#F6F7F8","#FFFFFF","#121212","#535353","#169C46","#1DB954"],"dark":["#121212","#181818","#FFFFFF","#B3B3B3","#1ED760","#535353"]},"Twitter / X (Dim)":{"light":["#EBF3FA","#F7FAFC","#0F1419","#536471","#1D9BF0","#00BA7C"],"dark":["#15202B","#1E2E3E","#F7F9F9","#8B98A5","#1D9BF0","#00BA7C"]}};
const DEF='Main',mode_=()=>get('mode','dark')==='light'?'light':'dark';
const hx=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),mix=(a,b,p)=>{const x=hx(a),y=hx(b);return'#'+x.map((v,i)=>Math.round(v+(y[i]-v)*p).toString(16).padStart(2,'0')).join('')};
/** Returns [bg, surface, well, line, accent, text, text2, accent2] for the saved theme and mode. */
const build=(p,lt)=>[p[0],p[1],lt?mix(p[0],p[2],.05):mix(p[0],'#000000',.3),mix(p[1],p[2],lt?.16:.14),p[4],p[2],p[3],p[5]];
const pal=(n,m)=>{const p=(THEMES[n]||THEMES[DEF])[m];return p.length>6?p:build(p,m==='light')};
const theme=()=>{const n=get('theme',DEF);if(n==='Custom'){const c=get('custom','#0F131A,#161B24,#66e3f5').split(',');return[c[0],c[1],c[0],c[1],c[2]]}return pal(n,mode_())};
const SECS={sc:['Showcase','#sc'],head:['Title and insights','#lib .head,#ins'],folders:['Folders','#tabs'],filters:['Advanced filters','#lib .find'],sort:['Sort and view','#lib .bar'],list:['Library','#note,#list'],demo:['Demo buttons','#io']};
const order=()=>{const o=get('order','').split(',').filter(k=>SECS[k]);return[...o,...Object.keys(SECS).filter(k=>!o.includes(k))]},hidden=()=>get('hide','').split(',').filter(Boolean);
const GEAR='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.48 4.86 L10.75 2.48 L13.25 2.48 L13.52 4.86 A7.3 7.3 0 0 1 15.98 5.88 L17.84 4.38 L19.62 6.16 L18.12 8.02 A7.3 7.3 0 0 1 19.14 10.48 L21.52 10.75 L21.52 13.25 L19.14 13.52 A7.3 7.3 0 0 1 18.12 15.98 L19.62 17.84 L17.84 19.62 L15.98 18.12 A7.3 7.3 0 0 1 13.52 19.14 L13.25 21.52 L10.75 21.52 L10.48 19.14 A7.3 7.3 0 0 1 8.02 18.12 L6.16 19.62 L4.38 17.84 L5.88 15.98 A7.3 7.3 0 0 1 4.86 13.52 L2.48 13.25 L2.48 10.75 L4.86 10.48 A7.3 7.3 0 0 1 5.88 8.02 L4.38 6.16 L6.16 4.38 L8.02 5.88 A7.3 7.3 0 0 1 10.48 4.86 Z"/><circle cx="12" cy="12" r="3.1"/></svg>';
const svgi=b=>'<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">'+b+'</svg>';
const MI={edit:svgi('<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>'),profile:svgi('<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6"/>'),followed:svgi('<path d="M6 3h12v18l-6-4-6 4z"/>'),collections:svgi('<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>'),io:svgi('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>'),reviews:svgi('<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'),settings:GEAR.replace('<svg ','<svg class="ic" ')};
const mrow=(k,l)=>`<button class="mi" data-go="${k}"><span class="um-ri">${MI[k]||''}</span><span>${l}</span></button>`;
const TABS2=[['edit','Edit profile'],['profile','My profile'],['followed','Followed titles'],['collections','Collections'],['io','Upload / Import'],['reviews','Reviews'],['settings','Settings']];
const el=(tag,id,cls)=>{const e=document.createElement(tag);if(id)e.id=id;if(cls)e.className=cls;return e};
const um=el('div','','um');um.innerHTML='<button id="um_set" aria-label="Settings" title="Settings">'+GEAR+'</button><button id="um_me" aria-label="Account"></button>';$('#nav').append(um);
const pop=el('div','um_pop','pop');pop.hidden=true;document.body.append(pop);
const me=el('section','me');me.hidden=true;me.innerHTML='<div id="me_hd"></div><aside class="snav"></aside><div><div id="me_body"></div></div>';$('main').append(me);
/* One Data page: Insights, Analytics and Trends share a sidebar, with the headline numbers on top. */
const dp=el('section','dp');dp.hidden=true;dp.innerHTML='<div class="dp-grid"><aside id="dp_nav" class="snav"></aside><div id="dp_main"><div id="dp_body"></div></div></div>';$('main').append(dp);
const DT=[['insights','Insights',ICN.chart],['analytics','Analytics',ICN.pie],['trends','Trends',ICN.trend]];
let dpOn=false;
function giveBack(){const ins=$('#ins'),tr=$('#trends'),st=$('#stats');
if(dp.contains(st))$('#warn').before(st);
if(dp.contains(ins)){$('#lib').append(ins);ins.hidden=true;ins.removeAttribute('data-show')}
if(dp.contains(tr)){$('#page').after(tr);tr.hidden=true}}
function showData(k){if(!DT.some(x=>x[0]===k))k='insights';
['#lib','#page'].forEach(q=>$(q).hidden=true);pop.hidden=true;me.hidden=true;
$('#dp_nav').innerHTML=DT.map(([v,l,ic])=>`<button data-gd="${v}" class="mi ${v===k?'on':''}"><span class="um-ri">${ic}</span><span>${l}</span></button>`).join('');
const ins=$('#ins'),tr=$('#trends'),st=$('#stats');
dp.insertBefore(st,dp.firstChild);
if(k==='trends'){$('#dp_body').append(tr);tr.hidden=false;ins.hidden=true;window.renderTrends&&renderTrends()}
else{$('#dp_body').append(ins);ins.setAttribute('data-show',k==='insights'?'i':'a');ins.hidden=false;tr.hidden=true}}
/* Move the real import/export buttons so their existing actions keep working. Demo buttons stay put. */
const box=el('div','iobox','opt');['#im','#gb','#ij','#jf','#xj','#xc','#xa','#ia','#af'].forEach(s=>box.append($(s)));
const hold=el('div','um_hold');hold.hidden=true;document.body.append(hold);hold.append(box);
/** Showcase mode: one class on the page, plus the room left under the top bar for the showcase. */
let scm0=null;
function setScm(){const on=get('showcase','off')==='on',r=document.documentElement;r.classList.toggle('scmode',on);
const nh=($('#nav')||{}).offsetHeight||64,ah=Math.max(300,innerHeight-nh-44-56);r.style.setProperty('--scm-ah',ah+'px');r.style.setProperty('--scm-sh',(ah*340/430).toFixed(1)+'px');
if(scm0!==on){scm0=on;setTimeout(()=>window.renderShowcase&&renderShowcase(),60)}}
addEventListener('resize',()=>{if(scm0){setScm();clearTimeout(setScm.t);setScm.t=setTimeout(()=>window.renderShowcase&&renderShowcase(),120)}});
const initials=()=>get('name','Me').trim().split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase();
/** Applies the saved theme, then the home section order and visibility. */
function look_(){const t=theme(),n=parseInt(t[0].slice(1),16),light=((n>>16)*.3+((n>>8)&255)*.6+(n&255)*.1)>150;
const v={'--bg':t[0],'--surf':t[1],'--well':t[2],'--line':t[3],'--ln':t[3],'--acc':t[4],'--t1':t[5]||(light?'#14181f':'#F1F5F9'),'--tx':t[5]||(light?'#14181f':'#e6e9ec'),'--t2':t[6]||(light?'#475263':'#94A3B8'),'--t3':t[6]?mix(t[6],t[0],.25):(light?'#66707f':'#6b7681'),'--acc2':t[7]||t[4]};
let css=document.getElementById('um_theme');if(!css){css=el('style','um_theme');document.head.append(css)}
css.textContent=`:root,body,.sx,.th,.cm{${Object.entries(v).map(([k,x])=>k+':'+x+'!important').join(';')};color-scheme:${light?'light':'dark'}}body,#nav{background:${t[0]}!important;color:var(--t1)}.main{background:var(--bg)!important;color:${light?'var(--t1)':'#fff'}!important}`;
const h=hidden();order().forEach(k=>$('#lib').querySelectorAll(SECS[k][1].replaceAll('#lib ','')).forEach(e=>{$('#lib').append(e);e.classList.toggle('um-hide',h.includes(k))}));$('#um_me').textContent=initials();setScm()}
const EYE='<svg viewBox="0 0 24 24"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',EYEOFF='<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0112 5c6.5 0 10.5 7 10.5 7a17 17 0 01-3.2 3.9M6.6 6.6A17 17 0 001.5 12S5.5 19 12 19a10 10 0 004.2-.9"/></svg>',MOON='<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z"/></svg>',SUN='<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const row=(a,title,sub,val='',ic='')=>`<button class="um-row" ${a}>${ic? `<span class="um-ri">${ic}</span>`:''}<span class="um-rt"><b>${title}</b><small>${sub}</small></span><em>${val} ›</em></button>`;
const seg=(k,cur,list)=>`<div class="um-seg">${list.map(([v,l])=>`<button data-set="${k}:${v}" class="${v===cur?'on':''}">${l}</button>`).join('')}</div>`;
/** Returns the body of one settings screen: main, theme or sections. */
function options(p='main'){
if(p==='theme'){const cur=get('theme',DEF),lt=mode_()==='light',c=get('custom','#0F131A,#161B24,#66e3f5').split(',');
const card=([n,t])=>`<button class="um-card ${n===cur?'on':''}" data-set="theme:${n}"><i style="background:${t[0]};border-color:${t[3]}"><u style="background:${lt?'#333':'#ccd'}"></u><u style="background:#8888;width:75%"></u><s style="background:${t[4]}"></s></i><span class="um-cn"><span>${n}</span>${n===cur?'<b class="um-ck">✓</b>':''}</span></button>`;
return seg('mode',lt?'light':'dark',[['dark',MOON+' Dark'],['light',SUN+' Light']])+'<h4>Page background</h4>'+seg('match',get('match','off'),[['off','Theme colours'],['on','Match showcase']])+'<p class="um-hint">Match showcase colours the whole page, and its aura, mesh or sky effect, from the image selected in the showcase.</p><h4>Theme</h4>'+`<div class="um-grid">${Object.keys(THEMES).map(n=>card([n,pal(n,lt?'light':'dark')])).join('')}<button class="um-card ${cur==='Custom'?'on':''}" data-set="theme:Custom"><i class="plus">+</i><span class="um-cn"><span>Custom</span>${cur==='Custom'?'<b class="um-ck">✓</b>':''}</span></button></div>`+(cur==='Custom'?['Background','Panels','Accent'].map((l,i)=>`<label>${l} <input type="color" data-col="${i}" value="${c[i]}"></label> `).join(''):'')}
if(p==='vis')return window.VIS?VIS.panel(true):'';
if(p==='sections'){const o=order(),h=hidden();return'<p>Drag or use arrows. Hidden sections are skipped.</p><div id="um_secs">'+o.map((k,i)=>`<div class="um-sec" data-k="${k}"><span class="um-grip">⠿</span><b>${SECS[k][0]}</b><button data-mv="${k}:-1" aria-label="Move up" ${i?'':'disabled'}>⌃</button><button data-mv="${k}:1" aria-label="Move down" ${i<o.length-1?'':'disabled'}>⌄</button><button data-eye="${k}" aria-label="Show or hide" aria-pressed="${!h.includes(k)}" ${k==='list'?'disabled':''}>${h.includes(k)?EYEOFF:EYE}</button></div>`).join('')+'</div>'}
return'<h4>Display</h4>'+row('data-pg="theme"','Theme','Colours and mode',get('theme',DEF),ICN.theme)+row('data-pg="sections"','Home sections','Reorder or hide sections',hidden().length?hidden().length+' hidden':'All shown',ICN.sections)+row('data-pg="vis"','Buttons &amp; features','Show or hide buttons',window.VIS&&VIS.count()?VIS.count()+' hidden':'All shown',ICN.sections)+'<h4>Showcase mode</h4>'+seg('showcase',get('showcase','off'),[['off','Off'],['on','On']])+'<p class="um-hint">Hides every button and list under the top bar and enlarges the showcase to fill the screen. Switch it off here to bring everything back.</p><h4>Effects</h4>'+seg('anim',get('anim',(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches)?'off':'on'),[['on','Animated'],['off','Still']])+'<p class="um-hint">Animated adds a slow, gentle drift to the showcase and page background effects. Tune speed, intensity and dim in Palette &amp; backgrounds.</p><h4>Data</h4>'+row('data-dt','Insights, analytics &amp; trends','Library overview, scores and score changes','',ICN.chart)+'<h4>Tools</h4>'+row('data-dup','Find duplicates','Merge titles that appear twice','',ICN.check)+row('data-alu','Update from AniList','Link titles and fill in blanks','',ICN.refresh)+'<h4>Layout</h4>'+seg('view',view,[['grid',ICN.grid+' Grid'],['rows',ICN.list+' List']])+'<h4>Covers</h4>'+seg('q',get('q','900'),[['900',ICN.sharp+' Sharp'],['600',ICN.feather+' Light']])}
const dlg=el('dialog','um_dlg');dlg.setAttribute('aria-labelledby','um_title');document.body.append(dlg);const ov=el('div','um_ov');document.body.append(ov);
let pg='main',returnFocus=null;
const note=()=>{const n=$('#um_note');if(n)n.textContent=['#warn','#note'].map(q=>document.querySelector(q)?.textContent||'').filter(Boolean).join(' ')};
['#warn','#note'].forEach(q=>{const e=document.querySelector(q);if(e)new MutationObserver(note).observe(e,{childList:true,subtree:true,characterData:true})});
/** Opens or refreshes the centred pop-up. p is main, theme, sections or io. */
function modal(p){
const opening=!dlg.open;
if(opening)returnFocus=document.activeElement;
pg=p;
const io=p==='io',sub=p==='theme'||p==='sections'||p==='vis',y=dlg.querySelector('.um-body')?.scrollTop||0;
if(box.parentNode&&dlg.contains(box))hold.append(box);
const T={main:['Settings','Saved on this device'],theme:['Theme','Pick a look or make your own'],sections:['Home sections','Reorder or hide'],vis:['Buttons & features','Show or hide buttons'],io:['Upload / Import','Bring in or back up your library']}[p];
dlg.innerHTML=`<header>${sub?'<button data-pg="main" aria-label="Back">‹</button>':''}<h3 id="um_title">${T[0]}<small>${T[1]}</small></h3><button data-x aria-label="Close">×</button></header><div class="um-body opt">${io?'<p id="um_note" role="status"></p>':options(p)}</div><footer>${sub&&p!=='vis'?`<button data-reset="${p}">Reset ${p}</button>`:'<span></span>'}<button class="main" data-x>Done</button></footer>`;
if(io){$('#um_note').before(box)}
if(opening){
  dlg.show();
  const target=dlg.querySelector('[data-x]')||dlg.querySelector('button');
  if(target)target.focus({preventScroll:true});
}
ov.classList.add('on');
dlg.querySelector('.um-body').scrollTop=y;
if(p==='sections'&&window.Sortable)Sortable.create($('#um_secs'),{handle:'.um-grip',animation:150,onEnd:()=>{put('order',[...$('#um_secs').children].map(e=>e.dataset.k).join(','));look_();modal('sections')}})
}
const refresh=()=>{look_();if(dlg.open)modal(pg);show()};
/** Lists titles as links to their pages. */
const links=a=>a.map(m=>`<div class="rowc"><a href="#t-${list.indexOf(m)}">${esc(m.title)}</a> <small>${m.status} · Ch. ${esc(String(m.read||'–'))}</small></div>`).join('')||'<p>Nothing here yet.</p>';
/** Draws whichever sidebar page the address asks for. */
function show(){const dh=/^#data\/(\w+)$/.exec(location.hash);dp.hidden=!dh;
if(dh){showData(dh[1]);return}
giveBack();
const h=/^#me\/(\w+)$/.exec(location.hash),p=h&&h[1];me.hidden=!p;if(!p){if(box.closest('#me'))hold.append(box);$('#profile').parentNode===me.lastChild&&$('#page').after($('#trends'),$('#profile'));return}
['#lib','#page','#trends'].forEach(s=>$(s).hidden=true);pop.hidden=true;
const rd_=list.reduce((t,m)=>t+(+m.read||0),0),rv_=list.reduce((t,m)=>t+revs(m).length,0);
$('#me_hd').innerHTML=`<div class="mav">${esc(initials())}</div><h2>${esc(get('name','Me'))}</h2><div class="mst">${[[list.length,'Titles'],[rd_.toLocaleString(),'Chapters'],[rv_,'Reviews'],[cols().length,'Collections']].map(([a,b])=>`<div><b>${a}</b><small>${b}</small></div>`).join('')}</div>`;
me.querySelector('aside').innerHTML=TABS2.map(([k,l])=>`<button data-go="${k}" class="mi ${k===p?'on':''}"><span class="um-ri">${MI[k]||''}</span><span>${l}</span></button>`).join('');
const b=$('#me_body'),pr=$('#profile');me.lastChild.append(pr);pr.hidden=p!=='profile';b.innerHTML='';
if(p==='profile')renderProfile();
if(p==='edit')b.innerHTML=`<h2>Edit profile</h2><label>Name <input id="um_name" value="${esc(get('name',''))}" maxlength="30"></label><p>Your initials appear in the circle.</p>`;
if(p==='followed')b.innerHTML='<h2>Followed titles</h2>'+(list.some(m=>m.bm)?links(list.filter(m=>m.bm)):'<p>No bookmarks yet. Tap Select, choose titles, then the bookmark icon.</p>');
if(p==='io'){b.innerHTML='<h2>Upload / Import</h2>';b.append(box)}
if(p==='settings')b.innerHTML=`<h2>Settings</h2><div class="opt">${options()}</div>`+(window.VIS?VIS.panel():'');
if(p==='settings')window.cloudPanel?.(b);
if(p==='reviews')b.innerHTML='<h2>Reviews</h2>'+(list.map((m,i)=>{const r=revs(m);return r.length?`<div class="rowc"><a href="#t-${i}"><b>${esc(m.title)}</b></a>${r.map(x=>`<p>${x.ch!==''?'Ch. '+x.ch+' · ':''}★ ${f1(avg(x))}<br>${esc([x.text,...x.good.map(t=>'✔ '+t),...x.bad.map(t=>'✘ '+t)].filter(Boolean).join(' · '))}</p>`).join('')}</div>`:''}).join('')||'<p>No reviews yet. Open a title to write one.</p>');
if(p==='collections')b.innerHTML='<h2>Collections</h2><button class="main" data-new>New collection</button>'+cols().map((c,i)=>`<div class="rowc"><b>${esc(c.n)}</b> <button data-del="${i}">Delete</button><br><select data-add="${i}"><option value="">Add a title…</option>${list.filter(m=>!c.t.includes(m.title)).map(m=>`<option>${esc(m.title)}</option>`).join('')}</select>${c.t.map(t=>{const m=list.find(x=>x.title===t);return m?`<p><a href="#t-${list.indexOf(m)}">${esc(t)}</a> <button data-rm="${i}" data-t="${esc(t)}" aria-label="Remove">×</button></p>`:''}).join('')}</div>`).join('')}
/** Closes the pop-ups, makes sure the home Title and insights section is visible, opens Insights and scrolls straight to it. */
const openIns=()=>{dlg.close();pop.hidden=true;const h=hidden();if(h.includes('head')){put('hide',h.filter(k=>k!=='head').join(','));look_()}
location.hash='';setTimeout(()=>{insOn=true;draw();goTo('#ins')},60)};
const menu=k=>{if(!pop.hidden&&pop.dataset.k===k){pop.hidden=true;return}pop.dataset.k=k;pop.hidden=false;
if(k==='me')pop.innerHTML=`<div class="who">${esc(get('name','Me'))}</div>`+TABS2.filter(t=>['profile','followed','collections','io'].includes(t[0])).map(([v,l])=>mrow(v,l)).join('');
};
$('#nav .wm').addEventListener('click',e=>{if(location.hash){e.preventDefault();pop.hidden=true;dlg.open&&dlg.close();location.hash=''}},true);
$('#um_me').onclick=()=>menu('me');$('#um_set').onclick=()=>{pop.hidden=true;modal('main')};
document.addEventListener('click',e=>{const t=e.target.closest('button');
if(!e.target.closest('.pop,.um'))pop.hidden=true;if(!t)return;const d=t.dataset;
if(d.go){if(d.go==='io'){pop.hidden=true;modal('io')}else location.hash='me/'+d.go}
if('x'in d)dlg.close();
if(d.pg)modal(d.pg);
if(d.mv){const[k,n]=d.mv.split(':'),o=order(),i=o.indexOf(k);o.splice(i,1);o.splice(i+ +n,0,k);put('order',o.join(','));refresh()}
if(d.eye){const h=hidden();put('hide',(h.includes(d.eye)?h.filter(x=>x!==d.eye):[...h,d.eye]).join(','));refresh()}
if(d.reset){(d.reset==='theme'?['theme','mode','custom']:['order','hide']).forEach(k=>put(k,''));if(d.reset==='theme'){put('theme',DEF);put('mode','dark')}else{put('order','sc,head,folders,filters,sort,list,demo')}refresh()}
if('an'in d||'ins'in d)openIns();
if('dup'in d){dlg.close();pop.hidden=true;setTimeout(()=>window.shelfDup&&window.shelfDup(),50)}
if('alu'in d){dlg.close();pop.hidden=true;setTimeout(()=>window.shelfAlu&&window.shelfAlu(),50)}
if('tr'in d){dlg.close();pop.hidden=true;location.hash='trends'}
if('dt'in d){dlg.close();pop.hidden=true;location.hash='data/insights'}
if(d.gd)location.hash='data/'+d.gd;
if(d.set){const[k,v]=d.set.split(':');if(k==='view')$(`#views [data-v="${v}"]`).click();else put(k,v);if(k==='q')draw();if(k==='showcase')setTimeout(()=>window.renderShowcase&&renderShowcase(),80);if(k==='match'&&window.PGM)PGM.sync();if((k==='match'||k==='anim')&&window.FX)FX.sync();refresh()}
if('new'in d){const n=prompt('Collection name');if(n&&n.trim()){saveCols([...cols(),{n:n.trim(),t:[]}]);show()}}
if(d.del||d.rm){const c=cols();if(d.rm)c[d.rm].t=c[d.rm].t.filter(x=>x!==d.t);else if(confirm('Delete this collection?'))c.splice(d.del,1);saveCols(c);show()}},true);
dlg.addEventListener('change',e=>{const i=e.target.dataset.col;if(i==null)return;const c=get('custom','#0F131A,#161B24,#66e3f5').split(',');c[i]=e.target.value;put('custom',c.join(','));refresh()});
dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
dlg.addEventListener('keydown',e=>{
if(e.key!=='Escape'||!dlg.open)return;
e.preventDefault();e.stopPropagation();dlg.close()
});
dlg.addEventListener('close',()=>{
ov.classList.remove('on');
if(dlg.contains(box))hold.append(box);
show();
const target=returnFocus;returnFocus=null;
if(target&&target.isConnected&&typeof target.focus==='function')
  setTimeout(()=>{try{target.focus({preventScroll:true})}catch(_){target.focus()}},0)
});
me.addEventListener('change',e=>{if(e.target.id==='um_name'){put('name',e.target.value);look_()}if(e.target.dataset.add){const c=cols();c[e.target.dataset.add].t.push(e.target.value);saveCols(c);show()}});
addEventListener('hashchange',()=>{pop.hidden=true;dlg.close();if(/^#data\//.test(location.hash)){insOn=true;dpOn=true}else if(dpOn){insOn=false;dpOn=false}draw();show();if(/^#(trends|profile|me\/|t-)/.test(location.hash))scrollTo(0,0)});
const orig=page;page=function(){orig();if(/^#me\//.test(location.hash))['#lib','#page','#trends'].forEach(s=>$(s).hidden=true);if(/^#data\//.test(location.hash)){$('#lib').hidden=$('#page').hidden=true;$('#trends').hidden=!/^#data\/trends/.test(location.hash)}};
look_();if(/^#data\//.test(location.hash)){insOn=true;dpOn=true}setTimeout(show,800);
})();
