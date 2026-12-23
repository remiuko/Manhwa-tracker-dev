'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');

const source=fs.readFileSync(path.join(__dirname,'..','js/26-cloud-sync.js'),'utf8');
const start=source.indexOf('  function validateCoverRevision(');
const end=source.indexOf('  function validateStorageListPage(',start);
assert.ok(start>=0&&end>start,'immutable upload helpers exist');

const accountId='123e4567-e89b-12d3-a456-426614174000';
const key='Manga|Immutable';
const encode=value=>Buffer.from(value,'utf8').toString('hex');

function harness({seed=[],failUpload=false,failAfterUpload=false,corruptAfterUpload=false,pointerConflict=false,initialPointers=[],failDownloadOnce=false,truncateDownloadOnce=false,failUploadOnce=false}={}){
  const objects=new Map(seed);
  const uploads=[],reads=[],pointerRows=initialPointers.map(row=>structuredClone(row));
  const context={
    call:async(url,options={})=>{
      if((options.method||'GET')==='GET')return pointerRows.map(row=>JSON.parse(JSON.stringify(row)));
      if(options.method==='POST'){
        const row={...JSON.parse(JSON.stringify(options.body)),updated_at:'2026-12-22T12:00:00.000Z'};
        pointerRows.push(row);return [structuredClone(row)];
      }
      if(options.method==='PATCH'){
        const row=pointerRows[0];
        if(pointerConflict){
          const fp='sha256:'+'c'.repeat(64);
          row.data={...row.data,revision:row.data.revision+1,fingerprint:fp,
            objectPath:accountId+'/'+encode(key)+'/'+(row.data.revision+1)+'-'+fp.slice(7)+'.bin'};
          row.updated_at='2026-12-22T12:01:00.000Z';
          return [];
        }
        row.data=structuredClone(options.body.data);row.updated_at='2026-12-22T12:01:00.000Z';return [structuredClone(row)];
      }
      throw new Error('Unexpected pointer request');
    },
    enc:value=>encode(value),dec:value=>Buffer.from(value,'hex').toString('utf8'),
    validateDownloadedCover(value){if(!value||typeof value.d!=='string'||!value.d.startsWith('data:image/'))throw new Error('Cloud cover is missing or invalid');return value;},
    assertSameCover(local,remote,key){if(!local||!remote||local.d!==remote.d)throw new Error('Image sync conflict for '+key+': Neither copy was overwritten.');return true;},
    assertSameCover(local,remote,coverKey){if(local.d!==remote.d)throw new Error('Image sync conflict for '+coverKey);return true;},
    pack:async value=>Object.keys(value).length===1
      ?new Blob([value.d],{type:'image/png'})
      :new Blob([JSON.stringify(value)],{type:'application/json'}),
    unpack:async blob=>blob.type.startsWith('image/')
      ?{d:'data:image/png;base64,'+Buffer.from(await blob.text()).toString('base64')}
      :JSON.parse(await blob.text()),
    file:async(path,token,options={})=>{
      if(options.method==='POST'){
        uploads.push({path,body:options.body});
        if(failUpload)throw new Error('simulated upload network failure');
        if(failUploadOnce&&uploads.length===1)throw new TypeError('Failed to fetch');
        if(objects.has(path))throw new Error('409 Asset Already Exists');
        objects.set(path,corruptAfterUpload?new Blob(['tampered'],{type:'image/png'}):options.body);
        if(failAfterUpload)throw new Error('simulated response lost after Storage committed the object');
        return {ok:true};
      }
      reads.push(path);
      if(failDownloadOnce&&reads.length===1)throw new TypeError('Failed to fetch');
      if(truncateDownloadOnce&&reads.length===1)return {blob:async()=>new Blob(['partial'],{type:'image/png'})};
      const objectKey='covers/'+path.slice('authenticated/covers/'.length);
      if(!objects.has(objectKey))throw new Error('404 object not found');
      return {blob:async()=>objects.get(objectKey)};
    },
    crypto:webcrypto,Uint8Array,Array,Number,String,Object,Error,Math,Promise,Blob,Map,Set
  };
  vm.runInNewContext(source.slice(start,end)+';globalThis.api={fingerprintBlob,fingerprintCover,coverObjectPath,uploadImmutableCover,downloadImmutableCover,reconcileVersionedCover,migrateLegacyCover};',context);
  return {api:context.api,objects,uploads,reads,pointerRows};
}

