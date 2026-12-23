# MANHWA SHELF — CLOUD DELETION PROTOCOL DESIGN
Version: v1.15 design checkpoint
Status: DESIGN ONLY — NOT ENABLED IN THE APPLICATION

## 1. CURRENT FAILURE MODE

The current Supabase synchroniser stores the library as one `shelf_docs` row at
`path=library`, with `data.items` containing the title array. Its merge is a
union keyed by `kind + normalised title`; when two copies disagree, the record
with the newer `updated` value wins. A missing record has no representation.
Consequently, a title removed on one device can be copied back from another
device during a later merge.

A tombstone must therefore be durable independently of `data.items`.

## 2. WHY A SIMPLE PATCH IS NOT SAFE

Do not add a `tombstones` property only inside the existing `library` row.
Older deployed clients replace the row's `data` value with `{ items: [...] }`.
They do not know about that property and can erase it on their next write.
They also do not filter deleted records when merging. A client-only patch to the
existing row is therefore not a compatibility boundary.

## 3. PROPOSED COMPATIBLE STORAGE SHAPE

Keep the existing row unchanged:

- `path = library`
- `data = { items: [...] }`

Store each deletion in a separate row in the same `shelf_docs` table:

- `path = deleted/<UTF-8-hex-encoded-existing-title-key>`
- `data = { key: <existing keyOf value>, deletedAt: <epoch-ms>, version: 1 }`

The existing key is the same identity already used by the current merge:

```js
(kind || '') + '|' + String(title || '').trim().toLowerCase()
```

This proposal intentionally reuses the existing identity semantics. It does
not solve the pre-existing limitation that two records with the same kind and
normalised title are treated as one identity by cloud merge.

Older clients query only `path=library` and therefore neither read nor replace
the separate `deleted/...` rows. New clients query the deletion-row prefix and
filter tombstoned identities before merging or writing the library row.

No new SQL table is proposed, but this is conditional on the deployed Supabase
RLS policies allowing the signed-in user to select, insert and delete these
additional `shelf_docs` paths. The source code cannot establish that policy.
It MUST be verified against the real backend before enabling this protocol.

## 4. REQUIRED SYNC ORDER

**A. Account guard**

Check the remembered cloud account ID before reading or changing the local
library, covers, library row or deletion rows. A mismatch pauses sync.

**B. Read phase**

Read the local library, the current `library` row, and all `deleted/...`
rows. Paginate deletion rows. Validate every returned tombstone's shape and
ensure its `key` matches the key encoded in its path.

**C. Bootstrap phase**

Existing v1.14 devices have no deletion baseline. On their first upgraded
sync, do NOT infer deletions from differences between local and remote
arrays. A difference may pre-date the upgrade and cannot safely be
classified. Establish a baseline from the union of the two current copies,
after applying any already-existing tombstones. Explain that only deletions
made after this one-time baseline can be propagated automatically.

**D. Record new local deletions**

Persist newly detected tombstones BEFORE writing a library array that omits
those titles. Use conditional writes/retries so simultaneous devices do not
silently overwrite each other's deletion rows. If a tombstone cannot be
confirmed on the server, stop this sync pass; do not fall back to the old
union merge.

**E. Merge and filter**

Merge ordinary additions/edits using the existing timestamp policy, then
remove every identity with an active tombstone. Re-check tombstones before
committing the resulting `library` row. Keep the existing conditional
`updated_at` write check for the library row.

**F. Save baseline**

Only after the deletion rows and library write have been confirmed, update
local sync metadata with the current identity set and cloud row version.
Failed or interrupted passes must remain retryable and must not advance the
baseline prematurely.

## 5. RESTORE / UNDELETE

A tombstone must not disappear merely because a title with the same key is
imported or re-added. Otherwise an old device could accidentally resurrect it.

The cloud panel needs an explicit Deleted titles / Restore workflow. A restore
must be an intentional user action that:

1. Retrieves the selected deleted title from a recoverable copy or asks the
   user to restore it from a backup/device that still has it.
2. Writes the restored title to the library row using the normal conditional
   update.
3. Removes that title's tombstone only after the library write succeeds.
4. Reports partial failure without pretending the restore completed.

A deleted title's full content should not be copied into a tombstone row. The
current sync document may no longer contain its last version after deletion.
The browser IndexedDB adapter now reads a collection's keys and values
inside one readonly transaction. Previously, separate transactions could
observe different database states if a write happened between them, pairing a
key from one snapshot with a value from another. The single-transaction read
keeps each returned document identity aligned with its stored value.

Single-cover replacement in local storage now removes both derived
thumbnail variants before the same durable cover-store write. If that write
fails, the previous original and both thumbnails are restored in memory; no
second best-effort persistence write is needed to invalidate stale thumbnails.
Cloud replacement retains its separate remote-write then derived-cache
invalidation flow.

Title backup records also validate every referenced cover, gallery and review
image before export. A missing or invalid image now fails the backup rather than
producing a file that appears complete but cannot restore all its references.

Complete JSON backups now include a backward-compatible Showcase sentinel
record. It contains each Showcase item's metadata, original image and display
thumbnail; generated medium/soft derivatives are rebuilt as needed. Import
recognises the sentinel, saves the image keys and Showcase manifest in the same
cover batch, and excludes the sentinel from the title list. Older title-array
backups without this record remain importable and leave the existing Showcase
manifest unchanged. A new backup fails rather than silently omitting a Showcase
image whose required source or thumbnail is missing.

Backup import stages the complete image set before replacing the library.
The importer uses the batch cover writer; local persistence is committed as one
cover-store write and rolls back in-memory changes if that write Cloud cover batches now await every started document write with
Promise.allSettled before returning success or failure. A fast rejection no
longer lets the caller roll back local references while other writes are still
running in the background. This does not make separate Supabase documents
transactional: successful writes from a failed batch can still remain as
unreferenced orphans, but all writes have settled before the caller is told to
retry.

fails. Cloud
cover documents are written independently, so a partial cloud batch can leave
unreferenced image documents, but the library is not replaced unless the whole
batch reports success. These orphan documents are safer than publishing title
references to missing images; automatic orphan deletion remains deferred.

## Backup-import mitigation implemented

JSON backup import now assigns fresh image keys to every imported image before
saving the batch. It rewrites title cover/gallery references, review and draft
attachments, single-title restore image references, and Showcase image/thumbnail
IDs together. This means an imported backup cannot silently replace the bytes
behind an existing cloud object key: the next cloud sync sees the new keys as
new objects and uploads them without overwriting an existing remote key.

The previous objects are intentionally not deleted. They may still be referenced
by another device, an older backup, or another title. Safe orphan collection
requires a separate reference-aware retention design. This mitigation covers
the JSON backup import and single-title restore path; it does not introduce a
general version manifest for every possible image writer.

## Confirmed same-key cover divergence path

The same-key risk is now traced to a concrete caller rather than being only a
hypothesis. The ordinary cover-replacement path in `js/03-library-render.js`
generates a fresh key before calling `putCover`, so that path naturally
creates a new cloud object. However, JSON backup import in
`js/04-import-export.js` preserves the backup's original image keys and passes
those entries to `putCovers`. If an imported image reuses a key already present
in Supabase Storage, `covers()` sees that key in both the local and remote
collections and skips its upload. The imported local bytes can therefore differ
from the cloud bytes under the same key.

A safe fix must either re-key imported images and rewrite every title,
gallery, review and Showcase reference, or introduce a versioned image
manifest with conflict detection. Blind upsert of the old key is not safe for
offline multi-device use. No remote overwrite behaviour has been changed yet.

Cloud cover downloads now stage every missing object in memory and validate
that each record contains image data before writing anything to IndexedDB.
The staged batch is then committed in one read-write transaction. If a
download or validation fails, no subset of that download batch is committed.
This does not solve same-key image version conflicts: the current synchroniser
still identifies cloud objects by key and can skip an updated local image when
that key already exists remotely. That conflict requires per-image version or
content metadata and is tracked separately; blindly uploading all local files
would risk overwriting a newer remote image.

A local library write failure now pauses further local writes instead of
silently allowing later edits to appear saved. The current in-memory library is
retained so it can still be exported, and the warning explicitly advises
against reloading before creating a backup. A successful write remains the only
path that proceeds to the normal redraw. This is a recovery safeguard, not a
guarantee that the in-memory changes survive closing the page.

If the local cover-store JSON is malformed or has an invalid top-level
shape, startup no longer silently treats it as an empty image collection.
The app reports that image saving is paused and blocks local cover writes, so
a later image save cannot overwrite the unreadable original store. This is a
fail-closed recovery state: export any still-readable library data before
attempting manual recovery. It does not reconstruct damaged image bytes.

Storage failures distinguish browser quota exhaustion and blocked storage
permissions where the browser exposes those error names. Persistent-storage
permission is best-effort and does not guarantee future writes will succeed.

Full title JSON backups retain the existing title-array format and include
the cover, gallery and review images needed for individual-title recovery.
Within each title record, the exporter deduplicates image keys across those
roles so a shared image payload is embedded only once. It deliberately does
not deduplicate across different title records: each title must remain
independently restorable from the same backup file.

The app-data backup introduced in v1.14 is not a substitute for the existing
full title-and-image JSON backup. Users should export the full library before
any future migration that changes deletion semantics.

## 6. OLD-CLIENT COMPATIBILITY

**Old client writes library row, deletion row absent:** New client sees no
tombstone and behaves normally.

**New client records deletion, old client later uploads stale title:** Tombstone
remains in its separate row. New client filters the stale title again and
rewrites the library row. The old client may temporarily display the stale title
until it is upgraded; it cannot be made deletion-aware by a server-side
client-only change.

**Old client is the only client used after a deletion:** It cannot honour the
tombstone. The deleted title may remain visible on that old client. Do not
claim full cross-version deletion guarantees.

**New client cannot read/write deletion rows due to RLS/network failure:**
Pause cloud sync before any union merge or library write. Never silently
downgrade to tombstone-unaware sync after deletion support is enabled.

## 7. RETENTION AND GROWTH

Do not automatically purge tombstones in the first release. An old device may
remain offline for months and later upload an old copy. Safe compaction needs
per-device acknowledgement or a server-enforced minimum client protocol
version, neither of which exists in the inspected source. Track tombstone count
and payload size; if limits become material, design a separate acknowledged
compaction protocol rather than deleting markers by age.

## 8. DEPLOYMENT GATE — MUST PASS BEFORE IMPLEMENTATION IS ENABLED

- [ ] Verify Supabase RLS allows the authenticated owner to select
      `path=like.deleted/*` rows.
- [ ] Verify the owner can insert a deletion row and read it back.
- [ ] Verify the owner can delete exactly one selected tombstone for restore.
- [ ] Verify a second account cannot read, alter or delete the first account's
      deletion rows.
- [ ] Verify two devices creating different tombstones concurrently do not
      overwrite each other.
- [ ] Verify an old client updating `path=library` leaves deletion rows intact.
- [ ] Verify the REST API's pagination and conditional-write behaviour for the
      deployed table and its actual indexes/policies.
- [ ] Verify a backup can restore a title before a tombstone is removed.

If any permission test fails, stop. Do not weaken RLS or expose the table to
unauthenticated access as a workaround. The backend owner must make a reviewed
policy/schema change first.

## 9. REGRESSION SCENARIOS REQUIRED FOR THE IMPLEMENTATION MILESTONE

- Local deletion propagates to a second upgraded device.
- Remote deletion propagates to a second upgraded device.
- An old client re-uploads a stale title; upgraded client still suppresses it.
- A new title with a different key is unaffected by an unrelated tombstone.
- Case/whitespace normalisation matches the existing `keyOf` behaviour.
- First upgraded sync bootstraps without inferring historical deletions.
- Failed tombstone insert prevents the library write.
- Failed library write leaves tombstone and baseline in a retryable state.
- Two concurrent deletions are both retained.
- Explicit restore writes the title before removing its tombstone.
- Account switching is blocked before deletion rows or local library are read.
- Corrupt, malformed, mismatched-path and oversized tombstone records fail
  closed without changing the library.

