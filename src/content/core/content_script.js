// Gallery entry blocking is owned by access-guard.js on all gallery pages.
let previewEnabled = true;
let previewLiteEnabled = true;
let previewLiteDelay;
const PREVIEW_COMMENT_DEBUG = false;
window.isPreviewOpen ||= false;
window.isPreviewLiteOpen ||= false;

globalThis.DCBRuntimeSettingsCache.get({ previewEnabled: true, previewLiteEnabled: true, previewLiteDelay: globalThis.DCBSettingsSchema?.defaults.previewLiteDelay }, (settings) => {
  previewEnabled = settings.previewEnabled !== false;
  previewLiteEnabled = settings.previewLiteEnabled !== false;
  previewLiteDelay = settings.previewLiteDelay;
});
(globalThis.DCBRuntimeSettingsCache?.onChanged || chrome.storage.onChanged).addListener((changes, area) => {
  if (area === "sync" && changes.previewEnabled) previewEnabled = changes.previewEnabled.newValue !== false;
  if (area === "sync" && changes.previewLiteDelay) previewLiteDelay = changes.previewLiteDelay.newValue;
  if (area === "sync" && changes.previewLiteEnabled) previewLiteEnabled = changes.previewLiteEnabled.newValue !== false;
});

/* ───── 게시글 미리보기 ───── */
(function dcBlockPostPreview(){
  "use strict";

  const STYLE_ID = "dcb-preview-style";
  const OVERLAY_ID = "dcb-preview-overlay";
  const SHARE_ID = "dcbpv-share-popup";
  const CACHE_TTL = 2 * 60 * 1000;
  const CACHE_MAX_ENTRIES = 32;
  const NATIVE_COMMENT_INPUT = '#dcbpv-native-editor textarea[data-dcbpv-target]';
  const PREVIEW_ACTIVATION_DELAY = 55;
  const PREVIEW_COMMENT_MAX_POST_ATTEMPTS = 6;
  const PREVIEW_COMMENT_MAX_GET_ATTEMPTS = 2;
  const PREVIEW_THROTTLE_STATUSES = new Set([403, 429, 503]);
  const ARTICLE_READ_NOTICES = new Map([
    [401, "로그인이 필요한 게시글입니다. 원문에서 확인해 주세요."],
    [403, "게시글 접근이 제한되었습니다. 원문에서 확인해 주세요."],
    [404, "게시글을 찾을 수 없습니다."],
    [410, "더 이상 제공되지 않는 게시글입니다."],
    [429, "요청이 많아 미리보기가 제한되었습니다. 잠시 후 확인해 주세요."],
    [503, "서버가 일시적으로 응답할 수 없습니다. 잠시 후 확인해 주세요."]
  ]);

  const cache = new Map();
  const commentReads = new WeakMap();
  const newCommentIds = new WeakMap();
  const foldedThreads = new WeakMap();
  // Only extension-generated comment lists are indexed. The offsets refer to
  // sanitized HTML, never to live rows with filters, media players or editors.
  const commentRowIndexes = new Map();
  const COMMENT_PAGE_THRESHOLD = 64000;
  const COMMENT_INDEX_BYTE_LIMIT = 4 * 1024 * 1024;
  let commentIndexBytes = 0;
  // Drafts and lightweight editor settings live only in this tab. Credentials stay in the native form.
  const previewDrafts = new Map();
  let previewComposer = null;
  let commentsObserver = null;
  let commentPageObserver = null;
  let mediaObserver = null;
  let resumeArticleUrl = "";
  let pendingComments = null;
  let previewVote = null;
  let activeAbort = null;
  let activeRequestKey = "";
  let activeRequestUrl = "";
  let activeOpenPromise = null;
  let previewLoadingTimer = 0;
  let previewActivationTimer = 0;
  let pendingPreviewUrl = "";
  let currentPreviewData = null;
  let fullPreviewMode = "article";
  let previewDcconObserver = null;
  let previewDcconTimer = 0;
  let previewPhotoObserver = null;
  let previewPhotoRoot = null;
  let previewPhotoFrame = 0;
  let previewPhotoLoad = null;
  let previewNavigator = null;
  let previewUserBlockMutationPending = 0;
  let previewUserBlockRerenderPending = false;
  let previewFilterRerenderTimer = 0;
  let previewFilterRevision = 0;
  let appliedPreviewSettings = null;
  // These choices belong to the open panel, never to a cached post.
  let revealedArticle = null;
  const revealedComments = new Map();
  const uniqueCommentIds = new WeakMap();
  const previewMediaSettleTimers = new WeakMap();
  const previewMovieRequests = new Set();
  const previewMovieSources = new WeakMap();
  const previewImageFallbacks = new WeakMap();
  let previewVideoId = 0;
  let previewVideoObserver = null;
  const activePreviewVideos = new Map();
  let parkedImages = null;
  let parkedImageTimer = 0;

  let previewRequestVersion = 0;
  let previewReturnFocus = null;
  let previewOriginList = null;
  let previewScrollLock = null;
  let previewActivationQueuedAt = 0;
  let nextPreviewActivationMs = 0;
  let activePreviewTrace = null;
  let lastPreviewTrace = null;

  const previewNow = () => performance.now?.() || Date.now();

  function beginPreviewTrace(url, key, cacheHit = false){
    activePreviewTrace = {
      url,
      key,
      cacheHit,
      startedAt: previewNow(),
      activationMs: nextPreviewActivationMs || 0,
      fetchMs: 0,
      parseMs: 0,
      processMs: 0,
      renderMs: 0,
      imageMs: 0,
      completedMs: 0
    };
    nextPreviewActivationMs = 0;
    return activePreviewTrace;
  }

  function addPreviewPhase(phase, startedAt, trace = activePreviewTrace){
    if (!trace || !Object.prototype.hasOwnProperty.call(trace, phase)) return;
    trace[phase] += Math.max(0, previewNow() - startedAt);
  }

  function completePreviewTrace(trace = activePreviewTrace){
    if (!trace) return;
    trace.completedMs = Math.max(0, previewNow() - trace.startedAt);
    lastPreviewTrace = { ...trace };
    if (activePreviewTrace === trace) activePreviewTrace = null;
  }

  const escapeText = (value) => String(value ?? "").replace(/[&<>'"]/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;"
  }[ch]));

  const decodePreviewEntities = (value) => String(value ?? "").replace(/&(?:amp|lt|gt|quot|apos|nbsp);|&#(?:x[\da-f]+|\d+);/gi, (entity) => {
    const key = entity.slice(1, -1).toLowerCase();
    if (key === "amp") return "&";
    if (key === "lt") return "<";
    if (key === "gt") return ">";
    if (key === "quot") return '"';
    if (key === "apos") return "'";
    if (key === "nbsp") return "\u00a0";
    const code = key.startsWith("#x") ? Number.parseInt(key.slice(2), 16) : Number.parseInt(key.slice(1), 10);
    return Number.isSafeInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });

  const asText = (root, selector) => root?.querySelector?.(selector)?.textContent?.trim() || "";

  const makeAbsolute = (value, baseUrl) => {
    try { return new URL(value || "", baseUrl || location.href).href; }
    catch (_) { return value || ""; }
  };

  function previewCacheKey(value){
    try {
      const url = new URL(value, location.href);
      const id = url.searchParams.get("id") || "";
      const no = url.searchParams.get("no") || "";
      if (url.hostname === "gall.dcinside.com" && id && no) {
        return `${previewGalleryTypeFromUrl(url.href)}:${id}:${no}`;
      }
      url.hash = "";
      return url.href;
    } catch (_) {
      return String(value || "");
    }
  }

  function readPreviewCache(url){
    const key = previewCacheKey(url);
    const cached = cache.get(key);
    if (!cached) return null;
    if (Date.now() - cached.time >= CACHE_TTL) {
      cache.delete(key);
      return null;
    }
    cache.delete(key);
    cache.set(key, cached);
    return cached.data;
  }

  function writePreviewCache(url, data, time = Date.now()){
    // Raw documents are needed only while resolving comments/media. Do not
    // retain page scripts, hidden fields or duplicate HTML after completion.
    data.dynamicYouTube = previewMayContainDynamicYouTube(data);
    delete data.rawHtml;
    delete data.desktopRawHtml;
    const key = previewCacheKey(url);
    cache.delete(key);
    const bytes = 2 * ((data.articleHTML?.length || 0) + (data.commentsHTML?.length || 0) + (data.writerHTML?.length || 0));
    const byteLimit = 8 * 1024 * 1024;
    if (bytes > byteLimit) return;
    cache.set(key, { time, data, bytes });
    trimPreviewCache(cache, CACHE_MAX_ENTRIES, byteLimit);
  }

  // Both readers share one expiry timer. An idle gallery must release old
  // snapshots even if the user never opens those particular posts again.
  let cacheExpiryTimer = 0;
  function expirePreviewCaches() {
    cacheExpiryTimer = 0;
    const now = Date.now();
    let next = Infinity;
    for (const store of [cache, liteCache]) {
      for (const [key, entry] of store) {
        const expires = entry.time + CACHE_TTL;
        if (expires <= now) store.delete(key);
        else next = Math.min(next, expires);
      }
    }
    if (next !== Infinity) cacheExpiryTimer = setTimeout(expirePreviewCaches, next - now);
    else {
      commentRowIndexes.clear();
      commentIndexBytes = 0;
    }
  }

  function trimPreviewCache(store, limit, byteLimit) {
    let size = 0;
    for (const entry of store.values()) size += entry.bytes;
    while (store.size && (size > byteLimit || store.size > limit)) {
      const oldest = store.keys().next().value;
      size -= store.get(oldest).bytes;
      store.delete(oldest);
    }
    if (!cacheExpiryTimer) cacheExpiryTimer = setTimeout(expirePreviewCaches, CACHE_TTL);
  }

  function clearPreviewLoadingTimer(){
    if (!previewLoadingTimer) return;
    clearTimeout(previewLoadingTimer);
    previewLoadingTimer = 0;
  }

  function cancelScheduledPreview(){
    if (previewActivationTimer) clearTimeout(previewActivationTimer);
    previewActivationTimer = 0;
    pendingPreviewUrl = "";
    previewActivationQueuedAt = 0;
  }

  function schedulePreviewOpen(url, mode = "article"){
    cancelScheduledPreview();
    if (!url || !previewEnabled) return;
    pendingPreviewUrl = url;
    previewActivationQueuedAt = previewNow();
    previewActivationTimer = setTimeout(() => {
      const nextUrl = pendingPreviewUrl;
      nextPreviewActivationMs = previewActivationQueuedAt
        ? Math.max(0, previewNow() - previewActivationQueuedAt)
        : 0;
      previewActivationTimer = 0;
      pendingPreviewUrl = "";
      previewActivationQueuedAt = 0;
      if (previewEnabled && nextUrl) openPreview(nextUrl, { mode });
    }, PREVIEW_ACTIVATION_DELAY);
  }

  function previewPerformanceSnapshot(){
    return {
      cacheSize: cache.size,
      cacheKeys: Array.from(cache.keys()),
      requestKey: activeRequestKey,
      requestPending: !!activeOpenPromise,
      loadingPending: !!previewLoadingTimer,
      activationPending: !!previewActivationTimer,
      overlayConnected: !!document.getElementById(OVERLAY_ID),
      currentTrace: activePreviewTrace ? { ...activePreviewTrace } : null,
      lastTrace: lastPreviewTrace ? { ...lastPreviewTrace } : null
    };
  }

  function emitPreviewState(open){
    window.isPreviewOpen = !!open;
    document.dispatchEvent(new CustomEvent("dcb-preview-state", { detail: { open: !!open } }));
  }

  function articleNumberFrom(url, doc){
    try {
      const no = new URL(url, location.href).searchParams.get("no");
      if (no) return no;
    } catch (_) {}
    return doc?.querySelector?.("#no")?.value || doc?.querySelector?.("input[name='no']")?.value || "";
  }

  function galleryIdFrom(url){
    try { return new URL(url, location.href).searchParams.get("id") || ""; }
    catch (_) { return ""; }
  }

  function previewGalleryTypeFromUrl(url){
    try {
      const path = new URL(url, location.href).pathname || "";
      if (/\/mini\//i.test(path)) return "mini";
      if (/\/person\//i.test(path)) return "person";
      if (/\/mgallery\//i.test(path)) return "minor";
    } catch (_) {}
    return "main";
  }

  function previewCommentDebugEnabled(articleUrl){
    // 성능 보호: 미니/인물갤에서도 진단 로그는 명시적으로 켠 경우에만 출력합니다.
    // 콘솔에서 localStorage.setItem("dcbPreviewCommentDebug", "1") 입력 시 활성화됩니다.
    try { return localStorage.getItem("dcbPreviewCommentDebug") === "1"; } catch (_) { return PREVIEW_COMMENT_DEBUG === true; }
  }

  function previewCommentLog(articleUrl, phase, detail){
    if (!previewCommentDebugEnabled(articleUrl)) return;
    try {
      console.info("[DCB Preview Comment]", phase, detail);
      // Edge/Chrome 콘솔에서 객체가 접혀서 body/snippet이 안 보이는 경우를 대비한 문자열 로그
      try { console.info("[DCB Preview Comment JSON]", phase, JSON.stringify(detail)); } catch (_) {}
    } catch (_) {}
  }

  function responseSnippet(text, max = 320){
    return String(text || "")
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);
  }

  function safeCommentBodyForLog(body){
    try {
      const params = new URLSearchParams(String(body || ""));
      if (params.has("e_s_n_o")) {
        const token = params.get("e_s_n_o") || "";
        params.set("e_s_n_o", token ? `[masked:${token.length}]` : "");
      }
      return Object.fromEntries(params.entries());
    } catch (_) {
      return {};
    }
  }

  function toMobileUrl(viewUrl){
    try {
      const parsed = new URL(viewUrl, location.href);
      const id = parsed.searchParams.get("id");
      const no = parsed.searchParams.get("no");
      if (!id || !no) return "";
      if (/\/mini\//i.test(parsed.pathname)) {
        return `https://m.dcinside.com/mini/${encodeURIComponent(id)}/${encodeURIComponent(no)}`;
      }
      if (/\/person\//i.test(parsed.pathname)) {
        return `https://m.dcinside.com/person/${encodeURIComponent(id)}/${encodeURIComponent(no)}`;
      }
      return `https://m.dcinside.com/board/${encodeURIComponent(id)}/${encodeURIComponent(no)}`;
    } catch (_) {
      return "";
    }
  }

  function installPreviewCss(){
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    const galleryDark = 'html:is([data-dcb-gallery-theme=dark], :has(> head > style[data-dcb-night]), :not([data-dcb-gallery-theme]):is([data-theme=dark], :has(> body.dark), :has(> head > #css-darkmode:not([disabled], [media="not all"]))))';
    style.textContent = `
      #${OVERLAY_ID}{--dcbpv-page:#fbfcfe;--dcbpv-surface:#f1f5f9;--dcbpv-line:#d8e0ea;--dcbpv-text:#253047;--dcbpv-muted:#526176;--dcbpv-link:#3158a6}
      #${OVERLAY_ID}{position:fixed;inset:0;z-index:2147483600;display:flex;align-items:center;justify-content:center;padding:22px;background:rgba(2,6,23,.46);backdrop-filter:blur(5px);font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color-scheme:light}
      .gall_list a[data-dcb-selected]{outline:2px solid #6085ed;outline-offset:2px}
      #${OVERLAY_ID}[data-no-media] .dcbpv-article :is(img,video,iframe,picture){display:none!important}
      #${OVERLAY_ID} .dcbpv-tools{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 0;color:var(--dcbpv-muted);font-size:13px}
      #${OVERLAY_ID} .dcbpv-tools label{display:inline-flex;gap:5px;align-items:center;cursor:pointer}
      #${OVERLAY_ID} .dcbpv-tools input[type=search]{flex:1 1 180px;max-width:340px}
      #${OVERLAY_ID} .dcbpv-tools .dcbpv-btn{min-width:0;padding:7px 10px;border-radius:6px;color:var(--dcbpv-link);font-size:12px}
      #${OVERLAY_ID} .dcbpv-tools [role=status]:empty{display:none}
      #${OVERLAY_ID} .dcbpv-tools :is(input[type=search],select){box-sizing:border-box;height:34px;margin:0;padding:0 10px;max-width:100%;color:var(--dcbpv-text);background:var(--dcbpv-page);border:1px solid var(--dcbpv-line);border-radius:7px;font:inherit}
      #${OVERLAY_ID} .dcbpv-list-pane [hidden],#${OVERLAY_ID} [data-dcb-filtered]{display:none!important}
      #${OVERLAY_ID} [data-dcb-new]{box-shadow:inset 3px 0 #6085ed}
      #${OVERLAY_ID} [data-dcb-popular] .dcbpv-comment-meta{font-weight:800}
      #${OVERLAY_ID} .dcbpv-short{max-height:6em;overflow:hidden}
      #${OVERLAY_ID} .dcbpv-list-pane{
        display:flex;flex-direction:column;flex:none;width:clamp(244px,25vw,326px);height:min(92dvh,100%);min-height:0;
        background:var(--dcbpv-page);color:var(--dcbpv-text);margin-right:10px;border-radius:9px;padding:17px 10px 10px;
        font:14px/1.5 system-ui,sans-serif;overflow:hidden
      }
      #${OVERLAY_ID} .dcbpv-list-top{display:flex;align-items:center;justify-content:space-between;padding:0 6px 12px 8px}
      #${OVERLAY_ID} .dcbpv-list-top strong{font-size:15px;letter-spacing:-.03em}
      #${OVERLAY_ID} .dcbpv-list-top span{margin-left:7px;color:var(--dcbpv-muted);font-size:12px;font-weight:500}
      #${OVERLAY_ID} :is(.dcbpv-list-pane,.dcbpv-tab-bar) button{
        display:flex;align-items:center;gap:6px;min-width:0;max-width:100%;box-sizing:border-box;
        font:inherit;letter-spacing:-.02em;border:0;border-radius:6px;background:transparent;color:inherit;
        cursor:pointer;text-align:left;transition:background-color .13s ease,color .13s ease
      }
      #${OVERLAY_ID} .dcbpv-list-top button{font-size:12px;padding:5px 7px;color:var(--dcbpv-muted)}
      #${OVERLAY_ID} .dcbpv-list-find{display:flex;align-items:center;gap:8px;margin:0 5px 12px;padding:0 10px;
        color:var(--dcbpv-muted);background:var(--dcbpv-surface);border:1px solid var(--dcbpv-line);border-radius:8px}
      #${OVERLAY_ID} .dcbpv-list-find:focus-within{border-color:var(--dcbpv-link)}
      #${OVERLAY_ID} .dcbpv-list-find input{width:100%;min-width:0;height:36px;padding:0;margin:0;border:0;outline:0;
        color:var(--dcbpv-text);background:transparent;font:13px system-ui,sans-serif}
      #${OVERLAY_ID} .dcbpv-list-find input::placeholder{color:var(--dcbpv-muted);opacity:.9}
      #${OVERLAY_ID} .dcbpv-list-results{overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--dcbpv-line) transparent;flex:1}
      #${OVERLAY_ID} .dcbpv-list-results button{width:100%;padding:10px 10px;font-size:13px;line-height:20px;margin:1px 0}
      #${OVERLAY_ID} :is(.dcbpv-list-results,.dcbpv-tab) button span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
      #${OVERLAY_ID} .dcbpv-list-results small{font-size:11px;color:var(--dcbpv-muted);font-variant-numeric:tabular-nums}
      #${OVERLAY_ID} .dcbpv-list-results p{text-align:center;padding:20px 0;color:var(--dcbpv-muted);font-size:13px}
      #${OVERLAY_ID} :is(.dcbpv-list-pane,.dcbpv-tab-bar) button:enabled:hover{background:var(--dcbpv-surface);color:var(--dcbpv-link)}
      #${OVERLAY_ID} .dcbpv-list-results button[aria-current]{background:color-mix(in srgb,var(--dcbpv-link) 10%,transparent);
        color:var(--dcbpv-link);box-shadow:inset 3px 0 var(--dcbpv-link);cursor:default;font-weight:650}
      #${OVERLAY_ID} .dcbpv-tab-bar{display:flex;align-items:center;gap:4px;flex:none;overflow-x:auto;overflow-y:hidden;
        scrollbar-width:none;padding:6px 10px;border-bottom:1px solid var(--dcbpv-line);background:var(--dcbpv-surface)}
      #${OVERLAY_ID} .dcbpv-tab-bar::-webkit-scrollbar{display:none}
      #${OVERLAY_ID} .dcbpv-tab{display:flex;align-items:center;flex:0 1 184px;min-width:116px;gap:2px;
        padding:3px 4px;border-radius:7px;font:13px/20px system-ui,sans-serif;color:var(--dcbpv-muted)}
      #${OVERLAY_ID} .dcbpv-tab:hover{background:color-mix(in srgb,var(--dcbpv-page) 65%,transparent)}
      #${OVERLAY_ID} .dcbpv-tab:has([aria-current]){background:var(--dcbpv-page);box-shadow:0 1px 3px #14294b20,0 0 0 1px var(--dcbpv-line);color:var(--dcbpv-link)}
      #${OVERLAY_ID} .dcbpv-tab button:first-child{padding:4px 6px;flex:1}
      #${OVERLAY_ID} .dcbpv-tab button[aria-current]{font-weight:650;cursor:default}
      #${OVERLAY_ID} .dcbpv-tab button:last-child{justify-content:center;flex:none;width:24px;height:24px;padding:0;
        font:17px/1 system-ui,sans-serif;color:var(--dcbpv-muted)}
      #${OVERLAY_ID} .dcbpv-tab button:last-child:hover{background:var(--dcbpv-line);color:var(--dcbpv-text)}
      #${OVERLAY_ID} :is(.dcbpv-list-pane,.dcbpv-tab-bar) button:focus-visible{outline:2px solid var(--dcbpv-link);outline-offset:-2px}
      @media(max-width:760px){#${OVERLAY_ID} .dcbpv-list-pane{display:none}}
      @media(prefers-reduced-motion:reduce){#${OVERLAY_ID} :is(.dcbpv-tab-bar,.dcbpv-list-pane) button{transition:none}}

      /* Use a larger reading surface; the existing board-wide style is mounted
         only while contentCenteringEnabled is active. No extra storage read. */
      :root:has(> head > #dcb-board-wide-style, > #dcb-board-wide-style) > #${OVERLAY_ID}{--dcbpv-panel-max-width:1440px}
      #${OVERLAY_ID} *{box-sizing:border-box}
      #${OVERLAY_ID}.dcbpv-enter{animation:dcbpv-fade 180ms ease-out}
      #${OVERLAY_ID} .dcbpv-panel{--dcbpv-thread-indent:32px;width:min(var(--dcbpv-panel-max-width,1240px),100%);min-width:0;height:min(92dvh,100%);max-height:100%;display:flex;flex-direction:column;overflow:hidden;border-radius:8px;background:#fbfcfe;color:#1f2937;box-shadow:0 24px 64px rgba(0,0,0,.22)}
      #${OVERLAY_ID}.dcbpv-enter .dcbpv-panel{animation:dcbpv-pop 240ms cubic-bezier(.2,.75,.25,1)}
      #${OVERLAY_ID} .dcbpv-panel.dcbpv-content-reveal > :is(.dcbpv-header,.dcbpv-scroll,.dcbpv-actions){animation:dcbpv-content-reveal 180ms ease-out}
      #${OVERLAY_ID} .dcbpv-header{display:grid;grid-template-columns:minmax(0,1fr) auto;flex-shrink:0;gap:10px 16px;align-items:start;padding:24px 32px 20px;border-bottom:1px solid #e2e8f0;background:#fbfcfe}
      #${OVERLAY_ID} .dcbpv-heading{display:contents}
      #${OVERLAY_ID} .dcbpv-title{font-size:20px;font-weight:750;line-height:1.45;color:#1f2937;word-break:break-word}
      #${OVERLAY_ID} .dcbpv-title a{color:inherit;text-decoration:none;text-underline-offset:3px}
      #${OVERLAY_ID} .dcbpv-title a:is(:hover,:focus-visible){text-decoration:underline}
      #${OVERLAY_ID} .dcbpv-writer{grid-column:1 / -1;grid-row:2;display:flex;align-items:center;gap:8px;min-width:0;color:#778399;font-size:12px;line-height:1.55;white-space:nowrap}
      #${OVERLAY_ID} .dcbpv-author-name{min-width:0}
      #${OVERLAY_ID} .dcbpv-writer > .dcbpv-chip:not(.dcbpv-author-name){flex:0 1 auto;min-width:0;max-width:40%;overflow:hidden;text-overflow:ellipsis}
      #${OVERLAY_ID} .dcbpv-writer a{color:#2563eb;text-decoration:none}
      #${OVERLAY_ID} .dcbpv-icons{grid-column:2;grid-row:1;display:flex;gap:6px;flex:0 0 auto}
      #${OVERLAY_ID} .dcbpv-icon{width:34px;height:34px;border:1px solid #e5e7eb;border-radius:10px;background:#fff;color:#64748b;cursor:pointer;font-size:16px;line-height:1;transition:background-color 150ms ease,color 150ms ease,border-color 150ms ease}
      #${OVERLAY_ID} .dcbpv-icon:hover{background:#f8fafc;border-color:#cbd5e1;color:#0f172a}
      #${OVERLAY_ID} .dcbpv-scroll{flex:1 1 auto;min-width:0;min-height:0;overflow-y:auto;overflow-x:hidden;padding:28px 32px 12px;background:#fbfcfe;overscroll-behavior:contain;scrollbar-gutter:stable}
      #${OVERLAY_ID} :is(button,a,input,[tabindex]):focus-visible{outline:3px solid #2563eb;outline-offset:3px}
      #${OVERLAY_ID} .dcbpv-scroll::-webkit-scrollbar{width:8px}#${OVERLAY_ID} .dcbpv-scroll::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:999px}
      #${OVERLAY_ID} .dcbpv-section{margin:0 0 24px}
      #${OVERLAY_ID} .dcbpv-section-title{margin:0;color:#1f2937;font-size:17px;font-weight:750;line-height:1.5}
      #${OVERLAY_ID} .dcbpv-comments-header{display:flex!important;position:relative!important;align-items:center!important;justify-content:flex-start!important;flex-wrap:wrap!important;gap:8px 16px!important;width:100%!important;min-width:0!important;min-height:32px!important;margin:0 0 8px!important;padding:0!important;float:none!important;clear:both!important;box-sizing:border-box!important}
      #${OVERLAY_ID} .dcbpv-comments-header > .dcbpv-comments-title{display:block!important;position:static!important;flex:0 1 auto!important;min-width:0!important;width:auto!important;margin:0!important;padding:0!important;float:none!important;clear:none!important}
      #${OVERLAY_ID} .dcbpv-thread-count{display:inline-block!important;position:static!important;flex:0 1 auto!important;min-width:0!important;width:auto!important;margin:0!important;padding:0!important;float:none!important;white-space:nowrap!important;color:#8490a3;font-size:12px}
      #${OVERLAY_ID} .dcbpv-comments-actions{display:inline-flex!important;position:static!important;align-items:center!important;justify-content:flex-end!important;flex:0 0 auto!important;min-width:0!important;max-width:100%!important;width:auto!important;height:auto!important;margin:0 0 0 auto!important;padding:0!important;float:none!important;clear:none!important;gap:12px!important;white-space:nowrap!important}
      #${OVERLAY_ID} .dcbpv-comments-actions :is(button,a){display:inline-flex!important;position:static!important;align-items:center!important;justify-content:center!important;width:auto!important;min-width:0!important;height:auto!important;max-width:none!important;margin:0!important;border:0!important;padding:3px 0!important;float:none!important;clear:none!important;background:transparent!important;color:#475569!important;font:inherit!important;font-size:12px!important;line-height:1.5!important;cursor:pointer;text-decoration:none}
      #${OVERLAY_ID} .dcbpv-comments-actions :is(button,a):hover{text-decoration:underline}
      #${OVERLAY_ID} .dcbpv-composer{margin:16px 0;padding:10px 14px;border:1px solid var(--dcbpv-line);border-radius:18px;color:var(--dcbpv-text);background:#fff;box-shadow:0 3px 12px #293c6310;box-sizing:border-box}
      #${OVERLAY_ID} .dcbpv-composer iframe{display:block;width:100%;height:140px;min-width:0;border:0;margin:4px 0 0;background:transparent;color-scheme:inherit}
      #${OVERLAY_ID} .dcbpv-editor-placeholder{height:140px;margin:8px 0}
      #${OVERLAY_ID} .dcbpv-editor-placeholder:has(.dcbpv-resume-input){height:auto;min-height:140px}
      #${OVERLAY_ID} .dcbpv-resume-input{display:block;box-sizing:border-box;width:100%;min-height:90px;margin:0 0 8px;padding:10px;border:1px solid #94a3b8;border-radius:6px;font:inherit;resize:vertical;color:#172033;background:#fff}
      #${OVERLAY_ID} .dcbpv-editor-placeholder + iframe{position:absolute;pointer-events:none}
      #${OVERLAY_ID} .dcbpv-composer[data-preparing] > iframe{height:140px!important;min-height:0!important;max-height:140px!important}
      #${OVERLAY_ID} .dcbpv-composer[hidden],#${OVERLAY_ID} .dcbpv-compose-heading [hidden]{display:none}
      #${OVERLAY_ID} .dcbpv-compose-heading{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-left:5px;font:600 14px/1.5 system-ui,sans-serif}
      #${OVERLAY_ID} .dcbpv-compose-heading strong{overflow-wrap:anywhere}
      #${OVERLAY_ID} .dcbpv-compose-heading [data-act=compose-cancel]{width:30px;height:30px;margin-left:auto;color:var(--dcbpv-muted);background:none;padding:0;border:0;border-radius:50%;display:grid;place-items:center;cursor:pointer}
      #${OVERLAY_ID} .dcbpv-compose-heading [data-act=compose-cancel]:hover{background:var(--dcbpv-surface)}
      #${OVERLAY_ID} .dcbpv-compose-heading [data-act=compose-reply-cancel]{font-size:12px;min-width:auto;padding:5px 9px;color:var(--dcbpv-link)}
      #${OVERLAY_ID} .dcbpv-composer:focus-within{border-color:#739cef;box-shadow:0 0 0 3px #477af514}
      #${OVERLAY_ID} .dcbpv-delete-button{border:0;background:transparent;color:#be123c;cursor:pointer;padding:2px 6px;font-size:18px;line-height:1}
      #${OVERLAY_ID} .dcbpv-composer iframe[hidden]{display:none!important}
      #${OVERLAY_ID} .dcbpv-saved-draft{box-sizing:border-box;width:100%;margin:8px 0;padding:8px;background:#fff;color:#172033;border:1px solid #94a3b8;white-space:pre-wrap}
      #${OVERLAY_ID} .dcbpv-compose-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px;font-size:12px}
      #${OVERLAY_ID} .dcbpv-compose-actions a{color:var(--dcbpv-link)}
      #${OVERLAY_ID} .dcbpv-composer:has(iframe:not([hidden])) .dcbpv-compose-actions{display:none}
      #${OVERLAY_ID} .dcbpv-composer [role=status]{margin:8px 0 0;font-size:13px;white-space:normal;overflow-wrap:anywhere}
      #${OVERLAY_ID} .dcbpv-reply-button{border:0;background:transparent;color:#475569;font-size:12px;cursor:pointer;margin-left:auto}
      #${OVERLAY_ID} .dcbpv-composer button:disabled,#${OVERLAY_ID} .dcbpv-reply-button:disabled{opacity:.5;cursor:default}
      #${OVERLAY_ID} .dcbpv-html{font-size:15.5px;line-height:1.8;color:#273449;word-break:normal;overflow-wrap:anywhere;min-width:0;max-width:100%;white-space:normal}
      #${OVERLAY_ID} .dcbpv-article{max-width:820px;margin:0 auto}
      #${OVERLAY_ID} .dcbpv-article:has(.dcbpv-video-player,.dcbpv-movie-wrap,.dcbpv-youtube-wrap){max-width:1120px}
      :root:has(> head > #dcb-board-wide-style, > #dcb-board-wide-style) #${OVERLAY_ID} .dcbpv-article:has(.dcbpv-video-player,.dcbpv-movie-wrap,.dcbpv-youtube-wrap){max-width:1280px}
      #${OVERLAY_ID} .dcbpv-article :is(div,p,span,a,blockquote,ul,ol,li){max-width:100%;overflow-wrap:anywhere}
      #${OVERLAY_ID} .dcbpv-article pre{max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere}
      #${OVERLAY_ID} .dcbpv-article table{display:block;max-width:100%;overflow-x:auto}
      #${OVERLAY_ID} .dcbpv-photo{isolation:isolate;display:block!important;position:relative!important;float:none!important;width:fit-content!important;max-width:100%;height:auto!important;margin:10px auto!important;padding:0!important;transform:none!important}
      #${OVERLAY_ID} .dcbpv-photo > picture{display:block;max-width:100%}
      #${OVERLAY_ID} .dcbpv-photo > img,#${OVERLAY_ID} .dcbpv-photo > video,#${OVERLAY_ID} .dcbpv-photo > picture > img{margin:0 auto;z-index:0!important}
      #${OVERLAY_ID} .dcbpv-photo-number{position:absolute!important;inset:8px auto auto 8px!important;display:grid!important;place-items:center;z-index:2;float:none!important;width:auto!important;min-width:24px;height:24px!important;margin:0!important;padding:0 6px!important;border:1px solid #ffffff73;border-radius:6px;background:#0f172ad9!important;color:#fff!important;pointer-events:none;box-shadow:0 1px 4px #0005;transform:none!important}
      #${OVERLAY_ID} .dcbpv-photo-index{display:block!important;position:static!important;float:none!important;width:auto!important;height:auto!important;margin:0!important;padding:0!important;background:none!important;color:inherit!important;font:700 12px/1 system-ui!important;text-indent:0!important;white-space:normal!important;transform:none!important}
      #${OVERLAY_ID} .dcbpv-photo-number::before,#${OVERLAY_ID} .dcbpv-photo-number::after,#${OVERLAY_ID} .dcbpv-photo-index::before,#${OVERLAY_ID} .dcbpv-photo-index::after{content:none!important}
      #${OVERLAY_ID} .dcbpv-navigator{position:static;display:flex;flex:0 0 auto;align-items:center;gap:6px;max-width:100%;margin:0;padding:0;border:0;background:transparent}
      #${OVERLAY_ID} .dcbpv-navigator[hidden],#${OVERLAY_ID} .dcbpv-navigator button[hidden],#${OVERLAY_ID} .dcbpv-navigator [hidden]{display:none!important}
      #${OVERLAY_ID} .dcbpv-navigator button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;width:44px;min-height:44px;margin:0;padding:3px;border:1px solid #627ab4;border-radius:12px;background:#263761;color:#fff;font:700 12px/1.15 system-ui;box-shadow:0 3px 12px #0003;cursor:pointer}
      #${OVERLAY_ID} .dcbpv-navigator .dcbpv-nav-top{font-size:25px}
      #${OVERLAY_ID} .dcbpv-navigator button:hover{background:#3553a0}
      #${OVERLAY_ID} .dcbpv-navigator .dcbpv-nav-count{max-width:38px;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

      /* Preview Quick Menu: local navigation, never the covered page's toolbar. */
      :root:has(> #${OVERLAY_ID}) #dcb-site-scroll-top{visibility:hidden!important;pointer-events:none!important}
      #${OVERLAY_ID} .dcbpv-actions.dcbpv-quick{--qm-size:36px;--qm-launch:44px;--qm-icon:20px;--qm-bg:#fff;--qm-fg:#30343b;--qm-border:#e0e3e8;--qm-hover:#f1f3f5;--qm-active:#e5edff;--qm-accent:#315fc6;--qm-shadow:0 4px 18px #18243a19,0 1px 3px #18243a12}
      #${OVERLAY_ID} .dcbpv-qm-group{display:flex;align-items:center;gap:6px;min-width:0;max-width:100%}
      #${OVERLAY_ID} .dcbpv-qm-actions[hidden]{display:none!important}
      #${OVERLAY_ID} .dcbpv-actions.dcbpv-quick :is(.dcbpv-navigator,.dcbpv-qm-actions) button{display:flex;flex:none;align-items:center;justify-content:center;gap:2px;width:var(--qm-launch);height:var(--qm-launch);min-height:0;margin:0;padding:0;border:1px solid var(--qm-border);border-radius:12px;background:var(--qm-bg);color:var(--qm-fg);font:600 11px/1.15 system-ui;box-shadow:var(--qm-shadow);cursor:pointer}
      #${OVERLAY_ID} .dcbpv-actions.dcbpv-quick :is(.dcbpv-navigator,.dcbpv-qm-actions) button:hover:not(:disabled){background:var(--qm-hover)}
      #${OVERLAY_ID} .dcbpv-actions.dcbpv-quick :is(.dcbpv-navigator,.dcbpv-qm-actions) button:disabled{opacity:.34;cursor:default}
      #${OVERLAY_ID} .dcbpv-actions.dcbpv-quick :is(.dcbpv-navigator,.dcbpv-qm-actions) svg{width:var(--qm-icon);height:var(--qm-icon);flex:none;pointer-events:none}
      #${OVERLAY_ID} .dcbpv-qm-actions{position:static;order:-1;flex:0 0 100%;min-width:0;display:flex;flex-wrap:wrap;align-content:flex-start;justify-content:flex-end;gap:4px;padding:6px;border:1px solid var(--qm-border);border-radius:12px;background:var(--qm-bg);max-height:min(22dvh,144px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
      #${OVERLAY_ID} .dcbpv-actions.dcbpv-quick .dcbpv-qm-actions button{width:var(--qm-size);height:var(--qm-size);border:0;border-radius:8px;background:transparent;box-shadow:none}
      #${OVERLAY_ID} .dcbpv-actions.dcbpv-quick .dcbpv-qm-actions button[aria-pressed=true]{background:var(--qm-active);color:var(--qm-accent)}
      #${OVERLAY_ID} .dcbpv-qm-actions button[hidden]{display:none!important}
      #${OVERLAY_ID} .dcbpv-quick .dcbpv-nav-count{max-width:calc(var(--qm-launch) - 6px);font-size:10px}
      #${OVERLAY_ID} .dcbpv-navigator:not(.dcbpv-quick) .dcbpv-qm-icon,#${OVERLAY_ID} .dcbpv-navigator.dcbpv-quick .dcbpv-nav-legacy{display:none!important}
      ${galleryDark} #${OVERLAY_ID} .dcbpv-actions.dcbpv-quick{--qm-bg:#202226;--qm-fg:#e2e5e9;--qm-border:#3a3d44;--qm-hover:#30343b;--qm-active:#263b59;--qm-accent:#a3c4ff;--qm-shadow:0 4px 18px #0005}

      #${OVERLAY_ID} .dcbpv-html img,#${OVERLAY_ID} .dcbpv-html video,#${OVERLAY_ID} .dcbpv-html iframe{max-width:100%!important;width:auto!important;height:auto!important;border:0;vertical-align:top;object-fit:contain}
      #${OVERLAY_ID} .dcbpv-html img,#${OVERLAY_ID} .dcbpv-html video{display:block;margin:10px auto;border-radius:10px}
      #${OVERLAY_ID} .dcbpv-html img.dcbpv-img-broken{min-height:80px;background:repeating-linear-gradient(45deg,#f8fafc,#f8fafc 8px,#eef2f7 8px,#eef2f7 16px);border:1px dashed #cbd5e1}
      #${OVERLAY_ID} .dcbpv-html iframe{display:block;width:min(100%,720px)!important;aspect-ratio:16/9;min-height:0;margin:10px auto;border-radius:10px;background:#000}
      #${OVERLAY_ID} .dcbpv-html iframe.dcbpv-poll-frame{width:min(100%,var(--dcbpv-poll-width,459px))!important;height:min(var(--dcbpv-poll-height,437px),75dvh)!important;min-height:min(var(--dcbpv-poll-height,437px),75dvh)!important;aspect-ratio:auto!important;margin:10px auto;border:1px solid #e5e7eb;border-radius:10px;background:#fff;overflow:auto}
      #${OVERLAY_ID} .dcbpv-html .dcbpv-youtube-wrap{--dcbpv-youtube-ratio:1.7777778;--dcbpv-youtube-height:max(80px,min(70dvh,calc(92dvh - 210px)));display:block!important;width:min(100%,calc(var(--dcbpv-youtube-ratio) * var(--dcbpv-youtube-height)))!important;max-width:100%!important;margin:14px auto!important}
      #${OVERLAY_ID} .dcbpv-html .dcbpv-youtube-wrap[data-dcbpv-youtube-shorts="1"]{--dcbpv-youtube-ratio:.5625}
      #${OVERLAY_ID} .dcbpv-html .dcbpv-youtube-player{position:relative!important;width:100%!important;height:auto!important;aspect-ratio:var(--dcbpv-youtube-ratio);overflow:hidden!important;border-radius:10px;background:#000}
      #${OVERLAY_ID} .dcbpv-html iframe.dcbpv-youtube-frame{position:absolute!important;inset:0!important;display:block!important;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;aspect-ratio:auto!important;margin:0!important;border:0!important;border-radius:0;transform:none!important;pointer-events:auto!important}
      #${OVERLAY_ID} .dcbpv-html .dcbpv-youtube-note{margin:6px 0 0!important;color:#64748b;font-size:11px!important;line-height:1.5!important;text-align:right}
      #${OVERLAY_ID} .dcbpv-youtube-note a{color:#475569;text-decoration:underline;text-underline-offset:2px}
      #${OVERLAY_ID} .dcbpv-pum-card{margin:0;overflow:hidden;border:1px solid #dbe2ea;border-radius:14px;background:#fff;color:#334155;box-shadow:0 5px 18px rgba(15,23,42,.06)}
      #${OVERLAY_ID} .dcbpv-pum-card .gallview_head{display:block;position:static;min-height:0;margin:0;padding:13px 15px;border:0;border-bottom:1px solid #e5e7eb;background:#f8fafc}
      #${OVERLAY_ID} .dcbpv-pum-card .gallview_head>a{display:inline-block;color:#2563eb;text-decoration:none}
      #${OVERLAY_ID} .dcbpv-pum-card .gallview_head h3{display:block;margin:0 0 7px;padding:0;color:#2563eb;font-size:13px;line-height:1.4}
      #${OVERLAY_ID} .dcbpv-pum-card .gall_writer{display:flex;align-items:center;gap:8px;flex-wrap:wrap;position:static;width:auto;margin:0;padding:0;color:#64748b;font-size:12px;line-height:1.45}
      #${OVERLAY_ID} .dcbpv-pum-card .gall_writer .nickname{color:#0f172a;font-weight:700}
      #${OVERLAY_ID} .dcbpv-pum-card .gall_writer .gall_count{margin-left:auto}
      #${OVERLAY_ID} .dcbpv-pum-card .cloned_card_body>a{display:block;padding:15px;color:inherit;text-decoration:none}
      #${OVERLAY_ID} .dcbpv-pum-card .cloned_subject h4{margin:0 0 8px;color:#0f172a;font-size:15px;line-height:1.5}
      #${OVERLAY_ID} .dcbpv-pum-card .cloned_card_body p{display:block!important;margin:0;color:#475569;line-height:1.65;white-space:normal!important}
      #${OVERLAY_ID} .dcbpv-pum-card .cloned_media:empty{display:none}
      #${OVERLAY_ID} .dcbpv-movie-wrap{width:min(100%,720px);margin:14px auto;overflow:hidden;border:1px solid #e5e7eb;border-radius:8px;background:#000}
      #${OVERLAY_ID} .dcbpv-movie-wrap:has(> .dcbpv-video-player){width:100%;overflow:visible;border:0;background:transparent}
      #${OVERLAY_ID} .dcbpv-movie-wrap:not([data-dcbpv-native-fallback]) > iframe{display:none!important}
      #${OVERLAY_ID} .dcbpv-movie-wrap:not([data-dcbpv-native-fallback]):not(:has(> .dcbpv-video-player)){aspect-ratio:16/9;position:relative}
      #${OVERLAY_ID} .dcbpv-movie-wrap:not([data-dcbpv-native-fallback]):not(:has(> .dcbpv-video-player))::after{content:"";position:absolute;inset:0;margin:auto;width:24px;height:24px;border:2px solid #ffffff50;border-top-color:#fff;border-radius:50%;animation:dcbpv-video-spin .8s linear infinite}
      #${OVERLAY_ID} .dcbpv-movie-wrap:not([data-dcbpv-native-fallback]) > .dcbpv-movie-note{display:none!important}
      #${OVERLAY_ID} .dcbpv-movie-wrap iframe{width:100%!important;height:440px!important;max-height:75dvh;margin:0;border-radius:0;min-height:0;transform:none}
      #${OVERLAY_ID} .dcbpv-video-player{--dcbpv-video-ratio:1.7777778;--dcbpv-video-height:max(80px,min(70dvh,calc(92dvh - 290px)));display:block;position:relative;width:min(100%,calc(var(--dcbpv-video-height) * var(--dcbpv-video-ratio)));max-width:100%;margin:14px auto;border-radius:6px;background:#000}
      #${OVERLAY_ID} .dcbpv-movie-wrap > .dcbpv-video-player{margin:0 auto}
      #${OVERLAY_ID} .dcbpv-video-player > video{display:block;width:100%!important;max-width:100%!important;height:auto!important;aspect-ratio:var(--dcbpv-video-ratio);margin:0!important;border:0!important;border-radius:6px!important;object-fit:contain;background:#000}
      #${OVERLAY_ID} .dcbpv-video-player > video:fullscreen{width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;border-radius:0!important}
      #${OVERLAY_ID} .dcbpv-video-player[data-video-state="loading"]::after{content:"";position:absolute;inset:0;margin:auto;width:24px;height:24px;border:2px solid #ffffff50;border-top-color:#fff;border-radius:50%;animation:dcbpv-video-spin .8s linear infinite;pointer-events:none}
      #${OVERLAY_ID}[data-motion-paused] :is(.dcbpv-video-player,.dcbpv-movie-wrap)::after{animation-play-state:paused!important}
      @keyframes dcbpv-video-spin{to{transform:rotate(360deg)}}
      @media(prefers-reduced-motion:reduce){#${OVERLAY_ID} .dcbpv-video-player::after,#${OVERLAY_ID} .dcbpv-movie-wrap::after{animation:none!important}}
      #${OVERLAY_ID} .dcbpv-video-assist{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 10px;background:var(--dcbpv-surface);color:var(--dcbpv-text);font:12px/1.4 system-ui;border-radius:0 0 6px 6px}
      #${OVERLAY_ID} .dcbpv-video-assist[hidden]{display:none!important}
      #${OVERLAY_ID} .dcbpv-video-assist button{padding:6px 10px;border:1px solid var(--dcbpv-line);border-radius:6px;background:var(--dcbpv-page);color:var(--dcbpv-text);cursor:pointer}
      #${OVERLAY_ID} .dcbpv-video-assist a{margin-left:auto;color:var(--dcbpv-link);text-decoration:underline}
      #${OVERLAY_ID} .dcbpv-movie-note{margin:0;padding:8px 12px;background:#f8fafc;color:#64748b;font-size:12px;line-height:1.5}
      #${OVERLAY_ID} .dcbpv-movie-note a{color:#2563eb;text-decoration:underline;text-underline-offset:2px}
      #${OVERLAY_ID} .dcbpv-dccon,#${OVERLAY_ID} img.dcbpv-dccon,#${OVERLAY_ID} video.dcbpv-dccon,#${OVERLAY_ID} img[src*="dccon.php"]{display:inline-block!important;max-width:min(120px,32vw)!important;height:auto!important;margin:4px!important;border-radius:6px;box-shadow:none}
      #${OVERLAY_ID} .dcbpv-filter-hidden,#${OVERLAY_ID} .dcb-dccon-content-hidden,#${OVERLAY_ID} .dcbpv-dccon-hidden,#${OVERLAY_ID} [data-dcb-dccon-hidden="true"]{display:none!important}
      #${OVERLAY_ID} .dcbpv-comment-scope,#${OVERLAY_ID} .dcbpv-comments{padding-top:8px}
      #${OVERLAY_ID} .dcbpv-comments .dcbpv-html{font-size:15px;line-height:1.75}
      #${OVERLAY_ID} .dcbpv-comment-list{display:flex;flex-direction:column;gap:0;min-width:0;max-width:100%}
      #${OVERLAY_ID} .dcbpv-comment-item{--dcb-thread-depth:0;position:relative;min-width:0;max-width:100%;margin-left:calc(var(--dcb-thread-depth) * var(--dcbpv-thread-indent));padding:16px 0;border:0;border-bottom:1px solid #e2e8f0;border-radius:0;background:transparent;overflow-wrap:anywhere}
      #${OVERLAY_ID} .dcbpv-comment-item.reply{--dcb-thread-depth:1}
      #${OVERLAY_ID} .dcbpv-comment-item[data-dcb-thread-depth]:not([data-dcb-thread-depth="0"])::before{content:"";position:absolute;left:-20px;top:0;bottom:-1px;width:1px;background:var(--dcbpv-line,#ced9eb)}
      #${OVERLAY_ID} .dcbpv-comment-item[data-dcb-thread-depth="2"]::before{box-shadow:calc(-1 * var(--dcbpv-thread-indent)) 0 var(--dcbpv-line,#ced9eb)}
      #${OVERLAY_ID} .dcbpv-comment-item[data-dcb-thread-depth="3"]::before{box-shadow:calc(-1 * var(--dcbpv-thread-indent)) 0 var(--dcbpv-line,#ced9eb),calc(-2 * var(--dcbpv-thread-indent)) 0 var(--dcbpv-line,#ced9eb)}
      #${OVERLAY_ID} .dcbpv-comment-item[data-dcb-thread-depth]:not([data-dcb-thread-depth="0"])::after{content:"";position:absolute;left:-20px;top:26px;width:14px;height:1px;background:var(--dcbpv-line,#ced9eb)}
      #${OVERLAY_ID} .dcbpv-comment-item.deleted{color:#94a3b8}
      #${OVERLAY_ID} .dcbpv-comment-meta{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 12px;align-items:start;min-width:0;margin-bottom:5px;font-size:12px;color:#778399}
      #${OVERLAY_ID} .dcbpv-comment-meta > *{min-width:0;max-width:100%;overflow-wrap:anywhere}
      #${OVERLAY_ID} .dcbpv-comment-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:6px 10px}
      #${OVERLAY_ID} .dcbpv-time{white-space:normal;font-variant-numeric:tabular-nums}
      @media(max-width:540px){#${OVERLAY_ID} .dcbpv-comment-meta{grid-template-columns:minmax(0,1fr)}#${OVERLAY_ID} .dcbpv-comment-actions{justify-content:flex-start}#${OVERLAY_ID} .dcbpv-composer{padding:8px}}
      #${OVERLAY_ID} .dcbpv-comment-meta strong{color:#0f172a;font-size:13px}
      #${OVERLAY_ID} .dcbpv-comment-body{min-width:0;max-width:100%;font-size:15px;line-height:1.75;color:#273449;word-break:normal;overflow-wrap:anywhere;white-space:normal!important}
      #${OVERLAY_ID} .dcbpv-comment-body :is(div,p,span,a,em,strong,blockquote,pre,ul,ol,li){float:none!important;position:static!important;width:auto!important;min-width:0!important;max-width:100%!important;height:auto!important;max-height:none!important;white-space:pre-wrap!important;overflow:visible!important;text-overflow:clip!important;overflow-wrap:anywhere!important;word-break:normal!important;font-size:inherit;line-height:inherit}
      #${OVERLAY_ID} .dcbpv-comment-body :is(.coment_dccon_txt,.comment_dccon_txt){display:inline-block!important;width:fit-content!important;min-width:0!important;max-width:100%!important;height:auto!important;vertical-align:top!important;white-space:normal!important;overflow:hidden!important}
      #${OVERLAY_ID} .dcbpv-comment-body :is(.coment_dccon_txt,.comment_dccon_txt) .txtcon_txt{display:block!important;width:auto!important;min-width:0!important;max-width:100%!important;margin:0!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important}
      #${OVERLAY_ID} .dcbpv-comment-body p{margin:0}
      #${OVERLAY_ID} .dcbpv-legacy-vote,#${OVERLAY_ID} .dcbpv-vote{display:flex;align-items:center;gap:24px;margin:24px 0 20px;padding:14px 0;border:0;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;border-radius:0;background:transparent;color:#64748b;font-size:13px;font-weight:600}
      #${OVERLAY_ID} .dcbpv-vote-reaction:first-child{color:#405c9c}
      #${OVERLAY_ID} button.dcbpv-vote-reaction{border:1px solid #dbe2ec;border-radius:8px;padding:7px 10px;background:transparent;color:inherit;font:inherit;cursor:pointer}
      #${OVERLAY_ID} .dcbpv-vote-reaction:disabled{opacity:.5;cursor:default}
      #${OVERLAY_ID} .dcbpv-panel{position:relative}
      #${OVERLAY_ID} .dcbpv-composer.dcbpv-docked{position:absolute;z-index:5;left:16px;right:16px;bottom:var(--dcbpv-dock-bottom,70px);max-height:min(48dvh,480px,var(--dcbpv-dock-max-height,480px));overflow:auto;margin:0;box-shadow:0 -6px 24px #0f172a26}
      #${OVERLAY_ID} .dcbpv-scroll:has(.dcbpv-docked){overflow-anchor:none}
      #${OVERLAY_ID} .dcbpv-editor-space{margin-top:4px;width:100%}
      #${OVERLAY_ID} .dcbpv-picker-open>iframe:popover-open{
        position:fixed;inset:auto;margin:0;padding:0;max-width:none;max-height:none;overflow:hidden
      }
      #${OVERLAY_ID} .dcbpv-scroll:has(.dcbpv-picker-open){overflow:hidden;overflow-anchor:none}
      #${OVERLAY_ID} [data-dcbpv-reply-active]{outline:2px solid #7aa2ef;outline-offset:-2px;border-radius:6px}
      #${OVERLAY_ID} button.dcbpv-vote-reaction{min-width:106px;min-height:44px;border-radius:24px;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:transform .16s,background .16s,border-color .16s}
      #${OVERLAY_ID} [data-act=vote-up]{color:#245bd1;background:#eef4ff;border-color:#aac5fc}
      #${OVERLAY_ID} [data-act=vote-down]{color:#bf3549;background:#fff1f3;border-color:#f3b4bf}
      #${OVERLAY_ID} .dcbpv-vote-reaction svg{width:20px;height:20px;fill:currentColor}
      #${OVERLAY_ID} .dcbpv-vote-reaction:not(:disabled):hover{transform:translateY(-2px)}
      #${OVERLAY_ID} .dcbpv-vote-reaction:not(:disabled):active{transform:translateY(1px) scale(.98)}
      #${OVERLAY_ID} .dcbpv-vote-reaction.dcbpv-confirmed{animation:dcbpv-recommend-confirm .18s ease-out}
      @keyframes dcbpv-recommend-confirm{50%{transform:scale(1.06)}}
      @media(prefers-reduced-motion:reduce){#${OVERLAY_ID} .dcbpv-vote-reaction{transition:none!important;animation:none!important;transform:none!important}}
      #${OVERLAY_ID} .dcbpv-vote{flex-wrap:wrap;gap:12px}
      #${OVERLAY_ID} .dcbpv-recommend-status{flex-basis:100%;font-size:13px;overflow-wrap:anywhere}
      #${OVERLAY_ID} .dcbpv-recommend-status:empty{display:none}
      #${OVERLAY_ID} .dcbpv-recommend-auth{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:0 0 16px;min-width:0}
      #${OVERLAY_ID} .dcbpv-recommend-auth input{width:100px;min-width:0;max-width:100%;box-sizing:border-box}
      #${OVERLAY_ID} .dcbpv-recommend-auth :is(input,button){padding:6px;border:1px solid #94a3b8;border-radius:5px;color:inherit;background:transparent;font:inherit}
      #${OVERLAY_ID} .dcbpv-empty{padding:22px 0;text-align:center;border:0;color:#64748b;background:transparent}
      #${OVERLAY_ID} .dcbpv-actions{display:flex;flex-shrink:0;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;margin:0;padding:14px 26px;border-top:1px solid #e2e8f0;background:#fbfcfe}
      #${OVERLAY_ID} .dcbpv-actions:has(.dcbpv-navigator){max-height:55%;overflow:auto;overscroll-behavior:contain}
      #${OVERLAY_ID} .dcbpv-neighbors{display:flex;align-items:center;gap:8px;margin-inline-start:auto;color:var(--dcbpv-muted);font-size:13px;font-variant-numeric:tabular-nums}
      #${OVERLAY_ID} .dcbpv-neighbors button:disabled{opacity:.4;cursor:default}
      #${OVERLAY_ID} .dcbpv-btn{flex:0 0 auto;min-width:88px;border:1px solid #dbe2ec;border-radius:10px;background:transparent;color:#334155;padding:9px 20px;cursor:pointer;font-weight:600;font-size:13px;transition:.12s}
      #${OVERLAY_ID} .dcbpv-btn:hover{background:#f8fafc;border-color:#cbd5e1;transform:translateY(-1px)}
      #${OVERLAY_ID} .dcbpv-btn.primary{min-width:min(220px,48%);margin-right:auto;background:#315fe5;border-color:#315fe5;color:#fff}#${OVERLAY_ID} .dcbpv-btn.primary:hover{background:#254dbe}
      #${OVERLAY_ID} .dcbpv-btn.warn{color:#b91c1c;border-color:#fecaca;background:transparent}
      #${OVERLAY_ID} .dcbpv-center{min-height:240px;display:grid;place-items:center;text-align:center;color:#64748b;padding:28px}
      #${OVERLAY_ID} .dcbpv-panel > .dcbpv-center{flex:1 1 auto;min-height:0;min-width:0;overflow:auto}
      #${OVERLAY_ID} .dcbpv-spinner{width:34px;height:34px;border-radius:50%;border:3px solid #dbeafe;border-top-color:#2563eb;margin:0 auto 14px;animation:dcbpv-spin .8s linear infinite}
      #${OVERLAY_ID} .dcbpv-inline-loading{display:flex;align-items:center;justify-content:center;gap:9px;min-height:62px;padding:14px;color:#64748b;font-size:13px}
      #${OVERLAY_ID} .dcbpv-inline-spinner{width:16px;height:16px;flex:0 0 auto;border-radius:50%;border:2px solid #dbeafe;border-top-color:#2563eb;animation:dcbpv-spin .8s linear infinite}
      #${OVERLAY_ID} .dcbpv-status-card{display:flex;align-items:center;justify-content:flex-start;gap:16px;min-height:100px;margin:12px 0;padding:20px;border:1px solid var(--dcbpv-line);border-radius:12px;background:var(--dcbpv-surface);color:var(--dcbpv-text);font-size:14px;line-height:1.6;text-align:left}
      #${OVERLAY_ID} .dcbpv-status-copy{min-width:0}
      #${OVERLAY_ID} .dcbpv-status-copy strong{display:block;font-size:14px;font-weight:650;color:var(--dcbpv-text)}
      #${OVERLAY_ID} .dcbpv-status-copy small{display:block;margin-top:3px;font-size:12px;color:var(--dcbpv-muted);line-height:1.6}
      #${OVERLAY_ID} .dcbpv-status-dots{display:inline-flex;align-items:center;justify-content:center;gap:4px;flex:0 0 40px;height:40px;color:var(--dcbpv-link)}
      #${OVERLAY_ID} .dcbpv-status-dots i{display:block;width:5px;height:5px;border-radius:50%;background:currentColor;animation:dcbpv-breathe 1.4s ease-in-out infinite}
      #${OVERLAY_ID} .dcbpv-status-dots i:nth-child(2){animation-delay:.16s}#${OVERLAY_ID} .dcbpv-status-dots i:nth-child(3){animation-delay:.32s}
      @keyframes dcbpv-breathe{0%,70%,100%{opacity:.35}35%{opacity:1}}
      #${OVERLAY_ID} .dcbpv-status-symbol{flex:0 0 40px;text-align:center;font-size:22px;color:var(--dcbpv-muted)}
      #${OVERLAY_ID} .dcbpv-compose-heading{position:relative}
      #${OVERLAY_ID} .dcbpv-compose-progress{display:none;position:absolute;z-index:1;top:calc(100% + 8px);left:0;right:0;height:140px;align-items:center;justify-content:center;gap:12px;pointer-events:none;color:var(--dcbpv-muted);font-size:13px;font-weight:400}
      #${OVERLAY_ID} .dcbpv-composer[data-preparing]:not(:has(.dcbpv-resume-input)) .dcbpv-compose-progress{display:flex}
      #${OVERLAY_ID} .dcbpv-composer [role=status]{color:var(--dcbpv-muted);line-height:1.6}
      #${OVERLAY_ID} .dcbpv-composer [role=status]:empty{display:none}
      #${OVERLAY_ID} .dcbpv-comments-actions [data-act=compose]{min-height:34px!important;padding:6px 12px!important;border:1px solid var(--dcbpv-line)!important;border-radius:8px;background:var(--dcbpv-surface)!important;color:var(--dcbpv-link)!important;font-weight:650!important;text-decoration:none!important}
      #${OVERLAY_ID} .dcbpv-comments-actions [data-act=compose]:hover{border-color:var(--dcbpv-link)!important}
      #${OVERLAY_ID} .dcbpv-thread-count{color:var(--dcbpv-muted)}
      #${OVERLAY_ID} .dcbpv-reply-button{min-height:28px;padding:4px 8px;border-radius:6px}
      #${OVERLAY_ID} .dcbpv-reply-button:hover{background:var(--dcbpv-surface);color:var(--dcbpv-link)}
      #${OVERLAY_ID} .dcbpv-comment-time,#${OVERLAY_ID} .dcbpv-time{color:var(--dcbpv-muted)}
      /* Full-preview loader: CSS-only, indeterminate, no network or artificial wait. */
      #${OVERLAY_ID} .dcbpv-loading-panel{position:relative;--dcbpv-load-a:#6366f1;--dcbpv-load-b:#06b6d4;--dcbpv-load-c:#a855f7;--dcbpv-load-shine:#ffffffb3}
      #${OVERLAY_ID} .dcbpv-load-track{height:3px;flex:0 0 3px;position:relative;overflow:hidden;background:var(--dcbpv-line)}
      #${OVERLAY_ID} .dcbpv-load-track::after{content:"";position:absolute;inset:0;width:42%;background:linear-gradient(90deg,transparent,var(--dcbpv-load-a),var(--dcbpv-load-b),transparent);animation:dcbpv-load-sweep 1.25s cubic-bezier(.45,0,.55,1) infinite}
      #${OVERLAY_ID} .dcbpv-load-stage{display:flex!important;flex-direction:column;justify-content:safe center;align-items:center;gap:clamp(18px,4vh,34px);padding:clamp(16px,4vw,48px);background:radial-gradient(ellipse at 50% 38%,#6366f10b,transparent 60%)}
      #${OVERLAY_ID} .dcbpv-load-mark{position:relative;display:grid;place-items:center;width:96px;height:96px;flex:none;isolation:isolate}
      #${OVERLAY_ID} .dcbpv-load-ring{position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 0deg,transparent 0deg,transparent 48deg,var(--dcbpv-load-a) 135deg,var(--dcbpv-load-c) 220deg,var(--dcbpv-load-b) 310deg,transparent 360deg);mask:radial-gradient(farthest-side,transparent calc(100% - 4px),#000 calc(100% - 3px));animation:dcbpv-load-orbit 1.3s linear infinite}
      #${OVERLAY_ID} .dcbpv-load-halo{position:absolute;inset:8px;border:1px solid var(--dcbpv-line);border-radius:50%;background:radial-gradient(circle,#6366f119,transparent 72%);animation:dcbpv-load-halo 2s ease-in-out infinite}
      #${OVERLAY_ID} .dcbpv-load-mark svg{position:relative;width:30px;height:30px;color:var(--dcbpv-link)}
      #${OVERLAY_ID} .dcbpv-loading-panel .dcbpv-btn{color:var(--dcbpv-text)}
      #${OVERLAY_ID} .dcbpv-load-copy{display:grid;gap:7px;text-align:center;color:var(--dcbpv-text)}
      #${OVERLAY_ID} .dcbpv-load-copy strong{font-size:clamp(18px,2.5vw,24px);font-weight:700;letter-spacing:-.04em;line-height:1.4}
      #${OVERLAY_ID} .dcbpv-load-copy small{font-size:13px;line-height:1.5;color:var(--dcbpv-muted)}
      #${OVERLAY_ID} .dcbpv-load-skeleton{display:grid;gap:14px;width:min(100%,460px);padding:20px;border:1px solid var(--dcbpv-line);border-radius:8px;background:var(--dcbpv-page);text-align:left}
      #${OVERLAY_ID} .dcbpv-load-skeleton i{display:block;position:relative;height:9px;border-radius:3px;overflow:hidden;background:var(--dcbpv-surface)}
      #${OVERLAY_ID} .dcbpv-load-skeleton i::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 10%,var(--dcbpv-load-shine) 50%,transparent 90%);transform:translateX(-100%);animation:dcbpv-load-shimmer 1.6s ease-in-out infinite}
      #${OVERLAY_ID} .dcbpv-load-skeleton i:nth-child(1){width:76%;height:16px}#${OVERLAY_ID} .dcbpv-load-skeleton i:nth-child(2){width:36%;height:7px}#${OVERLAY_ID} .dcbpv-load-skeleton i:nth-child(3){width:100%;margin-top:8px}#${OVERLAY_ID} .dcbpv-load-skeleton i:nth-child(4){width:87%}#${OVERLAY_ID} .dcbpv-load-skeleton i:nth-child(5){width:58%}
      #${OVERLAY_ID} .dcbpv-load-skeleton i:nth-child(2n)::after{animation-delay:.12s}
      @keyframes dcbpv-load-sweep{from{transform:translateX(-105%)}to{transform:translateX(245%)}}
      @keyframes dcbpv-load-orbit{to{transform:rotate(360deg)}}
      @keyframes dcbpv-load-halo{0%,100%{transform:scale(.94);opacity:.6}50%{transform:scale(1.04);opacity:1}}
      @keyframes dcbpv-load-shimmer{0%{transform:translateX(-100%)}75%,100%{transform:translateX(100%)}}
      ${galleryDark} #${OVERLAY_ID} .dcbpv-loading-panel{--dcbpv-load-a:#818cf8;--dcbpv-load-b:#22d3ee;--dcbpv-load-c:#c084fc;--dcbpv-load-shine:#ffffff16}
      #${OVERLAY_ID}[data-motion-paused] :is(.dcbpv-load-ring,.dcbpv-load-halo),#${OVERLAY_ID}[data-motion-paused] :is(.dcbpv-load-track,.dcbpv-load-skeleton i)::after{animation-play-state:paused!important}
      @media(prefers-reduced-motion:reduce){#${OVERLAY_ID} :is(.dcbpv-load-ring,.dcbpv-load-halo),#${OVERLAY_ID} :is(.dcbpv-load-track,.dcbpv-load-skeleton i)::after{animation:none!important}#${OVERLAY_ID} .dcbpv-load-track::after{transform:translateX(70%)}#${OVERLAY_ID} .dcbpv-load-skeleton i::after{display:none}}
      @media(max-height:420px){#${OVERLAY_ID} .dcbpv-load-stage{gap:12px;padding:14px}#${OVERLAY_ID} .dcbpv-load-mark{width:52px;height:52px}#${OVERLAY_ID} .dcbpv-load-skeleton{display:none}}
      #${OVERLAY_ID}[data-motion-paused] :is(.dcbpv-status-dots i,.dcbpv-spinner,.dcbpv-inline-spinner){animation-play-state:paused!important}
      #${OVERLAY_ID} .dcbpv-user-data-list{position:fixed!important;z-index:2147483640!important;min-width:156px!important;margin:0!important;padding:6px 0!important;list-style:none!important;border:1px solid #d8dde8!important;border-radius:10px!important;background:#fff!important;color:#111827!important;box-shadow:0 14px 38px rgba(15,23,42,.22)!important;font-size:12px!important;line-height:1.35!important;overflow:hidden!important}
      #${OVERLAY_ID} .dcbpv-user-data-list,#${OVERLAY_ID} .dcbpv-user-data-list *{box-sizing:border-box!important;background-image:none!important;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif!important;text-shadow:none!important}
      #${OVERLAY_ID} .dcbpv-user-data-list li{margin:0!important;padding:0!important;list-style:none!important;white-space:nowrap!important;background:transparent!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-nick{padding:7px 10px 6px!important;font-weight:800!important;color:#0f172a!important;border-bottom:1px solid #eef2f7!important;background:#fbfcff!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-stat{display:flex!important;gap:0!important;border-bottom:1px solid #eef2f7!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-stat a{flex:1!important;text-align:center!important}
      #${OVERLAY_ID} .dcbpv-user-data-list a{display:block!important;padding:7px 10px!important;color:#334155!important;text-decoration:none!important;cursor:pointer!important}
      #${OVERLAY_ID} .dcbpv-user-data-list a:hover{background:#f1f5f9!important;color:#0f172a!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-row a{padding-right:24px!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-danger a{background:#f8fafc!important;color:#475569!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-num{margin-left:3px!important;font-weight:800!important;color:#dc2626!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-cut{display:inline-block!important;max-width:132px!important;overflow:hidden!important;text-overflow:ellipsis!important;vertical-align:top!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-arrow{float:right!important;margin-left:8px!important;color:#94a3b8!important;font-weight:800!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-ip{margin-left:4px!important;color:#64748b!important;font-weight:500!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-muted{color:#94a3b8!important;cursor:default!important}
      #${OVERLAY_ID} .dcbpv-user-data-list .dcbpv-menu-muted:hover{background:transparent!important;color:#94a3b8!important}
      #${OVERLAY_ID} .dcbpv-share-popup{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,88vw);padding:20px;border-radius:16px;background:#fff;box-shadow:0 18px 70px rgba(0,0,0,.28);border:1px solid #e5e7eb;z-index:2}
      #${OVERLAY_ID} .dcbpv-share-popup h3{margin:0 0 14px;font-size:17px;color:#0f172a}
      #${OVERLAY_ID} .dcbpv-share-close{position:absolute;right:12px;top:10px;width:30px;height:30px;border:0;border-radius:8px;background:transparent;color:#64748b;font-size:20px;cursor:pointer}
      #${OVERLAY_ID} .dcbpv-share-close:hover{background:#f1f5f9;color:#0f172a}
      #${OVERLAY_ID} .dcbpv-share-row{display:flex;gap:8px;margin:10px 0}.dcbpv-share-row button{flex:1;padding:10px;border:1px solid #e5e7eb;border-radius:10px;background:#f8fafc;cursor:pointer;font-weight:700;color:#334155}
      #${OVERLAY_ID} .dcbpv-copy{display:flex;gap:8px;margin-top:12px}.dcbpv-copy input{min-width:0;flex:1;border:1px solid #e5e7eb;border-radius:10px;padding:10px;background:#f8fafc}.dcbpv-copy button{border:1px solid #2563eb;border-radius:10px;padding:0 14px;background:#2563eb;color:#fff;cursor:pointer;font-weight:800}
      @keyframes dcbpv-fade{from{opacity:0}to{opacity:1}}@keyframes dcbpv-pop{from{transform:translateY(12px);opacity:.75}to{transform:none;opacity:1}}@keyframes dcbpv-content-reveal{from{opacity:.7}to{opacity:1}}@keyframes dcbpv-spin{to{transform:rotate(360deg)}}
      @media(max-width:540px){#${OVERLAY_ID}{padding:8px}#${OVERLAY_ID} .dcbpv-panel{--dcbpv-thread-indent:20px;height:min(96dvh,100%);border-radius:8px}#${OVERLAY_ID} .dcbpv-header{padding:18px 14px}#${OVERLAY_ID} .dcbpv-title{font-size:18px}#${OVERLAY_ID} .dcbpv-scroll{padding:20px 14px 8px}#${OVERLAY_ID} .dcbpv-actions{padding:10px 14px}#${OVERLAY_ID} .dcbpv-thread-count,#${OVERLAY_ID} .dcbpv-writer > .dcbpv-chip:nth-child(n+3){display:none}#${OVERLAY_ID} .dcbpv-comments-header{align-items:flex-start!important;gap:6px 10px!important}#${OVERLAY_ID} .dcbpv-comments-actions{margin-left:auto!important;gap:10px!important}#${OVERLAY_ID} .dcbpv-comments-actions :is(button,a){padding:4px 0!important}#${OVERLAY_ID} .dcbpv-comment-item{margin-left:calc(min(var(--dcb-thread-depth),2) * var(--dcbpv-thread-indent))}#${OVERLAY_ID} .dcbpv-comment-item[data-dcb-thread-depth="3"]::before{box-shadow:calc(-1 * var(--dcbpv-thread-indent)) 0 var(--dcbpv-line,#ced9eb)}#${OVERLAY_ID} .dcbpv-comment-item::before,#${OVERLAY_ID} .dcbpv-comment-item::after{left:-12px!important}#${OVERLAY_ID} .dcbpv-comment-item::after{width:8px!important}#${OVERLAY_ID} .dcbpv-movie-wrap iframe{height:360px!important}}
      @media(prefers-reduced-motion:reduce){#${OVERLAY_ID}.dcbpv-enter,#${OVERLAY_ID}.dcbpv-enter .dcbpv-panel,#${OVERLAY_ID} .dcbpv-panel.dcbpv-content-reveal > :is(.dcbpv-header,.dcbpv-scroll,.dcbpv-actions){animation:none!important}#${OVERLAY_ID} button{transition:none!important}#${OVERLAY_ID} .dcbpv-scroll{scroll-behavior:auto!important}#${OVERLAY_ID} :is(.dcbpv-status-dots i,.dcbpv-spinner,.dcbpv-inline-spinner){animation:none!important;transform:none!important;opacity:1}}

      ${galleryDark} #${OVERLAY_ID}{
        color-scheme:dark;
        --dcbpv-page:#202328;
        --dcbpv-surface:#292d34;
        --dcbpv-hover:#353b45;
        --dcbpv-line:#454c57;
        --dcbpv-text:#e5e8ed;
        --dcbpv-muted:#adb6c4;
        --dcbpv-link:#a8c6ff;
        --dcbpv-danger:#ffa8aa;
        color:var(--dcbpv-text);

        .dcbpv-panel,.dcbpv-header,.dcbpv-scroll,.dcbpv-actions{background:var(--dcbpv-page);color:var(--dcbpv-text)}
        .dcbpv-header,.dcbpv-actions,.dcbpv-vote,.dcbpv-legacy-vote,.dcbpv-comment-item{border-color:var(--dcbpv-line)}
        .dcbpv-title,.dcbpv-section-title,.dcbpv-html,.dcbpv-article .write_div,.dcbpv-comment-body,
        .dcbpv-comment-html :is(.comment_wrap,.usertxt),.dcbpv-comment-meta strong,
        .dcbpv-writer-ref,.dcbpv-writer-ref .nickname{color:var(--dcbpv-text)}
        .dcbpv-writer,.dcbpv-writer-ref .ip,.dcb-uid-badge,.dcbpv-uid-badge,.dcbpv-thread-count,
        .dcbpv-comment-meta,.dcbpv-comment-item.deleted,.dcbpv-vote,.dcbpv-legacy-vote,.dcbpv-reply-button,
        .dcbpv-center,.dcbpv-empty,.dcbpv-inline-loading,.dcbpv-html .dcbpv-youtube-note{color:var(--dcbpv-muted)}
        .dcbpv-writer a,.dcbpv-html a,.dcbpv-compose-actions a{color:var(--dcbpv-link)}
        .dcbpv-comments-actions :is(button,a){color:var(--dcbpv-muted)!important}
        .dcbpv-scroll::-webkit-scrollbar-thumb{background:var(--dcbpv-line)}
        .dcbpv-icon,.dcbpv-btn:not(.primary),.dcbpv-share-popup,.dcbpv-share-row button,.dcbpv-copy input,
        .dcbpv-composer,.dcbpv-compose-actions button,.dcbpv-saved-draft,.dcbpv-resume-input,.dcbpv-recommend-auth :is(input,button),.dcbpv-filter-reveal,
        .dcbpv-filter-note,.dcbpv-pum-card,.dcbpv-html iframe.dcbpv-poll-frame{
          background:var(--dcbpv-surface);color:var(--dcbpv-text);border-color:var(--dcbpv-line)
        }
        .dcbpv-share-popup h3,.dcbpv-pum-card .nickname,.dcbpv-pum-card .cloned_subject h4,
        .dcbpv-pum-card .cloned_card_body>a,.dcbpv-pum-card .cloned_card_body p{color:var(--dcbpv-text)}
        .dcbpv-share-close,.dcbpv-pum-card .gall_writer{color:var(--dcbpv-muted)}
        .dcbpv-pum-card .gallview_head,.dcbpv-movie-note{background:var(--dcbpv-page);color:var(--dcbpv-muted);border-color:var(--dcbpv-line)}
        .dcbpv-pum-card .gallview_head h3,.dcbpv-movie-note a{color:var(--dcbpv-link)}
        .dcbpv-share-close:hover,.dcbpv-icon:hover,.dcbpv-btn:not(.primary):hover{background:var(--dcbpv-hover);color:var(--dcbpv-text)}
        .dcbpv-filter-note.danger,.dcbpv-btn.warn,.dcbpv-delete-button{color:var(--dcbpv-danger)}
        [data-act=vote-up]{background:#28364d;color:#b5d1ff;border-color:#485b79}
        [data-act=vote-down]{background:#412c34;color:#ffc0cb;border-color:#684551}
        .dcbpv-spinner,.dcbpv-inline-spinner{border-color:var(--dcbpv-line);border-top-color:var(--dcbpv-link)}
        .dcbpv-composer{background:#1e293b}
        .dcbpv-html img.dcbpv-img-broken{background:var(--dcbpv-surface);border-color:var(--dcbpv-line)}
        :is(button,a,input,[tabindex]):focus-visible{outline-color:var(--dcbpv-link)}

        .dcbpv-user-data-list,.dcbpv-user-data-list .dcbpv-menu-nick,.dcbpv-user-data-list .dcbpv-menu-danger a{
          background:var(--dcbpv-surface)!important;color:var(--dcbpv-text)!important;border-color:var(--dcbpv-line)!important
        }
        .dcbpv-user-data-list .dcbpv-menu-stat{border-color:var(--dcbpv-line)!important}
        .dcbpv-user-data-list a{color:var(--dcbpv-text)!important}
        .dcbpv-user-data-list a:hover{background:var(--dcbpv-hover)!important}
        .dcbpv-user-data-list .dcbpv-menu-num{color:var(--dcbpv-danger)!important}
        .dcbpv-user-data-list :is(.dcbpv-menu-ip,.dcbpv-menu-muted,.dcbpv-menu-arrow){color:var(--dcbpv-muted)!important}
      }
    `;
    document.head.appendChild(style);
  }

  function stopPreviewDcconObserver(){
    if (previewDcconTimer) {
      clearTimeout(previewDcconTimer);
      previewDcconTimer = 0;
    }
    if (previewDcconObserver) {
      previewDcconObserver.disconnect();
      previewDcconObserver = null;
    }
  }

  function stopPreviewPhotoObserver(){
    previewPhotoObserver?.disconnect();
    previewPhotoObserver = null;
    if (previewPhotoFrame) cancelAnimationFrame(previewPhotoFrame);
    previewPhotoFrame = 0;
    if (previewPhotoRoot && previewPhotoLoad) previewPhotoRoot.removeEventListener("load", previewPhotoLoad, true);
    previewPhotoRoot = previewPhotoLoad = null;
  }

  function disposePreviewNavigator(){
    if (!previewNavigator) return;
    const state = previewNavigator;
    previewNavigator = null;
    if (state.frame) cancelAnimationFrame(state.frame);
    state.frame = 0;
    state.scroll.removeEventListener("scroll",state.onScroll);
    window.removeEventListener("resize",state.invalidateBounds);
    state.resize?.disconnect(); state.mutations.disconnect(); state.disposeQuick?.(); state.nav.remove(); state.qmPanel.remove(); state.footer.classList.remove("dcbpv-quick");
  }

  function preparePreviewNavigator(overlay){
    if (document.hidden) return;
    const scroll = overlay.querySelector(".dcbpv-scroll"), panel = overlay.querySelector(".dcbpv-panel"), footer = overlay.querySelector(".dcbpv-actions");
    if (!scroll || !panel || !footer) return;
    if (previewNavigator?.scroll === scroll) {
      if (previewNavigator.suspended) previewNavigator.observe();
      previewNavigator.schedule();
      return;
    }
    disposePreviewNavigator();
    const nav = document.createElement("div");
    nav.className = "dcbpv-navigator"; nav.dataset.dcbOwned = "preview-navigation";
    nav.setAttribute("role","group"); nav.setAttribute("aria-label","미리보기 이동"); nav.hidden = true;
    nav.innerHTML = '<button type="button" class="dcbpv-nav-top" aria-label="미리보기 맨 위로 이동" title="맨 위로 이동">↑</button><button type="button" class="dcbpv-nav-comments"><span>댓글</span><span class="dcbpv-nav-count" hidden></span></button>';
    footer.insertBefore(nav,footer.querySelector(".dcbpv-neighbors"));
    const top = nav.firstElementChild, comments = nav.lastElementChild, count = comments.lastElementChild;
    const state = {overlay,scroll,panel,footer,nav,frame:0};
    // Use the same saved preferences, with actions scoped to this preview only.
    const qmConfig = globalThis.DCBQuickMenuConfig;
    const qmStorage = (globalThis.browser || globalThis.chrome)?.storage;
    let qmPrefs = null, qmExpanded = false, qmPrevious = null, qmRevision = 0;
    const qmSettings={}, qmPending=new Set(), qmChanged=new Set();
    const qmFeatureIds=["user","keyword","keywordHide","anonymous","foreign","activity","images","hideComments","imageComments","dccon","textcon","memo","uid","memberIp","writerActivity","font","linkWarn"].filter(id=>qmConfig?.features[id]);
    const qmPaths = {
      menu:'<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
      close:'<path d="m6 6 12 12M18 6 6 18"/>',
      top:'<path d="M5 5h14M12 20V9m-5 5 5-5 5 5"/>',
      bottom:'<path d="M5 19h14M12 4v11m-5-5 5 5 5-5"/>',
      back:'<path d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12"/>',
      list:'<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
      comments:'<path d="M20 11.5a8 8 0 0 1-8 8h-1l-6 2 1.5-4A8 8 0 1 1 20 11.5Z"/>',
      refresh:'<path d="M20 5v5h-5M4 19v-5h5M5 10a7 7 0 0 1 12-5l3 5M19 14a7 7 0 0 1-12 5l-3-5"/>',
    };
    const qmIcon = id => {
      const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
      for (const [key,value] of Object.entries({viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":"1.7","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true",focusable:"false"})) svg.setAttribute(key,value);
      svg.classList.add("dcbpv-qm-icon");svg.innerHTML=qmPaths[id] || qmConfig?.featureIcons[id] || qmPaths.menu;return svg;
    };
    const qmButton = (id,label) => {
      const b=document.createElement("button");b.type="button";b.title=label;b.setAttribute("aria-label",label);b.append(qmIcon(id));return b;
    };
    const arrow=document.createElement("span");arrow.className="dcbpv-nav-legacy";arrow.textContent="↑";top.replaceChildren(arrow,qmIcon("top"));
    comments.firstElementChild.classList.add("dcbpv-nav-legacy");comments.prepend(qmIcon("comments"));
    const group=document.createElement("div");group.className="dcbpv-qm-group";group.hidden=true;
    const qmPanel=document.createElement("div");qmPanel.className="dcbpv-qm-actions";qmPanel.id="dcbpv-quick-actions";qmPanel.setAttribute("role","group");qmPanel.setAttribute("aria-label","미리보기 퀵 메뉴 기능");qmPanel.hidden=true;
    const launcher=qmButton("menu","퀵 메뉴");launcher.className="dcbpv-qm-launcher";launcher.setAttribute("aria-expanded","false");launcher.setAttribute("aria-controls",qmPanel.id);
    group.append(launcher);nav.prepend(group);
    qmPanel.dataset.dcbOwned="preview-navigation";footer.prepend(qmPanel);state.qmPanel=qmPanel;
    const qmActions = {bottom:"미리보기 맨 아래로",back:"이전 스크롤 위치",list:"게시글 목록으로 복귀",refresh:"미리보기 게시글·댓글 새로 불러오기",...Object.fromEntries(qmFeatureIds.map(id=>[id,qmConfig.actions[id]]))};
    const qmButtons=new Map();
    const qmEnabled=()=>!!qmPrefs?.enabled && qmPrefs.scope!=="list";
    function setExpanded(value){
      if(qmExpanded===value)return;
      const position=scroll.scrollTop;
      const restoreFocus=!value && qmPanel.contains(document.activeElement);
      qmExpanded=value;qmPanel.hidden=!value;launcher.setAttribute("aria-expanded",String(value));launcher.replaceChildren(qmIcon(value?"close":"menu"));
      syncDockBottom();scroll.scrollTop=position;
      if(restoreFocus)launcher.focus({preventScroll:true});
      state.schedule?.();
    }
    async function qmRun(id){
      if(!qmEnabled() || (id!=="top" && id!=="comments" && qmPrefs.hidden.includes(id)))return;
      if(qmFeatureIds.includes(id)){
        if(qmPending.has(id))return;qmPending.add(id);state.schedule();
        try{Object.assign(qmSettings,await qmConfig.toggle(id,globalThis.browser||globalThis.chrome));}
        catch(_){const b=qmButtons.get(id);if(b)b.title=qmConfig.actions[id]+" · 저장 실패";}
        finally{qmPending.delete(id);state.schedule();}return;
      }
      if(id==="back" && qmPrevious===null)return;
      if(id==="top"){top.click();return;}
      if(id==="comments"){if(!comments.hidden)comments.click();return;}
      setExpanded(false);
      if(id==="bottom")move(scroll.scrollHeight,null);
      if(id==="back"){const position=qmPrevious;qmPrevious=null;move(position,null,false);}
      if(id==="list")closePreview();
      if(id==="refresh")overlay.querySelector(".dcbpv-header [data-act=reload]")?.click();
      if(overlay.isConnected && (id==="bottom"||id==="back"))launcher.focus({preventScroll:true});
      state.schedule();
    }
    for(const [id,label] of Object.entries(qmActions)){
      const b=qmButton(id,label);b.dataset.previewAction=id;b.addEventListener("click",()=>qmRun(id));qmButtons.set(id,b);
    }
    launcher.addEventListener("click",event=>{
      setExpanded(!qmExpanded);
      if(qmExpanded && event.detail===0)qmPanel.querySelector("button:not([hidden]):enabled")?.focus({preventScroll:true});
    });
    function applyQuick(raw){
      if(previewNavigator!==state || !qmConfig)return;
      qmPrefs=qmConfig.normalize(raw);setExpanded(false);
      for(const id of qmPrefs.order){const b=qmButtons.get(id);if(b){b.hidden=qmPrefs.hidden.includes(id);qmPanel.append(b);}}
      state.schedule();
    }
    const onQuickChange=(changes,area)=>{
      if(area==="sync"){
        if(changes[qmConfig?.KEY]){qmRevision++;applyQuick(changes[qmConfig.KEY].newValue);}
        for(const key of qmConfig?.keys||[])if(changes[key]){qmChanged.add(key);qmSettings[key]=changes[key].newValue;}
        state.schedule();
      }
      if(area==="local"&&changes.dcbImageBlockConfig)qmConfig.readSettings(globalThis.browser||globalThis.chrome).then(data=>{qmSettings.dcbImageBlockConfig=data.dcbImageBlockConfig;state.schedule();}).catch(()=>{});
    };
    const dismissQuick=event=>{if(qmExpanded && !footer.contains(event.target))setExpanded(false);};
    state.quickKey=event=>{
      if(!qmEnabled() || event.defaultPrevented || event.isComposing || document.getElementById(SHARE_ID))return false;
      if(event.key==="Escape" && qmExpanded){setExpanded(false);launcher.focus({preventScroll:true});return true;}
      if(!qmPrefs.shortcuts || event.repeat || !event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.target.closest?.('input,textarea,select,iframe,[contenteditable]:not([contenteditable=false]),[role=textbox]'))return false;
      const id={KeyT:"top",KeyB:"bottom",KeyR:"back",KeyL:"list",KeyC:"comments"}[event.code];
      if(!id || qmPrefs.hidden.includes(id) || (id==="back" && qmPrevious===null) || (id==="comments" && comments.hidden))return false;
      qmRun(id);return true;
    };
    state.disposeQuick=()=>{qmStorage?.onChanged?.removeListener?.(onQuickChange);overlay.removeEventListener("click",dismissQuick);};
    overlay.addEventListener("click",dismissQuick);
    const syncDockBottom = () => {
      const value=`${footer.offsetHeight+8}px`;
      if(panel.style.getPropertyValue("--dcbpv-dock-bottom")!==value)panel.style.setProperty("--dcbpv-dock-bottom",value);
      const maxHeight=`${Math.max(0,scroll.clientHeight-16)}px`;
      if(panel.style.getPropertyValue("--dcbpv-dock-max-height")!==maxHeight)panel.style.setProperty("--dcbpv-dock-max-height",maxHeight);
    };
    scroll.id ||= "dcbpv-reading-scroll";
    top.setAttribute("aria-controls",scroll.id);
    let controlsDirty = true;
    const syncControls = quick => {
      const target = overlay.querySelector(".dcbpv-comments");
      const total = currentPreviewData?.commentTotal;
      const known = Number.isSafeInteger(total) && total >= 0;
      const text = known ? total.toLocaleString("ko-KR") : "";
      if (count.hidden === known) count.hidden = !known;
      if (count.textContent !== text) count.textContent = text;
      const label = known ? `미리보기 댓글로 이동 · 전체 ${text}개` : "미리보기 댓글로 이동";
      if (comments.title !== label) {comments.setAttribute("aria-label",label); comments.title = label;}
      comments.hidden = !target;
      if (target) {
        target.id ||= "dcbpv-comments-section";
        if (comments.getAttribute("aria-controls") !== target.id) comments.setAttribute("aria-controls",target.id);
      }
      nav.classList.toggle("dcbpv-quick",quick);footer.classList.toggle("dcbpv-quick",quick);group.hidden=!quick;
      if(quick){
        const size={small:30,medium:36,large:44}[qmPrefs.size];
        // Floating-only side, gap, opacity and layout preferences do not apply inside the footer.
        footer.style.setProperty("--qm-size",size+"px");footer.style.setProperty("--qm-launch",(size+8)+"px");footer.style.setProperty("--qm-icon",({small:17,medium:20,large:23})[qmPrefs.size]+"px");
        qmButtons.get("back").disabled=qmPrevious===null;
        for(const id of qmFeatureIds){const b=qmButtons.get(id);b.disabled=qmPending.has(id);b.setAttribute("aria-pressed",String(qmConfig.isOn(id,qmSettings)));}
      }else{setExpanded(false);}
    };
    const update = () => {
      state.frame = 0;
      if (previewNavigator !== state) return;
      if (!overlay.isConnected || !scroll.isConnected) return disposePreviewNavigator();
      const quick=qmEnabled();
      if (controlsDirty) {
        controlsDirty = false;
        syncControls(quick);
      }
      // Quick Menu controls remain in the footer, including at scrollTop=0.
      // Legacy navigation keeps its original top-button visibility behavior.
      const hideTop = !quick && scroll.scrollTop < 120;
      if (top.hidden !== hideTop) top.hidden = hideTop;
      nav.hidden = !quick && top.hidden && comments.hidden;
      syncDockBottom();
    };
    const scheduleLayout = () => {
      if (!state.frame && !state.suspended) state.frame = requestAnimationFrame(update);
    };
    state.schedule = () => { controlsDirty = true; scheduleLayout(); };
    state.invalidateBounds = scheduleLayout;
    const move = (position,focus,save=true) => {
      if(qmEnabled() && save)qmPrevious=scroll.scrollTop;
      scroll.scrollTo({top:Math.max(0,position),behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
      if (focus) {if (!focus.matches("a,button,input,textarea,[tabindex]")) focus.tabIndex = -1;focus.focus({preventScroll:true});}
      state.schedule();
    };
    top.addEventListener("click",event => {event.preventDefault();event.stopPropagation();setExpanded(false);move(0,overlay.querySelector(".dcbpv-title a"));});
    comments.addEventListener("click",event => {
      event.preventDefault();event.stopPropagation();setExpanded(false);
      const target = overlay.querySelector(".dcbpv-comments");
      if (target) move(scroll.scrollTop + target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 12,target.querySelector(".dcbpv-comments-title"));
    });
    state.mutations = new MutationObserver(changes => {
      if (changes.some(change => change.target.matches?.(".dcbpv-comments-title"))) state.schedule();
      else if (changes.some(change => change.target.matches?.(".dcbpv-composer,.dcbpv-composer-slot,.dcbpv-header,.dcbpv-actions"))) state.invalidateBounds();
    });
    if (typeof ResizeObserver === "function") state.resize = new ResizeObserver(state.invalidateBounds);
    state.observe = () => {
      state.suspended = false;
      controlsDirty = true;
      state.mutations.observe(panel,{subtree:true,childList:true,attributes:true,attributeFilter:["class","style"]});
      for (const node of [panel,scroll,overlay.querySelector(".dcbpv-header"),overlay.querySelector(".dcbpv-actions")]) if (node) state.resize?.observe(node);
    };
    state.suspend = () => {
      state.suspended = true;
      state.resize?.disconnect();
      state.mutations.disconnect();
      if (state.frame) cancelAnimationFrame(state.frame);
      state.frame = 0;
    };
    state.observe();
    // Footer geometry is independent of reading scroll position.
    state.onScroll = () => {
      if (!qmEnabled() && top.hidden !== (scroll.scrollTop < 120)) scheduleLayout();
    };
    scroll.addEventListener("scroll",state.onScroll,{passive:true});
    window.addEventListener("resize",state.invalidateBounds,{passive:true});
    previewNavigator = state; state.schedule();
    if(qmConfig && qmStorage?.sync){
      qmStorage.onChanged?.addListener(onQuickChange);
      const revision=qmRevision;
      qmConfig.readSettings(globalThis.browser||globalThis.chrome).then(data=>{for(const key of qmConfig.keys)if(!qmChanged.has(key))qmSettings[key]=data[key];state.schedule();}).catch(()=>{});
      Promise.resolve(qmStorage.sync.get({[qmConfig.KEY]:null})).then(data=>{if(qmRevision===revision)applyQuick(data[qmConfig.KEY]);}).catch(()=>{});
    }
  }

  function emitPreviewContent(root, addedRows){
    document.dispatchEvent(new CustomEvent("dcb-preview-content", { detail: { root: root || null, addedRows } }));
  }

  let recoveryTimer = 0;
  function resetPreviewSurface(){
    previewFilterRevision++;
    appliedPreviewSettings = null;
    revealedArticle = null;
    revealedComments.clear();
    disposeCommentOrder(document.getElementById(OVERLAY_ID));
    clearTimeout(recoveryTimer);
    recoveryTimer = 0;
    stopCommentClock(document.getElementById(OVERLAY_ID));
    globalThis.DCBPhotoViewer?.close();
    commentPageObserver?.disconnect();
    commentPageObserver = null;
    mediaObserver?.disconnect();
    mediaObserver = null;
    commentsObserver?.disconnect();
    commentsObserver = null;
    previewComposerObserver?.disconnect();
    previewComposerObserver = null;
    disposePreviewVote();
    stopPreviewDcconObserver();
    stopPreviewPhotoObserver();
    disposePreviewNavigator();
    previewMovieRequests.forEach((controller) => controller.abort());
    previewMovieRequests.clear();
    if (previewFilterRerenderTimer) {
      clearTimeout(previewFilterRerenderTimer);
      previewFilterRerenderTimer = 0;
    }
    const overlay = document.getElementById(OVERLAY_ID);
    disposePreviewVideos();
    if (overlay && currentPreviewData) parkPreviewImages(overlay, currentPreviewData);
    (previewMediaSettleTimers.get(overlay) || []).forEach(clearTimeout);
    (previewMediaSettleTimers.get(overlay?.querySelector(".dcbpv-comment-html")) || []).forEach(clearTimeout);
    if (overlay) {
      previewMediaSettleTimers.delete(overlay);
      overlay.classList.remove("dcbpv-enter");
      overlay.removeAttribute("data-dcbpv-url");
      overlay.removeAttribute("data-dcbpv-error-url");
      // Keep the current panel until the next render assigns innerHTML in one
      // synchronous step. This avoids an intermediate blank frame during
      // settings/filter rerenders while preserving the existing shell node.
    }
    return overlay;
  }

  function handlePreviewOverlayClick(event){
    const overlay = event.currentTarget;
    const data = currentPreviewData;
    if (event.isTrusted && !event.ctrlKey && !event.shiftKey && !event.metaKey && !event.altKey &&
        event.target.matches('img,video.dcbpv-animated-media') && globalThis.DCBPhotoViewer?.open(event.target)) {
      event.preventDefault();
      return;
    }
    const menu = event.target.closest("[data-dcbpv-user-menu='1']");
    const menuAction = event.target.closest("[data-dcbpv-menu-act]")?.dataset?.dcbpvMenuAct;
    if (menuAction && menu) {
      event.preventDefault();
      event.stopPropagation();
      if(menuAction==='search-loaded'){
        if(event.isTrusted && globalThis.DCBSearchLoadedAuthor && !previewComposer?.submitting){
          const {uid,ip}=menu.dataset;
          closePreview();
          globalThis.DCBSearchLoadedAuthor?.({uid,ip});
        }
        return;
      }
      handlePreviewUserMenuAction(menu, menuAction);
      return;
    }

    const previewWriterTarget = event.target.closest(".dcbpv-writer-ref .nickname, .dcbpv-writer-ref .ip");
    if (previewWriterTarget && data) {
      event.preventDefault();
      event.stopPropagation();
      openPreviewUserMenu(previewWriterTarget, data);
      return;
    }

    if (!menu) closePreviewUserMenu(overlay);
    const revealButton = event.target.closest("[data-dcbpv-reveal]");
    if (revealButton && data) {
      if (!event.isTrusted) return;
      const key = revealButton.dataset.dcbpvReveal;
      if (key === "article") {
        const body = overlay.querySelector(".dcbpv-article");
        if (body?.contains(revealButton) && body.dataset.dcbpvOriginalHtml !== undefined) {
          revealedArticle = {title:data.title, html:data.articleHTML};
          body.innerHTML = body.dataset.dcbpvOriginalHtml;
          delete body.dataset.dcbpvFiltered;
          delete body.dataset.dcbpvOriginalHtml;
          overlay.querySelector(".dcbpv-title a").textContent = data.title;
          emitPreviewContent(body);
          markRenderedPreviewRead(data, overlay);
        }
        revealButton.closest(".dcbpv-filter-note")?.remove();
        settlePreviewMedia(overlay, data.fetchedUrl || data.url);
        return;
      }
      const note = revealButton.closest(".dcbpv-filter-note");
      const row = note?.previousElementSibling;
      if (!row?.matches(".dcbpv-comment-item") || row.dataset.dcbpvSoftKey !== key || !note.getClientRects().length ||
          row.dataset.dcbpvBlockedReason !== "keyword-hide" || row.dataset.dcbpvBlockedParent) return;
      const id = uniqueCommentIds.get(row);
      revealedComments.set(id ? 'id:' + id : key, {
        signature: previewCommentSignature(row),
        // Without a native ID the index is valid only for this exact list.
        source: id ? null : data.commentsHTML
      });
      row.classList.remove("dcbpv-filter-hidden");
      note.remove();
      summarizeHiddenComments(overlay);
      updatePreviewThreadDesign(overlay);
      return;
    }

    if (event.target === overlay) return closePreview();
    const act = event.target.closest("[data-act]")?.dataset.act;
    if(!act && data && event.button===0){
      const body=event.target.closest('.dcbpv-comment-body');
      if(body && !event.target.closest('a,button,input,textarea,img,video,audio,iframe,.dcbpv-dccon,.dccon,.coment_dccon_img,.coment_dccon_txt') && !window.getSelection()?.toString()){
        const row=body.closest('.dcbpv-comment-item');
        if(row && !row.matches('.deleted,.dory')) return openPreviewComposer(data,row.dataset.dcbpvNativeId||'invalid',{focus:true});
      }
    }
    if (!act) return;
    if (act === "close") return closePreview();
    if (act === "retry") return openPreview(overlay.dataset.dcbpvErrorUrl, { force: true });
    if (!data) return;
    // MAIN handles the original trusted click; messaging never submits a vote.
    if (act === 'vote-up' || act === 'vote-down') return;
    if (act === "compose") return togglePreviewComposer(data);
    if (act === "compose-reply") return openPreviewComposer(data, event.target.closest("[data-target]")?.dataset.target || "invalid",{focus:true});
    if (act === "compose-reply-cancel") return openPreviewComposer(data,'',{focus:true});
    if (act === "compose-delete") return openPreviewDelete(event.target.closest('[data-target]')?.dataset.target||'');
    if (act === "compose-cancel") return cancelPreviewComposer();
    if (act === "open") return window.open(data.url, "_blank", "noopener");
    if (act === "report" && data.reportUrl) return window.open(data.reportUrl, "_blank", "noopener");
    if (act === "reload") {
      const button = event.target.closest("[data-act=reload]");
      if (button === overlay.querySelector(".dcbpv-header [data-act=reload]")) {
        return openPreview(data.url, { force: true });
      }
      if (event.isTrusted && button === overlay.querySelector(".dcbpv-comments-actions [data-act=reload]")) {
        return refreshPreviewComments(data,button);
      }
      return;
    }
    if (act === "share") return showShare(data);
  }

  function previewOverlay(){
    let overlay = document.getElementById(OVERLAY_ID);
    if (overlay) return overlay;
    overlay = document.createElement("div");
    overlay.id = OVERLAY_ID;
    overlay.dataset.dcbOwned = "preview";
    // A drag from the article to the backdrop produces a click on their
    // common ancestor (the overlay), even though it began inside the panel.
    let backdropPointer = null;
    let backdropClick = false;
    overlay.addEventListener("pointerdown", event => {
      backdropClick = false;
      backdropPointer = event.isPrimary && event.button === 0 && event.target === overlay ? event.pointerId : null;
    }, true);
    overlay.addEventListener("pointerup", event => {
      backdropClick = backdropPointer === event.pointerId && document.elementFromPoint(event.clientX,event.clientY) === overlay;
      backdropPointer = null;
    }, true);
    overlay.addEventListener("pointercancel", () => { backdropPointer = null; backdropClick = false; });
    overlay.addEventListener("click", event => {
      if (event.target !== overlay || !event.detail || backdropClick) handlePreviewOverlayClick(event);
      backdropClick = false;
    });
    overlay.addEventListener("error", handlePreviewImageError, true);
    return overlay;
  }

  function mountPreview(overlay){
    overlay.toggleAttribute("data-motion-paused", document.hidden);
    const isNewSession = !previewScrollLock;
    if (!previewScrollLock) {
      previewReturnFocus = document.activeElement;
      previewScrollLock = {
        value: document.documentElement.style.getPropertyValue("overflow"),
        priority: document.documentElement.style.getPropertyPriority("overflow")
      };
      document.documentElement.style.setProperty("overflow", "hidden");
    }
    if (isNewSession) overlay.classList.add("dcbpv-enter");
    if (!overlay.isConnected) document.documentElement.appendChild(overlay);
    (overlay.querySelector("[data-act='close']") || overlay.querySelector(".dcbpv-panel"))?.focus({ preventScroll: true });
    emitPreviewState(true);
  }

  function closePreview({ preserveSession = false } = {}){
    rememberScroll();
    if (!preserveSession && history.state?.dcbPreview === listSession) history.back();
    resumeArticleUrl = "";
    newCommentIds.delete(currentPreviewData);
    suspendPreviewComposer();
    const overlay = resetPreviewSurface();
    if (overlay) overlay.remove();
    currentPreviewData = null;
    if (preserveSession) return;
    splitQuery="";
    previewOriginList = null;
    fullPreviewMode = "article";
    clearPreviewLoadingTimer();
    cancelScheduledPreview();
    previewRequestVersion += 1;
    activeAbort?.abort();
    activeAbort = null;
    activeRequestKey = "";
    activeOpenPromise = null;
    if (previewScrollLock) {
      const { value, priority } = previewScrollLock;
      if (value) document.documentElement.style.setProperty("overflow", value, priority);
      else document.documentElement.style.removeProperty("overflow");
      previewScrollLock = null;
    }
    if (previewReturnFocus?.isConnected) previewReturnFocus.focus({ preventScroll: true });
    previewReturnFocus = null;
    emitPreviewState(false);
  }

  function renderLoading(){
    suspendPreviewComposer();
    installPreviewCss();
    const overlay = resetPreviewSurface() || previewOverlay();
    currentPreviewData = null;
    overlay.innerHTML = `
      <section class="dcbpv-panel dcbpv-loading-panel" role="dialog" aria-modal="true" aria-label="게시글 미리보기 불러오는 중" tabindex="-1">
        <div class="dcbpv-load-track" aria-hidden="true"></div>
        <div class="dcbpv-center dcbpv-load-stage">
          <div class="dcbpv-load-mark" aria-hidden="true">
            <span class="dcbpv-load-halo"></span><span class="dcbpv-load-ring"></span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20zM14 3.5V8h4M9 12h6M9 15.5h6"/></svg>
          </div>
          <div class="dcbpv-load-copy" role="status" aria-live="polite" aria-atomic="true"><strong>게시글을 불러오는 중</strong><small>준비되는 대로 내용을 표시합니다.</small></div>
          <div class="dcbpv-load-skeleton" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
        </div>
        <nav class="dcbpv-actions" aria-label="불러오기 작업"><button type="button" class="dcbpv-btn" data-act="close">닫기</button></nav>
      </section>`;
    mountPreview(overlay);
  }

  function offerCachedArticle(overlay,url){
    if (fullPreviewMode !== 'article' || document.hidden) return;
    const key = previewCacheKey(url);
    const entry = cache.get(key);
    if (!entry || entry.data.articleUnavailable || !entry.data.articleHTML || entry.data.commentsPending ||
        Date.now() >= entry.time + CACHE_TTL) return;
    const version = previewRequestVersion;
    const action = document.createElement('button');
    action.className = 'dcbpv-btn';
    action.type = 'button';
    const stamp = new Date(entry.time).toLocaleTimeString('ko-KR');
    action.textContent = '저장된 본문 보기 · ' + stamp;
    const controls = overlay.querySelector('[data-act=close]').parentElement;
    controls.style.flexWrap = 'wrap';
    controls.before(action);
    const valid = () => action.isConnected && version === previewRequestVersion && !document.hidden &&
      overlay.dataset.dcbpvErrorUrl === url && entry === cache.get(key) && Date.now() < entry.time + CACHE_TTL;
    recoveryTimer = setTimeout(()=>{
      recoveryTimer = 0;
      if (version !== previewRequestVersion || !action.isConnected) return;
      if (action.hidden) closePreview();
      else action.remove();
    },entry.time + CACHE_TTL - Date.now());
    action.addEventListener('click',async event=>{
      if (!event.isTrusted || action.disabled || !valid()) return;
      action.disabled = true;
      try {
        const conf = await previewSettings({forLite:true,url});
        if (!valid()) return;
        const snapshot = liteSnapshotFromData(entry.data);
        const result = liteFilter(snapshot,conf);
        // The text-only reader cannot run the live account lookup or show embeds.
        if (conf.dcbImageAccountRules?.enabled || result.message || result.keyword || !snapshot.body) {
          action.textContent = '현재 설정에서 표시할 수 있는 본문이 없습니다.';
          return;
        }
        const text = document.createElement('div');
        text.className = 'dcbpv-cached-text';
        text.tabIndex = 0;
        text.setAttribute('role','region');
        text.setAttribute('aria-label','저장된 본문 · 읽기 전용');
        text.style.cssText = 'white-space:pre-wrap;text-align:left;overflow-wrap:anywhere;overflow:auto;max-height:45vh;max-width:min(72ch,75vw);padding:12px;line-height:1.7';
        text.textContent = snapshot.body;
        action.hidden = true;
        overlay.querySelector('[role=alert]').textContent = stamp + '에 저장된 본문 · 읽기 전용';
        action.after(text);
        text.focus({preventScroll:true});
      } catch {
        if (valid()) action.textContent = '차단 설정을 확인하지 못했습니다.';
      }
    });
  }

  function renderError(message, url, status, transient){
    suspendPreviewComposer();
    installPreviewCss();
    const overlay = resetPreviewSurface() || previewOverlay();
    currentPreviewData = null;
    overlay.dataset.dcbpvErrorUrl = url;
    overlay.innerHTML = `
      <section class="dcbpv-panel" role="dialog" aria-modal="true" aria-label="미리보기를 열 수 없습니다" tabindex="-1">
        <div class="dcbpv-center">
          <div>
            <div style="font-size:34px;margin-bottom:10px">⚠️</div>
            <strong role="alert">미리보기를 열 수 없습니다</strong>
            <div style="font-size:12px;margin-top:8px;color:#94a3b8">${escapeText(message)}</div>
            <div style="display:flex;gap:8px;justify-content:center;margin-top:16px">
              ${ARTICLE_READ_NOTICES.has(status) ? "" : '<button class="dcbpv-btn primary" data-act="retry">다시 시도</button>'}
              <a class="dcbpv-btn" href="${escapeText(url)}" target="_blank" rel="noopener noreferrer">원문 보기</a>
              <button class="dcbpv-btn" data-act="close">닫기</button>
            </div>
          </div>
        </div>
      </section>`;
    if (transient) offerCachedArticle(overlay,url);
    mountPreview(overlay);
  }

  function stripUnsafe(container, baseUrl){
    if (!container) return null;
    // Resolve only validated YouTube frames before dropping lazy/event/style
    // attributes. This same path also covers serialized comments and cache HTML.
    normalizePreviewYouTubeEmbeds(container, baseUrl);
    normalizePreviewYouTubeFrames(container, baseUrl);
    container.querySelectorAll("script,style,noscript,template,object,embed,base,meta,link,form,svg,math").forEach((node) => node.remove());
    const urlAttributes = new Set(["src", "href", "xlink:href", "poster", "background", "action", "formaction"]);
    container.querySelectorAll("*").forEach((node) => {
      [...node.attributes].forEach((attr) => {
        const name = attr.name.toLowerCase();
        if (name.startsWith("on") || name === "srcdoc" || name === "data-act" || name === "data-dcb-owned" ||
            /^data-dcbpv-(?:reveal|original-html|menu-act|user-menu|soft-key)$/.test(name)) {
          node.removeAttribute(attr.name);
          return;
        }
        if (urlAttributes.has(name)) {
          try {
            if (!attr.value.trim()) throw new Error("Empty URL");
            const url = new URL(attr.value, baseUrl || location.href);
            const contactLink = name === "href" && node.tagName === "A" && /^(?:mailto|tel):$/.test(url.protocol);
            if (!/^https?:$/.test(url.protocol) && !contactLink) throw new Error("Unsupported URL");
            node.setAttribute(attr.name, url.href);
          } catch (_) {
            node.removeAttribute(attr.name);
          }
        }
        const nativeMovieId = name === "id" && node.tagName === "IFRAME" && /^movie(?:Icon|_iframe_)\d+$/.test(attr.value);
        if (name === "srcset" || name === "style" || name === "id" && !nativeMovieId) node.removeAttribute(attr.name);
      });
    });
    return container;
  }

  const IMAGE_SOURCE_ATTRS = [
    "data-original", "data-original-url", "data-original-src", "data-src", "data-lazy", "data-lazy-src",
    "data-url", "data-file", "data-file-url", "data-img", "data-image", "data-full", "data-full-src",
    "data-thumb", "data-thumbnail", "data-view-src", "data-viewimage", "data-org", "data-org-src",
    "data-gif", "data-webp", "data-mp4", "srcset", "src"
  ];

  const decodeMediaUrl = (value) => String(value || "")
    .trim()
    .replace(/&amp;/g, "&")
    .replace(/\\\//g, "/")
    .replace(/^['\"]+|['\"]+$/g, "");

  const YOUTUBE_HOSTS = new Set([
    "youtube.com", "www.youtube.com", "m.youtube.com",
    "youtube-nocookie.com", "www.youtube-nocookie.com", "youtu.be"
  ]);
  const YOUTUBE_SOURCE_ATTRS = [
    "src", "data-src", "data-original", "data-original-src", "data-original-url",
    "data-lazy", "data-lazy-src", "data-url", "data-embed-src", "data-video-url",
    "data-youtube-url", "data-youtube-src", "data-youtube-id", "data-yt-video-id", "data-ytid"
  ];

  function previewYouTubeUrl(value, baseUrl){
    let source;
    try {
      source = new URL(decodeMediaUrl(value), baseUrl || location.href);
    } catch (_) { return null; }
    if (!/^https?:$/.test(source.protocol) || !YOUTUBE_HOSTS.has(source.hostname) ||
        source.username || source.password || source.port) return null;

    const path = source.pathname;
    const id = source.hostname === "youtu.be"
      ? path.match(/^\/([A-Za-z0-9_-]{11})\/?$/)?.[1]
      : path.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/)?.[1] ||
        (/^\/watch\/?$/.test(path) ? source.searchParams.get("v") : "");
    if (!/^[A-Za-z0-9_-]{11}$/.test(id || "")) return null;

    const noCookie = source.hostname === "youtube-nocookie.com" || source.hostname === "www.youtube-nocookie.com";
    const embed = new URL(`https://${noCookie ? "www.youtube-nocookie.com" : "www.youtube.com"}/embed/${id}`);
    const seconds = (raw) => {
      if (!/^\d+$/.test(raw || "")) return null;
      const number = Number(raw);
      return Number.isSafeInteger(number) && number <= 2_147_483_647 ? number : null;
    };
    let start = seconds(source.searchParams.get("start"));
    if (start === null) {
      const rawTime = source.searchParams.get("t") || source.hash.match(/^#t=(.+)$/)?.[1] || "";
      start = seconds(rawTime);
      if (start === null) {
        const units = rawTime.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
        if (units && units[0]) start = seconds(String(Number(units[1] || 0) * 3600 + Number(units[2] || 0) * 60 + Number(units[3] || 0)));
      }
    }
    const end = seconds(source.searchParams.get("end"));
    if (start !== null && start > 0) embed.searchParams.set("start", String(start));
    if (end !== null && end > (start || 0)) embed.searchParams.set("end", String(end));
    for (const name of ["rel", "cc_load_policy"]) {
      const value = source.searchParams.get(name);
      if (/^[01]$/.test(value || "")) embed.searchParams.set(name, value);
    }
    const captions = source.searchParams.get("cc_lang_pref");
    if (/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(captions || "")) embed.searchParams.set("cc_lang_pref", captions);
    const annotations = source.searchParams.get("iv_load_policy");
    if (annotations === "1" || annotations === "3") embed.searchParams.set("iv_load_policy", annotations);
    const list = source.searchParams.get("list");
    if (/^[A-Za-z0-9_-]{2,100}$/.test(list || "")) embed.searchParams.set("list", list);
    const playlist = source.searchParams.get("playlist");
    if (playlist && playlist.length <= 599 && playlist.split(",").every((item) => /^[A-Za-z0-9_-]{11}$/.test(item))) {
      embed.searchParams.set("playlist", playlist);
    }
    const index = seconds(source.searchParams.get("index"));
    if (index !== null && embed.searchParams.has("list")) embed.searchParams.set("index", String(index));
    // No inherited autoplay, API origin, tracking or redirect parameters.
    embed.searchParams.set("autoplay", "0");
    embed.searchParams.set("controls", "1");
    embed.searchParams.set("fs", "1");
    embed.searchParams.set("playsinline", "1");
    const watch = new URL("https://www.youtube.com/watch");
    watch.searchParams.set("v", id);
    if (start !== null && start > 0) watch.searchParams.set("t", `${start}s`);
    if (/^[A-Za-z0-9_-]{2,100}$/.test(list || "")) watch.searchParams.set("list", list);
    return { id, embedUrl: embed.href, watchUrl: watch.href, shorts: /^\/shorts\//.test(path) };
  }

  function previewYouTubeMediaFromFrame(iframe, baseUrl){
    if (!iframe?.getAttribute) return null;
    for (const name of YOUTUBE_SOURCE_ATTRS) {
      const value = iframe.getAttribute(name);
      if (!value) continue;
      const idOnly = /^(?:data-youtube-id|data-yt-video-id|data-ytid)$/.test(name)
        && /^[A-Za-z0-9_-]{11}$/.test(value.trim());
      const media = idOnly
        ? previewYouTubeUrl(`https://www.youtube.com/embed/${value.trim()}`, baseUrl)
        : previewYouTubeUrl(value, baseUrl);
      if (media) return media;
    }
    return null;
  }

  const YOUTUBE_EMBED_SOURCE_ATTRS = [
    "data-youtube-url", "data-youtube-src", "data-youtube-id", "data-yt-video-id", "data-ytid",
    "data-embed-src", "data-video-url", "data-video-id", "data-videoid", "video-id",
    "data-src", "data-original", "data-original-src", "data-original-url", "data-url"
  ];

  const YOUTUBE_EMBED_CONTAINER_SELECTOR = [
    ...YOUTUBE_EMBED_SOURCE_ATTRS.map((name) => `[${name}]`),
    "embed",
    "video-cover", "cued-overlay", "[class*='ytmVideoCoverHost']", "[class*='ytmCuedOverlayHost']",
    "[class*='ytmVideoInfo']"
  ].join(",");
  const YOUTUBE_DISCOVERY_SELECTOR = [
    "[data-youtube-url]", "[data-youtube-src]", "[data-youtube-id]", "[data-yt-video-id]", "[data-ytid]",
    "[data-embed-src]", "[data-video-url]", "[data-video-id]", "[data-videoid]", "[video-id]",
    "embed",
    "video-cover", "cued-overlay", "[class*='ytmVideoCoverHost']", "[class*='ytmCuedOverlayHost']",
    "[class*='ytmVideoInfo']"
  ].join(",");

  function isYouTubeMarkedContainer(element){
    if (!element?.matches) return false;
    const marker = `${element.tagName || ""} ${element.id || ""} ${String(element.className || "")}`;
    return /(?:youtube|ytmVideo|ytmCued|video-cover|cued-overlay)/i.test(marker);
  }

  function previewYouTubeMediaFromElement(element, baseUrl){
    if (!element?.getAttribute || element.matches?.("iframe")) return null;
    // Do not reinterpret ordinary href/text links as players. Only explicit
    // data media attributes on a non-image element are eligible here.
    if (element.matches?.("img,source,video")) return null;
    const sourceAttrs = element.matches?.("embed") ? ["src", ...YOUTUBE_EMBED_SOURCE_ATTRS] : YOUTUBE_EMBED_SOURCE_ATTRS;
    for (const name of sourceAttrs) {
      const value = element.getAttribute(name);
      if (!value) continue;
      const idOnly = /^(?:data-youtube-id|data-yt-video-id|data-ytid)$/.test(name)
        && /^[A-Za-z0-9_-]{11}$/.test(value.trim());
      const markedId = /^(?:data-video-id|data-videoid|video-id)$/.test(name)
        && isYouTubeMarkedContainer(element)
        && /^[A-Za-z0-9_-]{11}$/.test(value.trim());
      if (/^(?:data-video-id|data-videoid|video-id)$/.test(name) && !markedId) continue;
      const media = idOnly || markedId
        ? previewYouTubeUrl(`https://www.youtube.com/embed/${value.trim()}`, baseUrl)
        : previewYouTubeUrl(value, baseUrl);
      if (media) return media;
    }

    // Mobile YouTube player markup may expose the video only through a nested
    // watch link inside a ytm*/video-cover custom element. Treat that link as
    // media metadata only in this explicitly marked player context; ordinary
    // article hyperlinks remain ordinary links.
    if (isYouTubeMarkedContainer(element)) {
      for (const link of element.querySelectorAll?.("a[href]") || []) {
        const media = previewYouTubeUrl(link.getAttribute("href"), baseUrl);
        if (media) return media;
      }
    }
    return null;
  }

  function normalizePreviewYouTubeEmbeds(root, baseUrl){
    if (!root) return;
    const selector = YOUTUBE_EMBED_CONTAINER_SELECTOR;
    const candidates = [...(root.querySelectorAll?.(selector) || [])];
    if (root.matches?.(selector)) candidates.unshift(root);
    const seen = new Set();
    root.querySelectorAll?.("iframe").forEach((iframe) => {
      const media = previewYouTubeMediaFromFrame(iframe, baseUrl);
      if (media) seen.add(media.embedUrl);
    });
    for (const element of candidates) {
      if (!element.parentNode || element.closest?.("iframe,.dcbpv-youtube-wrap,.dcbpv-movie-wrap,.dcbpv-poll-frame")) continue;
      if (isUtilityContainer(element)) continue;
      const media = previewYouTubeMediaFromElement(element, baseUrl);
      if (!media) continue;
      if (seen.has(media.embedUrl)) {
        element.remove();
        continue;
      }
      seen.add(media.embedUrl);
      const factory = element.ownerDocument || document;
      const iframe = factory.createElement("iframe");
      iframe.className = "dcbpv-youtube-frame";
      iframe.dataset.dcbpvYoutubeSource = "1";
      if (media.shorts) iframe.dataset.dcbpvYoutubeShortId = media.id;
      iframe.src = media.embedUrl;
      iframe.title = "YouTube 동영상 플레이어";
      element.replaceWith(iframe);
    }
  }

  function appendAdjacentPreviewYouTubeMedia(source, clone, baseUrl){
    if (!source?.parentElement || !clone?.appendChild) return;

    const parent = source.parentElement;
    const children = [...parent.children];
    const sourceIndex = children.indexOf(source);
    if (sourceIndex < 0) return;

    const selector = `iframe,${YOUTUBE_EMBED_CONTAINER_SELECTOR}`;
    const mediaFrom = node => {
      if (isUtilityContainer(node) || isCommentArea(node)) return null;
      return node.matches("iframe") ? previewYouTubeMediaFromFrame(node, baseUrl) : previewYouTubeMediaFromElement(node, baseUrl);
    };
    const existingUrls = new Set([...source.querySelectorAll(selector)].map(mediaFrom).filter(Boolean).map(media => media.embedUrl));
    const mediaNodes = children.flatMap((node) => {
      if (node === source || isUtilityContainer(node) || isCommentArea(node)) return [];
      // Source DOM is intentionally left unnormalized until serialization.
      // Resolve explicit nested markers here, without scanning unrelated DOM
      // or copying the sibling's non-media controls, captions or scripts.
      const candidates = [...(node.matches(selector) ? [node] : []), ...node.querySelectorAll(selector)];
      const embeds = [];
      for (const candidate of candidates) {
        const media = mediaFrom(candidate);
        if (!media || existingUrls.has(media.embedUrl)) continue;
        existingUrls.add(media.embedUrl);
        embeds.push(media);
      }
      return embeds.length ? [{ node, embeds }] : [];
    });
    if (!mediaNodes.length) return;

    const factory = clone.ownerDocument || document;
    const before = mediaNodes.filter(({node}) => children.indexOf(node) < sourceIndex).reverse();
    const after = mediaNodes.filter(({node}) => children.indexOf(node) > sourceIndex);
    [...before, ...after].forEach(({node, embeds}) => {
      const holder = factory.createElement("div");
      holder.className = "dcbpv-adjacent-youtube";
      for (const media of embeds) {
        const iframe = factory.createElement("iframe");
        iframe.className = "dcbpv-youtube-frame";
        iframe.dataset.dcbpvYoutubeSource = "1";
        if (media.shorts) iframe.dataset.dcbpvYoutubeShortId = media.id;
        iframe.src = media.embedUrl;
        iframe.title = "YouTube 동영상 플레이어";
        holder.append(iframe);
      }
      if (children.indexOf(node) < sourceIndex) clone.prepend(holder);
      else clone.appendChild(holder);
    });
  }

  function normalizePreviewYouTubeFrames(root, baseUrl){
    if (!root) return;
    const frames = [...(root.querySelectorAll?.("iframe") || [])];
    if (root.matches?.("iframe")) frames.unshift(root);
    let eagerAssigned = false;
    for (const iframe of frames) {
      // Native movie/poll identity takes precedence over an unrelated lazy hint.
      if (iframe.closest?.(".dcbpv-movie-wrap") || iframe.classList.contains("dcbpv-poll-frame") ||
          dcPollFrameUrl(iframe, baseUrl) || dcMoviePlayerUrl(iframe, baseUrl)) continue;
      // Some DCInside lazy players keep only the video ID in a YouTube-specific
      // data attribute. Generic data-video-id is intentionally not trusted here.
      const media = previewYouTubeMediaFromFrame(iframe, baseUrl);
      if (!media) continue;
      iframe.classList.add("dcbpv-youtube-frame");
      iframe.classList.remove("lazy", "img_loading");
      if (!iframe.title) iframe.title = "YouTube 동영상 플레이어";
      iframe.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen");
      iframe.setAttribute("allowfullscreen", "");
      // Relax inherited sandbox restrictions only after exact provider/ID
      // validation. Generic external and native DCInside frames are untouched.
      iframe.removeAttribute("sandbox");
      iframe.referrerPolicy = "strict-origin-when-cross-origin";
      iframe.removeAttribute("srcdoc");
      iframe.removeAttribute("credentialless");
      iframe.removeAttribute("csp");
      iframe.removeAttribute("width");
      iframe.removeAttribute("height");
      iframe.removeAttribute("id");
      iframe.removeAttribute("style");
      YOUTUBE_SOURCE_ATTRS.filter((name) => name !== "src").forEach((name) => iframe.removeAttribute(name));
      for (const attribute of [...iframe.attributes]) {
        if (attribute.name.toLowerCase().startsWith("on")) iframe.removeAttribute(attribute.name);
      }
      // Apply the trusted-frame policy before the first navigation. If an old
      // lazy frame already navigated with a restrictive sandbox, changing src
      // after removing it gives the player a clean initialization.
      if (iframe.getAttribute("src") !== media.embedUrl || iframe.dataset.dcbpvYoutubeReady !== "1") {
        iframe.setAttribute("src", media.embedUrl);
        iframe.dataset.dcbpvYoutubeReady = "1";
      }

      let wrapper = iframe.parentElement?.parentElement;
      if (!wrapper?.classList.contains("dcbpv-youtube-wrap") ||
          !iframe.parentElement?.classList.contains("dcbpv-youtube-player")) {
        const factory = iframe.ownerDocument || document;
        wrapper = factory.createElement("div");
        wrapper.className = "dcbpv-youtube-wrap";
        const player = factory.createElement("div");
        player.className = "dcbpv-youtube-player";
        iframe.replaceWith(wrapper);
        wrapper.appendChild(player);
        player.appendChild(iframe);
      }
      // The normalized embed URL no longer contains /shorts/. Preserve an
      // explicit, matching source marker across serialization and reprocessing.
      const shorts = media.shorts || iframe.dataset.dcbpvYoutubeShortId === media.id;
      if (shorts) { iframe.dataset.dcbpvYoutubeShortId = media.id; wrapper.dataset.dcbpvYoutubeShorts = "1"; }
      else { delete iframe.dataset.dcbpvYoutubeShortId; delete wrapper.dataset.dcbpvYoutubeShorts; }
      let note = wrapper.querySelector(":scope > .dcbpv-youtube-note");
      if (!note) {
        note = (iframe.ownerDocument || document).createElement("p");
        note.className = "dcbpv-youtube-note";
        wrapper.appendChild(note);
      }
      let link = note.querySelector(":scope > a");
      if (!link) {
        link = (iframe.ownerDocument || document).createElement("a");
        note.replaceChildren(link);
      }
      link.href = media.watchUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "재생되지 않으면 YouTube에서 보기";
      let visible = !iframe.isConnected || !iframe.ownerDocument.defaultView;
      if (!visible) {
        const bounds = iframe.getBoundingClientRect();
        const scroll = iframe.closest(".dcbpv-scroll")?.getBoundingClientRect();
        visible = bounds.width > 0 && bounds.height > 0 &&
          bounds.bottom > (scroll?.top ?? 0) && bounds.top < (scroll?.bottom ?? window.innerHeight);
      }
      iframe.loading = !eagerAssigned && visible ? "eager" : "lazy";
      if (iframe.loading === "eager") eagerAssigned = true;
    }
  }

  function isPlaceholderImageUrl(value){
    const url = String(value || "").toLowerCase();
    return !url || /(?:dccon_loading|loading|loader|blank|spacer|transparent|noimg|empty|default_img|placeholder)/.test(url);
  }

  function isLikelyMediaUrl(value){
    const url = decodeMediaUrl(value);
    if (!url || /^(?:javascript|data):/i.test(url)) return false;
    return /(?:\.(?:jpe?g|png|gif|webp|bmp|avif)(?:[?#]|$)|\.(?:mp4|webm)(?:[?#]|$)|viewimage\.php|dccon\.php|dcimg|dcinside|image\.dcinside|wstatic|nstatic)/i.test(url);
  }

  function firstUrlFromSrcset(value){
    return String(value || "")
      .split(",")
      .map((chunk) => chunk.trim().split(/\s+/)[0])
      .find(Boolean) || "";
  }

  function mediaUrlsFromText(value){
    const raw = decodeMediaUrl(value);
    if (!raw) return [];

    const srcsetUrl = firstUrlFromSrcset(raw);
    const candidates = [];
    if (srcsetUrl) candidates.push(srcsetUrl);

    const absoluteMatches = raw.match(/(?:https?:)?\/\/[^\s'\"<>),]+/gi) || [];
    candidates.push(...absoluteMatches);

    const relativeMatches = raw.match(/\/(?:viewimage\.php|dccon\.php|dcimg[^\s'\"<>),]*|dcn[^\s'\"<>),]*|images?\/[^\s'\"<>),]+)/gi) || [];
    candidates.push(...relativeMatches);

    if (isLikelyMediaUrl(raw)) candidates.push(raw);
    return candidates.map(decodeMediaUrl).filter(Boolean);
  }

  function collectImageCandidates(img, baseUrl){
    const found = [];
    const push = (value) => {
      mediaUrlsFromText(value).forEach((url) => {
        const absolute = makeAbsolute(url, baseUrl);
        if (isLikelyMediaUrl(absolute) && !found.includes(absolute)) found.push(absolute);
      });
    };

    IMAGE_SOURCE_ATTRS.forEach((name) => push(img.getAttribute(name)));
    Array.from(img.attributes || []).forEach((attr) => {
      const name = attr.name.toLowerCase();
      if (name.startsWith("data-") || name === "src" || name === "srcset") push(attr.value);
    });

    const parentHref = img.closest?.("a[href]")?.getAttribute("href");
    push(parentHref);

    return found.sort((a, b) => {
      const aMp4 = /\.(?:mp4|webm)(?:[?#]|$)/i.test(a) ? 1 : 0;
      const bMp4 = /\.(?:mp4|webm)(?:[?#]|$)/i.test(b) ? 1 : 0;
      const aBad = isPlaceholderImageUrl(a) ? 1 : 0;
      const bBad = isPlaceholderImageUrl(b) ? 1 : 0;
      return aBad - bBad || aMp4 - bMp4;
    });
  }

  function pickImageCandidate(img, baseUrl, options = {}){
    const urls = collectImageCandidates(img, baseUrl);
    const allowVideo = options.allowVideo !== false;
    const eligible = (url) => {
      if (isPlaceholderImageUrl(url)) return false;
      if (!allowVideo && /\.(?:mp4|webm)(?:[?#]|$)/i.test(url)) return false;
      return true;
    };

    // Mobile DCInside commonly keeps the animated original in data-gif or
    // data-webp while data-src/src still points at a static thumbnail. Prefer
    // those explicit animation sources before falling back to the generic
    // candidate order. This does not treat data-mp4 by itself as an animation.
    for (const name of ["data-gif", "data-webp"]) {
      const preferred = mediaUrlsFromText(img.getAttribute(name))
        .map((url) => makeAbsolute(url, baseUrl))
        .find(eligible);
      if (preferred) return preferred;
    }
    return urls.find(eligible) || "";
  }

  function handlePreviewImageError(event){
    const img = event.target;
    if (img.tagName !== "IMG" || !currentPreviewData) return;
    let queue = previewImageFallbacks.get(img);
    if (!queue) {
      const base = currentPreviewData.fetchedUrl || currentPreviewData.url;
      const candidates = collectImageCandidates(img, base).filter(url => /^https?:\/\//i.test(url) && !isPlaceholderImageUrl(url));
      const images = candidates.filter(url => !/\.(?:mp4|webm)(?:[?#]|$)/i.test(url));
      queue = (images.length ? images : candidates).filter(url => url !== (img.currentSrc || img.src));
      previewImageFallbacks.set(img, queue);
    }
    const next = queue.shift();
    if (next) img.src = next;
    else img.classList.add("dcbpv-img-broken");
  }

  function dcMoviePlayerUrl(iframe, baseUrl){
    for (const attr of ["src", "data-src", "data-original"]) {
      const raw = iframe.getAttribute(attr);
      if (!raw) continue;
      try {
        const url = new URL(decodeMediaUrl(raw), baseUrl);
        if (url.hostname !== "gall.dcinside.com" || !/^https?:$/.test(url.protocol)) continue;
        if (!/^\/board\/movie\/(?:movie_view|share_movie)\/?$/.test(url.pathname)) continue;
        if (!/^\d+$/.test(url.searchParams.get("no") || "")) continue;
        url.protocol = "https:";
        return url;
      } catch (_) {}
    }
    const movieNo = (iframe.id || "").match(/^movie(?:Icon|_iframe_)(\d+)$/)?.[1];
    return movieNo ? new URL(`https://gall.dcinside.com/board/movie/movie_view?no=${movieNo}`) : null;
  }

  function dcMovieMediaUrl(value, baseUrl){
    if (!value) return "";
    try {
      const url = new URL(value, baseUrl);
      if (!/^https?:$/.test(url.protocol)) return "";
      if (!/(?:^|\.)dcinside\.(?:com|co\.kr)$/.test(url.hostname)) return "";
      return url.href;
    } catch (_) { return ""; }
  }

  async function loadPreviewMovie(wrapper, articleUrl, signal, options = {}){
    if(signal?.aborted)return;
    if (wrapper.dataset.dcbpvMovieRequested === "1") return;
    const frame = wrapper.querySelector("iframe");
    const playerUrl = frame && dcMoviePlayerUrl(frame, articleUrl);
    if (!playerUrl) return;
    wrapper.dataset.dcbpvMovieRequested = "1";
    const useNativePlayer = () => {
      if (options.directOnly) {
        wrapper.dataset.dcbpvMovieFailed = '1';
        frame.remove();
        const note = wrapper.querySelector('.dcbpv-movie-note');
        if (note) { note.hidden=false; note.firstChild.textContent='동영상을 불러오지 못했습니다. '; }
        return;
      }
      wrapper.dataset.dcbpvNativeFallback = "1";
      if (frame.src !== playerUrl.href) frame.src = playerUrl.href;
    };
    if (playerUrl.origin !== location.origin) { useNativePlayer(); return; }
    const data = options.data || (currentPreviewData?.url === articleUrl ? currentPreviewData : null);
    let movies = data && previewMovieSources.get(data);
    if (data && !movies) {
      movies = new Map();
      previewMovieSources.set(data, movies);
    }
    const cached = movies?.get(playerUrl.href);
    const controller = new AbortController();
    const abortOnClose = () => controller.abort();
    signal?.addEventListener("abort",abortOnClose,{once:true});
    previewMovieRequests.add(controller);
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const referrer = new URL(articleUrl, location.href);
      if (referrer.origin !== location.origin) return;
      // The native player validates the article referrer. Keep the complete player query.
      let media = cached?.expiresAt > Date.now() ? cached : null;
      if (!media) {
        const response = await fetch(playerUrl.href, {
          credentials: "include", referrer: referrer.href, referrerPolicy: "unsafe-url",
          signal: controller.signal, cache: "no-store"
        });
        if (!response.ok) {
          // Do not immediately retry a rate-limited player in a Lite card.
          if (signal && [403,429,503].includes(response.status)) {
            options.onLimited?.(response.status);
            wrapper.dataset.dcbpvMovieFailed = '1';
            frame.remove();
            const message = document.createElement('p');
            message.textContent = '동영상 요청이 제한되었습니다. 잠시 후 원문에서 확인해 주세요.';
            wrapper.append(message);
          }
          return;
        }
        const playerDoc = new DOMParser().parseFromString(await response.text(), "text/html");
        const original = playerDoc.querySelector("video#dc_mv,video.dc_mv,video");
        if (!original || !wrapper.isConnected || controller.signal.aborted) return;
        const sources = [original.getAttribute("src"), ...Array.from(original.querySelectorAll("source[src]"), source => source.getAttribute("src"))]
          .filter(Boolean).map(source => dcMovieMediaUrl(source, playerUrl.href)).filter(Boolean);
        if (!sources.length) return;
        media = { sources, loop: original.hasAttribute("loop"), poster: dcMovieMediaUrl(original.getAttribute("poster"), playerUrl.href), expiresAt: Date.now() + CACHE_TTL };
        if (movies) {
          movies.set(playerUrl.href, media);
          if (movies.size > CACHE_MAX_ENTRIES) movies.delete(movies.keys().next().value);
        }
      }
      const {sources, poster} = media;
      const video = document.createElement("video");
      configureOrdinaryPreviewVideo(video);
      if (options.data) video.preload = "metadata";
      video.loop = !!media.loop;
      video.setAttribute("aria-label", "게시글 동영상");
      video.dataset.dcbpvMediaSettled = "1";
      if (poster) video.poster = poster;
      let sourceIndex = 0;
      video.src = sources[sourceIndex];
      video.addEventListener("error", () => {
        if (!wrapper.isConnected || video.dataset.dcbpvVideoReleased === "1") return;
        if (++sourceIndex < sources.length) {
          const state = activePreviewVideos.get(video);
          if (state) { state.blocked = false; state.policyPause = !video.paused; }
          video.src = sources[sourceIndex];
          return;
        }
        if (movies?.get(playerUrl.href) === media) movies.delete(playerUrl.href);
        useNativePlayer();
        const controls = video.closest(".dcbpv-video-player");
        const errorCode = video.error?.code;
        releasePreviewVideo(video);
        if (options.directOnly) (controls || video).remove();
        else if (controls) controls.replaceWith(frame);
        else video.replaceWith(frame);
        const note = wrapper.querySelector(".dcbpv-movie-note");
        if (note) note.firstChild.textContent = `동영상 재생 오류${errorCode ? ` ${errorCode}` : ""}. 원문에서 다시 시도하려면 `;
      });
      frame.replaceWith(video);
      preparePreviewVideoControls(wrapper,articleUrl);
      if(options.directOnly)emitPreviewContent(wrapper);
    } catch (_) {
      // The original player is the fallback for an unreadable media response.
    } finally {
      if (!signal?.aborted && !document.hidden && wrapper.isConnected && wrapper.contains(frame)) useNativePlayer();
      else if (wrapper.isConnected && wrapper.contains(frame)) delete wrapper.dataset.dcbpvMovieRequested;
      clearTimeout(timer);
      signal?.removeEventListener("abort",abortOnClose);
      previewMovieRequests.delete(controller);
    }
  }

  function dcPollFrameUrl(iframe, baseUrl){
    for (const attr of ["src", "data-src", "data-original"]) {
      const raw = iframe?.getAttribute?.(attr);
      if (!raw) continue;
      try {
        const url = new URL(decodeMediaUrl(raw), baseUrl || location.href);
        if (url.hostname !== "gall.dcinside.com" || !/^https?:$/.test(url.protocol)) continue;
        if (url.pathname !== "/board/poll/vote") continue;
        if (!/^\d+$/.test(url.searchParams.get("no") || "")) continue;
        url.protocol = "https:";
        return url;
      } catch (_) {}
    }
    return null;
  }

  function normalizePreviewPollFrame(iframe, baseUrl){
    const pollUrl = dcPollFrameUrl(iframe, baseUrl);
    if (!pollUrl) return null;

    const width = Math.min(720, Math.max(280, Number.parseInt(iframe.getAttribute("width") || "459", 10) || 459));
    const height = Math.min(900, Math.max(280, Number.parseInt(iframe.getAttribute("height") || "437", 10) || 437));
    if (iframe.src !== pollUrl.href) iframe.src = pollUrl.href;
    iframe.classList.add("dcbpv-poll-frame");
    iframe.dataset.dcbpvPollUrl = pollUrl.href;
    iframe.title = iframe.title || "디시인사이드 투표";
    iframe.referrerPolicy = "unsafe-url";
    iframe.loading = "eager";
    if (iframe.getAttribute("scrolling") !== "auto") iframe.setAttribute("scrolling", "auto");
    const widthValue = `${width}px`;
    const heightValue = `${height}px`;
    if (iframe.style.getPropertyValue("--dcbpv-poll-width") !== widthValue) iframe.style.setProperty("--dcbpv-poll-width", widthValue);
    if (iframe.style.getPropertyValue("--dcbpv-poll-height") !== heightValue) iframe.style.setProperty("--dcbpv-poll-height", heightValue);
    return pollUrl;
  }

  function loadPreviewPoll(iframe, articleUrl){
    if (iframe.dataset.dcbpvPollRequested || !dcPollFrameUrl(iframe, articleUrl)) return;
    iframe.dataset.dcbpvPollRequested = "1";
    iframe.dataset.dcbpvPollArticle = articleUrl;
    // The native frame owns its document, script realm and result navigations.
    // It also reads the marker at startup if navigation is still in progress.
    try { iframe.contentDocument?.dispatchEvent(new Event("dcb-preview-poll-open")); } catch (_) {}
  }

  const PREVIEW_ANIMATED_MEDIA_CLASS = "dcbpv-animated-media";

  function isNativeAnimatedImageVideo(node){
    if (!node?.matches?.("video")) return false;
    const hasPlaybackFlags = [["autoplay", "autoplay"], ["loop", "loop"], ["muted", "muted"], ["playsinline", "playsInline"]]
      .every(([attribute, property]) => node.hasAttribute(attribute) || node[property] === true);
    if (!hasPlaybackFlags || node.hasAttribute("controls")) return false;

    const hasSource = !!node.getAttribute("src")
      || !!node.getAttribute("data-src")
      || !!node.querySelector?.("source[src],source[data-src]");
    if (!hasSource) return false;

    // DCInside serves GIF replacements through viewimage.php. Read the native
    // image hooks before sanitization, then preserve the animated media marker.
    const nativeHook = [
      node.getAttribute("onmousedown"),
      ...[...(node.querySelectorAll?.("source") || [])].map((source) => source.getAttribute("onerror"))
    ].filter(Boolean).join(" ");
    const inImageWrap = !!node.closest?.(".imgwrap");
    const hasGifHook = /(?:mp4_overlay|change_gif)/i.test(nativeHook);
    const hasImageFileMarker = inImageWrap && (!!node.getAttribute("data-fileno") || !!node.getAttribute("data-src") ||
      !!node.querySelector('source[src*="/viewimage.php"],source[data-src*="/viewimage.php"]'));
    return hasGifHook || hasImageFileMarker;
  }

  function hasAnimatedMediaHint(node){
    if (!node?.getAttribute) return false;
    if (isNativeAnimatedImageVideo(node)) return true;
    const attrs = Array.from(node.attributes || []);
    const className = String(node.className || "");
    if (/(?:^|[\s_-])(?:gif|webp)-mp4(?:$|[\s_-])|dcbpv-animated-media|animated[-_ ]?(?:gif|webp|media)/i.test(className)) return true;
    return attrs.some((attr) => {
      const name = attr.name.toLowerCase();
      if (name === "data-gif" || name === "data-webp") return /\.(?:mp4|webm)(?:[?#]|$)/i.test(decodeMediaUrl(attr.value));
      return name === "data-dcbpv-animated" && /^(?:1|true|yes)$/i.test(attr.value.trim());
    });
  }

  function restoreLazyAnimationSource(video, baseUrl){
    // The gallery's lazy loader does not run in a preview. Prefer a real
    // <source> over data-src on the video, which may be a still image.
    if (video.getAttribute("src")?.trim() || video.querySelector('source[src]:not([src=""])')) return;
    let restored = false;
    for (const source of [...video.querySelectorAll("source[data-src]"), video]) {
      if (source === video && restored) break;
      const url = dcMovieMediaUrl(source.getAttribute("data-src"), baseUrl);
      if (!url || !/(?:\/viewimage\.php|\.(?:mp4|webm))$/i.test(new URL(url).pathname)) continue;
      if (!restored) video.removeAttribute("src");
      source.setAttribute("src", url);
      restored = true;
    }
  }

  function configureAnimatedPreviewVideo(video){
    if (!video?.classList) return;
    video.classList.add(PREVIEW_ANIMATED_MEDIA_CLASS);
    video.dataset.dcbpvAnimated = "1";
    // Serialized markup can be inserted hundreds of rows ahead of the reader.
    // Keep loops dormant until the viewport controller requests playback.
    video.autoplay = false;
    video.loop = true;
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = "none";
    video.setAttribute("loop", "");
    video.setAttribute("muted", "");
    video.setAttribute("playsinline", "");
    video.removeAttribute("controls");
  }

  function configureOrdinaryPreviewVideo(video){
    // Autoplay is requested by the shared viewport controller, not by an HTML
    // autoplay attribute that could start every offscreen video on insertion.
    video.autoplay = false;
    video.defaultMuted = true;
    video.muted = true;
    video.controls = true;
    video.preload = "metadata";
    video.playsInline = true;
  }

  function normalizeDcMedia(root, baseUrl){
    root.querySelectorAll('iframe[src*="/board/poll/vote"],iframe[data-src*="/board/poll/vote"]').forEach((iframe) => {
      normalizePreviewPollFrame(iframe, baseUrl);
    });

    root.querySelectorAll('iframe[id^="movie_iframe"],iframe[id^="movieIcon"],iframe[src*="movie_view"],iframe[src*="share_movie"],iframe[data-src*="movie_view"]').forEach((iframe) => {
      if (iframe.closest(".dcbpv-movie-wrap")) return;
      const playerUrl = dcMoviePlayerUrl(iframe, baseUrl);
      if (!playerUrl) return;
      const factory = root.ownerDocument || (root.createElement ? root : document);
      const wrapper = factory.createElement("div");
      wrapper.className = "dcbpv-movie-wrap";
      // Keep the native player dormant while resolving the direct video. Starting
      // both would download the same player document and execute its scripts.
      iframe.dataset.src = playerUrl.href;
      iframe.removeAttribute("src");
      iframe.id = `movieIcon${playerUrl.searchParams.get("no")}`;
      iframe.title = "디시인사이드 동영상 플레이어";
      iframe.setAttribute("allow", "fullscreen; picture-in-picture");
      iframe.setAttribute("allowfullscreen", "");
      iframe.setAttribute("scrolling", "auto");
      iframe.referrerPolicy = "unsafe-url";
      iframe.loading = "lazy";
      const note = factory.createElement("p");
      note.className = "dcbpv-movie-note";
      note.append("재생이 원활하지 않으면 ");
      const link = factory.createElement("a");
      link.href = baseUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "원문에서 보기";
      note.append(link);
      iframe.replaceWith(wrapper);
      wrapper.append(iframe, note);
    });

    normalizePreviewYouTubeEmbeds(root, baseUrl);
    normalizePreviewYouTubeFrames(root, baseUrl);

    root.querySelectorAll("img").forEach((img) => {
      if (img.dataset.dcbpvMediaSettled === "1") return;
      img.dataset.dcbpvMediaSettled = "1";
      // Tiny inline icons lose their size attributes in the sanitizer. Keep a
      // bounded hint, except for lazy placeholders with a real photo source.
      const iconWidth = Number(img.getAttribute("width")), iconHeight = Number(img.getAttribute("height"));
      if (iconWidth > 0 && iconHeight > 0 && iconWidth <= 48 && iconHeight <= 48 &&
          !img.closest(".imgwrap") && !["data-original","data-original-src","data-src"].some(name => img.hasAttribute(name)))
        img.dataset.dcbpvPhotoIcon = "1";
      const currentSrc = img.getAttribute("src") || "";
      const explicitImageUrl = ["data-gif", "data-webp"]
        .flatMap((name) => mediaUrlsFromText(img.getAttribute(name)).map((url) => makeAbsolute(url, baseUrl)))
        .find((url) => !isPlaceholderImageUrl(url) && !/\.(?:mp4|webm)(?:[?#]|$)/i.test(url)) || "";
      const gifUrl = explicitImageUrl || pickImageCandidate(img, baseUrl, { allowVideo: false });
      const mp4Url = collectImageCandidates(img, baseUrl).find((url) => /\.(?:mp4|webm)(?:[?#]|$)/i.test(url)) || "";
      const animationMp4 = hasAnimatedMediaHint(img) && mp4Url;
      const isLoadingImage = isPlaceholderImageUrl(currentSrc) || img.classList.contains("lazy") || img.classList.contains("img_loading");
      const isInComment = !!img.closest(".all-comment,.dcbpv-comment-scope,.dcbpv-comment-item,.dcbpv-comment-body,.comment_wrap,#comment_wrap,.cmt_list,.reply_box,.comment_dccon,.dccon_comment_box,.dccon_area");
      const attrBlob = Array.from(img.attributes || []).map((attr) => `${attr.name}=${attr.value}`).join(" ");
      const wasDccon = /(?:written_dccon|comment_dccon|dccon_img|coment_dccon_img|\bdccon\b|dccon\.php|reqpath=['\"]?\/dccon)/i.test(`${img.className || ""} ${currentSrc} ${gifUrl} ${mp4Url} ${attrBlob}`);

      if (animationMp4 && !explicitImageUrl) {
        const video = (img.ownerDocument || document).createElement("video");
        video.src = makeAbsolute(animationMp4, baseUrl);
        video.className = img.className;
        configureAnimatedPreviewVideo(video);
        // A comment location alone does not make a media item a DCCon. Keep
        // ordinary animated comment media out of the DCCon hide/filter path.
        if (wasDccon) video.classList.add("dcbpv-dccon");
        video.title = img.getAttribute("title") || "";
        video.setAttribute("aria-label", img.getAttribute("alt") || "");
        video.removeAttribute("width");
        video.removeAttribute("height");
        img.replaceWith(video);
        return;
      }

      if (gifUrl && (explicitImageUrl || isLoadingImage || !currentSrc || isPlaceholderImageUrl(currentSrc))) {
        if (currentSrc !== gifUrl) img.src = gifUrl;
      } else if (currentSrc) {
        const absolute = makeAbsolute(currentSrc, baseUrl);
        if (currentSrc !== absolute) img.src = absolute;
      } else if (gifUrl) {
        img.src = gifUrl;
      }

      img.classList.remove("lazy", "img_loading", "gif-mp4", "webp-mp4", "written_dccon");
      if (wasDccon || (isInComment && /dccon\.php/i.test(gifUrl))) {
        img.classList.add("dcbpv-dccon");
      }
      img.loading = "lazy";
      img.decoding = "async";
      img.referrerPolicy = "unsafe-url";
      img.removeAttribute("width");
      img.removeAttribute("height");
      img.removeAttribute("srcset");
      img.removeAttribute("sizes");
    });

    root.querySelectorAll("video").forEach((video) => {
      if (video.dataset.dcbpvMediaSettled === "1") return;
      video.dataset.dcbpvMediaSettled = "1";
      const src = video.getAttribute("src");
      const attrBlob = Array.from(video.attributes || []).map((attr) => `${attr.name}=${attr.value}`).join(" ");
      if (src && src !== makeAbsolute(src, baseUrl)) video.src = makeAbsolute(src, baseUrl);
      if (/(?:written_dccon|comment_dccon|dccon_img|coment_dccon_img|\bdccon\b|dccon\.php|reqpath=['\"]?\/dccon)/i.test(`${video.className || ""} ${src || ""} ${attrBlob}`)) {
        video.classList.add("dcbpv-dccon");
      }
      const animatedSticker = video.classList.contains("dcbpv-dccon");
      const animatedMedia = video.dataset.dcbpvAnimated === "1" || video.classList.contains(PREVIEW_ANIMATED_MEDIA_CLASS) || hasAnimatedMediaHint(video);
      if (animatedMedia && !animatedSticker) restoreLazyAnimationSource(video, baseUrl);
      if (animatedMedia || animatedSticker) configureAnimatedPreviewVideo(video);
      else configureOrdinaryPreviewVideo(video);
      video.querySelectorAll("source[src]").forEach((source) => {
        const src = source.getAttribute("src"), absolute = makeAbsolute(src, baseUrl);
        if (src !== absolute) source.src = absolute;
      });
      video.removeAttribute("width");
      video.removeAttribute("height");
    });

    root.querySelectorAll(".written_dccon,.comment_dccon,.dccon_img,.coment_dccon_img,img[class*='dccon'],video[class*='dccon']").forEach((node) => {
      if (node.classList.contains("written_dccon")) node.classList.remove("written_dccon");
      if (!node.classList.contains("dcbpv-dccon")) node.classList.add("dcbpv-dccon");
      if (node.tagName === "VIDEO" && !node.classList.contains(PREVIEW_ANIMATED_MEDIA_CLASS)) configureAnimatedPreviewVideo(node);
    });
  }

  function htmlFromElement(source, baseUrl){
    if (!source) return "";
    const clone = source.cloneNode(true);
    stripUnsafe(clone, baseUrl);
    return clone.innerHTML.trim();
  }

  function cleanWriter(writer, baseUrl){
    if (!writer) return "";
    const clone = writer.cloneNode(true);
    clone.querySelectorAll(".btn.btn-line-gray,.rt,button,input,script,style").forEach((node) => node.remove());

    const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
    const trash = [];
    while (walker.nextNode()) {
      const raw = walker.currentNode.nodeValue.trim();
      if (raw === "|" || raw === "ㅣ") trash.push(walker.currentNode);
    }
    trash.forEach((node) => node.remove());

    clone.querySelectorAll("li").forEach((li) => {
      const hasVisualChild = li.querySelector("a,img,span,em,i");
      if (!hasVisualChild && li.textContent.trim() === "") li.remove();
    });

    stripUnsafe(clone, baseUrl);
    return clone.innerHTML.trim() || escapeText(clone.textContent.trim());
  }

  function getMetaTitle(doc){
    const fromMeta = doc.querySelector('meta[property="og:title"],meta[name="twitter:title"]')?.content?.trim() || "";
    if (!fromMeta) return "";
    return fromMeta.replace(/\s*-\s*[^-]*갤러리\s*$/, "").trim();
  }

  function isLayerLikeText(value){
    return /^(최근 방문|즐겨찾기|자동 짤방 이미지|자동 짤방 이미지 개선|연관 갤러리|개념글 리스트|차단하기|댓글 영역|하단 갤러리 리스트 영역|왼쪽 컨텐츠 영역|오른쪽 컨텐츠 영역)$/i.test(String(value || "").trim());
  }

  function isUtilityContainer(node){
    if (!node?.closest) return false;
    return Boolean(node.closest([
      ".issuebox", ".right_content", ".left_content .issuebox",
      ".recently", ".visit_history", "#visit_history", "#recently_gallery",
      ".favorite", ".relation", ".related", ".concept_list",
      ".autoimg", ".auto_img", "[id*=auto]", "[class*=auto]",
      ".pop_wrap", ".layer", ".modal", ".ly_wrap",
      "[id^=layer], [id$=layer], [id*=\"-layer\"], [id*=\"_layer\"], [id*=\"layer-\"], [id*=\"layer_\"]",
      "aside", "nav", "header", "footer"
    ].join(",")));
  }

  function htmlToPlain(html){
    if (typeof html === "string" && !/[<&]/.test(html)) return html.replace(/\s+/g, " ").trim();
    const box = document.createElement("div");
    box.innerHTML = String(html || "");
    return box.textContent.replace(/\s+/g, " ").trim();
  }

  function isHashOnlyText(value){
    return /^[a-f0-9]{32,80}$/i.test(String(value || "").replace(/\s+/g, ""));
  }

  function plainBlockToHtml(text){
    const lines = String(text || "")
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (!lines.length) return "";
    return `<div class="dcbpv-text-comments">${lines.map((line) => `<p>${escapeText(decodePreviewEntities(line))}</p>`).join("")}</div>`;
  }

  function textBetweenMarkers(doc, startPattern, endPattern){
    const raw = doc.body?.innerText || doc.body?.textContent || "";
    const start = raw.search(startPattern);
    if (start < 0) return "";
    const rest = raw.slice(start);
    const end = rest.search(endPattern);
    return (end > 0 ? rest.slice(0, end) : rest).trim();
  }

  function findBestContent(doc, mode){
    const exactSelectors = mode === "desktop"
      ? ["#write_div", ".write_div", "#pum_container.cloned_card", "#pum_container", ".writing_view_box .write_div", ".gallview_contents .write_div", ".view_content .write_div", ".thum-txtin", ".view_txt"]
      : [".thum-txtin", ".view_txt", "#write_div", ".write_div", "#pum_container.cloned_card", "#pum_container", ".writing_view_box .write_div"];
    const broadSelectors = mode === "desktop"
      ? [".writing_view_box", ".gallview_contents", ".view_content", ".view_txt"]
      : [".gallview_contents", ".view_content", ".writing_view_box", "article", "section"];

    const unique = new Set();
    const collect = (selectors) => selectors.flatMap((selector) => Array.from(doc.querySelectorAll(selector)))
      .filter((node) => {
        if (unique.has(node)) return false;
        unique.add(node);
        return true;
      });

    const hasPayload = (node) => {
      const text = node.textContent.replace(/\s+/g, " ").trim();
      const youtubeEmbed = [...(node.querySelectorAll?.(YOUTUBE_DISCOVERY_SELECTOR) || [])]
        .some((element) => !!previewYouTubeMediaFromElement(element, doc.baseURI || location.href));
      return Boolean(text || node.querySelector("img,video,iframe") || youtubeEmbed);
    };

    let candidates = collect(exactSelectors).filter(hasPayload);
    if (!candidates.length) candidates = collect(broadSelectors).filter(hasPayload);

    let best = null;
    let bestScore = -Infinity;

    candidates.forEach((node, index) => {
      const text = node.textContent.replace(/\s+/g, " ").trim();
      let score = 0;
      score += Math.min(text.length, 1400) / 20;
      if (node.matches("#write_div,.write_div,.thum-txtin,.view_txt")) score += 90;
      if (node.matches("#pum_container")) score += 100;
      if (node.matches(".writing_view_box,.gallview_contents")) score += 28;
      if (node.closest(".gallview,.gallview_wrap,.view_wrap,.view_content_wrap,.writing_view_box,article")) score += 24;
      if (node.querySelector("img,video,iframe")) score += 16;
      if ([...(node.querySelectorAll?.(YOUTUBE_DISCOVERY_SELECTOR) || [])]
        .some((element) => !!previewYouTubeMediaFromElement(element, doc.baseURI || location.href))) score += 20;
      if (node.querySelector("#comment_wrap,.comment_wrap,.all-comment,.cmt_write_box,textarea,input[name=captcha],#recomm_btn,#nonrecomm_btn,.btn_recommend_box")) score -= 85;
      if (isUtilityContainer(node)) score -= 180;
      if (/자동\s*짤방|최근\s*방문|즐겨찾기|레이어\s*닫기|설정\s*저장|댓글돌이|댓글\s*입력/.test(text)) score -= 140;
      if (isHashOnlyText(text)) score -= 120;
      score -= index * 0.2;
      if (score > bestScore) {
        bestScore = score;
        best = node;
      }
    });

    if (best?.querySelector) {
      const inner = best.querySelector("#write_div,.write_div,.thum-txtin,.view_txt");
      if (inner && hasPayload(inner) && !isUtilityContainer(inner)) return inner;
    }

    return best;
  }

  function findArticleRoot(content, doc){
    return content?.closest?.(".view_content_wrap,.gallview_wrap,.gallview,.view_wrap,.writing_view_box,article,.view_box,.view_area,#container") || doc;
  }

  function pickTitle(doc, root, content){
    const metaTitle = getMetaTitle(doc);
    if (metaTitle && !isLayerLikeText(metaTitle)) return metaTitle;

    const titleSelectors = [
      ".gallview_head .tit", ".gallview_head .title", ".view_head .tit", ".view_head .title_subject",
      ".title_subject", ".tit_subject", "h1", "h2", "h3.tit", ".tit"
    ];

    const pools = [root, doc];
    for (const pool of pools) {
      for (const selector of titleSelectors) {
        const found = Array.from(pool.querySelectorAll?.(selector) || [])
          .map((el) => el.textContent.replace(/\s+/g, " ").trim())
          .find((text) => text && !isLayerLikeText(text));
        if (found) return found;
      }
    }

    if (content) {
      const before = Array.from(doc.querySelectorAll(".tit,.title_subject,h1,h2,h3"))
        .filter((el) => !isLayerLikeText(el.textContent))
        .filter((el) => Boolean(el.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING))
        .at(-1);
      const text = before?.textContent?.replace(/\s+/g, " ").trim();
      if (text) return text;
    }

    return "제목 없음";
  }

  function isCommentArea(node){
    return Boolean(node?.closest?.("#comment_wrap,.comment_wrap,.all-comment,.cmt_list,.reply_list,[id^='comment_li_'],.cmt_info,.cmt_write_box"));
  }

  function normalizePreviewNick(value){
    return String(value || "").normalize("NFKC").replace(/\s+/g, "").trim();
  }

  function normalizePreviewBlockNick(value){
    return String(value || "")
      .normalize("NFKC")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/\((?:\d{1,3}\.){1,3}\d{0,3}\)\s*$/g, "")
      .trim()
      .slice(0, 80);
  }

  function cleanPreviewToken(value){
    return String(value || "")
      .trim()
      .replace(/^uid\s*[:=]\s*/i, "")
      .replace(/^ip\s*[:=]\s*/i, "")
      .replace(/^\(|\)$/g, "")
      .trim();
  }

  function looksLikePreviewDateToken(value){
    const token = cleanPreviewToken(value).replace(/\s+/g, " ");
    if (!token) return false;

    return /^(?:\d{2,4}\.)?\d{1,2}\.\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.test(token)
      || /^\d{1,2}:\d{2}(?::\d{2})?$/.test(token);
  }

  function validPreviewIpParts(ip){
    const nums = String(ip || "").split(".").map((v) => Number.parseInt(v, 10));
    return nums.length >= 2 && nums.every((v) => Number.isFinite(v) && v >= 0 && v <= 255);
  }

  function previewIpPrefix(value, options = {}){
    const text = cleanPreviewToken(value);
    const allowDateLike = !!options.allowDateLike;
    const matches = text.matchAll(/\b(\d{1,3}\.\d{1,3})(?:\.\d{1,3}){0,2}\b/g);

    for (const found of matches) {
      if (!allowDateLike && looksLikePreviewDateToken(found[0])) continue;
      if (!validPreviewIpParts(found[0])) continue;
      return found[1].split(".").map((v) => String(Number.parseInt(v, 10))).join(".");
    }

    return "";
  }

  function previewIpElementIsWriterScoped(el){
    return !!(
      el?.matches?.(".writer_ip") ||
      el?.closest?.(".gall_writer,.ub-writer,.writer_info,.user_info,.cmt_nickbox,[data-ip],[data-memo-ip]")
    );
  }

  function previewIpPrefixFromElement(el){
    if (!el) return "";
    return previewIpPrefix(el.textContent || "", { allowDateLike: previewIpElementIsWriterScoped(el) });
  }

  function previewUidToken(value){
    const uid = cleanPreviewToken(value).replace(/^@+/, "").replace(/[\s\)\]>'";]+$/g, "");
    if (!uid || /^\d{1,3}(?:\.\d{1,3}){1,3}$/.test(uid)) return "";
    return /^[A-Za-z0-9._-]{2,64}$/.test(uid) ? uid : "";
  }

  function previewNickToken(value){
    const raw = String(value || "").trim();
    const match = raw.match(/^nick\s*[:=]\s*(.+)$/i);
    return match ? normalizePreviewBlockNick(match[1]) : "";
  }

  function gallogUidFromText(value){
    const text = String(value || "");
    const direct = text.match(/gallog\.dcinside\.com\/?([A-Za-z0-9._-]{2,64})/i);
    if (direct) return previewUidToken(direct[1]);
    const query = text.match(/[?&](?:id|user_id|userid|uid)=([A-Za-z0-9._-]{2,64})/i);
    if (query) return previewUidToken(query[1]);
    const call = text.match(/(?:gallog|go_?gallog|uid|userid|user_id)\s*(?:\(|=|:)\s*['"]?([A-Za-z0-9._-]{2,64})/i);
    return call ? previewUidToken(call[1]) : "";
  }

  function textFromPreviewAttrs(node){
    if (!node) return "";
    return ["data-full-uid", "data-uid", "data-user-id", "data-userid", "data-user_id", "data-memo-uid", "data-ip", "data-memo-ip", "onclick", "href", "title", "alt", "aria-label"]
      .map((name) => node.getAttribute?.(name) || "")
      .filter(Boolean)
      .join(" ");
  }

  function previewIdentityText(node){
    if (!node) return "";
    const refs = [node];
    node.querySelectorAll?.([
      ".writer_nikcon",
      ".refresherUserData",
      ".dcb-uid-badge",
      ".ip",
      ".writer_ip",
      "[data-uid]",
      "[data-user-id]",
      "[data-userid]",
      "[data-user_id]",
      "[data-memo-uid]",
      "[data-ip]",
      "[data-memo-ip]",
      "[onclick*=\"gallog\"]",
      "a[href*=\"gallog\"]"
    ].join(",")).forEach((el) => refs.push(el));

    return refs
      .slice(0, 12)
      .map((el) => [textFromPreviewAttrs(el), el.textContent || ""].filter(Boolean).join(" "))
      .filter(Boolean)
      .join(" ");
  }

  const previewCommentUnitSelector = [
    ".dcbpv-comment-item",
    "li[id^='comment_li_']",
    "li.ub-content",
    "li.reply_item",
    "[data-comment-id]",
    "[data-comment-no]",
    ".comment_item",
    ".comment-item",
    ".cmt_item"
  ].join(",");

  function previewOwnWriter(node){
    if (!node) return null;
    const writerSelector = ".gall_writer,.ub-writer,.writer_info,.user_info,.cmt_nickbox,.refresherUserData";
    if (node.matches?.(writerSelector)) return node;
    const candidates = [...(node.querySelectorAll?.(writerSelector) || [])];
    if (!candidates.length) return null;
    if (!node.matches?.(previewCommentUnitSelector)) return candidates[0];
    return candidates.find((candidate) => candidate.closest?.(previewCommentUnitSelector) === node) || candidates[0];
  }

// Only writer-owned evidence; ambiguous date-like .ip text fails open.
  function readPreviewWriterIp(writer) {
    if (!writer?.getAttribute || writer.closest?.(".dcb-user-memo-trigger,.dc-member-ip-chip,.dcb-activity-badge")) return "";
    const owner = ".gall_writer,.ub-writer,.writer_info,.user_info,.cmt_nickbox,[data-dcbpv-comment]";
    const valid = raw => {
      const value = String(raw || "").trim().replace(/^\((.*)\)$/, "$1");
      return /^\d{1,3}(?:\.\d{1,3}){1,3}$/.test(value)
        && value.split(".").every(n => Number(n) <= 255) ? value : "";
    };
    for (const name of ["data-ip","data-memo-ip"]) {
      const value = valid(writer.getAttribute(name));
      if (value) return value;
    }
    for (const node of writer.querySelectorAll(".ip,.writer_ip,[data-ip],[data-memo-ip]")) {
      // Derived badges are output, never independent identity evidence.
      if (node.closest(".dcb-user-memo-trigger,.dc-member-ip-chip,.dcb-activity-badge") ||
          node.closest(owner) !== writer || node.closest("time,.date,.gall_date,.dcbpv-time")) continue;
      const explicit = valid(node.getAttribute("data-ip") || node.getAttribute("data-memo-ip"));
      if (explicit) return explicit;
      const value = valid(node.textContent);
      if (!value) continue;
      if (!node.matches(".writer_ip") && /^(?:\d{2,4}\.)?\d{1,2}\.\d{1,2}$/.test(value)) continue;
      return value;
    }
    return "";
  }

  function previewWriterMeta(node){
    if (!node) return { nick: "", uid: "", ip: "" };
    const writer = previewOwnWriter(node);
    const identityText = [previewIdentityText(node), previewIdentityText(writer)].join(" ");
    const readAttr = (names, scope = writer) => names.map((name) => scope?.getAttribute?.(name) || "").find(Boolean) || "";
    const readDescendantAttr = (names) => {
      const selector = names.map((name) => `[${name}]`).join(",");
      for (const scope of [writer, node]) {
        const value = readAttr(names, scope) || [...(scope?.querySelectorAll?.(selector) || [])]
          .map((element) => readAttr(names, element))
          .find(Boolean);
        if (value) return value;
      }
      return "";
    };
    const nick = readAttr(["data-nick", "data-user-nick", "data-user_nick"], writer)
      || readAttr(["data-nick", "data-user-nick", "data-user_nick"], node)
      || writer?.querySelector?.(".nickname em,.nickname,.nick_name,.user_nick,em")?.getAttribute?.("title")
      || writer?.querySelector?.(".nickname em,.nickname,.nick_name,.user_nick,em")?.textContent?.trim()
      || writer?.textContent?.replace(/메모\s*추가|삭제|수정|답글/g, "").replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim()
      || "";
    const uid = previewUidToken(readDescendantAttr(["data-uid", "data-user-id", "data-userid", "data-user_id", "data-memo-uid", "data-full-uid"]))
      || previewUidToken(writer?.querySelector?.(".dcb-uid-badge")?.dataset?.fullUid)
      || previewUidToken(writer?.querySelector?.(".dcb-uid-badge")?.getAttribute?.("data-full-uid"))
      || previewUidToken(writer?.querySelector?.(".dcb-uid-badge")?.getAttribute?.("title"))
      || previewUidToken(writer?.querySelector?.(".refresherUserData")?.getAttribute?.("title"))
      || gallogUidFromText(identityText)
      || "";
    const ip = previewIpPrefix(readPreviewWriterIp(writer), { allowDateLike: true });
    return { nick, uid, ip };
  }

  function previewWriterBadge(meta = {}){
    const nick = meta.nick || "익명";
    const uid = previewUidToken(meta.uid);
    const ip = previewIpPrefix(meta.ip, { allowDateLike: true });
    const loc = meta.loc || "preview";
    const nickHtml = `<span class="nickname in" title="${escapeText(nick)}" role="button" tabindex="0"><em>${escapeText(nick)}</em></span>`;
    const mark = uid ? `<span class="writer_nikcon" aria-hidden="true"></span>` : "";
    const ipHtml = ip ? ` <span class="ip">(${escapeText(ip)})</span>` : "";
    return `<span class="gall_writer ub-writer dcbpv-writer-ref" data-loc="${escapeText(loc)}" data-nick="${escapeText(nick)}" data-uid="${escapeText(uid)}" data-ip="${escapeText(ip)}">${nickHtml}${mark}${ipHtml}</span>`;
  }

  function previewJsString(value){
    return JSON.stringify(String(value || ""));
  }

  function previewBoardListPathForUrl(url){
    try {
      const path = new URL(url || location.href, location.href).pathname || "";
      if (/^\/mgallery\//i.test(path)) return "/mgallery/board/lists/";
      if (/^\/mini\//i.test(path)) return "/mini/board/lists/";
      if (/^\/person\//i.test(path)) return "/person/board/lists/";
    } catch (_) {}
    return "/board/lists/";
  }

  function previewGallogUrl(uid, suffix = ""){
    const clean = previewUidToken(uid);
    if (!clean) return "";
    return `https://gallog.dcinside.com/${encodeURIComponent(clean)}${suffix}`;
  }

  const previewMenuOrigins = new WeakMap();
  function closePreviewUserMenu(root = document, restoreFocus = false){
    const menus = root.querySelectorAll("[data-dcbpv-user-menu='1']");
    for(const menu of menus){
      menu.remove();
      if(restoreFocus)previewMenuOrigins.get(menu)?.focus({preventScroll:true});
    }
    return menus.length > 0;
  }

  function positionPreviewUserMenu(menu, anchor){
    const rect = anchor?.getBoundingClientRect?.();
    if (!rect) return;
    const gap = 6;
    const width = Math.max(menu.offsetWidth || 156, 156);
    const height = Math.max(menu.offsetHeight || 160, 120);
    let left = rect.left;
    let top = rect.bottom + gap;

    if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - gap);

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function previewMenuBlockToken(menu, action){
    const uid = previewUidToken(menu?.dataset?.uid || "");
    const nick = String(menu?.dataset?.nick || "").trim();
    const ip = previewIpPrefix(menu?.dataset?.ip || "", { allowDateLike: true });
    return action === "block-uid" ? uid : action === "block-ip" ? ip : action === "block-exact" ? "nick-exact:" + nick : (nick ? `nick:${nick}` : "");
  }

  function previewMenuBlockLabel(action, blocked){
    const kind = action === "block-uid" ? "식별 코드" : action === "block-ip" ? "IP" : action === "block-exact" ? "닉네임 정확 일치" : "닉네임 일부 포함";
    return `${blocked ? "차단 해제" : "차단"}(${kind})`;
  }

  function previewMatchedBlockTokens(action, targetToken, storedTokens){
    const normalize = globalThis.DCBUserBlockStore?.normalizeToken
      ? (value) => DCBUserBlockStore.normalizeToken(value)
      : (value) => String(value || "").normalize("NFKC").trim();
    const makeKey = globalThis.DCBUserBlockStore?.makeBlockKey
      ? (value) => DCBUserBlockStore.makeBlockKey(value)
      : (value) => normalize(value).toLowerCase();
    const target = normalize(targetToken);
    if (!target) return [];

    const matches = [];
    const seen = new Set();
    for (const raw of Array.isArray(storedTokens) ? storedTokens : []) {
      const stored = normalize(raw);
      if (!stored) continue;

      const matched = makeKey(stored) === makeKey(target) || (
        action === "block-nick" && stored.startsWith("nick:") &&
        target.slice(5).toLowerCase().includes(stored.slice(5).toLowerCase())
      );
      const key = makeKey(stored);
      if (!matched || !key || seen.has(key)) continue;
      seen.add(key);
      matches.push(stored);
    }

    return matches;
  }

  async function previewStoredBlockTokens(){
    if (!globalThis.DCBUserBlockStore?.getAllTokens) return [];
    const reader = DCBUserBlockStore.getAllTokensReadOnly || DCBUserBlockStore.getAllTokens;
    const tokens = await reader();
    return Array.isArray(tokens) ? tokens : [];
  }

  async function refreshPreviewUserMenuBlockStates(menu){
    if (!globalThis.DCBUserBlockStore?.getAllTokens || !menu?.isConnected) return;

    const actions = ["block-nick", "block-exact", "block-uid", "block-ip"];
    try {
      const storedTokens = await previewStoredBlockTokens();
      await Promise.all(actions.map(async (action) => {
        const link = menu.querySelector?.(`[data-dcbpv-menu-act="${action}"]`);
        const token = previewMenuBlockToken(menu, action);
        if (!link || !token) return;

        const matchedTokens = previewMatchedBlockTokens(action, token, storedTokens);
        const blocked = matchedTokens.length > 0;
        if (!link.isConnected || link.dataset.busy === "1") return;
        link.dataset.blocked = blocked ? "1" : "0";
        link.dataset.blockTokens = JSON.stringify(matchedTokens);
        link.innerHTML = `${escapeText(previewMenuBlockLabel(action, blocked))}<span class="dcbpv-menu-arrow">›</span>`;
      }));
    } catch (_) {
      // 상태 표시 보강이 실패해도 기본 차단/해제 메뉴는 그대로 사용할 수 있다.
    }
  }

  function togglePreviewUserBlock(token){
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "dcb.instantCtxBlock", token }, (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message || "확장 프로그램 연결 실패"));
          return;
        }
        resolve(result);
      });
    });
  }

  function removePreviewUserBlocks(tokens){
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "dcb.userBlockRemoveMany", tokens }, (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message || "확장 프로그램 연결 실패"));
          return;
        }
        resolve(result);
      });
    });
  }

  function openPreviewUserMenu(anchor, data){
    const writer = anchor?.closest?.(".dcbpv-writer-ref,.gall_writer,.ub-writer");
    if (!writer) return;

    const nick = writer.getAttribute("data-nick") || writer.querySelector(".nickname em,.nickname")?.textContent?.trim() || "";
    const uid = previewUidToken(writer.getAttribute("data-uid") || writer.getAttribute("data-memo-uid") || writer.querySelector(".dcb-uid-badge")?.dataset?.fullUid || "");
    const ip = previewIpPrefix(writer.getAttribute("data-ip") || writer.getAttribute("data-memo-ip") || writer.querySelector(".ip,.writer_ip")?.textContent || "", { allowDateLike: true });
    const gallId = data?.gallId || galleryIdFrom(data?.url || location.href) || "";
    const listPath = previewBoardListPathForUrl(data?.url || location.href);
    const searchUrl = gallId
      ? makeAbsolute(`${listPath}?id=${encodeURIComponent(gallId)}&s_type=search_name&s_keyword=${encodeURIComponent(nick)}`, location.href)
      : "";

    const overlay = document.getElementById(OVERLAY_ID) || document.documentElement;
    closePreviewUserMenu(overlay);

    const menu = document.createElement("ul");
    previewMenuOrigins.set(menu,anchor);
    menu.className = "dcbpv-user-data-list";
    menu.dataset.dcbpvUserMenu = "1";
    menu.dataset.uid = uid;
    menu.dataset.nick = nick;
    menu.dataset.ip = ip;
    menu.innerHTML = `
      <li class="dcbpv-menu-nick">${uid ? `<a href="${escapeText(previewGallogUrl(uid))}" target="_blank" rel="noreferrer noopener"><span class="dcbpv-menu-cut">${escapeText(nick || uid)}</span></a>` : `<span class="dcbpv-menu-cut">${escapeText(nick || "알 수 없음")}</span>${ip ? `<span class="dcbpv-menu-ip">(${escapeText(ip)})</span>` : ""}`}</li>
      ${uid ? `<li class="dcbpv-menu-stat"><a href="${escapeText(previewGallogUrl(uid, "/posting"))}" target="_blank" rel="noreferrer noopener">게시물<span class="dcbpv-menu-num">↗</span></a><a href="${escapeText(previewGallogUrl(uid, "/comment"))}" target="_blank" rel="noreferrer noopener">댓글<span class="dcbpv-menu-num">↗</span></a></li>` : ""}
      ${uid ? `<li class="dcbpv-menu-row"><a href="${escapeText(previewGallogUrl(uid))}" target="_blank" rel="noreferrer noopener">갤로그<span class="dcbpv-menu-arrow">›</span></a></li>` : ""}
      ${searchUrl ? `<li class="dcbpv-menu-row"><a href="${escapeText(searchUrl)}" target="_blank" rel="noreferrer noopener">작성글 검색<span class="dcbpv-menu-arrow">›</span></a></li>` : ""}
      ${(uid || ip) ? `<li class="dcbpv-menu-row"><a href="javascript:;" data-dcbpv-menu-act="memo">이용자 메모<span class="dcbpv-menu-arrow">›</span></a></li>` : ""}
      ${nick && !/^(?:ᄋᄋ|ㅇㅇ|익명|무명|유동|유동닉|anonymous)$/i.test(nick.normalize("NFKC")) ? `<li class="dcbpv-menu-row dcbpv-menu-danger"><a href="javascript:;" data-dcbpv-menu-act="block-exact">차단(닉네임 정확 일치)<span class="dcbpv-menu-arrow">›</span></a></li>` : ""}
      ${nick && !/^(?:ᄋᄋ|ㅇㅇ|익명|무명|유동|유동닉|anonymous)$/i.test(nick.normalize("NFKC")) && [...nick].length >= 2 ? `<li class="dcbpv-menu-row dcbpv-menu-danger"><a href="javascript:;" data-dcbpv-menu-act="block-nick">차단(닉네임 일부 포함)<span class="dcbpv-menu-arrow">›</span></a></li>` : ""}
      ${uid ? `<li class="dcbpv-menu-row dcbpv-menu-danger"><a href="javascript:;" data-dcbpv-menu-act="block-uid">차단(식별 코드)<span class="dcbpv-menu-arrow">›</span></a></li>` : ""}
      ${(!uid && ip) ? `<li class="dcbpv-menu-row dcbpv-menu-danger"><a href="javascript:;" data-dcbpv-menu-act="block-ip">차단(IP)<span class="dcbpv-menu-arrow">›</span></a></li>` : ""}
    `;

    if(globalThis.DCBSearchLoadedAuthor && (uid || ip)){
      const row=document.createElement('li');
      row.className='dcbpv-menu-row';
      const search=document.createElement('a');
      search.href='#';
      search.dataset.dcbpvMenuAct='search-loaded';
      search.textContent=uid?'현재 목록에서 UID 검색':'현재 목록에서 공개 IP 검색';
      row.append(search);
      menu.append(row);
    }
    overlay.appendChild(menu);
    positionPreviewUserMenu(menu, anchor);
    void refreshPreviewUserMenuBlockStates(menu);
  }

  function callPageUserMemo(uid){
    if (!uid) return false;
    try {
      const script = document.createElement("script");
      script.textContent = `try{ if(window.UserMemo && typeof window.UserMemo.winAdd === "function") window.UserMemo.winAdd(${previewJsString(uid)}, null); }catch(e){}`;
      (document.head || document.documentElement).appendChild(script);
      script.remove();
      return true;
    } catch (_) {
      return false;
    }
  }

  async function handlePreviewUserMenuAction(menu, action){
    const uid = previewUidToken(menu?.dataset?.uid || "");
    const ip = previewIpPrefix(menu?.dataset?.ip || "", { allowDateLike: true });

    if (action === "memo") {
      callPageUserMemo(uid || ip);
      closePreviewUserMenu(menu?.parentElement || document);
      return;
    }

    const token = previewMenuBlockToken(menu, action);
    if (!token) return;

    const actionLink = menu.querySelector(`[data-dcbpv-menu-act="${action}"]`);
    if (!actionLink || actionLink.dataset.busy === "1" || menu.dataset.busy === "1") return;

    menu.dataset.busy = "1";
    actionLink.dataset.busy = "1";
    actionLink.setAttribute("aria-disabled", "true");
    actionLink.textContent = "처리 중…";
    previewUserBlockMutationPending += 1;

    try {
      const storedTokens = await previewStoredBlockTokens();
      const matchedTokens = previewMatchedBlockTokens(action, token, storedTokens);
      let result;

      if (matchedTokens.length) {
        const chosen = matchedTokens.length === 1 ? matchedTokens[0] :
          await globalThis.DCBBlockTarget?.choose(matchedTokens, "해제할 조건 선택");
        if (!chosen) {
          menu.dataset.busy = actionLink.dataset.busy = "0";
          actionLink.removeAttribute("aria-disabled");
          await refreshPreviewUserMenuBlockStates(menu);
          return;
        }
        result = await removePreviewUserBlocks([chosen]);
      } else {
        result = await togglePreviewUserBlock(token);
      }

      if (!result?.ok) throw new Error(result?.message || "차단 상태 변경 실패");
      document.dispatchEvent(new CustomEvent("dcb-userblock:refresh"));
      actionLink.textContent = result.removed ? "차단 해제됨" : "차단됨";
      setTimeout(() => {
        if (menu.isConnected) menu.remove();
      }, 450);
    } catch (error) {
      menu.dataset.busy = "0";
      actionLink.dataset.busy = "0";
      actionLink.removeAttribute("aria-disabled");
      actionLink.textContent = "변경 실패 · 다시 시도";
    } finally {
      setTimeout(() => {
        previewUserBlockMutationPending = Math.max(0, previewUserBlockMutationPending - 1);
        if (!previewUserBlockMutationPending && previewUserBlockRerenderPending) {
          previewUserBlockRerenderPending = false;
          schedulePreviewFilterRerender();
        }
      }, 500);
    }
  }

  function commentMetaFromElement(item){
    return previewWriterMeta(item);
  }

  function commentRecordIdentityBlob(record, depth = 0){
    if (depth > 4 || record == null) return "";
    if (typeof record === "string") return record;
    if (typeof record === "number" || typeof record === "boolean") return String(record);
    if (Array.isArray(record)) return record.slice(0, 20).map((item) => commentRecordIdentityBlob(item, depth + 1)).join(" ");
    if (typeof record !== "object") return "";

    const keys = [
      "name", "nick", "nickname", "user_name", "userName", "member_nick", "memberNick",
      "user_id", "userId", "uid", "member_id", "memberId", "gallog_id", "gallogId",
      "gallog", "gallog_url", "gallogUrl", "user_data", "userData", "writer", "writer_html",
      "ip", "ip_addr", "ipaddr", "user_ip"
    ];

    return keys
      .filter((key) => Object.prototype.hasOwnProperty.call(record, key))
      .map((key) => commentRecordIdentityBlob(record[key], depth + 1))
      .filter(Boolean)
      .join(" ");
  }

  function stripPreviewHtmlText(value){
    const text = String(value || "").trim();
    if (!text) return "";
    if (!looksLikeHtml(text)) return text;
    const doc = new DOMParser().parseFromString(`<div>${text}</div>`, "text/html");
    return doc.body?.textContent?.replace(/\s+/g, " ").trim() || "";
  }

  function commentMetaFromRecord(record){
    const identitySources = [
      record,
      record?.writer,
      record?.author,
      record?.user,
      record?.member,
      record?.user_data,
      record?.userData
    ].filter((value) => value && typeof value === "object");
    const readIdentity = (keys) => identitySources.map((source) => recordText(source, keys)).find(Boolean) || "";
    const writerMarkup = [record?.writer, record?.author, record?.user]
      .find((value) => typeof value === "string" && value.trim());
    let writerMeta = { nick: "", uid: "", ip: "" };
    if (writerMarkup && looksLikeHtml(writerMarkup)) {
      try {
        const writerDoc = new DOMParser().parseFromString(`<span>${writerMarkup}</span>`, "text/html");
        writerMeta = previewWriterMeta(writerDoc.body?.firstElementChild || writerDoc.body);
      } catch (_) {}
    }
    const nick = stripPreviewHtmlText(readIdentity(["name", "nick", "nickname", "user_name", "userName", "member_nick", "memberNick", "user_nick", "userNick"]))
      || writerMeta.nick
      || (writerMarkup && !looksLikeHtml(writerMarkup) ? stripPreviewHtmlText(writerMarkup) : "")
      || "익명";
    const identityBlob = commentRecordIdentityBlob(record);
    const uid = previewUidToken(readIdentity(["user_id", "userId", "uid", "member_id", "memberId", "gallog_id", "gallogId"]))
      || writerMeta.uid
      || gallogUidFromText(identityBlob)
      || previewUidToken(readIdentity(["gallog", "gallog_url", "gallogUrl"]))
      || "";
    const ip = previewIpPrefix(readIdentity(["ip", "ip_addr", "ipaddr", "user_ip"]), { allowDateLike: true })
      || writerMeta.ip
      || previewIpPrefix(identityBlob)
      || "";
    return { nick, uid, ip };
  }

  function doryIdentityMatches(meta = {}){
    const nick = normalizePreviewNick(meta.nick);
    const uid = String(meta.uid || "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
    return nick === "댓글돌이" || /^(?:dory|issue_?feed)$/.test(uid);
  }

  function doryMarkerMatches(value){
    return /(?:^|[\s_-])(?:dory|issue[_-]?feed)(?:$|[\s_-])|comment[_-]?dory|dory[_-]?txt|cmtboy/i.test(String(value || ""));
  }

  function commentLooksAutomated(item, meta = {}){
    if (doryIdentityMatches(meta)) return true;
    if (!item) return false;

    const writer = item.matches?.(".gall_writer,.ub-writer") ? item : item.querySelector?.(".gall_writer,.ub-writer");
    if (doryIdentityMatches({
      nick: writer?.getAttribute?.("data-nick") || writer?.querySelector?.(".nickname")?.textContent || "",
      uid: writer?.getAttribute?.("data-uid") || writer?.getAttribute?.("data-user-id") || writer?.getAttribute?.("data-userid") || ""
    })) return true;

    const attrMarker = [
      item.className,
      item.id,
      item.getAttribute?.("data-type"),
      item.getAttribute?.("data-comment-type"),
      item.getAttribute?.("data-kind"),
      item.getAttribute?.("data-role")
    ].filter(Boolean).join(" ");

    return doryMarkerMatches(attrMarker)
      || !!item.querySelector?.(".nickname.cmtboy,.comment_dory,.dory_txt,.issuefeed,[class*='issuefeed'],[id*='issuefeed'],[data-type*='issuefeed'],[data-comment-type*='issuefeed']");
  }

  function buildWriterHTML(doc, root, baseUrl){
    const writerSelectors = [
      ".gallview_head .gall_writer", ".view_head .gall_writer", ".gallview_head .ub-writer", ".view_head .ub-writer",
      ".gallview_head .btm", ".view_head .btm", ".btm", ".writer_info", ".user_info", ".gall_writer", ".ub-writer"
    ];
    let direct = null;
    // Stop at the first header match. Collecting every broad writer selector
    // also walked all offscreen comments/sidebar members before first paint.
    for (const selector of writerSelectors) {
      for (const scope of root && root !== doc ? [root, doc] : [doc]) {
        direct = [...scope.querySelectorAll(selector)].find(node => !isCommentArea(node));
        if (direct) break;
      }
      if (direct) break;
    }

    const date = asText(doc, ".gallview_head .gall_date,.view_head .gall_date,.gallview_head .date,.view_head .date,.gall_date")
      || asText(root, ".gall_date,.date,.regdate,.time");
    const views = numberNear(asText(doc, ".gallview_head,.view_head") || "", /조회\s*([-+]?\d[\d,]*)/, "");

    const writerMeta = previewWriterMeta(direct);
    const nick = writerMeta.nick || "";
    const uid = writerMeta.uid || "";
    const ip = writerMeta.ip || "";

    const compact = [
      nick && `<span class="dcbpv-chip dcbpv-author-name">${previewWriterBadge({ nick, uid, ip, loc: "preview-author" })}</span>`,
      date && `<span class="dcbpv-chip">${escapeText(date)}</span>`,
      views && `<span class="dcbpv-chip">조회 ${views}</span>`
    ].filter(Boolean).join(" ");

    if (compact) return compact;

    const directHTML = cleanWriter(direct, baseUrl);
    if (directHTML) return directHTML;
    return "";
  }

  // DC's hidden video settings UI must never become article text when
  // stripUnsafe removes inline styles. Share this between both previews.
  function removePreviewVideoSettingsHint(container){
    const hint = /^갤러리상단\[설정>동영상설정\]에서자동재생과음소거설정이가능합니다[.!]?$/;
    const media = 'img,video,iframe,picture,audio,source,object,embed';
    for (const node of container.querySelectorAll('*')) {
      if (hint.test((node.textContent || '').replace(/\s+/g,'')) &&
          !node.matches(media) && !node.querySelector(media)) node.remove();
    }
  }

  function articleHTMLFromElement(source, baseUrl){
    if (!source) return "";
    const isPumCard = source.matches?.("#pum_container.cloned_card,#pum_container");
    const clone = source.cloneNode(true);
    // Mobile article embeds can keep the validated YouTube URL only on a
    // button/custom container. Promote those explicit markers before the
    // generic control cleanup below removes the host element.
    appendAdjacentPreviewYouTubeMedia(source, clone, baseUrl);

    normalizePreviewYouTubeEmbeds(clone, baseUrl);
    clone.querySelectorAll([
      "#comment_wrap", ".comment_wrap", ".all-comment", ".cmt_list", ".reply_list", ".cmt_write_box", ".comment_write",
      "#recomm_btn", "#recomm_btn_member", "#nonrecomm_btn", ".btn_recommend_box", ".recom_bottom_box", ".recommend_box",
      ".cmt_txt_cont", ".comment_box", ".reply_box", ".bottom_paging_box", ".array_tab", ".btn_sns", ".view_bottom_btnbox",
      "input", "textarea", "select", "button", "form", ".captcha", ".kcaptcha", ".code_input", ".appending_file_box"
    ].join(",")).forEach((node) => node.remove());
    removePreviewVideoSettingsHint(clone);
    normalizeDcMedia(clone, baseUrl);
    stripUnsafe(clone, baseUrl);
    if (isPumCard) {
      clone.removeAttribute("id");
      clone.classList.add("dcbpv-pum-card");
      clone.querySelectorAll("img:not([src]),img[src='']").forEach((node) => node.remove());
      clone.querySelectorAll(".cloned_media").forEach((node) => {
        if (!node.querySelector("img,video,iframe") && !node.textContent.trim()) node.remove();
      });
      return clone.outerHTML.trim();
    }
    return clone.innerHTML.trim();
  }

  function commentNick(item){
    const writer = item.querySelector(".gall_writer,.ub-writer,.cmt_nickbox,.nickname,.nick_name");
    return writer?.getAttribute?.("data-nick")
      || writer?.querySelector?.(".nickname em,.nickname,.nick_name,em")?.textContent?.trim()
      || writer?.textContent?.replace(/메모\s*추가|삭제|수정|답글/g, "").replace(/\s+/g, " ").trim()
      || "익명";
  }

  function commentDate(item){
    const node=item.querySelector(".date_time,.gall_date,.date,.regdate,.time");
    return node?.getAttribute('datetime') || node?.getAttribute('title') || node?.textContent?.replace(/\s+/g, " ").trim() || "";
  }

  function parseCommentTime(raw){
    const text=String(raw||'').trim();
    let match=text.match(/^(\d{4})[-.](\d{2})[-.](\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
    if(!match && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(text)){
      const date=new Date(text);
      if(Number.isFinite(date.getTime()) && parseCommentTime(text.slice(0,19))){
        const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
        match=['',parts.year,parts.month,parts.day,parts.hour,parts.minute,parts.second];
      }
    }
    if(!match)return null;
    const [,year,month,day,hour,minute,second]=match;
    const check=new Date(Date.UTC(+year,+month-1,+day,+hour,+minute,+second));
    if(check.getUTCFullYear()!==+year||check.getUTCMonth()!==+month-1||check.getUTCDate()!==+day||+hour>23||+minute>59||+second>59)return null;
    return {
      timestamp: check.getTime() - 9*3600000,
      label: `${year}.${month}.${day} ${+hour<12?'AM':'PM'} ${String(+hour%12||12).padStart(2,'0')}:${minute}:${second}`
    };
  }

  function formatPreviewCommentTime(raw){
    return parseCommentTime(raw)?.label || String(raw || '').trim();
  }

  const commentDates = new WeakMap();
  let clockRoot = null;
  let clockTimer = 0;

  function stopCommentClock(root){
    if (root !== clockRoot) return;
    clearTimeout(clockTimer);
    clockRoot = null;
    clockTimer = 0;
  }

  function updateCommentClock(){
    clearTimeout(clockTimer);
    if (!clockRoot?.isConnected) return stopCommentClock(clockRoot);
    if (document.hidden) return;
    const now = Date.now();
    let next = Infinity;
    for (const time of clockRoot.querySelectorAll('.dcbpv-time[data-dcbpv-full-time]')) {
      const raw = time.dataset.dcbpvFullTime;
      let entry = commentDates.get(time);
      if (entry?.raw !== raw) {
        entry = {raw, date:parseCommentTime(raw)};
        commentDates.set(time,entry);
      }
      if (!entry.date) continue;
      const age = now - entry.date.timestamp;
      const units = age < 3600000 ? 60000 : age < 86400000 ? 3600000 : 86400000;
      const label = age < 0 ? entry.date.label : age < 60000 ? '방금 전'
        : Math.floor(age / units) + (units === 60000 ? '분 전' : units === 3600000 ? '시간 전' : '일 전');
      if (time.textContent !== label) time.textContent = label;
      next = Math.min(next, age < 0 ? -age : units - age % units);
    }
    if (Number.isFinite(next)) clockTimer = setTimeout(updateCommentClock, Math.max(1000, Math.min(next,86400000)));
  }

  function syncCommentClock(root, conf){
    if (conf.previewRelativeTime !== true) return stopCommentClock(root);
    clockRoot = root;
    updateCommentClock();
  }

  const PREVIEW_DCCON_PACKAGE_ATTRS = [
    "package_idx", "data-package-idx", "data-package_idx", "data-package",
    "data-dccon-package", "data-dccon-package-idx", "data-package-no"
  ];

  function previewDcconPackageIdxFromValue(value){
    const raw = String(value || "").trim();
    if (/^\d+$/.test(raw)) return raw;
    return raw.match(/(?:package[_-]?idx|packageIdx|package[_-]?no)[=:?&\s"']+(\d+)/i)?.[1] || "";
  }

  function previewDcconPackageIdxFromElement(node){
    if (!(node instanceof Element)) return "";
    const candidates = [node, ...node.querySelectorAll?.(`[${PREVIEW_DCCON_PACKAGE_ATTRS.join(`],[`)}]`) || []];
    for (const candidate of candidates) {
      for (const name of PREVIEW_DCCON_PACKAGE_ATTRS) {
        const found = previewDcconPackageIdxFromValue(candidate.getAttribute?.(name));
        if (found) return found;
      }
      for (const attr of candidate.attributes || []) {
        const found = previewDcconPackageIdxFromValue(`${attr.name}=${attr.value}`);
        if (found) return found;
      }
    }
    return previewDcconPackageIdxFromValue(node.outerHTML?.slice(0, 12000));
  }

  function previewDcconPackageIdxFromRecord(record){
    const direct = recordText(record, [
      "package_idx", "packageIdx", "package_id", "packageId", "package_no", "packageNo",
      "dccon_package_idx", "dcconPackageIdx", "dccon_package", "dcconPackage",
      "dccon_package_no", "dcconPackageNo"
    ]);
    const found = previewDcconPackageIdxFromValue(direct);
    if (found) return found;
    const raw = recordText(record, ["memo", "contents", "content", "comment", "comment_memo", "text", "body"]);
    return previewDcconPackageIdxFromValue(raw);
  }

  function previewDcconPackageAttr(packageIdx){
    return /^\d+$/.test(String(packageIdx || "")) ? ` data-package-idx="${escapeText(packageIdx)}"` : "";
  }

  function commentBodyHTML(item, baseUrl){
    const body = item.querySelector(".usertxt.ub-word,.usertxt,.cmt_txtbox,.comment_txt,.reply_txt,.comment_dccon,.txt") || item;
    if (!body.childElementCount) return escapeText(body.textContent.trim());
    const clone = body.cloneNode(true);
    clone.querySelectorAll([
      ".dcb-writer-tools", ".cmt_mdf_del", ".btn_cmt_delete", ".btn_cmt_modify", ".btn_reply", ".reply", ".comment_write",
      ".cmt_write_box", "input", "textarea", "select", "button", "form", ".captcha", ".kcaptcha", ".code_input"
    ].join(",")).forEach((node) => node.remove());
    normalizeDcMedia(clone, baseUrl);
    stripUnsafe(clone, baseUrl);
    const html = clone.innerHTML.trim();
    if (html) return html;
    return escapeText(body.textContent.replace(/\s+/g, " ").trim());
  }

  function collectCommentItems(doc, root){
    const sources = root && root !== doc ? [root, doc] : [doc];
    const found = [];
    const seen = new Set();
    const add = (node) => {
      if (!node || seen.has(node)) return;
      seen.add(node);
      const text = node.textContent.replace(/\s+/g, " ").trim();
      if (!text && !node.querySelector("img,video")) return;
      if (node.closest(".cmt_write_box,.comment_write,form")) return;
      if (!node.querySelector(".cmt_info,.usertxt,.cmt_txtbox,.comment_txt,.reply_txt,.date_time,.gall_writer,.ub-writer,.cmt_nickbox,.nickname")) return;
      found.push(node);
    };

    sources.forEach((scope) => {
      scope.querySelectorAll?.("li[id^='comment_li_'],li.ub-content,li.reply_item,[data-comment-id],[data-comment-no],.comment_item,.comment-item,.cmt_item").forEach((node) => {
        if (node.id?.startsWith("comment_li_") || node.querySelector(".cmt_info,.usertxt,.cmt_txtbox,.comment_txt,.reply_txt,.gall_writer,.ub-writer,.cmt_nickbox,.nickname")) add(node);
        else if (node.matches("li.reply_item,[data-comment-id],[data-comment-no],.comment_item,.comment-item,.cmt_item")) add(node);
      });
      scope.querySelectorAll?.(".cmt_info,.comment_info,.reply_info").forEach((node) => add(node.closest("li") || node));
    });

    return found;
  }

  function previewCommentMetaHTML(writer, date){
    const time = date ? `<span class="dcbpv-time">${escapeText(date)}</span>` : "";
    return `<div class="dcbpv-comment-meta">${previewWriterBadge({...writer, loc:"preview-comment"})}<span class="dcbpv-comment-actions">${time}</span></div>`;
  }

  function previewCommentRowHTML(item, baseUrl){
    const meta = commentMetaFromElement(item);
    const nick = meta.nick || commentNick(item);
    const date = commentDate(item);
    const body = commentBodyHTML(item, baseUrl);
    const plain = htmlToPlain(body);
    if (!plain && !/<(?:img|video)\b/i.test(body)) return "";
    if (/^(등록순|최신순|답글순|댓글닫기|새로고침|본문 보기|전체 댓글)/.test(plain)) return "";
    const depthClass = item.classList?.contains("reply") || item.classList?.contains("reply_line") || item.matches?.("[id^=reply_li_],.reply_item") || item.closest?.(".reply_list") || item.querySelector?.(":scope > .reply_info") ? " reply" : "";
    const deletedClass = /삭제된 댓글|운영자에 의해/.test(plain) ? " deleted" : "";
    const doryClass = commentLooksAutomated(item, { ...meta, nick }) ? " dory" : "";
    const packageAttr = previewDcconPackageAttr(previewDcconPackageIdxFromElement(item));
    const threadAttr = previewNativeThreadAttributes(item);
    return `<div class="dcbpv-comment-item${depthClass}${deletedClass}${doryClass}" data-dcbpv-comment="1" data-nick="${escapeText(nick)}" data-uid="${escapeText(meta.uid)}" data-ip="${escapeText(meta.ip)}"${packageAttr}${threadAttr}>${previewCommentMetaHTML({nick, uid:meta.uid, ip:meta.ip}, date)}<div class="dcbpv-comment-body">${body}</div></div>`;
  }

  function serializeCommentRows(rows){
    const prefix = '<div class="dcbpv-comment-list">';
    const html = prefix + rows.join("") + "</div>";
    if (rows.length <= 80 || html.length < COMMENT_PAGE_THRESHOLD) return html;
    const bytes = html.length * 2 + (rows.length + 1) * 4;
    if (bytes > COMMENT_INDEX_BYTE_LIMIT || commentRowIndexes.has(html)) return html;
    while (commentIndexBytes + bytes > COMMENT_INDEX_BYTE_LIMIT || commentRowIndexes.size >= 8) {
      const oldest = commentRowIndexes.keys().next().value;
      commentIndexBytes -= commentRowIndexes.get(oldest).bytes;
      commentRowIndexes.delete(oldest);
    }
    const offsets = new Uint32Array(rows.length + 1);
    offsets[0] = prefix.length;
    for (let i = 0; i < rows.length; i++) offsets[i + 1] = offsets[i] + rows[i].length;
    commentRowIndexes.set(html, {offsets, bytes});
    commentIndexBytes += bytes;
    return html;
  }

  function buildCommentsHTML(doc, root, baseUrl, items = collectCommentItems(doc, root)){
    if (items.length) {
      const rows = items.map((item) => previewCommentRowHTML(item, baseUrl)).filter(Boolean);
      if (rows.length) return serializeCommentRows(rows);
    }

    const box = pickCommentElement(doc, root);
    if (!box) return "";
    const clone = box.cloneNode(true);
    clone.querySelectorAll([
      ".cmt_write_box", ".comment_write", ".reply_write", ".dccon_insertbox", ".comment_paging", ".bottom_paging_box",
      ".array_tab", ".cmt_mdf_del", ".btn_cmt_delete", ".btn_cmt_modify", "input", "textarea", "select", "button", "form", ".captcha", ".kcaptcha", ".code_input"
    ].join(",")).forEach((node) => node.remove());
    normalizeDcMedia(clone, baseUrl);
    stripUnsafe(clone, baseUrl);

    // Normalize native response variants into the same exact comment rows
    // before returning fallback markup. Without this pass the preview bridge
    // cannot identify or hide a blocked author in raw native HTML.
    const fallbackItems = collectCommentItems(clone, clone);
    if (fallbackItems.length) {
      const fallbackRows = fallbackItems.map((item) => previewCommentRowHTML(item, baseUrl)).filter(Boolean);
      if (fallbackRows.length) return serializeCommentRows(fallbackRows);
    }
    return clone.innerHTML.trim();
  }

  function pickCommentElement(doc, root){
    const selectors = [
      ".all-comment", "#all-comment", "#comment_wrap", ".comment_wrap",
      ".cmt_list", "#cmt_list", ".comment_box", ".reply_box", ".view_comment", "#comments"
    ].join(",");
    const candidates = Array.from(root.querySelectorAll?.(selectors) || []).concat(Array.from(doc.querySelectorAll(selectors)));
    let best = null;
    let bestScore = -Infinity;

    candidates.forEach((node, index) => {
      const text = node.textContent.replace(/\s+/g, " ").trim();
      let score = Math.min(text.length, 1400) / 24;
      if (node.querySelector("li[id^='comment_li_'],li.ub-content .cmt_info,.usertxt")) score += 80;
      if (/전체\s*댓글|등록순|최신순|답글순|댓글/.test(text)) score += 24;
      if (node.matches(".all-comment,#all-comment,#comment_wrap,.comment_wrap")) score += 26;
      if (node.querySelector("textarea,input[name=captcha],.cmt_write_box,.comment_write")) score -= 35;
      if (isUtilityContainer(node)) score -= 120;
      score -= index * 0.1;
      if (score > bestScore) {
        bestScore = score;
        best = node;
      }
    });

    return best;
  }

  function voteInner(doc, root, selectors, fallback = "0"){
    const candidates = [];
    for (const selector of selectors) {
      const node = root.querySelector?.(selector) || doc.querySelector(selector);
      if (!node) continue;
      candidates.push(node);
      node.querySelectorAll?.(".num,.up_num,.down_num,.recom_num,.recommend_num,em,strong,span").forEach((child) => candidates.push(child));
    }

    for (const node of candidates) {
      const text = node.textContent?.replace(/\s+/g, " ").trim() || "";
      if (!text) continue;
      const exact = text.match(/^[-+]?\d[\d,]*$/);
      if (exact) return escapeText(exact[0]);
    }

    for (const node of candidates) {
      const text = node.textContent?.replace(/\s+/g, " ").trim() || "";
      const found = text.match(/[-+]?\d[\d,]*/);
      if (found) return escapeText(found[0]);
    }

    return fallback;
  }

  function numberNear(text, pattern, fallback = "0"){
    const compact = String(text || "").replace(/\s+/g, " ");
    const found = compact.match(pattern);
    return found?.[1] ? escapeText(found[1]) : fallback;
  }

  function extractCounts(doc, root, title){
    const headText = [
      asText(doc, ".gallview_head"),
      asText(doc, ".view_head"),
      asText(root, ".gallview_head,.view_head")
    ].join(" ");
    const full = doc.body?.innerText || doc.body?.textContent || "";
    const titleIndex = title && title !== "제목 없음" ? full.indexOf(title) : -1;
    const slice = titleIndex >= 0 ? full.slice(titleIndex, titleIndex + 3200) : (root.textContent || full).slice(0, 3200);

    let up = voteInner(doc, root, [
      "#recomm_btn .up_num", "#recomm_btn .num", "#recomm_btn em", "#recomm_btn strong", "#recomm_btn",
      "#recommend_view_up .up_num", "#recommend_view_up .num", ".btn_recommend_box .up_num", ".up_num", ".recommend_num"
    ], "");
    let upMember = voteInner(doc, root, ["#recomm_btn_member .num", "#recomm_btn_member", ".recomm_btn_member", ".member_recommend", ".gall_recom_member"], "");
    let down = voteInner(doc, root, [
      "#nonrecomm_btn .down_num", "#nonrecomm_btn .num", "#nonrecomm_btn em", "#nonrecomm_btn strong", "#nonrecomm_btn",
      "#recommend_view_down .down_num", "#recommend_view_down .num", ".btn_recommend_box .down_num", ".down_num", ".nonrecommend_num"
    ], "");

    if (!up || up === "0") up = numberNear(headText, /추천\s*([-+]?\d[\d,]*)/, up || "0");
    if (!down) down = numberNear(slice, /비추\s*([-+]?\d[\d,]*)/, "0");

    return { up: up || "0", upMember: upMember || "", down: down || "0" };
  }

  function buildReportUrl(originalUrl, gallId, articleNo, title){
    return articleNo && gallId
      ? `https://gall.dcinside.com/singo/?id=singo&singo_id=${encodeURIComponent(gallId)}&singo_no=${encodeURIComponent(articleNo)}&ko_name=${encodeURIComponent(title)}&s_url=${encodeURIComponent(originalUrl)}&gall_type=G`
      : "";
  }

  function checkArticleAccess(doc,url,content){
    const path = new URL(url,location.href).pathname;
    const notice = content ? '' : (doc.body?.textContent || '').trim().slice(0,1500);
    let status = 0;
    const adult = /\/(?:adult|age_verify)(?:\/|$)/i.test(path) || /성인\s*인증이?\s*필요|성인인증 후/.test(notice);
    if (adult || /접근 권한이 없|열람 권한이 없|접근이 제한된/.test(notice)) status = 403;
    else if (/\/login(?:\/|$)/i.test(path) || /로그인이 필요/.test(notice)) status = 401;
    else if (/삭제된 (?:글|게시물|게시글)입니다|존재하지 않는 게시물입니다/.test(notice)) status = 410;
    if (status) throw Object.assign(new Error(ARTICLE_READ_NOTICES.get(status)),{status,adult});
  }

  function parsePreviewDocument(html, originalUrl, fetchedUrl, mode, deferComments = false){
    const parseStartedAt = previewNow();
    const doc = new DOMParser().parseFromString(html, "text/html");
    const baseUrl = fetchedUrl || originalUrl;
    // Article/comment serialization normalizes and sanitizes its own clone.
    // Mutating all media in the original document duplicates that work and
    // eagerly processes sidebar images and deferred comments as well.

    const content = findBestContent(doc, mode);
    checkArticleAccess(doc,baseUrl,content);
    const root = content ? findArticleRoot(content, doc) : doc;
    const title = pickTitle(doc, root, content);
    const writerHTML = buildWriterHTML(doc, root, baseUrl);
    const articleNo = articleNumberFrom(originalUrl, doc);
    const gallId = galleryIdFrom(originalUrl);
    // On long threads even identifying and validating each row delays the
    // article. Defer that walk until the reader approaches the comments.
    const largeThread = deferComments && doc.querySelectorAll("li[id^='comment_li_'],.cmt_info,.comment_info,.reply_info,li.reply_item,.comment_item,.comment-item,.cmt_item,[data-comment-id],[data-comment-no]").length > 48;
    const prepareComments = largeThread
      ? async signal => {
        const rows = [];
        let deadline = performance.now() + 8;
        for (const item of collectCommentItems(doc, root)) {
          if (performance.now() >= deadline) {
            await waitMs(0, signal);
            deadline = performance.now() + 8;
          }
          const html = previewCommentRowHTML(item, baseUrl);
          if (html) rows.push(html);
        }
        return rows.length ? serializeCommentRows(rows) : buildCommentsHTML(doc, root, baseUrl, []);
      } : null;
    let commentsHTML = prepareComments ? "" : buildCommentsHTML(doc, root, baseUrl);
    const commentTotal = mode === "mobile"
      ? previewMobileCommentTotal(doc, originalUrl, baseUrl)
      : previewNativeCommentTotal(doc, articleNo, gallId);
    const expectedComments = commentTotal ?? commentCountFromText(doc, root);

    // 디시 PC 문서는 댓글 수만 서버 HTML에 표시하고 실제 댓글 목록은 AJAX로 채우는 경우가 많다.
    // 특히 미니/인물 갤러리의 "전체 댓글 0개" UI 텍스트를 실제 댓글로 오인하지 않는다.
    if (!prepareComments && !commentsHTML && expectedComments <= 0) {
      const plainComments = textBetweenMarkers(doc, /댓글\s*영역|전체\s*댓글/, /하단\s*갤러리\s*리스트\s*영역|전체글\s*개념글|글쓰기\s*\n|갤러리\s*리스트\s*번호/);
      if (plainComments && !/전체\s*댓글\s*0\s*개/.test(plainComments)) {
        commentsHTML = plainBlockToHtml(plainComments);
      }
    }

    const result = {
      url: originalUrl,
      fetchedUrl: baseUrl,
      title,
      writerHTML,
      articleHTML: content ? articleHTMLFromElement(content, baseUrl) : "",
      commentsHTML,
      commentTitle: previewCommentTitle(commentTotal),
      commentTotal,
      expectedComments,
      counts: extractCounts(doc, root, title),
      gallId,
      articleNo,
      rawHtml: html,
      desktopRawHtml: mode === "desktop" ? html : "",
      reportUrl: buildReportUrl(originalUrl, gallId, articleNo, title)
    };
    if (prepareComments) result.prepareComments = prepareComments;
    addPreviewPhase("parseMs", parseStartedAt);
    return result;
  }

  function parseMobilePreview(html, originalUrl, fetchedUrl){
    return parsePreviewDocument(html, originalUrl, fetchedUrl, "mobile");
  }

  function parseDesktopFallback(html, originalUrl, fetchedUrl = originalUrl){
    return parsePreviewDocument(html, originalUrl, fetchedUrl, "desktop");
  }

  function hasPreviewArticleMedia(html, baseUrl){
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    if ([...doc.querySelectorAll(YOUTUBE_EMBED_CONTAINER_SELECTOR)]
      .some((element) => !!previewYouTubeMediaFromElement(element, baseUrl))) return true;
    return [...doc.querySelectorAll("img[src],video[src],video source[src],iframe[src],iframe[data-src],iframe[data-original],iframe[data-url]")].some((node) => {
      const raw = decodeMediaUrl(node.getAttribute("src") || node.getAttribute("data-src") || node.getAttribute("data-original") || node.getAttribute("data-url"));
      if (!raw || node.classList.contains("dcbpv-img-broken")) return false;
      let url;
      try { url = new URL(raw, baseUrl || location.href); }
      catch (_) { return false; }
      if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password) return false;
      if (node.tagName === "IMG" && (isPlaceholderImageUrl(url.href) || /(?:^|[/_-])(?:deleted|removed|notfound)(?:[._/-]|$)/i.test(url.pathname))) return false;
      if (node.tagName === "IFRAME" && url.hostname === "gall.dcinside.com" && /^\/board\/movie\//.test(url.pathname)) {
        return !!dcMoviePlayerUrl(node, baseUrl);
      }
      return true;
    });
  }

  function previewYouTubeFramePresent(html, baseUrl){
    if (!html) return false;
    try {
      const doc = new DOMParser().parseFromString(String(html), "text/html");
      return [...doc.querySelectorAll("iframe")].some((iframe) => !!previewYouTubeMediaFromFrame(iframe, baseUrl))
        || [...doc.querySelectorAll(YOUTUBE_EMBED_CONTAINER_SELECTOR)]
          .some((element) => !!previewYouTubeMediaFromElement(element, baseUrl));
    } catch (_) { return false; }
  }

  function previewYouTubeIframePresent(html, baseUrl){
    if (!/<iframe\b/i.test(html || "")) return false;
    try {
      const doc = new DOMParser().parseFromString(String(html), "text/html");
      return [...doc.querySelectorAll("iframe")].some((iframe) => !!previewYouTubeMediaFromFrame(iframe, baseUrl));
    } catch (_) { return false; }
  }

  function previewMayContainDynamicYouTube(data){
    if (data?.dynamicYouTube) return true;
    // This probe decides whether a missing player needs the bounded rendered
    // fallback. Do not truncate the source: a mobile article can place its
    // player metadata after a long text/body section.
    const article = String(data?.articleHTML || "");
    const raw = [data?.rawHtml, data?.desktopRawHtml]
      .filter(Boolean).map((value) => String(value)).join(" ");
    const source = `${article} ${raw}`;
    if (/(?:ytmVideoCoverHost|ytmCuedOverlayHost|video-cover|cued-overlay|data-(?:youtube|yt)-)/i.test(source)) return true;
    if (/data-(?:video-url|embed-src)\s*=\s*["'][^"']*(?:youtube(?:-nocookie)?\.com|youtu\.be)/i.test(source)) return true;
    if (/(?:data-video-id|data-videoid|video-id)\s*=\s*["'][A-Za-z0-9_-]{11}["']/i.test(source)
      && /(?:youtube|ytm|video-cover|cued-overlay)/i.test(source)) return true;

    return /<(?:iframe|embed)\b[^>]*(?:youtube(?:-nocookie)?\.com|youtu\.be|youtube[-_ ]?(?:player|embed))/i.test(source);
  }

  function isWeakPreviewData(data){
    if (!data) return true;
    const title = String(data.title || "").trim();
    const articleText = htmlToPlain(data.articleHTML);
    if (!data.articleHTML) return true;
    if (isLayerLikeText(title)) return true;
    if (/자동\s*짤방|최근\s*방문|즐겨찾기|레이어\s*닫기/.test(articleText) && articleText.length < 160) return true;
    if (!articleText || isHashOnlyText(articleText)) {
      return !hasPreviewArticleMedia(data.articleHTML, data.fetchedUrl || data.url);
    }
    return false;
  }

  function mergePreviewData(primary, backup){
    if (!backup) return primary;
    const articleText = htmlToPlain(primary?.articleHTML);
    const backupArticleText = htmlToPlain(backup.articleHTML);
    const result = { ...primary };

    if (!result.title || isLayerLikeText(result.title)) result.title = backup.title;
    if (!result.writerHTML && backup.writerHTML) result.writerHTML = backup.writerHTML;
    const backupHasYoutube = previewYouTubeIframePresent(backup.articleHTML, backup.fetchedUrl || backup.url);
    const primaryHasYoutube = previewYouTubeIframePresent(result.articleHTML, result.fetchedUrl || result.url);
    if ((!result.articleHTML || isHashOnlyText(articleText) || isWeakPreviewData(primary) && !isWeakPreviewData(backup)
      || backupHasYoutube && !primaryHasYoutube) && backup.articleHTML) {
      result.articleHTML = backup.articleHTML;
    }
    if (!result.commentsHTML && !result.prepareComments && (backup.commentsHTML || backup.prepareComments)) {
      result.commentsHTML = backup.commentsHTML;
      result.prepareComments = backup.prepareComments;
    }

    const currentCounts = result.counts || {};
    if (!(Number.isSafeInteger(result.commentTotal) && result.commentTotal >= 0) &&
        Number.isSafeInteger(backup.commentTotal) && backup.commentTotal >= 0) {
      result.commentTotal = backup.commentTotal;
    }
    result.commentTitle = previewCommentTitle(result.commentTotal);
    const backupCounts = backup.counts || {};
    result.counts = {
      up: currentCounts.up && currentCounts.up !== "0" ? currentCounts.up : (backupCounts.up || currentCounts.up || "0"),
      upMember: currentCounts.upMember || backupCounts.upMember || "",
      down: currentCounts.down && currentCounts.down !== "0" ? currentCounts.down : (backupCounts.down || currentCounts.down || "0")
    };

    if (!result.reportUrl && backup.reportUrl) result.reportUrl = backup.reportUrl;
    if (!result.rawHtml && backup.rawHtml) result.rawHtml = backup.rawHtml;
    if (!result.desktopRawHtml && backup.desktopRawHtml) result.desktopRawHtml = backup.desktopRawHtml;
    if (backupArticleText.length > articleText.length * 1.8 && isWeakPreviewData(result)) return backup;
    return result;
  }

  function sendRuntimeFetchMessage(payload){
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(payload, (response) => {
          const runtimeError = chrome.runtime.lastError;
          if (runtimeError) {
            reject(new Error(runtimeError.message || "백그라운드 fetch 브릿지가 응답하지 않았습니다."));
            return;
          }
          resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function fetchText(url, signal, request = {}){
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

    const options = typeof request === "string" ? { cache: request } : (request || {});
    const fetchStartedAt = previewNow();
    const requestId = crypto.randomUUID();
    let rejectAbort;
    const aborted = new Promise((_, reject) => { rejectAbort = reject; });
    const onAbort = () => {
      sendRuntimeFetchMessage({ type: 'dcb.cancelFetch', requestId }).catch(() => {});
      rejectAbort(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    let response;
    try { response = await Promise.race([sendRuntimeFetchMessage({
      type: "dcb.fetchText",
      requestId,
      url,
      cache: options.cache || "default",
      method: options.method || "GET",
      body: options.body || "",
      headers: options.headers || undefined,
      accept: options.accept || undefined,
      referrer: options.referrer || undefined,
      ...(options.previewLite === true ? { previewLite: true } : {}),
      ...(options.previewLiteInstant === true ? { previewLiteInstant:true } : {})
    }), aborted]); }
    finally { signal?.removeEventListener('abort', onAbort); }

    addPreviewPhase("fetchMs", fetchStartedAt);
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (response?.ok) {
      return {
        text: response.text || "",
        finalUrl: response.finalUrl || response.url || url,
        status: response.status || 200
      };
    }

    const errorMessage = response?.error || "백그라운드 fetch 브릿지에서 빈 응답을 받았습니다.";
    const error = new Error(errorMessage);
    error.status = Number(response?.status || 0);
    error.networkFailure = response?.networkFailure === true;
    error.liteGateWaitMs = Number(response?.liteGateWaitMs || 0);
    error.liteBusy = response?.liteBusy === true;
    error.liteCooldownMs = Number(response?.liteCooldownMs || 0);
    throw error;
  }

  async function fetchTextDirect(url, signal, request = {}){
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

    const options = typeof request === "string" ? { cache: request } : (request || {});
    const method = String(options.method || "GET").toUpperCase();
    const headers = new Headers();
    if (options.accept) headers.set("Accept", String(options.accept));
    const extraHeaders = options.headers && typeof options.headers === "object" ? options.headers : {};
    Object.entries(extraHeaders).forEach(([name, value]) => {
      const key = String(name || "").toLowerCase();
      // 브라우저가 허용하는 AJAX 핵심 헤더만 사용한다.
      if (!["content-type", "x-requested-with", "accept", "accept-language"].includes(key)) return;
      headers.set(name, String(value));
    });

    const init = {
      method,
      signal,
      credentials: "include",
      cache: options.cache === "reload" ? "reload" : "default",
      redirect: "follow",
      headers
    };

    if (method === "POST") init.body = String(options.body || "");
    if (options.referrer) {
      try {
        const ref = new URL(String(options.referrer), location.href);
        // 같은 origin으로 referrer를 맞춰야 디시 댓글 AJAX가 실제 페이지 요청처럼 처리된다.
        if (ref.origin === location.origin) init.referrer = ref.href;
      } catch (_) {}
    }

    const fetchStartedAt = previewNow();
    const response = await fetch(url, init);
    const text = await response.text();
    addPreviewPhase("fetchMs", fetchStartedAt);

    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = Number(response.status || 0);
      throw error;
    }

    return {
      text,
      finalUrl: response.url || url,
      status: response.status || 200
    };
  }

  function textValueBySelector(doc, selectors){
    for (const selector of selectors) {
      const node = doc.querySelector(selector);
      const value = node?.value || node?.getAttribute?.("value") || node?.textContent;
      if (String(value || "").trim()) return String(value).trim();
    }
    return "";
  }

  function securityTokenFromHtml(doc){
    const direct = textValueBySelector(doc, ["#e_s_n_o", "input[name='e_s_n_o']"]);
    if (direct) return direct;

    const html = doc?.documentElement?.innerHTML || doc?.body?.innerHTML || "";
    const patterns = [
      /["']e_s_n_o["']\s*[:=]\s*["']([^"']+)["']/i,
      /e_s_n_o\s*[:=]\s*["']([^"']+)["']/i,
      /name=["']e_s_n_o["'][^>]*value=["']([^"']+)["']/i,
      /id=["']e_s_n_o["'][^>]*value=["']([^"']+)["']/i,
      /value=["']([^"']+)["'][^>]*(?:name|id)=["']e_s_n_o["']/i
    ];

    for (const pattern of patterns) {
      const found = html.match(pattern);
      if (found?.[1]) return found[1].trim();
    }

    return "";
  }

  function previewGallTypeCode(galleryType){
    if (galleryType === "minor") return "M";
    if (galleryType === "mini") return "MI";
    if (galleryType === "person") return "PR";
    return "G";
  }

  function previewCommentSortFromHtml(doc){
    const checked = doc?.querySelector?.('.comment_sort input[type="radio"]:checked')?.value;
    if (String(checked || "").trim()) return String(checked).trim();
    const sortType = doc?.querySelector?.('.comment_wrap')?.dataset?.sortType;
    if (String(sortType || "").trim()) return String(sortType).trim() === "I" ? "D" : String(sortType).trim();
    return "D";
  }

  function previewRequestInfo(originalUrl, doc){
    let parsed = null;
    try { parsed = new URL(originalUrl, location.href); } catch (_) {}

    // 미리보기 대상 문서의 값만 사용한다. 현재 열려 있는 디시 원문(document)의
    // 댓글 토큰/게시물 번호를 빌려 쓰면 서로 다른 글의 요청이 섞일 수 있고,
    // 원문 페이지의 댓글 동작과 미리보기 요청이 같은 세션에서 불필요하게 얽힌다.
    const id = parsed?.searchParams.get("id")
      || textValueBySelector(doc, ["input[name='id']", "#id", "input[name='gallery_id']"]);
    const no = parsed?.searchParams.get("no")
      || textValueBySelector(doc, ["#no", "input[name='no']", "input[name='article_no']"]);
    const securityToken = securityTokenFromHtml(doc);
    const cmtId = textValueBySelector(doc, ["#cmt_id", "input[name='cmt_id']"]) || id;
    const cmtNo = textValueBySelector(doc, ["#cmt_no", "input[name='cmt_no']"]) || no;
    const galleryType = previewGalleryTypeFromUrl(originalUrl);
    const boardType = textValueBySelector(doc, ["#board_type", "input[name='board_type']"]);
    const gallType = textValueBySelector(doc, ["#_GALLTYPE_", "input[name='_GALLTYPE_']"])
      || previewGallTypeCode(galleryType);
    const secretArticleKey = textValueBySelector(doc, ["#secret_article_key", "input[name='secret_article_key']"]);
    const sort = previewCommentSortFromHtml(doc);

    return { id, no, cmtId, cmtNo, securityToken, galleryType, boardType, gallType, secretArticleKey, sort };
  }

  function parsePreviewCommentTotal(text){
    const value = String(text ?? "").trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)) return null;
    const number = Number(value.replaceAll(",", ""));
    return Number.isSafeInteger(number) ? number : null;
  }

  function previewCommentTitle(total){
    return Number.isSafeInteger(total) && total >= 0 ? `댓글 ${total.toLocaleString("ko-KR")}개` : "댓글";
  }

  function previewMobileCommentTotal(doc, originalUrl, fetchedUrl){
    const expected = toMobileUrl(originalUrl);
    const source = new URL(fetchedUrl);
    if (source.origin + source.pathname.replace(/\/$/, "") !== expected) return null;
    const gallery = doc.querySelector("input#id")?.value, no = doc.querySelector("input#no")?.value;
    if ((gallery && gallery !== galleryIdFrom(originalUrl)) || (no && no !== articleNumberFrom(originalUrl))) return null;
    const header = doc.querySelector('.ginfo2 .btn-commentgo[href="#comment_box"] .point-red');
    const box = doc.getElementById("comment_box");
    const badge = box?.querySelector(".all-comment-tit .tit .ct")?.textContent.trim().match(/^\[([^\]]+)\]$/);
    return parsePreviewCommentTotal(header?.textContent) ?? parsePreviewCommentTotal(badge?.[1])
      ?? parsePreviewCommentTotal(box?.querySelector("input#reple_totalCnt")?.value);
  }

  function previewNativeCommentTotal(doc, articleNo, gallId){
    const exact = /^\d+$/.test(String(articleNo)) ? doc.getElementById("comment_total_" + articleNo) : null;
    const count = parsePreviewCommentTotal(exact?.textContent);
    if (count > 0) return count;
    const form = doc.getElementById("_view_form_");
    const formGallery = form?.querySelector("input#id")?.value;
    if (form?.querySelector("input#no")?.value === articleNo && (!formGallery || formGallery === gallId)) {
      const initial = parsePreviewCommentTotal(form.querySelector("input#comment_cnt")?.value);
      if (initial !== null) return initial;
    }
    if (exact) return count;
    for (const header of doc.querySelectorAll(".comment_count")) {
      const owner = header.closest(".comment_wrap,#comment_wrap,[id^='comment_wrap_'],.all-comment,#all-comment");
      if (!owner) continue;
      const ownerNo = owner.getAttribute("data-article-no") || owner.id.match(/^comment_wrap_(\d+)$/)?.[1];
      if (ownerNo && String(articleNo) !== ownerNo) continue;
      if ([...header.querySelectorAll('[id^="comment_total_"]')].some(node => node.id !== "comment_total_" + articleNo)) continue;
      const total = header.textContent.match(/전체\s*댓글\s*([\d,]+)\s*개/);
      if (total) return parsePreviewCommentTotal(total[1]);
    }
    return null;
  }

  function commentCountFromText(doc, root){
    const sample = [
      asText(doc, ".gallview_head,.view_head"),
      asText(root, ".gallview_head,.view_head"),
      doc.body?.innerText || doc.body?.textContent || ""
    ].join(" ").replace(/\s+/g, " ");
    const found = sample.match(/댓글\s*([-+]?\d[\d,]*)/);
    return found?.[1] ? Number(found[1].replace(/,/g, "")) : 0;
  }

  function parseLooseJson(text){
    const raw = String(text || "").trim();
    if (!raw) return null;
    const direct = (() => { try { return JSON.parse(raw); } catch (_) { return null; } })();
    if (direct) return direct;
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try { return JSON.parse(raw.slice(start, end + 1)); } catch (_) { return null; }
  }

  function looksLikeHtml(value){
    return /<\s*(li|div|span|p|img|video|em|strong|a)\b/i.test(String(value || ""));
  }

  function commentHtmlFragments(value, depth = 0){
    if (depth > 5 || value == null) return [];
    if (typeof value === "string") return looksLikeHtml(value) ? [value] : [];
    if (Array.isArray(value)) return value.flatMap((item) => commentHtmlFragments(item, depth + 1));
    if (typeof value !== "object") return [];

    const priority = ["comments", "comment", "list", "comment_list", "html", "content", "data", "result"];
    const out = [];
    priority.forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(value, key)) out.push(...commentHtmlFragments(value[key], depth + 1));
    });
    Object.keys(value).forEach((key) => {
      if (!priority.includes(key)) out.push(...commentHtmlFragments(value[key], depth + 1));
    });
    return out;
  }

  function recordText(record, keys){
    for (const key of keys) {
      const value = record?.[key];
      if (value == null) continue;
      const text = String(value).trim();
      if (text) return text;
    }
    return "";
  }

  function collectCommentRecords(value, depth = 0){
    if (depth > 6 || value == null) return [];
    if (Array.isArray(value)) return value.flatMap((item) => collectCommentRecords(item, depth + 1));
    if (typeof value !== "object") return [];

    const body = recordText(value, ["memo", "contents", "content", "comment", "comment_memo", "text", "body"]);
    const identitySources = [value, value.writer, value.author, value.user, value.member, value.user_data, value.userData]
      .filter((source) => source && typeof source === "object");
    const hasIdentity = identitySources.some((source) => recordText(source, ["name", "nick", "nickname", "user_name", "user_nick", "user_id", "uid", "ip", "reg_date", "date_time"]))
      || [value.writer, value.author, value.user].some((source) => typeof source === "string" && source.trim());
    if (body && hasIdentity) return [value];

    const priority = ["comments", "comment", "list", "comment_list", "data", "result"];
    const out = [];
    priority.forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(value, key)) out.push(...collectCommentRecords(value[key], depth + 1));
    });
    Object.keys(value).forEach((key) => {
      if (!priority.includes(key)) out.push(...collectCommentRecords(value[key], depth + 1));
    });
    return out;
  }

  function commentRecordBody(record, baseUrl){
    const raw = recordText(record, ["memo", "contents", "content", "comment", "comment_memo", "text", "body"]);
    if (!raw) return "";
    if (!looksLikeHtml(raw)) return escapeText(decodePreviewEntities(raw)).replace(/\n/g, "<br>");

    const doc = new DOMParser().parseFromString(`<div>${raw}</div>`, "text/html");
    normalizeDcMedia(doc, baseUrl);
    return htmlFromElement(doc.body.firstElementChild || doc.body, baseUrl);
  }

  function commentRecordLooksAutomated(record, meta = {}){
    if (doryIdentityMatches(meta)) return true;

    const enabledFlag = [
      "dory", "is_dory", "isDory", "issuefeed", "issue_feed", "is_issuefeed", "isIssuefeed", "is_bot", "isBot"
    ].some((key) => /^(?:1|y|yes|true)$/i.test(String(record?.[key] ?? "").trim()));
    if (enabledFlag) return true;

    const marker = [
      "type", "comment_type", "commentType", "kind", "writer_type", "writerType", "nicktype", "nick_type",
      "class", "className", "css_class", "template", "source", "provider"
    ].map((key) => record?.[key]).filter((value) => value != null).join(" ");
    if (doryMarkerMatches(marker)) return true;

    const rawBody = recordText(record, ["memo", "contents", "content", "comment", "comment_memo", "text", "body"]);
    return /<[^>]+(?:dory|issue[_-]?feed|cmtboy)/i.test(rawBody);
  }

  function serializeCommentRecord(record,baseUrl){
    const body = commentRecordBody(record, baseUrl);
    const plain = htmlToPlain(body);
    if (!plain && !/<(?:img|video)\b/i.test(body)) return "";
    const meta = commentMetaFromRecord(record);
    const nick = meta.nick || "익명";
    const date = recordText(record, ["reg_date", "date_time", "date", "time"]);
    const replyClass = String(record.depth || record.c_depth || record.reply || "") !== "0" && String(record.depth || record.c_depth || record.reply || "") !== "" ? " reply" : "";
    const deletedClass = /삭제|차단|운영자/.test(plain) || /Y/i.test(String(record.del_yn || record.is_delete || "")) ? " deleted" : "";
    const doryClass = commentRecordLooksAutomated(record, { ...meta, nick }) ? " dory" : "";
    const packageAttr = previewDcconPackageAttr(previewDcconPackageIdxFromRecord(record));
    const threadAttr = previewNativeThreadAttributes(record);
    return `<div class="dcbpv-comment-item${replyClass}${deletedClass}${doryClass}" data-dcbpv-comment="1" data-nick="${escapeText(nick)}" data-uid="${escapeText(meta.uid)}" data-ip="${escapeText(meta.ip)}"${packageAttr}${threadAttr}>${previewCommentMetaHTML({nick, uid:meta.uid, ip:meta.ip}, date)}<div class="dcbpv-comment-body">${body}</div></div>`;
  }

  function commentRecordsToHtml(records,baseUrl){
    const rows = records.map(record=>serializeCommentRecord(record,baseUrl)).filter(Boolean);
    return rows.length ? serializeCommentRows(rows) : "";
  }

  async function yieldComments(signal){
    signal?.throwIfAborted();
    if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
    else await waitMs(0,signal);
    signal?.throwIfAborted();
  }

  async function serializeLargeThread(items,serialize,baseUrl,signal){
    const rows = [];
    for (let i=0;i<items.length;i++){
      if (i && i%50===0) await yieldComments(signal);
      const row=serialize(items[i],baseUrl);
      if (row) rows.push(row);
    }
    return rows.length ? serializeCommentRows(rows) : "";
  }

  async function commentDataToHtml(payload, baseUrl, signal){
    if (!payload) return "";

    const records = collectCommentRecords(payload);
    if (records.length>200) return serializeLargeThread(records,serializeCommentRecord,baseUrl,signal);
    if (records.length) return commentRecordsToHtml(records, baseUrl);

    const fragments = commentHtmlFragments(payload);
    if (!fragments.length) return "";
    const doc = new DOMParser().parseFromString(`<div id="dcbpv-comment-source">${fragments.join("\n")}</div>`, "text/html");
    normalizeDcMedia(doc, baseUrl);
    return buildCommentsHTML(doc, doc, baseUrl);
  }

  async function commentResponseToHtml(text, baseUrl, payload, signal){
    const fromJson = await commentDataToHtml(payload, baseUrl,signal);
    signal?.throwIfAborted();
    if (fromJson) return fromJson;

    const raw = String(text || "").trim();
    if (!looksLikeHtml(raw)) return "";

    const doc = new DOMParser().parseFromString(`<div id="dcbpv-comment-raw">${raw}</div>`, "text/html");
    normalizeDcMedia(doc, baseUrl);
    return buildCommentsHTML(doc, doc, baseUrl);
  }

  function commentEndpointCandidates(articleUrl){
    let protocol = "https:";
    try {
      const u = new URL(articleUrl, location.href);
      protocol = /^https?:$/.test(u.protocol) ? u.protocol : "https:";
    } catch (_) {}

    // 현재 PC 댓글 AJAX는 메인/마이너/미니/인물 모두 공통 /board/comment/를 사용하고,
    // 갤러리 종류는 _GALLTYPE_ / board_type 파라미터로 구분한다.
    return [
      `${protocol}//gall.dcinside.com/board/comment/`,
      `${protocol}//gall.dcinside.com/board/comment`
    ];
  }

  function commentRequestBodies(info){
    const base = {
      id: info.id,
      no: info.no,
      cmt_id: info.cmtId || info.id,
      cmt_no: info.cmtNo || info.no,
      focus_cno: "",
      focus_pno: "",
      e_s_n_o: info.securityToken || "",
      comment_page: "1",
      sort: info.sort || "D",
      prevCnt: "",
      board_type: info.boardType || "",
      _GALLTYPE_: info.gallType || previewGallTypeCode(info.galleryType),
      secret_article_key: info.secretArticleKey || ""
    };

    // 현재 문서에서 읽은 정렬값을 우선 사용하고, 서버 응답이 비어 있는 경우에만
    // 반대 정렬값을 한 번 더 시도한다. 갤러리 타입 파라미터는 절대 제거하지 않는다.
    const variants = [base];
    const altSort = base.sort === "N" ? "D" : "N";
    variants.push({ ...base, sort: altSort });

    const bodies = [];
    const seen = new Set();
    for (const params of variants) {
      const body = new URLSearchParams(params).toString();
      if (seen.has(body)) continue;
      seen.add(body);
      bodies.push(body);
    }
    return bodies;
  }

  function commentDebugSummaryItem(entry){
    if (!entry) return "";
    const status = entry.status ? `HTTP ${entry.status}` : (entry.error ? "ERR" : "OK");
    const endpoint = String(entry.endpoint || "").replace(/^https?:\/\/gall\.dcinside\.com/i, "");
    return `${entry.method || "POST"} ${endpoint} → ${status}${entry.length != null ? ` / ${entry.length}자` : ""}${entry.snippet ? ` / ${entry.snippet}` : ""}`;
  }

  function actualCommentItemCountFromHtml(html){
    if (!html) return 0;
    const indexed = commentRowIndexes.get(html);
    if (indexed) return indexed.offsets.length - 1;
    try {
      const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
      return doc.querySelectorAll(".dcbpv-comment-item,[data-dcbpv-comment='1']").length;
    } catch (_) {
      return 0;
    }
  }

  function expectedCommentCountFromData(data){
    if (Number.isSafeInteger(data?.commentTotal) && data.commentTotal >= 0) return data.commentTotal;
    if (data?.expectedComments > 0) return data.expectedComments;
    const sample = [data?.commentTitle || "", htmlToPlain(data?.articleHTML || "")].join(" ");
    const found = sample.match(/댓글\s*([-+]?\d[\d,]*)/);
    return found?.[1] ? Number(found[1].replace(/,/g, "")) : 0;
  }

  function waitMs(ms, signal){
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const cancel = () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      };
      const timer = setTimeout(() => { signal?.removeEventListener("abort", cancel); resolve(); }, ms);
      signal?.addEventListener("abort", cancel, { once: true });
    });
  }

  async function fetchPreviewViaRenderedFrame(articleUrl, signal, { requireYouTube = false } = {}){
    let frame = null;
    const started = Date.now();

    try {
      const parsed = new URL(articleUrl, location.href);
      if (parsed.origin !== location.origin) return null;

      frame = document.createElement("iframe");
      frame.src = parsed.href;
      frame.loading = "eager";
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.setAttribute("aria-hidden", "true");
      frame.setAttribute("data-dcbpv-article-frame", "1");
      Object.assign(frame.style, {
        position: "fixed",
        left: "-12000px",
        top: "-12000px",
        width: "980px",
        height: "1200px",
        opacity: "0.001",
        pointerEvents: "none",
        zIndex: "-1"
      });

      const loadPromise = new Promise((resolve) => {
        frame.addEventListener("load", resolve, { once: true });
      });

      (document.documentElement || document.body).appendChild(frame);

      await Promise.race([loadPromise, waitMs(3000, signal)]).catch((error) => {
        if (error?.name === "AbortError") throw error;
      });

      // 펌 카드는 원본 fetch HTML에는 없고 페이지 스크립트가 뒤늦게
      // #pum_container.cloned_card 로 생성하므로 렌더링된 DOM을 기다린다.
      const checkpoints = [0, 250, 650, 1200, 2000, 3200, 4800];
      let previousCheckpoint = 0;

      for (const checkpoint of checkpoints) {
        const delay = Math.max(0, checkpoint - previousCheckpoint);
        previousCheckpoint = checkpoint;
        if (delay) await waitMs(delay, signal);
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

        let doc = null;
        try {
          doc = frame.contentDocument || frame.contentWindow?.document;
        } catch (_) {
          return null;
        }
        if (!doc?.body) continue;

        const pumCard = doc.querySelector("#pum_container.cloned_card,#pum_container");
        const pumHasPayload = !!pumCard && Boolean(
          pumCard.textContent?.replace(/\s+/g, " ").trim()
          || pumCard.querySelector("img[src],video[src],iframe[src],.dcbpv-movie-wrap iframe[data-src]")
        );

        // 일반 동적 본문도 살리되, 펌 카드가 생성될 시간을 먼저 보장한다.
        const content = pumCard || findBestContent(doc, "desktop");
        if (!content) continue;
        if (!pumHasPayload && checkpoint < 1200) continue;

        const renderedHtml = doc.documentElement?.outerHTML || "";
        if (!renderedHtml) continue;

        const renderedData = parseDesktopFallback(renderedHtml, articleUrl, parsed.href);
        const hasRequiredYouTube = !requireYouTube
          || previewYouTubeIframePresent(renderedData.articleHTML, renderedData.fetchedUrl || renderedData.url);
        if (!isWeakPreviewData(renderedData) && hasRequiredYouTube) {
          renderedData.renderedFrame = true;
          renderedData.renderedFrameTookMs = Date.now() - started;
          return renderedData;
        }
      }

      return null;
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      return null;
    } finally {
      try { frame?.remove?.(); } catch (_) {}
    }
  }

  async function fetchCommentsViaRenderedFrame(articleUrl, signal){
    const type = previewGalleryTypeFromUrl(articleUrl);
    if (type !== "mini" && type !== "person") return { html: "", debug: [{ method: "IFRAME", endpoint: articleUrl, error: "iframe 대상 아님" }] };

    const debug = [];
    let frame = null;
    const started = Date.now();

    try {
      const parsed = new URL(articleUrl, location.href);
      if (parsed.origin !== location.origin) {
        return { html: "", debug: [{ method: "IFRAME", endpoint: articleUrl, error: "origin 다름" }] };
      }

      frame = document.createElement("iframe");
      frame.src = parsed.href;
      frame.loading = "eager";
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.setAttribute("aria-hidden", "true");
      frame.setAttribute("data-dcbpv-comment-frame", "1");
      Object.assign(frame.style, {
        position: "fixed",
        left: "-12000px",
        top: "-12000px",
        width: "980px",
        height: "1200px",
        opacity: "0.001",
        pointerEvents: "none",
        zIndex: "-1"
      });

      const loadPromise = new Promise((resolve) => {
        frame.addEventListener("load", resolve, { once: true });
      });

      (document.documentElement || document.body).appendChild(frame);

      await Promise.race([loadPromise, waitMs(2600, signal)]).catch((error) => {
        if (error?.name === "AbortError") throw error;
      });

      const deadlines = [0, 350, 800, 1400, 2300, 3400, 4800];
      let lastText = "";
      let previousDeadline = 0;

      for (const deadline of deadlines) {
        const delay = Math.max(0, deadline - previousDeadline);
        previousDeadline = deadline;
        if (delay) await waitMs(delay, signal);
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

        let doc = null;
        try {
          doc = frame.contentDocument || frame.contentWindow?.document;
        } catch (accessError) {
          debug.push({ method: "IFRAME", endpoint: articleUrl, error: accessError?.message || String(accessError) });
          break;
        }
        if (!doc?.body) continue;

        normalizeDcMedia(doc, articleUrl);
        const content = findBestContent(doc, "desktop");
        const root = content ? findArticleRoot(content, doc) : doc;
        const html = buildCommentsHTML(doc, root, articleUrl) || buildCommentsHTML(doc, doc, articleUrl);
        const count = actualCommentItemCountFromHtml(html);
        lastText = (doc.body.innerText || doc.body.textContent || "").replace(/\s+/g, " ").slice(0, 240);

        if (count) {
          const item = {
            method: "IFRAME",
            endpoint: parsed.href,
            via: "rendered-frame",
            status: 200,
            length: html.length,
            tookMs: Date.now() - started,
            snippet: `렌더링 iframe 댓글 ${count}개 추출 성공`
          };
          debug.push(item);
          previewCommentLog(articleUrl, "success", item);
          return { html, debug };
        }
      }

      const item = {
        method: "IFRAME",
        endpoint: parsed.href,
        via: "rendered-frame",
        status: 200,
        length: 0,
        tookMs: Date.now() - started,
        snippet: lastText ? `iframe 댓글 DOM 없음 / ${lastText}` : "iframe 댓글 DOM 없음"
      };
      debug.push(item);
      previewCommentLog(articleUrl, "miss", item);
      return { html: "", debug };
    } catch (error) {
      const item = { method: "IFRAME", endpoint: articleUrl, error: error?.message || String(error), tookMs: Date.now() - started };
      debug.push(item);
      previewCommentLog(articleUrl, "error", item);
      return { html: "", debug };
    } finally {
      try { frame?.remove?.(); } catch (_) {}
    }
  }

  async function fetchCommentsFromEndpoint(articleUrl, articleDoc, signal, cacheMode, options = {}){
    const info = options.info || previewRequestInfo(articleUrl, articleDoc);
    if (!info.id || !info.no) return { html: "", debug: [{ error: "id/no 없음", info }] };

    const endpoints = commentEndpointCandidates(articleUrl);
    const bodies = commentRequestBodies(info);
    const debug = [];
    let lastError = null;
    let reportedTotal = null;

    previewCommentLog(articleUrl, "start", {
      galleryType: info.galleryType,
      id: info.id,
      no: info.no,
      hasToken: !!info.securityToken,
      endpoints,
      bodyCount: bodies.length
    });

    const tryRequest = async (method, endpoint, body) => {
      const requestUrl = method === "GET" ? `${endpoint}${endpoint.includes("?") ? "&" : "?"}${body}` : endpoint;
      const started = Date.now();
      const requestOptions = {
        cache: cacheMode,
        method,
        body: method === "POST" ? body : "",
        referrer: articleUrl,
        accept: "application/json,text/javascript,text/html,*/*;q=0.8",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest",
          "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7"
        }
      };

      const useDirectFirst = info.galleryType === "mini" || info.galleryType === "person";
      let response;
      let fetchVia = useDirectFirst ? "direct" : "background";

      try {
        response = useDirectFirst
          ? await fetchTextDirect(requestUrl, signal, requestOptions)
          : await fetchText(requestUrl, signal, requestOptions);
      } catch (firstError) {
        if (options.single || signal?.aborted || firstError?.name === 'AbortError' || ARTICLE_READ_NOTICES.has(Number(firstError?.status))) throw firstError;
        // 미니/인물 댓글은 background service worker fetch가 페이지 내부 AJAX와 다르게 보일 수 있다.
        // direct가 실패하면 기존 background 브릿지로, background가 실패하면 direct로 교차 fallback한다.
        try {
          fetchVia = useDirectFirst ? "background-after-direct" : "direct-after-background";
          response = useDirectFirst
            ? await fetchText(requestUrl, signal, requestOptions)
            : await fetchTextDirect(requestUrl, signal, requestOptions);
        } catch (secondError) {
          secondError.message = `${secondError.message || secondError} / first:${firstError?.message || firstError}`;
          throw secondError;
        }
      }

      const payload = parseLooseJson(response.text);
      const html = await commentResponseToHtml(response.text, response.finalUrl || endpoint, payload,signal);
      const total = parsePreviewCommentTotal(payload?.total_cnt);
      if (total !== null) reportedTotal = total;
      const item = {
        method,
        endpoint,
        via: fetchVia,
        status: response.status,
        length: String(response.text || "").length,
        tookMs: Date.now() - started,
        body: safeCommentBodyForLog(body),
        snippet: html ? "댓글 HTML 추출 성공" : responseSnippet(response.text)
      };
      debug.push(item);
      previewCommentLog(articleUrl, html ? "success" : "miss", item);
      return { html, total, debug };
    };

    if (options.single) return tryRequest("POST", endpoints[0], bodies[0]);
    let postAttempts = 0;
    postLoop:
    for (const endpoint of endpoints) {
      for (const body of bodies) {
        if (postAttempts >= PREVIEW_COMMENT_MAX_POST_ATTEMPTS) break postLoop;
        postAttempts += 1;
        try {
          const result = await tryRequest("POST", endpoint, body);
          if (result.html || result.total === 0) return result;
        } catch (error) {
          if (signal?.aborted || error?.name === 'AbortError') throw error;
          lastError = error;
          const item = { method: "POST", endpoint, status: Number(error?.status || 0), error: error?.message || String(error), body: safeCommentBodyForLog(body) };
          debug.push(item);
          previewCommentLog(articleUrl, "error", item);
          // 서버가 제한 신호를 보냈다면 미리보기 재시도를 즉시 중단한다.
          // 원래 디시 페이지의 댓글 요청이 회복할 여지를 남기는 것이 우선이다.
          if (ARTICLE_READ_NOTICES.has(Number(error?.status || 0))) {
            error.commentDebug = debug;
            throw error;
          }
        }
      }
    }

    // 일부 응답은 GET query에서만 fragment를 주므로 아주 소수만 fallback한다.
    // POST/GET 조합을 광범위하게 순회하면 미리보기 한 번으로 요청이 수십 번 발생할 수 있다.
    let getAttempts = 0;
    getLoop:
    for (const endpoint of endpoints.slice(0, 1)) {
      for (const body of bodies) {
        if (getAttempts >= PREVIEW_COMMENT_MAX_GET_ATTEMPTS) break getLoop;
        getAttempts += 1;
        try {
          const result = await tryRequest("GET", endpoint, body);
          if (result.html || result.total === 0) return result;
        } catch (error) {
          if (signal?.aborted || error?.name === 'AbortError') throw error;
          lastError = error;
          const item = { method: "GET", endpoint, status: Number(error?.status || 0), error: error?.message || String(error), body: safeCommentBodyForLog(body) };
          debug.push(item);
          previewCommentLog(articleUrl, "error", item);
          if (ARTICLE_READ_NOTICES.has(Number(error?.status || 0))) {
            error.commentDebug = debug;
            throw error;
          }
        }
      }
    }

    if (lastError && reportedTotal === null) {
      lastError.commentDebug = debug;
      throw lastError;
    }
    return { html: "", total: reportedTotal, debug };
  }

  function waitForCommentViewport(signal) {
    const section = document.querySelector(`#${OVERLAY_ID} .dcbpv-comments`);
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
      const cleanup = () => {
        observer?.disconnect();
        document.removeEventListener("visibilitychange", observe);
        signal.removeEventListener("abort", cancel);
      };
      const cancel = () => { cleanup(); reject(new DOMException("Aborted", "AbortError")); };
      const ready = () => { cleanup(); resolve(); };
      const observer = section && typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
        if (!document.hidden && entries.some(entry => entry.isIntersecting)) ready();
      }, { root: section.closest(".dcbpv-scroll"), rootMargin: "200px 0px" }) : null;
      const observe = () => {
        if (document.hidden) observer?.disconnect();
        else if (observer) observer.observe(section);
        else ready();
      };
      signal.addEventListener("abort", cancel, { once: true });
      document.addEventListener("visibilitychange", observe);
      observe();
    });
  }

  // Closing or switching posts cancels the whole read. Hiding the tab only
  // interrupts the current comment attempt, leaving the article in place.
  async function readVisibleComments(signal, read){
    const phase = { signal, attempt: null };
    pendingComments = phase;
    const cancel = () => phase.attempt?.abort();
    signal.addEventListener("abort", cancel, { once: true });
    try {
      for (;;) {
        await waitForCommentViewport(signal);
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (document.hidden) continue;
        phase.attempt = new AbortController();
        try {
          return await read(phase.attempt.signal);
        } catch (error) {
          if (signal.aborted || !phase.attempt.signal.aborted || error?.name !== "AbortError") throw error;
        }
      }
    } finally {
      signal.removeEventListener("abort", cancel);
      if (pendingComments === phase) pendingComments = null;
    }
  }

  async function loadPreview(url, { force = false, onArticleReady = null } = {}){
    const cached = !force ? readPreviewCache(url) : null;
    if (cached && !cached.commentsPending) return cached;

    if (activeAbort) activeAbort.abort();
    activeAbort = new AbortController();
    const signal = activeAbort.signal;
    const cacheMode = force ? "reload" : "default";
    // Reopening an article that was closed before its comments were requested
    // restores the compact article immediately. Read sources only on demand.
    if (cached?.commentsPending && onArticleReady) {
      onArticleReady(cached, { commentsPending: true });
      return readVisibleComments(signal, async attempt => {
        const {data, mobileTotal} = await fetchPreviewArticle(url, attempt, cacheMode, true);
        return finishPreviewComments(data, url, mobileTotal, cacheMode, attempt);
      });
    }

    const {data, mobileTotal} = await fetchPreviewArticle(url, signal, cacheMode, !!onArticleReady);
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const finish = attempt => finishPreviewComments(data, url, mobileTotal, cacheMode, attempt);
    if (!onArticleReady || !data || (!data.prepareComments && (data.commentsHTML || mobileTotal === 0)) || isWeakPreviewData(data)) {
      return finish(signal);
    }
    // The live object stays stable for reading controls and pending filter
    // passes. Only the compact copy may outlive a cancelled request.
    data.commentsPending = true;
    const snapshot = { ...data };
    delete snapshot.prepareComments;
    writePreviewCache(url, snapshot);
    onArticleReady(data, { commentsPending: true });
    return readVisibleComments(signal, finish);
  }

  async function fetchPreviewArticle(url, signal, cacheMode, deferComments){
    const mobileUrl = toMobileUrl(url);
    let data = null;
    let mobileError = null;
    let mobileTotal = null;

    if (mobileUrl) {
      try {
        const mobileResponse = await fetchText(mobileUrl, signal, cacheMode);
        const finalMobileUrl = mobileResponse.finalUrl || mobileUrl;
        const finalHost = (() => {
          try { return new URL(finalMobileUrl).hostname; }
          catch (_) { return ""; }
        })();

        if (finalHost && finalHost !== "m.dcinside.com") {
          data = parsePreviewDocument(mobileResponse.text, url, finalMobileUrl, "desktop", deferComments);
        } else {
          data = parsePreviewDocument(mobileResponse.text, url, finalMobileUrl, "mobile", deferComments);
          mobileTotal = data.commentTotal;
        }
      } catch (error) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (ARTICLE_READ_NOTICES.has(error.status)) throw error;
        mobileError = error;
      }
    }

    // 댓글은 본문 렌더링 이후 별도의 AJAX 단계에서 가져온다.
    // commentsHTML이 비었다는 이유만으로 데스크톱 본문을 한 번 더 기다리면
    // 정상적인 모바일 본문도 표시가 늦어지므로, 본문 품질/작성자 정보가 부족할 때만 fallback한다.
    // A YouTube marker in otherwise usable mobile data is not a reason to
    // fetch the desktop article. The mobile source remains authoritative;
    // the bounded rendered-frame fallback below is reserved for embeds that
    // genuinely require browser-created player DOM.
    if (!data || isWeakPreviewData(data) || !data.writerHTML) {
      try {
        const desktopResponse = await fetchText(url, signal, cacheMode);
        const desktopData = parsePreviewDocument(desktopResponse.text, url, desktopResponse.finalUrl || url, "desktop", deferComments);
        data = data ? mergePreviewData(data, desktopData) : desktopData;
      } catch (desktopError) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (ARTICLE_READ_NOTICES.has(desktopError.status)) throw desktopError;
        if (!data) throw desktopError;
        if (mobileError) data.mobileError = mobileError.message || String(mobileError);
      }
    }

    let renderedFrameAttempted = false;
    if (!data || isWeakPreviewData(data)) {
      renderedFrameAttempted = true;
      const renderedData = await fetchPreviewViaRenderedFrame(url, signal);
      if (renderedData) {
        // 렌더링된 본문을 우선하고, 기존 fetch에서 얻은 댓글/통계만 보충한다.
        data = data ? mergePreviewData(renderedData, data) : renderedData;
      }
    }

    // Mobile/desktop HTML can contain a valid article while omitting the
    // dynamically-created YouTube iframe. Only marked pages take this bounded
    // rendered-frame fallback; ordinary previews keep the fast path.
    if (!renderedFrameAttempted && data && previewMayContainDynamicYouTube(data)
      && !previewYouTubeIframePresent(data.articleHTML, data.fetchedUrl || data.url)) {
      const renderedData = await fetchPreviewViaRenderedFrame(url, signal, { requireYouTube: true });
      if (renderedData && previewYouTubeIframePresent(renderedData.articleHTML, renderedData.fetchedUrl || renderedData.url)) {
        data = mergePreviewData(renderedData, data);
      }
    }

    // A body/media fallback can replace the article, including its placeholder PC total.
    if (mobileTotal !== null) {
      data.commentTotal = mobileTotal;
      data.commentTitle = previewCommentTitle(mobileTotal);
    }

    return {data, mobileTotal};
  }

  async function finishPreviewComments(data, url, mobileTotal, cacheMode, signal){
    if (data?.prepareComments) {
      data.commentsHTML = await data.prepareComments(signal);
      delete data.prepareComments;
    }
    const needsComments = mobileTotal !== 0 && actualCommentItemCountFromHtml(data?.commentsHTML) === 0;

    try {
      const galleryType = previewGalleryTypeFromUrl(url);
      const needsRenderedFrame = needsComments && (galleryType === "mini" || galleryType === "person") && expectedCommentCountFromData(data) > 0;

      // 처음부터 댓글이 포함됐거나 0개인 글도 이후에는 댓글만 요청할 수 있어야 한다.
      const commentSourceHtml = data.desktopRawHtml || data.rawHtml || "";
      const articleDoc = new DOMParser().parseFromString(commentSourceHtml, "text/html");
      const info = previewRequestInfo(url, articleDoc);
      commentReads.set(data, {info, expires:Date.now()+CACHE_TTL});

      // 미리보기 자체의 AJAX를 먼저 사용한다. 숨겨진 실제 디시 페이지를 띄우면
      // 그 페이지의 스크립트가 본문/댓글 요청을 추가로 발생시켜 같은 세션의
      // 원래 디시 사용 경험까지 서버 제한의 영향을 받을 수 있다.
      if (needsComments) {
        const endpointResult = await fetchCommentsFromEndpoint(url, articleDoc, signal, cacheMode, {info});
        if (endpointResult?.debug) data.commentDebug = [...(data.commentDebug || []), ...endpointResult.debug];
        if (mobileTotal === null && Number.isSafeInteger(endpointResult?.total)) {
          data.commentTotal = endpointResult.total;
          data.commentTitle = previewCommentTitle(data.commentTotal);
        }
        if (endpointResult?.html) {
          data.commentsHTML = endpointResult.html;
        }
      }

      // 미니/인물갤에서 AJAX 방식으로 댓글을 얻지 못한 경우에만 마지막 수단으로
      // 렌더링 iframe을 사용한다. 일반적인 미리보기에서는 네이티브 페이지 실행을 피한다.
      if (needsRenderedFrame && (!data?.commentsHTML || actualCommentItemCountFromHtml(data.commentsHTML) === 0)) {
        const frameResult = await fetchCommentsViaRenderedFrame(url, signal);
        if (frameResult?.debug?.length) data.commentDebug = [...(data.commentDebug || []), ...frameResult.debug];
        if (frameResult?.html) {
          data.commentsHTML = frameResult.html;
        }
      }
    } catch (commentError) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      data.commentError = commentError?.message || String(commentError);
      data.commentStatus = Number(commentError?.status || 0);
      if (commentError?.commentDebug) data.commentDebug = [...(data.commentDebug || []), ...commentError.commentDebug];
    }

    const weakArticle = isWeakPreviewData(data);
    if (weakArticle && !data.commentsHTML) {
      throw new Error("본문/댓글 영역을 정확히 찾지 못했습니다. 디시 페이지 구조가 바뀌었거나 접근이 제한된 글일 수 있습니다.");
    }

    if (weakArticle && data.commentsHTML) {
      data.articleUnavailable = true;
      data.articleHTML = data.articleHTML || `<div class="dcbpv-empty">본문 영역을 표시할 수 없습니다.</div>`;
    }

    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    delete data.commentsPending;
    writePreviewCache(url, data);
    return data;
  }

  const previewImageSelector = '.dcbpv-article img, .dcbpv-comment-body img';

  function previewArticlePhoto(img){
    const src = img.getAttribute("src") || (img.tagName === "VIDEO" ? img.querySelector("source[src]")?.getAttribute("src") : "") || "";
    if (!src || img.dataset.dcbpvPhotoIcon === "1" ||
        img.closest(".dcbpv-dccon,.gall_writer,.ub-writer,.nickname,.dcbpv-writer,.dcbpv-comment-body,.dcbpv-comment-item,.dcbpv-movie-wrap,.dcbpv-youtube-wrap,.dcbpv-poll-wrap,.video_thumb,.movie_thumb,.video-thumbnail,.movie_thumbnail") ||
        img.tagName === "IMG" && img.closest("video")) return false;
    if (/(?:dccon\.php|(?:^|[\s_-])(?:dccon|emoji|emoticon|avatar|nickicon|icon|badge)(?:$|[\s_-]))/i.test(
      `${img.className} ${src}`)) return false;
    if (/(?:ytimg\.com|img\.youtube\.com)\/|\/(?:icons?|emoji|emoticons?|avatars?)\//i.test(src)) return false;
    return !(img.complete && img.naturalWidth > 0 && img.naturalHeight > 0 && Math.max(img.naturalWidth,img.naturalHeight) <= 48);
  }

  function releasePreviewVideo(video){
    const state = activePreviewVideos.get(video);
    if (state) {
      previewVideoObserver?.unobserve(video);
      activePreviewVideos.delete(video);
      state.abort?.abort();
    }
    video.pause();
    // Do not retain the decoder or a pending media request after replacement.
    video.dataset.dcbpvVideoReleased = "1";
    video.removeAttribute("src");
    video.querySelectorAll("source[src]").forEach(source => source.removeAttribute("src"));
    video.load();
  }

  function disposePreviewVideos(){
    for (const video of activePreviewVideos.keys()) releasePreviewVideo(video);
    previewVideoObserver?.disconnect();
    previewVideoObserver = null;
  }

  function previewVideoMayPlay(state){
    return state.video.isConnected && !document.hidden && (state.visible || document.fullscreenElement === state.video || document.pictureInPictureElement === state.video) &&
      !state.video.closest("[data-dcbpv-filter-pending],.dcbpv-filter-hidden,[data-dcb-hidden='1']");
  }

  function pausePreviewVideo(state){
    if (state.video.paused) return;
    state.policyPause = true;
    state.video.pause();
  }

  function updatePreviewVideoPlayback(state){
    const video = state.video;
    if (!video.isConnected) { releasePreviewVideo(video); return; }
    if (!previewVideoMayPlay(state)) { pausePreviewVideo(state); return; }
    if (state.manualPause || state.blocked || state.pending || video.ended || !video.paused || video.error) return;
    requestPreviewVideoPlay(state);
  }

  function requestPreviewVideoPlay(state, retry = false){
    if (state.pending || !state.video.isConnected) return;
    const video = state.video;
    if (retry) { state.manualPause = false; state.blocked = false; if (video.error) video.load(); }
    state.pending = true;
    const failed = error => {
      if (!activePreviewVideos.has(video) || error?.name === "AbortError") return;
      state.blocked = true;
      state.showAssist?.(error?.name === "NotAllowedError" ? "자동재생이 제한되었습니다. 재생을 눌러 주세요." : "동영상을 재생하지 못했습니다.", !!video.error);
    };
    try {
      Promise.resolve(video.play()).catch(failed).finally(() => {
        state.pending = false;
        if (activePreviewVideos.get(video) !== state) return;
        if (!previewVideoMayPlay(state)) pausePreviewVideo(state);
      });
    } catch (error) { state.pending = false; failed(error); }
  }

  function observePreviewVideo(state){
    activePreviewVideos.set(state.video,state);
    if (typeof IntersectionObserver !== "function") {
      state.visible = true;
      return;
    }
    // The viewport respects both the full panel and Lite's clipping ancestors.
    // Even a small visible slice of a tall animation should keep moving.
    previewVideoObserver ||= new IntersectionObserver(entries => {
      for (const entry of entries) {
        const current = activePreviewVideos.get(entry.target);
        if (!current) continue;
        current.visible = entry.isIntersecting && (current.animated || entry.intersectionRatio >= .15);
        updatePreviewVideoPlayback(current);
      }
    },{threshold:[0,.15]});
    previewVideoObserver.observe(state.video);
  }

  function preparePreviewVideoControls(root,articleUrl,scopes = [root]){
    for (const scope of scopes) for (const video of scope.querySelectorAll("video")) {
      if (video.dataset.dcbpvVideoReleased === "1" || activePreviewVideos.has(video)) continue;
      if (!video.getAttribute("src") && !video.querySelector("source[src]")) continue;
      if (video.matches(".dcbpv-dccon,.dcbpv-animated-media")) {
        observePreviewVideo({video,animated:true,visible:false});
        continue;
      }
      const overlay = video.closest(`#${OVERLAY_ID}`);
      if (!overlay) continue;
      configureOrdinaryPreviewVideo(video);
      video.setAttribute("webkit-playsinline", "");
      let wrapper = video.parentElement;
      if (!wrapper?.matches(".dcbpv-video-player[data-dcb-owned='video-controls']")) {
        wrapper = document.createElement("div");
        wrapper.className = "dcbpv-video-player"; wrapper.dataset.dcbOwned = "video-controls";
        video.before(wrapper); wrapper.append(video);
      }
      video.id = `dcbpv-video-${++previewVideoId}`;
      const abort = new AbortController();
      const state = {video,wrapper,abort,visible:false,manualPause:false,blocked:false,pending:false,policyPause:false};
      const setState = value => { if (wrapper.dataset.videoState !== value) wrapper.dataset.videoState = value; };
      const hideAssist = () => { const assist = wrapper.querySelector(":scope > .dcbpv-video-assist"); if (assist) assist.hidden = true; };
      state.showAssist = (message, failed) => {
        setState("idle");
        let assist = wrapper.querySelector(":scope > .dcbpv-video-assist");
        if (!assist) {
          assist = document.createElement("div"); assist.className = "dcbpv-video-assist";
          const button = document.createElement("button"), status = document.createElement("span"), original = document.createElement("a");
          button.type = "button"; button.setAttribute("aria-controls",video.id);
          status.setAttribute("role","status"); original.textContent = "원문에서 보기";
          original.target = "_blank"; original.rel = "noopener noreferrer";
          const postLink = overlay.querySelector(".dcbpv-title a")?.href;
          if (postLink) original.href = postLink; else original.hidden = true;
          button.addEventListener("click", () => requestPreviewVideoPlay(state,true), {signal:abort.signal});
          assist.append(button,status,original); wrapper.append(assist);
        }
        assist.querySelector("button").textContent = failed ? "다시 시도" : "재생";
        assist.querySelector("[role=status]").textContent = message;
        assist.hidden = false;
      };
      const ratio = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          const value = String(video.videoWidth / video.videoHeight);
          if (wrapper.style.getPropertyValue("--dcbpv-video-ratio") !== value) wrapper.style.setProperty("--dcbpv-video-ratio",value);
        }
      };
      const on = (event, listener) => video.addEventListener(event,listener,{signal:abort.signal});
      on("loadedmetadata",() => { ratio(); updatePreviewVideoPlayback(state); }); on("resize",ratio);
      on("play",() => { state.manualPause = false; state.blocked = false; hideAssist(); if (!previewVideoMayPlay(state)) pausePreviewVideo(state); });
      on("playing",() => { hideAssist(); setState("idle"); });
      on("waiting",() => { if (!video.paused && previewVideoMayPlay(state)) setState("loading"); });
      on("canplay",() => { setState("idle"); });
      on("pause",() => { if (state.policyPause) state.policyPause = false; else if (!video.ended) state.manualPause = true; setState("idle"); });
      on("ended",() => { state.manualPause = true; setState("idle"); });
      on("error",() => { if (video.error && video.isConnected) { state.blocked = true; state.showAssist(`동영상을 재생하지 못했습니다 (오류 ${video.error.code}).`,true); } });
      observePreviewVideo(state); ratio();
      if (video.error) state.showAssist(`동영상을 재생하지 못했습니다 (오류 ${video.error.code}).`,true);
      else if (video.readyState < 1) setState("loading");
    }
    // Release replaced nodes and resume eligible media once per batch.
    for (const state of activePreviewVideos.values()) updatePreviewVideoPlayback(state);
  }

  function numberPreviewArticlePhotos(article){
    // Native markers sometimes wrap the image/link instead of being a sibling.
    // Drop their sprite but unwrap media, so a site's positioning cannot move a
    // second counter onto a photo or turn its wrapper into a numbered overlay.
    article.querySelectorAll(".num.img").forEach(marker => {
      if (marker.classList.contains("dcbpv-photo-number")) return;
      marker.querySelectorAll(".imgnum").forEach(number => {
        if (number.querySelector("img,video,picture,iframe,audio")) number.replaceWith(...number.childNodes);
        else number.remove();
      });
      if (marker.querySelector("img,video,picture,iframe,audio")) marker.replaceWith(...marker.childNodes);
      else marker.remove();
    });
    const owned = ".dcbpv-photo[data-dcb-owned='photo-number']";
    // Repair old/serialized nested wrappers before assigning a single owner to
    // each photo. A wrapper must contain only that media and its own badge.
    article.querySelectorAll(owned).forEach(wrapper => {
      const children = [...wrapper.children].filter(child => !child.classList.contains("dcbpv-photo-number"));
      if (children.length === 1 && children[0].matches("img,picture,video.dcbpv-animated-media")) return;
      wrapper.querySelectorAll(":scope > .dcbpv-photo-number").forEach(badge => badge.remove());
      wrapper.replaceWith(...wrapper.childNodes);
    });
    const photos = [], selected = new Set();
    for (const img of article.querySelectorAll("img,video.dcbpv-animated-media")) {
      const media = img.closest("picture") || img;
      if (!previewArticlePhoto(img) || selected.has(media)) continue;
      photos.push(img); selected.add(media);
    }
    article.querySelectorAll(owned).forEach(wrapper => {
      const media = wrapper.querySelector(":scope > img,:scope > picture,:scope > video.dcbpv-animated-media");
      if (photos.length >= 2 && media && selected.has(media)) return;
      wrapper.querySelectorAll(":scope > .dcbpv-photo-number").forEach(badge => badge.remove());
      wrapper.replaceWith(...wrapper.childNodes);
    });
    article.querySelectorAll(".dcbpv-photo-number").forEach(badge => {
      if (!badge.parentElement?.matches(owned)) badge.remove();
    });
    if (photos.length < 2) return;
    photos.forEach((img,index) => {
      const media = img.closest("picture") || img;
      let wrapper = media.parentElement;
      if (!wrapper?.matches(".dcbpv-photo[data-dcb-owned='photo-number']")) {
        wrapper = article.ownerDocument.createElement("span");
        wrapper.className = "dcbpv-photo"; wrapper.dataset.dcbOwned = "photo-number";
        media.before(wrapper); wrapper.append(media);
      }
      let badge = wrapper.querySelector(":scope > .dcbpv-photo-number");
      wrapper.querySelectorAll(":scope > .dcbpv-photo-number").forEach(other => {if (other !== badge) other.remove();});
      if (!badge) {
        badge = article.ownerDocument.createElement("span");
        badge.className = "dcbpv-photo-number"; badge.setAttribute("role","img");
        const number = article.ownerDocument.createElement("em"); number.setAttribute("aria-hidden","true");
        badge.append(number); wrapper.append(badge);
      }
      if (badge.className !== "dcbpv-photo-number") badge.className = "dcbpv-photo-number";
      const position = String(index + 1), label = `사진 ${position}/${photos.length}`;
      if (badge.getAttribute("aria-label") !== label) badge.setAttribute("aria-label",label);
      if (!badge.firstElementChild) {const number = article.ownerDocument.createElement("em");number.setAttribute("aria-hidden","true");badge.replaceChildren(number);}
      const number = badge.firstElementChild, className = "dcbpv-photo-index";
      if (number.className !== className) number.className = className;
      if (number.textContent !== position) number.textContent = position;
    });
  }

  function preparePreviewPhotoNumbers(root,baseUrl){
    if (document.hidden) return;
    const article = root.matches?.(".dcbpv-article") ? root : root.querySelector?.(".dcbpv-article");
    if (!article) return;
    if (previewPhotoRoot !== article) stopPreviewPhotoObserver();
    previewPhotoRoot = article;
    const observe = () => previewPhotoObserver.observe(article,{childList:true,subtree:true,attributes:true,
      attributeFilter:["src","class","data-src","data-original","data-original-src","data-gif","data-mp4"]});
    const run = () => {
      previewPhotoFrame = 0;
      if (!article.isConnected || previewPhotoRoot !== article) return stopPreviewPhotoObserver();
      previewPhotoObserver?.disconnect();
      normalizeDcMedia(article,baseUrl);
      preparePreviewVideoControls(article,currentPreviewData?.url || baseUrl);
      numberPreviewArticlePhotos(article);
      globalThis.DCBPhotoViewer?.prepare(article,previewArticlePhoto);
      observe();
    };
    const schedule = () => { if (!previewPhotoFrame) previewPhotoFrame = requestAnimationFrame(run); };
    if (!previewPhotoObserver) {
      previewPhotoObserver = new MutationObserver(changes => {
        if (changes.some(change => change.type === "attributes" ? /^(?:IMG|VIDEO)$/.test(change.target.tagName) :
          change.target.tagName === "VIDEO" || [...change.addedNodes,...change.removedNodes].some(node => node.nodeType === 1 &&
            (node.matches("img,picture,video") || node.querySelector("img,video"))))) schedule();
      });
      previewPhotoLoad = event => { if (event.target.tagName === "IMG") schedule(); };
      article.addEventListener("load",previewPhotoLoad,true);
    }
    previewPhotoObserver.disconnect();
    numberPreviewArticlePhotos(article);
    globalThis.DCBPhotoViewer?.prepare(article,previewArticlePhoto);
    observe();
  }

  function parkPreviewImages(overlay, data) {
    const images = new Map();
    let pixels = 0;
    const candidates = overlay.querySelectorAll(previewImageSelector);
    const park = (img, pixelLimit) => {
      const area = img.naturalWidth * img.naturalHeight;
      if (!img.complete || !area || pixels + area > pixelLimit || images.has(img.src)
        || img.closest('picture') || !/^https?:/.test(img.src) || img.currentSrc !== img.src) return;
      // Detach just the decoded image. Retaining its parent would keep the whole
      // article, including its scripts, players and editor, reachable.
      img.remove();
      images.set(img.src, img);
      pixels += area;
    };
    // Comments follow every article photo in DOM order. Give loaded stickers
    // a share of the same budget before filling the remaining slots with photos.
    for (const img of candidates) {
      if (img.classList.contains('dcbpv-dccon')) park(img, 1_000_000);
      if (images.size === 8) break;
    }
    for (const img of candidates) {
      park(img, 2_000_000);
      if (images.size === 24) break;
    }
    if (!images.size) return;
    clearTimeout(parkedImageTimer);
    // Keep decoded images briefly for back/forward, without pinning post HTML.
    const lifetime = 30_000;
    parkedImages = {post: new WeakRef(data), key:previewCacheKey(data.url), images, expiresAt: Date.now() + lifetime};
    parkedImageTimer = setTimeout(() => { parkedImages = null; }, lifetime);
  }

  function restorePreviewImages(root) {
    const roots = Array.isArray(root) ? root : [root];
    const candidates = roots.flatMap(scope => [...scope.querySelectorAll(previewImageSelector)]);
    if (!candidates.length) return;
    const scroll = roots[0].closest('.dcbpv-scroll') || roots[0].querySelector('.dcbpv-scroll');
    if (!scroll) return;
    const bounds = scroll.getBoundingClientRect();
    // Read geometry once per batch, before request hints or cached image swaps
    // invalidate layout. Keep the eager budget shared across appended rows.
    const visible = new Set(candidates.slice(0, 8).filter(img => {
      const box = img.getBoundingClientRect();
      return img.getClientRects().length && box.top < bounds.bottom && box.bottom >= bounds.top;
    }));
    const snapshot = parkedImages?.expiresAt > Date.now() ? parkedImages : null;
    const samePost = snapshot?.post.deref() === currentPreviewData;
    const differentPost = snapshot && currentPreviewData &&
      snapshot.key !== previewCacheKey(currentPreviewData.url);
    let checked = 0, eager = 0;
    for (const img of candidates) {
      if (checked++ < 8 && eager < 3) {
        if (visible.has(img)) {
          if (img.loading !== 'eager') img.loading = 'eager';
          if (!eager && img.fetchPriority !== 'high') img.fetchPriority = 'high';
          eager++;
        }
      }
      // An identical DCCon CDN image can appear in many posts. Private article
      // photos and refreshed versions of the same post require their own snapshot.
      const reusable = samePost || (differentPost && img.classList.contains('dcbpv-dccon')
        && /^https:\/\/dcimg\d*\.dcinside\.com\/dccon\.php\?/.test(img.src));
      const loaded = reusable && snapshot?.images.get(img.src);
      // Request hints describe the new position, not the decoded image. A
      // sticker from the bottom of one thread can be first in the next.
      if (loaded && img.classList.contains('dcbpv-dccon')) {
        for (const hint of ['loading', 'fetchpriority']) {
          const value = img.getAttribute(hint);
          if (value === null) loaded.removeAttribute(hint);
          else if (loaded.getAttribute(hint) !== value) loaded.setAttribute(hint, value);
        }
      }
      if (loaded && loaded.isEqualNode(img)) {
        img.replaceWith(loaded);
        snapshot.images.delete(loaded.src);
      }
      if (checked >= 8 && !snapshot?.images.size) break;
    }
  }

  function settlePreviewMedia(root, baseUrl, articleUrl = currentPreviewData?.url || baseUrl, trace = activePreviewTrace, addedRows = null){
    if (!root) return;

    // 성능 보호: 이미지 정규화는 DOM을 많이 건드리므로 overlay 1개당 짧게 묶어서 실행합니다.
    // 이전처럼 매 호출마다 5회씩 재실행하면 이미지 src/class 변경 → observer → 재정규화 루프가 생길 수 있습니다.
    if (!previewMediaSettleTimers.has(root)) previewMediaSettleTimers.set(root, []);
    const timers = previewMediaSettleTimers.get(root) || [];
    const pendingRows = addedRows && !(timers.length && !timers.rows)
      ? [...new Set([...(timers.rows || []), ...addedRows])] : null;
    timers.splice(0).forEach((id) => clearTimeout(id));

    const run = () => {
      if (document.hidden || !document.documentElement.contains(root)) return;
      const imageStartedAt = previewNow();
      const scopes = pendingRows ? pendingRows.filter(row => row.isConnected) : [root];
      for (const scope of scopes) normalizeDcMedia(scope, baseUrl);
      preparePreviewVideoControls(root,articleUrl,scopes);
      restorePreviewImages(scopes);
      if (!pendingRows) preparePreviewPhotoNumbers(root,baseUrl);
      const overlay = root.closest("#" + OVERLAY_ID);
      if (overlay) preparePreviewNavigator(overlay);
      const load = node => {
        if (node.matches(".dcbpv-movie-wrap")) loadPreviewMovie(node, articleUrl);
        else loadPreviewPoll(node, articleUrl);
      };
      scopes.forEach(scope => scope.querySelectorAll(".dcbpv-movie-wrap,iframe.dcbpv-poll-frame").forEach(node => {
        const link = node.querySelector(".dcbpv-movie-note a");
        if (link) link.href = articleUrl;
        if (!overlay || typeof IntersectionObserver !== "function") return load(node);
        mediaObserver ||= new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (!entry.isIntersecting || document.hidden) continue;
            mediaObserver?.unobserve(entry.target);
            if (entry.target.isConnected) load(entry.target);
          }
        }, {root: overlay.querySelector(".dcbpv-scroll"), rootMargin: "200px 0px"});
        mediaObserver.observe(node);
      }));
      addPreviewPhase("imageMs", imageStartedAt, trace);
      if (lastPreviewTrace?.key === trace?.key) lastPreviewTrace = { ...trace };
    };

    run();
    const scheduled = [];
    scheduled.rows = pendingRows;
    scheduled.push(setTimeout(() => {
      run();
      if (previewMediaSettleTimers.get(root) === scheduled) previewMediaSettleTimers.delete(root);
    }, 180));
    previewMediaSettleTimers.set(root, scheduled);
  }

  const PREVIEW_FILTER_DEFAULTS = {
    previewRelativeTime: false,
    previewCommentBadges: false,
    userBlockEnabled: true,
    userBlockReplyMode: "show",
    includeGray: true,
    hideDCGray: undefined,
    hideComment: false,
    hideImgComment: false,
    hideDccon: false,
    hideTextCon: false,
    showUidBadge: false,
    showMemberIpInfo: true,
    hideAnonymousEnabled: false,
    hideForeignIpEnabled: false,
    doryBlockEnabled: true,
    keywordBlockEnabled: false,
    blockedKeywords: [],
    keywordBlockCategories: {},
    keywordBlockTargets: { listTitle: true, viewTitle: true, viewBody: true, comments: true },
    keywordHideEnabled: false,
    hiddenKeywords: [],
    keywordHideCategories: {},
    keywordHideTargets: { listTitle: true, viewTitle: true, viewBody: true, comments: true }
  };

  function storageGet(area, defaults){
    return new Promise((resolve, reject) => {
      try {
        chrome.storage[area].get(defaults, (value) => {
          if (chrome.runtime?.lastError) reject(new Error("Preview settings unavailable"));
          else resolve(value || defaults);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function previewSettings({ forLite = false, url = currentPreviewData?.url } = {}){
    const defaults = forLite ? {...PREVIEW_FILTER_DEFAULTS,dcbImageAccountRules:null} : PREVIEW_FILTER_DEFAULTS;
    const store = globalThis.DCBUserBlockStore;
    const [sync, local] = await Promise.all([
      globalThis.DCBRuntimeSettingsCache?.getForPost
        ? globalThis.DCBRuntimeSettingsCache.getForPost(defaults,url)
        : globalThis.DCBRuntimeSettingsCache?.get
        ? globalThis.DCBRuntimeSettingsCache.get(defaults)
        : storageGet("sync", defaults),
      // The read-only store already includes legacy local and sync rules.
      forLite && store?.getAllTokens && store.getAllTokensReadOnly
        ? {} : storageGet("local", { blockedUids: [] })
    ]);

    let storeTokens = [];
    let storeAvailable = false;
    if (forLite && globalThis.DCBRuntimeSettingsCache?.source === 'empty') throw new Error('Preview settings unavailable');
    try {
      if (store?.getAllTokens) {
        const reader = store.getAllTokensReadOnly || (!forLite && store.getAllTokens);
        if (!reader) throw new Error('Read-only settings unavailable');
        const tokens = await reader();
        if (Array.isArray(tokens)) {
          storeTokens = tokens;
          storeAvailable = true;
        } else if (forLite) throw new Error('Preview author rules unavailable');
      }
    } catch (error) {
      if (forLite && sync.userBlockEnabled !== false) throw error;
    }

    const mergedBlocked = storeAvailable
      ? (Array.isArray(storeTokens) ? storeTokens : [])
      : [
          ...(Array.isArray(sync.blockedUids) ? sync.blockedUids : []),
          ...(Array.isArray(local.blockedUids) ? local.blockedUids : [])
        ];

    return { ...PREVIEW_FILTER_DEFAULTS, ...sync, blockedUids: Array.from(new Set(mergedBlocked.concat(sync.galleryBlockTokens || []).map((v) => String(v || "").trim()).filter(Boolean))) };
  }

  function ensurePreviewFilterStyle(){
    const styleId = `${STYLE_ID}-filters`;
    let style = document.getElementById(styleId);
    if (!style) {
      style = document.createElement("style");
      style.id = styleId;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = `
      #${OVERLAY_ID} [data-dcbpv-filter-pending]{opacity:0!important;pointer-events:none!important;transition:none!important}
      #${OVERLAY_ID} .dcbpv-filter-hidden,
      #${OVERLAY_ID} .dcbpv-comment-item:is([data-dcb-filtered],[hidden],.dcb-account-activity-hidden,.dcb-account-activity-pending) + .dcbpv-filter-note{display:none!important}
      :is(#${OVERLAY_ID},#dcb-preview-lite) .dcbpv-comment-badge{color:inherit;background:#7388e52b;border-radius:4px;font-size:11px;font-weight:600;padding:2px 5px;white-space:nowrap}
      #${OVERLAY_ID} .dcbpv-filter-note{margin:10px 0;padding:8px 12px;border:1px solid #dbe4f1;border-radius:8px;background:#f6f8fd;color:#60718b;font-size:12px;font-weight:400;line-height:1.5}
      #${OVERLAY_ID} .dcbpv-filter-note.danger{border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.06);color:#b91c1c}
      #${OVERLAY_ID} .dcbpv-filter-chip{display:inline-flex;max-width:220px;vertical-align:middle;margin-left:4px;padding:2px 7px;border-radius:999px;background:rgba(37,99,235,.1);border:1px solid rgba(37,99,235,.18);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #${OVERLAY_ID} .dcbpv-filter-reveal{margin-left:8px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#334155;font-size:12px;font-weight:800;padding:3px 8px;cursor:pointer}
      #${OVERLAY_ID} .dcbpv-writer-ref{font-size:14px;color:#1f2937}
      #${OVERLAY_ID} .dcbpv-writer-ref .nickname{color:#1f2937;font-weight:600}
      #${OVERLAY_ID} .dcbpv-writer-ref .writer_nikcon{background:linear-gradient(135deg,#93c5fd,#2563eb);border-radius:3px;opacity:.85}
      #${OVERLAY_ID} .dcbpv-writer-ref .ip{color:#64748b;font-size:12px}
      #${OVERLAY_ID} .dcb-uid-badge,#${OVERLAY_ID} .dcbpv-uid-badge{color:#64748b;background:rgba(100,116,139,.12);border-radius:10px}
      #${OVERLAY_ID} .dcb-dccon-content-hidden,#${OVERLAY_ID} .dcbpv-dccon-hidden,#${OVERLAY_ID} [data-dcb-dccon-hidden="true"]{display:none!important}
    `;
  }

  function previewKeywords(list){
    const seen = new Set();
    return (Array.isArray(list) ? list : []).map((raw) => {
      const label = String(raw || "").normalize("NFKC").trim();
      const needle = label.toLowerCase().replace(/\s+/g, " ").trim();
      if (!label || !needle || seen.has(needle)) return null;
      seen.add(needle);
      return { label, needle };
    }).filter(Boolean);
  }

  function findPreviewKeyword(text, prepared){
    const haystack = String(text || "").normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
    if (!haystack) return null;
    return prepared.find((keyword) => haystack.includes(keyword.needle)) || null;
  }

  function previewWriterFromNode(node){
    const meta = previewWriterMeta(node);
    return {
      // Canonical preview rows own these attributes. Prefer them over the
      // first descendant writer so nested reply markup cannot change the row's
      // author identity during filtering.
      nick: node?.getAttribute?.("data-nick") || meta.nick || "",
      uid: previewUidToken(node?.getAttribute?.("data-uid") || meta.uid || ""),
      ip: previewIpPrefix(readPreviewWriterIp(node) || meta.ip || "", { allowDateLike: true })
    };
  }

  function previewBlockMatcher(tokens){
    const uids = new Set();
    const ips = new Set();
    const nicks = new Set();
    const exactNicks = new Set();
    (Array.isArray(tokens) ? tokens : []).forEach((raw) => {
      if (/^nick-exact:/i.test(raw)) {
        exactNicks.add(normalizePreviewBlockNick(raw.slice(11)).toLowerCase());
        return;
      }
      const nick = previewNickToken(raw);
      if (nick) {
        nicks.add(nick.toLowerCase());
        return;
      }

      const clean = cleanPreviewToken(raw);
      if (!clean) return;
      const ip = previewIpPrefix(clean, { allowDateLike: true });
      if (ip && /^\d{1,3}(?:\.\d{1,3}){1,3}$/.test(clean)) {
        ips.add(ip);
        return;
      }
      const uid = previewUidToken(clean);
      if (uid) {
        uids.add(uid.toLowerCase());
        return;
      }

      const implicitNick = normalizePreviewBlockNick(clean);
      if (implicitNick) nicks.add(implicitNick.toLowerCase());
    });
    return { uids, ips, nicks, exactNicks, empty: !exactNicks.size && !uids.size && !ips.size && !nicks.size };
  }

  function previewNickMatchesBlockedToken(nick, blockedNicks){
    const haystack = normalizePreviewBlockNick(nick).toLowerCase();
    if (!haystack || !blockedNicks?.size) return false;

    for (const needle of blockedNicks) {
      if (needle && haystack.includes(needle)) return true;
    }

    return false;
  }

  function previewWriterBlocked(meta, matcher){
    if (!meta || matcher.empty) return false;
    const uid = previewUidToken(meta.uid);
    const ip = previewIpPrefix(meta.ip, { allowDateLike: true });
    const nick = normalizePreviewBlockNick(meta.nick);
    return !!(uid && matcher.uids.has(uid.toLowerCase()))
      || !!(ip && matcher.ips.has(ip))
      || matcher.exactNicks.has(nick.toLowerCase()) || previewNickMatchesBlockedToken(nick, matcher.nicks);
  }

  function previewIsAnonymous(meta, node){
    if (!meta) return false;
    if (previewUidToken(meta.uid)) return false;
    const writer = node?.matches?.(".gall_writer,.ub-writer") ? node : node?.querySelector?.(".gall_writer,.ub-writer");
    if (writer?.querySelector?.(".writer_nikcon,[onclick*=gallog],[href*=gallog]")) return false;
    return !!previewIpPrefix(meta.ip, { allowDateLike: true });
  }

  function previewIsForeignNetwork(meta){
    const category = globalThis.DCBIpNetworkClassifier?.classify?.(meta?.ip || "").category;
    return category === "foreign" || category === "anonymizer" || category === "relay";
  }

  function filterNote(kind, label, revealKey = ""){
    const isDanger = kind === "user" || kind === "keyword-block";
    const title = kind === "user" ? "차단한 사용자 콘텐츠" : kind === "anonymous" ? "비회원 콘텐츠 숨김" : kind === "foreign" ? "해외 또는 우회 접속 IP로 확인되어 숨김 처리되었습니다." : kind === "dccon" ? "디시콘 댓글 숨김" : kind === "dory" ? "댓글돌이 댓글 숨김" : kind === "keyword-hide" ? "숨김 키워드가 포함된 콘텐츠" : "차단 키워드가 포함된 콘텐츠";
    const chip = label ? `<span class="dcbpv-filter-chip" title="${escapeText(label)}">${escapeText(label)}</span>` : "";
    const reveal = revealKey ? `<button type="button" class="dcbpv-filter-reveal" data-dcbpv-reveal="${escapeText(revealKey)}">이번만 보기</button>` : "";
    return `<div class="dcbpv-filter-note${isDanger ? " danger" : ""}"><span>${title}</span>${chip}${reveal}</div>`;
  }

  function replaceSectionWithNote(section, noteHtml){
    const body = section?.querySelector?.(".dcbpv-html");
    if (!body || body.dataset.dcbpvFiltered === "1") return;
    body.dataset.dcbpvOriginalHtml = body.innerHTML;
    body.dataset.dcbpvFiltered = "1";
    body.innerHTML = noteHtml;
  }

  function addUidBadges(root){
    root.querySelectorAll(".gall_writer,.ub-writer").forEach((writer) => {
      const meta = previewWriterFromNode(writer);
      if (!meta.uid) return;
      const badge = writer.querySelector(".dcb-uid-badge,.dcbpv-uid-badge") || document.createElement("span");
      badge.classList.add("dcbpv-uid-badge", "dcb-uid-badge");
      badge.dataset.fullUid = meta.uid;
      badge.title = meta.uid;
      let value = badge.querySelector(":scope > .dcb-uid-value");
      if (!value) {
        value = document.createElement("span");
        value.className = "dcb-uid-value";
        badge.replaceChildren(document.createTextNode("("), value, document.createTextNode(")"));
      }
      if (value.textContent !== meta.uid) value.textContent = meta.uid;
      globalThis.DCBWriterLayout?.attachUid(writer, badge);
    });
  }

  const PREVIEW_TEXTCON_SELECTOR = [
    ".coment_dccon_txt",
    ".comment_dccon_txt",
    ".txtcon_txt"
  ].join(",");

  const PREVIEW_DCCON_CANDIDATE_SELECTOR = [
    ".dcbpv-dccon:not(.coment_dccon_txt):not(.comment_dccon_txt):not(.txtcon_txt):not(:has(.coment_dccon_txt,.comment_dccon_txt,.txtcon_txt))",
    ".written_dccon",
    ".comment_dccon:not(:has(.coment_dccon_txt,.comment_dccon_txt,.txtcon_txt))",
    ".dccon_img",
    ".coment_dccon_img",
    "img[src*='dccon']",
    "img[data-src*='dccon']",
    "img[data-original*='dccon']",
    "img[data-gif*='dccon']",
    "img[data-mp4*='dccon']",
    "video[src*='dccon']",
    "video[data-src*='dccon']",
    "video[data-mp4*='dccon']",
    "source[src*='dccon']",
    "[reqpath*='dccon']"
  ].join(",");

  function previewIsTextConNode(node){
    if (!(node instanceof Element)) return false;
    return !!node.matches?.(PREVIEW_TEXTCON_SELECTOR)
      || !!node.closest?.(".coment_dccon_txt,.comment_dccon_txt");
  }

  function previewIsTextConFamily(node){
    if (!(node instanceof Element)) return false;
    return previewIsTextConNode(node) || !!node.querySelector?.(PREVIEW_TEXTCON_SELECTOR);
  }

  function previewNodeHasDcconSignature(node){
    if (!(node instanceof Element) || previewIsTextConFamily(node)) return false;
    const attrBlob = Array.from(node.attributes || []).map((attr) => `${attr.name}=${attr.value}`).join(" ");
    return /(?:dcbpv-dccon|written_dccon|comment_dccon|dccon_img|coment_dccon_img|dccon\.php|reqpath=['"]?\/dccon)/i.test(`${node.className || ""} ${attrBlob}`);
  }

  function previewStatsCategory(reason){
    const key = String(reason || "");
    if (key === "dccon") return "dccon";
    if (key === "textcon") return "textcon";
    if (key === "user" || key === "blocked-parent") return "users";
    if (key === "anonymous") return "anonymous";
    if (key === "keyword" || key === "keyword-hide" || key === "keyword-block") return "keywords";
    if (key === "dory") return "ads";
    return "other";
  }

  function reportPreviewBlock(node, reason){
    if (!(node instanceof Element)) return;
    globalThis.DCBBlockStats?.report?.(node, previewStatsCategory(reason));
  }

  function markPreviewCommentBlocked(row, reason){
    row.classList.add("dcbpv-filter-hidden");
    // Independent flags keep simultaneous filters from overwriting cascade policy.
    if (reason === "user") row.dataset.dcbpvUserBlocked = "1";
    else row.dataset.dcbpvCascadeBlocked = "1";
    if (!row.dataset.dcbpvBlockedReason || row.dataset.dcbpvBlockedReason === "keyword-hide") {
      row.dataset.dcbpvBlockedReason = reason;
    }
  }

  function markPreviewHiddenNode(node, reason){
    if (!(node instanceof Element)) return false;
    let changed = false;

    if (reason === "textcon") {
      if (!previewIsTextConNode(node)) return false;
      if (node.dataset.dcbpvTextConProcessed !== "1") {
        node.dataset.dcbpvTextConProcessed = "1";
        node.classList.add("dcbpv-textcon-hidden", "dcb-textcon-content-hidden");
        node.setAttribute("data-dcb-dccon-hidden", "true");
        changed = true;
      }
    } else {
      if (!previewNodeHasDcconSignature(node)) return false;
      if (node.dataset.dcbpvDcconProcessed !== "1") {
        node.dataset.dcbpvDcconProcessed = "1";
        node.classList.add("dcbpv-dccon", "dcbpv-dccon-hidden", "dcb-dccon-content-hidden");
        node.setAttribute("data-dcb-dccon-hidden", "true");
        changed = true;
      }
    }

    const row = node.closest(".dcbpv-comment-item");
    if (row) {
      if (!row.classList.contains("dcbpv-filter-hidden")) {
        changed = true;
      }
      markPreviewCommentBlocked(row, reason);
      reportPreviewBlock(row, row.dataset.dcbpvBlockedReason || reason);
    } else {
      reportPreviewBlock(node, reason);
    }
    return changed;
  }

  function applyDcconFilter(scope){
    const root = scope || document.getElementById(OVERLAY_ID);
    if (!root) return false;
    let changed = false;

    if (root instanceof Element && root.matches?.(PREVIEW_DCCON_CANDIDATE_SELECTOR)) {
      changed = markPreviewHiddenNode(root, "dccon") || changed;
    }

    root.querySelectorAll?.(PREVIEW_DCCON_CANDIDATE_SELECTOR).forEach((node) => {
      changed = markPreviewHiddenNode(node, "dccon") || changed;
    });
    return changed;
  }

  function applyTextConFilter(scope){
    const root = scope || document.getElementById(OVERLAY_ID);
    if (!root) return false;
    let changed = false;

    if (root instanceof Element && root.matches?.(PREVIEW_TEXTCON_SELECTOR)) {
      changed = markPreviewHiddenNode(root, "textcon") || changed;
    }

    root.querySelectorAll?.(PREVIEW_TEXTCON_SELECTOR).forEach((node) => {
      changed = markPreviewHiddenNode(node, "textcon") || changed;
    });
    return changed;
  }

  function previewMutationMayContainDccon(node, includeDccon, includeTextCon){
    if (!(node instanceof Element)) return false;
    if (includeTextCon && (
      node.matches?.(PREVIEW_TEXTCON_SELECTOR)
      || previewIsTextConNode(node)
      || !!node.querySelector?.(PREVIEW_TEXTCON_SELECTOR)
    )) return true;
    if (includeDccon && !previewIsTextConFamily(node) && (
      node.matches?.(PREVIEW_DCCON_CANDIDATE_SELECTOR)
      || previewNodeHasDcconSignature(node)
      || !!node.querySelector?.(PREVIEW_DCCON_CANDIDATE_SELECTOR)
    )) return true;
    return false;
  }

  function applyCommentUiFilter(overlay){
    overlay.querySelectorAll("a.reply_numbox,span.reply_num,button.btn_cmt_delete,.btn_cmt_delete,input.article_chkbox,.cmt_mdf_del,.btn_cmt_modify,.btn_reply").forEach((node) => {
      node.classList.add("dcbpv-filter-hidden");
    });
  }

  function applyImageCommentFilter(overlay){
    overlay.querySelectorAll(".img_comment,.img_comment.fold,.img_comment.getMoreComment,.btn_imgcmtopen").forEach((node) => {
      node.classList.add("dcbpv-filter-hidden");
      if (!node.matches?.(".btn_imgcmtopen")) globalThis.DCBBlockStats?.report?.(node, "imageComments");
    });
  }

  function commentText(row){
    return row.querySelector(".dcbpv-comment-body")?.innerText || row.textContent || "";
  }

  function previewCommentSignature(row){
    const {uid, nick, ip, dcbpvNativeParent} = row.dataset;
    return JSON.stringify([uid, nick, ip, dcbpvNativeParent, row.querySelector('.dcbpv-comment-body')?.textContent]);
  }

  function previewCommentIsReplyRow(row){
    if (!row || row.nodeType !== 1) return false;
    if (row.classList.contains("reply")) return true;
    const depth = row.getAttribute("data-depth") || row.dataset?.depth || "";
    if (depth && Number(depth) > 0) return true;
    return !!row.querySelector?.(":scope .reply_info, :scope .reply_txtbox");
  }

  function cascadePreviewBlockedReplies(overlay){
    const list = overlay?.querySelector?.(".dcbpv-comment-list");
    if (!list) return;

    const rows = commentRowsInSourceOrder(list);
    const inherited = new Set();
    if (list.dataset.userBlockReplyMode === "hide") {
      const byId = new Map();
      const children = new Map();
      for (const row of rows) {
        const id = row.dataset.dcbpvNativeId;
        if (id) byId.set(id, byId.has(id) ? null : row);
        for (const parent of new Set([row.dataset.dcbpvNativeParent, row.dataset.dcbpvNativeRoot])) {
          if (!parent || parent === id) continue;
          if (!children.has(parent)) children.set(parent, []);
          children.get(parent).push(row);
        }
      }
      // A blocked reply is also a cascade root, not just a top-level comment.
      const parents = [...byId.values()].filter(row => row?.dataset.dcbpvUserBlocked === "1");
      while (parents.length) {
        for (const child of children.get(parents.pop().dataset.dcbpvNativeId) || []) {
          if (inherited.has(child)) continue;
          inherited.add(child);
          if (byId.get(child.dataset.dcbpvNativeId) === child) parents.push(child);
        }
      }
    }
    let blockedParent = null;
    rows.forEach((row) => {
      const isReply = previewCommentIsReplyRow(row);
      // Two soft matches have independent one-time controls. A hard block
      // (including an inherited user block) always takes precedence.
      const softPair = blockedParent?.dataset.dcbpvBlockedReason === "keyword-hide"
        && !blockedParent.dataset.dcbpvBlockedParent
        && (row.dataset.dcbpvBlockedReason === "keyword-hide" || row.dataset.dcbpvSoftKey);
      if (inherited.has(row) || (isReply && blockedParent && !softPair)) {
        row.classList.add("dcbpv-filter-hidden");
        if (!row.dataset.dcbpvBlockedReason) row.dataset.dcbpvBlockedReason = "blocked-parent";
        row.dataset.dcbpvBlockedParent = "1";
        reportPreviewBlock(row, row.dataset.dcbpvBlockedReason || "blocked-parent");
      }
      if (row.dataset.dcbpvSoftKey && (row.dataset.dcbpvBlockedParent || row.dataset.dcbpvBlockedReason !== "keyword-hide")) {
        const note = row.nextElementSibling;
        if (note?.matches(".dcbpv-filter-note")) note.remove();
      }
      if (!isReply) {
        blockedParent = row.classList.contains("dcbpv-filter-hidden")
          && row.dataset.dcbpvCascadeBlocked === "1" ? row : null;
      }
    });
  }

  function summarizeHiddenComments(overlay, hiddenCount){
    const list = overlay.querySelector(".dcbpv-comment-list");
    if (!list) return;
    const existing = list.querySelector(":scope > .dcbpv-filter-summary");
    const hidden = hiddenCount ?? list.querySelectorAll(":scope > .dcbpv-comment-item.dcbpv-filter-hidden").length;
    if (!hidden) {
      existing?.remove();
      return;
    }

    const text = `ⓘ 차단 설정으로 댓글 ${hidden}개 숨김`;
    if (existing) {
      if (existing.textContent !== text) existing.textContent = text;
      return;
    }

    const note = document.createElement("div");
    note.className = "dcbpv-filter-note dcbpv-filter-summary";
    note.textContent = text;
    list.prepend(note);
  }

  function startPreviewDcconObserver(overlay, settings){
    if (!overlay || previewDcconObserver) return;
    const includeDccon = settings?.hideDccon === true;
    const includeTextCon = includeDccon || settings?.hideTextCon === true;
    const pendingScopes = new Set();
    const commentRoot = overlay.querySelector(".dcbpv-comment-html");
    const articleRoot = overlay.querySelector(".dcbpv-article");
    const observedRoots = [articleRoot, commentRoot].filter(Boolean);
    if (!observedRoots.length) return;

    const queueScope = (node) => {
      if (!(node instanceof Element)) return;
      const scope = node.closest?.(".dcbpv-comment-item,.dcbpv-article") || node;
      for (const pending of pendingScopes) {
        if (pending === scope || pending.contains?.(scope)) return;
        if (scope.contains?.(pending)) pendingScopes.delete(pending);
      }
      pendingScopes.add(scope);

      // A single comment refresh may append many media nodes. At that point one bounded
      // comment/article pass is cheaper than hundreds of tiny selector walks.
      if (pendingScopes.size > 48) {
        pendingScopes.clear();
        if (articleRoot) pendingScopes.add(articleRoot);
        if (commentRoot) pendingScopes.add(commentRoot);
      }
    };

    const rerun = () => {
      if (previewDcconTimer) return;
      previewDcconTimer = setTimeout(() => {
        previewDcconTimer = 0;
        if (!document.documentElement.contains(overlay)) return stopPreviewDcconObserver();
        const scopes = pendingScopes.size ? Array.from(pendingScopes) : observedRoots;
        pendingScopes.clear();
        let changed = false;
        scopes.forEach((scope) => {
          if (includeDccon) changed = applyDcconFilter(scope) || changed;
          if (includeTextCon) changed = applyTextConFilter(scope) || changed;
        });
        if (changed) {
          cascadePreviewBlockedReplies(overlay);
          summarizeHiddenComments(overlay);
          updatePreviewThreadDesign(overlay);
        }
      }, 120);
    };

    previewDcconObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "childList") {
          for (const node of mutation.addedNodes || []) {
            if (previewMutationMayContainDccon(node, includeDccon, includeTextCon)) queueScope(node);
          }
          continue;
        }

        if (mutation.type === "attributes") {
          const target = mutation.target;
          if (!(target instanceof Element)) continue;
          if (mutation.attributeName === "class" && (
            target.dataset.dcbpvDcconProcessed === "1"
            || target.dataset.dcbpvTextConProcessed === "1"
            || target.classList.contains("dcbpv-filter-summary")
            || target.classList.contains("dcbpv-comment-item") && !!target.dataset.dcbpvBlockedReason
          )) continue;
          if (previewMutationMayContainDccon(target, includeDccon, includeTextCon)) queueScope(target);
        }
      }
      if (pendingScopes.size) rerun();
    });

    observedRoots.forEach((root) => previewDcconObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "class", "data-src", "data-original", "data-gif", "data-mp4", "reqpath"]
    }));
  }



  function refreshPreviewMemberIpBadges(root){
    try {
      if (globalThis.DCMemberIpView?.refresh) {
        globalThis.DCMemberIpView.refresh(root || document);
        return;
      }
    } catch (_) {}
    try {
      document.dispatchEvent(new CustomEvent("dc-member-ip-view:refresh", { detail: { root: root || document } }));
    } catch (_) {}
  }

  function refreshPreviewUserMemos(root){
    try {
      if (globalThis.DCBUserMemo?.refresh) {
        globalThis.DCBUserMemo.refresh(root || document);
        return;
      }
    } catch (_) {}
    try {
      document.dispatchEvent(new CustomEvent("dcb-user-memo:refresh", { detail: { root: root || document } }));
    } catch (_) {}
  }

  // Keep layout/text measurable, but do not expose content before async settings
  // and user rules resolve. An older pass must never reveal a newer render.
  const previewFilterPasses = new WeakMap();
  async function applyPreviewFeatureBridge(overlay, data, trace = activePreviewTrace, addedRows = null, {commentRoot, settings} = {}){
    if (!overlay || !data) return;
    const requestVersion = previewRequestVersion;
    const processStartedAt = previewNow();
    ensurePreviewFilterStyle();
    const scopes = addedRows || (commentRoot ? [commentRoot] :
      [...overlay.querySelectorAll(".dcbpv-title,.dcbpv-article,.dcbpv-comment-html")]);
    const pass = {};
    for (const scope of scopes) {
      const inert = previewFilterPasses.get(scope)?.inert ?? scope.inert;
      previewFilterPasses.set(scope, { pass, inert });
      // A settings update with a resolved snapshot finishes synchronously.
      // Do not hide or blur already visible content for that pass.
      if (!settings) {
        scope.setAttribute("data-dcbpv-filter-pending", "");
        scope.inert = true;
      }
    }
    const isCurrent = () => requestVersion === previewRequestVersion && currentPreviewData === data
      && overlay.dataset.dcbpvUrl === data.url && overlay.isConnected
      && scopes.every(scope => scope.isConnected && previewFilterPasses.get(scope)?.pass === pass);
    const reveal = () => {
      for (const scope of scopes) {
        const state = previewFilterPasses.get(scope);
        if (state?.pass !== pass) continue;
        scope.inert = state.inert;
        scope.removeAttribute("data-dcbpv-filter-pending");
        previewFilterPasses.delete(scope);
      }
      for (const state of activePreviewVideos.values()) updatePreviewVideoPlayback(state);
    };
    try {
    const conf = settings || await previewSettings();
    if (!isCurrent()) return;
    syncCommentClock(overlay,conf);

    const filterArticle = !addedRows && !commentRoot;
    const articleSection = filterArticle ? overlay.querySelector(".dcbpv-article")?.closest(".dcbpv-section") : null;
    const commentsSection = overlay.querySelector(".dcbpv-comments");
    const authorMeta = previewWriterFromNode(overlay.querySelector(".dcbpv-author-name .gall_writer,.dcbpv-writer .gall_writer"));
    const matcher = previewBlockMatcher(conf.blockedUids || []);

    const batchMemos = addedRows && typeof globalThis.DCBUserMemo?.refreshMany === "function";
    for (const scope of addedRows || [commentRoot || overlay]) {
      if (conf.showUidBadge) addUidBadges(scope);
      if (conf.showMemberIpInfo !== false) refreshPreviewMemberIpBadges(scope);
      if (!batchMemos) refreshPreviewUserMemos(scope);
      if (conf.hideComment) applyCommentUiFilter(scope);
      if (conf.hideImgComment) applyImageCommentFilter(scope);
      if (conf.hideDccon) applyDcconFilter(scope);
      if (conf.hideDccon || conf.hideTextCon) applyTextConFilter(scope);
    }
    if (batchMemos) globalThis.DCBUserMemo.refreshMany(addedRows);
    if (conf.hideDccon || conf.hideTextCon) {
      startPreviewDcconObserver(overlay, { hideDccon: conf.hideDccon, hideTextCon: conf.hideTextCon });
    } else {
      stopPreviewDcconObserver();
    }

    if (filterArticle && conf.userBlockEnabled !== false && previewWriterBlocked(authorMeta, matcher)) {
      replaceSectionWithNote(articleSection, filterNote("user", authorMeta.uid || authorMeta.ip || authorMeta.nick));
    }

    if (conf.hideAnonymousEnabled && previewIsAnonymous(authorMeta, overlay.querySelector(".dcbpv-author-name .gall_writer,.dcbpv-writer .gall_writer"))) {
      replaceSectionWithNote(articleSection, filterNote("anonymous", authorMeta.ip || authorMeta.nick));
      replaceSectionWithNote(commentsSection, filterNote("anonymous", authorMeta.ip || authorMeta.nick));
    }
    if (conf.hideForeignIpEnabled && previewIsForeignNetwork(authorMeta)) {
      replaceSectionWithNote(articleSection, filterNote("foreign", authorMeta.ip || authorMeta.nick));
      replaceSectionWithNote(commentsSection, filterNote("foreign", authorMeta.ip || authorMeta.nick));
    }

    const blockKeywords = previewKeywords(conf.blockedKeywords);
    const keywordMatcher = globalThis.DCBKeywordMatcher;
    const matchKeyword = keywordMatcher?.findKeyword || findPreviewKeyword;
    if (conf.keywordBlockEnabled && keywordMatcher) blockKeywords.unshift(...keywordMatcher.prepareCategories(conf.keywordBlockCategories));
    const hideKeywords = previewKeywords(conf.hiddenKeywords);
    if (conf.keywordHideEnabled && keywordMatcher) hideKeywords.unshift(...keywordMatcher.prepareCategories(conf.keywordHideCategories));
    const blockTargets = conf.keywordBlockTargets || PREVIEW_FILTER_DEFAULTS.keywordBlockTargets;
    const hideTargets = conf.keywordHideTargets || PREVIEW_FILTER_DEFAULTS.keywordHideTargets;
    const titleText = data.title || "";
    const needsArticleText = filterArticle && ((conf.keywordBlockEnabled && blockTargets.viewBody) || (conf.keywordHideEnabled && hideTargets.viewBody));
    const articleText = needsArticleText ? overlay.querySelector(".dcbpv-article")?.innerText || "" : "";
    const keywordLabel = keyword => keyword.pattern ? keyword.label : "사용자 지정 키워드";
    const titleLink = filterArticle ? overlay.querySelector(".dcbpv-title a") : null;

    if (filterArticle && conf.keywordBlockEnabled) {
      const titleKw = blockTargets.viewTitle ? matchKeyword(titleText, blockKeywords) : null;
      const bodyKw = blockTargets.viewBody ? matchKeyword(articleText, blockKeywords) : null;
      if (titleKw && titleLink) titleLink.textContent = "키워드 설정으로 가린 게시글";
      if (titleKw || bodyKw) replaceSectionWithNote(articleSection, filterNote("keyword-block", keywordLabel(titleKw || bodyKw)));
    }

    const articleRevealed = revealedArticle && revealedArticle.title === data.title && revealedArticle.html === data.articleHTML;
    if (filterArticle && conf.keywordHideEnabled && !articleRevealed) {
      const titleKw = hideTargets.viewTitle ? matchKeyword(titleText, hideKeywords) : null;
      const bodyKw = hideTargets.viewBody ? matchKeyword(articleText, hideKeywords) : null;
      if (titleKw && titleLink) titleLink.textContent = "키워드 설정으로 가린 게시글";
      if (titleKw || bodyKw) replaceSectionWithNote(articleSection, filterNote("keyword-hide", keywordLabel(titleKw || bodyKw), "article"));
    }

    const commentRows = [...(addedRows || overlay.querySelectorAll(".dcbpv-comment-item"))];
    const read = commentReads.get(data);
    if (read) {
      read.badges = conf.previewCommentBadges === true || reading.commentTools;
      if (!addedRows && reading.commentAuto && !commentTimer) scheduleCommentRead(overlay,data);
    }
    const needsCommentText = (conf.keywordBlockEnabled && blockTargets.comments) || (conf.keywordHideEnabled && hideTargets.comments);
    // innerText can flush layout. Read every row before hiding any of them.
    const commentTexts = needsCommentText ? commentRows.map(commentText) : [];
    commentRows.forEach((row, index) => {
      const meta = previewWriterFromNode(row);
      if (conf.previewCommentBadges === true) markCommentIdentity(row,authorMeta.uid,newCommentIds.get(data));
      if (conf.doryBlockEnabled !== false && commentLooksAutomated(row, { ...meta, nick: meta.nick || row.dataset.nick })) {
        markPreviewCommentBlocked(row, "dory");
      }
      if (conf.userBlockEnabled !== false && previewWriterBlocked(meta, matcher)) {
        markPreviewCommentBlocked(row, "user");
      }
      if (conf.hideAnonymousEnabled && previewIsAnonymous(meta, row)) {
        markPreviewCommentBlocked(row, "anonymous");
      }
      if (conf.hideForeignIpEnabled && previewIsForeignNetwork(meta)) {
        markPreviewCommentBlocked(row, "foreign");
      }
      const text = commentTexts[index] || "";
      if (conf.keywordBlockEnabled && blockTargets.comments) {
        const kw = matchKeyword(text, blockKeywords);
        if (kw) {
          markPreviewCommentBlocked(row, "keyword");
          row.dataset.dcbpvBlockedLabel = kw.label;
        }
      }
      if (conf.keywordHideEnabled && hideTargets.comments && !row.classList.contains("dcbpv-filter-hidden")) {
        const kw = matchKeyword(text, hideKeywords);
        if (kw) {
          const key = `comment-${row.dataset.dcbpvIndex || index}`;
          row.dataset.dcbpvSoftKey = key;
          const id = uniqueCommentIds.get(row);
          const choice = revealedComments.get(id ? 'id:' + id : key);
          if (choice && (id || choice.source === data.commentsHTML) && choice.signature === previewCommentSignature(row)) return;
          markPreviewCommentBlocked(row, "keyword-hide");
          row.insertAdjacentHTML("afterend", filterNote("keyword-hide", keywordLabel(kw), row.dataset.dcbpvSoftKey));
        }
      }
      if (row.classList.contains("dcbpv-filter-hidden")) {
        reportPreviewBlock(row, row.dataset.dcbpvBlockedReason || "other");
      }
    });

    const commentList = overlay.querySelector(".dcbpv-comment-list");
    if (commentList) commentList.dataset.userBlockReplyMode = conf.userBlockReplyMode === "hide" ? "hide" : "show";
    cascadePreviewBlockedReplies(overlay);
    summarizeHiddenComments(overlay);
    updatePreviewThreadDesign(overlay);
    refreshCommentOrder(commentsSection);
    commentToolbar(commentsSection,data,authorMeta.uid);
    addPreviewPhase("processMs", processStartedAt, trace);
    if (lastPreviewTrace?.key === trace?.key) lastPreviewTrace = { ...trace };
    reveal();
    if (filterArticle) {
      appliedPreviewSettings = conf;
      markRenderedPreviewRead(data, overlay);
    }
    } catch (_) {
      if (!isCurrent()) return;
      // A failed settings/filter pass must not fall back to displaying raw text.
      for (const scope of scopes) {
        const target = scope.matches(".dcbpv-title") ? scope.querySelector("a") : scope;
        target?.replaceChildren(document.createTextNode("숨김 설정을 확인하지 못했어요. 미리보기를 새로고침해 주세요."));
        scope.dataset.dcbpvFiltered = "1";
      }
      reveal();
    }
  }

  // Presentation metadata only: preserve native relationships while serializing
  // HTML. Request selection, record parsing and original comment bodies stay intact.
  function previewNativeThreadAttributes(source){
    const element = source instanceof Element;
    const cleanId = (raw) => {
      const id = String(raw ?? "").trim().replace(/^(?:comment|reply)(?:_li)?_/, "");
      return !["0", "undefined", "null"].includes(id) && /^[\w:.-]+$/.test(id) ? id : "";
    };
    const info = element && (source.matches(".cmt_info,.reply_info") ? source : source.querySelector(":scope > .cmt_info,:scope > .reply_info"));
    const attr = (...names) => names.map(name => source.getAttribute(name) || info?.getAttribute(name)).find(Boolean);
    const id = cleanId(element
      ? attr("data-no", "data-comment-no") || source.id
      : source.no ?? source.comment_no ?? source.c_no);
    const thread = element && source.closest(".reply_list,.reply_box,[id^=reply_list_]");
    const root = cleanId(element
      ? attr("data-parent-no", "data-p-no", "p-no") || thread?.getAttribute?.("p-no") || thread?.id?.match(/^reply_list_(\d+)$/)?.[1] || thread?.parentElement?.closest("li[id^=comment_li_]")?.id
      : source.parent_no ?? source.p_no ?? source.parent_id ?? source.c_no);
    const target = cleanId(element ? attr("data-reply-no", "reply_no", "data-reply-to") : source.reply_no ?? source.reply_to);
    const parent = target && target !== id ? target : root !== id ? root : "";
    const rawDepth = element ? attr("data-depth", "data-c-depth") : source.c_depth ?? source.depth;
    const depth = rawDepth != null && String(rawDepth).trim() !== "" ? Number(rawDepth) : NaN;
    return `${id ? ` data-dcbpv-native-id="${escapeText(id)}"` : ""}${parent ? ` data-dcbpv-native-parent="${escapeText(parent)}"` : ""}${root && root !== id && root !== parent ? ` data-dcbpv-native-root="${escapeText(root)}"` : ""}${Number.isInteger(depth) && depth >= 0 ? ` data-dcbpv-native-depth="${depth}"` : ""}`;
  }

  function previewHasPseudoReplyPrefix(body){
    if (!body) return false;
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeType === Node.ELEMENT_NODE && node.matches("img,video,iframe,.dcbpv-dccon,.coment_dccon_txt,.comment_dccon_txt")) return false;
      if (node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue || "")) {
        return /^ㄴ[ \t]+\S/.test((body.textContent || "").trimStart());
      }
    }
    return false;
  }

  function buildPreviewThreadModel(rows){
    const models = rows.map((row) => ({ row, depth: 0, source: "flat", nativeDepth: null }));
    const byId = new Map();
    const duplicateIds = new Set();
    models.forEach((model) => {
      const id = model.row.dataset.dcbpvNativeId;
      if (!id) return;
      if (byId.has(id)) duplicateIds.add(id);
      else byId.set(id, model);
    });
    duplicateIds.forEach((id) => byId.delete(id));
    const ownDepth = (model) => {
      const explicit = model.row.dataset.dcbpvNativeDepth;
      if (explicit !== undefined && Number.isInteger(Number(explicit)) && Number(explicit) >= 0) return Number(explicit);
      return model.row.classList.contains("reply") || model.row.querySelector(".reply_info") ? 1 : 0;
    };
    const depthOf = (model) => {
      if (model.nativeDepth !== null) return model.nativeDepth;
      const path = [];
      const seen = new Set();
      let current = model;
      while (current.nativeDepth === null) {
        if (seen.has(current)) {
          // Invalid native parent cycles cannot create an invented hierarchy.
          path.forEach((node) => { node.nativeDepth = ownDepth(node); node.ambiguousNative = true; });
          return model.nativeDepth;
        }
        seen.add(current);
        path.push(current);
        const parent = byId.get(current.row.dataset.dcbpvNativeParent);
        if (!parent) {
          current.nativeDepth = ownDepth(current);
          current.ambiguousNative = !!current.row.dataset.dcbpvNativeParent;
          break;
        }
        current = parent;
      }
      if (current.ambiguousNative) {
        path.forEach((node) => { node.nativeDepth = ownDepth(node); node.ambiguousNative = true; });
      } else {
        let depth = current.nativeDepth;
        for (let index = path.length - 1; index >= 0; index--) {
          if (path[index] !== current) path[index].nativeDepth = ++depth;
        }
      }
      return model.nativeDepth;
    };
    let root = null;
    models.forEach((model) => {
      const nativeDepth = depthOf(model);
      if (nativeDepth > 0) {
        model.depth = Math.min(nativeDepth, 3);
        model.source = "native";
        root = null; // Never infer a manual reply across an ambiguous native branch.
      } else if (model.ambiguousNative || model.row.classList.contains("deleted")) {
        root = null;
      } else if (previewHasPseudoReplyPrefix(model.row.querySelector(".dcbpv-comment-body"))) {
        if (root && !root.row.classList.contains("dcbpv-filter-hidden")) {
          model.depth = 1;
          model.source = "inferred";
        }
      } else {
        root = model;
      }
    });
    return models;
  }

  // Keep native rows (and their reveal controls) alive. An ambiguous thread
  // stays in server order, even if a later page introduces the ambiguity.
  const commentOrders = new WeakMap();
  function disposeCommentOrder(root){
    const section = root?.querySelector('.dcbpv-comments');
    const state = commentOrders.get(section);
    if (!state) return;
    state.select.onchange = null;
    commentOrders.delete(section);
  }
  function commentRowsInSourceOrder(list){
    const rows = [...list.querySelectorAll(':scope > .dcbpv-comment-item')];
    const state = commentOrders.get(list.closest('.dcbpv-comments'));
    if (!state?.sorted) return rows;
    for (const row of rows) if (!state.order.has(row)) state.order.set(row,state.serial++);
    return rows.sort((a,b)=>state.order.get(a)-state.order.get(b));
  }
  function refreshCommentOrder(section){
    if (!section) return;
    const list = section.querySelector('.dcbpv-comment-html > .dcbpv-comment-list');
    let state = commentOrders.get(section);
    if (!list || list.childElementCount < 2) {
      if (state) state.select.hidden = true;
      return;
    }
    if (!state) {
      const header = section.querySelector('.dcbpv-comments-header,.dcb-lite-comments-heading');
      if (!header) return;
      const select = document.createElement('select');
      select.className = 'dcbpv-order';
      select.setAttribute('aria-label','불러온 댓글 정렬');
      select.title = '불러온 댓글을 원댓글 번호순으로 정렬합니다. 답글은 원댓글과 함께 이동합니다.';
      for (const [label,value] of [['기본순','source'],['최신순','newest'],['등록순','oldest']]) {
        select.add(new Option(label,value));
      }
      select.style.cssText = 'font:12px system-ui;color:inherit;background:transparent;border:1px solid #94a3b8;border-radius:5px;padding:4px;max-width:100%;margin:0 4px';
      if (header.matches('h4')) header.after(select);
      else header.insertBefore(select,header.querySelector('.dcbpv-comments-actions'));
      state = {select,order:new WeakMap(),serial:0};
      commentOrders.set(section,state);
      select.onchange = ()=>refreshCommentOrder(section);
    }
    const {select,order} = state;
    const rows = [...list.querySelectorAll(':scope > .dcbpv-comment-item')];
    for (const row of rows) if (!order.has(row)) order.set(row,state.serial++);
    const original = state.sorted ? rows.slice().sort((a,b)=>order.get(a)-order.get(b)) : rows;
    const threads = [];
    const ids = new Set();
    let group;
    const clear = original.every(row=>{
      const {dcbpvNativeId:id,dcbpvNativeParent:parent,dcbpvNativeRoot:root,dcbThreadDepth:depth} = row.dataset;
      if (!/^[1-9]\d*$/.test(id || '') || ids.has(id)) return false;
      ids.add(id);
      if (parent || root || +depth>0 || +row.dataset.dcbpvNativeDepth>0 || previewCommentIsReplyRow(row)) {
        if (!group || parent && !group.members.has(parent) || root && root!==group.id) return false;
      } else {
        group = {id,members:new Set(),rows:[]};
        threads.push(group);
      }
      group.members.add(id);
      group.rows.push(row);
      return true;
    });
    if (!clear || threads.length<2) select.value = 'source';
    select.hidden = !clear || threads.length<2;
    if (!state.sorted && select.value === 'source') return;
    state.sorted = select.value !== 'source';
    const direction = select.value === 'newest' ? -1 : 1;
    if (state.sorted) threads.sort((a,b)=>direction*(a.id.length-b.id.length || a.id.localeCompare(b.id)));
    const target = state.sorted ? threads.flatMap(t=>t.rows) : original;
    if (target.every((row,i)=>row===rows[i])) return;
    const active = list.contains(document.activeElement) ? document.activeElement : null;
    const scroller = section.closest('.dcbpv-scroll,.dcb-lite-body');
    const top = scroller?.scrollTop;
    let cursor = rows[0];
    for (const row of target) {
      const sibling = row.nextElementSibling;
      const end = sibling?.matches('.dcbpv-filter-note') ? sibling : row;
      if (cursor===row) cursor=end.nextElementSibling;
      else {
        list.insertBefore(row,cursor);
        if (end!==row) list.insertBefore(end,cursor);
      }
    }
    active?.focus({preventScroll:true});
    if (scroller) scroller.scrollTop=top;
  }

  function updatePreviewThreadDesign(overlay){
    const list = overlay.querySelector(".dcbpv-comment-list");
    if (!list) return;
    const models = buildPreviewThreadModel(commentRowsInSourceOrder(list));
    models.forEach(({ row, depth, source }) => {
      if (row.dataset.dcbThreadSource !== source) row.dataset.dcbThreadSource = source;
      if (row.dataset.dcbThreadDepth !== String(depth)) row.dataset.dcbThreadDepth = String(depth);
      if (row.style.getPropertyValue("--dcb-thread-depth") !== String(depth)) row.style.setProperty("--dcb-thread-depth", String(depth));
    });
    const count = models.filter(({ row, depth }) => depth === 0 && !row.classList.contains("dcbpv-filter-hidden")).length;
    const label = overlay.querySelector(".dcbpv-thread-count");
    if (label) {
      const text = count ? `스레드 ${count}개` : "";
      if (label.textContent !== text) label.textContent = text;
      if (label.hidden !== !count) label.hidden = !count;
    }
  }

  function preparePreviewRow(overlay){
    overlay.querySelectorAll('.dcbpv-time').forEach((time) => {
      const fullTime=time.dataset.dcbpvFullTime||time.textContent.trim();
      const formatted=formatPreviewCommentTime(fullTime);
      if(time.title!==fullTime)time.title=fullTime;
      if(time.dataset.dcbpvFullTime!==fullTime)time.dataset.dcbpvFullTime=fullTime;
      if(time.textContent!==formatted)time.textContent=formatted;
    });
    overlay.querySelectorAll(".gall_writer,.ub-writer").forEach((writer) => globalThis.DCBWriterLayout?.normalize(writer));
  }

  function preparePreviewPresentation(overlay,addedRows){
    ensurePreviewFilterStyle();
    if (addedRows) addedRows.forEach(preparePreviewRow);
    else preparePreviewRow(overlay);
    updatePreviewThreadDesign(overlay);
  }

  function previewStatusCard(title, description, busy = true) {
    return `<div class="dcbpv-status-card${busy ? " dcbpv-inline-loading" : ""}" role="status" aria-live="polite" aria-atomic="true">${busy ? `<span class="dcbpv-status-dots" aria-hidden="true"><i></i><i></i><i></i></span>` : `<span class="dcbpv-status-symbol" aria-hidden="true">ⓘ</span>`}<span class="dcbpv-status-copy"><strong>${escapeText(title)}</strong><small>${escapeText(description)}</small></span></div>`;
  }

  function previewCommentHtml(data, commentsPending = false){
    const commentDebugLines = Array.isArray(data.commentDebug)
      ? data.commentDebug.slice(-4).map(commentDebugSummaryItem).filter(Boolean)
      : [];

    if (data.commentsHTML) {
      return `${data.commentsHTML}${commentsPending ? previewStatusCard("새 댓글을 확인하고 있어요", "먼저 표시된 댓글은 계속 읽으실 수 있어요.") : ""}`;
    }
    if (commentsPending) {
      return previewStatusCard("댓글을 준비하고 있어요", "본문은 계속 읽으셔도 좋아요. 준비되면 여기에 표시됩니다.");
    }
    if (ARTICLE_READ_NOTICES.has(data.commentStatus)) {
      return previewStatusCard("댓글 요청이 제한되었습니다", "잠시 후 원문에서 확인해 주세요.", false);
    }
    return `${previewStatusCard(data.commentError ? "댓글을 불러오지 못했어요" : "아직 표시할 댓글이 없어요", data.commentError ? "위의 새로고침으로 다시 시도하거나, 원문에서 확인해 주세요." : "댓글 쓰기로 대화에 참여할 수 있어요.", false)}${previewCommentDebugEnabled(data.url) && commentDebugLines.length ? `<small>${escapeText(commentDebugLines.join(" | "))}</small>` : ""}`;
  }

  function composerMessage(result){
    if ([403,429,503].includes(result?.status)) return `서버에서 요청을 제한했습니다 (${result.status}). 잠시 후 원문을 확인해 주세요.`;
    if (result?.code === 'comment-read-failed') {
      const action = result.operation === 'delete' ? '삭제' : '등록';
      return result.readIssue === 'invalid-response'
        ? `${action} 전 댓글 목록의 응답 형식을 확인하지 못했습니다. 첨부·입력 내용은 유지됩니다. 원문에서 댓글을 확인한 뒤 다시 눌러 주세요.`
        : `${action} 전 댓글 조회에 실패해 중단했습니다. 첨부·입력 내용은 유지됩니다. 연결을 확인한 뒤 다시 눌러 주세요.`;
    }
    if(result?.refreshFailed) return result.ok ? '삭제됐지만 목록을 갱신하지 못했습니다. 댓글을 새로고침해 주세요.' : '서버 응답 후 목록을 갱신하지 못해 등록 여부를 확인할 수 없습니다. 중복 등록 전에 원문을 확인해 주세요.';
    return ({authentication:'인증 영역에서 확인한 뒤 다시 눌러 주세요.', 'image-unavailable':'사이트에서 이미지 인증을 요청했지만 입력창을 열지 못했습니다. 초안을 복사한 뒤 원문에서 인증해 주세요.',
      'image-captcha':'자동입력 방지 코드를 확인해 주세요. 새 문제는 인증 이미지의 새로고침을 눌러 주세요.',
      input:'내용과 닉네임·비밀번호를 확인해 주세요.',target:'답글 대상의 원문 ID를 확인할 수 없습니다.',ownership:'본인 댓글의 삭제 권한을 확인할 수 없습니다.',
      rejected:'서버가 등록을 거절했습니다. 작성 권한과 입력 내용을 확인해 주세요.', 'delete-rejected':'삭제하지 못했습니다. 비밀번호·삭제 권한을 확인해 주세요.',
      uncertain:'처리 여부를 확인하지 못했습니다. 중복 요청 전에 원문을 확인해 주세요.',busy:'이미 처리 중입니다.',network:'연결하지 못했습니다. 입력 내용은 유지됩니다.',cancelled:'요청을 취소했습니다.'})[result?.code] || '원문 작성 폼을 불러오지 못했습니다. 원문에서 확인해 주세요.';
  }
  function savePreviewDraft(state=previewComposer){
    if(!state)return;
    state.drafts[state.target]=state.draft||'';
    previewDrafts.delete(state.key);
    previewDrafts.set(state.key,{drafts:{...state.drafts},target:state.target||'',uncertain:!!state.uncertain,
      editor:state.uncertain||state.submitting ? null : state.editorSnapshot});
    while(previewDrafts.size>CACHE_MAX_ENTRIES)previewDrafts.delete(previewDrafts.keys().next().value);
  }
  function suspendPreviewComposer(){
    const state=previewComposer;if(!state)return;
    state.cancelLoading?.();
    // A last native input event can still be queued when the user closes the preview.
    const input=state.resumeInput || (state.ready && state.frame.contentDocument?.querySelector(NATIVE_COMMENT_INPUT));
    if(input && !state.submitting){
      state.draft=input.value.slice(0,10000);
      state.target=input.dataset.dcbpvTarget ?? state.target;
    }
    if(state.ready && state.editorSnapshot)state.editorSnapshot.hadOwnedComments=state.owned.length>0;
    savePreviewDraft(state);clearTimeout(state.statusTimer);
    if(state.submitting){previewDrafts.get(state.key).uncertain=true;cache.delete(state.key);state.frame.dataset.dcbpvCancelled='1';}
    state.dismissPicker?.();
    state.frame.dispatchEvent(new Event('dcbpv-compose-dispose'));
    state.form.remove();previewComposer=null;
  }
  function syncComposerToggle(){
    const state=previewComposer;
    const button=document.querySelector(`#${OVERLAY_ID} [data-act='compose']`);
    if(!button)return;
    const expanded=!!state&&!state.collapsed;
    button.textContent=expanded?'입력창 접기':'댓글 쓰기';
    button.setAttribute('aria-label',expanded?'댓글 입력창 닫기':'댓글 입력창 열기');
    button.setAttribute('aria-expanded',String(expanded));button.setAttribute('aria-controls','dcbpv-composer');
    if(state){state.form.hidden=!expanded;syncComposerDock(state);}
  }
  function cancelPreviewComposer(){
    if(!previewComposer)return;
    previewComposer.collapsed=true;syncComposerToggle();
    document.querySelector(`#${OVERLAY_ID} [data-act='compose']`)?.focus();
  }
  function togglePreviewComposer(data){
    if(!previewComposer)return openPreviewComposer(data,undefined,{focus:true});
    previewComposer.collapsed=!previewComposer.collapsed;syncComposerToggle();
    if(!previewComposer.collapsed){
      previewComposer.startLoading?.();
      (previewComposer.resumeInput || previewComposer.frame.contentDocument?.querySelector(NATIVE_COMMENT_INPUT))?.focus({preventScroll:true});
    }
  }
  function updateComposerStatus(state,text){
    if(previewComposer!==state)return;
    clearTimeout(state.statusTimer);state.statusTimer=0;
    const status=state.form.querySelector('[role=status]');
    if(status.textContent!==text)status.textContent=text;
    const author = state.target && document.querySelector(`#${OVERLAY_ID} [data-dcbpv-native-id='${CSS.escape(state.target)}']`)?.dataset;
    const nick = author?.nick || `댓글 #${state.target}`;
    const ip = previewIpPrefix(author?.ip || '', {allowDateLike:true});
    const label = ip ? `${nick}(${ip})` : nick;
    state.form.querySelector('[data-composer-target]').textContent = state.target ? `↳ ${label}에게 답글` : '댓글 작성';
    state.form.querySelector('[data-act=compose-reply-cancel]').hidden=!state.target;
    state.form.querySelector('[data-act=compose-reply-cancel]').disabled=state.submitting;
    syncComposerDock(state);
  }
  function syncComposerDock(state){
    const overlay=document.getElementById(OVERLAY_ID),dock=!!state.target&&!state.collapsed;
    if(!overlay || (!dock && !state.form.classList.contains('dcbpv-docked')))return;
    const scroll=overlay.querySelector('.dcbpv-scroll'),top=scroll.scrollTop,slot=state.form.parentElement;
    if(dock&&!state.form.classList.contains('dcbpv-docked'))slot.style.minHeight=`${state.form.getBoundingClientRect().height}px`;
    state.form.classList.toggle('dcbpv-docked',dock);
    if(!dock)slot.style.minHeight='';
    overlay.querySelector('.dcbpv-panel').style.setProperty('--dcbpv-dock-bottom',`${overlay.querySelector('.dcbpv-actions').offsetHeight+8}px`);
    overlay.querySelectorAll('[data-dcbpv-reply-active]').forEach(row=>row.removeAttribute('data-dcbpv-reply-active'));
    if(dock)overlay.querySelector(`[data-dcbpv-native-id='${CSS.escape(state.target)}']`)?.setAttribute('data-dcbpv-reply-active','');
    scroll.scrollTop=top;
  }
  function showPreviewSavedDraft(state){
    if(!state.draft||state.resumeInput||state.form.querySelector('.dcbpv-saved-draft'))return;
    const input=document.createElement('textarea');input.className='dcbpv-saved-draft';input.readOnly=true;input.rows=4;
    input.setAttribute('aria-label','보존된 댓글 초안');input.value=state.draft;state.frame.hidden=true;state.form.insertBefore(input,state.frame.parentNode===state.form?state.frame:state.form.querySelector('.dcbpv-compose-actions'));
  }
  function applyComposerMetadata(state,result,{newRows=false}={}){
    if(typeof result.inlineCounter==='boolean')state.form.querySelector('[data-composer-count]').hidden=result.inlineCounter;
    if(result.targets)state.targets=result.targets;
    const previousOwned=state.owned;
    if(result.owned)state.owned=result.owned;
    if(result.maxLength)state.maxLength=result.maxLength;
    if(result.dates)state.dates=result.dates;
    const overlay=document.getElementById(OVERLAY_ID);
    const times=new Map();
    if(result.dates?.length)overlay?.querySelectorAll('[data-dcbpv-native-id]').forEach(row=>{
      const time=row.querySelector('.dcbpv-time');if(time)times.set(row.dataset.dcbpvNativeId,time);
    });
    for(const entry of result.dates||[]){
      if(!/^\d+$/.test(entry.id)||!/^\d{4}[-.]/.test(entry.date))continue;
      const time=times.get(entry.id);
      if(time&&time.dataset.dcbpvFullTime!==entry.date){time.dataset.dcbpvFullTime=entry.date;time.textContent=formatPreviewCommentTime(entry.date);time.title=entry.date;}
    }
    if(!overlay)return;
    if (clockRoot === overlay && times.size) updateCommentClock();
    if(newRows){
      decoratePreviewReplyActions(overlay);
    }else if(previousOwned.length || state.owned.length){
      const owned=new Set(state.owned);
      for(const reply of overlay.querySelectorAll('.dcbpv-comment-actions > [data-act=compose-reply]')){
        syncPreviewDeleteButton(reply,owned);
      }
    }
  }
  function syncPreviewDeleteButton(reply,owned){
    const id=reply.dataset.target;
    let remove=reply.parentElement.querySelector('[data-act=compose-delete]');
    if(!owned.has(id)){
      remove?.remove();
      return;
    }
    if(!remove){
      remove=document.createElement('button');
      remove.type='button';remove.className='dcbpv-delete-button';remove.dataset.act='compose-delete';
      remove.dataset.target=id;remove.textContent='×';remove.title='내 댓글 삭제';remove.setAttribute('aria-label','내 댓글 삭제');
      reply.after(remove);
    }
    if(remove.dataset.target!==id)remove.dataset.target=id;
    if(remove.disabled!==!!previewComposer?.submitting)remove.disabled=!!previewComposer?.submitting;
  }
  function decoratePreviewReplyActions(overlay, addedRows = null){
    const rows=[...overlay.querySelectorAll('.dcbpv-comment-item')];
    const counts=new Map(), owned=new Set(previewComposer?.owned || []);
    for(const row of rows){const id=row.dataset.dcbpvNativeId;counts.set(id,(counts.get(id)||0)+1);}
    // Existing controls only need revisiting when an appended ID is duplicated.
    const affected = addedRows ? new Set([...addedRows, ...rows.filter(row => counts.get(row.dataset.dcbpvNativeId) > 1)]) : rows;
    affected.forEach(row=>{
      const id=row.dataset.dcbpvNativeId;
      if (id && counts.get(id) === 1) uniqueCommentIds.set(row,id);
      else uniqueCommentIds.delete(row);
      const meta=row.querySelector(':scope > .dcbpv-comment-meta');
      if(!meta)return;
      let actions=meta.querySelector(':scope > .dcbpv-comment-actions');
      if(!actions){
        // Older comment HTML has a bare date beside its author.
        const time=meta.querySelector(':scope > .dcbpv-time,:scope > .gall_writer + span:not([class]),:scope > strong + span:not([class])');
        actions=document.createElement('span');
        actions.className='dcbpv-comment-actions';
        meta.appendChild(actions);
        if(time){time.classList.add('dcbpv-time');actions.appendChild(time);}
      }
      let reply=actions.querySelector('[data-act=compose-reply]');
      if(!/^[1-9]\d*$/.test(id||'')||row.matches('.deleted,.dory')||counts.get(id)!==1){
        reply?.remove();actions.querySelector('[data-act=compose-delete]')?.remove();return;
      }
      if(!reply){
        reply=document.createElement('button');reply.type='button';reply.className='dcbpv-reply-button';
        reply.dataset.act='compose-reply';reply.textContent='답글';actions.appendChild(reply);
      }
      if(reply.dataset.target!==id)reply.dataset.target=id;
      const label=`${row.dataset.nick||'이 댓글'}에게 답글`;
      if(reply.getAttribute('aria-label')!==label)reply.setAttribute('aria-label',label);
      syncPreviewDeleteButton(reply,owned);
    });
  }
  function loadComposerFrame(state) {
    const { frame, form } = state;
    return new Promise(resolve => {
      let probe, watchedDocument;
      const settle = ready => {
        clearTimeout(timer);
        cancelAnimationFrame(probe);
        watchedDocument?.removeEventListener('DOMContentLoaded', onReady);
        frame.removeEventListener('load', onReady);
        state.cancelLoading = null;
        resolve(ready);
      };
      const onReady = () => settle(true);
      const timer = setTimeout(() => settle(false), 12000);
      // Navigation replaces about:blank. Listen on the new document so deferred
      // editor scripts finish without waiting for unrelated article images.
      const watchDocument = () => {
        const doc = frame.contentDocument;
        if (!doc || doc.URL === 'about:blank') {
          probe = requestAnimationFrame(watchDocument);
          return;
        }
        const nav = frame.contentWindow.performance.getEntriesByType('navigation')[0];
        if (doc.readyState === 'complete' || nav?.domContentLoadedEventEnd > 0) {
          onReady();
          return;
        }
        watchedDocument = doc;
        doc.addEventListener('DOMContentLoaded', onReady, {once: true});
      };
      state.cancelLoading = () => settle(false);
      frame.addEventListener('load', onReady, {once: true});
      frame.src = state.url.split('#')[0];
      const placeholder = form.querySelector('.dcbpv-editor-placeholder');
      if (state.resumeInput) placeholder.after(frame);
      else placeholder.replaceWith(frame);
      watchDocument();
    });
  }

  function restoreComposerInput(state) {
    const placeholder = state.form.querySelector('.dcbpv-editor-placeholder');
    const input = document.createElement('textarea');
    input.className = 'dcbpv-resume-input';
    input.placeholder = '댓글을 입력하세요';
    input.setAttribute('aria-label', '댓글 내용');
    input.maxLength = state.editorSnapshot.maxLength;
    input.value = state.draft;
    const toolsButton = document.createElement('button');
    toolsButton.className = 'dcbpv-btn';
    toolsButton.type = 'button';
    toolsButton.textContent = '디시콘 · 등록 도구 열기';
    placeholder.append(input, toolsButton);
    state.resumeInput = input;
    const wake = () => state.startLoading?.();
    toolsButton.addEventListener('click', () => { input.focus({preventScroll:true}); wake(); });
    input.addEventListener('focus', wake);
    input.addEventListener('input', () => { state.draft = input.value; wake(); });
    input.addEventListener('compositionstart', () => { state.composing = true; });
    input.addEventListener('compositionend', () => { state.composing = false; });
  }

  async function handoffComposerInput(state) {
    const input = state.resumeInput;
    if (state.composing) {
      // Replacing a focused textarea mid-composition loses the final Korean syllable.
      await new Promise(resolve => {
        let timer;
        const afterCommit = () => { timer = setTimeout(finish, 0); };
        const finish = () => {
          clearTimeout(timer);
          input.removeEventListener('compositionend', afterCommit);
          state.cancelLoading = null;
          resolve();
        };
        state.cancelLoading = finish;
        input.addEventListener('compositionend', afterCommit, {once:true});
      });
    }
    if (previewComposer !== state) return;
    const native = state.frame.contentDocument.querySelector(NATIVE_COMMENT_INPUT);
    const focused = document.activeElement === input;
    native.value = state.draft = input.value;
    native.dispatchEvent(new Event('input', {bubbles:true}));
    native.setSelectionRange(input.selectionStart, input.selectionEnd, input.selectionDirection);
    state.frame.style.visibility = 'visible';
    input.parentElement.remove();
    state.resumeInput = null;
    if (focused) native.focus({preventScroll:true});
  }

  let previewComposerObserver = null;
  function armPreviewComposer(data, overlay) {
    previewComposerObserver?.disconnect();
    const slot = overlay.querySelector(".dcbpv-composer-slot");
    syncComposerToggle();
    const saved = previewDrafts.get(previewCacheKey(data.url));
    // Drafts can paint immediately. The native editor has its own loading gate.
    if (saved?.target || saved?.editor || typeof IntersectionObserver !== "function") {
      void openPreviewComposer(data);
      return;
    }
    previewComposerObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting) && overlay.isConnected && !document.hidden) {
        // The bottom of a partial page is not the end of the thread. Scrolling
        // through paged comments must not start the native article/editor iframe.
        if (commentsObserver || currentPreviewData?.commentsPending || overlay.querySelector(".dcbpv-comment-html > button")) return;
        void openPreviewComposer(data);
      }
    }, { root: slot.closest(".dcbpv-scroll"), rootMargin: "200px 0px" });
    previewComposerObserver.observe(slot);
  }
  async function openPreviewComposer(data,target,{focus=false}={}){
    previewComposerObserver?.disconnect();
    previewComposerObserver = null;
    const key=previewCacheKey(data.url);
    const stateBefore=previewComposer;
    if(stateBefore?.key===key){
      const state=stateBefore;
      if(state.submitting)return;
      // A reply click must start an offscreen editor immediately and wait for
      // its one preparation before selecting the native reply target.
      if(!state.ready&&state.loading){
        state.startLoading?.();await state.loading;
        if(previewComposer!==state)return;
        if(!state.ready){
          if(target==='' && state.target && !state.uncertain){
            suspendPreviewComposer();
            return openPreviewComposer(data,'',{focus});
          }
          return;
        }
      }
      const readingScroll=state.form.closest('.dcbpv-scroll'),readingTop=readingScroll?.scrollTop;
      if(target!==undefined&&target!==state.target){
        if(target&&!state.targets.some(row=>row.id===target)){updateComposerStatus(state,composerMessage({code:'target'}));return;}
        const result=await sendRuntimeFetchMessage({type:'dcb.previewComment',operation:'select',url:state.url,key:state.token,target,draft:state.drafts[target]||''}).catch(()=>null);
        if(previewComposer!==state)return;
        if(!result?.ok){updateComposerStatus(state,composerMessage(result));return;}
        state.target=target;state.draft=state.drafts[target]||'';applyComposerMetadata(state,result);
      }
      state.collapsed=false;syncComposerToggle();updateComposerStatus(state,'');
      if(focus)state.frame.contentDocument?.querySelector(NATIVE_COMMENT_INPUT)?.focus({preventScroll:true});
      if(target!==undefined&&readingScroll){
        readingScroll.scrollTop=readingTop;
      }
      return;
    }
    suspendPreviewComposer();
    const saved=previewDrafts.get(key)||{};
    const initialTarget=target??saved.target??'';
    const state=previewComposer={key,url:data.url,target:initialTarget,draft:saved.drafts?.[initialTarget]||'',drafts:{...(saved.drafts||{})},uncertain:saved.uncertain,
      editorSnapshot:!saved.uncertain && saved.editor?.expiresAt>Date.now() ? saved.editor : null,
      ready:false,submitting:false,targets:[],owned:[],collapsed:false,token:crypto.randomUUID()};
    const form=state.form=document.createElement('div');form.className='dcbpv-composer';form.id='dcbpv-composer';form.dataset.preparing='';
    form.innerHTML=`<div class="dcbpv-compose-heading"><strong data-composer-target>댓글 작성</strong><button class="dcbpv-btn" type="button" data-act="compose-reply-cancel" hidden>답글 취소</button><button type="button" data-act="compose-cancel" aria-label="댓글 입력창 접기" title="접기"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button><span class="dcbpv-compose-progress" aria-hidden="true"><span class="dcbpv-status-dots"><i></i><i></i><i></i></span><span>댓글 작성 도구를 준비하고 있어요</span></span></div>
      <div class="dcbpv-editor-placeholder" aria-hidden="true"></div>
      <div class="dcbpv-compose-actions"><span data-composer-count></span><a target="_blank" rel="noopener noreferrer">원문에서 댓글 작성</a></div><p role="status" aria-live="polite" aria-atomic="true"></p>`;
    form.querySelector('a').href=`${data.url.split('#')[0]}#focus_cmt`;
    document.querySelector(`#${OVERLAY_ID} .dcbpv-composer-slot`)?.replaceChildren(form);
    if(state.editorSnapshot)restoreComposerInput(state);
    syncComposerToggle();updateComposerStatus(state,state.resumeInput?'':'댓글 작성 도구를 준비하고 있어요. 잠시만 기다려 주세요.');
    const frame=state.frame=document.createElement('iframe');frame.dataset.dcbpvComposeFrame=state.token;frame.title='DCinside 댓글 작성 및 인증';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin');frame.setAttribute('scrolling','no');frame.style.visibility='hidden';
    let finishLoading;
    state.loading=new Promise(resolve=>{finishLoading=resolve;});
    try{
      // Do not load a second full article (scripts, media and authentication)
      // during first paint while its composer is still below the viewport.
      const shouldLoad=await new Promise(resolve=>{
        let settled=false,observer;
        const settle=value=>{if(settled)return;settled=true;observer?.disconnect();state.startLoading=null;state.cancelLoading=null;resolve(value);};
        state.startLoading=()=>settle(true);state.cancelLoading=()=>settle(false);
        if(focus||state.target){settle(true);return;} // A restored reply is already docked outside the scroll area.
        // Restore native reply and deletion controls automatically when needed.
        if(state.resumeInput&&!state.editorSnapshot.hadOwnedComments)return;
        if(typeof IntersectionObserver!=='function'){settle(true);return;}
        observer=new IntersectionObserver(entries=>{
          if(entries.some(entry=>entry.isIntersecting))settle(true);
        },{root:form.closest('.dcbpv-scroll'),rootMargin:'200px 0px'});
        observer.observe(form);
      });
      if(!shouldLoad||previewComposer!==state)return;
      if(state.resumeInput)updateComposerStatus(state,'등록 도구를 불러오는 중…');
      // Give the already-rendered preview a paint before starting native scripts.
      await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
      if(previewComposer!==state)return;
      if(!await loadComposerFrame(state)||previewComposer!==state)return;
      if(state.uncertain){showPreviewSavedDraft(state);updateComposerStatus(state,composerMessage({code:'uncertain'}));return;}
      const result=await sendRuntimeFetchMessage({type:'dcb.previewComment',operation:'prepare',url:state.url,key:state.token,target:state.target,draft:state.draft});
      if(previewComposer!==state)return;
      if(!result?.ok){showPreviewSavedDraft(state);updateComposerStatus(state,composerMessage(result));return;}
      if(state.resumeInput)await handoffComposerInput(state);
      if(previewComposer!==state)return;
      state.editorSnapshot={maxLength:result.maxLength,expiresAt:Date.now()+CACHE_TTL};
      // A presentation/metadata error must not leave a prepared native editor
      // invisible. Only apply its measured height after preparation succeeds.
      state.ready=true;delete form.dataset.preparing;frame.style.visibility='visible';frame.style.height=`${state.editorHeight||140}px`;
      updateComposerStatus(state,result.authMessage||'');applyComposerMetadata(state,result);
      if(focus)frame.contentDocument?.querySelector(NATIVE_COMMENT_INPUT)?.focus({preventScroll:true});
    }catch(_){updateComposerStatus(state,composerMessage(null));}
    finally{
      finishLoading();
      if(previewComposer===state&&!state.ready){
        state.editorSnapshot=null;
        delete form.dataset.preparing;frame.hidden=true;frame.style.height='140px';
        if(state.resumeInput)state.resumeInput.parentElement.querySelector('button')?.remove();
        else showPreviewSavedDraft(state);
        if(['댓글 작성 도구를 준비하고 있어요. 잠시만 기다려 주세요.','등록 도구를 불러오는 중…'].includes(form.querySelector('[role=status]').textContent))updateComposerStatus(state,composerMessage(null));
      }
    }
  }
  async function openPreviewDelete(target){
    const state=previewComposer;if(!state||state.submitting||!state.owned.includes(target))return;
    state.collapsed=false;syncComposerToggle();
    const result=await sendRuntimeFetchMessage({type:'dcb.previewComment',operation:'delete',url:state.url,key:state.token,target}).catch(()=>null);
    if(previewComposer!==state)return;
    if(!result?.ok)updateComposerStatus(state,composerMessage(result));
    else{state.form.scrollIntoView({block:'nearest'});state.frame.contentDocument?.querySelector('[data-dcbpv-delete-confirm]')?.focus({preventScroll:true});}
  }
  function showComposerPicker(state) {
    const {form, frame} = state;
    const scroll = form.closest('.dcbpv-scroll');
    const panel = form.closest('.dcbpv-panel');
    const root = frame.contentDocument.documentElement;
    // Keep the same live iframe. Its editor stays aligned with this spacer,
    // while its native dialog can extend beyond the editor's bounds.
    const space = document.createElement('div');
    space.className = 'dcbpv-editor-space';
    space.style.height = frame.offsetHeight + 'px';
    const place = () => {
      const area = panel.getBoundingClientRect();
      const rect = space.getBoundingClientRect();
      Object.assign(frame.style, {
        left:area.left+'px', top:area.top+'px', width:area.width+'px', height:area.height+'px'
      });
      root.style.setProperty('--editor-x', (rect.left-area.left)+'px');
      root.style.setProperty('--editor-y', (rect.top-area.top)+'px');
      root.style.setProperty('--editor-width', rect.width+'px');
      const above = form.getBoundingClientRect().top - area.top - 12;
      const dialogHeight = root.querySelector('#dcbpv-picker-dialog')?.offsetHeight || 0;
      root.style.setProperty('--picker-offset', (above > dialogHeight+16 ? area.height-above : 0)+'px');
    };
    const top = scroll.scrollTop;
    const observer = new ResizeObserver(place);
    state.pickerOpen = true;
    state.dismissPicker = () => {
      observer.disconnect();
      scroll.removeEventListener('scroll',place);
      frame.removeAttribute('popover');
      for (const prop of ['left','top','width']) frame.style.removeProperty(prop);
      frame.style.height = space.style.height;
      space.remove();
      form.classList.remove('dcbpv-picker-open');
      scroll.scrollTop = top;
      state.pickerOpen = false;
      state.dismissPicker = null;
    };
    form.classList.add('dcbpv-picker-open');
    frame.before(space);
    frame.setAttribute('popover','manual');
    frame.showPopover();
    scroll.scrollTop = top;
    place();
    observer.observe(panel);
    observer.observe(space);
    const dialog = root.querySelector('#dcbpv-picker-dialog');
    if (dialog) observer.observe(dialog);
    scroll.addEventListener('scroll',place,{passive:true});
  }
  window.addEventListener('message',event=>{
    const state=previewComposer,payload=event.data;
    if(!state||event.source!==window||event.origin!==location.origin||payload?.type!=='dcb.previewComment.event'||payload.key!==state.token)return;
    if(payload.kind==='escape'){closePreview();return;}
    if(payload.kind==='picker'){
      const open=payload.open===true;
      if (open && !state.pickerOpen) showComposerPicker(state);
      if (!open) state.dismissPicker?.();
      if (open && Number.isFinite(payload.height) && payload.height >= 180 && payload.height <= 620) {
        state.frame.contentDocument.documentElement.style.setProperty('--picker-height', (payload.height+24)+'px');
      }
      return;
    }
    if(payload.kind==='size'){if(Number.isFinite(payload.height)&&payload.height>=100&&payload.height<2000){state.editorHeight=payload.height;if(state.ready&&!state.pickerOpen)state.frame.style.height=`${payload.height}px`;}return;}
    if(payload.kind==='auth'){
      // The native widget may expire immediately after a successful submission.
      // Its inline state must not replace the submission receipt.
      if (!payload.passive || (!state.submitting && !state.statusTimer)) updateComposerStatus(state,String(payload.message||''));
      return;
    }
    if(payload.kind==='metadata'){if(payload.metadata?.ok)applyComposerMetadata(state,payload.metadata);return;}
    if(payload.kind==='draft'){
      if(state.resumeInput)return; // Native prepare may echo the draft captured before the user finished typing.
      state.target=String(payload.target||'');state.draft=String(payload.draft||'').slice(0,10000);savePreviewDraft(state);
      state.form.querySelector('[data-composer-count]').textContent=`${state.draft.length}${state.maxLength?` / ${state.maxLength}`:''}자`;return;
    }
    if(payload.kind==='submitting'){state.submitting=true;savePreviewDraft(state);updateComposerStatus(state,payload.operation==='delete'?'삭제 중…':'전송 중…');return;}
    if(payload.kind!=='result')return;
    const result=payload.result;state.submitting=false;
    if(result?.ok||result?.code==='uncertain')cache.delete(state.key);
    const data=currentPreviewData;
    const replacesList=result?.ok&&data&&previewCacheKey(data.url)===state.key
      &&Array.isArray(result.comments)&&Number.isFinite(result.total);
    if(!replacesList)applyComposerMetadata(state,result||{});
    if(!result?.ok){if(result.operation!=='delete')state.uncertain=result?.code==='uncertain';savePreviewDraft(state);updateComposerStatus(state,composerMessage(result));return;}
    if(result.operation!=='delete'){state.drafts[state.target]='';state.draft='';state.target='';previewDrafts.delete(state.key);}
    if(replacesList){
      previewRequestVersion+=1;activeAbort?.abort();data.commentsHTML=commentRecordsToHtml(result.comments,data.url);data.commentTitle=`댓글 ${result.total}개`;data.commentError='';updatePreviewComments(data,result);
    }
    updateComposerStatus(state,result.refreshFailed?composerMessage(result):result.operation==='delete'?'댓글을 삭제했습니다.':'등록된 댓글을 확인했습니다.');
    if(!result.refreshFailed)state.statusTimer=setTimeout(()=>{if(previewComposer===state)updateComposerStatus(state,'');},3500);
  });


  function mountCommentPage(root, html, overlay, data, previousCount) {
    commentPageObserver?.disconnect();
    commentPageObserver = null;
    if (html.length < COMMENT_PAGE_THRESHOLD) { root.innerHTML = html; return; }
    const template = document.createElement("template");
    const offsets = commentRowIndexes.get(html)?.offsets;
    let list;
    if (!offsets) {
      template.innerHTML = html;
      list = template.content.firstElementChild;
      if (!list?.matches(".dcbpv-comment-list") || template.content.childElementCount !== 1 || list.children.length <= 80) {
        root.replaceChildren(template.content);
        return;
      }
    }
    const visible = list ? list.cloneNode(false) : document.createElement("div");
    if (!list) visible.className = "dcbpv-comment-list";
    const more = document.createElement("button");
    more.type = "button";
    more.className = "dcbpv-btn";
    more.textContent = "댓글 더 보기";
    root.replaceChildren(visible, more);
    let index = 0;
    function append(limit) {
      const fragment = document.createDocumentFragment(), added = [];
      if (offsets) template.innerHTML = html.slice(offsets[index], offsets[Math.min(index + limit, offsets.length - 1)]);
      const source = list || template.content;
      while (source.firstElementChild && added.length < limit) {
        const row = source.firstElementChild;
        row.dataset.dcbpvIndex = String(index++);
        added.push(row);
        fragment.append(row);
      }
      visible.append(fragment);
      if (offsets ? index >= offsets.length - 1 : !list.firstElementChild) {
        commentPageObserver?.disconnect();
        commentPageObserver = null;
        more.remove();
      }
      return added;
    }
    append(Math.max(80, previousCount));
    if (!more.isConnected) return;
    const next = (limit = 80) => {
      if (!more.isConnected || currentPreviewData !== data) return;
      const added = append(limit);
      if (previewComposer?.ready) applyComposerMetadata(previewComposer, {dates:previewComposer.dates}, {newRows:true});
      else decoratePreviewReplyActions(overlay, added);
      for (const row of added) {
        const time = row.querySelector(".dcbpv-time");
        if (time && !time.dataset.dcbpvFullTime) {
          time.dataset.dcbpvFullTime = time.title = time.textContent.trim();
          time.textContent = formatPreviewCommentTime(time.title);
        }
        row.querySelectorAll(".gall_writer,.ub-writer").forEach(writer => globalThis.DCBWriterLayout?.normalize(writer));
      }
      settlePreviewMedia(root, data.fetchedUrl || data.url, data.url, activePreviewTrace, added);
      void applyPreviewFeatureBridge(overlay, data, activePreviewTrace, added);
      emitPreviewContent(root, added);
      if (!more.isConnected && !previewComposer) armPreviewComposer(data, overlay);
    };
    more.onclick = () => next();
    if (typeof IntersectionObserver === "function") {
      commentPageObserver = new IntersectionObserver(entries => {
        // Automatic paging shares a frame with wheel input and media decoding.
        // Keep each automatic commit small; explicit "more" still adds 80.
        if (!document.hidden && entries.some(entry => entry.isIntersecting)) next(16);
      }, { root: overlay.querySelector(".dcbpv-scroll"), rootMargin: "300px 0px" });
      commentPageObserver.observe(more);
    }
  }

  function markCommentIdentity(row,author,added){
    const actions = row.querySelector(':scope > .dcbpv-comment-meta > .dcbpv-comment-actions');
    if (!actions || row.classList.contains('deleted') || actions.querySelector('.dcbpv-comment-badge')) return;
    const labels = [];
    if (author && previewUidToken(row.dataset.uid) === author) labels.push('글쓴이');
    if (added?.has(row.dataset.dcbpvNativeId)) labels.push('새 댓글');
    if (!labels.length) return;
    const badge = row.ownerDocument.createElement('span');
    badge.className = 'dcbpv-comment-badge';
    badge.textContent = labels.join(' · ');
    actions.prepend(badge);
  }

  function freshCommentIds(data,html){
    // A partially loaded page cannot establish which older IDs were absent.
    if (!Number.isSafeInteger(data.commentTotal) || data.commentError ||
        actualCommentItemCountFromHtml(data.commentsHTML) !== data.commentTotal) return new Set();
    const template = document.createElement('template');
    const ids = value => {
      template.innerHTML = value || '';
      return [...template.content.querySelectorAll('.dcbpv-comment-list > .dcbpv-comment-item')]
        .map(row=>row.dataset.dcbpvNativeId);
    };
    const previous = new Set(ids(data.commentsHTML));
    const added = new Set(),seen=new Set();
    for (const id of ids(html)) {
      if (!id || seen.has(id) || (previous.has(id) && !(reading.commentTools && newCommentIds.get(data)?.has(id)))) added.delete(id);
      else added.add(id);
      seen.add(id);
    }
    return added;
  }

  function canAutoRefreshComments(overlay){
    if (!reading.commentAuto || previewComposer?.submitting || previewComposer?.draft || previewComposer?.pickerOpen) return false;
    const section = overlay.querySelector('.dcbpv-comments');
    if (!section || section.contains(document.activeElement)) return false;
    const selection = window.getSelection();
    return !selection || selection.isCollapsed || !selection.rangeCount || !selection.getRangeAt(0).intersectsNode(section);
  }

  async function refreshPreviewComments(data,button,automatic = false){
    const request = commentReads.get(data);
    if (request?.busy || activeOpenPromise || !button.isConnected || document.hidden) return;
    let status = button.parentElement.querySelector('[role=status]');
    if (!status) {
      status = document.createElement('span');
      status.setAttribute('role','status');
      button.before(status);
    }
    if (!request || Date.now() >= request.expires || ARTICLE_READ_NOTICES.has(data.commentStatus)) {
      status.textContent = '원문에서 최신 댓글을 확인해 주세요.';
      return;
    }
    const version = previewRequestVersion;
    const controller = new AbortController();
    activeAbort = controller;
    const current = () => version === previewRequestVersion && currentPreviewData === data &&
      button.isConnected && !controller.signal.aborted;
    request.busy = true;
    button.setAttribute('aria-disabled','true');
    status.textContent = '댓글을 불러오는 중…';
    controller.signal.addEventListener('abort',() => {
      if (button.isConnected) status.textContent = '댓글 갱신을 취소했습니다.';
    },{once:true});
    try {
      const result = await fetchCommentsFromEndpoint(data.url,null,controller.signal,'reload',{info:request.info,single:true});
      if (!current()) return;
      if (!result.html && result.total !== 0) throw new Error('댓글 응답 오류');
      // Identical responses must not replace live rows (media, selection and scroll).
      if (data.commentsHTML === result.html && data.commentTotal === result.total && !data.commentError && !data.commentStatus) {
        status.textContent = '댓글을 갱신했습니다. (변경 없음)';
        return;
      }
      // The reader may have started selecting or composing during the request.
      if (automatic && !canAutoRefreshComments(button.closest('#' + OVERLAY_ID))) {
        status.textContent = '';
        return;
      }
      if (request.badges) newCommentIds.set(data,freshCommentIds(data,result.html));
      else newCommentIds.delete(data);
      data.commentsHTML = result.html;
      data.commentTotal = result.total;
      data.commentTitle = previewCommentTitle(result.total);
      data.commentError = '';
      data.commentStatus = 0;
      const key = previewCacheKey(data.url);
      const entry = cache.get(key);
      if (entry?.data === data) {
        if (result.total !== null && actualCommentItemCountFromHtml(result.html) >= result.total) {
          writePreviewCache(data.url,data,entry.time);
        } else {
          cache.delete(key);
        }
      }
      liteCache.delete(previewCacheKey(data.url));
      updatePreviewComments(data);
      status.textContent = '댓글을 갱신했습니다.';
    } catch (error) {
      if (!current()) return;
      data.commentStatus = Number(error?.status || 0);
      if (ARTICLE_READ_NOTICES.has(data.commentStatus)) {
        if ([401,403,404,410].includes(data.commentStatus)) {
          data.commentsHTML = '';
          data.commentError = '댓글 접근 제한';
          data.commentTotal = null;
          data.commentTitle = '댓글';
          liteCache.delete(previewCacheKey(data.url));
          updatePreviewComments(data);
        }
        status.textContent = '댓글 요청이 제한되었습니다. 원문에서 확인해 주세요.';
      } else {
        status.textContent = '댓글을 갱신하지 못했습니다.';
      }
    } finally {
      request.busy = false;
      button.removeAttribute('aria-disabled');
      if (activeAbort === controller) activeAbort = null;
    }
  }

  function updatePreviewComments(data,composerResult,{refreshArticle = false, settings} = {}){
    const overlay = document.getElementById(OVERLAY_ID);
    if (!overlay || overlay.dataset.dcbpvUrl !== data.url) return false;

    mergePreviewRecommendationCounts(data);
    currentPreviewData = data;
    if (Number.isSafeInteger(composerResult?.total) && composerResult.total >= 0) data.commentTotal = composerResult.total;
    if (Number.isSafeInteger(data.commentTotal) && data.commentTotal >= 0) data.commentTitle = `댓글 ${data.commentTotal.toLocaleString("ko-KR")}개`;
    const commentsSection = overlay.querySelector(".dcbpv-comments");
    const commentRoot = commentsSection?.querySelector(".dcbpv-comment-html");
    const commentTitle = commentsSection?.querySelector(".dcbpv-comments-title");
    if (!commentsSection || !commentRoot) return false;
    if (commentTitle) commentTitle.textContent = data.commentTitle || "댓글";
    const scroller = overlay.querySelector('.dcbpv-scroll');
    const scrollTop = scroller?.scrollTop;
    const previousCount = commentRoot.querySelectorAll(".dcbpv-comment-item[data-dcbpv-index]").length;
    mountCommentPage(commentRoot, previewCommentHtml(data, data.commentsPending), overlay, data, previousCount);
    delete commentRoot.dataset.dcbpvFiltered;
    delete commentRoot.dataset.dcbpvOriginalHtml;
    // Apply ownership and timestamps to the new rows, once.
    if(composerResult&&previewComposer)applyComposerMetadata(previewComposer,composerResult,{newRows:true});
    else decoratePreviewReplyActions(overlay);
    // The filter pass computes thread depths and counts once the hidden rows are known.
    preparePreviewRow(refreshArticle ? overlay : commentsSection);
    const trace = activePreviewTrace;
    settlePreviewMedia(commentRoot, data.fetchedUrl || data.url, data.url, trace);
    // A pending first pass must still finish filtering the title and body.
    // Otherwise only the replaced comments need to be hidden and processed.
    const fullPass = refreshArticle || overlay.querySelector(".dcbpv-title[data-dcbpv-filter-pending],.dcbpv-article[data-dcbpv-filter-pending]");
    applyPreviewFeatureBridge(overlay, data, trace, null, {commentRoot:fullPass ? null : commentRoot, settings});
    emitPreviewContent(commentRoot);
    if (!previewComposer) armPreviewComposer(data, overlay);
    if (scroller) scroller.scrollTop = scrollTop;
    return true;
  }

  // Keep the list document alive. Only revisit entries opened in this document.
  const reading = {
    boardKeys:false, boardKeyMap:'jkrpm', previewHistory:false, previewLeft:false,
    previewRow:false, previewNoMedia:false, previewRemember:false, previewSplit:false,
    previewWide:false, previewContinuous:false, previewPrefetch:false, previewTabs:false, commentTools:false, commentAuto:false
  };
  const positions = new Map();
  let splitQuery="";
  const recent = new Map();
  const listSession = Date.now().toString(36)+Math.random().toString(36).slice(2);
  let commentTimer = 0;
  let selectedLink = null;
  function forgetSelection(){
    selectedLink?.removeAttribute('data-dcb-selected');
    selectedLink = null;
  }
  function syncReading(values){
    Object.assign(reading,values);
    if (!reading.boardKeys) forgetSelection();
    if (!reading.previewRemember) positions.clear();
    if (!reading.previewTabs) recent.clear();
    if (!reading.commentAuto) {clearTimeout(commentTimer);commentTimer=0;}
    if (!reading.previewHistory && history.state?.dcbPreview === listSession) return closePreview();
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay && currentPreviewData) setupReading(overlay,currentPreviewData);
  }
  function rememberScroll(){
    sequence?.abort();
    clearTimeout(commentTimer);
    commentTimer=0;
    if (!reading.previewRemember || !currentPreviewData) return;
    const node = document.querySelector('#'+OVERLAY_ID+' .dcbpv-scroll');
    if (!node) return;
    positions.set(previewCacheKey(currentPreviewData.url)+fullPreviewMode,node.scrollTop);
    if (positions.size>32) positions.delete(positions.keys().next().value);
  }
  function recordHistory(url,mode){
    if (!reading.previewHistory || !previewOriginList || new URL(url).origin !== location.origin ||
        galleryIdFrom(url)!==galleryIdFrom(location.href) || previewGalleryTypeFromUrl(url)!==previewGalleryTypeFromUrl(location.href)) return;
    const replace = history.state?.dcbPreview === listSession;
    if (!replace && !location.pathname.includes('/board/lists')) return;
    const state = {dcbPreview:listSession,mode};
    history[replace?'replaceState':'pushState'](state,'',url);
  }
  window.addEventListener('popstate',()=>{
    if (history.state?.dcbPreview === listSession) {
      if (!reading.previewHistory || !previewEnabled) return history.back();
      previewOriginList = document.querySelector('.gall_list');
      const url = visiblePreviewPosts().find(item=>previewCacheKey(item)===previewCacheKey(location.href));
      if (url) schedulePreviewOpen(url,history.state.mode);
      else history.back();
    } else if (reading.previewHistory && (previewScrollLock || previewActivationTimer || activeOpenPromise)) closePreview();
  });
  globalThis.DCBReviewPreview = row=>{
    if (!previewEnabled || previewScrollLock || !row?.isConnected || !row.matches('.gall_list tbody tr')) return false;
    const link=row.querySelector('.gall_tit a[href*="board/view"]:not(.reply_numbox)');
    if (!link) return false;
    previewOriginList=row.closest('.gall_list');
    const url=visiblePreviewPosts().find(item=>previewCacheKey(item)===previewCacheKey(link.href));
    if (!url) return false;
    navigateReading(url);
    return true;
  };
  function navigateReading(url){
    if (!previewComposer?.submitting && !activeOpenPromise && !previewActivationTimer) schedulePreviewOpen(url,'article');
  }
  function readingButton(label,action){
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.className = 'dcbpv-btn';
    button.onclick = event=>{ if(event.isTrusted) action(); };
    return button;
  }
  let sequence;
  function setupSequence(panel,data){
    sequence?.abort();
    if(!reading.previewContinuous && !reading.previewPrefetch) return;
    sequence=new AbortController();
    const {signal}=sequence;
    const scroll=panel.querySelector('.dcbpv-scroll');
    const next=()=>{
      const posts=visiblePreviewPosts();
      const index=posts.findIndex(url=>previewCacheKey(url)===previewCacheKey(data.url));
      return index<0?null:posts[index+1];
    };
    const busy=()=>document.hidden || signal.aborted || currentPreviewData!==data || previewComposer?.submitting ||
      panel.querySelector('textarea:focus,[contenteditable]:focus,video:focus') || activeOpenPromise || previewActivationTimer;
    if(reading.previewContinuous){
      let bottomAt=0;
      scroll.addEventListener('wheel',event=>{
        if(!event.isTrusted || event.ctrlKey || event.deltaY<=0 || busy() ||
           scroll.scrollHeight-scroll.scrollTop>scroll.clientHeight+2) {bottomAt=0;return;}
        const now=Date.now();
        if(!bottomAt || now-bottomAt>2500){bottomAt=now;return;}
        if(now-bottomAt<300) return;
        bottomAt=0;
        const url=next();
        if(url) navigateReading(url);
      },{signal,passive:true});
    }
    if(!reading.previewPrefetch) return;
    async function warm(){
      if(busy() || data.commentsPending || ARTICLE_READ_NOTICES.has(data.commentStatus) ||
          scroll.scrollTop+scroll.clientHeight<scroll.scrollHeight-300) return;
      scroll.removeEventListener('scroll',warm);
      const url=next();
      if(!url || readPreviewCache(url) || Date.now()-liteLastRequestAt<LITE_READ_GAP_MS) return;
      try{
        liteLastRequestAt=Date.now();
        const response=await fetchText(url,signal,{previewLite:true});
        if(busy() || next()!==url || readPreviewCache(url) || response.text.length>1500000 ||
            previewCacheKey(response.finalUrl)!==previewCacheKey(url)) return;
        const article=parsePreviewDocument(response.text,url,response.finalUrl,'desktop',true);
        if(isWeakPreviewData(article) || !article.writerHTML) return;
        delete article.prepareComments;
        article.commentsPending=true;
        writePreviewCache(url,article);
      }catch{ /* The automatic read gate handles cooldown. Never retry a prefetch. */ }
    }
    scroll.addEventListener('scroll',warm,{signal,passive:true});
    document.addEventListener('visibilitychange',()=>{if(document.hidden) sequence?.abort();},{signal});
  }
  function setupReading(overlay,data){
    const panel=overlay.querySelector('.dcbpv-panel');
    if (!panel || !panel.querySelector('.dcbpv-scroll')) return;
    overlay.toggleAttribute('data-no-media',reading.previewNoMedia);
    overlay.style.setProperty('--dcbpv-panel-max-width',reading.previewWide?'1600px':'');
    overlay.querySelectorAll('.dcbpv-list-pane,.dcbpv-tab-bar').forEach(node=>node.remove());
    if (reading.previewSplit || reading.previewTabs) {
      const posts = visiblePreviewPosts();
      const current=previewCacheKey(data.url);
      const allowed = new Map(posts.map(url=>[previewCacheKey(url),url]));
      const titles = new Map(),counts=new Map();
      for (const link of previewOriginList?.querySelectorAll('.gall_tit a[href*="board/view"]') || []) {
        const key = previewCacheKey(link.href);
        if (!allowed.has(key) || titles.has(key) || !link.getClientRects().length || link.matches('.reply_numbox,.reply_num')) continue;
        const title=link.cloneNode(true);
        title.querySelectorAll('.reply_num,.reply_numbox').forEach(node=>node.remove());
        titles.set(key,title.textContent.trim());
        const number=link.closest('.gall_tit')?.querySelector('.reply_num')?.textContent.match(/[\d,]+/)?.[0];
        if(number) counts.set(key,number);
      }
      function item(key) {
        const label=titles.get(key) || '게시글';
        const button=readingButton('',()=>navigateReading(allowed.get(key)));
        button.className='';
        button.title=label;
        const text=document.createElement('span');
        text.textContent=label;
        button.append(text);
        if(key===current){
          button.disabled=true;
          button.setAttribute('aria-current','page');
        }
        return button;
      }
      if (reading.previewSplit && posts.length) {
        const side=document.createElement('aside');
        side.className='dcbpv-list-pane';
        side.setAttribute('aria-label','게시글 목록');
        side.innerHTML=`<div class="dcbpv-list-top"><strong>게시글<span aria-live="polite"></span></strong></div>
          <label class="dcbpv-list-find">
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
            <input type="search" placeholder="목록에서 검색" aria-label="목록에서 검색">
          </label><div class="dcbpv-list-results"><p hidden>검색 결과가 없습니다.</p></div>`;
        const input=side.querySelector('input'),list=side.querySelector('.dcbpv-list-results');
        const buttons=new Map();
        for(const key of allowed.keys()){
          const button=item(key);
          if(counts.has(key)){
            const count=document.createElement('small');
            count.textContent=counts.get(key);
            count.title='댓글 수';
            button.append(count);
          }
          buttons.set(key,button);
          list.append(button);
        }
        let others;
        const random=readingButton('무작위',()=>{
          if(others.length) navigateReading(allowed.get(others[Math.floor(Math.random()*others.length)]));
        });
        random.className='';
        random.title='목록에서 다른 글 열기';
        random.insertAdjacentHTML('afterbegin','<svg width="15" height="15" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3-1 4-3m6-7c1-1.5 2-2 4-2h2m-3-3 3 3-3 3"/></svg>');
        side.firstElementChild.append(random);
        input.value=splitQuery;
        input.oninput=()=>{
          splitQuery=input.value;
          const query=splitQuery.trim().toLowerCase();
          others=[];
          let size=0;
          for(const [key,button] of buttons){
            button.hidden=!button.title.toLowerCase().includes(query);
            if(button.hidden) continue;
            size++;
            if(key!==current) others.push(key);
          }
          side.querySelector('strong span').textContent=query?size+' / '+buttons.size:String(size);
          random.disabled=!others.length;
          list.querySelector('p').hidden=!!size;
        };
        input.oninput();
        input.onkeydown=event=>{
          if(event.key==='Enter' && !event.isComposing && others.length){
            event.preventDefault();
            navigateReading(allowed.get(others[0]));
          }
        };
        panel.before(side);
        buttons.get(current)?.scrollIntoView({block:'nearest'});
      }
      if (reading.previewTabs && allowed.has(current)) {
        recent.set(current,true);
        if (recent.size>8) recent.delete(recent.keys().next().value);
        const urls=new WeakMap();
        const bar=document.createElement('nav');
        bar.className='dcbpv-tab-bar';
        bar.setAttribute('aria-label','열어 본 게시글');
        for(const key of recent.keys()) if(allowed.has(key)){
          const group=document.createElement('div');
          group.className='dcbpv-tab';
          urls.set(group,allowed.get(key));
          const tab=item(key);
          const close=readingButton('×',()=>{
            const next=group.nextElementSibling || group.previousElementSibling;
            recent.delete(key);
            group.remove();
            if(key===current){
              if(next) navigateReading(urls.get(next));
              else closePreview();
            }
          });
          close.className='';
          close.title='탭 닫기';
          close.setAttribute('aria-label',tab.title+' 탭 닫기');
          group.append(tab,close);
          bar.append(group);
        }
        bar.addEventListener('wheel',event=>{
          if(event.ctrlKey || event.deltaX || bar.scrollWidth<=bar.clientWidth) return;
          event.preventDefault();
          bar.scrollLeft+=event.deltaY;
        },{passive:false});
        panel.prepend(bar);
        bar.querySelector('[aria-current]')?.parentElement.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    }
    setupSequence(panel,data);
    scheduleCommentRead(overlay,data);
  }
  function navigateWithKeys(event){
    if (!reading.boardKeys || !previewEnabled || document.getElementById(SHARE_ID) ||
        previewComposer?.submitting || document.querySelector('[data-dcbpv-user-menu]')) return;
    const overlay=document.getElementById(OVERLAY_ID);
    const code=globalThis.DCBSettingsSchema?.boardKey(event,reading,!!overlay);
    if (code==null || event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.shiftKey ||
        event.ctrlKey || event.metaKey || event.target.closest?.('input,textarea,select,[contenteditable],iframe,video,audio,[role=textbox]')) return;
    if (!overlay && event.target.closest?.('a,button')) return;
    if (!overlay && event.key==='Enter' && selectedLink?.isConnected && visiblePreviewPosts().includes(selectedLink.href)){
      event.preventDefault();
      navigateReading(selectedLink.href);
      forgetSelection();
      return;
    }
    const step=code===0 || event.key==='PageDown'?1:code===1 || event.key==='PageUp'?-1:0;
    if (!step) return;
    if (!overlay) previewOriginList=document.querySelector('.gall_list');
    const posts=visiblePreviewPosts();
    if (!posts.length) return;
    const key=previewCacheKey(currentPreviewData?.url || selectedLink?.href || '');
    const index=posts.findIndex(url=>previewCacheKey(url)===key);
    const url=posts[index<0?(step>0?0:posts.length-1):index+step];
    event.preventDefault();
    if (!url) return;
    if (overlay) return navigateReading(url);
    forgetSelection();
    selectedLink=[...previewOriginList.querySelectorAll('.gall_tit a[href]')].find(a=>a.href===url);
    if (selectedLink) {
      installPreviewCss();
      selectedLink.dataset.dcbSelected='';
      selectedLink.scrollIntoView({block:'nearest'});
    }
  }
  document.addEventListener('keydown',navigateWithKeys,true);
  document.addEventListener('dcb-soft-refresh',()=>{if(!selectedLink?.isConnected) forgetSelection();});
  document.addEventListener('pointerdown',forgetSelection,true);
  document.addEventListener('click',event=>{
    if (!previewEnabled || event.button || !event.isTrusted || event.defaultPrevented ||
        event.shiftKey || event.metaKey || event.altKey || event.ctrlKey ||
        !event.target.closest('.gall_list tr.ub-content') ||
        event.target.closest('button,input,select,label,textarea,[contenteditable],[data-dcb-owned],'+PREVIEW_CONTEXT_AUTHOR_SELECTOR)) return;
    const target=liteHoverTarget(event.target);
    if (target ? !reading.previewLeft : !reading.previewRow || event.target.closest('a')) return;
    const url=target?.url || previewUrlFromTarget(event.target);
    if (!url || new URL(url).origin!==location.origin || window.getSelection()?.toString()) return;
    event.preventDefault();
    event.stopPropagation();
    previewOriginList=event.target.closest('.gall_list');
    schedulePreviewOpen(url,target?.mode || 'article');
  },true);
  function scheduleCommentRead(overlay,data){
    clearTimeout(commentTimer);
    commentTimer=0;
    const read=commentReads.get(data);
    if (!overlay || !reading.commentAuto || !read || document.hidden || ARTICLE_READ_NOTICES.has(data.commentStatus) ||
        Date.now()+45000>=read.expires) return;
    commentTimer=setTimeout(async()=>{
      if (!overlay.isConnected || currentPreviewData!==data || document.hidden || !reading.commentAuto) return;
      const button=overlay.querySelector('.dcbpv-comments-actions [data-act=reload]');
      if (button && !activeOpenPromise && !read.busy && canAutoRefreshComments(overlay)) {
        await refreshPreviewComments(data,button,true);
      }
      if (currentPreviewData===data && !data.commentStatus) scheduleCommentRead(overlay,data);
    },45000);
  }
  function commentToolbar(section,data,author){
    if (!section || !reading.commentTools) return;
    let tools=section.querySelector('.dcbpv-tools');
    if (!tools) {
      tools=document.createElement('div');
      tools.className='dcbpv-tools';
      const search=document.createElement('input');
      search.type='search';
      search.placeholder='불러온 댓글 검색';
      search.setAttribute('aria-label',search.placeholder);
      const select=document.createElement('select');
      select.setAttribute('aria-label','댓글 필터');
      for (const label of ['전체','글쓴이','이미지','디시콘','새 댓글']) select.add(new Option(label));
      const fold=document.createElement('input');
      fold.type='checkbox';
      const label=document.createElement('label');
      label.append(fold,' 답글 접기');
      const jump=readingButton('읽지 않은 댓글로 이동',()=>{
        const row=[...section.querySelectorAll('[data-dcb-new]')].find(node=>
          !node.hasAttribute('data-dcb-policy') && node.getClientRects().length && getComputedStyle(node).visibility==='visible');
        if(!row){status.textContent='표시 중인 새 댓글이 없습니다.';return;}
        status.textContent='';
        row.scrollIntoView({block:'center'});
        newCommentIds.get(data)?.delete(row.dataset.dcbpvNativeId);
        row.removeAttribute('data-dcb-new');
      });
      const status=document.createElement('span');
      status.role='status';
      tools.append(search,select,label,jump,status);
      section.querySelector('.dcbpv-comments-header,.dcb-lite-comments-heading').after(tools);
    }
    const filter=()=>{
      const query=tools.querySelector('input').value.trim().toLowerCase();
      const mode=tools.querySelector('select').selectedIndex;
      const fold=tools.querySelector('[type=checkbox]').checked;
      const rows=[...section.querySelectorAll('.dcbpv-comment-item')];
      let matches=0;
      const counts=new Map(),children=new Map(),hidden=new Set();
      const collapsed=foldedThreads.get(data) || new Set();
      foldedThreads.set(data,collapsed);
      for (const row of rows) {
        const {dcbpvNativeParent:parent,dcbpvNativeRoot:root}=row.dataset;
        if (parent) counts.set(parent,(counts.get(parent)||0)+1);
        for(const id of new Set([parent,root])){
          if(!id) continue;
          if(!children.has(id)) children.set(id,[]);
          children.get(id).push(row);
        }
      }
      const pending=[...collapsed],visited=new Set();
      while(pending.length){
        const id=pending.pop();
        if(visited.has(id)) continue;
        visited.add(id);
        for(const child of children.get(id)||[]){
          if(collapsed.has(child.dataset.dcbpvNativeId) && child.dataset.dcbpvNativeId===id) continue;
          hidden.add(child);
          pending.push(child.dataset.dcbpvNativeId);
        }
      }
      for (const row of rows){
        const body=row.querySelector('.dcbpv-comment-body');
        const id=row.dataset.dcbpvNativeId;
        let toggle=row.querySelector('.dcbpv-thread-toggle');
        if(children.has(id) && !row.matches('.deleted,.dory,.dcbpv-filter-hidden')){
          if(!toggle){
            toggle=readingButton('',()=>{
              if(collapsed.has(id)) collapsed.delete(id);
              else collapsed.add(id);
              tools.oninput();
            });
            toggle.classList.add('dcbpv-thread-toggle');
            row.append(toggle);
          }
          toggle.textContent=collapsed.has(id)?'답글 펼치기':'답글 접기';
          toggle.setAttribute('aria-expanded',String(!collapsed.has(id)));
        }else toggle?.remove();
        const fresh=newCommentIds.get(data)?.has(id);
        const icon=!!body?.querySelector('.dcbpv-dccon,.dccon,.coment_dccon_img,.coment_dccon_txt');
        const match=!mode || (mode===1 && author && previewUidToken(row.dataset.uid)===author) ||
          (mode===2 && !icon && body?.querySelector('img')) || (mode===3 && icon) || (mode===4 && fresh);
        row.toggleAttribute('data-dcb-new',!!fresh);
        row.toggleAttribute('data-dcb-popular',counts.get(row.dataset.dcbpvNativeId)>=5);
        row.toggleAttribute('data-dcb-filtered',!match || hidden.has(row) || (fold && (row.dataset.dcbpvNativeParent || previewCommentIsReplyRow(row))) ||
          (!!query && !body?.textContent.toLowerCase().includes(query)));
        if (!row.matches('[data-dcb-filtered],[data-dcb-policy],.dcbpv-filter-hidden,[hidden]')) matches++;
        if (body && body.textContent.length>300 && !body.nextElementSibling?.matches('.dcbpv-expand')) {
          body.classList.add('dcbpv-short');
          const button=readingButton('더 보기',()=>{
            button.textContent=body.classList.toggle('dcbpv-short')?'더 보기':'접기';
          });
          button.classList.add('dcbpv-expand');
          body.after(button);
        }
      }
      tools.querySelector('[role=status]').textContent=query || mode
        ? (matches ? '댓글 '+matches+'개' : '조건에 맞는 댓글이 없습니다.') : '';
    };
    tools.oninput=filter;
    filter();
  }

  function visiblePreviewPosts(){
    const posts = new Map();
    if (!previewOriginList?.isConnected) return [];
    const gallery = galleryIdFrom(location.href);
    const type = previewGalleryTypeFromUrl(location.href);
    for (const link of previewOriginList.querySelectorAll('.gall_tit a[href*="board/view"]')) {
      if (globalThis.DCBSettingsSchema?.isGalleryNotice?.(link.closest('tr,li'))) continue;
      if (link.closest('.reply_numbox,.reply_num,[hidden],[data-dcb-policy],[data-dcb-hidden="1"],[data-dcb-list-hidden],[data-dcb-list-placeholder-hidden],[data-dcb-keyword-hidden],[data-dcb-keyword-soft-hidden],.dcb-account-activity-hidden,.dcb-account-activity-pending,.dcb-userblock-hidden')) continue;
      if (!link.getClientRects().length || getComputedStyle(link).visibility !== 'visible') continue;
      const url = previewUrlFromTarget(link);
      if (!url || link.origin !== location.origin || !/^\d+$/.test(articleNumberFrom(url))) continue;
      if (galleryIdFrom(url)!==gallery || previewGalleryTypeFromUrl(url)!==type) continue;
      posts.set(previewCacheKey(url),url);
    }
    return [...posts.values()];
  }

  function addPreviewNeighbors(overlay,data){
    const posts = visiblePreviewPosts();
    const key = previewCacheKey(data.url);
    const index = posts.findIndex(url => previewCacheKey(url) === key);
    if (index < 0 || posts.length < 2) return;
    const group = document.createElement('div');
    group.className = 'dcbpv-neighbors';
    const position = document.createElement('span');
    position.textContent = (index+1)+' / '+posts.length;
    position.setAttribute('aria-label','목록 '+posts.length+'개 중 '+(index+1)+'번째');
    function control(step,label,icon){
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dcbpv-icon';
      button.title = label;
      button.setAttribute('aria-label',label);
      button.textContent = icon;
      button.disabled = !posts[index+step];
      button.addEventListener('click',event=>{
        if (!event.isTrusted || previewComposer?.submitting || !group.isConnected ||
            !currentPreviewData || previewCacheKey(currentPreviewData.url)!==key) return;
        const live = visiblePreviewPosts();
        const current = live.findIndex(url => previewCacheKey(url) === key);
        if (current < 0 || !live[current+step]) return;
        if (previewActivationTimer || activeRequestKey && activeRequestKey !== key) return;
        schedulePreviewOpen(live[current+step],fullPreviewMode);
      });
      return button;
    }
    group.append(control(-1,'이전 게시글','‹'),position,control(1,'다음 게시글','›'));
    overlay.querySelector(':scope > .dcbpv-panel > .dcbpv-actions').append(group);
  }

  function markRenderedPreviewRead(data, overlay){
    if (data.articleUnavailable || isWeakPreviewData(data)) return;
    const requestVersion = previewRequestVersion;
    requestAnimationFrame(() => {
      // Cancelled/replaced previews and loading/error surfaces never reach this mark.
      const article = overlay.querySelector(".dcbpv-article");
      if (requestVersion !== previewRequestVersion || currentPreviewData !== data
        || !overlay.isConnected || overlay.dataset.dcbpvUrl !== data.url
        || !article || article.hasAttribute("data-dcbpv-filter-pending")
        || article.dataset.dcbpvFiltered === "1" || !article.getClientRects().length) return;
      try {
        chrome.runtime.sendMessage({ type: "dcb.readPosts.markPreview", url: data.url }, () => {
          void chrome.runtime.lastError;
        });
      } catch (_) {}
    });
  }

  function disposePreviewVote(){
    if(!previewVote)return;
    delete previewVote.row.dataset.recommendKey;
    previewVote=null;
  }
  function mergePreviewRecommendationCounts(data){
    if(previewVote?.article===previewCacheKey(data.url))Object.assign(data.counts,previewVote.counts);
  }
  function applyPreviewRecommendationCounts(state,counts){
    if(previewVote!==state)return;
    const data=currentPreviewData,overlay=document.getElementById(OVERLAY_ID);
    if(!data||previewCacheKey(data.url)!==state.article||!overlay)return;
    for(const [key,selector] of [['up','.dcbpv-vote-up'],['upMember','.dcbpv-vote-member'],['down','.dcbpv-vote-down']]){
      const value=counts?.[key];if(typeof value!=='string'||!/^\d+$/.test(value))continue;
      state.counts[key]=value;data.counts[key]=value;
      const node=overlay.querySelector(selector);if(node)node.textContent=key==='upMember'?`(${value})`:value;
    }
  }
  async function preparePreviewRecommendation(data){
    const overlay=document.getElementById(OVERLAY_ID);
    if(!overlay||fullPreviewMode === "comments"||data.articleUnavailable||overlay.querySelector('.dcbpv-article[data-dcbpv-filtered]'))return;
    const article=previewCacheKey(data.url);
    if(previewVote?.article===article)return;
    disposePreviewVote();
    const row=overlay.querySelector('.dcbpv-vote'),key=crypto.randomUUID();
    row.dataset.recommendKey=key;
    const state=previewVote={article,row,key,counts:{}};
    const result=await sendRuntimeFetchMessage({type:'dcb.previewVote',operation:'prepare',url:data.url,key}).catch(()=>null);
    if(previewVote!==state)return;
    if(!result?.ok){
      const status=row.querySelector('[role=status]');status.textContent='개추·비추를 준비하지 못했습니다. ';
      const link=document.createElement('a');link.href=data.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='원문에서 확인';status.append(link);return;
    }
    applyPreviewRecommendationCounts(state,result.counts);
    // Preparing controls only restores already confirmed counts. Invalidate on
    // a vote result, not on every subsequent opening of the same cached post.
  }
  window.addEventListener('message',event=>{
    const state=previewVote,payload=event.data;
    if(!state||event.source!==window||event.origin!==location.origin||payload?.type!=='dcb.previewVote.event'||payload.key!==state.key)return;
    if(payload.kind!=='result')return;
    if(payload.ok||payload.uncertain)cache.delete(state.article);
    if(payload.ok){const button=state.row.querySelector(`[data-act='${payload.counts?.down!==undefined&&payload.counts.down!==state.counts.down?'vote-down':'vote-up'}']`);button?.classList.add('dcbpv-confirmed');button?.addEventListener('animationend',()=>button.classList.remove('dcbpv-confirmed'),{once:true});}
    applyPreviewRecommendationCounts(state,payload.counts);
  });

  function omitPreviewMedia(fragment){
    for(const node of fragment.querySelectorAll('picture,img,video,iframe,audio')){
      const marker=document.createElement('span');
      marker.hidden=true;
      if(node.matches('img,picture')) marker.dataset.dcbOmittedImage='';
      if(node.matches('.dcbpv-dccon,.dccon,.coment_dccon_img')) marker.dataset.dcbOmittedDccon='';
      node.replaceWith(marker);
    }
  }
  function readingArticle(data){
    if(!reading.previewNoMedia) return data.articleHTML;
    const template=document.createElement('template');
    template.innerHTML=data.articleHTML || '';
    omitPreviewMedia(template.content);
    return template.innerHTML;
  }

  function renderPreview(data, { commentsPending = false, settings } = {}){
    mergePreviewRecommendationCounts(data);
    const renderStartedAt = previewNow();
    const trace = activePreviewTrace;
    installPreviewCss();
    const composer = previewComposer?.key === previewCacheKey(data.url) ? previewComposer : null;
    const composerFocus = composer?.form?.contains(document.activeElement) ? document.activeElement : null;
    const existingOverlay = document.getElementById(OVERLAY_ID);
    const commentsOnly = fullPreviewMode === "comments";
    if ((composer || currentPreviewData === data) && existingOverlay?.dataset.dcbpvUrl === data.url && existingOverlay.dataset.mode === fullPreviewMode) {
      // Replacing/moving an iframe reloads it and discards native input/security
      // state. Refresh only presentation areas while the editor is open.
      const article = existingOverlay.querySelector(".dcbpv-article");
      if (article) {
        if (article.dataset.dcbpvFiltered === "1" || currentPreviewData !== data) article.innerHTML = readingArticle(data);
        delete article.dataset.dcbpvFiltered;
        delete article.dataset.dcbpvOriginalHtml;
      }
      existingOverlay.querySelector(".dcbpv-title a").textContent = data.title;
      existingOverlay.querySelector(".dcbpv-writer").innerHTML = data.writerHTML || "작성자 정보 없음";
      if (!commentsOnly) {
        existingOverlay.querySelector(".dcbpv-vote-up").textContent = data.counts.up || "0";
        existingOverlay.querySelector(".dcbpv-vote-down").textContent = data.counts.down || "0";
        existingOverlay.querySelector('.dcbpv-vote-member').textContent=data.counts.upMember?`(${data.counts.upMember})`:'';
      }
      updatePreviewComments(data, null, {refreshArticle:true, settings});
      if (article) settlePreviewMedia(article, data.fetchedUrl || data.url);
      return;
    }
    if (previewComposer && !composer) suspendPreviewComposer();
    const revealAfterLoading = !!existingOverlay?.querySelector(".dcbpv-loading-panel");
    const overlay = resetPreviewSurface() || previewOverlay();
    currentPreviewData = data;

    const deferRows = !commentsOnly && !commentsPending && data.commentsHTML?.length >= COMMENT_PAGE_THRESHOLD && typeof IntersectionObserver === "function";
    const commentEmptyHtml = deferRows ? previewStatusCard("댓글을 준비하고 있어요", "읽을 위치에 맞춰 댓글을 표시합니다.") : previewCommentHtml(data, commentsPending);

    overlay.dataset.dcbpvUrl = data.url;
    overlay.dataset.mode = fullPreviewMode;
    overlay.innerHTML = `
      <section class="dcbpv-panel${revealAfterLoading ? " dcbpv-content-reveal" : ""}" role="dialog" aria-modal="true" aria-label="디시 게시글 미리보기" tabindex="-1">
        <header class="dcbpv-header">
          <div class="dcbpv-heading">
            <div class="dcbpv-title"><a href="${escapeText(data.url)}" target="_blank" rel="noreferrer noopener">${escapeText(data.title)}</a></div>
            <div class="dcbpv-writer">${data.writerHTML || "작성자 정보 없음"}</div>
          </div>
          <div class="dcbpv-icons">
            <button class="dcbpv-icon" type="button" data-act="reload" title="새로 불러오기" aria-label="게시글과 댓글 새로 불러오기">↻</button>
            <button class="dcbpv-icon" type="button" data-act="close" title="닫기" aria-label="미리보기 닫기">×</button>
          </div>
        </header>
        <main class="dcbpv-scroll">
          ${commentsOnly ? "" : `<section class="dcbpv-section">
            <article class="dcbpv-html dcbpv-article">${readingArticle(data) || `<div class="dcbpv-empty">본문을 표시할 수 없습니다.</div>`}</article>
          </section>
          <div class="dcbpv-vote">
            <button type="button" disabled data-act="vote-up" aria-label="개추" class="dcbpv-vote-reaction"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 10h4v12H2zm6 12V10l6-8c3 0 3 3 2 6h4c2 0 3 2 2 4l-3 8c-.4 1.2-1 2-3 2z"/></svg> 개추 <strong class="dcbpv-vote-up">${escapeText(data.counts.up || "0")}</strong> <span class="dcbpv-vote-member">${data.counts.upMember ? `(${escapeText(data.counts.upMember)})` : ""}</span></button>
            <button type="button" disabled data-act="vote-down" aria-label="비추" class="dcbpv-vote-reaction"><svg viewBox="0 0 24 24" aria-hidden="true"><path transform="rotate(180 12 12)" d="M2 10h4v12H2zm6 12V10l6-8c3 0 3 3 2 6h4c2 0 3 2 2 4l-3 8c-.4 1.2-1 2-3 2z"/></svg> 비추 <strong class="dcbpv-vote-down">${escapeText(data.counts.down || "0")}</strong></button>
            <span class="dcbpv-recommend-status" role="status" aria-live="polite"></span>
          </div>`}
          <section class="dcbpv-section dcbpv-comments">
            <div class="dcbpv-comments-header">
              <h3 class="dcbpv-section-title dcbpv-comments-title">${escapeText(data.commentTitle || "댓글")}</h3>
              <span class="dcbpv-thread-count"></span>
              <div class="dcbpv-comments-actions">
                <button type="button" data-act="compose" aria-expanded="false" aria-controls="dcbpv-composer">댓글 입력창 열기</button>
                <button type="button" data-act="reload">댓글만 새로고침</button>
              </div>
            </div>
            <article class="dcbpv-html dcbpv-comment-html">${commentEmptyHtml}</article>
            <div class="dcbpv-composer-slot"></div>
          </section>
        </main>
        <nav class="dcbpv-actions" aria-label="게시글 작업">
            <button class="dcbpv-btn primary" type="button" data-act="open">원문 보기</button>
            <button class="dcbpv-btn" type="button" data-act="share">공유</button>
            ${data.reportUrl ? `<button class="dcbpv-btn warn" type="button" data-act="report">신고</button>` : ""}
        </nav>
      </section>`;

    addPreviewNeighbors(overlay,data);
    mountPreview(overlay);
    setupReading(overlay,data);
    const saved = positions.get(previewCacheKey(data.url)+fullPreviewMode);
    if (saved) overlay.querySelector('.dcbpv-scroll').scrollTop=saved;
    if (deferRows) {
      commentsObserver = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting) || currentPreviewData !== data) return;
        commentsObserver?.disconnect();
        commentsObserver = null;
        updatePreviewComments(data);
      }, { root: overlay.querySelector(".dcbpv-scroll"), rootMargin: "200px 0px" });
      commentsObserver.observe(overlay.querySelector(".dcbpv-comments"));
    }
    if (composer) {
      overlay.querySelector(".dcbpv-composer-slot").appendChild(composer.form);
      composerFocus?.focus({ preventScroll: true });
    }
    decoratePreviewReplyActions(overlay);
    preparePreviewRow(overlay);
    settlePreviewMedia(overlay, data.fetchedUrl || data.url, data.url, trace);
    applyPreviewFeatureBridge(overlay, data, trace);
    emitPreviewState(true);
    emitPreviewContent(overlay);
    addPreviewPhase("renderMs", renderStartedAt, trace);
    void preparePreviewRecommendation(data);
    if(!composer)armPreviewComposer(data, overlay);
    else syncComposerToggle();
  }

  function showShare(data){
    if (document.getElementById(SHARE_ID)) return;
    const overlay = document.getElementById(OVERLAY_ID);
    if (!overlay) return;
    const box = document.createElement("div");
    box.id = SHARE_ID;
    box.className = "dcbpv-share-popup";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "게시글 공유하기");
    box.innerHTML = `
      <button class="dcbpv-share-close" type="button" aria-label="닫기">×</button>
      <h3>공유하기</h3>
      <div class="dcbpv-share-row">
        <button type="button" data-share="x">X</button>
        <button type="button" data-share="facebook">Facebook</button>
      </div>
      <div class="dcbpv-copy">
        <input type="text" readonly aria-label="게시글 주소" value="${escapeText(data.url)}">
        <button type="button" data-share="copy">복사</button>
      </div>`;
    box.addEventListener("click", async (event) => {
      if (event.target.closest(".dcbpv-share-close")) {
        box.remove();
        overlay.querySelector("[data-act='share']")?.focus();
        return;
      }
      const share = event.target.closest("[data-share]")?.dataset.share;
      if (!share) return;
      if (share === "x") window.open(`https://twitter.com/intent/tweet?url=${encodeURIComponent(data.url)}&text=${encodeURIComponent(data.title)}`, "_blank", "noopener");
      if (share === "facebook") window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(data.url)}`, "_blank", "noopener");
      if (share === "copy") {
        try { await navigator.clipboard.writeText(data.url); }
        catch (_) {
          const input = box.querySelector("input");
          input.select();
          document.execCommand("copy");
        }
        event.target.textContent = "복사됨";
        setTimeout(() => { event.target.textContent = "복사"; }, 1300);
      }
    });
    overlay.appendChild(box);
    box.querySelector(".dcbpv-share-close")?.focus();
  }

  const previewLabelKeys = ['previewRelativeTime','previewCommentBadges'];
  const previewRuleKeys = [...Object.keys(PREVIEW_FILTER_DEFAULTS), 'blockedUids']
    .filter(key => !previewLabelKeys.includes(key) && key !== 'includeGray' && key !== 'hideDCGray');
  const sameSetting = (a,b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  const settingChanged = change => change && (!Object.hasOwn(change,'oldValue') || !sameSetting(change.oldValue,change.newValue));

  function updatePreviewLabels(overlay, data, previous, next, authorUid){
    if (previous.previewRelativeTime !== next.previewRelativeTime) {
      syncCommentClock(overlay, next);
      if (!next.previewRelativeTime) {
        for (const time of overlay.querySelectorAll('.dcbpv-time[data-dcbpv-full-time]')) {
          time.textContent = formatPreviewCommentTime(time.dataset.dcbpvFullTime);
        }
      }
    }
    if (previous.previewCommentBadges !== next.previewCommentBadges) {
      const read = commentReads.get(data);
      if (read) read.badges = next.previewCommentBadges || reading.commentTools;
      if (next.previewCommentBadges) {
        const uid = authorUid ?? previewWriterFromNode(overlay.querySelector('.dcbpv-author-name .gall_writer,.dcbpv-writer .gall_writer')).uid;
        for (const row of overlay.querySelectorAll('.dcbpv-comment-item')) markCommentIdentity(row,uid,newCommentIds.get(data));
      } else {
        overlay.querySelectorAll('.dcbpv-comment-badge').forEach(badge => badge.remove());
      }
    }
  }

  function schedulePreviewFilterRerender(delay = 40){
    if (previewFilterRerenderTimer) clearTimeout(previewFilterRerenderTimer);

    const revision = ++previewFilterRevision;
    const data = currentPreviewData;
    const scheduledOverlay = document.getElementById(OVERLAY_ID);
    if (!data || !scheduledOverlay) return;

    previewFilterRerenderTimer = setTimeout(async () => {
      previewFilterRerenderTimer = 0;
      // A store-ready event or a metadata write need not change a single rule.
      // Compare effective settings before touching live content or focus.
      const settings = await previewSettings().catch(() => null);
      if (revision !== previewFilterRevision || currentPreviewData !== data || document.getElementById(OVERLAY_ID) !== scheduledOverlay) return;
      const previous = appliedPreviewSettings;
      if (previous && settings && previewRuleKeys.every(key => sameSetting(previous[key], settings[key]))) {
        updatePreviewLabels(scheduledOverlay, data, previous, settings);
        appliedPreviewSettings = settings;
        return;
      }

      const scrollTop = scheduledOverlay.querySelector(".dcbpv-scroll")?.scrollTop || 0;
      renderPreview(data, {settings});
      requestAnimationFrame(() => {
        if (revision !== previewFilterRevision || currentPreviewData !== data || !scheduledOverlay.isConnected) return;
        const scroller = scheduledOverlay.querySelector(".dcbpv-scroll");
        if (scroller) scroller.scrollTop = scrollTop;
      });
    }, delay);
  }

  (globalThis.DCBRuntimeSettingsCache?.onChanged || chrome.storage.onChanged).addListener((changes, area) => {
    if (!currentPreviewData || area !== "sync" && area !== "local") return;
    const knownSettingChanged = Object.keys(changes || {}).some(key =>
      (previewLabelKeys.includes(key) || previewRuleKeys.includes(key)) && settingChanged(changes[key]));
    const userBlockStoreChanged = area === "local"
      && (globalThis.DCBUserBlockStore?.isRelevantChange?.(changes)
        || globalThis.DCBRuntimeSettingsCache?.affectsPost?.(changes,currentPreviewData.url));
    if (!knownSettingChanged && !userBlockStoreChanged) return;
    if (previewUserBlockMutationPending) {
      previewUserBlockRerenderPending = true;
      return;
    }
    schedulePreviewFilterRerender();
  });

  const rerenderPreviewForUserBlock = () => {
    if (!currentPreviewData) return;
    if (previewUserBlockMutationPending) {
      previewUserBlockRerenderPending = true;
      return;
    }
    schedulePreviewFilterRerender(0);
  };

  document.addEventListener("dcb-userblock:refresh", rerenderPreviewForUserBlock);
  document.addEventListener("dcb-userblock:store-ready", rerenderPreviewForUserBlock);

  async function openPreview(url, options = {}){
    cancelLitePreview();
    if (!url || !previewEnabled) return;
    if (options.force) {
      revealedArticle = null;
      revealedComments.clear();
    }
    if (currentPreviewData && previewCacheKey(currentPreviewData.url) !== previewCacheKey(url)) newCommentIds.delete(currentPreviewData);
    const nextMode = options.mode === "comments" ? "comments" : options.mode === "article" ? "article" : fullPreviewMode;
    const modeChanged = nextMode !== fullPreviewMode;
    rememberScroll();
    fullPreviewMode = nextMode;
    recordHistory(url,nextMode);
    const requestKey = previewCacheKey(url);
    if(previewVote&&previewVote.article!==requestKey)disposePreviewVote();
    if(previewComposer && previewComposer.key!==requestKey)suspendPreviewComposer();
    const cached = !options.force ? readPreviewCache(url) : null;
    // Older cache entries can contain a valid article body while losing the
    // dynamically-created YouTube iframe. Refresh only those entries so a
    // previously opened post does not keep rendering an iframe-less snapshot.
    const cachedNeedsYoutubeRefresh = !!cached
      && previewMayContainDynamicYouTube(cached)
      && !previewYouTubeIframePresent(cached.articleHTML, cached.fetchedUrl || cached.url);
    if (cached && !cached.commentsPending && !cachedNeedsYoutubeRefresh) {
      const trace = beginPreviewTrace(url, requestKey, true);
      activeAbort?.abort();
      const requestVersion = ++previewRequestVersion;
      activeRequestKey = "";
      activeOpenPromise = null;
      clearPreviewLoadingTimer();
      if (requestVersion === previewRequestVersion) renderPreview(cached);
      completePreviewTrace(trace);
      return cached;
    }
    if (cachedNeedsYoutubeRefresh) options = { ...options, force: true };
    if (!options.force && !modeChanged && activeOpenPromise && activeRequestKey === requestKey) return activeOpenPromise;
    const trace = beginPreviewTrace(url, requestKey, false);

    activeAbort?.abort();
    const requestVersion = ++previewRequestVersion;
    activeRequestKey = requestKey;
    activeRequestUrl = url;
    let articleRendered = false;
    clearPreviewLoadingTimer();
    previewLoadingTimer = setTimeout(() => {
      previewLoadingTimer = 0;
      if (requestVersion === previewRequestVersion && !articleRendered
        && previewComposer?.key !== requestKey) renderLoading();
    }, 140);

    const clearLoadingTimer = () => {
      if (requestVersion === previewRequestVersion) clearPreviewLoadingTimer();
    };

    const task = (async () => {
      try {
        const data = await loadPreview(url, {
          ...options,
          onArticleReady: (partialData, state = {}) => {
            if (requestVersion !== previewRequestVersion) return;
            articleRendered = true;
            clearLoadingTimer();
            renderPreview(partialData, { commentsPending: state.commentsPending !== false });
          }
        });
        clearLoadingTimer();
        if (requestVersion !== previewRequestVersion) return;
        if (articleRendered) {
          if (!updatePreviewComments(data)) renderPreview(data);
        } else {
          renderPreview(data);
        }
        completePreviewTrace(trace);
        return data;
      } catch (error) {
        clearLoadingTimer();
        if (requestVersion !== previewRequestVersion || error?.name === "AbortError") return;
        const message = handleArticleReadFailure(url,error,"본문을 확인하지 못했습니다. 원문에서 확인해 주세요.");
        const transient = [408,500,502,504].includes(error?.status) || error?.status === 0 && error.networkFailure;
        renderError(message,url,error?.status,transient && !articleRendered);
        completePreviewTrace(trace);
      }
    })();
    activeOpenPromise = task;
    try {
      return await task;
    } finally {
      if (activeOpenPromise === task) {
        activeOpenPromise = null;
        activeRequestKey = "";
      }
    }
  }

  const PREVIEW_CONTEXT_AUTHOR_SELECTOR = [
    ".gall_writer",
    ".ub-writer",
    "td.gall_writer",
    ".nickname",
    ".writer_nikcon",
    ".refresherUserData",
    ".ip",
    ".dcb-writer-tools",
    ".dcb-user-memo-trigger",
    ".dcb-uid-badge",
    "[data-memo-uid]",
    "[data-memo-ip]"
  ].join(",");

  document.addEventListener("visibilitychange", () => {
    if (clockRoot) updateCommentClock();
    if (currentPreviewData && reading.commentAuto) scheduleCommentRead(document.getElementById(OVERLAY_ID),currentPreviewData);
    const data = currentPreviewData;
    const overlay = document.getElementById(OVERLAY_ID);
    overlay?.toggleAttribute("data-motion-paused", document.hidden);
    if (document.hidden) {
      if (recoveryTimer) return closePreview();
      cancelScheduledPreview();
      globalThis.DCBPhotoViewer?.close();
      stopPreviewPhotoObserver();
      previewNavigator?.suspend();
      previewComposerObserver?.disconnect();
      mediaObserver?.disconnect();
      mediaObserver = null;
      for (const state of activePreviewVideos.values()) pausePreviewVideo(state);
      if (commentReads.get(data)?.busy) activeAbort?.abort();
      if (pendingComments && pendingComments.signal === activeAbort?.signal) {
        pendingComments.attempt?.abort();
      } else if (activeOpenPromise) {
        resumeArticleUrl = activeRequestUrl;
        previewRequestVersion++;
        activeAbort?.abort();
        activeRequestKey = "";
        activeOpenPromise = null;
        clearPreviewLoadingTimer();
      }
      const editor = previewComposer;
      // Keep an active native edit/confirmation in place, including composition
      // and password fields. Dispose only a reader's unused editor.
      if (editor && !editor.submitting && !editor.draft && !editor.target && !editor.pickerOpen &&
          !editor.form.contains(document.activeElement) && !editor.frame.contentDocument?.querySelector('input[type=password]')?.value) {
        suspendPreviewComposer();
        syncComposerToggle();
      }
      return;
    }
    if (resumeArticleUrl) {
      const url = resumeArticleUrl;
      resumeArticleUrl = "";
      void openPreview(url);
    } else if (overlay && data) {
      if (!previewComposer) armPreviewComposer(data, overlay);
      settlePreviewMedia(overlay, data.fetchedUrl || data.url, data.url);
    }
  });
  window.addEventListener("pagehide", () => { if (currentPreviewData || activeOpenPromise || recoveryTimer) closePreview(); });

  function previewUrlFromTarget(target){
    if (!(target instanceof Element) || target.closest('[data-dcb-policy]')) return "";

    // 작성자 영역의 우클릭은 사용자 차단/메모 기능이 전담한다.
    // 목록 행 전체에서 게시글 URL을 찾는 미리보기 로직이 작성자 우클릭까지
    // 가로채면 즉시 차단과 미리보기가 동시에 실행될 수 있다.
    if (target.closest?.(PREVIEW_CONTEXT_AUTHOR_SELECTOR)) return "";

    const row = target.closest?.("tr.ub-content, tr, li.ub-content, li");
    const cell = target.closest?.(".gall_tit, .ub-word, .title, .tit") || row?.querySelector?.(".gall_tit, .ub-word, .title, .tit");
    const link =
      target.closest?.("a[href*='/board/view']") ||
      cell?.querySelector?.("a[href*='/board/view']") ||
      row?.querySelector?.("a[href*='/board/view']") ||
      target.closest?.("a[href*='board/view']") ||
      cell?.querySelector?.("a[href*='board/view']") ||
      row?.querySelector?.("a[href*='board/view']");

    const href = link?.href || link?.getAttribute?.("href") || "";
    if (!href) return "";

    try {
      const u = new URL(href, location.href);
      if (u.hostname !== "gall.dcinside.com") return "";
      if (!/^\/(?:board|mgallery\/board|mini\/board|person\/board)\/view\/?$/i.test(u.pathname)) return "";
      if (!u.searchParams.get("id") || !u.searchParams.get("no")) return "";
      return u.href;
    } catch (_) {
      return "";
    }
  }

  /* 미리보기 라이트: 제목/댓글 수 hover, 기존 우클릭 미리보기와 독립된 읽기 표면. */
  const LITE_DELAY_MS = globalThis.DCBSettingsSchema?.liteDelayMs ?? 600;
  const LITE_ID = "dcb-preview-lite";
  const LITE_READ_GAP_MS = 5000;
  let liteLastRequestAt = 0;
  let liteMovieLastRequestAt = -Infinity;
  let liteMovieCooldownUntil = 0;
  const liteCache = new Map();
  const LITE_CACHE_BYTE_LIMIT = 3 * 1024 * 1024;
  let liteState = null;
  function handleArticleReadFailure(url,error,fallback){
    if ([401,403,404,410].includes(error?.status)) {
      const key=previewCacheKey(url);
      cache.delete(key);
      liteCache.delete(key);
    }
    if (error?.adult) return '성인 인증이 필요한 게시글입니다. 원문에서 확인해 주세요.';
    if (error?.networkFailure && !error.status) return '연결하지 못했습니다. 네트워크 상태를 확인해 주세요.';
    if ([408,500,502,504].includes(error?.status)) return '서버 응답이 지연되거나 일시적인 오류가 발생했습니다.';
    return ARTICLE_READ_NOTICES.get(error?.status) || fallback;
  }
  function emitLitePreviewState(open){
    window.isPreviewLiteOpen = !!open;
    document.dispatchEvent(new CustomEvent("dcb-preview-lite-state", { detail: { open: !!open } }));
  }
  function cancelLitePreview(){
    const state = liteState;
    liteState = null;
    if (!state) return;
    disposeCommentOrder(state.card);
    stopCommentClock(state.card);
    clearTimeout(state.timer);
    clearTimeout(state.leaveTimer);
    cancelAnimationFrame(state.layoutFrame || 0);
    clearTimeout(state.movieTimer);
    cancelAnimationFrame(state.photoFrame || 0);
    state.movieObserver?.disconnect();
    state.abort.abort();
    state.card.querySelectorAll("video").forEach(releasePreviewVideo);
    state.card.remove();
    emitLitePreviewState(false);
  }

  function liteAllowed(anchor){
    return previewEnabled && typeof previewLiteEnabled !== "undefined" && previewLiteEnabled &&
      !document.hidden && !window.isPreviewOpen && !activeOpenPromise && !previewActivationTimer &&
      anchor?.isConnected && !anchor.closest('[data-dcb-policy],[data-dcb-list-hidden],[data-dcb-keyword-hidden],[data-dcb-keyword-soft-hidden],.dcb-account-activity-hidden,[hidden]') &&
      anchor.getClientRects().length > 0 && getComputedStyle(anchor).visibility !== "hidden";
  }

  const LITE_COMMENT_TRIGGER = '.reply_numbox,.reply_num';
  function liteHoverTarget(target){
    if (!(target instanceof Element) || target.closest('[data-dcb-owned],'+PREVIEW_CONTEXT_AUTHOR_SELECTOR)) return null;
    const cell = target.closest('.gall_tit,.ub-word,.title,.tit');
    if(!cell)return null;
    const comment = target.closest(LITE_COMMENT_TRIGGER);
    const anchor = target.closest('a[href*="board/view"]');
    const trigger = comment && cell.contains(comment) ? (comment.closest('.reply_numbox') || comment.closest('a') || comment) : anchor;
    if(!trigger || !cell.contains(trigger))return null;
    // Always fetch the article link, not the comment jump link. Both views
    // share a complete article snapshot, never a comment-only response.
    const titleLink = Array.from(cell.querySelectorAll('a[href*="board/view"]')).find(link=>!link.closest(LITE_COMMENT_TRIGGER) && !link.matches('[href*="#comment"],[href*="#focus_cmt"]'));
    const href = previewUrlFromTarget(titleLink || anchor || trigger);
    if(!href)return null;
    const url = new URL(href);url.hash='';
    return {anchor:trigger,trigger:comment || trigger,url:url.href,mode:comment?'comments':'article'};
  }

  function installLiteCss(){
    if (document.getElementById(LITE_ID+'-style')) return;
    const style = document.createElement('style');
    style.id = LITE_ID+'-style';
    style.textContent = `#${LITE_ID}{--lite-bg:#fff;--lite-fg:#253047;--lite-muted:#64748b;--lite-border:#cbd5e1;--lite-track:#e8edf5;--lite-accent:#6366f1;--lite-glow:#38bdf8;position:fixed;z-index:2147483000;pointer-events:none;width:min(680px,calc(100vw - 16px));box-sizing:border-box;padding:14px 16px;background:var(--lite-bg)!important;color:var(--lite-fg)!important;color-scheme:light;border:1px solid var(--lite-border);border-radius:0;box-shadow:0 16px 42px #10182826,0 2px 8px #10182814;font:13px/1.5 system-ui,sans-serif;overflow:hidden;display:flex;flex-direction:column;max-height:min(70vh,calc(100vh - 16px));animation:dcb-lite-enter 260ms cubic-bezier(.16,1,.3,1) both;transform-origin:top left}
      #${LITE_ID}[data-side=above]{transform-origin:bottom left;--lite-enter-y:5px}
      #${LITE_ID}[data-ready],#${LITE_ID}[data-interactive]{pointer-events:auto}
      #${LITE_ID} .dcb-lite-reveal{margin-inline-start:8px;padding:3px 8px;border:1px solid var(--lite-border);background:white;color:var(--lite-fg);cursor:pointer}
      #${LITE_ID} .dcb-lite-reveal:focus-visible{outline:2px solid var(--lite-accent);outline-offset:2px}
      #${LITE_ID} .dcb-lite-header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 9px;flex:none}
      #${LITE_ID} .dcb-lite-label{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--lite-muted);font-weight:700;letter-spacing:.02em}
      #${LITE_ID} .dcb-lite-label::before{content:"";width:8px;height:8px;flex:none;border-radius:50%;background:var(--lite-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--lite-accent) 17%,transparent);animation:dcb-lite-pulse 900ms ease-in-out infinite}
      #${LITE_ID}[data-ready] .dcb-lite-label::before,#${LITE_ID}[data-phase=message] .dcb-lite-label::before{animation:none}
      #${LITE_ID} .dcb-lite-status{font-size:11px;font-weight:600;color:var(--lite-muted);white-space:nowrap}
      #${LITE_ID} [data-dcb-filtered]{display:none!important}
      #${LITE_ID} .dcbpv-short{max-height:6em;overflow:hidden}
      #${LITE_ID} .dcbpv-tools{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
      #${LITE_ID} .dcb-lite-body{overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;min-height:0;text-align:left}
      #${LITE_ID} .dcb-lite-wait{display:flex;align-items:center;gap:10px;padding:7px 0 5px}
      #${LITE_ID} .dcb-lite-orbit{width:22px;height:22px;flex:none;border-radius:50%;border:2px solid var(--lite-track);border-top-color:var(--lite-accent);border-right-color:var(--lite-glow);box-sizing:border-box;animation:dcb-lite-spin 800ms linear infinite}
      #${LITE_ID} .dcb-lite-skeleton{display:grid;gap:6px;margin-top:10px}
      #${LITE_ID} .dcb-lite-skeleton i{display:block;height:5px;border-radius:6px;background:linear-gradient(100deg,var(--lite-track) 25%,color-mix(in srgb,var(--lite-glow) 20%,var(--lite-track)) 50%,var(--lite-track) 75%);background-size:220% 100%;animation:dcb-lite-shimmer 1000ms ease-in-out infinite}
      #${LITE_ID} .dcb-lite-skeleton i:nth-child(2){width:72%;animation-delay:100ms}
      #${LITE_ID} .dcb-lite-writer{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12px;color:var(--lite-muted);margin:0 0 10px}
      #${LITE_ID} .dcb-lite-writer:empty{display:none}
      #${LITE_ID} .dcb-lite-title{font-size:16px;font-weight:700;margin:0 0 8px;line-height:1.35;word-break:break-word}
      #${LITE_ID}[data-ready] .dcb-lite-title,#${LITE_ID}[data-ready] .dcb-lite-article{animation:dcb-lite-reveal 280ms cubic-bezier(.2,.7,.2,1) both}
      #${LITE_ID}[data-ready] .dcb-lite-article{animation-delay:45ms}
      #${LITE_ID} .dcb-lite-article{white-space:normal;overflow-wrap:anywhere;line-height:1.6}
      #${LITE_ID} .dcb-lite-article :is(img,video,iframe,table){max-width:100%!important;box-sizing:border-box}
      #${LITE_ID} .dcb-lite-article :is(img,video){height:auto!important;object-fit:contain;vertical-align:middle}
      #${LITE_ID} .dcb-lite-article video:not(.dcbpv-animated-media):not(.dcbpv-dccon){display:block;width:100%;min-height:120px;max-height:60vh;background:#111;border-radius:0}
      #${LITE_ID} .dcb-lite-article iframe{display:block;width:100%;aspect-ratio:16/9;height:auto;border:0;background:#111}
      #${LITE_ID} .dcb-lite-article :is(.dcbpv-movie-wrap,.dcbpv-youtube-wrap){width:100%;margin:8px 0}
      #${LITE_ID} .dcbpv-movie-wrap{background:#111;border-radius:0;overflow:hidden;position:relative}
      #${LITE_ID} .dcbpv-movie-wrap:has(> video){background:transparent}
      #${LITE_ID} .dcbpv-movie-wrap > video{display:block;width:100%;height:auto;max-height:60vh;margin:auto;background:#111}
      #${LITE_ID} .dcbpv-movie-wrap:not([data-dcbpv-native-fallback]) > iframe{display:none!important}
      #${LITE_ID} .dcbpv-movie-wrap:not([data-dcbpv-native-fallback]):not([data-dcbpv-movie-failed]):not(:has(> video)){aspect-ratio:16/9}
      #${LITE_ID} .dcbpv-movie-wrap:not([data-dcbpv-native-fallback]):not([data-dcbpv-movie-failed]):not(:has(> video))::after{content:"";position:absolute;inset:0;margin:auto;width:24px;height:24px;border:2px solid #ffffff50;border-top-color:#fff;border-radius:50%;animation:dcb-lite-spin .8s linear infinite}
      #${LITE_ID} .dcbpv-movie-wrap:not([data-dcbpv-native-fallback]) > .dcbpv-movie-note{display:none!important}
      #${LITE_ID} .dcbpv-movie-wrap[data-dcbpv-movie-failed] > .dcbpv-movie-note{display:block!important}
      #${LITE_ID} .dcbpv-movie-wrap[data-dcbpv-movie-failed]{background:#f1f5f9;padding:10px;box-sizing:border-box}
      #${LITE_ID} .dcbpv-movie-wrap[data-dcbpv-native-fallback] > iframe{height:min(300px,55vh);aspect-ratio:auto}
      #${LITE_ID} .dcbpv-movie-note,#${LITE_ID} .dcbpv-youtube-note{font-size:11px;color:var(--lite-muted);background:#fff;padding:4px 6px;margin:0}
      #${LITE_ID} .dcbpv-youtube-player{background:#111;border-radius:0;overflow:hidden;aspect-ratio:16/9}
      #${LITE_ID} .dcbpv-youtube-wrap[data-dcbpv-youtube-shorts="1"] .dcbpv-youtube-player{aspect-ratio:9/16;max-height:60vh;margin:auto;width:fit-content;min-width:min(100%,180px)}
      #${LITE_ID} .dcbpv-youtube-player iframe{width:100%!important;height:100%!important;aspect-ratio:auto}
      #${LITE_ID} .dcbpv-photo{isolation:isolate;display:block!important;position:relative!important;float:none!important;width:fit-content!important;max-width:100%;height:auto!important;margin:10px auto!important;padding:0!important;transform:none!important}
      #${LITE_ID} .dcbpv-photo > picture{display:block;max-width:100%}
      #${LITE_ID} .dcbpv-photo > img,#${LITE_ID} .dcbpv-photo > video,#${LITE_ID} .dcbpv-photo > picture > img{margin:0 auto;z-index:0!important}
      #${LITE_ID} .dcbpv-photo-number{position:absolute!important;inset:8px auto auto 8px!important;display:grid!important;place-items:center;z-index:2;float:none!important;width:auto!important;min-width:24px;height:24px!important;margin:0!important;padding:0 6px!important;border:1px solid #ffffff73;border-radius:6px;background:#0f172ad9!important;color:#fff!important;pointer-events:none;box-shadow:0 1px 4px #0005;transform:none!important}
      #${LITE_ID} .dcbpv-photo-index{display:block!important;position:static!important;float:none!important;width:auto!important;height:auto!important;margin:0!important;padding:0!important;background:none!important;color:inherit!important;font:700 12px/1 system-ui!important;text-indent:0!important;white-space:normal!important;transform:none!important}
      #${LITE_ID} .dcbpv-photo-number::before,#${LITE_ID} .dcbpv-photo-number::after,#${LITE_ID} .dcbpv-photo-index::before,#${LITE_ID} .dcbpv-photo-index::after{content:none!important}
      #${LITE_ID} button{cursor:pointer;padding:8px 12px;border:1px solid #94a3b8;border-radius:6px;background:transparent;color:inherit;font:inherit}
      #${LITE_ID} .dcb-lite-votes{flex:none;display:flex;gap:20px;padding-top:9px;margin-top:9px;border-top:1px solid #94a3b866;font-weight:600;animation:dcb-lite-reveal 250ms 70ms both}
      #${LITE_ID} .dcb-lite-comments{border-top:1px solid var(--lite-border);margin-top:12px;padding-top:12px;animation:dcb-lite-reveal 250ms ease-out both}
      #${LITE_ID}[data-instant],#${LITE_ID}[data-instant] :is(.dcb-lite-title,.dcb-lite-article,.dcb-lite-comments,.dcb-lite-votes){animation:none}
      #${LITE_ID} .dcb-lite-comments-heading{font-size:14px;font-weight:700;margin:0 0 8px}
      #${LITE_ID} .dcb-lite-comment-note{color:var(--lite-muted);font-size:12px;overflow-wrap:anywhere}
      #${LITE_ID} .dcbpv-comment-item{padding:9px 0;border-bottom:1px solid var(--lite-track);line-height:1.55;overflow-wrap:anywhere}
      #${LITE_ID} .dcbpv-comment-item:nth-child(n+21){content-visibility:auto;contain-intrinsic-block-size:auto 44px}
      #${LITE_ID} .dcbpv-comment-item.reply{margin-left:18px;padding-left:10px;border-left:2px solid var(--lite-border)}
      #${LITE_ID} .dcbpv-comment-meta{display:flex;justify-content:space-between;gap:8px;color:var(--lite-muted);font-size:11px;margin-bottom:4px}
      #${LITE_ID} .dcbpv-comment-meta .nickname{font-weight:700;color:var(--lite-fg)}
      #${LITE_ID} .dcbpv-comment-body :is(img,video){max-width:100%!important;height:auto!important;vertical-align:middle}
      #${LITE_ID} .dcbpv-filter-hidden,#${LITE_ID} .dcbpv-dccon-hidden,#${LITE_ID} .dcbpv-textcon-hidden,#${LITE_ID} .dcb-dccon-content-hidden,#${LITE_ID} .dcb-textcon-content-hidden{display:none!important}
      #${LITE_ID} .dcbpv-filter-summary{font-size:12px;color:var(--lite-muted);padding:6px 0}
      #${LITE_ID} .dcb-lite-progress{height:4px;flex:none;background:var(--lite-track);border-radius:4px;overflow:hidden;margin-top:12px}
      #${LITE_ID} .dcb-lite-progress::after{content:"";display:block;width:100%;height:100%;background:linear-gradient(90deg,var(--lite-accent),#818cf8,var(--lite-glow));border-radius:4px;transform-origin:left;animation:dcb-lite-progress var(--dcb-lite-delay) linear both}
      #${LITE_ID}[data-phase=fetch] .dcb-lite-progress::after{width:40%;animation:dcb-lite-scan 800ms ease-in-out infinite alternate;transform-origin:center}
      @keyframes dcb-lite-enter{from{opacity:0;transform:translateY(var(--lite-enter-y,-5px)) scale(.975)}to{opacity:1;transform:none}}
      @keyframes dcb-lite-reveal{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
      @keyframes dcb-lite-progress{from{transform:scaleX(0)}to{transform:scaleX(1)}}
      @keyframes dcb-lite-scan{from{transform:translateX(0)}to{transform:translateX(150%)}}
      @keyframes dcb-lite-spin{to{transform:rotate(360deg)}}
      @keyframes dcb-lite-pulse{50%{box-shadow:0 0 0 6px transparent}}
      @keyframes dcb-lite-shimmer{to{background-position:-120% 0}}
      @media(prefers-reduced-motion:reduce){#${LITE_ID},#${LITE_ID} *,#${LITE_ID} *::before,#${LITE_ID} *::after{animation:none!important;transition:none!important}#${LITE_ID} .dcb-lite-progress::after{transform:none}#${LITE_ID}[data-phase=fetch] .dcb-lite-progress::after{width:100%;opacity:.65}}
      #${LITE_ID} :is(.dcb-lite-title,.dcb-lite-article,.dcb-lite-comments,.dcb-lite-votes){color:var(--lite-fg);background:transparent}
      `;
    (document.head || document.documentElement).appendChild(style);
  }

  function positionLite(state){
    const rect = state.anchor.getBoundingClientRect();
    const card = state.card;
    const below = innerHeight - rect.bottom - 16, above = rect.top - 16;
    // Keep the trigger exposed so the pointer can cross into the card.
    const side = below >= above;
    card.dataset.side = side ? "below" : "above";
    card.style.maxHeight = `min(70vh, ${Math.max(80, side ? below : above)}px)`;
    const width = card.offsetWidth;
    card.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8))+'px';
    card.style.top = side ? `${rect.bottom + 4}px` : 'auto';
    card.style.bottom = side ? 'auto' : `${innerHeight - rect.top + 4}px`;
  }

  // Reuse the existing article, media, author, vote and comment parsers
  // without activating the full preview lifecycle.
  async function liteSnapshot(html, url, fetchedUrl,signal){
    const doc = document.implementation.createHTMLDocument('');
    doc.documentElement.innerHTML = html;
    const mode = new URL(fetchedUrl).hostname === 'm.dcinside.com' ? 'mobile' : 'desktop';
    const content = findBestContent(doc, mode);
    checkArticleAccess(doc,fetchedUrl,content);
    if (!content) throw new Error('본문을 찾지 못했습니다. 우클릭 미리보기를 이용해 주세요.');
    const root = findArticleRoot(content, doc);
    const title = pickTitle(doc, root, content);
    const total = mode === 'mobile' ? previewMobileCommentTotal(doc,url,fetchedUrl) : previewNativeCommentTotal(doc,articleNumberFrom(url,doc),galleryIdFrom(url));
    const info = previewRequestInfo(url,doc);
    const items = collectCommentItems(doc,root);
    const commentsHTML = items.length>200
      ? await serializeLargeThread(items,previewCommentRowHTML,fetchedUrl,signal)
      : buildCommentsHTML(doc,root,fetchedUrl,items);
    return liteSnapshotFromData({ title, writerHTML: buildWriterHTML(doc, root, fetchedUrl), articleHTML: articleHTMLFromElement(content, fetchedUrl), counts: extractCounts(doc, root, title), fetchedUrl,
      commentsHTML, commentTotal: total,
      expectedComments: total ?? commentCountFromText(doc,root), commentRequest: info.id && info.no ? commentRequestBodies(info)[0] : '' });
  }

  function liteSnapshotFromData(data){
    const article = document.createElement('template');
    article.innerHTML = data.articleHTML || '';
    // Cached snapshots use the same narrowly scoped article cleanup.
    removePreviewVideoSettingsHint(article.content);
    const text = article.content.cloneNode(true);
    text.querySelectorAll('script,style,iframe,video,audio,object,embed,svg,form,noscript,template').forEach(node=>node.remove());
    text.querySelectorAll('br').forEach(node=>node.replaceWith('\n'));
    text.querySelectorAll('p,div,li,blockquote,h1,h2,h3,h4,pre').forEach(node=>node.append('\n'));
    const body = (text.textContent || '').replace(/[^\S\n]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();
    const inlineCount = actualCommentItemCountFromHtml(data.commentsHTML);
    const html = inlineCount ? data.commentsHTML : '';
    const total = Number.isSafeInteger(data.commentTotal) ? Math.max(data.commentTotal,inlineCount) : data.expectedComments > 0 ? data.expectedComments : null;
    return { title: data.title || '', writerHTML: data.writerHTML || '', articleHTML: article.innerHTML, counts: {...data.counts}, fetchedUrl: data.fetchedUrl || data.url, body,
      commentTotal: total, inlineCount, commentsHTML: html, commentRequest: data.commentRequest || '', commentPages: new Map() };
  }

  function liteFilter(data, conf){
    const writer = document.createElement('template');
    writer.innerHTML = data.writerHTML;
    const node = writer.content.querySelector('.gall_writer,.ub-writer');
    const meta = previewWriterFromNode(node);
    if (conf.userBlockEnabled !== false && previewWriterBlocked(meta, previewBlockMatcher(conf.blockedUids || [])) ||
        conf.hideAnonymousEnabled && previewIsAnonymous(meta,node) || conf.hideForeignIpEnabled && previewIsForeignNetwork(meta)) return {message:'차단 설정으로 가린 게시글입니다.'};
    // Fail closed if author-based filters are active but the author is unknown.
    if (!node && (conf.hideAnonymousEnabled || conf.hideForeignIpEnabled || (conf.userBlockEnabled !== false && conf.blockedUids?.length))) return {message:'작성자 정보를 확인하지 못했습니다. 우클릭 미리보기를 이용해 주세요.'};
    const matcher = globalThis.DCBKeywordMatcher;
    const match = matcher?.findKeyword || findPreviewKeyword;
    let keyword = false;
    for (const kind of ['Block','Hide']) {
      if (!conf['keyword'+kind+'Enabled']) continue;
      const keywords = previewKeywords(conf[kind === 'Block' ? 'blockedKeywords' : 'hiddenKeywords']);
      if (matcher) keywords.unshift(...matcher.prepareCategories(conf['keyword'+kind+'Categories']));
      else if (Object.values(conf['keyword'+kind+'Categories'] || {}).some(Boolean)) return {message:'키워드 설정 확인 후 우클릭 미리보기를 이용해 주세요.'};
      const targets = conf['keyword'+kind+'Targets'] || PREVIEW_FILTER_DEFAULTS['keyword'+kind+'Targets'];
      if ((targets.viewTitle && match(data.title,keywords)) || (targets.viewBody && match(data.body,keywords))) keyword = true;
    }
    return {keyword, authorUid:meta.uid};
  }

  function liteRevealButton(state, onReveal){
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dcb-lite-reveal';
    button.textContent = '이번만 보기';
    let checking = false;
    button.addEventListener('click', async event => {
      if (!event.isTrusted || checking || !state.card.contains(button) || liteState !== state) return;
      checking = true;
      try {
        const latest = await previewSettings({forLite:true,url:state.url});
        if (liteState !== state || state.abort.signal.aborted || !state.card.contains(button)) return;
        const target = liteHoverTarget(state.trigger);
        if (!liteAllowed(state.anchor) || target?.url !== state.url || target?.mode !== state.mode ||
            JSON.stringify(latest) !== JSON.stringify(state.settings)) {
          cancelLitePreview();
          return;
        }
        if (!button.getClientRects().length || button.closest('.dcb-account-activity-hidden,.dcb-account-activity-pending')) return;
        const focused = document.activeElement === button && button.matches(':focus-visible');
        onReveal();
        if (focused && !button.isConnected) state.card.focus({preventScroll:true});
      } catch {
        if (liteState === state) cancelLitePreview();
      } finally {
        checking = false;
      }
    });
    return button;
  }

  function renderLiteArticle(state, data, conf){
    const body = state.card.querySelector('.dcb-lite-body');
    const title = document.createElement('h3'); title.className = 'dcb-lite-title'; title.textContent = data.title || '제목 없음';
    const article = document.createElement('article'); article.className = 'dcb-lite-article dcbpv-article';
    const template = document.createElement('template'); template.innerHTML = data.articleHTML;
    const fragment = template.content;
    // Do not attach media until author/keyword filters have completed.
    if(conf.hideDccon)applyDcconFilter(fragment);
    if(conf.hideDccon || conf.hideTextCon)applyTextConFilter(fragment);
    fragment.querySelectorAll('.dcbpv-dccon-hidden,.dcbpv-textcon-hidden').forEach(node=>node.remove());
    fragment.querySelectorAll('audio,object,embed,form,script,style,link,meta').forEach(node=>node.remove());
    if(reading.previewNoMedia) omitPreviewMedia(fragment);
    fragment.querySelectorAll('img').forEach(img=>{img.loading='lazy';img.decoding='async';});
    fragment.querySelectorAll('video').forEach(video=>{
      // The shared normalizer has already classified DCInside's MP4/WebM
      // GIF replacements (and DCCon). Preserve image-like playback rather
      // than overwriting the marker with ordinary video controls.
      if (video.matches(`.${PREVIEW_ANIMATED_MEDIA_CLASS},.dcbpv-dccon`) || hasAnimatedMediaHint(video)) {
        configureAnimatedPreviewVideo(video);
      } else {
        configureOrdinaryPreviewVideo(video);
        video.removeAttribute('autoplay');
        video.preload='none';
      }
    });
    // Only validated native/YouTube players may load, and only in view.
    // Polls and arbitrary external frames are not executed in a hover card.
    const players = new Map();
    for(const video of fragment.querySelectorAll('video:not(.dcbpv-animated-media):not(.dcbpv-dccon)')){
      if(!hasAnimatedMediaHint(video))players.set(video,{video});
    }
    for(const frame of fragment.querySelectorAll('iframe')){
      const base = data.fetchedUrl || state.url;
      const movie = dcMoviePlayerUrl(frame,base);
      const youtube = previewYouTubeMediaFromFrame(frame,base);
      if(!movie && !youtube){frame.remove();continue;}
      frame.removeAttribute('src');frame.loading='lazy';
      if(movie){
        const wrapper = frame.closest('.dcbpv-movie-wrap');
        if(!wrapper){frame.remove();continue;}
        // A full-preview snapshot can carry old hydration state.
        delete wrapper.dataset.dcbpvMovieRequested;
        delete wrapper.dataset.dcbpvNativeFallback;
        delete wrapper.dataset.dcbpvMovieFailed;
        frame.dataset.src=movie.href;
        players.set(wrapper,{movie,frame});
      }else{
        const wrapper = frame.closest('.dcbpv-youtube-player') || frame;
        const embed = new URL(youtube.embedUrl);embed.searchParams.set('autoplay','0');
        players.set(wrapper,{youtube:embed.href,frame});
      }
    }
    // Links must not replace the list page while interacting with the card.
    fragment.querySelectorAll('a[href]').forEach(a=>{a.target='_blank';a.rel='noopener noreferrer';});
    if(state.authorUid) article.dataset.uid=state.authorUid;
    article.append(fragment);
    // The full preview uses an observer tied to its own overlay. Reuse its
    // numbering function without altering that lifecycle or its observers.
    numberPreviewArticlePhotos(article);
    const writer=document.createElement('div');writer.className='dcbpv-writer dcb-lite-writer';writer.innerHTML=data.writerHTML || '';
    body.replaceChildren(title,writer,article);
    preparePreviewVideoControls(article,state.url);
    preparePreviewPresentation(state.card);
    if(conf.showUidBadge)addUidBadges(writer);
    if(conf.showMemberIpInfo!==false)refreshPreviewMemberIpBadges(writer);
    refreshPreviewUserMemos(writer);
    emitPreviewContent(state.card);
    article.addEventListener('load',event=>{
      if(event.target.tagName!=='IMG' || state.photoFrame)return;
      state.photoFrame=requestAnimationFrame(()=>{
        state.photoFrame=0;
        if(liteState===state)numberPreviewArticlePhotos(article);
      });
    },{capture:true,signal:state.abort.signal});
    prepareLitePlayers(state,body,players,data);
    const votes = document.createElement('div');votes.className='dcb-lite-votes';
    const up = document.createElement('span'), down = document.createElement('span');
    up.textContent = `개추 ${data.counts.up || '0'}${data.counts.upMember ? ` (${data.counts.upMember})` : ''}`;
    down.textContent = `비추 ${data.counts.down || '0'}`;
    votes.append(up,down);state.card.append(votes);
    renderLiteComments(state,data,conf);
  }

  // Native player documents are secondary media reads, not article/comment
  // bridge reads. Pace them separately, resolve only visible players, and never
  // schedule a second attempt for a player that has already been started.
  function prepareLitePlayers(state,scroll,players,data){
    if(!players.size)return;
    const visible=new Set();
    let busy=false;
    const current=()=>liteState===state && !state.abort.signal.aborted;
    const inView=node=>{
      const r=node.getBoundingClientRect(), b=scroll.getBoundingClientRect();
      return r.width>0 && r.height>0 && r.bottom>b.top && r.top<b.bottom && r.right>b.left && r.left<b.right;
    };
    const drain=async()=>{
      clearTimeout(state.movieTimer);state.movieTimer=0;
      if(!current() || busy)return;
      for(const node of visible){
        const player=players.get(node);
        if(!player || !node.isConnected || !inView(node))continue;
        if(player.video){
          players.delete(node);visible.delete(node);state.movieObserver?.unobserve(node);
          player.video.preload='metadata';
          continue;
        }
        if(player.youtube){
          players.delete(node);visible.delete(node);state.movieObserver?.unobserve(node);
          player.frame.src=player.youtube;
          continue;
        }
        if(Date.now()<liteMovieCooldownUntil){
          players.delete(node);visible.delete(node);state.movieObserver?.unobserve(node);
          node.dataset.dcbpvMovieFailed='1';player.frame.remove();
          const note=document.createElement('p');note.textContent='동영상 요청이 제한되었습니다. 잠시 후 원문에서 확인해 주세요.';node.append(note);
          continue;
        }
        const wait=liteMovieLastRequestAt+LITE_READ_GAP_MS-Date.now();
        if(wait>0){state.movieTimer=setTimeout(()=>void drain(),wait);return;}
        players.delete(node);visible.delete(node);state.movieObserver?.unobserve(node);
        liteMovieLastRequestAt=Date.now();busy=true;
        try{
          await loadPreviewMovie(node,state.url,state.abort.signal,{data,directOnly:true,onLimited:()=>{liteMovieCooldownUntil=Date.now()+120000;}});
        }finally{busy=false;if(current())void drain();}
        return;
      }
    };
    if(typeof IntersectionObserver==='function'){
      state.movieObserver=new IntersectionObserver(entries=>{
        for(const entry of entries){if(entry.isIntersecting)visible.add(entry.target);else visible.delete(entry.target);}
        void drain();
      },{root:scroll,threshold:0});
      players.forEach((_,node)=>state.movieObserver.observe(node));
    }else{
      players.forEach((_,node)=>visible.add(node));
      scroll.addEventListener('scroll',()=>void drain(),{passive:true,signal:state.abort.signal});
      state.movieTimer=setTimeout(()=>void drain(),0);
    }
  }

  // Apply the existing comment identity, keyword and reply filters before
  // mounting any remote media. Unidentified raw fallback markup is not shown.
  async function liteCommentFragment(records,conf,state,matcher){
    const template=document.createElement('template');
    const root=template.content;
    const list=root.ownerDocument.createElement('div');
    list.className='dcbpv-comment-list';
    root.append(list);
    // Move freshly parsed rows between inert fragments. Only a cross-page
    // cascade needs to reconstruct earlier rows from their clean snapshot.
    for(const [index,record] of records.entries()){
      if(records.length>200 && index && index%50===0)await yieldComments(state.abort.signal);
      if(record.row){
        list.append(record.row);
        record.row=null;
      }else{
        const saved=root.ownerDocument.createElement('template');
        saved.innerHTML=record.html;
        list.append(saved.content);
      }
    }
    const kwMatcher=globalThis.DCBKeywordMatcher;
    const match=kwMatcher?.findKeyword || findPreviewKeyword;
    const rules=[];
    for(const kind of ['Block','Hide']){
      if(!conf['keyword'+kind+'Enabled'] || !(conf['keyword'+kind+'Targets'] || PREVIEW_FILTER_DEFAULTS['keyword'+kind+'Targets']).comments)continue;
      const words=previewKeywords(conf[kind==='Block'?'blockedKeywords':'hiddenKeywords']);
      if(kwMatcher)words.unshift(...kwMatcher.prepareCategories(conf['keyword'+kind+'Categories']));
      else if(Object.values(conf['keyword'+kind+'Categories'] || {}).some(Boolean))throw new Error('댓글 키워드 설정 확인 실패');
      rules.push(words);
    }
    if(conf.hideComment)applyCommentUiFilter(root);
    if(conf.hideImgComment)applyImageCommentFilter(root);
    if(conf.hideDccon)applyDcconFilter(root);
    if(conf.hideDccon || conf.hideTextCon)applyTextConFilter(root);
    const keywordRows = new Map();
    for(const [index,row] of [...list.children].entries()){
      if(records.length>200 && index && index%50===0)await yieldComments(state.abort.signal);
      const meta=previewWriterFromNode(row);
      if (conf.previewCommentBadges === true) markCommentIdentity(row,state.authorUid);
      if(conf.doryBlockEnabled!==false && commentLooksAutomated(row,{...meta,nick:meta.nick || row.dataset.nick}))markPreviewCommentBlocked(row,'dory');
      if(conf.userBlockEnabled!==false && previewWriterBlocked(meta,matcher))markPreviewCommentBlocked(row,'user');
      if(conf.hideAnonymousEnabled && previewIsAnonymous(meta,row))markPreviewCommentBlocked(row,'anonymous');
      if(conf.hideForeignIpEnabled && previewIsForeignNetwork(meta))markPreviewCommentBlocked(row,'foreign');
      if(rules.some(words=>match(row.querySelector('.dcbpv-comment-body')?.textContent || row.textContent || '',words))){
        if (!row.classList.contains('dcbpv-filter-hidden') && !row.classList.contains('deleted')) keywordRows.set(row, records[index]);
        markPreviewCommentBlocked(row,keywordRows.has(row) ? 'keyword-hide' : 'keyword');
      }
    }
    list.dataset.userBlockReplyMode=conf.userBlockReplyMode==='hide'?'hide':'show';
    cascadePreviewBlockedReplies(root);
    // Keep parent policy independent of revealing a single comment.
    for(const row of keywordRows.keys()){
      if(row.dataset.dcbpvBlockedParent) keywordRows.delete(row);
      else row.classList.remove('dcbpv-filter-hidden');
    }
    root.querySelectorAll('.dcbpv-filter-hidden,.dcbpv-dccon-hidden,.dcbpv-textcon-hidden,.dcb-dccon-content-hidden,.dcb-textcon-content-hidden,audio,iframe,object,embed,form,script,style,link,meta,button,input,textarea,select').forEach(node=>node.remove());
    root.querySelectorAll('img').forEach(img=>{img.loading='lazy';img.decoding='async';});
    root.querySelectorAll('video').forEach(video=>{
      if(video.matches(`.${PREVIEW_ANIMATED_MEDIA_CLASS},.dcbpv-dccon`) || hasAnimatedMediaHint(video))configureAnimatedPreviewVideo(video);
      else{configureOrdinaryPreviewVideo(video);video.removeAttribute('autoplay');video.preload='none';}
    });
    root.querySelectorAll('a[href]').forEach(a=>{a.target='_blank';a.rel='noopener noreferrer';});
    for(const [row,record] of keywordRows){
      record.button = null;
      if(record.revealed) continue;
      const body = row.querySelector(':scope > .dcbpv-comment-body');
      if(!body){row.remove();continue;}
      // The sanitized children stay in the inert template until this exact
      // notice is activated. A later page may already have replaced the row.
      const content = root.ownerDocument.createDocumentFragment();
      content.append(...body.childNodes);
      record.button = liteRevealButton(state, () => {
        record.revealed = true;
        record.button = null;
        body.replaceChildren(content);
        preparePreviewVideoControls(body,state.url);
        emitPreviewContent(row,[row]);
      });
      body.replaceChildren('차단 키워드가 포함된 댓글입니다.', record.button);
    }
    return list;
  }

  function setLiteLoadingText(state){
    state.card.querySelector('.dcb-lite-status').textContent = '불러오는 중';
    state.card.querySelector('.dcb-lite-wait-text').textContent = state.mode==='comments' ? '댓글을 불러오는 중…' : '본문을 불러오는 중…';
  }

  // Wait only for the local/global read gate, never retry a server response.
  async function waitLiteRead(ms,state,busy=false){
    const {signal}=state.abort;
    const until=Date.now()+ms;
    const status=state.card.querySelector('.dcb-lite-status');
    const update=()=>{status.textContent='약 '+Math.max(1,Math.ceil((until-Date.now())/1000))+'초 남음';};
    state.waiting=true;
    state.card.querySelector('.dcb-lite-wait-text').textContent=busy
      ? '다른 미리보기를 불러오는 중입니다. 잠시만 기다려 주세요.'
      : '디시인사이드 서버에서 연속 요청을 제한할 수 있어 잠시 대기합니다. 양해 부탁드립니다.';
    update();
    const countdown=setInterval(update,1000);
    try {
      await waitLiteTimer(ms,signal);
    } finally {
      clearInterval(countdown);
      state.waiting=false;
      if(liteState===state && !signal.aborted)setLiteLoadingText(state);
    }
  }

  function waitLiteTimer(ms,signal){
    return new Promise((resolve,reject)=>{
      if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}
      const abort=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));};
      const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},Math.max(0,ms));
      signal.addEventListener('abort',abort,{once:true});
    });
  }

  async function fetchLiteRead(state){
    const {url,abort:{signal}}=state;
    const deadline=Date.now()+15000;
    let settings;
    for(;;){
      const wait = LITE_READ_GAP_MS-(Date.now()-liteLastRequestAt);
      if(!state.hoverOnly && wait>0)await waitLiteRead(wait,state);
      if(signal.aborted)throw new DOMException('Aborted','AbortError');
      try{
        liteLastRequestAt=Date.now();
        const response=fetchText(url,signal,{previewLite:true,previewLiteInstant:state.hoverOnly});
        // Overlap local reads with the GET. A settings change aborts this card.
        // Handle rejection immediately, including when the GET fails first.
        settings ??= previewSettings({forLite:true,url:state.url}).catch(()=>null);
        return {response:await response,settings};
      }catch(error){
        // Only a background gate rejection, before any network request, can wait again.
        if(!error.liteGateWaitMs || Date.now()+error.liteGateWaitMs>deadline || signal.aborted)throw error;
        liteLastRequestAt=Date.now()-LITE_READ_GAP_MS;
        await waitLiteRead(error.liteGateWaitMs,state,error.liteBusy);
      }
    }
  }

  function liteReadNotice(error){
    if(error.status===429)return '디시인사이드 서버에서 요청을 일시적으로 제한했습니다. 잠시 후 다시 확인해 주세요. 양해 부탁드립니다.';
    if(error.liteCooldownMs>0)return '디시인사이드 서버의 제한 또는 일시적인 오류로 미리보기를 잠시 중단했습니다. 약 '+Math.ceil(error.liteCooldownMs/1000)+'초 후 다시 확인해 주세요. 양해 부탁드립니다.';
    if(error.liteBusy)return '다른 미리보기를 불러오는 중입니다. 잠시 후 다시 확인해 주세요.';
    return '';
  }

  function renderLiteComments(state,data,conf){
    const section=document.createElement('section');section.className='dcb-lite-comments dcbpv-comments';
    const heading=document.createElement('h4');heading.className='dcb-lite-comments-heading';
    const rows=document.createElement('div');rows.className='dcb-lite-comment-rows dcbpv-comment-html';
    const note=document.createElement('span');note.className='dcb-lite-comment-note';note.setAttribute('aria-live','polite');
    section.append(heading,rows,note);state.card.querySelector('.dcb-lite-body').append(section);
    const signal=state.abort.signal;
    const current=()=>liteState===state && !signal.aborted;
    const raw=new Map();
    const matcher=previewBlockMatcher(conf.blockedUids || []);
    let pending=[];
    let loaded=0;
    async function collect(html,source){
      const template=document.createElement('template');
      const offsets=commentRowIndexes.get(html)?.offsets;
      const batched=offsets?.length>201;
      // API page one supersedes the inline sample. Carry a reveal only for
      // the same native ID and identical sanitized row in both samples.
      const inline = source==='page:1' ? new Map(raw) : null;
      if(inline)raw.clear();
      let added=0;
      function add(row,index){
        const id=row.dataset.dcbpvNativeId;
        const html=row.outerHTML;
        let key=id?'id:'+id:null;
        const previous=raw.get(key);
        if(previous && previous.source!==source && previous.html===html)return;
        if(previous){
          previous.ambiguous=true;
          if(inline)previous.revealed=false;
        }
        if(!key || previous)key=source+':'+index;
        const sample=inline?.get(key);
        const record={row,html,source,revealed:!!(id && !previous && sample?.revealed && !sample.ambiguous && sample.html===html)};
        raw.set(key,record);
        pending.push(record);
        added++;
      }
      if(batched){
        for(let i=0;i<offsets.length-1;i+=50){
          if(i)await yieldComments(signal);
          template.innerHTML=html.slice(offsets[i],offsets[Math.min(i+50,offsets.length-1)]);
          [...template.content.children].forEach((row,j)=>add(row,i+j));
        }
      }else{
        template.innerHTML=html;
        template.content.querySelector('.dcbpv-comment-list')?.querySelectorAll(':scope > .dcbpv-comment-item').forEach(add);
      }
      return added;
    }
    async function show(page=0){
      if(!current())return;
      heading.textContent=previewCommentTitle(data.commentTotal);
      if(!pending.length)return;
      // A leading reply can inherit a hidden parent from the previous page.
      // Native parent IDs may also become ambiguous under the hide policy.
      const existing=page>1 && conf.userBlockReplyMode!=='hide' && !previewCommentIsReplyRow(pending[0].row)
        ? rows.querySelector(':scope > .dcbpv-comment-list') : null;
      const records=existing ? pending : [...raw.values()];
      pending=[];
      const focused=records.find(record=>record.button && record.button===document.activeElement);
      const list=await liteCommentFragment(records,conf,state,matcher);
      if(!current())return;
      const addedRows=[...list.children];
      if(existing){
        existing.append(...addedRows);
      }else{
        rows.querySelectorAll('video').forEach(releasePreviewVideo);
        rows.replaceChildren(list);
      }
      const visible=(existing || list).querySelectorAll(':scope > .dcbpv-comment-item').length;
      summarizeHiddenComments(rows,raw.size-visible);
      focused?.button?.focus({preventScroll:true});
      preparePreviewPresentation(rows,existing ? addedRows : null);
      preparePreviewVideoControls(rows,state.url,existing ? addedRows : [rows]);
      refreshCommentOrder(section);
      commentToolbar(section,data,state.authorUid);
      syncCommentClock(state.card,conf);
      const batchMemos=existing && typeof globalThis.DCBUserMemo?.refreshMany==='function';
      for(const scope of existing ? addedRows : [rows]){
        if(conf.showUidBadge)addUidBadges(scope);
        if(conf.showMemberIpInfo!==false)refreshPreviewMemberIpBadges(scope);
        if(!batchMemos)refreshPreviewUserMemos(scope);
      }
      if(batchMemos)globalThis.DCBUserMemo.refreshMany(addedRows);
      emitPreviewContent(rows,addedRows);
    }
    const run=async()=>{
      const signatures=new Set();
      section.setAttribute('aria-busy','true');
      note.textContent='댓글을 불러오는 중…';
      try{
        if(data.commentsHTML)await collect(data.commentsHTML,'inline');
        await show();
        if(!current())return;
        if(data.commentTotal===0){note.textContent='등록된 댓글이 없습니다.';return;}
        if(data.commentTotal!==null && raw.size>=data.commentTotal){note.textContent='';return;}
        if(!data.commentRequest){
          note.textContent=data.commentTotal!==null && raw.size<data.commentTotal?'일부 댓글을 불러오지 못했습니다.':'';
          return;
        }
        for(let page=1;page<=100 && current();page++){
          let result=data.commentPages.get(page);
          if(!result){
            const params=new URLSearchParams(data.commentRequest);params.set('comment_page',String(page));
            // Comments follow the article immediately; only new article reads use the hover pacing gate.
            const response=await fetchText('https://gall.dcinside.com/board/comment/',signal,{previewLite:true,method:'POST',body:params.toString(),referrer:state.url,accept:'application/json,text/javascript,text/html,*/*;q=0.8',headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','X-Requested-With':'XMLHttpRequest'}});
            if(!current())return;
            const payload=parseLooseJson(response.text);
            const html=await commentResponseToHtml(response.text,response.finalUrl || state.url,payload,signal);
            if(!current())return;
            const total=parsePreviewCommentTotal(payload?.total_cnt);
            if(!actualCommentItemCountFromHtml(html) && total!==0 && !(Array.isArray(payload?.comments) && payload.comments.length===0))throw new Error('댓글 응답 오류');
            result={html,total};
            const bytes=[...data.commentPages.values()].reduce((sum,item)=>sum+item.html.length,0);
            if(data.commentPages.size<8 && bytes+html.length<=256*1024){
              data.commentPages.set(page,result);
              const entry=liteCache.get(previewCacheKey(state.url));
              if(entry?.data===data){
                entry.bytes+=2*html.length;
                trimPreviewCache(liteCache, 16, LITE_CACHE_BYTE_LIMIT);
              }
            }
          }
          if(!current())return;
          if(result.total!==null)data.commentTotal=result.total;
          const count=actualCommentItemCountFromHtml(result.html);
          if(!count){await show();if(!current())return;note.textContent=data.commentTotal===0?'등록된 댓글이 없습니다.':data.commentTotal!==null && loaded<data.commentTotal?'일부 댓글을 불러오지 못했습니다.':'';return;}
          if(signatures.has(result.html)){note.textContent='일부 댓글을 불러오지 못했습니다.';return;}
          signatures.add(result.html);
          const added=await collect(result.html,'page:'+page);loaded+=count;
          await show(page);
          if(!current())return;
          if(data.commentTotal!==null && raw.size>=data.commentTotal){note.textContent='';return;}
          if(!added){note.textContent='일부 댓글을 불러오지 못했습니다.';return;}
        }
        if(current())note.textContent='일부 댓글을 불러오지 못했습니다.';
      }catch(error){if(current())note.textContent=liteReadNotice(error) || (raw.size?'일부 댓글을 불러오지 못했습니다.':'댓글을 불러오지 못했습니다.');}
      finally{if(current())section.setAttribute('aria-busy','false');}
    };
    void run();
  }

  function stillHoveringLite(state){
    if(!liteAllowed(state.anchor))return false;
    if(state.anchor.matches(':hover'))return true;
    // Firefox can dispatch pointerover before updating :hover, even through
    // the microtasks that complete a cache hit. Verify the trusted hit instead.
    return state.point && liteContains(state,document.elementFromPoint(state.point.x,state.point.y));
  }

  async function finishLitePreview(state){
    if (liteState !== state || (!state.point && !stillHoveringLite(state))) { if(liteState===state)cancelLitePreview(); return; }
    const body = state.card.querySelector('.dcb-lite-body');
    state.card.dataset.phase = 'fetch';
    setLiteLoadingText(state);
    try {
      const key = previewCacheKey(state.url);
      const entry = liteCache.get(key);
      let data = entry && Date.now()-entry.time<CACHE_TTL ? entry.data : null;
      const full = !data && readPreviewCache(state.url);
      let settings;
      if(!data && full && !full.articleUnavailable){
        const snapshot=liteSnapshotFromData(full);
        if(snapshot.commentTotal!==null && snapshot.inlineCount>=snapshot.commentTotal)data=snapshot;
      }
      if (!data) {
        // Exactly one automatic article GET; comments are sequential, immediate reads.
        const read = await fetchLiteRead(state);
        const response = read.response;
        settings = read.settings;
        if (liteState !== state || state.abort.signal.aborted) return;
        data = await liteSnapshot(response.text,state.url,response.finalUrl || state.url,state.abort.signal);
        if (liteState !== state || state.abort.signal.aborted) return;
        // The full cache is never polluted by this partial snapshot.
        liteCache.delete(key);
        const bytes=2*(data.articleHTML.length + data.writerHTML.length + data.commentsHTML.length + data.body.length);
        if(bytes<1024*1024){
          liteCache.set(key,{time:Date.now(),data,bytes});
          trimPreviewCache(liteCache, 16, LITE_CACHE_BYTE_LIMIT);
        }
      }
      const conf = await (settings || previewSettings({forLite:true,url:state.url}));
      if(!conf)throw new Error('Preview settings unavailable');
      if(liteState!==state || !stillHoveringLite(state)) { if(liteState===state)cancelLitePreview(); return; }
      const result = liteFilter(data,conf);
      state.authorUid = result.authorUid;
      state.settings = conf;
      const render = () => {
        if(state.mode==='comments'){
          const title=document.createElement("h3");title.className="dcb-lite-title";title.textContent=data.title || "제목 없음";
          body.replaceChildren(title);
          renderLiteComments(state,data,conf);
        }else renderLiteArticle(state,data,conf);
        body.scrollTop=0;
        state.card.dataset.ready='1';
        state.card.dataset.phase='ready';
        delete state.card.dataset.interactive;
        state.card.querySelector('.dcb-lite-status')?.remove();
        positionLite(state);
      };
      if(result.message)body.textContent=result.message;
      else if(result.keyword){
        state.card.dataset.interactive='1';
        body.replaceChildren('차단 키워드가 포함된 게시글입니다.',liteRevealButton(state,render));
      }else{
        render();
      }
    } catch(error) {
      if(liteState!==state || state.abort.signal.aborted) return;
      body.textContent = liteReadNotice(error) || handleArticleReadFailure(state.url,error,state.mode==='comments' ? '댓글을 불러오지 못했습니다.' : '본문을 불러오지 못했습니다.');
    }
    if(liteState===state){
      state.card.querySelector('.dcb-lite-progress')?.remove();
      state.card.dataset.phase = state.card.hasAttribute('data-ready') ? 'ready' : 'message';
      if(state.card.hasAttribute('data-ready'))state.card.querySelector('.dcb-lite-status')?.remove();
      else state.card.querySelector('.dcb-lite-status').textContent='안내';
      state.card.setAttribute('aria-busy','false');
      positionLite(state);
    }
  }

  function startLitePreview({anchor,trigger,url,mode},event){
    if (liteState?.anchor===anchor && liteState.mode===mode && liteState.url===url) return;
    cancelLitePreview();
    if(!liteAllowed(anchor))return;
    installLiteCss();
    const card=document.createElement('div');
    card.id=LITE_ID;card.dataset.dcbpvUrl=url;card.dataset.dcbOwned='preview-lite';card.dataset.mode=mode;card.dataset.phase='wait';card.setAttribute('role','status');card.setAttribute('aria-busy','true');
    card.tabIndex=-1;
    const seconds = typeof previewLiteDelay === 'number' ? previewLiteDelay : null;
    const delayMs = seconds !== null && globalThis.DCBSettingsSchema?.valid('previewLiteDelay',seconds)
      ? Math.round(seconds * 1000) : LITE_DELAY_MS;
    card.style.setProperty('--dcb-lite-delay',delayMs+'ms');
    if(delayMs===0)card.dataset.instant='1';
    card.innerHTML='<div class="dcb-lite-header"><strong class="dcb-lite-label">미리보기 라이트</strong><span class="dcb-lite-status">대기 중</span></div><div class="dcb-lite-body"><div class="dcb-lite-wait"><span class="dcb-lite-orbit" aria-hidden="true"></span><span class="dcb-lite-wait-text"></span></div><div class="dcb-lite-skeleton" aria-hidden="true"><i></i><i></i></div></div><div class="dcb-lite-progress" aria-hidden="true"></div>';
    document.documentElement.appendChild(card);
    card.querySelector('.dcb-lite-wait-text').textContent=mode==='comments'?'댓글 미리보기 준비 중':'미리보기 준비 중';
    const state={anchor,trigger,url,mode,card,abort:new AbortController(),timer:0,leaveTimer:0,pointer:{x:event.clientX,y:event.clientY}};
    // Skipping the extra article gap does not skip the user's hover timer.
    state.hoverOnly=event.isTrusted && globalThis.DCBSettingsSchema?.usesLiteHoverDelayOnly(previewLiteDelay);
    if(delayMs===0 && event.isTrusted)state.point={x:event.clientX,y:event.clientY};
    card.addEventListener('focusout',event=>{
      if(liteState===state && !card.contains(event.relatedTarget) && !card.matches(':hover') && !state.anchor.matches(':hover'))scheduleLiteLeave(state);
    });
    liteState=state;emitLitePreviewState(true);
    if(delayMs===0)void finishLitePreview(state);
    else state.timer=setTimeout(()=>void finishLitePreview(state),delayMs);
    if(liteState===state)positionLite(state);
  }

  // A direct title ↔ count move during an instant read still needs the same
  // snapshot. Only transfer a loading card, never a filtered or revealed one.
  function switchInstantTarget(state,event){
    if(!state.point || !event.isTrusted || state.settings || state.card.dataset.phase!=='fetch')return false;
    const next=liteHoverTarget(event.relatedTarget);
    if(!next || next.url!==state.url || next.mode===state.mode || !liteAllowed(next.anchor))return false;
    Object.assign(state,next);
    state.point={x:event.clientX,y:event.clientY};
    state.card.dataset.mode=state.mode;
    if(!state.waiting)setLiteLoadingText(state);
    positionLite(state);
    return true;
  }

  function liteContains(state,target){
    if(!(target instanceof Node))return false;
    if(state.card.contains(target))return true;
    const hover=liteHoverTarget(target);
    return hover?.anchor===state.anchor && hover.mode===state.mode && hover.url===state.url;
  }
  function litePointerTarget(state){
    const point = state.pointer;
    return point ? document.elementFromPoint(point.x,point.y) : null;
  }
  function liteStillEngaged(state){
    return state.card.contains(document.activeElement) || liteContains(state,litePointerTarget(state));
  }
  function scheduleLiteLayout(state){
    if(state.layoutFrame)return;
    state.layoutFrame=requestAnimationFrame(()=>{
      state.layoutFrame=0;
      if(liteState!==state)return;
      if(!liteAllowed(state.anchor)){cancelLitePreview();return;}
      const target=litePointerTarget(state);
      // A scroll or resize outside the card is not itself a dismissal. Keep
      // the same DOM while the reader is still over it or using a control.
      if(state.card.contains(target) || state.card.contains(document.activeElement))return;
      if(liteContains(state,target)){positionLite(state);return;}
      scheduleLiteLeave(state);
    });
  }
  function scheduleLiteLeave(state){
    if(!state.card.matches('[data-ready],[data-interactive]')){cancelLitePreview();return;}
    clearTimeout(state.leaveTimer);
    state.leaveTimer=setTimeout(()=>{
      state.leaveTimer=0;
      if(liteState===state && (!liteAllowed(state.anchor) || !liteStillEngaged(state)))cancelLitePreview();
    },300);
  }
  document.addEventListener('pointermove',event=>{
    if(liteState && event.pointerType==='mouse')liteState.pointer={x:event.clientX,y:event.clientY};
  },{capture:true,passive:true});
  document.addEventListener('pointerover', event=>{
    if(event.pointerType!=='mouse' || event.buttons)return;
    if(liteState)liteState.pointer={x:event.clientX,y:event.clientY};
    if(liteState && liteContains(liteState,event.target)){clearTimeout(liteState.leaveTimer);liteState.leaveTimer=0;return;}
    const hover=liteHoverTarget(event.target);
    if(hover)startLitePreview(hover,event);else if(liteState && !liteState.leaveTimer)scheduleLiteLeave(liteState);
  },true);
  document.addEventListener('pointerout',event=>{
    if(liteState && event.pointerType==='mouse')liteState.pointer=event.relatedTarget?{x:event.clientX,y:event.clientY}:null;
    if(liteState && liteContains(liteState,event.target) && !liteContains(liteState,event.relatedTarget) &&
        !switchInstantTarget(liteState,event))scheduleLiteLeave(liteState);
  },true);
  document.addEventListener('pointerdown',event=>{if(liteState && !liteState.card.contains(event.target))cancelLitePreview();},true);
  document.addEventListener('scroll',event=>{if(liteState && !liteState.card.contains(event.target))scheduleLiteLayout(liteState);},true);
  document.addEventListener('visibilitychange',cancelLitePreview);
  window.addEventListener('blur',()=>{
    const state=liteState;
    if(state)setTimeout(()=>{if(liteState===state && (document.hidden || !liteStillEngaged(state)))cancelLitePreview();},0);
  });
  window.addEventListener('resize',()=>{if(liteState)scheduleLiteLayout(liteState);});
  window.addEventListener('pagehide',()=>{
    cancelLitePreview();
    clearTimeout(parkedImageTimer);
    parkedImages = null;
    clearTimeout(cacheExpiryTimer);
    cache.clear();
    liteCache.clear();
    expirePreviewCaches();
  });
  // Escape clears the current search before dismissing the reader.
  function clearReadingSearch(event,root) {
    const field=event.target;
    if (event.key!=='Escape' || !root.contains(field) || !field.value ||
        !field.matches('.dcbpv-list-find input[type=search],.dcbpv-tools input[type=search]')) return false;
    event.preventDefault();
    event.stopPropagation();
    field.value='';
    field.dispatchEvent(new Event('input',{bubbles:true}));
    return true;
  }
  document.addEventListener('keydown',event=>{
    const state=liteState;
    if(!state || event.isComposing || event.keyCode===229 || (event.key==='Escape' && event.repeat))return;
    if(event.key==='Escape'){
      if(clearReadingSearch(event,state.card))return;
      if(state.card.contains(document.activeElement))state.anchor.closest('a')?.focus({preventScroll:true});
      cancelLitePreview();
    }else if(event.key==='Tab' && !event.shiftKey && (state.anchor.contains(event.target) || event.target===document.body)){
      const button=state.card.querySelector('button.dcb-lite-reveal') || state.card.querySelector('select.dcbpv-order:not([hidden])');
      if(button){event.preventDefault();button.focus({preventScroll:true});}
    }
  },true);
  document.addEventListener('dcb-userblock:refresh',cancelLitePreview);
  const liteRelevantSyncKeys = new Set([...Object.keys(PREVIEW_FILTER_DEFAULTS),
    'previewEnabled','previewLiteEnabled','previewLiteDelay','previewNoMedia','commentTools',
    'blockedUids','dcbImageAccountRules','dcbImageBlockConfig','dcbImageBlockRecords','dcbDcconBlockState']);
  (globalThis.DCBRuntimeSettingsCache?.onChanged || chrome.storage.onChanged).addListener((changes, area) => {
    if (!liteState && !recoveryTimer) return;
    const keys = area === 'sync' ? Object.keys(changes || {}).filter(key=>liteRelevantSyncKeys.has(key) && settingChanged(changes[key])) : [];
    const relevantLocal = area === 'local' && (globalThis.DCBRuntimeSettingsCache?.affectsPost?.(changes,liteState?.url || activeRequestUrl) ||
        changes?.blockedUids || changes?.dcbImageBlockRecords ||
        changes?.dcbImageBlockConfig || changes?.dcbDcconBlockState || changes?.[globalThis.DCBDcconBlockStore?.STATE_KEY] ||
        globalThis.DCBUserBlockStore?.isRelevantChange?.(changes));
    if (liteState?.settings && keys.length && keys.every(key=>previewLabelKeys.includes(key))) {
      const previous = liteState.settings;
      const next = {...previous};
      for (const key of keys) next[key] = changes[key].newValue ?? PREVIEW_FILTER_DEFAULTS[key];
      updatePreviewLabels(liteState.card, null, previous, next, liteState.authorUid);
      Object.assign(previous, next);
      return;
    }
    if (keys.length || relevantLocal) {
      if (recoveryTimer) closePreview();
      cancelLitePreview();
    }
  });

  const readingDefaults={...reading};
  globalThis.DCBRuntimeSettingsCache?.get?.(readingDefaults,syncReading);
  globalThis.DCBRuntimeSettingsCache?.onChanged?.addListener((changes,area)=>{
    if (area!=='sync') return;
    if (changes.previewEnabled?.newValue===false && previewScrollLock) closePreview();
    if (Object.keys(readingDefaults).some(key=>settingChanged(changes[key]))) {
      globalThis.DCBRuntimeSettingsCache.get(readingDefaults,values=>{
        syncReading(values);
        if(settingChanged(changes.previewNoMedia) || settingChanged(changes.commentTools)) cancelLitePreview();
        if(settingChanged(changes.previewNoMedia) && currentPreviewData){
          const overlay=document.getElementById(OVERLAY_ID);
          const article=overlay?.querySelector('.dcbpv-article');
          if(article){
            article.innerHTML=readingArticle(currentPreviewData);
            delete article.dataset.dcbpvFiltered;
            delete article.dataset.dcbpvOriginalHtml;
            applyPreviewFeatureBridge(overlay,currentPreviewData);
            settlePreviewMedia(article,currentPreviewData.fetchedUrl || currentPreviewData.url);
          }
        }
        if (settingChanged(changes.commentTools) && currentPreviewData) {
          document.querySelector('#'+OVERLAY_ID+' .dcbpv-tools')?.remove();
          updatePreviewComments(currentPreviewData);
        }
      });
    }
  });
  document.addEventListener("contextmenu", (event) => {
    cancelLitePreview();
    if (!previewEnabled) return;
    const target = liteHoverTarget(event.target);
    if (target && event.shiftKey) return;
    if (reading.previewLeft && target && event.isTrusted && event.target.closest('.gall_list') &&
        new URL(target.url).origin===location.origin) {
      event.preventDefault();
      event.stopPropagation();
      location.assign(target.url);
      return;
    }
    const url = target?.url || previewUrlFromTarget(event.target);
    if (!url) return;
    event.preventDefault();
    event.stopPropagation();
    previewOriginList = event.target.closest('.gall_list');
    schedulePreviewOpen(url, target?.mode || "article");
  }, true);

  document.addEventListener("keydown", (event) => {
    const overlay = document.getElementById(OVERLAY_ID);
    if (!overlay || event.defaultPrevented || event.isComposing || event.keyCode === 229 || (event.key === "Escape" && event.repeat)) return;
    if (event.key === 'Escape' && previewComposer?.pickerOpen) {
      event.preventDefault();
      event.stopPropagation();
      previewComposer.frame.contentDocument?.querySelector('#dcbpv-picker-header button')?.click();
      return;
    }
    const menu = overlay.querySelector('[data-dcbpv-user-menu]');
    if (event.key === 'Escape' && menu && !document.getElementById(SHARE_ID)) {
      event.preventDefault();
      event.stopPropagation();
      closePreviewUserMenu(overlay,true);
      return;
    }
    if (overlay && (event.key === 'Enter' || event.key === ' ') && !event.repeat && event.isTrusted &&
        event.target.matches?.('img,video.dcbpv-animated-media') && globalThis.DCBPhotoViewer?.open(event.target)) {
      event.preventDefault();
      return;
    }
    if(overlay && previewNavigator?.quickKey?.(event)){event.preventDefault();event.stopPropagation();return;}
    if (overlay && ['PageUp','PageDown'].includes(event.key) && !event.defaultPrevented &&
        !event.altKey && !event.metaKey && !event.shiftKey && !event.ctrlKey &&
        !document.getElementById(SHARE_ID) &&
        !event.target.closest?.('input,textarea,select,iframe,video,audio,[contenteditable],[role=textbox],[data-dcbpv-user-menu]')) {
      const scroller=overlay.querySelector('.dcbpv-scroll');
      if (scroller) {
        event.preventDefault();
        if (!event.repeat) scroller.scrollBy({top:(event.key==='PageUp'?-1:1)*scroller.clientHeight*0.9,behavior:'instant'});
        return;
      }
    }
    if (event.key === "Tab" && overlay) {
      const scope = document.getElementById(SHARE_ID) || menu || overlay;
      const focusable = [...scope.querySelectorAll("a[href],button,input,textarea,select,video[controls],iframe,[tabindex='0']")]
        .filter((node) => node.tabIndex>=0 && !node.disabled && !node.closest('[inert],[hidden],[aria-hidden=true]') &&
          node.getClientRects().length && getComputedStyle(node).visibility !== "hidden");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first) {
        event.preventDefault();
        overlay.querySelector(".dcbpv-panel")?.focus();
      } else if (event.shiftKey && (document.activeElement === first || !scope.contains(document.activeElement))) {
        event.preventDefault();
        last.focus({preventScroll:true});
      } else if (!event.shiftKey && (document.activeElement === last || !scope.contains(document.activeElement))) {
        event.preventDefault();
        first.focus({preventScroll:true});
      }
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && event.target?.closest?.(".dcbpv-writer-ref .nickname")) {
      event.preventDefault();
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      const overlay = document.getElementById(OVERLAY_ID);
      if (overlay && currentPreviewData) openPreviewUserMenu(event.target.closest(".dcbpv-writer-ref .nickname"), currentPreviewData);
      return;
    }
    if (event.key === "Escape" && !event.isComposing && document.getElementById(OVERLAY_ID)) {
      event.preventDefault();
      event.stopPropagation();
      const share = document.getElementById(SHARE_ID);
      if (share) {
        share.remove();
        overlay.querySelector("[data-act='share']")?.focus({preventScroll:true});
        return;
      }
      if (closePreviewUserMenu(overlay,true)) return;
      if (clearReadingSearch(event,overlay)) return;
      closePreview();
    }
  });
})();
