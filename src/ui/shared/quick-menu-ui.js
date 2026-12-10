/* Quick Menu preferences shared by popup and options. */
(() => {
  "use strict";
  const config=globalThis.DCBQuickMenuConfig, api=globalThis.browser||globalThis.chrome;
  const root=document.getElementById("dcbQuickMenuSettings");
  if(!root || !config || !api?.storage?.sync)return;
  const fields=[...root.querySelectorAll("[data-qm-field]")], list=root.querySelector("[data-qm-actions]"), library=root.querySelector("[data-qm-library]"), status=root.querySelector("[data-qm-status]");
  let prefs=config.normalize(), revision=0, loaded=false, pending=Promise.resolve();
  function renderList(){
    if(!list)return;
    list.replaceChildren();library?.replaceChildren();
    const active=prefs.order.filter(id=>!prefs.hidden.includes(id));
    active.forEach((id,i)=>{
      const row=document.createElement("li"), label=document.createElement("span");label.textContent=config.actions[id];row.append(label);
      const controls=document.createElement("span");controls.className="dcb-qm-order";
      for(const [offset,text] of [[-1,"↑"],[1,"↓"]]){
        const button=document.createElement("button");button.type="button";button.textContent=text;button.disabled=!loaded||i+offset<0||i+offset>=active.length;button.setAttribute("aria-label",config.actions[id]+(offset<0?" 위로":" 아래로"));
        button.addEventListener("click",()=>{const order=[...prefs.order],a=order.indexOf(id),b=order.indexOf(active[i+offset]);[order[a],order[b]]=[order[b],order[a]];save({order});});controls.append(button);
      }
      const remove=document.createElement("button");remove.type="button";remove.textContent="−";remove.title="퀵 메뉴에서 제거";remove.setAttribute("aria-label",config.actions[id]+" 제거");remove.disabled=!loaded;remove.addEventListener("click",()=>save({hidden:[...prefs.hidden,id]}));controls.append(remove);row.append(controls);list.append(row);
    });
    if(!library)return;
    for(const [heading,ids] of [["기본 탐색",Object.keys(config.actions).filter(id=>!config.features[id])],["디시갤 차단기 기능",Object.keys(config.features)]]){
      const title=document.createElement("li");title.className="dcb-qm-library-heading";title.textContent=heading;library.append(title);
      for(const id of ids){const row=document.createElement("li"),label=document.createElement("label"),check=document.createElement("input");check.type="checkbox";check.checked=!prefs.hidden.includes(id);check.disabled=!loaded;label.append(check,document.createTextNode(" "+config.actions[id]));row.append(label);check.addEventListener("change",()=>save({hidden:check.checked?prefs.hidden.filter(x=>x!==id):[...prefs.hidden,id]}));library.append(row);}
    }
  }
  function render(){for(const el of fields){const key=el.dataset.qmField;if(el.type==="checkbox")el.checked=!!prefs[key];else el.value=String(prefs[key]);el.disabled=!loaded;}renderList();}
  function save(patch){if(!loaded)return;prefs=config.normalize({...prefs,...patch});const snapshot=prefs;revision++;render();pending=pending.catch(()=>{}).then(()=>api.storage.sync.set({[config.KEY]:snapshot})).catch(()=>{if(status)status.textContent="설정을 저장하지 못했습니다.";});}
  for(const el of fields)el.addEventListener("change",()=>save({[el.dataset.qmField]:el.type==="checkbox"?el.checked:el.type==="number"||el.type==="range"?Number(el.value):el.value}));
  root.querySelector("[data-qm-reset]")?.addEventListener("click",()=>save(config.defaults));
  api.storage.onChanged?.addListener((changes,area)=>{if(area!=="sync"||!changes[config.KEY])return;revision++;prefs=config.normalize(changes[config.KEY].newValue);loaded=true;render();});
  const rev=revision;render();Promise.resolve(api.storage.sync.get({[config.KEY]:null})).then(data=>{if(rev===revision)prefs=config.normalize(data[config.KEY]);loaded=true;render();}).catch(()=>{if(status)status.textContent="설정을 불러오지 못했습니다.";});
})();
