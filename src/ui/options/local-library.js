(() => {
  const local=chrome.storage.local;
  const el=id=>document.getElementById(id);
  const root=el('localLibrary');
  const status=el('libraryStatus');
  const defaults=DCBSettingsSchema.defaults;
  const keys=async()=>local.getKeys?local.getKeys():Object.keys(await local.get(null));
  const show=text=>{status.textContent=text;};
  const button=(text,run)=>{
    const b=document.createElement('button');
    b.textContent=text;
    b.onclick=run;
    return b;
  };
  function row(...children){
    const li=document.createElement('li');
    li.append(...children);
    return li;
  }
  const flags=Object.keys(defaults).filter(key=>typeof defaults[key]==='boolean');
  const favorites=new Map();
  for(const input of document.querySelectorAll('input[type=checkbox][id]')){
    if (!flags.includes(input.id)) continue;
    const title=document.querySelector('label[for="'+input.id+'"]')?.textContent || input.closest('.setting-row')?.querySelector('strong')?.textContent;
    if (!title) continue;
    favorites.set(input.id,{title,input});
    el('favoriteChoice').add(new Option(title,input.id));
  }
  async function renderFavorites(){
    const list=(await local.get('dcbFavorites')).dcbFavorites || [];
    el('favoriteList').replaceChildren(...list.filter(id=>favorites.has(id)).map(id=>{
      const {title,input}=favorites.get(id);
      return row(button(title,()=>{
        for(let p=input.parentElement;p;p=p.parentElement) if(p.matches('details')) p.open=true;
        input.focus();
        input.scrollIntoView({block:'center'});
      }),button(input.checked?'끄기':'켜기',()=>input.click()),
      button('삭제',()=>local.set({dcbFavorites:list.filter(k=>k!==id)})));
    }));
  }
  el('favoriteAdd').onclick=async()=>{
    const list=(await local.get('dcbFavorites')).dcbFavorites || [];
    await local.set({dcbFavorites:[...new Set([...list,el('favoriteChoice').value])]});
  };
  const preferences=Object.keys(defaults).filter(key=>key!=='quickBlockButtonPositionSavedAt' &&
    (['string','number','boolean'].includes(typeof defaults[key]) ||
     ['conditionalRules','galleryOverrides','dcbImageBlockConfig','dcbImageAccountRules','keywordBlockTargets',
      'keywordHideTargets','keywordBlockCategories','keywordHideCategories'].includes(key)));
  el('saveSnapshot').onclick=()=>saveSnapshot(flags);
  el('savePreferences').onclick=()=>{
    if(confirm('단축키, 수치, 색상, 규칙, 관심 키워드, 사유 양식과 프로필도 이 기기에 저장할까요? 개인 차단 목록과 메모는 제외됩니다.')) return saveSnapshot(preferences);
  };
  async function saveSnapshot(fields){
    const sync=await chrome.storage.sync.get(fields);
    const snapshot=Object.fromEntries(fields.map(key=>[key,sync[key]??defaults[key]]));
    if ((await local.get('dcbToggleSnapshot')).dcbToggleSnapshot && !confirm('이전 스냅샷을 교체할까요?')) return;
    await local.set({dcbToggleSnapshot:snapshot});
    show((fields===flags?'켜기·끄기':'상세')+' 설정 '+fields.length+'개를 저장했습니다.');
  }
  el('loadSnapshot').onclick=async()=>{
    const sync=(await local.get('dcbToggleSnapshot')).dcbToggleSnapshot;
    if (!sync) return show('저장된 스냅샷이 없습니다.');
    const load=el('loadSnapshot');
    if(importBtn.disabled || load.disabled) return;
    load.disabled=importBtn.disabled=undoBackup.disabled=true;
    try{
      const plan=await reviewBackup({sync:DCBSettingsSchema.normalizePatch(sync,true),local:{},blockedUids:null});
      if(plan) await applyRestore(plan,false);
    }catch{show('스냅샷을 불러오지 못했습니다.');}
    finally{load.disabled=importBtn.disabled=undoBackup.disabled=false;}
  };
  el('deleteSnapshot').onclick=async()=>{await local.remove('dcbToggleSnapshot');show('스냅샷을 삭제했습니다.');};
  el('findLibrary').onclick=async()=>{
    const query=el('libraryQuery').value.trim().toLowerCase();
    const bookmarks=(await keys()).filter(k=>k.startsWith('dcbBookmark:'));
    const values=await local.get([...bookmarks,'dcbReadPosts']);
    const hits=bookmarks.map(key=>({...values[key],key}));
    for(const [id,time] of Object.entries(values.dcbReadPosts || {})){
      const match=/^(gallery|mini|mgallery|person):([a-z0-9_-]+):(\d+)$/i.exec(id);
      if (!match) continue;
      const prefix=match[1]==='gallery'?'':match[1]+'/';
      hits.push({time,url:'https://gall.dcinside.com/'+prefix+'board/view/?id='+match[2]+'&no='+match[3],title:id});
    }
    const results=hits.filter(item=>[item.url,item.title,item.category].join(' ').toLowerCase().includes(query) &&
      /^https?:\/\/gall\.dcinside\.com\/(?:mini\/|person\/|mgallery\/)?board\/view\/?\?id=[a-z0-9_-]+&no=\d+$/i.test(item.url)).sort((a,b)=>b.time-a.time);
    show('검색 결과 '+results.length+'개 중 최근 100개까지 표시합니다.');
    el('libraryResults').replaceChildren(...results.slice(0,100).map(item=>{
      const a=document.createElement('a');
      a.textContent=(item.key?'★ '+item.category+' · ':'')+item.title;
      a.href=item.url;
      a.target='_blank';
      a.rel='noreferrer noopener';
      const li=row(a,new Date(item.time).toLocaleDateString());
      if(item.key) li.append(button('삭제',async()=>{await local.remove(item.key);li.remove();}));
      return li;
    }));
  };
  function chart(title,items){
    const group=document.createElement('div');
    const heading=document.createElement('strong');
    heading.textContent=title;
    group.append(heading);
    const max=Math.max(1,...items.map(([,value])=>value));
    for(const [label,value] of items){
      const line=document.createElement('div');
      line.className='row';
      const bar=document.createElement('progress');
      bar.setAttribute('aria-label',label);
      bar.max=max;
      bar.value=value;
      line.append(bar,label+' · '+value.toLocaleString('ko-KR')+'개');
      group.append(line);
    }
    return group;
  }
  async function dashboard(){
    const target=el('activityCharts');
    if(!target.parentElement.open) return;
    const history=globalThis.DCBBlockStatsHistory;
    const names=(await keys()).filter(k=>k.startsWith('dcbMonitor:'));
    const data=await local.get(['dcbBlockStatsTotal','dcbBlockStatsHistory',...names]);
    const groups=[];
    for(const key of names){
      const record=data[key];
      if(!record?.samples?.length || Date.now()-record.at>600000) continue;
      const buckets=Array.from({length:10},(_,i)=>[new Date(record.at-(9-i)*60000).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'}),0]);
      for(const sample of record.samples){
        const bucket=buckets[9-Math.floor((record.at-sample.at)/60000)];
        if(bucket) bucket[1]+=sample.count;
      }
      groups.push(chart(key.slice(11)+' · 갱신에서 확인한 새 글 (1분 단위)',buckets));
    }
    const totals=Object.entries(data.dcbBlockStatsTotal?.byCategory||{}).filter(([,n])=>n>0)
      .sort((a,b)=>b[1]-a[1]).map(([id,n])=>[history.labels[id]||'기타',n]);
    if(totals.length) groups.push(chart('기기 전체 · 유형별 누적 차단',totals));
    const days=history.recent(data.dcbBlockStatsHistory,{days:Number(el('historyDays').value)});
    groups.push(chart('기기 전체 · 일별 차단',days.map(day=>[day.date,day.total])));
    target.replaceChildren(...groups);
  }
  el('activityCharts').parentElement.addEventListener('toggle',dashboard);
  el('historyDays').onchange=dashboard;
  async function monitor(){
    const ids=(await keys()).filter(k=>k.startsWith('dcbMonitor:'));
    const data=await local.get(ids);
    const stats=(await local.get('dcbBackgroundCounts')).dcbBackgroundCounts;
    const results=Object.entries(stats?.lists||{}).map(([id,entry])=>
      row('백그라운드 '+id+' · 새 글 '+entry.counts+'개 · 관심 '+entry.hits+'개 · 분당 '+(entry.counts/entry.minutes).toFixed(1)+'개 · '+new Date(entry.at).toLocaleString()));
    if(stats?.stopped) results.unshift(row(stats.stopped+' · 수집 중지. 확인 후 껐다 켜세요.'));
    el('monitorList').replaceChildren(...results,...ids.filter(k=>data[k] && Date.now()-data[k].at<600000).map(k=>
      row(k.slice(11)+' · 새 글 '+data[k].counts+'개 · 분당 '+(data[k].counts/data[k].minutes).toFixed(1)+'개 · '+new Date(data[k].at).toLocaleTimeString())));
  }
  el('showChanges').onclick=async()=>{
    const records=(await local.get('dcbChanges')).dcbChanges || [];
    el('changeList').replaceChildren(...records.map(record=>row(new Date(record.at).toLocaleString(),record.keys.map(key=>favorites.get(key)?.title || key).join(', '))));
    show('변경 이력 '+records.length+'건');
  };
  el('clearChanges').onclick=async()=>{await local.remove('dcbChanges');el('changeList').replaceChildren();show('이력을 삭제했습니다.');};
  el('showPerformance').onclick=async()=>{
    const start=performance.now();
    const size=await local.getBytesInUse?.(null);
    const elapsed=performance.now()-start;
    const nav=performance.getEntriesByType('navigation')[0];
    show('설정 화면 DOM 준비 '+Math.round(nav.domContentLoadedEventEnd)+'ms · 로컬 저장소 '+(size==null?'측정 미지원':Math.round(size/1024)+'KB · 조회 '+elapsed.toFixed(1)+'ms'));
  };
  root.parentElement.addEventListener('toggle',()=>{
    if(root.parentElement.open){renderFavorites();monitor();}
  });
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(!root.parentElement.open) return;
    if(area==='local' && (changes.dcbBlockStatsTotal || changes.dcbBlockStatsHistory || Object.keys(changes).some(k=>k.startsWith('dcbMonitor:')))) dashboard();
    if(area==='sync' || changes.dcbFavorites) renderFavorites();
    if(changes.dcbBackgroundCounts || Object.keys(changes).some(k=>k.startsWith('dcbMonitor:'))) monitor();
  });
})();
