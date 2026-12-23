'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','js/26-cloud-sync.js'),'utf8');
const start=source.indexOf('  async function migrateLegacyCover(');
const end=source.indexOf('  function updateCoverBaseline(',start);
assert.ok(start>=0&&end>start,'legacy migration orchestration helper exists');

function harness({local=null,legacy=null,pointer=null,localFingerprint='sha256:'+'a'.repeat(64),legacyFingerprint='sha256:'+'a'.repeat(64)}={}){
  const calls=[];
  const context={
    validateDownloadedCover(value,key){
      if(!value||typeof value!=='object'||typeof value.d!=='string'||!value.d.startsWith('data:image/'))
        throw new Error('Cloud cover "'+key+'" is missing or invalid.');
      return value;
    },
    fingerprintCover:async value=>value===local?localFingerprint:legacyFingerprint,
    reconcileVersionedCover:async(...args)=>{
      calls.push(args);
      return {action:'upload',value:args[1],baseline:{version:1,revision:1,fingerprint:localFingerprint}};
    },
    Array,Object,Error,Promise,String
  };
  vm.runInNewContext(source.slice(start,end)+';globalThis.migrate=migrateLegacyCover;',context);
  return {migrate:context.migrate,calls,local,legacy,pointer};
}

const valid=value=>({d:'data:image/png;base64,'+value});

test('legacy migration refuses to run when a versioned pointer already exists',async()=>{
  const h=harness({local:valid('LOCAL'),legacy:valid('LOCAL'),pointer:{revision:1}});
  await assert.rejects(h.migrate('Manga|A',h.local,h.legacy,h.pointer,'account-a','token'),/pointer already exists/);
  assert.equal(h.calls.length,0);
});

test('legacy migration preserves divergent local and legacy bytes without publishing a pointer',async()=>{
  const h=harness({local:valid('LOCAL'),legacy:valid('CLOUD'),localFingerprint:'sha256:'+'a'.repeat(64),legacyFingerprint:'sha256:'+'b'.repeat(64)});
  await assert.rejects(h.migrate('Manga|A',h.local,h.legacy,null,'account-a','token'),/local and legacy records differ/);
  assert.equal(h.calls.length,0);
});

test('legacy migration publishes only after local and legacy packed fingerprints agree',async()=>{
  const h=harness({local:valid('SAME'),legacy:valid('SAME')});
  const result=await h.migrate('Manga|A',h.local,h.legacy,null,'account-a','token');
  assert.equal(h.calls.length,1);
  assert.equal(h.calls[0][0],'Manga|A');
  assert.equal(h.calls[0][1],h.local);
  assert.equal(h.calls[0][2],null);
  assert.equal(h.calls[0][3],null);
  assert.equal(h.calls[0][4],'account-a');
  assert.equal(result.action,'migrate');
  assert.equal(result.legacyVerified,true);
});

test('legacy-only migration uses the verified cloud value and reports that local hydration is needed',async()=>{
  const legacy=valid('CLOUD'),h=harness({legacy});
  const result=await h.migrate('Manga|A',null,legacy,null,'account-a','token');
  assert.equal(h.calls.length,1);
  assert.equal(h.calls[0][1],legacy);
  assert.equal(result.value,legacy);
  assert.equal(result.legacyVerified,true);
});

test('local-only migration can seed a first pointer without inventing a legacy copy',async()=>{
  const local=valid('LOCAL'),h=harness({local});
  const result=await h.migrate('Manga|A',local,null,null,'account-a','token');
  assert.equal(h.calls.length,1);
  assert.equal(h.calls[0][1],local);
  assert.equal(result.legacyVerified,false);
});

test('migration with neither local nor legacy image performs no cloud write',async()=>{
  const h=harness();
  const result=await h.migrate('Manga|A',null,null,null,'account-a','token');
  assert.deepEqual(JSON.parse(JSON.stringify(result)),{action:'missing',value:null,baseline:null,legacyVerified:false});
  assert.equal(h.calls.length,0);
});

test('migration rejects malformed local or legacy image records before fingerprinting',async()=>{
  const h=harness({local:{d:'not-image'}});
  await assert.rejects(h.migrate('Manga|A',h.local,null,null,'account-a','token'),/missing or invalid/);
  assert.equal(h.calls.length,0);
});

test('active cover sync remains on the legacy path until stale-client compatibility is implemented',()=>{
  const coversStart=source.indexOf('  async function covers(t,id){');
  const syncStart=source.indexOf('  async function sync(manual)',coversStart);
  assert.ok(coversStart>=0&&syncStart>coversStart,'active cover sync exists');
  const active=source.slice(coversStart,syncStart);
  assert.equal(active.includes('readCoverStates('),false);
  assert.equal(active.includes('migrateLegacyCover('),false);
  assert.equal(active.includes('reconcileVersionedCover('),false);
  assert.match(active,/assertSameCover\(localValue,remoteValue,k\)/);
});
