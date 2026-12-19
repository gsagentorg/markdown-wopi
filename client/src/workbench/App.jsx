import React,{forwardRef,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tooltip from '@radix-ui/react-tooltip';
import {PanelLeft,Columns2,Code2,Eye,MoreHorizontal,Download,RotateCw,Save,Check,WrapText,Link2,Users,FileText,ListTree,Search,ArrowUpRight,X,AlertCircle,LoaderCircle} from 'lucide-react';
import {createStore,initialState,statusPresentation,OUTLINE_DRAWER_AT,outlineOpenForWidth,layoutForWidth} from './state.js';
import {mountSession} from './session.js';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.main.js';
import {buildHunks,chooseMerge,diffLines} from '../merge-core.js';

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
function sideChangedRanges(base,side){
 const ranges=[];let pos=0;
 for(const run of diffLines(base,side)){
  if(run.type==='equal')pos+=run.lines.length;
  else if(run.type==='insert'){if(run.lines.length)ranges.push({start:pos,end:pos+run.lines.length});pos+=run.lines.length;}
 }
 return ranges;
}
function CloudDiff({base,theirs}){
 const hostRef=useRef(null),editorRef=useRef(null);
 const [sideBySide,setSideBySide]=useState(true),[changes,setChanges]=useState(null);
 useEffect(()=>{
  const host=hostRef.current;if(!host)return;
  const id=++conflictSeq;
  const original=monaco.editor.createModel(base,'markdown',monaco.Uri.parse('inmemory://wopi-conflict/'+id+'/base.md'));
  const modified=monaco.editor.createModel(theirs,'markdown',monaco.Uri.parse('inmemory://wopi-conflict/'+id+'/cloud.md'));
  const editor=monaco.editor.createDiffEditor(host,{readOnly:true,originalEditable:false,automaticLayout:true,minimap:{enabled:false},wordWrap:'on',scrollBeyondLastLine:false,renderOverviewRuler:false,ignoreTrimWhitespace:false,fontSize:12,lineHeight:20,padding:{top:6,bottom:6}});
  editor.setModel({original,modified});
  editorRef.current=editor;
  const subscription=editor.onDidUpdateDiff(()=>{if(editorRef.current===editor)setChanges((editor.getLineChanges()||[]).length);});
  return ()=>{subscription.dispose();editor.dispose();original.dispose();modified.dispose();editorRef.current=null;};
 },[base,theirs]);
 useEffect(()=>{editorRef.current?.updateOptions({renderSideBySide:sideBySide});},[sideBySide]);
 return <div className="conflict-cloud">
   <div className="conflict-hunk-head"><span>云端改动（基线 → 当前云端）</span><span className="conflict-cloud-tools"><span className="subtle-count">{changes===null?'正在比较…':changes+' 处差异'}</span><button type="button" className="text-button" onClick={()=>setSideBySide(v=>!v)}>{sideBySide?'行内对比':'并排对比'}</button></span></div>
   <div ref={hostRef} className="conflict-diff-editor" role="group" aria-label="云端相对基线的差异"/>
  </div>;
}
function MergeEditor({model,actions,busy}){
 const hunks=model.hunks;
 const oursHostRef=useRef(null),theirsHostRef=useRef(null),resultHostRef=useRef(null),stateRef=useRef(null);
 const [picks,setPicks]=useState({});
 const [active,setActive]=useState(0);
 const [manual,setManual]=useState(false);
 const [mounted,setMounted]=useState(false);
 useEffect(()=>{setPicks({});setActive(0);setManual(false);},[model]);
 useEffect(()=>{
  const id=++conflictSeq;
  const uri=name=>monaco.Uri.parse('inmemory://wopi-merge/'+id+'/'+name);
  const oursModel=monaco.editor.createModel(model.ours,'markdown',uri('ours.md'));
  const theirsModel=monaco.editor.createModel(model.theirs,'markdown',uri('theirs.md'));
  const resultModel=monaco.editor.createModel('','markdown',uri('result.md'));
  const common={automaticLayout:true,minimap:{enabled:false},wordWrap:'on',scrollBeyondLastLine:false,fontSize:12,lineHeight:20,renderOverviewRuler:false,scrollbar:{verticalScrollbarSize:8,horizontalScrollbarSize:8},padding:{top:4,bottom:8}};
  const ours=monaco.editor.create(oursHostRef.current,{...common,model:oursModel,readOnly:true});
  const theirs=monaco.editor.create(theirsHostRef.current,{...common,model:theirsModel,readOnly:true});
  const result=monaco.editor.create(resultHostRef.current,{...common,model:resultModel});
  const decorate=(editor,ranges,className)=>editor.deltaDecorations([],ranges.map(r=>({range:new monaco.Range(r.start+1,1,Math.max(r.start+1,r.end),1),options:{isWholeLine:true,className}})));
  const st={oursModel,theirsModel,resultModel,ours,theirs,result,decorOurs:decorate(ours,sideChangedRanges(model.base,model.ours),'merge-line-changed'),decorTheirs:decorate(theirs,sideChangedRanges(model.base,model.theirs),'merge-line-changed'),decorResult:[],ranges:[],applying:false};
  const subscription=resultModel.onDidChangeContent(()=>{if(!st.applying)setManual(true);});
  stateRef.current=st;setMounted(true);
  return ()=>{subscription.dispose();ours.dispose();theirs.dispose();result.dispose();oursModel.dispose();theirsModel.dispose();resultModel.dispose();stateRef.current=null;setMounted(false);};
 },[model]);
 useEffect(()=>{
  if(!mounted)return;const st=stateRef.current;if(!st||manual)return;
  const res=chooseMerge(model.base,model.ours,model.theirs,picks);
  st.ranges=res.ranges;
  const top=st.result.getScrollTop();
  st.applying=true;st.resultModel.setValue(res.text.join('\n'));st.applying=false;
  st.result.setScrollTop(top);
 },[picks,manual,mounted,model]);
 useEffect(()=>{
  if(!mounted)return;const st=stateRef.current;if(!st)return;
  if(manual){st.decorResult=st.result.deltaDecorations(st.decorResult,[]);return;}
  const currentId=hunks[active]?.id;
  st.decorResult=st.result.deltaDecorations(st.decorResult,st.ranges.map(r=>({range:new monaco.Range(r.start+1,1,Math.max(r.start+1,r.end),1),options:{isWholeLine:true,className:r.id===currentId?'merge-line-active':'merge-line-changed'}})));
 },[active,picks,manual,mounted,model,hunks]);
 const remaining=hunks.filter(h=>!picks[h.id]).length;
 const focus=index=>{
  const n=hunks.length;if(!n)return;
  const i=Math.max(0,Math.min(n-1,index));setActive(i);
  const st=stateRef.current,r=st?.ranges.find(x=>x.id===hunks[i].id);
  if(st&&r)st.result.revealLineInCenter(Math.max(1,r.start+1));
 };
 const finish=()=>{const st=stateRef.current;if(st)actions.resolveConflict(st.resultModel.getValue());};
 const pickLabels=[['ours','采用当前'],['theirs','采用传入'],['both','两者（当前+传入）']];
 return <>
  <header className="merge-head">
   <Dialog.Title>合并本地与云端内容</Dialog.Title>
   <span className="merge-progress">第 {hunks.length?active+1:0} / {hunks.length} 处{hunks.length&&remaining?(' · 还有 '+remaining+' 处未决'):''}</span>
   <div className="merge-nav"><button type="button" className="text-button" onClick={()=>focus(active-1)} disabled={!hunks.length}>上一处</button><button type="button" className="text-button" onClick={()=>focus(active+1)} disabled={!hunks.length}>下一处</button></div>
   {manual&&<button type="button" className="text-button" onClick={()=>setManual(false)}>根据选择重置结果</button>}
   <span className="merge-spacer"/>
   <Dialog.Close asChild><button className="text-button">取消</button></Dialog.Close>
   <button type="button" className="text-button accent" onClick={finish} disabled={busy||remaining>0}>{busy?'正在保存…':remaining>0?('还有 '+remaining+' 处未选择'):'完成合并'}</button>
  </header>
  <Dialog.Description className="merge-desc">{hunks.length?(manual?'已手动编辑合并结果；逐块选择已停用，可「根据选择重置结果」后继续。':'逐块选择保留当前、传入或两者；全部解决后可完成合并。合并结果仍按既有文件锁与串行保存写回。'):'两边的改动互不重叠，结果已自动合并；可直接完成。'}</Dialog.Description>
  <div className="merge-body">
   <div className="merge-panes">
    <section className="merge-pane"><header><span>当前（本地）</span><span className="subtle-count">{model.ours.split('\n').length} 行</span></header><div ref={oursHostRef} className="merge-pane-host"/></section>
    <section className="merge-pane"><header><span>传入（云端）</span><span className="subtle-count">{model.theirs.split('\n').length} 行</span></header><div ref={theirsHostRef} className="merge-pane-host"/></section>
   </div>
   <div className="merge-blocks">{hunks.map((h,i)=><div key={h.id} className={'merge-block'+(i===active?' is-active':'')} onClick={()=>focus(i)}>
     <div className="merge-block-head"><span>块 {i+1} · 基线 {h.baseStart+1}{h.baseEnd>h.baseStart?'–'+h.baseEnd:''}</span>{picks[h.id]?<span className="subtle-count">{pickLabels.find(p=>p[0]===picks[h.id])[1]}</span>:<span className="conflict-hint">未选择</span>}</div>
     <div className="merge-block-actions">{pickLabels.map(([pick,label])=><button key={pick} type="button" className="text-button" aria-pressed={picks[h.id]===pick} disabled={manual} title={manual?'已手动编辑，需先重置':label} onClick={e=>{e.stopPropagation();setPicks(old=>({...old,[h.id]:pick}));setActive(i);}}>{label}</button>)}</div>
    </div>)}</div>
   <section className="merge-result"><header><span>合并结果（可编辑）</span><span className="subtle-count">{manual?'手动编辑中':'随块选择更新'}</span></header><div ref={resultHostRef} className="merge-result-host"/></section>
  </div>
 </>;
}
function ConflictDialog({s,actions,returnFocus}){
 const c=s.conflict;
 const model=useMemo(()=>{if(!c)return null;const lf=t=>String(t||'').replace(/\r\n/g,'\n');const base=lf(c.base),ours=lf(c.ours),theirs=lf(c.theirs);return {base,ours,theirs,hunks:buildHunks(base,ours,theirs).hunks};},[c]);
 const noLocalChange=!!model&&model.base===model.ours&&model.theirs!==model.ours;
 return <Dialog.Root open={!!c} onOpenChange={open=>{if(!open)actions.closeConflict();}}>
  <Dialog.Portal><Dialog.Overlay className="dialog-overlay"/>
   <Dialog.Content className="merge-dialog" onCloseAutoFocus={e=>{e.preventDefault();returnFocus?.();}}>
    {model&&noLocalChange?<>
     <header className="merge-head">
      <Dialog.Title>合并本地与云端内容</Dialog.Title>
      <span className="merge-spacer"/>
      <Dialog.Close asChild><button className="text-button">取消</button></Dialog.Close>
      <button type="button" className="text-button" onClick={()=>{actions.closeConflict();actions.resolveBlocked();}}>用云端内容</button>
      <button type="button" className="text-button accent" onClick={()=>actions.resolveConflict(model.ours)} disabled={s.conflictBusy}>{s.conflictBusy?'正在保存…':'用本地内容覆盖云端'}</button>
     </header>
     <Dialog.Description className="merge-desc">相对基线，本地没有新的改动；云端被外部改写成下面这样。请选择用云端内容，或明确用本地内容覆盖云端。</Dialog.Description>
     <div className="merge-body merge-body-simple"><CloudDiff base={model.base} theirs={model.theirs}/></div>
    </>:model?<MergeEditor model={model} actions={actions} busy={s.conflictBusy}/>:null}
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