## 10. CURRENT DECISION

Do not ship deletion-sync code in v1.15 yet. The source archive contains the
client implementation but not the deployed Supabase RLS policy definitions or
backend migration/configuration. The separate-row protocol is the least
invasive compatibility design found in the inspected client code, but the RLS
and concurrency gates are unresolved. Until verified, retain the current
behaviour and warn that cross-device deletions are not guaranteed.


## 11. BACKEND PREFLIGHT RESULTS — 2026-12-22

Read-only inspection and temporary SQL transactions were run against the
connected Supabase project. Every probe transaction was rolled back; no
persistent test rows or production schema changes were left behind.

**Passed in the available single-account test context:**

- `shelf_docs` has RLS enabled. Its authenticated `own rows` policy checks
  `auth.uid() = user_id` for both USING and WITH CHECK.
- The current owner could insert a temporary `deleted/...` row, read it back
  by exact path and through a `deleted/%` prefix query, and delete it.
- Two different temporary deletion paths could coexist in the same transaction.
- Updating only the `library` row did not remove a separate deletion row.
- A simulated different JWT subject saw zero rows under the RLS policy.
  This is a useful policy check, but it is not a substitute for testing with a
  second real Supabase Auth account and its valid JWT.
- The table has a composite primary key on `(user_id, path)`, which prevents
  duplicate paths for the same owner while allowing distinct deletion keys.

**Not yet verified:**

- A second real Auth account cannot read, update or delete the first account's
  deletion rows. The project currently contains only one Auth user.
- Actual simultaneous requests from two devices. Sequential inserts of two
  distinct paths passed, but that does not prove concurrent request behaviour.
- Live authenticated REST pagination across multiple pages, including response
  range/count headers and page-boundary behaviour. Supabase's Data REST API is
  PostgREST-backed; the client implementation must still use deterministic
  ordering and verify that every page was retrieved before merging.
- End-to-end conditional-write races and recovery under real network failures.
- A full backup restore using the deployed app.

**Query planning note:** The table currently has 228 rows. PostgreSQL chose a
sequential scan for the deletion-prefix query at this size, which is reasonable
for this small table and is not evidence of a performance defect. Recheck the
plan and latency if tombstone volume grows.

**Separate security finding:** Supabase Security Advisor reports leaked-password
protection disabled. This does not block tombstone storage, but it is a
recommended Auth hardening task for the project owner:
https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

**Decision:** The basic owner RLS CRUD and old-client row-separation checks pass.
Do not enable deletion sync yet. Keep the second-real-account, live REST
pagination, concurrent-device and end-to-end restore tests as release blockers.
Do not weaken RLS to make any test pass.


## 12. CLIENT-SOURCE REVIEW AND REGRESSION HARNESS — 2026-12-22

Review of the current `js/26-cloud-sync.js` found an additional implementation
requirement: the existing `shelf.cloud.meta` stores the account ID, remote
`updated_at`, and a hash of the last synced local array, but it does not store
the set of title identities present at that successful sync.

A hash can detect that the local array changed; it cannot identify which title
identity disappeared. Therefore the deletion-aware client needs a durable
identity baseline (derived with the existing `keyOf` semantics) and a
one-time bootstrap for existing clients. The bootstrap must not classify
pre-upgrade local/remote differences as deletions. The baseline may only be
advanced after the tombstone and library writes have been confirmed.

A Node built-in test harness has been added at
`tests/cloud-sync-regression.test.js`. It loads the actual
`js/26-cloud-sync.js` from the repository, provides a mocked local IndexedDB
adapter and mocked Supabase HTTP responses, and reproduces the current
resurrection behaviour without connecting to the real database.

Run from the repository root with Node.js:

```sh
node --test tests/cloud-sync-regression.test.js
```

At the current checkpoint the harness contains six executable scenarios and
eleven future protocol scenarios marked TODO. The executable scenarios cover the
known resurrection defect, the existing account-mismatch guard, the missing
account-marker gap, conditional library PATCH behaviour, and an empty PATCH
response. These are test definitions, not a claim that the suite has been run
in this environment. The eleven TODO scenarios are not counted as passing tests
and must be converted into executable assertions as the tombstone
implementation is built. This harness is a deterministic logic test;
it does not replace real iPad Safari, two-account, two-device, or REST API
integration testing.

No runtime JavaScript, CSS, HTML, service-worker, or Supabase schema was
changed in this checkpoint.


## 13. ADDITIONAL ACCOUNT-ISOLATION FINDING — 2026-12-22

The current account guard is conditional on `meta?.id` being present:

```js
if(meta?.id && meta.id!==id) { /* pause */ }
if(meta?.id!==id) meta={id};
```

This protects a device that already has a recorded cloud account marker. It
does not prove ownership when the marker is absent or malformed. In that
state, a non-empty local library can proceed into the normal first-sync merge
for whichever account is currently signed in. That may be legitimate first
account setup, but it is also ambiguous after metadata loss, browser storage
clearing, or an older client that never wrote this marker.

Before combining local data with a cloud account, the upgraded client must
distinguish a genuinely new local library from an existing unbound library.
A safe implementation should require an explicit first-account adoption
confirmation when local titles exist but no valid account marker exists; it
must not silently treat missing metadata as proof that the current account
owns those local records. The confirmation must be account-specific and
persisted only after the user accepts. A different account must not inherit
the prior account's local data merely because the marker is missing.

This is a separate guard from tombstones and must have its own regression
tests. No runtime code was changed as part of this finding.


## 14. REGRESSION HARNESS EXPANSION — 2026-12-22

The Node harness now also exercises three behaviours already present in the
current client, independently of the future tombstone implementation:

- An account-ID mismatch stops before the IndexedDB library read and before
the cloud library row is requested; the previous account marker remains.
- A dirty local library uses a conditional PATCH filtered by the exact
updated_at value read earlier and requests a returned representation.
- If that conditional PATCH returns an empty representation (the row changed
between read and write), the sync pass exits without advancing the stored
metadata timestamp or hash. The next sync can retry from the previous
confirmed baseline.

The original stale-title resurrection reproduction remains in place. The
harness also deliberately reproduces the missing-account-marker gap: a
non-empty local library can currently proceed to the signed-in account's
cloud library when no valid prior account marker exists. The new checks are
mock-based test definitions against the current cloud-sync script, not proof
of real Supabase network behaviour. The deletion protocol TODOs, including explicit adoption for missing or malformed
account metadata, remain unimplemented and are not counted as passing tests. The expanded suite must
be run with Node.js in a checkout of this branch before the next code milestone;
no test execution is claimed from the GitHub file-write operation itself.


## 15. AUTOMATED TEST EXECUTION

A GitHub Actions workflow now runs the Node built-in regression harness on
pushes to `feature/cloud-deletion-safety-v1-15` and on pull requests targeting
`main`. It uses Node.js 22 and installs no npm dependencies. This turns the
harness into a repeatable branch-level check rather than relying on a manual
local command. The workflow's actual run result must be checked in the GitHub
Actions tab; creating the workflow does not itself mean the tests passed.
The current test file intentionally contains TODO scenarios, so those will
appear as TODO/not-run rather than passing assertions until implemented.


## 16. MALFORMED ACCOUNT METADATA REGRESSION — 2026-12-22

The mock harness now separately covers a corrupt JSON value in
`shelf.cloud.meta`. The current `get()` helper catches JSON parsing errors
and returns null. The account guard then treats the corrupted marker exactly
like a genuinely new device and proceeds to read the local library and the
signed-in account's cloud library.

This is not a safe default: corruption must not silently erase the account
ownership boundary. The eventual adoption flow should distinguish at least
three states: a valid matching account marker, a valid mismatching marker,
and absent/invalid metadata. The last state must require an explicit,
account-specific adoption decision when local library data already exists.
The test documents the present defect; it does not claim the runtime fix has
been implemented.


## 17. FIRST VERIFIED GITHUB ACTIONS RUN — 2026-12-22

GitHub Actions run 3 executed the cloud-sync regression workflow against
commit `9459cdd91a17b120629a56c1a4df610d0eaeeb59`. The job completed with
`success`; checkout, Node.js 22 setup and the Node test command all completed
successfully.

The harness at that commit contains six executable tests and eleven TODO
protocol scenarios. A successful Node test run means the six executable
assertions passed and the TODO entries were reported as not implemented; it
does not mean the future deletion protocol is tested or that the application
has been fixed. The run is a mock-based regression check, not a live Supabase,
multi-account, multi-device or iPad Safari test.

Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51095111677


## 18. EXPLICIT FIRST-ACCOUNT ADOPTION GUARD — IMPLEMENTED ON DEVELOPMENT BRANCH

The cloud synchroniser now distinguishes a remembered matching account from
an absent or unreadable account marker. If the device has an existing local
title library but no valid owner marker, it pauses before requesting the
remote library row. The signed-in user is shown the account email and an
explicit **Use this account with this device's existing library** action.
Only that action records a pending adoption for the currently signed-in
account and resumes the sync. A pending decision for one account does not
authorise another account. Successful sync metadata clears the pending
decision; sign-out also clears it.

A device with an empty local library can still perform its initial sync
without adoption, and an existing valid marker for a different account
continues to stop sync before the local library read. Local title data is
not changed by the new pause path.

The regression harness now checks missing metadata, malformed JSON metadata,
explicit adoption and the pre-existing mismatch guard. The test run for this
change is tracked separately in GitHub Actions. This is an account-ownership
guard only: it does not yet implement title baselines or deletion tombstones.

Review limitation before release: this is a user-confirmed association of the
current local library with the currently signed-in account. It does not
authenticate the historical provenance of every local record. The user-facing
copy and workflow should be reviewed on iPad Safari before deployment.


## 19. ACCOUNT-ADOPTION TEST EXPANSION

The regression suite now includes nine executable scenarios. In addition to
the earlier cases, it checks that absent account metadata and malformed JSON
metadata both pause before the remote library request, and that an explicit
pending adoption for the currently signed-in account permits the initial
sync. The adoption marker is expected to be cleared only after sync metadata
has been saved successfully.

GitHub Actions run 7 was queued for the test-file update at commit
`c23f8e2bfd3baf92d99722dad9a7aa48618b0d84`. Its final result must be checked
before treating this expanded suite as verified. The runtime source received
a subsequent small panel-refresh correction; the next push will run the
workflow against the complete source state.


## 20. TITLE-IDENTITY BASELINE — IMPLEMENTED ON DEVELOPMENT BRANCH

The synchroniser now persists a sorted, de-duplicated `keys` array inside
`shelf.cloud.meta`. Each entry uses the existing `keyOf` identity rule
(`kind|trimmed-lowercase-title`). The baseline is written only after the
cloud pass has completed and the current local library still matches the
array being committed. A local edit arriving during the pass therefore
prevents the metadata baseline from advancing.

For existing installations whose metadata has no `keys` array, the first
successful upgraded sync establishes a baseline from the merged local and
remote copies. It does not interpret pre-upgrade differences as deletions.
This is intentionally conservative: old differences are retained during
bootstrap; automatic deletion propagation is a later milestone.

The regression harness now includes cases for legacy bootstrap and the
existing identity normalisation/deduplication semantics. The expanded test
workflow must complete successfully before this milestone is considered
verified. This change does not yet write, read, paginate or enforce tombstones,
so it does not yet prevent deletion resurrection.


## 21. IDENTITY-BASELINE CI VERIFICATION

GitHub Actions run 12 completed successfully for the identity-baseline
implementation and its expanded test file. The workflow ran the Node.js 22
cloud-sync regression command and completed the test step successfully.