test('immutable upload uses a new revision path and verifies the stored bytes before returning',async()=>{
  const h=harness();
  const result=await h.api.uploadImmutableCover(key,{d:'data:image/png;base64,QUJD'},0,accountId,'token');
  assert.equal(result.revision,1);
  assert.equal(result.alreadyPresent,false);
  assert.equal(result.objectPath,accountId+'/'+encode(key)+'/1-'+result.fingerprint.slice(7)+'.bin');
  assert.equal(h.objects.size,1);
  assert.equal(h.uploads.length,1);
  assert.equal(h.uploads[0].path,'covers/'+result.objectPath);
});

test('immutable upload retries once after a network interruption when no object was committed',async()=>{
  const h=harness({failUploadOnce:true});
  const result=await h.api.uploadImmutableCover(key,{d:'data:image/png;base64,QUJD'},0,accountId,'token');
  assert.equal(result.alreadyPresent,false);
  assert.equal(h.uploads.length,2,'the interrupted request is retried exactly once');
  assert.equal(h.objects.size,1);
  assert.equal(h.reads.length,2,'the failed attempt is checked before retrying and the successful upload is verified before returning');
});

test('retry after an earlier successful upload reuses the immutable object only after verifying its hash',async()=>{
  const h=harness();
  const value={d:'data:image/png;base64,QUJD'};
  const first=await h.api.uploadImmutableCover(key,value,0,accountId,'token');
  const retry=await h.api.uploadImmutableCover(key,value,0,accountId,'token');
  assert.equal(retry.objectPath,first.objectPath);
  assert.equal(retry.fingerprint,first.fingerprint);
  assert.equal(retry.alreadyPresent,true);
  assert.equal(h.objects.size,1);
});

test('retry recovers when Storage commits an immutable object but the upload response is lost',async()=>{
  const h=harness({failAfterUpload:true});
  const value={d:'data:image/png;base64,QUJD'};
  const first=await h.api.uploadImmutableCover(key,value,0,accountId,'token');
  assert.equal(first.alreadyPresent,true);
  assert.equal(h.objects.size,1);
  assert.equal(h.reads.length,1,'the uncertain upload is recovered by reading and hashing the committed object');
  const retryHarness=harness({seed:[...h.objects.entries()]});
  const retry=await retryHarness.api.uploadImmutableCover(key,value,0,accountId,'token');
  assert.equal(retry.objectPath,first.objectPath);
  assert.equal(retry.fingerprint,first.fingerprint);
  assert.equal(retry.alreadyPresent,true);
  assert.equal(retryHarness.objects.size,1);
});

test('different offline edits produce different immutable paths even at the same proposed revision',async()=>{
  const h=harness();
  const a=await h.api.uploadImmutableCover(key,{d:'data:image/png;base64,QUJD'},0,accountId,'token');
  const b=await h.api.uploadImmutableCover(key,{d:'data:image/png;base64,REVG'},0,accountId,'token');
  assert.equal(a.revision,1);
  assert.equal(b.revision,1);
  assert.notEqual(a.fingerprint,b.fingerprint);
  assert.notEqual(a.objectPath,b.objectPath);
  assert.equal(h.objects.size,2);
});

test('an existing object with bytes that disagree with its hash path is rejected',async()=>{
  const value={d:'data:image/png;base64,QUJD'};
  const seed=harness();
  const fingerprint=await seed.api.fingerprintCover(value);
  const objectPath=seed.api.coverObjectPath(accountId,key,1,fingerprint);
  const h=harness({seed:[['covers/'+objectPath,new Blob(['tampered'],{type:'image/png'})]]});
  await assert.rejects(h.api.uploadImmutableCover(key,value,0,accountId,'token'),e=>e.code==='COVER_INTEGRITY');
  assert.equal(h.objects.size,1);
});

test('an upload failure without a verifiable pre-existing object does not publish a result',async()=>{
  const h=harness({failUpload:true});
  await assert.rejects(h.api.uploadImmutableCover(key,{d:'data:image/png;base64,QUJD'},0,accountId,'token'),/simulated upload network failure/);
  assert.equal(h.objects.size,0);
});

