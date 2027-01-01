const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium, firefox} = require('playwright');

test('installed options enable folding on an open board and export the thresholds', async t => {
  const root = process.cwd();
  const context = await chromium.launchPersistentContext('', {
    executablePath:chromium.executablePath(),
    args:['--load-extension='+root,'--disable-extensions-except='+root]
  });
  t.after(()=>context.close());
  context.setDefaultTimeout(12000);
  const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const options=await context.newPage();
  await options.goto('chrome-extension://'+new URL(worker.url()).host+'/src/ui/options/options.html');
  await options.waitForFunction(()=>typeof exportSettings==='function');
  const page=await context.newPage();
  await page.route('**/*', route=>route.fulfill({contentType:'text/html',body:
    '<ul class="cmt_list">'+ '<li><div class="cmt_txtbox"><p class="usertxt">반복 내용</p></div></li>'.repeat(2)+'</ul>'}));
  await page.goto('https://gall.dcinside.com/board/view/?id=fixture&no=1');
  assert.equal(await options.locator('#repeatCommentsEnabled').isChecked(),false);
  await options.evaluate(()=>{
    const count=document.querySelector('#repeatCommentsCount');
    count.value='2';
    count.dispatchEvent(new Event('change'));
    document.querySelector('#repeatCommentsEnabled').click();
  });
  await page.locator('.dcb-repeat-toggle').waitFor();
  const download=options.waitForEvent('download');
  await options.evaluate(()=>exportSettings());
  const data=JSON.parse(await require('node:fs/promises').readFile(await (await download).path(),'utf8'));
  assert.equal(data.storage.sync.repeatCommentsCount,2);
  assert.equal(data.storage.sync.repeatCommentsEnabled,true);
  await options.locator('#repeatCommentsEnabled').evaluate(el=>el.click());
  await page.locator('.dcb-repeat-toggle').waitFor({state:'detached'});
});

for (const engine of [chromium, firefox]) {
  test(engine.name()+' repeat folding respects individual replies, hidden rows, incremental updates and disable', async t => {
    const browser = await engine.launch({executablePath:engine.executablePath()});
    t.after(()=>browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const native = id => '<li id="c'+id+'"><div class="cmt_txtbox"><p class="usertxt">같은 댓글입니다</p></div></li>';
    const row = '<div class="dcbpv-comment-item"><div class="dcbpv-comment-body">같은 댓글입니다</div></div>';
    const preview = id => '<div id="'+id+'"><div class="dcbpv-comment-list">'+row.repeat(3)+'</div></div>';
    await page.setContent('<ul class="cmt_list">'+native(1)+native(2)+native(3)+
      '<li><ul class="reply_list">'+native(4)+'</ul></li></ul>');
    await page.evaluate(()=>{
      const config = {};
      window.DCBRuntimeSettingsCache = {
        get(defaults, callback){callback({...defaults,...config})},
        onChanged:{addListener(fn){window.change = values => {Object.assign(config,values);fn(values,'sync')}}}
      };
      document.querySelector('#c3').hidden = true;
      document.querySelector('#c4').classList.add('deleted');
    });
    await page.addScriptTag({path:'src/content/cleaner/repeat-comments.js'});
    const count = selector => page.locator(selector+' .dcb-repeat-toggle').count();
    assert.equal(await count('body'),0);
    await page.evaluate(()=>change({repeatCommentsEnabled:true}));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
    await page.evaluate(markup=>document.documentElement.insertAdjacentHTML('beforeend',markup),
      preview('dcb-preview-lite')+preview('dcb-preview-overlay'));
    await page.locator('#dcb-preview-lite button').first().waitFor();
    assert.equal(await count('.cmt_list'),0);
    assert.equal(await count('#dcb-preview-lite'),2);
    assert.equal(await count('#dcb-preview-overlay'),2);
    await page.evaluate(html=>document.querySelector('#dcb-preview-lite .dcbpv-comment-list').insertAdjacentHTML('beforeend',html),row);
    await page.locator('#dcb-preview-lite button').nth(2).waitFor();
    await page.evaluate(()=>document.querySelector('#c4').classList.remove('deleted'));
    await page.locator('#c4 button').waitFor();
    assert.equal(await count('.cmt_list'),2);
    assert.equal(await page.locator('#c4 p').isVisible(),false);
    await page.locator('#c4 button').press('Enter');
    assert.equal(await page.locator('#c4 p').isVisible(),true);
    await page.evaluate(()=>document.querySelector('#c3').hidden=false);
    await page.locator('#c3 button').waitFor();
    assert.equal(await page.locator('#c4 p').isVisible(),true);
    await page.evaluate(()=>change({repeatCommentsCount:5}));
    await page.locator('.dcb-repeat-toggle').first().waitFor({state:'detached'});
    await page.evaluate(()=>change({repeatCommentsCount:2,repeatCommentsLength:50}));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
    assert.equal(await count('html'),0);
    await page.evaluate(()=>change({repeatCommentsLength:1}));
    await page.locator('#c2 button').waitFor();
    await page.evaluate(()=>change({repeatCommentsEnabled:false}));
    assert.equal(await count('html'),0);
    assert.equal(await page.locator('.dcb-repeat-folded').count(),0);
    assert.deepEqual(await page.locator('.cmt_list li[id]').evaluateAll(nodes=>nodes.map(n=>n.id)),['c1','c2','c3','c4']);
  });
}
