'use strict';

const $ = id => document.getElementById(id);
const invoke = (command, args) => window.__TAURI__.core.invoke(command, args);
const modifiers = [[2,'Ctrl'], [1,'Alt'], [4,'Shift'], [8,'Win']];
const names = {
  8:'Backspace', 9:'Tab', 13:'Enter', 19:'Pause', 20:'Caps Lock', 27:'Esc',
  32:'Space', 33:'PgUp', 34:'PgDn', 35:'End', 36:'Home', 37:'←', 38:'↑',
  39:'→', 40:'↓', 44:'PrtSc', 45:'Insert', 46:'Delete', 91:'Win', 93:'Menu',
  106:'Num *', 107:'Num +', 109:'Num -', 110:'Num .', 111:'Num /',
  144:'Num Lock', 145:'Scroll Lock', 186:';', 187:'=', 188:',', 189:'-',
  190:'.', 191:'/', 192:'\x60', 219:'[', 220:'\\', 221:']', 222:"'",
};
for (const c of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ') names[c.charCodeAt(0)] = c;
for (let i=0; i<10; i++) names[96+i] = 'Num '+i;
for (let i=1; i<=24; i++) names[111+i] = 'F'+i;

const idOf = ({mods,key}) => mods + ':' + key;
const chord = id => {
  const [mods,key] = id.split(':').map(Number);
  return {mods,key};
};
const presets = new Map([
  ['0:91','禁用左右 Win 键'], ['1:9','切换应用窗口'], ['1:115','关闭当前窗口'],
  ['2:27','打开开始菜单'], ['0:20','切换大小写'], ['5:9','反向切换窗口'],
  ['1:27','按顺序切换窗口'], ['1:32','窗口控制菜单'], ['3:9','查看打开的窗口'],
  ['8:68','显示桌面'], ['8:9','任务视图'], ['8:71','打开游戏栏'],
  ['8:32','切换输入法'], ['8:82','打开运行窗口'], ['8:69','打开文件资源管理器'],
  ['8:77','最小化所有窗口'], ['12:83','屏幕截图'], ['9:82','开始或停止录制'],
  ['0:44','截取屏幕'], ['0:93','打开上下文菜单'], ['0:112','打开帮助'],
  ['0:122','切换全屏'], ['2:87','关闭标签页'], ['2:32','切换输入法状态'],
]);
const common = [...presets.keys()];
const storage = 'keyguard.config.v2';
const defaultConfig = () => ({flex:[],exclude:[],games_full:false,automatic:false, fullscreen:false, selected:common.slice(0,4), games:[]});
let config = defaultConfig();
let needsRecovery = false;
let paused = 0, once = 0;
let editing = 0, matched = null, revision = 0;
let chosen = new Set(config.selected);

function usable(c) {
  return c.automatic ? c.games.some(g => !g.disabled && g.selected.length) : c.selected.length > 0;
}
function changeEditor(index) {
  editing = Math.max(0, Math.min(index, config.games.length-1));
  if(config.games[editing]){
    try { sessionStorage.setItem('kg.edit',pathKey(config.games[editing].paths[0])); }
    catch { /* The last editor is optional. */ }
  }
  chosen = new Set(config.automatic ? config.games[editing]?.selected : config.selected);
  $('profile').replaceChildren(...config.games.map((g,i) => new Option((g.disabled?'⏸ ':'')+g.name, String(i))));
  $('profile').value = String(editing);
  $('profile').title = config.games[editing]?.paths.join('\n') || '';
}

function wire(c, convert) {
  const pack = item => {
    const selected=convert(item.selected), flex=convert(item.flex??[]);
    const result={selected,flex};
    for(const mode of ['double','hold','whitelist']){
      if(item[mode]===null)throw Error('Invalid backup');
      const rules=convert(item[mode]??[]);
      if(rules.length) result[mode]=rules;
    }
    for(const [field,min,max] of [['double_ms',200,800],['hold_ms',400,2000]]){
      const n=item[field];
      if(n===undefined)continue;
      if(!Number.isInteger(n)||n<min||n>max)throw Error('Invalid backup');
      result[field]=n;
    }
    if(typeof result.whitelist?.[0]==='string'){
      const allowed=exceptionIndex(result);
      if(result.whitelist.some(id=>!allowed.has(id)))throw Error('Invalid backup');
    }
    return result;
  };
  if(c.no_replay!==undefined&&typeof c.no_replay!=='boolean')throw Error('Invalid backup');
  return {automatic:c.automatic,fullscreen:c.fullscreen===true,games_full:c.games_full===true,
    exclude:c.exclude??[],...pack(c),...(c.no_replay?{no_replay:true}:{}),games:c.games.map(g=>{
      const item={name:g.name,paths:g.paths,disabled:g.disabled===true,...pack(g)};
      if(g.source_id!==undefined){
        if(typeof g.source_id!=='string'||!g.source_id.trim()||Array.from(g.source_id).length>128||/[\x00-\x1f\x7f-\x9f]/.test(g.source_id))throw Error('Invalid backup');
        item.source_id=g.source_id;
      }
      return item;
    })};
}
const nativeConfig=c=>wire(c,ids=>ids.map(chord));
function current(c=config,index=editing){return c.automatic?c.games[index]:c;}
function currentName(){return current()?.name??tr(config.automatic?'指定游戏':'全局');}

let found = new Set();
let before = null, uncertain = new Set(), lastScan = '';
let tab = 'common', active = false, count = 0, pending = false, toastTimer;
let scanData, scanning = false, ready = false;
function notify(text) {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => $('toast').hidden = true, 3600);
}

