'use strict';

// Only a deliberate, foreground capture supplies a chord. Tests never synthesize input.
let recording = false, testSerial = 0;
const recordText = $('record').querySelector('span');
function captureUI(value) {
  recording = value;
  recordText.textContent = value ? (en?'Cancel recording':'取消录入') : tr('录入快捷键');
  for (const control of [...$('mods').children,$('key'),$('tryRule'),$('save')]) control.disabled = value;
  if (!value) preview();
}
async function cancelRecording() {
  if (!recording) return;
  testSerial++;
  captureUI(false);
  $('recordNote').textContent = en?'Recording canceled':'已取消录入';
  await invoke('cancel_capture').catch(()=>{});
}
$('custom').addEventListener('close',cancelRecording);
window.addEventListener('blur',cancelRecording);
$('record').onclick = async () => {
  if (recording) return cancelRecording();
  const serial=++testSerial;
  captureUI(true);
  $('testResult').textContent='';
  $('recordNote').textContent = en?'Press one shortcut and release within 8s. Esc cancels.':'请在 8 秒内按下并松开组合键，Esc 取消。';
  try {
    const entry=await invoke('capture');
    if (serial!==testSerial) return;
    if (!entry || invalid(entry)) {
      $('recordNote').textContent = en?'Canceled, timed out or unsupported.':'已取消、超时或组合不支持。';
      return;
    }
    for (const b of $('mods').children) b.ariaPressed=String(Boolean(entry.mods & Number(b.value)));
    $('key').value=String(entry.key);
    $('recordNote').textContent = en?'Captured. Review the shortcut below.':'录入完成，请确认下方组合。';
  } catch {
    $('recordNote').textContent=en?'Capture failed. Choose keys manually.':'录入失败，请手动选择。';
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
$('tryRule').onclick = async () => {
  const entry=customKey(), serial=++testSerial;
  try {
    const hit=await invoke('test_rule',{chord:entry,selected:[...chosen].map(chord)});
    if (serial!==testSerial || idOf(customKey())!==idOf(entry)) return;
    const name = config.automatic ? config.games[editing]?.name : tr('全局');
    const result = hit ? (en?'Would block · ':'预计拦截 · ')+keysOf(idOf(hit)).join(' + ')
      : (en?'Would pass':'预计放行');
    $('testResult').textContent = [name,result].filter(Boolean).join(' · ');
    $('testResult').classList.toggle('hit',Boolean(hit));
  } catch { $('testResult').textContent=en?'Test unavailable':'无法测试此组合'; }
};

async function setPause(seconds) {
  if (!active || pending) return;
  pending=true;
  revision++;
  try { sync(await invoke('pause',{seconds})); }
  catch { notify(en?'Could not change timer':'无法更改暂停时间'); }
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
    const rows=(await invoke('statistics')).sort((a,b)=>b[1]-a[1]);
    const total=rows.reduce((n,row)=>n+row[1],0);
    $('totals').textContent=en?total+' blocked · '+rows.length+' shortcuts':'累计拦截 '+total+' 次 · '+rows.length+' 个组合';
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
    if (!total) chart.append(en?'No shortcuts blocked yet.':'本轮尚无拦截记录。');
    $('chart').replaceChildren(chart);
  } catch { $('totals').textContent=en?'Statistics unavailable':'暂时无法读取统计'; }
}
let statsTimer;
$('report').onclick=()=>{
  $('statistics').showModal();
  displayStats();
  statsTimer=setInterval(displayStats,1000);
};
$('statistics').onclose=()=>clearInterval(statsTimer);

// Backups contain profiles only, never preferences, startup options or counters.
function validateBackup(data) {
  function check(ok) { if (!ok) throw new Error('Invalid backup'); }
  check(data?.format==='keyguard-1');
  const c=data.config;
  check(typeof c.automatic==='boolean' && typeof c.fullscreen==='boolean' && !(c.automatic && c.fullscreen));
  check(Array.isArray(c.games));
  const paths=new Set(), titles=new Set();
  const rules=ids=>{
    check(Array.isArray(ids) && ids.length===new Set(ids).size && ids.every(id=>
      typeof id==='string' && id===idOf(chord(id)) && !invalid(chord(id))));
    return ids;
  };
  for (const game of c.games) {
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
  return wire(c,rules);
}
let staged=null;
function clearImport() {
  staged=null;
  $('importBox').hidden=true;
  $('file').value='';
  $('importDetail').replaceChildren();
}
function reportOption(text) { $('optionsMsg').textContent=text; }
$('cancelImport').onclick=clearImport;
$('options').onclose=clearImport;
$('export').onclick=async()=>{
  try {
    const data=JSON.stringify({format:'keyguard-1',config},null,2);
    if (await invoke('export_config',{data})) reportOption(en?'Backup saved':'配置已导出');
  } catch (e) { reportOption(String(e)); }
};
$('import').onclick=()=>{
  clearImport();
  if (active) return reportOption(en?'Stop protection before importing.':'请先解除保护再导入。');
  $('file').click();
};
$('file').onchange=async()=>{
  const file=$('file').files[0];
  if (!file) return;
  try {
    if (file.size>1048576) throw Error('Too large');
    const c=validateBackup(JSON.parse(await file.text()));
    if (!$('options').open || active) return;
    staged=c;
    reportOption('');
    $('importSummary').textContent=(en?'Replace local profiles? ':'将替换现有配置。')+
      tr(c.automatic?'指定游戏':c.fullscreen?'全屏':'全局')+' · '+c.games.length+(en?' games':' 款游戏');
    for (const item of [{name:tr('全局'),selected:c.selected,paths:[]},...c.games]) {
      const line=document.createElement('div');
      const ruleNames=item.selected.map(id=>keysOf(id).join('+')).join(', ');
      line.textContent=[item.name+' · '+item.selected.length,...item.paths,ruleNames].join('\n');
      $('importDetail').append(line);
    }
    $('importBox').hidden=false;
  } catch {
    clearImport();
    reportOption(en?'Invalid backup. Check size (1 MiB max), paths and shortcuts.':'备份无效，请检查文件大小（最多 1 MiB）、重复路径或保留组合。');
  }
};
$('applyImport').onclick=()=>{
  if (!staged || active || pending) return;
  try { localStorage.setItem(storage,JSON.stringify(staged)); }
  catch { return reportOption(en?'Save failed. Original profiles kept.':'保存失败，已保留原配置。'); }
  config=staged;
  clearImport();
  changeEditor(0);
  switchTab('common');
  renderStatus();
  $('options').close();
  notify(en?'Profiles imported. Protection is off.':'已导入配置，保护保持关闭。');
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
$('language').value=en?'en':'zh';
$('language').onchange=()=>{
  localStorage.setItem('keyguard.language',$('language').value);
  location.reload();
};
invoke('language',{english:en}).catch(()=>{});
$('settings').onclick=async()=>{
  reportOption('');
  $('autorun').disabled=true;
  $('import').disabled=active || pending;
  $('options').showModal();
  try {
    $('autorun').checked=await invoke('startup');
    $('autorun').disabled=false;
  } catch {reportOption(en?'Startup setting unavailable':'无法读取登录启动设置');}
};
$('autorun').onchange=async()=>{
  const box=$('autorun');
  box.disabled=true;
  try {
    box.checked=await invoke('startup',{enabled:box.checked});
    reportOption(en?'Startup setting saved. Protection starts off.':'登录启动设置已保存。启动时保护默认关闭。');
  } catch {
    box.checked=!box.checked;
    reportOption(en?'Could not change startup setting':'无法更改登录启动设置');
  } finally { box.disabled=false; }
};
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
  $('updateState').textContent=en?'Checking GitHub…':'正在检查 GitHub…';
  try {
    const current=await appVersion;
    const response=await fetch('https://api.github.com/repos/SevenJL/keyguard/releases/latest',
      {credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(10000)});
    if (!response.ok || !current) throw Error('Unavailable');
    const {tag_name:tag}=await response.json();
    if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw Error('Invalid tag');
    const available=newer(tag.slice(1),current);
    const message=available ? (en?'Available · ':'发现新版 · ')+tag : (en?'Up to date':'已是最新版');
    $('updateState').textContent=message;
    $('releasePage').hidden=!available;
    $('checkUpdate').hidden=available;
    $('settings').classList.toggle('update',available);
    if (automatic && available) notify(message);
  } catch {
    $('updateState').textContent=en?'Check failed. Try again later.':'检查失败，请稍后再试。';
  } finally { $('checkUpdate').disabled=false; }
}
$('checkUpdate').onclick=()=>checkUpdate();
$('releasePage').onclick=()=>invoke('open_release').catch(()=>reportOption(en?'Cannot open browser':'无法打开浏览器'));
if ($('autoCheck').checked && !sessionStorage.getItem('keyguard.checked')) {
  sessionStorage.setItem('keyguard.checked','1');
  checkUpdate(true);
}
