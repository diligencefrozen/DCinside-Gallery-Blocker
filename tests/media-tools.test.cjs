const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium,firefox}=require('playwright');

for(const engine of [chromium,firefox]) test(engine.name()+' local signatures, freeze, icon metadata and cleanup',async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  let requests=0;
  await page.route('**/*',r=>{
    requests++;
    return r.fulfill({contentType:'text/html',body:'<div class="write_div"><img class="dccon" alt="icon" data-package-idx="34"><img><img></div>'});
  });
  await page.goto('https://gall.dcinside.com/mgallery/board/view/?id=test&no=1');
  await page.addScriptTag({path:'src/shared/settings-schema.js'});
  await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=80;
    const ctx=canvas.getContext('2d');
    await Promise.all([...document.images].map((img,i)=>{
      ctx.fillStyle=['#fa0310','#fb0311','#0311fb'][i];
      ctx.fillRect(0,0,80,80);
      img.src=canvas.toDataURL();
      return img.decode();
    }));
    const data={};
    const conf={gifControl:true,dcconInfo:true,similarImages:true};
    window.chrome={storage:{local:{get:async()=>data,set:async patch=>Object.assign(data,patch),remove:async k=>delete data[k]}}};
    window.DCBRuntimeSettingsCache={get:(d,f)=>f({...d,...conf}),onChanged:{addListener:f=>window.update=patch=>{Object.assign(conf,patch);f(patch,'sync');}}};
  });
  await page.addScriptTag({path:'src/content/tools/board-tools.js'});
  const img=page.locator('.dccon');
  await img.click({modifiers:['Alt']});
  assert.match(await page.locator('dialog').textContent(),/패키지 34/);
  await page.getByText('정지 화면',{exact:true}).click();
  assert.equal(await img.isVisible(),false);
  await page.locator('canvas').click();
  await img.click({modifiers:['Alt']});
  await page.locator('dialog').getByText('유사 이미지 차단',{exact:true}).click();
  await page.locator('[data-dcb-similar]').first().waitFor({state:'attached'});
  assert.equal(await page.locator('[data-dcb-similar]').count(),2);
  assert.equal(await page.locator('img:visible').count(),1);
  await page.evaluate(()=>update({similarImages:false,gifControl:false,dcconInfo:false}));
  assert.equal(await page.locator('img:visible').count(),3);
  assert.equal(await page.locator('dialog').count(),0);
  assert.equal(requests,1);
});
