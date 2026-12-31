// Shared defaults for persisted DCB settings. Missing keys stay missing in patches.
// Domain stores still own record normalization, migrations and transactional writes.
(() => {
  "use strict";
  if (globalThis.DCBSettingsSchema) return;
  const liteDelayMs = 600;
  const categories = { profanity:false, politics:false, poll:false, promotion:false, hate:false };
  const targets = { listTitle:true, viewTitle:true, viewBody:true, comments:true };
  const defaults = {
    settingsMotion: true,
    holidayEnabled: true,
    holidayMotion: true,
    holidayKorea: true,
    holidayJapan: true,
    holidayWest: true,
    memoColor: "",
    providerColor: "",
    badgeOrder: "",
    draftFormat: false,
    similarImages: false,
    dcconInfo: false,
    gifControl: false,
    previewPrefetch: false,
    previewContinuous: false,
    searchCache: false,
    automaticSearch: false,
    monitorScopes: "",
    backgroundMonitor: false,
    managerKey: "",
    managerReasons: "",
    managerLog: false,
    imageQuality: 85, imageEdge: 2048,
    writeGuard: false,
    writeDrafts: false,
    writeCount: false,
    writeTemplate: false,
    writeImages: false,
    imageRandom: false,
    screenImages: false,
    screenVideos: false,
    screenFocus: false,
    screenText: false,
    screenStealth: false,
    galleryProfiles: false,
    galleryOverrides: {},
    fontSizes: "",
    badgeColor: "",
    badgeFirst: false,
    appendSearch: false,
    boardSearch: false,
    boardBookmarks: false,
    mediaTools: false,
    managerTools: false,
    galleryMonitor: false,
    settingsHistory: false,
    conditionalRules: [],
    conditionalEnabled: false,
    conditionalPeek: false,
    previewHistory: false,
    previewLeft: false,
    previewRow: false,
    previewNoMedia: false,
    previewWide: false,
    previewRemember: false,
    previewSplit: false,
    previewTabs: false,
    commentTools: false,
    commentAuto: false,
    refreshDeltas: false,
    refreshRate: false,
    refreshKeywords: "",
    boardKeys: false,
    boardKeyMap: "jkrpm",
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
    previewLiteDelay: liteDelayMs / 1000,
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
    dcbImageBlockConfig: {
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
    },
    dcbImageBlockRecords: {},
    dcbImageBlockAuthorTargets: [],
    dcbImageAccountRules: {
      enabled: false,
      blockPosts: true,
      blockComments: true,
      ageRuleEnabled: false,
      maxPublicAgeDays: 30,
      postRuleEnabled: true,
      minPostCount: 5,
      commentRuleEnabled: true,
      minCommentCount: 10,
      ratioRuleEnabled: false,
      ratioPosts: 1,
      ratioComments: 1,
      ratioTolerance: 20,
      ratioMinActivity: 20,
      activityMatchMode: "both",
      holdWhileChecking: false,
      cacheHours: 72
    },
    dcbDcconBlockState: {
      version: 1,
      items: {},
      groups: {}
    },
    keywordBlockEnabled: false,
    blockedKeywords: [],
    keywordBlockTargets: targets,
    keywordBlockCategories: categories,
    keywordHideEnabled: false,
    hiddenKeywords: [],
    keywordHideTargets: targets,
    keywordHideCategories: categories,
    recentPostsEnabled: false,
    recentPostsLimit: 5,
    dcbMaskLastScope: undefined,
    dcbMaskWriterNames: "off",
    dcbShowWriterActivity: false,
    dcbFontFamily: "Noto Sans KR",
    dcbFontCustomFamily: "",
    dcbFontScale: 100,
    dcbApplyFontToDc: false
  };
  const profileKeys=Object.keys(defaults).filter(key=>
    !key.startsWith('holiday') &&
    !['settingsMotion','settingsHistory','galleryProfiles','backgroundMonitor','quickBlockButtonPositionSavedAt'].includes(key) &&
    (['boolean','number'].includes(typeof defaults[key]) || ['fontSizes','badgeOrder','providerColor','memoColor','badgeColor','boardKeyMap','managerKey'].includes(key)));
  const validScope=name=>/^\/(?:(?:mgallery|mini|person)\/)?[a-z0-9_-]{1,64}$/i.test(name);
  const choices = {
    blockMode: ["smart","redirect","block"],
    quickBlockButtonPosition: ["right-top","right-middle","right-bottom","left-top","left-middle","left-bottom","hidden"],
    userBlockReplyMode: ["show","hide"],
    userBlockTriggerMode: ["instant","contextMenu"],
    dcbMaskWriterNames: ["off","all","members"],
    dcbMaskLastScope: ["off","all","members"]
  };
  const ranges = {
    imageQuality: {min:10,max:100,step:1}, imageEdge: {min:320,max:8192,step:1},
    // Keep previously stored intervals, including non-multiples of the UI step.
    autoRefreshInterval: {min:10,max:600,step:10},
    delay: {min:0,max:10,step:0.5},
    previewLiteDelay: {min:0,max:500,step:0.1},
    recentPostsLimit: {min:1,max:5,step:1},
    repeatCommentsCount: {min:2,max:10,step:1},
    repeatCommentsLength: {min:1,max:50,step:1},
    dcbFontScale: {min:90,max:140,step:5},
    quickBlockButtonPositionSavedAt: {min:0,max:Number.MAX_SAFE_INTEGER,step:1}
  };

  function integer(value, fallback, min, max) {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  }

  function normalizeAccountRules(value = {}) {
    const base = defaults.dcbImageAccountRules;
    const source = value && typeof value === "object" ? value : {};
    return {
      enabled: source.enabled === true,
      blockPosts: source.blockPosts !== false,
      blockComments: source.blockComments !== false,
      ageRuleEnabled: false,
      maxPublicAgeDays: integer(source.maxPublicAgeDays, base.maxPublicAgeDays, 0, 3650),
      postRuleEnabled: source.postRuleEnabled !== false,
      minPostCount: integer(source.minPostCount, base.minPostCount, 0, 1_000_000),
      commentRuleEnabled: source.commentRuleEnabled !== false,
      minCommentCount: integer(source.minCommentCount, base.minCommentCount, 0, 1_000_000),
      ratioRuleEnabled: source.ratioRuleEnabled === true,
      ratioPosts: integer(source.ratioPosts, base.ratioPosts, 1, 9999),
      ratioComments: integer(source.ratioComments, base.ratioComments, 1, 9999),
      ratioTolerance: integer(source.ratioTolerance, base.ratioTolerance, 0, 100),
      ratioMinActivity: integer(source.ratioMinActivity, base.ratioMinActivity, 0, 1_000_000),
      activityMatchMode: source.activityMatchMode === "any" ? "any" : "both",
      holdWhileChecking: source.holdWhileChecking === true,
      cacheHours: integer(source.cacheHours, base.cacheHours, 24, 168)
    };
  }

  function freeze(value) {
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  }
  function valid(key,value) {
    if (!Object.hasOwn(defaults,key)) return true;
    if (key === 'galleryBlockEnabled' || key === 'hideDCGray') return value == null || typeof value === 'boolean';
    if (key === 'dcbMaskLastScope' && value == null) return true;
    if (Object.hasOwn(choices,key)) return choices[key].includes(value);
    if (Object.hasOwn(ranges,key)) {
      const {min,max} = ranges[key];
      if (!Number.isFinite(value) || value < min || value > max) return false;
      if (key === 'previewLiteDelay') return Number.isInteger(value * 10);
      return key === 'delay' || Number.isInteger(value);
    }
    if (key === 'conditionalRules') return validRules(value);
    if (key === 'galleryOverrides') return !!value && typeof value==='object' && !Array.isArray(value) &&
      Object.keys(value).length<=40 && JSON.stringify(value).length<7400 &&
      Object.entries(value).every(([scope,patch])=>validScope(scope) && patch && typeof patch==='object' &&
        !Array.isArray(patch) && Object.entries(patch).every(([k,v])=>profileKeys.includes(k) && valid(k,v)));
    if (key === 'monitorScopes') return typeof value==='string' && (!value || value.length<=400 &&
      value.split(',').length<=10 && value.split(',').every(v=>validScope(v.trim())));
    if (key === 'managerReasons') return typeof value==='string' && value.length<=400 && value.split('|').every(v=>v.length<=100);
    if (key === 'managerKey') return typeof value==='string' && (!value || /^[a-z]$/.test(value) && !'tbrlc'.includes(value));
    if (key === 'boardKeyMap') return typeof value === 'string' && /^[a-z]{5}$/.test(value) && new Set(value).size === 5;
    if (key === 'fontSizes') return typeof value==='string' && (!value || /^(1[0-9]|2[0-9]|3[0-2])(,(1[0-9]|2[0-9]|3[0-2])){2}$/.test(value));
    if (key === 'badgeOrder') return typeof value==='string' && (!value || value.split(',').map(s=>s.trim()).sort().join(',')==='메모,아이디,통신사');
    if (['badgeColor','providerColor','memoColor'].includes(key)) return typeof value==='string' && (!value || /^#[a-f0-9]{6}$/i.test(value));
    if (key === 'refreshKeywords') return typeof value === 'string' && value.length <= 200;
    const sample = defaults[key];
    if (Array.isArray(sample)) return Array.isArray(value) && value.every(entry => typeof entry === 'string');
    if (typeof sample !== 'object') return typeof value === typeof sample;
    if (value === null) return sample === null;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    if (sample === categories || sample === targets) {
      return Object.keys(sample).every(id => !Object.hasOwn(value,id) || typeof value[id] === 'boolean');
    }
    return true;
  }

  function migrate(key,value) {
    if (key === 'dcbImageBlockRecords' && typeof value === 'string') {
      try { return JSON.parse(value); } catch { return value; }
    }
    if (key === 'readPostsHighlightEnabled') {
      if (value === 1 || typeof value === 'string' && value.trim().toLowerCase() === 'true') return true;
      if (value === 0 || typeof value === 'string' && value.trim().toLowerCase() === 'false') return false;
    }
    if (Object.hasOwn(ranges,key) && !key.startsWith('repeatComments') &&
        typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())) return Number(value);
    return value;
  }

  function normalize(key,value,strict = false) {
    const migrated = migrate(key,value);
    if (valid(key,migrated)) return migrated;
    if (strict) throw Error('invalid-option');
    const fallback = defaults[key];
    if (key === 'conditionalRules') return fallback;
    if (Array.isArray(fallback) && Array.isArray(value)) return value.filter(item=>typeof item === 'string');
    if ((fallback === targets || fallback === categories) && value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(fallback).map(([k,v])=>[k,typeof value[k] === 'boolean' ? value[k] : v]));
    }
    return fallback;
  }

  function normalizePatch(input,strict = false) {
    const result = {...input};
    for (const key of Object.keys(result)) {
      if (['__proto__','prototype','constructor'].includes(key)) delete result[key];
      else if (Object.hasOwn(defaults,key)) result[key] = normalize(key,result[key],strict);
    }
    return result;
  }

  function normalizeChanges(changes) {
    const result = {...changes};
    for (const [key,change] of Object.entries(result)) {
      if (change?.newValue === undefined || !Object.hasOwn(defaults,key)) continue;
      result[key] = {...change,newValue:normalize(key,change.newValue)};
    }
    return result;
  }

  // Limit the installation seed to keys that were historically written at install.
  const installKeys = [
    "blockMode","builtinDcbestBlockEnabled","dcbestFilterEnabled","dcbestBlockedIds","userBlockReplyMode",
    "userBlockEnabled","userBlockTriggerMode","userBlockHoverHintEnabled","gamemecaBlockEnabled",
    "doryBlockEnabled","noticeBlockEnabled","dcbFontFamily","dcbFontCustomFamily","dcbFontScale",
    "dcbApplyFontToDc","previewEnabled","previewLiteEnabled","showMemberIpInfo","userMemoEnabled","recentPostsEnabled"
  ];
  function installPatch(seed) {
    const patch = {};
    for (const key of installKeys) if (seed[key] === undefined) patch[key] = defaults[key];
    if (seed.galleryBlockEnabled === undefined) {
      patch.galleryBlockEnabled = typeof seed.enabled === 'boolean' ? seed.enabled : defaults.enabled;
    }
    if (!Array.isArray(seed.blockedIds)) patch.blockedIds = [];
    const limit = numberInput('recentPostsLimit',Number.parseInt(seed.recentPostsLimit,10) || defaults.recentPostsLimit);
    if (limit !== seed.recentPostsLimit) patch.recentPostsLimit = limit;
    return patch;
  }

  function numberInput(key,raw) {
    const {min,max,step} = ranges[key];
    const value = String(raw).trim() ? Number(raw) : NaN;
    if (!Number.isFinite(value)) return defaults[key];
    const bounded = Math.max(min,Math.min(max,value));
    if (key === 'previewLiteDelay') return Math.round(bounded * 10) / 10;
    return Math.round(bounded / step) * step;
  }

  // The page and the worker must agree even before the first preference is saved.
  function usesLiteHoverDelayOnly(seconds = defaults.previewLiteDelay) {
    return valid('previewLiteDelay', seconds) && seconds <= 5;
  }

  const ruleFields = {
    gallery:'갤러리 ID', type:'작성자 유형 (회원/유동)', uid:'UID', ip:'공개 IP', nick:'닉네임',
    title:'제목', body:'본문', comment:'댓글', image:'이미지 (예/아니오)', dccon:'디시콘 (예/아니오)',
    votes:'추천 수', replies:'댓글 수', activity:'공개 글 수'
  };
  const ruleActions = {blur:'흐리게 표시', collapse:'한 줄 접기', warn:'경고 표시', hide:'숨기기', allow:'조건부 차단 예외'};
  function validRules(rules) {
    return Array.isArray(rules) && rules.length<=20 && JSON.stringify(rules).length<=2400 &&
      rules.every(rule=>rule && typeof rule.name==='string' && !!rule.name.trim() && rule.name.length<=40 &&
        Object.hasOwn(ruleActions,rule.action) && ['and','or'].includes(rule.mode) &&
        Number.isSafeInteger(rule.until) && rule.until>=0 && rule.until<8640000000000000 &&
        Array.isArray(rule.conditions) && rule.conditions.length>0 && rule.conditions.length<=10 &&
        rule.conditions.every(c=>c && Object.hasOwn(ruleFields,c.field) && ['eq','has','min','similar'].includes(c.op) &&
          typeof c.value==='string' && !!c.value.trim() && c.value.length<=100 &&
          (c.op!=='min' || /^\d+$/.test(c.value))));
  }
  function ruleMatch(rules,facts,now=Date.now()) {
    const test=({field,op,value})=>{
      if (facts[field]==null) return false;
      const text=String(facts[field]).trim().toLowerCase();
      const wanted=value.trim().toLowerCase();
      if (op==='min') return /^\d+$/.test(text) && Number(text)>=Number(wanted);
      if (op==='has') return text.includes(wanted);
      if (op==='similar') {
        // Sørensen–Dice over adjacent characters. Bound work on long bodies.
        const pairs=s=>new Set([...s.slice(0,500).replace(/\s/g,'')].map((c,i,a)=>c+(a[i+1]||'')));
        const a=pairs(text), b=pairs(wanted);
        let overlap=0;
        for(const pair of b) if(a.has(pair)) overlap++;
        return 2*overlap >= .8*(a.size+b.size);
      }
      return text===wanted;
    };
    let first=null;
    for(const rule of rules) {
      if (rule.until && rule.until<=now) continue;
      if (!rule.conditions[rule.mode==='and'?'every':'some'](test)) continue;
      if (rule.action==='allow') return null;
      first ||= rule;
    }
    return first;
  }
  function ruleFacts(root,writer,extra) {
    const get=selector=>root.querySelector(selector);
    const number=selector=>get(selector)?.textContent.replace(/[^0-9]/g,'') || undefined;
    const uid=writer?.dataset.uid || undefined;
    return {
      gallery:new URLSearchParams(location.search).get('id') || (location.hostname==='m.dcinside.com'?location.pathname.split('/')[2]:undefined),
      type:uid?'회원':writer?.dataset.ip?'유동':undefined, uid,
      ip:writer?.dataset.ip || undefined,
      nick:writer?.dataset.nick || writer?.querySelector('.nickname')?.textContent,
      activity:root.querySelector('[data-dcb-writer-activity]')?.dataset.dcbWriterActivity.match(/글\s*([\d,]+)/)?.[1].replace(/,/g,''),
      votes:number('.gall_recommend'), replies:number('.reply_num') || (get('.gall_tit')?'0':undefined),
      image:get('[data-dcb-omitted-image],.icon_pic,.icon_img,.gall_tit img,.write_div img,.dcbpv-article img,.dcbpv-comment-body img,.usertxt img,.thum-txtin img,.view_txt img')?'예':'아니오',
      dccon:get('[data-dcb-omitted-dccon],.dcbpv-dccon,.dccon,.coment_dccon_img,.coment_dccon_txt')?'예':'아니오',
      ...extra
    };
  }
  function isGalleryNotice(row){
    return !!row && (row.matches('.notice,.ub-notice,[data-type="notice"]') ||
      !!row.querySelector('.icon_notice,.sp-notice') ||
      [...row.querySelectorAll('.gall_subject,.gall_num')].some(cell=>cell.textContent.trim()==='공지'));
  }
  function boardKey(event, settings, preview = false) {
    if (!settings.boardKeys || !event.isTrusted || event.isComposing || event.keyCode === 229 ||
        event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        (!preview && event.target.closest?.('button,a')) ||
        event.target.closest?.('input,textarea,select,iframe,video,audio,[contenteditable],[role=textbox]')) return -1;
    return settings.boardKeyMap.indexOf(event.key.toLowerCase());
  }

  globalThis.DCBSettingsSchema = freeze({
    profileKeys, validScope, isGalleryNotice, boardKey, ruleMatch, ruleFields, ruleActions, ruleFacts,
    usesLiteHoverDelayOnly,
    defaults, liteDelayMs, choices, ranges, installPatch, normalizeAccountRules, valid, normalize, normalizePatch, normalizeChanges, numberInput
  });
})();
