'use strict';
// Isolated Edge profile. Fault injection never touches the real registry or game settings.
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');

async function run(){
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:740,height:545}});
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const main='keyguard.config.v2', undo='keyguard.undo', consent='keyguard.autoGames';
    const damaged='keyguard.damaged';
    const initial={automatic:true,fullscreen:false,selected:['1:9'],games:[
      {name:'A',paths:['\\\\bad.exe'],selected:['1:9']},
      {name:'B',paths:['D:\\B.exe'],selected:['1:115']},
      {name:'C',paths:['d:/B.exe'],selected:['1:115']},
      {name:'b',paths:['C:\\b.exe'],selected:['1:115']},
      null
    ]};
    const previous={automatic:false,fullscreen:false,selected:['0:20'],games:[]};
    await page.addInitScript(({main,undo,consent,initial,previous})=>{
      if(!localStorage.getItem(main)){
        localStorage.setItem(main,JSON.stringify(initial));
        localStorage.setItem(undo,JSON.stringify(previous));
        localStorage.setItem(consent,'old consent');
      }
      const state=window.mock={active:false,count:0,run:'current',starts:0};
      const write=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(state.fail===k) throw new DOMException('Full','QuotaExceededError');
        return write.call(this,k,v);
      };
      window.__TAURI__={core:{invoke:async (cmd,args)=>{
        switch(cmd){
          case 'validate_config':
            if(args.config.games.some(g=>g.paths.includes('\\\\bad.exe')))throw 'invalidPath';
            return;
          case 'status':return state;
          case 'export_config':state.exported=new TextEncoder().encode(args.data).length;return true;
          case 'scan':return {checked:1,unknown:0,busy:[]};
          case 'language':case 'pass_key':return;
          case 'version':return '0.4.1';
          case 'tray_start':return true;
          case 'startup':
            if((args && state.noWrite) || (!args && state.noRead))throw 'access denied';
            if(args)state.run=args.enabled?'current':'off';
            return state.run;
          case 'protect':
            if(state.rejectEdit) throw 'hookError';
            if(args.start)state.starts++;
            state.active=true;return state;
          case 'stop':state.active=false;return state;
          default:throw Error(cmd);
        }
      }}};
    },{main,undo,consent,initial,previous});
    const el=s=>page.locator(s),click=s=>el(s).click();
    const read=key=>page.evaluate(k=>localStorage.getItem(k),key);
    const set=changes=>page.evaluate(o=>Object.assign(mock,o),changes);
    const snapshot=()=>Promise.all([main,undo,consent,damaged].map(read));
    const text=(s,t)=>el(s).filter({hasText:t}).waitFor();
    await page.goto(pathToFileURL('ui/index.html').href);
    await text('#powerBtn','恢复配置');
    const before=await snapshot();
    await click('#powerBtn');
    assert.equal(await page.evaluate(()=>mock.starts),0);
    if(process.env.KEYGUARD_SHOTS)await page.screenshot({path:'target/qa/recovery.png'});
    assert.equal(await el('#rawConfig').inputValue(),JSON.stringify(initial));
    await click('#salvage');
    await text('#importDetail','未恢复的游戏');
    assert.match(await el('#importDetail').innerText(),/#1 A, #3 C, #4 b, #5/);
    assert.match(await el('#importDetail').innerText(),/D:\\B.exe/);
    await click('#cancelImport');
    assert.deepEqual(await snapshot(),before);
    await click('#salvage');
    await set({fail:main});await click('#applyImport');
    await text('#optionsMsg','保存失败');
    assert.deepEqual(await snapshot(),before);
    await set({fail:null});await click('#applyImport');
    await text('#powerBtn','开启保护');
    assert.deepEqual(JSON.parse(await read(main)).games.map(g=>g.name),['B']);
    assert.equal(await read(damaged),before[0]);
    assert.equal(await read(undo),before[1]);
    assert.equal(await read(consent),null);

    await page.reload();await text('#powerBtn','开启保护');
    await click('#settings');
    await set({noWrite:true});await click('#autorun');
    await text('#startupMessage','无法更改');
    assert.ok(await el('#autorun').isChecked() && await el('#autorun').isEnabled());
    await set({noRead:true});await click('#autorun');
    await text('#startupMessage','无法读取');
    assert.ok(await el('#autorun').evaluate(e=>e.indeterminate));
    await set({noRead:false,noWrite:false});await click('#retryStartup');
    assert.ok(await el('#autorun').isChecked() && await el('#autorun').isEnabled());
    await click('#autoGames');
    const stable=await snapshot();
    assert.ok(stable[2]);
    // An identical backup has no side effects, including startup authorization.
    await page.evaluate(()=>stageBackup(fullBackup(structuredClone(config))));
    await click('#applyImport');
    assert.deepEqual(await snapshot(),stable);
    await click('#settings');
    assert.ok(await el('#autoGames').isChecked());
    for(const key of [undo,main]){
      await click('#undo');await set({fail:key});await click('#applyImport');
      await text('#optionsMsg','保存失败');
      assert.deepEqual(await snapshot(),stable);
    }
    await set({fail:null});await click('#applyImport');
    assert.deepEqual(JSON.parse(await read(main)).selected,['0:20']);
    assert.equal(await read(consent),null);
    const restored=await snapshot();
    await click('#powerBtn');await set({rejectEdit:true});
    await click('input[aria-label="Alt + Tab"]');
    await text('#toast','无法开启保护');
    assert.deepEqual(await snapshot(),restored);
    assert.ok(!await el('input[aria-label="Alt + Tab"]').isChecked());
    await click('#powerBtn');
    assert.deepEqual(await snapshot(),restored);

    await page.evaluate(k=>localStorage.setItem(k,'{bad json'),main);
    await page.reload();await text('#powerBtn','恢复配置');await click('#powerBtn');
    await click('#salvage');await text('#optionsMsg','无法自动修复');
    await click('#resetConfig');await click('#applyImport');
    assert.equal(await read(damaged),'{bad json');
    assert.equal(JSON.parse(await read(main)).selected.length,4);
    assert.equal(await page.evaluate(()=>mock.starts),0);
    await page.evaluate(k=>localStorage.setItem(k,'{malformed'),main);
    await page.reload();await text('#powerBtn','恢复配置');await click('#powerBtn');
    const upload=data=>el('#file').setInputFiles({name:'restore.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await upload({format:'keyguard-rules-1',selected:['1:9']});
    await text('#optionsMsg','备份无效');
    await upload({format:'keyguard-2',config:previous});
    await click('#applyImport');
    assert.deepEqual(JSON.parse(await read(main)).selected,['0:20']);
    assert.equal(await read(damaged),'{malformed');
    assert.equal(await page.evaluate(()=>mock.starts),0);

    // Legacy source collisions are recoverable without dropping a game.
    const legacy={...previous,games:[
      {name:'Old',selected:['0:20'],paths:['C:\\Old.exe'],source_id:'steam:22'},
      {name:'Alt',selected:['1:9'],paths:['D:\\Alt.exe'],source_id:'steam:22'}
    ]};
    await page.evaluate(({main,legacy})=>localStorage.setItem(main,JSON.stringify(legacy)),{main,legacy});
    await page.reload();await text('#powerBtn','恢复配置');await click('#powerBtn');
    await text('#optionsMsg','同一来源 ID');
    await click('#salvage');
    await el('#importDetail select').selectOption('1');
    await click('#sourceResolution');
    await text('#importDetail','D:\\Alt.exe');
    assert.deepEqual(JSON.parse(await read(main)),legacy);
    await click('#applyImport');
    assert.deepEqual(JSON.parse(await read(damaged)),legacy);
    const recovered=JSON.parse(await read(main));
    assert.deepEqual(recovered.games.map(g=>g.source_id),[undefined,'steam:22']);
    assert.deepEqual(recovered.games.map(g=>g.selected),legacy.games.map(g=>g.selected));

    // Omitted default fields push the canonical UTF-8 export over 1 MiB.
    const limit=1024*1024;
    const large={format:'keyguard-2',config:{...previous,games:Array.from({length:36},(_,i)=>({
      name:'Game '+i,selected:['1:9'],paths:['C:\\'+'资料\\'.repeat(3600)+i+'.exe']
    }))}};
    const left=limit-1-Buffer.byteLength(JSON.stringify(large));
    large.config.games[0].paths[0]=large.config.games[0].paths[0].replace('0.exe','x\\'.repeat(Math.floor(left/3))+'x'.repeat(left%3)+'0.exe');
    assert.equal(Buffer.byteLength(JSON.stringify(large)),limit-1);
    await click('#settings');
    await upload(large);
    await text('#optionsMsg','1 MiB');
    assert.ok(await el('#applyImport').isHidden());
    await el('#restoreScope').selectOption('1');
    await el('#applyImport').waitFor();
    assert.equal(await page.evaluate(()=>staged.c.games.at(-1).name),'Game 1');
    await el('#restoreScope').selectOption('all');
    assert.ok(await el('#applyImport').isHidden());
    await click('#cancelImport');
    // Source resolution precedes the size gate. It cannot bypass it, yet a
    // single game can still be extracted from a large normalized backup.
    const colliding=structuredClone(large);
    colliding.config.games[0].paths[0]=colliding.config.games[0].paths[0].replace('资料\\'.repeat(12),'');
    for(const g of colliding.config.games.slice(0,2))g.source_id='steam:666';
    await upload(colliding);
    await el('#importDetail select').selectOption('1');
    await click('#sourceResolution');
    await text('#optionsMsg','1 MiB');
    assert.ok(await el('#applyImport').isHidden());
    await el('#restoreScope').selectOption('1');
    await el('#applyImport').waitFor();
    assert.equal(await page.evaluate(()=>staged.c.games.at(-1).source_id),'steam:666');
    await click('#cancelImport');
    await upload({...large,padding:'xx'});
    await text('#optionsMsg','文件超过 1 MiB');
    assert.ok(await el('#restoreLabel').isHidden());
    assert.ok(await el('#applyImport').isHidden());
    assert.deepEqual(JSON.parse(await read(main)),recovered);
    await page.evaluate(({main,large})=>localStorage.setItem(main,JSON.stringify(large.config)),{main,large});
    await page.reload();await text('#powerBtn','开启保护');
    await click('#settings');await click('#export');
    await text('#optionsMsg','1 MiB');
    assert.equal(await page.evaluate(()=>mock.exported),undefined);
    await click('#options .dismiss');
    assert.deepEqual(await page.evaluate(async()=>{
      const small=structuredClone(config);
      small.games[0].name='A';
      const shrink=await commit(small,0);
      const stillLarge=fullBackupSize(encodeProfile(config))>backupLimit;
      const big=structuredClone(config);
      big.games[0].name='Larger';
      const grow=await commit(big,0);
      return [shrink,stillLarge,grow,config.games[0].name];
    }),[true,true,false,'A']);
    assert.equal(await page.evaluate(()=>commit({...config,games:config.games.slice(1)},0)),true);
    await click('#settings');await click('#export');
    await text('#optionsMsg','配置已导出');
    assert.ok(await page.evaluate(()=>mock.exported<=backupLimit));
    assert.deepEqual(errors,[]);
    console.log('Recovery passed: isolation, original copy, undo, quota, startup retry and live edit rollback.');
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
