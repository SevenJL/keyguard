'use strict';

// These are common assignments, never claims about who registered a hotkey.
const library=new Map(presets);
for(const [id,zh,english,japanese] of [
 ['8:65','快速设置','Quick settings','クイック設定'],['8:66','聚焦通知区域','Notification area','通知領域'],
 ['8:67','系统助手（视版本而定）','Assistant (varies by OS)','アシスタント（OS による）'],
 ['8:70','反馈中心','Feedback Hub','フィードバック Hub'],['8:72','语音输入','Voice typing','音声入力'],
 ['8:73','系统设置','Windows settings','Windows の設定'],['8:75','投放屏幕','Cast','キャスト'],
 ['8:78','通知与日历','Notifications','通知とカレンダー'],['8:80','投影模式','Projection','表示モード'],
 ['8:81','系统搜索','Windows search','検索'],['8:83','系统搜索','Windows search','検索'],
 ['8:84','切换任务栏应用','Cycle taskbar apps','タスクバーを移動'],['8:85','辅助功能','Accessibility','アクセシビリティ'],
 ['8:86','剪贴板历史','Clipboard history','クリップボードの履歴'],['8:87','小组件','Widgets','ウィジェット'],
 ['8:88','快捷菜单','Quick link menu','クイックリンク'],['8:90','贴靠布局','Snap layouts','スナップ レイアウト'],
 ['8:37','向左贴靠','Snap left','左に配置'],['8:39','向右贴靠','Snap right','右に配置'],
 ['8:38','最大化窗口','Maximize','最大化'],['8:40','还原或最小化','Restore or minimize','元に戻す・最小化'],
 ['8:44','截图并保存','Save screenshot','スクリーンショットを保存'],['9:44','游戏栏截图','Game Bar screenshot','Game Bar で撮影'],
 ['9:77','游戏栏麦克风','Game Bar mic','Game Bar マイク'],['9:71','录制最近片段','Record last moments','直前の録画'],
 ['8:190','表情面板','Emoji panel','絵文字'],['8:186','表情面板','Emoji panel','絵文字'],
 ['8:187','放大镜放大','Zoom in','拡大'],['8:189','放大镜缩小','Zoom out','縮小'],
 ['8:27','关闭放大镜','Exit magnifier','拡大鏡を終了'],['8:19','系统信息','System info','システム情報'],
 ['10:68','新建虚拟桌面','New desktop','仮想デスクトップを追加'],['10:115','关闭虚拟桌面','Close desktop','仮想デスクトップを閉じる'],
 ['10:37','上一个虚拟桌面','Previous desktop','前のデスクトップ'],['10:39','下一个虚拟桌面','Next desktop','次のデスクトップ'],
 ['12:37','移至左侧显示器','Move to left monitor','左のモニターに移動'],['12:39','移至右侧显示器','Move to right monitor','右のモニターに移動'],
 ['12:77','还原最小化窗口','Restore minimized windows','最小化を元に戻す'],
 ['1:13','切换全屏（部分游戏）','Fullscreen in some games','一部のゲームで全画面'],
 ['1:44','截取当前窗口','Capture window','ウィンドウを撮影'],['1:32','窗口控制菜单','Window menu','ウィンドウ メニュー'],
 ['3:65','常见应用截图','App screenshot','アプリの撮影'],['3:90','常见游戏覆盖层','Game overlay','ゲームのオーバーレイ'],
 ['4:9','游戏覆盖层或反向导航','Overlay or back navigation','オーバーレイ・逆移動'],
 ['6:83','另存为或截图','Save as or capture','名前を付けて保存・撮影'],
 ['6:84','恢复关闭的标签页','Reopen tab','閉じたタブを開く'],['2:9','下一个标签页','Next tab','次のタブ'],
 ['6:9','上一个标签页','Previous tab','前のタブ'],['2:115','关闭文档','Close document','文書を閉じる'],
 ['2:83','保存','Save','保存'],['2:70','查找','Find','検索'],['2:84','新建标签页','New tab','新しいタブ'],
 ['2:78','新建窗口','New window','新しいウィンドウ'],['2:82','刷新','Reload','再読み込み'],
 ['2:90','撤销','Undo','元に戻す'],['2:89','重做','Redo','やり直す'],['2:65','全选','Select all','すべて選択'],
 ['2:67','复制','Copy','コピー'],['2:86','粘贴','Paste','貼り付け'],['2:88','剪切','Cut','切り取り']
]){
  library.set(id,local(zh,english,japanese));
}
for(let n=0;n<10;n++){
  for(const [m,z,e,j] of [[8,'任务栏应用','Taskbar app','タスクバー'],[12,'新开任务栏实例','New taskbar instance','新しいインスタンス'],[10,'上次活动窗口','Last active window','最後のウィンドウ'],[9,'任务栏跳转列表','Jump list','ジャンプ リスト']]){
    library.set(m+':'+(48+n),local(z,e,j)+' '+(n||10));
  }
}

