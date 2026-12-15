import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
test('public monitor serializes polls, uses the permit, counts only and stops after HTTP limits',async()=>{
  const data={},settings={backgroundMonitor:true,monitorScopes:'/mini/example,/person/other',refreshKeywords:'hello'};
  let alarm,change,status=200,n=8,permits=0;
  const requests=[];
  const sandbox={AbortController,setTimeout,clearTimeout,chrome:{
    alarms:{get:async()=>true,clear:async()=>{},onAlarm:{addListener:f=>alarm=f}},
    storage:{onChanged:{addListener:f=>change=f},sync:{get:async()=>settings},
      local:{get:async()=>data,set:async v=>Object.assign(data,v),remove:async key=>delete data[key]}}
  },fetch:async(url,config)=>{
    requests.push([url,config.credentials]);
    if(!status) throw new Error('private');
    return new Response('<tr class="ub-content" data-no="'+n+'"><td class="gall_tit">hello</td></tr>',{status});
  }};
  for(const path of ['shared/settings-schema','background/gallery-monitor'])
    vm.runInNewContext(fs.readFileSync('src/'+path+'.js','utf8'),sandbox);
  assert.equal(sandbox.DCBSettingsSchema.valid('monitorScopes','/mini/../invalid'),false);
  sandbox.DCBStartMonitor(async()=>({granted:++permits>1}));
  const poll=()=>alarm({name:'dcb-public-list'});
  await poll();
  assert.equal(requests.length,0);
  await Promise.all([poll(),poll()]);
  assert.deepEqual(requests,[['https://gall.dcinside.com/mini/board/lists/?id=example','omit']]);
  await poll();
  n++;
  await poll();
  assert.equal(data.dcbBackgroundCounts.lists['/mini/example'].hits,1);
  assert.ok(!JSON.stringify(data).includes('hello'));
  status=429;
  await poll();await poll();
  assert.equal(requests.length,4);
  assert.equal(data.dcbBackgroundCounts.stopped,'HTTP 429');
  settings.backgroundMonitor=false;
  change({backgroundMonitor:{}},'sync');
  await new Promise(r=>setTimeout(r,5));
  assert.deepEqual(data,{});
  settings.backgroundMonitor=true;
  status=0;
  change({backgroundMonitor:{}},'sync');
  await new Promise(r=>setTimeout(r,5));
  await poll();
  assert.equal(data.dcbBackgroundCounts.stopped,'네트워크 연결 확인 필요');
  assert.ok(!JSON.stringify(data).includes('private'));
});
