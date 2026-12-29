'use strict';

// Evaluate the inspected EXE independently of the game selected in the editor.
// Only explicit button choices are simulated. No input is sent to the game.
let hookCheck='not_run', predictionRun=0, reportRun=0, reportData='';
function diagnosticScope(path,full) {
  const game=path&&config.games.find(g=>g.paths.some(p=>pathKey(p)===pathKey(path)));
  const profile=config.automatic?game:config;
  function scope(code,label){
    return {game,profile,code,reason:label};
  }
  if(config.automatic){
    if(!path)return scope('unreadable','');
    if(!game)return scope('unbound',tr('未绑定，请核对游戏主程序'));
    if(game.disabled)return scope('disabled',tr('配置未启用'));
    if(!game.selected.length)return scope('empty',tr('没有选择规则'));
    if(config.games_full&&!full)return scope('needs_fullscreen',tr('需要全屏'));
    return scope('matched',tr('匹配配置')+' · '+game.name);
  }
  if(!profile.selected.length)return scope('empty',tr('没有选择规则'));
  if(!config.fullscreen)return scope('matched',tr('全局'));
  if(!path&&config.exclude.length)return scope('unreadable','');
  if(config.exclude.some(p=>pathKey(p)===pathKey(path)))return scope('excluded',tr('已排除'));
  if(!full)return scope('needs_fullscreen',tr('需要全屏'));
  return scope('matched',tr('匹配全屏'));
}
const diagnosticModifiers=$('diagnosticMods');
const diagnosticKey=$('diagnosticKey');
const diagnosticResult=$('diagnosticResult');
$('diagnosticHeading').textContent=local('这个组合会生效吗？','Which rule applies?','このキーの判定');
$('diagnosticHint').textContent=local(
  '按刚检测的窗口和当前保护状态预判首次按下。只需点选，不会发送按键或消耗放行次数。',
  'Preview the first press for the detected window using current settings. No keys are sent or passes spent.',
  '検出したウィンドウと現在の設定で初回の押下を予測します。キー送信や一回許可の消費はありません。');
diagnosticModifiers.ariaLabel=local('修饰键','Modifiers','修飾キー');
diagnosticKey.ariaLabel=local('主键','Main key','主キー');
for(const [bit,label] of modifiers){
  const button=document.createElement('button');
  button.type='button';
  button.value=String(bit);
  button.textContent=label;
  button.ariaPressed=String(bit===1);
  button.onclick=()=>{
    button.ariaPressed=String(button.ariaPressed!=='true');
    if(diagnosticKey.value==='91'&&button.ariaPressed==='true')diagnosticKey.value='9';
    refreshPrediction();
  };
  diagnosticModifiers.append(button);
}
for(const [key,label] of Object.entries(names))diagnosticKey.add(new Option(label,key));
diagnosticKey.value='9';
diagnosticKey.onchange=()=>{
  if(diagnosticKey.value==='91')for(const button of diagnosticModifiers.children)button.ariaPressed='false';
  refreshPrediction();
};
function resetRulePrediction(){
  predictionRun++;
  $('diagnosticRule').hidden=true;
  diagnosticResult.replaceChildren();
}
function refreshPrediction(){
  if(detected)showRulePrediction(diagnosticScope(detected.path,detected.full));
}
function formatPrediction(outcome,profile){
  const reasons=[];
  const hit=outcome.main&&idOf(outcome.main);
  const granted=outcome.once&&idOf(outcome.once);
  const shortcut=id=>keysOf(id).join(' + ');
  if(outcome.trigger)return [tr('放行一次'),triggerNotice()];
  if(granted)reasons.push(tr('放行一次')+' · '+shortcut(granted));
  if(outcome.win)reasons.push(tr('Win 被拦截'));
  if(hit){
    const via=profile.flex.includes(hit)?tr('包含匹配'):tr('精确匹配');
    reasons.push(via+' · '+shortcut(hit));
    if(hit!==granted){
      const mode=ruleMode(profile,hit);
      if(outcome.unavailable)reasons.push(blockedNotice());
      else if(mode==='hold'&&config.no_replay)reasons.push(holdDisabled());
      else if(mode!=='block'){
        const ms=mode==='hold'?profile.hold_ms??800:profile.double_ms??400;
        reasons.push(tr(modes[mode])+' · '+ms+' ms');
      }
    }
  }else if(outcome.whitelisted)reasons.push(exceptLabel());
  else if(!outcome.win)reasons.push(local('未命中拦截规则','No blocking rule matched','一致する遮断ルールなし'));
  return [tr(outcome.win||hit&&hit!==granted?'预计拦截':'预计放行'),...reasons];
}
async function showRulePrediction(scope){
  const run=++predictionRun;
  const {profile,code,reason,game}=scope;
  $('diagnosticRule').hidden=false;
  const mods=Array.from(diagnosticModifiers.children).reduce((v,b)=>b.ariaPressed==='true'?v|Number(b.value):v,0);
  const entry={mods,key:Number(diagnosticKey.value)};
  const error=invalid(entry);
  const show=(headline,...reasons)=>{
    const title=document.createElement('strong');
    title.textContent=headline;
    const detail=document.createElement('span');
    detail.textContent=reasons.filter(Boolean).join(' · ');
    diagnosticResult.replaceChildren(title,detail);
  };
  if(error)return show(tr(error));
  if(code!=='matched')return show(tr('预计放行'),reason||tr('无法读取程序路径'));
  const stopped=!active?tr('未开启'):paused?tr('已暂停'):canResumeInspected(game)?pauseDescription(game.name):'';
  if(stopped)show(tr('预计放行'),stopped);
  else diagnosticResult.textContent='…';
  try{
    const result=await invoke(stopped?'test_rule':'explain_rule',{
      chord:entry,selected:profile.selected.map(chord),flex:profile.flex.map(chord),
      whitelist:(profile.whitelist??[]).map(chord)
    });
    if(run!==predictionRun)return;
    const summary=formatPrediction(result,profile);
    if(stopped)show(tr('预计放行'),stopped,local('启用后','When active','有効時')+' → '+summary.join(' · '));
    else show(...summary);
  }catch{
    if(run===predictionRun&&!stopped)show(local('无法预判，请重新检测。','Preview unavailable. Inspect again.','再度検出してください。'));
  }
}

