/*****************************************************************
 * background.js
 *****************************************************************/

/* ───── 상수 ───── */
const MAIN_URL = "https://www.dcinside.com";
const BUILTIN_DCBEST_ID = "dcbest";       // 기본 차단: 실시간베스트
const RULE_NS = 40_000;                 // DNR rule id namespace
const RULE_MAX_OFFSET = 20_000;         // 이 확장프로그램이 쓰는 동적 규칙 범위
const AREA_PICKER_MENU_ID = "dcb-area-picker-select";
const USER_BLOCK_CONTEXT_MENU_ID = "dcb-user-block-context";
const USER_BLOCK_TOGGLE_CONTEXT_MENU_ID = "dcb-user-block-toggle";
const USER_MEMO_CONTEXT_MENU_ID = "dcb-user-memo-context";
const KEYWORD_HOT_CACHE_KEY = "dcbKeywordSettingsHotCacheV1";
const KEYWORD_HOT_CACHE_VERSION = 1;
const KEYWORD_SYNC_DEFAULTS = Object.freeze({
  keywordBlockEnabled: false,
  blockedKeywords: [],
  keywordBlockCategories: { profanity: false, politics: false, poll: false, promotion: false, hate: false },
  keywordBlockTargets: { listTitle: true, viewTitle: true, viewBody: true, comments: true },
  keywordHideEnabled: false,
  hiddenKeywords: [],
  keywordHideCategories: { profanity: false, politics: false, poll: false, promotion: false, hate: false },
  keywordHideTargets: { listTitle: true, viewTitle: true, viewBody: true, comments: true }
});
const KEYWORD_SYNC_KEYS = new Set(Object.keys(KEYWORD_SYNC_DEFAULTS));
const DCBEST_FILTER_HOT_CACHE_KEY = "dcbDcbestFilterSettingsHotCacheV1";
const DCBEST_FILTER_HOT_CACHE_VERSION = 1;
const DCBEST_FILTER_SYNC_DEFAULTS = Object.freeze({
  galleryBlockEnabled: null,
  enabled: true,
  blockedIds: [],
  dcbestBlockedIds: [],
  dcbestFilterEnabled: false
});
const DCBEST_FILTER_SYNC_KEYS = new Set(Object.keys(DCBEST_FILTER_SYNC_DEFAULTS));
const CRITICAL_FILTER_HOT_CACHE_KEY = "dcbCriticalFilterHotCacheV1";
const CRITICAL_FILTER_HOT_CACHE_VERSION = 2;
const RUNTIME_SETTINGS_HOT_CACHE_KEY = "dcbRuntimeSettingsHotCacheV1";
const RUNTIME_SETTINGS_HOT_CACHE_VERSION = 1;
let runtimeSettingsHotCacheWriteQueue = Promise.resolve();
const SETTINGS_BATCH_KEY = "dcbSettingsBatchV1";
let settingsMutationQueue = Promise.resolve();
let settingsMutationApplying = false;
let settingsChangesDuringBatch = {};
let committedBatchSettings = null;
let settingsTransactionsPending = 0;
let settingsLocalKeysDuringBatch = new Set();
let lastSettingsEpochAt = 0;
let dnrSyncQueued = false;
let dnrSyncRunning = false;
let readPostsWriteQueue = Promise.resolve();
let pendingReadBatch = null;
const READ_POSTS_KEY = "dcbReadPosts";
const READ_POST_FRESHNESS_MS = 60_000;

function readPostIdentityFromUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "";
  try {
    const url = new URL(rawUrl);
    const match = url.pathname.match(/^\/(?:(mgallery|mini|person)\/)?board\/view\/?$/);
    const id = String(url.searchParams.get("id") || "").trim().toLowerCase();
    const rawNo = String(url.searchParams.get("no") || "").trim();
    const no = /^\d{1,20}$/.test(rawNo) ? rawNo.replace(/^0+/, "") : "";
    if (!/^https?:$/.test(url.protocol) || url.hostname !== "gall.dcinside.com"
      || url.username || url.password || url.port || !match || !/^[a-z0-9_-]{1,80}$/.test(id) || !no) return "";
    return `${match[1] || "gallery"}:${id}:${no}`;
  } catch (_) { return ""; }
}

function readPostIdentity(sender) {
  if (!Number.isInteger(sender?.tab?.id) || sender.frameId !== 0 || sender.documentLifecycle === "prerender") return "";
  return readPostIdentityFromUrl(sender.url);
}

function readPostPreviewSenderAllowed(sender) {
  if (!Number.isInteger(sender?.tab?.id) || sender.frameId !== 0 || sender.documentLifecycle === "prerender") return false;
  try {
    const url = new URL(sender.url);
    return /^https?:$/.test(url.protocol) && url.hostname === "gall.dcinside.com"
      && !url.username && !url.password && !url.port;
  } catch (_) { return false; }
}

function markReadIdentity(identity) {
  if (pendingReadBatch) {
    pendingReadBatch.identities.add(identity);
    return pendingReadBatch.job;
  }
  const identities = new Set([identity]);
  const job = readPostsWriteQueue.then(async () => {
    pendingReadBatch = null;
    const stored = await chrome.storage.local.get({ [READ_POSTS_KEY]: {} });
    const record = stored[READ_POSTS_KEY];
    let history = record && typeof record === "object" && !Array.isArray(record) ? record : {};
    const stamp = Date.now();
    let changed = false;
    for (const key of identities) {
      const previous = history[key];
      if (Number.isFinite(previous) && stamp >= previous && stamp - previous < READ_POST_FRESHNESS_MS) continue;
      if (!changed) history = { ...history };
      history[key] = stamp;
      changed = true;
    }
    if (!changed) return { ok: true };
    // Trim in occasional batches instead of sorting on every navigation.
    if (Object.keys(history).length > 5500) {
      history = Object.fromEntries(Object.entries(history)
        .filter(([, stamp]) => Number.isFinite(stamp) && stamp > 0)
        .sort((a, b) => b[1] - a[1]).slice(0, 5000));
    }
    await chrome.storage.local.set({ [READ_POSTS_KEY]: history });
    return { ok: true };
  });
  pendingReadBatch = { identities, job };
  readPostsWriteQueue = job.catch(() => {});
  return job;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "dcb.readPosts.mark" && message?.type !== "dcb.readPosts.markPreview") return undefined;
  const identity = message.type === "dcb.readPosts.mark"
    ? readPostIdentity(sender)
    : readPostPreviewSenderAllowed(sender) ? readPostIdentityFromUrl(message.url) : "";
  if (!identity) { sendResponse({ ok: false }); return undefined; }
  const job = markReadIdentity(identity);
  job.then(sendResponse, () => sendResponse({ ok: false }));
  return true;
});

const DCB_CONTENT_PROFILE_STATE_KEY = "dcbContentScriptProfileV1";
let dcbContentProfileVerifiedInThisBackground = false;
let dcbContentProfileEnsurePromise = null;
const DCB_EXT_API = typeof browser !== "undefined" ? browser : chrome;

async function detectDcbBrowserFamily() {
  try {
    if (typeof browser !== "undefined" && browser?.runtime?.getBrowserInfo) {
      const info = await browser.runtime.getBrowserInfo();
      if (/firefox/i.test(String(info?.name || ""))) return "firefox";
    }
  } catch (_) {}
  return "chrome";
}

async function ensureDcbContentScriptProfile({ force = false } = {}) {
  if (dcbContentProfileEnsurePromise) {
    const pending = dcbContentProfileEnsurePromise;
    if (!force) return pending;
    // Installation can overlap the background's initial verification. A fresh
    // registration already satisfies it; otherwise force one check afterwards.
    return pending.then((result) => result.registered || result.staticBridge
      ? result : ensureDcbContentScriptProfile({ force: true }));
  }
  if (!force && dcbContentProfileVerifiedInThisBackground) {
    return { ok: true, cached: true, verified: true };
  }

  const job = (async () => {
    const profiles = globalThis.DCBContentScriptProfiles;
    if (!profiles || !DCB_EXT_API.scripting?.registerContentScripts || !DCB_EXT_API.scripting?.getRegisteredContentScripts) {
      return { ok: false, error: "scripting-unavailable" };
    }

    const browserFamily = await detectDcbBrowserFamily();
    const profileVersion = Number(profiles.version || 0);
    const desired = Array.isArray(profiles[browserFamily]) ? profiles[browserFamily] : [];
    if (!desired.length) return { ok: false, error: "profile-empty", browserFamily };

    const desiredIds = desired.map((item) => String(item?.id || "")).filter(Boolean).sort();

    try {
      // Firefox uses the static manifest bridge instead of relying on dynamic
      // registered content scripts. This is robust across about:debugging Reload.
      if (browserFamily === "firefox") {
        const registered = await DCB_EXT_API.scripting.getRegisteredContentScripts();
        const managedIds = registered
          .map((item) => String(item?.id || ""))
          .filter((id) => id.startsWith("dcb-profile-"));
        if (managedIds.length) {
          await DCB_EXT_API.scripting.unregisterContentScripts({ ids: managedIds });
        }
        await DCB_EXT_API.storage.local.set({
          [DCB_CONTENT_PROFILE_STATE_KEY]: {
            browserFamily,
            profileVersion,
            registeredAt: Date.now(),
            verifiedAt: Date.now(),
            scriptCount: 0,
            mode: "static-firefox-bridge"
          }
        });
        dcbContentProfileVerifiedInThisBackground = true;
        return { ok: true, browserFamily, staticBridge: true, verified: true };
      }

      // IMPORTANT: do not trust storage.local as proof that dynamic content
      // scripts still exist. Firefox temporary-addon Reload (and some update
      // paths) can clear registered scripts while preserving extension storage.
      const registered = await DCB_EXT_API.scripting.getRegisteredContentScripts();
      const managed = registered.filter((item) => String(item?.id || "").startsWith("dcb-profile-"));
      const managedIds = managed.map((item) => String(item?.id || "")).filter(Boolean).sort();
      const exactRegistration = managedIds.length === desiredIds.length
        && desiredIds.every((id, index) => managedIds[index] === id);
      let storedProfileState = null;
      try {
        const stored = await DCB_EXT_API.storage.local.get({ [DCB_CONTENT_PROFILE_STATE_KEY]: null });
        storedProfileState = stored?.[DCB_CONTENT_PROFILE_STATE_KEY] || null;
      } catch (_) {}
      const exactProfileVersion = storedProfileState?.browserFamily === browserFamily
        && Number(storedProfileState?.profileVersion) === profileVersion
        && Number(storedProfileState?.scriptCount) === desired.length;

      // IDs alone are not enough: a release can change files/runAt while keeping
      // the same registration IDs. A profile version bump forces one clean
      // re-registration, including during about:debugging Reload.
      if (!force && exactRegistration && exactProfileVersion) {
        dcbContentProfileVerifiedInThisBackground = true;
        return { ok: true, browserFamily, cached: true, verified: true };
      }

      if (managedIds.length) {
        await DCB_EXT_API.scripting.unregisterContentScripts({ ids: managedIds });
      }
      await DCB_EXT_API.scripting.registerContentScripts(desired);
      await DCB_EXT_API.storage.local.set({
        [DCB_CONTENT_PROFILE_STATE_KEY]: {
          browserFamily,
          profileVersion,
          registeredAt: Date.now(),
          verifiedAt: Date.now(),
          scriptCount: desired.length
        }
      });
      dcbContentProfileVerifiedInThisBackground = true;
      console.info(`[DCB] content profile registered: ${browserFamily} (${desired.length})`);
      return { ok: true, browserFamily, registered: true };
    } catch (error) {
      dcbContentProfileVerifiedInThisBackground = false;
      console.error("[DCB] content profile registration failed", browserFamily, error);
      return { ok: false, browserFamily, error: String(error?.message || error) };
    }
  })();

  dcbContentProfileEnsurePromise = job;
  try {
    return await job;
  } finally {
    if (dcbContentProfileEnsurePromise === job) dcbContentProfileEnsurePromise = null;
  }
}

// Validate dynamic registrations whenever this background context is created.
// This makes Firefox temporary-addon Reload/self-restart recover without relying
// on onInstalled/onStartup firing again. Existing valid registrations are left
// untouched after a single getRegisteredContentScripts() check.
queueMicrotask(() => { void ensureDcbContentScriptProfile(); });

// Lazy content-feature injection. Keeps optional Firefox content code out of the
// refresh critical path and injects enabled features in a few ordered batches.
const DCB_LAZY_FEATURE_FILES = Object.freeze({
  "block-stats": ["src/shared/block-stats.js"],
  "keyword-core": ["src/shared/keyword-settings-hot-cache.js", "src/shared/keyword-matcher.js"],
  "list-filter": ["src/content/list/list-filter.js"],
  "keyword-hider": ["src/content/keyword/keyword-hider.js"],
  "keyword-blocker": ["src/content/keyword/keyword-blocker.js"],
  "uid-badge": ["src/content/user/writer-layout.js", "src/content/user/uid-badge.js"],
  "ip-core": ["src/shared/ip-network-classifier.js"],
  "member-ip": ["src/content/user/writer-layout.js", "src/content/user/member-ip-view.js"],
  "user-memo": ["src/content/user/writer-layout.js", "src/content/user/user-memo.js"],
  "notice-cleaner": ["src/content/cleaner/cleaner-notice.js"],
  "user-block": ["src/shared/storage/user-block-store.js", "src/content/user/block-target.js", "src/content/user/cleaner-userblock.js"],
  "foreign-anonymous": ["src/content/cleaner/cleaner-foreign-ip.js", "src/content/cleaner/cleaner-anonymous.js"],
  "gamemeca": ["src/content/cleaner/cleaner-gamemeca.js"],
  "dory": ["src/content/cleaner/cleaner-dory.js"],
  "dccon": ["src/content/dccon/cleaner-dccon.js", "src/shared/storage/dccon-block-store.js", "src/content/dccon/dccon-blocker.js"],
  "comment-cleaner": ["src/content/cleaner/cleaner-comment.js"],
  "img-comment-cleaner": ["src/content/cleaner/cleaner-img-comment.js"],
  "repeat-comments": ["src/content/cleaner/repeat-comments.js"],
  "write-tools": ["src/content/tools/write-tools.js"],
  "board-tools": ["src/content/tools/board-tools.js"],
  "auto-refresh": ["src/content/tools/auto-refresh.js"],
  "image-tools": ["src/content/image/image-account-filter.js", "src/content/user/account-activity-blocker.js"],
  "image-blocker": ["src/content/image/image-blocker.js"],
  "preview": ["src/shared/keyword-matcher.js", "src/content/core/preview-photo-viewer.js", "src/content/core/content_script.js"],
  "quick-block": ["src/content/gallery/gallery-quick-block.js"],
  "ctx-probe": ["src/content/user/block-target.js", "src/content/user/ctx-probe.js"],
  "dcbest-source": ["src/shared/keyword-settings-hot-cache.js", "src/shared/keyword-matcher.js", "src/shared/dcbest-settings.js", "src/content/gallery/dcbest-register.js", "src/content/gallery/dcbest-source-filter.js"],
  "font": ["src/content/appearance/font-manager.js"],
  "link-blocker": ["src/content/gallery/link-blocker.js"],
  "area-picker": ["src/content/tools/area-picker.js"],
  "theme-bridge": ["src/content/appearance/dc-theme-bridge.js"],
  "compact-list": ["src/content/appearance/compact-list.js"]
});

function isDcbContentSender(sender) {
  try {
    const u = new URL(sender?.url || sender?.tab?.url || "");
    return u.hostname === "gall.dcinside.com" || u.hostname === "www.dcinside.com" || u.hostname === "search.dcinside.com" || u.hostname.endsWith(".dcinside.com") || u.hostname.endsWith(".dcinside.co.kr");
  } catch (_) {
    return false;
  }
}

const DCB_FIREFOX_BOOTSTRAP_COMMON = Object.freeze([
  "src/shared/settings-schema.js", "src/shared/runtime-settings-cache.js",
  "src/shared/startup-scheduler.js",
  "src/shared/dom-mutation-bus.js",
  "src/content/appearance/font-config.js",
  "src/content/appearance/font-bootstrap.js",
  "src/content/appearance/font-manager.js",
  "src/content/user/writer-layout.js"
]);

function getDcbFirefoxBootstrapFiles(sender) {
  let url;
  try { url = new URL(sender?.url || sender?.tab?.url || ""); } catch (_) { return []; }
  const files = [...DCB_FIREFOX_BOOTSTRAP_COMMON];
  if (url.hostname === "gall.dcinside.com") {
    if (/^\/(?:mgallery\/|mini\/|person\/)?board\/lists/.test(url.pathname)) {
      files.push("src/shared/ip-network-fast-classifier.js", "src/content/core/critical-filter-bootstrap.js");
    }
    if (/^\/(?:mgallery\/|mini\/|person\/)?board\/(?:lists|view)\/?$/.test(url.pathname)) {
      files.push("src/content/image/image-account-filter.js", "src/content/user/account-activity-blocker.js", "src/content/list/read-posts.js");
    }
    files.push("src/content/gallery/access-guard.js", "src/content/cleaner/cleaner.js");
  } else if (url.hostname === "www.dcinside.com") {
    files.push("src/content/cleaner/cleaner.js");
  } else if (url.hostname === "search.dcinside.com") {
    files.push("src/content/cleaner/cleaner.js");
  }
  files.push("src/content/core/feature-loader.js");
  return [...new Set(files)];
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "dcb:firefox-bootstrap") return undefined;
  const tabId = sender?.tab?.id;
  const frameId = Number.isInteger(sender?.frameId) ? sender.frameId : 0;
  const files = getDcbFirefoxBootstrapFiles(sender);
  if (!Number.isInteger(tabId) || !files.length || !isDcbContentSender(sender) || !DCB_EXT_API.scripting?.executeScript) {
    sendResponse({ ok: false, error: "unsupported" });
    return undefined;
  }
  const run = async () => {
    if (sender?.url?.includes("gall.dcinside.com")) {
      try {
        await DCB_EXT_API.scripting.insertCSS({
          target: { tabId, frameIds: [frameId] },
          files: [
            "src/content/appearance/comment-author.css",
            "src/content/appearance/writer-layout.css",
            "src/content/appearance/visited-posts.css",
            "src/content/appearance/ice-glass.css"
          ]
        });
      } catch (_) {}
    }
    await DCB_EXT_API.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files });
    return { ok: true };
  };
  run().then(sendResponse, (error) => {
    console.warn("[DCB] Firefox bootstrap injection failed", error);
    sendResponse({ ok: false, error: String(error?.message || error) });
  });
  return true;
});

