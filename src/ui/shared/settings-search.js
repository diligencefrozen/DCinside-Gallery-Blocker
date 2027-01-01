(() => {
  const root = document.querySelector('.settings-search');
  if (!root) return;
  const popup = root.hasAttribute('data-open-options');
  // Index labels only. Never scan editable text, saved rules or memo lists.
  const entries = [
    ['discover','새 기능 둘러보기','빠른 설정 신규 기능 모음'],
    ['ruleName','차단 규칙 만들기','조건부 차단 조합 예외 테스트'],
    ['imageQuality','이미지 변환 품질','WebP 사진 압축'],
    ['savePreferences','상세 설정까지 저장','스냅샷 백업 복원'],
    ['searchCache','검색 페이지 임시 저장','같은 탭에서 다시 여는 검색 결과를 최대 5페이지, 1분간 재사용합니다.'],
    ['automaticSearch','스크롤로 검색 결과 더 읽기','자동 새로고침·부분 이동·이어 붙이기를 켜면 목록 끝에서 다음 페이지를 불러옵니다.'],
    ['appendSearch','검색 결과 이어 붙이기','부분 페이지'],
    ['writeGuard','작성 중 이탈 확인','글쓰기 및 업로드 준비'],
    ['draftFormat','임시 글 기본 서식 복원','게시글 임시 저장을 켜면 글자 강조·목록·문단도 보관합니다. 파일·링크 주소·스타일은 제외합니다.'],
    ['writeDrafts','게시글 임시 저장','글쓰기 자동 저장 초안 임시저장 업로드 준비'],
    ['writeCount','글자 수 표시','글쓰기 및 업로드 준비'],
    ['writeTemplate','글 양식 및 문구 사용','글쓰기 및 업로드 준비 템플릿'],
    ['writeImages','이미지 WebP 변환 도구','글쓰기 및 업로드 준비'],
    ['imageRandom','변환 파일명 무작위 변경','글쓰기 및 업로드 준비'],
    ['libraryQuery','북마크와 열람 기록 검색','분류 로컬'],
    ['favoriteChoice','즐겨찾는 설정','빠른 토글'],
    ['saveSnapshot','설정 스냅샷','복원'],
    ['showPerformance','성능 진단','로컬 저장소'],
    ['screenImages','본문·댓글 이미지 숨기기','화면 및 갤러리 프로필'],
    ['screenVideos','본문·댓글 동영상 숨기기','화면 및 갤러리 프로필'],
    ['screenFocus','집중 모드','화면 및 갤러리 프로필'],
    ['screenText','텍스트 전용 모드','화면 및 갤러리 프로필'],
    ['screenStealth','스텔스 모드','화면 및 갤러리 프로필'],
    ['profileId','갤러리별 설정 프로필','프리셋 주딱 파딱'],
    ['labControls','실험실','실험 기능 관리'],
    ['galleryProfiles','갤러리별 화면 설정 사용','화면 및 갤러리 프로필'],
    ['fontSizes','제목·본문·댓글 크기','화면 및 갤러리 프로필'],
    ['badgeColor','아이디 배지 색상','화면 및 갤러리 프로필'],
    ['memoColor','메모 배지 색상','예시 #6085ed'],
    ['providerColor','통신사 배지 색상','예시 #6085ed'],
    ['badgeOrder','사용자 배지 순서','아이디,통신사,메모를 원하는 순서로 입력하세요. 비우면 기본 순서를 사용합니다.'],
    ['badgeFirst','도구 맨 앞에 아이디 배지 표시','화면 및 갤러리 프로필'],
    ['boardSearch','불러온 목록에서 검색','목록 검색과 갤러리 관리 제목 닉네임 IP UID 정렬'],
    ['boardBookmarks','분류별 북마크','목록 검색과 갤러리 관리'],
    ['similarImages','유사 이미지 차단','Alt+클릭으로 등록합니다. 이 갤러리에서 브라우저가 픽셀을 읽을 수 있는 이미지끼리 자동으로 비교합니다.'],
    ['dcconInfo','디시콘 정보 표시','디시콘을 Alt+클릭하면 확인할 수 있는 패키지 번호와 출처를 표시합니다.'],
    ['gifControl','GIF 재생 제어','이미지나 동영상을 Alt+클릭해 정지합니다. 정지 화면은 클릭하면 다시 재생됩니다.'],
    ['mediaTools','이미지 모아 보기와 출처 확인','목록 검색과 갤러리 관리'],
    ['managerLog','주딱·파딱 확인 기록','기기에 최근 50건의 확인 시각·종류·개수만 저장합니다. 실제 처리 결과는 사이트에서 확인하세요.'],
    ['managerReasons','주딱 파딱을 위한 사유 양식','여러 사유는 |로 구분하고 기간은 도배@6시간처럼 붙이세요. 개인정보는 입력하지 마세요.'],
    ['managerTools','주딱 파딱을 위한 도구','목록 검색과 갤러리 관리'],
    ['monitorScopes','모니터링할 갤러리','예시 /갤ID, /mini/갤ID, /mgallery/갤ID, /person/갤ID (최대 10개)'],
    ['backgroundMonitor','백그라운드 모니터링','탭을 닫아도 등록한 공개 목록을 1분에 하나씩 조회합니다. 끄면 집계가 삭제됩니다.'],
    ['historyDays','활동량과 차단 통계','일별 유형별 그래프'],
    ['galleryMonitor','열어 둔 갤러리 활동량 모니터링','로컬 기록 및 모니터링'],
    ['settingsHistory','설정 변경 이력 기록','로컬 기록 및 모니터링'],
    ['conditionalEnabled','조건부 규칙 적용','조건부 차단 규칙'],
    ['conditionalPeek','흐림·경고 위에 마우스를 올려 잠시 보기','조건부 차단 규칙'],
    ['previewEnabled','미리보기 켜기','페이지 미리보기 우클릭 댓글'],
    ['previewHistory','주소창·뒤로 가기 연동','게시글 탐색 및 댓글'],
    ['previewLeft','제목 좌클릭으로 미리보기','게시글 탐색 및 댓글'],
    ['previewRow','행의 빈 곳을 눌러 열기','게시글 탐색 및 댓글'],
    ['previewNoMedia','미리보기 본문의 미디어 숨기기','게시글 탐색 및 댓글'],
    ['previewWide','넓은 미리보기','게시글 탐색 및 댓글'],
    ['previewRemember','탭 안에서 글별 스크롤 위치 기억','게시글 탐색 및 댓글'],
    ['previewSplit','분할 화면과 무작위 탐색','분할 미리보기 목록과 본문 나란히 게시글 탐색 및 댓글'],
    ['previewPrefetch','다음 글 본문 미리 읽기','글 끝에 가까워지면 다음 글 1개를 라이트 요청 제한 안에서 읽습니다.'],
    ['previewContinuous','연속 읽기','글 끝에서 잠시 멈춘 뒤 아래로 한 번 더 스크롤하면 다음 글을 엽니다.'],
    ['previewTabs','최근 글 탭 표시','게시글 탐색 및 댓글'],
    ['commentTools','댓글 검색·필터와 긴 댓글 접기','미리보기 글쓴이 이미지 디시콘 스레드 답글 접기 읽지 않은 새 댓글 게시글 탐색 및 댓글'],
    ['commentAuto','댓글 자동 갱신','게시글 탐색 및 댓글'],
    ['refreshDeltas','댓글·추천 증가와 급상승 표시','목록 변경 및 알림'],
    ['refreshRate','최근 분당 새 글 수','목록 변경 및 알림'],
    ['refreshKeywords','관심 키워드 알림','목록 변경 및 알림'],
    ['boardKeys','목록·미리보기 단축키','게시판 단축키'],
    ['managerKey','주딱 파딱을 위한 도구 열기','Alt + Shift와 함께 쓸 영문 소문자 하나를 입력하세요. T·B·R·L·C는 빠른 이동 키입니다. 빈칸이면 꺼집니다.'],
    ['boardKeyMap','다음·이전·갱신·정지·미디어 키','게시판 단축키'],
    ['settingsMotion','설정 화면 모션','애니메이션 전환 효과'],
    ['holidayEnabled','공휴일 알리미','카운트다운 명절 새해 설날 3·1절 삼일절 어린이날 광복절 추석 한글날 할로윈 크리스마스 한국 일본 서구권'],
    ['holidayMotion','기념일 모션','새해 폭죽 눈 애니메이션'],
    ['holidayPeriod','차단 결산','연말 연간 월별 일별 통계 1년'],
    ['previewLiteEnabled','미리보기 라이트','호버 마우스 600ms 0.6초 이번만 보기'],
    ['previewLiteDelayNum','라이트 대기 시간','미리보기 마우스오버 마우스 호버 지연 시간 초 즉시 500초'],
    ['previewRelativeTime','댓글 상대 시간','몇 분 전 작성 시각'],
    ['autoRefreshNewPosts','새 글 수와 읽은 글 구분선','탭 제목 새로고침'],
    ['previewCommentBadges','글쓴이와 새 댓글 표시','작성자 미리보기 배지'],
    ['repeatCommentsEnabled','반복 댓글 접기','도배 중복'],
    ['repeatCommentsCount','반복 댓글 기준','최소 글자 수 길이 도배 중복'],
    ['userBlockReplyMode','차단된 댓글의 답글 표시','대댓글'],
    ['settingsKeywords','키워드 차단','금칙어 제목 본문 댓글'],
    ['optionKeywordInput','차단 키워드 추가','차단 단어 등록'],
    ['settingsKeywordsHide','키워드 숨기기','금칙어 제목 본문 댓글'],
    ['userBlockEnabled','사용자 차단','아이디 닉네임 uid ip 차단 해제'],
    ['galleryBlockEnabled','갤러리 접근 차단','갤 차단'],
    ['dcbestFilterEnabled','실베 필터','실시간 베스트 원출처'],
    ['autoRefreshEnabled','자동 새로고침','갱신 시간 주기 간격'],
    ['autoRefreshPartialPaging','페이지를 넘길 때 목록만 바꾸기','부분 페이지 이동 자동 새로고침'],
    ['autoRefreshAdaptive','새 글이 없으면 간격 자동 조절','적응형 자동 새로고침'],
    ['autoRefreshPauseOnInteraction','목록 확인·검색 중 잠시 멈추기','마우스 일시정지 자동 새로고침'],
    ['settingsFonts','글꼴과 글자 크기','폰트 확대 배율'],
    ['optionDcDarkMode','다크모드','야간 테마 어두운 화면'],
    ['contentCenteringEnabled','게시판 확장 모드','너비 폭 중앙 정렬 사이드바'],
    ['compactListEnabled','컴팩트 목록','좁게 압축'],
    ['optionReadPostsHighlightEnabled','읽은 글 표시','읽음'],
    ['dcbQuickMenuSettings','퀵 메뉴','바로가기 스크롤'],
    ['toggleUidBadge','아이디 표시','uid 배지'],
    ['showMemberIpInfo','아이피 정보 표시','ip'],
    ['hideAnonymousEnabled','비회원 숨기기','유동 익명'],
    ['hideForeignIpEnabled','해외 IP 숨기기','외국 아이피'],
    ['settingsLowActivity','활동이 적은 회원 차단','활동량 기반 회원 차단 활동량이 적은 회원 차단 저활동 글 수 댓글 수 글댓비 비율 허용 오차 최소 활동량 AND OR 모두 충족 하나라도 충족 확인 중 잠시 숨기기'],
    ['dcbShowWriterActivity','작성자 활동량 표시','글 수 댓글 수'],
    ['hideComment','댓글 숨기기'],
    ['hideImgComment','이미지 댓글 숨기기','사진'],
    ['hideDccon','디시콘 숨기기','스티커'],
    ['hideTextCon','텍스트콘 숨기기','글자콘'],
    ['dcconBlockManager','디시콘 개별·패키지 차단','스티커 묶음'],
    ['settingsImages','이미지 차단','사진'],
    ['noticeBlockEnabled','운영자 광고·설문 숨기기','공지'],
    ['gamemecaBlockEnabled','게임메카 숨기기'],
    ['doryBlockEnabled','댓글돌이 광고 숨기기'],
    ['settingsAreas','메인 페이지 영역 숨기기','화면 정리 메인 뉴스 실시간 베스트 신설 갤러리 인기 투표'],
    ['settingsGalleryAreas','갤러리 영역 숨기기','화면 정리 최근 방문 오른쪽 사이드바 갤러리 이미지 개념글'],
    ['settingsSearchAreas','검색 영역 숨기기','화면 정리 뉴스 검색 결과 다음 추천'],
    ['settingsNotes','이용자 메모 관리','기록'],
    ['settingsDcRecords','디시 차단·메모 기록 가져오기','불러오기'],
    ['scopedManager','갤러리별 차단 관리','갤별 차단 단어 닉네임 회원 ID IP'],
    ['settingsBackup','설정 백업과 복원','가져오기 내보내기 복구'],
    ['copyDiagnostics','진단 정보 복사','오류 문의 버그']
  ];
  const input = document.createElement('input');
  input.type = 'search';
  input.autocomplete = 'off';
  input.placeholder = popup ? '설정 검색' : '설정 검색   예) 분할 미리보기, 키워드 알림';
  input.setAttribute('aria-label', '설정 검색');
  const results = document.createElement('div');
  const status = document.createElement('span');
  status.setAttribute('role','status');
  root.append(input, status, results);

  if (!popup) {
    document.getElementById('discover')?.addEventListener('click', event => {
      const button = event.target.closest('[data-jump]');
      if (button) choose(button.dataset.jump);
    });
  }
  function focusSetting(id) {
    if (id === 'discover') DCBFeatureDiscovery.expand(true);
    const target = document.getElementById(id);
    if (!target) return;
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') parent.open = true;
    }
    const row = target.closest('.setting-row,.row,.theme-setting-row') || target;
    const focus = !target.disabled ? target : id==='optionKeywordInput' ? document.getElementById('enableKeywordHere') : row;
    if (focus.tabIndex < 0) focus.tabIndex = -1;
    focus.focus({preventScroll:true});
    const large = row.matches('section,.card') || row.getBoundingClientRect().height > innerHeight * .8;
    row.scrollIntoView({block:large ? 'start' : 'center'});
  }
  function choose(id) {
    if (popup) {
      chrome.tabs.create({url:chrome.runtime.getURL('src/ui/options/options.html#find-'+id)});
    } else {
      input.value = '';
      render();
      focusSetting(id);
    }
  }
  globalThis.DCBSettingsSearch = { choose };
  function render() {
    results.replaceChildren();
    status.textContent = '';
    const query = input.value.toLowerCase().trim();
    if (!query) return;
    const terms = query.split(/\s+/);
    const compact = terms.join('');
    const matches = [];
    for (const [id,label,aliases=''] of entries) {
      const title = label.toLowerCase().replace(/\s/g,'');
      const text = title + aliases.toLowerCase().replace(/\s/g,'');
      if (!terms.every(term=>text.includes(term))) continue;
      const rank = title === compact ? 0 : title.startsWith(compact) ? 1 :
        terms.every(term=>title.includes(term)) ? 2 : 3;
      matches.push({id,label,rank});
    }
    for (const {id,label} of matches.sort((a,b)=>a.rank-b.rank)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click',()=>choose(id));
      results.append(button);
    }
    status.textContent = results.childElementCount ? results.childElementCount+'개 설정' : '일치하는 설정이 없습니다.';
  }
  if (!popup) {
    document.addEventListener('keydown', event => {
      if (event.key !== '/' || event.isComposing || event.defaultPrevented ||
          event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
          event.target.isContentEditable || event.target.closest('input,select,textarea,dialog')) return;
      event.preventDefault();
      input.focus();
    });
  }
  input.addEventListener('input',render);
  root.addEventListener('keydown',event=>{
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && input.value) {
      event.preventDefault();
      input.value = '';
      render();
      input.focus();
    } else if (event.target === input && event.key === 'Enter') {
      event.preventDefault();
      results.firstElementChild?.click();
    } else if (event.key === 'ArrowDown' && results.firstElementChild) {
      event.preventDefault();
      const next = event.target === input ? results.firstElementChild : event.target.nextElementSibling;
      next?.focus();
    } else if (event.key === 'ArrowUp' && results.contains(event.target)) {
      event.preventDefault();
      (event.target.previousElementSibling || input).focus();
    }
  });
  if (!popup && location.hash.startsWith('#find-')) {
    const id = location.hash.slice(6);
    if (entries.some(entry=>entry[0]===id)) window.addEventListener('load',()=>focusSetting(id),{once:true});
  }
})();
