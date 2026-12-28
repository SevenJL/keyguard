'use strict';

const words = {
  'KeyGuard · 快捷键防误触':'KeyGuard · Shortcut guard',
  '快捷键防误触':'Shortcut guard','按键测试':'Test keys','统计':'Stats','设置':'Settings','帮助':'Help',
  '游戏保护':'Game guard','未开启':'Off','已暂停':'Paused','保护中':'Active','等待游戏':'Waiting for a game',
  '等待全屏':'Waiting for fullscreen','正在读取规则…':'Loading…','开启保护':'Start','解除保护':'Stop',
  '暂停':'Pause','恢复':'Resume','紧急解除':'Stop','保护范围':'Scope','全局':'Global',
  '指定游戏':'Games','全屏':'Fullscreen','选择「指定游戏」，切到其他应用时自动暂停':'Choose Games to pause outside your games.',
  '共用全局规则，浏览器和视频全屏也会生效':'Uses global rules, including fullscreen videos.',
  '倒计时结束后自动恢复':'Resumes automatically','请为至少一款游戏勾选快捷键':'Select rules for at least one game',
  '请先添加需要保护的游戏':'Add your first game','已暂停拦截，切回已配置的游戏后自动恢复':'Switch back to a game to resume',
  '正在保护':'Protecting','开启后仅在全屏窗口中应用全局规则':'Apply global rules only in fullscreen apps',
  '切至全屏应用后自动生效':'Switch to a fullscreen app to resume','正在保护全屏应用':'Fullscreen protection',
  '编辑配置':'Editing','管理':'Edit','添加游戏':'Add game','快捷键分类':'Shortcut categories',
  '常用快捷键':'Presets','扫描结果':'Scan','已选择':'Selected','重新扫描':'Rescan','添加快捷键':'Add shortcut',
  '搜索按键或功能':'Search shortcuts or actions','对比扫描结果':'Compare scans','当前占用':'In use','新增':'Added',
  '已释放':'Released','未变化':'Unchanged','隐藏 Win':'Hide Win','只看已选':'Selected','无说明':'Unnamed',
  '重新扫描后可对比':'Rescan to compare','快捷键':'Shortcut','功能':'Action','来源':'Source','拦截':'Block',
  '最小化后继续运行，关闭窗口即解除保护':'Minimize to keep running. Close to exit.',
  '关闭':'Close','界面语言':'Language','外观':'Appearance','跟随系统':'System','浅色':'Light','深色':'Dark',
  '登录 Windows 时启动到托盘':'Start in the tray at sign-in','启动时检查 GitHub 更新':'Check GitHub at launch',
  '仅检查版本，不自动安装':'Checks only. No automatic install.','检查更新':'Check now','查看新版':'View release',
  '配置备份':'Profile backups','JSON 包含规则、游戏名和程序路径。请勿公开含个人路径的备份。导入前请先解除保护。':'JSON includes rules, names and local program paths. Keep backups private. Stop protection before importing.',
  '导出配置':'Export','导入配置':'Import','取消':'Cancel','确认替换配置':'Replace profiles',
  '临时暂停':'Pause protection','时间结束后自动恢复。紧急解除会取消倒计时。':'Resumes when the timer ends. Emergency stop cancels the timer.',
  '拦截统计':'Blocked shortcuts','默认显示本轮合计，可按游戏名筛选。长按只计一次。下次开启保护时清零。':'Filter by game or show session totals. Held keys count once. Resets on the next start.',
  '配置名称':'Profile name','选择程序后自动填写，可修改':'Defaults to the executable name','运行中的窗口':'Running apps',
  '刷新列表':'Refresh','已绑定的程序':'Linked programs','浏览 EXE 文件':'Browse for EXE',
  '删除配置':'Delete profile','保存配置':'Save','使用说明':'Help','如何防误触？':'How does protection work?',
  '全局模式影响当前桌面的所有应用。指定游戏模式只保护已绑定的前台程序。点击「开启保护」后可随时改选。切换模式会停止保护，下次启动默认关闭。':'Global covers all apps. Games covers linked foreground apps. You can edit rules while active. Switching modes stops protection. The app always starts with protection off.',
  '如何给不同游戏配置规则？':'How do I set up a game?',
  '点击「添加游戏」，选择实际游戏窗口或浏览 EXE 文件。新配置从全局规则复制，之后独立保存。下拉框只切换编辑对象。开启后自动匹配所有已启用且有规则的游戏，离开游戏时显示「等待游戏」。':'Use Add game to choose a running game or its EXE. Profiles start with a copy of the global rules. The dropdown selects the profile to edit. Enabled profiles with rules are matched automatically.',
  '如何立即解除？':'How can I stop?',
  '按 Ctrl + Shift + F11，或右键点击系统托盘里的盾牌图标，选择「立即解除保护」。Ctrl + Shift + Esc 始终保留。':'Press Ctrl + Shift + F11 or choose Stop protection in the tray. Ctrl + Shift + Esc stays available.',
  '扫描能发现什么？':'What does a scan show?',
  '启动和手动扫描时会临时尝试注册一批全局组合并立即释放。结果包含已占用和部分系统保留组合，无法确认所属程序。游戏内部、驱动和 Fn 快捷键可能查不到。可手动添加组合。':'Scans briefly register and release candidate global shortcuts. Results may include system reservations but cannot identify owners. Add missing shortcuts manually.',
  '有哪些限制？':'What are the limits?',
  'Win 键规则会禁用左右 Win，其他按键仍可传给游戏。单独拦截 Win 组合时，松开 Win 可能弹出开始菜单。组合默认按修饰键精确匹配。受保护的系统操作、部分提权程序和直接读取设备的游戏可能不受影响。':'The Win rule blocks both Win keys. Other keys can still reach games. Blocking a single Win combination may open Start on release. Modifiers match exactly by default. Some games and system actions may be unaffected.',
  '全屏模式如何工作？':'How does fullscreen work?',
  '全屏模式使用全局规则，前台窗口的内容区域覆盖一整块显示器时生效，可能包括视频和浏览器。普通最大化窗口通常不会触发。':'Global rules apply when the foreground content area covers a whole monitor, including fullscreen videos and browsers. Maximized windows usually do not qualify.',
  '仅在保护或手动录入期间处理按键。配置和路径保存在本机，不保留输入历史。检查更新会访问 GitHub。':'Keys are processed only during protection or explicit shortcut capture. Profiles and paths stay local. No typing history is kept. Update checks contact GitHub.',
  '手动选择，或点击录入后按一次组合键。测试只模拟当前编辑的规则，不向游戏发送按键。':'Choose keys or record one shortcut. Testing simulates the edited rules without sending keys to a game.',
  '录入快捷键':'Record shortcut','主键':'Main key','测试规则':'Test rule','添加并选择':'Add and select',
  '禁用左右 Win 键':'Both Windows keys','切换应用窗口':'Switch windows','关闭当前窗口':'Close window','打开开始菜单':'Open Start',
  '切换大小写':'Toggle Caps Lock','反向切换窗口':'Switch backwards','按顺序切换窗口':'Cycle windows','窗口控制菜单':'Window menu',
  '查看打开的窗口':'Show open windows','显示桌面':'Show desktop','任务视图':'Task view','打开游戏栏':'Game Bar',
  '切换输入法':'Switch input method','打开运行窗口':'Run dialog','打开文件资源管理器':'File Explorer','最小化所有窗口':'Minimize all',
  '屏幕截图':'Snipping tool','开始或停止录制':'Start or stop recording','截取屏幕':'Screenshot','打开上下文菜单':'Context menu',
  '打开帮助':'Help','切换全屏':'Toggle fullscreen','关闭标签页':'Close tab','切换输入法状态':'Toggle input method',
  '按键无效':'Invalid key','请保留紧急解除和任务管理器快捷键':'Reserved for recovery','此系统组合不支持拦截':'System shortcut unavailable',
  '请将 Win 用作修饰键，并选择其他主键':'Use Win as a modifier with a different key',
  '请至少选择一个修饰键，以免影响日常输入':'Choose a modifier to avoid blocking normal typing',
  '此快捷键已选择':'Already selected','正在检测全局快捷键…':'Scanning…','尚未完成扫描':'No scan yet',
  '含系统保留项，无法识别占用程序':'May include reserved keys. Owners unknown.',
  '取消勾选即可从列表移除':'Uncheck to remove','修改后立即生效':'Changes apply immediately','勾选需要拦截的快捷键':'Select shortcuts to block',
  '未知功能':'Unknown','自定义组合':'Custom shortcut','本机扫描':'Local scan','常用预设':'Preset','手动添加':'Custom',
  '没有匹配的快捷键':'No matching shortcuts','还没有选择快捷键':'No shortcuts selected','正在扫描…':'Scanning…',
  '请点击「重新扫描」':'Select Rescan','无法保存选择，本次操作仍然生效':'Changes applied but could not be saved',
  '从窗口列表选择，或浏览本地 EXE 文件':'Choose an app or browse for an EXE','移除':'Remove','请选择 EXE 文件':'Choose an EXE',
  '该程序已经加入':'Already linked','正在读取窗口…':'Loading…','选择窗口对应的程序':'Select a running executable',
  '未找到窗口，可浏览 EXE 文件':'No visible windows. Browse for an EXE.','读取失败，请浏览 EXE 文件':'Unavailable. Browse for an EXE.',
  '管理游戏':'Edit game','同一配置可绑定多个程序，按完整路径匹配。':'Link multiple executables by full path.',
  '请绑定游戏主程序，可添加多个 EXE。新配置会复制全局选择，之后独立保存。':'Link one or more game EXEs. Global rules are copied once.',
  '保存后切换至指定游戏模式，需手动开启保护。':' Saving switches to Games. Start protection manually.',
  '保存失败，请重试':'Save failed. Try again.','确认删除':'Confirm deletion',
  '再次点击将删除此配置及其规则，不会删除游戏文件。':'Click again to remove this profile. Game files are unaffected.',
  '请填写配置名称并选择至少一个程序':'Enter a name and select at least one executable',
  '请为每款游戏使用不同的配置名称':'Choose a unique name',
  '无法读取上次选择，已加载默认规则':'Settings unavailable. Defaults loaded.',
  '未能连接 KeyGuard，请重新启动程序':'Restart KeyGuard to reconnect.',
  '状态读取失败，请从托盘退出 KeyGuard':'Status unavailable. Quit from the tray.'
};
function tr(value) {
  if(Object.hasOwn(additions,value))return local(value,...additions[value]);
  if(Object.hasOwn(words,value))return local(value,words[value],japanese[value]);
  return value;
}
if (locale!=='zh') {
  document.documentElement.lang=locale;
  document.title=tr(document.title);
  const nodes = document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  while (nodes.nextNode()) {
    const n=nodes.currentNode, key=n.data.trim();
    if (key && tr(key)!==key) n.data=n.data.replace(key,tr(key));
  }
  for (const attribute of ['placeholder','aria-label']) {
    for (const node of document.querySelectorAll('['+attribute+']')) {
      node.setAttribute(attribute,tr(node.getAttribute(attribute)));
    }
  }
}
