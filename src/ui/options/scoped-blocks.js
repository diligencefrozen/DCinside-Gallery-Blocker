(() => {
  "use strict";
  const store = globalThis.DCBUserBlockStore;
  const el = id => document.getElementById(id);
  for (const link of document.querySelectorAll('a[href="#scopedManager"]')) {
    link.addEventListener("click",()=>{ el("scopedPanel").open = true; });
  }
  if (location.hash === "#scopedManager") el("scopedPanel").open = true;
  const view = el("scopedView"), rows = el("scopedRows"), search = el("scopedSearch");
  const status = el("scopedStatus"), more = el("scopedMore");
  const names = {uid:"회원 ID", nick:"닉네임", ip:"IP", keyword:"단어"};
  const label = scope => scope === "*" ? "전체 갤러리" : scope.replace(/\^MI$/, " (미니)").replace(/\^PR$/, " (인물)");
  let groups = new Map(), limit = 100, revision = 0, busy = false;

  function draw() {
    const query = search.value.trim().toLowerCase();
    const fragment = document.createDocumentFragment();
    let count = 0, enabled = 0;
    for (const [scope,rules] of groups) {
      if (view.value && scope !== view.value) continue;
      for (const rule of rules) {
        const text = [label(scope),names[rule.targetType],rule.value].join(" · ");
        if (query && !text.toLowerCase().includes(query)) continue;
        if (rule.enabled) enabled++;
        if (++count > limit) continue;
        const row = document.createElement("li"), title = document.createElement("span");
        title.textContent = text;
        row.append(title);
        for (const action of ["toggle","delete"]) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = action === "delete" ? "삭제" : rule.enabled ? "켜짐" : "꺼짐";
          if (action === "toggle") button.setAttribute("aria-pressed",String(rule.enabled));
          button.setAttribute("aria-label",text+" "+(action==="delete"?"삭제":"사용"));
          button.onclick = () => edit(scope,rule,action);
          row.append(button);
        }
        fragment.append(row);
      }
    }
    rows.replaceChildren(fragment);
    more.hidden = count <= limit;
    status.textContent = count ? count+"건 중 켜짐 "+enabled+"건 · 꺼짐 "+(count-enabled)+"건" :
      groups.size ? "조건에 맞는 차단 규칙이 없습니다." : "저장된 갤러리별 차단 또는 전체 OFF 기록이 없습니다.";
  }

  async function refresh() {
    const request = ++revision;
    try {
      const result = await store.readScoped();
      if (request !== revision) return;
      groups = result;
      const selected = view.value;
      view.replaceChildren(new Option("모든 범위",""));
      for (const [scope,rules] of groups) view.add(new Option(label(scope)+" ("+rules.length+"건)",scope));
      if (groups.has(selected)) view.value = selected;
      draw();
    } catch { status.textContent = "저장한 차단 규칙을 읽을 수 없습니다."; }
  }

  async function edit(scope,rule,action) {
    if (busy) return;
    busy = true;
    try {
      const result = await sendUserBlockMutation("dcb.scopedBlockEdit",{scope,rule,action});
      if (!result?.ok) throw Error(result?.message || "저장하지 못했습니다.");
      if (action === "add") {
        el("scopedValue").value = "";
        search.value = "";
        view.value = "";
      }
      await refresh();
      if (action === "add") { view.value = scope; limit = 100; draw(); status.textContent += " · 추가했습니다."; }
    } catch (error) {
      await refresh();
      status.textContent = error.message;
    } finally { busy = false; }
  }
  el("scopedAdd").onclick = () => {
    const id = el("scopedGallery").value.trim();
    if (!/^[a-zA-Z0-9_]{1,80}$/.test(id)) {
      status.textContent = "갤러리 ID에 영문, 숫자, 밑줄만 입력하세요.";
      return;
    }
    void edit(id+el("scopedKind").value,{targetType:el("scopedType").value,value:el("scopedValue").value.trim(),enabled:true},"add");
  };
  more.onclick = () => { limit += 100; draw(); };
  search.oninput = view.onchange = () => { limit = 100; draw(); };
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (!busy && area === "local" && Object.keys(changes).some(key=>key.startsWith(store.scopePrefix))) void refresh();
  });
  void refresh();
})();
