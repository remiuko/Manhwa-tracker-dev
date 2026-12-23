'use strict';

/*
 * Cloud-sync regression harness. Uses only Node's built-in test/assert/vm
 * modules; no browser, npm package, network, or real Supabase account needed.
 * Run from the repository root: node --test tests/cloud-sync-regression.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', 'js', '26-cloud-sync.js'), 'utf8');
const LIB = 'data/users/me/shelf';
const SES = 'shelf.cloud.session';
const META = 'shelf.cloud.meta';
const ADOPT = 'shelf.cloud.adopt.pending';

function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0;
  return h + ':' + s.length;
}

async function runSync({ localItems, baselineItems, remoteItems, tombstonePages = [], titleStatePages = [], initialStateRows = [], syncTombstones = [], syncTombstoneRange, syncTombstoneOnRead, syncTombstoneOnPatch, sharedBackend = null, tombstoneInsertMode = 'insert', existingTombstone = null, failPatch = false, remoteAt = '2026-12-22T12:00:00.000Z', metaAccountId = 'account-a', metaAt = '2026-12-22T11:00:00.000Z', metaRaw, adoptionAccountId, baselineKeys, emptyPatch = false, statePatchConflict = false, syncStateRange = null, syncStateRows = null, metaCoverVersions }) {
  const store = new Map([[LIB, { items: structuredClone(localItems) }]]);
  const local = new Map([
    [SES, JSON.stringify({ access: 'test-access-token', refresh: 'test-refresh-token', exp: Date.now() + 3600000, email: 'test@example.invalid', id: 'account-a' })],
    [META, metaRaw === undefined ? JSON.stringify({ id: metaAccountId, at: metaAt, hash: hash(JSON.stringify(baselineItems)), ...(baselineKeys ? { keys: baselineKeys } : {}), ...(metaCoverVersions !== undefined ? { coverVersions: metaCoverVersions } : {}) }) : metaRaw],
    ...(adoptionAccountId ? [[ADOPT, JSON.stringify(adoptionAccountId)]] : [])
  ]);
  const requests = [];
  const storedTombstones = sharedBackend ? sharedBackend.tombstones : structuredClone(syncTombstones);
  const storedStates = structuredClone(initialStateRows);
  let syncing = true;
  let syncTombstoneReads = 0;
  let localReads = 0;
  let remote = sharedBackend ? sharedBackend.remote : { data: { items: structuredClone(remoteItems) }, updated_at: remoteAt };
  const listeners = {};

  const localStorage = {
    getItem(k) { return local.has(k) ? local.get(k) : null; },
    setItem(k, v) { local.set(k, String(v)); },
    removeItem(k) { local.delete(k); }
  };

  async function run(_mode, operation) {
    const objectStore = {
      get(k) { if (k === LIB) localReads++; return { result: store.get(k) }; },
      put(v, k) { store.set(k, structuredClone(v)); return { result: k }; },
      getAllKeys() { return { result: [] }; }
    };
    return operation(objectStore).result;
  }

  const response = (value, headers = {}) => ({ ok: true, status: 200, headers: { get: name => headers[String(name).toLowerCase()] ?? null }, text: async () => JSON.stringify(value) });
  async function fetch(url, options = {}) {
    requests.push({ url: String(url), method: options.method || 'GET', headers: options.headers || {}, body: options.body ? JSON.parse(options.body) : undefined });
    if (String(url).includes('/storage/v1/object/list/covers')) return response([]);
    if ((options.method || 'GET') === 'POST' && String(url).includes('/rest/v1/shelf_docs?on_conflict=user_id,path')) {
      const candidate = JSON.parse(options.body);
      if (candidate.path.startsWith('state/')) {
        if (tombstoneInsertMode === 'insert' && !storedStates.some(x => x.path === candidate.path)) {
          const saved = { ...candidate, updated_at: '2026-12-22T12:02:00.000Z' };
          storedStates.push(saved);
          return response([saved]);
        }
        return response([]);
      }
      if (tombstoneInsertMode === 'insert' && !storedTombstones.some(x => x.path === candidate.path)) {
        storedTombstones.push(candidate);
        return response([candidate]);
      }
      return response([]);
    }
    if (String(url).includes('/rest/v1/shelf_docs?select=path,data,updated_at&path=eq.state%2F')) {
      const target = decodeURIComponent(String(url).split('path=eq.')[1] || '');
      return response(storedStates.filter(x => x.path === target));
    }
    if (String(url).includes('/rest/v1/shelf_docs?select=path,data&path=eq.deleted%2F')) {
      const target = decodeURIComponent(String(url).split('path=eq.')[1] || '');
      const found = storedTombstones.find(x => x.path === target) || existingTombstone;
      return response(found ? [found] : []);
    }
    if (String(url).includes('/rest/v1/shelf_docs?select=path,data,updated_at&') && String(url).includes('path=like.state')) {
      if (syncing) {
        const rows = (syncStateRows || storedStates).slice().sort((a, b) => String(a.path).localeCompare(String(b.path)));
        const range = syncStateRange || (rows.length ? '0-' + (rows.length - 1) + '/' + rows.length : '*/0');
        return response(rows, { 'content-range': range });
      }
      const page = titleStatePages.shift();
      if (!page) throw new Error('Unexpected title-state page request: ' + url);
      return response(page.rows, { 'content-range': page.contentRange });
    }
    if (String(url).includes('/rest/v1/shelf_docs?select=path,data&')) {
      if (!syncing) {
        const page = tombstonePages.shift();
        if (!page) throw new Error('Unexpected tombstone page request: ' + url);
        return response(page.rows, { 'content-range': page.contentRange });
      }
      syncTombstoneReads++;
      if (syncTombstoneOnRead && syncTombstoneReads === syncTombstoneOnRead.read) storedTombstones.push(syncTombstoneOnRead.row);
      const cursorMatch = /path\\.gt\\.([^,)]+)/.exec(decodeURIComponent(String(url)));
      const cursor = cursorMatch ? decodeURIComponent(cursorMatch[1]) : null;
      const remaining = storedTombstones.filter(x => !cursor || x.path > cursor).sort((a,b) => a.path.localeCompare(b.path));
      const rows = remaining.slice(0, 500);
      const range = syncTombstoneRange || (rows.length ? '0-' + (rows.length - 1) + '/' + remaining.length : '*/0');
      return response(rows, { 'content-range': range });
    }
    if (String(url).includes('/rest/v1/shelf_docs?select=path')) return response([]);
    if (String(url).includes('/rest/v1/shelf_docs?select=data,updated_at&path=eq.library')) return response(remote ? [remote] : []);
    if ((options.method || 'GET') === 'PATCH' && String(url).includes('/rest/v1/shelf_docs?path=eq.state%2F')) {
      const target = decodeURIComponent(String(url).split('path=eq.')[1].split('&')[0]);
      const expected = decodeURIComponent((String(url).match(/updated_at=eq.([^&]+)/)||[])[1]||'');
      const current = storedStates.find(x => x.path === target);
      const versionMatch = /data-%3E%3Eversion=eq\.(\d+)/.exec(String(url));
      if (statePatchConflict || !current || current.updated_at !== expected
        || !versionMatch || Number(versionMatch[1]) !== current.data.version) return response([]);
      current.data = JSON.parse(options.body).data;
      current.updated_at = '2026-12-22T12:03:00.000Z';
      return response([current]);
    }
    if ((options.method || 'GET') === 'PATCH' && String(url).includes('/rest/v1/shelf_docs?path=eq.library')) {
      if (syncTombstoneOnPatch && !storedTombstones.some(x => x.path === syncTombstoneOnPatch.path)) storedTombstones.push(syncTombstoneOnPatch);
      if (failPatch) throw new Error('simulated connection reset');
      if (emptyPatch) return response([]);
      if (sharedBackend?.patchBarrier) await sharedBackend.patchBarrier();
      const expectedMatch = /updated_at=eq.([^&]+)/.exec(String(url));
      const expected = expectedMatch ? decodeURIComponent(expectedMatch[1]) : null;
      const current = sharedBackend ? sharedBackend.remote : remote;
      if (sharedBackend && expected !== current.updated_at) return response([]);
      remote = { data: options.body ? JSON.parse(options.body).data : remote.data, updated_at: '2026-12-22T12:01:00.000Z' };
      if (sharedBackend) {
        sharedBackend.remote = remote;
        sharedBackend.successfulPatches = (sharedBackend.successfulPatches || 0) + 1;
      }
      return response([remote]);
    }
    throw new Error('Unexpected mocked request: ' + url);
  }

  const document = {
    hidden: false,
    addEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; }
  };
  const testApi = {};
  const window = { __SHELF_TEST__: testApi };
  const sandbox = {
    window, document, localStorage, run, fetch,
    navigator: { onLine: true },
    IDBKeyRange: { bound: () => ({}) },
    addEventListener(name, fn) { listeners[name] = fn; },
    setInterval() {},
    location: { reload() {} },
    TextEncoder, TextDecoder, Uint8Array, Blob, FileReader: class {},
    Date, Math, Map, Set, Promise, JSON, String, Number, Object, Array,
    Error, console
  };
  vm.runInNewContext(SOURCE, sandbox, { filename: 'js/26-cloud-sync.js' });
  assert.equal(typeof listeners.load, 'function', 'cloud sync registers its load handler');
  await listeners.load();
  syncing = false;
  return { store, local, requests, remote, localReads, testApi, status: testApi.status(), storedTombstones, storedStates, sharedBackend };
}

