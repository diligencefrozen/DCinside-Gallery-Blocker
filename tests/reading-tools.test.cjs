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
  const notice='<tr class="ub-content"><td class="gall_num">-</td><td class="gall_subject"><b>공지</b></td><td class="gall_tit"><a href="http://gall.dcinside.com/know/448">개인정보처리방침</a></td></tr>';
  const pinned=row(3).replace('<td','<td class="gall_subject"><b>공지</b></td><td');
  const icon=row(4).replace('post 4','<em class="icon_img icon_notice"></em>신고 게시판');
  await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<table class="gall_list">'+notice+pinned+icon+row(1)+row(2)+'</table>'}));
  await page.goto(list);
  await page.addStyleTag({path:'src/content/appearance/ice-glass.css'});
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
    window.simulateCommentRefresh=()=>{
      const data=currentPreviewData;
      data.commentTotal=actualCommentItemCountFromHtml(data.commentsHTML);
      const next=data.commentsHTML.slice(0,-6)+ '<div class="dcbpv-comment-item" data-dcbpv-native-id="3"><div class="dcbpv-comment-body">new</div></div></div>';
      newCommentIds.set(data,freshCommentIds(data,next));
      data.commentsHTML=next;
      data.commentTotal++;
      newCommentIds.set(data,freshCommentIds(data,next));
      updatePreviewComments(data);
    };
    for(const link of document.querySelectorAll('.gall_tit a')){
      writePreviewCache(link.href,{url:link.href,title:link.textContent,articleHTML:'<img src="https://example.invalid/omitted.png">'+'<p>Hello</p>'.repeat(120),
        counts:{},commentTitle:'댓글',commentsHTML:'<div class="dcbpv-comment-list">'+['first','second'].map((text,i)=>
          '<div class="dcbpv-comment-item" data-dcbpv-native-id="'+(i+1)+'" '+(i?'data-dcbpv-native-parent="1"':'')+'><div class="dcbpv-comment-body">'+text+'</div></div>').join('')+'</div>'});
    }
  })();`)});
  await page.keyboard.press('j');
  assert.equal(await page.locator('[data-dcb-selected]').textContent(),'post 1');
  await page.keyboard.press('Enter');
  await page.locator('.dcbpv-tools').waitFor();
  assert.match(page.url(),/no=1$/);
  assert.equal(await page.locator('.dcbpv-list-pane button').count(),3);
  assert.equal(await page.locator('.dcbpv-native-edit').count(),0);
  const find=page.locator('.dcbpv-list-pane input');
  await find.fill('post 2');
  assert.equal(await page.locator('.dcbpv-list-results button:visible').count(),1);
  await find.fill('missing');
  assert.equal(await page.locator('.dcbpv-list-results p').isVisible(),true);
  await find.press('Escape');
  assert.equal(await find.inputValue(),'');
  assert.equal(await page.locator('.dcbpv-list-results button:visible').count(),2);
  assert.equal(await page.locator('.dcbpv-article img').count(),0);
  assert.equal(await page.locator('[data-dcb-omitted-image]').count(),1);
  const thread=page.locator('.dcbpv-thread-toggle');
  await thread.click();
  assert.equal(await thread.getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('.dcbpv-comment-item[data-dcb-filtered]').count(),1);
  await thread.click();
  assert.equal(await page.locator('.dcbpv-comment-item[data-dcb-filtered]').count(),0);
  const commentSearch=page.locator('.dcbpv-tools input[type=search]');
  const feedback=page.locator('.dcbpv-tools [role=status]');
  await commentSearch.fill('second');
  assert.equal(await feedback.textContent(),'댓글 1개');
  assert.equal(await page.locator('.dcbpv-comment-item[data-dcb-filtered]').count(),1);
  await commentSearch.fill('missing');
  assert.match(await feedback.textContent(),/없습니다/);
  await commentSearch.press('Escape');
  assert.equal(await commentSearch.inputValue(),'');
  assert.equal(await feedback.textContent(),'');
  assert.equal(await page.locator('.dcbpv-comment-item[data-dcb-filtered]').count(),0);
  await page.evaluate(()=>simulateCommentRefresh());
  await page.locator('[data-dcb-new][data-dcbpv-native-id="3"]').waitFor();
  await page.getByText('읽지 않은 댓글로 이동',{exact:true}).click();
  assert.equal(await page.locator('[data-dcb-new]').count(),0);
  await page.locator('.dcbpv-scroll').evaluate(el=>{document.activeElement.blur();el.scrollTop=480;});
  await page.keyboard.press('j');
  await page.waitForURL(/no=2$/);
  assert.equal(await page.locator('.dcbpv-tab').count(),2);
  const selectedTab=page.locator('.dcbpv-tab:has([aria-current])');
  assert.match(await selectedTab.evaluate(el=>getComputedStyle(el).backgroundImage),/linear-gradient/);
  assert.match(await page.locator('.dcbpv-list-pane').evaluate(el=>getComputedStyle(el).boxShadow),/inset/);
  assert.equal(await page.locator('.dcbpv-tab-bar button').count(),4);
  assert.ok((await page.locator('.dcbpv-tab button:last-child').first().boundingBox()).width<=26);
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
