/* Manhwa shelf - Number boxes: select-on-tap and leading-zero handling */
/* Number boxes (chapters etc.): a lone 0 is selected when you tap in, and leading zeros are dropped as you type, so "0" then 234 stays 234 */
(() => {
  const num=e => { const t=e.target; return t&&t.tagName==='INPUT'&&t.type==='number'?t:null };
  document.addEventListener('focusin',e => {
    const t=num(e); if(!t||t.value!=='0') return;
    setTimeout(() => { try { t.select() } catch(_) { } },0)
  });
  document.addEventListener('input',e => {
    const t=num(e); if(!t) return;
    const v=t.value,n=v.replace(/^0+(?=\d)/,'');
    if(v&&n!==v) t.value=n
  },true)
})();
