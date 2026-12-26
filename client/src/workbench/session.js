import * as monaco from 'monaco-editor/esm/vs/editor/editor.main.js';
import * as Y from 'yjs';
import {MonacoBinding} from 'y-monaco';
import {WebsocketProvider} from 'y-websocket';
import * as decoding from 'lib0/decoding';
import {canEdit} from '../editor-state.js';
import {pruneDrafts} from '../draft-store.js';
import {followTheme} from '../theme.js';
import {appUrl,appWsUrl} from '../app-root.js';
import {renderMarkdown} from '../preview.js';
import {createPreviewPipeline} from '../preview-pipeline.js';
import {registerMarkdown} from '../monaco-features.js';
import {editorThemeName,registerEditorThemes} from '../editor-theme.js';
import {connectMonacoPreview} from '../monaco-preview-sync.js';
import {imageMarkdown} from '../embedded-images-core.js';
import {keepSession,recoverSession,watchSessionRecovery} from '../presence.js';
import {createRecoveryController} from './recovery-controller.js';
import {createSelectionHistory} from './selection-history.js';
import {createWrapController} from './selection-wrap.js';
import {activeHeading,mayReload,outlineAnchorLine,DISCONNECT_NOTICE,disconnectNoticeClearance} from './state.js';
import {demoDocument} from './demo.js';
import '../code-colors.css';
import 'katex/dist/katex.min.css';