test('cloud sync initialises when optional test hooks are absent', () => {
  const listeners = {};
  const window = {};
  const document = { addEventListener() {} };
  const sandbox = {
    window, document,
    navigator: { onLine: true },
    addEventListener(name, fn) { listeners[name] = fn; },
    setInterval() {}
  };
  assert.doesNotThrow(() => vm.runInNewContext(SOURCE, sandbox, { filename: 'js/26-cloud-sync.js' }));
  assert.equal(typeof window.cloudPanel, 'function');
  assert.equal(typeof window.restoreCloudTitle, 'function');
  assert.equal(typeof listeners.load, 'function');
});

test('single-title restore requires a previously observed state version', async () => {
  const plan = runSync;
  const result = await plan({ localItems: [], baselineItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const item = { kind: 'Manga', title: 'Return of the Hero' };
  const row = { path: 'state/' + Buffer.from('Manga|return of the hero').toString('hex'),
    data: { key: 'Manga|return of the hero', version: 4, state: 'deleted' } };
  assert.deepEqual(JSON.parse(JSON.stringify(api.planTitleRestore(item, [row]))), {
    key: 'Manga|return of the hero', expectedVersion: 4, item
  });
  assert.equal(api.planTitleRestore(item, []).expectedVersion, 0,
    'a complete read with no versioned row can safely start from version zero');
  assert.throws(() => api.planTitleRestore(item, null), /complete server-state read/);
  assert.throws(() => api.planTitleRestore({ kind: 'Manga', title: ' ' }, []), /valid title payload/);
  assert.throws(() => api.planTitleRestore(item, [row, row]), /duplicate server states/);
});

test('a locally deleted baseline title is tombstoned before the cloud library is patched', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Removed title', updated: 90 };
  const result = await runSync({
    baselineItems: [kept, removed],
    baselineKeys: ['Manga|kept title', 'Manga|removed title'],
    localItems: [kept],
    remoteItems: [kept, removed]
  });
  const saved = result.store.get(LIB).items;
  assert.deepEqual(JSON.parse(JSON.stringify(saved.map(x => x.title))), ['Kept title']);
  assert.ok(result.storedTombstones.some(x => x.data.key === 'Manga|removed title'));
  const markerWrite = result.requests.findIndex(x => x.method === 'POST' && x.url.includes('on_conflict=user_id,path'));
  const libraryPatch = result.requests.findIndex(x => x.method === 'PATCH' && x.url.includes('path=eq.library'));
  assert.ok(markerWrite >= 0 && libraryPatch > markerWrite, 'deletion marker must be confirmed before library write; sync status: ' + result.status);
  assert.deepEqual(JSON.parse(JSON.stringify(result.remote.data.items.map(x => x.title))), ['Kept title']);
});



test('two distinct local deletions both receive durable tombstones before the shared library update', async () => {
  const first = { kind: 'Manga', title: 'First removed title', updated: 100 };
  const second = { kind: 'Novel', title: 'Second removed title', updated: 90 };
  const result = await runSync({
    baselineItems: [first, second],
    baselineKeys: ['Manga|first removed title', 'Novel|second removed title'],
    localItems: [],
    remoteItems: [first, second]
  });
  const keys = result.storedTombstones.map(x => x.data.key).sort();
  assert.deepEqual(keys, ['Manga|first removed title', 'Novel|second removed title']);
  const markerWrites = result.requests
    .map((x, i) => ({ x, i }))
    .filter(({ x }) => x.method === 'POST' && x.url.includes('on_conflict=user_id,path'));
  const libraryPatch = result.requests.findIndex(x => x.method === 'PATCH' && x.url.includes('path=eq.library'));
  assert.equal(markerWrites.length, 2, 'each missing baseline identity is recorded separately');
  assert.ok(markerWrites.every(({ i }) => i >= 0 && i < libraryPatch),
    'both markers must be persisted before the shared library row is updated');
  assert.deepEqual(JSON.parse(JSON.stringify(result.remote.data.items)), []);
});

test('account mismatch pauses before reading the local library or cloud library row', async () => {
  const result = await runSync({
    baselineItems: [], localItems: [{ kind: 'Manga', title: 'Private title' }],
    remoteItems: [], metaAccountId: 'account-b'
  });
  assert.equal(result.localReads, 0, 'local library is not opened for the wrong account');
  assert.equal(result.requests.some(x => x.url.includes('path=eq.library')), false,
    'cloud library is not read for the wrong account');
  assert.equal(result.local.get(META) && JSON.parse(result.local.get(META)).id, 'account-b',
    'the prior account marker is preserved');
});


test('missing account marker pauses before reading or merging remote data when local titles exist', async () => {
  const localTitle = { kind: 'Manga', title: 'Unbound local title', updated: 100 };
  const result = await runSync({
    baselineItems: [], localItems: [localTitle], remoteItems: [], metaAccountId: null
  });
  assert.ok(result.localReads > 0, 'the local library must be inspected to determine whether adoption is needed');
  assert.equal(result.requests.some(x => x.url.includes('path=eq.library')), false,
    'remote library is not read until the user explicitly adopts this account');
});

test('a dirty local library uses a conditional PATCH with representation requested', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const changed = { kind: 'Manga', title: 'Locally edited', updated: 200 };
  const result = await runSync({
    baselineItems: [kept], localItems: [changed], remoteItems: [kept],
    remoteAt: '2026-12-22T11:00:00.000Z'
  });
  const patch = result.requests.find(x => x.method === 'PATCH');
  assert.ok(patch, 'dirty local data is written');
  assert.match(patch.url, /updated_at=eq\./, 'PATCH is guarded by the version read earlier');
  assert.equal(result.local.get(META) && JSON.parse(result.local.get(META)).at,
    '2026-12-22T12:01:00.000Z', 'metadata advances to the confirmed returned row version');
});

test('an empty conditional PATCH response does not advance sync metadata', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const changed = { kind: 'Manga', title: 'Locally edited', updated: 200 };
  const result = await runSync({
    baselineItems: [kept], localItems: [changed], remoteItems: [kept],
    remoteAt: '2026-12-22T11:00:00.000Z', emptyPatch: true
  });
  const meta = JSON.parse(result.local.get(META));
  assert.equal(meta.at, '2026-12-22T11:00:00.000Z',
    'a lost conditional-write race remains retryable');
  assert.equal(meta.hash, hash(JSON.stringify([kept])),
    'the previous successful baseline is retained');
});

test('a present but non-array deletion baseline pauses before cloud access', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Missing local title', updated: 90 };
  const prior = { id: 'account-a', at: '2026-12-22T11:00:00.000Z',
    hash: hash(JSON.stringify([kept, removed])), keys: 'corrupted' };
  const result = await runSync({
    baselineItems: [kept, removed], localItems: [kept], remoteItems: [kept, removed],
    remoteAt: prior.at, metaRaw: JSON.stringify(prior)
  });
  assert.equal(result.requests.some(x => x.url.includes('/rest/v1/shelf_docs')),
    false, 'damaged baseline must stop before tombstone or library access');
  assert.deepEqual(JSON.parse(JSON.stringify(result.store.get(LIB).items)), [kept],
    'local data is left untouched');
  assert.equal(result.local.get(META), JSON.stringify(prior),
    'the damaged baseline is not silently overwritten');
});

