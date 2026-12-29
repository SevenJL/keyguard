'use strict';
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
  const b=await chromium.connectOverCDP('http://127.0.0.1:'+process.argv[2],{timeout:15000});
  try{
    const ctx=b.contexts()[0];
    const p=ctx.pages()[0]||await ctx.waitForEvent('page',{timeout:6000});
    p.setDefaultTimeout(20000);
    // The hidden tray window can stop receiving animation frames on CI.
    const waitForState=condition=>p.waitForFunction(condition,undefined,{polling:100});
    await waitForState(()=>location.hostname==='tauri.localhost'&&document.querySelector('#powerBtn')?.disabled===false);
    const version=await p.evaluate(()=>window.__TAURI__.core.invoke('version'));
    const signature=await p.evaluate(()=>window.__TAURI__.core.invoke('signature_status'));
    if(process.argv[4])assert.equal(signature,process.argv[4]);
    console.log('Windows offline signature status:',signature);
    assert.equal(version,process.argv[3]);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    const go=selector=>p.evaluate(s=>{
      const button=document.querySelector(s);
      if(!button||button.disabled)throw Error(s);
      button.click();
    },selector);
    const stored=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('keyguard.config.v2')));
    await p.evaluate(()=>{
      if(localStorage.getItem('keyguard.config.v2')!==null)throw Error('Unexpected existing settings');
      const base={selected:['1:9','0:91'],flex:['1:9'],hold:['0:91'],double:['1:9']};
      const game={...base,name:'QA',paths:['C:\\KeyGuard-Test\\one.exe']};
      localStorage.setItem('keyguard.config.v2',JSON.stringify({...base,automatic:true,fullscreen:false,games:[game,{...game,name:"Other",paths:["C:\\KeyGuard-Test\\two.exe"]}]}));
    });
    await p.reload();
    await waitForState(()=>document.querySelector('#studio')?.disabled===false);
    await go('#studio');await go('[data-pane=rulesPane]');
    await go('#timingLabel');
    await p.evaluate(()=>{document.getElementById('doubleMs').value=315;document.getElementById('holdMs').value=910;});
    await go('#saveTiming');
    await waitForState(()=>document.querySelector('#timingSummary').textContent.includes('315'));
    await p.evaluate(()=>document.getElementById('exception').value='5:9');
    await go('#addException');
    await waitForState(()=>document.querySelector('#exceptionList button'));
    await p.evaluate(()=>document.querySelector('#kit').close());
    await go('#settings');await go('#physicalOnly');
    await waitForState(()=>JSON.parse(localStorage.getItem('keyguard.config.v2')).no_replay);
    const game=(await stored()).games[0];
    assert.deepEqual(game.whitelist,['5:9']);
    assert.equal(game.double_ms,315);
    assert.equal(game.hold_ms,910);
    await p.reload();
    await waitForState(()=>document.querySelector('#testPanel')?.disabled===false);
    await go('#testPanel');
    await go('#mods button[value="4"]');
    await p.evaluate(()=>{const key=document.querySelector('#key');key.value='9';key.dispatchEvent(new Event('change'))});
    await go('#tryRule');
    await waitForState(()=>document.querySelector('#testResult')?.textContent.includes('白名单'));
    await p.evaluate(()=>document.querySelector('#custom').close());
    await go('#settings');
    await waitForState(()=>!document.querySelector('#backupList').disabled);
    assert.equal(await p.evaluate(()=>document.querySelector('#physicalOnly').checked),true);
    await go('#previewHistory');
    await waitForState(()=>!document.querySelector('#importBox').hidden);
    const backups=await p.evaluate(()=>document.querySelector('#backupList').options.length);
    assert.equal(backups,3);
    const select=(selector,value)=>p.evaluate(([s,v])=>{
      const select=document.querySelector(s);
      select.value=v;
      select.dispatchEvent(new Event('change'));
    },[selector,value]);
    await go('#cancelImport');
    await select('#backupList','2');
    await go('#previewHistory');
    await waitForState(()=>document.querySelector('#restoreScope').options.length===3);
    await select('#restoreScope','0');
    await waitForState(()=>document.querySelector('#applyImport').textContent.includes('确认恢复此游戏'));
    await go('#applyImport');
    const after=await stored();
    assert.equal(after.no_replay,true);
    assert.equal(after.games[0].whitelist,undefined);
    assert.equal(after.games[0].hold_ms,undefined);
    assert.equal(after.games[1].name,'Other');
    assert.equal(after.games[1].double_ms,undefined);
    await go('#studio');
    await go('#profileCompare summary');
    await waitForState(()=>document.querySelector('#profileFrom').options.length===3);
    await select('#profileTo','2');
    const comparison=await p.evaluate(()=>document.getElementById('profileResult').textContent);
    assert.ok(comparison.includes('two.exe')&&comparison.includes('one.exe'));
    await go('[data-pane=scopePane]');
    await go('#gameTips');
    await waitForState(()=>localStorage.getItem('keyguard.gameTips')==='yes');
    await go('#gameTips');
    await waitForState(()=>localStorage.getItem('keyguard.gameTips')==='no');
    await p.evaluate(()=>document.getElementById('kit').close());
    // Use fictitious paths for the entire protection session. Never bind the
    // foreground process or send real key events to a desktop app.
    const result=await p.evaluate(async()=>{
      const invoke=window.__TAURI__.core.invoke;
      const item={name:'A',paths:['C:\\KeyGuard-Test\\demo-one.exe'],selected:[{mods:1,key:9}],source_id:'steam:1234'};
      const other={...item,name:'B',paths:['C:\\KeyGuard-Test\\demo-two.exe'],source_id:'steam:4321'};
      const config={automatic:true,games:[item,other],selected:[]};
      const state={};
      try{
        await invoke('validate_config',{config:{...config,games:[item,{...other,source_id:item.source_id}]}});
      }catch(error){state.rejected=String(error);}
      const save=()=>invoke('protect',{config,start:false});
      try{
        await invoke('protect',{config,start:true});
        const tab=item.selected[0];
        await invoke('allow_once',{enabled:true,rule:tab});
        const preview=await invoke('explain_rule',{chord:{mods:5,key:9},selected:[tab],flex:[tab],whitelist:[]});
        state.preview=preview.once;
        state.retained=(await invoke('status')).once>0;
        await invoke('suspend_game',{name:'A',paused:true});
        item.name='Moved';
        item.paths=['C:\\KeyGuard-Test\\moved.exe'];
        delete item.source_id;
        state.moved=(await save()).suspended;
        const selected=item.selected;
        item.selected=[];
        await save();
        item.selected=selected;
        state.restored=(await save()).suspended;
        state.resumed=(await invoke('suspend_game',{name:item.name,paused:false})).suspended;
      }finally{
        state.active=(await invoke('stop')).active;
      }
      return state;
    });
    assert.deepEqual(result,{rejected:'duplicateSource',preview:{mods:1,key:9},retained:true,moved:['Moved'],restored:['Moved'],resumed:[],active:false});
    await require('./exit-pause-real.cjs')(p);
    await go('#studio');
    await go('[data-pane=health]');
    await go('#previewDiagnostic');
    await waitForState(()=>!document.getElementById('saveDiagnostic').disabled);
    const data=await p.evaluate(()=>document.getElementById('supportData').textContent);
    const report=JSON.parse(data);
    assert.equal(report.signature,signature);
    assert.equal(report.version,version);
    assert.equal(report.counts.games,2);
    assert.doesNotMatch(data,/KeyGuard-Test|one\.exe|two\.exe|QA|Other|1:9|0:91/);
    await go('#cancelReport');
    assert.deepEqual(errors,[]);
    console.log('EXE v'+version+' passed migration, persistence, whitelist, recovery, comparison and session pause checks.');
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