globalThis.MonacoEnvironment={getWorker:()=>new Worker(appUrl('static/monaco/editor.worker.js'))};
// React owns views. This controller owns exactly one Monaco/Y.Doc/provider lifecycle.
export function mountSession({editorHost,previewHost,store}){
 const params=new URLSearchParams(location.hash.slice(1)),query=new URLSearchParams(location.search),sid=params.get('s'),demo=query.get('demo')==='1';
 let editor,model,provider,ydoc,binding,undo,selectionHistory,recovery,pipeline,previewSync,features,presence,sessionRecovery,data,lastStatus={},closed=false,initialSynced=false,authorized=false,renderToken=0,timer,themeCleanup,allowUnload=false,headingFrame;
 const disposables=[],cleanups=[],fetchAbort=new AbortController();
 const snapshot=()=>store.getSnapshot(),notice=text=>!closed&&store.set({notice:text}),clearReconnectNotice=()=>{const next=disconnectNoticeClearance({...snapshot(),synced:!!provider?.synced});if(next)store.set(next);},serialize=()=>model?.getValue().replace(/\n/g,data?.eol||'\n')||'';
 function readOnly(){const ro=!canEdit({authorized,blocked:!!lastStatus.blocked,initialSynced,pendingRecovery:recovery?.pending||snapshot().recovery?.pending});editor?.updateOptions({readOnly:ro});store.set({readOnly:ro,authorized});}
 async function renderStatus(state){if(closed)return;lastStatus=state||lastStatus;const token=++renderToken;store.set({status:{...lastStatus},connected:!!provider?.wsconnected});readOnly();if(lastStatus.blocked){store.set({banner:'文件锁、权限或恢复状态冲突：'+lastStatus.blocked+'。当前正文仍可下载。',bannerKind:'blocked'});return;}
  if(snapshot().bannerKind==='blocked')store.set({banner:'',bannerKind:'',conflict:null});if(demo||!model||!provider?.synced)return;
  const text=serialize(),bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));if(closed||token!==renderToken||text!==serialize())return;const hash=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');if(hash===lastStatus.persistedHash){store.set({localDirty:false});recovery?.saved(text);}else store.set({localDirty:true});
 }
 function analyze(){if(!model||closed)return;const headings=features.analyze(model).headings;store.set({headings,activeHeading:activeHeading(headings,editor.getPosition()?.lineNumber||1)});pipeline.update(model.getValue());}
 function updateDocument(){if(closed)return;renderToken++;recovery?.changed(serialize());store.set({localDirty:!demo});clearTimeout(timer);timer=setTimeout(analyze,100);}
 function position(){if(!editor||closed)return;const p=editor.getPosition(),selection=editor.getSelection();if(!p)return;store.set({cursor:{line:p.lineNumber,column:p.column,selected:selection?model.getValueLengthInRange(selection):0},activeHeading:activeHeading(snapshot().headings,p.lineNumber)});previewSync?.selection();}
 // Scrolling (wheel, preview-linked, programmatic reveal) never fires cursor events; without
 // this the outline highlight freezes on the last cursor section. rAF-throttled per frame.
 function syncHeadingFromViewport(){if(!editor||closed)return;const ranges=editor.getVisibleRanges();if(!ranges.length)return;store.set({activeHeading:activeHeading(snapshot().headings,outlineAnchorLine(ranges,editor.getPosition()?.lineNumber))});}
 function scheduleHeadingSync(){cancelAnimationFrame(headingFrame);headingFrame=requestAnimationFrame(()=>{headingFrame=null;syncHeadingFromViewport();});}
 function refreshPeers(){if(!provider||closed)return;const peers=[];for(const [id,state]of provider.awareness.getStates()){if(state.user)peers.push({id,user:state.user});}store.set({peers});}
 function download(text=serialize(),prefix=''){if(!model)return;const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=prefix+(data.name||'document.md');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function save(){if(demo)return notice('这是本机界面预览，不写入任何文件');if(lastStatus.expired)return notice('会话已过期：修改已保存在本机草稿，请下载副本或从 Cloudreve 重新打开后恢复');if(!provider?.wsconnected||!provider.synced||!authorized||lastStatus.blocked||recovery?.pending)return notice('尚未连接到可写房间，请保留或下载本机副本');provider.ws.send(new Uint8Array([5]));}
 function goToHeading(id){const h=snapshot().headings.find(h=>h.id===id);if(!h)return;editor.setPosition({lineNumber:h.line,column:1});editor.revealLineInCenter(h.line);editor.focus();}
 async function reauthorize(){
  // The socket was upgraded while the room was blocked, so write permission has to be
  // re-negotiated after a successful merge instead of only flipping a flag.
  if(demo||!sid||closed)return;
  try{
   const r=await fetch(appUrl('api/doc/'+encodeURIComponent(sid)));const j=await r.json();
   if(!r.ok||!j.ok)return;
   authorized=!!j.canWrite;
   if(j.collab&&j.collab.status)lastStatus=j.collab.status;
   if(j.canWrite)store.set({authorized,banner:'',bannerKind:'',conflict:null});
   else store.set({authorized});
   readOnly();void renderStatus(lastStatus);
   if(j.canWrite&&provider){provider.disconnect();setTimeout(()=>{if(!closed)provider.connect();},400);}
  }catch{}
 }
 const controller={get editor(){return editor;},get model(){return model;},get provider(){return provider;},get ydoc(){return ydoc;},get status(){return lastStatus;},get undo(){return undo;},save,download,goToHeading,quickOutline(){editor?.getAction('editor.action.quickOutline')?.run();},focus(){editor?.focus();},layout(){if(!closed)requestAnimationFrame(()=>!closed&&editor?.layout());},setWrapped(value){editor?.updateOptions({wordWrap:value?'on':'off'});store.set({wrapped:value});},setSyncScroll(value){if(snapshot().syncScroll!==value)previewSync?.toggle();store.set({syncScroll:value});},restoreDraft(){recovery?.restore();readOnly();},discardDraft(){recovery?.discard();readOnly();},downloadDraft(){recovery?.download();},loadConflict(){if(demo||!sid||!lastStatus.blocked)return;store.set({conflictBusy:true,conflict:store.getSnapshot().conflict});fetch(appUrl('api/conflict/'+encodeURIComponent(sid))).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||('HTTP '+r.status));store.set({conflict:{base:j.base||'',ours:j.ours,theirs:j.theirs,eol:j.eol||'\n'},conflictBusy:false});}).catch(e=>{store.set({conflictBusy:false});notice('读取冲突内容失败：'+e.message);});},closeConflict(){store.set({conflict:null});},resolveConflict(text){if(demo||!sid||typeof text!=='string')return;store.set({conflictBusy:true});fetch(appUrl('api/conflict/'+encodeURIComponent(sid)),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})}).then(async r=>{const j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||('HTTP '+r.status));store.set({conflict:null,conflictBusy:false});notice('冲突已合并，正在按既有锁流程保存');void reauthorize();}).catch(e=>{store.set({conflictBusy:false});notice('合并保存失败：'+e.message+'；本机内容仍保留，可重试');});},hasUnsaved(){return !mayReload(snapshot());},reload(){allowUnload=true;recovery?.flush();location.reload();},resolveBlocked(){if(demo||!sid||!lastStatus.blocked)return;fetch(appUrl('api/resolve/'+encodeURIComponent(sid)),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'use-cloud'})}).then(r=>{if(r.ok){allowUnload=true;location.reload();return;}notice('重置失败：HTTP '+r.status+'，请先下载当前内容');}).catch(e=>notice('重置失败：'+e.message));},destroy};
 async function start(){
  store.set({demo});if(!demo&&!sid)throw Error('请从 Cloudreve 打开 Markdown 文件。这个地址需要文件会话。');
  if(demo)data={...demoDocument,eol:'\n',canWrite:true,collab:{status:{},roomId:'demo'}};
  else {const response=await fetch(appUrl('api/doc/'+encodeURIComponent(sid)),{signal:fetchAbort.signal});data=await response.json();if(!response.ok||!data.ok)throw Error(data.error||'文稿加载失败');}
  if(closed)return;authorized=!!data.canWrite;const initial=data.content.replace(/\r\n/g,'\n');store.set({name:data.name,eol:data.eol==='\r\n'?'CRLF':'LF'});document.title=data.name+' · Markdown';
  model=monaco.editor.createModel('','markdown',monaco.Uri.parse('inmemory://wopi/'+data.collab.roomId+'/'+encodeURIComponent(data.name)));model.setEOL(monaco.editor.EndOfLineSequence.LF);
  registerEditorThemes(monaco);
  editor=monaco.editor.create(editorHost,{model,readOnly:true,automaticLayout:true,theme:editorThemeName(document.documentElement.classList.contains('dark')),wordWrap:'on',fontSize:14,lineHeight:23,fontFamily:'"Cascadia Code", "SFMono-Regular", Consolas, "Liberation Mono", monospace',minimap:{enabled:false},scrollBeyondLastLine:false,tabSize:4,insertSpaces:true,padding:{top:14,bottom:24},lineNumbersMinChars:3,glyphMargin:false,renderLineHighlight:'gutter',overviewRulerBorder:false,hideCursorInOverviewRuler:true,scrollbar:{verticalScrollbarSize:9,horizontalScrollbarSize:9},find:{addExtraSpaceOnTop:false},accessibilitySupport:'auto',wordBasedSuggestions:'off',quickSuggestions:{other:true,strings:true,comments:false},autoSurround:'always'});
  features=registerMarkdown(monaco);previewSync=connectMonacoPreview(editor,previewHost);pipeline=createPreviewPipeline({fallback:renderMarkdown,render(html,duration){if(closed)return;const top=previewHost.scrollTop;previewHost.innerHTML=html;previewHost.scrollTop=top;previewSync.afterRender();store.set({duration});},onError:notice});
  ydoc=new Y.Doc();const ytext=ydoc.getText('markdown');if(demo)ytext.insert(0,initial);
  else {provider=new WebsocketProvider(appWsUrl('collab'),data.collab.roomId,ydoc,{params:{sid},connect:false,disableBc:true,maxBackoffTime:5000});provider.messageHandlers[4]=(_encoder,decoder)=>{try{void renderStatus(JSON.parse(decoding.readVarString(decoder)));}catch{notice('协作状态消息无效');}};}
  // Register the selection-history content listener before the binding so it sees the pre-edit
  // state of every local model change before the binding turns it into an undo stack item.
  selectionHistory=createSelectionHistory({editor,model,monaco});
  binding=new MonacoBinding(ytext,model,new Set([editor]),provider?.awareness);undo=new Y.UndoManager(ytext,{trackedOrigins:new Set([binding])});
  selectionHistory.setUndoManager(undo);
  editor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyZ,()=>selectionHistory.undo());editor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyMod.Shift|monaco.KeyCode.KeyZ,()=>selectionHistory.redo());editor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyY,()=>selectionHistory.redo());editor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyS,save);editor.addCommand(monaco.KeyMod.Alt|monaco.KeyCode.KeyZ,()=>controller.setWrapped(!snapshot().wrapped));
  // IME-aware auto-wrap: a literal delimiter keypress in Chinese mode still wraps, while every
  // key a composition owns is left to the IME. beforeinput confirms what keydown could not.
  const wrap=createWrapController({editor,model,monaco,isReadOnly:()=>!!snapshot().readOnly,history:selectionHistory});
  disposables.push(editor.onKeyDown(wrap.handleKeyDown));
  // beforeinput sees the literal insertion when the browser reports it; some WebKit/IME
  // combinations only fire input, so that path wraps the character the IME inserted instead.
  const wrapNode=editor.getDomNode(),onBeforeInput=e=>wrap.handleBeforeInput(e),onInput=e=>wrap.handleInput(e),onWrapKeyUp=e=>wrap.handleKeyUp(e),onCompositionStart=()=>wrap.handleCompositionStart(),onCompositionEnd=()=>wrap.handleCompositionEnd(),onWrapFocusOut=()=>wrap.cancel();
  wrapNode.addEventListener('beforeinput',onBeforeInput,true);wrapNode.addEventListener('input',onInput);wrapNode.addEventListener('compositionstart',onCompositionStart,true);wrapNode.addEventListener('compositionend',onCompositionEnd,true);wrapNode.addEventListener('focusout',onWrapFocusOut,true);
  disposables.push(editor.onKeyUp(onWrapKeyUp));
  cleanups.push(()=>{wrapNode.removeEventListener('beforeinput',onBeforeInput,true);wrapNode.removeEventListener('input',onInput);wrapNode.removeEventListener('compositionstart',onCompositionStart,true);wrapNode.removeEventListener('compositionend',onCompositionEnd,true);wrapNode.removeEventListener('focusout',onWrapFocusOut,true);});
  disposables.push(model.onDidChangeContent(updateDocument),editor.onDidChangeCursorSelection(position),editor.onDidScrollChange(e=>{if(e.scrollTopChanged)scheduleHeadingSync();}));
  if(!demo){try{pruneDrafts(globalThis.localStorage);}catch{}}
  // Draft storage is a write-side safety net. A viewer that was never granted write access
  // (read-only share) must not create local drafts, and must not get a restore path that
  // would surface edits; only an authorized writer owns draft state.
  const ensureRecovery=()=>{if(demo||recovery||!authorized)return;recovery=createRecoveryController({key:data.draftKey,cloudText:data.content,onState(value){store.set({recovery:value});readOnly();},onRestore(text){editor.executeEdits('restore-draft',[{range:model.getFullModelRange(),text:text.replace(/\r\n/g,'\n'),forceMoveMarkers:true}]);editor.focus();},onNotice:notice,download,canRestore:()=>model.getValue()===initial});};
  ensureRecovery();
  if(provider){
   // An empty Y.Text's relative selection resolves to EOF after its first remote insert.
   // Sync step 2 has already applied that insert; normalize only the initial view, not reconnects.
   provider.on('sync',synced=>{if(closed)return;if(synced){if(!initialSynced){editor.setPosition({lineNumber:1,column:1});editor.setScrollTop(0);}initialSynced=true;sessionRecovery?.reset();}store.set({initialSynced});readOnly();if(synced){clearReconnectNotice();analyze();position();void renderStatus(lastStatus);}});
   provider.on('status',e=>{if(closed)return;store.set({connected:e.status==='connected'});if(e.status!=='connected'&&initialSynced)notice(DISCONNECT_NOTICE);else clearReconnectNotice();readOnly();void renderStatus(lastStatus);});
   const terminal=event=>{if(event?.code===4403&&(!authorized||lastStatus.blocked)){recovery?.flush();provider.disconnect();sessionRecovery?.stop();readOnly();notice('房间已变为只读或存在冲突，本地修改仍保留，请下载副本后处理');return;}authorized=false;lastStatus={...lastStatus,expired:true};recovery?.flush();provider.disconnect();sessionRecovery?.stop();readOnly();store.set({banner:'会话已过期或权限被拒绝，已切换为只读；修改已保留在本机草稿。请下载副本或从 Cloudreve 重新打开。',bannerKind:'session'});};
   sessionRecovery=recoverSession({flush:()=>recovery?.flush(),reopen:()=>fetch(appUrl('api/doc/'+encodeURIComponent(sid)),{signal:fetchAbort.signal}),reconnect(next){
    if(closed)return;
    if(next.collab?.roomId!==data.collab.roomId||next.collab?.epoch!==data.collab.epoch){notice('恢复房间不匹配，已保留本机草稿');return;}
    authorized=!!next.canWrite;lastStatus=next.collab.status;data={...data,...next};ensureRecovery();
    // Never seed or replace the model: protocol state vectors merge into this Y.Doc.
    provider.connect();readOnly();void renderStatus(lastStatus);
   },onTerminal:terminal,onTransient(){notice('连接暂时不可用，草稿已保留；正在尝试恢复会话');},onExhausted(){notice('自动恢复次数已用尽，本地正文仍保留；请下载副本或从 Cloudreve 重新打开');}});
   const recover=()=>{if(closed||lastStatus.expired)return;recovery?.flush();provider.disconnect();void sessionRecovery.recover();};
   cleanups.push(watchSessionRecovery({provider,recover,terminal,isClosed:()=>closed}));
   provider.awareness.on('change',refreshPeers);provider.awareness.setLocalStateField('user',data.collab.user);lastStatus=data.collab.status;provider.connect();
   presence=keepSession({ping:()=>fetch(appUrl('api/keepalive/'+sid),{method:'POST'}),onLost(status){if([401,403,404].includes(status))terminal();else recover();},onNotice:notice,interval:240000});
  }else {initialSynced=true;store.set({initialSynced:true});analyze();position();}
  if(!authorized)store.set({banner:data.lockedByOther?'文件由外部编辑器持锁。当前以只读方式查看共享内容。':'当前 Cloudreve 会话为只读，可以实时查看但不能修改。'});
  store.set({phase:'ready',authorized,status:{...lastStatus}});readOnly();
  const imageInput=async e=>{const file=[...(e.clipboardData?.files||e.dataTransfer?.files||[])].find(f=>f.type.startsWith('image/'));if(!file||snapshot().readOnly)return;e.preventDefault();try{const bytes=new Uint8Array(await file.arrayBuffer());if(closed||snapshot().readOnly)return;const md=imageMarkdown(bytes,file.name||'图片');editor.executeEdits('image-paste',[{range:editor.getSelection(),text:md,forceMoveMarkers:true}]);notice('图片已嵌入 Markdown 正文，随文稿保存');}catch(err){notice(err.message);}};
  const editorNode=editor.getDomNode();editorNode.addEventListener('paste',imageInput,true);editorNode.addEventListener('drop',imageInput,true);cleanups.push(()=>{editorNode.removeEventListener('paste',imageInput,true);editorNode.removeEventListener('drop',imageInput,true);});
  const links=e=>{const a=e.target.closest('a[href]');if(!a)return;const href=a.getAttribute('href');if(href.startsWith('#')){e.preventDefault();try{goToHeading(decodeURIComponent(href.slice(1)));}catch{}}else if(!/^(https?:|mailto:)/i.test(href)){e.preventDefault();notice('WOPI 未提供相对文件读取权限：'+href);}};previewHost.addEventListener('click',links);cleanups.push(()=>previewHost.removeEventListener('click',links));
  themeCleanup=followTheme(dark=>monaco.editor.setTheme(editorThemeName(dark)));
  if(query.has('qa')){globalThis.__wopiQA=controller;globalThis.__workbenchQA={store,controller,mountCount:(globalThis.__workbenchMounts=(globalThis.__workbenchMounts||0)+1)};}
 }
 const beforeUnload=e=>{if(allowUnload)return;if(controller.hasUnsaved()){recovery?.flush();e.preventDefault();e.returnValue='';}};
 const pageHide=e=>{if(e.persisted){recovery?.flush();provider?.disconnect();}else destroy();};
 const pageShow=e=>{if(e.persisted&&!closed){recovery?.flush();void sessionRecovery?.recover();}};
 window.addEventListener('beforeunload',beforeUnload);window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);
 function destroy(){if(closed)return;closed=true;renderToken++;fetchAbort.abort();clearTimeout(timer);cancelAnimationFrame(headingFrame);presence?.stop();sessionRecovery?.stop();recovery?.destroy();provider?.destroy();binding?.destroy();selectionHistory?.destroy();undo?.destroy();disposables.forEach(d=>d.dispose());cleanups.forEach(fn=>fn());pipeline?.destroy();previewSync?.destroy();features?.destroy();themeCleanup?.();editor?.dispose();model?.dispose();ydoc?.destroy();window.removeEventListener('beforeunload',beforeUnload);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);if(!demo&&sid)try{navigator.sendBeacon(appUrl('api/unlock/'+sid));}catch{}if(globalThis.__wopiQA===controller)delete globalThis.__wopiQA;}
 controller.ready=start().catch(e=>{if(!closed)store.set({phase:'error',banner:e.message});});return controller;
}
