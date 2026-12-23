import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
assert(url && anonKey && serviceKey, 'Missing local Supabase environment variables');

const jsonHeaders = (key, token = key) => ({
  apikey: key,
  authorization: `Bearer ${token}`,
  'content-type': 'application/json',
});

async function readError(response) {
  return `${response.status} ${await response.text()}`;
}

async function ensureOk(response, label) {
  if (!response.ok) throw new Error(`${label}: ${await readError(response)}`);
}

async function expectBlocked(label, response) {
  const error = await readError(response);
  assert(!response.ok, `${label} unexpectedly succeeded`);
  assert(error.includes('P0001'), `${label} failed for an unexpected reason instead of the cover guard: ${error}`);
  console.log(`Blocked as expected: ${label} (${response.status}): ${error.slice(0, 240)}`);
  return error;
}

async function createUser(label) {
  const email = `manhwa-storage-${label}-${randomUUID()}@example.com`;
  const password = `Local-Test-${randomUUID()}!A1`;
  const created = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: jsonHeaders(serviceKey),
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  await ensureOk(created, 'Could not create local test user');
  const user = await created.json();

  const signedIn = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: jsonHeaders(anonKey),
    body: JSON.stringify({ email, password }),
  });
  await ensureOk(signedIn, 'Could not sign in local test user');
  const session = await signedIn.json();
  return { id: user.id, token: session.access_token };
}

async function createBucket() {
  const response = await fetch(`${url}/storage/v1/bucket`, {
    method: 'POST',
    headers: jsonHeaders(serviceKey),
    body: JSON.stringify({ id: 'covers', name: 'covers', public: false }),
  });
  if (!response.ok) {
    const error = await response.text();
    assert(response.status === 409 || /already exists/i.test(error), `Could not create test bucket: ${response.status} ${error}`);
  }
}

async function reserve(user, key) {
  const response = await fetch(`${url}/rest/v1/rpc/reserve_cover_migration`, {
    method: 'POST',
    headers: jsonHeaders(anonKey, user.token),
    body: JSON.stringify({ p_cover_key: key }),
  });
  await ensureOk(response, `Could not reserve ${key}`);
  const token = await response.json();
  assert.match(token, /^[0-9a-f-]{36}$/i, `Reservation did not return a UUID token for ${key}`);
  reservationTokens.set(`${user.id}:${key}`, token);
  return token;
}

async function assertReservationRefused(user, key) {
  const response = await fetch(`${url}/rest/v1/rpc/reserve_cover_migration`, {
    method: 'POST',
    headers: jsonHeaders(anonKey, user.token),
    body: JSON.stringify({ p_cover_key: key }),
  });
  await ensureOk(response, `Could not check pointer reservation for ${key}`);
  assert.equal(await response.json(), null, `A published pointer did not prevent re-reservation for ${key}`);
}

async function expireReservation(userId, key) {
  const response = await fetch(`${url}/rest/v1/rpc/expire_cover_migration_for_test`, {
    method: 'POST',
    headers: jsonHeaders(serviceKey),
    body: JSON.stringify({ p_owner: userId, p_cover_key: key }),
  });
  await ensureOk(response, `Could not expire reservation lease for ${key}`);
  assert.equal(await response.json(), true, `Reservation lease was not expired for ${key}`);
}

async function takeoverReservation(user, key, expectedToken) {
  const response = await fetch(`${url}/rest/v1/rpc/takeover_cover_migration`, {
    method: 'POST',
    headers: jsonHeaders(anonKey, user.token),
    body: JSON.stringify({ p_cover_key: key, p_expected_token: expectedToken }),
  });
  await ensureOk(response, `Could not attempt reservation takeover for ${key}`);
  return response.json();
}

async function renewReservation(user, key, token) {
  const response = await fetch(`${url}/rest/v1/rpc/renew_cover_migration`, {
    method: 'POST',
    headers: jsonHeaders(anonKey, user.token),
    body: JSON.stringify({ p_cover_key: key, p_reservation_token: token }),
  });
  await ensureOk(response, `Could not attempt reservation renewal for ${key}`);
  return response.json();
}

async function publishPointerWithToken(userId, key, token) {
  const response = await fetch(`${url}/rest/v1/rpc/publish_cover_pointer`, {
    method: 'POST',
    headers: jsonHeaders(serviceKey),
    body: JSON.stringify({ p_owner: userId, p_cover_key: key, p_reservation_token: token }),
  });
  await ensureOk(response, `Could not attempt pointer publication for ${key}`);
  return response.json();
}