function invalid({mods,key}) {
  if (!Number.isInteger(mods) || mods<0 || mods>15 || !names[key]) return '按键无效';
  if ((mods&6)===6 && [27,122].includes(key)) return '请保留紧急解除和任务管理器快捷键';
  if (((mods&3)===3 && key===46) || (mods===8 && key===76)) return '此系统组合不支持拦截';
  if (key===91 && mods!==0) return '请将 Win 用作修饰键，并选择其他主键';
  if (!mods && ![20,44,91,93,144,145].includes(key) && !(key>=112 && key<=135))
    return '请至少选择一个修饰键，以免影响日常输入';
  return '';
}

function keysOf(id) {
  const {mods,key} = chord(id);
  return [...modifiers.filter(([flag]) => mods & flag).map(([,name]) => name), names[key]];
}
function combo(id) {
  const group = document.createElement('span');
  group.className = 'combo';
  for (const name of keysOf(id)) {
    if (group.childElementCount) {
      const plus = document.createElement('b');
      plus.textContent = '+';
      group.append(plus);
    }
    const cap = document.createElement('kbd');
    cap.textContent = name;
    group.append(cap);
  }
  return group;
}

function renderStatus() {
  renderHint();
  const auto = config.automatic;
  const full = config.fullscreen;
  const enabled = config.games.filter(g => !g.disabled && g.selected.length).length;
  const waiting = active && (auto || full) && !matched;
  document.body.classList.toggle('active', active);
  document.body.classList.toggle('waiting', waiting || paused>0);
  $('state').textContent = !active ? tr('未开启') : paused ? tr('已暂停')+' '+paused+'s' : waiting ? tr(full?'等待全屏':'等待游戏') : tr('保护中');
  $('pauseBtn').hidden = !active;
  $('import').disabled=$('undo').disabled=active||pending||!ready;
  syncRestoreButtons();
  $('settings').disabled=!ready||pending;
  $('studio').disabled=$('testPanel').disabled=!ready||pending||needsRecovery;
  $('salvage').disabled=$('resetConfig').disabled=active||pending||!ready;
  $('export').disabled=needsRecovery;
  $('allow').hidden=!active||!!paused;
  $('allow').disabled=pending;
  $('allow').textContent=once?tr('取消放行')+' '+once+'s':tr('放行一次');
  $('verify').disabled=!active||checking;
  $('restart').disabled=!usable(config)||pending||checking;
  $('share').disabled=needsRecovery||!current()||!chosen.size;
  $('pauseBtn').textContent = tr(paused?'恢复':'暂停');
  $('pauseBtn').disabled = pending;
  $('powerBtn').disabled = !ready || pending || (!active && !usable(config));
  $('powerBtn').querySelector('span').textContent = tr(active ? '解除保护' : needsRecovery ? '恢复配置' : '开启保护');
  $('globalMode').ariaPressed = String(!auto && !full);
  $('autoMode').ariaPressed = String(auto);
  $('fullMode').ariaPressed = String(full);
  $('globalTip').textContent = tr(full?'共用全局规则，浏览器和视频全屏也会生效':'选择「指定游戏」，切到其他应用时自动暂停');
  $('globalTip').hidden = auto;
  $('editor').hidden = !auto;
  for (const id of ['newGame','globalMode','autoMode','fullMode','profile','editGame','add']) {
    $(id).disabled = !ready || pending || needsRecovery;
  }
  $('profile').disabled ||= !config.games.length;
  $('editGame').disabled ||= !config.games.length;
  $('add').disabled ||= auto && !config.games.length;
  let summary;
  const total = local('本次拦截 '+count+' 次',count+' blocked',count+' 回遮断');
  if (paused) {
    summary = tr('倒计时结束后自动恢复')+' · '+total;
  } else if (auto) {
    if (!active) summary = enabled ? (local('已配置 '+enabled+' 款游戏，开启后仅在对应窗口处于前台时拦截',enabled+' profiles ready. Only matching windows are protected.',enabled+' 件のゲームを登録済み。前面のゲームを保護します'))
      : tr(config.games.length ? '请为至少一款游戏勾选快捷键' : '请先添加需要保护的游戏');
    else summary = (waiting ? tr('已暂停拦截，切回已配置的游戏后自动恢复') : tr('正在保护')+' '+matched)+' · '+total;
  } else if (full) {
    summary = !active ? tr('开启后仅在全屏窗口中应用全局规则') : tr(waiting?'切至全屏应用后自动生效':'正在保护全屏应用')+' · '+total;
  } else {
    summary=active?local('正在全局保护 '+chosen.size+' 项快捷键',chosen.size+' global shortcuts',chosen.size+' 件のルール')+' · '+total:
      chosen.size?local('已选择 '+chosen.size+' 项快捷键，开启后将在当前桌面全局拦截',chosen.size+' shortcuts selected for all apps',chosen.size+' 件を全体に適用'):
      local('请在下方勾选需要拦截的快捷键','Choose a shortcut below','キーを選択してください');
  }
  if(auto && config.games_full) summary=tr('仅全屏')+' · '+summary;
  if(once) summary=tr('等待放行')+' · '+summary;
  if(needsRecovery && !active) summary=tr('配置异常，请先恢复配置');
  $('summary').textContent = summary;
  $('summary').title = summary;

  $('chosenCount').textContent = chosen.size;
  $('foundCount').textContent = scanData ? found.size : '–';
  $('stats').textContent = scanning ? tr('正在检测全局快捷键…') : scanData
    ? scanData.checked.toLocaleString('en-US')+local(' 项已检测',' checked',' 件確認')+' · '+found.size+local(' 项占用',' in use',' 件使用中')
      +(scanData.unknown?' · '+scanData.unknown+local(' 项无法判断',' unclear',' 件不明'):'')
    : tr('尚未完成扫描');
  renderTrayExtras();
  syncInputOptions();
}

