import test from 'node:test';import assert from 'node:assert/strict';
import {patchMarkdownGrammar,patchMarkdownStrikethrough,angleGuard} from './src/markdown-grammar-guard.js';
import {language as grammar} from './src/markdown-grammar-guard.js';
import {compile} from 'monaco-editor/editor/standalone/common/monarch/monarchCompile.js';
import {MonarchTokenizer} from 'monaco-editor/editor/standalone/common/monarch/monarchLexer.js';

const B=String.fromCharCode(92);
// Shapes taken from the reported note: math angle brackets with no closing '>' on the line.
const mathLines=[
 '-1<y_{k+1}<y_{k}<y_{k-1}<1',  // generic interlacing shape, no closing '>' on the line
 '已有 $j$ 个互异根 $a_1<a_2<a_3$ 排成一串',
 '而 $|'+B+'xi|<1$ 使左边系数为正',
 '则存在 $'+B+'xi'+B+'in(a,b),\\ f'+B+"('"+B+'xi)=0$。',
];
const htmlLines=['<div class="x">正文','<span id="a">文字</span>','<br/>','<p>'];

test('the guard refuses to open a tag state for math angle brackets',()=>{
 for(const line of mathLines){
  const m=angleGuard.exec(line);
  assert.equal(m,null,'must not treat math "<x" as an HTML tag: '+line.slice(0,24));
 }
});

test('the guard still recognises real inline HTML',()=>{
 for(const line of htmlLines){
  const m=angleGuard.exec(line);
  assert.ok(m&&/^[a-zA-Z]/.test(m[1]),'real tag must still match: '+line);
 }
});

test('patching the real Monaco grammar replaces the unguarded opener exactly once',()=>{
 const raw=String.fromCharCode(60)+'(\\w+)(\\-|\\w)*';
 const before=grammar.tokenizer.html.filter(r=>Array.isArray(r)&&r[0]instanceof RegExp&&r[0].source===raw).length;
 assert.equal(before,1,'expected exactly one unguarded opener to exist upstream, found '+before);
 const res=patchMarkdownGrammar(grammar);
 assert.equal(res.patched,true,res.reason);
 assert.equal(res.replaced,1,res.reason);
 assert.equal(grammar.tokenizer.html.filter(r=>Array.isArray(r)&&r[0]instanceof RegExp&&r[0].source===raw).length,0,'unguarded opener survived');
});

test('a second patch call is a no-op and keeps exactly one guarded opener',()=>{
 const again=patchMarkdownGrammar(grammar);
 assert.equal(again.patched,false);
 assert.equal(again.reason,'already patched');
 const guarded=grammar.tokenizer.html.filter(r=>Array.isArray(r)&&r[0]instanceof RegExp&&r[0].source===angleGuard.source);
 assert.equal(guarded.length,1);
});

test('self closing tags, closing tags and comments all keep their own rules',()=>{
 const sources=grammar.tokenizer.html.filter(r=>Array.isArray(r)&&r[0]instanceof RegExp).map(r=>r[0].source);
 assert.ok(sources.some(s=>s.includes('\\/\\/>')||s.includes('/>')),'self-closing rule must remain: '+sources.join(' | '));
 assert.ok(sources.some(s=>s.startsWith('<\\/')),'closing-tag rule must remain');
 assert.ok(sources.some(s=>s.includes('<!--')),'comment rule must remain');
 assert.equal(sources.length,4,'html state must keep all four rules, got '+sources.length);
});

const EMPHASIS_SOURCE=String.raw`\*([^\\*]|@escapes)+\*`;

test('the strikethrough patch inserts one rule directly before the emphasis rule',()=>{
 const res=patchMarkdownStrikethrough(grammar);
 assert.equal(res.patched,true,res.reason);
 assert.equal(res.inserted,1,res.reason);
 const rules=grammar.tokenizer.linecontent.filter(r=>Array.isArray(r)&&r[0]instanceof RegExp&&r[0].source.includes('~~'));
 assert.equal(rules.length,1,'expected exactly one strikethrough rule');
 assert.equal(rules[0][1],'emphasis.strikethrough');
 const strikeIndex=grammar.tokenizer.linecontent.indexOf(rules[0]);
 const emphasisIndex=grammar.tokenizer.linecontent.findIndex(r=>Array.isArray(r)&&r[0]instanceof RegExp&&r[0].source===EMPHASIS_SOURCE);
 assert.equal(emphasisIndex,strikeIndex+1,'strikethrough must precede the single-asterisk emphasis rule');
});

test('a second strikethrough patch call is a no-op',()=>{
 const again=patchMarkdownStrikethrough(grammar);
 assert.equal(again.patched,false);
 assert.equal(again.reason,'already patched');
 const rules=grammar.tokenizer.linecontent.filter(r=>Array.isArray(r)&&r[0]instanceof RegExp&&r[0].source.includes('~~'));
 assert.equal(rules.length,1);
});

let tokenizer;
function tokenizeLines(lines){
 if(!tokenizer){
  const lexer=compile('markdown',grammar);
  const config={getValue:()=>1000000,onDidChangeConfiguration:()=>({dispose(){}})};
  tokenizer=new MonarchTokenizer({}, {}, 'markdown', lexer, config);
 }
 let state=tokenizer.getInitialState();
 return lines.map(line=>{const result=tokenizer.tokenize(line,false,state);state=result.endState;return result.tokens;});
}
const typeOf=tokens=>tokens.map(t=>t.type);
const span=(text,tokens,i)=>text.slice(tokens[i].offset,tokens[i+1]?.offset??text.length);

test('the tokenizer marks a double-tilde range as strikethrough',()=>{
 const text='~~删除线~~ 和 *斜体* 与 **粗体** 以及 ' + String.fromCharCode(96) + '~~代码~~' + String.fromCharCode(96) + ' 与 ~单个~';
 const [tokens]=tokenizeLines([text]);
 const types=typeOf(tokens);
 assert.ok(types.includes('emphasis.strikethrough.md'),'strikethrough token missing: '+types.join(' | '));
 const strike=tokens.filter(t=>t.type==='emphasis.strikethrough.md');
 assert.equal(strike.length,1,'only the double-tilde range is struck: '+types.join(' | '));
 assert.equal(span(text,tokens,tokens.indexOf(strike[0])),'~~删除线~~');
 assert.ok(types.includes('emphasis.md'),'italic must survive');
 assert.ok(types.includes('strong.md'),'bold must survive');
 assert.ok(types.includes('variable.md'),'code span must survive');
 assert.ok(!tokens.some(t=>t.type==='emphasis.strikethrough.md'&&span(text,tokens,tokens.indexOf(t)).includes('单个')),'single tilde must stay plain');
});

test('strikethrough does not fire inside fenced code or inline math',()=>{
 const [open,body]=tokenizeLines(['```','~~not strike~~']);
 assert.ok(typeOf(open).some(t=>t.startsWith('string')),'fence opener stays a string token: '+typeOf(open).join(' | '));
 assert.ok(!typeOf(body).includes('emphasis.strikethrough.md'),'fenced body must not be struck: '+typeOf(body).join(' | '));
 const [math]=tokenizeLines(['$a<b$ 与 ~~删除线~~']);
 const mathTypes=typeOf(math);
 assert.ok(!mathTypes.includes('tag.md'),'math comparison must not open a tag state: '+mathTypes.join(' | '));
 assert.ok(mathTypes.includes('emphasis.strikethrough.md'),'strikethrough still works after math: '+mathTypes.join(' | '));
});