async function publishPointer(user, key) {
  const token = reservationTokens.get(`${user.id}:${key}`);
  assert(token, `No active reservation token for ${key}`);
  assert.equal(await publishPointerWithToken(user.id, key, token), true, `Pointer publication failed for ${key}`);
  await assertPointerPublished(user.id, key);
  await assertReservationRefused(user, key);
  reservationTokens.delete(`${user.id}:${key}`);
}

function hexKey(key) {
  return Array.from(new TextEncoder().encode(key), byte => byte.toString(16).padStart(2, '0')).join('');
}

function objectUrl(userId, key) {
  return `${url}/storage/v1/object/covers/${userId}/${hexKey(key)}`;
}

async function upload(user, key, bytes, upsert = false) {
  return fetch(objectUrl(user.id, key), {
    method: 'POST',
    headers: {
      apikey: anonKey,
      authorization: `Bearer ${user.token}`,
      'content-type': 'image/jpeg',
      ...(upsert ? { 'x-upsert': 'true' } : {}),
    },
    body: bytes,
  });
}

async function download(userId, key) {
  return fetch(objectUrl(userId, key), { headers: jsonHeaders(serviceKey) });
}

async function assertNotListed(userId, key) {
  const response = await fetch(`${url}/storage/v1/object/list/covers`, {
    method: 'POST',
    headers: jsonHeaders(serviceKey),
    body: JSON.stringify({ prefix: `${userId}/`, limit: 100, offset: 0 }),
  });
  await ensureOk(response, 'Could not list test bucket');
  const items = await response.json();
  assert(!items.some(item => item.name === hexKey(key)), `Blocked object unexpectedly exists: ${userId}/${hexKey(key)}`);
}

async function assertBytes(userId, key, expected) {
  const response = await download(userId, key);
  await ensureOk(response, `Expected existing object to remain available for ${key}`);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected, `Existing object bytes changed for ${key}`);
}

function shelfDocEndpoint(userId, path) {
  const query = new URLSearchParams({
    select: 'data,updated_at',
    user_id: `eq.${userId}`,
    path: `eq.${path}`,
  });
  return `${url}/rest/v1/shelf_docs?${query}`;
}

async function upsertShelfDoc(user, key, data) {
  return fetch(`${url}/rest/v1/shelf_docs?on_conflict=user_id,path`, {
    method: 'POST',
    headers: {
      ...jsonHeaders(anonKey, user.token),
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify({ user_id: user.id, path: `cover/${key}`, data }),
  });
}

async function deleteShelfDoc(user, key) {
  const endpoint = new URL(`${url}/rest/v1/shelf_docs`);
  endpoint.searchParams.set('user_id', `eq.${user.id}`);
  endpoint.searchParams.set('path', `eq.cover/${key}`);
  return fetch(endpoint, {
    method: 'DELETE',
    headers: { ...jsonHeaders(anonKey, user.token), Prefer: 'return=representation' },
  });
}

async function readShelfDocPath(userId, path) {
  const endpoint = new URL(shelfDocEndpoint(userId, path));
  endpoint.searchParams.set('select', 'data,updated_at');
  const response = await fetch(endpoint, { headers: jsonHeaders(serviceKey) });
  await ensureOk(response, `Could not read shelf_docs path ${path}`);
  const rows = await response.json();
  return rows[0] ?? null;
}

async function readShelfDoc(userId, key) {
  return readShelfDocPath(userId, `cover/${key}`);
}

async function assertPointerPublished(userId, key) {
  const hexKey = Buffer.from(key, 'utf8').toString('hex');
  const row = await readShelfDocPath(userId, `cover-state/${hexKey}`);
  assert(row, `Published cover-state pointer is missing for ${key}`);
  assert.equal(row.data.version, 1);
  assert.equal(row.data.key, key);
  assert.equal(row.data.revision, 1);
  assert.match(row.data.fingerprint, /^sha256:[0-9a-f]{64}$/);
  assert.equal(row.data.objectPath, `${userId}/${hexKey}/1-${row.data.fingerprint.slice(7)}.bin`);
}

async function assertPointerAbsent(userId, key) {
  const row = await readShelfDocPath(userId, `cover-state/${Buffer.from(key, 'utf8').toString('hex')}`);
  assert.equal(row, null, `Unexpected pointer exists for ${key}`);
}

async function assertShelfDoc(userId, key, expectedData) {
  const row = await readShelfDoc(userId, key);
  assert(row, `Expected legacy shelf_docs row for ${key}`);
  assert.deepEqual(row.data, expectedData, `Legacy shelf_docs data changed for ${key}`);
}

async function assertShelfDocAbsent(userId, key) {
  assert.equal(await readShelfDoc(userId, key), null, `Blocked shelf_docs row unexpectedly exists for ${key}`);
}

async function startTusSession(user, key, bytes) {
  const metadata = [
    `bucketName ${Buffer.from('covers').toString('base64')}`,
    `objectName ${Buffer.from(`${user.id}/${hexKey(key)}`).toString('base64')}`,
    `contentType ${Buffer.from('image/jpeg').toString('base64')}`,
  ].join(',');

  return fetch(`${url}/storage/v1/upload/resumable`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      authorization: `Bearer ${user.token}`,
      'Tus-Resumable': '1.0.0',
      'Upload-Length': String(bytes.length),
      'Upload-Metadata': metadata,
    },
  });
}

