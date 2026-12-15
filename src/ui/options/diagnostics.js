(() => {
  'use strict';

  const button = document.getElementById('copyDiagnostics');
  const status = document.getElementById('diagnosticsStatus');
  const manual = document.getElementById('diagnosticsText');
  const features = {
    previewEnabled:'페이지 미리보기', previewLiteEnabled:'미리보기 라이트', autoRefreshEnabled:'자동 새로고침',
    userBlockEnabled:'사용자 차단', keywordBlockEnabled:'키워드 차단', keywordHideEnabled:'키워드 숨김',
    dcbestFilterEnabled:'실베 원출처 차단', hideAnonymousEnabled:'비회원 숨김', hideForeignIpEnabled:'해외 IP 숨김'
  };
  const lists = {blockedIds:'갤러리', dcbestBlockedIds:'실베 원출처', blockedKeywords:'차단 키워드', hiddenKeywords:'숨김 키워드'};

  async function buildReport(){
    // Only fixed labels, booleans and numeric counts may enter the clipboard.
    const browser = navigator.userAgent.match(/\b(Edg)\/(\d+)/) || navigator.userAgent.match(/\b(Firefox|Chrome)\/(\d+)/);
    const lines = ['DCB ' + chrome.runtime.getManifest().version,
      '브라우저  ' + (browser ? (browser[1]==='Edg'?'Edge':browser[1])+' '+browser[2] : '확인 불가')];
    try {
      const defaults = Object.fromEntries([...Object.keys(features),...Object.keys(lists)].map(key=>[key,BACKUP_DEFAULTS[key]]));
      const store = globalThis.DCBUserBlockStore;
      const [settings,local] = await Promise.all([
        chrome.storage.sync.get(defaults),
        chrome.storage.local.get(['dcbSettingsBatchV1','dcbBackgroundCounts',store.META_KEY])
      ]);
      const enabled = Object.entries(features).filter(([key])=>settings[key] === true &&
        (key !== 'previewLiteEnabled' || settings.previewEnabled === true)).map(([,label])=>label);
      lines.push('켜진 주요 기능  '+(enabled.join(', ') || '없음'));
      for(const [key,label] of Object.entries(lists)){
        const count = Array.isArray(settings[key]) ? settings[key].length+'개' : '확인 불가';
        lines.push(label+'  '+count);
      }
      const meta = local[store.META_KEY];
      const count = meta?.version===2 && Number.isSafeInteger(meta.count) && meta.count>=0
        ? meta.count : (await store.getAllTokensReadOnly()).length;
      lines.push('차단 사용자 규칙  '+count+'개');
      const stopped=local.dcbBackgroundCounts?.stopped;
      if(stopped) lines.push('오류 코드  MONITOR_STOPPED'+(/^HTTP \d{3}$/.test(stopped)?' '+stopped:''));
      const batch = local.dcbSettingsBatchV1;
      const phases = new Map([['committed','완료'],['applying','적용 중']]);
      const phase = batch?.failed===true ? '실패' : phases.get(batch?.phase) || '확인 전';
      lines.push('최근 설정 처리  '+phase);
      if(batch?.failed===true)lines.push('오류 코드  SETTINGS_BATCH_FAILED');
    } catch {
      lines.push('오류 코드  SETTINGS_READ_FAILED');
    }
    return lines.join('\n');
  }

  button.addEventListener('click',async () => {
    button.disabled=true;
    manual.hidden=true;
    manual.value='';
    try {
      const report=await buildReport();
      try {
        await navigator.clipboard.writeText(report);
        status.textContent='진단 정보를 복사했습니다.';
      } catch {
        manual.value=report;
        manual.hidden=false;
        manual.focus();
        manual.select();
        status.textContent='선택된 진단 정보를 직접 복사해 주세요.';
      }
    } finally {
      button.disabled=false;
    }
  });
})();
