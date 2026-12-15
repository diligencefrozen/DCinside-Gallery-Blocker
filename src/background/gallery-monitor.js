// Poll one public list per alarm. Never persist response bodies or authors.
globalThis.DCBStartMonitor = permit => {
  const {alarms,storage}=chrome;
  if(!alarms?.onAlarm || !storage?.local) return;
  const name='dcb-public-list', key='dcbBackgroundCounts';
  const keys=['backgroundMonitor','monitorScopes','refreshKeywords'];
  let active,revision=0;
  function scopes(settings){
    if(settings.backgroundMonitor!==true || !DCBSettingsSchema.valid('monitorScopes',settings.monitorScopes)) return [];
    return [...new Set(settings.monitorScopes.split(',').map(v=>v.trim()).filter(Boolean))];
  }
  async function configure(reset=false){
    const current=++revision;
    active?.abort();
    const settings=await storage.sync.get(keys);
    if(current!==revision) return;
    if(reset) await storage.local.remove(key);
    if(current!==revision) return;
    const stopped=!reset && (await storage.local.get(key))[key]?.stopped;
    if(current!==revision) return;
    if(stopped || !scopes(settings).length) return alarms.clear(name);
    if(!await alarms.get(name) && current===revision) await alarms.create(name,{periodInMinutes:1,delayInMinutes:1});
  }
  async function poll(){
    if(active) return;
    const controller=active=new AbortController();
    const current=revision;
    const timer=setTimeout(()=>controller.abort(),12000);
    const {signal}=controller;
    try{
      const settings=await storage.sync.get(keys);
      const ids=scopes(settings);
      if(!ids.length || signal.aborted) return;
      const state=(await storage.local.get(key))[key] || {index:0,lists:{}};
      if(state.stopped || signal.aborted || !(await permit()).granted || signal.aborted) return;
      const id=ids[state.index%ids.length];
      const split=id.lastIndexOf('/')+1;
      const url='https://gall.dcinside.com'+id.slice(0,split)+'board/lists/?id='+id.slice(split);
      let response,html;
      try{
        response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal});
        if(response.ok && !(Number(response.headers.get('content-length'))>2000000)) html=await response.text();
      }catch{
        if(current!==revision) return;
        state.stopped='네트워크 연결 확인 필요';
        await storage.local.set({[key]:state});
        if(current===revision) await alarms.clear(name);
        return;
      }
      if(!response.ok || Number(response.headers.get('content-length'))>2000000){
        state.stopped='HTTP '+response.status;
      }else{
        const rows=new Map();
        for(const part of html.slice(0,2000000).split(/<tr\b/i).slice(1,151)){
          const tag=part.split('>',1)[0];
          const no=Number(tag.match(/\bdata-no=["']?(\d{1,12})\b/i)?.[1]);
          if(!no || !/\bub-content\b/.test(tag) || /notice|icon_notice/i.test(tag)) continue;
          const cell=part.split('</tr>',1)[0].match(/<td\b[^>]*\bgall_tit\b[^>]*>([\s\S]*?)<\/td>/i);
          if(cell) rows.set(no,cell[1].replace(/<[^>]*>/g,' ').toLowerCase());
        }
        if(!rows.size) state.stopped='목록 형식 확인 필요';
        else{
          const previous=state.lists[id],at=Date.now();
          const words=(settings.refreshKeywords||'').toLowerCase().split(',').map(v=>v.trim()).filter(Boolean);
          const added=[...rows].filter(([no])=>previous && no>previous.last);
          const hits=added.filter(([,title])=>words.some(word=>title.includes(word))).length;
          state.lists[id]={at,last:Math.max(previous?.last||0,...rows.keys()),counts:added.length,hits,
            minutes:previous?Math.max(1,(at-previous.at)/60000):1};
          state.index=(state.index+1)%ids.length;
        }
      }
      if(signal.aborted) return;
      await storage.local.set({[key]:state});
      if(state.stopped && !signal.aborted) await alarms.clear(name);
    }finally{clearTimeout(timer);active=null;}
  }
  alarms.onAlarm.addListener(alarm=>{if(alarm.name===name) return poll().catch(()=>{});});
  storage.onChanged.addListener((changes,area)=>{
    if(area==='sync' && (changes.backgroundMonitor || changes.monitorScopes)) configure(true).catch(()=>{});
  });
  configure().catch(()=>{});
};
