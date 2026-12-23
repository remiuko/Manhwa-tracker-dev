/* Manhwa shelf - Cover images (proxy fallbacks), Kitsu/MAL search, Find dialog for novels */
/**
 * Webnovel pages use MyAnimeList (through the Jikan API) for search and sync
 * instead of AniList. Titles keep their MyAnimeList id in the `mal` field.
 */
(() => {
  const J='https://api.jikan.moe/v4',ST={ Publishing: 'RELEASING',Finished: 'FINISHED','On Hiatus': 'HIATUS',Discontinued: 'CANCELLED' },REL={ RELEASING: 'Ongoing',FINISHED: 'Completed',HIATUS: 'Hiatus',CANCELLED: 'Cancelled' };
  const sleep=ms => new Promise(r => setTimeout(r,ms));
  const K='https://kitsu.io/api/edge',KS={ current: 'RELEASING',finished: 'FINISHED' };
  const get=async (url,sig,accept) => {
    const c=new AbortController(),t=setTimeout(() => c.abort(),9000);
    if(sig) sig.addEventListener('abort',() => c.abort());
    try {
      const r=await fetch(url,{ signal: c.signal,headers: { Accept: accept||'application/json' } });
      if(r.status===429) throw new Error('too many requests, wait a few seconds');
      if(!r.ok) throw new Error('server replied '+r.status);
      return await r.json()
    } catch(e) {
      if(e&&e.name==='AbortError'&&!(sig&&sig.aborted)) throw new Error('no reply after 9 seconds');
      throw e
    } finally { clearTimeout(t) }
  };
  const jf=(path,sig) => get(J+path,sig);
  const kf=(path,sig) => get(K+path,sig,'application/vnd.api+json');
  const nid=id => /^[km]/.test(String(id))? String(id):'m'+id;
  const shape=x => ({
    id: 'm'+x.mal_id,status: ST[x.status]||'',chapters: x.chapters||0,
    genres: [...(x.genres||[]),...(x.themes||[])].map(g => g.name).slice(0,8),
    title: { english: x.title_english||x.title,romaji: x.title },
    coverImage: { medium: x.images&&x.images.jpg&&(x.images.jpg.image_url||''),large: x.images&&x.images.jpg&&(x.images.jpg.large_image_url||x.images.jpg.image_url||'') },
    desc: x.synopsis||''
  });
  const shapeK=(x,inc) => {
    const a=x.attributes||{},cat=new Map((inc||[]).filter(i => i.type==='categories').map(i => [i.id,(i.attributes||{}).title])),
      ids=((x.relationships&&x.relationships.categories&&x.relationships.categories.data)||[]).map(r => cat.get(r.id)).filter(Boolean),pi=a.posterImage||{};
    return { id: 'k'+x.id,status: KS[a.status]||'',chapters: a.chapterCount||0,genres: ids.slice(0,8),
      title: { english: (a.titles&&a.titles.en)||a.canonicalTitle,romaji: a.canonicalTitle },
      coverImage: { medium: pi.small||pi.medium||'',large: pi.large||pi.original||pi.medium||'' },desc: a.synopsis||'' }
  };
  const detail=async id => {
    id=nid(id);
    if(id[0]==='k') { const a=((await kf('/manga/'+id.slice(1))).data||{}).attributes||{},pi=a.posterImage||{}; return { status: KS[a.status]||'',chapters: a.chapterCount||0,covers: [pi.large,pi.original,pi.medium,pi.small].filter(Boolean) } }
    const d=(await jf('/manga/'+id.slice(1))).data||{},ij=(d.images&&d.images.jpg)||{}; return { status: ST[d.status]||'',chapters: d.chapters||0,covers: [ij.large_image_url,ij.image_url].filter(Boolean) }
  };
  /* Cover images: try the site directly, then through an image proxy that allows browser requests (MyAnimeList's image host does not) */
  const fetchCover=async urls => {
    const us=[...new Set((urls||[]).filter(Boolean))],tries=[...us,...us.map(u => 'https://images.weserv.nl/?url='+encodeURIComponent(u.replace(/^https?:\/\//,''))+'&w=700&output=jpg')];
    let last;
    for(const u of tries) {
      const c=new AbortController(),t=setTimeout(() => c.abort(),12000);
      try {
        const r=await fetch(u,{ signal: c.signal });
        if(!r.ok) throw new Error('status '+r.status);
        const b=await r.blob();
        if(!/^image\//.test(b.type)||b.size<500) throw new Error('not an image');
        return b
      } catch(e) { last=e } finally { clearTimeout(t) }
    }
    throw last||new Error('no cover found')
  };
  const hasCover=m => { try { return !!src(m) } catch(_) { return !!m.cover } };
  window.NOVEL={
    async search(q,sig) {
      const e=encodeURIComponent(q);
      const kp=kf('/manga?filter[text]='+e+'&filter[subtype]=novel&include=categories&page[limit]=8',sig).then(r => (r.data||[]).map(x => shapeK(x,r.included)));
      const jp=[jf('/manga?q='+e+'&type=novel&limit=6',sig).then(r => (r.data||[]).map(shape)),jf('/manga?q='+e+'&type=lightnovel&limit=4',sig).then(r => (r.data||[]).map(shape))];
      jp.forEach(q => q.catch(() => { }));
      /* Kitsu answered with matches: show them now instead of waiting for the slower source */
      const first=await Promise.race([kp.catch(() => null),new Promise(r => setTimeout(() => r(null),3500))]);
      if(first&&first.length) return first;
      const rs=await Promise.allSettled([
        kp,...jp
      ]);
      const ok=rs.filter(r => r.status==='fulfilled');
      if(!ok.length) throw rs[0].reason;
      const seen=new Set(),out=[],key=t => String(t).toLowerCase().replace(/[^a-z0-9]+/g,'');
      ok.forEach(r => r.value.forEach(x => { const k=key(x.title.romaji); if(!seen.has(k)) { seen.add(k); out.push(x) } }));
      return out.slice(0,10)
    }
  };
  const $2=s => document.querySelector(s),nov=() => !!(window.TRK&&TRK.nov());

  /* ---- Find dialog: reuse the AniList pop-up, but search novels ---- */
  const dlg=$2('#al_dlg'),res=$2('#al_res');
  let nv=false,found=[];
  const reset=() => { nv=false; const h=dlg.querySelector('h3'); if(h) h.textContent='Find on AniList'; const q=$2('#al_q'); if(q) q.placeholder='Search a manga or manhwa title' };
  if(dlg) {
    dlg.addEventListener('close',reset);
    document.addEventListener('click',e => {
      if(!e.target.closest||!e.target.closest('#al_b')||!nov()) return;
      e.stopImmediatePropagation(); e.preventDefault();
      nv=true; found=[];
      dlg.querySelector('h3').textContent='Find a webnovel';
      $2('#al_q').placeholder='Search a webnovel or light novel';
      res.innerHTML='<p>Pick a result to add it with its cover, genres and chapter count. Results come from Kitsu and MyAnimeList.</p>';
      dlg.showModal();
      if(!matchMedia('(pointer:coarse)').matches) $2('#al_q').focus()
    },true);
    dlg.addEventListener('submit',async e => {
      if(!nv) return;
      e.stopImmediatePropagation(); e.preventDefault();
      const q=$2('#al_q').value.trim(); if(!q) return;
      res.innerHTML='<p>Searching…</p>';
      try { found=await NOVEL.search(q) } catch(x) {
        res.innerHTML='<p>Couldn’t reach Kitsu or MyAnimeList ('+esc((x&&x.message)||'request blocked')+'). You can still add it yourself: close this and tap + to enter the title, a link and your chapter.</p>'; return
      }
      res.innerHTML=found.length? found.map((x,i) => { const t=x.title.english||x.title.romaji,have=list.some(m => m.mal&&nid(m.mal)===x.id);
        return `<button class="alr" data-i="${i}">${x.coverImage.medium? `<img src="${esc(x.coverImage.medium)}" alt="" loading="lazy">`:'<i></i>'}<span><b>${esc(t)}</b><small>${esc([REL[x.status]||'',x.chapters? x.chapters+' ch':'',x.genres.slice(0,3).join(', ')].filter(Boolean).join(' · '))}</small>${have? '<br><em>Already in your library</em>':''}</span></button>` }).join(''):'<p>No matches. Try another spelling.</p>'
    },true);
    dlg.addEventListener('click',async e => {
      const b=nv&&e.target.closest&&e.target.closest('#al_res [data-i]'); if(!b) return;
      e.stopImmediatePropagation();
      if(!ready) return;
      const x=found[+b.dataset.i]; if(!x) return;
      const t=x.title.english||x.title.romaji;
      if(list.some(m => m.mal&&nid(m.mal)===x.id)) { $2('#note').textContent=t+' is already in your library.'; dlg.close(); return }
      b.disabled=true;
      const now=Date.now(),fin=x.status==='FINISHED'&&x.chapters>0;
      const m=clean({ title: t,mal: x.id,genre: x.genres.join(', '),status: 'Backlog',rel: REL[x.status]||'',latest: x.chapters||'',total: fin? x.chapters:'',read: 0,desc: x.desc,added: now,updated: now,kind: TRK.cur()||TRK.def() });
      let cv=false;
      try {
        const d=await shrink(await fetchCover([x.coverImage.large,x.coverImage.medium])),k='c'+now.toString(36)+Math.random().toString(36).slice(2,6);
        if(await putCover(k,d)) { m.cover=k; cv=true }
      } catch(_) { }
      list.push(m); save();
      $2('#note').textContent='Added '+t+(cv? '.':' without a cover (it couldn’t be downloaded).');
      dlg.close()
    },true)
  }

  /* ---- Sync: check MyAnimeList for status and chapter count of linked novels ---- */
  let busy=false;
  document.addEventListener('click',async e => {
    if(!e.target.closest||!e.target.closest('#sync_b')||!nov()) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if(busy||SYNC.al||!ready) return;
    const items=list.filter(m => m.mal&&TRK.ok(m)),note=$2('#note');
    if(!items.length) { note.textContent='No linked novels yet. Use the search button to add novels first.'; return }
    busy=SYNC.al=1; SYNC.ae=false; syncUI();
    let ch=0,done=0,cv=0,miss=0;
    try {
      for(const m of items) {
        note.textContent='Checking for updates… '+(++done)+' of '+items.length;
        const d=await detail(m.mal),rel=REL[d.status]||m.rel,n=d.chapters||0;
        let c=false;
        if(rel&&rel!==m.rel) { m.rel=rel; c=true }
        if(n>(+m.latest||0)) { m.latest=n; c=true }
        if(!hasCover(m)&&d.covers&&d.covers.length) {
          note.textContent='Getting cover… '+done+' of '+items.length;
          try {
            const cd=await shrink(await fetchCover(d.covers)),ck='c'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
            if(await putCover(ck,cd)) { m.cover=ck; c=true; cv++ } else miss++
          } catch(_) { miss++ }
        }
        if(c) { m.updated=Date.now(); ch++ }
        await sleep(420)
      }
      if(ch) save();
      note.textContent=(ch? 'Updated '+ch+' novel'+(ch>1? 's':'')+(cv? ' ('+cv+' cover'+(cv>1? 's':'')+' added)':'')+'.':'Checked '+items.length+' novel'+(items.length>1? 's':'')+'. Nothing new.')+(miss? ' '+miss+' cover'+(miss>1? 's':'')+' couldn’t be downloaded.':'')
    } catch(x) {
      SYNC.ae=true;
      note.textContent='Couldn’t finish checking for updates ('+((x&&x.message)||'network error')+'). '+(ch? 'Earlier updates were kept.':'');
      if(ch) save()
    } finally { busy=false; SYNC.al=0; syncUI() }
  },true);

  /* ---- wording follows the page you are on ---- */
  const ui=() => {
    const n=nov(),al=$2('#al_b'),sy=$2('#sync_b'),h=$2('#lib .head h2');
    if(al) { const t=n? 'Find a webnovel':'Find on AniList'; al.title=t; al.setAttribute('aria-label',t) }
    if(sy&&n) { const t=(sy.title||'').replace(/AniList/g,'Kitsu / MyAnimeList'); sy.title=t; sy.setAttribute('aria-label',t) }
    if(h) h.textContent=window.TRK&&TRK.name()? TRK.name():'Your library'
  };
  const su0=syncUI; syncUI=function() { su0.apply(this,arguments); ui() };
  const dr0=draw; draw=function() { const r=dr0.apply(this,arguments); ui(); return r };
  ui()
})();
