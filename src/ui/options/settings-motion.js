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
    animation.oncancel = animation.onfinish = () => entering.delete(animation);
  }
  function stagger(rows) {
    const visible = rows.filter(node => !node.matches('h1,h2,style,script,dialog,summary') &&
      node.getClientRects().length);
    visible.forEach((row,i)=>enter(row,Math.min(i,4)*30,3));
  }
  function show(node, display) {
    const previous=folding.get(node);
    if (previous && previous.display === display) return;
    previous?.finish();
    if (node.style.display===display) return;
    const opening=display!=='none';
    if (opening) node.style.display=display;
    const rect=node.getBoundingClientRect();
    if (reduced() || document.readyState!=='complete' || rect.bottom<=0 || rect.top>=innerHeight || !rect.height) {
      node.style.display=display;
      return;
    }
    const animation=node.animate([
      {opacity:0,transform:'translateY(-3px)',height:'0px',overflow:'hidden'},
      {opacity:1,transform:'none',height:rect.height+'px',overflow:'hidden'}
    ],{duration:150,direction:opening?'normal':'reverse',easing:'ease-out'});
    const finish=()=>{
      if (folding.get(node)?.animation!==animation) return;
      folding.delete(node);
      node.style.display=display;
      animation.cancel();
    };
    folding.set(node,{animation,finish,display});
    animation.onfinish=finish;
  }
  function reveal(card) {
    stopReveal();
    if (reduced()) return;
    // Start near arrival, including long jumps. Cancel on a second selection.
    const observer = pending = new IntersectionObserver(entries => {
      if (pending !== observer || !entries.some(entry => entry.isIntersecting)) return;
      stopReveal();
      enter(card, 0, 5);
      stagger([...card.children].flatMap(node=>{
        const rows=node.querySelectorAll(':scope > .setting-row');
        return rows.length>1 ? [...rows] : [node];
      }));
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
    if (open) stagger([...details.children]);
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
  return {reduced, reveal, show, setEnabled(value) { enabled = value; sync(); }};
})();