test('a present but unsorted deletion baseline pauses before cloud access', async () => {
  const title = { kind: 'Manga', title: 'One title', updated: 100 };
  const prior = { id: 'account-a', at: '2026-12-22T11:00:00.000Z',
    hash: hash(JSON.stringify([title])), keys: ['Novel|zeta', 'Manga|alpha'] };
  const result = await runSync({
    baselineItems: [title], localItems: [title], remoteItems: [title],
    remoteAt: prior.at, metaRaw: JSON.stringify(prior)
  });
  assert.equal(result.requests.some(x => x.url.includes('/rest/v1/shelf_docs')),
    false, 'non-canonical baseline ordering is treated as corruption');
  assert.equal(result.local.get(META), JSON.stringify(prior));
});

test('malformed account metadata pauses before remote access when local titles exist', async () => {
  const localTitle = { kind: 'Manga', title: 'Unbound after metadata corruption', updated: 100 };
  const result = await runSync({
    baselineItems: [], localItems: [localTitle], remoteItems: [], metaRaw: '{broken-json'
  });
  assert.ok(result.localReads > 0, 'the local library is inspected without modifying it');
  assert.equal(result.requests.some(x => x.url.includes('path=eq.library')), false,
    'corrupted metadata cannot silently authorise a merge into the signed-in account');
});

test('explicit account adoption allows an unbound local library to proceed', async () => {
  const localTitle = { kind: 'Manga', title: 'User-approved local title', updated: 100 };
  const result = await runSync({
    baselineItems: [], localItems: [localTitle], remoteItems: [],
    metaAccountId: null, adoptionAccountId: 'account-a'
  });
  assert.ok(result.requests.some(x => x.url.includes('path=eq.library')),
    'the explicit adoption decision permits the first cloud read');
  assert.equal(result.local.get(ADOPT), undefined,
    'the pending adoption marker is cleared only after successful sync metadata is saved');
  assert.equal(JSON.parse(result.local.get(META)).id, 'account-a');
});

test('legacy metadata bootstraps an identity baseline from the merged copies without inferring old deletions', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removedBeforeUpgrade = { kind: 'Manga', title: 'Removed before upgrade', updated: 90 };
  const result = await runSync({
    baselineItems: [kept, removedBeforeUpgrade],
    localItems: [kept],
    remoteItems: [kept, removedBeforeUpgrade]
  });
  const meta = JSON.parse(result.local.get(META));
  assert.deepEqual(meta.keys, ['Manga|kept title', 'Manga|removed before upgrade']);
  assert.ok(result.store.get(LIB).items.some(x => x.title === 'Removed before upgrade'),
    'pre-upgrade differences are merged during bootstrap, not misclassified as new deletions');
});

test('identity baseline is unique, sorted, and uses the existing kind/title identity rule', async () => {
  const a = { kind: 'Manga', title: '  Alpha  ', updated: 100 };
  const duplicate = { kind: 'Manga', title: 'alpha', updated: 90 };
  const b = { kind: 'Novel', title: 'Beta', updated: 100 };
  const result = await runSync({
    baselineItems: [a, duplicate, b],
    localItems: [a, duplicate, b],
    remoteItems: [a, duplicate, b],
    remoteAt: '2026-12-22T11:00:00.000Z'
  });
  const meta = JSON.parse(result.local.get(META));
  assert.deepEqual(meta.keys, ['Manga|alpha', 'Novel|beta']);
});

test('versioned restore state overrides its legacy tombstone while deletion state removes stale copies', async () => {
  const result = await runSync({ localItems: [], baselineItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const item = { kind: 'Manga', title: 'Restored title', updated: 200 };
  const key = 'Manga|restored title';
  const marker = tombstone(key);
  const restored = { path: 'state/' + Buffer.from(key).toString('hex'), data: { key, version: 2, state: 'restored', item } };
  const deleted = { path: 'state/' + Buffer.from(key).toString('hex'), data: { key, version: 3, state: 'deleted' } };
  assert.deepEqual(JSON.parse(JSON.stringify(api.resolveTitleStates([], [restored], [marker]))), [item]);
  assert.deepEqual(JSON.parse(JSON.stringify(api.resolveTitleStates([item], [deleted], []))), []);
  assert.throws(() => api.resolveTitleStates([], null, [marker]), /complete server-state read/);
  assert.throws(() => api.resolveTitleStates([], [restored], null), /complete legacy deletion read/);
});

test('an older library-row-only update cannot erase separate deletion records', async () => {
  const removed = { kind: 'Manga', title: 'Legacy deleted title', updated: 90 };
  const marker = tombstone('Manga|legacy deleted title');
  const result = await runSync({
    baselineItems: [removed],
    baselineKeys: ['Manga|legacy deleted title'],
    localItems: [],
    remoteItems: [removed],
    syncTombstones: [marker]
  });
  assert.ok(result.requests.some(x => x.method === 'PATCH' && x.url.includes('path=eq.library')),
    'legacy-style update is confined to the library row');
  assert.ok(result.storedTombstones.some(x => x.path === marker.path),
    'separate deletion record remains after the library-row update');
  assert.ok(result.requests.every(x => !['PATCH', 'DELETE'].includes(x.method) || !x.url.includes('path=eq.deleted%2F')),
    'no update or deletion request targets the separate deletion record');
});


function tombstone(key, deletedAt = 1766400000000) {
  const hex = Buffer.from(key, 'utf8').toString('hex');
  return { path: 'deleted/' + hex, data: { key, deletedAt, version: 1 } };
}

test('Content-Range parser accepts exact pages and the exact empty-set form', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const parse = result.testApi.api.parseContentRange;
  assert.deepEqual(JSON.parse(JSON.stringify(parse('0-499/1234'))), { start: 0, end: 499, total: 1234 });
  assert.deepEqual(JSON.parse(JSON.stringify(parse('*/0'))), { start: 0, end: -1, total: 0, empty: true });
  for (const bad of [null, '', '0-499/*', '0-500/500', '1-10/20', '*/12', 'bad']) {
    assert.throws(() => parse(bad), /Content-Range/);
  }
});

test('tombstone keyset pagination reads multiple pages in strict path order', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const rows = ['Manga|alpha', 'Manga|beta', 'Manga|gamma'].map(k => tombstone(k));
  const cursors = [];
  const got = await api.paginateTombstones(async (cursor, limit) => {
    cursors.push(cursor);
    assert.equal(limit, 2);
    if (cursor === null) return { rows: rows.slice(0, 2), contentRange: '0-1/3' };
    return { rows: rows.slice(2), contentRange: '0-0/1' };
  }, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(got.map(x => x.key))), ['Manga|alpha', 'Manga|beta', 'Manga|gamma']);
  assert.deepEqual(cursors, [null, rows[1].path]);
});

test('keyset pagination continues when the server caps pages below the requested size', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const rows = ['a', 'b', 'c', 'd', 'e'].map(k => tombstone('Manga|' + k));
  let index = 0;
  const got = await api.paginateTombstones(async cursor => {
    const start = index;
    const page = rows.slice(index, index + 2);
    index += page.length;
    if (cursor !== null) assert.ok(rows.findIndex(x => x.path === cursor) < start);
    return { rows: page, contentRange: '0-' + (page.length - 1) + '/' + (rows.length - start) };
  }, 5);
  assert.equal(got.length, 5);
  assert.equal(index, 5);
});

test('an exact empty tombstone result is accepted', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  assert.equal((await result.testApi.api.paginateTombstones(async () => ({ rows: [], contentRange: '*/0' }))).length, 0);
});