async function createTusSession(user, key, bytes) {
  const response = await startTusSession(user, key, bytes);
  await ensureOk(response, 'Could not create TUS session');
  const location = response.headers.get('location');
  assert(location, 'TUS session did not return a Location header');
  return location;
}

async function patchTusSession(user, location, bytes) {
  return fetch(new URL(location, url), {
    method: 'PATCH',
    headers: {
      apikey: anonKey,
      authorization: `Bearer ${user.token}`,
      'Tus-Resumable': '1.0.0',
      'Upload-Offset': '0',
      'Content-Type': 'application/offset+octet-stream',
    },
    body: bytes,
  });
}

async function tusHead(user, location) {
  return fetch(new URL(location, url), {
    method: 'HEAD',
    headers: { apikey: anonKey, authorization: `Bearer ${user.token}`, 'Tus-Resumable': '1.0.0' },
  });
}

async function assertTusSessionRemoved(user, location, label) {
  const response = await tusHead(user, location);
  assert.ok(
    response.status === 404 || response.status === 410,
    `${label}: expected removed TUS session (404 or 410), got HEAD ${response.status}`,
  );
  assert.equal(
    response.headers.has('upload-offset'),
    false,
    `${label}: a removed TUS session must not expose an upload offset`,
  );
}
async function testTusCreatedAfterReservation(user, key, bytes) {
  await reserve(user, key);
  const location = await createTusSession(user, key, bytes);
  await expectBlocked('TUS completion for a session created after reservation', await patchTusSession(user, location, bytes));
  await assertNotListed(user.id, key);
  await assertTusSessionRemoved(user, location, 'TUS completion failure');
}

async function testTusSessionOpenedBeforeReservation(user, key, bytes) {
  const location = await createTusSession(user, key, bytes);
  await reserve(user, key);
  await publishPointer(user, key);
  await expectBlocked('TUS completion for a pre-reservation session after pointer publication', await patchTusSession(user, location, bytes));
  await assertNotListed(user.id, key);
  await assertTusSessionRemoved(user, location, 'Pre-reservation TUS completion failure');
}

async function testTusTerminationWhileReserved(user, key, bytes) {
  const location = await createTusSession(user, key, bytes);
  await reserve(user, key);
  const terminated = await fetch(new URL(location, url), {
    method: 'DELETE',
    headers: { apikey: anonKey, authorization: `Bearer ${user.token}`, 'Tus-Resumable': '1.0.0' },
  });
  await ensureOk(terminated, 'TUS termination should remain available for an unfinished upload');
  await assertTusSessionRemoved(user, location, 'TUS termination');
  await assertNotListed(user.id, key);
}

await createBucket();
const user1 = await createUser('one');
const user2 = await createUser('two');
const original = Buffer.from('original-cover-bytes');
const replacement = Buffer.from('replacement-cover-bytes');
const blockedBytes = Buffer.from('should-not-be-stored');
const reservationTokens = new Map();

// Storage INSERT is rejected at metadata commit, after the permission probe.
const insertKey = 'blocked-insert';
await reserve(user1, insertKey);
await expectBlocked('Storage API INSERT', await upload(user1, insertKey, blockedBytes));
await assertNotListed(user1.id, insertKey);

// A published pointer continues to block legacy Storage writes after marker release.
const pointerOnlyKey = 'blocked-by-pointer';
await reserve(user1, pointerOnlyKey);
await publishPointer(user1, pointerOnlyKey);
await assertPointerPublished(user1.id, pointerOnlyKey);
await expectBlocked('Storage API INSERT after pointer publication', await upload(user1, pointerOnlyKey, blockedBytes));
await assertNotListed(user1.id, pointerOnlyKey);