function getDcbLazyFeatureBatchFiles(features) {
  const accepted = [];
  const files = [];
  const seen = new Set();
  for (const rawFeature of Array.isArray(features) ? features : []) {
    const feature = String(rawFeature || "");
    const featureFiles = DCB_LAZY_FEATURE_FILES[feature];
    if (!featureFiles || accepted.includes(feature)) continue;
    accepted.push(feature);
    for (const file of featureFiles) {
      if (seen.has(file)) continue;
      seen.add(file);
      files.push(file);
    }
  }
  return { accepted, files };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "dcb:lazy-inject-batch") return undefined;
  const { accepted, files } = getDcbLazyFeatureBatchFiles(message.features);
  const tabId = sender?.tab?.id;
  const frameId = Number.isInteger(sender?.frameId) ? sender.frameId : 0;
  if (!accepted.length || !files.length || !Number.isInteger(tabId) || !isDcbContentSender(sender) || !DCB_EXT_API.scripting?.executeScript) {
    sendResponse({ ok: false, error: "unsupported" });
    return undefined;
  }
  DCB_EXT_API.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    files
  }).then(() => sendResponse({ ok: true, features: accepted })).catch((error) => {
    console.warn("[DCB] lazy batch injection failed", accepted, error);
    sendResponse({ ok: false, error: String(error?.message || error) });
  });
  return true;
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "dcb:lazy-inject") return undefined;
  const feature = String(message.feature || "");
  const files = DCB_LAZY_FEATURE_FILES[feature];
  const tabId = sender?.tab?.id;
  const frameId = Number.isInteger(sender?.frameId) ? sender.frameId : 0;
  if (!files || !Number.isInteger(tabId) || !isDcbContentSender(sender) || !DCB_EXT_API.scripting?.executeScript) {
    sendResponse({ ok: false, error: "unsupported" });
    return undefined;
  }
  DCB_EXT_API.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    files
  }).then(() => sendResponse({ ok: true })).catch((error) => {
    console.warn("[DCB] lazy injection failed", feature, error);
    sendResponse({ ok: false, error: String(error?.message || error) });
  });
  return true;
});

async function seedRuntimeSettingsHotCache() {
  const job = runtimeSettingsHotCacheWriteQueue.then(async () => {
    const data = await chrome.storage.sync.get(null);
    await chrome.storage.local.set({
      [RUNTIME_SETTINGS_HOT_CACHE_KEY]: {
        version: RUNTIME_SETTINGS_HOT_CACHE_VERSION,
        updatedAt: Date.now(),
        data: data && typeof data === "object" ? data : {}
      }
    });
  });
  runtimeSettingsHotCacheWriteQueue = job.catch(() => {});
  return job;
}

async function patchRuntimeSettingsHotCache(changes = {}) {
  const patchEntries = Object.entries(changes || {});
  if (!patchEntries.length) return;
  const job = runtimeSettingsHotCacheWriteQueue.then(async () => {
    const stored = await chrome.storage.local.get({ [RUNTIME_SETTINGS_HOT_CACHE_KEY]: null });
    const current = stored?.[RUNTIME_SETTINGS_HOT_CACHE_KEY];
    const data = current?.version === RUNTIME_SETTINGS_HOT_CACHE_VERSION
      && current?.data && typeof current.data === "object"
      ? { ...current.data }
      : {};
    for (const [key, change] of patchEntries) {
      if (typeof change?.newValue === "undefined") delete data[key];
      else data[key] = change.newValue;
    }
    await chrome.storage.local.set({
      [RUNTIME_SETTINGS_HOT_CACHE_KEY]: {
        version: RUNTIME_SETTINGS_HOT_CACHE_VERSION,
        updatedAt: Date.now(),
        data
      }
    });
  });
  runtimeSettingsHotCacheWriteQueue = job.catch(() => {});
  return job;
}
const CRITICAL_FILTER_SYNC_DEFAULTS = Object.freeze({
  userBlockEnabled: true,
  noticeBlockEnabled: true,
  hideForeignIpEnabled: false,
  showMemberIpInfo: true
});
const CRITICAL_FILTER_SYNC_KEYS = new Set(Object.keys(CRITICAL_FILTER_SYNC_DEFAULTS));

const recordsStartupRecovery = Promise.resolve().then(() => globalThis.DCBUserBlockStore?.recoverRecordsImport?.())
  .catch(error => console.warn("[DCB] records import recovery pending", error));
let keywordSettingsWriteQueue = recordsStartupRecovery;
let keywordHotCacheWriteQueue = Promise.resolve();
let dcbestFilterHotCacheWriteQueue = Promise.resolve();
let criticalFilterHotCacheWriteQueue = Promise.resolve();
let criticalFilterHotCacheTimer = null;

let userBlockMutationQueue = recordsStartupRecovery;
let updateNoticeMutationQueue = Promise.resolve();

function queueUserBlockMutation(work, { internal = false } = {}) {
  if (!internal && settingsTransactionsPending) {
    return settingsMutationQueue.then(() => queueUserBlockMutation(work));
  }
  const job = userBlockMutationQueue.then(work, work);
  userBlockMutationQueue = job.catch(() => {});
  return job;
}

function queueRecordsMutation(work) {
  if (settingsTransactionsPending) return settingsMutationQueue.then(() => queueRecordsMutation(work));
  const job = keywordSettingsWriteQueue.then(() => queueUserBlockMutation(work, { internal: true }));
  keywordSettingsWriteQueue = job.catch(() => {});
  return job;
}

function normalizeKeywordSettingsPatch(patch = {}) {
  const out = {};
  for (const [key, value] of Object.entries(patch && typeof patch === "object" ? patch : {})) {
    if (!KEYWORD_SYNC_KEYS.has(key)) continue;
    if (key === "keywordBlockCategories" || key === "keywordHideCategories") {
      out[key] = Object.fromEntries(Object.keys(KEYWORD_SYNC_DEFAULTS[key]).map(id => [id, value?.[id] === true]));
      continue;
    }
    if (key === "blockedKeywords" || key === "hiddenKeywords") {
      out[key] = Array.isArray(value) ? value.map((item) => String(item || "").normalize("NFKC").trim()).filter(Boolean) : [];
      continue;
    }
    if (key === "keywordBlockTargets" || key === "keywordHideTargets") {
      const defaults = KEYWORD_SYNC_DEFAULTS[key];
      out[key] = {
        ...defaults,
        ...(value && typeof value === "object" && !Array.isArray(value) ? value : {})
      };
      continue;
    }
    out[key] = !!value;
  }
  return out;
}

async function writeKeywordHotCache(patch = {}) {
  const safePatch = normalizeKeywordSettingsPatch(patch);
  if (!Object.keys(safePatch).length) return;

  const job = keywordHotCacheWriteQueue.then(async () => {
    const stored = await chrome.storage.local.get({ [KEYWORD_HOT_CACHE_KEY]: null });
    const current = stored?.[KEYWORD_HOT_CACHE_KEY];
    const currentData = current?.version === KEYWORD_HOT_CACHE_VERSION && current?.data && typeof current.data === "object"
      ? current.data
      : {};
    const data = { ...KEYWORD_SYNC_DEFAULTS, ...currentData, ...safePatch };
    if (safePatch.keywordBlockTargets) {
      data.keywordBlockTargets = { ...KEYWORD_SYNC_DEFAULTS.keywordBlockTargets, ...(currentData.keywordBlockTargets || {}), ...safePatch.keywordBlockTargets };
    }
    if (safePatch.keywordHideTargets) {
      data.keywordHideTargets = { ...KEYWORD_SYNC_DEFAULTS.keywordHideTargets, ...(currentData.keywordHideTargets || {}), ...safePatch.keywordHideTargets };
    }
    await chrome.storage.local.set({
      [KEYWORD_HOT_CACHE_KEY]: {
        version: KEYWORD_HOT_CACHE_VERSION,
        updatedAt: Date.now(),
        data
      }
    });
  });
  keywordHotCacheWriteQueue = job.catch(() => {});
  return job;
}

async function seedKeywordHotCache() {
  try {
    const conf = await chrome.storage.sync.get(KEYWORD_SYNC_DEFAULTS);
    await writeKeywordHotCache(conf);
  } catch (_) {}
}

function normalizeDcbestFilterHotPatch(patch = {}) {
  const out = {};
  for (const [key, value] of Object.entries(patch && typeof patch === "object" ? patch : {})) {
    if (!DCBEST_FILTER_SYNC_KEYS.has(key)) continue;
    if (key === "dcbestBlockedIds" || key === "dcbestFilterEnabled") {
      Object.assign(out, DCBDcbestSettings.normalizePatch({ [key]: value }));
      continue;
    }
    if (key === "blockedIds") {
      out.blockedIds = Array.isArray(value)
        ? value.map((item) => String(item || "").trim()).filter(Boolean)
        : [];
      continue;
    }
    if (key === "galleryBlockEnabled") {
      out.galleryBlockEnabled = typeof value === "boolean" ? value : null;
      continue;
    }
    out.enabled = !!value;
  }
  return out;
}

async function writeDcbestFilterHotCache(patch = {}) {
  const safePatch = normalizeDcbestFilterHotPatch(patch);
  if (!Object.keys(safePatch).length) return;

  const job = dcbestFilterHotCacheWriteQueue.then(async () => {
    const stored = await chrome.storage.local.get({ [DCBEST_FILTER_HOT_CACHE_KEY]: null });
    const current = stored?.[DCBEST_FILTER_HOT_CACHE_KEY];
    const currentData = current?.version === DCBEST_FILTER_HOT_CACHE_VERSION
      && current?.data && typeof current.data === "object"
      ? current.data
      : {};
    const data = { ...DCBEST_FILTER_SYNC_DEFAULTS, ...currentData, ...safePatch };
    await chrome.storage.local.set({
      [DCBEST_FILTER_HOT_CACHE_KEY]: {
        version: DCBEST_FILTER_HOT_CACHE_VERSION,
        updatedAt: Date.now(),
        data
      }
    });
  });
  dcbestFilterHotCacheWriteQueue = job.catch(() => {});
  return job;
}

async function seedDcbestFilterHotCache() {
  try {
    const conf = await chrome.storage.sync.get(DCBEST_FILTER_SYNC_DEFAULTS);
    await writeDcbestFilterHotCache(conf);
  } catch (_) {}
}

async function seedCriticalFilterHotCache() {
  const job = criticalFilterHotCacheWriteQueue.then(async () => {
    const [sync, tokens] = await Promise.all([
      chrome.storage.sync.get(CRITICAL_FILTER_SYNC_DEFAULTS),
      globalThis.DCBUserBlockStore?.getAllTokensReadOnly?.() || Promise.resolve([])
    ]);

    await chrome.storage.local.set({
      [CRITICAL_FILTER_HOT_CACHE_KEY]: {
        version: CRITICAL_FILTER_HOT_CACHE_VERSION,
        updatedAt: Date.now(),
        data: {
          sync: {
            userBlockEnabled: sync.userBlockEnabled !== false,
            noticeBlockEnabled: sync.noticeBlockEnabled !== false,
            hideForeignIpEnabled: sync.hideForeignIpEnabled === true,
            showMemberIpInfo: sync.showMemberIpInfo !== false
          },
          tokens: Array.isArray(tokens) ? tokens : []
        }
      }
    });
  });
  criticalFilterHotCacheWriteQueue = job.catch(() => {});
  return job;
}

function scheduleCriticalFilterHotCacheSeed(delay = 25) {
  if (criticalFilterHotCacheTimer) clearTimeout(criticalFilterHotCacheTimer);
  criticalFilterHotCacheTimer = setTimeout(() => {
    criticalFilterHotCacheTimer = null;
    void seedCriticalFilterHotCache();
  }, Math.max(0, Number(delay) || 0));
}

function queueKeywordSettingsPatch(patch = {}) {
  if (settingsTransactionsPending) return settingsMutationQueue.then(() => queueKeywordSettingsPatch(patch));
  const safePatch = normalizeKeywordSettingsPatch(patch);
  const job = keywordSettingsWriteQueue.then(async () => {
    await globalThis.DCBUserBlockStore?.recoverRecordsImport?.();
    if (!Object.keys(safePatch).length) return { ok: true };
    const categoryKeys = ["keywordBlockCategories", "keywordHideCategories"].filter(key => key in safePatch);
    if (categoryKeys.length) {
      // Each UI sends only the clicked flag. Merge with sync inside the shared
      // write queue so interleaved popup/options edits preserve sibling flags.
      const stored = await chrome.storage.sync.get(categoryKeys);
      for (const key of categoryKeys) {
        const merged = { ...stored[key], ...patch[key] };
        safePatch[key] = normalizeKeywordSettingsPatch({ [key]: merged })[key];
      }
      await chrome.storage.sync.set(safePatch);
      await writeKeywordHotCache(safePatch);
      return { ok: true };
    }
    // local hot cache를 먼저 갱신해 다음 navigation의 초기 필터가 sync wake-up을 기다리지 않는다.
    await writeKeywordHotCache(safePatch);
    await chrome.storage.sync.set(safePatch);
    return { ok: true };
  });
  keywordSettingsWriteQueue = job.catch(() => {});
  return job;
}
const DCCON_BLOCK_CONTEXT_MENU_ID = "dcb-dccon-block-context";
const DCCON_BLOCK_ITEM_MENU_ID = "dcb-dccon-block-item";
const DCCON_BLOCK_GROUP_MENU_ID = "dcb-dccon-block-group";
const IMAGE_BLOCK_CONFIG_KEY = "dcbImageBlockConfig";
const LOW_ACTIVITY_RULE_KEY = "dcbImageAccountRules";
const DEFAULT_OFF_MIGRATION_KEY = "dcbDefaultOffMigration742";
const ACCOUNT_SAFETY_MIGRATION_KEY = "dcbAccountSafetyMigration739";
const ACCOUNT_SIGNAL_GUARD_KEY = "dcbAccountRequestGuardV1";
const ACCOUNT_SIGNAL_ENDPOINT = "https://gall.dcinside.com/api/gallog_user_layer/gallog_content_reple/";
const ACCOUNT_SIGNAL_MIN_INTERVAL_MS = 3_000;
const ACCOUNT_SIGNAL_WINDOW_MS = 10 * 60 * 1000;
const ACCOUNT_SIGNAL_WINDOW_LIMIT = 12;
const ACCOUNT_SIGNAL_TIMEOUT_MS = 8_000;
const ACCOUNT_SIGNAL_COOLDOWN_MS = 60 * 60 * 1000;
const AUTO_REFRESH_GUARD_KEY = "dcbAutoRefreshLastRequestAt";
const AUTO_REFRESH_MIN_INTERVAL_MS = 10_000;
const DCB_FETCH_TIMEOUT_MS = 12_000;
const BLOCK_STATS_TOTAL_KEY = "dcbBlockStatsTotal";
const BLOCK_STATS_HISTORY_KEY = "dcbBlockStatsHistory";
const BLOCK_STATS_ARCHIVE_KEY = "dcbBlockStatsArchive";
const UPDATE_NOTICE_KEY = "dcbUpdateNotice";
const UPDATE_NOTICE_SEEN_VERSION_KEY = "dcbUpdateNoticeSeenVersion";
const GITHUB_VERSION_CACHE_KEY = "dcbGithubPublishedVersion";
const GITHUB_RELEASE_ERROR_KEY = "dcbGithubReleaseLastErrorAt";
const GITHUB_RELEASE_API = "https://api.github.com/repos/diligencefrozen/DCinside-Gallery-Blocker/releases/latest";
const GITHUB_RELEASES_URL = "https://github.com/diligencefrozen/DCinside-Gallery-Blocker/releases";
const GITHUB_VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const GITHUB_PENDING_RETRY_MS = 10 * 60 * 1000;
const GITHUB_RELEASE_ALARM = "dcbGithubReleaseCheck";
const BLOCK_STATS_SESSION_PREFIX = "dcbBlockStatsPage:";
const BLOCK_STATS_CHECKPOINT_PREFIX = "dcbBlockStatsCheckpoint:";
const IMAGE_BYTES_TIMEOUT_MS = 12_000;
const IMAGE_BYTES_MAX_SIZE = 25 * 1024 * 1024;
const IMAGE_BYTES_MAX_CONCURRENCY = 2;
const IMAGE_BLOCK_INSTALL_DEFAULT = Object.freeze({
  enabled: false,
  hideMemberImages: true,
  hideGuestImages: true
});
const LOW_ACTIVITY_INSTALL_DEFAULT = DCBSettingsSchema.defaults.dcbImageAccountRules;

/* ───── 유틸 ───── */
function norm(v) {
  return String(v || "").trim().toLowerCase();
}

function normalizePublishedVersion(value) {
  return globalThis.DCBReleaseVersion.normalize(value);
}

function comparePublishedVersions(a, b) {
  return globalThis.DCBReleaseVersion.compare(a, b);
}

