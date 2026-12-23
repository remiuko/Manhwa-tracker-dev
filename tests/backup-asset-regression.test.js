'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const storageSource = fs.readFileSync(path.join(root, 'js/02-storage-sync.js'), 'utf8');
const editorSource = fs.readFileSync(path.join(root, 'js/03-library-render.js'), 'utf8');
const importSource = fs.readFileSync(path.join(root, 'js/04-import-export.js'), 'utf8');
const htmlSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function loadPutCover({ initial = {}, storageWrite, cloudWrite } = {}) {
  const covers = { ...initial };
  const saved = [];
  const warnings = [];
  let draws = 0;
  const context = {
    covers,
    canSave: true,
    thVersions: new Map(),
    covRef: cloudWrite ? { doc: key => ({ set: value => cloudWrite(key, value) }) } : null,
    KEY: 'manhwaShelf.v1',
    localStorage: {
      setItem(key, value) {
        if (storageWrite) return storageWrite(key, value);
        saved.push([key, value]);
      }
    },
    warn: message => warnings.push(message),
    invalidateThumbnails: () => {},
    queueDraw: () => { draws++; }
  };
  const match = storageSource.match(/async function putCover\(k,d\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'putCover implementation is present');
  const failureHelper = storageSource.match(/function storageFailureMessage\(e,action='save'\) \{[\s\S]*?\n\}/);
  assert.ok(failureHelper, 'storage failure message helper is present');
  vm.runInNewContext(failureHelper[0] + '\n' + match[0] + '\nglobalThis.testPutCover=putCover;', context);
  return { putCover: context.testPutCover, covers, saved, warnings, get draws() { return draws; } };
}

function loadPutCovers({ initial = {}, storageWrite, cloudWrite } = {}) {
  const covers = { ...initial }, saved = [], warnings = [];
  let draws = 0, invalidations = 0;
  const context = {
    covers, canSave: true, KEY: 'manhwaShelf.v1', thVersions: new Map(),
    covRef: cloudWrite ? { doc: key => ({ set: value => cloudWrite(key, value) }) } : null,
    localStorage: { setItem(key, value) { if (storageWrite) return storageWrite(key, value); saved.push([key, value]); } },
    warn: message => warnings.push(message),
    invalidateThumbnails: () => { invalidations++; },
    queueDraw: () => { draws++; }
  };
  const match = storageSource.match(/async function putCovers\(entries\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'putCovers implementation is present');
  const helper = storageSource.match(/function storageFailureMessage\(e,action='save'\) \{[\s\S]*?\n\}/);
  assert.ok(helper);
  vm.runInNewContext(helper[0] + '\n' + match[0] + '\nglobalThis.testPutCovers=putCovers;', context);
  return { putCovers: context.testPutCovers, covers, saved, warnings, get draws() { return draws; }, get invalidations() { return invalidations; } };
}

test('local save failure pauses future writes but preserves in-memory changes for backup', () => {
  const match=storageSource.match(/function save\(\) \{[\s\S]*?\n\}/);
  assert.ok(match,'save function exists');
  const warnings=[],writes=[];
  const context={
    ready:true,ref:null,canSave:true,list:[{title:'Unsaved title'}],KEY:'shelf',
    SYNC:{pe:false},
    localStorage:{setItem:(key,value)=>{writes.push([key,value]);const e=new Error('full');e.name='QuotaExceededError';throw e}},
    storageFailureMessage:()=> 'Browser storage is full.',
    warn:m=>warnings.push(m),syncUI:()=>{context.synced=true},draw:()=>{context.drawn=true}
  };
  vm.runInNewContext(match[0]+';globalThis.runSave=save;',context);
  context.runSave();
  assert.equal(context.canSave,false);
  assert.equal(context.SYNC.pe,true);
  assert.equal(context.list[0].title,'Unsaved title');
  assert.equal(writes.length,1);
  assert.match(warnings[0],/may still be exported/);
  assert.equal(context.synced,true);
  assert.equal(context.drawn,undefined);
  context.runSave();
  assert.equal(writes.length,1,'subsequent save attempts must not overwrite or repeatedly retry');
  assert.match(warnings.at(-1),/Do not reload/);
});

test('local cover-store parser preserves an empty store but rejects corrupt shapes', () => {
  const helper=storageSource.match(/function loadLocalCovers\(raw\) \{[\s\S]*?\n\}/);
  assert.ok(helper,'local cover-store parser exists');
  const context={};
  vm.runInNewContext(helper[0]+';globalThis.read=loadLocalCovers;',context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.read(null))),{});
  assert.deepEqual(JSON.parse(JSON.stringify(context.read(''))),{});
  assert.deepEqual(JSON.parse(JSON.stringify(context.read('{"cover":"data:image/png;base64,AA=="}'))),{cover:'data:image/png;base64,AA=='});
  for(const raw of ['not-json','[]','null','"text"','42','{"cover":null}','{"cover":{"d":"data:image/png;base64,AA=="}}'])
    assert.throws(() => context.read(raw),undefined,raw);
});

