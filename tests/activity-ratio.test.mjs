import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

async function judge(rules) {
  const cache = {member:{checkedAt:Date.now()}};
  const context = vm.createContext({
    DCBRuntimeSettingsCache: {
      get:async()=>({dcbImageAccountRules:{enabled:true,...rules}}),
      onChanged:{addListener(){}}
    },
    chrome:{storage:{local:{get:async()=>({dcbImageAccountSignalCache:cache})}}}
  });
  for (const file of ['src/shared/settings-schema.js','src/content/image/image-account-filter.js']) {
    vm.runInContext(fs.readFileSync(file,'utf8'),context);
  }
  const api = context.DCBAccountActivityFilter;
  await api.ready();
  return (posts,comments,extra={})=>{
    Object.assign(cache.member,{posts,comments,unavailable:false,statsKnown:true,...extra});
    return api.peek('member');
  };
}
const onlyRatio={postRuleEnabled:false,commentRuleEnabled:false,ratioRuleEnabled:true};

test('legacy activity settings still use strict count thresholds and no implicit ratio',async()=>{
  const old=await judge({});
  assert.equal(old(4,9).shouldHide,true);
  assert.equal(old(5,9).shouldHide,false);
  assert.equal(old(4,10).shouldHide,false);
  assert.equal(old(100,100).shouldHide,false);
  const empty=await judge({postRuleEnabled:false,commentRuleEnabled:false});
  assert.equal(empty(1,1).shouldHide,false);
});

test('ratio uses inclusive relative tolerance and the combined activity floor',async()=>{
  const check=await judge(onlyRatio);
  for(const n of [80,100,120]) assert.equal(check(n,100).shouldHide,true);
  for(const n of [79,121]) assert.equal(check(n,100).shouldHide,false);
  assert.equal(check(9,9).shouldHide,false);
  assert.equal(check(10,10).shouldHide,true);
  const custom=await judge({...onlyRatio,ratioPosts:2,ratioComments:5,ratioTolerance:10});
  assert.equal(custom(36,100).shouldHide,true);
  assert.equal(custom(44,100).shouldHide,true);
  assert.equal(custom(45,100).shouldHide,false);
  assert.match(custom(40,100).summary,/글댓비 40:100 .*2:5 ±10%/);
  const precise=await judge({...onlyRatio,ratioPosts:1,ratioComments:3,ratioTolerance:0,ratioMinActivity:0});
  assert.equal(precise(1,3).shouldHide,true);
  assert.equal(precise(100,301).shouldHide,false);
});

test('zero counts and unavailable activity do not independently trigger the ratio',async()=>{
  const check=await judge({...onlyRatio,ratioTolerance:100,ratioMinActivity:0});
  for(const [p,c] of [[0,0],[0,99],[99,0],[-1,20],[null,1]]) assert.equal(check(p,c).shouldHide,false);
  assert.equal(check(10,10,{unavailable:true}).shouldHide,false);
  assert.equal(check(10,10,{statsKnown:false}).shouldHide,false);
});

test('AND and OR combine only selected predicates, and minimum activity applies only to the ratio',async()=>{
  const rules={ratioRuleEnabled:true,minPostCount:50,minCommentCount:60};
  const and=await judge(rules);
  assert.equal(and(30,30).shouldHide,true);
  assert.equal(and(30,50).shouldHide,false);
  assert.equal(and(50,50).shouldHide,false);
  assert.equal(and(9,9).shouldHide,false);
  const or=await judge({...rules,activityMatchMode:'any'});
  assert.equal(or(100,100).shouldHide,true);
  assert.equal(or(1,0).shouldHide,true);
  assert.equal(or(100,160).shouldHide,false);
  const disabled=await judge({...rules,commentRuleEnabled:false,minPostCount:0});
  assert.equal(disabled(100,100).shouldHide,true);
});
