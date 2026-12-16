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

export function createSelectionHistory({editor,model,monaco,undoManager}={}){
 let pending=null,lastText=model.getValue(),lastSelection=collectSelection(editor,model),armedUntil=0,restoring=false,captured=null;
 const records=[];
 let undo=null;
 let onAdded,onUpdated;
 const entryFor=(before,beforeText)=>({before,beforeLength:(beforeText??'').length,after:null,afterLength:null,_beforeText:beforeText??null,_afterText:null});
 // Keep only a small window of recent before/after texts (not on every stack item) so the
 // transition fallback cannot grow memory with the undo depth.
 const remember=(entry)=>{
  if(!entry?.after||entry._beforeText==null||entry._afterText==null)return;
  records.push({before:entry.before,after:entry.after,beforeText:entry._beforeText,afterText:entry._afterText});
  if(records.length>MAX_RECORDS)records.shift();
  entry._beforeText=null;entry._afterText=null;
 };
 // A monotonic editing step's selection after the change settles is only known once the key/input
 // handler that produced it has returned, so it is recorded in a microtask.
 const scheduleAfter=(stackItem,refresh=false)=>{
  queueMicrotask(()=>{
   if(restoring)return;
   const entry=stackItem.meta.get(SNAPSHOT);
   if(!entry||(!refresh&&entry.after))return;
   entry.after=collectSelection(editor,model);
   const afterText=model.getValue();
   entry.afterLength=afterText.length;
   entry._afterText=afterText;
   remember(entry);
  });
 };
 const attach=stackItem=>{
  if(restoring)return;
  if(!pending){
   if(captured){
    const entry=entryFor(captured.selection,captured.text);
    if(!stackItem.meta.has(SNAPSHOT)){stackItem.meta.set(SNAPSHOT,entry);scheduleAfter(stackItem);}
   }
   captured=null;
   return;
  }
  if(!stackItem.meta.has(SNAPSHOT)){
   stackItem.meta.set(SNAPSHOT,entryFor(pending.before,pending.beforeText));
   pending.item=stackItem;
   scheduleAfter(stackItem);
  }
  captured=null;
 };
 // Listener order matters: this content listener is registered before the Yjs binding's, so on a
 // local edit it captures the pre-edit selection/text before the binding creates the undo item.
 const onContentChange=()=>{
  const text=model.getValue(),previous=lastText;
  if(!restoring&&!pending)captured={selection:lastSelection,text:previous};
  lastText=text;
  // Fallback for undos performed outside this module (Monaco's own undo command, or a browser
  // path that bypasses ours): replay a recorded before/after transition only right after an
  // undo/redo shortcut was pressed. Remote edits outside that window never move the caret.
  if(restoring||Date.now()>armedUntil)return;
  for(const record of records){
   if(previous===record.afterText&&text===record.beforeText){editor.setSelections(selectionFromSnapshot(record.before,model,monaco));return;}
   if(previous===record.beforeText&&text===record.afterText){editor.setSelections(selectionFromSnapshot(record.after,model,monaco));return;}
  }
 };
 const onSelectionChange=()=>{lastSelection=collectSelection(editor,model);};
 const contentSubscription=model.onDidChangeContent(onContentChange);
 const selectionSubscription=editor.onDidChangeCursorSelection?.(onSelectionChange);
 const onKeyDown=event=>{
  const browser=event.browserEvent,key=(browser?.key||'').toLowerCase();
  if((browser?.ctrlKey||browser?.metaKey)&&(key==='z'||key==='y'))armedUntil=Date.now()+WATCH_WINDOW_MS;
 };
 const keySubscription=editor.onKeyDown(onKeyDown);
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
 const api={
  setUndoManager(next){
   if(undo===next)return;
   if(undo){undo.off('stack-item-added',onAdded);undo.off('stack-item-updated',onUpdated);}
   undo=next;
   if(!undo)return;
   onAdded=({stackItem})=>attach(stackItem);
   onUpdated=({stackItem})=>{
    captured=null;
    if(restoring)return;
    if(pending){attach(stackItem);return;}
    const entry=stackItem.meta.get(SNAPSHOT);
    if(entry)scheduleAfter(stackItem,true);
   };
   undo.on('stack-item-added',onAdded);
   undo.on('stack-item-updated',onUpdated);
  },
  begin(options={}){
   const before=options.before||collectSelection(editor,model);
   const beforeText=options.text??model.getValue();
   pending=before?{before,beforeText,item:null}:null;
   // A new wrap gets its own undo step; a salvage of an IME literal insertion must merge into
   // the insertion's stack item so one undo restores the text from before that insertion.
   if(pending&&options.boundary!==false)undo?.stopCapturing();
   return !!pending;
  },
  commit(){
   if(!pending)return;
   const entry=pending.item?.meta.get(SNAPSHOT);
   const after=collectSelection(editor,model),afterText=model.getValue();
   if(entry){entry.after=after;entry.afterLength=afterText.length;entry._afterText=afterText;remember(entry);}
   pending=null;captured=null;
   undo?.stopCapturing();
  },
  undo(){
   if(!undo)return false;
   restoring=true;
   let item;
   try{item=undo.undo();}finally{restoring=false;}
   const entry=item?.meta.get(SNAPSHOT);
   if(!entry)return false;
   transfer(entry,undo.redoStack,item);
   return restore(entry,'before',model.getValueLength());
  },
  redo(){
   if(!undo)return false;
   restoring=true;
   let item;
   try{item=undo.redo();}finally{restoring=false;}
   const entry=item?.meta.get(SNAPSHOT);
   if(!entry)return false;
   transfer(entry,undo.undoStack,item);
   return restore(entry,'after',model.getValueLength());
  },
  destroy(){
   if(undo&&onAdded){undo.off('stack-item-added',onAdded);undo.off('stack-item-updated',onUpdated);}
   contentSubscription?.dispose?.();
   selectionSubscription?.dispose?.();
   keySubscription?.dispose?.();
  }
 };
 api.setUndoManager(undoManager);
 return api;
}