test('unreadable local cover store pauses subsequent local image writes', () => {
  const local=storageSource.slice(storageSource.indexOf('function local()'),storageSource.indexOf('/**\n * Loads the saved library'));
  assert.match(local,/const rawCovers=localStorage\.getItem\(KEY\+'\.c'\)/);
  assert.match(local,/covers=loadLocalCovers\(rawCovers\)/);
  assert.match(local,/canSave=false/);
  assert.match(local,/Saved images could not be read/);
  const batch=storageSource.match(/async function putCovers\(entries\) \{([\s\S]*?)\n\}/);
  const single=storageSource.match(/async function putCover\(k,d\) \{([\s\S]*?)\n\}/);
  assert.match(batch[1],/if\(!covRef&&!canSave\)/);
  assert.match(single[1],/if\(!covRef&&!canSave\)/);
});

test('batch cover persistence writes local storage once and invalidates derived thumbnails', async () => {
  const state = loadPutCovers({ initial: { 'a_th600': 'old-thumb' } });
  assert.equal(await state.putCovers([['a', 'image-a'], ['b', 'image-b']]), true);
  assert.equal(state.saved.length, 1);
  assert.equal(state.covers.a, 'image-a');
  assert.equal(state.covers.b, 'image-b');
  assert.equal(state.covers.a_th600, undefined);
  assert.equal(state.draws, 1);
});

test('failed local batch cover persistence rolls back every in-memory image', async () => {
  const state = loadPutCovers({ initial: { a: 'old-a', b: 'old-b' }, storageWrite: () => { throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); } });
  assert.equal(await state.putCovers([['a', 'new-a'], ['b', 'new-b']]), false);
  assert.equal(state.covers.a, 'old-a');
  assert.equal(state.covers.b, 'old-b');
  assert.match(state.warnings[0], /storage is full/i);
  assert.equal(state.draws, 0);
});

test('cloud batch cover persistence waits for every write before success', async () => {
  const pending = [];
  const state = loadPutCovers({ cloudWrite: (key) => new Promise(resolve => pending.push({ key, resolve })) });
  const result = state.putCovers([['a', 'image-a'], ['b', 'image-b']]);
  await Promise.resolve();
  assert.equal(pending.length, 2);
  pending.forEach(x => x.resolve());
  assert.equal(await result, true);
  assert.equal(state.invalidations, 2);
  assert.equal(state.draws, 1);
});

