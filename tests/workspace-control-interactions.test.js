'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const workspace = fs.readFileSync(path.join(root, 'js/23-notion-editor.js'), 'utf8');
const studio = fs.readFileSync(path.join(root, 'js/14-studio-trackers.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/10-notion-editor.css'), 'utf8');

test('Workspace renders separate Library and Title Page control sets', () => {
  assert.ok(workspace.includes('<h3 id="nx_c_title">Workspace<small>Customise your Library and Title Page</small></h3>'));
  assert.ok(workspace.includes('<footer class="nx-c-foot"><button type="button" data-nx-reset>Reset</button><button type="button" class="main" data-nx-close>Done</button></footer>'));
  assert.ok(css.includes("#nx_customizer .nx-c-head h3 small"));
  assert.ok(css.includes("#nx_customizer .nx-c-foot button.main"));
  assert.ok(css.includes("color-mix(in srgb,var(--acc)"));

  assert.ok(workspace.includes('const nxOnTitlePage=()=>'));
  assert.match(workspace, /if\(nxOnTitlePage\(\)\)/);
  assert.ok(workspace.includes('<h3>Title Page</h3>'));
  assert.ok(workspace.includes('<h3>Library</h3>'));
  for (const key of ['pageWidth', 'pageAside', 'pageColumnGap', 'pageCoverWidth', 'pageSectionGap'])
    assert.ok(workspace.includes("['" + key + "'"), 'missing Title Page slider ' + key);
  assert.ok(workspace.includes("tiles('pageLayout'"));
  assert.ok(workspace.includes('data-nx-action="page-layout"'));
  assert.ok(workspace.includes("window.STUDIO.openLayout()"));
});

test('Title Page sliders write to real page CSS properties', () => {
  const bindings = {
    pageWidth: '--nx-page-width',
    pageAside: '--nx-page-aside-width',
    pageColumnGap: '--nx-page-column-gap',
    pageCoverWidth: '--nx-page-cover-width',
    pageSectionGap: '--nx-page-section-gap'
  };
  for (const [key, property] of Object.entries(bindings)) {
    assert.ok(workspace.includes("['" + property + "',nxCfg." + key + "+'px']"), key + ' must be applied');
    assert.ok(css.includes('var(' + property), property + ' must affect the Title Page');
    assert.ok(workspace.includes(key + ":'px'"), key + ' must display its unit');
  }
  assert.ok(css.includes('#page[data-nx-page-layout="stacked"] .cols'));
  assert.ok(css.includes('#page .hd .cv{width:var(--nx-page-cover-width,112px)!important}'));
});

