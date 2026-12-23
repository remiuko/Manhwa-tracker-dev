/* Manhwa shelf - Page background and effect follow the selected showcase image */
/* Match showcase: the page background, and the chosen effect, follow the image selected in the showcase */
const PGM=(() => {
  const css=document.createElement('style'),sty=document.createElement('style'),L=document.createElement('div');
  css.id='pgm_base';
  css.textContent=`#pgbg{position:fixed;inset:0;z-index:-1;pointer-events:none;display:none;transition:--color-primary .8s,--color-secondary .8s,--color-accent .8s,--color-highlight .8s,--bg-base .8s}
html.pgm #pgbg{display:block}
#pgbg::after{content:"";position:absolute;inset:0;pointer-events:none;background:rgba(0,0,0,.1)}
html.pgm body{background:transparent!important}
html.pgm #nav{background:color-mix(in srgb,var(--bg) 72%,transparent)!important;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px)}
html.pgm .main{background:transparent!important}
/* merge: with Match showcase on, the showcase has no backdrop of its own; the page background shows straight through it */
html.pgm .scbg,html.pgm .scbg.sctb{background:none!important;background-color:transparent!important}
html.pgm .scbg::before{display:none!important}
html.pgm .scbg>i,html.pgm .scbg>.wisp{display:none!important}
html.pgm .scs{background:transparent!important;border-color:transparent!important;box-shadow:none!important}
html.pgm .scbg::after{background:linear-gradient(180deg,rgba(0,0,0,.26),rgba(0,0,0,0))!important}
.um-hint{margin:6px 0 10px;font-size:12px;color:var(--t2)}
html.pgm{accent-color:var(--acc)}
html.pgm ::selection{background:color-mix(in srgb,var(--acc) 40%,transparent)}
html.pgm :focus-visible{outline:2px solid var(--acc)!important;outline-offset:2px}
html.pgm input,html.pgm textarea{caret-color:var(--acc)}
html.pgm #add,html.pgm .main2,html.pgm .pick.on .ck,html.pgm .sx .reviewbox .ract button.post{background:var(--acc2)!important;border-color:var(--acc2)!important;color:var(--acc2-on)!important}
html.pgm #add:hover{background:color-mix(in srgb,var(--acc2) 82%,#fff)!important;color:var(--acc2-on)!important}
html.pgm .seg button[aria-pressed=true]{background:color-mix(in srgb,var(--acc) 18%,transparent)!important;color:var(--acc)!important;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--acc) 50%,transparent)!important}
html.pgm #tabs button[aria-pressed=true]:not(.rt){background:var(--sec-act)!important;color:var(--sec-act-on)!important;box-shadow:inset 0 0 0 1px var(--sec-line)!important}
html.pgm .sctabs button[aria-pressed="true"]{border-color:var(--acc);color:var(--acc)}
html.pgm .nums>div,html.pgm .ins>div{background:var(--sec-card)!important;border-color:var(--sec-line)!important}
html.pgm .nums span,html.pgm .ins h3{color:var(--sec-text)!important}
html.pgm .tile{background:color-mix(in srgb,var(--acc2) 22%,transparent)!important;color:var(--acc)!important}
html.pgm .lnk{color:var(--acc)}
@media (prefers-reduced-motion:reduce){#pgbg[data-t="4"],#pgbg[data-t="5"]{animation:none!important}}`;
  sty.id='pgm_vars';
  L.id='pgbg';
  L.className='sctb';
  L.setAttribute('aria-hidden','true');
  document.head.append(css,sty);
  document.body.prepend(L);
  /* retire the old fixed sunset page background: anyone who had it selected goes back to theme colours */
  try { if(localStorage.getItem('shelf.dev.ui.match')==='fs') localStorage.setItem('shelf.dev.ui.match','off') } catch(_) { }
  const mode=() => { try { return localStorage.getItem('shelf.dev.ui.match')||'off' } catch(_) { return 'off' } },
    on=() => mode()==='on';
  const tokens=() => {
    if(typeof SCP!=='undefined'&&SCP.tok) return SCP.tok;
    try { const q=JSON.parse(localStorage.getItem('shelf.sc.last')); if(q&&q.primary) return scTokens(q) } catch(_) { }
    return null
  };
  function sync() {
    const T=tokens(),act=on()&&!!T,root=document.documentElement;
    root.classList.toggle('pgm',act);
    if(!act) { sty.textContent=''; return }
    for(const k in T) L.style.setProperty(k,T[k]);
    L.dataset.t=String(typeof SCP!=='undefined'? SCP.tpl:3);
    const b=T['--bg-base'],pr=T['--color-primary'],se=T['--color-secondary'],ac=T['--color-accent'],hi=T['--color-highlight'],
      cr=(x,y) => typeof scCr==='function'? scCr(x,y):4.5,
      txt=c => cr(c,'#ffffff')>=cr(c,'#1a1c22')? '#ffffff':'#1a1c22',
      ensure=(c,bg,min) => { let x=c; for(let i=0;i<10&&cr(x,bg)<min;i++) x=scMix(x,'#ffffff',.15); return x },
      surf=scMix(b,pr,.14),line=scMix(b,pr,.3),card=scMix(surf,se,.28),tabBg=scMix(surf,se,.55),fill=ensure(ac,b,3),
      t2=scMix('#e2e8f0',b,.22),t3=scMix('#cbd5e1',b,.36),
      v={ '--bg': b,'--surf': surf,'--well': scMix(b,'#000000',.25),'--line': line,'--ln': line,'--acc': ensure(hi,surf,4.5),'--acc2': fill,'--acc2-on': txt(fill),'--sec-card': card,'--sec-line': scMix(line,se,.55),'--sec-text': ensure(scMix(se,'#ffffff',.4),card,4.5),'--sec-act': tabBg,'--sec-act-on': txt(tabBg),'--t1': '#F1F5F9','--tx': '#e6e9ec','--t2': t2,'--t3': t3 };
    sty.textContent=`:root,body,.sx,.th,.cm{${Object.entries(v).map(([k,x]) => k+':'+x+'!important').join(';')};color-scheme:dark}html.pgm{background:${b}!important}`;
    document.head.append(css,sty)
  }
  return { sync,on }
})();
window.PGM=PGM;
(() => {
  const a0=scApply;
  scApply=function() { const r=a0.apply(this,arguments); PGM.sync(); return r };
  const t0=scSetTpl;
  scSetTpl=function() { const r=t0.apply(this,arguments); PGM.sync(); return r };
  PGM.sync()
})();

