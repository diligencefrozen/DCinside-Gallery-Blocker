const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, firefox } = require('playwright');
const installRuntime = require('./helpers/content-runtime.cjs');
const file = name => path.join(__dirname, '..', name);

async function fixture(browser, html, url = 'https://gall.dcinside.com/board/lists/?id=dcbest') {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(url);
  await page.evaluate(() => {
    const listeners = [];
    const sync = { galleryBlockEnabled: false, builtinDcbestBlockEnabled: false };
    const local = { blockedUids: ['fixtureparent', 'fixturereply'] };
    function storage(data) {
      return {
        get(keys, done) {
          const result = { ...(typeof keys === 'object' && !Array.isArray(keys) ? keys : {}), ...data };
          done?.(result);
          return Promise.resolve(result);
        },
        async set(values) { Object.assign(data, values); }
      };
    }
    window.requests = [];
    window.chrome = { runtime: { onMessage: { addListener() {} }, sendMessage(message, done) {
      if (message.type === 'dcb.dcbestSource') { requests.push(message.no); window.finish = done; }
      else done?.({ ok: true });
    } }, storage: { sync: storage(sync), local: storage(local), onChanged: { addListener(fn) { listeners.push(fn); } } } };
    window.settings = patch => {
      const changes = Object.fromEntries(Object.entries(patch).map(([k,v]) => [k, { oldValue: sync[k], newValue: v }]));
      Object.assign(sync, patch);
      listeners.forEach(fn => fn(changes, 'sync'));
    };
  });
  await installRuntime(page);
  return page;
}

