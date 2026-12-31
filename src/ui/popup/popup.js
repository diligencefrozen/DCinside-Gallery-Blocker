/* popup.js */

/* ───────── DOM ───────── */
const toggle = document.getElementById("toggle");
const builtinDcbestBlockToggle = document.getElementById("builtinDcbestBlockEnabled");
const blockModeSel = document.getElementById("blockMode");
const quickBlockButtonPositionSel = document.getElementById("quickBlockButtonPosition");
const blockModeHint = document.getElementById("blockModeHint");
const hideCmtToggle = document.getElementById("hideComment");
const hideImgCmtToggle = document.getElementById("hideImgComment");
const hideDcconToggle = document.getElementById("hideDccon");
const hideTextConToggle = document.getElementById("hideTextCon");
const previewToggle = document.getElementById("previewEnabled");
const previewLiteToggle = document.getElementById("previewLiteEnabled");
const autoRefreshToggle = document.getElementById("autoRefreshEnabled");
const readPostsHighlightToggle = document.getElementById("popupReadPostsHighlightEnabled");
const autoRefreshIntervalNum = document.getElementById("autoRefreshIntervalNum");
const autoRefreshIntervalRange = document.getElementById("autoRefreshIntervalRange");
const delayNum = document.getElementById("delayNum");
const delayRange = document.getElementById("delayRange");
const openOptionsBtn = document.getElementById("openOptions");
const compactListToggle = document.getElementById("compactListEnabled");
const contentCenteringToggle = document.getElementById("contentCenteringEnabled");
const dcDarkModeToggle = document.getElementById("dcDarkMode");
const dcThemeStatus = document.getElementById("dcThemeStatus");
const quickGalleryPanel = document.getElementById("quickGalleryPanel");
const currentGalleryIdEl = document.getElementById("currentGalleryId");
const blockCurrentGalleryBtn = document.getElementById("blockCurrentGalleryBtn");
const blockCurrentGalleryStatus = document.getElementById("blockCurrentGalleryStatus");
const blockStatsVersionEl = document.getElementById("blockStatsVersion");
const blockStatsPageTotalEl = document.getElementById("blockStatsPageTotal");
const blockStatsCumulativeTotalEl = document.getElementById("blockStatsCumulativeTotal");
const blockStatsWeekTotalEl = document.getElementById("blockStatsWeekTotal");
const blockStatsHistoryChartEl = document.getElementById("blockStatsHistoryChart");
const blockStatsBreakdownEl = document.getElementById("blockStatsBreakdown");
let activeBlockStatsTabId = null;
let liveBlockSnapshotApplied = false;
const updateNoticeEl = document.getElementById("updateNotice");
const updateNoticeTitleEl = document.getElementById("updateNoticeTitle");
const updateNoticeMessageEl = document.getElementById("updateNoticeMessage");
const updateNoticeLinkEl = document.getElementById("updateNoticeLink");
const popupMainEl = document.querySelector(".popup-main");
const popupFooterEl = document.querySelector(".popup-footer");
const popupBackToTopEl = document.getElementById("popupBackToTop");

const keywordBlockToggle = document.getElementById("keywordBlockEnabled");
const keywordInput = document.getElementById("keywordInput");
const addKeywordBtn = document.getElementById("addKeywordBtn");
const keywordListEl = document.getElementById("keywordList");
let blockedKeywordState = [];
let blockedKeywordWriteQueue = Promise.resolve();
let blockedKeywordWritePending = 0;
let blockedKeywordDeferredRefresh = false;
let blockedKeywordMutationRevision = 0;
let blockedKeywordPopupOwned = false;
let blockedKeywordHighlight = "";
const keywordListCountEl = document.getElementById("keywordListCount");
const keywordStatus = document.getElementById("keywordStatus");
function showKeywordFeedback(message) {
  keywordStatus.textContent = message;
  if (message && document.activeElement === keywordInput) keywordStatus.scrollIntoView({block:"nearest"});
}
const keywordTargetListTitle = document.getElementById("keywordTargetListTitle");
const keywordTargetViewTitle = document.getElementById("keywordTargetViewTitle");
const keywordTargetViewBody = document.getElementById("keywordTargetViewBody");
const keywordTargetComments = document.getElementById("keywordTargetComments");

const userBlockEl = document.getElementById("userBlockEnabled") || document.getElementById("hideDCGray");
const userBlockTriggerModeEl = document.getElementById("userBlockTriggerMode");
const userBlockHoverHintEl = document.getElementById("userBlockHoverHintEnabled");
const userBlockHoverHintRow = document.getElementById("userBlockHoverHintRow") || userBlockHoverHintEl?.closest?.(".row");
const userBlockModeGuide = document.getElementById("userBlockModeGuide");
const userBlockModeSubGuide = document.getElementById("userBlockModeSubGuide");
const uidInput = document.getElementById("uidInput");
const addUidBtn = document.getElementById("addUidBtn");
const uidListEl = document.getElementById("uidList");
const uidListCountEl = document.getElementById("uidListCount");
const clearUidListBtn = document.getElementById("clearUidListBtn");
const userBlockManageBtn = document.getElementById("userBlockManageBtn");
const userBlockManager = document.getElementById("userBlockManager");
const userBlockOffHint = document.getElementById("userBlockOffHint");
const userBlockStatus = document.getElementById("userBlockStatus");
const uidSearchInput = document.getElementById("uidSearchInput");
const uidTypeFilters = document.getElementById("uidTypeFilters");
const popupTabs = [...document.querySelectorAll("[data-popup-tab]")];
const popupPanels = [...document.querySelectorAll("[data-popup-panel]")];

const toggleHideMain = document.getElementById("toggleHideMain");
const toggleHideGall = document.getElementById("toggleHideGall");
const toggleHideSearch = document.getElementById("toggleHideSearch");

const toggleUidBadge = document.getElementById("toggleUidBadge");
const showMemberIpInfoToggle = document.getElementById("showMemberIpInfo");
const hideAnonymousToggle = document.getElementById("hideAnonymousEnabled");
const hideForeignIpToggle = document.getElementById("hideForeignIpEnabled");
const gamemecaBlockToggle = document.getElementById("gamemecaBlockEnabled");
const doryBlockToggle = document.getElementById("doryBlockEnabled");
const noticeBlockToggle = document.getElementById("noticeBlockEnabled");
const delaySection = document.getElementById("delaySection");

/* 독립 이용자 메모 */
const userMemoEnabledToggle = document.getElementById("userMemoEnabled");
const exportUserMemoBtn = document.getElementById("exportUserMemoBtn");
const importUserMemoBtn = document.getElementById("importUserMemoBtn");
const importUserMemoFile = document.getElementById("importUserMemoFile");
const userMemoTransferStatus = document.getElementById("userMemoTransferStatus");
const userMemoList = document.getElementById("userMemoList");
const refreshUserMemoListBtn = document.getElementById("refreshUserMemoListBtn");

/* ───────── defaults ───────── */
const DEFAULTS = Object.fromEntries([
  "settingsMotion", "enabled", "galleryBlockEnabled", "builtinDcbestBlockEnabled", "blockMode", "quickBlockButtonPosition",
  "quickBlockButtonPositionSavedAt", "hideComment", "hideImgComment", "hideDccon", "hideTextCon",
  "previewEnabled", "previewLiteEnabled", "previewLiteDelay", "keywordBlockEnabled", "blockedKeywords", "keywordBlockTargets",
  "autoRefreshEnabled", "autoRefreshInterval", "readPostsHighlightEnabled", "delay", "userBlockEnabled",
  "userBlockTriggerMode", "userBlockHoverHintEnabled", "blockedUids", "hideDCGray", "hideMainEnabled",
  "hideGallEnabled", "hideSearchEnabled", "showUidBadge", "showMemberIpInfo", "hideAnonymousEnabled",
  "hideForeignIpEnabled", "gamemecaBlockEnabled", "doryBlockEnabled", "noticeBlockEnabled", "linkWarnEnabled",
  "userMemoEnabled", "compactListEnabled", "contentCenteringEnabled", "blockedIds", "dcbFontFamily",
  "dcbFontCustomFamily", "dcbFontScale", "dcbApplyFontToDc"
].map(key => [key,DCBSettingsSchema.defaults[key]]));

const UI_SETTINGS_CACHE = globalThis.DCBUiSettingsCache;
const readPostsHighlightController = UI_SETTINGS_CACHE?.booleanSetting?.(
  "readPostsHighlightEnabled",
  readPostsHighlightToggle,
  true
);

let userBlockEnabledState = true;
let userBlockTriggerModeState = "instant";
let userBlockHoverHintEnabledState = true;
let uidListState = [];
let uidFilterState = "all";

// Relative offsets survive changes in the height of the quick switches above the tabs.
const popupTabOffsets = new Map();
function selectPopupTab(name, { focus = false, reveal = true } = {}) {
  const selected = popupTabs.find((tab) => tab.dataset.popupTab === name) || popupTabs[0];
  if (!selected) return;
  const previous = popupPanels.find(panel => !panel.hidden);
  // offsetTop excludes the tab's entrance animation.
  const inset = reveal ? selected.closest(".popup-toolbar").offsetHeight + parseFloat(getComputedStyle(popupMainEl).rowGap) : 0;
  if (reveal && previous) {
    const offset = popupMainEl.scrollTop + inset - previous.offsetTop;
    popupTabOffsets.set(previous.dataset.popupPanel, Math.max(0,offset));
  }
  popupTabs.forEach((tab) => {
    const active = tab === selected;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  popupPanels.forEach((panel) => { panel.hidden = panel.dataset.popupPanel !== selected.dataset.popupTab; });
  if (reveal) {
    const panel = document.getElementById(selected.getAttribute("aria-controls"));
    const saved = previous === panel ? 0 : popupTabOffsets.get(panel.dataset.popupPanel) || 0;
    popupMainEl.scrollTop = panel.offsetTop - inset + saved;
  }
  if (focus) selected.focus({preventScroll:true});
}

popupTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectPopupTab(tab.dataset.popupTab));
  tab.addEventListener("keydown", (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    let next = index;
    if (event.key === 'ArrowLeft') next = (index - 1 + popupTabs.length) % popupTabs.length;
    if (event.key === 'ArrowRight') next = (index + 1) % popupTabs.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = popupTabs.length - 1;
    selectPopupTab(popupTabs[next].dataset.popupTab, { focus: true });
  });
});
selectPopupTab("quick", {reveal:false});
document.querySelectorAll("[data-mobile-jump]").forEach(button => {
  button.addEventListener("click", () => {
    const field = document.getElementById(button.dataset.mobileJump);
    selectPopupTab(field.closest("[data-popup-panel]").dataset.popupPanel, {reveal:false});
    field.focus({preventScroll:true});
    field.scrollIntoView({block:"start",behavior:"instant"});
  });
});

