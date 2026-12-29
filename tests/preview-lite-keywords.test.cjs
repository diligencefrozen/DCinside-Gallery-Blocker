const assert = require('node:assert/strict');
const test = require('node:test');
const { chromium, firefox } = require('playwright');

for (const engine of [chromium, firefox]) {
  test(engine.name() + ' Lite gates reads and reveals only the selected keyword match', async t => {
    const browser = await engine.launch({executablePath:engine.executablePath()});
    t.after(() => browser.close());
    const page = await browser.newPage({reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const articleUrl = 'https://gall.dcinside.com/board/view/?id=fixture&no=7';
    const media = [];
    await page.route('**/*', route => {
      if (route.request().resourceType() === 'image') media.push(route.request().url());
      return route.fulfill({contentType:'text/html', body:'<table><tr><td class="gall_tit"><a id="title" href="'+articleUrl+'">Title</a> <a id="comments" class="reply_numbox" href="'+articleUrl+'#focus_cmt">[6]</a></td></tr></table>'});
    });
    await page.goto(articleUrl.replace('/view/', '/lists/'));
    await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await page.evaluate(() => {
      const listeners = [];
      window.settings = {keywordBlockEnabled:true, blockedKeywords:['fixture title'],
        keywordHideEnabled:true, hiddenKeywords:['secret'], keywordHideCategories:{poll:true},
        blockedUids:['blocked-writer']};
      window.update = (key,value) => {
        settings[key]=value;
        listeners.forEach(fn=>fn({[key]:{newValue:value}},'sync'));
      };
      const get = (defaults,cb) => {
        const result = {...defaults};
        for (const key of Object.keys(result)) if(key in settings) result[key]=settings[key];
        cb?.(result);
        return Promise.resolve(result);
      };
      window.messages = [];
      window.states = [];
      document.addEventListener('dcb-preview-lite-state',e=>states.push(e.detail.open));
      window.chrome = {storage:{sync:{get},local:{get},onChanged:{addListener:fn=>listeners.push(fn)}},
        runtime:{sendMessage(m,cb){
          messages.push(m);
          if(m.type!=='dcb.fetchText')return cb?.({ok:true});
          if(window.gateWait && m.method==='GET'){
            const wait=window.gateWait;
            window.gateWait=0;
            return cb({ok:false,status:0,liteGateWaitMs:wait});
          }
          let text;
          if(m.method==='GET'){
            text='<meta property="og:title" content="Fixture title"><div class="gallview_head"><div class="gall_writer" data-nick="Tester" data-uid="tester"><span class="nickname">Tester</span></div></div><div class="write_div">인기투표 참여 <img src="/article-image"><button data-dcbpv-reveal="article">foreign action</button><span data-dcbpv-reveal="article" data-act="open">plain text</span></div><span id="comment_total_7">6</span><input id="e_s_n_o" value="fixture">';
          }else{
            const first=new URLSearchParams(m.body).get('comment_page')==='1';
            const rows=first ? [
              ['21','first','Secret one <img src="/comment-image">'],
              ['23','third','Secret three'],
              ['22','blocked-writer','Secret hard block']
            ] : [['21','duplicate','Secret duplicate'],['','unknown','Secret missing ID'],['24','last','Visible comment']];
            text=JSON.stringify({total_cnt:6,comments:rows.map(([no,user_id,memo])=>({no,user_id,name:user_id,memo,
              depth:no==='23'?'1':'0',parent_no:no==='23'?'21':undefined}))});
            if(!first){window.sendLast=()=>cb({ok:true,status:200,text,finalUrl:m.url});return;}
          }
          cb({ok:true,status:200,text,finalUrl:m.url});
        }}};
      window.DCBRuntimeSettingsCache={get,onChanged:chrome.storage.onChanged};
    });
    await page.addScriptTag({path:'src/shared/settings-schema.js'});
    await page.addScriptTag({path:'src/shared/keyword-matcher.js'});
    await page.addScriptTag({path:'src/content/core/content_script.js'});
    const card=page.locator('#dcb-preview-lite');
    const reveal=card.getByRole('button',{name:'이번만 보기',exact:true});
    const hover=async selector=>{
      const rect=await page.locator(selector).boundingBox();
      await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
    };
    const reads=()=>page.evaluate(()=>messages.filter(m=>m.type==='dcb.fetchText').map(m=>m.method));
    const tick=ms=>page.clock.runFor(ms);
    const away=()=>page.mouse.move(900,650);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await hover('#title');
    assert.equal(await card.locator('.dcb-lite-progress').evaluate(bar=>getComputedStyle(bar,'::after').animationDuration),'0.6s');
    await page.emulateMedia({reducedMotion:'reduce'});
    await tick(599);
    assert.deepEqual(await reads(),[]);
    await away();
    await tick(10);
    assert.deepEqual(await page.evaluate(()=>states),[true,false]);
    await hover('#comments');
    await tick(599);
    assert.deepEqual(await reads(),[]);
    await tick(1);
    assert.deepEqual(await reads(),['GET']);
    assert.equal(await reveal.count(),1);
    assert.doesNotMatch(await card.textContent(),/Fixture title|인기투표|Secret/);
    assert.deepEqual(media,[]);
    await away();
    await tick(299);
    assert.equal(await card.count(),1);
    await hover('#dcb-preview-lite button');
    await tick(1);
    await page.keyboard.press('Tab');
    assert.equal(await reveal.evaluate(b=>b===document.activeElement),true);
    await away();
    await tick(301);
    await page.keyboard.press('Enter');
    assert.equal(await card.locator('.dcb-lite-article,.dcb-lite-votes').count(),0);
    assert.match(await card.textContent(),/Fixture title/);
    assert.doesNotMatch(await card.textContent(),/Secret/);
    assert.equal(await reveal.count(),2);
    assert.deepEqual(await reads(),['GET','POST','POST']);
    assert.deepEqual(media,[]);
    await reveal.first().focus();
    await page.keyboard.press('Space');
    assert.match(await card.textContent(),/Secret one/);
    const firstRow=await card.locator('.dcbpv-comment-item').first().elementHandle();
    await page.evaluate(()=>{update('previewRelativeTime',true);update('previewCommentBadges',true);});
    assert.ok(await firstRow.evaluate(row=>row.isConnected),'changing display options keeps the revealed comment mounted');
    assert.match(await card.textContent(),/Secret one/);
    await page.evaluate(()=>sendLast());
    assert.ok(await firstRow.evaluate(row=>row.isConnected),'later independent pages retain mounted comments');
    assert.match(await card.locator('.dcbpv-filter-summary').textContent(),/1개/);
    assert.match(await card.textContent(),/Secret one/);
    assert.doesNotMatch(await card.textContent(),/Secret three|Secret duplicate|Secret hard block|Secret missing/);
    assert.equal(await reveal.count(),3);
    // A slow policy check for one reply must not swallow another trusted click.
    await page.evaluate(()=>{
      const get=DCBRuntimeSettingsCache.get;
      DCBRuntimeSettingsCache.get=(...args)=>{
        DCBRuntimeSettingsCache.get=get;
        return new Promise(resolve=>window.finishReplyCheck=()=>resolve(get(...args)));
      };
    });
    await reveal.first().press('Enter');
    await reveal.last().press('Space');
    assert.match(await card.textContent(),/Secret missing ID/);
    assert.doesNotMatch(await card.textContent(),/Secret three/);
    await page.evaluate(()=>finishReplyCheck());
    assert.match(await card.textContent(),/Secret three/);
    assert.doesNotMatch(await card.textContent(),/Secret duplicate|Secret hard block/);
    await page.keyboard.press('Escape');
    await hover('#title');
    await tick(599);
    assert.equal(await reveal.count(),0);
    await tick(1);
    assert.equal(await reveal.count(),1);
    await reveal.evaluate(b=>b.click());
    assert.equal(await card.locator('.dcb-lite-article').count(),0,'a scripted click cannot grant a reveal');
    await reveal.focus();
    await page.keyboard.press('Enter');
    assert.match(await card.textContent(),/인기투표/);
    assert.doesNotMatch(await card.textContent(),/Secret|foreign action/);
    assert.equal(await card.locator('[data-dcbpv-reveal],[data-act=open]').count(),0);
    assert.deepEqual(await reads(),['GET','POST','POST']);
    await page.evaluate(()=>update('blockedKeywords',[]));
    assert.equal(await card.count(),0);
    await hover('#comments');
    await tick(600);
    assert.equal(await reveal.count(),1,'body category still filters comments-only mode');
    await page.evaluate(()=>{settings.blockedUids=['tester'];});
    await reveal.focus();
    await page.keyboard.press('Enter');
    assert.equal(await card.count(),0,'a changed author rule invalidates a pending exception');
    await hover('#title');
    await tick(600);
    assert.equal(await reveal.count(),0);
    assert.match(await card.textContent(),/차단 설정/);
    assert.deepEqual(await reads(),['GET','POST','POST']);
    assert.ok(await page.evaluate(()=>messages.every(m=>m.type==='dcb.fetchText')),'Lite only issued reads');
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{settings.blockedUids=[];});
    await hover('#comments');
    await tick(600);
    await away();
    await tick(299);
    assert.equal(await card.count(),1);
    await tick(1);
    assert.equal(await card.count(),0);
    await hover('#comments');
    await tick(600);
    await page.evaluate(()=>{window.DCBRuntimeSettingsCache.source='empty';});
    await reveal.focus();
    await page.keyboard.press('Space');
    assert.equal(await card.count(),0,'unavailable settings fail closed on reveal');
    await page.evaluate(()=>{delete DCBRuntimeSettingsCache.source;});
    await hover('#title');
    await tick(600);
    await page.evaluate(()=>{
      const read=DCBRuntimeSettingsCache.get;
      DCBRuntimeSettingsCache.get=async (...args)=>{
        const value=await read(...args);
        DCBRuntimeSettingsCache.get=read;
        return new Promise(resolve=>{window.releaseSettings=()=>resolve(value);});
      };
    });
    await reveal.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await hover('#comments');
    await tick(600);
    await page.evaluate(()=>releaseSettings());
    assert.equal(await reveal.count(),1,'a delayed reveal cannot populate the replacement card');
    assert.doesNotMatch(await card.textContent(),/Secret|Fixture title|인기투표/);
    await page.keyboard.press('Escape');
    for(const cancel of ['previewEnabled','previewLiteEnabled','visibilitychange','pagehide','Escape']){
      await away();
      await hover('#title');
      await tick(599);
      if(cancel==='Escape') await page.keyboard.press('Escape');
      else await page.evaluate(reason=>{
        if(reason.startsWith('preview')) update(reason,false);
        else (reason==='pagehide'?window:document).dispatchEvent(new Event(reason));
      },cancel);
      await tick(1);
      assert.equal(await card.count(),0,cancel);
      if(cancel.startsWith('preview'))await page.evaluate(key=>update(key,true),cancel);
    }
    assert.deepEqual(await reads(),['GET','POST','POST']);
    // The background may decline a permit without contacting the server.
    // Its wait begins after the hover deadline and can be cancelled.
    await page.evaluate(()=>update('previewLiteDelay',5.1));
    const newPost=async no=>{
      await page.evaluate(no=>{
        document.querySelector('#title').href='https://gall.dcinside.com/board/view/?id=fixture&no='+no;
        window.gateWait=800;
      },no);
      await away();
      await tick(5000);
      await hover('#title');
      await tick(5100);
    };
    await newPost(8);
    assert.equal(await card.getAttribute('aria-busy'),'true');
    assert.match(await card.textContent(),/디시인사이드 서버에서 연속 요청을 제한할 수 있어.*양해 부탁드립니다/);
    assert.equal((await reads()).length,4);
    await tick(799);
    assert.equal((await reads()).length,4);
    await page.keyboard.press('Escape');
    await tick(1);
    assert.equal((await reads()).length,4);
    await newPost(9);
    assert.equal((await reads()).length,5);
    await tick(800);
    assert.equal((await reads()).length,6);
    assert.equal(await reveal.count(),1);
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{
      update('keywordBlockEnabled',false);
      update('keywordHideCategories',{});
      const send=chrome.runtime.sendMessage;
      const text=JSON.stringify({total_cnt:1001,comments:Array.from({length:1001},(_,i)=>({
        no:String(i+1),user_id:'actor',name:'Tester',memo:i===990?'secret tail':'comment '+i
      }))});
      chrome.runtime.sendMessage=(m,cb)=>{
        if(m.method!=='POST')return send(m,cb);
        messages.push(m);
        cb({ok:true,status:200,text,finalUrl:m.url});
      };
      window.slices=0;
      Object.defineProperty(window,'scheduler',{configurable:true,value:{yield(){
        slices++;
        return new Promise(resolve=>window.resumeSlice=resolve);
      }}});
    });
    await newPost(10);
    await tick(800);
    assert.equal(await page.evaluate(()=>slices),1);
    assert.equal(await card.locator('.dcbpv-comment-item').count(),0);
    await page.keyboard.press('Escape');
    await page.evaluate(()=>resumeSlice());
    await tick(100);
    assert.equal(await page.evaluate(()=>slices),1,'aborted batch must not continue');
    assert.equal(await card.count(),0);
    await page.evaluate(()=>Object.defineProperty(window,'scheduler',{value:undefined}));
    await newPost(11);
    await tick(800);
    await tick(1000);
    assert.equal(await card.locator('.dcbpv-comment-item').count(),1001);
    assert.equal(await card.locator('.dcb-lite-comments').getAttribute('aria-busy'),'false');
    assert.equal(await reveal.count(),1);
    assert.doesNotMatch(await card.textContent(),/secret tail/);
    await reveal.evaluate(button=>button.scrollIntoView({block:'center'}));
    await reveal.click();
    assert.match(await card.textContent(),/secret tail/);
    assert.deepEqual((await reads()).slice(6),['GET','GET','POST','GET','GET','POST']);
    // Changing the setting closes the old card and discards its timer.
    const delay = seconds=>page.evaluate(value=>update('previewLiteDelay',value),seconds);
    const destination=async no=>{
      await away();
      await page.evaluate(no=>{
        const url='https://gall.dcinside.com/board/view/?id=fixture&no='+no;
        document.querySelector('#title').href=url;
        document.querySelector('#comments').href=url+'#focus_cmt';
      },no);
    };
    await page.evaluate(()=>{update('blockedKeywords',['fixture title']);update('keywordBlockEnabled',true);});
    await destination(12);
    await delay(500);
    await page.emulateMedia({reducedMotion:'no-preference'});
    const before=(await reads()).length;
    await hover('#title');
    const duration=()=>card.locator('.dcb-lite-progress').evaluate(bar=>getComputedStyle(bar,'::after').animationDuration);
    assert.equal(await duration(),'500s');
    await page.clock.fastForward(499999);
    assert.equal((await reads()).length,before);
    await tick(1);
    assert.equal((await reads()).length,before+1);
    assert.equal(await reveal.count(),1);
    await delay(0.3);
    assert.equal(await card.count(),0);
    await hover('#comments');
    assert.equal(await duration(),'0.3s');
    await tick(299);
    assert.equal(await reveal.count(),0);
    await tick(1);
    assert.equal(await reveal.count(),1);
    assert.equal((await reads()).length,before+1,'cached mode switch respects the chosen duration');
    await delay(500);
    await destination(13);
    await hover('#title');
    await tick(100);
    // Each new target must wait its own hover duration, but no second timer.
    for(const [no,seconds,selector] of [[16,0.1,'#comments'],[18,undefined,'#title'],
        [19,0.6,'#comments'],[20,4.9,'#title'],[21,5,'#comments']]){
      await delay(seconds);
      assert.equal(await card.count(),0);
      await destination(no);
      const count=(await reads()).length;
      await hover(selector);
      await tick((seconds ?? 0.6)*1000-1);
      assert.equal((await reads()).length,count);
      await tick(1);
      assert.equal((await reads()).length,count+1,String(seconds));
      assert.equal(await page.evaluate(()=>messages.at(-1).previewLiteInstant),true);
      assert.doesNotMatch(await card.textContent(),/초 남음/);
      assert.equal(await reveal.count(),1);
    }
    // A different tab can still impose a wait when the delay exceeds 5 s.
    await delay(5.1);
    await destination(22);
    await page.evaluate(()=>{window.gateWait=4500;});
    const paced=(await reads()).length;
    await hover('#title');
    await tick(5099);
    assert.equal((await reads()).length,paced);
    await tick(1);
    assert.equal(await page.evaluate(()=>messages.at(-1).previewLiteInstant),undefined);
    assert.equal(await card.getAttribute('data-phase'),'fetch');
    assert.match(await card.textContent(),/약 5초 남음/);
    await tick(1000);
    assert.match(await card.textContent(),/약 4초 남음/);
    await tick(3499);
    assert.equal((await reads()).length,paced+1);
    await tick(1);
    assert.equal((await reads()).length,paced+2);
    assert.equal(await reveal.count(),1);
    await delay(0);
    await destination(14);
    await hover('#comments');
    assert.equal((await reads()).length,paced+3,'zero starts the next article without advancing the clock');
    assert.equal(await page.evaluate(()=>messages.at(-1).previewLiteInstant),true);
    assert.doesNotMatch(await card.textContent(),/초 남음/);
    assert.equal(await reveal.count(),1);
    await page.keyboard.press('Escape');
    await hover('#title');
    await tick(1);
    assert.equal(await reveal.count(),1,'zero also applies to cached titles');
    await page.keyboard.press('Escape');
    await page.clock.fastForward(500000);
    assert.equal((await reads()).length,paced+3,'cancelled long timer never reads');
    // Hold the article and filter responses independently. No clock advance
    // is needed for either read, and no unfiltered content may be painted.
    await destination(15);
    await page.evaluate(()=>{
      const send=chrome.runtime.sendMessage;
      chrome.runtime.sendMessage=(m,cb)=>{
        if(m.method!=='GET')return send(m,cb);
        messages.push(m);
        window.releaseArticle=()=>cb({ok:true,status:200,finalUrl:m.url,
          text:'<meta property="og:title" content="Fixture title"><div class="gall_writer" data-uid="tester"></div><div class="write_div">Private body</div><span id="comment_total_15">0</span>'});
      };
      window.DCBUserBlockStore={getAllTokens(){throw Error('unexpected write path');},
        getAllTokensReadOnly:()=>new Promise(resolve=>{window.releaseRules=()=>resolve([]);})};
    });
    await hover('#title');
    assert.equal((await reads()).length,paced+4);
    assert.equal(await page.evaluate(()=>typeof releaseRules),'function','checking rules during GET');
    await hover('#comments');
    assert.equal(await card.getAttribute('data-mode'),'comments');
    assert.equal(await page.evaluate(()=>messages.some(m=>m.type==='dcb.cancelFetch')),false);
    await page.evaluate(()=>releaseArticle());
    assert.doesNotMatch(await card.textContent(),/Private body|Fixture title/);
    await page.evaluate(()=>{delete window.DCBUserBlockStore;releaseRules();});
    assert.equal(await reveal.count(),1);
    await reveal.click();
    assert.equal(await card.locator('.dcb-lite-article,.dcb-lite-votes').count(),0);
    assert.match(await card.textContent(),/Fixture title/);
    await page.keyboard.press('Escape');
    await hover('#title');
    assert.equal(await reveal.count(),1,'cached instant re-entry rechecks the keyword');
    await reveal.click();
    assert.match(await card.textContent(),/Private body/);
    const parts=card.locator('.dcb-lite-title,.dcb-lite-article,.dcb-lite-comments,.dcb-lite-votes');
    assert.deepEqual(await parts.evaluateAll(nodes=>[nodes[0].closest('#dcb-preview-lite'),...nodes].map(n=>getComputedStyle(n).animationName)),
      Array(5).fill('none'),'zero has no card or content fades, even with normal motion');
    assert.equal((await reads()).length,paced+4,'direct mode switch and reopen reuse one GET');
    await page.keyboard.press('Escape');
    await destination(17);
    await page.evaluate(()=>{
      chrome.runtime.sendMessage=(m,cb)=>cb({ok:false,status:0,liteCooldownMs:118001});
    });
    await hover('#title');
    assert.match(await card.textContent(),/디시인사이드 서버.*119초.*양해 부탁드립니다/);
    assert.doesNotMatch(await card.textContent(),/Private body|Fixture title/);
    await delay(undefined);
    await away();
    await hover('#title');
    assert.equal(await duration(),'0.6s');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors,[]);
  });
}