The suite at this checkpoint has nine executable tests and eleven remaining
TODO protocol scenarios. The nine tests cover the known resurrection
reproduction, account mismatch, missing and malformed account markers,
explicit adoption, conditional PATCH success/conflict behaviour, legacy
baseline bootstrap, and identity normalisation/deduplication.

Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51096178147

This verifies the mocked code paths only. It does not verify tombstone
propagation, live REST pagination, real second-account isolation, simultaneous
devices or iPad Safari.
## 22. PAGINATION DESIGN REVIEW — 2026-12-22

Current Supabase documentation confirms that range-based pagination follows
the query's ordering and can behave unexpectedly without an explicit order.
The JavaScript reference describes zero-based inclusive ranges. For this
client, a plain offset loop is not sufficient as the long-term deletion
protocol: a tombstone inserted before the current offset while pages are being
read can shift later rows and cause a marker to be skipped or duplicated.

The implementation should therefore use deterministic keyset pagination:

1. Filter to the deletion namespace and order by the unique primary-key path
   in ascending order.
2. Request a bounded page (initial target: 500 rows) with an exact count.
3. After each page, validate every returned path and payload, then remember
   the last validated path.
4. Fetch the next page strictly after that path, retaining the deletion
   namespace filter. Use PostgREST's and filter expression so the cursor
   predicate and namespace predicate are both applied.
5. Request Prefer: count=exact and parse Content-Range. Do not assume a
   short page means the scan is complete: the project's maximum-row setting
   may cap a request below its requested limit.
6. Require a valid count/range response and prove that the returned rows
   account for the complete result set after the cursor. If the header is
   missing, malformed, wildcarded, inconsistent with the page, or the cursor
   fails to advance, stop sync before merging or writing the library.
7. A tombstone inserted behind the current cursor during a scan may not be
   observed in that pass. This is safe only because the next sync starts from
   the beginning and must re-read all tombstones before any library merge or
   write. A newly inserted marker ahead of the cursor may be observed in the
   current pass.

This avoids relying on a hard-coded assumption about the server's maximum
rows and reduces offset-shift races. It does not by itself make a multi-request
scan a database snapshot; the mandatory full re-read on the next sync and
the pre-library-write tombstone check remain essential.

The current client helper parses response bodies but discards response
headers. Before implementing this protocol, the HTTP helper must expose
selected response headers (at minimum Content-Range) without changing
existing callers' expected JSON return values. Header parsing and keyset
pagination must have dedicated mock tests for: more than one page, server
page caps below the requested size, empty result sets, concurrent inserts
before/after the cursor, malformed/missing range headers, repeated cursors,
and an incomplete final page.

Supabase documentation consulted:
- Range ordering and zero-based inclusive bounds:
  https://supabase.com/docs/reference/javascript/using-modifiers-range
- Data API and PostgREST overview:
  https://supabase.com/docs/guides/api
- The current changelog was checked on 2026-12-22. No breaking change affecting
  this plain REST/PostgREST pagination design was identified in the latest
  entries. This project uses direct fetch rather than the Supabase JS SDK.

No pagination code has been enabled and no production database settings or
schema have been changed in this review.


## 23. CURRENT V1.15 GATE STATUS — 2026-12-22

Completed on the development branch:
- Account mismatch guard.
- Explicit account adoption for a non-empty local library with absent or
  malformed ownership metadata.
- Persistent title-identity baseline and conservative legacy bootstrap.
- Nine executable mock regression tests; GitHub Actions run 12 completed
  successfully.

Still blocking deletion-sync runtime implementation/release:
- Live REST pagination and response-header verification.
- A second real Supabase Auth account test for read/update/delete isolation.
- Actual simultaneous two-device tombstone writes.
- End-to-end conditional-write and network-failure recovery.
- Full backup/restore validation and iPad Safari testing.

The existing single-account SQL preflight is not equivalent to those missing
integration tests. Do not weaken RLS, create test users, or modify production
schema as a shortcut. Continue with isolated mock tests and protocol review
until the real-account/device tests can be performed safely.
## 24. BACKUP AND RESTORE SOURCE REVIEW — 2026-12-22

Current source review of js/04-import-export.js confirms two distinct backup
formats:

- The full title JSON backup preserves title records and embeds cover data,
  gallery images, review attachments and review-draft attachments. It keeps
  the existing title-array JSON format for compatibility.
- The separate app-data backup stores an allowlisted set of preferences and
  custom data. It intentionally excludes cloud sessions and sync-account
  metadata. Restoring it does not modify the title library, covers or cloud
  sign-in.

The full title JSON import currently stages a complete replacement list and
the user applies it with the Replace list action. It does not provide a
single-title restore/merge action. The Comix import path has a merge flow,
but it is not a safe substitute for restoring an exact title record from a
full backup because it uses Comix-specific matching and update semantics.

Therefore the future tombstone restore workflow needs a dedicated, reviewed
single-title recovery path. It should parse and validate the selected backup
record, restore its associated cover/gallery/review image assets, merge it
with the current library using the existing identity and normalisation rules,
and show a preview of any identity collision before committing. Only after
the library write is confirmed may the matching tombstone be removed.

Required failure behaviour:
- Invalid or incomplete backup records leave the library and tombstone
  untouched.
- Asset restoration failure must be reported; do not silently claim a full
  restore when images or review attachments are missing.
- A failed library write must leave the tombstone in place.
- A successful library write followed by a failed tombstone removal is a
  recoverable partial state: the restored title remains protected from
  accidental deletion, and the UI must report that cleanup is pending.
- The operation must never clear unrelated tombstones or replace the whole
  library as a side effect of restoring one title.

No restore UI or runtime behaviour has been changed in this review. This
source inspection advances the restore milestone's design and acceptance
criteria; it does not count as a tested restore implementation.
## 25. LOCAL DELETION-ROUTE REVIEW — 2026-12-22

Source review found the main direct library-removal paths in the current
branch:

- js/03-library-render.js: deleting the currently edited title with
  list.splice(), followed by save().
- js/03-library-render.js: bulk deletion of selected titles with
  list.splice(), followed by save().
- js/04-import-export.js: applying a full JSON/CSV backup or Comix import
  replaces the list and calls save().
- js/04-import-export.js: demo cleanup filters demo records from the list
  and calls save().

The app's common save() path in js/02-storage-sync.js persists the changed
library to the local storage adapter (or queues the cloud-backed write where
that adapter is active). This supports deriving deletion candidates from the
previously confirmed identity baseline versus the current local identity set,
rather than adding tombstone hooks to every individual delete button/import
route. It also means import replacement must be treated as a potentially
large batch of deletions and must not partially advance the baseline.

Identity-based comparison will also treat a title rename or kind change as
the old identity disappearing and a new identity appearing. That follows the
existing keyOf identity model; a future rename-preservation feature would need
an explicit identity migration rule rather than guessing from similar titles.

This review covered the identified direct mutation sites in the inspected
files, not every possible external script or browser storage mutation. The
regression suite should include single delete, bulk delete, full-list import
replacement, and rename/kind-change cases once tombstone recording is
implemented. No delete handlers or runtime code were changed in this review.
## 26. PAGINATION PRIMITIVES ADDED — 2026-12-22

The development branch now contains isolated pagination primitives in
js/26-cloud-sync.js:

- The HTTP helper can capture the response status and Content-Range header
  without changing its existing JSON return value for other callers.
- Exact Content-Range parsing accepts ordinary zero-based pages and the
  explicit empty-set response */0. Missing, wildcard totals, non-zero starts,
  and inconsistent ranges fail closed.
- Tombstone row validation checks the deleted/<hex> path, UTF-8 hex
  round-trip, matching payload key, version 1 and a finite non-negative
  deletedAt timestamp.
- The keyset pager orders by path, advances strictly after the last validated
  path, rejects duplicate/non-advancing rows, validates page length against
  the exact remaining count, and continues when the server caps pages below
  the requested limit.
- The REST reader requests Prefer: count=exact, orders by path ascending,
  filters the deletion namespace, and uses a strict greater-than cursor.
- A test-only hook is installed only when the isolated harness explicitly
  supplies window.__SHELF_TEST__; ordinary app sessions do not expose it.

The regression harness now includes eight additional executable pagination
tests, covering header parsing, multiple pages, lower server page caps, empty
results, inserts before/after a cursor, malformed/incomplete ranges, duplicate
or malformed rows, and the actual REST request/header contract.

Important limitation: readTombstones is not yet called by sync(). These
primitives do not create tombstones, filter library items, or alter live sync
behaviour. The existing resurrection regression remains deliberately present
until the complete record-before-library-write protocol is implemented.

Verification status at this commit: source and test files were committed to
the development branch. The GitHub Actions run lookup has not yet returned a
run for the latest commits, and a local clone/test run could not be performed
because the execution environment could not resolve github.com. Do not mark
these new tests as passed until a successful workflow result is observed.
No production database or live main-branch changes were made.
## 27. REGRESSION RUN 26 FAILURE AND CORRECTIONS — 2026-12-22

GitHub Actions run 26 (commit 625bd89b5f1693942481b2c9ef2182fa86ff5cd6)
executed 28 tests: 13 passed, 4 failed, and 11 remained TODO. The four
failures were in the new pagination tests, not in the pre-existing nine
account/baseline tests:

- Two assertions compared arrays created in the VM realm with host-realm
  arrays using deepStrictEqual. The assertions now compare JSON-normalised
  values instead.
- The empty-result test did not await the asynchronous pagination function.
- The concurrent-insert test incorrectly reported the first page as the
  complete two-row result set. Its Content-Range now reports three matching
  rows, so the pager must fetch the next page.

These corrections were committed in
7f3a254dc56dda69764dda31dd0e53c27f640559. The workflow lookup for that exact
commit had not returned a run at the time this section was written. Do not
mark the pagination suite as passing until a later successful Actions run
confirms it.
## 28. CONFLICT-SAFE TOMBSTONE CREATION PRIMITIVE — 2026-12-22

js/26-cloud-sync.js now includes writeTombstone(key, token), currently
exposed only to the isolated test harness and not called by normal sync:

- It derives the stable deleted/<hex identity> path and creates a version-1
  payload with a deletion timestamp.
- It uses PostgREST on_conflict=user_id,path with
  Prefer: resolution=ignore-duplicates,return=representation. The existing
  composite primary key makes concurrent writes for the same account/path
  idempotent without replacing the first deletion timestamp.
- If the insert returns a representation, the returned row is validated.
- If another device already inserted the row, the helper reads the exact path
  back and validates it. It never treats an empty insert response alone as
  proof that the tombstone exists.
- If read-back is missing or malformed, the operation fails closed.

Three mock tests were added for a new insert, a concurrent duplicate that
preserves the first timestamp, and an unconfirmed insert. These are isolated
mock tests only; the live REST write has not been attempted. The helper is
not wired into sync and therefore cannot yet alter library deletion or merge
behaviour.

Regression status: the prior Actions run 30 still reported three test failures
in VM-realm assertion comparisons. Those assertions have since been corrected
in commit b921bfcd508d80e8fd18abe54d19e07593eeffcf. The next successful
Actions run is required before counting the new pagination and write-helper
tests as verified. No live Supabase writes, schema changes, or main-branch
changes have been made.
## 29. PAGINATION AND WRITE-PRIMITIVE TESTS VERIFIED — 2026-12-22

GitHub Actions run 31 completed successfully against commit
b921bfcd508d80e8fd18abe54d19e07593eeffcf. The suite reported 31 tests:
20 passed, 0 failed, and 11 TODO protocol scenarios.

The passing set includes the pagination header/parser, multi-page traversal,
short server pages, empty results, cursor insertion behaviour, malformed and
incomplete responses, REST request headers, conflict-safe tombstone insert,
concurrent duplicate read-back, and failure when an insert cannot be
confirmed. The earlier four pagination-test failures were corrected and
re-run successfully.

GitHub Actions run 32 also completed successfully against the following
documentation-only commit 0cbc8c587b2c908666306c389c8110bd5fd14f0d.

