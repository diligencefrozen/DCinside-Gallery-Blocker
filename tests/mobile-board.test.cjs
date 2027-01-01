const test = require("node:test");
const assert = require("node:assert/strict");
const {chromium,firefox} = require("playwright");
const manifest = require("../manifest.json");
const mobile = manifest.content_scripts.find(s=>s.js.includes("src/content/mobile/board.js"));
const url = "https://m.dcinside.com/mini/alpha/123";
const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<div class="gallview-tit-box"><h2 class="tit">오늘의 기록</h2><div class="ginfo2"><span class="nick" data-uid="writer1">작성자</span></div></div>'+
  '<div class="thum-txtin">일반 본문<img id="photo" src="data:,"></div>'+
  '<ul class="comment-lst"><li id="reply" no="1"><span class="nick">회원<a data-info="limited"></a></span><p class="comment-txt">본문</p></li>'+
  '<li id="guest" no="2"><span class="nick">ㅇㅇ(123.45)</span><p class="comment-txt">테스트</p></li>'+
  '<li id="soft"><span class="nick">다른 회원</span><p class="comment-txt">잠시 숨김</p></li></ul>'+
  '<ul class="gall-detail-lst">'+['member1','member2','lowuser','member4','member5','scoped','member7'].map((uid,i)=>
  '<li id="item'+i+'"><div class="gall-detail-lnktb"><a class="lt" href="/mini/alpha/'+(i+1)+'"><div class="gall-detail-tit">'+
  (i===0?'금지어':'테스트 '+i)+'</div><ul class="ginfo"><li>일반</li><li data-uid="'+uid+'">작성자'+i+'</li></ul></a></div></li>').join("")+'</ul>';

for(const engine of [chromium,firefox]) test(engine.name()+" mobile filters share scopes, activity and reversible keyword rules",async t=>{
  const browser=await engine.launch({executablePath:engine.executablePath()});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on("pageerror",err=>errors.push(err.message));
  page.on("console",msg=>{if(msg.type()==="error") errors.push(msg.text());});
  await page.route("**/*",r=>r.fulfill({contentType:"text/html",body:html}));
  await page.addInitScript(()=>{
    const events=[];
    const sync={keywordBlockEnabled:true,blockedKeywords:["금지어"],keywordHideEnabled:true,hiddenKeywords:["잠시 숨김"],
      dcbImageAccountRules:{enabled:true,postRuleEnabled:false,commentRuleEnabled:false,ratioRuleEnabled:true},
      dcbImageBlockConfig:{enabled:true,hideMemberImages:true,hideGuestImages:false}};
    const local={blockedUids:["member2","123.45","nick-exact:작성자4"],
      "dcbScopedBlocksV1:alpha^MI":[{targetType:"uid",value:"scoped",enabled:true}],
      "dcbScopedBlocksV1:alpha":[{targetType:"uid",value:"member4",enabled:true}],
      dcbImageAccountSignalCache:{lowuser:{posts:60,comments:60,checkedAt:Date.now()},limited:{posts:100,comments:100,checkedAt:Date.now()}}};
    function storage(data,area){
      return {get:async keys=>({...(!keys||Array.isArray(keys)||typeof keys==="string"?{}:keys),...data}),
        set:async patch=>{
          const changes=Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,{oldValue:data[k],newValue:v}]));
          Object.assign(data,patch);
          events.forEach(fn=>fn(changes,area));
        }};
    }
    window.chrome={runtime:{onMessage:{addListener(){}},sendMessage(m,cb){cb?.({ok:true});return Promise.resolve({ok:true});}},
      storage:{sync:storage(sync,"sync"),local:storage(local,"local"),onChanged:{addListener:fn=>events.push(fn)}}};
  });
  await page.goto(url);
  for(const path of mobile.css) await page.addStyleTag({path});
  for(const path of mobile.js) await page.addScriptTag({path});
  const hidden=selector=>page.locator(selector).waitFor({state:"hidden"});
  await hidden("#item0");
  for(const selector of ["#reply","#guest","#soft","#item1","#item2","#item4","#item5","#photo"]) await hidden(selector);
  assert.ok(await page.locator("#item3").isVisible(),"regular gallery rules do not leak into mini");
  await page.locator('[data-dcb-owned="mobile-filter"] button').tap();
  assert.ok(await page.locator("#soft").isVisible());
  await page.evaluate(()=>{
    document.querySelector("#item2 [data-uid]").dataset.uid="member3";
    document.querySelector(".comment-lst").insertAdjacentHTML("beforeend",'<li id="more"><span class="nick" data-uid="limited">회원</span><p>새 댓글</p></li>');
  });
  await hidden("#more");
  await page.locator("#item2").waitFor();
  await page.evaluate(()=>chrome.storage.sync.set({userBlockEnabled:false,keywordBlockEnabled:false,dcbImageAccountRules:{enabled:false}}));
  for(const selector of ["#item0","#item1","#item5","#more","#guest","#reply"]) await page.locator(selector).waitFor();
  await page.evaluate(()=>chrome.storage.sync.set({
    conditionalEnabled:true,conditionalRules:[{name:"작성자",action:"hide",mode:"and",until:0,
      conditions:[{field:"uid",op:"eq",value:"limited"},{field:"comment",op:"has",value:"본문"}]}]
  }));
  await hidden("#reply");
  assert.ok(await page.locator("#more").isVisible());
  await page.evaluate(()=>chrome.storage.sync.set({conditionalEnabled:false,blockedIds:["alpha"]}));
  await page.locator("#dcb-access-guard-overlay").waitFor();
  await page.evaluate(()=>chrome.storage.sync.set({blockedIds:[]}));
  await hidden("#dcb-access-guard-overlay");
  await page.locator("#reply").waitFor();
  assert.deepEqual(errors,[]);
});

