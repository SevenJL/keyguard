'use strict';

const undoKey='keyguard.undo', consentStorage='keyguard.autoGames';
const damagedKey='keyguard.damaged', legacyKey='keyguard.selection.v1';

function readStoredConfig(){
  const raw=localStorage.getItem(storage);
  if(raw!==null){
    const saved=JSON.parse(raw);
    if(!saved || typeof saved!=='object') throw Error('Invalid profile');
    // Older game profiles predate fullscreen mode.
    return {fullscreen:false,...saved};
  }
  const legacy=localStorage.getItem(legacyKey);
  const base=defaultConfig();
  if(legacy!==null) base.selected=JSON.parse(legacy);
  return base;
}

const fullBackup=c=>({format:'keyguard-2',config:c});
const backupLimit=1024*1024;
const backupTooLarge=()=>local(
  '补全默认字段后，完整备份超过 1 MiB。请减少游戏、路径或规则后重试。',
  'The full backup exceeds 1 MiB after filling defaults. Reduce the number of games, paths or rules.',
  '既定値を含むバックアップが 1 MiB を超えています。ゲーム、パス、ルールを減らしてください。');
const utf8Size=text=>new TextEncoder().encode(text).length;
// Size the canonical export including the JSON wrapper, not the input file,
// the compact local record, or JavaScript's UTF-16 character count.
const wrapperBytes=utf8Size(JSON.stringify(fullBackup(null)))-4;
const fullBackupSize=encoded=>utf8Size(encoded)+wrapperBytes;
function checkBackupSize(c){
  if(fullBackupSize(encodeProfile(c))>backupLimit)throw 'backupTooLarge';
}
function duplicateSources(games){
  const groups=new Map();
  games.forEach((game,i)=>{
    if(!game.source_id)return;
    if(!groups.has(game.source_id))groups.set(game.source_id,[]);
    groups.get(game.source_id).push(i);
  });
  return [...groups].filter(([,owners])=>owners.length>1);
}
async function checkedConfig(c){
  const checked=validateBackup(fullBackup(c));
  await invoke('validate_config',{config:nativeConfig(checked)});
  return checked;
}
function loadConfig(){
  return checkedConfig(readStoredConfig());
}

// Stable property order for old profiles, snapshots and automatic-start consent.
const encodeProfile=c=>JSON.stringify(wire(c,ids=>ids));
const historyWarning=()=>local('配置已保存，但自动备份未写入。请导出完整配置。','Saved settings, but automatic backup failed. Export a full backup.','設定を保存しましたが自動バックアップに失敗しました。設定をエクスポートしてください。');

// Keep previous values until the native update succeeds. Restore in reverse
// order, so quota reclaimed from history is returned after restoring the main data.
function saveConfig(next,{salvage=false}={}){
  const changes=[];
  const before=needsRecovery?null:encodeProfile(config),after=encodeProfile(next);
  if(before===after)return null;
  if(duplicateSources(next.games).length)throw 'duplicateSource';
  const size=fullBackupSize(after);
  // Existing oversized installations must remain editable down to the limit.
  // Salvage operates only on the current local data and retains the original.
  if(size>backupLimit&&!(needsRecovery&&salvage)&&(!before||size>=fullBackupSize(before)))throw 'backupTooLarge';
  let history;
  try{history=loadSnapshots();}
  catch{history=null;}
  function write(key,value){
    const previous=localStorage.getItem(key);
    if(previous===value)return;
    if(value===null)localStorage.removeItem(key);
    else localStorage.setItem(key,value);
    changes.push([key,previous]);
  }
  function required(key,value){
    for(;;){
      try{return write(key,value);}
      catch(e){
        // Never sacrifice the last recovery point just to make an edit fit.
        if(e.name!=='QuotaExceededError'||!history||history.length<2)throw e;
        history.pop();
        write(snapKey,JSON.stringify(history));
      }
    }
  }
  function rollback(){
    while(changes.length){
      const [key,value]=changes.pop();
      if(value===null)localStorage.removeItem(key);
      else localStorage.setItem(key,value);
    }
  }
  try{
    write(consentStorage,null);
    if(needsRecovery){
      required(damagedKey,localStorage.getItem(storage)??localStorage.getItem(legacyKey));
    }else{
      required(undoKey,before);
    }
    required(storage,after);
  }catch{
    rollback();
    throw tr('保存失败，已保留原配置。');
  }
  if(!needsRecovery){
    const recent=history?[{at:Date.now(),value:before},...history.filter(s=>s.value!==before)].slice(0,10):[];
    // A failed setItem leaves the previous history intact. Shrink only on quota errors.
    while(recent.length){
      const encoded=JSON.stringify(recent);
      if(encoded.length<=2000000){
        try{
          write(snapKey,encoded);
          cachedSnapshots={raw:encoded,list:recent};
          return {rollback};
        }
        catch(e){if(e.name!=='QuotaExceededError')break;}
      }
      recent.pop();
    }
    return {rollback,warning:historyWarning()};
  }
  return {rollback};
}

function showRecovery(){
  $('recovery').hidden=!needsRecovery;
  const raw=needsRecovery ? localStorage.getItem(storage)??localStorage.getItem(legacyKey)
    :localStorage.getItem(damagedKey);
  $('original').hidden=raw===null;
  $('original').open=false;
  $('rawConfig').value=raw??'';
  if(needsRecovery){
    try{
      if(duplicateSources(readStoredConfig().games).length)reportOption(errorText('duplicateSource')+' · '+$('salvage').textContent);
    }catch{ /* The recovery panel already explains damaged data. */ }
  }else if(fullBackupSize(encodeProfile(config))>backupLimit)reportOption(backupTooLarge());
}

// Never silently discard a game on ordinary startup. Only the explicit preview
// can isolate bad entries, and the complete result must pass native validation.
async function salvageConfig(){
  const saved=readStoredConfig();
  if(!Array.isArray(saved.games)) throw Error('Invalid profiles');
  const base=await checkedConfig({...saved,games:[]});
  const paths=new Set(), titles=new Set(), skipped=[];
  for(const [i,game] of saved.games.entries()){
    try{
      const single=await checkedConfig({...defaultConfig(),games:[game]});
      const item=single.games[0], title=item.name.trim().toLowerCase();
      if(titles.has(title))throw Error('invalidGame');
      if(item.paths.some(p=>paths.has(pathKey(p))))throw Error('duplicatePath');
      titles.add(title);
      item.paths.forEach(p=>paths.add(pathKey(p)));
      base.games.push(item);
    }catch(e){
      // A transport failure must not be mistaken for invalid profile data.
      if(!['invalidGame','invalidRule','invalidPath','duplicatePath','emptyRules','Invalid backup'].includes(e.message??String(e)))throw e;
      skipped.push('#'+(i+1)+(typeof game?.name==='string'?' '+game.name.slice(0,40):''));
    }
  }
  return {...fullBackup(base),skipped};
}
$('salvage').onclick=()=>{clearImport();stageBackup(salvageConfig(),false,true);};
$('resetConfig').onclick=()=>{clearImport();stageBackup(fullBackup(defaultConfig()));};
