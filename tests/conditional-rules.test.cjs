const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium,firefox}=require('playwright');
const fs=require('node:fs');
const vm=require('node:vm');
const scope={};
vm.runInNewContext(fs.readFileSync('src/shared/settings-schema.js','utf8'),scope);
const schema=scope.DCBSettingsSchema;
const rule={name:'test',action:'blur',mode:'and',until:0,conditions:[
  {field:'title',op:'has',value:'Sample'},{field:'votes',op:'min',value:'5'}
]};
test('rules use public facts only, prefer exceptions and reject malformed backups',()=>{
  assert.equal(schema.ruleMatch([rule],{title:'sample'}),null);
  assert.equal(schema.ruleMatch([rule],{title:'sample',votes:'6'}),rule);
  assert.equal(schema.ruleMatch([rule,{...rule,action:'allow'}],{title:'sample',votes:'6'}),null);
  assert.equal(schema.ruleMatch([{...rule,until:1}],{title:'sample',votes:'6'}),null);
  assert.ok(schema.ruleMatch([{...rule,mode:'or'}],{votes:5}));
  assert.throws(()=>schema.normalizePatch({conditionalRules:[{...rule,conditions:[]}]},true));
  assert.throws(()=>schema.normalizePatch({boardKeyMap:'jjjjj'},true));
  assert.equal(schema.normalizePatch({conditionalRules:[rule]},true).conditionalRules[0],rule);
});
for(const engine of [chromium,firefox]) test(engine.name()+' conditional list rules respect legacy filters and clean up',async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<table class="gall_list"><tr class="ub-content"><td class="gall_tit"><a href="/board/view/?id=fixture&no=1">Sample</a></td><td class="gall_recommend">6</td></tr></table>'}));
  await page.goto('https://gall.dcinside.com/mgallery/board/lists/?id=fixture');
  await page.evaluate(rule=>{
    window.chrome={runtime:{}};
    window.conf={conditionalEnabled:true,conditionalRules:[rule],keywordBlockEnabled:true,blockedKeywords:['Sample']};
    window.DCBRuntimeSettingsCache={get:(d,f)=>f({...d,...conf}),onChanged:{addListener:f=>window.update=patch=>{
      Object.assign(conf,patch); f(patch,'sync');
    }}};
  },rule);
  for(const path of ['shared/settings-schema','shared/keyword-matcher','shared/dom-mutation-bus','content/list/list-filter']) await page.addScriptTag({path:'src/'+path+'.js'});
  await page.waitForSelector('[data-dcb-policy=blur][data-dcb-list-hidden]',{state:'attached'});
  await page.locator('#dcb-rule-bypass').click();
  assert.equal(await page.locator('[data-dcb-policy]').count(),0);
  assert.equal(await page.locator('tr').isVisible(),false);
  await page.locator('#dcb-rule-bypass').click();
  await page.evaluate(()=>update({keywordBlockEnabled:false}));
  await page.waitForSelector('tr[data-dcb-policy=blur]');
  for(const action of ['collapse','warn']){
    await page.evaluate(action=>update({conditionalRules:[{...conf.conditionalRules[0],action}],conditionalPeek:true}),action);
    const tr=page.locator('tr[data-dcb-policy='+action+']');
    await tr.waitFor();
    assert.equal(await tr.getAttribute('title'),'차단 · test');
    assert.equal(await tr.locator('a').isVisible(),false);
    assert.equal(await tr.evaluate(el=>getComputedStyle(el,'::before').content.includes('⚠')),action==='warn');
    await tr.hover();
    await tr.locator('a').waitFor();
    await page.mouse.move(600,400);
  }
  await page.evaluate(()=>document.querySelector('.gall_recommend').textContent='2');
  await page.waitForSelector('[data-dcb-policy]',{state:'detached'});
  assert.equal(await page.locator('tr').getAttribute('title'),null);
  await page.evaluate(()=>update({conditionalEnabled:false}));
  assert.equal(await page.locator('#dcb-rule-bypass').count(),0);
});

for(const engine of [chromium,firefox]) test(engine.name()+' mobile and Lite use the same body rules',async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  for(const mobile of [true,false]){
    const page=await browser.newPage();
    page.setDefaultTimeout(3500);
    const body=mobile?'<article class="thum-txtin">Sample</article>':'<div id="dcb-preview-lite"><article class="dcbpv-article">Sample</article></div>';
    await page.route('**/*',r=>r.fulfill({contentType:'text/html',body}));
    await page.goto('https://'+(mobile?'m':'gall')+'.dcinside.com/board/fixture/123');
    await page.evaluate(rule=>{
      window.chrome={runtime:{}};
      const conditions=[{field:'body',op:'has',value:'Sample'}];
      window.DCBRuntimeSettingsCache={get:(d,f)=>f({...d,conditionalEnabled:true,conditionalRules:[{...rule,conditions}]}),onChanged:{addListener(){}}};
    },rule);
    for(const path of ['shared/settings-schema','shared/keyword-matcher','shared/dom-mutation-bus','content/list/list-filter']) await page.addScriptTag({path:'src/'+path+'.js'});
    await page.waitForSelector('article[data-dcb-policy=blur]');
    await page.close();
  }
});
