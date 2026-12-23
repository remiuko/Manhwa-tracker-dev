/* Manhwa shelf - CSV/Comix import, merge, export, review draft modes */
/**
 * Downloads a backup file.
 *
 * Args:
 *   name (string): File name.
 *   text (string): File contents.
 */
async function dl(name,text) {
  if(!dl_) return;
  try {
    await dl_.save({ filename: name,data: text })
  } catch(e) {
    warn('The download didn’t go through.')
  }
}

function titleBackupRecord(m) {
  const image=k => {
    const d=covers[k];
    if(!(typeof d==='string'&&d.startsWith('data:image/'))) throw new Error('A referenced title image is missing. Save the image again before creating a complete backup.');
    return d
  };
  const gallery=[...new Set(extra(m))].filter(k => k!==m.cover);
  const review=[...new Set([...(m.reviews||[]).flatMap(r => r.attachments||[]),...(m.reviewDraft?.attachments||[])])].filter(k => k!==m.cover&&!gallery.includes(k));
  return { ...m,
    coverData: m.cover?image(m.cover):'',
    galleryData: gallery.map(k => [k,image(k)]),
    reviewImageData: review.map(k => [k,image(k)])
  }
}
/* A backup can repeat one image key across title/gallery/review fields.
   Keep one persistence operation per key and reject conflicting payloads. */
