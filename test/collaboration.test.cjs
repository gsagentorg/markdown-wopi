'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process'),{once,EventEmitter}=require('node:events');
const Y=require('yjs'),{WebsocketProvider}=require('y-websocket'),WebSocket=require('ws'),dec=require('lib0/decoding');
const root=path.resolve(__dirname,'..'),sha=text=>crypto.createHash('sha256').update(text).digest('hex');
const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',()=>resolve(s.address().port)));
const request=(url,opt={})=>new Promise((resolve,reject)=>{const body=opt.body==null?null:Buffer.from(String(opt.body));const headers={...opt.headers};if(body)headers['Content-Length']=body.length;const req=http.request(url,{method:opt.method||'GET',headers},res=>{const chunks=[];res.on('data',b=>chunks.push(b));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString(),json(){return JSON.parse(this.body);}}));});req.setTimeout(8000,()=>req.destroy(Error('test request timeout')));req.on('error',reject);if(body)req.write(body);req.end();});
async function until(check,emitter,event,timeout=8000){if(check())return;await new Promise((resolve,reject)=>{const stop=()=>{clearTimeout(timer);clearInterval(poll);emitter.off(event,done);};const done=()=>{if(check()){stop();resolve();}};const timer=setTimeout(()=>{stop();reject(Error('condition timed out: '+event));},timeout),poll=setInterval(done,100);emitter.on(event,done);});}
async function harness(t,options={}){
 const events=new EventEmitter(),files=new Map([['1','# Shared\r\n原文'],['2','# Other\n']]),records={locks:0,refresh:0,puts:[],pending:[],hold:false,failRefresh:false,failPut:false};let locked='';Object.defineProperty(records,'locked',{get:()=>locked,set:value=>{locked=value;}});
 const host=http.createServer((req,res)=>{const u=new URL(req.url,'http://test'),grant=u.searchParams.get('access_token'),id=u.pathname.split('/')[2];if(!['writer-a','writer-b','reader','reader-old'].includes(grant)){res.writeHead(401).end();return;}
  if(records.deny)return res.writeHead(403).end();if(records.transient)return res.writeHead(503).end();
  if(req.method==='GET'&&u.pathname.endsWith('/contents'))return res.end(files.get(id)||'');
  if(req.method==='GET'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({BaseFileName:id+'.md',UserId:grant,UserFriendlyName:grant,UserCanWrite:!grant.startsWith('reader'),ReadOnly:grant.startsWith('reader'),Version:grant==='reader-old'?'v0':'v1'}));}
  const op=req.headers['x-wopi-override'];if(op==='LOCK'){records.locks++;if(locked&&locked!==req.headers['x-wopi-lock'])return res.writeHead(409).end();locked=req.headers['x-wopi-lock'];return res.end();}
  if(op==='REFRESH_LOCK'){records.refresh++;return res.writeHead(records.failRefresh||!locked||locked!==req.headers['x-wopi-lock']?409:200).end();}
  if(op==='UNLOCK'){locked='';return res.end();}
  if(op==='PUT'){const chunks=[];req.on('data',b=>chunks.push(b));req.on('end',()=>{const b=Buffer.concat(chunks);assert.equal(Number(req.headers['content-length']),b.length);const item={id,text:b.toString(),grant,lock:req.headers['x-wopi-lock']};records.puts.push(item);const finish=()=>{files.set(id,item.text);res.end();events.emit('saved');};if(records.failPut)return res.writeHead(500).end();if(records.hold)records.pending.push(finish);else finish();events.emit('put');});return;}
  res.writeHead(501).end();
 });
 const hostPort=await listen(host),reserve=http.createServer(),port=await listen(reserve);await new Promise(r=>reserve.close(r));
 const dir=options.dir||fs.mkdtempSync(path.join(os.tmpdir(),'wopi-monaco-test-'));const clients=[];let child,output='';
 async function start(){child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,PORT:String(port),BASE_URL:'http://127.0.0.1:'+port,COLLAB_DATA_DIR:dir,COLLAB_SAVE_MS:'500',COLLAB_GRACE_MS:'60000',LOCK_REFRESH_MS:'1000'},stdio:['ignore','pipe','pipe']});await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('start timeout '+output)),5000);child.stdout.on('data',x=>{output+=x;if(output.includes('listening')){clearTimeout(timer);resolve();}});child.stderr.on('data',x=>output+=x);child.once('exit',code=>reject(Error('server exit '+code+' '+output)));});}
 async function stop(signal='SIGTERM'){if(!child)return;const c=child;child=null;c.kill(signal);await once(c,'exit');output='';}
 await start();
 const base='http://127.0.0.1:'+port;
 async function session(grant='writer-a',id='1',expectedStatus=200){const form=new URLSearchParams({access_token:grant});const r=await request(base+'/wopi/edit?WOPISrc='+encodeURIComponent('http://127.0.0.1:'+hostPort+'/files/'+id),{method:'POST',body:form.toString(),headers:{'Content-Type':'application/x-www-form-urlencoded'}});assert.equal(r.status,303);assert.match(r.headers.location,/monaco-editor/);const sid=new URLSearchParams(r.headers.location.split('#')[1]).get('s');const loaded=await request(base+'/api/doc/'+sid);assert.equal(loaded.status,expectedStatus,loaded.body);return {sid,data:loaded.json(),status:loaded.status};}
 async function connect(session){const doc=new Y.Doc(),provider=new WebsocketProvider(base.replace('http','ws')+'/collab',session.data.collab.roomId,doc,{params:{sid:session.sid},WebSocketPolyfill:WebSocket,disableBc:true,connect:false});const c={doc,provider,status:{},events:new EventEmitter()};provider.messageHandlers[4]=(_e,d)=>{c.status=JSON.parse(dec.readVarString(d));c.events.emit('status');};clients.push(c);provider.awareness.setLocalStateField('user',{name:'spoof',color:'red'});provider.connect();await until(()=>provider.synced,provider,'sync');return c;}
 t.after(async()=>{for(const c of clients){c.provider.destroy();c.doc.destroy();}await stop();await new Promise(r=>host.close(r));});
 return {base,host,hostPort,dir,files,records,events,session,connect,stop,start,clients,request,until};
}
test('two writers share one Y.Doc and one WOPI lock, merged CRLF is centrally saved',{timeout:15000},async t=>{const h=await harness(t),a=await h.session(),b=await h.session('writer-b');assert.equal(a.data.collab.roomId,b.data.collab.roomId);assert.equal(a.data.canWrite,true);assert.equal(b.data.canWrite,true);const x=await h.connect(a),y=await h.connect(b);assert.equal(x.doc.getText('markdown').toString(),'# Shared\n原文');assert.equal(h.records.locks,1);x.doc.getText('markdown').insert(x.doc.getText('markdown').length,'A');y.doc.getText('markdown').insert(y.doc.getText('markdown').length,'B');const conv=new EventEmitter(),note=()=>conv.emit('update');x.doc.on('update',note);y.doc.on('update',note);try{await until(()=>x.doc.getText('markdown').toString()===y.doc.getText('markdown').toString()&&x.doc.getText('markdown').toString().includes('A')&&x.doc.getText('markdown').toString().includes('B'),conv,'update');}finally{x.doc.off('update',note);y.doc.off('update',note);}const expected=x.doc.getText('markdown').toString().replace(/\n/g,'\r\n');x.provider.ws.send(new Uint8Array([5]));await until(()=>!x.status.dirty&&x.status.persistedHash===sha(expected),x.events,'status');assert.equal(h.files.get('1'),expected);assert.equal(h.records.locks,1);assert.ok(h.records.puts.every(p=>p.lock===h.records.puts[0].lock));await until(()=>[...y.provider.awareness.getStates().values()].some(s=>s.user?.name==='writer-a'),y.provider.awareness,'change');assert.ok(![...y.provider.awareness.getStates()].some(([id,s])=>id!==y.doc.clientID&&s.user?.name==='spoof'));});
test('read-only peers receive updates but hostile Yjs changes cannot alter room or file',{timeout:15000},async t=>{const h=await harness(t),a=await h.session(),r=await h.session('reader'),x=await h.connect(a),ro=await h.connect(r);assert.equal(r.data.canWrite,false);x.doc.getText('markdown').insert(0,'OK');await until(()=>ro.doc.getText('markdown').toString().startsWith('OK'),ro.doc,'update');const expected=x.doc.getText('markdown').toString();const closed=once(ro.provider,'connection-close');ro.doc.getText('markdown').insert(0,'EVIL');await closed;assert.equal(ro.provider.shouldConnect,false);assert.equal(x.doc.getText('markdown').toString(),expected);assert.equal((await request(h.base+'/api/doc/'+r.sid,{method:'PUT',body:'EVIL'})).status,403);assert.equal((await request(h.base+'/api/save/'+r.sid,{method:'POST',body:''})).status,403);});
test('unknown sid, foreign Origin and cross-file room access are rejected',{timeout:15000},async t=>{const h=await harness(t),a=await h.session(),other=await h.session('reader','2');for(const [room,sid,origin] of [[a.data.collab.roomId,'unknown',null],[a.data.collab.roomId,other.sid,null],[a.data.collab.roomId,a.sid,'http://evil.example']]){await new Promise((resolve,reject)=>{const ws=new WebSocket(h.base.replace('http','ws')+'/collab/'+room+'?sid='+sid,origin?{origin}:{});ws.on('unexpected-response',(_req,res)=>{assert.equal(res.statusCode,403);res.resume();resolve();});ws.on('open',()=>{ws.terminate();reject(Error('unauthorized connection opened'));});ws.on('error',()=>resolve());});}});
test('slow save snapshots cannot mark a newer shared revision persisted',{timeout:15000},async t=>{const h=await harness(t),a=await h.session(),x=await h.connect(a);h.records.hold=true;x.doc.getText('markdown').insert(0,'A');await until(()=>h.records.pending.length===1,h.events,'put');const firstRevision=x.status.revision;x.doc.getText('markdown').insert(0,'B');await until(()=>x.status.revision>firstRevision,x.events,'status');h.records.pending.shift()();await until(()=>!x.status.saving&&x.status.dirty,x.events,'status');assert.ok(x.status.persistedRevision<x.status.revision);h.records.hold=false;x.provider.ws.send(new Uint8Array([5]));await until(()=>!x.status.dirty&&!x.status.saving,x.events,'status');assert.ok(h.files.get('1').startsWith('BA'));});
test('disconnect/reconnect merges offline changes and does not duplicate seed text',{timeout:15000},async t=>{const h=await harness(t),a=await h.session(),b=await h.session('writer-b'),x=await h.connect(a),y=await h.connect(b);x.provider.disconnect();x.doc.getText('markdown').insert(0,'OFFLINE');y.doc.getText('markdown').insert(y.doc.getText('markdown').length,'ONLINE');x.provider.connect();await until(()=>x.provider.synced,x.provider,'sync');const changes=new EventEmitter(),changed=()=>changes.emit('update');x.doc.on('update',changed);y.doc.on('update',changed);try{await until(()=>x.doc.getText('markdown').toString()===y.doc.getText('markdown').toString()&&x.doc.getText('markdown').toString().includes('OFFLINE')&&x.doc.getText('markdown').toString().includes('ONLINE'),changes,'update');}finally{x.doc.off('update',changed);y.doc.off('update',changed);}assert.equal(x.doc.getText('markdown').toString().split('# Shared').length-1,1);});
test('server restart restores CRDT journal while external file divergence blocks overwrite',{timeout:20000},async t=>{const h=await harness(t),a=await h.session(),x=await h.connect(a);x.doc.getText('markdown').insert(0,'persist');x.provider.ws.send(new Uint8Array([5]));await until(()=>!x.status.dirty&&h.files.get('1').startsWith('persist'),x.events,'status');x.provider.disconnect();await h.stop();h.files.set('1','EXTERNAL CHANGE');await h.start();const next=await h.session();assert.equal(next.data.canWrite,false);assert.match(next.data.collab.status.blocked,/external-file-changed/);assert.equal(h.files.get('1'),'EXTERNAL CHANGE');assert.ok(next.data.content.startsWith('persist'));});

