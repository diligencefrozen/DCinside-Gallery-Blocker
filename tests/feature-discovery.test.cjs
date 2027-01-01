const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

test('new feature shortcuts open the real settings and stay in sync', async t => {
  const root = process.cwd();
  const context = await chromium.launchPersistentContext('', {
    executablePath: chromium.executablePath(),
    args: ['--load-extension='+root, '--disable-extensions-except='+root]
  });
  t.after(() => context.close());
  context.setDefaultTimeout(10000);
  await context.route('https://**/*', route => route.abort());
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const base = 'chrome-extension://' + new URL(worker.url()).host + '/src/ui/';
  const popup = await context.newPage();
  await popup.goto(base+'popup/popup.html');
  const opened = context.waitForEvent('page');
  await popup.getByRole('link', {name:'새 기능 둘러보기'}).click();
  const page = await opened;
  await page.waitForURL(base+'options/options.html#discover');
  await page.locator('#discoverIndex').waitFor();
  const quick = id => page.locator('[data-quick="'+id+'"]');
  const ids = ['previewSplit', 'commentTools', 'boardSearch', 'writeDrafts'];
  for (const id of ids) assert.equal(await quick(id).isChecked(), false);
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('[data-jump]')]
    .every(el => document.getElementById(el.dataset.jump))));

  for (const id of ids) {
    await page.locator('[data-quick="'+id+'"] + .slider').click();
    await page.waitForFunction(async id => document.getElementById(id).checked &&
      (await chrome.storage.sync.get(id))[id] === true, id);
  }
  assert.match(await page.locator('#previewSplitHint').innerText(), /우클릭/);
  assert.match(await page.locator('#writeDraftsHint').innerText(), /임시 글 관리/);
  await page.reload();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-quick]')].every(el => el.checked));
  await page.locator('[data-jump=previewSplit]').click();
  await page.waitForFunction(() => document.activeElement.id === 'previewSplit' &&
    document.activeElement.closest('details').open);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !document.querySelector('[data-quick=previewSplit]').checked);
  await page.evaluate(() => chrome.storage.sync.set({previewEnabled:false, boardSearch:false}));
  await page.locator('#discoverPreview').waitFor();
  assert.ok(await quick('commentTools').isDisabled());
  assert.ok(await quick('previewSplit').isDisabled());
  assert.equal(await quick('boardSearch').isChecked(), false);
  await page.locator('#discoverPreview').click();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'previewEnabled');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => !document.querySelector('[data-quick=commentTools]').disabled);

  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:390,height:844});
  await page.locator('#discoverMore').click();
  assert.equal(await page.locator('#discoverIndex').isVisible(), false);
  const search = page.getByRole('searchbox',{name:'설정 검색'});
  await search.fill('새 기능');
  await search.press('Enter');
  assert.ok(await page.locator('#discoverIndex').isVisible());
  assert.ok(await page.locator('#discover').evaluate(el => el.scrollWidth <= el.clientWidth &&
    el.getBoundingClientRect().right <= innerWidth));
  await page.locator('[data-jump=historyDays]').click();
  assert.ok(await page.locator('#historyDays').isVisible());
  assert.equal(await page.evaluate(() => document.activeElement.id), 'historyDays');
  await search.fill('분할 미리보기');
  await search.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'previewSplit');
  assert.deepEqual(errors, []);
});
