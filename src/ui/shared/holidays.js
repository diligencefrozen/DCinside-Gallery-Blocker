(() => {
  "use strict";
  const { dayKey } = DCBBlockStatsHistory;
  const regions = new Intl.DisplayNames(["ko"], {type:"region"});
  const customs = {
    "02-14": ["발렌타인데이", "KR JP US GB"],
    "03-14": ["화이트데이", "KR JP"], "04-01": ["만우절", "US GB"],
    "05-08": ["어버이날", "KR"], "05-15": ["스승의 날", "KR"], "07-07": ["다나바타", "JP"],
    "08-13": ["오봉", "JP"], "08-14": ["오봉 연휴", "JP"],
    "08-15": ["오봉 연휴", "JP"], "08-16": ["오봉 연휴", "JP"],
    "10-31": ["할로윈", "KR JP US CA GB IE"], "11-11": ["빼빼로데이", "KR"],
    "12-24": ["크리스마스이브", "KR JP US GB"],
    "12-25": ["크리스마스", "JP"], "12-31": ["새해 전야", "KR JP US GB"]
  };
  const specials = {
    새해: ["새해 복 많이 받으세요!", "fireworks"],
    크리스마스: ["메리 크리스마스!", "snow"],
    설날: ["행복한 설날 보내세요!", "blossom"],
    삼일절: ["3·1절을 기립니다.", "taegeuk"],
    어린이날: ["즐거운 어린이날 보내세요!", "balloons"],
    광복절: ["오늘은 광복절입니다.", "taegeuk"],
    추석: ["풍성한 한가위 보내세요!", "moon"],
    한글날: ["오늘은 한글날입니다.", "hangul"],
    할로윈: ["해피 할로윈!", "bats"]
  };
  // Prefer the bundled dates, including years where a holiday overlaps another one.
  // Outside its range, keep annual celebrations independent of calendar releases.
  const annual = {"03-01":"삼일절", "05-05":"어린이날", "08-15":"광복절", "10-09":"한글날"};
  let lunar;
  function lunarHoliday(date) {
    lunar ??= new Intl.DateTimeFormat("en-US", {
      calendar:"dangi", timeZone:"Asia/Seoul", month:"numeric", day:"numeric"
    });
    if (lunar.resolvedOptions().calendar!=="dangi") return;
    // Interpret the device's civil date at noon in Korea. Leap months have a
    // distinct month part and must not generate a second celebration.
    const noon=Date.UTC(date.getFullYear(),date.getMonth(),date.getDate(),3);
    const parts=lunar.formatToParts(noon);
    const month=parts.find(p=>p.type==="month")?.value;
    const day=parts.find(p=>p.type==="day")?.value;
    if (month==="1" && day==="1") return "설날";
    if (month==="8" && day==="15") return "추석";
  }
  function entries(date, settings) {
    const key = dayKey(date);
    const md = key.slice(5);
    const names = {...DCBHolidayCalendar[key]};
    if (annual[md]) names[annual[md]] ||= "KR";
    if (!DCBHolidayCalendar[key.slice(0,4)+"-01-01"] && settings.holidayKorea!==false) {
      const holiday=lunarHoliday(date);
      if (holiday) names[holiday]="KR";
    }
    if (md === "01-01") names["새해"] ||= "KR JP US";
    if (md === "12-25") names["크리스마스"] ||= "KR US";
    const custom = customs[md];
    if (custom) names[custom[0]] = [names[custom[0]],custom[1]].filter(Boolean).join(" ");
    const events = [];
    for (const [name, codes] of Object.entries(names)) {
      const countries = [...new Set(codes.split(" "))].filter(code =>
        settings[code === "KR" ? "holidayKorea" : code === "JP" ? "holidayJapan" : "holidayWest"] !== false);
      if (!countries.length) continue;
      // Some calendars repeat New Year or Christmas across consecutive days.
      const extra = (name === "새해" && md !== "01-01") || (name === "크리스마스" && md !== "12-25");
      const korean = countries.includes("KR");
      const special = !extra && (korean || ["새해","크리스마스","할로윈"].includes(name)) && specials[name];
      const priority = special ? 0 : countries.includes("KR") ? 1 : countries.includes("JP") ? 2 :
        name === custom?.[0] ? 3 : 4;
      const country = regions.of(countries[0]);
      const label = name === "삼일절" ? "3·1절" :
        !special && countries.length === 1 && !korean ? country + " " + name : name;
      const effect = special?.[1] || "";
      const greeting = special?.[0] || "오늘은 " + label + "입니다.";
      events.push({name, label, greeting, countries, effect, priority, date, key});
    }
    return events.sort((a,b) => a.priority - b.priority);
  }
  function upcoming(now, settings, days) {
    const result = [];
    for (let i = 0; i <= days; i++) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const events = entries(date, settings);
      if (events.length) result.push({date, events, offset:i});
    }
    return result;
  }
  function current(now, settings) {
    if (!settings.holidayEnabled) return null;
    const days = upcoming(now, settings, 7);
    const today = days[0]?.offset === 0 ? days[0].events : [];
    for (const {events, offset} of days) {
      const special = events.find(e => e.effect);
      if (special) return {...special, offset, today};
    }
    return today.length ? {...today[0], offset:0, today} : null;
  }
  function countdown(event, now) {
    if (!event.offset) return event.greeting;
    const seconds = Math.max(0, Math.ceil((event.date - now) / 1000));
    if (seconds >= 86400) return event.label + " D-" + event.offset;
    const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(n => String(n).padStart(2, "0")).join(":");
    return event.label + "까지 " + time;
  }
  globalThis.DCBHolidays = { upcoming, current, countdown, regions, specials };
})();