let checking=false, pinned=null, scanSequence=0;
const scans=[];
function errorText(e){
  if(e==='duplicateSource')return local('多款游戏使用同一来源 ID。','Several games use the same source ID.','複数のゲームが同じ出所 ID を使用しています。');
  if(e==='backupTooLarge')return backupTooLarge();
  if(e==='backupFileTooLarge')return local('文件超过 1 MiB，无法导入。','The file exceeds the 1 MiB import limit.','ファイルが 1 MiB を超えています。');
  const messages={invalidPath:'请选择完整的 EXE 路径',duplicatePath:'该程序已经加入',invalidGame:'请检查名称和绑定路径',
    invalidRule:'按键无效',emptyRules:'请至少选择一项规则',scanError:'扫描失败',hookError:'无法开启保护',stopError:'无法解除保护，请退出程序',
    dialogError:'无法打开文件选择器',badMode:'配置模式冲突',longStartup:'登录启动路径过长',
    'Invalid configuration or file exceeds 1 MiB':'配置无效或超过 1 MiB','Choose a .json file':'请选择 JSON 文件'};
  const str=String(e),key=str.split(' (')[0];
  return Object.hasOwn(messages,key)?tr(messages[key])+str.slice(key.length):str;
}

$('history').onclick=()=>{
  const items=[...new Set([pinned,...scans.slice().reverse()].filter(Boolean))];
  $('baseline').replaceChildren(new Option(tr('自动对比上一次'),''),...items.map(s=>new Option('#'+s.seq+' · '+s.time,String(s.seq))));
  $('baseline').value=pinned?String(pinned.seq):'';
  $('historyRows').replaceChildren();
  for(const s of items){
    const row=document.createElement('div');
    row.textContent='#'+s.seq+'   '+s.time+'     '+tr('当前占用')+' '+s.busy.size;
    $('historyRows').append(row);
  }
  $('snapshots').showModal();
};
$('compare').onclick=()=>{
  const n=Number($('baseline').value);
  pinned=[...scans,pinned].find(s=>s?.seq===n)??null;
  before=pinned||scans.at(-2)||null;
  $('diff').value=before?'new':'current';
  $('snapshots').close();
  renderList();
};

const templates=[
  ['FPS',['0:91','1:9','5:9','1:115','2:27','0:20','8:71'],['1:115']],
  ['MOBA',['0:91','1:9','5:9','1:115','2:27','8:71'],[]],
  [tr('单机游戏'),['0:91','1:115','2:27'],[]],
  [tr('仅防误关'),['1:115'],['1:115']],
  [tr('默认规则'),common.slice(0,4),[]]
];
let sources=[], proposal=null;
function cancelProposal() {
  proposal=null;
  $('copyReview').hidden=true;
}
function previewTemplate(){
  cancelProposal();
  const src=sources[Number($('template').value)];
  $('templateKeys').replaceChildren(...src.selected.map(id=>{
    const k=combo(id);
    if(src.flex.includes(id))k.append(' · '+tr('包含匹配'));
    return k;
  }));
  $('copySummary').textContent=src.selected.length+' '+tr('快捷键')+' · '+($('batch').checked?tr('所有游戏'):currentName());
  $('merge').disabled=$('replace').disabled=!current()||!src.selected.length;
}
function planCopy(merge,refresh=false){
  const src=sources[Number($('template').value)];
  const batch=$('batch').checked;
  const items=batch?config.games:[current()];
  const diff=[];
  const changes=items.map((g,i)=>{
    const next=merge?[...new Set([...g.selected,...src.selected])]:[...src.selected];
    const flex=merge?[...new Set([...g.flex,...src.flex])]:[...src.flex];
    const result={...g,selected:next,flex};
    pruneModes(result);
    const rows=profileDiff(g,result,true);
    if(g.double?.length&&g.double.length!==result.double?.length){
      rows.push(profileFields.double+' · '+(g.double_ms??400)+' ms · '+tr('未变化'));
    }
    if(g.hold?.length&&g.hold.length!==result.hold?.length){
      rows.push(profileFields.hold+' · '+(g.hold_ms??800)+' ms · '+tr('未变化'));
    }
    diff.push((g.name||tr('全局'))+' · '+(rows.join(', ')||tr('未变化')));
    return {index:batch?i:config.automatic?editing:-1,selected:next,flex};
  });
  proposal={changes,merge,base:config};
  if(refresh)$('kitMsg').textContent=local('配置已更新，已重新生成预览。请核对后再确认。','Profiles changed. Review the updated preview before confirming.','設定が変更されました。更新した内容を確認してください。');
  $('copyDiff').textContent=diff.join('\n');
  $('copyDiff').scrollTop=0;
  $('copyReview').hidden=false;
  $('confirmCopy').scrollIntoView({block:'nearest'});
}
$('template').onchange=$('batch').onchange=previewTemplate;
$('merge').onclick=()=>planCopy(true);
$('replace').onclick=()=>planCopy(false);
$('cancelCopy').onclick=cancelProposal;
$('confirmCopy').onclick=async()=>{
  if(!proposal||pending)return;
  // Never commit an old preview, even if a pending edit completed between
  // returning to this pane and pressing Confirm.
  if(proposal.base!==config)return planCopy(proposal.merge,true);
  const next=structuredClone(config);
  for(const {index,selected,flex} of proposal.changes){
    pruneModes(Object.assign(index<0?next:next.games[index],{selected,flex}));
  }
  if(await commit(next,editing)){
    $('kit').close();switchTab('chosen');
  }else $('kitMsg').textContent=$('toast').textContent;
};

