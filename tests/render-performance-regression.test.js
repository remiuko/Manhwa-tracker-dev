'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/03-library-render.js'), 'utf8');

test('filter, search, sort and view redraws skip unchanged insight aggregates', () => {
  assert.match(source, /function draw\(refreshInsights=true\)/);
  assert.match(source, /if\(refreshInsights\) insights\(\)/);
  assert.match(source, /if\(refreshInsights\) \{[\s\S]*const all=FL\.map\(x => x\.a\)/);
  assert.match(source, /if\(refreshInsights\) \{[\s\S]*\$\('#stats'\)\.innerHTML=/);
  assert.match(source, /genres: cachedGenres\(m\)/);
  assert.match(source, /FL\.flatMap\(x => x\.genres\)/);
  assert.match(source, /x\.genres\.includes\(g\)/);
  assert.match(source, /if\(refreshInsights\|\|searchNamesSource!==list\)/);
  assert.match(source, /fuzzy\(q,\(\) => searchNames\)/);
  assert.match(source, /\['q','min','nc','fg'\]\.forEach\(id => \$\('#'\+id\)\.oninput=\(\) => draw\(false\)\)/);
  assert.match(source, /tab=e\.target\.value;\s*draw\(false\)/);
  assert.match(source, /onlyNew=!onlyNew;\s*draw\(false\)/);
  assert.match(source, /rated=!rated;\s*draw\(false\)/);
  assert.match(source, /so=b\.dataset\.s;\s*draw\(false\)/);
  assert.match(source, /view=b\.dataset\.v;[\s\S]{0,180}draw\(false\)/);
});

test('data-changing redraws retain the full insights refresh by default', () => {
  assert.match(source, /function draw\(refreshInsights=true\)/);
  assert.match(source, /save\(\);\s*draw\(\)/);
  assert.match(source, /addEventListener\('hashchange',draw\)/);
});

test('genre parsing is reused until the title genre text changes', () => {
  const match = source.match(/const genreCache=new WeakMap\(\);\s*function cachedGenres\(m\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'genre cache helper is present');
  let parses = 0;
  const context = { GS(m) { parses++; return String(m.genre||'').split(',').map(x => x.trim()).filter(Boolean) } };
  require('node:vm').runInNewContext(match[0]+'\nglobalThis.cachedGenres=cachedGenres;', context);
  const title = { genre: 'Action, Fantasy' };
  assert.deepEqual(Array.from(context.cachedGenres(title)), ['Action','Fantasy']);
  assert.deepEqual(Array.from(context.cachedGenres(title)), ['Action','Fantasy']);
  assert.equal(parses, 1);
  title.genre = 'Romance';
  assert.deepEqual(Array.from(context.cachedGenres(title)), ['Romance']);
  assert.equal(parses, 2);
  assert.match(source, /genres: cachedGenres\(m\)/);
});

test('title and review averages are cached and invalidate when scores change', () => {
  const match = source.match(/const averageCache=new WeakMap\(\);\s*function cachedAverage\(m\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, 'average cache helper is present');
  let calculations = 0;
  const categories = ['characters','art','story','world'];
  const context = {
    CATS: categories,
    avg(m) {
      calculations++;
      const values = categories.map(k => m[k]).filter(v => v!==''&&v!=null).map(Number).filter(Number.isFinite);
      return values.length ? values.reduce((a,b) => a+b,0)/values.length : null;
    }
  };
  require('node:vm').runInNewContext(match[0]+'\nglobalThis.cachedAverage=cachedAverage;', context);
  const title = { characters: 8, art: 7, story: '', world: 9 };
  assert.equal(context.cachedAverage(title), 8);
  assert.equal(context.cachedAverage(title), 8);
  assert.equal(calculations, 1);
  title.story = 8;
  assert.equal(context.cachedAverage(title), 8);
  assert.equal(calculations, 2);
  assert.match(source, /a: cachedAverage\(m\)/);
  assert.match(source, /v: cachedAverage\(x\)/);
});

test('presentation-only redraws skip the unchanged image showcase refresh', () => {
  assert.match(source, /page\(refreshInsights\);/);
  assert.match(source, /function page\(refreshShowcase=true\)/);
  assert.match(source, /if\(refreshShowcase\) window\.renderShowcase&&renderShowcase\(\)/);
  assert.match(source, /function draw\(refreshInsights=true\)/);
});

test('Insights and review journeys reuse cached averages', () => {
  assert.match(source, /sc=list\.map\(cachedAverage\)/);
  assert.match(source, /const o=P\.map\(cachedAverage\)/);
  assert.match(source, /best=list\.map\(\(m,i\) => \(\{ m,a: cachedAverage\(m\) \}\)\)/);
});


test('match-showcase sky remains pinned and is not paused by page scrolling', () => {
  const css = fs.readFileSync(path.join(root, 'css/11-ui-fixes.css'), 'utf8');
  assert.match(css, /html\.pgm #pgbg\{[\s\S]*?inset:0!important/);
  assert.match(css, /html\.pgm #pgbg\[data-gl\]\[data-t="5"\]\{[\s\S]*?animation:none!important[\s\S]*?background-position:50% 50%!important/);
  assert.match(css, /html\.is-scrolling #pgbg:not\(\[data-t="5"\]\)/);
});

test('library cover quick actions no longer show a +1 chapter button', () => {
  const editor = fs.readFileSync(path.join(root, 'js/23-notion-editor.js'), 'utf8');
  assert.match(editor, /q\.innerHTML = '<button type="button" data-k="more"/);
  assert.doesNotMatch(editor, /data-k="plus"/);
  assert.doesNotMatch(editor, /Add a chapter/);
});

test('Profile and Data left navigation rails render without enclosing tiles', () => {
  const css = fs.readFileSync(path.join(root, 'css/11-ui-fixes.css'), 'utf8');
  assert.match(css, /#me aside\.snav,[\s\S]*?#dp_nav\.snav\{[\s\S]*?background:transparent!important[\s\S]*?border:0!important[\s\S]*?box-shadow:none!important/);
  assert.match(css, /#me aside\.snav button\.mi,[\s\S]*?#dp_nav\.snav button\.mi\{[\s\S]*?background:transparent!important[\s\S]*?border:0!important/);
});


test('title-page release and reading statuses are informational pills', () => {
  const journey = fs.readFileSync(path.join(root, 'js/05-reviews-insights.js'), 'utf8');
  assert.match(journey, /class="rj-pill" data-release=/);
  assert.match(journey, /class="rj-status-pill" data-reading-status=/);
  assert.doesNotMatch(journey, /<select class="jsel" data-f="status"/);
  assert.match(journey, /aria-label="Reading status:/);
  assert.match(journey, /aria-label="Release status:/);
  const css = fs.readFileSync(path.join(root, 'css/11-ui-fixes.css'), 'utf8');
  assert.match(css, /#page \.rj-status-pill\{/);
  assert.match(css, /data-reading-status="completed"/);
});

test('Settings text receives a solid contrast surface over matched showcase skies', () => {
  const css = fs.readFileSync(path.join(root, 'css/11-ui-fixes.css'), 'utf8');
  assert.match(css, /html\.pgm #um_dlg\[open\][\s\S]*?background:rgba\(12,16,23,\.97\)!important/);
  assert.match(css, /html\.pgm #um_dlg :is\(h3,\.opt h4,\.um-row b,\.um-sec b,\.um-body>p\)[\s\S]*?color:#f8fafc!important/);
});


test('live Sky redraws immediately after a canvas resize, including during scroll', () => {
  const fx = fs.readFileSync(path.join(root, 'js/20-fx-controls.js'), 'utf8');
  const fit = fx.match(/function fit\(\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(fit, 'live effect canvas sizing function exists');
  assert.match(fit[0], /cv\.width=cw;\s*cv\.height=ch;\s*gl\.viewport\(0,0,cw,ch\);\s*if\(U&&cs\) draw\(cur\(\)\)/);
  assert.match(fx, /root\.classList\.contains\('is-scrolling'\)/);
});

test('live Sky keeps its static CSS background as a fallback beneath WebGL', () => {
  const css = fs.readFileSync(path.join(root, 'css/08-fx-layout-polish.css'), 'utf8');
  assert.match(css, /\.sctb\[data-live\]\{isolation:isolate\}/);
  assert.doesNotMatch(css, /data-live[^{}]*\{[^}]*background-image\s*:\s*none/i);
  assert.doesNotMatch(css, /\.sctb\[data-live\]\{[^}]*background-image\s*:\s*none/i);
});


test('matched Showcase background uses a stable large viewport height on mobile Safari', () => {
  const css = fs.readFileSync(path.join(root, 'css/11-ui-fixes.css'), 'utf8');
  const rule = css.match(/html\.pgm #pgbg\{[\s\S]*?\n\}/);
  assert.ok(rule, 'matched Showcase background rule exists');
  assert.match(rule[0], /bottom:auto!important/);
  assert.match(rule[0], /height:100vh!important;\s*height:100lvh!important/);
  assert.match(rule[0], /min-height:100lvh!important/);
});
