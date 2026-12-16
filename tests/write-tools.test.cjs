const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium,firefox}=require('playwright');

for(const engine of [chromium,firefox]) test(engine.name()+' writing saves only text, restores a draft and keeps animated files intact',async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<input id="subject"><input type="password" value="excluded"><div class="note-editor"><div class="note-editable" contenteditable="true"></div></div><div id="fileupload"><input type="file" multiple></div>'}));
  await page.goto('https://gall.dcinside.com/mgallery/board/write/?id=fixture');
  await page.addStyleTag({path:'src/content/appearance/ice-glass.css'});
  await page.evaluate(()=>{
    window.data={};
    window.chrome={storage:{local:{set:async values=>Object.assign(data,values),get:async()=>data}}};
    window.DCBRuntimeSettingsCache={get:(d,cb)=>cb({...d,writeTemplate:true,draftFormat:true,writeImages:true,writeCount:true,writeDrafts:true,imageRandom:true}),onChanged:{addListener(){}}};
  });
  await page.addScriptTag({path:'src/content/tools/write-tools.js'});
  assert.match(await page.locator('#dcb-write-tools').evaluate(el=>getComputedStyle(el).boxShadow),/inset/);
  assert.equal(await page.locator('#subject').evaluate(el=>getComputedStyle(el).backgroundImage),'none');
  await page.locator('#subject').fill('sample');
  await page.locator('.note-editable').fill('content');
  await page.waitForFunction(()=>Object.keys(data).length);
  const draft=await page.evaluate(()=>Object.values(data)[0]);
  assert.deepEqual(Object.keys(draft).sort(),['at','text','title']);
  assert.equal(draft.title,'sample');
  assert.equal(draft.text,'content');
  await page.locator('.note-editable').evaluate(el=>el.textContent='');
  await page.getByText('임시 글 관리').click();
  page.on('dialog',d=>d.accept());
  await page.getByText('복원',{exact:true}).click();
  assert.equal(await page.locator('.note-editable').innerText(),'content');
  await page.locator('.note-editable').evaluate(el=>{
    el.innerHTML='<p><strong title="excluded">Example</strong><input type="password" value="excluded"></p>';
    el.dispatchEvent(new Event('input'));
  });
  await page.waitForFunction(()=>Object.values(data)[0].format);
  assert.equal(await page.evaluate(()=>JSON.stringify(data).includes('excluded')),false);
  await page.locator('.note-editable').evaluate(el=>el.replaceChildren());
  await page.getByText('임시 글 관리').click();
  await page.getByText('복원',{exact:true}).click();
  assert.equal(await page.locator('.note-editable').innerHTML(),'<p><strong>Example</strong></p>');
  await page.locator('#dcb-write-tools summary').click();
  await page.setViewportSize({width:390,height:740});
  assert.equal(await page.locator('#dcb-write-tools').evaluate(el=>el.clientWidth===el.scrollWidth),true);
  assert.equal(await page.locator('.dcb-write-buttons button').count(),3);
  await page.setViewportSize({width:1280,height:720});
  const png=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  await page.locator('#dcb-write-tools input[type=file]').setInputFiles([
    {name:'sample.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')},
    {name:'animated.gif',mimeType:'image/gif',buffer:Buffer.from('GIF89a')}
  ]);
  await page.getByText(/원본 유지/).last().waitFor();
  assert.match(await page.locator('#dcb-write-tools').innerText(),/\.webp/);
  assert.equal(await page.locator('#fileupload input').evaluate(el=>el.files.length),0);
  await page.getByText('↓').first().click();
  await page.getByText('기존 업로더로 보내기').click();
  const files=await page.locator('#fileupload input').evaluate(el=>[...el.files].map(f=>f.name));
  assert.equal(files[0],'animated.gif');
  const mode=page.getByLabel('이미지 처리 방식');
  await mode.selectOption('strip');
  await page.getByText(/PNG · 메타데이터 제거/).last().waitFor();
  await page.getByText('기존 업로더로 보내기').click();
  const upload=page.locator('#fileupload input');
  assert.equal(await upload.evaluate(el=>el.files[0].type),'image/png');
  await mode.selectOption('rename');
  await page.getByText('기존 업로더로 보내기').click();
  assert.match(await upload.evaluate(el=>el.files[1].name),/^[a-f0-9-]+\.gif$/);
  assert.equal(await upload.evaluate(el=>el.files[1].text()),'GIF89a');
  assert.match(files[1],/^\d+\.webp$/);
});