function showExclusions(){
  $('excluded').replaceChildren(...config.exclude.map((path,i)=>{
    const row=document.createElement('div'),name=document.createElement('span'),del=document.createElement('button');
    name.textContent=path;del.textContent=tr('移除');
    del.onclick=async()=>{
      const c=structuredClone(config);
      c.exclude.splice(i,1);
      await commit(c,editing);
      showExclusions();
    };
    row.className='pathItem';row.append(name,del);
    return row;
  }));
}
$('addExclude').onclick=async()=>{
  try{
    const path=await invoke('browse_exe');
    if(!path)return;
    const c=structuredClone(config);
    c.exclude.push(path);
    if(await commit(c,editing))showExclusions();
    else $('kitMsg').textContent=$('toast').textContent;
  }catch(e){$('kitMsg').textContent=errorText(e);}
};
$('requireFull').onchange=async()=>{
  await commit({...config,games_full:$('requireFull').checked},editing);
  $('requireFull').checked=config.games_full;
};
for(const b of $('kitNav').children)b.onclick=()=>{
  for(const button of $('kitNav').children){
    button.ariaPressed=String(b===button);
    $(button.dataset.pane).hidden=b!==button;
  }
  $('kitMsg').textContent='';
  if(b.dataset.pane==='rulesPane')renderRules();
  if(b.dataset.pane==='profiles'&&proposal&&proposal.base!==config)planCopy(proposal.merge,true);
};
$('studio').onclick=()=>{
  resetDiscovery();
  $('copyTarget').textContent=tr('编辑配置')+' · '+currentName();
  sources=[...templates.map(([name,selected,flex])=>({name,selected,flex})),{...config,name:tr('全局')},...config.games];
  $('template').replaceChildren(...sources.map(({name},i)=>new Option(name,String(i))));
  $('batch').checked=false;
  $('batchLabel').hidden=!config.automatic||!config.games.length;
  $('requireFull').checked=config.games_full;
  previewTemplate();showExclusions();
  $('kitNav').firstElementChild.click();
  $('kit').showModal();
};

