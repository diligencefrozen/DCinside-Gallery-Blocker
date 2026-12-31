const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

test('installed holiday popup counts down, plays once, replays and respects settings',async t=>{
  const root=process.cwd();
  const context=await chromium.launchPersistentContext('',{
    executablePath:chromium.executablePath(), viewport:{width:400,height:600},
    args:['--load-extension='+root,'--disable-extensions-except='+root]
  });
  t.after(()=>context.close());
  context.setDefaultTimeout(8000);
  await context.route('https://**/*',route=>route.abort());
  const errors=[];
  context.on('weberror',error=>errors.push(error.error().message));
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const origin='chrome-extension://'+new URL(worker.url()).host+'/src/ui/';
  const page=await context.newPage();
  const layer=page.locator('#holidayMotionLayer');
  await page.clock.setFixedTime(new Date(2026,11,31,23,59,59));
  await page.goto(origin+'popup/popup.html');
  await page.locator('#holidayBanner').waitFor();
  assert.match(await page.locator('#holidayTitle').textContent(),/새해까지 00:00:01/);
  assert.equal(await layer.count(),0);
  await page.evaluate(()=>chrome.storage.local.set({dcbBlockStatsHistory:{days:{'2026-12-29':2,'2026-12-31':31}}}));
  await page.clock.setFixedTime(new Date(2027,0,1));
  await layer.waitFor();
  assert.deepEqual(await layer.evaluate(c=>[c.clientWidth,c.clientHeight,getComputedStyle(c).pointerEvents]),[400,600,'none']);
  const pixels=()=>layer.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.filter((v,i)=>i%4===3&&v>0).length);
  await page.waitForTimeout(750);
  const first=await pixels();
  await page.waitForTimeout(180);
  assert.ok(first>100);
  assert.notEqual(await pixels(),first);
  await page.reload();
  await page.locator('#holidayReplay').waitFor();
  assert.match(await page.locator('#holidaySummary').textContent(),/2026년 33개/);
  assert.equal(await layer.count(),0);
  await page.click('#holidayReplay');
  await layer.waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await layer.waitFor({state:'detached'});
  assert.ok(await page.locator('#holidayReplay').isHidden());
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.clock.setFixedTime(new Date(2027,0,11));
  await page.reload();
  await page.locator('#holidayTitle').waitFor();
  assert.match(await page.locator('#holidayTitle').textContent(),/오늘은 일본 성인의 날입니다/);
  assert.ok(await page.locator('#holidayReplay').isHidden());
  assert.equal(await layer.count(),0);
  await page.clock.setFixedTime(new Date(2027,11,24,23,59,59));
  await page.reload();
  const snowButton=page.locator('#holidayReplay');
  await snowButton.waitFor();
  assert.equal(await snowButton.textContent(),'눈 미리보기');
  assert.equal(await layer.count(),0);
  await page.clock.setFixedTime(new Date(2027,11,25));
  await layer.waitFor();
  assert.equal(await snowButton.textContent(),'눈 멈추기');
  await page.waitForTimeout(5300);
  assert.ok(await pixels()>0);
  await page.reload();
  await layer.waitFor();
  await snowButton.click();
  await layer.waitFor({state:'detached'});
  await page.waitForFunction(async()=> (await chrome.storage.local.get('dcbSnowPausedOn')).dcbSnowPausedOn==='2027-12-25');
  await page.reload();
  await snowButton.waitFor();
  assert.equal(await snowButton.textContent(),'눈 다시 켜기');
  assert.equal(await layer.count(),0);
  await snowButton.click();
  await layer.waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await layer.waitFor({state:'detached'});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await layer.waitFor();
  await page.evaluate(()=>chrome.storage.sync.set({holidayMotion:false}));
  await layer.waitFor({state:'detached'});
  await page.setViewportSize({width:840,height:850});
  await page.goto(origin+'options/options.html#settingsHolidays');
  await page.locator('#holidayChart i').first().waitFor({state:'attached'});
  assert.ok(await page.locator('#holidayPreview').isDisabled());
  await page.locator('#holidayMotion').evaluate(e=>e.click());
  await page.waitForFunction(()=>!document.getElementById('holidayPreview').disabled);
  for(const value of ['blossom','moon','hangul','bats','taegeuk','balloons']){
    await page.evaluate(value=>{
      document.getElementById('holidayDemo').value=value;
      document.getElementById('holidayPreview').click();
    },value);
    await layer.waitFor();
    await page.waitForTimeout(200);
    assert.ok(await pixels()>0);
  }
  await page.locator('#holidayEnabled').evaluate(e=>e.click());
  await page.locator('#holidayBanner').waitFor({state:'hidden'});
  await page.selectOption('#holidayPeriod','rolling');
  assert.match(await page.locator('#holidayTotal').textContent(),/33개/);
  await page.setViewportSize({width:390,height:850});
  assert.ok(await page.locator('#settingsHolidays').evaluate(node=>node.scrollWidth<=node.clientWidth));
  // The background worker uses the real clock. Verify the durable totals use
  // the same de-duplicated delta even if a producer resends a snapshot.
  const stored=await page.evaluate(async now=>{
    const date=DCBBlockStatsHistory.dayKey(now);
    await chrome.storage.local.set({dcbBlockStatsHistory:{days:{[date]:4}}});
    const message={type:'dcb.stats.sync',pageId:'holiday-test',stats:{byCategory:{keywords:9}}};
    const replies=await Promise.all([chrome.runtime.sendMessage(message),chrome.runtime.sendMessage(message)]);
    const data=await chrome.storage.local.get(['dcbBlockStatsArchive','dcbBlockStatsHistory']);
    return {ok:replies.every(r=>r.ok),archive:data.dcbBlockStatsArchive,history:data.dcbBlockStatsHistory};
  },Date.now());
  assert.ok(stored.ok);
  assert.equal(Object.values(stored.archive.months).reduce((a,b)=>a+b,0),13);
  assert.deepEqual(stored.archive.days,stored.history.days);
  await page.evaluate(async data=>{
    data.days['2025-02-15']=27;
    data.months['2025-02']=40;
    await chrome.storage.local.set({dcbBlockStatsArchive:data});
  },stored.archive);
  await page.waitForFunction(()=>document.querySelector('#holidayPeriod option[value="2025"]'));
  assert.equal(await page.locator('#holidayPeriod').inputValue(),'rolling');
  await page.selectOption('#holidayPeriod','2025');
  assert.equal(await page.locator('#holidayTotal').textContent(),'40개 차단');
  assert.match(await page.locator('#holidayPeak').textContent(),/2025-02-15/);
  await page.reload();
  await page.selectOption('#holidayPeriod','2025');
  assert.equal(await page.locator('#holidayTotal').textContent(),'40개 차단');
  assert.deepEqual(errors,[]);
});
