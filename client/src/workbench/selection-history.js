// Y.UndoManager restores document content but never the editor selection, so undoing an
// auto-wrap used to leave the caret at the end of the restored text (issue #8). A wrap records
// the selection before and after its edits on the stack item it produced; undo/redo replay that
// snapshot. Items a user typed without a wrap carry no snapshot and keep Monaco/Yjs defaults.
//
// Two guards keep this safe around foreign changes: a snapshot is replayed only when the
// document length still matches, and the content-transition fallback only runs inside the short
// window after an undo/redo shortcut, so remote or external edits never move the caret.
const SNAPSHOT='markdown-wopi/selection-snapshot';
const WATCH_WINDOW_MS=2000;
const MAX_RECORDS=5;

export function collectSelection(editor,model){
 const selections=editor.getSelections();
 if(!selections?.length)return null;
 return selections.map(sel=>({anchor:model.getOffsetAt({lineNumber:sel.selectionStartLineNumber,column:sel.selectionStartColumn}),head:model.getOffsetAt({lineNumber:sel.positionLineNumber,column:sel.positionColumn})}));
}

export function selectionFromSnapshot(snapshot,model,monaco){
 const length=model.getValueLength(),clamp=offset=>Math.max(0,Math.min(offset,length));
 return snapshot.map(({anchor,head})=>{
  const start=model.getPositionAt(clamp(anchor)),end=model.getPositionAt(clamp(head));
  return new monaco.Selection(start.lineNumber,start.column,end.lineNumber,end.column);
 });
}

export function createSelectionHistory({editor,model,monaco,undoManager}){
 let pending=null,lastText=model.getValue(),armedUntil=0;
 const records=[];
 const entryOf=()=>({before:pending.before,beforeLength:pending.beforeText.length,after:null,afterLength:null,beforeText:pending.beforeText,afterText:null});
 // A merged transaction (see begin({boundary:false})) updates an existing stack item instead of
 // adding one, so the snapshot is attached from stack-item-updated in that case.
 const attach=stackItem=>{
  if(!pending||!stackItem||stackItem.meta.has(SNAPSHOT))return;
  stackItem.meta.set(SNAPSHOT,entryOf());
  pending.item=stackItem;
 };
 const onAdded=({stackItem})=>attach(stackItem);
 const onUpdated=({stackItem})=>attach(stackItem);
 undoManager.on('stack-item-added',onAdded);
 undoManager.on('stack-item-updated',onUpdated);
 const restore=(entry,phase,length)=>{
  const snapshot=entry?.[phase];
  if(!snapshot||entry[phase+'Length']!==length)return false;
  editor.setSelections(selectionFromSnapshot(snapshot,model,monaco));
  return true;
 };
 // Y.UndoManager stores the popped item on the opposite stack as a fresh object without meta,
 // so hand the snapshot over to the new top item before the stack can be used again.
 const transfer=(entry,stack,item)=>{
  const target=stack.at(-1);
  if(target&&target!==item&&!target.meta.has(SNAPSHOT))target.meta.set(SNAPSHOT,entry);
 };
 // Fallback for undos performed outside this module (Monaco's own command, a lost snapshot):
 // replay a recorded transition only right after an undo/redo shortcut was pressed.
 const onContentChange=()=>{
  const text=model.getValue(),previous=lastText;
  lastText=text;
  if(Date.now()>armedUntil)return;
  for(const record of records){
   if(previous===record.afterText&&text===record.beforeText){editor.setSelections(selectionFromSnapshot(record.before,model,monaco));return;}
   if(previous===record.beforeText&&text===record.afterText){editor.setSelections(selectionFromSnapshot(record.after,model,monaco));return;}
  }
 };
 const contentSubscription=model.onDidChangeContent(onContentChange);
 const onKeyDown=event=>{
  const browser=event.browserEvent,key=(browser?.key||'').toLowerCase();
  if((browser?.ctrlKey||browser?.metaKey)&&(key==='z'||key==='y'))armedUntil=Date.now()+WATCH_WINDOW_MS;
 };
 const keySubscription=editor.onKeyDown(onKeyDown);
 return {
  begin(options={}){
   const before=options.before||collectSelection(editor,model);
   const beforeText=options.text??model.getValue();
   pending=before?{before,beforeText,item:null}:null;
   // A new wrap gets its own undo step; a salvage of an IME literal insertion must merge into
   // the insertion's stack item so one undo restores the text from before that insertion.
   if(pending&&options.boundary!==false)undoManager.stopCapturing();
   return !!pending;
  },
  commit(){
   if(!pending)return;
   const entry=pending.item?.meta.get(SNAPSHOT);
   const after=collectSelection(editor,model),afterText=model.getValue();
   if(entry){entry.after=after;entry.afterLength=afterText.length;entry.afterText=afterText;}
   if(after){
    records.push({before:pending.before,after,beforeText:pending.beforeText,afterText});
    if(records.length>MAX_RECORDS)records.shift();
   }
   pending=null;
   undoManager.stopCapturing();
  },
  undo(){
   const item=undoManager.undo();
   const entry=item?.meta.get(SNAPSHOT);
   if(!entry)return false;
   transfer(entry,undoManager.redoStack,item);
   return restore(entry,'before',model.getValueLength());
  },
  redo(){
   const item=undoManager.redo();
   const entry=item?.meta.get(SNAPSHOT);
   if(!entry)return false;
   transfer(entry,undoManager.undoStack,item);
   return restore(entry,'after',model.getValueLength());
  },
  destroy(){
   undoManager.off('stack-item-added',onAdded);
   undoManager.off('stack-item-updated',onUpdated);
   contentSubscription?.dispose?.();
   keySubscription?.dispose?.();
  }
 };
}