This verifies the mock primitives, not live Supabase pagination/writes,
multi-device concurrency, second-account isolation, or end-to-end sync. The
11 TODO cases remain release blockers. The tombstone writer and reader are
still not called by normal sync; no deletion protection has been enabled in
the live site.
## 30. TOMBSTONE IDENTITY FILTER — 2026-12-22

Added a pure filterTombstones(items, tombstones) helper to js/26-cloud-sync.js.
It removes items whose existing kind/title key exactly matches a validated
tombstone, preserves the order and object references of retained items, and
does not mutate the source list. Same-title records of a different kind are
not removed. Missing lists are handled as empty; malformed marker keys are
ignored by the pure helper, while the REST reader continues to reject
malformed persisted tombstone rows before they can reach sync.

Two mock tests cover exact identity matching, same-title/different-kind
retention, input immutability and malformed helper inputs. These tests have
been committed, but a fresh Actions run for the latest filter-helper commit
is still required before marking them verified. The helper is not yet wired
into sync.
## 31. TOMBSTONE FLOW INTEGRATED INTO SYNC — 2026-12-22

js/26-cloud-sync.js now calls the tombstone primitives during normal sync on
the development branch. The sequence is:

1. Confirm the signed-in account ownership/adoption guard.
2. Read the local library and compare it with the last confirmed identity
   baseline (`meta.keys`).
3. For each baseline identity absent from the current local array, write and
   validate its deterministic tombstone before reading/merging the cloud
   library.
4. Read and validate the complete tombstone set using exact-count keyset
   pagination. Any malformed or incomplete page aborts the sync before the
   cloud library row is read or written.
5. Merge local and remote copies using the existing timestamp rule, then
   filter every matching tombstoned identity.
6. Immediately before a required library write, re-read the tombstones and
   filter again. Update the library with the existing conditional
   `updated_at` predicate; an empty representation is treated as a conflict
   and leaves the prior baseline unchanged.
7. Apply a pulled/filtered result locally only if the local library has not
   changed during the pass. Advance the identity baseline only after the
   final local-state check.

A legacy metadata record without `keys` does not infer deletions during its
first upgraded sync. This avoids converting pre-upgrade differences into
mass deletion markers. A missing/unavailable local library is also not
interpreted as an empty list: deletion comparison is skipped and a null
local state cannot be written back as an empty cloud library. This safeguard
was added after reviewing the new orchestration path.

GitHub Actions run 43 completed successfully against commit
36564338e2179e606f7dedfbdeeff55114984d93: 36 tests, 25 passed, 0 failed,
11 TODO. This verifies the integrated mock sequence, including local
deletion -> marker write -> remote filtering, existing-marker cleanup,
fail-closed malformed pagination, and unavailable-local protection.

Additional tests for an unconfirmed tombstone insert and a conditional
library-write conflict were committed afterward in
d3f7708e69a8ea1128671f70c50288e8e204093c. Their Actions result is pending.

Important remaining limitation: this is not a transactional snapshot across
the tombstone table and library row. A marker can be inserted by another
device after this device's final read. The conditional library write and
next full tombstone scan provide retry/eventual convergence, but simultaneous
device behaviour still requires real integration testing before release.
Do not describe this as fully verified multi-device deletion safety.

No production Supabase rows/schema, main branch, or live deployment have
been modified.
## 32. MILESTONE 3 CHECKPOINT AND REMAINING RELEASE GATES — 2026-12-22

Current verified state on the development branch:
- Deletion candidates are derived from the last confirmed `meta.keys` array
  and current local identities. A legacy device without a keys baseline
  does not infer deletions on its first upgraded sync.
- Tombstones are written idempotently and validated/read back before the
  cloud library is accessed.
- Full tombstone retrieval uses strict keyset pagination and exact response
  metadata. Any incomplete/malformed result aborts the pass.
- Tombstones filter both local and remote copies. A second full scan is made
  immediately before a required library write.
- The library update remains conditional on the previously read updated_at.
  An empty representation leaves the previous baseline unchanged.
- Local application and baseline advancement are guarded against concurrent
  local edits. A missing local library is not treated as an empty list.

GitHub Actions run 44: 38 tests, 27 passed, 0 failed, 11 TODO. The test suite
covers deletion marker ordering, stale-copy removal, malformed pagination,
missing local storage, unconfirmed marker failure, and conditional-write
recovery. Run URL:
https://github.com/remiuko/Manhwa-tracker/actions/runs/51099344634

Milestone 3 is implemented and mock-tested, but not release-complete. The
remaining major gates are:
1. Validate actual PostgREST `like`/`and` filter behaviour, Content-Range
   headers, and conflict-ignore read-back against the connected project.
2. Test two devices concurrently, including a marker committed between the
   final scan and conditional library write. This protocol is not a
   cross-table transaction; eventual convergence must be demonstrated.
3. Test a second real Auth account for RLS isolation. The connected project
   currently has only one Auth user; do not create another without approval.
4. Implement the explicit single-title restore path, including backup assets
   and tombstone removal only after the title write succeeds.
5. Complete backup/restore, iPad Safari and full regression testing before
   packaging and requesting approval to merge/deploy.

Production Supabase data/schema and `main` remain untouched. The new
runtime sequence is present only on this feature branch; do not deploy it
until the above gates have been completed.
## 33. INTER-SCAN CONCURRENCY REGRESSION — 2026-12-22

The regression harness now simulates another device committing a deletion
marker after the first tombstone scan but before this device's conditional
library write. The test requires the second full scan to discover the marker
and verifies that both the cloud library and local library exclude the
deleted title while preserving an unrelated remote addition and a local
edit.

GitHub Actions run 48 completed successfully for commit
e66f5e71accacb13a2b1904985d0832b14128000: 39 tests, 28 passed, 0 failed,
11 TODO. This is a deterministic mock race test, not a live two-device
Supabase test. It covers a marker arriving between scans; it does not remove
the documented race window after the final scan and before the conditional
write. That window relies on the other device's conditional-write retry or a
subsequent full sync for convergence.
## 34. NETWORK-FAILURE RETRY AND MOCK SUITE CHECKPOINT — 2026-12-22

The harness now simulates a connection reset after a deletion marker has been
successfully persisted but before the conditional library update completes.
It verifies that the first attempt leaves the prior identity baseline and
cloud library unchanged, while retaining the durable marker. A subsequent
sync reads that marker, filters the stale title, updates the cloud and local
copies, and advances the baseline.

The mock PostgREST implementation was also tightened: an insert for an
already-existing `(user_id,path)` now returns an empty representation,
forcing the production read-back path to confirm the original marker rather
than returning a fabricated successful insert.

GitHub Actions run 51 completed successfully against commit
1c863c36e52e4acf8cb44ed85a054aac63a18574: 40 tests, 29 passed, 0 failed,
11 TODO. This includes the inter-scan concurrent-marker test and the
network-failure/retry test. Run URL:
https://github.com/remiuko/Manhwa-tracker/actions/runs/51099832023

Milestone 3's tombstone sequence is now mock-tested for normal deletion,
stale-copy filtering, pre-write concurrent markers, marker-write failure,
conditional-write conflict, and network retry. Live PostgREST and real
two-device validation remain outstanding.
## 35. TWO-DEVICE CONDITIONAL-WRITE SIMULATION — 2026-12-22

The test harness now runs two isolated cloud-sync clients concurrently against
one shared mock backend. Both clients start from the same library version and
both delete the same baseline title. The shared unique `(user_id,path)` key
allows only one tombstone row; the second client's ignore-duplicate insert
must read back the existing marker. Both clients then attempt a conditional
library update using the same prior `updated_at` value. Exactly one update
wins; the other receives an empty representation and retains its old sync
baseline. A retry by the losing client observes the durable marker and
advances safely without reintroducing the deleted title.

GitHub Actions run 55 completed successfully against commit
6cf97100420a2afb691512510efef5b24cd8c172: 42 tests, 31 passed, 0 failed,
11 TODO. This is a deterministic two-client simulation, not a real Supabase
test with two authenticated browser sessions. It verifies the intended
conflict/retry algorithm against the mocked PostgREST contract only.
Run URL:
https://github.com/remiuko/Manhwa-tracker/actions/runs/51100433730

Milestone 4 has advanced from design into executable concurrent-client
regression coverage. Real two-device, real-account and live REST tests remain
release gates.
## 36. POST-SCAN INSERT AND NEXT-PASS CONVERGENCE — 2026-12-22

A second concurrency test now models the unavoidable case where another
device commits a tombstone after this device's final pre-write scan. The
current pass may write the stale title because the marker did not exist at
the time of its last read. The test then runs a fresh full sync and verifies
that the durable marker removes the title from both cloud and local copies.
This makes the limitation explicit and demonstrates retry convergence; it
does not claim a cross-table transaction or zero-duration resurrection.

GitHub Actions run 53 passed this scenario as part of the 41-test suite
(30 passed, 0 failed, 11 TODO). Run:
https://github.com/remiuko/Manhwa-tracker/actions/runs/51100079641

Current latest test checkpoint: run 55, 42 tests, 31 passed, 0 failed,
11 TODO. The two-client shared-backend simulation also confirms that
simultaneous conditional updates cannot both win from the same old library
version and that the losing client can retry from the retained baseline.

These checks materially strengthen the mock concurrency evidence. They do
not replace live Supabase REST validation, two authenticated devices, a real
second account/RLS isolation test, or iPad Safari testing.
## 37. RESTORE ORDERING HAZARD — DESIGN GATE BEFORE IMPLEMENTATION

Further review of the integrated filter sequence identifies an ordering issue
that the initial restore notes in section 24 did not fully account for:

- Writing a restored title to the library while its deletion tombstone remains
  active is unsafe: another sync can read the tombstone and filter the restored
  title back out before the restore action removes the marker.
- Removing the tombstone first is also unsafe as a simple implementation:
  another device can merge an old copy into the library before the backup
  record has been successfully restored.

Therefore the restore operation must not be implemented as only
`write-library-then-delete-tombstone` or `delete-tombstone-then-write-library`.
The protocol needs a versioned restore state/intent that all updated clients
understand, with explicit retry behaviour if the restore is interrupted. The
state must distinguish an intentional user restore from an ordinary stale
copy, and must not depend on clock timestamps alone. The exact payload and
asset strategy must be reviewed before runtime code is added.

Decision: keep the existing tombstone active and do not expose a single-title
restore action until the restore-state protocol has its own regression cases
for two devices, interrupted restore, missing assets, conditional-write
conflict and retry. This is a newly identified Milestone 5 design gate; no
restore runtime code or UI has been changed.
## 38. REGRESSION TODO RECONCILIATION AND MULTIPLE DELETIONS — 2026-12-22

The regression file previously retained eleven TODO placeholders even after
later executable tests had covered most of those scenarios. This made the
test summary look as though account adoption, bootstrap, ordinary deletion,
remote tombstone filtering, malformed marker handling, pagination, and
account-mismatch ordering were still untested. The redundant placeholders
have now been removed; their executable tests remain in place.

A new test covers two different baseline identities deleted in the same sync.
It requires both deterministic tombstone rows to be persisted before the
single conditional library update, and verifies that neither title remains
in the resulting cloud library. This closes the distinct-deletion batch case
that was not explicitly asserted by the previous single-title deletion test.

Three intentional TODO gates remain:
- Versioned, multi-device restore intent and retry behaviour. This remains
  blocked by the restore ordering hazard in section 37; no unsafe restore
  implementation is being substituted.
- Compatibility with an old client that only updates the shared library row
  and does not understand separate tombstone rows. This needs an explicit
  compatibility strategy or a supported-client upgrade boundary.
- Any further test work must be counted only after a successful Actions run.

The new regression change is on the development branch only. Its workflow
result is pending; do not update verified test totals until CI completes.
No production Supabase data/schema, main branch, or live deployment changed.

## 39. DAMAGED IDENTITY BASELINE FAILS CLOSED — 2026-12-22

