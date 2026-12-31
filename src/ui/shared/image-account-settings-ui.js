(() => {
  "use strict";

  const STORAGE_KEY = "dcbImageAccountRules";
  const CACHE_KEY = "dcbImageAccountSignalCache";
  const DEFAULTS = DCBSettingsSchema.defaults.dcbImageAccountRules;
  const normalize = DCBSettingsSchema.normalizeAccountRules;

  const roots = Array.from(document.querySelectorAll("[data-account-activity-settings]"));
  const uiCache = globalThis.DCBUiSettingsCache;
  if (!roots.length) return;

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
      if (!Object.hasOwn(DEFAULTS,key)) continue;
      if (input.type === "checkbox") next[key] = input.checked;
      else if (input.type === "number" && input.validity.valid) next[key] = input.valueAsNumber;
      else if (input.type === "radio" && input.checked) next[key] = input.value;
    }
    return normalize(next);
  }

  function explainRules(root, value) {
    const parts = [];
    if (value.postRuleEnabled && value.minPostCount) parts.push(`글 ${value.minPostCount}개 미만`);
    if (value.commentRuleEnabled && value.minCommentCount) parts.push(`댓글 ${value.minCommentCount}개 미만`);
    if (value.ratioRuleEnabled) parts.push(`글댓비 ${value.ratioPosts}:${value.ratioComments} ±${value.ratioTolerance}%`);
    const target = value.blockPosts ? (value.blockComments ? "게시글과 댓글" : "게시글") : "댓글";
    const join = value.activityMatchMode === "any" ? " 또는 " : " 그리고 ";
    root.querySelector("[data-activity-summary]").textContent =
      !value.enabled ? "작성 글 수, 댓글 수, 글댓비로 숨길 회원을 정합니다." :
      !value.blockPosts && !value.blockComments ? "숨길 대상을 선택하세요." :
      !parts.length ? "차단 조건을 하나 이상 선택하고 개수 기준은 1 이상으로 설정하세요." :
      `${parts.join(join)}에 해당하는 회원의 ${target}을 숨깁니다.`;
    const fields = root.querySelector("#ratioFields");
    if (!fields) return;
    fields.hidden = !value.ratioRuleEnabled;
    if (fields.hidden) return;
    const { ratioPosts: posts, ratioComments: comments, ratioTolerance: tolerance, ratioMinActivity: minimum } = value;
    // Use a whole-number example that also meets the minimum at the lower bound.
    const scale = Math.max(1, Math.ceil(minimum / (comments * 100 + posts * (100 - tolerance))));
    const low = Math.max(1, posts * (100 - tolerance) * scale);
    const high = posts * (100 + tolerance) * scale;
    const fmt = n => n.toLocaleString("ko-KR");
    const range = low === high ? fmt(low) : fmt(low) + "~" + fmt(high);
    fields.querySelector("[data-ratio-example]").textContent =
      `예를 들어 댓글이 ${fmt(comments * 100 * scale)}개라면 글 ${range}개가 해당돼요.`;

    const maxPosts = value.postRuleEnabled && value.minPostCount ? value.minPostCount - 1 : Infinity;
    const maxComments = value.commentRuleEnabled && value.minCommentCount ? value.minCommentCount - 1 : Infinity;
    const warning = fields.querySelector("[data-ratio-warning]");
    const conflict = value.activityMatchMode === "both" &&
      (!maxPosts || !maxComments || maxPosts + maxComments < minimum);
    warning.hidden = !conflict;
    warning.textContent = conflict ?
      "현재 개수 기준으로는 글댓비 조건을 함께 충족할 수 없어요. 개수 기준을 조정하거나 OR을 선택하세요." : "";
  }

  function render(root, settings) {
    const value = normalize(settings);
    rendered.set(root,value);
    root.querySelector("#activityRules").hidden = !value.enabled;
    root.querySelectorAll("[data-account-field]").forEach(node => {
      const next = value[node.dataset.accountField];
      if (node.type === "checkbox") node.checked = next === true;
      else if (node.type === "radio") node.checked = node.value === next;
      else if (node.value !== String(next)) node.value = String(next);
    });

    explainRules(root, value);
    root.querySelectorAll("[data-account-dependent]").forEach((node) => {
      node.disabled = !value.enabled || (!value.ratioRuleEnabled && !!node.closest("#ratioFields")) ||
        (node.dataset.accountField === "minPostCount" && !value.postRuleEnabled) ||
        (node.dataset.accountField === "minCommentCount" && !value.commentRuleEnabled);
      node.closest("label")?.classList.toggle("is-disabled", node.disabled);
    });
    status(root, "");
  }

  function save(root) {
    const next = read(root);
    chrome.storage.sync.set({ [STORAGE_KEY]: next }, () => {
      if (chrome.runtime.lastError) {
        render(root, rendered.get(root));
        status(root, "활동이 적은 회원 차단 기준을 저장하지 못했어요.", true);
        return;
      }
      uiCache?.merge?.({ [STORAGE_KEY]: next });
      render(root, next);
    });
  }

  roots.forEach((root) => {
    root.addEventListener("input", ({target}) => {
      if (target.matches("input[type=number][data-account-field]") && target.validity.valid)
        explainRules(root, read(root));
    });
    root.addEventListener("change", (event) => {
      if (!event.target.closest("[data-account-field]")) return;
      const input = event.target;
      if (input.type === "number" && !input.validity.valid) {
        input.value = rendered.get(root)[input.dataset.accountField];
        explainRules(root, read(root));
        status(root, `${input.min}~${input.max} 사이의 정수를 입력하세요. 이전 값을 유지합니다.`, true);
        return;
      }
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
  roots.forEach((root) => render(root, cachedSettings));

  const applyStoredSettings = (data) => {
    roots.forEach((root) => render(root, data?.[STORAGE_KEY]));
  };
  if (uiCache?.ready) uiCache.ready.then(applyStoredSettings).catch(() => {});
  else chrome.storage.sync.get({ [STORAGE_KEY]: DEFAULTS }, applyStoredSettings);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync" || !changes[STORAGE_KEY]) return;
    roots.forEach((root) => render(root, changes[STORAGE_KEY].newValue));
  });
})();
