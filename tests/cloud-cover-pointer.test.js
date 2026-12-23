'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','js/26-cloud-sync.js'),'utf8');
const start=source.indexOf('  function validateCoverRevision(');
const end=source.indexOf('  function validateStorageListPage(',start);
assert.ok(start>=0&&end>start,'cover pointer helpers exist');

const accountId='123e4567-e89b-12d3-a456-426614174000';
const key='Manga|Pointer';
const fingerprint='sha256:'+'a'.repeat(64);
const otherFingerprint='sha256:'+'b'.repeat(64);
const encode=value=>Buffer.from(value,'utf8').toString('hex');
const decode=value=>Buffer.from(value,'hex').toString('utf8');

function harness({initial=[],patchConflict=false,insertConflict=false,invalidSaved=false,conflictFingerprint=otherFingerprint,failAfterCommit=false}={}){
  let rows=initial.map(row=>structuredClone(row));
  let loseNextResponse=failAfterCommit;
  const requests=[];
  const context={
    parseContentRange:value=>{if(value==='*/0')return {start:0,end:-1,total:0,empty:true};const m=/^(\d+)-(\d+)\/(\d+)$/.exec(value||'');if(!m)throw new Error('Content-Range is invalid');return {start:+m[1],end:+m[2],total:+m[3]};},
    enc:encode,dec:decode,Array,Number,String,Object,Error,Math,Map,Set,Promise,
    call:async(url,options={})=>{
      const method=options.method||'GET';
      requests.push({url,method,body:options.body,prefer:options.prefer});
      if(method==='GET'){if(options.responseMeta)options.responseMeta.contentRange=rows.length?'0-'+(rows.length-1)+'/'+rows.length:'*/0';return rows.map(row=>structuredClone(row));}
      if(method==='PATCH'){
        if(patchConflict){
          const revision=rows[0].data.revision+1,hex=conflictFingerprint.slice(7);
          rows=[{path:rows[0].path,data:{...options.body.data,revision,fingerprint:conflictFingerprint,
            objectPath:accountId+'/'+encode(key)+'/'+revision+'-'+hex+'.bin'},updated_at:'2026-12-22T19:00:00.000Z'}];
          return [];
        }
        const saved={path:rows[0].path,data:options.body.data,updated_at:'2026-12-22T19:00:00.000Z'};
        rows=[saved];
        if(loseNextResponse){loseNextResponse=false;throw new Error('simulated response lost after pointer commit');}
        return [invalidSaved?{...saved,data:{...saved.data,revision:99}}:structuredClone(saved)];
      }
      if(method==='POST'){
        if(insertConflict){
          rows=[{path:options.body.path,data:{version:1,key,revision:1,fingerprint:conflictFingerprint,objectPath:accountId+'/'+encode(key)+'/1-'+conflictFingerprint.slice(7)+'.bin'},updated_at:'2026-12-22T19:00:00.000Z'}];
          return [];
        }
        const saved={...structuredClone(options.body),updated_at:'2026-12-22T19:00:00.000Z'};
        rows=[saved];
        if(loseNextResponse){loseNextResponse=false;throw new Error('simulated response lost after pointer commit');}
        return [invalidSaved?{...saved,data:{...saved.data,revision:99}}:structuredClone(saved)];
      }
      throw new Error('Unexpected mock request: '+method+' '+url);
    }
  };
  vm.runInNewContext(source.slice(start,end)+';globalThis.api={coverObjectPath,validateCoverState,createCoverStateTransition,paginateCoverStates,readCoverStates,writeCoverState};',context);
  return {api:context.api,requests,rows:()=>rows};
}

const initialState=()=>({
  path:'cover-state/'+encode(key),
  data:{version:1,key,revision:1,fingerprint,objectPath:accountId+'/'+encode(key)+'/1-'+'a'.repeat(64)+'.bin'},
  updated_at:'2026-12-22T12:00:00.000Z'
});

test('first cover pointer is inserted with a per-user immutable object reference',async()=>{
  const h=harness();
  const saved=await h.api.writeCoverState(key,0,fingerprint,accountId,'token');
  assert.equal(saved.revision,1);
  assert.equal(saved.objectPath,accountId+'/'+encode(key)+'/1-'+'a'.repeat(64)+'.bin');
  const post=h.requests.find(x=>x.method==='POST');
  assert.ok(post);
  assert.match(post.url,/on_conflict=user_id,path/);
  assert.match(post.prefer,/resolution=ignore-duplicates/);
});

test('existing cover pointer advances with revision and updated_at compare-and-swap filters',async()=>{
  const h=harness({initial:[initialState()]});
  const saved=await h.api.writeCoverState(key,1,otherFingerprint,accountId,'token');
  assert.equal(saved.revision,2);
  assert.equal(saved.fingerprint,otherFingerprint);
  const patch=h.requests.find(x=>x.method==='PATCH');
  assert.ok(patch);
  assert.match(patch.url,/updated_at=eq.2026-12-22T12%3A00%3A00.000Z/);
  assert.match(decodeURIComponent(patch.url),/data->>revision=eq.1/);
  assert.match(decodeURIComponent(patch.url),/data->>fingerprint=eq.sha256:/);
});

