// Y.UndoManager restores document content but never the editor selection, so undoing an
// auto-wrap used to leave the caret at the end of the restored text (issue #8). A wrap records
// the selection before and after its edits on the stack item it produced; undo/redo replay that
// snapshot. Items a user typed without a wrap carry no snapshot and keep Monaco/Yjs defaults.
// A snapshot is only replayed when the document length still matches, so a remote or external
// edit that changed the text cannot move the selection to stale offsets.
const SNAPSHOT='markdown-wopi/selection-snapshot';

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
 let pending=null;
 const onAdded=({stackItem})=>{
  if(!pending)return;
  stackItem.meta.set(SNAPSHOT,{before:pending.before,beforeLength:pending.beforeLength,after:null,afterLength:null});
  pending.item=stackItem;
 };
 undoManager.on('stack-item-added',onAdded);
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
 return {
  begin(){
   const before=collectSelection(editor,model);
   pending=before?{before,beforeLength:model.getValueLength(),item:null}:null;
   undoManager.stopCapturing();
   return !!pending;
  },
  commit(){
   if(!pending)return;
   const entry=pending.item?.meta.get(SNAPSHOT);
   if(entry){entry.after=collectSelection(editor,model);entry.afterLength=model.getValueLength();}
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
  destroy(){undoManager.off('stack-item-added',onAdded);}
 };
}