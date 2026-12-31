(() => {
  "use strict";
  if (globalThis.DCBMobileBoard || location.hostname !== "m.dcinside.com" ||
      !/^\/(board|mini|person)\/[a-z0-9_-]{1,80}(?:\/\d+)?\/?$/i.test(location.pathname)) return;

  const cache = DCBRuntimeSettingsCache, store = DCBUserBlockStore, matcher = DCBKeywordMatcher;
  const list = ".gall-detail-lst > li,.gall-detail-list > li";
  const article = ".thum-txtin,.view_txt,#write_div,.write_div";
  const head = ".gallview-tit-box,.gall-thum-btm,.gallview-head,.gallview_head";
  const comment = ".comment-lst > li,.comment-list > li,.comment_box li[no],.comment_box > li,.comment_box > ul > li,.cmt_list > li,.reply_list > li,li.comment-add,li.comment[no]";
  const units = [list,article,comment].join(",");
  const authors = new WeakMap(), byTarget = new WeakMap(), notices = new WeakMap(), revealed = new WeakMap();
  const defaults = Object.fromEntries([
    "userBlockEnabled","hideAnonymousEnabled","hideComment","hideImgComment","hideDccon",
    "keywordBlockEnabled","blockedKeywords","keywordBlockCategories","keywordBlockTargets",
    "keywordHideEnabled","hiddenKeywords","keywordHideCategories","keywordHideTargets","dcbImageBlockConfig"
  ].map(key => [key, DCBSettingsSchema.defaults[key]]));
  let settings, blocked = new Set(), partial = [], hard = [], soft = [], revision = 0;
  let globalTokens;
  const text = node => node?.textContent?.trim() || "";
  const pick = (root,selector) => root?.matches(selector) ? root : root?.querySelector(selector);
  const idAttrs = ["data-uid","data-user-id","data-userid","data-user_id","data-info"];
  function identity(writer) {
    if (!writer) return {uid:"",ip:"",nick:""};
    let uid = "";
    for (const attr of idAttrs) {
      const value = pick(writer,"["+attr+"]")?.getAttribute(attr)?.trim();
      if (/^[a-z0-9._-]{2,64}$/i.test(value || "")) {uid = value; break;}
    }
    if (!uid) {
      const link = pick(writer,'a[href*="gallog.dcinside.com/"],a[href^="/gallog/"]');
      uid = link?.href.match(/^https?:\/\/(?:gallog\.dcinside\.com\/|m\.dcinside\.com\/gallog\/)([a-z0-9._-]{2,64})(?:[/?#]|$)/i)?.[1] || "";
    }
    const name = pick(writer,"[data-nick],.nickname,.nick,.nick_name,.user_nick,.name,.ginfo2 > li:first-child") || writer;
    const raw = name.dataset.nick || text(name);
    const address = pick(writer,"[data-ip]")?.dataset.ip || text(pick(writer,".ip,.ipin")) || raw.match(/\((\d{1,3}(?:\.\d{1,3}){1,3})\)/)?.[1] || "";
    const ip = address.match(/^\(?(\d{1,3}\.\d{1,3})(?:\.\d{1,3}){0,2}\)?$/)?.[1] || "";
    if (ip || /^\d{1,3}(?:\.\d{1,3}){1,3}$/.test(uid)) uid = "";
    const nick = raw.replace(/\s*\(\d{1,3}(?:\.\d{1,3}){1,3}\)\s*$/,"").normalize("NFKC").trim().replace(/\s+/g," ");
    return {uid,ip,nick:nick.length <= 80 ? nick : ""};
  }

  function describe(target) {
    const row = target.matches(list), reply = target.matches(comment);
    const header = row || reply ? target : document.querySelector(head);
    // Keep identity lookups inside the metadata. A gallog link posted in the
    // article body or comment must never become the author's ID.
    let writer;
    if (row) {
      writer = header.querySelector(".ginfo .nick,.ginfo .nickname,.ginfo > li[data-uid],.ginfo > li[data-ip]") ||
        header.querySelector(".ginfo > li:nth-child(2),.gall-detail-info,.gall_writer,.nickname,[data-uid],[data-ip],[data-nick]");
    } else if (reply) {
      writer = header.querySelector(":scope > :is(.comment-info,.comment-nick,.nick,.nickname,.gall_writer,.cmt_info,[data-uid],[data-ip],[data-nick]),:scope > div > :is(.nick,.nickname,.gall_writer,.comment-nick),:scope > a:first-child");
    } else {
      writer = header?.querySelector(".ginfo2,.ginfo,.gall_writer,.gallview-nick,.nick,.nickname,[data-uid],[data-ip]") || header;
    }
    const title = row ? text(header.querySelector(".gall-detail-tit,.gall-tit,.subject,.title,.tit,.lt > span,.lt > div:first-child") || header.querySelector("a.lt,a[href*='/board/'],a[href*='/mini/'],a[href*='/person/']")) :
      reply ? "" : text(header?.querySelector(".tit,.gall-tit,.title,h2,h3") || document.querySelector(".tit-box .tit"));
    const body = row ? "" : reply ? text(target.querySelector(".comment-txt,.comment_txt,.txt,:scope > p,.usertxt,.comment-body,.comment-content")) : text(target);
    const who = identity(writer);
    // Some layouts put the gallog icon next to the nickname in the title bar.
    if (!row && !reply && !who.uid && !who.ip && header) who.uid = identity(header).uid;
    return {target,writer,kind:reply?"comment":"post",showNotice:!reply && !row,row,title,body,...who};
  }

  function register(info) {
    const {target,writer,uid} = info;
    const old = byTarget.get(target);
    if (old && (old.writer !== writer || old.uid !== uid)) {
      if (old.writer && authors.get(old.writer) === old) {
        authors.delete(old.writer);
        old.writer.removeAttribute("data-dcb-mobile-author");
        old.writer.querySelector(":scope > .dcb-activity-badge")?.remove();
      }
      target.classList.remove("dcb-account-activity-hidden","dcb-account-activity-pending");
      if (target.previousElementSibling?.matches(".dcb-account-activity-notice")) target.previousElementSibling.remove();
      delete target.dataset.dcbAccountActivityUid;
      delete target.dataset.dcbAccountActivityPeek;
    }
    byTarget.set(target,info);
    if (writer) {
      authors.set(writer,info);
      if (uid && writer.dataset.dcbMobileAuthor !== uid) writer.dataset.dcbMobileAuthor = uid;
    }
  }

  function match(info, words, flags) {
    if (!words.length) return false;
    if (info.row) return flags.listTitle !== false && matcher.findKeyword(info.title,words);
    if (info.kind === "comment") return flags.comments !== false && matcher.findKeyword(info.body,words);
    return (flags.viewTitle !== false && matcher.findKeyword(info.title,words)) ||
      (flags.viewBody !== false && matcher.findKeyword(info.body,words));
  }
  function reason(info) {
    const {uid,ip,nick,target,kind} = info;
    const name = nick.toLowerCase();
    if (settings.userBlockEnabled && ((uid && blocked.has(uid.toLowerCase())) || (ip && blocked.has(ip)) ||
      (name && (blocked.has("nick-exact:"+name) || partial.some(n => name.includes(n)))))) return "users";
    if (settings.hideAnonymousEnabled && ip) return "anonymous";
    if (kind === "comment") {
      if (settings.hideComment) return "comments";
      if (settings.hideDccon && target.querySelector(".dccon,.coment_dccon_img,img[src*='dccon']")) return "dccon";
      if (settings.hideImgComment && target.querySelector(".comment-txt img,.usertxt img,.comment-body img,.comment-content img")) return "imageComments";
    }
    if (match(info,hard,settings.keywordBlockTargets)) return "keywords";
    if (match(info,soft,settings.keywordHideTargets)) return "soft";
    return "";
  }
  const signature = info => [info.uid,info.ip,info.nick,info.title,info.body].join("\n");
  function apply(target) {
    if (!target.isConnected || target.closest("[data-dcb-owned]") || target.parentElement?.closest(article)) return;
    const info = describe(target);
    register(info);
    const media = settings.dcbImageBlockConfig;
    target.toggleAttribute("data-dcb-mobile-images",Boolean(info.showNotice && media?.enabled &&
      (info.uid && media.hideMemberImages || info.ip && media.hideGuestImages)));
    let why = reason(info);
    if (why === "soft" && revealed.get(target) === signature(info)) why = "";
    const prior = notices.get(target);
    if (prior && (!why || prior.dataset.reason !== why || !prior.isConnected)) {
      prior.remove();
      notices.delete(target);
    }
    if (!why) {target.removeAttribute("data-dcb-mobile-hidden"); return;}
    if (target.dataset.dcbMobileHidden !== why) {
      target.dataset.dcbMobileHidden = why;
      DCBBlockStats.report(target,why === "soft" ? "keywords" : why);
    }
    if ((!info.showNotice && why !== "soft") || notices.has(target)) return;
    const notice = document.createElement(info.showNotice ? "div" : "li");
    notice.dataset.dcbOwned = "mobile-filter";
    notice.dataset.reason = why;
    notice.textContent = why === "soft" || why === "keywords" ? "키워드로 숨긴 내용" : "차단한 작성자의 글";
    if (why === "soft") {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "이번만 보기";
      button.onclick = event => {
        if (!event.isTrusted) return;
        const current = byTarget.get(target);
        revealed.set(target,signature(current));
        apply(target);
      };
      notice.append(button);
    }
    target.before(notice);
    notices.set(target,notice);
  }

  function collect(root,set) {
    if (!root?.isConnected) return;
    const unit = root.closest?.(units);
    if (unit) set.add(unit);
    root.querySelectorAll?.(units).forEach(el => set.add(el));
    if (root.closest?.(head) || root.querySelector?.(head)) document.querySelectorAll(article).forEach(el=>set.add(el));
  }
  function changed(records) {
    if (!settings) return;
    const set = new Set();
    for (const record of records) {
      const node = record.target.nodeType === 3 ? record.target.parentElement : record.target;
      if (record.type !== "childList") { collect(node,set); continue; }
      if (node?.closest?.(units+","+head)) collect(node,set);
      for (const added of record.addedNodes) if (added.nodeType === 1) collect(added,set);
      for (const removed of record.removedNodes) {
        if (removed.nodeType !== 1 || removed.isConnected) continue;
        notices.get(removed)?.remove();
      }
    }
    set.forEach(apply);
  }

  async function readInitialTokens() {
    // The worker rebuilds its snapshot after the write. A new tab opened
    // immediately after a block must see the updated bucket in that gap.
    const data = await chrome.storage.local.get(["dcbCriticalFilterHotCacheV1",store.META_KEY]);
    const hot = data.dcbCriticalFilterHotCacheV1, meta = data[store.META_KEY];
    if (hot?.version === 2 && Array.isArray(hot.data?.tokens) && meta?.version === 2 &&
        hot.updatedAt >= meta.updatedAt && hot.data.tokens.length === meta.count) return hot.data.tokens;
    return store.getAllTokensReadOnly();
  }
  async function refresh(reloadUsers = false) {
    const current = ++revision;
    if (reloadUsers || !globalTokens) globalTokens = (reloadUsers ? store.getAllTokensReadOnly() : readInitialTokens()).catch(()=>[]);
    const [config,tokens] = await Promise.all([cache.get(defaults),globalTokens]);
    if (current !== revision) return;
    settings = config;
    blocked = new Set([...tokens,...cache.galleryBlockTokens].map(store.tokenKey).filter(Boolean));
    partial = [...blocked].filter(t=>t.startsWith("nick:")).map(t=>t.slice(5)).filter(Boolean);
    hard = config.keywordBlockEnabled ? matcher.prepareCategories(config.keywordBlockCategories).concat(matcher.prepareKeywords(config.blockedKeywords)) : [];
    soft = config.keywordHideEnabled ? matcher.prepareCategories(config.keywordHideCategories).concat(matcher.prepareKeywords(config.hiddenKeywords)) : [];
    document.querySelectorAll(units).forEach(apply);
  }
  globalThis.DCBMobileBoard = Object.freeze({
    units,
    describe: node => byTarget.get(node) || describe(node),
    author: writer => authors.get(writer),
    target: node => byTarget.get(node.closest(units)) || (node.closest(head) && byTarget.get(document.querySelector(article))),
    enabled: () => settings?.userBlockEnabled
  });
  DCBDomMutationBus.subscribe("mobile-board",changed,{
    types:["childList","characterData","attributes"],attributes:[...idAttrs,"data-ip","data-nick","href","src"],immediate:true
  });
  cache.onChanged.addListener((changes,area)=>{
    const users = area === "local" && store.isRelevantChange(changes);
    if (users || area === "sync" && Object.keys(changes).some(key=>key in defaults || key==="galleryBlockTokens")) void refresh(users);
  });
  void refresh();
})();
