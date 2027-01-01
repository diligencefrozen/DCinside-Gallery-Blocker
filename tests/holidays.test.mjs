import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../src/shared/block-stats-history.js';
import '../src/ui/shared/holiday-calendar.js';
import '../src/ui/shared/holidays.js';

const history = globalThis.DCBBlockStatsHistory;
const calendar = globalThis.DCBHolidays;
const when = date=>new Date(date+'T12:00:00');
const active = (date,prefs={})=>calendar.current(when(date),{holidayEnabled:true,...prefs});

test('recurring celebrations survive year changes, overlaps and the end of the offline calendar',()=>{
  for (const year of [2028,2029,2030,2037,2040]) {
    const next=active((year-1)+'-12-31');
    assert.equal(next.offset,1);
    assert.equal(next.key,year+'-01-01');
    const days=calendar.upcoming(when(year+'-01-01'),{holidayJapan:false,holidayWest:false},365)
      .filter(d=>d.date.getFullYear()===year);
    const names=days.flatMap(d=>d.events.filter(e=>e.effect).map(e=>e.name));
    assert.deepEqual(names,['새해','설날','삼일절','어린이날','광복절','추석','한글날','할로윈','크리스마스']);
  }
  assert.equal(active('2028-10-03').name,'추석');
  assert.equal(active('2037-02-15').name,'설날');
  assert.equal(active('2037-09-24').name,'추석');
  assert.equal(active('2037-09-24',{holidayKorea:false}),null);
});

test('archive preserves dated totals, month sums and peaks over multiple calendar years',()=>{
  const old={days:{'2026-12-29':2,'2026-12-30':5,bad:3,'2031-01-01':4}};
  const now=when('2026-12-31');
  const first=history.archive(null,old,3,now);
  assert.equal(first.started,'2026-12-29');
  const second=history.archive(first,old,4,now);
  assert.equal(second.days['2026-12-31'],7);
  assert.equal(second.months['2026-12'],14);
  const jan=history.archive(second,old,2,when('2027-01-01'));
  assert.equal(history.annual(jan,2027).total,2);
  assert.equal(history.annual(jan,2026).total,14);
  const end=history.archive(jan,null,5,when('2027-12-31'));
  assert.equal(end.days['2026-12-29'],2);
  assert.equal(end.days['2026-12-31'],7);
  assert.deepEqual(history.annual(end,2026).peak,{date:'2026-12-31',total:7});
  assert.equal(history.annual(end,2027).total,7);
  const leap=history.archive(end,null,1,when('2028-02-29'));
  assert.equal(leap.months['2026-12'],14);
  assert.deepEqual(leap.peaks['2026'],{date:'2026-12-31',total:7});
  assert.equal(leap.months['2028-02'],1);
});

test('previously trimmed months and overlapping chart records survive upgrades without double counting',()=>{
  const saved = {version:1, started:'2025-01-12', days:{'2025-12-31':8},
    months:{'2025-01':30,'2025-12':22}, peaks:{2025:{date:'2025-01-15',total:19}}};
  const chart = {days:{'2025-12-31':8,'2026-02-01':3}};
  const first = history.archive(saved,chart,7,when('2032-01-01'));
  assert.equal(history.annual(first,2025).total,52);
  assert.equal(history.annual(first,2025).peak.total,19);
  assert.equal(history.annual(first,2026).total,3);
  assert.deepEqual(history.archive(first,chart,0,when('2033-04-01')),first);
  const rollback=history.archive(first,null,1,when('2031-12-31'));
  assert.equal(rollback.days['2032-01-01'],7);
  assert.equal(history.annual(rollback,2032).total,7);
  assert.equal(history.annual(rollback,2031).total,1);
  assert.equal(history.annual(history.archive(null,chart,0,when('2036-04-01')),2025).total,8);
});

test('local eve countdown wins over substitute holidays, switches at midnight',()=>{
  for(const [eve,day,name,effect] of [
    ['2027-12-31','2028-01-01','새해','fireworks'],
    ['2027-12-24','2027-12-25','크리스마스','snow'],
    ['2027-02-06','2027-02-07','설날','blossom'],
    ['2027-09-14','2027-09-15','추석','moon']
  ]) {
    assert.equal(active(eve).offset,1);
    assert.equal(calendar.countdown(active(eve),new Date(eve+'T23:59:59')),name+'까지 00:00:01');
    assert.equal(active(day).effect,effect);
    assert.equal(active(day).offset,0);
  }
  assert.equal(active('2027-02-09').name,'설날 대체공휴일');
  assert.equal(active('2027-09-16').name,'추석 연휴');
  assert.equal(active('2027-06-06').effect,'');
});

test('regions, shared holidays, country coverage and changing dates',()=>{
  assert.equal(active('2027-01-11').name,'성인의 날');
  assert.equal(active('2027-11-25').name,'추수감사절');
  assert.equal(active('2027-10-31').name,'할로윈');
  assert.equal(active('2027-05-05').today.filter(e=>e.name==='어린이날').length,1);
  assert.equal(active('2027-05-05',{holidayEnabled:false}),null);
  assert.equal(active('2027-12-25',{holidayKorea:false,holidayWest:false,holidayJapan:false}),null);
  const codes = new Set(Object.values(DCBHolidayCalendar).flatMap(day=>Object.values(day).flatMap(c=>c.split(' '))));
  assert.equal(codes.size,42);
  for(let y=2026;y<=2036;y++){
    const all=calendar.upcoming(when(y+'-01-01'),{holidayJapan:false,holidayWest:false},364);
    for(const name of ['설날','추석','부처님오신날'])assert.equal(all.filter(d=>d.events.some(e=>e.name===name)).length,1);
  }
});

test('only nine celebrations can animate or start countdowns, including when other dates overlap',()=>{
  const effects=new Set();
  for (const day of calendar.upcoming(when('2027-01-01'),{},364)) {
    for (const e of day.events) if(e.effect) effects.add(e.name);
  }
  assert.deepEqual([...effects],['새해','설날','삼일절','어린이날','광복절','추석','한글날','할로윈','크리스마스']);
  assert.equal(active('2027-05-05',{holidayKorea:false}).effect,'');
  assert.equal(active('2027-08-15').effect,'taegeuk');
  assert.equal(active('2027-03-01').effect,'taegeuk');
  assert.equal(active('2027-05-05').effect,'balloons');
  for (const [date,name] of [['02-14','발렌타인데이'],['03-14','화이트데이'],['05-08','어버이날'],
    ['05-15','스승의 날'],['11-11','빼빼로데이']]) {
    const e=active('2027-'+date);
    assert.equal(e.name,name);
    assert.equal(e.effect,'');
  }
  assert.equal(active('2027-10-03').offset,6);
  assert.equal(active('2027-10-03').today[0].name,'개천절');
  assert.equal(active('2027-10-11').effect,'');
  assert.equal(active('2027-10-24').effect,'bats');
  assert.equal(active('2027-10-09').effect,'hangul');
  assert.equal(active('2027-10-08',{holidayKorea:false,holidayWest:false}),null);
  assert.equal(active('2027-01-10',{holidayKorea:false,holidayWest:false}),null);
  assert.equal(active('2027-01-11').greeting,'오늘은 일본 성인의 날입니다.');
});