A further source review found that the sync path treated any non-array
`meta.keys` value as though the device were simply running a legacy version.
That is safe only when the field is genuinely absent. If the field exists but
has been corrupted, silently falling back to legacy bootstrap can miss a
local deletion and later write a library without a corresponding durable
tombstone.

The runtime now distinguishes those cases:
- No `keys` property: treat as a legacy baseline and bootstrap without
  inferring historic deletions, preserving the original upgrade safeguard.
- Present, valid `keys` array: require non-empty string identities in strict
  sorted/unique order, matching the format produced by the baseline writer.
- Present but malformed/non-canonical `keys`: pause before any tombstone or
  cloud-library request. Keep the local library and metadata untouched and
  ask the user to recover a valid backup before resuming sync.

Two regression cases were added for a non-array baseline and an unsorted
baseline. A separate multiple-deletion regression now verifies that two
different deleted identities both receive durable markers before one shared
library update.

These changes are on the feature branch only. CI results are pending; test
counts must not be updated until the corresponding Actions run completes.
No production database, main branch, or live deployment has changed.

## 40. DAMAGED-BASELINE AND MULTIPLE-DELETION REGRESSIONS VERIFIED — 2026-12-22

GitHub Actions run 64 completed successfully against commit
2a426284f633890c8d1729b33502ce95faf35fdf.

The suite now reports 37 tests: 34 passed, 0 failed, and 3 intentional TODO
gates. The passing additions verify:
- Two distinct deleted identities both receive durable tombstones before the
  shared library row is updated.
- A present but non-array identity baseline stops sync before any Supabase
  REST request and preserves local data and the damaged metadata.
- A present but unsorted/non-canonical baseline also stops before cloud access.

Runs 61–63 exposed a test-fixture issue after the new canonical-baseline guard
was introduced: three pre-existing concurrency fixtures supplied identity
keys in an order that the production baseline writer does not generate.
Those fixtures were corrected to match the sorted identity format, and run 64
passed. The guard itself remains in place.

Run 64:
https://github.com/remiuko/Manhwa-tracker/actions/runs/51101680114

The three remaining TODO gates are versioned multi-device restore intent,
old-client compatibility with separate tombstones, and release/integration
validation. The feature branch remains unmerged; production Supabase,
main, and the live site remain unchanged.

## 41. LEGACY-CLIENT COMPATIBILITY REVIEW — 2026-12-22

The current deployed `main` version of `js/26-cloud-sync.js` was reviewed
against the feature-branch protocol.

Confirmed from the legacy source:
- It reads and writes only the `path=library` row for title data.
- Its library update is a conditional PATCH of that row.
- It contains no DELETE request for `shelf_docs` rows and no operation that
  replaces or truncates the table.
- It does not know about the separate `deleted/<hex identity>` rows.

Therefore an old client cannot erase the separate tombstone rows through its
current sync implementation. However, its union merge can reintroduce a
stale title into the shared library row if an old tab/device syncs after a
deletion. A feature-branch client will read the still-present tombstone and
filter that title out again on its next successful sync.

This is eventual cleanup, not strict cross-version prevention. While an old
client remains active, a deleted title may temporarily reappear in cloud or
on that old device. Before treating deletion protection as fully active in a
release, the deployment plan must account for already-open old tabs and
stale service-worker clients (for example, require a reload/reopen before
testing deletion safety). A server-side compatibility guard would require
separate schema/trigger design and explicit approval before production use.

The compatibility TODO is therefore narrowed: marker-row survival is
supported by the inspected legacy code; temporary resurrection by an old
client remains a known limitation. No code or production data was changed
for this review.

## 42. VERSIONED PER-TITLE STATE — RESTORE PROTOCOL PROPOSAL

The restore ordering hazard is best handled by making one small per-title
state record authoritative, rather than trying to coordinate a library-row
write and tombstone deletion as two independent operations.

### Record shape

Keep the existing `library` row and legacy `deleted/<hex>` markers for
compatibility. Introduce one deterministic row per title:

- `path = state/<UTF-8-hex-encoded-title-key>`
- `data = { key, version, state, item? }`
- `version` is a positive integer incremented only by a successful
  compare-and-swap update.
- `state` is either `deleted` or `restored`.
- A `restored` record carries the restored title JSON (not image bytes).
  Referenced cover, gallery and review images must be uploaded and verified
  before the restored state is published.

The state row is the current decision for that identity. A state row takes
precedence over a legacy `deleted/<hex>` marker. If no state row exists, a
legacy deletion marker continues to mean deleted. This permits gradual
adoption without asking old clients to understand the new path.

### Compare-and-swap rules

Every successful sync stores the version observed for each relevant title in
its local metadata (for example, a `states` map alongside `keys`).

- When a device notices a local deletion, it may publish `deleted` only if
  the current state version still equals the version that device last
  confirmed. It then increments the version using a conditional PATCH against
  the row's `updated_at` and validates the returned row.
- If the version has advanced since that device's baseline, the device is
  stale. It must not overwrite the newer decision with a deletion inferred
  from its old local copy; it refreshes from the current state and library.
- An explicit restore reads the current state version, uploads and verifies
  all referenced assets, then conditionally publishes `restored` at the next
  version with the title payload. A concurrent state change makes the
  conditional update fail; the restore remains pending for a fresh read and
  user retry rather than silently winning.
- If a device loses connectivity after publishing the restore state but before
  updating the shared library row, the next sync can reconstruct the title
  from the durable `item` payload and finish the library update. It does not
  need to guess whether the tombstone should be removed.
- If a stale device later reconnects with the title absent locally, its older
  recorded version prevents it from turning the newer restored state back
  into a deletion. A deliberate later deletion is allowed only after that
  device has synced and confirmed the restored version.

### Sync precedence

For each identity, resolve the effective state before merging:

1. A valid `state/<hex>` row wins over a legacy deletion marker.
2. `state=deleted` filters the identity from local and remote library copies.
3. `state=restored` contributes its durable title payload to the merge and
   does not filter that identity.
4. A missing or malformed state row, version regression, mismatched encoded
   key, or failed conditional update stops the pass before the library
   baseline advances.
5. After the library write and local apply are confirmed, save the current
   state versions with the identity baseline.

The version is an application-level sequence, not a wall-clock timestamp.
`updated_at` is used only as the server-side compare-and-swap predicate;
clock skew between devices does not decide whether a restore or deletion wins.

### Practical boundaries

- This adds one small JSON row per title whose deletion/restore state has
  changed. It reuses `shelf_docs`, its existing owner RLS policy and primary
  key; no new table or SQL function is needed in the first implementation.
- The title payload must be size-checked. Image data stays in Storage and
  must be verified before publishing a restore.
- Keep state records indefinitely initially. Safe compaction would require
  acknowledgement from devices or a minimum supported client version.
- A restore is available only when a valid title record can be recovered from
  a local copy or backup. If the title JSON or any required image is missing,
  leave the deletion state unchanged and explain what is missing.
- This protocol is a proposal, not implemented or live-tested. Before coding,
  add deterministic tests for restore-vs-stale-delete, two restores racing,
  delete-vs-restore conflict, interrupted restore after state publication,
  missing/failed image upload, library conditional-write conflict and retry.
  Then verify the same sequence against real PostgREST with two authenticated
  sessions. Do not add a SQL trigger or weaken RLS as a shortcut.

Decision: use versioned per-title state as the design direction for Milestone
5. It is more work than simply deleting a tombstone, but it avoids depending
on client clocks and gives interrupted restores a durable recovery point.


## 43. Versioned title-state primitives and regression checkpoint (22 December 2026)

The runtime now contains three pure helpers exposed to the regression harness:

- `validateTitleState(row)` validates a `state/<hex-key>` record, exact key round-trip, positive safe-integer version, allowed state, and restored payload identity. Deleted records may not carry a title payload.
- `resolveTitleStates(items, states, tombstones)` applies one authoritative state per identity. A versioned restored state takes precedence over stale library copies and legacy tombstones; a versioned deletion removes stale copies. Duplicate state identities fail closed.
- `createTitleStateTransition(current, expectedVersion, nextState, item, identityKey)` creates the next version only when the caller's expected version matches the current state. A first deletion can supply its identity key without carrying the entire title record. Stale transitions fail with a conflict.

Regression coverage now includes valid and malformed state records, restored-over-tombstone precedence, deleted-state filtering, duplicate state rejection, monotonic version increments, and stale-device conflict rejection.

CI run 71 exposed a test-fixture/API mismatch: the first deletion transition had no existing state or title payload from which to derive its identity. The helper was corrected to accept the identity explicitly, and run 73 completed successfully with 0 failures. Run 72 ran the corrected helper against the older test commit and reproduced the expected mismatch; it is not a remaining failure in the current branch head.

**Boundary:** these helpers are not yet connected to live sync. They do not yet read or write `state/*` rows, coordinate library writes, upload/verify assets, or persist per-device state-version baselines. Do not describe restore as implemented until those integration steps and their interruption/concurrency tests pass.

The Actions workflow also emits a Node.js 20 deprecation warning for `actions/checkout@v4` and `actions/setup-node@v4`. This is CI maintenance, not a test failure; review action upgrades separately after the restore protocol is integrated.


## 44. Versioned state pagination and reader foundation (22 December 2026)

The runtime now includes `paginateTitleStates(fetchPage, pageSize)` and `readTitleStates(token)`.

The pagination helper applies the same fail-closed rules as tombstone pagination: exact Content-Range validation, bounded page size, ordered keyset cursor advancement, strict record validation, duplicate rejection, and exact empty-result handling. The REST reader requests `state/*` rows in ascending path order with exact counts and keyset pagination.

Regression tests cover ordered multi-page retrieval, exact empty results, missing/incomplete Content-Range, and duplicate/non-advancing records.

**Boundary:** the reader is not yet called by `sync()`; versioned states therefore do not yet influence actual cloud merges. The next integration step must add safe conditional state writes and ensure legacy tombstones cannot override a newer state. Live PostgREST filter/CORS behaviour remains unverified.


## 45. Compare-and-swap title-state writes (22 December 2026)

Added `writeTitleState(key, nextState, item, token)` as a pure cloud-API operation, not yet called by the sync routine.

The helper requires the device's previously observed version as an explicit argument. It reads the current state row and rejects the operation if the server version differs from that device baseline; this prevents a stale device from simply reading a newer restore and turning it into a later deletion. For a first state it uses an insert with duplicate-ignore semantics and requires exactly one returned row. For an existing state it updates only when both the row's previous `updated_at` value and JSON `data->>version` match the expected version. An empty representation is treated as a conflict, not as success. The returned row is validated and checked against the requested identity, version, and state.

