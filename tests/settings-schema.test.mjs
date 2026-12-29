import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = file => fs.readFileSync(file,'utf8');
const source = read('src/shared/settings-schema.js');
const context = {};
vm.runInNewContext(source,context);
const schema = context.DCBSettingsSchema;

test('schema validates defaults, limits and partial backups without changing source data',()=>{
  assert.ok(Object.isFrozen(schema.defaults.keywordBlockTargets));
  for (const [key,value] of Object.entries(schema.defaults)) {
    assert.equal(schema.valid(key,value),true,key);
    if (typeof value==='boolean') assert.equal(schema.valid(key,1),false,key);
  }
  for (const [key,{min,max}] of Object.entries(schema.ranges)) {
    assert.ok(schema.valid(key,min) && schema.valid(key,max),key);
    for (const value of [min-1,max+1,NaN,Infinity]) {
      assert.throws(()=>schema.normalizePatch({[key]:value},true),/invalid-option/,key);
      assert.equal(schema.normalize(key,value),schema.defaults[key]);
    }
  }
  for (const key of Object.keys(schema.choices)) assert.throws(()=>schema.normalizePatch({[key]:'bad'},true),/invalid-option/);
  const old = {readPostsHighlightEnabled:'false',autoRefreshInterval:'45',delay:'0.5',
    dcbImageBlockRecords:'{"test":{}}',keywordBlockTargets:{comments:false},futureOption:73};
  const patch = schema.normalizePatch(old,true);
  assert.deepEqual(Object.keys(patch),Object.keys(old));
  assert.equal(patch.futureOption,73);
  assert.equal(patch.readPostsHighlightEnabled,false);
  assert.equal(patch.autoRefreshInterval,45);
  assert.equal(patch.delay,0.5);
  assert.ok(patch.dcbImageBlockRecords.test);
  assert.equal(old.readPostsHighlightEnabled,'false');
  assert.equal(schema.installPatch({enabled:false}).galleryBlockEnabled,false);
  assert.ok(!Object.hasOwn(schema.installPatch({previewLiteEnabled:false}),'previewLiteEnabled'));
  assert.throws(()=>schema.normalizePatch({blockedKeywords:['keep',23]},true),/invalid-option/);
  assert.throws(()=>schema.normalizePatch({keywordHideTargets:{comments:'no'}},true),/invalid-option/);
  assert.throws(()=>schema.normalizePatch({dcbImageBlockRecords:'{'},true),/invalid-option/);
  assert.equal(schema.numberInput('autoRefreshInterval',44),40);
  assert.equal(schema.numberInput('delay',0),0);
  const limits = schema.normalizeAccountRules({enabled:true,ageRuleEnabled:true,holdWhileChecking:true,
    minPostCount:-1,minCommentCount:1_000_001,cacheHours:'36',activityMatchMode:'any'});
  assert.equal(limits.enabled,true);
  assert.equal(limits.ageRuleEnabled,false);
  assert.equal(limits.holdWhileChecking,true);
  assert.equal(schema.normalizeAccountRules({}).holdWhileChecking,false);
  assert.equal(limits.minPostCount,0);
  assert.equal(limits.minCommentCount,1_000_000);
  assert.equal(limits.cacheHours,36);
  assert.equal(limits.activityMatchMode,'any');
});

test('UI controls, delay text and registered content scripts agree with the schema',()=>{
  assert.equal(schema.liteDelayMs,600);
  assert.equal(schema.defaults.previewLiteDelay,0.6);
  for (const seconds of [0,0.1,0.3,0.6,1,123.4,500]) {
    assert.equal(schema.numberInput('previewLiteDelay',seconds),seconds);
    assert.equal(schema.normalizePatch({previewLiteDelay:seconds},true).previewLiteDelay,seconds);
  }
  for (const value of [0.01,0.15,-0.1,500.1,null,false,'oops']) {
    assert.throws(()=>schema.normalizePatch({previewLiteDelay:value},true),/invalid-option/);
    assert.equal(schema.normalize('previewLiteDelay',value),0.6);
  }
  for (const name of ['popup','options']) {
    const html=read('src/ui/'+name+'/'+name+'.html');
    assert.match(html,/settings-schema\.js[\s\S]*ui-settings-cache\.js/);
    assert.ok(html.includes('data-dcb-lite-delay>'+schema.liteDelayMs/1000+'초'));
    for (const [,tag] of html.matchAll(/(<input\b[^>]*type="(?:number|range)"[^>]*>)/g)) {
      const id=tag.match(/id="([^"]+)"/)?.[1]?.replace(/(?:Num|Range)$/,'');
      if (!id || !Object.hasOwn(schema.ranges,id)) continue;
      for(const [field,value] of Object.entries(schema.ranges[id])) assert.ok(tag.includes(field+'="'+value+'"'),name+' '+id+' '+field);
    }
  }
  const isolated={};
  vm.runInNewContext(read('src/background/content-script-profiles.js'),isolated);
  for (const profiles of [isolated.DCBContentScriptProfiles.chrome,isolated.DCBContentScriptProfiles.firefox,
    JSON.parse(read('manifest.json')).content_scripts]) {
    let found=0;
    for (const {js=[]} of profiles) {
      const index=js.indexOf('src/shared/runtime-settings-cache.js');
      if(index<0)continue;
      assert.equal(js[index-1],'src/shared/settings-schema.js');
      found++;
    }
    assert.ok(found);
  }
  assert.match(read('src/background/background.js'),/DCB_FIREFOX_BOOTSTRAP_COMMON[^;]*settings-schema\.js[^;]*runtime-settings-cache\.js/);
  assert.match(read('src/background/background-entry.js'),/settings-schema\.js[\s\S]*background\.js/);
  assert.match(read('src/content/core/content_script.js'),/LITE_DELAY_MS = globalThis\.DCBSettingsSchema\?\.liteDelayMs \?\? 600/);
});

