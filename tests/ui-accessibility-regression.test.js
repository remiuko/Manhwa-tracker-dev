'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const css=fs.readFileSync(path.join(__dirname,'..','css/11-ui-fixes.css'),'utf8');

test('dialog close controls retain visible keyboard focus indicators',()=>{
  const start=css.indexOf('html:root dialog button[aria-label="Close"]:focus:not(:focus-visible)');
  const end=css.indexOf('}',start);
  assert.ok(start>=0&&end>start,'mouse-only focus suppression is retained for close controls');
  const rule=css.slice(start,end);
  const selectors=rule.slice(0,rule.indexOf('{')).split(',');
  assert.ok(selectors.length>=7,'all dialog close-control variants are covered');
  assert.ok(selectors.every(selector=>selector.trim().endsWith(':focus:not(:focus-visible)')),
    'the suppression must never target keyboard-visible focus');
  const globalFocus=fs.readFileSync(path.join(__dirname,'..','css/02-design-system.css'),'utf8');
  assert.match(globalFocus,/:focus-visible\s*\{[^}]*outline:2px solid/s);
});

test('all close-control variants use mouse-only focus suppression',()=>{
  const start=css.indexOf('html:root dialog button[aria-label="Close"]:focus:not(:focus-visible)');
  const end=css.indexOf('}',start);
  assert.ok(start>=0&&end>start,'close-control rule exists');
  const rule=css.slice(start,end);
  for(const selector of ['button[aria-label="Close"]','header>button','[data-x]','[data-alx]','[data-aux]','[data-dpx]','.nx-x'])
    assert.ok(rule.includes(selector+':focus:not(:focus-visible)'),selector+' keeps keyboard focus');
});
