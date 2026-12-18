const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium, firefox } = require('playwright');

for (const engine of [chromium, firefox]) {
  test(engine.name() + ' keeps a long preview intact across list refresh and tab switches', async t => {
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
      window.states = [];
      window.listReads = 0;
      document.addEventListener('dcb-preview-state', e => states.push(e.detail.open));
      const get = (defaults, cb) => {
        const settings = {...defaults, previewLiteEnabled:false, commentAuto:true, autoRefreshEnabled:true, autoRefreshInterval:10};
        cb?.(settings);
        return Promise.resolve(settings);
      };
      window.DCBStartupScheduler = {schedule:(_, run) => run()};
      window.DCBRuntimeSettingsCache = {get, onChanged:{addListener(){}}};
      window.fetch = (url, {signal}) => new Promise((resolve, reject) => {
        listReads++;
        window.listSignal = signal;
        signal.addEventListener('abort', () => reject(new DOMException('Cancelled','AbortError')));
      });
      window.chrome = {storage:{local:{get},sync:{get}}, runtime:{sendMessage(message, done) {
        if (!done) return Promise.resolve({ok:true,granted:true,grantedAt:Date.now()});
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
    await page.addScriptTag({path:'src/content/tools/auto-refresh.js'});
    await page.addScriptTag({path:'src/content/core/content_script.js'});
    await page.clock.runFor(10000);
    await page.waitForFunction(() => !!window.listSignal);
    const cancelled = await page.locator('.gall_tit a').evaluate(link => {
      link.dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}));
      return listSignal.aborted;
    });
    await page.clock.runFor(300);
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => requests), ['GET']);
    await page.locator('.dcbpv-article').waitFor();
    await page.evaluate(() => {
      window.article = document.querySelector('.dcbpv-article');
      window.scroller = document.querySelector('.dcbpv-scroll');
      scroller.scrollTop = 500;
      window.countdownChanges = 0;
      document.addEventListener('dcb-auto-refresh-ui-change', () => countdownChanges++);
      visibility(true);
    });
    await page.clock.runFor(125000);
    await page.evaluate(() => visibility(false));
    await page.clock.runFor(500);
    assert.deepEqual(await page.evaluate(() => requests), ['GET'], 'tab return must not refetch the article after cache expiry');
    assert.equal(await page.evaluate(() => article.isConnected && scroller.scrollTop === 500), true);
    assert.equal(cancelled, true, 'pause in-flight list refresh immediately on activation');
    assert.equal(await page.evaluate(() => countdownChanges), 0, 'a paused countdown must not trigger layout work every second');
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
    assert.deepEqual(await page.evaluate(() => states), [true]);
    assert.equal(await page.evaluate(() => listReads), 1);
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
    await page.clock.runFor(11000);
    assert.deepEqual(await page.evaluate(() => states), [true,false]);
    assert.equal(await page.evaluate(() => listReads), 2);
    assert.deepEqual(errors, []);
  });
}
