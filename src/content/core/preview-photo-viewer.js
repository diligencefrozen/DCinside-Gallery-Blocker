(() => {
  'use strict';
  if (globalThis.DCBPhotoViewer) return;
  const sources = new WeakMap();
  const media = 'img,video.dcbpv-animated-media';
  let active;

  function prepare(article, isPhoto) {
    for (const item of article.querySelectorAll(media)) {
      if (!isPhoto(item) || item.closest('button,[contenteditable],.dcibx-notice,#spoiler_warning,.spoiler-inner,.spoiler_inner')) {
        sources.delete(item);
        continue;
      }
      if (item.closest('a')) {
        sources.set(item,article);
        continue;
      }
      if (!sources.has(item)) {
        item.tabIndex = 0;
        item.setAttribute('role','button');
        item.setAttribute('aria-label',item.alt ? item.alt+' 확대' : '사진 확대');
        item.style.cursor = 'zoom-in';
      }
      sources.set(item,article);
    }
  }

  function visible(item, article) {
    if (globalThis.DCBPreviewImageAllowed?.(item) === false) return false;
    if (!item.isConnected || !article.contains(item) || sources.get(item)!==article ||
        item.closest('[hidden],button,.dcibx-blur,.dcbpv-filter-hidden,[data-dcb-hidden="1"],[data-dcbpv-filter-pending],.dcbpv-dccon')) return false;
    const url = item.currentSrc || item.src;
    return /^https?:\/\//i.test(url) && item.getClientRects().length && getComputedStyle(item).visibility==='visible' &&
      item.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  }

  function close() {
    if (!active) return;
    const {dialog,observer,opener} = active;
    active = null;
    observer.disconnect();
    dialog.querySelector('video')?.pause();
    dialog.close();
    dialog.remove();
    if (opener.isConnected) opener.focus({preventScroll:true});
  }

  function open(opener) {
    const article = sources.get(opener);
    if (active || !article || opener.closest('a') || !visible(opener,article)) return false;
    const dialog = document.createElement('dialog');
    dialog.dataset.dcbOwned = 'photo-viewer';
    dialog.setAttribute('aria-label','사진 보기');
    dialog.innerHTML = `
      <style>
        dialog[data-dcb-owned="photo-viewer"]{position:fixed;inset:0;margin:auto;width:96vw;height:94dvh;max-width:96vw;max-height:94dvh;background:#101318;color:white;padding:0;border:0;border-radius:8px;overflow:hidden;font:14px system-ui}
        dialog[data-dcb-owned="photo-viewer"][open]{display:flex;flex-direction:column}
        dialog[data-dcb-owned="photo-viewer"]::backdrop{background:#000c}
        dialog[data-dcb-owned="photo-viewer"] nav{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;padding:10px}
        dialog[data-dcb-owned="photo-viewer"] :is(button,a){box-sizing:border-box;font:inherit;color:white;background:#273345;border:1px solid #526176;border-radius:6px;padding:6px 10px;cursor:pointer;text-decoration:none}
        dialog[data-dcb-owned="photo-viewer"] button:disabled{opacity:.45;cursor:default}
        dialog[data-dcb-owned="photo-viewer"] :focus-visible{outline:2px solid #81bfff}
        dialog[data-dcb-owned="photo-viewer"] main{flex:1;overflow:auto;overscroll-behavior:contain}
        dialog[data-dcb-owned="photo-viewer"] main > *{display:block;margin:auto;max-width:none;height:auto}
      </style>
      <nav aria-label="사진 조작">
        <button type="button" name="prev" aria-label="이전 사진">‹</button>
        <span role="status"></span>
        <button type="button" name="next" aria-label="다음 사진">›</button>
        <button type="button" name="out" aria-label="축소">−</button>
        <button type="button" name="fit">너비 맞춤</button>
        <button type="button" name="in" aria-label="확대">＋</button>
        <a target="_blank" rel="noopener noreferrer">원본 보기</a>
        <button type="button" name="block">이미지 차단</button>
        <button type="button" name="close" autofocus>닫기</button>
      </nav>
      <main tabindex="0" aria-label="확대된 사진"></main>`;
    const stage = dialog.querySelector('main');
    const link = dialog.querySelector('a');
    const controls = Object.fromEntries([...dialog.querySelectorAll('button')].map(button=>[button.name,button]));
    let current = opener;
    let zoom = 1;
    function scale(value) {
      zoom = Math.max(0.25,Math.min(4,value));
      stage.firstElementChild.style.width = (zoom*100)+'%';
      controls.out.disabled = zoom <= 0.25;
      controls.in.disabled = zoom >= 4;
      controls.fit.title = Math.round(zoom*100)+'%';
    }
    function show(step) {
      const photos = [...article.querySelectorAll(media)].filter(item=>visible(item,article));
      const index = photos.indexOf(current);
      if (index < 0) return close();
      if (!photos[index+step]) return;
      current = photos[index+step];
      const copy = document.createElement(current.localName);
      if (copy.localName === 'video') {
        copy.muted = true;
        copy.loop = true;
        copy.autoplay = !matchMedia('(prefers-reduced-motion: reduce)').matches;
        copy.controls = !copy.autoplay;
      } else copy.alt = current.alt;
      link.href = copy.src = current.currentSrc || current.src;
      stage.querySelector('video')?.pause();
      stage.replaceChildren(copy);
      scale(1);
      stage.scrollTo(0,0);
      controls.prev.disabled = index+step === 0;
      controls.next.disabled = index+step === photos.length-1;
      controls.block.hidden = !globalThis.DCBPreviewImageAction?.(current);
      dialog.querySelector('[role=status]').textContent = (index+step+1)+' / '+photos.length;
    }
    controls.prev.onclick = ()=>show(-1);
    controls.next.onclick = ()=>show(1);
    controls.in.onclick = ()=>scale(zoom*1.25);
    controls.out.onclick = ()=>scale(zoom/1.25);
    controls.fit.onclick = ()=>scale(1);
    controls.close.onclick = close;
    controls.block.onclick = event=>{
      if (!event.isTrusted || !visible(current,article)) return;
      const action = globalThis.DCBPreviewImageAction?.(current);
      close();
      action?.click();
    };
    dialog.addEventListener('cancel',event=>{event.preventDefault();close()});
    dialog.addEventListener('keydown',event=>{
      event.stopPropagation();
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      const key = {ArrowLeft:'prev',ArrowRight:'next',Escape:'close','+':'in','-':'out','0':'fit'}[event.key];
      if (!key || !Object.hasOwn(controls,key)) return;
      event.preventDefault();
      if (!event.repeat) controls[key].click();
    });
    const observer = new MutationObserver(()=>{
      if (!visible(current,article) || (current.currentSrc || current.src)!==link.href) close();
    });
    observer.observe(article,{subtree:true,childList:true,attributes:true,attributeFilter:['src','class','style','hidden','data-ibx-peek','data-dcbpv-filter-pending']});
    active = {dialog,observer,opener};
    document.body.append(dialog);
    dialog.showModal();
    show(0);
    return true;
  }
  globalThis.DCBPhotoViewer = Object.freeze({prepare,open,close});
})();
