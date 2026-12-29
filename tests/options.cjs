'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');

async function run(){
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:740,height:545}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.addInitScript(()=>{
      const base={selected:['1:9','0:91'],flex:['1:9'],hold:['0:91'],double:['1:9']};
      const original={...base,automatic:true,fullscreen:false,games:[{...base,name:'Game',paths:['C:\\Play.exe'],source_id:'steam:123'}]};
      if(!localStorage.getItem('keyguard.config.v2'))localStorage.setItem('keyguard.config.v2',JSON.stringify(original));
      window.tests=[];
      window.__TAURI__={core:{invoke:async(cmd,args)=>{
        switch(cmd){
          case 'version':return '0.6.0';
          case 'scan':return {checked:1000,unknown:0,busy:[]};
          case 'status':return {active:!!window.protectedNow,count:0};
          case 'stop':window.protectedNow=false;return {active:false,count:0};
          case 'startup':return 'off';
          case 'protect':window.protectedNow=true;return {active:true,count:0};
          case 'validate_config':
            if(window.rejectEdit)throw Error('invalidRule');
            if(window.slowEdit)await new Promise(resolve=>{window.finishEdit=resolve;});
            window.lastConfig=args.config;return;
          case 'test_rule':
            window.tests.push(args);
            if(window.delay)return new Promise(resolve=>{window.finish=resolve;});
            return {whitelisted:args.whitelist.some(c=>c.key===args.chord.key&&c.mods===args.chord.mods)};
        }
      }}};
    });
    const el=s=>page.locator(s),click=s=>el(s).click();
    const data=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('keyguard.config.v2')));
    const close=dialog=>click('#'+dialog+' .dismiss:first-of-type');
    await page.goto(pathToFileURL('ui/index.html').href);
    await click('#studio');
    await click('[data-pane=rulesPane]');
    await click('#timingLabel');
    assert.equal(await el('#doubleMs').inputValue(),'400');
    await el('#doubleMs').fill('199');
    await click('#saveTiming');
    assert.equal((await data()).games[0].double_ms,undefined);
    await el('#doubleMs').fill('620');
    await el('#holdMs').fill('1400');
    await el('#exception').selectOption('5:9');
    await click('#addException');
    assert.match(await el('#timingMessage').innerText(),/白名单已更新.*时长尚未保存/);
    assert.equal((await data()).games[0].double_ms,undefined);
    assert.equal(await el('#doubleMs').inputValue(),'620');
    assert.equal(await el('#holdMs').inputValue(),'1400');
    await page.evaluate(()=>{window.slowEdit=true;});
    await el('#doubleMs').fill('500');
    await click('#saveTiming');
    await page.waitForFunction(()=>!!window.finishEdit);
    for(const id of ['doubleMs','holdMs','saveTiming','defaultTiming','addException','exception','exceptionList button']){
      assert.ok(await el('#'+id).isDisabled(),id);
    }
    await page.evaluate(()=>{window.slowEdit=false;window.finishEdit();});
    await page.waitForFunction(()=>!pending);
    assert.equal((await data()).games[0].double_ms,500);
    assert.match(await el('#timingMessage').innerText(),/时长已保存/);
    await el('#doubleMs').fill('710');
    await page.evaluate(()=>{window.rejectEdit=true;});
    await click('#saveTiming');
    assert.equal((await data()).games[0].double_ms,500);
    assert.equal(await el('#doubleMs').inputValue(),'710');
    assert.match(await el('#timingMessage').innerText(),/时长尚未保存/);
    await page.evaluate(()=>{window.rejectEdit=false;});
    await click('#exceptionList button');
    assert.equal(await el('#doubleMs').inputValue(),'710');
    await el('#doubleMs').fill('260');
    await el('#holdMs').fill('1200');
    await click('#saveTiming');
    assert.equal((await data()).games[0].double_ms,260);
    assert.equal((await data()).games[0].hold_ms,1200);
    assert.equal((await data()).double_ms,undefined);
    assert.equal(await el('#exception option[value="9:9"]').count(),0);
    await el('#exception').selectOption('5:9');
    await click('#addException');
    assert.deepEqual(await page.evaluate(()=>lastConfig.games[0].whitelist),[{mods:5,key:9}]);
    assert.equal(await page.evaluate(()=>lastConfig.games[0].source_id),'steam:123');
    await click('#exceptionList button');
    assert.equal((await data()).games[0].whitelist,undefined);
    await el('#exception').selectOption('5:9');
    await click('#addException');
    await close('kit');
    await click('#settings');
    await page.evaluate(()=>{window.rejectEdit=true;});
    await click('#physicalOnly');
    assert.equal(await el('#physicalOnly').isChecked(),false);
    await page.evaluate(()=>{window.rejectEdit=false;});
    await click('#physicalOnly');
    assert.equal((await data()).no_replay,true);
    assert.deepEqual((await data()).games[0].hold,['0:91']);
    await close('options');
    await page.reload();
    await click('#studio');
    await click('[data-pane=rulesPane]');
    assert.match(await el('#timingSummary').innerText(),/260.*长按已停用/);
    assert.ok(await el('[data-rule="0:91"] [value="hold"]').isDisabled());
    await click('#timingLabel');
    await click('#defaultTiming');
    assert.equal((await data()).games[0].hold_ms,undefined);
    await close('kit');

    const before=await data();
    await click('#testPanel');
    await click('#rehearse');
    assert.ok(await el('#record').isDisabled());
    const seconds=await page.evaluate(()=>{
      const now=Date.now;
      try{
        Date.now=()=>now()-3600000;
        tickRehearsal();
        return Number($('rehearse').textContent.match(/(\d+)s/)[1]);
      }finally{Date.now=now;}
    });
    assert.ok(seconds>0&&seconds<=30);
    const key=opts=>page.evaluate(options=>document.dispatchEvent(new KeyboardEvent('keydown',{cancelable:true,bubbles:true,...options})),opts);
    await key({keyCode:65});
    await key({keyCode:66,isComposing:true,ctrlKey:true});
    await key({keyCode:9,altKey:true,repeat:true});
    assert.equal(await page.evaluate(()=>tests.length),0);
    assert.equal(await key({keyCode:9,altKey:true,shiftKey:true}),true);
    await page.waitForFunction(()=>$('testResult').textContent.includes('白名单'));
    assert.deepEqual(await page.evaluate(()=>tests[0].chord),{mods:5,key:9});
    const win=(type,keyCode)=>page.evaluate(([type,keyCode])=>{
      document.dispatchEvent(new KeyboardEvent(type,{keyCode,bubbles:true}));
    },[type,keyCode]);
    for(const [a,b] of [[91,92],[92,91]]){
      await win('keydown',a);
      await win('keydown',b);
      await win('keyup',b);
      await win('keyup',a);
    }
    assert.equal(await page.evaluate(()=>tests.length),1);
    for(const side of [91,92]){
      await win('keydown',side);
      await win('keyup',side);
    }
    assert.deepEqual(await page.evaluate(()=>tests.slice(1).map(v=>v.chord)),[{mods:0,key:91},{mods:0,key:91}]);
    await page.evaluate(()=>{window.delay=true;});
    await key({keyCode:9,altKey:true});
    await page.evaluate(()=>{window.dispatchEvent(new Event('blur'));window.finish({main:{key:9,mods:1}});});
    assert.equal(await el('#testResult').innerText(),'');
    assert.ok(await el('#record').isEnabled());
    await click('#rehearse');
    await key({keyCode:9,altKey:true});
    await page.evaluate(()=>{rehearsalEnd=0;window.finish({main:{key:9,mods:1}});});
    await page.waitForFunction(()=>!rehearsalTimer);
    assert.equal(await el('#testResult').innerText(),'');
    await click('#rehearse');
    await page.evaluate(()=>{rehearsalEnd=0;tickRehearsal();});
    assert.ok(await el('#record').isEnabled());
    await click('#rehearse');
    await page.evaluate(()=>{$('custom').close();$('testPanel').click();});
    assert.ok(await el('#record').isEnabled());
    assert.ok(await page.evaluate(()=>!rehearsalTimer));
    await click('#rehearse');
    await page.evaluate(()=>$('custom').close());
    await page.waitForFunction(()=>!rehearsalTimer);
    assert.deepEqual(await data(),before);
    await click('#powerBtn');
    await click('#testPanel');
    assert.ok(await el('#rehearse').isDisabled());
    await page.evaluate(()=>$('custom').close());
    await click('#powerBtn');
    assert.ok(await page.evaluate(()=>{
      for(const patch of [{double_ms:199},{double_ms:801},{hold_ms:399},{hold_ms:2001},{double_ms:null},
        {whitelist:['1:9']},{whitelist:['5:9','5:9']},{whitelist:['9:9']},{whitelist:['2:9']},{no_replay:'true'}]){
        try{validateBackup(fullBackup({...config,...patch}));return false;}catch{}
      }
      const game=structuredClone(current());
      game.selected.push('5:9');
      pruneModes(game);
      return !game.whitelist;
    }));
    assert.deepEqual(errors,[]);
    // Compare every candidate with the equivalent direct subset check.
    const sample=await page.evaluate(()=>{
      const selected=[];
      for(const mods of [1,2,4]){
        for(const key of Object.keys(names).map(Number))if(!invalid({key,mods}))selected.push(mods+':'+key);
      }
      const start=performance.now();
      renderInputOptions({selected,flex:selected});
      const elapsed=performance.now()-start;
      const expected=new Set();
      for(const base of selected){
        const {key,mods}=chord(base);
        for(let m=mods+1;m<16;m++)if((m&mods)===mods&&!invalid({key,mods:m}))expected.add(m+':'+key);
      }
      const options=Array.from($('exception').options,option=>option.value);
      return {rules:selected.length,options:options.length,elapsed,exact:expected.size===options.length&&options.every(id=>expected.delete(id))};
    });
    assert.ok(sample.exact);
    console.log('Indexed exception choices',sample);
    console.log('Rehearsal, timing limits, exception validation, physical-only mode and game-specific persistence passed.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
