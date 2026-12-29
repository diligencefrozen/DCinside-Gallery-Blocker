/*****************************************************************
 * cleaner-userblock.js
 *****************************************************************/
(() => {
  const STYLE_ID = "dcb-userblock-style";
  const BLOCKED_CLASS = "dcb-userblock-hidden";
  const COMMENT_SURFACE_CLASS = "dcb-userblock-own-surface-hidden";
  const COMMENT_SURFACES_ATTR = "data-dcb-userblock-own-surfaces";
  const COMMENT_UNIT_SELECTOR = "li,.reply_item,.dcbpv-comment-item";
  const REPLY_THREAD_SELECTOR = ".reply_box,.reply_list,[id^='reply_list_']";
  const REPLY_HIDDEN_CLASS = "dcb-userblock-thread-hidden";
  const siblingThreads = new WeakMap();
  const INHERITED_REPLY_CLASS = "dcb-userblock-inherited-hidden";
  const inheritedReplies = new Set();
  const NATIVE_REPLY_ROWS = ".cmt_info,.reply_info,.reply_item,li[id^='comment_li_'],li[id^='reply_li_']";
  const commentSurfaces = new WeakMap();
  const OLD_MASKED_CLASS = "dcb-masked";
  const UNBLOCK_BUTTON_CLASS = "dcb-userblock-unblock";
  const UNBLOCK_HOST_CLASS = "dcb-userblock-unblock-host";
  const CSS_RULE_TOKEN_LIMIT = 80;

  let blockedUidsCache = null;
  let blockedUidsCacheRevision = 0;

  const DEFAULTS = {
    userBlockEnabled: true,
    userBlockReplyMode: "show",
    blockedUids: [],          // ['회원UID', '118.235' 같은 IP prefix, 'nick:닉네임']
    includeGray: true,
    hideDCGray: undefined
  };

  const WRITER_SELECTOR = [
    ".gall_writer",
    ".ub-writer",
    "td.gall_writer",
    ".refresherUserData",
    ".dcb-uid-badge",
    ".nickname",
    ".nick_name",
    ".user_nick",
    "[data-nick]",
    "[data-uid]",
    "[data-ip]",
    "[data-memo-uid]",
    "[data-memo-ip]"
  ].join(",");

  const COMMENT_ROOT_SELECTOR = [
    "#focus_cmt",
    ".comment_wrap",
    ".comment_box",
    ".cmt_info",
    ".reply_info",
    ".cmt_nickbox",
    ".cmt_list",
    ".reply_box",
    ".reply_list",
    ".dccon_comment_box",
    ".dcbpv-comment-html"
  ].join(",");

  const COMMENT_BODY_SELECTOR = [
    ".cmt_txtbox",
    ".comment_box",
    ".cmt_txt",
    ".ub-word",
    ".usertxt",
    ".dccon_comment_box"
  ].join(",");

  const UNBLOCK_FORBIDDEN_HOST_SELECTOR = [
    ".cmt_txtbox",
    ".comment_box",
    ".cmt_txt",
    ".ub-word",
    ".usertxt",
    ".fr",
    ".cmt_mdf_del"
  ].join(",");

  const cssEscape = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');

  function normalizeNick(value) {
    const nick = String(value || "")
      .normalize("NFKC")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/\((?:\d{1,3}\.){1,3}\d{0,3}\)\s*$/g, "")
      .trim();

    return nick.slice(0, 80);
  }

  function normalizeToken(value) {
    const raw = String(value || "").trim();
    const nickMatch = raw.match(/^(nick(?:-exact)?)\s*[:=]\s*(.+)$/i);
    if (nickMatch) {
      const nick = normalizeNick(nickMatch[2]);
      return nick ? `${nickMatch[1].toLowerCase()}:${nick}` : "";
    }

    const clean = raw
      .replace(/^uid\s*[:=]\s*/i, "")
      .replace(/^ip\s*[:=]\s*/i, "")
      .replace(/^\(|\)$/g, "")
      .replace(/\s+/g, "")
      .trim();

    if (!clean) return "";

    const ip = normalizeIpPrefix(clean);
    if (ip && isIpLike(clean)) return ip;
    if (isUidLike(clean)) return clean;

    const implicitNick = normalizeNick(raw);
    return implicitNick ? `nick:${implicitNick}` : "";
  }

  function isIpLike(value) {
    return /^\d{1,3}(?:\.\d{1,3}){1,3}$/.test(String(value || "").trim());
  }

  function isUidLike(value) {
    return /^[A-Za-z0-9._-]{2,64}$/.test(String(value || "").trim());
  }

  function normalizeIpPrefix(value) {
    const s = String(value || "")
      .trim()
      .replace(/^ip\s*[:=]\s*/i, "")
      .replace(/^\(|\)$/g, "");
    const m = s.match(/\b(\d{1,3}\.\d{1,3})(?:\.\d{1,3}){0,2}\b/);
    return m ? m[1] : "";
  }

  function normalizeUidCandidate(value) {
    const s = normalizeToken(value)
      .replace(/^@+/, "")
      .replace(/[\s\)\]>'";]+$/g, "")
      .trim();

    if (!s || isIpLike(s)) return "";
    if (!/^[A-Za-z0-9._-]{2,64}$/.test(s)) return "";
    return s;
  }

  function tokenKey(value) {
    const clean = normalizeToken(value);
    return clean ? clean.toLowerCase() : "";
  }

  function textFromAttrs(el) {
    if (!el) return "";

    const attrs = [
      "data-full-uid",
      "data-uid",
      "data-user-id",
      "data-userid",
      "data-user_id",
      "data-memo-uid",
      "data-ip",
      "data-memo-ip",
      "data-nick",
      "onclick",
      "href",
      "title",
      "alt",
      "aria-label"
    ];

    return attrs
      .map((name) => el.getAttribute?.(name) || "")
      .filter(Boolean)
      .join(" ");
  }

  function readDataToken(scope, name) {
    if (!scope) return "";

    const own = scope.getAttribute?.(name) || "";
    if (own) return own;

    const child = ownCommentElement(scope, `[${name}]`);
    return child?.getAttribute?.(name) || "";
  }

  function extractUidFromGallogText(text) {
    const s = String(text || "");

    const path = s.match(/gallog\.dcinside\.com\/?([A-Za-z0-9._-]{2,64})/i);
    if (path) return normalizeUidCandidate(path[1]);

    const query = s.match(/[?&](?:id|user_id|userid|uid)=([A-Za-z0-9._-]{2,64})/i);
    if (query) return normalizeUidCandidate(query[1]);

    const encoded = s.match(/gallog\.dcinside\.com[^A-Za-z0-9._-]+([A-Za-z0-9._-]{2,64})/i);
    if (encoded) return normalizeUidCandidate(encoded[1]);

    const fnArg = s.match(/(?:go_?gallog|gallog|user_id|userid|uid)\s*(?:\(|=|:)\s*['"]?([A-Za-z0-9._-]{2,64})/i);
    if (fnArg) return normalizeUidCandidate(fnArg[1]);

    return "";
  }

  function uidFromBadge(scope) {
    if (!scope) return "";

    const badge =
      scope.matches?.(".dcb-uid-badge")
        ? scope
        : ownCommentElement(scope, ".dcb-uid-badge");

    if (!badge) return "";

    return (
      normalizeUidCandidate(badge.dataset?.fullUid) ||
      normalizeUidCandidate(badge.getAttribute?.("data-full-uid")) ||
      normalizeUidCandidate(badge.getAttribute?.("title")) ||
      normalizeUidCandidate((badge.textContent || "").replace(/[()]/g, ""))
    );
  }

  function uidFromRefresherData(scope) {
    if (!scope) return "";

    const ref =
      scope.matches?.(".refresherUserData")
        ? scope
        : ownCommentElement(scope, ".refresherUserData");

    if (!ref) return "";

    return (
      normalizeUidCandidate(ref.getAttribute?.("title")) ||
      normalizeUidCandidate(textFromAttrs(ref)) ||
      normalizeUidCandidate((ref.textContent || "").replace(/[()]/g, ""))
    );
  }

  function uidFromGallogReference(scope) {
    if (!scope) return "";

    const selfText = textFromAttrs(scope);
    const selfUid = extractUidFromGallogText(selfText);
    if (selfUid) return selfUid;

    const ref = ownCommentElement(scope,
      '[onclick*="gallog.dcinside.com"], [href*="gallog.dcinside.com"], [title*="갤로그"], [alt*="갤로그"]'
    );

    return ref ? extractUidFromGallogText(textFromAttrs(ref)) : "";
  }

  function ipPrefixFromText(scope) {
    if (!scope) return "";

    const ipEl =
      scope.matches?.(".ip, .refresherUserData.ip")
        ? scope
        : (ownCommentElement(scope, ".ip") ||
           ownCommentElement(scope, ".refresherUserData.ip") ||
           ownCommentElement(scope, "[data-ip]") ||
           null);

    const attrText = [textFromAttrs(scope), textFromAttrs(ipEl)].filter(Boolean).join(" ");
    const fromAttr = normalizeIpPrefix(attrText);
    if (fromAttr) return fromAttr;

    const text = (ipEl?.textContent || ownCommentText(scope) || "").trim();
    return normalizeIpPrefix(text);
  }

  function nicknameFromScope(scope) {
    if (!scope) return "";

    const nickEl =
      scope.matches?.(".nickname, .nick_name, .user_nick")
        ? scope
        : (ownCommentElement(scope, ":scope > .nickname") ||
           ownCommentElement(scope, ".nickname") ||
           ownCommentElement(scope, ".nick_name") ||
           ownCommentElement(scope, ".user_nick") ||
           null);

    return normalizeNick(
      readDataToken(scope, "data-nick") ||
      nickEl?.getAttribute?.("title") ||
      nickEl?.textContent ||
      ""
    );
  }

  function extractWriterTokens(scope) {
    if (!scope) return { uid: "", ip: "", nick: "" };

    const uid =
      normalizeUidCandidate(readDataToken(scope, "data-uid")) ||
      normalizeUidCandidate(readDataToken(scope, "data-memo-uid")) ||
      normalizeUidCandidate(readDataToken(scope, "data-user-id")) ||
      normalizeUidCandidate(readDataToken(scope, "data-userid")) ||
      normalizeUidCandidate(readDataToken(scope, "data-user_id")) ||
      uidFromBadge(scope) ||
      uidFromRefresherData(scope) ||
      uidFromGallogReference(scope) ||
      "";

    const ip =
      normalizeIpPrefix(readDataToken(scope, "data-ip")) ||
      normalizeIpPrefix(readDataToken(scope, "data-memo-ip")) ||
      ipPrefixFromText(scope) ||
      "";

    const nick = nicknameFromScope(scope);

    return { uid, ip, nick };
  }

  function buildMatcher(rawTokens) {
    const uidTokens = new Map();
    const ipTokens = new Map();
    const nickTokens = new Map();
    const exactNicks = new Map();

    (Array.isArray(rawTokens) ? rawTokens : []).forEach((raw) => {
      const clean = normalizeToken(raw);
      if (!clean) return;

      if (/^nick(?:-exact)?:/i.test(clean)) {
        const nick = normalizeNick(clean.replace(/^nick(?:-exact)?\s*[:=]\s*/i, ""));
        if (nick) {
          const key = nick.toLowerCase();
          (clean.startsWith("nick-exact:") ? exactNicks : nickTokens).set(key, clean);
        }
        return;
      }

      const ip = normalizeIpPrefix(clean);
      if (ip && isIpLike(clean)) {
        ipTokens.set(ip, clean);
        return;
      }

      const uid = normalizeUidCandidate(clean);
      if (uid) {
        const key = tokenKey(uid);
        uidTokens.set(key, clean);
      }
    });

    return {
      uidTokens,
      ipTokens,
      nickTokens,
      exactNicks,
      empty: !exactNicks.size && !uidTokens.size && !ipTokens.size && !nickTokens.size
    };
  }

  function writerMatches(scope, matcher) {
    if (!scope || matcher.empty) return false;

    const { uid, ip, nick } = extractWriterTokens(scope);
    const uidKey = uid ? tokenKey(uid) : "";
    if (uidKey && matcher.uidTokens.has(uidKey)) return true;

    const ipKey = ip ? normalizeIpPrefix(ip) : "";
    if (ipKey && matcher.ipTokens.has(ipKey)) return true;

    const haystack = normalizeNick(nick).toLowerCase();
    if (matcher.exactNicks.has(haystack)) return true;
    if (!haystack) return false;
    for (const needle of matcher.nickTokens.keys()) {
      if (needle && haystack.includes(needle)) return true;
    }

    return false;
  }

  function findMatchedBlockedToken(scope, matcher) {
    return findMatchedBlockedTokens(scope, matcher)[0] || "";
  }

  function findMatchedBlockedTokens(scope, matcher) {
    if (!scope || matcher.empty) return [];

    const { uid, ip, nick } = extractWriterTokens(scope);
    const matched = [];
    const uidKey = uid ? tokenKey(uid) : "";
    if (uidKey && matcher.uidTokens.has(uidKey)) matched.push(matcher.uidTokens.get(uidKey));

    const ipKey = ip ? normalizeIpPrefix(ip) : "";
    if (ipKey && matcher.ipTokens.has(ipKey)) matched.push(matcher.ipTokens.get(ipKey));

    const haystack = normalizeNick(nick).toLowerCase();
    if (matcher.exactNicks.has(haystack)) matched.push(matcher.exactNicks.get(haystack));
    if (haystack) {
      for (const [needle, token] of matcher.nickTokens) {
        if (needle && haystack.includes(needle)) matched.push(token);
      }
    }

    return [...new Set(matched.filter(Boolean))];
  }

  function ensureStyle() {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement("style");
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    return el;
  }

  function migrate(conf) {
    if (typeof conf.userBlockEnabled !== "boolean" && typeof conf.hideDCGray === "boolean") {
      conf.userBlockEnabled = conf.hideDCGray;
      chrome.storage.sync.set({ userBlockEnabled: conf.userBlockEnabled });
    }
    return conf;
  }

  async function readBlockedUids() {
    if (Array.isArray(blockedUidsCache)) return blockedUidsCache;
    const revision = blockedUidsCacheRevision;

    if (globalThis.DCBUserBlockStore?.getAllTokens) {
      const reader = DCBUserBlockStore.getAllTokensReadOnly || DCBUserBlockStore.getAllTokens;
      const tokens = await reader();
      if (revision === blockedUidsCacheRevision) blockedUidsCache = tokens;
      return tokens;
    }

    const local = await chrome.storage.local.get({ blockedUids: [] });
    const tokens = Array.isArray(local.blockedUids) ? local.blockedUids : [];
    if (revision === blockedUidsCacheRevision) blockedUidsCache = tokens;
    return tokens;
  }

  function invalidateBlockedUidsCache() {
    blockedUidsCacheRevision += 1;
    blockedUidsCache = null;
  }

  function buildCss(conf) {
    const { userBlockEnabled, includeGray, blockedUids } = conf;
    const lines = [`
      .${UNBLOCK_HOST_CLASS} {
        display:inline-flex!important; align-items:center; flex:0 0 auto;
        min-width:0; max-width:100%; margin:0 0 0 6px!important;
        overflow:visible; white-space:nowrap; vertical-align:middle;
        line-height:1; position:relative; z-index:2;
      }
      .${UNBLOCK_HOST_CLASS}:empty,
      .${UNBLOCK_HOST_CLASS}[data-layout="comment-icon"]:empty { display:none!important; margin:0!important; }
      .${UNBLOCK_BUTTON_CLASS} {
        --dcb-unblock-border:#d7dde7;
        --dcb-unblock-bg:#ffffff;
        --dcb-unblock-fg:#475569;
        --dcb-unblock-muted:#64748b;
        --dcb-unblock-action:#2563eb;
        box-sizing:border-box; display:inline-flex; align-items:center;
        min-width:0; max-width:100%; height:20px; padding:0 5px 0 3px;
        border:1px solid var(--dcb-unblock-border); border-radius:6px;
        background:linear-gradient(180deg,#ffffff 0%,#f8fafc 100%);
        color:var(--dcb-unblock-fg);
        box-shadow:0 1px 2px rgba(15,23,42,.08), inset 0 1px 0 rgba(255,255,255,.9);
        font:600 10px/1 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
        letter-spacing:-.01em; cursor:pointer; vertical-align:middle;
        transition:border-color .14s ease, box-shadow .14s ease, background .14s ease, transform .14s ease;
      }
      .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-icon {
        display:inline-flex; align-items:center; justify-content:center;
        width:14px; height:14px; margin-right:4px; border-radius:4px;
        background:#eef2f7; color:#64748b; flex:0 0 auto;
      }
      .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-icon svg {
        display:block; width:10px; height:10px; fill:none; stroke:currentColor;
        stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round;
      }
      .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-status {
        overflow:hidden; text-overflow:ellipsis; color:var(--dcb-unblock-muted);
      }
      .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-divider {
        width:1px; height:10px; margin:0 5px; background:#dbe2ea; flex:0 0 auto;
      }
      .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-action {
        color:var(--dcb-unblock-action); font-weight:700; flex:0 0 auto;
      }
      .${UNBLOCK_BUTTON_CLASS}:hover {
        border-color:#aeb8c6; background:#fff;
        box-shadow:0 2px 5px rgba(15,23,42,.12), inset 0 1px 0 rgba(255,255,255,.95);
        transform:translateY(-1px);
      }
      .${UNBLOCK_BUTTON_CLASS}:hover .dcb-userblock-unblock-action { color:#1d4ed8; }
      .${UNBLOCK_BUTTON_CLASS}:active { transform:translateY(0); box-shadow:0 1px 2px rgba(15,23,42,.08); }
      .${UNBLOCK_BUTTON_CLASS}:focus-visible {
        outline:2px solid rgba(37,99,235,.55); outline-offset:2px;
      }
      .${UNBLOCK_BUTTON_CLASS}:disabled { opacity:.72; cursor:wait; transform:none; }
      .${UNBLOCK_BUTTON_CLASS}[data-state="busy"] .dcb-userblock-unblock-icon svg {
        animation:dcb-userblock-spin .8s linear infinite;
      }
      .${UNBLOCK_BUTTON_CLASS}[data-state="success"] {
        --dcb-unblock-border:#bbf7d0; --dcb-unblock-bg:#f0fdf4;
        --dcb-unblock-fg:#166534; --dcb-unblock-muted:#166534; --dcb-unblock-action:#166534;
        background:#f0fdf4;
      }
      .${UNBLOCK_BUTTON_CLASS}[data-state="error"] {
        --dcb-unblock-border:#fecaca; --dcb-unblock-fg:#b91c1c;
        --dcb-unblock-muted:#b91c1c; --dcb-unblock-action:#b91c1c;
        background:#fff7f7;
      }
      /* 댓글/답글에서는 작성자 정보 뒤에 아이콘만 표시한다. */
      .${UNBLOCK_HOST_CLASS}[data-layout="comment-icon"] {
        display:inline-flex!important; align-items:center; justify-content:center;
        width:auto; min-width:0; max-width:none; height:auto;
        margin:0 0 0 3px!important; padding:0!important;
        overflow:visible; white-space:nowrap; vertical-align:middle;
        line-height:20px; float:none!important; position:static!important;
        inset:auto!important; z-index:2;
      }
      .${UNBLOCK_HOST_CLASS}[data-layout="comment-icon"] .${UNBLOCK_BUTTON_CLASS} {
        display:inline-flex!important; align-items:center; justify-content:center;
        width:20px; min-width:20px; max-width:20px; height:20px;
        padding:0!important; border-radius:5px;
      }
      .${UNBLOCK_HOST_CLASS}[data-layout="comment-icon"] .dcb-userblock-unblock-icon {
        width:14px; height:14px; margin:0!important;
      }
      .${UNBLOCK_HOST_CLASS}[data-layout="comment-icon"] .dcb-userblock-unblock-status,
      .${UNBLOCK_HOST_CLASS}[data-layout="comment-icon"] .dcb-userblock-unblock-divider,
      .${UNBLOCK_HOST_CLASS}[data-layout="comment-icon"] .dcb-userblock-unblock-action {
        display:none!important;
      }
      @keyframes dcb-userblock-spin { to { transform:rotate(360deg); } }
      html[data-theme="dark"] .${UNBLOCK_BUTTON_CLASS},
      body.dark .${UNBLOCK_BUTTON_CLASS},
      body.dcb-dark .${UNBLOCK_BUTTON_CLASS},
      .darkmode .${UNBLOCK_BUTTON_CLASS} {
        --dcb-unblock-border:#3b4656; --dcb-unblock-bg:#17202c;
        --dcb-unblock-fg:#d9e2ef; --dcb-unblock-muted:#aab7c8; --dcb-unblock-action:#8ab4ff;
        background:linear-gradient(180deg,#202a38 0%,#18212d 100%);
        box-shadow:0 1px 2px rgba(0,0,0,.3), inset 0 1px 0 rgba(255,255,255,.04);
      }
      html[data-theme="dark"] .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-icon,
      body.dark .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-icon,
      body.dcb-dark .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-icon,
      .darkmode .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-icon { background:#2b3646; }
      html[data-theme="dark"] .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-divider,
      body.dark .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-divider,
      body.dcb-dark .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-divider,
      .darkmode .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-divider { background:#3b4656; }
      @media (max-width:720px) {
        .${UNBLOCK_HOST_CLASS} { margin-left:4px!important; }
        .${UNBLOCK_BUTTON_CLASS} { padding-right:4px; }
        .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-status,
        .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-divider { display:none; }
        .${UNBLOCK_BUTTON_CLASS} .dcb-userblock-unblock-icon { margin-right:3px; }
      }
    `];

    if (!userBlockEnabled) return lines.join("\n");

    if (includeGray) lines.push(".block-disable{display:none!important}");

    lines.push(`
      .${BLOCKED_CLASS}:not([${COMMENT_SURFACES_ATTR}]),
      .${REPLY_HIDDEN_CLASS}, .${INHERITED_REPLY_CLASS}, .${COMMENT_SURFACE_CLASS} { display:none!important; }

      .dcb-blocked {
        display:block; margin:6px 0 8px; padding:8px 10px;
        background:rgba(224,49,49,.08); color:#e03131;
        border:1px dashed rgba(224,49,49,.45); border-radius:6px;
        font-size:12px; font-weight:700; line-height:1.45;
        white-space:pre-wrap; word-break:break-word;
      }
    `);

    const addRulesForAttr = (attr) => {
      lines.push(
        `.gall_list tr.ub-content:has(.gall_writer${attr}){display:none!important}`,
        `.gall_list tr:has(.gall_writer${attr}){display:none!important}`,
        `.gall_list li.ub-content:has(.gall_writer${attr}){display:none!important}`,
        `.gall_list li:has(.gall_writer${attr}){display:none!important}`
      );
    };

    const cssTokens = Array.isArray(blockedUids) ? blockedUids : [];

    // 대량 차단 사용자에게 수천~수만 개 :has() CSS를 생성하면 페이지 렌더링이 무거워진다.
    // 작은 목록은 CSS로 빠르게 숨기고, 큰 목록은 아래 DOM 스캐너(Set 매칭)에 맡긴다.
    if (cssTokens.length <= CSS_RULE_TOKEN_LIMIT) {
      cssTokens.forEach((raw) => {
        const clean = normalizeToken(raw);
        if (!clean) return;

        if (/^nick(?:-exact)?:/i.test(clean)) {
          const nick = normalizeNick(clean.replace(/^nick(?:-exact)?\s*[:=]\s*/i, ""));
          if (nick) {
            const op = clean.startsWith("nick-exact:") ? "=" : "*=";
            addRulesForAttr(`[data-nick${op}"${cssEscape(nick)}"]`);
            lines.push(
              `.gall_list tr:has(.gall_writer .nickname[title${op}"${cssEscape(nick)}"]){display:none!important}`
            );
          }
          return;
        }

        const ip = normalizeIpPrefix(clean);
        if (ip && isIpLike(clean)) {
          addRulesForAttr(`[data-ip^="${cssEscape(ip)}"]`);
          return;
        }

        const uid = normalizeUidCandidate(clean);
        if (uid) addRulesForAttr(`[data-uid="${cssEscape(uid)}"]`);
      });
    }

    return lines.join("\n");
  }

  function clearDomBlocks() {
    inheritedReplies.forEach(row => row.classList.remove(INHERITED_REPLY_CLASS));
    inheritedReplies.clear();
    document.querySelectorAll(`.${BLOCKED_CLASS}`).forEach((el) => {
      clearCommentBlock(el);
    });
    document.querySelectorAll(`.${COMMENT_SURFACE_CLASS}`).forEach((el) => el.classList.remove(COMMENT_SURFACE_CLASS));
    document.querySelectorAll(`[${COMMENT_SURFACES_ATTR}]`).forEach((el) => el.removeAttribute(COMMENT_SURFACES_ATTR));

    document.querySelectorAll(`.${OLD_MASKED_CLASS}`).forEach((el) => {
      el.classList.remove(OLD_MASKED_CLASS);
    });

    document.querySelectorAll("[data-dcb-prev-display]").forEach((el) => {
      const prev = el.getAttribute("data-dcb-prev-display");
      if (prev) el.style.display = prev;
      else el.style.removeProperty("display");
      el.removeAttribute("data-dcb-prev-display");
    });
  }

  function isInsideCommentRoot(writer) {
    return !!writer.closest?.(COMMENT_ROOT_SELECTOR) || !!(
      writer.matches?.(COMMENT_UNIT_SELECTOR) && writer.querySelector?.('.cmt_info,.reply_info,.cmt_nickbox')
    );
  }

  function isCommentUnit(node) {
    if (!(node instanceof Element) || node.closest('.user_data_list,.dcbpv-user-data-list')) return false;
    if (node.matches('.reply_item,.dcbpv-comment-item')) return true;
    if (node.tagName !== 'LI') return false;
    if (node.matches(".ub-content,[id^='comment_'],[id^='reply_']")) return true;
    // A plain li is a comment only when it owns author metadata. Native menu
    // items and lists inside comment text are not independent comment units.
    return [...node.querySelectorAll('.cmt_info,.reply_info,.cmt_nickbox,.gall_writer,.ub-writer')]
      .some((identity) => identity.closest(COMMENT_UNIT_SELECTOR) === node);
  }

  function findCommentOwner(writer) {
    if (!writer || !isInsideCommentRoot(writer)) return null;
    let unit = writer.closest?.(COMMENT_UNIT_SELECTOR);
    while (unit) {
      if (isCommentUnit(unit)) return unit;
      unit = unit.parentElement?.closest(COMMENT_UNIT_SELECTOR);
    }
    return writer.closest?.('.cmt_info,.reply_info,.cmt_nickbox') || writer;
  }

  function ownCommentElement(scope, selector) {
    const owner = findCommentOwner(scope);
    return [...(scope.querySelectorAll?.(selector) || [])].find((node) =>
      !owner || findCommentOwner(node) === owner) || null;
  }

  function ownCommentText(scope) {
    const owner = findCommentOwner(scope);
    if (!owner) return scope.textContent || "";
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    const text = [];
    while (walker.nextNode()) {
      if (findCommentOwner(walker.currentNode.parentElement) === owner) text.push(walker.currentNode.nodeValue);
    }
    return text.join(" ");
  }

  function hasNestedComments(owner) {
    return !!owner.querySelector?.(REPLY_THREAD_SELECTOR) ||
      [...(owner.querySelectorAll?.(COMMENT_UNIT_SELECTOR) || [])].some((node) =>
        node !== owner && isCommentUnit(node));
  }

  function collectOwnCommentSurfaces(owner) {
    const surfaces = new Set();
    const visit = (node) => {
      if (node.matches?.(REPLY_THREAD_SELECTOR)) return;
      if (node !== owner && isCommentUnit(node)) return;
      if (!hasNestedComments(node)) { surfaces.add(node); return; }
      [...node.children].forEach(visit);
    };
    if (!isCommentUnit(owner) && !hasNestedComments(owner)) surfaces.add(owner);
    else [...owner.children].forEach(visit);

    // Some native variants have author info and body as separate siblings,
    // without an enclosing comment li. Only use adjacent own body surfaces;
    // never search the whole comment root or another reply's container.
    if (!isCommentUnit(owner)) {
      let sibling = owner.nextElementSibling;
      for (let count = 0; count < 4 && sibling; count++, sibling = sibling.nextElementSibling) {
        if (sibling.matches?.(`${REPLY_THREAD_SELECTOR},.cmt_info,.reply_info,.cmt_nickbox`) || isCommentUnit(sibling)) break;
        if (sibling.matches?.(COMMENT_BODY_SELECTOR)) { visit(sibling); break; }
      }
    }
    return surfaces;
  }

  function clearCommentBlock(owner) {
    siblingThreads.get(owner)?.classList.remove(REPLY_HIDDEN_CLASS);
    siblingThreads.delete(owner);
    commentSurfaces.get(owner)?.forEach((surface) => surface.classList.remove(COMMENT_SURFACE_CLASS));
    commentSurfaces.delete(owner);
    owner.removeAttribute(COMMENT_SURFACES_ATTR);
    owner.classList.remove(BLOCKED_CLASS);
  }

  function nativeCommentId(raw) {
    const id = String(raw ?? "").trim().replace(/^(?:comment|reply)(?:_li)?_/, "");
    return /^[1-9]\d*$/.test(id) ? id : "";
  }

  function nativeCommentInfo(owner) {
    return owner.matches(".cmt_info,.reply_info") ? owner :
      owner.querySelector(":scope > .cmt_info,:scope > .reply_info");
  }

  function nativeRowAttr(owner, ...names) {
    const info = nativeCommentInfo(owner);
    return names.map(name => owner.getAttribute(name) || info?.getAttribute(name)).find(Boolean);
  }

  function nativeRowId(owner) {
    return nativeCommentId(nativeRowAttr(owner, "data-no", "data-comment-no") || owner.id);
  }

  // Flat native replies may refer to any earlier reply, not just the root.
  // Follow only explicit parent IDs; never hide unrelated siblings by position.
  function cascadeNativeBlockedReplies() {
    const nextHidden = new Set();
    if (activeConf?.userBlockEnabled && activeConf.userBlockReplyMode === "hide") {
      const groups = new Map();
      const seen = new Set();
      document.querySelectorAll(NATIVE_REPLY_ROWS + ",." + INHERITED_REPLY_CLASS).forEach(node => {
        if (node.closest(":is(#dcb-preview-overlay,#dcb-preview-lite),.dcbpv-panel,[data-dcb-owned='preview']")) return;
        // The site can clone an already-hidden row and reparent it before
        // the mutation batch runs. Reconcile its copied marker as well.
        if (node.classList.contains(INHERITED_REPLY_CLASS)) inheritedReplies.add(node);
        const owner = findCommentOwner(node);
        if (!owner || seen.has(owner)) return;
        const id = nativeRowId(owner);
        if (!id) return;
        seen.add(owner);
        const scope = owner.closest(".cmt_list") || owner.closest("#focus_cmt,.comment_box") || document;
        if (!groups.has(scope)) groups.set(scope, { byId: new Map(), children: new Map() });
        const { byId, children } = groups.get(scope);
        byId.set(id, byId.has(id) ? null : owner);
        const thread = owner.closest(REPLY_THREAD_SELECTOR);
        const root = nativeCommentId(thread?.getAttribute("p-no") || thread?.id.match(/^reply_list_(\d+)$/)?.[1]);
        const parentIds = new Set([
          nativeCommentId(nativeRowAttr(owner, "data-reply-no", "reply_no", "data-reply-to")),
          nativeCommentId(nativeRowAttr(owner, "data-parent-no", "data-p-no", "p-no")),
          root
        ]);
        for (const parent of parentIds) {
          if (!parent || parent === id) continue;
          if (!children.has(parent)) children.set(parent, []);
          children.get(parent).push(owner);
        }
      });
      for (const { byId, children } of groups.values()) {
        const pending = [...byId.values()].filter(row => row?.classList.contains(BLOCKED_CLASS));
        const visited = new Set(pending);
        while (pending.length) {
          for (const child of children.get(nativeRowId(pending.pop())) || []) {
            nextHidden.add(child);
            if (visited.has(child)) continue;
            visited.add(child);
            if (byId.get(nativeRowId(child)) === child) pending.push(child);
          }
        }
      }
    }
    inheritedReplies.forEach(row => {
      if (!nextHidden.has(row)) row.classList.remove(INHERITED_REPLY_CLASS);
    });
    inheritedReplies.clear();
    nextHidden.forEach(row => {
      row.classList.add(INHERITED_REPLY_CLASS);
      inheritedReplies.add(row);
    });
  }

  // A separate native reply group must name this parent. Adjacency alone
  // is ambiguous after a partial comment refresh.
  function markSiblingThread(owner) {
    const previous = siblingThreads.get(owner);
    const next = owner.nextElementSibling;
    const id = nativeRowId(owner);
    const listSelector = ".reply_list,[id^='reply_list_']";
    let thread = null;
    if (next?.matches(listSelector)) thread = next;
    else if (next?.matches(".reply_box,li.reply")) thread = next.querySelector(listSelector) || next;
    const parentNo = thread?.getAttribute("p-no") || thread?.id.match(/^reply_list_(\d+)$/)?.[1];
    if (previous && previous !== thread) previous.classList.remove(REPLY_HIDDEN_CLASS);
    if (id && id === parentNo) {
      thread.classList.add(REPLY_HIDDEN_CLASS);
      siblingThreads.set(owner, thread);
    } else {
      previous?.classList.remove(REPLY_HIDDEN_CLASS);
      siblingThreads.delete(owner);
    }
  }

  function markCommentBlocked(owner) {
    clearCommentBlock(owner);
    const hideThread = activeConf?.userBlockReplyMode === "hide" && isCommentUnit(owner);
    if (hideThread) markSiblingThread(owner);
    const needsOwnSurfaces = !hideThread && (hasNestedComments(owner) || !isCommentUnit(owner));
    if (needsOwnSurfaces) {
      owner.setAttribute(COMMENT_SURFACES_ATTR, 'true');
      const surfaces = collectOwnCommentSurfaces(owner);
      surfaces.forEach((surface) => surface.classList.add(COMMENT_SURFACE_CLASS));
      commentSurfaces.set(owner, surfaces);
    }
    // One recovery/report marker represents one author-owned comment, even
    // when several own visual surfaces must be hidden to preserve its replies.
    owner.classList.add(BLOCKED_CLASS);
    globalThis.DCBBlockStats?.report?.(owner, 'users');
  }

  function findListContainer(writer) {
    if (isInsideCommentRoot(writer)) return null;

    return writer.closest?.(
      ".gall_list tr.ub-content, .gall_list tr[data-no], .gall_list tr.gall_tr, " +
      "tr.ub-content, tr[data-no], tr.gall_tr, .gall_list li.ub-content, " +
      ".gall_list li.gall_item, li.ub-content, li.gall_item, .gall_item"
    ) || null;
  }

  function isViewWriter(writer) {
    if (isInsideCommentRoot(writer)) return false;
    if (writer.getAttribute?.("data-loc") === "view") return true;
    return !!writer.closest?.(".gallview_head, .view_head");
  }

  function findViewContainer(writer) {
    if (!isViewWriter(writer)) return null;

    // The post header owns this identity. Its surrounding view wrapper can
    // also contain comments from other authors and must remain visible.
    return writer.closest?.(".gallview_head, .view_head") || writer;
  }

  function markViewBlocked(writer) {
    const owner = findViewContainer(writer);
    if (!owner) return;
    clearCommentBlock(owner);
    const scope = writer.closest?.(".view_content_wrap,.gallview_wrap,.view_wrap,.gallview,article") || writer.ownerDocument;
    const surfaces = new Set([owner]);
    scope.querySelectorAll?.("#write_div,.write_div,.writing_view_box,.write_view,#dgn_content_de").forEach((body) => {
      if (body.closest?.(":is(#dcb-preview-overlay,#dcb-preview-lite),.dcbpv-panel,[data-dcb-owned='preview']")) return;
      if (body.closest?.(COMMENT_ROOT_SELECTOR) || body.querySelector?.(COMMENT_ROOT_SELECTOR)) return;
      surfaces.add(body);
    });
    owner.setAttribute(COMMENT_SURFACES_ATTR, 'true');
    surfaces.forEach((surface) => surface.classList.add(COMMENT_SURFACE_CLASS));
    commentSurfaces.set(owner, surfaces);
    owner.classList.add(BLOCKED_CLASS);
    globalThis.DCBBlockStats?.report?.(owner, 'users');
  }

  function markBlocked(el) {
    if (!el || el.nodeType !== 1) return;
    el.classList.add(BLOCKED_CLASS);
  }

  function getCandidateWriters(base = document) {
    const seen = new Set();
    const out = [];
    const authorSelector = ".gall_writer, .ub-writer";
    const infoSelector = ".cmt_info, .reply_info, .cmt_nickbox, .writer_info, .user_info";
    const unsafeFallbackSelector = "a, button, input, img, area, base, br, col, embed, hr, link, meta, param, source, track, wbr";

    const candidates = [];
    if (base === document || base?.nodeType === 9 || base?.nodeType === 11) {
      base.querySelectorAll?.(WRITER_SELECTOR).forEach((node) => candidates.push(node));
    } else if (base?.nodeType === 1) {
      if (base.matches?.(WRITER_SELECTOR)) candidates.push(base);
      base.querySelectorAll?.(WRITER_SELECTOR).forEach((node) => candidates.push(node));
    }

    candidates.forEach((node) => {
      // Preview author matching belongs to the preview bridge. A native full
      // scan must never resolve preview identities to the underlying page.
      if (node.closest?.(":is(#dcb-preview-overlay,#dcb-preview-lite),.dcbpv-panel,[data-dcb-owned='preview']")) return;
      const writer =
        (node.matches?.(authorSelector) ? node : null) ||
        node.closest?.(authorSelector) ||
        ownCommentElement(node, authorSelector) ||
        node.closest?.(infoSelector) ||
        (node.matches?.(unsafeFallbackSelector) ? null : node);

      if (!writer || seen.has(writer)) return;
      seen.add(writer);
      out.push(writer);
    });

    return out;
  }

  function cleanupUnblockHost(host) {
    if (!host?.classList?.contains(UNBLOCK_HOST_CLASS)) return;
    if (!host.children.length && !host.textContent?.trim()) host.remove();
  }

  function clearUnblockControls() {
    document.querySelectorAll(`.${UNBLOCK_BUTTON_CLASS}`).forEach((button) => {
      const host = button.parentElement;
      button.remove();
      cleanupUnblockHost(host);
    });
  }

  function createUnblockIcon(state = "default") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");

    const addPath = (d) => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    };

    if (state === "busy") {
      addPath("M13 8a5 5 0 1 1-1.46-3.54");
      addPath("M13 3.5v3h-3");
    } else if (state === "success") {
      addPath("M3.5 8.2 6.5 11 12.5 5");
    } else if (state === "error") {
      addPath("M8 2.25 14 13H2L8 2.25Z");
      addPath("M8 6v3.2");
      addPath("M8 11.5h.01");
    } else {
      addPath("M8 1.8 12.6 3.5v3.7c0 3-1.8 5.3-4.6 6.8-2.8-1.5-4.6-3.8-4.6-6.8V3.5L8 1.8Z");
      addPath("M5.7 5.7 10.3 10.3");
    }

    return svg;
  }

  function setUnblockButtonState(button, state = "default") {
    const safeState = ["busy", "success", "error"].includes(state) ? state : "default";
    const labels = {
      default: button.dataset.add === "true" ? {status:"차단 안 됨", action:"차단"} : { status: "차단됨", action: "해제" },
      busy: { status: "처리 중", action: "" },
      success: { status: button.dataset.add === "true" ? "차단됨" : "해제됨", action: "" },
      error: { status: "실패", action: "재시도" }
    }[safeState];

    button.dataset.state = safeState === "default" ? "" : safeState;
    button.replaceChildren();

    const icon = document.createElement("span");
    icon.className = "dcb-userblock-unblock-icon";
    icon.setAttribute("aria-hidden", "true");
    if (safeState === "default" && button.dataset.add === "true") icon.textContent = "+";
    else icon.appendChild(createUnblockIcon(safeState));

    const status = document.createElement("span");
    status.className = "dcb-userblock-unblock-status";
    status.textContent = labels.status;

    button.append(icon, status);

    if (labels.action) {
      const divider = document.createElement("span");
      divider.className = "dcb-userblock-unblock-divider";
      divider.setAttribute("aria-hidden", "true");

      const action = document.createElement("span");
      action.className = "dcb-userblock-unblock-action";
      action.textContent = labels.action;
      button.append(divider, action);
    }
  }

  function findUnblockOwner(writer) {
    const commentItem = findCommentOwner(writer);
    if (commentItem) return commentItem;

    return (
      findListContainer(writer) ||
      writer.closest?.(".gallview_head, .view_head, .writer_info, .user_info") ||
      writer.closest?.(".cmt_info, .reply_info, .cmt_nickbox") ||
      writer
    );
  }

  function unblockWriterRank(writer) {
    if (writer.matches?.(".gall_writer, .ub-writer")) return 4;
    if (writer.querySelector?.(":scope > .gall_writer, :scope > .ub-writer")) return 3;
    if (writer.closest?.(".gall_writer, .ub-writer")) return 2;
    if (writer.matches?.(".cmt_info, .reply_info, .cmt_nickbox, .writer_info, .user_info")) return 1;
    return 0;
  }

  function getCommentUnblockContext(writer, owner) {
    const ownerInfo = owner?.matches?.(".cmt_info, .reply_info") ? owner : null;
    const info =
      writer?.closest?.(".cmt_info, .reply_info") ||
      ownerInfo ||
      owner?.querySelector?.(":scope > .cmt_info, :scope > .reply_info") ||
      null;

    const nickbox =
      writer?.closest?.(".cmt_nickbox") ||
      info?.querySelector?.(":scope > .addbox > .cmt_nickbox, :scope > .cmt_nickbox") ||
      owner?.querySelector?.(".cmt_info > .addbox > .cmt_nickbox, .reply_info > .addbox > .cmt_nickbox") ||
      null;

    if (!nickbox) return null;
    if (nickbox.closest?.(UNBLOCK_FORBIDDEN_HOST_SELECTOR)) return null;

    const writerAnchor =
      (writer?.matches?.(".gall_writer, .ub-writer") && nickbox.contains(writer) ? writer : null) ||
      nickbox.querySelector?.(".gall_writer, .ub-writer") ||
      null;

    return { info, nickbox, writerAnchor };
  }

  function isCommentUnblockContext(writer, owner) {
    return !!(
      writer?.closest?.(".cmt_info, .reply_info, .cmt_nickbox") ||
      owner?.matches?.(".cmt_info, .reply_info") ||
      owner?.querySelector?.(":scope > .cmt_info, :scope > .reply_info") ||
      isInsideCommentRoot(writer)
    );
  }

  function getUnblockRenderTarget(writer, owner) {
    if (isCommentUnblockContext(writer, owner)) {
      return getCommentUnblockContext(writer, owner)?.nickbox || null;
    }

    const list = findListContainer(writer);
    const listTitle = list?.querySelector?.(":scope > td.gall_tit.ub-word") ||
      list?.querySelector?.("td.gall_tit.ub-word");
    if (listTitle) return listTitle;

    return (
      (writer.matches?.(".gall_writer, .ub-writer") ? writer : null) ||
      writer.querySelector?.(":scope > .gall_writer, :scope > .ub-writer") ||
      writer.querySelector?.(".gall_writer, .ub-writer") ||
      writer.closest?.(".gall_writer, .ub-writer") ||
      writer.closest?.(".writer_info, .user_info") ||
      writer
    );
  }

  function placeUnblockHost(target, host, commentContext = null) {
    if (!target || !host) return false;

    if (commentContext) {
      const { nickbox, writerAnchor } = commentContext;
      if (!nickbox || target !== nickbox || nickbox.closest?.(UNBLOCK_FORBIDDEN_HOST_SELECTOR)) return false;

      // Shared placement keeps sibling/nested native icon and IP nodes beside
      // the nickname. Never insert an extension slot between that identity.
      const placed = globalThis.DCBWriterLayout?.attachActionAfterIdentity?.(writerAnchor, host, nickbox);
      if (!placed) return false;

      return (
        host.parentElement === nickbox &&
        !host.closest?.(UNBLOCK_FORBIDDEN_HOST_SELECTOR)
      );
    }

    if (target.matches?.("td.gall_tit.ub-word")) {
      const titleLink = target.querySelector?.(":scope > a[view-msg]") ||
        target.querySelector?.(":scope > a[href]:not(.reply_numbox)") ||
        target.querySelector?.(":scope > a") ||
        target.querySelector?.("a[view-msg]");
      if (titleLink) {
        titleLink.insertAdjacentElement("afterend", host);
        return host.parentElement === target && host.previousElementSibling === titleLink;
      }
    }

    // 게시글/목록에서는 기존 설명형 버튼을 유지한다.
    if (target.matches?.(".gall_writer, .ub-writer")) {
      target.appendChild(host);
      return true;
    }

    const addbox = target.querySelector?.(":scope > .addbox");
    const anchor = target.querySelector?.(
      ":scope > .dcb-writer-tools, :scope > .addbox > .dcb-writer-tools, " +
      ":scope > .writer_nikcon, :scope > .nickname, :scope > .nick_name, :scope > .user_nick"
    );

    if (anchor) anchor.insertAdjacentElement("afterend", host);
    else if (addbox) addbox.appendChild(host);
    else {
      const fallback = target.matches?.("a, button") ? target.parentElement : target;
      if (!fallback || fallback.matches?.("input, img, area, base, br, col, embed, hr, link, meta, param, source, track, wbr")) {
        return false;
      }
      fallback.appendChild(host);
    }

    return true;
  }

  function ensureUnblockControlHost(writer, owner) {
    const commentContext = isCommentUnblockContext(writer, owner)
      ? getCommentUnblockContext(writer, owner)
      : null;
    const target = commentContext?.nickbox || getUnblockRenderTarget(writer, owner);
    if (!target) return null;

    let host = commentContext
      ? (
          commentContext.nickbox.querySelector?.(`:scope > .${UNBLOCK_HOST_CLASS}`) ||
          commentContext.writerAnchor?.querySelector?.(`:scope > .${UNBLOCK_HOST_CLASS}`) ||
          [...(owner?.querySelectorAll?.(`.${UNBLOCK_HOST_CLASS}`) || [])].find((node) =>
            findCommentOwner(node) === owner) ||
          null
        )
      : (owner?.querySelector?.(`.${UNBLOCK_HOST_CLASS}`) || null);

    // Migrate only our action host; native identity/reply nodes stay in place.
    if (!host) {
      host = document.createElement("span");
      host.className = UNBLOCK_HOST_CLASS;
    }

    host.dataset.dcbOwned = "userblock";
    host.dataset.layout = commentContext ? "comment-icon" : "full";

    if (!placeUnblockHost(target, host, commentContext)) {
      host.remove();
      return null;
    }

    return host;
  }

  let controlViewport;
  let visibleOwners = new WeakSet();
  function waitForCommentViewport(owner) {
    if (!owner || visibleOwners.has(owner) || typeof IntersectionObserver !== "function") return false;
    controlViewport ||= new IntersectionObserver(entries => {
      if (activeConf?.userBlockEnabled !== false) return;
      for (const entry of entries) {
        if (!entry.isIntersecting || !entry.target.isConnected) continue;
        visibleOwners.add(entry.target);
        controlViewport.unobserve(entry.target);
        applyUnblockControls(activeMatcher, entry.target, false);
      }
    }, {rootMargin:"160px"});
    controlViewport.observe(owner);
    return true;
  }

  function collectUnblockGroups(matcher, base = document) {
    const groups = new Map();

    getCandidateWriters(base).forEach((writer) => {
      const owner = findUnblockOwner(writer);
      if (isInsideCommentRoot(writer) && waitForCommentViewport(owner)) return;
      const tokens = findMatchedBlockedTokens(writer, matcher);
      if (!tokens.length && !isInsideCommentRoot(writer)) return;
      if (!owner) return;

      let group = groups.get(owner);
      if (!group) {
        group = { owner, writer, rank: unblockWriterRank(writer), tokens: new Set() };
        groups.set(owner, group);
      } else {
        const rank = unblockWriterRank(writer);
        if (rank > group.rank) {
          group.writer = writer;
          group.rank = rank;
        }
      }

      tokens.forEach((token) => group.tokens.add(token));
    });

    return [...groups.values()];
  }

  function applyUnblockControls(matcher, base = document, cleanup = true) {
    const activeButtons = new Set();

    collectUnblockGroups(matcher, base).forEach(({ owner, writer, tokens: tokenSet }) => {
      const adding = tokenSet.size === 0;
      const tokens = adding ? DCBBlockTarget.options(extractWriterTokens(writer)) : [...tokenSet];
      if (!tokens.length) return;

      const host = ensureUnblockControlHost(writer, owner);
      if (!host) return;
      host.dataset.dcbOwned = "userblock";
      let button = host.querySelector?.(`:scope > .${UNBLOCK_BUTTON_CLASS}`);

      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = UNBLOCK_BUTTON_CLASS;
        host.appendChild(button);
      }
      const signature = JSON.stringify(tokens);
      if (button.dataset.tokens !== signature || button.dataset.add !== String(adding)) {
        button.dataset.token = tokens[0];
        button.dataset.tokens = signature;
        button.dataset.add = String(adding);
        button.dataset.busy = "0";
        button.disabled = false;
        const action = adding ? "차단 안 됨 · 차단" : "차단됨 · 해제";
        button.title = action + " · " + tokens.join(", ");
        button.setAttribute("aria-label", button.title);
        setUnblockButtonState(button, "default");
      }
      activeButtons.add(button);
    });

    if (!cleanup) return;

    document.querySelectorAll(`.${UNBLOCK_BUTTON_CLASS}`).forEach((button) => {
      if (activeButtons.has(button)) return;
      const host = button.parentElement;
      button.remove();
      cleanupUnblockHost(host);
    });
    document.querySelectorAll(`.${UNBLOCK_HOST_CLASS}`).forEach(cleanupUnblockHost);
  }

  function clearWriterBlockState(writer) {
    if (!writer) return;
    const targets = new Set();

    if (isInsideCommentRoot(writer)) {
      const owner = findCommentOwner(writer);
      if (owner) clearCommentBlock(owner);
      return;
    } else {
      const listContainer = findListContainer(writer);
      const viewContainer = findViewContainer(writer);
      if (listContainer) targets.add(listContainer);
      if (viewContainer) clearCommentBlock(viewContainer);
    }

    targets.forEach((target) => target?.classList?.remove(BLOCKED_CLASS));
  }

  function applyDomBlocks(matcher, base = document, options = {}) {
    if (options.reset === true) clearDomBlocks();
    if (matcher.empty) return;

    const commentWriters = new Map();
    getCandidateWriters(base).forEach((writer) => {
      const owner = findCommentOwner(writer);
      if (owner) {
        if (!commentWriters.has(owner)) commentWriters.set(owner, []);
        commentWriters.get(owner).push(writer);
        return;
      }
      if (options.reset !== true) clearWriterBlockState(writer);
      if (!writerMatches(writer, matcher)) return;

      const listContainer = findListContainer(writer);
      if (listContainer) {
        markBlocked(listContainer);
        return;
      }

      markViewBlocked(writer);
    });
    commentWriters.forEach((writers, owner) => {
      clearCommentBlock(owner);
      if (writers.some((writer) => writerMatches(writer, matcher))) markCommentBlocked(owner);
    });
  }

  let applyGeneration = 0;
  let activeConf = null;
  let activeMatcher = buildMatcher([]);
  let debounceTimer = null;
  let incrementalTimer = null;
  let nativeReplyDirty = false;
  const pendingRoots = new Set();

  async function readConfiguration() {
    const raw = await globalThis.DCBRuntimeSettingsCache.get(DEFAULTS);
    const conf = migrate(raw);
    const critical = globalThis.DCBCriticalFilter;
    if (critical?.ready && blockedUidsCacheRevision === 0 && globalThis.DCBRuntimeSettingsCache.source === "hot") {
      await critical.ready;
      const snapshot = critical.getSnapshot?.();
      if (snapshot?.reason === "hot-ready") {
        blockedUidsCache = Array.isArray(snapshot.tokens) ? snapshot.tokens : [];
      }
    }
    try {
      conf.blockedUids = await readBlockedUids();
    } catch (_) {
      conf.blockedUids = [];
    }
    if (conf.userBlockEnabled) conf.blockedUids = conf.blockedUids.concat(globalThis.DCBRuntimeSettingsCache.galleryBlockTokens || []);
    return conf;
  }

  async function apply() {
    const generation = ++applyGeneration;
    const conf = await readConfiguration();
    if (generation !== applyGeneration) return;

    activeConf = conf;
    activeMatcher = buildMatcher(conf.blockedUids || []);
    ensureStyle().textContent = buildCss(conf);
    pendingRoots.clear();
    nativeReplyDirty = false;

    if (!conf.userBlockEnabled) {
      clearDomBlocks();
      applyUnblockControls(activeMatcher, document, true);
      return;
    }

    controlViewport?.disconnect();
    controlViewport = null;
    visibleOwners = new WeakSet();
    clearUnblockControls();
    applyDomBlocks(activeMatcher, document, { reset: true });
    cascadeNativeBlockedReplies();
  }

  function scheduleApply(delay = 80) {
    applyGeneration += 1;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      apply();
    }, delay);
  }

  function isInternalUiNode(node) {
    if (!(node instanceof Element)) return false;
    return !!node.closest?.(
      `[data-dcb-owned], .${UNBLOCK_HOST_CLASS}, .${UNBLOCK_BUTTON_CLASS}, ` +
      ".dcibx-actions, .dcibx-notice, .dcibx-overlay, #dcb-area-picker-overlay, #dcb-area-picker-guide"
    );
  }

  function flushIncrementalRoots() {
    incrementalTimer = null;
    if (!activeConf || (!pendingRoots.size && !nativeReplyDirty)) return;

    const roots = Array.from(pendingRoots).filter((root) => root?.isConnected !== false);
    pendingRoots.clear();

    const minimalRoots = roots.filter((root, index) => {
      if (!(root instanceof Element)) return true;
      return !roots.some((other, otherIndex) => (
        index !== otherIndex && other instanceof Element && other.contains(root)
      ));
    });

    minimalRoots.forEach((root) => {
      if (activeConf.userBlockEnabled) {
        applyDomBlocks(activeMatcher, root, { reset: false });
      } else {
        applyUnblockControls(activeMatcher, root, false);
      }
    });
    if (nativeReplyDirty || (activeConf.userBlockReplyMode === "hide" && roots.some(root =>
      root.closest?.(COMMENT_ROOT_SELECTOR) || root.querySelector?.(NATIVE_REPLY_ROWS)))) {
      nativeReplyDirty = false;
      cascadeNativeBlockedReplies();
    }
  }

  function queueIncrementalApply(root) {
    if (!root || !activeConf || (activeConf.userBlockEnabled && activeMatcher.empty) || isInternalUiNode(root)) return;
    // Native icons can arrive as writer siblings; reconcile their local author
    // cluster so an existing action remains after the newly inserted identity.
    pendingRoots.add(root.closest?.(".cmt_nickbox") || root);
    if (incrementalTimer) return;
    incrementalTimer = setTimeout(flushIncrementalRoots, 60);
  }

  apply();

  function requestUserBlockChange(token, adding) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(adding ? { type: "dcb.userBlockAdd", token } : { type: "dcb.userBlockRemoveMany", tokens: [token] }, (res) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message || "확장 프로그램 연결 실패"));
          return;
        }
        resolve(res);
      });
    });
  }

  document.addEventListener("click", async (event) => {
    const button = event.target?.closest?.(`.${UNBLOCK_BUTTON_CLASS}`);
    if (!button) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();

    let tokens = [];
    try {
      tokens = JSON.parse(button.dataset.tokens || "[]");
    } catch (_) {
      tokens = [];
    }
    if (!tokens.length && button.dataset.token) tokens = [button.dataset.token];
    if (!tokens.length || button.dataset.busy === "1") return;

    button.dataset.busy = "1";
    button.disabled = true;
    setUnblockButtonState(button, "busy");

    try {
      const adding = button.dataset.add === "true";
      const member = adding && !tokens[0].includes(":") && !isIpLike(tokens[0]);
      const token = tokens.length === 1 || member ? tokens[0] :
        await DCBBlockTarget.choose(tokens, adding ? "차단 조건 선택" : "해제할 조건 선택");
      if (!token) {
        button.dataset.busy = "0";
        button.disabled = false;
        setUnblockButtonState(button, "default");
        return;
      }
      const res = await requestUserBlockChange(token, adding);
      if (!res?.ok) throw new Error(res?.message || "차단 해제 실패");

      if (button.isConnected) setUnblockButtonState(button, "success");
      invalidateBlockedUidsCache();
      scheduleApply(0);
    } catch (_) {
      if (button.isConnected) {
        button.dataset.busy = "0";
        button.disabled = false;
        setUnblockButtonState(button, "error");
        setTimeout(() => {
          if (button.isConnected) setUnblockButtonState(button, "default");
        }, 1600);
      }
    }
  }, true);

  function handleDomMutations(records) {
    records.forEach((record) => {
      const hideReplies = activeConf?.userBlockEnabled && activeConf.userBlockReplyMode === "hide";
      if (hideReplies && (record.target.closest?.(COMMENT_ROOT_SELECTOR) ||
          (record.type === "childList" && [...record.addedNodes, ...record.removedNodes].some(node =>
            node.nodeType === 1 && (node.matches?.(NATIVE_REPLY_ROWS + "," + REPLY_THREAD_SELECTOR) || node.querySelector?.(NATIVE_REPLY_ROWS)))))) {
        nativeReplyDirty = true;
        if (!incrementalTimer) incrementalTimer = setTimeout(flushIncrementalRoots, 60);
      }
      if (hideReplies && (record.type === "childList" || record.attributeName === "p-no")) {
        const group = record.target.closest?.("li.reply") || record.target.closest?.(".reply_box") || record.target.closest?.(".reply_list");
        const owner = group?.previousElementSibling;
        if (owner?.classList.contains(BLOCKED_CLASS)) markSiblingThread(owner);
      }
      if (record.attributeName === "p-no") return;
      if (record.type === "attributes") {
        queueIncrementalApply(record.target);
        return;
      }
      if (hideReplies) {
        const preceding = record.previousSibling;
        const owner = preceding?.nodeType === 1 ? preceding : preceding?.previousElementSibling;
        if (owner?.classList.contains(BLOCKED_CLASS)) markSiblingThread(owner);
        for (const node of record.removedNodes) {
          if (siblingThreads.has(node)) clearCommentBlock(node);
        }
      }
      if (controlViewport) for (const node of record.removedNodes) {
        if (node.nodeType !== 1 || node.isConnected || node.hasAttribute("data-dcb-owned")) continue;
        controlViewport.unobserve(node);
        node.querySelectorAll(COMMENT_UNIT_SELECTOR).forEach(item => controlViewport.unobserve(item));
      }
      // Native may attach a nested reply thread after its parent was hidden.
      // Recompute only that blocked owner's own surfaces, releasing the new
      // thread without moving/recreating any native comment nodes.
      const blockedOwner = record.target?.closest?.(`.${BLOCKED_CLASS}`);
      if (activeConf?.userBlockEnabled && blockedOwner && isInsideCommentRoot(blockedOwner) && !isInternalUiNode(record.target)) {
        markCommentBlocked(blockedOwner);
      }
      record.addedNodes.forEach((node) => {
        if (node.nodeType === 1 || node.nodeType === 11) queueIncrementalApply(node);
      });
    });
  }

  globalThis.DCBDomMutationBus?.subscribe(
    "cleaner-userblock",
    handleDomMutations,
    {
      types: ["childList", "attributes"],
      attributes: ["data-uid", "data-full-uid", "data-ip", "data-nick", "data-memo-uid", "data-memo-ip", "title", "href", "p-no", "data-no", "data-comment-no", "data-parent-no", "data-p-no", "data-reply-no", "reply_no", "data-reply-to"]
    }
  );

  (globalThis.DCBRuntimeSettingsCache?.onChanged || chrome.storage.onChanged).addListener((changes, area) => {
    if (area === "local" && globalThis.DCBUserBlockStore?.isRelevantChange?.(changes)) {
      invalidateBlockedUidsCache();
      scheduleApply(0);
      return;
    }

    if (area === "sync") {
      if (changes.galleryBlockTokens || changes.userBlockEnabled || changes.userBlockReplyMode || changes.includeGray || changes.hideDCGray || changes.blockedUids) {
        if (changes.blockedUids) invalidateBlockedUidsCache();
        scheduleApply(0);
      }
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "dcb.userBlockApply") {
      scheduleApply(0);
    }
  });
})();
