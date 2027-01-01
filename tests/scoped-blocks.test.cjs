const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium,firefox} = require('playwright');
const origin = 'https://gall.dcinside.com';
const bridge = origin+'/_js/crossDomainStorage.html';
const example = {on:1,id:'writer1',nick:'테스트닉',ip:'192.0',word:'금칙어||보류대상'};
const raw = {block_parts:JSON.stringify({alpha:example,'alpha^MI':{...example,on:0},beta:example})};
const list = '<table class="gall_list"><tbody>'+['writer1','other','other','other','other'].map((uid,i)=>
  '<tr id="row'+i+'" class="ub-content" data-no="'+(i+1)+'"><td class="gall_num">'+(i+1)+'</td><td class="gall_tit"><a href="/board/view/?id=alpha&no='+(i+1)+'">'+(i===1?'금칙어':'Title '+i)+'</a></td><td class="gall_writer ub-writer" data-nick="'+(i===2?'테스트닉':'회원')+'" '+(i===3?'data-ip="192.0"':'data-uid="'+uid+'"')+'>회원</td></tr>').join('')+'</tbody></table>';
const article = '<h3 class="title_subject">Title</h3><div class="write_div">금칙어 본문</div><div class="comment_wrap"><ul class="cmt_list"><li id="comment_li_9" class="ub-content"><p class="usertxt">금칙어 댓글</p></li></ul></div>';

