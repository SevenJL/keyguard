'use strict';

const snapKey='keyguard.backups.v1';
// A single source of history state. Cache only the latest verified encoding;
// an external write invalidates it, and rollback automatically reloads it.
let cachedSnapshots;
function loadSnapshots(){
  const raw=localStorage.getItem(snapKey);
  if(cachedSnapshots?.raw===raw)return cachedSnapshots.list.slice();
  const records=JSON.parse(raw??'[]');
  if(!Array.isArray(records))throw Error('Invalid backup');
  const list=[],seen=new Set();
  for(const record of records){
    if(!Number.isFinite(record?.at)||typeof record.value!=='string')continue;
    let value;
    try{value=encodeProfile(validateBackup(fullBackup(JSON.parse(record.value)),{allowDuplicateSources:true}));}
    catch{continue;}
    if(!seen.has(value))list.push({at:record.at,value});
    seen.add(value);
    if(list.length===10)break;
  }
  cachedSnapshots={raw,list};
  return list.slice();
}
function syncRestoreButtons(){
  const busy=active||pending||!ready;
  $('previewHistory').disabled=busy||$('backupList').disabled;
  $('applyImport').disabled=busy;
}
function showSnapshots(){
  let snapshots=[],damaged=false;
  try{snapshots=loadSnapshots();}
  catch{
    damaged=true;
    reportOption(local('备份列表无法读取，请先导出当前配置。','Backup history is unreadable. Export current profiles first.','履歴を読み取れません。先に設定をエクスポートしてください。'));
  }
  $('backupList').replaceChildren(...snapshots.map(({at},i)=>
    new Option('#'+(i+1)+' · '+new Date(at).toLocaleString(),i)));
  if(!snapshots.length)$('backupList').add(new Option(local('暂无备份','No backups','バックアップなし')));
  $('backupList').disabled=!snapshots.length;
  $('clearHistory').disabled=!damaged&&!snapshots.length;
  syncRestoreButtons();
  $('clearHistory').textContent=tr('清空自动备份');
  $('clearHistory').onclick=()=>{
    $('clearHistory').textContent=local('再次点击确认清空','Click again to clear','再度押して消去');
    $('clearHistory').onclick=()=>{
      localStorage.removeItem(snapKey);
      cachedSnapshots=undefined;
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
function modeSuffix(item,id,settings=config){
  const mode=ruleMode(item,id);
  if(mode==='hold'&&settings.no_replay)return ' · '+holdDisabled();
  return mode==='block'?'':' · '+tr(modes[mode]);
}
// Precompute strict supersets once for all 16 modifier combinations. Union
// them per primary key so overlapping inclusive rules produce one candidate.
const extraModifiers=Array.from({length:16},(_,base)=>{
  let bits=0;
  for(let mods=base+1;mods<16;mods++)if((base&mods)===base)bits|=1<<mods;
  return bits;
});
function exceptionIndex(item){
  const selected=new Set(item.selected), masks=new Map(), eligible=new Set();
  for(const id of item.flex){
    const {key,mods}=chord(id);
    masks.set(key,(masks.get(key)??0)|extraModifiers[mods]);
  }
  const max=selected.has('0:91')?8:16;
  for(const [key,bits] of masks){
    for(let mods=1;mods<max;mods++){
      if(!(bits&(1<<mods)))continue;
      const id=mods+':'+key;
      if(!selected.has(id)&&!invalid({mods,key}))eligible.add(id);
    }
  }
  return eligible;
}
function pruneModes(item){
  if(item.whitelist){
    const allowed=exceptionIndex(item);
    item.whitelist=item.whitelist.filter(id=>allowed.has(id));
    if(!item.whitelist.length)delete item.whitelist;
  }
  const selected=new Set(item.selected);
  for(const mode of ['hold','double']){
    if(!item[mode])continue;
    item[mode]=item[mode].filter(id=>selected.has(id));
    if(!item[mode].length)delete item[mode];
  }
}

const triggerNotice=()=>local('优先触发放行一次，再按取消','Triggers Allow once first. Press again to cancel.','一回許可が優先され、再度押すと解除します。');
const blockedNotice=()=>local('Win 已单独拦截，组合放行不可用','Win is blocked separately. This shortcut cannot pass.','Win 単体が遮断中のため、この組み合わせは許可できません。');
function modeUnavailable(item,id){
  const {mods,key}=chord(id);
  if(mods===6&&key===Number($('passKey').value))return triggerNotice();
  return (mods&8)&&item.selected.includes('0:91')?blockedNotice():'';
}

function analyze(item){
  const messages=[],byKey=new Map(),inclusive=new Set(item.flex),hidden=[];
  const exceptions=new Set(item.whitelist);
  const label=id=>keysOf(id).join('+');
  const pass=Number($('passKey').value);
  const win=item.selected.includes('0:91');
  for(const id of item.selected){
    const {key,mods}=chord(id);
    if(win&&(mods&8))hidden.push(label(id));
    const rules=byKey.get(key)??[];
    rules.push({id,mods,bits:mods.toString(2).replaceAll('0','').length,flex:inclusive.has(id)});
    byKey.set(key,rules);
  }
  if(hidden.length)messages.push(blockedNotice()+' · '+hidden.join(', '));
  const busy=[];
  // Match keys::matching: exact, most modifiers, larger mask for a tie.
  // Enumerate each possible chord once instead of generating pairs of rules.
  for(const [key,rules] of byKey){
    rules.sort((a,b)=>b.bits-a.bits||b.mods-a.mods);
    const examples=[];
    for(let mods=0;mods<16;mods++){
      if(invalid({mods,key}))continue;
      const visible=win?mods&~8:mods;
      const matches=rules.filter(r=>mods===r.mods||visible===r.mods||(r.flex&&(mods&r.mods)===r.mods));
      if(!matches.length)continue;
      const id=mods+':'+key;
      if(exceptions.has(id)&&!(key===pass&&mods===6))continue;
      if(found.has(id))busy.push(label(id));
      if(key===pass&&mods===6){
        messages.push(label(id)+' · '+triggerNotice());
        continue;
      }
      if(matches.length<2)continue;
      const winner=(matches.find(r=>r.mods===mods)??matches.find(r=>r.mods===visible)??matches[0]).id;
      examples.push(label(id)+' → '+label(winner)+' · '+((mods&8)&&win?blockedNotice():(config.no_replay&&ruleMode(item,winner)==='hold'?holdDisabled():tr(modes[ruleMode(item,winner)]))));
    }
    if(examples.length){
      const hint=local('匹配重叠，实际命中','Overlap, winning rule','重複、適用ルール');
      messages.push({summary:names[key]+' · '+hint+' · '+examples.length+'\n'+examples[0],rest:examples.slice(1)});
    }
  }
  if(!messages.length)messages.push(local('未发现当前配置内的规则冲突。','No conflicts in this profile.','この設定に競合はありません。'));
  if(busy.length)messages.push(local('本机扫描显示已占用，可能包含系统保留项','In use at last scan, including possible system reservations','前回の検索で使用中、システム予約を含む可能性あり')+' · '+busy.join(', '));
  return messages;
}

function renderRules(){
  const item=current()??{selected:[],flex:[]};
  const inclusive=new Set(item.flex);
  renderInputOptions(item);
  $('ruleTarget').textContent=currentName()+' · '+item.selected.length;
  const rows=$('ruleModes');
  rows.replaceChildren(...item.selected.map(id=>{
    const row=document.createElement('label'),select=document.createElement('select');
    select.append(...Object.entries(modes).map(([value,name])=>new Option(tr(name),value)));
    select.value=ruleMode(item,id);
    if(config.no_replay){
      const hold=select.querySelector('[value="hold"]');
      hold.disabled=true;
      hold.textContent=holdDisabled();
    }
    const reason=modeUnavailable(item,id);
    if(reason){
      select.title=reason;
      for(const option of select.options)option.disabled=option.value!=='block';
      select.disabled=select.value==='block';
    }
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
    row.append(keysOf(id).join(' + ')+(inclusive.has(id)?' · '+tr('包含匹配'):''),select);
    return row;
  }));
  if(!item.selected.length)rows.textContent=local('请先选择快捷键','Select shortcuts first','先にキーを選択してください');
  $('conflicts').replaceChildren(...analyze(item).map(message=>{
    const line=document.createElement('p');
    line.textContent=message.summary??message;
    if(!message.rest?.length)return line;
    const group=document.createElement('details'),title=document.createElement('summary');
    title.textContent=message.summary;
    line.textContent=message.rest.join('\n');
    group.append(title,line);
    return group;
  }));
}

let discoveryId=Date.now()>>>0, discoveryTimer;
// Reuse only successful scans in memory. Manual scans always go to the OS.
let librarySnapshot=null,libraryExpiry;
const libraryLifetime=60000;
function discardLibrary(){
  clearTimeout(libraryExpiry);
  librarySnapshot=null;
}
function recentLibrary(){
  if(!librarySnapshot)return null;
  const elapsed=Date.now()-librarySnapshot.at;
  if(elapsed<0||elapsed>=libraryLifetime)discardLibrary();
  return librarySnapshot?.report??null;
}
async function gamePathStates(paths,serial){
  const result=[];
  for(let i=0;i<paths.length;i+=512){
    const batch=paths.slice(i,i+512);
    const states=await invoke('check_game_paths',{paths:batch});
    if(serial!==discoveryId||!$('kit').open)throw 'cancelled';
    if(!Array.isArray(states)||states.length!==batch.length||
       !states.every(s=>['available','missing','skipped'].includes(s)))throw 'scanError';
    result.push(...states);
  }
  return result;
}
function resetDiscovery(){
  resetRepairs();
  lastLibrary=null;
  if(discoveryTimer!==undefined){
    clearInterval(discoveryTimer);
    discoveryTimer=undefined;
    invoke('cancel_discovery',{request:discoveryId}).catch(()=>{});
  }
  discoveryId=(discoveryId+1)>>>0;
  $('cancelDiscovery').hidden=true;
  $('findGames').disabled=false;
  $('findGames').textContent=tr('扫描游戏库');
  $('addFound').disabled=true;
  $('addFound').onclick=null;
  $('candidates').inert=false;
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
$('cancelDiscovery').onclick=()=>{
  resetDiscovery();
  $('discoveryStatus').textContent=local('已取消扫描','Scan cancelled','検索を中止しました');
};
const progressText=n=>local('已检查','Checked','確認済み')+' · '+n;
function discoverySummary(report){
  return [
    report.checked&&progressText(report.checked),
    report.limited&&local('扫描达到上限','Scan limits reached','検索上限に到達')+' × '+report.limited,
    report.unreadable&&local('无法读取路径或文件','Unreadable paths or files','読み取り不可')+' × '+report.unreadable,
    report.invalid&&local('无效清单','Invalid manifests','無効なマニフェスト')+' × '+report.invalid
  ].filter(Boolean);
}
$('findGames').onclick=()=>scanLibrary(false);
async function scanLibrary(reuse){
  resetDiscovery();
  const serial=discoveryId;
  const cached=reuse&&recentLibrary();
  if(!cached)discardLibrary();
  $('checkPaths').disabled=true;
  $('findGames').disabled=true;
  $('discoveryStatus').textContent=local('正在读取安装清单…','Reading manifests…','インストール情報を確認中…');
  $('cancelDiscovery').hidden=false;
  let reading=false;
  discoveryTimer=setInterval(async()=>{
    if(reading)return;
    reading=true;
    try{
      const n=await invoke('discovery_progress',{request:serial});
      if(serial===discoveryId&&discoveryTimer!==undefined)$('discoveryStatus').textContent=progressText(n);
    }catch{ /* The final report still contains totals. */ }
    finally{reading=false;}
  },300);
  try{
    const report=cached||await invoke('discover_games',{request:serial});
    if(serial!==discoveryId||!$('kit').open)return;
    const games=report.games;
    if(!cached){
      librarySnapshot={report,at:Date.now()};
      libraryExpiry=setTimeout(discardLibrary,libraryLifetime);
    }
    lastLibrary=games;
    $('findGames').textContent=local('重新扫描游戏库','Rescan libraries','ゲームを再検索');
    const taken=new Set(config.games.flatMap(g=>g.paths.map(pathKey)));
    const registered=new Set(config.games.map(g=>g.source_id).filter(Boolean));
    const choices=[];
    const picked=()=>choices.filter(item=>item.check.checked);
    for(const game of games){
      if(registered.has(game.source_id)||game.paths.some(p=>taken.has(pathKey(p))))continue;
      const paths=game.paths.filter(validPath);
      if(!paths.length)continue;
      if(game.source_id)registered.add(game.source_id);
      const row=document.createElement('div'),label=document.createElement('label');
      const check=document.createElement('input'),select=document.createElement('select');
      check.type='checkbox';
      check.onchange=()=>{$('addFound').disabled=!picked().length;};
      label.append(check,game.name+' · '+(game.platform==='Local'?local('本地目录','Local','ローカル'):game.platform));
      select.setAttribute('aria-label',game.name);
      select.append(...paths.map(p=>new Option(basename(p)+' · '+p,p)));
      select.onchange=()=>{select.title=select.value;};
      select.onchange();
      row.append(label,select);
      $('candidates').append(row);
      choices.push({check,select,name:game.name,source_id:game.source_id});
    }
    const summary=choices.length?local('可添加','Available','追加可能')+' · '+choices.length:
      local('未发现新游戏，可通过添加游戏手动选择 EXE。','No new games. Use Add game to select an EXE.','新しいゲームなし。ゲーム追加から EXE を選択できます。');
    const cachedNote=local('复用最近扫描，点击扫描游戏库可刷新','Recent results. Scan libraries to refresh.','直近の結果です。再検索して更新できます。');
    $('discoveryStatus').textContent=[summary,...discoverySummary(report),cached&&cachedNote].filter(Boolean).join(' / ');
    $('addFound').onclick=async()=>{
      if(active)return $('kitMsg').textContent=local('请先解除保护再添加游戏。','Stop protection before adding games.','追加前に保護を停止してください。');
      if(pending||!picked().length)return;
      const adding=picked().map(({name,select,source_id})=>({name,path:select.value,source_id}));
      $('addFound').disabled=$('candidates').inert=true;
      try{
        const states=await gamePathStates(adding.map(g=>g.path),serial);
        if(serial!==discoveryId||!$('kit').open||active||pending)return;
        if(states.some(s=>s!=='available')){
          discardLibrary();
          $('kitMsg').textContent=local('程序无法确认，请重新扫描游戏库。','Could not verify the EXE. Scan libraries again.','実行ファイルを確認できません。再検索してください。');
          return;
        }
        const names=new Set(config.games.map(g=>g.name.trim().toLowerCase()));
        const games=config.games.slice(),first=games.length;
        for(const {name,path,source_id} of adding){
          games.push({name:uniqueTitle(name,names),disabled:false,paths:[path],selected:[...config.selected],flex:[...config.flex],...(source_id?{source_id}:{})});
        }
        if(await commit({...config,games,automatic:true,fullscreen:false},first)){
          $('kit').close();
          switchTab('chosen');
        }else $('kitMsg').textContent=$('toast').textContent;
      }catch(e){if(serial===discoveryId)$('kitMsg').textContent=errorText(e);}
      finally{if(serial===discoveryId)$('addFound').disabled=$('candidates').inert=false;}
    };
  }catch(e){
    if(serial===discoveryId)$('discoveryStatus').textContent=errorText(e);
  }finally{
    if(serial===discoveryId){
      clearInterval(discoveryTimer);
      discoveryTimer=undefined;
      $('cancelDiscovery').hidden=true;
      $('findGames').disabled=false;
      $('checkPaths').disabled=false;
    }
  }
}
$('kit').addEventListener('close',()=>{if(!$('kit').open)resetDiscovery();});
