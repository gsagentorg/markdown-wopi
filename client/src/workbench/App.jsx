import React,{forwardRef,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tooltip from '@radix-ui/react-tooltip';
import {PanelLeft,Columns2,Code2,Eye,MoreHorizontal,Download,RotateCw,Save,Check,WrapText,Link2,Users,FileText,ListTree,Search,ArrowUpRight,X,AlertCircle,LoaderCircle} from 'lucide-react';
import {createStore,initialState,statusPresentation,OUTLINE_DRAWER_AT,outlineOpenForWidth,layoutForWidth,readViewMode,writeViewMode} from './state.js';
import {mountSession} from './session.js';
import {buildHunks,chooseMerge,changeHunks,chooseIncoming,diffLines} from '../merge-core.js';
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
function hunkSideRanges(base,side,hunks){
 const segs=[];let bp=0,sp=0;
 for(const run of diffLines(base,side)){
  const len=run.lines.length;
  if(run.type==='equal'){bp+=len;sp+=len;continue;}
  if(run.type==='delete'){segs.push({b0:bp,b1:bp+len,s0:sp,s1:sp});bp+=len;}
  else{segs.push({b0:bp,b1:bp,s0:sp,s1:sp+len});sp+=len;}
 }
 return hunks.map(h=>{
  const rel=segs.filter(s=>{
   if(h.baseStart===h.baseEnd)return (s.b0===s.b1&&s.b0===h.baseStart)||(s.b0<h.baseStart&&h.baseStart<s.b1);
   return s.b0===s.b1?(s.b0>=h.baseStart&&s.b0<=h.baseEnd):(s.b0<h.baseEnd&&s.b1>h.baseStart);
  });
  if(!rel.length)return null;
  const s0=Math.min(...rel.map(s=>s.s0)),s1=Math.max(...rel.map(s=>s.s1));
  return {startLine:s0+1,endLine:s1>s0?s1:s0+1};
 });
}
function MergeEditor({model,actions,busy}){
 const incoming=model.base===model.ours&&model.theirs!==model.ours;
 const hunks=useMemo(()=>incoming?changeHunks(model.base,model.theirs).hunks:buildHunks(model.base,model.ours,model.theirs).hunks,[model,incoming]);
 const incomingHostRef=useRef(null),currentHostRef=useRef(null),resultHostRef=useRef(null),stateRef=useRef(null);
 const [mounted,setMounted]=useState(false);
 const [picks,setPicks]=useState({});
 const [active,setActive]=useState(null);
 const [manual,setManual]=useState(false);
 const [ranges,setRanges]=useState([]);
 useEffect(()=>{
  const id=++conflictSeq;
  const uri=name=>monaco.Uri.parse('inmemory://wopi-merge/'+id+'/'+name);
  const theirsModel=monaco.editor.createModel(model.theirs,'markdown',uri('incoming.md'));
  const oursModel=monaco.editor.createModel(model.ours,'markdown',uri('current.md'));
  const resultModel=monaco.editor.createModel('','markdown',uri('result.md'));
  const common={automaticLayout:true,minimap:{enabled:false},wordWrap:'on',scrollBeyondLastLine:false,fontSize:12,lineHeight:20,renderOverviewRuler:false,ignoreTrimWhitespace:false,padding:{top:4,bottom:8},scrollbar:{verticalScrollbarSize:8,horizontalScrollbarSize:8}};
  const incomingEd=monaco.editor.create(incomingHostRef.current,{...common,model:theirsModel,readOnly:true});
  const currentEd=monaco.editor.create(currentHostRef.current,{...common,model:oursModel,readOnly:true});
  const resultEd=monaco.editor.create(resultHostRef.current,{...common,model:resultModel,fontSize:13,lineHeight:21,ariaLabel:'合并结果'});
  resultEd.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyZ,()=>resultEd.trigger('keyboard','undo',null));
  resultEd.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyMod.Shift|monaco.KeyCode.KeyZ,()=>resultEd.trigger('keyboard','redo',null));
  resultEd.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyY,()=>resultEd.trigger('keyboard','redo',null));
  for(const ed of [incomingEd,currentEd]){const vz=ed.getDomNode().querySelector('.view-zones');if(vz)vz.removeAttribute('aria-hidden');}
  const st={incomingEd,currentEd,resultEd,theirsModel,oursModel,resultModel,applying:false,decorIncoming:[],decorCurrent:[],decorResult:[],zonesIncoming:[],zonesCurrent:[]};
  const subscription=resultModel.onDidChangeContent(()=>{if(!st.applying)setManual(true);});
  stateRef.current=st;setMounted(true);
  return ()=>{subscription.dispose();incomingEd.dispose();currentEd.dispose();resultEd.dispose();theirsModel.dispose();oursModel.dispose();resultModel.dispose();stateRef.current=null;setMounted(false);};
 },[model]);
 useEffect(()=>{
  if(!mounted)return;const st=stateRef.current;if(!st)return;
  if(manual)return;
  const res=incoming?chooseIncoming(model.base,model.theirs,picks):chooseMerge(model.base,model.ours,model.theirs,picks);
  setRanges(res.ranges);
  const text=res.text.join('\n');
  if(st.resultModel.getValue()!==text){
   st.applying=true;st.resultEd.pushUndoStop();
   st.resultEd.executeEdits('merge-apply',[{range:st.resultModel.getFullModelRange(),text,forceMoveMarkers:true}]);
   st.resultEd.pushUndoStop();st.applying=false;
  }
 },[picks,manual,mounted,model,incoming]);
 useEffect(()=>{
  if(!mounted)return;const st=stateRef.current;if(!st)return;
  const inRanges=hunkSideRanges(model.base,model.theirs,hunks);
  const ourRanges=hunkSideRanges(model.base,model.ours,hunks);
  const decorate=(ed,modelObj,ranges,prev)=>{
   if(!ranges.length)return ed.deltaDecorations(prev,[]);
   const lc=modelObj.getLineCount();
   const ds=ranges.map((r,h)=>{
    if(!r)return null;const sl=Math.max(1,Math.min(r.startLine,lc)),el=Math.max(sl,Math.min(r.endLine,lc));
    const id=hunks[h]?.id;
    const cls=picks[id]!==undefined?'merge-line-taken':(active===id?'merge-line-active':'merge-line-conflict');
    return {range:new monaco.Range(sl,1,el,1),options:{isWholeLine:true,className:cls}};
   }).filter(Boolean);
   return ed.deltaDecorations(prev,ds);
  };
  st.decorIncoming=decorate(st.incomingEd,st.theirsModel,inRanges,st.decorIncoming);
  st.decorCurrent=decorate(st.currentEd,st.oursModel,ourRanges,st.decorCurrent);
 },[mounted,hunks,picks,active,model]);
 useEffect(()=>{
  if(!mounted)return;const st=stateRef.current;if(!st)return;
  if(manual){st.decorResult=st.resultEd.deltaDecorations(st.decorResult,[]);return;}
  const lc=st.resultModel.getLineCount();
  const ds=(ranges||[]).map(r=>{
   const sl=Math.max(1,Math.min(r.start+1,lc)),el=Math.max(sl,Math.min(r.end,lc));
   const cls=picks[r.id]!==undefined?'merge-line-taken':(active===r.id?'merge-line-active':'merge-line-conflict');
   return {range:new monaco.Range(sl,1,el,1),options:{isWholeLine:true,className:cls}};
  });
  st.decorResult=st.resultEd.deltaDecorations(st.decorResult,ds);
 },[mounted,ranges,picks,active,manual]);
 useEffect(()=>{
  if(!mounted)return;const st=stateRef.current;if(!st)return;
  const inRanges=hunkSideRanges(model.base,model.theirs,hunks);
  const ourRanges=hunkSideRanges(model.base,model.ours,hunks);
  const addZones=(ed,zoneIds,ranges,side)=>{
   ed.changeViewZones(acc=>{
    for(const zid of zoneIds)acc.removeZone(zid);zoneIds.length=0;
    ranges.forEach((r,h)=>{
     if(!r)return;const hunk=hunks[h];if(!hunk)return;
     const dom=document.createElement('div');dom.className='merge-zone';
     const opts=side==='incoming'?[['theirs','接受 传入'],['both','接受 组合']]:[['ours','接受 当前'],['both','接受 组合']];
     for(const [val,label] of opts){
      const b=document.createElement('button');b.type='button';b.className='text-button';b.textContent=label;b.disabled=manual;
      if(picks[hunk.id]===val)b.setAttribute('aria-pressed','true');
      b.title=manual?'结果已手动编辑，先重置结果':label;
      b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(manual)return;setPicks(old=>({...old,[hunk.id]:val}));setActive(hunk.id);});
      dom.appendChild(b);
     }
     const zid=acc.addZone({afterLineNumber:Math.max(0,r.startLine-1),heightInPx:30,domNode:dom});
     zoneIds.push(zid);
    });
   });
  };
  addZones(st.incomingEd,st.zonesIncoming,inRanges,'incoming');
  addZones(st.currentEd,st.zonesCurrent,ourRanges,'current');
 },[mounted,hunks,picks,manual,model]);
 useEffect(()=>{
  if(!mounted)return;const st=stateRef.current;if(!st)return;
  if(active===null)return;const r=(ranges||[]).find(x=>x.id===active);
  if(r)st.resultEd.revealLineInCenter(Math.max(1,r.start+1));
 },[active,ranges,mounted]);
 const remaining=hunks.filter(h=>picks[h.id]===undefined).length;
 const finish=()=>{const st=stateRef.current;if(st)actions.resolveConflict(st.resultModel.getValue());};
 const canFinish=!busy&&remaining===0;
 return <>
  <header className="merge-head">
   <Dialog.Title>正在合并：本地与云端</Dialog.Title>
   <span className="merge-progress">{hunks.length?hunks.length+' 处冲突':'无冲突'}</span>
   <span className="merge-spacer"/>
   {manual&&<button type="button" className="text-button" onClick={()=>setManual(false)}>按选择重置结果</button>}
   <Dialog.Close asChild><button className="text-button">取消</button></Dialog.Close>
  </header>
  <Dialog.Description className="merge-desc">{incoming?'本地相对基线没有改动，云端被外部改写。左侧是传入（云端），右侧是当前（本地）。在每个冲突块选择接受传入、当前或组合，结果会自动更新；处理完所有冲突后点「完成合并」。':'左侧是传入（云端），右侧是当前（本地）。在每个冲突块选择接受传入、当前或组合，结果会自动更新；结果也可直接编辑，Ctrl+Z 撤销。处理完所有冲突后点「完成合并」。'}</Dialog.Description>
  <div className="merge-body merge-body-vscode">
   <div className="merge-panes">
    <section className="merge-pane"><header><span>传入 <small>云端</small></span><span className="subtle-count">{model.theirs.split('\n').length} 行</span></header><div ref={incomingHostRef} className="merge-pane-host"/></section>
    <section className="merge-pane"><header><span>当前 <small>本地</small></span><span className="subtle-count">{model.ours.split('\n').length} 行</span></header><div ref={currentHostRef} className="merge-pane-host"/></section>
   </div>
   <section className="merge-result">
    <header><span>结果</span><span className="merge-result-meta"><span className="subtle-count">{manual?'已手动编辑 · ':''}剩余 {remaining} 个冲突</span><button type="button" className="text-button accent" onClick={finish} disabled={!canFinish}>{busy?'正在保存…':'完成合并'}</button></span></header>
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
    {model?<MergeEditor model={model} actions={actions} busy={s.conflictBusy}/>:null}
   </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
