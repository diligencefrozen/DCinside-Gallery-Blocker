const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const test = require('node:test');
const {chromium, firefox} = require('playwright');

// Optional characterization of the pre-fix source, using identical synthetic data.
const baseline = process.env.DCB_PREVIEW_BASELINE;
const read = file => baseline
  ? execFileSync('git', ['show', `${baseline}:${file}`], {encoding:'utf8', maxBuffer:4*1024*1024})
  : fs.readFileSync(file, 'utf8');
const out = path.resolve('test-results/preview-activity', baseline ? 'before' : 'after');
fs.mkdirSync(out, {recursive:true});

async function fixture(type, token = true, heavy = false) {
  const browser = await type.launch({headless:true, executablePath:type.executablePath()});
  const page = await browser.newPage({viewport:{width:1100,height:800}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => r.fulfill({contentType:'text/html', body:'<!doctype html><html><body></body></html>'}));
  await page.goto('https://gall.dcinside.com/board/lists/?id=fixture');
  await page.evaluate(({token,heavy}) => {
    window.previewEnabled = true; window.PREVIEW_COMMENT_DEBUG = false;
    if (token) document.cookie = 'ci_c=synthetic';
    window.signalCalls = 0; window.candidates = new Set(); window.requestedUids = []; window.held = [];
    window.signalMode = 'success';
    const listeners = [], sync = {dcbShowWriterActivity:true, dcbImageAccountRules:{enabled:false}, showUidBadge:false, showMemberIpInfo:false,userMemoEnabled:heavy};
    const local = {userMemos:{'uid:fixtureuser':{memo:'성능 검사 메모'}}};
    if(heavy==='profile'){
      Object.assign(sync,{userMemoEnabled:true,showUidBadge:true,showMemberIpInfo:true,keywordHideEnabled:true,hiddenKeywords:['숨김'],dcbImageAccountRules:{enabled:true}});
      local.dcbImageAccountSignalCache={};
      for(let i=0;i<100;i++){
        local.userMemos['uid:fixture'+i]={memo:'성능 검사 메모 '+i};
        local.dcbImageAccountSignalCache['fixture'+i]={checkedAt:Date.now(),posts:50,comments:100};
      }
    }
    const get = store => async (keys, cb) => {const result = {...keys,...store}; cb?.(result); return result;};
    window.chrome = {storage:{sync:{get:get(sync)},local:{get:get(local),set:async p=>Object.assign(local,p)},onChanged:{addListener:f=>listeners.push(f)}},runtime:{onMessage:{addListener(){}},sendMessage(m,cb){
      if(m.type==='dcb.activityCandidates'){m.uids.forEach(uid=>candidates.add(uid));cb?.({ok:true});}
      else if(m.type==='dcb.accountSignal'){
        signalCalls++; requestedUids.push(m.uid);
        if(signalMode==='hold')held.push(cb);
        else cb?.(signalMode==='budget'?{ok:false,reason:'BUDGET',retryAfterMs:600000}:{ok:true,posts:71,comments:83});
      } else cb?.({ok:false});
    }}};
    window.DCBRuntimeSettingsCache = {get:get(sync),onChanged:chrome.storage.onChanged};
  }, {token,heavy});
  await page.addStyleTag({content:read('src/content/appearance/writer-layout.css')});
  if (!baseline) await page.addStyleTag({content:read('src/content/appearance/ice-glass.css')});
  if (!baseline || execFileSync('git',['ls-tree','--name-only',baseline,'src/shared/settings-schema.js']).length) {
    await page.addScriptTag({content:read('src/shared/settings-schema.js')});
  }
  for(const file of ['shared/dom-mutation-bus','shared/keyword-matcher','content/user/writer-layout','content/image/image-account-filter','content/user/account-activity-blocker']) {
    let content = read('src/'+file+'.js');
    if(heavy==='profile' && file.endsWith('writer-layout')) content=content.replace(/\}\)\(\);\s*$/,'const measuredFit=fitWriter;fitWriter=function(w){globalThis.previewFitCalls=(globalThis.previewFitCalls||0)+1;return measuredFit(w)};})();');
    if(file.endsWith('account-activity-blocker')) content = content.replace(/\}\)\(\);\s*$/, 'window.activityTest={state:()=>({queued:uidQueue.size,timer:!!queueWakeTimer,targets:[...uidQueue.values()].reduce((n,e)=>n+e.targets.size,0)})};})();');
    await page.addScriptTag({content});
  }
  if(heavy)await page.addScriptTag({content:read('src/content/user/user-memo.js')});
  const source = read('src/content/core/content_script.js');
  await page.addScriptTag({content:source.slice(source.indexOf('(function dcBlockPostPreview(){')).replace(/\}\)\(\);\s*$/, 'window.pv={renderPreview,closePreview,commentRecordsToHtml,decoratePreviewReplyActions,preparePreviewPresentation,applyPreviewFeatureBridge};})();')});
  await page.evaluate(() => {
    window.makePost = (n=50, uid='fixtureuser') => {
      const url=location.origin+'/board/view/?id=fixture&no=1';
      const records=Array.from({length:n},(_,i)=>({no:String(i+1),name:'테스트 작성자 '+(i+1),user_id:uid==='unique'?'fixture'+(i%100):uid,memo:'익명화된 회귀 검사 댓글입니다.',reg_date:'2026.11.13 12:34:56',depth:0}));
      return {url,title:'미리보기 댓글 레이아웃 검증',articleHTML:'<p>활동량과 날짜는 오른쪽, 작성자 이름은 왼쪽에 표시합니다.</p>',commentsHTML:pv.commentRecordsToHtml(records,url),counts:{}};
    };
    window.openPost = (n,uid) => {window.fixturePost=makePost(n,uid);pv.renderPreview(fixturePost)};
  });
  return {browser,page,errors};
}

