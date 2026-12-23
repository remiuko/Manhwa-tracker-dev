# Manhwa Shelf — UI/UX refinement plan

Status: VISUAL FOUNDATION COMPLETE — PREVIEW-ONLY IMPLEMENTATION READY; REAL-DEVICE VALIDATION OUTSTANDING
Branch: feature/performance-architecture-v1-16
Date: 22 December 2026

## Guardrails

- Keep UI refinement separate from cloud-data and storage-safety changes.
- Do not deploy or merge layout changes directly to `main`.
- Preserve the current file structure and the 11 numbered CSS files.
- Build changes in a previewable branch and validate desktop, narrow mobile and iPad-sized layouts before release.
- Keep keyboard access, visible focus, reduced-motion preferences, touch targets and safe-area insets as release criteria.
- Avoid a wholesale CSS rewrite. The existing layered cascade contains intentional theme and component overrides; consolidate only after verifying computed styles.

## Initial stylesheet audit

The current page loads 11 numbered stylesheets in order:

1. `01-base.css`
2. `02-design-system.css`
3. `03-arena-visibility-titlepage.css`
4. `04-settings-nav.css`
5. `05-dialogs-anilist-auth.css`
6. `06-studio-trackers.css`
7. `07-glass.css`
8. `08-fx-layout-polish.css`
9. `09-windows.css`
10. `10-notion-editor.css`
11. `11-ui-fixes.css`

Together they contain approximately 143,755 characters of CSS. A selector-frequency scan shows repeated selectors such as `:root`, `body`, `main`, `#list`, `#stats`, `.find`, `.seg` and `.cv`. This is not automatically a defect: later files intentionally override earlier layers. It does mean future visual changes need cascade tracing rather than isolated edits.

The later visual layers are especially override-heavy: `07-glass.css` contains 120 `!important` declarations and `11-ui-fixes.css` contains 92 (comments excluded in the latest source scan). These are audit targets for future consolidation, not an instruction to remove them blindly.

Responsive and accessibility rules are distributed across the stack:
- Breakpoints include 480px, 520px, 560px, 600px, 700px, 760px, 900px, 1280px and 2000px.
- Reduced-motion rules appear in multiple files.
- Coarse-pointer rules exist in the editor layer.
- Safe-area padding is present in the base layer.
- High-contrast support appears in the final UI-fixes layer.

## First implementation: keyboard focus visibility

The first UI/UX change is deliberately small and isolated. The final stylesheet
previously removed the focus outline from dialog close buttons and several
other dialog header/close controls for both pointer and keyboard focus. That
also suppressed the visible indicator when a keyboard user tabbed to those
controls.

The rule now suppresses the extra ring only for focus that is not
`:focus-visible`. Keyboard-visible focus falls through to the shared design
system indicator. The tap-highlight styling remains unchanged.

Regression coverage verifies every affected close-control selector uses the
mouse-only suppression and that the shared focus-visible outline remains
available. This is a source-level CSS regression check; manual keyboard and
VoiceOver testing is still required.

## Proposed implementation sequence

### A. Navigation and library overview
- Review information hierarchy, header density, search/filter discoverability and stats prominence.
- Check how the library grid adapts between narrow phones, iPad portrait/landscape and desktop.
- Keep common reading actions reachable without making the header consume excessive vertical space.

### B. Title details and editing
- Review title-page column alignment, image sizing, score controls, gallery/review access and editor navigation.
- Check focus order, dialog dismissal, keyboard behaviour and touch hit areas.
- Preserve existing title data and editor workflows.

### C. Showcase and floating windows
- Review Showcase controls for discoverability and grouping.
- Check window drag/resize affordances, stacking, footer reachability and viewport rotation.
- Validate actual iPad Safari behaviour before declaring gesture changes complete.

### D. Visual-system consolidation
- Trace repeated selectors and late overrides by component.
- Replace brittle overrides only where computed-style and screenshot comparisons show no regression.
- Keep theme variants and user customisation behaviour intact.

## Validation required before release

- Desktop wide and narrow viewports.
- iPad portrait and landscape, including rotation while dialogs/windows are open.
- Narrow mobile layout.
- Keyboard-only navigation and visible focus.
- VoiceOver-relevant labels and dialog focus management.
- Reduced-motion and increased-contrast preferences.
- Touch targets, scroll areas, pinch gestures and resize grips.
- Screenshot comparison against the pre-change preview.
- Full existing regression suite and a manual data-preservation check.

