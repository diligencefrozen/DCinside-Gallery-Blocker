/* options.js */

/* 옵션 페이지 본문 스크롤 전용 상단 이동 버튼. 내부 목록의 스크롤에는 개입하지 않는다. */
(() => {
  const button = document.getElementById("dcbScrollTop");
  if (!button) return;

  const getScrollTop = () => {
    const root = document.scrollingElement;
    return Math.max(root?.scrollTop || 0, window.scrollY || 0);
  };

  let frame = 0;
  const update = () => {
    frame = 0;
    button.hidden = getScrollTop() <= 250;
  };
  const scheduleUpdate = () => {
    if (frame) return;
    frame = window.requestAnimationFrame(update);
  };

  window.addEventListener("scroll", scheduleUpdate, { passive: true });
  window.addEventListener("resize", scheduleUpdate, { passive: true });
  update();

  button.addEventListener("click", () => {
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, left: 0, behavior: reduceMotion ? "auto" : "smooth" });
  });
})();

/* 설정 목차: 앵커 이동과 현재 위치 표시 */
(() => {
  const toggle = document.getElementById("settingsNavToggle");
  const nav = document.getElementById("settingsNav");
  const closeButton = document.getElementById("settingsNavClose");
  const links = [...document.querySelectorAll(".settings-nav-list a[href^='#']")];
  const items = links.map((link) => ({
    link,
    section: document.getElementById(link.hash.slice(1))
  })).filter((item) => item.section);
  if (!nav || !items.length) return;

  const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const close = ({ restoreFocus = false } = {}) => {
    nav.classList.remove("is-open");
    toggle?.setAttribute("aria-expanded", "false");
    if (restoreFocus) toggle?.focus();
  };
  const activate = (item) => {
    items.forEach(({ link }) => {
      const active = link === item?.link;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  };

  links.forEach((link) => {
    link.addEventListener("click", (event) => {
      const item = items.find((entry) => entry.link === link);
      if (!item) return;
      event.preventDefault();
      item.section.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
      history.replaceState(null, "", link.hash);
      activate(item);
      close({ restoreFocus: true });
    });
  });

  closeButton?.addEventListener("click", () => close({ restoreFocus: true }));
  toggle?.addEventListener("click", () => {
    const open = !nav.classList.contains("is-open");
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    if (open) (closeButton || links[0])?.focus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && nav.classList.contains("is-open")) close({ restoreFocus: true });
  });

  let visible = null;
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) visible = items.find((item) => item.section === entry.target) || visible;
    });
    if (visible) activate(visible);
  }, { rootMargin: "-18% 0px -65% 0px", threshold: [0, 0.2, 1] });
  items.forEach((item) => observer.observe(item.section));
  activate(items[0]);

  let scrollFrame = 0;
  window.addEventListener("scroll", () => {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      const root = document.scrollingElement;
      const top = Math.max(root?.scrollTop || 0, window.scrollY || 0);
      const bottom = top + window.innerHeight >= (root?.scrollHeight || document.documentElement.scrollHeight) - 8;
      if (top <= 8) activate(items[0]);
      else if (bottom) activate(items[items.length - 1]);
    });
  }, { passive: true });
})();

/* ───── 상수 ───── */
const builtinBlocked = ["dcbest"];

const recommendedIds = [
  "4year_university","alliescon","asdf12","canada","centristconservatis",
  "colonialism","disease","divination_new1","ehxoeh","employment",
  "escapekorea","escapekoreagall","foreversolo","immovables","iphone",
  "jpjobngm","leejaemyung","m_entertainer_new1","minjudang","neostock",
  "newtheory","nobirthgall","singlebungle1472","smartphone",
  "thesingularity","w_entertainer","loveconsultation"
].map(s => s.toLowerCase());

const recSelectors = [
  "div#dna_content.content.news_con",
  "div.content.concept_con",
  "div.content_box.dcmedia",
  "div.content_box.new_gall",
  "div.time_best",
  "section#rtb10",
  "section#rtb10-more",
  "div.trend.vote"
];

const recGallSelectors = [
  "div.ad_bottom_list[style]",
  "div.content_box.r_recommend[data-rand]",
  "div.content_box.r_timebest",
  "div.content_box.r_dcmedia",
  "div#gall_top_recom"
];

const recSearchSelectors = [
  "div.content_box.r_only_daum",
  "div.content_box.r_recommend",
  "div.content_box.r_timebest",
  "div.integrate_cont.news_result",
  "section.left_content",
  "section.right_content"
];

const KEYWORD_DEFAULT_TARGETS = {
  listTitle: true,
  viewTitle: true,
  viewBody: true,
  comments: true
};

const IMAGE_BLOCK_CONFIG_KEY = "dcbImageBlockConfig";
const IMAGE_BLOCK_RECORD_KEY = "dcbImageBlockRecords";
const IMAGE_BLOCK_AUTHOR_TARGET_KEY = "dcbImageBlockAuthorTargets";
const IMAGE_ACCOUNT_RULE_KEY = "dcbImageAccountRules";
const DCCON_BLOCK_STATE_KEY = "dcbDcconBlockState";
const DCCON_BLOCK_STATE_DEFAULT = {
  version: 1,
  items: {},
  groups: {}
};
const IMAGE_BLOCK_CONFIG_DEFAULT = {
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
};
const IMAGE_ACCOUNT_RULE_DEFAULT = {
  enabled: false,
  blockPosts: true,
  blockComments: true,
  ageRuleEnabled: false,
  maxPublicAgeDays: 30,
  postRuleEnabled: true,
  minPostCount: 5,
  commentRuleEnabled: true,
  minCommentCount: 10,
  activityMatchMode: "both",
  holdWhileChecking: false,
  cacheHours: 72
};

const BACKUP_KEYS = [
  "repeatCommentsEnabled", "repeatCommentsCount", "repeatCommentsLength",
  "previewCommentBadges", "previewRelativeTime",
  "autoRefreshAdaptive", "autoRefreshPauseOnInteraction", "autoRefreshNewPosts", "autoRefreshPartialPaging",
  "blockedIds", "removeSelectors", "removeSelectorsGall", "removeSelectorsSearch",
  "userBlockEnabled", "userBlockTriggerMode", "userBlockHoverHintEnabled", "blockedUids", "hideComment", "hideImgComment", "hideDccon", "hideTextCon",
  "hideMainEnabled", "hideGallEnabled", "hideSearchEnabled",
  "enabled", "galleryBlockEnabled", "dcbestFilterEnabled", "dcbestBlockedIds", "userBlockReplyMode", "builtinDcbestBlockEnabled", "blockMode", "quickBlockButtonPosition", "quickBlockButtonPositionSavedAt", "autoRefreshEnabled",
  "autoRefreshInterval", "delay", "showUidBadge", "showMemberIpInfo", "linkWarnEnabled", "hideDCGray",
  "previewEnabled", "previewLiteEnabled", "readPostsHighlightEnabled", "hideAnonymousEnabled", "hideForeignIpEnabled", "gamemecaBlockEnabled", "doryBlockEnabled", "noticeBlockEnabled", "compactListEnabled", "contentCenteringEnabled", "dcbQuickMenu",
  "userMemoEnabled", "userMemos",
  IMAGE_BLOCK_CONFIG_KEY, IMAGE_BLOCK_RECORD_KEY, IMAGE_BLOCK_AUTHOR_TARGET_KEY, IMAGE_ACCOUNT_RULE_KEY,
  DCCON_BLOCK_STATE_KEY,
  "keywordBlockEnabled", "blockedKeywords", "keywordBlockTargets", "keywordBlockCategories",
  "keywordHideEnabled", "hiddenKeywords", "keywordHideTargets", "keywordHideCategories",
  "dcbMaskWriterNames", "dcbMaskLastScope", "dcbShowWriterActivity",
  "dcbFontFamily", "dcbFontCustomFamily", "dcbFontScale", "dcbApplyFontToDc"
];

const BACKUP_DEFAULTS = {
  repeatCommentsEnabled: false,
  repeatCommentsCount: 3,
  repeatCommentsLength: 5,
  previewCommentBadges: false,
  previewRelativeTime: false,
  autoRefreshAdaptive: false,
  autoRefreshNewPosts: false,
  autoRefreshPartialPaging: false,
  autoRefreshPauseOnInteraction: false,
  blockedIds: [],
  dcbestFilterEnabled: false, dcbestBlockedIds: [], userBlockReplyMode: "show",
  removeSelectors: [],
  removeSelectorsGall: [],
  removeSelectorsSearch: [],
  userBlockEnabled: true,
  userBlockTriggerMode: "instant",
  userBlockHoverHintEnabled: true,
  blockedUids: [],
  hideComment: false,
  hideImgComment: false,
  hideDccon: false,
  hideTextCon: false,
  hideMainEnabled: true,
  hideGallEnabled: true,
  hideSearchEnabled: true,
  enabled: true,
  galleryBlockEnabled: undefined,
  builtinDcbestBlockEnabled: true,
  blockMode: "smart",
  quickBlockButtonPosition: "right-top",
  quickBlockButtonPositionSavedAt: 0,
  autoRefreshEnabled: false,
  autoRefreshInterval: 60,
  delay: 5,
  showUidBadge: false,
  showMemberIpInfo: true,
  linkWarnEnabled: true,
  hideDCGray: undefined,
  previewEnabled: true,
  previewLiteEnabled: true,
  readPostsHighlightEnabled: true,
  hideAnonymousEnabled: false,
  hideForeignIpEnabled: false,
  gamemecaBlockEnabled: true,
  doryBlockEnabled: true,
  noticeBlockEnabled: true,
  compactListEnabled: false,
  contentCenteringEnabled: false,
  dcbQuickMenu: null,
  userMemoEnabled: false,
  userMemos: {},
  [IMAGE_BLOCK_CONFIG_KEY]: IMAGE_BLOCK_CONFIG_DEFAULT,
  [IMAGE_BLOCK_RECORD_KEY]: {},
  [IMAGE_BLOCK_AUTHOR_TARGET_KEY]: [],
  [IMAGE_ACCOUNT_RULE_KEY]: IMAGE_ACCOUNT_RULE_DEFAULT,
  [DCCON_BLOCK_STATE_KEY]: DCCON_BLOCK_STATE_DEFAULT,
  keywordBlockEnabled: false,
  blockedKeywords: [],
  keywordBlockTargets: KEYWORD_DEFAULT_TARGETS,
  keywordBlockCategories: globalThis.DCBKeywordCategoryUI.normalize(),
  keywordHideEnabled: false,
  hiddenKeywords: [],
  keywordHideTargets: KEYWORD_DEFAULT_TARGETS,
  keywordHideCategories: globalThis.DCBKeywordCategoryUI.normalize(),
  dcbMaskWriterNames: "off",
  dcbShowWriterActivity: false,
  dcbFontFamily: "Noto Sans KR",
  dcbFontCustomFamily: "",
  dcbFontScale: 100,
  dcbApplyFontToDc: false
};

const PERSISTENT_LOCAL_BACKUP_KEYS = [
  "quickBlockButtonPosition",
  "quickBlockButtonPositionSavedAt",
  "userMemos",
  IMAGE_BLOCK_CONFIG_KEY,
  IMAGE_BLOCK_RECORD_KEY,
  IMAGE_BLOCK_AUTHOR_TARGET_KEY,
  DCCON_BLOCK_STATE_KEY
];

const UI_SETTINGS_CACHE = globalThis.DCBUiSettingsCache;


/* ───── DOM 캐시 ───── */
const newIdInput = document.getElementById("newId");
const addBtn = document.getElementById("addBtn");
const listEl = document.getElementById("list");
const recList = document.getElementById("recList");
const addAllRec = document.getElementById("addAllRec");

const newSel = document.getElementById("newSel");
const addSelBtn = document.getElementById("addSelBtn");
const addRecSel = document.getElementById("addRecSel");
const selList = document.getElementById("selList");

const newGallSel = document.getElementById("newGallSel");
const addGallSelBtn = document.getElementById("addGallSelBtn");
const addRecGallSel = document.getElementById("addRecGallSel");
const gallSelList = document.getElementById("gallSelList");

const newSearchSel = document.getElementById("newSearchSel");
const addSearchSelBtn = document.getElementById("addSearchSelBtn");
const addRecSearchSel = document.getElementById("addRecSearchSel");
const searchSelList = document.getElementById("searchSelList");

const userBlockEl = document.getElementById("userBlockEnabled");
const userBlockTriggerModeEl = document.getElementById("userBlockTriggerMode");
const userBlockHoverHintEl = document.getElementById("userBlockHoverHintEnabled");
const userBlockHoverHintRow = document.getElementById("userBlockHoverHintRow") || userBlockHoverHintEl?.closest?.(".row");
const optionUserBlockModeTitle = document.getElementById("optionUserBlockModeTitle");
const optionUserBlockModeText = document.getElementById("optionUserBlockModeText");
const optionUserBlockModeSub = document.getElementById("optionUserBlockModeSub");
const uidInput = document.getElementById("uidInput");
const addUidBtn = document.getElementById("addUidBtn");
const uidListEl = document.getElementById("uidList");
const optionUserBlockStatus = document.getElementById("optionUserBlockStatus");

