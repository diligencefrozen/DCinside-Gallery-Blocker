/* Actual unpacked MV3 extension; browser profile and test data are isolated. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const resultsDir = path.join(root, 'test-results');
const downloadedChrome = path.join(resultsDir, 'browsers/chromium-1234/chrome-win64/chrome.exe');
const executablePath = process.env.BROWSER_EXECUTABLE || (fs.existsSync(downloadedChrome) ? downloadedChrome : chromium.executablePath());
const errors = [];
const intercepted = [];
let context;

async function until(check, description, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out: ${description}; errors=${JSON.stringify(errors)}`);
}

(async () => {
  fs.mkdirSync(resultsDir, { recursive: true });
  const profile = fs.mkdtempSync(path.join(resultsDir, 'extension-profile-'));
  context = await chromium.launchPersistentContext(profile, {
    headless: true, executablePath, viewport: { width: 1080, height: 900 },
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`]
  });
  const recordPage = page => {
    page.on('pageerror', error => errors.push({ page: page.url(), error: error.message }));
    page.on('console', message => {
      if (message.type() === 'error') errors.push({ page: page.url(), error: message.text() });
    });
  };
  context.pages().forEach(recordPage);
  context.on('page', recordPage);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 30_000 });
  await require('./mark-holiday-seen.cjs')(worker);
  const extensionId = new URL(worker.url()).hostname;
  const extensionOrigin = `chrome-extension://${extensionId}`;
  const start = Date.now();
  const defaults = await until(async () => {
    const values = await worker.evaluate(() => chrome.storage.sync.get(['previewEnabled', 'dcbApplyFontToDc']));
    return typeof values.dcbApplyFontToDc === 'boolean' ? values : null;
  }, 'installation defaults');
  assert.deepEqual(defaults, { previewEnabled: true, dcbApplyFontToDc: false });

  const positiveComment = '너 같은 쓰레기들은 입 다물고 꺼져라. 개소리하지 마.';
  const fixture = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>긴 댓글</title>
    <style>body{font:14px Arial;padding:25px;color:#111;background:#fff}.write_div{padding:12px;border:1px solid #ddd}
    .cmt_txtbox{margin:16px 0;padding:12px;max-width:850px}.usertxt{max-height:170px;overflow:auto;line-height:1.7}</style>
    <main><div class="gallview_head"><h3 class="title_subject">긴 댓글</h3></div>
    <div class="write_div">날씨가 좋아서 공원에 다녀왔습니다. 모두 좋은 하루 보내세요.</div>
    <ul class="cmt_list"><li class="ub-content" data-no="1"><div class="cmt_info">
    <div class="cmt_txtbox"><p class="usertxt" id="fixture-comment">${positiveComment}</p></div></div></li></ul></main></html>`;
  await context.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(extensionOrigin)) return route.continue();
    intercepted.push(url);
    if (url.startsWith('https://gall.dcinside.com/board/view/')) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fixture });
    }
    if (url.includes('fonts.googleapis.com')) return route.fulfill({ contentType: 'text/css', body: '' });
    return route.fulfill({ contentType: 'application/json', body: '{}' });
  });
  await worker.evaluate(async () => {
    await chrome.storage.sync.set({
      enabled: false, galleryBlockEnabled: false, builtinDcbestBlockEnabled: false, userBlockEnabled: false,
      hideDCGray: false, showMemberIpInfo: false, showUidBadge: false, userMemoEnabled: false,
      hideMainEnabled: false, hideGallEnabled: false, hideSearchEnabled: false,
      gamemecaBlockEnabled: false, doryBlockEnabled: false, noticeBlockEnabled: false,
      dcbTextDetection: { enabled: true, posts: true, comments: true, sensitivity: 'sensitive' }
    });
  });
  const dc = await context.newPage();
  await dc.goto('https://gall.dcinside.com/board/view/?id=codex_fixture&no=1');
  await dc.locator('#fixture-comment').waitFor();
  assert.equal(await dc.locator('[data-dcb-text-detection-placeholder], [data-dcb-text-detection-hidden="1"]').count(), 0);
  assert.equal(await worker.evaluate(() => typeof globalThis.DCBLocalInference), 'undefined');
  const popup = await context.newPage();
  await popup.goto(extensionOrigin + '/src/ui/popup/popup.html');
  assert.equal(await popup.locator('[data-text-detection-settings], .dcb-detection-card').count(), 0);
  await popup.screenshot({ path: path.join(resultsDir, 'extension-popup.png'), fullPage: true });
  const options = await context.newPage();
  await options.goto(extensionOrigin + '/src/ui/options/options.html');
  assert.equal(await options.locator('[data-text-detection-settings], #settingsDetection').count(), 0);
  await options.evaluate(async () => {
    await chrome.storage.sync.set({hiddenKeywords:['fixture-private-word'], blockedIds:['fixture-private-gallery']});
    await chrome.storage.local.set({userMemos:{'fixture-private-uid':'fixture-private-memo'}});
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText(text){window.fixtureDiagnostics=text;return Promise.resolve();}
    }});
  });
  assert.equal(await options.evaluate(()=>window.fixtureDiagnostics),undefined);
  await options.getByRole('button',{name:'진단 정보 복사'}).click();
  await options.waitForFunction(()=>Boolean(window.fixtureDiagnostics));
  const diagnostics=await options.evaluate(()=>window.fixtureDiagnostics);
  assert.match(diagnostics,/미리보기 라이트/);
  assert.match(diagnostics,/숨김 키워드  1개/);
  assert.match(diagnostics,/차단 사용자 규칙  \d+개/);
  assert.doesNotMatch(diagnostics,/fixture-private|https?:|chrome-extension:|Mozilla\/5/);
  await options.evaluate(()=>{navigator.clipboard.writeText=()=>Promise.reject(new Error('fixture-private-error'));});
  await options.getByRole('button',{name:'진단 정보 복사'}).click();
  await options.locator('#diagnosticsText').waitFor({state:'visible'});
  assert.equal(await options.locator('#diagnosticsText').inputValue(),diagnostics);

  // Verify the manifest-delivered author stylesheet alongside real storage updates.
  // The native column fitter runs only for visible authors and uses rAF.
  // Return from the options tab before inserting and measuring its controls.
  await dc.bringToFront();
  await dc.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `<div class="cmt_info"><div class="cmt_nickbox" style="width:133px;font:12px Arial">
      <span id="fixture-author" class="gall_writer ub-writer" data-uid="long_account_identifier_for_author_layout" data-nick="긴닉네임" data-ip="175.124">
        <span class="nickname" style="display:inline-flex"><em style="max-width:84px">긴닉네임이댓글본문으로넘어가지않습니다</em><span class="ip" style="font:11px Tahoma">(175.124)</span></span>
      </span></div></div>`);
  });
  await worker.evaluate(() => chrome.storage.sync.set({
    showUidBadge: true, userMemoEnabled: true, showMemberIpInfo: true,
    dcbApplyFontToDc: true, dcbFontScale: 140
  }));
  await dc.locator('#fixture-author .dcb-user-memo-trigger').waitFor();
  await dc.locator('#fixture-author .dcb-uid-badge').waitFor();
  await dc.locator('#fixture-author .dc-member-ip-chip').waitFor();
  await until(async () => dc.locator('#fixture-comment').evaluate(node => parseFloat(getComputedStyle(node).fontSize) > 19), 'body font resized');
  await until(async () => dc.locator('#fixture-author').evaluate(writer => !!writer.style.getPropertyValue('--dcb-writer-available')), 'visible author column fitted');
  await dc.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const authorLayout = await dc.locator('#fixture-author').evaluate(writer => {
    const bounds = writer.getBoundingClientRect();
    const tools = writer.querySelector('.dcb-writer-tools');
    const elements = writer.querySelectorAll('.nickname, .ip, .dc-member-ip-chip, .dcb-uid-badge, .dcb-user-memo-trigger');
    return {
      columnWidth: writer.closest(".cmt_nickbox").getBoundingClientRect().width, width: bounds.width,
      toolsVisible: [...tools.children].every(node => node.getBoundingClientRect().width > 0),
      withinColumn: [...elements].every(node => {
        const rect = node.getBoundingClientRect();
        return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
      }),
      authorFont: getComputedStyle(writer.querySelector('em')).fontSize,
      ipFont: getComputedStyle(writer.querySelector('.ip')).fontSize,
      fittedWidth: writer.style.getPropertyValue('--dcb-writer-available'),
      elements: [...elements].map(node => ({ className: node.className, bounds: node.getBoundingClientRect().toJSON() }))
    };
  });
  assert.equal(authorLayout.columnWidth, 133);
  assert.ok(authorLayout.width > 0 && authorLayout.width <= authorLayout.columnWidth);
  assert.ok(parseFloat(authorLayout.authorFont) > 0 && parseFloat(authorLayout.authorFont) <= 12);
  assert.equal(authorLayout.ipFont, "11px");
  assert.ok(authorLayout.toolsVisible);
  assert.ok(authorLayout.withinColumn, JSON.stringify(authorLayout));
  assert.deepEqual(errors, [], `unexpected page errors: ${JSON.stringify(errors)}`);
  console.log(JSON.stringify({ ok: true, extensionId, installationDefaults: defaults, elapsedMs: Date.now() - start,
    retiredDetectionAbsent: true, popupAndOptions: true, authorLayout, profile, intercepted }, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await context?.close(); });
