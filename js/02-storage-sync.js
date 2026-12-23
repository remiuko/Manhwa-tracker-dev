/* Manhwa shelf - Local/cloud storage, sync status, draw queue, thumbnails */
/**
 * Normalises one title record.
 *
 * Args:
 *   o (Object): Raw record.
 *
 * Returns:
 *   Object: Record with every known field.
 */
function clean(o) {
  const r={};
  FIELDS.forEach(k => r[k]=o[k]??'');
  r.title=String(r.title).trim();
  if(['Marinating','On Hold','Plan to Read'].includes(r.status)) r.status='Backlog';
  if(!ST.includes(r.status)) r.status='Reading';

  if(!RELS.includes(r.rel)) r.rel='';
  ['read','total','latest','doneAt',...CATS].forEach(k => {
    let n=r[k]===''? NaN:Number(r[k]);
    r[k]=Number.isFinite(n)&&n>=0? (CATS.includes(k)? Math.min(n,10):n):''
  });
  r.reviews=revs(r);
  r.reviewDraft=normalDraft(r.reviewDraft);
  if(!r.reviews.length&&(CATS.some(k => r[k]!=='')||String(r.notes).trim())) {
    const q=split(r.notes);
    r.reviews=[{ id: 'old',t: +r.updated||+r.added||0,ch: r.read,...Object.fromEntries(CATS.map(k => [k,r[k]])),text: q.other.join('\n'),good: q.good,bad: q.bad,attachments: [] }]
  }
  {
    const L=[...r.reviews].sort((a,b) => b.t-a.t).find(x => avg(x)!==null);
    if(L) CATS.forEach(k => r[k]=L[k])
  }
  r.notes='';
  return r
}

let ready=false,ref=null,dl_=null,pending=false,writing=false,corruptLibraryRaw=null,corruptCoversRaw=null;
window.getCorruptLibraryRaw=()=>corruptLibraryRaw;
window.getCorruptCoversRaw=()=>corruptCoversRaw;
function parseLocalLibrary(raw) {
  const value=JSON.parse(raw);
  if(!Array.isArray(value)) throw new Error('The saved library is not an array.');
  return value.map(clean)
}
/* sync status: p = saving to the cloud, pe = a save/load failed, al = checking AniList, ae = AniList failed */
const SYNC={ p: 0,pe: false,al: 0,ae: false };
function syncUI() {
  const b=document.getElementById('sync_b');
  if(!b) return;
  const on=navigator.onLine!==false,st=(SYNC.pe||SYNC.ae)? 'error':(SYNC.p||SYNC.al||!ready)? 'syncing':(!on||!ref)? 'offline':'synced',
    msg={ synced: 'Synced. Tap to check AniList for new chapters',syncing: 'Syncing…',offline: on? 'Saved on this device only. Tap to check AniList':'Offline. Changes are saved on this device',error: SYNC.pe? 'Couldn’t save. Tap to check again':'Couldn’t reach AniList. Tap to retry' }[st],
    was=b.dataset.state;
  b.title=msg;
  b.setAttribute('aria-label',msg);
  b.dataset.state=st;
  if(was==='syncing'&&st!=='syncing'&&st!=='error') {
    b.classList.add('is-done');
    clearTimeout(b._dt);
    b._dt=setTimeout(() => b.classList.remove('is-done'),1800)
  } else if(st==='syncing'||st==='error') { clearTimeout(b._dt); b.classList.remove('is-done') }
}
addEventListener('online',() => { SYNC.ae=false; syncUI() });
addEventListener('offline',syncUI);

const warn=t => $('#warn').textContent=t;
function storageFailureMessage(e,action='save') {
  const name=e?.name||'';
  if(name==='QuotaExceededError'||e?.code===22||e?.code===1014)
    return 'Browser storage is full. Free some device storage, then export a backup before retrying.';
  if(name==='SecurityError'||name==='NotAllowedError')
    return 'Browser storage access was blocked. Check this site’s storage permissions before retrying.';
  return action==='import'
    ? 'The images could not all be saved. Your library was not replaced; check storage and retry.'
    : 'The data could not be saved. Export a backup and check available device storage before retrying.';
}

function loadLocalCovers(raw) {
  if(raw===null||raw==='') return {};
  const value=JSON.parse(raw);
  if(!value||typeof value!=='object'||Array.isArray(value)
    ||Object.values(value).some(entry=>typeof entry!=='string'))
    throw new Error('The saved image store is not a valid object of string records.');
  return value
}

