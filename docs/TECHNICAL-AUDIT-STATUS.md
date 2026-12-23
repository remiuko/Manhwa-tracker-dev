# Manhwa Shelf technical audit status

**Branch:** `feature/performance-architecture-v1-16`  
**Release status:** Development-only; not approved for merge or deployment.

This status combines the December 2026 audit findings with the v1.16 fixes and their remaining validation requirements. Source-level tests are evidence of guarded code paths, not proof of live browser or multi-device behaviour.

## Addressed or guarded on the v1.16 branch

### Performance and rendering
- Presentation-only library redraws skip Insights/statistics aggregation and Showcase refresh work.
- Fuse search index, parsed genres and title averages are cached with invalidation based on the underlying data.
- Thumbnail encoding uses asynchronous `canvas.toBlob()` where available, retaining a fallback.
- Cover reconciliation uses Set membership for large local/cloud key collections.
- Cloud cover-key enumeration now excludes only the generated `_th600` and `_th900` thumbnail suffixes. Legitimate cover identities containing `_th` elsewhere are retained for sync; a regression test covers both generated suffixes and ordinary names.
- CSV export builds Blob parts instead of an additional joined export string.
- Title-editor image imports use one batch persistence operation.

### Image and storage integrity
- Cover replacement invalidates derived thumbnails and guards against stale asynchronous thumbnail writes.
- Local cover batches roll back in-memory state when durable persistence fails.
- Cloud image batches wait for all started uploads to settle before reporting failure; successful partial uploads can still leave orphaned objects.
- Local image-store parsing rejects malformed top-level structures and non-string records.
- Corrupt local library and image-store strings are preserved for raw recovery export; local writes are paused rather than overwriting the original data.
- Cloud same-key image reconciliation compares local and cloud contents and stops on divergence before image uploads or local IndexedDB changes.
- Cloud Storage listing keys and downloaded image records are validated before reconciliation.
- IndexedDB key/value snapshots use one readonly transaction.
- Failed cloud library writes retry the same deep snapshot up to three times; this is not a durable offline queue.

### Image revision/fingerprint groundwork
- Added SHA-256 fingerprint generation over the exact packed Storage Blob, strict revision metadata validation and a conservative reconciliation planner.
- Added canonical per-account immutable object paths, strict cover-state pointer validation and expected-revision transition planning.
- Added a conditional PostgREST pointer writer using observed `updated_at` and expected revision filters; zero-row CAS and concurrent first-insert cases re-read the winner and fail closed.
- Added immutable Storage upload/read-back verification. A retry can reuse an existing object only after its bytes match the fingerprint; divergent or corrupted objects are rejected.
- Added complete paginated pointer reads and a per-cover orchestration helper: upload immutable bytes before pointer publication; download only after fingerprint verification; leave failed-CAS uploads as recoverable orphans rather than deleting or overwriting a winner.
- Pointer CAS checks the observed revision, fingerprint and `updated_at`; stale writers, concurrent first inserts, same-revision tampering and regressed pointers fail closed.
- Identical concurrent edits and retries now converge idempotently when the re-read pointer proves the exact same fingerprint at a newer revision; divergent winners still fail closed.
- Local `coverVersions` metadata is validated fail-closed and preserved through ordinary library sync updates. It is not yet advanced by active cover reconciliation.
- Legacy cover uploads no longer use Storage upsert, so a stale listing cannot overwrite a same-key object uploaded concurrently. Staged downloads re-check IndexedDB inside the write transaction and only fill keys that remain absent.
- Regression tests cover pointer pagination, stale writers, CAS races, immutable upload/download verification, interrupted retries, orphan safety and divergent concurrent edits.
- A dedicated migration-orchestration suite tests the prepared legacy migration helper and protects the inactive boundary: active `covers()` must not call pointer reads, migration or versioned reconciliation until the stale-client compatibility gate is satisfied.
- A one-time legacy migration helper now refuses existing pointers, compares complete packed local/legacy records, publishes only after equality is proven and retains the legacy object. It is prepared but not called by active sync.
- The new protocol helpers remain isolated from active cover sync. The live path still uses legacy object paths and byte-comparison guards; migration orchestration, live baseline advancement, stale-client compatibility and real two-device verification remain open.

