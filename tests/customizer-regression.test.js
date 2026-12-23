'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'js/23-notion-editor.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/10-notion-editor.css'), 'utf8');

test('global Workspace customisation entry point is available from every app page', () => {
  for (const token of ['nx_customize', 'nx_customizer', 'Workspace', 'Ctrl/⌘ + Shift + E', 'Customise workspace'])
    assert.ok(js.includes(token), 'missing Workspace entry point: ' + token);
  assert.match(js, /document\.body\.append\(nxButton\)/);
});

test('Workspace preferences persist and update the live library layout', () => {
  for (const token of ['shelf.dev.customizer.v1', 'nxSave', 'nxApply', '--nx-content-width', '--nx-card-min', '--nx-card-gap', '--nx-radius', '--nx-font-scale', '--nx-nav-font', '--nx-cover-ratio', 'nxCoverFit', 'nxDensity'])
    assert.ok(js.includes(token), 'missing Workspace behaviour: ' + token);
  assert.match(css, /var\(--nx-grid-template/);
});

test('Workspace controls use compact responsive styling without a legacy tab rail', () => {
  for (const token of ['#nx_customizer', '.nx-c-options', '.nx-c-switches', '@media(max-width:620px)'])
    assert.ok(css.includes(token), 'missing Workspace style: ' + token);
  assert.doesNotMatch(js, /data-nx-tab=/);
});

test('Workspace editor script passes the Node syntax parser', () => {
  const result = spawnSync(process.execPath, ['--check', path.join(root, 'js/23-notion-editor.js')], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('cover shape presets update the Library through the shared ratio variable', () => {
  for (const token of ["coverRatio:'hybrid'", "hybrid:'5/6'", '--nx-cover-ratio', 'nxCoverFit'])
    assert.ok(js.includes(token), 'missing cover shape behaviour: ' + token);
  assert.ok(css.includes('#list .cv{aspect-ratio:var(--nx-cover-ratio,5/6)!important;'));
  assert.match(css, /html\[data-nx-cover-fit="contain"\]/);
});

test('Workspace keeps the page modeless and traps then restores keyboard focus', () => {
  for (const token of ['nxReturnFocus=document.activeElement', 'if(!p.open)p.show()', "e.key!=='Tab'", 'e.shiftKey', 'nxReturnFocus.focus({preventScroll:true})'])
    assert.ok(js.includes(token), 'missing Workspace accessibility behaviour: ' + token);
  assert.doesNotMatch(js, /document\.body\.style\.overflow\s*=\s*['"]hidden/);
  assert.match(js, /const focusable=\$\$\(/);
  assert.match(js, /\.filter\(el=>!el\.hidden&&el\.getClientRects\(\)\.length\)/);
});

test('Library grid stays responsive and consumes the minimum card-width preference', () => {
  assert.match(js, /card:160/);
  assert.match(js, /--nx-grid-template/);
  assert.match(css, /grid-template-columns:repeat\(auto-fill,minmax\(var\(--nx-card-min,160px\),1fr\)\)/);
  assert.match(css, /@media\(max-width:620px\)/);
});
