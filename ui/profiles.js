'use strict';

// Comparison and import previews use the same rule semantics. + and − always
// describe the change from the first profile to the second.
const profileFields={
  double:local('双击间隔','Double-tap interval','二度押しの間隔'),
  hold:local('长按时长','Hold time','長押し時間'),
  whitelist:exceptLabel(),
  source:local('游戏来源','Game source','ゲームの出所'),
  noReplay:local('仅物理输入','Physical input only','物理入力のみ')
};
const profileChord=id=>keysOf(id).join('+');
const profileTitle=name=>name.trim().toLowerCase();

function profileDiff(old,item,rulesOnly=false){
  const rows=[];
  const describe=(part,id)=>[profileChord(id),tr(part.flex.includes(id)?'包含匹配':'精确匹配'),tr(modes[ruleMode(part,id)])].join(' · ');
  const was=new Set(old.selected),now=new Set(item.selected);
  for(const id of new Set([...was,...now])){
    if(!now.has(id))rows.push('− '+describe(old,id));
    else if(!was.has(id))rows.push('+ '+describe(item,id));
    else if(ruleMode(old,id)!==ruleMode(item,id)||old.flex.includes(id)!==item.flex.includes(id)){
      rows.push(describe(old,id)+' → '+describe(item,id));
    }
  }
  for(const id of old.whitelist??[])if(!item.whitelist?.includes(id))rows.push('− '+profileFields.whitelist+' · '+profileChord(id));
  for(const id of item.whitelist??[])if(!old.whitelist?.includes(id))rows.push('+ '+profileFields.whitelist+' · '+profileChord(id));
  if(rulesOnly)return rows;
  for(const [field,label,fallback] of [['double_ms',profileFields.double,400],['hold_ms',profileFields.hold,800]]){
    const left=old[field]??fallback,right=item[field]??fallback;
    if(left!==right)rows.push(label+' · '+left+' → '+right+' ms');
  }
  if(!!old.disabled!==!!item.disabled)rows.push(item.disabled?'▶ → ⏸':'⏸ → ▶');
  if(old.source_id!==item.source_id)rows.push(profileFields.source+' · '+(old.source_id||'—')+' → '+(item.source_id||'—'));
  for(const path of old.paths??[])if(!item.paths?.includes(path))rows.push('− '+path);
  for(const path of item.paths??[])if(!old.paths?.includes(path))rows.push('+ '+path);
  return rows;
}
function profileMetadata(item){
  const rows=[];
  if(item.source_id)rows.push(profileFields.source+' · '+item.source_id);
  if(item.double_ms||item.double?.length)rows.push(profileFields.double+' · '+(item.double_ms??400)+' ms');
  if(item.hold_ms||item.hold?.length)rows.push(profileFields.hold+' · '+(item.hold_ms??800)+' ms');
  if(item.whitelist?.length)rows.push(profileFields.whitelist+' · '+item.whitelist.map(profileChord).join(', '));
  return rows;
}

// A matching option or gesture belongs to a particular shortcut. Copy it
// only where the shortcut exists in both profiles. Leave target-only keys as
// they were unless the user is explicitly replacing the list of rules.
function projectProfile(source,target,fields){
  const item={...target};
  if(fields.has('selected'))item.selected=source.selected.slice();
  const shared=new Set(source.selected);
  for(const key of ['flex','double','hold']){
    const copy=fields.has(key==='flex'?'flex':'modes');
    const before=new Set(target[key]),after=new Set(source[key]);
    item[key]=item.selected.filter(id=>(copy&&shared.has(id)?after:before).has(id));
  }
  for(const key of ['double_ms','hold_ms']){
    if(!fields.has(key))continue;
    if(source[key]===undefined)delete item[key];
    else item[key]=source[key];
  }
  if(fields.has('whitelist'))item.whitelist=source.whitelist?.slice();
  const exceptions=item.whitelist??[];
  pruneModes(item);
  if(!item.whitelist?.length)delete item.whitelist;
  const invalid=exceptions.filter(id=>!item.whitelist?.includes(id));
  return {item,invalid};
}