const galleryBlockEnabledEl = document.getElementById("galleryBlockEnabled");
const builtinDcbestBlockEnabledEl = document.getElementById("builtinDcbestBlockEnabled");
const blockModeEl = document.getElementById("blockMode");
const quickBlockButtonPositionEl = document.getElementById("quickBlockButtonPosition");
const blockModeHintEl = document.getElementById("blockModeHint");
const delayNumEl = document.getElementById("delayNum");
const delayRangeEl = document.getElementById("delayRange");
const delaySectionEl = document.getElementById("delaySection");
const autoRefreshEnabledEl = document.getElementById("autoRefreshEnabled");
const autoRefreshIntervalNumEl = document.getElementById("autoRefreshIntervalNum");
const autoRefreshIntervalRangeEl = document.getElementById("autoRefreshIntervalRange");
const toggleHideMainEl = document.getElementById("toggleHideMain");
const toggleHideGallEl = document.getElementById("toggleHideGall");
const toggleHideSearchEl = document.getElementById("toggleHideSearch");
const toggleUidBadgeEl = document.getElementById("toggleUidBadge");
const showMemberIpInfoEl = document.getElementById("showMemberIpInfo");
const compactListEnabledEl = document.getElementById("compactListEnabled");
const contentCenteringEl = document.getElementById("contentCenteringEnabled");
const userMemoEnabledEl = document.getElementById("userMemoEnabled");

const previewEnabledEl = document.getElementById("previewEnabled");
const previewLiteEnabledEl = document.getElementById("previewLiteEnabled");
const readPostsHighlightEnabledEl = document.getElementById("optionReadPostsHighlightEnabled");
const readPostsHighlightController = UI_SETTINGS_CACHE?.booleanSetting?.(
  "readPostsHighlightEnabled",
  readPostsHighlightEnabledEl,
  true
);
const hideCommentEl = document.getElementById("hideComment");
const hideImgCommentEl = document.getElementById("hideImgComment");
const hideDcconEl = document.getElementById("hideDccon");
const hideTextConEl = document.getElementById("hideTextCon");
const hideAnonymousEl = document.getElementById("hideAnonymousEnabled");
const hideForeignIpEl = document.getElementById("hideForeignIpEnabled");
const gamemecaBlockEnabledEl = document.getElementById("gamemecaBlockEnabled");
const doryBlockEnabledEl = document.getElementById("doryBlockEnabled");
const noticeBlockEnabledEl = document.getElementById("noticeBlockEnabled");

const exportBtn = document.getElementById("exportBtn");
const importBtn = document.getElementById("importBtn");
const importFileEl = document.getElementById("importFile");

const optionDcDarkModeToggle = document.getElementById("optionDcDarkMode");
const optionDcThemeStatus = document.getElementById("optionDcThemeStatus");
const optionDcThemeRefresh = document.getElementById("optionDcThemeRefresh");

/* 메모 관리 DOM */
const memoSearchInput = document.getElementById("memoSearchInput");
const refreshMemoListBtn = document.getElementById("refreshMemoListBtn");
const exportUserMemoBtn = document.getElementById("exportUserMemoBtn");
const importUserMemoBtn = document.getElementById("importUserMemoBtn");
const importUserMemoFile = document.getElementById("importUserMemoFile");
const memoList = document.getElementById("memoList");
const userMemoStatus = document.getElementById("userMemoStatus");

/* 키워드 차단 DOM */
const optionKeywordBlockEnabled = document.getElementById("optionKeywordBlockEnabled");
const optionKeywordInput = document.getElementById("optionKeywordInput");
const optionAddKeywordBtn = document.getElementById("optionAddKeywordBtn");
const optionKeywordList = document.getElementById("optionKeywordList");
const optionKeywordStatus = document.getElementById("optionKeywordStatus");
let blockedKeywordState = [];
let blockedKeywordWriteQueue = Promise.resolve();
let blockedKeywordWritePending = 0;
let blockedKeywordDeferredRefresh = false;

const keywordTargetListTitle = document.getElementById("keywordTargetListTitle");
const keywordTargetViewTitle = document.getElementById("keywordTargetViewTitle");
const keywordTargetViewBody = document.getElementById("keywordTargetViewBody");
const keywordTargetComments = document.getElementById("keywordTargetComments");

/* ───── 공통 유틸 ───── */
const norm = s => String(s || "").trim().toLowerCase();
function sanitizeUid(s) {
  const raw = String(s || "").trim();
  const nickMatch = raw.match(/^(nick(?:-exact)?)\s*[:=]\s*(.+)$/i);
  if (nickMatch) {
    const nick = nickMatch[2]
      .normalize("NFKC")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/\((?:\d{1,3}\.){1,3}\d{0,3}\)\s*$/g, "")
      .trim()
      .slice(0, 80);
    return nick ? `${nickMatch[1].toLowerCase()}:${nick}` : "";
  }

  const compact = raw.replace(/\s+/g, "");
  if (/^\d{1,3}(?:\.\d{1,3}){1,3}$/.test(compact)) return compact;
  if (/^[A-Za-z0-9._-]{2,64}$/.test(compact)) return compact;

  const implicitNick = raw
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\((?:\d{1,3}\.){1,3}\d{0,3}\)\s*$/g, "")
    .trim()
    .slice(0, 80);

  return implicitNick ? `nick:${implicitNick}` : "";
}

let userBlockEnabledState = true;
let userBlockTriggerModeState = "instant";
let userBlockHoverHintEnabledState = true;

function setChecked(el, value) {
  if (el) el.checked = !!value;
}