for (const engine of [chromium, firefox]) {
  test(engine.name() + ' Best filter shares one lookup, honors pending policy changes and independent keyword blocks', async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await fixture(browser, '<table><tr id="row" class="ub-content"><td class="gall_tit"><a href="/board/view/?id=dcbest&no=1">fixture title</a></td></tr></table>');
    for (const name of ['src/shared/keyword-matcher.js','src/shared/dcbest-settings.js','src/content/gallery/dcbest-source-filter.js'])
      await page.addScriptTag({ path: file(name) });
    await page.waitForSelector('#row[data-dcb-dcbest-no]');
    assert.deepEqual(await page.evaluate(() => requests), []);
    await page.evaluate(() => settings({ dcbestBlockedIds: ['fixture'], dcbestFilterEnabled: true, blockedIds: ['fixture'], galleryBlockEnabled: true }));
    await page.waitForFunction(() => requests.length === 1);
    await page.evaluate(() => { settings({ galleryBlockEnabled: false, dcbestFilterEnabled: false }); finish({ ok: true, gid: 'fixture' }); });
    await page.waitForFunction(() => !document.querySelector('#row').hasAttribute('data-dcb-dcbest-analyzing'));
    const row = page.locator('#row');
    for (const [patch, hidden] of [
      [{ dcbestFilterEnabled: true }, true], [{ galleryBlockEnabled: true, dcbestBlockedIds: [] }, true],
      [{ galleryBlockEnabled: false }, false], [{ keywordBlockEnabled: true, blockedKeywords: ['fixture'] }, true],
      [{ dcbestFilterEnabled: false }, true], [{ keywordBlockEnabled: false }, false]
    ]) {
      await page.evaluate(patch => settings(patch), patch);
      await row.waitFor({ state: hidden ? 'hidden' : 'visible' });
    }
    assert.deepEqual(await page.evaluate(() => requests), ['1']);
  });

  test(engine.name() + ' Best registration follows the original link without extra source requests', async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await fixture(browser, '<div class="write_div"><p>Fixture article</p></div>',
      'https://gall.dcinside.com/board/view/?id=dcbest&no=123');
    await page.evaluate(() => {
      const send = chrome.runtime.sendMessage;
      window.added = [];
      chrome.runtime.sendMessage = (message, done) => {
        if (message.type !== 'dcb.dcbestListChange') return send(message, done);
        added.push(message.id);
        settings({dcbestBlockedIds:[message.id]});
        return Promise.resolve({ok:true,changed:true,enabled:false});
      };
    });
    for (const name of ['src/shared/dcbest-settings.js','src/content/gallery/dcbest-register.js','src/content/gallery/dcbest-source-filter.js'])
      await page.addScriptTag({path:file(name)});
    const button = page.locator('.dcb-best-register');
    assert.equal(await button.count(),0);
    await page.locator('.write_div').evaluate(root => {
      root.insertAdjacentHTML('beforeend','<a href="/board/view/?id=fixture_a&no=1">원본 보기</a>');
    });
    await button.waitFor();
    await page.locator('.write_div a').evaluate(a => a.href = 'https://external.invalid/board/view/?id=bad&no=2');
    await button.waitFor({state:'detached'});
    await page.locator('.write_div a').evaluate(a => a.href = '/mini/board/view/?id=fixture_b&no=2');
    await button.focus(); await page.keyboard.press('Enter');
    await page.getByRole('status').filter({hasText:'실베 필터를 켜면 적용돼요.'}).waitFor();
    assert.deepEqual(await page.evaluate(() => added),['fixture_b']);
    assert.equal(await button.isDisabled(),true);
    await page.evaluate(() => settings({dcbestBlockedIds:[]}));
    await page.waitForFunction(() => !document.querySelector('.dcb-best-register')?.disabled);
    await page.locator('.write_div').evaluate(root => root.insertAdjacentHTML('beforeend','<a href="/board/view/?id=other&no=3">원본 보기</a>'));
    await button.waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(() => requests),[]);
  });

  test(engine.name() + ' cold Best titles register in place and keep native list controls reachable', async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const url = '/board/view/?id=dcbest&no=75';
    const title = '제목이 긴 실시간 베스트 게시글 '.repeat(10);
    const page = await fixture(browser, `<!doctype html><meta charset="utf-8"><style>
      table{width:100%;table-layout:fixed;border-collapse:collapse}td{padding:5px;border-bottom:1px solid #ccc}
      .gall_list tr.thum .gall_tit{position:relative;padding-left:62px}
      .gall_tit .thumimg{position:absolute;left:0;top:50%;transform:translateY(-50%);width:53px;height:28px;background:#dce1ed}
      .gall_tit>a:first-child{display:inline-block;max-width:calc(100% - 50px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle}
      </style><body class="list"><table class="gall_list"><tr class="ub-content thum"><td class="gall_tit ub-word"><a href="${url}" view-msg=""><div class="thumimg"></div><em class="icon_img icon_btimebest"></em><strong>${title}</strong></a>
      <a class="reply_numbox" href="${url}#comment"><span class="reply_num">[128]</span></a><span class="dcb-activity-badge" data-dcb-writer-activity="작성글 35"></span>
      </td><td style="width:65px">작성자</td></tr></table>`);
    await page.addStyleTag({path:file('src/content/appearance/writer-layout.css')});
    await page.evaluate(() => {
      document.documentElement.classList.add('dcb-show-writer-activity');
      const send = chrome.runtime.sendMessage;
      window.added = [];
      chrome.runtime.sendMessage = (message, done) => {
        if (message.type !== 'dcb.dcbestListChange') return send(message, done);
        added.push(message.id);
        settings({dcbestBlockedIds:[message.id]});
        return Promise.resolve({ok:true,changed:true,enabled:false});
      };
    });
    const widths = [1024,540,320];
    const nativeHeights = new Map();
    const rowHeight = () => page.locator('tr').evaluate(row => row.getBoundingClientRect().height);
    for (const width of widths) {
      await page.setViewportSize({width,height:480});
      nativeHeights.set(width,await rowHeight());
    }
    for (const name of ['src/shared/keyword-matcher.js','src/shared/dcbest-settings.js','src/content/gallery/dcbest-register.js','src/content/gallery/dcbest-source-filter.js'])
      await page.addScriptTag({path:file(name)});
    const button = page.getByRole('button',{name:'실베 필터에 등록',exact:true});
    await button.waitFor();
    assert.equal(await button.textContent(),'✓');
    for (const width of widths) {
      await page.setViewportSize({width,height:480});
      assert.equal(await rowHeight(),nativeHeights.get(width),'native row height at ' + width);
      assert.equal(await button.evaluate(b => {
        const cell = b.closest('td').getBoundingClientRect(), rect = b.getBoundingClientRect();
        const visibleControls = [...b.parentNode.querySelectorAll('a,.thumimg,.dcb-activity-badge')].filter(el => el.getClientRects().length);
        const hit = el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2,r.y + r.height / 2)); };
        return rect.left >= cell.left && rect.right <= cell.right && rect.bottom <= cell.bottom
          && hit(b) && visibleControls.every(el => {
            const r = el.getBoundingClientRect();
            return hit(el) && (r.right <= rect.left || r.left >= rect.right || r.bottom <= rect.top || r.top >= rect.bottom);
          });
      }),true,'controls overlap or are clipped at ' + width);
    }
    await button.hover();
    const hint = () => button.evaluate(b => {
      const content = getComputedStyle(b,'::after').content;
      return content === 'attr(data-hint)' ? b.dataset.hint : content;
    });
    assert.match(await hint(),/실베 필터에 등록/);
    await page.mouse.move(0,0);
    await page.locator('a.reply_numbox').focus();
    await page.keyboard.press('Tab');
    assert.equal(await button.evaluate(b => b.matches(':focus-visible')),true);
    assert.match(await hint(),/실베 필터에 등록/);
    if (process.env.DCB_LIST_SCREENSHOTS && engine === chromium) {
      await page.screenshot({path:path.join(process.env.DCB_LIST_SCREENSHOTS,'best-title-hint.png'),
        clip:{x:0,y:0,width:320,height:72}});
    }
    await button.evaluate(b => b.blur());
    if (process.env.DCB_LIST_SCREENSHOTS && engine === chromium) {
      for (const width of [320,1024]) {
        await page.setViewportSize({width,height:480});
        await page.locator('table').screenshot({path:path.join(process.env.DCB_LIST_SCREENSHOTS,'best-title-' + width + '.png')});
      }
    }
    assert.deepEqual(await page.evaluate(() => requests),[]);
    await page.setViewportSize({width:320,height:480});
    await button.press('Enter');
    await page.waitForFunction(() => requests.length === 1);
    assert.equal(await page.getByRole('button',{name:'출처 확인 중…'}).isDisabled(),true);
    assert.equal(await rowHeight(),nativeHeights.get(320));
    assert.ok(await page.locator('.dcb-dcbest-analysis-indicator').evaluate(indicator => {
      const rect = indicator.getBoundingClientRect(), cell = indicator.closest('td');
      return rect.right <= cell.querySelector('.dcb-best-check').getBoundingClientRect().left
        && rect.left >= cell.querySelector('.reply_numbox').getBoundingClientRect().right;
    }));
    await page.evaluate(() => {
      settings({dcbestFilterEnabled:true,dcbestBlockedIds:['other']});
    });
    await page.waitForTimeout(250);
    await page.evaluate(() => finish({ok:true,gid:'from_list'}));
    await page.getByRole('status').filter({hasText:'등록했어요'}).waitFor();
    await page.locator('button.dcb-best-check.is-registered:disabled').waitFor({state:'attached'});
    assert.deepEqual(await page.evaluate(() => [requests, added]),[['75'],['from_list']]);
    assert.match(page.url(),/board\/lists\/\?id=dcbest$/);
    await page.evaluate(() => {
      settings({dcbestFilterEnabled:false,dcbestBlockedIds:[]});
      document.querySelector('.gall_tit a').href='/board/view/?id=dcbest&no=76';
    });
    await button.click();
    await page.waitForFunction(() => requests.includes('76'));
    await page.evaluate(() => { document.querySelector('.gall_tit a').href='/board/view/?id=dcbest&no=77'; finish({ok:true,gid:'old'}); });
    await button.click();
    await page.waitForFunction(() => requests.includes('77'));
    await page.evaluate(() => finish({ok:false,gid:''}));
    await page.getByRole('status').filter({hasText:'확인하지 못했어요'}).waitFor();
    await button.click();
    assert.deepEqual(await page.evaluate(() => [requests,added]),[['75','76','77'],['from_list']]);
    await page.locator('.gall_tit a').first().evaluate(a => a.remove());
    await button.waitFor({state:'detached'});
  });

  test(engine.name() + ' dynamically added Best rank links use fresh aliases and recheck expired sources', async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const page = await fixture(browser, '<div id="dcbest_list_rank"><ul class="dcbest_rank_ul"><li id="ordinary"><a href="https://gall.dcinside.com/board/view/?id=other&no=9">Ordinary</a></li></ul></div>', 'https://www.dcinside.com/');
    await page.evaluate(async () => {
      settings({dcbestFilterEnabled:true,dcbestBlockedIds:['fixture']});
      await chrome.storage.local.set({
        dcbDcbestSourceAliasCacheV1:{known:{gid:'fixture',at:Date.now()}},
        dcbDcbestSourceCacheV1:{11:{gid:'fixture',at:Date.now()-8*86400000}}
      });
    });
    for (const name of ['src/shared/keyword-matcher.js','src/shared/dcbest-settings.js','src/content/gallery/dcbest-source-filter.js'])
      await page.addScriptTag({path:file(name)});
    await page.evaluate(() => {
      for (const [no,label] of [[10,'known'],[11,'unknown']]) {
        const li = document.createElement('li');
        li.id = 'rank'+no;
        li.innerHTML = `<a href="https://gall.dcinside.com/board/view/?id=dcbest&no=${no}">Best</a><span class="best_info"><span class="name">${label}</span></span>`;
        document.querySelector('.dcbest_rank_ul').append(li);
      }
    });
    await page.waitForSelector('#rank10[data-dcb-dcbest-source-hidden]',{state:'attached'});
    await page.waitForFunction(() => requests.includes('11'));
    await page.evaluate(() => finish({ok:false,gid:''}));
    assert.deepEqual(await page.evaluate(() => requests),['11']);
    assert.equal(await page.locator('#rank11').isVisible(),true);
    assert.equal(await page.locator('#ordinary').isVisible(),true);
  });

  test(engine.name() + ' reply policy restores native nodes and scopes dynamic sibling threads by parent number', async t => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    const comment = (no, uid) => `<li class="ub-content" id="comment_li_${no}"><div class="cmt_info" data-no="${no}"><span class="gall_writer" data-uid="${uid}">Author</span><p>Body</p></div></li>`;
    const replies = (no, child) => `<li class="reply"><div class="reply_box"><ul class="reply_list" p-no="${no}">${child}</ul></div></li>`;
    const page = await fixture(browser, '<ul class="cmt_list">' + comment(1,'fixtureparent') + replies(1,comment(2,'open') + comment(3,'fixturereply')) + comment(4,'open') + replies(4,comment(5,'open')) + '</ul>');
    await page.evaluate(() => {
      window.original = document.querySelector('#comment_li_2');
      document.querySelector('#comment_li_1').insertAdjacentHTML('beforeend','<ul class="reply_list"><li class="ub-content" id="nested"><div class="reply_info"><span class="gall_writer" data-uid="open">Open</span></div></li></ul>');
    });
    await page.addScriptTag({ path: file('src/content/user/cleaner-userblock.js') });
    const visible = async (selector, on) => page.locator(selector).waitFor({ state: on ? 'visible' : 'hidden' });
    await page.waitForSelector('#comment_li_1.dcb-userblock-hidden', { state: 'attached' });
    await visible('#nested',true); await visible('#comment_li_2',true); await visible('#comment_li_3',false);
    await page.evaluate(() => settings({ userBlockReplyMode: 'hide' }));
    await visible('#nested',false); await visible('#comment_li_2',false); await visible('#comment_li_5',true);
    await page.evaluate(() => {
      const added = original.cloneNode(true);
      added.id = 'dynamic';
      original.parentNode.append(added);
    });
    await visible('#dynamic',false);
    const group = page.locator('.reply_list[p-no]').first();
    await group.evaluate(list => list.setAttribute('p-no','4'));
    await visible('#dynamic',true);
    await group.evaluate(list => {
      const wrapper=list.closest('li.reply');
      const box=list.closest('.reply_box');
      wrapper.replaceWith(box);
      list.setAttribute('p-no','1');
    });
    await visible('#dynamic',false);
    await page.evaluate(() => settings({ userBlockEnabled: false }));
    await visible('#comment_li_3',true); await visible('#nested',true);
    await page.evaluate(() => settings({ userBlockEnabled: true, userBlockReplyMode: 'show' }));
    await visible('#nested',true); await visible('#comment_li_3',false);
    assert.equal(await page.evaluate(() => document.getElementById('comment_li_2') === original), true);
  });
}