function setupFieldCopy(panel,from,to){
  const group=document.createElement('fieldset'),title=document.createElement('legend');
  group.id='copyFields';
  title.textContent=local('选择要复制的内容','Choose what to copy','コピーする項目');
  group.append(title);
  for(const [key,caption] of [
    ['selected',local('替换规则列表','Replace shortcut list','ルール一覧を置換')],
    ['flex',local('匹配方式','Matching','一致方式')],
    ['modes',local('放行方式','Pass modes','許可方式')],
    ['whitelist',profileFields.whitelist],
    ['double_ms',profileFields.double],
    ['hold_ms',profileFields.hold]
  ]){
    const label=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';
    box.value=key;
    label.append(box,caption);
    group.append(label);
  }
  const help=document.createElement('p'),diff=document.createElement('div'),buttons=document.createElement('div');
  help.textContent=local('保留游戏名称、路径、来源和启停状态。保留规则列表时，仅对共有快捷键复制匹配和放行方式。白名单按整份替换。',
    'Names, paths, sources and enabled states stay unchanged. Keeping the shortcut list limits matching and mode changes to shared shortcuts. Exceptions replace the entire list.',
    '名前、パス、出所、有効状態は保持します。ルール一覧を維持すると、一致・許可方式は共通のキーだけに反映されます。例外は全件置き換えます。');
  diff.id='fieldDiff';
  diff.setAttribute('role','status');
  buttons.className='buttons';
  const review=document.createElement('button'),apply=document.createElement('button');
  review.id='previewFields';
  review.textContent=local('预览复制','Preview copy','コピーを確認');
  apply.id='applyFields';
  apply.textContent=local('确认复制','Apply copy','コピーを適用');
  buttons.append(review,apply);
  panel.append(group,help,diff,buttons);
  let plan=null;
  const fields=()=>new Set(Array.from(group.querySelectorAll('input:checked'),el=>el.value));
  function reset(clear=false){
    if(clear)for(const el of group.querySelectorAll('input'))el.checked=false;
    plan=null;
    apply.hidden=true;
    diff.textContent='';
    review.disabled=from.value===to.value||!fields().size;
  }
  group.onchange=()=>reset();
  review.onclick=()=>{
    reset();
    if(review.disabled||pending)return;
    const profiles=[config,...config.games],source=profiles[Number(from.value)],target=profiles[Number(to.value)];
    const options=fields();
    const {item,invalid}=projectProfile(source,target,options);
    const changes=profileDiff(target,item);
    const messages=[from.selectedOptions[0].text+' → '+to.selectedOptions[0].text];
    if(invalid.length&&options.has('whitelist')){
      messages.push(local('白名单与目标规则冲突，请同时复制规则列表和匹配方式，或取消勾选白名单。','Incompatible exceptions. Copy the shortcut list and matching too, or uncheck exceptions.','例外が対象と一致しません。ルール一覧と一致方式もコピーするか、例外を外してください。'),
        invalid.map(profileChord).join(', '));
    }else if(!changes.length){
      messages.push(tr('未变化'));
    }else{
      if(!item.selected.length&&target.selected.length)messages.push(local('目标规则将被清空。','This clears all target rules.','対象のルールがすべて消去されます。'));
      if(invalid.length)messages.push(local('以下不再适用的白名单项将被移除。','Ineligible exceptions will be removed.','適用できなくなる例外を削除します。'));
      if(item.hold?.length&&config.no_replay)messages.push(holdDisabled());
      for(const id of [...item.double??[],...item.hold??[]]){
        const reason=modeUnavailable(item,id);
        if(reason)messages.push(profileChord(id)+' · '+reason);
      }
      messages.push(...changes);
      plan={base:config,index:Number(to.value),item};
      apply.hidden=false;
    }
    diff.textContent=messages.join('\n');
    diff.scrollTop=0;
    buttons.scrollIntoView({block:'nearest'});
  };
  apply.onclick=async()=>{
    if(!plan||pending)return;
    if(plan.base!==config){
      reset();
      diff.textContent=local('配置已更新，请重新预览。','Profiles changed. Preview again.','設定が変更されました。もう一度確認してください。');
      return;
    }
    const {index,item}=plan;
    const next=index?{...config,games:config.games.map((game,i)=>i===index-1?item:game)}:item;
    panel.inert=true;
    try{
      if(await commit(next,editing)){
        $('kit').close();
        if($('toast').hidden||$('toast').textContent!==historyWarning()){
          notify(local('已复制，可在设置中撤销。','Copied. Undo in Settings.','コピーしました。設定から元に戻せます。'));
        }
      }else diff.textContent=$('toast').textContent;
    }finally{panel.inert=false;}
  };
  return reset;
}