test('installed gallery-only import, selection, live filters, management, backup and undo',async t=>{
  const root=process.cwd();
  const c=await chromium.launchPersistentContext('',{executablePath:chromium.executablePath(),args:['--load-extension='+root,'--disable-extensions-except='+root]});
  t.after(()=>c.close());
  c.setDefaultTimeout(9000);
  const worker=c.serviceWorkers()[0] || await c.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const options=await c.newPage();
  const errors=[];
  options.on('pageerror',e=>errors.push(e.message));
  await c.route('https://gall.dcinside.com/**',route=>route.fulfill({contentType:'text/html; charset=utf-8',
    body:route.request().url()===bridge?'<p>bridge</p>':route.request().url().includes('/view/')?article:list}));
  await c.addInitScript(({bridge,raw})=>{if(location.href===bridge)localStorage.setItem('block_parts',raw.block_parts);},{bridge,raw});
  await options.goto('chrome-extension://'+new URL(worker.url()).host+'/src/ui/options/options.html#settingsDcRecords');
  await options.waitForFunction(async()=>(await chrome.storage.local.get('dcbSettingsBatchV1')).dcbSettingsBatchV1?.phase==='committed');
  await options.evaluate(()=>chrome.storage.sync.set({keywordBlockEnabled:true,userBlockEnabled:true,noticeBlockEnabled:false}));
  const open=async url=>{
    const page=await c.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+url);
    return page;
  };
  const board=await open('/board/lists/?id=alpha');
  await options.locator('#recordsNativeAuto').click();
  await options.waitForFunction(()=>document.querySelector('#recordsNativeProgress').value===100&&!document.querySelector('#recordsNativeAuto').disabled);
  assert.match(await options.locator('#officialMemoPreview').innerText(),/적용 가능 15건 · OFF 5건/);
  await options.locator('#recordsSelection summary').click();
  await options.locator('#recordsScopes input[value=beta]').uncheck();
  await options.locator('#recordsTypes input[value=nick]').uncheck();
  await options.waitForFunction(()=>document.querySelector('#officialMemoPreview').innerText.includes('적용 가능 8건'));
  await options.locator('#recordsTypes input[value=nick]').check();
  await options.waitForFunction(()=>document.querySelector('#officialMemoPreview').innerText.includes('적용 가능 10건'));
  assert.ok(await options.locator('#officialMemoApply').isDisabled());
  await options.locator('#recordsConfirm').check();
  await options.locator('#officialMemoApply').click();
  await options.waitForFunction(()=>document.querySelector('#officialMemoPreview').textContent.includes('총 10건 가져옴'));
  assert.deepEqual(await options.evaluate(async()=>[...await DCBUserBlockStore.getAllTokensReadOnly(),...(await chrome.storage.sync.get({blockedKeywords:[]})).blockedKeywords]),[]);
  const visible=page=>page.locator('.gall_list tr:visible').evaluateAll(rows=>rows.map(r=>r.id));
  await board.waitForFunction(()=>[0,1,2,3].every(i=>!document.querySelector('#row'+i).getClientRects().length));
  assert.deepEqual(await visible(board),['row4']);
  const other=await open('/board/lists/?id=beta');
  const mini=await open('/mini/board/lists/?id=alpha');
  const view=await open('/mgallery/board/view/?id=alpha&no=17');
  await view.locator('#dcb-keyword-article-overlay').waitFor();
  assert.equal(await view.locator('#comment_li_9').isVisible(),false);
  assert.equal((await visible(other)).length,5);
  assert.equal((await visible(mini)).length,5);
  await options.locator('#scopedManager').click();
  await options.locator('#scopedView').selectOption('alpha^MI');
  await options.locator('#scopedRows li').filter({hasText:'writer1'}).getByRole('button',{name:/사용/}).click();
  await mini.locator('#row0').waitFor({state:'hidden'});
  assert.ok(await mini.locator('#row1').isVisible());
  const download=options.waitForEvent('download');
  await options.evaluate(()=>exportSettings());
  const file=await (await download).path();
  const data=JSON.parse(require('node:fs').readFileSync(file,'utf8'));
  assert.equal(data.storage.local.scopedBlocks.length,2);
  await options.locator('#officialMemoUndo').click();
  await board.locator('#row1').waitFor();
  await board.locator('#row0').waitFor();
  await view.locator('#dcb-keyword-article-overlay').waitFor({state:'hidden'});
  assert.equal((await visible(board)).length,5);
  assert.equal((await visible(mini)).length,4,'edited rule survives undo');
  options.on('dialog',d=>d.accept());
  await options.locator('#importFile').setInputFiles({name:'scoped.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:8,storage:{local:{scopedBlocks:data.storage.local.scopedBlocks}}}))});
  await options.locator('#applyBackup').click();
  await board.locator('#row1').waitFor({state:'hidden'});
  await options.locator('#undoBackup').click();
  await board.locator('#row1').waitFor();
  await options.locator('#scopedAddPanel summary').click();
  await options.locator('#scopedGallery').fill('beta');
  await options.locator('#scopedValue').fill('writer1');
  await options.locator('#scopedAdd').click();
  await other.locator('#row0').waitFor({state:'hidden'});
  assert.equal((await visible(board)).length,5);
  await options.locator('#scopedRows li').filter({hasText:'writer1'}).getByRole('button',{name:/삭제/}).click();
  await other.locator('#row0').waitFor();
  assert.deepEqual(errors,[]);
});

for(const engine of [chromium,firefox])test(engine.name()+' scopes full and Lite previews by destination, not the list URL',async t=>{
  const browser=await engine.launch({executablePath:engine.executablePath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(6500);
  await page.route('**/*',r=>r.fulfill({body:'<div class="gall_tit"><a id="title" href="/mini/board/view/?id=alpha&no=1">Title</a></div>',contentType:'text/html'}));
  await page.goto(origin+'/board/lists/?id=alpha');
  await page.evaluate(()=>{
    const store={'dcbScopedBlocksV1:alpha':[{targetType:'keyword',value:'ordinary',enabled:true}],
      'dcbScopedBlocksV1:alpha^MI':[{targetType:'uid',value:'writer1',enabled:true}],
      'dcbScopedBlocksV1:alpha^PR':[{targetType:'keyword',value:'privateword',enabled:true}]};
    const sync={previewEnabled:true,previewLiteEnabled:true,keywordBlockEnabled:true,blockedKeywords:['globalword']};
    const area=data=>({get:async(keys,callback)=>{
      const value=keys==null?data:Object.fromEntries((Array.isArray(keys)?keys:typeof keys==='string'?[keys]:Object.keys(keys)).map(k=>[k,data[k]??keys[k]]));
      callback?.(value);return value;
    }});
    window.chrome={storage:{sync:area(sync),local:area(store),onChanged:{addListener(){}}},runtime:{onMessage:{addListener(){}},sendMessage(m,cb){
      if(m.type!=='dcb.fetchText')return cb?.({ok:true});
      cb({ok:true,status:200,finalUrl:m.url,text:'<meta property="og:title" content="Title"><div class="gallview_head"><div class="gall_writer" data-uid="writer1" data-nick="writer">writer</div></div><div class="write_div">privateword body</div><span id="comment_total_1">0</span>'});
    }}};
  });
  for(const file of ['settings-schema','runtime-settings-cache','keyword-matcher'])await page.addScriptTag({path:'src/shared/'+file+'.js'});
  await page.addScriptTag({path:'src/content/core/content_script.js'});
  const title=page.locator('#title');
  for(const [path,expected] of [['mini/','user'],['person/','keyword'],['','visible']]){
    await page.mouse.move(1000,600);
    await title.evaluate((node,path)=>node.href='/'+path+'board/view/?id=alpha&no=1',path);
    await title.hover();
    const body=page.locator('.dcb-lite-body');
    await page.waitForFunction(()=>document.querySelector('#dcb-preview-lite')?.getAttribute('aria-busy')==='false');
    assert.match(await body.textContent(),expected==='visible'?/privateword body/:expected==='user'?/차단 설정/:/차단 키워드/);
    await page.keyboard.press('Escape');
    await title.click({button:'right'});
    await page.locator('.dcbpv-article:not([data-dcbpv-filter-pending])').waitFor();
    assert.match(await page.locator('.dcbpv-article').textContent(),expected==='visible'?/privateword body/:expected==='user'?/차단한 사용자/:/차단 키워드/);
    await page.keyboard.press('Escape');
  }
});
