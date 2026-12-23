/* Manhwa shelf - Showcase + button opens the picker on first touch release */
(() => {
  /* showcase +: open the picker on the first touch release instead of waiting for the delayed click */
  const b=document.getElementById('sc_add'),fi=document.getElementById('sc_f');
  if(!b||!fi) return;
  let t=0;
  b.addEventListener('pointerup',e => {
    if(e.pointerType==='mouse'||b.disabled) return;
    t=Date.now(); e.preventDefault(); fi.click()
  });
  /* the click that follows the same tap must not open the picker a second time */
  b.addEventListener('click',e => { if(Date.now()-t<600) { e.stopImmediatePropagation(); e.preventDefault() } },true)
})();
