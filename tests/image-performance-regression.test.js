'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const storageSource = fs.readFileSync(path.join(root, 'js/02-storage-sync.js'), 'utf8');
const renderSource = fs.readFileSync(path.join(root, 'js/03-library-render.js'), 'utf8');

function loadCanvasEncoder() {
  const match = storageSource.match(/async function canvasDataURL\(canvas,quality=\.86\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'asynchronous canvas encoder is present');
  class Reader {
    readAsDataURL(blob) {
      this.result = 'data:image/jpeg;base64,encoded';
      this.blob = blob;
      setImmediate(() => this.onload());
    }
  }
  const context = { FileReader: Reader };
  vm.runInNewContext(match[0] + '\nglobalThis.testCanvasDataURL=canvasDataURL;', context);
  return context.testCanvasDataURL;
}

test('queued thumbnail encoding uses asynchronous toBlob and returns a data URL', async () => {
  const encode = loadCanvasEncoder();
  const blob = { type: 'image/jpeg' };
  let qualitySeen = null;
  const canvas = {
    toBlob(callback, type, quality) {
      qualitySeen = [type, quality];
      callback(blob);
    }
  };
  assert.equal(await encode(canvas, .86), 'data:image/jpeg;base64,encoded');
  assert.deepEqual(qualitySeen, ['image/jpeg', .86]);
});

test('thumbnail encoder falls back when canvas toBlob is unavailable', async () => {
  const encode = loadCanvasEncoder();
  const canvas = { toDataURL(type, quality) { return type + ';q=' + quality } };
  assert.equal(await encode(canvas, .8), 'image/jpeg;q=0.8');
});

test('thumbnail encoder rejects a null blob rather than saving an invalid image', async () => {
  const encode = loadCanvasEncoder();
  const canvas = { toBlob(callback) { callback(null) } };
  await assert.rejects(encode(canvas), /thumbnail encoding failed/);
});


test('replacing a cover invalidates both cached thumbnail sizes', () => {
  assert.match(storageSource, /function invalidateThumbnails\(k\)/);
  assert.match(storageSource, /delete covers\[k\+'_th600'\]/);
  assert.match(storageSource, /delete covers\[k\+'_th900'\]/);
  assert.match(storageSource, /invalidateThumbnails\(k\);\s*queueDraw\(\)/);
});

test('thumbnail generation discards stale work after its source cover changes', () => {
  assert.match(storageSource, /const thVersions=new Map\(\)/);
  assert.match(storageSource, /const version=thVersions\.get\(k\)\|\|0,source=covers\[k\]/);
  assert.match(storageSource, /if\(\(thVersions\.get\(k\)\|\|0\)!==version\|\|covers\[k\]!==source\) return/);
  assert.match(storageSource, /if\(\(thVersions\.get\(k\)\|\|0\)!==version&&covers\[k\]\) thQueue\.add\(k\)/);
});


test('thumbnail invalidation clears both sizes and removes derived cloud records', async () => {
  const match = storageSource.match(/function invalidateThumbnails\(k\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'thumbnail invalidation helper is present');
  const deleted = [];
  const covers = { 'cover-a': 'new-image', 'cover-a_th600': 'old-600', 'cover-a_th900': 'old-900' };
  const context = {
    covers,
    thVersions: new Map(),
    thInvalidations: new Map(),
    covRef: { doc: key => ({ delete: () => { deleted.push(key); return Promise.resolve(); } }) },
    KEY: 'shelf',
    localStorage: { setItem() { throw new Error('cloud cache should not write local storage'); } }
  };
  vm.runInNewContext(match[0] + '\nglobalThis.testInvalidate=invalidateThumbnails;', context);
  context.testInvalidate('cover-a');
  await context.thInvalidations.get('cover-a');
  assert.equal(covers['cover-a_th600'], undefined);
  assert.equal(covers['cover-a_th900'], undefined);
  assert.equal(covers['cover-a'], 'new-image');
  assert.equal(context.thVersions.get('cover-a'), 1);
  assert.deepEqual(deleted.sort(), ['cover-a_th600', 'cover-a_th900']);
});

test('local thumbnail invalidation persists removal of cached variants', () => {
  const match = storageSource.match(/function invalidateThumbnails\(k\)\s*\{[\s\S]*?\n\}/);
  const covers = { 'cover-a': 'new-image', 'cover-a_th600': 'old-600', 'cover-a_th900': 'old-900' };
  let saved = null;
  const context = {
    covers,
    thVersions: new Map(),
    covRef: null,
    KEY: 'shelf',
    localStorage: { setItem(key, value) { saved = [key, value]; } }
  };
  vm.runInNewContext(match[0] + '\nglobalThis.testInvalidate=invalidateThumbnails;', context);
  context.testInvalidate('cover-a');
  assert.equal(saved[0], 'shelf.c');
  assert.equal(JSON.parse(saved[1])['cover-a_th600'], undefined);
  assert.equal(JSON.parse(saved[1])['cover-a_th900'], undefined);
});

test('cloud thumbnail regeneration waits for serialized invalidation before publishing', () => {
  assert.ok(storageSource.includes('const thInvalidations=new Map();'));
  assert.ok(storageSource.includes('const previous=thInvalidations.get(k)||Promise.resolve();'));
  assert.ok(storageSource.includes('previous.then(() => Promise.allSettled'));
  assert.ok(storageSource.includes('if(invalidation) await invalidation;'));
  assert.ok(storageSource.includes('if((thVersions.get(k)||0)!==version||covers[k]!==source) return;'));
});

test('uploaded image compression uses asynchronous canvas encoding', () => {
  const match = renderSource.match(/async function shrink\(file,o=\{\}\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'image compression helper is present');
  assert.ok(match[0].includes('out=await canvasDataURL(c,q);'));
  assert.ok(!match[0].includes('c.toDataURL('));
  assert.ok(match[0].includes('if(im&&typeof im.close===\'function\') im.close();'));
  assert.ok(match[0].includes('if(c) { c.width=0; c.height=0 }'));
});
