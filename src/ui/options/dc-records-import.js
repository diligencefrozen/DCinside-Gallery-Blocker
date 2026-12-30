(() => {
  const el = id => document.getElementById(id);
  const file = el("officialMemoFile"), format = el("memoImportFormat"), scope = el("memoTextScope");
  const kind = el("recordsKind"), paste = el("recordsPaste"), confirm = el("recordsConfirm");
  const status = el("officialMemoPreview"), list = el("officialMemoRows"), more = el("recordsMore");
  const apply = el("officialMemoApply"), undo = el("officialMemoUndo"), replace = el("officialMemoReplace");
  const scopeChoice = el("recordsScope"), reset = el("recordsReset");
  const nativeContext = el("recordsNativeContext"), contextHelp = el("recordsNativeContextHelp");
  const nativeControls = ["recordsNativeAuto", "recordsNativeRetry"].map(el);
  const review = el("recordsReview"), switchWindow = el("recordsSwitch");
  const source = () => format.querySelector(":checked").value;
  const windowMode = () => nativeContext.querySelector(":checked").value;
  const progressField = el("recordsNativeProgressField");
  const progress = el("recordsNativeProgress");
  function updateReadControls() {
    const reading = progressField.getAttribute("aria-busy") === "true";
    nativeControls[0].hidden = !progressField.hidden;
    nativeControls[1].hidden = progressField.hidden || reading;
    el("recordsNativeCancel").hidden = !reading;
    el("recordsReadHint").hidden = !progressField.hidden;
    progress.hidden = !reading;
  }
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
    const text = source() === "text", block = kind.value === "block";
    el("memoScopeLabel").hidden = !text;
    el("recordsFileField").hidden = source() !== "web";
    el("recordsNativeField").hidden = source() !== "native";
    el("recordsScopeField").hidden = block;
    el("recordsBlockScope").hidden = kind.value === "memo";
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
    const count = pending ? pending.additions + (replace.checked ? pending.replacements : 0) : 0;
    apply.disabled = busy || !count || (pending?.newBlocks > 0 && !confirm.checked);
    apply.hidden = !pending || !(pending.additions || pending.replacements);
    apply.textContent = count ? count + "건 가져오기" : "가져오기";
    el("recordsConfirmLabel").hidden = !pending?.newBlocks;
    el("recordsReplaceLabel").hidden = !pending?.replacements;
    reset.hidden = !pending && !labels.length && source() === "native";
    reset.textContent = pending?.nativeRecords ? "미리보기 닫기" : "입력 지우기";
    undo.disabled = busy;
  }
  function nextPage() {
    const fragment = document.createDocumentFragment();
    for (const label of labels.slice(offset, offset + 100)) {
      const li = document.createElement("li");
      if (typeof label === "string") li.textContent = label;
      else {
        const info = document.createElement("div"), title = document.createElement("strong");
        const detail = document.createElement("small"), state = document.createElement("span");
        info.className = "record-info";
        title.textContent = label.title;
        detail.textContent = label.detail;
        info.append(title,detail);
        state.className = "record-state";
        state.dataset.state = label.state;
        state.textContent = label.badge;
        li.append(info,state);
      }
      fragment.append(li);
    }
    offset += 100;
    list.replaceChildren(fragment);
    list.scrollTop = 0;
    more.hidden = offset >= labels.length;
  }
  async function preview() {
    clearTimeout(inputTimer);
    const version = ++revision;
    const textMode = source() === "text";
    updateMode();
    review.hidden = true;
    review.removeAttribute("data-state");
    confirm.checked = replace.checked = false;
    pending = null;
    labels = [];
    offset = 0;
    nextPage();
    updateButtons();
    if (!nativeSource) {
      selection.hidden = true;
      selection.open = false;
      switchWindow.hidden = true;
      progressField.hidden = true;
      updateReadControls();
      el("recordsCoverage").textContent = "";
      el("recordsScopes").replaceChildren();
      el("recordsTypes").replaceChildren();
    }
    status.textContent = "";
    try {
      if (source() === "native") {
        if (!nativeSource) return;
        await previewNative(version);
        return;
      }
      const input = file.files[0];
      if (input?.size > 4194304) throw Error("4MB 이하의 파일을 선택하세요.");
      const text = textMode ? paste.value : input && await input.text();
      if (!text) return;
      const result = textMode ? DCBOfficialMemos.parseRecords(text, selectedScope(), kind.value)
        : { ...DCBOfficialMemos.parse(text), blocks: [] };
      const [memos, tokens] = await Promise.all([getUserMemos(), getStoredUidList()]);
      if (revision !== version) return;
      const stored = new Set(tokens.map(DCBUserBlockStore.makeBlockKey));
      let conflicts = 0, duplicates = result.duplicates, newBlocks = 0;
      for (const [key, item] of result.entries) {
        const exists = Object.hasOwn(memos, key);
        if (exists) conflicts++;
        labels.push(["메모", scopeLabel(item.scope), item.value, item.memo, exists ? "기존 메모 있음" : ""].filter(Boolean).join(" · "));
      }
      for (const token of result.blocks) {
        const exists = stored.has(DCBUserBlockStore.makeBlockKey(token));
        if (exists) duplicates++;
        else newBlocks++;
        labels.push("모든 갤러리 차단 · " + blockLabel(token) + (exists ? " · 이미 차단됨" : ""));
      }
      offset = 0;
      nextPage();
      review.hidden = false;
      status.textContent = ["메모 " + result.entries.size + "건", result.blocks.length && "차단 " + result.blocks.length + "건",
        conflicts && "충돌 " + conflicts + "건 (기존 메모 유지)",duplicates && "중복 " + duplicates + "건",
        result.invalid && "잘못된 항목 " + result.invalid + "건"].filter(Boolean).join(" · ");
      if (result.badLines?.length) status.textContent += " · 확인할 줄 " + result.badLines.slice(0, 30).join(", ");
      pending = { ...result, newBlocks, additions:result.entries.size-conflicts+newBlocks, replacements:conflicts };
      updateButtons();
    } catch (error) {
      if (revision !== version) return;
      review.hidden = false;
      review.dataset.state = "error";
      status.textContent = "가져오기 실패 · " + error.message;
    }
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
    let applicable = 0, newBlocks = 0, replacements = 0;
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
      if (row.status === "applicable" && !exists && !conflict) {
        applicable++;
        if (record.kind === "block") newBlocks++;
      }
      if (conflict) { conflicts++; replacements++; }
      if (row.status === "duplicate" && row.reason.includes("충돌")) conflicts++;
      const isMemo = record.kind === "memo", held = row.status === "held", duplicate = row.status === "duplicate";
      const scopeName = record.scope === "gallery" ? record.galleryId + (isMemo ? "" : " (" + (galleryTypes[record.galleryType] || "종류 미확인") + ")")
        : record.scope === "global" ? "모든 갤러리" : "범위 미확인";
      const target = typeNames[record.targetType] || "유형 미확인";
      labels.push({
        title: [isMemo ? "메모" : target === "차단 단어" ? target : target + " 차단", record.value].join(" · "),
        detail: [scopeName,record.memo,record.color,(held || duplicate) && row.reason].filter(Boolean).join(" · "),
        state: held || conflict ? "warn" : duplicate || exists ? "skip" : "new",
        badge: held ? "보류" : duplicate || exists ? "중복" : conflict ? "기존 메모 있음" :
          isMemo ? "새 메모" : record.enabled ? "켜짐" : "꺼짐",
        held
      });
    }
    for (const issue of nativeSource.issues || []) labels.push("수집 참고 · " + issue.message);
    offset = 0;
    nextPage();
    const inactive = plan.scoped.filter(row=>!row.rule.enabled).length;
    const {counts,emptyReason} = nativeSource.coverage;
    const notes = [counts.global && "전체 차단 "+counts.global+"건",counts.gallery && "갤러리별 차단 "+counts.gallery+"건",
      counts.memo && "메모 "+counts.memo+"건"].filter(Boolean).join(" · ");
    const warnings = [];
    if (!keywordData.keywordBlockEnabled && (plan.keywords.length || plan.scoped.some(row=>row.rule.enabled && row.rule.targetType==="keyword")))
      warnings.push("저장한 단어는 키워드 차단을 켜면 적용됩니다.");
    if (!keywordData.userBlockEnabled && (plan.tokens.length || plan.scoped.some(row=>row.rule.enabled && row.rule.targetType!=="keyword")))
      warnings.push("저장한 이용자 규칙은 사용자 차단을 켜면 적용됩니다.");
    el("recordsCoverage").textContent = [notes,...warnings].filter(Boolean).join("  ");
    review.hidden = !!emptyReason;
    status.textContent = ["적용 가능 " + applicable + "건", plan.held.length && "보류 " + plan.held.length + "건",
      conflicts && "충돌 " + conflicts + "건", duplicates && "중복 " + duplicates + "건",
      inactive && "OFF " + inactive + "건은 꺼진 채로 저장"].filter(Boolean).join(" · ");
    if (!records.length) status.textContent = "선택한 기록이 없습니다. 가져올 갤러리와 항목을 선택하세요.";
    else if (duplicates === records.length) status.textContent += " · 선택한 기록이 모두 이미 등록되어 있습니다.";
    else if (plan.held.length === records.length) status.textContent += " · 선택한 항목이 모두 보류되었습니다. 아래에서 사유를 확인하세요.";
    pending = { nativeRecords: records, additions:applicable, newBlocks, replacements, warnings };
    updateButtons();
  }

  async function autoImportNative() {
    if (busy) return;
    busy = true; autoCancelled = false; nativeSource = null;
    format.querySelector('[value="native"]').checked = true;
    setControlsDisabled(true);
    await preview();
    const label = el("recordsNativeProgressText");
    progressField.hidden = false;
    progressField.setAttribute("aria-busy", "true");
    progressField.dataset.state = "loading";
    updateReadControls();
    const check = () => { if (autoCancelled) throw Error("IMPORT_CANCELLED"); };
    const step = (value, message) => { check(); progress.value = value; label.textContent = message; };
    try {
      step(5, "선택한 창을 확인하고 있어요…");
      const sourceContext = await DCBNativeRecordContext.resolve(windowMode());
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
      progressField.dataset.state = collected.records.length ? "ready" : "empty";
      if (!collected.records.length) {
        const reason = collected.coverage.emptyReason;
        const help = reason === "unsupported" ? "저장된 기록의 형식을 읽지 못했습니다. 붙여넣기나 메모 파일을 이용해 주세요."
          : reason === "empty" ? "저장된 목록이 비어 있습니다. 다른 창에서 등록했는지 확인해 보세요."
          : "저장 항목이 없습니다. 기록을 등록한 브라우저 프로필과 창을 확인해 주세요.";
        step(100,sourceContext.label+" 기록 0건 · "+help);
        switchWindow.textContent = sourceContext.incognito ? "일반 창 선택" : "시크릿 창 선택";
        switchWindow.hidden = false;
      } else {
        const galleryCount = collected.coverage.galleries;
        step(100, "불러오기 완료 · " + sourceContext.label + (galleryCount ? " · 갤러리 " + galleryCount + "개" : "") +
          " · 기록 " + collected.records.length + "건" + (collected.coverage.complete ? "" : " · 일부 형식은 읽지 못했습니다."));
      }
    } catch (error) {
      nativeSource = null; pending = null;
      selection.hidden = true;
      labels = []; offset = 0; nextPage();
      review.hidden = true;
      el("recordsCoverage").textContent = "";
      progressField.dataset.state = "error";
      label.textContent = error.message === "IMPORT_CANCELLED" ? "불러오기를 중지했습니다. 기존 기록은 유지됩니다." : "불러오기 실패 · " + error.message;
    } finally {
      if (autoTabId !== null) { const owned = autoTabId; autoTabId = null; try { await chrome.tabs.remove(owned); } catch {} }
      if (autoWindowId !== null) { const owned=autoWindowId;autoWindowId=null;try {await chrome.windows.remove(owned);} catch {} }
      progressField.setAttribute("aria-busy", "false");
      updateReadControls();
      busy = false; setControlsDisabled(false); updateButtons();
      if (document.activeElement === document.body) label.focus({preventScroll:true});
    }
  }
  function setControlsDisabled(value) {
    selection.querySelectorAll("input,button").forEach(control=>{control.disabled=value;});
    [file, format, kind, scope, scopeChoice, paste, replace, confirm, reset, nativeContext, switchWindow, ...nativeControls].forEach(control => { control.disabled = value; });
  }

  async function commit(revert) {
    if (busy || (!revert && apply.disabled)) return;
    busy = true;
    setControlsDisabled(true);
    updateButtons();
    try {
      const reviewLabels = pending?.nativeRecords ? labels.filter(label => typeof label === "string" || label.held) : [];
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
      review.hidden = false;
      review.dataset.state = "done";
      const total = result.memoCount + result.blockCount + (result.keywordCount || 0) + (result.scopedCount || 0);
      status.textContent = "총 " + total + "건 " + (revert ? "취소됨" : "가져옴");
      if (result.memoCount) status.textContent += " · 메모 " + result.memoCount + "건";
      if (result.blockCount) status.textContent += " · 전체 차단 " + result.blockCount + "건";
      if (result.keywordCount) status.textContent += " · 차단 단어 " + result.keywordCount + "건";
      if (result.scopedCount) status.textContent += " · 범위별 차단 " + result.scopedCount + "건" + (result.inactiveCount ? " (OFF "+result.inactiveCount+"건)" : "");
      if (!total && !revert) status.textContent += " · 새로 추가된 항목이 없습니다. 기존 중복·충돌 항목은 유지됩니다.";
      if (total && !revert && warnings.length) status.textContent += " " + warnings.join(" ");
      if (!revert && reviewLabels.length) { labels = reviewLabels; offset = 0; nextPage(); status.textContent += " · 보류·수집 참고는 아래에 남겨 두었습니다."; }
      status.focus({preventScroll:true});
      await renderMemoList();
      refreshUidList();
    } catch (error) { review.hidden = false; review.dataset.state = "error"; status.textContent = "변경 실패 · " + error.message; }
    finally { busy = false; setControlsDisabled(false); updateButtons(); }
  }
  for (const control of [scope, paste]) control.addEventListener("input", () => {
    ++revision; pending = null; updateButtons();
    clearTimeout(inputTimer); inputTimer = setTimeout(preview, 180);
  });
  file.addEventListener("change", () => { if (file.files.length) paste.value = ""; void preview(); });
  format.addEventListener("change", () => {nativeSource = null; void preview();});
  for (const control of [kind, scopeChoice]) control.addEventListener("change", preview);
  reset.onclick = () => {
    paste.value = file.value = "";
    nativeSource = null;
    void preview();
    (source() === "native" ? nativeControls[0] : source() === "text" ? paste : file).focus();
  };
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
  function updateContextHelp() {
    const incognito = windowMode() === "private";
    const title = document.createElement("strong");
    title.textContent = incognito ? "기록이 있는 시크릿 창을 닫지 마세요." : "일반 창과 시크릿 창의 기록은 따로 저장돼요.";
    contextHelp.replaceChildren(title,incognito
      ? "확장의 시크릿 모드 사용을 허용하고, 미리보기가 끝날 때까지 이 화면을 열어 두세요. 가져온 기록은 일반 창에서도 보이는 확장 저장소에 남습니다."
      : "차단했던 브라우저 프로필에서 이 화면을 열어 두세요. 디시 탭은 따로 열지 않아도 됩니다.");
    nativeControls[0].textContent = (incognito ? "시크릿 창" : "일반 창") + " 기록 미리보기";
  }
  function changeContext() {
    nativeSource = null;
    updateContextHelp();
    void preview();
  }
  switchWindow.onclick = () => {
    nativeContext.querySelector("input:not(:checked)").checked = true;
    changeContext();
    nativeControls[0].focus();
  };
  nativeContext.addEventListener("change",changeContext);
  confirm.onchange = replace.onchange = updateButtons;
  more.onclick = nextPage;
  apply.onclick = () => commit(false);
  undo.onclick = () => commit(true);
  chrome.storage.local.get("dcbRecordsImportUndo").then(data => { undo.hidden = !data.dcbRecordsImportUndo; });
  updateMode();
  if (chrome.extension?.inIncognitoContext) nativeContext.querySelector('[value="private"]').checked = true;
  updateContextHelp();
})();