const BLOCK_STATS_LABELS = globalThis.DCBBlockStatsHistory?.labels || {};

function formatBlockCount(value) {
  return new Intl.NumberFormat("ko-KR").format(Math.max(0, Number.parseInt(value, 10) || 0));
}

function renderBlockBreakdown(stats = {}) {
  if (!blockStatsBreakdownEl) return;
  const items = Object.entries(stats.byCategory || {})
    .filter(([key]) => key !== "aggressive")
    .map(([key, count]) => [key, Math.max(0, Number.parseInt(count, 10) || 0)])
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  blockStatsBreakdownEl.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("span");
    empty.className = "block-breakdown-empty";
    empty.textContent = "현재 페이지에서 차단된 요소가 없습니다.";
    blockStatsBreakdownEl.appendChild(empty);
    return;
  }

  items.slice(0, 6).forEach(([key, count]) => {
    const chip = document.createElement("span");
    chip.className = "block-breakdown-chip";
    chip.textContent = `${BLOCK_STATS_LABELS[key] || "기타"} ${formatBlockCount(count)}`;
    blockStatsBreakdownEl.appendChild(chip);
  });
}

function blockHistoryDayLabel(entry) {
  if (entry?.isToday) return "오늘";
  const [, month = "", day = ""] = String(entry?.date || "").split("-");
  return `${Number(month) || 0}/${Number(day) || 0}`;
}

function renderBlockHistory(history = null) {
  if (!blockStatsHistoryChartEl || !globalThis.DCBBlockStatsHistory) return;
  const entries = DCBBlockStatsHistory.recent(history, { days: 7 });
  const maximum = Math.max(0, ...entries.map((entry) => entry.total));
  const weeklyTotal = entries.reduce((sum, entry) => sum + entry.total, 0);

  if (blockStatsWeekTotalEl) blockStatsWeekTotalEl.textContent = formatBlockCount(weeklyTotal);
  blockStatsHistoryChartEl.replaceChildren();
  const dailyDescription = entries
    .map((entry) => `${blockHistoryDayLabel(entry)} ${formatBlockCount(entry.total)}개`)
    .join(", ");
  blockStatsHistoryChartEl.setAttribute(
    "aria-label",
    `최근 7일 동안 ${formatBlockCount(weeklyTotal)}개 요소 차단. ${dailyDescription}`
  );

  entries.forEach((entry) => {
    const column = document.createElement("div");
    column.className = `block-history-day${entry.isToday ? " is-today" : ""}`;
    column.title = `${entry.date} · ${formatBlockCount(entry.total)}개 차단`;

    const track = document.createElement("span");
    track.className = "block-history-bar-track";
    track.setAttribute("aria-hidden", "true");

    const bar = document.createElement("span");
    bar.className = "block-history-bar";
    const percent = maximum > 0 ? Math.max(entry.total > 0 ? 8 : 0, Math.round((entry.total / maximum) * 100)) : 0;
    bar.style.height = `${percent}%`;
    track.appendChild(bar);

    const label = document.createElement("span");
    label.className = "block-history-label";
    label.textContent = blockHistoryDayLabel(entry);

    column.append(track, label);
    blockStatsHistoryChartEl.appendChild(column);
  });
}

let updateNoticeTimer = null;

function syncPopupContentRail() {
  if (!popupMainEl) return;
  const scrollbarWidth = Math.max(0, popupMainEl.offsetWidth - popupMainEl.clientWidth);
  document.documentElement.style.setProperty("--popup-scrollbar-width", `${scrollbarWidth}px`);
  if (popupFooterEl) {
    document.documentElement.style.setProperty("--popup-footer-height", `${popupFooterEl.getBoundingClientRect().height}px`);
  }
}

syncPopupContentRail();
if (popupMainEl && globalThis.ResizeObserver) {
  new ResizeObserver(syncPopupContentRail).observe(popupMainEl);
}
window.addEventListener("resize", syncPopupContentRail);

function syncPopupBackToTop() {
  if (!popupMainEl || !popupBackToTopEl) return;
  const visible = popupMainEl.scrollTop > 250;
  popupBackToTopEl.classList.toggle("is-visible", visible);
  popupBackToTopEl.setAttribute("aria-hidden", String(!visible));
  popupBackToTopEl.tabIndex = visible ? 0 : -1;
}

function scrollPopupToTop() {
  if (!popupMainEl) return;
  const reducedMotion = document.documentElement.classList.contains("dcb-no-motion") ||
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  popupMainEl.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
}

popupMainEl?.addEventListener("scroll", syncPopupBackToTop, { passive: true });
popupBackToTopEl?.addEventListener("click", scrollPopupToTop);
popupTabs.forEach((tab) => tab.addEventListener("click", () => requestAnimationFrame(syncPopupBackToTop)));
syncPopupBackToTop();
if (popupFooterEl && globalThis.ResizeObserver) {
  new ResizeObserver(syncPopupContentRail).observe(popupFooterEl);
}

function showUpdateNoticeLink(candidate, label) {
  return globalThis.DCBPopupReleaseLink?.configure(updateNoticeLinkEl, candidate, label);
}

function hideUpdateNoticeSoon() {
  if (!updateNoticeEl) return;
  if (updateNoticeTimer) clearTimeout(updateNoticeTimer);
  updateNoticeTimer = setTimeout(() => {
    updateNoticeEl.classList.add("is-leaving");
    setTimeout(() => {
      updateNoticeEl.hidden = true;
      updateNoticeEl.classList.remove("is-leaving");
    }, 180);
  }, 4000);
}

function renderInstalledVersion(version) {
  if (!blockStatsVersionEl) return;
  const value = String(version || "").trim();
  blockStatsVersionEl.textContent = value || "";
  blockStatsVersionEl.hidden = !value;
  blockStatsVersionEl.title = value ? `현재 설치 버전 ${value}` : "";
}

function resetUpdateNotice() {
  if (updateNoticeTimer) {
    clearTimeout(updateNoticeTimer);
    updateNoticeTimer = null;
  }
  if (!updateNoticeEl) return;
  updateNoticeEl.hidden = true;
  updateNoticeEl.classList.remove("is-leaving", "is-outdated");
  if (updateNoticeMessageEl) updateNoticeMessageEl.textContent = "";
  if (updateNoticeLinkEl) {
    updateNoticeLinkEl.hidden = true;
    updateNoticeLinkEl.removeAttribute("href");
  }
}

function renderUpdateNotice(notice) {
  if (!updateNoticeEl || !updateNoticeTitleEl) return;
  const publishedVersion = String(notice?.version || "").trim();
  if (!notice || !publishedVersion) {
    resetUpdateNotice();
    return;
  }

  if (notice.kind === "outdated") {
    const installedVersion = String(notice.installedVersion || "").trim();
    if (updateNoticeTimer) {
      clearTimeout(updateNoticeTimer);
      updateNoticeTimer = null;
    }
    updateNoticeTitleEl.textContent = "현재 구버전 소프트웨어를 사용 중입니다.";
    if (updateNoticeMessageEl) {
      updateNoticeMessageEl.textContent = installedVersion
        ? `설치 버전 ${installedVersion} · 최신 버전 ${publishedVersion} — 업데이트를 권장합니다.`
        : `최신 버전 ${publishedVersion}이 공개되었습니다. 업데이트를 권장합니다.`;
    }
    if (updateNoticeLinkEl) {
      showUpdateNoticeLink(
        notice.releaseUrl || notice.releasesUrl,
        "GitHub에서 업데이트 보기 ↗"
      );
    }
    updateNoticeEl.classList.remove("is-leaving");
    updateNoticeEl.classList.add("is-outdated");
    updateNoticeEl.hidden = false;
    return;
  }

  if (notice.kind !== "updated") {
    resetUpdateNotice();
    return;
  }

  // 업데이트 완료 안내는 한 버전당 한 번만 표시한다. 설치 버전과 GitHub 최신 버전은 별개로 관리한다.
  resetUpdateNotice();
  chrome.runtime.sendMessage(
    { type: "dcb.updateNotice.consume", version: publishedVersion },
    (result) => {
      if (chrome.runtime.lastError || !result?.ok || result.show !== true) return;
      updateNoticeTitleEl.textContent = `${publishedVersion}으로 업데이트되었습니다.`;
      if (updateNoticeMessageEl) updateNoticeMessageEl.textContent = "현재 최신 버전입니다.";
      if (updateNoticeLinkEl) {
        updateNoticeLinkEl.hidden = true;
        updateNoticeLinkEl.removeAttribute("href");
      }
      updateNoticeEl.classList.remove("is-leaving", "is-outdated");
      updateNoticeEl.hidden = false;
      hideUpdateNoticeSoon();
    }
  );
}

function loadReleaseStatus() {
  chrome.runtime.sendMessage({ type: "dcb.release.status" }, (result) => {
    if (chrome.runtime.lastError || !result?.ok) return;
    renderInstalledVersion(result.installedVersion);
    if (result.updateNotice) {
      renderUpdateNotice(result.updateNotice);
      return;
    }
    resetUpdateNotice();
    if (!updateNoticeEl || !updateNoticeTitleEl) return;
    const version = String(result.publishedVersion || result.installedVersion || "").trim();
    updateNoticeTitleEl.textContent = result.lastErrorAt
      ? "최근 업데이트 확인에 실패했습니다."
      : `✓ 최신 버전 ${version}`;
    if (updateNoticeMessageEl) {
      updateNoticeMessageEl.textContent = result.lastErrorAt
        ? "마지막 정상 확인 결과를 유지하고 있습니다."
        : "공개 GitHub Release 기준";
    }
    showUpdateNoticeLink(result.releaseUrl);
    updateNoticeEl.hidden = false;
  });
}

function renderBlockSummary(result = {}) {
  if (result.page) {
    if (blockStatsPageTotalEl) blockStatsPageTotalEl.textContent = formatBlockCount(result.page.total);
    renderBlockBreakdown(result.page);
  }
  if (result.cumulative && blockStatsCumulativeTotalEl) {
    blockStatsCumulativeTotalEl.textContent = formatBlockCount(result.cumulative.total);
  }
  if (result.history) renderBlockHistory(result.history);
  if (result.installedVersion) renderInstalledVersion(result.installedVersion);
}