async function fetchGithubJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      credentials: "omit",
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`GitHub ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function normalizeGithubVersionCache(value) {
  if (!value || typeof value !== "object") return null;
  const version = normalizePublishedVersion(value.version);
  if (!version) return null;
  return {
    version,
    source: "release",
    checkedAt: Number(value.checkedAt) || 0,
    lastErrorAt: Number(value.lastErrorAt) || 0,
    releaseUrl: /^https:\/\/github\.com\/diligencefrozen\/DCinside-Gallery-Blocker\/releases\//.test(String(value.releaseUrl || ""))
      ? String(value.releaseUrl)
      : GITHUB_RELEASES_URL
  };
}

async function fetchGithubPublishedVersion({ maxAgeMs = GITHUB_VERSION_CACHE_TTL_MS, force = false } = {}) {
  let cached = null;
  try {
    const stored = await chrome.storage.local.get({ [GITHUB_VERSION_CACHE_KEY]: null });
    cached = normalizeGithubVersionCache(stored[GITHUB_VERSION_CACHE_KEY]);
  } catch (_) {}

  if (!force && cached && Date.now() - cached.checkedAt < maxAgeMs) return cached;

  try {
    const release = await fetchGithubJson(GITHUB_RELEASE_API);
    const version = !release?.draft && !release?.prerelease
      ? normalizePublishedVersion(release?.tag_name || release?.name)
      : "";
    if (!version) throw new Error("GitHub latest release is not a public numeric release");
    const next = {
      version,
      source: "release",
      checkedAt: Date.now(),
      lastErrorAt: 0,
      releaseUrl: String(release?.html_url || GITHUB_RELEASES_URL)
    };
    try {
      await chrome.storage.local.set({ [GITHUB_VERSION_CACHE_KEY]: next });
      await chrome.storage.local.remove(GITHUB_RELEASE_ERROR_KEY);
    } catch (_) {}
    return next;
  } catch (error) {
    const lastErrorAt = Date.now();
    if (cached) {
      cached.lastErrorAt = lastErrorAt;
      try { await chrome.storage.local.set({ [GITHUB_VERSION_CACHE_KEY]: cached }); } catch (_) {}
    }
    try { await chrome.storage.local.set({ [GITHUB_RELEASE_ERROR_KEY]: lastErrorAt }); } catch (_) {}
    throw error;
  }
}

async function resolveUpdateReleaseStatus() {
  const stored = await chrome.storage.local.get({
    [UPDATE_NOTICE_KEY]: null,
    [UPDATE_NOTICE_SEEN_VERSION_KEY]: "",
    [GITHUB_VERSION_CACHE_KEY]: null,
    [GITHUB_RELEASE_ERROR_KEY]: 0
  }).catch(() => ({}));
  const pending = stored[UPDATE_NOTICE_KEY] && typeof stored[UPDATE_NOTICE_KEY] === "object"
    ? stored[UPDATE_NOTICE_KEY]
    : null;
  const cached = normalizeGithubVersionCache(stored[GITHUB_VERSION_CACHE_KEY]);
  const installedVersion = normalizePublishedVersion(chrome.runtime.getManifest().version);

  let published = cached;
  const cacheAge = published ? Date.now() - published.checkedAt : Infinity;
  const needsPendingRefresh = !!pending && (!published || published.version !== installedVersion)
    && cacheAge >= GITHUB_PENDING_RETRY_MS;
  if (!published || cacheAge >= GITHUB_VERSION_CACHE_TTL_MS || needsPendingRefresh) {
    published = await fetchGithubPublishedVersion({
      force: !published || needsPendingRefresh,
      maxAgeMs: pending ? GITHUB_PENDING_RETRY_MS : GITHUB_VERSION_CACHE_TTL_MS
    }).catch(() => published);
  }

  const publishedVersion = normalizePublishedVersion(published?.version);
  const updateAvailable = !!installedVersion && !!publishedVersion
    && comparePublishedVersions(publishedVersion, installedVersion) > 0;
  const baseStatus = {
    installedVersion,
    publishedVersion,
    updateAvailable,
    source: published?.source || "",
    checkedAt: Number(published?.checkedAt) || 0,
    lastErrorAt: Number(stored[GITHUB_RELEASE_ERROR_KEY] || published?.lastErrorAt) || 0,
    releaseUrl: published?.releaseUrl || GITHUB_RELEASES_URL
  };

  // GitHub의 최신 공개 버전이 설치본보다 높다면, 설치된 실제 버전은 그대로 표시하고
  // 별도의 지속 안내로 업데이트 필요 상태를 알린다.
  if (updateAvailable) {
    // 예전 업데이트 완료 알림이 남아 있어도, 더 최신 릴리스가 확인되면 구버전 안내가 우선한다.
    chrome.storage.local.remove(UPDATE_NOTICE_KEY).catch(() => {});
    return {
      ...baseStatus,
      updateNotice: {
        kind: "outdated",
        installedVersion,
        version: publishedVersion,
        releaseUrl: published?.releaseUrl || GITHUB_RELEASES_URL
      }
    };
  }

  // 업데이트 직후 알림은 GitHub의 공개 버전과 현재 설치 버전이 일치할 때만 한 번 표시한다.
  if (!pending || !publishedVersion || publishedVersion !== installedVersion) {
    return { ...baseStatus, updateNotice: null };
  }

  const seenVersion = normalizePublishedVersion(stored[UPDATE_NOTICE_SEEN_VERSION_KEY]);
  if (seenVersion === publishedVersion) {
    chrome.storage.local.remove(UPDATE_NOTICE_KEY).catch(() => {});
    return { ...baseStatus, updateNotice: null };
  }

  return {
    ...baseStatus,
    updateNotice: {
      kind: "updated",
      version: installedVersion,
      previousVersion: String(pending.previousVersion || ""),
      updatedAt: Number(pending.updatedAt) || Date.now()
    }
  };
}

function escapeRegex(v) {
  return String(v || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/*
  사용자가 차단 갤러리를 추가할 때 아래 둘 다 허용한다.

  1) 갤러리 ID:
     asdf12

  2) 갤러리 URL:
     https://gall.dcinside.com/mgallery/board/lists?id=asdf12
     https://gall.dcinside.com/board/view/?id=dcbest&no=123
*/
function extractGalleryId(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";

  try {
    const url = new URL(raw);

    if (!url.hostname.endsWith("dcinside.com")) {
      return norm(raw);
    }

    const id = url.searchParams.get("id");
    if (id) return norm(id);

    const pathMatch = url.pathname.match(/^\/(?:mgallery|mini|person)\/([^/?#]+)/i);
    if (pathMatch?.[1]) return norm(pathMatch[1]);

    return "";
  } catch {
    return norm(raw)
      .replace(/^id=/i, "")
      .split(/[?#&\s]/)[0]
      .trim();
  }
}

function normalizeGalleryIds(values) {
  const arr = Array.isArray(values) ? values : [];

  return Array.from(
    new Set(
      arr
        .map(extractGalleryId)
        .filter(Boolean)
    )
  );
}

function getBuiltinBlockedGalleryIds(builtinDcbestBlockEnabled = true) {
  return builtinDcbestBlockEnabled === false ? [] : [BUILTIN_DCBEST_ID];
}

function getAllBlockedGalleryIds(blockedIds = [], builtinDcbestBlockEnabled = true) {
  return Array.from(
    new Set([
      ...getBuiltinBlockedGalleryIds(builtinDcbestBlockEnabled)
        .map(extractGalleryId)
        .filter(Boolean),
      ...normalizeGalleryIds(blockedIds)
    ])
  );
}

function getOurRuleIds(rules) {
  return rules
    .map((r) => r.id)
    .filter((id) => id >= RULE_NS && id < RULE_NS + RULE_MAX_OFFSET);
}

function normalizeUserBlockToken(token) {
  const clean = String(token || "")
    .trim()
    .replace(/^uid\s*[:=]\s*/i, "")
    .replace(/^ip\s*[:=]\s*/i, "")
    .replace(/^\(|\)$/g, "")
    .trim();

  if (!clean) return "";

  const ip = normalizeUserBlockIpPrefix(clean);
  if (ip && isUserBlockIpLike(clean)) return ip;

  return clean;
}

function normalizeUserBlockIpPrefix(token) {
  const m = String(token || "")
    .trim()
    .match(/\b(\d{1,3}\.\d{1,3})(?:\.\d{1,3}){0,2}\b/);
  return m ? m[1] : "";
}

function isUserBlockIpLike(token) {
  return /^\d{1,3}(?:\.\d{1,3}){1,3}$/.test(String(token || "").trim());
}

function userBlockTokenKey(token) {
  return normalizeUserBlockToken(token).toLowerCase();
}

function normalizeUserBlockList(values) {
  const out = [];
  const seen = new Set();

  (Array.isArray(values) ? values : []).forEach((value) => {
    const clean = normalizeUserBlockToken(value);
    const key = userBlockTokenKey(clean);
    if (!clean || seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  });

  return out;
}

async function normalizeStoredUserBlockList() {
  try {
    if (!globalThis.DCBUserBlockStore) return;
    await globalThis.DCBUserBlockStore.migrateLegacyToBuckets();
  } catch (_) {
    // storage 정리는 보조 기능이므로 실패해도 핵심 차단 흐름은 유지한다.
  }
}
const actionBadgeTimers = new Map();
const pageBlockStats = new Map();
const pageBlockTokens = new Map();
let blockStatsMutationQueue = Promise.resolve();

function queueBlockStatsMutation(work) {
  const job = blockStatsMutationQueue.then(work, work);
  blockStatsMutationQueue = job.catch(() => {});
  return job;
}

function emptyBlockStats() {
  return { total: 0, byCategory: {} };
}

function normalizeBlockStatsHistory(value) {
  return globalThis.DCBBlockStatsHistory.normalize(value);
}

async function seedBlockStatsArchive() {
  const stored = await chrome.storage.local.get([BLOCK_STATS_ARCHIVE_KEY, BLOCK_STATS_HISTORY_KEY]);
  if (stored[BLOCK_STATS_ARCHIVE_KEY] || !stored[BLOCK_STATS_HISTORY_KEY]?.days) return;
  const archive = globalThis.DCBBlockStatsHistory.archive(null, stored[BLOCK_STATS_HISTORY_KEY]);
  await chrome.storage.local.set({ [BLOCK_STATS_ARCHIVE_KEY]: archive });
}

function addBlockStatsHistory(value, archive, counts) {
  // 누적 통계와 같은 입력 제한을 적용해야 그래프 합계도 항상 누적 증가량과 일치한다.
  const increment = mergeBlockStats(emptyBlockStats(), counts).total;
  const now = Date.now();
  return {
    recent: globalThis.DCBBlockStatsHistory.add(value, increment, { now }),
    archive: globalThis.DCBBlockStatsHistory.archive(archive, value, increment, now)
  };
}

function normalizeBlockStats(value) {
  const source = value && typeof value === "object" ? value : {};
  const byCategory = {};
  Object.entries(source.byCategory && typeof source.byCategory === "object" ? source.byCategory : {}).forEach(([key, count]) => {
    const safe = Math.max(0, Number.parseInt(count, 10) || 0);
    if (safe) byCategory[String(key).slice(0, 40)] = safe;
  });
  const total = Object.values(byCategory).reduce((sum, count) => sum + count, 0);
  return { total, byCategory };
}

function mergeBlockStats(base, counts) {
  const next = normalizeBlockStats(base);
  Object.entries(counts && typeof counts === "object" ? counts : {}).forEach(([key, value]) => {
    const category = String(key || "other").trim().slice(0, 40) || "other";
    const count = Math.max(0, Math.min(10_000, Number.parseInt(value, 10) || 0));
    if (!count) return;
    next.byCategory[category] = (next.byCategory[category] || 0) + count;
  });
  next.total = Object.values(next.byCategory).reduce((sum, count) => sum + count, 0);
  return next;
}

function blockStatsSessionKey(tabId) {
  return `${BLOCK_STATS_SESSION_PREFIX}${tabId}`;
}

function blockStatsCheckpointKey(tabId) {
  return `${BLOCK_STATS_CHECKPOINT_PREFIX}${tabId}`;
}

function badgeTextForCount(total) {
  const count = Math.max(0, Number.parseInt(total, 10) || 0);
  if (!count) return "";
  if (count > 9999) return "9k+";
  if (count > 999) return "999+";
  return String(count);
}

let releaseUpdateBadgeActive = false;

async function paintReleaseBadge(tabId) {
  const target = Number.isInteger(tabId) ? { tabId } : {};
  await chrome.action.setBadgeText({ ...target, text: "UP" }).catch(() => {});
  await chrome.action.setBadgeBackgroundColor({ ...target, color: "#d97706" }).catch(() => {});
  try { await chrome.action.setBadgeTextColor?.({ ...target, color: "#ffffff" }); } catch (_) {}
}

async function applyReleaseUpdateBadge(updateAvailable) {
  releaseUpdateBadgeActive = updateAvailable === true;
  const tabs = await chrome.tabs.query({}).catch(() => []);
  if (releaseUpdateBadgeActive) {
    await paintReleaseBadge();
    await Promise.all(tabs.map((tab) => paintReleaseBadge(tab.id)));
    return;
  }
  await chrome.action.setBadgeText({ text: "" }).catch(() => {});
  await Promise.all(tabs.map((tab) => setCountBadge(tab.id)));
}

async function refreshReleaseStatusAndBadge(options = {}) {
  if (options.force) await fetchGithubPublishedVersion({ force: true }).catch(() => null);
  const status = await resolveUpdateReleaseStatus();
  await applyReleaseUpdateBadge(status?.updateAvailable);
  return status;
}

async function setCountBadge(tabId, stats = null) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  if (releaseUpdateBadgeActive) {
    await paintReleaseBadge(tabId);
    return;
  }
  let current = stats || pageBlockStats.get(tabId);
  if (!current) {
    try {
      const pageKey = blockStatsSessionKey(tabId);
      const checkpointKey = blockStatsCheckpointKey(tabId);
      const [sessionStored, localStored] = await Promise.all([
        chrome.storage.session.get(pageKey).catch(() => ({})),
        chrome.storage.local.get({ [checkpointKey]: null }).catch(() => ({}))
      ]);
      const checkpoint = localStored[checkpointKey];
      const stored = normalizePageId(checkpoint?.pageId) ? checkpoint : sessionStored[pageKey];
      current = normalizeBlockStats(stored);
      pageBlockStats.set(tabId, current);
    } catch (_) {
      current = emptyBlockStats();
    }
  }
  const text = badgeTextForCount(current.total);

  // 숫자 자체가 핵심이다. 배지 색상 API 하나가 실패해도 숫자 표시까지 건너뛰지 않는다.
  try {
    await chrome.action.setBadgeText({ tabId, text });
  } catch (_) {
    return;
  }
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#4f7cff" });
  } catch (_) {}
  try {
    await chrome.action.setBadgeTextColor?.({ tabId, color: "#ffffff" });
  } catch (_) {}
}

function broadcastBlockStats(tabId, page, cumulative = null, history = null) {
  try {
    chrome.runtime.sendMessage({
      type: "dcb.stats.updated",
      tabId,
      page: normalizeBlockStats(page),
      cumulative: cumulative ? normalizeBlockStats(cumulative) : null,
      history: history ? normalizeBlockStatsHistory(history) : null
    }, () => void chrome.runtime.lastError);
  } catch (_) {}
}

function showActionBadge(tabId, text) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  const previousTimer = actionBadgeTimers.get(tabId);
  if (previousTimer) clearTimeout(previousTimer);

  try {
    chrome.action.setBadgeText({ tabId, text: String(text || "") });
  } catch (_) {}

  const timer = setTimeout(() => {
    actionBadgeTimers.delete(tabId);
    void setCountBadge(tabId);
  }, 1100);
  actionBadgeTimers.set(tabId, timer);
}

function normalizePageId(value) {
  return String(value || "").trim().slice(0, 120);
}

function statsSenderPageId(sender, fallback = "") {
  // 콘텐츠 통계 모듈이 만든 PAGE_ID를 pageStart/sync/live 경로에서 일관되게 사용한다.
  // 브라우저별 documentId 구현 차이가 통계 문서를 갈라놓지 않도록 fallback을 우선한다.
  return normalizePageId(fallback || sender?.documentId);
}

function statsSenderIsActive(sender) {
  const lifecycle = String(sender?.documentLifecycle || "").trim().toLowerCase();
  return !lifecycle || lifecycle === "active";
}

function statsSessionValue(pageId, stats) {
  const normalized = normalizeBlockStats(stats);
  return { pageId: normalizePageId(pageId), total: normalized.total, byCategory: normalized.byCategory };
}

async function resetPageBlockStats(tabId, pageId = "") {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  const token = normalizePageId(pageId);
  const pageKey = blockStatsSessionKey(tabId);
  const checkpointKey = blockStatsCheckpointKey(tabId);

  // 동일 문서에서 pageStart가 재전송되더라도 이미 센 값을 지우지 않는다.
  if (token) {
    const memoryToken = normalizePageId(pageBlockTokens.get(tabId));
    const [sessionStored, localStored] = await Promise.all([
      chrome.storage.session.get(pageKey).catch(() => ({})),
      // 로컬 읽기 실패를 "체크포인트 없음"으로 취급하면 이미 반영한 델타를 다시 더할 수 있다.
      chrome.storage.local.get({ [checkpointKey]: null })
    ]);
    const durableValue = localStored[checkpointKey];
    const durableToken = normalizePageId(durableValue?.pageId);
    const sessionValue = sessionStored[pageKey];
    const sessionToken = normalizePageId(sessionValue?.pageId);
    const storedValue = durableToken ? durableValue : sessionValue;
    const storedToken = durableToken || sessionToken;

    if (storedToken === token || memoryToken === token) {
      const current = storedToken === token
        ? normalizeBlockStats(storedValue)
        : normalizeBlockStats(pageBlockStats.get(tabId));
      // 기존 session 체크포인트를 처음 마이그레이션하는 경우에도 다음 성공 응답 전에 내구화한다.
      if (durableToken !== token) {
        await chrome.storage.local.set({ [checkpointKey]: statsSessionValue(token, current) });
      }
      pageBlockTokens.set(tabId, token);
      pageBlockStats.set(tabId, current);
      await chrome.storage.session.set({ [pageKey]: statsSessionValue(token, current) }).catch(() => {});
      await setCountBadge(tabId, current);
      return { page: current, reused: true };
    }
  }

  const empty = emptyBlockStats();
  // 새 문서의 0 기준점도 먼저 내구화해야 이전 문서의 늦은 재전송과 구분할 수 있다.
  if (token) await chrome.storage.local.set({ [checkpointKey]: statsSessionValue(token, empty) });
  else await chrome.storage.local.remove(checkpointKey);

  pageBlockStats.set(tabId, empty);
  if (token) pageBlockTokens.set(tabId, token);
  else pageBlockTokens.delete(tabId);
  try {
    if (token) await chrome.storage.session.set({ [pageKey]: statsSessionValue(token, empty) });
    else await chrome.storage.session.remove(pageKey);
  } catch (_) {}
  await setCountBadge(tabId, empty);
  broadcastBlockStats(tabId, empty);
  return { page: empty, reused: false };
}

async function readBlockStatsState(tabId) {
  const pageKey = blockStatsSessionKey(tabId);
  const checkpointKey = blockStatsCheckpointKey(tabId);
  const [pageStored, totalStored] = await Promise.all([
    chrome.storage.session.get(pageKey).catch(() => ({})),
    // 누적 저장소 읽기가 실패하면 mutation 전체를 실패시켜 producer의 절대 스냅샷 재시도를 유도한다.
    chrome.storage.local.get({
      [BLOCK_STATS_TOTAL_KEY]: emptyBlockStats(),
      [BLOCK_STATS_HISTORY_KEY]: null,
      [BLOCK_STATS_ARCHIVE_KEY]: null,
      [checkpointKey]: null
    })
  ]);
  const durablePage = totalStored[checkpointKey];
  return {
    pageKey,
    checkpointKey,
    storedPage: normalizePageId(durablePage?.pageId) ? durablePage : pageStored[pageKey],
    cumulative: normalizeBlockStats(totalStored[BLOCK_STATS_TOTAL_KEY]),
    history: totalStored[BLOCK_STATS_HISTORY_KEY],
    archive: totalStored[BLOCK_STATS_ARCHIVE_KEY]
  };
}

function resolveBlockStatsBase(tabId, storedPage, token, senderIsActive = true) {
  const storedToken = normalizePageId(storedPage?.pageId);
  const memoryToken = normalizePageId(pageBlockTokens.get(tabId));
  const currentToken = storedToken || memoryToken;

  if (currentToken && currentToken !== token) {
    if (!senderIsActive) return { ignored: true, page: emptyBlockStats() };
    // pageStart가 유실되어도 새 활성 문서의 첫 집계를 그대로 받아들인다.
    return { ignored: false, page: emptyBlockStats(), newDocument: true };
  }

  const page = storedToken === token
    ? normalizeBlockStats(storedPage)
    : (pageBlockStats.get(tabId) || emptyBlockStats());
  return { ignored: false, page, newDocument: !currentToken };
}

async function persistBlockStats(tabId, token, pageKey, checkpointKey, page, cumulative, {recent: history, archive}) {
  const checkpoint = statsSessionValue(token, page);

  // 누적/일별 합계와 이 델타를 계산한 페이지 기준점을 한 저장 작업으로 커밋한다.
  // 연간 보관 기록과 월별 집계도 동일한 델타로 함께 저장한다.
  // 실패를 삼키지 않아 producer가 같은 절대 스냅샷을 재전송하게 하고, 성공 후 재전송은
  // 함께 저장된 체크포인트가 중복 델타를 제거한다.
  await chrome.storage.local.set({
    [BLOCK_STATS_TOTAL_KEY]: cumulative,
    [BLOCK_STATS_HISTORY_KEY]: history,
    [BLOCK_STATS_ARCHIVE_KEY]: archive,
    [checkpointKey]: checkpoint
  });

  pageBlockTokens.set(tabId, token);
  pageBlockStats.set(tabId, page);
  const sessionWrite = chrome.storage.session.set({ [pageKey]: checkpoint }).catch(() => {});
  await setCountBadge(tabId, page);
  broadcastBlockStats(tabId, page, cumulative, history);
  await sessionWrite;
  return { page, cumulative, history };
}

async function addBlockStats(tabId, counts, pageId = "", senderIsActive = true) {
  if (!Number.isInteger(tabId) || tabId < 0) return null;
  const token = normalizePageId(pageId);
  if (!token) return null;

  const {
    pageKey,
    checkpointKey,
    storedPage,
    cumulative: currentCumulative,
    history: currentHistory, archive
  } = await readBlockStatsState(tabId);
  const base = resolveBlockStatsBase(tabId, storedPage, token, senderIsActive);
  if (base.ignored) return { ignored: true };

  const page = mergeBlockStats(base.page, counts);
  const cumulative = mergeBlockStats(currentCumulative, counts);
  const history = addBlockStatsHistory(currentHistory, archive, counts);
  return persistBlockStats(tabId, token, pageKey, checkpointKey, page, cumulative, history);
}

async function syncBlockStats(tabId, absoluteStats, pageId = "", senderIsActive = true) {
  if (!Number.isInteger(tabId) || tabId < 0) return null;
  const token = normalizePageId(pageId);
  if (!token) return null;

  const incoming = normalizeBlockStats(absoluteStats);
  const {
    pageKey,
    checkpointKey,
    storedPage,
    cumulative: currentCumulative,
    history: currentHistory, archive
  } = await readBlockStatsState(tabId);
  const base = resolveBlockStatsBase(tabId, storedPage, token, senderIsActive);
  if (base.ignored) return { ignored: true };

  const page = normalizeBlockStats(base.page);
  const delta = {};
  Object.entries(incoming.byCategory).forEach(([category, count]) => {
    const previous = Math.max(0, Number.parseInt(page.byCategory[category], 10) || 0);
    if (count > previous) delta[category] = count - previous;
    if (count > previous) page.byCategory[category] = count;
  });
  page.total = Object.values(page.byCategory).reduce((sum, count) => sum + count, 0);

  const cumulative = mergeBlockStats(currentCumulative, delta);
  const history = addBlockStatsHistory(currentHistory, archive, delta);
  return persistBlockStats(tabId, token, pageKey, checkpointKey, page, cumulative, history);
}

function requestLiveBlockStats(tabId, { timeoutMs = 1200, reconcile = true } = {}) {
  if (!Number.isInteger(tabId) || tabId < 0 || !chrome.tabs?.sendMessage) return Promise.resolve(null);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), Math.max(200, Number(timeoutMs) || 1200));

    try {
      chrome.tabs.sendMessage(
        tabId,
        { type: "dcb.stats.snapshot", reconcile },
        { frameId: 0 },
        (response) => {
          if (chrome.runtime.lastError || !response?.ok) {
            finish(null);
            return;
          }
          const pageId = normalizePageId(response.pageId);
          if (!pageId) {
            finish(null);
            return;
          }
          finish({ pageId, page: normalizeBlockStats(response.page) });
        }
      );
    } catch (_) {
      finish(null);
    }
  });
}

async function reconcileLiveBlockStats(tabId, { reconcile = true } = {}) {
  const live = await requestLiveBlockStats(tabId, { reconcile });
  if (!live) return null;
  // 탭 완료/활성화 이벤트도 메시지 기반 집계와 같은 큐를 사용해야
  // 여러 탭의 누적/일별 증가량이 서로의 storage 값을 덮어쓰지 않는다.
  return queueBlockStatsMutation(() => syncBlockStats(tabId, live.page, live.pageId, true));
}

function isStatsSupportedUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return /(^|\.)dcinside\.(?:com|co\.kr)$/i.test(url.hostname);
  } catch (_) {
    return false;
  }
}

/* 우클릭 메뉴 재구성 */
function updateUserBlockToggleContextMenu(checked) {
  try {
    const update = chrome.contextMenus?.update?.(
      USER_BLOCK_TOGGLE_CONTEXT_MENU_ID,
      { checked: checked !== false }
    );
    if (update && typeof update.catch === "function") update.catch(() => {});
  } catch (_) {}
}

function refreshUserBlockToggleContextMenu() {
  try {
    return chrome.storage.sync.get({ userBlockEnabled: true })
      .then((sync) => updateUserBlockToggleContextMenu(sync?.userBlockEnabled !== false))
      .catch(() => {});
  } catch (_) {
    return Promise.resolve();
  }
}

let userBlockToggleWriteQueue = Promise.resolve();
function persistUserBlockToggleFromContextMenu(enabled) {
  userBlockToggleWriteQueue = userBlockToggleWriteQueue
    .catch(() => {})
    .then(async () => {
      try {
        await chrome.storage.sync.set({ userBlockEnabled: enabled === true });
      } catch (_) {
        await refreshUserBlockToggleContextMenu();
        return;
      }
      await refreshUserBlockToggleContextMenu();
    });
  return userBlockToggleWriteQueue;
}

function resetContextMenus() {
  try {
    if (!chrome.contextMenus?.removeAll) return;

    const rebuild = (userBlockEnabled) => {
      chrome.contextMenus.removeAll(() => {
        void chrome.runtime.lastError;

        try {
          chrome.contextMenus.create({
            id: AREA_PICKER_MENU_ID,
            title: "🧹 이 영역 숨기기",
            contexts: ["all"],
            documentUrlPatterns: [
              "*://gall.dcinside.com/*",
              "*://www.dcinside.com/*",
              "*://search.dcinside.com/*"
            ]
          }, () => void chrome.runtime.lastError);

          chrome.contextMenus.create({
            id: USER_BLOCK_TOGGLE_CONTEXT_MENU_ID,
            title: "사용자 차단 활성화",
            type: "checkbox",
            checked: userBlockEnabled,
            contexts: ["all"],
            documentUrlPatterns: [
              "*://gall.dcinside.com/*"
            ]
          }, () => void chrome.runtime.lastError);

          chrome.contextMenus.create({
            id: USER_BLOCK_CONTEXT_MENU_ID,
            title: "🚫 이 사용자 차단/해제",
            contexts: ["all"],
            documentUrlPatterns: [
              "*://gall.dcinside.com/*"
            ]
          }, () => void chrome.runtime.lastError);

          chrome.contextMenus.create({
            id: USER_MEMO_CONTEXT_MENU_ID,
            title: "📝 이 사용자 메모하기",
            contexts: ["all"],
            documentUrlPatterns: [
              "*://gall.dcinside.com/*"
            ]
          }, () => void chrome.runtime.lastError);

          chrome.contextMenus.create({
            id: DCCON_BLOCK_CONTEXT_MENU_ID,
            title: "🧩 디시콘 차단",
            contexts: ["page", "image", "video"],
            documentUrlPatterns: [
              "*://gall.dcinside.com/*"
            ]
          }, () => void chrome.runtime.lastError);

          chrome.contextMenus.create({
            id: DCCON_BLOCK_ITEM_MENU_ID,
            parentId: DCCON_BLOCK_CONTEXT_MENU_ID,
            title: "이 디시콘만 차단",
            contexts: ["page", "image", "video"],
            documentUrlPatterns: [
              "*://gall.dcinside.com/*"
            ]
          }, () => void chrome.runtime.lastError);

          chrome.contextMenus.create({
            id: DCCON_BLOCK_GROUP_MENU_ID,
            parentId: DCCON_BLOCK_CONTEXT_MENU_ID,
            title: "이 디시콘 그룹 전체 차단",
            contexts: ["page", "image", "video"],
            documentUrlPatterns: [
              "*://gall.dcinside.com/*"
            ]
          }, () => void chrome.runtime.lastError);
          void refreshUserBlockToggleContextMenu();
        } catch (_) {
          // contextMenus 초기화 타이밍 문제는 핵심 차단 기능과 무관하므로 무시한다.
        }
      });
    };

    Promise.resolve(chrome.storage.sync.get({ userBlockEnabled: true }))
      .then((sync) => rebuild(sync?.userBlockEnabled !== false))
      .catch(() => rebuild(true));
  } catch (_) {
    // contextMenus 권한/초기화 타이밍 문제는 차단 기능과 무관하므로 무시한다.
  }
}

/* ───── 설치/업데이트: 기본값 주입 ───── */
async function applyInstalledSettings({ reason, previousVersion }, epoch) {
  resetContextMenus();

  // Remove obsolete local inference settings without touching other user data.
  await Promise.allSettled([
    Promise.resolve().then(() => chrome.storage.sync.remove("dcbTextDetection")),
    Promise.resolve().then(() => chrome.storage.local.remove("dcbTextDetectionHotCacheV1")),
    Promise.resolve().then(() => chrome.storage.session?.remove("dcbDetectionStatus"))
  ]);

  if (reason === "update") {
    // The first stats write can also seed the archive if this migration fails.
    await queueBlockStatsMutation(seedBlockStatsArchive).catch(() => {});
    try {
      await chrome.storage.local.set({
        [UPDATE_NOTICE_KEY]: {
          previousVersion: String(previousVersion || ""),
          updatedAt: Date.now()
        }
      });
      // 현재 설치 버전 표시는 manifest를 사용하고, GitHub 조회는 최신 버전 비교에만 사용한다.
      fetchGithubPublishedVersion({ force: true }).catch(() => {});
    } catch (_) {}
  }

  if (reason === "install") {
    const seed = await chrome.storage.sync.get([
      "blockMode",
      "galleryBlockEnabled",
      "builtinDcbestBlockEnabled",
      "dcbestFilterEnabled", "dcbestBlockedIds", "userBlockReplyMode",
      "enabled",
      "userBlockEnabled",
      "userBlockTriggerMode",
      "userBlockHoverHintEnabled",
      "gamemecaBlockEnabled",
      "doryBlockEnabled",
      "noticeBlockEnabled",
      "blockedIds",
      "dcbFontFamily",
      "dcbFontCustomFamily",
      "dcbFontScale",
      "dcbApplyFontToDc",
      "previewEnabled",
      "previewLiteEnabled",
      "showMemberIpInfo",
      "userMemoEnabled",
      "recentPostsEnabled",
      "recentPostsLimit",
      IMAGE_BLOCK_CONFIG_KEY,
      LOW_ACTIVITY_RULE_KEY,
      DEFAULT_OFF_MIGRATION_KEY
    ]);

    const patch = DCBSettingsSchema.installPatch(seed);

    if (!seed[IMAGE_BLOCK_CONFIG_KEY] || typeof seed[IMAGE_BLOCK_CONFIG_KEY] !== "object") {
      patch[IMAGE_BLOCK_CONFIG_KEY] = IMAGE_BLOCK_INSTALL_DEFAULT;
    }

    if (!seed[LOW_ACTIVITY_RULE_KEY] || typeof seed[LOW_ACTIVITY_RULE_KEY] !== "object") {
      patch[LOW_ACTIVITY_RULE_KEY] = LOW_ACTIVITY_INSTALL_DEFAULT;
    }

    if (seed[DEFAULT_OFF_MIGRATION_KEY] !== true) {
      const imageConfig = seed[IMAGE_BLOCK_CONFIG_KEY] && typeof seed[IMAGE_BLOCK_CONFIG_KEY] === "object"
        ? seed[IMAGE_BLOCK_CONFIG_KEY]
        : IMAGE_BLOCK_INSTALL_DEFAULT;
      const accountRules = seed[LOW_ACTIVITY_RULE_KEY] && typeof seed[LOW_ACTIVITY_RULE_KEY] === "object"
        ? seed[LOW_ACTIVITY_RULE_KEY]
        : LOW_ACTIVITY_INSTALL_DEFAULT;

      patch[IMAGE_BLOCK_CONFIG_KEY] = { ...imageConfig, enabled: false };
      patch[LOW_ACTIVITY_RULE_KEY] = { ...accountRules, enabled: false };
      patch[DEFAULT_OFF_MIGRATION_KEY] = true;
    }

    if (Object.keys(patch).length) {
      await chrome.storage.sync.set(patch);
    }
  }

  /*
    7.3.39 안전 마이그레이션
    - 기존 버전에서 켜 둔 자동 활동 조회를 업데이트 직후 한 번 끈다.
    - 갤로그 마지막 페이지를 훑던 연령 판정과 확인 중 선숨김을 비활성화한다.
    - 사용자가 다시 켜더라도 성공 판정은 오래 캐시해 반복 조회를 줄인다.
  */
  if (reason === "install" || reason === "update") {
    try {
      const safetySeed = await chrome.storage.sync.get({
        [LOW_ACTIVITY_RULE_KEY]: LOW_ACTIVITY_INSTALL_DEFAULT,
        [ACCOUNT_SAFETY_MIGRATION_KEY]: false
      });
      const safetyPatch = {};

      if (safetySeed[ACCOUNT_SAFETY_MIGRATION_KEY] !== true) {
        const current = safetySeed[LOW_ACTIVITY_RULE_KEY]
          && typeof safetySeed[LOW_ACTIVITY_RULE_KEY] === "object"
          ? safetySeed[LOW_ACTIVITY_RULE_KEY]
          : LOW_ACTIVITY_INSTALL_DEFAULT;

        safetyPatch[LOW_ACTIVITY_RULE_KEY] = {
          ...current,
          enabled: false,
          ageRuleEnabled: false,
          holdWhileChecking: false,
          cacheHours: Math.max(72, Number.parseInt(current.cacheHours, 10) || 0)
        };
        safetyPatch[ACCOUNT_SAFETY_MIGRATION_KEY] = true;
        await chrome.storage.local.set({
          dcbImageAccountSignalCache: {},
          [ACCOUNT_SIGNAL_GUARD_KEY]: {
            requestTimes: [],
            cooldownUntil: 0,
            consecutiveFailures: 0
          }
        });
      }

      if (Object.keys(safetyPatch).length) {
        await chrome.storage.sync.set(safetyPatch);
      }
    } catch (_) {
      // 안전 마이그레이션 실패가 다른 설치 작업을 막지 않도록 한다.
    }
  }

  await queueUserBlockMutation(() => normalizeStoredUserBlockList(), { internal: true });
  const [finalSettings, tokens] = await Promise.all([
    chrome.storage.sync.get(null),
    globalThis.DCBUserBlockStore?.getAllTokensReadOnly?.() || Promise.resolve([])
  ]);
  await writeAllSettingsHotCaches(finalSettings, tokens, epoch);
}

chrome.runtime.onInstalled.addListener((details) => {
  // Profile registration is independent; caches wait for defaults/migrations.
  void ensureDcbContentScriptProfile({ force: true });
  void runSettingsTransaction((epoch) => applyInstalledSettings(details, epoch))
    .catch((error) => console.error("[DCB] install settings initialization failed", error));
  chrome.alarms?.create(GITHUB_RELEASE_ALARM, { delayInMinutes: 1, periodInMinutes: 360 });
  void refreshReleaseStatusAndBadge({ force: true });
});

/*
 * MV3 background는 Chrome 서비스워커와 Firefox event page 모두 유휴 상태에서
 * 내려갔다가 다시 생성될 수 있다. 컨텍스트 메뉴/저장소 정규화 같은 무거운
 * 초기화는 background가 깨어날 때마다 반복하지 않고 설치/브라우저 시작 때만 한다.
 */

/* ───── DNR 규칙 생성 ───── */
function makeRules(ids) {
  const cleanIds = Array.from(
    new Set(ids.map(extractGalleryId).filter(Boolean))
  );

  const rules = [];
  let offset = 1;

  for (const gid of cleanIds) {
    const safeGid = escapeRegex(gid);

    /*
      1) query id 차단
      예:
      https://gall.dcinside.com/mgallery/board/lists?id=asdf12
      https://gall.dcinside.com/board/view/?id=dcbest&no=123
      https://gall.dcinside.com/mini/board/view/?id=asdf12&no=123
    */
    rules.push({
      id: RULE_NS + offset++,
      priority: 10,
      condition: {
        regexFilter:
          `^https?://gall\\.dcinside\\.com/.*[?&]id=${safeGid}([&#]|$)`,
        resourceTypes: ["main_frame"]
      },
      action: { type: "block" }
    });

    /*
      2) 경로형 갤러리 대비
      예:
      https://gall.dcinside.com/mgallery/asdf12
      https://gall.dcinside.com/mini/asdf12
      https://gall.dcinside.com/person/asdf12
    */
    rules.push({
      id: RULE_NS + offset++,
      priority: 10,
      condition: {
        regexFilter:
          `^https?://gall\\.dcinside\\.com/(mgallery|mini|person)/${safeGid}([/?#]|$)`,
        resourceTypes: ["main_frame"]
      },
      action: { type: "block" }
    });
  }

  return rules;
}

