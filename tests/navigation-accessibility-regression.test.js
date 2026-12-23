'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'css/11-ui-fixes.css'), 'utf8');
const settingsCss = fs.readFileSync(path.join(__dirname, '..', 'css/04-settings-nav.css'), 'utf8');

test('navigation controls expose a visible keyboard focus indicator', () => {
  assert.match(css, /html #nav :is\(\.nl button,\.wm,\.sch input,\.sch button\):focus-visible/);
  assert.match(css, /outline:2px solid var\(--acc,#60a5fa\)!important/);
  assert.match(css, /outline-offset:3px!important/);
});

test('navigation reduced-motion preference removes animated transitions', () => {
  assert.match(css, /@media\s*\(prefers-reduced-motion:reduce\)/);
  const start = css.indexOf('@media(prefers-reduced-motion:reduce)');
  assert.notEqual(start, -1);
  const block = css.slice(start);
  assert.match(block, /transition-duration:0s!important/);
  assert.match(block, /animation-duration:0\.01ms!important/);
});

test('wide navigation rules target the current brand, search and section markup',()=>{
  assert.match(css, /#nav \.wm\{order:1!important/);
  assert.match(css, /#nav \.sch\{order:2!important/);
  assert.match(css, /#nav \.nl\{order:3!important/);
  const wide=css.slice(css.indexOf('@media(min-width:701px)'),css.indexOf('\n}',css.indexOf('@media(min-width:701px)'))+2);
  assert.doesNotMatch(wide, /#trk|\.um/);
  assert.match(css, /:is\(\.wm,\.nl button,\.sch input,\.sch button\)/);
});


test('Settings and Data shortcut rows remain visibly interactive and keyboard accessible', () => {
  assert.match(settingsCss, /\.opt \.um-row:hover\{/);
  assert.match(settingsCss, /\.opt \.um-row:focus-visible\{/);
  assert.match(settingsCss, /outline:2px solid var\(--acc,#66e3f5\)/);
  assert.match(settingsCss, /\.opt \.um-row\{[\s\S]*?cursor:pointer/);
});
