'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','js/07-settings-theme-data.js'),'utf8');

test('Settings moves keyboard focus into the modeless dialog when it opens',()=>{
  const modal=source.slice(source.indexOf('function modal(p){'),source.indexOf('const refresh=',source.indexOf('function modal(p){')));
  assert.match(modal,/const opening=!dlg\.open/);
  assert.match(modal,/if\(opening\)returnFocus=document\.activeElement/);
  assert.match(modal,/dlg\.show\(\)/);
  assert.match(modal,/dlg\.querySelector\('\[data-x\]'\)/);
  assert.match(modal,/target\.focus\(\{preventScroll:true\}\)/);
});

test('Escape dismisses Settings instead of leaving its modeless dialog open',()=>{
  const start=source.indexOf("dlg.addEventListener('keydown'");
  const end=source.indexOf("dlg.addEventListener('close'",start);
  assert.ok(start>=0&&end>start,'Settings key handler exists');
  const handler=source.slice(start,end);
  assert.match(handler,/e\.key!=='Escape'/);
  assert.match(handler,/e\.preventDefault\(\)/);
  assert.match(handler,/e\.stopPropagation\(\)/);
  assert.match(handler,/dlg\.close\(\)/);
});

test('closing Settings restores focus to the element that opened it when it still exists',()=>{
  const start=source.indexOf("dlg.addEventListener('close'");
  const end=source.indexOf("me.addEventListener",start);
  assert.ok(start>=0&&end>start,'Settings close handler exists');
  const handler=source.slice(start,end);
  assert.match(handler,/const target=returnFocus;returnFocus=null/);
  assert.match(handler,/target&&target\.isConnected&&typeof target\.focus==='function'/);
  assert.match(handler,/target\.focus\(\{preventScroll:true\}\)/);
});
