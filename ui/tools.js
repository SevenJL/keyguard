'use strict';

// Only a deliberate, foreground capture supplies a chord. Tests never synthesize input.
let recording = false, testSerial = 0;
const recordText = $('record').querySelector('span');
function captureUI(value) {
  recording = value;
  syncInputOptions();
  recordText.textContent = value ? (local('取消录入','Cancel recording','取得を中止')) : tr('录入快捷键');
  for (const control of [...$('mods').children,$('key'),$('tryRule'),$('save')]) control.disabled = value;
  if (!value) preview();
}
async function cancelRecording() {
  if (!recording) return;
  testSerial++;
  captureUI(false);
  $('recordNote').textContent = local('已取消录入','Recording canceled','取得を中止しました');
  await invoke('cancel_capture').catch(()=>{});
}
function closeShortcutEditor(){
  testSerial++;
  if(recording)cancelRecording();
  endRehearsal();
}
// Cancel immediately, even when the same dialog is reopened before the queued
// close event is delivered. Keep close as a fallback for older WebView2 builds.
$('custom').addEventListener('beforetoggle',event=>{
  if(event.newState==='closed')closeShortcutEditor();
});
$('custom').addEventListener('close',()=>{if(!$('custom').open)closeShortcutEditor();});
window.addEventListener('blur',cancelRecording);
$('record').onclick = async () => {
  if (recording) return cancelRecording();
  const serial=++testSerial;
  captureUI(true);
  $('testResult').textContent='';
  $('recordNote').textContent = local('请在 8 秒内按下并松开组合键，Esc 取消。','Press one shortcut and release within 8s. Esc cancels.','8 秒以内にキーを押して離してください。Esc でキャンセル。');
  try {
    const entry=await invoke('capture');
    if (serial!==testSerial) return;
    if (!entry || invalid(entry)) {
      $('recordNote').textContent = local('已取消、超时或组合不支持。','Canceled, timed out or unsupported.','キャンセル、時間切れ、または未対応です。');
      return;
    }
    for (const b of $('mods').children) b.ariaPressed=String(Boolean(entry.mods & Number(b.value)));
    $('key').value=String(entry.key);
    $('recordNote').textContent = local('录入完成，请确认下方组合。','Captured. Review the shortcut below.','下のキーを確認してください。');
  } catch(e) {
    $('recordNote').textContent=String(e)==='releaseKeys'?tr('请松开所有按键，再开始录入'):local('录入失败，请手动选择。','Capture failed. Choose keys manually.','手動で選んでください。');
  } finally {
    if (serial===testSerial) captureUI(false);
  }
};
$('testPanel').onclick = () => {
  $('add').onclick();
  $('shortcutTitle').textContent = tr('按键测试');
  $('key').value='115';
  for (const b of $('mods').children) b.ariaPressed=String(b.value==='1');
  preview();
};
$('tryRule').onclick = () => testCombination(customKey(),false);
async function testCombination(entry,live) {
  const serial=++testSerial,profile=current(),version=revision;
  const stillCurrent=()=>{
    if(serial!==testSerial||!$('custom').open||version!==revision||profile!==current())return false;
    if(!live)return idOf(customKey())===idOf(entry);
    if(!rehearsalTimer)return false;
    if(performance.now()>=rehearsalEnd||!document.hasFocus()){
      endRehearsal();
      return false;
    }
    return true;
  };
  try {
    const outcome=await invoke('test_rule',{chord:entry,selected:[...chosen].map(chord),flex:(profile?.flex??[]).map(chord),whitelist:(profile?.whitelist??[]).map(chord)});
    if(!stillCurrent())return;
    const hit=outcome?.main??(outcome?.key?outcome:null);
    const result=outcome?.trigger?triggerNotice():
      hit?tr('预计拦截')+' · '+keysOf(idOf(hit)).join(' + ')+(outcome.unavailable?' · '+blockedNotice():modeSuffix(profile,idOf(hit))):
      tr('预计放行')+(outcome?.whitelisted?' · '+local('白名单','Exception','例外'):'');
    const actual=keysOf(idOf(entry)).join(' + ');
    $('testResult').textContent=[currentName(),!hit||idOf(hit)!==idOf(entry)?actual:'',outcome?.win?tr('Win 被拦截'):'',result].filter(Boolean).join(' · ');
    $('testResult').classList.toggle('hit',Boolean(hit||outcome?.win));
  } catch { if(stillCurrent())$('testResult').textContent=local('无法测试此组合','Test unavailable','テスト失敗'); }
}

