'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');

/* Planning model only: this serialises simulated per-cover transactions.
   It does NOT emulate PostgreSQL MVCC snapshots, Storage triggers, RLS,
   resumable uploads, or Supabase's managed storage service. */

class LockTable{
  constructor(){this.tails=new Map()}
  async withLock(key,work){
    const previous=this.tails.get(key)||Promise.resolve();
    let release;
    const gate=new Promise(resolve=>{release=resolve});
    const tail=previous.then(()=>gate);
    this.tails.set(key,tail);
    await previous;
    try{return await work()}
    finally{
      release();
      if(this.tails.get(key)===tail)this.tails.delete(key);
    }
  }
}

class ReservationModel{
  constructor(){
    this.locks=new LockTable();
    this.markers=new Set();
    this.pointers=new Set();
    this.legacy=new Map();
  }
  key(owner,cover){return owner+':'+cover}
  async legacyWrite(owner,cover,value,channel='storage'){
    const key=this.key(owner,cover);
    return this.locks.withLock(key,async()=>{
      if(this.markers.has(key)||this.pointers.has(key))
        return {accepted:false,reason:'reserved-or-versioned'};
      this.legacy.set(channel+':'+key,value);
      return {accepted:true};
    });
  }
  async reserve(owner,cover){
    const key=this.key(owner,cover);
    return this.locks.withLock(key,async()=>{
      if(this.markers.has(key)||this.pointers.has(key))return {reserved:false};
      this.markers.add(key);
      return {reserved:true};
    });
  }
  async publish(owner,cover,revision){
    const key=this.key(owner,cover);
    return this.locks.withLock(key,async()=>{
      if(!this.markers.has(key))return false;
      this.pointers.add(key);
      this.markers.delete(key);
      this.legacy.set(key+':revision',revision);
      return true;
    });
  }
}

const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('legacy writer obtains the lock first; reservation waits for it to finish',async()=>{
  const model=new ReservationModel();
  let releaseWriter;
  const hold=new Promise(resolve=>{releaseWriter=resolve});
  const writer=model.locks.withLock('user-a:cover-1',async()=>{
    model.legacy.set('storage:user-a:cover-1','legacy-value');
    await hold;
  });
  await tick();
  const reservation=model.reserve('user-a','cover-1');
  releaseWriter();
  await writer;
  assert.deepEqual(await reservation,{reserved:true});
  assert.equal(model.legacy.get('storage:user-a:cover-1'),'legacy-value');
});

test('reservation obtains the lock first; later legacy Storage writes are rejected',async()=>{
  const model=new ReservationModel();
  assert.deepEqual(await model.reserve('user-a','cover-1'),{reserved:true});
  assert.deepEqual(await model.legacyWrite('user-a','cover-1','stale'),{
    accepted:false,reason:'reserved-or-versioned'
  });
  assert.equal(model.legacy.has('storage:user-a:cover-1'),false);
});

test('an interrupted migration leaves its marker fail-closed',async()=>{
  const model=new ReservationModel();
  await model.reserve('user-a','cover-1');
  assert.equal((await model.legacyWrite('user-a','cover-1','late-old-client')).accepted,false);
  assert.equal(model.markers.has('user-a:cover-1'),true);
});

test('a published pointer permanently blocks legacy writes',async()=>{
  const model=new ReservationModel();
  await model.reserve('user-a','cover-1');
  assert.equal(await model.publish('user-a','cover-1','revision-1'),true);
  assert.equal((await model.legacyWrite('user-a','cover-1','stale')).accepted,false);
  assert.equal(model.markers.has('user-a:cover-1'),false);
  assert.equal(model.pointers.has('user-a:cover-1'),true);
});

test('identical logical keys belonging to different users remain isolated',async()=>{
  const model=new ReservationModel();
  await model.reserve('user-a','same-cover');
  assert.deepEqual(await model.legacyWrite('user-b','same-cover','user-b-value'),{accepted:true});
  assert.equal((await model.legacyWrite('user-a','same-cover','stale')).accepted,false);
});

test('duplicate reservations cannot replace a marker or an existing pointer',async()=>{
  const model=new ReservationModel();
  assert.equal((await model.reserve('user-a','cover-1')).reserved,true);
  assert.equal((await model.reserve('user-a','cover-1')).reserved,false);
  await model.publish('user-a','cover-1','revision-1');
  assert.equal((await model.reserve('user-a','cover-1')).reserved,false);
});

test('Storage and legacy shelf_docs writes share one per-cover guard',async()=>{
  const model=new ReservationModel();
  await model.reserve('user-a','cover-1');
  assert.equal((await model.legacyWrite('user-a','cover-1','old-object','storage')).accepted,false);
  assert.equal((await model.legacyWrite('user-a','cover-1','old-row','shelf_docs')).accepted,false);
});

test('pointer publication and marker release are one atomic model transition',async()=>{
  const model=new ReservationModel();
  await model.reserve('user-a','cover-1');
  assert.equal(await model.publish('user-a','cover-1','revision-1'),true);
  assert.equal(model.markers.has('user-a:cover-1'),false);
  assert.equal(model.pointers.has('user-a:cover-1'),true);
  assert.equal(model.legacy.get('user-a:cover-1:revision'),'revision-1');
});
