/* Family-only at 100%; native-size measurement is opt-in at non-default scale. */
(() => {
  if (!window.DCBFont || !globalThis.chrome?.storage?.sync) return;
  if (globalThis.__DCB_FONT_MANAGER__) return;
  globalThis.__DCB_FONT_MANAGER__ = true;

  const STYLE_ID = "dcb-page-font-style";
  const LINK_ID = DCBFont.PAGE_LINK_ID;
  const IS_LIST_PAGE = /\/board\/lists(?:\/|$)/.test(location.pathname);
  const LIST_TITLE = ".gall_list .gall_tit";
  const SIZE_ATTR = "data-dcb-font-size";
  const KEEP_ATTR = "data-dcb-font-keep";
  const ROOTS = DCBFont.PAGE_ROOTS;
  const TEXT_NODES = "p,div,span,a,b,strong,em,i,u,s,small,mark,code,pre,blockquote,ul,ol,li,h1,h2,h3,h4,h5,h6,td,th,font,label";
  const EXCLUDED = DCBFont.PAGE_EXCLUDED;
  let scaling = false;
  let conf = { ...DCBFont.STORAGE_DEFAULTS };
  let requestVersion = 0;
  let refreshTimer = null;
  const decorated = new Set();

  function ensureNode(id, tagName) {
    let node = document.getElementById(id);
    if (!node) {
      node = document.createElement(tagName);
      node.id = id;
      node.setAttribute("data-dcb-owned", "font-manager");
      (document.head || document.documentElement).appendChild(node);
    }
    return node;
  }

  function undecorate() {
    for (const node of decorated) {
      node.removeAttribute(SIZE_ATTR);
      node.removeAttribute(KEEP_ATTR);
    }
    decorated.clear();
  }

  function clearScale() {
    scaling = false;
    unsubscribeDomBus?.();
    unsubscribeDomBus = null;
    if (refreshTimer !== null) cancelAnimationFrame(refreshTimer);
    refreshTimer = null;
    document.getElementById(STYLE_ID)?.remove();
    undecorate();
  }

  function clearFont() {
    clearScale();
    DCBFont.clearPageFamily();
  }

  function refresh() {
    refreshTimer = null;
    if (!scaling || !document.documentElement) return;
    const style = ensureNode(STYLE_ID, "style");
    const earlyStyle = document.getElementById(DCBFont.PAGE_STYLE_ID);
    // Measure with our layer disabled, so nested em sizes never multiply again.
    style.disabled = true;
    if (earlyStyle) earlyStyle.disabled = true;
    undecorate();
    try {
      // Keep the existing inexpensive list-title scaling: only one native
      // title sample is measured. The preview / article roots are measured
      // individually at non-default scale, including author-supplied sizes.
      const scale = DCBFont.normalizeFontScale(conf.dcbFontScale) / 100;
      let listSizeRule = "";
      if (IS_LIST_PAGE) {
        const title = document.querySelector(LIST_TITLE);
        if (title) {
          const size = Number.parseFloat(getComputedStyle(title).fontSize);
          if (Number.isFinite(size) && size > 0) {
            listSizeRule = `${LIST_TITLE} { font-size:${Math.round(size * scale * 100) / 100}px !important; }`;
          }
        }
      }
      const candidates = new Set();
      const protectedNodes = new Set();
      for (const root of document.querySelectorAll(ROOTS)) {
        if (root.closest(EXCLUDED) || (IS_LIST_PAGE && root.closest(LIST_TITLE))) continue;
        candidates.add(root);
        for (const node of root.querySelectorAll(TEXT_NODES)) candidates.add(node);
        for (const node of root.querySelectorAll(EXCLUDED)) protectedNodes.add(node);
      }

      const measurements = [];
      const preserved = [];
      for (const node of candidates) {
        if (node.closest(EXCLUDED)) continue;
        const native = getComputedStyle(node);
        const size = Number.parseFloat(native.fontSize);
        if (!Number.isFinite(size) || size <= 0) continue;
        measurements.push([node, String(Math.round(size * 100) / 100)]);
      }
      for (const node of protectedNodes) {
        const native = getComputedStyle(node);
        preserved.push([node, native.fontFamily, native.fontSize, native.lineHeight]);
      }

      const sizes = new Set();
      for (const [node, size] of measurements) {
        node.setAttribute(SIZE_ATTR, size);
        decorated.add(node);
        sizes.add(size);
      }
      const keepRules = preserved.map(([node, family, size, lineHeight], index) => {
        node.setAttribute(KEEP_ATTR, String(index));
        decorated.add(node);
        return `[${KEEP_ATTR}="${index}"] { font-family:${family} !important; font-size:${size} !important; line-height:${lineHeight} !important; }`;
      });
      const sizeRules = [...sizes].map((size) =>
        `[${SIZE_ATTR}="${size}"] { font-size:${Math.round(Number(size) * scale * 100) / 100}px !important; }`
      );
      style.textContent = `
        ${listSizeRule}
        ${sizeRules.join("\n")}
          .write_div[${SIZE_ATTR}], .cmt_txtbox[${SIZE_ATTR}], .reply_txtbox[${SIZE_ATTR}],
          .usertxt[${SIZE_ATTR}], .dcbpv-html[${SIZE_ATTR}], .dcbpv-comment-body[${SIZE_ATTR}] {
            line-height:1.6 !important; overflow-wrap:anywhere;
          }
          .write_div [${SIZE_ATTR}], .cmt_txtbox [${SIZE_ATTR}], .reply_txtbox [${SIZE_ATTR}],
          .dcbpv-html [${SIZE_ATTR}], .dcbpv-comment-body [${SIZE_ATTR}] { line-height:1.6 !important; }
          .gall_list .gall_tit[${SIZE_ATTR}] { height:auto !important; line-height:1.5 !important; }
        ${keepRules.join("\n")}
      `;
    } finally {
      if (earlyStyle) earlyStyle.disabled = false;
      style.disabled = false;
    }
  }

  function scheduleRefresh() {
    if (!scaling || refreshTimer !== null) return;
    refreshTimer = requestAnimationFrame(refresh);
  }

  function isReadingMutation(node) {
    if (node?.nodeType !== 1) return false;
    const owner = node.closest("[data-dcb-owned]");
    // The actual preview overlay is extension-owned; its text must still scale.
    return (!owner || owner.dataset.dcbOwned === "preview") && !node.closest(EXCLUDED);
  }

  function handleDomMutations(records) {
    if (!scaling) return;
    const relevant = records.some((record) => {
      const target = record.target?.nodeType === 1 ? record.target : record.target?.parentElement;
      if (isReadingMutation(target) && (target.matches(ROOTS) || target.closest(ROOTS))) return true;
      if (record.type === "attributes") return false;
      return [...record.addedNodes, ...record.removedNodes].some((node) =>
        isReadingMutation(node) && (node.matches(ROOTS) || node.querySelector(ROOTS)));
    });
    if (relevant) {
      if (refreshTimer !== null) cancelAnimationFrame(refreshTimer);
      refreshTimer = null;
      refresh();
    }
  }

  let unsubscribeDomBus = null;
  function startDomWatch() {
    if (unsubscribeDomBus || !globalThis.DCBDomMutationBus) return;
    unsubscribeDomBus = globalThis.DCBDomMutationBus.subscribe(
      "font-manager",
      handleDomMutations,
      { types: ["childList", "attributes"], attributes: ["class", "style"], ignoreOwned: false }
    );
  }

  function applyFont(settings) {
    const previousScale = DCBFont.normalizeFontScale(conf.dcbFontScale);
    const wasScaling = scaling;
    conf = { ...DCBFont.STORAGE_DEFAULTS, ...settings };
    if (conf.dcbApplyFontToDc !== true) {
      clearFont();
      return;
    }
    DCBFont.applyPageFamily(DCBFont.getEffectiveFontFamily(conf));
    if (DCBFont.normalizeFontScale(conf.dcbFontScale) === 100) {
      clearScale();
      return;
    }
    scaling = true;
    startDomWatch();
    if (!wasScaling || previousScale !== DCBFont.normalizeFontScale(conf.dcbFontScale)) scheduleRefresh();
  }

  function loadAndApply() {
    const version = ++requestVersion;
    globalThis.DCBRuntimeSettingsCache.get(DCBFont.STORAGE_DEFAULTS, (settings) => {
      if (version !== requestVersion || chrome.runtime?.lastError) return;
      const bootstrapSettings = globalThis.DCBFontBootstrap?.getSettings?.();
      if (
        settings?.dcbApplyFontToDc !== true &&
        bootstrapSettings?.dcbApplyFontToDc === true &&
        globalThis.DCBRuntimeSettingsCache.source === "empty"
      ) return;
      applyFont(settings);
    });
  }

  // Reuse the synchronous bootstrap snapshot while storage is validated.
  const initialSettings = globalThis.DCBFontBootstrap?.getSettings();
  if (initialSettings?.dcbApplyFontToDc === true) applyFont(initialSettings);
  const startFontManager = () => loadAndApply();
  startFontManager();
  document.addEventListener("DOMContentLoaded", () => {
    if (conf.dcbApplyFontToDc === true && !document.getElementById(DCBFont.PAGE_STYLE_ID)) {
      DCBFont.applyPageFamily(DCBFont.getEffectiveFontFamily(conf));
    }
    scheduleRefresh();
  }, { once: true });
  window.addEventListener("resize", scheduleRefresh);
  document.addEventListener("load", (event) => {
    if (event.target?.tagName === "LINK" && event.target.id !== LINK_ID) scheduleRefresh();
  }, true);

  (globalThis.DCBRuntimeSettingsCache?.onChanged || chrome.storage.onChanged).addListener((changes, area) => {
    if (area !== "sync" || !Object.keys(DCBFont.STORAGE_DEFAULTS).some((key) => key in changes)) return;
    // OFF takes effect before any pending storage callback can restore old settings.
    if (changes.dcbApplyFontToDc && changes.dcbApplyFontToDc.newValue !== true) clearFont();
    const snapshot = globalThis.DCBRuntimeSettingsCache?.peek?.(DCBFont.STORAGE_DEFAULTS);
    if (snapshot) { ++requestVersion; applyFont(snapshot); }
    else loadAndApply();
  });
})();