function setupProfileCompare(){
  const panel=document.createElement('details'),title=document.createElement('summary');
  panel.id='profileCompare';
  title.textContent=local('配置对比','Compare profiles','設定の比較');
  const pair=document.createElement('div'),result=document.createElement('div');
  result.id='profileResult';
  result.setAttribute('role','status');
  const from=document.createElement('select'),to=document.createElement('select');
  from.id='profileFrom';
  to.id='profileTo';
  from.setAttribute('aria-label',local('原配置','Original profile','比較元'));
  to.setAttribute('aria-label',local('对比配置','Comparison profile','比較先'));
  pair.append(from,' → ',to);
  panel.append(title,pair,result);
  const resetCopy=setupFieldCopy(panel,from,to);
  $('copyTarget').after(panel);
  function compare(){
    resetCopy();
    const a=Number(from.value),b=Number(to.value);
    const profiles=[config,...config.games];
    const diff=profileDiff(profiles[a],profiles[b]);
    result.textContent=diff.length?diff.join('\n'):tr('未变化');
    result.scrollTop=0;
  }
  function populate(){
    if(!panel.open)return;
    const names=[tr('全局'),...config.games.map(g=>tr('指定游戏')+' · '+g.name)];
    for(const select of [from,to]){
      const index=select.selectedIndex;
      select.replaceChildren(...names.map((name,i)=>new Option(name,i)));
      if(index>=0&&index<names.length)select.selectedIndex=index;
      else if(select===from)select.selectedIndex=config.automatic?editing+1:0;
      else select.selectedIndex=config.automatic?0:editing+1;
    }
    compare();
  }
  from.onchange=to.onchange=compare;
  panel.ontoggle=populate;
  $('studio').addEventListener('click',()=>{
    resetCopy(true);
    panel.hidden=!config.games.length;
    panel.open=false;
    from.replaceChildren();
    to.replaceChildren();
  });
  document.querySelector('[data-pane=profiles]').addEventListener('click',populate);
}
setupProfileCompare();

function setupRestoreScope(){
  const label=document.createElement('label'),select=document.createElement('select');
  label.id='restoreLabel';
  label.hidden=true;
  select.id='restoreScope';
  label.append(local('恢复范围','Restore scope','復元範囲'),select);
  $('importBox').prepend(label);
}
setupRestoreScope();

