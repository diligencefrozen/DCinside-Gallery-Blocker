(() => {
  "use strict";
  const board = globalThis.DCBMobileBoard;
  if (!board || globalThis.__DCB_MOBILE_SHEET__) return;
  globalThis.__DCB_MOBILE_SHEET__ = true;

  let press, sheet, suppressUntil = 0;
  function cancel() {
    clearTimeout(press?.timer);
    press = null;
  }
  function candidate(node) {
    if (!board.enabled() || node.closest("[data-dcb-owned],input,textarea,button,select,[contenteditable],video,img")) return;
    const info = board.target(node);
    if (!info?.writer || (!info.row && !info.writer.contains(node))) return;
    return info;
  }
  function open(node) {
    cancel();
    const info = candidate(node);
    if (!info || sheet || !node.isConnected) return;
    const tokens = DCBBlockTarget.options(info).filter(token => !token.startsWith("nick:"));
    if (!tokens.length) return;
    suppressUntil = performance.now()+650;
    const dialog = document.createElement("dialog");
    sheet = dialog;
    dialog.dataset.dcbOwned = "mobile-sheet";
    dialog.setAttribute("aria-label","작성자 차단");
    function add(tag,label,parent = dialog) {
      const el = document.createElement(tag);
      el.textContent = label;
      parent.append(el);
      return el;
    }
    add("small","디시갤 차단기");
    add("h2","작성자 차단");
    const scope = add("div","");
    scope.setAttribute("role","group");
    scope.setAttribute("aria-label","차단 범위");
    const local = add("button","이 갤러리",scope), all = add("button","모든 갤러리",scope);
    const select = btn => [local,all].forEach(choice=>choice.setAttribute("aria-pressed",String(btn === choice)));
    local.onclick = ()=>select(local);
    all.onclick = ()=>select(all);
    select(local);
    const status = add("p","차단할 항목을 선택하세요.");
    status.setAttribute("role","status");
    for (const token of tokens) {
      const button = add("button",DCBBlockTarget.label(token));
      button.onclick = async event => {
        if (!event.isTrusted) return;
        const current = board.target(node);
        if (!node.isConnected || !board.enabled() || !current || current.target !== info.target ||
            !DCBBlockTarget.options(current).includes(token)) {
          status.textContent = "작성자가 바뀌었습니다. 다시 선택해 주세요.";
          return;
        }
        const kind = token === info.uid ? "uid" : token === info.ip ? "ip" : "nick";
        const payload = local.getAttribute("aria-pressed") === "true"
          ? {type:"dcb.mobileGalleryBlock",kind,value:info[kind]}
          : {type:"dcb.userBlockAdd",token};
        const buttons = dialog.querySelectorAll("button");
        buttons.forEach(b=>b.disabled=true);
        try {
          const result = await (globalThis.browser || chrome).runtime.sendMessage(payload);
          if (!result?.ok) throw Error(result?.message || "차단 목록을 저장하지 못했습니다.");
          dialog.close();
        } catch(error) {
          status.textContent = error.message;
          buttons.forEach(b=>b.disabled=false);
        }
      };
    }
    const close = add("button","취소");
    close.onclick = ()=>dialog.close();
    dialog.onclose = ()=>{dialog.remove(); sheet = null;};
    dialog.onclick = event=>{
      if (event.target === dialog && event.clientY < dialog.getBoundingClientRect().top) dialog.close();
    };
    document.body.append(dialog);
    dialog.showModal();
  }

  document.addEventListener("pointerdown",event=>{
    cancel();
    if (!event.isTrusted || event.pointerType !== "touch" || !event.isPrimary || sheet || !candidate(event.target)) return;
    press = {id:event.pointerId,x:event.clientX,y:event.clientY,timer:setTimeout(()=>open(event.target),480)};
  },{capture:true,passive:true});
  document.addEventListener("pointermove",event=>{
    if (press?.id === event.pointerId && Math.hypot(event.clientX-press.x,event.clientY-press.y)>10) cancel();
  },{capture:true,passive:true});
  for (const name of ["pointerup","pointercancel","scroll","visibilitychange"]) document.addEventListener(name,cancel,true);
  document.addEventListener("contextmenu",event=>{
    if (!event.isTrusted || event.target.closest("[data-dcb-owned]")) return;
    if (press || event.pointerType === "touch") open(event.target);
    if (sheet) {event.preventDefault();event.stopImmediatePropagation();}
  },true);
  document.addEventListener("click",event=>{
    if (performance.now() < suppressUntil && (sheet === event.target || !sheet?.contains(event.target))) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },true);
})();
