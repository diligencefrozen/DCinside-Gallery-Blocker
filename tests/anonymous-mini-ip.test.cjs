const assert=require('node:assert/strict'),fs=require('node:fs'),{chromium,firefox}=require('playwright'),test=require('node:test');
const read=p=>fs.readFileSync(p,'utf8');
const writer='<div class="gall_writer ub-writer" data-nick="ㅇㅇ" data-uid="" data-ip="" data-loc="view"><div class="fl"><span><span class="nickname"><em>ㅇㅇ</em></span><span class="gall_date" title="2026-10-25 21:09:42">2026.10.25 21:09:42</span></span></div></div>';
for(const [engine,type] of Object.entries({chromium,firefox})) test(engine+' anonymous mini IP with memo enabled',async()=>{const b=await type.launch({headless:true,executablePath:type.executablePath()});try{const p=await b.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:`<html><body><table class="gall_list"><tbody><tr class="ub-content" data-no="1" id="list"><td class="gall_writer"><em>10.28</em><span class="ip">06.28</span></td></tr></tbody></table><div class="view_content_wrap" id="article"><div class="gallview_head">${writer}</div><div class="write_div">본문</div><ul class="cmt_list"><li id="parent"><span class="gall_writer"><em>익명</em><span class="ip">10.28 13:54</span></span><ul class="reply_list"><li id="reply"><span class="gall_writer" data-ip="8.8.8.8">해외</span></li></ul></li></ul></div></body></html>`}));
await p.goto('https://gall.dcinside.com/mini/board/view/?id=nobirthgall&no=18059');
await p.evaluate(()=>{
 window.listeners=[];window.settings={hideForeignIpEnabled:true,hideAnonymousEnabled:false,showMemberIpInfo:true,userMemoEnabled:true,userBlockEnabled:false,noticeBlockEnabled:false};
 // The real storage/cache APIs support both callbacks and Promise reads.
 const read=(select)=>(defaults,callback)=>{const value=select(defaults);if(typeof callback==='function'){queueMicrotask(()=>callback(value));return;}return Promise.resolve(value);};
 const readSettings=read(defaults=>({...defaults,...window.settings}));
 window.chrome={runtime:{lastError:null,sendMessage:(m,f)=>f?.({ok:false})},storage:{
  local:{get:read(defaults=>Object.fromEntries(Object.keys(defaults).map(k=>[k,k==="userMemos"?{}:{version:2,data:{sync:window.settings,tokens:[]}}])))},
  sync:{get:readSettings},onChanged:{addListener:f=>listeners.push(f)}
 }};
 window.DCBRuntimeSettingsCache={get:readSettings,onChanged:chrome.storage.onChanged};window.previewEnabled=true;window.PREVIEW_COMMENT_DEBUG=false;
});
for(const file of ['src/shared/ip-network-fast-classifier.js','src/shared/ip-network-classifier.js','src/content/core/critical-filter-bootstrap.js','src/content/cleaner/cleaner-foreign-ip.js','src/content/user/member-ip-view.js','src/content/user/writer-layout.js','src/content/user/user-memo.js'])await p.addScriptTag({content:read(file)});
// Generated badges must not become authoritative IP evidence on a rescan.
await p.evaluate(()=>{
 for(const id of ['list','parent'])document.querySelector('#'+id+' .gall_writer').insertAdjacentHTML('beforeend','<button class="dcb-user-memo-trigger" data-memo-ip="26.10.25">memo</button><span class="dc-member-ip-chip" data-ip="26.10.25">old badge</span>');
});
const content=read('src/content/core/content_script.js');await p.addScriptTag({content:content.slice(content.indexOf('(function dcBlockPostPreview(){')).replace(/\}\)\(\);\s*$/,'window.miniTest={previewWriterMeta,renderPreview,closePreview};})();')});
await p.waitForTimeout(100);
assert.deepEqual(await p.evaluate(()=>['article','parent','list','reply'].map(id=>getComputedStyle(document.getElementById(id)).display==='none')),[false,false,false,true]);
assert.equal(await p.locator('.dc-member-ip-chip[data-tone=foreign]').evaluateAll(nodes=>nodes.filter(n=>!n.closest('#reply')).length),0,'no foreign badge on anonymous/date-only writers');
const cases=await p.evaluate(()=>{
 const classifiers=[DCBFastIpNetworkClassifier,DCBIpNetworkClassifier];const results=[];
 for(const html of ['<em>10.28</em>','<span class="ip">10.28</span>','<span class="ip">2026.10.28</span>','<span class="ip">10.28 13:54</span>','<span class="gall_writer" data-ip="8.8.8.8">other</span>','<span class="ip">118.235</span>','<span class="dc-member-ip-chip" data-ip="8.8"></span>','<button class="dcb-user-memo-trigger" data-memo-ip="26.10.25"></button>']){const w=document.createElement('span');w.className='gall_writer';w.innerHTML=html;results.push([...classifiers.map(c=>c.readWriterIp(w)),miniTest.previewWriterMeta(w).ip]);}
 return results;
});assert.deepEqual(cases,[['','',''],['','',''],['','',''],['','',''],['','',''],['118.235','118.235','118.235'],['','',''],['','','']]);
await p.evaluate(()=>document.querySelector('.gall_list tbody').insertAdjacentHTML('beforeend','<tr class="ub-content" data-no="2" id="foreign-list"><td class="gall_writer" data-ip="8.8.8.8">foreign</td></tr><tr class="ub-content" data-no="3" id="domestic-list"><td class="gall_writer" data-ip="118.235">domestic</td></tr>'));await p.waitForTimeout(50);
assert.equal(await p.locator('#foreign-list').evaluate(el=>getComputedStyle(el).display),'none');assert.notEqual(await p.locator('#domestic-list').evaluate(el=>getComputedStyle(el).display),'none');
await p.locator('#foreign-list .gall_writer').evaluate(el=>el.removeAttribute('data-ip'));await p.waitForTimeout(50);assert.notEqual(await p.locator('#foreign-list').evaluate(el=>getComputedStyle(el).display),'none');
for(const foreign of [false,true])for(const anonymous of [false,true]){
 await p.evaluate(({foreign,anonymous})=>{settings.hideForeignIpEnabled=foreign;settings.hideAnonymousEnabled=anonymous;for(const f of listeners)f({hideForeignIpEnabled:{newValue:foreign},hideAnonymousEnabled:{newValue:anonymous}},'sync');const url=location.href;miniTest.renderPreview({url,title:'익명',articleHTML:'<p id="preserved-body">본문 유지</p>',writerHTML:document.querySelector('.gallview_head').innerHTML,counts:{up:'0',down:'0'},commentsHTML:'',commentTitle:'댓글'});},{foreign,anonymous});
 await p.waitForTimeout(120);assert.equal(await p.locator('#preserved-body').count(),1);assert.notEqual(await p.locator('#article').evaluate(e=>getComputedStyle(e).display),'none');await p.evaluate(()=>miniTest.closePreview());
}
const visibility=await p.evaluate(async()=>{
 const reply=document.querySelector('#reply');
 const article=document.querySelector('#article');
 const writer=reply.querySelector('.gall_writer');
 writer.removeAttribute('data-ip');
 await Promise.resolve();
 const restored=getComputedStyle(reply).display;
 document.querySelector('.gallview_head .gall_writer').setAttribute('data-ip','8.8.8.8');
 await Promise.resolve();
 return {restored,blocked:getComputedStyle(article).display};
});
assert.notEqual(visibility.restored,'none');
assert.equal(visibility.blocked,'none');
await p.evaluate(()=>{settings.hideForeignIpEnabled=false;listeners.forEach(f=>f({hideForeignIpEnabled:{newValue:false}},'sync'));});await p.waitForTimeout(60);assert.notEqual(await p.locator('#article').evaluate(e=>getComputedStyle(e).display),'none');
for(const classifier of ['DCBFastIpNetworkClassifier','DCBIpNetworkClassifier'])assert.deepEqual(await p.evaluate(name=>['','2026.10.28','bad 8.8.8.8','999.1.1.1'].map(v=>window[name].classify(v).category),classifier),['unknown','unknown','unknown','unknown']);
assert.deepEqual(errors,[]);console.log('Anonymous mini IP: writer/date provenance, nested replies, preview settings matrix and restoration passed.');
}finally{await b.close();}});
