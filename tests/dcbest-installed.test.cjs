const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

test('installed Best filter keeps access rules independent and round-trips settings through backup', async t => {
  const root = path.resolve(__dirname, '..');
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'dcb-best-test-'));
  const launch = () => chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true, reducedMotion: 'reduce',
    args: ['--disable-extensions-except=' + root, '--load-extension=' + root]
  });
  let context = await launch();
  t.after(async () => { await context.close(); await fs.rm(profile, { recursive: true, force: true }); });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const origin = 'chrome-extension://' + new URL(worker.url()).hostname;
  const options = await context.newPage();
  await options.goto(origin + '/src/ui/options/options.html#dcbestList');
  await options.waitForFunction(async () => (await chrome.storage.sync.get('dcbestFilterEnabled')).dcbestFilterEnabled === false);
  const errors = [];
  options.on('pageerror', e => errors.push(e.message));
  const get = keys => options.evaluate(keys => chrome.storage.sync.get(keys), keys);
  const fields = ['dcbestFilterEnabled','dcbestBlockedIds','userBlockReplyMode'];
  assert.deepEqual(await get(fields), { dcbestFilterEnabled:false, dcbestBlockedIds:[], userBlockReplyMode:'show' });
  await options.evaluate(() => chrome.storage.sync.set({ builtinDcbestBlockEnabled:false, galleryBlockEnabled:false, blockedIds:['legacy'], blockedKeywords:['fixture-original'] }));
  await options.evaluate(() => chrome.storage.local.set({
    dcbReadPosts:{ 'gallery:fixture:92':12345 },
    userMemos:{'uid:fixtureuser':{uid:'fixtureuser',memo:'Fixture memo',color:'#336699'}},
    dcbDcbestSourceCacheV1:{ 51:{gid:'fixture_a',at:Date.now()} },
    dcbDcbestSourceAliasCacheV1:{ '합성 갤러리':{gid:'fixture_a',at:Date.now()} }
  }));
  await options.reload();
  const input = options.locator('#dcbestInput');
  for (const [value, feedback] of [
    ['https://example.invalid/board/?id=a','갤러리 주소 또는 ID를 확인해 주세요.'],
    ['https://gall.dcinside.com/mini/board/lists/?id=FIXTURE_A','실베 차단 목록에 추가했어요.'],
    ['fixture_a','이미 차단한 갤러리예요.']
  ]) {
    await input.fill(value); await input.press('Enter');
    await options.getByText(feedback, { exact:true }).waitFor();
  }
  assert.equal(await options.locator('#dcbestFilterEnabled').isChecked(), false);
  await options.getByRole('button',{name:'합성 갤러리 (fixture_a) 해제',exact:true}).waitFor();
  const popup = await context.newPage();
  await popup.setViewportSize({ width:400,height:600 });
  await popup.goto(origin + '/src/ui/popup/popup.html');
  assert.equal(await popup.locator('#dcbestManage').textContent(),'실베 차단 목록 (1)');
  const opened = context.waitForEvent('page');
  await popup.locator('#dcbestManage').click();
  const manager = await opened;
  await manager.waitForURL(/options\.html#dcbestList$/);
  await manager.waitForFunction(() => {
    const input = document.getElementById('dcbestInput');
    return document.activeElement === input && input.getBoundingClientRect().bottom <= innerHeight
      && document.getElementById('dcbestListTitle').getBoundingClientRect().top >= 0;
  });
  await manager.close();

  await options.evaluate(() => chrome.storage.sync.set({removeSelectors:['.user-choice'],hideMainEnabled:true}));
  const main = await context.newPage();
  await main.route('https://www.dcinside.com/', route => route.fulfill({contentType:'text/html',body:
    '<section id="rtb10" aria-label="실시간 베스트"><button>다음 쪽</button></section><section id="other">Other</section>'}));
  await main.goto('https://www.dcinside.com/');
  await main.locator('#rtb10').waitFor();
  await options.locator('#addRecSel').click();
  await main.locator('#rtb10').waitFor({state:'hidden'});
  assert.equal(await main.locator('#rtb10').count(),1,'preserve original content for instant restoration');
  assert.ok(await main.locator('#other').isVisible());
  const {removeSelectors} = await get('removeSelectors');
  assert.ok(removeSelectors.includes('.user-choice') && removeSelectors.includes('section#rtb10'));
  await options.locator('#mainAreaChoices').getByRole('checkbox',{name:'실시간 베스트',exact:true}).uncheck();
  await main.locator('#rtb10 button').waitFor();
  await main.close();

  const detail = await context.newPage();
  const detailUrl = 'https://gall.dcinside.com/board/view/?id=dcbest&no=72';
  await detail.route('**/*', route => route.fulfill({contentType:'text/html; charset=utf-8',body:
    '<div class="gallview_head"><h3 class="title_subject">합성 실베 게시글</h3></div><div class="write_div"><p>게시글 본문</p><a href="/mgallery/board/view/?id=fixture_detail&no=1">[원본 보기]</a></div>'}));
  await detail.goto(detailUrl);
  const register = detail.getByRole('button',{name:'fixture_detail · 실베 필터에 등록',exact:true});
  await register.waitFor();
  if (process.env.DCB_UI_SCREENSHOTS) {
    await fs.mkdir(process.env.DCB_UI_SCREENSHOTS,{recursive:true});
    await detail.locator('.write_div').screenshot({path:path.join(process.env.DCB_UI_SCREENSHOTS,'best-page-register.png')});
  }
  await register.focus(); await detail.keyboard.press('Enter');
  await detail.getByRole('status').filter({hasText:'실베 필터를 켜면 적용돼요.'}).waitFor();
  assert.equal(detail.url(),detailUrl);
  assert.equal((await get(fields)).dcbestFilterEnabled,false);
  assert.deepEqual((await get(fields)).dcbestBlockedIds,['fixture_a','fixture_detail']);
  await detail.reload();
  assert.equal(await detail.getByRole('button',{name:'fixture_detail · 실베 필터에 등록됨',exact:true}).isDisabled(),true);
  await options.getByRole('button',{name:'fixture_detail 해제',exact:true}).click();
  await register.waitFor();
  await detail.close();
  const cold = await context.newPage();
  const listUrl = 'https://gall.dcinside.com/board/lists/?id=dcbest';
  const postUrl = 'https://gall.dcinside.com/board/view/?id=dcbest&no=98';
  await cold.route(listUrl, route => route.fulfill({contentType:'text/html; charset=utf-8',body:
    '<table><tr><td class="gall_tit"><a href="' + postUrl + '">처음 보는 실베 글</a></td></tr></table>'}));
  // Substitute only the synthetic article response in the extension worker.
  await worker.evaluate(url => {
    const originalFetch = globalThis.fetch;
    globalThis.coldFetches = 0;
    globalThis.fetch = (...args) => {
      if (String(args[0]) !== url) return originalFetch(...args);
      globalThis.coldFetches++;
      return Promise.resolve(new Response('<b>출처: 합성 갤러리 <a href="/board/view/?id=fixture_cold&amp;no=2">[원본 보기]</a></b>'));
    };
  },postUrl);
  await cold.goto(listUrl);
  await cold.getByRole('button',{name:'실베 필터에 등록',exact:true}).press('Enter');
  await cold.getByRole('status').filter({hasText:'fixture_cold'}).waitFor();
  assert.equal(cold.url(),listUrl);
  assert.deepEqual((await get(fields)).dcbestBlockedIds,['fixture_a','fixture_cold']);
  assert.equal(await worker.evaluate(() => globalThis.coldFetches),1);
  await options.getByRole('button',{name:'fixture_cold 해제',exact:true}).click();
  await cold.close();
  await options.locator('#dcbestFilterEnabled').evaluate(el => el.click());
  await options.locator('#userBlockReplyMode').selectOption('hide');
  await popup.waitForFunction(() => document.querySelector('#dcbestFilterEnabled').checked && document.querySelector('#userBlockReplyMode').value === 'hide');
  assert.deepEqual(await get('blockedIds'),{blockedIds:['legacy']});
  const best = await context.newPage();
  await context.route('https://gall.dcinside.com/**', route => route.fulfill({contentType:'text/html',body:
    '<table><tr class="ub-content" id="best"><td class="gall_tit"><a href="/board/view/?id=dcbest&no=51">Fixture title</a></td></tr></table>'}));
  await best.goto('https://gall.dcinside.com/board/lists/?id=dcbest');
  await best.waitForSelector('#best[data-dcb-dcbest-source-hidden]',{state:'attached'});
  const ordinary = await context.newPage();
  await ordinary.goto('https://gall.dcinside.com/board/lists/?id=fixture_a');
  assert.equal(await ordinary.locator('#best').isVisible(),true);
  assert.equal(await ordinary.locator('.dcb-best-register').count(),0);
  const rules = await worker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
  assert.ok(!JSON.stringify(rules).includes('fixture_a'));

  await options.evaluate(() => chrome.storage.sync.set({galleryBlockEnabled:true,builtinDcbestBlockEnabled:true}));
  await best.reload();
  await best.getByRole('dialog',{name:'차단된 갤러리입니다'}).waitFor();
  assert.deepEqual((await get(fields)).dcbestBlockedIds,['fixture_a']);
  await options.evaluate(() => chrome.storage.sync.set({galleryBlockEnabled:false,builtinDcbestBlockEnabled:false}));
  await best.reload();
  await best.waitForSelector('#best[data-dcb-dcbest-source-hidden]',{state:'attached'});

  const downloadPromise = options.waitForEvent('download');
  await options.locator('#exportBtn').click();
  const download = await downloadPromise;
  const backup = JSON.parse(await fs.readFile(await download.path(),'utf8'));
  assert.deepEqual(backup.storage.sync.dcbestBlockedIds,['fixture_a']);
  assert.equal(backup.storage.sync.userBlockReplyMode,'hide');
  assert.ok(!('dcbDcbestSourceCacheV1' in backup.storage.local));
  await options.getByRole('button',{name:'합성 갤러리 (fixture_a) 해제',exact:true}).click();
  await best.locator('#best').waitFor({state:'visible'});
  const fromRow = best.getByRole('button',{name:'fixture_a · 실베 필터에 등록',exact:true});
  await fromRow.click();
  await best.waitForSelector('#best[data-dcb-dcbest-source-hidden]',{state:'attached'});
  assert.deepEqual(await get('blockedIds'),{blockedIds:['legacy']});
  await options.getByRole('button',{name:'합성 갤러리 (fixture_a) 해제',exact:true}).click();
  await best.locator('#best').waitFor({state:'visible'});
  assert.equal(await input.evaluate(el => document.activeElement === el),true);
  async function restore(payload) {
    const feedback = options.waitForEvent('dialog').then(async dialog => { const message = dialog.message(); await dialog.accept(); return message; });
    await options.locator('#importFile').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(payload))});
    await options.locator('#backupReview [value=replace]').check();
    await options.locator('#applyBackup').click();
    assert.equal(await feedback,'백업을 불러왔습니다.');
  }
  await restore(backup);
  await best.waitForSelector('#best[data-dcb-dcbest-source-hidden]',{state:'attached'});
  await restore({version:8,storage:{sync:{blockedKeywords:['fixture-restored']},local:{}}});
  const expected = {dcbestFilterEnabled:true,dcbestBlockedIds:['fixture_a'],userBlockReplyMode:'hide'};
  assert.deepEqual(await get(fields),expected);
  assert.deepEqual(await get('blockedKeywords'),{blockedKeywords:['fixture-restored']});
  assert.deepEqual(errors,[]);
  if (process.env.DCB_UI_SCREENSHOTS) {
    await fs.mkdir(process.env.DCB_UI_SCREENSHOTS,{recursive:true});
    await options.locator('#dcbestList').screenshot({path:path.join(process.env.DCB_UI_SCREENSHOTS,'best-list.png')});
    await popup.locator('#dcbestManage').evaluate(el => {
      for (let node=el; node; node=node.parentElement) if (node.id && getComputedStyle(node).display==='none') {
        const tab=document.querySelector('[aria-controls="'+node.id+'"]'); tab?.click();
      }
      el.scrollIntoView({block:'center'});
    });
    await popup.screenshot({path:path.join(process.env.DCB_UI_SCREENSHOTS,'popup.png')});
  }
  await context.close();
  context = await launch();
  const reopened = await context.newPage();
  await reopened.goto(origin + '/src/ui/options/options.html#dcbestList');
  assert.deepEqual(await reopened.evaluate(keys => chrome.storage.sync.get(keys),fields),expected);
  assert.deepEqual(await reopened.evaluate(() => chrome.storage.sync.get('blockedIds')),{blockedIds:['legacy']});
  const local = await reopened.evaluate(() => chrome.storage.local.get(['dcbReadPosts','userMemos']));
  assert.equal(local.dcbReadPosts['gallery:fixture:92'],12345);
  assert.equal(local.userMemos['uid:fixtureuser'].memo,'Fixture memo');
});