test('a tombstone inserted after the cursor is found; a later full scan finds one inserted before it', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const a = tombstone('Manga|a'), b = tombstone('Manga|b'), c = tombstone('Manga|c');
  const before = tombstone('Manga|aa');
  let inserted = false;
  const first = await api.paginateTombstones(async cursor => {
    if (cursor === null) return { rows: [a, b], contentRange: '0-1/3' };
    if (!inserted) inserted = true;
    return { rows: [c], contentRange: '0-0/1' };
  }, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(first.map(x => x.key))), ['Manga|a', 'Manga|b', 'Manga|c']);
  const all = [a, before, b, c].sort((x, y) => x.path.localeCompare(y.path));
  const second = await api.paginateTombstones(async (cursor) => {
    const page = all.filter(x => cursor === null || x.path > cursor).slice(0, 2);
    return { rows: page, contentRange: '0-' + (page.length - 1) + '/' + all.filter(x => cursor === null || x.path > cursor).length };
  }, 2);
  assert.ok(second.some(x => x.path === before.path), 'a new full scan observes the marker inserted behind the prior cursor');
});

test('missing, wildcard, inconsistent and incomplete pagination headers fail closed', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const row = tombstone('Manga|alpha');
  for (const header of [null, '0-0/*', '0-1/1', '1-1/2']) {
    await assert.rejects(api.paginateTombstones(async () => ({ rows: [row], contentRange: header })), /Content-Range/);
  }
  await assert.rejects(api.paginateTombstones(async () => ({ rows: [row], contentRange: '0-1/2' })), /page length/);
});

test('duplicate, non-advancing and malformed tombstone records fail closed', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const a = tombstone('Manga|alpha'), b = tombstone('Manga|beta');
  await assert.rejects(api.paginateTombstones(async () => ({ rows: [a, a], contentRange: '0-1/2' })), /cursor did not advance|duplicate/);
  await assert.rejects(api.paginateTombstones(async () => ({ rows: [{ path: a.path, data: { ...a.data, key: 'wrong' } }], contentRange: '0-0/1' })), /failed validation/);
  await assert.rejects(api.paginateTombstones(async () => ({ rows: [b, a], contentRange: '0-1/2' })), /cursor did not advance/);
});

test('REST tombstone reader requests exact counts, ordered keyset pages, and reads Content-Range headers', async () => {
  const a = tombstone('Manga|alpha'), b = tombstone('Manga|beta'), c = tombstone('Manga|gamma');
  const result = await runSync({
    baselineItems: [], localItems: [], remoteItems: [],
    tombstonePages: [
      { rows: [a, b], contentRange: '0-1/3' },
      { rows: [c], contentRange: '0-0/1' }
    ]
  });
  const requestStart = result.requests.length;
  const got = await result.testApi.api.readTombstones('test-access-token');
  assert.deepEqual(JSON.parse(JSON.stringify(got.map(x => x.key))), ['Manga|alpha', 'Manga|beta', 'Manga|gamma']);
  const pages = result.requests.slice(requestStart).filter(x => x.url.includes('select=path,data&'));
  assert.equal(pages.length, 2);
  assert.equal(pages[0].headers.Prefer, 'count=exact');
  assert.match(pages[0].url, /path=like\.deleted/);
  assert.match(pages[0].url, /order=path\.asc/);
  assert.match(pages[0].url, /limit=500/);
  assert.match(pages[1].url, /path\.gt/);
});

test('tombstone creation uses conflict-safe insert and validates the returned row', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const key = 'Manga|new title';
  const saved = await result.testApi.api.writeTombstone(key, 'test-access-token');
  assert.equal(saved.key, key);
  assert.equal(saved.path, 'deleted/' + Buffer.from(key, 'utf8').toString('hex'));
  const request = result.requests.find(x => x.method === 'POST' && x.url.includes('on_conflict=user_id,path'));
  assert.ok(request);
  assert.equal(request.headers.Prefer, 'resolution=ignore-duplicates,return=representation');
  assert.equal(request.body.data.key, key);
  assert.equal(request.body.data.version, 1);
});

test('a concurrent duplicate tombstone preserves the first deletion timestamp', async () => {
  const key = 'Manga|same title';
  const existing = tombstone(key, 1766300000000);
  const result = await runSync({
    baselineItems: [], localItems: [], remoteItems: [],
    tombstoneInsertMode: 'duplicate', existingTombstone: existing
  });
  const saved = await result.testApi.api.writeTombstone(key, 'test-access-token');
  assert.equal(saved.deletedAt, 1766300000000);
  assert.equal(result.requests.filter(x => x.method === 'POST' && x.url.includes('on_conflict=user_id,path')).length, 1);
  assert.ok(result.requests.some(x => x.url.includes('path=eq.deleted%2F')));
});

test('an unconfirmed tombstone insert fails closed', async () => {
  const result = await runSync({
    baselineItems: [], localItems: [], remoteItems: [],
    tombstoneInsertMode: 'duplicate', existingTombstone: null
  });
  await assert.rejects(result.testApi.api.writeTombstone('Manga|missing', 'test-access-token'), /could not be confirmed/);
});

test('tombstone filtering removes only matching kind-and-title identities without mutating the input', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const removed = { kind: 'Manga', title: 'Removed', updated: 100 };
  const retained = { kind: 'Manga', title: 'Retained', updated: 90 };
  const sameTitleOtherKind = { kind: 'Novel', title: 'Removed', updated: 80 };
  const source = [removed, retained, sameTitleOtherKind];
  const filtered = api.filterTombstones(source, [{ key: 'Manga|removed' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(filtered.map(x => x.title))), ['Retained', 'Removed']);
  assert.equal(source.length, 3);
  assert.equal(source[0], removed);
});

test('tombstone filtering safely handles missing lists and ignores malformed marker keys', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const filter = result.testApi.api.filterTombstones;
  assert.deepEqual(JSON.parse(JSON.stringify(filter(null, []))), []);
  const item = { kind: 'Manga', title: 'Keep me' };
  assert.equal(filter([item], [{ key: null }, {}, { key: 42 }])[0].title, 'Keep me');
});


test('an existing tombstone filters a stale remote title and repairs both copies', async () => {
  const removed = { kind: 'Manga', title: 'Previously deleted', updated: 10 };
  const kept = { kind: 'Manga', title: 'Still wanted', updated: 20 };
  const marker = { path: 'deleted/' + Buffer.from('Manga|previously deleted').toString('hex'), data: { key: 'Manga|previously deleted', deletedAt: 1766300000000, version: 1 } };
  const result = await runSync({
    baselineItems: [removed, kept],
    baselineKeys: ['Manga|previously deleted', 'Manga|still wanted'],
    localItems: [removed, kept],
    remoteItems: [removed, kept],
    syncTombstones: [marker],
    remoteAt: '2026-12-22T11:00:00.000Z'
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result.store.get(LIB).items.map(x => x.title))), ['Still wanted']);
  assert.deepEqual(JSON.parse(JSON.stringify(result.remote.data.items.map(x => x.title))), ['Still wanted']);
  assert.ok(result.requests.some(x => x.method === 'PATCH' && x.url.includes('path=eq.library')));
});

test('invalid tombstone pagination fails closed before reading or writing the cloud library', async () => {
  const kept = { kind: 'Manga', title: 'Keep me', updated: 10 };
  const result = await runSync({
    baselineItems: [kept], baselineKeys: ['Manga|keep me'],
    localItems: [kept], remoteItems: [kept],
    syncTombstoneRange: '0-0/*'
  });
  assert.equal(result.requests.some(x => x.url.includes('path=eq.library')), false);
  assert.equal(result.requests.some(x => x.method === 'PATCH'), false);
  assert.equal(JSON.parse(result.local.get(META)).at, '2026-12-22T11:00:00.000Z');
});

test('an unavailable local library does not turn the entire prior baseline into deletions', async () => {
  const result = await runSync({
    baselineItems: [{ kind: 'Manga', title: 'Existing title' }],
    baselineKeys: ['Manga|existing title'],
    localItems: null,
    remoteItems: [{ kind: 'Manga', title: 'Existing title' }],
    remoteAt: '2026-12-22T11:00:00.000Z'
  });
  assert.equal(result.requests.some(x => x.method === 'POST' && x.url.includes('on_conflict=user_id,path')), false);
  assert.equal(result.requests.some(x => x.method === 'PATCH' && x.url.includes('path=eq.library')), false,
    'a missing local library must never be interpreted as an empty replacement');
  assert.equal(result.remote.data.items[0].title, 'Existing title');
});