test('historical WOPI version cannot join or overwrite the active live room',{timeout:15000},async t=>{const h=await harness(t);await h.session();const old=await h.session('reader-old','1',409);assert.match(old.data.error,/version differs/);assert.equal(h.records.puts.length,0);assert.equal(h.files.get('1'),'# Shared\r\n原文');});

test('conflict endpoints expose base/ours/theirs and write the merge back through the host lock',{timeout:25000},async t=>{
 const h=await harness(t),a=await h.session(),x=await h.connect(a);
 x.doc.getText('markdown').insert(0,'LOCAL');x.provider.ws.send(new Uint8Array([5]));
 await until(()=>!x.status.dirty&&h.files.get('1').startsWith('LOCAL'),x.events,'status');
 h.files.set('1','EXTERNAL CHANGE');
 await h.stop();await h.start();
 const next=await h.session();
 const peer=await h.session('writer-b');const y=await h.connect(peer);
 assert.equal(next.data.canWrite,false);
 assert.match(next.data.collab.status.blocked,/external-file-changed/);
 const got=await h.request(h.base+'/api/conflict/'+next.sid);assert.equal(got.status,200);const k=JSON.parse(got.body);
 assert.equal(k.theirs,'EXTERNAL CHANGE');assert.ok(k.base.includes('\u539f\u6587')&&!k.base.includes('LOCAL'),'base is the pre-edit ancestor, not our own save');assert.ok(k.ours.includes('LOCAL'));assert.notEqual(k.ours,k.base);assert.equal(k.eol,'\r\n');
 const bad=await h.request(h.base+'/api/conflict/'+next.sid,{method:'POST',body:JSON.stringify({text:null}),headers:{'Content-Type':'application/json'}});
 assert.equal(bad.status,400);assert.equal(h.files.get('1'),'EXTERNAL CHANGE','a rejected merge must not touch the host file');
 const before=h.records.puts.length;
 const put=await h.request(h.base+'/api/conflict/'+next.sid,{method:'POST',body:JSON.stringify({text:'merged a\nmerged b'}),headers:{'Content-Type':'application/json'}});
 assert.equal(put.status,200);const st=JSON.parse(put.body);assert.equal(st.blocked,null);assert.equal(st.dirty,false);
 assert.equal(h.files.get('1'),'merged a\r\nmerged b','merge must keep the document line ending');
 assert.equal(h.records.puts.length,before+1,'exactly one host write per merge');
 const locks=h.records.locks;assert.ok(locks>=2,'the merge has to re-acquire a host lock');
 const after=await h.request(h.base+'/api/status/'+next.sid);assert.equal(JSON.parse(after.body).blocked,null);
 // The merge transaction is broadcast: every other collaborator's Y.Doc converges on it.
 await until(()=>y.doc.getText('markdown').toString()==='merged a\nmerged b',y.doc,'update');
 // Independent host GetFile + our Size field must agree byte for byte with the merge result.
 const hostGet=await h.request('http://127.0.0.1:'+h.hostPort+'/files/1/contents?access_token=writer-a');
 assert.equal(hostGet.body,'merged a\r\nmerged b');
 const reread=JSON.parse((await h.request(h.base+'/api/doc/'+next.sid)).body);
 assert.equal(reread.content,'merged a\r\nmerged b');
 assert.equal(reread.size,Buffer.byteLength(hostGet.body),'Size must match the independent GetFile bytes');
});

