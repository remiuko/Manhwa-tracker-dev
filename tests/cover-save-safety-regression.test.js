'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, 'js', name), 'utf8');
const anilist = read('08-anilist-backup-reminder.js');
const reviews = read('05-reviews-insights.js');
const libraryRender = read('03-library-render.js');
const novelCovers = read('15-covers-find-dialog.js');
const showcase = read('06-showcase.js');

test('AniList add flow links a cover only after storage confirms success', () => {
  assert.match(anilist, /if\(await putCover\(k,d\)\) \{ m\.cover=k; cv=true \}/);
});

test('AniList batch update does not attach covers when batch persistence fails', () => {
  const apply = anilist.slice(anilist.indexOf('async function apply()'), anilist.indexOf("body.addEventListener('change'"));
  assert.match(apply, /if\(await putCovers\(coverEntries\)\) \{[\s\S]*?coverTargets\.forEach\(\(\{ m,k \}\) => \{ m\.cover=k/);
});

test('novel search does not attach an unsaved cover', () => {
  assert.match(novelCovers, /if\(await putCover\(k,d\)\) \{ m\.cover=k; cv=true \}/);
});

test('novel cover sync counts a failed save instead of linking it', () => {
  assert.match(novelCovers, /if\(await putCover\(ck,cd\)\) \{ m\.cover=ck; c=true; cv\+\+ \} else miss\+\+/);
});

test('showcase requires all image variants to persist before publishing the item', () => {
  assert.match(showcase, /if\(!await putCovers\(\[\[id\+'t',thumbOf\(im\)\],\[id\+'m',midOf\(im\)\],\[id,full\]\]\)\) throw/);
  assert.match(showcase, /if\(!await scSave\(man\)\) warn/);
});

test('showcase releases decoded image memory after each import attempt', () => {
  assert.match(showcase, /finally \{\s*if\(im&&typeof im\.close==='function'\) im\.close\(\)\s*\}/);
});

const storage = fs.readFileSync(path.join(root, 'js', '02-storage-sync.js'), 'utf8');

test('batch cover writes serialize the local cover store once', () => {
  const match = storage.match(/async function putCovers\(entries\) \{([\s\S]*?)\n\}\nasync function putCover/);
  assert.ok(match, 'putCovers helper exists');
  assert.equal((match[1].match(/JSON\.stringify\(covers\)/g)||[]).length, 1);
  assert.match(match[1], /entries\.forEach\(\(\[k\]\) => \{\s*thVersions\.set\(k,\(thVersions\.get\(k\)\|\|0\)\+1\);\s*delete covers\[k\+'_th600'\];\s*delete covers\[k\+'_th900'\]/);
  assert.match(match[1], /entries\.forEach\(\(\[k\]\) => \{/);
});

test('single local cover replacement persists image and thumbnail invalidation in one write', async () => {
  const match=storage.match(/async function putCover\(k,d\) \{[\s\S]*?\n\}/);
  assert.ok(match,'single-cover persistence helper exists');
  const writes=[];
  const context={
    covers:{cover:'old',cover_th600:'old-600',cover_th900:'old-900'},
    covRef:null,canSave:true,thVersions:new Map(),KEY:'shelf',
    localStorage:{setItem:(key,value)=>writes.push({key,value})},
    storageFailureMessage:()=> 'storage failed',warn:()=>{},
    invalidateThumbnails:()=>{throw new Error('local path must not persist a second time')},
    queueDraw:()=>{}
  };
  vm.runInNewContext(match[0]+'\nglobalThis.saveCover=putCover;',context);
  assert.equal(await context.saveCover('cover','new'),true);
  assert.equal(writes.length,1);
  assert.equal(context.covers.cover,'new');
  assert.equal(context.covers.cover_th600,undefined);
  assert.equal(context.covers.cover_th900,undefined);
});

test('failed single local cover replacement restores original image and thumbnails', async () => {
  const match=storage.match(/async function putCover\(k,d\) \{[\s\S]*?\n\}/);
  const warnings=[];
  const context={
    covers:{cover:'old',cover_th600:'old-600',cover_th900:'old-900'},
    covRef:null,canSave:true,thVersions:new Map(),KEY:'shelf',
    localStorage:{setItem:()=>{const e=new Error('quota');e.name='QuotaExceededError';throw e}},
    storageFailureMessage:()=> 'quota warning',warn:m=>warnings.push(m),
    invalidateThumbnails:()=>{},queueDraw:()=>{}
  };
  vm.runInNewContext(match[0]+'\nglobalThis.saveCover=putCover;',context);
  assert.equal(await context.saveCover('cover','new'),false);
  assert.equal(context.covers.cover,'old');
  assert.equal(context.covers.cover_th600,'old-600');
  assert.equal(context.covers.cover_th900,'old-900');
  assert.deepEqual(warnings,['quota warning']);
});

test('single-cover writes retain the existing public helper', () => {
  assert.match(storage, /async function putCover\(k,d\) \{[\s\S]*?invalidateThumbnails\(k\);\s*queueDraw\(\);\s*return true\s*\}/);
});

test('Showcase saves thumbnail, preview and original in one batch', () => {
  assert.match(showcase, /putCovers\(\[\[id\+'t',thumbOf\(im\)\],\[id\+'m',midOf\(im\)\],\[id,full\]\]\)/);
});

test('batched local cover writes invalidate derived thumbnails before one durable serialization', () => {
  const match = storage.match(/async function putCovers\(entries\) \{([\s\S]*?)\n\}\nasync function putCover/);
  assert.ok(match);
  assert.match(match[1], /delete covers\[k\+'_th600'\]/);
  assert.ok(match[1].indexOf("delete covers[k+'_th600']") < match[1].indexOf("localStorage.setItem(KEY+'.c',JSON.stringify(covers))"));
  assert.equal((match[1].match(/JSON\.stringify\(covers\)/g)||[]).length, 1);
});

test('Showcase deletion keeps image records when the updated manifest cannot be saved', () => {
  const removal = showcase.slice(showcase.indexOf("$('#sc_mt').onclick"), showcase.indexOf("const v=$('#sc_view')"));
  assert.match(removal, /removed\.set\(k,covers\[k\]\); delete covers\[k\]/);
  assert.match(removal, /if\(!await scSave\(man\)\) \{[\s\S]*?removed\.forEach\(\(v,k\) => \{ if\(v!==undefined\) covers\[k\]=v \}\)/);
  assert.ok(removal.indexOf('if(!await scSave(man))') < removal.indexOf('if(covRef) for(const k of gone)'));
});

test('AniList bulk updates persist all downloaded covers as one batch before linking titles', () => {
  const apply = anilist.slice(anilist.indexOf('async function apply()'), anilist.indexOf("body.addEventListener('change'"));
  assert.match(apply, /coverEntries\.push\(\[k,got\.get\(m\)\]\)/);
  assert.match(apply, /if\(await putCovers\(coverEntries\)\) \{[\s\S]*?coverTargets\.forEach\(\(\{ m,k \}\) => \{ m\.cover=k/);
  assert.ok(apply.indexOf('if(await putCovers(coverEntries))') < apply.indexOf('m.cover=k'));
});

test('review attachments are linked only after their image is persisted', () => {
  assert.match(reviews, /if\(!await putCover\(key,data\)\) throw new Error\('attachment save failed'\);\s*draft\.attachments\.push\(key\)/);
});

test('Showcase derivative generation clears pending locks after save attempts', () => {
  assert.match(showcase, /im\.onload=async\(\) => \{\s*try \{ await putCover\(x\.id\+'m',midOf\(im\)\) \}\s*finally \{ scMidPend\.delete\(x\.id\) \}/);
  assert.match(showcase, /im\.onload=async\(\) => \{\s*try \{ await putCover\(x\.id\+'s',softOf\(im\)\) \}\s*finally \{ scPend\.delete\(x\.id\) \}/);
  assert.match(showcase, /im\.onerror=\(\) => scPend\.delete\(x\.id\)/);
});

test('AniList bulk cover sync does not link a cover after a failed save', () => {
  assert.match(libraryRender, /if\(!await putCover\(k,data\)\) throw new Error\('cover save failed'\);\s*if\(!m\.cover\) \{\s*m\.cover=k;/);
});

test('title editor persists newly selected covers through one batch write', () => {
  assert.match(libraryRender, /const entries=pic\.map\(\(data,n\)=>\[/);
  assert.match(libraryRender, /if\(!await putCovers\(entries\)\)\{[\s\S]*?title was not changed/);
  assert.match(libraryRender, /keys\.push\(\.\.\.entries\.map\(\(\[key\]\)=>key\)\)/);
  assert.doesNotMatch(libraryRender, /for\(let n=0;n<pic\.length;n\+\+\)\{[\s\S]{0,300}?await putCover\(k,pic\[n\]\)/);
});


test('library cloud writes retry transient failures with bounded exponential backoff', async () => {
  const match=storage.match(/async function writeLibrarySnapshot\(snapshot,attempts=3\) \{[\s\S]*?\n\}/);
  assert.ok(match,'retry helper exists');
  const delays=[];
  let calls=0;
  const context={
    ref:{set:async payload=>{calls++;assert.deepEqual(JSON.parse(JSON.stringify(payload.items)),[{title:'A'}]);if(calls===1)throw new Error('temporary network failure')}},
    Promise,setTimeout:(fn,ms)=>{delays.push(ms);fn()}
  };
  vm.runInNewContext(match[0]+'\nglobalThis.write=writeLibrarySnapshot;',context);
  assert.equal(await context.write([{title:'A'}]),true);
  assert.equal(calls,2);
  assert.deepEqual(delays,[250]);
});

test('library cloud write retry stops after the configured attempt limit', async () => {
  const match=storage.match(/async function writeLibrarySnapshot\(snapshot,attempts=3\) \{[\s\S]*?\n\}/);
  const delays=[];
  let calls=0;
  const context={
    ref:{set:async()=>{calls++;throw new Error('offline')}},
    Promise,setTimeout:(fn,ms)=>{delays.push(ms);fn()}
  };
  vm.runInNewContext(match[0]+'\nglobalThis.write=writeLibrarySnapshot;',context);
  assert.equal(await context.write([{title:'A'}]),false);
  assert.equal(calls,3);
  assert.deepEqual(delays,[250,500]);
});

test('library write queue snapshots the current list before awaiting remote persistence', () => {
  assert.match(storage, /const snapshot=JSON\.parse\(JSON\.stringify\(list\)\);\s*if\(await writeLibrarySnapshot\(snapshot\)\)/);
  assert.match(storage, /Your latest changes remain in this session; export a backup before reloading/);
});

test('cloud write snapshot protects nested title data from later edits', async () => {
  const match=storage.match(/async function writeLibrarySnapshot\(snapshot,attempts=3\) \{[\s\S]*?\n\}/);
  let release,sent;
  const context={
    ref:{set:payload=>new Promise(resolve=>{sent=payload.items;release=()=>resolve(true)})},
    Promise,setTimeout
  };
  vm.runInNewContext(match[0]+'\nglobalThis.write=writeLibrarySnapshot;',context);
  const source=[{title:'A',details:{status:'reading'}}];
  const snapshot=JSON.parse(JSON.stringify(source));
  const pending=context.write(snapshot);
  source[0].details.status='completed';
  release();
  assert.equal(await pending,true);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)),[{title:'A',details:{status:'reading'}}]);
});


test('local storage failure guidance distinguishes CSV title recovery from image backup', () => {
  assert.match(storage, /Saved images could not be read[\s\S]*?Use Export raw recovery[\s\S]*?CSV contains title details only, not images/);
  assert.match(storage, /Saving is paused because browser storage is unavailable\. Export the CSV backup for title details; it does not include images/);
  assert.match(storage, /export the CSV backup for title details if the image backup cannot be created/);
});


test('unreadable image-store write guards direct users to title-only recovery without clearing site data', () => {
  assert.equal((storage.match(/Image saving is paused because the existing local image data could not be read/g)||[]).length,2);
  assert.match(storage, /Image saving is paused because the existing local image data could not be read\. Use Export raw recovery[\s\S]*?Do not clear site data until the original image data has been recovered\./);
});