function loadLiveBlockSummary(tabId) {
  if (!Number.isInteger(tabId)) return;

  // 저장된 캐시와 별도로 현재 활성 탭의 실제 차단 상태를 직접 확인한다.
  // 초기 push가 빠졌더라도 팝업을 여는 순간 page/cumulative/badge를 함께 복구한다.
  chrome.runtime.sendMessage(
    { type: "dcb.stats.live", tabId, reconcile: true },
    (result) => {
      if (chrome.runtime.lastError || !result?.ok || tabId !== activeBlockStatsTabId) return;
      liveBlockSnapshotApplied = true;
      renderBlockSummary({ page: result.page, cumulative: result.cumulative, history: result.history });
    }
  );
}

function loadBlockSummary() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tabId = Number.isInteger(tabs?.[0]?.id) ? tabs[0].id : null;
    activeBlockStatsTabId = tabId;
    liveBlockSnapshotApplied = false;

    chrome.runtime.sendMessage({ type: "dcb.stats.get", tabId }, (result) => {
      if (chrome.runtime.lastError || !result?.ok || tabId !== activeBlockStatsTabId) return;
      if (liveBlockSnapshotApplied) {
        // 먼저 끝난 실시간 재집계가 더 최신이다. 그 뒤 도착한 저장 캐시로
        // 누적/일별 그래프를 되돌리지 말고, 별도 릴리스 정보만 반영한다.
        renderBlockSummary({
          installedVersion: result.installedVersion
        });
      } else {
        renderBlockSummary(result);
      }
    });

    loadLiveBlockSummary(tabId);
  });
  // GitHub 조회는 차단 현황 렌더링과 분리해 팝업 첫 화면을 기다리게 하지 않는다.
  loadReleaseStatus();
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "dcb.stats.updated") return;
  if (!Number.isInteger(activeBlockStatsTabId) || message.tabId !== activeBlockStatsTabId) return;
  renderBlockSummary({ page: message.page, cumulative: message.cumulative, history: message.history });
});

/* ───────── util ───────── */
function setChecked(el, value) {
  if (!el) return;
  el.checked = !!value;
  const tile = quickSwitches.get(el);
  if (tile) tile.checked = el.checked;
}

document.querySelector(".block-summary-details").addEventListener("toggle", event => {
  if (event.target.open) event.target.scrollIntoView({block:"nearest"});
});

function setValue(el, value) {
  if (el) el.value = value;
}

function normalizeUserBlockTriggerMode(v) {
  return v === "contextMenu" ? "contextMenu" : "instant";
}

function applyUserBlockHoverHintControl() {
  if (!userBlockHoverHintEl) return;

  const mode = normalizeUserBlockTriggerMode(userBlockTriggerModeState);
  const isInstantMode = mode === "instant";
  const disabled = !userBlockEnabledState;

  if (userBlockHoverHintRow) {
    userBlockHoverHintRow.classList.toggle("inactive-mode", !isInstantMode);
  }

  userBlockHoverHintEl.checked = isInstantMode && userBlockHoverHintEnabledState !== false;
  userBlockHoverHintEl.disabled = disabled || !isInstantMode;
  userBlockHoverHintEl.style.opacity = disabled ? 0.5 : 1;
  userBlockHoverHintEl.title = "우클릭 즉시 차단 모드에서만 표시됩니다.";
}