/* ───── DNR 동기화 ───── */
async function syncRules() {
  const conf = await chrome.storage.sync.get({
    galleryBlockEnabled: undefined,
    enabled: true,
    blockMode: "smart",
    builtinDcbestBlockEnabled: true,
    blockedIds: []
  });

  const gEnabled =
    typeof conf.galleryBlockEnabled === "boolean"
      ? conf.galleryBlockEnabled
      : !!conf.enabled;

  const curr = await chrome.declarativeNetRequest.getDynamicRules();
  const currIds = getOurRuleIds(curr);

  /*
    DNR(main_frame 네트워크 차단)은 하드 모드 전용이다.

    smart    : 페이지를 로드한 뒤 경고 + 이번만 보기 제공
    redirect : 페이지를 로드한 뒤 카운트다운 후 메인으로 이동
    block    : 페이지 로드 전 네트워크 단계에서 완전 차단
  */
  if (!gEnabled || conf.blockMode !== "block") {
    if (currIds.length) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: currIds
      });
    }

    console.log(`[DNR] hard access rules cleared - enabled=${gEnabled}, mode=${conf.blockMode}`);
    return;
  }

  const ids = getAllBlockedGalleryIds(conf.blockedIds, conf.builtinDcbestBlockEnabled);
  const rules = makeRules(ids);

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: currIds,
    addRules: rules
  });

  console.log(`[DNR] hard access rules synced: ${rules.length}`);
}

function scheduleDnrSync() {
  dnrSyncQueued = true;
  if (dnrSyncRunning) return;
  dnrSyncRunning = true;
  // DNR reconciliation is serialized and outside the settings commit response.
  setTimeout(async () => {
    try {
      while (dnrSyncQueued) {
        dnrSyncQueued = false;
        await syncRules();
      }
    } catch (error) { console.warn("[DCB] DNR sync failed", error); }
    finally { dnrSyncRunning = false; }
  }, 0);
}

/* 저장소 변경 시에만 DNR 규칙을 다시 계산한다. 동적 규칙은 background 재기동 사이에도 유지된다. */
chrome.storage.onChanged.addListener((c, area) => {
  if (area === "sync" && c.blockedKeywords && !globalThis.DCBUserBlockStore.consumeRecordsKeywordChange?.(
    c.blockedKeywords.oldValue, c.blockedKeywords.newValue)) {
    void queueUserBlockMutation(() => globalThis.DCBUserBlockStore.invalidateKeywordImportOwnership(c.blockedKeywords.newValue))
      .catch(error => console.warn("[DCB] keyword import ownership update failed", error));
  }
  if (area === "sync" && c.userBlockEnabled) {
    updateUserBlockToggleContextMenu(c.userBlockEnabled.newValue !== false);
  }

  if (settingsMutationApplying) {
    if (area === "sync") Object.assign(settingsChangesDuringBatch, c);
    if (area === "local") {
      for (const key of Object.keys(c)) {
        if (key.startsWith(globalThis.DCBUserBlockStore.BUCKET_PREFIX)) settingsLocalKeysDuringBatch.add(globalThis.DCBUserBlockStore.META_KEY);
        else if (![SETTINGS_BATCH_KEY, RUNTIME_SETTINGS_HOT_CACHE_KEY, KEYWORD_HOT_CACHE_KEY,
          DCBEST_FILTER_HOT_CACHE_KEY, CRITICAL_FILTER_HOT_CACHE_KEY, READ_POSTS_KEY].includes(key)) settingsLocalKeysDuringBatch.add(key);
      }
    }
    return;
  }
  if (
    area === "sync" &&
    (
      c.blockedIds ||
      c.blockMode ||
      c.galleryBlockEnabled ||
      c.builtinDcbestBlockEnabled ||
      c.enabled
    )
  ) {
    scheduleDnrSync();
  }

  if (area === "sync") mirrorChangedSettings(c);

  if (area === "local" && globalThis.DCBUserBlockStore?.isRelevantChange?.(c)) {
    scheduleCriticalFilterHotCacheSeed();
  }
});

