const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

test('popup home fits above the original footer and saves custom quick switches', async t => {
  const root = process.cwd();
  const context = await chromium.launchPersistentContext('', {
    executablePath: chromium.executablePath(),
    args: ['--disable-extensions-except='+root, '--load-extension='+root],
    viewport: { width: 400, height: 600 }
  });
  t.after(() => context.close());
  context.setDefaultTimeout(9000);
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  await context.route('https://**/*', route => route.abort());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const origin = 'chrome-extension://' + new URL(worker.url()).host;
  const popup = await context.newPage();
  await popup.goto(origin + '/src/ui/popup/popup.html');
  await popup.locator('#blockStatsVersion').waitFor();
  await popup.waitForFunction(() => !document.querySelector('#blockCurrentGalleryStatus').textContent);
  const footer = popup.locator('.popup-footer');
  const rect = await footer.boundingBox();
  assert.equal(rect.y+rect.height, 560);
  assert.equal(await footer.locator('strong').textContent(), '💝 개발자 후원하기');
  assert.equal(await footer.locator('a').textContent(), '커피 한 잔으로 응원하기 ↗');
  assert.equal(await footer.locator('a').getAttribute('href'), 'https://toon.at/donate/dcb0617');
  const card = await footer.locator('.donation-card').evaluate(node => {
    const css = getComputedStyle(node);
    return [css.borderRadius, css.backgroundImage];
  });
  assert.equal(card[0], '14px');
  assert.match(card[1], /rgba\(15, 23, 42, 0\.98\)/);
  const tiles = popup.locator('#quickSlots .row');
  const order = () => tiles.evaluateAll(nodes => nodes.map(row => {
    const el = row.querySelector('input,select');
    return el.id || el.dataset.mirror;
  }));
  const defaults = ['userBlockEnabled','userBlockHoverHintEnabled','userBlockTriggerMode',
    'userBlockReplyMode','keywordBlockEnabled','keywordHideEnabled'];
  assert.deepEqual(await order(), defaults);
  const first = await tiles.first().boundingBox();
  const second = await tiles.nth(1).boundingBox();
  const last = await tiles.last().boundingBox();
  const stats = await popup.locator('.block-summary-details').boundingBox();
  assert.ok(first.y === second.y && first.x < second.x && last.y > first.y);
  assert.ok(stats.y > last.y && stats.y+stats.height <= rect.y);
  const hoverTile = x => tiles.first().hover({position:{x,y:12}});
  await hoverTile(22);
  await popup.waitForFunction(() => document.querySelector('#quickSlots .ice-glint'));
  const reflection = () => tiles.first().evaluate(el=>getComputedStyle(el,'::after').backgroundImage);
  const left = await reflection();
  assert.match(left,/radial-gradient/);
  await hoverTile(100);
  await popup.waitForFunction(() => parseFloat(document.querySelector('#quickSlots .row').style.getPropertyValue('--gx'))>90);
  assert.notEqual(await reflection(),left);
  assert.equal(await tiles.first().evaluate(el=>getComputedStyle(el,'::after').pointerEvents),'none');
  await popup.waitForFunction(()=>getComputedStyle(document.querySelector('.ice-quick'),'::after').opacity==='1');
  await popup.emulateMedia({reducedMotion:'reduce'});
  await popup.waitForFunction(()=>!document.querySelector('.lit,.ice-glint'));
  await hoverTile(44);
  assert.equal(await popup.locator('.lit,.ice-glint').count(),0);
  await popup.emulateMedia({reducedMotion:'no-preference'});
  await popup.setViewportSize({width:400,height:640});
  const full = await footer.boundingBox();
  assert.equal(full.y+full.height, 600);
  const fullStats = await popup.locator('.block-summary-details').boundingBox();
  assert.ok(fullStats.y+fullStats.height <= full.y);
  await popup.setViewportSize({width:400,height:600});
  await popup.locator('#userBlockTriggerMode').selectOption('contextMenu');
  await popup.waitForFunction(() => document.querySelector('#userBlockHoverHintEnabled').disabled);
  await popup.locator('#userBlockTriggerMode').selectOption('instant');
  await popup.locator('#userBlockReplyMode').selectOption('hide');
  await popup.waitForFunction(async () => (await chrome.storage.sync.get('userBlockReplyMode')).userBlockReplyMode === 'hide');
  await popup.click('#editQuick');
  const choose = id => popup.locator('#quickChoices input[value="'+id+'"]').click();
  const choices = popup.locator('#quickChoices');
  const bottom = await choices.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop});
  await choose('contentCenteringEnabled');
  assert.equal(await choices.evaluate(el=>el.scrollTop),bottom);
  await choose('contentCenteringEnabled');
  assert.equal(await choices.evaluate(el=>el.scrollTop),bottom);
  await choose('keywordHideEnabled');
  await choose('hideImgComment');
  await popup.getByRole('button',{name:'이미지 댓글 숨기기 위로'}).click();
  await popup.click('#saveQuick');
  const custom = [...defaults.slice(0,4),'hideImgComment','keywordBlockEnabled'];
  assert.deepEqual(await order(),custom);
  assert.equal(await popup.locator('.quick-toggle-grid #keywordHideEnabled').count(),1);
  await popup.reload();
  await popup.waitForSelector('[data-mirror=hideImgComment]',{state:'attached'});
  assert.deepEqual(await order(),custom);
  await popup.click('#editQuick');
  await popup.click('#resetQuick');
  await popup.keyboard.press('Escape');
  assert.deepEqual(await order(),custom);
  await popup.click('#editQuick');
  await popup.click('#resetQuick');
  const ids = await popup.locator('#quickChoices input:not(:checked)').evaluateAll(nodes=>nodes.map(n=>n.value));
  assert.equal(ids.length,17);
  for (const id of ids) await choose(id);
  await popup.click('#saveQuick');
  for (const id of ids) {
    const tile = popup.locator('[data-mirror="'+id+'"]');
    const want = !await tile.isChecked();
    await tile.press('Space');
    const key = id === 'toggle' ? 'galleryBlockEnabled' : id;
    await popup.waitForFunction(async ({id,key,want}) => document.getElementById(id).checked === want &&
      (await chrome.storage.sync.get(key))[key] === want, {id,key,want});
    await popup.locator('#'+id).evaluate(el => el.click());
    await popup.waitForFunction(({id,want}) =>
      document.querySelector('[data-mirror="'+id+'"]').checked !== want, {id,want});
  }
  await popup.evaluate(() => chrome.storage.sync.set({settingsMotion:false, hideImgComment:true}));
  await popup.waitForFunction(() => document.documentElement.classList.contains('dcb-no-motion') &&
    document.querySelector('[data-mirror=hideImgComment]').checked);
  await popup.locator('.block-summary-details summary').click();
  await popup.locator('.block-history').waitFor();
  assert.deepEqual(await footer.boundingBox(), rect);

  for (const tab of ['Manage','Display','Quick']) {
    await popup.locator('#popupTab'+tab).click();
    const layout = await popup.evaluate(() => {
      const main = document.querySelector('.popup-main');
      const toolbar = document.querySelector('.popup-toolbar').getBoundingClientRect();
      const panel = document.querySelector('.popup-tab-panel:not([hidden])');
      const tabs = [...document.querySelectorAll('.popup-tab')].map(node=>node.getBoundingClientRect());
      return {
        equal: tabs.every(t=>Math.abs(t.width-tabs[0].width)<1 && t.height===tabs[0].height),
        gap: panel.getBoundingClientRect().top-toolbar.bottom,
        overflow: main.scrollWidth-main.clientWidth,
        glass: [...panel.querySelectorAll(':scope > section')].every(el=>getComputedStyle(el).boxShadow!=='none')
      };
    });
    assert.ok(layout.equal && layout.glass && layout.overflow===0 && layout.gap>=0 && layout.gap<18, JSON.stringify(layout));
    await popup.locator('.popup-main').evaluate(el=>el.scrollTop=el.scrollHeight);
    assert.deepEqual(await footer.boundingBox(), rect);
  }
  await popup.locator('#popupBackToTop').click();
  await popup.waitForFunction(()=>!document.querySelector('.popup-main').scrollTop);

  const options = await context.newPage();
  await options.setViewportSize({width:736,height:860});
  await options.goto(origin + '/src/ui/options/options.html');
  await options.keyboard.press('/');
  assert.ok(await options.locator('.settings-search input').evaluate(el => el === document.activeElement));
  await options.keyboard.type('a/b');
  assert.equal(await options.locator('.settings-search input').inputValue(), 'a/b');
  await options.keyboard.press('Escape');
  for (const width of [736,390]) {
    await options.setViewportSize({width,height:860});
    assert.ok(await options.locator('#settingsIntro').evaluate(node =>
      node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().right <= innerWidth));
    assert.equal(await options.locator('.settings-nav-toggle').isVisible(), width === 390);
  }
  assert.deepEqual(errors, []);
});