function renderHint() {
  $('hint').textContent = tr(tab==='library'?'仅供参考，实际功能依应用而异':tab==='found' ? '含系统保留项，无法识别占用程序'
    : tab==='chosen' ? '点击匹配方式切换，取消勾选可移除'
    : active ? '修改后立即生效' : '勾选需要拦截的快捷键');
}

function scanRows() {
  const added = before ? [...found].filter(id => !before.busy.has(id) && !before.uncertain.has(id)) : [];
  const gone = before ? [...before.busy].filter(id => !found.has(id) && !uncertain.has(id)) : [];
  const same = before ? [...found].filter(id => before.busy.has(id)) : [];
  const groups = {current:[...found],new:added,gone,same};
  for (const option of $('diff').options) {
    const names = {current:'当前占用',new:'新增',gone:'已释放',same:'未变化'};
    option.textContent = tr(names[option.value])+'  '+groups[option.value].length;
    option.disabled = !before && option.value!=='current';
  }
  $('compared').textContent = before ? (pinned?'◆ ':'')+before.time+' → '+lastScan : tr('重新扫描后可对比');
  return groups[$('diff').value].filter(id =>
    !($('noWin').checked && (chord(id).mods&8)) &&
    (!$('onlyChosen').checked || chosen.has(id)) && (!$('unlabeled').checked || !library.has(id)));
}
for (const id of ['diff','noWin','onlyChosen','unlabeled']) $(id).onchange = () => {
  renderList();
  $('list').scrollTop=0;
};

