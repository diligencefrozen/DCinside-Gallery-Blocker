// Keep the site's nodes, state and listeners intact, including late additions.
(() => {
  const scope = {
    'www.dcinside.com':['hideMainEnabled','removeSelectors','main'],
    'gall.dcinside.com':['hideGallEnabled','removeSelectorsGall','gall'],
    'search.dcinside.com':['hideSearchEnabled','removeSelectorsSearch','search']
  }[location.hostname];
  if (!scope || globalThis.__DCB_AREA_CLEANER__) return;
  globalThis.__DCB_AREA_CLEANER__ = true;
  const [toggle,list,area] = scope;
  const cache = globalThis.DCBRuntimeSettingsCache;
  const style = document.createElement('style');
  style.id = 'dcb-'+area+'-clean-style';
  let revision = 0;
  function apply() {
    const ticket = ++revision;
    cache.get({[toggle]:true,[list]:[]},settings=>{
      if (ticket !== revision) return;
      const rules = [];
      if (settings[toggle] && Array.isArray(settings[list])) {
        for (const selector of settings[list]) {
          if (typeof selector !== 'string' || /[{}]|\/\*/.test(selector)) continue;
          try {
            document.createDocumentFragment().querySelector(selector);
            rules.push(selector+'{display:none!important}');
          } catch { /* Ignore only the invalid selector. */ }
        }
      }
      if (!rules.length) { style.remove(); return; }
      style.textContent = rules.join('\n');
      if (!style.isConnected) (document.head || document.documentElement).append(style);
    });
  }
  (cache.onChanged || chrome.storage.onChanged).addListener((changes,area)=>{
    if (area==='sync' && (changes[toggle] || changes[list])) apply();
  });
  apply();
})();