test('keyword entry shows inactive modes, preserves duplicates and restores the popup tab position', async t => {
  const root = process.cwd();
  const context = await chromium.launchPersistentContext('', {
    executablePath:chromium.executablePath(),
    args:['--disable-extensions-except='+root,'--load-extension='+root],
    viewport:{width:400,height:600}
  });
  t.after(()=>context.close());
  context.setDefaultTimeout(8000);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const origin = 'chrome-extension://' + new URL(worker.url()).host;
  const popup = await context.newPage();
  const errors = [];
  context.on('weberror',event=>errors.push(event.error().message));
  await context.route(/^https?:/,route=>route.request().url().startsWith('https://gall.dcinside.com/board/lists/')
    ? route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><table class="gall_list"><tr class="ub-content" id="post"><td class="gall_tit"><a href="/board/view/?id=fixture&no=1">공원 산책</a></td></tr></table>'})
    : route.abort());
  await popup.goto(origin+'/src/ui/popup/popup.html');
  await popup.locator('#blockStatsVersion').waitFor();
  await popup.evaluate(()=>chrome.storage.sync.set({keywordBlockEnabled:false,keywordHideEnabled:false}));
  await popup.click('#popupTabQuick');
  const hide=popup.locator('#hideKeywordInput');
  await popup.locator('#enableHideKeywordHere').waitFor();
  await hide.fill('사과');
  await hide.press('Enter');
  await popup.waitForFunction(async()=> (await chrome.storage.sync.get('hiddenKeywords')).hiddenKeywords?.includes('사과'));
  assert.equal(await popup.locator('#keywordHideEnabled').isChecked(),false);
  await popup.click('#enableHideKeywordHere');
  assert.ok(await popup.locator('#keywordHideEnabled').isChecked());
  await hide.fill('사과');
  await hide.press('Enter');
  assert.match(await popup.locator('#hideKeywordStatus').textContent(),/이미 등록/);
  assert.equal(await hide.inputValue(),'사과');
  assert.equal(await popup.locator('#hideKeywordList code').count(),1);
  const input=popup.locator('#keywordInput');
  await popup.click('#enableKeywordHere');
  await input.fill('산책');
  await input.press('Enter');
  await popup.waitForFunction(()=>document.querySelector('#keywordStatus').textContent.includes('저장했습니다'));
  const gallery=await context.newPage();
  await gallery.goto('https://gall.dcinside.com/board/lists/?id=fixture');
  await gallery.locator('#post[data-dcb-list-keyword="산책"]').waitFor({state:'attached'});
  await popup.bringToFront();
  await input.fill(' 산책 ');
  await input.press('Enter');
  assert.match(await popup.locator('#keywordStatus').textContent(),/이미 등록/);
  assert.equal(await popup.locator('#keywordList code').count(),1);
  const scroll=()=>popup.locator('.popup-main').evaluate(el=>el.scrollTop);
  const top=await scroll();
  // A locator click would scroll the sticky toolbar into the middle first.
  for (const tab of ['Manage','Quick']) {
    const box=await popup.locator('#popupTab'+tab).boundingBox();
    await popup.mouse.click(box.x+box.width/2,box.y+box.height/2);
    await popup.locator('#popupPanel'+tab).waitFor();
  }
  await popup.waitForFunction(()=>!document.querySelector('#popupPanelQuick').getAnimations().length);
  assert.equal(await scroll(),top);
  assert.equal(await input.inputValue(),' 산책 ');
  await popup.locator('#keywordList button').click();
  await gallery.locator('#post:not([data-dcb-list-keyword]) a').waitFor();
  // Reject the message and its storage fallback in this temporary popup only.
  await popup.evaluate(()=>{
    const send=chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage=(msg,cb)=>msg.type==='dcb.keywordSettings.patch' ? cb({ok:false}) : send(msg,cb);
    chrome.storage.sync.set=(_patch,cb)=>{
      Object.defineProperty(chrome.runtime,'lastError',{configurable:true,value:{message:'test quota'}});
      try { cb(); } finally { delete chrome.runtime.lastError; }
    };
  });
  for (const [field,list,status] of [[input,'keywordList','keywordStatus'],[hide,'hideKeywordList','hideKeywordStatus']]) {
    await field.fill('용량초과');
    await field.press('Enter');
    await popup.waitForFunction(([list,status])=>
      document.getElementById(status).textContent.includes('다시 시도') &&
      !document.getElementById(list).textContent.includes('용량초과'),[list,status]);
  }
  assert.equal(await popup.locator('#hideKeywordList code').innerText(),'사과');
  assert.deepEqual(errors,[]);
});
