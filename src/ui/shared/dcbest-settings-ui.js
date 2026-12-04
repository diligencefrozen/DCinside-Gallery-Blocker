(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const toggle = byId("dcbestFilterEnabled");
  const reply = byId("userBlockReplyMode");
  const input = byId("dcbestInput");
  const items = byId("dcbestItems");
  const manage = byId("dcbestManage");
  const status = byId("dcbestStatus");
  const { galleryId, galleryList } = DCBDcbestSettings;
  const cache = DCBUiSettingsCache;
  const names = new Map();

  function render() {
    const conf = cache.read();
    toggle.checked = conf.dcbestFilterEnabled === true;
    reply.value = conf.userBlockReplyMode === "hide" ? "hide" : "show";
    reply.disabled = conf.userBlockEnabled === false;
    const ids = galleryList(conf.dcbestBlockedIds);
    if (manage) manage.textContent = `실베 차단 목록 (${ids.length})`;
    if (!items) return;
    const focusId = items.contains(document.activeElement) && document.activeElement.dataset.gallery;
    const fragment = document.createDocumentFragment();
    for (const id of ids) {
      const row = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = names.has(id) ? `${names.get(id)} (${id})` : id;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "해제";
      remove.dataset.gallery = id;
      remove.setAttribute("aria-label", `${label.textContent} 해제`);
      row.append(label, remove);
      fragment.append(row);
    }
    items.replaceChildren(fragment);
    byId("dcbestEmpty").hidden = ids.length > 0;
    if (focusId) (items.querySelector(`[data-gallery="${focusId}"]`) || input).focus();
  }

  async function changeList(value, add) {
    const id = galleryId(value);
    if (!id) {
      status.textContent = "갤러리 주소 또는 ID를 확인해 주세요.";
      input?.focus();
      return;
    }
    try {
      const result = await chrome.runtime.sendMessage({ type: "dcb.dcbestListChange", id, add });
      if (!result?.ok) throw new Error("storage");
      if (add && !result.changed) {
        status.textContent = "이미 차단한 갤러리예요.";
        return;
      }
      status.textContent = add ? "실베 차단 목록에 추가했어요." : "실베 차단 목록에서 해제했어요.";
      if (input && add) { input.value = ""; input.focus(); }
    } catch (_) {
      status.textContent = "목록을 저장하지 못했어요. 저장 공간을 확인하고 다시 시도해 주세요.";
    }
  }

  async function save(key, value) {
    try { await chrome.storage.sync.set({ [key]: value }); }
    catch (_) { render(); status.textContent = "설정을 저장하지 못했어요."; }
  }
  toggle.addEventListener("change", () => save("dcbestFilterEnabled", toggle.checked));
  reply.addEventListener("change", () => save("userBlockReplyMode", reply.value));
  byId("dcbestForm")?.addEventListener("submit", event => {
    event.preventDefault();
    void changeList(input.value, true);
  });
  items?.addEventListener("click", event => {
    const button = event.target.closest("button[data-gallery]");
    if (button) void changeList(button.dataset.gallery, false);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    if (["dcbestBlockedIds", "dcbestFilterEnabled", "userBlockReplyMode", "userBlockEnabled"].some(key => key in changes)) render();
  });
  render();
  void cache.ready.then(render);

  if (items) {
    function openList() {
      if (location.hash !== "#dcbestList") return;
      byId("dcbestList").scrollIntoView({ block: "start", behavior: "instant" });
      input.focus({ preventScroll: true });
    }
    if (document.readyState === "complete") openList();
    else window.addEventListener("load", openList, { once: true });
    window.addEventListener("hashchange", openList);
    chrome.storage.local.get("dcbDcbestSourceAliasCacheV1").then(result => {
      for (const [name, entry] of Object.entries(result.dcbDcbestSourceAliasCacheV1 || {})) {
        if (entry && !entry.ambiguous && Date.now() - entry.at < 30 * 86400000 && galleryId(entry.gid)) names.set(entry.gid, name);
      }
      render();
    }).catch(() => {});
  }
})();
