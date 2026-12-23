'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const preview=fs.readFileSync(path.join(__dirname,'..','docs/navigation-preview.html'),'utf8');

test('navigation preview is standalone and does not load production assets',()=>{
  assert.match(preview, /<meta name="viewport"/);
  assert.match(preview, /aria-label="Preview main navigation"/);
  assert.doesNotMatch(preview, /<script|<link[^>]+stylesheet|src=["'](?:\.\.\/)?(?:js|css)\//i);
});

test('navigation preview preserves narrow and wide layout modes',()=>{
  assert.match(preview, /grid-template-columns:auto minmax\(0,1fr\)/);
  assert.match(preview, /@media\(min-width:701px\)/);
  assert.match(preview, /overflow-x:auto/);
  assert.match(preview, /min-height:44px/);
  assert.match(preview, /prefers-reduced-motion:reduce/);
});
