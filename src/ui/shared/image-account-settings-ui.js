(() => {
  "use strict";

  const STORAGE_KEY = "dcbImageAccountRules";
  const CACHE_KEY = "dcbImageAccountSignalCache";
  const DEFAULTS = DCBSettingsSchema.defaults.dcbImageAccountRules;
  const normalize = DCBSettingsSchema.normalizeAccountRules;

  const roots = Array.from(document.querySelectorAll("[data-account-activity-settings],[data-image-account-settings]"));
  const uiCache = globalThis.DCBUiSettingsCache;
  if (!roots.length) return;

  function field(root, name) {
    return root.querySelector(`[data-account-field="${name}"]`);
  }

  function status(root, message, error = false) {
    const node = root.querySelector("[data-account-status]");
    if (!node) return;
    node.textContent = message || "";
    node.style.color = error ? "var(--danger)" : "var(--success)";
  }

  const rendered = new WeakMap();
  function read(root) {
    const next = {...(rendered.get(root) || DEFAULTS)};
    for (const input of root.querySelectorAll('[data-account-field]')) {
      const key = input.dataset.accountField;
      if (Object.hasOwn(DEFAULTS,key)) next[key] = input.type === "checkbox" ? input.checked : input.value;
    }
    return normalize(next);
  }

  function render(root, settings) {
    const value = normalize(settings);
    rendered.set(root,value);
    const assignments = {
      enabled: value.enabled,
      blockPosts: value.blockPosts,
      blockComments: value.blockComments,
      ageRuleEnabled: value.ageRuleEnabled,
      maxPublicAgeDays: value.maxPublicAgeDays,
      postRuleEnabled: value.postRuleEnabled,
      minPostCount: value.minPostCount,
      commentRuleEnabled: value.commentRuleEnabled,
      minCommentCount: value.minCommentCount,
      activityMatchMode: value.activityMatchMode,
      holdWhileChecking: value.holdWhileChecking
    };

    Object.entries(assignments).forEach(([name, next]) => {
      const node = field(root, name);
      if (!node) return;
      if (node.type === "checkbox") node.checked = next === true;
      else node.value = String(next);
    });

    const disabled = !value.enabled;
    root.querySelectorAll("[data-account-dependent]").forEach((node) => {
      node.disabled = disabled;
      node.closest("label")?.classList.toggle("is-disabled", disabled);
    });
  }

  function save(root) {
    const next = read(root);
    uiCache?.merge?.({ [STORAGE_KEY]: next });
    chrome.storage.sync.set({ [STORAGE_KEY]: next }, () => {
      if (chrome.runtime.lastError) {
        status(root, "활동이 적은 회원 차단 기준을 저장하지 못했어요.", true);
        return;
      }
      render(root, next);
      const mode = next.activityMatchMode === "any" ? "하나만 미달해도" : "글·댓글 모두 미달할 때";
      status(root, next.enabled ? `활동이 적은 회원 차단 기준 저장 완료 · ${mode}` : "활동이 적은 회원 차단을 껐어요.");
    });
  }

  roots.forEach((root) => {
    root.addEventListener("change", (event) => {
      if (!event.target.closest("[data-account-field]")) return;
      save(root);
    });

    root.querySelector("[data-account-clear-cache]")?.addEventListener("click", () => {
      chrome.storage.local.set({ [CACHE_KEY]: {} }, () => {
        if (chrome.runtime.lastError) {
          status(root, "판정 캐시를 초기화하지 못했어요.", true);
          return;
        }
        status(root, "판정 캐시를 초기화했어요. 다음 게시글에서 다시 확인합니다.");
      });
    });
  });

  const cachedSettings = normalize((uiCache?.read?.({ [STORAGE_KEY]: DEFAULTS }) || {})[STORAGE_KEY]);
  roots.forEach((root) => {
    render(root, cachedSettings);
    status(root, cachedSettings.enabled ? "활동이 적은 회원 차단 사용 중" : "활동이 적은 회원 차단은 꺼져 있어요.");
  });

  const applyStoredSettings = (data) => {
    roots.forEach((root) => {
      const settings = normalize((data || {})[STORAGE_KEY]);
      render(root, settings);
      status(root, settings.enabled ? "활동이 적은 회원 차단 사용 중" : "활동이 적은 회원 차단은 꺼져 있어요.");
    });
  };
  if (uiCache?.ready) uiCache.ready.then(applyStoredSettings).catch(() => {});
  else chrome.storage.sync.get({ [STORAGE_KEY]: DEFAULTS }, applyStoredSettings);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes[STORAGE_KEY]) return;
    roots.forEach((root) => render(root, changes[STORAGE_KEY].newValue));
  });
})();