function local() {
  let coverLoadFailed=false;
  try {
    const s=localStorage.getItem(KEY);
    if(s) {
      try {
        list=parseLocalLibrary(s)
      } catch(e) {
        corruptLibraryRaw=s;
        /* Preserve the image store too, even when the library fails first. */
        const rawCovers=localStorage.getItem(KEY+'.c');
        try { covers=loadLocalCovers(rawCovers) }
        catch(_) { corruptCoversRaw=rawCovers; covers={} }
        canSave=false;
        ready=true;
        SYNC.pe=true;
        const rawButton=document.getElementById('xr');
        if(rawButton) rawButton.hidden=false;
        ['xj','xc'].forEach(id=>{const b=document.getElementById(id);if(b)b.disabled=true});
        warn('Your saved library could not be read. The original data is preserved and normal saving is paused. Export the raw recovery file before attempting repairs; do not clear site data.');
        syncUI();
        draw();
        return
      }
    }
    const rawCovers=localStorage.getItem(KEY+'.c');
    try {
      covers=loadLocalCovers(rawCovers)
    } catch(e) {
      corruptCoversRaw=rawCovers;
      covers={};
      canSave=false;
      SYNC.pe=true;
      coverLoadFailed=true;
      const rawButton=document.getElementById('xr');
      if(rawButton) rawButton.hidden=false
    }
    ready=true;
    warn(coverLoadFailed
      ? 'Saved images could not be read. Saving is paused to protect the original data. Use Export raw recovery to preserve the original image store; CSV contains title details only, not images.'
      : 'Saved on this device only.')
  } catch(e) {
    canSave=false;
    ready=true;
    SYNC.pe=true;
    warn('Saving isn’t working here. Export a backup to keep your changes.')
  }
  syncUI();
  draw()
}


/**
 * Loads the saved library and covers when the app opens.
 */
async function start() {
  warn('Loading your list…');

  try {
    const [db,user]=await Promise.all([claude.use('db'),claude.use('user')]);
    claude.use('downloads').then(d => {
      dl_=d;
      $('#xj').hidden=$('#xc').hidden=!d
    });

    const id=db&&user? await user.id():null;
    if(!id) return local();
    ref=db.doc('data/users/'+id+'/shelf');

    covRef=db.collection('data/users/'+id+'/shelf/covers');
    covRef.onSnapshot(sn => {
      sn.docs.forEach(d => covers[d.id]=d.data().d);
      draw()
    },() => warn('Couldn’t load covers. Reload to try again.'));

    ref.onSnapshot(sn => {
      if(writing||pending||$('#dlg').open) return;
      if(sn.exists) list=sn.data().items.map(m => clean({ ...m }));
      if(!sn.metadata.fromCache) {
        ready=true;
        SYNC.pe=false;
        warn('');
        syncUI()
      }
      draw()
    },() => {
      ready=false;
      SYNC.pe=true;
      warn('Couldn’t load your saved list. Reload to try again.');
      syncUI()
    })
  } catch(e) {
    local()
  }
}


/**
 * Writes the list to the database, repeating if it changed mid-write.
 */
async function writeLibrarySnapshot(snapshot,attempts=3) {
  for(let attempt=0;attempt<attempts;attempt++) {
    try {
      await ref.set({ items: snapshot });
      return true
    } catch(e) {
      if(attempt+1<attempts)
        await new Promise(resolve => setTimeout(resolve,250*Math.pow(2,attempt)))
    }
  }
  return false
}

async function push() {
  pending=true;
  if(writing) return;
  writing=true;
  SYNC.p=1;
  syncUI();
  while(pending) {
    pending=false;
    const snapshot=JSON.parse(JSON.stringify(list));
    if(await writeLibrarySnapshot(snapshot)) {
      warn('');
      SYNC.pe=false
    } else {
      SYNC.pe=true;
      warn('Couldn’t save after several attempts. Your latest changes remain in this session; export a backup before reloading and retry when your connection is stable.')
    }
  }
  writing=false;
  SYNC.p=0;
  syncUI()
}


/**
 * Saves the library once it has loaded.
 */
function save() {
  if(!ready) {
    warn('Still loading, so that change wasn’t saved.');
    return
  }
  if(ref) {
    push();
    return
  }
  if(!canSave) {
    warn('Saving is paused because browser storage is unavailable. Export the CSV backup for title details; it does not include images. Do not reload until you have a backup.');
    syncUI();
    return
  }
  try {
    localStorage.setItem(KEY,JSON.stringify(list))
  } catch(e) {
    canSave=false;
    SYNC.pe=true;
    warn(storageFailureMessage(e,'save')+' Your current in-memory changes may still be exported; export the CSV backup for title details if the image backup cannot be created, then do not reload until you have a backup.');
    syncUI();
    return
  }
  draw()
}


/**
 * Stores one image.
 *
 * Args:
 *   k (string): Image key.
 *   d (string): Data URL.
 */
/**
 * Redraws at most once per frame, however many images were just saved.
 */
