'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');

async function run(){
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:820,height:640}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(8000);
    await page.addInitScript(()=>{
      const original={automatic:false,fullscreen:false,selected:['1:9','5:9','0:91','8:68','6:120'],flex:['1:9'],games:[]};
      if(!localStorage.getItem('keyguard.config.v2'))localStorage.setItem('keyguard.config.v2',JSON.stringify(original));
      localStorage.setItem('keyguard.passKey','120');
      window.__TAURI__={core:{invoke:async(cmd,a)=>{
        switch(cmd){
          case 'version':return '0.5.0';
          case 'scan':return {checked:1200,unknown:0,busy:[{mods:1,key:9}]};
          case 'status':return {active:false,count:0};
          case 'startup':return 'off';
          case 'validate_config':window.lastConfig=a.config;return;
          case 'export_config':window.exported=JSON.parse(a.data);return true;
          case 'discover_games':return [
            {platform:'Steam',name:'Demo',paths:['C:\\Games\\Launch.exe','C:\\Games\\A.exe']},
            {platform:'Epic',name:'Demo',paths:['D:\\B.exe']},
            {platform:'Epic',name:'<img onerror=bad>',paths:['C:\\test.exe']}
          ];
        }
      }}};
    });
    const el=s=>page.locator(s),click=s=>el(s).click();
    const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('keyguard.config.v2')));
    const mode=(id,m)=>el('select[data-rule="'+id+'"]').selectOption(m);
    const openRules=async()=>{await click('#studio');await click('[data-pane=rulesPane]');};
    await page.goto(pathToFileURL('ui/index.html').href);
    await openRules();
    const warnings=await el('#conflicts').innerText();
    for(const token of ['匹配重叠','优先触发','单独拦截','已占用'])assert.ok(warnings.includes(token),warnings);
    await mode('1:9','double');
    await mode('0:91','hold');
    assert.deepEqual((await read()).double,['1:9']);
    assert.deepEqual(await page.evaluate(()=>lastConfig.hold),[{mods:0,key:91}]);
    assert.equal(await page.evaluate(()=>{
      try{validateBackup(fullBackup({...config,hold:['1:9']}));return true;}catch{return false;}
    }),false);
    if(process.env.KEYGUARD_SHOTS)await page.screenshot({path:'target/qa/modes.png'});
    await click('[data-pane=discover]');
    await click('#findGames');
    assert.equal(await el('#candidates img').count(),0);
    await el('#candidates select').first().selectOption('C:\\Games\\A.exe');
    await el('#candidates input').nth(0).check();
    await el('#candidates input').nth(1).check();
    await click('#addFound');
    const added=await read();
    assert.equal(added.automatic,true);
    assert.deepEqual(added.games.map(g=>g.name),['Demo','Demo (2)']);
    assert.deepEqual(added.games[0].paths,['C:\\Games\\A.exe']);
    assert.equal(added.games[0].double,undefined);
    await openRules();
    await mode('1:9','hold');
    assert.deepEqual((await read()).games[0].hold,['1:9']);
    assert.equal((await read()).games[1].hold,undefined);
    await click('[data-pane=discover]');
    await click('#findGames');
    assert.equal(await el('#candidates select').count(),1);
    assert.equal(await el('#candidates option').first().getAttribute('value'),'C:\\test.exe');
    await click('#kit .dismiss');
    await click('#settings');
    await click('#export');
    assert.deepEqual(await page.evaluate(()=>exported.config.games[0].hold),['1:9']);
    await click('#previewHistory');
    assert.match(await el('#importDetail').innerText(),/双击放行/);
    await click('#applyImport');
    assert.equal((await read()).games[0].hold,undefined);
    await page.evaluate(async()=>{
      for(let i=0;i<13;i++){
        const next=structuredClone(config);
        next.games[0].name='P'+i;
        if(!await commit(next,0))throw Error('Commit failed');
      }
    });
    await page.reload();
    await click('#settings');
    assert.equal(await el('#backupList option').count(),10);
    await el('#backupList').selectOption('9');
    await click('#previewHistory');
    assert.match(await el('#importDetail').innerText(),/P2 /);
    assert.equal((await read()).games[0].name,'P12');
    await click('#applyImport');
    assert.equal((await read()).games[0].name,'P2');
    await click('#settings');
    await click('#clearHistory');
    await click('#clearHistory');
    assert.ok(await el('#previewHistory').isDisabled());
    for(const locale of ['en','ja','zh-TW']){
      await page.evaluate(l=>localStorage.setItem('keyguard.language',l),locale);
      await page.reload();
      await openRules();
      for(const selector of ['#kit','#kitNav','#ruleModes']){
        assert.ok(await el(selector).evaluate(e=>e.scrollWidth<=e.clientWidth+1),locale+' '+selector);
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Library import, conflict checks, per-profile modes, history preview, retention and restore passed.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
