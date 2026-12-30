// Keep the reflection local to the panel under the pointer.
(() => {
  const allow = matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)');
  const opaque = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const root = document.documentElement;
  const surfaces = '.settings-nav,.card,.popup-home>*,.popup-tab-panel>:is(section,.theme-panel,.font-panel,.user-memo-quick),.quick-toggle-panel,.popup-tabs,.update-notice,dialog';
  const controls = '.ice-grid .row,.discover-item,.settings-nav-list a,.setting-row,.keyword-target-item,#settingsDcRecords fieldset label,.user-block-shortcuts a,button:enabled:not(.discover-item button,#popupBackToTop)';
  let active = null, glint = null, frame, pending;
  function clearGlint() {
    if (!glint) return;
    glint.classList.remove('ice-glint');
    glint.style.removeProperty('--gx');
    glint.style.removeProperty('--gy');
    glint = null;
  }
  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    pending = null;
    clearGlint();
    if (!active) return;
    active.classList.remove('lit');
    active.style.removeProperty('--px');
    active.style.removeProperty('--py');
    active = null;
  }
  // Read layout once per paint, even on high polling rate mice. No idle loop.
  function reflect() {
    frame = 0;
    const {target,clientX,clientY} = pending;
    pending = null;
    if (!target.isConnected) return reset();
    const panel = target.closest(surfaces);
    const control = target.closest(controls);
    const rect = panel?.getBoundingClientRect();
    const box = control?.getBoundingClientRect();
    const x = rect && clientX - rect.left + panel.scrollLeft;
    const y = rect && clientY - rect.top + panel.scrollTop;
    if (active !== panel) reset();
    if (glint !== control) clearGlint();
    if (panel) {
      panel.style.setProperty('--px', Math.round(x) + 'px');
      panel.style.setProperty('--py', Math.round(y) + 'px');
      if (!active) panel.classList.add('lit');
      active = panel;
    }
    if (control && control !== panel) {
      control.style.setProperty('--gx', Math.round(clientX - box.left) + 'px');
      control.style.setProperty('--gy', Math.round(clientY - box.top) + 'px');
      if (!glint) control.classList.add('ice-glint');
      glint = control;
    }
  }
  document.addEventListener('pointermove', event => {
    if (!allow.matches || opaque.matches || event.pointerType === 'touch' ||
        root.classList.contains('dcb-no-motion')) return reset();
    pending = event;
    if (!frame) frame = requestAnimationFrame(reflect);
  }, {passive:true});
  new MutationObserver(() => {
    if (root.classList.contains('dcb-no-motion')) reset();
  }).observe(root,{attributes:true,attributeFilter:['class']});
  window.addEventListener('blur', reset);
  window.addEventListener('resize', reset);
  document.addEventListener('visibilitychange', reset);
  document.addEventListener('pointercancel', reset);
  document.addEventListener('pointerleave', reset);
  document.addEventListener('scroll', reset, {capture:true,passive:true});
  allow.addEventListener('change', reset);
  opaque.addEventListener('change', reset);
})();
