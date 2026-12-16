import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSelectionHistory} from './src/workbench/selection-history.js';
import {createWrapController,wrapPairs} from './src/workbench/selection-wrap.js';
const sessionSource=readFileSync(new URL('./src/workbench/session.js',import.meta.url),'utf8');

class Selection {
 constructor(a,b,c,d){
  Object.assign(this,{selectionStartLineNumber:a,selectionStartColumn:b,positionLineNumber:c,positionColumn:d});
  const backward=a>c||(a===c&&b>d);
  Object.assign(this,{startLineNumber:backward?c:a,startColumn:backward?d:b,endLineNumber:backward?a:c,endColumn:backward?b:d});
 }
 getStartPosition(){return {lineNumber:this.startLineNumber,column:this.startColumn};}
 getEndPosition(){return {lineNumber:this.endLineNumber,column:this.endColumn};}
 isEmpty(){return this.startLineNumber===this.endLineNumber&&this.startColumn===this.endColumn;}
}
const monaco={Selection};

function makeModel(text){
 const model={
  text,handlers:[],
  onDidChangeContent(fn){model.handlers.push(fn);return {dispose(){const at=model.handlers.indexOf(fn);if(at>=0)model.handlers.splice(at,1);}};},
  willHandlers:[],
  onWillChangeContent(fn){model.willHandlers.push(fn);return {dispose(){const at=model.willHandlers.indexOf(fn);if(at>=0)model.willHandlers.splice(at,1);}};},
  fireWillChange(){for(const fn of [...model.willHandlers])fn({});},
  setText(next){model.text=next;for(const fn of [...model.handlers])fn({});},
  getValue(){return model.text;},
  getValueLength(){return model.text.length;},
  getOffsetAt(p){const lines=model.text.split('\n');let n=0;for(let i=0;i<p.lineNumber-1;i++)n+=lines[i].length+1;return n+p.column-1;},
  getPositionAt(offset){const clamped=Math.max(0,Math.min(offset,model.text.length)),lines=model.text.slice(0,clamped).split('\n');return {lineNumber:lines.length,column:lines.at(-1).length+1};},
  getValueInRange(range){const a=model.getOffsetAt(range.getStartPosition()),b=model.getOffsetAt(range.getEndPosition());return model.text.slice(Math.min(a,b),Math.max(a,b));}
 };
 return model;
}
function makeEditor(model){
 const editor={
  selections:[],setCalls:0,editCalls:0,onEdits:null,keyDownHandlers:[],keyUpHandlers:[],selectionHandlers:[],
  onDidChangeCursorSelection(fn){editor.selectionHandlers.push(fn);return {dispose(){const at=editor.selectionHandlers.indexOf(fn);if(at>=0)editor.selectionHandlers.splice(at,1);}};},
  notifySelection(){for(const fn of [...editor.selectionHandlers])fn({});},
  onKeyDown(fn){editor.keyDownHandlers.push(fn);return {dispose(){const at=editor.keyDownHandlers.indexOf(fn);if(at>=0)editor.keyDownHandlers.splice(at,1);}};},
  onKeyUp(fn){editor.keyUpHandlers.push(fn);return {dispose(){const at=editor.keyUpHandlers.indexOf(fn);if(at>=0)editor.keyUpHandlers.splice(at,1);}};},
  getSelections(){return editor.selections;},
  setSelections(selections){editor.setCalls++;editor.selections=selections;editor.notifySelection();},
  executeEdits(_id,edits,endCursorState){
   editor.editCalls++;
   model.fireWillChange();
   const changes=edits.map(edit=>({start:model.getOffsetAt(edit.range.getStartPosition()),end:model.getOffsetAt(edit.range.getEndPosition()),text:edit.text})).sort((a,b)=>b.start-a.start);
   let nextText=model.text;
   for(const change of changes)nextText=nextText.slice(0,change.start)+change.text+nextText.slice(change.end);
   model.setText(nextText);
   editor.onEdits?.();
   editor.selections=endCursorState([]);
   editor.notifySelection();
  }
 };
 return editor;
}
// Mimics the parts of Y.UndoManager this code relies on: stack items carry a meta Map, an undo
// moves the popped item to the redo stack as a fresh object (Yjs drops meta there), and every
// tracked change fires stack-item-added.
function makeUndoManager(model,content){
 const listeners=new Map();
 const um={
  undoStack:[],redoStack:[],captures:0,
  on(name,fn){(listeners.get(name)||listeners.set(name,[]).get(name)).push(fn);},
  off(name,fn){const list=listeners.get(name)||[];const at=list.indexOf(fn);if(at>=0)list.splice(at,1);},
  emit(name,event){for(const fn of [...(listeners.get(name)||[])])fn(event);},
  stopCapturing(){um.captures++;},
  addItem(){const item={meta:new Map()};um.undoStack.push(item);um.emit('stack-item-added',{stackItem:item,type:'undo'});return item;},
  undo(){const item=um.undoStack.pop();if(!item)return null;const text=content?.undo();if(text!=null)model.setText(text);um.redoStack.push({meta:new Map()});return item;},
  redo(){const item=um.redoStack.pop();if(!item)return null;const text=content?.redo();if(text!=null)model.setText(text);um.undoStack.push({meta:new Map()});return item;}
 };
 return um;
}
function makeContent(text){const past=[text],future=[];return {undo(){if(past.length<2)return null;future.push(past.pop());return past.at(-1);},redo(){if(!future.length)return null;past.push(future.pop());return past.at(-1);},push(t){past.push(t);future.length=0;}};}
const event=(browser={})=>{const e={browserEvent:{key:'',keyCode:0,isComposing:false,...browser},ctrlKey:false,metaKey:false,altKey:false,prevented:false,stopped:false,preventDefault(){e.prevented=true;},stopPropagation(){e.stopped=true;}};return e;};

