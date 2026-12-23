'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/23-notion-editor.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/10-notion-editor.css'), 'utf8');
const visibility = fs.readFileSync(path.join(root, 'js/13-visibility.js'), 'utf8');
const render = fs.readFileSync(path.join(root, 'js/03-library-render.js'), 'utf8');

test('workspace preferences persist bounded slider values and a supported density', () => {
  assert.match(source, /const NX_DEFAULT=\{width:1180,card:160,gap:14,rowGap:24,density:'comfortable'/);
  assert.match(source, /localStorage\.setItem\(NX_KEY,JSON\.stringify\(nxCfg\)\)/);
  assert.match(source, /nxClamp\(v\.width,760,1800,NX_DEFAULT\.width\)/);
  assert.match(source, /\['compact','comfortable','spacious'\]\.includes\(v\.density\)/);
  assert.match(source, /r\.dataset\.nxDensity=nxCfg\.density/);
});

test('customise workspace exposes working sliders and compact appearance choices', () => {
  for (const label of ['Content width','Minimum cover width','Column spacing','Row spacing','Section spacing','Cover corner rounding','Interface text scale','Card title size','Title weight','Title letter spacing','Title line height','Cover zoom','Cover brightness','Cover saturation','Cover contrast','Cover vertical position','Border strength','Shadow depth','Hover lift','Navigation scale']) {
    assert.ok(source.includes(label), 'missing slider: ' + label);
  }
  assert.match(source, /data-nx-value=/);
  assert.doesNotMatch(source, /data-nx-tab=/);
  assert.doesNotMatch(source, /data-nx-visible=/);
  assert.doesNotMatch(source, /data-nx-order=/);
  assert.doesNotMatch(source, /data-nx-button-shape=/);
  assert.doesNotMatch(source, /data-nx-insight-columns=/);
  for (const feature of ['coverFit','coverRatio','showBadges','showChapters','showTitle','titleLines','titleWeight','titleSpacing','titleLineHeight','hoverLift','coverSaturation','coverContrast','coverPosition']) assert.ok(source.includes(feature), 'missing workspace feature: '+feature);
  assert.match(css, /#list \.cv img\{scale:var\(--nx-cover-zoom,1\)/);
  assert.match(source, /coverRatio:'hybrid'/);
  assert.match(source, /hybrid:'5\/6'/);
  assert.match(css, /html\[data-nx-cover-fit="contain"\]/);
  assert.match(css, /html\[data-nx-show-badges="false"\]/);
  assert.match(css, /html\[data-nx-density="spacious"\]/);
  assert.match(css, /--nx-content-width/);
  assert.match(css, /--nx-card-gap/);
  assert.match(css, /--nx-hover-lift/);
  assert.match(css, /data-nx-show-title="false"/);
});

test('Workspace is a small modeless glass window matching Settings chrome', () => {
  assert.ok(source.includes("document.createElement('dialog')"));
  assert.ok(source.includes('p.show()'));
  assert.match(source, /<h3 id="nx_c_title">Workspace<\/h3>/);
  assert.ok(source.includes('<header class="nx-c-head"><h3 id="nx_c_title">Workspace</h3><button type="button" data-nx-close aria-label="Close">×</button></header>'));
  assert.doesNotMatch(source, /data-nx-close>Done<\/button>/);
  assert.ok(source.includes('<footer class="nx-c-foot"><button type="button" data-nx-reset>Reset</button></footer>'));
  assert.doesNotMatch(source, /nx-c-nav/);
  assert.match(css, /#nx_customizer\[open\]\{display:flex!important\}/);
  assert.match(css, /#nx_customizer\[open\]\{pointer-events:auto!important\}/, 'open customiser must accept taps and clicks');
  assert.match(css, /width:min\(390px,calc\(100vw - 24px\)\)/);
  assert.ok(!source.includes("p.classList.add('wx-ready')"));
  assert.ok(css.includes('#nx_customizer{background:var(--guard-surface-strong,var(--surf))!important;-webkit-backdrop-filter:blur(22px) saturate(135%)!important;'));
  assert.ok(css.includes('background:#0000001a!important;border-top:1px solid var(--guard-border,var(--line))!important}'));
  assert.ok(css.includes('padding:12px 16px!important;background:#0000001a!important;'));
  assert.ok(css.includes('width:28px!important;height:28px!important;flex:0 0 28px!important;'));


  assert.ok(css.includes('#nx_customizer>.nx-c-head{padding:12px 16px!important;background:transparent!important;'));
  assert.ok(css.includes('border-radius:16px!important;box-shadow:0 28px 70px #000b'));


  assert.ok(css.includes('#nx_customizer>.nx-c-foot{justify-content:flex-start!important;padding:12px 16px!important;background:#0000001a!important;'));

  assert.match(css, /#nx_customizer::backdrop\{background:transparent!important;backdrop-filter:none!important/);
});

test('density choices are selectable tiles with a distinct active state', () => {
  assert.ok(source.includes("tiles('density'"));
  assert.match(source, /aria-pressed=/);
  assert.match(source, /nxCfg\[choice\.dataset\.nxChoice\]=choice\.dataset\.nxOption/);
  assert.match(css, /\.nx-c-options button\[aria-pressed=true\]/);
});

test('Buttons and features settings provide per-group ordering beside visibility eyes', () => {
  assert.match(visibility, /ORDER_KEY='shelf\\.dev\\.ui\\.vis\\.order'/);
  assert.match(visibility, /data-vis-mv=/);
  assert.match(visibility, /aria-label="Move .* up"/);
  assert.match(visibility, /aria-label="Move .* down"/);
  assert.match(visibility, /Eye icons show or hide items/);
  assert.match(css, /\.vis \.vis-actions/);
});

test('customiser keyboard focus trap wraps in both directions', () => {
  assert.match(source, /const focusable=\$\$/);
  assert.match(source, /e\.shiftKey&&\(document\.activeElement===first\|\|!p\.contains\(document\.activeElement\)\)/);
  assert.match(source, /!e\.shiftKey&&\(document\.activeElement===last\|\|!p\.contains\(document\.activeElement\)\)/);
});

test('title page keeps compact inline properties and its full cover editor', () => {
  assert.ok(render.includes('props-head'));
  assert.ok(render.includes('Cover &amp; more'));
  assert.ok(render.includes("row('latest','Latest chapter')"));
  assert.ok(render.includes("row('total','Total chapters')"));
  assert.ok(css.includes('#page .props{display:grid;grid-template-columns:repeat(2'));
});

test('every displayed slider has a live CSS property binding', () => {
  const bindings = {width:'--nx-content-width',card:'--nx-card-min',gap:'--nx-card-gap',rowGap:'--nx-row-gap',pageGap:'--nx-page-gap',radius:'--nx-radius',font:'--nx-font-scale',titleScale:'--nx-title-scale',titleWeight:'--nx-title-weight',titleSpacing:'--nx-title-spacing',titleLineHeight:'--nx-title-line-height',coverZoom:'--nx-cover-zoom',coverBrightness:'--nx-cover-brightness',coverSaturation:'--nx-cover-saturation',coverContrast:'--nx-cover-contrast',coverPosition:'--nx-cover-position',border:'--nx-border-opacity',shadow:'--nx-shadow-strength',hoverLift:'--nx-hover-lift',navScale:'--nx-nav-font'};
  for (const [key, variable] of Object.entries(bindings)) {
    const applied = key === 'navScale'
      ? source.includes("['--nx-nav-font',(13*nxCfg.navScale/100)+'px']")
      : source.includes("['"+variable+"',nxCfg."+key);
    assert.ok(applied, key+' must be applied');
    assert.ok(css.includes('var('+variable), variable+' must affect the interface');
  }
});


test('workspace header follows Settings placement and keeps only a left-aligned Reset action', () => {
  assert.match(source, /<h3 id="nx_c_title">Workspace<\/h3>/);
  assert.match(source, /<button type="button" data-nx-reset>Reset<\/button>/);
  assert.doesNotMatch(source, /data-nx-close>Done<\/button>/);
  assert.match(css, /#nx_customizer>\.nx-c-head\{[^}]*background:var\(--surf\)/);
  assert.match(css, /#nx_customizer>\.nx-c-foot\{[^}]*justify-content:flex-start/);
});
