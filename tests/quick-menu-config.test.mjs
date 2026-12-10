import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/shared/quick-menu-config.js';
const c=globalThis.DCBQuickMenuConfig;
test('quick menu default, malformed preferences and missing actions',()=>{
  assert.equal(c.normalize(null).enabled,true);
  const out=c.normalize({enabled:false,side:'bad',layout:'bad',size:'bad',scope:'bad',opacity:500,gap:-10,order:['write','write','bad','top'],hidden:['top','bad','top'],shortcuts:true});
  assert.equal(out.enabled,false);assert.equal(out.side,'right');assert.equal(out.layout,'horizontal');assert.equal(out.size,'medium');assert.equal(out.scope,'all');assert.equal(out.opacity,100);assert.equal(out.gap,8);assert.equal(out.order[0],'write');assert.equal(new Set(out.order).size,Object.keys(c.actions).length);assert.deepEqual(out.hidden,c.defaults.hidden);assert.equal(out.shortcuts,true);
});

test("horizontal icon toolbar is default; explicit alternate layouts persist",()=>{assert.equal(c.normalize(null).layout,"horizontal");for(const layout of ["horizontal","vertical","grid"])assert.equal(c.normalize({layout}).layout,layout);});

test("standalone top and comments cannot be reordered or hidden through old menu settings",()=>{const p=c.normalize({order:["comments","top","write"],hidden:["top","comments","write"]});assert.equal(p.order[0],"write");assert.deepEqual(p.hidden,["write",...c.defaults.hidden]);for(const id of ["top","comments"]){assert.ok(!p.order.includes(id));assert.ok(!(id in c.actions));}});

test("new features are opt-in and selections survive normalization",()=>{
  assert.ok(c.normalize(null).hidden.includes("keyword"));
  const old=c.normalize({order:["wide","next"],hidden:[]});
  assert.ok(old.hidden.includes("keyword"));assert.ok(!old.hidden.includes("wide"));
  const added=c.normalize({...old,hidden:old.hidden.filter(x=>x!=="keyword")});
  assert.ok(!added.hidden.includes("keyword"));assert.deepEqual(c.normalize(added),added);
  assert.ok(Object.keys(c.features).every(id=>c.featureIcons[id]));
});
test("detail pagination matches native list URLs, with same gallery and adjacent page",()=>{
  const here="https://gall.dcinside.com/mgallery/board/view/?id=asdf12&no=98374&page=1";
  assert.equal(c.pageLinkMatches(here,"/mgallery/board/lists/?id=asdf12&page=2",1),true);
  assert.equal(c.pageLinkMatches(here,"/mgallery/board/view/?id=asdf12&no=98373&page=2",1),false);
  assert.equal(c.pageLinkMatches(here,"/mgallery/board/lists/?id=other&page=2",1),false);
  assert.equal(c.pageLinkMatches(here,"https://example.com/mgallery/board/lists/?id=asdf12&page=2",1),false);
  assert.equal(c.pageLinkMatches(here,"/mgallery/board/lists/?id=asdf12&page=3",1),false);
  assert.equal(c.pageLinkMatches(here,"/mgallery/board/lists/?id=asdf12&page=0",-1),false);
  assert.equal(c.pageLinkMatches("https://gall.dcinside.com/mini/board/view/?id=x&no=5&page=2","/mini/board/lists/?id=x&search_head=10",-1),true);
  assert.equal(c.pageLinkMatches("https://gall.dcinside.com/board/lists/?id=x&page=2","/board/lists/?id=x&page=3",1),true);
});
test("feature toggles preserve existing rules and use the keyword transaction",async()=>{
  const db={enabled:false,dcbImageAccountRules:{enabled:false,minPostCount:77},dcbImageBlockConfig:{enabled:false,custom:true},keywordBlockEnabled:false,blockedKeywords:["kept"]};let sent;const local={};
  const storage={sync:{get:async defaults=>({...defaults,...db}),set:async patch=>Object.assign(db,patch)},local:{get:async defaults=>({...defaults,...local}),set:async patch=>Object.assign(local,patch)}};
  const api={storage,runtime:{sendMessage:async msg=>{sent=msg;Object.assign(db,msg.patch);return {ok:true};}}};
  assert.equal(c.isOn("gallery",db),false);await c.toggle("gallery",api);assert.equal(db.enabled,true);assert.equal(db.galleryBlockEnabled,true);
  await c.toggle("activity",api);assert.deepEqual(db.dcbImageAccountRules,{enabled:true,minPostCount:77});
  await c.toggle("images",api);assert.deepEqual(local.dcbImageBlockConfig,{enabled:true,custom:true});
  await c.toggle("keyword",api);assert.deepEqual(sent,{type:"dcb.keywordSettings.patch",patch:{keywordBlockEnabled:true}});assert.deepEqual(db.blockedKeywords,["kept"]);
  await c.toggle("keyword",api);assert.equal(db.keywordBlockEnabled,false);
});