function renderList() {
  renderHint();
  document.querySelector('.columns span:nth-child(3)').textContent=tr(tab==='chosen'?'匹配方式':'来源');
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed',b.dataset.tab===tab));
  $('filters').hidden = tab!=='found';
  const source = tab==='library' ? library.keys() : tab==='found' ? scanRows() : tab==='chosen' ? chosen : common;
  const normalize = s => s.toLowerCase().replace(/[\s+]/g,'');
  const query = $('query').value.trim().toLowerCase();
  const filter = normalize(query);
  const asTokens = value=>value.toLowerCase().replace(/num\s*\+/g,'numplus').split(/[\s+]+/).filter(Boolean);
  const tokens = asTokens(query);
  const chordSearch = tokens.length > 1 && tokens.some(t => modifiers.some(([,name]) => name.toLowerCase() === t));
  const rows = document.createDocumentFragment();
  for (const id of source) {
    const label = keysOf(id).join(' + ');
    const description = tr(library.get(id) || (found.has(id) || tab==='found' ? '未知功能' : '自定义组合'));
    const item=current(), mode=modeSuffix(item,id);
    const match=chosen.has(id)?tr(item.flex.includes(id)?'包含匹配':'精确匹配'):'';
    const origin = tr(tab==='found' ? (!found.has(id)?'已释放':before && !before.busy.has(id) && !before.uncertain.has(id)?'新增':'本机扫描') : presets.has(id) ? '常用预设' : library.has(id)?'知识库' : found.has(id) ? '本机扫描' : '手动添加');
    if ($('exact').checked && query) {
      const canonical=value=>asTokens(value).sort().join('|');
      if(canonical(label)!==canonical(query) && ![description,mode.slice(3),match].some(text=>normalize(text)===filter)) continue;
    } else if (chordSearch) {
      const parts = asTokens(label);
      if (!tokens.every(t => parts.includes(t))) continue;
    } else if (!normalize(label+' '+description+mode+' '+match+' '+origin).includes(filter)) continue;
    const row = document.createElement('label');
    row.className = 'row grid';
    const desc = document.createElement('span');
    desc.textContent = description+mode;
    const tag = document.createElement('span');
    tag.className = 'origin';
    tag.textContent = origin;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.disabled = needsRecovery || pending || !ready || (config.automatic && !config.games.length);
    input.className = 'check';
    input.checked = chosen.has(id);
    input.setAttribute('aria-label',label);
    input.addEventListener('change', async () => {
      const next = new Set(chosen);
      if (input.checked) next.add(id); else next.delete(id);
      if (!await update(next)) input.checked = chosen.has(id);
      if (tab==='chosen' || (tab==='found' && $('onlyChosen').checked)) renderList();
    });
    if(tab==='chosen' && id==='0:91')tag.textContent=tr('左右 Win');
    if(tab==='chosen' && id!=='0:91'){
      const flex=document.createElement('button');
      const isFlex=current().flex.includes(id);
      flex.textContent=tr(isFlex?'包含匹配':'精确匹配');
      flex.ariaPressed=String(isFlex);
      flex.title=tr('包含匹配允许额外修饰键，保留紧急组合');
      flex.className='matchMode';
      flex.disabled=pending||needsRecovery;
      flex.onclick=async e=>{
        e.preventDefault();
        const c=structuredClone(config),item=current(c);
        item.flex=isFlex?item.flex.filter(v=>v!==id):[...item.flex,id];
        pruneModes(item);
        await commit(c,editing);
      };
      tag.replaceChildren(flex);
    }
    row.append(combo(id), desc, tag, input);
    rows.append(row);
  }
  if (!rows.childElementCount) {
    const message = document.createElement('div');
    message.className = 'empty';
    message.textContent = tr(filter ? '没有匹配的快捷键' : tab==='chosen' ? '还没有选择快捷键'
      : scanning ? '正在扫描…' : scanData ? '没有匹配的快捷键' : '请点击「重新扫描」');
    rows.append(message);
  }
  $('list').replaceChildren(rows);
}
function switchTab(next) {
  tab = next;
  $('query').value = '';
  renderList();
  $('list').scrollTop = 0;
}

