const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium, firefox } = require('playwright');

for (const engine of [chromium, firefox]) {
  test(engine.name() + ' refreshes embedded and initially empty comments without resetting a keyword reveal', async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({reducedMotion:'reduce'});
    page.setDefaultTimeout(5000);
    await page.route('**/*', route => route.fulfill({contentType:'text/html',body:
      '<table class="gall_list"><tr class="ub-content"><td class="gall_tit"><a href="/board/view/?id=test&no=1">Article</a></td></tr></table>'}));
    await page.goto('https://gall.dcinside.com/board/lists/?id=test');
    await page.clock.install();
    await page.evaluate(() => {
      window.requests = [];
      const get = (defaults, cb) => {
        const settings = {...defaults, previewLiteEnabled:false, commentAuto:true,
          keywordHideEnabled:true, hiddenKeywords:['금칙어']};
        cb?.(settings);
        return Promise.resolve(settings);
      };
      window.DCBRuntimeSettingsCache = {get, onChanged:{addListener(){}}};
      window.chrome = {storage:{local:{get},sync:{get}}, runtime:{sendMessage(message, done) {
        if (message.type !== 'dcb.fetchText') return done?.({ok:true});
        requests.push(message.method === 'POST' ? new URL(message.url).pathname : message.method);
        const no = message.method === 'POST' ? new URLSearchParams(message.body).get('no') : message.url.split('/').pop();
        const embedded = no === '1';
        const text = message.method === 'POST'
          ? JSON.stringify({total_cnt:2,comments:[{no:'6',name:'Reader',memo:'Reply '+no+'-'+requests.length},
              {no:'7',name:'Reader',memo:'금칙어 댓글'}]})
          : '<meta property="og:title" content="금칙어 제목"><div class="gallview"><div class="gallview_head">' +
            '<div class="gall_writer" data-nick="Writer" data-uid="writer">Writer</div></div>' +
            '<div class="write_div"><p>금칙어 본문</p></div><input id="e_s_n_o" value="fixture">' +
            '<div class="ginfo2"><a class="btn-commentgo" href="#comment_box"><b class="point-red">'+(embedded?1:0)+'</b></a></div>' +
            (embedded ? '<div class="comment_wrap"><ul class="cmt_list"><li id="comment_li_5"><div class="cmt_info" data-no="5">' +
              '<span class="gall_writer" data-nick="Reader">Reader</span><p class="usertxt">Embedded reply</p></div></li></ul></div>' : '') + '</div>';
        done({ok:true,status:200,finalUrl:message.url,text});
      }}};
    });
    await page.addScriptTag({path:'src/shared/keyword-matcher.js'});
    await page.addScriptTag({path:'src/content/core/content_script.js'});
    const link = page.locator('.gall_tit a');
    const reload = page.locator('.dcbpv-comments-actions [data-act=reload]');
    for (const no of [1,2]) {
      await link.evaluate((a,no) => { a.href = '/board/view/?id=test&no='+no; requests.length = 0; }, no);
      await link.click({button:'right'});
      await page.clock.runFor(500);
      await page.locator('[data-dcbpv-reveal="article"]').click();
      const paragraph = await page.locator('.dcbpv-article p').elementHandle();
      assert.deepEqual(await page.evaluate(() => requests), ['GET']);
      assert.equal(await page.locator('.dcbpv-comment-item').count(), no === 1 ? 1 : 0);
      await reload.click();
      await page.clock.runFor(300);
      assert.deepEqual(await page.evaluate(() => requests), ['GET','/board/comment/']);
      assert.equal(await paragraph.evaluate(p => p.isConnected), true);
      assert.match(await page.locator('.dcbpv-comments').innerText(), new RegExp('Reply '+no+'-2'));
      await reload.evaluate(button => button.blur());
      await page.clock.runFor(45000);
      assert.deepEqual(await page.evaluate(() => requests), ['GET','/board/comment/','/board/comment/']);
      assert.match(await page.locator('.dcbpv-comments').innerText(), new RegExp('Reply '+no+'-3'));
      assert.equal(await page.locator('.dcbpv-comments [data-dcbpv-reveal]').count(), 1);
      assert.equal(await paragraph.evaluate(p => p.isConnected), true);
      assert.equal(await page.locator('.dcbpv-title a').innerText(), '금칙어 제목');
      await page.locator('.dcbpv-header [data-act=reload]').click();
      await page.clock.runFor(300);
      assert.deepEqual(await page.evaluate(() => requests), ['GET','/board/comment/','/board/comment/','GET']);
      assert.equal(await page.locator('[data-dcbpv-reveal="article"]').isVisible(), true);
      await page.keyboard.press('Escape');
    }
  });

  test(engine.name() + ' keeps a long preview intact across tab switches and comment updates', async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const list = 'https://gall.dcinside.com/board/lists/?id=test';
    const html = '<table class="gall_list"><tr class="ub-content" data-no="1"><td class="gall_tit">' +
      '<a href="/board/view/?id=test&no=1">Long article</a></td></tr></table>';
    await page.route('**/*', route => route.fulfill({contentType:'text/html',body:html}));
    await page.goto(list);
    await page.clock.install();
    await page.evaluate(() => {
      window.requests = [];
      const get = (defaults, cb) => {
        const settings = {...defaults, previewLiteEnabled:false, commentAuto:true};
        cb?.(settings);
        return Promise.resolve(settings);
      };
      window.DCBRuntimeSettingsCache = {get, onChanged:{addListener(){}}};
      window.chrome = {storage:{local:{get},sync:{get}}, runtime:{sendMessage(message, done) {
        if (!done) return;
        if (message.type !== 'dcb.fetchText') return done({ok:true});
        requests.push(message.method);
        if (message.method === 'POST') {
          window.completeComments = (memo = 'First reply') => done({ok:true,status:200,text:JSON.stringify({
            total_cnt:1,comments:[{no:'5',name:'Reader',memo}]
          })});
          return;
        }
        done({ok:true,status:200,finalUrl:document.querySelector('.gall_tit a').href,
          text:'<meta property="og:title" content="Long article"><div class="gallview"><div class="gallview_head"><div class="gall_writer" data-nick="Writer" data-uid="writer">Writer</div></div>' +
            '<div class="write_div">' + '<p>Long article text</p>'.repeat(240) + '</div>' +
            '</div><input id="e_s_n_o" value="fixture">'});
      }}};
      window.visibility = hidden => {
        Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
        document.dispatchEvent(new Event('visibilitychange'));
      };
    });
    await page.addScriptTag({path:'src/content/core/content_script.js'});
    await page.locator('.gall_tit a').evaluate(link => {
      link.dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
    });
    await page.clock.runFor(300);
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => requests), ['GET']);
    await page.locator('.dcbpv-article').waitFor();
    await page.evaluate(() => {
      window.article = document.querySelector('.dcbpv-article');
      window.scroller = document.querySelector('.dcbpv-scroll');
      scroller.scrollTop = 500;
      visibility(true);
    });
    await page.clock.runFor(125000);
    await page.evaluate(() => visibility(false));
    await page.clock.runFor(500);
    assert.deepEqual(await page.evaluate(() => requests), ['GET'], 'tab return must not refetch the article after cache expiry');
    assert.equal(await page.evaluate(() => article.isConnected && scroller.scrollTop === 500), true);
    await page.evaluate(() => scroller.scrollTop = scroller.scrollHeight);
    await page.waitForFunction(() => !!window.completeComments);
    await page.evaluate(() => {
      window.stale = completeComments;
      visibility(true);
    });
    await page.clock.runFor(1000);
    assert.deepEqual(await page.evaluate(() => requests), ['GET','POST']);
    await page.evaluate(() => visibility(false));
    await page.waitForFunction(() => completeComments !== stale);
    await page.evaluate(() => { stale('Stale reply'); completeComments(); });
    await page.getByText('First reply').waitFor();
    await page.clock.runFor(11000);
    assert.deepEqual(await page.evaluate(() => requests), ['GET','POST','POST']);
    assert.equal(await page.evaluate(() => article.isConnected && scroller.isConnected), true);
    await page.clock.runFor(35000);
    assert.deepEqual(await page.evaluate(() => requests), ['GET','POST','POST','POST']);
    await page.evaluate(() => {
      window.firstRow = document.querySelector('.dcbpv-comment-item');
      getSelection().selectAllChildren(firstRow.querySelector('.dcbpv-comment-body'));
      completeComments('Changed during selection');
    });
    await page.clock.runFor(46000);
    assert.equal(await page.evaluate(() => firstRow.isConnected && getSelection().toString().includes('First reply')), true);
    assert.equal(await page.evaluate(() => requests.length), 4, 'an active selection also prevents the next automatic read');
    await page.evaluate(() => getSelection().removeAllRanges());
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#dcb-preview-overlay').count(),0);
    assert.deepEqual(errors, []);
  });
}
