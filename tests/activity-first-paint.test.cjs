const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,firefox}=require('playwright');
const files=['src/shared/settings-schema.js','src/shared/dom-mutation-bus.js','src/content/image/image-account-filter.js','src/content/user/account-activity-blocker.js'];

test('activity profiles and Firefox bootstrap precede optional idle features',()=>{
  require('../src/background/content-script-profiles.js');
  for(const engine of ['chrome','firefox']) {
    const p=DCBContentScriptProfiles[engine].find(p=>p.js?.includes('src/content/user/account-activity-blocker.js'));
    assert.equal(p?.runAt,'document_start');
    assert.ok(p.js.indexOf('src/shared/runtime-settings-cache.js')<p.js.indexOf('src/content/image/image-account-filter.js'));
  }
  const bg=fs.readFileSync('src/background/background.js','utf8');
  assert.ok(bg.slice(bg.indexOf('function getDcbFirefoxBootstrapFiles'),bg.indexOf('chrome.runtime.onMessage.addListener',bg.indexOf('function getDcbFirefoxBootstrapFiles'))).includes('src/content/user/account-activity-blocker.js'));
});

for(const [engine,type] of Object.entries({chromium,firefox})) test(engine+' cached low activity is hidden before frame batching',async t=>{
  const b=await type.launch({headless:true,executablePath:type.executablePath()});t.after(()=>b.close());
  const p=await b.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html><body><table class="gall_list"><tbody><tr id="low" class="ub-content"><td class="gall_writer" data-uid="lowuser">low</td></tr><tr id="allowed" class="ub-content"><td class="gall_writer" data-uid="okuser">ok</td></tr><tr id="unknown" class="ub-content"><td class="gall_writer" data-uid="newuser">new</td></tr><tr id="stale" class="ub-content"><td class="gall_writer" data-uid="staleuser">stale</td></tr></tbody></table><div class="view_content_wrap" id="article"><div class="gallview_head"><span class="gall_writer" data-uid="lowuser" data-loc="view">writer</span></div><div class="write_div">blocked article</div></div></body></html>'}));
  const init=()=>{
    window.requests=0;window.listeners=[];
    const now=Date.now(),cache={lowuser:{checkedAt:now,posts:0,comments:0},okuser:{checkedAt:now,posts:20,comments:30},staleuser:{checkedAt:now-25*3600000,posts:0,comments:0}};
    window.settings={dcbImageAccountRules:{enabled:true,cacheHours:24,blockPosts:true,blockComments:true,holdWhileChecking:false}};
    const get=store=>async(d,cb)=>{const result={...d,...store};cb?.(result);return result;};
    window.chrome={storage:{sync:{get:get(settings)},local:{get:get({dcbImageAccountSignalCache:cache}),set:async()=>{}},onChanged:{addListener:f=>listeners.push(f)}},runtime:{onMessage:{addListener(){}},sendMessage(m,cb){if(m.type==='dcb.accountSignal')requests++;cb?.({ok:false})}}};
    window.DCBRuntimeSettingsCache={get:get(settings),onChanged:chrome.storage.onChanged};
    // Pause optional work. Warm hiding must not depend on the idle scheduler.
    window.DCBStartupScheduler={schedule(){return ()=>{}}};
  };
  // One init script preserves the declared extension dependency order.
  await p.addInitScript({content:`(${init})();\n`+files.map(file=>fs.readFileSync(file,'utf8')).join('\n')});
  await p.goto('https://gall.dcinside.com/board/view/?id=fixture&no=1');
  await p.evaluate(()=>DCBAccountActivityFilter.ready());
  const state=()=>p.evaluate(()=>Object.fromEntries(['low','allowed','unknown','stale','article'].map(id=>[id,getComputedStyle(document.getElementById(id)).display==='none'])));
  assert.deepEqual(await state(),{low:true,allowed:false,unknown:false,stale:false,article:true});
  const first=await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
    document.querySelector('tbody').insertAdjacentHTML('beforeend','<tr id="dynamic" class="ub-content"><td class="gall_writer" data-uid="lowuser">new low</td></tr>');
    // Mutation observer microtasks run before this frame can paint.
    queueMicrotask(()=>queueMicrotask(()=>resolve(getComputedStyle(document.querySelector('#dynamic')).display)));
  })));
  assert.equal(first,'none');
  assert.equal(await p.evaluate(()=>requests),0);
  await p.locator('.dcb-account-activity-notice button').click();
  await p.evaluate(()=>document.querySelector('#article .gall_writer').appendChild(document.createElement('span')));
  assert.equal((await state()).article,false,'temporary reveal survives later author mutations');
  await p.evaluate(()=>{settings.dcbImageAccountRules={...settings.dcbImageAccountRules,holdWhileChecking:true};listeners.forEach(f=>f({dcbImageAccountRules:{newValue:settings.dcbImageAccountRules}},'sync'));});
  await p.waitForFunction(()=>DCBAccountActivityFilter.getSettings().holdWhileChecking);
  await p.waitForFunction(()=>!document.querySelector('#unknown.dcb-account-activity-pending'));
  assert.equal((await state()).unknown,false,'missing session information must release the hold');
  await p.evaluate(()=>{
    document.cookie='ci_c=test';
    chrome.runtime.sendMessage=(m,cb)=>{
      if(m.type==='dcb.accountSignal') return;
      cb?.({ok:true});
    };
  });
  // The earlier unknown UID may now have a failed lookup; use a new candidate.
  await p.evaluate(()=>document.querySelector('tbody').insertAdjacentHTML('beforeend','<tr id="pending" class="ub-content"><td class="gall_writer" data-uid="freshcandidate">new</td></tr>'));
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('#pending')).display==='none');
  await p.waitForFunction(()=>getComputedStyle(document.querySelector('#pending')).display!=='none',null,{timeout:5500});
  await p.evaluate(()=>document.querySelector('#pending td').appendChild(document.createElement('span')));
  assert.equal(await p.locator('#pending').isVisible(),true,'a stalled lookup must not restart the hold on rescan');
  await p.evaluate(()=>{settings.dcbImageAccountRules={...settings.dcbImageAccountRules,enabled:false};listeners.forEach(f=>f({dcbImageAccountRules:{newValue:settings.dcbImageAccountRules}},'sync'));});
  await p.waitForFunction(()=>!document.querySelector('.dcb-account-activity-hidden,.dcb-account-activity-pending'));
  assert.deepEqual(errors,[]);
});