function showcaseBackupRecord() {
  let items=[];
  try { items=JSON.parse(covers.showcase||'[]') } catch(e) { throw new Error('Showcase metadata could not be read.'); }
  if(!Array.isArray(items)) throw new Error('Showcase metadata is invalid.');
  const records=items.map(x => {
    if(!x||! /^[\w-]+$/.test(x.id)||!Number.isFinite(+x.w)||+x.w<=0||!Number.isFinite(+x.h)||+x.h<=0)
      throw new Error('A Showcase entry is invalid.');
    const full=covers[x.id],thumb=covers[x.id+'t'];
    if(!/^data:image\//.test(full||'')||!/^data:image\//.test(thumb||''))
      throw new Error('A Showcase image is missing. Save it again before creating a complete backup.');
    return { item:{id:x.id,w:x.w,h:x.h,k:x.k||''},full,thumb };
  });
  return { _shelfBackup:'showcase-v1',showcaseData:records };
}

/* Imported backup keys may already exist in the cloud with older bytes.
   Re-key every imported image and rewrite all references so sync treats the
   restored payloads as new immutable objects instead of silently skipping them. */
function rekeyBackupImages(items,pics,restoreItems,showcase) {
  const keys=new Map(),used=new Set();
  let serial=0;
  const fresh=() => {
    let key;
    do { key='c'+Date.now().toString(36)+(serial++).toString(36)+Math.random().toString(36).slice(2,7) }
    while(used.has(key));
    used.add(key);
    return key
  };
  /* Showcase thumbnails use the established base-key + "t" convention. */
  for(const item of showcase||[]) {
    const id=fresh();
    keys.set(item.id,id);
    keys.set(item.id+'t',id+'t');
    used.add(id+'t');
  }
  for(const [key] of pics) if(!keys.has(key)) keys.set(key,fresh());
  const remap=key=>keys.get(key)||key;
  const mapItem=item=>{
    if(item.cover) item.cover=remap(item.cover);
    if(typeof item.gallery==='string')
      item.gallery=item.gallery.split(',').map(remap).join(',');
    for(const review of item.reviews||[])
      if(Array.isArray(review.attachments)) review.attachments=review.attachments.map(remap);
    if(Array.isArray(item.reviewDraft?.attachments))
      item.reviewDraft.attachments=item.reviewDraft.attachments.map(remap)
  };
  items.forEach(mapItem);
  restoreItems.forEach(entry=>{
    entry.pics=entry.pics.map(([key,data])=>[remap(key),data])
  });
  return {
    pics:pics.map(([key,data])=>[remap(key),data]),
    showcase:Array.isArray(showcase)?showcase.map(item=>({...item,id:remap(item.id)})):showcase
  }
}

function addBackupPicture(entries,seen,k,d) {
  if(!/^[\w-]+$/.test(k)||!/^data:image\//.test(d||'')) return false;
  if(seen.has(k)) {
    if(seen.get(k)!==d) throw new Error('The backup contains conflicting image data for the same image key.');
    return false;
  }
  seen.set(k,d);
  entries.push([k,d]);
  return true;
}
$('#xj').onclick=async() => {
  try {
    // Serialise one title at a time. The Blob preserves the existing title-array
    // JSON format without constructing a second full array of expanded objects.
    const parts=['['];
    for(let i=0;i<list.length;i++) {
      if(i) parts.push(',');
      parts.push(JSON.stringify(titleBackupRecord(list[i])))
    }
    parts.push(','+JSON.stringify(showcaseBackupRecord()));
    parts.push(']');
    await dl('manhwa-backup.json',new Blob(parts,{type:'application/json'}),'application/json')
  } catch(e) { warn('Couldn’t create the backup. Check available storage and try again.') }
};

function csvBackupParts(items=list) {
  const cell=v=>'"'+String(v).replace(/"/g,'""')+'"';
  const parts=['\ufeff'+FIELDS.map(cell).join(',')+'\r\n'];
  for(const m of items) {
    parts.push(FIELDS.map(k=>cell(['reviews','reviewDraft'].includes(k)?JSON.stringify(m[k]??(k==='reviews'? []:null)):m[k])).join(',')+'\r\n')
  }
  return parts
}
$('#xc').onclick=() => dl('manhwa-backup.csv',new Blob(csvBackupParts(),{type:'text/csv;charset=utf-8'}));
$('#xr').onclick=async()=>{
  const library=window.getCorruptLibraryRaw?.(),images=window.getCorruptCoversRaw?.();
  let exported=0;
  if(typeof library==='string'){
    await dl('manhwa-library-raw-recovery.json',new Blob([library],{type:'application/json'}));
    exported++
  }
  if(typeof images==='string'){
    await dl('manhwa-covers-raw-recovery.json',new Blob([images],{type:'application/json'}));
    exported++
  }
  if(!exported) warn('The original raw storage data is no longer available in this session.')
};

/* App-data backup is separate from the title backup so the existing, widely
   compatible title-array JSON format remains unchanged. Never export auth,
   cloud-session or sync-account metadata. */
const APP_DATA_KEYS=new Set([KEY+'.tags',KEY+'.trackers',KEY+'.trackerCur','manhwa.arena.v2',...['name','theme','mode','custom','cols','order','hide','match','showcase','anim','view','q','vis','layout','smart'].map(k=>'shelf.dev.ui.'+k)]);
const appDataKey=k=>APP_DATA_KEYS.has(k);
function makeAppDataBackup(storage=localStorage){
  const data={};
  for(let i=0;i<storage.length;i++){
    const k=storage.key(i);
    if(k&&appDataKey(k)) data[k]=storage.getItem(k);
  }
  return {format:'manhwa-shelf-app-data',version:1,createdAt:new Date().toISOString(),data};
}
function parseAppDataBackup(raw){
  const o=typeof raw==='string'?JSON.parse(raw):raw;
  if(!o||o.format!=='manhwa-shelf-app-data'||o.version!==1||!o.data||typeof o.data!=='object'||Array.isArray(o.data)) throw new Error('This is not a supported app-data backup.');
  const keys=Object.keys(o.data);
  if(keys.length>100) throw new Error('The backup contains too many settings.');
  let bytes=0;const data={};
  for(const k of keys){
    const v=o.data[k];
    if(!appDataKey(k)||typeof v!=='string'||v.length>5*1024*1024) throw new Error('The backup contains an unsupported setting.');
    bytes+=k.length+v.length;
    if(bytes>20*1024*1024) throw new Error('The backup is too large to import.');
    data[k]=v;
  }
  return data;
}
function restoreAppDataBackup(data,storage=localStorage){
  const before=new Map(Object.keys(data).map(k=>[k,storage.getItem(k)]));
  try{Object.entries(data).forEach(([k,v])=>storage.setItem(k,v))}
  catch(e){
    for(const [k,v] of before) try{if(v===null)storage.removeItem(k);else storage.setItem(k,v)}catch(_){}
    throw e;
  }
  return Object.keys(data).length;
}
$('#xa').onclick=async()=>{
  try{await dl('manhwa-app-data.json',JSON.stringify(makeAppDataBackup(),null,2),'application/json')}
  catch(e){warn('Couldn’t create the app-data backup. Check available storage and try again.')}
};
$('#ia').onclick=()=>$('#af').click();
$('#af').onchange=async e=>{
  const f=e.target.files?.[0];if(!f)return;
  try{
    const data=parseAppDataBackup(await f.text()),n=Object.keys(data).length;
    if(!n){warn('This backup contains no app settings or custom data.');return}
    if(!confirm('Restore '+n+' settings and app-data entries? Existing matching settings on this device will be replaced. Your library, covers and cloud sign-in will not be changed.'))return;
    restoreAppDataBackup(data);
    alert('Restored '+n+' app-data entries. The page will now reload to apply them.');
    location.reload();
  }catch(err){warn(err.message||'That app-data backup couldn’t be restored.')}
  finally{e.target.value=''}
};


/**
 * Parses a CSV backup.
 *
 * Args:
 *   s (string): File text.
 *
 * Returns:
 *   Array: Title records.
 */
function parseCSV(s) {
  if(typeof s!=='string') throw new TypeError('CSV content must be text');
  s=s.replace(/^\ufeff/,'');

  const rows=[];
  let row=[],field='',quoted=false,closed=false,atFieldStart=true;
  const pushField=() => {
    row.push(field);
    field='';
    closed=false;
    atFieldStart=true
  };
  const pushRow=() => {
    pushField();
    if(row.some(v => v!=='')) rows.push(row);
    row=[]
  };

  for(let i=0;i<s.length;i++) {
    const ch=s[i];
    if(quoted) {
      if(ch==='\"') {
        if(s[i+1]==='\"') {
          field+='\"';
          i++
        } else {
          quoted=false;
          closed=true
        }
      } else field+=ch;
      continue
    }

    if(closed) {
      if(ch===',') pushField();
      else if(ch==='\n'||ch==='\r') {
        if(ch==='\r'&&s[i+1]==='\n') i++;
        pushRow()
      } else throw new Error('Unexpected character after a quoted CSV field');
      continue
    }

    if(ch==='\"') {
      if(!atFieldStart) throw new Error('Unexpected quote inside an unquoted CSV field');
      quoted=true;
      atFieldStart=false
    } else if(ch===',') pushField();
    else if(ch==='\n'||ch==='\r') {
      if(ch==='\r'&&s[i+1]==='\n') i++;
      pushRow()
    } else {
      field+=ch;
      atFieldStart=false
    }
  }

  if(quoted) throw new Error('Unclosed quoted CSV field');
  if(field!==''||row.length||closed) pushRow();
  if(!rows.length) throw new Error('CSV is empty');

  const canonical=new Map(FIELDS.map(k => [k.toLowerCase(),k]));
  const h=rows.shift().map(k => {
    const key=k.trim().toLowerCase();
    return canonical.get(key)||key
  });
  const folded=h.map(k => k.toLowerCase());
  if(folded.some(k => !k)||new Set(folded).size!==folded.length) throw new Error('CSV headers must be unique and non-empty');
  if(!folded.includes('title')) throw new Error('CSV is missing the title column');
  return rows.map(r => {
    if(r.length>h.length&&r.slice(h.length).some(v => v!=='')) throw new Error('CSV row has more values than its header');
    return Object.fromEntries(h.map((k,i) => [k,r[i]??'']))
  })
}

const norm=t => String(t).toLowerCase().replace(/(\.\.\.|…)$/,'').replace(/[^\p{L}\p{N}]/gu,'');


/**
 * Reads a Comix Excel export.
 *
 * Args:
 *   buf (ArrayBuffer): File contents.
 *
 * Returns:
 *   Array: Title records.
 */
function parseComix(buf) {
  const wb=XLSX.read(buf,{ type: 'array' });
  const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{ defval: '' });

  if(!rows.length||!('title' in rows[0])||!('chapter' in rows[0])) throw 0;
  return comixRows(rows)
}

const comixLike=a => Array.isArray(a)&&a.length>0&&a[0]&&typeof a[0]==='object'&&'title' in a[0]&&'chapter' in a[0]&&!('reviews' in a[0])&&!('read' in a[0]);

function comixRows(rows) {
  const key=t => String(t).toLowerCase().replace(/[^a-z]/g,'');

  return rows.map(r => ({ title: String(r.title).replace(/â€¦/g,'…'),read: r.chapter,status: ST.find(a => key(a)===key(r.folder))||(['marinating','onhold','plantoread'].includes(key(r.folder))? 'Backlog':''),al: (String(r.url_al||'').match(/manga\/(\d+)/)||[])[1]||'' }))
}


/**
 * Merges a Comix import into the library, matching by AniList ID, then title.
 *
 * Args:
 *   inc (Array): Imported records.
 *
 * Returns:
 *   Object: Merged list and change counts.
 */
function merge(inc) {
  const out=list.map(m => ({ ...m }));
  let up=0,add=0;
  const kept=[],seen=new Set();
  for(const n of inc) {
    const k=norm(n.title);
    if(!k) continue;

    const m=(n.al&&out.find(o => String(o.al)===String(n.al)))||out.find(o => norm(o.title)===k&&(!n.al||!o.al))||out.find(o => /(\.\.\.|…)$/.test(o.title)&&k.startsWith(norm(o.title)))||out.find(o => norm(o.title)===k&&!seen.has(o));

    if(!m) {
      const t=Date.now();
      {
        const c=clean({ ...n,added: t,updated: t });
        out.push(c);
        seen.add(c)
      }
      add++;
      continue
    }
    seen.add(m);
    const was=JSON.stringify(m);
    if(/(\.\.\.|…)$/.test(m.title)) m.title=n.title;

    if(n.status) m.status=n.status;
    if(n.al) m.al=n.al;
    if(+n.read>(+m.read||0)) {
      m.read=+n.read;
      m.readAt=Date.now()
    } else if(+n.read>0&&+n.read<+m.read) kept.push(`${m.title} (${m.read}, Comix ${n.read})`);
    if(JSON.stringify(m)!==was) {
      m.updated=Date.now();
      up++
    }
  }
  return { out,up,add,kept,gone: out.filter(m => !seen.has(m)&&!m.title.startsWith('Demo · ')).sort((a,b) => a.title.localeCompare(b.title)) }
}

function askRemove(r) {
  const d=$('#rmd'),g=r.gone,n=g.length,sel=new Set(imp&&imp.drop||[]);
  let qs='';

  const rated=m => avg(m)!==null||m.reviews.length>0,pl=(k,w) => k+' '+w+(k>1? 's':'');

  const paint=() => {
    const h=fuzzy(qs,() => g.map(x => x.title)),v=g.map((m,i) => [m,i]).filter(([m,i]) => !h||h.has(i));

    d.querySelector('.rml').innerHTML=v.map(([m,i]) => {
      const a=avg(m);
      return `<label><input type="checkbox" data-i="${i}" ${sel.has(i)? 'checked':''}><span class="rt2">${esc(m.title)}<small>${m.status} · Ch. ${m.read===''? '–':m.read}</small></span>${a!==null? `<em>★ ${a.toFixed(1)}</em>`:'<i class="nr">Not rated</i>'}${m.reviews.length? `<b class="w">${pl(m.reviews.length,'review')}</b>`:''}</label>`
    }).join('')||'<p class="empty" style="padding:10px">No matches.</p>';

    d.querySelector('.rmgo').textContent=sel.size? 'Remove '+pl(sel.size,'title'):'Keep all';
    d.querySelector('.rmc').textContent=sel.size+' of '+n+' selected'
  };

  d.innerHTML=`<h3>${pl(n,'title')} not in this Comix export</h3><p>Tick the ones to remove. Nothing is deleted until you tap Apply on the import button. Titles with a score or reviews show them so you can spot ones worth keeping.</p><input type="search" class="rms" placeholder="Filter these titles" aria-label="Filter these titles"><div class="rmt"><button type="button" data-a="all">Select all</button><button type="button" data-a="unr">Select unrated</button><button type="button" data-a="none">Clear</button><span class="rmc"></span></div><div class="rml"></div><div class="rma"><button type="button" data-a="close">Close</button><button type="button" class="dng rmgo" data-a="go"></button></div>`;

  const vis=() => {
    const h=fuzzy(qs,() => g.map(x => x.title));
    return g.map((m,i) => [m,i]).filter(([m,i]) => !h||h.has(i))
  };

  d.oninput=e => {
    if(e.target.classList.contains('rms')) {
      qs=e.target.value.trim().toLowerCase();
      paint()
    }
  };

  d.onchange=e => {
    const i=e.target.dataset.i;
    if(i==null) return;
    e.target.checked? sel.add(+i):sel.delete(+i);
    paint()
  };

  d.onclick=e => {
    const a=e.target.closest('[data-a]');
    if(!a) return;
    const k=a.dataset.a;

    if(k==='all') vis().forEach(([,i]) => sel.add(i)); else if(k==='unr') vis().forEach(([m,i]) => {
      if(avg(m)===null) sel.add(i)
    }); else if(k==='none') sel.clear();
    else if(k==='close') return d.close();
    else if(k==='go'&&imp) {
      const drop=new Set([...sel].map(i => g[i]));
      imp.drop=[...sel];
      imp.items=drop.size? r.out.filter(m => !drop.has(m)):r.out;
      imp.label=imp.base+(drop.size? `, ${drop.size} removed`:'');
      $('#im').textContent=imp.label;
      return d.close()
    }

    paint()
  };

  paint();
  d.showModal()
}

let imp=null;
$('#gb').onclick=() => {
  if(imp&&imp.r) askRemove(imp.r)
};
const IM='Import Comix / backup';

$('#im').onclick=async() => {
  if(!imp) return $('#file').click();
  if(!ready) return;
  const before=JSON.stringify(list),has=m => avg(m)!==null||(m.reviews||[]).length>0,lost=list.filter(has).length,kept=imp.items.filter(has).length;
  if(lost>kept&&!confirm('This replaces your library, and '+(lost-kept)+' rated or reviewed title'+(lost-kept>1? 's':'')+' would lose their ratings or reviews. Replace anyway?')) return;
  const imageWrites=[...imp.pics];
  if(Array.isArray(imp.showcase)) imageWrites.push(['showcase',JSON.stringify(imp.showcase)]);
  if(imageWrites.length&&!await putCovers(imageWrites)){
    warn('The backup images could not all be saved. Your library was not replaced. Check available storage, then tap Apply to retry.');
    return
  }
  list=imp.items;
  imp=null;
  $('#gb').hidden=true;
  $('#ir').hidden=true;
  $('#im').textContent=IM;
  $('#note').textContent='';
  save();
  if(window.shelfUndo&&before!==JSON.stringify(list)) window.shelfUndo(0,'Library updated. Undo restores your previous list.',before)
};

$('#ir').onclick=async()=>{
  if(!ready||!imp?.restoreItems?.length)return;
  const title=prompt('Enter the exact title to restore from this backup:');
  if(!title)return;
  let matches=imp.restoreItems.filter(x=>x.item.title.trim().toLowerCase()===title.trim().toLowerCase());
  if(matches.length>1){
    const kind=prompt('More than one title has that name. Enter its exact type (for example Manga or Manhwa):');
    if(!kind)return;
    matches=matches.filter(x=>String(x.item.kind||'').toLowerCase()===kind.trim().toLowerCase());
  }
  if(matches.length!==1)return warn(matches.length?'That title is still ambiguous. Include its exact type.':'That title was not found in the selected backup.');
  const selected=matches[0],item=selected.item;
  if(list.some(m=>(m.kind||'')+'|'+String(m.title||'').trim().toLowerCase()===(item.kind||'')+'|'+String(item.title||'').trim().toLowerCase()))
    return warn('That title is already in your library. The existing entry has not been changed.');
  if(typeof window.restoreCloudTitle!=='function')
    return warn('Cloud restore is unavailable. Sign in to cloud sync and reload this page before restoring.');
  if(!confirm('Restore “'+item.title+'” and publish its restored state to your signed-in cloud account? Save its images first. Make sure every device using this library has been updated before restoring.'))return;
  warn('Saving title images…');
  for(const [k,d] of selected.pics){
    if(!await putCover(k,d))return warn('An image could not be saved. The title was not restored. Retry after checking your storage connection.');
  }
  try{
    await window.restoreCloudTitle(item);
    warn('Restore recorded. The title will appear after cloud sync completes. If sync reports a conflict, sync this device and retry.');
  }catch(e){warn('Restore stopped: '+e.message)}
};

$('#file').onchange=async e => {
  const file=e.target.files[0];
  if(!file) return;
  $('#gb').hidden=true;
  $('#ir').hidden=true;
  try {
    const x=/\.xlsx$/i.test(file.name),s=x? await file.arrayBuffer():await file.text();
    if(!ready) throw 0;
    const rawj=x? null:(/\.csv$/i.test(file.name)? parseCSV(s):JSON.parse(s)),cm=x? parseComix(s):(comixLike(rawj)? comixRows(rawj):null);

    if(cm) {
      const r=merge(cm),low=r.kept.length? ' Kept your higher chapter for: '+r.kept.join('; ')+'.':'';
      if(!r.up&&!r.add&&!r.gone.length) {
        $('#note').textContent='Already up to date.'+low;
        return
      }

      imp={ items: r.out,pics: [] };
      imp.label=`Apply: ${r.up} updated, ${r.add} new`;
      imp.base=imp.label;
      imp.r=r;
      $('#im').textContent=imp.label;
      $('#gb').hidden=!r.gone.length;
      $('#gb').textContent=`Review ${r.gone.length} not in Comix`;
      $('#note').textContent='Scores, notes and covers are kept. Tap Apply to save.'+low;
      if(r.gone.length) askRemove(r)
    }
    else {
      const raw=rawj,pics=[],restoreItems=[],seenPics=new Map();
      if(!Array.isArray(raw)) throw new Error('Backup must contain a title array.');
      const showcaseRecords=raw.filter(o => o&&o._shelfBackup==='showcase-v1');
      if(showcaseRecords.length>1) throw new Error('The backup contains duplicate Showcase records.');
      const showcaseRecord=showcaseRecords[0];
      let showcase=null;
      if(showcaseRecord) {
        if(!Array.isArray(showcaseRecord.showcaseData)) throw new Error('Showcase backup data is invalid.');
        showcase=[];
        const showcaseIds=new Set();
        for(const record of showcaseRecord.showcaseData) {
          const x=record?.item;
          if(!x||!/^[\w-]+$/.test(x.id)||showcaseIds.has(x.id)||!Number.isFinite(+x.w)||+x.w<=0||!Number.isFinite(+x.h)||+x.h<=0)
            throw new Error('A Showcase backup entry is invalid.');
          if(!/^data:image\//.test(record.full||'')||!/^data:image\//.test(record.thumb||''))
            throw new Error('A Showcase image is missing or invalid in this backup.');
          showcaseIds.add(x.id);
          addBackupPicture(pics,seenPics,x.id,record.full);
          addBackupPicture(pics,seenPics,x.id+'t',record.thumb);
          showcase.push({id:x.id,w:+x.w,h:+x.h,k:typeof x.k==='string'?x.k:''});
        }
      }
      const n=raw.filter(o => !(o&&o._shelfBackup==='showcase-v1')).map(o => {
        const item={ ...o },titlePics=[],titleSeen=new Map();
        if(/\.csv$/i.test(file.name)) {
          for(const k of ['reviews','reviewDraft']) if(typeof item[k]==='string') {
            try { item[k]=JSON.parse(item[k]) } catch(_) { if(k==='reviewDraft') item[k]=null }
          }
        }
        const m=clean(item);
        if(!/^[\w-]*$/.test(m.cover)) m.cover='';
        if(m.cover) {
          addBackupPicture(pics,seenPics,m.cover,o.coverData);
          addBackupPicture(titlePics,titleSeen,m.cover,o.coverData)
        }
        for(const [k,d] of [...(Array.isArray(o.galleryData)? o.galleryData:[]),...(Array.isArray(o.reviewImageData)? o.reviewImageData:[])]) {
          addBackupPicture(pics,seenPics,k,d);
          addBackupPicture(titlePics,titleSeen,k,d)
        }
        if(m.title)restoreItems.push({item:m,pics:titlePics});
        return m
      }).filter(m => m.title);

      if(!n.length) throw 0;
      const rekeyed=rekeyBackupImages(n,pics,restoreItems,showcase);
      imp={ items: n,pics:rekeyed.pics,restoreItems,showcase:rekeyed.showcase };
      $('#im').textContent=`Replace list with ${n.length} titles`;
      $('#ir').hidden=!/\.json$/i.test(file.name)||!restoreItems.length
    }
  }
  catch(x) {
    warn('That file couldn’t be read. Use a Comix Excel export or a backup from this app.')
  }
  e.target.value=''
};


const DEMOS=[
  { n: 'Rollercoaster Knight',s: 'Completed',rel: 'Completed',read: 150,total: 150,done: 150,r: [[10,8,['Great art'],['Slow start']],[40,6,[],['Repetitive arcs']],[75,8.5,['Great art','Epic fights'],[]],[110,5.5,[],['Rushed pacing','Repetitive arcs']],[150,7,['Great art','Strong ending'],['Rushed pacing']]] },
  { n: 'Bad Good Bad',s: 'Reading',rel: 'Ongoing',read: 120,latest: 135,r: [[20,5,[],['Slow start']],[70,8.5,['Great pacing'],[]],[120,5.25,[],['Pacing issues']]] },
  { n: 'Good Good Bad',s: 'Reading',rel: 'Ongoing',read: 98,latest: 110,r: [[15,8.5,['Great art'],[]],[40,8.25,['Great art'],[]],[70,8.5,['Great art','Strong cast'],[]],[98,5.5,[],['Cliche rivals']]] },
  { n: 'Redemption Arc',s: 'Reading',rel: 'Ongoing',read: 60,latest: 75,r: [[8,4,[],['Weak lead']],[25,5.5,[],['Weak lead']],[45,7,['Better pacing'],[]],[60,8.5,['Great payoff'],[]]] },
  { n: 'Fall From Grace',s: 'Dropped',rel: 'Ongoing',read: 90,latest: 140,r: [[10,9,['Great worldbuilding'],[]],[35,8,['Great worldbuilding'],[]],[60,6.5,[],['Repetitive arcs']],[90,5,[],['Repetitive arcs','Poor dialogue']]] },
  { n: 'Steady Hand',s: 'Reading',rel: 'Ongoing',read: 120,latest: 130,r: [[30,8.5,['Great art'],[]],[60,8.75,['Great art'],[]],[90,8.5,['Great art'],[]],[120,8.75,['Great art'],[]]] }];

$('#dm').onclick=() => {
  if(!ready) return;
  const k=list.filter(m => m.title.startsWith('Demo · ')).length%DEMOS.length,D=DEMOS[k],K=['art','characters','story','world'],now=Date.now();

  const rv=D.r.map(([ch,v,g,b],i) => {
    const base=Math.floor(v),x=Math.round((v-base)*4),c={};
    K.forEach((q,j) => c[q]=Math.min(10,base+(j<x? 1:0)));
    return { id: 'demo'+k+'_'+i,t: now-(D.r.length-i)*864e5*7,ch,mode: 'Reading',context: '',...c,text: 'Demo review at chapter '+ch+'.',good: g,bad: b,attachments: [] }
  });

  list.push(clean({ title: 'Demo · '+D.n,status: D.s,rel: D.rel,read: D.read,total: D.total??'',latest: D.latest??'',doneAt: D.done??'',added: now,updated: now,reviews: rv }));
  save();
  location.hash='#t-'+(list.length-1)
};

$('#dx').onclick=() => {
  if(!ready) return;
  list=list.filter(m => !m.title.startsWith('Demo · '));
  location.hash='';
  save()
};

$('#ij').onclick=() => $('#jf').click();
$('#jf').onchange=async e => {
  if(!e.target.files[0]) return;
  if(!/\.json$/i.test(e.target.files[0].name)) {
    warn('Choose a .json backup file.');
    e.target.value='';
    return
  }
  warn('');
  await $('#file').onchange(e);
  if(imp) $('#note').textContent='Tap “Replace list” to finish importing.';
  if(imp) $('#im').scrollIntoView({ block: 'center' })
};

function normalDraft(x) {

  if(!x||typeof x!=='object') return null;

  const n=v => v===''||v==null? '':Math.min(10,Math.max(1,+v||1));

  return { id: String(x.id||''),t: +x.t||0,ch: x.ch??'',mode: String(x.mode||'Reading'),context: String(x.context||''),characters: n(x.characters),art: n(x.art),story: n(x.story),world: n(x.world),text: String(x.text||'').slice(0,5000),good: Array.isArray(x.good)? x.good.slice(0,30):[],bad: Array.isArray(x.bad)? x.bad.slice(0,30):[],attachments: Array.isArray(x.attachments)? x.attachments.filter(k => /^[\w-]+$/.test(k)).slice(0,12):[] };

}

const MODES=['Reading','Finished','Re-reading'];

function revs(r) {
  let a=r.reviews;
  if(typeof a==='string') try {
    a=JSON.parse(a)
  } catch(e) {
    a=[]
  }
  if(!Array.isArray(a)) return [];
  const n=v => {
    v=v===''||v==null? NaN:+v;
    return Number.isFinite(v)&&v>=0? v:''
  },tg=x => (Array.isArray(x)? x:[]).map(t => String(t).trim().slice(0,60)).filter(Boolean).slice(0,20);

  return a.filter(x => x&&typeof x==='object').slice(0,300).map((x,i) => ({ id: typeof x.id==='string'&&/^[\w-]+$/.test(x.id)? x.id:'r'+i,t: n(x.t)||0,ch: n(x.ch),mode: MODES.includes(x.mode)? x.mode:MODES.includes(x.context)? x.context:'Reading',context: MODES.includes(x.context)? '':String(x.context||''),...Object.fromEntries(CATS.map(k => [k,n(x[k])===''? '':Math.min(10,n(x[k]))])),text: String(x.text||'').slice(0,5000),good: tg(x.good),bad: tg(x.bad),pinned: x.pinned===true||x.pinned==='true',attachments: (Array.isArray(x.attachments)? x.attachments:[]).filter(k => /^[\w-]+$/.test(k)).slice(0,12) })).filter(x => x.text.trim()||x.good.length||x.bad.length||x.attachments.length||CATS.some(k => x[k]!==''))
}

const CN={ characters: 'Characters',art: 'Art',story: 'Story',world: 'Worldbuilding' },f1=v => v===null||v===''? '–':String(+(+v).toFixed(1)).replace(/\.0$/,''),when=t => +t? new Date(+t).toLocaleDateString('en-GB'):'';

let draft=null,armR=null,armD=false,prOn=false;

const defaultTags={ good: [],bad: [] };

function tagBank(k) {
  try {
    const saved=JSON.parse(localStorage.getItem(KEY+'.tags')||'{}');
    return [...new Set([...(defaultTags[k]||[]),...(Array.isArray(saved[k])? saved[k]:[])])]
  } catch(e) {
    return defaultTags[k]||[]
  }
}

function saveTag(k,t) {
  try {
    const saved=JSON.parse(localStorage.getItem(KEY+'.tags')||'{}');
    saved[k]=[...new Set([...(saved[k]||[]),t])];
    localStorage.setItem(KEY+'.tags',JSON.stringify(saved))
  } catch(e) { }
}

const blank=i => ({ i,id: '',t: 0,ch: '',mode: 'Reading',context: '',characters: '',art: '',story: '',world: '',text: '',good: [],bad: [],attachments: [] });

function reviewDraft(m) {
  return normalDraft(m.reviewDraft)||blank(cur())
}

const barCss=v => {
  v=+v;
  return v>0? `width:${Math.min(10,v)*10}%;background:${v<6? '#EF4444':v<7.5? '#F59E0B':'#22C55E'}`:'width:0'
};

function paintOv() {
  const v=avg(draft),o=$('#dov'),u=$('#dob');
  if(o) o.textContent=v===null? '–':f1(v);
  if(u) u.style.cssText=barT(v)
}


