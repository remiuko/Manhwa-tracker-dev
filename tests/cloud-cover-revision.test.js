'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','js/26-cloud-sync.js'),'utf8');
const start=source.indexOf('  function validateCoverRevision(value){');
const end=source.indexOf('  function validateStorageListPage(',start);
assert.ok(start>=0&&end>start,'cover revision helpers exist');
const context={enc:value=>Buffer.from(value,'utf8').toString('hex'),dec:value=>Buffer.from(value,'hex').toString('utf8'),validateDownloadedCover(value){if(!value||typeof value.d!=='string'||!value.d.startsWith('data:image/'))throw new Error('Cloud cover is missing or invalid');return value;},pack:async()=>({arrayBuffer:async()=>Uint8Array.from([9,8,7]).buffer}),crypto:{subtle:{digest:async(algorithm,bytes)=>{
  assert.equal(algorithm,'SHA-256');
  assert.deepEqual(Array.from(new Uint8Array(bytes)),[9,8,7],'fingerprint must hash the exact packed Storage bytes');
  return Uint8Array.from({length:32},(_,i)=>i).buffer;
}}},TextEncoder,Uint8Array,Array,Number,String,Object,Error,Math};
vm.runInNewContext(source.slice(start,end)+';globalThis.api={validateCoverRevision,fingerprintCover,planCoverRevision,planLocalCoverReconciliation,coverObjectPath,validateCoverState,createCoverStateTransition,validateCoverBaseline,readCoverBaseline,createCoverBaseline,updateCoverBaseline};',context);
const api=context.api;
const meta=(revision,fingerprint)=>({version:1,revision,fingerprint:'sha256:'+fingerprint.repeat(64).slice(0,64)});

test('cover revision metadata rejects unsupported or malformed records',()=>{
  assert.deepEqual({...api.validateCoverRevision(meta(2,'a'))},{version:1,revision:2,fingerprint:'sha256:'+'a'.repeat(64)});
  for(const value of [null,{},meta(0,'a'),meta(1,'z'),{...meta(1,'a'),version:2}])
    assert.throws(()=>api.validateCoverRevision(value),/metadata is invalid/);
});

test('cover fingerprints hash packed Storage bytes with SHA-256 and produce a stable lowercase digest',async()=>{
  const result=await api.fingerprintCover({d:'data:image/png;base64,AA=='});
  assert.equal(result,'sha256:'+Array.from({length:32},(_,i)=>i.toString(16).padStart(2,'0')).join(''));
  await assert.rejects(api.fingerprintCover({d:'not-image'}),/missing or invalid/);
});

test('cover revision planner skips identical content without transferring image bytes',()=>{
  const a=meta(1,'a');
  assert.deepEqual({...api.planCoverRevision(a,a,a)},{action:'same',revision:1});
});

test('cover revision planner uploads a local-only change and downloads a remote-only change',()=>{
  const base=meta(1,'a');
  assert.equal(api.planCoverRevision(meta(2,'b'),base,base).action,'upload');
  assert.equal(api.planCoverRevision(base,meta(2,'c'),base).action,'download');
});

test('cover revision planner preserves concurrent divergent edits as a conflict',()=>{
  const base=meta(1,'a');
  assert.equal(api.planCoverRevision(meta(2,'b'),meta(2,'c'),base).action,'conflict');
});

test('cover revision planner recognises concurrent identical edits as converged',()=>{
  const base=meta(1,'a'),same=meta(2,'b');
  assert.equal(api.planCoverRevision(same,same,base).action,'same');
});

test('legacy image records require byte verification when metadata is absent or disagrees',()=>{
  assert.equal(api.planCoverRevision(meta(1,'a'),meta(1,'b'),null).action,'verify-bytes');
  assert.equal(api.planCoverRevision(meta(1,'a'),meta(1,'b'),meta(1,'c')).action,'conflict');
  assert.equal(api.planCoverRevision(null,null,null).action,'missing');
});

