(() => {
  const root=document.getElementById('ruleEditor');
  const {ruleFields,ruleActions,ruleMatch,valid}=DCBSettingsSchema;
  const byId=id=>root.querySelector('#'+id);
  const conditions=byId('ruleConditions');
  const status=byId('ruleStatus');
  const name=byId('ruleName');
  const until=byId('ruleUntil');
  let rules=[], undo, editing=-1;
  function select(labels,label,value) {
    const field=document.createElement('select');
    field.setAttribute('aria-label',label);
    for(const [key,text] of Object.entries(labels)) field.add(new Option(text,key));
    if (value) field.value=value;
    return field;
  }
  const mode=select({and:'모두 충족 (AND)',or:'하나 이상 (OR)'},'조건 조합');
  const action=select(ruleActions,'처리 방법');
  byId('ruleChoices').append(mode,action);
  function add({field='title',op='has',value=''}={}) {
    if (conditions.childElementCount>=10) return;
    const row=document.createElement('div');
    row.className='row';
    const input=document.createElement('input');
    input.type='text';
    input.value=value;
    input.maxLength=100;
    input.placeholder='조건 값';
    const remove=document.createElement('button');
    remove.type='button';
    remove.textContent='삭제';
    remove.onclick=()=>row.remove();
    row.append(select(ruleFields,'조건',field),select({has:'포함',eq:'일치',min:'이상',similar:'유사 문장'},'비교',op),input,remove);
    conditions.append(row);
  }
  function load(i=-1){
    editing=i;
    const rule=rules[i];
    name.value=rule?.name||'';
    mode.value=rule?.mode||'and';
    action.value=rule?.action||'blur';
    until.value=rule?.until?new Date(rule.until-new Date(rule.until).getTimezoneOffset()*60000).toISOString().slice(0,16):'';
    conditions.replaceChildren();
    (rule?.conditions || [{}]).forEach(add);
  }
  function current(){
    return {name:name.value.trim(),action:action.value,mode:mode.value,
      until:until.value?new Date(until.value).getTime():0,
      conditions:[...conditions.children].map(row=>{
        const [field,op,value]=row.children;
        return {field:field.value,op:op.value,value:value.value.trim()};
      })};
  }
  function draw(value){
    rules=DCBSettingsSchema.normalize('conditionalRules',value);
    byId('ruleList').replaceChildren(...rules.map((rule,i)=>{
      const row=document.createElement('li');
      const edit=document.createElement('button');
      edit.textContent='편집';
      edit.onclick=()=>load(i);
      const remove=document.createElement('button');
      remove.textContent='삭제';
      remove.onclick=()=>save(rules.filter((_,j)=>j!==i));
      row.append(rule.name+' · '+ruleActions[rule.action]+(rule.until && rule.until<Date.now()?' (만료)':''),edit,remove);
      return row;
    }));
    load();
  }
  async function save(next){
    if (!valid('conditionalRules',next)) {
      status.textContent='이름과 조건 값을 확인하세요. 최대 20개, 전체 2,400자까지 저장할 수 있습니다.';
      return;
    }
    const previous=rules;
    try {
      await chrome.storage.sync.set({conditionalRules:next});
      undo=previous;
      byId('ruleUndo').disabled=false;
      draw(next);
      status.textContent='규칙을 저장했습니다.';
    } catch {status.textContent='저장 공간 또는 동기화 상태를 확인하세요.';}
  }
  byId('ruleAdd').onclick=()=>add();
  byId('ruleClear').onclick=()=>load();
  byId('ruleSave').onclick=()=>{
    const next=rules.slice();
    next[editing<0?next.length:editing]=current();
    save(next);
  };
  byId('ruleUndo').onclick=()=>{if (undo) save(undo);};
  byId('ruleTest').onclick=()=>{
    const rule=current();
    if (!valid('conditionalRules',[rule])) {
      status.textContent='이름과 조건 값을 확인하세요.';
      return;
    }
    const facts={};
    for(const part of byId('ruleSample').value.split('|')){
      const i=part.indexOf('=');
      if (i<0) {facts.title=part;continue;}
      const field=part.slice(0,i).trim();
      const key=Object.keys(ruleFields).find(k=>k===field || ruleFields[k].split(' (')[0]===field);
      if (key) facts[key]=part.slice(i+1);
    }
    status.textContent=ruleMatch([{...rule,action:'blur'}],facts)?'조건 일치 · '+ruleActions[rule.action]:'일치하지 않거나 만료된 규칙입니다.';
  };
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area==='sync' && changes.conditionalRules) draw(changes.conditionalRules.newValue);
  });
  chrome.storage.sync.get('conditionalRules').then(data=>draw(data.conditionalRules));
})();
