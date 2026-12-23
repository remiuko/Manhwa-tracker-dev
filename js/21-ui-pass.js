/* Manhwa shelf - Sync icon, floating panels close on outside tap / Escape */
(() => {
  /* sync icon: always finishes a full circle, keeps going while a sync runs */
  const b=document.getElementById('sync_b'),ic=b&&b.querySelector('.icon-sync');
  if(b&&ic) {
    const busy=() => b.dataset.state==='syncing',go=() => ic.classList.add('spin');
    new MutationObserver(() => { if(busy()) go() }).observe(b,{ attributes: true,attributeFilter: ['data-state'] });
    b.addEventListener('click',go);
    ic.addEventListener('animationiteration',() => { if(!busy()) ic.classList.remove('spin') });
    if(busy()) go()
  }
  /* floating panels close when you tap elsewhere or press Escape */
  const st=document.getElementById('sc_studio'),more=document.getElementById('more'),fb=document.getElementById('fb');
  const closeMore=() => { if(more&&!more.hidden) { more.hidden=true; fb&&fb.setAttribute('aria-expanded','false') } };
  document.addEventListener('click',e => {
    const t=e.target;
    if(st&&st.open&&!t.closest('#sc,.scsb,#rg_ui,dialog,#nav,.pop,#selbar')) st.open=false;
    if(more&&!more.hidden&&!t.closest('.find,#nav,dialog,.pop,#selbar')) closeMore()
  });
  document.addEventListener('keydown',e => {
    if(e.key!=='Escape') return;
    const ud=document.getElementById('um_dlg');
    if(ud&&ud.open&&ud.contains(document.activeElement)) { ud.close(); return }
    if(st&&st.open&&!document.querySelector('#rg_ui.fs')) st.open=false;
    closeMore()
  })
})();
