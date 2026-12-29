'use strict';
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');

async function run(){
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:740,height:545},colorScheme:'dark'});
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const initial={automatic:true,fullscreen:false,exclude:['C:\\Media.exe'],games_full:true,
      selected:['1:115'],flex:[],double_ms:350,games:[
        {name:'Alpha',paths:['C:\\A.exe'],selected:['1:9'],flex:['1:9'],double:['1:9'],source_id:'steam:1',whitelist:['5:9']},
        {name:'Beta',paths:['D:\\B.exe'],selected:['0:20'],flex:[],disabled:true,source_id:'steam:2'}
      ]};
    const backup={format:'keyguard-2',config:{automatic:false,fullscreen:true,no_replay:true,selected:['0:91'],games:[
      {name:'ALPHA',paths:['C:\\New\\A.exe'],disabled:true,selected:['1:9'],flex:['1:9'],hold:['1:9'],source_id:'steam:1',
        double_ms:300,hold_ms:1400,whitelist:['3:9']},
      {name:'Gamma',paths:['C:\\New\\G.exe'],selected:['1:115'],flex:[]},
      {name:'Conflict',paths:['d:/B.exe'],selected:['0:20']},
      {name:'New title',paths:['C:\\Platform.exe'],selected:['1:115'],source_id:'steam:2'}
    ]}};
    await page.addInitScript(initial=>{
      if(!localStorage.getItem('keyguard.config.v2'))localStorage.setItem('keyguard.config.v2',JSON.stringify(initial));
      window.__TAURI__={core:{invoke:async(cmd)=>{
        switch(cmd){
          case 'version':return '0.6.0';
          case 'status':return {active:false,count:0};
          case 'startup':return 'off';
          case 'scan':return {checked:1,unknown:0,busy:[]};
          case 'validate_config':
            if(window.delay){window.delay=false;await new Promise(resolve=>{window.resumeCheck=resolve;});}
            if(window.rejectValidation)throw Error('Rejected by native validation');
        }
      }}};
    },initial);
    const el=s=>page.locator(s),click=s=>el(s).click();
    const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('keyguard.config.v2')));
    const upload=async(data=backup)=>{
      await el('#file').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
      await el('#applyImport').waitFor();
    };
    const select=async i=>{
      await el('#restoreScope').selectOption(String(i));
      await el('#applyImport').waitFor();
    };
    const checkWidth=async s=>assert.ok(await el(s).evaluate(e=>e.scrollWidth<=e.clientWidth+1),s);
    await page.goto(pathToFileURL('ui/index.html').href);
    await click('#settings');
    const base=await page.evaluate(()=>structuredClone(config));
    await upload();
    assert.equal(await el('#restoreScope').inputValue(),'all');
    await checkWidth('#options');
    // A response for an earlier selection cannot resurrect the Apply button.
    await page.evaluate(()=>{window.delay=true;});
    await el('#restoreScope').selectOption('1');
    await page.waitForFunction(()=>!!window.resumeCheck);
    await el('#restoreScope').selectOption('2');
    await page.evaluate(()=>window.resumeCheck());
    assert.match(await el('#optionsMsg').innerText(),/Beta/);
    assert.ok(await el('#applyImport').isHidden());
    await el('#restoreScope').selectOption('3');
    assert.match(await el('#optionsMsg').innerText(),/Beta/);
    assert.ok(await el('#applyImport').isHidden());
    assert.deepEqual(await read(),initial);
    await page.evaluate(()=>{window.rejectValidation=true;});
    await el('#restoreScope').selectOption('0');
    await el('#optionsMsg').filter({hasText:'备份无效'}).waitFor();
    assert.ok(await el('#applyImport').isHidden());
    await page.evaluate(()=>{window.rejectValidation=false;});
    await select('all');
    assert.match(await el('#importDetail').innerText(),/Conflict/);
    assert.match(await el('#importDetail').innerText(),/仅物理输入/);
    assert.match(await el('#importDetail').innerText(),/长按已停用/);
    await select(0);
    const detail=await el('#importDetail').innerText();
    assert.match(detail,/双击放行 → .*长按放行/);
    assert.match(detail,/▶ → ⏸/);
    assert.match(detail,/400 → 300 ms/);
    assert.match(detail,/800 → 1400 ms/);
    assert.match(detail,/− 白名单/);
    assert.match(detail,/\+ 白名单/);
    assert.doesNotMatch(detail,/Gamma|Beta|Conflict/);
    assert.deepEqual(await read(),initial);
    await click('#applyImport');
    const changed=await read();
    assert.deepEqual({...changed,games:changed.games.slice(1)},{...base,games:base.games.slice(1)});
    assert.deepEqual(changed.games[0].paths,backup.config.games[0].paths);
    assert.deepEqual(changed.games[0].hold,['1:9']);
    assert.deepEqual(changed.games[0].whitelist,['3:9']);
    assert.equal(changed.games[0].hold_ms,1400);
    assert.equal(changed.games[0].source_id,'steam:1');
    assert.equal(changed.games[0].disabled,true);
    // The automatic snapshot offers the same single-game preview and restore.
    await click('#settings');
    await click('#previewHistory');
    await select(0);
    await click('#applyImport');
    assert.deepEqual(await read(),base);
    await click('#settings');
    const collision=structuredClone(backup);
    collision.config.games[0].source_id='steam:99';
    await upload(collision);
    await el('#restoreScope').selectOption('0');
    assert.match(await el('#optionsMsg').innerText(),/同名配置/);
    assert.ok(await el('#applyImport').isHidden());
    await click('#cancelImport');
    await upload();
    await select(1);
    assert.match(await el('#importSummary').innerText(),/仅添加此游戏 · Gamma/);
    await click('#applyImport');
    const added=await read();
    assert.equal(added.games.pop().name,'Gamma');
    assert.deepEqual(added,base);

    const original=await read();
    const duplicates=structuredClone(backup);
    duplicates.config.games[3].source_id='steam:1';
    await click('#settings');
    await el('#file').setInputFiles({name:'legacy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(duplicates))});
    await el('#sourceResolution').waitFor();
    assert.match(await el('#importSummary').innerText(),/同一来源 ID/);
    assert.ok(await el('#applyImport').isHidden());
    assert.ok(await el('#sourceResolution').isDisabled());
    await el('#importDetail select').selectOption('0');
    await click('#sourceResolution');
    await el('#applyImport').waitFor();
    assert.deepEqual(await page.evaluate(()=>staged.c.games.map(g=>g.source_id??null)),['steam:1',null,null,null]);
    await select(0);
    await click('#cancelImport');
    assert.deepEqual(await read(),original);
    await click('#options .dismiss');
    await page.evaluate(data=>localStorage.setItem('keyguard.backups.v1',JSON.stringify([{at:Date.now(),value:JSON.stringify(data)}])),duplicates.config);
    await click('#settings');
    await click('#previewHistory');
    await el('#importDetail select').selectOption('-1');
    await click('#sourceResolution');
    await el('#applyImport').waitFor();
    const retained=await page.evaluate(()=>staged.c.games);
    assert.deepEqual(retained.map(g=>g.paths),duplicates.config.games.map(g=>g.paths));
    assert.ok(retained.every(g=>!g.source_id));
    await click('#cancelImport');
    assert.deepEqual(await read(),original);
    await click('#options .dismiss');

    for(const [locale,title] of [['zh','配置对比'],['en','Compare profiles'],['ja','設定の比較'],['zh-TW','設定檔對比']]){
      await page.evaluate(l=>localStorage.setItem('keyguard.language',l),locale);
      await page.reload();
      await click('#studio');
      await click('[data-pane=profiles]');
      assert.equal(await el('#profileCompare summary').innerText(),title);
      await click('#profileCompare summary');
      await el('#profileFrom').selectOption('1');
      await el('#profileTo').selectOption('2');
      const result=await el('#profileResult').innerText();
      assert.match(result,/− C:\\A.exe/);
      assert.match(result,/\+ D:\\B.exe/);
      await el('#profileFrom').selectOption('0');
      assert.doesNotMatch(await el('#profileResult').innerText(),/A.exe/);
      await checkWidth('#kit');
      await checkWidth('#profileCompare');
      await click('#kit .dismiss');
      await click('#settings');
      await upload();
      await select(0);
      await checkWidth('#options');
      await checkWidth('#importBox');
      await click('#cancelImport');
      await upload({format:'keyguard-rules-1',selected:['1:9']});
      assert.ok(await el('#restoreLabel').isHidden());
    }
    assert.deepEqual(errors,[]);
    console.log('Profile comparison, single-game restore from file and history, conflict checks and four locales passed.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