let drawQueued=false;
function queueDraw() {
  if(drawQueued) return;
  drawQueued=true;
  requestAnimationFrame(() => { drawQueued=false; draw() })
}

/**
 * Returns a small copy of a cover for the library, making it in the background.
 *
 * Args:
 *   m (Object): Title record.
 *
 * Returns:
 *   string: The thumbnail if ready, otherwise the original image.
 */
async function canvasDataURL(canvas,quality=.86) {
  if(typeof canvas.toBlob!=='function') return canvas.toDataURL('image/jpeg',quality);
  const blob=await new Promise((resolve,reject) => {
    try { canvas.toBlob(b => b? resolve(b):reject(new Error('thumbnail encoding failed')),'image/jpeg',quality) }
    catch(e) { reject(e) }
  });
  return await new Promise((resolve,reject) => {
    const r=new FileReader();
    r.onload=() => resolve(r.result);
    r.onerror=() => reject(r.error||new Error('thumbnail read failed'));
    r.readAsDataURL(blob)
  });
}

const thQueue=new Set();
const thVersions=new Map();
const thInvalidations=new Map();
function invalidateThumbnails(k) {
  thVersions.set(k,(thVersions.get(k)||0)+1);
  delete covers[k+'_th600'];
  delete covers[k+'_th900'];
  if(!covRef) try { localStorage.setItem(KEY+'.c',JSON.stringify(covers)) } catch(e) { }
  if(covRef) {
    // Serialize invalidations for one key so an older delete cannot erase a newer thumbnail.
    const previous=thInvalidations.get(k)||Promise.resolve();
    const task=previous.then(() => Promise.allSettled(['600','900'].map(size => covRef.doc(k+'_th'+size).delete())));
    thInvalidations.set(k,task);
    task.then(() => { if(thInvalidations.get(k)===task) thInvalidations.delete(k) });
  }
}
const thSize=() => { try { return localStorage.getItem('shelf.dev.ui.q')==='600'? 600:900 } catch(e) { return 900 } };
let thBusy=false;
function thumb(m) {
  const t=covers[m.cover+'_th'+thSize()];
  if(t) return t;
  const d=src(m);
  // Small images are already light, and GIFs must stay animated.
  if(d.length>120000&&!d.startsWith('data:image/gif')) { thQueue.add(m.cover); nextThumb() }
  return d
}

/**
 * Builds one queued thumbnail at a time so scrolling stays responsive.
 */
function nextThumb() {
  if(thBusy||!thQueue.size) return;
  thBusy=true;
  const k=thQueue.values().next().value,size=thSize();
  const version=thVersions.get(k)||0,source=covers[k];
  setTimeout(async () => {
    let im=null,c=null;
    try {
      im=new Image();
      im.src=source;
      await im.decode();
      const s=Math.min(1,size/im.width);
      c=document.createElement('canvas');
      c.width=Math.round(im.width*s);
      c.height=Math.round(im.height*s);
      const x=c.getContext('2d');
      x.fillStyle='#fff';
      x.fillRect(0,0,c.width,c.height);
      x.imageSmoothingQuality='high';
      x.drawImage(im,0,0,c.width,c.height);
      const out=await canvasDataURL(c,.86);
      if((thVersions.get(k)||0)!==version||covers[k]!==source) return;
      covers[k+'_th'+size]=out;
      // Compare the data attribute directly: cover keys need not be CSS-escaped.
      document.querySelectorAll('img[data-th]').forEach(e => { if(e.dataset.th===k) e.src=out });
      if(covRef) {
        const invalidation=thInvalidations.get(k);
        if(invalidation) await invalidation;
        if((thVersions.get(k)||0)!==version||covers[k]!==source) return;
        await covRef.doc(k+'_th'+size).set({ d: out })
      }
    } catch(e) { }
    finally {
      if(im) im.src='';
      if(c) { c.width=0; c.height=0 }
      thQueue.delete(k);
      thBusy=false;
      if((thVersions.get(k)||0)!==version&&covers[k]) thQueue.add(k);
      nextThumb()
    }
  },60)
}