function mirrorChangedSettings(c) {
  // Mirror the full sync setting state into one local hot snapshot. Content
  // scripts read this single snapshot instead of waking storage.sync independently.
  void patchRuntimeSettingsHotCache(c);

  const patch = {};
  for (const key of KEYWORD_SYNC_KEYS) {
    if (c[key]) patch[key] = c[key].newValue;
  }
  if (Object.keys(patch).length) void writeKeywordHotCache(patch);

  const dcbestPatch = {};
  for (const key of DCBEST_FILTER_SYNC_KEYS) {
    if (c[key]) dcbestPatch[key] = c[key].newValue;
  }
  if (Object.keys(dcbestPatch).length) void writeDcbestFilterHotCache(dcbestPatch);

  if ([...CRITICAL_FILTER_SYNC_KEYS].some((key) => c[key])) {
    scheduleCriticalFilterHotCacheSeed();
  }
}

function validHotCacheData(entry, version) {
  return entry?.version === version && entry?.data && typeof entry.data === "object"
    ? entry.data
    : {};
}

async function writeAllSettingsHotCaches(runtimeData, tokens, epoch = null) {
  const stamp = Date.now();
  const keywordData = { ...KEYWORD_SYNC_DEFAULTS, ...normalizeKeywordSettingsPatch(runtimeData) };
  const dcbestData = { ...DCBEST_FILTER_SYNC_DEFAULTS, ...normalizeDcbestFilterHotPatch(runtimeData) };
  const criticalSync = {
    userBlockEnabled: runtimeData.userBlockEnabled !== false,
    noticeBlockEnabled: runtimeData.noticeBlockEnabled !== false,
    hideForeignIpEnabled: runtimeData.hideForeignIpEnabled === true,
    showMemberIpInfo: runtimeData.showMemberIpInfo !== false
  };
  const records = {
    [RUNTIME_SETTINGS_HOT_CACHE_KEY]: { version: RUNTIME_SETTINGS_HOT_CACHE_VERSION, updatedAt: stamp, data: runtimeData },
    [KEYWORD_HOT_CACHE_KEY]: { version: KEYWORD_HOT_CACHE_VERSION, updatedAt: stamp, data: keywordData },
    [DCBEST_FILTER_HOT_CACHE_KEY]: { version: DCBEST_FILTER_HOT_CACHE_VERSION, updatedAt: stamp, data: dcbestData },
    [CRITICAL_FILTER_HOT_CACHE_KEY]: {
      version: CRITICAL_FILTER_HOT_CACHE_VERSION, updatedAt: stamp,
      data: { sync: criticalSync, tokens: Array.isArray(tokens) ? tokens : [] }
    }
  };
  if (epoch) records[SETTINGS_BATCH_KEY] = { epoch, phase: "committed", committedAt: stamp, localKeys: [...settingsLocalKeysDuringBatch] };
  await chrome.storage.local.set(records);
  if (epoch) committedBatchSettings = runtimeData;
  return { ok: true, committedAt: stamp };
}

async function broadcastSettingsCommit(epoch) {
  try {
    const tabs = await chrome.tabs.query({ url: ["*://*.dcinside.com/*", "*://*.dcinside.co.kr/*"] });
    await Promise.allSettled(tabs.filter((tab) => Number.isInteger(tab.id)).map((tab) =>
      chrome.tabs.sendMessage(tab.id, { type: "dcb:settings-batch-committed", epoch })));
  } catch (_) {}
}

function runSettingsTransaction(work, plannedLocalKeys = []) {
  settingsTransactionsPending += 1;
  const job = settingsMutationQueue.then(async () => {
    lastSettingsEpochAt = Math.max(Date.now(), lastSettingsEpochAt + 1);
    const epoch = `${lastSettingsEpochAt}:${Math.random().toString(36).slice(2)}`;
    settingsMutationApplying = true;
    settingsChangesDuringBatch = {};
    settingsLocalKeysDuringBatch = new Set([globalThis.DCBUserBlockStore.META_KEY, ...plannedLocalKeys]);
    try {
      if (criticalFilterHotCacheTimer) clearTimeout(criticalFilterHotCacheTimer);
      criticalFilterHotCacheTimer = null;
      await Promise.all([
        userBlockMutationQueue, runtimeSettingsHotCacheWriteQueue, keywordHotCacheWriteQueue,
        dcbestFilterHotCacheWriteQueue, criticalFilterHotCacheWriteQueue, keywordSettingsWriteQueue
      ].map((queued) => Promise.resolve(queued).catch(() => {})));
      await chrome.storage.local.set({ [SETTINGS_BATCH_KEY]: { epoch, phase: "applying", localKeys: [...settingsLocalKeysDuringBatch] } });
      return await work(epoch);
    } catch (error) {
      // Release existing tabs even if a write failed partway through. Recover the
      // actually committed settings; never claim the failed import succeeded.
      try {
        const [data, tokens] = await Promise.all([
          chrome.storage.sync.get(null),
          globalThis.DCBUserBlockStore?.getAllTokensReadOnly?.() || Promise.resolve([])
        ]);
        await writeAllSettingsHotCaches(data, tokens, epoch);
      } catch (_) {
        await chrome.storage.local.set({ [SETTINGS_BATCH_KEY]: { epoch, phase: "committed", failed: true } }).catch(() => {});
      }
      throw error;
    } finally {
      settingsMutationApplying = false;
      // A sync change can arrive after the last read but before local.set
      // resolves. Queue that delta before a subsequent transaction can start.
      const pending = Object.entries(settingsChangesDuringBatch).filter(([key, change]) =>
        committedBatchSettings && !backupSame(change.newValue, committedBatchSettings[key]));
      committedBatchSettings = null;
      if (pending.length) mirrorChangedSettings(Object.fromEntries(pending));
      settingsChangesDuringBatch = {};
      settingsLocalKeysDuringBatch.clear();
      scheduleDnrSync();
      void broadcastSettingsCommit(epoch);
    }
  });
  const tracked = job.finally(() => { settingsTransactionsPending -= 1; });
  settingsMutationQueue = tracked.catch(() => {});
  return tracked;
}

async function recoverSettingsBatch() {
  const stored = await chrome.storage.local.get({ [SETTINGS_BATCH_KEY]: null });
  if (settingsTransactionsPending) return settingsMutationQueue;
  if (stored[SETTINGS_BATCH_KEY]?.phase !== "applying") return;
  // An interrupted worker must not leave the next page waiting on an orphan
  // transaction. Rebuild once from the settings that actually reached storage.
  return runSettingsTransaction(async (epoch) => {
    const [data, tokens] = await Promise.all([
      chrome.storage.sync.get(null), globalThis.DCBUserBlockStore.getAllTokensReadOnly()
    ]);
    return writeAllSettingsHotCaches(data, tokens, epoch);
  }, Array.isArray(stored[SETTINGS_BATCH_KEY].localKeys) ? stored[SETTINGS_BATCH_KEY].localKeys : []);
}

queueMicrotask(() => { void recoverSettingsBatch().catch(() => {}); });
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "dcb.settingsBatch.recover") return undefined;
  recoverSettingsBatch().then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
  return true;
});

async function commitBackupImportCaches(syncPatch = {}, blockedUids = null, epoch = null) {
  // Options already parsed/normalized the backup. Merge that final patch into
  // the current hot snapshot, without re-reading/re-parsing storage.sync.
  const stored = await chrome.storage.local.get([RUNTIME_SETTINGS_HOT_CACHE_KEY, CRITICAL_FILTER_HOT_CACHE_KEY]);
  const runtimeRecord = stored[RUNTIME_SETTINGS_HOT_CACHE_KEY];
  const hasRuntime = runtimeRecord?.version === RUNTIME_SETTINGS_HOT_CACHE_VERSION
    && runtimeRecord.data && typeof runtimeRecord.data === "object";
  const runtimeData = {
    ...(hasRuntime ? runtimeRecord.data : await chrome.storage.sync.get(null)),
    ...syncPatch
  };
  for (const [key, change] of Object.entries(settingsChangesDuringBatch)) {
    if (typeof change.newValue === "undefined") delete runtimeData[key];
    else runtimeData[key] = change.newValue;
  }
  const previousCritical = validHotCacheData(stored[CRITICAL_FILTER_HOT_CACHE_KEY], CRITICAL_FILTER_HOT_CACHE_VERSION);
  const tokens = Array.isArray(blockedUids) ? normalizeUserBlockList(blockedUids)
    : Array.isArray(previousCritical.tokens) ? previousCritical.tokens
    : await globalThis.DCBUserBlockStore.getAllTokensReadOnly();
  return writeAllSettingsHotCaches(runtimeData, tokens, epoch);
}

function backupSame(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && backupSame(a[key], b[key]));
}

async function readBackupFields(keys, includeUsers) {
  const [sync, local, blockedUids] = await Promise.all([
    keys.sync.length ? chrome.storage.sync.get(keys.sync) : {},
    keys.local.length ? chrome.storage.local.get(keys.local) : {},
    includeUsers ? globalThis.DCBUserBlockStore.getAllTokensReadOnly() : null
  ]);
  return {sync, local, blockedUids: blockedUids?.sort() ?? null};
}

async function writeBackupFields(keys, values) {
  const jobs = [];
  for (const area of ["sync", "local"]) {
    const remove = keys[area].filter(key => !Object.hasOwn(values[area],key));
    if (remove.length) jobs.push(chrome.storage[area].remove(remove));
    if (Object.keys(values[area]).length) jobs.push(chrome.storage[area].set(values[area]));
  }
  if (values.blockedUids !== null) jobs.push(queueUserBlockMutation(() =>
    globalThis.DCBUserBlockStore.setAllTokens(values.blockedUids), {internal:true}));
  const failed = (await Promise.allSettled(jobs)).find(result => result.status === "rejected");
  if (failed) throw failed.reason;
}

async function applyBackupImport(message, epoch) {
  const sync = message.sync && typeof message.sync === "object" && !Array.isArray(message.sync) ? message.sync : {};
  const local = message.local && typeof message.local === "object" && !Array.isArray(message.local) ? { ...message.local } : {};
  // Undo restores the exact previous values, including unrecognized legacy forms.
  if (!message.undo && globalThis.DCBSettingsSchema) {
    for (const values of [sync,local]) {
      for (const [key,value] of Object.entries(values)) {
        if (!DCBSettingsSchema.valid(key,value)) throw Error("invalid-option");
      }
    }
  }
  // Settings transaction/cache/history keys are owned by the background.
  for (const key of [SETTINGS_BATCH_KEY, RUNTIME_SETTINGS_HOT_CACHE_KEY, KEYWORD_HOT_CACHE_KEY,
    DCBEST_FILTER_HOT_CACHE_KEY, CRITICAL_FILTER_HOT_CACHE_KEY, "dcbReadPosts"]) delete local[key];
  const keys = {sync:Object.keys(sync), local:Object.keys(local)};
  const expected = message.expected;
  if (message.undo && expected) {
    for (const area of ["sync","local"]) keys[area] = [...new Set([...keys[area], ...Object.keys(expected[area])])];
    for (const key of [SETTINGS_BATCH_KEY, RUNTIME_SETTINGS_HOT_CACHE_KEY, KEYWORD_HOT_CACHE_KEY,
      DCBEST_FILTER_HOT_CACHE_KEY, CRITICAL_FILTER_HOT_CACHE_KEY, "dcbReadPosts"]) {
      if (keys.local.includes(key)) throw Error("invalid-key");
    }
  }
  keys.local.forEach(key => settingsLocalKeysDuringBatch.add(key));
  const users = Array.isArray(message.blockedUids);
  const after = {sync, local, blockedUids:users ? globalThis.DCBUserBlockStore.normalizeList(message.blockedUids).sort() : null};
  const before = await readBackupFields(keys,users);
  if (expected && !backupSame(before,expected)) throw Error("backup-conflict");
  try {
    await writeBackupFields(keys,after);
    if (!backupSame(await readBackupFields(keys,users),after)) throw Error("backup-conflict");
    if (message.undo) {
      const [settings,tokens] = await Promise.all([chrome.storage.sync.get(null), globalThis.DCBUserBlockStore.getAllTokensReadOnly()]);
      return await writeAllSettingsHotCaches(settings,tokens,epoch);
    }
    return await commitBackupImportCaches(sync,after.blockedUids,epoch);
  } catch (error) {
    // Never roll a newer value from another tab back to our snapshot.
    try {
      const current = await readBackupFields(keys,users);
      const restore = {sync:{}, local:{}, blockedUids:null};
      const changed = {sync:[], local:[]};
      for (const area of ["sync","local"]) {
        for (const key of keys[area]) {
          if (!backupSame(current[area][key],after[area][key]) || backupSame(before[area][key],after[area][key])) continue;
          changed[area].push(key);
          if (Object.hasOwn(before[area],key)) restore[area][key] = before[area][key];
        }
      }
      if (users && backupSame(current.blockedUids,after.blockedUids) && !backupSame(before.blockedUids,after.blockedUids)) {
        restore.blockedUids = before.blockedUids;
      }
      await writeBackupFields(changed,restore);
    } catch (_) { throw Error("backup-recovery-failed"); }
    throw error;
  }
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "dcb.backupImport.commit") return undefined;
  if (sender?.id !== chrome.runtime.id || String(sender?.url || "").split(/[?#]/)[0]
    !== chrome.runtime.getURL("src/ui/options/options.html")) {
    sendResponse({ ok: false, error: "unsupported-sender" });
    return undefined;
  }
  runSettingsTransaction((epoch) => applyBackupImport(message, epoch), Object.keys(message.local || {}))
    .then((result) => sendResponse(result))
    .catch((error) => {
      const reason = ["backup-conflict","backup-recovery-failed"].includes(error?.message) ? error.message : "backup-write-failed";
      sendResponse({ ok: false, error: reason });
    });

  return true;
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "dcb.keywordSettings.patch") return;

  queueKeywordSettingsPatch(message.patch || {})
    .then((result) => sendResponse(result))
    .catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));

  return true;
});

chrome.runtime.onStartup?.addListener(() => {
  void ensureDcbContentScriptProfile();
  // Firefox MV3 event page는 페이지 탐색/메시지로 여러 번 다시 생성될 수 있으므로
  // 브라우저 시작 이벤트에서만 세션성 초기화를 수행한다.
  resetContextMenus();
  void runSettingsTransaction(async (epoch) => {
    await queueUserBlockMutation(() => normalizeStoredUserBlockList(), { internal: true });
    const [data, tokens] = await Promise.all([
      chrome.storage.sync.get(null),
      globalThis.DCBUserBlockStore?.getAllTokensReadOnly?.() || Promise.resolve([])
    ]);
    return writeAllSettingsHotCaches(data, tokens, epoch);
  }).catch((error) => console.warn("[DCB] startup settings commit failed", error));
  chrome.alarms?.create(GITHUB_RELEASE_ALARM, { delayInMinutes: 1, periodInMinutes: 360 });
  void refreshReleaseStatusAndBadge();
});
chrome.alarms?.onAlarm.addListener((alarm) => {
  if (alarm?.name === GITHUB_RELEASE_ALARM) void refreshReleaseStatusAndBadge({ force: true });
});


/* ───── 회원 활동량 조회: 전 탭 공통 속도 제한·중복 제거·회로 차단 ───── */
const accountSignalQueue = [];
const accountSignalInflight = new Map();
let accountSignalQueueActive = false;
let accountSignalLastRequestAt = 0;
let accountSignalGuard = {
  requestTimes: [],
  cooldownUntil: 0,
  consecutiveFailures: 0
};

let accountSignalGuardReady;
function ensureAccountSignalGuardReady() {
  if (!accountSignalGuardReady) {
    accountSignalGuardReady = (async () => {
      try {
        const stored = await chrome.storage.local.get({
          [ACCOUNT_SIGNAL_GUARD_KEY]: accountSignalGuard
        });
        const value = stored[ACCOUNT_SIGNAL_GUARD_KEY];
        if (value && typeof value === "object") {
          accountSignalLastRequestAt = Math.max(0, ...(Array.isArray(value.requestTimes) ? value.requestTimes.filter(Number.isFinite) : []));
          accountSignalGuard = {
            requestTimes: Array.isArray(value.requestTimes)
              ? value.requestTimes.map(Number).filter(Number.isFinite)
              : [],
            cooldownUntil: Math.max(0, Number(value.cooldownUntil) || 0),
            consecutiveFailures: Math.max(0, Number.parseInt(value.consecutiveFailures, 10) || 0)
          };
        }
      } catch (_) {
        accountSignalGuard = { requestTimes: [], cooldownUntil: 0, consecutiveFailures: 0 };
      }
    })();
  }
  return accountSignalGuardReady;
}

