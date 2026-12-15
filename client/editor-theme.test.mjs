import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {EDITOR_THEMES,EDITOR_THEME_NAMES,editorThemeName,registerEditorThemes} from './src/editor-theme.js';
import {TokenTheme} from 'monaco-editor/editor/common/languages/supports/tokenization.js';
import {TokenMetadata} from 'monaco-editor/editor/common/encodedTokenAttributes.js';

const STRIKE='emphasis.strikethrough.md';

function resolved(theme){
  return TokenTheme.createFromRawTokenTheme(theme.rules,[]).match(1,STRIKE);
}

test('both editor themes inherit the built-in and add the strikethrough token style',()=>{
  assert.equal(EDITOR_THEMES.light.base,'vs');
  assert.equal(EDITOR_THEMES.dark.base,'vs-dark');
  for(const theme of [EDITOR_THEMES.light,EDITOR_THEMES.dark]){
    assert.equal(theme.inherit,true);
    const rule=theme.rules.find(r=>r.token==='emphasis.strikethrough');
    assert.ok(rule,'strikethrough rule missing');
    assert.equal(rule.fontStyle,'strikethrough');
  }
  assert.equal(editorThemeName(false),EDITOR_THEME_NAMES.light);
  assert.equal(editorThemeName(true),EDITOR_THEME_NAMES.dark);
});

test('the resolved theme draws the strikethrough token with a line through the glyphs',()=>{
  for(const name of ['light','dark']){
    const metadata=resolved(EDITOR_THEMES[name]);
    assert.equal(TokenMetadata.getFontStyle(metadata)&8,8,name+' must request strikethrough');
    assert.match(TokenMetadata.getClassNameFromMetadata(metadata),/(^| )mtks( |$)/,name+' must use the mtks class');
    assert.match(TokenMetadata.getInlineStyleFromMetadata(metadata,['#ffffff','#000000']),/text-decoration:[^;]*line-through/,name+' must resolve to line-through');
  }
});

test('ordinary emphasis keeps the built-in italic and is not struck through',()=>{
  for(const name of ['light','dark']){
    const theme=TokenTheme.createFromRawTokenTheme(EDITOR_THEMES[name].rules,[]);
    const metadata=theme.match(1,'emphasis.md');
    assert.equal(TokenMetadata.getFontStyle(metadata)&8,0,name+' must not strike emphasis');
  }
});

test('registerEditorThemes defines a light and a dark theme',()=>{
  const calls=[];
  const monaco={editor:{defineTheme:(name,definition)=>calls.push([name,definition])}};
  const names=registerEditorThemes(monaco);
  assert.deepEqual(names,EDITOR_THEME_NAMES);
  assert.deepEqual(calls.map(c=>c[0]),[EDITOR_THEME_NAMES.light,EDITOR_THEME_NAMES.dark]);
  assert.equal(calls[0][1],EDITOR_THEMES.light);
  assert.equal(calls[1][1],EDITOR_THEMES.dark);
});

test('the stylesheet keeps UI synthesis off and re-enables it only inside the Monaco pane',()=>{
  const css=fs.readFileSync(new URL('./src/workbench/workbench.css',import.meta.url),'utf8');
  assert.match(css,/:root\{[^}]*font-synthesis:none/,':root must keep font-synthesis:none for the UI');
  const scoped=(css.match(/\.monaco-editor\{([^}]*)\}/g)||[]).filter(rule=>rule.includes('font-synthesis'));
  assert.equal(scoped.length,1,'expected exactly one .monaco-editor synthesis rule');
  assert.match(scoped[0],/font-synthesis:style/);
});
