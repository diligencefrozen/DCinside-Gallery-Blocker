(() => {
  "use strict";
  if (globalThis.DCBListFilter) return;

  const matcher = globalThis.DCBKeywordMatcher;
  if (!matcher) return;
  const ROW_SELECTOR = "tr.ub-content,tr[data-no],tr.gall_tr,.gall_list tbody tr,tr:has(td.gall_tit),tr:has(td.gall_subject),.gall_list li.ub-content,li.gall_item,.gall_item";
  const POST_LINK_SELECTOR = "a[href*=\'/board/view\'][href*=\'no=\'],a[href*=\'/mgallery/board/view\'][href*=\'no=\'],a[href*=\'/mini/board/view\'][href*=\'no=\'],a[href*=\'/person/board/view\'][href*=\'no=\']";
  const MAIN_TITLE_SELECTOR = ".besttxt,.txt_box > strong.tit";
  const CANDIDATE_SELECTOR = `${ROW_SELECTOR},${MAIN_TITLE_SELECTOR}`;
  const HIDDEN_ATTR = "data-dcb-list-hidden";
  const SHADOW_ATTR = "data-dcb-list-placeholder-hidden";
  const DEFAULTS = {
    conditionalEnabled:false, conditionalRules:[], conditionalPeek:false,
    keywordBlockEnabled: false,
    blockedKeywords: [],
    keywordBlockCategories: {},
    keywordBlockTargets: { listTitle: true },
    galleryBlockEnabled: undefined,
    enabled: true,
    blockedIds: []
  };
  const pendingRoots = new Set();
  let settings = DEFAULTS;
  let keywords = [];
  let blockedIds = new Set();
  let timer = 0;
  let unsubscribeDomBus = null;

  const mobile=location.hostname==='m.dcinside.com';
  const board=mobile || location.hostname==='gall.dcinside.com';
  const ruleScope=globalThis.DCBMobileBoard?.units || (mobile?'.gall-detail-lst > li,.gall-detail-list > li,.thum-txtin,.view_txt,.comment_box li,.comment-list li,':'')+'.write_div,.cmt_list li.ub-content,.reply_list li,.dcbpv-article,.dcbpv-comment-item';
  const conditionalSelector='[data-dcb-policy]';
  let expiryTimer;
  let bypass=false;
  const currentRules=()=>settings.conditionalEnabled && !bypass && settings.conditionalRules?.length && board;
  const priorTitles=new WeakMap();
  function clearPolicy(node){
    if (!node?.hasAttribute('data-dcb-policy')) return;
    if(priorTitles.has(node)){
      const previous=priorTitles.get(node);
      if(node.title===node.dataset.dcbReason){
        if(previous===null) node.removeAttribute('title');
        else node.title=previous;
      }
      priorTitles.delete(node);
    }
    delete node.dataset.dcbPolicy;
    delete node.dataset.dcbReason;
    node.removeAttribute('data-dcb-peek');
  }
  function applyPolicy(node,writer,extra){
    const schema=globalThis.DCBSettingsSchema;
    const rule=currentRules() && schema?.ruleMatch(settings.conditionalRules,schema.ruleFacts(node,writer,extra));
    if (!rule) return clearPolicy(node);
    node.dataset.dcbPolicy=rule.action;
    node.dataset.dcbReason='차단 · '+rule.name;
    if(!priorTitles.has(node)) priorTitles.set(node,node.getAttribute('title'));
    node.title=node.dataset.dcbReason;
    node.toggleAttribute('data-dcb-peek',settings.conditionalPeek);
    globalThis.DCBBlockStats?.report?.(node,'conditional');
  }
  function evaluateContent(root){
    const nodes=new Set();
    if (root.nodeType===Node.TEXT_NODE) root=root.parentElement;
    const enclosing=root?.closest?.(ruleScope);
    if (enclosing) nodes.add(enclosing);
    root?.querySelectorAll?.(ruleScope).forEach(node=>nodes.add(node));
    for(const node of nodes){
      if (node.closest('[data-dcb-keyword-soft-placeholder]')) continue;
      if (mobile && globalThis.DCBMobileBoard) {
        if (node.closest("[data-dcb-owned]")) continue;
        const {kind,uid,ip,nick,title,body,writer,row}=DCBMobileBoard.describe(node);
        applyPolicy(node,writer,{
          uid:uid || undefined,ip:ip || undefined,nick:nick || undefined,type:uid?"회원":ip?"유동":undefined,
          ...(kind==="comment" ? {comment:body} : row ? {title} : {title,body})
        });
        continue;
      }
      if(mobile && node.matches('.gall-detail-lst > li,.gall-detail-list > li')){
        const title=node.querySelector('.gall-detail-tit,.gall-tit,.subject,.title,a[href*="/board/"]')?.textContent;
        if(title) applyPolicy(node,node.querySelector('[data-uid],[data-ip],.gall-detail-info'),{title});
        continue;
      }
      const article=node.matches('.write_div,.dcbpv-article,.thum-txtin,.view_txt');
      const scope=node.closest('#dcb-preview-overlay,#dcb-preview-lite,.view_content_wrap') || document;
      const writer=article?scope.querySelector('.gallview_head .gall_writer,.dcbpv-writer .gall_writer,.dcb-lite-article[data-uid],.gall-thum-btm [data-uid]'):
        node.matches('.dcbpv-comment-item')?node:node.querySelector('.gall_writer,.ub-writer');
      const text=node.querySelector('.usertxt,.dcbpv-comment-body')?.textContent || node.textContent;
      applyPolicy(node,writer,article?{body:text,title:scope.querySelector('.title_subject,.dcbpv-title,.dcb-lite-title,.tit-box .tit,.gall-tit')?.textContent}:{comment:text});
    }
  }
  function syncPolicy(){
    clearTimeout(expiryTimer);
    const button=document.getElementById('dcb-rule-bypass');
    if (!settings.conditionalEnabled || !settings.conditionalRules?.length || !board) {
      button?.remove();
      bypass=false;
    } else if (!button) {
      const toggle=document.createElement('button');
      toggle.id='dcb-rule-bypass';
      toggle.type='button';
      toggle.dataset.dcbOwned='rules';
      toggle.textContent='이 페이지 규칙 해제';
      toggle.onmouseenter=toggle.onfocus=()=>{
        const reasons=new Set([...document.querySelectorAll(conditionalSelector)].map(node=>node.dataset.dcbReason));
        toggle.title=[...reasons].join('\n');
      };
      toggle.onclick=event=>{
        if (!event.isTrusted) return;
        bypass=!bypass;
        toggle.textContent=bypass?'규칙 다시 적용':'이 페이지 규칙 해제';
        syncObserver();
      };
      (document.body || document.documentElement).append(toggle);
    }
    if (!currentRules()) {
      document.querySelectorAll(conditionalSelector).forEach(clearPolicy);
      return;
    }
    const now=Date.now();
    const expiry=Math.min(...settings.conditionalRules.map(rule=>rule.until).filter(time=>time>now));
    if (Number.isFinite(expiry)) expiryTimer=setTimeout(syncObserver,Math.min(2147483647,expiry-now+1));
  }

  function galleryLink(raw) {
    try {
      const url = new URL(raw, location.href);
      if (!/^https?:$/.test(url.protocol) || url.hostname !== "gall.dcinside.com") return null;
      if (!/^\/(?:mgallery\/|mini\/|person\/)?board\/(?:view|lists)\/?$/.test(url.pathname)) return null;
      const id = String(url.searchParams.get("id") || "").trim().toLowerCase();
      if (!/^[a-z0-9_-]{1,80}$/.test(id) || url.username || url.password || url.port) return null;
      const no = url.searchParams.get("no") || "";
      return { id, no: /^\d+$/.test(no) ? no : "", url: url.href };
    } catch (_) {
      return null;
    }
  }

  function titleText(node) {
    if (!node) return "";
    const excluded = ".reply_numbox,.reply_num,.num,script,style,[data-dcb-keyword-soft-placeholder]";
    if (node.firstElementChild && node.querySelector(excluded)) {
      node = node.cloneNode(true);
      node.querySelectorAll(excluded).forEach(child => child.remove());
    }
    return node.textContent.replace(/\s+/g, " ").trim();
  }

  function mainCard(candidate) {
    const box = candidate.matches?.(".besttxt,.txt_box")
      ? candidate
      : candidate.closest?.(".besttxt,.txt_box") || candidate.querySelector?.(".besttxt,.txt_box");
    const titleNode = box?.matches(".besttxt") ? box.querySelector("p,strong.tit") : box?.querySelector("strong.tit");
    const anchor = box?.closest("a[href]");
    const link = anchor && galleryLink(anchor.getAttribute("href"));
    const card = anchor?.parentElement;
    if (!box || !titleNode || !anchor || !link || link.id !== "dcbest" || !link.no || card?.tagName !== "LI") return null;
    return { element: card, titleNode, linkScope: anchor, surface: "main-best" };
  }

  function read(element) {
    if (!(element instanceof Element) || element.closest("[data-dcb-keyword-soft-placeholder],:is(#dcb-preview-overlay,#dcb-preview-lite)")) return null;
    let titleNode;
    let linkScope;
    let surface;
    if (element.matches(ROW_SELECTOR)) {
      const postAnchor = element.querySelector(POST_LINK_SELECTOR);
      titleNode = element.querySelector(".gall_tit")
        || postAnchor?.closest("td,th,.subject,.title,.ub-word")
        || (element.matches("li.ub-content,li.gall_item,.gall_item")
          ? element.querySelector(".subject,.title,a[href*='/view']") : null)
        || postAnchor;
      if (!titleNode || (!postAnchor && element.matches(".gall_list tbody tr"))) return null;
      linkScope = titleNode;
      surface = "gallery";
    } else {
      const card = mainCard(element);
      if (!card) return null;
      ({ element, titleNode, linkScope, surface } = card);
    }

    const anchors = linkScope.matches("a[href]")
      ? [linkScope, ...linkScope.querySelectorAll("a[href]")]
      : [...linkScope.querySelectorAll("a[href]")];
    const links = anchors
      .map((anchor) => ({ ...(galleryLink(anchor.getAttribute("href")) || {}), name: anchor.textContent.trim() }))
      .filter((link) => link.id);
    const aggregationLink = links.find((link) => link.id === "dcbest" && link.no);
    if (aggregationLink && surface === "gallery") surface = "dcbest";
    const sources = links.filter((link) => link.id !== "dcbest");
    const sourceIds = new Set(sources.map((link) => link.id));
    const source = sourceIds.size === 1 ? sources[0] : null;
    const subject = surface === "gallery" || surface === "dcbest" ? titleText(element.querySelector(".gall_subject")) : "";
    return {
      element,
      title: `${subject} ${titleText(titleNode)}`.trim(),
      surface,
      sourceGalleryId: source?.id || null,
      sourceGalleryName: source?.name || null,
      sourceAmbiguous: sourceIds.size > 1,
      detailUrl: aggregationLink?.url || null,
      postNo: aggregationLink?.no || null
    };
  }

  function collectEntries(root = document, entries = new Map()) {
    const scope = root?.nodeType === Node.TEXT_NODE ? root.parentElement : root;
    if (!scope?.querySelectorAll) return entries;
    const add = (candidate) => {
      if (entries.has(candidate)) return;
      const entry = read(candidate);
      if (entry) entries.set(entry.element, entry);
    };
    if (scope instanceof Element) {
      const enclosing = scope.closest(ROW_SELECTOR)
        || scope.closest(".besttxt,.txt_box")
        || scope.closest("li")?.querySelector(MAIN_TITLE_SELECTOR);
      if (enclosing) add(enclosing);
      if (scope.matches(CANDIDATE_SELECTOR)) add(scope);
    }
    scope.querySelectorAll(CANDIDATE_SELECTOR).forEach(add);
    return entries;
  }

  function collect(root) {
    return [...collectEntries(root).keys()];
  }

  function galleryEnabled() {
    return typeof settings.galleryBlockEnabled === "boolean" ? settings.galleryBlockEnabled : !!settings.enabled;
  }

  function blockedGalleryId(value) {
    const text = String(value || "").trim().toLowerCase();
    if (/^[a-z0-9_-]{1,80}$/.test(text)) return text;
    if (/^id=[a-z0-9_-]{1,80}$/.test(text)) return text.slice(3);
    return galleryLink(text)?.id || "";
  }

  function setHidden(element, category, keyword = null) {
    const previous = element.getAttribute(HIDDEN_ATTR);
    if (category) {
      if (previous !== category) element.setAttribute(HIDDEN_ATTR, category);
      if (keyword) element.setAttribute("data-dcb-list-keyword", keyword.label);
      else element.removeAttribute("data-dcb-list-keyword");
      globalThis.DCBBlockStats?.report?.(element, category);
    } else {
      element.removeAttribute(HIDDEN_ATTR);
      element.removeAttribute("data-dcb-list-keyword");
    }
    const id = element.getAttribute("data-dcb-keyword-soft-id");
    const placeholder = element.previousElementSibling;
    if (id && placeholder?.getAttribute("data-dcb-soft-for") === id) {
      if (category) placeholder.setAttribute(SHADOW_ATTR, "1");
      else placeholder.removeAttribute(SHADOW_ATTR);
    }
    if (previous !== element.getAttribute(HIDDEN_ATTR)) {
      element.dispatchEvent(new CustomEvent("dcb:list-filter-change", { bubbles: true }));
    }
  }

  function evaluate(element) {
    applyEntry(element, read(element));
  }

  function applyEntry(element, entry) {
    if (!entry || !entry.element.isConnected) {
      if (element?.hasAttribute?.(HIDDEN_ATTR)) setHidden(element, null);
      return;
    }
    element = entry.element;
    if (currentRules() && element.matches('tr')) applyPolicy(element,element.querySelector(".gall_writer,.ub-writer"),{title:entry.title});
    const keyword = settings.keywordBlockEnabled && settings.keywordBlockTargets?.listTitle !== false
      ? matcher.findKeyword(entry.title, keywords) : null;
    if (keyword) {
      setHidden(element, "keywords", keyword);
      return;
    }
    // Do not fetch detail pages to infer an unknown source. This prevents the
    // list filter from adding server load or triggering DCinside soft bans.
    const sourceId = !entry.sourceAmbiguous ? entry.sourceGalleryId : null;
    setHidden(element, galleryEnabled() && blockedIds.size && sourceId && blockedIds.has(sourceId) ? "galleries" : null);
  }

  function processPending() {
    timer = 0;
    const roots = new Set(pendingRoots);
    pendingRoots.clear();
    const entries = new Map();
    for (const root of roots) {
      if (root !== document && !root.isConnected) continue;
      let ancestor = root.parentNode;
      while (ancestor && !roots.has(ancestor)) ancestor = ancestor.parentNode;
      if (!ancestor) {
        collectEntries(root, entries);
        if (currentRules()) evaluateContent(root);
      }
    }
    entries.forEach((entry, element) => applyEntry(element, entry));
  }

  function schedule(root) {
    if (root) pendingRoots.add(root);
    if (timer || !pendingRoots.size) return;

    // DCinside builds list rows in several small DOM mutations. Running a full
    // filter pass in a microtask for every burst competes with the site's own
    // first paint. Yield one frame so those mutations can be coalesced.
    if (typeof requestAnimationFrame === "function") {
      timer = requestAnimationFrame(processPending);
    } else {
      timer = setTimeout(processPending, 32);
    }
  }

  function filterActive() {
    const keywordActive = settings.keywordBlockEnabled
      && settings.keywordBlockTargets?.listTitle !== false
      && keywords.length > 0;
    const galleryActive = galleryEnabled() && blockedIds.size > 0;
    return keywordActive || galleryActive || currentRules();
  }

  function clearOwnHides() {
    document.querySelectorAll(`[${HIDDEN_ATTR}]`).forEach((element) => setHidden(element, null));
    document.querySelectorAll(`[${SHADOW_ATTR}]`).forEach((element) => element.removeAttribute(SHADOW_ATTR));
    pendingRoots.clear();
  }

  function handleDomMutations(mutations) {
    for (const mutation of mutations) {
      const target = mutation.target.nodeType === Node.TEXT_NODE ? mutation.target.parentElement : mutation.target;
      if (target?.closest?.("[data-dcb-keyword-soft-placeholder],#dcb-list-filter-style,[data-dcb-owned]")) continue;
      if (mutation.type === "childList") {
        mutation.addedNodes.forEach((node) => schedule(node));
        const entry = target?.closest?.(ROW_SELECTOR)
          || target?.closest?.(".besttxt,.txt_box")
          || target?.closest?.("li")?.querySelector(MAIN_TITLE_SELECTOR);
        if (entry) schedule(entry);
        if (currentRules() && target?.closest?.(ruleScope)) schedule(target);
      } else schedule(target);
    }
  }

  function startObserver() {
    if (unsubscribeDomBus || !filterActive() || !globalThis.DCBDomMutationBus) return;
    unsubscribeDomBus = globalThis.DCBDomMutationBus.subscribe(
      "list-filter",
      handleDomMutations,
      { types: ["childList", "characterData", "attributes"], attributes: ["href", "data-no", "data-uid", "data-ip", "data-nick", "data-dcb-writer-activity"] }
    );
  }

  function stopObserver() {
    unsubscribeDomBus?.();
    unsubscribeDomBus = null;
  }

  function syncObserver() {
    syncPolicy();
    if (filterActive()) {
      startObserver();
      schedule(document);
    } else {
      stopObserver();
      clearOwnHides();
    }
  }

  function applyKeywordHotSettings(config = {}) {
    settings = {
      ...settings,
      keywordBlockEnabled: !!config.keywordBlockEnabled,
      blockedKeywords: Array.isArray(config.blockedKeywords) ? config.blockedKeywords : [],
      keywordBlockCategories: config.keywordBlockCategories,
      keywordBlockTargets: {
        ...(settings.keywordBlockTargets || DEFAULTS.keywordBlockTargets),
        ...(config.keywordBlockTargets || {})
      }
    };
    prepareRules();
    syncObserver();
  }

  function loadSettings() {
    globalThis.DCBRuntimeSettingsCache.get(DEFAULTS, (config) => {
      settings = mobile?{...config,keywordBlockEnabled:false,galleryBlockEnabled:false}:config;
      prepareRules();
      blockedIds = new Set((Array.isArray(config.blockedIds) ? config.blockedIds : []).map(blockedGalleryId).filter(Boolean));
      syncObserver();
    });
  }

  function start() {
    if (!document.getElementById("dcb-list-filter-style")) {
      const style = document.createElement("style");
      style.id = "dcb-list-filter-style";
      style.textContent = `[${HIDDEN_ATTR}],[${SHADOW_ATTR}="1"]{display:none!important}
      [data-dcb-policy=hide]{display:none!important}
      [data-dcb-policy=blur]:not([data-dcb-peek]:hover){filter:blur(5px)!important}
      :is([data-dcb-policy=collapse],[data-dcb-policy=warn]):not([data-dcb-peek]:hover){
        font-size:0!important;line-height:0!important;color:transparent!important;text-shadow:none!important;overflow:hidden!important}
      :is([data-dcb-policy=collapse],[data-dcb-policy=warn]):not([data-dcb-peek]:hover)>*{display:none!important}
      :is([data-dcb-policy=collapse],[data-dcb-policy=warn]):not([data-dcb-peek]:hover)::before{
        content:attr(data-dcb-reason);display:block;font:normal 12px/20px sans-serif;color:#747c90;
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:70vw;padding:0 6px}
      tr:is([data-dcb-policy=collapse],[data-dcb-policy=warn]):not([data-dcb-peek]:hover)::before{display:table-cell}
      [data-dcb-policy=warn]:not([data-dcb-peek]:hover)::before{
        content:"⚠ " attr(data-dcb-reason);color:#8a4f00;background:#fff3d6;padding:6px;font-weight:600}
      #dcb-rule-bypass{position:fixed;bottom:12px;left:12px;z-index:9999;padding:6px 10px;border:1px solid #8791aa;background:#fff;color:#33436b;border-radius:6px;font-size:12px}`;
      (document.head || document.documentElement).appendChild(style);
    }
    globalThis.DCBBlockStats?.registerSelector?.("list-filter-keywords", `[${HIDDEN_ATTR}="keywords"]`, "keywords");
    globalThis.DCBBlockStats?.registerSelector?.("list-filter-galleries", `[${HIDDEN_ATTR}="galleries"]`, "galleries");
    document.addEventListener("dcb-preview-content",()=>{if(currentRules()) schedule(document.getElementById("dcb-preview-overlay"));});
    const hotCache = globalThis.DCBKeywordSettingsHotCache;
    hotCache?.subscribe?.((config) => applyKeywordHotSettings(config));
    loadSettings();
  }

  function prepareRules() {
    const categories = settings.keywordBlockEnabled && settings.keywordBlockTargets?.listTitle !== false
      ? matcher.prepareCategories(settings.keywordBlockCategories) : [];
    keywords = categories.concat(matcher.prepareKeywords(settings.blockedKeywords));
  }

  globalThis.DCBListFilter = Object.freeze({ collect, collectEntries, read, evaluate, selector: CANDIDATE_SELECTOR });
  (globalThis.DCBRuntimeSettingsCache?.onChanged || chrome.storage.onChanged).addListener((changes, area) => {
    if (area === "sync" && Object.keys(DEFAULTS).some((key) => key in changes)) loadSettings();
  });

  chrome.runtime?.onMessage?.addListener((message) => {
    if (message?.type !== "DCB_KEYWORD_BLOCK_LIVE") return;

    settings = {
      ...settings,
      keywordBlockEnabled: !!message.enabled,
      blockedKeywords: globalThis.DCBRuntimeSettingsCache?.withGalleryKeywords?.(message.blockedKeywords) ?? message.blockedKeywords ?? [],
      keywordBlockTargets: {
        ...(settings.keywordBlockTargets || DEFAULTS.keywordBlockTargets),
        ...(message.targets || {})
      }
    };
    prepareRules();
    syncObserver();
  });

  // Register immediately, then enable DOM observation only after settings show
  // that list filtering is actually active.
  if (document.documentElement) start();
  else document.addEventListener("readystatechange", start, {once:true});
})();
