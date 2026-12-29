'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');

async function run(){
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:750,height:570}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.addInitScript(()=>{
      const games=['A','B'].map(name=>({name,paths:['C:\\Test\\'+name+'.exe'],selected:['1:9'],flex:[]}));
      window.snapshot=JSON.stringify({automatic:true,fullscreen:false,selected:['1:9'],flex:[],games});
      localStorage.setItem('keyguard.config.v2',snapshot);
      window.mock={active:true,count:0,game:'A'};
      window.__TAURI__={core:{invoke:async(cmd,args)=>{
        switch(cmd){
          case 'version':return '0.7.0';
          case 'scan':return {checked:1,unknown:0,busy:[]};
          case 'startup':return 'off';
          case 'status':return mock;
          case 'pause_until_exit':
            if(window.fail)throw window.fail;
            return Object.assign(mock,{game:null,suspended:[args.name],suspended_game:args.name,until_exit:[args.name]});
          case 'suspend_game':
            window.resumed=args;
            return Object.assign(mock,{game:args.name,suspended:[],until_exit:[],suspended_game:null});
        }
      }}};
    });
    const el=id=>page.locator('#'+id);
    const scope=async()=>{
      await el('studio').click();
      await page.locator('[data-pane=scopePane]').click();
    };
    await page.goto(pathToFileURL('ui/index.html').href);
    await scope();
    for(const [code,reason] of [['gameNotRunning','先启动'],['processUnavailable','无法检查']]){
      await page.evaluate(code=>{window.fail=code;},code);
      await el('pauseUntilExit').click();
      assert.ok((await el('kitMsg').textContent()).includes(reason));
      assert.ok(await el('pauseUntilExit').isEnabled());
    }
    await page.evaluate(()=>{window.fail=null;});
    await el('pauseUntilExit').click();
    assert.ok(await el('pauseUntilExit').isHidden());
    assert.match(await el('summary').textContent(),/暂停至游戏退出 · A/);
    assert.match(await el('toggleGamePause').textContent(),/恢复/);
    await page.evaluate(()=>Object.assign(mock,{game:'B',suspended_game:null}));
    await page.waitForFunction(()=>document.querySelector('#summary').textContent.includes('B'));
    assert.ok(await el('pauseUntilExit').isHidden());
    await page.evaluate(()=>{mock.until_exit=[];mock.suspended=[];});
    await el('pauseUntilExit').waitFor({state:'visible'});
    assert.doesNotMatch(await el('profile').textContent(),/⏳/);
    await el('pauseUntilExit').click();
    await el('toggleGamePause').click();
    assert.deepEqual(await page.evaluate(()=>window.resumed),{name:'A',paused:false});
    assert.ok(await page.evaluate(()=>localStorage.getItem('keyguard.config.v2')===snapshot));
    for(const [lang,label] of [['en',/until game exit/],['ja',/ゲーム終了/],['zh-TW',/暫停至遊戲退出/]]){
      await page.evaluate(lang=>localStorage.setItem('keyguard.language',lang),lang);
      await page.reload();
      await scope();
      assert.match(await el('pauseUntilExit').textContent(),label);
      assert.ok(await el('scopePane').evaluate(n=>n.scrollWidth<=n.clientWidth));
    }
    assert.deepEqual(errors,[]);
    console.log('Pause until game exit: unavailable processes, switching, expiration, manual resume and four locales passed');
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
