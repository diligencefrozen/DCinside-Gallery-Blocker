// The options page is one scrollable document. Animate only the requested card.
const DCBSettingsMotion = (() => {
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const entering = new Set();
  const folding = new Map();
  let enabled = true;
  let pending;
  const reduced = () => !enabled || media.matches;
  function stopReveal() {
    pending?.disconnect();
    pending = null;
    for (const animation of entering) animation.cancel();
    entering.clear();
  }
  function sync() {
    document.documentElement.classList.toggle('dcb-no-motion', reduced());
    if (!reduced()) return;
    stopReveal();
    for (const state of folding.values()) state.finish();
  }
  function enter(node, delay, distance) {
    const animation = node.animate([
      {opacity: .65, transform: 'translateY(' + distance + 'px)'},
      {}
    ], {duration: 150, delay, easing: 'ease-out', fill: 'backwards'});
    entering.add(animation);
    animation.onfinish = () => entering.delete(animation);
  }
  function reveal(card) {
    stopReveal();
    if (reduced()) return;
    // Start near arrival, including long jumps. Cancel on a second selection.
    const observer = pending = new IntersectionObserver(entries => {
      if (pending !== observer || !entries.some(entry => entry.isIntersecting)) return;
      stopReveal();
      enter(card, 0, 5);
      const rows = [...card.children].filter(node => node.getClientRects().length &&
        !node.matches('h1,h2,style,script,dialog'));
      rows.forEach((row, i) => enter(row, Math.min(i, 4) * 30, 3));
    }, {rootMargin: '-10% 0px -55% 0px'});
    observer.observe(card);
  }

  document.addEventListener('click', event => {
    const summary = event.target.closest('details > summary');
    if (!summary || reduced() || event.defaultPrevented ||
        event.target.closest('a,button,label,input,select')) return;
    const details = summary.parentElement;
    event.preventDefault();
    const previous = folding.get(details);
    const open = !(previous?.open ?? details.open);
    const start = details.getBoundingClientRect().height;
    previous?.animation.cancel();
    details.open = open;
    const end = details.getBoundingClientRect().height;
    details.open = true;
    const animation = details.animate([
      {height: start + 'px', overflow: 'hidden', boxSizing: 'border-box'},
      {height: end + 'px', overflow: 'hidden', boxSizing: 'border-box'}
    ], {duration: 170, easing:'ease-out'});
    const finish = () => {
      if (folding.get(details)?.animation !== animation) return;
      folding.delete(details);
      details.open = open;
      animation.cancel();
    };
    animation.onfinish = finish;
    folding.set(details, {animation, open, finish});
  });
  media.addEventListener('change', sync);
  sync();
  return {reduced, reveal, setEnabled(value) { enabled = value; sync(); }};
})();
