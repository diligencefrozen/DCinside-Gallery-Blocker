// Keep each original control (including its dependent state) in exactly one place.
// Optional shortcuts route through the corresponding tab's existing change handler.
const quickSwitches = (() => {
  const byId = id => document.getElementById(id);
  const touch = document.documentElement.classList.contains("dcb-touch");
  const key = touch ? "popupTouchSwitches" : "popupQuickSwitches";
  const home = byId("quickSlots");
  const other = document.querySelector(".quick-toggle-grid");
  const editor = byId("quickEditor");
  const choices = byId("quickChoices");
  const feedback = byId("quickFeedback");
  const save = byId("saveQuick");
  const rows = new Map();
  const labels = new Map();
  const mirrors = new Map();
  const originals = [
    "userBlockEnabled", "userBlockHoverHintEnabled", "userBlockTriggerMode",
    "userBlockReplyMode", "keywordBlockEnabled", "keywordHideEnabled"
  ];
  const defaults = touch ? ["userBlockEnabled","hideAnonymousEnabled","keywordBlockEnabled","keywordHideEnabled","hideComment","hideDccon"] : originals;
  for (const id of originals) {
    if (touch && !defaults.includes(id)) {
      byId(id).closest(".row").hidden = true;
      continue;
    }
    const row = byId(id).closest(".row");
    rows.set(id, row);
    labels.set(id, row.firstElementChild.textContent);
  }
  const optional = {
    hideAnonymousEnabled: "비회원 숨기기", hideForeignIpEnabled: "해외 IP 숨기기",
    hideComment: "댓글 숨기기", hideImgComment: "이미지 댓글 숨기기",
    hideDccon: "디시콘 숨기기", hideTextCon: "텍스트콘 숨기기",
    toggle: "갤러리 차단", builtinDcbestBlockEnabled: "실시간베스트 차단",
    gamemecaBlockEnabled: "게임메카 숨기기", doryBlockEnabled: "댓글돌이 숨기기",
    noticeBlockEnabled: "광고·설문 숨기기", userMemoEnabled: "사용자 메모",
    previewEnabled: "페이지 미리보기", previewLiteEnabled: "미리보기 라이트",
    autoRefreshEnabled: "자동 새로고침",
    compactListEnabled: "컴팩트 모드", contentCenteringEnabled: "게시판 확장 모드"
  };
  for (const [id, label] of Object.entries(optional)) {
    if (touch && !defaults.includes(id) && !["hideImgComment","toggle","builtinDcbestBlockEnabled"].includes(id)) continue;
    const source = byId(id);
    const row = document.createElement("label");
    row.className = "row";
    row.innerHTML = '<span></span><span class="switch"><input type="checkbox"><span class="slider"></span></span>';
    row.firstElementChild.textContent = label;
    const tile = row.querySelector("input");
    tile.dataset.mirror = id;
    tile.checked = source.checked;
    tile.addEventListener("change", () => {
      if (source.checked !== tile.checked) source.click();
      tile.checked = source.checked;
    });
    source.addEventListener("change", () => { tile.checked = source.checked; });
    if (id === "previewLiteEnabled") {
      const syncDisabled = () => { tile.disabled = source.disabled; };
      syncDisabled();
      new MutationObserver(syncDisabled).observe(source, { attributes: true, attributeFilter: ["disabled"] });
    }
    mirrors.set(source, tile);
    rows.set(id, row);
    labels.set(id, label);
  }
  let selected;
  function render(saved) {
    const valid = Array.isArray(saved) ? [...new Set(saved.filter(id => rows.has(id)))] : [];
    selected = valid.length ? valid : [...defaults];
    home.replaceChildren(...selected.map(id => rows.get(id)));
    const rest = originals.filter(id => !selected.includes(id) && rows.has(id));
    other.replaceChildren(...originals.filter(id=>!rows.has(id)).map(id=>byId(id).closest(".row")), ...rest.map(id => rows.get(id)));
    other.hidden = other.previousElementSibling.hidden = !rest.length;
  }
  let draftIds;
  function showChoices(draft, focusId, direction, order = new Set([...draft, ...rows.keys()])) {
    draftIds = draft;
    choices.replaceChildren();
    let nextFocus;
    for (const id of order) {
      const item = document.createElement("div");
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.value = id;
      input.checked = draft.includes(id);
      label.append(input, labels.get(id));
      item.append(label);
      choices.append(item);
      // Keep the list still while ticking adjacent choices. Only arrows reorder it.
      input.onchange = () => showChoices(input.checked ? [...draft, id] : draft.filter(v => v !== id), id, undefined, order);
      let focus = input;
      if (input.checked) {
        const index = draft.indexOf(id);
        for (const step of [-1, 1]) {
          const button = document.createElement("button");
          button.type = "button";
          button.title = labels.get(id) + (step < 0 ? " 위로" : " 아래로");
          button.setAttribute("aria-label", button.title);
          button.textContent = step < 0 ? "↑" : "↓";
          button.disabled = !draft[index + step];
          button.onclick = () => {
            const next = [...draft];
            next[index] = draft[index + step];
            next[index + step] = id;
            showChoices(next, id, step);
          };
          item.append(button);
          if (direction === step && !button.disabled) focus = button;
        }
      }
      if (id === focusId) nextFocus = focus;
    }
    nextFocus?.focus({ preventScroll:true });
    nextFocus?.scrollIntoView({block:"nearest"});
    feedback.textContent = draft.length ? draft.length + "개 선택" : "한 개 이상 선택해 주세요.";
    save.disabled = !draft.length;
  }
  const edit = byId("editQuick");
  edit.onclick = () => {
    showChoices(selected);
    editor.showModal();
    choices.scrollTop = 0;
  };
  byId("resetQuick").onclick = () => {
    showChoices(defaults);
    choices.scrollTop = 0;
  };
  byId("cancelQuick").onclick = () => editor.close();
  save.onclick = async () => {
    const ids = [...draftIds];
    save.disabled = true;
    try {
      await chrome.storage.local.set({ [key]: ids });
      render(ids);
      editor.close();
    } catch {
      feedback.textContent = "저장하지 못했습니다. 다시 시도해 주세요.";
    } finally {
      save.disabled = false;
    }
  };
  render(defaults);
  edit.disabled = true;
  chrome.storage.local.get(key, data => {
    if (!chrome.runtime.lastError && data?.[key]) render(data[key]);
    edit.disabled = false;
  });
  return mirrors;
})();
