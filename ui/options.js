'use strict';

const holdDisabled=()=>local('长按已停用','Hold disabled','長押し無効');
const exceptLabel=()=>local('白名单','Exceptions','例外');
$('privacyInfo').textContent=local('仅在保护、手动录入或前台演练时处理快捷键，不保留输入历史。配置和路径保存在本机。检查更新会访问 GitHub。','Shortcuts are processed during protection, capture or foreground rehearsal. No input history is kept. Settings and paths stay local. Update checks contact GitHub.','保護、取得、前面での練習中のみキーを処理します。入力履歴は残しません。設定とパスは端末内に保存し、更新確認は GitHub に接続します。');
$('timingLabel').textContent=local('放行时长与白名单','Timing and exceptions','許可時間と例外');
$('doubleLabel').textContent=local('双击间隔','Double tap','二度押し')+' · 200–800 ms';
$('holdLabel').textContent=local('长按时长','Hold','長押し')+' · 400–2000 ms';
$('saveTiming').textContent=local('保存时长','Save timing','時間を保存');
$('defaultTiming').textContent=local('恢复默认时长','Reset timing','時間をリセット');
$('addException').textContent=local('加入白名单','Allow','例外を追加');
$('exception').setAttribute('aria-label',exceptLabel());
$('exceptionHelp').textContent=local('白名单仅放行包含匹配中的指定组合。例如拦截 Alt+Tab 时允许 Alt+Shift+Tab。改回精确匹配或单独勾选该组合会移除对应例外。','Allow an exact exception to an inclusive rule, e.g. Alt+Shift+Tab for Alt+Tab. Switching to exact or selecting the exception as a rule removes it.','包含一致の例外を指定します。例：Alt+Tab に対し Alt+Shift+Tab を許可。完全一致に戻すか例外のキーをルールに追加すると例外を削除します。');
$('physicalLabel').textContent=local('仅物理输入（所有配置）','Physical input only (all profiles)','物理入力のみ（全設定）');
$('physicalHelp').textContent=local('停止长按放行的模拟按键，保留原有设置。长按规则改为始终拦截，双击和放行一次仍可用。','Disables simulated input for holds. Saved hold rules block instead. Double tap and Allow once still work.','長押しのキー送信を停止し、設定を残して常に遮断します。二度押しと一回許可は利用できます。');
$('physicalOnly').onchange=async()=>{
  const next=structuredClone(config);
  if($('physicalOnly').checked)next.no_replay=true;
  else delete next.no_replay;
  clearImport();
  reportOption('');
  const ok=await commit(next,editing);
  syncInputOptions();
  if(!ok)return reportOption($('toast').textContent);
  $('autoGames').checked=authorizedGames();
  showSnapshots();
  reportOption($('toast').textContent===historyWarning()&&!$('toast').hidden?historyWarning():local('已保存','Saved','保存しました'));
};

// Editing an exception or a rule mode commits a fresh profile object. Keep the
// current timing fields until the saved values, editor or dialog changes.
let timingSource=null,ruleControlsDisabled=false;
function showTimingMessage(message='',failed=false){
  const dirty=timingSource&&($('doubleMs').value!==String(timingSource.tap)||$('holdMs').value!==String(timingSource.hold));
  $('timingMessage').classList.toggle('warning',Boolean(dirty||failed));
  $('timingMessage').textContent=[message,dirty&&local('时长尚未保存','Timing changes not saved','時間の変更は未保存です')].filter(Boolean).join(' · ');
}
for(const id of ['doubleMs','holdMs'])$(id).oninput=()=>showTimingMessage();
$('kit').addEventListener('close',()=>{if(!$('kit').open)timingSource=null;});