test('conflict endpoints refuse while the room has no conflict',{timeout:15000},async t=>{
 const h=await harness(t),a=await h.session(),x=await h.connect(a);
 const got=await h.request(h.base+'/api/conflict/'+a.sid);assert.equal(got.status,409);assert.match(JSON.parse(got.body).error,/not in conflict/);
 const put=await h.request(h.base+'/api/conflict/'+a.sid,{method:'POST',body:JSON.stringify({text:'whatever'}),headers:{'Content-Type':'application/json'}});
 assert.equal(put.status,409);assert.equal(h.files.get('1'),'# Shared\r\n原文','an ordinary room must not be rewritten by the conflict route');
 });

test('same sid and existing Y.Doc recover after actual crash with journal, offline edits and owned lock intact',{timeout:20000},async t=>{
 const h=await harness(t),a=await h.session(),x=await h.connect(a);
 x.doc.getText('markdown').insert(0,'JOURNAL-');
 await until(()=>x.status.dirty,x.events,'status');
 await h.stop('SIGKILL');x.provider.disconnect();
 x.doc.getText('markdown').insert(0,'OFFLINE-');
 const before=x.doc;
 await h.start();
 const [r1,r2]=await Promise.all([request(h.base+'/api/doc/'+a.sid),request(h.base+'/api/doc/'+a.sid)]);
 assert.equal(r1.status,200,r1.body);assert.equal(r2.status,200,r2.body);
 assert.equal(r1.json().canWrite,true);assert.equal(r1.json().collab.roomId,a.data.collab.roomId);
 assert.equal(h.records.locks,1,'owned lock is refreshed, not replaced or stolen');
 assert.ok(!r1.body.includes('access_token'),'credential fields must remain server-only');assert.equal(r1.json().token,undefined);
 x.provider.connect();await until(()=>x.provider.synced,x.provider,'sync');
 assert.equal(x.doc,before,'existing document identity is preserved');
 x.provider.ws.send(new Uint8Array([5]));
 const expected='OFFLINE-JOURNAL-# Shared\r\n原文';
 await until(()=>h.files.get('1')===expected,h.events,'saved');
 assert.equal(x.doc.getText('markdown').toString(),'OFFLINE-JOURNAL-# Shared\n原文');
});
test('reopened persisted sessions revalidate auth, distinguish outages and fail closed on missing or corrupt records',{timeout:20000},async t=>{
 const h=await harness(t),a=await h.session();await h.stop();await h.start();
 h.records.transient=true;assert.equal((await request(h.base+'/api/doc/'+a.sid)).status,502);
 h.records.transient=false;h.records.deny=true;assert.equal((await request(h.base+'/api/doc/'+a.sid)).status,403);
 h.records.deny=false;const r=await request(h.base+'/api/doc/'+a.sid);assert.equal(r.status,200,r.body);
 await h.stop();const file=path.join(h.dir,'sessions',a.sid+'.json');fs.writeFileSync(file,'{bad');await h.start();assert.equal((await request(h.base+'/api/doc/'+a.sid)).status,404);
 await h.stop();fs.rmSync(file,{force:true});await h.start();assert.equal((await request(h.base+'/api/doc/'+a.sid)).status,404);
 const launch=await request(h.base+'/wopi/edit?WOPISrc='+encodeURIComponent('http://127.0.0.1:'+h.hostPort+'/files/1'),{method:'POST',body:new URLSearchParams({access_token:'writer-a',access_token_ttl:String(Date.now()-1)}).toString()});assert.equal(launch.status,401,'expired launch must never receive a fresh hour');
});