Regression coverage now exercises first-state insertion, deleted-to-restored version advancement, a competing update between read and write, and rejection of a stale device whose observed version is older than the server's restored state. Supabase's current filter documentation confirms JSON-column filtering with arrow operators; see the official [Supabase filter reference](https://supabase.com/docs/reference/javascript/using-filters-filter).

**Boundary:** this helper is not integrated into normal sync, deletion UI, or restore UI. The test harness simulates PostgREST behaviour; it does not replace live Supabase verification. Old clients still only understand legacy `deleted/*` records, so restore must not be released until the compatibility strategy and device-update requirement are explicit.


## 46. Per-device observed-version baseline foundation (22 December 2026)

The next restore-safety dependency is a per-device record of the exact title-state version that device last observed. A device must not infer a new deletion from the current server version: it must submit the version it previously observed, and compare-and-swap must reject the write if another device has advanced that state.

Two pure helpers have now been added to `js/26-cloud-sync.js`:

- `validateStateVersionBaseline(entries)` validates a deterministic, strictly sorted list of unique `{key, version}` entries. Versions must be non-negative safe integers; malformed, duplicate, or unsorted entries fail closed.
- `createStateVersionBaseline(keys, states)` validates server state rows, rejects duplicate identities, and creates sorted entries for requested title identities. A title with no observed state row receives version 0.

Regression coverage verifies ordering, duplicate rejection, invalid versions, observed server versions, and the version-0 baseline for identities with no state row.

**Important boundary:** these helpers are not yet read from or written to device metadata, and `sync()` still uses the established legacy tombstone flow. They do not authorize restore or change live sync behaviour. The next integration must preserve the distinction between a genuinely observed version and a version guessed during migration. In particular, a device with legacy metadata and no version baseline must not use a newly read server version to manufacture permission to delete a title. The legacy tombstone remains the compatibility mechanism until the all-devices-updated restore strategy is explicit.

No production Supabase data, schema, or live website has been changed.


Regression checkpoint for this addition: GitHub Actions run 51108841396 completed successfully with 53 tests, 50 passed, 0 failed, and 3 TODO. The three TODOs remain explicit protocol/integration work, not passing tests. Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51108841396


## 47. Safe deletion planning from device-observed versions (22 December 2026)

A pure planning helper, `planTitleStateTransitions(baseline, localItems, states)`, now connects the observed-version baseline to compare-and-swap semantics without changing live sync.

For each title recorded in the device's baseline but absent from its available local library, the helper returns one of three explicit outcomes:

- `delete`: server version still equals the version this device previously observed; a deletion transition may be attempted using that exact expected version.
- `already-deleted`: the same observed version is already a deletion state; no new transition is needed.
- `conflict`: the server version has advanced since this device's baseline; the stale device must not publish a deletion.

It rejects an unavailable local library, malformed baselines, invalid/duplicate server states, and never substitutes the server's newly-read version for the device's expected version.

Two regression tests cover stale restored-state conflict, version-zero first deletion, already-deleted idempotence, duplicate states, and missing-local-data fail-closed behaviour.

**Integration boundary:** this planner is not called by `sync()`. Legacy tombstones remain the active deletion mechanism. This keeps the change isolated until migration of devices without `stateVersions`, tombstone ordering, and explicit restore compatibility are tested as one protocol.


Regression checkpoint for section 47: GitHub Actions run 51109298675 completed successfully with 55 tests, 52 passed, 0 failed, and 3 TODO. The three TODOs remain explicit protocol/integration work. Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51109298675


Additional concurrent-deletion regression: two devices deleting different titles at the same time now have a dedicated shared-backend test. It verifies that both independent tombstones survive and the shared library converges to the retained title, while a losing conditional writer keeps its old baseline for retry.


Concurrent-deletion regression checkpoint: GitHub Actions run 51109486023 completed successfully with 55 tests, 53 passed, 0 failed, and 2 TODO. The previously deferred two-device/different-title deletion scenario is now an executable passing regression test. Remaining TODOs concern versioned restore coordination and legacy-client interaction. Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51109486023



## 48. Fail-closed handling for unavailable title-state reads (22 December 2026)

A focused audit of the new per-device baseline helpers found that both
`createStateVersionBaseline(keys, states)` and
`planTitleStateTransitions(baseline, localItems, states)` treated a
non-array `states` argument as an empty successful read. That could turn a
failed or missing state-read result into version-zero assumptions and,
in a future sync integration, incorrectly make a deletion appear eligible.

Both helpers now require an actual array. An empty array remains valid only
when the caller has completed a state read and confirmed that no state rows
exist. Null, undefined, or other non-array values stop the operation before
a baseline or transition plan can be produced.

Regression coverage now explicitly checks null and undefined inputs for both
helpers. This is a defensive correctness fix to the restore-safety foundation;
it does not change the active sync routine, legacy tombstone behaviour, or
production data.

GitHub Actions run 51109917410 completed successfully: 55 tests, 53 passed, 0 failed, and 2 TODO. The change is covered by the full regression suite. Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51109917410. No production
Supabase schema/data or live website was changed.


## 49. Restore precedence and legacy deletion-row compatibility tests (22 December 2026)

A combined audit of the pure title-state resolver found that it treated
missing library, title-state, or legacy tombstone inputs as empty collections.
That is unsafe for restoration: a failed state read could make a restored
title appear absent, while a failed legacy deletion read could hide a
deletion that has not yet been migrated to versioned state.

`resolveTitleStates` now requires all three complete arrays and fails closed
when any is unavailable. A completed empty read remains valid.

The two remaining placeholder scenarios have also been converted into
executable regressions:

- A versioned restored state overrides its matching legacy tombstone for
  upgraded clients; a later versioned deleted state removes the title again.
- A library-row-only (legacy-style) update does not target or erase the
  separate `deleted/*` record.

The second test verifies the storage-path separation in the mock backend.
It does not prove that an old client understands restoration: it does not.
A restored title must not be treated as safely available to every device
until the user has updated all devices to a client that understands
`state/*`. There is no reliable device-version registry in the current
schema, so this remains an explicit rollout prerequisite rather than an
automatically enforceable server-side check.

These changes strengthen helper semantics and regression coverage only.
The active sync routine still uses the legacy tombstone protocol; versioned
restore remains unintegrated. No production database or live website changed.


The first CI attempt for the legacy-row test exposed an over-broad assertion:
the test rejected the harmless exact-row GET used to verify an existing
tombstone, not a mutation of that row. The assertion has been narrowed to
reject only PATCH/DELETE operations against `deleted/*`. The corrected full suite passed in GitHub Actions run 111: 55 tests, 55 passed, 0 failed, and 0 TODO. The run tested branch commit `dcca03e2d4998b03aa43110d181aff51dab28d6b`: https://github.com/remiuko/Manhwa-tracker/actions/runs/51110457019.


## 50. Versioned title-state integration into normal sync (22 December 2026)

The versioned state protocol is now connected to the normal cloud-sync routine
on the feature branch. This is a development-branch implementation, not a
production release.

### Sync behaviour

- Every sync performs a complete, exact-count read of state/* records as
  well as the legacy deleted/* markers. An unavailable, malformed or
  incomplete read stops the pass before the shared library is read or changed.
- A device with a valid stateVersions metadata baseline compares each
  locally missing title against the exact version it previously observed.
  A newer server version is a conflict: sync stops before writing either a
  versioned deletion or a legacy tombstone.
- When the observed version still matches, the device publishes the next
  deleted state using the existing compare-and-swap writer, then confirms
  the legacy tombstone for older clients. A partial failure is retryable:
  the durable state remains authoritative for upgraded clients, and a later
  pass can complete the legacy marker.
- A device without stateVersions follows the legacy tombstone migration path
  for its existing identity baseline. It does not infer versioned deletion
  permission from a newly read server state.
- Versioned state is authoritative during merge: deleted removes stale
  copies; restored contributes its stored title payload and overrides a
  matching legacy tombstone for upgraded clients.
- Before a required library-row write, sync re-reads both state and tombstone
  authorities and resolves the candidate again. Library updates remain
  conditional on the previously read updated_at; empty representations
  remain conflicts.
- After local reconciliation is confirmed, the device stores a sorted
  stateVersions baseline alongside the existing identity baseline. During
  first migration it seeds only identities present in the reconciled library,
  so a pre-upgrade local absence cannot be assigned a newly observed version
  and mistaken for permission to delete.

### Regression coverage and boundary

Three end-to-end sync-harness scenarios now cover: publishing a versioned
deletion from the exact device-observed version while retaining the legacy
marker; pausing a stale device before it can write a deletion marker; and
reconstructing a restored title from its authoritative state payload despite
a legacy tombstone.

GitHub Actions run 119 completed successfully: 58 tests, 58 passed, 0 failed,
0 TODO. Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51111531205.

The state protocol is now active in the feature-branch sync routine, but this
does not mean a user-facing restore workflow is released. There is no
restore UI, backup-picker integration, or image-asset recovery flow yet.
Restored state payloads can be reconciled by sync when such a record already
exists, but creating a safe restore still requires the dedicated workflow
and asset verification. Older clients still do not understand state/*;
update all devices before relying on restoration across them. Real Supabase
and two-authenticated-device testing remain pending. No production database,
main branch, or live website was changed.


## 51. Fail-closed migration and incomplete-read regressions (22 December 2026)

Additional sync regressions now cover three cases introduced by the
integration:

- An incomplete or malformed title-state page stops sync before the shared
  library row is read.
- A malformed saved per-device state-version baseline stops before any
  cloud request, rather than being silently treated as a legacy device.
- The previous confirmed metadata remains unchanged whenever these guards
  stop a sync.

These are test-only additions; no production data or live website changes.
GitHub Actions run 121 completed successfully: 61 tests, 61 passed, 0 failed, and 0 TODO. Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51111794154.


## 52. Backup/editor image persistence ordering (22 December 2026)

A targeted audit of the title editor and JSON backup importer found that both
started asynchronous cover writes without waiting for them before saving the
title or replacing the library. When the cover store was cloud-backed, a fast
navigation or interrupted write could leave a title saved without its
selected image data.

The cover writer now returns an explicit success/failure result and restores
the previous in-memory image if persistence fails. The title editor waits for
each selected image before committing the title. The backup importer waits
for every included image before replacing the library; if any image cannot
be saved, the library replacement is cancelled and the user is told they can
retry. This prevents a partially restored title list from being committed
while its image writes are still pending.

A new dedicated test file covers local and cloud persistence success, delayed
cloud writes, write failures and rollback, and the editor/import ordering.
CI now runs all regression test files rather than only the cloud-sync suite.

GitHub Actions run 128 completed successfully: 67 tests, 67 passed, 0 failed,
0 TODO. Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51112234488.

This is a focused data-integrity improvement to the existing backup/import
path. It does not add single-title restore UI or publish any changes to the
live website or production Supabase project.


## 53. Single-title backup recovery workflow (22 December 2026)

A first single-title recovery path is now implemented on the feature branch.
When an app JSON backup is selected, the import panel offers a separate
"Restore one title" action in addition to the existing full-library replace
action. The user enters the exact title name; if multiple media types share
that name, the type is requested to disambiguate.

The selected backup record retains only its own cover, gallery and review
attachment image data. Those images are saved first. If any image write fails,
the title-state restore is not published and the current library remains
unchanged. A partial image-save failure can leave unused image objects, but
cannot add a title without its assets.

The cloud restore path:
- Requires a signed-in cloud account that matches this device's saved account
  marker.
- Requires the local library to be available and the title not already present.
- Reads the complete current versioned-state collection. This supports an
  explicit user-requested restore even when a legacy device has no per-title
  version baseline yet.
- Uses the exact observed server version as the compare-and-swap expectation.
  The writer performs its own read and conditional update; a concurrent state
  change causes a conflict rather than being overwritten.
- Publishes a versioned restored payload, then runs normal sync so the
  authoritative title record and any legacy tombstone are reconciled.
- A device with an older state baseline now pulls a newer restored record
  instead of interpreting the title's local absence as a new deletion.

The restore confirmation warns that every device using the library should
be updated first. Older clients do not understand state/* records and can
still hide a restored title behind an old tombstone; there is no device
registry to enforce the all-devices-updated prerequisite automatically.

GitHub Actions run 149 completed successfully: 69 tests, 69 passed, 0 failed,
0 TODO. Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51114201006.

This is a development-branch feature, not a live release. Real Supabase
restore testing, two-authenticated-device concurrency checks and iPad Safari
interaction testing remain pending. No production database, main branch or
live website was changed.


## 54. Backup importer syntax validation (22 December 2026)

A targeted source audit found that the new per-title backup image filters had
been written with over-escaped regular-expression delimiters. The existing
backup regression tests inspected relevant source fragments but did not parse
the full importer script, so the malformed expression was not detected by
those assertions.

The importer expressions are corrected:
- Image data URLs are checked against the intended `data:image/` prefix.
- Gallery/review image keys use the intended word-character/hyphen allowlist.
- The backup filename check correctly recognises a `.json` extension.

A new regression test parses every JavaScript file in `js/` using
`vm.Script` before accepting the suite. This catches syntax errors in
application scripts rather than relying only on source-text assertions.

GitHub Actions run 152 completed successfully: 70 tests, 70 passed, 0 failed,
0 skipped, 0 TODO. Run:
https://github.com/remiuko/Manhwa-tracker/actions/runs/51114909132.

This check does not replace browser runtime testing or the pending iPad Safari
and authenticated multi-device checks.


## 55. Live Supabase re-check (22 December 2026)

Read-only inspection of the connected `shelf` project found:
- Project remains ACTIVE_HEALTHY; `public.shelf_docs` has RLS enabled.
- The table still has the composite primary key `(user_id,path)`, with
  `user_id` defaulting to `auth.uid()` and a foreign key to `auth.users`.
- The `own rows` policy applies to authenticated users and checks
  `auth.uid() = user_id` in both USING and WITH CHECK.
- Current counts: one Auth user, 228 shelf_docs rows, one library row, no
  tombstones and no versioned title-state rows. The new protocol has not been
  exercised against live user data.
- Supabase Security Advisor continues to report leaked-password protection
  disabled. Enable it in Auth security settings when ready; this is a project
  configuration change and has not been made here.
- The authenticated role also has TRUNCATE, TRIGGER and REFERENCES table
  privileges in addition to the CRUD permissions used by the app. RLS does
  not govern TRUNCATE. The normal PostgREST client path does not expose
  arbitrary SQL execution, so this is not evidence of a demonstrated
  application exploit, but it is unnecessary privilege worth reviewing.
  No grants or policies were changed.

A real second-account isolation test is still impossible with only one Auth
user. No user credentials or access tokens were requested or exposed, and no
production schema, grants, policies or data were modified.


## 56. Performance milestone v1.16 — first safe render optimisation

The next branch, `feature/performance-architecture-v1-16`, is based on the
tested v1.15 recovery checkpoint. It does not change the live site.

The first performance pass found that `draw()` rebuilt the Insights aggregates
even when the user only changed search text, filters, sort order, or grid/list
view. Insights is based on the underlying library, not those presentation
controls, so those repeated calculations were unnecessary.

The renderer now accepts an optional `refreshInsights` flag. Data-changing
redraws and navigation keep the default full refresh. Search, filter, sort,
view and selection-only redraws skip the unchanged Insights calculation.
This avoids reprocessing the review history and insight summaries on each
search keystroke while preserving the normal data-update path.

The renderer also parses each title's genre list once per render and reuses
that array for both the genre dropdown and active genre filter, rather than
splitting the same comma-separated value twice.

Focused regression tests cover the split between presentation-only redraws
and data-changing redraws, plus reuse of the parsed genre lists. GitHub
Actions run 159 passed: 72 tests, 72 passed, 0 failed, 0 skipped, 0 TODO.
Run: https://github.com/remiuko/Manhwa-tracker/actions/runs/51115894310.

No percentage improvement is claimed yet: a browser benchmark against
representative library sizes is still needed before quantifying the benefit.
Next audit targets are library filtering/render cost, image decoding and
floating-window layout, with iPad Safari checks before any live release.


## 57. Avoid repeated summary aggregation on filter redraws (22 December 2026)

A second pass found that the first optimisation skipped the Insights panel
rebuild but still recalculated the library-wide summary cards on every
presentation-only redraw. Those calculations included review flattening,
monthly score aggregation, chapter totals and rating counts.

The summary-card aggregation and DOM update now share the same
`refreshInsights` gate as the Insights panel. Search, filter, sort, view and
selection redraws therefore leave both sets of library-wide summaries alone.
Data-changing redraws retain the default full refresh. The focused regression
test now asserts that the summary calculation and `#stats` update are inside
the gate.

GitHub Actions runs 161 and 162 both passed: 72 tests, 72 passed, 0 failed,
0 skipped, 0 TODO.
- Run 161: https://github.com/remiuko/Manhwa-tracker/actions/runs/51116493748
- Run 162: https://github.com/remiuko/Manhwa-tracker/actions/runs/51116513164

This is a reduction in repeated work, not a measured percentage speedup.
Browser profiling on representative small, medium and large libraries and
iPad Safari interaction checks remain outstanding.


## 58. Reuse fuzzy-search title index between keystrokes (22 December 2026)

A further search-path audit found two avoidable costs on each search input:
the renderer recreated the full title-name array, and the fuzzy-search helper
rebuilt its Fuse index key by joining every title into one large string.
That key generation was O(number of titles) even when the library had not
changed.

The renderer now retains the title-name array between presentation-only
redraws. The fuzzy helper reuses its Fuse index when it receives the same
array object, instead of joining and comparing the entire catalogue on every
keystroke. On data-changing redraws the renderer deliberately rebuilds the
array, including when the library was mutated in place, so changed titles
cannot leave a stale search index.

Regression assertions cover both reuse and invalidation. GitHub Actions run
167 passed: 72 tests, 72 passed, 0 failed, 0 skipped, 0 TODO.
https://github.com/remiuko/Manhwa-tracker/actions/runs/51117015277.

This removes repeated array construction and Fuse-index key construction;
the substring/fuzzy matching work itself still scales with library size.
No browser speed percentage is claimed without profiling.


## 59. Floating-window interaction regression coverage (22 December 2026)

A focused audit of `js/22-window-manager.js` found that the current
implementation already contains safeguards for the previously identified
interaction risks: the resize grip has a reduced 18px hit area; pinch excludes
interactive controls and genuinely scrollable content; native gestures are
prevented only after a valid pinch crosses its dead zone; and viewport reflow
uses saved/preferred geometry without calling `remember()`. Drag click
suppression is limited to the moved window and a short 120ms window.

Rather than changing gesture behaviour without a real iPad Safari reproduction,
added `tests/window-manager-regression.test.js` to protect these contracts.
The checks also verify touch-action declarations for the grip and resize
control.

GitHub Actions run 170 passed: 77 tests, 77 passed, 0 failed, 0 skipped,
0 TODO.
https://github.com/remiuko/Manhwa-tracker/actions/runs/51117460131.

These are source-level regression checks, not a substitute for physical-device
testing. iPad Safari validation of dragging, short taps, two-finger scrolling,
pinch resizing, footer hit targets, keyboard appearance and rotation remains
open.


## 60. Asynchronous thumbnail encoding (22 December 2026)

The existing thumbnail queue already decodes one image at a time, releases its
Image and canvas resources, and keeps GIFs animated by excluding them from
thumbnail conversion. However, it used synchronous `canvas.toDataURL()` for
JPEG encoding. On large images this can add a main-thread pause while a
thumbnail is generated.

The queue now uses `canvas.toBlob()` for asynchronous encoding, then reads the
result as a data URL because the existing local/cloud cover store expects that
format. A fallback retains compatibility with environments where `toBlob`
is unavailable. A null encoding result fails safely and is not saved as a
thumbnail.

Added `tests/image-performance-regression.test.js` for the asynchronous path,
fallback and failed-encoding case. GitHub Actions run 173 passed: 80 tests,
80 passed, 0 failed, 0 skipped, 0 TODO.
https://github.com/remiuko/Manhwa-tracker/actions/runs/51117818764.

This reduces synchronous encoding work; it does not yet establish a measured
frame-time or percentage improvement. Device profiling and iPad Safari
validation remain necessary.


## 61. Cover replacement and thumbnail-cache invalidation

The cover store uses derived `_th600` and `_th900` records. Replacing an image under an existing cover key must invalidate both sizes; otherwise a previously generated thumbnail can continue to represent the old image. `putCover` now invalidates both in-memory variants after the new original has been saved, persists the updated local cover cache when using local storage, and requests deletion of the corresponding derived cloud documents when the cloud cover store is active. Cloud thumbnail deletion is best-effort because thumbnails are regenerable; it does not affect the saved original cover.

A per-cover generation counter also prevents an asynchronous thumbnail job from publishing output made from an older source image. If the source changes while a job is decoding or encoding, the stale result is discarded and the key is queued again for the replacement image. Regression checks cover both cache sizes, invalidation wiring, and stale-job protection. These are automated source-level checks; visual verification in iPad Safari remains pending.

GitHub Actions run 180 completed successfully: 84 tests, 84 passed, 0 failed,
0 skipped and 0 TODO. Run:
https://github.com/remiuko/Manhwa-tracker/actions/runs/51119034181.
This validates the isolated invalidation helper and source-level stale-job
contract; cloud snapshot behaviour and visual refresh still need browser and
real-backend verification.

Thumbnail cache invalidation follow-up (22 Dec 2026): cloud thumbnail deletions are
sequenced per cover key. A regeneration waits for the outstanding invalidation and
rechecks both the cover version and source before publishing, preventing an older
queued delete or encode from replacing a newer thumbnail. Local invalidation
persists removal of both 600px and 900px variants. GitHub Actions run 182 passed
85 tests (85 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51119516626.
Cloud thumbnail deletion remains best-effort cache maintenance; it is not a
transaction with the cover write. Orphaned original/gallery image cleanup is
deferred because safe reclamation must account for references in other titles,
backups and other devices. No broad cloud deletion is performed.

Image upload compression follow-up (22 Dec 2026): the multi-pass resize/quality
loop now awaits the shared `canvasDataURL` helper, using asynchronous `toBlob`
encoding where supported and the existing `toDataURL` fallback otherwise. The
`ImageBitmap.close()` and canvas backing-store release remain in `finally`.
GitHub Actions run 184 passed 86 tests (86 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51119734369.
This is regression coverage, not a measured device-level timing improvement.

Library redraw cache follow-up (22 Dec 2026): parsed genre arrays are now cached
per title object in a WeakMap and reused while the raw genre text is unchanged.
Editing the genre string invalidates that entry automatically; removed title
objects can be garbage-collected. GitHub Actions run 188 passed 87 tests
(87 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51120219067.
This is source-level regression coverage; no browser frame-time benchmark has
been run yet.

Score calculation cache follow-up (22 Dec 2026): title and review averages are
cached per object in a WeakMap. The cache signature covers the four score fields,
so editing any score invalidates the cached result without requiring explicit
cache-clearing calls. Library row construction, monthly review aggregates,
Insights top-title selection, and title detail rendering now reuse this helper.
GitHub Actions run 190 passed 87 tests (87 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51120571850.
This remains source-level regression coverage; no real-device timing benchmark
has been run.

Score-cache test harness correction (22 Dec 2026): the first test for the cache
used an incorrect `this` binding in its isolated test context; production code was
unaffected. The test fixture was corrected to close over the category list.
GitHub Actions run 191 then passed the complete suite: 88 tests, 88 passed,
0 failed, 0 skipped, 0 TODO:
https://github.com/remiuko/Manhwa-tracker/actions/runs/51120723700.

Showcase redraw optimisation (22 Dec 2026): `draw(false)` now passes its
presentation-only flag through to `page(false)`, which skips `renderShowcase()`.
This avoids recalculating Showcase item signatures and refreshing the coverflow
images on search/filter/sort/view-only redraws. Full data redraws and normal page
navigation retain the refresh. Run 193 passed 88 tests (88 passed, 0 failed,
0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51120897895.

Showcase refresh gate verification (22 Dec 2026): a first regression run exposed
that the new flag was passed by `draw()` but not yet checked inside `page()`.
The page function was corrected to gate the refresh itself. Run 195 passed the
full suite: 89 tests, 89 passed, 0 failed, 0 skipped, 0 TODO:
https://github.com/remiuko/Manhwa-tracker/actions/runs/51121063690.

Remaining score-cache call sites (22 Dec 2026): the Insights score distribution
and individual review journeys now use `cachedAverage()` too, rather than bypassing
the cache with direct `avg()` calls. This makes the per-object score cache apply
consistently across library rows, summary statistics, Insights, review history,
and title details. Run 197 passed 90 tests (90 passed, 0 failed, 0 skipped,
0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51121372467.

## Cover persistence and import integrity (22 Dec 2026)

A targeted audit of callers of `putCover()` found that several import paths
ignored its boolean failure result and could then attach a key to a title or
Showcase entry even though the image had not persisted.

The v1.16 branch now:
- links covers in AniList add/update and novel search/sync flows only after
  `putCover()` confirms persistence; failed AniList cover updates are counted
  as failures;
- requires the Showcase thumbnail, medium preview, and original image saves
  all to succeed before publishing that item in the Showcase manifest;
- checks the Showcase manifest save result and reports failure rather than
  silently treating it as successful;
- closes each decoded `ImageBitmap` after a Showcase import attempt, including
  failed attempts.

The backup replacement and single-title restore paths already stopped before
changing the library when a required image save failed; those safeguards remain
unchanged. A failed multi-asset Showcase import can leave already-saved,
unreferenced image records behind; automatic cleanup is deliberately not added
because safe deletion requires proving that no title, backup, other device, or
Showcase entry still references an asset.

Regression coverage: `tests/cover-save-safety-regression.test.js`. Run 201
passed 96 tests (96 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51121955840.

This is source-level and CI verification. Real browser import tests, cloud
failure injection, and iPad Safari memory profiling remain outstanding.

## Batched cover persistence and safe Showcase deletion (22 Dec 2026)

A local-only Showcase image previously performed three separate `putCover()`
operations for thumbnail, preview, and original. Each operation serialized the
entire cover object to local storage and then serialized it again while
invalidating derived thumbnail records. Saving the updated Showcase manifest
added two more full-object serializations: eight in total for one image.

The new `putCovers()` helper batches the three assets, invalidates their
thumbnail variants in memory, and persists the local cover object once. The
manifest save remains a separate write. This reduces the number of full cover
object serializations from 8 to 3 per successful Showcase image in local-only
mode (62.5% fewer serializations). This is a code-path count, not a measured
elapsed-time or browser-performance benchmark. Cloud mode still writes each
asset document separately and waits for all writes before invalidating derived
thumbnail documents.

Batch failure restores the prior in-memory originals and thumbnail variants.
Cloud writes are not transactional across documents: if one document write
succeeds and another fails, an unreferenced cloud asset may remain. The
Showcase manifest is not published on that failed batch, so the partial assets
are not presented as a completed image.

A separate deletion audit found that Showcase image records could be deleted
even when saving the revised Showcase manifest failed. Deletion now captures
the affected in-memory records, restores them if manifest persistence fails,
and only deletes cloud image documents after the manifest save succeeds.
Failed cloud deletes may leave harmless unreferenced records rather than
risking a manifest that points to missing images.

Regression coverage is in `tests/cover-save-safety-regression.test.js`.
Run 203 passed 101 tests (101 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51122994864.

No global orphan-image garbage collector was added. The app has no complete
cross-device/backup reference registry, so deleting an apparently unused
cover could destroy data still referenced by an older backup or device.

AniList bulk-update now also collects downloaded cover assets and persists them
through one `putCovers()` call before linking those covers to their title
records. In local-only mode this replaces two full cover-object serializations
per downloaded cover with one serialization for the whole batch. If the batch
fails, no title is linked to a cover from that batch; successful non-cover
metadata changes can still be saved. Partial cloud document writes can leave
unreferenced image objects, but no title references are published for a failed
batch.

The expanded suite includes the AniList batch-ordering regression. Run 205
passed 102 tests (102 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51123351224.

## Cover-write caller audit: review attachments and derived previews (22 Dec 2026)

A repository-wide scan of the 26 numbered application scripts found two
additional persistence-contract gaps:

- Review attachment upload appended the generated key to a draft even when
  `putCover()` returned false. It now appends only after a successful save;
  failed attachments are reported and never become dangling review references.
- AniList bulk metadata sync ignored a failed cover save and could assign its
  key to a title anyway. It now treats a failed persistence result as a failed
  cover fetch and leaves the title unlinked.

Showcase's on-demand medium and soft preview generators also retained their
per-image "pending" locks after a save attempt, preventing another attempt if
storage failed. Both now release their locks in `finally`; image decode errors
also release them. This allows a later render to retry instead of leaving a
permanently missing derivative.

The remaining direct cover-save call sites were checked: backup replacement
and single-title restore already stop before changing the library on a failed
image save; title editor, AniList add, novel search/sync and Showcase import
already check the result; Showcase manifest saves already return their result
to callers. No global cleanup of unreferenced cloud assets was added.

Regression coverage now includes failed review attachment saves, failed
AniList bulk-sync cover saves, and Showcase derivative retry-lock cleanup.
Run 208 passed 105 tests (105 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51124143115.

## Backup memory and download handling (22 Dec 2026)

The full JSON export previously expanded every title into a second array of
objects containing its cover, gallery and review image data, then passed that
entire array to one `JSON.stringify()`. For large image-heavy libraries this
created an avoidable second object graph alongside the final backup string.

The export now builds each title's unchanged backup record separately, adds
the serialised records to a Blob, and downloads that Blob directly. The JSON
remains the same top-level array and retains the existing `coverData`,
`galleryData` and `reviewImageData` fields, so existing backup import and
single-title recovery remain compatible. This removes the full expanded
all-title object array and the single giant intermediate JSON string; it does
not eliminate the final backup payload or guarantee a particular peak-memory
reduction. No measured iPad/browser memory benchmark is available yet.

The download adapter now reuses an incoming Blob instead of wrapping it in
another Blob, and revokes its object URL after the download has had time to
start. CSV and app-data backup formats are unchanged.

Regression tests verify record-at-a-time export, the Blob download path,
object-URL cleanup and the existing backup parser. Run 210 passed 107 tests
(107 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51124618680.

The app stores cover data as individual IndexedDB records when its bundled
IndexedDB adapter is active; the localStorage whole-object path is the
fallback. Browser `navigator.storage.estimate()` can report origin-wide
usage/quota but cannot safely identify per-image reclaimable space. No
automatic cover deletion or storage migration was introduced.

## Duplicate image references during backup import (22 Dec 2026)

A full backup may mention the same image key in more than one place (for
example, as a title cover and a review/gallery attachment). Import now stages
each unique key once, both for whole-library replacement and for the
single-title recovery record. Repeated references with identical image data
are ignored after the first occurrence; a repeated key carrying different
image data is rejected rather than silently allowing the last occurrence to
overwrite the earlier one.

This reduces cover-save operations from one per image reference to one per
unique image key. The reduction depends on how many duplicate references a
backup contains; no fixed percentage or elapsed-time improvement is claimed.
The existing backup format and single-title asset association are unchanged.
Run 212 passed 108 tests (108 passed, 0 failed, 0 skipped, 0 TODO):
https://github.com/remiuko/Manhwa-tracker/actions/runs/51125138087.

The IndexedDB adapter stores cover values as separate keyed records. This
avoids rewriting one large localStorage image object on each cover change.
The localStorage implementation remains the fallback for environments where
the database adapter is unavailable. The app's persistent-storage request is
best-effort; browser refusal does not mean that the app failed to save data.


## Cloud image reconciliation hardening (v1.16)

The Storage object-list response is now validated before any reconciliation decision is made. Each page must be an array of at most 1,000 entries; object names must be non-empty, even-length lowercase hexadecimal UTF-8 keys; decoded keys must round-trip to their exact encoded names; and duplicate keys across pages stop the sync. Legacy table-backed cover listings also validate their page shape and require each returned path to use the expected `cover/` prefix.

Before uploading a local cover whose key is absent remotely, sync now validates that the local record contains an image data URL. A missing or malformed IndexedDB value therefore stops sync instead of uploading the string representation of an absent value or publishing corrupt cover data.

This hardening does not solve same-key image replacement. Existing remote objects are still not overwritten because the current data model has no per-image revision or content hash with which to distinguish a newer remote edit from a stale offline local copy. Safe same-key reconciliation remains deferred until version metadata and conflict handling are designed and tested.


## Follow-up validation notes

Storage-list validation and local-upload validation are now covered by the cloud-sync regression suite. The current implementation deliberately refuses malformed pages and missing local image values before reconciliation. It still does not provide revision-aware same-key image replacement: that requires a conflict-safe version format and a migration strategy for existing image objects, not unconditional upserts.


## Batched title-editor image persistence (v1.16)

When the user adds multiple images while editing a title, the editor now assigns all image keys first and passes the images to the existing `putCovers` batch helper. The helper validates the full batch, persists local image data in one durable localStorage write, invalidates derived thumbnails together, and only then allows the title's cover/gallery references to be updated and the title save to proceed. This avoids repeated full-store serialization for every image and prevents a local quota failure partway through a multi-image sequence from leaving a partially updated local image store.

Cloud Storage writes are still not transactional. If one remote upload fails after others succeed, successful objects can remain unreferenced; automatic deletion is intentionally avoided because references may exist elsewhere. The editor does not publish the title's new image references when the batch reports failure.


## Transient library write recovery (v1.16)

Cloud library writes now use a bounded retry helper. Each queued write captures a deep JSON snapshot of the current title records before awaiting the remote operation, so later in-session edits cannot mutate the payload already being sent. A failed write is retried up to three times with short exponential delays (250ms, then 500ms). If all attempts fail, the application keeps the latest changes in memory, marks sync as failed, and explicitly tells the user to export a backup before reloading and retrying.

The retry is safe for this whole-library set operation because repeating the same snapshot is idempotent. This is not a durable offline queue: a full page close/reload after all retries fail can still lose unsynced in-memory changes. The warning deliberately avoids implying those changes were saved.


## Cloud cover reconciliation lookup efficiency (v1.16)

Cover reconciliation now builds sets for local, Storage, and legacy table-backed keys. Membership checks and duplicate detection therefore avoid repeatedly scanning growing arrays as each page is processed. The change preserves the existing upload/download precedence and still stages and validates all downloads before the IndexedDB write. This is an algorithmic improvement for larger image collections; no percentage speed claim is made because a representative live-cloud benchmark has not been run.


## CSV backup memory handling (v1.16)

The CSV title export now builds a sequence of row strings and passes those parts to a Blob, instead of first constructing a large array of mapped rows and joining the entire export into one additional string. The UTF-8 BOM, CRLF row endings, column order, quote escaping, and review JSON fields remain unchanged. This reduces avoidable intermediate allocations for large libraries; no measured percentage improvement is claimed. CSV remains a title-data fallback and does not include cover or other image bytes.


When the local image-store parser has failed, direct image-write attempts now give the same recovery distinction as the main save warning: CSV can preserve title details but not image bytes, and clearing site data is unsafe until the original image data has been recovered. The guard continues to reject writes rather than replacing the unreadable store.


## Malformed local library recovery (v1.16)

The local startup path now validates that the saved library parses as an array of title records and that the local image store is a valid object. If either store is malformed, it preserves that exact original localStorage string in memory, pauses local writes, and reveals a dedicated raw-recovery export. When the library itself is malformed, normal JSON/CSV exports are disabled because they could export an incomplete in-memory list. The raw files are preservation copies, not automatically repaired or import-ready backups. Users should retain them before attempting manual repair; the app does not overwrite the original damaged values during this flow.


## Same-key cloud image divergence guard (v1.16)

Before reconciling image collections, the client now compares the local data URL with the cloud copy for every key present on both sides. A Storage object is preferred when both modern Storage and a legacy table-backed copy exist. If the bytes differ, sync stops before any image upload or local IndexedDB update is performed and reports the conflicting key; neither version is overwritten. The cloud object is fetched for comparison, but no downloaded copy is committed locally. Invalid or missing overlapping cloud records also stop reconciliation.

This is a conservative integrity guard, not an automatic conflict resolver. It currently downloads shared images for comparison on each sync, which adds network work for libraries with many existing covers. A future optimisation needs a trustworthy per-object revision/fingerprint protocol that can distinguish local edits from remote edits without trusting key existence alone. Do not resolve this by blindly enabling overwrite or deletion.
