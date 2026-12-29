const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium, firefox} = require('playwright');

const source = fs.readFileSync('src/content/core/content_script.js','utf8')
  .replace(/\}\)\(\);\s*$/, 'window.preview={renderPreview,closePreview,commentRecordsToHtml,updatePreviewComments};})();');

for (const engine of [chromium, firefox]) {
  test(engine.name() + ' keeps one-time reveals through late feature updates without list refresh', async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.route('**/*', route => route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}));
    await page.goto('https://gall.dcinside.com/board/lists/?id=fixture');
    await page.evaluate(() => {
      const settings = {keywordHideEnabled:true,hiddenKeywords:['금칙어'],autoRefreshEnabled:false};
      const listeners = [];
      const get = (defaults, done) => {
        const values = {...defaults};
        for (const key in defaults) if (key in settings) values[key] = settings[key];
        done?.(values);
        return Promise.resolve(values);
      };
      const onChanged = {addListener(listener){listeners.push(listener);}};
      window.change = (key,newValue) => {
        const oldValue = settings[key];
        settings[key] = newValue;
        for(const listener of listeners) listener({[key]:{oldValue,newValue}},'sync');
      };
      window.reads = 0;
      window.chrome = {storage:{sync:{get},local:{get},onChanged},runtime:{sendMessage(m,cb){
        if(m.type==='dcb.fetchText') reads++;
        cb?.({ok:false});
      }}};
      window.DCBRuntimeSettingsCache = {get,onChanged};
    });
    await page.addScriptTag({path:'src/shared/keyword-matcher.js'});
    await page.addScriptTag({content:source});
    await page.evaluate(() => {
      window.post = {url:location.origin+'/board/view/?id=fixture&no=1',counts:{},title:'금칙어 제목',
        articleHTML:'<p>금칙어 본문</p>',writerHTML:'<div class="gall_writer" data-uid="author">Author</div>'};
      window.records = [{no:'41',user_id:'author',name:'Author',memo:'금칙어 하나'},
        {no:'42',name:'Other',memo:'금칙어 둘'}];
      window.comments = rows => preview.commentRecordsToHtml(rows,post.url);
      post.commentsHTML = comments(records);
      preview.renderPreview(post);
    });
    const article = page.locator('.dcbpv-article');
    const row = id => page.locator('[data-dcbpv-native-id="'+id+'"]');
    const button = page.locator('[data-dcbpv-reveal="article"]');
    const settled = async () => {
      await page.waitForTimeout(120);
      await page.waitForFunction(()=>!document.querySelector('[data-dcbpv-filter-pending]'));
    };
    await button.click();
    await page.locator('[data-dcbpv-reveal^="comment-"]').first().click();
    await page.evaluate(() => {
      window.original = [document.querySelector('.dcbpv-article p'), document.querySelector('.dcbpv-comment-item')];
      window.cloaked = 0;
      new MutationObserver(entries => cloaked += entries.length).observe(document.querySelector('.dcbpv-article'),
        {attributes:true,attributeFilter:['data-dcbpv-filter-pending']});
    });
    // The user store can arrive at document_end after the preview is visible.
    await page.addScriptTag({path:'src/shared/storage/user-block-store.js'});
    await settled();
    assert.equal(await button.count(),0,'late store-ready re-hid the revealed article');
    assert.equal(await row(41).isVisible(),true,'late store-ready re-hid the revealed comment');
    await page.evaluate(() => {
      change('hiddenKeywords',['금칙어']);
      change('previewCommentBadges',true);
      change('previewRelativeTime',true);
      document.dispatchEvent(new CustomEvent('dcb-userblock:refresh'));
    });
    await settled();
    assert.equal(await row(41).locator('.dcbpv-comment-badge').textContent(),'글쓴이');
    assert.deepEqual(await page.evaluate(()=>[...original.map(node=>node.isConnected),cloaked,reads]),[true,true,0,0]);
    await page.evaluate(()=>change('hideTextCon',true));
    await settled();
    assert.equal(await page.evaluate(()=>cloaked),0,'a resolved rule update must not cloak the article again');
    assert.equal(await article.textContent(),'금칙어 본문');
    assert.equal(await page.locator('.dcbpv-title a').textContent(),'금칙어 제목');
    assert.equal(await row(41).isVisible(),true);
    assert.equal(await row(42).isVisible(),false);
    await page.evaluate(()=>{
      post.commentsHTML=comments([records[1],records[0]]);
      preview.updatePreviewComments(post);
    });
    await settled();
    assert.equal(await row(41).isVisible(),true);
    assert.equal(await row(42).isVisible(),false,'reordering cannot transfer the reveal');
    await page.evaluate(()=>{
      post.commentsHTML=comments([records[0],records[0]]);
      preview.updatePreviewComments(post);
    });
    await settled();
    assert.equal(await page.locator('[data-dcbpv-native-id="41"]:visible').count(),0,'duplicate IDs are ambiguous');
    await page.evaluate(()=>{
      post.commentsHTML=comments([{...records[0],memo:'금칙어 수정됨'},records[1]]);
      preview.updatePreviewComments(post);
    });
    await settled();
    assert.equal(await row(41).isVisible(),false,'an edited comment requires a new reveal');
    await page.evaluate(()=>{change('blockedKeywords',['금칙어']);change('keywordBlockEnabled',true);});
    await settled();
    assert.equal(await article.locator('.dcbpv-filter-note.danger').count(),1,'hard blocks still take precedence');
    assert.equal(await button.count(),0);
    await page.evaluate(()=>{preview.closePreview();change('keywordBlockEnabled',false);post.commentsHTML=comments(records);preview.renderPreview(post);});
    await button.waitFor();
    assert.equal(await row(41).isVisible(),false,'reopening the same cached post starts hidden');
    await page.evaluate(()=>{
      change('commentTools',true);
      post.commentsHTML=comments([
        records[0], {...records[1],depth:1,parent_no:'41'},
        {no:'43',name:'Other',depth:1,parent_no:'41',memo:'금칙어 셋'},
        {no:'44',name:'Other',memo:'일반 댓글'}
      ]);
      preview.updatePreviewComments(post);
    });
    const revealFor=id=>page.locator(`[data-dcbpv-native-id="${id}"] + .dcbpv-filter-note button`);
    await page.locator('.dcbpv-order').selectOption('newest');
    const fold=page.getByRole('checkbox',{name:'답글 접기'});
    await fold.check();
    assert.equal(await revealFor(42).isVisible(),false,'folded replies must not leave unresponsive buttons');
    assert.equal(await revealFor(41).isVisible(),true);
    await fold.uncheck();
    await revealFor(42).click();
    assert.ok(await row(42).isVisible(),'a matching reply can be revealed independently of its hidden parent');
    assert.equal(await row(41).isVisible(),false);
    assert.equal(await row(43).isVisible(),false);
    await page.evaluate(()=>preview.updatePreviewComments(post));
    await settled();
    assert.ok(await row(42).isVisible(),'the same reply stays visible during a refresh');
    await revealFor(41).click();
    await revealFor(43).press('Enter');
    assert.ok(await row(43).isVisible(),'a reply can also be opened after its parent');
    await page.evaluate(()=>{
      preview.closePreview();
      change('keywordBlockEnabled',true);
      change('blockedKeywords',['강제차단']);
      change('blockedUids',['blocked']);
      change('userBlockReplyMode','hide');
      post.commentsHTML=comments([
        {no:'51',name:'Author',memo:'강제차단'},
        {no:'52',name:'Other',depth:1,parent_no:'51',memo:'금칙어 답글'},
        {no:'53',name:'Author',user_id:'blocked',memo:'작성자 차단'},
        {no:'54',name:'Other',depth:1,parent_no:'53',memo:'금칙어 답글'}
      ]);
      preview.renderPreview(post);
    });
    await settled();
    assert.equal(await page.locator('.dcbpv-comments [data-dcbpv-reveal]').count(),0,'no dead controls under a hard block');
    assert.equal(await page.locator('.dcbpv-comment-item:visible').count(),0);
    assert.deepEqual(errors,[]);
  });
}