### Cloud deletion and restore
- Account ownership/adoption guards, tombstones, versioned title states, conditional writes and single-title restore safeguards are implemented on the v1.15/v1.16 development branches.
- Complete paginated reads and malformed baselines fail closed.
- Legacy and new title-state records are reconciled conservatively.

### UI and accessibility
- Added `docs/UI-DESIGN-SYSTEM-INVENTORY.md`, mapping all 11 stylesheet layers, cascade order, palette tokens, 11 named light/dark theme presets plus Custom, runtime theme overrides, contrast tokens, responsive breakpoints and viewport variables. It records a safe workflow for future visual changes.
- The navigation prototype, viewport matrix and accessibility baselines are documented in `docs/UI-UX-REFINEMENT-PLAN.md`; no full visual redesign or CSS consolidation has started.
- Current navigation markup selectors are used for wide layout, focus and reduced-motion rules.
- A standalone navigation preview exists; it is not connected to production markup.
- A standalone library-overview preview now demonstrates the navigation, summary, Showcase, folder tabs, filters, sorting, grid/list view and responsive title cards. Its interactions use sample data only; no production assets or account data are loaded.
- Settings now moves focus into its modeless dialog, closes on Escape and restores focus to its opener when still present; source-level tests cover these keyboard behaviours.
- Floating windows use visual-viewport offsets and reflow on resize/scroll, preserve preferred geometry during temporary viewport constraints, and share a recency-ordered stacking system.
- Resize grip target is reduced to 18px to reduce overlap with footer actions.
- Regression tests cover pinch exclusions, drag suppression, viewport reflow and stacking; executable geometry tests exercise visual-viewport offsets, clamping and very small viewport constraints.
- Popup event-coordination tests cover backdrop-only dismissal, touch keyboard suppression, visual-viewport variables, Settings Escape propagation and novel-search event ownership.

### Offline application shell
- Essential shell assets must cache successfully before a new service worker calls `skipWaiting()`; optional images and CDN libraries use best-effort caching.
- Tests verify every numbered JS/CSS asset is listed in the shell.
- Cache version is bumped to `shelf-v37` for the v1.16 application asset changes.

## Remaining risks and release blockers

1. **Real-device UI validation:** iPad Safari checks remain outstanding for keyboard interaction, rotation, drag/tap, pinch, two-finger scrolling, resize/footer hit targets, navigation overflow, VoiceOver and reduced motion.
2. **Real cloud isolation and concurrency:** a second authenticated account and a second device are needed to validate account isolation, offline edits, concurrent title changes, delete/restore and reconnect behaviour. Current automated tests use isolated fixtures, not production accounts.
3. **Image conflict resolution:** The active `covers()` path still uses legacy object keys and byte-compares overlapping images on each sync; it does not yet call the new versioned reconciliation helper or persist an acknowledged pointer baseline. The isolated immutable-object + per-user pointer protocol has unit-tested upload, download, pagination, CAS, conflict and orphan-recovery helpers. The new migration-orchestration tests cover the prepared migration helper, but active-path integration, old-client compatibility and real two-device verification remain release blockers. A read-only 22 Dec Supabase preflight confirmed the existing `(user_id,path)` key, owner RLS policy and private per-user Storage policies; it also surfaced authenticated DELETE/TRUNCATE grants for separate least-privilege review. No schema or policy changes were made. No fast path is enabled.
4. **Cross-table atomicity:** tombstone/title-state writes and the library row are not one database transaction. A narrow race can require a later sync pass to converge.
5. **Partial cloud image writes:** a failed multi-image upload can leave successfully uploaded but unreferenced objects. Automatic deletion remains unsafe without a complete reference audit across titles, backups and devices.
6. **Offline durability:** after all bounded cloud write retries fail, unsynced in-memory changes are not held in a durable offline queue. Export before reload when warned.
7. **Raw recovery limits:** raw exports preserve data only if the browser can still read it. They are preservation copies, not automatic repair files. Validate the export flow on iPad before release.
8. **Legacy clients:** older clients do not understand versioned title-state records. All devices need a compatible client before relying on the new restore protocol.
9. **Supabase configuration:** leaked-password protection remains disabled in Auth settings from the previous read-only audit. No production setting or schema change has been made.