test('Workspace slider, choice, toggle, select, reset, close and page-layout actions have handlers', () => {
  for (const selector of [
    "[data-nx-value]", "[data-nx-choice]", "[data-nx-toggle]",
    "[data-nx-select]", "[data-nx-reset]", "[data-nx-close]",
    '[data-nx-action="page-layout"]'
  ]) assert.ok(workspace.includes(selector), 'missing handler selector ' + selector);
  assert.match(workspace, /nxCfg\[k\]=Number\(i\.value\)/);
  assert.match(workspace, /nxCfg\[choice\.dataset\.nxChoice\]=choice\.dataset\.nxOption/);
  assert.match(workspace, /nxCfg\[i\.dataset\.nxToggle\]=i\.checked/);
  assert.match(workspace, /nxCfg\[i\.dataset\.nxSelect\]=Number\(i\.value\)/);
  assert.match(workspace, /p\.addEventListener\('change',e=>\{const i=e\.target;if\(i\.matches\('\[data-nx-select\]'\)\)/);
  assert.match(workspace, /const keys=nxOnTitlePage\(\)\?NX_PAGE_KEYS:NX_LIBRARY_KEYS/);
  assert.match(workspace, /keys\.forEach\(k=>nxCfg\[k\]=NX_DEFAULT\[k\]\)/);
  assert.match(workspace, /nxSave\(\);nxApply\(\)/);
});

test('nxApply selects the correct content width and applies Title Page settings in each route', () => {
  const start = workspace.indexOf('function nxApply(){');
  const end = workspace.indexOf('\n  const nxOnTitlePage', start);
  assert.ok(start >= 0 && end > start);
  const snippet = workspace.slice(start, end) + '\nglobalThis.runApply=nxApply;';
  function run(hash) {
    const values = {};
    const page = { hidden: false, dataset: {} };
    const context = {
      nxCfg: {
        width: 1180, card: 160, gap: 14, rowGap: 24, radius: 8, font: 100,
        pageGap: 18, coverZoom: 100, coverBrightness: 100, coverSaturation: 100,
        coverContrast: 100, coverPosition: 50, border: 35, shadow: 55,
        pageWidth: 1460, pageAside: 360, pageColumnGap: 24, pageCoverWidth: 180,
        pageSectionGap: 20, navScale: 100, titleScale: 100, titleLines: 2,
        titleWeight: 600, titleSpacing: 0, titleLineHeight: 125, hoverLift: 4,
        density: 'comfortable', coverFit: 'cover', coverRatio: 'hybrid',
        showBadges: true, showChapters: true, showTitle: true, pageLayout: 'stacked'
      },
      document: { documentElement: { style: { setProperty(k, v) { values[k] = v; } }, dataset: {} } },
      location: { hash },
      $: () => page
    };
    vm.runInNewContext(snippet, context);
    context.runApply();
    return { values, page };
  }
  const title = run('#t-12');
  assert.equal(title.values['--nx-content-width'], '1460px');
  assert.equal(title.values['--nx-page-aside-width'], '360px');
  assert.equal(title.values['--nx-page-cover-width'], '180px');
  assert.equal(title.page.dataset.nxPageLayout, 'stacked');
  const library = run('#library');
  assert.equal(library.values['--nx-content-width'], '1180px');
});

test('Title Page layout editor exposes handlers for every generated button and slider', () => {
  const actions = ['layout', 'toggle', 'reset', 'resetlay', 'up', 'down', 'hide', 'cfg', 'trackers', 'trclose', 'tradd', 'trdel'];
  for (const action of actions) {
    assert.ok(studio.includes("act==='" + action + "'"), 'missing Title Page action: ' + action);
  }
  for (const action of ['style', 'open', 'h', 'w', 'color', 'reset', 'close'])
    assert.ok(studio.includes("'" + action + "'"), 'missing block editor action: ' + action);
  assert.match(studio, /if\(r\) \{ setB\('h',r\.value\); return \}/);
  assert.match(studio, /setB\('color',e\.target\.value\)/);
  assert.match(studio, /if\(lc\) \{/);
  assert.match(studio, /if\(tb\) \{ curT=tb\.dataset\.trk/);
  assert.match(studio, /if\(!x\|\|TR\.length<2\) return/);
});

test('Title Page block sliders and buttons update and persist the selected block', () => {
  const applyStart = studio.indexOf('function applyBlock(el) {');
  const applyEnd = studio.indexOf('\nfunction decorate()', applyStart);
  const setStart = studio.indexOf('function setB(k,v) {');
  const setEnd = studio.indexOf('\n}', setStart) + 2;
  assert.ok(applyStart >= 0 && applyEnd > applyStart && setStart >= 0 && setEnd > setStart);
  const snippet = studio.slice(applyStart, applyEnd) + '\n' + studio.slice(setStart, setEnd) + '\nglobalThis.applySetting=setB;';
  let saved = false;
  const block = {
    dataset: { blk: 'journey' },
    matches() { return false; },
    style: { maxHeight: '', overflowY: '', width: '', setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
    classList: { toggle() {}, remove() {}, add() {} }
  };
  const context = {
    LAY: { blocks: {} }, cfgId: 'journey',
    saveLay() { saved = true; },
    pg() { return { querySelector() { return block; } }; }
  };
  vm.runInNewContext(snippet, context);
  context.applySetting('h', 240);
  assert.equal(context.LAY.blocks.journey.h, 240);
  assert.equal(block.style.maxHeight, '240px');
  assert.equal(block.style.overflowY, 'auto');
  context.applySetting('w', 75);
  assert.equal(context.LAY.blocks.journey.w, 75);
  assert.equal(block.style.width, '75%');
  context.applySetting('color', '#123456');
  assert.equal(context.LAY.blocks.journey.style, 'colour');
  assert.equal(block.style['--lc'], '#123456');
  context.applySetting('style', 'plain');
  assert.equal(context.LAY.blocks.journey.style, 'plain');
  context.applySetting('open', 'always');
  assert.equal(context.LAY.blocks.journey.open, 'always');
  assert.equal(saved, true);
});

function workspaceHandler(eventName, isTitlePage = true) {
  const marker = "p.addEventListener('" + eventName + "',e=>{";
  const start = workspace.indexOf(marker);
  assert.ok(start >= 0, 'missing ' + eventName + ' event listener');
  const bodyStart = start + marker.indexOf('e=>{');
  const endMarker = eventName === 'change' ? '\n      p.addEventListener(\'keydown\'' : '\n      });';
  const end = workspace.indexOf(endMarker, bodyStart);
  assert.ok(end > bodyStart, 'could not isolate ' + eventName + ' handler');
  let snippet = workspace.slice(bodyStart, end);
  if (eventName === 'change') snippet = snippet.replace(/\);\s*$/, '');
  else snippet += '}';
  let saved = 0, applied = 0, drawn = 0, closed = false, toastMessage = '', openedLayout = false;
  const context = {
    nxCfg: { pageWidth: 1180, width: 1180, showTitle: true, titleLines: 2, pageLayout: 'columns' },
    nxFormat: (key, value) => String(value),
    nxSave() { saved++; },
    nxApply() { applied++; },
    nxDraw() { drawn++; },
    nxClose() { closed = true; },
    nxOnTitlePage() { return isTitlePage; },
    NX_PAGE_KEYS: ['pageWidth', 'pageLayout'],
    NX_LIBRARY_KEYS: ['width', 'showTitle', 'titleLines'],
    NX_DEFAULT: { pageWidth: 1180, pageLayout: 'columns', width: 1180, showTitle: true, titleLines: 2 },
    toast(message) { toastMessage = message; },
    window: { STUDIO: { openLayout() { openedLayout = true; } } }
  };
  Object.defineProperties(context, {
    saved: { get: () => saved }, applied: { get: () => applied }, drawn: { get: () => drawn },
    closed: { get: () => closed }, toastMessage: { get: () => toastMessage },
    openedLayout: { get: () => openedLayout }
  });
  vm.runInNewContext('globalThis.handle=('+snippet+');', context);
  return context;
}

test('Every Library and Title Page slider updates its value, output, storage and live styling', () => {
  const keys = [
    'width','card','gap','rowGap','pageGap','radius','font','titleScale','titleWeight',
    'titleSpacing','titleLineHeight','coverZoom','coverBrightness','coverSaturation',
    'coverContrast','coverPosition','border','shadow','hoverLift','navScale',
    'pageWidth','pageAside','pageColumnGap','pageCoverWidth','pageSectionGap'
  ];
  for (const key of keys) {
    const slider = workspaceHandler('input');
    const value = key === 'titleSpacing' ? '0.05' : '123';
    const output = { textContent: '' };
    slider.nxCfg[key] = 0;
    const range = {
      dataset: { nxValue: key }, value,
      matches(selector) { return selector === '[data-nx-value]'; },
      parentElement: { querySelector() { return output; } }
    };
    slider.handle({ target: range });
    assert.equal(slider.nxCfg[key], Number(value), key + ' updates state');
    assert.equal(output.textContent, value, key + ' updates its displayed value');
    assert.equal(slider.saved, 1, key + ' persists');
    assert.equal(slider.applied, 1, key + ' reapplies the live layout');
  }

  const toggle = workspaceHandler('input');
  const checkbox = { dataset: { nxToggle: 'showTitle' }, checked: false, matches(selector) { return selector === '[data-nx-toggle]'; } };
  toggle.handle({ target: checkbox });
  assert.equal(toggle.nxCfg.showTitle, false);
  assert.equal(toggle.saved, 1);
  assert.equal(toggle.applied, 1);

  const select = workspaceHandler('input');
  const dropdown = { dataset: { nxSelect: 'titleLines' }, value: '4', matches(selector) { return selector === '[data-nx-select]'; } };
  select.handle({ target: dropdown });
  assert.equal(select.nxCfg.titleLines, 4);
  assert.equal(select.saved, 1);
  assert.equal(select.applied, 1);
});
test('Workspace buttons select layouts, reset only the active view, and launch the page editor', () => {
  const choice = workspaceHandler('click');
  choice.handle({ target: { closest(selector) {
    if (selector === '[data-nx-choice]') return { dataset: { nxChoice: 'pageLayout', nxOption: 'stacked' } };
    return null;
  } } });
  assert.equal(choice.nxCfg.pageLayout, 'stacked');
  assert.equal(choice.saved, 1);
  assert.equal(choice.drawn, 1);

  const reset = workspaceHandler('click');
  reset.nxCfg.pageWidth = 1500;
  reset.nxCfg.width = 1400;
  reset.handle({ target: { closest(selector) { return selector === '[data-nx-reset]' ? {} : null; } } });
  assert.equal(reset.nxCfg.pageWidth, 1180);
  assert.equal(reset.nxCfg.width, 1400, 'Title Page reset must preserve Library preferences');
  assert.equal(reset.saved, 1);
  assert.equal(reset.applied, 1);

  const libraryReset = workspaceHandler('click', false);
  libraryReset.nxCfg.width = 1500;
  libraryReset.nxCfg.pageWidth = 1600;
  libraryReset.handle({ target: { closest(selector) { return selector === '[data-nx-reset]' ? {} : null; } } });
  assert.equal(libraryReset.nxCfg.width, 1180);
  assert.equal(libraryReset.nxCfg.pageWidth, 1600, 'Library reset must preserve Title Page preferences');

  const action = workspaceHandler('click');
  action.handle({ target: { closest(selector) { return selector === '[data-nx-action="page-layout"]' ? {} : null; } } });
  assert.equal(action.openedLayout, true);

  const close = workspaceHandler('click');
  close.handle({ target: { closest(selector) { return selector === '[data-nx-close]' ? {} : null; } } });
  assert.equal(close.closed, true);
});
