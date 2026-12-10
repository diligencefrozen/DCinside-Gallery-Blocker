/*
 * font-bootstrap.js
 *
 * Sticky, non-blocking first-paint font bridge.
 *
 * Goals:
 * - Never hold the site's first render for extension storage or Google Fonts.
 * - Reuse the last confirmed enabled font synchronously on the next navigation.
 * - Keep that sticky font until the user explicitly disables the font feature.
 * - Apply only font-family; explicit size scaling belongs to font-manager.js.
 */
(() => {
  "use strict";
  if (globalThis.__DCB_FONT_BOOTSTRAP__) return;
  globalThis.__DCB_FONT_BOOTSTRAP__ = true;

  const fontApi = window.DCBFont;
  const cache = globalThis.DCBRuntimeSettingsCache;
  const storage = (typeof browser !== "undefined" ? browser : chrome)?.storage;
  if (!fontApi || !cache || !storage) return;

  const STICKY_KEY = "dcbFontStickyV1";
  const STICKY_VERSION = 1;

  let conf = { ...fontApi.STORAGE_DEFAULTS };
  let requestVersion = 0;
  let stickyActive = false;
  let settingsReady = false;

  function normalizeSticky(settings = {}) {
    const merged = { ...fontApi.STORAGE_DEFAULTS, ...settings };
    return {
      version: STICKY_VERSION,
      enabled: merged.dcbApplyFontToDc === true,
      dcbFontFamily: fontApi.normalizeFontFamily(merged.dcbFontFamily) || fontApi.DEFAULT_FONT_FAMILY,
      dcbFontCustomFamily: fontApi.normalizeFontFamily(merged.dcbFontCustomFamily || ""),
      dcbFontScale: fontApi.normalizeFontScale(merged.dcbFontScale)
    };
  }

  function readSticky() {
    try {
      const raw = localStorage.getItem(STICKY_KEY);
      if (!raw) return null;
      const record = JSON.parse(raw);
      if (record?.version !== STICKY_VERSION || record?.enabled !== true) return null;
      return {
        ...fontApi.STORAGE_DEFAULTS,
        dcbApplyFontToDc: true,
        dcbFontFamily: record.dcbFontFamily,
        dcbFontCustomFamily: record.dcbFontCustomFamily,
        dcbFontScale: record.dcbFontScale
      };
    } catch (_) {
      return null;
    }
  }

  function writeSticky(settings) {
    const record = normalizeSticky(settings);
    try {
      if (!record.enabled) {
        localStorage.removeItem(STICKY_KEY);
        stickyActive = false;
        return;
      }
      localStorage.setItem(STICKY_KEY, JSON.stringify(record));
      stickyActive = true;
    } catch (_) {}
  }

  function clearEarlyFont({ clearSticky = false } = {}) {
    fontApi.clearPageFamily();
    if (clearSticky) {
      try { localStorage.removeItem(STICKY_KEY); } catch (_) {}
      stickyActive = false;
    }
  }

  function applyEarlyFont(settings, { persist = true } = {}) {
    conf = { ...fontApi.STORAGE_DEFAULTS, ...conf, ...settings };
    settingsReady = true;
    if (conf.dcbApplyFontToDc !== true) {
      clearEarlyFont({ clearSticky: persist });
      return;
    }

    if (persist) writeSticky(conf);
    fontApi.applyPageFamily(fontApi.getEffectiveFontFamily(conf));
  }

  function validateFromRuntime({ delay = 0 } = {}) {
    const version = ++requestVersion;
    const run = () => {
      if (version !== requestVersion) return;
      const hot = cache.peek(fontApi.STORAGE_DEFAULTS);
      if (hot) {
        if (stickyActive && hot.dcbApplyFontToDc !== true && cache.source === "empty") return;
        applyEarlyFont(hot);
        return;
      }
      cache.get(fontApi.STORAGE_DEFAULTS).then((settings) => {
        if (version !== requestVersion) return;
        // A transient cold-cache failure must not throw away a previously confirmed
        // sticky font. Only a real cached/sync state or an explicit storage change
        // is allowed to turn the feature off.
        if (stickyActive && settings?.dcbApplyFontToDc !== true && cache.source === "empty") return;
        applyEarlyFont(settings);
      }).catch(() => {});
    };
    if (delay > 0) setTimeout(run, delay);
    else queueMicrotask(run);
  }

  // Fast path: this is synchronous and performs no extension-storage IPC. Once a
  // font has been enabled on this DCinside origin, the same family is painted on
  // the next navigation immediately. Runtime storage is only a later validator.
  const sticky = readSticky();
  globalThis.DCBFontBootstrap = Object.freeze({
    getSettings: () => settingsReady ? { ...conf } : null,
    isReady: () => settingsReady
  });
  if (sticky) {
    stickyActive = true;
    applyEarlyFont(sticky, { persist: false });
    validateFromRuntime();
  } else {
    // First enable / first visit: do not make first paint wait. Resolve the shared
    // hot cache asynchronously and persist it for all following navigations.
    validateFromRuntime();
  }

  try {
    (globalThis.DCBRuntimeSettingsCache?.onChanged || storage.onChanged).addListener((changes, area) => {
      if (area !== "sync") return;
      let touched = false;
      const next = { ...conf };
      for (const key of Object.keys(fontApi.STORAGE_DEFAULTS)) {
        if (!(key in (changes || {}))) continue;
        touched = true;
        const change = changes[key];
        if (typeof change?.newValue === "undefined") next[key] = fontApi.STORAGE_DEFAULTS[key];
        else next[key] = change.newValue;
      }
      if (!touched) return;
      ++requestVersion;
      if (next.dcbApplyFontToDc !== true) {
        conf = { ...fontApi.STORAGE_DEFAULTS, ...next };
        settingsReady = true;
        clearEarlyFont({ clearSticky: true });
        return;
      }
      applyEarlyFont(next);
    });
  } catch (_) {}
})();