test('an unconfirmed deletion marker prevents any cloud-library access or baseline advance', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Removed title', updated: 90 };
  const result = await runSync({
    baselineItems: [kept, removed],
    baselineKeys: ['Manga|kept title', 'Manga|removed title'],
    localItems: [kept], remoteItems: [kept, removed],
    tombstoneInsertMode: 'duplicate', existingTombstone: null
  });
  assert.equal(result.requests.some(x => x.url.includes('path=eq.library')), false);
  assert.equal(result.requests.some(x => x.method === 'PATCH'), false);
  assert.equal(JSON.parse(result.local.get(META)).hash, hash(JSON.stringify([kept, removed])));
});

test('a conditional library-write conflict leaves the deletion marker and prior baseline retryable', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Removed title', updated: 90 };
  const result = await runSync({
    baselineItems: [kept, removed],
    baselineKeys: ['Manga|kept title', 'Manga|removed title'],
    localItems: [kept], remoteItems: [kept, removed], emptyPatch: true
  });
  assert.ok(result.storedTombstones.some(x => x.data.key === 'Manga|removed title'));
  assert.equal(JSON.parse(result.local.get(META)).hash, hash(JSON.stringify([kept, removed])));
  assert.deepEqual(JSON.parse(JSON.stringify(result.remote.data.items.map(x => x.title))), ['Kept title', 'Removed title']);
});


test('a deletion committed by another device between scans is applied before this device writes the library', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Deleted on device B', updated: 90 };
  const localEdit = { kind: 'Manga', title: 'Kept title', updated: 120 };
  const remoteAddition = { kind: 'Manga', title: 'Remote addition', updated: 110 };
  const marker = {
    path: 'deleted/' + Buffer.from('Manga|deleted on device b').toString('hex'),
    data: { key: 'Manga|deleted on device b', deletedAt: 1766300000000, version: 1 }
  };
  const result = await runSync({
    baselineItems: [kept, removed],
    baselineKeys: ['Manga|deleted on device b', 'Manga|kept title'],
    localItems: [localEdit, removed],
    remoteItems: [kept, removed, remoteAddition],
    syncTombstoneOnRead: { read: 2, row: marker }
  });
  assert.ok(result.requests.filter(x => x.url.includes('select=path,data&')).length >= 2,
    'sync must perform the initial and pre-write tombstone scans');
  assert.deepEqual(JSON.parse(JSON.stringify(result.remote.data.items.map(x => x.title))), ['Kept title', 'Remote addition']);
  assert.deepEqual(JSON.parse(JSON.stringify(result.store.get(LIB).items.map(x => x.title))), ['Kept title', 'Remote addition']);
});


test('a retry after a network failure reuses the durable tombstone and completes deletion', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Removed title', updated: 90 };
  const first = await runSync({
    baselineItems: [kept, removed],
    baselineKeys: ['Manga|kept title', 'Manga|removed title'],
    localItems: [kept], remoteItems: [kept, removed], failPatch: true
  });
  assert.ok(first.storedTombstones.some(x => x.data.key === 'Manga|removed title'));
  assert.deepEqual(JSON.parse(first.local.get(META)).keys, ['Manga|kept title', 'Manga|removed title']);
  assert.deepEqual(JSON.parse(JSON.stringify(first.remote.data.items.map(x => x.title))), ['Kept title', 'Removed title']);

  const retry = await runSync({
    baselineItems: [kept, removed],
    baselineKeys: ['Manga|kept title', 'Manga|removed title'],
    localItems: [kept], remoteItems: first.remote.data.items,
    syncTombstones: first.storedTombstones
  });
  assert.deepEqual(JSON.parse(JSON.stringify(retry.remote.data.items.map(x => x.title))), ['Kept title']);
  assert.deepEqual(JSON.parse(JSON.stringify(retry.store.get(LIB).items.map(x => x.title))), ['Kept title']);
  assert.deepEqual(JSON.parse(retry.local.get(META)).keys, ['Manga|kept title']);
});


test('a marker arriving after the final scan is enforced on the next full sync', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Deleted on device B', updated: 90 };
  const localEdit = { kind: 'Manga', title: 'Kept title', updated: 120 };
  const remoteAddition = { kind: 'Manga', title: 'Remote addition', updated: 110 };
  const marker = {
    path: 'deleted/' + Buffer.from('Manga|deleted on device b').toString('hex'),
    data: { key: 'Manga|deleted on device b', deletedAt: 1766300000000, version: 1 }
  };
  const first = await runSync({
    baselineItems: [kept, removed],
    baselineKeys: ['Manga|deleted on device b', 'Manga|kept title'],
    localItems: [localEdit, removed],
    remoteItems: [kept, removed, remoteAddition],
    syncTombstoneOnPatch: marker
  });
  assert.ok(first.storedTombstones.some(x => x.path === marker.path));
  assert.ok(first.remote.data.items.some(x => x.title === 'Deleted on device B'),
    'the marker arrived after the final scan, so this pass cannot yet filter it');

  const firstMeta = JSON.parse(first.local.get(META));
  const second = await runSync({
    baselineItems: first.store.get(LIB).items,
    baselineKeys: firstMeta.keys,
    localItems: first.store.get(LIB).items,
    remoteItems: first.remote.data.items,
    syncTombstones: first.storedTombstones,
    metaAt: firstMeta.at,
    remoteAt: firstMeta.at
  });
  assert.ok(!second.remote.data.items.some(x => x.title === 'Deleted on device B'));
  assert.ok(!second.store.get(LIB).items.some(x => x.title === 'Deleted on device B'));
});


test('two simultaneous devices share one tombstone and only one conditional library write wins', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Deleted on both devices', updated: 90 };
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const backend = {
    remote: { data: { items: [kept, removed] }, updated_at: '2026-12-22T12:00:00.000Z' },
    tombstones: [], patchArrivals: 0, successfulPatches: 0,
    async patchBarrier() {
      this.patchArrivals++;
      if (this.patchArrivals === 2) release();
      await gate;
    }
  };
  const options = {
    baselineItems: [kept, removed],
    baselineKeys: ['Manga|deleted on both devices', 'Manga|kept title'],
    localItems: [kept],
    remoteItems: [kept, removed],
    remoteAt: '2026-12-22T12:00:00.000Z',
    metaAt: '2026-12-22T11:00:00.000Z',
    sharedBackend: backend
  };
  const [deviceA, deviceB] = await Promise.all([runSync({ ...options }), runSync({ ...options })]);
  assert.equal(backend.tombstones.length, 1, 'the unique account/path key stores one shared marker');
  assert.equal(backend.patchArrivals, 2, 'both devices attempted a write based on the same library version');
  assert.equal(backend.successfulPatches, 1, 'only one conditional write can win');
  assert.deepEqual(JSON.parse(JSON.stringify(backend.remote.data.items.map(x => x.title))), ['Kept title']);

  const results = [deviceA, deviceB];
  const losingIndex = results.findIndex(x => JSON.parse(x.local.get(META)).at === '2026-12-22T11:00:00.000Z');
  assert.notEqual(losingIndex, -1, 'the losing device must retain its old baseline for retry');
  const loser = results[losingIndex];
  const oldMeta = JSON.parse(loser.local.get(META));
  const retry = await runSync({
    baselineItems: [kept, removed],
    localItems: loser.store.get(LIB).items,
    remoteItems: backend.remote.data.items,
    remoteAt: backend.remote.updated_at,
    metaAt: oldMeta.at,
    metaRaw: loser.local.get(META),
    sharedBackend: backend
  });
  assert.equal(JSON.parse(retry.local.get(META)).at, backend.remote.updated_at);
  assert.deepEqual(JSON.parse(retry.local.get(META)).keys, ['Manga|kept title']);
});


