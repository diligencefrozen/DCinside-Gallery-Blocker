// Keep the reflection local to the panel under the pointer.
(() => {
  const allow = matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)');
  const opaque = matchMedia('(prefers-reduced-transparency: reduce)');
  let active, frame, x, y, targetX, targetY;
  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    active?.classList.remove('lit');
    active = null;
  }
  function reflect() {
    frame = 0;
    if (document.documentElement.classList.contains('dcb-no-motion')) return reset();
    x += (targetX - x) * .32;
    y += (targetY - y) * .32;
    active.style.setProperty('--px', Math.round(x) + 'px');
    active.style.setProperty('--py', Math.round(y) + 'px');
    if (Math.abs(targetX - x) + Math.abs(targetY - y) > 1) frame = requestAnimationFrame(reflect);
  }
  document.addEventListener('pointermove', event => {
    if (!allow.matches || opaque.matches || event.pointerType === 'touch' ||
        document.documentElement.classList.contains('dcb-no-motion')) return reset();
    const panel = event.target.closest('.settings-nav,.card,.popup-home>*,.popup-tab-panel>:is(section,.theme-panel,.font-panel,.user-memo-quick),.quick-toggle-panel');
    if (active !== panel) reset();
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    targetX = event.clientX - rect.left;
    targetY = event.clientY - rect.top;
    if (!active) {
      x = targetX;
      y = targetY;
      active = panel;
      active.classList.add('lit');
    }
    if (!frame) frame = requestAnimationFrame(reflect);
  }, {passive:true});
  document.addEventListener('pointerleave', reset);
  document.addEventListener('scroll', reset, {capture:true,passive:true});
  allow.addEventListener('change', reset);
  opaque.addEventListener('change', reset);
})();
