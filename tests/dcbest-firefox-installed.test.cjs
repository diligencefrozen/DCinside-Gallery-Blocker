const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { firefox } = require('playwright');
const extensionFiles = require('../scripts/extension-files.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Exercise Firefox's static manifest bridge and lazy injection in an actual
// temporary add-on. A loopback proxy serves the fixture without contacting DC.
test('Firefox temporary add-on filters Best after reload with gallery access enabled', {timeout:60000}, async t => {
  const root = path.resolve(__dirname, '..');
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'dcb-best-firefox-'));
  const server = http.createServer((req, res) => {
    res.setHeader('content-type','text/html');
    res.end('<table><tr class="ub-content" id="best"><td class="gall_tit"><a href="https://gall.dcinside.com/board/view/?id=dcbest&no=51">Fixture title</a></td></tr></table>');
  });
  server.on('connect', (_req, socket) => socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'));
  let child, exit, ws;
  t.after(async () => {
    ws?.close();
    if (child?.exitCode === null) child.kill();
    await exit;
    server.closeAllConnections(); server.close();
    await fs.rm(profile,{recursive:true,force:true,maxRetries:3});
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const fixture = path.join(profile,'extension');
  await fs.mkdir(fixture);
  for (const name of extensionFiles) {
    await fs.cp(path.join(root,name),path.join(fixture,name),{recursive:true});
  }
  // Firefox opens its own privileged options URL, as in the manual UI.
  await fs.appendFile(path.join(fixture,'src/background/background-entry.js'),
    '\nbrowser.runtime.onInstalled.addListener(() => browser.runtime.openOptionsPage());');
  const prefs = {
    'network.proxy.type':1,'network.proxy.http':'127.0.0.1','network.proxy.http_port':server.address().port,
    'network.proxy.ssl':'127.0.0.1','network.proxy.ssl_port':server.address().port,
    'dom.security.https_first':false, 'dom.security.https_only_mode':false,
    'network.trr.mode':5
  };
  await fs.writeFile(path.join(profile,'user.js'),Object.entries(prefs).map(([key,val]) =>
    'user_pref('+JSON.stringify(key)+','+JSON.stringify(val)+');').join('\n'));
  const reservation = require("node:net").createServer();
  await new Promise(resolve => reservation.listen(0, "127.0.0.1", resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  child = spawn(firefox.executablePath(), ['-headless','-no-remote','-profile',profile,'--remote-debugging-port',String(port),'about:blank'], {windowsHide:true,stdio:'ignore'});
  exit = new Promise(resolve => child.once('close',resolve));
  for (let i=0; i<100; i++) {
    ws = new WebSocket('ws://127.0.0.1:'+port+'/session');
    try { await new Promise((resolve,reject) => {ws.onopen=resolve; ws.onerror=reject;}); break; }
    catch (_) { await sleep(100); }
  }
  assert.equal(ws.readyState,WebSocket.OPEN,'Firefox BiDi connection');
  let sequence=0;
  const pending=new Map();
  ws.onmessage = ({data}) => {
    const result=JSON.parse(data);
    if (pending.has(result.id)) { pending.get(result.id)(result); pending.delete(result.id); }
  };
  const command = (method,params) => new Promise((resolve,reject) => {
    const id=++sequence, timer=setTimeout(() => reject(Error(method+' timed out')),10000);
    pending.set(id, response => {clearTimeout(timer); response.error ? reject(Error(response.message)) : resolve(response.result);});
    ws.send(JSON.stringify({id,method,params}));
  });
  const evaluate = async (context,expression) => {
    const response = await command('script.evaluate',{target:{context},expression,awaitPromise:true});
    assert.equal(response.type,'success',response.exceptionDetails?.text);
    return response.result.value;
  };
  await command('session.new',{capabilities:{alwaysMatch:{}}});
  const install = () => command('webExtension.install',{extensionData:{type:'path',path:fixture}});
  const {extension} = await install();
  let options;
  for (let i=0; i<100 && !options; i++) {
    const {contexts}=await command('browsingContext.getTree',{});
    options=contexts.find(tab => tab.url.endsWith('/src/ui/options/options.html'))?.context;
    if (!options) await sleep(100);
  }
  assert.ok(options,'Firefox opened the installed options page');
  const navigate=(context,url)=>command('browsingContext.navigate',{context,url,wait:'complete'});
  // Firefox opens the options tab while the install listener is still seeding
  // defaults. Start the fixture only after that write has completed.
  let seeded=false;
  for (let i=0;i<60 && !seeded;i++) {
    seeded=await evaluate(options,`document.readyState === 'complete' &&
      Promise.all([browser.storage.sync.get('dcbestFilterEnabled'),browser.storage.local.get('dcbSettingsBatchV1')])
        .then(([v,local])=>typeof v.dcbestFilterEnabled === 'boolean' &&
          local.dcbSettingsBatchV1?.phase==='committed' && !local.dcbSettingsBatchV1.failed)`);
    if (!seeded) await sleep(100);
  }
  assert.ok(seeded,'Firefox initialized the installed settings');
  await evaluate(options,`(async () => {
    await chrome.storage.sync.set({galleryBlockEnabled:false,builtinDcbestBlockEnabled:false,dcbestBlockedIds:['fixture'],dcbestFilterEnabled:true});
    await chrome.storage.local.set({dcbDcbestSourceCacheV1:{51:{gid:'fixture',at:Date.now()}}});
    return true;
  })()`);
  await evaluate(options, "browser.tabs.create({url:'about:blank'}).then(() => true)");
  const best=(await command('browsingContext.getTree',{})).contexts.find(tab => tab.context !== options).context;
  const url='http://gall.dcinside.com/board/lists/?id=dcbest';
  for (let pass=0;pass<2;pass++) {
    if (pass) await install();
    await navigate(best,url+'&page='+pass);
    let hidden=false;
    for(let i=0;i<60 && !hidden;i++){
      hidden=await evaluate(best,'document.querySelector("#best")?.getAttribute("data-dcb-dcbest-source-hidden") === "1"');
      if (!hidden) await sleep(100);
    }
    assert.ok(hidden,'Best filtered on install/reload pass '+pass);
  }
  await navigate(best,'http://gall.dcinside.com/board/lists/?id=fixture');
  assert.equal(await evaluate(best,'document.querySelector("#best").getBoundingClientRect().height > 0'),true);
  await command('webExtension.uninstall',{extension});
});