function harness(text,ranges,{readOnly=false,trackContent=true}={}){
 const model=makeModel(text),editor=makeEditor(model),content=makeContent(text),undoManager=makeUndoManager(model,trackContent?content:null);
 const history=createSelectionHistory({editor,model,monaco,undoManager});
 const wrap=createWrapController({editor,model,monaco,isReadOnly:()=>readOnly,history});
 editor.onEdits=()=>{undoManager.addItem();content.push(model.text);};
 editor.selections=(ranges||[[1,1,text.split('\n').length,text.split('\n').at(-1).length+1]]).map(range=>new Selection(...range));
 editor.notifySelection();
 return {
  select(ranges){editor.selections=ranges.map(range=>new Selection(...range));editor.notifySelection();},
  model,editor,undoManager,history,wrap,
  press(key,browser={}){const e=event({key,...browser});for(const fn of editor.keyDownHandlers)fn(e);wrap.handleKeyDown(e);return e;},
  beforeInput(data,extra={}){const e=event();Object.assign(e,{inputType:'insertText',data,...extra});wrap.handleBeforeInput(e);return e;},
  input(data,extra={}){const e=event();Object.assign(e,{data,...extra});wrap.handleInput(e);return e;},
  keyUp(key,browser={}){const e=event({key,...browser});wrap.handleKeyUp(e);for(const fn of editor.keyUpHandlers)fn(e);return e;},
  compositionStart(){wrap.handleCompositionStart();},
  compositionEnd(){wrap.handleCompositionEnd();},
  get text(){return model.text;},
  get selections(){return editor.selections;},
  selected(){return editor.selections.map(sel=>model.getValueInRange(sel));},
  fields(){return editor.selections.map(sel=>[sel.selectionStartLineNumber,sel.selectionStartColumn,sel.positionLineNumber,sel.positionColumn]);}
 };
}

