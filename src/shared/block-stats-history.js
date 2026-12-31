(() => {
  "use strict";

  if (globalThis.DCBBlockStatsHistory) return;

  const DEFAULT_KEEP_DAYS = 30;
  const DEFAULT_CHART_DAYS = 7;
  const MAX_DAILY_COUNT = Number.MAX_SAFE_INTEGER;

  function asDate(value = Date.now()) {
    const date = value instanceof Date ? new Date(value.getTime()) : new Date(Number(value));
    return Number.isNaN(date.getTime()) ? new Date() : date;
  }

  function dayKey(value = Date.now()) {
    const date = asDate(value);
    const year = String(date.getFullYear()).padStart(4, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function shiftLocalDays(value, amount) {
    const date = asDate(value);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + Number(amount || 0));
    return date;
  }

  function isValidDayKey(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day, 12);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  }

  function safeCount(value) {
    const count = Number.parseInt(value, 10);
    if (!Number.isFinite(count) || count <= 0) return 0;
    return Math.min(MAX_DAILY_COUNT, count);
  }

  function normalize(value, { now = Date.now(), keepDays = DEFAULT_KEEP_DAYS } = {}) {
    const daysToKeep = Math.max(DEFAULT_CHART_DAYS, Math.min(366, Number.parseInt(keepDays, 10) || DEFAULT_KEEP_DAYS));
    const today = dayKey(now);
    const cutoff = dayKey(shiftLocalDays(now, -(daysToKeep - 1)));
    const source = value?.days && typeof value.days === "object" ? value.days : {};
    const days = {};

    Object.entries(source).forEach(([key, valueCount]) => {
      const count = safeCount(valueCount);
      if (!isValidDayKey(key) || key < cutoff || key > today || !count) return;
      days[key] = count;
    });

    return { days };
  }

  function add(value, count, { now = Date.now(), keepDays = DEFAULT_KEEP_DAYS } = {}) {
    const history = normalize(value, { now, keepDays });
    const increment = safeCount(count);
    if (!increment) return history;

    const key = dayKey(now);
    history.days[key] = Math.min(MAX_DAILY_COUNT, (history.days[key] || 0) + increment);
    return history;
  }

  function recent(value, { now = Date.now(), days = DEFAULT_CHART_DAYS } = {}) {
    const range = Math.max(1, Math.min(DEFAULT_KEEP_DAYS, Number.parseInt(days, 10) || DEFAULT_CHART_DAYS));
    const history = normalize(value, { now, keepDays: Math.max(DEFAULT_KEEP_DAYS, range) });
    const today = dayKey(now);
    const entries = [];

    for (let offset = range - 1; offset >= 0; offset -= 1) {
      const date = shiftLocalDays(now, -offset);
      const key = dayKey(date);
      entries.push({ date: key, total: history.days[key] || 0, isToday: key === today });
    }

    return entries;
  }

  // Keep the larger archive out of the live popup broadcasts. Seed only once
  // from dated records, never from the undated lifetime total.
  function archive(value, legacy, increment = 0, now = Date.now()) {
    const today = dayKey(now);
    const firstYear = String(Number(today.slice(0, 4)) - 1);
    const seeded = value?.version === 1;
    const { days } = normalize(seeded ? value : legacy, { now, keepDays: 366 });
    const months = {};
    const peaks = {};
    const started = seeded && isValidDayKey(value.started) && value.started <= today
      ? value.started : Object.keys(days).sort()[0] || today;
    function record(date, count) {
      const month = date.slice(0, 7);
      const year = date.slice(0, 4);
      months[month] = Math.min(MAX_DAILY_COUNT, (months[month] || 0) + count);
      if (days[date] > (peaks[year]?.total || 0)) peaks[year] = { date, total: days[date] };
    }
    if (seeded) {
      for (const [month, count] of Object.entries(value.months || {})) {
        if (isValidDayKey(month + "-01") && month >= firstYear && month <= today.slice(0, 7))
          months[month] = safeCount(count);
      }
      for (const [year, peak] of Object.entries(value.peaks || {})) {
        if (isValidDayKey(peak?.date) && peak.date.startsWith(year + "-") &&
            year >= firstYear && peak.date <= today && safeCount(peak.total))
          peaks[year] = { date: peak.date, total: safeCount(peak.total) };
      }
    } else {
      for (const [date, count] of Object.entries(days)) record(date, count);
    }
    const count = safeCount(increment);
    if (count) {
      days[today] = Math.min(MAX_DAILY_COUNT, (days[today] || 0) + count);
      record(today, count);
    }
    return { version: 1, started, days, months, peaks };
  }

  function annual(value, year) {
    const months = Array.from({length: 12}, (_, i) =>
      value.months[year + "-" + String(i + 1).padStart(2, "0")] || 0);
    return { months, total: months.reduce((sum, n) => sum + n, 0), peak: value.peaks[year] };
  }

  globalThis.DCBBlockStatsHistory = Object.freeze({
    labels: Object.freeze({
      comments: "댓글",
      imageComments: "이미지 댓글",
      dccon: "디시콘",
      textcon: "텍스트콘",
      users: "이용자",
      anonymous: "비회원",
      keywords: "키워드",
      conditional: "조건부 차단",
      images: "이미지",
      lowActivity: "활동량 기반 회원 차단",
      ads: "댓글돌이",
      notices: "운영자 글",
      automated: "게임메카",
      pageElements: "페이지 요소",
      other: "기타"
    }),
    DEFAULT_CHART_DAYS,
    DEFAULT_KEEP_DAYS,
    dayKey,
    archive,
    annual,
    normalize,
    add,
    recent
  });
})();
