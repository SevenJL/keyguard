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
          case 'version':return '0.6.2';
          case 'status':return {active:false,count:0};
          case 'startup':return 'off';
          case 'scan':return {checked:100,unknown:0,busy:[]};
          case 'library_roots':return window.folders;
          case 'add_library_root':
            if(!window.cancelFolder)window.folders=['D:\\Local'];
            return window.folders;
          case 'remove_library_root':window.folders=window.folders.filter(path=>path!==a.path);return window.folders;
          case 'check_game_paths':
            window.pathsRead++;
            if(a.paths.length>512)throw Error('Batch too large');
            if(window.delayPaths)await new Promise(resolve=>{window.resumePaths=resolve;});
            return a.paths.map(path=>window.skip||path.startsWith('\\\\')?'skipped':
              !window.restored&&(path.startsWith('C:\\Old')||path.startsWith('C:\\Lost'))?'missing':'available');
          case 'browse_exe':return window.chosenPath;
          case 'discover_games':
            window.scanned++;
            if(window.large)return {checked:large,games:Array.from({length:large},(_,i)=>({
              name:'New '+i,platform:'Steam',source_id:'steam:'+i,paths:['D:\\New\\'+i+'\\Game.exe']
            }))};
            return {checked:5,games:[
              {name:'Example',platform:'GOG',paths:['D:\\New\\A.exe'],source_id:'gog:100'},
              {name:'Other',platform:'Steam',paths:['D:\\Third\\A.exe'],source_id:'steam:222'},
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
    assert.equal(await checks.nth(1).isDisabled(),true,'Do not match another game with the same title or filename');
    assert.equal(await el('#repairList option').count(),1);
    const browse=async(index,path)=>{
      await page.evaluate(p=>{window.chosenPath=p;},path);
      await el('#repairList .browseRepair').nth(index).click();
    };
    await browse(1,'D:\\Third\\A.exe');
    assert.match(await el('#kitMsg').innerText(),/管理.*steam:333.*Steam.*steam:222/);
    assert.equal(await checks.nth(1).isDisabled(),true);
    await browse(1,'E:\\Better.exe');
    await browse(0,'E:\\Better.exe');
    await checks.nth(0).check();
    await checks.nth(1).check();
    await el('#candidates input').first().check();
    await page.evaluate(()=>{window.cancelFolder=true;});
    await click('#addRoot');
    assert.ok(await checks.nth(0).isChecked());
    assert.ok(await el('#candidates input').first().isChecked());
    await click('#applyRepairs');
    assert.deepEqual(await read(),before);
    assert.ok((await el('#kitMsg').innerText()).length>0);
    await browse(0,'D:\\New\\A.exe');
    await checks.nth(0).check();
    await click('[data-pane=scopePane]');
    await el('#requireFull').check();
    await click('[data-pane=discover]');
    await click('#applyRepairs');
    await el('#kit').waitFor({state:'hidden'});
    const repaired=await read();
    assert.deepEqual(repaired.games[0].paths,['D:\\New\\A.exe','C:\\Good\\Alias.exe']);
    assert.equal(repaired.games[0].disabled,true);
    assert.equal(repaired.games[0].source_id,'gog:100');
    assert.deepEqual(repaired.games[1].paths,['E:\\Better.exe']);
    assert.equal(repaired.games[1].source_id,undefined);
    assert.equal(repaired.automatic,false);
    assert.equal(repaired.games_full,true,'Applying repairs preserves intervening scope edits');
    await open();
    await click('#checkPaths');
    assert.match(await el('#repairStatus').innerText(),/均可用/);
    assert.equal(await page.evaluate(()=>scanned),1);
    await click('#findGames');
    await el('#candidates input').first().check();
    await click('#addFound');
    await el('#kit').waitFor({state:'hidden'});
    assert.equal((await read()).games[2].source_id,'steam:222');
    await page.reload();
    await open();
    await page.evaluate(()=>{window.skip=true;});
    await click('#checkPaths');
    assert.match(await el('#skippedPaths').innerText(),/已跳过.*3/);
    assert.equal(await checks.count(),0);
    assert.equal(await page.evaluate(()=>scanned),0,'Skipped paths do not trigger discovery');
    await page.evaluate(()=>{window.skip=false;});
    await click('#checkPaths');
    await checks.first().check();
    await page.evaluate(()=>{window.restored=true;});
    await click('#applyRepairs');
    assert.match(await el('#repairStatus').innerText(),/重新检查/);
    assert.equal((await read()).games[0].paths[0],'C:\\Old\\A.exe');
    await page.evaluate(()=>{window.restored=false;});
    await click('#checkPaths');
    await checks.first().check();
    await page.evaluate(async()=>{
      const next=structuredClone(config);
      next.games[0].paths[0]='C:\\Old\\Different.exe';
      await commit(next,0);
    });
    await click('#applyRepairs');
    assert.match(await el('#repairStatus').innerText(),/重新检查/);
    assert.equal((await read()).games[0].paths[0],'C:\\Old\\Different.exe');
    const count=await page.evaluate(()=>scanned);
    await click('#kit .dismiss');
    await open();
    await click('#checkPaths');
    assert.equal(await page.evaluate(()=>scanned),count,'Check paths can reuse a recent scan');
    assert.match(await el('#discoveryStatus').innerText(),/刷新/);
    await page.evaluate(()=>{librarySnapshot.at-=61000;});
    await click('#checkPaths');
    assert.equal(await page.evaluate(()=>scanned),count+1,'Expired results cause a rescan');
    await click('#findGames');
    assert.equal(await page.evaluate(()=>scanned),count+2,'Explicit refresh always scans');
    await click('#customRoots summary');
    await click('#addRoot');
    assert.equal(await el('#candidates input').count(),0,'A folder change discards old results');
    await click('#checkPaths');
    assert.equal(await page.evaluate(()=>scanned),count+3);
    await checks.first().check();
    await page.evaluate(()=>{window.delayPaths=true;});
    await click('#applyRepairs');
    await page.waitForFunction(()=>typeof window.resumePaths==='function');
    await click('#kit .dismiss');
    await page.evaluate(()=>{window.delayPaths=false;window.resumePaths();});
    await open();
    assert.equal((await read()).games[0].paths[0],'C:\\Old\\Different.exe');
    const performanceResult=await page.evaluate(async()=>{
      window.large=160;
      discardLibrary();
      const games=Array.from({length:large},(_,i)=>({
        name:'Old '+i,paths:['C:\\Old\\'+i+'\\Game.exe'],selected:['1:9'],flex:[]
      }));
      if(!await commit({...config,games},0))throw Error('Could not create the sample profiles');
      const start=performance.now();
      await $('checkPaths').onclick();
      const ms=performance.now()-start;
      const options=$('repairList').querySelectorAll('option').length;
      const height=$('repairList').scrollHeight;
      return {ms:Math.round(ms),layoutMs:Math.round(performance.now()-start),options,height};
    });
    assert.equal(performanceResult.options,160);
    assert.ok(performanceResult.height>0);
    console.log('160 × 160 matches',performanceResult);
    const first=el('#repairList>div').first();
    await first.locator('.repairPages button').last().click();
    assert.equal(await first.locator('option').count(),12);
    await first.locator('input').check();
    await first.locator('.repairPages button').last().click();
    assert.ok(!await first.locator('input').isChecked(),'Changing the selected path requires rechecking it');
    assert.equal(await first.locator('select').inputValue(),'D:\\New\\12\\Game.exe');
    await first.locator('.repairPages button').first().click();
    assert.equal(await first.locator('select').inputValue(),'D:\\New\\0\\Game.exe');
    await page.setViewportSize({width:480,height:545});
    assert.ok(await el('#repairList').evaluate(list=>list.scrollWidth<=list.clientWidth));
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