async function setPause(seconds) {
  if (!active || pending) return;
  pending=true;
  revision++;
  try { sync(await invoke('pause',{seconds})); }
  catch { notify(local('无法更改暂停时间','Could not change timer','時間を変更できません')); }
  finally { pending=false; renderStatus(); }
}
$('pauseBtn').onclick = () => paused ? setPause(0) : $('pauseDialog').showModal();
for (const button of document.querySelectorAll('[data-sec]')) button.onclick=()=>{
  $('pauseDialog').close();
  setPause(Number(button.dataset.sec));
};

async function displayStats() {
  if (!$('statistics').open) return;
  try {
    const [all,groups]=await Promise.all([invoke('statistics'),invoke('game_counts').catch(()=>[])]);
    const group=$('group'), name=group.value;
    if([...group.options].slice(1).map(o=>o.value).join('\n')!==groups.map(g=>g[0]).join('\n')){
      group.replaceChildren(new Option(tr('全部配置'),''),...groups.map(([n])=>new Option(n,n)));
      group.value=name;
    }
    group.hidden=!groups.length;
    const rows=(groups.find(([n])=>n===name)?.[1]??all).sort((a,b)=>b[1]-a[1]);
    const total=rows.reduce((n,row)=>n+row[1],0);
    $('totals').textContent=total+local(' 次拦截',' blocked',' 回遮断')+' · '+rows.length+local(' 个组合',' shortcuts',' 件');
    const chart=document.createDocumentFragment();
    for (const [rule,num] of rows) {
      const row=document.createElement('div');
      const bar=document.createElement('progress');
      bar.max=rows[0][1];
      bar.value=num;
      const n=document.createElement('strong');
      n.textContent=num;
      row.append(combo(idOf(rule)),bar,n);
      chart.append(row);
    }
    if (!total) chart.append(local('本轮尚无拦截记录。','No shortcuts blocked yet.','まだ遮断していません。'));
    $('chart').replaceChildren(chart);
  } catch { $('totals').textContent=local('暂时无法读取统计','Statistics unavailable','統計を取得できません'); }
}
$('group').onchange=displayStats;
let statsTimer;
$('report').onclick=()=>{
  $('statistics').showModal();
  displayStats();
  statsTimer=setInterval(displayStats,1000);
};
$('statistics').onclose=()=>clearInterval(statsTimer);