test('a sync change during the local commit is mirrored once without replaying unchanged keys',async()=>{
  const script=read('src/background/background.js');
  const deltas=[],best=[];
  const fixture={
    chrome:{storage:{local:{async set(values){
      if(values.batch?.phase!=='committed')return;
      Object.assign(fixture.settingsChangesDuringBatch,{
        previewLiteEnabled:{newValue:true},
        dcbestFilterEnabled:{newValue:true},
        dcbestBlockedIds:{newValue:['fixture']},
        autoRefreshNewPosts:{oldValue:true}
      });
    }}},tabs:{query:async()=>[]}},
    DCBUserBlockStore:{META_KEY:'user-meta'},settingsTransactionsPending:0,settingsMutationQueue:Promise.resolve(),
    lastSettingsEpochAt:0,settingsMutationApplying:false,committedBatchSettings:null,
    settingsChangesDuringBatch:{},settingsLocalKeysDuringBatch:new Set(),criticalFilterHotCacheTimer:null,
    userBlockMutationQueue:null,runtimeSettingsHotCacheWriteQueue:null,keywordHotCacheWriteQueue:null,
    dcbestFilterHotCacheWriteQueue:null,criticalFilterHotCacheWriteQueue:null,keywordSettingsWriteQueue:null,
    SETTINGS_BATCH_KEY:'batch',RUNTIME_SETTINGS_HOT_CACHE_KEY:'runtime',RUNTIME_SETTINGS_HOT_CACHE_VERSION:1,
    KEYWORD_HOT_CACHE_KEY:'keyword',KEYWORD_HOT_CACHE_VERSION:1,KEYWORD_SYNC_DEFAULTS:{},KEYWORD_SYNC_KEYS:new Set(),
    DCBEST_FILTER_HOT_CACHE_KEY:'best',DCBEST_FILTER_HOT_CACHE_VERSION:1,DCBEST_FILTER_SYNC_DEFAULTS:{},
    DCBEST_FILTER_SYNC_KEYS:new Set(['dcbestFilterEnabled','dcbestBlockedIds']),
    CRITICAL_FILTER_HOT_CACHE_KEY:'filter',CRITICAL_FILTER_HOT_CACHE_VERSION:2,CRITICAL_FILTER_SYNC_KEYS:new Set(),
    normalizeKeywordSettingsPatch:()=>({}),normalizeDcbestFilterHotPatch:()=>({}),scheduleDnrSync(){},
    patchRuntimeSettingsHotCache:patch=>deltas.push(patch),writeDcbestFilterHotCache:patch=>best.push(patch)
  };
  vm.runInNewContext(script.slice(script.indexOf('function mirrorChangedSettings('),script.indexOf('async function recoverSettingsBatch('))+
    script.slice(script.indexOf('function backupSame('),script.indexOf('async function readBackupFields(')),fixture);
  await fixture.runSettingsTransaction(epoch=>fixture.writeAllSettingsHotCaches({
    previewLiteEnabled:true,dcbestFilterEnabled:false,dcbestBlockedIds:[],autoRefreshNewPosts:true
  },[],epoch));
  assert.equal(deltas.length,1);
  assert.deepEqual(Object.keys(deltas[0]),['dcbestFilterEnabled','dcbestBlockedIds','autoRefreshNewPosts']);
  assert.equal(deltas[0].autoRefreshNewPosts.newValue,undefined);
  assert.deepEqual(structuredClone(best),[{dcbestFilterEnabled:true,dcbestBlockedIds:['fixture']}]);
  assert.equal(fixture.committedBatchSettings,null);
});

