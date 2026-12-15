/*
 * feature-loader.js
 *
 * Firefox/Chromium common lazy feature loader.
 * The manifest only injects first-paint critical code. Optional Firefox features
 * are planned from the shared settings snapshot and injected in a handful of
 * batches. This keeps refresh work distributed without making every feature wait
 * for its own message/executeScript round trip.
 */
(() => {
  "use strict";
  if (globalThis.__DCB_FEATURE_LOADER__) return;
  globalThis.__DCB_FEATURE_LOADER__ = true;

  const api = typeof browser !== "undefined" ? browser : chrome;
  const cache = globalThis.DCBRuntimeSettingsCache;
  if (!cache) return;
  const loaded = new Set();
  let running = false;
  let rerun = false;
  // These switches decide which scripts to load. Changes to the contents
  // of block lists, memos and other data are handled by the loaded scripts.
  const configKeys = new Set(["dcbImageBlockConfig", "dcbImageAccountRules"]);
  const boardTools = ["screenImages","screenVideos","screenFocus","screenText","screenStealth","galleryProfiles","fontSizes","badgeColor","badgeFirst","badgeOrder","providerColor","memoColor","boardSearch","commentTools","boardBookmarks","mediaTools","gifControl","dcconInfo","similarImages","managerTools"];
  const writeTools = ['writeGuard','writeDrafts','writeCount','writeTemplate','writeImages'];
  const planKeys = [
    ...writeTools,
    ...boardTools,
    "conditionalEnabled", "enabled", "galleryBlockEnabled", "keywordBlockEnabled", "keywordHideEnabled",
    "showMemberIpInfo", "hideForeignIpEnabled", "hideAnonymousEnabled", "showUidBadge",
    "userMemoEnabled", "noticeBlockEnabled", "userBlockEnabled", "gamemecaBlockEnabled",
    "doryBlockEnabled", "hideDccon", "hideTextCon", "hideComment", "hideImgComment",
    "autoRefreshEnabled", "previewEnabled", "repeatCommentsEnabled", "builtinDcbestBlockEnabled",
    "dcbShowWriterActivity", "dcbApplyFontToDc", "linkWarnEnabled", "compactListEnabled", ...configKeys
  ];
  const planKeySet = new Set(planKeys);

  const isGall = location.hostname === "gall.dcinside.com";
  const isWww = location.hostname === "www.dcinside.com";
  const isSearch = location.hostname === "search.dcinside.com";
  const isBoard = isGall && /^\/(?:mgallery\/|mini\/|person\/)?board\/(?:lists|view)/.test(location.pathname);
  const isList = isGall && /^\/(?:mgallery\/|mini\/|person\/)?board\/lists/.test(location.pathname);
  const isView = isGall && /^\/(?:mgallery\/|mini\/|person\/)?board\/view/.test(location.pathname);

  function truthy(value, fallback = false) {
    return typeof value === "boolean" ? value : fallback;
  }

  function desired(settings) {
    const out = [];
    const add = (id, when = true, phase = "normal") => { if (when) out.push({ id, phase }); };

    // Small shared helper first. It is optional at first paint.
    add("block-stats", true, "visual");

    if (isBoard) {
      const galleryFilterOn = truthy(settings.galleryBlockEnabled, truthy(settings.enabled, true));
      const keywordCoreOn = settings.conditionalEnabled === true || galleryFilterOn || settings.keywordBlockEnabled === true || settings.keywordHideEnabled === true;
      const ipCoreOn = settings.showMemberIpInfo === true || settings.hideForeignIpEnabled === true || settings.hideAnonymousEnabled === true;
      add("keyword-core", keywordCoreOn, "critical");
      add("list-filter", keywordCoreOn, "critical");
      add("keyword-hider", settings.keywordHideEnabled === true, "visual");
      add("keyword-blocker", settings.keywordBlockEnabled === true, "visual");
      add("uid-badge", settings.showUidBadge === true, "visual");
      add("ip-core", ipCoreOn, "visual");
      add("member-ip", settings.showMemberIpInfo === true, "visual");
      add("user-memo", settings.userMemoEnabled === true, "normal");
      add("notice-cleaner", isList && settings.noticeBlockEnabled !== false, "critical");
      add("user-block", settings.userBlockEnabled !== false || isView, settings.userBlockEnabled !== false ? "critical" : "normal");
      add("foreign-anonymous", settings.hideForeignIpEnabled === true || settings.hideAnonymousEnabled === true, "normal");
      add("gamemeca", settings.gamemecaBlockEnabled === true, "normal");
      add("dory", settings.doryBlockEnabled === true, "normal");
      add("dccon", settings.hideDccon === true || settings.hideTextCon === true, "normal");
      add("comment-cleaner", isView && settings.hideComment === true, "normal");
      add("img-comment-cleaner", isView && settings.hideImgComment === true, "normal");
      add("repeat-comments", settings.repeatCommentsEnabled === true, "normal");
      add("board-tools", boardTools.some(key => !!settings[key]), "idle");
      add("auto-refresh", isList && settings.autoRefreshEnabled === true, "idle");
      add("image-blocker", settings.dcbImageBlockConfig?.enabled === true, "critical");
      add("image-tools", !globalThis.__DCB_ACCOUNT_ACTIVITY_BLOCKER__ && (settings.dcbShowWriterActivity === true || settings.dcbImageAccountRules?.enabled === true), settings.dcbImageAccountRules?.enabled === true ? "critical" : "idle");
      add("preview", settings.previewEnabled !== false, "background");
    }

    if (isGall) {
      add('write-tools', /^\/(?:mgallery\/|mini\/|person\/)?board\/write\/?$/.test(location.pathname) && writeTools.some(key=>settings[key]), 'idle');
      add("quick-block", settings.userBlockEnabled !== false, "idle");
      add("ctx-probe", settings.userBlockEnabled !== false || settings.userMemoEnabled === true, "idle");
    }

    add("dcbest-source", isWww || ((isList || isView) && new URLSearchParams(location.search).get("id") === "dcbest"), "idle");
    add("font", settings.dcbApplyFontToDc === true, "visual");
    add("link-blocker", settings.linkWarnEnabled === true, "background");
    add("area-picker", isGall || isWww || isSearch, "background");
    add("theme-bridge", isGall || isWww, "background");
    add("compact-list", isList && settings.compactListEnabled === true, "background");
    return out;
  }

  function waitFrame() {
    return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  }

  function waitIdle(timeout = 200) {
    return new Promise((resolve) => {
      if (typeof requestIdleCallback === "function") requestIdleCallback(() => resolve(), { timeout });
      else setTimeout(resolve, 24);
    });
  }

  async function waitForBatch(batch) {
    if (batch === "critical") return;
    if (batch === "visual") {
      await waitFrame();
      return;
    }
    if (batch === "normal") {
      await waitFrame();
      return;
    }
    if (batch === "idle") {
      await waitIdle(140);
      return;
    }
    if (batch === "background") {
      await waitIdle(240);
      return;
    }
    // preview is intentionally isolated because content_script.js is by far the
    // heaviest optional file. Keep it away from the author-badge/filter batches.
    await waitIdle(420);
  }

  function createBatches(items) {
    const batches = { critical: [], visual: [], normal: [], idle: [], background: [], preview: [] };
    for (const item of items) {
      if (!item || loaded.has(item.id)) continue;
      if (item.id === "preview") batches.preview.push(item);
      else if (item.phase === "critical") batches.critical.push(item);
      else if (item.phase === "visual") batches.visual.push(item);
      else if (item.phase === "normal") batches.normal.push(item);
      else if (item.phase === "idle") batches.idle.push(item);
      else batches.background.push(item);
    }
    return batches;
  }

  async function injectBatch(items, batch) {
    const pending = items.filter((item) => !loaded.has(item.id));
    if (!pending.length) return;
    await waitForBatch(batch);
    if (rerun) return;

    const features = pending.map((item) => item.id);
    const started = performance.now();
    try {
      const response = await api.runtime.sendMessage({
        type: "dcb:lazy-inject-batch",
        features
      });
      if (!response?.ok) return;
      const injected = Array.isArray(response.features) && response.features.length
        ? response.features
        : features;
      for (const id of injected) loaded.add(id);
      const elapsed = performance.now() - started;
      if (elapsed > 30) {
        console.debug(`[DCB perf] ${batch} batch (${injected.length}): ${elapsed.toFixed(1)}ms`);
      }
    } catch (error) {
      console.warn("[DCB] lazy feature batch injection failed:", batch, features, error);
    }
  }

  async function run() {
    if (running) { rerun = true; return; }
    running = true;
    try {
      do {
        rerun = false;
        const settings = await cache.get(planKeys);
        const batches = createBatches(desired(settings));
        await injectBatch(batches.critical, "critical");
        // Both groups wait for paint. Keep their file order in one Firefox
        // executeScript call, without a second frame and background round trip.
        await injectBatch([...batches.visual, ...batches.normal], "visual");
        await injectBatch(batches.idle, "idle");
        await injectBatch(batches.background, "background");
        await injectBatch(batches.preview, "preview");
      } while (rerun);
    } finally {
      running = false;
    }
  }

  run();

  try {
    (cache.onChanged || api.storage.onChanged).addListener((changes, area) => {
      if (area !== "sync") return;
      // Enabling a previously disabled feature injects it on the current page.
      // Loaded scripts already listen to settings changes and disable themselves.
      const needsPlan = Object.keys(changes || {}).some(key => {
        if (!planKeySet.has(key)) return false;
        const { oldValue, newValue } = changes[key];
        if (configKeys.has(key)) return (oldValue?.enabled === true) !== (newValue?.enabled === true);
        return oldValue !== newValue;
      });
      if (needsPlan) {
        rerun = true;
        if (!running) globalThis.DCBStartupScheduler.schedule("feature-loader-plan", run, "normal");
      }
    });
  } catch (_) {}
})();
