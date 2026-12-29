'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');

(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const p=await browser.newPage({viewport:{width:740,height:545}});
    p.setDefaultTimeout(7000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{
      const path='C:\\Users\\PrivateUser\\Games\\PrivateGame.exe';
      const games=[
        {name:'Editing',paths:['C:\\Games\\other.exe'],selected:['1:115']},
        {name:'PrivateGame',source_id:'steam:123456789',paths:[path,'D:\\Spare.exe'],selected:['1:9'],flex:['1:9'],whitelist:['5:9'],double:['1:9'],double_ms:325}
      ];
      localStorage.setItem('keyguard.config.v2',JSON.stringify({automatic:true,fullscreen:false,selected:['0:91'],games}));
      const state=window.mock={active:true,count:5,paused:0,once:0,game:'PrivateGame',suspended:[],until_exit:[]};
      window.sample={path,full:true};
      window.__TAURI__={core:{invoke:async(cmd,args)=>{
        switch(cmd){
          case 'version':return '0.7.0';
          case 'startup':return 'off';
          case 'status':return state;
          case 'diagnose':return window.sample;
          case 'scan':return {checked:3,unknown:0,busy:[{mods:1,key:9}]};
          case 'verify_hook':return true;
          case 'signature_status':
            if(window.badCheck)throw 'PrivateUser C:\\Games\\PrivateGame';
            return 'untrusted_root';
          case 'check_game_paths':
            if(window.badCheck)throw 'PrivateUser C:\\Games\\PrivateGame';
            return ['available','missing','skipped'];
          case 'export_config':window.saved=args.data;return true;
          case 'suspend_game':
            state.suspended=[];state.until_exit=[];return state;
          case 'test_rule':case 'explain_rule':
            if(window.slow)await new Promise(resolve=>{window.finish=resolve;});
            window.request=args;
            const main=args.selected[0];
            if(args.chord.key!==9)return {main:null};
            if(args.chord.mods===5)return {main:null,whitelisted:true};
            return {main,once:state.once&&cmd==='explain_rule'?main:null};
        }
      }}};
    });
    const open=async()=>{
      await p.goto(pathToFileURL('ui/index.html').href);
      await p.click('#studio');
      await p.click('[data-pane="health"]');
    };
    const wait=(id,value)=>p.waitForFunction(([id,s])=>document.getElementById(id).textContent.includes(s),[id,value]);
    const predict=s=>wait('diagnosticResult',s);
    const update=state=>p.evaluate(s=>{sync(Object.assign(mock,s));renderStatus();},state);
    const inspect=()=>p.click('#inspect');
    await open();
    await inspect();
    await predict('325 ms');
    assert.match(await p.innerText('#why'),/匹配配置 · PrivateGame/);
    assert.deepEqual(await p.evaluate(()=>window.request.selected),[{mods:1,key:9}]);
    await p.click('#diagnosticMods button[value="4"]');
    await predict('白名单');
    await p.click('#diagnosticMods button[value="4"]');
    await update({once:8});
    await predict('放行一次');
    assert.equal(await p.evaluate(()=>mock.once),8);
    await update({once:0,paused:12});
    await predict('已暂停');
    await update({paused:0,suspended:['PrivateGame'],until_exit:['PrivateGame']});
    await wait('why','暂停至游戏退出');
    await predict('暂停至游戏退出');
    await p.click('#resumeInspected');
    await predict('325 ms');
    await p.evaluate(()=>{window.slow=true;});
    await p.selectOption('#diagnosticKey','115');
    await p.waitForFunction(()=>!!window.finish);
    await p.evaluate(()=>{window.slow=false;});
    await p.selectOption('#diagnosticKey','9');
    await predict('325 ms');
    await p.evaluate(()=>finish());
    assert.match(await p.innerText('#diagnosticResult'),/325 ms/);
    await p.click('#verify');
    await wait('verified','已收到');
    await p.click('#previewDiagnostic');
    await wait('supportData','untrusted_root');
    const raw=await p.textContent('#supportData'), report=JSON.parse(raw);
    assert.doesNotMatch(raw,/PrivateUser|PrivateGame|steam:|Editing|\.exe|Alt|Tab|1:9|5:9|123456789|[A-Z]:\\/);
    assert.deepEqual(report.checks.paths,{available:1,missing:1,skipped:1});
    assert.equal(report.checks.hook,'passed');
    assert.equal(report.checks.last_window,'matched');
    assert.equal(report.counts.game_rules,2);
    assert.equal(report.counts.exceptions,1);
    assert.equal(await p.evaluate(()=>window.saved),undefined);
    await update({paused:2});
    await p.click('#saveDiagnostic');
    await wait('supportNote','已保存');
    assert.equal(await p.evaluate(()=>saved),raw);
    await p.click('#cancelReport');
    await p.evaluate(()=>{window.badCheck=true;});
    await p.click('#previewDiagnostic');
    await wait('supportData','path_check_failed');
    assert.doesNotMatch(await p.textContent('#supportData'),/PrivateUser|PrivateGame|steam:|Editing/);
    await p.click('#cancelReport');
    await update({paused:0});
    await p.evaluate(()=>{sample.full=false;config.games_full=true;});
    await inspect();await predict('需要全屏');
    await p.evaluate(()=>{sample.path=null;});
    await inspect();await predict('无法读取程序路径');
    await p.evaluate(()=>{sample.path='D:\\Excluded.exe';config={...config,automatic:false,fullscreen:true,exclude:[sample.path]};});
    await inspect();await predict('已排除');
    for(const lang of ['en','zh-TW','ja']){
      await p.evaluate(l=>localStorage.setItem('keyguard.language',l),lang);
      await open();await inspect();await predict('325 ms');
      await p.click('#previewDiagnostic');await wait('supportData','untrusted_root');
      assert.ok(await p.evaluate(()=>['kit','supportPreview','diagnosticKeys'].every(k=>$(k).scrollWidth<=$(k).clientWidth+1)));
    }
    assert.deepEqual(errors,[]);
    console.log('Diagnostics passed: foreground rules, one-shot, pause, exceptions, stale results, redaction, export and four locales.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