test('revision numbers alone never choose a winner for concurrent edits',()=>{
  const base=meta(1,'a');
  assert.equal(api.planCoverRevision(meta(99,'b'),meta(2,'c'),base).action,'conflict');
  assert.equal(api.planCoverRevision(meta(2,'a'),meta(50,'c'),base).action,'download');
});

test('revision planner fails closed when the recorded baseline is malformed',()=>{
  assert.throws(()=>api.planCoverRevision(meta(2,'b'),meta(1,'a'),{version:1,revision:0,fingerprint:'sha256:'+'a'.repeat(64)}),/metadata is invalid/);
});

const accountId='123e4567-e89b-12d3-a456-426614174000';
const coverKey='Manga|Example';
const fingerprint='sha256:'+'a'.repeat(64);

test('immutable cover object paths are canonical and bind account, key, revision and fingerprint',()=>{
  const path=api.coverObjectPath(accountId,coverKey,3,fingerprint);
  assert.equal(path,accountId+'/'+Buffer.from(coverKey).toString('hex')+'/3-'+'a'.repeat(64)+'.bin');
  assert.throws(()=>api.coverObjectPath('../other',coverKey,3,fingerprint),/account identity/);
  assert.throws(()=>api.coverObjectPath(accountId,'',3,fingerprint),/identity or revision/);
  assert.throws(()=>api.coverObjectPath(accountId,coverKey,0,fingerprint),/identity or revision/);
  assert.throws(()=>api.coverObjectPath(accountId,coverKey,3,'sha256:bad'),/metadata is invalid/);
});

test('cover-state pointers validate exact identity and immutable object references',()=>{
  const row={path:'cover-state/'+Buffer.from(coverKey).toString('hex'),data:{
    version:1,key:coverKey,revision:2,fingerprint,
    objectPath:api.coverObjectPath(accountId,coverKey,2,fingerprint)
  }};
  assert.equal(api.validateCoverState(row,coverKey,accountId).revision,2);
  assert.throws(()=>api.validateCoverState(row,'Novel|Other',accountId),/identity, revision or fingerprint/);
  assert.throws(()=>api.validateCoverState(row,coverKey,'123e4567-e89b-12d3-a456-426614174001'),/object path/);
  assert.throws(()=>api.validateCoverState({...row,path:'cover-state/2e2e2f2f'},coverKey,accountId),/identity, revision or fingerprint/);
  assert.throws(()=>api.validateCoverState({...row,data:{...row.data,objectPath:'../mutable'}},coverKey,accountId),/immutable object path/);
});

test('cover-state transitions increment only the expected revision and reject stale writers',()=>{
  const first=api.createCoverStateTransition(null,0,coverKey,accountId,fingerprint);
  assert.equal(first.data.revision,1);
  assert.equal(api.validateCoverState(first,coverKey,accountId).revision,1);
  const second=api.createCoverStateTransition(first,1,coverKey,accountId,'sha256:'+'b'.repeat(64));
  assert.equal(second.data.revision,2);
  assert.throws(()=>api.createCoverStateTransition(first,0,coverKey,accountId,fingerprint),/state conflict/);
  assert.throws(()=>api.createCoverStateTransition(null,0,coverKey,accountId,'invalid'),/metadata is invalid/);
});

test('local cover baselines preserve legacy absence and validate acknowledged revisions',()=>{
  assert.equal(api.readCoverBaseline({id:'account-a'},'Manga|old'),null);
  const saved=api.createCoverBaseline({},'Manga|new',3,'sha256:'+'c'.repeat(64));
  assert.deepEqual(JSON.parse(JSON.stringify(api.readCoverBaseline({coverVersions:saved},'Manga|new'))),{
    version:1,revision:3,fingerprint:'sha256:'+'c'.repeat(64)
  });
  assert.equal(api.readCoverBaseline({coverVersions:saved},'Manga|missing'),null);
});

