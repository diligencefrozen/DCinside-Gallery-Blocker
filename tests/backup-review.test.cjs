const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

test('installed backup review preserves missing fields and conflicts, undoes once and rolls back quota errors',async t => {
  const root = process.cwd();
  const context = await chromium.launchPersistentContext('',{
    executablePath:chromium.executablePath(),
    args:['--load-extension='+root,'--disable-extensions-except='+root]
  });
  t.after(()=>context.close());
  context.setDefaultTimeout(10000);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await require('./mark-holiday-seen.cjs')(worker);
  const page = await context.newPage();
  await page.goto('chrome-extension://'+new URL(worker.url()).host+'/src/ui/options/options.html');
  await page.evaluate(async()=>{
    await DCBUiSettingsCache.ready;
    await chrome.storage.sync.set({blockedKeywords:['earlier'],readPostsHighlightEnabled:false,previewEnabled:true});
    await chrome.storage.sync.remove('autoRefreshAdaptive');
    await chrome.storage.local.set({userMemos:{a:{memo:'old'}}});
    await DCBUserBlockStore.setAllTokens(['olduser']);
  });
  const dialogs = [];
  page.on('dialog',async d=>{dialogs.push(d.message());await d.accept()});
  const upload = async (sync,local={})=>{
    await page.locator('#importFile').setInputFiles({name:'fixture.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({version:8,storage:{sync,local}}))});
    await page.locator('#backupReview').waitFor();
  };
  const snapshot = () => page.evaluate(async()=>({
    sync:await chrome.storage.sync.get(['blockedKeywords','readPostsHighlightEnabled','previewEnabled','autoRefreshAdaptive']),
    memos:(await chrome.storage.local.get('userMemos')).userMemos,
    users:(await DCBUserBlockStore.getAllTokensReadOnly()).sort()
  }));
  const apply = async (replace=false)=>{
    if (replace) await page.locator('#backupReview [value=replace]').check();
    await page.locator('#applyBackup').click();
    await page.waitForFunction(()=>!document.querySelector('#importBtn').disabled);
    return dialogs.pop();
  };
  const before = await snapshot();
  assert.deepEqual(await page.evaluate(()=>[
    {repeatCommentsCount:1},{repeatCommentsCount:11},{repeatCommentsLength:1.2},
    {autoRefreshNewPosts:'true'},{previewRelativeTime:0},{repeatCommentsLength:50,repeatCommentsCount:10}
  ].map(values=>{
    try { parseBackupPayload({version:8,storage:{sync:values}}); return true; }
    catch (_) { return false; }
  })),[false,false,false,false,false,true]);
  const sync = {blockedKeywords:['later','earlier','later'],previewEnabled:false,autoRefreshAdaptive:true};
  const local = {blockedUids:['newuser','newuser'],userMemos:{a:{memo:'conflict'},b:{memo:'new'}}};
  await upload(sync,local);
  assert.deepEqual(await snapshot(),before);
  assert.doesNotMatch(await page.locator('#backupReview').innerText(),/later|conflict|newuser/);
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('#importBtn').disabled);
  assert.deepEqual(await snapshot(),before);
  await upload(sync,local);
  assert.equal(await apply(),'백업을 불러왔습니다.');
  const merged = await snapshot();
  assert.deepEqual(merged.sync,{...before.sync,blockedKeywords:['earlier','later'],autoRefreshAdaptive:true});
  assert.equal(merged.memos.a.memo,'old');
  assert.equal(merged.memos.b.memo,'new');
  assert.deepEqual(merged.users,['newuser','olduser']);
  await page.locator('#undoBackup').click();
  await page.locator('#undoBackup').waitFor({state:'hidden'});
  assert.deepEqual(await snapshot(),before);
  await upload({blockedKeywords:['x'.repeat(10000)]},local);
  assert.match(await apply(true),/저장하지 못했습니다/);
  assert.deepEqual(await snapshot(),before);
  await upload(sync,local);
  await page.locator('#backupGroups label').filter({hasText:'메모'}).locator('input').uncheck();
  assert.equal(await apply(true),'백업을 불러왔습니다.');
  const replaced = await snapshot();
  assert.deepEqual(replaced.memos,before.memos);
  assert.deepEqual(replaced.users,['newuser']);
  assert.equal(replaced.sync.previewEnabled,false);
  assert.equal(replaced.sync.readPostsHighlightEnabled,false);
  await page.evaluate(()=>chrome.storage.sync.set({blockedKeywords:['concurrent']}));
  await page.locator('#undoBackup').click();
  await page.waitForFunction(()=>!document.querySelector('#importBtn').disabled);
  assert.match(dialogs.pop(),/다른 창/);
  assert.deepEqual((await snapshot()).sync.blockedKeywords,['concurrent']);
});