test('selected formula survives two dollar keystrokes with inner selection retained',()=>{
 const h=harness('a+b');assert.equal(h.press('$').prevented,true);assert.equal(h.text,'$a+b$');assert.deepEqual(h.selected(),['a+b']);
 h.press('$');assert.equal(h.text,'$$a+b$$');assert.deepEqual(h.selected(),['a+b']);
});
test('multiline formula preserves exact inner selection through repeated wrapping',()=>{
 const h=harness('a+b\nc+d');h.press('$');assert.deepEqual(h.selected(),['a+b\nc+d']);h.press('$');assert.equal(h.text,'$$a+b\nc+d$$');assert.deepEqual(h.selected(),['a+b\nc+d']);
});
test('all selections wrap atomically, retaining reverse direction and primary order',()=>{
 const h=harness('one gap two\nthree end',[[2,6,1,9],[1,1,1,4]]);
 h.press('$');assert.equal(h.text,'$one$ gap $two\nthree$ end');assert.deepEqual(h.selected(),['two\nthree','one']);
 assert.deepEqual(h.fields(),[[2,6,1,12],[1,2,1,5]]);
 h.press('$');assert.equal(h.text,'$$one$$ gap $$two\nthree$$ end');assert.deepEqual(h.selected(),['two\nthree','one']);
 assert.deepEqual(h.fields(),[[2,6,1,15],[1,3,1,6]]);assert.equal(h.editor.editCalls,2);
});
test('read-only, active composition and modified keys do not wrap',()=>{
 for(const [opts,browser] of [[{readOnly:true},{}],[{},{ctrlKey:true}],[{},{metaKey:true}],[{},{altKey:true}],[{},{keyCode:229,key:'Process'}]]) assert.equal(harness('formula',undefined,opts).press('$',browser).prevented,false);
 const h=harness('formula',undefined,{readOnly:true});h.press('$');assert.equal(h.text,'formula');assert.equal(h.editor.editCalls,0);
 const active=harness('formula');active.compositionStart();assert.equal(active.press('$').prevented,false);assert.equal(active.text,'formula');assert.equal(active.editor.editCalls,0);
});
test('empty selections and mixed cursors leave default typing untouched',()=>{
 for(const ranges of [[[1,3,1,3]],[[1,1,1,4],[1,6,1,6]]]){const h=harness('formula',ranges);assert.equal(h.press('$').prevented,false);assert.equal(h.text,'formula');assert.equal(h.editor.editCalls,0);}
});
test('existing emphasis wrapping remains available',()=>{
 for(const key of ['*','_','~']){const h=harness('text');h.press(key);assert.equal(h.text,key+'text'+key);assert.deepEqual(h.selected(),['text']);assert.equal(wrapPairs[key],key);}
});

// #7: a Chinese IME reports keyCode 229 even when it passes an ASCII delimiter straight through.
// keydown must not act on that alone; beforeinput proves what is actually inserted.
test('IME keydown defers the wrap until beforeinput confirms the literal delimiter',()=>{
 const h=harness('word');
 const down=h.press('*',{keyCode:229});
 assert.equal(down.prevented,false);assert.equal(down.stopped,false);assert.equal(h.text,'word');assert.equal(h.wrap.deferred?.key,'*');
 const input=h.beforeInput('*');
 assert.equal(input.prevented,true);assert.equal(h.text,'*word*');assert.deepEqual(h.selected(),['word']);assert.equal(h.wrap.deferred,null);
});
test('composition text is never swallowed, even when its data equals the delimiter',()=>{
 const h=harness('word');
 h.press('*',{keyCode:229});
 const composing=h.beforeInput('*',{inputType:'insertCompositionText',isComposing:true});
 assert.equal(composing.prevented,false);assert.equal(h.text,'word');assert.equal(h.editor.editCalls,0);
 const h2=harness('word');h2.press('*',{keyCode:229});const fullWidth=h2.beforeInput('＊');assert.equal(fullWidth.prevented,false);assert.equal(h2.text,'word');
 const h3=harness('word');h3.press('*',{keyCode:229});const candidate=h3.beforeInput('你',{inputType:'insertCompositionText'});assert.equal(candidate.prevented,false);assert.equal(h3.text,'word');
});
test('a delimiter inserted over a selection wraps even when keydown could not name the key',()=>{
 const h=harness('word');
 h.press('Process',{keyCode:229});
 assert.equal(h.wrap.deferred,null);
 const e=h.beforeInput('$');
 assert.equal(e.prevented,true);assert.equal(h.text,'$word$');assert.deepEqual(h.selected(),['word']);
});
test('a composition-flagged beforeinput keeps the pending wrap for the input path',()=>{
 const h=harness('word');
 h.press('$',{keyCode:229});
 const e=h.beforeInput('$',{isComposing:true});
 assert.equal(e.prevented,false);assert.equal(h.text,'word');assert.equal(h.wrap.deferred?.key,'$');
 h.model.setText('$');h.editor.selections=[new Selection(1,2,1,2)];
 h.input('$',{isComposing:true});
 assert.equal(h.text,'$word$');assert.deepEqual(h.selected(),['word']);
});
test('compositionstart keeps a pending wrap and compositionend drops it when nothing landed',()=>{
 const h=harness('word');
 h.press('$',{keyCode:229});h.compositionStart();assert.equal(h.wrap.deferred?.key,'$');
 h.compositionEnd();assert.equal(h.wrap.deferred,null);assert.equal(h.text,'word');assert.equal(h.editor.editCalls,0);
});