// Backups contain profiles only, never preferences, startup options or counters.
function validateBackup(data,{allowDuplicateSources=false}={}) {
  function check(ok) { if (!ok) throw new Error('Invalid backup'); }
  check(['keyguard-1','keyguard-2'].includes(data?.format));
  const c=data.config;
  check(typeof c.automatic==='boolean' && typeof c.fullscreen==='boolean' && !(c.automatic && c.fullscreen));
  check(Array.isArray(c.games) && (c.games_full===undefined||typeof c.games_full==='boolean'));
  check(c.exclude===undefined||Array.isArray(c.exclude)&&c.exclude.every(validPath));
  const paths=new Set(), titles=new Set();
  const rules=ids=>{
    check(Array.isArray(ids) && ids.length===new Set(ids).size && ids.every(id=>
      typeof id==='string' && id===idOf(chord(id)) && !invalid(chord(id))));
    return ids;
  };
  for (const game of c.games) {
    check(game && typeof game==='object');
    check(game.disabled===undefined||typeof game.disabled==='boolean');
    check(typeof game.name==='string' && game.name.trim().length && game.name.length<=40 && !/[\x00-\x1f]/.test(game.name));
    const title=game.name.trim().toLowerCase();
    check(!titles.has(title));
    titles.add(title);
    check(Array.isArray(game.paths) && game.paths.length>0);
    for (const path of game.paths) {
      check(validPath(path) && path.length<=32767 && !/[\x00-\x1f<>"|*?]/.test(path) && !paths.has(pathKey(path)));
      paths.add(pathKey(path));
    }
  }
  const out=wire(c,rules);
  if(!allowDuplicateSources&&duplicateSources(out.games).length)throw 'duplicateSource';
  for(const part of [out,...out.games]){
    const selected=new Set(part.selected);
    check(part.flex.every(id=>selected.has(id)&&id!=='0:91'));
    const modes=[...part.double??[],...part.hold??[]];
    check(modes.length===new Set(modes).size && modes.every(id=>selected.has(id)));
  }
  return out;
}
let staged=null, importSerial=0;
function clearImport() {
  importSerial++;
  staged=null;
  $('importBox').hidden=true;
  configureRestoreScope(null);
  $('file').value='';
  $('importDetail').replaceChildren();
  $('sourceResolution')?.remove();
}
function reportOption(text) { $('optionsMsg').textContent=text; }
$('cancelImport').onclick=clearImport;
$('options').onclose=clearImport;
async function saveBackup(share){
  try {
    const payload=share?{format:'keyguard-rules-1',selected:current().selected,flex:current().flex}:fullBackup(wire(config,ids=>ids));
    const data=JSON.stringify(payload);
    if(utf8Size(data)>backupLimit)throw 'backupTooLarge';
    if (await invoke('export_config',{data})) reportOption(tr('配置已导出'));
  } catch (e) { reportOption(errorText(e)); }
}
$('export').onclick=()=>saveBackup(false);
$('share').onclick=()=>saveBackup(true);
$('import').onclick=()=>{
  clearImport();
  if (active) return reportOption(tr('请先解除保护再导入。'));
  $('file').click();
};
function importChanges(next,shared){
  const changes=[];
  const compare=(title,old,item)=>{
    const rows=profileDiff(old,item,shared);
    if(rows.length)changes.push(title,...rows);
  };
  if(shared)compare(currentName(),current(),current(next));
  else{
    const scope=c=>tr(c.automatic?'指定游戏':c.fullscreen?'全屏':'全局');
    if(scope(config)!==scope(next))changes.push(scope(config)+' → '+scope(next));
    if(!!config.no_replay!==!!next.no_replay)changes.push((next.no_replay?'+ ':'− ')+profileFields.noReplay);
    if(config.games_full!==next.games_full)changes.push((next.games_full?'+ ':'− ')+tr('仅全屏'));
    for(const path of config.exclude)if(!next.exclude.includes(path))changes.push('− '+tr('全屏模式排除名单')+' · '+path);
    for(const path of next.exclude)if(!config.exclude.includes(path))changes.push('+ '+tr('全屏模式排除名单')+' · '+path);
    compare(tr('全局'),config,next);
    const old=new Map(config.games.map(g=>[g.name,g]));
    for(const game of next.games){
      if(old.has(game.name))compare(game.name,old.get(game.name),game);
      else changes.push('+ '+game.name);
      old.delete(game.name);
    }
    for(const name of old.keys())changes.push('− '+name);
  }
  return changes;
}
function renderBackup(c,index,{summary,parts,changes,notes=[],button=tr('确认替换配置')}){
  $('importSummary').textContent=summary;
  const detail=$('importDetail');
  detail.replaceChildren();
  detail.scrollTop=0;
  if(changes.length){
    const diff=document.createElement('div');
    diff.textContent=[local('变更预览','Changes','変更点'),...changes].join('\n');
    detail.append(diff,local('替换后的配置','Resulting profiles','置換後の設定')+'\n');
  }
  if(notes.length)detail.append(notes.join('\n')+'\n');
  for(const item of parts){
    const line=document.createElement('div');
    const rules=item.selected.map(id=>profileChord(id)+modeSuffix(item,id,c)+(item.flex.includes(id)?' ('+tr('包含匹配')+')':'')).join(', ');
    line.textContent=[(item.disabled?'⏸ ':'')+item.name+' · '+item.selected.length,...item.paths,...profileMetadata(item),rules].join('\n');
    detail.append(line);
  }
  staged={c,index};
  $('importBox').hidden=false;
  $('applyImport').textContent=button;
  $('applyImport').hidden=false;
  $('applyImport').scrollIntoView({block:'nearest'});
}
async function stageBackup(source,undo=false,salvage=false){
  const serial=++importSerial;
  staged=null;
  configureRestoreScope(null);
  $('sourceResolution')?.remove();
  $('importBox').hidden=true;
  reportOption('');
  try {
    const data=await source;
    const shared=data.format==='keyguard-rules-1';
    if(shared){
      if(needsRecovery)throw Error('Full backup required');
      const copy=structuredClone(config);
      Object.assign(current(copy),{selected:data.selected,flex:data.flex??[],double:[],hold:[],whitelist:[]});
      data.config=copy;
      data.format='keyguard-2';
    }
    if(serial!==importSerial||!$('options').open||active)return;
    const c=validateBackup(data,{allowDuplicateSources:true});
    const conflicts=duplicateSources(c.games);
    if(conflicts.length){
      resolveSources(c,conflicts,serial,corrected=>stageBackup({...data,config:corrected},undo,salvage));
      return;
    }
    const oversized=fullBackupSize(encodeProfile(c))>backupLimit;
    const allowSingle=!shared&&!needsRecovery&&!salvage&&c.games.length>0;
    if(oversized&&!salvage&&!allowSingle)throw 'backupTooLarge';
    await invoke('validate_config',{config:nativeConfig(c)});
    if (!$('options').open || active || serial!==importSerial) return;
    const showAll=()=>{
      // A legacy snapshot can exceed the current export limit. Its individual
      // games are still recoverable when the resulting profile set fits.
      if(oversized&&!salvage){
        staged=null;
        $('importDetail').replaceChildren();
        $('importSummary').textContent=local('无法整份恢复。可选择单款游戏进行预览。','Full restore unavailable. Select one game to preview.','一括復元できません。ゲームを 1 つ選択してください。');
        $('applyImport').hidden=true;
        $('importBox').hidden=false;
        reportOption(backupTooLarge());
        $('importSummary').scrollIntoView({block:'nearest'});
        return;
      }
      const summary=shared?tr('替换当前规则')+' · '+currentName():
        (undo?tr('撤销上次修改'):tr('将替换现有配置。'))+' · '+
        tr(c.automatic?'指定游戏':c.fullscreen?'全屏':'全局')+' · '+c.games.length;
      const parts=shared?[{...current(c),name:currentName(),paths:[]}]:[{...c,name:tr('全局'),paths:[]},...c.games];
      const changes=needsRecovery?[]:importChanges(c,shared);
      const notes=[];
      if(salvage&&data.skipped.length)notes.push(tr('未恢复的游戏')+' · '+data.skipped.join(', '));
      if(salvage&&oversized)notes.push(backupTooLarge());
      if(!shared){
        if(c.games_full)notes.push(tr('仅全屏'));
        if(c.no_replay)notes.push(profileFields.noReplay);
        for(const path of c.exclude)notes.push('− '+path);
      }
      renderBackup(c,shared?editing:0,{summary,parts,changes,notes});
      staged.salvage=salvage;
    };
    configureRestoreScope(allowSingle?c:null,showAll);
    showAll();
  } catch (error) {
    if(serial!==importSerial)return;
    clearImport();
    if(error==='backupTooLarge'||error==='backupFileTooLarge'||error==='duplicateSource')return reportOption(errorText(error));
    reportOption(tr(salvage?'无法自动修复，请撤销、导入备份或预览默认规则。':'备份无效，请检查文件大小、路径或保留组合。'));
  }
}
$('file').onchange=()=>{
  const file=$('file').files[0];
  if(file)stageBackup(file.size>backupLimit?Promise.reject('backupFileTooLarge'):file.text().then(JSON.parse));
};
$('undo').onclick=()=>{
  clearImport();
  const data=localStorage.getItem(undoKey);
  if(!data)return reportOption(tr('暂无可撤销的修改'));
  stageBackup(Promise.resolve().then(()=>({format:'keyguard-2',config:JSON.parse(data)})),true);
};
$('applyImport').onclick=()=>{
  if (!staged || active || pending) return;
  let saved;
  try {
    saved=saveConfig(staged.c,{salvage:staged.salvage});
  }catch(error){return reportOption(errorText(error));}
  needsRecovery=false;
  config=staged.c;
  changeEditor(staged.index);
  clearImport();
  switchTab('common');
  renderStatus();
  $('options').close();
  notify(saved?.warning??tr('已导入配置，保护保持关闭。'));
};

const scheme=matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const value=$('theme').value;
  document.documentElement.classList.add('switching-theme');
  document.documentElement.classList.toggle('dark',value==='dark'||(value==='system'&&scheme.matches));
  requestAnimationFrame(()=>requestAnimationFrame(()=>document.documentElement.classList.remove('switching-theme')));
}
$('theme').value=localStorage.getItem('keyguard.theme') || 'system';
applyTheme();
scheme.onchange=applyTheme;
$('theme').onchange=()=>{
  localStorage.setItem('keyguard.theme',$('theme').value);
  applyTheme();
};
$('language').value=locale;
$('language').onchange=()=>{
  localStorage.setItem('keyguard.language',$('language').value);
  location.reload();
};
invoke('language',{english:en,locale}).catch(()=>{});
const consentKey=()=>encodeProfile(config);
function authorizedGames(){
  return !needsRecovery && localStorage.getItem(consentStorage)===consentKey();
}
function displayStartup(value){
  $('autorun').indeterminate=value===null;
  $('autorun').checked=value==='current'||value===true;
  $('stale').hidden=value!=='stale';
  $('autoGames').disabled=needsRecovery||!$('autorun').checked||!config.automatic||!usable(config);
  $('autoGames').checked=authorizedGames()&&!$('autoGames').disabled;
}
$('autoGames').onchange=()=>{
  try{
    if($('autoGames').checked)localStorage.setItem(consentStorage,consentKey());
    else localStorage.removeItem(consentStorage);
  }catch{
    $('autoGames').checked=authorizedGames();
    reportOption(tr('保存失败，已保留原配置。'));
  }
};
let startupRequest=0;
async function startup(enabled){
  const request=++startupRequest;
  const box=$('autorun');
  if(enabled!==undefined)reportOption('');
  box.disabled=$('autoGames').disabled=$('fixRun').disabled=$('delRun').disabled=true;
  $('startupError').hidden=true;
  try {
    const value=await invoke('startup',enabled===undefined?undefined:{enabled});
    if(enabled===false)localStorage.removeItem(consentStorage);
    if(request!==startupRequest)return;
    displayStartup(value);
    if(enabled!==undefined)reportOption(tr('登录启动设置已保存'));
  } catch (e) {
    const value=enabled===undefined?null:await invoke('startup').catch(()=>null);
    if(request!==startupRequest)return;
    displayStartup(value);
    $('startupMessage').textContent=tr(value===null?'无法读取启动状态':String(e)==='longStartup'?'登录启动路径过长':'无法更改登录启动设置');
    $('startupError').hidden=false;
  } finally {
    if(request===startupRequest){
      box.disabled=box.indeterminate;
      $('fixRun').disabled=$('delRun').disabled=false;
    }
  }
}
$('settings').onclick=()=>{
  reportOption('');
  showRecovery();
  showSnapshots();
  $('autoGames').disabled=true;
  $('options').showModal();
  startup();
};
$('retryStartup').onclick=()=>startup();
$('autorun').onchange=()=>startup($('autorun').checked);
$('delRun').onclick=()=>startup(false);
$('fixRun').onclick=()=>startup(true);
$('autoCheck').checked=localStorage.getItem('keyguard.autoCheck')==='yes';
$('autoCheck').onchange=()=>localStorage.setItem('keyguard.autoCheck',$('autoCheck').checked?'yes':'no');
const appVersion=invoke('version').catch(()=>null);
appVersion.then(v=>{ $('build').textContent=v?'v'+v:''; });
function newer(a,b) {
  const x=a.split('.').map(Number),y=b.split('.').map(Number);
  for (let i=0;i<3;i++) if (x[i]!==y[i]) return x[i]>y[i];
  return false;
}
async function checkUpdate(automatic=false) {
  $('checkUpdate').disabled=true;
  $('updateState').textContent=local('正在检查 GitHub…','Checking GitHub…','GitHub を確認中…');
  try {
    const current=await appVersion;
    const response=await fetch('https://api.github.com/repos/SevenJL/keyguard/releases/latest',
      {credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(response.status===429 || (response.status===403 && response.headers.get('x-ratelimit-remaining')==='0'))throw Error('limited');
    if (!response.ok || !current) throw Error('Unavailable');
    const {tag_name:tag}=await response.json();
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw Error('Invalid tag');
    const available=newer(tag.slice(1),current);
    const message=available ? (local('发现新版 · ','Available · ','更新あり · '))+tag : (local('已是最新版','Up to date','最新版です'));
    $('updateState').textContent=message;
    $('releasePage').textContent=tr('查看新版');
    $('releasePage').hidden=!available;
    $('checkUpdate').hidden=available;
    $('settings').classList.toggle('update',available);
    if (automatic && available) notify(message);
  } catch(e) {
    $('releasePage').hidden=false;
    $('releasePage').textContent=local('发布页','Releases','リリース');
    $('updateState').textContent=e.message==='limited'?local('GitHub 限流，请稍后重试','GitHub rate limit. Retry later.','GitHub の回数制限です'):local('检查失败，请稍后再试。','Check failed. Try again later.','後でもう一度お試しください。');
  } finally { $('checkUpdate').disabled=false; }
}
$('checkUpdate').onclick=()=>checkUpdate();
$('releasePage').onclick=()=>invoke('open_release').catch(()=>reportOption(local('无法打开浏览器','Cannot open browser','ブラウザーを開けません')));
if ($('autoCheck').checked && !sessionStorage.getItem('keyguard.checked')) {
  sessionStorage.setItem('keyguard.checked','1');
  checkUpdate(true);
}
