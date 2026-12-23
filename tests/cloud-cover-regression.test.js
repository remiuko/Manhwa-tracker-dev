'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','js/26-cloud-sync.js'),'utf8');
const nl=String.fromCharCode(10);

test('cloud cover download validator rejects missing and malformed image records',()=>{
  const start=source.indexOf('  function validateDownloadedCover(value,key){');
  const end=source.indexOf(nl+'  async function covers(t,id){',start);
  assert.ok(start>=0&&end>start,'download validator exists');
  const context={};
  vm.runInNewContext(source.slice(start,end)+';globalThis.validate=validateDownloadedCover;',context);
  const valid={d:'data:image/png;base64,AA=='};
  assert.equal(context.validate(valid,'cover-a'),valid);
  for(const value of [null,undefined,[],{},'data:image/png;base64,AA==',{d:'not-an-image'},{d:''}])
    assert.throws(()=>context.validate(value,'cover-a'),/missing or invalid/);
});

test('cloud cover downloads are staged before one IndexedDB write transaction',()=>{
  const start=source.indexOf('  async function covers(t,id){');
  const end=source.indexOf(nl+nl+'  async function sync(manual)',start);
  assert.ok(start>=0&&end>start,'cloud cover synchroniser exists');
  const fn=source.slice(start,end);
  const stage=fn.indexOf('const downloads=[]');
  const append=fn.indexOf('downloads.push([k,validateDownloadedCover(value,k)])');
  const commit=fn.indexOf("await run('readwrite',o=>{");
  assert.ok(stage>=0&&append>stage&&commit>append,'downloads are staged, validated, then committed');
  assert.equal(fn.split("run('readwrite'").length-1,1,'only one local write transaction is used for the download batch');
  assert.ok(fn.includes('const checks=downloads.map(([key,value])=>{'));
  assert.ok(fn.includes('if(check.result===undefined)o.put(value,COV+key)'));
  assert.ok(fn.includes('return downloads.length;'));
});


async function runCoverReconciliation({localData,remoteData}){
  const start=source.indexOf('  function validateDownloadedCover(value,key){');
  const end=source.indexOf('\n\n  async function sync(manual)',start);
  assert.ok(start>=0&&end>start,'cover validation and reconciliation helpers exist');
  const localKeys=['cover:shared'];
  let localWrites=0,uploads=0,remoteReads=0;
  const context={
    COV:'cover:',
    IDBKeyRange:{bound:()=>({})},
    Buffer,
    run:async(mode,fn)=>{
      if(mode==='readwrite')localWrites++;
      return fn({
        getAllKeys:async()=>localKeys,
        get:async()=>({d:localData}),
        put:async()=>{}
      })
    },
    call:async(url)=>{
      if(url.includes('/storage/v1/object/list/covers'))return [{name:Buffer.from('shared').toString('hex')}];
      if(url.includes('path=like.cover/*'))return [];
      throw new Error('Unexpected test request: '+url)
    },
    file:async(path)=>{
      remoteReads++;
      if(path.startsWith('covers/'))uploads++;
      return {blob:async()=>({})}
    },
    unpack:async()=>({d:remoteData}),
    pack:async()=>({}),
    enc:key=>Buffer.from(key,'utf8').toString('hex'),
    dec:hex=>Buffer.from(hex,'hex').toString('utf8'),
    say:()=>{},
    Set,Array,Promise,Error,Number,String,Object,Math
  };
  vm.runInNewContext(source.slice(start,end)+';globalThis.reconcile=covers;',context);
  let result,error;
  try { result=await context.reconcile('token','account-a') } catch(e) { error=e }
  return {result,error,localWrites,uploads,remoteReads}
}

test('same-key image mismatch stops reconciliation without uploading or changing IndexedDB',async()=>{
  const result=await runCoverReconciliation({localData:'data:image/png;base64,LOCAL',remoteData:'data:image/png;base64,CLOUD'});
  assert.match(result.error?.message||' ',/Image sync conflict.*Neither copy was overwritten/);
  assert.equal(result.localWrites,0);
  assert.equal(result.uploads,0);
  assert.equal(result.remoteReads,1)
});

