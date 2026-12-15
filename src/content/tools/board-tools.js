(() => {
  'use strict';
  if (globalThis.__DCB_BOARD_TOOLS__) return;
  globalThis.__DCB_BOARD_TOOLS__=true;
  const cache=globalThis.DCBRuntimeSettingsCache;
  const schema=globalThis.DCBSettingsSchema;
  const local=chrome.storage.local;
  const gallery=new URLSearchParams(location.search).get('id');
  if (!gallery || !/^[a-z0-9_-]+$/i.test(gallery) || !cache || !schema) return;
  const scope=location.pathname.split('board/')[0]+gallery;
  const prefix='dcbProfile:'+scope;
  const keys=['screenImages','screenVideos','screenText','screenFocus','screenStealth','boardKeys','boardKeyMap',
    'galleryProfiles','fontSizes','badgeColor','badgeFirst','boardSearch','boardBookmarks','mediaTools','managerTools'];
  const defaults=Object.fromEntries(keys.map(k=>[k,schema.defaults[k]]));
  let lifetime;
  let generation=0;

  function element(tag,text){
    const node=document.createElement(tag);
    if (text) node.textContent=text;
    return node;
  }
  function action(text,fn){
    const node=element('button',text);
    node.type='button';
    node.onclick=event=>{if(event.isTrusted) fn(event);};
    return node;
  }
  function choice(labels){
    const select=element('select');
    labels.forEach((text,index)=>select.add(new Option(text,index)));
    return select;
  }
  function input(label,type='search'){
    const node=element('input');
    node.type=type;
    node.placeholder=label;
    node.setAttribute('aria-label',label);
    return node;
  }
  function visible(node){
    return node?.getClientRects().length && getComputedStyle(node).visibility==='visible' &&
      !node.closest('[data-dcb-policy],[data-dcb-list-hidden],[data-dcb-keyword-hidden],[hidden]');
  }
  function post(row){
    const link=row.querySelector('.gall_tit a[href*="board/view"]:not(.reply_numbox)');
    if (!visible(link)) return;
    const url=new URL(link.href);
    const no=url.searchParams.get('no');
    if (url.origin!==location.origin || url.searchParams.get('id')!==gallery || !/^\d+$/.test(no) ||
        url.pathname.replace(/\/$/,'')!==location.pathname.replace(/board\/(lists|view)\/?$/,'board/view')) return;
    const writer=row.querySelector('.gall_writer,.ub-writer')?.dataset || {};
    const number=s=>Number(row.querySelector(s)?.textContent.replace(/\D/g,'')||0);
    return {no,title:link.textContent.trim(),url:url.origin+url.pathname+'?id='+gallery+'&no='+no,
      writer, votes:number('.gall_recommend'),replies:number('.reply_num'),image:!!row.querySelector('.icon_pic,.icon_img,.gall_tit img'),
      date:row.querySelector('.gall_date')?.title?.slice(0,10).replaceAll('.','-') || ''};
  }
  function searchPanel(panel,conf,signal){
    const details=element('details');
    details.append(element('summary',conf.boardSearch?'불러온 목록 검색 · 정렬':'현재 목록 북마크'));
    panel.append(details);
    const phrase=input('공백으로 여러 단어 검색');
    const field=choice(['전체','제목','UID','공개 IP','닉네임']);
    const sort=choice(['목록순','추천순','댓글순']);
    const mode=choice(['모두 포함','하나 이상']);
    const images=input('이미지만','checkbox');
    const label=element('label');
    label.append(images,' 이미지만');
    const start=input('시작일','date'),end=input('종료일','date');
    const summary=element('span'),out=element('div');
    out.className='dcb-tools-scroll';
    const category=input('북마크 분류','text');
    category.maxLength=40;
    const filters=[phrase,field,mode,sort,start,end,images];
    const saved='dcbQuery:'+scope;
    if (conf.boardSearch) {
      details.append(phrase,field,mode,sort,start,end,label,
        action('조건 저장',async()=>{
          await local.set({[saved]:filters.map(node=>node===images?node.checked:node.value)});
          summary.textContent='이 기기에 저장했습니다.';
        }),action('조건 불러오기',async()=>{
          const data=(await local.get(saved))[saved];
          if(Array.isArray(data)){
            filters.forEach((node,i)=>{if(node===images) node.checked=data[i]; else node.value=data[i];});
            render();
          }
        }),action('저장 삭제',async()=>{await local.remove(saved);summary.textContent='삭제했습니다.';}));
    }
    if(conf.boardBookmarks) details.append(category);
    details.append(summary,out);
    function render(){
      if (!details.open) return;
      const terms=phrase.value.toLowerCase().split(/\s+/).filter(Boolean);
      const rows=[...document.querySelectorAll('.gall_list tbody tr')].map(post).filter(item=>{
        if(!item || images.checked&&!item.image || start.value&&item.date<start.value || end.value&&(!item.date || item.date>end.value)) return false;
        const fields=[item.title,item.writer.uid,item.writer.ip,item.writer.nick];
        const text=String(field.selectedIndex?fields[field.selectedIndex-1]||'':fields.join(' ')).toLowerCase();
        return !terms.length || terms[mode.selectedIndex?'some':'every'](term=>text.includes(term));
      });
      if(sort.selectedIndex) {
        const key=sort.selectedIndex===1?'votes':'replies';
        rows.sort((a,b)=>b[key]-a[key]);
      }
      summary.textContent=' 현재 불러온 목록 '+rows.length+'개';
      out.replaceChildren();
      for(const item of rows) {
        const line=element('div');
        const a=element('a',item.title);
        a.href=item.url;
        if(conf.boardBookmarks) line.append(action('☆',async event=>{
          const key='dcbBookmark:'+scope+':'+item.no;
          await local.set({[key]:{url:item.url,title:item.title.slice(0,180),category:category.value.trim(),time:Date.now()}});
          event.target.textContent='★';
        }));
        line.append(a,' · 추천 '+item.votes+' · 댓글 '+item.replies);
        out.append(line);
      }
    }
    details.ontoggle=render;
    filters.forEach(node=>node.oninput=render);
    document.addEventListener('dcb-soft-refresh',render,{signal});
    if(conf.boardSearch) document.addEventListener('click',event=>{
      if(!event.isTrusted || !event.altKey) return;
      const writer=event.target.closest('.gall_list .gall_writer,.gall_list .ub-writer');
      if(!visible(writer) || conf.screenStealth) return;
      const {uid,ip,nick}=writer.dataset;
      if(!uid && !ip && !nick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      field.selectedIndex=uid?2:ip?3:4;
      phrase.value=uid||ip||nick;
      details.open=true;
      render();
      phrase.focus();
    },{capture:true,signal});
    const unsubscribe=globalThis.DCBDomMutationBus?.subscribe('search-visibility',records=>{
      if(details.open && records.some(r=>r.target.closest?.('.gall_list'))) render();
    },{types:['attributes'],attributes:['data-dcb-policy','data-dcb-list-hidden','data-dcb-keyword-hidden','class','hidden']});
    signal.addEventListener('abort',()=>unsubscribe?.());
  }
  function managerPanel(panel,signal){
    const boxes=()=>[...document.querySelectorAll('.gall_list tbody input.article_chkbox[type=checkbox]:enabled')].filter(visible);
    const allowed=()=>visible(document.querySelector('.useradmin_btnbox button:enabled')) &&
      visible(document.querySelector('.gall_list .chkbox_th')) && boxes().length>0;
    if(!allowed()) return;
    const bar=element('details');
    const count=element('span');
    let last;
    const row=box=>box.closest('tr');
    const title=box=>post(row(box))?.title;
    const author=box=>row(box).querySelector('.gall_writer,.ub-writer')?.dataset.uid;
    function review(){
      const selected=boxes().filter(b=>b.checked);
      count.textContent=' 선택 '+selected.length+'개 · '+selected.map(title).filter(Boolean).join(' / ');
    }
    const choose=fn=>{
      if(!allowed()) return bar.remove();
      const selected=boxes().find(b=>b.checked);
      if (!selected || !fn(selected)) return;
      for(const box of boxes()) if(fn(box)===fn(selected)) box.checked=true;
      review();
    };
    bar.append(element('summary','관리 대상 선택'),action('같은 회원 ID',()=>choose(author)),action('같은 제목',()=>choose(title)),
      action('중복 제목 확인',()=>{
        const counts=new Map();
        for(const box of boxes()) if(title(box)) counts.set(title(box),(counts.get(title(box))||0)+1);
        count.textContent=[...counts].filter(([,n])=>n>1).map(([text,n])=>text+' ('+n+')').join(' / ') || '중복 후보 없음';
      }),action('선택 대상 확인',review),count);
    panel.append(bar);
    document.addEventListener('click',event=>{
      if(!event.isTrusted || !event.target.matches('input.article_chkbox') || !allowed()) return;
      const all=boxes(),a=all.indexOf(last),b=all.indexOf(event.target);
      if (b<0) return;
      if (event.shiftKey && a>=0) for(const box of all.slice(Math.min(a,b),Math.max(a,b)+1)) box.checked=event.target.checked;
      last=event.target;
      review();
    },{signal});
    document.addEventListener('pointerover',event=>{
      if (event.isTrusted && event.shiftKey && event.buttons===1 && event.target.matches('input.article_chkbox') &&
          allowed() && boxes().includes(event.target)) {
        event.target.checked=true;
        review();
      }
    },{signal});
  }

  function mediaPanel(panel){
    const details=element('details');
    const gallery=element('div');
    gallery.className='dcb-tools-scroll';
    details.append(element('summary','이미지 모아 보기 · 출처'),gallery);
    details.ontoggle=()=>{
      gallery.replaceChildren();
      if (!details.open) return;
      for(const img of document.querySelectorAll('.write_div img')){
        if(!visible(img) || !/^https?:/.test(img.currentSrc)) continue;
        const url=new URL(img.currentSrc);
        if(url.username || url.password) continue;
        const line=element('div'),copy=element('img');
        copy.loading='lazy';
        copy.width=128;
        copy.src=url.href;
        const link=element('a',url.hostname);
        link.href=url.href;
        link.target='_blank';
        link.rel='noopener noreferrer';
        line.append(copy,link,action('Google Lens에서 검색',()=>{
          if(confirm('이 이미지 주소를 Google Lens에 보내 검색할까요?')) window.open('https://lens.google.com/uploadbyurl?url='+encodeURIComponent(url.href),'_blank','noopener,noreferrer');
        }));
        gallery.append(line);
      }
    };
    panel.append(details);
  }
  async function apply(conf){
    const revision=++generation;
    lifetime?.abort();
    if(!keys.some(k=>k!=='boardKeys' && k!=='boardKeyMap' && conf[k])) return;
    const saved=conf.galleryProfiles?(await local.get(prefix))[prefix]:null;
    if(revision!==generation) return;
    lifetime=new AbortController();
    const {signal}=lifetime;
    const style=element('style');
    const panel=element('div');
    panel.id='dcb-board-tools';
    panel.dataset.dcbOwned='board-tools';
    const stealth=conf.screenStealth || saved==='stealth';
    const focus=conf.screenFocus || saved==='focus';
    const hideAll=stealth || conf.screenText;
    const media=[];
    if(hideAll || conf.screenImages) media.push('img','picture');
    if(hideAll || conf.screenVideos) media.push('video','iframe','embed');
    const sizes=conf.fontSizes.split(',').map(Number);
    const css=['#dcb-board-tools{padding:8px 0;line-height:2;font:13px/2 system-ui;clear:both}',
      '#dcb-board-tools :is(summary,button){cursor:pointer}#dcb-board-tools :is(input,select,button){margin:3px;padding:4px;border:1px solid #939db2;border-radius:4px;background:inherit;color:inherit}',
      '#dcb-board-tools .dcb-tools-scroll{max-height:36vh;overflow:auto}'];
    if(media.length) css.push('html:not([data-dcb-show-media]) :is(.write_div,.cmt_list,.dcbpv-article,.dcbpv-comment-body,#dcb-preview-lite) :is('+media.join(',')+'){display:none!important}');
    if(stealth) css.push(':is(.gall_writer,.ub-writer,.dcbpv-writer,.dcbpv-comment-meta){visibility:hidden!important}');
    if(focus) css.push('.right_content,#gall_top_recom,.issuebox{display:none!important}');
    if(saved==='night') css.push('body,.write_div,.gall_list,.gall_list td,.gall_list td a,.cmt_list,.usertxt{background:#141922!important;color:#dce4f4!important}');
    ['.title_subject,.gall_tit a','.write_div,.write_div p','.usertxt,.dcbpv-comment-body'].forEach((selector,i)=>{
      if(Number.isInteger(sizes[i]) && sizes[i]>=10 && sizes[i]<=32) css.push(selector+'{font-size:'+sizes[i]+'px!important}');
    });
    if(/^#[a-f0-9]{6}$/i.test(conf.badgeColor)) css.push('.dcb-uid-badge,.dcb-uid-value{color:'+conf.badgeColor+'!important}');
    if(conf.badgeFirst) css.push('.dcb-writer-tools>.dcb-uid-badge{order:-10!important}');
    style.textContent=css.join('\n');
    document.head.append(style);
    const reset=()=>document.documentElement.removeAttribute('data-dcb-show-media');
    if(media.length && conf.boardKeys){
      document.addEventListener('keydown',e=>{
        if(schema.boardKey(e,conf,true)===4) document.documentElement.setAttribute('data-dcb-show-media','');
      },{signal});
      document.addEventListener('keyup',reset,{signal});
      window.addEventListener('blur',reset,{signal});
      document.addEventListener('visibilitychange',reset,{signal});
    }
    signal.addEventListener('abort',()=>{reset();style.remove();panel.remove();});
    if(conf.galleryProfiles){
      const select=choice(['일반','집중','스텔스','야간 읽기']);
      select.setAttribute('aria-label','이 갤러리 화면');
      const profiles=['normal','focus','stealth','night'];
      select.selectedIndex=Math.max(0,profiles.indexOf(saved));
      select.onchange=()=>local.set({[prefix]:profiles[select.selectedIndex]});
      panel.append('이 갤러리 화면 ',select);
    }
    const list=document.querySelector('.gall_list');
    const body=document.querySelector('.write_div');
    if (list && (conf.boardSearch || conf.boardBookmarks)) searchPanel(panel,conf,signal);
    if (list && conf.managerTools) managerPanel(panel,signal);
    if (body && conf.mediaTools && !hideAll && !conf.screenImages) mediaPanel(panel);
    if(panel.childElementCount) (body||list)?.before(panel);
  }
  const refresh=()=>cache.get(defaults,apply);
  cache.onChanged.addListener((changes,area)=>{
    if(area==='sync' && keys.some(key=>key in changes) || area==='local' && changes[prefix]) refresh();
  });
  refresh();
})();
