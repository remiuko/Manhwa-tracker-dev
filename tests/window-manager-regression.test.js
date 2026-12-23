'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/22-window-manager.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/09-windows.css'), 'utf8');
const uiFixes = fs.readFileSync(path.join(root, 'css/11-ui-fixes.css'), 'utf8');
const notionCss = fs.readFileSync(path.join(root, 'css/10-notion-editor.css'), 'utf8');
const uiPass = fs.readFileSync(path.join(root, 'js/21-ui-pass.js'), 'utf8');

test('resize grip keeps a compact hit area away from most footer controls', () => {
  assert.match(source, /z\.style\.setProperty\('width', '18px'/);
  assert.match(source, /z\.style\.setProperty\('height', '18px'/);
  assert.match(source, /z\.style\.setProperty\('margin', '-18px 0 0 auto'/);
  assert.match(source, /if \(t\.closest\('\.wmx-rz'\)\) return \{ el, mode: 'rz'/);
});

test('pinch excludes controls and scrollable content, and only blocks native gestures after engagement', () => {
  assert.match(source, /t\.closest\(IA \+ ',\[data-no-window-pinch\]'\)/);
  assert.match(source, /n\.scrollHeight > n\.clientHeight \+ 2/);
  assert.match(source, /if \(P && P\.on\) e\.preventDefault\(\)/);
  assert.match(source, /if \(!P\.on\) \{ if \(!ex\) return; P\.on = true/);
});

test('viewport reflow clamps visible windows without overwriting remembered preferred geometry', () => {
  const start = source.indexOf('function reflowVisibleWindows()');
  const end = source.indexOf('let reflowQueued', start);
  assert.notEqual(start, -1);
  assert.notEqual(end, -1);
  const reflow = source.slice(start, end);
  assert.match(reflow, /const g = d\.id && validGeometry\(saved\[d\.id\]\) \? saved\[d\.id\] : s\.preferred/);
  assert.match(reflow, /place\(d, c\.L, c\.T, c\.W, c\.H\)/);
  assert.doesNotMatch(reflow, /remember\(/);
});

test('drag click suppression is limited to the moved window and expires quickly', () => {
  assert.match(source, /if \(a\.moved\) \{ swallow = \{ el: a\.el, until: Date\.now\(\) \+ 120 \}; remember\(a\.el\) \}/);
  assert.match(source, /block\.until >= Date\.now\(\)/);
  assert.match(source, /block\.el\.contains\(e\.target\)/);
  assert.match(source, /e\.stopImmediatePropagation\(\); e\.preventDefault\(\)/);
});

test('window CSS preserves touch-specific drag and resize affordances', () => {
  assert.match(css, /\.wmx-bar[^{]*\{[^}]*touch-action:none/);
  assert.match(css, /\.wmx-rz[^{]*\{[^}]*touch-action:none/);
});


test('visual viewport offsets are included when clamping floating windows around the on-screen keyboard',()=>{
  assert.match(source,/L:\s*vv\s*&&\s*Number\.isFinite\(vv\.offsetLeft\)\s*\?\s*vv\.offsetLeft\s*:\s*0/);
  assert.match(source,/T:\s*vv\s*&&\s*Number\.isFinite\(vv\.offsetTop\)\s*\?\s*vv\.offsetTop\s*:\s*0/);
  const clamp=source.slice(source.indexOf('const clampRect ='),source.indexOf('const validGeometry'));
  assert.match(clamp,/b\.L\s*\+\s*8/);
  assert.match(clamp,/b\.T\s*\+\s*8/);
  assert.match(source,/vv\.addEventListener\('resize',\s*scheduleReflow/);
  assert.match(source,/vv\.addEventListener\('scroll',\s*scheduleReflow/);
});

test('stack ordering promotes the most recently selected dialog or registered panel',()=>{
  const start=source.indexOf('const STACK_BASE =');
  const end=source.indexOf('function removeFromStack',start);
  const context={document:{getElementById:()=>null},PANELS:'.scsb,#more,[data-window-panel]'};
  vm.runInNewContext(source.slice(start,end)+';globalThis.stack=stack;globalThis.bringToFront=bringToFront;',context);
  const make=()=>({matches:()=>true,style:{setProperty(k,v){this[k]=v}}});
  const first=make(),second=make(),future=make();
  context.bringToFront(first);context.bringToFront(second);context.bringToFront(future);context.bringToFront(first);
  assert.deepEqual(Array.from(context.stack),[second,future,first]);
  assert.equal(first.style['z-index'],'2147483252');
  assert.equal(second.style['z-index'],'2147483250');
});

test('all floating interfaces share one recency-ordered stack and support future panel registration',()=>{
  assert.ok(source.includes("const PANELS = '.scsb,#more,[data-window-panel]';"));
  assert.ok(source.includes('const STACK_BASE = 2147483250;'));
  assert.ok(uiFixes.includes('html body .pop{z-index:2147483350!important}'));
  assert.ok(notionCss.includes('#nx_k{position:fixed;inset:0;z-index:2147483400;'), 'command palette remains above managed windows and utility popups');
  assert.ok(source.includes('const STACK_BASE = 2147483250;'), 'managed windows must stack above fixed utility popups');
  assert.ok(source.includes('stack.push(owner)'));
  assert.ok(source.includes('if (el.matches && el.matches(PANELS)) return el;'));
  assert.ok(source.includes("addEventListener('focusin', front, true);"));
  assert.ok(source.includes('node.querySelectorAll(PANELS).forEach(watch)'));
  assert.ok(source.includes("if (node.matches('dialog[open]')) prepare(node)"));
  assert.ok(source.includes("node.querySelectorAll('dialog[open]').forEach(prepare)"));
});

test('Palette is portalled out of Showcase stacking context and restored when closed',()=>{
  assert.ok(source.includes('document.body.append(palette)'));
  assert.ok(source.includes("const r = showcase && showcase.getBoundingClientRect()"));
  assert.ok(source.includes("palette.classList.add('wmx-portal')"));
  assert.ok(source.includes('function restorePalette()'));
  assert.ok(source.includes('studio.insertBefore(palette'));
  assert.ok(source.includes('bringToFront(palette)'));
  assert.ok(css.includes('.scsb.wmx-portal{position:fixed!important'));
  assert.ok(css.includes('background:rgba(16,13,16,.95)!important'));
  assert.ok(css.includes('backdrop-filter:blur(22px)'));
  assert.ok(uiPass.includes("t.closest('#sc,.scsb,#rg_ui,dialog,#nav,.pop,#selbar')"), 'outside-click handling must treat the portalled Palette as inside');
});

function clampFor(viewport){
  const start=source.indexOf('const clampRect =');
  const end=source.indexOf('const validGeometry',start);
  assert.ok(start>=0&&end>start,'viewport clamp helper exists');
  const context={view:()=>viewport};
  vm.runInNewContext(source.slice(start,end)+';globalThis.clampRect=clampRect;',context);
  return context.clampRect;
}

test('window geometry clamps against visual viewport offsets and available dimensions',()=>{
  const clamp=clampFor({L:20,T:30,W:300,H:400});
  assert.deepEqual(JSON.parse(JSON.stringify(clamp(-100,-100,500,500))),{L:28,T:38,W:284,H:384});
  assert.deepEqual(JSON.parse(JSON.stringify(clamp(200,300,260,160))),{L:52,T:262,W:260,H:160});
});

test('very small visible viewports reduce minimum window dimensions instead of overflowing',()=>{
  const clamp=clampFor({L:12,T:18,W:180,H:140});
  assert.deepEqual(JSON.parse(JSON.stringify(clamp(0,0,260,160))),{L:20,T:26,W:164,H:124});
});


test('floating panels restore preferred geometry after temporary viewport constraints',()=>{
  const start=source.indexOf('document.querySelectorAll(PANELS).forEach(el => {',source.indexOf('function reflowVisibleWindows()'));
  const end=source.indexOf('    });',start)+7;
  const panels=source.slice(start,end);
  assert.match(panels,/const g = s\.preferred \|\| \(s\.preferred = \{ l: r\.left, t: r\.top, w: r\.width, h: r\.height \}\)/);
  assert.match(panels,/clampRect\(g\.l, g\.t, g\.w, g\.h\)/);
  assert.match(source,/if \(!isDlg\(el\)\) \{[\s\S]*?s\.preferred = \{ l: r\.left, t: r\.top, w: r\.width, h: r\.height \}/);
  assert.match(source,/if \(a\.moved\) \{ swallow = \{ el: a\.el, until: Date\.now\(\) \+ 120 \}; remember\(a\.el\) \}/);
});


test('Showcase is not promoted as a proxy for the Palette window', () => {
  assert.ok(!source.includes('scOwner'));
  assert.ok(source.includes('const palette = studio && studio.querySelector'));
  assert.ok(source.includes('bringToFront(palette)'));
});
