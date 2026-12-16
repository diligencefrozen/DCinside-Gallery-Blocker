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
    'galleryProfiles','fontSizes','badgeColor','badgeFirst','badgeOrder','providerColor','memoColor','boardSearch','commentTools','boardBookmarks','mediaTools','gifControl','dcconInfo','similarImages','managerTools','managerLog','managerReasons','managerKey'];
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
    details.className='dcb-search';
    const heading=element('summary',conf.boardSearch?'불러온 목록 검색 · 정렬':'현재 목록 북마크');
    heading.insertAdjacentHTML('afterbegin','<svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg>');
    details.append(heading);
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
    const toolbar=element('div'),advanced=element('div'),meta=element('div');
    toolbar.className='dcb-query-bar';
    advanced.className='dcb-filters';
    meta.className='dcb-result-toolbar';
    summary.role='status';
    meta.append(summary);
    const stars=new Set();
    if (conf.boardSearch) {
      field.setAttribute('aria-label','검색 범위');
      mode.setAttribute('aria-label','검색어 조합');
      sort.setAttribute('aria-label','정렬 기준');
      phrase.placeholder='현재 목록에서 검색';
      phrase.setAttribute('aria-label','현재 목록에서 검색');
      phrase.title='공백으로 여러 검색어를 구분하세요.';
      advanced.hidden=true;
      const expand=action('상세 필터',()=>{
        advanced.hidden=!advanced.hidden;
        expand.setAttribute('aria-expanded',String(!advanced.hidden));
      });
      expand.setAttribute('aria-expanded','false');
      toolbar.append(field,phrase,expand);
      const site=action('갤러리 전체에서 검색',()=>{
          if(!phrase.value.trim()) return phrase.focus();
          const type=['search_subject_memo','search_subject','','','search_name'][field.selectedIndex];
          if(!type){summary.textContent='UID·공개 IP는 불러온 목록에서만 검색합니다.';return;}
          const url=new URL(location.pathname.replace(/board\/view.*$/,'board/lists/'),location.origin);
          url.search=new URLSearchParams({id:gallery,s_type:type,s_keyword:phrase.value.trim()});
          location.assign(url.href);
        });
      site.className='dcb-search-site';
      toolbar.append(site);
      meta.append(sort);
      details.append(toolbar,advanced);
      advanced.append(mode,start,'–',end,label,
        action('초기화',()=>{
          for(const node of filters){
            if(node===images) node.checked=false;
            else if(node.tagName==='SELECT') node.selectedIndex=0;
            else node.value='';
          }
          render();
          phrase.focus();
        }),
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
    if(conf.boardBookmarks) meta.append(category);
    details.append(meta,out);
    function render(){
      if (!details.open) return;
      const terms=phrase.value.toLowerCase().split(/\s+/).filter(Boolean);
      const rows=[...document.querySelectorAll('.gall_list tbody tr')].filter(row=>!schema.isGalleryNotice(row)).map(post).filter(item=>{
        if(!item || images.checked&&!item.image || start.value&&item.date<start.value || end.value&&(!item.date || item.date>end.value)) return false;
        const fields=[item.title,item.writer.uid,item.writer.ip,item.writer.nick];
        const text=String(field.selectedIndex?fields[field.selectedIndex-1]||'':fields.join(' ')).toLowerCase();
        const exact=field.selectedIndex===2 || field.selectedIndex===3;
        return !terms.length || terms[mode.selectedIndex?'some':'every'](term=>exact?text===term:text.includes(term));
      });
      if(sort.selectedIndex) {
        const key=sort.selectedIndex===1?'votes':'replies';
        rows.sort((a,b)=>b[key]-a[key]);
      }
      summary.textContent='현재 목록 · '+rows.length+'개';
      if(conf.boardSearch){
        const count=[mode.selectedIndex,start.value,end.value,images.checked].filter(Boolean).length;
        toolbar.querySelector('button').textContent=count?'상세 필터 · '+count:'상세 필터';
      }
      out.replaceChildren();
      if(!rows.length) out.append(element('p','일치하는 게시글이 없습니다.'));
      for(const item of rows){
        const line=element('div'),main=element('div');
        line.className='dcb-result';
        const a=element('a',item.title);
        a.href=item.url;
        a.title=item.title;
        if(conf.boardBookmarks){
          const key='dcbBookmark:'+scope+':'+item.no;
          const star=action(stars.has(key)?'★':'☆',async()=>{
            try{
              await local.set({[key]:{url:item.url,title:item.title.slice(0,180),category:category.value.trim(),time:Date.now()}});
              stars.add(key);
              star.textContent='★';
              star.dataset.saved='';
              summary.textContent='북마크에 저장했습니다.';
            }catch{summary.textContent='저장하지 못했습니다. 저장 공간을 확인하세요.';}
          });
          star.setAttribute('aria-label',item.title+' 북마크 저장');
          star.title='북마크 저장';
          star.toggleAttribute('data-saved',stars.has(key));
          main.append(star);
        }
        main.append(a);
        line.append(main,element('span','추천 '+item.votes.toLocaleString('ko-KR')),element('span','댓글 '+item.replies.toLocaleString('ko-KR')));
        out.append(line);
      }
    }
    details.ontoggle=async()=>{
      if(!details.open) return;
      render();
      if(!conf.boardBookmarks) return;
      const keys=[...document.querySelectorAll('.gall_list tbody tr')].map(post).filter(Boolean).map(item=>'dcbBookmark:'+scope+':'+item.no);
      const saved=await local.get(keys);
      if(signal.aborted || !details.open) return;
      const changed=keys.filter(key=>!!saved[key]!==stars.has(key));
      if(changed.length){
        for(const key of changed){
          if(saved[key]) stars.add(key);
          else stars.delete(key);
        }
        render();
      }
    };
    filters.forEach(node=>node.oninput=render);
    document.addEventListener('dcb-soft-refresh',render,{signal});
    if(conf.boardSearch && !conf.screenStealth){
      globalThis.DCBSearchLoadedAuthor=({uid,ip,nick})=>{
        if(signal.aborted || (!uid && !ip && !nick)) return;
        field.selectedIndex=uid?2:ip?3:4;
        phrase.value=uid||ip||nick;
        details.open=true;
        render();
        phrase.focus();
      };
      signal.addEventListener('abort',()=>{delete globalThis.DCBSearchLoadedAuthor;});
    }
    if(conf.boardSearch) document.addEventListener('click',event=>{
      if(!event.isTrusted || !event.altKey) return;
      const writer=event.target.closest('.gall_list .gall_writer,.gall_list .ub-writer');
      if(!visible(writer) || conf.screenStealth) return;
      const {uid,ip,nick}=writer.dataset;
      if(!uid && !ip && !nick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      globalThis.DCBSearchLoadedAuthor?.({uid,ip,nick});
    },{capture:true,signal});
    const unsubscribe=globalThis.DCBDomMutationBus?.subscribe('search-visibility',records=>{
      if(details.open && records.some(r=>r.target.closest?.('.gall_list'))) render();
    },{types:['attributes'],attributes:['data-dcb-policy','data-dcb-list-hidden','data-dcb-keyword-hidden','class','hidden']});
    signal.addEventListener('abort',()=>unsubscribe?.());
  }
  // Only focus controls rendered by DCInside. Never manufacture an edit form
  // or infer ownership from a writer name or IP.
  function focusNativeComment(signal){
    if(!location.pathname.includes('/board/view')) return;
    const id=location.hash.match(/^#(?:comment|reply)_li_(\d+)$/)?.[1];
    if(!id) return;
    let unsubscribe;
    function locate(){
      const row=document.getElementById('comment_li_'+id) || document.getElementById('reply_li_'+id);
      if(!visible(row) || !row.closest('#focus_cmt,.cmt_list,.reply_list')) return false;
      const edit=[...row.querySelectorAll('button.btn_cmt_modify:enabled,a.btn_cmt_modify')].find(node=>
        visible(node) && !node.closest('.usertxt,[aria-disabled=true]') && node.closest('li')===row);
      if(!edit) return false;
      if(document.activeElement===document.body){
        edit.scrollIntoView({block:'center'});
        edit.focus({preventScroll:true});
      }
      return true;
    }
    if(locate()) return;
    const timeout=setTimeout(()=>unsubscribe?.(),10000);
    unsubscribe=globalThis.DCBDomMutationBus?.subscribe('native-comment-focus',()=>{
      if(locate()){clearTimeout(timeout);unsubscribe?.();}
    },{types:['childList']});
    signal.addEventListener('abort',()=>{clearTimeout(timeout);unsubscribe?.();});
  }
  function managerPanel(panel,signal,conf){
    if(!/^\/(mgallery|mini|person)\/board\//.test(location.pathname)) return;
    const controls='.useradmin_btnbox button:enabled,.useradmin_btnbox a[href],.useradmin_btnbox input[type=button]:enabled';
    const selector='.gall_list tbody input.article_chkbox,.cmt_nickbox input.article_chkbox';
    const boxes=()=>[...document.querySelectorAll(selector)].filter(box=>
      box.type==='checkbox' && !box.disabled && visible(box) && !box.closest('.write_div,.usertxt') &&
      (box.closest('.cmt_nickbox') || visible(box.closest('table')?.querySelector('.chkbox_th'))));
    const allowed=()=>!signal.aborted && [...document.querySelectorAll(controls)].some(el=>
      !el.closest('.write_div,.usertxt,[aria-disabled=true]') && visible(el)) && boxes().length>0;
    const bar=element('details'),count=element('span'),preview=element('div'),history=element('div');
    preview.className=history.className='dcb-tools-scroll';
    const logKey='dcbReview:'+scope;
    const row=box=>box.closest('tr,.cmt_nickbox');
    const item=box=>row(box)?.matches('tr')?post(row(box)):null;
    const title=box=>item(box)?.title;
    const author=box=>row(box)?.querySelector('.gall_writer,.ub-writer')?.dataset.uid;
    const checked=()=>boxes().filter(b=>b.checked);
    let last;
    function review(){
      preview.replaceChildren();
      if(!allowed()) return bar.remove();
      const selected=checked();
      count.textContent=' 선택 '+selected.length+'개';
      for(const box of selected){
        const data=item(box);
        const line=element('div');
        if(data){
          const link=element('a',data.title);
          link.href=data.url;
          line.append(link,action('미리보기',()=>{
            if(!allowed() || !checked().includes(box) || item(box)?.url!==data.url) return review();
            if(!globalThis.DCBReviewPreview?.(box.closest('tr'))) count.textContent='페이지 미리보기를 켜고 다시 시도하세요.';
          }));
        }else{
          const text=box.closest('li')?.querySelector('.usertxt');
          line.textContent=visible(text)?text.innerText.slice(0,180):'댓글';
        }
        preview.append(line);
      }
    }
    function sameTitle(){
      if(!allowed()) return;
      const selected=checked()[0],text=selected && title(selected);
      if(!text){count.textContent='먼저 게시글 하나를 선택하세요.';return;}
      preview.replaceChildren();
      for(const box of boxes()){
        const match=item(box);
        if(!match || match.title!==text) continue;
        const line=element('div'),link=element('a',match.no+' · '+text);
        link.href=match.url;
        line.append(link);
        preview.append(line);
      }
      count.textContent=' 현재 목록에 같은 제목 '+preview.childElementCount+'개';
    }
    function choose(fn){
      const selected=checked()[0];
      if(!allowed() || !selected || !fn(selected)) return;
      const key=fn(selected);
      for(const box of boxes()) if(fn(box)===key) box.checked=true;
      review();
    }
    const reason=input('주딱·파딱 사유','text');
    reason.maxLength=100;
    const templates=choice(['사유 선택','도배','광고','게시판 규칙 위반',...conf.managerReasons.split('|').filter(Boolean)]);
    templates.onchange=()=>{
      const label=templates.selectedIndex?templates.selectedOptions[0].text.trim():'';
      const preset=label.match(/^(.+)@(1시간|6시간|24시간|72시간|7일|30일)$/);
      reason.value=preset?preset[1]:label;
      duration.selectedIndex=preset?[...duration.options].findIndex(o=>o.text===preset[2]):0;
    };
    const duration=choice(['기간 선택','1시간','6시간','24시간','72시간','7일','30일']);
    async function log(record){
      if(!allowed() || !conf.managerLog) return;
      let entries=(await local.get(logKey))[logKey]||[];
      if(!allowed()) return;
      if(record){
        entries=[record,...entries].slice(0,50);
        await local.set({[logKey]:entries});
      }
      history.replaceChildren(...entries.map(e=>element('div',new Date(e.time).toLocaleString()+' · '+e.action+' 요청 확인 · '+e.n+'개')));
    }
    bar.append(element('summary','주딱 파딱을 위한 도구'),action('같은 회원 ID',()=>choose(author)),action('같은 제목',()=>choose(title)),action('같은 제목 검색',sameTitle),
      action('대댓글 함께 선택',()=>{
        if(!allowed()) return;
        const children=new Set(checked().map(box=>box.closest('li')?.id.match(/^comment_li_(\d+)$/)?.[1]).filter(Boolean));
        for(const box of boxes()) if(children.has(box.closest('ul')?.id.match(/^reply_list_(\d+)$/)?.[1])) box.checked=true;
        review();
      }),action('중복 제목 확인',()=>{
        if(!allowed()) return;
        const counts=new Map();
        for(const box of boxes()) if(title(box)) counts.set(title(box),(counts.get(title(box))||0)+1);
        count.textContent=[...counts].filter(([,n])=>n>1).map(([text,n])=>text+' ('+n+')').join(' / ') || '중복 후보 없음';
      }),action('선택 대상 확인',review),count,preview,templates,reason,duration,
      action('사이트 양식에 채우기',()=>{
        if(!allowed()) return;
        const root=document.querySelector('.useradmin_layer:not([hidden]),.useradmin_btnbox:has(select),.user_ban_layer');
        const text=root?.querySelector('textarea[name=reason],input[name=reason],textarea[name=ban_reason]');
        const select=root?.querySelector('select[name=duration],select[name=ban_time]');
        const option=duration.selectedIndex && [...(select?.options||[])].find(o=>o.text.trim()===duration.selectedOptions[0].text);
        if(visible(text) && !text.disabled && !text.readOnly && reason.value) text.value=reason.value;
        if(visible(select) && !select.disabled && option) select.value=option.value;
        count.textContent='사이트에서 사유와 기간을 확인하세요. 일치하지 않는 항목은 직접 입력하세요.';
        if(!visible(text)) reason.select();
      }));
    if(conf.managerLog) bar.append(action('확인 기록',()=>log()),action('기록 지우기',async()=>{
      await local.remove(logKey); history.replaceChildren();
    }),history);
    bar.ontoggle=()=>{if(bar.open) review();};
    function mount(){
      if(allowed()){
        if(!bar.isConnected) panel.append(bar);
      }else {bar.remove();preview.replaceChildren();history.replaceChildren();last=null;}
    }
    mount();
    const unsubscribe=globalThis.DCBDomMutationBus?.subscribe('board-role',records=>{
      if(records.some(r=>!panel.contains(r.target) && (r.target.closest?.('.useradmin_btnbox,.gall_list,.cmt_list,.cmt_nickbox') ||
        [...r.addedNodes,...r.removedNodes].some(n=>n.matches?.('.useradmin_btnbox,.gall_list,.cmt_list') || n.querySelector?.('.useradmin_btnbox,.article_chkbox'))))) mount();
    },{types:['childList','attributes'],attributes:['hidden','disabled','style','class']});
    signal.addEventListener('abort',()=>unsubscribe?.());
    document.addEventListener('click',event=>{
      if(!event.isTrusted) return;
      const button=event.target.closest(controls);
      if(button && allowed()){
        const targets=checked();
        if(!targets.length) return;
        review();
        const name=(button.textContent||button.value||'').match(/삭제|차단|이용 제한|이동|공지|해제/)?.[0]||'선택 작업';
        if(!confirm('주딱·파딱 · '+name+' 대상 '+targets.length+'개를 확인했나요?\n'+
           [...preview.children].slice(0,10).map(line=>line.firstChild?.textContent.slice(0,80)).join('\n')+
           (targets.length>10?'\n외 '+(targets.length-10)+'개':''))){
          event.preventDefault();
          event.stopImmediatePropagation();
        }else if(conf.managerLog) void log({time:Date.now(),action:name,n:targets.length});
        return;
      }
      if(!event.target.matches(selector) || !allowed()) return;
      const all=boxes(),a=all.indexOf(last),b=all.indexOf(event.target);
      if(b<0) return;
      if(event.shiftKey && a>=0) for(const box of all.slice(Math.min(a,b),Math.max(a,b)+1)) box.checked=event.target.checked;
      last=event.target;
      review();
    },{capture:true,signal});
    let drag;
    function stopDrag(){drag=null;}
    document.addEventListener('pointerdown',event=>{
      stopDrag();
      if(event.isTrusted && event.button===0 && event.pointerType==='mouse' && event.target.matches(selector) &&
          allowed() && boxes().includes(event.target)){
        drag={start:event.target,value:!event.target.checked};
      }
    },{signal});
    document.addEventListener('pointerover',event=>{
      if(!drag || !event.isTrusted || event.buttons!==1) return;
      const target=event.target.closest('tr,.cmt_nickbox')?.querySelector(selector);
      if(!target || target===drag.end || target===drag.start && !drag.end) return;
      if(!allowed()) return stopDrag();
      const all=boxes().filter(box=>box.closest('table,.cmt_list')===drag.start.closest('table,.cmt_list'));
      const a=all.indexOf(drag.start),b=all.indexOf(target);
      if(a<0 || b<0) return;
      drag.before ||= new Map(all.map(box=>[box,box.checked]));
      all.forEach((box,i)=>{
        if(drag.before.has(box)) box.checked=i>=Math.min(a,b) && i<=Math.max(a,b)?drag.value:drag.before.get(box);
      });
      drag.end=last=target;
    },{signal});
    function finishDrag(){
      if(drag?.end) review();
      stopDrag();
    }
    for(const type of ['pointerup','pointercancel','blur']) window.addEventListener(type,finishDrag,{signal});
    document.addEventListener('keydown',event=>{
      if(!conf.managerKey || !event.isTrusted || event.defaultPrevented || event.repeat || event.isComposing ||
        !event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.code!=='Key'+conf.managerKey.toUpperCase() ||
        event.target.closest('input,select,textarea,[contenteditable],[role=textbox]') || !allowed()) return;
      event.preventDefault();
      bar.open=!bar.open;
      if(bar.open) bar.scrollIntoView({block:'nearest'});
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
  // Compare downsampled edges and mean RGB. Only signatures are stored.
  function fingerprint(source){
    const canvas=element('canvas');
    canvas.width=9;
    canvas.height=8;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(source,0,0,9,8);
    const pixels=ctx.getImageData(0,0,9,8).data;
    const sum=[0,0,0];
    let bits='';
    for(let i=0;i<72;i++){
      const offset=i*4;
      let delta=0;
      for(let c=0;c<3;c++){
        sum[c]+=pixels[offset+c];
        if(i%9!==8) delta+=pixels[offset+c]-pixels[offset+c+4];
      }
      if(i%9!==8) bits+=delta>12?'1':'0';
    }
    return {bits,rgb:sum.map(n=>Math.round(n/72))};
  }
  function similar(a,b){
    if(!a || !b || b.bits?.length!==64 || !Array.isArray(b.rgb) || a.rgb.some((v,i)=>Math.abs(v-b.rgb[i])>20)) return false;
    let distance=0;
    for(let i=0;i<64;i++) if(a.bits[i]!==b.bits[i] && ++distance>5) return false;
    return true;
  }
  function inspectMedia(panel,conf,signal){
    const key='dcbSimilar:'+scope;
    const selector=':is(.write_div,.usertxt,.dcbpv-article,.dcbpv-comment-body) :is(img,video)';
    const signatures=new WeakMap(),frozen=new WeakMap();
    const dialog=element('dialog');
    dialog.dataset.dcbOwned='media';
    dialog.id='dcb-media-info';
    const status=element('span');
    let samples=[];
    function check(img){
      if(!img.matches(selector) || img.tagName!=='IMG') return;
      const src=img.currentSrc;
      let signature=signatures.get(img);
      if(signature?.src!==src) signature=null;
      if(samples.length && !signature && img.complete && img.naturalWidth){
        try{signature={src,hash:fingerprint(img)};}
        catch{signature={src,hash:null};}
        signatures.set(img,signature);
      }
      const match=!!signature?.hash && samples.some(hash=>similar(signature.hash,hash));
      img.toggleAttribute('data-dcb-similar',match);
      if(match) globalThis.DCBBlockStats?.report?.(img,'images');
    }
    async function read(){
      const data=(await local.get(key))[key];
      if(signal.aborted) return;
      samples=Array.isArray(data)?data.slice(-64):[];
      status.textContent=' 이 갤러리 기준 이미지 '+samples.length+'개';
      document.querySelectorAll(selector).forEach(check);
    }
    async function save(list){
      if(signal.aborted) return;
      if(list.length) await local.set({[key]:list.slice(-64)});
      else await local.remove(key);
      await read();
    }
    async function register(img,compareOnly=false){
      const src=img.currentSrc;
      if(!src || !img.naturalWidth) return;
      let hash;
      try{hash=fingerprint(img);}
      catch{
        // Cross-origin pixels are unavailable to canvas. Only fetch the one
        // explicitly selected DCInside image through the existing byte queue.
        if(!/^https:\/\/(?:[\w-]+\.)*dcinside\.(?:com|co\.kr)\//i.test(src) ||
          !confirm('이 이미지의 비교값을 만들기 위해 디시인사이드에서 파일을 다시 읽을까요?')) return;
        const result=await chrome.runtime.sendMessage({type:'dcb.imageBytes',url:src});
        if(signal.aborted || !result?.success || !/^image\/(png|jpeg|webp|gif)/i.test(result.contentType)) throw Error();
        const copy=new Image();
        copy.src='data:'+result.contentType.split(';')[0]+';base64,'+result.data;
        await copy.decode();
        hash=fingerprint(copy);
      }
      if(signal.aborted || !img.isConnected || img.currentSrc!==src) return;
      signatures.set(img,{src,hash});
      if(!samples.some(other=>similar(hash,other))){
        if(compareOnly){
          dialog.querySelector('p').textContent='등록한 기준과 유사하지 않습니다.';
          return;
        }
        await save([...samples,hash]);
      }
      else check(img);
      dialog.close();
    }
    function freeze(img){
      const canvas=element('canvas');
      canvas.width=Math.min(1600,Math.max(1,img.clientWidth));
      canvas.height=Math.min(1600,Math.max(1,img.clientHeight));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      canvas.title='클릭해서 다시 재생';
      canvas.dataset.dcbFrozen='';
      frozen.set(canvas,img);
      img.before(canvas);
      img.setAttribute('data-dcb-paused','');
    }
    function resume(canvas){
      frozen.get(canvas)?.removeAttribute('data-dcb-paused');
      canvas.remove();
    }
    function open(event){
      if(!event.isTrusted || signal.aborted) return;
      const img=event.target;
      if(frozen.has(img)){
        event.preventDefault();event.stopImmediatePropagation();
        resume(img);return;
      }
      if(!event.altKey || !img.matches?.(selector) || !visible(img) || img.closest('.dcibx-blur,[data-dcb-dccon-hidden=true]')) return;
      const icon=img.closest('.dccon,.dcbpv-dccon,.coment_dccon_img,.coment_dccon_txt,[data-package-idx]') || /dccon/i.test(img.currentSrc);
      const video=img.tagName==='VIDEO';
      if(!conf.gifControl && !(icon && conf.dcconInfo) && (!conf.similarImages || video)) return;
      event.preventDefault();event.stopImmediatePropagation();
      const url=new URL(img.currentSrc||img.src||'about:blank',location.href);
      const message=element('p',url.hostname?'출처 · '+url.hostname:'로컬 이미지');
      dialog.replaceChildren(element('strong',icon?'디시콘 정보':'미디어 정보'),message);
      if(icon && conf.dcconInfo){
        const pack=img.closest('[data-package-idx],[package_idx],[data-package-no]');
        const id=pack?.dataset.packageIdx || pack?.getAttribute('package_idx') || pack?.dataset.packageNo;
        dialog.append(element('p',[img.alt||img.title,/^\d+$/.test(id)?'패키지 '+id:'',url.searchParams.get('no')].filter(Boolean).join(' · ').slice(0,150)||'공개 정보 없음'));
      }
      if(conf.gifControl) dialog.append(action(video&&img.paused?'재생':'정지 화면',()=>{
        if(video){if(img.paused) img.play().catch(()=>{});else img.pause();}
        else if(img.naturalWidth) freeze(img);
        dialog.close();
      }));
      if(conf.similarImages && !video && samples.length) dialog.append(action('등록 기준과 비교',()=>register(img,true).catch(()=>{
        message.textContent='이미지 비교값을 만들지 못했습니다.';
      })));
      if(conf.similarImages && !video) dialog.append(action('유사 이미지 차단',()=>register(img).catch(()=>{
        message.textContent='이미지 비교값을 만들지 못했습니다.';
      })));
      dialog.append(action('닫기',()=>dialog.close()));
      document.body.append(dialog);
      dialog.showModal();
    }
    window.addEventListener('click',open,{signal,capture:true});
    if(conf.similarImages){
      const details=element('details');
      details.append(element('summary','유사 이미지 차단'),status,action('마지막 등록 취소',()=>save(samples.slice(0,-1))),
        action('비우기',()=>{if(confirm('이 갤러리의 이미지 비교값을 지울까요?')) void save([]);}));
      panel.append(details);
      void read();
      document.addEventListener('load',event=>{if(event.target instanceof HTMLImageElement) check(event.target);},{signal,capture:true});
      const stop=globalThis.DCBDomMutationBus?.subscribe('similar-images',records=>{
        for(const record of records) for(const node of record.addedNodes){
          if(node.nodeType!==1) continue;
          if(node.matches('img')) check(node);
          if(samples.length) node.querySelectorAll('img').forEach(check);
        }
      },{types:['childList']});
      signal.addEventListener('abort',()=>stop?.());
    }
    signal.addEventListener('abort',()=>{
      dialog.remove();
      document.querySelectorAll('canvas[data-dcb-frozen]').forEach(resume);
      document.querySelectorAll('[data-dcb-similar]').forEach(el=>el.removeAttribute('data-dcb-similar'));
    });
  }
  async function apply(conf){
    const revision=++generation;
    lifetime?.abort();
    if(!keys.some(k=>!['boardKeys','boardKeyMap','managerKey','managerLog','managerReasons'].includes(k) && conf[k])) return;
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
    const css=['#dcb-board-tools:empty{display:none}#dcb-board-tools{padding:8px 0;line-height:2;font:13px/2 system-ui;clear:both}',
      '#dcb-board-tools :is(summary,button){cursor:pointer}#dcb-board-tools :is(input,select,button){margin:3px;padding:4px;border:1px solid #939db2;border-radius:4px;background:inherit;color:inherit}',
      '#dcb-board-tools .dcb-tools-scroll{max-height:36vh;overflow:auto}'];
    if(conf.boardSearch || conf.boardBookmarks) css.push(`#dcb-board-tools .dcb-search{
  --ink:#1d293b;--muted:#57677d;--line:#dfe5ed;--wash:#f5f7fb;--accent:#335ad8;
  background:#fff;color:var(--ink);border:1px solid var(--line);border-radius:12px;
  font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;letter-spacing:-.02em;text-align:left;
  box-shadow:0 2px 4px #18325306;margin:4px 0 10px;overflow:hidden;container-type:inline-size
}
#dcb-board-tools .dcb-search *{box-sizing:border-box;float:none}
#dcb-board-tools .dcb-search summary{display:flex;align-items:center;gap:10px;padding:14px 18px;list-style:none;font-weight:650;color:var(--ink);cursor:pointer}
#dcb-board-tools .dcb-search summary::-webkit-details-marker{display:none}
#dcb-board-tools .dcb-search summary svg{color:var(--accent)}
#dcb-board-tools .dcb-search summary:after{content:"";margin-left:auto;width:7px;height:7px;border-right:1.6px solid var(--muted);border-bottom:1.6px solid var(--muted);transform:rotate(45deg);margin-right:4px}
#dcb-board-tools .dcb-search[open] summary:after{transform:rotate(225deg)}
#dcb-board-tools .dcb-search :is(input,select,button){
  appearance:auto;min-width:0;max-width:100%;height:36px;border:1px solid var(--line);font:inherit;font-size:13px;
  line-height:normal;letter-spacing:inherit;border-radius:7px;padding:0 11px;background:#fff;color:var(--ink);margin:0
}
#dcb-board-tools .dcb-search :is(button,select){cursor:pointer}
#dcb-board-tools .dcb-search button:hover{background:var(--wash);color:var(--accent)}
#dcb-board-tools .dcb-search :is(button,input,select,a,summary):focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
#dcb-board-tools .dcb-search .dcb-query-bar,#dcb-board-tools .dcb-search .dcb-result-toolbar,#dcb-board-tools .dcb-search .dcb-filters{
  display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:0 18px 14px
}
#dcb-board-tools .dcb-search .dcb-query-bar input{flex:1 1 200px;background:var(--wash);font-size:14px}
#dcb-board-tools .dcb-search .dcb-query-bar button[aria-expanded=true]{background:#eff4ff;border-color:#b7c9f9;color:var(--accent)}
#dcb-board-tools .dcb-search button.dcb-search-site{background:var(--accent);color:white;border-color:transparent;font-weight:600}
#dcb-board-tools .dcb-search button.dcb-search-site:hover{background:#2448bc}
#dcb-board-tools .dcb-search .dcb-filters[hidden]{display:none}
#dcb-board-tools .dcb-search .dcb-filters{font-size:13px;color:var(--muted);padding-top:2px}
#dcb-board-tools .dcb-search .dcb-filters label{display:flex;align-items:center;gap:6px;font:inherit;padding-right:6px}
#dcb-board-tools .dcb-search input[type=checkbox]{appearance:auto;accent-color:var(--accent);width:15px;height:15px;padding:0}
#dcb-board-tools .dcb-search .dcb-result-toolbar{border-top:1px solid var(--line);padding-block:10px;color:var(--muted);font-size:13px}
#dcb-board-tools .dcb-search .dcb-result-toolbar span{margin-right:auto}
#dcb-board-tools .dcb-search .dcb-result-toolbar :is(select,input){height:31px;font-size:12px}
#dcb-board-tools .dcb-search .dcb-result-toolbar input{width:132px}
#dcb-board-tools .dcb-search .dcb-tools-scroll{max-height:clamp(180px,34vh,410px);overflow:auto;scrollbar-width:thin;scrollbar-color:#c7d0df transparent;overscroll-behavior:contain}
#dcb-board-tools .dcb-search .dcb-result{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) 86px 86px;min-height:42px;gap:10px;padding:4px 20px;border-top:1px solid #edf0f5}
#dcb-board-tools .dcb-search .dcb-result:hover{background:var(--wash)}
#dcb-board-tools .dcb-search .dcb-result div{display:flex;align-items:center;gap:9px;min-width:0}
#dcb-board-tools .dcb-search .dcb-result a{font-size:14px;color:var(--ink);text-overflow:ellipsis;white-space:nowrap;overflow:hidden;text-decoration:none}
#dcb-board-tools .dcb-search .dcb-result a:hover{color:var(--accent);text-decoration:underline}
#dcb-board-tools .dcb-search .dcb-result button{background:transparent;border:0;flex:none;color:var(--muted);padding:0;width:26px;height:30px;font:20px/1 system-ui}
#dcb-board-tools .dcb-search .dcb-result button:hover,#dcb-board-tools .dcb-search .dcb-result [data-saved]{color:#be7609}
#dcb-board-tools .dcb-search .dcb-result span{font-size:12px;font-variant-numeric:tabular-nums;color:var(--muted);text-align:right}
#dcb-board-tools .dcb-search .dcb-tools-scroll p{padding:26px 12px;text-align:center;color:var(--muted)}
@container (max-width:600px){
  #dcb-board-tools .dcb-search .dcb-result{grid-template-columns:minmax(0,1fr) auto auto;padding-inline:10px;gap:6px}
  #dcb-board-tools .dcb-search .dcb-query-bar input{flex-basis:60%}
  #dcb-board-tools .dcb-search .dcb-result a{font-size:13px}
}`);
    if(media.length) css.push('html:not([data-dcb-show-media]) :is(.write_div,.cmt_list,.dcbpv-article,.dcbpv-comment-body,#dcb-preview-lite) :is('+media.join(',')+'){display:none!important}');
    if(stealth) css.push(':is(.gall_writer,.ub-writer,.dcbpv-writer,.dcbpv-comment-meta){visibility:hidden!important}');
    if(focus) css.push('.right_content,#gall_top_recom,.issuebox{display:none!important}');
    if(saved==='night') css.push('body,.write_div,.gall_list,.gall_list td,.gall_list td a,.cmt_list,.usertxt{background:#141922!important;color:#dce4f4!important}');
    ['.title_subject,.gall_tit a','.write_div,.write_div p','.usertxt,.dcbpv-comment-body'].forEach((selector,i)=>{
      if(Number.isInteger(sizes[i]) && sizes[i]>=10 && sizes[i]<=32) css.push(selector+'{font-size:'+sizes[i]+'px!important}');
    });
    if(/^#[a-f0-9]{6}$/i.test(conf.badgeColor)) css.push('.dcb-uid-badge,.dcb-uid-value{color:'+conf.badgeColor+'!important}');
    const badges={'아이디':'.dcb-uid-badge','메모':'.dcb-user-memo-trigger','통신사':'.dc-member-ip-chip'};
    for(const [name,color] of [['메모',conf.memoColor],['통신사',conf.providerColor]]){
      if(/^#[a-f0-9]{6}$/i.test(color)) css.push('.dcb-writer-tools>'+badges[name]+'{color:'+color+'!important}');
    }
    if(conf.badgeOrder && schema.valid('badgeOrder',conf.badgeOrder)){
      conf.badgeOrder.split(',').forEach((name,i)=>css.push('.dcb-writer-tools>'+badges[name.trim()]+'{order:'+(i-3)+'!important}'));
    }else if(conf.badgeFirst) css.push('.dcb-writer-tools>.dcb-uid-badge{order:-10!important}');
    css.push('[data-dcb-similar],[data-dcb-paused]{display:none!important}',
      '#dcb-media-info{margin:auto;padding:16px;border:1px solid #939db2;border-radius:6px;font:14px/1.8 system-ui;max-width:min(420px,85vw);overflow-wrap:anywhere}',
      '#dcb-media-info button{padding:4px 8px;margin:8px 6px 0 0;border:1px solid #939db2;border-radius:4px;cursor:pointer}',
      '[data-dcb-frozen]{max-width:100%;cursor:pointer}');
    if(media.includes('img')) css.push('html:not([data-dcb-show-media]) [data-dcb-frozen]{display:none!important}');
    style.textContent=css.join('\n');
    if(saved==='night') style.dataset.dcbNight='';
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
    if (list && (conf.boardSearch || conf.boardBookmarks)) searchPanel(panel,{...conf,screenStealth:stealth},signal);
    if (conf.commentTools) focusNativeComment(signal);
    if (conf.managerTools) managerPanel(panel,signal,conf);
    if(conf.gifControl || conf.dcconInfo || conf.similarImages) inspectMedia(panel,conf,signal);
    if (body && conf.mediaTools && !hideAll && !conf.screenImages) mediaPanel(panel);
    if(panel.childElementCount || conf.managerTools) (body||list)?.before(panel);
  }
  const refresh=()=>cache.get(defaults,apply);
  cache.onChanged.addListener((changes,area)=>{
    if(area==='sync' && keys.some(key=>key in changes) || area==='local' && changes[prefix]) refresh();
  });
  refresh();
})();
