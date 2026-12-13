(() => {
  'use strict';
  const cache = globalThis.DCBRuntimeSettingsCache;
  if (!cache || globalThis.__DCB_REPEAT_COMMENTS__) return;
  globalThis.__DCB_REPEAT_COMMENTS__ = true;

  const schema = globalThis.DCBSettingsSchema;
  const {repeatCommentsEnabled=false,repeatCommentsCount=3,repeatCommentsLength=5} = schema?.defaults || {};
  const defaults = {repeatCommentsEnabled,repeatCommentsCount,repeatCommentsLength};
  const lists = '.cmt_list, #dcb-preview-overlay .dcbpv-comment-list, #dcb-preview-lite .dcbpv-comment-list';
  const bodies = '.cmt_txtbox .usertxt, .reply_txtbox .usertxt, .dcbpv-comment-item > .dcbpv-comment-body';
  const folded = new Map();
  let expanded = new WeakMap();
  let settings = defaults;
  let frame = 0;
  let style;

  function commentText(body) {
    if (!body.querySelector('br')) return body.textContent.trim();
    const copy = body.cloneNode(true);
    copy.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
    return copy.textContent.trim();
  }

  function restore(body) {
    folded.get(body)?.remove();
    folded.delete(body);
    body.classList.remove('dcb-repeat-folded');
  }

  function fold(body, count) {
    let button = folded.get(body);
    if (!button || button.previousElementSibling !== body) {
      button?.remove();
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'dcb-repeat-toggle';
      button.dataset.dcbOwned = 'repeat-comment';
      button.addEventListener('click', event => {
        event.stopPropagation();
        expanded.set(body, commentText(body));
        restore(body);
      });
      body.after(button);
      folded.set(body, button);
    }
    const label = '같은 댓글 ' + count + '개 · 이 댓글 펼치기';
    if (button.textContent !== label) button.textContent = label;
    if (!body.classList.contains('dcb-repeat-folded')) body.classList.add('dcb-repeat-folded');
  }

  function scan() {
    frame = 0;
    const next = new Map();
    for (const list of document.querySelectorAll(lists)) {
      const groups = new Map();
      for (const body of list.querySelectorAll(bodies)) {
        if (body.closest(lists) !== list || body.closest('.write_div,.dcbpv-article,.deleted,.del,.dcbpv-filter-hidden,[hidden],[data-dcb-hidden="1"]')) continue;
        if (body.querySelector('img,video,audio,iframe,button,input,textarea,.txtcon,.dccon,.reply_list')) continue;
        const row = body.closest('.dcbpv-comment-item,li');
        if (!row || !body.parentElement.getClientRects().length || !row.getClientRects().length) continue;
        if (!folded.has(body) && !body.getClientRects().length) continue;
        const text = commentText(body);
        if (Array.from(text).length < settings.repeatCommentsLength) continue;
        if (!groups.has(text)) groups.set(text, []);
        groups.get(text).push(body);
      }
      for (const [text, matches] of groups) {
        if (matches.length < settings.repeatCommentsCount) continue;
        for (const body of matches.slice(1)) {
          if (expanded.get(body) !== text) next.set(body, matches.length);
        }
      }
    }
    for (const body of folded.keys()) if (!next.has(body)) restore(body);
    for (const [body, count] of next) fold(body, count);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(scan);
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      const target = record.target.parentElement;
      if (record.target.closest?.(lists) || target?.closest(lists) ||
          [...record.addedNodes, ...record.removedNodes].some(node => node.matches?.('.cmt_list,.dcbpv-comment-list') ||
            node.querySelector?.('.cmt_list,.dcbpv-comment-list'))) {
        schedule();
        return;
      }
    }
  });

  function apply(values) {
    const valid = (value, min, max, fallback) => Number.isInteger(value) && value >= min && value <= max ? value : fallback;
    settings = schema ? schema.normalizePatch(values) : {
      repeatCommentsCount: valid(values.repeatCommentsCount, 2, 10, 3),
      repeatCommentsLength: valid(values.repeatCommentsLength, 1, 50, 5)
    };
    expanded = new WeakMap();
    if (values.repeatCommentsEnabled !== true) {
      observer.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      for (const body of folded.keys()) restore(body);
      style?.remove();
      return;
    }
    if (!style?.isConnected) {
      style = document.createElement('style');
      style.textContent = `
        .dcb-repeat-folded:has(+ .dcb-repeat-toggle){display:none!important}
        button.dcb-repeat-toggle{background:transparent;color:inherit;font:inherit;cursor:pointer;border:1px solid currentColor;border-radius:4px;padding:3px 8px}
        button.dcb-repeat-toggle:focus-visible{outline:2px solid #6366f1;outline-offset:2px}`;
      document.documentElement.append(style);
      // Both preview roots are siblings of body, including late comment pages.
      observer.observe(document.documentElement, {childList:true, subtree:true, characterData:true, attributes:true,
        attributeFilter:['class','hidden','style','data-dcb-hidden']});
    }
    schedule();
  }
  cache.onChanged.addListener((changes, area) => {
    if (area === 'sync' && Object.keys(defaults).some(key => Object.hasOwn(changes,key))) cache.get(defaults, apply);
  });
  cache.get(defaults, apply);
})();
