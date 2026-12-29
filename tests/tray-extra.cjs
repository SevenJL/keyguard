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
    page.setDefaultTimeout(5000);
    await page.addInitScript(()=>{
      const games=['A & <demo>','B'].map((name,id)=>({name,paths:['C:\\Games\\'+id+'.exe'],selected:['1:9'],flex:[]}));
      const config={automatic:true,fullscreen:false,selected:['1:9'],flex:[],games};
      localStorage.setItem('keyguard.config.v2',JSON.stringify(config));
      window.snapshot=JSON.stringify(config);
      window.mock={active:true,count:0,game:games[0].name};
      window.__TAURI__={core:{invoke:async(cmd,a)=>{
        switch(cmd){
          case 'version':return '0.6.0';
          case 'scan':return {checked:1,unknown:0,busy:[]};
          case 'startup':return 'off';
          case 'diagnose':return {path:games[0].paths[0],full:true};
          case 'status':return window.mock;
          case 'game_tips':window.tipsEnabled=a.enabled;return;
          case 'suspend_game':
            if(window.fail)throw 'inactive';
            window.mock={active:true,count:0,game:a.paused?null:a.name,
              suspended_game:a.paused?a.name:null,suspended:a.paused?[a.name]:[]};
            return window.mock;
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
    assert.equal(await el('gameTips').isChecked(),false);
    assert.equal(await page.evaluate(()=>tipsEnabled),false);
    await el('gameTips').check();
    assert.equal(await page.evaluate(()=>tipsEnabled),true);
    await el('toggleGamePause').click();
    assert.equal(await el('state').textContent(),'已暂停');
    assert.match(await el('summary').textContent(),/A & <demo>/);
    assert.equal(await page.locator('#sessionGame demo').count(),0);
    assert.match(await el('toggleGamePause').textContent(),/恢复/);
    assert.match(await el('profile').textContent(),/⏳ A/);
    assert.ok(await page.evaluate(()=>localStorage.getItem('keyguard.config.v2')===snapshot));
    // Switching games must not suspend the other profile. A tray edit arrives
    // through status polling without bringing the main window to the foreground.
    await page.evaluate(()=>Object.assign(mock,{game:'B',suspended_game:null}));
    await page.waitForFunction(()=>document.querySelector('#summary').textContent.includes('B'));
    assert.equal(await el('state').textContent(),'保护中');
    await page.locator('[data-pane=health]').click();
    await el('inspect').click();
    assert.match(await el('why').textContent(),/本轮暂停/);
    assert.ok(await el('resumeInspected').isVisible());
    // A retained pause is only actionable while the profile has active rules.
    for(const [patch,reason] of [[{disabled:true},'配置未启用'],[{selected:[]},'没有选择规则']]){
      await page.evaluate(patch=>{
        window.originalProfile=config.games[0];
        config.games[0]={...originalProfile,...patch};
      },patch);
      await el('inspect').click();
      assert.ok((await el('why').textContent()).includes(reason));
      assert.ok(await el('resumeInspected').isHidden());
      await page.evaluate(()=>{config.games[0]=originalProfile;});
    }
    await el('inspect').click();
    assert.ok(await el('resumeInspected').isVisible());
    await page.evaluate(()=>{mock.suspended=[];});
    await page.waitForFunction(()=>!document.querySelector('#profile').textContent.includes('⏳'));
    assert.doesNotMatch(await el('why').textContent(),/本轮暂停/);
    assert.ok(await el('resumeInspected').isHidden());
    await page.locator('[data-pane=scopePane]').click();
    await el('toggleGamePause').click();
    await el('toggleGamePause').click();
    assert.equal(await el('state').textContent(),'保护中');
    await page.evaluate(()=>{window.fail=true;});
    await el('toggleGamePause').click();
    assert.ok(await el('kitMsg').textContent());
    assert.ok(await el('toggleGamePause').isEnabled());
    await page.evaluate(()=>{mock.active=false;});
    await el('sessionGame').waitFor({state:'hidden'});
    for(const [lang,match] of [['zh-TW',/本輪暫停/],['ja',/一時停止/],['en',/Pause/]]){
      await page.evaluate(value=>localStorage.setItem('keyguard.language',value),lang);
      await page.reload();
      await scope();
      assert.ok(await el('gameTips').isChecked());
      assert.equal(await page.evaluate(()=>tipsEnabled),true);
      assert.match(await el('toggleGamePause').textContent(),match);
      assert.ok(await el('scopePane').evaluate(node=>node.scrollWidth<=node.clientWidth));
    }
    await el('gameTips').uncheck();
    assert.equal(await page.evaluate(()=>tipsEnabled),false);
    assert.deepEqual(errors,[]);
    console.log('Game tips and temporary profile pauses passed');
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