function accountSignalDelay(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function normalizeAccountSignalUid(value) {
  const uid = String(value || "").trim();
  return /^[A-Za-z0-9._-]{2,64}$/.test(uid) ? uid : "";
}

function normalizeAccountSignalToken(value) {
  const token = String(value || "").trim();
  return token && token.length <= 2048 ? token : "";
}

function accountSignalSenderAllowed(sender) {
  try {
    const source = new URL(String(sender?.url || sender?.tab?.url || ""));
    return source.protocol === "https:" && source.hostname === "gall.dcinside.com";
  } catch (_) {
    return false;
  }
}

// Only activity reads and explicit author actions are shared with mobile.
// Other relays (preview, navigation) retain their desktop-only origin checks.
function mobileGalleryScope(sender) {
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id)) return "";
  const match = sender.url?.match(/^https:\/\/m\.dcinside\.com\/(board|mini|person)\/([a-z0-9_-]{1,80})(?:\/\d+)?\/?(?:[?#]|$)/i);
  if (!match) return "";
  const [, type, id] = match;
  return id + (type === "mini" ? "^MI" : type === "person" ? "^PR" : "");
}

function pruneAccountSignalWindow(now = Date.now()) {
  accountSignalGuard.requestTimes = accountSignalGuard.requestTimes
    .map(Number)
    .filter((stamp) => Number.isFinite(stamp) && now - stamp < ACCOUNT_SIGNAL_WINDOW_MS)
    .sort((a, b) => a - b);
}

function persistAccountSignalGuard() {
  const snapshot = {
    requestTimes: [...accountSignalGuard.requestTimes],
    cooldownUntil: accountSignalGuard.cooldownUntil,
    consecutiveFailures: accountSignalGuard.consecutiveFailures
  };
  void chrome.storage.local.set({ [ACCOUNT_SIGNAL_GUARD_KEY]: snapshot });
}

function accountSignalRetryAfterMs(response) {
  const raw = String(response?.headers?.get?.("retry-after") || "").trim();
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Math.max(0, Number(raw) * 1000);
  const stamp = Date.parse(raw);
  return Number.isFinite(stamp) ? Math.max(0, stamp - Date.now()) : 0;
}

function parseAccountSignalCounts(text) {
  const match = String(text || "").trim().match(/^(\d+)\s*,\s*(\d+)/);
  if (!match) return null;
  const posts = Number(match[1]);
  const comments = Number(match[2]);
  if (!Number.isSafeInteger(posts) || !Number.isSafeInteger(comments)) return null;
  return { posts, comments };
}

function tripAccountSignalCircuit(durationMs = ACCOUNT_SIGNAL_COOLDOWN_MS) {
  accountSignalGuard.cooldownUntil = Math.max(
    accountSignalGuard.cooldownUntil,
    Date.now() + Math.max(60_000, Number(durationMs) || ACCOUNT_SIGNAL_COOLDOWN_MS)
  );
  persistAccountSignalGuard();
}

function accountSignalFailure(reason, status = 0, retryAfterMs = 0) {
  accountSignalGuard.consecutiveFailures += 1;
  if ([403, 429, 503].includes(status)) {
    tripAccountSignalCircuit(Math.max(ACCOUNT_SIGNAL_COOLDOWN_MS, retryAfterMs));
  } else if (accountSignalGuard.consecutiveFailures >= 3) {
    tripAccountSignalCircuit(ACCOUNT_SIGNAL_COOLDOWN_MS);
  } else {
    persistAccountSignalGuard();
  }
  return {
    ok: false,
    status,
    reason,
    retryAfterMs: Math.max(
      retryAfterMs,
      accountSignalGuard.cooldownUntil - Date.now(),
      60 * 60 * 1000
    )
  };
}

async function performAccountSignalRequest(uid, token) {
  await ensureAccountSignalGuardReady();

  let now = Date.now();
  pruneAccountSignalWindow(now);

  if (accountSignalGuard.cooldownUntil > now) {
    return {
      ok: false,
      status: 0,
      reason: "COOLDOWN",
      retryAfterMs: accountSignalGuard.cooldownUntil - now
    };
  }

  if (accountSignalGuard.requestTimes.length >= ACCOUNT_SIGNAL_WINDOW_LIMIT) {
    const availableAt = accountSignalGuard.requestTimes[0] + ACCOUNT_SIGNAL_WINDOW_MS;
    accountSignalGuard.cooldownUntil = Math.max(accountSignalGuard.cooldownUntil, availableAt);
    persistAccountSignalGuard();
    return {
      ok: false,
      status: 0,
      reason: "BUDGET",
      retryAfterMs: Math.max(60_000, availableAt - now)
    };
  }

  const spacing = ACCOUNT_SIGNAL_MIN_INTERVAL_MS - (now - accountSignalLastRequestAt);
  if (spacing > 0) await accountSignalDelay(spacing);

  now = Date.now();
  pruneAccountSignalWindow(now);
  if (accountSignalGuard.cooldownUntil > now) {
    return {
      ok: false,
      status: 0,
      reason: "COOLDOWN",
      retryAfterMs: accountSignalGuard.cooldownUntil - now
    };
  }
  if (accountSignalGuard.requestTimes.length >= ACCOUNT_SIGNAL_WINDOW_LIMIT) {
    const availableAt = accountSignalGuard.requestTimes[0] + ACCOUNT_SIGNAL_WINDOW_MS;
    accountSignalGuard.cooldownUntil = Math.max(accountSignalGuard.cooldownUntil, availableAt);
    persistAccountSignalGuard();
    return {
      ok: false,
      status: 0,
      reason: "BUDGET",
      retryAfterMs: Math.max(60_000, availableAt - now)
    };
  }

  accountSignalLastRequestAt = now;
  accountSignalGuard.requestTimes.push(now);
  persistAccountSignalGuard();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ACCOUNT_SIGNAL_TIMEOUT_MS);

  try {
    const body = new URLSearchParams({ ci_t: token, user_id: uid });
    const response = await fetch(ACCOUNT_SIGNAL_ENDPOINT, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      redirect: "follow",
      headers: {
        "Accept": "text/plain,*/*;q=0.8",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest"
      },
      body: body.toString(),
      signal: controller.signal
    });

    const retryAfterMs = accountSignalRetryAfterMs(response);
    if (!response.ok) {
      return accountSignalFailure("HTTP", response.status, retryAfterMs);
    }

    const counts = parseAccountSignalCounts(await response.text());
    if (!counts) return accountSignalFailure("INVALID_RESPONSE", response.status);

    accountSignalGuard.consecutiveFailures = 0;
    accountSignalGuard.cooldownUntil = 0;
    persistAccountSignalGuard();
    return {
      ok: true,
      status: response.status,
      posts: counts.posts,
      comments: counts.comments,
      checkedAt: Date.now()
    };
  } catch (error) {
    return accountSignalFailure(
      error?.name === "AbortError" ? "TIMEOUT" : "NETWORK",
      0
    );
  } finally {
    clearTimeout(timeout);
  }
}

function drainAccountSignalQueue() {
  if (accountSignalQueueActive) return;
  accountSignalQueueActive = true;

  void (async () => {
    while (accountSignalQueue.length) {
      const item = accountSignalQueue.shift();
      let result;
      try {
        result = await performAccountSignalRequest(item.uid, item.token);
      } catch (error) {
        result = accountSignalFailure(error?.message || "REQUEST", 0);
      }
      item.resolve(result);
    }
    accountSignalQueueActive = false;
  })();
}

function enqueueAccountSignal(uid, token) {
  const key = uid.toLowerCase();
  if (accountSignalInflight.has(key)) return accountSignalInflight.get(key);

  const queued = new Promise((resolve) => {
    accountSignalQueue.push({ uid, token, resolve });
    drainAccountSignalQueue();
  });
  const tracked = queued.finally(() => accountSignalInflight.delete(key));
  accountSignalInflight.set(key, tracked);
  return tracked;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "dcb.stats.pageStart") {
    const tabId = sender?.tab?.id;
    const pageId = statsSenderPageId(sender, message.pageId);
    if (!Number.isInteger(tabId) || !pageId || !statsSenderIsActive(sender)) {
      sendResponse({ ok: false });
      return;
    }
    queueBlockStatsMutation(() => resetPageBlockStats(tabId, pageId))
      .then((result) => sendResponse({ ok: true, ...(result || {}) }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "dcb.stats.sync") {
    const tabId = sender?.tab?.id;
    const pageId = statsSenderPageId(sender, message.pageId);
    if (!Number.isInteger(tabId) || !pageId) {
      sendResponse({ ok: false });
      return;
    }
    queueBlockStatsMutation(() => syncBlockStats(
      tabId,
      message.stats,
      pageId,
      statsSenderIsActive(sender)
    ))
      .then((result) => sendResponse({ ok: true, ...(result || {}) }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "dcb.stats.add") {
    const tabId = sender?.tab?.id;
    const pageId = statsSenderPageId(sender, message.pageId);
    if (!Number.isInteger(tabId) || !pageId) {
      sendResponse({ ok: false });
      return;
    }
    queueBlockStatsMutation(() => addBlockStats(
      tabId,
      message.counts,
      pageId,
      statsSenderIsActive(sender)
    ))
      .then((result) => sendResponse({ ok: true, ...(result || {}) }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "dcb.stats.live") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : sender?.tab?.id;
    if (!Number.isInteger(tabId)) {
      sendResponse({ ok: false });
      return;
    }

    requestLiveBlockStats(tabId, { reconcile: message.reconcile !== false })
      .then((live) => {
        if (!live) return null;
        return queueBlockStatsMutation(() => syncBlockStats(tabId, live.page, live.pageId, true))
          .then((result) => ({ live, result }));
      })
      .then((payload) => {
        if (!payload?.live || !payload?.result) {
          sendResponse({ ok: false });
          return;
        }
        sendResponse({
          ok: true,
          pageId: payload.live.pageId,
          page: payload.result.page,
          cumulative: payload.result.cumulative,
          history: payload.result.history
        });
      })
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "dcb.stats.get") {
    const tabId = Number.isInteger(message.tabId) ? message.tabId : sender?.tab?.id;
    const pageKey = Number.isInteger(tabId) ? blockStatsSessionKey(tabId) : "";
    const checkpointKey = Number.isInteger(tabId) ? blockStatsCheckpointKey(tabId) : "";
    const localDefaults = {
      [BLOCK_STATS_TOTAL_KEY]: emptyBlockStats(),
      [BLOCK_STATS_HISTORY_KEY]: null
    };
    if (checkpointKey) localDefaults[checkpointKey] = null;
    Promise.all([
      pageKey ? chrome.storage.session.get(pageKey).catch(() => ({})) : Promise.resolve({}),
      // 읽기 오류를 정상적인 0 통계처럼 표시하지 않는다. 호출자가 기존 화면을 유지할 수 있게 실패로 응답한다.
      chrome.storage.local.get(localDefaults)
    ]).then(([pageStored, localStored]) => {
      const durablePageValue = checkpointKey ? localStored[checkpointKey] : null;
      const storedPageValue = normalizePageId(durablePageValue?.pageId)
        ? durablePageValue
        : (pageKey ? pageStored[pageKey] : null);
      const storedPage = normalizeBlockStats(storedPageValue);
      const memoryPage = Number.isInteger(tabId) ? pageBlockStats.get(tabId) : null;
      const page = memoryPage && memoryPage.total >= storedPage.total ? normalizeBlockStats(memoryPage) : storedPage;
      if (Number.isInteger(tabId)) {
        pageBlockStats.set(tabId, page);
        const storedToken = normalizePageId(storedPageValue?.pageId);
        if (storedToken && !pageBlockTokens.get(tabId)) pageBlockTokens.set(tabId, storedToken);
      }
      sendResponse({
        ok: true,
        page,
        cumulative: normalizeBlockStats(localStored[BLOCK_STATS_TOTAL_KEY]),
        history: normalizeBlockStatsHistory(localStored[BLOCK_STATS_HISTORY_KEY]),
        installedVersion: normalizePublishedVersion(chrome.runtime.getManifest().version)
      });
    }).catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "dcb.release.status") {
    refreshReleaseStatusAndBadge()
      .then((result) => sendResponse({ ok: true, ...(result || {}) }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message?.type === "dcb.updateNotice.consume") {
    const version = normalizePublishedVersion(message.version);
    if (!version) {
      sendResponse({ ok: false, show: false });
      return;
    }
    updateNoticeMutationQueue = updateNoticeMutationQueue.then(async () => {
      const stored = await chrome.storage.local.get({ [UPDATE_NOTICE_SEEN_VERSION_KEY]: "" });
      const seenVersion = normalizePublishedVersion(stored[UPDATE_NOTICE_SEEN_VERSION_KEY]);
      if (seenVersion === version) return { ok: true, show: false };
      await chrome.storage.local.set({ [UPDATE_NOTICE_SEEN_VERSION_KEY]: version });
      await chrome.storage.local.remove(UPDATE_NOTICE_KEY);
      return { ok: true, show: true };
    }, async () => ({ ok: false, show: false }));
    updateNoticeMutationQueue
      .then((result) => sendResponse(result || { ok: false, show: false }))
      .catch(() => sendResponse({ ok: false, show: false }));
    return true;
  }
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === "loading") {
    // loading 이벤트에서 tab.url은 이전 문서 주소일 수 있다.
    // 명시적인 새 URL이 비지원 페이지일 때만 지우고, DCInside 문서 경계는 pageStart/PAGE_ID가 맡는다.
    if (changeInfo.url && !isStatsSupportedUrl(changeInfo.url)) {
      void queueBlockStatsMutation(() => resetPageBlockStats(tabId)).catch(() => {});
    }
    return;
  }

  if (changeInfo.status === "complete") {
    const currentUrl = tab?.url || changeInfo.url || "";
    if (!isStatsSupportedUrl(currentUrl)) {
      void queueBlockStatsMutation(() => resetPageBlockStats(tabId)).catch(() => {});
      return;
    }
    // 초기 push가 누락돼도 로딩 완료 시 실제 content script 스냅샷으로 한 번 복구한다.
    void reconcileLiveBlockStats(tabId).catch(() => {});
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  const timer = actionBadgeTimers.get(tabId);
  if (timer) clearTimeout(timer);
  actionBadgeTimers.delete(tabId);
  // 진행 중인 mutation 뒤에서 정리해야 완료된 쓰기가 제거된 체크포인트를 되살리지 않는다.
  void queueBlockStatsMutation(async () => {
    pageBlockStats.delete(tabId);
    pageBlockTokens.delete(tabId);
    await Promise.all([
      chrome.storage.session.remove(blockStatsSessionKey(tabId)).catch(() => {}),
      chrome.storage.local.remove(blockStatsCheckpointKey(tabId)).catch(() => {})
    ]);
  }).catch(() => {});
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  // 탭 전환 시에도 DOM을 다시 훑는 대신 content script가 보관한 스냅샷을 받아 배지를 복구한다.
  void reconcileLiveBlockStats(tabId)
    .then((result) => {
      if (!result) return setCountBadge(tabId);
      return null;
    })
    .catch(() => setCountBadge(tabId));
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "dcb.accountSignal") return;

  const uid = normalizeAccountSignalUid(message.uid);
  const token = normalizeAccountSignalToken(message.token);
  if (!uid || !token || !(accountSignalSenderAllowed(sender) || mobileGalleryScope(sender))) {
    sendResponse({
      ok: false,
      status: 0,
      reason: "INVALID_REQUEST",
      retryAfterMs: 60 * 60 * 1000
    });
    return;
  }

  enqueueAccountSignal(uid, token)
    .then((result) => sendResponse(result))
    .catch((error) => sendResponse({
      ok: false,
      status: 0,
      reason: error?.message || "REQUEST",
      retryAfterMs: 60 * 60 * 1000
    }));

  return true;
});

/* ───── 자동 새로고침: 모든 창·탭의 요청 시작 간격 조정 ───── */
let autoRefreshLastRequestAt = 0;
let autoRefreshPermitQueue = Promise.resolve();

let autoRefreshGuardReady;
function ensureAutoRefreshGuardReady() {
  if (!autoRefreshGuardReady) {
    autoRefreshGuardReady = (async () => {
      try {
        const stored = await chrome.storage.session.get({ [AUTO_REFRESH_GUARD_KEY]: 0 });
        const storedAt = Math.max(0, Number(stored[AUTO_REFRESH_GUARD_KEY]) || 0);
        autoRefreshLastRequestAt = storedAt <= Date.now() ? storedAt : 0;
      } catch (_) {
        autoRefreshLastRequestAt = 0;
      }
    })();
  }
  return autoRefreshGuardReady;
}

function autoRefreshSenderAllowed(sender) {
  try {
    const source = new URL(String(sender?.url || sender?.tab?.url || ""));
    return /^https?:$/.test(source.protocol)
      && source.hostname === "gall.dcinside.com"
      && /^\/(?:board|mgallery\/board|mini\/board|person\/board)\/lists(?:\/|$)/.test(source.pathname)
      && !!source.searchParams.get("id");
  } catch (_) {
    return false;
  }
}

async function grantAutoRefreshPermit() {
  await ensureAutoRefreshGuardReady();

  const now = Date.now();
  if (autoRefreshLastRequestAt > now) autoRefreshLastRequestAt = 0;
  const retryAfterMs = AUTO_REFRESH_MIN_INTERVAL_MS - (now - autoRefreshLastRequestAt);
  if (retryAfterMs > 0) {
    return {
      ok: true,
      granted: false,
      retryAfterMs
    };
  }

  autoRefreshLastRequestAt = now;
  try {
    await chrome.storage.session.set({ [AUTO_REFRESH_GUARD_KEY]: now });
  } catch (_) {
    // 현재 서비스 워커의 메모리 값으로 요청 간격을 계속 지킨다.
  }
  return {
    ok: true,
    granted: true,
    grantedAt: now
  };
}

globalThis.DCBStartMonitor?.(enqueueAutoRefreshPermit);

function enqueueAutoRefreshPermit() {
  const task = autoRefreshPermitQueue.then(grantAutoRefreshPermit, grantAutoRefreshPermit);
  autoRefreshPermitQueue = task.catch(() => {});
  return task;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "dcb.autoRefreshPermit") return;

  if (!autoRefreshSenderAllowed(sender)) {
    sendResponse({ ok: false, reason: "INVALID_REQUEST" });
    return;
  }

  enqueueAutoRefreshPermit()
    .then(sendResponse)
    .catch((error) => sendResponse({
      ok: false,
      reason: error?.message || "REQUEST"
    }));

  return true;
});

/* ───── 공통 HTML fetch 브릿지: 미리보기에서 모바일 글/댓글 HTML을 가져오기 위함 ───── */
const DCB_FETCH_ALLOWED_HOSTS = new Set([
  "gall.dcinside.com",
  "gallog.dcinside.com",
  "m.dcinside.com",
  "www.dcinside.com",
  "search.dcinside.com"
]);
const DCB_FETCH_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const dcbReadRequests = new Map();
// Hover delays above five seconds also pace new articles across tabs.
const DCB_LITE_MIN_GAP_MS = 5000;
const DCB_LITE_BACKOFF_MS = 120000;
let dcbPreviewLastReadAt = 0;
let dcbLiteCooldownUntil = 0;
const DCB_LITE_SESSION_KEY = 'dcbPreviewLiteGuardV1';
// MV3 workers can be suspended before a two-minute backoff expires.
const dcbLiteGuardReady = chrome.storage?.session?.get
  ? Promise.resolve(chrome.storage.session.get(DCB_LITE_SESSION_KEY)).then(stored => {
      const guard = stored?.[DCB_LITE_SESSION_KEY];
      dcbPreviewLastReadAt = Math.max(dcbPreviewLastReadAt, Number(guard?.lastReadAt) || 0);
      dcbLiteCooldownUntil = Math.max(dcbLiteCooldownUntil, Number(guard?.cooldownUntil) || 0);
    }).catch(() => {}) : null;
function dcbPersistLiteGuard(){
  if (!chrome.storage?.session?.set) return;
  void Promise.resolve(chrome.storage.session.set({[DCB_LITE_SESSION_KEY]:{
    lastReadAt:dcbPreviewLastReadAt,cooldownUntil:dcbLiteCooldownUntil
  }})).catch(() => {});
}
async function dcbLiteHoverDelayOnly(){
  try {
    const settings = await chrome.storage.sync.get('previewLiteDelay');
    return DCBSettingsSchema.usesLiteHoverDelayOnly(settings.previewLiteDelay);
  } catch (_) {
    return false;
  }
}

// Wake waiting reads when an actual fetch finishes, without a polling delay.
// Pending checks don't occupy a network slot or block one another.
const dcbReadWaiters = new Set();
function dcbReadBusy(){
  return [...dcbReadRequests.values()].some(entry => entry.active && !entry.controller.signal.aborted);
}
function dcbWaitForReadSlot(signal,ms){
  return new Promise(resolve => {
    function finish(){
      clearTimeout(timer);
      signal.removeEventListener('abort',finish);
      dcbReadWaiters.delete(finish);
      resolve();
    }
    const timer = setTimeout(finish,ms);
    signal.addEventListener('abort',finish,{once:true});
    dcbReadWaiters.add(finish);
  });
}
function dcbReadAllowed(target, method, body = '') {
  if (!/^https?:$/.test(target.protocol) || target.username || target.password || target.port) return false;
  if (target.hostname === 'gall.dcinside.com') {
    if (/^\/(?:mgallery\/|mini\/|person\/)?board\/view\/?$/.test(target.pathname)) {
      return method === 'GET' && /^[a-zA-Z0-9_]+$/.test(target.searchParams.get('id') || '') && /^[1-9]\d*$/.test(target.searchParams.get('no') || '');
    }
    if (/^\/board\/comment\/?$/.test(target.pathname) && ['GET','POST'].includes(method)) {
      const fields = method === 'POST' ? new URLSearchParams(body) : target.searchParams;
      const allowed = new Set(['id','no','cmt_id','cmt_no','focus_cno','focus_pno','e_s_n_o','comment_page','sort','prevCnt','board_type','_GALLTYPE_','secret_article_key','clean','nptest']);
      return [...fields.keys()].every(key => allowed.has(key) && fields.getAll(key).length === 1)
        && /^[a-zA-Z0-9_]+$/.test(fields.get('id') || '') && /^[1-9]\d*$/.test(fields.get('no') || '');
    }
  }
  return method === 'GET' && target.hostname === 'm.dcinside.com'
    && /^\/(?:board\/(?:[a-zA-Z0-9_]+\/)?|mini\/|person\/)?[a-zA-Z0-9_]+\/[1-9]\d*\/?$/.test(target.pathname);
}

async function dcbReadBoundedText(response) {
  if (Number(response.headers.get('content-length')) > DCB_FETCH_MAX_RESPONSE_BYTES) throw new Error('응답 크기 제한을 초과했습니다.');
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '', size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > DCB_FETCH_MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error('응답 크기 제한을 초과했습니다.'); }
      text += decoder.decode(value, {stream:true});
    }
    return text + decoder.decode();
  } finally { reader.releaseLock(); }
}

