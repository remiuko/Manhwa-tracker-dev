'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('design-system inventory preserves the actual 11-layer stylesheet load order',()=>{
  const html=read('index.html');
  const inventory=read('docs/UI-DESIGN-SYSTEM-INVENTORY.md');
  const actual=[...html.matchAll(/href="css\/(\d{2}-[^"]+\.css)"/g)].map(match=>match[1]);
  const expected=[
    '01-base.css','02-design-system.css','03-arena-visibility-titlepage.css',
    '04-settings-nav.css','05-dialogs-anilist-auth.css','06-studio-trackers.css',
    '07-glass.css','08-fx-layout-polish.css','09-windows.css','10-notion-editor.css','11-ui-fixes.css'
  ];
  assert.deepEqual(actual,expected);
  for(const file of expected)assert.ok(inventory.includes(file),`inventory records ${file}`);
});

test('documented high-specificity override counts match the current source stylesheets',()=>{
  const stripComments=value=>value.replace(/\/\*[\s\S]*?\*\//g,'');
  const glass=(stripComments(read('css/07-glass.css')).match(/!important/g)||[]).length;
  const fixes=(stripComments(read('css/11-ui-fixes.css')).match(/!important/g)||[]).length;
  const inventory=read('docs/UI-DESIGN-SYSTEM-INVENTORY.md');
  assert.equal(glass,120);
  assert.equal(fixes,128);
  assert.match(inventory,/120 `!important` declarations/);
  assert.match(inventory,/128 in `11-ui-fixes\.css`/);
});

test('design-system inventory records palette tokens and runtime theme contract',()=>{
  const css=read('css/02-design-system.css');
  const theme=read('js/07-settings-theme-data.js');
  const inventory=read('docs/UI-DESIGN-SYSTEM-INVENTORY.md');
  for(const token of ['--bg','--surf','--well','--line','--t1','--t2','--t3','--g','--am','--rd','--r','--font'])
    assert.ok(css.includes(token),`source token ${token} exists`);
  for(const preset of ['Main','Comick','MangaDex','Bato.to','Tappytoon','Ink / Paper Sepia','GitHub','Notion','Letterboxd','Spotify','Twitter / X'])
    assert.ok(theme.includes(preset),`runtime theme preset ${preset} exists`);
  assert.ok(theme.includes('um_theme'));
  assert.match(inventory,/runtime theme overrides rather than relying only on stylesheet declarations/);
  assert.match(inventory,/prefers-contrast: more/);
});
