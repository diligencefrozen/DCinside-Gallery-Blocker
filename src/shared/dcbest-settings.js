(() => {
  "use strict";
  if (globalThis.DCBDcbestSettings) return;

  function galleryId(value) {
    if (typeof value !== "string" || value.length > 2048) return "";
    let id = value.trim().toLowerCase();
    if (id.includes("/")) {
      try {
        const url = new URL(id);
        if (!["http:", "https:"].includes(url.protocol) || url.hostname !== "gall.dcinside.com"
            || url.username || url.password || url.port) return "";
        const board = /^\/(?:mgallery\/|mini\/|person\/)?board\/(?:lists|view)\/?$/.test(url.pathname);
        if (board && url.searchParams.getAll("id").length === 1) id = url.searchParams.get("id");
        else id = url.pathname.match(/^\/(?:mgallery\/|mini\/|person\/)?([a-z0-9_-]+)\/?$/)?.[1] || "";
      } catch (_) { return ""; }
    }
    return /^[a-z0-9_-]{1,100}$/.test(id) && id !== "dcbest" ? id : "";
  }

  function galleryList(value) {
    return Array.isArray(value) ? [...new Set(value.map(galleryId).filter(Boolean))] : [];
  }

  function normalizePatch(settings) {
    if ("dcbestFilterEnabled" in settings) settings.dcbestFilterEnabled = settings.dcbestFilterEnabled === true;
    if ("dcbestBlockedIds" in settings) settings.dcbestBlockedIds = galleryList(settings.dcbestBlockedIds);
    if ("userBlockReplyMode" in settings) settings.userBlockReplyMode = settings.userBlockReplyMode === "hide" ? "hide" : "show";
    return settings;
  }
  function isOriginalLinkLabel(label) {
    const text = String(label || "").trim();
    return /^\[\s*원본\s*보기\s*\]$/.test(text) || /^원본\s*보기(?:$|[\s:：»›↗▶→])/.test(text);
  }
  globalThis.DCBDcbestSettings = Object.freeze({ galleryId, galleryList, normalizePatch, isOriginalLinkLabel });
})();