for(const [engine,type] of Object.entries({chromium,firefox})) {
  test(`${engine}: scrolling partial comments keeps the composer asleep`,async t=>{
    const {browser,page,errors}=await fixture(type);t.after(()=>browser.close());
    await page.evaluate(()=>openPost(160));
    await page.waitForFunction(()=>document.querySelectorAll('.dcbpv-comment-item').length===80);
    await page.evaluate(()=>{const scroll=document.querySelector('.dcbpv-scroll');scroll.scrollTop=scroll.scrollHeight});
    await page.waitForFunction(()=>document.querySelectorAll('.dcbpv-comment-item').length>80);
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.dcbpv-comment-item').count(),96,'automatic paging adds a small batch');
    assert.equal(await page.locator('iframe').count(),0,'the provisional list bottom must not wake the native editor');
    await page.locator('.dcbpv-comment-html > button').evaluate(button=>button.click());
    assert.equal(await page.locator('.dcbpv-comment-item').count(),160,'explicit more preserves the 80-row page size');
    await page.evaluate(()=>{const scroll=document.querySelector('.dcbpv-scroll');scroll.scrollTop=scroll.scrollHeight});
    await page.waitForSelector('.dcbpv-composer iframe',{state:'attached'});
    await page.evaluate(()=>{pv.closePreview();const data=makePost(2000);data.url=data.url.replace('no=1','no=2');pv.renderPreview(data)});
    await page.waitForFunction(()=>document.querySelectorAll('.dcbpv-comment-item').length===80);
    assert.equal(await page.locator('iframe').count(),0);
    await page.locator('.dcbpv-reply-button').first().click();
    await page.waitForSelector('.dcbpv-composer iframe',{state:'attached'});
    await page.evaluate(()=>pv.closePreview());
    assert.equal(await page.locator('iframe').count(),0);
    assert.deepEqual(errors,[]);
  });
  test(`${engine}: preview continuous wheel profile`,{skip:!process.env.DCB_PREVIEW_SCROLL_PROFILE},async t=>{
    const {browser,page,errors}=await fixture(type,true,'profile');t.after(()=>browser.close());
    const samples=[];
    const ab=process.env.DCB_PREVIEW_BLUR_AB;
    for(const variant of (ab==='reverse'?['no-blur','normal']:ab?['normal','no-blur']:['normal','normal','normal'])){
      await page.evaluate(variant=>{
        window.wheelPost=makePost(2000,'unique');
        const image='<img width="64" height="64" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2264%22 height=%2264%22%3E%3Crect width=%2264%22 height=%2264%22 fill=%22teal%22/%3E%3C/svg%3E">';
        wheelPost.commentsHTML=wheelPost.commentsHTML.replaceAll('익명화된 회귀 검사 댓글입니다.','댓글 '+image);
        pv.renderPreview(wheelPost);
        if(variant==='no-blur'){const st=document.createElement('style');st.id='fixture-no-blur';st.textContent='#dcb-preview-overlay,#dcb-preview-overlay::before{backdrop-filter:none!important}';document.head.append(st);}
      },variant);
      await page.waitForFunction(()=>document.querySelectorAll('.dcbpv-comment-item').length>=80);
      await page.waitForTimeout(500);
      await page.mouse.move(550,400);
      await page.evaluate(()=>{
        window.previewFitCalls=0;window.wheelStats={frames:[],longTasks:[],mutations:0};
        const data=wheelStats;let last=performance.now();
        const tick=now=>{data.frames.push(now-last);last=now;data.raf=requestAnimationFrame(tick)};data.raf=requestAnimationFrame(tick);
        data.mo=new MutationObserver(rs=>data.mutations+=rs.length);data.mo.observe(document.querySelector('#dcb-preview-overlay'),{childList:true,subtree:true,attributes:true});
        if(PerformanceObserver.supportedEntryTypes.includes('longtask')){data.po=new PerformanceObserver(es=>data.longTasks.push(...es.getEntries().map(e=>e.duration)));data.po.observe({type:'longtask'});}
      });
      for(let i=0;i<40;i++){await page.mouse.wheel(0,600);await page.waitForTimeout(30);}
      await page.waitForTimeout(250);
      const sample=await page.evaluate(()=>{
        const data=wheelStats;cancelAnimationFrame(data.raf);data.mo.disconnect();data.po?.disconnect();
        const frames=data.frames.sort((a,b)=>a-b),scroll=document.querySelector('.dcbpv-scroll');
        return {p95:frames[Math.floor(frames.length*.95)],maxFrame:Math.max(...frames),slowFrames:frames.filter(x=>x>50).length,frames:frames.length,longTasks:data.longTasks,mutations:data.mutations,fitCalls:previewFitCalls,rows:document.querySelectorAll('.dcbpv-comment-item').length,scrollTop:scroll.scrollTop,iframes:document.querySelectorAll('iframe').length,requests:signalCalls};
      });
      samples.push({variant,...sample});
      assert.ok(sample.scrollTop>10000,'wheel input advances through the preview');if(!baseline)assert.equal(sample.iframes,0);assert.equal(sample.requests,0);
      await page.evaluate(()=>{pv.closePreview();document.getElementById('fixture-no-blur')?.remove()});
      await page.waitForTimeout(150);
    }
    fs.writeFileSync(path.join(out,engine+'-wheel'+(ab==='reverse'?'-ab-reverse':ab?'-ab':'')+'.json'),JSON.stringify({browser:browser.version(),samples},null,2));
    assert.deepEqual(errors,[]);
  });
  test(`${engine}: preview interaction profile`,{skip:!process.env.DCB_PREVIEW_INTERACTION_PROFILE},async t=>{
    const {browser,page,errors}=await fixture(type,true,'profile');t.after(()=>browser.close());
    const samples=[];
    await page.evaluate(()=>{
      window.rectReads=0;window.scrollReads=0;
      const rect=Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect=function(){rectReads++;if(this.matches('.dcbpv-scroll'))scrollReads++;return rect.call(this)};
      const image='<img width="64" height="64" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2264%22 height=%2264%22%3E%3Crect width=%2264%22 height=%2264%22 fill=%22teal%22/%3E%3C/svg%3E">';
      window.profileData=makePost(2000,'unique');
      let i=0;profileData.commentsHTML=profileData.commentsHTML.replaceAll('익명화된 회귀 검사 댓글입니다.',()=>`${i++%5?'일반 댓글':'숨김'} ${image}`);
    });
    for(let run=0;run<3;run++){
      const started=Date.now();
      const open=await page.evaluate(()=>{const start=performance.now();pv.renderPreview(profileData);return performance.now()-start});
      await page.waitForFunction(()=>document.querySelectorAll('.dcbpv-comment-item').length>=80);
      const firstCommentsMs=Date.now()-started;
      await page.waitForTimeout(350);
      const cdp=engine==='chromium'?await page.context().newCDPSession(page):null;
      if(cdp)await cdp.send('Performance.enable');
      const before=cdp?Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value])):null;
      const sample=await page.evaluate(async()=>{
        rectReads=scrollReads=0;const pages=[];
        for(let i=0;i<3;i++){
          const start=performance.now();document.querySelector('.dcbpv-comment-html > button').click();
          const clickMs=performance.now()-start;
          await new Promise(r=>setTimeout(r,250));
          pages.push(clickMs);
        }
        const frames=[];let previous=performance.now();
        await new Promise(resolve=>requestAnimationFrame(function tick(now){frames.push(now-previous);previous=now;document.querySelector('.dcbpv-scroll').scrollTop+=12;if(frames.length<30)requestAnimationFrame(tick);else resolve()}));
        frames.sort((a,b)=>a-b);
        return {pages,rectReads,scrollReads,p95FrameMs:frames[Math.floor(frames.length*.95)],rows:document.querySelectorAll('.dcbpv-comment-item').length,hidden:document.querySelectorAll('.dcbpv-comment-item.dcbpv-filter-hidden').length,iframes:document.querySelectorAll('iframe').length,requests:signalCalls};
      });
      const after=cdp?Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value])):null;
      if(cdp){sample.layoutMs=(after.LayoutDuration-before.LayoutDuration)*1000;sample.layouts=after.LayoutCount-before.LayoutCount;await cdp.detach();}
      samples.push({run,openMs:open,firstCommentsMs,...sample});
      assert.equal(sample.rows,320);assert.equal(sample.iframes,0);assert.equal(sample.requests,0);
      assert.equal(sample.hidden,64,'keyword hiding remains applied to each appended page');
      if(!baseline)assert.ok(sample.scrollReads<=6,'one viewport measurement per immediate/delayed media batch');
      await page.evaluate(()=>pv.closePreview());
      await page.waitForTimeout(100);
    }
    fs.writeFileSync(path.join(out,engine+'-interaction.json'),JSON.stringify({browser:browser.version(),samples},null,2));
    assert.deepEqual(errors,[]);
  });
  test(`${engine}: incremental memo work stays scoped to added comments`,async t=>{
    const {browser,page,errors}=await fixture(type,true,true);t.after(()=>browser.close());
    const results=[];
    for(const count of [50,500,2000]) {
      await page.evaluate(count=>{pv.closePreview();openPost(count);document.querySelector('.dcbpv-comment-html').innerHTML=fixturePost.commentsHTML;},count);
      await page.waitForTimeout(350);
      const result=await page.evaluate(async count=>{
        const overlay=document.querySelector('#dcb-preview-overlay'),list=overlay.querySelector('.dcbpv-comment-list');
        const template=document.createElement('template');template.innerHTML=makePost(80).commentsHTML;
        const added=[...template.content.querySelectorAll('.dcbpv-comment-item')];
        for(const [i,row] of added.entries())row.dataset.dcbpvNativeId=String(count+1+i);
        list.append(...added);
        const original=DCBUserMemo;
        let visited=0,ms=0,globalQueries=0;
        window.DCBUserMemo={refresh(root){visited+=root.querySelectorAll('.gall_writer').length;const t=performance.now();original.refresh(root);ms+=performance.now()-t;}};
        if(original.refreshMany)window.DCBUserMemo.refreshMany=roots=>{
          visited+=roots.reduce((n,root)=>n+root.querySelectorAll('.gall_writer').length,0);
          const t=performance.now();original.refreshMany(roots);ms+=performance.now()-t;
        };
        const query=Document.prototype.querySelectorAll;
        Document.prototype.querySelectorAll=function(selector){if(selector.includes('dcb-writer-enhanced'))globalQueries++;return query.call(this,selector)};
        try {await pv.applyPreviewFeatureBridge(overlay,fixturePost,null,added)}
        finally {window.DCBUserMemo=original;Document.prototype.querySelectorAll=query;}
        return {count,added:80,visited,globalQueries,memoMs:ms};
      },count);
      results.push(result);
      if(!baseline){assert.equal(result.visited,80);assert.equal(result.globalQueries,0);}
    }
    fs.writeFileSync(path.join(out,engine+'-incremental-memo.json'),JSON.stringify({browser:browser.version(),results},null,2));
    assert.deepEqual(errors,[]);
  });
  test(`${engine}: preview activity layout, late token and warm reopen`, async t => {
    const {browser,page,errors}=await fixture(type,false); t.after(()=>browser.close());
    await page.evaluate(()=>openPost(50));
    await page.waitForSelector('.dcb-activity-badge[title*="세션 토큰 없음"]');
    assert.equal(await page.evaluate(()=>signalCalls),0);
    if(baseline){await page.screenshot({path:path.join(out,engine+'-layout.png')});return;}
    assert.equal(await page.locator('.dcbpv-comment-meta > .dcb-activity-badge').count(),0);
    await page.evaluate(()=>{document.cookie='ci_c=synthetic';});
    await page.locator('.dcbpv-comment-item .gall_writer').first().hover();
    await page.waitForSelector('.dcbpv-comment-actions > [data-dcb-writer-activity="글 71 · 댓 83"]');
    assert.equal(await page.evaluate(()=>signalCalls),1);
    const layout=await page.evaluate(()=>[...document.querySelectorAll('.dcbpv-comment-meta')].slice(0,4).map(meta=>{
      const writer=meta.querySelector('.gall_writer').getBoundingClientRect(), actions=meta.querySelector('.dcbpv-comment-actions').getBoundingClientRect();
      return {left:writer.left<actions.left,sameLine:Math.abs(writer.top-actions.top)<10,children:meta.children.length};
    }));
    assert.ok(layout.every(row=>row.left && row.sameLine && row.children===2),JSON.stringify(layout));
    await page.screenshot({path:path.join(out,engine+'-layout.png')});
    await page.evaluate(()=>{
      const overlay=document.querySelector('#dcb-preview-overlay');
      window.replyBefore=overlay.querySelector('[data-act=compose-reply]');
      replyBefore.focus();
      pv.decoratePreviewReplyActions(overlay);pv.preparePreviewPresentation(overlay);
    });
    assert.equal(await page.evaluate(()=>document.activeElement===replyBefore && replyBefore.isConnected),true);
    for(let i=0;i<20;i++) {
      await page.evaluate(()=>{pv.closePreview();openPost(50);});
      await page.waitForSelector('.dcbpv-comment-actions > [data-dcb-writer-activity="글 71 · 댓 83"]');
    }
    assert.equal(await page.evaluate(()=>signalCalls),1,'warm reopen must reuse cached activity');
    await page.setViewportSize({width:420,height:750});
    await page.evaluate(()=>Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{}))));
    await page.screenshot({path:path.join(out,engine+'-mobile.png')});
    assert.equal(await page.evaluate(()=>{const panel=document.querySelector('.dcbpv-panel');return !panel || panel.scrollWidth<=panel.clientWidth+1;}),true);
    await page.evaluate(()=>pv.closePreview());
    assert.equal(await page.locator('#dcb-preview-overlay,iframe').count(),0);
    assert.deepEqual(await page.evaluate(()=>activityTest.state()),{queued:0,timer:false,targets:0});
    assert.deepEqual(errors,[]);
  });

  test(`${engine}: closed preview releases budget waits and late requests`,{skip:!!baseline},async t=>{
    const {browser,page,errors}=await fixture(type);t.after(()=>browser.close());
    await page.evaluate(()=>{signalMode='budget';openPost(50);});
    await page.waitForSelector('.dcb-activity-badge[title*="요청 예산 대기"]');
    await page.evaluate(()=>pv.closePreview());
    assert.deepEqual(await page.evaluate(()=>activityTest.state()),{queued:0,timer:false,targets:0});
    assert.equal(await page.evaluate(()=>signalCalls),1);
    // Use a fresh page context so the real global budget cooldown remains intact.
    const second=await fixture(type);t.after(()=>second.browser.close());
    await second.page.evaluate(()=>{signalMode='hold';openPost(50);});
    await second.page.waitForFunction(()=>held.length===1);
    await second.page.evaluate(()=>{pv.closePreview();openPost(50);});
    await second.page.waitForTimeout(150);
    await second.page.evaluate(()=>held.shift()({ok:true,posts:71,comments:83}));
    await second.page.waitForSelector('.dcbpv-comment-actions > [data-dcb-writer-activity="글 71 · 댓 83"]');
    assert.equal(await second.page.evaluate(()=>signalCalls),1);
    await second.page.evaluate(()=>pv.closePreview());
    assert.deepEqual(await second.page.evaluate(()=>activityTest.state()),{queued:0,timer:false,targets:0});
    assert.deepEqual([...errors,...second.errors],[]);
  });

  test(`${engine}: repeated comment decoration remains dormant`,async t=>{
    const {browser,page,errors}=await fixture(type);t.after(()=>browser.close());
    const results=[];
    for(const count of [50,500,2000]){
      const result=await page.evaluate(count=>{
        const root=document.createElement('div');
        root.innerHTML=makePost(count).commentsHTML;
        pv.decoratePreviewReplyActions(root);
        const reply=root.querySelector('[data-act=compose-reply]');
        const observer=new MutationObserver(()=>{});observer.observe(root,{subtree:true,childList:true,attributes:true,characterData:true});
        const ms=[];
        for(let i=0;i<5;i++){const start=performance.now();pv.decoratePreviewReplyActions(root);ms.push(performance.now()-start);}
        const mutations=observer.takeRecords().length;observer.disconnect();
        ms.sort((a,b)=>a-b);
        const sameReply=reply===root.querySelector('[data-act=compose-reply]');
        const first=root.querySelector('.dcbpv-comment-item'),duplicate=first.cloneNode(true);
        first.parentElement.appendChild(duplicate);
        pv.decoratePreviewReplyActions(root,[duplicate]);
        return {count,medianMs:ms[2],maxMs:ms[4],mutations,sameReply,duplicatesBlocked:!first.querySelector('[data-act=compose-reply]')&&!duplicate.querySelector('[data-act=compose-reply]')};
      },count);
      results.push(result);
      if(!baseline){assert.equal(result.mutations,0);assert.equal(result.sameReply,true);assert.equal(result.duplicatesBlocked,true);}
    }
    fs.writeFileSync(path.join(out,engine+'-decoration.json'),JSON.stringify({browser:browser.version(),samples:5,results},null,2));
    // Normal rendering must keep a large comment list paged and the composer asleep.
    await page.evaluate(()=>openPost(2000));
    await page.waitForSelector('.dcbpv-comment-item');
    const mounted=await page.locator('.dcbpv-comment-item').count();
    assert.ok(mounted>=80 && mounted<=160,`mounted ${mounted} of 2000`);
    assert.equal(await page.locator('iframe').count(),0);
    await page.evaluate(()=>pv.closePreview());
    assert.deepEqual(errors,[]);
  });

  test(`${engine}: pagination registers all UIDs without waking offscreen lookups`,{skip:!!baseline},async t=>{
    const {browser,page,errors}=await fixture(type);t.after(()=>browser.close());
    await page.evaluate(()=>openPost(2000,'unique'));
    await page.waitForFunction(()=>candidates.size===80);
    await page.waitForFunction(()=>signalCalls>0);
    const before=await page.evaluate(()=>{
      const row=document.querySelector('.dcbpv-comment-item');
      window.savedReply=row.querySelector('[data-act=compose-reply]');
      window.savedTime=row.querySelector('.dcbpv-time');
      window.addedCount=0;
      document.addEventListener('dcb-preview-content',e=>{if(e.detail.addedRows)addedCount=e.detail.addedRows.length;});
      return signalCalls;
    });
    assert.ok(before>0 && before<20,`offscreen calls: ${before}`);
    await page.evaluate(()=>document.querySelector('.dcbpv-comment-html > button').click());
    await page.waitForFunction(()=>candidates.size===100);
    assert.equal(await page.evaluate(()=>addedCount),80);
    assert.equal(await page.locator('.dcbpv-comment-item').count(),160);
    const requested=await page.evaluate(()=>requestedUids);
    // Candidate registration precedes asynchronous viewport delivery. Initial
    // visible lookups may still finish after append; appended UIDs must sleep.
    assert.ok(requested.length<20 && requested.every(uid=>Number(uid.slice(7))<80));
    assert.equal(new Set(requested).size,requested.length,'duplicate UID lookup');
    assert.equal(await page.evaluate(()=>savedReply.isConnected && savedTime.isConnected && !savedTime.textContent.includes('글 71')),true);
    await page.evaluate(()=>pv.closePreview());
    assert.deepEqual(await page.evaluate(()=>activityTest.state()),{queued:0,timer:false,targets:0});
    assert.deepEqual(errors,[]);
  });
}
