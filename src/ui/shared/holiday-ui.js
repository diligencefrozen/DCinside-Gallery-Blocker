(() => {
  "use strict";
  const el = id => document.getElementById(id);
  const popup = !!el("holidayLink");
  const history = DCBBlockStatsHistory;
  const motion = DCBHolidayMotion;
  const scene = DCBHolidayScene;
  const calendar = DCBHolidays;
  const defaults = Object.fromEntries(Object.entries(DCBSettingsSchema.defaults)
    .filter(([key]) => key === "settingsMotion" || key.startsWith("holiday")));
  const settings = {...defaults};
  const count = n => n.toLocaleString("ko-KR");
  const period = el("holidayPeriod");
  const banner = el("holidayBanner");
  const replay = el("holidayReplay");
  const localKeys = ["dcbBlockStatsArchive","dcbBlockStatsHistory","dcbSnowPausedOn"];
  let archive, event, timer, day, autoKey, previousYear, yearList, snowPausedOn;

  function report(now) {
    const year = now.getFullYear();
    const years = new Set([year,year-1]);
    for (const month of Object.keys(archive.months)) {
      const y = Number(month.slice(0,4));
      if (y <= year) years.add(y);
    }
    const sorted = [...years].sort((a,b)=>b-a);
    if (yearList !== sorted.join()) {
      const selected = period.value;
      yearList = sorted.join();
      period.replaceChildren(...sorted.map(y=>new Option(y+"년 결산",y)),
        new Option("최근 7일","week"), new Option("최근 1년","rolling"));
      if (previousYear === year && [...period.options].some(o=>o.value===selected)) period.value=selected;
      else if (now.getMonth()===0 && now.getDate()<=7) period.value=String(year-1);
      previousYear = year;
    }
    const key = period.value;
    let total, peak, values, start, end;
    if (key === "week" || key === "rolling") {
      const first = key==="week" ? new Date(year,now.getMonth(),now.getDate()-6) :
        new Date(year-1,now.getMonth(),now.getDate());
      // February 29 already normalizes to March 1 in a non-leap year.
      if (key==="rolling" && first.getMonth()===now.getMonth()) first.setDate(first.getDate()+1);
      start = history.dayKey(first);
      end = history.dayKey(now);
      const bins = new Map();
      total = 0;
      for (const d=first; d<=now; d.setDate(d.getDate()+1)) {
        const date = history.dayKey(d);
        const label = key==="week" ? d.getDate()+"일" :
          (d.getMonth()===now.getMonth() && d.getFullYear()!==year ? date.slice(2,4)+"년 " : "")+(d.getMonth()+1)+"월";
        const id = key==="week" ? date : date.slice(0,7);
        const n = archive.days[date] || 0;
        if (!bins.has(id)) bins.set(id,{label,n:0,until:date});
        const bin = bins.get(id);
        bin.n += n;
        bin.until = date;
        total += n;
        if (n>(peak?.total||0)) peak = {date,total:n};
      }
      values = [...bins.values()];
    } else {
      const annual = history.annual(archive,key);
      total = annual.total;
      peak = annual.peak;
      start = key+"-01-01";
      end = Number(key)===year ? day : key+"-12-31";
      values = annual.months.map((n,i)=>({n,label:i+1+"월",until:history.dayKey(new Date(Number(key),i+1,0))}));
    }
    const first = archive.started > start ? archive.started : start;
    el("holidayTotal").textContent = count(total)+"개 차단";
    el("holidayRange").textContent = first>end ? "이 기간에 남아 있는 기록이 없습니다." :
      first+" ~ "+end+(first>start ? " · 보관된 기록부터 집계" : "");
    const max = Math.max(1,...values.map(v=>v.n));
    const chart = el("holidayChart");
    chart.replaceChildren(...values.map(({n,label,until})=>{
      const col = document.createElement("div");
      const bar = document.createElement("i");
      const value = document.createElement("span");
      const missing = until<first || until.slice(0,7)>end.slice(0,7);
      value.textContent = missing ? "–" : count(n);
      bar.style.height = Math.round(n/max*62)+"px";
      col.classList.toggle("peak",n===max);
      col.append(value,bar,label);
      return col;
    }));
    el("holidayPeak").textContent = peak ? "가장 많이 차단한 날　"+peak.date+" · "+count(peak.total)+"개" : "";
  }

  function agenda(now) {
    if (!el("holidayAgenda").open) return;
    const rows = calendar.upcoming(now,settings,30).map(({date,events})=>{
      const row = document.createElement("div");
      const time = document.createElement("time");
      time.dateTime = history.dayKey(date);
      time.textContent = (date.getMonth()+1)+"월 "+date.getDate()+"일";
      const list = document.createElement("div");
      for (const e of events) {
        const item = document.createElement("div");
        const countries = e.countries.map(code=>calendar.regions.of(code));
        item.textContent = e.name+" · "+countries.join(", ");
        list.append(item);
      }
      row.append(time,list);
      return row;
    });
    el("holidayDates").replaceChildren(...(rows.length ? rows : ["선택한 지역에 예정된 기념일이 없습니다."]));
  }

  function christmasSnow() {
    return popup && event?.effect==="snow" && event.offset===0;
  }
  function syncSnow() {
    const paused=snowPausedOn===day;
    replay.textContent=paused ? "눈 다시 켜기" : "눈 멈추기";
    if (scene.open) return;
    if (paused) motion.stop();
    else motion.play("snow",settings,{continuous:true});
  }

  function resumeSnow() {
    if (christmasSnow() && motion.allowed(settings)) syncSnow();
  }

  // Both windows share one claim. A prior version's effect-only replay isn't a greeting.
  function autoplay() {
    if (document.hidden || !event || event.offset || !event.effect || !motion.allowed(settings)) return;
    if (christmasSnow()) syncSnow();
    if (scene.open || (christmasSnow() && snowPausedOn===day)) return;
    const active = event;
    const id = "scene:"+active.key;
    if (autoKey===id) return;
    autoKey=id;
    const eligible = () => !document.hidden && active.key===event?.key && motion.allowed(settings)
      && !document.querySelector("dialog[open]") && !(christmasSnow() && snowPausedOn===day);
    async function claim() {
      const {dcbHolidaySeen:seen={}} = await chrome.storage.local.get("dcbHolidaySeen");
      if (seen[id]) return;
      if (!eligible()) {
        autoKey=null;
        return;
      }
      const recent = Object.fromEntries(Object.entries(seen).filter(([,date])=>date>=day.slice(0,4)));
      recent[id] = day;
      await chrome.storage.local.set({dcbHolidaySeen:recent});
      if (eligible()) scene.show(active.name,active.date.getFullYear(),settings,resumeSnow);
    }
    const task = navigator.locks ? navigator.locks.request("dcb-holiday-autoplay",claim) : claim();
    task.catch(()=>{autoKey=null;});
  }
  function tick() {
    clearTimeout(timer);
    if (document.hidden || !archive) return;
    const now = new Date();
    if (day!==history.dayKey(now)) return refresh(now);
    if (event) {
      const title = calendar.countdown(event,now);
      el("holidayTitle").textContent=title;
      if (!popup) el("holidayAlert").textContent=title+(event.effect ? " · 결산 보기 ›" : "");
    }
    const midnight = new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
    const remaining = event?.offset ? event.date-now : Infinity;
    const delay = remaining<=86400000 ? 1000-now.getMilliseconds() : remaining-86400000;
    timer = setTimeout(tick, Math.max(50,Math.min(midnight-now,delay)+10));
  }
  function summary(now) {
    if (!popup) report(now);
    if (!event?.effect) return;
    const year = now.getFullYear() - (now.getMonth()===0 && now.getDate()<=7 ? 1 : 0);
    const {total} = history.annual(archive,year);
    const annual = year+"년 "+count(total)+"개 차단";
    el("holidaySummary").textContent = popup ? annual+" · 결산 보기 ›" :
      event.date.toLocaleDateString("ko-KR",{month:"long",day:"numeric"})+" · "+annual;
  }
  function refresh(now = new Date()) {
    const previousDay=day;
    if (christmasSnow() && !scene.open) motion.stop();
    day=history.dayKey(now);
    event=calendar.current(now,settings);
    banner.hidden=!event;
    banner.classList.toggle("holiday-quiet",!event?.effect);
    el("holidaySummary").hidden=!event?.effect;
    const other = event?.today.find(e=>!e.effect && !e.name.startsWith(event.name));
    const note = el("holidayToday");
    note.hidden=!event?.offset || !other || /전야|이브|섣달그믐/.test(other.name);
    note.textContent=note.hidden ? "" : popup ? "오늘 · "+other.label : other.greeting;
    const enabled=motion.allowed(settings);
    if (!enabled || !event?.effect || previousDay!==day) scene.close();
    if (!enabled || !settings.holidayEnabled) motion.stop();
    replay.hidden=!enabled || !event?.effect;
    if (!replay.hidden) replay.textContent=motion.labels[event.effect]+(event.offset ? " 미리보기" : " 다시 보기");
    if (!popup) {
      el("holidayAlert").hidden=!event;
      el("holidayAlert").classList.toggle("holiday-quiet",!event?.effect);
      el("holidayPreview").disabled=!enabled;
      el("holidayScenePreview").disabled=!enabled;
      agenda(now);
    }
    summary(now);
    tick();
    autoplay();
  }
  async function init() {
    const [conf,data]=await Promise.all([chrome.storage.sync.get(defaults),chrome.storage.local.get(localKeys)]);
    Object.assign(settings,conf);
    archive=history.archive(data.dcbBlockStatsArchive,data.dcbBlockStatsHistory);
    snowPausedOn=data.dcbSnowPausedOn;
    replay.addEventListener("click",()=>{
      if (!christmasSnow()) return motion.play(event?.effect,settings);
      snowPausedOn=snowPausedOn===day ? null : day;
      syncSnow();
      chrome.storage.local.set({dcbSnowPausedOn:snowPausedOn}).catch(()=>{
        // Still honor the choice for the lifetime of this popup.
      });
    });
    if (!popup) {
      period.addEventListener("change",()=>{
        report(new Date());
        if (motion.allowed(settings)) {
          for (const bar of el("holidayChart").querySelectorAll("i"))
            bar.animate([{transform:"scaleY(0)"},{}],{duration:360,easing:"ease-out"});
        }
      });
      const selectedHoliday=()=>el("holidayDemo").selectedOptions[0].dataset.name;
      el("holidayPreview").addEventListener("click",()=>motion.play(calendar.specials[selectedHoliday()][1],settings));
      el("holidayScenePreview").addEventListener("click",()=>{
        const now=new Date();
        const year=now.getFullYear()+(selectedHoliday()==="새해" && now.getMonth()===11 ? 1 : 0);
        scene.show(selectedHoliday(),year,settings);
      });
      el("holidayAgenda").addEventListener("toggle",()=>agenda(new Date()));
    }
    chrome.storage.onChanged.addListener((changes,area)=>{
      if (area==="local" && changes.dcbSnowPausedOn && snowPausedOn!==changes.dcbSnowPausedOn.newValue) {
        snowPausedOn=changes.dcbSnowPausedOn.newValue;
        if (christmasSnow()) syncSnow();
      }
      if (area==="sync") {
        const keys=Object.keys(defaults).filter(k=>changes[k]);
        if (!keys.length) return;
        for (const k of keys) settings[k]=changes[k].newValue ?? defaults[k];
        refresh();
      } else if (area==="local" && changes.dcbBlockStatsArchive) {
        archive=history.archive(changes.dcbBlockStatsArchive.newValue,changes.dcbBlockStatsHistory?.newValue);
        summary(new Date());
      }
    });
    motion.reduced.addEventListener("change",()=>refresh());
    document.addEventListener("visibilitychange",()=>{
      if (document.hidden) clearTimeout(timer);
      else refresh();
    });
    refresh();
  }
  init().catch(error=>console.warn("기념일 화면을 열지 못했습니다.",error));
})();