test('same-key identical image bytes pass reconciliation without redundant transfer or local write',async()=>{
  const result=await runCoverReconciliation({localData:'data:image/png;base64,SAME',remoteData:'data:image/png;base64,SAME'});
  assert.equal(result.result,0);
  assert.equal(result.localWrites,0);
  assert.equal(result.uploads,0);
  assert.equal(result.remoteReads,1);
});


test('a stale cloud listing cannot overwrite a cover concurrently created by another device',async()=>{
  const start=source.indexOf('  function validateDownloadedCover(value,key){');
  const end=source.indexOf(nl+nl+'  async function sync(manual)',start);
  assert.ok(start>=0&&end>start,'cover reconciliation function exists');
  let uploadOptions=null,uploadAttempts=0;
  const context={
    COV:'cover:',IDBKeyRange:{bound:()=>({})},Set,Array,Promise,Error,Number,String,Object,Math,
    run:async(mode,fn)=>fn({getAllKeys:async()=>['cover:shared'],get:async()=>({d:'data:image/png;base64,LOCAL'}),put:async()=>{}}),
    call:async url=>{
      if(url.includes('/storage/v1/object/list/covers'))return [];
      if(url.includes('path=like.cover/*'))return [];
      throw new Error('Unexpected test request: '+url);
    },
    file:async(path,token,options)=>{
      uploadAttempts++;uploadOptions=options;
      /* Another device wins after our list call but before this POST. */
      throw new Error('409 Asset Already Exists');
    },
    pack:async()=>({type:'image/png'}),
    validateDownloadedCover:value=>value,
    enc:key=>Buffer.from(key,'utf8').toString('hex'),
    dec:hex=>Buffer.from(hex,'hex').toString('utf8'),
    say:()=>{}
  };
  vm.runInNewContext(source.slice(start,end)+';globalThis.reconcile=covers;',context);
  await assert.rejects(context.reconcile('token','account-a'),/409 Asset Already Exists/);
  assert.equal(uploadAttempts,1);
  assert.equal(uploadOptions.headers['x-upsert'],undefined);
});


test('a cover added locally while a cloud download is in flight is not overwritten at commit',async()=>{
  const start=source.indexOf('  function validateDownloadedCover(value,key){');
  const end=source.indexOf(nl+nl+'  async function sync(manual)',start);
  assert.ok(start>=0&&end>start,'cover reconciliation function exists');
  let current,puts=0;
  const context={
    COV:'cover:',IDBKeyRange:{bound:()=>({})},Set,Array,Promise,Error,Number,String,Object,Math,
    run:async(mode,fn)=>{
      if(mode==='readonly')return fn({getAllKeys:async()=>[]});
      const store={
        get:key=>{
          const req={result:current};
          queueMicrotask(()=>req.onsuccess?.());
          return req;
        },
        put:(value,key)=>{puts++;current=value;return {result:key}}
      };
      const request=fn(store);
      await new Promise(resolve=>setTimeout(resolve,0));
      return request?.result;
    },
    call:async url=>{
      if(url.includes('/storage/v1/object/list/covers'))return [{name:Buffer.from('shared').toString('hex')}];
      if(url.includes('path=like.cover/*'))return [];
      throw new Error('Unexpected test request: '+url);
    },
    file:async()=>{
      /* Simulate the user selecting a replacement after the initial local-key
         snapshot but before the staged remote download is committed. */
      current={d:'data:image/png;base64,LOCAL'};
      return {blob:async()=>({})};
    },
    unpack:async()=>({d:'data:image/png;base64,CLOUD'}),
    validateDownloadedCover:value=>value,
    enc:key=>Buffer.from(key,'utf8').toString('hex'),
    dec:hex=>Buffer.from(hex,'hex').toString('utf8'),
    say:()=>{}
  };
  vm.runInNewContext(source.slice(start,end)+';globalThis.reconcile=covers;',context);
  const result=await context.reconcile('token','account-a');
  assert.equal(result,1);
  assert.equal(puts,0);
  assert.equal(current.d,'data:image/png;base64,LOCAL');
});

