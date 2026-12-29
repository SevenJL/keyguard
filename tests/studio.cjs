'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');

async function run(){
  const b=await chromium.launch({channel:'msedge',headless:true});
  try{
    const p=await b.newPage({viewport:{width:990,height:780},colorScheme:'light'});
    p.setDefaultTimeout(8000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{
      const game=name=>({name,paths:['C:\\Games\\'+name+'.exe'],selected:['1:115']});
      if(!localStorage.getItem('keyguard.config.v2')){
        localStorage.setItem('keyguard.config.v2',JSON.stringify({automatic:true,fullscreen:false,selected:['1:9'],games:[game('A'),game('B')]}));
      }
      const state=window.mock={active:false,once:0,paused:0,count:0,run:'stale',scans:0};
      const tab={mods:1,key:9};
      window.__TAURI__={core:{invoke:async(cmd,a)=>{
        switch(cmd){
          case 'version':return '0.4.1';
          case 'language':return;
          case 'pass_key':state.trigger=a.key;return;
          case 'validate_config':
            if(a.config.games.some(g=>g.paths.includes('\\\\bad.exe')))throw Error('invalidPath');
            return;
          case 'tray_start':return sessionStorage.getItem('tray')==='yes';
          case 'scan':
            return {checked:1601,unknown:0,busy:[tab,{mods:7,key:9},{mods:2,key:107},{mods:2,key:109},{mods:2,key:65+state.scans++}]};
          case 'status':return state;
          case 'protect':
            if(state.delay)await new Promise(r=>{window.resolveEdit=r;});
            state.config=a.config;
            if(a.start)state.active=true;
            return state;
          case 'stop':state.active=false;state.config=null;return state;
          case 'running_apps':return [];
          case 'browse_exe':return 'C:\\Media\\Video.exe';
          case 'statistics':return [[tab,4]];
          case 'game_counts':return [['A',[[tab,1]]],['B',[[tab,3]]]];
          case 'verify_hook':return true;
          case 'diagnose':return {path:state.diagnostic||'C:\\Games\\New.exe',full:true};
          case 'suspend_game':
            state.resumed=a;
            state.suspended=state.suspended.filter(name=>name!==a.name);
            return state;
          case 'allow_once':state.pass=a.rule;state.once=a.enabled?10:0;return state;
          case 'startup':if(a)state.run=a.enabled?'current':'off';return state.run;
          case 'export_config':window.saved=JSON.parse(a.data);return true;
          case 'test_rule':return {win:true,main:null};
          default:throw Error(cmd);
        }
      }}};
    });
    const el=s=>p.locator(s),click=s=>el(s).click(),txt=s=>el(s).innerText();
    const wait=(s,v)=>p.waitForFunction(([s,v])=>document.querySelector(s).textContent.includes(v),[s,v]);
    const shot=async name=>{if(process.env.KEYGUARD_SHOTS)await p.screenshot({path:'target/qa/'+name+'.png',animations:'disabled'});};
    await p.goto(pathToFileURL('ui/index.html').href);
    await wait('#foundCount','5');
    await click('[data-tab=library]');
    assert.ok(await el('.row').count()>110);
    await click('[data-tab=found]');
    await el('#query').fill('Ctrl+Num +');
    assert.equal(await el('.row').count(),1);
    await el('#query').fill('Alt+Tab');
    assert.equal(await el('.row').count(),2);
    await click('#exact');
    assert.equal(await el('.row').count(),1);
    await click('#rescan');
    await click('#history');
    await el('#baseline').selectOption('1');
    await click('#compare');
    await click('#rescan');
    assert.equal(await p.evaluate(()=>before.seq),1);
    await el('#diff').selectOption('gone');
    assert.ok(await el('input[aria-label="Ctrl + A"]').isVisible());
    await el('#profile').selectOption('1');
    await click('#editGame');
    await click('#deleteGame');
    await el('#gameName').fill('Updated');
    assert.equal(await txt('#deleteGame'),'删除配置');
    await click('#enabledGame');await click('#saveGame');
    assert.equal(await p.evaluate(()=>config.games[1].disabled),true);
    await click('#editGame');await click('#enabledGame');await click('#saveGame');
    await click('#studio');
    await shot('profiles');
    await click('#batch');await click('#replace');
    await wait('#copyDiff','Updated');
    await click('[data-pane=scopePane]');
    await click('#requireFull');await click('#addExclude');
    await click('[data-pane=profiles]');
    await click('#confirmCopy');
    assert.equal(await p.evaluate(()=>config.games.every(g=>g.flex.includes('1:115'))),true);
    assert.deepEqual(await p.evaluate(()=>[config.games_full,config.exclude]),[true,['C:\\Media\\Video.exe']]);
    await click('.matchMode[aria-pressed=true]');
    assert.equal(await p.evaluate(()=>current().flex.length),0);
    await click('#settings');
    assert.ok(await el('#stale').isVisible());
    await click('#fixRun');
    assert.ok(await el('#autorun').isChecked());
    await el('#passKey').selectOption('120');
    assert.equal(await p.evaluate(()=>mock.trigger),120);
    await click('#share');
    const saved=await p.evaluate(()=>window.saved);
    assert.deepEqual(Object.keys(saved),['format','selected','flex']);
    await click('#undo');await click('#applyImport');
    assert.equal(await p.evaluate(()=>config.games[1].flex.length),1);
    const upload=data=>el('#file').setInputFiles({name:'file.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await el('#profile').selectOption('1');
    await click('#settings');
    await upload({format:'keyguard-1',config:{automatic:true,fullscreen:false,selected:[],games:[{name:'bad',selected:['1:9'],paths:['\\\\bad.exe']}]}});
    await wait('#optionsMsg','备份无效');
    assert.ok(await el('#applyImport').isHidden());
    await upload(saved);await click('#applyImport');
    assert.equal(await p.evaluate(()=>current().flex.length),0);
    await click('#studio');await click('[data-pane=scopePane]');
    assert.ok(await el('#requireFull').isChecked());
    assert.ok(await p.evaluate(()=>config.games_full && config.exclude.length===1));
    await click('#kit .dismiss');
    await click('#powerBtn');
    await click('#studio');await click('[data-pane=health]');await click('#verify');
    await wait('#verified','已收到 F8');
    await p.evaluate(()=>{mock.suspended=['A'];mock.diagnostic='C:\\Games\\A.exe';sync(mock);});
    await click('#inspect');await wait('#why','本轮暂停 · A');
    assert.match(await txt('#why'),/匹配配置 · A/);
    await click('#resumeInspected');
    await el('#resumeInspected').waitFor({state:'hidden'});
    assert.deepEqual(await p.evaluate(()=>mock.resumed),{name:'A',paused:false});
    assert.doesNotMatch(await txt('#why'),/本轮暂停/);
    await p.evaluate(()=>{mock.diagnostic=null;});
    await click('#inspect');await wait('#why','未绑定');
    await click('#attach');await click('#saveGame');
    assert.equal(await p.evaluate(()=>current().paths.length),2);
    await click('#allow');await el('#passRule').selectOption('1:9');await click('#arm');
    assert.deepEqual(await p.evaluate(()=>mock.pass),{key:9,mods:1});
    await click('#allow');
    await click('#report');await el('#group').selectOption('B');await wait('#totals','3');
    await click('#statistics .dismiss');
    await click('#testPanel');
    await el('#key').selectOption('68');
    await click('#tryRule');await wait('#testResult','预计放行');
    assert.ok((await txt('#testResult')).includes('Win 被拦截'));
    await click('#custom .quiet.dismiss');
    await click('#settings');
    await p.evaluate(()=>{mock.active=false;mock.config=null;});
    await wait('#state','未开启');
    assert.ok(await el('#import').isEnabled());
    await click('#autoGames');
    await p.evaluate(()=>sessionStorage.setItem('tray','yes'));
    await p.reload();await wait('#state','等待游戏');
    await p.evaluate(()=>sessionStorage.removeItem('tray'));
    await click('#globalMode');await click('#powerBtn');
    await p.evaluate(()=>mock.delay=true);
    await click('input[aria-label="Caps Lock"]');
    await p.waitForFunction(()=>!!window.resolveEdit);
    assert.ok(await el('input[aria-label="Alt + F4"]').isDisabled());
    await el('#query').fill('Caps');
    await p.evaluate(()=>{mock.delay=false;resolveEdit();});
    await p.waitForFunction(()=>!pending);
    assert.ok(await el('input[aria-label="Caps Lock"]').isChecked());
    assert.ok(await p.evaluate(()=>mock.config.selected.some(c=>c.key===20)));
    assert.equal(await p.evaluate(()=>authorizedGames()),false);
    await click('#powerBtn');await click('#autoMode');await el('#profile').selectOption('1');
    await p.setViewportSize({width:740,height:545});
    for(const lang of ['ja','zh-TW','en','zh']){
      await click('#settings');
      await el('#language').selectOption(lang);
      await p.waitForFunction(lang=>document.documentElement.lang===lang && !document.querySelector('#powerBtn').disabled,lang==='zh'?'zh-CN':lang);
      assert.equal(await txt('#profile option:checked'),'Updated');
      await click('#powerBtn');
      assert.ok(await el('.escape').isVisible());
      assert.deepEqual(await el('.escape kbd').allTextContents(),['Ctrl','Shift','F11']);
      assert.ok(await el('.escape').evaluate(e=>e.getBoundingClientRect().right<=e.closest('.hero').getBoundingClientRect().right));
      await click('[data-tab=found]');
      assert.ok(await p.evaluate(()=>['.toolbar','.actions','#filters','header','.scope'].every(s=>{
        const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1;
      })),lang+' horizontal overflow');
      if(lang==='ja')await shot('japanese');
      await click('#powerBtn');
    }
    // A proposed replacement must show changes to the target since the preview.
    await p.evaluate(async()=>{
      const next=structuredClone(config);
      Object.assign(next.games[0],{selected:['1:9','0:20'],flex:['1:9'],double:['1:9'],hold:['0:20'],double_ms:333,hold_ms:999});
      await commit(next,0);
    });
    await click('#studio');
    await el('#template').selectOption('3');
    await click('#batch');await click('#replace');
    const firstPreview=await txt('#copyDiff');
    for(const token of ['双击放行','长按放行','333 ms','999 ms'])assert.ok(firstPreview.includes(token),firstPreview);
    await click('[data-pane=rulesPane]');
    await click('#timingLabel');
    await el('#exception').selectOption('5:9');
    await click('#addException');
    await p.waitForFunction(()=>!pending&&current().whitelist?.includes('5:9'));
    await click('[data-pane=profiles]');
    await wait('#copyDiff','− 白名单');
    assert.match(await txt('#kitMsg'),/重新生成预览/);
    assert.deepEqual(await p.evaluate(()=>current().whitelist),['5:9']);
    await click('#confirmCopy');
    await el('#kit').waitFor({state:'hidden'});
    assert.deepEqual(await p.evaluate(()=>[current().whitelist??[],current().double_ms,current().hold_ms]),[[],333,999]);
    assert.deepEqual(errors,[]);
    console.log('Studio passed: history, search, migration, templates, undo, sharing, diagnostics, once, tray consent, delayed edits and four locales.');
  }finally{await b.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
