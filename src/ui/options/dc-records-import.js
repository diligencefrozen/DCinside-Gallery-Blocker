(() => {
  const el = id => document.getElementById(id);
  const file = el("officialMemoFile"), format = el("memoImportFormat"), scope = el("memoTextScope");
  const kind = el("recordsKind"), paste = el("recordsPaste"), confirm = el("recordsConfirm");
  const status = el("officialMemoPreview"), list = el("officialMemoRows"), more = el("recordsMore");
  const apply = el("officialMemoApply"), undo = el("officialMemoUndo"), replace = el("officialMemoReplace");
  const scopeChoice = el("recordsScope"), reset = el("recordsReset");
  const nativeContext = el("recordsNativeContext"), contextHelp = el("recordsNativeContextHelp");
  const nativeControls = ["recordsNativeAuto", "recordsNativeRetry"].map(el);
  const selection = el("recordsSelection");
  const typeNames = { keyword:"차단 단어", uid:"회원 ID", id:"식별 코드", nick:"닉네임", ip:"IP", memo:"메모" };
  const groupId = record => record.scope === "global" ? "*" : record.galleryId +
    (["MI","PR"].includes(record.galleryType) ? "^"+record.galleryType : "");
  const itemType = record => record.kind === "memo" ? "memo" : record.targetType;
  function buildSelection(records) {
    for (const [id,identify] of [["recordsScopes",groupId],["recordsTypes",itemType]]) {
      const counts = new Map();
      for (const record of records) {
        const key = identify(record);
        counts.set(key,(counts.get(key)||0)+1);
      }
      const fragment = document.createDocumentFragment();
      for (const [key,count] of counts) {
        const label = document.createElement("label"), box = document.createElement("input");
        box.type = "checkbox"; box.value = key; box.checked = true; box.disabled = busy;
        const name = id === "recordsTypes" ? typeNames[key] : key === "*" ? "전체 갤러리" : key.replace(/\^MI$/," (미니)").replace(/\^PR$/," (인물)");
        label.append(box,name+" ("+count+"건)");
        fragment.append(label);
      }
      el(id).replaceChildren(fragment);
    }
    selection.hidden = !records.length;
  }
  const checked = id => new Set([...el(id).querySelectorAll("input:checked")].map(box=>box.value));
  let revision = 0, pending, labels = [], offset = 0, busy = false, inputTimer;
  let nativeSource = null;
  let autoCancelled = false, autoTabId = null, autoWindowId = null;
  function updateMode() {
    const text = format.value === "text", block = kind.value === "block";
    el("memoScopeLabel").hidden = !text;
    el("recordsFileField").hidden = format.value !== "web";
    el("recordsNativeField").hidden = format.value !== "native";
    el("recordsScopeField").hidden = block;
    el("recordsBlockScope").hidden = kind.value === "memo";
    el("recordsReplaceLabel").hidden = text && block;
    el("recordsMergeHelp").hidden = text && block;
    el("recordsGalleryField").hidden = scopeChoice.value !== "gallery";
    el("recordsGalleryHelp").hidden = scopeChoice.value !== "gallery";
    el("recordsInputHelp").textContent = block
      ? "한 줄에 차단 대상 하나를 붙여넣으세요. 식별자-설명 형식은 앞의 식별자를 차단하고 설명은 메모로 저장하지 않습니다."
      : kind.value === "memo" ? "식별자-메모 형식의 목록을 붙여넣으세요. 이 모드에서는 차단 기록을 만들지 않습니다."
      : "설명이 있는 행은 메모로, 단독 이름·IP·uid: 행은 차단 후보로 나눕니다. 적용 전 결과를 꼭 확인하세요.";
  }
  const selectedScope = () => kind.value === "block" || scopeChoice.value === "global" ? "global" : scope.value.trim();
  const scopeLabel = value => value === "global" ? "모든 갤러리" : "갤러리: " + value;
  function blockLabel(token) {
    if (token.startsWith("nick-exact:")) return "닉네임 정확 일치: " + token.slice(11);
    if (/^\d+\.\d+$/.test(token)) return "IP 앞 두 자리: " + token;
    return "회원 ID: " + token;
  }

  function updateButtons() {
    const hasBlocks = pending && (pending.blocks.length || pending.keywords?.length || pending.scopedCount);
    apply.disabled = busy || !pending || !(pending.entries.size || hasBlocks) || (hasBlocks && !confirm.checked);
    undo.disabled = busy;
  }
  function nextPage() {
    const fragment = document.createDocumentFragment();
    for (const label of labels.slice(offset, offset + 100)) {
      const li = document.createElement("li");
      li.textContent = label;
      fragment.append(li);
    }
    offset += 100;
    list.replaceChildren(fragment);
    more.hidden = offset >= labels.length;
  }
  async function preview() {
    clearTimeout(inputTimer);
    const version = ++revision;
    const textMode = format.value === "text";
    updateMode();
    el("recordsConfirmLabel").hidden = true;
    confirm.checked = replace.checked = false;
    pending = null;
    labels = [];
    offset = 0;
    nextPage();
    updateButtons();
    if (!nativeSource) {
      selection.hidden = true;
      el("recordsCoverage").textContent = "";
      el("recordsScopes").replaceChildren();
      el("recordsTypes").replaceChildren();
    }
    status.textContent = "목록을 붙여넣거나 파일을 선택하면 분류 결과가 여기에 표시됩니다.";
    try {
      if (format.value === "native") {
        status.textContent = "‘디시 차단·메모 자동 불러오기’를 누르면 목록을 확인해 미리보기를 만듭니다.";
        if (!nativeSource) return;
        await previewNative(version);
        return;
      }
      const input = file.files[0];
      if (input?.size > 4194304) throw Error("4MB 이하의 파일을 선택하세요.");
      const text = (textMode && paste.value) || (input && await input.text());
      if (!text) return;
      const result = textMode ? DCBOfficialMemos.parseRecords(text, selectedScope(), kind.value)
        : { ...DCBOfficialMemos.parse(text), blocks: [] };
      const [memos, tokens] = await Promise.all([getUserMemos(), getStoredUidList()]);
      if (revision !== version) return;
      const stored = new Set(tokens.map(DCBUserBlockStore.makeBlockKey));
      let conflicts = 0, duplicates = result.duplicates;
      for (const [key, item] of result.entries) {
        const exists = Object.hasOwn(memos, key);
        if (exists) conflicts++;
        labels.push(["메모", scopeLabel(item.scope), item.value, item.memo, exists ? "기존 메모 있음" : ""].filter(Boolean).join(" · "));
      }
      for (const token of result.blocks) {
        const exists = stored.has(DCBUserBlockStore.makeBlockKey(token));
        if (exists) duplicates++;
        labels.push("모든 갤러리 차단 · " + blockLabel(token) + (exists ? " · 이미 차단됨" : ""));
      }
      offset = 0;
      nextPage();
      el("recordsConfirmLabel").hidden = !result.blocks.length;
      status.textContent = "메모 " + result.entries.size + "건 · 차단 " + result.blocks.length + "건 · 충돌 " + conflicts +
        "건 · 중복 " + duplicates + "건 · 잘못된 항목 " + result.invalid + "건";
      if (result.badLines?.length) status.textContent += " · 확인할 줄 " + result.badLines.slice(0, 30).join(", ");
      pending = result;
      updateButtons();
    } catch (error) { if (revision === version) status.textContent = "가져오기 실패 · " + error.message; }
  }

  async function previewNative(version) {
    const scopes = checked("recordsScopes"), types = checked("recordsTypes");
    const records = nativeSource.records.filter(record=>scopes.has(groupId(record)) && types.has(itemType(record)));
    const plan = DCBUserBlockStore.planNativeRecords(records);
    const [memos, tokens, keywordData, buckets] = await Promise.all([
      getUserMemos(), getStoredUidList(), chrome.storage.sync.get({ blockedKeywords: [], keywordBlockEnabled:false, userBlockEnabled:true }),
      DCBUserBlockStore.readScoped([...new Set(["*",...plan.scoped.map(row=>row.scopeKey)])])
    ]);
    if (revision !== version) return;
    DCBUserBlockStore.reconcileGlobalBlocks(plan,buckets.get("*"),tokens,keywordData.blockedKeywords);
    const scoped = new Map([...buckets].map(([key,rules])=>[key,new Set(rules.map(DCBUserBlockStore.scopedId))]));
    const stored = new Set(tokens.map(DCBUserBlockStore.makeBlockKey));
    const keywordId = value => DCBUserBlockStore.scopedId({targetType:"keyword",value});
    const keywords = new Set(keywordData.blockedKeywords.map(keywordId));
    let conflicts = 0, duplicates = plan.duplicates;
    const galleryTypes = {G:"일반",M:"마이너",MI:"미니",PR:"인물",unknown:"일반·마이너"};
    let applicable = 0;
    for (const row of plan.rows) {
      const record = row.record;
      let exists = false, conflict = false;
      if (row.status === "applicable") {
        if (row.rule) exists = scoped.get(row.scopeKey).has(DCBUserBlockStore.scopedId(row.rule));
        else if (record.kind === "memo") {
          const key = row.memoKey;
          if (Object.hasOwn(memos, key)) {
            conflict = memos[key]?.memo !== record.memo || memos[key]?.color !== record.color;
            exists = !conflict;
          }
        } else if (record.targetType === "keyword") exists = keywords.has(keywordId(row.keyword));
        else exists = stored.has(DCBUserBlockStore.makeBlockKey(row.token));
      }
      if (exists) duplicates++;
      if (row.status === "applicable" && !exists && !conflict) applicable++;
      if (conflict) conflicts++;
      if (row.status === "duplicate" && row.reason.includes("충돌")) conflicts++;
      labels.push([
        record.scope === "gallery" ? "갤러리: " + record.galleryId + (record.kind === "memo" ? "" : " (" + (galleryTypes[record.galleryType] || "종류 미확인") + ")") : record.scope === "global" ? "모든 갤러리" : "범위 미확인",
        record.kind === "memo" ? "메모" : "차단", typeNames[record.targetType] || "유형 미확인", record.value,
        record.memo, record.color, record.enabled === true ? "디시 ON" : record.enabled === false ? "디시 OFF" : "상태 미확인",
        row.status === "held" ? "보류: " + row.reason : row.status === "duplicate" ? "중복: " + row.reason : conflict ? "충돌 · 기본 유지" : exists ? "기존 중복" : row.rule?.enabled === false ? "비활성으로 저장" : "적용 가능"
      ].filter(Boolean).join(" · "));
    }
    labels.push(...(nativeSource.issues || []).map(issue => "수집 참고 · " + (typeof issue === "string" ? issue : issue.message || issue.reason || JSON.stringify(issue))));
    offset = 0;
    nextPage();
    const inactive = plan.scoped.filter(row=>!row.rule.enabled).length;
    const {counts,present,emptyReason} = nativeSource.coverage;
    const notes = ["원본 전체 차단 "+counts.global+"건 · 갤러리별 차단 "+counts.gallery+"건 · 메모 "+counts.memo+"건"];
    if (!present.includes("block_parts")) notes.push("선택한 창에 갤러리별 차단 저장 항목이 없습니다.");
    const warnings = [];
    if (!keywordData.keywordBlockEnabled && (plan.keywords.length || plan.scoped.some(row=>row.rule.enabled && row.rule.targetType==="keyword")))
      warnings.push("저장한 단어는 키워드 차단을 켜면 적용됩니다.");
    if (!keywordData.userBlockEnabled && (plan.tokens.length || plan.scoped.some(row=>row.rule.enabled && row.rule.targetType!=="keyword")))
      warnings.push("저장한 이용자 규칙은 사용자 차단을 켜면 적용됩니다.");
    el("recordsCoverage").textContent = notes.concat(warnings).join(" ");
    status.textContent = (nativeSource.sourceContextLabel ? nativeSource.sourceContextLabel + " 기록 · " : "") + "적용 가능 " + applicable + "건 · 보류 " + plan.held.length + "건 · 충돌 " + conflicts + "건 · 중복 " + duplicates +
      "건 · 메모 " + plan.memos.length + "건 · 전체 이용자 차단 " + plan.tokens.length + "건 · 전체 차단 단어 " + plan.keywords.length +
      "건 · 범위별 차단 " + plan.scoped.length + "건 (OFF " + inactive + "건)";
    if (emptyReason) status.textContent = nativeSource.issues.at(-1).message;
    else if (!records.length) status.textContent = "선택한 기록이 없습니다. 가져올 갤러리와 항목을 선택하세요.";
    else if (duplicates === records.length) status.textContent += " · 선택한 기록이 모두 이미 등록되어 있습니다.";
    else if (plan.held.length === records.length) status.textContent += " · 선택한 항목이 모두 보류되었습니다. 아래에서 사유를 확인하세요.";
    el("recordsConfirmLabel").hidden = !(plan.tokens.length || plan.keywords.length || plan.scoped.length);
    pending = { entries: new Map(plan.memos), blocks: plan.tokens, keywords: plan.keywords, scopedCount:plan.scoped.length, nativeRecords: records, warnings };
    updateButtons();
  }

  async function autoImportNative() {
    if (busy) return;
    busy = true; autoCancelled = false; nativeSource = null;
    format.value = "native"; paste.value = file.value = "";
    setControlsDisabled(true);
    await preview();
    const field = el("recordsNativeProgressField"), progress = el("recordsNativeProgress"), label = el("recordsNativeProgressText");
    field.hidden = false; field.setAttribute("aria-busy", "true");
    el("recordsNativeCancel").hidden = false;
    const check = () => { if (autoCancelled) throw Error("IMPORT_CANCELLED"); };
    const step = (value, message) => { check(); progress.value = value; label.textContent = message; };
    try {
      step(5, "불러오는 중입니다. 잠시만 기다려 주세요. 기록을 읽을 창 모드를 확인하고 있습니다…");
      const sourceContext = await DCBNativeRecordContext.resolve(nativeContext.value);
      autoWindowId = sourceContext.ownedWindowId;
      check();
      step(10, sourceContext.label + "의 디시 기록에 연결하고 있습니다…");
      const tab = await chrome.tabs.create({url:"https://gall.dcinside.com/_js/crossDomainStorage.html",active:false,windowId:sourceContext.windowId});
      autoTabId = tab.id;
      DCBNativeRecordContext.verify(tab,sourceContext);
      const deadline = Date.now() + 15000;
      let ready = false;
      while (Date.now() < deadline) {
        check();
        const current = await chrome.tabs.get(autoTabId);
        DCBNativeRecordContext.verify(current,sourceContext);
        if (current.status === "complete" && current.url === "https://gall.dcinside.com/_js/crossDomainStorage.html") {
          ready = true; break;
        }
        // Firefox may report an initial complete about:blank before the new
        // tab's requested navigation starts. It is never a readable source.
        if (current.status === "complete" && current.url && !/^about:(?:blank|newtab)$/.test(current.url) &&
            current.url !== "https://gall.dcinside.com/_js/crossDomainStorage.html" &&
            current.pendingUrl !== "https://gall.dcinside.com/_js/crossDomainStorage.html")
          throw Error("디시 기록 페이지의 출처를 확인할 수 없습니다.");
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (!ready) throw Error("디시 연결 시간이 초과되었습니다. 잠시 후 다시 불러오세요.");
      step(30, sourceContext.label + "의 디시 차단·메모를 읽고 있습니다…");
      const result = await chrome.scripting.executeScript({target:{tabId:autoTabId,frameIds:[0]},func:DCBNativeAuto.read,args:[{incognito:sourceContext.incognito}],world:"ISOLATED"});
      if (result.some(item => item.error)) throw Error("디시 기록을 읽지 못했습니다. 브라우저의 사이트 접근 권한을 확인하세요.");
      const snapshot = result.find(item => item.frameId === 0)?.result;
      const current = await chrome.tabs.get(autoTabId);
      DCBNativeRecordContext.verify(current,sourceContext);
      if (typeof snapshot?.context?.incognito === "boolean" && snapshot.context.incognito!==sourceContext.incognito)
        throw Error("읽은 사이트 기록의 창 모드가 선택과 다릅니다. 가져오기를 중지했습니다.");
      if (snapshot?.href !== current.url || current.url !== "https://gall.dcinside.com/_js/crossDomainStorage.html") throw Error("수집 중 디시 페이지가 이동했습니다. 다시 불러오세요.");
      step(40, "등록된 갤러리들의 차단·메모를 확인하고 있습니다…");
      const collected = await DCBNativeRecords.parse(snapshot, state => step(40 + Math.round(45 * state.completed / state.total),
        "등록 범위 " + state.completed + "/" + state.total + " 확인 · 갤러리 " + state.galleries + "개 · 기록 " + state.records + "건"));
      collected.sourceContextLabel = sourceContext.label;
      step(90, "중복·충돌과 적용 범위를 확인하고 있습니다…");
      nativeSource = collected;
      buildSelection(collected.records);
      await preview();
      if (!pending) throw Error("미리보기를 만들지 못했습니다. 기존 기록 상태를 확인한 뒤 다시 불러오세요.");
      if (!collected.records.length) step(100,"가져올 기록 0건 · "+status.textContent+" 같은 프로필의 디시 PC 웹에서 목록을 확인하거나 백업·붙여넣기를 이용하세요.");
      else step(100, "불러오기 완료 · " + sourceContext.label + " 기록 · 갤러리 " + collected.coverage.galleries + "개 · 기록 " + collected.records.length + "건. " +
        (collected.coverage.complete ? "" : "일부 범위의 구조를 확인하지 못했습니다. ") + "아래 미리보기와 보류 사유를 확인해 주세요.");
    } catch (error) {
      nativeSource = null; pending = null;
      selection.hidden = true;
      labels = []; offset = 0; nextPage();
      label.textContent = error.message === "IMPORT_CANCELLED" ? "불러오기를 중지했습니다. 기존 기록은 유지됩니다." : "불러오기 실패 · " + error.message + " · 공식 메모 백업 또는 목록 붙여넣기도 이용할 수 있습니다.";
      status.textContent = label.textContent;
    } finally {
      if (autoTabId !== null) { const owned = autoTabId; autoTabId = null; try { await chrome.tabs.remove(owned); } catch {} }
      if (autoWindowId !== null) { const owned=autoWindowId;autoWindowId=null;try {await chrome.windows.remove(owned);} catch {} }
      field.setAttribute("aria-busy", "false"); el("recordsNativeCancel").hidden = true;
      busy = false; setControlsDisabled(false); updateButtons();
    }
  }
  function setControlsDisabled(value) {
    selection.querySelectorAll("input,button").forEach(control=>{control.disabled=value;});
    [file, format, kind, scope, scopeChoice, paste, replace, confirm, reset, nativeContext, ...nativeControls].forEach(control => { control.disabled = value; });
  }

  async function commit(revert) {
    if (busy || (!revert && apply.disabled)) return;
    busy = true;
    setControlsDisabled(true);
    updateButtons();
    try {
      const reviewLabels = pending?.nativeRecords ? labels.filter(label => label.includes("보류:") || label.startsWith("수집 참고")) : [];
      const warnings = pending?.warnings || [];
      let payload = {};
      if (!revert) {
        payload = pending.nativeRecords ? { nativeRecords: pending.nativeRecords, replace: replace.checked }
          : { memos: [...pending.entries], tokens: pending.blocks, replace: replace.checked };
      }
      const result = await sendUserBlockMutation(revert ? "dcb.recordsUndo" : "dcb.recordsImport", payload);
      if (!result?.ok) throw Error(result?.message || "저장 실패");
      if (revert || result.blockCount || result.memoCount || result.keywordCount || result.nativeCount || result.scopedCount) undo.hidden = revert;
      paste.value = file.value = "";
      nativeSource = null;
      el("recordsNativeProgressField").hidden = true;
      await preview();
      const total = result.memoCount + result.blockCount + (result.keywordCount || 0) + (result.scopedCount || 0);
      status.textContent = "총 " + total + "건 " + (revert ? "취소됨" : "가져옴") + " · 메모 " + result.memoCount + "건 · 전체 차단 " + result.blockCount + "건";
      if (result.keywordCount) status.textContent += " · 차단 단어 " + result.keywordCount + "건";
      if (result.scopedCount) status.textContent += " · 범위별 차단 " + result.scopedCount + "건" + (result.inactiveCount ? " (OFF "+result.inactiveCount+"건)" : "");
      if (!total && !revert) status.textContent += " · 새로 추가된 항목이 없습니다. 기존 중복·충돌 항목은 유지됩니다.";
      if (total && !revert && warnings.length) status.textContent += " " + warnings.join(" ");
      if (!revert && reviewLabels.length) { labels = reviewLabels; offset = 0; nextPage(); status.textContent += " · 보류·수집 참고는 아래에 남겨 두었습니다."; }
      await renderMemoList();
      refreshUidList();
    } catch (error) { status.textContent = "변경 실패 · " + error.message; }
    finally { busy = false; setControlsDisabled(false); updateButtons(); }
  }
  for (const control of [scope, paste]) control.addEventListener("input", () => {
    ++revision; pending = null; updateButtons();
    clearTimeout(inputTimer); inputTimer = setTimeout(preview, 180);
  });
  file.addEventListener("change", () => { if (file.files.length) paste.value = ""; void preview(); });
  format.addEventListener("change", () => {paste.value = file.value = ""; nativeSource = null; el("recordsNativeProgressField").hidden = true; if (format.value === "native") void autoImportNative(); else void preview();});
  for (const control of [kind, scopeChoice]) control.addEventListener("change", preview);
  reset.onclick = () => {paste.value = file.value = ""; nativeSource = null; el("recordsNativeProgressField").hidden = true; void preview();};
  el("recordsNativeAuto").onclick = autoImportNative;
  selection.onchange = () => { if (!busy) void preview(); };
  for (const id of ["recordsSelectAll","recordsSelectNone"]) el(id).onclick = () => {
    if (busy) return;
    selection.querySelectorAll("input").forEach(box=>{box.checked=id==="recordsSelectAll";});
    void preview();
  };
  el("recordsNativeRetry").onclick = autoImportNative;
  el("recordsNativeCancel").onclick = () => { autoCancelled = true; el("recordsNativeProgressText").textContent = "불러오기를 중지하는 중입니다…"; };
  window.addEventListener("pagehide", () => {
    if (autoTabId !== null) void chrome.tabs.remove(autoTabId).catch(() => {});
    if (autoWindowId !== null) void chrome.windows.remove(autoWindowId).catch(() => {});
  });
  async function updateContextHelp() {
    try {
      const own=await DCBNativeRecordContext.current();
      const isPrivate=nativeContext.value==="private" || (nativeContext.value==="current"&&own.incognito);
      contextHelp.textContent = "현재 옵션 창: " + DCBNativeRecordContext.label(own.incognito) + ". 일반/시크릿 사이트 기록은 서로 다르며 선택한 모드만 읽습니다." +
        (isPrivate ? " 시크릿에서 가져와 저장한 기록도 일반 창에서 보이는 확장 저장소에 남습니다." : "");
    } catch {contextHelp.textContent="읽을 창 모드를 확인하지 못했습니다. 자동 불러오기에서 확인 후 오류를 안내합니다.";}
  }
  nativeContext.addEventListener("change",()=>{
    if(busy)return;
    nativeSource=null;el("recordsNativeProgressField").hidden=true;void preview();void updateContextHelp();
  });
  confirm.onchange = updateButtons;
  more.onclick = nextPage;
  apply.onclick = () => commit(false);
  undo.onclick = () => commit(true);
  chrome.storage.local.get("dcbRecordsImportUndo").then(data => { undo.hidden = !data.dcbRecordsImportUndo; });
  updateMode();
  void updateContextHelp();
})();
