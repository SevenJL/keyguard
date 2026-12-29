'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');

async function run(){
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:490,height:650}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(6000);
    await page.addInitScript(()=>{
      const original={automatic:false,fullscreen:false,selected:['1:9','0:91'],flex:['1:9'],games:[
        {name:'Alias',disabled:true,selected:['1:9'],flex:[],paths:['C:\\Old\\A.exe','C:\\Good\\Alias.exe'],source_id:'gog:100'},
        {name:'Other',disabled:false,selected:['0:91'],flex:[],paths:['C:\\Lost\\A.exe'],source_id:'steam:333'}
      ]};
      localStorage.setItem('keyguard.config.v2',JSON.stringify(original));
      window.scanned=0;
      window.pathsRead=0;
      window.folders=[];
      window.__TAURI__={core:{invoke:async(cmd,a)=>{
        switch(cmd){
          case 'version':return '0.6.0';
          case 'status':return {active:false,count:0};
          case 'startup':return 'off';
          case 'scan':return {checked:100,unknown:0,busy:[]};
          case 'library_roots':return window.folders;
          case 'add_library_root':window.folders=['D:\\Local'];return window.folders;
          case 'remove_library_root':window.folders=window.folders.filter(path=>path!==a.path);return window.folders;
          case 'check_game_paths':
            window.pathsRead++;
            return a.paths.map(path=>!path.startsWith('C:\\Old')&&!path.startsWith('C:\\Lost'));
          case 'browse_exe':return 'E:\\Better.exe';
          case 'discover_games':
            window.scanned++;
            return {checked:5,games:[
              {name:'Example',platform:'GOG',paths:['D:\\New\\A.exe'],source_id:'gog:100'},
              {name:'Third',platform:'Steam',paths:['D:\\Third.exe'],source_id:'steam:222'},
              {name:'Local game',platform:'Local',paths:['D:\\Local\\Local.exe']}
            ]};
        }
      }}};
    });
    const el=s=>page.locator(s),click=s=>el(s).click();
    const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('keyguard.config.v2')));
    const open=async()=>{await click('#studio');await click('[data-pane=discover]');};
    await page.goto(pathToFileURL('ui/index.html').href);
    await open();
    await click('#customRoots summary');
    await click('#addRoot');
    assert.equal(await el('#folderList span').innerText(),'D:\\Local');
    await click('#folderList button');
    assert.equal(await el('#folderList span').count(),0);
    assert.deepEqual(await page.evaluate(()=>[scanned,pathsRead]),[0,0]);
    const before=await read();
    await click('#checkPaths');
    const checks=el('#repairList input');
    await checks.first().waitFor();
    assert.equal(await checks.count(),2);
    assert.equal(await el('#candidates input').count(),2,'Do not add a moved game twice');
    assert.equal(await el('#applyRepairs').isDisabled(),true);
    assert.match(await el('#repairList option').first().innerText(),/ID/);
    await checks.nth(0).check();
    await checks.nth(1).check();
    await click('#applyRepairs');
    assert.deepEqual(await read(),before);
    assert.ok((await el('#kitMsg').innerText()).length>0);
    await el('#repairList button').nth(1).click();
    await click('#applyRepairs');
    await el('#kit').waitFor({state:'hidden'});
    const repaired=await read();
    assert.deepEqual(repaired.games[0].paths,['D:\\New\\A.exe','C:\\Good\\Alias.exe']);
    assert.equal(repaired.games[0].disabled,true);
    assert.equal(repaired.games[0].source_id,'gog:100');
    assert.deepEqual(repaired.games[1].paths,['E:\\Better.exe']);
    assert.equal(repaired.games[1].source_id,undefined);
    assert.equal(repaired.automatic,false);
    await open();
    await click('#checkPaths');
    assert.match(await el('#repairStatus').innerText(),/均可用/);
    assert.equal(await page.evaluate(()=>scanned),1);
    await click('#findGames');
    await el('#candidates input').first().check();
    await click('#addFound');
    await el('#kit').waitFor({state:'hidden'});
    assert.equal((await read()).games[2].source_id,'steam:222');
    for(const [language,heading] of [['zh-TW','檢查遊戲路徑'],['en','Check game paths'],['ja','パスを確認']]){
      await page.evaluate(lang=>localStorage.setItem('keyguard.language',lang),language);
      await page.reload();
      await open();
      assert.equal(await el('#checkPaths').innerText(),heading);
      await click('#checkPaths');
      await el('#repairList input').first().waitFor();
      assert.equal(await el('#repairList').evaluate(list=>list.scrollWidth<=list.clientWidth),true);
    }
    assert.deepEqual(errors,[]);
    console.log('Library preferences, path checks, matching, manual repair, duplicates and source IDs passed.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
