'use strict';

const snapKey='keyguard.backups.v1';
function loadSnapshots(){
  try{
    const list=JSON.parse(localStorage.getItem(snapKey));
    return list.filter(s=>Number.isFinite(s?.at)&&typeof s.value==='string').slice(0,10);
  }catch{return [];}
}
function showSnapshots(){
  const snapshots=loadSnapshots();
  $('backupList').replaceChildren(...snapshots.map(({at},i)=>
    new Option('#'+(i+1)+' · '+new Date(at).toLocaleString(),i)));
  if(!snapshots.length)$('backupList').add(new Option(local('暂无备份','No backups','バックアップなし')));
  $('previewHistory').disabled=active||!snapshots.length;
  $('clearHistory').disabled=$('backupList').disabled=!snapshots.length;
  $('clearHistory').textContent=tr('清空自动备份');
  $('clearHistory').onclick=()=>{
    $('clearHistory').textContent=local('再次点击确认清空','Click again to clear','再度押して消去');
    $('clearHistory').onclick=()=>{
      localStorage.removeItem(snapKey);
      clearImport();
      showSnapshots();
    };
  };
  $('backupList').onchange=clearImport;
  $('previewHistory').onclick=()=>{
    clearImport();
    if(!active)stageBackup(Promise.resolve().then(()=>fullBackup(JSON.parse(snapshots[$('backupList').selectedIndex].value))));
  };
}

const modes={block:'始终拦截',double:'双击放行',hold:'长按放行'};
function ruleMode(item,id){
  return item?.double?.includes(id)?'double':item?.hold?.includes(id)?'hold':'block';
}
function modeSuffix(item,id){
  const mode=ruleMode(item,id);
  return mode==='block'?'':' · '+tr(modes[mode]);
}
function pruneModes(item){
  for(const mode of ['hold','double']){
    if(!item[mode])continue;
    item[mode]=item[mode].filter(id=>item.selected.includes(id));
    if(!item[mode].length)delete item[mode];
  }
}

function analyze(item){
  const messages=[],byKey=new Map(),inclusive=new Set(item.flex);
  const label=id=>keysOf(id).join('+');
  const pass=Number($('passKey').value);
  const win=item.selected.includes('0:91');
  for(const id of item.selected){
    const {key,mods}=chord(id);
    const accepts=m=>m===mods||(inclusive.has(id)&&(m&mods)===mods);
    if(key===pass&&accepts(6)){
      messages.push((mods===6?'':label(id)+' · ')+label('6:'+pass)+' '+local('优先触发放行一次，请在设置中更换放行键。','triggers one-time pass first. Change its shortcut in Settings.','は一回許可が優先です。設定で変更できます。'));
    }
    if(win&&(mods&8))messages.push(label(id)+' · '+local('Win 键已单独拦截，要放行此组合请先取消单独拦截。','Win is blocked separately. Uncheck Win to allow this shortcut.','Win 単体が遮断中です。許可するには単体の遮断を解除してください。'));
    const others=byKey.get(key)??[];
    for(const other of others){
      const both=mods|other.mods;
      if(accepts(both)&&other.accepts(both)&&!invalid({key,mods:both})){
        messages.push(label(id)+' / '+label(other.id)+' · '+local('匹配重叠，精确规则优先。可改用精确匹配。','Overlap. Exact rules take priority. Consider exact matching.','重複しています。完全一致を優先します。完全一致に変更できます。'));
      }
    }
    others.push({id,mods,accepts});
    byKey.set(key,others);
  }
  if(!messages.length)messages.push(local('未发现当前配置内的规则冲突。','No conflicts in this profile.','この設定に競合はありません。'));
  const busy=[...found].filter(id=>{
    const {key,mods}=chord(id);
    return byKey.get(key)?.some(rule=>rule.accepts(mods));
  });
  if(busy.length)messages.push(local('本机扫描显示已占用，可能包含系统保留项','In use at last scan, including possible system reservations','前回の検索で使用中、システム予約を含む可能性あり')+' · '+busy.map(label).join(', '));
  return messages;
}