test('stale cover writer is rejected before any pointer mutation',async()=>{
  const h=harness({initial:[initialState()]});
  await assert.rejects(h.api.writeCoverState(key,0,otherFingerprint,accountId,'token'),/outdated image revision/);
  assert.equal(h.requests.some(x=>x.method==='PATCH'||x.method==='POST'),false);
});

test('zero-row pointer CAS re-reads the winner and refuses to overwrite it',async()=>{
  const h=harness({initial:[initialState()],patchConflict:true,conflictFingerprint:otherFingerprint});
  await assert.rejects(h.api.writeCoverState(key,1,fingerprint,accountId,'token'),/another device published a newer image/);
  assert.equal(h.requests.filter(x=>x.method==='GET').length,2);
  assert.equal(h.rows()[0].data.revision,2);
  assert.equal(h.rows()[0].data.fingerprint,otherFingerprint);
});

test('zero-row pointer CAS converges when another device already published identical bytes',async()=>{
  const h=harness({initial:[initialState()],patchConflict:true,conflictFingerprint:fingerprint});
  const saved=await h.api.writeCoverState(key,1,fingerprint,accountId,'token');
  assert.equal(saved.revision,2);
  assert.equal(saved.fingerprint,fingerprint);
  assert.equal(h.requests.filter(x=>x.method==='GET').length,2);
  assert.equal(h.requests.filter(x=>x.method==='PATCH').length,1);
});

test('concurrent first-pointer insert is re-read and treated as a conflict',async()=>{
  const h=harness({insertConflict:true});
  await assert.rejects(h.api.writeCoverState(key,0,fingerprint,accountId,'token'),/another device published a newer image/);
  assert.equal(h.requests.filter(x=>x.method==='POST').length,1);
  assert.equal(h.requests.filter(x=>x.method==='GET').length,2);
  assert.equal(h.rows()[0].data.fingerprint,otherFingerprint);
});

test('pointer retries recover after either an insert or CAS commits but its response is lost',async()=>{
  for(const initial of [[],[initialState()]]){
    const expectedRevision=initial.length?1:0;
    const h=harness({initial,failAfterCommit:true});
    await assert.rejects(
      h.api.writeCoverState(key,expectedRevision,otherFingerprint,accountId,'token'),
      /simulated response lost after pointer commit/
    );
    const recovered=await h.api.writeCoverState(key,expectedRevision,otherFingerprint,accountId,'token');
    assert.equal(recovered.revision,expectedRevision+1);
    assert.equal(recovered.fingerprint,otherFingerprint);
    assert.equal(h.requests.filter(x=>x.method==='POST'||x.method==='PATCH').length,1,
      'retry must recognise the committed pointer instead of publishing a second revision');
  }
});

test('pointer writes reject a server response that does not match the requested revision',async()=>{
  const h=harness({invalidSaved:true});
  await assert.rejects(h.api.writeCoverState(key,0,fingerprint,accountId,'token'),/immutable object path|saved pointer did not match/);
});

function stateRow(name,revision=1){
  const stateKey='Manga|'+name,fp='sha256:'+(name==='alpha'?'a':'b').repeat(64);
  return {path:'cover-state/'+encode(stateKey),data:{
    version:1,key:stateKey,revision,fingerprint:fp,
    objectPath:accountId+'/'+encode(stateKey)+'/'+revision+'-'+fp.slice(7)+'.bin'
  }};
}

test('cover pointer pagination validates ordered pages and follows a keyset cursor',async()=>{
  const h=harness();
  const first=stateRow('alpha'),second=stateRow('beta');
  const cursors=[];
  const result=await h.api.paginateCoverStates(async cursor=>{
    cursors.push(cursor);
    return cursor===null
      ?{rows:[first],contentRange:'0-0/2'}
      :{rows:[second],contentRange:'0-0/1'};
  },accountId);
  assert.deepEqual(JSON.parse(JSON.stringify(result.map(x=>x.key))),['Manga|alpha','Manga|beta']);
  assert.deepEqual(cursors,[null,first.path]);
});

test('cover pointer pagination accepts exact empty results and rejects incomplete or duplicate pages',async()=>{
  const h=harness();
  assert.deepEqual(JSON.parse(JSON.stringify(await h.api.paginateCoverStates(async()=>({rows:[],contentRange:'*/0'}),accountId))),[]);
  await assert.rejects(h.api.paginateCoverStates(async()=>({rows:[],contentRange:'0-0/1'}),accountId),/incomplete empty page/);
  const row=stateRow('alpha');
  await assert.rejects(h.api.paginateCoverStates(async()=>({rows:[row,row],contentRange:'0-1/2'}),accountId),/cursor did not advance/);
});

