import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import '../src/shared/dcbest-settings.js';
const { galleryId, normalizePatch } = globalThis.DCBDcbestSettings;

test('Best filter accepts unambiguous gallery addresses and preserves absent backup fields', () => {
  for (const input of [' A_B ', 'https://gall.dcinside.com/mgallery/board/lists/?id=A_B',
    'https://gall.dcinside.com/mini/a_b']) assert.equal(galleryId(input), 'a_b');
  for (const input of ['dcbest', 'a'.repeat(101), 'https://other.invalid/?id=a',
    'https://gall.dcinside.com/board/view/?id=a&id=b', '//gall.dcinside.com/a',
    'https://gall.dcinside.com/unknown/path?id=a', null, {}]) assert.equal(galleryId(input), '');
  assert.deepEqual(normalizePatch({ blockedIds: ['legacy'] }), { blockedIds: ['legacy'] });
  assert.deepEqual(normalizePatch({ dcbestBlockedIds: ['A', 'a', 'dcbest', null], userBlockReplyMode: 0, dcbestFilterEnabled: 'true' }),
    { dcbestBlockedIds: ['a'], userBlockReplyMode: 'show', dcbestFilterEnabled: false });
});

test('source service rejects unrelated senders, skips obsolete pages and backs off on 403 and 429', async () => {
  const source = fs.readFileSync(new URL('../src/background/background.js',import.meta.url),'utf8');
  const code = source.slice(source.indexOf('const DCBEST_SOURCE_MAIN_MIN_INTERVAL_MS'),source.indexOf('// Extension settings pages can add and remove.'));
  const referrer = 'https://gall.dcinside.com/board/lists/?id=dcbest';
  const post = 'https://gall.dcinside.com/board/view/?id=dcbest&no=51';
  for (const status of [200,403,429]) {
    let calls = 0;
    const api = vm.createContext({ URL, AbortController, setTimeout, DCBDcbestSettings:globalThis.DCBDcbestSettings,
      chrome:{storage:{session:{get:async () => ({}),set:async () => {}}}},
      dcbFetchDcinsideHtml:async () => { calls++; return {ok:status === 200,status,text:'<p>Unknown source</p>'}; }
    });
    vm.runInContext(code,api);
    const article = id => '<a href="/board/view/?id=' + id + '&amp;no=2">원본 보기</a>';
    assert.equal(api.extractDcbestSourceGallery(article('fixture')).gid,'fixture');
    assert.equal(api.extractDcbestSourceGallery(article('fixture').replace('원본 보기','[원본 보기]')).gid,'fixture');
    assert.equal(api.extractDcbestSourceGallery(article('first') + article('second')).gid,'');
    assert.equal(api.dcbestSourceSenderAllowed({url:referrer}),true);
    assert.equal(api.dcbestSourceSenderAllowed({url:referrer.replace('dcbest','normal')}),false);
    api.registerDcbestSourcePage({tab:{id:1}},'fixture-new');
    const lookup = (token,url=post) => api.resolveDcbestSourceGallery('51',url,referrer,1,token);
    assert.equal((await lookup('fixture-old')).stale,true);
    assert.equal((await lookup('fixture-new',referrer)).reason,'INVALID_URL');
    assert.equal(calls,0);
    const result=await lookup('fixture-new');
    assert.equal(result.gid,'');
    if (status === 200) assert.equal(result.reason,'SOURCE_NOT_FOUND');
    else {
      assert.equal(result.rateLimited,true);
      assert.ok((await lookup('fixture-new')).retryAfterMs > 0);
    }
    assert.equal(calls,1);
  }
});