test('malformed local cover baselines fail closed instead of becoming a legacy baseline',()=>{
  for(const coverVersions of [null,[],{x:{}},{x:{version:1,revision:0,fingerprint:'bad'}}])
    assert.throws(()=>api.readCoverBaseline({coverVersions},'x'),/Cover baseline is invalid|Cover revision metadata is invalid/);
});

test('cover baseline updates preserve other keys and require a valid next revision',()=>{
  const current={'Manga|a':{version:1,revision:2,fingerprint:'sha256:'+'a'.repeat(64)}};
  const next=api.createCoverBaseline(current,'Manga|b',1,'sha256:'+'b'.repeat(64));
  assert.deepEqual(Object.keys(api.validateCoverBaseline(next)),['Manga|a','Manga|b']);
  assert.equal(next['Manga|a'].revision,2);
  assert.equal(next['Manga|b'].revision,1);
  assert.throws(()=>api.createCoverBaseline(current,'Manga|b',0,'sha256:'+'b'.repeat(64)),/Cover revision metadata is invalid/);
});


test('local reconciliation planner derives safe upload, download and converged actions from acknowledged baselines',()=>{
  const base=meta(4,'a'),remoteChanged=meta(5,'b');
  const unchanged=api.planLocalCoverReconciliation(base.fingerprint,remoteChanged,base);
  assert.equal(unchanged.action,'download');
  assert.equal(unchanged.local.revision,4);
  const changed=api.planLocalCoverReconciliation('sha256:'+'c'.repeat(64),base,base);
  assert.equal(changed.action,'upload');
  assert.equal(changed.local.revision,5);
  const converged=api.planLocalCoverReconciliation(remoteChanged.fingerprint,remoteChanged,base);
  assert.equal(converged.action,'same');
  assert.equal(converged.local.revision,5);
});

test('local reconciliation planner requires byte verification without a legacy baseline',()=>{
  const remote=meta(3,'a');
  assert.equal(api.planLocalCoverReconciliation('sha256:'+'b'.repeat(64),remote,null).action,'verify-bytes');
  assert.equal(api.planLocalCoverReconciliation(remote.fingerprint,remote,null).action,'same');
  assert.equal(api.planLocalCoverReconciliation('sha256:'+'b'.repeat(64),null,null).action,'upload');
  assert.equal(api.planLocalCoverReconciliation(null,remote,null).action,'download');
});

test('local reconciliation planner detects two-device divergent changes regardless of revision ordering',()=>{
  const base=meta(2,'a'),remote=meta(50,'c');
  const plan=api.planLocalCoverReconciliation('sha256:'+'b'.repeat(64),remote,base);
  assert.equal(plan.action,'conflict');
  assert.equal(plan.local.revision,3);
  assert.equal(plan.remote.revision,50);
});

test('local reconciliation planner rejects malformed local fingerprints and unsafe revision overflow',()=>{
  assert.throws(()=>api.planLocalCoverReconciliation('invalid',meta(1,'a'),null),/local fingerprint is invalid/);
  const max=meta(Number.MAX_SAFE_INTEGER,'a');
  assert.throws(()=>api.planLocalCoverReconciliation('sha256:'+'b'.repeat(64),max,max),/safe integer range/);
});


test('reconciliation accepts the normalized pointer shape returned by complete cloud-state reads',()=>{
  const remote={key:'Manga|remote',revision:7,fingerprint:'sha256:'+'d'.repeat(64),
    objectPath:accountId+'/'+Buffer.from('Manga|remote').toString('hex')+'/7-'+'d'.repeat(64)+'.bin'};
  const plan=api.planLocalCoverReconciliation(remote.fingerprint,remote,null);
  assert.equal(plan.action,'same');
  assert.equal(plan.remote.revision,7);
});


test('cover revision planner rejects a pointer that regresses behind the acknowledged baseline',()=>{
  const base=meta(5,'a');
  assert.equal(api.planCoverRevision(meta(5,'a'),meta(4,'a'),base).action,'conflict');
  assert.equal(api.planCoverRevision(null,meta(4,'a'),base).action,'conflict');
});

