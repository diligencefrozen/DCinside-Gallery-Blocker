// Record only known setting names. No values, URLs or memo contents.
let historyQueue=Promise.resolve();
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='sync') return;
  const keys=Object.keys(changes).filter(key=>Object.hasOwn(DCBSettingsSchema.defaults,key));
  if (!keys.length) return;
  historyQueue=historyQueue.then(async()=>{
    const local=chrome.storage.local;
    if(changes.galleryMonitor && changes.galleryMonitor.newValue!==true) {
      const names=local.getKeys?await local.getKeys():Object.keys(await local.get(null));
      await local.remove(names.filter(k=>k.startsWith('dcbMonitor:')));
    }
    if ((await chrome.storage.sync.get('settingsHistory')).settingsHistory!==true) return;
    const {dcbChanges=[]}=await local.get('dcbChanges');
    await local.set({dcbChanges:[{at:Date.now(),keys},...dcbChanges].slice(0,50)});
  }).catch(()=>{});
});