test('two devices deleting different titles concurrently retain both deletion markers', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const first = { kind: 'Manga', title: 'First concurrent deletion', updated: 90 };
  const second = { kind: 'Novel', title: 'Second concurrent deletion', updated: 80 };
  const backend = {
    remote: { data: { items: [kept, first, second] }, updated_at: '2026-12-22T12:00:00.000Z' },
    tombstones: [], successfulPatches: 0
  };
  const common = {
    baselineItems: [kept, first, second],
    baselineKeys: ['Manga|first concurrent deletion', 'Manga|kept title', 'Novel|second concurrent deletion'],
    remoteItems: [kept, first, second],
    remoteAt: '2026-12-22T12:00:00.000Z',
    metaAt: '2026-12-22T11:00:00.000Z',
    sharedBackend: backend
  };
  const [deviceA, deviceB] = await Promise.all([
    runSync({ ...common, localItems: [kept, second] }),
    runSync({ ...common, localItems: [kept, first] })
  ]);
  const keys = backend.tombstones.map(row => row.data.key).sort();
  assert.deepEqual(keys, ['Manga|first concurrent deletion', 'Novel|second concurrent deletion']);
  assert.deepEqual(JSON.parse(JSON.stringify(backend.remote.data.items.map(item => item.title))), ['Kept title']);
  assert.ok([deviceA, deviceB].some(device => JSON.parse(device.local.get(META)).at === '2026-12-22T11:00:00.000Z'),
    'a device that loses the shared library compare-and-swap retains its prior baseline for retry');
});

test('sync stops before library access when the complete title-state read is unavailable', async () => {
  const item = { kind: 'Manga', title: 'Keep title', updated: 100 };
  const prior = { id: 'account-a', at: '2026-12-22T11:00:00.000Z',
    hash: hash(JSON.stringify([item])), keys: ['Manga|keep title'],
    stateVersions: [{ key: 'Manga|keep title', version: 0 }] };
  const result = await runSync({
    baselineItems: [item], baselineKeys: prior.keys,
    localItems: [item], remoteItems: [item],
    metaRaw: JSON.stringify(prior), syncStateRange: '0-0/*',
    syncStateRows: [{ path: 'state/4d616e67617c6b656570207469746c65',
      data: { key: 'Manga|keep title', version: 1, state: 'deleted' } }]
  });
  assert.equal(result.requests.some(x => x.url.includes('path=eq.library')), false);
  assert.equal(result.local.get(META), JSON.stringify(prior));
});

test('sync stops before library access when a title-state record is malformed', async () => {
  const item = { kind: 'Manga', title: 'Keep title', updated: 100 };
  const result = await runSync({
    baselineItems: [item], baselineKeys: ['Manga|keep title'],
    localItems: [item], remoteItems: [item],
    syncStateRows: [{ path: 'state/abc', data: { key: 'Manga|keep title', version: 1, state: 'deleted' } }]
  });
  assert.equal(result.requests.some(x => x.url.includes('path=eq.library')), false);
  assert.equal(result.store.get(LIB).items[0].title, 'Keep title');
});

test('a malformed saved title-state baseline pauses before any cloud request', async () => {
  const item = { kind: 'Manga', title: 'Keep title', updated: 100 };
  const prior = { id: 'account-a', at: '2026-12-22T11:00:00.000Z',
    hash: hash(JSON.stringify([item])), keys: ['Manga|keep title'], stateVersions: 'damaged' };
  const result = await runSync({
    baselineItems: [item], baselineKeys: prior.keys,
    localItems: [item], remoteItems: [item], metaRaw: JSON.stringify(prior)
  });
  assert.equal(result.requests.some(x => x.url.includes('/rest/v1/shelf_docs')), false);
  assert.equal(result.local.get(META), JSON.stringify(prior));
});

test('live sync publishes a versioned deletion only from the device-observed state version', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Versioned deletion', updated: 90 };
  const key = 'Manga|versioned deletion';
  const state = { path: 'state/' + Buffer.from(key).toString('hex'),
    data: { key, version: 2, state: 'restored', item: removed },
    updated_at: '2026-12-22T12:00:00.000Z' };
  const result = await runSync({
    baselineItems: [kept, removed],
    baselineKeys: ['Manga|kept title', key],
    localItems: [kept], remoteItems: [kept, removed],
    metaRaw: JSON.stringify({ id: 'account-a', at: '2026-12-22T11:00:00.000Z',
      hash: hash(JSON.stringify([kept, removed])),
      keys: ['Manga|kept title', key],
      stateVersions: [{ key: 'Manga|kept title', version: 0 }, { key, version: 2 }] }),
    initialStateRows: [state]
  });
  const saved = result.storedStates.find(x => x.path === state.path);
  assert.equal(saved.data.state, 'deleted');
  assert.equal(saved.data.version, 3);
  assert.ok(result.storedTombstones.some(x => x.data.key === key),
    'legacy clients still receive a compatibility tombstone');
  assert.deepEqual(JSON.parse(JSON.stringify(result.remote.data.items.map(x => x.title))), ['Kept title']);
  const meta = JSON.parse(result.local.get(META));
  assert.equal(meta.stateVersions.find(x => x.key === key).version, 3);
});

test('live sync pulls a newer restored state instead of publishing a stale deletion', async () => {
  const kept = { kind: 'Manga', title: 'Kept title', updated: 100 };
  const removed = { kind: 'Manga', title: 'Restored elsewhere', updated: 90 };
  const key = 'Manga|restored elsewhere';
  const state = { path: 'state/' + Buffer.from(key).toString('hex'),
    data: { key, version: 5, state: 'restored', item: { ...removed, updated: 200 } },
    updated_at: '2026-12-22T12:00:00.000Z' };
  const prior = { id: 'account-a', at: '2026-12-22T11:00:00.000Z',
    hash: hash(JSON.stringify([kept, removed])),
    keys: ['Manga|kept title', key],
    stateVersions: [{ key: 'Manga|kept title', version: 0 }, { key, version: 3 }] };
  const result = await runSync({
    baselineItems: [kept, removed], baselineKeys: prior.keys,
    localItems: [kept], remoteItems: [kept, removed],
    metaRaw: JSON.stringify(prior), initialStateRows: [state]
  });
  assert.equal(result.requests.some(x => x.method === 'POST' && x.url.includes('on_conflict=user_id,path')), false);
  assert.deepEqual(JSON.parse(JSON.stringify(result.store.get(LIB).items.map(x=>x.title))),
    ['Kept title','Restored elsewhere']);
  assert.equal(JSON.parse(result.local.get(META)).stateVersions.find(x=>x.key===key).version,5);
});

test('live sync restores the authoritative title payload over a legacy tombstone', async () => {
  const item = { kind: 'Manga', title: 'Restored from state', updated: 200 };
  const key = 'Manga|restored from state';
  const state = { path: 'state/' + Buffer.from(key).toString('hex'),
    data: { key, version: 4, state: 'restored', item },
    updated_at: '2026-12-22T12:00:00.000Z' };
  const marker = tombstone(key);
  const result = await runSync({
    baselineItems: [], localItems: [], remoteItems: [item],
    syncTombstones: [marker], initialStateRows: [state],
    remoteAt: '2026-12-22T12:00:00.000Z',
    metaAt: '2026-12-22T11:00:00.000Z'
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result.store.get(LIB).items)), [item]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.remote.data.items)), [item]);
  assert.equal(JSON.parse(result.local.get(META)).stateVersions.find(x => x.key === key).version, 4);
});

test('versioned title-state validation accepts valid deleted and restored records', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const key = 'Manga|versioned title';
  const path = 'state/' + Buffer.from(key).toString('hex');
  const deleted = api.validateTitleState({ path, data: { key, version: 1, state: 'deleted' } });
  assert.equal(deleted.version, 1);
  assert.equal(deleted.state, 'deleted');
  const item = { kind: 'Manga', title: 'Versioned title', updated: 50 };
  const restored = api.validateTitleState({ path, data: { key, version: 2, state: 'restored', item } });
  assert.equal(restored.version, 2);
  assert.equal(restored.item.title, item.title);
});

test('versioned title-state validation rejects malformed identity, version and payload', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const validate = result.testApi.api.validateTitleState;
  const key = 'Manga|expected title';
  const path = 'state/' + Buffer.from(key).toString('hex');
  const valid = data => ({ path, data });
  assert.throws(() => validate({ path: 'state/abc', data: { key, version: 1, state: 'deleted' } }));
  assert.throws(() => validate(valid({ key: 'Manga|other title', version: 1, state: 'deleted' })));
  assert.throws(() => validate(valid({ key, version: 0, state: 'deleted' })));
  assert.throws(() => validate(valid({ key, version: 1.5, state: 'deleted' })));
  assert.throws(() => validate(valid({ key, version: 1, state: 'unknown' })));
  assert.throws(() => validate(valid({ key, version: 2, state: 'restored', item: { kind: 'Manga', title: 'Different title' } })));
  assert.throws(() => validate(valid({ key, version: 3, state: 'deleted', item: { kind: 'Manga', title: 'Expected title' } })));
});