function updateUserBlockModeGuide(mode) {
  const normalized = normalizeUserBlockTriggerMode(mode);

  if (userBlockModeGuide) {
    userBlockModeGuide.innerHTML = normalized === "contextMenu"
      ? '<strong>메뉴 방식:</strong> 작성자 위에서 우클릭한 뒤 브라우저 메뉴의 “이 사용자 차단/해제”를 누르세요. 같은 대상을 다시 실행하면 해제됩니다.'
      : '<strong>즉시 전환:</strong> 작성자를 우클릭하세요. 회원은 ID로 전환하고 비회원은 IP 또는 닉네임 조건을 선택합니다.';
  }

  if (userBlockModeSubGuide) {
    userBlockModeSubGuide.textContent = normalized === "contextMenu"
      ? '실수 방지를 위해 메뉴를 한 번 더 선택하는 방식입니다. 사용자 차단이 OFF여도 기존 목록은 아래에서 해제할 수 있습니다.'
      : '글 제목, 본문, 댓글 내용 영역에서는 실행되지 않습니다. 사용자 차단이 꺼져 있어도 댓글 작성자 옆에서 차단 목록을 관리할 수 있습니다.';
  }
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
  const timestamp = Number(value || 0);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function pickQuickBlockPosition(syncConf = {}, localConf = {}) {
  const syncPosition = normalizeQuickBlockPosition(syncConf[QUICK_BLOCK_POSITION_KEY]);
  const localRaw = String(localConf[QUICK_BLOCK_POSITION_KEY] || "").trim().toLowerCase();
  const localPosition = QUICK_BLOCK_POSITION_VALUES.has(localRaw)
    ? normalizeQuickBlockPosition(localRaw)
    : "";
  const syncSavedAt = quickBlockPositionTimestamp(syncConf[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);
  const localSavedAt = quickBlockPositionTimestamp(localConf[QUICK_BLOCK_POSITION_SAVED_AT_KEY]);

  return localPosition && localSavedAt > syncSavedAt
    ? localPosition
    : (syncPosition || localPosition || "right-top");
}

function refreshQuickBlockButtonPositionControl() {
  if (!quickBlockButtonPositionSel) return;

  chrome.storage.sync.get({
    [QUICK_BLOCK_POSITION_KEY]: "right-top",
    [QUICK_BLOCK_POSITION_SAVED_AT_KEY]: 0
  }, (syncConf = {}) => {
    if (!chrome.storage.local) {
      setValue(quickBlockButtonPositionSel, normalizeQuickBlockPosition(syncConf[QUICK_BLOCK_POSITION_KEY]));
      return;
    }

    chrome.storage.local.get({
      [QUICK_BLOCK_POSITION_KEY]: "",
      [QUICK_BLOCK_POSITION_SAVED_AT_KEY]: 0
    }, (localConf = {}) => {
      setValue(quickBlockButtonPositionSel, pickQuickBlockPosition(syncConf, localConf));
    });
  });
}

function saveQuickBlockButtonPosition(value) {
  const position = normalizeQuickBlockPosition(value);
  const patch = {
    [QUICK_BLOCK_POSITION_KEY]: position,
    [QUICK_BLOCK_POSITION_SAVED_AT_KEY]: Date.now()
  };

  setValue(quickBlockButtonPositionSel, position);
  chrome.storage.sync.set(patch);
  if (chrome.storage.local) chrome.storage.local.set(patch);
}

function lockDelay(disabled) {
  if (!delayNum || !delayRange) return;
  delayNum.disabled = !!disabled;
  delayRange.disabled = !!disabled;
  const op = disabled ? 0.5 : 1;
  delayNum.style.opacity = op;
  delayRange.style.opacity = op;
}

function updateBlockModeHint(mode) {
  if (blockModeHint) {
    const hints = {
      smart: "✨ 경고 화면 표시 후 선택 가능 (추천)",
      redirect: "⏱️ 카운트다운 후 자동 리다이렉트",
      block: "🚫 완전 차단 (네트워크 레벨)"
    };
    blockModeHint.textContent = hints[mode] || "";
  }

  if (delaySection) {
    delaySection.style.display = mode === "redirect" ? "block" : "none";
  }

  lockDelay(mode !== "redirect");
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

  if (userBlockOffHint) userBlockOffHint.hidden = !disabled;

  applyUserBlockHoverHintControl();
}

function lockKeywordBlockUI(disabled) {
  document.getElementById("keywordBlockCategories").disabled = disabled;
  document.getElementById("enableKeywordHere").hidden = !disabled;
  const nodes = [
    keywordInput,
    addKeywordBtn,
    keywordTargetListTitle,
    keywordTargetViewTitle,
    keywordTargetViewBody,
    keywordTargetComments
  ];

  const op = disabled ? 0.5 : 1;

  nodes.forEach((el) => {
    if (!el) return;
    el.disabled = !!disabled;
    el.style.opacity = op;
  });
}

function setMemoTransferStatus(text, isError = false) {
  if (!userMemoTransferStatus) return;
  userMemoTransferStatus.textContent = text || "";
  userMemoTransferStatus.style.color = isError ? "var(--danger)" : "var(--success)";
}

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

function sanitizeKeyword(v) {
  return String(v || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ");
}

function sanitizeText(v, max = 80) {
  return String(v || "").replace(/\s+/g, " ").trim().slice(0, max);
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
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function isDcInsideHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase();
  return host === "dcinside.com" || host.endsWith(".dcinside.com");
}

function isPlainGalleryId(v) {
  return /^[a-z0-9_-]+$/i.test(String(v || "").trim());
}

function normalizeGalleryId(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";

  if (/^id\s*=/i.test(raw)) {
    return raw.replace(/^id\s*=\s*/i, "").split(/[&#?\s]/)[0].trim().toLowerCase();
  }

  if (isPlainGalleryId(raw)) {
    return raw.toLowerCase();
  }

  try {
    const url = new URL(raw);

    if (!isDcInsideHost(url.hostname)) {
      return "";
    }

    if (url.hostname === "m.dcinside.com") {
      return url.pathname.match(/^\/(?:board|mini|person)\/([a-z0-9_-]+)(?:\/|$)/i)?.[1].toLowerCase() || "";
    }
    const qsId = url.searchParams.get("id");
    if (qsId) return qsId.trim().toLowerCase();

    const pathMatch = url.pathname.match(/^\/(?:mgallery|mini|person)\/([^/?#]+)/i);
    if (pathMatch && pathMatch[1]) return pathMatch[1].trim().toLowerCase();

    return "";
  } catch (_) {
    return raw
      .toLowerCase()
      .replace(/^id\s*=\s*/i, "")
      .split(/[?#&\s]/)[0]
      .trim();
  }
}

const BUILTIN_GALLERY_IDS = ["dcbest"];

function getUserBlockedGallerySet(blockedIds = []) {
  const userIds = Array.isArray(blockedIds) ? blockedIds : [];
  return new Set(userIds.map(normalizeGalleryId).filter(Boolean));
}

function getBuiltinGallerySet(builtinDcbestBlockEnabled = true) {
  return new Set(
    (builtinDcbestBlockEnabled === false ? [] : BUILTIN_GALLERY_IDS)
      .map(normalizeGalleryId)
      .filter(Boolean)
  );
}

function getBlockedGallerySet(blockedIds = [], builtinDcbestBlockEnabled = true) {
  return new Set([
    ...getBuiltinGallerySet(builtinDcbestBlockEnabled),
    ...getUserBlockedGallerySet(blockedIds)
  ]);
}

function getGalleryBlockState(gid, blockedIds = [], builtinDcbestBlockEnabled = true) {
  const id = normalizeGalleryId(gid);
  const userBlocked = getUserBlockedGallerySet(blockedIds).has(id);
  const builtinBlocked = getBuiltinGallerySet(builtinDcbestBlockEnabled).has(id);
  return {
    userBlocked,
    builtinBlocked,
    blocked: userBlocked || builtinBlocked
  };
}

let currentGalleryIdForPopup = "";

function setQuickGalleryStatus(text, isError = false) {
  if (!blockCurrentGalleryStatus) return;
  blockCurrentGalleryStatus.textContent = text || "";
  blockCurrentGalleryStatus.classList.toggle("is-error", isError);
}

function setQuickGalleryButtonState({ gid = "", userBlocked = false, builtinBlocked = false, isDcPage = false } = {}) {
  currentGalleryIdForPopup = gid;

  if (currentGalleryIdEl) {
    currentGalleryIdEl.textContent = gid || "감지 안 됨";
    currentGalleryIdEl.title = gid || "";
  }

  if (!blockCurrentGalleryBtn) return;

  blockCurrentGalleryBtn.dataset.unblock = String(userBlocked);
  blockCurrentGalleryBtn.setAttribute("aria-label", userBlocked ? "현재 갤러리 차단 해제" : "현재 갤러리 차단");
  if (!gid) {
    blockCurrentGalleryBtn.disabled = true;
    blockCurrentGalleryBtn.textContent = "차단";
    setQuickGalleryStatus(isDcPage ? "갤러리 ID를 찾지 못했습니다." : "", isDcPage);
    if (currentGalleryIdEl && !isDcPage) currentGalleryIdEl.textContent = "갤러리에서 사용 가능";
    return;
  }

  if (userBlocked) {
    blockCurrentGalleryBtn.disabled = false;
    blockCurrentGalleryBtn.textContent = "차단 해제";
    setQuickGalleryStatus("");
    return;
  }

  if (builtinBlocked) {
    blockCurrentGalleryBtn.disabled = true;
    blockCurrentGalleryBtn.textContent = "실시간베스트 차단됨";
    setQuickGalleryStatus(`${gid} 갤러리는 실시간베스트 차단 설정으로 막혀 있습니다.`);
    return;
  }

  blockCurrentGalleryBtn.disabled = false;
  blockCurrentGalleryBtn.textContent = "차단";
  setQuickGalleryStatus("");
}

function refreshQuickGalleryState() {
  if (!quickGalleryPanel || !chrome.tabs || !chrome.tabs.query) return;

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    const url = tab && tab.url ? String(tab.url) : "";
    let isDcPage = false;

    try {
      isDcPage = isDcInsideHost(new URL(url).hostname);
    } catch (_) {
      isDcPage = false;
    }

    const gid = normalizeGalleryId(url);

    if (!gid) {
      setQuickGalleryButtonState({ gid: "", isDcPage });
      return;
    }

    chrome.storage.sync.get(
      { blockedIds: [], builtinDcbestBlockEnabled: true },
      ({ blockedIds, builtinDcbestBlockEnabled }) => {
        setQuickGalleryButtonState({
          gid,
          ...getGalleryBlockState(gid, blockedIds, builtinDcbestBlockEnabled),
          isDcPage
        });
      }
    );
  });
}

function toggleCurrentGalleryBlocked() {
  const gid = normalizeGalleryId(currentGalleryIdForPopup);
  if (!gid || !blockCurrentGalleryBtn) return;

  const unblock = blockCurrentGalleryBtn.dataset.unblock === "true";
  blockCurrentGalleryBtn.disabled = true;
  setQuickGalleryStatus("처리 중…");

  chrome.storage.sync.get({ blockedIds: [], builtinDcbestBlockEnabled: true }, ({ blockedIds, builtinDcbestBlockEnabled }) => {
    const prev = Array.isArray(blockedIds) ? blockedIds : [];
    const normalized = prev.map(normalizeGalleryId).filter(Boolean);
    const state = getGalleryBlockState(gid, prev, builtinDcbestBlockEnabled);

    if (state.userBlocked !== unblock) {
      refreshQuickGalleryState();
      return;
    }
    if (state.userBlocked) {
      const next = normalized.filter((blockedId) => blockedId !== gid);

      chrome.storage.sync.set({ blockedIds: next }, () => {
        if (chrome.runtime.lastError) {
          blockCurrentGalleryBtn.disabled = false;
          setQuickGalleryStatus("저장 실패: 확장 프로그램 저장소 상태를 확인해 주세요.", true);
          return;
        }

        setQuickGalleryButtonState({
          gid,
          userBlocked: false,
          builtinBlocked: state.builtinBlocked,
          isDcPage: true
        });
        setQuickGalleryStatus(`${gid} 갤러리 차단을 해제했습니다.`);
      });
      return;
    }

    if (state.builtinBlocked) {
      setQuickGalleryButtonState({ gid, userBlocked: false, builtinBlocked: true, isDcPage: true });
      return;
    }

    const next = Array.from(new Set([...normalized, gid]));

    chrome.storage.sync.set({ blockedIds: next }, () => {
      if (chrome.runtime.lastError) {
        blockCurrentGalleryBtn.disabled = false;
        setQuickGalleryStatus("저장 실패: 확장 프로그램 저장소 상태를 확인해 주세요.", true);
        return;
      }

      setQuickGalleryButtonState({ gid, userBlocked: true, builtinBlocked: false, isDcPage: true });
      setQuickGalleryStatus(`${gid} 갤러리를 차단 목록에 추가했습니다.`);
    });
  });
}


/* ───────── 다크모드 브리지 ───────── */
let dcThemeApplying = false;
let dcThemeRequestSeq = 0;
let dcThemeOptimisticUntil = 0;
let dcThemeOptimisticState = null;

function isDcInsideUrl(url) {
  try {
    const host = new URL(url || "").hostname;
    return /(^|\.)dcinside\.com$/i.test(host);
  } catch (_) {
    return false;
  }
}

function setDcThemeStatus(text, isError = false) {
  if (!dcThemeStatus) return;
  dcThemeStatus.textContent = text || "";
  dcThemeStatus.style.color = isError ? "var(--danger)" : "var(--sub)";
}

function setDcThemeBusy(isBusy) {
  dcThemeApplying = !!isBusy;
  if (!dcDarkModeToggle) return;
  dcDarkModeToggle.disabled = !!isBusy;
  const switchEl = dcDarkModeToggle.closest(".switch");
  if (switchEl) switchEl.classList.toggle("is-busy", !!isBusy);
}

function lockDcThemeUi(state, duration = 1800) {
  dcThemeOptimisticState = !!state;
  dcThemeOptimisticUntil = Date.now() + duration;
  setChecked(dcDarkModeToggle, dcThemeOptimisticState);
}

function shouldKeepOptimisticThemeState() {
  return dcThemeOptimisticState !== null && Date.now() < dcThemeOptimisticUntil;
}

function clearDcThemeOptimisticLock() {
  dcThemeOptimisticState = null;
  dcThemeOptimisticUntil = 0;
}

function applyDcThemeStateToUi(isDark) {
  setChecked(dcDarkModeToggle, !!isDark);
  setDcThemeStatus(isDark ? "다크 모드" : "라이트 모드");
}

function sendDcThemeMessage(message, callback) {
  if (!chrome.tabs || !chrome.tabs.query) {
    callback(null, "활성 탭 접근 불가", null);
    return;
  }

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (chrome.runtime.lastError) {
      callback(null, chrome.runtime.lastError.message, null);
      return;
    }

    const tab = tabs && tabs[0];
    if (!tab || !tab.id) {
      callback(null, "활성 탭 없음", null);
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


function clearLegacyDcThemePreference() {
  if (!chrome.storage || !chrome.storage.sync) return;
  chrome.storage.sync.remove("dcbDcDarkMode");
}

function refreshDcThemeState() {
  if (!dcDarkModeToggle || dcThemeApplying || shouldKeepOptimisticThemeState()) return;

  const seq = ++dcThemeRequestSeq;
  setDcThemeStatus("Checking…");

  sendDcThemeMessage({ type: "DCB_DC_THEME_GET_STATE" }, (state) => {
    if (seq !== dcThemeRequestSeq || dcThemeApplying || shouldKeepOptimisticThemeState()) return;

    if (!state || !state.available) {
      setChecked(dcDarkModeToggle, false);
      setDcThemeStatus("DC page only", false);
      return;
    }

    applyDcThemeStateToUi(!!state.isDark);
  });
}

/* ───────── UID 차단 목록 ───────── */
function setUserBlockStatus(text, isError = false) {
  if (!userBlockStatus) return;
  userBlockStatus.textContent = text || "";
  userBlockStatus.classList.toggle("is-error", !!isError);
}

function getUidTokenKind(token) {
  return globalThis.DCBUserBlockList?.kindOf(token) || "UID";
}

function getUidTokenLabel(token) {
  return globalThis.DCBUserBlockList?.labelOf(token) || String(token || "").trim();
}

function uidKindLabel(kind) {
  return kind === "UID" ? "ID" : kind === "NICK" ? "닉네임" : "IP";
}

function filteredUidList() {
  return globalThis.DCBUserBlockList?.prepare(uidListState, {
    filter: uidFilterState,
    query: uidSearchInput?.value || ""
  }) || [];
}

function renderUidList(list) {
  if (!uidListEl) return;

  uidListState = Array.isArray(list) ? [...list] : [];
  renderedUidCount = uidListState.length;

  if (uidListCountEl) uidListCountEl.textContent = `${uidListState.length}개`;
  if (userBlockManageBtn) userBlockManageBtn.textContent = `차단 목록 · 해제 (${uidListState.length})`;
  if (clearUidListBtn) clearUidListBtn.disabled = uidListMutationInFlight || !uidListState.length;
  const counts = globalThis.DCBUserBlockList?.counts(uidListState) || { all: 0, UID: 0, IP: 0, NICK: 0 };
  for (const kind of ["all", "UID", "IP", "NICK"]) {
    const count = counts[kind];
    const output = uidTypeFilters?.querySelector(`[data-uid-count="${kind}"]`);
    if (output) output.textContent = String(count);
  }

  uidListEl.innerHTML = "";

  const visible = filteredUidList();
  if (!uidListState.length || !visible.length) {
    const li = document.createElement("li");
    const empty = document.createElement("span");
    empty.className = "uid-empty";
    empty.textContent = uidListState.length
      ? "검색 조건과 일치하는 차단 대상이 없습니다."
      : "등록된 사용자 차단 대상이 없습니다.";
    li.appendChild(empty);
    uidListEl.appendChild(li);
    return;
  }

  visible.forEach(({ token, kind: tokenKind, label }) => {
    const li = document.createElement("li");

    const left = document.createElement("span");
    left.className = "uid-list-left";

    const kind = document.createElement("span");
    kind.className = "uid-kind";
    kind.textContent = uidKindLabel(tokenKind);

    const code = document.createElement("code");
    code.textContent = label;
    code.title = label;

    const btn = document.createElement("button");
    btn.className = "btn btn-danger";
    btn.type = "button";
    btn.dataset.token = token;
    btn.textContent = "차단 해제";
    btn.title = `${label} 차단 해제`;
    btn.setAttribute("aria-label", `${uidKindLabel(tokenKind)} ${label} 차단 해제`);

    left.append(kind, code);
    li.append(left, btn);
    uidListEl.appendChild(li);
  });
}

let uidListRefreshTimer = null;
let uidListMutationInFlight = false;
let uidListRefreshPending = false;
let renderedUidCount = 0;

function finishUidListMutation() {
  uidListMutationInFlight = false;
  if (!uidListRefreshPending) return;
  uidListRefreshPending = false;
  refreshUidList(80);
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

async function addStoredUidToken(token) {
  return sendUserBlockMutation("dcb.userBlockAdd", { token });
}

async function removeStoredUidToken(token) {
  return sendUserBlockMutation("dcb.userBlockRemove", { token });
}

async function clearStoredUidList() {
  return sendUserBlockMutation("dcb.userBlockClear");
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

/* ───────── 키워드 차단 목록 ───────── */
function renderKeywordList(list, { highlight = blockedKeywordHighlight } = {}) {
  if (!keywordListEl) return;

  keywordListEl.replaceChildren();
  keywordListEl.removeAttribute("hidden");
  keywordListEl.style.display = "flex";

  const keywords = normalizeKeywordList(list);
  blockedKeywordState = keywords.slice();
  keywordListEl.classList.toggle("is-empty", !keywords.length);
  keywordListEl.classList.toggle("has-keywords", keywords.length > 0);

  if (keywordListCountEl) {
    keywordListCountEl.textContent = `${keywords.length}개`;
  }

  if (!keywords.length) {
    const li = document.createElement("li");
    li.className = "keyword-empty";
    li.textContent = "등록된 차단 키워드가 없습니다.";
    keywordListEl.appendChild(li);
    return;
  }

  const highlightKey = sanitizeKeyword(highlight).toLowerCase();

  keywords.forEach((keyword, idx) => {
    const li = document.createElement("li");
    if (highlightKey && keyword.toLowerCase() === highlightKey) li.classList.add("keyword-just-added");

    const code = document.createElement("code");
    code.textContent = keyword;
    code.title = keyword;

    const btn = document.createElement("button");
    btn.className = "btn btn-danger";
    btn.type = "button";
    btn.dataset.keywordIdx = String(idx);
    btn.textContent = "삭제";

    li.append(code, btn);
    keywordListEl.appendChild(li);
  });

  if (highlightKey) {
    requestAnimationFrame(() => {
      if (!keywordListEl?.isConnected) return;
      keywordListEl.scrollTop = keywordListEl.scrollHeight;
    });
  }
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

function refreshKeywordBlockState() {
  if (!chrome.storage || !chrome.storage.sync) return;

  const requestedAtRevision = blockedKeywordMutationRevision;
  chrome.storage.sync.get(
    {
      keywordBlockEnabled: DEFAULTS.keywordBlockEnabled,
      blockedKeywords: DEFAULTS.blockedKeywords,
      keywordBlockTargets: DEFAULTS.keywordBlockTargets
    },
    (conf) => {
      if (chrome.runtime && chrome.runtime.lastError) return;

      setChecked(keywordBlockToggle, !!conf.keywordBlockEnabled);
      renderKeywordTargets(conf.keywordBlockTargets || DEFAULTS.keywordBlockTargets);
      lockKeywordBlockUI(!conf.keywordBlockEnabled);

      // 팝업을 연 직후 시작된 오래된 storage.get()이 등록 직후의
      // optimistic UI를 덮어쓰지 않도록 로컬 mutation 이후의 응답만 반영한다.
      if (!blockedKeywordPopupOwned && requestedAtRevision === blockedKeywordMutationRevision && blockedKeywordWritePending === 0) {
        renderKeywordList(conf.blockedKeywords || []);
      }
    }
  );
}

function refreshBlockedKeywordListFromStorage(rollback = false) {
  const requestedAtRevision = blockedKeywordMutationRevision;
  chrome.storage.sync.get({ blockedKeywords: [] }, stored => {
    if (chrome.runtime.lastError || requestedAtRevision !== blockedKeywordMutationRevision || blockedKeywordWritePending > 0) return;
    if (blockedKeywordPopupOwned && !rollback) return;
    if (rollback) {
      blockedKeywordPopupOwned = false;
      blockedKeywordHighlight = "";
      UI_SETTINGS_CACHE?.merge?.(stored);
    }
    renderKeywordList(stored.blockedKeywords || []);
    if (rollback) notifyActiveTabKeywordBlockState();
  });
}

function persistKeywordSettingsPatch(patch, callback = () => {}) {
  const finishFallback = () => {
    chrome.storage.sync.set(patch, () => callback(!chrome.runtime?.lastError));
  };

  if (!chrome?.runtime?.sendMessage) {
    finishFallback();
    return;
  }

  chrome.runtime.sendMessage({ type: "dcb.keywordSettings.patch", patch }, (response) => {
    if (chrome.runtime?.lastError || response?.ok !== true) {
      finishFallback();
      return;
    }
    callback(true);
  });
}

function queueBlockedKeywordWrite(next) {
  const snapshot = normalizeKeywordList(next);
  blockedKeywordWritePending += 1;

  blockedKeywordWriteQueue = blockedKeywordWriteQueue.then(() => new Promise((resolve) => {
    persistKeywordSettingsPatch({ blockedKeywords: snapshot }, (saved) => {
      const failed = !saved;
      blockedKeywordWritePending = Math.max(0, blockedKeywordWritePending - 1);
      if (!blockedKeywordWritePending) {
        showKeywordFeedback(failed ? "저장하지 못했습니다. 다시 시도해 주세요." : "차단 키워드 "+snapshot.length+"개를 저장했습니다.");
      }

      if (failed) {
        console.warn("[DCB] blockedKeywords save failed:", chrome.runtime.lastError?.message || "unknown");
        blockedKeywordDeferredRefresh = true;
      }

      if (blockedKeywordWritePending === 0 && blockedKeywordDeferredRefresh) {
        blockedKeywordDeferredRefresh = false;
        refreshBlockedKeywordListFromStorage(failed);
      }
      resolve();
    });
  }));
}

function saveKeywordList(mutator) {
  const list = blockedKeywordState.slice();
  mutator(list);
  const next = normalizeKeywordList(list);

  blockedKeywordMutationRevision += 1;
  blockedKeywordPopupOwned = true;
  blockedKeywordHighlight = next.length > blockedKeywordState.length ? next[next.length - 1] : "";
  UI_SETTINGS_CACHE?.merge?.({ blockedKeywords: next });
  renderKeywordList(next);
  queueMicrotask(() => {
    if (!blockedKeywordPopupOwned) return;
    renderKeywordList(blockedKeywordState);
  });
  notifyActiveTabKeywordBlockState();
  queueBlockedKeywordWrite(next);
}

function normalizeKeywordTargets(targets = {}) {
  const src = targets && typeof targets === "object" ? targets : {};

  /*
    popup/options/keyword-blocker.js가 같은 저장 키(keywordBlockTargets)를 공유한다.
    일부 사용자의 기존 저장값이 부분 객체로 남아 있어도 false 값이 기본값 true로 덮이지 않도록
    boolean 여부를 명확히 확인해서 병합한다.
  */
  return {
    listTitle:
      typeof src.listTitle === "boolean"
        ? src.listTitle
        : DEFAULTS.keywordBlockTargets.listTitle,
    viewTitle:
      typeof src.viewTitle === "boolean"
        ? src.viewTitle
        : DEFAULTS.keywordBlockTargets.viewTitle,
    viewBody:
      typeof src.viewBody === "boolean"
        ? src.viewBody
        : DEFAULTS.keywordBlockTargets.viewBody,
    comments:
      typeof src.comments === "boolean"
        ? src.comments
        : DEFAULTS.keywordBlockTargets.comments
  };
}

function renderKeywordTargets(targets = {}) {
  const merged = normalizeKeywordTargets(targets);

  setChecked(keywordTargetListTitle, merged.listTitle);
  setChecked(keywordTargetViewTitle, merged.viewTitle);
  setChecked(keywordTargetViewBody, merged.viewBody);
  setChecked(keywordTargetComments, merged.comments);
}

function getKeywordTargetsFromUI() {
  return normalizeKeywordTargets({
    listTitle: keywordTargetListTitle ? !!keywordTargetListTitle.checked : true,
    viewTitle: keywordTargetViewTitle ? !!keywordTargetViewTitle.checked : true,
    viewBody: keywordTargetViewBody ? !!keywordTargetViewBody.checked : true,
    comments: keywordTargetComments ? !!keywordTargetComments.checked : true
  });
}

function notifyActiveTabKeywordBlockState() {
  if (!chrome?.tabs?.query || !chrome?.tabs?.sendMessage) return;

  const message = {
    type: "DCB_KEYWORD_BLOCK_LIVE",
    enabled: !!keywordBlockToggle?.checked,
    blockedKeywords: blockedKeywordState.slice(),
    targets: getKeywordTargetsFromUI()
  };

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (chrome.runtime?.lastError) return;
    const tabId = tabs?.[0]?.id;
    if (!tabId) return;
    chrome.tabs.sendMessage(tabId, message, () => void chrome.runtime?.lastError);
  });
}

function saveKeywordTargets() {
  const next = getKeywordTargetsFromUI();

  // popup은 수명이 짧으므로 먼저 현재 화면을 확정 상태로 고정한다.
  renderKeywordTargets(next);
  UI_SETTINGS_CACHE?.merge?.({ keywordBlockTargets: next });
  notifyActiveTabKeywordBlockState();

  persistKeywordSettingsPatch(
    { keywordBlockTargets: next },
    (saved) => {
      if (!saved) {
        console.warn("[DCB] keywordBlockTargets save failed");

        // 저장 실패 시 실제 저장값을 다시 읽어 UI와 저장소 상태를 맞춘다.
        chrome.storage.sync.get({ keywordBlockTargets: DEFAULTS.keywordBlockTargets }, (conf) => {
          renderKeywordTargets(conf.keywordBlockTargets);
        });
      }
    }
  );
}

/* ───────── 이용자 메모 ───────── */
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

    const color = /^#[0-9a-fA-F]{6}$/.test(String(value.color || ""))
      ? String(value.color)
      : "#999999";

    next[String(key)] = {
      memo,
      color,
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

async function renderPopupMemoList() {
  if (!userMemoList) return;

  const userMemos = await getUserMemos();
  const rows = Object.entries(userMemos)
    .sort((a, b) => (Number(b[1].updatedAt) || 0) - (Number(a[1].updatedAt) || 0))
    .slice(0, 8);

  userMemoList.innerHTML = "";

  if (!rows.length) {
    const li = document.createElement("li");
    li.textContent = "저장된 이용자 메모가 없습니다.";
    userMemoList.appendChild(li);
    return;
  }

  rows.forEach(([key, item]) => {
    const li = document.createElement("li");

    const top = document.createElement("div");
    top.className = "user-memo-top";

    const chips = [
      item.uid ? `아이디: ${item.uid}` : "",
      item.ip ? `아이피: ${item.ip}` : "",
      item.nickname ? `닉네임: ${item.nickname}` : ""
    ].filter(Boolean);

    chips.forEach((text) => {
      const chip = document.createElement("span");
      chip.className = "user-memo-chip";
      chip.textContent = text;
      top.appendChild(chip);
    });

    const body = document.createElement("div");
    body.className = "user-memo-body";
    body.textContent = sanitizeText(item.memo, 80) || "(빈 메모)";

    const actions = document.createElement("div");
    actions.className = "user-memo-actions";

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn-danger";
    deleteBtn.textContent = "삭제";

    deleteBtn.addEventListener("click", async () => {
      await patchUserMemos([[key,null]]);
      renderPopupMemoList();
    });

    actions.appendChild(deleteBtn);
    li.appendChild(top);
    li.appendChild(body);
    li.appendChild(actions);
    userMemoList.appendChild(li);
  });
}

/* ───────── 초기 로드 ───────── */
function applyPopupSettings(conf = {}, { refreshAsync = true } = {}) {
  document.documentElement.classList.toggle("dcb-no-motion", conf.settingsMotion === false);
  if (typeof conf.userBlockEnabled !== "boolean" && typeof conf.hideDCGray === "boolean") {
    conf.userBlockEnabled = conf.hideDCGray;
    chrome.storage.sync.set({ userBlockEnabled: conf.userBlockEnabled });
  }

  const {
    enabled,
    galleryBlockEnabled,
    builtinDcbestBlockEnabled,
    blockMode,
    quickBlockButtonPosition,
    hideComment,
    hideImgComment,
    hideDccon,
    hideTextCon,
    previewEnabled,
    previewLiteEnabled,
    keywordBlockEnabled,
    blockedKeywords,
    keywordBlockTargets,
    autoRefreshEnabled,
    autoRefreshInterval,
    readPostsHighlightEnabled,
    delay,
    userBlockEnabled,
    userBlockTriggerMode,
    userBlockHoverHintEnabled,
    blockedUids,
    hideMainEnabled,
    hideGallEnabled,
    hideSearchEnabled,
    showUidBadge,
    showMemberIpInfo,
    hideAnonymousEnabled,
    hideForeignIpEnabled,
    gamemecaBlockEnabled,
    doryBlockEnabled,
    noticeBlockEnabled,
    userMemoEnabled,
    compactListEnabled, contentCenteringEnabled
  } = conf;

  setChecked(toggle, getGalleryBlockEnabled({ galleryBlockEnabled, enabled }));
  setChecked(builtinDcbestBlockToggle, builtinDcbestBlockEnabled !== false);
  setValue(blockModeSel, blockMode);
  setValue(quickBlockButtonPositionSel, normalizeQuickBlockPosition(quickBlockButtonPosition));
  if (refreshAsync) refreshQuickBlockButtonPositionControl();
  updateBlockModeHint(blockMode);

  setChecked(hideCmtToggle, hideComment);
  setChecked(hideImgCmtToggle, hideImgComment);
  setChecked(hideDcconToggle, hideDccon);
  setChecked(hideTextConToggle, hideTextCon);
  setChecked(previewToggle, previewEnabled);
  setChecked(previewLiteToggle, previewLiteEnabled !== false);
  if (previewLiteToggle) previewLiteToggle.disabled = previewEnabled === false;

  setChecked(keywordBlockToggle, keywordBlockEnabled);
  renderKeywordTargets(keywordBlockTargets);
  lockKeywordBlockUI(!keywordBlockEnabled);

  // A popup-local keyword mutation is authoritative for the lifetime of this popup.
  // Do not let a late initial settings read repaint the list with a stale snapshot.
  if (!blockedKeywordPopupOwned && blockedKeywordMutationRevision === 0) {
    renderKeywordList(blockedKeywords);
  }
  if (refreshAsync) refreshKeywordBlockState();

  setChecked(autoRefreshToggle, autoRefreshEnabled);
  setValue(autoRefreshIntervalNum, autoRefreshInterval);
  setValue(autoRefreshIntervalRange, autoRefreshInterval);
  if (readPostsHighlightController) {
    readPostsHighlightController.render(readPostsHighlightEnabled !== false);
  } else {
    setChecked(readPostsHighlightToggle, readPostsHighlightEnabled !== false);
  }
  setValue(delayNum, delay);
  setValue(delayRange, delay);

  userBlockEnabledState = userBlockEnabled !== false;
  userBlockTriggerModeState = normalizeUserBlockTriggerMode(userBlockTriggerMode);
  userBlockHoverHintEnabledState = userBlockHoverHintEnabled !== false;

  setChecked(userBlockEl, userBlockEnabledState);
  setValue(userBlockTriggerModeEl, userBlockTriggerModeState);
  updateUserBlockModeGuide(userBlockTriggerModeState);
  lockUserBlockUI(!userBlockEnabledState);
  if (refreshAsync) refreshUidList();

  setChecked(toggleHideMain, hideMainEnabled);
  setChecked(toggleHideGall, hideGallEnabled);
  setChecked(toggleHideSearch, hideSearchEnabled);
  setChecked(toggleUidBadge, showUidBadge);
  setChecked(showMemberIpInfoToggle, showMemberIpInfo);
  setChecked(hideAnonymousToggle, hideAnonymousEnabled);
  setChecked(hideForeignIpToggle, hideForeignIpEnabled);
  setChecked(gamemecaBlockToggle, gamemecaBlockEnabled);
  setChecked(doryBlockToggle, doryBlockEnabled);
  setChecked(noticeBlockToggle, noticeBlockEnabled);
  setChecked(userMemoEnabledToggle, userMemoEnabled);
  setChecked(compactListToggle, compactListEnabled);
  setChecked(contentCenteringToggle, contentCenteringEnabled === true);
  setChecked(dcDarkModeToggle, false);
  clearLegacyDcThemePreference();
  if (refreshAsync) {
    refreshDcThemeState();
    refreshQuickGalleryState();
  }

}

const instantPopupSettings = UI_SETTINGS_CACHE?.read?.(DEFAULTS) || DEFAULTS;
applyPopupSettings(instantPopupSettings, { refreshAsync: false });

function finishPopupSettingsLoad(conf = {}) {
  const merged = { ...DEFAULTS, ...DCBSettingsSchema.normalizePatch(conf) };
  UI_SETTINGS_CACHE?.merge?.(merged);
  applyPopupSettings(merged, { refreshAsync: true });
}

if (UI_SETTINGS_CACHE?.ready) {
  UI_SETTINGS_CACHE.ready.then(finishPopupSettingsLoad).catch(() => {
    applyPopupSettings(instantPopupSettings, { refreshAsync: true });
  });
} else {
  chrome.storage.sync.get(DEFAULTS, finishPopupSettingsLoad);
}

/* ───────── 이벤트 바인딩 ───────── */
if (toggle) {
  toggle.onchange = (e) => {
    const on = !!e.target.checked;
    chrome.storage.sync.set({ galleryBlockEnabled: on, enabled: on });
  };
}

if (builtinDcbestBlockToggle) {
  builtinDcbestBlockToggle.onchange = (e) => {
    chrome.storage.sync.set({ builtinDcbestBlockEnabled: !!e.target.checked });
  };
}

if (blockCurrentGalleryBtn) {
  const dialog = document.getElementById("galleryConfirm");
  blockCurrentGalleryBtn.addEventListener("click", () => {
    if (blockCurrentGalleryBtn.dataset.unblock === "true") {
      toggleCurrentGalleryBlocked();
      return;
    }
    dialog.returnValue = "";
    dialog.querySelector("strong span").textContent = currentGalleryIdForPopup;
    dialog.showModal();
  });
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "block" &&
        dialog.querySelector("strong span").textContent === currentGalleryIdForPopup &&
        blockCurrentGalleryBtn.dataset.unblock === "false") {
      toggleCurrentGalleryBlocked();
    }
  });
}


if (dcDarkModeToggle) {
  dcDarkModeToggle.onchange = (e) => {
    if (dcThemeApplying) {
      if (shouldKeepOptimisticThemeState()) setChecked(dcDarkModeToggle, dcThemeOptimisticState);
      return;
    }

    const requested = !!e.target.checked;
    const seq = ++dcThemeRequestSeq;

    // Optimistic lock: the page result is correct, so do not let a stale
    // GET response or a late page-button hint bounce the switch back.
    lockDcThemeUi(requested, 2600);
    setDcThemeBusy(true);
    setDcThemeStatus(requested ? "Switching to dark…" : "Switching to light…");

    sendDcThemeMessage({ type: "DCB_DC_THEME_SET_STATE", enabled: requested }, (state, error, tab) => {
      if (seq !== dcThemeRequestSeq) return;
      setDcThemeBusy(false);

      if (!state || !state.available) {
        if (isDcInsideUrl(tab && tab.url)) {
          // DC may reload or rebuild the page while darkmode() is being applied.
          // Keep the user's requested visual state instead of flashing back.
          applyDcThemeStateToUi(requested);
          window.setTimeout(() => {
            if (seq === dcThemeRequestSeq) clearDcThemeOptimisticLock();
          }, 2600);
          return;
        }

        clearDcThemeOptimisticLock();
        setChecked(dcDarkModeToggle, false);
        setDcThemeStatus(error ? "DC page only" : "DC page only", false);
        return;
      }

      const isDark = typeof state.requestedState === "boolean"
        ? !!state.requestedState
        : requested;

      applyDcThemeStateToUi(isDark);
      window.setTimeout(() => {
        if (seq === dcThemeRequestSeq) clearDcThemeOptimisticLock();
      }, 2600);
    });
  };
}

if (blockModeSel) {
  blockModeSel.onchange = (e) => {
    const mode = e.target.value;
    chrome.storage.sync.set({ blockMode: mode });
    updateBlockModeHint(mode);
  };
}

if (quickBlockButtonPositionSel) {
  quickBlockButtonPositionSel.onchange = (e) => {
    saveQuickBlockButtonPosition(e.target.value);
  };
}

if (hideCmtToggle) {
  hideCmtToggle.onchange = (e) => chrome.storage.sync.set({ hideComment: !!e.target.checked });
}

if (hideImgCmtToggle) {
  hideImgCmtToggle.onchange = (e) => chrome.storage.sync.set({ hideImgComment: !!e.target.checked });
}

if (hideDcconToggle) {
  hideDcconToggle.onchange = (e) => chrome.storage.sync.set({ hideDccon: !!e.target.checked });
}

if (hideTextConToggle) {
  hideTextConToggle.onchange = (e) => chrome.storage.sync.set({ hideTextCon: !!e.target.checked });
}

if (previewLiteToggle) {
  previewLiteToggle.onchange = e => chrome.storage.sync.set({ previewLiteEnabled: !!e.target.checked });
}

if (previewToggle) {
  previewToggle.onchange = (e) => chrome.storage.sync.set({ previewEnabled: !!e.target.checked });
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

if (keywordBlockToggle) {
  keywordBlockToggle.onchange = (e) => {
    const on = !!e.target.checked;
    lockKeywordBlockUI(!on);
    UI_SETTINGS_CACHE?.merge?.({ keywordBlockEnabled: on });
    notifyActiveTabKeywordBlockState();
    persistKeywordSettingsPatch({ keywordBlockEnabled: on });
  };
}

if (addKeywordBtn && keywordInput) {
  document.getElementById("enableKeywordHere").onclick = () => {
    if (!keywordBlockToggle.checked) keywordBlockToggle.click();
    keywordInput.focus({preventScroll:true});
  };
  const imeGuard = createKeywordImeGuard();

  addKeywordBtn.onclick = () => {
    const keyword = sanitizeKeyword(keywordInput.value);
    keywordInput.focus();
    if (!keyword) return showKeywordFeedback("차단할 키워드를 입력하세요.");
    if (blockedKeywordState.some(item => item.toLowerCase() === keyword.toLowerCase())) {
      keywordInput.select();
      return showKeywordFeedback("이미 등록된 차단 키워드입니다.");
    }

    saveKeywordList((list) => list.push(keyword));
    keywordInput.value = "";
  };
  keywordInput.addEventListener("input", () => showKeywordFeedback(""));

  keywordInput.addEventListener("compositionstart", () => imeGuard.start());
  keywordInput.addEventListener("compositionend", () => {
    imeGuard.end(() => addKeywordBtn.click());
  });
  keywordInput.addEventListener("keydown", (e) => {
    imeGuard.handleEnter(e, () => addKeywordBtn.click());
  });
}

if (keywordListEl) {
  keywordListEl.addEventListener("click", (e) => {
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

  // input은 change보다 먼저 발생하므로 popup을 바로 닫아도 저장 누락 가능성을 줄인다.
  el.addEventListener("input", saveKeywordTargets);
  el.addEventListener("change", saveKeywordTargets);
});

if (autoRefreshToggle) {
  autoRefreshToggle.onchange = (e) => chrome.storage.sync.set({ autoRefreshEnabled: !!e.target.checked });
}
if (readPostsHighlightToggle) {
  readPostsHighlightToggle.onchange = (e) => {
    const enabled = !!e.target.checked;
    if (readPostsHighlightController) readPostsHighlightController.save(enabled);
    else chrome.storage.sync.set({ readPostsHighlightEnabled: enabled });
  };
}

function updateAutoRefreshInterval(v) {
  const num = DCBSettingsSchema.numberInput('autoRefreshInterval',v);
  setValue(autoRefreshIntervalNum, num);
  setValue(autoRefreshIntervalRange, num);
  chrome.storage.sync.set({ autoRefreshInterval: num });
}

if (autoRefreshIntervalNum) {
  autoRefreshIntervalNum.oninput = (e) => updateAutoRefreshInterval(e.target.value);
}
if (autoRefreshIntervalRange) {
  autoRefreshIntervalRange.oninput = (e) => updateAutoRefreshInterval(e.target.value);
}

function updateDelay(v) {
  const num = DCBSettingsSchema.numberInput('delay',v);
  setValue(delayNum, num);
  setValue(delayRange, num);
  chrome.storage.sync.set({ delay: num });
}

if (delayNum) {
  delayNum.oninput = (e) => updateDelay(e.target.value);
}
if (delayRange) {
  delayRange.oninput = (e) => updateDelay(e.target.value);
}

if (userBlockEl) {
  userBlockEl.onchange = (e) => {
    const on = !!e.target.checked;
    lockUserBlockUI(!on);
    chrome.storage.sync.set({ userBlockEnabled: on });
  };
}

if (userBlockTriggerModeEl) {
  userBlockTriggerModeEl.onchange = (e) => {
    const mode = normalizeUserBlockTriggerMode(e.target.value);
    userBlockTriggerModeState = mode;
    updateUserBlockModeGuide(mode);
    applyUserBlockHoverHintControl();
    chrome.storage.sync.set({ userBlockTriggerMode: mode });
  };
}

if (userBlockHoverHintEl) {
  userBlockHoverHintEl.onchange = (e) => {
    userBlockHoverHintEnabledState = !!e.target.checked;
    chrome.storage.sync.set({ userBlockHoverHintEnabled: userBlockHoverHintEnabledState });
  };
}

if (addUidBtn && uidInput) {
  addUidBtn.onclick = async () => {
    const v = sanitizeUid(uidInput.value);
    if (!v || uidListMutationInFlight) return;

    uidListMutationInFlight = true;
    addUidBtn.disabled = true;

    try {
      const result = await addStoredUidToken(v);
      if (!result?.ok) throw new Error(result?.message || "사용자 차단 추가 실패");
      renderUidList(await getStoredUidList());
      setUserBlockStatus(result.added ? `${v} 차단 설정을 저장했습니다.` : `${v}은(는) 이미 차단 목록에 있습니다.`);
      uidInput.value = "";
    } catch (err) {
      console.warn("[DCB] uid list save failed", err);
      setUserBlockStatus("사용자 차단 목록을 저장하지 못했습니다. 확장 프로그램을 다시 로드한 뒤 시도해 주세요.", true);
    } finally {
      finishUidListMutation();
      addUidBtn.disabled = !userBlockEnabledState;
      if (clearUidListBtn) clearUidListBtn.disabled = !renderedUidCount;
      uidInput.focus();
    }
  };

  uidInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addUidBtn.click();
    }
  });
}

if (uidListEl) {
  uidListEl.addEventListener("click", async (e) => {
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
      setUserBlockStatus(result.removed ? `${token} 차단을 해제했습니다.` : `${token}은(는) 이미 해제되어 있습니다.`);
      renderUidList(await getStoredUidList());
      const remainingButtons = uidListEl.querySelectorAll("button[data-token]");
      const nextButton = remainingButtons[Math.min(Math.max(buttonIndex, 0), remainingButtons.length - 1)];
      if (nextButton) nextButton.focus();
      else userBlockManager?.focus({ preventScroll: true });
    } catch (err) {
      console.warn("[DCB] uid unblock failed", err);
      btn.disabled = false;
      btn.textContent = "차단 해제";
      setUserBlockStatus("차단을 해제하지 못했습니다. 확장 프로그램을 다시 로드한 뒤 시도해 주세요.", true);
    } finally {
      finishUidListMutation();
      if (clearUidListBtn) clearUidListBtn.disabled = !renderedUidCount;
    }
  });
}

uidSearchInput?.addEventListener("input", () => renderUidList(uidListState));
uidTypeFilters?.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-uid-filter]");
  if (!button) return;
  uidFilterState = button.dataset.uidFilter || "all";
  uidTypeFilters.querySelectorAll("button[data-uid-filter]").forEach((item) => {
    item.setAttribute("aria-pressed", String(item === button));
  });
  renderUidList(uidListState);
});

if (userBlockManageBtn && userBlockManager) {
  userBlockManageBtn.addEventListener("click", () => {
    selectPopupTab("manage", {reveal:false});
    userBlockManager.scrollIntoView({ behavior: "smooth", block: "start" });
    userBlockManager.focus({ preventScroll: true });
  });
}

if (clearUidListBtn) {
  clearUidListBtn.addEventListener("click", async () => {
    if (uidListMutationInFlight || !renderedUidCount) return;
    if (!confirm(`사용자 차단 ${renderedUidCount}개를 모두 해제할까요?`)) return;

    uidListMutationInFlight = true;
    clearUidListBtn.disabled = true;
    clearUidListBtn.textContent = "해제 중…";

    try {
      const result = await clearStoredUidList();
      if (!result?.ok) throw new Error(result?.message || "전체 해제 실패");
      renderUidList([]);
      setUserBlockStatus("사용자 차단을 모두 해제했습니다.");
    } catch (err) {
      console.warn("[DCB] uid list clear failed", err);
      setUserBlockStatus("사용자 차단 목록을 초기화하지 못했습니다. 확장 프로그램을 다시 로드한 뒤 시도해 주세요.", true);
    } finally {
      finishUidListMutation();
      clearUidListBtn.textContent = "전체해제";
      clearUidListBtn.disabled = !renderedUidCount;
      if (renderedUidCount) clearUidListBtn.focus();
      else userBlockManager?.focus({ preventScroll: true });
    }
  });
}

if (toggleHideMain) {
  toggleHideMain.onchange = (e) => chrome.storage.sync.set({ hideMainEnabled: !!e.target.checked });
}
if (toggleHideGall) {
  toggleHideGall.onchange = (e) => chrome.storage.sync.set({ hideGallEnabled: !!e.target.checked });
}
if (toggleHideSearch) {
  toggleHideSearch.onchange = (e) => chrome.storage.sync.set({ hideSearchEnabled: !!e.target.checked });
}
if (toggleUidBadge) {
  toggleUidBadge.onchange = (e) => chrome.storage.sync.set({ showUidBadge: !!e.target.checked });
}
if (showMemberIpInfoToggle) {
  showMemberIpInfoToggle.onchange = (e) => chrome.storage.sync.set({ showMemberIpInfo: !!e.target.checked });
}
if (hideAnonymousToggle) {
  hideAnonymousToggle.onchange = (e) => chrome.storage.sync.set({ hideAnonymousEnabled: !!e.target.checked });
}
if (hideForeignIpToggle) {
  hideForeignIpToggle.onchange = (e) => chrome.storage.sync.set({ hideForeignIpEnabled: !!e.target.checked });
}
if (gamemecaBlockToggle) {
  gamemecaBlockToggle.onchange = (e) => chrome.storage.sync.set({ gamemecaBlockEnabled: !!e.target.checked });
}
if (doryBlockToggle) {
  doryBlockToggle.onchange = (e) => chrome.storage.sync.set({ doryBlockEnabled: !!e.target.checked });
}
if (noticeBlockToggle) {
  noticeBlockToggle.onchange = (e) => chrome.storage.sync.set({ noticeBlockEnabled: !!e.target.checked });
}
if (userMemoEnabledToggle) {
  userMemoEnabledToggle.onchange = (e) => chrome.storage.sync.set({ userMemoEnabled: !!e.target.checked });
}
contentCenteringToggle?.addEventListener("change", () => {
  chrome.storage.sync.set({ contentCenteringEnabled: contentCenteringToggle.checked });
});
if (compactListToggle) {
  compactListToggle.onchange = (e) => chrome.storage.sync.set({ compactListEnabled: !!e.target.checked });
}

/* ───────── 이용자 메모 JSON ───────── */
if (exportUserMemoBtn) {
  exportUserMemoBtn.onclick = () => {
    chrome.storage.local.get({ userMemos: {} }, ({ userMemos }) => {
      const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        userMemos: userMemos || {}
      };
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      downloadJson(`dcb-user-memos-${stamp}.json`, payload);
      setMemoTransferStatus(`내보내기 완료 · ${Object.keys(userMemos || {}).length}건`);
    });
  };
}

if (importUserMemoBtn && importUserMemoFile) {
  importUserMemoBtn.onclick = () => importUserMemoFile.click();

  importUserMemoFile.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const imported = normalizeImportedMemoObject(parsed);

      await patchUserMemos(Object.entries(imported));
      setMemoTransferStatus("가져오기 완료 · " + Object.keys(imported).length + "건 반영");
      renderPopupMemoList();
    } catch (err) {
      setMemoTransferStatus("가져오기 실패 · JSON 형식을 확인해 주세요.", true);
    } finally {
      importUserMemoFile.value = "";
    }
  });
}

