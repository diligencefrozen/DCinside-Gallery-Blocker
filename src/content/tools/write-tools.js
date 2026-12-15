(() => {
  'use strict';
  if (globalThis.__DCB_WRITE_TOOLS__) return;
  globalThis.__DCB_WRITE_TOOLS__=true;
  const cache=globalThis.DCBRuntimeSettingsCache;
  const local=chrome.storage.local;
  const gallery=new URLSearchParams(location.search).get('id');
  if (!gallery || !/^[a-z0-9_-]+$/i.test(gallery)) return;
  const prefix='dcbDraft:'+location.pathname.split('board/')[0]+gallery+':';
  const key=prefix+crypto.getRandomValues(new Uint32Array(3)).join('-');
  const defaults={writeGuard:false,draftFormat:false,writeDrafts:false,writeCount:false,writeImages:false,writeTemplate:false,
    imageQuality:85,imageEdge:2048,imageRandom:false};
  let cleanup;
  function button(label,run){
    const b=document.createElement('button');
    b.type='button';
    b.textContent=label;
    b.onclick=ev=>{if(ev.isTrusted) run();};
    return b;
  }
  // Only static JPEG and PNG are re-encoded. Never flatten an animated image.
  async function convert(file,conf,keepType){
    if (!['image/jpeg','image/png'].includes(file.type) || file.size>25*1024*1024) return file;
    const bytes=new DataView(await file.arrayBuffer());
    if (file.type==='image/png'){
      if (bytes.getUint32(0)!==0x89504e47) return file;
      for (let offset=8;offset+12<=bytes.byteLength;offset+=12+bytes.getUint32(offset)){
        if (bytes.getUint32(offset+4)===0x6163544c) return file;
      }
    } else if(bytes.getUint16(0)!==0xffd8) return file;
    const bitmap=await createImageBitmap(file);
    try {
      const ratio=Math.min(1,conf.imageEdge/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio));
      canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      const type=keepType?file.type:'image/webp';
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,type,conf.imageQuality/100));
      if (blob?.type!==type) return file;
      const name=conf.imageRandom?crypto.getRandomValues(new Uint32Array(3)).join(''):file.name.replace(/\.[^.]+$/,'');
      return new File([blob],name+'.'+(type==='image/jpeg'?'jpg':type.slice(6)),{type:blob.type});
    } finally {bitmap.close();}
  }

  function imagePicker(root,conf,signal){
    const input=document.createElement('input');
    input.type='file';
    input.accept='image/jpeg,image/png,image/gif,image/webp';
    input.multiple=true;
    input.setAttribute('aria-label','변환할 이미지 선택');
    const list=document.createElement('div');
    let entries=[],revision=0;
    function reset(){
      revision++;
      for(const item of entries) URL.revokeObjectURL(item.url);
      entries=[];
      list.replaceChildren();
    }
    signal.addEventListener('abort',reset);
    const submit=button('기존 업로더로 보내기',()=>{
      const upload=document.querySelector('#fileupload input[type=file]:enabled');
      if (!upload || (!upload.multiple && entries.length>1)) {
        list.append(' 업로더 또는 다중 선택을 확인하세요. 원본 파일은 유지됩니다.');
        return;
      }
      if (!entries.length || !confirm(entries.length+'개 파일을 디시인사이드 업로더로 보내시겠습니까? 원본 유지 항목의 메타데이터는 제거되지 않습니다.')) return;
      const data=new DataTransfer();
      entries.forEach(entry=>data.items.add(entry.file));
      upload.files=data.files;
      upload.dispatchEvent(new Event('change',{bubbles:true}));
      submit.disabled=true;
    });
    submit.disabled=true;
    function draw(){
      list.replaceChildren();
      entries.forEach(({file,url,original},index)=>{
        const line=document.createElement('div');
        const img=document.createElement('img');
        img.width=76;
        img.src=url;
        const swap=step=>{
          const next=index+step;
          if (!entries[next]) return;
          [entries[index],entries[next]]=[entries[next],entries[index]];
          draw();
        };
        line.append(img,' '+file.name+' · '+original.size+' → '+file.size+' B · '+
          (file===original?'변환 불가 또는 미지원 · 원본 유지':mode.value==='rename'?'이름만 변경 · 메타데이터 유지':file.type.slice(6).toUpperCase()+' · 메타데이터 제거'),
          button('↑',()=>swap(-1)),button('↓',()=>swap(1)),button('빼기',()=>{
            URL.revokeObjectURL(url);
            entries.splice(index,1);
            draw();
            if(!entries.length) submit.disabled=true;
          }));
        list.append(line);
      });
    }
    const mode=document.createElement('select');
    mode.setAttribute('aria-label','이미지 처리 방식');
    mode.add(new Option('WebP 변환 및 메타데이터 제거','webp'));
    mode.add(new Option('JPEG·PNG 형식 유지 및 메타데이터 제거','strip'));
    mode.add(new Option('파일명만 무작위 변경 · 메타데이터 유지','rename'));
    mode.onchange=input.onchange=async()=>{
      reset();
      submit.disabled=true;
      const current=revision;
      const files=[...input.files];
      if(files.length>20 || files.some(f=>!/^image\/(jpeg|png|gif|webp)$/.test(f.type))){
        list.textContent='JPEG, PNG, GIF, WebP만 최대 20개까지 선택하세요.';
        return;
      }
      list.textContent='변환 중…';
      for(const original of files){
        const file=mode.value==='rename'
          ?new File([original],crypto.randomUUID()+'.'+original.type.slice(6),{type:original.type})
          :await convert(original,conf,mode.value==='strip').catch(()=>original);
        if (current!==revision || signal.aborted) return;
        entries.push({file,original,url:URL.createObjectURL(file)});
      }
      draw();
      submit.disabled=!entries.length;
    };
    const section=document.createElement('details'), summary=document.createElement('summary');
    summary.textContent='이미지 변환 및 순서 확인';
    section.append(summary,mode,input,list,submit);
    root.append(section);
  }
  // Persist a small tree of formatting tags. Never serialize attributes,
  // embedded media, hidden fields, scripts or arbitrary editor HTML.
  const formats=new Set(['p','div','br','strong','b','em','i','u','s','strike','ul','ol','li','blockquote','pre','code','h1','h2','h3']);
  function formattedDraft(editor){
    if(editor.matches('textarea') || !editor.querySelector('p,div,br,strong,b,em,i,u,s,strike,ul,ol,blockquote,pre,code,h1,h2,h3')) return;
    let budget=5000;
    function encode(parent,depth){
      if(depth>30) throw Error();
      const parts=[];
      for(const node of parent.childNodes){
        if(--budget<0) throw Error();
        if(node.nodeType===3) parts.push(node.data);
        else if(node.nodeType===1 && !node.matches('input,button,select,textarea,video,audio,iframe,object,script,style,svg,template,[hidden],[contenteditable=false]') && getComputedStyle(node).display!=='none'){
          const children=encode(node,depth+1);
          if(formats.has(node.localName)) parts.push([node.localName,children]);
          else parts.push(...children);
        }
      }
      return parts;
    }
    try{
      const tree=encode(editor,0);
      if(JSON.stringify(tree).length<=250000) return tree;
    }catch{ /* Keep the plain-text fallback for complex posts. */ }
  }
  function restoreFormat(tree){
    let budget=5000;
    function decode(parts,depth){
      if(depth>30 || !Array.isArray(parts)) throw Error();
      const fragment=document.createDocumentFragment();
      for(const part of parts){
        if(--budget<0) throw Error();
        if(typeof part==='string') fragment.append(part);
        else if(Array.isArray(part) && formats.has(part[0])){
          const node=document.createElement(part[0]);
          node.append(decode(part[1],depth+1));
          fragment.append(node);
        }else throw Error();
      }
      return fragment;
    }
    try{return decode(tree,0);}catch{return null;}
  }
  function mount(conf,subject,editor){
    const root=document.createElement('div');
    root.id='dcb-write-tools';
    root.dataset.dcbOwned='write-tools';
    const controller=new AbortController();
    const {signal}=controller;
    const count=document.createElement('span');
    const status=document.createElement('span');
    status.role='status';
    root.append(count,status);
    const content=()=>editor.matches('textarea')?editor.value:editor.innerText;
    const replace=(title,text,tree)=>{
      const formatted=conf.draftFormat && tree && !editor.matches("textarea") && restoreFormat(tree);
      if ((subject.value.trim() || content().trim() || editor.querySelector('img,video,iframe')) &&
          !confirm('현재 제목과 본문을 '+(formatted?'기본 서식으로':'일반 텍스트로')+' 교체할까요? 첨부물은 복원되지 않습니다.')) return;
      subject.value=title;
      if(editor.matches('textarea')) editor.value=text;
      else if(formatted) editor.replaceChildren(formatted);
      else editor.innerText=text;
      editor.dispatchEvent(new Event('input',{bubbles:true}));
    };
    let timer,dirty=false;
    async function save(){
      clearTimeout(timer);
      if (!dirty || !conf.writeDrafts) return;
      const title=subject.value, text=content();
      if(!title.trim() && !text.trim()) return;
      if(text.length>200000) {status.textContent='임시 저장 한도 20만 자 초과';return;}
      try {
        const draft={title,text,at:Date.now()};
        const tree=conf.draftFormat && formattedDraft(editor);
        if(tree) draft.format=tree;
        await local.set({[key]:draft});
        status.textContent=tree?' · 기본 서식 임시 저장됨':' · 일반 텍스트 임시 저장됨';
      } catch { status.textContent=' · 임시 저장 실패'; }
    }
    function update(){
      if(conf.writeCount) count.textContent='본문 '+[...content()].length+'자';
    }
    function input(){
      dirty=true;
      update();
      if(conf.writeDrafts){
        status.textContent=' · 저장 대기';
        clearTimeout(timer);
        timer=setTimeout(save,700);
      }
    }
    for(const node of [subject,editor]) node.addEventListener('input',input,{signal});
    if(conf.writeGuard) window.addEventListener('beforeunload',event=>{
      if(!dirty || (!subject.value.trim() && !content().trim() && !editor.querySelector('img,video,iframe'))) return;
      event.preventDefault();
      event.returnValue=true;
    },{signal});
    if(conf.writeDrafts){
      const list=document.createElement('div');
      root.append(button('임시 글 관리',async()=>{
        const keys=local.getKeys?await local.getKeys():Object.keys(await local.get(null));
        const data=await local.get(keys.filter(k=>k.startsWith(prefix)));
        list.replaceChildren();
        for(const [id,draft] of Object.entries(data).sort((a,b)=>b[1].at-a[1].at)){
          const line=document.createElement('div');
          line.append(new Date(draft.at).toLocaleString()+' · '+draft.title.slice(0,60),
            button('복원',()=>replace(draft.title,draft.text,draft.format)),button('삭제',async()=>{
              if(!confirm('이 임시 글을 삭제할까요?')) return;
              if(id===key){clearTimeout(timer);dirty=false;}
              await local.remove(id);
              line.remove();
            }));
          list.append(line);
        }
        if (!list.childElementCount) list.textContent='이 갤러리에 저장된 글이 없습니다.';
      }),list);
      window.addEventListener('pagehide',save,{signal});
    }
    if(conf.writeTemplate) root.append(button('양식 적용',async()=>{
      const data=await local.get('dcbWriting');
      if(data.dcbWriting) replace(data.dcbWriting.title,data.dcbWriting.body);
    }),button('저장 문구 추가',async()=>{
      const data=await local.get('dcbWriting');
      if(!data.dcbWriting?.phrase) return;
      if(editor.matches('textarea')) editor.value+=data.dcbWriting.phrase;
      else editor.append(document.createTextNode(data.dcbWriting.phrase));
      editor.dispatchEvent(new Event('input',{bubbles:true}));
    }));
    if (conf.writeImages) imagePicker(root,conf,signal);
    update();
    (editor.closest('.note-editor')||editor).before(root);
    return ()=>{controller.abort();clearTimeout(timer);root.remove();};
  }
  function apply(conf){
    cleanup?.();
    if (!conf.writeGuard && !conf.writeDrafts && !conf.writeImages && !conf.writeCount && !conf.writeTemplate) return;
    let dispose;
    const attach=()=>{
      const subject=document.querySelector('input#subject');
      const editor=document.querySelector('.note-editable[contenteditable=true],textarea#memo');
      if(!subject || !editor || document.getElementById('dcb-write-tools')) return;
      dispose?.();
      dispose=mount(conf,subject,editor);
    };
    attach();
    const unsubscribe=globalThis.DCBDomMutationBus?.subscribe('write-tools',records=>{
      if (records.some(record=>record.addedNodes.length) && !document.getElementById('dcb-write-tools')) attach();
    },{types:['childList']});
    cleanup=()=>{unsubscribe?.();dispose?.();};
  }
  cache.get(defaults,apply);
  cache.onChanged.addListener((changes,area)=>{
    if(area==='sync' && Object.keys(defaults).some(k=>changes[k])) cache.get(defaults,apply);
  });
})();