let replayFailures=0;
function sync(state) {
  const failed=state.replay_failures??0;
  if(failed>replayFailures)notify(local('长按放行发送失败，请查看工具中的诊断。','Hold input failed. See Tools → Diagnostics.','長押しの送信に失敗しました。診断を確認してください。'));
  replayFailures=failed;
  $('holdErrors').hidden=!failed;
  $('holdErrors').textContent=local('本轮长按发送失败或不完整，次数 ','Failed or partial hold inputs this session · ','長押しの送信失敗または一部送信の回数 ')+failed+
    local('。请检查应用权限，或改用双击放行。','. Check app permissions or use double tap.','。権限を確認するか二度押しを使ってください。');
  if(active!==state.active){
    hookCheck='not_run';
    $('verified').textContent='';
  }
  active = state.active;
  count = state.count;
  const wasArmed=!!once;
  once=active?state.once||0:0;
  paused = active ? state.paused || 0 : 0;
  matched = active ? state.game : null;
  syncTrayExtras(state);
  if(wasArmed!==!!once&&detected&&$('kit').open)showDiagnosis(detected);
}
async function commit(next, index, toggle=false) {
  if (pending || !ready || (needsRecovery && !(active && toggle))) return false;
  pending = true;
  revision++;
  renderStatus();
  for(const el of $('list').querySelectorAll('input,button')) el.disabled=true;
  let saved;
  try {
    if (!toggle) await invoke('validate_config',{config:nativeConfig(next)});
    if (!toggle) saved=saveConfig(next);
    if (active && (toggle || !usable(next) || next.automatic !== config.automatic || next.fullscreen !== config.fullscreen)) {
      sync(await invoke('stop'));
      notify(tr('未开启')+' · '+count+local(' 次拦截',' blocked',' 回遮断'));
    } else if (active || toggle) {
      sync(await invoke('protect',{config:nativeConfig(next),start:toggle}));
    }
    config = next;
    changeEditor(index);
    if(saved?.warning){
      notify(saved.warning);
      if($('kit').open)$('kitMsg').textContent=saved.warning;
    }
    return true;
  } catch (err) {
    saved?.rollback();
    notify(errorText(err));
    return false;
  } finally {
    pending = false;
    renderStatus();
    renderList();
  }
}

async function update(next, toggle=false) {
  const c = structuredClone(config);
  if (c.automatic && !c.games.length) return false;
  const item=current(c);
  item.selected = [...next];
  item.flex = item.flex.filter(id=>next.has(id));
  pruneModes(item);
  return commit(c,editing,toggle);
}

async function changeMode(automatic,fullscreen=false) {
  if (config.automatic === automatic && config.fullscreen === fullscreen) return;
  if (automatic && !config.games.length) return openGame(-1);
  if (await commit({...config,automatic,fullscreen},editing)) switchTab('common');
}
$('globalMode').onclick = () => changeMode(false);
$('autoMode').onclick = () => changeMode(true);
$('fullMode').onclick = () => changeMode(false,true);
$('profile').onchange = () => {
  changeEditor(Number($('profile').value));
  renderStatus();
  switchTab('common');
};

async function scan(manual=false) {
  if (scanning) return;
  scanning = true;
  $('rescan').disabled = true;
  renderStatus();
  try {
    const result = await invoke('scan');
    before = pinned || scans.at(-1) || null;
    scanData = result;
    lastScan = new Date().toLocaleTimeString('en-GB');
    found = new Set(scanData.busy.map(idOf));
    uncertain = new Set((scanData.uncertain || []).map(idOf));
    scans.push({busy:found,uncertain,time:lastScan,seq:++scanSequence});
    if(scans.length>10) scans.shift();
    if (manual) switchTab('found');
  } catch (err) { notify(tr('扫描失败')+' · '+errorText(err)); }
  finally {
    scanning = false;
    $('rescan').disabled = false;
    renderStatus();
    renderList();
  }
}