async function putCovers(entries) {
  if(!covRef&&!canSave) {
    warn('Image saving is paused because the existing local image data could not be read. Use Export raw recovery to preserve the original image store; CSV contains title details only, not images. Do not clear site data until the original image data has been recovered.');
    return false
  }
  if(!Array.isArray(entries)||!entries.length||entries.some(x => !Array.isArray(x)||x.length!==2||typeof x[0]!=='string'||!x[0]||typeof x[1]!=='string')||new Set(entries.map(x => x[0])).size!==entries.length) {
    warn('Those covers couldn’t be saved.');
    return false
  }
  const affected=entries.flatMap(([k]) => [k,k+'_th600',k+'_th900']);
  const previous=new Map(affected.map(k => [k,covers[k]]));
  entries.forEach(([k,d]) => covers[k]=d);
  try {
    if(covRef) {
      const results=await Promise.allSettled(entries.map(([k,d]) => covRef.doc(k).set({ d })));
      const failed=results.find(result => result.status==='rejected');
      if(failed) throw failed.reason
    }
    else {
      entries.forEach(([k]) => {
        thVersions.set(k,(thVersions.get(k)||0)+1);
        delete covers[k+'_th600'];
        delete covers[k+'_th900']
      });
      localStorage.setItem(KEY+'.c',JSON.stringify(covers))
    }
  } catch(e) {
    affected.forEach(k => {
      const old=previous.get(k);
      if(old===undefined) delete covers[k]; else covers[k]=old
    });
    warn(storageFailureMessage(e));
    return false
  }
  if(covRef) entries.forEach(([k]) => invalidateThumbnails(k));
  queueDraw();
  return true
}
async function putCover(k,d) {
  if(!covRef&&!canSave) {
    warn('Image saving is paused because the existing local image data could not be read. Use Export raw recovery to preserve the original image store; CSV contains title details only, not images. Do not clear site data until the original image data has been recovered.');
    return false
  }
  const affected=[k,k+'_th600',k+'_th900'];
  const previous=new Map(affected.map(key => [key,covers[key]]));
  covers[k]=d;
  try {
    if(covRef) await covRef.doc(k).set({ d });
    else {
      thVersions.set(k,(thVersions.get(k)||0)+1);
      delete covers[k+'_th600'];
      delete covers[k+'_th900'];
      localStorage.setItem(KEY+'.c',JSON.stringify(covers))
    }
  } catch(e) {
    affected.forEach(key => {
      const old=previous.get(key);
      if(old===undefined) delete covers[key]; else covers[key]=old
    });
    warn(storageFailureMessage(e));
    return false
  }
  if(covRef) invalidateThumbnails(k);
  queueDraw();
  return true
}

const extra=m => String(m.gallery||'').split(',').filter(k => /^[\w-]+$/.test(k));

const imgs=m => [m.cover,...extra(m)].filter(k => k&&src({ cover: k }));

let lbm=null,lbn=0,arm=false;

function lightbox(i) {
  lbm=list[i];
  lbn=0;
  draw_lb();
  $('#lb').showModal();
  go(0)
}

function draw_lb() {
  const k=imgs(lbm);
  arm=false;
  $('#lb').innerHTML=`<div class="ctl"><span id="cnt"></span><button data-a="close">Close</button></div><div class="track">${k.map((x,n) => `<img src="${src({ cover: x })}" alt="Image ${n+1}">`).join('')}</div><div class="ctl"><button data-a="prev">‹ Prev</button><button data-a="next">Next ›</button><button data-a="cover">Make cover</button><button data-a="del">Remove</button><button data-a="add">Add images</button></div>`;

  const t=$('#lb .track');
  t.onscroll=() => {
    const n=Math.round(t.scrollLeft/(t.clientWidth||1));
    if(n!==lbn) {
      lbn=n;
      arm=false;
      count()
    }
  }
}

const count=() => {
  $('#cnt').textContent=(lbn+1)+' / '+imgs(lbm).length
};

function go(n) {
  const len=imgs(lbm).length,t=$('#lb .track');
  lbn=Math.max(0,Math.min(len-1,n));
  t.scrollLeft=lbn*t.clientWidth;
  count()
}

function setImgs(k) {
  if(!ready) return;
  lbm.cover=k[0]||'';
  lbm.gallery=k.slice(1).join(',');
  lbm.updated=Date.now();
  save()
}

$('#lb').onclick=e => {
  const a=e.target.dataset.a;
  if(!a) return;
  const k=imgs(lbm);

  if(a==='close') $('#lb').close(); else if(a==='prev') go(lbn-1); else if(a==='next') go(lbn+1);
  else if(a==='add') {
    $('#lb').close();
    open_(list.indexOf(lbm));
    $('#pic').click()
  }
  else if(a==='cover') {
    setImgs([k[lbn],...k.filter((x,n) => n!==lbn)]);
    draw_lb();
    go(0)
  }
  else if(!arm) {
    arm=true;
    e.target.textContent='Tap again to remove'
  }
  else {
    const n=lbn;
    setImgs(k.filter((x,j) => j!==n));
    if(k.length===1) $('#lb').close(); else {
      draw_lb();
      go(n)
    }
  }
};

$('#lb').onkeydown=e => {
  if(e.key==='ArrowLeft') go(lbn-1);
  if(e.key==='ArrowRight') go(lbn+1)
};

const cq=() => {
  try {
    return localStorage.getItem('manhwaShelf.cq')==='high'? 'high':'standard'
  } catch(e) {
    return 'standard'
  }
};