async function dcbFetchDcinsideHtml(rawUrl, options = {}) {
  let target;
  try {
    target = new URL(String(rawUrl || ""));
  } catch (_) {
    return { ok: false, status: 0, error: "잘못된 URL입니다.", text: "" };
  }

  if (!DCB_FETCH_ALLOWED_HOSTS.has(target.hostname)) {
    return { ok: false, status: 0, error: "허용되지 않은 호스트입니다.", text: "" };
  }

  if (!/^https?:$/.test(target.protocol)) {
    return { ok: false, status: 0, error: "지원하지 않는 프로토콜입니다.", text: "" };
  }

  const method = String(options.method || "GET").toUpperCase();
  if (String(options.body || '').length > 16384 || !dcbReadAllowed(target, method, String(options.body || ''))) {
    return {ok:false,status:0,error:'허용되지 않은 읽기 요청입니다.',text:''};
  }
  if (["/board/forms/comment_submit", "/board/comment/comment_delete_submit"].includes(target.pathname.replace(/\/$/, ""))) {
    return { ok: false, status: 0, error: "댓글 등록은 전용 작성 경로에서만 가능합니다.", text: "" };
  }
  if (!/^(GET|POST)$/.test(method)) {
    return { ok: false, status: 0, error: "지원하지 않는 요청 방식입니다.", text: "" };
  }

  const headers = new Headers();
  headers.set("Accept", options.accept || "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
  headers.set("Accept-Language", "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7");

  const extraHeaders = options.headers && typeof options.headers === "object" ? options.headers : {};
  Object.entries(extraHeaders).forEach(([name, value]) => {
    const key = String(name || "").toLowerCase();
    if (!["content-type", "x-requested-with", "accept", "accept-language"].includes(key)) return;
    headers.set(name, String(value));
  });

  const requestInit = {
    method,
    credentials: "include",
    cache: options.cache === "reload" ? "reload" : "default",
    redirect: "error",
    headers
  };
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DCB_FETCH_TIMEOUT_MS);
  let detachExternalAbort = null;
  if (options.signal && typeof options.signal.addEventListener === "function") {
    const abortFromExternal = () => controller.abort();
    if (options.signal.aborted) controller.abort();
    else {
      options.signal.addEventListener("abort", abortFromExternal, { once: true });
      detachExternalAbort = () => options.signal.removeEventListener("abort", abortFromExternal);
    }
  }
  requestInit.signal = controller.signal;

  if (method === "POST") requestInit.body = String(options.body || "");
  if (options.referrer) {
    try {
      const ref = new URL(String(options.referrer));
      if (DCB_FETCH_ALLOWED_HOSTS.has(ref.hostname)) requestInit.referrer = ref.href;
    } catch (_) {}
  }

  let received = false;
  try {
    const response = await fetch(target.href, requestInit);
    received = true;
    const text = await dcbReadBoundedText(response);
    return {
      ok: response.ok,
      status: response.status,
      finalUrl: response.url,
      text,
      error: response.ok ? "" : `HTTP ${response.status}`
    };
  } catch (error) {
    const message = error?.name === "AbortError"
      ? "DCinside 응답 시간이 초과되었습니다."
      : (error?.message || String(error));
    return {
      ok: false,
      status: 0,
      networkFailure: !received && !options.signal?.aborted && (error?.name === "AbortError" || error?.name === "TypeError"),
      error: message === "Failed to fetch"
        ? "DCinside HTML fetch가 차단되었습니다. manifest의 connect-src/host_permissions를 확인하세요."
        : message,
      text: ""
    };
  } finally {
    clearTimeout(timeoutId);
    detachExternalAbort?.();
    controller.abort(); // Also stop an oversized response whose body was unread.
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!['dcb.fetchText','dcb.cancelFetch'].includes(msg?.type)) return;

  if (!accountSignalSenderAllowed(sender) || sender.id !== chrome.runtime.id || !Number.isInteger(sender.tab?.id)
    || !Number.isInteger(sender.frameId) || !/^[a-f0-9-]{36}$/.test(msg.requestId || '')) {
    sendResponse({ ok: false, status: 0, error: "허용되지 않은 요청 출처입니다.", text: "" });
    return;
  }

  const owner = `${sender.tab.id}:${sender.frameId}:${sender.documentId || sender.url}`;
  const key = `${owner}:${msg.requestId}`;
  if (msg.type === 'dcb.cancelFetch') {
    dcbReadRequests.get(key)?.controller.abort();
    sendResponse({ok:true}); return;
  }
  if (dcbReadRequests.has(key) || [...dcbReadRequests.values()].filter(entry => entry.owner === owner).length >= 8) {
    sendResponse({ok:false,status:0,error:'동시 요청 제한입니다.',text:''}); return;
  }
  const lite = msg.previewLite === true;
  let liteArticle = false;
  if (lite) {
    let target;
    try { target = new URL(msg.url); } catch (_) {}
    const method = msg.method || 'GET';
    const article = target && /^\/(?:mgallery\/|mini\/|person\/)?board\/view\/?$/.test(target.pathname) && method === 'GET';
    const fields = new URLSearchParams(msg.body || '');
    let ref;
    try { ref = new URL(msg.referrer); } catch (_) {}
    const comments = target && /^\/board\/comment\/?$/.test(target.pathname) && method === 'POST' && !target.search
      && ref?.protocol === 'https:' && ref.hostname === 'gall.dcinside.com' && dcbReadAllowed(ref,'GET')
      && /^\/(?:mgallery\/|mini\/|person\/)?board\/view\/?$/.test(ref.pathname)
      && fields.get('id') === ref.searchParams.get('id') && fields.get('no') === ref.searchParams.get('no')
      && /^[1-9]\d{0,5}$/.test(fields.get('comment_page') || '');
    if (sender.frameId !== 0 || !target || target.protocol !== 'https:' || target.hostname !== 'gall.dcinside.com'
      || !(article || comments) || String(msg.body || '').length > 16384 || !dcbReadAllowed(target, method, msg.body || '')) {
      sendResponse({ok:false,status:0,error:'허용되지 않은 라이트 미리보기 요청입니다.',text:''}); return;
    }
    liteArticle = Boolean(article);
  }
  const controller = new AbortController();
  const entry = {owner, tabId:sender.tab.id, controller, active:false};
  dcbReadRequests.set(key, entry);
  const run = async () => {
    try {
      if (lite) {
        if (dcbLiteGuardReady) await dcbLiteGuardReady;
        const hoverOnly = liteArticle && msg.previewLiteInstant === true && await dcbLiteHoverDelayOnly();
        if (hoverOnly) {
          const deadline = Date.now() + 15000;
          while (!controller.signal.aborted && Date.now() >= dcbLiteCooldownUntil && dcbReadBusy()) {
            const remaining = deadline - Date.now();
            if (remaining <= 0) {
              sendResponse({ok:false,status:0,liteBusy:true,text:''}); return;
            }
            await dcbWaitForReadSlot(controller.signal,remaining);
          }
        }
        if (controller.signal.aborted) { sendResponse({ok:false,status:0,error:'요청 취소',text:''}); return; }
        const now = Date.now();
        if (now < dcbLiteCooldownUntil) {
          sendResponse({ok:false,status:0,liteCooldownMs:dcbLiteCooldownUntil-now,error:'미리보기 사용 불가',text:''}); return;
        }
        // Validated read-only comments are a continuation of an open article,
        // not a new hover read. Fetch them without artificial pacing.
        if (liteArticle && !hoverOnly) {
          const gap = DCB_LITE_MIN_GAP_MS - (now - dcbPreviewLastReadAt);
          const busy = dcbReadBusy();
          if (gap > 0 || busy) {
            sendResponse({ok:false,status:0,error:'미리보기 대기',liteBusy:busy && gap<=0,liteGateWaitMs:Math.max(gap,busy?500:0,50),text:''}); return;
          }
        }
      }
      entry.active = true;
      dcbPreviewLastReadAt = Date.now();
      if (lite) dcbPersistLiteGuard();
      const result = await dcbFetchDcinsideHtml(msg.url, {
        signal: controller.signal, cache: msg.cache, method: msg.method, body: msg.body,
        headers: msg.headers, accept: msg.accept, referrer: msg.referrer
      });
      if ([403, 429, 503].includes(result.status)) {
        dcbLiteCooldownUntil = Date.now() + DCB_LITE_BACKOFF_MS;
        dcbPersistLiteGuard();
      }
      sendResponse(result);
    } catch(error) {
      sendResponse({ok:false,status:0,error:error?.message || String(error),text:''});
    } finally {
      dcbReadRequests.delete(key);
      if (entry.active) for (const wake of dcbReadWaiters) wake();
    }
  };
  void run();

  return true;
});

chrome.tabs.onRemoved.addListener(tabId => {
  for (const [key, entry] of dcbReadRequests) if (entry.tabId === tabId) { entry.controller.abort(); dcbReadRequests.delete(key); }
});
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== 'loading') return;
  for (const [key, entry] of dcbReadRequests) if (entry.tabId === tabId) { entry.controller.abort(); dcbReadRequests.delete(key); }
});


/* ───── 실베 원출처 확인: 서버 부하를 피하기 위해 전역 단일 큐 + 최소 요청 간격 적용 ───── */
const DCBEST_SOURCE_MAIN_MIN_INTERVAL_MS = 850;
const DCBEST_SOURCE_MAIN_JITTER_MS = 550;
const DCBEST_SOURCE_LIST_MIN_INTERVAL_MS = 1250;
const DCBEST_SOURCE_LIST_JITTER_MS = 750;
// 새 페이지의 첫 확인은 이전 페이지 pacing을 그대로 상속하지 않는다.
// 단, 연속 페이지 이동으로 서버를 두드리지 않도록 전역 최소 간격은 유지한다.
const DCBEST_SOURCE_NEW_PAGE_MIN_GAP_MS = 350;
const DCBEST_SOURCE_NEW_PAGE_JITTER_MS = 120;
const DCBEST_SOURCE_MAIN_FIRST_GAP_MS = 120;
const DCBEST_SOURCE_MAIN_FIRST_JITTER_MS = 80;
const DCBEST_SOURCE_BURST_LIMIT = 7;
const DCBEST_SOURCE_BURST_PAUSE_MIN_MS = 1800;
const DCBEST_SOURCE_BURST_PAUSE_JITTER_MS = 800;
const DCBEST_SOURCE_BACKOFF_MS = 120_000;
const DCBEST_SOURCE_SESSION_KEY = "dcbDcbestSourceGuardV1";
let dcbestSourceQueue = Promise.resolve();
let dcbestSourceBurstCount = 0;
const dcbestSourcePageByTab = new Map();
let dcbestSourceGuard = {
  lastRequestAt: 0,
  cooldownUntil: 0
};

let dcbestSourceGuardReady;
function ensureDcbestSourceGuardReady() {
  if (!dcbestSourceGuardReady) {
    dcbestSourceGuardReady = (async () => {
      try {
        const stored = await chrome.storage.session.get({ [DCBEST_SOURCE_SESSION_KEY]: dcbestSourceGuard });
        const value = stored?.[DCBEST_SOURCE_SESSION_KEY];
        if (value && typeof value === "object") {
          dcbestSourceGuard = {
            lastRequestAt: Math.max(0, Number(value.lastRequestAt) || 0),
            cooldownUntil: Math.max(0, Number(value.cooldownUntil) || 0)
          };
        }
      } catch (_) {}
    })();
  }
  return dcbestSourceGuardReady;
}

function persistDcbestSourceGuard() {
  void chrome.storage.session.set({
    [DCBEST_SOURCE_SESSION_KEY]: {
      lastRequestAt: dcbestSourceGuard.lastRequestAt,
      cooldownUntil: dcbestSourceGuard.cooldownUntil
    }
  });
}

function getDcbestSourcePacing(referrerUrl) {
  try {
    const source = new URL(String(referrerUrl || ""));
    if (source.hostname === "www.dcinside.com") {
      return {
        minIntervalMs: DCBEST_SOURCE_MAIN_MIN_INTERVAL_MS,
        jitterMs: DCBEST_SOURCE_MAIN_JITTER_MS
      };
    }
  } catch (_) {}

  return {
    minIntervalMs: DCBEST_SOURCE_LIST_MIN_INTERVAL_MS,
    jitterMs: DCBEST_SOURCE_LIST_JITTER_MS
  };
}

function dcbestSourceSenderAllowed(sender) {
  try {
    const source = new URL(String(sender?.url || sender?.tab?.url || ""));
    if (source.protocol !== "https:") return false;
    if (source.hostname === "www.dcinside.com") return true;
    if (source.hostname !== "gall.dcinside.com") return false;
    return /^\/board\/(?:lists|view)\/?$/i.test(source.pathname)
      && String(source.searchParams.get("id") || "").trim().toLowerCase() === "dcbest";
  } catch (_) {
    return false;
  }
}

function getDcbestSourceTabId(sender) {
  const id = sender?.tab?.id;
  return Number.isInteger(id) && id >= 0 ? id : -1;
}

function normalizeDcbestSourcePageToken(value) {
  const token = String(value || "").trim();
  return /^[a-z0-9._:-]{8,96}$/i.test(token) ? token : "";
}

function registerDcbestSourcePage(sender, rawToken) {
  const tabId = getDcbestSourceTabId(sender);
  const token = normalizeDcbestSourcePageToken(rawToken);
  if (tabId < 0 || !token) return null;

  const current = dcbestSourcePageByTab.get(tabId);
  if (!current || current.token !== token) {
    try { current?.controller?.abort(); } catch (_) {}
    const next = { token, hasFetched: false, updatedAt: Date.now(), controller: null };
    dcbestSourcePageByTab.set(tabId, next);
    return next;
  }

  current.updatedAt = Date.now();
  return current;
}

function isCurrentDcbestSourcePage(tabId, token) {
  if (tabId < 0 || !token) return true;
  return dcbestSourcePageByTab.get(tabId)?.token === token;
}

chrome.tabs?.onRemoved?.addListener((tabId) => {
  const state = dcbestSourcePageByTab.get(tabId);
  try { state?.controller?.abort(); } catch (_) {}
  dcbestSourcePageByTab.delete(tabId);
});

function decodeHtmlAttribute(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&#38;/g, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripHtmlTags(value) {
  return String(value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractDcbestSourceGallery(html) {
  const source = String(html || "");
  if (!source) return { gid: "", url: "" };

  const anchorPattern = /<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  let found;

  while ((match = anchorPattern.exec(source))) {
    const label = stripHtmlTags(match[3]);
    if (!DCBDcbestSettings.isOriginalLinkLabel(label)) continue;

    try {
      const href = decodeHtmlAttribute(match[2]);
      const target = new URL(href, "https://gall.dcinside.com/");
      if (target.origin !== "https://gall.dcinside.com" || target.username || target.password) continue;
      if (!/^\/(?:board|mgallery\/board|mini\/board|person\/board)\/view\/?$/i.test(target.pathname)) continue;
      const gid = String(target.searchParams.get("id") || "").trim().toLowerCase();
      if (target.searchParams.getAll("id").length === 1 && /^\d{1,12}$/.test(target.searchParams.get("no") || "")
          && gid !== "dcbest" && /^[a-z0-9_-]{1,100}$/i.test(gid)) {
        if (found && found.gid !== gid) return { gid: "", url: "" };
        found = { gid, url: target.href };
      }
    } catch (_) {}
  }

  return found || { gid: "", url: "" };
}

function normalizeDcbestPostUrl(rawUrl, expectedNo) {
  try {
    const target = new URL(String(rawUrl || ""));
    if (target.protocol !== "https:" || target.hostname !== "gall.dcinside.com") return "";
    if (!/^\/board\/view\/?$/i.test(target.pathname)) return "";
    if (String(target.searchParams.get("id") || "").trim().toLowerCase() !== "dcbest") return "";
    const no = String(target.searchParams.get("no") || "").trim();
    if (!/^\d{1,12}$/.test(no) || no !== String(expectedNo || "").trim()) return "";
    return target.href;
  } catch (_) {
    return "";
  }
}

async function resolveDcbestSourceGallery(no, rawUrl, referrerUrl, tabId = -1, pageToken = "") {
  await ensureDcbestSourceGuardReady();

  if (!isCurrentDcbestSourcePage(tabId, pageToken)) {
    return { ok: false, gid: "", stale: true, reason: "STALE_PAGE" };
  }

  const postNo = String(no || "").trim();
  if (!/^\d{1,12}$/.test(postNo)) {
    return { ok: false, gid: "", reason: "INVALID_NO" };
  }

  const postUrl = normalizeDcbestPostUrl(rawUrl, postNo);
  if (!postUrl) {
    return { ok: false, gid: "", reason: "INVALID_URL" };
  }

  const now = Date.now();
  if (dcbestSourceGuard.cooldownUntil > now) {
    return {
      ok: false,
      gid: "",
      rateLimited: true,
      retryAfterMs: dcbestSourceGuard.cooldownUntil - now
    };
  }

  const pacing = getDcbestSourcePacing(referrerUrl);
  const pageState = tabId >= 0 ? dcbestSourcePageByTab.get(tabId) : null;
  const isFirstRequestForPage = !!pageState
    && pageState.token === pageToken
    && !pageState.hasFetched;

  // 짧은 간격으로 체감 속도를 높이되, 일정 건수마다 한 번 쉬어
  // 장시간 연속 조회가 디시 서버에 누적되지 않게 한다.
  if (dcbestSourceBurstCount >= DCBEST_SOURCE_BURST_LIMIT) {
    const pause = DCBEST_SOURCE_BURST_PAUSE_MIN_MS
      + Math.floor(Math.random() * (DCBEST_SOURCE_BURST_PAUSE_JITTER_MS + 1));
    await new Promise((resolve) => setTimeout(resolve, pause));
    dcbestSourceBurstCount = 0;
    if (!isCurrentDcbestSourcePage(tabId, pageToken)) {
      return { ok: false, gid: "", stale: true, reason: "STALE_PAGE" };
    }
  }

  const pacedNow = Date.now();
  let isMainPage = false;
  try {
    isMainPage = new URL(String(referrerUrl || "")).hostname === "www.dcinside.com";
  } catch (_) {}

  // 메인 실베의 첫 항목은 화면 진입 직후 빠르게 분석을 시작한다.
  // 이후 요청은 기존 pacing을 그대로 사용하므로 연속 요청량은 증가시키지 않는다.
  const firstGapMs = isMainPage
    ? DCBEST_SOURCE_MAIN_FIRST_GAP_MS
    : DCBEST_SOURCE_NEW_PAGE_MIN_GAP_MS;
  const firstJitterMs = isMainPage
    ? DCBEST_SOURCE_MAIN_FIRST_JITTER_MS
    : DCBEST_SOURCE_NEW_PAGE_JITTER_MS;
  const minIntervalMs = isFirstRequestForPage
    ? Math.min(pacing.minIntervalMs, firstGapMs)
    : pacing.minIntervalMs;
  const jitterMs = isFirstRequestForPage
    ? Math.min(pacing.jitterMs, firstJitterMs)
    : pacing.jitterMs;
  const jitter = Math.floor(Math.random() * (jitterMs + 1));
  const earliest = dcbestSourceGuard.lastRequestAt + minIntervalMs + jitter;
  if (earliest > pacedNow) {
    await new Promise((resolve) => setTimeout(resolve, earliest - pacedNow));
  }

  if (!isCurrentDcbestSourcePage(tabId, pageToken)) {
    return { ok: false, gid: "", stale: true, reason: "STALE_PAGE" };
  }

  dcbestSourceGuard.lastRequestAt = Date.now();
  dcbestSourceBurstCount += 1;
  if (pageState && pageState.token === pageToken) pageState.hasFetched = true;
  persistDcbestSourceGuard();

  // 목록에 실제로 걸려 있던 실베 URL을 그대로 요청한다.
  // _dcbest/page 같은 컨텍스트 파라미터가 있으면 보존한다.
  const requestController = new AbortController();
  if (pageState && pageState.token === pageToken) pageState.controller = requestController;
  const result = await dcbFetchDcinsideHtml(postUrl, {
    cache: "default",
    referrer: referrerUrl || "https://www.dcinside.com/",
    signal: requestController.signal
  });
  if (pageState?.controller === requestController) pageState.controller = null;

  if (!isCurrentDcbestSourcePage(tabId, pageToken)) {
    return { ok: false, gid: "", stale: true, reason: "STALE_PAGE" };
  }

  if (result.status === 403 || result.status === 429) {
    dcbestSourceGuard.cooldownUntil = Date.now() + DCBEST_SOURCE_BACKOFF_MS;
    persistDcbestSourceGuard();
    return {
      ok: false,
      gid: "",
      rateLimited: true,
      retryAfterMs: DCBEST_SOURCE_BACKOFF_MS,
      status: result.status
    };
  }

  if (!result.ok) {
    return {
      ok: false,
      gid: "",
      status: result.status || 0,
      reason: result.error || "FETCH"
    };
  }

  const source = extractDcbestSourceGallery(result.text);
  if (!source.gid) {
    return {
      ok: false,
      gid: "",
      sourceUrl: "",
      status: result.status || 200,
      reason: "SOURCE_NOT_FOUND"
    };
  }

  return {
    ok: true,
    gid: source.gid,
    sourceUrl: source.url,
    status: result.status || 200
  };
}

// Extension settings pages can add and remove. The on-page action can only
// add, from a top-level Best tab. Serialize with settings import transactions.
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type !== "dcb.dcbestListChange") return;
  const id = DCBDcbestSettings.galleryId(message.id);
  const options = sender.url?.split("#")[0] === chrome.runtime.getURL("src/ui/options/options.html");
  const onBest = sender.frameId === 0 && Number.isInteger(sender.tab?.id)
    && dcbestSourceSenderAllowed(sender) && new URL(sender.url).hostname === "gall.dcinside.com";
  if (sender.id !== chrome.runtime.id || !id || typeof message.add !== "boolean"
      || !(options || (onBest && message.add))) {
    respond({ ok: false });
    return;
  }
  const job = settingsMutationQueue.then(async () => {
    const stored = await chrome.storage.sync.get({ dcbestBlockedIds: [], dcbestFilterEnabled: false });
    const ids = DCBDcbestSettings.galleryList(stored.dcbestBlockedIds);
    const changed = ids.includes(id) !== message.add;
    if (changed) {
      const next = message.add ? [...ids, id] : ids.filter(item => item !== id);
      await chrome.storage.sync.set({ dcbestBlockedIds: next });
    }
    return { ok: true, changed, enabled: stored.dcbestFilterEnabled === true };
  });
  settingsMutationQueue = job.catch(() => {});
  job.then(respond, () => respond({ ok: false }));
  return true;
});

