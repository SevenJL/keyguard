'use strict';

// Measure the button only. No keyboard hook, simulated keypress, or storage
// is involved. Suggestions become ordinary drafts until Save timing is used.
function setupCalibration(){
  const panel=document.createElement('details'),title=document.createElement('summary');
  panel.id='calibration';
  title.textContent=locale==='zh-TW'?'手勢校準':local('手势校准','Gesture calibration','ジェスチャー調整');
  const help=document.createElement('p'),mode=document.createElement('select');
  help.textContent=local('在测试按钮上点击两次或按住再松开，也可聚焦后用空格键。按已保存的时长判断，取最近 5 次的中位数。离开即清除样本。',
    'Tap twice or hold and release on the test pad. Space also works when focused. Uses saved timing and the median of up to five recent trials. Leaving clears the trials.',
    'テストボタンを二度押すか長押しします。フォーカス中はスペースでも測れます。保存値と比較し、直近最大 5 回の中央値を使用します。離れると記録を消去します。');
  mode.id='calibrationMode';
  mode.setAttribute('aria-label',title.textContent);
  mode.append(new Option(tr('双击放行'),'double'),new Option(tr('长按放行'),'hold'));
  const pad=document.createElement('button'),reading=document.createElement('div');
  const controls=document.createElement('div'),reset=document.createElement('button'),use=document.createElement('button');
  pad.id='calibrationPad';
  reading.id='calibrationResult';
  reading.setAttribute('role','status');
  controls.className='backup';
  reset.textContent=local('清除样本','Clear trials','記録を消去');
  reset.id='resetCalibration';
  use.id='useCalibration';
  controls.append(reset,use);
  panel.append(title,help,mode,pad,reading,controls);
  $('exceptionHelp').before(panel);

  let pressed=null,first=null,timeout,owner=null,suggestion=null;
  const samples=[];
  const double=()=>mode.value==='double';
  function idle(){
    clearTimeout(timeout);
    pressed=first=null;
    pad.classList.remove('measuring');
    pad.textContent=double()?local('在这里双击','Double tap here','ここを二度押し'):local('按住这里再松开','Hold here and release','ここを長押し');
  }
  function clear(){
    idle();
    owner=null;
    samples.length=0;
    suggestion=null;
    reading.textContent='';
    use.disabled=reset.disabled=true;
    use.textContent=local('填入建议','Use suggestion','推奨値を入力');
  }
  function available(){
    return !pending&&!!current()&&$('kit').open&&!$('rulesPane').hidden&&$('timing').open&&panel.open;
  }
  function measure(id){
    if(pressed||!available())return;
    if(owner!==current()||first&&first.id!==id)clear();
    owner=current();
    clearTimeout(timeout);
    pressed={id,at:performance.now()};
    pad.classList.add('measuring');
    pad.textContent=local('松开','Release','離す');
  }
  function release(id){
    if(pressed?.id!==id)return;
    if(!available()||owner!==current())return clear();
    const now=performance.now(),duration=Math.round(now-pressed.at);
    pad.classList.remove('measuring');
    if(double()&&!first){
      first={id,duration,at:now};
      pressed=null;
      pad.textContent=local('再按一次','Tap again','もう一度押す');
      timeout=setTimeout(idle,2000);
      return;
    }
    // Match gestures.rs. Both the first tap and the gap until the second
    // down must fit the double-tap window. A hold is tested on release.
    const gap=first?Math.round(pressed.at-first.at):0;
    const measured=double()?Math.max(first.duration,gap):duration;
    const limit=double()?owner.double_ms??400:owner.hold_ms??800;
    const hit=double()?measured<=limit:measured>=limit;
    samples.push(measured);
    if(samples.length>5)samples.shift();
    const ordered=samples.slice().sort((a,b)=>a-b);
    const median=Math.round((ordered[(ordered.length-1)>>1]+ordered[ordered.length>>1])/2);
    // Leave a small margin in the direction that makes the gesture easier.
    const suggested=double()?Math.ceil(median/10)*10+50:Math.floor(median/10)*10-50;
    const low=double()?200:400,high=double()?800:2000;
    suggestion=Math.min(high,Math.max(low,suggested));
    const possible=double()?median<=high:median>=low;
    const lines=[double()?local('首次按住','First press','最初の押下')+' '+first.duration+' ms · '+local('间隔','Gap','間隔')+' '+gap+' ms':
      local('按住','Held','押下時間')+' '+duration+' ms',
      currentName()+' · '+limit+' ms · '+(hit?local('已达到条件','Threshold met','条件を満たす'):local('未达到条件','Threshold missed','条件を満たさない')),
      local('中位数','Median','中央値')+' ('+samples.length+'/5) · '+median+' ms'];
    if(!double()&&config.no_replay)lines.push(holdDisabled()+' · '+$('physicalLabel').textContent);
    if(!possible)lines.push(double()?local('请缩短首次按住时长或间隔。','Try a shorter tap or gap.','押下時間か間隔を短くしてください。'):
      local('请按住至少 400 ms。','Hold for at least 400 ms.','400 ms 以上押してください。'));
    reading.textContent=lines.join('\n');
    use.textContent=local('填入建议','Use suggestion','推奨値を入力')+(possible?' · '+suggestion+' ms':'');
    use.disabled=!possible;
    reset.disabled=false;
    idle();
  }
  pad.onpointerdown=event=>{
    if(!event.isPrimary||event.button!==0)return;
    pad.setPointerCapture(event.pointerId);
    measure('pointer');
  };
  pad.onpointerup=event=>{if(event.isPrimary&&event.button===0)release('pointer');};
  pad.onpointercancel=clear;
  pad.onlostpointercapture=()=>{if(pressed?.id==='pointer')idle();};
  pad.onkeydown=event=>{
    if(event.code!=='Space'||event.altKey||event.ctrlKey||event.shiftKey||event.metaKey)return;
    event.preventDefault();
    if(!event.repeat)measure('space');
  };
  pad.onkeyup=event=>{
    if(event.code!=='Space')return;
    event.preventDefault();
    release('space');
  };
  pad.onblur=idle;
  use.onclick=()=>{
    if(!available()||owner!==current()||suggestion===null||use.disabled)return clear();
    const field=$(double()?'doubleMs':'holdMs');
    field.value=suggestion;
    clear();
    showTimingMessage(local('已填入建议，核对后点击「保存时长」。','Review the suggestion and click Save timing.','推奨値を確認して「時間を保存」を押してください。'));
    field.focus();
    field.scrollIntoView({block:'nearest'});
  };
  reset.onclick=mode.onchange=clear;
  // The browser may deliver the opening toggle after a fast first trial.
  // Only closing the panel should discard measurements.
  panel.ontoggle=()=>{if(!panel.open)clear();};
  $('timing').addEventListener('toggle',()=>{if(!$('timing').open)clear();});
  $('kitNav').addEventListener('click',clear);
  $('kit').addEventListener('close',()=>{panel.open=false;clear();});
  window.addEventListener('blur',clear);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();});
  clear();
}
setupCalibration();
