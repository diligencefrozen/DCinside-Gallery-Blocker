(() => {
  'use strict';
  const el=id=>document.getElementById(id);
  const schema=globalThis.DCBSettingsSchema;
  const scope=()=>el('profileType').value+el('profileId').value.trim();
  const label=key=>document.querySelector('label[for="'+key+'"]')?.textContent || el(key)?.closest('.setting-row')?.querySelector('.setting-copy')?.firstElementChild?.textContent;
  const toggles=schema.profileKeys.filter(key=>typeof schema.defaults[key]==='boolean' && label(key));
  const presets={
    normal:{screenStealth:false,screenFocus:false,managerTools:false},
    focus:{screenStealth:false,screenFocus:true,managerTools:false},
    stealth:{screenStealth:true,screenFocus:false,managerTools:false},
    role:{screenStealth:false,screenFocus:false,managerTools:true}
  };
  const option=el('profileOption');
  for(const key of toggles) option.add(new Option(label(key),key));
  option.value='screenFocus';
  const read=async()=>schema.normalize('galleryOverrides',(await chrome.storage.sync.get('galleryOverrides')).galleryOverrides||{});
  async function render(){
    const profiles=await read();
    const list=el('profileList');
    list.replaceChildren();
    for(const [name,patch] of Object.entries(profiles)){
      const li=document.createElement('li');
      const button=document.createElement('button');
      button.textContent=name;
      button.onclick=()=>{
        el('profileType').value=name.slice(0,name.lastIndexOf('/')+1);
        el('profileId').value=name.slice(name.lastIndexOf('/')+1);
      };
      li.append(button,' ',Object.entries(patch).map(([key,value])=>(label(key)||key)+' '+(value===true?'켬':value===false?'끔':value)).join(', '));
      list.append(li);
    }
  }
  async function save(action){
    const name=scope(), status=el('profileStatus');
    if(!schema.validScope(name)) {status.textContent='갤러리 ID를 확인하세요.';return;}
    const profiles=await read();
    const patch={...profiles[name]};
    if(action==='preset'){
      const preset=el('profilePreset').value;
      if(preset==='role' && el('profileType').value==='/'){status.textContent='마이너·미니·인물 갤러리에서만 쓸 수 있습니다.';return;}
      Object.assign(patch,presets[preset]);
    }else if(action==='capture'){
      const values=await chrome.storage.sync.get(schema.profileKeys);
      for(const key of schema.profileKeys) patch[key]=values[key]??schema.defaults[key];
    }else if(action==='toggle'){
      const key=option.value;
      if(el('profileValue').value==='global') delete patch[key];
      else patch[key]=el('profileValue').value==='on';
    }
    if(action==='remove' || !Object.keys(patch).length) delete profiles[name];
    else profiles[name]=patch;
    try{
      if(!schema.valid('galleryOverrides',profiles)) throw Error();
      await chrome.storage.sync.set({galleryOverrides:profiles});
      status.textContent='저장했습니다. 갤러리별 화면 설정이 켜져 있을 때 적용됩니다.';
      await render();
    }catch{status.textContent='저장하지 못했습니다. 프로필 크기나 개수를 줄여 주세요.';}
  }
  for(const button of document.querySelectorAll('[data-profile-action]')) button.onclick=()=>save(button.dataset.profileAction);
  const labs=el('labControls');
  function refreshLabs(){
    for(const input of labs.querySelectorAll('input')) input.checked=el(input.dataset.setting).checked;
  }
  for(const key of ['previewSplit','previewTabs','previewContinuous','automaticSearch','similarImages','backgroundMonitor','conditionalEnabled']){
    const source=el(key);
    if(!source) continue;
    const row=document.createElement('label'),input=document.createElement('input');
    row.className='setting-row';
    input.type='checkbox';
    input.dataset.setting=key;
    input.onchange=()=>{if(source.checked!==input.checked) source.click();refreshLabs();};
    const toggle=document.createElement('span'),slider=document.createElement('span');
    toggle.className='switch';
    slider.className='slider';
    toggle.append(input,slider);
    row.append(label(key),toggle);
    labs.append(row);
  }
  labs.parentElement.addEventListener('toggle',refreshLabs);
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='sync') return;
    if(changes.galleryOverrides) render();
    if(labs.parentElement.open) setTimeout(refreshLabs,0);
  });
  render();
})();
