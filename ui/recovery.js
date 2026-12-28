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
async function checkedConfig(c){
  const checked=validateBackup(fullBackup(c));
  await invoke('validate_config',{config:nativeConfig(checked)});
  return checked;
}
function loadConfig(){
  return checkedConfig(readStoredConfig());
}

// Record only successful writes. A failed setItem leaves its own key intact.
// Restore in reverse order so the previous values fit even at the quota limit.
function saveConfig(next){
  const changes=[];
  function write(key,value){
    const previous=localStorage.getItem(key);
    if(previous===value)return;
    if(value===null)localStorage.removeItem(key);
    else localStorage.setItem(key,value);
    changes.push([key,previous]);
  }
  function rollback(){
    while(changes.length){
      const [key,value]=changes.pop();
      if(value===null)localStorage.removeItem(key);
      else localStorage.setItem(key,value);
    }
  }
  try{
    const snapshots=loadSnapshots();
    // Free space first. Rollback restores history last, after the larger new values are gone.
    write(snapKey,null);
    if(needsRecovery){
      // Never replace a usable undo snapshot with invalid data or temporary defaults.
      write(damagedKey,localStorage.getItem(storage)??localStorage.getItem(legacyKey));
    }else{
      write(undoKey,JSON.stringify(config));
    }
    write(storage,JSON.stringify(next));
    write(consentStorage,null);
    if(!needsRecovery && JSON.stringify(config)!==JSON.stringify(next)){
      const before=JSON.stringify(config);
      snapshots.unshift({at:Date.now(),value:before});
    }
    const seen=new Set();
    const recent=snapshots.filter(s=>!seen.has(s.value)&&seen.add(s.value)).slice(0,10);
    while(recent.length){
      try{
        const encoded=JSON.stringify(recent);
        if(encoded.length<=2000000){write(snapKey,encoded);break;}
      }catch{ /* History is optional when storage is full. */ }
      recent.pop();
    }
    return rollback;
  }catch{
    rollback();
    throw tr('保存失败，已保留原配置。');
  }
}

function showRecovery(){
  $('recovery').hidden=!needsRecovery;
  const raw=needsRecovery ? localStorage.getItem(storage)??localStorage.getItem(legacyKey)
    :localStorage.getItem(damagedKey);
  $('original').hidden=raw===null;
  $('original').open=false;
  $('rawConfig').value=raw??'';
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
