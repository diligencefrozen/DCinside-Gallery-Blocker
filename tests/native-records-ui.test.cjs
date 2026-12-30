const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,firefox}=require('playwright');
const html=fs.readFileSync('src/ui/options/options.html','utf8');
const section=html.slice(html.indexOf('<section class="card" id="settingsDcRecords">'),html.indexOf('<section class="card support-card">'));
const bridge='https://gall.dcinside.com/_js/crossDomainStorage.html';
const raw={block_all:JSON.stringify({on:1,word:'금지 단어',id:'nativefixture',nick:'검토닉',ip:'192.0'}),block_parts:JSON.stringify({fixture:{on:0,word:'갤 단어',id:'',nick:'',ip:''}}),user_memo:JSON.stringify({0:{pcode:{memoowner:{memo:'새 메모 <>&',color:'#123456'}}},fixture:{pcode:{memoowner:{memo:'갤 메모',color:'#654321'}}}})};
async function setup(type,t){
  const browser=await type.launch({executablePath:type.executablePath()});t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1000,height:900}});page.setDefaultTimeout(6000);
  await page.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:html.match(/<style>[\s\S]*?<\/style>/)[0]+section}));await page.goto('https://options.fixture.test/');
  await page.addStyleTag({path:'src/ui/options/dc-records-import.css'});
  await page.evaluate(({raw,bridge})=>{
    window.nativeRaw=raw;window.readMode='ok';window.created=[];window.removed=[];window.injections=0;window.queries=0;
    window.memory={local:{userMemos:{'uid:memoowner':{memo:'기존 메모',color:'#999999'}}},sync:{blockedKeywords:[],userBlockEnabled:false,keywordBlockEnabled:false,userMemoEnabled:false}};
    const area=name=>({get:async keys=>{const state=structuredClone(memory[name]);if(keys==null)return state;const defaults=typeof keys==='object'&&!Array.isArray(keys)?keys:{};return Object.fromEntries((typeof keys==='string'?[keys]:Array.isArray(keys)?keys:Object.keys(keys)).filter(key=>Object.hasOwn(state,key)||Object.hasOwn(defaults,key)).map(key=>[key,Object.hasOwn(state,key)?state[key]:defaults[key]]));},set:async patch=>Object.assign(memory[name],structuredClone(patch)),remove:async keys=>{for(const key of typeof keys==='string'?[keys]:keys)delete memory[name][key];}});
    window.chrome={runtime:{},storage:{local:area('local'),sync:area('sync')},windows:{getCurrent:async()=>({id:1,type:'normal',incognito:false}),getAll:async()=>[{id:1,type:'normal',incognito:false}]},tabs:{create:async options=>{created.push(options);return{id:created.length,windowId:1,incognito:false};},get:async id=>({id,windowId:1,incognito:false,status:'complete',url:bridge}),remove:async id=>removed.push(id),query:async()=>{queries++;throw Error('Existing DC tabs are unnecessary');}},scripting:{executeScript:async args=>{injections++;if(!args.func||args.files)throw Error('Expected a self-contained read function');return[{frameId:0,result:{source:'dc-native',schema:'dc-pc-local-20261116',href:bridge,raw:readMode==='malformed'?{...nativeRaw,block_parts:'[]'}:structuredClone(nativeRaw)}}];}}};
    window.getUserMemos=async()=>(await chrome.storage.local.get({userMemos:{}})).userMemos;window.getStoredUidList=()=>DCBUserBlockStore.getAllTokensReadOnly();window.sendUserBlockMutation=(type,payload)=>DCBUserBlockStore.importRecords(payload,type==='dcb.recordsUndo');window.renderMemoList=async()=>{};window.refreshUidList=()=>{};
  },{raw,bridge});
  for(const file of ['src/shared/storage/user-block-store.js','src/shared/dc-native-records.js','src/content/dc-native-records-auto.js','src/ui/options/native-record-context.js','src/ui/options/official-memos.js','src/ui/options/dc-records-import.js'])await page.addScriptTag({path:file});return page;
}
for(const [name,type]of Object.entries({chromium,firefox}))test(name+' explicit preview reads all scopes, confirms merge and keeps undo',async t=>{
  const page=await setup(type,t);
  assert.ok(await page.locator('#memoImportFormat [value=native]').isChecked());
  assert.ok(await page.locator('#recordsReview').isHidden());
  assert.ok(await page.locator('#recordsNativeRetry').isHidden());
  assert.equal(await page.evaluate(()=>injections),0);
  await page.locator('#recordsNativeAuto').click();await page.waitForFunction(()=>document.querySelector('#recordsNativeProgress').value===100&&!document.querySelector('#recordsNativeAuto').disabled);
  assert.equal(await page.evaluate(()=>queries),0);assert.equal(await page.evaluate(()=>injections),1);assert.deepEqual(await page.evaluate(()=>created),[{url:bridge,active:false,windowId:1}]);assert.deepEqual(await page.evaluate(()=>removed),[1]);
  assert.doesNotMatch(await page.locator('#settingsDcRecords').innerText(),/목록 창 열기|디시 페이지로 이동|설정 → 차단 설정/);
  assert.match(await page.locator('#officialMemoPreview').innerText(),/적용 가능 6건.*충돌 1건.*OFF 1건/);
  assert.equal(await page.locator('#officialMemoApply').innerText(),'6건 가져오기');
  await page.locator('#officialMemoReplace').check();
  assert.equal(await page.locator('#officialMemoApply').innerText(),'7건 가져오기');
  await page.locator('#officialMemoReplace').uncheck();
  assert.deepEqual(await page.evaluate(()=>getUserMemos()),{'uid:memoowner':{memo:'기존 메모',color:'#999999'}});assert.equal(await page.locator('#officialMemoApply').isDisabled(),true);
  await page.locator('#recordsConfirm').check();await page.locator('#officialMemoApply').click();await page.waitForFunction(()=>!document.querySelector('#officialMemoUndo').hidden&&!document.querySelector('#officialMemoUndo').disabled);
  const state=await page.evaluate(async()=>({tokens:await getStoredUidList(),...memory}));assert.deepEqual(new Set(state.tokens),new Set(['nativefixture','nick-exact:검토닉','192.0']));assert.deepEqual(state.sync.blockedKeywords,['금지 단어']);assert.equal(state.local.userMemos['uid:memoowner'].memo,'기존 메모');assert.equal(state.local.userMemos['gallery:fixture:uid:memoowner'].memo,'갤 메모');assert.equal(state.sync.userBlockEnabled,false);assert.equal(state.sync.keywordBlockEnabled,false);
  assert.equal(state.local['dcbScopedBlocksV1:fixture'][0].enabled,false);
  const journalId=state.local.dcbRecordsImportUndo.id;
  await page.locator('#recordsNativeAuto').click();
  await page.locator('#recordsNativeRetry').waitFor();
  assert.ok(await page.locator('#recordsConfirm').isHidden());
  assert.ok(await page.locator('#officialMemoApply').isDisabled());
  assert.equal(await page.evaluate(()=>memory.local.dcbRecordsImportUndo.id),journalId);
  await page.locator('#officialMemoUndo').click();await page.waitForFunction(()=>document.querySelector('#officialMemoUndo').hidden);assert.deepEqual(await page.evaluate(()=>getStoredUidList()),[]);assert.equal((await page.evaluate(()=>getUserMemos()))['gallery:fixture:uid:memoowner'],undefined);await page.setViewportSize({width:420,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});
for(const [name,type]of Object.entries({chromium,firefox}))test(name+' distinguishes missing storage, empty lists, unsupported formats and held rows on retry',async t=>{
  const page=await setup(type,t);
  await page.locator('#recordsNativeAuto').click();
  const done=()=>page.waitForFunction(()=>document.querySelector('#recordsNativeProgress').value===100&&!document.querySelector('#recordsNativeAuto').disabled);
  await done();
  await page.locator('#recordsConfirm').check();
  for(const [parts,message] of [[null,/브라우저 프로필/],['{}',/목록이 비어/],['{"other":false}',/형식을 읽지 못했습니다/],
    [JSON.stringify({fixture:{on:1,ip:'192.0.2.1',id:'',nick:'',word:''}}),/모두 보류/]]){
    await page.evaluate(parts=>{window.nativeRaw={block_all:null,block_parts:parts,user_memo:null};},parts);
    await page.locator('#recordsNativeRetry').click();
    await done();
    assert.match(await page.locator('#settingsDcRecords').innerText(),message);
    assert.ok(await page.locator('#officialMemoApply').isDisabled());
    if(!parts?.includes('192.0')){
      assert.match(await page.locator('#recordsNativeProgressText').innerText(),/0건/);
      assert.ok(await page.locator('#recordsSelection').isHidden());
      assert.equal(await page.locator('#recordsScopes input').count(),0);
    }
  }
  assert.equal(await page.evaluate(()=>memory.local.dcbRecordsImportUndo),undefined);
});
for(const [name,type]of Object.entries({chromium,firefox}))test(name+' failed native read retries automatically without asking users to open a site modal',async t=>{
  const page=await setup(type,t);await page.evaluate(()=>readMode='malformed');await page.locator('#recordsNativeAuto').click();await page.waitForFunction(()=>!document.querySelector('#recordsNativeAuto').disabled);assert.match(await page.locator('#recordsNativeProgressText').innerText(),/불러오기 실패/);assert.doesNotMatch(await page.locator('#settingsDcRecords').innerText(),/목록 창|페이지로 이동/);assert.equal(await page.locator('#officialMemoApply').isDisabled(),true);
  await page.evaluate(()=>readMode='ok');await page.locator('#recordsNativeRetry').click();await page.waitForFunction(()=>document.querySelector('#recordsNativeProgress').value===100&&!document.querySelector('#recordsNativeAuto').disabled);assert.equal(await page.evaluate(()=>injections),2);assert.deepEqual(await page.evaluate(()=>removed),[1,2]);assert.deepEqual(await page.evaluate(()=>getUserMemos()),{'uid:memoowner':{memo:'기존 메모',color:'#999999'}});
});
for(const [name,type] of Object.entries({chromium,firefox}))test(name+' empty regular window offers a private preview without automatically reading it',async t=>{
  const page=await setup(type,t);
  await page.setViewportSize({width:360,height:750});
  await page.evaluate(()=>window.nativeRaw={block_all:null,block_parts:null,user_memo:null});
  assert.match(await page.locator('#recordsNativeContextHelp').innerText(),/이 화면을 열어 두세요/);
  await page.locator('#recordsNativeAuto').click();
  await page.locator('#recordsSwitch').click();
  assert.ok(await page.locator('[name=importWindow][value=private]').isChecked());
  assert.match(await page.locator('#recordsNativeContextHelp').innerText(),/시크릿 창을 닫지 마세요.*|시크릿 창을 열어/);
  assert.match(await page.locator('#recordsNativeContextHelp').innerText(),/일반 창에서도 보이는 확장 저장소/);
  assert.ok(await page.locator('#recordsNativeProgressField').isHidden());
  assert.equal(await page.evaluate(()=>injections),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.locator('#recordsNativeAuto').click();
  await page.locator('#recordsNativeRetry').waitFor();
  assert.match(await page.locator('#recordsNativeProgressText').innerText(),/시크릿 창 접근이 허용되지/);
  assert.equal(await page.evaluate(()=>injections),1);
  assert.ok(await page.locator('#recordsReview').isHidden());
});
test('records UI has no manual DC modal path',()=>{assert.doesNotMatch(section,/recordsNativeManual|recordsNativeTab|recordsNativeRead|목록 창을|열린 설정 목록 읽기/);assert.doesNotMatch(fs.readFileSync('src/ui/options/dc-records-import.js','utf8'),/MODAL_NOT_OPEN|DCBNativeCollector/);});