test('gallery blocks read only the requested scopes and keep global, live and batched changes separate',async()=>{
  const location=new URL('https://gall.dcinside.com/board/lists/?id=alpha');
  const global='dcbScopedBlocksV1:*', key='dcbScopedBlocksV1:alpha', mini=key+'^MI';
  const words=value=>[{targetType:'keyword',value,enabled:true}];
  const data={blockedKeywords:['all'],galleryProfiles:true,keywordBlockEnabled:true,
    galleryOverrides:{'/mini/alpha':{keywordBlockEnabled:false}}};
  const local={dcbRuntimeSettingsHotCacheV1:{version:1,data},[global]:words('restored'),[key]:words('board'),[mini]:words('mini')};
  const reads=[],events=[];
  let receive;
  const runtime={URL,location,URLSearchParams,setTimeout,structuredClone,console,chrome:{
    storage:{local:{get:async keys=>{
      const requested=Array.isArray(keys)?keys:Object.keys(keys);
      reads.push(requested);
      return Object.fromEntries(requested.map(k=>[k,structuredClone(local[k])]));
    }},onChanged:{addListener:fn=>receive=fn}},runtime:{onMessage:{addListener(){}}}
  }};
  vm.runInNewContext(source,runtime);
  vm.runInNewContext(read('src/shared/runtime-settings-cache.js'),runtime);
  const cache=runtime.DCBRuntimeSettingsCache;
  const settings=await cache.get(null);
  assert.deepEqual(settings.blockedKeywords,['all','restored','board']);
  assert.equal(reads.length,1);
  assert.ok(reads[0].includes(key)&&!reads[0].includes(mini));
  const preview=await cache.getForPost(null,'/mini/board/view/?id=alpha&no=9');
  assert.deepEqual(preview.blockedKeywords,['all','restored','mini']);
  assert.equal(preview.keywordBlockEnabled,false);
  assert.equal(settings.keywordBlockEnabled,true);
  assert.deepEqual([...reads[1]],[global,mini]);
  cache.onChanged.addListener((changes,area)=>{
    if(area==='sync'&&changes.blockedKeywords)events.push(structuredClone(changes.blockedKeywords));
  });
  receive({[mini]:{newValue:[]}},'local');
  assert.equal(events.length,0);
  receive({[key]:{newValue:words('added')}},'local');
  assert.deepEqual(events.pop(),{oldValue:['all','restored','board'],newValue:['all','restored','added']});
  const marker=phase=>({dcbSettingsBatchV1:{newValue:{epoch:'1:test',phase}}});
  receive(marker('applying'),'local');
  receive({[key]:{newValue:[]}},'local');
  receive({blockedKeywords:{oldValue:['all'],newValue:['new']}},'sync');
  assert.equal(events.length,0);
  receive(marker('committed'),'local');
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.deepEqual(events,[{oldValue:['all','restored','added'],newValue:['new','restored']}]);
  assert.deepEqual((await cache.get(null)).blockedKeywords,['new','restored']);
  assert.deepEqual(data.blockedKeywords,['all']);
});

for (const hot of [true,false]) test('runtime settings normalize '+(hot?'hot':'cold')+' reads and live events in memory only',async()=>{
  let receive;
  const raw = {previewLiteEnabled:'bad',repeatCommentsCount:99,blockedKeywords:['keep',42],autoRefreshInterval:45};
  const writes=[];
  const runtime = {location:new URL('https://gall.dcinside.com/mini/board/lists/?id=test'),URLSearchParams,setTimeout,structuredClone,console,chrome:{
    storage:{
      local:{get:async()=>hot?{dcbRuntimeSettingsHotCacheV1:{version:1,data:raw}}:{},set:v=>writes.push(v)},
      sync:{get:async()=>raw,set:v=>writes.push(v)},
      onChanged:{addListener:fn=>receive=fn}
    },runtime:{onMessage:{addListener(){}}}
  }};
  vm.runInNewContext(source,runtime);
  vm.runInNewContext(read('src/shared/runtime-settings-cache.js'),runtime);
  const cache=runtime.DCBRuntimeSettingsCache;
  await cache.ready;
  assert.equal(cache.source,hot?'hot':'sync-recovery');
  const settings=await cache.get(null);
  assert.equal(settings.previewLiteEnabled,true);
  assert.equal(settings.repeatCommentsCount,3);
  assert.equal(settings.autoRefreshInterval,45);
  assert.deepEqual(settings.blockedKeywords,['keep']);
  const notification = new Promise(resolve=>cache.onChanged.addListener(resolve));
  receive({repeatCommentsCount:{newValue:0},previewLiteEnabled:{newValue:false}},'sync');
  assert.equal((await notification).repeatCommentsCount.newValue,3);
  assert.equal((await cache.get(null)).previewLiteEnabled,false);
  assert.equal(raw.repeatCommentsCount,99);
  receive({galleryOverrides:{newValue:{'/mini/test':{screenFocus:true},'/person/test':{screenFocus:false}}},galleryProfiles:{newValue:true}},'sync');
  assert.equal(cache.peek('screenFocus').screenFocus,true);
  const off=new Promise(resolve=>cache.onChanged.addListener(resolve));
  receive({galleryProfiles:{newValue:false,oldValue:true}},'sync');
  assert.equal((await off).screenFocus.newValue,false);
  assert.equal(runtime.DCBSettingsSchema.valid('galleryOverrides',{'/test':{blockedIds:[]}}),false);
  assert.deepEqual(writes,[]);
});
