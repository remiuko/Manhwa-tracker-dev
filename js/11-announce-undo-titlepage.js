/* Manhwa shelf - Screen-reader announcements, bulk-edit undo, title-page share icon */
/**
 * Quality-of-life and robustness add-ons: undo for bulk edits, screen-reader
 * announcements, keyboard shortcuts, share as image,
 * and early warnings when device storage is nearly full.
 */
(() => {
  const $1=s => document.querySelector(s);
  const typing=e => { const t=e.target; return t&&(/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)||t.isContentEditable) };

  /* ---- announcements: undo bar and status lines are read out by screen readers ---- */
  const ud1=$1('#ud');
  if(ud1) { ud1.setAttribute('role','status'); ud1.setAttribute('aria-live','polite') }
  const wn=$1('#warn');
  if(wn&&!wn.getAttribute('role')) { wn.setAttribute('role','status'); wn.setAttribute('aria-live','polite') }

  /* ---- undo for bulk edits (status, genres, bookmarks) ---- */
  const sb=$1('#selbar');
  if(sb) {
    let pre='',act='';
    sb.addEventListener('click',e => {
      act=e.target.closest('[data-sa]')?.dataset.sa||'';
      pre=/^(set:|genre$|bm$)/.test(act)&&typeof list!=='undefined'? JSON.stringify(list):''
    },true);
    sb.addEventListener('click',() => {
      if(!pre||typeof window.shelfUndo!=='function') return;
      const before=pre; pre='';
      if(JSON.stringify(list)===before) return;
      const msg=($1('#note')?.textContent||'Changes applied.').replace(/\.$/,'')+'.';
      window.shelfUndo(0,msg,before)
    });
  }

  /* ---- title page: share icon on the chapter row ---- */
  const page=$1('#page');
  const addQuick=() => {
    const row=page&&page.querySelector('.hd .step');
    if(!row||row.querySelector('[data-share]')) return;
    const sh=document.createElement('button');
    sh.type='button'; sh.dataset.share='1'; sh.setAttribute('aria-label','Share');
    sh.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="M8 7l4-4 4 4"/><path d="M8 10H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1"/></svg>';
    row.append(sh)
  };
  if(page) { new MutationObserver(addQuick).observe(page,{ childList: true,subtree: true }); addQuick() }

  /* ---- share as image ---- */
  const wrap=(x,t,mw,maxL) => {
    const w=String(t).split(/\s+/),L=[]; let c='';
    for(const a of w) { const n=c? c+' '+a:a; if(x.measureText(n).width>mw&&c) { L.push(c); c=a } else c=n }
    if(c) L.push(c);
    if(L.length>maxL) { L.length=maxL; L[maxL-1]=L[maxL-1].replace(/.{0,2}$/,'…') }
    return L
  };
  const loadImg=u => new Promise(ok => { if(!u) return ok(null); const i=new Image(); i.onload=() => ok(i); i.onerror=() => ok(null); i.src=u });
  async function shareTitle(m) {
    const W=1080,H=1350,c=document.createElement('canvas'); c.width=W; c.height=H;
    const x=c.getContext('2d'),css=getComputedStyle(document.documentElement);
    const v=(n,d) => (css.getPropertyValue(n)||'').trim()||d;
    x.fillStyle=v('--bg','#0F131A'); x.fillRect(0,0,W,H);
    const im=await loadImg(typeof covers!=='undefined'&&/^data:image\//.test(covers[m.cover]||'')? covers[m.cover]:'');
    let y=90;
    if(im) {
      const bw=560,bh=Math.min(780,Math.round(bw*im.height/im.width)),bx=(W-bw)/2;
      x.save(); x.beginPath(); x.roundRect? x.roundRect(bx,y,bw,bh,28):x.rect(bx,y,bw,bh); x.clip();
      x.drawImage(im,bx,y,bw,bh); x.restore(); y+=bh+70
    } else y=260;
    x.textAlign='center'; x.fillStyle=v('--t','#F1F5F9'); x.font='700 64px system-ui,-apple-system,sans-serif';
    wrap(x,m.title,W-160,2).forEach(l => { x.fillText(l,W/2,y); y+=78 });
    const a=typeof avg==='function'? avg(m):null;
    x.fillStyle=v('--t2','#94A3B8'); x.font='500 40px system-ui,-apple-system,sans-serif';
    y+=10; x.fillText(m.status+' · Ch. '+(m.read!==''&&m.read!=null? m.read:0)+(+m.total? ' / '+m.total:''),W/2,y);
    if(a!==null) { y+=76; x.fillStyle=v('--a','#66e3f5'); x.font='700 56px system-ui,-apple-system,sans-serif'; x.fillText('★ '+a.toFixed(1),W/2,y) }
    x.fillStyle=v('--t2','#94A3B8'); x.font='500 30px system-ui,-apple-system,sans-serif'; x.fillText('Shelf',W/2,H-60);
    const blob=await new Promise(ok => { try { c.toBlob(ok,'image/png') } catch(_) { ok(null) } });
    if(!blob) { if(typeof warn==='function') warn('Couldn’t make the image.'); return }
    const name=(m.title||'title').replace(/[^\w-]+/g,'-').slice(0,40)+'.png',f=new File([blob],name,{ type: 'image/png' });
    try {
      if(navigator.canShare&&navigator.canShare({ files: [f] })) { await navigator.share({ files: [f],title: m.title }); return }
    } catch(e) { if(e&&e.name==='AbortError') return }
    const u=URL.createObjectURL(blob),a2=document.createElement('a');
    a2.href=u; a2.download=name; document.body.appendChild(a2); a2.click(); a2.remove();
    setTimeout(() => URL.revokeObjectURL(u),4000)
  }
  if(page) page.addEventListener('click',e => {
    if(!e.target.closest('[data-share]')) return;
    const m=list[+location.hash.slice(3)];
    if(m) shareTitle(m).catch(() => { if(typeof warn==='function') warn('Couldn’t share that title.') })
  });

  /* ---- keyboard shortcuts ---- */
  document.addEventListener('keydown',e => {
    if(e.defaultPrevented||e.altKey||document.querySelector('dialog[open]')) return;
    const mod=e.ctrlKey||e.metaKey,k=e.key;
    if(mod&&!e.shiftKey&&k.toLowerCase()==='z') {
      const u=$1('#ud');
      if(u&&!u.hidden&&!typing(e)) { const b=u.querySelector('[data-ud="1"]'); if(b) { e.preventDefault(); b.click() } }
      return
    }
    if(mod||typing(e)) { if(k==='Escape'&&e.target&&e.target.id==='q') e.target.blur(); return }
    const onTitle=/^#t-\d+/.test(location.hash);
    if(k==='/') { const q=$1('#q'); if(q) { e.preventDefault(); q.focus(); q.select&&q.select() } }
    else if(onTitle&&(k==='Escape'||k==='Backspace')) { const b=$1('#page [data-p="back"]'); if(b) { e.preventDefault(); b.click() } }
    else if(onTitle&&(k==='ArrowRight'||k==='+'||k==='=')) { const b=$1('#page [data-p="1"]'); if(b) { e.preventDefault(); b.click() } }
    else if(onTitle&&(k==='ArrowLeft'||k==='-')) { const b=$1('#page [data-p="-1"]'); if(b) { e.preventDefault(); b.click() } }
  });

  /* ---- storage: ask the browser to keep our data, and warn before the 5 MB limit ---- */
  const used=() => { let n=0; try { for(let i=0;i<localStorage.length;i++) { const k=localStorage.key(i); n+=k.length+(localStorage.getItem(k)||'').length } } catch(_) { } return n };
  let said=0;
  const check=() => {
    const n=used(),now=Date.now();
    if(n>4000000&&now-said>600000&&typeof warn==='function') {
      said=now;
      warn('Device storage is nearly full ('+Math.round(n/1e5)/10+' MB of about 5 MB). Export a backup and remove unused covers.')
    }
  };
  try { if(navigator.storage&&navigator.storage.persist) navigator.storage.persist() } catch(_) { }
  setTimeout(check,2500);
  if(typeof save==='function') {
    const sv3=save;
    save=function() { const r=sv3.apply(this,arguments); check(); return r };
  }
})();