let inspection=0, detected=null;
const resumeInspected=document.createElement('button');
resumeInspected.id='resumeInspected';
resumeInspected.hidden=true;
resumeInspected.textContent=local('恢复此游戏','Resume this game','このゲームを再開');
$('why').after(resumeInspected);
function canResumeInspected(game){
  return active&&config.automatic&&game&&!game.disabled&&game.selected.length>0&&suspendedGames.has(game.name);
}
function showDiagnosis({path,full}){
  const game=path&&config.games.find(g=>g.paths.some(p=>pathKey(p)===pathKey(path)));
  const excluded=path&&config.exclude.some(p=>pathKey(p)===pathKey(path));
  const reason=!path?tr('无法读取程序路径'):config.automatic?
    !game?tr('未绑定，请核对游戏主程序'):game.disabled?tr('配置未启用'):!game.selected.length?tr('没有选择规则'):
    config.games_full&&!full?tr('需要全屏'):tr('匹配配置')+' · '+game.name:
    config.fullscreen?excluded?tr('已排除'):full?tr('匹配全屏'):tr('需要全屏'):tr('全局');
  const suspended=canResumeInspected(game);
  const session=suspended?local('本轮暂停','Paused this session','今回のみ一時停止')+' · '+game.name:'';
  $('why').textContent=[path,full?tr('全屏'):tr('窗口模式'),reason,active?(paused?tr('已暂停'):''):tr('未开启'),session].filter(Boolean).join('\n');
  $('attach').hidden=!path||!!game||!config.automatic||!current();
  resumeInspected.hidden=!suspended;
}
resumeInspected.onclick=async()=>{
  if(pending||!detected||!active||!config.automatic)return;
  const game=config.games.find(g=>g.paths.some(p=>pathKey(p)===pathKey(detected.path)));
  if(!canResumeInspected(game))return showDiagnosis(detected);
  const run=inspection;
  pending=resumeInspected.disabled=true;
  revision++;
  renderStatus();
  try{
    sync(await invoke('suspend_game',{name:game.name,paused:false}));
    if(run===inspection)showDiagnosis(detected);
  }catch(error){if(run===inspection)$('kitMsg').textContent=errorText(error);}
  finally{pending=resumeInspected.disabled=false;renderStatus();}
};
$('kit').onclose=()=>{
  if($('inspect').disabled)invoke('cancel_diagnosis').catch(()=>{});
  inspection++;detected=null;
  $('why').textContent='';$('attach').hidden=resumeInspected.hidden=true;
  $('inspect').disabled=false;
};
$('inspect').onclick=async()=>{
  const run=++inspection;
  detected=null;
  $('inspect').disabled=true;
  $('attach').hidden=resumeInspected.hidden=true;
  $('why').textContent=tr('等待切换窗口…');
  try{
    const result=await invoke('diagnose');
    if(run!==inspection)return;
    detected=result;
    showDiagnosis(result);
  }catch{if(run===inspection)$('why').textContent=tr('未检测到其他窗口');}
  finally{if(run===inspection)$('inspect').disabled=false;}
};
$('attach').onclick=()=>{
  if(!detected||!config.automatic)return;
  const path=detected.path;
  $('kit').close();
  openGame(editing);bindPath(path);
};
$('verify').onclick=async()=>{
  if(checking||!active)return;
  checking=true;renderStatus();
  $('verified').textContent=tr('请在 8 秒内按 F8');
  try{
    const ok=await invoke('verify_hook');
    $('verified').textContent=tr(ok?'已收到 F8，钩子响应正常':'未确认响应，请重试或重新启用保护')+' · '+new Date().toLocaleTimeString();
  }catch{$('verified').textContent=tr('无法自检');}
  finally{checking=false;renderStatus();}
};
$('restart').onclick=async()=>{
  // A separate click to restart keeps emergency stop authoritative.
  if(active){
    if(await update(chosen,true))$('verified').textContent=tr('已停止，请再次点击以启用');
  }else if(await update(chosen,true))$('verified').textContent=tr('已启用，请再次自检');
};

async function setOnce(enabled){
  if(!active||pending)return;
  const id=$('passRule').value;
  pending=true;revision++;
  try{sync(await invoke('allow_once',{enabled,rule:enabled&&id?chord(id):null}));}
  catch(e){notify(errorText(e));}
  finally{pending=false;renderStatus();renderList();}
}
$('allow').onclick=()=>{
  if(once)return setOnce(false);
  const profiles=config.automatic?config.games.filter(g=>!g.disabled):[config];
  const ids=new Set(profiles.flatMap(g=>g.selected));
  const options=[];
  let limited=false;
  for(const id of ids){
    const owners=profiles.filter(g=>g.selected.includes(id));
    const blocked=owners.filter(g=>modeUnavailable(g,id)).length;
    const option=new Option(keysOf(id).join(' + ')+(blocked?' · '+local('受限','Limited','制限あり'):''),id);
    option.disabled=blocked===owners.length;
    limited||=blocked>0;
    options.push(option);
  }
  $('passWarning').hidden=!limited;
  $('passWarning').textContent=local('标记为受限的组合在单独拦截 Win 或使用同名放行热键的配置中不可放行。','Limited shortcuts cannot pass in profiles that block Win separately or use the same pass hotkey.','制限されたキーは Win 単体の遮断または許可キーと重複する設定では許可できません。');
  $('passRule').replaceChildren(new Option(tr('下一条命中的规则'),''),...options);
  $('passBox').showModal();
};
$('arm').onclick=()=>{$('passBox').close();setOnce(true);};
$('passKey').value=localStorage.getItem('keyguard.passKey')||'0';
async function setPassKey(){
  try{
    await invoke('pass_key',{key:Number($('passKey').value)});
    localStorage.setItem('keyguard.passKey',$('passKey').value);
  }catch(e){reportOption(errorText(e));}
}
$('passKey').onchange=setPassKey;
setPassKey();
init();
