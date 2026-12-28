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
const storage = 'keyguard.selection.v1';
let chosen = new Set(common.slice(0,4));
let found = new Set();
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
  document.body.classList.toggle('active', active);
  $('state').textContent = active ? '保护中' : '未开启';
  $('powerBtn').disabled = !ready || pending || (!active && !chosen.size);
  $('powerBtn').querySelector('span').textContent = active ? '解除保护' : '开启保护';
  $('summary').textContent = active
    ? '正在全局保护 '+chosen.size+' 项快捷键，本次已拦截 '+count+' 次'
    : chosen.size ? '已选择 '+chosen.size+' 项快捷键，开启后将在当前桌面全局拦截' : '请在下方勾选需要拦截的快捷键';
  $('chosenCount').textContent = chosen.size;
  $('foundCount').textContent = scanData ? found.size : '–';
  $('stats').textContent = scanning ? '正在检测全局快捷键…' : scanData
    ? '已检测 '+scanData.checked.toLocaleString('en-US')+' 个组合，发现 '+found.size+' 个占用项'
      +(scanData.unknown ? '，'+scanData.unknown+' 个无法判断' : '')
    : '尚未完成扫描';
}

function renderHint() {
  $('hint').textContent = tab==='found' ? '含系统保留项，无法识别占用程序'
    : tab==='chosen' ? '取消勾选即可从列表移除'
    : active ? '修改后立即生效' : '勾选需要拦截的快捷键';
}

function renderList() {
  renderHint();
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed',b.dataset.tab===tab));
  const source = tab==='found' ? found : tab==='chosen' ? chosen : common;
  const normalize = s => s.toLowerCase().replace(/[\s+]/g,'');
  const query = $('query').value.trim().toLowerCase();
  const filter = normalize(query);
  const tokens = query.split(/[\s+]+/).filter(Boolean);
  const chordSearch = tokens.length > 1 && tokens.some(t => modifiers.some(([,name]) => name.toLowerCase() === t));
  const rows = document.createDocumentFragment();
  for (const id of source) {
    const label = keysOf(id).join(' + ');
    const description = presets.get(id) || (found.has(id) ? '未知功能' : '自定义组合');
    const origin = tab==='found' ? '本机扫描' : presets.has(id) ? '常用预设' : found.has(id) ? '本机扫描' : '手动添加';
    if (chordSearch) {
      const parts = label.toLowerCase().split(/[\s+]+/);
      if (!tokens.every(t => parts.includes(t))) continue;
    } else if (!normalize(label+' '+description+' '+origin).includes(filter)) continue;
    const row = document.createElement('label');
    row.className = 'row grid';
    const desc = document.createElement('span');
    desc.textContent = description;
    const tag = document.createElement('span');
    tag.className = 'origin';
    tag.textContent = origin;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'check';
    input.checked = chosen.has(id);
    input.setAttribute('aria-label',label);
    input.addEventListener('change', async () => {
      const next = new Set(chosen);
      if (input.checked) next.add(id); else next.delete(id);
      if (!await update(next)) input.checked = chosen.has(id);
      if (tab==='chosen') renderList();
    });
    row.append(combo(id), desc, tag, input);
    rows.append(row);
  }
  if (!rows.childElementCount) {
    const message = document.createElement('div');
    message.className = 'empty';
    message.textContent = filter ? '没有匹配的快捷键' : tab==='chosen' ? '还没有选择快捷键'
      : scanning ? '正在扫描…' : scanData ? '没有检测到已占用的组合' : '请点击「重新扫描」';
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

function sync(state) {
  active = state.active;
  count = state.count;
  if (active) chosen = new Set(state.selected.map(idOf));
}
async function update(next, toggle=false) {
  if (pending || !ready) return false;
  pending = true;
  renderStatus();
  try {
    if (active && (toggle || !next.size)) {
      sync(await invoke('stop'));
      notify('保护已解除，本次共拦截 '+count+' 次');
    } else if (active || toggle) {
      sync(await invoke('protect',{selected:[...next].map(chord),start:toggle}));
    }
    chosen = next;
    try { localStorage.setItem(storage, JSON.stringify([...chosen])); }
    catch { notify('无法保存选择，本次操作仍然生效'); }
    return true;
  } catch (err) {
    notify(String(err));
    return false;
  } finally {
    pending = false;
    renderStatus();
  }
}
async function scan(manual=false) {
  if (scanning) return;
  scanning = true;
  $('rescan').disabled = true;
  renderStatus();
  try {
    scanData = await invoke('scan');
    found = new Set(scanData.busy.map(idOf));
    if (manual) switchTab('found');
  } catch (err) { notify('扫描失败，'+String(err)); }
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
  const entry = customKey();
  const id = idOf(entry);
  $('preview').replaceChildren(combo(id));
  const reason = invalid(entry) || (chosen.has(id) ? '此快捷键已选择' : '');
  $('validation').textContent = reason;
  $('save').disabled = Boolean(reason);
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
$('powerBtn').onclick = () => update(chosen,true);
$('query').oninput = () => {
  renderList();
  $('list').scrollTop = 0;
};

async function init() {
  try {
    const saved = JSON.parse(localStorage.getItem(storage));
    if (Array.isArray(saved)) chosen = new Set(saved.filter(id =>
      typeof id==='string' && idOf(chord(id))===id && !invalid(chord(id))));
  } catch { notify('无法读取上次选择，已加载默认规则'); }
  try {
    sync(await invoke('status'));
    ready = true;
  } catch { notify('未能连接 Windows 服务，请重新启动 KeyGuard'); }
  renderStatus();
  renderList();
  if (!ready) return;
  scan();
  // External stop via tray or emergency chord must be reflected after restoring the window.
  let polling = false;
  setInterval(async () => {
    if (!active || pending || polling) return;
    polling = true;
    try {
      const state = await invoke('status');
      if (pending || !active) return;
      if (!state.active) notify('保护已解除，本次共拦截 '+state.count+' 次');
      active = state.active;
      count = state.count;
      renderStatus();
    } catch { notify('状态读取失败，请从托盘退出 KeyGuard'); }
    finally { polling = false; }
  }, 750);
}
init();
