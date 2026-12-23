# Cover revision and fingerprint protocol

**Status:** design and unit-tested planning groundwork only. This document does not authorise production schema changes, cloud writes, or deployment.

## Goals

- Avoid downloading every overlapping image merely to compare its contents.
- Detect independent offline edits instead of treating the largest revision as the winner.
- Never overwrite a cloud or local image until its expected version is confirmed.
- Migrate existing Storage objects and legacy `shelf_docs` cover rows without forcing users to re-upload images.
- Keep account isolation enforced by the existing per-user Storage path and `shelf_docs` RLS.

## Proposed representation

Keep the image object immutable after upload. New objects use a versioned path under the existing per-user prefix, conceptually:

```text
covers/<user-id>/<hex-key>/<revision>-<sha256>.bin
```

A small pointer record lives in the existing `public.shelf_docs` table at a per-user path such as `cover-state/<hex-key>`. Its JSON data contains a schema version, logical key, positive revision, SHA-256 fingerprint, and exact immutable object path. The object path is data, not a URL supplied by a client.

The local IndexedDB store keeps the last acknowledged cloud baseline (revision and fingerprint) separately from the current cover bytes. This baseline is essential: it tells us whether the local copy changed since the last successful sync. A cached fingerprint without a baseline cannot distinguish an offline edit from an old copy.

No new table is required for the first implementation. A read-only inspection of the connected project on 22 Dec 2026 confirmed `shelf_docs` has `(user_id,path)` as its primary key, `data jsonb`, `updated_at timestamptz`, RLS enabled, and an owner policy applying `auth.uid() = user_id` in both `USING` and `WITH CHECK`. The `authenticated` role currently has SELECT/INSERT/UPDATE privileges needed for pointer operations. This is schema evidence, not proof that the proposed conditional PostgREST filters have been exercised. Verify live grants, RLS and PostgREST behaviour again immediately before implementation; do not infer permissions from this proposal.

## Sync protocol

1. Read and validate the pointer metadata for the user's cover keys. Reject malformed, duplicate, unknown-version, or cross-key records.
2. Compare local fingerprint, remote fingerprint, and the last acknowledged baseline:
   - neither changed: no transfer;
   - only local changed: prepare an immutable upload;
   - only remote changed: download and verify the pointed-to object before local commit;
   - both changed to identical content: converge without conflict;
   - both changed to different content: preserve both and report a conflict.
