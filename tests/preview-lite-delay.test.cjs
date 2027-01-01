const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

test('installed popup and options share the Lite delay, including zero, backup and reset', async t => {
  const root = process.cwd();
  const context = await chromium.launchPersistentContext('',{
    executablePath:chromium.executablePath(),
    args:['--load-extension='+root,'--disable-extensions-except='+root]
  });
  t.after(()=>context.close());
  context.setDefaultTimeout(8000);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const base = 'chrome-extension://'+new URL(worker.url()).host+'/src/ui/';
  const errors = [];
  const fixture = 'https://gall.dcinside.com/board/lists/?id=codex_fixture';
  await context.route(/^https?:/, route => route.request().url() === fixture
    ? route.fulfill({contentType:'text/html',body:'<!doctype html><table class="gall_list"><tbody><tr class="ub-content" data-no="1"><td class="gall_tit"><a id="post" href="/board/view/?id=codex_fixture&no=1">Test post</a></td></tr></tbody></table>'})
    : route.fulfill({contentType:'text/plain',body:''}));
  async function open(kind,width,height) {
    const page = await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    await page.setViewportSize({width,height});
    await page.goto(base+kind+'/'+kind+'.html');
    await page.evaluate(()=>DCBUiSettingsCache.ready);
    return page;
  }
  const popup = await open('popup',400,600);
  const options = await open('options',1080,840);
  const num = page=>page.locator('#previewLiteDelayNum');
  const slider = page=>page.locator('#previewLiteDelayRange');
  const panel = page=>page.locator('#previewLiteDelayControls');
  const synced = async value=>{
    for (const page of [popup,options]) {
      await page.waitForFunction(v=>document.querySelector('#previewLiteDelayNum').valueAsNumber===v &&
        document.querySelector('#previewLiteDelayRange').valueAsNumber===v,value);
    }
  };
  const stored = ()=>options.evaluate(async()=>(await chrome.storage.sync.get('previewLiteDelay')).previewLiteDelay);
  await synced(0.6);
  for(const page of [popup,options]) {
    assert.ok(await panel(page).isVisible());
    const help=page.locator('#previewLiteDelayHelp');
    assert.ok(await help.isVisible());
    assert.match(await help.textContent(),/디시인사이드 서버의 요청 제한.*6초 이상.*권장.*0~5초.*연속.*일시적으로 접속이 차단될 수 있습니다/);
    assert.equal(await help.textContent(),await popup.locator('#previewLiteDelayHelp').textContent());
    assert.ok(await panel(page).evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.equal(await panel(page).locator('[aria-pressed=true]').textContent(),'기본 0.6초');
  }
  await num(popup).fill('500');
  await num(popup).press('Enter');
  await synced(500);
  assert.equal(await stored(),500);
  // A newly opened list reads the persisted setting through the production loader.
  const list = await context.newPage();
  await list.goto(fixture);
  const card = list.locator('#dcb-preview-lite');
  await list.locator('#post').hover();
  assert.equal(await card.evaluate(el=>el.style.getPropertyValue('--dcb-lite-delay')),'500000ms');
  const liteTheme=()=>card.evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.colorScheme,style.borderRadius,style.backgroundColor,style.backgroundImage!=='none',style.backdropFilter!=='none'];
  });
  const whiteCard=['light','18px','rgb(255, 255, 255)',false,false];
  assert.deepEqual(await liteTheme(),whiteCard);
  await list.evaluate(()=>{
    document.documentElement.classList.add('darkmode');
    document.body.classList.add('darkmode');
    document.body.style.backgroundColor='#fff';
    const sheet=document.createElement('style');
    sheet.id='css-darkmode';sheet.media='not all';sheet.textContent='body{background:black}';
    document.head.append(sheet);
  });
  await list.waitForFunction(()=>document.documentElement.dataset.dcbGalleryTheme==='light');
  assert.deepEqual(await liteTheme(),whiteCard);
  await list.evaluate(()=>document.body.style.backgroundColor='#202328');
  await list.waitForFunction(()=>document.documentElement.dataset.dcbGalleryTheme==='dark');
  assert.deepEqual(await liteTheme(),['dark','18px','rgba(23, 36, 55, 0.937)',true,true]);
  const cdp=await context.newCDPSession(list);
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
  assert.deepEqual(await card.evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.backdropFilter,style.backgroundImage,style.backgroundColor];
  }),['none','none','rgb(35, 53, 79)']);
  await cdp.send('Emulation.setEmulatedMedia',{features:[]});
  await cdp.detach();
  await list.evaluate(()=>document.body.style.backgroundColor='white');
  await list.waitForFunction(()=>document.documentElement.dataset.dcbGalleryTheme==='light');
  assert.deepEqual(await liteTheme(),whiteCard);
  await slider(options).press('Home');
  await synced(0);
  assert.equal(await stored(),0);
  await card.waitFor({state:'detached'});
  // Exercise the content script and the installed worker together. Stub only
  // the HTTP response so none of the new article reads leave the test.
  await worker.evaluate(()=>{
    const original=globalThis.fetch;
    globalThis.articleReads=[];
    globalThis.fetch=async (url,init)=>{
      const target=new URL(url);
      if(target.searchParams.get('id')!=='codex_fixture')return original(url,init);
      const no=target.searchParams.get('no');
      articleReads.push({no,at:performance.now()});
      return new Response('<div class="gallview_head"><div class="gall_writer" data-uid="tester" data-nick="Tester"></div></div>'+
        '<div class="write_div">Article '+no+'</div><span id="comment_total_'+no+'">0</span>');
    };
  });
  for(const no of [1,2,3]){
    await list.mouse.move(800,500);
    if(no===3){
      await panel(options).getByRole('button',{name:'기본 0.6초'}).click();
      await synced(0.6);
    }
    await list.locator('#post').evaluate((link,no)=>{link.href='/board/view/?id=codex_fixture&no='+no;},no);
    await list.locator('#post').hover();
    await card.locator('.dcb-lite-article').filter({hasText:'Article '+no}).waitFor();
    assert.deepEqual(await liteTheme(),whiteCard);
  }
  const reads=await worker.evaluate(()=>articleReads);
  assert.deepEqual(reads.map(entry=>entry.no),['1','2','3']);
  t.diagnostic('Instant article requests were '+Math.round(reads[1].at-reads[0].at)+' ms apart');
  assert.ok(reads[1].at-reads[0].at<5000,'the worker did not add a five-second wait');
  const interval=reads[2].at-reads[1].at;
  t.diagnostic('With 0.6 s selected the next request followed after '+Math.round(interval)+' ms');
  assert.ok(interval>=600 && interval<5000,'the worker kept the hover delay without the five-second gap');
  await list.close();
  await panel(options).getByRole('button',{name:'즉시'}).click();
  await synced(0);
  await popup.reload();
  await popup.evaluate(()=>DCBUiSettingsCache.ready);
  await synced(0);
  await panel(popup).getByRole('button',{name:'0.3초',exact:true}).click();
  await synced(0.3);
  await num(options).fill('123.4');
  await num(options).press('Tab');
  await synced(123.4);
  for (const invalid of ['-1','500.1','0.05','']) {
    await num(popup).fill(invalid);
    await num(popup).press('Enter');
    assert.equal(await stored(),123.4);
    assert.match(await panel(popup).getByRole('status').textContent(),/0~500초/);
    await synced(123.4);
  }
  for (const key of ['previewEnabled','previewLiteEnabled']) {
    await options.evaluate(key=>chrome.storage.sync.set({[key]:false}),key);
    await popup.waitForFunction(()=>document.querySelector('#previewLiteDelayControls').disabled);
    assert.ok(await num(options).isDisabled());
    assert.equal(await stored(),123.4);
    await options.evaluate(key=>chrome.storage.sync.set({[key]:true}),key);
    await popup.waitForFunction(()=>!document.querySelector('#previewLiteDelayControls').disabled);
  }
  await panel(options).getByRole('button',{name:'기본 0.6초'}).click();
  await synced(0.6);
  const parsed = await options.evaluate(()=>[0,500,0.01,-1,501].map(previewLiteDelay=>{
    try { return parseBackupPayload({version:8,storage:{sync:{previewLiteDelay}}}).sync.previewLiteDelay; }
    catch { return 'invalid'; }
  }));
  assert.deepEqual(parsed,[0,500,'invalid','invalid','invalid']);
  await options.evaluate(()=>chrome.storage.sync.set({previewLiteDelay:2}));
  await synced(2);
  await options.evaluate(()=>chrome.storage.sync.remove('previewLiteDelay'));
  await synced(0.6);
  await popup.evaluate(()=>{
    chrome.storage.sync.set = async () => { throw new Error('fixture quota failure'); };
  });
  await panel(popup).getByRole('button',{name:'즉시'}).click();
  await popup.getByText('저장하지 못했습니다.',{exact:false}).waitFor();
  await synced(0.6);
  assert.equal(await stored(),undefined);
  const search = options.getByRole('searchbox',{name:'설정 검색'});
  await search.fill('라이트 대기');
  await search.press('Enter');
  await options.waitForFunction(()=>document.activeElement.id==='previewLiteDelayNum');
  assert.deepEqual(errors,[]);
});