function customKey() {
  const mods = [...$('mods').children].reduce((m,b) => b.ariaPressed==='true' ? m|Number(b.value) : m,0);
  return {mods,key:Number($('key').value)};
}
function preview() {
  testSerial++;
  $('testResult').textContent = '';
  const entry = customKey();
  const id = idOf(entry);
  $('preview').replaceChildren(combo(id));
  const reason = invalid(entry) || (chosen.has(id) ? '此快捷键已选择' : '');
  $('validation').textContent = tr(reason);
  $('tryRule').disabled = !!invalid(entry);
  $('save').disabled = Boolean(reason) || (config.automatic && !config.games.length);
}
for (const [flag,name] of modifiers) {
  const button = document.createElement('button');
  button.textContent = name;
  button.value = flag;
  button.onclick = () => {
    button.ariaPressed = button.ariaPressed==='true' ? 'false' : 'true';
    preview();
  };
  $('mods').append(button);
}
for (const [key,name] of Object.entries(names)) $('key').add(new Option(name,key));
$('key').onchange = preview;
$('add').onclick = () => {
  $('shortcutTitle').textContent = tr('添加快捷键');
  $('editTarget').textContent=tr('编辑配置')+' · '+currentName();
  $('recordNote').textContent = '';
  for (const b of $('mods').children) b.ariaPressed = b.value==='2' ? 'true' : 'false';
  $('key').value = 9;
  preview();
  $('custom').showModal();
};
$('save').onclick = async () => {
  const id = idOf(customKey());
  $('custom').close();
  if (await update(new Set(chosen).add(id))) {
    switchTab('chosen');
    $('list').scrollTop = $('list').scrollHeight;
  }
};
$('help').onclick = () => $('info').showModal();
document.querySelectorAll('.dismiss').forEach(b => b.onclick = () => b.closest('dialog').close());
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
$('rescan').onclick = () => scan(true);
$('powerBtn').onclick = () => needsRecovery && !active ? $('settings').click() : update(chosen,true);
$('exact').onchange=()=>renderList();
$('query').oninput = () => {
  renderList();
  $('list').scrollTop = 0;
};

const validPath = path => typeof path==='string' && /^(?:[a-z]:[\\/]|\\\\).+\.exe$/i.test(path);
const pathKey = path => path.replaceAll('/','\\').toLowerCase();
const basename = path => path.split(/[\\/]/).pop();
let draftPaths = [], draftIndex = -1, request = 0;
function drawPaths() {
  $('deleteGame').textContent=tr('删除配置');
  $('gameError').textContent = '';
  $('paths').replaceChildren();
  if (!draftPaths.length) $('paths').textContent = tr('从窗口列表选择，或浏览本地 EXE 文件');
  draftPaths.forEach((path,i) => {
    const row = document.createElement('div');
    row.className = 'pathItem';
    const text = document.createElement('span');
    text.textContent = path;
    const remove = document.createElement('button');
    remove.className = 'quiet';
    remove.textContent = tr('移除');
    remove.onclick = () => { draftPaths.splice(i,1); drawPaths(); };
    row.append(text,remove);
    $('paths').append(row);
  });
}

function bindPath(path) {
  if (!path) return;
  if (!validPath(path)) { $('gameError').textContent = tr('请选择 EXE 文件'); return; }
  const duplicate = p => pathKey(p) === pathKey(path);
  const owner = config.games.find((g,i) => i!==draftIndex && g.paths.some(duplicate));
  if (owner || draftPaths.some(duplicate)) {
    $('gameError').textContent = owner ? local('该程序已绑定到','Already linked to ','登録済み · ')+owner.name : tr('该程序已经加入');
    return;
  }
  draftPaths.push(path);
  if (!$('gameName').value.trim()) $('gameName').value = basename(path).slice(0,-4).slice(0,40);
  drawPaths();
}

async function loadApps() {
  const id = ++request;
  $('running').replaceChildren(new Option(tr('正在读取窗口…'),''));
  try {
    const paths = await invoke('running_apps');
    if (request !== id) return;
    paths.sort((a,b) => basename(a).localeCompare(b));
    $('running').replaceChildren(new Option(paths.length?tr('选择窗口对应的程序'):tr('未找到窗口，可浏览 EXE 文件'),''),
      ...paths.map(p => new Option(basename(p)+'  ·  '+p,p)));
  } catch {
    if (request === id) $('running').replaceChildren(new Option(tr('读取失败，请浏览 EXE 文件'),''));
  }
}