## Deferred

No layout or visual CSS has been changed as part of this discovery pass. The user requested multiple substantial development sessions before layout changes are applied to the live site. Implementation will remain preview-only and requires explicit approval before merge or deployment.


## Navigation and library overview: first preview slice

The first layout slice is scoped to the existing navigation shell rather than a redesign of the whole library. The relevant controls already exist in `#nav`: the Shelf link (`.wm`), search (`.sch` / `#q`) and section navigation (`.nl`). The current visual stack deliberately changes their order by viewport:

- The glass layer allows the navigation to wrap; the current markup places the brand and search before the section-navigation row.
- The final UI-fixes layer currently switches to a single-row arrangement at 701px and above.
- The navigation is sticky and accounts for the top safe-area inset.
- Theme variants `.g1`, `.g2` and `.g3` are excluded from several default-theme layout selectors.

This means a future change must preserve the separate theme paths and test the 700px/701px boundary explicitly. It must also check whether sticky navigation plus the safe-area padding causes excess top spacing after rotation.

### Preview goals

1. Keep search immediately discoverable without obscuring the library.
2. Keep tracker/folder navigation and account actions reachable with one hand on narrow screens.
3. Avoid horizontal overflow when tracker tabs, search and account controls are all present.
4. Preserve the existing visual identity and theme customisations; improve hierarchy before changing colour or effects.
5. Keep sticky navigation from covering focused controls or in-page anchors.

### First viewport matrix

| Viewport | What must be checked |
|---|---|
| 390 × 844 | Search row height, wrapping, touch targets, safe-area top |
| 700 × 900 | Exact narrow/wide breakpoint boundary |
| 768 × 1024 | iPad portrait: no cramped single-row controls |
| 1024 × 768 | iPad landscape: navigation density and sticky space |
| 1366 × 900 | Desktop single-row alignment and library content width |

An isolated static prototype now lives at `docs/navigation-preview.html`. It uses its own embedded CSS, does not load production assets, and is not linked from the live application. Its regression test checks the 701px layout boundary, narrow-screen horizontal navigation, touch target sizing, reduced-motion handling and standalone status. It is a layout exploration, not a screenshot-verified reproduction; compare it with the real app at the listed sizes before adopting any rules.


## First accessibility implementation (v1.16 preview branch)

The navigation shell now has an explicit `:focus-visible` treatment for tracker buttons, account buttons, and search controls. The indicator uses the active accent variable, a visible offset, and a contrasting halo so keyboard focus is not dependent on hover styling. A reduced-motion rule suppresses navigation-control transitions and animations when the operating-system preference requests reduced motion.

This is a narrow accessibility improvement, not a layout redesign. It preserves the existing navigation order, 701px breakpoint, sticky positioning, and theme-specific layout rules. Automated source-level regression tests cover the focus selector, outline and reduced-motion rule. Visual contrast and keyboard traversal still require browser and VoiceOver testing.


## Standalone navigation prototype (v1.16)

Added `docs/navigation-preview.html` as an isolated responsive prototype. The preview explores a compact brand/search row plus horizontally scrollable section navigation on narrow screens, changing to a single-row arrangement from 701px. It includes safe-area padding, visible keyboard focus, reduced-motion handling and touch-friendly navigation controls.

The page is intentionally self-contained: it has no production stylesheet or JavaScript dependencies and is not linked into `index.html`. It does not change the live site's appearance. A source-level regression test verifies the prototype remains standalone and retains its responsive/accessibility guardrails. Real browser screenshots and iPad Safari interaction testing remain outstanding.


## Navigation selector audit correction (v1.16)

A source-to-markup comparison found that the final wide-navigation CSS still referenced legacy selectors `#trk` and `.um`, while the current `index.html` navigation actually contains `.wm` (brand link), `.sch` (search), and `.nl` (section links). Those old selectors could not arrange the current navigation elements as intended.

The v1.16 branch now targets the actual markup for the 701px-and-up layout: brand first, search flexible in the middle, and section links at the end. The reduced-motion rule also covers the current brand and section controls. A regression test guards against reintroducing the obsolete selectors.