// #8: undo/redo restore the selection recorded by the wrap, not just the text.
test('undo restores the original forward selection of the wrapped text',()=>{
 const h=harness('word');h.press('$');assert.equal(h.text,'$word$');
 assert.deepEqual(h.history.undo(),true);
 assert.equal(h.text,'word');assert.deepEqual(h.selected(),['word']);assert.deepEqual(h.fields(),[[1,1,1,5]]);
});
test('undo restores a reverse selection with its direction intact',()=>{
 const h=harness('word',[[1,5,1,1]]);h.press('$');assert.equal(h.text,'$word$');assert.deepEqual(h.fields(),[[1,6,1,2]]);
 h.history.undo();assert.equal(h.text,'word');assert.deepEqual(h.fields(),[[1,5,1,1]]);assert.deepEqual(h.selected(),['word']);
});
test('undo restores every cursor of a multi-selection wrap',()=>{
 const h=harness('one gap two\nthree end',[[2,6,1,9],[1,1,1,4]]);h.press('$');
 assert.equal(h.history.undo(),true);assert.equal(h.text,'one gap two\nthree end');
 assert.deepEqual(h.fields(),[[2,6,1,9],[1,1,1,4]]);assert.deepEqual(h.selected(),['two\nthree','one']);
});
test('redo re-selects the inner text produced by the wrap',()=>{
 const h=harness('word');h.press('$');h.history.undo();assert.equal(h.text,'word');
 assert.equal(h.history.redo(),true);assert.equal(h.text,'$word$');assert.deepEqual(h.selected(),['word']);assert.deepEqual(h.fields(),[[1,2,1,6]]);
});
test('undoing the second of two wraps restores the first wrap selection',()=>{
 const h=harness('word');h.press('$');h.press('$');assert.equal(h.text,'$$word$$');
 assert.equal(h.history.undo(),true);assert.equal(h.text,'$word$');assert.deepEqual(h.selected(),['word']);assert.deepEqual(h.fields(),[[1,2,1,6]]);
});
test('general typing undo restores the caret and redo restores the post-typing caret',async()=>{
 const h=harness('word',[[1,3,1,3]]);
 h.select([[1,3,1,3]]);
 h.editor.executeEdits('typing',[{range:new Selection(1,3,1,3),text:'X'}],()=>[new Selection(1,4,1,4)]);
 assert.equal(h.text,'woXrd');
 await new Promise(r=>setTimeout(r,0));
 assert.equal(h.history.undo(),true);
 assert.equal(h.text,'word');assert.deepEqual(h.fields(),[[1,3,1,3]]);
 assert.equal(h.history.redo(),true);
 assert.equal(h.text,'woXrd');assert.deepEqual(h.fields(),[[1,4,1,4]]);
});
test('undo restores a multi-cursor caret set before an ordinary deletion',async()=>{
 const h=harness('one two\nthree',[[1,2,1,2],[2,3,2,3]]);
 h.editor.executeEdits('typing',h.editor.selections.map(sel=>({range:sel,text:''})),()=>[new Selection(1,1,1,1),new Selection(2,2,2,2)]);
 await new Promise(r=>setTimeout(r,0));
 h.history.undo();
 assert.deepEqual(h.fields(),[[1,2,1,2],[2,3,2,3]]);
});
test('undo restores a multi-cursor box selection after typing over it',async()=>{
 const h=harness('one two\nthree four\nfive six',[[1,1,1,4],[2,1,2,4],[3,1,3,4]]);
 h.editor.executeEdits('typing',h.editor.selections.map(sel=>({range:sel,text:'X'})),()=>[new Selection(1,2,1,2),new Selection(2,2,2,2),new Selection(3,2,3,2)]);
 await new Promise(r=>setTimeout(r,0));
 assert.equal(h.text,'X two\nXee four\nXe six');
 assert.equal(h.history.undo(),true);
 assert.equal(h.text,'one two\nthree four\nfive six');
 assert.deepEqual(h.fields(),[[1,1,1,4],[2,1,2,4],[3,1,3,4]]);
});
test('a stack item without a recorded model change keeps the default behaviour',()=>{
 const h=harness('word');h.editor.onEdits();assert.equal(h.history.undo(),false);assert.equal(h.editor.setCalls,0);
});
test('a changed document length makes a stale snapshot inapplicable',()=>{
 const h=harness('word',undefined,{trackContent:false});h.press('$');h.model.text='word and a remote paragraph';
 assert.equal(h.history.undo(),false);assert.equal(h.editor.setCalls,0);
});
test('a composition that only commits the literal delimiter is wrapped',()=>{
 const h=harness('word');
 h.press('$',{keyCode:229});
 h.compositionStart();
 h.model.setText('$');
 h.editor.selections=[new Selection(1,2,1,2)];
 h.compositionEnd();
 assert.equal(h.text,'$word$');assert.deepEqual(h.selected(),['word']);
});
test('a composition that commits other text is never wrapped',()=>{
 const h=harness('word');
 h.press('$',{keyCode:229});
 h.compositionStart();
 h.model.setText('＊');
 h.compositionEnd();
 assert.equal(h.text,'＊');assert.equal(h.editor.editCalls,0);
});
test('an input-only IME path wraps the literal character it inserted',()=>{
 const h=harness('word');
 h.press('$',{keyCode:229});
 h.model.setText('$');
 h.editor.selections=[new Selection(1,2,1,2)];
 h.input('$');
 assert.equal(h.text,'$word$');assert.deepEqual(h.selected(),['word']);assert.deepEqual(h.fields(),[[1,2,1,6]]);
 assert.equal(h.undoManager.captures,1);
});
test('input of a different IME character is left alone',()=>{
 const h=harness('word');h.press('$',{keyCode:229});h.model.setText('＊');
 h.input('＊');
 assert.equal(h.text,'＊');assert.equal(h.editor.editCalls,0);assert.equal(h.wrap.deferred,null);
});
test('content transition restores a wrap selection when undo runs outside the history',()=>{
 const h=harness('word');h.press('$');assert.equal(h.text,'$word$');
 h.press('z',{ctrlKey:true});
 h.editor.selections=[new Selection(1,5,1,5)];
 h.model.setText('word');
 assert.deepEqual(h.selected(),['word']);assert.deepEqual(h.fields(),[[1,1,1,5]]);
});
test('the content fallback restores a typed edit undone outside the history',async()=>{
 const h=harness('word',[[1,3,1,3]]);
 h.select([[1,3,1,3]]);
 h.editor.executeEdits('typing',[{range:new Selection(1,3,1,3),text:'X'}],()=>[new Selection(1,4,1,4)]);
 await new Promise(r=>setTimeout(r,0));
 h.press('z',{ctrlKey:true});
 h.select([[1,4,1,4]]);
 h.model.setText('word');
 assert.deepEqual(h.fields(),[[1,3,1,3]]);
});
test('the content fallback ignores transitions without a recent undo shortcut',()=>{
 const h=harness('word');h.press('$');
 h.editor.selections=[new Selection(1,5,1,5)];h.model.setText('word');
 assert.equal(h.editor.setCalls,0);assert.equal(h.text,'word');
});
test('a remote edit during the undo window is not mistaken for an undo',()=>{
 const h=harness('word');h.press('$');h.press('z',{ctrlKey:true});
 h.editor.selections=[new Selection(1,5,1,5)];h.model.setText('unrelated remote text');
 assert.equal(h.editor.setCalls,0);
});
test('a normal wrap requests its own undo step',()=>{
 const h=harness('word');h.press('$');
 assert.equal(h.undoManager.captures,2);
});
test('a wrap above the caret restores offsets after the inserted delimiters',()=>{
 const h=harness('one two',[[1,1,1,4]]);h.press('_');assert.equal(h.text,'_one_ two');h.model.text='one two';
 h.history.undo();assert.deepEqual(h.selected(),['one']);assert.deepEqual(h.fields(),[[1,1,1,4]]);
});
test('wrap history snapshots are attached to the stack item and capture boundaries',()=>{
 const h=harness('word');h.press('$');
 assert.equal(h.undoManager.captures,2);
 assert.equal(h.undoManager.undoStack.length,1);
 assert.ok(h.undoManager.undoStack[0].meta.size>0);
});
test('pruneDrafts is imported from the draft store',()=>assert.ok(sessionSource.includes("import {pruneDrafts} from '../draft-store.js';")));
test('session wires both fixes into the editor commands and DOM listeners',()=>{
 assert.ok(sessionSource.includes('createSelectionHistory({editor,model,monaco})')&&sessionSource.includes('selectionHistory.setUndoManager(undo);'));
 assert.ok(sessionSource.includes('()=>selectionHistory.undo()')&&sessionSource.includes('()=>selectionHistory.redo()'));
 assert.ok(sessionSource.includes('createWrapController({editor,model,monaco,isReadOnly:'));
 assert.ok(sessionSource.includes("'beforeinput',onBeforeInput,true")&&sessionSource.includes("'input',onInput"));
 assert.ok(sessionSource.includes('handleCompositionStart')&&sessionSource.includes('handleCompositionEnd'));
 assert.ok(sessionSource.includes('selectionHistory?.destroy();undo?.destroy();'));
});