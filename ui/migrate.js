'use strict';

// Repoint bindings after a move. No file operations or changes to library roots.
(()=>{
  const t=(zh,tw,english,ja)=>locale==='zh-TW'?tw:local(zh,english,ja);
  const node=(tag,id,text)=>{
    const n=document.createElement(tag);
    if(id)n.id=id;
    if(text)n.textContent=text;
    return n;
  };
  const section=node('details','moveLibrary');
  section.append(node('summary',null,t('批量迁移游戏路径','批次遷移遊戲路徑','Move game paths','ゲームのパスを一括移行')),
    node('p',null,t('先在平台中移动游戏，再更新这里的绑定。只改配置，不移动文件。旧目录已删除时可直接输入。',
      '先在平台中移動遊戲，再更新這裡的繫結。只改設定檔，不移動檔案。舊資料夾已刪除時可直接輸入。',
      'Move the games in your launcher first. Only profile paths change here. You can type an old folder that no longer exists.',
      '先にランチャーでゲームを移動してください。変更するのは設定内のパスのみです。削除済みの旧フォルダーは直接入力できます。')));
  const fields=node('div','moveFields'),folders=node('datalist','moveFolders');
  const badFolder=t('请选择不同的本地目录，不能使用磁盘根目录、网络路径或链接。','請選擇不同的本機資料夾，不能使用磁碟根目錄、網路路徑或連結。',
    'Choose two different local folders. Drive roots, network paths and links are unsupported.',
    '異なるローカルフォルダーを選択してください。ドライブ直下、ネットワーク、リンクは対象外です。');
  function folder(id,title,readonly){
    const label=node('label',null,title),input=node('input',id);
    const pick=node('button',id+'Pick',t('浏览','瀏覽','Browse','参照'));
    input.readOnly=readonly;
    input.spellcheck=false;
    input.autocomplete='off';
    if(!readonly)input.setAttribute('list',folders.id);
    input.oninput=()=>{input.title=input.value;reset();};
    label.htmlFor=id;
    pick.setAttribute('aria-label',pick.textContent+' · '+title);
    pick.onclick=async()=>{
      const serial=discoveryId;
      fields.inert=true;
      try{
        const path=await invoke('pick_migration_folder');
        if(serial===discoveryId&&$('kit').open&&path&&path!==input.value){
          reset();
          input.value=input.title=path;
        }
      }catch(e){if(serial===discoveryId)status.textContent=e==='badFolder'?badFolder:errorText(e);}
      finally{fields.inert=false;}
    };
    fields.append(label,input,pick);
    return input;
  }
  const oldRoot=folder('moveOld',t('旧目录','舊資料夾','Old folder','旧フォルダー'),false);
  const newRoot=folder('moveNew',t('新目录','新資料夾','New folder','新フォルダー'),true);
  const preview=node('button','movePreview',t('预览迁移','預覽遷移','Preview move','移行を確認'));
  const cancel=node('button','moveCancel',t('取消','取消','Cancel','キャンセル'));
  const status=node('p','moveStatus'),list=node('div','moveRows');
  const actions=node('div','moveActions');
  const select=node('button','moveSelect'),apply=node('button','moveApply');
  const undo=node('button','moveUndo',t('撤销本次迁移','復原本次遷移','Undo this move','今回の移行を元に戻す'));
  status.setAttribute('role','status');
  actions.append(select,apply);
  section.append(fields,folders,preview,cancel,status,list,actions,undo);
  $('customRoots').after(section);
  const stop=t('请先解除保护。','請先解除保護。','Stop protection first.','先に保護を停止してください。');
  const stale=t('路径或配置已变化，请重新预览。','路徑或設定檔已變更，請重新預覽。',
    'Paths or profiles changed. Preview again.','パスまたは設定が変わりました。再度確認してください。');
  const labels={
    missing:t('目标文件缺失','目標檔案遺失','Target missing','移行先なし'),
    skipped:t('目标无法核对','無法確認目標','Cannot verify target','確認できません'),
    conflict:t('路径冲突','路徑衝突','Path conflict','パスが重複'),
    source:t('来源冲突','來源衝突','Source conflict','出所が一致しません'),
    identity:t('多个来源，无法确认','有多個來源，無法確認','Ambiguous sources','出所が複数あります'),
    ambiguous:t('多个候选，无法确认','有多個候選項目','Ambiguous matches','候補が複数あります'),
    relative:t('相对路径','相對路徑','Relative path','相対パス'),
    unknown:t('来源未验证','來源未驗證','Unverified source','出所は未確認'),
    id:t('相同来源 ID','相同來源 ID','Same source ID','同じ出所 ID')
  };
  let running=null,rollback=null;
  function reset(){
    if(running!==null)invoke('cancel_discovery',{request:running}).catch(()=>{});
    running=null;
    fields.inert=preview.disabled=undo.disabled=false;
    cancel.hidden=actions.hidden=true;
    status.textContent='';
    list.replaceChildren();
    select.onclick=apply.onclick=null;
    if(rollback&&rollback.after!==config)rollback=null;
    undo.hidden=!rollback;
  }
  resetMigration=reset;
  reset();
  section.ontoggle=()=>{
    if(!section.open){
      if(running!==null)resetDiscovery();
      return;
    }
    const suggestions=new Map();
    for(const {paths} of config.games){
      for(const path of paths){
        if(!/^[a-z]:[\\/]/i.test(path))continue;
        const parts=path.replaceAll('/','\\').split('\\');
        for(let i=2;i<parts.length&&suggestions.size<512;i++){
          if(i>6&&i<parts.length-3)continue;
          const root=parts.slice(0,i).join('\\');
          suggestions.set(pathKey(root),root);
        }
      }
    }
    folders.replaceChildren(...[...suggestions.values()].map(path=>new Option(path,path)));
  };
  $('kit').addEventListener('close',()=>{
    if($('kit').open)return;
    section.open=false;
    oldRoot.value=oldRoot.title=newRoot.value=newRoot.title='';
    folders.replaceChildren();
  });

  const clean=path=>path.replaceAll('/','\\').replace(/\\+$/,'');
  const validRoot=path=>/^[a-z]:\\/i.test(path)&&path.slice(3).split('\\').every(
    part=>part&&!/[<>:"|?*\x00-\x1f]|[. ]$/.test(part));
  const inside=(path,root)=>pathKey(path).startsWith(pathKey(root)+'\\');
  function entries(original,from,to){
    const rows=[],depth=from.split('\\').length;
    original.games.forEach((game,index)=>game.paths.forEach((path,slot)=>{
      if(!inside(path,from))return;
      const relative=path.replaceAll('/','\\').split('\\').slice(depth).join('\\');
      rows.push({index,slot,path,target:to+'\\'+relative});
    }));
    return rows;
  }

  // Accept a new relative path, or a unique platform match under the chosen
  // destination. Never fall back to a same-named file from another game.
  async function match(original,rows,to,serial){
    const report=await invoke('discover_games',{request:serial});
    if(serial!==running||!$('kit').open)throw 'cancelled';
    const owners=new Map(),taken=new Set(),byPath=new Map(),byId=new Map();
    // Use the whole scan to identify current manual bindings, including
    // sibling EXEs outside both folders. Only destinations are root-limited.
    for(const {source_id:id,paths} of report.games){
      if(!id)continue;
      for(const path of paths){
        if(!validPath(path))continue;
        const key=pathKey(path);
        if(!byPath.has(key))byPath.set(key,new Set());
        if(byPath.get(key).has(id))continue;
        byPath.get(key).add(id);
        if(!inside(path,to))continue;
        if(!byId.has(id))byId.set(id,[]);
        byId.get(id).push(path);
      }
    }
    const identities=original.games.map((game,index)=>{
      const ids=new Set();
      if(game.source_id)ids.add(game.source_id);
      for(const path of game.paths){
        const key=pathKey(path);
        taken.add(key);
        for(const id of byPath.get(key)||[])ids.add(id);
      }
      // An ID with multiple owners is unavailable to every profile.
      for(const id of ids)owners.set(id,owners.has(id)?-1:index);
      return [...ids];
    });
    const states=await gamePathStates(rows.map(r=>r.target),serial);
    const fallback=[],claims=new Map(),sources=new Map(),destinations=new Map();
    rows.forEach((row,i)=>{
      const game=original.games[row.index];
      row.origins=identities[row.index];
      if(row.origins.length>1){row.error='identity';return;}
      const id=row.origins[0];
      const choices=byId.get(id)||[];
      row.reason='relative';
      if(states[i]==='missing'){
        const same=choices.filter(p=>basename(p).toLowerCase()===basename(row.path).toLowerCase());
        const pool=same.length?same:game.paths.length===1?choices:[];
        if(pool.length!==1){row.error=pool.length>1?'ambiguous':'missing';return;}
        row.target=pool[0];
        row.reason='id';
        fallback.push(row);
      }else if(states[i]==='skipped'){row.error='skipped';return;}
      const key=pathKey(row.target);
      row.sources=[...byPath.get(key)||[]];
      if(row.sources.length>1){row.error='identity';return;}
      const source=row.sources[0];
      if(taken.has(key)){row.error='conflict';return;}
      if(source&&((id&&id!==source)||(owners.has(source)&&owners.get(source)!==row.index))){
        row.error='source';return;
      }
      if(!source&&choices.length){row.error='ambiguous';return;}
      if(claims.has(key))row.error=claims.get(key).error='conflict';
      claims.set(key,row);
      if(source){
        if(!sources.has(source))sources.set(source,[]);
        sources.get(source).push(row);
        if(!destinations.has(row.index))destinations.set(row.index,[]);
        destinations.get(row.index).push(row);
      }
    });
    for(const matches of sources.values()){
      if(matches.some(r=>r.index!==matches[0].index))matches.forEach(r=>r.error='source');
    }
    for(const matches of destinations.values()){
      if(matches.some(r=>r.sources[0]!==matches[0].sources[0]))matches.forEach(r=>r.error='identity');
    }
    const checked=await gamePathStates(fallback.map(r=>r.target),serial);
    fallback.forEach((r,i)=>{if(checked[i]!=='available')r.error=checked[i];});
    return report;
  }

  function render(rows,original,report){
    const fragment=document.createDocumentFragment(),choices=[];
    for(const row of rows){
      const label=node('label'),box=node('input'),game=original.games[row.index];
      box.type='checkbox';
      box.disabled=!!row.error;
      if(!row.error)choices.push({box,row});
      const text=node('span',null,game.name+' · '+labels[row.error||row.reason]);
      if(!row.error&&(!row.origins.length||!row.sources.length))text.append(' · '+labels.unknown);
      const ids=[...new Set([...row.origins,...row.sources||[]])];
      if(ids.length)text.append(' · '+ids.join(' → '));
      text.append(node('small',null,row.path+'\n→ '+row.target));
      label.append(box,text);
      fragment.append(label);
      box.onchange=update;
    }
    list.replaceChildren(fragment);
    status.textContent=[t('可迁移','可遷移','Ready','移行可能')+' '+choices.length+' / '+rows.length,
      ...discoverySummary({...report,checked:0})].join(' · ');
    const picked=()=>choices.filter(c=>c.box.checked).map(c=>c.row);
    function update(){
      const count=picked().length;
      select.textContent=count===choices.length?t('取消全选','取消全選','Select none','全解除'):t('全选可迁移项','全選可遷移項目','Select ready paths','移行可能な項目をすべて選択');
      apply.disabled=!count;
      apply.textContent=t('备份并迁移','備份並遷移','Back up and move','バックアップして移行')+' · '+count;
    }
    actions.hidden=!choices.length;
    select.onclick=()=>{
      const all=picked().length===choices.length;
      for(const {box} of choices)box.checked=!all;
      update();
    };
    apply.onclick=()=>run(original,picked());
    update();
  }

  async function run(original,selection){
    if(pending||running!==null||fields.inert)return;
    if(selection&&active){status.textContent=stop;return;}
    if(original!==config){reset();status.textContent=stale;return;}
    const from=clean(oldRoot.value),to=clean(newRoot.value);
    resetDiscovery();
    $('kitMsg').textContent='';
    if(!validRoot(from)||!validRoot(to)||pathKey(from)===pathKey(to)){
      status.textContent=badFolder;return;
    }
    const rows=entries(original,from,to);
    if(!rows.length){
      status.textContent=t('旧目录下没有已绑定的游戏。','舊資料夾下沒有已繫結的遊戲。','No game paths under the old folder.','旧フォルダーに登録済みのゲームがありません。');
      return;
    }
    const serial=running=discoveryId;
    const stillOpen=()=>serial===running&&serial===discoveryId&&$('kit').open;
    fields.inert=preview.disabled=undo.disabled=$('findGames').disabled=$('checkPaths').disabled=true;
    cancel.hidden=false;
    status.textContent=t('正在核对来源和文件…','正在核對來源和檔案…','Checking sources and files…','出所とファイルを確認中…');
    try{
      const report=await match(original,rows,to,serial);
      if(!stillOpen())return;
      if(pending||original!==config){status.textContent=stale;return;}
      if(!selection)return render(rows,original,report);
      if(active){status.textContent=stop;return;}
      const checked=new Map(rows.map(r=>[pathKey(r.path),r]));
      if(!selection.length||selection.some(row=>{
        const now=checked.get(pathKey(row.path));
        return !now||now.error||row.target!==now.target||row.reason!==now.reason||
          row.origins[0]!==now.origins[0]||row.sources[0]!==now.sources[0];
      })){
        status.textContent=stale;
        return;
      }
      // commit writes the mandatory pre-change undo snapshot before the data.
      // Require both configurations to fit so the move can be undone in full.
      checkBackupSize(original);
      const next=structuredClone(original);
      for(const {index,slot,target} of selection)next.games[index].paths[slot]=target;
      cancel.hidden=true;
      if(!await commit(next,editing)){status.textContent=$('toast').textContent;return;}
      rollback={before:original,after:next};
      discardLibrary();
      undo.hidden=false;
      status.textContent=t('已迁移路径','已遷移路徑','Paths updated','移行したパス')+' × '+selection.length;
    }catch(e){if(stillOpen())status.textContent=errorText(e);}
    finally{
      if(stillOpen()){
        running=null;
        fields.inert=preview.disabled=undo.disabled=$('findGames').disabled=$('checkPaths').disabled=false;
        cancel.hidden=true;
      }
    }
  }
  preview.onclick=()=>run(config);
  cancel.onclick=()=>resetDiscovery();
  undo.onclick=async()=>{
    if(pending||running!==null)return;
    if(active){status.textContent=stop;return;}
    if(!rollback||rollback.after!==config){reset();status.textContent=stale;return;}
    const before=rollback.before;
    if(!await commit(before,editing)){status.textContent=$('toast').textContent;return;}
    rollback=null;
    resetDiscovery();
    status.textContent=t('已撤销整批迁移。','已復原本次遷移。','Move undone.','移行を元に戻しました。');
  };
})();
