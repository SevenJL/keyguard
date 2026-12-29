'use strict';

// The notification preference stays on this PC. Temporary overrides live only
// in the native guard and are restored from status when the WebView reloads.
const tipKey='keyguard.gameTips';
const tipLabel=document.createElement('label');
tipLabel.className='setting';
const tips=document.createElement('input');
tips.type='checkbox';
tips.id='gameTips';
tipLabel.append(local('切入或离开指定游戏时显示提示','Show a brief tip when entering or leaving a game','指定ゲームへの切り替え時に通知を表示'),tips);

const gameRow=document.createElement('div');
gameRow.id='sessionGame';
gameRow.className='setting';
const gameCaption=document.createElement('span');
const sessionButton=document.createElement('button');
sessionButton.id='toggleGamePause';
sessionButton.type='button';
const exitPauseButton=document.createElement('button');
exitPauseButton.id='pauseUntilExit';
exitPauseButton.type='button';
exitPauseButton.textContent=local('暂停至游戏退出','Pause until game exit','ゲーム終了まで停止');
gameRow.append(gameCaption,sessionButton,exitPauseButton);
const trayHint=document.createElement('p');
trayHint.id='pauseHint';
trayHint.textContent=local('暂停至游戏退出时，切到桌面不会恢复。绑定的游戏进程全部退出后，下次启动会重新保护。也可从托盘提前恢复。',
  'Switching windows keeps the game paused. Once all linked processes exit, protection resumes on the next launch. Use the tray to resume early.',
  '別の画面に切り替えても停止は続きます。登録したすべてのプロセスが終了すると次回の起動から保護します。トレイから手動で再開できます。');
exitPauseButton.setAttribute('aria-describedby',trayHint.id);
$('requireFull').closest('label').after(tipLabel,gameRow,trayHint);

async function setGameTips(enabled,save){
  tips.disabled=true;
  const previous=!enabled;
  try{
    await invoke('game_tips',{enabled});
    if(save){
      try{localStorage.setItem(tipKey,enabled?'yes':'no');}
      catch(error){
        await invoke('game_tips',{enabled:previous});
        throw error;
      }
    }
    tips.checked=enabled;
  }catch{
    tips.checked=save&&previous;
    $('kitMsg').textContent=tr('保存失败，请重试');
  }finally{
    tips.disabled=false;
  }
}
tips.onchange=()=>setGameTips(tips.checked,true);
setGameTips(localStorage.getItem(tipKey)==='yes',false);

let suspendedGames=new Set(),untilExitGames=new Set(),suspendedGame=null;
let trayList=null,visiblePaused=0,diagnosisState=null;
function pauseDescription(name){
  return untilExitGames.has(name)
    ?local('暂停至游戏退出','Paused until game exit','ゲーム終了まで停止中')
    :local('本轮暂停','Paused this session','今回のみ一時停止');
}
function syncTrayExtras(state){
  const names=state.active?state.suspended??[]:[];
  if(names.length!==suspendedGames.size||names.some(name=>!suspendedGames.has(name))){
    suspendedGames=new Set(names);
    trayList=null;
  }
  const exiting=state.active?state.until_exit??[]:[];
  if(exiting.length!==untilExitGames.size||exiting.some(name=>!untilExitGames.has(name))){
    untilExitGames=new Set(exiting);
  }
  suspendedGame=state.active?state.suspended_game:null;
}

function renderTrayExtras(){
  const profile=current();
  const available=active&&config.automatic;
  gameRow.hidden=!available||!profile||profile.disabled||!profile.selected.length;
  if(!gameRow.hidden){
    const suspended=suspendedGames.has(profile.name);
    gameCaption.textContent=(suspended?pauseDescription(profile.name)+' · ':'')+profile.name;
    gameCaption.title=gameCaption.textContent;
    exitPauseButton.disabled=pending;
    exitPauseButton.hidden=suspended;
    sessionButton.disabled=pending;
    sessionButton.textContent=suspended
      ?local('恢复此游戏','Resume this game','このゲームを再開')
      :local('本轮暂停此游戏','Pause for this session','今回のみ一時停止');
  }
  // changeEditor replaces the options. Status polls otherwise only need
  // to adjust labels when session pauses or protection change.
  const options=$('profile').options;
  if(!trayList||trayList.first!==options[0]||trayList.available!==available){
    trayList={first:options[0],available};
    visiblePaused=0;
    for(const option of options){
      const game=config.games[Number(option.value)];
      if(!game)continue;
      const suspended=available&&!game.disabled&&game.selected.length&&suspendedGames.has(game.name);
      if(suspended)visiblePaused++;
      const text=(game.disabled?'⏸ ':suspended?'⏳ ':'')+game.name;
      if(option.textContent!==text)option.textContent=text;
    }
  }
  if(!diagnosisState||diagnosisState.config!==config||diagnosisState.active!==active||
     diagnosisState.paused!==!!paused||diagnosisState.games!==suspendedGames||diagnosisState.exits!==untilExitGames){
    diagnosisState={config,active,paused:!!paused,games:suspendedGames,exits:untilExitGames};
    if(detected&&!$('inspect').disabled&&$('kit').open)showDiagnosis(detected);
  }
  if(!available||!visiblePaused)return;
  const n=visiblePaused;
  const line=$('summary');
  if(suspendedGame&&!paused){
    $('state').textContent=tr('已暂停');
    line.textContent=pauseDescription(suspendedGame)+' · '+suspendedGame;
  }else{
    line.textContent+=' · '+local('已暂停 '+n+' 款',n+' paused','一時停止中 '+n+' 件');
  }
  line.title=line.textContent;
}

async function changeGamePause(untilExit){
  const game=current();
  if(!active||!config.automatic||!game||game.disabled||!game.selected.length||pending)return;
  if(untilExit&&suspendedGames.has(game.name))return;
  pending=true;
  revision++;
  renderStatus();
  $('kitMsg').textContent='';
  try{
    sync(await (untilExit?invoke('pause_until_exit',{name:game.name}):
      invoke('suspend_game',{name:game.name,paused:!suspendedGames.has(game.name)})));
  }catch(error){
    $('kitMsg').textContent=error==='gameNotRunning'
      ?local('请先启动此游戏，再暂停至退出。','Start this game before pausing it until exit.','先にゲームを起動してください。')
      :error==='processUnavailable'
        ?local('无法检查游戏进程，可改用本轮暂停。','Cannot check game processes. Try pausing for this session.','プロセスを確認できません。今回のみ一時停止をお試しください。')
        :errorText(error);
  }finally{
    pending=false;
    renderStatus();
  }
}
sessionButton.onclick=()=>changeGamePause(false);
exitPauseButton.onclick=()=>changeGamePause(true);