test('restart reacquires only a lost owned lock and never adopts a foreign holder',{timeout:20000},async t=>{
 const h=await harness(t),a=await h.session();const owned=h.records.locked;
 await h.stop('SIGKILL');h.records.locked='';await h.start();
 let r=await request(h.base+'/api/doc/'+a.sid);assert.equal(r.status,200,r.body);assert.equal(r.json().canWrite,true);assert.equal(h.records.locked,owned);assert.equal(h.records.locks,2);
 await h.stop('SIGKILL');h.records.locked='foreign-holder';await h.start();
 r=await request(h.base+'/api/doc/'+a.sid);assert.equal(r.status,200,r.body);assert.equal(r.json().canWrite,false);assert.equal(r.json().collab.status.blocked,'external-lock');assert.equal(h.records.locked,'foreign-holder');assert.equal(h.records.puts.length,0);
});
test('duplicate sid sockets keep membership and lock until the last attachment leaves',{timeout:15000},async t=>{
 const h=await harness(t),a=await h.session(),x=await h.connect(a),y=await h.connect(a);x.provider.disconnect();
 y.doc.getText('markdown').insert(0,'SURVIVES-');y.provider.ws.send(new Uint8Array([5]));
 await until(()=>h.files.get('1').startsWith('SURVIVES-'),h.events,'saved');assert.equal(h.records.locks,1);assert.ok(h.records.locked);
});
test('persisted absolute expiry is honored after actual server restart',{timeout:15000},async t=>{
 const h=await harness(t),a=await h.session();await h.stop();const file=path.join(h.dir,'sessions',a.sid+'.json'),record=JSON.parse(fs.readFileSync(file));record.ttl=Date.now()-1;fs.writeFileSync(file,JSON.stringify(record));await h.start();assert.equal((await request(h.base+'/api/doc/'+a.sid)).status,404);assert.equal(fs.existsSync(file),false,'expired credentials are removed');
});

