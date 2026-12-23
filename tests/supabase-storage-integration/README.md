# Local Supabase Storage trigger integration test

This fixture is used only by the GitHub Actions job `supabase-storage-api-integration`.

The job:
1. Creates a fresh local Supabase stack with the Supabase CLI and Docker.
2. Applies `cover-storage-guard.sql` and `cover-migration-recovery.sql` to that disposable local database.
3. Creates two temporary Auth users and a private `covers` bucket through the local APIs.
4. Exercises the actual local Storage HTTP service for standard INSERT, UPDATE/upsert, DELETE and TUS resumable upload/termination.
5. Confirms that reserved and published-pointer paths are blocked at metadata commit in both Storage and the legacy `shelf_docs` API, pointers prevent re-reservation, existing bytes/documents survive blocked updates/deletes, failed TUS finalization is cleaned up, unfinished TUS sessions can be terminated, and another account can use the same logical key even after the first account has published a pointer.
6. Uses the app's hex-encoded Storage object names and raw legacy `shelf_docs` keys, checking both resolve to the same logical-key lock. It also mirrors the existing `shelf_touch` trigger and verifies that unreserved updates still advance `updated_at`. Pointer publication is checked for atomic reservation release, refusal of a second reservation for the same owner/key, and isolation between different owners using the same logical key.
7. Exercises a test-only lease/takeover state machine: active leases cannot be taken over early; expiry alone does not unblock legacy writes; concurrent takeover attempts have exactly one winner; stale worker tokens cannot publish; and the replacement token can publish the pointer and atomically clear the marker.

No Supabase project credentials, paid branch, production database, or hosted Storage bucket are used. All users, objects, reservations, and local containers are disposable.

## Why the trigger is deferred

Supabase Storage checks upload permission by performing a temporary database write inside a transaction that it deliberately rolls back. A normal BEFORE trigger rejects that permission probe before the actual upload starts. It can also prevent TUS session termination, because the TUS endpoint performs the same permission check before aborting an unfinished multipart session.

The fixture therefore uses an AFTER constraint trigger that is DEFERRABLE INITIALLY DEFERRED. It runs only when the surrounding transaction commits. Rolled-back permission probes never reach the deferred trigger; real Storage metadata writes do. The shared advisory lock is acquired by the deferred trigger at commit, so it still serializes the final legacy write against reservation creation. If the reservation wins the lock, the stale write is rejected and rolled back; if the legacy write wins, the reservation waits and is created only after the legacy write commits.

The TUS cleanup assertion accepts both `404 Not Found` and `410 Gone` for a removed upload URL, and requires that the response omit `Upload-Offset`. Both statuses are explicitly allowed by the TUS protocol; `410` is the response emitted by the hosted-matching Storage build after a guarded completion fails. The test also checks that no object was published.

This is an important property of the candidate bridge design, not proof that the production trigger is ready. The local stack now uses the exact Storage image tag observed in hosted logs, but hosted configuration equivalence, managed-schema lifecycle, RLS roles and the live project's trigger environment still need a final pre-production review.

## Scope and limitations

This integration test pins the local Storage image to the hosted project's observed Storage build, `v1.112.1-node-26.15.1`. The hosted `storage_logs.appVersion` was read-only inspected as `1.112.1-node-26.15.1`; the workflow uses the Supabase CLI's local service-version override and asserts the running Docker image tag. This closes the exact Storage image-tag comparison for the tested build, but it does not prove hosted configuration equivalence or that the managed-schema lifecycle preserves custom triggers. Review the migration against the live schema before any production use.

The SQL is a test fixture, not a production migration. It models reservations separately and stores the published pointer at the real `shelf_docs` path (`cover-state/<hex-key>`), with a `shelf_docs` table matching the legacy row shape and both legacy-write guards. It models a minimal fail-closed reservation lease and token-takeover protocol, but does not implement lease renewal, full interrupted-migration resume/idempotent immutable uploads, orphan cleanup, or legacy client retirement.


## Managed-schema migration capture probe

After the Storage HTTP tests, CI creates a disposable probe function in public and a separate trigger on storage.objects (one SQL statement per CLI call), then runs supabase db diff --use-pg-delta --schema public,storage. The job fails unless the generated diff includes both the function and trigger. This checks the documented Supabase CLI behaviour that custom triggers on managed tables are captured when their functions live outside the managed schema. The probe exists only in the disposable local database and is never part of the candidate production migration.
