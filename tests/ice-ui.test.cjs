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