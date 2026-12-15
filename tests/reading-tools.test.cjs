const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium,firefox}=require('playwright');

for (const engine of [chromium,firefox]) test(engine.name()+' navigates cached preview posts without loading the list again',async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const list='https://gall.dcinside.com/person/board/lists/?id=fixture';
  const row=n=>'<tr class="ub-content"><td class="gall_tit"><a href="/person/board/view/?id=fixture&no='+n+'">post '+n+'</a></td></tr>';
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<table class="gall_list">'+row(1)+row(2)+'</table>'}));
  await page.goto(list);
  await page.addScriptTag({path:'src/shared/settings-schema.js'});
  await page.evaluate(()=>{
    const get=(d,cb)=>{
      const result={...d,boardKeys:true,previewContinuous:true,previewSplit:true,previewTabs:true,previewHistory:true,previewLeft:true,
        previewNoMedia:true,commentTools:true,previewRemember:true,doryBlockEnabled:false,userBlockEnabled:false};
      cb?.(result);
      return Promise.resolve(result);
    };
    window.chrome={storage:{sync:{get},local:{get},onChanged:{addListener(){}}},runtime:{sendMessage:(m,cb)=>cb?.({ok:false})}};
    window.DCBRuntimeSettingsCache={get,onChanged:chrome.storage.onChanged};
  });
  const src=fs.readFileSync('src/content/core/content_script.js','utf8');
  await page.addScriptTag({content:src.replace(/\}\)\(\);\s*$/, `
    for(const link of document.querySelectorAll('.gall_tit a')){
      writePreviewCache(link.href,{url:link.href,title:link.textContent,articleHTML:'<p>Hello</p>'.repeat(120),
        counts:{},commentTitle:'댓글',commentsHTML:'<div class="dcbpv-comment-list">'+['first','second'].map(text=>
          '<div class="dcbpv-comment-item"><div class="dcbpv-comment-body">'+text+'</div></div>').join('')+'</div>'});
    }
  })();`)});
  await page.keyboard.press('j');
  assert.equal(await page.locator('[data-dcb-selected]').textContent(),'post 1');
  await page.keyboard.press('Enter');
  await page.locator('.dcbpv-tools').waitFor();
  assert.match(page.url(),/no=1$/);
  assert.equal(await page.locator('.dcbpv-list-pane button').count(),3);
  await page.locator('.dcbpv-tools input[type=search]').fill('second');
  assert.equal(await page.locator('.dcbpv-comment-item[data-dcb-filtered]').count(),1);
  await page.locator('.dcbpv-scroll').evaluate(el=>{document.activeElement.blur();el.scrollTop=480;});
  await page.keyboard.press('j');
  await page.waitForURL(/no=2$/);
  assert.equal(await page.locator('.dcbpv-tab-bar button').count(),3);
  await page.keyboard.press('PageUp');
  await page.waitForURL(/no=1$/);
  assert.ok(await page.locator('.dcbpv-scroll').evaluate(el=>el.scrollTop>0));
  await page.goBack();
  await page.locator('#dcb-preview-overlay').waitFor({state:'detached'});
  assert.equal(page.url(),list);
  await page.goForward();
  await page.locator('#dcb-preview-overlay').waitFor();
  const scroll=page.locator('.dcbpv-scroll');
  await scroll.hover();
  await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.locator('.dcbpv-comment-item').first().waitFor();
  await page.waitForTimeout(400);
  await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.mouse.wheel(0,120);
  await page.waitForTimeout(420);
  await page.mouse.wheel(0,120);
  await page.waitForURL(/no=2$/);
  await page.keyboard.press('Escape');
  await page.waitForURL(list);
  assert.deepEqual(errors,[]);
});

for(const engine of [chromium,firefox]) test(engine.name()+' prefetch uses one gated read, omits blocked links and never retries 429',async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<table class="gall_list">'+[1,2,3].map(n=>
    '<tr '+(n===2?'data-dcb-policy="blur"':'')+'><td class="gall_tit"><a href="/board/view/?id=test&no='+n+'">post '+n+'</a></td></tr>').join('')+'</table>'}));
  await page.goto('https://gall.dcinside.com/board/lists/?id=test');
  await page.addScriptTag({path:'src/shared/settings-schema.js'});
  await page.evaluate(()=>{
    const get=(d,cb)=>{
      const conf={...d,boardKeys:true,previewPrefetch:true,doryBlockEnabled:false,userBlockEnabled:false};
      cb?.(conf);
      return Promise.resolve(conf);
    };
    window.requests=[];
    window.chrome={storage:{sync:{get},local:{get},onChanged:{addListener(){}}},runtime:{sendMessage:(m,cb)=>{
      if(m.type==='dcb.fetchText') requests.push(m);
      cb?.({ok:false,status:429});
    }}};
    window.DCBRuntimeSettingsCache={get,onChanged:chrome.storage.onChanged};
  });
  const source=fs.readFileSync('src/content/core/content_script.js','utf8');
  await page.addScriptTag({content:source.replace(/\}\)\(\);\s*$/, `
    const url=document.querySelector('.gall_tit a').href;
    writePreviewCache(url,{url,title:'post 1',articleHTML:'<p>hello</p>'.repeat(120),counts:{},commentTotal:0,commentsHTML:''});
  })();`)});
  await page.keyboard.press('j');
  await page.keyboard.press('Enter');
  const scroll=page.locator('.dcbpv-scroll');
  await scroll.waitFor();
  assert.equal(await page.evaluate(()=>requests.length),0);
  await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.waitForFunction(()=>requests.length>0);
  await scroll.evaluate(el=>{el.scrollTop=0;el.scrollTop=el.scrollHeight;});
  await page.waitForTimeout(150);
  const requests=await page.evaluate(()=>window.requests);
  assert.equal(requests.length,1);
  assert.equal(requests[0].previewLite,true);
  assert.equal(requests[0].previewLiteInstant,undefined);
  assert.match(requests[0].url,/no=3$/);
  await page.keyboard.press('Escape');
});
