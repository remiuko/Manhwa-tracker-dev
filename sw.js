/* Shelf service worker: offline app shell + cached libraries/fonts.
   Bump VER whenever you change SHELL or LIBS, or ANY file other than index.html
   (that now includes everything in css/ and js/). Add every new css/js file to SHELL. */

const VER='shelf-dev-v1';

const SHELL=[
  './','./index.html','./manifest.json','./IMG_0708.png','./IMG_0709.png','./IMG_0710.png',
  // styles (load order)
  './css/01-base.css',
  './css/02-design-system.css',
  './css/03-arena-visibility-titlepage.css',
  './css/04-settings-nav.css',
  './css/05-dialogs-anilist-auth.css',
  './css/06-studio-trackers.css',
  './css/07-glass.css',
  './css/08-fx-layout-polish.css',
  './css/09-windows.css',
  './css/10-notion-editor.css',
  './css/11-ui-fixes.css',
  // scripts (load order)
  './js/01-core.js',
  './js/02-storage-sync.js',
  './js/03-library-render.js',
  './js/04-import-export.js',
  './js/05-reviews-insights.js',
  './js/06-showcase.js',
  './js/07-settings-theme-data.js',
  './js/08-anilist-backup-reminder.js',
  './js/09-edit-form.js',
  './js/10-popup-behaviour.js',
  './js/11-announce-undo-titlepage.js',
  './js/12-arena.js',
  './js/13-visibility.js',
  './js/14-studio-trackers.js',
  './js/15-covers-find-dialog.js',
  './js/16-number-boxes.js',
  './js/17-match-showcase.js',
  './js/18-webgl-sky.js',
  './js/19-glass-header.js',
  './js/20-fx-controls.js',
  './js/21-ui-pass.js',
  './js/22-window-manager.js',
  './js/23-notion-editor.js',
  './js/24-scroll-flag.js',
  './js/25-showcase-add-tap.js',
  './js/26-cloud-sync.js'
];

const LIBS=[
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/fuse.js/7.0.0/fuse.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/Sortable/1.15.2/Sortable.min.js'
];

const HOSTS=['cdnjs.cloudflare.com','fonts.googleapis.com','fonts.gstatic.com'];

const PAGE_KEY='./index.html';


/* The HTML, styles and application scripts are essential: if any fail to cache,
   installation must fail so the currently working service worker remains active. */
const REQUIRED_SHELL = SHELL.filter(u => !/^\.\/IMG_/.test(u));
const OPTIONAL_ASSETS = [ ...SHELL.filter(u => /^\.\/IMG_/.test(u)), ...LIBS ];

self.addEventListener('install',e => {
  e.waitUntil((async () => {
    const c=await caches.open(VER);
    await Promise.all(REQUIRED_SHELL.map(u => c.add(new Request(u,{ cache: 'reload' }))));
    /* Optional cover images / CDN libraries may be unavailable without breaking the app. */
    await Promise.allSettled(OPTIONAL_ASSETS.map(u => c.add(new Request(u,{ mode: 'cors',credentials: 'omit', cache: 'reload' }))));
    await self.skipWaiting();
  })());
});


/** Deletes caches from older versions and takes control of open pages. */
self.addEventListener('activate',e => {
  e.waitUntil((async () => {
    for(const k of await caches.keys()) if(k.startsWith('shelf-dev-')&&k!==VER) await caches.delete(k);
    await self.clients.claim();
  })());
});


/** Page loads: network first. With a saved copy, give up after 2.5s so a weak signal doesn't stall launch. */
async function page(req) {
  const cache=await caches.open(VER);
  const saved=await cache.match(PAGE_KEY,{ ignoreSearch: true })||await cache.match('./',{ ignoreSearch: true });
  const net=fetch(req).then(r => {
    if(r&&r.ok) cache.put(PAGE_KEY,r.clone());
    return r;
  });
  if(!saved) return net.catch(() => Response.error());
  try {
    const r=await Promise.race([net,new Promise((_,no) => setTimeout(() => no(new Error('timeout')),2500))]);
    return r.ok? r:saved;
  } catch(_) {
    net.catch(() => {});   // let the late request finish quietly and refresh the cache
    return saved;
  }
}

/** Everything else we host or depend on: cached copy now, refreshed in the background. */
async function asset(e) {
  const req=e.request,hit=await caches.match(req);
  const net=fetch(req).then(r => {
    if(r&&(r.ok||r.type==='opaque')) {
      const cp=r.clone();
      caches.open(VER).then(c => c.put(req,cp));
    }
    return r;
  }).catch(() => hit||Response.error());
  if(hit) { e.waitUntil(net); return hit }
  return net;
}

self.addEventListener('fetch',e => {
  const req=e.request,url=new URL(req.url);
  if(req.method!=='GET'||url.pathname.startsWith('/.netlify/')) return;
  if(req.mode==='navigate') { e.respondWith(page(req)); return }
  if(url.origin===location.origin||HOSTS.includes(url.hostname)) e.respondWith(asset(e));
});