test("installed mobile touch sheet, scoped blocking and popup shortcuts",async t=>{
  const root=process.cwd();
  const c=await chromium.launchPersistentContext("",{executablePath:chromium.executablePath(),
    viewport:{width:360,height:800},hasTouch:true,isMobile:true,userAgent:"Mozilla/5.0 (Android 15; Mobile) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36",
    args:["--disable-extensions-except="+root,"--load-extension="+root]});
  t.after(()=>c.close());
  c.setDefaultTimeout(8500);
  const worker=c.serviceWorkers()[0]||await c.waitForEvent("serviceworker");
  await require('./mark-holiday-seen.cjs')(worker);
  const base="chrome-extension://"+new URL(worker.url()).host+"/src/ui/";
  await c.route("https://**/*",r=>r.request().url().startsWith("https://m.dcinside.com/")?
    r.fulfill({contentType:"text/html",body:html}):r.abort());
  const errors=[];
  c.on("weberror",e=>errors.push(e.error().message));
  const popup=await c.newPage();
  await popup.goto(base+"popup/popup.html");
  await popup.waitForFunction(async()=>(await chrome.storage.local.get('dcbSettingsBatchV1')).dcbSettingsBatchV1?.phase==='committed');
  const page=await c.newPage();
  await page.goto(url);
  await page.locator("#item0 [data-dcb-mobile-author]").waitFor();
  const cd=await c.newCDPSession(page);
  async function touch(type,point) {
    await cd.send("Input.dispatchTouchEvent",{type,touchPoints:point?[point]:[]});
  }
  const {x,y}=await page.locator("#item0 .gall-detail-tit").boundingBox();
  await touch("touchStart",{x:x+8,y:y+4});
  await touch("touchMove",{x:x+8,y:y+34});
  await touch("touchEnd");
  await page.waitForTimeout(550);
  const sheet=page.locator('dialog[data-dcb-owned="mobile-sheet"]');
  assert.equal(await sheet.count(),0);
  await touch("touchStart",{x:x+8,y:y+4});
  await sheet.waitFor();
  await touch("touchEnd");
  await page.waitForTimeout(260);
  await page.screenshot({path:"test-results/android-sheet.png"});
  assert.match(await page.locator("body").innerText(),/회원 ID · member1/);
  await sheet.getByText("회원 ID · member1").tap();
  await sheet.waitFor({state:"detached"});
  await page.locator("#item0").waitFor({state:"hidden"});
  assert.equal(page.url(),url);
  const rules=await popup.evaluate(async()=>(await chrome.storage.local.get("dcbScopedBlocksV1:alpha^MI"))["dcbScopedBlocksV1:alpha^MI"]);
  assert.equal(rules[0].value,"member1");
  const nickname=page.locator("#guest .nick");
  const rect=await nickname.boundingBox();
  await touch("touchStart",{x:rect.x+4,y:rect.y+5});
  await sheet.waitFor();
  await touch("touchEnd");
  await sheet.getByText("모든 갤러리").tap();
  await sheet.getByText("IP · 123.45").tap();
  await page.locator("#guest").waitFor({state:"hidden"});
  await page.goto("https://m.dcinside.com/person/alpha/123");
  await page.locator("#guest").waitFor({state:"hidden"});
  assert.ok(await page.locator("#item0").isVisible(),"mini and person scopes are independent");
  await popup.bringToFront();
  for(const [width,height] of [[320,700],[412,880],[800,360],[360,800]]){
    await popup.setViewportSize({width,height});
    const footer=await popup.locator(".popup-footer").evaluate(el=>{
      const title=el.querySelector(".donation-copy strong"),button=el.querySelector(".donation-button");
      const a=title.getBoundingClientRect(),b=button.getBoundingClientRect();
      return {height:el.offsetHeight,title:title.innerText,button:button.innerText,
        oneLine:a.height<=Math.ceil(parseFloat(getComputedStyle(title).lineHeight)),
        aligned:a.right<=b.left && a.top>=b.top && a.bottom<=b.bottom,
        fits:a.left>=0 && b.right<=innerWidth && b.height>=44 && b.bottom<=innerHeight};
    });
    assert.equal(footer.title,"💝 개발자 후원하기");
    assert.equal(footer.button,"응원하기 ↗");
    assert.ok(footer.oneLine && footer.aligned && footer.fits && footer.height<=68,
      width+"px footer: "+JSON.stringify(footer));
  }
  await popup.screenshot({path:"test-results/android-home.png"});
  await popup.locator('[data-mobile-jump="activityPanel"]').tap();
  await popup.locator("#activityPanel").waitFor();
  assert.equal(await popup.locator("#activityPanel > .activity-line strong").innerText(),"🛡️ 활동이 적은 회원 차단");
  assert.equal(await popup.evaluate(()=>document.querySelector("#activityPanel").getBoundingClientRect().top<innerHeight),true);
  assert.equal(await popup.evaluate(()=>document.body.clientWidth),360);
  const options=await c.newPage();
  await options.goto(base+"options/options.html#settingsDcRecords");
  await options.locator("#dcRecordsImport").waitFor();
  await options.waitForTimeout(450);
  await options.screenshot({path:"test-results/android-records.png"});
  for(const width of [320,360,412]){
    await options.setViewportSize({width,height:780});
    assert.ok(await options.locator("#dcRecordsImport").evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  }
  assert.deepEqual(errors,[]);
});
