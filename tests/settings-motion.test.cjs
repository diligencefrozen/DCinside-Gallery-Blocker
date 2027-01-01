const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

test('settings motion preserves smooth anchor navigation, live inputs and reduced motion', async t => {
  const root = process.cwd();
  const context = await chromium.launchPersistentContext('', {
    executablePath:chromium.executablePath(),
    args:['--load-extension='+root,'--disable-extensions-except='+root]
  });
  t.after(()=>context.close());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const page = await context.newPage();
  await page.route('https://**/*', route=>route.abort());
  page.setDefaultTimeout(10000);
  await page.goto('chrome-extension://'+new URL(worker.url()).host+'/src/ui/options/options.html');
  await page.locator('a[href="#settingsDisplay"]').first().click();
  await page.waitForFunction(()=>document.querySelector('#settingsDisplay').getAnimations().length);
  const delays = await page.evaluate(()=>{
    const card = document.querySelector('#settingsDisplay');
    const delays = card.getAnimations({subtree:true}).map(a=>a.effect.getTiming().delay);
    document.getElementById('compactListEnabled').click();
    return delays;
  });
  assert.ok(delays.includes(30) && Math.max(...delays)<=120);
  await page.waitForFunction(async()=> (await chrome.storage.sync.get('compactListEnabled')).compactListEnabled);
  const details = page.locator('#settingsAreas details').first();
  await details.evaluate(d=>d.querySelector('summary').click());
  await page.waitForFunction(()=>document.querySelector('#settingsAreas details').open);
  await details.evaluate(d=>d.querySelector('summary').click());
  await page.waitForFunction(()=>!document.querySelector('#settingsAreas details').open);
  await page.locator('#settingsMotion').evaluate(el=>el.click());
  await page.waitForFunction(()=>document.documentElement.classList.contains('dcb-no-motion'));
  await page.reload();
  await page.waitForFunction(()=>!document.querySelector('#settingsMotion').checked);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('#settingsMotion').evaluate(el=>el.click());
  await page.locator('a[href="#settingsDisplay"]').first().click();
  assert.ok(await page.evaluate(()=>document.documentElement.classList.contains('dcb-no-motion') &&
    !document.querySelector('#settingsDisplay').getAnimations({subtree:true}).length));
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>!document.documentElement.classList.contains('dcb-no-motion'));
});
