const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

test('settings search opens the original option and keyboard navigation reaches advanced fields', async t => {
  const root = process.cwd();
  const context = await chromium.launchPersistentContext('', {
    executablePath:chromium.executablePath(),
    args:['--load-extension='+root,'--disable-extensions-except='+root]
  });
  t.after(()=>context.close());
  context.setDefaultTimeout(10000);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const popup = await context.newPage();
  await popup.goto('chrome-extension://'+new URL(worker.url()).host+'/src/ui/popup/popup.html');
  const search = popup.getByRole('searchbox',{name:'설정 검색'});
  await search.fill('호버');
  const opened = context.waitForEvent('page');
  await search.press('Enter');
  const options = await opened;
  await options.waitForFunction(()=>document.activeElement.id==='previewLiteEnabled');
  assert.ok(!options.url().includes(encodeURIComponent('호버')));
  const field = options.getByRole('searchbox',{name:'설정 검색'});
  await field.fill('중복 길이');
  await field.press('ArrowDown');
  await options.keyboard.press('Enter');
  assert.ok(await options.locator('#repeatCommentsCount').evaluate(el=>el.closest('details').open && el===document.activeElement));
  await field.fill('금칙어');
  assert.equal(await options.locator('.settings-search button').count(),2);
  await field.press('ArrowDown');
  await options.keyboard.press('ArrowDown');
  assert.equal(await options.evaluate(()=>document.activeElement.textContent),'키워드 숨기기');
  await options.keyboard.press('ArrowUp');
  assert.equal(await options.evaluate(()=>document.activeElement.textContent),'키워드 차단');
  await options.keyboard.press('ArrowUp');
  assert.equal(await field.evaluate(el=>document.activeElement===el),true);
  await field.press('Escape');
  assert.equal(await field.inputValue(),'');
  await options.emulateMedia({reducedMotion:'reduce'});
  await field.fill('이미지 차단');
  assert.equal(await options.locator('.settings-search button').first().textContent(),'이미지 차단');
  await field.fill('키워드 숨기기');
  await field.press('Enter');
  await options.waitForFunction(()=>{
    const top=document.querySelector('#settingsKeywordsHide').getBoundingClientRect().top;
    return top>=0 && top<60 && document.querySelector('.settings-nav-list a.active')?.hash==='#settingsKeywords';
  });
  await field.fill('갤러리별 차단');
  await field.press('Enter');
  assert.equal(await options.evaluate(()=>document.activeElement.id),'scopedManager');
  await field.fill('<img onerror=alert(1)>');
  assert.equal(await options.locator('.settings-search img,.settings-search button').count(),0);
  assert.ok(await options.locator('.settings-search [role=status]').isVisible());
  await options.evaluate(()=>chrome.storage.sync.set({hideGallEnabled:true,removeSelectorsGall:['.existing']}));
  const gallery = await context.newPage();
  await gallery.route('**/*',route=>route.fulfill({contentType:'text/html',body:
    '<div id="top"><div class="wrap_inner"><main id="container"><aside class="right_content">오른쪽</aside>'+
    '<div id="gall_top_recom">추천</div><div class="existing">기존</div></main></div></div>'}));
  await gallery.goto('https://gall.dcinside.com/board/lists/?id=fixture');
  const side = options.getByRole('checkbox',{name:'오른쪽 사이드바'});
  await field.fill('사이드바');
  await field.press('Enter');
  await side.check();
  await options.getByRole('checkbox',{name:'상단 개념글 추천'}).check();
  await gallery.locator('#gall_top_recom').waitFor({state:'hidden'});
  assert.equal(await gallery.locator('.right_content').isVisible(),false);
  await side.uncheck();
  await gallery.locator('.right_content').waitFor();
  assert.equal(await gallery.locator('.existing').isVisible(),false);
  const results = await context.newPage();
  await results.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<div class="integrate_cont news_result">results</div><div class="custom">custom</div>'}));
  await results.goto('https://search.dcinside.com/combine/q/fixture');
  await options.evaluate(()=>chrome.storage.sync.set({hideSearchEnabled:true,removeSelectorsSearch:['.custom','[','body{color:red}']}));
  await results.locator('.custom').waitFor({state:'hidden'});
  await results.evaluate(()=>window.original=document.querySelector('.news_result'));
  const news=options.locator('#searchAreaChoices').getByRole('checkbox',{name:'뉴스 검색 결과'});
  await news.check();
  await results.locator('.news_result').waitFor({state:'hidden'});
  await results.evaluate(()=>original.after(original.cloneNode(true)));
  assert.equal(await results.locator('.news_result:visible').count(),0);
  await news.uncheck();
  await results.locator('.news_result').first().waitFor();
  assert.equal(await results.locator('.news_result:visible').count(),2);
  assert.ok(await results.evaluate(()=>original===document.querySelector('.news_result')));
  assert.equal(await results.locator('.custom').isVisible(),false);
  await options.locator('#toggleHideSearch').evaluate(el=>el.click());
  await results.locator('.custom').waitFor();
  assert.equal(await gallery.locator('#gall_top_recom').isVisible(),false);
});
