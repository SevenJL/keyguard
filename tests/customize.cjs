'use strict';
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');

async function run(){
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:740,height:545},colorScheme:'dark'});
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      const original={automatic:true,fullscreen:false,selected:['1:115'],flex:[],games:[
        {name:'A',paths:['C:\\a.exe'],source_id:'steam:12',selected:['1:9','1:115'],flex:['1:9'],
          double:['1:9'],hold:['1:115'],double_ms:450,hold_ms:1200,whitelist:['5:9']},
        {name:'B',paths:['D:\\b.exe'],disabled:true,source_id:'steam:13',selected:['1:9','0:20'],
          flex:[],hold:['1:9','0:20'],double_ms:320,hold_ms:950}
      ]};
      if(!localStorage.getItem('keyguard.config.v2'))localStorage.setItem('keyguard.config.v2',JSON.stringify(original));
      window.__TAURI__={core:{invoke:async cmd=>{
        switch(cmd){
          case 'version':return '0.7.0';
          case 'status':return {active:false,count:0};
          case 'startup':return 'off';
          case 'scan':return {checked:0,unknown:0,busy:[]};
          case 'validate_config':if(window.rejectCopy)throw 'invalidRule';return;
        }
      }}};
    });
    const el=id=>page.locator('#'+id);
    const click=id=>el(id).click();
    const select=(id,n)=>el(id).selectOption(String(n));
    const field=key=>page.locator('#copyFields input[value="'+key+'"]');
    const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('keyguard.config.v2')));
    const kit=async()=>{
      await click('studio');
      await click('profileCompare summary');
      await select('profileFrom',1);
      await select('profileTo',2);
    };
    const width=async id=>assert.ok(await el(id).evaluate(e=>e.scrollWidth<=e.clientWidth+1),id);
    await page.goto(pathToFileURL('ui/index.html').href);
    await kit();
    const initial=await read(),base=await page.evaluate(()=>structuredClone(config));
    assert.ok(await el('previewFields').isDisabled());
    await field('whitelist').check();
    await click('previewFields');
    assert.match(await el('fieldDiff').innerText(),/冲突/);
    assert.ok(await el('applyFields').isHidden());
    await field('flex').check();
    await field('modes').check();
    await field('double_ms').check();
    await click('previewFields');
    assert.match(await el('fieldDiff').innerText(),/320 → 450/);
    assert.deepEqual(await read(),initial);
    await page.evaluate(()=>{config=structuredClone(config);});
    await click('applyFields');
    assert.match(await el('fieldDiff').innerText(),/重新预览/);
    assert.deepEqual(await read(),initial);
    await click('previewFields');
    await page.evaluate(()=>{window.rejectCopy=true;});
    await click('applyFields');
    assert.match(await el('fieldDiff').innerText(),/按键无效/);
    assert.deepEqual(await read(),initial);
    await page.evaluate(()=>{window.rejectCopy=false;});
    await click('applyFields');
    await el('kit').waitFor({state:'hidden'});
    const partial=await read();
    assert.deepEqual(partial.games[0],base.games[0]);
    assert.deepEqual(partial.games[1],{...base.games[1],double_ms:450,hold:['0:20'],double:['1:9'],flex:['1:9'],whitelist:['5:9']});
    assert.deepEqual(await page.evaluate(()=>JSON.parse(loadSnapshots()[0].value)),base);
    await click('settings');await click('undo');await click('applyImport');
    assert.deepEqual(await read(),base);
    await kit();
    for(const key of ['selected','flex','modes','whitelist','double_ms','hold_ms'])await field(key).check();
    await click('previewFields');
    await select('profileTo',1);
    assert.ok(await el('applyFields').isHidden());
    assert.ok(await el('previewFields').isDisabled());
    await select('profileTo',2);
    await click('previewFields');await click('applyFields');
    const next=await read();
    assert.deepEqual(next.games[1],{...base.games[0],name:'B',paths:['D:\\b.exe'],disabled:true,source_id:'steam:13'});
    await kit();
    await select('profileTo',0);
    await field('hold_ms').check();
    await click('previewFields');await click('applyFields');
    assert.deepEqual(await read(),{...next,hold_ms:1200});
    await kit();
    await select('profileFrom',0);await select('profileTo',2);
    await field('selected').check();await field('double_ms').check();
    await click('previewFields');
    assert.match(await el('fieldDiff').innerText(),/− 白名单/);
    await click('applyFields');
    const changed=await read();
    const expected={...base.games[1],selected:['1:115'],hold:['1:115'],hold_ms:1200};
    delete expected.double_ms;
    assert.deepEqual(changed.games[1],expected);

    const rules=async()=>{
      await page.locator('[data-pane=rulesPane]').click();
      if(!await el('timing').evaluate(e=>e.open))await click('timingLabel');
      if(!await el('calibration').evaluate(e=>e.open))await click('calibration summary');
    };
    await click('studio');await rules();
    const pad=el('calibrationPad'),output=el('calibrationResult');
    const trial=async durations=>{
      await pad.focus();
      await page.evaluate(parts=>{
        let now=0;
        try{
          performance.now=()=>now;
          const pad=document.querySelector('#calibrationPad');
          const key=type=>pad.dispatchEvent(new KeyboardEvent(type,{code:'Space',bubbles:true}));
          key('keydown');
          parts.forEach((length,i)=>{now+=length;key(i%2?'keydown':'keyup');});
        }finally{delete performance.now;}
      },durations);
    };
    await trial([451,180,80]);
    // A delayed opening toggle must not erase the first result.
    await el('calibration').evaluate(e=>e.dispatchEvent(new Event('toggle')));
    assert.match(await output.innerText(),/未达到条件/);
    await trial([100,450,80]);
    assert.match(await output.innerText(),/已达到条件/);
    assert.match(await output.innerText(),/2\/5/);
    await click('resetCalibration');
    await trial([100,290,70]);
    assert.match(await el('useCalibration').innerText(),/340 ms/);
    await click('useCalibration');
    assert.equal(await el('doubleMs').inputValue(),'340');
    assert.deepEqual(await read(),changed);
    await select('calibrationMode','hold');
    await trial([350]);
    assert.ok(await el('useCalibration').isDisabled());
    await click('resetCalibration');
    await trial([1200]);
    assert.match(await output.innerText(),/已达到条件/);
    await click('useCalibration');
    assert.equal(await el('holdMs').inputValue(),'1150');
    assert.deepEqual(await read(),changed);
    await click('saveTiming');
    const saved=await read();
    assert.deepEqual(saved.games[0],{...changed.games[0],double_ms:340,hold_ms:1150});
    assert.deepEqual(saved.games[1],changed.games[1]);
    await rules();
    await select('calibrationMode','double');
    await pad.dblclick();
    await output.filter({hasText:'中位数'}).waitFor();
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    assert.equal(await output.innerText(),'');
    await trial([100,220,65]);
    await page.locator('[data-pane=profiles]').click();
    await rules();
    assert.equal(await output.innerText(),'');
    await trial([100,100,100]);
    await click('kit .dismiss');
    await click('studio');await rules();
    assert.equal(await output.innerText(),'');
    assert.deepEqual(await read(),saved);
    for(const [lang,caption] of [['zh-TW','手勢校準'],['ja','ジェスチャー調整'],['en','Gesture calibration']]){
      await page.evaluate(l=>localStorage.setItem('keyguard.language',l),lang);
      await page.reload();
      await kit();
      await field('hold_ms').check();await click('previewFields');
      await width('profileCompare');await width('kit');
      await rules();await trial([90,150,90]);
      assert.equal(await el('calibration summary').innerText(),caption);
      await width('calibration');await width('kit');
    }
    assert.deepEqual(errors,[]);
    console.log('Selective copy, conflict checks, undo, double-tap and hold calibration and four locales passed.');
  }finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
