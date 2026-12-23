# Manhwa Shelf — UI design-system inventory

**Status:** static foundation inventory for the v1.16 preview branch. No visual redesign or production stylesheet consolidation is authorised by this document.

## Stylesheet order and ownership

`index.html` loads the numbered stylesheets in this order. Later files intentionally override earlier rules, so order is part of the design system.

| File | Primary responsibility |
|---|---|
| `01-base.css` | Base document/layout rules, shared structural defaults and legacy theme fallbacks |
| `02-design-system.css` | Core dark editorial palette, components, cards, controls and Showcase layout |
| `03-arena-visibility-titlepage.css` | Arena, visibility controls and title-page presentation |
| `04-settings-nav.css` | Settings, navigation and related account/profile surfaces |
| `05-dialogs-anilist-auth.css` | Dialogs, AniList and authentication surfaces |
| `06-studio-trackers.css` | Studio and tracker components |
| `07-glass.css` | Glass/effect layer and many high-specificity visual overrides |
| `08-fx-layout-polish.css` | Full-width layout, effects and final spacing polish |
| `09-windows.css` | Floating-window grip, resize and interaction affordances |
| `10-notion-editor.css` | Notion-style editor |
| `11-ui-fixes.css` | Final compatibility, contrast, focus, reduced-motion and targeted UI corrections |

The 11-file order must remain unchanged unless every affected component and theme is checked. The final two visual layers are especially override-heavy: a source scan found 120 `!important` declarations in `07-glass.css` and 128 in `11-ui-fixes.css` (comments excluded). These are tracing targets, not a reason to remove declarations indiscriminately.

## Core palette and runtime theme contract

The default design-system palette in `02-design-system.css` defines:

| Token | Default value | Role |
|---|---|---|
| `--bg` | `#0F131A` | Main page background |
| `--surf` | `#161B24` | Surface/card background |
| `--well` | `#11151C` | Recessed surface |
| `--line` / `--ln` | `#242C3A` | Borders and separators |
| `--t1` / `--tx` | `#F1F5F9` | Primary text |
| `--t2` | `#94A3B8` | Secondary text |
| `--t3` | `#64748B` | Subtle text |
| `--g` / `--gd` | `#22C55E` / `#16A34A` | Positive/success accents |
| `--am` / `--rd` | `#F59E0B` / `#EF4444` | Warning/error accents |
| `--r` | `6px` | Base radius |
| `--font` | Inter/Geist/system stack | Main type stack |

The Settings theme engine in `js/07-settings-theme-data.js` applies the saved palette by injecting `#um_theme` into the document head. It overrides the shared variables with `!important`, so later visual work must account for these runtime theme overrides rather than relying only on stylesheet declarations. That injected style is a runtime layer rather than relying only on stylesheet declarations, so later visual work must account for these runtime theme overrides. The applied variable contract is `--bg`, `--surf`, `--well`, `--line`, `--ln`, `--acc`, `--t1`, `--tx`, `--t2`, `--t3` and `--acc2`; it also sets `color-scheme` and the page/nav background.

### Theme presets

The theme engine contains 11 named presets, each with light and dark palettes:

- Main
- Comick
- MangaDex
- Bato.to
- Tappytoon
- Ink / Paper Sepia
- GitHub
- Notion
- Letterboxd
- Spotify
- Twitter / X (Dim)

There is also a Custom palette. Most presets provide six base colours; the theme builder derives the recessed surface and border colours, and maps primary/secondary text and accent colours. Main dark supplies the full eight-value palette directly. The Custom palette supplies fewer values and relies on the theme engine's luminance-based text fallbacks. Preserve this derivation and both colour schemes when changing components.

The contrast guard in `11-ui-fixes.css` defines `--guard-surface`, `--guard-surface-strong`, `--guard-border`, `--guard-text`, `--guard-text-muted` and `--guard-text-subtle`. A `prefers-contrast: more` block deliberately overrides several of these values. Those repeated definitions are intentional accessibility variants.

## Responsive and viewport contract

The current CSS stack contains these distinct width breakpoints:

`480, 520, 560, 600, 700, 701, 760, 900, 1280, 2000px`.

The 700px/701px boundary is especially important: the navigation's wide single-row layout begins at 701px. Future changes must test both sides of that exact boundary and the iPad widths separately; do not collapse breakpoints just because they are close.

The UI also has runtime viewport variables:

- `--vvh` and `--vvt` are written by `js/10-popup-behaviour.js` from `window.visualViewport` to help dialogs respond to the on-screen keyboard.
- `--scm-ah` and `--scm-sh` are written by Settings/Showcase logic to size the Showcase area from the available viewport.
- `--fw-pad` controls the full-width layout's responsive side padding.

The floating-window manager in `js/22-window-manager.js` separately uses visual-viewport offsets and clamps window geometry. Its executable regression tests cover offset-aware clamping and very small visible viewports. Keep these JS/CSS responsibilities coordinated; changing only one side can reintroduce keyboard, rotation or overflow problems.

## Existing accessibility baseline

The v1.16 branch already contains source-level foundations for:

- keyboard-visible focus on current navigation controls and dialog close controls;
- Settings Escape dismissal and focus restoration to its opener;
- reduced-motion handling in the navigation/effect layer;
- increased-contrast guard tokens;
- floating-window pinch exclusions for controls and scrollable content;
- viewport reflow without overwriting remembered preferred geometry;
- compact resize-grip hit area to reduce footer overlap.

These are not substitutes for manual Safari/iPad and VoiceOver validation. The preview prototype is standalone and is not linked into `index.html`.

## Required workflow for visual changes

1. Trace the target component through all 11 stylesheets, its current markup and its runtime theme rules.
2. Record the relevant theme variants, responsive breakpoints, focus/hover/disabled states and reduced-motion/contrast behaviour before changing CSS.
3. Make visual work in the preview branch only; do not merge or deploy directly to `main`.
4. Compare screenshots at 390×844, 700×900, 768×1024, 1024×768 and 1366×900, including both sides of the 701px breakpoint.
5. Run the complete regression suite and manually verify keyboard, touch, VoiceOver, rotation and data-preservation workflows before release.

This inventory is a static source audit. It does not claim computed-style inspection, pixel-perfect reproduction or real-device rendering validation. Avoid broad CSS consolidation until browser screenshots and theme-specific regression checks are available.