if (refreshUserMemoListBtn) {
  refreshUserMemoListBtn.addEventListener("click", () => {
    renderPopupMemoList();
  });
}

function dcbPopupRefreshKeywordState() {
  refreshKeywordBlockState();
  document.dispatchEvent(new CustomEvent("dcb:keyword-hide-ui-refresh"));
}

window.addEventListener("focus", dcbPopupRefreshKeywordState);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) dcbPopupRefreshKeywordState();
});

/* ───────── 스토리지 외부 변경 반영 ───────── */
chrome.storage.onChanged.addListener((c, a) => {
  if (a === 'sync') c = DCBSettingsSchema.normalizeChanges(c);
  if (a === "sync") {
    if (c.settingsMotion) document.documentElement.classList.toggle("dcb-no-motion", c.settingsMotion.newValue === false);
    if (c.blockedIds || c.builtinDcbestBlockEnabled) refreshQuickGalleryState();
    if (c.builtinDcbestBlockEnabled && builtinDcbestBlockToggle) {
      setChecked(builtinDcbestBlockToggle, c.builtinDcbestBlockEnabled.newValue !== false);
    }
    if (c.galleryBlockEnabled || c.enabled) {
      chrome.storage.sync.get({ galleryBlockEnabled: undefined, enabled: true }, (conf) => {
        setChecked(toggle, getGalleryBlockEnabled(conf));
      });
    }
    if (c.blockMode) {
      setValue(blockModeSel, c.blockMode.newValue);
      updateBlockModeHint(c.blockMode.newValue);
    }
    if (c.quickBlockButtonPosition || c.quickBlockButtonPositionSavedAt) {
      refreshQuickBlockButtonPositionControl();
    }
    if (c.hideComment) setChecked(hideCmtToggle, c.hideComment.newValue);
    if (c.hideImgComment) setChecked(hideImgCmtToggle, c.hideImgComment.newValue);
    if (c.hideDccon) setChecked(hideDcconToggle, c.hideDccon.newValue);
    if (c.hideTextCon) setChecked(hideTextConToggle, c.hideTextCon.newValue);
    if (c.previewEnabled) {
      setChecked(previewToggle, c.previewEnabled.newValue !== false);
      if (previewLiteToggle) previewLiteToggle.disabled = c.previewEnabled.newValue === false;
    }
    if (c.previewLiteEnabled) setChecked(previewLiteToggle, c.previewLiteEnabled.newValue !== false);

    if (c.keywordBlockEnabled) {
      setChecked(keywordBlockToggle, c.keywordBlockEnabled.newValue);
      lockKeywordBlockUI(!c.keywordBlockEnabled.newValue);
    }
    if (c.blockedKeywords) {
      if (blockedKeywordPopupOwned) {
        // This popup session owns the list after a local mutation. Background/sync
        // echoes must never repaint it with an older snapshot.
      } else if (blockedKeywordWritePending > 0) {
        blockedKeywordDeferredRefresh = true;
      } else {
        renderKeywordList(c.blockedKeywords.newValue || []);
      }
    }
    if (c.keywordBlockTargets) renderKeywordTargets(c.keywordBlockTargets.newValue || DEFAULTS.keywordBlockTargets);

    if (c.autoRefreshEnabled) setChecked(autoRefreshToggle, c.autoRefreshEnabled.newValue);
    if (c.autoRefreshInterval) {
      setValue(autoRefreshIntervalNum, c.autoRefreshInterval.newValue);
      setValue(autoRefreshIntervalRange, c.autoRefreshInterval.newValue);
    }
    if (c.delay) {
      setValue(delayNum, c.delay.newValue);
      setValue(delayRange, c.delay.newValue);
    }
    if (c.readPostsHighlightEnabled) {
      if (readPostsHighlightController) {
        readPostsHighlightController.applyChange(c.readPostsHighlightEnabled);
      } else {
        setChecked(readPostsHighlightToggle, c.readPostsHighlightEnabled.newValue !== false);
      }
    }
    if (c.userBlockEnabled) {
      userBlockEnabledState = c.userBlockEnabled.newValue !== false;
      setChecked(userBlockEl, userBlockEnabledState);
      lockUserBlockUI(!userBlockEnabledState);
    }
    if (c.userBlockTriggerMode) {
      const mode = normalizeUserBlockTriggerMode(c.userBlockTriggerMode.newValue);
      userBlockTriggerModeState = mode;
      setValue(userBlockTriggerModeEl, mode);
      updateUserBlockModeGuide(mode);
      applyUserBlockHoverHintControl();
    }
    if (c.userBlockHoverHintEnabled) {
      userBlockHoverHintEnabledState = c.userBlockHoverHintEnabled.newValue !== false;
      applyUserBlockHoverHintControl();
    }
    if (c.blockedUids) refreshUidList();
    if (c.hideMainEnabled) setChecked(toggleHideMain, c.hideMainEnabled.newValue);
    if (c.hideGallEnabled) setChecked(toggleHideGall, c.hideGallEnabled.newValue);
    if (c.hideSearchEnabled) setChecked(toggleHideSearch, c.hideSearchEnabled.newValue);
    if (c.showUidBadge) setChecked(toggleUidBadge, c.showUidBadge.newValue);
    if (c.showMemberIpInfo) setChecked(showMemberIpInfoToggle, c.showMemberIpInfo.newValue);
    if (c.hideAnonymousEnabled) setChecked(hideAnonymousToggle, c.hideAnonymousEnabled.newValue);
    if (c.hideForeignIpEnabled) setChecked(hideForeignIpToggle, c.hideForeignIpEnabled.newValue);
    if (c.gamemecaBlockEnabled) setChecked(gamemecaBlockToggle, c.gamemecaBlockEnabled.newValue);
    if (c.doryBlockEnabled) setChecked(doryBlockToggle, c.doryBlockEnabled.newValue);
    if (c.noticeBlockEnabled) setChecked(noticeBlockToggle, c.noticeBlockEnabled.newValue);
    if (c.userMemoEnabled) setChecked(userMemoEnabledToggle, c.userMemoEnabled.newValue);
    if (c.compactListEnabled) setChecked(compactListToggle, c.compactListEnabled.newValue);
    if (c.contentCenteringEnabled) setChecked(contentCenteringToggle, c.contentCenteringEnabled.newValue === true);
  }

  if (a === "local" && (c.quickBlockButtonPosition || c.quickBlockButtonPositionSavedAt)) {
    refreshQuickBlockButtonPositionControl();
  }

  if (a === "local" && globalThis.DCBUserBlockStore?.isRelevantChange?.(c)) {
    if (uidListMutationInFlight) uidListRefreshPending = true;
    else refreshUidList(80);
  }

  if (a === "local" && c.userMemos) {
    const count = Object.keys(c.userMemos.newValue || {}).length;
    setMemoTransferStatus(`메모 저장소 갱신 · 현재 ${count}건`);
    renderPopupMemoList();
  }
});

