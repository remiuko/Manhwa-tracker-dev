'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');

test('service-worker install gates activation on every essential shell asset',()=>{
  assert.match(source,/const REQUIRED_SHELL\s*=\s*SHELL\.filter\(u\s*=>\s*!\/\^\\\.\\\/IMG_\//);
  const install=source.slice(source.indexOf("self.addEventListener('install'"),source.indexOf("self.addEventListener('activate'"));
  const required=install.indexOf('await Promise.all(REQUIRED_SHELL.map');
  const optional=install.indexOf('await Promise.allSettled(OPTIONAL_ASSETS.map');
  const activate=install.indexOf('await self.skipWaiting()');
  assert.ok(required>=0&&optional>required&&activate>optional,
    'essential shell must finish before optional assets and skipWaiting');
  assert.match(install,/Promise\.all\(REQUIRED_SHELL\.map/);
  assert.match(install,/Promise\.allSettled\(OPTIONAL_ASSETS\.map/);
});

test('optional images and CDN libraries cannot block an otherwise complete app-shell install',()=>{
  assert.match(source,/const OPTIONAL_ASSETS\s*=\s*\[\s*\.\.\.SHELL\.filter\(u\s*=>\s*\/\^\\\.\\\/IMG_\/\.test\(u\)\),\s*\.\.\.LIBS\s*\]/);
  const required=source.match(/const REQUIRED_SHELL\s*=\s*SHELL\.filter\(u\s*=>\s*([^;]+);/);
  assert.ok(required);
  assert.match(required[1],/IMG_/);
  assert.match(source,/await Promise\.all\(REQUIRED_SHELL\.map/);
  assert.match(source,/await Promise\.allSettled\(OPTIONAL_ASSETS\.map/);
});

test('service-worker activation only removes older shelf caches after successful installation',()=>{
  const install=source.slice(source.indexOf("self.addEventListener('install'"),source.indexOf("self.addEventListener('activate'"));
  const activate=source.slice(source.indexOf("self.addEventListener('activate'"),source.indexOf('/** Page loads: network first'));
  assert.ok(install.includes('await self.skipWaiting()'));
  assert.match(activate,/if\(k\.startsWith\('shelf-'\)&&k!==VER\) await caches\.delete\(k\)/);
  assert.match(activate,/await self\.clients\.claim\(\)/);
});


test('service-worker shell lists every numbered application script and stylesheet',()=>{
  const shell=source.slice(source.indexOf('const SHELL=['),source.indexOf('];',source.indexOf('const SHELL=[')));
  for(const folder of ['js','css']){
    const dir=path.join(__dirname,'..',folder);
    const files=fs.readdirSync(dir).filter(name=>/^\d{2}-.*\.css$/.test(name)||/^\d{2}-.*\.js$/.test(name));
    assert.ok(files.length>0,folder+' files exist');
    for(const file of files)
      assert.ok(shell.includes("'./"+folder+"/"+file+"'"),'service-worker shell is missing '+folder+'/'+file);
  }
  for(const asset of ['./','./index.html','./manifest.json'])
    assert.ok(shell.includes("'"+asset+"'"),'essential shell entry missing '+asset);
});


test('v1.16 asset changes use a fresh offline cache namespace',()=>{
  assert.match(source,/const VER='shelf-v39'/);
});
