// Page/long-panel top and article comments shortcuts above bottom-right controls.
(() => {
  "use strict";
  if (!["gall.dcinside.com","m.dcinside.com"].includes(location.hostname) || window.top !== window ||
      globalThis.__DCB_SITE_SCROLL_TOP__) return;
  if (location.hostname === "gall.dcinside.com" && !/^\/(?:mgallery\/|mini\/|person\/)?board\/(?:lists|view)/.test(location.pathname)) return;
  globalThis.__DCB_SITE_SCROLL_TOP__ = true;
  const config = globalThis.DCBQuickMenuConfig;
  const api = globalThis.browser || globalThis.chrome;
  const init = () => {
    const host = document.createElement("div");
    host.id = "dcb-site-scroll-top"; host.dataset.dcbOwned = "scroll-top";
    host.style.cssText = "position:fixed;right:16px;bottom:16px;width:44px;height:44px;z-index:2147483000;display:none";
    const shadow = host.attachShadow({mode:"open"});
    const style = document.createElement("style");
    style.textContent = ".controls{display:flex;flex-direction:column;gap:8px}button{box-sizing:border-box;width:44px;height:44px;border:1px solid #617eff;border-radius:50%;background:#263761;color:white;font:26px system-ui;cursor:pointer;box-shadow:0 3px 12px #0005}button[hidden],.comments-count[hidden]{display:none!important}button.comments{font-size:12px;font-weight:700;padding:2px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;line-height:1.15}.comments-count{font-size:11px;max-width:38px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}button:hover{background:#3553a0}button:focus-visible{outline:3px solid #8ab4ff;outline-offset:3px}@media(prefers-reduced-motion:reduce){button{scroll-behavior:auto}}";
    const button = document.createElement("button");
    button.type = "button"; button.textContent = "↑"; button.setAttribute("aria-label","맨 위로 이동"); button.title = "맨 위로 이동";
    const comments = document.createElement("button");
    comments.type = "button"; comments.className = "comments";
    const commentLabel = document.createElement("span"); commentLabel.textContent = "댓글";
    const commentCount = document.createElement("span"); commentCount.className = "comments-count"; commentCount.hidden = true;
    comments.append(commentLabel,commentCount);
    comments.title = "댓글로 이동"; comments.setAttribute("aria-label","댓글로 이동"); comments.hidden = true;
    const controls = document.createElement("div"); controls.className = "controls";
    const legacy = document.createElement("div"); legacy.className = "legacy-controls";
    legacy.append(button,comments);
    const quickGroup = document.createElement("div"); quickGroup.className = "quick-group"; quickGroup.hidden = true;
    controls.append(quickGroup,legacy); shadow.append(style,controls); document.body.append(host);
    // Keep the legacy top and comments controls independent of the Quick Menu.
    let prefs = null, expanded = false, previous = null, latestNo = "", lastRow = null, prefsRevision = 0, historyRevision = 0;
    const settings = {};
    const pendingToggles = new Set();
    const changedSettings = new Set();
    const storage = api?.storage;
    const launcher = document.createElement("button");
    launcher.type = "button"; launcher.className = "launcher"; launcher.title = "퀵 메뉴"; launcher.setAttribute("aria-label", "퀵 메뉴");
    launcher.setAttribute("aria-expanded","false"); launcher.setAttribute("aria-controls","dcb-quick-panel"); launcher.hidden = true;
    const panel = document.createElement("div"); panel.id = "dcb-quick-panel"; panel.className = "panel"; panel.hidden = true;
    panel.setAttribute("role","group"); panel.setAttribute("aria-label","퀵 메뉴 기능");
    const status = document.createElement("div"); status.className = "status"; status.setAttribute("role","status");
    const markerStyle = document.createElement("style"); markerStyle.dataset.dcbOwned = "quick-menu";
    markerStyle.textContent = '.gall_list tr[data-dcb-quick-last] > .gall_tit > a:first-of-type::after{content:" 마지막 열람";display:inline-block;margin-inline-start:6px;padding:1px 5px;border:1px solid #6276b5;border-radius:4px;color:#6276b5;font-size:10px;line-height:1.4;vertical-align:middle}';
    document.head.append(markerStyle);
    // Inline line icons keep the toolbar independent of icon fonts and network requests.
    const paths = {
      menu:'<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
      close:'<path d="m6 6 12 12M18 6 6 18"/>',
      top:'<path d="M5 5h14M12 20V9m-5 5 5-5 5 5"/>',
      bottom:'<path d="M5 19h14M12 4v11m-5-5 5 5 5-5"/>',
      back:'<path d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12"/>',
      list:'<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
      comments:'<path d="M20 11.5a8 8 0 0 1-8 8h-1l-6 2 1.5-4A8 8 0 1 1 20 11.5Z"/>',
      last:'<path d="M6 4h12v16l-6-4-6 4z"/><path d="m9 10 2 2 4-4"/>',
      refresh:'<path d="M20 5v5h-5M4 19v-5h5M5 10a7 7 0 0 1 12-5l3 5M19 14a7 7 0 0 1-12 5l-3-5"/>',
      prev:'<path d="m15 6-6 6 6 6"/>',next:'<path d="m9 6 6 6-6 6"/>',
      write:'<path d="m14 5 5 5M4 20l5-1 12-12-4-4L5 15l-1 5Z"/>',
      search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
      wide:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 12h8m-6-3-3 3 3 3m4-6 3 3-3 3"/>',
      compact:'<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
      read:'<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
      auto:'<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2M9 2h6"/>',
      theme:'<path d="M20 15a8.5 8.5 0 0 1-11-11 8.5 8.5 0 1 0 11 11Z"/>',
    };
    function icon(id) {
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");
      svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.7");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
      // All markup comes from the static local paths above.
      svg.innerHTML=paths[id] || config?.featureIcons[id] || paths.menu;svg.classList.add("qm-icon", "icon-"+id);return svg;
    }
    launcher.append(icon("menu"),icon("close"));
    const arrowText=document.createElement("span");arrowText.className="legacy-arrow";arrowText.textContent="↑";
    button.replaceChildren(arrowText,icon("top"));
    comments.prepend(icon("comments"));
    const extra = document.createElement("style"); extra.textContent = `
      :host{--qm-bg:var(--dcb-ice-pane,#fff);--qm-fg:var(--dcb-ice-ink,#30343b);--qm-border:var(--dcb-ice-line,#e0e3e8);--qm-hover:var(--dcb-ice-wash,#f1f3f5);--qm-active:var(--dcb-ice-selected,#e5edff);--qm-accent:var(--dcb-ice-link,#315fc6);--qm-shadow:var(--dcb-ice-edge,0 4px 18px #18243a19,0 1px 3px #18243a12)}
      :host([data-theme=dark]){--qm-bg:var(--dcb-ice-pane,#202226);--qm-fg:var(--dcb-ice-ink,#e2e5e9);--qm-border:var(--dcb-ice-line,#3a3d44);--qm-hover:var(--dcb-ice-wash,#30343b);--qm-active:var(--dcb-ice-selected,#263b59);--qm-accent:var(--dcb-ice-link,#a3c4ff);--qm-shadow:var(--dcb-ice-edge,0 4px 18px #0005)}
      .controls:not(.menu) button{background:var(--qm-bg);color:var(--qm-fg);border-color:var(--qm-border);box-shadow:var(--qm-shadow)}
      .controls:not(.menu) button:hover{background:var(--qm-hover)}
      .legacy-controls{display:flex;flex-direction:column;gap:8px}
      .legacy-controls[hidden],.quick-group[hidden]{display:none!important}
      .quick-group{display:flex;flex-direction:column;gap:6px;min-width:0}
      .controls.menu{flex-direction:row;gap:6px;align-items:flex-end;justify-content:flex-end;min-width:0}
      :host([data-side=left]) .controls.menu{flex-direction:row-reverse}
      .menu .legacy-controls{flex-direction:row;gap:6px;flex:none;align-items:flex-end}
      .menu .quick-group{flex:1;align-items:stretch}
      .controls.menu.narrow{flex-direction:column;align-items:flex-end}
      :host([data-side=left]) .controls.menu.narrow{flex-direction:column;align-items:flex-start}
      .controls.menu.narrow .quick-group{width:100%}
      .menu button{display:flex;align-items:center;justify-content:center;position:relative;box-sizing:border-box;border:0;border-radius:8px;background:transparent;color:var(--qm-fg);box-shadow:none;padding:0;font:12px system-ui;cursor:pointer;flex-shrink:0}
      .menu .legacy-controls button{width:var(--dcb-qm-launch,44px);height:var(--dcb-qm-launch,44px);border:1px solid var(--qm-border);border-radius:12px;background:var(--qm-bg);box-shadow:var(--qm-shadow);font:24px system-ui}
      .menu .legacy-controls button.comments{font:600 11px/1.15 system-ui;flex-direction:column;gap:2px}
      .menu .legacy-controls .comments-count{font:600 10px/1.15 system-ui;max-width:calc(var(--dcb-qm-launch,44px) - 8px)}
      .menu button:hover:not(:disabled){background:var(--qm-hover)}
      .menu button:focus-visible{outline:2px solid var(--qm-accent);outline-offset:-2px}
      .menu button:disabled{opacity:.34;cursor:default}
      .menu button[aria-pressed=true]{background:var(--qm-active);color:var(--qm-accent)}
      .legacy-controls .qm-icon{display:none}
      .menu .legacy-controls .qm-icon{display:block}
      .menu .legacy-controls .legacy-arrow,.menu .legacy-controls button.comments > span:not(.comments-count){display:none}
      .qm-icon{width:var(--dcb-qm-icon,20px);height:var(--dcb-qm-icon,20px);flex:none;pointer-events:none}
      .menu .launcher{width:var(--dcb-qm-launch,44px);height:var(--dcb-qm-launch,44px);border:1px solid var(--qm-border);border-radius:12px;background:var(--qm-bg);box-shadow:var(--qm-shadow);align-self:flex-end}
      :host([data-side=left]) .menu .launcher{align-self:flex-start}
      .launcher[aria-expanded=false] .icon-close,.launcher[aria-expanded=true] .icon-menu{display:none}
      .panel{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;padding:5px;border:1px solid var(--qm-border);border-radius:12px;background:var(--qm-bg);box-shadow:var(--qm-shadow);overflow:auto;box-sizing:border-box;max-height:65vh;overscroll-behavior:contain;min-width:0}
      .panel[hidden]{display:none!important}.panel.vertical{grid-template-columns:1fr}
      .panel button{width:100%;height:var(--dcb-qm-size,36px)}
      .controls.menu.horizontal .quick-group{flex-direction:row;align-items:flex-end;gap:0;justify-content:flex-end}
      :host([data-side=left]) .controls.menu.horizontal .quick-group{flex-direction:row-reverse}
      .controls.menu.horizontal.open .quick-group{background:var(--qm-bg);border:1px solid var(--qm-border);border-radius:14px;box-shadow:var(--qm-shadow);padding:4px;box-sizing:border-box;align-items:center}
      .controls.menu.horizontal.open .quick-group .panel{grid-template-columns:repeat(auto-fit,minmax(var(--dcb-qm-size,36px),1fr));flex:1;border:0;background:transparent;box-shadow:none;border-radius:0;padding:0;gap:3px}
      .controls.menu.horizontal.open .quick-group .launcher{width:var(--dcb-qm-size,36px);height:var(--dcb-qm-size,36px);border:0;box-shadow:none;border-radius:8px;align-self:center;background:transparent;margin-inline-start:4px}
      :host([data-side=left]) .controls.menu.horizontal.open .quick-group .launcher{margin-inline-start:0;margin-inline-end:4px}
      .status{grid-column:1/-1;color:var(--qm-fg);font:11px system-ui;overflow-wrap:anywhere}.status:empty{display:none}
      .legacy-controls button,.menu .panel,.menu .launcher,.controls.menu.horizontal.open .quick-group{
        backdrop-filter:var(--dcb-ice-blur, none);
        background-image:var(--dcb-ice-shine, none);
      }
      .controls.menu.horizontal.open :is(.panel,.launcher){backdrop-filter:none}
      :host(:hover),:host(:focus-within){opacity:1!important}
    `; shadow.append(extra); quickGroup.append(panel,launcher);
    const menuButtons = new Map();
    const mobile = location.hostname === "m.dcinside.com";
    const mobileActions = new Set(["gallery","dcbest","user","keyword","keywordHide","anonymous","activity","images","hideComments","imageComments","dccon"]);
    const mode = () => mobile ? (/\/\d+\/?$/.test(location.pathname) && location.pathname.split("/").filter(Boolean).length === 3 ? "view":"list") : (/\/board\/view(?:\/|$)/.test(location.pathname)?"view":"list");
    const enabled = () => !!prefs?.enabled && (!mobile || /^\/(board|mini|person)\//.test(location.pathname)) && (prefs.scope === "all" || prefs.scope === mode());
    const behavior = () => matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto":"smooth";
    function native(selector) {
      for (const el of document.querySelectorAll(selector)) {
        if (el.closest("[data-dcb-owned],:is(#dcb-preview-overlay,#dcb-preview-lite),.dcbpv-overlay,[hidden]")) continue;
        const r=el.getBoundingClientRect(); if(r.width>0 && r.height>0 && getComputedStyle(el).visibility!=="hidden") return el;
      }
      return null;
    }
    const listTarget = () => native(".gall_listwrap,.gall_list,.list_array_option,.list_wrap .gall_list,.gall-detail-lst,.gall-detail-list");
    const searchTarget = () => native(".list_search input:not([type=hidden]),#search_keyword,.search_wrap input:not([type=hidden])") || native(".list_search");
    const writeTarget = () => native(".output_array .btn_write,.list_bottom_btnbox .btn_write,.btn_write");
    const themeTarget = () => native("a.darkonoff[onclick*='darkmode'],.darkmodebox a[onclick*='darkmode'],a[onclick*='darkmode()']");
    const pagingTarget = direction => {
      const box=native(".bottom_paging_box,.bottom_paging,.paging,.pagination");
      if(!box || !config)return null;
      for(const a of box.querySelectorAll("a[href]")) {
        if(config.pageLinkMatches(location.href,a.getAttribute("href"),direction))return a;
      }
      return null;
    };
    const galleryPrefix = () => {const m=location.pathname.match(/^\/(?:(mgallery|mini|person)\/)?board\/(?:lists|view)\/?$/),id=new URL(location.href).searchParams.get("id");return m && /^[a-z0-9_-]{1,80}$/i.test(id||"") ? `${m[1]||"gallery"}:${id.toLowerCase()}:`:null;};
    function readHistory(snapshot) {
      const prefix=galleryPrefix(); let max=0;latestNo="";
      if(prefix && snapshot && typeof snapshot==="object") for(const [id,stamp] of Object.entries(snapshot)) if(id.startsWith(prefix) && /^\d{1,20}$/.test(id.slice(prefix.length)) && Number.isFinite(stamp) && stamp>max) {max=stamp;latestNo=id.slice(prefix.length);}
      dirty=true;schedule();
    }
    function syncMarker() {
      const next = enabled() && prefs.marker && latestNo ? native(`.gall_list tr[data-no="${latestNo}"]`) : null;
      if(lastRow!==next){lastRow?.removeAttribute("data-dcb-quick-last");lastRow=next;}
      if(next && !next.hasAttribute("data-dcb-quick-last")) next.setAttribute("data-dcb-quick-last","");
    }
    function remember(target=root()) {if(target?.isConnected) previous={target,top:target.scrollTop};}
    function move(target,top,save=true) {if(save) remember(target);const options={top,behavior:behavior()};if(target===root()) window.scrollTo(options);else target.scrollTo(options);}
    function jump(el) {if(!el) return false;remember(root());el.scrollIntoView({block:"start",behavior:behavior()});return true;}
    function collapse() {expanded=false;launcher.setAttribute("aria-expanded","false");dirty=true;schedule();}
    const nativeList = () => {
      const u=new URL(location.href);if(mode()!=="view") return null;
      if (mobile) { u.pathname=u.pathname.replace(/\/\d+\/?$/,""); return u; }
      u.pathname=u.pathname.replace(/\/view\/?$/,"/lists/");u.searchParams.delete("no");return u;
    };
    const previousList = () => {try {const ref=new URL(document.referrer), dest=nativeList();return dest && ref.origin===dest.origin && ref.pathname.replace(/\/$/,"")===dest.pathname.replace(/\/$/,"") && ref.searchParams.get("id")===dest.searchParams.get("id") && history.length>1;}catch(_){return false;}};
    const features=config?.features || {};
    function available(id) {
      if(features[id])return (!mobile || mobileActions.has(id)) && !!storage?.sync && !pendingToggles.has(id) && (features[id].scope==="all"||features[id].scope===mode());
      switch(id){case "back":return !!previous?.target?.isConnected;case "comments":return !!commentTarget();case "list":return !!(listTarget()||nativeList());case "last":return !!(latestNo && native(`.gall_list tr[data-no="${latestNo}"]`));case "prev":return !!pagingTarget(-1);case "next":return !!pagingTarget(1);case "write":return !!writeTarget();case "search":return !!searchTarget();case "theme":return !!themeTarget();default:return true;}
    }
    async function run(id) {
      if(!enabled() || !available(id)) return;
      status.textContent="";
      if(features[id]) {pendingToggles.add(id);schedule();try{Object.assign(settings,await config.toggle(id,api));}catch(_){status.textContent="설정을 저장하지 못했습니다.";}finally{pendingToggles.delete(id);schedule();}return;}
      collapse();launcher.focus({preventScroll:true});
      const target=host._scrollTarget || root();
      switch(id){
        case "top":move(target,0);break;
        case "bottom":move(target,target.scrollHeight);break;
        case "back":{const p=previous;previous=null;if(p?.target.isConnected)move(p.target,p.top,false);break;}
        case "list":if(previousList())history.back();else if(!jump(listTarget()) && nativeList())location.assign(nativeList().href);break;
        case "comments":jump(commentTarget());break;
        case "last":jump(native(`.gall_list tr[data-no="${latestNo}"]`));break;
        case "search":{const el=searchTarget();if(jump(el) && el.matches("input"))el.focus({preventScroll:true});break;}
        case "write":writeTarget()?.click();break;
        case "prev":pagingTarget(-1)?.click();break;
        case "next":pagingTarget(1)?.click();break;
        case "theme":themeTarget()?.click();break;
        case "refresh":location.reload();break;
      }
      schedule();
    }
    if(config) for(const [id,label] of Object.entries(config.actions)) {
      const b=document.createElement("button");b.type="button";b.dataset.action=id;b.append(icon(id));b.title=label;b.setAttribute("aria-label",label);b.addEventListener("click",()=>run(id));menuButtons.set(id,b);
    }
    function applyPrefs(raw) {
      prefs=config.normalize(raw);expanded=false;launcher.setAttribute("aria-expanded","false");dirty=true;
      for(const id of prefs.order){const b=menuButtons.get(id);if(b)panel.append(b);}panel.append(status);
      host.dataset.side=prefs.side;panel.className="panel "+prefs.layout;schedule();
    }
    if(config && storage?.sync){
      storage.onChanged?.addListener((changes,area)=>{
        if(area==="sync"){if(changes[config.KEY]){prefsRevision++;applyPrefs(changes[config.KEY].newValue);}for(const key of config.keys)if(changes[key]){changedSettings.add(key);settings[key]=changes[key].newValue;}schedule();}
        if(area==="local"&&changes.dcbImageBlockConfig){config.readSettings(api).then(data=>{settings.dcbImageBlockConfig=data.dcbImageBlockConfig;schedule();}).catch(()=>{});}
        if(area==="local"&&changes.dcbReadPosts){historyRevision++;readHistory(changes.dcbReadPosts.newValue);}
      });
      const rev=prefsRevision;
      Promise.all([config.readSettings(api),storage.sync.get({[config.KEY]:null})]).then(([data,menu])=>{for(const key of config.keys)if(!changedSettings.has(key))settings[key]=data[key];if(rev===prefsRevision)applyPrefs(menu[config.KEY]);else schedule();}).catch(()=>{});
      const hrev=historyRevision; if(storage.local)Promise.resolve(storage.local.get({dcbReadPosts:null})).then(data=>{if(hrev===historyRevision)readHistory(data.dcbReadPosts);}).catch(()=>{});
    }
    launcher.addEventListener("click",()=>{expanded=!expanded;launcher.setAttribute("aria-expanded",String(expanded));status.textContent="";dirty=true;schedule();});
    document.addEventListener("pointerdown",event=>{if(expanded && !event.composedPath().includes(host))collapse();},true);
    document.addEventListener("keydown",event=>{
      if(!enabled() || event.defaultPrevented || event.repeat || event.isComposing || event.composedPath().some(n=>n.matches?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],:is(#dcb-preview-overlay,#dcb-preview-lite),.dcbpv-overlay')))return;
      if(event.key==="Escape" && expanded){event.preventDefault();collapse();launcher.focus({preventScroll:true});return;}
      if(!prefs.shortcuts || !event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey)return;
      const id={KeyT:"top",KeyB:"bottom",KeyR:"back",KeyL:"list",KeyC:"comments"}[event.code];if(id && !prefs.hidden.includes(id) && available(id)){event.preventDefault();run(id);}
    });
    let active = document.scrollingElement, frame = 0, timer = 0, dirty = true, candidates = [], movingUntil = 0;
    const root = () => document.scrollingElement || document.documentElement;
    const isView = () => location.hostname === "m.dcinside.com" || /^\/(?:mgallery\/|mini\/|person\/)?board\/view(?:\/|$)/.test(location.pathname);
    const updatedTotals = new WeakSet();
    function commentTarget() {
      if (!isView()) return null;
      const no = new URL(location.href).searchParams.get("no");
      const matches = node => {
        if (!node || node.closest('[data-dcb-owned], :is(#dcb-preview-overlay,#dcb-preview-lite), .dcbpv-overlay, [hidden]')) return false;
        const idNo = node.id.match(/^comment_wrap_(\d+)$/)?.[1], dataNo = node.getAttribute("data-article-no");
        if (no && ((idNo && idNo !== no) || (dataNo && dataNo !== no))) return false;
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== "hidden";
      };
      if (no && /^\d+$/.test(no)) {
        const exact = document.getElementById("comment_wrap_"+no);
        if (matches(exact)) return exact;
        const scoped = document.querySelector('.comment_wrap[data-article-no="'+no+'"]');
        if (matches(scoped)) return scoped;
      }
      if (mobile) return native(".comment_wrap,#comment_wrap,.comment_box,.comment-lst,.comment-list");
      const fallback = [...document.querySelectorAll(".comment_wrap, #comment_wrap")].filter(matches);
      return fallback.length === 1 ? fallback[0] : null;
    }
    function commentTotal(target) {
      if (!target) return null;
      const parse = value => {
        const text = String(value || "").replace(/\s/g, "");
        if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) return null;
        const count = Number(text.replaceAll(",", ""));
        return Number.isSafeInteger(count) && count >= 0 ? count : null;
      };
      const no = new URL(location.href).searchParams.get("no") || target.getAttribute("data-article-no") || target.id.match(/^comment_wrap_(\d+)$/)?.[1];
      const own = node => node.closest(".comment_wrap, #comment_wrap, [id^=comment_wrap_]") === target && !node.closest(":is(#dcb-preview-overlay,#dcb-preview-lite), .dcbpv-overlay, [data-dcb-owned]");
      const byId = no && document.getElementById("comment_total_" + no);
      const named = byId && own(byId) ? [byId] : [...target.querySelectorAll('[id^="comment_total_"]')].filter(own);
      if (no) {
        const exact = named.find(node => node.id === "comment_total_" + no);
        if (exact) {
          const count = parse(exact.textContent);
          // Native comment.js writes total_cnt here, including a confirmed zero.
          // The initial article HTML can already contain "0" before that write.
          const loaded = target.classList.contains("show") && target.dataset.articleNo === no && target.hasAttribute("data-comment-cnt");
          if (count === 0 && !updatedTotals.has(exact) && !loaded) {
            const form = document.getElementById("_view_form_");
            if (form?.elements.namedItem("gallery_no")?.value === no && !form.closest("[data-dcb-owned],:is(#dcb-preview-overlay,#dcb-preview-lite)")) {
              // The article response includes its count even on empty threads
              // where the site never requests a separate comment list.
              return parse(form.elements.namedItem("comment_cnt")?.value);
            }
            return null;
          }
          return count;
        }
        // A named count for another article must not become this one's total.
        if (named.length) return null;
      } else if (named.length === 1) return parse(named[0].textContent);
      else if (named.length) return null;
      const header = [...target.querySelectorAll(".comment_count")].find(own);
      if (!header) return null;
      const legacy = header.querySelector("#comment_total");
      if (legacy) return parse(legacy.textContent);
      const text = header.textContent.match(/전체\s*댓글\s*([\d,]+)\s*개/);
      return text ? parse(text[1]) : null;
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(update); }
    function update() {
      frame = 0;
      const page = root();
      const activeRect = active !== page && active?.getBoundingClientRect?.();
      if (!active?.isConnected || (active !== page && (!activeRect || activeRect.height < 100 || activeRect.bottom <= 0 || activeRect.top >= innerHeight))) active = page;
      let target = active;
      const far = node => node.scrollTop > Math.min(400, Math.max(160, (node === page ? innerHeight : node.clientHeight) * .65));
      if (!far(target) && target !== page && far(page)) target = page;
      const shown = far(target) && target.scrollHeight > (target === page ? innerHeight : target.clientHeight) + 160;
      const comment = commentTarget();
      const menu = enabled();
      if(menu){
        controls.classList.add("menu");controls.classList.toggle("horizontal",prefs.layout==="horizontal");controls.classList.toggle("open",expanded);launcher.hidden=false;panel.hidden=!expanded;
        quickGroup.hidden=false;button.hidden=!shown;comments.hidden=!comment;legacy.hidden=!shown&&!comment;
        if(dirty)syncMarker();
        if(expanded)for(const [id,b] of menuButtons){b.hidden=prefs.hidden.includes(id)||(id==="comments"&&!comment);b.disabled=!available(id);if(features[id])b.setAttribute("aria-pressed",String(config.isOn(id,settings)));}
      }else{
        controls.classList.remove("menu","horizontal","open");quickGroup.hidden=true;legacy.hidden=false;launcher.hidden=true;panel.hidden=true;button.disabled=false;comments.disabled=false;
        button.hidden=!shown;comments.hidden=!comment;if(lastRow){lastRow.removeAttribute("data-dcb-quick-last");lastRow=null;}
      }
      host._commentTarget = comment;
      const total = commentTotal(comment), countText = total === null ? "" : total.toLocaleString("ko-KR");
      commentCount.hidden = total === null;
      if (commentCount.textContent !== countText) commentCount.textContent = countText;
      const commentTitle = total === null ? "댓글로 이동" : "댓글로 이동 · 전체 " + countText + "개";
      if (comments.title !== commentTitle) {comments.title = commentTitle;comments.setAttribute("aria-label",commentTitle);}
      if (!menu && !shown && !comment) { if (host.style.display !== "none") host.style.display = "none"; return; }
      const gap=menu?prefs.gap:16, side=menu?prefs.side:"right";
      const size=menu?({small:30,medium:36,large:44})[prefs.size]:44;
      const launch=size+8, horizontal=menu&&prefs.layout==="horizontal";
      const count=menu?[...menuButtons.values()].filter(b=>!b.hidden).length:0;
      const legacyCount=Number(shown)+Number(!!comment);
      const legacyWidth=legacyCount?legacyCount*launch+(legacyCount-1)*6+6:0;
      const room=Math.max(0,innerWidth-gap*2);
      const quickWidth=expanded?(horizontal?Math.max(launch,count*(size+3)-3+size+4+10):Math.max(launch,prefs.layout==="vertical"?size+12:2*size+15)):launch;
      const narrow=menu && room<legacyWidth+launch+(expanded&&horizontal?size+14:0);
      controls.classList.toggle("narrow",narrow);
      const width=menu?Math.min(room,narrow?Math.max(quickWidth,legacyWidth-6):quickWidth+legacyWidth):44;
      const widthCss=width+"px";if(host.style.width!==widthCss)host.style.width=widthCss;
      host.style.left=side==="left"?gap+"px":"auto";host.style.right=side==="right"?gap+"px":"auto";
      host.style.opacity=menu?String(prefs.opacity/100):"1";
      if(menu){host.style.setProperty("--dcb-qm-size",size+"px");host.style.setProperty("--dcb-qm-launch",launch+"px");host.style.setProperty("--dcb-qm-icon",({small:17,medium:20,large:23})[prefs.size]+"px");host.dataset.theme=(document.documentElement.classList.contains("darkmode")||document.body.classList.contains("darkmode"))?"dark":"light";host.style.height="auto";host.style.display="block";}
      const height=menu?controls.getBoundingClientRect().height:(shown&&comment?96:44);
      if(!menu && host.style.height!==height+"px")host.style.height=height+"px";
      if (dirty) {
        const found = new Set(document.querySelectorAll('#dcb-auto-refresh-countdown,#dcb-gallery-quick-block-floating,[data-dcb-floating],[id*="float"],[id*="fixed"],[class*="float"],[class*="fixed"],[class*="sticky"],[style*="position:fixed"],[style*="position: fixed"]'));
        // Also discover native fixed bars whose names reveal no positioning.
        const positions = new Map();
        for (const x of (side==="left"?[gap+2,gap+Math.round(width/2),gap+width-2]:[innerWidth-gap-2,innerWidth-gap-Math.round(width/2),innerWidth-gap-width+2])) for (const distance of [10,40,80,140,220]) {
          for (const hit of document.elementsFromPoint(x,innerHeight-distance).slice(0,6)) {
            let node=hit;
            for (let depth=0;node && node!==document.body && depth<4;depth++,node=node.parentElement) {
              if (node===host || host.contains(node)) break;
              if (!positions.has(node)) positions.set(node,getComputedStyle(node).position);
              if (["fixed","sticky"].includes(positions.get(node))) {found.add(node);break;}
            }
          }
        }
        candidates = [...found].slice(0,300);
        dirty = false;
      }
      let bottom = gap;
      const left = side==="left"?gap:innerWidth-gap-width, right=left+width;
      for (const node of candidates) {
        if (!node.isConnected || node === host || host.contains(node)) continue;
        const css = getComputedStyle(node);
        if (!["fixed","sticky"].includes(css.position) || css.display === "none" || css.visibility === "hidden" || Number(css.opacity) === 0) continue;
        const rect = node.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && rect.height < innerHeight * .6 && rect.top > innerHeight * .4 &&
            rect.top < innerHeight && rect.bottom > 0 && rect.left < right + 8 && rect.right > left - 8)
          bottom = Math.max(bottom, Math.ceil(innerHeight - rect.top + 10));
      }
      // If a large stack consumes this corner, hide rather than cover controls.
      const panelRoom=innerHeight-bottom-gap-(horizontal?10:launcher.offsetHeight+14)-(narrow&&legacyCount?launch+6:0);
      if (bottom + height > innerHeight - gap) {
        if(menu && expanded){panel.style.maxHeight=Math.max(0,panelRoom)+"px";if(panelRoom<size+10){collapse();return;}}
        else {host.style.display="none";return;}
      } else if(menu && expanded) panel.style.maxHeight=Math.min(Math.floor(innerHeight*.65),Math.max(size+10,panelRoom))+"px";
      if (host.style.bottom !== bottom + "px") host.style.bottom = bottom + "px";
      if (host.style.display !== "block") host.style.display = "block";
      const title = target === page ? "맨 위로 이동" : "현재 목록 맨 위로 이동";
      if (button.title !== title) { button.title = title; button.setAttribute("aria-label",title); }
      host._scrollTarget = target;
      if (performance.now()<movingUntil) schedule();
    }
    button.addEventListener("click", () => {
      const target = host._scrollTarget || root();
      if(enabled()){move(target,0);schedule();return;}
      const options = {top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"};
      if (target === root()) window.scrollTo(options); else target.scrollTo(options);
    });
    comments.addEventListener("click", () => {
      const target = commentTarget();
      if(enabled() && target){jump(target);schedule();return;}
      if (!target) {schedule();return;}
      target.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
    });
    document.addEventListener("scroll", event => {
      if (event.target.closest?.(":is(#dcb-preview-overlay,#dcb-preview-lite)")) return;
      const target = event.target === document ? root() : event.target;
      if (target instanceof HTMLElement && (target === root() || (target.clientHeight >= 160 && target.scrollHeight > target.clientHeight + 160))) active = target;
      schedule();
    }, {capture:true,passive:true});
    window.addEventListener("resize", () => {dirty=true;schedule();}, {passive:true});
    window.addEventListener("popstate", schedule);
    document.addEventListener("dcb-auto-refresh-ui-change", () => {dirty=true;schedule();});
    document.addEventListener("transitionrun", event => {
      if (event.target===host || host.contains(event.target) || event.target.closest?.(":is(#dcb-preview-overlay,#dcb-preview-lite)")) return;
      if (candidates.some(node=>node===event.target || node.contains(event.target))) {movingUntil=performance.now()+1000;schedule();}
    },true);
    document.addEventListener("transitionend", event => {
      if (event.target.closest?.(":is(#dcb-preview-overlay,#dcb-preview-lite)")) return;
      dirty=true;schedule();
    },true);
    const observer = new MutationObserver(changes => {
      const nativeChanges = changes.filter(change => {
        const node = change.target.nodeType === Node.TEXT_NODE ? change.target.parentElement : change.target;
        return node && node !== host && !node.closest?.(":is(#dcb-preview-overlay,#dcb-preview-lite)");
      });
      if (!nativeChanges.length) return;
      let totalsOnly = true;
      for (const change of nativeChanges) {
        const node = change.target.nodeType === Node.TEXT_NODE ? change.target.parentElement : change.target;
        if (node?.id?.startsWith("comment_total_") && change.type !== "attributes") updatedTotals.add(node);
        else totalsOnly = false;
      }
      if (totalsOnly) { schedule(); return; }
      dirty = true;
      const checked = new Set();
      const floating = node => {
        if (!(node instanceof HTMLElement) || node===host || checked.has(node)) return false;
        checked.add(node);
        return ["fixed","sticky"].includes(getComputedStyle(node).position);
      };
      if (nativeChanges.some(change => {
        if (floating(change.target)) return true;
        for (let i=0; i<Math.min(8,change.addedNodes.length); i++) if (floating(change.addedNodes[i])) return true;
        return false;
      })) {
        clearTimeout(timer);timer=0;schedule();return;
      }
      if (!timer) timer = setTimeout(() => {timer=0;schedule();},100);
    });
    observer.observe(document.documentElement,{attributes:true,attributeFilter:["class"]});
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["style","class","hidden","data-article-no","data-comment-cnt"]});
    schedule();
  };
  if (document.body) init(); else document.addEventListener("DOMContentLoaded",init,{once:true});
})();