test('lost or incomplete CRDT journal refuses old sid instead of reseeding and duplicating content',{timeout:20000},async t=>{
 const h=await harness(t),a=await h.session();await h.stop();
 const room=path.join(h.dir,a.data.collab.roomId);fs.unlinkSync(path.join(room,'state.bin'));await h.start();
 let r=await request(h.base+'/api/doc/'+a.sid);assert.equal(r.status,503,r.body);assert.match(r.json().error,/missing snapshot/);
 await h.stop();fs.rmSync(room,{recursive:true});await h.start();r=await request(h.base+'/api/doc/'+a.sid);assert.equal(r.status,409,r.body);assert.match(r.json().error,/identity lost/);assert.equal(h.files.get('1'),'# Shared\r\n原文');
});

test('frontend recovery controller automatically reattaches existing provider after backend restart, draft first',{timeout:20000},async t=>{
 const {recoverSession,watchSessionRecovery}=await import('../client/src/presence.js');
 const h=await harness(t),a=await h.session(),x=await h.connect(a),original=x.doc,order=[];
 let protectedText='',reconnected=0;
 const recovery=recoverSession({flush(){protectedText=x.doc.getText('markdown').toString();order.push('draft');},async reopen(){order.push('request');const r=await request(h.base+'/api/doc/'+a.sid);return {ok:r.status===200,status:r.status,json:async()=>r.json()};},reconnect(data){assert.equal(data.collab.epoch,a.data.collab.epoch);reconnected++;x.provider.connect();},onTerminal:()=>assert.fail('live session must recover'),onTransient(){}});
 const unwatch=watchSessionRecovery({provider:x.provider,recover(){x.provider.disconnect();void recovery.recover();},terminal:()=>assert.fail('not expired')});t.after(()=>{unwatch();recovery.stop();});
 await h.stop('SIGKILL');x.doc.getText('markdown').insert(0,'AUTO-OFFLINE-');await h.start();
 await until(()=>reconnected>0&&x.provider.synced,x.provider,'sync');
 assert.equal(x.doc,original);assert.ok(protectedText.startsWith('AUTO-OFFLINE-'));assert.deepEqual(order.slice(0,2),['draft','request']);
 x.provider.ws.send(new Uint8Array([5]));await until(()=>h.files.get('1')==='AUTO-OFFLINE-# Shared\r\n原文',h.events,'saved');
});

