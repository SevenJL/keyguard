'use strict';

let lastLibrary=null;
function resetRepairs(){
  lastLibrary=null;
  $('checkPaths').disabled=false;
  $('repairList').replaceChildren();
  $('repairStatus').textContent='';
  $('applyRepairs').hidden=true;
  $('applyRepairs').onclick=null;
}

(()=>{
  function element(tag,id,text){
    const node=document.createElement(tag);
    if(id)node.id=id;
    if(text)node.textContent=text;
    return node;
  }
  const section=$('discover');
  section.querySelector('h3').textContent='Steam · Epic Games · GOG';
  const folders=element('details','customRoots');
  const folderList=element('div','folderList');
  const add=element('button','addRoot',local('添加目录','Add folder','フォルダーを追加'));
  folders.append(
    element('summary',null,local('自定义扫描目录','Custom game folders','検索するフォルダー')),
    element('p',null,local('最多 8 个本地目录。仅保存在本机，不随配置导出。移除目录不会删除文件。',
      'Choose up to 8 folders on local drives. These stay on this PC. Removing a folder leaves its files intact.',
      'ローカルフォルダーを最大 8 個までこの PC に保存します。設定の出力対象外です。解除してもファイルは残ります。')),
    folderList,add);
  $('findGames').before(folders);
  let loading=false;
  async function roots(command,args){
    if(loading)return;
    loading=add.disabled=true;
    $('kitMsg').textContent='';
    try{
      const paths=await invoke(command,args);
      if(command!=='library_roots')resetDiscovery();
      folderList.replaceChildren();
      for(const path of paths){
        const row=element('div'),remove=element('button',null,local('移除','Remove','解除'));
        remove.onclick=()=>roots('remove_library_root',{path});
        row.append(element('span',null,path),remove);
        folderList.append(row);
      }
    }catch(e){
      const messages={
        folderLimit:local('最多 8 个目录','Limit of 8 folders','最大 8 個まで'),
        badFolder:local('请选择本地目录，不能使用磁盘根目录、网络路径或链接。','Choose a local folder. Drive roots, network paths and links are unsupported.','ローカルフォルダーを選んでください。ドライブ直下、ネットワーク、リンクは対象外です。'),
        libraryPrefs:local('无法读写目录设置','Cannot access folder settings','フォルダー設定を読み書きできません')
      };
      $('kitMsg').textContent=messages[e]||errorText(e);
    }finally{loading=add.disabled=false;}
  }
  folders.ontoggle=()=>{if(folders.open)roots('library_roots');};
  add.onclick=()=>roots('add_library_root');

  const check=element('button','checkPaths',local('检查游戏路径','Check game paths','パスを確認'));
  const list=element('div','repairList');
  const status=element('p','repairStatus');
  const apply=element('button','applyRepairs',local('确认修复所选路径','Apply selected repairs','選択したパスを修復'));
  apply.hidden=true;
  status.setAttribute('role','status');
  $('findGames').after(' ',check);
  $('discoveryStatus').after(status,list,apply);

  async function exists(paths,serial){
    const results=[];
    for(let i=0;i<paths.length;i+=512){
      const batch=paths.slice(i,i+512);
      const flags=await invoke('check_game_paths',{paths:batch});
      if(serial!==discoveryId)throw 'cancelled';
      if(flags.length!==batch.length)throw 'scanError';
      results.push(...flags);
    }
    return results;
  }

  function showRepairs(missing,serial,original){
    const taken=new Set(original.games.flatMap(g=>g.paths.map(pathKey)));
    const sources=new Map(),matches=new Map();
    function add(key,path){
      if(!matches.has(key))matches.set(key,[]);
      matches.get(key).push(path);
    }
    for(const game of lastLibrary||[]){
      for(const path of game.paths){
        if(!validPath(path)||taken.has(pathKey(path)))continue;
        sources.set(pathKey(path),game.source_id);
        if(game.source_id)add('id:'+game.source_id,path);
        add('file:'+basename(path).toLowerCase(),path);
        add('name:'+game.name.trim().toLowerCase(),path);
      }
    }
    function recommendations(game,old){
      const found=new Map(),filename=basename(old).toLowerCase();
      const sameSource=matches.get('id:'+game.source_id)||[];
      const byFile=matches.get('file:'+filename)||[];
      const byName=matches.get('name:'+game.name.trim().toLowerCase())||[];
      // Prefer the same executable when a launcher has several EXEs.
      for(const path of [...sameSource.filter(p=>basename(p).toLowerCase()===filename),...sameSource])
        found.set(path,local('同一游戏 ID','Same game ID','同じゲーム ID'));
      for(const path of byFile)if(!found.has(path))found.set(path,local('相同文件名','Same filename','同じファイル名'));
      for(const path of byName)if(!found.has(path))found.set(path,local('相同游戏名','Same title','同じタイトル'));
      return found;
    }
    status.textContent=local('路径不存在或无法读取，请核对并勾选要修复的项目。','Missing or inaccessible. Review replacements and select the paths to repair.','パスが無効または参照不可です。確認して修復対象を選んでください。')+' × '+missing.length;
    const rows=[];
    const update=()=>{apply.disabled=!rows.some(r=>r.box.checked);};
    for(const entry of missing){
      const game=original.games[entry.index];
      const row=element('div'),label=element('label'),box=element('input'),select=element('select');
      box.type='checkbox';
      label.append(box,game.name+' · '+entry.path);
      select.setAttribute('aria-label',game.name+' · '+entry.path);
      const browse=element('button',null,local('选择 EXE','Browse EXE','EXE を選択'));
      for(const [path,reason] of recommendations(game,entry.path)){
        select.append(new Option(reason+' · '+path,path));
      }
      const preview=element('span');
      const refresh=()=>{
        select.hidden=box.disabled=!select.value;
        preview.textContent=select.value?'→ '+select.value:local('未找到匹配项','No matching file','候補なし');
        update();
      };
      box.onchange=update;
      select.onchange=refresh;
      browse.onclick=async()=>{
        try{
          const path=await invoke('browse_exe');
          if(!path||serial!==discoveryId)return;
          if(!validPath(path))throw 'invalidPath';
          if(taken.has(pathKey(path)))throw 'duplicatePath';
          if(!Array.from(select.options).some(opt=>opt.value===path))select.append(new Option(path,path));
          select.value=path;
          refresh();
          $('kitMsg').textContent='';
        }catch(e){if(serial===discoveryId)$('kitMsg').textContent=errorText(e);}
      };
      rows.push({...entry,box,select});
      refresh();
      row.append(label,select,browse,preview);
      list.append(row);
    }
    apply.hidden=false;
    apply.onclick=async()=>{
      if(pending||serial!==discoveryId)return;
      if(active)return $('kitMsg').textContent=local('请先解除保护。','Stop protection first.','先に保護を停止してください。');
      apply.disabled=check.disabled=list.inert=true;
      try{
        const next=structuredClone(original);
        const picked=rows.filter(r=>r.box.checked).map(r=>({...r,path:r.select.value}));
        const seen=new Set(taken);
        const changed=new Set();
        for(const {path,index,slot} of picked){
          const key=pathKey(path);
          if(seen.has(key))throw 'duplicatePath';
          seen.add(key);
          next.games[index].paths[slot]=path;
          changed.add(index);
        }
        for(const index of changed){
          const game=next.games[index];
          const mapped=picked.filter(r=>r.index===index).map(r=>sources.get(pathKey(r.path)));
          const id=mapped[0];
          const conflict=id&&next.games.some((g,i)=>i!==index&&g.source_id===id);
          if(id&&!conflict&&mapped.every(source=>source===id)&&(mapped.length===game.paths.length||id===game.source_id))game.source_id=id;
          else delete game.source_id;
        }
        const flags=await exists(picked.map(r=>r.path),serial);
        if(serial!==discoveryId||active||pending||config!==original)return;
        if(!flags.every(Boolean))throw 'invalidPath';
        if(await commit(next,editing)){
          $('kit').close();
          notify(local('已修复路径','Paths repaired','パスを修復しました')+' × '+picked.length);
        }else $('kitMsg').textContent=$('toast').textContent;
      }catch(e){if(serial===discoveryId)$('kitMsg').textContent=errorText(e);}
      finally{
        list.inert=false;
        if(serial===discoveryId){check.disabled=false;update();}
      }
    };
  }

  check.onclick=async()=>{
    const original=config;
    const entries=config.games.flatMap((game,index)=>game.paths.map((path,slot)=>({path,index,slot})));
    const previous=lastLibrary;
    resetRepairs();
    lastLibrary=previous;
    if(!entries.length){
      status.textContent=local('尚未添加游戏。','No games configured.','ゲームが未登録です。');
      return;
    }
    let serial=discoveryId;
    check.disabled=true;
    status.textContent=local('正在检查路径…','Checking paths…','パスを確認中…');
    try{
      const flags=await exists(entries.map(r=>r.path),serial);
      if(serial!==discoveryId||original!==config)return;
      const missing=entries.filter((r,i)=>!flags[i]);
      if(!missing.length){
        status.textContent=local('所有路径均可用','All paths available','すべてのパスが有効です')+' × '+entries.length;
        return;
      }
      if(!lastLibrary){
        const scan=$('findGames').onclick();
        serial=discoveryId;
        await scan;
        if(serial!==discoveryId||original!==config)return;
      }
      showRepairs(missing,serial,original);
    }catch(e){if(serial===discoveryId)status.textContent=errorText(e);}
    finally{if(serial===discoveryId)check.disabled=false;}
  };
})();