function enqueueDcbestSourceGallery(no, url, referrerUrl, tabId = -1, pageToken = "") {
  const task = dcbestSourceQueue.then(
    () => resolveDcbestSourceGallery(no, url, referrerUrl, tabId, pageToken),
    () => resolveDcbestSourceGallery(no, url, referrerUrl, tabId, pageToken)
  );
  dcbestSourceQueue = task.catch(() => {});
  return task;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "dcb.dcbestSource" && message?.type !== "dcb.dcbestSourcePage") return;

  if (!dcbestSourceSenderAllowed(sender)) {
    sendResponse({ ok: false, gid: "", reason: "INVALID_SENDER" });
    return;
  }

  if (message.type === "dcb.dcbestSourcePage") {
    const state = registerDcbestSourcePage(sender, message.pageToken);
    sendResponse({ ok: !!state });
    return;
  }

  const referrerUrl = String(sender?.url || sender?.tab?.url || "");
  const pageState = registerDcbestSourcePage(sender, message.pageToken);
  const tabId = getDcbestSourceTabId(sender);
  const pageToken = pageState?.token || normalizeDcbestSourcePageToken(message.pageToken);
  enqueueDcbestSourceGallery(message.no, message.url, referrerUrl, tabId, pageToken)
    .then(sendResponse)
    .catch((error) => sendResponse({
      ok: false,
      gid: "",
      reason: error?.message || String(error)
    }));

  return true;
});

/* ───── 사용자 즉시 차단/해제 ───── */
function matchingBlockedUserTokens(storedTokens, candidates) {
  const normalizedCandidates = globalThis.DCBUserBlockStore.normalizeList(candidates);
  const exactKeys = new Set(normalizedCandidates.map((value) => globalThis.DCBUserBlockStore.makeBlockKey(value)).filter(Boolean));
  const nickHaystacks = normalizedCandidates
    .filter((value) => /^nick\s*[:=]/i.test(value))
    .map((value) => value.replace(/^nick\s*[:=]\s*/i, "").toLowerCase());
  const seen = new Set();

  return (Array.isArray(storedTokens) ? storedTokens : []).filter((stored) => {
    const normalized = globalThis.DCBUserBlockStore.normalizeToken(stored);
    const key = globalThis.DCBUserBlockStore.makeBlockKey(normalized);
    if (!normalized || !key || seen.has(key)) return false;

    const nickNeedle = /^nick\s*[:=]/i.test(normalized)
      ? normalized.replace(/^nick\s*[:=]\s*/i, "").toLowerCase()
      : "";
    const matched = exactKeys.has(key)
      || (nickNeedle && nickHaystacks.some((haystack) => haystack.includes(nickNeedle)));
    if (matched) seen.add(key);
    return matched;
  });
}

async function toggleBlockedUserToken(token, candidates = []) {
  if (!globalThis.DCBUserBlockStore) {
    return {
      ok: false,
      reason: "STORAGE_ERROR",
      message: "사용자 차단 저장 모듈을 불러오지 못했습니다."
    };
  }

  const { userBlockEnabled = true } = await chrome.storage.sync.get({
    userBlockEnabled: true
  });

  const normalizedToken = globalThis.DCBUserBlockStore.normalizeToken(token);
  const normalizedCandidates = globalThis.DCBUserBlockStore.normalizeList([
    normalizedToken,
    ...(Array.isArray(candidates) ? candidates : [])
  ]);
  const storedTokens = await globalThis.DCBUserBlockStore.getAllTokens();
  const matchedTokens = candidates.length > 1 ? matchingBlockedUserTokens(storedTokens, normalizedCandidates) :
    storedTokens.filter(value => DCBUserBlockStore.makeBlockKey(value) === DCBUserBlockStore.makeBlockKey(normalizedToken));
  let res;

  if (matchedTokens.length) {
    res = await globalThis.DCBUserBlockStore.removeTokens(matchedTokens);
  } else {
    const added = await globalThis.DCBUserBlockStore.addToken(normalizedToken);
    res = {
      ...added,
      removed: false,
      blocked: !!added?.ok,
      action: added?.ok ? "blocked" : "unchanged"
    };
  }

  if (!res?.ok) {
    return res;
  }

  return {
    ...res,
    userBlockEnabled
  };
}

async function removeBlockedUserToken(token) {
  if (!globalThis.DCBUserBlockStore) {
    return {
      ok: false,
      reason: "STORAGE_ERROR",
      message: "사용자 차단 저장 모듈을 불러오지 못했습니다."
    };
  }

  return globalThis.DCBUserBlockStore.removeToken(token);
}

async function removeBlockedUserTokens(tokens) {
  if (!globalThis.DCBUserBlockStore) {
    return {
      ok: false,
      reason: "STORAGE_ERROR",
      message: "사용자 차단 저장 모듈을 불러오지 못했습니다."
    };
  }

  if (!Array.isArray(tokens) || !tokens.length || !tokens.every((value) => typeof value === "string")) {
    return {
      ok: false,
      reason: "INVALID_PAYLOAD",
      message: "차단 해제 목록 형식이 올바르지 않습니다."
    };
  }

  return globalThis.DCBUserBlockStore.removeTokens(tokens);
}

async function mutateUserBlockList(message) {
  if (!globalThis.DCBUserBlockStore) {
    return {
      ok: false,
      reason: "STORAGE_ERROR",
      message: "사용자 차단 저장 모듈을 불러오지 못했습니다."
    };
  }

  if (message.type === "dcb.memoPatch") return DCBUserBlockStore.patchMemos(message.entries);
  if (message.type === "dcb.scopedBlockEdit") return DCBUserBlockStore.editScoped(message);
  if (message.type === "dcb.recordsImport" || message.type === "dcb.recordsUndo") {
    return DCBUserBlockStore.importRecords(message, message.type === "dcb.recordsUndo");
  }
  if (message.type === "dcb.userBlockAdd") {
    return globalThis.DCBUserBlockStore.addToken(message.token);
  }

  if (message.type === "dcb.userBlockSetAll") {
    if (!Array.isArray(message.tokens) || !message.tokens.every((value) => typeof value === "string")) {
      return {
        ok: false,
        reason: "INVALID_PAYLOAD",
        message: "사용자 차단 목록 형식이 올바르지 않습니다."
      };
    }
    const tokens = await globalThis.DCBUserBlockStore.setAllTokens(message.tokens);
    return { ok: true, tokens, count: tokens.length };
  }

  if (message.type === "dcb.userBlockClear") {
    const tokens = await globalThis.DCBUserBlockStore.clearAllTokens();
    return { ok: true, tokens, count: 0 };
  }

  return { ok: false, reason: "UNKNOWN_ACTION", message: "지원하지 않는 사용자 차단 작업입니다." };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== "dcb.instantCtxBlock") return;

  queueUserBlockMutation(() => toggleBlockedUserToken(msg.token, msg.candidates))
    .then((res) => {
      const tabId = sender.tab?.id;

      if (!res.ok) {
        showActionBadge(tabId, "?");
        sendResponse(res);
        return;
      }

      showActionBadge(tabId, res.removed ? "−" : (res.userBlockEnabled ? "✔" : "OFF"));

      if (tabId) {
        const applyMessage = { type: "dcb.userBlockApply", token: res.token };
        const options = typeof sender.frameId === "number" ? { frameId: sender.frameId } : undefined;
        chrome.tabs.sendMessage(tabId, applyMessage, options, () => void chrome.runtime.lastError);
      }

      sendResponse(res);
    })
    .catch((error) => {
      showActionBadge(sender.tab?.id, "!");
      sendResponse({
        ok: false,
        reason: "ERROR",
        message: error?.message || String(error)
      });
    });

  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!["dcb.userBlockRemove", "dcb.userBlockRemoveMany"].includes(msg?.type)) return;

  const removeTask = msg.type === "dcb.userBlockRemoveMany"
    ? () => removeBlockedUserTokens(msg.tokens)
    : () => removeBlockedUserToken(msg.token);

  queueUserBlockMutation(removeTask)
    .then((res) => {
      const tabId = sender.tab?.id;

      if (!res?.ok) {
        showActionBadge(tabId, "!");
        sendResponse(res);
        return;
      }

      showActionBadge(tabId, "−");

      if (tabId && res.removed) {
        const applyMessage = { type: "dcb.userBlockApply", token: res.token };
        const options = typeof sender.frameId === "number" ? { frameId: sender.frameId } : undefined;
        chrome.tabs.sendMessage(tabId, applyMessage, options, () => void chrome.runtime.lastError);
      }

      sendResponse(res);
    })
    .catch((error) => {
      showActionBadge(sender.tab?.id, "!");
      sendResponse({
        ok: false,
        reason: "ERROR",
        message: error?.message || String(error)
      });
    });

  return true;
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "dcb.mobileGalleryBlock") {
    const scope = mobileGalleryScope(_sender);
    if (!scope || !["uid","nick","ip"].includes(msg.kind) || typeof msg.value !== "string") return;
    const rule = {targetType:msg.kind, value:msg.value, enabled:true};
    queueRecordsMutation(() => DCBUserBlockStore.editScoped({scope, rule, action:"add"}))
      .then(sendResponse, error => sendResponse({ok:false, message:error.message}));
    return true;
  }
  const records = ["dcb.recordsImport","dcb.recordsUndo","dcb.scopedBlockEdit"].includes(msg?.type);
  if (records && _sender.url?.split("#")[0] !== chrome.runtime.getURL("src/ui/options/options.html")) return;
  if (!records && !["dcb.memoPatch", "dcb.userBlockAdd", "dcb.userBlockSetAll", "dcb.userBlockClear"].includes(msg?.type)) return;

  (records ? queueRecordsMutation : queueUserBlockMutation)(() => mutateUserBlockList(msg))
    .then((result) => sendResponse(result))
    .catch((error) => {
      sendResponse({
        ok: false,
        reason: "ERROR",
        message: error?.message || String(error)
      });
    });

  return true;
});

/* ───── 우클릭 메뉴: 사용자 차단 / 영역 숨기기 선택 ───── */
chrome.contextMenus?.onClicked?.addListener((info, tab) => {
  if (info.menuItemId === USER_BLOCK_TOGGLE_CONTEXT_MENU_ID) {
    void persistUserBlockToggleFromContextMenu(info.checked === true);
    return;
  }

  if (!tab?.id) return;

  if (
    info.menuItemId === DCCON_BLOCK_ITEM_MENU_ID
    || info.menuItemId === DCCON_BLOCK_GROUP_MENU_ID
  ) {
    const message = {
      type: "dcb.dcconBlockContext",
      mode: info.menuItemId === DCCON_BLOCK_GROUP_MENU_ID ? "group" : "item"
    };
    const done = (res) => {
      if (chrome.runtime.lastError) {
        showActionBadge(tab.id, "?");
        return;
      }
      showActionBadge(tab.id, res?.ok ? "✔" : "!");
    };

    if (typeof info.frameId === "number") {
      chrome.tabs.sendMessage(tab.id, message, { frameId: info.frameId }, done);
    } else {
      chrome.tabs.sendMessage(tab.id, message, done);
    }

    return;
  }

  if (info.menuItemId === USER_BLOCK_CONTEXT_MENU_ID) {
    const message = { type: "dcb.legacyContextUserBlock" };
    const done = () => {
      if (chrome.runtime.lastError) showActionBadge(tab.id, "?");
    };

    if (typeof info.frameId === "number") {
      chrome.tabs.sendMessage(tab.id, message, { frameId: info.frameId }, done);
    } else {
      chrome.tabs.sendMessage(tab.id, message, done);
    }

    return;
  }

  if (info.menuItemId === USER_MEMO_CONTEXT_MENU_ID) {
    const message = { type: "dcb.userMemoOpenContext" };
    const done = (res) => {
      if (chrome.runtime.lastError) {
        showActionBadge(tab.id, "?");
        return;
      }
      showActionBadge(tab.id, res?.ok ? "📝" : "OFF");
    };

    if (typeof info.frameId === "number") {
      chrome.tabs.sendMessage(tab.id, message, { frameId: info.frameId }, done);
    } else {
      chrome.tabs.sendMessage(tab.id, message, done);
    }

    return;
  }

  if (info.menuItemId !== AREA_PICKER_MENU_ID) return;

  const done = (res) => {
    if (chrome.runtime.lastError) {
      showActionBadge(tab.id, "?");
      return;
    }

    if (res?.ok) {
      showActionBadge(tab.id, "✔");
    } else {
      showActionBadge(tab.id, "!");
    }
  };

  const message = { type: "dcb.areaPicker.blockContextTarget" };

  if (typeof info.frameId === "number") {
    chrome.tabs.sendMessage(tab.id, message, { frameId: info.frameId }, done);
  } else {
    chrome.tabs.sendMessage(tab.id, message, done);
  }
});

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});


function encodeImageBlockPayload(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

const imageByteInflight = new Map();
const imageByteQueue = [];
let imageByteActive = 0;

function normalizeImageBlockUrl(rawUrl) {
  try {
    const target = new URL(String(rawUrl || ""));
    const host = target.hostname.toLowerCase();
    const allowedHost = host === "dcinside.com"
      || host.endsWith(".dcinside.com")
      || host === "dcinside.co.kr"
      || host.endsWith(".dcinside.co.kr");
    return target.protocol === "https:" && allowedHost ? target.href : "";
  } catch (_) {
    return "";
  }
}

async function fetchImageBlockPayload(url) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), IMAGE_BYTES_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      credentials: "include",
      cache: "force-cache",
      signal: controller.signal
    });
    if (!response.ok) {
      return { success: false, error: `HTTP ${response.status}` };
    }

    const declaredSize = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredSize) && declaredSize > IMAGE_BYTES_MAX_SIZE) {
      return { success: false, error: "파일이 이미지 차단 확인 한도(25MB)를 초과했습니다." };
    }

    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    const allowedType = !contentType
      || contentType.startsWith("image/")
      || contentType.startsWith("video/")
      || contentType.startsWith("application/octet-stream");
    if (!allowedType) {
      return { success: false, error: "지원하지 않는 미디어 형식입니다." };
    }

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > IMAGE_BYTES_MAX_SIZE) {
      return { success: false, error: "파일이 이미지 차단 확인 한도(25MB)를 초과했습니다." };
    }

    return {
      success: true,
      data: encodeImageBlockPayload(buffer),
      contentType: contentType || "application/octet-stream"
    };
  } catch (error) {
    return {
      success: false,
      error: error?.name === "AbortError"
        ? "이미지 확인 시간이 초과되었습니다."
        : (error?.message || String(error))
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

function drainImageByteQueue() {
  while (imageByteActive < IMAGE_BYTES_MAX_CONCURRENCY && imageByteQueue.length) {
    const item = imageByteQueue.shift();
    imageByteActive += 1;
    fetchImageBlockPayload(item.url)
      .then(item.resolve)
      .catch((error) => item.resolve({ success: false, error: error?.message || String(error) }))
      .finally(() => {
        imageByteActive -= 1;
        drainImageByteQueue();
      });
  }
}

function enqueueImageBlockPayload(url) {
  const existing = imageByteInflight.get(url);
  if (existing) return existing;

  const task = new Promise((resolve) => {
    imageByteQueue.push({ url, resolve });
    drainImageByteQueue();
  });
  imageByteInflight.set(url, task);
  void task.finally(() => imageByteInflight.delete(url));
  return task;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "dcb.imageBytes") return;

  const url = normalizeImageBlockUrl(message.url);
  if (!url || !accountSignalSenderAllowed(sender)) {
    sendResponse({ success: false, error: "허용되지 않은 이미지 요청입니다." });
    return;
  }

  enqueueImageBlockPayload(url).then(sendResponse);

  return true;
});