This is a branch-only correction. The static prototype remains separate, and the live site is unchanged. Real browser/iPad layout verification is still required before release.


## Floating-window reliability regression coverage (v1.16)

Expanded source-level tests now protect the current mobile visual-viewport origin handling, reflow on visual-viewport resize/scroll (including keyboard movement), and the shared recency-ordered stacking system for dialogs and nested floating panels. The compact 18px resize target remains guarded separately because the older 26px target could overlap footer actions.

These tests verify source contracts, not real rendering. iPad Safari checks are still required for keyboard focus, drag/tap interaction, two-finger scrolling, pinch resizing, footer hit targets and rotation. No live layout change is authorised by this prototype or test work.


## Settings dialog keyboard and focus baseline (v1.16)

A targeted accessibility audit found that Settings is a modeless dialog opened with `show()`, so the browser's native Escape-to-close behaviour for modal dialogs did not apply. Opening Settings also did not deliberately move keyboard focus into the dialog or return it to the opener when closed.

The development branch now moves focus to the Settings close control on open, closes the dialog on Escape, and restores focus to the original trigger when it still exists. Regression tests cover all three behaviours. This is an accessibility and interaction-reliability fix, not a visual redesign. Real keyboard and VoiceOver verification remains part of the manual release gate.


## Design-system foundation inventory (v1.16)

Added [`UI-DESIGN-SYSTEM-INVENTORY.md`](UI-DESIGN-SYSTEM-INVENTORY.md), a static map of the 11-layer stylesheet order, default palette tokens, the 11 named light/dark theme presets plus Custom, runtime theme overrides, contrast tokens, responsive breakpoints and viewport variables. It also records the preview/release workflow for visual changes. This is source-level documentation, not computed-style or screenshot verification; no CSS redesign or consolidation was performed.


## Visual foundation checkpoint — ready for preview implementation

The preparatory work for the visual phase is now in place:

- The 11-layer stylesheet ownership/order, default palette, runtime theme engine, all named presets, contrast tokens, viewport variables and responsive breakpoints are inventoried in `UI-DESIGN-SYSTEM-INVENTORY.md`.
- The navigation prototype is isolated from production markup and documents the 390×844, 700×900, 768×1024, 1024×768 and 1366×900 comparison matrix.
- Keyboard focus, Settings Escape/focus restoration, reduced motion, floating-window viewport reflow, stacking, pinch exclusions and resize-hit-area safeguards have regression coverage.
- The stylesheet order and documented override counts are now checked by an automated inventory test.
- The development and clean review branches both pass the complete regression suite; their 41-file snapshots are byte-for-byte aligned.

This checkpoint authorises beginning the next visual work as a preview-only branch exercise. It does **not** authorise a production redesign, merge or deployment. The next visual session should begin with the navigation/library overview, then compare screenshots across the documented viewport matrix and preserve the runtime theme variants. Real iPad Safari, desktop-browser and VoiceOver checks remain release gates.


## Library overview: first preview implementation (v1.16)

Added `docs/library-overview-preview.html` as a second standalone preview. It follows the real navigation/library structure more closely: brand and search, section links, compact reading summary, Showcase banner, folder tabs, advanced filters, sort and grid/list controls, plus a responsive sample title grid.

The prototype includes working local-only interactions for search, folder/status/genre/score filters, sorting, grid/list switching and a light/dark theme toggle. Its sample titles and artwork are illustrative only; no account, Supabase or library data is connected. It includes safe-area padding, a 701px navigation breakpoint, touch-sized controls, visible focus, reduced-motion and increased-contrast rules.

The preview is deliberately separate from `index.html` and all production CSS. It is an initial design direction, not an adopted production layout. Compare it against the real app at every viewport in the matrix and review its information density before changing production markup or styles.


### Preview review fixes

The library preview's first review pass tightened the mobile information density (compact horizontally scrollable summary metrics and a single-row library heading), raised primary touch controls to 44px, and fixed two interaction edge cases: filtered cards remain hidden in list mode, and the grid/list event handler is scoped to the view controls rather than every element carrying `data-view`. Regression checks now parse the inline script and verify all in-page anchor targets.