// UPDATE/upsert must preserve the original object under both reservation and pointer.
const updateKey = 'blocked-update';
await ensureOk(await upload(user1, updateKey, original), 'Could not seed Storage update fixture');
await reserve(user1, updateKey);
await expectBlocked('Storage API UPDATE/upsert', await upload(user1, updateKey, replacement, true));
await assertBytes(user1.id, updateKey, original);
await publishPointer(user1, updateKey);
await assertPointerPublished(user1.id, updateKey);
await expectBlocked('Storage API UPDATE/upsert after pointer publication', await upload(user1, updateKey, replacement, true));
await assertBytes(user1.id, updateKey, original);

// DELETE must preserve the legacy bytes under both reservation and pointer.
const deleteKey = 'blocked-delete';
await ensureOk(await upload(user1, deleteKey, original), 'Could not seed Storage delete fixture');
await reserve(user1, deleteKey);
const deleteError = await expectBlocked('Storage API DELETE', await fetch(objectUrl(user1.id, deleteKey), {
  method: 'DELETE',
  headers: { apikey: anonKey, authorization: `Bearer ${user1.token}` },
}));
assert(deleteError.includes('P0001'), `Storage DELETE did not reach the cover guard: ${deleteError}`);
await assertBytes(user1.id, deleteKey, original);
await publishPointer(user1, deleteKey);
await assertPointerPublished(user1.id, deleteKey);
const deleteAfterPointerError = await expectBlocked('Storage API DELETE after pointer publication', await fetch(objectUrl(user1.id, deleteKey), {
  method: 'DELETE',
  headers: { apikey: anonKey, authorization: `Bearer ${user1.token}` },
}));
assert(deleteAfterPointerError.includes('P0001'), `Storage DELETE after pointer publication did not reach the cover guard: ${deleteAfterPointerError}`);
await assertBytes(user1.id, deleteKey, original);

// Older clients write cover/<key> rows directly through PostgREST.
const docOriginal = { cover: 'original-cover-reference' };
const docBeforeReservation = { cover: 'pre-reservation-update' };
const docReplacement = { cover: 'stale-cover-reference' };
const docUpdateKey = 'a'.repeat(32);
await ensureOk(await upsertShelfDoc(user1, docUpdateKey, docOriginal), 'Could not seed shelf_docs update fixture');
const beforeShelfTouch = await readShelfDocPath(user1.id, `cover/${docUpdateKey}`);
await ensureOk(await upsertShelfDoc(user1, docUpdateKey, docBeforeReservation), 'Unreserved shelf_docs update was unexpectedly blocked');
const afterShelfTouch = await readShelfDocPath(user1.id, `cover/${docUpdateKey}`);
assert(Date.parse(afterShelfTouch.updated_at) > Date.parse(beforeShelfTouch.updated_at), 'Existing shelf_touch trigger did not advance updated_at');
assert.deepEqual(afterShelfTouch.data, docBeforeReservation);
await reserve(user1, docUpdateKey);
await expectBlocked('shelf_docs UPDATE/upsert', await upsertShelfDoc(user1, docUpdateKey, docReplacement));
await assertShelfDoc(user1.id, docUpdateKey, docBeforeReservation);
await expectBlocked('shelf_docs DELETE', await deleteShelfDoc(user1, docUpdateKey));
await assertShelfDoc(user1.id, docUpdateKey, docBeforeReservation);
await publishPointer(user1, docUpdateKey);
await assertPointerPublished(user1.id, docUpdateKey);
await expectBlocked('shelf_docs UPDATE/upsert after pointer publication', await upsertShelfDoc(user1, docUpdateKey, docReplacement));
await assertShelfDoc(user1.id, docUpdateKey, docBeforeReservation);
await expectBlocked('shelf_docs DELETE after pointer publication', await deleteShelfDoc(user1, docUpdateKey));
await assertShelfDoc(user1.id, docUpdateKey, docBeforeReservation);

const docInsertKey = 'b'.repeat(32);
await reserve(user1, docInsertKey);
await expectBlocked('shelf_docs INSERT', await upsertShelfDoc(user1, docInsertKey, { cover: 'must-not-appear' }));
await assertShelfDocAbsent(user1.id, docInsertKey);

