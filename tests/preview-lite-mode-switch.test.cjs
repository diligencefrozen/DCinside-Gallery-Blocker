const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 750 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(`<table class="gall_list"><tbody>
      <tr class="ub-content"><td class="gall_tit"><a id="title" href="https://gall.dcinside.com/board/view/?id=test&no=1">First title</a> <a id="comments" class="reply_numbox" href="https://gall.dcinside.com/board/view/?id=test&no=1#focus_cmt"><span class="reply_num">[2]</span></a></td></tr>
      <tr class="ub-content"><td class="gall_tit"><a id="nestedtitle" href="https://gall.dcinside.com/board/view/?id=test&no=2"><b>Nested title</b> <span id="nestedcomment" class="reply_num">[2]</span></a></td></tr>
    </tbody></table>`);
    await page.clock.install();
    await page.evaluate(() => {
      if (!crypto.randomUUID) crypto.randomUUID = () => Math.random().toString();
      window.calls = [];
      const get = (defaults, cb) => { cb?.(defaults); return Promise.resolve(defaults); };
      window.chrome = {
        storage: { local: { get }, sync: { get, set: async () => {} }, onChanged: { addListener() {} } },
        runtime: { sendMessage(message, cb) {
          calls.push(message);
          if (message.type !== 'dcb.fetchText') return cb?.({ ok: true });
          const body = message.method === 'POST'
            ? JSON.stringify({ total_cnt: 2, comments: [{ no: '1', name: 'Alice', memo: 'First comment', depth: '0' }, { no: '2', name: 'Bob', memo: 'Second comment', depth: '0' }] })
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
      const text = await card.innerText();
      assert.match(text, /Article fixture/);
      assert.match(text, /First comment/);
      assert.equal(text.includes('Article text'), mode === 'article');
      assert.equal(await page.evaluate(() => window.isPreviewLiteOpen), true);
      assert.equal(await card.locator('.dcb-lite-article').count(), mode === 'article' ? 1 : 0);
      assert.equal(await card.locator('.dcb-lite-votes').count(), mode === 'article' ? 1 : 0);
    }
    await hover('#comments .reply_num', 'comments');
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
        await overlay.locator('.dcbpv-comments-actions [data-act=reload]').click();
        await page.clock.runFor(2000);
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
    assert.deepEqual(errors, []);
    console.log('Both previews: separate/nested comment triggers, title, mode switch, cache reuse, and full preview reload passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