function renderRules(){
  const item=current()??{selected:[],flex:[]};
  $('ruleTarget').textContent=currentName()+' · '+item.selected.length;
  const rows=$('ruleModes');
  rows.replaceChildren(...item.selected.map(id=>{
    const row=document.createElement('label'),select=document.createElement('select');
    select.append(...Object.entries(modes).map(([value,name])=>new Option(tr(name),value)));
    select.value=ruleMode(item,id);
    select.dataset.rule=id;
    select.onchange=async()=>{
      if(pending)return renderRules();
      const next=structuredClone(config),target=current(next);
      for(const mode of ['hold','double']){
        target[mode]=(target[mode]??[]).filter(v=>v!==id);
        if(select.value===mode)target[mode].push(id);
      }
      pruneModes(target);
      select.disabled=true;
      if(!await commit(next,editing))$('kitMsg').textContent=$('toast').textContent;
      renderRules();
    };
    row.append(keysOf(id).join(' + ')+(item.flex.includes(id)?' · '+tr('包含匹配'):''),select);
    return row;
  }));
  if(!item.selected.length)rows.textContent=local('请先选择快捷键','Select shortcuts first','先にキーを選択してください');
  $('conflicts').replaceChildren(...analyze(item).map(message=>{
    const line=document.createElement('p');
    line.textContent=message;
    return line;
  }));
}

let discoveryId=0;
function resetDiscovery(){
  discoveryId++;
  $('findGames').disabled=false;
  $('addFound').disabled=true;
  $('discoveryStatus').textContent='';
  $('candidates').replaceChildren();
}
function uniqueTitle(name,used){
  const clean=name.trim()||'Game';
  for(let i=1;;i++){
    const end=i===1?'':' ('+i+')';
    const title=clean.slice(0,40-end.length).replace(/[\uD800-\uDBFF]$/,'').trimEnd()+end;
    if(!used.has(title.toLowerCase())){
      used.add(title.toLowerCase());
      return title;
    }
  }
}
$('findGames').onclick=async()=>{
  resetDiscovery();
  const serial=discoveryId;
  $('findGames').disabled=true;
  $('discoveryStatus').textContent=local('正在读取安装清单…','Reading manifests…','インストール情報を確認中…');
  try{
    const games=await invoke('discover_games');
    if(serial!==discoveryId)return;
    const taken=new Set(config.games.flatMap(g=>g.paths.map(pathKey)));
    const choices=[];
    const picked=()=>choices.filter(item=>item.check.checked);
    for(const game of games){
      if(game.paths.some(p=>taken.has(pathKey(p))))continue;
      const paths=game.paths.filter(validPath);
      if(!paths.length)continue;
      const row=document.createElement('div'),label=document.createElement('label');
      const check=document.createElement('input'),select=document.createElement('select');
      check.type='checkbox';
      check.onchange=()=>{$('addFound').disabled=!picked().length;};
      label.append(check,game.name+' · '+game.platform);
      select.setAttribute('aria-label',game.name);
      select.append(...paths.map(p=>new Option(basename(p)+' · '+p,p)));
      select.onchange=()=>{select.title=select.value;};
      select.onchange();
      row.append(label,select);
      $('candidates').append(row);
      choices.push({check,select,name:game.name});
    }
    $('discoveryStatus').textContent=choices.length?local('可添加','Available','追加可能')+' · '+choices.length:
      local('未发现新游戏，可通过添加游戏手动选择 EXE。','No new games. Use Add game to select an EXE.','新しいゲームなし。ゲーム追加から EXE を選択できます。');
    $('addFound').onclick=async()=>{
      if(active)return $('kitMsg').textContent=local('请先解除保护再添加游戏。','Stop protection before adding games.','追加前に保護を停止してください。');
      if(pending||!picked().length)return;
      const names=new Set(config.games.map(g=>g.name.trim().toLowerCase()));
      const games=config.games.slice(),first=games.length;
      for(const {name,select} of picked()){
        games.push({name:uniqueTitle(name,names),disabled:false,paths:[select.value],selected:[...config.selected],flex:[...config.flex]});
      }
      if(await commit({...config,games,automatic:true,fullscreen:false},first)){
        $('kit').close();
        switchTab('chosen');
      }else $('kitMsg').textContent=$('toast').textContent;
    };
  }catch(e){
    if(serial===discoveryId)$('discoveryStatus').textContent=errorText(e);
  }finally{
    if(serial===discoveryId)$('findGames').disabled=false;
  }
};
$('kit').addEventListener('close',resetDiscovery);