## Evidence and release gate

The latest source/test milestone has **273 automated tests passing with zero failures** at development snapshot `3b0124c02b35f462b97d7effcdb98578f74b0f08` ([run 51183025456](https://github.com/remiuko/Manhwa-tracker/actions/runs/51183025456)). That run also passed the PostgreSQL concurrency/role-context jobs, the expanded local Supabase Storage/PostgREST/TUS integration against the exact hosted Storage image tag, and the pg-delta managed-trigger capture probe. The dated clean-review branch and legacy review alias are being kept byte-for-byte aligned with the development tree; their own CI runs are tracked separately. Earlier review snapshot run 51156150182 passed 259/259 before this additional integration work.

Use `RELEASE-CHECKLIST.md` before any release. A passing CI run does not authorise merging, deployment, production database changes or Supabase policy changes. Those actions require explicit user approval.


## Review-branch history hygiene

The development branch has a long commit history relative to `main`, with a net diff of **51 changed files** and **86 tracked files** in its complete snapshot. The clean review branch, `feature/v1-16-clean-review-2026-12-22`, retains a shorter, review-friendly history rather than inheriting the development branch's long history. Complete recursive Git-tree comparison confirms all 86 tracked files match the development branch byte-for-byte. The older `feature/v1-16-clean-review-base` has also been aligned to the same 85-file tree and is retained as a legacy alias; the dated clean-review branch is the active review target. All three feature branches are for review and CI only; they are not a merge or deployment. `main` and the live site remain untouched.


### Cover migration reservation investigation (22 Dec 2026)
- Source inspection confirmed the active legacy uploader sends standard Storage POST requests without an upsert header; it does not overwrite an existing legacy object through that code path. The current source also retains the pointer protocol as inactive.
- Supabase's current Upload FAQ documents database triggers on `storage.objects` as a mechanism to block uploads and updates/deletions. A candidate compatibility bridge is documented in `COVER-REVISION-PROTOCOL.md`: shared per-cover transaction advisory locks, a durable reservation marker, guards for both legacy Storage objects and legacy `shelf_docs` rows, and atomic pointer publication/marker release.
- The bridge remains a candidate design, not a production migration. PostgreSQL lock ordering and the local Supabase Storage/PostgREST execution paths have since been exercised in disposable CI environments. The hosted project's exact Storage image tag has now been matched and exercised locally. Hosted configuration/managed-schema lifecycle compatibility, lease renewal, full interrupted-migration resume/idempotent upload, orphan cleanup and old-client retirement are still unverified. No production trigger, function, policy, bucket setting or data was changed.
- Do not treat the local fixture as authorisation to activate versioned migration. Keep the current byte-comparison sync until the hosted compatibility and rollout gates are satisfied.


- **Additional concurrency-model check:** added tests/cover-reservation-model.test.js with eight deterministic tests for both lock orders, fail-closed interrupted reservations, account isolation, both legacy write channels and atomic pointer/marker transition. These tests validate the abstract protocol model only; they do not emulate PostgreSQL MVCC, Supabase Storage triggers, RLS execution identity or resumable uploads.
- **New PostgreSQL correctness gate:** trigger and reservation functions must be explicitly VOLATILE and acquire the advisory transaction lock in one statement before checking marker/pointer state in a subsequent statement. This is necessary because a READ COMMITTED statement can retain its start-of-statement snapshot while waiting on a lock; a volatile function's separate SQL statements obtain fresh snapshots. The blocked-write-after-reservation ordering must be tested against real PostgreSQL before the bridge can be considered viable. See COVER-REVISION-PROTOCOL.md for the exact requirement and PostgreSQL references.


- **PostgreSQL integration validation:** added a disposable PostgreSQL 16 GitHub Actions service job and concurrency harness. Run 676 passed both lock orders across Storage-like and shelf_docs-like legacy tables, the VOLATILE fresh-snapshot visibility check, INSERT/UPDATE/DELETE guards, account-key isolation, interrupted-marker fail-closed behaviour and atomic pointer/marker publication rollback/commit. This is genuine PostgreSQL validation, but not Supabase Storage integration evidence: managed storage.objects trigger support, service transaction boundaries, service execution identity, RLS/auth context and resumable uploads remain unverified. No production Supabase changes were made. See COVER-REVISION-PROTOCOL.md.


- **Supabase Storage execution-context investigation (22 Dec 2026):** Supabase's Upload FAQ explicitly documents `storage.objects` triggers as a supported write-blocking mechanism. Current Storage source shows metadata finalization (including TUS completion) occurs through a service-role transaction after a separate caller-policy check. Consequently, a Storage trigger must derive owner/key from the object path rather than depend on `auth.uid()`; the service role bypasses RLS and does not carry the original caller subject. The live project's `covers` RLS policies already constrain the first path folder to the authenticated user's ID. Live read-only inspection also confirmed the `postgres` role has TRIGGER privilege on `storage.objects` and identified the managed triggers that must be preserved.
- **Additional PostgreSQL role-context tests:** added `tests/postgres/cover-storage-role-context.sql` and `tests/postgres/cover-storage-role-context.integration.sh`. They simulate Storage metadata writes as `service_role` (no caller subject, RLS bypass), decoding the hex-encoded Storage key to the original logical key, and `shelf_docs` writes as `authenticated` (caller subject and own-row RLS). The updated harness passed in GitHub Actions run 51173119001. Existing lock-order integration tests passed too; JavaScript cloud-sync tests passed 267/267.
- **Remaining gate after role-context tests:** the PostgreSQL simulation alone did not exercise the Storage HTTP service. That gap was subsequently closed at the local-build level by the disposable Supabase CLI/Docker integration in run 51173119001, including Storage, TUS, the actual `cover-state/<hex-key>` pointer path, legacy `shelf_docs` paths, hex-to-logical-key lock mapping, coexistence with the existing `shelf_touch` timestamp trigger, pointer re-reservation rejection, and cross-account pointer isolation. Exact Storage image-tag parity is now demonstrated; hosted configuration and managed-schema lifecycle compatibility remain separate release blockers. No paid branch or production Supabase changes were made. See `COVER-REVISION-PROTOCOL.md`.

- **Local Supabase Storage/PostgREST HTTP integration passed:** a disposable Supabase CLI/Docker stack exercises Storage INSERT, UPDATE/upsert and DELETE, plus legacy `shelf_docs` INSERT/UPDATE/DELETE through PostgREST. Reservation markers and published pointers both block stale writes; existing object bytes and document rows survive blocked mutations; same-key operations remain isolated by account. TUS uploads opened before and after reservation cannot publish stale objects, failed completion is cleaned up, and unfinished sessions can be terminated. The published pointer uses the app's actual `shelf_docs` path `cover-state/<hex-key>`. Expanded run 51173119001 passed all three CI jobs, including valid Storage DELETE requests rejected by the guard, the `shelf_touch` timestamp check, pointer re-reservation/account-isolation checks, local Supabase HTTP integration, and 267/267 JavaScript regression tests.
- **Important trigger-design correction:** a BEFORE trigger also rejects Supabase Storage's deliberately rolled-back `canUpload()` permission probes, which blocks TUS session creation/termination before the real write. The local fixture now uses an AFTER `DEFERRABLE INITIALLY DEFERRED` constraint trigger. Permission-probe transactions roll back without firing it; real metadata writes invoke it at commit and are checked under the shared advisory lock. See the source analysis and limitations in `COVER-REVISION-PROTOCOL.md`.
- **Still not production-ready:** the expanded integration uses the CLI's local Storage build and local `shelf_docs` fixture, not a live trigger installation; the local image tag now matches the hosted project's observed Storage appVersion, but hosted configuration and trigger lifecycle remain unverified. Hosted pointer/shelf_docs trigger lifecycle/configuration compatibility, lease renewal, full interrupted-migration resume/idempotency, orphan cleanup and rollout/client-compatibility gates remain open. Exact Storage image-tag parity is now demonstrated. Keep active cover sync on the legacy path. No paid Supabase branch or production Supabase change was made.

- **Live trigger coexistence review (read-only):** the production `public.shelf_docs` table has the existing `shelf_touch` BEFORE UPDATE trigger; `storage.objects` has `protect_objects_delete` (statement-level BEFORE DELETE) and `update_objects_updated_at` (row-level BEFORE UPDATE). The candidate guards are additive and preserve all three. Supabase Storage source sets `storage.allow_delete_query=true` in its request transaction; the valid local Storage DELETE tests reached the deferred guard and returned PostgreSQL `P0001`, confirming the existing delete-protection trigger did not block Storage API requests. The local fixture mirrors `shelf_touch` and verifies allowed updates still advance `updated_at`. No production trigger was changed.

- **Reservation lease/takeover recovery test:** the local-only second migration adds a UUID reservation token, a bounded lease and an attempt counter. The reservation marker remains present after lease expiry; old Storage and `shelf_docs` writes remain blocked. Two concurrent takeover requests using the same expired token yield exactly one replacement token, stale tokens cannot publish, and the new token atomically publishes the `cover-state/<hex-key>` pointer and removes the marker. Active leases cannot be taken over early. All checks passed in run 51173119001. This is a test fixture, not a production migration; lease renewal, worker resume/idempotency and orphan cleanup remain open.


- **Hosted trigger privilege preflight (read-only, 22 Dec 2026):** live PostgreSQL 17.12 inspection confirms the postgres role has TRIGGER on storage.objects and CREATE on public, although it lacks CREATE on the managed storage schema. PostgreSQL's documented trigger-creation requirements are table TRIGGER plus function EXECUTE, so a candidate function in public is viable from the privilege perspective. Existing live triggers were inventoried and preserved: protect_objects_delete and update_objects_updated_at on storage.objects, plus shelf_touch on public.shelf_docs. This is read-only evidence only; no hosted DDL was executed. Supabase's current Upload FAQ explicitly documents storage.objects triggers as the supported mechanism for blocking uploads, updates and deletes. Exact hosted Storage image-tag parity is now demonstrated by a local run using the observed appVersion; hosted configuration equivalence and managed-schema lifecycle compatibility remain unverified.
- **Latest validated source snapshot:** development run [51183025456](https://github.com/remiuko/Manhwa-tracker/actions/runs/51183025456) passed all three CI jobs: 273/273 JavaScript tests, PostgreSQL lock-order/role-context tests, and local Supabase Storage/PostgREST/TUS HTTP integration using the exact hosted image tag v1.112.1-node-26.15.1. The run includes app-compatible hexadecimal Storage object paths, decoded logical-key lock identity, TUS 404/410 cleanup semantics, and confirmation that pg-delta captures a custom trigger on storage.objects with its function in public. No production Supabase changes, merge, or deployment occurred.


- **Interrupted transfer recovery tests (22 Dec 2026):** local cover keys are now validated before any cloud listing or transfer, rejecting malformed/duplicate/overlong identities while excluding only the two generated thumbnail suffixes. Additional tests verify a lost successful Storage upload response is recovered by reading and fingerprinting the immutable object, and a partial multi-cover download never begins an IndexedDB write transaction. Both protections passed in run 51183025456; active cover sync still uses the legacy object path and byte-comparison protocol.


- **Managed-schema migration capture and restore caveat (22 Dec 2026):** Supabase's CLI workflow docs say pg-delta captures user-added triggers on managed tables when their trigger function lives in a user-owned schema. CI now creates a disposable probe function in public and trigger on storage.objects, then verifies both appear in supabase db diff --use-pg-delta --schema public,storage; this passed in run 51183025456. Supabase's platform restore guide says user-added triggers on managed storage tables are not included in the restore export, so any production deployment must include a documented post-restore migration/reapply step. No hosted DDL was run.