test('a rejected host PutFile keeps the room blocked and the pre-merge content intact',{timeout:25000},async t=>{
 const h=await harness(t),a=await h.session(),x=await h.connect(a);
 x.doc.getText('markdown').insert(0,'LOCAL');x.provider.ws.send(new Uint8Array([5]));
 await until(()=>!x.status.dirty&&h.files.get('1').startsWith('LOCAL'),x.events,'status');
 h.files.set('1','EXTERNAL CHANGE');await h.stop();await h.start();
 const next=await h.session();assert.match(next.data.collab.status.blocked,/external-file-changed/);
 h.records.failPut=true;
 const failed=await h.request(h.base+'/api/conflict/'+next.sid,{method:'POST',body:JSON.stringify({text:'merged a\nmerged b'}),headers:{'Content-Type':'application/json'}});
 assert.equal(failed.status,502,'a refused host write must surface as a failure');
 assert.equal(h.files.get('1'),'EXTERNAL CHANGE','the host file must be untouched by the failed merge');
 const blocked=JSON.parse((await h.request(h.base+'/api/status/'+next.sid)).body);
 assert.ok(blocked.blocked,'the room must stay blocked after a failed save');assert.match(blocked.blocked,/permission-or-session|lock-conflict/);
 assert.match(blocked.error,/PutFile HTTP 500/);
 h.records.failPut=false;
 const retry=await h.request(h.base+'/api/conflict/'+next.sid,{method:'POST',body:JSON.stringify({text:'merged a\nmerged b'}),headers:{'Content-Type':'application/json'}});
 assert.equal(retry.status,200);assert.equal(JSON.parse(retry.body).blocked,null);
 assert.equal(h.files.get('1'),'merged a\r\nmerged b','a retry after the host recovers must save the same merge result');
});