function syncRuleControls(force=false){
  const disabled=!current()||pending;
  if(!force&&ruleControlsDisabled===disabled)return;
  ruleControlsDisabled=disabled;
  for(const id of ['doubleMs','holdMs','saveTiming','defaultTiming'])$(id).disabled=disabled;
  $('addException').disabled=$('exception').disabled=disabled||!$('exception').value;
  for(const button of $('exceptionList').querySelectorAll('button'))button.disabled=disabled;
  $('ruleModes').inert=disabled;
  if($('calibration')){
    $('calibration').inert=disabled;
    if(disabled)$('calibration').open=false;
  }
}
function renderInputOptions(item){
  const tap=item.double_ms??400,hold=item.hold_ms??800;
  $('timingSummary').textContent=local('短按并松开后 '+tap+' ms 内再按。','Tap again within '+tap+' ms of release. ', '短く押して離し、'+tap+' ms 以内に再度押します。')+
    (config.no_replay?holdDisabled():local('保持修饰键，长按 '+hold+' ms 后松开主键放行一次。','Keep modifiers held and release the main key after '+hold+' ms to pass once.','修飾キーを維持して '+hold+' ms 後に主キーを離すと一度許可します。'));
  if(!timingSource||timingSource.name!==item.name||timingSource.tap!==tap||timingSource.hold!==hold){
    timingSource={name:item.name,tap,hold};
    $('doubleMs').value=tap;
    $('holdMs').value=hold;
  }
  showTimingMessage();
  const exceptions=item.whitelist??[],available=exceptionIndex(item);
  const trigger='6:'+$('passKey').value;
  available.delete(trigger);
  for(const id of exceptions)available.delete(id);
  const select=$('exception');
  select.replaceChildren(...Array.from(available,id=>new Option(keysOf(id).join(' + '),id)));
  if(!available.size)select.add(new Option(local('暂无可用包含组合','No eligible inclusive rules','利用可能な組み合わせなし'),''));
  $('exceptionList').replaceChildren(...exceptions.map(id=>{
    const row=document.createElement('div'),remove=document.createElement('button');
    row.className='exceptionRow';
    remove.textContent=local('移除','Remove','削除');
    remove.onclick=()=>changeException(id,false);
    row.append(keysOf(id).join(' + ')+(id===trigger?' · '+triggerNotice():''),remove);
    return row;
  }));
  syncRuleControls(true);
}
async function saveInputOptions(change,saveTiming=true){
  if(!current()||pending)return;
  const next=structuredClone(config);
  change(current(next));
  const ok=await commit(next,editing);
  if(ok&&saveTiming)timingSource=null;
  renderRules();
  const saved=saveTiming?local('时长已保存','Timing saved','時間を保存しました'):local('白名单已更新','Exceptions updated','例外を更新しました');
  showTimingMessage(ok?saved:$('toast').textContent||tr('保存失败，请重试'),!ok);
}
function changeException(id,add){
  return saveInputOptions(item=>{
    item.whitelist=add?[...item.whitelist??[],id]:item.whitelist.filter(v=>v!==id);
    pruneModes(item);
  },false);
}
$('addException').onclick=()=>changeException($('exception').value,true);
$('defaultTiming').onclick=()=>saveInputOptions(item=>{delete item.double_ms;delete item.hold_ms;});
$('saveTiming').onclick=()=>{
  for(const id of ['doubleMs','holdMs'])if(!$(id).reportValidity())return;
  return saveInputOptions(item=>{
    item.double_ms=$('doubleMs').valueAsNumber;
    item.hold_ms=$('holdMs').valueAsNumber;
  });
};

// This foreground-only rehearsal does not install a hook or consume events.
let rehearsalTimer, rehearsalTimeout, rehearsalEnd, winAlone=false;
const heldWinKeys=new Set();
function syncInputOptions(){
  syncRuleControls();
  $('physicalOnly').checked=!!config.no_replay;
  $('physicalOnly').disabled=!ready||pending||needsRecovery;
  const unavailable=active||pending||recording||needsRecovery||!ready;
  if(unavailable&&rehearsalTimer)endRehearsal();
  $('rehearse').disabled=unavailable;
  $('rehearsalHelp').textContent=active?local('演练前请先解除保护。','Stop protection to rehearse.','練習前に保護を停止してください。'):
    local('仅此窗口。不会拦截，系统快捷键会执行或无法显示。危险组合请手动测试。','In this window only. System shortcuts can still run or go undetected. Test risky shortcuts manually.','この画面のみ。遮断しないためシステムキーは実行されたり表示されなかったりします。危険なキーは手動でテストしてください。');
  if(!rehearsalTimer)$('rehearse').textContent=local('演练 30 秒','Rehearse 30s','30 秒練習');
}
function endRehearsal(){
  if(!rehearsalTimer)return;
  clearInterval(rehearsalTimer);
  clearTimeout(rehearsalTimeout);
  rehearsalTimer=null;
  heldWinKeys.clear();
  winAlone=false;
  testSerial++;
  $('record').disabled=false;
  captureUI(false);
}
function tickRehearsal(){
  const seconds=Math.ceil((rehearsalEnd-performance.now())/1000);
  if(seconds<=0)return endRehearsal();
  $('rehearse').textContent=local('停止','Stop','停止')+' · '+seconds+'s';
}
$('rehearse').onclick=()=>{
  if(rehearsalTimer)return endRehearsal();
  if($('rehearse').disabled)return;
  testSerial++;
  for(const el of [...$('mods').children,$('key'),$('save'),$('record'),$('tryRule')])el.disabled=true;
  $('recordNote').textContent=$('testResult').textContent='';
  rehearsalEnd=performance.now()+30000;
  rehearsalTimeout=setTimeout(endRehearsal,30000);
  rehearsalTimer=setInterval(tickRehearsal,250);
  tickRehearsal();
};
function rehearseKey(event){
  if(!rehearsalTimer)return;
  if(performance.now()>=rehearsalEnd||!$('custom').open||!document.hasFocus())return endRehearsal();
  if(event.repeat||event.isComposing)return;
  const key=event.keyCode;
  if(key===27&&!event.ctrlKey&&!event.altKey&&!event.shiftKey&&!event.metaKey)return endRehearsal();
  if(key===91||key===92){
    const side=key===92||event.code==='MetaRight'?92:91;
    if(event.type==='keydown'){
      winAlone=!heldWinKeys.size&&!(event.altKey||event.ctrlKey||event.shiftKey);
      heldWinKeys.add(side);
    }else if(heldWinKeys.delete(side)&&!heldWinKeys.size&&winAlone){
      winAlone=false;
      testCombination({mods:0,key:91},true);
    }
    return;
  }
  if(event.type!=='keydown')return;
  winAlone=false;
  const mods=Number(event.altKey)+2*event.ctrlKey+4*event.shiftKey+8*event.metaKey;
  if(!invalid({key,mods}))testCombination({key,mods},true);
}
for(const type of ['keydown','keyup'])document.addEventListener(type,rehearseKey);
window.addEventListener('blur',endRehearsal);
