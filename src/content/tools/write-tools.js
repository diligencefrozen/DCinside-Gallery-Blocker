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
  function icon(path){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'16',height:'16',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
    const line=document.createElementNS(svg.namespaceURI,'path');
    line.setAttribute('d',path);
    svg.append(line);
    return svg;
  }
  function button(label,run){
    const b=document.createElement('button');
    b.type='button';
    b.textContent=label;
    const glyph={
      '임시 글 관리':'M3 7h7l2 2h9v11H3z M3 7V4h7l2 2h8v3',
      '양식 적용':'M4 3h16v18H4z M4 9h16 M10 9v12',
      '저장 문구 추가':'M7 5H5v6h5V5H7M10 11q0 5-5 7M17 5h-2v6h5V5h-3M20 11q0 5-5 7'
    }[label];
    if(glyph) b.prepend(icon(glyph));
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
        line.className='dcb-image-line';
        const img=document.createElement('img');
        img.alt=file.name;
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
    summary.prepend(icon('M3 4h18v16H3z M3 17l6-6 5 5 3-3 4 4 M16 8a1.5 1.5 0 1 0 .01 0'));
    const controls=document.createElement('div');
    controls.className='dcb-file-controls';
    controls.append(mode,input,submit);
    section.append(summary,controls,list);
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
    const style=document.createElement('style');
    style.textContent=`#dcb-write-tools{
  --ink:#1d293b;--muted:#57677d;--line:#dfe5ed;--wash:#f5f7fb;--accent:#335ad8;
  display:block;clear:both;box-sizing:border-box;max-width:100%;margin:14px 0 12px;border:1px solid var(--line);border-radius:12px;
  background:#fff;color:var(--ink);font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;
  text-align:left;letter-spacing:-.02em;box-shadow:0 2px 5px #18325308;container-type:inline-size
}
#dcb-write-tools *{box-sizing:border-box;float:none}
#dcb-write-tools .dcb-write-bar,#dcb-write-tools .dcb-write-buttons,#dcb-write-tools .dcb-file-controls{
  display:flex;flex-wrap:wrap;align-items:center;gap:8px
}
#dcb-write-tools .dcb-write-bar{padding:14px 16px;gap:10px}
#dcb-write-tools .dcb-write-bar strong{display:flex;align-items:center;gap:8px;font:650 14px/1.5 system-ui,sans-serif;color:var(--ink)}
#dcb-write-tools svg{color:var(--accent);flex:none}
#dcb-write-tools .dcb-write-bar span{color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
#dcb-write-tools .dcb-write-bar span:empty,#dcb-write-tools .dcb-write-buttons:empty{display:none}
#dcb-write-tools .dcb-write-buttons{margin-left:auto;gap:6px}
#dcb-write-tools :is(button,select),#dcb-write-tools input::file-selector-button{
  margin:0;min-width:0;max-width:100%;height:34px;border:1px solid var(--line);border-radius:7px;background:#fff;
  font:500 13px/1 system-ui,sans-serif;letter-spacing:-.02em;color:var(--ink);cursor:pointer;padding:0 11px
}
#dcb-write-tools button{display:inline-flex;align-items:center;justify-content:center;gap:6px}
#dcb-write-tools .dcb-write-buttons button{background:var(--wash);border-color:transparent}
#dcb-write-tools :is(button,summary):hover{background:#edf3ff;color:var(--accent)}
#dcb-write-tools :is(button,select,summary,input):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
#dcb-write-tools .dcb-drafts:not(:empty){padding:0 16px 12px;max-height:200px;overflow:auto}
#dcb-write-tools .dcb-drafts div,#dcb-write-tools .dcb-image-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}
#dcb-write-tools .dcb-drafts button:first-of-type,#dcb-write-tools .dcb-image-line button:first-of-type{margin-left:auto}
#dcb-write-tools details{border-top:1px solid var(--line)}
#dcb-write-tools summary{display:flex;align-items:center;gap:8px;padding:12px 16px;cursor:pointer;list-style:none;color:var(--muted);border-radius:0 0 12px 12px;font-weight:550}
#dcb-write-tools summary::-webkit-details-marker{display:none}
#dcb-write-tools summary:after{content:"";margin-left:auto;margin-right:4px;width:7px;height:7px;border-right:1.6px solid currentColor;border-bottom:1.6px solid currentColor;transform:rotate(45deg)}
#dcb-write-tools details[open] summary:after{transform:rotate(225deg)}
#dcb-write-tools .dcb-file-controls{padding:4px 16px 16px;gap:10px}
#dcb-write-tools input[type=file]{flex:1 1 200px;padding:0;border:0;min-width:0;height:auto;max-width:100%;font:12px system-ui;color:var(--muted);background:transparent}
#dcb-write-tools input::file-selector-button{margin-right:8px;color:var(--accent);background:#f1f5ff;border-color:transparent}
#dcb-write-tools .dcb-file-controls button{background:var(--accent);color:white;border:0}
#dcb-write-tools button:disabled{background:var(--wash);color:#778497;cursor:default}
#dcb-write-tools .dcb-image-line{margin-inline:16px;color:var(--muted)}
#dcb-write-tools .dcb-image-line img{width:62px;height:54px;object-fit:contain;border-radius:6px;background:var(--wash)}
#dcb-write-tools+.note-editor{border-radius:10px;border:1px solid #d7dee8;box-shadow:0 2px 6px #19305408}
#dcb-write-tools+.note-editor:focus-within{border-color:#89a7ee;box-shadow:0 0 0 3px #335ad80c}
#dcb-write-tools+.note-editor .note-toolbar{border-radius:10px 10px 0 0;background:#f6f8fb;border-bottom-color:#dfe5ed}
#dcb-write-tools+.note-editor .note-editable{padding:20px}
@container (max-width:640px){#dcb-write-tools .dcb-write-buttons{margin:0;flex-basis:100%}#dcb-write-tools .dcb-write-bar{gap:8px}#dcb-write-tools .dcb-write-buttons button{padding:0 8px;font-size:12px}}`;
    const bar=document.createElement('div'),actions=document.createElement('div'),title=document.createElement('strong');
    bar.className='dcb-write-bar';
    actions.className='dcb-write-buttons';
    title.append(icon('M4 20l4-1L21 6l-3-3L5 16z M14 7l3 3 M12 20h9'),'글쓰기 도구');
    bar.append(title,count,status,actions);
    root.append(style,bar);
    const content=()=>editor.matches('textarea')?editor.value:editor.innerText;
    const replace=(title,text,tree)=>{
      const formatted=conf.draftFormat && tree && !editor.matches("textarea") && restoreFormat(tree);
      if ((subject.value.trim() || content().trim() || editor.querySelector('img,video,iframe')) &&
          !confirm('현재 제목과 본문을 '+(formatted?'기본 서식으로':'일반 텍스트로')+' 교체할까요? 첨부물은 복원되지 않습니다.')) return false;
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
      list.className='dcb-drafts';
      root.append(list);
      const drafts=button('임시 글 관리',async()=>{
        if(list.hasChildNodes()){
          list.replaceChildren();
          drafts.setAttribute('aria-expanded','false');
          return;
        }
        drafts.setAttribute('aria-expanded','true');
        const keys=local.getKeys?await local.getKeys():Object.keys(await local.get(null));
        const data=await local.get(keys.filter(k=>k.startsWith(prefix)));
        list.replaceChildren();
        for(const [id,draft] of Object.entries(data).sort((a,b)=>b[1].at-a[1].at)){
          const line=document.createElement('div');
          line.append(new Date(draft.at).toLocaleString()+' · '+draft.title.slice(0,60),
            button('복원',()=>{
              if(replace(draft.title,draft.text,draft.format)===false) return;
              list.replaceChildren();
              drafts.setAttribute('aria-expanded','false');
            }),button('삭제',async()=>{
              if(!confirm('이 임시 글을 삭제할까요?')) return;
              if(id===key){clearTimeout(timer);dirty=false;}
              await local.remove(id);
              line.remove();
            }));
          list.append(line);
        }
        if (!list.childElementCount) list.textContent='이 갤러리에 저장된 글이 없습니다.';
      });
      drafts.setAttribute('aria-expanded','false');
      actions.append(drafts);
      window.addEventListener('pagehide',save,{signal});
    }
    if(conf.writeTemplate) actions.append(button('양식 적용',async()=>{
      const data=await local.get('dcbWriting');
      if(data.dcbWriting?.title || data.dcbWriting?.body) replace(data.dcbWriting.title,data.dcbWriting.body);
      else status.textContent='설정에서 글 양식을 먼저 저장하세요.';
    }),button('저장 문구 추가',async()=>{
      const data=await local.get('dcbWriting');
      if(!data.dcbWriting?.phrase){status.textContent='설정에서 문구를 먼저 저장하세요.';return;}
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
