const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium,firefox}=require('playwright');
for(const engine of [chromium,firefox]) test(engine.name()+' loaded rows, bookmarks, media key and manager selection are scoped',async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(4000);
  const fixture=Array.from({length:3},(_,i)=>'<tr class="ub-content"><td class="gall_tit"><a href="/mini/board/view/?id=test&no='+i+'">item '+i+'</a></td><td class="gall_writer" data-uid="user'+(i%2)+'">writer</td><td><input type="checkbox" class="article_chkbox"></td></tr>').join('');
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div class="write_div"><img alt="hidden"></div><table class="gall_list"><thead><tr><th class="chkbox_th">box</th></tr></thead><tbody>'+fixture+'</tbody></table>'}));
  await page.goto('https://gall.dcinside.com/mini/board/lists/?id=test');
  await page.addScriptTag({path:'src/shared/settings-schema.js'});
  await page.evaluate(()=>{
    window.conf={boardSearch:true,boardBookmarks:true,screenImages:true,boardKeys:true,managerTools:true};
    window.data={};
    window.chrome={storage:{local:{set:async patch=>Object.assign(data,patch),get:async()=>data}}};
    window.DCBRuntimeSettingsCache={get:(d,f)=>f({...d,...conf}),onChanged:{addListener:f=>window.update=patch=>{
      Object.assign(conf,patch);f(patch,'sync');
    }}};
  });
  await page.addScriptTag({path:'src/content/tools/board-tools.js'});
  const tools=page.locator('#dcb-board-tools');
  assert.equal(await tools.locator('details').count(),1);
  assert.equal(await page.locator('img').isVisible(),false);
  await page.keyboard.down('m');
  assert.equal(await page.locator('img').isVisible(),true);
  await page.keyboard.up('m');
  await tools.locator('summary').click();
  await tools.locator('input[type=search]').fill('user0');
  assert.equal(await tools.locator('a').count(),2);
  await tools.getByText('☆').first().click();
  assert.equal(await page.evaluate(()=>Object.values(data)[0].title),'item 0');
  await page.evaluate(()=>{
    document.body.insertAdjacentHTML('afterbegin','<div class="useradmin_btnbox"><button>manage</button></div>');
    update({managerTools:true});
  });
  await tools.locator('summary').last().click();
  await page.locator('.article_chkbox').first().check();
  await tools.getByText('같은 회원 ID').click();
  assert.equal(await page.locator('.article_chkbox:checked').count(),2);
  await page.evaluate(()=>update({managerTools:false,boardBookmarks:false,boardSearch:false,screenImages:false}));
  assert.equal(await tools.count(),0);
  assert.equal(await page.locator('img').isVisible(),true);
});
