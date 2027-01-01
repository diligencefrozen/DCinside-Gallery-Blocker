const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium,firefox} = require('playwright');

const days = [
  ['01-01','2027','optionKeywordInput'],
  ['02-07','설날','writeTemplate'],
  ['03-01','3·1절','screenFocus'],
  ['05-05','어린이날','previewSplit'],
  ['08-15','광복절','screenText'],
  ['09-15','추석','previewContinuous'],
  ['10-09','한글날','writeCount'],
  ['10-31','할로윈','screenImages'],
  ['12-25','크리스마스','refreshKeywords']
];

test('Firefox renders the annual greeting on a narrow screen and supports the offline lunar fallback', async t=>{
  const browser=await firefox.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:340,height:490}});
  await page.route('https://holiday.test/**',route=>route.request().url().endsWith('.svg')
    ? route.fulfill({path:'src/ui/shared/holiday-shield.svg',contentType:'image/svg+xml'})
    : route.fulfill({contentType:'text/html',body:'<html class="ice"><body></body></html>'}));
  await page.goto('https://holiday.test/options/');
  for (const file of ['ice','holidays']) await page.addStyleTag({path:'src/ui/shared/'+file+'.css'});
  for (const file of ['../../shared/block-stats-history','holiday-calendar','holidays','holiday-motion','holiday-scene']) {
    await page.addScriptTag({path:'src/ui/shared/'+file+'.js'});
  }
  const results=await page.evaluate(()=>{
    const settings={settingsMotion:true,holidayEnabled:true,holidayMotion:true};
    DCBHolidayScene.show('새해',2037,settings);
    return [new Date(2037,1,15),new Date(2037,8,24)].map(d=>DCBHolidays.current(d,settings)?.name);
  });
  assert.deepEqual(results,['설날','추석']);
  assert.equal(await page.locator('#holidayScene .occasion').textContent(),'2037');
  await page.locator('#holidayScene img').evaluate(img=>img.decode());
  await page.locator('#holidayScene .restart').click();
  assert.equal(await page.locator('#holidayScene #holidayMotionLayer').count(),1);
  await page.keyboard.press('Escape');
  await page.locator('#holidayScene').waitFor({state:'detached'});
});

async function installed(t) {
  const root=process.cwd();
  const context=await chromium.launchPersistentContext('',{
    executablePath:chromium.executablePath(),viewport:{width:400,height:560},
    args:['--load-extension='+root,'--disable-extensions-except='+root]
  });
  t.after(()=>context.close());
  context.setDefaultTimeout(10000);
  await context.route('https://**/*',r=>r.abort());
  const errors=[];
  context.on('weberror',e=>errors.push(e.error().message));
  t.after(()=>assert.deepEqual(errors,[]));
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const base='chrome-extension://'+new URL(worker.url()).host+'/src/ui/';
  const page=await context.newPage();
  return {context,page,popup:base+'popup/popup.html',options:base+'options/options.html'};
}