test('failed cloud cover batch waits for every in-flight write before rollback returns', async () => {
  let finishSecond, settled=false;
  const state=loadPutCovers({
    initial:{a:'old-a',b:'old-b'},
    cloudWrite:key => key==='a'
      ? Promise.reject(new Error('offline'))
      : new Promise(resolve => { finishSecond=resolve; })
  });
  const result=state.putCovers([['a','new-a'],['b','new-b']]).then(value => { settled=true; return value; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled,false,'the failed batch must still await the second write');
  finishSecond();
  assert.equal(await result,false);
  assert.equal(state.covers.a,'old-a');
  assert.equal(state.covers.b,'old-b');
  assert.equal(state.draws,0);
});

test('failed cloud batch cover persistence rolls back memory and does not publish redraw', async () => {
  const state = loadPutCovers({ initial: { a: 'old-a', b: 'old-b' }, cloudWrite: async key => { if (key === 'b') throw new Error('offline'); } });
  assert.equal(await state.putCovers([['a', 'new-a'], ['b', 'new-b']]), false);
  assert.equal(state.covers.a, 'old-a');
  assert.equal(state.covers.b, 'old-b');
  assert.equal(state.draws, 0);
});

test('local cover persistence reports success only after storage completes', async () => {
  const state = loadPutCover();
  assert.equal(await state.putCover('cover-a', 'data:image/png;base64,AA=='), true);
  assert.equal(state.covers['cover-a'], 'data:image/png;base64,AA==');
  assert.equal(state.saved.length, 1);
  assert.equal(state.saved[0][0], 'manhwaShelf.v1.c');
  assert.equal(JSON.parse(state.saved[0][1])['cover-a'], 'data:image/png;base64,AA==');
  assert.equal(state.draws, 1);
  assert.equal(state.warnings.length, 0);
});

test('quota and storage permission failures receive actionable warnings', () => {
  const helper=storageSource.match(/function storageFailureMessage\(e,action='save'\) \{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context={};
  vm.runInNewContext(helper[0],context);
  assert.match(context.storageFailureMessage({name:'QuotaExceededError'}),/storage is full/i);
  assert.match(context.storageFailureMessage({name:'SecurityError'}),/permissions/i);
  assert.match(context.storageFailureMessage(new Error(),'import'),/library was not replaced/i);
});

test('failed local cover persistence restores the previous in-memory image and reports failure', async () => {
  const state = loadPutCover({
    initial: { 'cover-a': 'old-image' },
    storageWrite: () => { throw new Error('quota exceeded'); }
  });
  assert.equal(await state.putCover('cover-a', 'new-image'), false);
  assert.equal(state.covers['cover-a'], 'old-image');
  assert.equal(state.draws, 0);
  assert.equal(state.warnings.length, 1);
});

test('cloud cover persistence is awaited before putCover reports success', async () => {
  let finish, completed = false;
  const state = loadPutCover({
    cloudWrite: () => new Promise(resolve => {
      finish = () => { completed = true; resolve(); };
    })
  });
  const pending = state.putCover('cover-a', 'image-data');
  await Promise.resolve();
  assert.equal(completed, false);
  finish();
  assert.equal(await pending, true);
  assert.equal(completed, true);
  assert.equal(state.draws, 1);
});

test('failed cloud cover persistence rolls back the in-memory replacement', async () => {
  const state = loadPutCover({
    initial: { 'cover-a': 'old-image' },
    cloudWrite: async () => { throw new Error('offline'); }
  });
  assert.equal(await state.putCover('cover-a', 'new-image'), false);
  assert.equal(state.covers['cover-a'], 'old-image');
  assert.equal(state.draws, 0);
  assert.equal(state.warnings.length, 1);
});

test('title editor waits for all selected images before saving the title', () => {
  assert.match(editorSource, /\$\('#dlg'\)\.onclose=async\(\) => \{/);
  assert.match(editorSource, /const entries=pic\.map\(\(data,n\)=>\[/);
  assert.match(editorSource, /if\(!await putCovers\(entries\)\)/);
  assert.ok(editorSource.indexOf('if(!await putCovers(entries))') < editorSource.indexOf('editing===null? list.push(m):list[editing]=m'));
});

test('JSON backup parser retains per-title images for single-title recovery', () => {
  assert.match(importSource, /restoreItems=\[\]/);
  assert.match(importSource, /restoreItems\.push\(\{item:m,pics:titlePics\}\)/);
  assert.match(importSource, /\$\('#ir'\)\.onclick=async\(\)=>\{/);
  assert.match(importSource, /window\.restoreCloudTitle\(item\)/);
  assert.match(importSource, /for\(const \[k,d\] of selected\.pics\)/);
  assert.match(htmlSource, /Restore one title/);
});

test('backup imports re-key every image and preserve title, review and Showcase references',()=>{
  const helper=importSource.match(/function rekeyBackupImages\(items,pics,restoreItems,showcase\) \{[\s\S]*?\n\}/);
  assert.ok(helper,'backup image re-key helper exists');
  const item={
    title:'Imported title',cover:'cover-old',gallery:'cover-old,gallery-old',
    reviews:[{attachments:['review-old','cover-old']}],
    reviewDraft:{attachments:['draft-old']}
  };
  const restore={item,pics:[['cover-old','data:image/png;base64,C'],['review-old','data:image/png;base64,R']]};
  const pics=[
    ['cover-old','data:image/png;base64,C'],
    ['gallery-old','data:image/png;base64,G'],
    ['review-old','data:image/png;base64,R'],
    ['draft-old','data:image/png;base64,D'],
    ['show-old','data:image/png;base64,S'],
    ['show-oldt','data:image/png;base64,T']
  ];
  const context={Date,Math};
  vm.runInNewContext(helper[0]+';globalThis.rekey=rekeyBackupImages;',context);
  const result=context.rekey([item],pics,[restore],[{id:'show-old',w:100,h:80,k:'x'}]);
  const mapped=new Map(result.pics);
  assert.equal(new Set(result.pics.map(([key])=>key)).size,result.pics.length);
  assert.notEqual(item.cover,'cover-old');
  assert.ok(mapped.has(item.cover));
  const gallery=item.gallery.split(',');
  assert.ok(gallery.every(key=>mapped.has(key)));
  assert.ok(item.reviews[0].attachments.every(key=>mapped.has(key)));
  assert.ok(item.reviewDraft.attachments.every(key=>mapped.has(key)));
  assert.ok(restore.pics.every(([key])=>mapped.has(key)));
  assert.notEqual(result.showcase[0].id,'show-old');
  assert.ok(mapped.has(result.showcase[0].id));
  assert.ok(mapped.has(result.showcase[0].id+'t'));
  assert.equal(mapped.get(result.showcase[0].id+'t'),'data:image/png;base64,T');
  assert.equal(mapped.get(result.showcase[0].id),'data:image/png;base64,S');
});

test('title backup export refuses missing referenced image data', () => {
  const start=importSource.indexOf('function titleBackupRecord(m) {');
  const end=importSource.indexOf('/* A backup can repeat',start);
  const context={covers:{},extra:m=>String(m.gallery||'').split(',')};
  vm.runInNewContext(importSource.slice(start,end),context);
  assert.throws(()=>context.titleBackupRecord({title:'Missing cover',cover:'gone',gallery:'',reviews:[]}),/referenced title image is missing/);
  assert.throws(()=>context.titleBackupRecord({title:'Missing gallery',cover:'',gallery:'gone',reviews:[]}),/referenced title image is missing/);
});

test('Showcase images and metadata are included in complete backups', () => {
  const helper=importSource.match(/function showcaseBackupRecord\(\) \{[\s\S]*?\n\}/);
  assert.ok(helper, 'Showcase backup helper is present');
  const context={covers:{
    showcase:JSON.stringify([{id:'s-one',w:1200,h:800,k:'manga'}]),
    's-one':'data:image/jpeg;base64,full',
    's-onet':'data:image/jpeg;base64,thumb'
  }};
  vm.runInNewContext(helper[0]+'\nglobalThis.makeShowcaseBackup=showcaseBackupRecord;',context);
  const record=context.makeShowcaseBackup();
  assert.equal(record._shelfBackup,'showcase-v1');
  assert.equal(record.showcaseData[0].item.id,'s-one');
  assert.match(record.showcaseData[0].full,/base64,full/);
  assert.match(record.showcaseData[0].thumb,/base64,thumb/);
});

test('Showcase backup export refuses incomplete image records', () => {
  const helper=importSource.match(/function showcaseBackupRecord\(\) \{[\s\S]*?\n\}/);
  const context={covers:{showcase:JSON.stringify([{id:'missing',w:400,h:300}])}};
  vm.runInNewContext(helper[0]+'\nglobalThis.makeShowcaseBackup=showcaseBackupRecord;',context);
  assert.throws(()=>context.makeShowcaseBackup(),/Showcase image is missing/);
});

test('backup import recognises Showcase metadata and restores image keys in the same batch', () => {
  assert.ok(importSource.includes("raw.filter(o => o&&o._shelfBackup==='showcase-v1')"));
  assert.ok(importSource.includes("addBackupPicture(pics,seenPics,x.id,record.full)"));
  assert.ok(importSource.includes("addBackupPicture(pics,seenPics,x.id+'t',record.thumb)"));
  assert.ok(importSource.includes("imageWrites.push(['showcase',JSON.stringify(imp.showcase)])"));
  assert.ok(importSource.includes("const n=raw.filter(o => !(o&&o._shelfBackup==='showcase-v1')).map"));
  assert.ok(importSource.includes('showcaseIds.has(x.id)'));
  assert.ok(importSource.includes('A Showcase image is missing or invalid in this backup.'));
});

test('backup import batches image writes and leaves the library untouched on failure', () => {
  assert.match(importSource, /\$\('#im'\)\.onclick=async\(\) => \{/);
  assert.match(importSource, /if\(imageWrites\.length&&!await putCovers\(imageWrites\)\)/);
  assert.ok(importSource.indexOf('if(imageWrites.length&&!await putCovers(imageWrites))') < importSource.indexOf('list=imp.items'));
  assert.match(importSource, /Your library was not replaced/);
});

test('application JavaScript files parse before regression tests run', () => {
  const dir = path.join(root, 'js');
  for (const name of fs.readdirSync(dir).filter(name => name.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.doesNotThrow(() => new vm.Script(source, { filename: name }), name + ' must parse');
  }
});

test('full JSON backup serializes one expanded title record at a time into a Blob', () => {
  assert.match(importSource, /function titleBackupRecord\(m\) \{/);
  assert.match(importSource, /const parts=\['\['\];\s*for\(let i=0;i<list\.length;i\+\+\) \{[\s\S]*?parts\.push\(JSON\.stringify\(titleBackupRecord\(list\[i\]\)\)\)/);
  assert.match(importSource, /new Blob\(parts,\{type:'application\/json'\}\)/);
  assert.doesNotMatch(importSource, /JSON\.stringify\(list\.map\(m => \(\{ \.\.\.m,coverData:/);
});


test('JSON backup stores a shared image payload once per title while preserving every reference', () => {
  const start = importSource.indexOf('function titleBackupRecord(m) {');
  const end = importSource.indexOf('/* A backup can repeat', start);
  assert.ok(start >= 0 && end > start, 'title backup record builder is present');
  const helper = importSource.slice(start, end);
  const context = {
    covers: {
      cover: 'data:image/png;base64,COVER',
      gallery: 'data:image/png;base64,GALLERY',
      review: 'data:image/png;base64,REVIEW'
    },
    extra: m => String(m.gallery || '').split(',')
  };
  vm.runInNewContext(helper, context);
  const record = context.titleBackupRecord({
    title: 'Example',
    cover: 'cover',
    gallery: 'cover,gallery,gallery,review',
    reviews: [{ attachments: ['cover', 'review'] }],
    reviewDraft: { attachments: ['gallery', 'review'] }
  });
  assert.equal(record.coverData, 'data:image/png;base64,COVER');
  assert.deepEqual(Array.from(record.galleryData, x => x[0]), ['gallery', 'review']);
  assert.deepEqual(Array.from(record.reviewImageData, x => x[0]), []);
  assert.equal(record.galleryData.length + record.reviewImageData.length + 1, 3);
  assert.equal(record.galleryData[0][1], 'data:image/png;base64,GALLERY');
  assert.equal(record.galleryData[1][1], 'data:image/png;base64,REVIEW');
  assert.equal(record.title, 'Example');
});

test('download adapter reuses Blob payloads and releases object URLs', () => {
  assert.match(htmlSource, /data instanceof Blob\?data:new Blob\(\[data\]\)/);
  assert.match(htmlSource, /URL\.revokeObjectURL\(url\)/);
});

test('backup import persists each unique image key once', () => {
  assert.match(importSource, /const raw=rawj,pics=\[\],restoreItems=\[\],seenPics=new Map\(\)/);
  assert.match(importSource, /addBackupPicture\(pics,seenPics,k,d\)/);
  assert.match(importSource, /addBackupPicture\(titlePics,titleSeen,k,d\)/);
  const helper = importSource.match(/function addBackupPicture\(entries,seen,k,d\) \{[\s\S]*?\n\}/);
  assert.ok(helper);
  const context = {};
  vm.runInNewContext(helper[0] + '\nglobalThis.addBackupPicture=addBackupPicture;', context);
  const entries = [], seen = new Map();
  assert.equal(context.addBackupPicture(entries, seen, 'cover-1', 'data:image/png;base64,AA=='), true);
  assert.equal(context.addBackupPicture(entries, seen, 'cover-1', 'data:image/png;base64,AA=='), false);
  assert.equal(entries.length, 1);
  assert.throws(() => context.addBackupPicture(entries, seen, 'cover-1', 'data:image/png;base64,BB=='), /conflicting image data/);
  assert.equal(context.addBackupPicture(entries, seen, 'bad/key', 'data:image/png;base64,AA=='), false);
  assert.equal(context.addBackupPicture(entries, seen, 'cover-2', 'not-an-image'), false);
});

test('IndexedDB transaction failures preserve the request error for quota diagnostics', () => {
  assert.match(htmlSource, /const fail=\(\) => no\(t\.error\|\|q\?\.error\|\|new DOMException\('IndexedDB transaction failed','UnknownError'\)\)/);
  assert.match(htmlSource, /t\.onerror=t\.onabort=fail/);
  assert.match(htmlSource, /if\(q\) q\.onerror=fail/);
});

test('IndexedDB collection keys and values come from one consistent readonly transaction', () => {
  assert.ok(htmlSource.includes("const db=await idb;"));
  assert.ok(htmlSource.includes("const t=db.transaction('d','readonly'),o=t.objectStore('d'),r=IDBKeyRange.bound(p+'/',p+'/\\uffff');"));
  assert.ok(htmlSource.includes("const keys=o.getAllKeys(r),vals=o.getAll(r);"));
  assert.ok(htmlSource.includes("t.oncomplete=() => ok(keys.result.map((k,n) => ({id:k.slice(p.length+1),data:() => vals.result[n]})));"));
  assert.doesNotMatch(htmlSource, /keys=await run\('readonly',o => o\.getAllKeys\(r\)\),vals=await run\('readonly',o => o\.getAll\(r\)\)/);
});

test('persistent-storage permission denial is handled as a normal browser outcome', () => {
  assert.match(htmlSource, /Promise\.resolve\(navigator\.storage\?\.persist\?\.\(\)\)\.catch\(\(\) => \{\}\)/);
});


test('CSV backup Blob parts preserve the existing BOM, quoting, fields and line endings', () => {
  const match=importSource.match(/function csvBackupParts\(items=list\) \{[\s\S]*?\n\}/);
  assert.ok(match,'CSV backup parts helper exists');
  const fields=['title','status','reviews','reviewDraft'];
  const context={FIELDS:fields};
  vm.runInNewContext(match[0]+';globalThis.parts=csvBackupParts;',context);
  const items=[
    {title:'A, "quoted"',status:'Reading',reviews:[{text:'one'}],reviewDraft:null},
    {title:'Second',status:'Complete',reviews:undefined,reviewDraft:{text:'draft'}}
  ];
  const actual=Array.from(context.parts(items)).join('');
  const cell=v=>'"'+String(v).replace(/"/g,'""')+'"';
  const expected='\ufeff'+fields.map(cell).join(',')+'\r\n'+items.map(m=>fields.map(k=>cell(['reviews','reviewDraft'].includes(k)?JSON.stringify(m[k]??(k==='reviews'? []:null)):m[k])).join(',')+'\r\n').join('');
  assert.equal(actual,expected);
  assert.match(importSource,/new Blob\(csvBackupParts\(\),\{type:'text\/csv;charset=utf-8'\}\)/);
});


test('malformed library JSON is rejected without discarding its original raw text', () => {
  const helper=storageSource.match(/function parseLocalLibrary\(raw\) \{[\s\S]*?\n\}/);
  assert.ok(helper,'strict local library parser exists');
  const context={clean:item=>{if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('invalid title');return item}};
  vm.runInNewContext(helper[0]+';globalThis.parse=parseLocalLibrary;',context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.parse('[{"title":"A"}]'))),[{title:'A'}]);
  for(const raw of ['not-json','{}','null','42','"text"','[null]','[1]'])
    assert.throws(()=>context.parse(raw),undefined,raw);
  const local=storageSource.slice(storageSource.indexOf('function local()'),storageSource.indexOf('/**\n * Loads the saved library'));
  assert.match(local,/corruptLibraryRaw=s/);
  assert.match(local,/const rawCovers=localStorage\.getItem\(KEY\+'\.c'\)/);
  assert.match(local,/covers=loadLocalCovers\(rawCovers\)/);
  assert.match(local,/canSave=false/);
  assert.match(local,/rawButton\.hidden=false/);
  assert.match(local,/['"]xj['"],['"]xc['"]/);
  assert.match(local,/return\s*\}/);
});

test('raw recovery control exports the preserved source string without parsing or rewriting it', () => {
  assert.match(htmlSource,/id="xr" hidden>Export raw recovery/);
  assert.match(importSource,/const library=window\.getCorruptLibraryRaw\?\.\(\),images=window\.getCorruptCoversRaw\?\.\(\)/);
  assert.match(importSource,/manhwa-covers-raw-recovery\.json/);
  assert.match(importSource,/manhwa-library-raw-recovery\.json/);
  assert.match(importSource,/new Blob\(\[library\],\{type:'application\/json'\}\)/);
  assert.match(importSource,/new Blob\(\[images\],\{type:'application\/json'\}\)/);
});


test('unreadable local image-store data is preserved and included in raw recovery export',()=>{
  const local=storageSource.slice(storageSource.indexOf('function local()'),storageSource.indexOf('/**\n * Loads the saved library'));
  assert.match(storageSource,/corruptCoversRaw=null/);
  assert.match(storageSource,/window\.getCorruptCoversRaw=\(\)=>corruptCoversRaw/);
  assert.match(local,/const rawCovers=localStorage\.getItem\(KEY\+'\.c'\)/);
  assert.match(local,/corruptCoversRaw=rawCovers/);
  assert.match(local,/if\(rawButton\) rawButton\.hidden=false/);
  assert.match(importSource,/const library=window\.getCorruptLibraryRaw\?\.\(\),images=window\.getCorruptCoversRaw\?\.\(\)/);
  assert.match(importSource,/manhwa-covers-raw-recovery\.json/);
  assert.match(importSource,/manhwa-library-raw-recovery\.json/);
});
