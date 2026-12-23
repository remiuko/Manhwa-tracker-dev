/* Shelf cloud sync (Supabase). Local-first: IndexedDB stays the app's store. Syncs titles and covers. */
(() => {
  /* The GitHub Pages development copy is intentionally local-only. It must never
     read or write the production Supabase project used by the primary website. */
  if(typeof location!=='undefined'&&location.pathname.startsWith('/Manhwa-tracker-dev/')) {
    window.cloudPanel=el=>{
      const host=document.createElement('section');
      host.id='cl_box';
      host.innerHTML='<h3>Cloud sync disabled on development</h3><p>This isolated development copy uses separate local browser storage. Cloud sync is intentionally disabled here to protect the primary library.</p>';
      el.appendChild(host);
    };
    window.restoreCloudTitle=async()=>{throw new Error('Cloud restore is disabled on the isolated development site.')};
    return;
  }
  const URL_='https://puryxaeqlbyetblezbir.supabase.co',PUB='sb_publishable_CzMcFAo-DSJ7G0i6uWspxQ_sTj6HdvX';
  const LIB='data/users/me/shelf',COV=LIB+'/covers/',SES='shelf.cloud.session',META='shelf.cloud.meta',ADOPT='shelf.cloud.adopt.pending';
  const get=k=>{try{return JSON.parse(localStorage.getItem(k))}catch(_){return null}};
  const put=(k,v)=>v?localStorage.setItem(k,JSON.stringify(v)):localStorage.removeItem(k);
  let busy=false,status='',adoptionRequired=false;

  const say=t=>{status=t;const e=document.getElementById('cl_status');if(e)e.textContent=t};
  async function call(path,{method='GET',body,token,prefer,responseMeta}={}){
    const h={apikey:PUB,'Content-Type':'application/json'};
    if(token)h.Authorization='Bearer '+token;
    if(prefer)h.Prefer=prefer;
    const r=await fetch(URL_+path,{method,headers:h,body:body&&JSON.stringify(body)});
    if(responseMeta){responseMeta.status=r.status;responseMeta.contentRange=r.headers?.get?.('content-range')||null}
    const t=await r.text();let j=null;
    if(t){try{j=JSON.parse(t)}catch(_){throw new Error('The server returned an invalid JSON response.')}}
    if(!r.ok)throw new Error(j?.msg||j?.message||j?.error_description||'Request failed ('+r.status+')');
    return j;
  }
  const keep=j=>put(SES,{access:j.access_token,refresh:j.refresh_token,exp:Date.now()+j.expires_in*1000,email:j.user.email,id:j.user.id});
  async function token(){
    let s=get(SES);
    if(!s)return null;
    if(Date.now()>s.exp-60000){keep(await call('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:s.refresh}}));s=get(SES)}
    return s.access;
  }

  const hash=s=>{let h=5381;for(let i=0;i<s.length;i++)h=(h*33^s.charCodeAt(i))>>>0;return h+':'+s.length};
  const keyOf=m=>(m.kind||'')+'|'+String(m.title||'').trim().toLowerCase();
  const identities=items=>[...new Set((Array.isArray(items)?items:[]).map(keyOf))].sort();
  function merge(a,b){
    const map=new Map(a.map(m=>[keyOf(m),m]));
    b.forEach(m=>{const o=map.get(keyOf(m));if(!o||(+m.updated||0)>(+o.updated||0))map.set(keyOf(m),m)});
    return [...map.values()];
  }
  const readLib=async()=>(await run('readonly',o=>o.get(LIB)))?.items||null;

  function parseContentRange(value){
    if(typeof value!=='string')throw new Error('Cloud metadata pagination stopped: Content-Range is missing.');
    if(value.trim()==='*/0')return {start:0,end:-1,total:0,empty:true};
    const m=/^(\d+)-(\d+)\/(\d+)$/.exec(value.trim());
    if(!m)throw new Error('Cloud metadata pagination stopped: Content-Range is invalid or incomplete.');
    const start=Number(m[1]),end=Number(m[2]),total=Number(m[3]);
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||!Number.isSafeInteger(total)||start!==0||end<start||total<=end)
      throw new Error('Cloud metadata pagination stopped: Content-Range is inconsistent.');
    return {start,end,total};
  }
  function validateTombstone(row){
    if(!row||typeof row.path!=='string'||!/^deleted\/[0-9a-f]+$/.test(row.path)||row.path.slice(8).length%2)
      throw new Error('Tombstone pagination stopped: an invalid deletion path was returned.');
    const key=dec(row.path.slice(8)),data=row.data;
    if(enc(key)!==row.path.slice(8)||!data||data.version!==1||data.key!==key||!Number.isFinite(data.deletedAt)||data.deletedAt<0)
      throw new Error('Tombstone pagination stopped: a deletion record failed validation.');
    return {path:row.path,key,deletedAt:data.deletedAt,version:1};
  }
  function filterTombstones(items,tombstones){
    if(!Array.isArray(items))return [];
    const blocked=new Set((Array.isArray(tombstones)?tombstones:[]).map(x=>x?.key).filter(x=>typeof x==='string'));
    return items.filter(item=>!blocked.has(keyOf(item)));
  }

  /* Versioned title state is the future authority for delete/restore decisions.
     It is deliberately pure until its live read/write protocol is integrated. */
  function validateTitleState(row){
    if(!row||typeof row.path!=='string'||!/^state\/[0-9a-f]+$/.test(row.path)||row.path.slice(6).length%2)
      throw new Error('Title state is invalid: its path is malformed.');
    const key=dec(row.path.slice(6)),data=row.data||row;
    if(enc(key)!==row.path.slice(6)||!data||data.key!==key
      ||!Number.isSafeInteger(data.version)||data.version<1
      ||!['deleted','restored'].includes(data.state))
      throw new Error('Title state is invalid: its identity, version or state is malformed.');
    if(data.state==='restored'&&(!data.item||typeof data.item!=='object'||Array.isArray(data.item)||keyOf(data.item)!==key))
      throw new Error('Title state is invalid: its restored title does not match its identity.');
    if(data.state==='deleted'&&Object.prototype.hasOwnProperty.call(data,'item'))
      throw new Error('Title state is invalid: a deletion record cannot contain a restored title.');
    return {path:row.path,key,version:data.version,state:data.state,...(data.state==='restored'?{item:data.item}:{})};
  }
  function resolveTitleStates(items,states,tombstones){
    if(!Array.isArray(items))throw new Error('Title-state resolution stopped: the library data is unavailable.');
    if(!Array.isArray(states))throw new Error('Title-state resolution stopped: the complete server-state read is unavailable.');
    if(!Array.isArray(tombstones))throw new Error('Title-state resolution stopped: the complete legacy deletion read is unavailable.');
    const result=new Map(items.map(item=>[keyOf(item),item]));
    const authoritative=new Map();
    for(const raw of Array.isArray(states)?states:[]){
      const state=validateTitleState(raw);
      if(authoritative.has(state.key))throw new Error('Title state is invalid: duplicate identity records were returned.');
      authoritative.set(state.key,state);
    }
    for(const [key,state] of authoritative){
      if(state.state==='deleted')result.delete(key);
      else result.set(key,state.item);
    }
    const legacy=new Set((Array.isArray(tombstones)?tombstones:[])
      .map(x=>x?.key).filter(key=>typeof key==='string'&&!authoritative.has(key)));
    for(const key of legacy)result.delete(key);
    return [...result.values()];
  }
  function createTitleStateTransition(current,expectedVersion,nextState,item,identityKey){
    if(!Number.isSafeInteger(expectedVersion)||expectedVersion<0)
      throw new Error('Title state transition rejected: expected version is invalid.');
    if(!['deleted','restored'].includes(nextState))
      throw new Error('Title state transition rejected: requested state is invalid.');
    const prior=current?validateTitleState(current):null;
    const actual=prior?.version||0;
    if(actual!==expectedVersion)
      throw new Error('Title state conflict: the title changed on another device.');
    const key=prior?.key||(typeof identityKey==='string'?identityKey:(item&&typeof item==='object'?keyOf(item):null));
    if(typeof key!=='string'||!key.length)
      throw new Error('Title state transition rejected: title identity is missing.');
    if(nextState==='restored'&&(!item||typeof item!=='object'||Array.isArray(item)||keyOf(item)!==key))
      throw new Error('Title state transition rejected: restored title identity does not match.');
    if(nextState==='deleted'&&item!==undefined)
      throw new Error('Title state transition rejected: deleted state cannot carry a title.');
    const data={key,version:actual+1,state:nextState};
    if(nextState==='restored')data.item=item;
    return {path:'state/'+enc(key),data};
  }
  /* Device metadata stores the last title-state version it actually observed.
     Sorted entries keep the baseline deterministic and easy to validate. */
  function validateStateVersionBaseline(value){
    if(!Array.isArray(value))throw new Error('Title-state baseline is invalid: expected a list.');
    let previous=null;
    return value.map(entry=>{
      if(!entry||typeof entry.key!=='string'||!entry.key.length
        ||!Number.isSafeInteger(entry.version)||entry.version<0
        ||(previous!==null&&entry.key<=previous))
        throw new Error('Title-state baseline is invalid: entries must have unique, sorted identities and non-negative integer versions.');
      previous=entry.key;
      return {key:entry.key,version:entry.version};
    });
  }
  function planTitleRestore(item,states){
    if(!item||typeof item!=='object'||Array.isArray(item)
      ||typeof item.title!=='string'||!item.title.trim())
      throw new Error('Title restore rejected: a valid title payload is required.');
    if(!Array.isArray(states))
      throw new Error('Title restore stopped: a complete server-state read is required.');
    const key=keyOf(item),current=new Map();
    if(!key||key==='|')throw new Error('Title restore rejected: the title identity is invalid.');
    for(const raw of states){
      const state=validateTitleState(raw);
      if(current.has(state.key))throw new Error('Title restore stopped: duplicate server states were returned.');
      current.set(state.key,state);
    }
    return {key,expectedVersion:current.get(key)?.version||0,item};
  }
  function createStateVersionBaseline(keys,states){
    if(!Array.isArray(keys))throw new Error('Title-state baseline cannot be created without title identities.');
    const unique=new Set();
    for(const key of keys){
      if(typeof key!=='string'||!key.length||unique.has(key))
        throw new Error('Title-state baseline cannot be created from invalid or duplicate identities.');
      unique.add(key);
    }
    if(!Array.isArray(states))throw new Error('Title-state baseline cannot be created without a complete server-state read.');
    const versions=new Map();
    for(const raw of states){
      const state=validateTitleState(raw);
      if(versions.has(state.key))throw new Error('Title-state baseline cannot be created from duplicate server states.');
      versions.set(state.key,state.version);
    }
    return [...unique].sort().map(key=>({key,version:versions.get(key)||0}));
  }

  function planTitleStateTransitions(baseline,localItems,states){
    const observed=validateStateVersionBaseline(baseline);
    if(!Array.isArray(localItems))throw new Error('Title-state planning stopped: the local library is unavailable.');
    if(!Array.isArray(states))throw new Error('Title-state planning stopped: server title-state records are unavailable.');
    const current=new Map();
    for(const raw of states){
      const state=validateTitleState(raw);
      if(current.has(state.key))throw new Error('Title-state planning stopped: duplicate server state records were returned.');
      current.set(state.key,state);
    }
    const localKeys=new Set(identities(localItems));
    return observed.filter(entry=>!localKeys.has(entry.key)).map(entry=>{
      const state=current.get(entry.key)||null;
      const actualVersion=state?.version||0;
      if(actualVersion!==entry.version){
        /* A newer restored state is an explicit remote recovery decision.
           Pull it; never reinterpret its absence on this device as a deletion. */
        if(state?.state==='restored')
          return {key:entry.key,expectedVersion:entry.version,actualVersion,action:'restore'};
        if(state?.state==='deleted')
          return {key:entry.key,expectedVersion:entry.version,actualVersion,action:'already-deleted'};
        return {key:entry.key,expectedVersion:entry.version,actualVersion,action:'conflict'};
      }
      if(state?.state==='deleted')
        return {key:entry.key,expectedVersion:entry.version,actualVersion,action:'already-deleted'};
      return {key:entry.key,expectedVersion:entry.version,actualVersion,action:'delete'};
    });
  }

  async function writeTitleState(key,expectedVersion,nextState,item,t){
    if(typeof key!=='string'||!key.length)throw new Error('Title state write rejected: title identity is missing.');
    if(!Number.isSafeInteger(expectedVersion)||expectedVersion<0)throw new Error('Title state write rejected: expected version is invalid.');
    const path='state/'+enc(key);
    const rows=await call('/rest/v1/shelf_docs?select=path,data,updated_at&path=eq.'+encodeURIComponent(path),{token:t});
    if(!Array.isArray(rows)||rows.length>1)throw new Error('Title state write stopped: the current state is ambiguous.');
    const current=rows.length?{path:rows[0].path,data:rows[0].data}:null;
    const actual=current?validateTitleState(current).version:0;
    if(actual!==expectedVersion)throw new Error('Title state conflict: this device has an outdated title-state version. Sync again before retrying.');
    const candidate=createTitleStateTransition(current,expectedVersion,nextState,item,key);
    let saved;
    if(rows.length){
      saved=await call('/rest/v1/shelf_docs?path=eq.'+encodeURIComponent(path)+'&updated_at=eq.'+encodeURIComponent(rows[0].updated_at)+'&'+encodeURIComponent('data->>version')+'=eq.'+expectedVersion,{
        method:'PATCH',token:t,prefer:'return=representation',
        body:{data:candidate.data}
      });
    }else{
      saved=await call('/rest/v1/shelf_docs?on_conflict=user_id,path',{
        method:'POST',token:t,prefer:'resolution=ignore-duplicates,return=representation',
        body:candidate
      });
    }
    if(!Array.isArray(saved)||saved.length!==1)
      throw new Error('Title state conflict: another device changed this title. Sync again before retrying.');
    const confirmed=validateTitleState(saved[0]);
    if(confirmed.key!==key||confirmed.version!==expectedVersion+1||confirmed.state!==nextState)
      throw new Error('Title state write stopped: the saved state did not match the requested transition.');
    return confirmed;
  }

  async function paginateTitleStates(fetchPage,pageSize=500){
    if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1000)throw new Error('Invalid title-state page size.');
    const all=[],seen=new Set();let cursor=null;
    for(;;){
      const page=await fetchPage(cursor,pageSize);
      if(!page||!Array.isArray(page.rows))throw new Error('Title-state pagination stopped: invalid page data.');
      const range=parseContentRange(page.contentRange);
      if(page.rows.length===0){
        if(range.total!==0)throw new Error('Title-state pagination stopped: an incomplete empty page was returned.');
        break;
      }
      if(page.rows.length!==range.end-range.start+1||page.rows.length>range.total)
        throw new Error('Title-state pagination stopped: page length does not match Content-Range.');
      let last=cursor;
      for(const raw of page.rows){
        const item=validateTitleState(raw);
        if(last!==null&&item.path<=last)throw new Error('Title-state pagination stopped: the cursor did not advance.');
        if(seen.has(item.path))throw new Error('Title-state pagination stopped: a duplicate state record was returned.');
        seen.add(item.path);all.push(item);last=item.path;
      }
      if(page.rows.length===range.total)break;
      if(!last||last===cursor)throw new Error('Title-state pagination stopped: the cursor did not advance.');
      cursor=last;
    }
    return all;
  }
  async function readTitleStates(t){
    return paginateTitleStates(async(cursor,limit)=>{
      const filter=cursor
        ?'and=('+encodeURIComponent('path.like.state/*')+','+encodeURIComponent('path.gt.'+cursor)+')'
        :'path=like.state/*';
      const meta={};
      const rows=await call('/rest/v1/shelf_docs?select=path,data,updated_at&'+filter+'&order=path.asc&limit='+limit,
        {token:t,prefer:'count=exact',responseMeta:meta});
      return {rows,contentRange:meta.contentRange};
    });
  }

  async function paginateTombstones(fetchPage,pageSize=500){
    if(!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1000)throw new Error('Invalid tombstone page size.');
    const all=[],seen=new Set();let cursor=null;
    for(;;){
      const page=await fetchPage(cursor,pageSize);
      if(!page||!Array.isArray(page.rows))throw new Error('Tombstone pagination stopped: invalid page data.');
      const range=parseContentRange(page.contentRange);
      if(page.rows.length===0){
        if(range.total!==0)throw new Error('Tombstone pagination stopped: an incomplete empty page was returned.');
        break;
      }
      if(page.rows.length!==range.end-range.start+1||page.rows.length>range.total)
        throw new Error('Tombstone pagination stopped: page length does not match Content-Range.');
      let last=cursor;
      for(const raw of page.rows){
        const item=validateTombstone(raw);
        if(last!==null&&item.path<=last)throw new Error('Tombstone pagination stopped: the cursor did not advance.');
        if(seen.has(item.path))throw new Error('Tombstone pagination stopped: a duplicate deletion record was returned.');
        seen.add(item.path);all.push(item);last=item.path;
      }
      if(page.rows.length===range.total)break;
      if(!last||last===cursor)throw new Error('Tombstone pagination stopped: the cursor did not advance.');
      cursor=last;
    }
    return all;
  }
  async function writeTombstone(key,t){
    if(typeof key!=='string'||!key.length)throw new Error('Cannot record an empty title identity.');
    const path='deleted/'+enc(key),candidate={path,data:{key,deletedAt:Date.now(),version:1}};
    const inserted=await call('/rest/v1/shelf_docs?on_conflict=user_id,path',{
      method:'POST',token:t,prefer:'resolution=ignore-duplicates,return=representation',body:candidate
    });
    if(Array.isArray(inserted)&&inserted.length){
      if(inserted.length!==1)throw new Error('Tombstone write returned an unexpected number of rows.');
      return validateTombstone(inserted[0]);
    }
    /* A concurrent device may have inserted this identity first. Read it back
       rather than replacing its original deletion timestamp or assuming success. */
    const existing=await call('/rest/v1/shelf_docs?select=path,data&path=eq.'+encodeURIComponent(path),{token:t});
    if(!Array.isArray(existing)||existing.length!==1)throw new Error('Tombstone write could not be confirmed.');
    return validateTombstone(existing[0]);
  }

  async function readTombstones(t){
    return paginateTombstones(async(cursor,limit)=>{
      const filter=cursor
        ?'and=('+encodeURIComponent('path.like.deleted/*')+','+encodeURIComponent('path.gt.'+cursor)+')'
        :'path=like.deleted/*';
      const meta={};
      const rows=await call('/rest/v1/shelf_docs?select=path,data&'+filter+'&order=path.asc&limit='+limit,
        {token:t,prefer:'count=exact',responseMeta:meta});
      return {rows,contentRange:meta.contentRange};
    });
  }

  const writeLib=items=>run('readwrite',o=>o.put({items},LIB));

  /* Covers live in Supabase Storage as covers/<user id>/<hex of key>. Picture-only covers are stored as real image files. */
  const enc=k=>Array.from(new TextEncoder().encode(k),x=>x.toString(16).padStart(2,'0')).join('');
  const dec=h=>new TextDecoder().decode(new Uint8Array((h.match(/../g)||[]).map(x=>parseInt(x,16))));
  async function file(path,t,opt={}){
    const r=await fetch(URL_+'/storage/v1/object/'+path,{...opt,headers:{apikey:PUB,Authorization:'Bearer '+t,...opt.headers}});
    if(!r.ok){const error=new Error('Cover transfer failed ('+r.status+')');error.status=r.status;throw error}
    return r;
  }
  async function pack(v){
    if(typeof v?.d==='string'&&v.d.startsWith('data:image/')&&Object.keys(v).length===1)return(await fetch(v.d)).blob();
    return new Blob([JSON.stringify(v)],{type:'application/json'});
  }
  async function unpack(blob){
    if(!blob.type.startsWith('image/'))return JSON.parse(await blob.text());
    return new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok({d:f.result});f.onerror=()=>no(f.error);f.readAsDataURL(blob)});
  }
  function validateDownloadedCover(value,key){
    if(!value||typeof value!=='object'||Array.isArray(value)
      ||typeof value.d!=='string'||!value.d.startsWith('data:image/'))
      throw new Error('Cloud cover "'+key+'" is missing or invalid. Local cover data was not updated.');
    return value
  }
  function assertSameCover(localValue,remoteValue,key){
    validateDownloadedCover(localValue,key);
    validateDownloadedCover(remoteValue,key);
    if(localValue.d!==remoteValue.d)
      throw new Error('Image sync conflict for "'+key+'": this device and cloud contain different image data under the same key. Neither copy was overwritten. Keep this device open and export a backup before resolving the conflict.');
    return true
  }
  /* Content fingerprints are a transfer optimisation, not a conflict-resolution authority.
     Revision metadata is trusted only after its image bytes have been verified. */
  function validateCoverRevision(value){
    if(!value||typeof value!=='object'||Array.isArray(value)
      ||value.version!==1||!Number.isSafeInteger(value.revision)||value.revision<1
      ||typeof value.fingerprint!=='string'||!/^sha256:[0-9a-f]{64}$/.test(value.fingerprint))
      throw new Error('Cover revision metadata is invalid.');
    return {version:1,revision:value.revision,fingerprint:value.fingerprint}
  }
  async function fingerprintBlob(packed){
    if(!globalThis.crypto?.subtle||!packed||typeof packed.arrayBuffer!=='function')
      throw new Error('Secure image fingerprinting is unavailable in this browser.');
    const bytes=await packed.arrayBuffer();
    const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
    return 'sha256:'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
  }
  async function fingerprintCover(value){
    validateDownloadedCover(value,'fingerprint');
    if(typeof pack!=='function')throw new Error('Secure image fingerprinting is unavailable in this browser.');
    /* Hash the exact bytes produced by the Storage upload packer, not the
       data-URL text or a resized thumbnail. */
    return fingerprintBlob(await pack(value))
  }
  function planCoverRevision(local,remote,baseline){
    const l=local?validateCoverRevision(local):null;
    const r=remote?validateCoverRevision(remote):null;
    const b=baseline?validateCoverRevision(baseline):null;
    /* A trusted pointer must never move backwards. A changed fingerprint at
       the same revision indicates corruption or a writer that bypassed CAS. */
    if(b&&!r)return {action:'conflict'};
    if(b&&r&&(r.revision<b.revision
      ||(r.revision===b.revision&&r.fingerprint!==b.fingerprint)))
      return {action:'conflict'};
    if(!l&&!r)return {action:'missing'};
    if(l&&!r)return {action:'upload',revision:l.revision};
    if(!l&&r)return {action:'download',revision:r.revision};
    if(!b)return l.fingerprint===r.fingerprint
      ?{action:'same',revision:Math.max(l.revision,r.revision)}
      :{action:'verify-bytes'};
    const localChanged=l.fingerprint!==b.fingerprint;
    const remoteChanged=r.fingerprint!==b.fingerprint;
    if(localChanged&&remoteChanged)
      return l.fingerprint===r.fingerprint
        ?{action:'same',revision:Math.max(l.revision,r.revision)}
        :{action:'conflict'};
    if(localChanged)return l.fingerprint===r.fingerprint
      ?{action:'same',revision:Math.max(l.revision,r.revision)}
      :{action:'upload',revision:l.revision};
    if(remoteChanged)return l.fingerprint===r.fingerprint
      ?{action:'same',revision:Math.max(l.revision,r.revision)}
      :{action:'download',revision:r.revision};
    if(l.fingerprint===r.fingerprint)return {action:'same',revision:Math.max(l.revision,r.revision)};
    return {action:'conflict'};
  }
  function planLocalCoverReconciliation(localFingerprint,remoteState,baseline){
    if(localFingerprint!==null&&(typeof localFingerprint!=='string'||!/^sha256:[0-9a-f]{64}$/.test(localFingerprint)))
      throw new Error('Cover reconciliation stopped: local fingerprint is invalid.');
    const remote=remoteState?validateCoverRevision({version:1,revision:remoteState.revision,fingerprint:remoteState.fingerprint}):null;
    const prior=baseline?validateCoverRevision(baseline):null;
    let local=null;
    if(localFingerprint!==null){
      const revision=prior
        ?(localFingerprint===prior.fingerprint?prior.revision:prior.revision+1)
        :(remote?remote.revision:1);
      if(!Number.isSafeInteger(revision)||revision<1)
        throw new Error('Cover reconciliation stopped: local revision would exceed the safe integer range.');
      local={version:1,revision,fingerprint:localFingerprint};
    }
    return {local,remote,baseline:prior,...planCoverRevision(local,remote,prior)}
  }
  /* Pure cover-state helpers define the immutable-object pointer contract.
     They remain inactive until the live migration, CAS and legacy-client gates exist. */
  function coverObjectPath(userId,key,revision,fingerprint){
    if(typeof userId!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId))
      throw new Error('Cover object path rejected: account identity is invalid.');
    if(typeof key!=='string'||!key.length||!Number.isSafeInteger(revision)||revision<1)
      throw new Error('Cover object path rejected: image identity or revision is invalid.');
    const meta=validateCoverRevision({version:1,revision,fingerprint});
    return userId+'/'+enc(key)+'/'+meta.revision+'-'+meta.fingerprint.slice(7)+'.bin';
  }
  async function uploadImmutableCover(key,value,expectedRevision,userId,t){
    validateDownloadedCover(value,key);
    if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)
      throw new Error('Immutable cover upload rejected: expected revision is invalid.');
    const body=await pack(value),fingerprint=await fingerprintBlob(body),revision=expectedRevision+1;
    const objectPath=coverObjectPath(userId,key,revision,fingerprint);
    const verify=async()=>{
      const response=await file('authenticated/covers/'+objectPath,t);
      const remoteBlob=await response.blob(),actual=await fingerprintBlob(remoteBlob);
      if(actual!==fingerprint){
        const error=new Error('Immutable cover integrity check failed: the stored object does not match its SHA-256 path.');
        error.code='COVER_INTEGRITY';
        throw error;
      }
    };
    let alreadyPresent=false;
    for(let attempt=0;attempt<2;attempt++){
      try{
        /* No upsert header: Storage must reject an existing path rather than
           replacing bytes beneath an immutable revision identifier. */
        await file('covers/'+objectPath,t,{method:'POST',headers:{'Content-Type':body.type},body});
        break;
      }catch(uploadError){
        try{await verify();alreadyPresent=true;break}
        catch(verifyError){
          if(verifyError?.code==='COVER_INTEGRITY')throw verifyError;
          const retryable=uploadError?.status===408||uploadError?.status===429
            ||(Number.isInteger(uploadError?.status)&&uploadError.status>=500&&uploadError.status<=599)
            ||uploadError?.name==='TypeError'
            ||/network|connection reset|connection lost|load failed|failed to fetch|interrupted/i.test(String(uploadError?.message||''));
          if(attempt===1||!retryable)throw uploadError;
        }
      }
    }
    if(!alreadyPresent)await verify();
    return {version:1,key,revision,fingerprint,objectPath,alreadyPresent}
  }
  async function downloadImmutableCover(state,userId,t){
    if(!state||typeof state.key!=='string'||!state.key.length)
      throw new Error('Immutable cover download rejected: pointer identity is invalid.');
    const meta=validateCoverRevision({version:1,revision:state.revision,fingerprint:state.fingerprint});
    const expectedPath=coverObjectPath(userId,state.key,meta.revision,meta.fingerprint);
    if(state.objectPath!==expectedPath)
      throw new Error('Immutable cover download rejected: pointer path does not match its revision metadata.');
    let blob=null,lastError=null;
    for(let attempt=0;attempt<2;attempt++){
      try{
        const response=await file('authenticated/covers/'+expectedPath,t);
        const candidate=await response.blob(),actual=await fingerprintBlob(candidate);
        if(actual!==meta.fingerprint){
          const error=new Error('Immutable cover integrity check failed: downloaded bytes do not match the published fingerprint.');
          error.code='COVER_INTEGRITY';
          throw error;
        }
        blob=candidate;break;
      }catch(error){
        lastError=error;
        const retryable=error?.code==='COVER_INTEGRITY'
          ||error?.status===408||error?.status===429
          ||(Number.isInteger(error?.status)&&error.status>=500&&error.status<=599)
          ||error?.name==='TypeError'
          ||/network|connection reset|connection lost|load failed|failed to fetch|incomplete|interrupted/i.test(String(error?.message||''));
        if(attempt===1||!retryable)throw error;
      }
    }
    if(!blob)throw lastError||new Error('Immutable cover download failed.');
    const value=validateDownloadedCover(await unpack(blob),state.key);
    return {value,revision:meta.revision,fingerprint:meta.fingerprint,objectPath:expectedPath}
  }
  function validateCoverState(row,expectedKey,userId){
    if(!row||typeof row.path!=='string'||!/^cover-state\/(?:[0-9a-f]{2})+$/.test(row.path))
      throw new Error('Cover state is invalid: its path is malformed.');
    const encoded=row.path.slice('cover-state/'.length),key=dec(encoded),data=row.data;
    if(!key||enc(key)!==encoded||(expectedKey!==undefined&&key!==expectedKey)
      ||!data||data.version!==1||data.key!==key
      ||!Number.isSafeInteger(data.revision)||data.revision<1
      ||typeof data.fingerprint!=='string'||!/^sha256:[0-9a-f]{64}$/.test(data.fingerprint))
      throw new Error('Cover state is invalid: its identity, revision or fingerprint is malformed.');
    const objectPath=coverObjectPath(userId,key,data.revision,data.fingerprint);
    if(data.objectPath!==objectPath)
      throw new Error('Cover state is invalid: its immutable object path does not match its metadata.');
    return {version:1,path:row.path,key,revision:data.revision,fingerprint:data.fingerprint,objectPath};
  }
  function createCoverStateTransition(current,expectedRevision,key,userId,fingerprint){
    if(typeof key!=='string'||!key.length||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)
      throw new Error('Cover state transition rejected: identity or expected revision is invalid.');
    const prior=current?validateCoverState(current,key,userId):null,actual=prior?.revision||0;
    if(actual!==expectedRevision)
      throw new Error('Cover state conflict: the image changed on another device.');
    const revision=actual+1,objectPath=coverObjectPath(userId,key,revision,fingerprint);
    return {path:'cover-state/'+enc(key),data:{version:1,key,revision,fingerprint,objectPath}};
  }
  function validateCoverBaseline(value){
    if(!value||typeof value!=='object'||Array.isArray(value))
      throw new Error('Cover baseline is invalid: expected a key-to-revision map.');
    const result={};
    for(const key of Object.keys(value).sort()){
      if(!key||key.length>2048)
        throw new Error('Cover baseline is invalid: a cover identity is malformed.');
      const meta=validateCoverRevision(value[key]);
      result[key]=meta;
    }
    return result;
  }
  function readCoverBaseline(meta,key){
    if(!meta||typeof meta!=='object'||Array.isArray(meta)
      ||!Object.prototype.hasOwnProperty.call(meta,'coverVersions'))return null;
    const baseline=validateCoverBaseline(meta.coverVersions);
    return baseline[key]||null;
  }
  function createCoverBaseline(current,key,revision,fingerprint){
    if(typeof key!=='string'||!key.length||key.length>2048)
      throw new Error('Cover baseline update rejected: cover identity is invalid.');
    const baseline=current===null?{}:validateCoverBaseline(current);
    const next=validateCoverRevision({version:1,revision,fingerprint});
    const prior=baseline[key];
    if(prior&&(next.revision<prior.revision
      ||(next.revision===prior.revision&&next.fingerprint!==prior.fingerprint)))
      throw new Error('Cover baseline update rejected: an acknowledged revision cannot move backwards or change bytes without advancing.');
    return {...baseline,[key]:next};
  }
  async function reconcileVersionedCover(key,localValue,remoteState,baseline,userId,t){
    if(typeof key!=='string'||!key.length)
      throw new Error('Cover reconciliation stopped: image identity is invalid.');
    if(localValue!==null&&localValue!==undefined)validateDownloadedCover(localValue,key);
    const localFingerprint=localValue?await fingerprintCover(localValue):null;
    const plan=planLocalCoverReconciliation(localFingerprint,remoteState,baseline);
    if(plan.action==='conflict')
      throw new Error('Image sync conflict for "'+key+'": both this device and cloud changed the image since the last acknowledged revision. Neither copy was overwritten.');
    if(plan.action==='same')
      return {action:'same',value:localValue,baseline:remoteState||baseline||null};
    if(plan.action==='missing')
      return {action:'missing',value:null,baseline:null};
    if(plan.action==='verify-bytes'){
      const downloaded=await downloadImmutableCover(remoteState,userId,t);
      assertSameCover(localValue,downloaded.value,key);
      return {action:'same',value:localValue,baseline:remoteState};
    }
    if(plan.action==='download'){
      const downloaded=await downloadImmutableCover(remoteState,userId,t);
      return {action:'download',value:downloaded.value,baseline:remoteState};
    }
    if(plan.action==='upload'){
      if(!localValue)throw new Error('Cover reconciliation stopped: a local image is required for upload.');
      const expectedRevision=remoteState?.revision||0;
      const uploaded=await uploadImmutableCover(key,localValue,expectedRevision,userId,t);
      const saved=await writeCoverState(key,expectedRevision,uploaded.fingerprint,userId,t);
      return {action:'upload',value:localValue,baseline:saved};
    }
    throw new Error('Cover reconciliation stopped: the planned action is unsupported.');
  }
  async function migrateLegacyCover(key,localValue,legacyValue,remoteState,userId,t){
    if(remoteState!==null&&remoteState!==undefined)
      throw new Error('Legacy cover migration stopped: a versioned pointer already exists; use normal reconciliation.');
    if(localValue!==null&&localValue!==undefined)validateDownloadedCover(localValue,key);
    if(legacyValue!==null&&legacyValue!==undefined)validateDownloadedCover(legacyValue,key);
    if(localValue&&legacyValue){
      const [localFingerprint,legacyFingerprint]=await Promise.all([fingerprintCover(localValue),fingerprintCover(legacyValue)]);
      if(localFingerprint!==legacyFingerprint)
        throw new Error('Image sync conflict for "'+key+'": the local and legacy records differ. Neither record was overwritten during migration.');
    }
    const value=localValue||legacyValue||null;
    if(!value)return {action:'missing',value:null,baseline:null,legacyVerified:false};
    /* Only call this after a complete pointer read proved that no versioned
       pointer exists. The legacy object is retained; migration never deletes it. */
    const result=await reconcileVersionedCover(key,value,null,null,userId,t);
    return {...result,action:'migrate',value,legacyVerified:!!legacyValue};
  }
  function updateCoverBaseline(meta,key,confirmedState){
    if(!meta||typeof meta!=='object'||Array.isArray(meta))
      throw new Error('Cover baseline update rejected: cloud metadata is invalid.');
    const current=Object.prototype.hasOwnProperty.call(meta,'coverVersions')
      ?validateCoverBaseline(meta.coverVersions):null;
    const confirmed=validateCoverRevision(confirmedState);
    const coverVersions=createCoverBaseline(current,key,confirmed.revision,confirmed.fingerprint);
    return {...meta,coverVersions};
  }
  async function paginateCoverStates(fetchPage,userId,pageSize=500){
    if(typeof fetchPage!=='function'||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>1000)
      throw new Error('Invalid cover-state pagination configuration.');
    const all=[],seen=new Set();let cursor=null;
    for(;;){
      const page=await fetchPage(cursor,pageSize);
      if(!page||!Array.isArray(page.rows))
        throw new Error('Cover-state pagination stopped: invalid page data.');
      const range=parseContentRange(page.contentRange);
      if(page.rows.length===0){
        if(range.total!==0)throw new Error('Cover-state pagination stopped: an incomplete empty page was returned.');
        break;
      }
      if(page.rows.length!==range.end-range.start+1||page.rows.length>range.total)
        throw new Error('Cover-state pagination stopped: page length does not match Content-Range.');
      let last=cursor;
      for(const raw of page.rows){
        const item=validateCoverState(raw,undefined,userId);
        if(last!==null&&item.path<=last)
          throw new Error('Cover-state pagination stopped: the cursor did not advance.');
        if(seen.has(item.path))
          throw new Error('Cover-state pagination stopped: a duplicate pointer was returned.');
        seen.add(item.path);all.push(item);last=item.path;
      }
      if(page.rows.length===range.total)break;
      if(!last||last===cursor)
        throw new Error('Cover-state pagination stopped: the cursor did not advance.');
      cursor=last;
    }
    return all;
  }
  async function readCoverStates(t,userId){
    return paginateCoverStates(async(cursor,limit)=>{
      const filter=cursor
        ?'and=('+encodeURIComponent('path.like.cover-state/*')+','+encodeURIComponent('path.gt.'+cursor)+')'
        :'path=like.cover-state/*';
      const meta={};
      const rows=await call('/rest/v1/shelf_docs?select=path,data,updated_at&'+filter+'&order=path.asc&limit='+limit,
        {token:t,prefer:'count=exact',responseMeta:meta});
      return {rows,contentRange:meta.contentRange};
    },userId);
  }
  async function writeCoverState(key,expectedRevision,fingerprint,userId,t){
    if(typeof key!=='string'||!key.length||!Number.isSafeInteger(expectedRevision)||expectedRevision<0)
      throw new Error('Cover state write rejected: identity or expected revision is invalid.');
    const path='cover-state/'+enc(key),query='/rest/v1/shelf_docs?select=path,data,updated_at&path=eq.'+encodeURIComponent(path);
    const rows=await call(query,{token:t});
    if(!Array.isArray(rows)||rows.length>1)
      throw new Error('Cover state write stopped: the current pointer is ambiguous.');
    const current=rows.length?rows[0]:null;
    if(current&&(typeof current.updated_at!=='string'||!Number.isFinite(Date.parse(current.updated_at))))
      throw new Error('Cover state write stopped: the current pointer has no valid concurrency timestamp.');
    const observed=current?validateCoverState(current,key,userId):null;
    const actual=observed?.revision||0;
    if(actual!==expectedRevision){
      /* Idempotent retry or identical offline edits may already have published
         this exact content. Converge only when the current pointer proves it. */
      if(observed&&actual>expectedRevision&&observed.fingerprint===fingerprint)return observed;
      throw new Error('Cover state conflict: this device has an outdated image revision. Sync again before retrying.');
    }
    const candidate=createCoverStateTransition(current,expectedRevision,key,userId,fingerprint);
    let saved;
    if(current){
      saved=await call('/rest/v1/shelf_docs?path=eq.'+encodeURIComponent(path)
        +'&updated_at=eq.'+encodeURIComponent(rows[0].updated_at)
        +'&'+encodeURIComponent('data->>revision')+'=eq.'+expectedRevision
        +'&'+encodeURIComponent('data->>fingerprint')+'=eq.'+encodeURIComponent(observed.fingerprint),{
          method:'PATCH',token:t,prefer:'return=representation',body:{data:candidate.data}
        });
    }else{
      saved=await call('/rest/v1/shelf_docs?on_conflict=user_id,path',{
        method:'POST',token:t,prefer:'resolution=ignore-duplicates,return=representation',body:candidate
      });
    }
    if(!Array.isArray(saved)||saved.length!==1){
      /* A zero-row CAS or a concurrent first insert is a conflict, never an
         invitation to retry blindly. Re-read only to establish the new state. */
      const latest=await call(query,{token:t});
      if(!Array.isArray(latest)||latest.length>1)
        throw new Error('Cover state conflict: the latest pointer could not be read safely.');
      if(latest.length){
        const winner=validateCoverState(latest[0],key,userId);
        if(winner.revision>expectedRevision&&winner.fingerprint===fingerprint)return winner;
      }
      throw new Error('Cover state conflict: another device published a newer image. Sync again before retrying.');
    }
    const confirmed=validateCoverState(saved[0],key,userId);
    if(confirmed.key!==key||confirmed.revision!==expectedRevision+1
      ||confirmed.fingerprint!==fingerprint||confirmed.objectPath!==candidate.data.objectPath)
      throw new Error('Cover state write stopped: the saved pointer did not match the requested transition.');
    return confirmed;
  }
  function validateStorageListPage(page,seen=new Set()){
    if(!Array.isArray(page)||page.length>1000)
      throw new Error('Cloud cover listing stopped: the server returned an invalid page.');
    const names=[];
    for(const row of page){
      if(!row||typeof row.name!=='string'||!/^(?:[0-9a-f]{2})+$/.test(row.name))
        throw new Error('Cloud cover listing stopped: an object name is malformed.');
      const key=dec(row.name);
      if(!key||enc(key)!==row.name||seen.has(key))
        throw new Error('Cloud cover listing stopped: an object name is invalid or duplicated.');
      seen.add(key);names.push(key);
    }
    return names
  }
  /* Only the explicit generated thumbnail suffixes are excluded from cloud cover sync.
     A substring check would silently skip real titles containing `_th` in their names. */
  function isCoverThumbnailKey(key){
    return typeof key==='string'&&(/_th600$|_th900$/).test(key);
  }
  function validateLocalCoverKeys(keys){
    if(!Array.isArray(keys))
      throw new Error('Local cover listing stopped: the image store returned an invalid key list.');
    const seen=new Set(),result=[];
    for(const fullKey of keys){
      if(typeof fullKey!=='string'||!fullKey.startsWith(COV)||fullKey.length<=COV.length)
        throw new Error('Local cover listing stopped: an image key is malformed.');
      const key=fullKey.slice(COV.length);
      if(key.length>2048||dec(enc(key))!==key||seen.has(key))
        throw new Error('Local cover listing stopped: an image identity is invalid or duplicated.');
      seen.add(key);
      if(!isCoverThumbnailKey(key))result.push(key);
    }
    return result;
  }
  async function covers(t,id){
    const range=IDBKeyRange.bound(COV,COV+'\\uffff');
    const local=validateLocalCoverKeys(await run('readonly',o=>o.getAllKeys(range)));
    const localKeys=new Set(local),stored=[],storedKeys=new Set();
    for(let offset=0;;offset+=1000){
      const page=await call('/storage/v1/object/list/covers',{method:'POST',token:t,body:{prefix:id,limit:1000,offset}});
      stored.push(...validateStorageListPage(page,storedKeys));
      if(page.length<1000)break;
    }
    /* covers uploaded by the first version of sync are still rows in the table */
    const old=[],oldKeys=new Set();
    for(let from=0;;from+=1000){
      const page=await call(`/rest/v1/shelf_docs?select=path&path=like.cover/*&order=path&limit=1000&offset=${from}`,{token:t});
      if(!Array.isArray(page))throw new Error('Legacy cloud cover listing stopped: the server returned an invalid page.');
      for(const row of page){
        if(!row||typeof row.path!=='string'||!row.path.startsWith('cover/')||row.path.length<=6)
          throw new Error('Legacy cloud cover listing stopped: an object path is malformed.');
        const key=row.path.slice(6);
        if(oldKeys.has(key))throw new Error('Legacy cloud cover listing stopped: a duplicate object path was returned.');
        oldKeys.add(key);old.push(key);
      }
      if(page.length<1000)break;
    }
    const storedSet=new Set(stored),remoteKeys=new Set([...stored,...old]);
    /* A shared key is not proof that its bytes are the same. Verify overlaps
       before uploading or downloading anything, and stop before mutation on
       mismatch. Storage objects take precedence over legacy table copies. */
    for(const k of local){
      if(!remoteKeys.has(k))continue;
      say('Checking shared covers…');
      const localValue=await run('readonly',o=>o.get(COV+k));
      let remoteValue;
      if(storedSet.has(k))
        remoteValue=await unpack(await(await file(`authenticated/covers/${id}/${enc(k)}`,t)).blob());
      else
        remoteValue=(await call('/rest/v1/shelf_docs?select=data&path=eq.'+encodeURIComponent('cover/'+k),{token:t}))[0]?.data;
      assertSameCover(localValue,remoteValue,k)
    }
    for(const k of local){
      if(storedSet.has(k))continue;
      say('Uploading covers…');
      const value=await run('readonly',o=>o.get(COV+k));
      validateDownloadedCover(value,k);
      const body=await pack(value);
      /* A stale listing must never let this device overwrite a cover another device just uploaded. */
      await file(`covers/${id}/${enc(k)}`,t,{method:'POST',headers:{'Content-Type':body.type},body});
    }
    /* Stage and validate every download before touching IndexedDB. A failed
       transfer must not leave a half-refreshed local image collection. */
    const downloads=[];
    for(const k of new Set([...stored,...old])){
      if(localKeys.has(k))continue;
      say('Downloading covers…');
      let value;
      if(storedSet.has(k))value=await unpack(await(await file(`authenticated/covers/${id}/${enc(k)}`,t)).blob());
      else value=(await call('/rest/v1/shelf_docs?select=data&path=eq.'+encodeURIComponent('cover/'+k),{token:t}))[0]?.data;
      downloads.push([k,validateDownloadedCover(value,k)])
    }
    if(downloads.length){
      /* A cover may be added locally while remote downloads are in flight.
         Re-check each key inside the write transaction and only fill a still-
         missing slot; never replace a newer local edit with a staged download. */
      await run('readwrite',o=>{
        const checks=downloads.map(([key,value])=>{
          const check=o.get(COV+key);
          check.onsuccess=()=>{
            if(check.result===undefined)o.put(value,COV+key);
          };
          return check;
        });
        return checks[0]
      })
    }
    return downloads.length;
  }

  async function sync(manual){
    if(busy||!get(SES)||!navigator.onLine)return;
    busy=true;
    try{
      const t=await token(),id=get(SES).id;
      let meta=get(META);
      /* Never merge a device's local library into a different cloud account.
         Keep the prior account marker and all local data intact until the user
         signs back into the account that last synced on this device. */
      if(meta?.id && meta.id!==id){
        adoptionRequired=false;
        return say('Sync paused: this device was last synced with a different account. Sign back into that account to resume. Your local library has not been changed.');
      }
      const local=await readLib();
      const validOwner=!!meta&&typeof meta.id==='string'&&meta.id===id;
      if(!validOwner&&Array.isArray(local)&&local.length){
        if(get(ADOPT)!==id){
          adoptionRequired=true;
          draw_();
          return say('Sync paused: this device has an existing local library but no valid cloud-account ownership record. Review the account shown here and explicitly choose whether to associate this device’s library with it.');
        }
      }
      adoptionRequired=false;
      if(!validOwner)meta={id};
      /* Cover baselines are account-scoped local acknowledgements. A malformed
         present baseline must stop sync; silently dropping it could turn a
         stale local image into an apparent first-time upload. */
      if(Object.prototype.hasOwnProperty.call(meta,'coverVersions')){
        try{meta.coverVersions=validateCoverBaseline(meta.coverVersions)}
        catch(_){return say('Sync paused: this device’s saved image revision baseline is damaged. Your local and cloud images have not been changed. Restore a valid backup before syncing again.')}
      }
      /* Absence of keys identifies a legacy baseline. A present but malformed
         baseline is different: silently treating it as legacy could write a
         locally missing title back to the cloud without a durable tombstone. */
      const hasIdentityBaseline=!!meta&&Object.prototype.hasOwnProperty.call(meta,'keys');
      if(hasIdentityBaseline&&(!Array.isArray(meta.keys)
        ||meta.keys.some((key,i)=>typeof key!=='string'||!key.length||(i>0&&meta.keys[i-1]>=key)))){
        return say('Sync paused: this device’s saved deletion baseline is damaged. Your local and cloud libraries have not been changed. Restore a valid backup before syncing again.');
      }
      const hasStateVersionBaseline=!!meta&&Object.prototype.hasOwnProperty.call(meta,'stateVersions');
      if(hasStateVersionBaseline){
        try{validateStateVersionBaseline(meta.stateVersions)}
        catch(_){return say('Sync paused: this device’s saved title-state baseline is damaged. Your local and cloud libraries have not been changed. Restore a valid backup before syncing again.')}
      }
      /* Publish versioned deletions only from versions this device previously
         confirmed. Legacy devices keep using tombstones until safely upgraded. */
      const baselineKeys=hasIdentityBaseline?meta.keys:null;
      if(hasStateVersionBaseline&&Array.isArray(local)){
        const plan=planTitleStateTransitions(meta.stateVersions,local,await readTitleStates(t));
        if(plan.some(x=>x.action==='conflict'))
          return say('Sync paused: a title changed on another device since this device last synced. Refresh and sync again before retrying.');
        for(const change of plan){
          if(change.action==='delete')await writeTitleState(change.key,change.expectedVersion,'deleted',undefined,t);
          if(change.action==='delete'||change.action==='already-deleted')await writeTombstone(change.key,t);
        }
      }else if(baselineKeys&&Array.isArray(local)){
        const localKeys=new Set(identities(local));
        for(const key of baselineKeys)if(!localKeys.has(key))await writeTombstone(key,t);
      }
      /* Re-read both authorities after any writes; incomplete reads stop sync. */
      let states=await readTitleStates(t);
      let tombstones=await readTombstones(t);
      const [row]=await call('/rest/v1/shelf_docs?select=data,updated_at&path=eq.library',{token:t});
      const dirty=!!local&&hash(JSON.stringify(local))!==meta.hash;
      const changed=!!row&&row.updated_at!==meta.at;
      let next=local,pulled=false,at=row?.updated_at;
      if(changed){next=dirty?merge(row.data.items,local):row.data.items;pulled=true}
      if(Array.isArray(next))next=resolveTitleStates(next,states,tombstones);
      /* Re-read both authorities immediately before a possible library write. */
      const remoteItems=Array.isArray(row?.data?.items)?row.data.items:[];
      if(Array.isArray(next)&&((row&&JSON.stringify(next)!==JSON.stringify(remoteItems))||(!row&&next.length))){
        states=await readTitleStates(t);
        tombstones=await readTombstones(t);
        if(Array.isArray(next))next=resolveTitleStates(next,states,tombstones);
        const res=row
          ?await call('/rest/v1/shelf_docs?path=eq.library&updated_at=eq.'+encodeURIComponent(row.updated_at),{method:'PATCH',token:t,prefer:'return=representation',body:{data:{items:next}}})
          :await call('/rest/v1/shelf_docs',{method:'POST',token:t,prefer:'return=representation',body:{path:'library',data:{items:next}}});
        if(!res.length)return; /* conditional-write conflict: retry from a fresh scan */
        at=res[0].updated_at;
      }
      const applyLocal=JSON.stringify(next)!==JSON.stringify(local);
      const got=await covers(t,id);
      if((applyLocal||got)&&manual!==true&&document.querySelector('dialog[open]'))return say('Changes found. Close this window to load them.');
      if(applyLocal){
        /* an edit made while we were syncing wins: leave it for the next round */
        if(JSON.stringify(await readLib())!==JSON.stringify(local))return;
        await writeLib(next);
      }
      /* Do not advance either baseline if the local library changed mid-sync. */
      if(next&&JSON.stringify(await readLib())!==JSON.stringify(next))return;
      if(next){
        /* Bootstrap only reconciled identities, never pre-upgrade local absences.
           Preserve prior observed identities for future deletion detection. */
        const stateKeys=hasStateVersionBaseline
          ?[...new Set([...meta.stateVersions.map(x=>x.key),...identities(next)])]
          :identities(next);
        const stateVersions=createStateVersionBaseline(stateKeys,states);
        const nextMeta={id,at,hash:hash(JSON.stringify(next)),keys:identities(next),stateVersions};
        if(meta&&Object.prototype.hasOwnProperty.call(meta,'coverVersions'))nextMeta.coverVersions=meta.coverVersions;
        put(META,nextMeta);
        put(ADOPT,null)
      }
      say('Synced '+new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}));
      if((applyLocal)||got)location.reload();
    }catch(e){say('Sync failed: '+e.message)}
    finally{busy=false}
  }

  async function restoreCloudTitle(item){
    if(busy)throw new Error('A cloud sync is already running. Wait for it to finish, then retry the restore.');
    const session=get(SES);
    if(!session)throw new Error('Sign in to cloud sync before restoring a deleted title.');
    const meta=get(META);
    if(!meta||meta.id!==session.id)
      throw new Error('Restore stopped: this device is not linked to the currently signed-in cloud account.');
    busy=true;
    try{
      const t=await token();
      if(get(SES)?.id!==session.id)throw new Error('The signed-in cloud account changed. Sign in again before restoring.');
      const local=await readLib();
      if(!Array.isArray(local))throw new Error('Restore stopped: the local library is unavailable. Reload and sync before retrying.');
      if(local.some(m=>keyOf(m)===keyOf(item)))
        throw new Error('Restore stopped: this title is already in the local library.');
      /* An explicit restore may start from a legacy device with no version
         baseline for this title. Read the complete current state, then let the
         CAS writer reject any concurrent change between that read and write. */
      const plan=planTitleRestore(item,await readTitleStates(t));
      await writeTitleState(plan.key,plan.expectedVersion,'restored',item,t);
      say('Restore safely recorded in the cloud. Syncing the restored title…');
    }finally{busy=false}
    await sync(true);
    return true;
  }

  async function sign(up){
    const email=document.getElementById('cl_email').value.trim(),password=document.getElementById('cl_pass').value;
    if(!email||password.length<8)return say('Enter your email and a password of at least 8 characters.');
    try{
      say('Working…');
      const j=await call(up?'/auth/v1/signup':'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}});
      if(!j.access_token)return say('Check your email and tap the confirm link (the page it opens may fail to load, that is fine). Then sign in here.');
      keep(j);draw_();sync(true);
    }catch(e){say(e.message)}
  }

  let host=null;
  function draw_(){
    if(!host?.isConnected)return;
    const s=get(SES);
    host.innerHTML='<h3>Cloud sync</h3>'+(s
      ?'<p>Signed in as '+String(s.email||'this account').replace(/[&<>"]/g,'')+'.</p><button type="button" id="cl_now" class="main">Sync now</button> '+(adoptionRequired?'<button type="button" id="cl_adopt">Use this account with this device’s existing library</button> ':'')+'<button type="button" id="cl_out">Sign out</button>'
      :'<input id="cl_email" type="email" autocomplete="username" placeholder="Email" aria-label="Email"> <input id="cl_pass" type="password" autocomplete="current-password" placeholder="Password (8+ characters)" aria-label="Password"> <button type="button" id="cl_in" class="main">Sign in</button> <button type="button" id="cl_up">Create account</button>')
      +'<p id="cl_status" role="status"></p>';
    say(status);
    const on=(i,f)=>{const b=host.querySelector('#'+i);if(b)b.onclick=f};
    on('cl_in',()=>sign(false));on('cl_up',()=>sign(true));on('cl_now',()=>sync(true));
    on('cl_adopt',()=>{const s=get(SES);if(!s)return;put(ADOPT,s.id);adoptionRequired=false;draw_();sync(true)});
    on('cl_out',()=>{put(SES,null);put(ADOPT,null);adoptionRequired=false;status='';draw_()});
  }
  window.restoreCloudTitle=restoreCloudTitle;
  window.cloudPanel=el=>{host=document.createElement('section');host.id='cl_box';el.appendChild(host);draw_()};

  if(window.__SHELF_TEST__){
    window.__SHELF_TEST__.status=()=>status;
    window.__SHELF_TEST__.api={assertSameCover,validateDownloadedCover,validateCoverRevision,fingerprintBlob,fingerprintCover,planCoverRevision,planLocalCoverReconciliation,coverObjectPath,uploadImmutableCover,downloadImmutableCover,reconcileVersionedCover,migrateLegacyCover,validateCoverState,validateCoverBaseline,readCoverBaseline,createCoverBaseline,updateCoverBaseline,createCoverStateTransition,paginateCoverStates,readCoverStates,writeCoverState,validateStorageListPage,parseContentRange,paginateTombstones,readTombstones,writeTombstone,filterTombstones,validateTitleState,resolveTitleStates,createTitleStateTransition,validateStateVersionBaseline,createStateVersionBaseline,planTitleStateTransitions,planTitleRestore,writeTitleState,paginateTitleStates,readTitleStates};
  }

  addEventListener('load',sync);
  addEventListener('online',sync);
  document.addEventListener('visibilitychange',sync);
  setInterval(()=>{if(!document.hidden)sync()},30000);
})();
