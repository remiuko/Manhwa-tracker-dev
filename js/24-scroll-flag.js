/* Manhwa shelf - Flags the page while scrolling so animated backgrounds pause */
(() => {
  /* flag the page while it scrolls so animated backgrounds hold still and stop competing with the scroll */
  const root=document.documentElement;let t=0;
  const on=() => { root.classList.add('is-scrolling'); clearTimeout(t); t=setTimeout(() => root.classList.remove('is-scrolling'),140) };
  addEventListener('scroll',on,{ passive: true,capture: true });
  addEventListener('touchmove',on,{ passive: true });
})();
