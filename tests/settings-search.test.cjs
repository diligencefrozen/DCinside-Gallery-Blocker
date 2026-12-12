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
  await field.press('Escape');
  assert.equal(await field.inputValue(),'');
  await field.fill('<img onerror=alert(1)>');
  assert.equal(await options.locator('.settings-search img,.settings-search button').count(),0);
  assert.ok(await options.locator('.settings-search [role=status]').isVisible());
});
