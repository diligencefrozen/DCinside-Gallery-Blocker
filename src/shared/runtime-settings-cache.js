/*
 * runtime-settings-cache.js
 *
 * Firefox/Chromium 공통 런타임 설정 hot snapshot.
 * - content script마다 storage.sync.get()을 반복하지 않는다.
 * - 페이지당 local snapshot을 한 번 읽고 모든 content script가 공유한다.
 * - snapshot이 없을 때만 sync 전체를 한 번 읽어 복구한다.
 * - 설정 변경은 메모리에 반영하고, local snapshot은 background가 소유한다.
 * - 백업/설치 transaction의 중간 변경은 모아서 최종 commit 뒤 한 번 전달한다.
 */
(() => {
  "use strict";
  if (globalThis.DCBRuntimeSettingsCache) return;

  const api = typeof browser !== "undefined" ? browser : chrome;
  const schema = globalThis.DCBSettingsSchema;
  const HOT_KEY = "dcbRuntimeSettingsHotCacheV1";
  const VERSION = 1;
  let state = null;
  let source = "pending";
  const BATCH_KEY = "dcbSettingsBatchV1";
  const listeners = new Map();
  const pendingChanges = new Map();
  const startupEvents = [];
  let initialized = false;
  let applyingEpoch = null;
  let committedEpoch = null;
  let listenerId = 0;
  let batchWaiters = [];
  const syncOverrides = new Map();
  const latestLocalChanges = new Map();
  let changeRevision = 0;
  let activeLocalReads = 0;
  const hydratingCommits = new Set();

  // Only an in-flight restore can race a newer local storage event. Release
  // old/new values (including large rule sets) when the last read settles.
  async function trackLocalRead(read) {
    activeLocalReads++;
    try {
      return await read(changeRevision);
    } finally {
      if (--activeLocalReads === 0) latestLocalChanges.clear();
    }
  }

  function clone(value) {
    if (value === null || typeof value !== "object") return value;
    try { return structuredClone(value); } catch (_) {
      try { return JSON.parse(JSON.stringify(value)); } catch (_) { return value; }
    }
  }

  // DC shares the bare ID between regular/minor boards and distinguishes
  // mini/person with suffixes. Never infer the preview scope from its opener.
  const prefix = "dcbScopedBlocksV1:";
  function boardScope(url) {
    if (!url) return null;
    try {
      const page = new URL(url,globalThis.location?.href);
      if (page.hostname === "m.dcinside.com") {
        const match = page.pathname.match(/^\/(board|mini|person)\/([a-z0-9_-]{1,80})(?:\/\d+)?\/?$/i);
        if (!match) return null;
        const [,type,id] = match;
        return {
          key:prefix + id + (type === "mini" ? "^MI" : type === "person" ? "^PR" : ""),
          profile:(type === "board" ? "/" : "/" + type + "/") + id
        };
      }
      const path = page.pathname.match(/^\/(?:(mgallery|mini|person)\/)?board\//);
      const id = page.searchParams.get("id");
      if (!path || page.hostname !== "gall.dcinside.com" || !id || !/^[a-z0-9_]{1,80}$/i.test(id)) return null;
      return {
        key:prefix + id + (path[1] === "mini" ? "^MI" : path[1] === "person" ? "^PR" : ""),
        profile:page.pathname.split("board/")[0]+id
      };
    } catch { return null; }
  }
  const ownBoard = boardScope(globalThis.location?.href);
  const ownKey = ownBoard?.key;
  const galleryScope=globalThis.location?.hostname==='gall.dcinside.com' && location.pathname.includes('/board/')
    ? location.pathname.split('board/')[0]+(new URLSearchParams(location.search).get('id')||'') : ownBoard?.profile || '';
  const globalKey = prefix + "*";
  const buckets = ownKey ? {[globalKey]:[],[ownKey]:[]} : {};
  function compile(groups) {
    const tokens = [], keywords = [];
    for (const rules of Object.values(groups)) {
      if (!Array.isArray(rules)) continue;
      for (const rule of rules) {
        if (rule?.enabled !== true || !rule.value || typeof rule.value !== "string") continue;
        if (rule.targetType === "keyword") keywords.push(rule.value);
        else if (rule.targetType === "nick") tokens.push("nick-exact:" + rule.value);
        else if (["ip","uid"].includes(rule.targetType)) tokens.push(rule.value);
      }
    }
    return {tokens,keywords};
  }
  let rules = compile({});
  const withGalleryKeywords = (words, group = rules) => group.keywords.length
    ? [...new Set([...(Array.isArray(words) ? words : []),...group.keywords])] : words;
  function updateBuckets(changes) {
    const diff = {};
    if (!changes || !Object.keys(buckets).some(key=>changes[key])) return diff;
    for (const key of Object.keys(buckets)) if (changes[key]) buckets[key] = changes[key].newValue || [];
    const old = rules;
    rules = compile(buckets);
    if (JSON.stringify(old.tokens) !== JSON.stringify(rules.tokens))
      diff.galleryBlockTokens = {oldValue:old.tokens,newValue:rules.tokens};
    if (JSON.stringify(old.keywords) !== JSON.stringify(rules.keywords))
      diff.blockedKeywords = {oldValue:state?.blockedKeywords,newValue:state?.blockedKeywords};
    return diff;
  }
  async function getForPost(keys,url) {
    await ready;
    await waitForBatch();
    const {key,profile} = boardScope(url) || {};
    const group = key === ownKey ? rules : compile(key ? await api.storage.local.get([globalKey,key]) : {});
    return {...select(keys,group,profile),galleryBlockTokens:group.tokens.slice()};
  }
  function affectsPost(changes,url) {
    const key = boardScope(url)?.key;
    return !!(key && (changes[globalKey] || changes[key]));
  }
  function effective(data,profile = galleryScope){
    const patch=profile && data?.galleryProfiles && data.galleryOverrides?.[profile];
    return patch ? {...data,...patch} : data;
  }
  // Keep the shared mirror unmodified. Reconcile masked settings once per batch.
  function scopedChanges(changes,area,previousRules = rules){
    if (area === "sync" && changes.blockedKeywords && (previousRules.keywords.length || rules.keywords.length)) {
      const {oldValue,newValue} = changes.blockedKeywords;
      changes = {...changes,blockedKeywords:{oldValue:withGalleryKeywords(oldValue,previousRules),newValue:withGalleryKeywords(newValue)}};
    }
    if(area!=='sync' || !galleryScope || !state || (!state.galleryProfiles && !changes.galleryProfiles)) return changes;
    const before={...state};
    for(const [key,change] of Object.entries(changes)) before[key]=change.oldValue;
    const previous=effective(before), next=effective(state);
    const result={...changes};
    for(const key of schema?.profileKeys||[]){
      if(previous[key]===next[key]) delete result[key];
      else result[key]={oldValue:previous[key]??schema.defaults[key],newValue:next[key]??schema.defaults[key]};
    }
    return result;
  }

  function select(keys,group = rules,profile = galleryScope) {
    let data = effective(state,profile) || {};
    if (group.keywords.length && (keys == null || keys === "blockedKeywords" ||
        (Array.isArray(keys) ? keys.includes("blockedKeywords") : Object.hasOwn(keys,"blockedKeywords")))) {
      data = {...data,blockedKeywords:withGalleryKeywords(data.blockedKeywords,group)};
    }
    if (keys == null) return clone(data);
    if (typeof keys === "string") return { [keys]: clone(data[keys]) };
    if (Array.isArray(keys)) {
      const out = {};
      keys.forEach((key) => { if (key in data) out[key] = clone(data[key]); });
      return out;
    }
    if (keys && typeof keys === "object") {
      const out = {};
      for (const [key, fallback] of Object.entries(keys)) {
        out[key] = key in data ? clone(data[key]) : clone(fallback);
      }
      return out;
    }
    return {};
  }

  function hotData(record, committed = false) {
    if (record?.version !== VERSION || !record.data || typeof record.data !== "object") return false;
    const next = clone(schema?.normalizePatch(record.data) || record.data);
    for (const [key, change] of syncOverrides) {
      if (JSON.stringify(next[key]) === JSON.stringify(change.newValue)) syncOverrides.delete(key);
      else if (!committed || change.seenAt > Number(record.updatedAt || 0)) {
        if (change.newValue === undefined) delete next[key];
        else next[key] = clone(change.newValue);
      } else syncOverrides.delete(key);
    }
    return next;
  }

  function settingsDiff(previous, next) {
    const diff = {};
    for (const key of new Set([...Object.keys(previous || {}), ...Object.keys(next)])) {
      if (Object.is(previous?.[key], next[key])) continue;
      if (JSON.stringify(previous?.[key]) !== JSON.stringify(next[key]))
        diff[key] = { oldValue: previous?.[key], newValue: next[key] };
    }
    return diff;
  }

  function acceptHot(record) {
    const next = hotData(record);
    if (!next) return false;
    state = next;
    source = "hot";
    return true;
  }

  function mergeInto(target, changes, area) {
    const merged = target.get(area) || {};
    for (const [key, change] of Object.entries(changes || {})) {
      if (key === BATCH_KEY) continue;
      merged[key] = { ...change, oldValue: key in merged ? merged[key].oldValue : change.oldValue };
    }
    target.set(area, merged);
  }

  function mergeChanges(changes, area) {
    mergeInto(pendingChanges, changes, area);
  }

  function scheduleListener(listener, entry) {
    if (entry.scheduled) return;
    entry.scheduled = true;
    const reconcile = async () => {
      await waitForBatch();
      if (!listeners.has(listener)) return;
      const batches = [...entry.pending];
      entry.pending.clear();
      entry.scheduled = false;
      for (const [area, changes] of batches) {
        if (!Object.keys(changes).length) continue;
        try { listener(changes, area); } catch (error) { console.warn("[DCB] batch listener failed", error); }
      }
    };
    if (globalThis.DCBStartupScheduler) globalThis.DCBStartupScheduler.schedule(`settings-batch:${entry.id}`, reconcile, "normal");
    else setTimeout(reconcile, 0);
  }

  function notify(changes, area, previousRules) {
    changes=scopedChanges(changes,area,previousRules);
    if (!Object.keys(changes).length) return;
    for (const [listener, entry] of listeners) {
      if (entry.scheduled) { mergeInto(entry.pending, changes, area); continue; }
      try { listener(changes, area); } catch (error) { console.warn("[DCB] settings listener failed", error); }
    }
  }

  function finishBatch(epoch) {
    committedEpoch = epoch;
    applyingEpoch = null;
    const previousRules = rules;
    const scopeDiff = updateBuckets(pendingChanges.get("local"));
    if (Object.keys(scopeDiff).length) mergeChanges(scopeDiff,"sync");
    const batches = [...pendingChanges].map(([area,changes])=>[area,scopedChanges(changes,area,previousRules)]);
    pendingChanges.clear();
    batchWaiters.splice(0).forEach((resolve) => resolve());
    // Each feature reconciles once per storage area, on a separate browser task.
    // The final memory snapshot is already available to every callback.
    for (const [listener, entry] of listeners) {
      for (const [area, changes] of batches) mergeInto(entry.pending, changes, area);
      scheduleListener(listener, entry);
    }
  }

  function receiveChanges(changes, area, allowIncomplete = false) {
    if (area === "sync" && schema) changes = schema.normalizeChanges(changes);
    const marker = area === "local" ? changes[BATCH_KEY]?.newValue : null;
    if (marker?.epoch === committedEpoch) return;
    if (marker && committedEpoch && Number(String(marker.epoch).split(":")[0])
      < Number(String(committedEpoch).split(":")[0])) return;
    if (area === "sync") {
      for (const [key, change] of Object.entries(changes)) syncOverrides.set(key, { newValue: change.newValue, seenAt: Date.now() });
    }
    if (marker?.phase === "applying") applyingEpoch = marker.epoch;
    if (marker?.phase === "committed" && marker.epoch === committedEpoch) return;
    if (marker?.phase === "committed" && applyingEpoch && marker.epoch !== applyingEpoch
      && Number(String(marker.epoch).split(":")[0]) < Number(String(applyingEpoch).split(":")[0])) return;
    if (marker?.phase === "committed") {
      const seenLocal = pendingChanges.get("local") || {};
      const missing = (Array.isArray(marker.localKeys) ? marker.localKeys : [])
        .filter((key) => !(key in changes) && !(key in seenLocal));
      if (missing.length && !allowIncomplete) {
        if (hydratingCommits.has(marker.epoch)) return;
        hydratingCommits.add(marker.epoch);
        applyingEpoch = marker.epoch;
        mergeChanges(changes, area);
        trackLocalRead(async (revision) => {
          const values = await api.storage.local.get(missing);
          const completed = { ...changes };
          for (const key of missing) {
            const recent = latestLocalChanges.get(key);
            completed[key] = recent?.revision > revision ? recent.change : { newValue: values[key] };
          }
          receiveChanges(completed, "local");
        }).catch(() => receiveChanges(changes, area, true))
          .finally(() => hydratingCommits.delete(marker.epoch));
        return;
      }
    }
    if (applyingEpoch || marker?.phase === "committed") {
      mergeChanges(changes, area);
      if (marker?.phase === "committed") {
        const record = changes[HOT_KEY]?.newValue;
        if (record?.version === VERSION && record.data && typeof record.data === "object") {
          // Also covers suspended tabs that missed individual sync events.
          const next = hotData(record, true);
          mergeChanges(settingsDiff(state, next), "sync");
          state = next;
        } else {
          if (!state) state = {};
          for (const [key, change] of Object.entries(pendingChanges.get("sync") || {})) {
            if (change.newValue === undefined) delete state[key];
            else state[key] = clone(change.newValue);
          }
        }
        source = "batch";
        finishBatch(marker.epoch);
      }
      return;
    }
    if (area === "local" && changes[HOT_KEY]) {
      // A navigation can precede its last sync mirror. Accept that later mirror,
      // retaining any newer sync values this document has already observed.
      const next = hotData(changes[HOT_KEY].newValue);
      if (next) { const diff = settingsDiff(state, next); state = next; notify(diff, "sync"); }
    }
    if (area === "sync") {
      if (!state) state = {};
      for (const [key, change] of Object.entries(changes || {})) {
        if (typeof change.newValue === "undefined") delete state[key];
        else state[key] = clone(change.newValue);
      }
      source = "change";
    }
    const visibleChanges = { ...changes };
    delete visibleChanges[BATCH_KEY];
    if (area === "local") {
      const previousRules = rules;
      notify(updateBuckets(visibleChanges),"sync",previousRules);
    }
    notify(visibleChanges, area);
  }

  function waitForBatch() {
    return applyingEpoch ? new Promise((resolve) => batchWaiters.push(resolve)) : Promise.resolve();
  }

  async function loadLocal() {
    if (api?.storage?.local) {
      try {
        const stored = await api.storage.local.get({ [HOT_KEY]: null, [BATCH_KEY]: null, ...buckets });
        for (const key of Object.keys(buckets)) buckets[key] = stored[key] || [];
        rules = compile(buckets);
        const marker = stored?.[BATCH_KEY];
        if (marker?.phase === "committed") committedEpoch = marker.epoch;
        if (marker?.phase === "applying") {
          applyingEpoch = marker.epoch;
          // Wake an interrupted MV3 worker; recovery serializes with live imports.
          try { Promise.resolve(api.runtime.sendMessage({ type: "dcb.settingsBatch.recover" })).catch(() => {}); } catch (_) {}
        }
        return acceptHot(stored?.[HOT_KEY]);
      } catch (_) {}
    }
    return false;
  }

  async function load() {
    if (await localReady) return state;
    // Cold recovery only. Once written, later navigations use local snapshot.
    if (api?.storage?.sync) {
      try {
        state = await api.storage.sync.get(null);
        if (schema) state = schema.normalizePatch(state);
        for (const [key, newValue] of Object.entries(state)) syncOverrides.set(key, { newValue, seenAt: Date.now() });
        source = "sync-recovery";
        return state;
      } catch (_) {}
    }
    state = {};
    source = "empty";
    return state;
  }

  // Install the listener before hydration so an import cannot race the snapshot.
  api.storage.onChanged.addListener((changes, area) => {
    if (activeLocalReads && area === "local") {
      changeRevision += 1;
      for (const [key, change] of Object.entries(changes)) latestLocalChanges.set(key, { change, revision: changeRevision });
    }
    if (!initialized) startupEvents.push([changes, area]);
    else receiveChanges(changes, area);
  });
  // Critical filtering only needs local rules and must not wait for cold sync.
  const localReady = loadLocal();
  const ready = load().then(() => {
    initialized = true;
    startupEvents.splice(0).forEach(([changes, area]) => receiveChanges(changes, area));
    return state;
  });

  function get(keys, callback) {
    const promise = ready.then(waitForBatch).then(() => select(keys));
    if (typeof callback === "function") {
      promise.then((value) => queueMicrotask(() => callback(value))).catch(() => queueMicrotask(() => callback(select(keys))));
      return;
    }
    return promise;
  }

  function peek(keys) {
    if (!state || applyingEpoch) return null;
    return select(keys);
  }

  api.runtime.onMessage.addListener((message) => {
    if (message?.type !== "dcb:settings-batch-committed" || message.epoch === committedEpoch) return;
    // A suspended tab may miss storage events. The single commit notice recovers
    // the final record; the epoch makes this idempotent with storage.onChanged.
    const epochAtRequest = applyingEpoch;
    trackLocalRead(async (revision) => {
      const stored = await api.storage.local.get([HOT_KEY, BATCH_KEY]);
      if (stored[BATCH_KEY]?.phase !== "committed" || stored[BATCH_KEY].epoch !== message.epoch) return;
      if (applyingEpoch !== epochAtRequest && applyingEpoch !== message.epoch) return;
      const keys = Array.isArray(stored[BATCH_KEY].localKeys) ? stored[BATCH_KEY].localKeys : [];
      const values = keys.length ? await api.storage.local.get(keys) : {};
      if (applyingEpoch !== epochAtRequest && applyingEpoch !== message.epoch) return;
      const changes = { [HOT_KEY]: { newValue: stored[HOT_KEY] }, [BATCH_KEY]: { newValue: stored[BATCH_KEY] } };
      for (const key of keys) {
        const recent = latestLocalChanges.get(key);
        changes[key] = recent?.revision > revision ? recent.change : { newValue: values[key] };
      }
      // A verified latest commit also releases a tab that missed its BEGIN.
      applyingEpoch = null;
      receiveChanges(changes, "local");
    }).catch(() => {});
  });

  globalThis.DCBRuntimeSettingsCache = Object.freeze({
    HOT_KEY,
    VERSION,
    ready,
    localReady,
    get,
    getForPost, affectsPost, withGalleryKeywords,
    get galleryBlockTokens() { return rules.tokens.slice(); },
    peek,
    onChanged: Object.freeze({
      addListener(listener) {
        if (typeof listener === "function" && !listeners.has(listener))
          listeners.set(listener, { id: ++listenerId, pending: new Map(), scheduled: false });
      },
      removeListener(listener) { listeners.delete(listener); },
      hasListener(listener) { return listeners.has(listener); }
    }),
    get source() { return source; }
  });
})();