/* ---- back_to_library ---- */
/* Add matching "← Library" buttons to the Profile (#me) and Data (#dp) pages only. */
(() => {
  function goLibrary() {
    try {
      const um = document.getElementById('um_dlg');
      if (um && um.open && typeof um.close === 'function') um.close();
    } catch (_) {}
    try {
      const pBack = document.querySelector('#page > .back');
      if (pBack && typeof pBack.click === 'function') {
        pBack.click();
      }
    } catch (_) {}
    try {
      if (typeof show === 'function') {
        show('lib');
        return;
      }
      if (typeof go === 'function') {
        go('lib');
        return;
      }
    } catch (_) {}
    const lib = document.getElementById('lib');
    const me = document.getElementById('me');
    const dp = document.getElementById('dp');
    const page = document.getElementById('page');
    if (me) me.hidden = true;
    if (dp) dp.hidden = true;
    if (page) page.hidden = true;
    if (lib) lib.hidden = false;
    try {
      if (location.hash && location.hash !== '#lib') {
        history.replaceState(null, '', '#lib');
      }
    } catch (_) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function makeBackBtn(extraClass) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'back' + (extraClass ? ' ' + extraClass : '');
    b.textContent = '← Library';
    b.setAttribute('aria-label', 'Back to Library');
    b.addEventListener('click', goLibrary);
    return b;
  }

  function ensureBackButtons() {
    const me = document.getElementById('me');
    if (me && !me.querySelector(':scope > .back')) {
      me.prepend(makeBackBtn('me-lib-back'));
    }
    const dp = document.getElementById('dp');
    if (dp && !dp.querySelector(':scope > .back')) {
      dp.prepend(makeBackBtn('dp-lib-back'));
    }
    /* Settings is a floating tool window, not a page: never add a Library back button here. */
    const um = document.getElementById('um_dlg');
    if (um) um.querySelectorAll('.um-lib-back').forEach(b => b.remove());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureBackButtons);
  } else {
    ensureBackButtons();
  }
  const mo = new MutationObserver(ensureBackButtons);
  mo.observe(document.body, { childList: true, subtree: true });
})();

/* ---- review_dropdown_expand ---- */
/* Ensure title-page rating/review dropdowns expand to show the full posted review */
(() => {
  function expandReviewDropdowns(root = document) {
    const page = root.getElementById ? root.getElementById('page') : document.getElementById('page');
    if (!page) return;

    page.querySelectorAll('details').forEach((d) => {
      if (d.closest('.rv, .reviewbox, .sx, .cmt') || d.matches('.rv-dd, .dsc')) {
        if (d.hasAttribute('data-user-closed')) return;
        d.open = true;
      }
    });

    page.querySelectorAll('.rv, .reviewbox, .rv-item, .rv-dd').forEach((el) => {
      el.style.maxHeight = 'none';
      el.style.overflow = 'visible';
      el.querySelectorAll('p, div, section, article, span').forEach((node) => {
        const cs = getComputedStyle(node);
        if (
          cs.webkitLineClamp !== 'none' ||
          cs.textOverflow === 'ellipsis' ||
          (cs.overflow === 'hidden' && node.scrollHeight > node.clientHeight + 2 && !node.closest('dialog, .pop'))
        ) {
          node.style.maxHeight = 'none';
          node.style.height = 'auto';
          node.style.webkitLineClamp = 'unset';
          node.style.overflow = 'visible';
          node.style.textOverflow = 'clip';
        }
      });
    });
  }

  document.addEventListener('click', (e) => {
    const sum = e.target.closest('#page summary, #page [data-rv-toggle], #page .rv-toggle, #page .more-btn');
    if (!sum) return;
    const details = sum.closest('details');
    if (details && details.open) {
      details.setAttribute('data-user-closed', '1');
    } else if (details) {
      details.removeAttribute('data-user-closed');
    }
    requestAnimationFrame(() => expandReviewDropdowns(document));
  }, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => expandReviewDropdowns(document));
  } else {
    expandReviewDropdowns(document);
  }
  const mo = new MutationObserver(() => expandReviewDropdowns(document));
  mo.observe(document.body, { childList: true, subtree: true });
})();