function setValue(el, value) {
  if (el) el.value = value;
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function getGalleryBlockEnabled(conf = {}) {
  return typeof conf.galleryBlockEnabled === "boolean"
    ? conf.galleryBlockEnabled
    : !!conf.enabled;
}

const QUICK_BLOCK_POSITION_VALUES = new Set([
  "right-top",
  "right-middle",
  "right-bottom",
  "left-top",
  "left-middle",
  "left-bottom",
  "hidden"
]);

const QUICK_BLOCK_POSITION_KEY = "quickBlockButtonPosition";
const QUICK_BLOCK_POSITION_SAVED_AT_KEY = "quickBlockButtonPositionSavedAt";

function normalizeQuickBlockPosition(value) {
  const key = String(value || "").trim().toLowerCase();
  return QUICK_BLOCK_POSITION_VALUES.has(key) ? key : "right-top";
}

function quickBlockPositionTimestamp(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

function pickQuickBlockPosition(syncConf = {}, localConf = {}) {
  const syncPos = normalizeQuickBlockPosition(syncConf[QUICK_BLOCK_POSITION_KEY]);
  const localRaw = String(localConf[QUICK_BLOCK_POSITION_KEY] || "").trim();
  const localValid = QUICK_BLOCK_POSITION_VALUES.has(localRaw.toLowerCase());
  const localPos = localValid ? normalizeQuickBlockPosition(localRaw) : "";
  const syncAt = quickBlockPositionTimestamp(syncConf[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);
  const localAt = quickBlockPositionTimestamp(localConf[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);

  if (localPos && localAt > syncAt) return localPos;
  return syncPos || localPos || "right-top";
}

function findGalleryTabs(callback) {
  if (!chrome.tabs || !chrome.tabs.query) {
    callback([]);
    return;
  }

  chrome.tabs.query({ url: "*://gall.dcinside.com/*" }, (tabs) => {
    if (chrome.runtime.lastError) {
      callback([]);
      return;
    }
    callback(Array.isArray(tabs) ? tabs : []);
  });
}

function broadcastQuickBlockPosition(position) {
  if (!chrome.tabs || !chrome.tabs.sendMessage) return;

  findGalleryTabs((tabs) => {
    tabs.forEach((tab) => {
      if (!tab?.id) return;
      chrome.tabs.sendMessage(tab.id, {
        type: "dcb.quickBlock.setPosition",
        position
      }, () => void chrome.runtime.lastError);
    });
  });
}

function saveQuickBlockButtonPosition(value) {
  const position = normalizeQuickBlockPosition(value);
  const patch = {
    [QUICK_BLOCK_POSITION_KEY]: position,
    [QUICK_BLOCK_POSITION_SAVED_AT_KEY]: Date.now()
  };

  setValue(quickBlockButtonPositionEl, position);
  chrome.storage.sync.set(patch);
  if (chrome.storage.local) chrome.storage.local.set(patch);
  broadcastQuickBlockPosition(position);
}

function refreshQuickBlockButtonPositionControl() {
  if (!quickBlockButtonPositionEl) return;

  const syncDefaults = {
    [QUICK_BLOCK_POSITION_KEY]: "right-top",
    [QUICK_BLOCK_POSITION_SAVED_AT_KEY]: 0
  };
  const localDefaults = {
    [QUICK_BLOCK_POSITION_KEY]: "",
    [QUICK_BLOCK_POSITION_SAVED_AT_KEY]: 0
  };

  chrome.storage.sync.get(syncDefaults, (syncConf = {}) => {
    if (!chrome.storage.local) {
      setValue(quickBlockButtonPositionEl, normalizeQuickBlockPosition(syncConf[QUICK_BLOCK_POSITION_KEY]));
      return;
    }

    chrome.storage.local.get(localDefaults, (localConf = {}) => {
      setValue(quickBlockButtonPositionEl, pickQuickBlockPosition(syncConf, localConf));
    });
  });
}

function lockDelay(disabled) {
  const nodes = [delayNumEl, delayRangeEl];
  const op = disabled ? 0.55 : 1;

  nodes.forEach((el) => {
    if (!el) return;
    el.disabled = !!disabled;
    el.style.opacity = op;
  });
}

function updateBlockModeHint(mode) {
  const hints = {
    smart: "✨ 경고 화면을 보여주고 이번만 보기 선택을 제공합니다.",
    redirect: "⏱️ 설정한 시간 후 디시 메인으로 자동 이동합니다.",
    block: "🚫 페이지 로드 전 네트워크 단계에서 완전히 차단합니다."
  };

  if (blockModeHintEl) {
    blockModeHintEl.textContent = hints[mode] || "차단 방식을 선택하세요.";
  }

  if (delaySectionEl) {
    delaySectionEl.style.display = mode === "redirect" ? "flex" : "none";
  }

  lockDelay(mode !== "redirect");
}


/* ───── 옵션 페이지: 다크모드 ───── */
let optionDcThemeApplying = false;
let optionDcThemeSeq = 0;
let optionDcThemeOptimisticUntil = 0;
let optionDcThemeOptimisticState = null;

function setOptionDcThemeStatus(text, isError = false) {
  if (!optionDcThemeStatus) return;
  optionDcThemeStatus.textContent = text || "";
  optionDcThemeStatus.style.color = isError ? "#ffb4b4" : "#8b9bb4";
}

function setOptionDcThemeBusy(isBusy) {
  optionDcThemeApplying = !!isBusy;
  if (!optionDcDarkModeToggle) return;
  optionDcDarkModeToggle.disabled = !!isBusy;
  const switchEl = optionDcDarkModeToggle.closest(".switch");
  if (switchEl) switchEl.classList.toggle("is-busy", !!isBusy);
}

function isDcInsideTab(tab) {
  try {
    const host = new URL((tab && tab.url) || "").hostname;
    return /(^|\.)dcinside\.com$/i.test(host);
  } catch (_) {
    return false;
  }
}

function lockOptionDcThemeUi(state, duration = 2600) {
  optionDcThemeOptimisticState = !!state;
  optionDcThemeOptimisticUntil = Date.now() + duration;
  setChecked(optionDcDarkModeToggle, optionDcThemeOptimisticState);
}

function shouldKeepOptionDcThemeState() {
  return optionDcThemeOptimisticState !== null && Date.now() < optionDcThemeOptimisticUntil;
}

function clearOptionDcThemeLock() {
  optionDcThemeOptimisticState = null;
  optionDcThemeOptimisticUntil = 0;
}

function applyOptionDcThemeUi(isDark) {
  setChecked(optionDcDarkModeToggle, !!isDark);
  setOptionDcThemeStatus(isDark ? "Current · Dark" : "Current · Light");
}

function findDcInsideTab(callback) {
  if (!chrome.tabs || !chrome.tabs.query) {
    callback(null, "탭 접근 불가");
    return;
  }

  const url = [
    "*://gall.dcinside.com/*",
    "*://www.dcinside.com/*"
  ];

  chrome.tabs.query({ url }, (tabs) => {
    if (chrome.runtime.lastError) {
      callback(null, chrome.runtime.lastError.message);
      return;
    }

    const list = Array.isArray(tabs) ? tabs.filter(isDcInsideTab) : [];
    const selected =
      list.find(tab => tab.active && tab.currentWindow) ||
      list.find(tab => tab.active) ||
      list[0] ||
      null;

    callback(selected, selected ? null : "열린 DC 탭 없음");
  });
}

function sendOptionDcThemeMessage(message, callback) {
  findDcInsideTab((tab, findError) => {
    if (!tab || !tab.id) {
      callback(null, findError || "열린 DC 탭 없음", null);
      return;
    }

    chrome.tabs.sendMessage(tab.id, message, (response) => {
      if (chrome.runtime.lastError) {
        callback(null, chrome.runtime.lastError.message, tab);
        return;
      }
      callback(response || null, null, tab);
    });
  });
}

function refreshOptionDcThemeState() {
  if (!optionDcDarkModeToggle || optionDcThemeApplying || shouldKeepOptionDcThemeState()) return;

  const seq = ++optionDcThemeSeq;
  setOptionDcThemeStatus("Checking DC tab…");

  sendOptionDcThemeMessage({ type: "DCB_DC_THEME_GET_STATE" }, (state) => {
    if (seq !== optionDcThemeSeq || optionDcThemeApplying || shouldKeepOptionDcThemeState()) return;

    if (!state || !state.available) {
      setChecked(optionDcDarkModeToggle, false);
      setOptionDcThemeStatus("Open a DC tab first", false);
      return;
    }

    applyOptionDcThemeUi(!!state.isDark);
  });
}

function updateDelay(value) {
  const num = clampNumber(value, 0, 10, 5);
  setValue(delayNumEl, num);
  setValue(delayRangeEl, num);
  chrome.storage.sync.set({ delay: num });
}

function updateAutoRefreshInterval(value) {
  const num = Math.round(clampNumber(value, 10, 600, 60) / 10) * 10;
  setValue(autoRefreshIntervalNumEl, num);
  setValue(autoRefreshIntervalRangeEl, num);
  chrome.storage.sync.set({ autoRefreshInterval: num });
}

function sanitizeText(v, max = 80) {
  return String(v || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function isValidColor(v) {
  return /^#[0-9a-fA-F]{6}$/.test(String(v || ""));
}

function formatDate(ts) {
  const n = Number(ts) || 0;
  if (!n) return "-";

  const d = new Date(n);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");

  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function normalizeImageBlockConfig(value) {
  const source = value && typeof value === "object" ? value : {};
  const enabled = source.enabled === true;
  return {
    ...IMAGE_BLOCK_CONFIG_DEFAULT,
    ...source,
    enabled,
    hideMemberImages: true,
    hideGuestImages: true,
    toolbar: enabled,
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
    minWidth: IMAGE_BLOCK_CONFIG_DEFAULT.minWidth,
    minHeight: IMAGE_BLOCK_CONFIG_DEFAULT.minHeight,
    maxHeight: IMAGE_BLOCK_CONFIG_DEFAULT.maxHeight
  };
}

function normalizeImageBlockRecords(value) {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function normalizeImageAuthorTargets(value) {
  const out = [];
  const seen = new Set();
  (Array.isArray(value) ? value : []).forEach((entry) => {
    const token = globalThis.DCBUserBlockStore?.normalizeToken
      ? DCBUserBlockStore.normalizeToken(entry)
      : sanitizeUid(entry);
    const key = token.toLowerCase();
    if (!token || seen.has(key)) return;
    seen.add(key);
    out.push(token);
  });
  return out;
}

function normalizeImageAccountRules(value) {
  const source = value && typeof value === "object" ? value : {};
  const int = (input, fallback, min, max) => {
    const parsed = Number.parseInt(input, 10);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
  };
  return {
    enabled: source.enabled === true,
    blockPosts: source.blockPosts !== false,
    blockComments: source.blockComments !== false,
    ageRuleEnabled: false,
    maxPublicAgeDays: int(source.maxPublicAgeDays, IMAGE_ACCOUNT_RULE_DEFAULT.maxPublicAgeDays, 0, 3650),
    postRuleEnabled: source.postRuleEnabled !== false,
    minPostCount: int(source.minPostCount, IMAGE_ACCOUNT_RULE_DEFAULT.minPostCount, 0, 1_000_000),
    commentRuleEnabled: source.commentRuleEnabled !== false,
    minCommentCount: int(source.minCommentCount, IMAGE_ACCOUNT_RULE_DEFAULT.minCommentCount, 0, 1_000_000),
    activityMatchMode: source.activityMatchMode === "any" ? "any" : "both",
    holdWhileChecking: source.holdWhileChecking === true,
    cacheHours: int(source.cacheHours, IMAGE_ACCOUNT_RULE_DEFAULT.cacheHours, 24, 168)
  };
}

function normalizeDcconBlockState(value) {
  if (globalThis.DCBDcconBlockStore?.normalizeState) {
    return DCBDcconBlockStore.normalizeState(value);
  }

  return value && typeof value === "object"
    ? value
    : { ...DCCON_BLOCK_STATE_DEFAULT };
}

function sanitizeImport(raw) {
  const body = raw && typeof raw === "object"
    ? (raw.data && typeof raw.data === "object" ? raw.data : raw)
    : null;

  if (!body || typeof body !== "object") throw new Error("invalid");

  const patch = {};

  BACKUP_KEYS.forEach(k => {
    if (Object.prototype.hasOwnProperty.call(body, k)) {
      patch[k] = body[k];
    }
  });

  if (Object.prototype.hasOwnProperty.call(patch, "readPostsHighlightEnabled")) {
    patch.readPostsHighlightEnabled = normalizeReadPostsHighlightValue(patch.readPostsHighlightEnabled);
  }

  if (Object.prototype.hasOwnProperty.call(patch, QUICK_BLOCK_POSITION_KEY)) {
    patch[QUICK_BLOCK_POSITION_KEY] = normalizeQuickBlockPosition(patch[QUICK_BLOCK_POSITION_KEY]);

    if (Object.prototype.hasOwnProperty.call(patch, QUICK_BLOCK_POSITION_SAVED_AT_KEY)) {
      patch[QUICK_BLOCK_POSITION_SAVED_AT_KEY] = quickBlockPositionTimestamp(patch[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);
    } else {
      patch[QUICK_BLOCK_POSITION_SAVED_AT_KEY] = Date.now();
    }
  }

  if (!Object.keys(patch).length) throw new Error("empty");

  return patch;
}

function normalizeReadPostsHighlightValue(value) {
  if (typeof value === "boolean") return value;
  if (value === 1 || (typeof value === "string" && value.trim().toLowerCase() === "true")) return true;
  if (value === 0 || (typeof value === "string" && value.trim().toLowerCase() === "false")) return false;
  return true;
}

function downloadJson(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json;charset=utf-8"
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = filename;
  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildBackupSnapshot(syncSnapshot = {}, localSnapshot = {}) {
  const snapshot = { ...BACKUP_DEFAULTS, ...syncSnapshot };
  delete snapshot.dcbTextDetection;
  const localPos = String(localSnapshot[QUICK_BLOCK_POSITION_KEY] || "").trim();
  const hasLocalQuickBlockPosition = QUICK_BLOCK_POSITION_VALUES.has(localPos.toLowerCase());

  if (hasLocalQuickBlockPosition || Object.prototype.hasOwnProperty.call(syncSnapshot, QUICK_BLOCK_POSITION_KEY)) {
    const syncAt = quickBlockPositionTimestamp(syncSnapshot[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);
    const localAt = quickBlockPositionTimestamp(localSnapshot[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);
    const position = pickQuickBlockPosition(syncSnapshot, localSnapshot);

    snapshot[QUICK_BLOCK_POSITION_KEY] = position;
    snapshot[QUICK_BLOCK_POSITION_SAVED_AT_KEY] = Math.max(syncAt, localAt, 0);
  }

  return snapshot;
}

async function exportSettings() {
  try {
    const userBlockReader = globalThis.DCBUserBlockStore?.getAllTokensReadOnly
      || globalThis.DCBUserBlockStore?.getAllTokens;

    const [syncSnapshot, localSnapshot, blockedUids] = await Promise.all([
      chrome.storage.sync.get(null),
      chrome.storage.local ? chrome.storage.local.get(PERSISTENT_LOCAL_BACKUP_KEYS) : Promise.resolve({}),
      userBlockReader ? userBlockReader.call(DCBUserBlockStore) : Promise.resolve([])
    ]);

    const sync = { ...BACKUP_DEFAULTS, ...(syncSnapshot && typeof syncSnapshot === "object" ? syncSnapshot : {}) };
    delete sync.dcbTextDetection;
    if (Object.prototype.hasOwnProperty.call(sync,"dcbQuickMenu")) sync.dcbQuickMenu=globalThis.DCBQuickMenuConfig.normalize(sync.dcbQuickMenu);
    DCBDcbestSettings.normalizePatch(sync);
    sync.readPostsHighlightEnabled = normalizeReadPostsHighlightValue(sync.readPostsHighlightEnabled);
    [
      "blockedUids",
      "userMemos",
      IMAGE_BLOCK_RECORD_KEY,
      IMAGE_BLOCK_AUTHOR_TARGET_KEY,
      DCCON_BLOCK_STATE_KEY
    ].forEach((key) => delete sync[key]);

    const local = { ...localSnapshot };
    if (!Object.prototype.hasOwnProperty.call(local, QUICK_BLOCK_POSITION_KEY)) {
      local[QUICK_BLOCK_POSITION_KEY] = normalizeQuickBlockPosition(sync[QUICK_BLOCK_POSITION_KEY]);
      local[QUICK_BLOCK_POSITION_SAVED_AT_KEY] = quickBlockPositionTimestamp(sync[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);
    } else {
      local[QUICK_BLOCK_POSITION_KEY] = normalizeQuickBlockPosition(local[QUICK_BLOCK_POSITION_KEY]);
      local[QUICK_BLOCK_POSITION_SAVED_AT_KEY] = quickBlockPositionTimestamp(local[QUICK_BLOCK_POSITION_SAVED_AT_KEY])
        || quickBlockPositionTimestamp(sync[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);
    }
    local.userMemos = normalizeImportedMemoObject(local.userMemos || {});
    local[IMAGE_BLOCK_CONFIG_KEY] = normalizeImageBlockConfig(local[IMAGE_BLOCK_CONFIG_KEY] || syncSnapshot[IMAGE_BLOCK_CONFIG_KEY]);
    local[IMAGE_BLOCK_RECORD_KEY] = normalizeImageBlockRecords(local[IMAGE_BLOCK_RECORD_KEY]);
    local[IMAGE_BLOCK_AUTHOR_TARGET_KEY] = normalizeImageAuthorTargets(local[IMAGE_BLOCK_AUTHOR_TARGET_KEY]);
    local[DCCON_BLOCK_STATE_KEY] = normalizeDcconBlockState(local[DCCON_BLOCK_STATE_KEY]);
    local.blockedUids = Array.isArray(blockedUids) ? blockedUids : [];

    const payload = {
      version: 8,
      exportedAt: new Date().toISOString(),
      storage: {
        sync,
        local
      }
    };

    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    downloadJson(`dcb-settings-${ts}.json`, payload);
  } catch (err) {
    console.error("[DCB] backup export failed", err);
    alert("백업 파일을 만들지 못했습니다. 확장 프로그램을 다시 로드한 뒤 시도하세요.");
  }
}

function parseBackupPayload(raw) {
  if (!raw || typeof raw !== "object") throw new Error("invalid");

  if (raw.format === "dcb-records" && raw.version === 1) {
    if (!raw.userMemos || typeof raw.userMemos !== "object" || Array.isArray(raw.userMemos) ||
        !Array.isArray(raw.blockedUids) || !raw.blockedUids.every(token => typeof token === "string")) throw Error("잘못된 기록 백업");
    return {sync:{}, local:{userMemos:normalizeImportedMemoObject(raw.userMemos)}, blockedUids:raw.blockedUids};
  }
  if (Number(raw.version) >= 8 && raw.storage && typeof raw.storage === "object") {
    const sync = raw.storage.sync && typeof raw.storage.sync === "object" && !Array.isArray(raw.storage.sync)
      ? { ...raw.storage.sync }
      : {};
    delete sync.dcbTextDetection;
    [
      "blockedUids",
      "userMemos",
      IMAGE_BLOCK_RECORD_KEY,
      IMAGE_BLOCK_AUTHOR_TARGET_KEY,
      DCCON_BLOCK_STATE_KEY
    ].forEach((key) => delete sync[key]);
    if (Object.prototype.hasOwnProperty.call(sync, IMAGE_BLOCK_CONFIG_KEY)) {
      sync[IMAGE_BLOCK_CONFIG_KEY] = normalizeImageBlockConfig(sync[IMAGE_BLOCK_CONFIG_KEY]);
    }
    if (Object.prototype.hasOwnProperty.call(sync, IMAGE_ACCOUNT_RULE_KEY)) {
      sync[IMAGE_ACCOUNT_RULE_KEY] = normalizeImageAccountRules(sync[IMAGE_ACCOUNT_RULE_KEY]);
    }
    const localSource = raw.storage.local && typeof raw.storage.local === "object" && !Array.isArray(raw.storage.local)
      ? raw.storage.local
      : {};
    const local = {};

    PERSISTENT_LOCAL_BACKUP_KEYS.forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(localSource, key)) local[key] = localSource[key];
    });

    if (Object.prototype.hasOwnProperty.call(local, QUICK_BLOCK_POSITION_KEY)) {
      local[QUICK_BLOCK_POSITION_KEY] = normalizeQuickBlockPosition(local[QUICK_BLOCK_POSITION_KEY]);
      local[QUICK_BLOCK_POSITION_SAVED_AT_KEY] = quickBlockPositionTimestamp(local[QUICK_BLOCK_POSITION_SAVED_AT_KEY])
        || (QUICK_BLOCK_POSITION_KEY in sync ? 0 : Date.now());
    } else if (Object.prototype.hasOwnProperty.call(sync, QUICK_BLOCK_POSITION_KEY)) {
      local[QUICK_BLOCK_POSITION_KEY] = normalizeQuickBlockPosition(sync[QUICK_BLOCK_POSITION_KEY]);
      local[QUICK_BLOCK_POSITION_SAVED_AT_KEY] = quickBlockPositionTimestamp(sync[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);
    }
    if (Object.prototype.hasOwnProperty.call(local, "userMemos")) {
      if (!local.userMemos || typeof local.userMemos !== 'object' || Array.isArray(local.userMemos)) throw Error('invalid-memos');
      local.userMemos = normalizeImportedMemoObject(local.userMemos);
    }
    if (Object.prototype.hasOwnProperty.call(local, IMAGE_BLOCK_CONFIG_KEY)) {
      local[IMAGE_BLOCK_CONFIG_KEY] = normalizeImageBlockConfig(local[IMAGE_BLOCK_CONFIG_KEY]);
    }
    if (Object.prototype.hasOwnProperty.call(local, IMAGE_BLOCK_RECORD_KEY)) {
      local[IMAGE_BLOCK_RECORD_KEY] = normalizeImageBlockRecords(local[IMAGE_BLOCK_RECORD_KEY]);
    }
    if (Object.prototype.hasOwnProperty.call(local, IMAGE_BLOCK_AUTHOR_TARGET_KEY)) {
      local[IMAGE_BLOCK_AUTHOR_TARGET_KEY] = normalizeImageAuthorTargets(local[IMAGE_BLOCK_AUTHOR_TARGET_KEY]);
    }
    if (Object.prototype.hasOwnProperty.call(local, DCCON_BLOCK_STATE_KEY)) {
      local[DCCON_BLOCK_STATE_KEY] = normalizeDcconBlockState(local[DCCON_BLOCK_STATE_KEY]);
    }

    const blockedUids = Object.prototype.hasOwnProperty.call(localSource, "blockedUids")
      ? localSource.blockedUids
      : null;
    if (blockedUids !== null && (!Array.isArray(blockedUids) || !blockedUids.every((value) => typeof value === "string"))) {
      throw new Error("invalid blockedUids");
    }

    if (!Object.keys(sync).length && !Object.keys(local).length && !blockedUids?.length) throw new Error("empty");
    normalizeBackupFields(sync);
    return { sync: DCBDcbestSettings.normalizePatch(sync), local, blockedUids };
  }

  // 7.3.38 이하 백업 파일도 그대로 불러올 수 있게 유지한다.
  const legacy = sanitizeImport(raw);
  const local = {};
  const sync = DCBDcbestSettings.normalizePatch({ ...legacy });
  normalizeBackupFields(sync);
  const blockedUids = Object.prototype.hasOwnProperty.call(sync, "blockedUids") ? sync.blockedUids : null;

  if (blockedUids !== null && (!Array.isArray(blockedUids) || !blockedUids.every((value) => typeof value === "string"))) {
    throw new Error("invalid blockedUids");
  }

  ["blockedUids", "userMemos", IMAGE_BLOCK_RECORD_KEY, IMAGE_BLOCK_AUTHOR_TARGET_KEY, DCCON_BLOCK_STATE_KEY].forEach((key) => delete sync[key]);
  if (Object.prototype.hasOwnProperty.call(sync, IMAGE_BLOCK_CONFIG_KEY)) {
    sync[IMAGE_BLOCK_CONFIG_KEY] = normalizeImageBlockConfig(sync[IMAGE_BLOCK_CONFIG_KEY]);
  }
  if (Object.prototype.hasOwnProperty.call(sync, IMAGE_ACCOUNT_RULE_KEY)) {
    sync[IMAGE_ACCOUNT_RULE_KEY] = normalizeImageAccountRules(sync[IMAGE_ACCOUNT_RULE_KEY]);
  }
  if (Object.prototype.hasOwnProperty.call(legacy, "userMemos")) {
    if (!legacy.userMemos || typeof legacy.userMemos !== 'object' || Array.isArray(legacy.userMemos)) throw Error('invalid-memos');
    local.userMemos = normalizeImportedMemoObject(legacy.userMemos);
  }
  if (Object.prototype.hasOwnProperty.call(legacy, IMAGE_BLOCK_CONFIG_KEY)) local[IMAGE_BLOCK_CONFIG_KEY] = normalizeImageBlockConfig(legacy[IMAGE_BLOCK_CONFIG_KEY]);
  if (Object.prototype.hasOwnProperty.call(legacy, IMAGE_BLOCK_RECORD_KEY)) local[IMAGE_BLOCK_RECORD_KEY] = normalizeImageBlockRecords(legacy[IMAGE_BLOCK_RECORD_KEY]);
  if (Object.prototype.hasOwnProperty.call(legacy, IMAGE_BLOCK_AUTHOR_TARGET_KEY)) local[IMAGE_BLOCK_AUTHOR_TARGET_KEY] = normalizeImageAuthorTargets(legacy[IMAGE_BLOCK_AUTHOR_TARGET_KEY]);
  if (Object.prototype.hasOwnProperty.call(legacy, DCCON_BLOCK_STATE_KEY)) local[DCCON_BLOCK_STATE_KEY] = normalizeDcconBlockState(legacy[DCCON_BLOCK_STATE_KEY]);

  if (Object.prototype.hasOwnProperty.call(legacy, QUICK_BLOCK_POSITION_KEY)) {
    const stamp = quickBlockPositionTimestamp(legacy[QUICK_BLOCK_POSITION_SAVED_AT_KEY]) || Date.now();
    local[QUICK_BLOCK_POSITION_KEY] = normalizeQuickBlockPosition(legacy[QUICK_BLOCK_POSITION_KEY]);
    local[QUICK_BLOCK_POSITION_SAVED_AT_KEY] = stamp;
  }

  return { sync, local, blockedUids };
}

function normalizeBackupFields(sync) {
  for (const input of optionalControls) {
    if (Object.hasOwn(sync,input.id) && !validOptionalValue(input,sync[input.id])) throw Error('invalid-option');
  }
  for (const key of ['keywordBlockCategories','keywordHideCategories']) {
    if (Object.hasOwn(sync,key)) sync[key] = DCBKeywordCategoryUI.normalize(sync[key]);
  }
  if (Object.hasOwn(sync,'readPostsHighlightEnabled')) sync.readPostsHighlightEnabled = normalizeReadPostsHighlightValue(sync.readPostsHighlightEnabled);
  for (const key of ['blockedIds','dcbestBlockedIds','blockedKeywords','hiddenKeywords','removeSelectors','removeSelectorsGall','removeSelectorsSearch']) {
    if (Object.hasOwn(sync,key) && (!Array.isArray(sync[key]) || !sync[key].every(v => typeof v === 'string'))) throw Error('invalid-list');
  }
  for (const key of ['__proto__','prototype','constructor']) delete sync[key];
}

function backupValueEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((value, index) => backupValueEqual(value, b[index]));
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const aKeys = Object.keys(a).sort();
    const bKeys = Object.keys(b).sort();
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((key, index) => key === bKeys[index] && backupValueEqual(a[key], b[key]));
  }
  return false;
}

function commitBackupImportCaches(sync, local, blockedUids, expected = null, undo = false) {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage({
        type: "dcb.backupImport.commit",
        expected, undo,
        sync: sync && typeof sync === "object" ? sync : {},
        local: local && typeof local === "object" ? local : {},
        blockedUids: Array.isArray(blockedUids) ? blockedUids : null
      }, (response) => {
        const lastError = chrome.runtime?.lastError;
        if (lastError) {
          reject(new Error(lastError.message || "backup cache commit failed"));
          return;
        }
        if (!response?.ok) {
          reject(new Error(response?.error || "backup cache commit failed"));
          return;
        }
        resolve(response);
      });
    } catch (error) {
      reject(error);
    }
  });
}

let lastRestore = null;
const undoBackup = document.getElementById('undoBackup');

async function repaintBackup(notifyPosition = false) {
  const [sync, local] = await Promise.all([chrome.storage.sync.get(null),
    chrome.storage.local.get([QUICK_BLOCK_POSITION_KEY, QUICK_BLOCK_POSITION_SAVED_AT_KEY])]);
  UI_SETTINGS_CACHE?.replace?.(sync);
  applyOptionsSettings({ ...BACKUP_DEFAULTS, ...sync }, { refreshAsync: false });
  const position = pickQuickBlockPosition(sync,local);
  setValue(quickBlockButtonPositionEl,position);
  if (notifyPosition) broadcastQuickBlockPosition(position);
  refreshUidList(0);
  renderMemoList();
  document.dispatchEvent(new CustomEvent("dcb:keyword-hide-ui-refresh"));
}

async function applyRestore(plan, undo) {
  const {sync,local,blockedUids} = plan.to;
  try {
    await commitBackupImportCaches(sync, local, blockedUids, plan.from, undo);
  } catch (error) {
    await repaintBackup().catch(() => {});
    const message = error.message === 'backup-conflict' ? '다른 창에서 설정이 변경되었습니다. 현재 상태를 확인한 뒤 다시 시도해 주세요.'
      : error.message === 'backup-recovery-failed' ? '일부 설정을 원래대로 되돌리지 못했습니다. 저장 공간과 목록을 확인해 주세요.'
      : '저장하지 못했습니다. 저장 공간과 현재 설정을 확인해 주세요.';
    alert(message);
    return;
  }
  lastRestore = undo ? null : {from:plan.to,to:plan.from};
  undoBackup.hidden = !lastRestore;
  const positionChanged = [sync,local,plan.from.sync,plan.from.local].some(fields =>
    QUICK_BLOCK_POSITION_KEY in fields || QUICK_BLOCK_POSITION_SAVED_AT_KEY in fields);
  try { await repaintBackup(positionChanged); }
  catch (_) { alert('저장했지만 화면을 갱신하지 못했습니다. 설정 창을 다시 열어 주세요.'); return; }
  alert(undo ? '직전 복원을 취소했습니다.' : '백업을 불러왔습니다.');
}

async function importSettingsFromFile(file) {
  if (!file || importBtn.disabled) return;
  importBtn.disabled = undoBackup.disabled = true;
  try {
    const payload = parseBackupPayload(JSON.parse(await file.text()));
    const plan = await reviewBackup(payload);
    if (plan) await applyRestore(plan,false);
  } catch (_) {
    alert("백업 파일을 불러오지 못했습니다. 파일 형식과 저장소 접근 권한을 확인해 주세요.");
  } finally {
    importBtn.disabled = undoBackup.disabled = false;
    importBtn.focus();
  }
}

undoBackup?.addEventListener('click',async () => {
  if (!lastRestore || undoBackup.disabled || !confirm('직전 복원으로 바뀐 항목을 이전 값으로 되돌릴까요?')) return;
  importBtn.disabled = undoBackup.disabled = true;
  try { await applyRestore(lastRestore,true); }
  finally {
    importBtn.disabled = undoBackup.disabled = false;
    if (!lastRestore) importBtn.focus();
  }
});

/* ───── 키워드 차단 관리 ───── */
function sanitizeKeyword(v) {
  return String(v || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ");
}

function setKeywordStatus(text, isError = false) {
  if (!optionKeywordStatus) return;

  optionKeywordStatus.textContent = text || "";
  optionKeywordStatus.style.color = isError ? "#ff8d8d" : "#9dd6a5";
}

function normalizeKeywordList(list) {
  const seen = new Set();
  const out = [];

  (Array.isArray(list) ? list : []).forEach((raw) => {
    const keyword = sanitizeKeyword(raw);
    const key = keyword.toLowerCase();

    if (!keyword || seen.has(key)) return;

    seen.add(key);
    out.push(keyword);
  });

  return out;
}

function getKeywordTargetsFromUI() {
  return {
    listTitle: keywordTargetListTitle ? !!keywordTargetListTitle.checked : true,
    viewTitle: keywordTargetViewTitle ? !!keywordTargetViewTitle.checked : true,
    viewBody: keywordTargetViewBody ? !!keywordTargetViewBody.checked : true,
    comments: keywordTargetComments ? !!keywordTargetComments.checked : true
  };
}

function renderKeywordTargets(targets = {}) {
  const merged = {
    ...KEYWORD_DEFAULT_TARGETS,
    ...(targets || {})
  };

  if (keywordTargetListTitle) keywordTargetListTitle.checked = !!merged.listTitle;
  if (keywordTargetViewTitle) keywordTargetViewTitle.checked = !!merged.viewTitle;
  if (keywordTargetViewBody) keywordTargetViewBody.checked = !!merged.viewBody;
  if (keywordTargetComments) keywordTargetComments.checked = !!merged.comments;
}

function renderKeywordList(list) {
  if (!optionKeywordList) return;

  const keywords = normalizeKeywordList(list);
  blockedKeywordState = keywords.slice();
  optionKeywordList.innerHTML = "";

  if (!keywords.length) {
    const li = document.createElement("li");
    li.className = "keyword-empty";
    li.textContent = "등록된 차단 키워드가 없습니다.";
    optionKeywordList.appendChild(li);
    setKeywordStatus("");
    return;
  }

  keywords.forEach((keyword, idx) => {
    const li = document.createElement("li");

    const code = document.createElement("code");
    code.textContent = keyword;

    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "삭제";
    del.dataset.keywordIdx = String(idx);

    li.appendChild(code);
    li.appendChild(del);
    optionKeywordList.appendChild(li);
  });

  setKeywordStatus(`현재 ${keywords.length}개의 키워드가 차단 리스트에 등록되어 있습니다.`);
}

function refreshBlockedKeywordListFromStorage() {
  chrome.storage.sync.get({ blockedKeywords: [] }, ({ blockedKeywords }) => {
    renderKeywordList(blockedKeywords || []);
  });
}

function queueBlockedKeywordWrite(next) {
  const snapshot = normalizeKeywordList(next);
  blockedKeywordWritePending += 1;

  blockedKeywordWriteQueue = blockedKeywordWriteQueue.then(() => new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: "dcb.keywordSettings.patch", patch: { blockedKeywords: snapshot } }, (response) => {
      const failed = !!chrome.runtime?.lastError || !response?.ok;
      blockedKeywordWritePending = Math.max(0, blockedKeywordWritePending - 1);

      if (failed) {
        console.warn("[DCB] blockedKeywords save failed:", chrome.runtime.lastError?.message || response?.message || "unknown");
        blockedKeywordDeferredRefresh = true;
      }

      if (blockedKeywordWritePending === 0 && blockedKeywordDeferredRefresh) {
        blockedKeywordDeferredRefresh = false;
        refreshBlockedKeywordListFromStorage();
      }
      resolve();
    });
  }));
}

function saveKeywordList(mutator) {
  const list = blockedKeywordState.slice();
  mutator(list);

  const next = normalizeKeywordList(list);
  renderKeywordList(next);
  setKeywordStatus(`차단 키워드 ${next.length}개 저장 중...`);
  queueBlockedKeywordWrite(next);
}

function saveKeywordTargets() {
  const next = getKeywordTargetsFromUI();

  chrome.storage.sync.set(
    {
      keywordBlockTargets: next
    },
    () => {
      setKeywordStatus("키워드 차단 대상 설정 저장 완료");
    }
  );
}

function lockKeywordOptionUI(disabled) {
  document.getElementById("keywordBlockCategories").disabled = disabled;
  const nodes = [
    optionKeywordInput,
    optionAddKeywordBtn,
    keywordTargetListTitle,
    keywordTargetViewTitle,
    keywordTargetViewBody,
    keywordTargetComments
  ];

  nodes.forEach((el) => {
    if (!el) return;
    el.disabled = !!disabled;
    el.style.opacity = disabled ? 0.55 : 1;
  });
}

/* ───── 갤러리 차단 ───── */
function renderUser(ids) {
  if (!listEl) return;

  listEl.innerHTML = "";

  const vis = ids.map(norm).filter(Boolean);

  if (!vis.length) {
    listEl.innerHTML = '<p class="note">아직 추가된 갤러리가 없습니다.</p>';
    return;
  }

  vis.sort().forEach(id => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${id}</span>`;

    const del = document.createElement("button");
    del.textContent = "삭제";
    del.onclick = () =>
      chrome.storage.sync.get({ blockedIds: [] }, ({ blockedIds }) =>
        updateBlocked(blockedIds.filter(x => norm(x) !== id)));

    li.appendChild(del);
    listEl.appendChild(li);
  });
}

function renderRec(blocked) {
  if (!recList) return;

  recList.innerHTML = "";

  recommendedIds.forEach(id => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    const already = blocked.includes(id);

    btn.textContent = already ? "✓ 추가됨" : "추가";
    btn.disabled = already;
    btn.className = already ? "added" : "";

    if (!already) {
      btn.onclick = () => updateBlocked([...blocked, id]);
    }

    li.textContent = id + " ";
    li.appendChild(btn);
    recList.appendChild(li);
  });
}

const areaInputs = new Map();
let areaWrite = Promise.resolve();
function createAreaChoices(containerId, key, areas) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const inputs = new Map();
  areaInputs.set(key,inputs);
  for (const [name, selector] of areas) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    inputs.set(selector,input);
    label.append(input, ' '+name);
    container.append(label);
    input.addEventListener('change',()=>{
      const enabled = input.checked;
      input.disabled = true;
      areaWrite = areaWrite.then(async()=>{
        const values = await chrome.storage.sync.get({[key]:[]});
        const next = new Set(values[key]);
        if (enabled) next.add(selector);
        else next.delete(selector);
        await chrome.storage.sync.set({[key]:[...next]});
        input.checked = enabled;
      }).catch(()=>{
        input.checked = !enabled;
        alert('숨길 영역을 저장하지 못했습니다.');
      }).finally(()=>{input.disabled=false});
    });
  }
}

createAreaChoices('mainAreaChoices','removeSelectors',[
  '메인 뉴스','개념글','디시미디어','신설 갤러리','시간대별 인기글','실시간 베스트','실시간 베스트 더보기','인기 투표'
].map((name,i)=>[name,recSelectors[i]]));
createAreaChoices('searchAreaChoices','removeSelectorsSearch',[
  '다음 검색','추천 콘텐츠','실시간 베스트','뉴스 검색 결과','왼쪽 검색 결과 전체','오른쪽 검색 영역 전체'
].map((name,i)=>[name,recSearchSelectors[i]]));
createAreaChoices('galleryAreaChoices','removeSelectorsGall',[
  ['최근 방문 갤러리', '#top :is(#visit_history,#recently_gallery,.visit_history,.recently):not(.write_div *)'],
  ['오른쪽 사이드바', '#top > .wrap_inner > #container > .right_content'],
  ['갤러리 소개 이미지', '#container > .left_content .issue_wrap .img_contbox > .bgcover'],
  ...['하단 광고','오른쪽 추천','오른쪽 실시간 베스트','오른쪽 디시미디어','상단 개념글 추천'].map((name,i)=>[name,recGallSelectors[i]])
]);

function renderSel(arr, targetUl, key) {
  if (!targetUl) return;
  const inputs = areaInputs.get(key);
  if (inputs) {
    for (const [selector,input] of inputs) {
      if (!input.disabled) input.checked = arr.includes(selector);
    }
    arr = arr.filter(selector=>!inputs.has(selector));
  }

  targetUl.innerHTML = "";

  if (!arr.length) {
    targetUl.innerHTML = '<p class="note">추가로 지정한 영역이 없습니다.</p>';
    return;
  }

  arr.forEach(sel => {
    const li = document.createElement("li");
    const text = document.createElement('span');
    text.textContent = sel;
    li.append(text);

    const del = document.createElement("button");
    del.textContent = "삭제";
    del.onclick = () =>
      chrome.storage.sync.get({ [key]: [] }, store =>
        updateSel(store[key].filter(s => s !== sel), key, targetUl));

    li.appendChild(del);
    targetUl.appendChild(li);
  });
}

function updateBlocked(next) {
  const uniq = [...new Set(next.map(norm))];

  chrome.storage.sync.set({ blockedIds: uniq }, () => {
    renderUser(uniq);
    renderRec(uniq);
  });
}

function updateSel(list, key, targetUl) {
  const uniq = [...new Set(list.map(s => s.trim()).filter(Boolean))];

  chrome.storage.sync.set({ [key]: uniq }, () => {
    renderSel(uniq, targetUl, key);
  });
}

/* ───── 사용자 차단(UID) ───── */
function normalizeUserBlockTriggerMode(v) {
  return v === "contextMenu" ? "contextMenu" : "instant";
}

function applyOptionUserBlockHoverHintControl() {
  if (!userBlockHoverHintEl) return;

  const mode = normalizeUserBlockTriggerMode(userBlockTriggerModeState);
  const isInstantMode = mode === "instant";
  const disabled = !userBlockEnabledState;

  if (userBlockHoverHintRow) {
    userBlockHoverHintRow.style.display = isInstantMode ? "" : "none";
  }

  userBlockHoverHintEl.checked = isInstantMode && userBlockHoverHintEnabledState !== false;
  userBlockHoverHintEl.disabled = disabled || !isInstantMode;
  userBlockHoverHintEl.style.opacity = disabled ? 0.5 : 1;
  userBlockHoverHintEl.title = "우클릭 즉시 차단 모드에서만 표시됩니다.";
}

function updateOptionUserBlockModeGuide(mode) {
  const normalized = normalizeUserBlockTriggerMode(mode);

  if (optionUserBlockModeTitle) {
    optionUserBlockModeTitle.textContent = normalized === "contextMenu"
      ? "메뉴 방식: 우클릭 메뉴에서 차단 상태를 전환합니다."
      : "즉시 전환: 회원은 우클릭으로 전환하고, 비회원은 조건을 선택합니다.";
  }

  if (optionUserBlockModeText) {
    optionUserBlockModeText.innerHTML = normalized === "contextMenu"
      ? "<strong>닉네임, 갤로그 아이콘, 메모 버튼</strong> 위에서 우클릭한 뒤 브라우저 메뉴의 “이 사용자 차단/해제”를 누르세요. 같은 대상을 다시 실행하면 해제됩니다."
      : "<strong>닉네임, 갤로그 아이콘, 메모 버튼</strong> 위에서 우클릭하세요. 회원은 ID로, 비회원은 IP 또는 닉네임 조건을 선택해 차단하거나 해제합니다.";
  }

  if (optionUserBlockModeSub) {
    optionUserBlockModeSub.textContent = normalized === "contextMenu"
      ? "이 모드에서는 닉네임 안내 팝업을 표시하지 않습니다. 사용자 차단이 OFF여도 아래 목록의 차단 해제는 사용할 수 있습니다."
      : "글 제목, 본문, 댓글 내용 영역에서는 실행되지 않습니다. OFF 상태에서는 차단된 작성자 옆의 ‘차단됨 · 해제’ 버튼을 사용할 수 있습니다.";
  }
}

function lockUserBlockUI(disabled) {
  userBlockEnabledState = !disabled;

  const nodes = [uidInput, addUidBtn, userBlockTriggerModeEl];
  const op = disabled ? 0.5 : 1;

  nodes.forEach((el) => {
    if (!el) return;
    el.disabled = !!disabled;
    el.style.opacity = op;
  });

  applyOptionUserBlockHoverHintControl();
}

function renderUidList(uids) {
  if (!uidListEl) return;

  const list = Array.isArray(uids) ? uids : [];
  const currentTokens = Array.from(uidListEl.querySelectorAll("button[data-token]"), (button) => button.dataset.token || "");
  const currentButtonsHealthy = Array.from(uidListEl.querySelectorAll("button[data-token]"))
    .every((button) => !button.disabled && button.textContent === "차단 해제");
  const alreadyRendered = uidListEl.children.length > 0 && (
    (list.length === 0 && !!uidListEl.querySelector("li.note"))
    || (
      currentButtonsHealthy
      && currentTokens.length === list.length
      && currentTokens.every((token, index) => token === list[index])
    )
  );
  if (alreadyRendered) return;

  uidListEl.replaceChildren();

  if (!list.length) {
    const empty = document.createElement("li");
    empty.className = "note";
    empty.style.background = "transparent";
    empty.style.padding = "0";
    empty.textContent = "등록된 UID/IP/닉네임 차단 대상이 없습니다.";
    uidListEl.appendChild(empty);
    return;
  }

  list.forEach((uid) => {
    const li = document.createElement("li");
    const code = document.createElement("code");
    code.textContent = uid.startsWith("nick-exact:") ? uid.slice(11) + " (닉네임 정확 일치)" :
      uid.startsWith("nick:") ? uid.slice(5) + " (닉네임 일부 포함)" : uid;

    const del = document.createElement("button");
    del.type = "button";
    del.dataset.token = uid;
    del.textContent = "차단 해제";
    del.title = `${uid} 차단 해제`;
    del.setAttribute("aria-label", `${uid} 차단 해제`);

    li.append(code, del);
    uidListEl.appendChild(li);
  });
}

let uidListRefreshTimer = null;
let uidListMutationInFlight = false;
let uidListRefreshPending = false;

function finishUidListMutation() {
  uidListMutationInFlight = false;
  if (!uidListRefreshPending) return;
  uidListRefreshPending = false;
  refreshUidList(80);
}

function setOptionUserBlockStatus(text, isError = false) {
  if (!optionUserBlockStatus) return;
  optionUserBlockStatus.textContent = text || "";
  optionUserBlockStatus.style.color = isError ? "#ff8d8d" : "#9dd6a5";
}

async function getStoredUidList() {
  if (globalThis.DCBUserBlockStore?.getAllTokens) {
    const reader = DCBUserBlockStore.getAllTokensReadOnly || DCBUserBlockStore.getAllTokens;
    return reader();
  }

  const data = await chrome.storage.local.get({ blockedUids: [] });
  return Array.isArray(data.blockedUids) ? data.blockedUids : [];
}

function sendUserBlockMutation(type, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...payload }, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message || "확장 프로그램 연결 실패"));
        return;
      }
      resolve(result);
    });
  });
}

async function setStoredUidList(list) {
  const result = await sendUserBlockMutation("dcb.userBlockSetAll", { tokens: list });
  if (!result?.ok) throw new Error(result?.message || "사용자 차단 목록 저장 실패");
  return Array.isArray(result.tokens) ? result.tokens : [];
}

async function addStoredUidToken(token) {
  return sendUserBlockMutation("dcb.userBlockAdd", { token });
}

async function removeStoredUidToken(token) {
  return sendUserBlockMutation("dcb.userBlockRemove", { token });
}

function refreshUidList(delay = 0) {
  if (uidListRefreshTimer) clearTimeout(uidListRefreshTimer);

  uidListRefreshTimer = setTimeout(async () => {
    uidListRefreshTimer = null;

    try {
      renderUidList(await getStoredUidList());
    } catch (err) {
      console.warn("[DCB] uid list refresh failed", err);
    }
  }, delay);
}

/* ───── 이용자 메모 관리 ───── */
function setMemoStatus(text, isError = false) {
  if (!userMemoStatus) return;

  userMemoStatus.textContent = text || "";
  userMemoStatus.style.color = isError ? "#ff8d8d" : "#9dd6a5";
}

function normalizeImportedMemoObject(raw) {
  const source =
    raw && typeof raw === "object"
      ? (raw.userMemos && typeof raw.userMemos === "object" ? raw.userMemos : raw)
      : {};

  const next = {};

  Object.entries(source).forEach(([key, value]) => {
    if (!key || !value || typeof value !== "object") return;

    const memo = sanitizeText(value.memo, 80);
    if (!memo) return;

    next[String(key)] = {
      ...(["web","manual"].includes(value.source) ? { source: value.source, type: value.type, scope: value.scope, value: value.value, importedAt: value.importedAt } : {}),
      memo,
      color: isValidColor(value.color) ? value.color : "#999999",
      nickname: sanitizeText(value.nickname, 60),
      uid: sanitizeText(value.uid, 80),
      ip: sanitizeText(value.ip, 80),
      updatedAt: Number(value.updatedAt) || Date.now()
    };
  });

  return next;
}

function getUserMemos() {
  return new Promise((resolve) => {
    chrome.storage.local.get({ userMemos: {} }, ({ userMemos }) => {
      resolve(userMemos || {});
    });
  });
}

async function patchUserMemos(entries) {
  const result = await chrome.runtime.sendMessage({ type:"dcb.memoPatch", entries });
  if (!result?.ok) throw Error(result?.message || "메모 저장 실패");
}

function memoMatchesFilter(key, item, query) {
  if (!query) return true;

  const q = query.toLowerCase();

  const haystack = [
    key,
    item.nickname || "",
    item.uid || "",
    item.ip || "",
    item.memo || ""
  ].join(" ").toLowerCase();

  return haystack.includes(q);
}

async function renderMemoList() {
  if (!memoList) return;

  const all = await getUserMemos();
  const query = memoSearchInput ? memoSearchInput.value.trim() : "";

  const rows = Object.entries(all)
    .sort((a, b) => (Number(b[1].updatedAt) || 0) - (Number(a[1].updatedAt) || 0))
    .filter(([key, item]) => memoMatchesFilter(key, item, query));

  memoList.innerHTML = "";

  if (!rows.length) {
    const li = document.createElement("li");
    li.className = "memo-empty";
    li.textContent = query ? "검색 결과가 없습니다." : "저장된 이용자 메모가 없습니다.";
    memoList.appendChild(li);
    return;
  }

  rows.forEach(([key, item]) => {
    const li = document.createElement("li");
    li.className = "memo-card";

    const meta = document.createElement("div");
    meta.className = "memo-meta";

    const chips = [
      item.uid ? `아이디: ${item.uid}` : "",
      item.ip ? `아이피: ${item.ip}` : "",
      item.nickname ? `닉네임: ${item.nickname}` : "",
      `저장키: ${key}`,
      `수정: ${formatDate(item.updatedAt)}`
    ].filter(Boolean);

    chips.forEach((text) => {
      const chip = document.createElement("span");
      chip.className = "memo-chip";
      chip.textContent = text;
      meta.appendChild(chip);
    });

    const textarea = document.createElement("textarea");
    textarea.value = item.memo || "";

    const bottom = document.createElement("div");
    bottom.className = "memo-bottom";

    const color = document.createElement("input");
    color.type = "color";
    color.className = "memo-color";
    color.value = isValidColor(item.color) ? item.color : "#999999";

    const actions = document.createElement("div");
    actions.className = "memo-actions";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.textContent = "저장";

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.textContent = "삭제";

    saveBtn.addEventListener("click", async () => {
      const memo = sanitizeText(textarea.value, 80);
      if (!memo) {
        await patchUserMemos([[key,null]]);
        setMemoStatus(`빈 메모는 삭제 처리됨 · ${key}`);
        renderMemoList();
        return;
      }

      const updated = {
        memo,
        color: isValidColor(color.value) ? color.value : "#999999",
        nickname: sanitizeText(item.nickname, 60),
        uid: sanitizeText(item.uid, 80),
        ip: sanitizeText(item.ip, 80),
        updatedAt: Date.now()
      };

      await patchUserMemos([[key,updated]]);
      setMemoStatus(`저장 완료 · ${key}`);
      renderMemoList();
    });

    deleteBtn.addEventListener("click", async () => {
      await patchUserMemos([[key,null]]);
      setMemoStatus(`삭제 완료 · ${key}`);
      renderMemoList();
    });

    actions.appendChild(saveBtn);
    actions.appendChild(deleteBtn);

    bottom.appendChild(color);
    bottom.appendChild(actions);

    li.appendChild(meta);
    li.appendChild(textarea);
    li.appendChild(bottom);

    memoList.appendChild(li);
  });
}

function createKeywordImeGuard() {
  let composing = false;
  let pendingEnter = false;
  let lastCompositionEndAt = 0;

  return {
    start() { composing = true; },
    end(onCommitted) {
      composing = false;
      lastCompositionEndAt = Date.now();
      if (!pendingEnter) return;

      pendingEnter = false;
      setTimeout(() => onCommitted?.(), 0);
    },
    handleEnter(event, onCommitted) {
      if (event.key !== "Enter") return false;

      if (composing || event.isComposing || event.keyCode === 229 || event.which === 229) {
        // IME 확정용 Enter라면 조합이 끝난 다음 완성된 input.value를 등록한다.
        pendingEnter = true;
        return true;
      }

      if (Date.now() - lastCompositionEndAt < 100) {
        // compositionend 직후 따라오는 동일 Enter 이벤트의 중복 등록을 막는다.
        return true;
      }

      event.preventDefault();
      onCommitted?.();
      return true;
    }
  };
}

/* ───── 이벤트: 키워드 차단 ───── */
if (optionKeywordBlockEnabled) {
  optionKeywordBlockEnabled.addEventListener("change", (e) => {
    const on = !!e.target.checked;

    lockKeywordOptionUI(!on);

    chrome.storage.sync.set(
      {
        keywordBlockEnabled: on
      },
      () => {
        setKeywordStatus(
          on ? "키워드 차단 모드가 켜졌습니다." : "키워드 차단 모드가 꺼졌습니다."
        );
      }
    );
  });
}

if (optionAddKeywordBtn && optionKeywordInput) {
  const imeGuard = createKeywordImeGuard();

  optionAddKeywordBtn.addEventListener("click", () => {
    const keyword = sanitizeKeyword(optionKeywordInput.value);

    if (!keyword) {
      setKeywordStatus("추가할 키워드를 입력하세요.", true);
      return;
    }

    saveKeywordList((list) => {
      list.push(keyword);
    });

    optionKeywordInput.value = "";
    optionKeywordInput.focus();
  });

  optionKeywordInput.addEventListener("compositionstart", () => imeGuard.start());
  optionKeywordInput.addEventListener("compositionend", () => {
    imeGuard.end(() => optionAddKeywordBtn.click());
  });
  optionKeywordInput.addEventListener("keydown", (e) => {
    imeGuard.handleEnter(e, () => optionAddKeywordBtn.click());
  });
}

if (optionKeywordList) {
  optionKeywordList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-keyword-idx]");
    if (!btn) return;

    const idx = Number(btn.dataset.keywordIdx);

    saveKeywordList((list) => {
      list.splice(idx, 1);
    });
  });
}

[
  keywordTargetListTitle,
  keywordTargetViewTitle,
  keywordTargetViewBody,
  keywordTargetComments
].forEach((el) => {
  if (!el) return;
  el.addEventListener("change", saveKeywordTargets);
});

/* ───── 이벤트: 백업/복원 ───── */
if (exportBtn) {
  exportBtn.onclick = () => exportSettings();
}

if (importBtn && importFileEl) {
  importBtn.onclick = () => importFileEl.click();

  importFileEl.onchange = () => {
    const [file] = importFileEl.files || [];
    importSettingsFromFile(file);
    importFileEl.value = "";
  };
}

/* ───── 이벤트: 갤러리 차단 ───── */
if (addBtn && newIdInput) {
  addBtn.onclick = () => {
    const id = norm(newIdInput.value);
    if (!id) return;

    chrome.storage.sync.get({ blockedIds: [] }, ({ blockedIds }) => {
      if (!blockedIds.map(norm).includes(id)) {
        updateBlocked([...blockedIds, id]);
      }

      newIdInput.value = "";
    });
  };

  newIdInput.addEventListener("keyup", e => {
    if (e.key === "Enter") addBtn.onclick();
  });
}

if (addAllRec) {
  addAllRec.onclick = () =>
    chrome.storage.sync.get({ blockedIds: [] }, ({ blockedIds }) =>
      updateBlocked([...new Set([...blockedIds, ...recommendedIds])]));
}

/* ───── 이벤트: 메인 페이지 셀렉터 ───── */
if (addSelBtn && newSel) {
  addSelBtn.onclick = () => {
    const sel = newSel.value.trim();
    if (!sel) return;

    chrome.storage.sync.get({ removeSelectors: [] }, ({ removeSelectors }) => {
      if (!removeSelectors.includes(sel)) {
        updateSel([...removeSelectors, sel], "removeSelectors", selList);
      }

      newSel.value = "";
    });
  };

  newSel.addEventListener("keyup", e => {
    if (e.key === "Enter") addSelBtn.onclick();
  });
}

if (addRecSel) {
  addRecSel.onclick = () =>
    chrome.storage.sync.get({ removeSelectors: [] }, ({ removeSelectors }) =>
      updateSel([...new Set([...removeSelectors, ...recSelectors])], "removeSelectors", selList));
}

/* ───── 이벤트: 갤러리 페이지 셀렉터 ───── */
if (addGallSelBtn && newGallSel) {
  addGallSelBtn.onclick = () => {
    const sel = newGallSel.value.trim();
    if (!sel) return;

    chrome.storage.sync.get({ removeSelectorsGall: [] }, ({ removeSelectorsGall }) => {
      if (!removeSelectorsGall.includes(sel)) {
        updateSel([...removeSelectorsGall, sel], "removeSelectorsGall", gallSelList);
      }

      newGallSel.value = "";
    });
  };

  newGallSel.addEventListener("keyup", e => {
    if (e.key === "Enter") addGallSelBtn.onclick();
  });
}

if (addRecGallSel) {
  addRecGallSel.onclick = () =>
    chrome.storage.sync.get({ removeSelectorsGall: [] }, ({ removeSelectorsGall }) =>
      updateSel([...new Set([...removeSelectorsGall, ...recGallSelectors])], "removeSelectorsGall", gallSelList));
}

/* ───── 이벤트: 검색 페이지 셀렉터 ───── */
if (addSearchSelBtn && newSearchSel) {
  addSearchSelBtn.onclick = () => {
    const sel = newSearchSel.value.trim();
    if (!sel) return;

    chrome.storage.sync.get({ removeSelectorsSearch: [] }, ({ removeSelectorsSearch }) => {
      if (!removeSelectorsSearch.includes(sel)) {
        updateSel([...removeSelectorsSearch, sel], "removeSelectorsSearch", searchSelList);
      }

      newSearchSel.value = "";
    });
  };

  newSearchSel.addEventListener("keyup", e => {
    if (e.key === "Enter") addSearchSelBtn.onclick();
  });
}

if (addRecSearchSel) {
  addRecSearchSel.onclick = () =>
    chrome.storage.sync.get({ removeSelectorsSearch: [] }, ({ removeSelectorsSearch }) =>
      updateSel([...new Set([...removeSelectorsSearch, ...recSearchSelectors])], "removeSelectorsSearch", searchSelList));
}

/* ───── 이벤트: 사용자 차단 ───── */
if (userBlockEl) {
  userBlockEl.addEventListener("change", e => {
    const on = !!e.target.checked;
    lockUserBlockUI(!on);
    chrome.storage.sync.set({ userBlockEnabled: on });
  });
}

if (userBlockTriggerModeEl) {
  userBlockTriggerModeEl.addEventListener("change", e => {
    const mode = normalizeUserBlockTriggerMode(e.target.value);
    userBlockTriggerModeState = mode;
    updateOptionUserBlockModeGuide(mode);
    applyOptionUserBlockHoverHintControl();
    chrome.storage.sync.set({ userBlockTriggerMode: mode });
  });
}

if (userBlockHoverHintEl) {
  userBlockHoverHintEl.addEventListener("change", e => {
    userBlockHoverHintEnabledState = !!e.target.checked;
    chrome.storage.sync.set({ userBlockHoverHintEnabled: userBlockHoverHintEnabledState });
  });
}

if (addUidBtn && uidInput) {
  addUidBtn.addEventListener("click", async () => {
    const v = sanitizeUid(uidInput.value);
    if (!v || uidListMutationInFlight) return;

    uidListMutationInFlight = true;
    addUidBtn.disabled = true;

    try {
      const result = await addStoredUidToken(v);
      if (!result?.ok) throw new Error(result?.message || "사용자 차단 추가 실패");
      renderUidList(await getStoredUidList());
      setOptionUserBlockStatus(result.added ? `${v} 차단 설정을 저장했습니다.` : `${v}은(는) 이미 차단 목록에 있습니다.`);
      uidInput.value = "";
    } catch (err) {
      console.warn("[DCB] uid list save failed", err);
      setOptionUserBlockStatus("사용자 차단 목록을 저장하지 못했습니다. 확장 프로그램을 다시 로드한 뒤 시도해 주세요.", true);
    } finally {
      finishUidListMutation();
      addUidBtn.disabled = !userBlockEnabledState;
      uidInput.focus();
    }
  });

  uidInput.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      addUidBtn.click();
    }
  });
}

if (uidListEl) {
  uidListEl.addEventListener("click", async e => {
    const btn = e.target.closest("button[data-token]");
    if (!btn || uidListMutationInFlight) return;

    const token = btn.dataset.token || "";
    const buttonIndex = Array.from(uidListEl.querySelectorAll("button[data-token]")).indexOf(btn);
    uidListMutationInFlight = true;
    btn.disabled = true;
    btn.textContent = "해제 중…";

    try {
      const result = await removeStoredUidToken(token);
      if (!result?.ok) throw new Error(result?.message || "차단 해제 실패");
      renderUidList(await getStoredUidList());
      setOptionUserBlockStatus(result.removed ? `${token} 차단을 해제했습니다.` : `${token}은(는) 이미 해제되어 있습니다.`);
      const remainingButtons = uidListEl.querySelectorAll("button[data-token]");
      const nextButton = remainingButtons[Math.min(Math.max(buttonIndex, 0), remainingButtons.length - 1)];
      if (nextButton) nextButton.focus();
      else userBlockEl?.focus();
    } catch (err) {
      console.warn("[DCB] uid unblock failed", err);
      btn.disabled = false;
      btn.textContent = "차단 해제";
      setOptionUserBlockStatus("사용자 차단을 해제하지 못했습니다. 확장 프로그램을 다시 로드한 뒤 시도해 주세요.", true);
    } finally {
      finishUidListMutation();
    }
  });
}

/* ───── 이벤트: 접근 차단/자동 새로고침/표시 옵션 ───── */
if (galleryBlockEnabledEl) {
  galleryBlockEnabledEl.addEventListener("change", (e) => {
    const on = !!e.target.checked;
    chrome.storage.sync.set({ galleryBlockEnabled: on, enabled: on });
  });
}

if (builtinDcbestBlockEnabledEl) {
  builtinDcbestBlockEnabledEl.addEventListener("change", (e) => {
    chrome.storage.sync.set({ builtinDcbestBlockEnabled: !!e.target.checked });
  });
}

if (blockModeEl) {
  blockModeEl.addEventListener("change", (e) => {
    const mode = e.target.value;
    chrome.storage.sync.set({ blockMode: mode });
    updateBlockModeHint(mode);
  });
}

if (quickBlockButtonPositionEl) {
  const onQuickBlockPositionInput = (e) => saveQuickBlockButtonPosition(e.target.value);
  quickBlockButtonPositionEl.addEventListener("change", onQuickBlockPositionInput);
  quickBlockButtonPositionEl.addEventListener("input", onQuickBlockPositionInput);
}

if (delayNumEl) {
  delayNumEl.addEventListener("input", (e) => updateDelay(e.target.value));
}

if (delayRangeEl) {
  delayRangeEl.addEventListener("input", (e) => updateDelay(e.target.value));
}

if (autoRefreshEnabledEl) {
  autoRefreshEnabledEl.addEventListener("change", (e) => {
    chrome.storage.sync.set({ autoRefreshEnabled: !!e.target.checked });
  });
}

if (autoRefreshIntervalNumEl) {
  autoRefreshIntervalNumEl.addEventListener("input", (e) => updateAutoRefreshInterval(e.target.value));
}

if (autoRefreshIntervalRangeEl) {
  autoRefreshIntervalRangeEl.addEventListener("input", (e) => updateAutoRefreshInterval(e.target.value));
}

if (toggleHideMainEl) {
  toggleHideMainEl.addEventListener("change", (e) => {
    chrome.storage.sync.set({ hideMainEnabled: !!e.target.checked });
  });
}

if (toggleHideGallEl) {
  toggleHideGallEl.addEventListener("change", (e) => {
    chrome.storage.sync.set({ hideGallEnabled: !!e.target.checked });
  });
}

if (toggleHideSearchEl) {
  toggleHideSearchEl.addEventListener("change", (e) => {
    chrome.storage.sync.set({ hideSearchEnabled: !!e.target.checked });
  });
}

if (toggleUidBadgeEl) {
  toggleUidBadgeEl.addEventListener("change", (e) => {
    chrome.storage.sync.set({ showUidBadge: !!e.target.checked });
  });
}

if (showMemberIpInfoEl) {
  showMemberIpInfoEl.addEventListener("change", (e) => {
    chrome.storage.sync.set({ showMemberIpInfo: !!e.target.checked });
  });
}

contentCenteringEl?.addEventListener("change", () => {
  chrome.storage.sync.set({ contentCenteringEnabled: contentCenteringEl.checked });
});
if (compactListEnabledEl) {
  compactListEnabledEl.addEventListener("change", (e) => {
    chrome.storage.sync.set({ compactListEnabled: !!e.target.checked });
  });
}

if (userMemoEnabledEl) {
  userMemoEnabledEl.addEventListener("change", (e) => {
    chrome.storage.sync.set({ userMemoEnabled: !!e.target.checked });
  });
}

/* ───── 이벤트: 댓글/미리보기/비회원 ───── */
if (hideCommentEl) {
  hideCommentEl.addEventListener("change", e => {
    chrome.storage.sync.set({ hideComment: !!e.target.checked });
  });
}

const optionalControls = ['repeatCommentsEnabled', 'repeatCommentsCount', 'repeatCommentsLength',
  'autoRefreshAdaptive', 'autoRefreshPauseOnInteraction', 'autoRefreshNewPosts', 'autoRefreshPartialPaging', 'previewCommentBadges', 'previewRelativeTime']
  .map(id => document.getElementById(id)).filter(Boolean);

function validOptionalValue(input, value) {
  return input.type === 'checkbox' ? typeof value === 'boolean'
    : Number.isInteger(value) && value >= Number(input.min) && value <= Number(input.max);
}

function displayOptionalControl(input, value) {
  if (input.type === 'checkbox') {
    input.checked = value === true;
  } else {
    input.value = validOptionalValue(input,value) ? value : BACKUP_DEFAULTS[input.id];
  }
}

for (const input of optionalControls) {
  input.addEventListener('change', async () => {
    const value = input.type === 'checkbox' ? input.checked : input.valueAsNumber;
    if (!validOptionalValue(input,value)) {
      input.reportValidity();
      return;
    }
    try {
      await chrome.storage.sync.set({[input.id]:value});
    } catch {
      const stored = await chrome.storage.sync.get(input.id);
      displayOptionalControl(input, stored[input.id]);
      alert('설정을 저장하지 못했습니다.');
    }
  });
}

if (hideImgCommentEl) {
  hideImgCommentEl.addEventListener("change", e => {
    chrome.storage.sync.set({ hideImgComment: !!e.target.checked });
  });
}

if (hideDcconEl) {
  hideDcconEl.addEventListener("change", e => {
    chrome.storage.sync.set({ hideDccon: !!e.target.checked });
  });
}

if (hideTextConEl) {
  hideTextConEl.addEventListener("change", e => {
    chrome.storage.sync.set({ hideTextCon: !!e.target.checked });
  });
}

if (previewLiteEnabledEl) {
  previewLiteEnabledEl.addEventListener("change", e => {
    chrome.storage.sync.set({ previewLiteEnabled: !!e.target.checked });
  });
}

if (previewEnabledEl) {
  previewEnabledEl.addEventListener("change", e => {
    chrome.storage.sync.set({ previewEnabled: !!e.target.checked });
  });
}

if (readPostsHighlightEnabledEl) {
  readPostsHighlightEnabledEl.addEventListener("change", e => {
    const enabled = !!e.target.checked;
    readPostsHighlightEnabledEl.checked = enabled;
    if (readPostsHighlightController) readPostsHighlightController.save(enabled);
    else {
      UI_SETTINGS_CACHE?.merge?.({ readPostsHighlightEnabled: enabled });
      chrome.storage.sync.set({ readPostsHighlightEnabled: enabled });
    }
  });
}

if (hideAnonymousEl) {
  hideAnonymousEl.addEventListener("change", e => {
    chrome.storage.sync.set({ hideAnonymousEnabled: !!e.target.checked });
  });
}

if (hideForeignIpEl) {
  hideForeignIpEl.addEventListener("change", e => {
    chrome.storage.sync.set({ hideForeignIpEnabled: !!e.target.checked });
  });
}

if (gamemecaBlockEnabledEl) {
  gamemecaBlockEnabledEl.addEventListener("change", e => {
    chrome.storage.sync.set({ gamemecaBlockEnabled: !!e.target.checked });
  });
}

if (doryBlockEnabledEl) {
  doryBlockEnabledEl.addEventListener("change", e => {
    chrome.storage.sync.set({ doryBlockEnabled: !!e.target.checked });
  });
}

if (noticeBlockEnabledEl) {
  noticeBlockEnabledEl.addEventListener("change", e => {
    chrome.storage.sync.set({ noticeBlockEnabled: !!e.target.checked });
  });
}

/* ───── 이벤트: 다크모드 ───── */
if (optionDcThemeRefresh) {
  optionDcThemeRefresh.addEventListener("click", () => {
    clearOptionDcThemeLock();
    refreshOptionDcThemeState();
  });
}

if (optionDcDarkModeToggle) {
  optionDcDarkModeToggle.addEventListener("change", (e) => {
    if (optionDcThemeApplying) {
      if (shouldKeepOptionDcThemeState()) setChecked(optionDcDarkModeToggle, optionDcThemeOptimisticState);
      return;
    }

    const requested = !!e.target.checked;
    const seq = ++optionDcThemeSeq;
    lockOptionDcThemeUi(requested, 2600);
    setOptionDcThemeBusy(true);
    setOptionDcThemeStatus(requested ? "Switching to dark…" : "Switching to light…");

    sendOptionDcThemeMessage({ type: "DCB_DC_THEME_SET_STATE", enabled: requested }, (state, error, tab) => {
      if (seq !== optionDcThemeSeq) return;
      setOptionDcThemeBusy(false);

      if (!state || !state.available) {
        if (isDcInsideTab(tab)) {
          applyOptionDcThemeUi(requested);
          window.setTimeout(() => {
            if (seq === optionDcThemeSeq) clearOptionDcThemeLock();
          }, 2600);
          return;
        }

        clearOptionDcThemeLock();
        setChecked(optionDcDarkModeToggle, false);
        setOptionDcThemeStatus("Open a DC tab first", false);
        return;
      }

      const isDark = typeof state.requestedState === "boolean" ? !!state.requestedState : requested;
      applyOptionDcThemeUi(isDark);
      window.setTimeout(() => {
        if (seq === optionDcThemeSeq) clearOptionDcThemeLock();
      }, 2600);
    });
  });
}

/* ───── 이벤트: 메모 관리 ───── */
if (memoSearchInput) {
  memoSearchInput.addEventListener("input", () => {
    renderMemoList();
  });
}

if (refreshMemoListBtn) {
  refreshMemoListBtn.addEventListener("click", () => {
    renderMemoList();
    setMemoStatus("목록 새로고침 완료");
  });
}

if (exportUserMemoBtn) {
  exportUserMemoBtn.addEventListener("click", async () => {
    const userMemos = await getUserMemos();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");

    downloadJson(`dcb-user-memos-${stamp}.json`, {
      version: 1,
      exportedAt: new Date().toISOString(),
      userMemos
    });

    setMemoStatus(`내보내기 완료 · ${Object.keys(userMemos).length}건`);
  });
}

if (importUserMemoBtn && importUserMemoFile) {
  importUserMemoBtn.addEventListener("click", () => {
    importUserMemoFile.click();
  });

  importUserMemoFile.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const imported = normalizeImportedMemoObject(parsed);
      await patchUserMemos(Object.entries(imported));

      setMemoStatus(`가져오기 완료 · ${Object.keys(imported).length}건 반영`);
      renderMemoList();
    } catch (err) {
      console.error("[DCB] memo import failed", err);
      setMemoStatus("가져오기 실패 · JSON 형식을 확인해 주세요.", true);
    } finally {
      importUserMemoFile.value = "";
    }
  });
}

/* ───── 초기 로드 ───── */
function applyOptionsSettings(conf = {}, { refreshAsync = true } = {}) {
  for (const input of optionalControls) displayOptionalControl(input, conf[input.id]);
  let {
    blockedIds = [],
    removeSelectors = [],
    removeSelectorsGall = [],
    removeSelectorsSearch = [],
    userBlockEnabled = true,
    userBlockTriggerMode = "instant",
    userBlockHoverHintEnabled = true,
    enabled = true,
    galleryBlockEnabled,
    builtinDcbestBlockEnabled = true,
    blockMode = "smart",
    quickBlockButtonPosition = "right-top",
    autoRefreshEnabled = false,
    autoRefreshInterval = 60,
    delay = 5,
    hideMainEnabled = true,
    hideGallEnabled = true,
    hideSearchEnabled = true,
    showUidBadge = false,
    showMemberIpInfo = true,
    compactListEnabled = false,
    userMemoEnabled = false,
    hideComment = false,
    hideImgComment = false,
    hideDccon = false,
    hideTextCon = false,
    previewEnabled = true,
    previewLiteEnabled = true,
    readPostsHighlightEnabled = true,
    hideAnonymousEnabled = false,
    hideForeignIpEnabled = false,
    gamemecaBlockEnabled = true,
    doryBlockEnabled = true,
    noticeBlockEnabled = true,
    hideDCGray,
    keywordBlockEnabled = false,
    blockedKeywords = [],
    keywordBlockTargets = KEYWORD_DEFAULT_TARGETS
  } = conf;

  if (typeof userBlockEnabled !== "boolean" && typeof hideDCGray === "boolean") {
    userBlockEnabled = hideDCGray;
  }

  renderUser((blockedIds || []).map(norm));
  renderRec((blockedIds || []).map(norm));
  renderSel(removeSelectors || [], selList, "removeSelectors");
  renderSel(removeSelectorsGall || [], gallSelList, "removeSelectorsGall");
  renderSel(removeSelectorsSearch || [], searchSelList, "removeSelectorsSearch");

  userBlockEnabledState = userBlockEnabled !== false;
  userBlockTriggerModeState = normalizeUserBlockTriggerMode(userBlockTriggerMode);
  userBlockHoverHintEnabledState = userBlockHoverHintEnabled !== false;

  if (userBlockEl) userBlockEl.checked = userBlockEnabledState;
  if (userBlockTriggerModeEl) userBlockTriggerModeEl.value = userBlockTriggerModeState;
  updateOptionUserBlockModeGuide(userBlockTriggerModeState);
  lockUserBlockUI(!userBlockEnabledState);

  setChecked(galleryBlockEnabledEl, getGalleryBlockEnabled({ galleryBlockEnabled, enabled }));
  setChecked(builtinDcbestBlockEnabledEl, builtinDcbestBlockEnabled !== false);
  setValue(blockModeEl, blockMode || "smart");
  setValue(quickBlockButtonPositionEl, normalizeQuickBlockPosition(quickBlockButtonPosition));
  updateBlockModeHint(blockMode || "smart");
  setChecked(autoRefreshEnabledEl, autoRefreshEnabled);
  setValue(autoRefreshIntervalNumEl, autoRefreshInterval);
  setValue(autoRefreshIntervalRangeEl, autoRefreshInterval);
  setValue(delayNumEl, delay);
  setValue(delayRangeEl, delay);
  setChecked(toggleHideMainEl, hideMainEnabled);
  setChecked(toggleHideGallEl, hideGallEnabled);
  setChecked(toggleHideSearchEl, hideSearchEnabled);
  setChecked(toggleUidBadgeEl, showUidBadge);
  setChecked(showMemberIpInfoEl, showMemberIpInfo);
  setChecked(compactListEnabledEl, compactListEnabled);
  setChecked(contentCenteringEl, conf.contentCenteringEnabled === true);
  setChecked(userMemoEnabledEl, userMemoEnabled);

  if (hideCommentEl) hideCommentEl.checked = !!hideComment;
  if (hideImgCommentEl) hideImgCommentEl.checked = !!hideImgComment;
  if (hideDcconEl) hideDcconEl.checked = !!hideDccon;
  if (hideTextConEl) hideTextConEl.checked = !!hideTextCon;
  if (previewEnabledEl) previewEnabledEl.checked = !!previewEnabled;
  if (previewLiteEnabledEl) {
    previewLiteEnabledEl.checked = previewLiteEnabled !== false;
    previewLiteEnabledEl.disabled = previewEnabled === false;
  }
  if (readPostsHighlightController) {
    readPostsHighlightController.render(readPostsHighlightEnabled !== false);
  } else if (readPostsHighlightEnabledEl) {
    readPostsHighlightEnabledEl.checked = readPostsHighlightEnabled !== false;
  }
  if (hideAnonymousEl) hideAnonymousEl.checked = !!hideAnonymousEnabled;
  if (hideForeignIpEl) hideForeignIpEl.checked = !!hideForeignIpEnabled;
  if (gamemecaBlockEnabledEl) gamemecaBlockEnabledEl.checked = gamemecaBlockEnabled !== false;
  if (doryBlockEnabledEl) doryBlockEnabledEl.checked = doryBlockEnabled !== false;
  if (noticeBlockEnabledEl) noticeBlockEnabledEl.checked = noticeBlockEnabled !== false;

  if (optionKeywordBlockEnabled) {
    optionKeywordBlockEnabled.checked = !!keywordBlockEnabled;
    lockKeywordOptionUI(!keywordBlockEnabled);
  }

  renderKeywordTargets(keywordBlockTargets || KEYWORD_DEFAULT_TARGETS);
  renderKeywordList(blockedKeywords || []);

  if (refreshAsync) {
    refreshUidList();
    refreshQuickBlockButtonPositionControl();
    refreshOptionDcThemeState();
  }
}

const instantSettings = UI_SETTINGS_CACHE?.read?.(BACKUP_DEFAULTS) || BACKUP_DEFAULTS;
applyOptionsSettings(instantSettings, { refreshAsync: false });

function finishInitialSettingsLoad(conf = {}) {
  const merged = { ...BACKUP_DEFAULTS, ...(conf || {}) };
  if (typeof merged.userBlockEnabled !== "boolean" && typeof merged.hideDCGray === "boolean") {
    merged.userBlockEnabled = merged.hideDCGray;
    chrome.storage.sync.set({ userBlockEnabled: merged.userBlockEnabled });
  }

  UI_SETTINGS_CACHE?.merge?.(merged);
  applyOptionsSettings(merged, { refreshAsync: true });
}

if (UI_SETTINGS_CACHE?.ready) {
  UI_SETTINGS_CACHE.ready.then(finishInitialSettingsLoad).catch(() => {
    applyOptionsSettings(instantSettings, { refreshAsync: true });
  });
} else {
  chrome.storage.sync.get(BACKUP_DEFAULTS, finishInitialSettingsLoad);
}

renderMemoList();

/* 다른 탭/팝업 변경 반영 */
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && globalThis.DCBUserBlockStore?.isRelevantChange?.(changes)) {
    if (uidListMutationInFlight) uidListRefreshPending = true;
    else refreshUidList(80);
    return;
  }

  if (area === "sync") {
    if (changes.blockedIds) {
      const ids = (changes.blockedIds.newValue || []).map(norm);
      renderUser(ids);
      renderRec(ids);
    }

    if (changes.removeSelectors) {
      renderSel(changes.removeSelectors.newValue || [], selList, "removeSelectors");
    }

    if (changes.removeSelectorsGall) {
      renderSel(changes.removeSelectorsGall.newValue || [], gallSelList, "removeSelectorsGall");
    }

    if (changes.removeSelectorsSearch) {
      renderSel(changes.removeSelectorsSearch.newValue || [], searchSelList, "removeSelectorsSearch");
    }

    if (changes.userBlockEnabled && userBlockEl) {
      userBlockEnabledState = changes.userBlockEnabled.newValue !== false;
      userBlockEl.checked = userBlockEnabledState;
      lockUserBlockUI(!userBlockEnabledState);
    }

    if (changes.userBlockTriggerMode) {
      const mode = normalizeUserBlockTriggerMode(changes.userBlockTriggerMode.newValue);
      userBlockTriggerModeState = mode;
      if (userBlockTriggerModeEl) userBlockTriggerModeEl.value = mode;
      updateOptionUserBlockModeGuide(mode);
      applyOptionUserBlockHoverHintControl();
    }

    if (changes.userBlockHoverHintEnabled && userBlockHoverHintEl) {
      userBlockHoverHintEnabledState = changes.userBlockHoverHintEnabled.newValue !== false;
      applyOptionUserBlockHoverHintControl();
    }

    if (changes.blockedUids) {
      refreshUidList();
    }

    if (changes.builtinDcbestBlockEnabled && builtinDcbestBlockEnabledEl) {
      setChecked(builtinDcbestBlockEnabledEl, changes.builtinDcbestBlockEnabled.newValue !== false);
    }

    if ((changes.galleryBlockEnabled || changes.enabled) && galleryBlockEnabledEl) {
      chrome.storage.sync.get({ galleryBlockEnabled: undefined, enabled: true }, (conf) => {
        setChecked(galleryBlockEnabledEl, getGalleryBlockEnabled(conf));
      });
    }

    if (changes.blockMode) {
      setValue(blockModeEl, changes.blockMode.newValue);
      updateBlockModeHint(changes.blockMode.newValue || "smart");
    }

    if (changes.quickBlockButtonPosition || changes.quickBlockButtonPositionSavedAt) {
      refreshQuickBlockButtonPositionControl();
    }

    if (changes.delay) {
      setValue(delayNumEl, changes.delay.newValue);
      setValue(delayRangeEl, changes.delay.newValue);
    }

    if (changes.autoRefreshEnabled) {
      setChecked(autoRefreshEnabledEl, changes.autoRefreshEnabled.newValue);
    }

    if (changes.autoRefreshInterval) {
      setValue(autoRefreshIntervalNumEl, changes.autoRefreshInterval.newValue);
      setValue(autoRefreshIntervalRangeEl, changes.autoRefreshInterval.newValue);
    }

    if (changes.hideMainEnabled) setChecked(toggleHideMainEl, changes.hideMainEnabled.newValue);
    if (changes.hideGallEnabled) setChecked(toggleHideGallEl, changes.hideGallEnabled.newValue);
    if (changes.hideSearchEnabled) setChecked(toggleHideSearchEl, changes.hideSearchEnabled.newValue);
    if (changes.showUidBadge) setChecked(toggleUidBadgeEl, changes.showUidBadge.newValue);
    if (changes.showMemberIpInfo) setChecked(showMemberIpInfoEl, changes.showMemberIpInfo.newValue);
    if (changes.compactListEnabled) setChecked(compactListEnabledEl, changes.compactListEnabled.newValue);
    if (changes.contentCenteringEnabled) setChecked(contentCenteringEl, changes.contentCenteringEnabled.newValue === true);
    if (changes.userMemoEnabled) setChecked(userMemoEnabledEl, changes.userMemoEnabled.newValue);

    if (changes.hideComment && hideCommentEl) {
      hideCommentEl.checked = !!changes.hideComment.newValue;
    }

    for (const input of optionalControls) {
      if (changes[input.id]) displayOptionalControl(input, changes[input.id].newValue);
    }
    if (changes.hideImgComment && hideImgCommentEl) {
      hideImgCommentEl.checked = !!changes.hideImgComment.newValue;
    }

    if (changes.hideDccon && hideDcconEl) {
      hideDcconEl.checked = !!changes.hideDccon.newValue;
    }

    if (changes.hideTextCon && hideTextConEl) {
      hideTextConEl.checked = !!changes.hideTextCon.newValue;
    }

    if (changes.previewLiteEnabled && previewLiteEnabledEl) previewLiteEnabledEl.checked = changes.previewLiteEnabled.newValue !== false;
    if (changes.previewEnabled && previewLiteEnabledEl) previewLiteEnabledEl.disabled = changes.previewEnabled.newValue === false;
    if (changes.previewEnabled && previewEnabledEl) {
      previewEnabledEl.checked = changes.previewEnabled.newValue !== false;
    }

    if (changes.readPostsHighlightEnabled) {
      if (readPostsHighlightController) {
        readPostsHighlightController.applyChange(changes.readPostsHighlightEnabled);
      } else if (readPostsHighlightEnabledEl) {
        readPostsHighlightEnabledEl.checked = changes.readPostsHighlightEnabled.newValue !== false;
      }
    }

    if (changes.hideAnonymousEnabled && hideAnonymousEl) {
      hideAnonymousEl.checked = !!changes.hideAnonymousEnabled.newValue;
    }
    if (changes.hideForeignIpEnabled && hideForeignIpEl) {
      hideForeignIpEl.checked = !!changes.hideForeignIpEnabled.newValue;
    }

    if (changes.gamemecaBlockEnabled && gamemecaBlockEnabledEl) {
      gamemecaBlockEnabledEl.checked = changes.gamemecaBlockEnabled.newValue !== false;
    }

    if (changes.doryBlockEnabled && doryBlockEnabledEl) {
      doryBlockEnabledEl.checked = changes.doryBlockEnabled.newValue !== false;
    }

    if (changes.noticeBlockEnabled && noticeBlockEnabledEl) {
      noticeBlockEnabledEl.checked = changes.noticeBlockEnabled.newValue !== false;
    }

    if (changes.keywordBlockEnabled && optionKeywordBlockEnabled) {
      optionKeywordBlockEnabled.checked = !!changes.keywordBlockEnabled.newValue;
      lockKeywordOptionUI(!changes.keywordBlockEnabled.newValue);
    }

    if (changes.blockedKeywords) {
      if (blockedKeywordWritePending > 0) {
        blockedKeywordDeferredRefresh = true;
      } else {
        renderKeywordList(changes.blockedKeywords.newValue || []);
      }
    }

    if (changes.keywordBlockTargets) {
      renderKeywordTargets(changes.keywordBlockTargets.newValue || KEYWORD_DEFAULT_TARGETS);
    }
  }

  if (area === "local") {
    if (changes.quickBlockButtonPosition || changes.quickBlockButtonPositionSavedAt) {
      refreshQuickBlockButtonPositionControl();
    }
    if (changes.userMemos) {
      renderMemoList();
    }
  }
});

(() => {
  const CONFIG_KEY = "dcbImageBlockConfig";
  const UI_CACHE = globalThis.DCBUiSettingsCache;
  const DEFAULTS = Object.freeze({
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

  const ui = {
    enabled: document.getElementById("mediaShieldEnabled"),
    status: document.getElementById("mediaShieldStatus"),
    list: document.getElementById("openMediaShieldBlocked")
  };

  if (!ui.enabled && !ui.list) return;

  const applyOneClick = (value = {}) => {
    const on = value?.enabled === true;
    return {
      ...DEFAULTS,
      ...(value && typeof value === "object" ? value : {}),
      enabled: on,
      hideMemberImages: true,
      hideGuestImages: true,
      toolbar: on,
      blurAnonymous: false,
      blurSemi: false,
      blurNew: false,
      blurFixed: false,
      blurManager: false,
      normalPost: on,
      recommendedPost: on,
      skipSmall: false,
      tallImage: false,
      shortcuts: false,
      hideBlockedNotice: false,
      minWidth: DEFAULTS.minWidth,
      minHeight: DEFAULTS.minHeight,
      maxHeight: DEFAULTS.maxHeight
    };
  };

  const notice = (message, error = false) => {
    if (!ui.status) return;
    ui.status.textContent = message || "";
    ui.status.style.color = error ? "#ff9b9b" : "#9dd6a5";
  };

  const render = (state) => {
    if (ui.enabled) ui.enabled.checked = state.enabled === true;
  };

  const current = () => applyOneClick({ enabled: ui.enabled?.checked === true });

  const save = () => {
    const next = current();
    UI_CACHE?.merge?.({ [CONFIG_KEY]: next });
    chrome.storage.sync.set({ [CONFIG_KEY]: next }, () => {
      if (chrome.runtime.lastError) {
        notice("저장하지 못했어요. 확장 프로그램을 새로고침한 뒤 다시 시도해 주세요.", true);
        return;
      }
      chrome.storage.local.set({ [CONFIG_KEY]: next });
      render(next);
      notice(next.enabled
        ? "회원·비회원·익명 작성자의 모든 본문 이미지를 숨깁니다."
        : "이미지 숨기기를 껐어요.");
    });
  };

  const showState = (value) => {
    const state = applyOneClick(value || DEFAULTS);
    render(state);
    notice(state.enabled
      ? "이미지 숨김 사용 중 · 회원·비회원·익명 모드 전체"
      : "이미지 숨기기는 꺼져 있어요.");
  };

  const load = () => {
    showState((UI_CACHE?.read?.({ [CONFIG_KEY]: null }) || {})[CONFIG_KEY]);

    const syncRead = UI_CACHE?.ready
      ? UI_CACHE.ready
      : chrome.storage.sync.get({ [CONFIG_KEY]: null });
    Promise.all([syncRead, chrome.storage.local.get({ [CONFIG_KEY]: null })])
      .then(([syncData, localData]) => showState(syncData?.[CONFIG_KEY] || localData?.[CONFIG_KEY] || DEFAULTS))
      .catch(() => {});
  };

  const findPage = (done) => {
    chrome.tabs.query({ currentWindow: true }, (tabs) => {
      const list = tabs || [];
      const active = list.find((tab) => tab.active && /^https?:\/\/gall\.dcinside\.com\//.test(tab.url || ""));
      const fallback = list.find((tab) => /^https?:\/\/gall\.dcinside\.com\//.test(tab.url || ""));
      done(active || fallback || null);
    });
  };

  const sendToPage = (action) => {
    findPage((tab) => {
      if (!tab?.id) {
        notice("DCInside 게시글 탭을 연 뒤 다시 눌러주세요.", true);
        return;
      }
      chrome.tabs.sendMessage(tab.id, { action }, (response) => {
        if (chrome.runtime.lastError || !response?.ok) {
          notice("현재 게시글에서 이미지 차단을 불러오지 못했어요. 페이지를 새로고침해 주세요.", true);
          return;
        }
        notice("차단 목록을 열었어요.");
      });
    });
  };

  ui.enabled?.addEventListener("change", save);
  ui.list?.addEventListener("click", () => sendToPage("dcb.imageBlock.openList"));

  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === "sync" || area === "local") && changes[CONFIG_KEY]) render(applyOneClick(changes[CONFIG_KEY].newValue));
  });

  load();
})();