test('a newly uploaded object that fails read-back verification is rejected',async()=>{
  const h=harness({corruptAfterUpload:true});
  await assert.rejects(h.api.uploadImmutableCover(key,{d:'data:image/png;base64,QUJD'},0,accountId,'token'),e=>e.code==='COVER_INTEGRITY');
  assert.equal(h.objects.size,1);
});


test('immutable download verifies bytes against the pointer before unpacking',async()=>{
  const h=harness();
  const uploaded=await h.api.uploadImmutableCover(key,{d:'data:image/png;base64,QUJD'},0,accountId,'token');
  const downloaded=await h.api.downloadImmutableCover(uploaded,accountId,'token');
  assert.equal(downloaded.fingerprint,uploaded.fingerprint);
  assert.equal(downloaded.revision,uploaded.revision);
  assert.equal(downloaded.value.d,'data:image/png;base64,'+Buffer.from('data:image/png;base64,QUJD').toString('base64'));
});

test('immutable download retries once after a network interruption and returns only verified bytes',async()=>{
  const seed=harness();
  const uploaded=await seed.api.uploadImmutableCover(key,{d:'data:image/png;base64,QUJD'},0,accountId,'token');
  const h=harness({seed:[...seed.objects.entries()],failDownloadOnce:true});
  const downloaded=await h.api.downloadImmutableCover(uploaded,accountId,'token');
  assert.equal(downloaded.fingerprint,uploaded.fingerprint);
  assert.equal(h.reads.length,2,'one interrupted request is retried exactly once');
});

test('immutable download retries a truncated response but still rejects persistent corruption',async()=>{
  const seed=harness();
  const uploaded=await seed.api.uploadImmutableCover(key,{d:'data:image/png;base64,QUJD'},0,accountId,'token');
  const h=harness({seed:[...seed.objects.entries()],truncateDownloadOnce:true});
  const downloaded=await h.api.downloadImmutableCover(uploaded,accountId,'token');
  assert.equal(downloaded.fingerprint,uploaded.fingerprint);
  assert.equal(h.reads.length,2);
  const corrupt=harness({seed:[['covers/'+uploaded.objectPath,new Blob(['tampered'],{type:'image/png'})]]});
  await assert.rejects(corrupt.api.downloadImmutableCover(uploaded,accountId,'token'),e=>e.code==='COVER_INTEGRITY');
  assert.equal(corrupt.reads.length,2,'persistent integrity failure is not accepted after retry');
});

test('immutable download rejects a pointer with a mismatched object path before fetching',async()=>{
  const h=harness();
  const state={key,revision:1,fingerprint:'sha256:'+'a'.repeat(64),objectPath:'mutable'};
  await assert.rejects(h.api.downloadImmutableCover(state,accountId,'token'),/pointer path does not match/);
  assert.equal(h.uploads.length,0);
});

test('immutable download rejects tampered remote bytes without returning an image',async()=>{
  const value={d:'data:image/png;base64,QUJD'};
  const seed=harness();
  const fingerprint=await seed.api.fingerprintCover(value);
  const objectPath=seed.api.coverObjectPath(accountId,key,1,fingerprint);
  const h=harness({seed:[['covers/'+objectPath,new Blob(['tampered'],{type:'image/png'})]]});
  await assert.rejects(h.api.downloadImmutableCover({key,revision:1,fingerprint,objectPath},accountId,'token'),e=>e.code==='COVER_INTEGRITY');
});


test('per-cover reconciliation uploads immutable bytes then publishes the pointer by CAS',async()=>{
  const h=harness();
  const result=await h.api.reconcileVersionedCover(key,{d:'data:image/png;base64,QUJD'},null,null,accountId,'token');
  assert.equal(result.action,'upload');
  assert.equal(result.baseline.revision,1);
  assert.equal(h.pointerRows.length,1);
  assert.equal(h.objects.size,1);
});

test('per-cover reconciliation downloads only a pointer-verified immutable image',async()=>{
  const h=harness();
  const uploaded=await h.api.uploadImmutableCover(key,{d:'data:image/png;base64,QUJD'},0,accountId,'token');
  const result=await h.api.reconcileVersionedCover(key,null,uploaded,null,accountId,'token');
  assert.equal(result.action,'download');
  assert.equal(result.baseline.revision,1);
  assert.match(result.value.d,/^data:image\/png;base64,/);
});

