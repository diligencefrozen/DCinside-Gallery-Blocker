import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
const source=fs.readFileSync('src/background/background.js','utf8');
const schema=fs.readFileSync('src/shared/settings-schema.js','utf8');
const bridge=source.slice(source.indexOf('const DCB_FETCH_ALLOWED_HOSTS'),source.indexOf('/* ───── 실베 원출처 확인'));
function fixture(fetch,session,sync){
  const listeners=[],removed=[],updated=[];
  const context=vm.createContext({URL,URLSearchParams,Headers,TextDecoder,AbortController,setTimeout,clearTimeout,DCB_FETCH_TIMEOUT_MS:500,
    accountSignalSenderAllowed:sender=>new URL(sender.url).origin==='https://gall.dcinside.com',fetch,
    chrome:{storage:{session,sync},runtime:{id:'extension',onMessage:{addListener:fn=>listeners.push(fn)}},tabs:{onRemoved:{addListener:fn=>removed.push(fn)},onUpdated:{addListener:fn=>updated.push(fn)}}}});
  vm.runInContext(schema,context);
  vm.runInContext(bridge+';globalThis.read={dcbReadAllowed,dcbReadBoundedText,dcbReadRequests};',context);
  const sender={id:'extension',tab:{id:7},frameId:0,documentId:'document',url:'https://gall.dcinside.com/board/lists/?id=test'};
  return {read:context.read,sender,removed,updated,request:(message,from=sender)=>new Promise(resolve=>listeners[0](message,from,resolve))};
}
const url='https://gall.dcinside.com/board/view/?id=test&no=123';
const instantRead=no=>({type:'dcb.fetchText',url:url.replace('123',String(no)),requestId:randomUUID(),previewLite:true,previewLiteInstant:true});
test('0 through 5 seconds omit the cross-tab gap, including defaults and worker restart',async()=>{
  const store={},calls=[];
  let delay=0;
  const session={get:async()=>store,set:async patch=>Object.assign(store,patch)};
  const sync={get:async key=>({[key]:delay})};
  const launch=()=>fixture(async url=>{calls.push(url);return new Response('ok');},session,sync);
  const app=launch();
  assert.equal((await app.request(instantRead(1))).ok,true);
  assert.equal((await app.request(instantRead(2),{...app.sender,tab:{id:8}})).ok,true);
  const restarted=launch();
  assert.equal((await restarted.request(instantRead(3))).ok,true);
  assert.ok((await restarted.request({...instantRead(4),previewLiteInstant:false})).liteGateWaitMs>0);
  const shortDelays=[0.1,0.6,4.9,5,undefined];
  for(delay of shortDelays){
    assert.equal((await restarted.request(instantRead(4))).ok,true,String(delay));
  }
  for(delay of [5.1,500,'0',false,null,-1,0.01,NaN]){
    assert.ok((await restarted.request(instantRead(4))).liteGateWaitMs>0);
  }
  sync.get=async()=>{throw Error('storage unavailable');};
  assert.ok((await restarted.request(instantRead(4))).liteGateWaitMs>0);
  assert.equal(calls.length,3+shortDelays.length);
});

