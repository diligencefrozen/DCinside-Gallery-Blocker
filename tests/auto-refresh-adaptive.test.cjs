const test = require('node:test');
const assert = require('node:assert/strict');
const {chromium, firefox} = require('playwright');

for (const engine of [chromium,firefox]) {
  test(engine.name()+' refresh only changes confirmed rows and paging keeps scope and request gates',async t=>{
    const browser=await engine.launch();
    t.after(()=>browser.close());
    const page=await browser.newPage();
    page.setDefaultTimeout(6000);
    const url='https://gall.dcinside.com/board/lists/?id=fixture&search_head=10&s_keyword=aa';
    const row=(id,uid='stable',views=1)=>'<tr class="ub-content" data-no="'+id+'"><td class="gall_num">'+id+
      '</td><td class="gall_tit"><a href="/board/view/?id=fixture&no='+id+'">Title</a></td>'+
      '<td class="gall_count">'+views+'</td><td class="gall_writer" data-uid="'+uid+'"><span class="nickname">'+uid+'</span></td></tr>';
    const list=(rows,n=1)=>'<table class="gall_list"><tbody>'+rows+'</tbody></table>'+
      '<div class="bottom_paging_box"><strong>'+n+'</strong><a href="'+url+'&page=2">2</a></div>';
    const initial=list(row(4)+row(3)+row(2)+row(1));
    await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:initial}));
    await page.goto(url);
    await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await page.evaluate(body=>{
      window.response=body;
      window.calls=[];
      window.permits=0;
      window.chrome={runtime:{sendMessage:async()=>{permits++;return {ok:true,granted:true,grantedAt:Date.now()}}},storage:{sync:{set:async()=>{}}}};
      window.DCBRuntimeSettingsCache={get:(d,cb)=>cb({...d,autoRefreshEnabled:true,autoRefreshPartialPaging:true,autoRefreshInterval:10}),onChanged:{addListener(){}}};
      window.DCBStartupScheduler={schedule:(_,run)=>run()};
      window.fetch=async url=>{calls.push(url); if(window.hold)await new Promise(resolve=>window.release=resolve);return {url,ok:true,text:async()=>response}};
      window.old=[...document.querySelectorAll('.gall_writer')];
      window.events=[];
      document.addEventListener('dcb-soft-refresh',e=>events.push(e.detail.rows.length));
    },initial);
    await page.addScriptTag({path:'src/content/tools/auto-refresh.js'});
    await page.clock.runFor(10000);
    assert.deepEqual(await page.evaluate(()=>events),[]);
    await page.evaluate(body=>window.response=body,list(row(4,'changed',9)+row(3)+
      '<tr class="ub-content deleted" data-no="2"><td class="gall_num">2</td><td class="gall_tit">삭제된 글입니다.</td></tr>'));
    await page.clock.runFor(10000);
    assert.deepEqual(await page.evaluate(()=>old.map(w=>w.isConnected)),[false,true,false,true]);
    assert.deepEqual(await page.evaluate(()=>events),[1]);
    assert.equal(await page.locator('[data-no="4"] .gall_count').textContent(),'9');
    assert.match(await page.locator('#dcb-auto-refresh-countdown').textContent(),/2개 글 변경 반영/);
    await page.evaluate(body=>{window.response=body;window.hold=true;},list(row(12),2));
    await page.locator('.bottom_paging_box a').click();
    await page.evaluate(()=>{
      document.dispatchEvent(new CustomEvent('dcb-preview-state',{detail:{open:true}}));
      release();
    });
    await page.clock.runFor(200);
    assert.equal(page.url(),url);
    assert.equal(await page.locator('[data-no="12"]').count(),0);
    await page.evaluate(()=>{
      window.hold=false;
      document.dispatchEvent(new CustomEvent('dcb-preview-state',{detail:{open:false}}));
    });
    await page.locator('.bottom_paging_box a').click();
    await page.clock.runFor(100);
    assert.equal(page.url(),url+'&page=2');
    assert.deepEqual(await page.locator('.gall_num').allTextContents(),['12']);
    assert.deepEqual(await page.evaluate(()=>[calls.length,permits]),[4,4]);
    await page.goBack();
    await page.locator('[data-no="4"]').waitFor();
    assert.equal(page.url(),url);
  });
  test(engine.name()+' search paging appends only new IDs on the next page',async t=>{
    const browser=await engine.launch();
    t.after(()=>browser.close());
    const page=await browser.newPage();
    page.setDefaultTimeout(5000);
    const url='https://gall.dcinside.com/board/lists/?id=fixture&s_keyword=test';
    const row=n=>'<tr class="ub-content" data-no="'+n+'"><td class="gall_num">'+n+'</td><td class="gall_tit"><a href="/board/view/?id=fixture&no='+n+'">test</a></td></tr>';
    const list=n=>'<table class="gall_list"><tbody>'+row(5-n)+row(4-n)+'</tbody></table><div class="bottom_paging_box"><strong>'+n+'</strong><a href="'+url+'&page='+(n+1)+'">next</a></div>';
    await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:list(Number(new URL(r.request().url()).searchParams.get('page')||1))}));
    await page.goto(url);
    await page.evaluate(()=>{
      window.permits=0;
      window.chrome={runtime:{sendMessage:async()=>{permits++;return {ok:true,granted:true,grantedAt:Date.now()};}}};
      window.DCBRuntimeSettingsCache={get:(d,cb)=>cb({...d,autoRefreshEnabled:true,autoRefreshPartialPaging:true,appendSearch:true,automaticSearch:true,searchCache:true}),onChanged:{addListener(){}}};
      window.DCBStartupScheduler={schedule:(_,run)=>run()};
    });
    await page.addScriptTag({path:'src/content/tools/auto-refresh.js'});
    await page.getByText('next').click();
    await page.waitForURL(url+'&page=2');
    assert.deepEqual(await page.locator('.gall_num').allTextContents(),['4','3','2']);
    assert.equal(await page.evaluate(()=>permits),1);
    await page.evaluate(()=>{
      document.body.style.paddingTop='120vh';
      window.scrollTo(0,document.body.scrollHeight);
    });
    await page.waitForURL(url+'&page=3');
    assert.deepEqual(await page.locator('.gall_num').allTextContents(),['4','3','2','1']);
    assert.equal(await page.evaluate(()=>permits),2);
    await page.locator('.bottom_paging_box a').evaluate(a=>a.href=a.href.replace('page=4','page=2'));
    await page.getByText('next').click();
    await page.waitForURL(url+'&page=2');
    assert.equal(await page.evaluate(()=>permits),2);
  });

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
      window.config={autoRefreshEnabled:true,autoRefreshInterval:10,autoRefreshAdaptive:true,autoRefreshPauseOnInteraction:true,autoRefreshNewPosts:true,refreshDeltas:true,refreshRate:true,refreshKeywords:'글'};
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
    assert.equal(await page.locator('.gall_recommend').getAttribute('data-dcb-delta'),' ↑3');
    assert.equal(await page.locator('.reply_num').getAttribute('data-dcb-delta'),' ↑3');
    assert.equal(await tick(19),2);
    assert.equal(await tick(1),3);
    await setRows(row(2)+row(2)+row(1,5));
    assert.equal(await tick(39),3);
    assert.equal(await tick(1),4);
    assert.equal(await page.evaluate(()=>original===document.querySelector('tr:last-child')),true);
    assert.equal(await page.locator('.reply_num').textContent(),'[5]');
    assert.equal(await page.locator('tr').count(),2);
    await page.clock.runFor(20);
    assert.match(await page.locator('#dcb-auto-refresh-countdown').textContent(),/관심 글 1개.*분당/);
    assert.equal(await page.title(),'(1) 목록');
    await page.locator('#dcb-keyword-notice').click();
    assert.match(await page.evaluate(()=>document.activeElement.href),/no=2$/);
    assert.equal(await page.locator('#dcb-keyword-notice').count(),0);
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
    // 7.3.59 pauses on 429 and resumes after two minutes without changing sync preferences.
    assert.equal(await page.title(),'(1) 목록');
    assert.equal(await page.locator('[data-dcb-read-boundary]').count(),1);
    assert.match(await page.locator('#dcb-auto-refresh-countdown').textContent(),/429/);
    assert.equal(await tick(119),7);
    await page.evaluate(()=>window.limit=false);
    assert.equal(await tick(1),8);
    assert.deepEqual(await page.evaluate(()=>saved),[]);
    await page.evaluate(()=>change({autoRefreshEnabled:false}));
    assert.equal(await page.title(),'목록');
    assert.equal(await page.locator('[data-dcb-read-boundary]').count(),0);
    assert.equal(await tick(100),8);
  });
}
