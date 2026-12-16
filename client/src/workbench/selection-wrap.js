// Auto-wrap a non-empty selection with its delimiter (`*`, `_`, `~`, `$`). Kept out of
// session.js so the key/composition policy can be exercised without a browser. The controller
// only reads the events and the editor/model/monaco it is given.
export const wrapPairs={'*':'*','_':'_','~':'~','$':'$'};

const isModified=(event,browser)=>!!(event.ctrlKey||event.metaKey||event.altKey||browser?.ctrlKey||browser?.metaKey||browser?.altKey);
const isBackward=sel=>sel.selectionStartLineNumber>sel.positionLineNumber||(sel.selectionStartLineNumber===sel.positionLineNumber&&sel.selectionStartColumn>sel.positionColumn);

// Replace every selection with `key + text + pair`, keeping the inner text selected with the
// original direction. Edits are expressed in pre-edit offsets; the shift of an earlier edit is
// the combined delimiter length of every span that ends at or before this span's start.
export function wrapRanges(editor,model,monaco,selections,key,pair){
 const spans=selections.map(sel=>({sel,start:model.getOffsetAt(sel.getStartPosition()),end:model.getOffsetAt(sel.getEndPosition())}));
 const edits=spans.map(({sel})=>({range:sel,text:key+model.getValueInRange(sel)+pair,forceMoveMarkers:true}));
 editor.executeEdits('wrap-selection',edits,()=>spans.map(({sel,start,end})=>{
  const shift=spans.reduce((sum,other)=>sum+(other.end<=start?key.length+pair.length:0),0);
  const first=model.getPositionAt(start+shift+key.length),last=model.getPositionAt(end+shift+key.length);
  return isBackward(sel)?new monaco.Selection(last.lineNumber,last.column,first.lineNumber,first.column):new monaco.Selection(first.lineNumber,first.column,last.lineNumber,last.column);
 }));
}

const spansOf=(model,selections)=>selections.map(sel=>{
 const start=model.getOffsetAt(sel.getStartPosition()),end=model.getOffsetAt(sel.getEndPosition());
 return {start,end,text:model.getValueInRange(sel),backward:isBackward(sel),anchor:isBackward(sel)?end:start,head:isBackward(sel)?start:end};
});

// Some IME/browser combinations never fire beforeinput for a key they pass through (notably
// WebKit), but they do insert the literal character and fire input. Undo that single insertion
// and wrap the text it replaced, so the visible result and the undo history match the normal path.
function wrapInserted(editor,model,monaco,spans,key,before,history){
 let expected=before;
 for(const span of [...spans].sort((a,b)=>b.start-a.start))expected=expected.slice(0,span.start)+key+expected.slice(span.end);
 if(model.getValue()!==expected)return false;
 const shiftOf=span=>spans.reduce((sum,other)=>sum+(other.end<=span.start?1-(other.end-other.start):0),0);
 const edits=spans.map(span=>{
  const pos=span.start+shiftOf(span),from=model.getPositionAt(pos),to=model.getPositionAt(pos+1);
  return {range:new monaco.Selection(from.lineNumber,from.column,to.lineNumber,to.column),text:key+span.text+key,forceMoveMarkers:true};
 });
 history?.begin({before:spans.map(s=>({anchor:s.anchor,head:s.head})),text:before,boundary:false});
 editor.executeEdits('wrap-selection',edits,()=>spans.map(span=>{
  const pos=span.start+shiftOf(span)+1,first=model.getPositionAt(pos),last=model.getPositionAt(pos+span.text.length);
  return span.backward?new monaco.Selection(last.lineNumber,last.column,first.lineNumber,first.column):new monaco.Selection(first.lineNumber,first.column,last.lineNumber,last.column);
 }));
 history?.commit();
 return true;
}

export function createWrapController({editor,model,monaco,isReadOnly=()=>false,history}){
 let deferred=null,composing=false;
 const fullSelection=()=>{const selections=editor.getSelections();return selections?.length&&!selections.some(sel=>sel.isEmpty())?selections:null;};
 function wrap(key,selections){
  history?.begin();
  wrapRanges(editor,model,monaco,selections,key,wrapPairs[key]);
  history?.commit();
 }
 function handleKeyDown(event){
  const browser=event.browserEvent,key=browser?.key||'';
  deferred=null;
  if(!Object.hasOwn(wrapPairs,key)||isReadOnly()||isModified(event,browser))return;
  // A live composition owns every keystroke: compositionstart/compositionend track it even when
  // a browser's KeyboardEvent.isComposing is unreliable.
  if(composing||browser.key==='Process'||browser.key==='Unidentified')return;
  const selections=fullSelection();if(!selections)return;
  // keyCode 229 means "the IME handled this key", not which character it produced. Defer it and
  // let beforeinput (or the resulting input event) prove that the literal delimiter was inserted.
  if(browser.keyCode===229){
   deferred={key,spans:spansOf(model,selections),before:model.getValue()};
   return;
  }
  event.preventDefault();event.stopPropagation();
  wrap(key,selections);
 }
 function handleBeforeInput(event){
  const data=event.data,isDelimiter=typeof data==='string'&&data.length===1&&Object.hasOwn(wrapPairs,data);
  let pending=deferred;
  // Capture the selection even if keydown could not name the key (e.g. key 'Unidentified' with
  // an IME active), as long as the character being inserted is one of our delimiters.
  if(!pending&&isDelimiter){
   const selections=fullSelection();
   if(selections&&!isReadOnly())pending=deferred={key:data,spans:spansOf(model,selections),before:model.getValue()};
  }
  if(!pending)return;
  if(data!==pending.key){deferred=null;return;}
  if(event.inputType&&!event.inputType.startsWith('insert'))return;
  // A composition-owned keystroke (or an event flagged isComposing) is not proven yet: keep the
  // pending wrap and let the input/compositionend path decide from the text that actually lands.
  if(event.isComposing||composing||isReadOnly())return;
  const selections=fullSelection();if(!selections)return;
  event.preventDefault();deferred=null;
  wrap(pending.key,selections);
 }
 function salvage(pending){
  if(!pending||isReadOnly())return false;
  return wrapInserted(editor,model,monaco,pending.spans,pending.key,pending.before,history);
 }
 function handleInput(){
  const pending=deferred;deferred=null;
  if(!pending)return;
  // Only the exact intended text change wraps; IME candidates, full-width punctuation and every
  // other edit fail wrapInserted's exact-text check and are left untouched.
  salvage(pending);
 }
 function handleKeyUp(event){
  // No beforeinput/input followed: nothing was inserted, drop the deferred wrap.
  if(deferred&&event.browserEvent?.key===deferred.key)deferred=null;
 }
 function handleCompositionStart(){composing=true;}
 // Some IMEs open a composition just to commit the literal delimiter. If that is exactly what
 // landed in the document, wrap it; any other composition text fails the exact-text check.
 function handleCompositionEnd(){composing=false;const pending=deferred;deferred=null;if(pending)salvage(pending);}
 return {handleKeyDown,handleBeforeInput,handleInput,handleKeyUp,handleCompositionStart,handleCompositionEnd,cancel(){deferred=null;},get deferred(){return deferred;}};
}
