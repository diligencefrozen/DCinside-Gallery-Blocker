const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { chromium, firefox } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

for (const engine of [chromium,firefox]) test(engine.name()+' full and Lite preview triggers, modes and dismissal', async () => {
  const executablePath = engine===chromium && process.env.CHROME_PATH || engine.executablePath();
  const browser = await engine.launch({ headless: true, executablePath });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 750 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const listUrl = 'https://gall.dcinside.com/board/lists/?id=test';
    const listHtml = `<table class="gall_list"><tbody>
      <tr class="ub-content"><td class="gall_tit"><a id="title" href="https://gall.dcinside.com/board/view/?id=test&no=1">First title</a> <a id="comments" class="reply_numbox" href="https://gall.dcinside.com/board/view/?id=test&no=1#focus_cmt"><span class="reply_num">[2]</span></a></td></tr>
      <tr class="ub-content"><td class="gall_tit"><a id="nestedtitle" href="https://gall.dcinside.com/board/view/?id=test&no=2"><b>Nested title</b> <span id="nestedcomment" class="reply_num">[2]</span></a></td></tr>
    </tbody></table>`;
    await page.route('**/*', route => route.fulfill({contentType:'text/html',
      body:route.request().url() === listUrl ? listHtml : '<!doctype html>'}));
    await page.goto(listUrl);
    await page.clock.install();
    await page.evaluate(() => {
      window.calls = [];
      const get = (defaults, cb) => {
        const values = {...defaults,previewCommentBadges:true,previewRelativeTime:true,...window.rules};
        cb?.(values);
        return Promise.resolve(values);
      };
      window.chrome = {
        storage: { local: { get }, sync: { get, set: async () => {} }, onChanged: { addListener() {} } },
        runtime: { sendMessage(message, cb) {
          calls.push(message);
          if (message.type !== 'dcb.fetchText') return cb?.({ ok: true });
          if (window.adult) return cb({ok:true,status:200,finalUrl:message.url,text:'<body>성인 인증이 필요합니다.</body>'});
          if (window.offline) return cb({ok:false,status:0,networkFailure:true,error:'private error details'});
          if (window.readStatus) return cb({ok:false,status:window.readStatus,error:'fixture read failure'});
          const body = message.method === 'POST'
            ? JSON.stringify({ total_cnt: 2, comments: [
              { no: '1', name: 'Alice', user_id:'writer', reg_date:new Date(Date.now()-120000).toISOString(), memo: 'First comment', depth: '0' },
              { no: window.nextId || '2', name: 'Writer', user_id:'other', reg_date:'2026.02.30 12:00:00', memo: 'Second comment', depth: '0' }
            ] })
            : '<html><head><meta property="og:title" content="Article fixture"></head><body><div class="gallview"><div class="gallview_head"><div class="gall_writer" data-nick="Writer" data-uid="writer"><span class="nickname">Writer</span></div></div><div class="write_div"><p>Article text</p></div><div class="comment_wrap"><span class="comment_count">전체 댓글 <span id="comment_total_1">2</span>개</span></div></div><input id="e_s_n_o" value="testtoken"></body></html>';
          setTimeout(() => cb({ ok: true, status: 200, finalUrl: message.method === 'GET' && !message.previewLite
            ? 'https://gall.dcinside.com/board/view/?id=test&no=' + (new URL(message.url).searchParams.get('no') || message.url.split('/').pop())
            : message.url, text: body }), 100);
        } }
      };
      window.DCBRuntimeSettingsCache = { get, onChanged: chrome.storage.onChanged };
    });
    await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, '../src/content/core/content_script.js'), 'utf8') });
    const card = page.locator('#dcb-preview-lite');
    const reads = () => page.evaluate(() => calls.filter(message => message.type === 'dcb.fetchText'));
    async function hover(selector, mode) {
      await page.locator(selector).hover();
      await page.clock.runFor(1400);
      assert.equal(await card.getAttribute('data-mode'), mode);
      assert.equal(await card.getAttribute('data-ready'), '1');
      assert.equal(await card.locator('.dcb-lite-expand').count(),1);
      assert.deepEqual(await card.locator('.dcbpv-comment-badge').allTextContents(),['글쓴이']);
      const text = await card.innerText();
      assert.match(text, /Article fixture/);
      assert.match(text, /First comment/);
      assert.equal(text.includes('Article text'), mode === 'article');
      assert.equal(await page.evaluate(() => window.isPreviewLiteOpen), true);
      assert.equal(await card.locator('.dcb-lite-article').count(), mode === 'article' ? 1 : 0);
      assert.equal(await card.locator('.dcb-lite-votes').count(), mode === 'article' ? 1 : 0);
    }
    await hover('#comments .reply_num', 'comments');
    const sortedIds = root => root.locator('.dcbpv-comment-item').evaluateAll(rows=>rows.map(r=>r.dataset.dcbpvNativeId));
    const sort = (root,value) => root.getByRole('combobox',{name:'불러온 댓글 정렬'}).selectOption(value);
    await sort(card,'newest');
    assert.deepEqual(await sortedIds(card),['2','1']);
    await sort(card,'oldest');
    assert.deepEqual(await sortedIds(card),['1','2']);
    assert.deepEqual(await card.locator('.dcbpv-time').allTextContents(),['2분 전','2026.02.30 12:00:00']);
    const exact = await card.locator('.dcbpv-time').first().getAttribute('title');
    assert.match(exact,/T.*Z$/);
    await page.clock.fastForward(60000);
    assert.equal(await card.locator('.dcbpv-time').first().textContent(),'3분 전');
    assert.equal(await card.locator('.dcbpv-time').first().getAttribute('title'),exact);
    // Simulate appending a reply and another root after a sort.
    await sort(card,'newest');
    await card.locator('.dcbpv-comment-list').evaluate(list=>{
      const reply=list.lastElementChild.cloneNode(true);
      reply.dataset.dcbpvNativeId='10';
      reply.dataset.dcbpvNativeParent='2';
      const root=list.lastElementChild.cloneNode(true);
      root.dataset.dcbpvNativeId='11';
      list.append(reply,root);
      window.savedReply=reply;
    });
    await sort(card,'oldest');
    assert.deepEqual(await sortedIds(card),['1','2','10','11']);
    await sort(card,'newest');
    assert.deepEqual(await sortedIds(card),['11','2','10','1']);
    assert.ok(await page.evaluate(()=>window.savedReply.isConnected));
    await card.locator('.dcbpv-comment-list').evaluate(list=>list.append(list.lastElementChild.cloneNode(true)));
    await sort(card,'oldest');
    assert.deepEqual(await sortedIds(card),['1','2','10','11','1']);
    assert.ok(await card.locator('.dcbpv-order').isHidden());
    assert.equal((await reads()).length, 2);
    assert.equal(new URL((await reads())[0].url).hash, '');
    await hover('#title', 'article');
    await hover('#comments', 'comments');
    await hover('#title', 'article');
    assert.equal((await reads()).length, 2, 'same article must reuse complete cache');
    await page.keyboard.press('Escape');
    await page.clock.runFor(5000);
    await hover('#nestedcomment', 'comments');
    await hover('#nestedtitle b', 'article');
    assert.equal((await reads()).length, 4, 'nested reply count must also switch modes without another GET');
    await page.keyboard.press('Escape');
    assert.equal(await card.count(), 0);
    assert.equal(await page.evaluate(() => window.isPreviewLiteOpen), false);
    const overlay = page.locator('#dcb-preview-overlay');
    await page.mouse.move(1,1);
    await hover('#nestedtitle b','article');
    await card.locator('.dcb-lite-expand').click();
    await page.clock.runFor(2000);
    assert.equal(await overlay.getAttribute('data-mode'),'article');
    assert.match(await overlay.innerText(),/Article text/);
    assert.equal(await card.count(),0);
    await page.keyboard.press('Escape');
    for(const selector of ['#title','#comments .reply_num','#nestedcomment']){
      assert.equal(await page.locator(selector).evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',
        {button:2,bubbles:true,cancelable:true,shiftKey:true}))),true,'Shift preserves the browser menu');
    }
    await page.clock.runFor(300);
    assert.equal(await overlay.count(),0);
    async function full(selector, mode) {
      await page.locator(selector).click({ button: 'right' });
      await page.clock.runFor(2000);
      assert.equal(await overlay.getAttribute('data-mode'), mode);
      const text = await overlay.innerText();
      assert.match(text, /Article fixture/);
      assert.match(text, /First comment/);
      assert.equal(text.includes('Article text'), mode === 'article');
      assert.equal(await overlay.locator('.dcbpv-article').count(), mode === 'article' ? 1 : 0);
      assert.equal(await overlay.locator('.dcbpv-vote').count(), mode === 'article' ? 1 : 0);
      assert.equal(await card.count(), 0);
      if (mode === 'comments') {
        await sort(overlay,'newest');
        assert.deepEqual(await sortedIds(overlay),['2','1']);
        await sort(overlay,'source');
        assert.deepEqual(await overlay.locator('.dcbpv-time').allTextContents(),['2분 전','2026.02.30 12:00:00']);
        assert.deepEqual(await overlay.locator('.dcbpv-comment-badge').allTextContents(),['글쓴이']);
        await page.evaluate(()=>window.nextId='3');
        const before=(await reads()).length;
        const reload=overlay.locator('.dcbpv-comments-actions [data-act=reload]');
        assert.equal(await reload.textContent(),'댓글만 새로고침');
        await reload.click();
        await page.clock.runFor(2000);
        assert.deepEqual((await reads()).slice(before).map(m=>m.method),['POST']);
        assert.match(await overlay.innerText(),/댓글을 갱신했습니다/);
        assert.deepEqual(await overlay.locator('.dcbpv-comment-badge').allTextContents(),['글쓴이','새 댓글']);
        await page.evaluate(()=>window.nextId='');
        assert.equal(await overlay.getAttribute('data-mode'), 'comments');
        assert.equal(await overlay.locator('.dcbpv-article').count(), 0);
        assert.match(await overlay.innerText(), /First comment/);
      }
      await page.keyboard.press('Escape');
      await page.clock.runFor(300);
      assert.equal(await overlay.count(), 0);
    }
    await full('#comments .reply_num', 'comments');
    await full('#title', 'article');
    await full('#nestedcomment', 'comments');
    await full('#nestedtitle b', 'article');
    await page.locator('#title').click({button:'right'});
    await page.clock.runFor(1000);
    const article = await overlay.locator('.dcbpv-article p').first().boundingBox();
    await page.mouse.move(article.x+3,article.y+article.height/2);
    await page.mouse.down();
    await page.mouse.move(2,2,{steps:10});
    await page.mouse.up();
    assert.equal(await overlay.count(),1,'releasing a text drag on the backdrop keeps the preview open');
    const writer=overlay.locator('.dcbpv-writer-ref .nickname').first();
    await writer.click();
    const menu=overlay.locator('[data-dcbpv-user-menu]');
    assert.equal(await menu.count(),1);
    await page.keyboard.press('Tab');
    assert.ok(await menu.evaluate(el=>el.contains(document.activeElement)));
    await page.keyboard.press('Escape');
    assert.equal(await menu.count(),0);
    assert.equal(await writer.evaluate(el=>el===document.activeElement),true);
    for(const properties of [{repeat:true},{isComposing:true}]){
      await page.evaluate(init=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,...init})),properties);
      assert.equal(await overlay.count(),1);
    }
    await page.mouse.click(2,2);
    assert.equal(await overlay.count(),0,'an intentional backdrop click dismisses the preview');
    await page.evaluate(()=>{
      document.querySelector('tr').insertAdjacentHTML('afterend',
        '<tr class="ub-content" data-dcb-list-hidden="1"><td class="gall_tit"><a href="/board/view/?id=test&no=3">hidden</a></td></tr>'+
        '<tr class="ub-content"><td class="gall_tit"><a href="/mini/board/view/?id=test&no=4">other gallery</a></td></tr>');
    });
    await page.locator('#comments').click({button:'right'});
    await page.clock.runFor(500);
    const previous=overlay.getByRole('button',{name:'이전 게시글'});
    const next=overlay.getByRole('button',{name:'다음 게시글'});
    assert.ok(await previous.isDisabled());
    assert.match(await overlay.locator('.dcbpv-neighbors').innerText(),/1 \/ 2/);
    const beforeNav=(await reads()).length;
    await next.click();
    await page.clock.runFor(500);
    assert.match(await overlay.getAttribute('data-dcbpv-url'),/no=2/);
    assert.equal(await overlay.getAttribute('data-mode'),'comments');
    assert.ok(await next.isDisabled());
    await previous.click();
    await page.clock.runFor(500);
    assert.match(await overlay.getAttribute('data-dcbpv-url'),/no=1/);
    assert.equal((await reads()).length,beforeNav,'navigation reuses the two cached articles');
    await page.evaluate(()=>window.nextId='7');
    await overlay.locator('.dcbpv-comments-actions [data-act=reload]').click();
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.runFor(800);
    await page.evaluate(()=>{
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      window.nextId='';
    });
    assert.match(await overlay.innerText(),/댓글 갱신을 취소했습니다/);
    assert.equal(await overlay.locator('[data-dcbpv-native-id="7"]').count(),0);
    assert.equal((await reads()).length,beforeNav+1,'visibility does not reissue a cancelled manual request');
    await page.evaluate(()=>document.querySelector('.dcbpv-comments').style.minHeight='3000px');
    const scroller=overlay.locator('.dcbpv-scroll');
    await page.keyboard.press('PageDown');
    assert.ok(await scroller.evaluate(el=>el.scrollTop>0));
    await page.keyboard.press('PageUp');
    assert.equal(await scroller.evaluate(el=>el.scrollTop),0);
    await page.keyboard.press('Escape');
    // A confirmed restriction on refresh invalidates both snapshot caches.
    await page.locator('#title').click({button:'right'});
    await page.clock.runFor(400);
    const recover = overlay.getByRole('button',{name:/저장된 본문 보기/});
    const reopen = async()=>{
      await page.keyboard.press('Escape');
      await page.locator('#title').click({button:'right'});
      await page.clock.runFor(500);
    };
    await page.evaluate(()=>window.readStatus=502);
    await overlay.locator('.dcbpv-header [data-act=reload]').click();
    await page.clock.runFor(500);
    assert.doesNotMatch(await overlay.innerText(),/Article text/);
    const beforeRestore=(await reads()).length;
    await recover.click();
    assert.match(await overlay.innerText(),/읽기 전용/);
    assert.match(await overlay.innerText(),/Article text/);
    assert.equal(await overlay.locator('video,img,iframe,.dcbpv-vote,.dcbpv-comments,textarea').count(),0);
    assert.equal((await reads()).length,beforeRestore);
    await reopen();
    await page.evaluate(()=>{window.readStatus=0;window.offline=true;});
    await overlay.locator('.dcbpv-header [data-act=reload]').click();
    await page.clock.runFor(500);
    assert.match(await overlay.innerText(),/네트워크/);
    assert.doesNotMatch(await overlay.innerText(),/private error details/);
    await page.evaluate(()=>window.rules={keywordBlockEnabled:true,blockedKeywords:['Article'],keywordBlockTargets:{viewBody:true}});
    await recover.click();
    assert.doesNotMatch(await overlay.innerText(),/Article text/);
    await page.evaluate(()=>{window.rules={};window.offline=false;});
    await reopen();
    await page.evaluate(()=>{window.readStatus=429;});
    const beforeLimit=(await reads()).length;
    const commentReload=overlay.locator('.dcbpv-comments-actions [data-act=reload]');
    await commentReload.click();
    await page.clock.runFor(500);
    assert.match(await overlay.innerText(),/댓글 요청이 제한/);
    await commentReload.click();
    await page.clock.runFor(500);
    assert.deepEqual((await reads()).slice(beforeLimit).map(m=>m.method),['POST']);
    await page.evaluate(()=>{window.readStatus=403;});
    const beforeDenied=(await reads()).length;
    await overlay.locator('.dcbpv-header [data-act=reload]').click();
    await page.clock.runFor(500);
    assert.match(await overlay.innerText(),/접근이 제한/);
    assert.equal(await overlay.locator('[data-act=retry]').count(),0);
    assert.equal(await recover.count(),0);
    assert.equal((await reads()).length,beforeDenied+1,'no fallback to a second article endpoint after 403');
    await page.keyboard.press('Escape');
    await page.mouse.move(900,650);
    await page.clock.runFor(5000);
    await page.locator('#title').hover();
    await page.clock.runFor(600);
    assert.match(await card.innerText(),/접근이 제한/);
    assert.doesNotMatch(await card.innerText(),/Article text/);
    assert.equal((await reads()).length,beforeDenied+2,'Lite drops its old snapshot after access is denied');
    await page.keyboard.press('Escape');
    await page.mouse.move(900,650);
    await page.clock.runFor(5000);
    await page.evaluate(()=>{window.readStatus=429;});
    await page.locator('#title').hover();
    await page.clock.runFor(600);
    assert.match(await card.innerText(),/디시인사이드 서버에서 요청을 일시적으로 제한했습니다.*양해 부탁드립니다/);
    assert.equal((await reads()).length,beforeDenied+3);
    await page.keyboard.press('Escape');
    for(const [status,notice] of [[401,/로그인/],[429,/요청이 많아/],[503,/일시적으로/],[404,/찾을 수 없/],[410,/더 이상/]]){
      await page.evaluate(status=>{window.readStatus=status;},status);
      const before=(await reads()).length;
      await page.locator('#comments').click({button:'right'});
      await page.clock.runFor(500);
      assert.match(await overlay.innerText(),notice);
      assert.equal(await overlay.locator('[data-act=retry]').count(),0);
      assert.equal((await reads()).length,before+1);
      await page.keyboard.press('Escape');
    }
    await page.evaluate(()=>{window.readStatus=0;window.adult=true;});
    await page.locator('#title').click({button:'right'});
    await page.clock.runFor(500);
    assert.match(await overlay.innerText(),/성인 인증/);
    assert.equal(await recover.count(),0);
    await page.evaluate(()=>window.adult=false);
    await reopen();
    await page.evaluate(()=>window.readStatus=500);
    await overlay.locator('.dcbpv-header [data-act=reload]').click();
    await page.clock.runFor(500);
    assert.equal(await recover.count(),1);
    await page.clock.fastForward(120001);
    assert.equal(await recover.count(),0);
    assert.deepEqual(errors, []);
    console.log('Both previews: separate/nested comment triggers, title, mode switch, cache reuse, and full preview reload passed.');
  } finally { await browser.close(); }
});
