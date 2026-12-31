"""Regenerate the bundled calendar with Python 3.10+ and holidays==0.111."""
from collections import defaultdict
from pathlib import Path
import json

import holidays

COUNTRIES = "KR JP US CA GB AU NZ AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE CH IS LI NO MC SM VA AD".split()
YEARS = range(2026, 2037)
# Localize names at build time so the popup only needs today's entries.
LABELS = """ANZAC Day|앤잭 데이
All Saints' Day|모든 성인 대축일
All Souls' Day|위령의 날
Anniversary of the Arengo|아렌고 기념일
Anniversary of the Election of the Holy Father|교황 선출 기념일
Anniversary of the Fall of Fascism and Freedom Day|파시즘 종식과 자유의 날
Anniversary of the Foundation of Vatican City|바티칸 건국일
Anniversary of the Liberation of the Republic and Feast of Saint Agatha|공화국 해방과 성 아가타 축일
Anti-Fascist Struggle Day|반파시즘 투쟁의 날
Armistice Day|정전 기념일
Ascension Day|주님 승천 대축일
Assumption Day|성모 승천 대축일
Assumption Of Mary Day|성모 승천 대축일
Assumption of Mary Day|성모 승천 대축일
August Bank Holiday|8월 공휴일
Australia Day|호주의 날
Autumnal Equinox Day|추분의 날
Boxing Day|박싱 데이
Buddha's Birthday|부처님오신날
Canada Day|캐나다의 날
Candlemas|주님 봉헌 축일
Carnival|카니발
Children's Day|어린이날
Christmas Day|크리스마스
Christmas Eve|크리스마스이브
Chuseok|추석
Columbus Day|콜럼버스의 날
Coming of Age Day|성인의 날
Commemoration of the Dead|추모의 날
Commerce Day|상업의 날
Constitution Day|헌법 기념일
Constitutional Assembly Convocation Day|제헌의회 소집 기념일
Corpus Christi|성체 성혈 대축일
Corpus Domini|성체 성혈 대축일
Culture Day|문화의 날
Cyprus Independence Day|독립기념일
Cyprus National Day|국경일
Day After Assumption of Mary|성모 승천 연휴
Day After Christmas|크리스마스 연휴
Day Before Assumption of Mary|성모 승천 연휴
Day after New Year's Day|새해 연휴
Day of Dew and Saint John|이슬과 성 요한의 날
Day of Our Lady of the Seven Sorrows|고통의 성모 기념일
Day of Portugal, Camões, and the Portuguese Communities|포르투갈의 날
Day of Remembrance for the Dead|추모의 날
Day of Restoration of Independence of Lithuania|독립 회복 기념일
Day of Restoration of the State of Lithuania|국가 재건의 날
Day of Slavonic Alphabet, Bulgarian Enlightenment and Culture|슬라브 문자와 문화의 날
Day of Uprising Against Occupation|점령 반대 봉기의 날
Day of Victory over Fascism|반파시즘 승전일
Day of the Establishment of the Slovak Republic|공화국 수립일
Dormition of the Mother of God|성모 안식 축일
Easter|부활절
Easter Monday|부활절 월요일
Easter Sunday|부활절
Easter Tuesday|부활절 화요일
Emperor's Birthday|천황탄생일
Epiphany|주현절
Epiphany (Three Kings' Day and Orthodox Christmas)|주현절과 정교회 성탄절
Europe Day|유럽의 날
Father's Day|아버지의 날
Feast of Saint Joseph|성 요셉 축일
Feast of Saint Paul's Shipwreck|성 바오로 난파 기념일
Feast of Saint Peter and Saint Paul|성 베드로와 성 바오로 대축일
Feast of the Assumption|성모 승천 대축일
Feast of the Immaculate Conception|원죄 없이 잉태되신 성모 대축일
First Day of Summer|여름의 첫날
Foundation Day|건국기념의 날
Freedom Day|자유의 날
German Unity Day|독일 통일의 날
Glorifying Mother of God|성모 찬미 축일
Good Friday|성금요일
Greek Independence Day|그리스 독립기념일
Green Monday|녹색 월요일
Greenery Day|녹색의 날
Hangul Day|한글날
Holy Saturday|성토요일
Immaculate Conception|원죄 없이 잉태되신 성모 대축일
Independence Day|독립기념일
Independence Movement Day|삼일절
Independence Restoration Day|독립 회복 기념일
Independence and Unity Day|독립과 통합의 날
Independent Czech State Restoration Day|체코 국가 재건의 날
Independent Czechoslovak State Day|체코슬로바키아 독립기념일
International Workers' Day|노동절
Investiture of Captains Regent|집정관 취임일
Jan Hus Day|얀 후스의 날
June Bank Holiday|6월 공휴일
Juneteenth National Independence Day|노예해방 기념일
King's Birthday|국왕 탄신일
King's Day|국왕의 날
Korean New Year|설날
Labor Day|노동절
Labor Day and International Workers' Solidarity Day|노동절
Labor Thanksgiving Day|근로감사의 날
Last Day of the Year|섣달그믐
Liberation Day|해방 기념일
Local Election Day|지방선거일
Marine Day|바다의 날
Martin Luther King Jr. Day|마틴 루터 킹의 날
Matariki|마타리키
Maundy Thursday|성목요일
May Bank Holiday|5월 공휴일
May Day|메이데이
Memorial Day|전몰장병 추모일
Midsummer Day|하지 축제
Midsummer Eve|하지 전야제
Mother's Day|어머니의 날
Mountain Day|산의 날
Name Day of the Holy Father|교황 영명 축일
National Assembly Election Day|국회의원 선거일
National Day|국경일
National Day of the Third of May|5월 3일 헌법 기념일
National Foundation Day|개천절
National Holiday|국민의 휴일
National Independence Day|독립기념일
National Unity Day|국민 통합의 날
Nativity of Mary|성모 탄생 축일
New Year's Day|새해
New Year's Eve|새해 전야
Non-working day|휴일
October Bank Holiday|10월 공휴일
Ohi Day|오히의 날
Our Lady of Meritxell|메리첼 성모 축일
Pentecost|성령 강림 대축일
Pentecost Monday|성령 강림 월요일
Presidential Election Day|대통령 선거일
Prešeren's Day, the Slovenian Cultural Holiday|프레셰렌의 날
Prince's Day|공국 기념일
Reformation Day|종교개혁 기념일
Remembrance Day|추모의 날
Republic Day|공화국 기념일
Republic of Latvia Proclamation Day|공화국 선포일
Respect for the Aged Day|경로의 날
Restoration of Independence Day|독립 회복 기념일
Saint Andrew's Day|성 안드레아 축일
Saint Brigid's Day|성 브리지다 축일
Saint Devote's Day|성 데보타 축일
Saint Francis of Assisi, Patron Saint of Italy|성 프란치스코 축일
Saint George's Day, Day of the Bulgarian Army|성 게오르기 축일과 국군의 날
Saint John the Baptist|세례자 요한 축일
Saint John the Evangelist's Day|성 요한 사도 축일
Saint Joseph the Worker's Day|노동자 성 요셉 축일
Saint Joseph's Day|성 요셉 축일
Saint Marinus' Day, Anniversary of the Founding of the Republic|성 마리노 축일과 건국일
Saint Patrick's Day|성 패트릭의 날
Saint Stephen's Day|성 스테파노 축일
Saints Cyril and Methodius Day|성 키릴로와 메토디오 축일
Saints Peter and Paul's Day|성 베드로와 성 바오로 대축일
Second Day of Christmas|크리스마스 연휴
Sette Giugno|6월 7일 기념일
Showa Day|쇼와의 날
Slovak National Uprising Anniversary|국민 봉기 기념일
Solemnity of Holy Trinity|삼위일체 대축일
Solemnity of Mary, Mother of God|천주의 성모 마리아 대축일
Solemnity of Pentecost|성령 강림 대축일
Sports Day|스포츠의 날
Spring Bank Holiday|봄 공휴일
State Foundation Day|건국기념일
Statehood Day|국가 수립일
Struggle for Freedom and Democracy Day and International Students' Day|자유와 민주주의 투쟁의 날
Substitute Holiday|대체공휴일
Thanksgiving Day|추수감사절
The day preceding Chuseok|추석 전날
The day preceding Korean New Year|설날 전날
The second day of Chuseok|추석 연휴
The second day of Korean New Year|설날 연휴
Unification Day|통일 기념일
Unification of the Romanian Principalities Day|공국 통합 기념일
Vernal Equinox Day|춘분의 날
Veterans Day|재향군인의 날
Victory Day|승전 기념일
Victory and Homeland Thanksgiving Day and Croatian Veterans Day|승전과 참전용사의 날
Waitangi Day|와이탕이의 날
Washington's Birthday|워싱턴 탄생일
Worker's Day|노동절
Workers' Day|노동절"""
labels = dict(line.split("|") for line in LABELS.splitlines())
korean = {"Memorial Day": "현충일", "Constitution Day": "제헌절", "Liberation Day": "광복절"}


def localize(country, name):
    if name.startswith("Day off (substituted"):
        return "대체공휴일"
    base = name.removeprefix("Alternative holiday for ").removesuffix(" (observed)")
    title = labels[base]
    if country == "KR":
        title = korean.get(base, title)
    return title + (" 대체공휴일" if base != name else "")


calendar = defaultdict(lambda: defaultdict(list))
for code in COUNTRIES:
    dates = holidays.country_holidays(code, years=YEARS, language="en_US")
    assert dates, code
    for day in dates:
        if day.year in YEARS:
            for item in dates.get_list(day):
                calendar[day.isoformat()][localize(code, item)].append(code)

path = Path(__file__).resolve().parents[1] / "src/ui/shared/holiday-calendar.js"
with path.open("w", encoding="utf-8", newline="\n") as out:
    out.write(f"// Generated by scripts/generate-holidays.py with holidays {holidays.__version__}.\n")
    out.write("globalThis.DCBHolidayCalendar = Object.freeze({\n")
    for day, items in sorted(calendar.items()):
        entries = {name: " ".join(codes) for name, codes in items.items()}
        out.write(f'  "{day}": {json.dumps(entries, ensure_ascii=False)},\n')
    out.write("});\n")