test('all nine local dates show a full-window greeting once and the popup shortcut opens the exact setting', async t=>{
  const {page,popup,options,context}=await installed(t);
  const scene=page.locator('#holidayScene[open]');
  const date=md=>new Date('2027-'+md+'T12:00:00');
  await context.clock.setFixedTime(date('01-01'));
  for (const [md,title,target] of days) {
    await context.clock.setFixedTime(date(md));
    await page.goto(popup);
    await scene.waitFor();
    assert.equal(await scene.locator('.occasion').textContent(),title);
    assert.deepEqual(await scene.boundingBox(),{x:0,y:0,width:400,height:560});
    await scene.locator('img').evaluate(img=>img.decode());
    assert.ok(await scene.evaluate(el=>el.matches(':modal') && el.scrollWidth<=innerWidth && el.scrollHeight<=innerHeight),title);
    if (md==='01-01') {
      await scene.locator('.restart').click();
      assert.equal(await page.locator('#holidayMotionLayer').count(),1);
      const opened=context.waitForEvent('page');
      await scene.locator('.destination').click();
      const next=await opened;
      await next.waitForFunction(()=>document.activeElement?.id==='enableKeywordHere');
      assert.equal(next.url(),options+'#find-'+target);
      assert.equal(await next.locator('#holidayScene').count(),0);
      await next.close();
    } else if (md==='03-01') {
      await page.keyboard.press('Escape');
    } else {
      await scene.locator('.dismiss').click();
    }
    await scene.waitFor({state:'detached'});
    assert.equal(await page.locator('#holidayLink').getAttribute('href'),'../options/options.html#settingsHolidays');
    await page.locator('#holidayReplay').waitFor();
    if (md==='12-25') {
      await page.locator('#holidayMotionLayer').waitFor();
      await page.locator('#holidayReplay').click();
      await page.locator('#holidayMotionLayer').waitFor({state:'detached'});
    }
  }
});

test('the same installed profile celebrates each new year once, including after the bundled calendar',async t=>{
  const {page,popup,options,context}=await installed(t);
  for (const year of [2028,2029,2030,2037]) {
    await context.clock.setFixedTime(new Date(year,0,1,12));
    await page.goto(year%2 ? options : popup);
    await page.locator('#holidayScene[open]').waitFor();
    assert.equal(await page.locator('.occasion').textContent(),String(year));
    assert.match(await page.locator('#holidaySummary').textContent(),new RegExp((year-1)+'년'));
    await page.locator('#holidayScene .dismiss').click();
    await page.goto(year%2 ? popup : options);
    await page.locator('#holidayTitle').waitFor();
    await page.evaluate(()=>navigator.locks.request('dcb-holiday-autoplay',()=>{}));
    assert.equal(await page.locator('#holidayScene').count(),0);
  }
});

test('options opens first, previews all destinations, and never consumes a future greeting', async t=>{
  const {page,popup,options,context}=await installed(t);
  const scene=page.locator('#holidayScene[open]');
  await context.clock.setFixedTime(new Date(2027,1,7,12));
  await page.setViewportSize({width:1152,height:740});
  await page.goto(options);
  await scene.waitFor();
  assert.deepEqual(await scene.boundingBox(),{x:0,y:0,width:1152,height:740});
  await scene.locator('.dismiss').click();
  await page.goto(popup);
  await page.locator('#holidayTitle').waitFor();
  await page.evaluate(()=>navigator.locks.request('dcb-holiday-autoplay',()=>{}));
  assert.equal(await scene.count(),0);
  await page.goto(options+'#settingsHolidays');
  await page.locator('#holidayDemo').evaluate(el=>el.closest('details').open=true);
  for (const [index,[,title,target]] of days.entries()) {
    await page.selectOption('#holidayDemo',{index});
    await page.click('#holidayScenePreview');
    await scene.waitFor();
    assert.equal(await scene.locator('.occasion').textContent(),title);
    await scene.locator('.destination').click();
    const field=page.locator('#'+target);
    assert.ok(await field.evaluate(el=>{
      const row=el.closest('.setting-row')||el;
      const focused=el.disabled ? document.getElementById('enableKeywordHere') : el;
      return (focused===document.activeElement||row===document.activeElement) &&
        row.getBoundingClientRect().height>0 && !el.closest('details:not([open])');
    }),target);
  }
  assert.deepEqual(await page.evaluate(async()=>Object.keys((await chrome.storage.local.get('dcbHolidaySeen')).dcbHolidaySeen)),['scene:2027-02-07']);
  await context.clock.setFixedTime(new Date(2027,9,31,12));
  await page.goto(options);
  await scene.waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await scene.waitFor({state:'detached'});
  assert.ok(await page.locator('#holidayScenePreview').isDisabled());
  assert.equal(await page.locator('#holidayMotionLayer').count(),0);
});