test('cloud sync excludes only generated thumbnail suffixes, not legitimate cover names containing _th',()=>{
  const start=source.indexOf('  function isCoverThumbnailKey(key){');
  const end=source.indexOf('  async function covers(t,id){',start);
  assert.ok(start>=0&&end>start,'thumbnail-key classifier exists');
  const context={};
  vm.runInNewContext(source.slice(start,end)+';globalThis.isThumbnail=isCoverThumbnailKey;',context);
  assert.equal(context.isThumbnail('Manga|Beneath_the_Tower_th600'),true);
  assert.equal(context.isThumbnail('Manga|Beneath_the_Tower_th900'),true);
  assert.equal(context.isThumbnail('Manga|Beneath_the_Tower'),false);
  assert.equal(context.isThumbnail('Manga|Beneath_the_Tower_thought'),false);
  assert.equal(context.isThumbnail('Manga|Beneath_the_Tower_th'),false);
  assert.ok(source.includes('validateLocalCoverKeys(await run'),'the active sync path must validate local keys before reconciliation');
});

test('local cloud-cover key snapshots reject malformed identities before reconciliation',()=>{
  const start=source.indexOf('  function isCoverThumbnailKey(key){');
  const end=source.indexOf('  async function covers(t,id){',start);
  assert.ok(start>=0&&end>start,'local cover-key validator exists');
  const context={
    COV:'cover:',Set,Array,String,Error,
    enc:key=>Buffer.from(key,'utf8').toString('hex'),
    dec:hex=>Buffer.from(hex,'hex').toString('utf8')
  };
  vm.runInNewContext(source.slice(start,end)+';globalThis.validate=validateLocalCoverKeys;',context);
  assert.deepEqual(
    Array.from(context.validate(['cover:Manga|Alpha','cover:Novel|Beta','cover:Novel|Beta_th600'])),
    ['Manga|Alpha','Novel|Beta']
  );
  for(const keys of [
    null,
    ['other:Manga|Alpha'],
    ['cover:'],
    ['cover:Manga|Alpha','cover:Manga|Alpha'],
    ['cover:'+('x'.repeat(2049))],
    ['cover:'+String.fromCharCode(0xd800)]
  ]) assert.throws(()=>context.validate(keys),/Local cover listing stopped/);
  const fn=source.slice(end,source.indexOf(String.fromCharCode(10)+'  async function sync(manual)',end));
  assert.ok(fn.indexOf('validateLocalCoverKeys(await run')<fn.indexOf("/storage/v1/object/list/covers"),
    'local keys must be validated before any cloud listing or transfer');
});

test('an interrupted multi-cover download leaves the entire IndexedDB batch untouched',async()=>{
  const start=source.indexOf('  function validateStorageListPage(page,seen=new Set()){');
  const end=source.indexOf(nl+'  async function sync(manual)',start);
  assert.ok(start>=0&&end>start,'cover listing and download pipeline exists');
  let reads=0,writes=0;
  const first=Buffer.from('first-cover').toString('hex');
  const second=Buffer.from('second-cover').toString('hex');
  const context={
    COV:'cover:',
    IDBKeyRange:{bound:()=>({})},
    validateDownloadedCover:value=>{
      if(!value||typeof value.d!=='string'||!value.d.startsWith('data:image/'))
        throw new Error('Cloud cover is missing or invalid');
      return value;
    },
    assertSameCover:()=>true,
    run:async(mode,fn)=>{
      if(mode==='readwrite')writes++;
      return fn({getAllKeys:async()=>[]});
    },
    call:async url=>{
      if(url.includes('/storage/v1/object/list/covers'))return [{name:first},{name:second}];
      if(url.includes('path=like.cover/*'))return [];
      throw new Error('Unexpected test request: '+url);
    },
    file:async()=>{
      reads++;
      if(reads===2)throw new Error('simulated connection loss during second cover download');
      return {blob:async()=>new Blob(['first-cover'],{type:'image/png'})};
    },
    unpack:async()=>({d:'data:image/png;base64,AA=='}),
    enc:key=>Buffer.from(key,'utf8').toString('hex'),
    dec:hex=>Buffer.from(hex,'hex').toString('utf8'),
    say:()=>{},
    Set,Array,Promise,Error,Number,String,Object,Math
  };
  vm.runInNewContext(source.slice(start,end)+';globalThis.reconcile=covers;',context);
  await assert.rejects(context.reconcile('token','account-a'),/simulated connection loss/);
  assert.equal(reads,2);
  assert.equal(writes,0,'no IndexedDB transaction begins until every remote cover has downloaded and validated');
});
