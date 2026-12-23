'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const preview=fs.readFileSync(path.join(__dirname,'..','docs/library-overview-preview.html'),'utf8');

test('library overview preview is standalone and has no production dependencies',()=>{
  assert.ok(preview.includes('<meta name="viewport"'));
  assert.ok(preview.includes('<main id="overview"'));
  assert.doesNotMatch(preview,/<link[^>]+(?:stylesheet|preconnect)|src=["']https?:|href=["']https?:/i);
  assert.doesNotMatch(preview,/src=["'](?:\.\.\/)?(?:js|css)\//i);
  assert.ok(preview.includes('No library data is connected'));
});

test('library overview preview preserves responsive navigation and safe-area behaviour',()=>{
  for(const value of [
    'grid-template-columns:auto minmax(0,1fr)',
    '@media(min-width:701px)',
    'href="#account"',
    'class="nav-actions" id="account"',
    'env(safe-area-inset-top)',
    '.nav-links a{flex:0 0 auto;min-height:44px',
    '.folder-tabs button{flex:0 0 auto;min-height:44px',
    '.filter-btn{min-height:44px',
    'grid-template-columns:repeat(2,minmax(0,1fr))',
    '.stats{grid-template-columns:repeat(4,minmax(105px,1fr));gap:8px;overflow-x:auto',
    '.library-head{align-items:center;flex-direction:row}',
    'grid-template-columns:repeat(auto-fill,minmax(165px,1fr))'
  ])assert.ok(preview.includes(value),value);
});

test('library overview preview includes keyboard, reduced-motion and increased-contrast support',()=>{
  for(const value of ['Skip to library',':focus-visible','@media(prefers-reduced-motion:reduce)','@media(prefers-contrast:more)','aria-live="polite"'])
    assert.ok(preview.includes(value),value);
});

test('library overview preview interactions are wired rather than decorative',()=>{
  for(const id of ['search','filters-toggle','filters','sort','theme','add','sync','save'])
    assert.ok(preview.includes('id="'+id+'"'),id);
  for(const value of [
    "search.addEventListener('input',filter)",
    "document.querySelectorAll('.view-toggle [data-view]')",
    'cards.dataset.view=view',
    "root.dataset.theme=light?'light':'dark'",
    'card.hidden=!match'
  ])assert.ok(preview.includes(value),value);
});

test('library preview sample cards expose the status and genre fields used by the filters',()=>{
  assert.equal(preview.split('class="card" data-title=').length-1,6);
  for(const value of ['data-status="reading"','data-status="completed"','data-status="planned"','data-status="paused"','data-genre="fantasy"'])
    assert.ok(preview.includes(value),value);
});

test('filtered cards stay hidden in both grid and list modes and view handlers target only controls',()=>{
  assert.ok(preview.includes('.card[hidden]{display:none!important}'));
  assert.ok(preview.includes('.cards[data-view=list] .card{display:grid'));
  assert.ok(preview.includes("document.querySelectorAll('.view-toggle [data-view]')"));
  assert.equal(preview.includes("document.querySelectorAll('[data-view]')"),false);
});


test('library preview inline behaviour parses and all in-page navigation targets exist',()=>{
  const script=preview.split('<script>')[1]?.split('</script>')[0];
  assert.ok(script,'inline preview script exists');
  assert.doesNotThrow(()=>new Function(script));
  const markup=preview.split('<script>')[0];
  const ids=markup.split('id="').slice(1).map(part=>part.split('"')[0]);
  assert.equal(new Set(ids).size,ids.length,'preview element IDs are unique');
  const anchors=markup.split('href="#').slice(1).map(part=>part.split('"')[0]);
  for(const target of anchors)assert.ok(ids.includes(target),'missing anchor target: '+target);
  assert.ok(ids.includes('filters'),'advanced filter panel target exists');
});

test('saved views capture and restore library controls within the preview session',()=>{
  for(const value of [
    'id="saved-views" hidden',
    'id="view-name"',
    "savedViews.push({name,folder,query:search.value",
    "feedback.textContent='Restored saved view: '+view.name",
    "savedViews.splice(index,1)",
    "getElementById('clear-filters')",
    "document.getElementById('clear-filters').addEventListener('click'",
    "if(e.key==='/'&&!typing",
    "if(e.key==='Escape'&&target===search&&search.value)"
  ])assert.ok(preview.includes(value),value);
});
test('empty search results provide a clear recovery message and saved-view controls are labelled',()=>{
  assert.ok(preview.includes('id="empty-state" hidden'));
  assert.ok(preview.includes('emptyState.hidden=visible!==0'));
  assert.ok(preview.includes('aria-controls="saved-views"'));
  assert.ok(preview.includes("setAttribute('aria-expanded',String(!savedPanel.hidden))"));
});
