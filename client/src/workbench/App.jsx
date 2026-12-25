import React,{forwardRef,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tooltip from '@radix-ui/react-tooltip';
import {PanelLeft,Columns2,Code2,Eye,MoreHorizontal,Download,RotateCw,Save,Check,WrapText,Link2,Users,FileText,ListTree,Search,ArrowUpRight,X,AlertCircle,LoaderCircle} from 'lucide-react';
import {createStore,initialState,statusPresentation,OUTLINE_DRAWER_AT,outlineOpenForWidth,layoutForWidth} from './state.js';
import {mountSession} from './session.js';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.main.js';

const IconButton=forwardRef(function IconButton({label,children,className='',...props},ref){return <button ref={ref} type="button" className={'icon-button '+className} aria-label={label} {...props}>{children}</button>;});
function Hint({label,children}){return <Tooltip.Root><Tooltip.Trigger asChild>{children}</Tooltip.Trigger><Tooltip.Portal><Tooltip.Content className="tooltip" sideOffset={7}>{label}</Tooltip.Content></Tooltip.Portal></Tooltip.Root>;}
const Action=forwardRef(function Action({label,children,...props},ref){return <Hint label={label}><IconButton ref={ref} label={label} {...props}>{children}</IconButton></Hint>;});
function MenuItem({icon:Icon,children,shortcut,...props}){return <Menu.Item className="menu-item" {...props}>{Icon&&<Icon size={15}/>}<span>{children}</span>{shortcut&&<kbd>{shortcut}</kbd>}</Menu.Item>;}
function CheckItem({checked,onCheckedChange,children,shortcut}){return <Menu.CheckboxItem className="menu-item checkbox-item" checked={checked} onCheckedChange={onCheckedChange}><span className="menu-check"><Menu.ItemIndicator><Check size={14}/></Menu.ItemIndicator></span><span>{children}</span>{shortcut&&<kbd>{shortcut}</kbd>}</Menu.CheckboxItem>;}
function MenuSurface({children}){return <Menu.Portal><Menu.Content className="menu-surface" align="end" sideOffset={8} collisionPadding={8} loop>{children}</Menu.Content></Menu.Portal>;}
function ViewMenu({layout,setLayout}){const Icon=layout==='split'?Columns2:layout==='editor'?Code2:Eye;return <Menu.Root modal={false}><Menu.Trigger asChild><IconButton label="切换视图" title="切换编辑与预览视图"><Icon size={17}/></IconButton></Menu.Trigger><MenuSurface><Menu.Label className="menu-label">视图</Menu.Label><Menu.RadioGroup value={layout} onValueChange={setLayout}>{[['editor',Code2,'仅编辑'],['split',Columns2,'编辑与预览'],['preview',Eye,'仅预览']].map(([value,I,label])=><Menu.RadioItem key={value} value={value} className="menu-item"><I size={15}/><span>{label}</span><Menu.ItemIndicator className="radio-check"><Check size={14}/></Menu.ItemIndicator></Menu.RadioItem>)}</Menu.RadioGroup></MenuSurface></Menu.Root>;}
function MoreMenu({s,actions,outlineOpen,setOutlineOpen,onReload,onAbout,triggerRef}){return <Menu.Root modal={false}><Menu.Trigger asChild><IconButton ref={triggerRef} label="更多操作" title="更多操作"><MoreHorizontal size={19}/></IconButton></Menu.Trigger><MenuSurface><Menu.Label className="menu-label">文稿</Menu.Label><MenuItem icon={ListTree} onSelect={actions.quickOutline} disabled={s.phase!=='ready'} shortcut="Ctrl ⇧ O">转到标题…</MenuItem><MenuItem icon={Download} onSelect={()=>actions.download()} disabled={s.phase!=='ready'}>下载 Markdown 副本</MenuItem><MenuItem icon={RotateCw} onSelect={onReload}>重新加载文稿</MenuItem><Menu.Separator className="menu-separator"/><Menu.Label className="menu-label">编辑偏好</Menu.Label><CheckItem checked={outlineOpen} onCheckedChange={setOutlineOpen}>显示文稿大纲</CheckItem><CheckItem checked={s.wrapped} onCheckedChange={actions.setWrapped} shortcut="Alt Z">自动换行</CheckItem><CheckItem checked={s.syncScroll} onCheckedChange={actions.setSyncScroll}>同步滚动</CheckItem><Menu.Separator className="menu-separator"/><MenuItem onSelect={onAbout}>关于</MenuItem></MenuSurface></Menu.Root>;}
function Toolbar({s,actions,outlineOpen,setOutlineOpen,layout,setLayout,onReload,onAbout,outlineTriggerRef,moreTriggerRef}){const status=statusPresentation(s);return <header className="toolbar"><div className="toolbar-leading"><Action ref={outlineTriggerRef} label="切换文稿大纲" aria-pressed={outlineOpen} onClick={()=>setOutlineOpen(!outlineOpen)} className={outlineOpen?'is-active':''}><PanelLeft size={17}/></Action><span className="toolbar-rule"/><FileText size={17} className="file-icon" aria-hidden="true"/><h1 className="file-name" title={s.name}>{s.name}</h1><span className={'save-status tone-'+status.tone} role="status" aria-live="polite" title={s.status?.savedAt?'最近保存 '+new Date(s.status.savedAt).toLocaleTimeString():undefined}>{status.busy?<LoaderCircle size={12} className="spin"/>:status.tone==='success'?<Check size={12}/>:null}<span>{status.label}</span></span></div><nav className="toolbar-actions" aria-label="文稿操作">{s.peers.length>0&&<span className="peer-count" title={s.peers.length+' 个已验证的协作连接'}><Users size={14}/><span>{s.peers.length}</span></span>}{s.authorized||s.phase!=='ready'?<Action label="保存 · Ctrl+S" onClick={actions.save} disabled={s.demo||s.readOnly||!s.connected||s.phase!=='ready'}><Save size={16}/></Action>:null}<span className="toolbar-rule"/><ViewMenu layout={layout} setLayout={setLayout}/><MoreMenu triggerRef={moreTriggerRef} s={s} actions={actions} outlineOpen={outlineOpen} setOutlineOpen={setOutlineOpen} onReload={onReload} onAbout={onAbout}/></nav></header>;}
function Outline({s,onPick,compact=false}){return <><div className="outline-heading"><span>文稿大纲</span>{!compact&&<span className="subtle-count">{s.headings.length}</span>}</div><nav className="outline-list" aria-label="文稿标题">{s.headings.length?s.headings.map(h=><button key={h.id} type="button" className={'outline-item '+(s.activeHeading===h.id?'current':'')} aria-current={s.activeHeading===h.id?'location':undefined} title={h.text} style={{paddingLeft:14+(h.level-1)*12}} onClick={()=>onPick(h.id)}>{h.text||'未命名标题'}</button>):<p className="outline-empty">文稿中的标题会显示在这里</p>}</nav></>;}
function MobileOutline({open,onOpenChange,s,onPick,returnFocus}){return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="drawer-overlay"/><Dialog.Content className="outline-drawer" aria-describedby={undefined} onCloseAutoFocus={e=>{e.preventDefault();returnFocus?.();}}><div className="drawer-title"><Dialog.Title>文稿大纲</Dialog.Title><Dialog.Close asChild><IconButton label="关闭文稿大纲"><X size={17}/></IconButton></Dialog.Close></div><Outline s={s} compact onPick={id=>{onPick(id);onOpenChange(false);}}/></Dialog.Content></Dialog.Portal></Dialog.Root>;}
function RecoveryBar({s,actions}){if(!s.recovery?.pending)return null;return <section className="recovery-bar" aria-label="本机草稿恢复"><AlertCircle size={16}/><div className="recovery-copy"><strong>发现未保存的本机草稿</strong><span>{s.recovery.cloudChanged?'云端内容已变化。':''}恢复前请先比对；不会自动覆盖云端。</span></div><div className="recovery-actions"><button className="text-button accent" onClick={actions.restoreDraft}>恢复草稿</button><button className="text-button" onClick={actions.downloadDraft}>下载草稿</button><button className="text-button" onClick={actions.discardDraft}>保留云端</button></div></section>;}
let conflictSeq=0;
function ConflictBody({model,actions,busy}){
 const diffHostRef=useRef(null),resultHostRef=useRef(null),stateRef=useRef(null);
 const [mounted,setMounted]=useState(false);
 const [changes,setChanges]=useState(null);
 const [sideBySide,setSideBySide]=useState(true);
 const [manual,setManual]=useState(false);
 useEffect(()=>{
  const id=++conflictSeq;
  const uri=name=>monaco.Uri.parse('inmemory://wopi-conflict/'+id+'/'+name);
  const oursModel=monaco.editor.createModel(model.ours,'markdown',uri('local.md'));
  const theirsModel=monaco.editor.createModel(model.theirs,'markdown',uri('cloud.md'));
  const resultModel=monaco.editor.createModel(model.ours,'markdown',uri('result.md'));
  const common={automaticLayout:true,minimap:{enabled:false},wordWrap:'on',scrollBeyondLastLine:false,fontSize:12,lineHeight:20,renderOverviewRuler:false,ignoreTrimWhitespace:false,padding:{top:6,bottom:8}};
  const diff=monaco.editor.createDiffEditor(diffHostRef.current,{...common,readOnly:true,originalEditable:false,renderSideBySide:true});
  diff.setModel({original:oursModel,modified:theirsModel});
  const result=monaco.editor.create(resultHostRef.current,{...common,model:resultModel,ariaLabel:'合并结果',fontSize:13,lineHeight:21});
  result.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyZ,()=>result.trigger('keyboard','undo',null));
  result.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyMod.Shift|monaco.KeyCode.KeyZ,()=>result.trigger('keyboard','redo',null));
  result.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyY,()=>result.trigger('keyboard','redo',null));
  const st={diff,result,oursModel,theirsModel,resultModel,applying:false};
  const subDiff=diff.onDidUpdateDiff(()=>{if(stateRef.current===st)setChanges((diff.getLineChanges()||[]).length);});
  const subResult=resultModel.onDidChangeContent(()=>{if(!st.applying)setManual(true);});
  stateRef.current=st;setMounted(true);
  return ()=>{subDiff.dispose();subResult.dispose();diff.dispose();result.dispose();oursModel.dispose();theirsModel.dispose();resultModel.dispose();stateRef.current=null;setMounted(false);};
 },[model]);
 useEffect(()=>{stateRef.current?.diff?.updateOptions({renderSideBySide:sideBySide});},[sideBySide]);
 const setText=text=>{const st=stateRef.current;if(!st)return;st.applying=true;st.result.pushUndoStop();st.result.executeEdits('conflict-fill',[{range:st.resultModel.getFullModelRange(),text,forceMoveMarkers:true}]);st.result.pushUndoStop();st.applying=false;setManual(false);};
 const undo=()=>stateRef.current?.result.trigger('toolbar','undo',null);
 const redo=()=>stateRef.current?.result.trigger('toolbar','redo',null);
 const finish=()=>{const st=stateRef.current;if(st)actions.resolveConflict(st.resultModel.getValue());};
 const cloudOnly=model.base===model.ours&&model.theirs!==model.ours;
 return <>
  <header className="merge-head">
   <Dialog.Title>合并本地与云端内容</Dialog.Title>
   <span className="merge-progress">{changes===null?'正在比较差异…':changes+' 处差异'}</span>
   <span className="merge-spacer"/>
   <Dialog.Close asChild><button className="text-button">取消</button></Dialog.Close>
   <button type="button" className="text-button accent" onClick={finish} disabled={busy}>{busy?'正在保存…':'合并并保存'}</button>
  </header>
  <Dialog.Description className="merge-desc">{cloudOnly?'本地相对基线没有改动，云端被外部改写。对照下方差异确认后可直接保存（保留本地），或改用云端内容；也可以直接编辑合并结果。':'本地与云端的差异列在下方：可对照后保留本地、改用云端或直接编辑合并结果，最后合并并保存。'}</Dialog.Description>
  <div className="merge-body">
   <section className="merge-diff">
    <header><span>差异：当前（本地） → 传入（云端）</span><button type="button" className="text-button" onClick={()=>setSideBySide(v=>!v)}>{sideBySide?'行内对比':'并排对比'}</button></header>
    <div ref={diffHostRef} className="merge-diff-host" role="group" aria-label="本地与云端差异"/>
   </section>
   <div className="merge-actions">
    <button type="button" className="text-button" onClick={()=>setText(model.ours)} disabled={busy}>保留本地内容</button>
    <button type="button" className="text-button" onClick={()=>setText(model.theirs)} disabled={busy}>采用云端内容</button>
    <span className="subtle-count">{manual?'合并结果已手动编辑':'合并结果可编辑'}</span>
   </div>
   <section className="merge-result">
    <header><span>合并结果（可编辑）</span><span className="merge-result-tools"><button type="button" className="text-button" onClick={undo} title="撤销 Ctrl+Z">撤销</button><button type="button" className="text-button" onClick={redo} title="重做 Ctrl+Shift+Z / Ctrl+Y">重做</button><span className="subtle-count">{manual?'手动编辑中 · Ctrl+Z 撤销':'可直接编辑 · Ctrl+Z 撤销'}</span></span></header>
    <div ref={resultHostRef} className="merge-result-host"/>
   </section>
  </div>
 </>;
}
function ConflictDialog({s,actions,returnFocus}){
 const c=s.conflict;
 const model=useMemo(()=>{if(!c)return null;const lf=t=>String(t||'').replace(/\r\n/g,'\n');return {base:lf(c.base),ours:lf(c.ours),theirs:lf(c.theirs)};},[c]);
 return <Dialog.Root open={!!c} onOpenChange={open=>{if(!open)actions.closeConflict();}}>
  <Dialog.Portal><Dialog.Overlay className="dialog-overlay"/>
   <Dialog.Content className="merge-dialog" onCloseAutoFocus={e=>{e.preventDefault();returnFocus?.();}}>
    {model?<ConflictBody model={model} actions={actions} busy={s.conflictBusy}/>:null}
   </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
function StatusBar({s}){return <footer className="statusbar"><div className="cursor-meta"><span>Ln {s.cursor.line}, Col {s.cursor.column}</span>{s.cursor.selected>0&&<span>选中 {s.cursor.selected}</span>}</div><span className="status-notice" role="status" aria-live="polite" title={s.notice}>{s.demo?'交互预览 · 不连接或写入文件':s.notice}</span><div className="document-meta">{s.duration!==null&&<span className="preview-time" title="最近一次预览渲染耗时">{Math.round(s.duration)} ms</span>}<span>UTF-8</span><span>{s.eol}</span><span>Markdown</span></div></footer>;}
function ReloadDialog({open,onOpenChange,actions,returnFocus}){return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="confirm-dialog" onCloseAutoFocus={e=>{e.preventDefault();returnFocus?.();}}><Dialog.Title>重新加载文稿？</Dialog.Title><Dialog.Description>当前可能有尚未保存的修改或本机草稿。建议先下载副本，重新加载不会保证这些修改已经写入云端。</Dialog.Description><div className="dialog-actions"><button className="text-button" onClick={()=>actions.download()}>下载当前副本</button><Dialog.Close asChild><button className="text-button">取消</button></Dialog.Close><button className="text-button accent" onClick={()=>actions.reload()}>继续重新加载</button></div></Dialog.Content></Dialog.Portal></Dialog.Root>;}
function AboutDialog({open,onOpenChange,returnFocus}){const info=__BUILD_INFO__;return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="confirm-dialog about-dialog" onCloseAutoFocus={e=>{e.preventDefault();returnFocus?.();}}><Dialog.Title>关于</Dialog.Title><Dialog.Description>当前浏览器加载的前端构建版本（不是服务器运行时版本）。</Dialog.Description><dl className="build-info"><dt>Git commit</dt><dd><code>{info.hash}{info.dirty===true?' (Dirty)':info.dirty===null?' (状态未知)':''}</code></dd><dt>构建时间 (UTC)</dt><dd><time dateTime={info.builtAt}>{info.builtAt}</time></dd></dl><div className="dialog-actions"><Dialog.Close asChild><button className="text-button accent">关闭</button></Dialog.Close></div></Dialog.Content></Dialog.Portal></Dialog.Root>;}
export default function App(){
 const store=useMemo(()=>createStore(initialState),[]),s=useSyncExternalStore(store.subscribe,store.getSnapshot),rootRef=useRef(null),editorRef=useRef(null),previewRef=useRef(null),sessionRef=useRef(null),outlineTriggerRef=useRef(null),moreTriggerRef=useRef(null),layoutChosen=useRef(false),dragging=useRef(false);
 const [narrow,setNarrow]=useState(window.innerWidth<OUTLINE_DRAWER_AT),[outlineOpen,setOutlineOpen]=useState(outlineOpenForWidth(window.innerWidth)),[layout,setLayoutState]=useState(layoutForWidth(window.innerWidth)),[share,setShare]=useState(50),[reloadOpen,setReloadOpen]=useState(false),[aboutOpen,setAboutOpen]=useState(false);
 const actions=useMemo(()=>new Proxy({}, {get(_target,key){return (...args)=>sessionRef.current?.[key]?.(...args);}}),[]);
 useEffect(()=>{const session=mountSession({editorHost:editorRef.current,previewHost:previewRef.current,store});sessionRef.current=session;return()=>{session.destroy();sessionRef.current=null;};},[store]);
 useEffect(()=>{const node=rootRef.current,observer=new ResizeObserver(entries=>{const width=entries[0].contentRect.width,small=width<OUTLINE_DRAWER_AT;setNarrow(old=>{if(old!==small)setOutlineOpen(!small);return small;});if(!layoutChosen.current)setLayoutState(old=>old===layoutForWidth(width)?old:layoutForWidth(width));});observer.observe(node);return()=>observer.disconnect();},[]);
 useLayoutEffect(()=>{actions.layout();},[layout,narrow,outlineOpen,share,actions]);
 const setLayout=value=>{layoutChosen.current=true;setLayoutState(value);};
 const onReload=()=>{if(actions.hasUnsaved())setReloadOpen(true);else actions.reload();};
 const split=value=>setShare(Math.max(20,Math.min(80,value)));
 const peerStyle=s.peers.map(({id,user})=>Number.isSafeInteger(id)&&/^#[a-f0-9]{6}$/i.test(user.color||'')?'.yRemoteSelection-'+id+'{background:'+user.color+'33}.yRemoteSelectionHead-'+id+'{border-left:2px solid '+user.color+'}':'').join('');
 return <Tooltip.Provider delayDuration={500}><div ref={rootRef} className="workbench" data-shell="react-radix" data-layout={layout} data-narrow={narrow}><style>{peerStyle}</style><Toolbar outlineTriggerRef={outlineTriggerRef} moreTriggerRef={moreTriggerRef} s={s} actions={actions} outlineOpen={outlineOpen} setOutlineOpen={setOutlineOpen} layout={layout} setLayout={setLayout} onReload={onReload} onAbout={()=>setAboutOpen(true)}/>{s.banner&&<div className={'session-banner '+(s.phase==='error'?'is-error':'')} role="alert"><AlertCircle size={15}/><span>{s.banner}</span>{s.bannerKind==='blocked'&&<span className="banner-actions"><button className="text-button" onClick={()=>actions.download()}>下载当前内容</button>{String(s.status?.blocked||'').includes('external-file-changed')&&<button className="text-button accent" onClick={()=>actions.loadConflict()} disabled={s.conflictBusy}>查看冲突并合并</button>}<button className="text-button" onClick={()=>actions.resolveBlocked()}>以云端为准重载</button></span>}{s.bannerKind==='session'&&<span className="banner-actions"><button className="text-button accent" onClick={()=>actions.download()}>下载当前内容</button></span>}</div>}<RecoveryBar s={s} actions={actions}/><div className="workspace">{!narrow&&outlineOpen&&<aside className="outline-panel"><Outline s={s} onPick={actions.goToHeading}/></aside>}<main className="editor-workspace" style={layout==='split'?{gridTemplateColumns:'minmax(0,'+share+'fr) 7px minmax(0,'+(100-share)+'fr)'}:undefined}><section className="source-panel" hidden={layout==='preview'} aria-label="Markdown 源码"><div ref={editorRef} className="editor-host"/><div className="loading-mask" hidden={s.phase==='ready'&&s.initialSynced}>{s.phase==='error'?<><FileText size={25}/><strong>尚未打开文稿</strong><span>{s.banner}</span></>:<><LoaderCircle size={18} className="spin"/><span>正在载入文稿…</span></>}</div></section><div role="separator" className="splitter" hidden={layout!=='split'} tabIndex={0} aria-label="调整编辑与预览宽度" aria-orientation="vertical" aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round(share)} onDoubleClick={()=>split(50)} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){split(share+(e.key==='ArrowLeft'?-5:5));e.preventDefault();}}} onPointerDown={e=>{if(e.button===0){dragging.current=true;e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault();}}} onPointerMove={e=>{if(dragging.current){const r=e.currentTarget.parentElement.getBoundingClientRect();split((e.clientX-r.left)/r.width*100);}}} onPointerUp={()=>dragging.current=false} onPointerCancel={()=>dragging.current=false} onLostPointerCapture={()=>dragging.current=false}/><section className="preview-panel" hidden={layout==='editor'} aria-label="Markdown 预览"><div ref={previewRef} className="preview-content"/></section></main></div><StatusBar s={s}/>{narrow&&<MobileOutline returnFocus={()=>outlineTriggerRef.current?.focus()} open={outlineOpen} onOpenChange={setOutlineOpen} s={s} onPick={actions.goToHeading}/>}<AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} returnFocus={()=>moreTriggerRef.current?.focus()}/><ReloadDialog returnFocus={()=>moreTriggerRef.current?.focus()} open={reloadOpen} onOpenChange={setReloadOpen} actions={actions}/><ConflictDialog s={s} actions={actions} returnFocus={()=>moreTriggerRef.current?.focus()}/></div></Tooltip.Provider>;
}
