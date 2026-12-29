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
      window.mockStatus={active:false,count:0};
      window.__TAURI__={core:{invoke:async(cmd,a)=>{
        switch(cmd){
          case 'version':return '0.5.1';
          case 'scan':return {checked:1200,unknown:0,busy:[{mods:1,key:9}]};
          case 'status':return window.mockStatus;
          case 'startup':return 'off';
          case 'validate_config':window.lastConfig=a.config;return;
          case 'export_config':window.exported=JSON.parse(a.data);return true;
          case 'cancel_discovery':window.cancelled=a.request;return;
          case 'discovery_progress':return 111;
          case 'check_game_paths':return a.paths.map(()=>'available');
          case 'discover_games':
            if(window.slow)return new Promise(resolve=>{window.finishScan=resolve;window.job=a.request;});
            return {checked:235,invalid:1,limited:2,unreadable:3,games:[
            {platform:'Steam',name:'Demo',paths:['C:\\Games\\Launch.exe','C:\\Games\\A.exe']},
            {platform:'Epic',name:'Demo',paths:['D:\\B.exe']},
            {platform:'Epic',name:'<img onerror=bad>',paths:['C:\\test.exe']}
          ]};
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
    assert.ok(await el('[data-rule="8:68"]').isDisabled());
    assert.ok(await el('[data-rule="6:120"]').isDisabled());
    assert.match(warnings,/Alt\+Shift\+Tab → Alt\+Shift\+Tab/);
    const overlap=await page.evaluate(()=>analyze({selected:['1:9','2:9'],flex:['1:9','2:9'],double:['1:9']}));
    assert.match(overlap[0].summary,/Ctrl\+Alt\+Tab → Ctrl\+Tab · 始终拦截/);
    await mode('1:9','double');
    await mode('0:91','hold');
    assert.deepEqual((await read()).double,['1:9']);
    assert.deepEqual(await page.evaluate(()=>lastConfig.hold),[{mods:0,key:91}]);
    assert.equal(await page.evaluate(()=>{
      try{validateBackup(fullBackup({...config,hold:['1:9']}));return true;}catch{return false;}
    }),false);
    if(process.env.KEYGUARD_SHOTS)await page.screenshot({path:'target/qa/modes.png'});
    await click('[data-pane=discover]');
    await page.evaluate(()=>{window.slow=true;});
    await click('#findGames');
    await page.waitForFunction(()=>document.querySelector('#discoveryStatus').textContent.includes('111'));
    await click('#cancelDiscovery');
    assert.equal(await page.evaluate(()=>cancelled===job),true);
    await page.evaluate(()=>{window.slow=false;});
    await click('#findGames');
    await page.evaluate(()=>finishScan({games:[]}));
    for(const text of ['235','扫描达到上限','无法读取路径','无效清单'])assert.ok((await el('#discoveryStatus').innerText()).includes(text));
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
    await click('[data-tab=chosen]');
    await el('#query').fill('长按放行');
    assert.equal(await el('#list .row').count(),1);
    await el('#query').fill('包含匹配');
    assert.equal(await el('#list .row').count(),1);
    await el('#query').fill('');
    await page.evaluate(()=>{
      window.mockStatus={active:true,count:0,replay_failures:1};
      sync(window.mockStatus);
      renderStatus();
      $('allow').click();
    });
    assert.ok(await el('#passRule option[value="8:68"]').isDisabled());
    assert.ok(await el('#passRule option[value="6:120"]').isDisabled());
    assert.ok((await el('#holdErrors').textContent()).includes('1'));
    await click('#passBox .dismiss');
    await click('#settings');
    assert.ok(await el('#previewHistory').isDisabled());
    // Simulate an external stop and let the normal status poll update the dialog.
    await page.evaluate(()=>{window.mockStatus={active:false,count:0};});
    await page.waitForFunction(()=>!document.querySelector('#previewHistory').disabled);
    assert.ok(await el('#previewHistory').isEnabled());
    await page.evaluate(()=>stageBackup({format:'keyguard-rules-1',selected:current().selected,flex:current().flex}));
    assert.match(await el('#importDetail').innerText(),/长按放行 → .*始终拦截/);
    await click('#cancelImport');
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
    // Exercise the real save path, including an unavailable backup key, a
    // quota-limited history and rollback following an unsuccessful edit.
    const checks=await page.evaluate(async()=>{
      const set=Storage.prototype.setItem;
      const raw=()=>localStorage.getItem(snapKey);
      const result={};
      const original=raw();
      try{
        Storage.prototype.setItem=function(k,v){
          if(k===snapKey)throw new DOMException('Unavailable','UnknownError');
          set.call(this,k,v);
        };
        result.saved=await commit({...config,games_full:!config.games_full},0);
        result.preserved=raw()===original;
        result.warning=$('toast').textContent;
        Storage.prototype.setItem=function(k,v){
          if(k===snapKey&&JSON.parse(v).length>2)throw new DOMException('Full','QuotaExceededError');
          set.call(this,k,v);
        };
        const before=encodeProfile(config);
        await commit({...config,games_full:!config.games_full},0);
        result.quota=loadSnapshots().length;
        result.latest=loadSnapshots()[0].value===before;
        Storage.prototype.setItem=set;
        const existing=raw();
        const {rollback}=saveConfig({...config,games_full:!config.games_full});
        rollback();
        result.rollback=raw()===existing;
        const record=loadSnapshots()[0];
        const reordered=Object.fromEntries(Object.entries(JSON.parse(record.value)).reverse());
        localStorage.setItem(snapKey,JSON.stringify([record,{...record,value:JSON.stringify(reordered)}]));
        result.dedup=loadSnapshots().length;
      }finally{Storage.prototype.setItem=set;}
      return result;
    });
    assert.match(checks.warning,/自动备份未写入/);
    assert.ok(checks.saved && checks.preserved && checks.latest && checks.rollback);
    assert.equal(checks.quota,2);
    assert.equal(checks.dedup,1);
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