// A report starts with an empty schema. Never serialize a raw config,
// native error, path, window, profile name, selected shortcut or input.
const reportLabel=local('脱敏诊断报告','Redacted report','匿名診断レポート');
$('supportHeading').textContent=$('supportTitle').textContent=reportLabel;
$('privacyHint').textContent=local('只包含版本、计数、检查结果与错误类别。不会写入用户名、路径、游戏名或具体按键。',
  'Only version, counts, check results and error categories. No user names, paths, game names or keys.',
  'バージョン、件数、検査結果、エラー分類のみ。ユーザー名、パス、ゲーム名、キーは含みません。');
$('previewDiagnostic').textContent=local('预览报告','Preview report','プレビュー');
$('saveDiagnostic').textContent=local('保存 JSON','Save JSON','JSON を保存');
$('cancelReport').textContent=tr('关闭');
$('cancelReport').onclick=()=>$('supportPreview').close();
const privacyNote=local('仅保存预览中的内容，不会上传。签名状态来自 Windows 离线检查，未在线核对吊销状态。',
  'Only this preview is saved. Nothing is uploaded. Windows checks the signature offline, without online revocation checks.',
  'この内容だけを保存し、送信しません。署名は Windows でオフライン確認し、失効のオンライン照会は行いません。');
const signatureLabels={
  trusted:local('本机信任','Trusted locally','この PC で信頼済み'),
  untrusted_root:local('根证书不受信任','Untrusted root','信頼されないルート'),
  unsigned:local('未签名','Unsigned','署名なし'),
  expired:local('证书过期','Expired certificate','証明書の期限切れ'),
  bad_digest:local('文件摘要不符','Digest mismatch','ダイジェスト不一致'),
  distrusted:local('已明确禁止信任','Explicitly distrusted','信頼を拒否'),
  unknown:local('无法确认','Unknown','確認不可')
};
function reportSummary(paths,signature,check,version,base){
  const profiles=[base,...base.games];
  const total=field=>profiles.reduce((n,p)=>n+(p[field]?.length??0),0);
  const errors=[];
  if(!paths)errors.push('path_check_failed');
  if(paths?.missing)errors.push('missing_game_files');
  if(paths?.skipped)errors.push('inaccessible_or_skipped_paths');
  if(!check)errors.push('configuration_check_failed');
  if(replayFailures)errors.push('hold_replay_failed');
  if(hookCheck==='failed'||hookCheck==='not_confirmed')errors.push('hook_check_'+hookCheck);
  if(signature!=='trusted')errors.push('signature_'+signature);
  const scope=detected?diagnosticScope(detected.path,detected.full):null;
  return {
    format:'keyguard-diagnostics-1',
    version:/^\d+\.\d+\.\d+$/.test(version)?version:'unknown',
    signature,
    protection:{
      mode:base.automatic?'games':base.fullscreen?'fullscreen':'global',
      active,paused:!!paused,paused_games:suspendedGames.size,until_exit:untilExitGames.size,
      physical_only:!!base.no_replay
    },
    counts:{
      games:base.games.length,enabled_games:base.games.filter(g=>!g.disabled&&g.selected.length).length,
      global_rules:base.selected.length,game_rules:total('selected')-base.selected.length,
      inclusive:total('flex'),double:total('double'),hold:total('hold'),exceptions:total('whitelist'),
      hold_failures:replayFailures
    },
    checks:{
      configuration:check?'passed':'failed',hook:hookCheck,
      last_window:scope&&canResumeInspected(scope.game)?'game_paused':scope?.code??'not_run',
      paths,hotkey_scan:scanData?{busy:found.size,uncertain:uncertain.size}:null
    },
    errors
  };
}
$('previewDiagnostic').onclick=async()=>{
  if(pending||$('supportPreview').open)return;
  const run=++reportRun,base=config;
  const valid=()=>run===reportRun&&$('supportPreview').open;
  reportData='';
  $('supportData').textContent='';
  $('supportSummary').textContent=local('正在检查本机配置、路径和签名…','Checking settings, paths and signature…','設定、パス、署名を確認中…');
  $('supportNote').textContent=privacyNote;
  $('saveDiagnostic').disabled=true;
  $('supportPreview').showModal();
  const inputs=base.games.flatMap(g=>g.paths);
  const [sig,version,check,states]=await Promise.all([
    invoke('signature_status').catch(()=>null),appVersion,
    invoke('validate_config',{config:nativeConfig(base)}).then(()=>true,()=>false),
    gamePathStates(inputs,discoveryId).catch(()=>null)
  ]);
  if(!valid())return;
  if(base!==config){
    $('supportSummary').textContent=local('配置已变化，请重新预览。','Settings changed. Preview again.','設定が変更されました。再度確認してください。');
    return;
  }
  const signature=typeof sig==='string'&&Object.hasOwn(signatureLabels,sig)?sig:'unknown';
  const paths=states?{available:0,missing:0,skipped:0}:null;
  if(paths)for(const state of states)paths[state]++;
  const report=reportSummary(paths,signature,check,version,base);
  reportData=JSON.stringify(report,null,2);
  $('supportData').textContent=reportData;
  $('supportData').scrollTop=0;
  const summary=$('supportSummary');
  summary.dataset.trusted=String(signature==='trusted');
  summary.textContent=['KeyGuard '+report.version+' · '+local('本机签名','Local signature','ローカル署名')+' · '+signatureLabels[signature],
    paths?local('游戏路径','Game paths','ゲームパス')+' · '+[
      local('可用','Available','利用可能')+' '+paths.available,
      local('缺失','Missing','未検出')+' '+paths.missing,
      local('跳过','Skipped','スキップ')+' '+paths.skipped
    ].join('  /  '):local('无法检查游戏路径','Path check failed','パスを確認できません')
  ].join('\n');
  $('saveDiagnostic').disabled=false;
};
$('saveDiagnostic').onclick=async()=>{
  if(!reportData||$('saveDiagnostic').disabled)return;
  const run=reportRun;
  $('saveDiagnostic').disabled=true;
  try{
    const ok=await invoke('export_config',{data:reportData});
    if(run===reportRun)$('supportNote').textContent=ok?local('诊断报告已保存。','Report saved.','保存しました。'):privacyNote;
  }catch{
    if(run===reportRun)$('supportNote').textContent=tr('保存失败，请重试');
  }finally{if(run===reportRun)$('saveDiagnostic').disabled=false;}
};
$('supportPreview').onclose=()=>{
  if($('supportPreview').open)return;
  reportRun++;
  reportData='';
  $('supportData').textContent='';
};