function StatusBar({s}){return <footer className="statusbar"><div className="cursor-meta"><span>Ln {s.cursor.line}, Col {s.cursor.column}</span>{s.cursor.selected>0&&<span>选中 {s.cursor.selected}</span>}</div><span className="status-notice" role="status" aria-live="polite" title={s.notice}>{s.demo?'交互预览 · 不连接或写入文件':s.notice}</span><div className="document-meta">{s.duration!==null&&<span className="preview-time" title="最近一次预览渲染耗时">{Math.round(s.duration)} ms</span>}<span>UTF-8</span><span>{s.eol}</span><span>Markdown</span></div></footer>;}
function ReloadDialog({open,onOpenChange,actions,returnFocus}){return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="confirm-dialog" onCloseAutoFocus={e=>{e.preventDefault();returnFocus?.();}}><Dialog.Title>重新加载文稿？</Dialog.Title><Dialog.Description>当前可能有尚未保存的修改或本机草稿。建议先下载副本，重新加载不会保证这些修改已经写入云端。</Dialog.Description><div className="dialog-actions"><button className="text-button" onClick={()=>actions.download()}>下载当前副本</button><Dialog.Close asChild><button className="text-button">取消</button></Dialog.Close><button className="text-button accent" onClick={()=>actions.reload()}>继续重新加载</button></div></Dialog.Content></Dialog.Portal></Dialog.Root>;}
function AboutDialog({open,onOpenChange,returnFocus}){const info=__BUILD_INFO__;return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="confirm-dialog about-dialog" onCloseAutoFocus={e=>{e.preventDefault();returnFocus?.();}}><Dialog.Title>关于</Dialog.Title><Dialog.Description>当前浏览器加载的前端构建版本（不是服务器运行时版本）。</Dialog.Description><dl className="build-info"><dt>Git commit</dt><dd><code>{info.hash}{info.dirty===true?' (Dirty)':info.dirty===null?' (状态未知)':''}</code></dd><dt>构建时间 (UTC)</dt><dd><time dateTime={info.builtAt}>{info.builtAt}</time></dd></dl><div className="dialog-actions"><Dialog.Close asChild><button className="text-button accent">关闭</button></Dialog.Close></div></Dialog.Content></Dialog.Portal></Dialog.Root>;}
export default function App(){
 const store=useMemo(()=>createStore(initialState),[]),s=useSyncExternalStore(store.subscribe,store.getSnapshot),rootRef=useRef(null),editorRef=useRef(null),previewRef=useRef(null),sessionRef=useRef(null),outlineTriggerRef=useRef(null),moreTriggerRef=useRef(null),savedLayout=readViewMode(),layoutChosen=useRef(savedLayout!==null),dragging=useRef(false);
 const [narrow,setNarrow]=useState(window.innerWidth<OUTLINE_DRAWER_AT),[outlineOpen,setOutlineOpen]=useState(outlineOpenForWidth(window.innerWidth)),[layout,setLayoutState]=useState(savedLayout||layoutForWidth(window.innerWidth)),[share,setShare]=useState(50),[reloadOpen,setReloadOpen]=useState(false),[aboutOpen,setAboutOpen]=useState(false);
 const actions=useMemo(()=>new Proxy({}, {get(_target,key){return (...args)=>sessionRef.current?.[key]?.(...args);}}),[]);
 useEffect(()=>{const session=mountSession({editorHost:editorRef.current,previewHost:previewRef.current,store});sessionRef.current=session;return()=>{session.destroy();sessionRef.current=null;};},[store]);
 useEffect(()=>{const node=rootRef.current,observer=new ResizeObserver(entries=>{const width=entries[0].contentRect.width,small=width<OUTLINE_DRAWER_AT;setNarrow(old=>{if(old!==small)setOutlineOpen(!small);return small;});if(!layoutChosen.current)setLayoutState(old=>old===layoutForWidth(width)?old:layoutForWidth(width));});observer.observe(node);return()=>observer.disconnect();},[]);
 useLayoutEffect(()=>{actions.layout();},[layout,narrow,outlineOpen,share,actions]);
 const setLayout=value=>{layoutChosen.current=true;writeViewMode(value);setLayoutState(value);};
 const onReload=()=>{if(actions.hasUnsaved())setReloadOpen(true);else actions.reload();};
 const split=value=>setShare(Math.max(20,Math.min(80,value)));
 const peerStyle=s.peers.map(({id,user})=>Number.isSafeInteger(id)&&/^#[a-f0-9]{6}$/i.test(user.color||'')?'.yRemoteSelection-'+id+'{background:'+user.color+'33}.yRemoteSelectionHead-'+id+'{border-left:2px solid '+user.color+'}':'').join('');
 return <Tooltip.Provider delayDuration={500}><div ref={rootRef} className="workbench" data-shell="react-radix" data-layout={layout} data-narrow={narrow}><style>{peerStyle}</style><Toolbar outlineTriggerRef={outlineTriggerRef} moreTriggerRef={moreTriggerRef} s={s} actions={actions} outlineOpen={outlineOpen} setOutlineOpen={setOutlineOpen} layout={layout} setLayout={setLayout} onReload={onReload} onAbout={()=>setAboutOpen(true)}/>{s.banner&&<div className={'session-banner '+(s.phase==='error'?'is-error':'')} role="alert"><AlertCircle size={15}/><span>{s.banner}</span>{s.bannerKind==='blocked'&&<span className="banner-actions"><button className="text-button" onClick={()=>actions.download()}>下载当前内容</button>{String(s.status?.blocked||'').includes('external-file-changed')&&<button className="text-button accent" onClick={()=>actions.loadConflict()} disabled={s.conflictBusy}>查看冲突并合并</button>}<button className="text-button" onClick={()=>actions.resolveBlocked()}>以云端为准重载</button></span>}{s.bannerKind==='session'&&<span className="banner-actions"><button className="text-button accent" onClick={()=>actions.download()}>下载当前内容</button></span>}</div>}<RecoveryBar s={s} actions={actions}/><div className="workspace">{!narrow&&outlineOpen&&<aside className="outline-panel"><Outline s={s} onPick={actions.goToHeading}/></aside>}<main className="editor-workspace" style={layout==='split'?{gridTemplateColumns:'minmax(0,'+share+'fr) 7px minmax(0,'+(100-share)+'fr)'}:undefined}><section className="source-panel" hidden={layout==='preview'} aria-label="Markdown 源码"><div ref={editorRef} className="editor-host"/><div className="loading-mask" hidden={s.phase==='ready'&&s.initialSynced}>{s.phase==='error'?<><FileText size={25}/><strong>尚未打开文稿</strong><span>{s.banner}</span></>:<><LoaderCircle size={18} className="spin"/><span>正在载入文稿…</span></>}</div></section><div role="separator" className="splitter" hidden={layout!=='split'} tabIndex={0} aria-label="调整编辑与预览宽度" aria-orientation="vertical" aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round(share)} onDoubleClick={()=>split(50)} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){split(share+(e.key==='ArrowLeft'?-5:5));e.preventDefault();}}} onPointerDown={e=>{if(e.button===0){dragging.current=true;e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault();}}} onPointerMove={e=>{if(dragging.current){const r=e.currentTarget.parentElement.getBoundingClientRect();split((e.clientX-r.left)/r.width*100);}}} onPointerUp={()=>dragging.current=false} onPointerCancel={()=>dragging.current=false} onLostPointerCapture={()=>dragging.current=false}/><section className="preview-panel" hidden={layout==='editor'} aria-label="Markdown 预览"><div ref={previewRef} className="preview-content"/></section></main></div><StatusBar s={s}/>{narrow&&<MobileOutline returnFocus={()=>outlineTriggerRef.current?.focus()} open={outlineOpen} onOpenChange={setOutlineOpen} s={s} onPick={actions.goToHeading}/>}<AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} returnFocus={()=>moreTriggerRef.current?.focus()}/><ReloadDialog returnFocus={()=>moreTriggerRef.current?.focus()} open={reloadOpen} onOpenChange={setReloadOpen} actions={actions}/><ConflictDialog s={s} actions={actions} returnFocus={()=>moreTriggerRef.current?.focus()}/></div></Tooltip.Provider>;
}