// Legacy duplicates belong to the preview until a user chooses an owner. Never
// discard a profile, choose by list order or mutate the incoming history record.
function resolveSources(c,conflicts,serial,preview){
  const detail=$('importDetail');
  detail.replaceChildren();
  detail.scrollTop=0;
  $('importSummary').textContent=errorText('duplicateSource')+' '+local(
    '为每个来源选择保留关联的游戏，或解除所有关联。所有游戏、路径和规则都会保留。',
    'Choose one game to keep each source or unlink it from all games. All games, paths and rules are retained.',
    '各出所に関連付けるゲームを選ぶか、すべての関連付けを解除してください。ゲーム、パス、ルールは残ります。');
  const button=document.createElement('button');
  button.id='sourceResolution';
  button.disabled=true;
  button.textContent=local('预览处理结果','Preview changes','変更を確認');
  const decisions=conflicts.map(([id,owners])=>{
    const line=document.createElement('div'),label=document.createElement('label'),select=document.createElement('select');
    select.append(new Option(local('请选择游戏','Choose game','ゲームを選択'),''),
      ...owners.map(i=>new Option(c.games[i].name,String(i))),
      new Option(local('全部解除关联','Unlink all','すべて解除'),'-1'));
    select.onchange=()=>{button.disabled=decisions.some(row=>!row.select.value);};
    label.append(id,select);
    line.append(label);
    detail.append(line);
    return {select,owners};
  });
  button.onclick=()=>{
    if(button.disabled||serial!==importSerial||active||pending||!$('options').open)return;
    const next=structuredClone(c);
    for(const {select,owners} of decisions){
      for(const i of owners)if(i!==Number(select.value))delete next.games[i].source_id;
    }
    preview(next);
  };
  $('applyImport').hidden=true;
  $('applyImport').before(button);
  $('importBox').hidden=false;
  $('importSummary').scrollIntoView({block:'nearest'});
}

function configureRestoreScope(c,showAll){
  const scope=$('restoreScope');
  $('restoreLabel').hidden=!c;
  scope.onchange=null;
  scope.replaceChildren();
  if(!c)return;
  scope.append(new Option(local('全部配置','All profiles','すべての設定'),'all'),
    ...c.games.map((game,i)=>new Option(local('仅恢复','Only','このゲームのみ')+' · '+game.name,i)));
  const reject=message=>{
    reportOption(message);
    $('optionsMsg').scrollIntoView({block:'nearest'});
  };
  scope.onchange=async()=>{
    const serial=++importSerial;
    staged=null;
    reportOption('');
    $('applyImport').hidden=true;
    $('importDetail').replaceChildren();
    $('importSummary').textContent='';
    if(scope.value==='all')return showAll();
    const item=c.games[Number(scope.value)];
    const next=structuredClone(config);
    const index=next.games.findIndex(g=>profileTitle(g.name)===profileTitle(item.name));
    const previous=next.games[index];
    const occupied=new Set(item.paths.map(pathKey));
    const conflict=next.games.find((game,i)=>i!==index&&(
      game.paths.some(path=>occupied.has(pathKey(path)))||(item.source_id&&game.source_id===item.source_id)));
    if(conflict){
      reject(local('程序或游戏来源已绑定到','EXE or game source already linked to','プログラムまたはゲームは登録済みです')+' · '+conflict.name);
      return;
    }
    if(previous?.source_id&&item.source_id&&previous.source_id!==item.source_id){
      reject(local('同名配置的游戏来源不同，请先重命名。','The same name points to a different game. Rename the profile first.','同名の別ゲームがあります。先に名前を変更してください。'));
      return;
    }
    const target=index<0?next.games.length:index;
    next.games[target]=item;
    try{
      const checked=await checkedConfig(next);
      if(serial!==importSerial||!$('options').open||active)return;
      checkBackupSize(checked);
      const summary=(previous?local('仅替换同名游戏','Replace this game only','このゲームのみ置換'):
        local('仅添加此游戏','Add this game only','このゲームのみ追加'))+' · '+item.name;
      const changes=previous?profileDiff(previous,item):['+ '+item.name];
      if(previous&&previous.name!==item.name)changes.unshift(previous.name+' → '+item.name);
      renderBackup(checked,target,{summary,parts:[item],changes,
        button:local('确认恢复此游戏','Restore game','ゲームを復元')});
    }catch(error){
      if(serial===importSerial)reject(error==='backupTooLarge'||error==='duplicateSource'?errorText(error):tr('备份无效，请检查文件大小、路径或保留组合。'));
    }
  };
}
