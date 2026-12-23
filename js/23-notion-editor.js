/* Manhwa shelf - Notion-style edit pop-up and title page */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const dlg = $('#dlg'), form = $('#f'), page = $('#page');
  if (!dlg || !form) return;
  const esc_ = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let tt = 0;
  const toast = msg => {
    let t = $('.nx-toast');
    if (!t) { t = document.createElement('div'); t.className = 'nx-toast'; t.setAttribute('role', 'status'); document.body.append(t) }
    t.textContent = msg; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 1500);
  };
  const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
  const num = v => { const n = parseFloat(v); return isFinite(n) ? n : 0 };

  /* ---------------- 1. The edit pop-up, laid out like a Notion page ---------------- */
  let snap = '', touched = false, deleting = false;
  const ser = () => JSON.stringify([...new FormData(form).entries()].map(([k, v]) => [k, typeof v === 'string' ? v : '']));
  const isNew = () => !form.querySelector('#del');
  const dirty = () => touched || ser() !== snap;
  const auto = () => !deleting && !isNew() && dirty() && ($('[name=title]', form)?.value || '').trim() !== '';
  const mkState = () => {
    const s = $('.nx-state', form); if (!s) return;
    const d = dirty(); s.classList.toggle('on', d);
    s.textContent = isNew() ? 'New title' : d ? 'Unsaved · saves when you close' : 'All changes saved';
  };
  const stepper = (inp, step) => {
    const w = document.createElement('div'); w.className = 'nx-num'; inp.replaceWith(w); w.append(inp);
    const mk = (t, d, l) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.setAttribute('aria-label', l);
      b.onclick = () => { let n = Math.max(0, +(num(inp.value) + d).toFixed(2)); const max = num($('[name=total]', form)?.value); if (d > 0 && inp.name === 'read' && max > 0) n = Math.min(n, Math.max(max, num(inp.value))); inp.value = String(n); fire(inp, 'input'); fire(inp, 'change'); inp.focus() };
      return b;
    };
    w.prepend(mk('-', -step, 'One less')); w.append(mk('+', step, 'One more'));
  };
  function progress() {
    const r = num($('[name=read]', form)?.value), t = num($('[name=total]', form)?.value) || num($('[name=latest]', form)?.value);
    const u = $('.nx-prog u', form), s = $('.nx-prog .pc', form); if (!u) return;
    const p = t > 0 ? Math.max(0, Math.min(100, r / t * 100)) : 0;
    u.style.width = p + '%'; s.textContent = t > 0 ? Math.round(p) + '% · ' + r + ' of ' + t : (r ? r + ' read' : 'No chapter count yet');
  }
  function enhance() {
    if ($('.nx-top', form)) return;
    const title = $('[name=title]', form); if (!title) return;
    dlg.classList.add('nx');
    const ic = { status: '◐', rel: '◷', read: '▤', total: 'Σ', link: '↗' };
    const kids = [...form.children];
    const tl = kids.find(k => k.tagName === 'LABEL' && k.contains(title));
    const frame = $('#frame', form), cvp = $('.cvp', form), pic = $('label.addpic', form), picn = $('#picn', form), bar = $('.bar', form), rn = $('#f_rn', form);
    const labels = $$('label', form).filter(l => l !== tl && l !== pic && l.querySelector('[name]') && !l.closest('.cvp'));
    const top = document.createElement('div'); top.className = 'nx-top';
    top.innerHTML = '<span class="crumb"><b>Library</b> / <span class="ct"></span></span><span class="nx-state"></span><button type="button" class="nx-x" aria-label="Close" title="Close">×</button>';
    const body = document.createElement('div'); body.className = 'nx-body';
    const side = document.createElement('div'); side.className = 'nx-side';
    const main = document.createElement('div'); main.className = 'nx-main';
    const props = document.createElement('div'); props.className = 'nx-props';
    if (frame) side.append(frame);
    if (pic) side.append(pic); if (picn) side.append(picn);
    if (cvp) { const d = document.createElement('details'); d.className = 'nx-cs'; d.innerHTML = '<summary>Cover settings</summary>'; d.append(cvp); side.append(d) }
    if (tl) { tl.classList.add('nx-title'); main.append(tl) }
    const h = document.createElement('div'); h.className = 'nx-h'; h.textContent = 'Properties'; main.append(h);
    labels.forEach(l => { const n = $('[name]', l).name; if (ic[n]) l.dataset.ic = ic[n]; props.append(l) });
    $$('.two', form).forEach(t => t.remove());
    main.append(props);
    const pr = document.createElement('div'); pr.className = 'nx-prog';
    pr.innerHTML = '<i><u></u></i><div><span class="pc"></span><span><button type="button" data-q="one">+1 chapter</button> <button type="button" data-q="up">Mark caught up</button></span></div>';
    main.append(pr); if (rn) main.append(rn);
    body.append(side, main);
    form.prepend(top, body);
    if (bar) {
      form.append(bar);
      const ok = $('[value=save]', bar), no = $('[value=x]', bar);
      if (ok) ok.innerHTML = (isNew() ? 'Add title' : 'Done') + '<span class="nx-kbd"><kbd>Ctrl</kbd> <kbd>↵</kbd></span>';
      if (no) no.textContent = isNew() ? 'Cancel' : 'Discard changes';
    }
    ['read', 'total'].forEach(n => { const i = $('[name=' + n + ']', form); if (i) stepper(i, 1) });
    const st = $('[name=status]', form); if (st) st.dataset.v = st.value;
    $('.ct', top).textContent = title.value || 'New title';
    snap = ''; touched = false; deleting = false;
    setTimeout(() => { snap = ser(); mkState(); progress() }, 160);
    mkState(); progress();
  }
  new MutationObserver(() => { if (!$('.nx-top', form)) enhance() }).observe(form, { childList: true });
  new MutationObserver(() => {
    if (dlg.open) { touched = false; deleting = false; snap = ''; setTimeout(() => { snap = ser(); mkState() }, 200); if (!$('.nx-top', form)) enhance() }
  }).observe(dlg, { attributes: true, attributeFilter: ['open'] });
  const upd = e => {
    if (e.target.name === 'title') { const c = $('.nx-top .ct', form); if (c) c.textContent = e.target.value || 'Untitled' }
    if (e.target.name === 'status') e.target.dataset.v = e.target.value;
    if (e.type === 'change' || e.type === 'input') touched = touched || (e.target.name && e.target.type !== 'range' ? ser() !== snap : true);
    progress(); mkState();
  };
  form.addEventListener('input', upd);
  form.addEventListener('change', upd);
  form.addEventListener('click', e => {
    const q = e.target.closest('[data-q]');
    if (q) {
      const r = $('[name=read]', form), t = $('[name=total]', form), l = $('[name=latest]', form);
      if (q.dataset.q === 'one') { const n = num(r.value) + 1, max = num(t && t.value); r.value = String(max > 0 ? Math.min(n, Math.max(max, num(r.value))) : n) }
      else { const goal = num(l && l.value) || num(t && t.value); if (goal) r.value = String(goal); else { toast('Set the total chapters first'); return } }
      fire(r, 'input'); fire(r, 'change'); return;
    }
    if (e.target.closest('.nx-x')) { e.preventDefault(); dlg.close() }
    if (e.target.id === 'del' && e.target.dataset.sure) deleting = true;
  }, true);
  /* closing the page saves it, like Notion; Discard changes throws edits away */
  const oc = dlg.close;
  dlg.close = function (v) { if (v === undefined && dlg.classList.contains('nx') && auto()) v = 'save'; return oc.call(this, v) };
  dlg.addEventListener('cancel', () => { if (dlg.classList.contains('nx') && auto()) dlg.returnValue = 'save' });
  form.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); const b = $('.bar [value=save]', form); if (b) form.requestSubmit(b) }
  });

  /* ---------------- 2. Title page: click the name to rename, steppers on numbers ---------------- */
  const cur = () => +location.hash.slice(3);
  const touch = (m, k) => { m.updated = Date.now(); if (k === 'read') m.readAt = m.updated };
  function enhancePage() {
    if (!page || page.hidden) return;
    const h2 = $('.hd h2', page);
    if (h2 && !h2.dataset.nxt) { h2.dataset.nxt = '1'; h2.title = 'Click to rename' }
    $$('.props label', page).forEach(l => {
      if (l.dataset.nx) return;
      const i = $('input[type=number][data-f]', l); if (!i) return; l.dataset.nx = '1';
      const w = document.createElement('div'); w.className = 'nx-pnum'; i.replaceWith(w); w.append(i);
      const mk = (t, d) => {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.setAttribute('aria-label', d < 0 ? 'One less' : 'One more');
        b.onclick = () => { let n = Math.max(0, +(num(i.value) + d).toFixed(2)); const max = num(list[cur()]?.total); if (d > 0 && i.dataset.f === 'read' && max > 0) n = Math.min(n, Math.max(max, num(i.value))); i.value = String(n); fire(i, 'change') };
        return b;
      };
      w.prepend(mk('-', -1)); w.append(mk('+', 1));
    });
  }
  if (page) new MutationObserver(() => {
    if (!$('.hd h2[data-nxt]', page) || $('.props label:not([data-nx]) input[type=number]', page)) enhancePage();
  }).observe(page, { childList: true, subtree: true });
  if (page) page.addEventListener('click', e => {
    const h2 = e.target.closest('.hd h2[data-nxt]'); if (!h2 || $('input', h2)) return;
    const m = list[cur()]; if (!m) return;
    const old = m.title, inp = document.createElement('input'); inp.className = 'nx-tin'; inp.value = old; inp.maxLength = 200;
    inp.setAttribute('aria-label', 'Title');
    h2.textContent = ''; h2.append(inp); inp.focus(); inp.select();
    let done = false;
    const end = ok => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (ok && v && v !== old) { m.title = v; touch(m); save(); toast('Renamed'); h2.textContent = m.title }
      else { h2.textContent = old }
    };
    inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); end(true) } else if (ev.key === 'Escape') { ev.stopPropagation(); end(false) } };
    inp.onblur = () => end(true);
  }, true);
  if (page) page.addEventListener('change', e => { if (e.target.dataset && e.target.dataset.f) setTimeout(() => toast('Saved'), 60) }, false);
  addEventListener('keydown', e => {
    if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    if ((e.key === 'e' || e.key === 'E') && location.hash.startsWith('#t-') && list[cur()]) { e.preventDefault(); open_(cur()) }
  });

  /* ---------------- 3. Main page: quick buttons and a right-click menu on every card ---------------- */
  const act = {
    plus: (m, d) => { let n = Math.max(0, num(m.read) + d); if (d > 0 && num(m.total) > 0) n = Math.min(n, Math.max(num(m.total), num(m.read))); m.read = n; touch(m, 'read') },
    up: m => { const g = num(m.latest) || num(m.total); if (g) { m.read = g; touch(m, 'read') } },
    status: (m, s) => { m.status = s; m.doneAt = s === 'Completed' ? (m.read !== '' ? m.read : m.total) : ''; touch(m) }
  };
  const menu = { el: null, close() { if (this.el) { this.el.remove(); this.el = null } } };
  function openMenu(i, x, y) {
    const m = list[i]; if (!m) return; menu.close();
    const el = document.createElement('div'); el.className = 'nx-menu'; el.setAttribute('role', 'menu');
    const it = (ic, t, a, extra = '', cls = '') => `<button type="button" role="menuitem" data-a="${a}" class="${cls}"><i>${ic}</i>${t}${extra ? `<span>${extra}</span>` : ''}</button>`;
    el.innerHTML = it('↗', 'Open page', 'open') + it('✎', 'Edit…', 'edit', 'E') + '<hr>' +
      it('-', 'Remove a chapter', 'm1') +
      it('⏭️', 'Mark caught up', 'up') + '<hr><h6>Status</h6>' +
      TABS.map(s => it(s === m.status ? '●' : '○', esc_(s), 's:' + s)).join('') + '<hr>' +
      it('⧉', 'Duplicate', 'dup') + (m.link ? it('🔗', 'Open reading link', 'link') : '');
    document.body.append(el); menu.el = el;
    const r = el.getBoundingClientRect();
    /* Context menus must stay inside the visible viewport when Safari's
       keyboard or browser chrome reduces/pans the visual viewport. */
    const vv = window.visualViewport;
    const vl = vv ? vv.offsetLeft : 0, vt = vv ? vv.offsetTop : 0;
    const vw = vv ? vv.width : innerWidth, vh = vv ? vv.height : innerHeight;
    el.style.left = Math.max(vl + 8, Math.min(x, vl + vw - r.width - 8)) + 'px';
    el.style.top = Math.max(vt + 8, Math.min(y, vt + vh - r.height - 8)) + 'px';
    el.onclick = ev => {
      const b = ev.target.closest('[data-a]'); if (!b) return;
      const a = b.dataset.a; menu.close();
      if (a === 'open') { location.hash = 't-' + i; scrollTo(0, 0); return }
      if (a === 'edit') { open_(i); return }
      if (a === 'link') { window.open(m.link, '_blank', 'noopener'); return }
      if (a === 'dup') { const c = clean({ ...JSON.parse(JSON.stringify(m)), title: m.title + ' (copy)', added: Date.now(), updated: Date.now() }); list.splice(i + 1, 0, c); save(); toast('Duplicated'); return }
      if (a === 'm1') act.plus(m, -1); else if (a === 'up') act.up(m);
      else if (a.startsWith('s:')) act.status(m, a.slice(2));
      save(); toast('Updated');
    };
    (el.querySelector('button') || el).focus && el.querySelector('button').focus();
  }
  addEventListener('pointerdown', e => { if (menu.el && !menu.el.contains(e.target)) menu.close() }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') menu.close() }, true);
  addEventListener('scroll', () => menu.close(), true);
  const list_ = $('#list');
  if (list_) {
    list_.addEventListener('contextmenu', e => {
      const c = e.target.closest('[data-open]'); if (!c || c.classList.contains('pick')) return;
      e.preventDefault(); openMenu(+c.dataset.open, e.clientX, e.clientY);
    });
    list_.addEventListener('click', e => {
      const b = e.target.closest('.nx-q button'); if (!b) return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      const c = b.closest('[data-open]'), i = +c.dataset.open, m = list[i];
      if (b.dataset.k === 'more') { const r = b.getBoundingClientRect(); openMenu(i, r.left, r.bottom + 4) }
    }, true);
    const decorate = () => {
      $$('#list article[data-open]').forEach(a => {
        if (a.querySelector('.nx-q') || a.classList.contains('pick')) return;
        const q = document.createElement('div'); q.className = 'nx-q';
        q.innerHTML = '<button type="button" data-k="more" title="More actions" aria-label="More actions">⋯</button>';
        a.append(q);
      });
    };
    new MutationObserver(decorate).observe(list_, { childList: true });
    decorate();
  }


  const NX_KEY='shelf.dev.customizer.v1';
  const NX_DEFAULT={width:1180,card:160,gap:14,rowGap:24,density:'comfortable',radius:8,font:100,pageGap:18,coverZoom:100,coverBrightness:100,coverSaturation:100,coverContrast:100,coverPosition:50,border:35,shadow:55,navScale:100,titleScale:100,titleLines:2,titleWeight:600,titleSpacing:0,titleLineHeight:125,hoverLift:4,coverFit:'cover',coverRatio:'hybrid',showBadges:true,showChapters:true,showTitle:true,pageWidth:1180,pageAside:300,pageColumnGap:16,pageCoverWidth:112,pageSectionGap:12,pageLayout:'columns'};
  const NX_LIBRARY_KEYS=['width','card','gap','rowGap','density','radius','font','pageGap','coverZoom','coverBrightness','coverSaturation','coverContrast','coverPosition','border','shadow','navScale','titleScale','titleLines','titleWeight','titleSpacing','titleLineHeight','hoverLift','coverFit','coverRatio','showBadges','showChapters','showTitle'];
  const NX_PAGE_KEYS=['pageWidth','pageAside','pageColumnGap','pageCoverWidth','pageSectionGap','pageLayout'];
  const nxClamp=(v,min,max,fallback)=>Math.max(min,Math.min(max,Number.isFinite(Number(v))?Number(v):fallback));
  const nxRead=()=>{try{const v=JSON.parse(localStorage.getItem(NX_KEY)||'{}');return {...NX_DEFAULT,...v,
    width:nxClamp(v.width,760,1800,NX_DEFAULT.width),card:nxClamp(v.card,100,280,NX_DEFAULT.card),gap:nxClamp(v.gap,4,36,NX_DEFAULT.gap),rowGap:nxClamp(v.rowGap,8,48,NX_DEFAULT.rowGap),pageGap:nxClamp(v.pageGap,0,48,NX_DEFAULT.pageGap),radius:nxClamp(v.radius,0,24,NX_DEFAULT.radius),
    font:nxClamp(v.font,85,125,NX_DEFAULT.font),coverZoom:nxClamp(v.coverZoom,85,140,NX_DEFAULT.coverZoom),coverBrightness:nxClamp(v.coverBrightness,60,140,NX_DEFAULT.coverBrightness),coverSaturation:nxClamp(v.coverSaturation,0,160,NX_DEFAULT.coverSaturation),coverContrast:nxClamp(v.coverContrast,70,140,NX_DEFAULT.coverContrast),coverPosition:nxClamp(v.coverPosition,0,100,NX_DEFAULT.coverPosition),
    border:nxClamp(v.border,0,100,NX_DEFAULT.border),shadow:nxClamp(v.shadow,0,100,NX_DEFAULT.shadow),navScale:nxClamp(v.navScale,85,125,NX_DEFAULT.navScale),titleScale:nxClamp(v.titleScale,85,130,NX_DEFAULT.titleScale),titleLines:[1,2,3,4].includes(Number(v.titleLines))?Number(v.titleLines):2,
    titleWeight:nxClamp(v.titleWeight,400,800,NX_DEFAULT.titleWeight),titleSpacing:nxClamp(v.titleSpacing,-0.04,0.12,NX_DEFAULT.titleSpacing),titleLineHeight:nxClamp(v.titleLineHeight,100,160,NX_DEFAULT.titleLineHeight),hoverLift:nxClamp(v.hoverLift,0,12,NX_DEFAULT.hoverLift),
    coverFit:['cover','contain'].includes(v.coverFit)?v.coverFit:'cover',coverRatio:['portrait','hybrid','landscape'].includes(v.coverRatio)?v.coverRatio:'hybrid',showBadges:v.showBadges!==false,showChapters:v.showChapters!==false,showTitle:v.showTitle!==false,density:['compact','comfortable','spacious'].includes(v.density)?v.density:NX_DEFAULT.density,
    pageWidth:nxClamp(v.pageWidth,760,1800,NX_DEFAULT.pageWidth),pageAside:nxClamp(v.pageAside,220,440,NX_DEFAULT.pageAside),pageColumnGap:nxClamp(v.pageColumnGap,4,40,NX_DEFAULT.pageColumnGap),pageCoverWidth:nxClamp(v.pageCoverWidth,72,240,NX_DEFAULT.pageCoverWidth),pageSectionGap:nxClamp(v.pageSectionGap,4,32,NX_DEFAULT.pageSectionGap),pageLayout:['columns','stacked'].includes(v.pageLayout)?v.pageLayout:NX_DEFAULT.pageLayout
  }}catch(_){return {...NX_DEFAULT}}};
  let nxCfg=nxRead(),nxReturnFocus=null;
  const nxSave=()=>{try{localStorage.setItem(NX_KEY,JSON.stringify(nxCfg))}catch(_){}};
  const nxUnits={width:'px',card:'px',gap:'px',rowGap:'px',pageGap:'px',pageWidth:'px',pageAside:'px',pageColumnGap:'px',pageCoverWidth:'px',pageSectionGap:'px',radius:'px',font:'%',titleScale:'%',coverZoom:'%',coverBrightness:'%',coverSaturation:'%',coverContrast:'%',coverPosition:'%',border:'%',shadow:'%',navScale:'%',titleWeight:'',titleSpacing:'em',titleLineHeight:'%',hoverLift:'px'};
  const nxFormat=(key,value)=>{const n=Number(value);return (key==='titleSpacing'?n.toFixed(2):String(n))+(nxUnits[key]||'')};
  function nxApply(){
    const r=document.documentElement;
    const vars=[
      ['--nx-content-width',nxCfg.width+'px'],['--nx-card-min',nxCfg.card+'px'],['--nx-card-gap',nxCfg.gap+'px'],['--nx-row-gap',nxCfg.rowGap+'px'],['--nx-radius',nxCfg.radius+'px'],['--nx-font-scale',nxCfg.font/100],
      ['--nx-page-gap',nxCfg.pageGap+'px'],['--nx-cover-zoom',nxCfg.coverZoom/100],['--nx-cover-brightness',nxCfg.coverBrightness+'%'],['--nx-cover-saturation',nxCfg.coverSaturation+'%'],['--nx-cover-contrast',nxCfg.coverContrast+'%'],['--nx-cover-position',nxCfg.coverPosition+'%'],
      ['--nx-border-opacity',nxCfg.border+'%'],['--nx-shadow-strength',nxCfg.shadow+'%'],['--nx-page-width',nxCfg.pageWidth+'px'],['--nx-page-aside-width',nxCfg.pageAside+'px'],['--nx-page-column-gap',nxCfg.pageColumnGap+'px'],['--nx-page-cover-width',nxCfg.pageCoverWidth+'px'],['--nx-page-section-gap',nxCfg.pageSectionGap+'px'],['--nx-nav-font',(13*nxCfg.navScale/100)+'px'],['--nx-title-scale',nxCfg.titleScale/100],['--nx-title-lines',nxCfg.titleLines],['--nx-title-weight',nxCfg.titleWeight],['--nx-title-spacing',nxCfg.titleSpacing+'em'],['--nx-title-line-height',nxCfg.titleLineHeight/100],['--nx-hover-lift',nxCfg.hoverLift+'px']
    ];
    vars.forEach(([k,val])=>r.style.setProperty(k,val));
    const page=$('#page'),titlePage=/^#t-\d+$/.test(location.hash);
    r.style.setProperty('--nx-content-width',(titlePage?nxCfg.pageWidth:nxCfg.width)+'px');
    r.style.setProperty('--nx-grid-template','repeat(auto-fill,minmax(var(--nx-card-min),1fr))');
    r.style.setProperty('--nx-cover-ratio',({portrait:'257/362',hybrid:'5/6',landscape:'4/3'})[nxCfg.coverRatio]);
    r.dataset.nxDensity=nxCfg.density;r.dataset.nxCoverFit=nxCfg.coverFit;if(page)page.dataset.nxPageLayout=nxCfg.pageLayout;r.dataset.nxShowBadges=String(nxCfg.showBadges);r.dataset.nxShowChapters=String(nxCfg.showChapters);r.dataset.nxShowTitle=String(nxCfg.showTitle);
  }
  const nxOnTitlePage=()=>/^#t-\d+$/.test(location.hash);
  function nxDraw(){
    const host=$('#nx_c_content');if(!host)return;
    if(nxOnTitlePage()){
      const ranges=[['pageWidth','Page content width',760,1800,20],['pageAside','Sidebar width',220,440,10],['pageColumnGap','Column spacing',4,40,1],['pageCoverWidth','Cover width',72,240,4],['pageSectionGap','Section spacing',4,32,1]];
      const slider=r=>'<label class="nx-c-control"><span>'+r[1]+'</span><output>'+nxFormat(r[0],nxCfg[r[0]])+'</output><input type="range" data-nx-value="'+r[0]+'" min="'+r[2]+'" max="'+r[3]+'" step="'+r[4]+'" value="'+nxCfg[r[0]]+'"></label>';
      const tiles=(key,items)=>'<div class="nx-c-options" role="group" aria-label="'+key+'">'+items.map(([v,l])=>'<button type="button" data-nx-choice="'+key+'" data-nx-option="'+v+'" aria-pressed="'+(nxCfg[key]===v)+'">'+l+'</button>').join('')+'</div>';
      host.innerHTML='<section class="nx-c-group"><h3>Title Page</h3><div class="nx-c-range-grid">'+ranges.map(slider).join('')+'</div><b class="nx-c-subhead">Page layout</b>'+tiles('pageLayout',[['columns','Content + sidebar'],['stacked','Stacked']])+'</section><section class="nx-c-group"><button type="button" data-nx-action="page-layout">Edit page blocks</button></section>';
      nxApply();return;
    }
    const ranges=[
      ['width','Content width',760,1800,20],['card','Minimum cover width',100,280,1],['gap','Column spacing',4,36,1],['rowGap','Row spacing',8,48,1],['pageGap','Section spacing',0,48,1],
      ['radius','Cover corner rounding',0,24,1],['font','Interface text scale',85,125,1],['titleScale','Card title size',85,130,1],['titleWeight','Title weight',400,800,100],['titleSpacing','Title letter spacing',-0.04,0.12,0.01],['titleLineHeight','Title line height',100,160,1],
      ['coverZoom','Cover zoom',85,140,1],['coverBrightness','Cover brightness',60,140,1],['coverSaturation','Cover saturation',0,160,1],['coverContrast','Cover contrast',70,140,1],['coverPosition','Cover vertical position',0,100,1],['border','Border strength',0,100,1],['shadow','Shadow depth',0,100,1],
      ['hoverLift','Hover lift',0,12,1],['navScale','Navigation scale',85,125,1]
    ];
    const slider=r=>'<label class="nx-c-control"><span>'+r[1]+'</span><output>'+nxFormat(r[0],nxCfg[r[0]])+'</output><input type="range" data-nx-value="'+r[0]+'" min="'+r[2]+'" max="'+r[3]+'" step="'+r[4]+'" value="'+nxCfg[r[0]]+'"></label>';
    const tiles=(key,items)=>'<div class="nx-c-options" role="group" aria-label="'+key+'">'+items.map(([v,l])=>'<button type="button" data-nx-choice="'+key+'" data-nx-option="'+v+'" aria-pressed="'+(nxCfg[key]===v)+'">'+l+'</button>').join('')+'</div>';
    const toggle=(key,label)=>'<label><input type="checkbox" data-nx-toggle="'+key+'" '+(nxCfg[key]?'checked':'')+'>'+label+'</label>';
    host.innerHTML='<section class="nx-c-group"><h3>Library</h3><div class="nx-c-range-grid">'+ranges.slice(0,5).map(slider).join('')+'</div></section>'+
      '<section class="nx-c-group"><h3>Cards &amp; titles</h3><div class="nx-c-range-grid">'+ranges.slice(5,11).map(slider).join('')+'</div><label class="nx-c-select">Title lines <select data-nx-select="titleLines">'+[1,2,3,4].map(n=>'<option value="'+n+'" '+(nxCfg.titleLines===n?'selected':'')+'>'+n+'</option>').join('')+'</select></label></section>'+
      '<section class="nx-c-group"><h3>Cover appearance</h3><div class="nx-c-range-grid">'+ranges.slice(11,18).map(slider).join('')+'</div><b class="nx-c-subhead">Shape</b>'+tiles('coverRatio',[['portrait','Portrait'],['hybrid','Hybrid'],['landscape','Landscape']])+'<b class="nx-c-subhead">Image fit</b>'+tiles('coverFit',[['cover','Fill'],['contain','Fit']])+'</section>'+
      '<section class="nx-c-group"><h3>Interaction &amp; details</h3><div class="nx-c-range-grid">'+slider(ranges[18])+slider(ranges[19])+'</div><div class="nx-c-switches">'+toggle('showTitle','Titles')+toggle('showBadges','Badges')+toggle('showChapters','Chapter details')+'</div></section>'+
      '<section class="nx-c-group nx-c-density"><h3>Density</h3>'+tiles('density',[['compact','Compact'],['comfortable','Comfortable'],['spacious','Spacious']])+'</section>';
    nxApply();
  }
  function nxOpen(){
    let p=$('#nx_customizer');
    if(!p){
      p=document.createElement('dialog');p.id='nx_customizer';
      p.setAttribute('aria-label','Customise workspace');
      p.innerHTML='<header class="nx-c-head"><h3 id="nx_c_title">Workspace<small>Customise your Library and Title Page</small></h3><button type="button" data-nx-close aria-label="Close">×</button></header><div id="nx_c_content" class="nx-c-content"></div><footer class="nx-c-foot"><button type="button" data-nx-reset>Reset</button><button type="button" class="main" data-nx-close>Done</button></footer>';
      document.body.append(p);
      p.addEventListener('click',e=>{
        if(e.target.closest('[data-nx-close]')){nxClose();return}
        const choice=e.target.closest('[data-nx-choice]');
        if(choice){nxCfg[choice.dataset.nxChoice]=choice.dataset.nxOption;nxSave();nxDraw();return}
        if(e.target.closest('[data-nx-reset]')){const keys=nxOnTitlePage()?NX_PAGE_KEYS:NX_LIBRARY_KEYS;keys.forEach(k=>nxCfg[k]=NX_DEFAULT[k]);nxSave();nxApply();nxDraw();toast(nxOnTitlePage()?'Title Page reset':'Library reset');return}
        if(e.target.closest('[data-nx-action="page-layout"]')){if(window.STUDIO&&typeof window.STUDIO.openLayout==='function')window.STUDIO.openLayout();else toast('Page layout editor is unavailable');return}
      });
      p.addEventListener('input',e=>{
        const i=e.target;
        if(i.matches('[data-nx-value]')){
          const k=i.dataset.nxValue;nxCfg[k]=Number(i.value);
          const o=i.parentElement.querySelector('output');
          if(o)o.textContent=nxFormat(k,i.value);
          nxSave();nxApply();return;
        }
        if(i.matches('[data-nx-toggle]')){nxCfg[i.dataset.nxToggle]=i.checked;nxSave();nxApply();return}
        if(i.matches('[data-nx-select]')){nxCfg[i.dataset.nxSelect]=Number(i.value);nxSave();nxApply()}
      });
      p.addEventListener('change',e=>{const i=e.target;if(i.matches('[data-nx-select]')){nxCfg[i.dataset.nxSelect]=Number(i.value);nxSave();nxApply()}});
      p.addEventListener('keydown',e=>{
        if(e.key==='Escape'){e.preventDefault();nxClose();return}
        if(e.key!=='Tab')return;
        const focusable=$$('button:not(:disabled),input:not(:disabled),select:not(:disabled)',p).filter(el=>!el.hidden&&el.getClientRects().length);
        if(!focusable.length){e.preventDefault();return}
        const first=focusable[0],last=focusable[focusable.length-1];
        if(e.shiftKey&&(document.activeElement===first||!p.contains(document.activeElement))){e.preventDefault();last.focus()}
        else if(!e.shiftKey&&(document.activeElement===last||!p.contains(document.activeElement))){e.preventDefault();first.focus()}
      });
    }
    nxReturnFocus=document.activeElement;
    if(!p.open)p.show();
    nxDraw();
    $('button[data-nx-close]',p).focus({preventScroll:true});
  }
  function nxClose(){const p=$('#nx_customizer');if(p&&p.open)p.close();if(nxReturnFocus&&nxReturnFocus.isConnected)nxReturnFocus.focus({preventScroll:true});else $('#nx_customize')?.focus({preventScroll:true});nxReturnFocus=null}
  const nxButton=document.createElement('button');nxButton.id='nx_customize';nxButton.type='button';nxButton.innerHTML='<span aria-hidden="true">✎</span><span>Customise</span>';nxButton.setAttribute('aria-label','Customise workspace layout and appearance');nxButton.title='Customise workspace (Ctrl/⌘ + Shift + E)';nxButton.onclick=nxOpen;document.body.append(nxButton);
  nxApply();addEventListener('hashchange',()=>{nxApply();if($('#nx_customizer')?.open)nxDraw()});
  addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='e'&&!e.target.closest('input,textarea,select,[contenteditable]')){e.preventDefault();nxOpen()}});
  /* ---------------- 4. Command palette: Ctrl/⌘ + K ---------------- */

  let K = null, ki = 0, items = [];
  const actions = [
    ['+', 'Add a title', '#add'], ['✎', 'Customise workspace', '#nx_customize'], ['⚙', 'Settings', '#um_set'], ['☑', 'Select titles', '#sel_b'], ['⟳', 'Sync now', '#sync_b'],
    ['⌂', 'Go to Library', '[data-nav=lib]'], ['▥', 'Go to Analytics', '[data-nav=an]'], ['↗', 'Go to Trends', '[data-nav=trends]'], ['☺', 'Go to Profile', '[data-nav=profile]']
  ];
  function paintK() {
    const q = $('input', K).value.trim().toLowerCase();
    const ts = (window.list || list).map((m, i) => ({ m, i })).filter(x => !q || x.m.title.toLowerCase().includes(q)).slice(0, q ? 8 : 5);
    const as = actions.filter(a => (!q || a[1].toLowerCase().includes(q)) && $(a[2]));
    items = [...ts.map(x => ({ t: 'title', ...x })), ...as.map(a => ({ t: 'act', a }))];
    ki = Math.min(ki, Math.max(0, items.length - 1));
    const res = $('.res', K); let h = '', n = 0;
    if (ts.length) { h += '<h6>' + (q ? 'Titles' : 'Recent titles') + '</h6>'; ts.forEach(x => { h += `<button type="button" data-n="${n++}"><i>▤</i>${esc_(x.m.title)}<small>${esc_(x.m.status)} · Ch. ${esc_(x.m.read || 0)}</small></button>` }) }
    if (as.length) { h += '<h6>Actions</h6>'; as.forEach(a => { h += `<button type="button" data-n="${n++}"><i>${a[0]}</i>${a[1]}</button>` }) }
    res.innerHTML = h || '<p>Nothing matches.</p>';
    $$('button', res).forEach((b, j) => b.classList.toggle('sel', j === ki));
    const s = $('button.sel', res); s && s.scrollIntoView({ block: 'nearest' });
  }
  function runK(j) {
    const it = items[j]; if (!it) return; closeK();
    if (it.t === 'title') { location.hash = 't-' + it.i; scrollTo(0, 0) } else { const el = $(it.a[2]); el && el.click() }
  }
  function openK() {
    if (document.querySelector('dialog[open]')) return;
    if (!K) {
      K = document.createElement('div'); K.id = 'nx_k'; K.hidden = true;
      K.innerHTML = '<div class="box" role="dialog" aria-label="Quick find"><input type="search" placeholder="Jump to a title or run an action…" aria-label="Quick find" autocomplete="off"><div class="res"></div></div>';
      document.body.append(K);
      K.addEventListener('pointerdown', e => { if (e.target === K) closeK() });
      $('input', K).addEventListener('input', () => { ki = 0; paintK() });
      $('input', K).addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); ki = Math.min(items.length - 1, ki + 1); paintK() }
        else if (e.key === 'ArrowUp') { e.preventDefault(); ki = Math.max(0, ki - 1); paintK() }
        else if (e.key === 'Enter') { e.preventDefault(); runK(ki) }
        else if (e.key === 'Escape') { e.preventDefault(); closeK() }
      });
      $('.res', K).addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (b) runK(+b.dataset.n) });
    }
    K.hidden = false; $('input', K).value = ''; ki = 0; paintK(); $('input', K).focus();
  }
  const closeK = () => { if (K) K.hidden = true };
  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); K && !K.hidden ? closeK() : openK() }
  }, true);
  window.nxQuickFind = openK;
})();
