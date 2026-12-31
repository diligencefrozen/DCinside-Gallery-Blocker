/* Shared preferences for the site Quick Menu. No page content is stored here. */
(() => {
  "use strict";
  const KEY = "dcbQuickMenu";
  const baseActions = {bottom:"맨 아래로",back:"이전 스크롤 위치",list:"게시글 목록",last:"마지막 읽은 글",refresh:"새로고침",prev:"이전 페이지",next:"다음 페이지",write:"글쓰기",search:"갤러리 검색",wide:"게시판 확장 모드",compact:"컴팩트 모드",read:"읽은 글 표시",auto:"자동 새로고침",theme:"주야간 모드 전환"};
  // Only existing settings are changed; saved rule lists and thresholds stay intact.
  const definitions = {
    wide:["게시판 확장 모드","contentCenteringEnabled",false,"all"],
    compact:["컴팩트 모드","compactListEnabled",false,"all"],
    read:["읽은 글 표시","readPostsHighlightEnabled",true,"all"],
    auto:["자동 새로고침","autoRefreshEnabled",false,"list"],
    gallery:["갤러리 차단","galleryBlockEnabled",true,"all"],
    dcbest:["실시간 베스트 차단","builtinDcbestBlockEnabled",true,"all"],
    bestFilter:["실시간 베스트 갤러리 필터","dcbestFilterEnabled",false,"all"],
    user:["사용자 차단","userBlockEnabled",true,"all"],
    keyword:["키워드 차단","keywordBlockEnabled",false,"all"],
    keywordHide:["키워드 숨기기","keywordHideEnabled",false,"all"],
    anonymous:["비회원 게시물·댓글 숨기기","hideAnonymousEnabled",false,"all"],
    foreign:["해외 IP 게시물·댓글 숨기기","hideForeignIpEnabled",false,"all"],
    activity:["활동이 적은 회원 차단","dcbImageAccountRules",false,"all","enabled"],
    images:["본문 이미지 차단","dcbImageBlockConfig",false,"view","enabled"],
    hideComments:["댓글 숨기기","hideComment",false,"view"],
    imageComments:["이미지 댓글 숨기기","hideImgComment",false,"view"],
    dccon:["디시콘 숨기기","hideDccon",false,"view"],
    textcon:["텍스트콘 숨기기","hideTextCon",false,"view"],
    notice:["운영자 광고·설문 글 숨기기","noticeBlockEnabled",true,"all"],
    gamemeca:["게임메카 글·댓글 숨기기","gamemecaBlockEnabled",true,"all"],
    dory:["댓글돌이 광고 숨기기","doryBlockEnabled",true,"all"],
    preview:["게시글 미리보기","previewEnabled",true,"list"],
    memo:["사용자 메모","userMemoEnabled",false,"all"],
    uid:["UID 표시","showUidBadge",false,"all"],
    memberIp:["회원 IP 정보 표시","showMemberIpInfo",true,"all"],
    writerActivity:["작성자 활동량 표시","dcbShowWriterActivity",false,"all"],
    hideGall:["갤러리 페이지 영역 숨기기","hideGallEnabled",true,"all"],
    font:["디시인사이드 글꼴 적용","dcbApplyFontToDc",false,"all"],
    linkWarn:["외부 링크 경고","linkWarnEnabled",true,"all"],
  };
  const features = Object.freeze(Object.fromEntries(Object.entries(definitions).map(([id,[label,key,fallback,scope,field]])=>[id,Object.freeze({label,key,fallback,scope,field})])));
  const actions = Object.freeze({...baseActions,...Object.fromEntries(Object.entries(features).map(([id,f])=>[id,f.label]))});
  const newIds = Object.keys(features).filter(id=>!(id in baseActions));
  const keys = [...new Set([...Object.values(features).map(f=>f.key),"enabled"])];
  const readKeys = Object.fromEntries(keys.map(key=>[key,null]));
  function isOn(id,settings={}) {
    const f=features[id];if(!f)return false;
    let value=settings[f.key];
    if(id==="gallery")value=value??settings.enabled;
    if(f.field)value=value?.[f.field];
    return typeof value==="boolean"?value:f.fallback;
  }
  async function toggle(id,api) {
    const f=features[id];if(!f||!api?.storage?.sync)throw new Error("Unsupported Quick Menu action");
    const sync=api.storage.sync;
    const data=await sync.get(id==="gallery"?{[f.key]:null,enabled:null}:{[f.key]:null});
    if(id==="images" && !data[f.key] && api.storage.local) data[f.key]=(await api.storage.local.get({[f.key]:null}))[f.key];
    const on=!isOn(id,data);
    const current=data[f.key];
    const patch=id==="gallery"?{[f.key]:on,enabled:on}:{[f.key]:f.field?{...(current&&typeof current==="object"?current:{}),[f.field]:on}:on};
    if(id==="keyword"||id==="keywordHide") {
      const response=await api.runtime.sendMessage({type:"dcb.keywordSettings.patch",patch});
      if(!response?.ok)throw new Error("Keyword settings update failed");
    }else{
      await sync.set(patch);
      if(id==="images"&&api.storage.local)await api.storage.local.set(patch);
    }
    return patch;
  }
  async function readSettings(api) {
    const data=await api.storage.sync.get(readKeys);
    if(!data.dcbImageBlockConfig && api.storage.local) data.dcbImageBlockConfig=(await api.storage.local.get({dcbImageBlockConfig:null})).dcbImageBlockConfig;
    return data;
  }
  function pageLinkMatches(current, candidate, direction) {
    try {
      const u=new URL(candidate,current), here=new URL(current);
      const page=Number(here.searchParams.get("page")||1);
      const path=here.pathname.replace(/\/view\/?$/,"/lists/").replace(/\/$/,"");
      const id=here.searchParams.get("id");
      return !!id && [1,-1].includes(direction) && Number.isSafeInteger(page)&&page>=1&&page+direction>=1 &&
        u.origin===here.origin && u.pathname.replace(/\/$/,"")===path && u.searchParams.get("id")===id && !u.searchParams.has("no") && Number(u.searchParams.get("page")||1)===page+direction;
    }catch(_){return false;}
  }
  const order = Object.keys(actions);
  const defaults = Object.freeze({enabled:true, side:"right", layout:"horizontal", size:"medium", opacity:100, gap:16, scope:"all", shortcuts:false, marker:true, order:Object.freeze([...order]), hidden:Object.freeze([...newIds])});
  const bounded = (value, fallback, min, max) => typeof value === "number" && Number.isFinite(value) ? Math.min(max,Math.max(min,Math.round(value))) : fallback;
  function normalize(value) {
    const v = value && typeof value === "object" ? value : {};
    const valid = list => Array.isArray(list) ? [...new Set(list.filter(id => order.includes(id)))] : [];
    const sorted = valid(v.order);
    return {enabled:v.enabled !== false,side:v.side === "left" ? "left":"right",layout:["vertical","horizontal","grid"].includes(v.layout)?v.layout:defaults.layout,size:["small","medium","large"].includes(v.size)?v.size:defaults.size,opacity:bounded(v.opacity,100,40,100),gap:bounded(v.gap,16,8,48),scope:["list","view","all"].includes(v.scope)?v.scope:"all",shortcuts:v.shortcuts === true,marker:v.marker !== false,order:[...sorted,...order.filter(id=>!sorted.includes(id))],hidden:[...new Set([...valid(v.hidden),...newIds.filter(id=>!sorted.includes(id))])]};
  }
  const featureIcons = Object.freeze({
    gallery:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 9 6 6m0-6-6 6"/>',
    dcbest:'<path d="m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>',
    bestFilter:'<path d="M3 5h18l-7 8v5l-4 2v-7z"/>',
    user:'<circle cx="10" cy="7" r="4"/><path d="M3 20v-2a7 7 0 0 1 11-6m2 3 5 5m0-5-5 5"/>',
    keyword:'<path d="M4 6h16M8 6l4 13M16 6l-4 13M4 19h3m10 0h3"/>',
    keywordHide:'<path d="M4 6h16M8 6l4 13M16 6l-4 13M3 3l18 18"/>',
    anonymous:'<circle cx="12" cy="8" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2M3 3l18 18"/>',
    foreign:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 0 0 18m0-18a14 14 0 0 1 0 18"/>',
    activity:'<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    images:'<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m3 17 5-5 5 5 3-3 5 5M3 3l18 18"/>',
    hideComments:'<path d="M20 11a8 8 0 0 1-8 8H8l-4 2 1-5A8 8 0 1 1 20 11ZM3 3l18 18"/>',
    imageComments:'<path d="M20 11a8 8 0 0 1-8 8H8l-4 2 1-5A8 8 0 1 1 20 11Z"/><rect x="8" y="7" width="8" height="7" rx="1"/>',
    dccon:'<circle cx="12" cy="12" r="9"/><path d="M8 14s1 3 4 3 4-3 4-3M8 9h.01M16 9h.01M3 3l18 18"/>',
    textcon:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 9h8m-4 0v6M3 3l18 18"/>',
    notice:'<path d="M5 9h3l10-5v16L8 15H5zM8 15l2 6M3 3l18 18"/>',
    gamemeca:'<path d="M7 8h10a4 4 0 0 1 4 4l1 5c0 2-2 3-4 1l-3-3H9l-3 3c-2 2-4 1-4-1l1-5a4 4 0 0 1 4-4Z M7 10v5m-2.5-2.5h5M16 12h.01M19 14h.01"/>',
    dory:'<path d="M4 12c4-6 10-6 14 0-4 6-10 6-14 0Zm14 0 4-4v8zM8 11h.01"/>',
    preview:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 14h8m-8 3h5"/>',
    memo:'<path d="M5 3h14v12l-6 6H5zM13 21v-6h6M8 8h8m-8 4h5"/>',
    uid:'<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="10" r="2"/><path d="M5 16c0-4 6-4 6 0m3-6h4m-4 4h4"/>',
    memberIp:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8m-4-4v4M7 8v4m3-4h3a2 2 0 0 1 0 4h-3V8"/>',
    writerActivity:'<path d="M4 20V4m0 16h16M8 16v-4m4 4V7m4 9V9m4 7V4"/>',
    hideGall:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18m-9 0v11M3 3l18 18"/>',
    font:'<path d="M4 19 12 4l8 15M7 13h10"/>',
    linkWarn:'<path d="m12 3 10 18H2zM12 9v5m0 3h.01"/>',
    wide:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 12h8m-6-3-3 3 3 3m4-6 3 3-3 3"/>',
    compact:'<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
    read:'<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
    auto:'<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2M9 2h6"/>',
  });
  globalThis.DCBQuickMenuConfig = Object.freeze({KEY,actions,baseActions:Object.freeze(baseActions),features,defaults,normalize,keys:Object.freeze(keys),isOn,toggle,readSettings,pageLinkMatches,featureIcons});
})();
