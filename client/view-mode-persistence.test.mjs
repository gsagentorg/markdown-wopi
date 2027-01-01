import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {VIEW_MODES,VIEW_MODE_STORAGE_KEY,readViewMode,writeViewMode,layoutForWidth} from './src/workbench/state.js';

const memory=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),m};};

test('view mode round-trips through storage for all three states',()=>{
 const storage=memory();
 assert.deepEqual(VIEW_MODES,['editor','split','preview']);
 for(const mode of VIEW_MODES){
  assert.equal(writeViewMode(mode,storage),true);
  assert.equal(storage.m.get(VIEW_MODE_STORAGE_KEY),mode);
  assert.equal(readViewMode(storage),mode);
 }
});

test('missing, invalid or unreadable stored view modes fall back to the width default',()=>{
 const storage=memory();
 assert.equal(readViewMode(storage),null);
 storage.setItem(VIEW_MODE_STORAGE_KEY,'bogus');
 assert.equal(readViewMode(storage),null);
 const broken={getItem(){throw Error('denied');},setItem(){throw Error('denied');}};
 assert.equal(readViewMode(broken),null);
 assert.equal(writeViewMode('preview',broken),false);
 assert.equal(writeViewMode('not-a-mode',storage),false);
 assert.equal(readViewMode(storage),null);
 assert.equal(readViewMode(undefined),null,'missing global storage must not throw');
});

test('the width default only applies when no choice has been stored',()=>{
 assert.equal(layoutForWidth(1024),'split');
 assert.equal(layoutForWidth(400),'editor');
 const choice=memory();
 writeViewMode('preview',choice);
 assert.equal(readViewMode(choice)||layoutForWidth(1024),'preview');
});

test('App restores the stored mode and persists explicit choices',()=>{
 const app=readFileSync(new URL('./src/workbench/App.jsx',import.meta.url),'utf8');
 assert.match(app,/savedLayout=readViewMode\(\)/);
 assert.match(app,/layoutChosen=useRef\(savedLayout!==null\)/);
 assert.match(app,/useState\(savedLayout\|\|layoutForWidth\(window\.innerWidth\)\)/);
 assert.match(app,/writeViewMode\(value\)/);
});