test('a versioned restored state overrides a legacy deletion marker and stale library copy', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const key = 'Manga|restored title';
  const path = 'state/' + Buffer.from(key).toString('hex');
  const item = { kind: 'Manga', title: 'Restored title', updated: 10 };
  const resolved = result.testApi.api.resolveTitleStates(
    [{ kind: 'Manga', title: 'Restored title', updated: 1 }],
    [{ path, data: { key, version: 4, state: 'restored', item } }],
    [{ key }]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(resolved)), [item]);
});

test('a versioned deleted state overrides stale library copies and duplicate state rows fail closed', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const key = 'Manga|deleted title';
  const path = 'state/' + Buffer.from(key).toString('hex');
  const row = { path, data: { key, version: 7, state: 'deleted' } };
  const stale = { kind: 'Manga', title: 'Deleted title', updated: 999 };
  assert.deepEqual(JSON.parse(JSON.stringify(result.testApi.api.resolveTitleStates([stale], [row], []))), []);
  assert.throws(() => result.testApi.api.resolveTitleStates([stale], [row, row], []), /duplicate identity/);
});


test('versioned state transitions increment only from the expected current version', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const key = 'Manga|transition title';
  const item = { kind: 'Manga', title: 'Transition title', updated: 20 };
  const first = api.createTitleStateTransition(null, 0, 'deleted', undefined, key);
  assert.equal(first.data.version, 1);
  assert.equal(first.data.state, 'deleted');
  const restored = api.createTitleStateTransition(first, 1, 'restored', item);
  assert.equal(restored.data.version, 2);
  assert.equal(restored.data.state, 'restored');
  assert.equal(restored.data.item.title, item.title);
  assert.throws(() => api.createTitleStateTransition(first, 0, 'restored', item), /state conflict/);
});

test('a stale device cannot overwrite a newer restore with an inferred deletion', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const key = 'Manga|stale device title';
  const path = 'state/' + Buffer.from(key).toString('hex');
  const restored = { path, data: { key, version: 5, state: 'restored', item: { kind: 'Manga', title: 'Stale Device Title' } } };
  assert.throws(() => api.createTitleStateTransition(restored, 3, 'deleted'), /state conflict/);
  const laterDelete = api.createTitleStateTransition(restored, 5, 'deleted');
  assert.equal(laterDelete.data.version, 6);
  assert.equal(laterDelete.data.state, 'deleted');
});


test('versioned title-state pagination validates and follows ordered keyset pages', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const make = (title, version) => {
    const key = 'Manga|' + title.toLowerCase();
    return { path: 'state/' + Buffer.from(key).toString('hex'), data: { key, version, state: 'deleted' } };
  };
  const first = make('Alpha', 1), second = make('Beta', 2);
  const pages = [
    { rows: [first], contentRange: '0-0/2' },
    { rows: [second], contentRange: '0-0/1' }
  ];
  const cursors = [];
  const rows = await api.paginateTitleStates(async cursor => {
    cursors.push(cursor);
    return pages.shift();
  }, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(rows.map(x => x.key))), [first.data.key, second.data.key]);
  assert.deepEqual(cursors, [null, first.path]);
});

test('versioned title-state pagination accepts exact empty results and fails closed on incomplete pages', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const paginate = result.testApi.api.paginateTitleStates;
  assert.deepEqual(JSON.parse(JSON.stringify(await paginate(async () => ({ rows: [], contentRange: '*/0' })))), []);
  await assert.rejects(
    paginate(async () => ({ rows: [{ path: 'state/4d616e67617c61', data: { key: 'Manga|a', version: 1, state: 'deleted' } }], contentRange: null })),
    /Content-Range/
  );
  await assert.rejects(
    paginate(async () => ({ rows: [], contentRange: '0-0/1' })),
    /incomplete empty page/
  );
});

test('versioned title-state pagination rejects duplicate or non-advancing records', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const paginate = result.testApi.api.paginateTitleStates;
  const key = 'Manga|duplicate';
  const row = { path: 'state/' + Buffer.from(key).toString('hex'), data: { key, version: 1, state: 'deleted' } };
  await assert.rejects(
    paginate(async () => ({ rows: [row, row], contentRange: '0-1/2' })),
    /cursor did not advance/
  );
});


test('REST title-state reader requests exact-count ordered keyset pages', async () => {
  const key = 'Manga|reader title';
  const row = { path: 'state/' + Buffer.from(key).toString('hex'), data: { key, version: 3, state: 'deleted' } };
  const result = await runSync({
    baselineItems: [], localItems: [], remoteItems: [],
    titleStatePages: [{ rows: [row], contentRange: '0-0/1' }]
  });
  const states = await result.testApi.api.readTitleStates('test-access-token');
  assert.equal(states.length, 1);
  assert.equal(states[0].version, 3);
  const request = result.requests.find(x => x.url.includes('path=like.state'));
  assert.ok(request, 'reader must request state rows');
  assert.match(request.url, /order=path\.asc/);
  assert.match(request.url, /limit=500/);
  assert.equal(request.headers.Prefer, 'count=exact');
});


test('versioned title-state write inserts the first state and confirms the returned version', async () => {
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [] });
  const key = 'Manga|first state';
  const saved = await result.testApi.api.writeTitleState(key, 0, 'deleted', undefined, 'test-access-token');
  assert.equal(saved.version, 1);
  assert.equal(saved.state, 'deleted');
  assert.equal(result.storedStates.length, 1);
  assert.equal(result.storedStates[0].data.key, key);
  assert.ok(result.requests.some(x => x.method === 'POST' && x.url.includes('on_conflict=user_id,path') && x.body.path.startsWith('state/')));
});

test('versioned title-state write advances an existing state using its updated_at compare-and-swap', async () => {
  const key = 'Manga|restore state';
  const path = 'state/' + Buffer.from(key).toString('hex');
  const initial = { path, data: { key, version: 1, state: 'deleted' }, updated_at: '2026-12-22T12:00:00.000Z' };
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [], initialStateRows: [initial] });
  const item = { kind: 'Manga', title: 'Restore State', updated: 99 };
  const saved = await result.testApi.api.writeTitleState(key, 1, 'restored', item, 'test-access-token');
  assert.equal(saved.version, 2);
  assert.equal(saved.state, 'restored');
  const patch = result.requests.find(x => x.method === 'PATCH' && x.url.includes('path=eq.state%2F'));
  assert.ok(patch);
  assert.match(patch.url, /updated_at=eq.2026-12-22T12%3A00%3A00.000Z/);
  assert.match(decodeURIComponent(patch.url), /data->>version=eq.1/);
  assert.equal(result.storedStates[0].data.item.title, 'Restore State');
});

test('versioned title-state write fails closed when another device wins the compare-and-swap', async () => {
  const key = 'Manga|concurrent state';
  const path = 'state/' + Buffer.from(key).toString('hex');
  const initial = { path, data: { key, version: 2, state: 'deleted' }, updated_at: '2026-12-22T12:00:00.000Z' };
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [], initialStateRows: [initial], statePatchConflict: true });
  await assert.rejects(
    result.testApi.api.writeTitleState(key, 2, 'restored', { kind: 'Manga', title: 'Concurrent State' }, 'test-access-token'),
    /state conflict/
  );
  assert.equal(result.storedStates[0].data.version, 2);
});


test('a stale device cannot publish deletion after a newer title-state version', async () => {
  const key = 'Manga|restored elsewhere';
  const path = 'state/' + Buffer.from(key).toString('hex');
  const current = { path, data: { key, version: 5, state: 'restored', item: { kind: 'Manga', title: 'Restored Elsewhere' } }, updated_at: '2026-12-22T12:01:00.000Z' };
  const result = await runSync({ baselineItems: [], localItems: [], remoteItems: [], initialStateRows: [current] });
  await assert.rejects(
    result.testApi.api.writeTitleState(key, 3, 'deleted', undefined, 'test-access-token'),
    /outdated title-state version/
  );
  assert.equal(result.storedStates[0].data.version, 5);
  assert.equal(result.storedStates[0].data.state, 'restored');
  assert.equal(result.requests.some(x => x.method === 'PATCH' && x.url.includes('path=eq.state%2F')), false);
});


