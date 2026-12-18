/*****************************************************************
 * auto-refresh.js - 자동 새로고침 기능
 * 기본값은 OFF. 사용자가 ON으로 바꾸면 지정한 주기마다 목록을 갱신한다.
 * UI는 기존 자동 새로고침 카운트다운 박스 디자인을 유지한다.
 *****************************************************************/
(() => {
  "use strict";

  let autoRefreshEnabled = false;
  let refreshInterval = 60;
  let adaptive = false;
  let partialPaging = false;
  let browsingPages = false;
  const pagingSelector = '.bottom_paging_box, .bottom_paging, .paging, .pagination';
  let pauseOnInteraction = false;
  let showNewPosts = false;
  let features = {};
  let manualPause = false;
  let samples = [];
  let started = Date.now();
  let matches=[],notice,noticeFrame=0;
  function clearNotice(){
    cancelAnimationFrame(noticeFrame);
    matches=[];
    notice?.remove();
    notice=null;
  }
  function eligibleMatch(){
    while(matches.length){
      const [row,no]=matches[0];
      if(row.isConnected && postNo(row)===no && row.getClientRects().length &&
          !row.matches('[data-dcb-policy],[data-dcb-absent],.dcb-read-post,.dcb-account-activity-pending,[data-dcb-keyword-soft-hidden]') &&
          getComputedStyle(row).visibility==='visible') return row;
      matches.shift();
    }
    clearNotice();
  }
  function showMatches(rows){
    if(!rows.length) return;
    matches=[...rows.map(row=>[row,postNo(row)]),...matches].slice(0,20);
    cancelAnimationFrame(noticeFrame);
    noticeFrame=requestAnimationFrame(()=>{
      if(!countdownElement || !eligibleMatch()) return;
      if(!notice){
        notice=document.createElement('button');
        notice.type='button';
        notice.id='dcb-keyword-notice';
        notice.style.cssText='margin-top:6px;color:#c5d9ff;text-decoration:underline';
        notice.setAttribute('aria-live','polite');
        notice.onclick=event=>{
          if(!event.isTrusted) return;
          const row=eligibleMatch();
          if(!row) return;
          matches.shift();
          row.scrollIntoView({block:'center'});
          row.querySelector('.gall_tit a')?.focus({preventScroll:true});
          if(eligibleMatch()) notice.textContent='다음 관심 글로 이동 ('+matches.length+')';
        };
        countdownElement.append(notice);
      }
      notice.textContent='관심 글로 이동 ('+matches.length+')';
    });
  }
  function clearActivity() {
    clearNotice();
    samples = [];
    started = Date.now();
    for (const node of $$('.gall_list [data-dcb-delta],.gall_list [data-dcb-absent]')) {
      delete node.dataset.dcbDelta;
      delete node.dataset.dcbAbsent;
      delete node.dataset.dcbRising;
    }
  }
  function recordDelta(node, before, after) {
    if (!features.refreshDeltas || node.matches('.gall_count')) return;
    const number = text => Number(text.replace(/[,\[\]]/g,''));
    const diff = number(after) - number(before);
    if (diff > 0) {
      node.dataset.dcbDelta = ' ↑' + diff;
      if (diff >= 5) node.dataset.dcbRising = '';
    }
  }
  function rateText() {
    if (!features.refreshRate || !samples.length) return '';
    const minutes = Math.min(10, Math.max(1, (Date.now()-started)/60000));
    const count = samples.reduce((n, sample)=>n + (Date.now()-sample.at < 600000 ? sample.count : 0),0);
    return ' · 분당 ' + (count/minutes).toFixed(1) + '개';
  }
  let additions = new WeakMap();
  let markerObserver = null;
  let markerFrame = 0;
  let boundary = null;
  let originalTitle = '';
  let markedTitle = null;
  let quietRounds = 0;
  const quietFactors = [1, 1.5, 2, 4];
  const currentInterval = () => Math.min(MAX_INTERVAL, Math.ceil(refreshInterval * quietFactors[quietRounds]));
  let remainingSeconds = 60;
  let countdownInterval = null;
  let refreshing = false;
  let pausedByPreview = false;
  let pausedByLitePreview = false;
  let previewPauseGeneration = 0;
  let refreshController = null;
  let countdownElement = null;
  let countdownHeadline, countdownStatus, countdownDot;
  let lastHref = location.href;
  let lastStatus = "대기 중";
  let consecutiveFailures = 0;
  let temporaryPauseUntil = 0;
  let temporaryPauseReason = "";
  let resumeCheckPending = false;
  let resumingAfterPause = false;

  const {min:MIN_INTERVAL,max:MAX_INTERVAL} = globalThis.DCBSettingsSchema?.ranges.autoRefreshInterval || {min:10,max:600};
  const MAX_IMPORT_ROWS = 50;
  const REQUEST_TIMEOUT_MS = 12_000;
  const PERMIT_MESSAGE_TIMEOUT_MS = 3_000;
  const PERMIT_MAX_WAIT_MS = 30_000;
  const PERMIT_FRESHNESS_MS = 1_000;
  const FAILURE_LIMIT = 3;
  const THROTTLE_STATUSES = new Set([403, 429, 503]);
  const AUTO_PAUSE_MAX_MS = 30 * 60_000;
  const MAX_RETRY_AFTER_MS = 24 * 60 * 60_000;
  const TEMP_PAUSE_SESSION_KEY = "dcb-auto-refresh-temporary-pause-v1";
  const COUNTDOWN_ID = "dcb-auto-refresh-countdown";

  function notifyCountdownChanged() {
    try {
      document.dispatchEvent(new CustomEvent("dcb-auto-refresh-ui-change"));
    } catch (_) {}
  }
  const ANIMATION_ID = "dcb-countdown-animation";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const clampInterval = (value) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return 60;
    return Math.max(MIN_INTERVAL, Math.min(MAX_INTERVAL, Math.round(parsed)));
  };

  const isListView = () => /\/board\/lists(?:\/|$)/.test(location.pathname) && !!new URLSearchParams(location.search).get("id");
  const isPreviewActive = () => pausedByPreview || pausedByLitePreview || !!window.isPreviewOpen || !!window.isPreviewLiteOpen;
  const interacting = () => pauseOnInteraction && !!document.querySelector(
    '.gall_list tbody:hover, .list_search:focus-within, #searchbox:focus-within, input[name="s_keyword"]:focus'
  );
  const shouldPause = () => manualPause || !document.visibilityState || document.hidden || isPreviewActive() || interacting() || !isListView();

  function ensureAnimation(){
    if (document.getElementById(ANIMATION_ID)) return;
    const style = document.createElement("style");
    style.id = ANIMATION_ID;
    style.textContent = `
      .gall_list [data-dcb-delta]::after {content:attr(data-dcb-delta);color:#168553;font-size:11px;}
      .gall_list [data-dcb-rising]::after {font-weight:bold;color:#cb532c;}
      .gall_list [data-dcb-absent] .gall_num {text-decoration:underline dotted;}
      @media(prefers-reduced-motion: reduce){tr.dcb-auto-refresh-added,#dcb-auto-refresh-countdown div{animation:none!important;}}
      @keyframes pulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.5; transform: scale(0.8); }
      }
      @keyframes dcbAutoRowAdded {
        0% { background: #fff3bd; }
        45% { background: #fffbe6; }
        100% { background: transparent; }
      }
      tr.dcb-auto-refresh-added { animation: dcbAutoRowAdded 7s ease-out; }
      .gall_list tr[data-dcb-read-boundary] > td { box-shadow: inset 0 2px #6085ed !important; }
    `;
    document.head.appendChild(style);
  }

  function createCountdownUI(){
    if (countdownElement) return countdownElement;

    ensureAnimation();
    countdownElement = document.createElement("div");
    countdownElement.id = COUNTDOWN_ID;
    countdownElement.innerHTML = `
      <div>
        <div style="display:flex;align-items:center;gap:8px">
          <div data-countdown-dot style="width:8px;height:8px;border-radius:50%;animation:pulse 2s infinite"></div>
          <span>자동 새로고침: <strong></strong></span>
        </div>
        <div style="margin-top:6px;color:#9ca3af;font-size:11px;line-height:1.35"></div>
      </div>`;
    countdownHeadline = countdownElement.querySelector("strong");
    countdownStatus = countdownElement.firstElementChild.lastElementChild;
    countdownDot = countdownElement.querySelector("[data-countdown-dot]");
    countdownElement.setAttribute("data-dcb-owned", "auto-refresh");
    countdownElement.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: rgba(13, 17, 23, 0.95);
      color: #fff;
      padding: 12px 16px;
      border-radius: 8px;
      border: 1px solid #4f7cff;
      box-shadow: 0 0 12px rgba(79, 124, 255, 0.3);
      font-family: 'Inter', sans-serif;
      font-size: 13px;
      z-index: 999999;
      display: none;
      min-width: 200px;
    `;
    document.body.appendChild(countdownElement);
    return countdownElement;
  }

  function timeLabel(seconds){
    const safe = Math.max(0, Number(seconds) || 0);
    const min = Math.floor(safe / 60);
    const sec = safe % 60;
    return min > 0 ? `${min}분 ${sec}초` : `${sec}초`;
  }

  function isTemporarilyPaused(){
    return temporaryPauseUntil > Date.now() || resumeCheckPending;
  }

  function statusText(){
    if (temporaryPauseUntil > Date.now()) {
      return `${temporaryPauseReason} · 요청을 줄이기 위해 잠시 대기합니다.`;
    }
    if (resumeCheckPending) return "대기 시간이 끝났습니다. 화면이 활성화되면 서버 상태를 다시 확인합니다.";
    if (!isListView()) return "목록 페이지에서만 작동";
    if (manualPause) return "단축키로 일시정지";
    if (isPreviewActive()) return "미리보기 사용 중 일시중지";
    if (document.hidden) return "백그라운드 일시중지";
    if (interacting()) return "목록 확인 또는 검색 중 일시중지";
    return lastStatus;
  }

  function updateCountdown(visibilityChanged = false){
    if (!countdownElement) return;
    const pausedSeconds = temporaryPauseUntil > Date.now()
      ? Math.ceil((temporaryPauseUntil - Date.now()) / 1000)
      : 0;
    const headline = pausedSeconds > 0
      ? `일시 대기 · ${timeLabel(pausedSeconds)} 후 자동 재개`
      : (resumeCheckPending ? "재개 대기 중" : (refreshing ? "갱신 중" : timeLabel(remainingSeconds)));
    const small = statusText() + rateText() + (isTemporarilyPaused() ? "" : " · " + currentInterval() + "초 주기");
    // A paused preview can stay open for minutes. Leave the countdown and
    // neighboring floating controls alone until their displayed state changes.
    const headlineChanged = countdownHeadline.textContent !== headline;
    const statusChanged = countdownStatus.textContent !== small;
    if (!headlineChanged && !statusChanged && !visibilityChanged) return;
    if (headlineChanged) {
      countdownHeadline.textContent = headline;
      countdownDot.style.background = pausedSeconds > 0 || resumeCheckPending ? "#f0ad4e" : "#4f7cff";
    }
    if (statusChanged) countdownStatus.textContent = small;
    notifyCountdownChanged();
  }

  function showCountdown(){
    createCountdownUI();
    const display = autoRefreshEnabled ? "block" : "none";
    const changed = countdownElement.style.display !== display;
    if (changed) countdownElement.style.display = display;
    updateCountdown(changed);
  }

  function hideCountdown(){
    if (countdownElement && countdownElement.style.display !== "none") {
      countdownElement.style.display = "none";
      notifyCountdownChanged();
    }
  }

  function stopCountdown(){
    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = null;
    hideCountdown();
  }

  function resetCountdown(){
    remainingSeconds = currentInterval();
    updateCountdown();
  }

  function clearTemporaryPause(){
    temporaryPauseUntil = 0;
    temporaryPauseReason = "";
    resumeCheckPending = false;
    resumingAfterPause = false;
    try { sessionStorage.removeItem(TEMP_PAUSE_SESSION_KEY); } catch (_) {}
  }

  function restoreTemporaryPause(){
    try {
      const saved = JSON.parse(sessionStorage.getItem(TEMP_PAUSE_SESSION_KEY) || "null");
      const until = Number(saved?.until);
      if (Number.isFinite(until) && until > Date.now()) {
        temporaryPauseUntil = Math.min(until, Date.now() + MAX_RETRY_AFTER_MS);
        temporaryPauseReason = typeof saved.reason === "string" ? saved.reason.slice(0, 120) : "서버 응답 오류";
        lastStatus = `${temporaryPauseReason} · ${timeLabel(Math.ceil((temporaryPauseUntil - Date.now()) / 1000))} 후 자동 재개`;
      } else {
        sessionStorage.removeItem(TEMP_PAUSE_SESSION_KEY);
      }
    } catch (_) {}
  }

  function pauseAutoRefresh(reason, durationMs){
    const duration = Math.max(1_000, Math.min(MAX_RETRY_AFTER_MS, Math.round(durationMs)));
    temporaryPauseUntil = Date.now() + duration;
    temporaryPauseReason = reason;
    resumeCheckPending = false;
    resumingAfterPause = false;
    try {
      sessionStorage.setItem(TEMP_PAUSE_SESSION_KEY, JSON.stringify({until:temporaryPauseUntil, reason}));
    } catch (_) {}
    lastStatus = `${reason} · ${timeLabel(Math.ceil(duration / 1000))} 후 자동 재개`;
    updateCountdown();
    console.warn(`[DCB] ${lastStatus}`);
  }

  function getBackoffMs(baseMs, exponent = 0, capMs = AUTO_PAUSE_MAX_MS){
    return Math.min(capMs, baseMs * (2 ** Math.max(0, Math.min(8, exponent))));
  }

  function getRetryAfterMs(error){
    const value = Number(error?.retryAfterMs);
    return Number.isFinite(value) && value > 0 ? Math.min(MAX_RETRY_AFTER_MS, value) : 0;
  }

  function getFailurePause(error){
    const status = Number(error?.status);
    const exponent = Math.max(0, consecutiveFailures - 1);
    if (status === 429) return getRetryAfterMs(error) || getBackoffMs(2 * 60_000, exponent);
    if (status === 403) return getBackoffMs(5 * 60_000, exponent);
    if (status === 503) return getBackoffMs(2 * 60_000, exponent, 15 * 60_000);
    if (error?.code === "INVALID_LIST_RESPONSE") return getBackoffMs(60_000, exponent, 10 * 60_000);
    if (consecutiveFailures >= FAILURE_LIMIT) {
      return getBackoffMs(60_000, consecutiveFailures - FAILURE_LIMIT, 15 * 60_000);
    }
    return 0;
  }

  function retryAfterHeaderMs(response){
    const raw = response?.headers?.get?.("Retry-After")?.trim();
    if (!raw) return 0;
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(MAX_RETRY_AFTER_MS, seconds * 1000);
    const date = Date.parse(raw);
    return Number.isFinite(date) ? Math.max(0, Math.min(MAX_RETRY_AFTER_MS, date - Date.now())) : 0;
  }

  function postNo(row){
    const raw = row?.querySelector?.("td.gall_num")?.textContent?.trim() || "";
    return /^\d+$/.test(raw) ? raw : "";
  }

  function isNoticeRow(row){
    const num = row?.querySelector?.("td.gall_num")?.textContent?.trim() || "";
    const subject = row?.querySelector?.("td.gall_subject, .gall_subject")?.textContent?.trim() || "";
    const title = row?.querySelector?.("td.gall_tit, .gall_tit")?.textContent?.trim() || "";
    return num === "공지" || subject === "공지" || row?.classList?.contains("notice") || !!row?.querySelector?.(".icon_notice,.sp-notice") || /^공지/.test(title);
  }

  function isNormalPost(row){
    return !!postNo(row) && !isNoticeRow(row);
  }

  function setNewPostCount(count){
    if (document.title !== markedTitle) originalTitle = document.title;
    const next = count ? '(' + count + ') ' + originalTitle : originalTitle;
    if (document.title !== next) document.title = next;
    markedTitle = count ? next : null;
  }

  function updateMarkers(){
    markerFrame = 0;
    const unread = new Set();
    let next = null;
    let hasUnread = false;
    for (const row of $$('.gall_list tbody tr.ub-content')) {
      if (!isNormalPost(row) || !row.getClientRects().length || getComputedStyle(row).visibility !== 'visible') continue;
      const id = postNo(row);
      if (row.classList.contains('dcb-read-post')) {
        if (hasUnread && !next) next = row;
      } else {
        hasUnread = true;
        if (additions.get(row) === id) unread.add(id);
      }
    }
    if (boundary !== next) {
      boundary?.removeAttribute('data-dcb-read-boundary');
      boundary = next;
      boundary?.setAttribute('data-dcb-read-boundary','');
    }
    setNewPostCount(unread.size);
  }

  function watchMarkers(){
    markerObserver?.disconnect();
    markerObserver = null;
    cancelAnimationFrame(markerFrame);
    markerFrame = 0;
    boundary?.removeAttribute('data-dcb-read-boundary');
    boundary = null;
    if (markedTitle !== null) setNewPostCount(0);
    const table = $('.gall_list');
    if (!showNewPosts || !autoRefreshEnabled || !isListView() || !table) {
      additions = new WeakMap();
      return;
    }
    const schedule = () => {
      if (!markerFrame) markerFrame = requestAnimationFrame(updateMarkers);
    };
    markerObserver = new MutationObserver(records => {
      if (records.some(r => r.target.matches('tbody, tr'))) schedule();
    });
    markerObserver.observe(table, {subtree:true, childList:true, attributes:true,
      attributeFilter:['class','hidden','style','data-no','data-dcb-list-hidden','data-dcb-keyword-hidden','data-dcb-keyword-soft-hidden']});
    schedule();
  }

  function updateCounts(row, incoming){
    let changed = false;
    for (const selector of ["td.gall_count", "td.gall_recommend", ".gall_tit .reply_num, .gall_tit .reply_numbox"]) {
      const live = row.querySelector(selector);
      const fresh = incoming.querySelector(selector);
      const target = live?.querySelector(".reply_num") || live;
      const value = fresh?.textContent.trim();
      if (!fresh && live && selector.includes('.reply_num') && incoming.querySelector('.gall_tit a[href]') &&
          /^\[?[\d,]+\]?$/.test(target.textContent.trim()) && !target.childElementCount) {
        (live.closest('.reply_numbox') || target).remove();
        changed = true;
        continue;
      }
      if (!/^(?:[\d,]+|\[[\d,]+\])$/.test(value)) continue;
      if (!target && fresh.matches(".reply_num,.reply_numbox")) {
        const title = row.querySelector(".gall_tit a[href]");
        if (!title || title.origin !== location.origin || !title.pathname.endsWith("/board/view/")) continue;
        const link = document.createElement("a");
        link.className = "reply_numbox";
        link.href = title.href;
        link.hash = "focus_cmt";
        const count = document.createElement("span");
        count.className = "reply_num";
        recordDelta(count,'0',value);
        count.textContent = value;
        link.append(count);
        title.after(link);
        changed = true;
        continue;
      }
      if (!target || target.childElementCount) continue;
      if (target.textContent.trim() === value) continue;
      recordDelta(target,target.textContent.trim(),value);
      target.textContent = value;
      changed = true;
    }
    return changed;
  }

  function insertAnchor(tbody){
    const rows = $$("tr.ub-content", tbody);
    const notices = rows.filter(isNoticeRow);
    if (notices.length) {
      const lastNotice = notices[notices.length - 1];
      const afterNotice = rows.slice(rows.indexOf(lastNotice) + 1).find(isNormalPost);
      return afterNotice || lastNotice.nextSibling;
    }
    return rows.find(isNormalPost) || null;
  }

  function cleanCopy(node){
    const copy = document.importNode(node,true);
    copy.querySelectorAll('script,style,iframe,object,embed,form,base,link,meta,svg,math').forEach(el=>el.remove());
    for (const el of [copy,...copy.querySelectorAll('*')]) {
      for (const attr of [...el.attributes]) {
        if (/^(on|data-dcb)|^(srcdoc|srcset|formaction|autofocus)$/i.test(attr.name)) el.removeAttribute(attr.name);
        if (/^(href|src)$/i.test(attr.name)) {
          try {
            const target = new URL(attr.value,location.href);
            if (!['http:','https:'].includes(target.protocol)) el.removeAttribute(attr.name);
          } catch { el.removeAttribute(attr.name); }
        }
      }
    }
    return copy;
  }

  function matchesArticle(row,id){
    const link = row.querySelector('.gall_tit a[href]');
    if (!link || row.dataset.no && row.dataset.no !== id) return false;
    try {
      const url = new URL(link.getAttribute('href'),location.href);
      return url.origin === location.origin && url.pathname.replace(/\/$/,'') === location.pathname.replace(/lists\/?$/,'view')
        && url.searchParams.get('no') === id && url.searchParams.get('id') === new URL(location.href).searchParams.get('id');
    } catch { return false; }
  }

  function updateWriter(live,incoming){
    const old = live.querySelector('td.gall_writer'), next = incoming.querySelector('td.gall_writer');
    if (!old || !next || old.contains(document.activeElement) || !next.querySelector('.nickname')) return false;
    const identity = el => ['uid','ip','nick'].map(key=>el.dataset[key] || '');
    const prev = identity(old), fresh = identity(next);
    if (!fresh.some(Boolean) || fresh.every((value,i)=>value===prev[i])) return false;
    old.replaceWith(cleanCopy(next));
    return true;
  }

  function pageKey(raw){
    const url = new URL(raw,location.href);
    url.searchParams.delete('page');
    url.searchParams.delete('_dcb_auto_refresh');
    url.searchParams.sort();
    return url.origin+url.pathname.replace(/\/$/,'')+'?'+url.searchParams;
  }

  function swapPage(doc,url,automatic=false){
    const live=$('.gall_list tbody'), next=$('.gall_list tbody',doc);
    const pager=$(pagingSelector), nextPager=$(pagingSelector,doc);
    const page=new URL(url).searchParams.get('page') || '1';
    const rows=next ? $$('tr.ub-content',next).filter(isNormalPost) : [];
    const current=nextPager?.querySelector('[aria-current="page"],strong,em.on');
    if (!live || !pager || !nextPager || current?.textContent.trim()!==page ||
        !rows.length || rows.some(row=>!matchesArticle(row,postNo(row))) ||
        new Set(rows.map(postNo)).size!==rows.length) {
      throw Object.assign(Error('목록을 확인하지 못했습니다.'),{code:'INVALID_LIST_RESPONSE'});
    }
    const bodyCopy=cleanCopy(next), pagerCopy=cleanCopy(nextPager);
    if (shouldPause()) return;
    const requestedFrom=location.href;
    history.pushState({dcbListPage:true},'',url);
    browsingPages=true;
    clearActivity();
    lastHref=location.href;
    additions=new WeakMap();
    const before=new URL(requestedFrom);
    const append=features.appendSearch && !!before.searchParams.get('s_keyword')?.trim() &&
      Number(page)===Number(before.searchParams.get('page')||1)+1;
    let imported;
    if (append) {
      const existing=new Set();
      const source=Number(before.searchParams.get('page')||1);
      for (const row of $$('tr.ub-content',live).filter(isNormalPost)){
        row.dataset.dcbResultPage ||= String(source);
        if (Number(row.dataset.dcbResultPage)<Number(page)-4) row.remove();
        else existing.add(postNo(row));
      }
      imported=$$('tr.ub-content',bodyCopy).filter(row=>isNormalPost(row) && !existing.has(postNo(row)));
      for (const row of imported) row.dataset.dcbResultPage=page;
      live.append(...imported);
    } else {
      live.replaceChildren(...bodyCopy.children);
      imported=[...live.rows];
    }
    pager.replaceWith(pagerCopy);
    watchMarkers();
    const table=live.closest('table');
    if(!automatic) (append && imported.length?imported[0]:table)?.scrollIntoView({block:'start',behavior:'instant'});
    const heading=pagerCopy.querySelector('[aria-current="page"],strong,em.on');
    heading.tabIndex=-1;
    if (!append) heading.focus({preventScroll:true});
    document.dispatchEvent(new CustomEvent('dcb-soft-refresh',{detail:{added:0,rows:imported,navigated:true,appended:append}}));
  }

  function cloneRow(row){
    const cloned = cleanCopy(row);
    cloned.classList.add("dcb-auto-refresh-added");
    cloned.querySelectorAll("[id]").forEach((node) => {
      node.id = `${node.id}-dcb-refresh-${Date.now().toString(36)}`;
    });
    return cloned;
  }

  function mergeFreshRows(fetchedDoc){
    const liveBody = $(".gall_list tbody");
    const fetchedBody = $(".gall_list tbody", fetchedDoc);
    if (!liveBody) throw new Error("현재 목록 테이블을 찾지 못했습니다.");
    if (!fetchedBody) {
      const error = new Error("목록 형식이 아닌 응답입니다.");
      error.code = "INVALID_LIST_RESPONSE";
      throw error;
    }

    const existing = new Map($$("tr.ub-content", liveBody).filter(isNormalPost).map(row => [postNo(row),row]));
    const updated = [];
    const removed = [];
    const byId = new Map();
    for (const row of $$("tr.ub-content",fetchedBody)) {
      const id=postNo(row);
      if (id) byId.set(id,(byId.get(id)||0)+1);
    }
    if (features.refreshDeltas) {
      const currentPage=new URL(location.href).searchParams.get('page')||'1';
      for (const [id,row] of existing) {
        const onPage=!row.dataset.dcbResultPage || row.dataset.dcbResultPage===currentPage;
        row.toggleAttribute('data-dcb-absent', onPage && !byId.has(id));
        for (const cell of row.querySelectorAll('[data-dcb-delta]')) {
          delete cell.dataset.dcbDelta;
          delete cell.dataset.dcbRising;
        }
      }
    }
    const freshRows = [];
    const seen = new Set();
    let changed = 0;
    for (const row of $$("tr.ub-content", fetchedBody)) {
      const id = postNo(row);
      if (!id || seen.has(id) || isNoticeRow(row)) continue;
      seen.add(id);
      const live = existing.get(id);
      // Absence can mean a page boundary, filter or concurrent refresh.
      if (!matchesArticle(row,id)) {
        if (live && byId.get(id)===1 && row.dataset.no===id && matchesArticle(live,id) &&
            row.matches('.deleted,[data-deleted="1"]') && !row.querySelector('.gall_tit a[href]') &&
            /^삭제된 (게시물|게시글|글)(입니다)?[.]?$/.test(row.querySelector('.gall_tit')?.textContent.trim())) {
          removed.push(live);
        }
        continue;
      }
      if (live) {
        if (!matchesArticle(live,id)) continue;
        const writerChanged = updateWriter(live,row);
        if (writerChanged) updated.push(live);
        if (updateCounts(live,row) || writerChanged) changed++;
      } else if (freshRows.length < MAX_IMPORT_ROWS) {
        freshRows.push(row);
      }
    }
    for (const row of removed) row.remove();
    if (updated.length || removed.length) {
      document.dispatchEvent(new CustomEvent('dcb-soft-refresh',{detail:{added:0,rows:updated,removed:removed.length}}));
      changed+=removed.length;
    }
    if (!freshRows.length) return { added: 0, message: changed ? changed + "개 글 변경 반영" : "새 글 없음" };

    const fragment = document.createDocumentFragment();
    const importedRows = freshRows.map(cloneRow);
    if (showNewPosts) for (const row of importedRows) additions.set(row,postNo(row));
    importedRows.forEach((row) => fragment.appendChild(row));
    liveBody.insertBefore(fragment, insertAnchor(liveBody));

    document.dispatchEvent(new CustomEvent("dcb-soft-refresh", {
      detail: { added: importedRows.length, rows: importedRows }
    }));

    const keywords = features.refreshKeywords.toLowerCase().split(',').map(k=>k.trim()).filter(Boolean);
    const hits = keywords.length ? importedRows.filter(row=>{
      const title = row.querySelector('.gall_tit a')?.textContent.toLowerCase() || '';
      return keywords.some(k=>title.includes(k));
    }) : [];
    showMatches(hits);
    if (features.refreshRate || features.galleryMonitor) {
      samples.push({count:importedRows.length, at:Date.now()});
      samples = samples.filter(sample=>Date.now()-sample.at<600000).slice(-120);
    }
    return { added: importedRows.length, message: '새 글 '+importedRows.length+'개 반영'+(hits.length?' · 관심 글 '+hits.length+'개':'') };
  }

  function listUrl(){
    const url = new URL(location.href);
    url.searchParams.delete("_dcb_auto_refresh");
    return url.href;
  }

  function isExpectedListResponse(rawUrl, requestedUrl = listUrl()){
    try {
      const expected = new URL(requestedUrl);
      const actual = new URL(String(rawUrl || ""));
      return pageKey(actual) === pageKey(expected)
        && actual.searchParams.getAll('page').join(',') === expected.searchParams.getAll('page').join(',');
    } catch (_) {
      return false;
    }
  }

  function delayWhileActive(ms, generation){
    const deadline = Date.now() + Math.max(0, ms);
    return new Promise((resolve) => {
      const check = () => {
        if (!autoRefreshEnabled || shouldPause() || generation !== previewPauseGeneration) {
          resolve(false);
          return;
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          resolve(true);
          return;
        }
        setTimeout(check, Math.min(250, remaining));
      };
      check();
    });
  }

  async function requestAutoRefreshPermit(generation){
    const deadline = Date.now() + PERMIT_MAX_WAIT_MS;

    while (autoRefreshEnabled && !shouldPause() && generation === previewPauseGeneration && Date.now() < deadline) {
      let timeoutId = null;
      try {
        const permit = await Promise.race([
          chrome.runtime.sendMessage({ type: "dcb.autoRefreshPermit" }),
          new Promise((_, reject) => {
            timeoutId = setTimeout(
              () => reject(new Error("새로고침 요청 조정 시간 초과")),
              PERMIT_MESSAGE_TIMEOUT_MS
            );
          })
        ]);
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }

        if (!permit?.ok || generation !== previewPauseGeneration) return false;
        if (permit.granted) {
          const grantAgeMs = Date.now() - Number(permit.grantedAt);
          if (grantAgeMs >= 0 && grantAgeMs <= PERMIT_FRESHNESS_MS) return true;
          continue;
        }

        const remainingBudget = deadline - Date.now();
        const retryAfterMs = Math.min(
          remainingBudget,
          Math.max(250, Number(permit.retryAfterMs) || 250)
        );
        if (retryAfterMs <= 0) return false;
        lastStatus = "다른 창의 새로고침과 간격 조정 중";
        updateCountdown();
        if (!await delayWhileActive(retryAfterMs, generation)) return false;
      } catch (_) {
        return false;
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    }

    return false;
  }

  const searchPages=new Map();
  let lastScroll=0;
  function onSearchScroll(){
    const y=scrollY, down=y>lastScroll;
    lastScroll=y;
    if(!down || refreshing || shouldPause() || isTemporarilyPaused()) return;
    const current=new URL(location.href);
    if(!current.searchParams.get('s_keyword')?.trim()) return;
    const pager=$(pagingSelector);
    if(!pager || pager.getBoundingClientRect().top>innerHeight+160 || pager.getBoundingClientRect().bottom<0) return;
    const next=Number(current.searchParams.get('page')||1)+1;
    const link=$$('a[href]',pager).find(link=>{
      const url=new URL(link.href);
      return !url.username && !url.password && !url.hash && pageKey(url)===pageKey(current) &&
        url.searchParams.getAll('page').length===1 && url.searchParams.get('page')===String(next);
    });
    if(link) void performAutoRefresh(link.href,true);
  }
  function cachePage(url,doc){
    if(!features.searchCache || !new URL(url).searchParams.get('s_keyword') || doc.querySelector('.article_chkbox,.useradmin_btnbox')) return;
    const body=$('.gall_list',doc),pager=$(pagingSelector,doc);
    if(!body || !pager || body.rows?.length>150) return;
    const copy=document.implementation.createHTMLDocument('');
    copy.body.append(cleanCopy(body),cleanCopy(pager));
    searchPages.set(url,{time:Date.now(),copy});
    if(searchPages.size>5) searchPages.delete(searchPages.keys().next().value);
  }
  async function performAutoRefresh(pageUrl = null, automatic=false){
    if (refreshing || !autoRefreshEnabled || isTemporarilyPaused()) return;
    if (shouldPause()) {
      resetCountdown();
      return;
    }
    if (!$(".gall_list tbody")) {
      pauseAutoRefresh("목록 영역을 찾지 못했습니다", 30_000);
      return;
    }

    const wasResuming = resumingAfterPause;
    resumingAfterPause = false;
    refreshing = true;
    lastStatus = "자동 실행 중";
    updateCountdown();
    let timeoutId = null;
    const generation = previewPauseGeneration;
    const interrupted = () => generation !== previewPauseGeneration;

    try {
      const cached=pageUrl && searchPages.get(pageUrl);
      if(cached && Date.now()-cached.time<60000){
        swapPage(cached.copy,pageUrl,automatic);
        lastStatus='검색 결과 · 임시 저장본';
        return;
      }
      const permitted = await requestAutoRefreshPermit(generation);
      if (!permitted) {
        lastStatus = autoRefreshEnabled && !shouldPause()
          ? "다른 창에서 새로고침 중 · 다음 주기에 재시도"
          : "일시중지";
        return;
      }
      if (!autoRefreshEnabled || shouldPause() || interrupted()) {
        lastStatus = "일시중지";
        return;
      }

      const controller = new AbortController();
      refreshController = controller;
      timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const requestHref = location.href;
      const requestUrl = pageUrl || listUrl();
      const response = await fetch(requestUrl, {
        credentials: "include",
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status}`);
        error.status = response.status;
        error.retryAfterMs = retryAfterHeaderMs(response);
        throw error;
      }
      if (!isExpectedListResponse(response.url, requestUrl)) {
        const error = new Error("예상한 목록 주소가 아닌 응답입니다.");
        error.code = "INVALID_LIST_RESPONSE";
        throw error;
      }
      if (location.href !== requestHref || !autoRefreshEnabled || shouldPause() || interrupted()) {
        lastStatus = "주소 변경 감지 · 이전 응답 건너뜀";
        return;
      }
      const html = await response.text();
      if (location.href !== requestHref || !autoRefreshEnabled || shouldPause() || interrupted()) {
        lastStatus = "주소 변경 감지 · 이전 응답 건너뜀";
        return;
      }
      const fetchedDoc = new DOMParser().parseFromString(html, "text/html");
      if (pageUrl) {
        swapPage(fetchedDoc,pageUrl,automatic);
        cachePage(pageUrl,fetchedDoc);
        quietRounds=consecutiveFailures=0;
        lastStatus = wasResuming ? "자동 재개 완료 · 페이지 이동" : "페이지 이동 완료";
        return;
      }
      const result = mergeFreshRows(fetchedDoc);
      if (features.galleryMonitor && chrome.storage?.local) {
        const id = new URL(requestUrl,location.href).searchParams.get('id');
        if (/^[a-z0-9_-]+$/i.test(id)) {
          const key = 'dcbMonitor:'+location.pathname.split('board/')[0]+id;
          const at=Date.now();
          const counts=samples.filter(sample=>at-sample.at<600000).reduce((sum,sample)=>sum+sample.count,0);
          chrome.storage.local.set({[key]:{at,counts,samples,minutes:Math.max(1,Math.min(10,(at-started)/60000))}}).catch(()=>{});
        }
      }
      quietRounds = adaptive && !result.added ? Math.min(quietRounds + 1, quietFactors.length - 1) : 0;
      consecutiveFailures = 0;
      lastStatus = wasResuming ? `자동 재개 완료 · ${result.message}` : result.message;
    } catch (error) {
      if (interrupted() && !THROTTLE_STATUSES.has(Number(error?.status))) { lastStatus = "일시중지"; return; }
      consecutiveFailures += 1;
      const status = Number(error?.status);
      const invalidResponse = error?.code === "INVALID_LIST_RESPONSE";
      const timedOut = error?.name === "AbortError";
      const pauseMs = getFailurePause(error);

      if (pauseMs > 0) {
        const reason = invalidResponse
          ? "목록이 아닌 응답을 감지했습니다"
          : status === 429
            ? "HTTP 429 요청 제한을 감지했습니다"
            : status === 403
              ? "HTTP 403 접근 제한 응답을 받았습니다"
              : status === 503
                ? "HTTP 503 서버 일시 오류를 감지했습니다"
                : timedOut
                  ? `${consecutiveFailures}회 연속 응답 시간 초과`
                  : `${consecutiveFailures}회 연속 갱신 실패`;
        pauseAutoRefresh(reason, pauseMs);
      } else {
        lastStatus = timedOut
          ? `갱신 시간 초과 (${consecutiveFailures}/${FAILURE_LIMIT})`
          : `갱신 실패 (${consecutiveFailures}/${FAILURE_LIMIT}) · 연결 상태를 확인해 주세요.`;
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      refreshController = null;
      refreshing = false;
      if (autoRefreshEnabled) resetCountdown();
      else stopCountdown();
    }
  }

  function startAutoRefresh(){
    stopCountdown();
    if (!autoRefreshEnabled) return;

    resetCountdown();
    showCountdown();

    countdownInterval = setInterval(() => {
      if (!autoRefreshEnabled) return;

      if (temporaryPauseUntil > 0) {
        const pauseRemainingMs = temporaryPauseUntil - Date.now();
        if (pauseRemainingMs > 0) {
          remainingSeconds = Math.ceil(pauseRemainingMs / 1000);
          updateCountdown();
          return;
        }
        temporaryPauseUntil = 0;
        try { sessionStorage.removeItem(TEMP_PAUSE_SESSION_KEY); } catch (_) {}
        resumeCheckPending = true;
      }

      if (resumeCheckPending) {
        if (shouldPause()) {
          lastStatus = "대기 종료 · 화면이 활성화되면 자동 재개합니다";
          updateCountdown();
          return;
        }
        resumeCheckPending = false;
        resumingAfterPause = true;
        lastStatus = "대기 시간 종료 · 서버 상태를 확인하며 자동 재개합니다";
        remainingSeconds = 0;
        updateCountdown();
        void performAutoRefresh();
        return;
      }

      if (shouldPause()) {
        resetCountdown();
        return;
      }

      remainingSeconds -= 1;
      if (remainingSeconds <= 0) {
        performAutoRefresh();
      } else {
        updateCountdown();
      }
    }, 1000);
  }

  restoreTemporaryPause();

  function shortcut(event) {
    const action = globalThis.DCBSettingsSchema?.boardKey(event,features);
    if (!isListView() || isPreviewActive() || (action !== 2 && action !== 3)) return;
    event.preventDefault();
    if (action === 2) void performAutoRefresh();
    else {
      manualPause = !manualPause;
      onPreviewPauseChange(manualPause);
    }
  }

  const defaults = {automaticSearch:false,searchCache:false,appendSearch:false, galleryMonitor:false, refreshDeltas:false, refreshRate:false, refreshKeywords:'', boardKeys:false, boardKeyMap:'jkrpm', autoRefreshEnabled:false, autoRefreshInterval:60, autoRefreshAdaptive:false, autoRefreshPauseOnInteraction:false, autoRefreshNewPosts:false, autoRefreshPartialPaging:false};
  let configured = false;
  function applySettings(values){
    const wasConfigured = configured;
    configured = true;
    previewPauseGeneration++;
    refreshController?.abort();
    const wasEnabled = autoRefreshEnabled;
    const nextEnabled = values.autoRefreshEnabled === true;
    if (!nextEnabled || (wasConfigured && !wasEnabled)) {
      clearTemporaryPause();
      consecutiveFailures = 0;
    }
    document.removeEventListener('keydown',shortcut);
    if (nextEnabled && values.boardKeys) document.addEventListener('keydown',shortcut);
    else manualPause = false;
    if (features.refreshDeltas || features.refreshRate || features.galleryMonitor || !wasEnabled) clearActivity();
    if(!nextEnabled || features.refreshKeywords!==values.refreshKeywords) clearNotice();
    features = values;
    autoRefreshEnabled = nextEnabled;
    refreshInterval = clampInterval(values.autoRefreshInterval);
    partialPaging = values.autoRefreshPartialPaging === true;
    searchPages.clear();
    window.removeEventListener('scroll',onSearchScroll);
    if(nextEnabled && partialPaging && values.appendSearch && values.automaticSearch){
      lastScroll=scrollY;
      window.addEventListener('scroll',onSearchScroll,{passive:true});
    }
    adaptive = values.autoRefreshAdaptive === true;
    pauseOnInteraction = values.autoRefreshPauseOnInteraction === true;
    showNewPosts = values.autoRefreshNewPosts === true;
    watchMarkers();
    quietRounds = 0;
    if (autoRefreshEnabled) {
      if (!isTemporarilyPaused()) lastStatus = "대기 중";
      startAutoRefresh();
    } else {
      lastStatus = "OFF";
      stopCountdown();
    }
  }

  globalThis.DCBRuntimeSettingsCache.get(defaults, values => {
    const run = () => { if (!configured) applySettings(values); };
    if (globalThis.DCBStartupScheduler) globalThis.DCBStartupScheduler.schedule("auto-refresh:init", run, "background");
    else setTimeout(run, 100);
  });

  (globalThis.DCBRuntimeSettingsCache?.onChanged || chrome.storage.onChanged).addListener((changes, area) => {
    if (area !== "sync") return;
    if (Object.keys(defaults).some(key => changes[key])) globalThis.DCBRuntimeSettingsCache.get(defaults, applySettings);
  });

  function onPreviewPauseChange(open){
    if (open) {
      previewPauseGeneration += 1;
      refreshController?.abort();
    }
    if (autoRefreshEnabled) {
      resetCountdown();
    }
  }
  document.addEventListener("dcb-preview-state", (event) => {
    pausedByPreview = !!event.detail?.open;
    onPreviewPauseChange(pausedByPreview);
  });
  document.addEventListener("dcb-preview-lite-state", (event) => {
    pausedByLitePreview = !!event.detail?.open;
    onPreviewPauseChange(pausedByLitePreview);
  });

  document.addEventListener("visibilitychange", () => {
    onPreviewPauseChange(document.hidden);
  });

  function checkInteraction(event) {
    if (!autoRefreshEnabled || !pauseOnInteraction) return;
    const area = event.target.closest?.('.gall_list tbody,.list_search,#searchbox,input[name="s_keyword"]');
    if (!area || area.contains(event.relatedTarget)) return;
    onPreviewPauseChange(event.type === 'mouseover' || event.type === 'focusin');
  }
  for (const event of ['mouseover','mouseout','focusin','focusout']) document.addEventListener(event, checkInteraction, true);

  function handleUrlChange(){
    if (lastHref === location.href) return;
    lastHref = location.href;
    clearActivity();
    additions = new WeakMap();
    watchMarkers();
    quietRounds = 0;
    previewPauseGeneration++;
    refreshController?.abort();
    if (autoRefreshEnabled) {
      lastStatus = "주소 변경 감지";
      startAutoRefresh();
    }
  }

  ["pushState", "replaceState"].forEach((name) => {
    const original = history[name];
    if (typeof original !== "function" || original.__dcbAutoRefreshPatched) return;
    history[name] = function(...args){
      const result = original.apply(this, args);
      setTimeout(handleUrlChange, 0);
      return result;
    };
    history[name].__dcbAutoRefreshPatched = true;
  });

  document.addEventListener('click',event=>{
    if (!partialPaging || !autoRefreshEnabled || refreshing || isTemporarilyPaused() || shouldPause() || !event.isTrusted ||
        event.button!==0 || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link=event.target.closest?.('a[href]');
    if (!link || link.hasAttribute('download') || link.target && link.target!=='_self' ||
        !$(pagingSelector)?.contains(link) || link.closest('.gall_list, [data-dcb-owned]')) return;
    const url=new URL(link.href);
    if (url.hash || url.username || url.password || pageKey(url)!==pageKey(location.href) ||
        url.searchParams.getAll('page').length>1 || !/^[1-9]\d{0,6}$/.test(url.searchParams.get('page')||'1') ||
        (url.searchParams.get('page')||'1')===(new URL(location.href).searchParams.get('page')||'1')) return;
    event.preventDefault();
    event.stopPropagation();
    void performAutoRefresh(url.href);
  },true);
  window.addEventListener("popstate", () => {
    if (browsingPages && pageKey(lastHref)===pageKey(location.href) &&
        new URL(lastHref).searchParams.get('page')!==new URL(location.href).searchParams.get('page')) {
      refreshController?.abort();
      location.reload();
      return;
    }
    setTimeout(handleUrlChange,0);
  });
  window.addEventListener("beforeunload", stopCountdown);
})();
