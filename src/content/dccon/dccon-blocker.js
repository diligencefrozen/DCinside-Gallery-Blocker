/*****************************************************************
 * dccon-blocker.js - 개별 디시콘/디시콘 그룹 선택 차단
 *****************************************************************/
(() => {
  if (globalThis.__dcbSelectiveDcconBlockerLoaded) return;
  globalThis.__dcbSelectiveDcconBlockerLoaded = true;

  const Store = globalThis.DCBDcconBlockStore;
  if (!Store || !globalThis.chrome?.storage?.local) return;

  const DCCON_SELECTOR = [
    "img.written_dccon",
    "video.written_dccon",
    ".written_dccon",
    ".dcbpv-dccon",
    ".comment_dccon",
    ".coment_dccon_img",
    ".coment_dccon_txt",
    ".comment_dccon_txt",
    ".txtcon_txt",
    "img[src*='dccon.php']",
    "video[src*='dccon.php']",
    "source[src*='dccon.php']",
    "img[srcset*='dccon.php']",
    "video[poster*='dccon.php']",
    "img[data-src*='dccon.php']",
    "video[data-src*='dccon.php']",
    "img[data-original*='dccon.php']",
    "img[data-gif*='dccon.php']",
    "video[data-mp4*='dccon.php']",
    "[reqpath*='dccon']",
    "[data-path*='dccon.php']",
    "[data-dccon*='dccon.php']",
    "[style*='dccon.php']",
    "img[conalt*='dccon.php']",
    "video[conalt*='dccon.php']"
  ].join(",");

  const CODE_ATTRIBUTES = [
    "src",
    "srcset",
    "poster",
    "data-src",
    "data-original",
    "data-gif",
    "data-mp4",
    "reqpath",
    "data-path",
    "data-code",
    "data-dccon",
    "conalt",
    "con_alt",
    "style",
    "alt",
    "title"
  ];

  const IDENTITY_CODE_ATTRIBUTES = [
    "src",
    "srcset",
    "poster",
    "data-src",
    "data-original",
    "data-gif",
    "data-mp4",
    "reqpath",
    "data-path",
    "data-code",
    "data-dccon",
    "conalt",
    "con_alt",
    "style"
  ];

  const NESTED_CODE_SELECTOR = [
    "img",
    "video",
    "source",
    "[reqpath]",
    "[data-src]",
    "[data-original]",
    "[data-gif]",
    "[data-mp4]",
    "[data-path]",
    "[data-code]",
    "[data-dccon]",
    "[conalt]",
    "[con_alt]"
  ].join(",");

  const COMMENT_ROW_SELECTORS = [
    "div.cmt_info[data-no]",
    "div.cmt_info[data-article-no]",
    "div.cmt_info.clear",
    ".cmt_info",
    "li.ub-content",
    "li[id^='comment_li_']",
    "li[id^='reply_']",
    ".cmt_item",
    ".reply_item",
    ".comment_item",
    ".comment_wrap li",
    ".cmt_list li",
    ".dccon_comment_box li",
    ".dcbpv-comment-item"
  ];
  const COMMENT_ROW_SELECTOR = COMMENT_ROW_SELECTORS.join(",");

  const HIDDEN_CLASS = "dcb-selective-dccon-hidden";
  const HIDDEN_ATTR = "data-dcb-selective-dccon-hidden";
  const HIDDEN_CODE_ATTR = "data-dcb-selective-dccon-code";
  const EMPTY_ROW_CLASS = "dcb-selective-dccon-empty-row";
  const EMPTY_ROW_ATTR = "data-dcb-selective-dccon-empty-row";
  const INITIAL_GUARD_ATTR = "data-dcb-selective-dccon-loading";
  const STYLE_ID = "dcb-selective-dccon-style";
  const TOAST_ID = "dcb-selective-dccon-toast";
  const CONTEXT_TTL = 15_000;
  const PACKAGE_TIMEOUT = 10_000;
  const PACKAGE_CACHE_TTL = 30 * 60 * 1000;
  const INTEGRITY_SCAN_INTERVAL = 4_000;
  const HIDDEN_SELECTOR = `.${HIDDEN_CLASS},[${HIDDEN_ATTR}="true"]`;
  const EMPTY_ROW_SELECTOR = `.${EMPTY_ROW_CLASS},[${EMPTY_ROW_ATTR}="true"]`;
  const COMMENT_BODY_SELECTOR = [
    ".cmt_txtbox",
    ".reply_txtbox",
    ".reply_txt",
    ".comment_txt",
    ".dcbpv-comment-body"
  ].join(",");
  const NON_BODY_SELECTOR = [
    HIDDEN_SELECTOR,
    ".comment_dccon",
    ".coment_dccon_img",
    ".coment_dccon_txt",
    ".comment_dccon_txt",
    ".txtcon_txt",
    ".dccon_over_box",
    ".coment_dccon_info",
    "[reqpath*='dccon']",
    ".cmt_nickbox",
    ".gall_writer",
    ".ub-writer",
    ".nickname",
    ".dcb-writer-tools",
    ".writer_nikcon",
    ".fr",
    ".date_time",
    ".cmt_mdf_del",
    "script",
    "style",
    "noscript",
    "template",
    "form",
    "button",
    "input",
    "textarea",
    "select"
  ].join(",");
  const VISUAL_CONTENT_SELECTOR = [
    "img",
    "video",
    "audio",
    "picture",
    "canvas",
    "svg",
    "iframe",
    "object",
    "embed"
  ].join(",");

  let currentState = Store.emptyState();
  let blockedCodes = new Set();
  let blockedPackageIdxs = new Set();
  let observer = null;
  let observerAttached = false;
  let observerReadyHandler = null;
  let integrityTimer = 0;
  let lastContextTarget = null;
  let lastContextCode = "";
  let lastContextAt = 0;
  let renderedStyleSignature = "";
  let renderedStyleText = "";
  let packageRequestQueue = Promise.resolve();
  let blockOperationActive = false;
  const packageCache = new Map();
  const packageInflight = new Map();
  const previousInlineDisplay = new WeakMap();

  // 디시콘 코드는 속성 부분 문자열 CSS로 비교하지 않는다. 실제 URL을 파싱한 정확 일치만 사용한다.
  function buildStyleText() {
    return `
      .${HIDDEN_CLASS},
      [${HIDDEN_ATTR}="true"] {
        display: none !important;
        visibility: hidden !important;
        opacity: 0 !important;
        pointer-events: none !important;
        animation: none !important;
        transition: none !important;
        content-visibility: hidden !important;
      }

      .${EMPTY_ROW_CLASS},
      [${EMPTY_ROW_ATTR}="true"] {
        display: none !important;
      }

      html[${INITIAL_GUARD_ATTR}="true"] :is(${DCCON_SELECTOR}),
      html[${INITIAL_GUARD_ATTR}="true"] :is(${COMMENT_ROW_SELECTOR}):has(:is(${DCCON_SELECTOR})) {
        visibility: hidden !important;
        opacity: 0 !important;
      }

      #${TOAST_ID} {
        position: fixed;
        right: 20px;
        bottom: 20px;
        z-index: 2147483647;
        display: flex;
        flex-direction: column;
        gap: 4px;
        max-width: 340px;
        padding: 12px 14px;
        border: 1px solid rgba(79, 124, 255, .55);
        border-radius: 12px;
        background: rgba(13, 17, 23, .96);
        color: #f8fafc;
        box-shadow: 0 14px 38px rgba(0, 0, 0, .34);
        font: 13px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      #${TOAST_ID}[data-variant="error"] {
        border-color: rgba(248, 113, 113, .7);
      }

      #${TOAST_ID} strong { font-size: 14px; }
      #${TOAST_ID} span { color: #cbd5e1; }
    `;
  }

  function ensureStyle() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }

    const signature = Array.from(blockedCodes).sort().join("|");
    if (!renderedStyleText || renderedStyleSignature !== signature) {
      renderedStyleSignature = signature;
      renderedStyleText = buildStyleText();
    }

    if (style.textContent !== renderedStyleText) style.textContent = renderedStyleText;
  }

  function setInitialGuard(active) {
    const root = document.documentElement;
    if (!root) return;
    if (active) root.setAttribute(INITIAL_GUARD_ATTR, "true");
    else root.removeAttribute(INITIAL_GUARD_ATTR);
  }

  function showToast(title, description = "", variant = "success", duration = 2600) {
    ensureStyle();
    document.getElementById(TOAST_ID)?.remove();

    const toast = document.createElement("div");
    const heading = document.createElement("strong");
    const body = document.createElement("span");

    toast.id = TOAST_ID;
    toast.dataset.variant = variant;
    toast.setAttribute("role", "status");
    heading.textContent = title;
    body.textContent = description;
    toast.append(heading);
    if (description) toast.append(body);
    (document.body || document.documentElement).appendChild(toast);

    if (duration > 0) {
      setTimeout(() => {
        if (toast.isConnected) toast.remove();
      }, duration);
    }
  }

  function mediaNode(node) {
    if (!(node instanceof Element)) return null;
    if (node.tagName === "SOURCE") return node.closest("video");
    return node;
  }

  function findDcconNode(target) {
    if (!(target instanceof Element)) return null;

    let node = target.matches?.(DCCON_SELECTOR)
      ? target
      : target.closest?.(DCCON_SELECTOR);

    if (!node) {
      const wrapper = target.closest?.(".comment_dccon,.coment_dccon_img,.coment_dccon_txt,.comment_dccon_txt,.dccon_area,.dccon_layer,.dccon_over_box,.dcbpv-comment-item");
      node = wrapper?.querySelector?.(DCCON_SELECTOR) || null;
    }

    return mediaNode(node);
  }

  function directCodeFromNode(node) {
    if (!(node instanceof Element)) return "";
    const values = [node.currentSrc, ...CODE_ATTRIBUTES.map((name) => node.getAttribute(name))];

    for (const value of values) {
      const code = Store.extractCode(value);
      if (code) return code;
    }

    return "";
  }

  function identityCodesFromNode(node) {
    const codes = new Set();
    if (!(node instanceof Element)) return codes;

    const collect = (candidate) => {
      const values = [
        candidate.currentSrc,
        ...IDENTITY_CODE_ATTRIBUTES.map((name) => candidate.getAttribute(name))
      ];
      values.forEach((value) => {
        const code = Store.extractCode(value);
        if (code) codes.add(code);
      });
    };

    collect(node);
    for (const child of node.querySelectorAll?.(NESTED_CODE_SELECTOR) || []) collect(child);
    return codes;
  }

  function codeFromNode(node) {
    if (!(node instanceof Element)) return "";

    const directCode = directCodeFromNode(node);
    if (directCode) return directCode;

    for (const child of node.querySelectorAll?.(NESTED_CODE_SELECTOR) || []) {
      const code = directCodeFromNode(child);
      if (code) return code;
    }

    if (isTextconNode(node)) return textconCodeFromNode(node);
    return "";
  }

  const TEXTCON_SELECTOR = ".coment_dccon_txt,.comment_dccon_txt,.txtcon_txt";
  const PACKAGE_ATTRIBUTES = [
    "package_idx",
    "data-package-idx",
    "data-package_idx",
    "data-package",
    "data-dccon-package",
    "data-dccon-package-idx",
    "data-package-no"
  ];

  function isTextconNode(node) {
    if (!(node instanceof Element)) return false;
    return !!(node.matches?.(TEXTCON_SELECTOR) || node.closest?.(TEXTCON_SELECTOR));
  }

  function normalizedTextconRoot(node) {
    if (!(node instanceof Element)) return null;
    return node.matches?.(".coment_dccon_txt,.comment_dccon_txt")
      ? node
      : node.closest?.(".coment_dccon_txt,.comment_dccon_txt") || node.closest?.(".txtcon_txt");
  }

  function hashText(value) {
    let hash = 0x811c9dc5;
    const text = String(value || "");
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36).padStart(7, "0");
  }

  function textconCodeFromNode(node) {
    const root = normalizedTextconRoot(node);
    if (!root) return "";
    const text = String(root.textContent || "").normalize("NFKC").replace(/\s+/g, " ").trim();
    const styleClasses = Array.from(root.classList || [])
      .filter((name) => /^(?:cbg|ctxt)_[0-9a-f]{3,8}$/i.test(name))
      .sort()
      .join("_");
    const childClasses = Array.from(root.querySelector?.(".txtcon_txt")?.classList || [])
      .filter((name) => /^(?:cbg|ctxt)_[0-9a-f]{3,8}$/i.test(name))
      .sort()
      .join("_");
    const packageIdx = packageIdxFromNode(root);
    if (!text && !styleClasses && !childClasses) return "";
    const fingerprint = `${packageIdx}\n${text}\n${styleClasses}\n${childClasses}`;
    return `textcon_${hashText(fingerprint)}_${hashText(fingerprint.split("").reverse().join(""))}`;
  }

  function packageIdxFromValue(value) {
    const raw = String(value || "").trim();
    if (/^\d+$/.test(raw)) return raw;
    const match = raw.match(/(?:package[_-]?idx|packageIdx|package[_-]?no)[=:?&\s"']+(\d+)/i);
    return match?.[1] || "";
  }

  function packageIdxFromNode(node, deep = false) {
    if (!(node instanceof Element)) return "";

    const row = node.closest?.(COMMENT_ROW_SELECTOR);
    const boundary = row || node.closest?.(".dccon_area,.dccon_layer,.dccon_over_box") || node.parentElement;
    let cursor = node;
    let depth = 0;

    while (cursor instanceof Element && depth < 8) {
      for (const name of PACKAGE_ATTRIBUTES) {
        const found = packageIdxFromValue(cursor.getAttribute(name));
        if (found) return found;
      }
      for (const attr of cursor.attributes || []) {
        const found = packageIdxFromValue(`${attr.name}=${attr.value}`);
        if (found) return found;
      }
      if (cursor === boundary) break;
      cursor = cursor.parentElement;
      depth += 1;
    }

    if (!deep) return "";

    const searchRoot = boundary instanceof Element ? boundary : node;
    for (const candidate of searchRoot.querySelectorAll?.(`[${PACKAGE_ATTRIBUTES.join(`],[`)}]`) || []) {
      for (const name of PACKAGE_ATTRIBUTES) {
        const found = packageIdxFromValue(candidate.getAttribute(name));
        if (found) return found;
      }
    }

    return packageIdxFromValue(searchRoot.outerHTML?.slice(0, 12000));
  }

  function friendlyNodeLabel(node) {
    if (!(node instanceof Element)) return "개별 디시콘";
    if (isTextconNode(node)) {
      const text = String(normalizedTextconRoot(node)?.textContent || "")
        .normalize("NFKC")
        .replace(/\s+/g, " ")
        .trim();
      return text ? `텍스트콘 · ${text.slice(0, 80)}` : "텍스트콘";
    }
    const values = [node.getAttribute("data-title"), node.getAttribute("alt"), node.getAttribute("title")];

    for (const value of values) {
      const label = String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim();
      if (!label || /dccon\.php|[?&]no=/i.test(label)) continue;
      return label.slice(0, 120);
    }

    return "개별 디시콘";
  }

  function exactIdentityElement(node, code) {
    const normalizedCode = Store.extractCode(code);
    if (!(node instanceof Element) || !normalizedCode) return null;

    const hasExactCode = (candidate) => {
      const values = [
        candidate.currentSrc,
        ...IDENTITY_CODE_ATTRIBUTES.map((name) => candidate.getAttribute(name))
      ];
      return values.some((value) => Store.extractCode(value) === normalizedCode);
    };

    if (hasExactCode(node)) return mediaNode(node);
    for (const candidate of node.querySelectorAll?.(NESTED_CODE_SELECTOR) || []) {
      if (hasExactCode(candidate)) return mediaNode(candidate);
    }
    return null;
  }

  function hideTargetFor(node, code = codeFromNode(node)) {
    if (!(node instanceof Element)) return null;
    // 먼저 정확히 일치한 콘텐츠만 숨긴 뒤, 댓글에 표시할 내용이 남았는지는 별도로 판단한다.
    if (isTextconNode(node)) return normalizedTextconRoot(node) || node;
    return exactIdentityElement(node, code) || node;
  }

  function rememberInlineDisplay(target) {
    if (!(target instanceof Element) || previousInlineDisplay.has(target)) return;
    previousInlineDisplay.set(target, {
      value: target.style.getPropertyValue("display"),
      priority: target.style.getPropertyPriority("display")
    });
  }

  function restoreInlineDisplay(target) {
    const previous = previousInlineDisplay.get(target);
    if (!previous) return;

    if (previous.value) target.style.setProperty("display", previous.value, previous.priority);
    else target.style.removeProperty("display");
    previousInlineDisplay.delete(target);
  }

  function structurallyHidden(node, row) {
    let cursor = node;
    while (cursor instanceof Element && cursor !== row) {
      if (cursor.hidden || cursor.getAttribute("aria-hidden") === "true") return true;
      const display = cursor.style?.getPropertyValue("display");
      const visibility = cursor.style?.visibility;
      if (display === "none" || visibility === "hidden" || visibility === "collapse") return true;
      cursor = cursor.parentElement;
    }
    return false;
  }

  function excludedFromCommentBody(node, row) {
    if (!(node instanceof Element)) return true;
    const excluded = node.closest?.(NON_BODY_SELECTOR);
    return !!excluded && row.contains(excluded);
  }

  function commentBodyRoots(row) {
    const candidates = Array.from(row.querySelectorAll?.(COMMENT_BODY_SELECTOR) || []);
    const roots = candidates.filter((candidate) => !candidates.some((other) => (
      other !== candidate && other.contains(candidate)
    )));
    return roots.length ? roots : [row];
  }

  function rowHasVisibleDccon(row) {
    for (const candidate of row.querySelectorAll?.(DCCON_SELECTOR) || []) {
      const target = isTextconNode(candidate)
        ? normalizedTextconRoot(candidate)
        : exactIdentityElement(candidate, codeFromNode(candidate));
      if (!(target instanceof Element)) continue;
      if (target.matches?.(HIDDEN_SELECTOR) || target.closest?.(HIDDEN_SELECTOR)) continue;
      if (!structurallyHidden(target, row)) return true;
    }
    return false;
  }

  function rowHasMeaningfulText(row) {
    for (const root of commentBodyRoots(row)) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const parent = walker.currentNode.parentElement;
        if (!parent || excludedFromCommentBody(parent, row) || structurallyHidden(parent, row)) continue;
        const value = String(walker.currentNode.textContent || "")
          .normalize("NFKC")
          .replace(/[\s\u200b-\u200d\u2060\ufeff]+/g, "");
        if (value) return true;
      }
    }
    return false;
  }

  function rowHasOtherVisibleContent(row) {
    for (const root of commentBodyRoots(row)) {
      const candidates = [];
      if (root.matches?.(VISUAL_CONTENT_SELECTOR)) candidates.push(root);
      candidates.push(...(root.querySelectorAll?.(VISUAL_CONTENT_SELECTOR) || []));
      for (const candidate of candidates) {
        if (excludedFromCommentBody(candidate, row) || structurallyHidden(candidate, row)) continue;
        return true;
      }
    }
    return false;
  }

  function rowHasMeaningfulContent(row) {
    return rowHasVisibleDccon(row)
      || rowHasMeaningfulText(row)
      || rowHasOtherVisibleContent(row);
  }

  function forceEmptyRowHidden(row) {
    if (!(row instanceof Element)) return;
    rememberInlineDisplay(row);
    if (!row.classList.contains(EMPTY_ROW_CLASS)) row.classList.add(EMPTY_ROW_CLASS);
    if (row.getAttribute(EMPTY_ROW_ATTR) !== "true") row.setAttribute(EMPTY_ROW_ATTR, "true");
    if (row.style.getPropertyValue("display") !== "none"
      || row.style.getPropertyPriority("display") !== "important") {
      row.style.setProperty("display", "none", "important");
    }
  }

  function restoreEmptyRow(row) {
    if (!(row instanceof Element)) return;
    if (row.classList.contains(EMPTY_ROW_CLASS)) row.classList.remove(EMPTY_ROW_CLASS);
    if (row.hasAttribute(EMPTY_ROW_ATTR)) row.removeAttribute(EMPTY_ROW_ATTR);
    restoreInlineDisplay(row);
  }

  function reconcileCommentRow(row) {
    if (!(row instanceof Element)) return;
    const hasBlockedContent = !!row.querySelector?.(HIDDEN_SELECTOR);
    if (!hasBlockedContent || rowHasMeaningfulContent(row)) restoreEmptyRow(row);
    else forceEmptyRowHidden(row);
  }

  function reconcileCommentRows(scope = document) {
    const rows = new Set();
    if (scope instanceof Element) {
      const closest = scope.closest?.(COMMENT_ROW_SELECTOR);
      if (closest) rows.add(closest);
      if (scope.matches?.(COMMENT_ROW_SELECTOR)) rows.add(scope);
    }

    scope?.querySelectorAll?.(`${EMPTY_ROW_SELECTOR},${HIDDEN_SELECTOR}`).forEach((target) => {
      const row = target.matches?.(COMMENT_ROW_SELECTOR)
        ? target
        : target.closest?.(COMMENT_ROW_SELECTOR);
      if (row) rows.add(row);
    });
    rows.forEach(reconcileCommentRow);
  }

  function forceHidden(target, code = "") {
    if (!(target instanceof Element)) return;

    rememberInlineDisplay(target);

    if (!target.classList.contains(HIDDEN_CLASS)) target.classList.add(HIDDEN_CLASS);
    if (target.getAttribute(HIDDEN_ATTR) !== "true") target.setAttribute(HIDDEN_ATTR, "true");
    const normalizedCode = Store.extractCode(code);
    if (normalizedCode && target.getAttribute(HIDDEN_CODE_ATTR) !== normalizedCode) {
      target.setAttribute(HIDDEN_CODE_ATTR, normalizedCode);
    }
    if (target.style.getPropertyValue("display") !== "none"
      || target.style.getPropertyPriority("display") !== "important") {
      target.style.setProperty("display", "none", "important");
    }
  }

  function restoreTarget(target) {
    if (!(target instanceof Element)) return;

    target.classList.remove(HIDDEN_CLASS);
    target.removeAttribute(HIDDEN_ATTR);
    target.removeAttribute(HIDDEN_CODE_ATTR);

    restoreInlineDisplay(target);
  }

  function hideNode(node, code = codeFromNode(node)) {
    if (!node) return false;
    const packageIdx = packageIdxFromNode(node);
    const blockedByCode = !!code && blockedCodes.has(code);
    const blockedByPackage = !!packageIdx && blockedPackageIdxs.has(packageIdx);
    if (!blockedByCode && !blockedByPackage) return false;

    const target = hideTargetFor(node, code);
    if (!target) return false;

    forceHidden(target, code || `package_${packageIdx}`);
    reconcileCommentRow(target.closest?.(COMMENT_ROW_SELECTOR));
    return true;
  }

  function restoreHidden() {
    document.querySelectorAll(EMPTY_ROW_SELECTOR).forEach(restoreEmptyRow);
    document.querySelectorAll(HIDDEN_SELECTOR).forEach(restoreTarget);
  }

  function scan(scope = document) {
    if (!blockedCodes.size || !scope?.querySelectorAll) return;

    if (scope instanceof Element && scope.matches?.(DCCON_SELECTOR)) {
      const node = mediaNode(scope);
      hideNode(node);
    }

    scope.querySelectorAll(DCCON_SELECTOR).forEach((candidate) => {
      hideNode(mediaNode(candidate));
    });
  }

  function liveIdentityCodes(target) {
    const codes = new Set();
    if (!(target instanceof Element)) return codes;

    const collect = (candidate) => {
      const node = mediaNode(candidate);
      identityCodesFromNode(node).forEach((code) => codes.add(code));
      const resolved = codeFromNode(node);
      if (resolved) codes.add(resolved);
    };

    if (target.matches?.(DCCON_SELECTOR)) collect(target);
    for (const candidate of target.querySelectorAll?.(DCCON_SELECTOR) || []) collect(candidate);
    return codes;
  }

  function reconcileTarget(target) {
    if (!(target instanceof Element) || !target.matches?.(HIDDEN_SELECTOR)) return;

    const livePackageIdx = packageIdxFromNode(target);
    if (livePackageIdx && blockedPackageIdxs.has(livePackageIdx)) {
      forceHidden(target, target.getAttribute(HIDDEN_CODE_ATTR) || `package_${livePackageIdx}`);
      return;
    }

    const liveCodes = liveIdentityCodes(target);
    const liveBlockedCode = Array.from(liveCodes).find((code) => blockedCodes.has(code));
    if (liveBlockedCode) {
      forceHidden(target, liveBlockedCode);
      return;
    }

    const rememberedCode = Store.extractCode(target.getAttribute(HIDDEN_CODE_ATTR));
    if (rememberedCode && blockedCodes.has(rememberedCode) && !liveCodes.size) {
      // 지연 로더가 src/reqpath를 잠깐 비우거나 blob URL로 바꾸는 동안에도 숨김을 유지한다.
      forceHidden(target, rememberedCode);
      return;
    }

    restoreTarget(target);
  }

  function reconcileHidden(scope = document) {
    if (scope instanceof Element && scope.matches?.(HIDDEN_SELECTOR)) reconcileTarget(scope);
    scope?.querySelectorAll?.(HIDDEN_SELECTOR).forEach(reconcileTarget);
  }

  function processScope(scope) {
    if (!(scope instanceof Element) && scope !== document) return;

    if (scope instanceof Element) {
      reconcileTarget(scope.closest?.(HIDDEN_SELECTOR));
    }
    reconcileHidden(scope);
    scan(scope);
    reconcileCommentRows(scope);
  }

  function mutationMayContainDccon(node) {
    if (!(node instanceof Element)) return false;
    if (node.closest?.("[data-dcb-owned]")) return false;
    if (node.matches?.(EMPTY_ROW_SELECTOR) || node.closest?.(EMPTY_ROW_SELECTOR)) return true;
    if (node.matches?.(HIDDEN_SELECTOR) || node.closest?.(HIDDEN_SELECTOR)) return true;
    if (node.closest?.(COMMENT_ROW_SELECTOR)?.querySelector?.(HIDDEN_SELECTOR)) return true;
    if (node.matches?.(DCCON_SELECTOR)) return true;
    return !!node.querySelector?.(DCCON_SELECTOR);
  }

  function attachObserver() {
    if (!observer || observerAttached) return observerAttached;
    const root = document.documentElement || document.body;
    if (!root) return false;

    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "src",
        "srcset",
        "poster",
        "class",
        "style",
        "data-src",
        "data-original",
        "data-gif",
        "data-mp4",
        "reqpath",
        "data-path",
        "data-code",
        "data-dccon",
        "conalt",
        "con_alt",
        "alt",
        "title",
        "package_idx",
        "data-package-idx",
        "data-package_idx",
        "data-package",
        "data-dccon-package",
        "data-dccon-package-idx",
        "data-package-no",
        HIDDEN_ATTR,
        HIDDEN_CODE_ATTR,
        EMPTY_ROW_ATTR
      ]
    });
    observerAttached = true;
    return true;
  }

  function startObserver() {
    if (observer || (!blockedCodes.size && !blockedPackageIdxs.size)) return;

    observer = new MutationObserver((mutations) => {
      if (!blockedCodes.size && !blockedPackageIdxs.size) return;

      const scopes = new Set();

      mutations.forEach((mutation) => {
        if (mutation.type === "childList") {
          mutation.addedNodes.forEach((node) => {
            if (mutationMayContainDccon(node)) scopes.add(node);
          });
          if (mutationMayContainDccon(mutation.target)) scopes.add(mutation.target);
          return;
        }

        if (mutation.type === "characterData") {
          const parent = mutation.target.parentElement;
          const row = parent?.closest?.(COMMENT_ROW_SELECTOR);
          if (row?.querySelector?.(HIDDEN_SELECTOR)) scopes.add(parent);
          return;
        }

        if (mutation.type === "attributes" && mutationMayContainDccon(mutation.target)) {
          scopes.add(mutation.target);
        }
      });

      // MutationObserver 콜백 안에서 바로 적용해 다음 페인트 전에 숨긴다.
      scopes.forEach(processScope);
    });

    if (!attachObserver() && !observerReadyHandler) {
      observerReadyHandler = () => {
        observerReadyHandler = null;
        attachObserver();
        processScope(document);
      };
      document.addEventListener("DOMContentLoaded", observerReadyHandler, { once: true });
    }
  }

  function stopObserver() {
    observer?.disconnect();
    observer = null;
    observerAttached = false;
    if (observerReadyHandler) {
      document.removeEventListener("DOMContentLoaded", observerReadyHandler);
      observerReadyHandler = null;
    }
  }

  function startIntegrityScan() {
    if (integrityTimer || (!blockedCodes.size && !blockedPackageIdxs.size)) return;
    integrityTimer = setInterval(() => {
      if ((!blockedCodes.size && !blockedPackageIdxs.size) || document.visibilityState === "hidden") return;
      ensureStyle();
      reconcileHidden(document);
      scan(document);
      reconcileCommentRows(document);
    }, INTEGRITY_SCAN_INTERVAL);
  }

  function stopIntegrityScan() {
    if (!integrityTimer) return;
    clearInterval(integrityTimer);
    integrityTimer = 0;
  }

  function applyState(value) {
    currentState = Store.normalizeState(value);
    blockedCodes = Store.blockedCodeSet(currentState);
    blockedPackageIdxs = new Set(Object.keys(currentState.groups || {}));
    ensureStyle();

    if (blockedCodes.size || blockedPackageIdxs.size) {
      startObserver();
      startIntegrityScan();
      reconcileHidden(document);
      scan(document);
      reconcileCommentRows(document);
    } else {
      stopObserver();
      stopIntegrityScan();
      restoreHidden();
    }
    setInitialGuard(false);
  }

  function primeBlock(codes, node = null) {
    Store.uniqueCodes(codes).forEach((code) => blockedCodes.add(code));
    ensureStyle();
    startObserver();
    startIntegrityScan();
    if (node) hideNode(node);
    scan(document);
  }

  function cookieValue(name) {
    const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : "";
  }

  async function fetchPackageUncached(code, packageIdx = "") {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PACKAGE_TIMEOUT);
    const form = new URLSearchParams();
    const ciToken = cookieValue("ci_c");

    if (ciToken) form.set("ci_t", ciToken);
    if (/^\d+$/.test(packageIdx)) form.set("package_idx", packageIdx);
    else form.set("code", code);

    try {
      const response = await fetch(new URL("/dccon/package_detail", location.origin), {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: {
          "Accept": "application/json,text/plain,*/*",
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest"
        },
        body: form.toString(),
        signal: controller.signal
      });

      if ([403, 429, 503].includes(response.status)) {
        throw new Error("디시 서버가 요청을 제한했습니다. 잠시 후 다시 시도해 주세요.");
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      if (!text || text === "error") throw new Error("디시콘 정보가 반환되지 않았습니다.");

      const payload = JSON.parse(text);
      const info = payload?.info && typeof payload.info === "object" ? payload.info : {};
      const detail = Array.isArray(payload?.detail) ? payload.detail : [];
      const paths = Store.uniqueCodes(detail.map((item) => item?.path));
      const resolvedPackageIdx = String(info.package_idx || packageIdx || "").trim();

      if (!/^\d+$/.test(resolvedPackageIdx) || !paths.length) {
        throw new Error("디시콘 그룹을 식별하지 못했습니다.");
      }

      const selected = detail.find((item) => Store.extractCode(item?.path) === code);

      return {
        packageIdx: resolvedPackageIdx,
        title: String(info.title || `디시콘 그룹 ${resolvedPackageIdx}`).trim().slice(0, 120),
        iconCount: Number.parseInt(info.icon_cnt, 10) || paths.length,
        paths,
        itemTitle: String(selected?.title || "개별 디시콘").trim().slice(0, 120)
      };
    } catch (error) {
      if (error?.name === "AbortError") {
        throw new Error("디시콘 그룹 조회 시간이 초과되었습니다.");
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  function packageRequestKey(code, packageIdx = "") {
    return /^\d+$/.test(packageIdx) ? `package:${packageIdx}` : `code:${code}`;
  }

  function fetchPackage(code, packageIdx = "") {
    const key = packageRequestKey(code, packageIdx);
    const cached = packageCache.get(key);
    if (cached && Date.now() - cached.checkedAt < PACKAGE_CACHE_TTL) {
      return Promise.resolve(cached.value);
    }
    if (packageInflight.has(key)) return packageInflight.get(key);

    const request = packageRequestQueue
      .then(() => fetchPackageUncached(code, packageIdx))
      .then((value) => {
        const entry = { checkedAt: Date.now(), value };
        packageCache.set(key, entry);
        packageCache.set(`package:${value.packageIdx}`, entry);
        value.paths.forEach((path) => packageCache.set(`code:${path}`, entry));
        return value;
      })
      .finally(() => packageInflight.delete(key));

    packageRequestQueue = request.catch(() => {});
    packageInflight.set(key, request);
    return request;
  }

  function freshContextTarget() {
    const fresh = lastContextTarget
      && document.documentElement.contains(lastContextTarget)
      && Date.now() - lastContextAt <= CONTEXT_TTL;

    if (!fresh) return null;
    const code = codeFromNode(lastContextTarget) || lastContextCode;
    return code ? { node: lastContextTarget, code } : null;
  }

  async function blockIndividual(node, code) {
    primeBlock([code], node);

    let state;
    try {
      state = await Store.addItem({
        code,
        label: friendlyNodeLabel(node),
        packageIdx: packageIdxFromNode(node, true),
        blockedAt: Date.now()
      });
    } catch (error) {
      applyState(currentState);
      throw error;
    }

    applyState(state);
    showToast("개별 디시콘 차단 완료", "팝업이나 설정에서 언제든 해제할 수 있습니다.");
    return { ok: true, mode: "item", code };
  }

  async function blockGroup(node, code) {
    const packageIdx = packageIdxFromNode(node, true);
    const textcon = isTextconNode(node);

    if (textcon && !packageIdx) {
      throw new Error("이 텍스트콘의 그룹 정보를 찾지 못했습니다. ‘이 디시콘만 차단’을 사용해 주세요.");
    }

    showToast("디시콘 그룹 확인 중", "그룹에 포함된 디시콘 목록을 불러오고 있습니다.", "success", 0);

    let details;
    try {
      details = await fetchPackage(code, packageIdx);
    } catch (error) {
      if (!packageIdx) throw error;
      details = {
        packageIdx,
        title: `디시콘 그룹 ${packageIdx}`,
        paths: code ? [code] : [],
        iconCount: 0
      };
    }

    const paths = Store.uniqueCodes([...(details.paths || []), code]);
    if (paths.length) primeBlock(paths, node);

    let state;
    try {
      state = await Store.addGroup({
        packageIdx: details.packageIdx || packageIdx,
        title: details.title,
        paths,
        iconCount: Math.max(details.iconCount || 0, paths.length),
        blockedAt: Date.now()
      });
    } catch (error) {
      applyState(currentState);
      throw error;
    }

    applyState(state);
    hideNode(node, code);
    const countText = details.iconCount > 0 ? ` · ${details.iconCount}개 디시콘` : "";
    showToast("디시콘 그룹 차단 완료", `${details.title}${countText}`, "success", 3200);
    return {
      ok: true,
      mode: "group",
      packageIdx: details.packageIdx || packageIdx,
      count: details.iconCount || paths.length
    };
  }

  document.addEventListener("contextmenu", (event) => {
    const node = findDcconNode(event.target);
    const code = codeFromNode(node);

    lastContextTarget = code ? node : null;
    lastContextCode = code;
    lastContextAt = code ? Date.now() : 0;
  }, { capture: true });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== "dcb.dcconBlockContext") return;

    if (blockOperationActive) {
      showToast("디시콘 차단 처리 중", "현재 작업이 끝난 뒤 다시 시도해 주세요.", "error");
      sendResponse?.({ ok: false, reason: "BUSY" });
      return;
    }

    const target = freshContextTarget();
    if (!target) {
      showToast("디시콘을 찾지 못했습니다", "차단할 디시콘을 다시 우클릭해 주세요.", "error");
      sendResponse?.({ ok: false, reason: "NO_TARGET" });
      return;
    }

    blockOperationActive = true;
    const operation = message.mode === "group"
      ? blockGroup(target.node, target.code)
      : blockIndividual(target.node, target.code);

    operation
      .then((result) => sendResponse?.(result))
      .catch((error) => {
        showToast("디시콘 차단 실패", error?.message || String(error), "error", 3600);
        sendResponse?.({
          ok: false,
          reason: "ERROR",
          message: error?.message || String(error)
        });
      })
      .finally(() => {
        blockOperationActive = false;
      });

    return true;
  });

  (globalThis.DCBRuntimeSettingsCache?.onChanged || chrome.storage.onChanged).addListener((changes, area) => {
    if (area !== "local" || !changes[Store.STATE_KEY]) return;
    applyState(changes[Store.STATE_KEY].newValue || Store.emptyState());
  });

  // Preview Lite is an owned subtree, so the generic mutation scanner skips it.
  // Its explicit content event applies saved individual/group DCCon blocks.
  document.addEventListener("dcb-preview-content", event => {
    const root = event.detail?.root;
    if (root?.closest?.("#dcb-preview-lite")) processScope(root);
  });

  ensureStyle();
  setInitialGuard(true);

  Store.getState()
    .then(applyState)
    .catch(() => applyState(Store.emptyState()));

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => processScope(document), { once: true });
  }
  window.addEventListener("load", () => processScope(document), { once: true });
  window.addEventListener("pageshow", () => processScope(document));
  window.addEventListener("focus", () => processScope(document));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") processScope(document);
  });
})();