test('per-cover reconciliation stops divergent concurrent edits without publishing or replacing either copy',async()=>{
  const h=harness();
  const baseline={version:1,revision:1,fingerprint:'sha256:'+'a'.repeat(64)};
  const remote={version:1,key,revision:2,fingerprint:'sha256:'+'c'.repeat(64),
    objectPath:accountId+'/'+encode(key)+'/2-'+'c'.repeat(64)+'.bin'};
  await assert.rejects(h.api.reconcileVersionedCover(key,{d:'data:image/png;base64,REVG'},remote,baseline,accountId,'token'),/both this device and cloud changed/);
  assert.equal(h.pointerRows.length,0);
  assert.equal(h.objects.size,0);
});


test('a successful immutable upload that loses pointer CAS remains an orphan without overwriting the winner',async()=>{
  const baseline={version:1,revision:1,fingerprint:'sha256:'+'a'.repeat(64)};
  const initial={path:'cover-state/'+encode(key),data:{
    version:1,key,revision:1,fingerprint:baseline.fingerprint,
    objectPath:accountId+'/'+encode(key)+'/1-'+baseline.fingerprint.slice(7)+'.bin'
  },updated_at:'2026-12-22T12:00:00.000Z'};
  const h=harness({pointerConflict:true,initialPointers:[initial]});
  await assert.rejects(
    h.api.reconcileVersionedCover(key,{d:'data:image/png;base64,REVG'},initial.data,baseline,accountId,'token'),
    /another device published a newer image/
  );
  assert.equal(h.objects.size,1,'the immutable upload is retained for conservative orphan recovery');
  assert.equal(h.pointerRows[0].data.revision,2);
  assert.equal(h.pointerRows[0].data.fingerprint,'sha256:'+'c'.repeat(64));
  assert.equal(h.pointerRows[0].data.fingerprint===baseline.fingerprint,false);
});


test('a local-only edit uploads revision two and advances the pointer by CAS',async()=>{
  const h=harness();
  const original={d:'data:image/png;base64,QUJD'},edited={d:'data:image/png;base64,REVG'};
  const fingerprint=await h.api.fingerprintCover(original);
  const remote={version:1,key,revision:1,fingerprint,
    objectPath:accountId+'/'+encode(key)+'/1-'+fingerprint.slice(7)+'.bin'};
  const row={path:'cover-state/'+encode(key),data:remote,updated_at:'2026-12-22T12:00:00.000Z'};
  h.pointerRows.push(structuredClone(row));
  const result=await h.api.reconcileVersionedCover(key,edited,remote,{version:1,revision:1,fingerprint},accountId,'token');
  assert.equal(result.action,'upload');
  assert.equal(result.baseline.revision,2);
  assert.equal(h.pointerRows[0].data.revision,2);
  assert.equal(h.uploads.length,1);
});

test('a remote-only edit downloads and verifies the new pointer without uploading',async()=>{
  const hSeed=harness();
  const original={d:'data:image/png;base64,QUJD'},edited={d:'data:image/png;base64,REVG'};
  const baseFingerprint=await hSeed.api.fingerprintCover(original);
  const nextFingerprint=await hSeed.api.fingerprintCover(edited);
  const objectPath=hSeed.api.coverObjectPath(accountId,key,2,nextFingerprint);
  const packed=new Blob([edited.d],{type:'image/png'});
  const h=harness({seed:[['covers/'+objectPath,packed]]});
  const remote={version:1,key,revision:2,fingerprint:nextFingerprint,objectPath};
  const result=await h.api.reconcileVersionedCover(key,original,remote,{version:1,revision:1,fingerprint:baseFingerprint},accountId,'token');
  assert.equal(result.action,'download');
  assert.equal(result.baseline.revision,2);
  assert.equal(h.uploads.length,0);
  assert.equal(h.reads.length,1);
  assert.ok(result.value.d.startsWith('data:image/png;base64,'));
});