3. Upload changed local bytes to a new immutable object path. Never overwrite the previous object.
4. Advance the pointer with a conditional update that matches the previously observed revision/fingerprint (and the row's observed `updated_at` where available). Treat zero updated rows as a concurrency conflict; re-read and re-plan. For a missing pointer, attempt insert and treat a uniqueness conflict as a signal to re-read, not as permission to overwrite.
5. Only after the pointer update is confirmed, advance the local acknowledged baseline. For downloads, verify the object fingerprint before atomically replacing local bytes and baseline.
6. If upload succeeds but pointer CAS fails, the new immutable object is an orphan, not data loss. Record/observe it for later conservative cleanup; never delete it until a complete reference audit proves it is unreferenced.

## Important correctness rules

- Revision numbers are per logical cover and are useful for sequencing, but they are **not** a last-write-wins authority. Two offline devices can both create revision 2. The baseline fingerprint determines whether one side changed; divergent changes on both sides are conflicts even if their revision numbers differ.
- Fingerprint equality can skip byte downloads only when metadata is trusted and the metadata was committed with the immutable object pointer. Legacy objects and metadata-less records continue through the existing byte-verification path.
- Fingerprint the exact persisted object representation (the bytes produced by the same packing routine used for Storage upload), not an unrelated thumbnail or resized rendering.
- SHA-256 equality detects content equality; it does not authenticate an object or replace RLS/account checks.
- The image object must be uploaded and verified before publishing its pointer. Pointer publication uses compare-and-swap. The two operations are not a database transaction, so failed pointer publication can leave an orphan object.
- Keep the current byte-comparison guard active until end-to-end tests prove metadata migration, conditional writes, stale clients, and recovery. Do not enable a metadata-only fast path early.

## Migration and rollout

- Existing Storage objects retain their current paths and remain readable.
- On first encounter, legacy objects are fingerprinted after download and their baseline is established only after a safe successful reconciliation.
- New versioned objects and pointer records can be introduced additively. Do not delete legacy objects during migration.
- Old clients do not understand the pointer protocol. Rollout must preserve legacy compatibility and must not let an old client overwrite a new pointer-managed image. If compatibility cannot be guaranteed, gate the fast path until all devices are upgraded.
- No Supabase DDL is currently proposed. If future testing demonstrates a need for a new table, design RLS, grants and migration separately and obtain explicit approval before production changes.

## Required tests before enabling the fast path

- two devices editing the same key offline to different contents;
- two devices independently producing identical contents;
- local-only and cloud-only updates;
- same revision with divergent fingerprints and different revisions with divergent fingerprints;
- pointer CAS losing a race to another device;
- object upload succeeds but pointer CAS fails;
- pointer succeeds but local baseline persistence fails;
- interrupted/partial downloads and fingerprint mismatch;
- malformed metadata, missing objects, duplicate keys and legacy rows;
- two-account isolation and stale-client compatibility;
- large-library transfer counts and elapsed-time benchmark against the current overlap-download implementation.

## Current implementation boundary

`js/26-cloud-sync.js` now contains SHA-256 hashing over the exact packed Storage Blob; strict revision and pointer validation; a conservative reconciliation planner; canonical account/key/revision-bound object paths; complete paginated pointer reads; conditional PostgREST pointer writes; immutable Storage upload and download verification; and a per-cover orchestration helper that uploads before publishing a pointer, downloads only after fingerprint verification, and leaves an uploaded object orphaned rather than overwriting a concurrent winner when pointer CAS fails. The CAS checks the observed revision, fingerprint and `updated_at`; stale writers, same-revision tampering, missing/regressed pointers and malformed timestamps fail closed. If a retry or competing device has already published the exact same fingerprint at a newer revision, the writer returns that confirmed winner as an idempotent convergence rather than reporting a false conflict. Local `coverVersions` baseline metadata has strict validation, monotonic advancement helpers and preservation across ordinary library sync updates, but active cover sync does not yet advance it from verified pointer results. A one-time `migrateLegacyCover()` helper is now prepared for the migration stage. It refuses to run when a versioned pointer already exists, validates both records, compares the complete packed representation (not just the image data URL), publishes an immutable revision only when local/legacy records agree, returns legacy-only data for a later local commit, and never deletes the old object. Regression tests cover these migration preconditions and conflict cases alongside packed-byte hashing, pointer pagination, stale writers, divergent and identical CAS races, upload/download integrity, interrupted retries, orphan safety, local-only/remote-only reconciliation and divergent concurrent edits. These helpers remain separate from active `covers()` reconciliation: the live path still uses legacy object paths and downloads overlapping objects for `assertSameCover()` byte comparison. Legacy migration, baseline advancement through the live sync path and stale-client compatibility are not complete, so the metadata-only fast path remains disabled.


## Additional active-sync race guards

The legacy `covers()` path has two extra protections while the versioned protocol remains inactive:

- A cover upload no longer sends `x-upsert: true`. If another device creates the same legacy object after this device's listing, Storage rejects the duplicate instead of allowing a stale listing to overwrite the newer image. The sync stops and a later pass can compare the copies.
- Remote downloads are staged and validated first, then each target key is re-checked inside the single IndexedDB read/write transaction. If a user adds a local image while the remote download is in flight, the transaction leaves that new local value untouched.

Both race windows have regression tests. They are source-level transaction tests, not live multi-device tests.


## Read-only deployment preflight (22 Dec 2026)

The connected Supabase project was re-inspected without changing schema, policies, storage objects or user data:

- `public.shelf_docs` exists with `user_id uuid`, `path text`, `data jsonb`, and `updated_at timestamptz`; its primary key is `(user_id,path)`.
- Row-level security is enabled. The authenticated `own rows` policy applies `auth.uid() = user_id` to both `USING` and `WITH CHECK`. RLS is not forced.
- The `covers` Storage bucket is private. Read/insert/update policies restrict the first folder segment to the authenticated user's UUID.
- The immutable object layout `<user-id>/<hex-key>/<revision>-<sha256>.bin` is compatible with that first-folder ownership check.
- The `authenticated` database role has SELECT, INSERT and UPDATE privileges needed by pointer operations, but the grant inventory also reports DELETE and TRUNCATE. These are not needed by this client protocol; review least-privilege grants separately before release. No privilege or policy was changed.

This verifies the current shape of the project, not live end-to-end PostgREST CAS behaviour or two-account isolation. Storage bucket file-size and MIME allowlists are currently unset; client-side validation remains necessary.

## Stale-client compatibility gate

The legacy client writes mutable objects at `covers/<user-id>/<hex-key>` (and older rows at `shelf_docs` paths `cover/<key>`). It does not read or update `cover-state/<hex-key>`. Therefore a new client must not simply switch to pointer-only reads/writes while an older client can still edit the legacy object.

Before activating pointer reconciliation, implement and test one explicit rollout contract:

1. **Compatibility bridge:** keep the legacy object readable by older clients. When a new client publishes a pointer-managed revision, define how the corresponding legacy object is kept in sync without allowing a stale listing to overwrite a concurrent update.
2. **Stale-writer detection:** on every pointer-managed sync, compare the legacy compatibility object with the pointer's immutable object. If an older client has changed the legacy object, preserve both versions and stop with an actionable conflict; never silently reset the pointer or overwrite either copy.
3. **Baseline discipline:** persist `coverVersions` only after pointer publication/download, integrity verification, and the required legacy-compatibility check all succeed. A failed local metadata write must be recoverable by an idempotent retry.
4. **Migration discipline:** read the complete pointer set before migration. Migrate only when the pointer is absent and the complete packed local/legacy representations agree. Keep legacy objects; do not delete them as part of migration.
5. **Rollout gate:** do not enable the metadata-only fast path until the bridge and stale-writer tests pass, a two-account/two-device test passes, and all supported clients have a documented compatibility path.

The current code intentionally does **not** call `readCoverStates()`, `migrateLegacyCover()`, or `reconcileVersionedCover()` from active `covers()`. A regression test now protects this inactive boundary. This is deliberate: a partially integrated protocol is more dangerous than the existing slower byte-comparison path.

## Additional migration-orchestration regression coverage

A dedicated test suite now verifies that migration refuses an existing pointer, refuses divergent local/legacy packed fingerprints, permits only matching or one-sided legacy/local inputs, validates image records before fingerprinting, and performs no write when both copies are absent. These are isolated orchestration tests; they do not claim live cloud migration has been completed.


## Reservation and stale-writer enforcement design (investigation, not deployed)

Supabase's current Storage Upload FAQ explicitly documents database triggers on `storage.objects` as the supported way to block uploads and to prevent updates/deletions. It also documents that a standard upload is policy-checked at request start and completion, and that simultaneous upload/delete outcomes depend on which request finalizes last. An Edge Function alone is not a compatibility barrier: older clients call Storage and the Data API directly, so they would bypass a new function unless database-side enforcement also blocks their direct writes.

A candidate bridge is therefore a database-enforced per-cover reservation, using the same transaction-scoped PostgreSQL advisory lock for all legacy write paths:

1. Derive one stable lock key from the authenticated owner UUID and decoded logical cover key. Use the same derivation in every trigger and reservation/publish function. A 64-bit hash collision can cause harmless extra serialization; it must never change the owner/key values used for authorization.
2. Add a narrowly scoped `AFTER INSERT OR UPDATE OR DELETE` constraint trigger on `storage.objects` for only the legacy `covers/<owner-uuid>/<hex-key>` paths, declared `DEFERRABLE INITIALLY DEFERRED`. A BEFORE trigger rejects Supabase Storage's deliberately rolled-back `canUpload()` permission probes and can block TUS session termination before the actual write. The deferred trigger runs at metadata transaction commit, acquires `pg_advisory_xact_lock` for the decoded owner/key, then rejects the write if a reservation marker or versioned pointer exists. Immutable revision paths are outside this legacy-path guard.
3. Add a `BEFORE INSERT OR UPDATE OR DELETE` guard for legacy `public.shelf_docs` rows whose path is `cover/<key>`. These are direct authenticated PostgREST writes, not Storage permission probes, so a BEFORE trigger is appropriate. It must use the same logical lock key and must not interfere with `cover-state/<hex-key>` pointer rows or reservation records.
4. A reservation RPC acquires the same transaction lock before inserting a per-user `cover-migration/<hex-key>` marker. If an older write already holds the lock, reservation waits for that transaction to finish; it then reserves the key and the migration reads the completed legacy value. If reservation wins first, the older write waits and then sees the marker and is rejected. This closes the check-then-write race that a plain `SELECT EXISTS` trigger would leave open.
5. While the marker is active, the new client reads and fingerprints the legacy object, compares it with local bytes, uploads and verifies the immutable object, and publishes the pointer through a transaction that checks the reservation token and expected pointer revision. The final transaction publishes the pointer and clears the marker atomically. Any legacy Storage or legacy-row write after reservation is rejected.
6. A failed or interrupted migration must leave the marker in a recoverable, fail-closed state. A lease may allow a later authenticated client to take over an expired reservation under the same lock, but expiry must not automatically make legacy writes permissible. Recovery must verify the current pointer and legacy object before resuming or releasing the marker.

This design remains a **candidate, not a production migration**. The core mechanism has now passed a disposable Supabase CLI/Docker integration: actual Storage INSERT/UPDATE/DELETE and TUS finalization/termination, the `shelf_docs` PostgREST trigger, pointer publication, hex-key decoding, lock identity, and existing timestamp-trigger coexistence. The PostgreSQL concurrency harness also passes both lock orders. Still open are the hosted project's exact Storage release/managed-schema compatibility, interrupted-reservation recovery/takeover, and the full client rollout contract. Do not probe these behaviours by installing triggers in production.

### Important limitation and fallback

The lock only works if every legacy write path participates. The Storage trigger and the `shelf_docs` trigger must both take the same lock. A marker written without that shared lock is not race-safe. A trigger that checks only whether a pointer exists is also insufficient: an old write can race between the migration's read and pointer publication. A new Edge Function does not solve this by itself because it cannot intercept already-deployed clients' direct API calls.

The local Supabase stack has now proven the core trigger behaviour. The exact Storage image tag is now matched to the hosted project's observed appVersion; hosted configuration equivalence and managed-schema/declarative-trigger lifecycle compatibility remain unproven. If those remaining hosted gates cannot be proven without a paid branch, do not deploy this bridge. Keep the current byte-comparison sync active and choose a controlled all-clients-upgraded rollout only after a reliable server-side way to retire/block legacy writes has been established. Do not rely on users voluntarily updating every device as the sole protection for cloud data.

### Evidence and test boundary

Supabase Upload FAQ: https://supabase.com/docs/guides/storage/uploads/faq

The FAQ documents triggers on `storage.objects` for blocking uploads and updates/deletions, and describes upload policy-check timing and concurrent upload/delete finalization. It does not document this project's advisory-lock protocol. The local integration now validates the candidate lock/marker mechanism against the CLI Storage service; the hosted service/version and managed-schema gates remain open.

Completed integration coverage: both PostgreSQL lock orders for Storage-like and `shelf_docs`-like writes; real local Storage INSERT/UPDATE/DELETE; legacy `shelf_docs` INSERT/UPDATE/DELETE; standard and TUS uploads; TUS failure cleanup/termination; atomic pointer publication/marker release; same-key account isolation during reservation and after pointer publication; pointer re-reservation refusal; hex-key decoding; and existing `shelf_touch` coexistence. The test-only recovery state machine also proves that active leases cannot be taken over early, lease expiry alone does not unblock either legacy write channel, exactly one of two concurrent takeover attempts wins, stale tokens cannot publish, writes remain blocked during takeover, and the replacement token can publish the pointer and release the marker atomically. Remaining recovery work: lease renewal, interrupted migration resume/retry with an idempotent immutable upload, and safe orphan cleanup. The local CLI service now uses the same Storage image tag observed in hosted logs, but hosted configuration/managed-schema compatibility and old-client rollout remain open.


## PostgreSQL snapshot visibility requirement (22 Dec 2026)

The advisory-lock bridge has an additional PostgreSQL correctness condition. Under the default READ COMMITTED isolation level, a statement sees rows committed before that statement began. A legacy write statement can therefore begin before a reservation commits, wait for the advisory lock inside its trigger, and still risk checking the reservation table using an older snapshot if the trigger's lock and marker check share that snapshot.

The proposed trigger and reservation functions must therefore be explicitly declared VOLATILE, and lock acquisition and marker/pointer inspection must be separate SQL statements inside the function:

1. Execute PERFORM pg_advisory_xact_lock(...) as one statement.
2. In a subsequent statement, query the reservation marker and versioned pointer.
3. Reject the legacy write if either is present.

PostgreSQL documents that VOLATILE functions obtain a fresh snapshot at the start of each query they execute; STABLE and IMMUTABLE functions use the calling query's snapshot. Do not combine lock acquisition and the marker lookup into one SQL expression, and do not mark these functions STABLE or IMMUTABLE.

This is a required implementation constraint. The disposable PostgreSQL 16 GitHub Actions harness now reproduces the difficult ordering in both directions: a legacy write statement begins, blocks while acquiring the lock, the reservation commits its marker, and the resumed trigger sees that marker and rejects the write; the reverse lock order also passes. The separate local Supabase Storage API suite confirms the same deferred guard is reached through the real local Storage and TUS HTTP paths. Hosted Storage-version and managed-schema compatibility remain separate gates.

References:
- PostgreSQL function volatility and fresh snapshots: https://www.postgresql.org/docs/current/xfunc-volatility.html
- PostgreSQL trigger data visibility: https://www.postgresql.org/docs/current/trigger-datachanges.html
- PostgreSQL READ COMMITTED snapshots: https://www.postgresql.org/docs/current/transaction-iso.html


## Disposable PostgreSQL integration result (22 Dec 2026)

A GitHub Actions job ran the reservation harness against a fresh PostgreSQL 16 service database. The real database tests passed for both lock orders on both legacy write channels: a blocked stale write sees the committed marker and is rejected; a legacy write that obtains the lock first commits before reservation proceeds. The run also verified INSERT/UPDATE/DELETE guards, same-key isolation across two owners, fail-closed committed markers, and pointer publication/marker removal rollback and commit behaviour.

This validates the PostgreSQL advisory-lock and VOLATILE fresh-snapshot mechanics in controlled tables. It does not validate Supabase's managed storage.objects trigger support, Storage service transaction boundaries, Storage service execution role, Supabase RLS/auth identity, or standard/resumable upload integration. Those remain mandatory gates before any production bridge. No Supabase project was changed.

CI run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51159492403 (run 676; PostgreSQL 16 integration job passed).


## Supabase Storage trigger and execution-context findings (22 Dec 2026)

### Documented trigger support

The current Supabase Storage Upload FAQ explicitly recommends a database trigger on `storage.objects` that raises an error to block uploads, and says similar triggers can prevent updates and deletions. It also documents standard-upload policy checks at start and completion, and resumable-upload checks on each POST/PATCH/DELETE and at completion:
https://supabase.com/docs/guides/storage/uploads/faq

This confirms that a server-side `storage.objects` trigger is a documented mechanism for enforcing the legacy-write barrier. It does not mean the Storage schema or metadata rows should be modified directly. Supabase's Storage schema guide says to treat its records as read-only and use the Storage API for object operations:
https://supabase.com/docs/guides/storage/schema/design

### Critical execution-context distinction

Inspection of the current public Supabase Storage implementation (source commit `e946eafc99cf568564a363997cdd8a87d705d49d`) found:

- `src/storage/uploader.ts`: `completeUpload()` opens the metadata finalization transaction through `db.asSuperUser().withTransaction(...)`, performs a caller-policy check through `db.asCaller()`, then writes object metadata through `db.upsertObject(...)`.
- `src/http/routes/tus/lifecycle.ts`: resumable upload completion calls the same `Uploader.completeUpload()` path.
- `src/test/jwt-role.test.ts`: the Storage implementation tests that the superuser connection uses the configured service role and that RLS is inactive for that role.
- `src/config.ts`: the default configured database service role is `service_role`.

Source references:
- https://github.com/supabase/storage/blob/e946eafc99cf568564a363997cdd8a87d705d49d/src/storage/uploader.ts
- https://github.com/supabase/storage/blob/e946eafc99cf568564a363997cdd8a87d705d49d/src/http/routes/tus/lifecycle.ts
- https://github.com/supabase/storage/blob/e946eafc99cf568564a363997cdd8a87d705d/src/test/jwt-role.test.ts
- https://github.com/supabase/storage/blob/e946eafc99cf568564a363997cdd8a87d705d/src/config.ts

Therefore a Storage metadata trigger must not rely on `auth.uid()` to identify the original uploader. In this project's live database, `service_role` has `BYPASSRLS`; the `storage.objects` metadata write is not running with the original authenticated user's JWT subject. The trigger should derive the owner and logical cover key from the `covers` object's path (the existing Storage RLS policies constrain the first folder segment to `auth.uid()` during caller authorization). It should fail closed for malformed paths and verify any available owner metadata agrees with the path.

By contrast, writes to `public.shelf_docs` run under the authenticated caller context. Its guard can use the row's `user_id` and the caller-scoped RLS policy on the reservation table.

### Live project, read-only observations

The connected project was inspected without writes:

- PostgreSQL is `17.12.0.010`.
- `storage.objects` is owned by `supabase_storage_admin`; the `postgres` role currently has the table's `TRIGGER` privilege.
- `service_role` has `BYPASSRLS` and the observed table trigger privilege.
- Existing `storage.objects` triggers are `protect_objects_delete` (statement-level BEFORE DELETE, calling `storage.protect_delete()`) and `update_objects_updated_at` (row-level BEFORE UPDATE). Existing `public.shelf_docs` has `shelf_touch` (row-level BEFORE UPDATE, setting `updated_at`). The read-only inventory found no other non-internal triggers on these two tables.
- The existing `covers` INSERT and UPDATE policies constrain `storage.foldername(name)[1]` to the authenticated user's ID.
- The existing `protect_delete()` trigger requires the Storage API's `storage.allow_delete_query` transaction setting. Supabase Storage source at commit `e946eafc99cf568564a363997cdd8a87d705d49d`, `src/internal/database/postgres/scope.ts`, sets this flag to true for each Storage request scope. The valid local Storage DELETE tests returned PostgreSQL `P0001` from the candidate guard, proving the existing direct-delete protection did not pre-empt the API request.
- The candidate Storage guard is an additional row-level AFTER constraint trigger, deferred until commit; it does not replace the statement-level delete guard or the row-level updated-at trigger. The candidate `shelf_docs` guard is named `manhwa_shelf_docs_cover_reservation_guard`, which sorts before `shelf_touch`; it returns NEW for allowed writes so the existing timestamp trigger still runs. The local fixture mirrors `shelf_touch` and verifies an unreserved update advances `updated_at`.

### Trigger and reservation implementation constraints

1. Keep reservation and pointer tables in a non-managed schema, preferably a private schema. Enable RLS; authenticated clients may create/read only their own reservation rows through the intended RPC and policies.
2. Grant the Storage service role only the schema usage and SELECT access it needs to inspect reservation/pointer rows. The trigger function should remain SECURITY INVOKER; do not introduce a SECURITY DEFINER bypass merely to make the lookup work.
3. Put the trigger function outside the managed `storage` schema and pin its `search_path`. Supabase's current `pg-delta` documentation says custom triggers on managed tables are captured when their trigger function lives outside the managed schema; confirm the project's actual diff engine before preparing the migration:
https://supabase.com/docs/guides/local-development/declarative-database-schemas
4. For Storage INSERT, lock and check the NEW path identity. For DELETE, lock and check OLD. For UPDATE/move/rename, lock both OLD and NEW owner/key identities in deterministic order, then check both; this prevents moving an object out of or into a reserved legacy path.
5. Keep advisory-lock acquisition and marker/pointer reads as separate SQL statements in explicitly VOLATILE trigger/RPC functions, as required by the PostgreSQL snapshot-visibility finding above.
6. The local Storage API integration confirms that failed TUS metadata finalization is rejected with PostgreSQL `P0001`, the unfinished upload is cleaned up (subsequent HEAD returns 404), and an unfinished TUS session can still be terminated while a reservation exists. This is local-build evidence only; hosted Storage-version compatibility remains open.

### Role-context regression harness

Added `tests/postgres/cover-storage-role-context.sql` and `tests/postgres/cover-storage-role-context.integration.sh`. The disposable PostgreSQL 16 harness models the two relevant execution contexts:

- Storage metadata trigger executes as `service_role`, with no authenticated JWT subject, but can inspect reservation rows using its narrowly granted SELECT privilege and RLS bypass.
- `shelf_docs` trigger executes as `authenticated`, retains the user's JWT subject, and can see only that user's reservation rows through RLS.
- Same logical key under another user remains independent.
- The test fixtures use SECURITY INVOKER trigger functions and separate VOLATILE lock/check statements.

The harness passed in GitHub Actions run 51161883525. The existing PostgreSQL lock-order suite also passed, and the JavaScript cloud-sync suite passed 267/267 tests.

**Scope limit:** this role/RLS harness is a PostgreSQL simulation. A separate disposable Supabase CLI/Docker integration now exercises the actual local Storage HTTP service, TUS endpoints and legacy `shelf_docs` PostgREST writes. This validates the local service build only, not the hosted project's exact Storage build or managed-schema policy. No paid Supabase branch was created, and no production Supabase object, schema, policy, trigger, bucket or data was changed.


## Deferred Storage guard and TUS permission-probe finding (22 Dec 2026)

A first local Storage API attempt with a BEFORE trigger exposed an important interaction: Supabase Storage calls `Uploader.canUpload()` before accepting a write, and that function uses `Database.testPermission()`. The latter deliberately rolls back its permission-probe transaction. TUS calls the same upload check on incoming POST/PATCH/DELETE requests, including before terminating an unfinished session. A BEFORE trigger therefore rejects the permission probe itself, preventing the request from reaching the actual Storage operation.

The local fixture now uses an AFTER constraint trigger declared `DEFERRABLE INITIALLY DEFERRED`. The guard runs at transaction commit, not during a permission probe that is deliberately rolled back. The real metadata write still reaches the deferred trigger, acquires the same transaction-scoped advisory lock, and checks the reservation/pointer state before commit. This preserves the serialization design while allowing the Storage permission probe and TUS termination flow to proceed.

The relevant public Storage source paths inspected at commit `e946eafc99cf568564a363997cdd8a87d705d49d` are:
- `src/storage/database/pg.ts`: `testPermission()` wraps the probe in a transaction and deliberately throws a rollback sentinel.
- `src/storage/uploader.ts`: `authorizeUpload()` uses that permission-probe wrapper.
- `src/http/routes/tus/lifecycle.ts`: `onIncomingRequest()` calls `canUpload()` for TUS requests other than OPTIONS/HEAD; finalization calls `completeUpload()` and attempts cleanup if metadata publication fails.
- The TUS DELETE handler invokes `onIncomingRequest()` before removing the unfinished upload session.

A disposable local Supabase CLI stack then passed the actual Storage HTTP API integration test (GitHub Actions run 51165692005): standard INSERT, UPDATE/upsert and DELETE are rejected for reserved paths; original bytes survive blocked mutations; TUS sessions created both before and after reservation cannot publish the legacy object; failed TUS finalization is cleaned up; and an unfinished TUS session can still be terminated while its cover key is reserved. The PostgreSQL lock-order and role-context suites and the JavaScript cloud-sync suite also passed in that run.

This is stronger evidence than the PostgreSQL simulation because it exercises the local Supabase Auth, PostgREST, Storage and TUS services. It is still not proof that the hosted project's exact Storage build and managed-schema policy behave identically. The fixture is not a production migration. The current live project remains unchanged, and active `covers()` sync must remain on the legacy path until the hosted-version comparison, pointer guard, `shelf_docs` guard, recovery/takeover protocol, and full rollout gate are complete.

CI run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51165692005


## Expanded local Supabase API coverage (22 Dec 2026)

The local Storage integration was expanded beyond the initial reservation-only test. Its disposable schema models reservation markers separately and stores published pointers at the app's actual `public.shelf_docs` path `cover-state/<hex-key>`, alongside legacy `cover/<key>` rows. Storage object names use the app's hex-encoded UTF-8 key; the Storage guard decodes that segment before looking up the original logical key and acquiring the shared lock. Through the actual local HTTP APIs it verifies:

- Storage INSERT, UPDATE/upsert and DELETE are blocked while a reservation exists.
- The same Storage operations remain blocked after pointer publication atomically clears the reservation.
- Storage DELETE requests reach the actual delete route, are rejected with PostgreSQL `P0001`, and leave existing image bytes unchanged; blocked upserts also preserve original bytes.
- The `shelf_docs` fixture mirrors the existing `shelf_touch` timestamp trigger. An unreserved update still advances `updated_at`, while the guard blocks reserved/published-pointer writes without changing the saved document.
- Pointer publication clears the reservation atomically, prevents a second reservation for the same owner/key, and remains isolated by owner: another account can use the same logical key.
- Legacy `shelf_docs` INSERT, UPDATE/upsert and DELETE are blocked by the authenticated PostgREST trigger while reserved and after pointer publication.
- A second authenticated account can use the same logical key independently through both Storage and `shelf_docs`.
- TUS sessions created after reservation and before reservation cannot publish a stale legacy object; failed completion is cleaned up, and unfinished sessions can be terminated.
- The local fixture's service-role pointer publication writes the pointer and removes the marker in one transaction under the shared advisory lock.

The expanded suite, including the real `cover-state/<hex-key>` pointer path and the Storage-key decoding/lock identity, passed in GitHub Actions run 51171489013. The PostgreSQL 16 lock-order and role-context jobs and the JavaScript cloud-sync regression suite passed in the same workflow run.

This closes the local HTTP integration gate for the candidate mechanism. The initial run used Storage API v1.112.4; the later exact-build run pins Storage API v1.112.1-node-26.15.1, matching the hosted project's observed appVersion, and uses PostgreSQL 17.12.0.009. This closes the image-tag comparison, but not hosted configuration equivalence or custom-trigger/declarative-schema lifecycle compatibility. The candidate SQL remains test-only, the active cover sync remains legacy, and no hosted Supabase change is authorised or applied.

CI run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51171489013


## Reservation lease and takeover state machine (local test only)

The second disposable migration, `tests/supabase-storage-integration/cover-migration-recovery.sql`, adds a reservation UUID token, a bounded lease expiry and an attempt counter to the local marker table. This is deliberately separate from the base trigger fixture so the recovery model can be exercised without touching the hosted project.

- A reservation returns a token to the authenticated owner. The trigger checks for marker-row existence, not whether its lease is expired. **Expiry alone never re-enables legacy writes.**
- A takeover requires the same owner/key lock, the expected current token and an expired lease. It rotates the token and extends the lease while leaving the marker in place.
- Two concurrent takeover requests using the same expired token serialize on the advisory lock; exactly one obtains the replacement token. The other sees the rotated token and returns no token.
- Pointer publication requires the current token. A stale worker token cannot publish. The successful publication inserts the real `cover-state/<hex-key>` row and deletes the marker in the same transaction.
- The local API test verifies that legacy Storage and `shelf_docs` writes remain blocked both after expiry and during takeover, and that the replacement token can complete publication.

GitHub Actions run 51173119001 passed this state-machine test together with the PostgreSQL concurrency/role-context harness, the local Storage/PostgREST/TUS API integration, and 267/267 JavaScript regression tests.

This is a **test-only model**, not a production migration or finished worker implementation. The five-minute lease is only a deterministic fixture value. Production work still needs lease renewal, idempotent interrupted-upload resume, immutable-object orphan cleanup, hosted Storage-version/managed-schema compatibility, and the stale-client rollout gate. The test-only expiry RPC is created only inside the disposable local database and is not to be deployed.


## Hosted privilege and trigger-coexistence preflight (22 Dec 2026)

A read-only catalog check against the hosted project was completed after the local API suite passed. The live database is PostgreSQL 17.12. The postgres role has the TRIGGER privilege on storage.objects and CREATE on public, while it does not have CREATE on the managed storage schema. PostgreSQL documents that creating a trigger requires TRIGGER on the table and EXECUTE on its trigger function; schema CREATE is not listed as a requirement. Therefore, the lack of CREATE on storage is not itself a blocker if the candidate trigger function is created in public. This is a privilege preflight only: no trigger or function was created on the hosted project.

The same read-only inventory found these existing non-internal triggers:

- storage.objects: protect_objects_delete (statement-level BEFORE DELETE) and update_objects_updated_at (row-level BEFORE UPDATE), owned by the Storage-managed table owner supabase_storage_admin.
- public.shelf_docs: shelf_touch (row-level BEFORE UPDATE).

The candidate guards are designed as additive triggers and do not replace or alter these. Local Storage HTTP tests have already shown a valid Storage DELETE reaches the deferred row guard and is rejected with PostgreSQL P0001, while the existing object bytes remain intact. The local shelf_docs fixture also verifies the existing timestamp-trigger behaviour is preserved.

Supabase's current Upload FAQ explicitly documents triggers on storage.objects as the supported way to block uploads and says similar triggers can prevent updates and deletions. PostgreSQL's CREATE TRIGGER documentation describes deferred constraint triggers as AFTER ROW triggers whose checks can run at transaction end. References: [Supabase Upload FAQ](https://supabase.com/docs/guides/storage/uploads/faq), [PostgreSQL CREATE TRIGGER](https://www.postgresql.org/docs/current/sql-createtrigger.html), and [PostgreSQL privileges](https://www.postgresql.org/docs/current/ddl-priv.html).

**Gate assessment:** the documented trigger mechanism and live table privilege make the bridge technically plausible; the local Supabase HTTP integration validates the relevant request paths. The exact hosted Storage image tag is now matched and exercised locally, and a disposable pg-delta probe confirms that the pinned CLI captures a custom trigger on storage.objects when its function lives in public. Still outstanding are hosted configuration equivalence, a restore/reapply procedure for custom managed-schema triggers, production-grade worker resume/idempotency, immutable-object cleanup, and a controlled old-client retirement plan. Do not install the trigger or change active sync based on this preflight. The active cover sync remains legacy, and the hosted project remains unchanged.

The latest development-branch validation is [GitHub Actions run 51183025456](https://github.com/remiuko/Manhwa-tracker/actions/runs/51183025456): all three jobs passed, including 273/273 JavaScript tests, PostgreSQL concurrency/role-context checks, local Supabase Storage/PostgREST/TUS HTTP integration against the exact hosted Storage image tag v1.112.1-node-26.15.1, and the pg-delta managed-trigger capture probe. The run includes the corrected hex-encoded Storage-key to logical-key lock mapping and TUS-standard 410 Gone cleanup handling.


## Exact hosted Storage build replay (22 Dec 2026)

Read-only inspection of the hosted project's storage_logs found appVersion 1.112.1-node-26.15.1 (latest observed log at 14:37 UTC). The Supabase CLI 3.7.0 local integration now writes that exact version to supabase/.temp/storage-version before starting the disposable stack, and asserts that the running image is public.ecr.aws/supabase/storage-api:v1.112.1-node-26.15.1. The CI log confirms that exact image was pulled and used. The full Storage/PostgREST/TUS suite passed on it in run 51179231952.

The exact-version run exposed a TUS response difference: after a failed guarded completion, Storage 1.112.1 reports HEAD 410 Gone rather than 404 Not Found for the invalidated upload URL. This is permitted by the TUS protocol: a removed resource may return 404 or 410, and the termination extension specifies either response for subsequent requests. The test now accepts only 404 or 410 and additionally asserts that the response has no Upload-Offset header; it separately confirms no Storage object was published. See [TUS protocol HEAD](https://tus.io/protocols/resumable-upload/1-0-x) and [TUS termination](https://github.com/tus/tus-resumable-upload-protocol/blob/main/protocol.md).

**Updated gate:** exact Storage image-tag parity and the CLI's managed-schema trigger capture are now demonstrated locally. Supabase's documented platform-to-self-hosted restore process does not include user-added triggers on managed storage tables, so disaster recovery must explicitly reapply the versioned trigger migration (or a separately maintained trigger dump). Still open: hosted environment/configuration equivalence, production worker lease renewal and interrupted-upload resume/idempotency, immutable orphan cleanup, and a safe stale-client retirement/rollout. No hosted trigger or function has been installed, no production data or bucket was changed, and active cover sync remains on the legacy path.


## Additional interrupted-transfer safeguards (22 Dec 2026)

The active legacy cover-listing path now validates the complete local IndexedDB key snapshot before any Storage listing or transfer. It rejects malformed prefixes, empty or duplicate logical identities, invalid UTF-8 round-trips and overlong keys, while filtering only the generated _th600/_th900 thumbnail suffixes. This prevents malformed local keys from being used to construct cloud object paths.

Two recovery tests were added:

- If Storage commits an immutable upload but the response is lost, the uploader reads the object back, fingerprints it, and treats the matching object as already present. A retry reuses the same immutable path and fingerprint rather than creating a duplicate.
- If a multi-cover download is interrupted part-way through, the whole batch remains staged and no IndexedDB read-write transaction starts. Existing local covers remain untouched.

These safeguards, exact hosted Storage image integration, and pg-delta trigger-capture probe passed together in run 51183025456: 273/273 JavaScript tests, PostgreSQL concurrency/role-context tests, and the local Storage/PostgREST/TUS API suite against v1.112.1-node-26.15.1. They do not activate the versioned pointer path; active cover sync remains legacy byte-comparison sync.


## Managed-schema migration and restore evidence (22 Dec 2026)

Supabase's current CLI workflow documentation states that pg-delta captures custom triggers on managed tables such as storage.objects when the trigger function is in a user-owned schema such as public. The local CI probe verifies this on the pinned Supabase CLI 3.7.0: it creates one disposable function in public and a trigger on storage.objects, then requires the generated diff to contain both. This passed in run 51183025456.

Supabase's Storage Upload FAQ also documents database triggers on storage.objects as the supported way to block uploads and similar triggers to block updates/deletions. The platform restore guide adds an important disaster-recovery caveat: user-added triggers on managed storage tables are not included in that restore export and must be restored separately. The production migration/DR checklist must therefore reapply the versioned trigger migration after a platform restore. References: [Storage Upload FAQ](https://supabase.com/docs/guides/storage/uploads/faq), [CLI workflow and managed-schema customisations](https://supabase.com/docs/guides/local-development/cli-workflows), and [platform restore guide](https://supabase.com/docs/guides/self-hosting/restore-from-platform).

This closes the local migration-capture question, not the production rollout gate. The probe is disposable and local; it does not install a trigger, change the live schema, or prove the hosted project's configuration equivalence.