renderPopupMemoList();
loadBlockSummary();

if (openOptionsBtn) {
  openOptionsBtn.onclick = () => chrome.runtime.openOptionsPage();
  document.getElementById("openOptionsTop").onclick = openOptionsBtn.onclick;
}

(() => {
  const CONFIG_KEY = "dcbImageBlockConfig";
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
    enabled: document.getElementById("imageBlockEnabled"),
    status: document.getElementById("imageBlockStatus"),
    list: document.getElementById("openImageBlockList")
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
    ui.status.style.color = error ? "var(--danger)" : "var(--success)";
  };

  const render = (state) => {
    if (ui.enabled) ui.enabled.checked = state.enabled === true;
  };

  const current = () => applyOneClick({ enabled: ui.enabled?.checked === true });

  const save = () => {
    const next = current();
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

  const load = () => {
    chrome.storage.sync.get({ [CONFIG_KEY]: null }, (syncData) => {
      chrome.storage.local.get({ [CONFIG_KEY]: null }, (localData) => {
        const state = applyOneClick(syncData[CONFIG_KEY] || localData[CONFIG_KEY] || DEFAULTS);
        render(state);
        notice(state.enabled
          ? "이미지 숨김 사용 중 · 회원·비회원·익명 모드 전체"
          : "이미지 숨기기는 꺼져 있어요.");
      });
    });
  };

  const sendToActivePage = (action) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !/^https?:\/\/gall\.dcinside\.com\//.test(tab.url || "")) {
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
  ui.list?.addEventListener("click", () => sendToActivePage("dcb.imageBlock.openList"));

  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === "sync" || area === "local") && changes[CONFIG_KEY]) render(applyOneClick(changes[CONFIG_KEY].newValue));
  });

  load();
})();

document.getElementById("openDcRecords").onclick = () => chrome.tabs.create({url:chrome.runtime.getURL("src/ui/options/options.html#settingsDcRecords")});