test('REST cover pointer reader requests complete ordered keyset pages',async()=>{
  const row=stateRow('alpha');
  const h=harness({initial:[row]});
  const states=await h.api.readCoverStates('token',accountId);
  assert.equal(states.length,1);
  assert.equal(states[0].key,'Manga|alpha');
  const request=h.requests.find(x=>x.url.includes('path=like.cover-state'));
  assert.ok(request);
  assert.match(request.url,/order=path\.asc/);
  assert.match(request.url,/limit=500/);
  assert.equal(request.prefer,'count=exact');
});


test('pointer CAS refuses to mutate a row without a valid updated_at concurrency token',async()=>{
  const row=initialState();delete row.updated_at;
  const h=harness({initial:[row]});
  await assert.rejects(h.api.writeCoverState(key,1,otherFingerprint,accountId,'token'),/no valid concurrency timestamp/);
  assert.equal(h.requests.some(x=>x.method==='PATCH'),false);
});


test('retrying an already-published identical revision is idempotent and avoids another write',async()=>{
  const h=harness({initial:[initialState()]});
  const result=await h.api.writeCoverState(key,0,fingerprint,accountId,'token');
  assert.equal(result.revision,1);
  assert.equal(result.fingerprint,fingerprint);
  assert.equal(h.requests.some(x=>x.method==='PATCH'||x.method==='POST'),false);
});

test('a lost pointer CAS converges when the winning device published identical content',async()=>{
  const h=harness({initial:[initialState()],patchConflict:true,conflictFingerprint:otherFingerprint});
  const result=await h.api.writeCoverState(key,1,otherFingerprint,accountId,'token');
  assert.equal(result.revision,2);
  assert.equal(result.fingerprint,otherFingerprint);
  assert.equal(h.requests.filter(x=>x.method==='GET').length,2);
  assert.equal(h.rows()[0].data.fingerprint,otherFingerprint);
});

test('a concurrent first-pointer insert converges when both devices publish identical content',async()=>{
  const h=harness({insertConflict:true,conflictFingerprint:fingerprint});
  const result=await h.api.writeCoverState(key,0,fingerprint,accountId,'token');
  assert.equal(result.revision,1);
  assert.equal(result.fingerprint,fingerprint);
  assert.equal(h.requests.filter(x=>x.method==='POST').length,1);
  assert.equal(h.requests.filter(x=>x.method==='GET').length,2);
});


function twoDeviceApis(sharedCall){
  const make=()=>{
    const context={enc:encode,dec:decode,call:sharedCall,Array,Number,String,Object,Error,Math,Map,Set,Promise};
    vm.runInNewContext(source.slice(start,end)+';globalThis.api={writeCoverState};',context);
    return context.api;
  };
  return [make(),make()];
}

function sharedPointerBackend(){
  let rows=[initialState()],firstReads=0,releaseReads;
  const gate=new Promise(resolve=>{releaseReads=resolve});
  const call=async(url,options={})=>{
    const method=options.method||'GET';
    if(method==='GET'){
      const snapshot=rows.map(row=>structuredClone(row));
      if(firstReads<2){firstReads++;if(firstReads===2)releaseReads();await gate}
      return snapshot;
    }
    if(method==='PATCH'){
      if(rows[0].data.revision!==1)return [];
      const saved={path:rows[0].path,data:structuredClone(options.body.data),updated_at:'2026-12-22T19:30:00.000Z'};
      rows=[saved];
      return [structuredClone(saved)];
    }
    throw new Error('Unexpected two-device mock request: '+method);
  };
  return {call,rows:()=>rows};
}

test('two devices publishing identical offline cover edits converge on one pointer revision',async()=>{
  const backend=sharedPointerBackend(),[deviceA,deviceB]=twoDeviceApis(backend.call);
  const results=await Promise.all([
    deviceA.writeCoverState(key,1,otherFingerprint,accountId,'token-a'),
    deviceB.writeCoverState(key,1,otherFingerprint,accountId,'token-b')
  ]);
  assert.deepEqual(results.map(x=>x.revision),[2,2]);
  assert.deepEqual(results.map(x=>x.fingerprint),[otherFingerprint,otherFingerprint]);
  assert.equal(backend.rows()[0].data.revision,2);
  assert.equal(backend.rows()[0].data.fingerprint,otherFingerprint);
});

test('two devices publishing divergent offline cover edits leave one winner and one explicit conflict',async()=>{
  const backend=sharedPointerBackend(),[deviceA,deviceB]=twoDeviceApis(backend.call);
  const results=await Promise.allSettled([
    deviceA.writeCoverState(key,1,otherFingerprint,accountId,'token-a'),
    deviceB.writeCoverState(key,1,'sha256:'+'c'.repeat(64),accountId,'token-b')
  ]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(results.filter(x=>x.status==='rejected').length,1);
  assert.equal(backend.rows()[0].data.revision,2);
  assert.ok([otherFingerprint,'sha256:'+'c'.repeat(64)].includes(backend.rows()[0].data.fingerprint));
  assert.match(String(results.find(x=>x.status==='rejected').reason),/another device published a newer image/);
});
