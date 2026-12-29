// The dialog only displays counts. Values live in the options page until it closes.
async function reviewBackup(input) {
  const [sync,local,tokens] = await Promise.all([
    chrome.storage.sync.get(Object.keys(input.sync)),
    chrome.storage.local.get(Object.keys(input.local)),
    input.blockedUids === null ? null : DCBUserBlockStore.getAllTokensReadOnly()
  ]);
  const dialog = document.getElementById('backupReview');
  const form = dialog.querySelector('form');
  form.reset();
  dialog.returnValue = '';
  const groups = dialog.querySelector('#backupGroups');
  groups.replaceChildren();
  const lists = new Set(['blockedIds','dcbestBlockedIds','blockedKeywords','hiddenKeywords',
    'removeSelectors','removeSelectorsGall','removeSelectorsSearch']);
  const fields = new Map();
  function add(group,field) {
    if (!fields.has(group)) fields.set(group,[]);
    fields.get(group).push(field);
  }
  if (tokens !== null) {
    add('사용자 차단',{area:'users',before:tokens.sort(),incoming:DCBUserBlockStore.normalizeList(input.blockedUids).sort()});
  }
  const store = DCBUserBlockStore;
  if (input.scopedBlocks) {
    const index = (await chrome.storage.local.get(store.scopeIndex))[store.scopeIndex];
    const ids = [...new Set([...(index || []), ...input.scopedBlocks.keys()])];
    const current = await chrome.storage.local.get(ids.map(id=>store.scopePrefix+id));
    const group = '갤러리별 차단과 전체 OFF 기록';
    add(group,{area:'local',key:store.scopeIndex,before:index,incoming:[...input.scopedBlocks.keys()].sort(),index:true});
    for (const id of ids) {
      const key = store.scopePrefix+id;
      add(group,{area:'local',key,before:current[key],incoming:input.scopedBlocks.get(id)||[],scoped:true});
    }
  }
  for (const area of ['sync','local']) {
    const stored = area === 'sync' ? sync : local;
    for (const [key,incoming] of Object.entries(input[area])) {
      const group = key === 'userMemos' ? '메모' : lists.has(key) ? '갤러리·키워드·숨김 영역 목록' : '기타 설정과 이미지·디시콘 차단';
      add(group,{area,key,before:stored[key],incoming});
    }
  }
  const controls = [];
  for (const [group,items] of fields) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = true;
    const size = items.reduce((n,item) => n + (item.index ? 0 : item.scoped || item.area === 'users' || lists.has(item.key)
      ? item.incoming.length : item.key === 'userMemos' ? Object.keys(item.incoming).length : 1),0);
    label.append(checkbox,group+' ('+size+'개)');
    groups.append(label);
    controls.push({checkbox,items});
  }

  const blank = () => ({sync:{},local:{},blockedUids:null});
  let plan;
  function summarize() {
    const replace = form.elements.restoreMode.value === 'replace';
    const from = blank(), to = blank();
    let conflicts = 0, changes = 0, additions = 0, removals = 0;
    for (const {checkbox,items} of controls) {
      if (!checkbox.checked) continue;
      for (const {area,key,before,incoming,index,scoped} of items) {
        let next = incoming;
        // The position and both clocks form a single preference.
        if (!replace && (key === QUICK_BLOCK_POSITION_KEY || key === QUICK_BLOCK_POSITION_SAVED_AT_KEY)
          && (Object.hasOwn(sync,QUICK_BLOCK_POSITION_KEY) || Object.hasOwn(local,QUICK_BLOCK_POSITION_KEY))) {
          if (!backupValueEqual(before,incoming)) conflicts++;
          continue;
        }
        if (index) {
          if (!replace) next = [...new Set([...(before||[]),...incoming])].sort();
          if (!next.length && !before) continue;
        } else if (scoped) {
          const previous = new Map((before || []).map(rule=>[store.scopedId(rule),rule]));
          const merged = new Map(incoming.map(rule=>[store.scopedId(rule),rule]));
          for (const [id,rule] of merged) {
            if (!previous.has(id)) additions++;
            else if (previous.get(id).enabled !== rule.enabled) conflicts++;
          }
          for (const [id,rule] of previous) {
            if (!replace) merged.set(id,rule);
            else if (!merged.has(id)) removals++;
          }
          next = [...merged.values()];
        } else if (area === 'users' || lists.has(key)) {
          const previous = Array.isArray(before) ? before : [];
          next = area === 'users' ? DCBUserBlockStore.normalizeList(replace ? incoming : previous.concat(incoming)).sort()
            : [...new Set(replace ? incoming : previous.concat(incoming))];
          const identity = area === 'users' ? DCBUserBlockStore.makeBlockKey : value => value;
          const oldKeys = new Set(previous.map(identity)), newKeys = new Set(next.map(identity));
          for (const id of newKeys) if (!oldKeys.has(id)) additions++;
          for (const id of oldKeys) if (!newKeys.has(id)) removals++;
        } else if (key === 'userMemos') {
          const previous = before || {};
          for (const [id,memo] of Object.entries(incoming)) {
            if (!Object.hasOwn(previous,id)) additions++;
            else if (!backupValueEqual(previous[id],memo)) conflicts++;
          }
          if (replace) {
            for (const id of Object.keys(previous)) if (!Object.hasOwn(incoming,id)) removals++;
          } else next = {...incoming,...previous};
        } else if (before !== undefined && !backupValueEqual(before,incoming)) {
          conflicts++;
          if (!replace) continue;
        }
        if (backupValueEqual(next,before)) continue;
        changes++;
        if (area === 'users') {
          from.blockedUids = before;
          to.blockedUids = next;
        } else {
          if (before !== undefined) from[area][key] = before;
          to[area][key] = next;
        }
      }
    }
    plan = {from,to};
    dialog.querySelector('#backupSummary').textContent = '변경할 설정·목록 '+changes+'개 · 목록과 메모에서 추가 '+additions+'건, 삭제 '+removals+'건 · 값이 다른 설정·메모 '+conflicts+'건';
    const button = dialog.querySelector('#applyBackup');
    button.textContent = replace ? '선택 항목 교체' : '선택 항목 병합';
    button.disabled = !changes;
  }
  form.onchange = summarize;
  summarize();
  dialog.showModal();
  await new Promise(resolve => dialog.addEventListener('close',resolve,{once:true}));
  form.onchange = null;
  return dialog.returnValue === 'apply' ? plan : null;
}