test('cover revision planner rejects changed bytes published under the same revision',()=>{
  const base=meta(5,'a');
  assert.equal(api.planCoverRevision(meta(5,'a'),meta(5,'b'),base).action,'conflict');
  assert.equal(api.planCoverRevision(meta(6,'b'),meta(5,'b'),base).action,'conflict');
});


test('validated cloud pointers retain the revision schema consumed by reconciliation planning',()=>{
  const row={path:'cover-state/'+Buffer.from(coverKey).toString('hex'),data:{
    version:1,key:coverKey,revision:3,fingerprint,
    objectPath:api.coverObjectPath(accountId,coverKey,3,fingerprint)
  }};
  const remote=api.validateCoverState(row,coverKey,accountId);
  assert.equal(remote.version,1);
  assert.equal(api.planLocalCoverReconciliation(fingerprint,remote,remote).action,'same');
});


test('acknowledged local cover baselines cannot regress or change content without a new revision',()=>{
  const current={'Manga|a':{version:1,revision:4,fingerprint:'sha256:'+'a'.repeat(64)}};
  assert.throws(()=>api.createCoverBaseline(current,'Manga|a',3,'sha256:'+'b'.repeat(64)),/cannot move backwards/);
  assert.throws(()=>api.createCoverBaseline(current,'Manga|a',4,'sha256:'+'b'.repeat(64)),/cannot move backwards/);
  assert.equal(api.createCoverBaseline(current,'Manga|a',4,'sha256:'+'a'.repeat(64))['Manga|a'].revision,4);
  assert.equal(api.createCoverBaseline(current,'Manga|a',5,'sha256:'+'b'.repeat(64))['Manga|a'].revision,5);
});


test('a missing cloud pointer after an acknowledged revision is treated as a conflict',()=>{
  const base=meta(4,'a');
  assert.equal(api.planCoverRevision(meta(4,'a'),null,base).action,'conflict');
  assert.equal(api.planCoverRevision(meta(5,'b'),null,base).action,'conflict');
  assert.equal(api.planCoverRevision(null,null,base).action,'conflict');
});


test('confirmed cover baseline updates preserve unrelated account and title metadata',()=>{
  const metaState={id:accountId,at:'2026-12-22T12:00:00.000Z',hash:'123:4',keys:['Manga|Example'],stateVersions:[{key:'Manga|Example',version:2}]};
  const confirmed={version:1,revision:3,fingerprint:'sha256:'+'d'.repeat(64)};
  const next=api.updateCoverBaseline(metaState,coverKey,confirmed);
  assert.equal(next.id,accountId);
  assert.equal(next.at,metaState.at);
  assert.equal(next.hash,metaState.hash);
  assert.deepEqual(JSON.parse(JSON.stringify(next.keys)),metaState.keys);
  assert.deepEqual(JSON.parse(JSON.stringify(next.stateVersions)),metaState.stateVersions);
  assert.deepEqual(JSON.parse(JSON.stringify(next.coverVersions[coverKey])),confirmed);
  assert.equal(Object.prototype.hasOwnProperty.call(metaState,'coverVersions'),false,'the previous metadata object is not mutated');
});

test('confirmed cover baseline updater refuses malformed metadata and unconfirmed revisions',()=>{
  assert.throws(()=>api.updateCoverBaseline(null,coverKey,meta(1,'a')),/cloud metadata is invalid/);
  assert.throws(()=>api.updateCoverBaseline({coverVersions:{bad:{}}},coverKey,meta(1,'a')),/Cover baseline is invalid|Cover revision metadata is invalid/);
  const prior={coverVersions:{[coverKey]:meta(3,'a')}};
  assert.throws(()=>api.updateCoverBaseline(prior,coverKey,meta(2,'b')),/cannot move backwards/);
});
