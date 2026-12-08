// Auto-wrap a non-empty selection with its delimiter (`*`, `_`, `~`, `$`).
// Kept out of session.js so the key/composition policy can be exercised without a browser.
// The controller only reads the events and the editor/model/monaco it is given.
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

export function createWrapController({editor,model,monaco,isReadOnly=()=>false,history}){
 let deferred=null;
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
  // A composition owns every keystroke it sees: never steal candidates or committed text.
  if(browser.isComposing||browser.key==='Process'||browser.key==='Unidentified')return;
  const selections=fullSelection();if(!selections)return;
  // keyCode 229 means "the IME handled this key", not which character it produced. The key
  // value alone is therefore no proof that a literal delimiter is about to be inserted:
  // defer to beforeinput, which reports the real insertion, and wrap only if it inserts
  // exactly this delimiter. Otherwise the IME's own text is left completely alone.
  if(browser.keyCode===229){deferred=key;return;}
  event.preventDefault();event.stopPropagation();
  wrap(key,selections);
 }
 function handleBeforeInput(event){
  const key=deferred;deferred=null;
  if(!key||event.isComposing||event.inputType!=='insertText'||event.data!==key||isReadOnly())return;
  const selections=fullSelection();if(!selections)return;
  event.preventDefault();
  wrap(key,selections);
 }
 return {handleKeyDown,handleBeforeInput,cancel(){deferred=null;},get deferred(){return deferred;}};
}