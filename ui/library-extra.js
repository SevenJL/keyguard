'use strict';

let lastLibrary=null;
let resetMigration=()=>{};
function resetRepairs(){
  resetMigration();
  $('checkPaths').disabled=false;
  $('repairList').inert=false;
  $('repairList').replaceChildren();
  $('repairStatus').textContent='';
  $('skippedPaths').hidden=true;
  $('skippedPaths').replaceChildren();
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
  let loading=false,savedRoots=null;
  async function roots(command,args){
    if(loading)return;
    loading=add.disabled=true;
    $('kitMsg').textContent='';
    try{
      const paths=await invoke(command,args);
      // Cancelling the native picker and selecting an existing folder both
      // return the unchanged list. Neither should discard a pending repair.
      const key=JSON.stringify(paths.map(pathKey));
      if(key!==savedRoots&&(savedRoots!==null||command!=='library_roots')){
        discardLibrary();
        resetDiscovery();
      }
      savedRoots=key;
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

  const skipped=element('details','skippedPaths');
  skipped.hidden=true;
  status.after(skipped);
  const refreshNeeded=local('路径或配置已经变化，请重新检查游戏路径。','Paths or profiles changed. Check game paths again.','パスまたは設定が変更されました。再度確認してください。');
  const stopFirst=local('请先解除保护。','Stop protection first.','先に保護を停止してください。');
  const differentGame=local('游戏来源不符，不能直接修复。请在「管理」中核对绑定。','Game source mismatch. Review the binding in Manage.','ゲームの出所が異なります。「管理」で関連付けを確認してください。');
  function showSkipped(entries){
    skipped.hidden=!entries.length;
    if(!entries.length)return;
    skipped.replaceChildren(element('summary',null,
      local('已跳过网络盘、链接或无法访问的路径','Skipped network, linked or inaccessible paths','ネットワーク、リンク、参照できないパスを除外しました')+' × '+entries.length),
      element('div',null,entries.map(e=>e.path).join('\n')));
  }
  function bindingsUnchanged(original){
    if(original===config)return true;
    return original.games.length===config.games.length&&original.games.every((g,i)=>{
      const now=config.games[i];
      return g.name===now.name&&g.source_id===now.source_id&&g.paths.length===now.paths.length&&
        g.paths.every((p,j)=>p===now.paths[j]);
    });
  }
  function requestRefresh(){
    resetRepairs();
    status.textContent=refreshNeeded;
  }

  // Render one suggestion per repair. Populate only the requested page when
  // many unrelated games share an executable name such as Game.exe.
  function pagedSuggestions(row,select,iterator,refresh){
    const pool=[],size=12;
    let exhausted=false,offset=0,expanded=false;
    const controls=element('div'),prev=element('button',null,local('上一页','Previous','前へ'));
    const next=element('button'),number=element('span');
    controls.className='repairPages';
    controls.append(prev,number,next);
    function page(start,count=size){
      while(!exhausted&&pool.length<=start+count){
        const entry=iterator.next();
        if(entry.done)exhausted=true;
        else pool.push(entry.value);
      }
      const old=select.value;
      offset=start;
      expanded=count>1;
      const items=pool.slice(start,start+count);
      select.replaceChildren(...items.map(([path,reason])=>new Option(reason+' · '+path,path)));
      prev.disabled=!start;
      next.disabled=start+count>=pool.length;
      next.textContent=count===1?local('更多候选','More matches','他の候補'):local('下一页','Next','次へ');
      number.textContent=(start+1)+'–'+(start+items.length);
      controls.hidden=prev.disabled&&next.disabled;
      if(!controls.hidden&&!controls.isConnected)row.append(controls);
      if(old!==select.value)refresh();
    }
    prev.onclick=()=>page(offset-size);
    next.onclick=()=>page(expanded?offset+size:0);
    page(0,1);
  }

  function showRepairs(missing,serial,original){
    const taken=new Set(original.games.flatMap(g=>g.paths.map(pathKey)));
    const owners=new Map(),sources=new Map(),matches=new Map();
    original.games.forEach((game,index)=>{if(game.source_id)owners.set(game.source_id,index);});
    function add(key,path){
      if(!matches.has(key))matches.set(key,[]);
      matches.get(key).push(path);
    }
    function conflict(index,id){
      const source=original.games[index].source_id;
      return id&&((source&&source!==id)||(owners.has(id)&&owners.get(id)!==index));
    }
    for(const game of lastLibrary){
      for(const path of game.paths){
        const key=pathKey(path);
        if(!validPath(path)||taken.has(key))continue;
        sources.set(key,game);
        if(game.source_id){
          add('id:'+game.source_id,path);
          if(owners.has(game.source_id))continue;
        }
        // Profiles with source IDs only fall back to candidates with no ID.
        const file='file:'+basename(path).toLowerCase(),name='name:'+game.name.trim().toLowerCase();
        add(file,path);
        add(name,path);
        if(!game.source_id){add('local:'+file,path);add('local:'+name,path);}
      }
    }
    function* recommendations(game,old){
      const seen=new Set(),filename=basename(old).toLowerCase();
      const same=game.source_id?matches.get('id:'+game.source_id)||[]:[];
      const prefix=game.source_id?'local:':'';
      const sameId=local('同一游戏 ID','Same game ID','同じゲーム ID');
      for(const path of same){
        if(basename(path).toLowerCase()===filename){seen.add(path);yield [path,sameId];}
      }
      for(const path of same)if(!seen.has(path))yield [path,sameId];
      for(const path of matches.get(prefix+'file:'+filename)||[]){
        seen.add(path);
        yield [path,local('相同文件名','Same filename','同じファイル名')];
      }
      for(const path of matches.get(prefix+'name:'+game.name.trim().toLowerCase())||[]){
        if(!seen.has(path))yield [path,local('相同游戏名','Same title','同じタイトル')];
      }
    }
    status.textContent=local('路径已失效，请核对并勾选要修复的项目。','Missing files. Review replacements and select the paths to repair.','ファイルが見つかりません。確認して修復対象を選んでください。')+' × '+missing.length;
    const rows=[];
    const update=()=>{apply.disabled=!rows.some(r=>r.box.checked);};
    const fragment=document.createDocumentFragment();
    for(const entry of missing){
      const game=original.games[entry.index];
      const row=element('div'),label=element('label'),box=element('input'),select=element('select');
      box.type='checkbox';
      label.append(box,game.name+' · '+entry.path);
      select.setAttribute('aria-label',game.name+' · '+entry.path);
      const browse=element('button',null,local('选择 EXE','Browse EXE','EXE を選択'));
      browse.className='browseRepair';
      const preview=element('span');
      const refresh=()=>{
        if(box.checked){box.checked=false;update();}
        select.hidden=box.disabled=!select.value;
        preview.textContent=select.value?'→ '+select.value:local('未找到匹配项','No matching file','候補なし');
      };
      box.onchange=update;
      select.onchange=refresh;
      browse.onclick=async()=>{
        try{
          const path=await invoke('browse_exe');
          if(!path||serial!==discoveryId||!$('kit').open||!row.isConnected)return;
          if(!validPath(path))throw 'invalidPath';
          const key=pathKey(path),source=sources.get(key);
          if(taken.has(key))throw 'duplicatePath';
          if(conflict(entry.index,source?.source_id)){
            box.checked=false;
            update();
            $('kitMsg').textContent=[differentGame,game.name,game.source_id,source.platform,source.name,source.source_id].filter(Boolean).join(' · ');
            return;
          }
          if(!Array.from(select.options).some(opt=>opt.value===path))select.append(new Option(path,path));
          select.value=path;
          refresh();
          $('kitMsg').textContent='';
        }catch(e){if(serial===discoveryId&&row.isConnected)$('kitMsg').textContent=errorText(e);}
      };
      rows.push({...entry,box,select});
      row.append(label,select,browse,preview);
      pagedSuggestions(row,select,recommendations(game,entry.path),refresh);
      refresh();
      fragment.append(row);
    }
    list.append(fragment);
    apply.hidden=false;
    update();
    apply.onclick=async()=>{
      if(serial!==discoveryId)return;
      if(active)return $('kitMsg').textContent=stopFirst;
      if(pending||!bindingsUnchanged(original))return requestRefresh();
      apply.disabled=check.disabled=list.inert=true;
      $('kitMsg').textContent='';
      try{
        const picked=rows.filter(r=>r.box.checked).map(r=>({...r,old:r.path,path:r.select.value}));
        const seen=new Set(taken),mapped=new Map(),claimed=new Map(owners);
        for(const {path,index} of picked){
          const key=pathKey(path),source=sources.get(key)?.source_id;
          if(seen.has(key))throw 'duplicatePath';
          seen.add(key);
          if(conflict(index,source)||(source&&claimed.has(source)&&claimed.get(source)!==index)){
            $('kitMsg').textContent=differentGame;
            return;
          }
          if(source)claimed.set(source,index);
          if(!mapped.has(index))mapped.set(index,[]);
          mapped.get(index).push(source);
        }
        const states=await gamePathStates(picked.flatMap(r=>[r.old,r.path]),serial);
        if(serial!==discoveryId||!$('kit').open)return;
        if(active)return $('kitMsg').textContent=stopFirst;
        if(pending||!bindingsUnchanged(original)||states.some((s,i)=>s!==(i%2?'available':'missing'))){
          discardLibrary();
          return requestRefresh();
        }
        // Rebase onto current settings. Changing a scope or a rule in another
        // panel must not silently discard those edits when paths are applied.
        const next=structuredClone(config);
        for(const {index,slot,path} of picked)next.games[index].paths[slot]=path;
        for(const [index,ids] of mapped){
          const game=next.games[index],id=ids[0];
          if(id&&ids.every(source=>source===id)&&(ids.length===game.paths.length||id===game.source_id))game.source_id=id;
          else delete game.source_id;
        }
        if(await commit(next,editing)){
          $('kit').close();
          notify(local('已修复路径','Paths repaired','パスを修復しました')+' × '+picked.length);
        }else $('kitMsg').textContent=$('toast').textContent;
      }catch(e){if(serial===discoveryId)$('kitMsg').textContent=errorText(e);}
      finally{
        if(serial===discoveryId){list.inert=false;check.disabled=false;update();}
      }
    };
  }

  check.onclick=async()=>{
    const original=config;
    const entries=config.games.flatMap((game,index)=>game.paths.map((path,slot)=>({path,index,slot})));
    resetRepairs();
    $('kitMsg').textContent='';
    if(!entries.length){
      status.textContent=local('尚未添加游戏。','No games configured.','ゲームが未登録です。');
      return;
    }
    let serial=discoveryId;
    check.disabled=true;
    status.textContent=local('正在检查路径…','Checking paths…','パスを確認中…');
    try{
      const states=await gamePathStates(entries.map(r=>r.path),serial);
      if(serial!==discoveryId)return;
      if(!bindingsUnchanged(original))return requestRefresh();
      const missing=entries.filter((r,i)=>states[i]==='missing');
      const excluded=entries.filter((r,i)=>states[i]==='skipped');
      if(!missing.length){
        showSkipped(excluded);
        status.textContent=excluded.length?
          local('可用路径','Available paths','有効なパス')+' × '+(entries.length-excluded.length):
          local('所有路径均可用','All paths available','すべてのパスが有効です')+' × '+entries.length;
        return;
      }
      if(!lastLibrary||recentLibrary()?.games!==lastLibrary){
        const scan=scanLibrary(true);
        serial=discoveryId;
        await scan;
        if(serial!==discoveryId)return;
        if(!bindingsUnchanged(original))return requestRefresh();
      }
      showSkipped(excluded);
      if(lastLibrary)showRepairs(missing,serial,original);
    }catch(e){if(serial===discoveryId)status.textContent=errorText(e);}
    finally{if(serial===discoveryId)check.disabled=false;}
  };
})();