for(const [engine,type] of Object.entries({chromium,firefox})) test(engine+' prioritizes open content and bounds temporary holds without idle work',async t=>{
  const browser=await type.launch({headless:true,executablePath:type.executablePath()});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><ul class="cmt_list"></ul>'}));
  await page.goto('https://gall.dcinside.com/board/view/?id=fixture&no=1');
  await page.evaluate(()=>{
    window.calls=[];
    window.finish=new Map();
    document.cookie='ci_c=fixture';
    window.chrome={
      runtime:{onMessage:{addListener(){}},sendMessage(m,cb){
        if (m.type!=='dcb.accountSignal') return cb({ok:true});
        calls.push(m.uid);
        finish.set(m.uid,cb);
      }},
      storage:{local:{get:async()=>({}),set:async()=>{}},onChanged:{addListener(){}}}
    };
    window.DCBRuntimeSettingsCache={
      get:async()=>({dcbImageAccountRules:{enabled:true,holdWhileChecking:true}}),
      onChanged:chrome.storage.onChanged
    };
    window.DCBStartupScheduler={schedule(){return ()=>{}}};
    window.addRows=(...uids)=>document.querySelector('ul').insertAdjacentHTML('beforeend',
      uids.map(uid=>'<li><span class="gall_writer" data-uid="'+uid+'">user</span></li>').join(''));
  });
  for(const path of files) await page.addScriptTag({path});
  await page.evaluate(()=>DCBAccountActivityFilter.ready());
  await page.evaluate(()=>addRows('first','later','last','first'));
  await page.waitForFunction(()=>finish.has('first'));
  const held=await page.evaluate(async()=>{
    document.body.insertAdjacentHTML('beforeend','<div class="view_content_wrap"><span class="gall_writer" data-loc="view" data-uid="reading">author</span></div>');
    await new Promise(resolve=>queueMicrotask(resolve));
    return document.querySelectorAll('.dcb-account-activity-pending').length;
  });
  assert.equal(held,5,'all new writers held before the next paint');
  await page.evaluate(()=>finish.get('first')({ok:true,posts:1,comments:1}));
  await page.waitForFunction(()=>finish.has('reading'));
  assert.deepEqual(await page.evaluate(()=>calls),['first','reading']);
  assert.equal(await page.locator('li.dcb-account-activity-hidden').count(),2);
  await page.evaluate(()=>{
    document.querySelector('li span').dataset.uid='reading';
    finish.get('reading')({ok:true,posts:100,comments:100});
  });
  await page.waitForFunction(()=>finish.has('later'));
  assert.equal(await page.locator('li.dcb-account-activity-hidden').count(),1,'a reused row releases the previous author');
  await page.evaluate(()=>finish.get('later')({ok:false,reason:'BUDGET',retryAfterMs:60000}));
  await page.waitForFunction(()=>!document.querySelector('.dcb-account-activity-pending'),null,{timeout:1000});
  assert.deepEqual(await page.evaluate(()=>calls),['first','reading','later']);
  assert.deepEqual(errors,[]);
});