test('instant reads wait only for actual work, respect cancellation and recheck server cooldown',async()=>{
  for(const status of [200,403,429,503]){
    let calls=0,finish;
    const app=fixture(async()=>{
      if(++calls===1)return new Promise(resolve=>{finish=()=>resolve(new Response('first',{status}));});
      return new Response('next');
    },undefined,{get:async()=>({previewLiteDelay:status===200?0:5})});
    const first=app.request(instantRead(1));
    await new Promise(resolve=>setImmediate(resolve));
    const cancelled=instantRead(2);
    const pending=app.request(cancelled);
    const next=app.request(instantRead(3),{...app.sender,tab:{id:8}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(calls,1);
    await app.request({type:'dcb.cancelFetch',requestId:cancelled.requestId});
    assert.equal((await pending).ok,false);
    finish();
    assert.equal((await first).status,status);
    const result=await next;
    assert.equal(result.liteGateWaitMs,undefined);
    assert.equal(result.ok,status===200);
    if(status!==200)assert.ok(result.liteCooldownMs>0 && result.liteCooldownMs<=120000);
    assert.equal(calls,status===200?2:1);
    assert.equal(app.read.dcbReadRequests.size,0);
  }
});

test('read bridge allows only article GET and bounded comment reads',async()=>{
  let calls=0;const app=fixture(async()=>{calls++;return new Response('ok');});
  for(const prefix of ['','mgallery/','mini/','person/'])assert.equal(app.read.dcbReadAllowed(new URL(`https://gall.dcinside.com/${prefix}board/view/?id=test&no=1`),'GET'),true);
  for(const prefix of ['board','mini','person'])assert.equal(app.read.dcbReadAllowed(new URL(`https://m.dcinside.com/${prefix}/test/1`),'GET'),true);
  for(const path of ['/board/forms/comment_submit','/board/comment/comment_delete_submit','/board/recommend/vote','/api/anything']){
    const result=await app.request({type:'dcb.fetchText',requestId:randomUUID(),url:'https://gall.dcinside.com'+path,method:'POST',body:'id=test&no=1'});assert.equal(result.ok,false);
  }
  for(const body of ['id=test&no=1&mode=delete','id=test&id=other&no=1','x'.repeat(17000)])assert.equal((await app.request({type:'dcb.fetchText',requestId:randomUUID(),url:'https://gall.dcinside.com/board/comment/',method:'POST',body})).ok,false);
  assert.equal(calls,0);
  assert.equal((await app.request({type:'dcb.fetchText',requestId:randomUUID(),url})).ok,true);assert.equal(calls,1);
});
test('20 close/switch cycles abort the actual fetch and clean the registry; other frames cannot cancel',async()=>{
  let aborted=0;const app=fixture((_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{aborted++;reject(new DOMException('aborted','AbortError'));},{once:true})));
  for(let i=0;i<20;i++){
    const requestId=randomUUID(),pending=app.request({type:'dcb.fetchText',requestId,url});
    await app.request({type:'dcb.cancelFetch',requestId},{...app.sender,frameId:1});assert.equal(aborted,i);
    await app.request({type:'dcb.cancelFetch',requestId});assert.equal((await pending).ok,false);
    await new Promise(resolve=>setImmediate(resolve));assert.equal(app.read.dcbReadRequests.size,0);
  }
  assert.equal(aborted,20);
});
test('tab close and navigation cancel outstanding reads',async()=>{
  const app=fixture((_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')))));
  for(const cancel of [()=>app.removed[0](7),()=>app.updated[0](7,{status:'loading'})]){
    const pending=app.request({type:'dcb.fetchText',requestId:randomUUID(),url});cancel();await pending;assert.equal(app.read.dcbReadRequests.size,0);
  }
});
test('bounded response reader rejects oversized streaming data and malformed senders never fetch',async()=>{
  let calls=0;const app=fixture(async()=>{calls++;return new Response('ok');});
  await assert.rejects(()=>app.read.dcbReadBoundedText(new Response('x',{headers:{'content-length':9*1024*1024}})),/크기/);
  await assert.rejects(()=>app.read.dcbReadBoundedText(new Response(new Uint8Array(8*1024*1024+1))),/크기/);
  for(const sender of [{...app.sender,id:'other'},{...app.sender,tab:null},{...app.sender,url:'https://example.com/'}])assert.equal((await app.request({type:'dcb.fetchText',requestId:randomUUID(),url},sender)).ok,false);
  assert.equal(calls,0);
});

test('lite preview uses one globally paced read and backs off after a server restriction',async()=>{
  let calls=0;const app=fixture(async()=>{calls++;return new Response('limited',{status:429});});
  const lite={type:'dcb.fetchText',url,previewLite:true};
  assert.equal((await app.request({...lite,requestId:randomUUID()})).status,429);
  assert.equal((await app.request({...lite,requestId:randomUUID()},{...app.sender,tab:{id:8}})).ok,false);
  assert.equal((await app.request({...lite,requestId:randomUUID(),method:'POST'})).ok,false);
  assert.equal(calls,1);
});

test('lite preview is refused while another tab is reading and manual reads remain available',async()=>{
  let calls=0,finish;const app=fixture(()=>{calls++;return new Promise(resolve=>{finish=()=>resolve(new Response('ok'));});});
  const pending=app.request({type:'dcb.fetchText',url,requestId:randomUUID()});
  const other={...app.sender,tab:{id:8}};
  const gate=await app.request({type:'dcb.fetchText',url,requestId:randomUUID(),previewLite:true},other);
  assert.equal(gate.ok,false);assert.ok(gate.liteGateWaitMs>0);
  assert.equal(calls,1);finish();await pending;
  const manual=app.request({type:'dcb.fetchText',url,requestId:randomUUID()},other);finish();assert.equal((await manual).ok,true);
  assert.equal(calls,2);
});

 test('lite cooldown is restored after a background worker restart',async()=>{
  let calls=0;const store={dcbPreviewLiteGuardV1:{lastReadAt:Date.now()-30000,cooldownUntil:Date.now()+90000}};
  const app=fixture(async()=>{calls++;return new Response('ok');},{get:async()=>store,set:async patch=>Object.assign(store,patch)});
  const result=await app.request({type:'dcb.fetchText',url,previewLite:true,requestId:randomUUID()});
  assert.equal(result.ok,false);assert.equal(result.liteGateWaitMs,undefined);assert.equal(calls,0);
});

test('lite comment pages are read-only, article-bound and bypass article pacing',async()=>{
  let calls=0;const app=fixture(async()=>{calls++;return new Response('{"total_cnt":0}');});
  const comment={type:'dcb.fetchText',url:'https://gall.dcinside.com/board/comment/',previewLite:true,method:'POST',referrer:url,body:'id=test&no=123&comment_page=1'};
  for(const invalid of [{...comment,body:'id=test&no=999&comment_page=1'}, {...comment,body:'id=test&no=123&comment_page=0'}, {...comment,referrer:'https://example.com/'}, {...comment,url:'https://gall.dcinside.com/board/forms/comment_submit'}, {...comment,body:'id=test&no=123&comment_page=1&mode=delete'}]){
    assert.equal((await app.request({...invalid,requestId:randomUUID()})).ok,false);
  }
  assert.equal(calls,0);
  assert.equal((await app.request({type:'dcb.fetchText',url,previewLite:true,requestId:randomUUID()})).ok,true);
  assert.equal((await app.request({...comment,requestId:randomUUID()})).ok,true);
  assert.equal((await app.request({...comment,body:'id=test&no=123&comment_page=2',requestId:randomUUID()})).ok,true);
  assert.equal((await app.request({type:'dcb.fetchText',url,previewLite:true,requestId:randomUUID()},{...app.sender,tab:{id:8}})).ok,false);
  assert.equal(calls,3);
});
test('actual server restriction blocks both lite article and comment requests after restart',async()=>{
  let calls=0;const store={};const session={get:async()=>store,set:async patch=>Object.assign(store,patch)};
  const app=fixture(async()=>{calls++;return new Response('limited',{status:503});},session);
  const comment={type:'dcb.fetchText',url:'https://gall.dcinside.com/board/comment/',previewLite:true,method:'POST',referrer:url,body:'id=test&no=123&comment_page=2'};
  assert.equal((await app.request({...comment,requestId:randomUUID()})).status,503);
  const restarted=fixture(async()=>{calls++;return new Response('ok');},session);
  assert.equal((await restarted.request({type:'dcb.fetchText',url,previewLite:true,requestId:randomUUID()})).ok,false);
  assert.equal((await restarted.request({...comment,requestId:randomUUID()})).ok,false);
  assert.equal(calls,1);
});
