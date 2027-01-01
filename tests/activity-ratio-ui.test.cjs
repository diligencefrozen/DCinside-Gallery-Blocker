const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

test('activity ratio syncs between popup, options, backups and a live board with cached writers', async t=>{
  const root = process.cwd();
  const context = await chromium.launchPersistentContext('', {
    executablePath:chromium.executablePath(), viewport:{width:400,height:600},
    args:['--disable-extensions-except='+root,'--load-extension='+root]
  });
  t.after(()=>context.close());
  context.setDefaultTimeout(8000);
  const errors=[];
  context.on('weberror',e=>errors.push(e.error().message));
  await context.route('https://**/*',r=>r.abort());
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const base='chrome-extension://'+new URL(worker.url()).host+'/src/ui/';
  const popup=await context.newPage();
  await popup.goto(base+'popup/popup.html');
  await popup.click('#popupTabManage');
  const field=(page,key)=>page.locator('[data-account-field="'+key+'"]');
  const synced=async (key,value)=>popup.waitForFunction(async ([key,value])=>
    (await chrome.storage.sync.get('dcbImageAccountRules')).dcbImageAccountRules?.[key]===value,[key,value]);
  const number=async (page,key,value)=>{
    await field(page,key).fill(String(value));
    await field(page,key).press('Tab');
    await synced(key,value);
  };
  assert.equal(await field(popup,'ratioRuleEnabled').isEnabled(),false);
  await field(popup,'enabled').evaluate(n=>n.click());
  await synced('enabled',true);
  await field(popup,'ratioRuleEnabled').check();
  await synced('ratioRuleEnabled',true);
  await popup.locator('[data-ratio-warning]').waitFor();
  assert.match(await popup.locator('[data-ratio-example]').innerText(),/80~120개/);
  await popup.locator('[name=activityMatchMode][value=any]').check();
  await synced('activityMatchMode','any');
  await field(popup,'holdWhileChecking').check();
  await synced('holdWhileChecking',true);
  await popup.locator('[data-ratio-warning]').waitFor({state:'hidden'});
  await number(popup,'ratioPosts',2);
  await number(popup,'ratioComments',5);
  await number(popup,'ratioTolerance',10);
  await number(popup,'ratioMinActivity',30);
  await field(popup,'ratioComments').fill('0');
  await field(popup,'ratioComments').press('Tab');
  assert.equal(await field(popup,'ratioComments').inputValue(),'5');
  const options=await context.newPage();
  await options.setViewportSize({width:1220,height:900});
  await options.goto(base+'options/options.html#settingsLowActivity');
  await options.locator('#ratioFields').waitFor();
  assert.ok(await field(options,'holdWhileChecking').isChecked());
  const rules=await options.evaluate(async()=>{
    const sync=await chrome.storage.sync.get('dcbImageAccountRules');
    return parseBackupPayload({version:8,storage:{sync,local:{}}}).sync.dcbImageAccountRules;
  });
  assert.deepEqual([rules.ratioRuleEnabled,rules.ratioPosts,rules.ratioComments,rules.ratioTolerance,
    rules.ratioMinActivity,rules.activityMatchMode],[true,2,5,10,30,'any']);
  for(const [page,width] of [[popup,400],[options,1220],[options,390]]){
    await page.setViewportSize({width,height:page===popup?600:900});
    assert.ok(await page.locator('[data-account-activity-settings]').evaluate(el=>
      [el,...el.querySelectorAll('.ratio-controls,#ratioFields')].every(n=>n.scrollWidth<=n.clientWidth+1)));
  }
  await options.evaluate(()=>chrome.storage.local.set({dcbImageAccountSignalCache:{
    fixtureuser:{posts:40,comments:100,checkedAt:Date.now()}
  }}));
  const board=await context.newPage();
  const writer='<span class="gall_writer" data-uid="fixtureuser">사용자</span>';
  await board.route('https://gall.dcinside.com/board/**',r=>r.fulfill({contentType:'text/html',
    body:'<!doctype html><html lang="ko"><meta charset="utf-8"><table class="gall_list"><tr id="post" class="ub-content"><td>'+writer+'</td></tr></table><ul class="cmt_list"><li id="comment"><div class="cmt_info">'+writer+'</div></li></ul></html>'}));
  await board.goto('https://gall.dcinside.com/board/view/?id=fixture&no=1');
  const hidden=(post,comment)=>board.waitForFunction(([p,c])=>
    (getComputedStyle(document.querySelector('#post')).display==='none')===p &&
    (getComputedStyle(document.querySelector('#comment')).display==='none')===c,[post,comment]);
  await hidden(true,true);
  await options.locator('[name=activityMatchMode][value=both]').check();
  await synced('activityMatchMode','both');
  await hidden(false,false);
  assert.ok(await popup.locator('[name=activityMatchMode][value=both]').isChecked());
  await field(options,'postRuleEnabled').uncheck();
  await field(options,'commentRuleEnabled').uncheck();
  await hidden(true,true);
  await field(options,'blockComments').uncheck();
  await hidden(true,false);
  await number(options,'ratioPosts',3);
  await hidden(false,false);
  assert.deepEqual(errors,[]);
});
