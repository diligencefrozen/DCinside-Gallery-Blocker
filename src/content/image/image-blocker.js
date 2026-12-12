(() => {
  "use strict";

  const UI = "dcibx";
  const CONFIG_KEY = "dcbImageBlockConfig";
  const RECORD_KEY = "dcbImageBlockRecords";
  const BASE_CONFIG = Object.freeze({
    enabled: false,
    hideMemberImages: true,
    hideGuestImages: true,
    toolbar: false,
    blurAnonymous: false,
    blurSemi: false,
    blurNew: false,
    blurFixed: false,
    blurManager: false,
    normalPost: false,
    recommendedPost: false,
    skipSmall: false,
    minWidth: 160,
    minHeight: 160,
    tallImage: false,
    maxHeight: 1200,
    shortcuts: false,
    hideBlockedNotice: false
  });

  let config = { ...BASE_CONFIG };
  let records = {};
  const blockedUrls = new Map();
  let legacyQuickKeys = false;
  let authorIdentity = { uid: "", ip: "", nick: "", member: false };
  let authorSignature = "";
  let ready = false;
  let observer = null;
  let unsubscribeDomBus = null;
  let pulse = null;
  let settingsRefreshQueued = false;
  let resetAuthorPeekQueued = false;
  let storeLoadRevision = 0;
  let storeLoadPromise = null;
  let renderRevision = 0;

  const fileCache = new WeakMap();
  const actionState = new WeakMap();
  const $ = (selector, base = document) => base.querySelector(selector);
  const $$ = (selector, base = document) => Array.from(base.querySelectorAll(selector));
  const cleanText = (value) => String(value ?? "").trim();

  const oneClickConfig = (value = {}) => {
    const enabled = value?.enabled === true;
    return {
      ...BASE_CONFIG,
      ...(value && typeof value === "object" ? value : {}),
      enabled,
      hideMemberImages: true,
      hideGuestImages: true,
      toolbar: enabled,
      // 레거시 작성자 유형 전체 블러는 더 이상 사용하지 않는다.
      // 필드는 이전 설정/백업 호환을 위해 남겨 둔다.
      blurAnonymous: false,
      blurSemi: false,
      blurNew: false,
      blurFixed: false,
      blurManager: false,
      normalPost: enabled,
      recommendedPost: enabled,
      skipSmall: false,
      tallImage: false,
      shortcuts: false,
      hideBlockedNotice: false,
      minWidth: BASE_CONFIG.minWidth,
      minHeight: BASE_CONFIG.minHeight,
      maxHeight: BASE_CONFIG.maxHeight
    };
  };

  const asRecordMap = (value) => {
    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch (_) {
        return {};
      }
    }
    return value && typeof value === "object" ? value : {};
  };

  const storeLocal = (key, value) => chrome.storage.local.set({ [key]: value });

  function normalizeNick(value) {
    return cleanText(value)
      .normalize("NFKC")
      .replace(/\s+/g, " ")
      .replace(/\((?:\d{1,3}\.){1,3}\d{0,3}\)\s*$/g, "")
      .trim()
      .slice(0, 80);
  }

  function normalizeIpPrefix(value) {
    const match = cleanText(value)
      .replace(/^ip\s*[:=]\s*/i, "")
      .replace(/^\(|\)$/g, "")
      .match(/\b(\d{1,3}\.\d{1,3})(?:\.\d{1,3}){0,2}\b/);
    if (!match) return "";
    const parts = match[0].split(".").map((part) => Number.parseInt(part, 10));
    if (parts.length < 2 || parts.some((part) => !Number.isFinite(part) || part < 0 || part > 255)) return "";
    return `${parts[0]}.${parts[1]}`;
  }

  function loadStore() {
    const revision = ++storeLoadRevision;
    const job = Promise.all([
      globalThis.DCBRuntimeSettingsCache.get({ [CONFIG_KEY]: null }),
      chrome.storage.local.get({ [CONFIG_KEY]: null, [RECORD_KEY]: {} })
    ]).then(([syncData, localData]) => {
      // An older startup/manager read must not restore a pre-commit snapshot.
      // Its caller waits for the newest read instead.
      if (revision !== storeLoadRevision) return storeLoadPromise;
      config = oneClickConfig(syncData[CONFIG_KEY] || localData[CONFIG_KEY] || BASE_CONFIG);
      records = asRecordMap(localData[RECORD_KEY]);
      indexBlockedUrls();
      renderRevision += 1;
      ready = true;
    });
    storeLoadPromise = job;
    return job;
  }

  function installStyle() {
    if ($(`#${UI}-style`)) return;
    const style = document.createElement("style");
    style.id = `${UI}-style`;
    style.textContent = `
      .${UI}-frame{position:relative;display:inline-block;max-width:100%;vertical-align:top;isolation:isolate}
      .${UI}-frame img,.${UI}-frame video,.${UI}-frame iframe{max-width:100%}
      .${UI}-actions{position:absolute;right:10px;top:10px;z-index:2147483000;display:flex;gap:6px;padding:5px;border:1px solid rgba(255,255,255,.14);border-radius:999px;background:rgba(8,13,23,.72);box-shadow:0 12px 30px rgba(0,0,0,.22);backdrop-filter:blur(14px);opacity:.88;transition:opacity .16s ease,transform .16s ease;transform:translateY(-2px)}
      .${UI}-frame:hover .${UI}-actions,.${UI}-actions:focus-within{opacity:1;transform:translateY(0)}
      .${UI}-actions button,.${UI}-modal button,.${UI}-notice button{appearance:none;border:0;border-radius:999px;background:#f8fafc;color:#111827;font:850 11px/1 system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;letter-spacing:-.01em;min-height:30px;padding:0 12px;cursor:pointer;box-shadow:0 5px 16px rgba(0,0,0,.22);transition:filter .15s ease,transform .15s ease,box-shadow .15s ease}
      .${UI}-actions button{background:#ff4d6d;color:#fff}
      .${UI}-notice{display:flex;align-items:center;gap:10px;cursor:pointer;margin:12px 0;padding:12px 13px;border:1px solid rgba(148,163,184,.26);border-radius:16px;background:#0f172a;color:#dbeafe;font:750 12px/1.4 system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
      .${UI}-notice strong{display:block;color:#fff;font-size:13px;margin-bottom:2px}
      .${UI}-notice button{margin-left:0;white-space:nowrap}
      .${UI}-notice>span+button{margin-left:auto}
      .${UI}-notice button[data-act='peek']{background:#67e8f9;color:#083344;border:1px solid #a5f3fc;box-shadow:0 0 0 2px rgba(103,232,249,.16),0 8px 20px rgba(6,182,212,.26)}
      .${UI}-notice button[data-act='unblock']{background:#fb7185;color:#fff;border:1px solid #fda4af;box-shadow:0 0 0 2px rgba(251,113,133,.14),0 8px 20px rgba(225,29,72,.24)}
      .${UI}-notice button:hover{filter:brightness(1.1);transform:translateY(-1px)}
      .${UI}-author-notice{min-height:52px;border-style:dashed;background:linear-gradient(135deg,#0f172a,#111827)}
      .${UI}-author-notice span span{display:block;color:#a5b4c7;font-size:11px;font-weight:650}
      .${UI}-overlay{position:fixed;inset:0;z-index:2147483400;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(2,6,23,.62);backdrop-filter:blur(10px)}
      .${UI}-modal{width:min(780px,calc(100vw - 32px));max-height:min(720px,calc(100vh - 32px));display:flex;flex-direction:column;overflow:hidden;border:1px solid rgba(255,255,255,.12);border-radius:24px;background:#0b1120;color:#e5edf8;box-shadow:0 30px 90px rgba(0,0,0,.4);font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
      .${UI}-top{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:18px 20px;border-bottom:1px solid rgba(148,163,184,.16)}
      .${UI}-top small{display:block;color:#94a3b8;font-weight:850;font-size:11px;text-transform:uppercase;letter-spacing:.12em}
      .${UI}-top strong{display:block;color:#fff;font-size:18px;letter-spacing:-.03em;margin-top:3px}
      .${UI}-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px;padding:16px;overflow:auto;list-style:none;margin:0}
      .${UI}-card{min-width:0;border:1px solid rgba(148,163,184,.14);border-radius:18px;background:#111827;overflow:hidden}
      .${UI}-preview{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;background:#1f2937}
      .${UI}-fallback{display:grid;place-items:center;color:#64748b;font-weight:900}
      .${UI}-info{display:flex;flex-direction:column;gap:8px;padding:10px}
      .${UI}-info span{color:#9ca3af;font-size:11px;word-break:break-all}
      .${UI}-info strong{color:#e5edf8;font-size:12px;line-height:1.3}
      .${UI}-info button{width:100%;min-height:30px;background:#ff4d6d;color:#fff}
      .${UI}-empty{padding:42px 20px;text-align:center;color:#94a3b8;font-weight:750}
      :is(#dcb-preview-overlay,#dcb-preview-lite) .dcbpv-article .${UI}-frame{display:block;width:max-content;max-width:100%;margin:10px auto}
      :is(#dcb-preview-overlay,#dcb-preview-lite) .dcbpv-article .${UI}-frame>img,:is(#dcb-preview-overlay,#dcb-preview-lite) .dcbpv-article .${UI}-frame>video,:is(#dcb-preview-overlay,#dcb-preview-lite) .dcbpv-article .${UI}-frame>iframe{margin:0!important}
      :is(#dcb-preview-overlay,#dcb-preview-lite) .dcbpv-article>.${UI}-notice{margin:10px 0}
    `;
    const host = document.head || document.documentElement;
    if (!host) {
      document.addEventListener("DOMContentLoaded", installStyle, { once: true });
      return;
    }
    host.appendChild(style);
  }

  function escapeHtml(value) {
    return cleanText(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
  }

  function previewRootFor(subject) {
    if (!subject || subject === document) return null;
    const node = subject.nodeType === 1 ? subject : subject.parentElement;
    return node?.closest?.(":is(#dcb-preview-overlay,#dcb-preview-lite)") || null;
  }

  function authorBox(subject = null) {
    const previewRoot = previewRootFor(subject);
    if (previewRoot) {
      return $(
        ".dcbpv-author-name .gall_writer,.dcbpv-author-name .ub-writer," +
        ".dcbpv-writer .gall_writer,.dcbpv-writer .ub-writer",
        previewRoot
      );
    }
    return $(
      ".gall_writer[data-loc='view']," +
      ".gallview_head .gall_writer,.view_head .gall_writer," +
      ".view_content_wrap .gall_writer,.gall_writer"
    );
  }

  function dataValue(scope, names) {
    for (const name of names) {
      const own = cleanText(scope?.getAttribute?.(name));
      if (own) return own;
      const child = scope?.querySelector?.(`[${name}]`);
      const nested = cleanText(child?.getAttribute?.(name));
      if (nested) return nested;
    }
    return "";
  }

  function uidFromGallog(scope) {
    if (!scope) return "";
    const refs = [scope, ...$$("[href*='gallog.dcinside.com'],[onclick*='gallog.dcinside.com']", scope)];
    for (const ref of refs) {
      const text = [ref.getAttribute?.("href"), ref.getAttribute?.("onclick")].filter(Boolean).join(" ");
      const match = text.match(/gallog\.dcinside\.com\/?([A-Za-z0-9._-]{2,64})/i);
      if (match) return match[1];
      const query = text.match(/[?&](?:id|user_id|userid|uid)=([A-Za-z0-9._-]{2,64})/i);
      if (query) return query[1];
    }
    return "";
  }

  function hasGallogMarker(scope) {
    if (!scope) return false;
    if (uidFromGallog(scope)) return true;
    if (scope.matches?.(".writer_nikcon,.dcb-uid-badge")) return true;
    return !!scope.querySelector?.(
      ".writer_nikcon,.dcb-uid-badge,[href*='gallog'],[onclick*='gallog']"
    );
  }

  function detectAuthorIdentity(subject = null) {
    const box = authorBox(subject);
    if (!box) return { uid: "", ip: "", nick: "", member: false };

    const member = hasGallogMarker(box);

    const rawUid =
      dataValue(box, ["data-full-uid", "data-uid", "data-memo-uid", "data-user-id", "data-userid", "data-user_id"]) ||
      cleanText($(".dcb-uid-badge", box)?.getAttribute?.("data-full-uid")) ||
      uidFromGallog(box);
    const uid = member && /^[A-Za-z0-9._-]{2,64}$/.test(rawUid) && !/^\d{1,3}(?:\.\d{1,3}){1,3}$/.test(rawUid)
      ? rawUid
      : "";

    const rawIp =
      dataValue(box, ["data-ip", "data-memo-ip"]) ||
      cleanText($(".ip,.writer_ip,.refresherUserData.ip", box)?.textContent);
    const ip = normalizeIpPrefix(rawIp);

    const nickEl = $(".nickname,.nick_name,.user_nick", box);
    const nick = normalizeNick(
      dataValue(box, ["data-nick"]) ||
      nickEl?.getAttribute?.("title") ||
      nickEl?.textContent ||
      ""
    );

    return { uid, ip, nick, member };
  }

  function refreshAuthorIdentity() {
    const next = detectAuthorIdentity();
    const signature = `${next.member ? "member" : "other"}|${next.uid.toLowerCase()}|${next.ip}|${next.nick.toLowerCase()}`;
    const changed = signature !== authorSignature;
    authorIdentity = next;
    authorSignature = signature;
    return changed;
  }

  function shouldHideAuthorImages(identity = authorIdentity) {
    if (identity?.member) return config.hideMemberImages !== false;
    if (identity?.ip) return config.hideGuestImages !== false;
    // 작성자 식별 정보가 없는 익명 모드도 이미지 차단 대상이다.
    return true;
  }

  function recommendedPage(subject = null) {
    // 목록 위에 열린 미리보기는 별도의 게시글이므로 목록의 추천 아이콘을
    // 판정 근거로 사용하지 않는다. 간단 모드에서는 일반/추천 모두 활성화된다.
    if (previewRootFor(subject)) return false;
    const params = new URLSearchParams(location.search);
    if (params.get("exception_mode") === "recommend") return true;
    return !!$(".gallview_head .icon_recomimg,.view_head .icon_recomimg,.titlebox .icon_recomimg");
  }

  function postAllowed(subject = null) {
    if (!config.enabled) return false;
    if (recommendedPage(subject) ? !config.recommendedPost : !config.normalPost) return false;
    return true;
  }

  function gatherMedia(base) {
    if (!base) return [];
    const selector = [
      ".writing_view_box img", ".writing_view_box video", ".writing_view_box iframe",
      ".write_div img", ".write_div video", ".write_div iframe",
      ":is(#dcb-preview-overlay,#dcb-preview-lite) .dcbpv-article img",
      ":is(#dcb-preview-overlay,#dcb-preview-lite) .dcbpv-article video",
      ":is(#dcb-preview-overlay,#dcb-preview-lite) .dcbpv-article iframe"
    ].join(",");
    if (base.nodeType === 9 || base.nodeType === 11) return $$(selector, base);
    if (base.nodeType !== 1) return [];
    const self = base.matches?.(selector) ? [base] : [];
    return self.concat($$(selector, base));
  }

  function dccon(el) {
    if (!el || el.nodeType !== 1) return false;
    const src = el.currentSrc || el.src || el.getAttribute("data-src") || "";
    if (el.matches?.(".written_dccon,.dccon,.dccon_img")) return true;
    if (/\/dccon\.php(?:\?|$)/i.test(src)) return true;
    return !!el.closest?.(".comment_dccon,.coment_dccon_img,.dccon_over_box,.dccon_area,.dccon_layer,[reqpath='/dccon']");
  }

  function clearDccon(el) {
    const frame = el.closest?.(`.${UI}-frame`);
    if (!frame) return;
    frame.classList.remove(`${UI}-frame`, `${UI}-blur`);
    frame.style.display = "";
    $(`:scope > .${UI}-actions`, frame)?.remove();
    dropNotice(frame);
    delete frame.dataset.ibxKey;
    delete frame.dataset.ibxClick;
    delete frame.dataset.ibxPeek;
    delete frame.dataset.ibxAuthorPeek;
  }

  function isYouTubeFrame(el) {
    if (el?.tagName !== "IFRAME") return false;
    const hosts = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com", "youtu.be"];
    for (const name of ["src", "data-src", "data-original", "data-original-src", "data-original-url", "data-lazy", "data-lazy-src", "data-url", "data-embed-src", "data-video-url"]) {
      try {
        const raw = el.getAttribute(name);
        if (!raw) continue;
        const url = new URL(raw.trim().replace(/&amp;/g, "&"), location.href);
        if (/^https?:$/.test(url.protocol) && hosts.includes(url.hostname)) return true;
      } catch (_) {}
    }
    return false;
  }

  function mediaAllowed(el) {
    if (!el) return false;
    // A hosted player is not an image file or a DCInside movie. Do not wrap,
    // hash, hide or put an image-block toolbar over a YouTube iframe.
    if (isYouTubeFrame(el)) {
      clearDccon(el);
      return false;
    }
    if (dccon(el) || el.closest("#spoiler_warning,.spoiler_inner,#spoiler .spoiler-inner,.dcbpv-article .spoiler-inner")) {
      clearDccon(el);
      return false;
    }
    if (el.closest(`.${UI}-actions,.${UI}-overlay,.blocked-image-placeholder,.recommend_box,.btn_recommend_box,.vote_area,button`)) return false;
    if (el.tagName === "IFRAME" && !/movie|video|player|dcinside/i.test(el.src || "")) return false;
    return true;
  }

  function mediaUrl(el) {
    const src = el.currentSrc || el.getAttribute("src") || el.getAttribute("data-src") || el.querySelector?.("source")?.src || "";
    if (!src) return "";
    const lazy = el.getAttribute("data-src");
    if (lazy && blockedUrls.has(lazy) && /^data:image\//.test(src)) return lazy;
    try {
      return new URL(src, location.href).href;
    } catch (_) {
      return cleanText(src);
    }
  }

  function base64Bytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function bytesToUrl(bytes, mime) {
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    return `data:${mime || "application/octet-stream"};base64,${btoa(binary)}`;
  }

  async function digestBytes(bytes) {
    const buffer = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(buffer)).map((n) => n.toString(16).padStart(2, "0")).join("");
  }

  const digestText = (value) => digestBytes(new TextEncoder().encode(value));

  function readBytes(url) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage({ type: "dcb.imageBytes", url }, (response) => {
        if (chrome.runtime.lastError || !response?.success || !response.data) {
          resolve(null);
          return;
        }
        resolve(response);
      });
    });
  }

  function fileType(mime, url) {
    const subtype = cleanText(mime).split("/")[1]?.split(";")[0];
    if (subtype) return subtype === "jpeg" ? "jpg" : subtype;
    try {
      const tail = new URL(url).pathname.split(".").pop();
      return tail && tail.length <= 5 ? tail : "bin";
    } catch (_) {
      return "bin";
    }
  }

  function preview(bytes, mime) {
    return new Promise((resolve) => {
      if (!bytes || !mime || (!mime.startsWith("image/") && !mime.startsWith("video/"))) {
        resolve(null);
        return;
      }
      const objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
      const media = mime.startsWith("video/") ? document.createElement("video") : new Image();
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        try {
          const width = media.videoWidth || media.naturalWidth || media.width || 0;
          const height = media.videoHeight || media.naturalHeight || media.height || 0;
          if (!width || !height) throw new Error("empty");
          const max = 96;
          const scale = Math.min(1, max / Math.max(width, height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          canvas.getContext("2d").drawImage(media, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(objectUrl);
          resolve(canvas.toDataURL("image/jpeg", 0.82));
        } catch (_) {
          URL.revokeObjectURL(objectUrl);
          resolve(null);
        }
      };
      media.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };
      if (mime.startsWith("video/")) {
        media.muted = true;
        media.preload = "metadata";
        media.onloadeddata = () => {
          try { media.currentTime = Math.min(0.5, media.duration || 0.5); } catch (_) { finish(); }
        };
        media.onseeked = finish;
        setTimeout(finish, 1200);
      } else {
        media.onload = finish;
      }
      media.src = objectUrl;
    });
  }

  async function inspect(el, src) {
    const cached = fileCache.get(el);
    if (cached?.src === src) return cached.promise;
    const promise = (async () => {
      let bytes = null;
      let mime = "";
      if (/^https?:/i.test(src)) {
        const payload = await readBytes(src);
        if (payload) {
          bytes = base64Bytes(payload.data);
          mime = payload.contentType || "application/octet-stream";
        }
      }
      if (!bytes) {
        const quick = await digestText(src);
        return { key: `quick:${quick}`, src, mime: "", ext: "bin", dataUrl: "", thumb: "" };
      }
      const hash = await digestBytes(bytes);
      const thumb = await preview(bytes, mime);
      return { key: `file:${hash}`, src, mime, ext: fileType(mime, src), dataUrl: bytesToUrl(bytes, mime), thumb: thumb || "" };
    })();
    fileCache.set(el, { src, promise });
    return promise;
  }

  function frameFor(el) {
    const current = el.closest(`.${UI}-frame`);
    if (current) return current;
    const wrapper = el.closest(".imgwrap");
    if (wrapper) {
      wrapper.classList.add(`${UI}-frame`);
      return wrapper;
    }
    const frame = document.createElement("span");
    frame.className = `${UI}-frame`;
    frame.dataset.dcbImageWrapper = "1";
    el.parentNode.insertBefore(frame, el);
    frame.appendChild(el);
    return frame;
  }

  function dropNotice(frame) {
    const previous = frame.previousElementSibling;
    if (previous?.classList?.contains(`${UI}-notice`)) previous.remove();
  }

  function resetFrame(frame) {
    frame.classList.remove(`${UI}-blur`);
    frame.style.display = "";
    $(`:scope > .${UI}-actions`, frame)?.remove();
    dropNotice(frame);
    delete frame.dataset.ibxAuthorPeek;
  }

  function authorLabel(identity) {
    if (identity.uid) return `UID ${identity.uid}`;
    if (identity.member) return "갤로그 회원";
    if (identity.ip) return `IP ${identity.ip}`;
    return "익명 모드";
  }

  let peekPost = "";
  const previewPeeks = new Set();
  function revealOnce(frame, el) {
    const src = mediaUrl(el);
    frame.dataset.ibxSource = src;
    frame.dataset.ibxAuthorPeek = frame.dataset.ibxPeek = "1";
    const overlay = el.closest(":is(#dcb-preview-overlay,#dcb-preview-lite)");
    if (overlay) {
      if (peekPost !== overlay.dataset.dcbpvUrl) previewPeeks.clear();
      peekPost = overlay.dataset.dcbpvUrl;
      previewPeeks.add(src);
    }
    frame.style.display = "";
    if (el.tagName === "IMG") el.loading = "eager";
  }

  function revealAuthorNotice(frame, el, identity) {
    frame.style.display = "none";
    const previous = frame.previousElementSibling;
    if (previous?.classList.contains(`${UI}-author-notice`) && previous.dataset.author === authorLabel(identity)) return;
    dropNotice(frame);
    if (frame.dataset.ibxAuthorPeek === "1") return;

    const box = document.createElement("div");
    box.className = `${UI}-notice ${UI}-author-notice`;
    box.dataset.author = authorLabel(identity);
    const authorType = identity.member ? "회원" : identity.ip ? "비회원" : "익명";
    box.innerHTML = `<span><strong>${authorType} 작성자의 이미지를 숨겼어요</strong><span>${escapeHtml(authorLabel(identity))} · 계정 활동량과 무관하게 적용됩니다</span></span><button type="button" data-act="peek">이미지 보기</button>`;

    const reveal = (event) => {
      event?.preventDefault?.();
      event?.stopPropagation?.();
      revealOnce(frame, el);
      box.remove();
      frame.style.display = "";
      void prepare(el);
    };

    box.addEventListener("click", reveal, true);
    $("[data-act='peek']", box).onclick = reveal;
    frame.parentNode?.insertBefore(box, frame);
  }

  const titleFor = (item) => typeof item === "string" ? item || "직접 차단한 이미지" : item?.memo || "직접 차단한 이미지";
  const thumbFor = (item) => item && typeof item === "object" ? item.thumbnail || item.thumb || "" : "";

  function familyKey(key, item = records[key]) {
    if (item && typeof item === "object") {
      if (item.fileKey) return `file:${item.fileKey}`;
      const thumb = item.thumbnail || item.thumb || "";
      if (thumb.startsWith("data:image/")) return `thumb:${thumb.slice(0, 220)}`;
      if (item.quickKey) return `quick:${item.quickKey}`;
      if (item.originalSrc) {
        try {
          const url = new URL(item.originalSrc, location.href);
          return `src:${url.origin}${url.pathname}`;
        } catch (_) {
          return `src:${item.originalSrc}`;
        }
      }
    }
    return key;
  }

  function relatedKeys(key) {
    const group = familyKey(key, records[key]);
    return Object.entries(records).filter(([entryKey, entry]) => entryKey === key || familyKey(entryKey, entry) === group).map(([entryKey]) => entryKey);
  }

  function indexBlockedUrls() {
    blockedUrls.clear();
    legacyQuickKeys = false;
    for (const [key, item] of Object.entries(records)) {
      if (item?.originalSrc) blockedUrls.set(item.originalSrc, records[item.quickKey] ? item.quickKey : key);
      else if (key.startsWith("quick:")) legacyQuickKeys = true;
    }
    // Exact URL selectors cover parsed and newly inserted images while the
    // shared DOM bus is waiting for its next frame. Native warning icons and
    // an explicitly revealed image keep the site's normal display.
    const styleId = UI + "-saved-urls";
    let style = document.getElementById(styleId);
    if (!config.enabled || !blockedUrls.size) { style?.remove(); return; }
    const urls = new Set();
    for (const source of blockedUrls.keys()) {
      try {
        const url = new URL(source);
        if (!/^https?:$/.test(url.protocol)) continue;
        urls.add(url.href);
        if (url.origin === location.origin) urls.add(url.pathname + url.search + url.hash);
      } catch {}
    }
    const selectors = [...urls].flatMap(url => {
      const value = CSS.escape(url);
      return [`[src="${value}"]:not([srcset])`, `[data-src="${value}"]:is(:not([src]),[src=""],[src^="data:image/"])`];
    });
    if (!selectors.length) { style?.remove(); return; }
    style ||= document.createElement("style");
    style.id = styleId;
    style.textContent = `:is(.write_div,.writing_view_box,.dcbpv-article) img:is(${selectors.join(",")}):not(.written_dccon,.dccon,.dccon_img):not(:is(#spoiler_warning,.spoiler_inner,.spoiler-inner,.comment_dccon,.coment_dccon_img,.dccon_over_box,.dccon_area,.dccon_layer,[reqpath='/dccon'],button,.blocked-image-placeholder,.recommend_box,.btn_recommend_box,.vote_area,[data-ibx-peek="1"]) img):not([src*="/dccon.php"]){visibility:hidden!important}`;
    if (!style.isConnected) (document.head || document.documentElement)?.append(style);
  }

  function deleteFamily(key) {
    relatedKeys(key).forEach((entryKey) => delete records[entryKey]);
    indexBlockedUrls();
  }

  function writeAliases(quickKey, info, item) {
    const fileKey = info.key?.startsWith("file:") ? info.key : item.fileKey || "";
    const next = {
      ...item,
      memo: item.memo || "직접 차단한 이미지",
      thumbnail: info.thumb || item.thumbnail || "",
      originalSrc: info.src || item.originalSrc || "",
      blockedAt: item.blockedAt || new Date().toISOString(),
      type: info.mime || item.type || "",
      fileKey,
      quickKey
    };
    records[quickKey] = next;
    if (info.key && info.key !== quickKey) records[info.key] = next;
    indexBlockedUrls();
    return next;
  }

  function revealNotice(frame, key) {
    frame.style.display = "none";
    if (frame.previousElementSibling?.dataset.ibxRecordKey === key) return;
    dropNotice(frame);
    if (frame.dataset.ibxPeek === "1") return;
    const box = document.createElement("div");
    box.className = `${UI}-notice`;
    box.dataset.ibxRecordKey = key;
    // 숨긴 이미지가 알림 안의 축소판으로 다시 노출되지 않도록 텍스트와 동작만 표시한다.
    box.innerHTML = `<span><strong>이미지를 가렸어요</strong><span>필요하면 이미지만 보거나 차단을 해제할 수 있어요</span></span><button type="button" data-act="peek">이미지 보기</button><button type="button" data-act="unblock">차단 해제</button>`;
    const reveal = () => {
      const media = frame.querySelector("img,video,iframe");
      if (media) revealOnce(frame,media);
      box.remove();
      frame.style.display = "";
      frame.classList.remove(`${UI}-blur`);
    };
    box.addEventListener("click", (event) => {
      if (event.target.closest("[data-act='unblock']")) return;
      event.preventDefault();
      event.stopPropagation();
      reveal();
    }, true);
    $("[data-act='peek']", box).onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      reveal();
    };
    $("[data-act='unblock']", box).onclick = async (event) => {
      event.preventDefault();
      event.stopPropagation();
      deleteFamily(key);
      await storeLocal(RECORD_KEY, records);
      delete frame.dataset.ibxPeek;
      box.remove();
      frame.style.display = "";
      scan(frame);
    };
    frame.parentNode.insertBefore(box, frame);
  }

  function makeRecord(el, info, quickKey = info.key) {
    return {
      memo: "직접 차단한 이미지",
      thumbnail: info.thumb || (el.tagName === "IMG" ? info.src : ""),
      originalSrc: info.src,
      blockedAt: new Date().toISOString(),
      type: info.mime || "",
      fileKey: info.key?.startsWith("file:") ? info.key : "",
      quickKey
    };
  }

  globalThis.DCBPreviewImageAllowed = el => {
    if (!ready || !config.enabled) return ready;
    const frame = el.closest('.dcibx-frame');
    return frame?.dataset.ibxPeek === '1' && frame.dataset.ibxSource === mediaUrl(el);
  };

  // Only the controls registered for this exact media node can be used by the viewer.
  globalThis.DCBPreviewImageAction = el => {
    const actions = el.closest('.dcibx-frame')?.querySelector(':scope > .dcibx-actions');
    const state = actionState.get(actions);
    if (!config.enabled || state?.el !== el || state.info.src !== mediaUrl(el)) return null;
    return actions.querySelector('button');
  };

  function drawActions(frame, el, info) {
    let actions = $(`:scope > .${UI}-actions`, frame);
    if (!config.enabled) {
      actions?.remove();
      return;
    }

    if (!actions) {
      actions = document.createElement("div");
      actions.className = `${UI}-actions`;
      actions.dataset.dcbOwned = "image-blocker";

      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "차단";
      button.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();

        const state = actionState.get(actions);
        if (!state?.el || !state?.info) return;

        const { el: currentEl, info: currentInfo, frame: currentFrame } = state;
        const quickKey = currentInfo.key || `quick:${await digestText(currentInfo.src)}`;
        if (!config.enabled || !currentFrame.isConnected || mediaUrl(currentEl) !== currentInfo.src) return;
        const item = writeAliases(quickKey, currentInfo, makeRecord(currentEl, currentInfo, quickKey));
        previewPeeks.delete(currentInfo.src);
        delete currentFrame.dataset.ibxPeek;
        revealNotice(currentFrame, quickKey);
        void storeLocal(RECORD_KEY, records);

        inspect(currentEl, currentInfo.src).then((full) => {
          if (!full?.key || full.key === quickKey) return;
          writeAliases(quickKey, full, { ...item, ...makeRecord(currentEl, full, quickKey), blockedAt: item.blockedAt });
          if (currentFrame.isConnected) currentFrame.dataset.ibxKey = full.key;
          void storeLocal(RECORD_KEY, records);
        }).catch(() => {});
      });

      actions.appendChild(button);
      frame.appendChild(actions);
    }

    actionState.set(actions, { frame, el, info });
  }

  async function prepare(el, identity) {
    if (!ready || !mediaAllowed(el)) return;
    const src = mediaUrl(el);
    if (!src) return;
    if (!config.enabled) {
      const frame = el.closest(`.${UI}-frame`);
      if (frame) resetFrame(frame);
      return;
    }

    const revision = renderRevision;
    const frame = frameFor(el);
    if (frame.dataset.ibxSource !== src) {
      delete frame.dataset.ibxPeek;
      delete frame.dataset.ibxAuthorPeek;
      frame.dataset.ibxSource = src;
    }
    const overlay = el.closest(":is(#dcb-preview-overlay,#dcb-preview-lite)");
    if (overlay && peekPost === overlay.dataset.dcbpvUrl && previewPeeks.has(src)) {
      frame.dataset.ibxAuthorPeek = frame.dataset.ibxPeek = "1";
    }
    const currentAuthor = identity || detectAuthorIdentity(el);

    if (postAllowed(el) && shouldHideAuthorImages(currentAuthor) && frame.dataset.ibxAuthorPeek !== "1") {
      const saved = blockedUrls.get(src);
      if (saved) { revealNotice(frame,saved); return; }
      revealAuthorNotice(frame, el, currentAuthor);
      return;
    }


    // Most saved records have the exact URL. Only older hash-only records
    // require an async digest when inspecting a page.
    const quickKey = blockedUrls.get(src) || (legacyQuickKeys ? `quick:${await digestText(src)}` : "");
    if (!config.enabled || revision !== renderRevision || !frame.isConnected || mediaUrl(el) !== src) return;
    const quickInfo = { key: quickKey, src, mime: "", ext: "bin", dataUrl: "", thumb: el.tagName === "IMG" ? src : "" };
    if (records[quickKey] && frame.dataset.ibxPeek !== "1") {
      revealNotice(frame, quickKey);
      frame.dataset.ibxKey = quickKey;
      return;
    }

    dropNotice(frame);
    frame.style.display = "";
    frame.classList.remove(`${UI}-blur`);
    frame.dataset.ibxKey = quickKey;
    drawActions(frame, el, quickInfo);

    // 페이지를 훑는 동안 원본 파일을 다시 내려받지 않는다.
    // 파일 해시는 사용자가 '차단' 버튼을 누른 한 건에 한해 위 클릭 처리에서 만든다.
    // 자동 판정은 저장된 원본 URL의 quickKey만 사용해 DCinside 서버 추가 요청을 만들지 않는다.
  }

  function scan(base = document, checkAuthor = true) {
    if (!ready || !config.enabled) return;
    const authorChanged = checkAuthor && refreshAuthorIdentity();
    let previewAuthor;
    for (const el of gatherMedia(authorChanged ? document : base)) {
      const identity = previewRootFor(el) ? (previewAuthor ||= detectAuthorIdentity(el)) : authorIdentity;
      void prepare(el, identity);
    }
  }

  function isOwnedUiNode(node) {
    if (!(node instanceof Element)) return false;
    return !!node.closest?.(
      `.${UI}-actions,.${UI}-notice,.${UI}-overlay,[data-dcb-owned]`
    );
  }

  function watch() {
    if (!config.enabled || observer || unsubscribeDomBus) return;
    const handleChanges = (changes) => {
      if (!config.enabled) return;
      const roots = new Set();
      for (const item of changes) {
        if (item.type === "childList") {
          item.addedNodes.forEach((node) => {
            if ((node.nodeType === 1 || node.nodeType === 11) && !isOwnedUiNode(node)) roots.add(node);
          });
          continue;
        }

        if (item.type === "attributes") {
          const target = item.target;
          if (isOwnedUiNode(target)) continue;
          if (item.attributeName === "class" && target.classList?.contains(`${UI}-frame`)) continue;
          roots.add(target);
        }
      }
      if (!roots.size) return;
      if (refreshAuthorIdentity()) { scan(document); return; }
      for (const root of roots) {
        if (!root.isConnected) continue;
        let parent = root.parentNode;
        while (parent && !roots.has(parent)) parent = parent.parentNode;
        if (!parent) scan(root, false);
      }
    };

    if (globalThis.DCBDomMutationBus) {
      unsubscribeDomBus = globalThis.DCBDomMutationBus.subscribe("image-blocker", handleChanges, {
        types: ["childList", "attributes"],
        attributes: ["src", "srcset", "data-src", "data-uid", "data-full-uid", "data-ip", "data-nick", "title", "href"]
      });
      return;
    }
    observer = new MutationObserver(handleChanges);

    observer.observe(document.documentElement || document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "srcset", "data-src", "data-uid", "data-full-uid", "data-ip", "data-nick", "title", "href"]
    });
  }

  function warmup() {
    if (pulse) clearTimeout(pulse);
    pulse = setTimeout(() => {
      pulse = null;
      if (ready && config.enabled) scan(document);
    }, 1200);
  }

  function reconcileFeature() {
    if (!ready) return;
    if (config.enabled) {
      installStyle();
      watch();
      warmup();
      scan(document);
      return;
    }
    observer?.disconnect();
    observer = null;
    unsubscribeDomBus?.();
    unsubscribeDomBus = null;
    if (pulse) clearTimeout(pulse);
    pulse = null;
    // Only restore images that this feature previously decorated, rather than
    // finding every native image/author while the feature is OFF.
    $$(`.${UI}-frame`).forEach((frame) => {
      resetFrame(frame);
      frame.classList.remove(`${UI}-frame`);
      if (frame.dataset.dcbImageWrapper === "1") frame.replaceWith(...frame.childNodes);
    });
    if (!$(`.${UI}-overlay`)) $(`#${UI}-style`)?.remove();
  }

  function renderPanel(title, count, body) {
    $(`.${UI}-overlay`)?.remove();
    const overlay = document.createElement("div");
    overlay.className = `${UI}-overlay`;
    overlay.innerHTML = `<section class="${UI}-modal"><header class="${UI}-top"><span><small>이미지 차단</small><strong>${escapeHtml(title)} · ${escapeHtml(count)}</strong></span><button type="button">닫기</button></header>${body}</section>`;
    $("button", overlay).onclick = () => overlay.remove();
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) overlay.remove();
    });
    document.body.appendChild(overlay);
  }

  const empty = (message) => `<div class="${UI}-empty">${escapeHtml(message)}</div>`;

  function openList() {
    const seen = new Set();
    const entries = Object.entries(records)
      .sort((a, b) => Date.parse(b[1]?.blockedAt || 0) - Date.parse(a[1]?.blockedAt || 0))
      .filter(([key, item]) => {
        const group = familyKey(key, item);
        if (seen.has(group)) return false;
        seen.add(group);
        return true;
      });
    if (!entries.length) {
      renderPanel("이미지 차단 목록", "0개", empty("차단한 이미지가 아직 없어요. 이미지 위의 차단 버튼을 누르면 이곳에서 해제할 수 있습니다."));
      return;
    }
    const list = entries.map(([key, item]) => {
      const thumb = thumbFor(item);
      const previewHtml = thumb ? `<img class="${UI}-preview" src="${escapeHtml(thumb)}" alt="">` : `<div class="${UI}-preview ${UI}-fallback">미리보기 없음</div>`;
      const sameFile = item?.fileKey ? "같은 이미지 파일이면 URL이 달라도 자동 차단됩니다" : "URL 기준으로 차단 중입니다";
      const linked = relatedKeys(key).length;
      const linkedText = linked > 1 ? ` · 연결 ${linked}개` : "";
      return `<li class="${UI}-card" data-key="${escapeHtml(key)}">${previewHtml}<div class="${UI}-info"><strong>${escapeHtml(titleFor(item))}</strong><span>${escapeHtml(sameFile + linkedText)}</span><button type="button" data-act="unblock">이 이미지 해제</button></div></li>`;
    }).join("");
    renderPanel("이미지 차단 목록", `${entries.length}개`, `<ul class="${UI}-grid">${list}</ul>`);
    $$(`.${UI}-card [data-act='unblock']`).forEach((button) => {
      button.onclick = async () => {
        const card = button.closest(`.${UI}-card`);
        deleteFamily(card.dataset.key);
        await storeLocal(RECORD_KEY, records);
        card.remove();
        const left = $$(`.${UI}-card`).length;
        const title = $(`.${UI}-top strong`);
        if (title) title.textContent = `이미지 차단 목록 · ${left}개`;
        if (!left) $(`.${UI}-grid`)?.insertAdjacentHTML("afterend", empty("차단 목록을 비웠어요."));
        scan(document);
      };
    });
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const action = message?.action || message?.type || "";
    if (action !== "dcb.imageBlock.openList") return;
    (async () => {
      await loadStore();
      installStyle();
      openList();
      sendResponse({ ok: true, success: true });
    })().catch((error) => sendResponse({ ok: false, success: false, message: error?.message || String(error) }));
    return true;
  });

  (globalThis.DCBRuntimeSettingsCache?.onChanged || chrome.storage.onChanged).addListener((changes, area) => {
    const configChanged = (area === "sync" || area === "local") && changes[CONFIG_KEY];
    const recordsChanged = area === "local" && changes[RECORD_KEY];
    if (!configChanged && !recordsChanged) return;
    renderRevision += 1;
    resetAuthorPeekQueued ||= !!configChanged;
    if (settingsRefreshQueued) return;
    settingsRefreshQueued = true;
    // The batch wrapper replays sync/local changes together. Read their final
    // snapshot and reconcile once after that notification turn completes.
    queueMicrotask(() => {
      settingsRefreshQueued = false;
      void loadStore().then(() => {
        if (resetAuthorPeekQueued) $$(`.${UI}-frame`).forEach((frame) => delete frame.dataset.ibxAuthorPeek);
        resetAuthorPeekQueued = false;
        reconcileFeature();
      });
    });
  });

  let pendingArticle = null;
  let previewFrame = 0;
  const onPreviewClosed = event => {
    if (event.detail?.open) return;
    previewPeeks.clear();
    peekPost = "";
    cancelAnimationFrame(previewFrame);
    previewFrame = 0;
    pendingArticle = null;
  };
  document.addEventListener("dcb-preview-state", onPreviewClosed);
  document.addEventListener("dcb-preview-lite-state", onPreviewClosed);
  document.addEventListener("dcb-preview-content", event => {
    if (!config.enabled) return;
    const root = event.detail?.root;
    const post = root?.closest?.(":is(#dcb-preview-overlay,#dcb-preview-lite)")?.dataset.dcbpvUrl;
    if (post && peekPost && post !== peekPost) { previewPeeks.clear(); peekPost = ""; }
    const article = root?.closest?.(".dcbpv-article") || root?.querySelector?.(".dcbpv-article");
    if (!article) return;
    pendingArticle = article;
    if (!previewFrame) previewFrame = requestAnimationFrame(() => {
      previewFrame = 0;
      if (pendingArticle?.isConnected) scan(pendingArticle);
      pendingArticle = null;
    });
  });

  async function boot() {
    await loadStore();
    if (config.enabled && !document.documentElement) {
      await new Promise(resolve => {
        const parser = new MutationObserver(() => {
          if (!document.documentElement) return;
          parser.disconnect();
          resolve();
        });
        parser.observe(document, {childList:true});
      });
      indexBlockedUrls();
    }
    // Start observing while the parser is adding images. Waiting for
    // DOMContentLoaded lets a cached image paint before the filter starts.
    reconcileFeature();
  }

  void boot();
})();
