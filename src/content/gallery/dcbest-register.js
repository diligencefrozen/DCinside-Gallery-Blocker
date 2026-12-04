// Add the source gallery from a Best post. The existing filter owns
// observation and source lookup. Rendering these controls never starts a fetch.
(() => {
  "use strict";
  if (globalThis.DCBDcbestRegister || location.hostname !== "gall.dcinside.com"
      || !/^\/board\/(lists|view)\/?$/.test(location.pathname)
      || new URLSearchParams(location.search).get("id") !== "dcbest") return;

  const buttons = new WeakMap();
  const bindings = new WeakMap();
  let selected = new Set();
  let announcement;
  let dismiss;
  let detailAnchor;

  function announce(text) {
    if (!announcement?.isConnected) {
      announcement = document.createElement("div");
      announcement.className = "dcb-best-registration-status";
      announcement.dataset.dcbDcbestUi = "1";
      announcement.setAttribute("role", "status");
      (document.body || document.documentElement).append(announcement);
    }
    clearTimeout(dismiss);
    announcement.textContent = text;
    dismiss = setTimeout(() => { announcement?.remove(); }, 3500);
  }

  function render(button, id) {
    const saved = selected.has(id);
    const label = button.dataset.saving === "lookup" ? "출처 확인 중…" : button.dataset.saving ? "등록 중…" : saved ? "실베 필터에 등록됨" : "실베 필터에 등록";
    const compact = button.classList.contains("dcb-best-check");
    const text = compact ? (button.dataset.saving ? "…" : "✓") : label;
    if (button.textContent !== text) button.textContent = text;
    button.disabled = !!button.dataset.saving || saved;
    const help = saved ? id + " · 실베 차단 목록에서 해제할 수 있어요."
      : id ? id + " 갤러리의 글을 실베에서만 숨겨요." : "이 글의 원출처 갤러리를 확인해 실베 차단 목록에 추가해요.";
    if (compact) {
      button.dataset.hint = !saved && !button.dataset.saving
        ? (id || "이 글의") + " 갤러리를 실베 필터에 등록"
        : label + (id ? " · " + id : "");
      button.classList.toggle("is-registered", saved);
      button.setAttribute("aria-description", help);
    } else {
      button.title = help;
    }
    button.setAttribute("aria-label", id ? id + " · " + label : label);
  }

  function remove(anchor) {
    buttons.get(anchor)?.remove();
    buttons.delete(anchor);
  }

  function attach(anchor, id, verify, lookup) {
    if (!id && !lookup) { remove(anchor); return; }
    let button = buttons.get(anchor);
    if (!button?.isConnected) {
      button = document.createElement("button");
      button.type = "button";
      button.className = lookup ? "dcb-best-register dcb-best-check" : "dcb-best-register";
      button.dataset.dcbDcbestUi = "1";
      button.setAttribute("data-dcb-owned", "");
      button.addEventListener("click", async event => {
        event.stopPropagation();
        const target = bindings.get(button);
        if (!event.isTrusted || !target || button.disabled || !target.verify()) return;
        button.dataset.saving = target.id ? "save" : "lookup";
        render(button, target.id);
        try {
          const gid = target.id || DCBDcbestSettings.galleryId(await target.lookup());
          if (!button.isConnected || !target.verify()) return;
          if (!gid) {
            announce("원출처 갤러리를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
            return;
          }
          const result = await chrome.runtime.sendMessage({ type: "dcb.dcbestListChange", id: gid, add: true });
          if (!result?.ok) throw new Error("storage");
          selected.add(gid);
          const feedback = result.changed ? "실베 필터에 등록했어요." : "이미 실베 필터에 등록되어 있어요.";
          announce(gid + " · " + feedback + (result.enabled ? "" : " 실베 필터를 켜면 적용돼요."));
        } catch (_) {
          announce("실베 차단 목록에 저장하지 못했어요. 다시 시도해 주세요.");
        } finally {
          delete button.dataset.saving;
          if (button.isConnected) render(button, bindings.get(button).id);
        }
      });
      buttons.set(anchor, button);
      if (lookup) anchor.closest(".gall_tit").append(button);
      else anchor.after(button);
    }
    bindings.set(button, { id, verify, lookup });
    render(button, id);
  }

  function detail(getCached) {
    if (!/^\/board\/view\/?$/.test(location.pathname)) return;
    const no = new URLSearchParams(location.search).get("no");
    if (!/^\d{1,12}$/.test(no || "")) return;
    const cached = DCBDcbestSettings.galleryId(getCached(no)?.gid);
    const source = findOriginal();
    // If the cached and currently displayed source disagree, wait for a
    // consistent page. Never resolve a conflict by guessing from the title.
    const id = source && cached && source.id !== cached ? "" : source?.id || cached;
    const anchor = source?.link || document.querySelector(".gallview_head .title_subject");
    if (detailAnchor && detailAnchor !== anchor) remove(detailAnchor);
    detailAnchor = anchor;
    if (anchor) attach(anchor, id, () => {
      if (new URLSearchParams(location.search).get("no") !== no) return false;
      const live = findOriginal();
      return live ? live.id === id : !!cached && DCBDcbestSettings.galleryId(getCached(no)?.gid) === id;
    });
  }

  function findOriginal() {
    const links = document.querySelectorAll(".gallview_contents a[href],.write_div a[href],.writing_view_box a[href]");
    let found;
    for (const link of links) {
      if (!DCBDcbestSettings.isOriginalLinkLabel(link.textContent) || link.closest(".comment_wrap,.cmt_list")) continue;
      const id = DCBDcbestSettings.galleryId(link.href);
      if (!id) continue;
      const url = new URL(link.href);
      if (url.protocol !== "https:" || !/^\/(?:mgallery\/|mini\/|person\/)?board\/view\/?$/.test(url.pathname)
          || !/^\d{1,12}$/.test(url.searchParams.get("no") || "")) continue;
      if (found && found.id !== id) return { id: "", link: null };
      found = { id, link };
    }
    return found;
  }

  globalThis.DCBDcbestRegister = Object.freeze({
    detail,
    remove,
    row(link, id, lookup) {
      const href = link.href;
      attach(link, id, () => link.isConnected && link.href === href && new URLSearchParams(location.search).get("id") === "dcbest", lookup);
    },
    settings(ids) {
      selected = new Set(DCBDcbestSettings.galleryList(ids));
      document.querySelectorAll("button.dcb-best-register").forEach(button => {
        const state = bindings.get(button);
        if (state) render(button, state.id);
      });
    }
  });
})();
