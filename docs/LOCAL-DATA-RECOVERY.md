# Local data recovery guide

This guide applies when Manhwa Shelf reports that saved library or image data could not be read, or when cloud image synchronisation reports a same-key conflict.

## Before doing anything

1. Do not clear Safari website data, remove the website's stored data, uninstall the app wrapper, or reset browser storage.
2. Do not repeatedly reload while unsaved changes or a recovery warning is present.
3. Keep the affected device open until recovery exports have been created.
4. If the app offers **Export raw recovery**, use it before attempting repairs.

## What the recovery exports contain

- **manhwa-library-raw-recovery.json** is the exact original localStorage text for the library when its JSON or title records cannot be read. It is a preservation copy, not a normal Manhwa Shelf backup and cannot be imported directly.
- **manhwa-covers-raw-recovery.json** is the exact original localStorage text for the local image store when that store cannot be read or contains invalid record values. It may be large because it contains image data.
- **Export JSON** is the normal title-and-image backup when the app can read all referenced images.
- **Export CSV** contains title details, ratings and reviews, but not image bytes.
- **Export app data** contains supported preferences and app settings, not the library, image bytes, authentication tokens or cloud session.

Keep the raw recovery files unchanged. Make a separate copy before attempting any manual repair. Do not rename a raw file to make it look like a normal backup and import it.

## Same-key cloud image conflict

A conflict means the local device and cloud account contain different image data under the same image key. The app pauses image reconciliation rather than overwriting either copy.

- Keep the affected device open.
- Export a normal JSON backup if it is available and keep it separately.
- Do not delete either the local image store or the cloud account's stored objects.
- Retry only after the conflicting data has been independently preserved and a deliberate resolution has been chosen.

The current conflict guard does not yet provide an in-app merge or automatic resolution workflow. The cloud copy remains on the server when the guard stops the sync.

## Limits

Raw recovery preserves the bytes that the browser can still read; it does not repair malformed data. If browser storage itself is inaccessible, the app cannot export bytes it cannot read. Real device/browser recovery and multi-account cloud tests are still required before declaring the recovery process fully validated.