// Another account can still use the same logical key in its own namespace.
const sharedKey = 'same-key-different-owner';
await reserve(user1, sharedKey);
await ensureOk(await upsertShelfDoc(user2, sharedKey, { cover: 'other-account' }), 'Other account shelf_docs write was incorrectly blocked');
await assertShelfDoc(user2.id, sharedKey, { cover: 'other-account' });
await ensureOk(await upload(user2, sharedKey, original), 'Other account Storage upload was incorrectly blocked');
await assertBytes(user2.id, sharedKey, original);

const sharedPointerKey = 'same-key-different-owner-pointer';
await reserve(user1, sharedPointerKey);
await publishPointer(user1, sharedPointerKey);
await ensureOk(await upsertShelfDoc(user2, sharedPointerKey, { cover: 'other-account-pointer' }), 'Other account shelf_docs write was blocked by another account pointer');
await assertShelfDoc(user2.id, sharedPointerKey, { cover: 'other-account-pointer' });
await ensureOk(await upload(user2, sharedPointerKey, original), 'Other account Storage upload was blocked by another account pointer');
await assertBytes(user2.id, sharedPointerKey, original);

// An active lease cannot be taken over early and continues to block old clients.
const activeLeaseKey = 'active-lease-no-takeover';
const activeLeaseToken = await reserve(user1, activeLeaseKey);
assert.equal(await renewReservation(user1, activeLeaseKey, activeLeaseToken), true, 'Current worker could not renew an active lease');
assert.equal(await takeoverReservation(user1, activeLeaseKey, activeLeaseToken), null, 'Active reservation lease was taken over prematurely');
await expectBlocked('Storage API INSERT during active reservation lease', await upload(user1, activeLeaseKey, blockedBytes));
await assertNotListed(user1.id, activeLeaseKey);

// Expired leases and worker takeover remain fail-closed for legacy clients.
const recoveryKey = 'expired-reservation-recovery';
const staleToken = await reserve(user1, recoveryKey);
await expireReservation(user1.id, recoveryKey);
assert.equal(await renewReservation(user1, recoveryKey, staleToken), false, 'Expired lease was renewed instead of requiring takeover');
await expectBlocked('Storage API INSERT after reservation lease expiry', await upload(user1, recoveryKey, blockedBytes));
await assertNotListed(user1.id, recoveryKey);
await expectBlocked('shelf_docs INSERT after reservation lease expiry', await upsertShelfDoc(user1, recoveryKey, { cover: 'expired-lease-write' }));
await assertShelfDocAbsent(user1.id, recoveryKey);

const [takeoverOne, takeoverTwo] = await Promise.all([
  takeoverReservation(user1, recoveryKey, staleToken),
  takeoverReservation(user1, recoveryKey, staleToken),
]);
const winningTokens = [takeoverOne, takeoverTwo].filter(Boolean);
assert.equal(winningTokens.length, 1, 'Exactly one concurrent takeover should acquire the expired reservation');
const replacementToken = winningTokens[0];
assert.notEqual(replacementToken, staleToken, 'Takeover must rotate the reservation token');
assert.equal(await renewReservation(user1, recoveryKey, staleToken), false, 'Stale worker token unexpectedly renewed the lease');
assert.equal(await renewReservation(user1, recoveryKey, replacementToken), true, 'Replacement worker could not renew its lease');
assert.equal(await publishPointerWithToken(user1.id, recoveryKey, staleToken), false, 'Stale worker token unexpectedly published a pointer');
await assertPointerAbsent(user1.id, recoveryKey);
await expectBlocked('Storage API INSERT after reservation takeover', await upload(user1, recoveryKey, blockedBytes));
await assertNotListed(user1.id, recoveryKey);
await expectBlocked('shelf_docs INSERT after reservation takeover', await upsertShelfDoc(user1, recoveryKey, { cover: 'stale-takeover-write' }));
await assertShelfDocAbsent(user1.id, recoveryKey);
reservationTokens.set(`${user1.id}:${recoveryKey}`, replacementToken);
await publishPointer(user1, recoveryKey);

// TUS permission probes roll back without firing the deferred trigger. Actual
// completion remains guarded; failed completion is cleaned up; termination works.
await testTusCreatedAfterReservation(user1, 'blocked-tus-after-reservation', blockedBytes);
await testTusSessionOpenedBeforeReservation(user1, 'blocked-tus-in-flight', blockedBytes);
await testTusTerminationWhileReserved(user1, 'blocked-tus-termination', blockedBytes);

console.log('Local Supabase Storage API integration tests passed (Storage and shelf_docs INSERT/UPDATE/DELETE, reservation and pointer guards, TUS finalization/cleanup/termination, account isolation).');