test('state-version baselines are deterministic and validate observed versions', async () => {
  const result = await runSync({ localItems: [], baselineItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const baseline = [
    { key: 'Manga|alpha', version: 0 },
    { key: 'Manga|beta', version: 4 }
  ];
  assert.deepEqual(JSON.parse(JSON.stringify(api.validateStateVersionBaseline(baseline))), baseline);
  assert.throws(() => api.validateStateVersionBaseline([{ key: 'Manga|beta', version: 1 }, { key: 'Manga|alpha', version: 0 }]), /sorted identities/);
  assert.throws(() => api.validateStateVersionBaseline([{ key: 'Manga|alpha', version: -1 }]), /sorted identities/);
  assert.throws(() => api.validateStateVersionBaseline([{ key: 'Manga|alpha', version: 1 }, { key: 'Manga|alpha', version: 2 }]), /sorted identities/);
});

test('state-version baseline builder records observed server versions and defaults absent states to zero', async () => {
  const result = await runSync({ localItems: [], baselineItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const betaKey = 'Manga|beta';
  const beta = {
    path: 'state/' + Buffer.from(betaKey).toString('hex'),
    data: { key: betaKey, version: 5, state: 'restored', item: { kind: 'Manga', title: 'Beta' } }
  };
  const baseline = api.createStateVersionBaseline(['Manga|gamma', betaKey], [beta]);
  assert.deepEqual(JSON.parse(JSON.stringify(baseline)), [
    { key: betaKey, version: 5 },
    { key: 'Manga|gamma', version: 0 }
  ]);
  assert.throws(() => api.createStateVersionBaseline([betaKey, betaKey], [beta]), /duplicate identities/);
  assert.throws(() => api.createStateVersionBaseline([betaKey], [beta, beta]), /duplicate server states/);
  assert.throws(() => api.createStateVersionBaseline([betaKey], null), /complete server-state read/);
  assert.throws(() => api.createStateVersionBaseline([betaKey], undefined), /complete server-state read/);
});


test('state transition planner uses device-observed versions and pulls a newer restored state', async () => {
  const result = await runSync({ localItems: [], baselineItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const key = 'Manga|alpha';
  const row = {
    path: 'state/' + Buffer.from(key).toString('hex'),
    data: { key, version: 5, state: 'restored', item: { kind: 'Manga', title: 'Alpha' } }
  };
  const plan = api.planTitleStateTransitions(
    [{ key, version: 3 }, { key: 'Manga|beta', version: 0 }],
    [],
    [row]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(plan)), [
    { key, expectedVersion: 3, actualVersion: 5, action: 'restore' },
    { key: 'Manga|beta', expectedVersion: 0, actualVersion: 0, action: 'delete' }
  ]);
});

test('state transition planner recognises already-deleted records and never treats a missing local library as empty', async () => {
  const result = await runSync({ localItems: [], baselineItems: [], remoteItems: [] });
  const api = result.testApi.api;
  const key = 'Novel|gone';
  const row = { path: 'state/' + Buffer.from(key).toString('hex'), data: { key, version: 2, state: 'deleted' } };
  assert.deepEqual(JSON.parse(JSON.stringify(api.planTitleStateTransitions(
    [{ key, version: 2 }], [], [row]
  ))), [{ key, expectedVersion: 2, actualVersion: 2, action: 'already-deleted' }]);
  assert.throws(() => api.planTitleStateTransitions([{ key, version: 2 }], null, [row]), /local library is unavailable/);
  assert.throws(() => api.planTitleStateTransitions([{ key, version: 2 }], [], null), /server title-state records are unavailable/);
  assert.throws(() => api.planTitleStateTransitions([{ key, version: 2 }], [], undefined), /server title-state records are unavailable/);
  assert.throws(() => api.planTitleStateTransitions([{ key, version: 2 }], [], [row, row]), /duplicate server state records/);
});


test('cloud Storage listing pages reject malformed, duplicate and non-canonical object names', async () => {
  const result = await runSync({ localItems: [], baselineItems: [], remoteItems: [] });
  const validate = result.testApi.api.validateStorageListPage;
  const seen = new Set();
  assert.deepEqual(JSON.parse(JSON.stringify(validate([
    { name: Buffer.from('Manga|Alpha').toString('hex') },
    { name: Buffer.from('Novel|Beta').toString('hex') }
  ], seen))), ['Manga|Alpha', 'Novel|Beta']);
  assert.throws(() => validate([{ name: 'not-hex' }]), /object name is malformed/);
  assert.throws(() => validate([{ name: 'aa0' }]), /object name is malformed/);
  assert.throws(() => validate([{ name: 'ff' }]), /invalid or duplicated/);
  assert.throws(() => validate([{ name: '00' }], new Set([String.fromCharCode(0)])), /invalid or duplicated/);
  assert.throws(() => validate([
    { name: Buffer.from('same-key').toString('hex') },
    { name: Buffer.from('same-key').toString('hex') }
  ]), /invalid or duplicated/);
  assert.throws(() => validate({ name: 'aa' }), /invalid page/);
  assert.throws(() => validate(Array(1001).fill({ name: 'aa' })), /invalid page/);
});


test('cover reconciliation uses set membership for large local and remote key collections', () => {
  const start=SOURCE.indexOf('  async function covers(t,id){');
  const end=SOURCE.indexOf('\n  async function sync',start);
  assert.ok(start>=0&&end>start,'cover reconciliation helper exists');
  const body=SOURCE.slice(start,end);
  assert.match(body,/const localKeys=new Set\(local\)/);
  assert.match(body,/const storedSet=new Set\(stored\)/);
  assert.match(body,/const old=\[\],oldKeys=new Set\(\)/);
  assert.match(body,/if\(oldKeys\.has\(key\)\)/);
  assert.match(body,/if\(storedSet\.has\(k\)\)continue/);
  assert.match(body,/if\(localKeys\.has\(k\)\)continue/);
  assert.doesNotMatch(body,/\.includes\(k\)|old\.includes\(key\)/);
});


test('same-key image reconciliation rejects divergent bytes before any reconciliation writes', async () => {
  const result=await runSync({localItems:[],baselineItems:[],remoteItems:[]});
  const check=result.testApi.api.assertSameCover;
  const local={d:'data:image/png;base64,LOCAL'};
  const same={d:'data:image/png;base64,LOCAL'};
  assert.equal(check(local,same,'cover-key'),true);
  assert.throws(()=>check(local,{d:'data:image/png;base64,REMOTE'},'cover-key'),/Image sync conflict.*Neither copy was overwritten/);
  assert.throws(()=>check(local,null,'cover-key'),/missing or invalid/);
  const start=SOURCE.indexOf('  async function covers(t,id){');
  const end=SOURCE.indexOf('\n  async function sync',start);
  const body=SOURCE.slice(start,end);
  assert.ok(body.indexOf('assertSameCover(localValue,remoteValue,k)')<body.indexOf("await file(`covers/${id}/${enc(k)}`"),'conflict check runs before uploads');
  assert.match(body,/if\(!remoteKeys\.has\(k\)\)continue/);
});


test('ordinary library sync preserves acknowledged cover revisions in local metadata',async()=>{
  const coverVersions={'Manga|baseline':{version:1,revision:4,fingerprint:'sha256:'+'d'.repeat(64)}};
  const result=await runSync({
    localItems:[],baselineItems:[],remoteItems:[],
    metaCoverVersions:coverVersions
  });
  const saved=JSON.parse(result.local.get(META));
  assert.deepEqual(saved.coverVersions,coverVersions);
});


test('malformed saved cover baselines pause cloud sync before library or cloud mutation',async()=>{
  for(const coverVersions of [null,[],{x:{}},{x:{version:1,revision:0,fingerprint:'bad'}}]){
    const result=await runSync({
      localItems:[],baselineItems:[],remoteItems:[],
      metaCoverVersions:coverVersions
    });
    const saved=JSON.parse(result.local.get(META));
    assert.deepEqual(saved.coverVersions,coverVersions);
    assert.equal(result.requests.some(x=>x.method==='PATCH'||x.method==='POST'),false);
    assert.match(result.status,/saved image revision baseline is damaged/);
  }
});
