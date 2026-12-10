/*****************************************************************
 * font-config.js — Google Fonts 기반 공통 글꼴 설정
 *****************************************************************/
(() => {
  if (window.DCBFont) return;
  const DEFAULT_FONT_FAMILY = "Noto Sans KR";
  const DEFAULT_FONT_SCALE = 100;
  const MIN_FONT_SCALE = 90;
  const MAX_FONT_SCALE = 140;
  const CUSTOM_FONT_VALUE = "__custom__";
  const GOOGLE_FONTS_KOREAN_URL = "https://fonts.google.com/?query=korean&preview.script=Kore&preview.lang=ko_Kore";

  const FONT_CHOICES = [
    { value: DEFAULT_FONT_FAMILY, label: "본고딕 (Noto Sans KR)" },
    { value: "Nanum Gothic", label: "나눔고딕 / Nanum Gothic" },
    { value: "Nanum Myeongjo", label: "나눔명조 / Nanum Myeongjo" },
    { value: "Noto Serif KR", label: "본명조 (Noto Serif KR)" },
    { value: "IBM Plex Sans KR", label: "IBM Plex Sans KR" },
    { value: "Gowun Dodum", label: "고운돋움 / Gowun Dodum" },
    { value: "Gowun Batang", label: "고운바탕 / Gowun Batang" },
    { value: "Hahmlet", label: "함렛 / Hahmlet" },
    { value: "Jua", label: "주아 / Jua" },
    { value: "Do Hyeon", label: "도현 / Do Hyeon" },
    { value: "Black Han Sans", label: "검은고딕 / Black Han Sans" },
    { value: "Poor Story", label: "Poor Story" },
    { value: "Gamja Flower", label: "감자꽃 / Gamja Flower" },
    { value: "Single Day", label: "Single Day" },
    { value: "Hi Melody", label: "Hi Melody" },
    { value: "Sunflower", label: "Sunflower" },
    { value: CUSTOM_FONT_VALUE, label: "다른 Google 글꼴 직접 입력" }
  ];

  const STORAGE_DEFAULTS = {
    dcbFontFamily: DEFAULT_FONT_FAMILY,
    dcbFontCustomFamily: "",
    dcbFontScale: DEFAULT_FONT_SCALE,
    dcbApplyFontToDc: false
  };

  function normalizeFontFamily(value) {
    return String(value || "")
      .normalize("NFKC")
      .replace(/[\n\r\t]/g, " ")
      .replace(/[;'{}<>]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
  }

  function normalizeFontScale(value) {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return DEFAULT_FONT_SCALE;

    const rounded = Math.round(raw / 5) * 5;
    return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, rounded));
  }

  function getEffectiveFontFamily(conf = {}) {
    const selected = normalizeFontFamily(conf.dcbFontFamily) || DEFAULT_FONT_FAMILY;

    if (selected === CUSTOM_FONT_VALUE) {
      return normalizeFontFamily(conf.dcbFontCustomFamily) || DEFAULT_FONT_FAMILY;
    }

    return selected;
  }

  function getSelectValue(conf = {}) {
    const selected = normalizeFontFamily(conf.dcbFontFamily) || DEFAULT_FONT_FAMILY;
    const known = FONT_CHOICES.some((item) => item.value === selected);
    return known ? selected : CUSTOM_FONT_VALUE;
  }

  function escapeCssString(value) {
    return normalizeFontFamily(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
  }

  function cssFontStack(fontFamily) {
    const safe = escapeCssString(fontFamily) || DEFAULT_FONT_FAMILY;
    return `"${safe}", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  }

  function googleFontHref(fontFamily) {
    const safe = normalizeFontFamily(fontFamily) || DEFAULT_FONT_FAMILY;
    const family = encodeURIComponent(safe).replace(/%20/g, "+");
    return `https://fonts.googleapis.com/css2?family=${family}:wght@400&display=swap`;
  }

  function populateFontSelect(select, selectedValue) {
    if (!select) return;

    if (!select.dataset.dcbFontPopulated) {
      select.innerHTML = "";

      FONT_CHOICES.forEach((item) => {
        const option = document.createElement("option");
        option.value = item.value;
        option.textContent = item.label;
        select.appendChild(option);
      });

      select.dataset.dcbFontPopulated = "1";
    }

    select.value = selectedValue || DEFAULT_FONT_FAMILY;
  }

  const PAGE_ROOTS = [
    ".gall_list .gall_tit", ".title_subject", ".write_div",
    ".cmt_txtbox", ".reply_txtbox", ".usertxt",
    ".dcbpv-title", ".dcbpv-html:not(.dcbpv-comment-html)", ".dcbpv-comment-body"
  ].join(",");
  const PAGE_EXCLUDED = [
    "button", "input", "textarea", "select", "svg", "iframe", "video", "audio",
    ".sp_img", '[class*="icon"]', '[class^="ico"]', '[class*=" ico"]',
    '[class*="dccon"]', '[class*="txtcon"]', '[class*="emot"]',
    ".dcbpv-btn", ".dcbpv-filter-chip", ".dcbpv-filter-reveal", ".dcb-uid-badge",
    ".gall_writer", ".ub-writer", ".cmt_nickbox", ".user_data_list",
    ".dcb-writer-tools", ".dc-member-ip-chip",
    '[data-dcb-ui]', '[contenteditable="true"]'
  ].join(",");

  const PAGE_STYLE_ID = "dcb-page-font-bootstrap-style";
  const PAGE_LINK_ID = "dcb-page-google-font";

  // Family-only layer. Never override native font-size, weight or line-height.
  // Keep preview comment metadata outside reading roots; only the body is text.
  function pageFamilyCss(familyName) {
    const root = `:is(${PAGE_ROOTS})`;
    const allowed = `:not(:is(${PAGE_EXCLUDED}, :is(${PAGE_EXCLUDED}) *))`;
    return `${root}${allowed}, ${root} ${allowed} { font-family:${cssFontStack(familyName)} !important; }`;
  }

  function applyPageFamily(familyName) {
    const mount = document.head || document.documentElement;
    if (!mount) return;
    let style = document.getElementById(PAGE_STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = PAGE_STYLE_ID;
      style.setAttribute("data-dcb-owned", "font-bootstrap");
      mount.appendChild(style);
    }
    const css = pageFamilyCss(familyName);
    if (style.textContent !== css) style.textContent = css;
    const href = googleFontHref(familyName);
    let link = document.getElementById(PAGE_LINK_ID);
    if (link?.dataset.dcbFontHref === href && (link.rel === "preload" || link.rel === "stylesheet")) return;
    // A shared non-blocking preload. Replace a changed request rather than
    // letting an old request's load handler promote the new family prematurely.
    link?.remove();
    link = document.createElement("link");
    link.id = PAGE_LINK_ID;
    link.setAttribute("data-dcb-owned", "font-bootstrap");
    link.dataset.dcbFontHref = href;
    if (link.relList?.supports?.("preload")) {
      link.rel = "preload";
      link.as = "style";
      link.onload = () => {
        if (!link.isConnected || document.getElementById(PAGE_LINK_ID) !== link) return;
        link.onload = null;
        link.rel = "stylesheet";
        link.removeAttribute("as");
      };
      link.onerror = () => { link.onload = null; link.onerror = null; };
    } else {
      link.rel = "stylesheet";
    }
    link.href = href;
    mount.appendChild(link);
  }

  function clearPageFamily() {
    document.getElementById(PAGE_STYLE_ID)?.remove();
    document.getElementById(PAGE_LINK_ID)?.remove();
  }

  window.DCBFont = {
    PAGE_ROOTS,
    PAGE_STYLE_ID,
    PAGE_LINK_ID,
    pageFamilyCss,
    applyPageFamily,
    clearPageFamily,
    PAGE_EXCLUDED,
    DEFAULT_FONT_FAMILY,
    DEFAULT_FONT_SCALE,
    MIN_FONT_SCALE,
    MAX_FONT_SCALE,
    CUSTOM_FONT_VALUE,
    GOOGLE_FONTS_KOREAN_URL,
    FONT_CHOICES,
    STORAGE_DEFAULTS,
    normalizeFontFamily,
    normalizeFontScale,
    getEffectiveFontFamily,
    getSelectValue,
    cssFontStack,
    googleFontHref,
    populateFontSelect
  };
})();
