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
gameRow.append(gameCaption,sessionButton);
const trayHint=document.createElement('p');
trayHint.textContent=local('开启指定游戏保护后，可在托盘中单独暂停游戏。解除保护后重置。',
  'Use the tray to pause individual game profiles. Stopping protection clears these pauses.',
  '指定ゲームの保護中はトレイからゲームごとに一時停止できます。保護を終了するとリセットされます。');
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

let suspendedGames=new Set(),suspendedGame=null;
function syncTrayExtras(state){
  suspendedGames=new Set(state.active?state.suspended:[]);
  suspendedGame=state.active?state.suspended_game:null;
}

function renderTrayExtras(){
  const profile=current();
  const available=active&&config.automatic;
  gameRow.hidden=!available||!profile||profile.disabled||!profile.selected.length;
  if(!gameRow.hidden){
    gameCaption.textContent=profile.name;
    gameCaption.title=profile.name;
    sessionButton.disabled=pending;
    sessionButton.textContent=suspendedGames.has(profile.name)
      ?local('恢复此游戏','Resume this game','このゲームを再開')
      :local('本轮暂停此游戏','Pause for this session','今回のみ一時停止');
  }
  for(const option of $('profile').options){
    const game=config.games[Number(option.value)];
    if(!game)continue;
    const text=(game.disabled?'⏸ ':available&&suspendedGames.has(game.name)?'⏳ ':'')+game.name;
    if(option.textContent!==text)option.textContent=text;
  }
  if(!available||!suspendedGames.size)return;
  const n=suspendedGames.size;
  const line=$('summary');
  if(suspendedGame&&!paused){
    $('state').textContent=tr('已暂停');
    line.textContent=local('本轮暂停','Paused this session','今回のみ一時停止')+' · '+suspendedGame;
  }else{
    line.textContent+=' · '+local('本轮暂停 '+n+' 款',n+' paused this session','今回のみ停止 '+n+' 件');
  }
  line.title=line.textContent;
}

sessionButton.onclick=async()=>{
  const game=current();
  if(!active||!config.automatic||!game||pending)return;
  pending=true;
  revision++;
  renderStatus();
  $('kitMsg').textContent='';
  try{
    sync(await invoke('suspend_game',{name:game.name,paused:!suspendedGames.has(game.name)}));
  }catch(error){
    $('kitMsg').textContent=errorText(error);
  }finally{
    pending=false;
    renderStatus();
  }
};
