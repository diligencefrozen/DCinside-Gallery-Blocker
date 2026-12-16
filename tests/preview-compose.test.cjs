const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const content = fs.readFileSync(path.join(root, 'src/content/core/content_script.js'), 'utf8');
const preview = content.slice(content.indexOf('(function dcBlockPostPreview(){')).replace(/\}\)\(\);\s*$/, `
window.composeTest = {renderPreview, updatePreviewComments, closePreview, commentRecordsToHtml, previewCacheKey, cache, formatPreviewCommentTime};
})();`);
const backend = fs.readFileSync(path.join(root, 'src/background/preview-comment.js'), 'utf8');
const article = (prefix = '', no = '10') => `https://gall.dcinside.com/${prefix}board/view/?id=fixture&no=${no}`;

const nativeDocument = require('./helpers/native-preview-document.cjs');

(async () => {
  const browser = await chromium.launch({headless:true});
  let checks = 0;
  try {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror',error=>pageErrors.push(error.message));
    let member = true, captcha = false, own=false, turnstile=false, responseMode = 'success', delay = 0;
    let writes = [], records = [], reads = 0, deletes=[],listMode='ok',listDelay=0,listReads=0,commentReadMode='array';
    const reset = () => { writes=[]; deletes=[];reads=0;listMode='ok';listDelay=0;listReads=0;commentReadMode='array'; records=[{no:'101',c_no:'0',depth:0,name:'송채경',memo:'parent',reg_date:'2026.10.26 21:12:56'}, {no:'102',c_no:'101',depth:1,name:'tester',memo:'reply'}]; responseMode='success';delay=0;member=true;captcha=false;own=false;turnstile=false; };
    reset();
    let slowArticleImage=false;
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if(url.pathname==='/deferred-editor.js'){
        await new Promise(resolve=>setTimeout(resolve,120));
        return route.fulfill({contentType:'application/javascript',body:"window.fixtureDeferredBeforePrepare = !document.getElementById('dcbpv-native-editor');"});
      }
      if(url.pathname==='/slow-article-image'){await new Promise(r=>setTimeout(r,4000));return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'}).catch(()=>{});}
      if(url.pathname==='/dccon/lists'){listReads++;if(listDelay)await new Promise(resolve=>setTimeout(resolve,listDelay));return route.fulfill({status:/^\d+$/.test(listMode)?Number(listMode):200,body:listMode}).catch(()=>{});}
      if(url.hostname==='dcimg5.dcinside.com')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="20" fill="#dce8ff"/><circle cx="48" cy="48" r="30" fill="#ffdf86"/><path d="M36 54Q48 68 60 54" fill="none" stroke="#39496c" stroke-width="4"/><circle cx="37" cy="40" r="3"/><circle cx="59" cy="40" r="3"/></svg>'});
      if(['/dccon/insert_icon','/txtcon/insert'].includes(url.pathname)){
        const fields=Object.fromEntries(new URLSearchParams(route.request().postData()));writes.push(fields);
        if(responseMode==='image-needed')return route.fulfill({body:'code_fail'});
        if(responseMode==='captcha-v2')return route.fulfill({body:'false||captcha'});
        if(responseMode==='captcha')return route.fulfill({body:'false||captcha||v3'});
        if(/^\d+$/.test(responseMode))return route.fulfill({status:Number(responseMode),body:'restricted'});
        if(responseMode==='reject')return route.fulfill({body:'not_buy'});
        if(responseMode==='unknown')return route.fulfill({body:'unexpected'});
        const memo=url.pathname==='/dccon/insert_icon'?'<img class="written_dccon" src="https://dcimg5.dcinside.com/dccon.php?no=fixture">':'<div class="coment_dccon_txt"><div class="txtcon_txt">'+fields.txtcon_text+'</div></div>';
        records.push({no:String(102+writes.length),c_no:fields.c_no||'0',depth:fields.c_no?1:0,name:'member',memo:responseMode==='mismatch'?memo.replace('no=fixture','no=different').replace(fields.txtcon_text||'never-match','different'):memo});return route.fulfill({body:'ok'});
      }
      if (url.pathname === '/board/forms/comment_submit') {
        const fields = Object.fromEntries(new URLSearchParams(route.request().postData()));
        writes.push(fields);
        if (responseMode==='image-needed') return route.fulfill({body:'false||자동입력 방지코드를 확인하세요.'});
        if (delay) await new Promise(resolve=>setTimeout(resolve,delay));
        if (/^\d+$/.test(responseMode)) return route.fulfill({status:Number(responseMode),body:'restricted'});
        if (responseMode === 'reject') return route.fulfill({body:'false||permission denied'});
        if (responseMode === 'captcha') return route.fulfill({body:'false||captcha||v3'});
        if (responseMode === 'captcha-v2') return route.fulfill({body:'false||captcha'});
        if (responseMode === 'unknown') return route.fulfill({body:'<html>login</html>'});
        const id=String(102+writes.length);
        records.push({no:id,c_no:fields.c_no||'0',depth:fields.c_no?1:0,name:fields.name||'member',memo:fields.memo.replace(/&/g,'&amp;').replace(/</g,'&lt;'),reg_date:'2026.10.26 21:13:56'});
        if(['lagged-receipt','manual-receipt','throttled-read'].includes(responseMode)){
          const mine=records.at(-1);
          // Two deletions offset two insertions; the other author posts the
          // same text under the same guest name before our row becomes visible.
          records=[{...mine,no:'104'},mine];
        }
        if(responseMode==='lost-reply'){
          Object.assign(records.at(-1),{my_cmt:'Y',del_btn:'Y'});
          return route.abort('connectionreset');
        }
        return route.fulfill({body:id});
      }
      if(url.hostname==='www.google.com')return route.fulfill({contentType:'application/javascript',body:`
        window.grecaptcha={ready:f=>f(),execute:async(key,options)=>{window.fixtureV3={key,action:options.action};return 'fixture-v3-token';},render:(host,opts)=>{window.fixtureRecaptchaOptions=opts;const b=document.createElement('button');b.id='fixture-recaptcha';b.textContent='인증 확인';b.onclick=()=>{window.fixtureRecaptchaToken='fixture-v2-token';opts.callback();};host.append(b);return 1;},getResponse:()=>window.fixtureRecaptchaToken||'',reset:()=>{window.fixtureRecaptchaToken='';}};
      `});
      if(url.pathname==='/board/comment/comment_delete_submit'){
        const fields=Object.fromEntries(new URLSearchParams(route.request().postData()));deletes.push(fields);
        if(responseMode==='reject')return route.fulfill({body:'false||wrong password'});
        if(responseMode==='captcha-v2')return route.fulfill({body:'false||captcha'});
        records=records.filter(row=>row.no!==fields.re_no);return route.fulfill({body:'true||deleted'});
      }
      if(url.pathname.startsWith('/kcaptcha/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="110" height="30"><text y="20">fixture</text></svg>'});
      if (url.pathname === '/board/comment/') {
        reads++;
        if(commentReadMode==='invalid')return route.fulfill({json:{comments:null,total_cnt:5}});
        if(commentReadMode==='empty-null'&&!records.length)return route.fulfill({json:{comments:null,total_cnt:0}});
        if(responseMode==='throttled-read'&&reads===2)return route.fulfill({status:429,body:'restricted'});
        const stale=writes.length>0&&((responseMode==='lagged-receipt'&&reads===2)||(responseMode==='manual-receipt'&&reads<=4));
        return route.fulfill({json:{comments:stale?records.filter(row=>row.no!=='103'):records,total_cnt:records.length}});
      }
      return route.fulfill({contentType:'text/html',body:url.pathname.endsWith('/view/') ? nativeDocument(url.href,member,captcha,own,turnstile).replace('</body>',(slowArticleImage?'<script defer src="/deferred-editor.js"></script><img src="/slow-article-image">':'')+'</body>') : '<!doctype html><html><head></head><body><button id="origin">origin</button></body></html>'});
    });
    await page.goto('https://gall.dcinside.com/board/lists/?id=fixture');
    await page.evaluate(()=>{
      window.previewEnabled=true; window.PREVIEW_COMMENT_DEBUG=false;
      window.chrome={runtime:{id:'fixture-extension',lastError:null,onMessage:{addListener(){}},sendMessage(message,done){
        if(message.type==='dcb.previewComment') window.backendTest.previewCommentInPage(message).then(done);
        else done({ok:false});
      }},storage:{sync:{get:(defaults,done)=>done(defaults)},local:{get:(defaults,done)=>done(defaults)},onChanged:{addListener(){}}}};
    });
    await page.addScriptTag({content:backend+'\nwindow.backendTest={previewCommentInPage,handlePreviewCommentMessage};'});
    await page.addScriptTag({path:path.join(root,'src/shared/dom-mutation-bus.js')});
    await page.addStyleTag({path:path.join(root,'src/content/appearance/writer-layout.css')});
    await page.addStyleTag({path:path.join(root,'src/content/appearance/ice-glass.css')});
    await page.addScriptTag({path:path.join(root,'src/content/user/writer-layout.js')});
    await page.addScriptTag({content:preview});
    const render = async (url=article()) => page.evaluate(({url,records})=>{
      window.fixtureData={url,fetchedUrl:url,title:'fixture',writerHTML:'',articleHTML:'<p>body</p>',counts:{up:'0',down:'0'},commentTitle:'댓글 2개',commentsHTML:window.composeTest.commentRecordsToHtml(records,url)};
      window.composeTest.renderPreview(window.fixtureData);
    },{url,records});
    const open = async () => {
      const form=page.locator('.dcbpv-composer');
      const slot=page.locator('.dcbpv-composer-slot');
      const nearby=await slot.evaluate(n=>{const a=n.getBoundingClientRect(),b=n.closest('.dcbpv-scroll').getBoundingClientRect();return a.top<=b.bottom+200&&a.bottom>=b.top-200;});
      if(!nearby)await slot.evaluate(node=>node.scrollIntoView({block:'center'}));
      await form.evaluate(node=>node.querySelector('.dcbpv-editor-placeholder button')?.click());
      await page.locator('.dcbpv-composer iframe').waitFor({state:'visible'});await page.waitForFunction(()=>document.querySelector('.dcbpv-composer iframe')?.style.visibility==='visible');
    };
    const editor = () => page.frameLocator('iframe[data-dcbpv-compose-frame]');
    const finish = async text => page.locator('.dcbpv-composer [role="status"]').filter({hasText:text}).waitFor();
    const close = async () => page.evaluate(()=>window.composeTest.closePreview());

    reset();await render();await open();
    await editor().locator('body').evaluate(body=>{
      // A native handler can show the original body-level panel in place.
      window.fixtureParkedDccon=true;
      const text=body.querySelector('.tx_txtcon');
      text.onclick=()=>{body.querySelector('#div_txtcon').style.display='block';};
    });
    for(let cycle=0;cycle<3;cycle++){
      await editor().locator('.tx_txtcon').click();
      const panel=editor().locator('#div_txtcon.dcbpv-picker-panel');
      await panel.waitFor({state:'visible',timeout:2500});
      await panel.locator('#txtcon_input').fill('재열기'+cycle);
      await panel.locator('#btn_txtcon_submit').click();
      assert.equal(await editor().locator('.dcbpv-textcon').textContent(),'재열기'+cycle);
      await editor().getByRole('button',{name:'첨부 취소'}).click();
      await editor().locator('.tx_dccon').click();
      if(cycle===0){
        await page.waitForFunction(()=>{
          const icon=document.querySelector('.dcbpv-composer iframe')?.contentDocument?.querySelector('#div_con.dcbpv-picker-panel .img_dccon img');
          return icon?.naturalWidth && icon.fetchPriority==='high';
        });
        await editor().locator('.img_dccon img').evaluate(img=>{
          window.firstPickerThumbnail=img;
          const button=img.parentNode;
          button.replaceWith(button.cloneNode(true));
        });
        await page.waitForFunction(()=>{
          const win=document.querySelector('.dcbpv-composer iframe').contentWindow;
          return win.document.querySelector('#div_con .img_dccon img')===win.firstPickerThumbnail;
        });
        assert.equal(listReads,1,'restoring a thumbnail does not request a package or submit a sticker');
      }
      await editor().locator('#div_con .img_dccon').click();
      await editor().getByRole('button',{name:'첨부 취소'}).click();
    }
    assert.equal(await editor().locator('body').evaluate(()=>window.nativeMediaSubmits),0);
    assert.equal(writes.length,0);await close();checks++;

    reset();listDelay=700;await render();await open();
    await editor().locator('body').evaluate(()=>{window.fixtureParkedDccon=true;});
    await editor().locator('.tx_dccon').click();
    await editor().locator('#dcbpv-picker-loading').waitFor({state:'visible'});
    await editor().locator('#dcbpv-picker-header button').click();
    await editor().locator('.tx_txtcon').click();
    await editor().locator('#txtcon_input').fill('늦은 응답 중 초안');
    await page.waitForFunction(()=>document.querySelector('iframe[data-dcbpv-compose-frame]')?.contentWindow.fixtureListReady);
    assert.equal(await editor().locator('#txtcon_input').inputValue(),'늦은 응답 중 초안');
    await editor().locator('#dcbpv-picker-header button').click();
    await editor().locator('.tx_dccon').click();
    await editor().locator('#div_con.dcbpv-picker-panel').waitFor({state:'visible',timeout:2500});
    await editor().locator('#div_con .img_dccon').click();
    assert.equal(listReads,1,'a late body-level response is reused when reopening');
    assert.equal(writes.length,0);await close();checks++;

    reset();await render();await open();
    await editor().locator('body').evaluate(body=>{
      const trigger=body.querySelector('.tx_txtcon'),nativeClick=trigger.onclick;
      trigger.onclick=null;
      setTimeout(()=>{trigger.onclick=nativeClick;window.fixtureHandlerReady=true;},700);
    });
    await editor().locator('.tx_txtcon').click();
    await editor().locator('#dcbpv-picker-loading').filter({hasText:'글자콘 입력창'}).waitFor();
    await editor().locator('body').evaluate(()=>new Promise(resolve=>{
      const timer=setInterval(()=>{if(window.fixtureHandlerReady){clearInterval(timer);resolve();}},25);
    }));
    await editor().locator('#dcbpv-picker-loading').filter({hasText:'원문 보기'}).waitFor({timeout:17000});
    assert.equal(writes.length,0);
    await editor().locator('#dcbpv-picker-header button').click();
    await editor().locator('.tx_txtcon').click();
    await editor().locator('#txtcon_input').fill('준비 후 첨부');
    await editor().locator('#btn_txtcon_submit').click();
    assert.equal(await editor().locator('.dcbpv-textcon').textContent(),'준비 후 첨부');
    assert.equal(writes.length,0);await close();checks++;

    reset();slowArticleImage=true;await render();
    const replyBeforePrepare=await page.locator('[data-act=compose-reply][data-target="101"]').elementHandle();
    await open();
    assert.equal(await editor().locator('body').evaluate(()=>document.readyState),'interactive','input is usable before unrelated article images finish');
    assert.equal(await editor().locator('body').evaluate(()=>window.fixtureDeferredBeforePrepare),true,'deferred native handlers run before preparation');
    await editor().locator('.cmt_info[data-no="101"]').evaluate(row=>{
      row.insertAdjacentHTML('beforeend','<div class="cmt_mdf_del" data-my="Y" re_no="101"><button class="btn_cmt_delete">삭제</button></div>');
    });
    await page.locator('[data-act=compose-delete][data-target="101"]').waitFor();
    await editor().locator('.cmt_mdf_del[re_no="101"]').evaluate(el=>el.remove());
    await page.locator('[data-act=compose-delete][data-target="101"]').waitFor({state:'detached'});
    assert.equal(await replyBeforePrepare.evaluate(el=>el.isConnected),true,'preparing the editor and refreshing ownership keep the reply button');
    await replyBeforePrepare.dispose();
    await editor().locator('textarea[id^=memo_]').fill('early draft');
    await editor().locator('.tx_dccon').click();await editor().locator('#div_con.dcbpv-picker-panel').waitFor({state:'visible'});
    assert.equal(writes.length,0);await close();slowArticleImage=false;checks++;

    // A warm post accepts text as part of render. Hold the native document until
    // explicitly released so these checks do not depend on machine/network speed.
    reset();
    const warmUrl=article('','8910');
    await render(warmUrl);await open();
    await editor().getByRole('textbox',{name:'댓글 내용'}).click();
    await editor().getByRole('textbox',{name:'댓글 내용'}).fill('기존 초안');
    await close();
    let releaseDocument,navigations=0;
    const documentGate=new Promise(resolve=>{releaseDocument=resolve;});
    const delayEditor=async route=>{navigations++;await documentGate;await route.fallback();};
    await page.route(warmUrl,delayEditor);
    await render(warmUrl);
    const restored=page.locator('.dcbpv-resume-input');
    assert.equal(await restored.inputValue(),'기존 초안');
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.equal(await page.locator('iframe[data-dcbpv-compose-frame]').count(),0,'reading a warm preview does not start the native document');
    assert.equal(navigations,0);
    await restored.fill('로딩 중 작성');
    await restored.dispatchEvent('compositionstart');
    assert.equal(await restored.inputValue(),'로딩 중 작성');
    releaseDocument();
    await editor().locator('#dcbpv-native-editor').waitFor({state:'attached'});
    await restored.evaluate(input=>{
      input.value='로딩 중 작성한 댓글';
      input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
      input.setSelectionRange(2,5);
    });
    await restored.dispatchEvent('compositionend');
    await restored.waitFor({state:'detached'});
    const nativeMemo=editor().getByRole('textbox',{name:'댓글 내용'});
    assert.deepEqual(await nativeMemo.evaluate(input=>[input.value,input.selectionStart,input.selectionEnd,document.activeElement===input]),['로딩 중 작성한 댓글',2,5,true]);
    assert.equal(navigations,1);assert.equal(writes.length,0);
    await nativeMemo.press('End');await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
    assert.equal(writes.length,1);assert.equal(writes[0].memo,'로딩 중 작성한 댓글');
    await close();await page.unroute(warmUrl,delayEditor);checks++;

    await render(article('mini/','8910'));
    assert.equal(await restored.count(),0,'gallery type is part of the snapshot key');await close();
    await render(warmUrl);await close();
    await page.evaluate(()=>{
      const now=Date.now;
      Date.now=()=>now()+121000;
      try{window.composeTest.renderPreview(window.fixtureData);}finally{Date.now=now;}
    });
    assert.equal(await restored.count(),0,'an expired snapshot uses the normal native path');
    await open();await close();checks++;

    reset();await render(warmUrl);await open();
    await nativeMemo.click();
    await nativeMemo.fill('일반 댓글 초안');
    await page.locator('[data-act=compose-reply][data-target="101"]').click();
    await page.locator('[data-composer-target]').filter({hasText:'답글'}).waitFor();
    await nativeMemo.fill('답글 초안');await close();
    const withoutTarget=route=>route.fulfill({contentType:'text/html',body:nativeDocument(warmUrl).replace('class="btn_reply_write_all"','')});
    await page.route(warmUrl,withoutTarget);await render(warmUrl);
    await finish('답글 대상');
    assert.equal(await restored.inputValue(),'답글 초안','a removed reply target cannot turn a draft into a top-level comment');
    await page.locator('[data-act=compose-reply-cancel]').click();
    await open();assert.equal(await nativeMemo.inputValue(),'일반 댓글 초안');
    assert.equal(writes.length,0);await close();await page.unroute(warmUrl,withoutTarget);checks++;

    for (const prefix of ['', 'mgallery/', 'mini/', 'person/']) {
      reset(); await render(article(prefix,'910')); await open();
      assert.equal(await page.locator('[data-act=compose]').getAttribute('aria-expanded'),'true');
      assert.equal(await page.evaluate(()=>document.activeElement.tagName),'BUTTON','default opening does not steal focus into the iframe');
      assert.equal(await page.locator('.dcbpv-scroll').evaluate(el=>el.scrollTop),0,'default opening does not jump to comments');
      assert.equal(await page.locator('.dcbpv-time').first().textContent(),'2026.10.26 PM 09:12:56');
      await editor().locator('textarea[id^=memo_]').fill('<img src=x onerror=alert(1)> test');
      await editor().locator('.repley_add').click();
      await finish('등록된 댓글을 확인');
      assert.equal(writes.length,1); assert.equal(reads,2);
      assert.equal(writes[0]._GALLTYPE_,{'':'G','mgallery/':'M','mini/':'MI','person/':'PR'}[prefix]);
      assert.equal(writes[0].service_code,'fixture-live-code');
      assert.equal(await page.locator('.dcbpv-comments-title').textContent(),'댓글 3개');
      assert.equal(await page.locator('.dcbpv-comment-html img[src="x"]').count(),0);
      assert.equal(await editor().locator('body').evaluate(()=>window.nativeSubmits),0,'native retry/password-saving handler never runs');
      await close(); checks++;
    }

    for (const target of ['101','102']) {
      reset(); await render(); await open();
      await editor().locator('textarea[id^=memo_]').fill('general draft');
      const originalFrame=page.frames().find(f=>f.url().includes('no=10'));
      await page.locator(`[data-dcbpv-native-id="${target}"] .dcbpv-comment-body`).click();
      await page.waitForFunction(()=>document.querySelector('.dcbpv-composer iframe')?.style.visibility==='visible');
      assert.equal(page.frames().find(f=>f.url().includes('no=10')),originalFrame,'reply selection keeps native form/security state');
      await editor().locator('#memo_10').fill('target draft');
      await page.locator('[data-act=compose-reply-cancel]').click();
      assert.equal(await editor().locator('#memo_10').inputValue(),'general draft');
      await page.locator(`[data-act="compose-reply"][data-target="${target}"]`).click();
      assert.equal(await editor().locator('#memo_10').inputValue(),'target draft');
      await editor().locator('#memo_10').fill('reply text');
      await editor().locator('.repley_add').click();
      await finish('등록된 댓글을 확인');
      assert.equal(writes[0].c_no,'101'); assert.equal(writes[0].reply_no,target);
      await close(); checks++;
    }

    reset(); member=false; await render(); await open();
    assert.equal(await editor().getByRole('textbox',{name:'닉네임'}).isVisible(),true);
    assert.equal(await editor().getByLabel('댓글 비밀번호').isVisible(),true);
    assert.equal(await editor().getByPlaceholder('댓글을 남겨보세요').isVisible(),true);
    assert.equal(await page.locator('.dcbpv-compose-actions').isVisible(),false);
    await editor().locator('#name_10').fill('guest');
    await editor().locator('#password_10').fill('fixture-password');
    await editor().locator('textarea[id^=memo_]').fill('guest comment');
    assert.equal(await editor().locator('#dcbpv-counter').textContent(),'13 / 400자');
    assert.equal(await editor().locator('.repley_add').textContent(),'댓글 등록');
    await editor().locator('.repley_add').click(); await finish('등록된 댓글을 확인');
    assert.equal(writes[0].name,'guest');assert.equal(writes[0].password,'fixture-password');
    assert.equal(await editor().locator('#password_10').inputValue(),'fixture-password');
    assert.equal(await editor().locator('textarea[id^=memo_]').inputValue(),'');
    await editor().locator('textarea[id^=memo_]').fill('second comment');await editor().locator('.repley_add').click();
    await page.waitForFunction(()=>document.querySelector('.dcbpv-comments-title').textContent==='댓글 4개');
    assert.equal(writes.length,2);assert.equal(writes[1].password,'fixture-password');
    assert.equal(await page.locator('[data-act=compose-delete]').count(),2);
    await page.locator('[data-act=compose-delete][data-target="103"]').click();
    assert.equal(deletes.length,0,'opening confirmation never deletes');
    responseMode='reject';
    await editor().locator('[data-dcbpv-delete-confirm]').click();await finish('삭제하지 못했습니다');
    assert.equal(await page.locator('[data-dcbpv-native-id="103"]').count(),1,'failed delete leaves comment visible');
    responseMode='success';
    await editor().locator('[data-dcbpv-delete-confirm]').click();await finish('댓글을 삭제');
    assert.equal(deletes.length,2);assert.equal(deletes[0].re_password,'fixture-password');
    assert.equal(await page.locator('[data-dcbpv-native-id="103"]').count(),0);
    await close();await render();await open();
    assert.equal(await editor().locator('#password_10').inputValue(),'','closing ends the credential session');
    assert.equal(await page.locator('[data-act=compose-delete]').count(),0,'guest ownership is never inferred in a new preview session');
    await close();checks++;

    for(const [index,mode] of ['lagged-receipt','manual-receipt','throttled-read','lost-reply'].entries()){
      reset();responseMode=mode;member=mode==='lost-reply';
      const no=String(1800+index);await render(article('',no));await open();
      if(!member){
        await editor().locator('#name_'+no).fill('guest');
        await editor().locator('#password_'+no).fill('fixture-password');
      }
      await editor().locator('textarea[id^=memo_]').fill('same comment');
      await editor().locator('.repley_add').click();
      if(mode==='manual-receipt'||mode==='throttled-read'){
        const check=editor().getByRole('button',{name:'등록 결과 확인',exact:true});
        await check.waitFor();assert.equal(reads,mode==='manual-receipt'?4:2);
        assert.equal(await editor().locator('.repley_add').isDisabled(),true);
        await check.click();
      }
      await finish('등록된 댓글을 확인');
      assert.equal(writes.length,1,'confirming a delayed post must never repeat the write');
      assert.equal(await page.locator('[data-act=compose-delete][data-target="103"]').count(),1);
      assert.equal(await page.locator('[data-act=compose-delete][data-target="104"]').count(),0);
      assert.equal(await editor().locator('.repley_add').isEnabled(),true);
      await close();checks++;
    }

    for (const [index,mode] of ['reject','captcha','403','429','503','unknown'].entries()) {
      reset(); responseMode=mode; await render(article('', String(50+index))); await open();
      await editor().locator('textarea[id^=memo_]').fill('preserved draft');
      await editor().locator('.repley_add').click();
      await page.waitForFunction(()=>{const text=document.querySelector('.dcbpv-composer [role="status"]').textContent;return !!text && !/전송 중|댓글 작성 도구를 준비하고 있어요/.test(text)});
      assert.equal(writes.length,1); assert.equal(await editor().locator('textarea[id^=memo_]').inputValue(),'preserved draft');
      assert.doesNotMatch(await page.locator('.dcbpv-composer [role="status"]').textContent(),/등록된 댓글을 확인/);
      assert.equal(await page.locator('.dcbpv-comments-title').textContent(),'댓글 2개');
      await close();
      if (mode === 'unknown') {
        await render(article('', String(50+index)));
        await page.locator('.dcbpv-saved-draft').waitFor();
        assert.equal(await page.locator('.dcbpv-saved-draft').inputValue(),'preserved draft');
        assert.equal(writes.length,1,'an uncertain result cannot silently be resubmitted after reopening');
        await close();
      }
      checks++;
    }

    reset(); await render(article('', '20')); await open();
    await editor().locator('textarea[id^=memo_]').fill('keep during refresh');
    for (const width of [360,540,1100]) {
      await page.setViewportSize({width,height:820});
      assert.equal(await page.locator('.dcbpv-composer').evaluate(node=>node.scrollWidth<=node.clientWidth+1),true,`${width}px composer fits`);
      await page.waitForFunction(()=>document.querySelector('.dcbpv-composer iframe').clientHeight<300);
      // Resizing the viewport updates the editor height on the next animation frame.
      await page.frames().find(f=>f.url().includes('no=20')).waitForFunction(()=>document.documentElement.scrollHeight<=innerHeight+1);
      assert.equal(await editor().locator('html').evaluate(el=>el.scrollHeight<=innerHeight+1),true,'no nested scroll or hidden article blank space');
      assert.equal(await page.locator('.dcbpv-comment-item').first().evaluate(node=>node.scrollWidth<=node.clientWidth+1),true,'nickname/time/actions stay inside the comment');
      assert.equal(await page.locator('.dcbpv-comment-item').first().locator('.nickname').textContent(),'송채경');
    }
    await page.screenshot({path:path.join(root,'test-results/preview-compose-fixture.png')});
    const frameBefore=page.frames().find(f=>f.url().includes('no=20'));
    await page.evaluate(()=>{window.composeTest.updatePreviewComments(window.fixtureData); window.composeTest.renderPreview(window.fixtureData);});
    assert.equal(page.frames().find(f=>f.url().includes('no=20')),frameBefore);
    assert.equal(await editor().locator('textarea[id^=memo_]').inputValue(),'keep during refresh');
    await editor().locator('.repley_add').evaluate(button=>button.click());
    assert.equal(writes.length,0,'synthetic click never submits');
    await page.locator('[data-act="compose-cancel"]').click();
    await page.evaluate(()=>window.composeTest.renderPreview(window.fixtureData));
    assert.equal(await page.locator('[data-act=compose]').getAttribute('aria-expanded'),'false');
    await page.locator('[data-act=compose]').click();await open();
    assert.equal(await editor().locator('textarea[id^=memo_]').inputValue(),'keep during refresh');
    await editor().locator('textarea[id^=memo_]').press('Escape');
    await page.locator('#dcb-preview-overlay').waitFor({state:'detached'});
    await close(); checks++;

    reset();await render(article('', '21'));await open();
    await editor().locator('textarea[id^=memo_]').fill('native guard');
    await editor().locator('body').evaluate(()=>{window.nativeReject=true});
    await editor().locator('.repley_add').click();await finish('인증 영역');
    assert.equal(writes.length,0,'native security rejection is respected even if an old code exists');await close();checks++;

    for (const hiddenField of [false,true]) {
      reset(); member=false; records[0].name='ㅇㅇ';records[0].ip='222.117';
      await render(article('', '9922'));await open();
      await page.locator('[data-act=compose-reply][data-target="101"]').click();
      await page.locator('[data-composer-target]').filter({hasText:'ㅇㅇ(222.117)에게 답글'}).waitFor();
      await editor().locator('body').evaluate((body,hiddenField)=>{
        document.querySelector('#kcaptcha_use').value='Y';
        if (hiddenField) body.querySelector('.cmt_txt_cont').insertAdjacentHTML('beforeend','<div style="display:none"><input id="code_9922" value="stale"></div>');
      },hiddenField);
      await editor().locator('#name_9922').fill('guest');
      await editor().locator('#password_9922').fill('fixture-password');
      await editor().locator('#memo_9922').fill('no active image input');
      await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
      assert.equal(writes.length,1);assert.equal(writes[0].code,undefined);
      await close();checks++;
    }

    reset();responseMode='image-needed';await render(article('', '9923'));await open();
    await editor().locator('#memo_9923').fill('preserve on missing image');
    await editor().locator('.repley_add').click();await finish('이미지 인증을 요청');
    await editor().locator('.repley_add').click();await finish('이미지 인증을 요청');
    assert.equal(writes.length,1,'do not retry when the server requested an unavailable image challenge');
    assert.equal(await editor().locator('#memo_9923').inputValue(),'preserve on missing image');
    await close();checks++;

    reset();captcha=true;await render(article('', '22'));await open();
    await editor().locator('textarea[id^=memo_]').fill('captcha comment');await editor().locator('.repley_add').click();await finish('자동입력 방지');
    assert.equal(writes.length,0);
    await editor().locator('.btn_kcap_refresh').click();await editor().locator('#code_22').fill('fixture-answer');
    await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
    assert.equal(writes[0].code,'fixture-answer');assert.equal(await editor().locator('#code_22').inputValue(),'');await close();checks++;

    for(const [number,mode] of ['captcha-v2','captcha'].entries()){
      reset();responseMode=mode;await render(article('',String(70+number)));await open();
      await editor().locator('textarea[id^=memo_]').fill('captcha retry');await editor().locator('.repley_add').click();
      if(mode==='captcha-v2'){
        await editor().locator('#fixture-recaptcha').click();
        await finish('인증 완료');
        assert.equal(await page.locator('.dcbpv-composer [role="status"]').textContent(),'인증 완료');
        assert.equal(writes.length,1,'solving CAPTCHA never automatically re-posts');
        await editor().locator('body').evaluate(()=>window.fixtureRecaptchaOptions['expired-callback']());await finish('만료');
        await editor().locator('#fixture-recaptcha').click();
      }else await finish('추가 인증');
      responseMode='success';await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
      assert.equal(writes.length,2);assert.equal(writes[1][mode==='captcha-v2'?'g-recaptcha-response':'g-recaptcha-token'],mode==='captcha-v2'?'fixture-v2-token':'fixture-v3-token');
      await close();checks++;
    }

    reset();turnstile=true;await render(article('','72'));await open();
    await editor().locator('#fixture-turnstile').waitFor();
    assert.equal(await editor().locator('textarea[id^=memo_]').isVisible(),true,'inline Turnstile must not hide the native memo wrapper');
    assert.equal(await editor().locator('.repley_add').isVisible(),true,'inline Turnstile must not hide submit');
    await editor().locator('textarea[id^=memo_]').fill('turnstile');await editor().locator('.repley_add').click();
    assert.equal(writes.length,0);await editor().locator('#fixture-turnstile').click();assert.equal(writes.length,0);
    await finish('인증 완료');
    assert.equal(await page.locator('.dcbpv-composer [role="status"]').textContent(),'인증 완료');
    assert.equal(await editor().locator('textarea[id^=memo_]').isVisible(),true,'authentication completion keeps the memo visible');
    assert.equal(await editor().locator('.tx_dccon').isVisible(),true,'authentication keeps media tools visible');
    assert.equal(await editor().locator('.repley_add').isVisible(),true,'authentication completion keeps submit visible');
    await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
    assert.equal(writes.length,1);assert.equal(writes[0]['cf-turnstile-response'],'fixture-turnstile-token');await close();checks++;

    reset();own=true;records[0].my_cmt='Y';records[0].del_btn='Y';await render(article('','73'));await open();
    assert.equal(await page.locator('[data-act=compose-delete]').count(),1);
    await editor().locator('textarea[id^=memo_]').fill('draft while deleting');
    await page.locator('[data-act=compose-delete]').click();await editor().locator('[data-dcbpv-delete-confirm]').click();await finish('댓글을 삭제');
    assert.equal(deletes.length,1);assert.equal(deletes[0].re_password,undefined);assert.equal(deletes[0].ci_t,'fixture-csrf');
    assert.equal(await editor().locator('textarea[id^=memo_]').inputValue(),'draft while deleting');await close();checks++;

    reset();own=true;records[0].my_cmt='Y';records[0].del_btn='Y';await render(article('','74'));await open();
    responseMode='captcha-v2';
    await page.locator('[data-act=compose-delete][data-target="101"]').click();
    await editor().locator('[data-dcbpv-delete-confirm]').click();
    await editor().locator('#fixture-recaptcha').click();
    assert.equal(deletes.length,1,'solving deletion CAPTCHA never resubmits');
    await finish('인증 완료');
    assert.equal(await page.locator('.dcbpv-composer [role="status"]').textContent(),'인증 완료');
    assert.equal(await page.locator('[data-dcbpv-native-id="101"]').count(),1);
    responseMode='success';await editor().locator('[data-dcbpv-delete-confirm]').click();await finish('댓글을 삭제');
    assert.equal(deletes.length,2);assert.equal(deletes[1]['g-recaptcha-response'],'fixture-v2-token');
    await close();checks++;

    reset();await render(article('','75'));await open();
    await editor().locator('body').evaluate(body=>{
      body.querySelector('#comment_li_101').remove();
    });
    await page.waitForTimeout(60);
    await page.locator('[data-act=compose-reply][data-target="101"]').click();await finish('대상');
    await editor().locator('body').evaluate(body=>{
      const row=document.createElement('div');row.className='cmt_info';row.dataset.no='101';
      row.innerHTML='<button class="btn_reply_write_all">답글</button><span class="date_time" title="2026.10.26 23:59:59">23:59</span>';
      body.append(row);
    });
    await page.waitForFunction(()=>document.querySelector('.dcbpv-time').textContent==='2026.10.26 PM 11:59:59');
    await page.locator('[data-act=compose-reply][data-target="101"]').click();
    await editor().locator('textarea[id^=memo_]').fill('late native comment');await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
    assert.equal(writes[0].c_no,'101');assert.equal(writes[0].reply_no,'101');await close();checks++;

    reset(); delay=350;await render(article('', '30'));await open();
    await editor().locator('textarea[id^=memo_]').fill('once');
    await editor().locator('.repley_add').dblclick();await finish('등록된 댓글을 확인');
    assert.equal(writes.length,1);await close();checks++;

    reset();delay=400;await render(article('', '40'));await open();
    await editor().locator('textarea[id^=memo_]').fill('late response');await editor().locator('.repley_add').click();
    await close();await render(article('', '41'));await page.waitForTimeout(600);
    assert.equal(await page.locator('.dcbpv-comments-title').textContent(),'댓글 2개');
    assert.equal(await page.locator('.dcbpv-composer').count(),1,'new article has its own default-open editor');
    assert.equal(await page.locator('.dcbpv-composer iframe').getAttribute('src'),article('', '41'));await close();checks++;

    const times=await page.evaluate(()=>['2026.01.01 00:00:00','2026-10-26 12:00:00','2025-12-31T15:00:00Z','21:12:56','2026.02.30 23:00:00'].map(window.composeTest.formatPreviewCommentTime));
    assert.deepEqual(times,['2026.01.01 AM 12:00:00','2026.10.26 PM 12:00:00','2026.01.01 AM 12:00:00','21:12:56','2026.02.30 23:00:00']);checks++;

    reset();await render(article('','80'));await open();
    await page.locator('[data-dcbpv-native-id="101"] .dcbpv-comment-body').evaluate(body=>{body.innerHTML='<a href="#probe">link</a><span>text to select</span>';body.querySelector('a').onclick=event=>event.preventDefault();});
    await page.locator('[data-dcbpv-native-id="101"] .dcbpv-comment-body a').click();
    assert.equal(await page.locator('[data-composer-target]').textContent(),'댓글 작성');
    await page.locator('[data-dcbpv-native-id="101"] .dcbpv-comment-body span').evaluate(span=>{const range=document.createRange();range.selectNodeContents(span);getSelection().removeAllRanges();getSelection().addRange(range);span.dispatchEvent(new MouseEvent('click',{bubbles:true,button:0}));});
    assert.equal(await page.locator('[data-composer-target]').textContent(),'댓글 작성');
    await page.evaluate(()=>getSelection().removeAllRanges());
    await page.locator('[data-act=compose-reply][data-target="101"]').press('Enter');
    await page.waitForFunction(()=>document.querySelector('[data-composer-target]').textContent.includes('송채경'));
    assert.equal(writes.length,0);await close();checks++;

    reset();member=false;records=[];commentReadMode='empty-null';
    await render(article('mgallery/','9901'));await open();
    await editor().locator('#name_9901').fill('비회원');
    await editor().locator('#password_9901').fill('fixture-only');
    await editor().locator('.tx_txtcon').click();
    await editor().locator('#txtcon_input').fill('첫 글자콘');
    await editor().locator('#btn_txtcon_submit').click();
    assert.equal(writes.length,0);
    await editor().locator('.repley_add').click();
    await finish('등록된 댓글을 확인');
    assert.equal(writes.length,1);assert.equal(writes[0]._GALLTYPE_,'M');
    await close();checks++;

    reset();commentReadMode='invalid';await render(article('mgallery/','9902'));await open();
    await editor().locator('.tx_txtcon').click();
    await editor().locator('#txtcon_input').fill('응답 오류 중 보존');
    await editor().locator('#btn_txtcon_submit').click();
    await editor().locator('.repley_add').click();
    await finish('등록 전 댓글');
    assert.equal(writes.length,0);
    assert.equal(await editor().locator('.dcbpv-textcon').textContent(),'응답 오류 중 보존');
    assert.equal(await editor().locator('.repley_add').isEnabled(),true);
    commentReadMode='array';await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
    assert.equal(writes.length,1);await close();checks++;

    for(const kind of ['dccon','txtcon']){
      reset();member=false;await render(article('mgallery/','9903'));await open();
      await editor().locator('#name_9903').fill('비회원');
      await editor().locator('#password_9903').fill('fixture-only');
      await editor().locator('body').evaluate(body=>{
        const holder=document.createElement('div');holder.dataset.kcapHide='';holder.hidden=true;
        holder.innerHTML='<input id="code_9903" aria-label="자동입력 방지코드">';
        body.querySelector('.cmt_txt_cont').append(holder);
        window.kcap_open=()=>{holder.removeAttribute('data-kcap-hide');holder.hidden=false;return true;};
      });
      await editor().locator(kind==='dccon'?'.tx_dccon':'.tx_txtcon').click();
      if(kind==='dccon')await editor().locator('.img_dccon').click();
      else{await editor().locator('#txtcon_input').fill('숨김 인증 자리');await editor().locator('#btn_txtcon_submit').click();}
      responseMode='image-needed';await editor().locator('.repley_add').click();await finish('자동입력');
      assert.equal(writes.length,1,'a hidden placeholder is not an active image challenge');
      assert.equal(await editor().locator('#code_9903').isVisible(),true,'a server challenge opens the native input');
      assert.equal(await editor().locator('#dcbpv-selection').isVisible(),true);
      assert.equal(writes[0].code,undefined);
      responseMode='success';await editor().locator('#code_9903').fill('fixture-code');
      await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
      assert.equal(writes.length,2);assert.equal(writes[1].code,'fixture-code');
      await close();checks++;
    }

    reset();turnstile=true;await render(article('mgallery/','9904'));await open();
    await editor().locator('#fixture-turnstile').click();
    await editor().locator('.tx_txtcon').click();
    await editor().locator('#txtcon_input').fill('인증 오류 중 보존');
    await page.locator('.dcbpv-picker-open').waitFor({state:'visible'});
    await editor().locator('#btn_txtcon_submit').click();
    // The frame and its host resize separately when returning to the editor.
    // Wait for the selection and the host before clicking the relocated button.
    await editor().locator('#dcbpv-selection .dcbpv-textcon').waitFor({state:'visible'});
    await page.locator('.dcbpv-picker-open').waitFor({state:'hidden'});
    await editor().locator('body').evaluate(()=>{
      window.fixtureOriginalAuthFields=window.ts_cmt_fields;
      window.ts_cmt_fields=()=>{throw new Error('fixture authentication unavailable');};
    });
    await editor().locator('.repley_add').click();await finish('인증 영역');
    assert.equal(writes.length,0);
    assert.equal(await editor().locator('.dcbpv-textcon').textContent(),'인증 오류 중 보존');
    await editor().locator('body').evaluate(()=>{window.ts_cmt_fields=window.fixtureOriginalAuthFields;});
    await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
    assert.equal(writes.length,1);await close();checks++;

    for(const kind of ['dccon','txtcon'])for(const target of ['', '101','102']){
      reset();await render(article('',String(100+checks)));await open();
      if(target)await page.locator(`[data-act=compose-reply][data-target="${target}"]`).click();
      await editor().locator(kind==='dccon'?'.tx_dccon':'.tx_txtcon').click();
      if(kind==='dccon')await editor().locator('.img_dccon').click();
      else {await editor().locator('#txtcon_input').fill('테스트');await editor().locator('#btn_txtcon_submit').click();}
      assert.equal(writes.length,0,'selection must not send native POST');assert.equal(await editor().locator('body').evaluate(()=>window.nativeMediaSubmits),0);
      if(!target){
        await page.locator('[data-act=compose-reply][data-target="101"]').click();
        assert.equal(await editor().locator('#dcbpv-selection').isVisible(),false);
        await page.locator('[data-act=compose-reply-cancel]').click();
        assert.equal(await editor().locator('#dcbpv-selection').isVisible(),true,'selection survives reply target changes');
      }
      await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');assert.equal(writes.length,1);
      assert.equal(writes[0].ci_t,'fixture-csrf');assert.equal(writes[0]._GALLTYPE_,'G');assert.equal(writes[0].memo,undefined);
      assert.equal(writes[0].c_no,target?'101':undefined);assert.equal(writes[0].reply_no,target||undefined);
      if(kind==='dccon'){assert.equal(writes[0].package_idx,'12');assert.equal(writes[0].detail_idx,'34');assert.equal(await page.locator('.dcbpv-comment-html img[src*="dccon.php"]').count(),1);}
      else{assert.equal(writes[0].txtcon_text,'테스트');assert.equal(writes[0].txtcon_bg,'ffffff');assert.equal(await page.locator('.dcbpv-comment-html .txtcon_txt').textContent(),'테스트');}
      assert.equal(await editor().locator('#dcbpv-selection').isVisible(),false);await close();checks++;
    }
    for(const kind of ['dccon','txtcon']){
      reset();await render(article('',String(100+checks)));await open();await editor().locator('#memo_'+String(100+checks)).fill('보존할 초안');
      await editor().locator(kind==='dccon'?'.tx_dccon':'.tx_txtcon').click();
      if(kind==='dccon')await editor().locator('.img_dccon').click();else{await editor().locator('#txtcon_input').fill('인증');await editor().locator('#btn_txtcon_submit').click();}
      responseMode='captcha-v2';await editor().locator('.repley_add').click();await editor().locator('#fixture-recaptcha').click();await finish('인증 완료');
      assert.equal(await editor().locator('body').evaluate(()=>window.fixtureRecaptchaOptions.sitekey),'6LcJyr4UAAAAAOy9Q_e9sDWPSHJ_aXus4UnYLfgL');
      assert.equal(writes.length,1);assert.equal(await editor().locator('#dcbpv-selection').isVisible(),true);assert.equal(await editor().locator('#memo_'+String(100+checks)).inputValue(),'보존할 초안');
      responseMode='success';await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');assert.equal(writes.length,2);assert.equal(writes[1]['g-recaptcha-response'],'fixture-v2-token');await close();checks++;
    }
    for(const kind of ['dccon','txtcon'])for(const mode of ['reject','unknown','mismatch','403','429','503','captcha']){
      reset();await render(article('mini/',String(400+checks)));await open();
      await editor().locator(kind==='dccon'?'.tx_dccon':'.tx_txtcon').click();
      if(kind==='dccon')await editor().locator('.img_dccon').click();else{await editor().locator('#txtcon_input').fill('검증');await editor().locator('#btn_txtcon_submit').click();}
      responseMode=mode;await editor().locator('.repley_add').click();
      await page.waitForFunction(()=>{const text=document.querySelector('.dcbpv-composer [role="status"]').textContent;return !!text&&!/전송 중|댓글 작성 도구를 준비하고 있어요/.test(text)});
      assert.equal(writes.length,1);assert.equal(writes[0]._GALLTYPE_,'MI');
      assert.equal(await editor().locator('#dcbpv-selection').isVisible(),true);
      assert.doesNotMatch(await page.locator('.dcbpv-composer [role="status"]').textContent(),/등록된 댓글을 확인/);
      if(mode==='captcha'){
        await finish('추가 인증');responseMode='success';await editor().locator('.repley_add').click();await finish('등록된 댓글을 확인');
        assert.equal(writes.length,2);assert.equal(writes[1]['g-recaptcha-token'],'fixture-v3-token');
        assert.deepEqual(await editor().locator('body').evaluate(()=>window.fixtureV3),{key:'6Lc-Fr0UAAAAAOdqLYqPy53MxlRMIXpNXFvBliwI',action:'insert_icon'});
      }else if(mode!=='reject')assert.equal(await editor().locator('.repley_add').isDisabled(),true,'uncertain writes stay locked');
      await close();checks++;
    }
    for(const cancel of [false,true]){
      reset();await render(article('',String(800+checks)));await open();
      await editor().locator('body').evaluate(body=>{
        window.fixtureListRequests=0;window.fixtureListReady=false;
        body.querySelector('.tx_dccon').onclick=event=>{window.fixtureListRequests++;const trigger=event.currentTarget;setTimeout(()=>{const panel=body.querySelector('#div_con');trigger.after(panel);panel.style.display='block';window.fixtureListReady=true;},700);};
      });
      await editor().locator('.tx_dccon').click();
      await editor().locator('#dcbpv-picker-loading').waitFor({state:'visible'});
      assert.equal(await editor().locator('body').evaluate(()=>window.fixtureListReady),false,'loading feedback precedes the native list response');
      if(cancel)await editor().locator('#dcbpv-picker-header button').click();
      const f=page.frames().find(f=>f.url().includes('no='+String(800+checks)));await f.waitForFunction(()=>window.fixtureListReady);
      if(cancel){await page.locator('.dcbpv-picker-open').waitFor({state:'hidden'});await f.waitForFunction(()=>document.querySelector('#div_con').style.display==='none');}
      else{await editor().locator('.dcbpv-picker-panel').waitFor({state:'visible'});await editor().locator('#dcbpv-picker-header button').click();}
      assert.equal(await editor().locator('body').evaluate(()=>window.fixtureListRequests),1);assert.equal(writes.length,0);await close();checks++;
    }
    // Media emulation forces the same preference in every frame. Let the editor
    // iframe receive its real preferred scheme from the embedding preview.
    await page.emulateMedia({colorScheme:null});
    for(const width of [360,540,1100])for(const kind of ['dccon','txtcon']){
      await page.setViewportSize({width,height:width===360?640:820});
      await page.evaluate(dark => document.body.classList.toggle('dark', dark), width === 540);
      reset();await render(article('',String(600+checks)));await open();
      if(kind==='txtcon')await page.locator('[data-act=compose-reply][data-target="101"]').click();
      const originalFrame=page.frames().find(f=>f.url().includes('no='+String(600+checks)));
      await editor().locator('textarea[id^=memo_]').fill('첨부 전 초안');
      await page.evaluate(dark => document.body.classList.toggle('dark', dark), width !== 540);
      await originalFrame.waitForFunction(dark => {
        const field = document.querySelector('textarea[id^=memo_]');
        return getComputedStyle(field).backgroundColor === (dark ? 'rgb(30, 41, 59)' : 'rgb(255, 255, 255)');
      }, width !== 540);
      assert.equal(await editor().locator('textarea[id^=memo_]').inputValue(), '첨부 전 초안');
      await editor().locator('body').evaluate(body=>{
        // Relevant fixed-size rules from the official popup.css (261023).
        const style=document.createElement('style');style.textContent='.pop_content.dcconlayer{width:638px}.dccon_tab_btnbox{overflow:hidden;height:50px}.tab_btnlist{width:432px;padding:0 50px}.tab_btnlist li{float:left;width:70px;height:50px}.dccon_btn{width:69px;height:50px}.btn_dccon_next,.btn_dccon_prev{position:absolute;top:0;width:50px;height:50px}.txtcon_box{width:600px;height:132px}.latest_section_box{overflow:hidden;width:346px}.txt_dccon_box{padding:17px 19px 23px}';body.append(style);
        const panel=body.querySelector('#div_con'),icon=panel.querySelector('.img_dccon');
        const tabs=document.createElement('div');tabs.className='dccon_tab_btnbox fl';tabs.innerHTML='<button type="button" class="btn_dccon_prev">‹</button><ul class="tab_btnlist">'+Array.from({length:6},(_,i)=>'<li><button type="button" class="dccon_btn">'+(i+1)+'</button></li>').join('')+'</ul><button type="button" class="btn_dccon_next">›</button>';panel.prepend(tabs);
        panel.style.width='700px';panel.style.height='900px';
        const list=document.createElement('div');list.className='dcconlist';list.style.cssText='width:680px;height:700px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(72px,1fr));gap:8px';
        for(let i=0;i<30;i++){const copy=icon.cloneNode(true);copy.querySelector('img').src='https://dcimg5.dcinside.com/dccon.php?no=fixture';copy.style.height='72px';list.append(copy);}icon.remove();panel.append(list);
      });
      await editor().locator(kind==='dccon'?'.tx_dccon':'.tx_txtcon').click();
      await page.locator('.dcbpv-picker-open').waitFor({state:'visible'});
      await editor().locator('.dcbpv-picker-panel').waitFor({state:'visible'});
      // The site may reinsert its singleton beside the trigger after the list request.
      await editor().locator('.dcbpv-picker-panel').evaluate(panel=>{
        const trigger=document.querySelector(panel.id==='div_con'?'.tx_dccon':'.tx_txtcon');
        trigger.after(panel);
        panel.className='native-panel';
        panel.style.cssText='position:fixed;top:85%;width:1170px;display:block';
        const list=panel.querySelector('.dcconlist');
        if(list)list.style.cssText+=';position:fixed;top:85%;left:10%';
      });
      await originalFrame.waitForFunction(()=>{
        const panel=document.querySelector('#dcbpv-picker-dialog > .dcbpv-picker-panel');
        if(!panel)return false;
        const r=panel.getBoundingClientRect(), d=panel.parentElement.getBoundingClientRect();
        const first=panel.querySelector('.img_dccon,#txtcon_input')?.getBoundingClientRect();
        return r.width>0 && r.height>0 && r.left>=d.left && r.right<=d.right+1 &&
          r.top>=d.top && r.bottom<=d.bottom+1 && (!panel.querySelector('.img_dccon') ||
          first.top>=r.top && first.top<r.bottom);
      },null,{timeout:3000});
      const bounds=await editor().locator('#dcbpv-picker-dialog').evaluate(node=>{const r=node.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight,scroll:node.scrollHeight-node.clientHeight};});
      assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.right<=bounds.w&&bounds.bottom<=bounds.h&&bounds.scroll<=1,JSON.stringify(bounds));
      if(width===1100)assert.ok(bounds.right-bounds.x<=640,'desktop picker stays compact');
      assert.ok(await editor().locator('#dcbpv-picker-dialog').evaluate(el=>el.matches(':modal')));
      assert.ok(await editor().locator('.repley_add').isVisible(),'the editor remains rendered behind the separate modal');
      assert.ok(await editor().locator('textarea[id^=memo_]').isVisible());
      assert.equal(await editor().locator('textarea[id^=memo_]').inputValue(),'첨부 전 초안');
      assert.equal(await editor().locator('#dcbpv-picker-header button').isVisible(),true);
      assert.equal(await editor().locator('html').evaluate(el=>el.scrollHeight<=innerHeight+1),true,'no iframe document scroll');
      assert.equal(await editor().locator('.dcbpv-picker-panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'picker fits narrow screen');
      await page.screenshot({path:path.join(root,`test-results/preview-picker-${kind}-${width}.png`)});
      if(kind==='dccon')await editor().locator('.img_dccon').first().click();else{await editor().locator('#txtcon_input').fill('첨부 확인');await editor().locator('#btn_txtcon_submit').click();}
      await page.locator('.dcbpv-picker-open').waitFor({state:'hidden'});
      assert.equal(writes.length,0,'attaching is not posting');
      assert.equal(page.frames().find(f=>f.url().includes('no='+String(600+checks))),originalFrame,'picker never replaces the iframe');
      assert.equal(await editor().locator(kind==='dccon'?'#dcbpv-selection-preview img':'#dcbpv-selection-preview .dcbpv-textcon').count(),1);
      assert.equal(await editor().locator('textarea[id^=memo_]').isVisible(),false,'selected content is clear instead of an apparently empty editor');
      await originalFrame.waitForFunction(()=>document.documentElement.scrollHeight<=innerHeight+1);
      const frameTop=await page.locator('.dcbpv-composer iframe').evaluate(el=>el.getBoundingClientRect().top);
      const submitBottom=await editor().locator('.repley_add').evaluate(el=>el.getBoundingClientRect().bottom);
      assert.ok(frameTop+submitBottom<=await page.locator('.dcbpv-composer').evaluate(el=>el.getBoundingClientRect().bottom),'attachment and submit fit without scrolling the composer');
      await page.screenshot({path:path.join(root,`test-results/preview-attached-${kind}-${width}.png`)});
      await editor().locator('#dcbpv-selection button').click();
      assert.equal(await editor().locator('textarea[id^=memo_]').inputValue(),'첨부 전 초안');
      await editor().locator(kind==='dccon'?'.tx_dccon':'.tx_txtcon').click();await page.locator('.dcbpv-picker-open').waitFor();
      const pickerBack=editor().locator('#dcbpv-picker-header button');
      for (const init of [{repeat:true},{isComposing:true},{keyCode:229}]) {
        await pickerBack.evaluate((button,init)=>button.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,...init})),init);
        assert.ok(await pickerBack.isVisible());
      }
      if (kind==='txtcon') {
        await page.locator('.dcbpv-header [data-act=close]').focus();
        await page.keyboard.press('Escape');
      } else await pickerBack.press('Escape');
      await page.locator('.dcbpv-picker-open').waitFor({state:'hidden'});
      assert.equal(await page.locator('.dcbpv-composer').count(),1,'Escape closes only the picker');assert.equal(writes.length,0);
      await close();checks++;
    }
    await page.evaluate(() => document.body.classList.remove('dark'));
    await page.emulateMedia({colorScheme:'light'});
    for(const count of [20,50]){
      await page.setViewportSize({width:count===20?360:1100,height:850});
      reset();records.push(...Array.from({length:count-2},(_,i)=>({no:String(103+i),c_no:'0',depth:0,name:'writer'+i,memo:'long comment '+i})));await render(article('',String(200+count)));await open();
      await editor().locator('body').evaluate((body,count)=>{for(let i=0;i<count-2;i++){const row=document.createElement('div');row.className='cmt_info';row.dataset.no=String(103+i);row.innerHTML='<span class="btn_reply_write_all"></span>';body.append(row);}window.identityMarker='preserved';},count);
      await page.waitForFunction(count=>document.querySelectorAll('[data-act=compose-reply]').length>=count,count);
      for(const target of ['101',String(100+Math.floor(count/2)),'102']){
        const replyButton=page.locator(`[data-act=compose-reply][data-target="${target}"]`);await replyButton.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await page.evaluate(()=>new Promise(requestAnimationFrame));
        // Playwright may scroll the button again during its actionability
        // check. Measure the reader's position at the actual input boundary.
        await replyButton.evaluate(button=>button.addEventListener('pointerdown',()=>{
          window.fixtureReplyScrollTop=button.closest('.dcbpv-scroll').scrollTop;
        },{capture:true,once:true}));
        await replyButton.click();
        const top=await page.evaluate(()=>window.fixtureReplyScrollTop);
        await page.locator('.dcbpv-docked').waitFor({state:'visible'});assert.ok(Math.abs(await page.locator('.dcbpv-scroll').evaluate(el=>el.scrollTop)-top)<2,JSON.stringify({count,target,top,after:await page.locator('.dcbpv-scroll').evaluate(el=>el.scrollTop)}));
        assert.equal(await editor().locator('body').evaluate(()=>window.identityMarker),'preserved');
        const layout=await page.locator('.dcbpv-docked').evaluate(el=>{const r=el.getBoundingClientRect(),a=document.querySelector('.dcbpv-actions').getBoundingClientRect();return {right:r.right,left:r.left,bottom:r.bottom,actionsTop:a.top,height:r.height};});
        assert.ok(layout.left>=0&&layout.right<=(count===20?360:1100)&&layout.bottom<=layout.actionsTop&&layout.height<=410,JSON.stringify(layout));
        if(target==='101')await page.screenshot({path:path.join(root,`test-results/preview-docked-${count}.png`)});
        await page.locator('[data-act=compose-reply-cancel]').click();assert.ok(Math.abs(await page.locator('.dcbpv-scroll').evaluate(el=>el.scrollTop)-top)<2);
      }await close();checks++;
    }
    for(const mode of ['403','429','503','not_login','fail']){
      reset();listMode=mode;await render(article('',String(1000+checks)));await open();
      await editor().locator('.tx_dccon').click();
      await editor().locator('#dcbpv-picker-loading').filter({hasText:mode==='not_login'?'로그인이 필요한':mode==='fail'?'거절':`HTTP ${mode}`}).waitFor();
      assert.equal(listReads,1);assert.equal(writes.length,0);await close();checks++;
    }
    reset();listDelay=900;await render(article('','1100'));await open();
    await editor().locator('.tx_dccon').click();await page.waitForTimeout(100);
    await editor().locator('#dcbpv-picker-header button').click();await editor().locator('.tx_dccon').click();
    await editor().locator('#div_con.dcbpv-picker-panel').waitFor({state:'visible'});
    assert.equal(listReads,1,'reopen reuses the native in-flight list request');
    await editor().locator('.img_dccon').click();await editor().locator('#dcbpv-selection').waitFor({state:'visible'});
    assert.equal(writes.length,0);await close();checks++;
    for(const target of ['recent','icon','missing']){
      reset();listMode=JSON.stringify(target==='missing'?{target:'icon'}:{target,list:target==='recent'?'':[]});await render(article('',String(1120+checks)));await open();
      await editor().locator('.tx_dccon').click();
      await editor().locator('#dcbpv-picker-loading').filter({hasText:target==='recent'?'최근 사용한':target==='missing'?'올바른':'사용 가능한'}).waitFor();
      if(target==='missing'){
        assert.equal(listReads,1);
        listMode='ok';
        await editor().getByRole('button',{name:'패키지 다시 불러오기'}).click();
        await editor().locator('#div_con .img_dccon').click();
        await editor().locator('#dcbpv-selection').waitFor({state:'visible'});
        assert.equal(listReads,2);assert.equal(writes.length,0);await close();checks++;continue;
      }
      assert.equal(listReads,1);assert.equal(writes.length,0);await close();checks++;
    }
    reset();await render(article('','4900'));await open();
    await editor().locator('body').evaluate(()=>window.fixturePreload('ajaxSend'));
    await editor().locator('.tx_dccon').click();
    await editor().locator('#div_con.dcbpv-picker-panel').waitFor({state:'visible'});
    await editor().locator('body').evaluate(()=>window.fixturePreload('ajaxComplete'));
    assert.equal(await editor().locator('#dcbpv-picker-loading').isVisible(),false);
    await editor().locator('.img_dccon').click();await editor().locator('#dcbpv-selection').waitFor({state:'visible'});
    assert.equal(listReads,1);assert.equal(writes.length,0);await close();checks++;

    reset();await render(article('','4901'));await open();await editor().locator('.tx_txtcon').click();
    const panel=editor().locator('#div_txtcon.dcbpv-picker-panel');
    await panel.locator('#txtcon_input').fill('선택한 글자콘');
    await panel.evaluate(node=>{
      const stale=document.createElement('textarea');stale.id='txtcon_input';stale.hidden=true;
      document.body.prepend(stale);
      node.querySelector('.btn_color[aria-pressed="true"]').dataset.color='f5e1f0';
    });
    await panel.locator('#btn_txtcon_submit').click();
    assert.equal(await editor().locator('#dcbpv-selection .dcbpv-textcon').innerText(),'선택한 글자콘');
    assert.equal(await editor().locator('#dcbpv-selection .dcbpv-textcon').evaluate(n=>n.style.backgroundColor),'rgb(245, 225, 240)');
    assert.equal(writes.length,0);await close();checks++;
    reset();listDelay=900;await render(article('','1150'));await open();
    await editor().locator('.tx_dccon').click();await page.waitForTimeout(100);
    await editor().locator('#dcbpv-picker-header button').click();await editor().locator('.tx_txtcon').click();
    await editor().locator('#txtcon_input').fill('keep textcon draft');await page.waitForTimeout(1000);
    assert.equal(await editor().locator('#div_con').isVisible(),false,'late DCCon response must not replace textcon');
    assert.equal(await editor().locator('#txtcon_input').inputValue(),'keep textcon draft');
    assert.equal(await editor().locator('#div_txtcon').isVisible(),true);assert.equal(writes.length,0);await close();checks++;
    const denied=await page.evaluate(async()=>{
      const sender={id:'fixture-extension',url:location.href,frameId:0,tab:{id:1}};
      const base={operation:'prepare',url:'https://gall.dcinside.com/board/view/?id=fixture&no=10',key:'11111111-1111-4111-8111-111111111111',draft:''};
      return Promise.all([
        window.backendTest.handlePreviewCommentMessage({...base,url:'https://example.com/'},sender),
        window.backendTest.handlePreviewCommentMessage({...base,operation:'submit'},sender),
        window.backendTest.handlePreviewCommentMessage(base,{...sender,id:'other'}),
        window.backendTest.handlePreviewCommentMessage(base,{...sender,frameId:1})]);
    });
    assert.ok(denied.every(result=>!result.ok));checks++;
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('HeapProfiler.collectGarbage');const memoryBefore=await cdp.send('Memory.getDOMCounters');
    for(let i=0;i<20;i++){reset();turnstile=true;await render(article('',String(1200+i)));await open();await close();}
    await page.waitForTimeout(150);await cdp.send('HeapProfiler.collectGarbage');const memoryAfter=await cdp.send('Memory.getDOMCounters');
    assert.ok(memoryAfter.documents<=memoryBefore.documents+2,JSON.stringify({memoryBefore,memoryAfter}));
    assert.ok(memoryAfter.jsEventListeners<=memoryBefore.jsEventListeners+20,JSON.stringify({memoryBefore,memoryAfter}));
    fs.writeFileSync(path.join(root,'test-results/preview-compose-lifecycle.json'),JSON.stringify({cycles:20,before:memoryBefore,after:memoryAfter},null,2));checks++;
    assert.deepEqual(pageErrors,[]);
    console.log(`Preview composer: ${checks} scenarios passed (default/toggle, continuous writes, CAPTCHA v2/v3/Turnstile/image, replies, owner deletion, responsive layout, timestamps, drafts, duplicates, stale response, sender validation).`);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
