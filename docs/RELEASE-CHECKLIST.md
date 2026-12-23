# Release checklist

This checklist is a release gate, not permission to deploy. Merging to `main`, changing production Supabase, and publishing GitHub Pages require explicit approval.

## Before a release branch is considered ready

- [ ] Confirm the intended branch and review its complete diff against `main`.
- [ ] Run all GitHub Actions checks on the final branch head; record the run URL and exact test totals.
- [ ] Confirm every numbered `js/01–26` and `css/01–11` asset is present in `sw.js`'s `SHELL`.
- [ ] Bump the service-worker `VER` whenever any application asset other than `index.html` changes, or whenever `SHELL` / `LIBS` changes.
- [ ] Keep essential shell assets in the install-gating group; optional images and CDN libraries must not block installation.
- [ ] Check backup and restore paths, local storage failure behaviour, account ownership guards, deletion/restore state and image conflict handling.
- [ ] Confirm no secret, service-role key, auth token or user-specific test data entered the repository.
- [ ] Review all changed files and documentation for accurate claims and known limitations.

## Required manual checks before UI changes are released

Use real iPad Safari and at least one desktop browser. Cover the documented viewport matrix in `UI-UX-REFINEMENT-PLAN.md`.

- [ ] Keyboard open/close while a floating window is visible.
- [ ] Drag, resize, footer buttons and close controls.
- [ ] One-finger scrolling and two-finger pinch/scroll inside windows.
- [ ] Viewport rotation and restoration of preferred window geometry.
- [ ] Navigation search, account controls, focus visibility and horizontal overflow.
- [ ] Reduced-motion behaviour and VoiceOver / keyboard navigation.

Source-level regression tests do not replace these checks.

## Required manual cloud checks before cloud changes are released

- [ ] Test with two distinct authenticated accounts to confirm row isolation.
- [ ] Test two devices with offline edits, reconnects, concurrent title changes and delete/restore.
- [ ] Verify same-key image conflicts stop without replacing either copy.
- [ ] If the immutable cover protocol is proposed for activation, test upload/read-back, pointer CAS races, missing/regressed pointers, orphan recovery and baseline persistence across two real devices.
- [ ] Keep the immutable cover fast path disabled until every device is on a compatible client; do not garbage-collect orphan objects without a complete reference audit.
- [ ] Verify recovery exports can be opened and preserved on iPad.
- [ ] Confirm legacy clients and migration compatibility before relying on new state records.
- [ ] Review Supabase RLS and API grants; apply no production schema or policy change without approval.

## Final approval

A passing CI run is necessary but not sufficient. Do not merge, deploy, migrate production data or modify production Supabase until the user explicitly approves the exact release scope.