test('identical offline edits converge without downloading or publishing another object',async()=>{
  const h=harness();
  const original={d:'data:image/png;base64,QUJD'},edited={d:'data:image/png;base64,REVG'};
  const baseFingerprint=await h.api.fingerprintCover(original);
  const sameFingerprint=await h.api.fingerprintCover(edited);
  const remote={version:1,key,revision:2,fingerprint:sameFingerprint,
    objectPath:accountId+'/'+encode(key)+'/2-'+sameFingerprint.slice(7)+'.bin'};
  const result=await h.api.reconcileVersionedCover(key,edited,remote,{version:1,revision:1,fingerprint:baseFingerprint},accountId,'token');
  assert.equal(result.action,'same');
  assert.equal(result.baseline.revision,2);
  assert.equal(h.uploads.length,0);
  assert.equal(h.reads.length,0);
});

test('metadata-less divergent cover data is byte-verified and never silently replaced',async()=>{
  const hSeed=harness();
  const local={d:'data:image/png;base64,QUJD'},remoteValue={d:'data:image/png;base64,REVG'};
  const fingerprint=await hSeed.api.fingerprintCover(remoteValue);
  const objectPath=hSeed.api.coverObjectPath(accountId,key,1,fingerprint);
  const packed=new Blob([remoteValue.d],{type:'image/png'});
  const h=harness({seed:[['covers/'+objectPath,packed]]});
  const remote={version:1,key,revision:1,fingerprint,objectPath};
  await assert.rejects(h.api.reconcileVersionedCover(key,local,remote,null,accountId,'token'),/Image sync conflict/);
  assert.equal(h.uploads.length,0);
  assert.equal(h.reads.length,1);
});


test('legacy-only cover migration verifies and republishes the legacy bytes without deleting the old object',async()=>{
  const h=harness(),legacy={d:'data:image/png;base64,QUJD'};
  const result=await h.api.migrateLegacyCover(key,null,legacy,null,accountId,'token');
  assert.equal(result.action,'migrate');
  assert.equal(result.legacyVerified,true);
  assert.deepEqual(JSON.parse(JSON.stringify(result.value)),legacy);
  assert.equal(result.baseline.revision,1);
  assert.equal(h.pointerRows[0].data.revision,1);
  assert.equal(h.uploads.length,1);
});

test('local and legacy covers migrate only when their bytes match',async()=>{
  const h=harness(),value={d:'data:image/png;base64,QUJD'};
  const result=await h.api.migrateLegacyCover(key,value,{d:value.d},null,accountId,'token');
  assert.equal(result.action,'migrate');
  assert.equal(result.legacyVerified,true);
  assert.equal(result.baseline.revision,1);
  assert.equal(h.uploads.length,1);
});

test('divergent local and legacy images stop migration before any immutable upload or pointer write',async()=>{
  const h=harness();
  await assert.rejects(
    h.api.migrateLegacyCover(key,{d:'data:image/png;base64,QUJD'},{d:'data:image/png;base64,REVG'},null,accountId,'token'),
    /Image sync conflict/
  );
  assert.equal(h.uploads.length,0);
  assert.equal(h.objects.size,0);
  assert.equal(h.pointerRows.length,0);
});

test('legacy migration leaves an absent image absent',async()=>{
  const h=harness();
  const result=await h.api.migrateLegacyCover(key,null,null,null,accountId,'token');
  assert.equal(result.action,'missing');
  assert.equal(result.baseline,null);
  assert.equal(h.uploads.length,0);
});


test('legacy migration refuses to run when a versioned pointer already exists',async()=>{
  const h=harness();
  await assert.rejects(
    h.api.migrateLegacyCover(key,{d:'data:image/png;base64,QUJD'},null,{version:1,revision:1,fingerprint:'sha256:'+'a'.repeat(64),objectPath:accountId+'/'+encode(key)+'/1-'+'a'.repeat(64)+'.bin'},accountId,'token'),
    /versioned pointer already exists/
  );
  assert.equal(h.uploads.length,0);
  assert.equal(h.objects.size,0);
});


test('legacy migration compares the complete persisted cover record, not only the image data URL',async()=>{
  const h=harness();
  await assert.rejects(
    h.api.migrateLegacyCover(key,{d:'data:image/png;base64,QUJD',note:'local'},{d:'data:image/png;base64,QUJD',note:'cloud'},null,accountId,'token'),
    /local and legacy records differ/
  );
  assert.equal(h.uploads.length,0);
  assert.equal(h.objects.size,0);
});
