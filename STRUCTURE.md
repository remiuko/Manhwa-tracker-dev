# Manhwa shelf - file structure

index.html          markup only (nav, library, showcase, dialogs) + the tiny inline error handler
sw.js               service worker (bump VER on every deploy; list every css/js file in SHELL)
manifest.json       unchanged
IMG_0708-0710.png   unchanged

css/   loaded in numeric order - later files override earlier ones, so keep the order
js/    loaded in numeric order - they share globals, so keep the order

## css/
- 01-base.css
- 02-design-system.css
- 03-arena-visibility-titlepage.css
- 04-settings-nav.css
- 05-dialogs-anilist-auth.css
- 06-studio-trackers.css
- 07-glass.css
- 08-fx-layout-polish.css
- 09-windows.css
- 10-notion-editor.css
- 11-ui-fixes.css

## js/
- 01-core.js
- 02-storage-sync.js
- 03-library-render.js
- 04-import-export.js
- 05-reviews-insights.js
- 06-showcase.js
- 07-settings-theme-data.js
- 08-anilist-backup-reminder.js
- 09-edit-form.js
- 10-popup-behaviour.js
- 11-announce-undo-titlepage.js
- 12-arena.js
- 13-visibility.js
- 14-studio-trackers.js
- 15-covers-find-dialog.js
- 16-number-boxes.js
- 17-match-showcase.js
- 18-webgl-sky.js
- 19-glass-header.js
- 20-fx-controls.js
- 21-ui-pass.js
- 22-window-manager.js
- 23-notion-editor.js
- 24-scroll-flag.js
- 25-showcase-add-tap.js

## Rules of thumb
- New feature: add css/NN-name.css and js/NN-name.js, add the <link>/<script> to index.html in order, add both to SHELL in sw.js, bump VER.
- Fixing something: edit the file that owns it. The *-fixes / ui-pass files are older patch layers; fold their rules into the owning file when you touch them.
- Scripts are plain (non-module) scripts: top-level const/let/function are shared across files.