function openGame(index) {
  draftIndex = index;
  const current = config.games[index];
  draftPaths = current ? [...current.paths] : [];
  $('enabledGame').checked=!current?.disabled;
  $('gameName').value = current?.name || '';
  $('gameTitle').textContent = current ? tr('管理游戏') : tr('添加游戏');
  $('gameTip').textContent = current ? tr('同一配置可绑定多个程序，按完整路径匹配。')
    : tr('请绑定游戏主程序，可添加多个 EXE。新配置会复制全局选择，之后独立保存。')
      + (!config.automatic ? tr('保存后切换至指定游戏模式，需手动开启保护。') : '');
  $('deleteGame').hidden = !current;
  $('deleteGame').textContent = tr('删除配置');
  drawPaths();
  $('gameDialog').showModal();
  loadApps();
}

for(const id of ['gameName','enabledGame'])$(id).oninput=()=>{
  $('deleteGame').textContent=tr('删除配置');$('gameError').textContent='';
};
$('newGame').onclick = () => openGame(-1);
$('editGame').onclick = () => openGame(editing);
$('refreshApps').onclick = loadApps;
$('running').onchange = () => {
  bindPath($('running').value);
  $('running').value = '';
};
$('browse').onclick = async () => {
  try { bindPath(await invoke('browse_exe')); }
  catch (err) { $('gameError').textContent = errorText(err); }
};
async function saveGames(games,index) {
  if (await commit({...config,automatic:true,fullscreen:false,games},index)) {
    $('gameDialog').close();
    switchTab('common');
  } else {
    $('gameError').textContent = $('toast').textContent || tr('保存失败，请重试');
  }
}
$('deleteGame').onclick = () => {
  if ($('deleteGame').textContent !== tr('确认删除')) {
    $('deleteGame').textContent = tr('确认删除');
    $('gameError').textContent = tr('再次点击将删除此配置及其规则，不会删除游戏文件。');
    return;
  }
  const games = config.games.filter((_,i) => i!==draftIndex);
  saveGames(games,0);
};
$('saveGame').onclick = () => {
  const name = $('gameName').value.trim();
  if (!name || !draftPaths.length) {
    $('gameError').textContent = tr('请填写配置名称并选择至少一个程序');
    return;
  }
  const games = config.games.slice();
  if (games.some((g,i) => draftIndex!==i && g.name.toLowerCase()===name.toLowerCase())) {
    $('gameError').textContent = tr('请为每款游戏使用不同的配置名称');
    return;
  }
  const index = draftIndex < 0 ? games.length : draftIndex;
  games[index] = {...games[index],name,disabled:!$('enabledGame').checked,flex:[...(games[index]?.flex??config.flex)],paths:[...draftPaths],selected:[...(games[index]?.selected ?? config.selected)]};
  if(games[index].source_id&&!config.games[index].paths.some(p=>draftPaths.some(q=>pathKey(p)===pathKey(q))))delete games[index].source_id;
  saveGames(games,index);
};

async function init() {
  try { config=await loadConfig(); }
  catch { needsRecovery=true; }
  try {
    const state = await invoke('status',{restore:true});
    sync(state);
    if (state.config) config = wire(state.config, list => list.map(idOf));
    ready = true;
  } catch { notify(tr('未能连接 KeyGuard，请重新启动程序')); }
  const old=sessionStorage.getItem('kg.edit');
  changeEditor(config.games.findIndex(g=>g.paths.some(p=>pathKey(p)===old)));
  renderStatus();
  renderList();

  if (!ready) return;
  scan();
  if(await invoke('tray_start').catch(()=>false)){
    if(!needsRecovery && !active && config.automatic && usable(config) && authorizedGames()) await update(chosen,true);
  }
  // External stop via tray or emergency chord must be reflected after restoring the window.
  let polling = false;
  setInterval(async () => {
    if (!active || pending || polling) return;
    polling = true;
    const started = revision;
    try {
      const state = await invoke('status');
      if (pending || !active || started!==revision) return;
      if (!state.active) notify(tr('未开启')+' · '+state.count+local(' 次拦截',' blocked',' 回遮断'));
      sync(state);
      renderStatus();
    } catch { notify(tr('状态读取失败，请从托盘退出 KeyGuard')); }
    finally { polling = false; }
  }, 750);
}
