const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium, firefox} = require('playwright');

for (const engine of [chromium,firefox]) {
  test(engine.name()+' refresh keeps live rows, adjusts quiet intervals and respects independent pauses',async t=>{
    const browser = await engine.launch({executablePath:engine.executablePath()});
    t.after(()=>browser.close());
    const page = await browser.newPage();
    const url = 'https://gall.dcinside.com/mini/board/lists/?id=fixture&search_head=12';
    const row = (id, count=0) => '<tr class="ub-content"><td class="gall_num">'+id+'</td>'+
      '<td class="gall_tit"><a href="/mini/board/view/?id=fixture&no='+id+'">글</a>'+
      (count?'<a class="reply_numbox"><span class="reply_num">['+count+']</span></a>':'')+
      '</td><td class="gall_count">'+count+'</td><td class="gall_recommend">'+count+'</td></tr>';
    const list = rows => '<table class="gall_list"><tbody>'+rows+'</tbody></table><input name="s_keyword">';
    const initial = '<meta charset="utf-8"><title>목록</title>'+list(row(1));
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:initial}));
    await page.goto(url);
    await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await page.evaluate(html=>{
      window.config={autoRefreshEnabled:true,autoRefreshInterval:10,autoRefreshAdaptive:true,autoRefreshPauseOnInteraction:true,autoRefreshNewPosts:true};
      window.calls=[];
      window.responseHTML=html;
      window.saved=[];
      window.chrome={runtime:{sendMessage:async()=>({ok:true,granted:true,grantedAt:Date.now()})},
        storage:{sync:{set:async value=>saved.push(value)}}};
      window.DCBRuntimeSettingsCache={get:(defaults,callback)=>callback({...defaults,...config}),
        onChanged:{addListener(fn){window.change = values=>{Object.assign(config,values);fn({autoRefreshAdaptive:{}},'sync')}}}};
      window.DCBStartupScheduler={schedule:(_,run)=>run()};
      window.fetch=async url=>{
        calls.push(url);
        return {url,ok:!window.limit,status:window.limit?429:200,text:async()=>responseHTML};
      };
      window.original=document.querySelector('tr');
      original.classList.add('dcb-read-post');
      window.mutations=0;
      new MutationObserver(records=>mutations+=records.length).observe(document.querySelector('tbody'),{childList:true,subtree:true});
    },initial);
    await page.addScriptTag({path:'src/content/tools/auto-refresh.js'});
    const tick=async seconds=>{await page.clock.runFor(seconds*1000);return page.evaluate(()=>calls.length)};
    const setRows = rows=>page.evaluate(html=>window.responseHTML=html,list(rows));
    assert.equal(await tick(9),0);
    assert.equal(await tick(1),1);
    assert.equal(await page.evaluate(()=>mutations),0);
    await setRows(row(1,3));
    assert.equal(await tick(14),1);
    assert.equal(await tick(1),2);
    assert.equal(await page.locator('.reply_num').textContent(),'[3]');
    assert.equal(await page.locator('.gall_count').textContent(),'3');
    assert.equal(await page.locator('.gall_recommend').textContent(),'3');
    assert.equal(await tick(19),2);
    assert.equal(await tick(1),3);
    await setRows(row(2)+row(2)+row(1,5));
    assert.equal(await tick(39),3);
    assert.equal(await tick(1),4);
    assert.equal(await page.evaluate(()=>original===document.querySelector('tr:last-child')),true);
    assert.equal(await page.locator('.reply_num').textContent(),'[5]');
    assert.equal(await page.locator('tr').count(),2);
    await page.clock.runFor(20);
    assert.equal(await page.title(),'(1) 목록');
    assert.equal(await page.locator('[data-dcb-read-boundary] .gall_num').textContent(),'1');
    await page.evaluate(()=>document.querySelector('tr').hidden=true);
    await page.clock.runFor(20);
    assert.equal(await page.title(),'목록');
    assert.equal(await page.locator('[data-dcb-read-boundary]').count(),0);
    await page.evaluate(()=>document.querySelector('tr').hidden=false);
    await page.locator('input').focus();
    assert.equal(await tick(15),4);
    await page.evaluate(()=>document.activeElement.blur());
    await page.mouse.move(15,15);
    assert.equal(await tick(15),4);
    await page.mouse.move(800,500);
    const pause = open=>page.evaluate(open=>document.dispatchEvent(new CustomEvent('dcb-preview-lite-state',{detail:{open}})),open);
    await pause(true);
    assert.equal(await tick(15),4);
    await pause(false);
    assert.equal(await tick(9),4);
    assert.equal(await tick(1),5);
    await page.evaluate(()=>change({autoRefreshAdaptive:false}));
    assert.equal(await tick(10),6);
    assert.equal(await page.title(),'(1) 목록');
    await page.evaluate(()=>document.querySelector('tr').classList.add('dcb-read-post'));
    await page.clock.runFor(20);
    assert.equal(await page.title(),'목록');
    await page.evaluate(()=>document.querySelector('tr').classList.remove('dcb-read-post'));
    await page.clock.runFor(20);
    assert.equal(await page.title(),'(1) 목록');
    await page.evaluate(()=>window.limit=true);
    assert.equal(await tick(10),7);
    assert.equal(await page.title(),'목록');
    assert.equal(await page.locator('[data-dcb-read-boundary]').count(),0);
    assert.equal(await tick(100),7);
    assert.deepEqual(await page.evaluate(()=>saved),[{autoRefreshEnabled:false}]);
  });
}
