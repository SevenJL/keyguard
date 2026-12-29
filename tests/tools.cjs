'use strict';
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');

async function run(){
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const p=await browser.newPage({viewport:{width:990,height:780},colorScheme:'light'});
    p.setDefaultTimeout(4000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    let requests=0;
    await p.route('https://api.github.com/**',async route=>{
      requests++;
      if(requests===1)return route.fulfill({status:403,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'X-RateLimit-Remaining','X-RateLimit-Remaining':'0'},body:'{}'});
      await route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},json:{tag_name:'v0.10.0'}});
    });
    await p.addInitScript(()=>{
      const tab={mods:1,key:9}, win={mods:8,key:71}, a={mods:2,key:65},b={mods:2,key:66};
      const s=window.mock={active:false,count:0,paused:0,scans:0,run:false};
      window.__TAURI__={core:{invoke:async(cmd,args)=>{
        switch(cmd) {
          case 'validate_config':return;
          case 'tray_start':return false;
          case 'scan': {
            const scans=[
              {busy:[tab,win,a],uncertain:[]},
              {busy:[tab,b],uncertain:[a]},
              {busy:[a,b],uncertain:[]}
            ];
            const data=scans[s.scans++];
            if(!data)throw Error('No data');
            return {...data,checked:1601,unknown:data.uncertain.length};
          }
          case 'status': return s;
          case 'protect': s.active=true; s.config=args.config;return s;
          case 'pause': s.paused=args.seconds;return s;
          case 'stop': s.active=false;s.paused=0;return s;
          case 'capture': return tab;
          case 'test_rule':
            if(window.delayRule)return new Promise((resolve,reject)=>{
              window.finishRule=fail=>fail?reject(Error('expired')):resolve({main:args.chord});
            });
            return args.selected.find(c=>c.key===args.chord.key && c.mods===args.chord.mods);
          case 'statistics': return [[tab,2],[win,3]];
          case 'startup': if(args)s.run=args.enabled;return s.run;
          case 'export_config': s.backup=args.data;return true;
          case 'version':return '0.4.1';
          case 'language':s.en=args.english;return;
          case 'open_release':s.opened=true;return;
          default:throw Error(cmd);
        }
      }}};
    });
    const el=s=>p.locator(s), click=s=>el(s).click(), text=s=>el(s).innerText();
    const wait=(s,v)=>p.waitForFunction(([id,value])=>document.querySelector(id).textContent.includes(value),[s,v]);
    const shot=async name=>{
      if(process.env.KEYGUARD_SHOTS) await p.screenshot({path:'target/qa/'+name+'.png'});
    };
    await p.goto(pathToFileURL('ui/index.html').href);
    await wait('#foundCount','3');
    assert.equal(requests,0);
    await click('[data-tab=found]');
    assert.ok(await el('#diff option[value=gone]').isDisabled());
    await click('#rescan');
    await el('#diff').selectOption('new');
    assert.equal(await el('.row').count(),1);
    assert.ok(await el('[aria-label="Ctrl + B"]').isVisible());
    await el('#diff').selectOption('gone');
    assert.equal(await el('.row').count(),1);
    assert.ok(await el('[aria-label="Win + G"]').isVisible());
    await click('#noWin');
    assert.equal(await el('.row').count(),0);
    await click('#noWin');
    await el('#diff').selectOption('current');
    await click('#onlyChosen');
    assert.equal(await el('.row').count(),1);
    await click('#onlyChosen');
    await click('#unlabeled');
    assert.equal(await el('.row').count(),1);
    await click('#unlabeled');
    await click('#rescan');
    await el('#diff').selectOption('new');
    assert.equal(await el('.row').count(),0); // previously uncertain
    await el('#diff').selectOption('same');
    assert.ok(await el('[aria-label="Ctrl + B"]').isVisible());
    await click('#rescan');
    assert.equal(await text('#foundCount'),'2'); // failed scan retained
    await click('[data-tab=common]');
    await click('#fullMode');
    await click('#powerBtn');
    await wait('#state','等待全屏');
    assert.equal(await p.evaluate(()=>mock.config.fullscreen),true);
    await p.evaluate(()=>{mock.game='fullscreen';});
    await wait('#state','保护中');
    await click('#pauseBtn');
    await click('[data-sec="30"]');
    await wait('#state','30s');
    await click('#settings');
    assert.ok(await el('#import').isDisabled());
    await click('#options .dismiss');
    await click('#pauseBtn');
    await wait('#state','保护中');
    await click('#report');
    await wait('#totals','5');
    assert.equal(await el('#chart progress').count(),2);
    await click('#statistics .dismiss');
    await click('#powerBtn');
    await click('#testPanel');
    await click('#record');
    await wait('#recordNote','录入完成');
    await click('#tryRule');
    await wait('#testResult','预计拦截');
    await el('#key').selectOption('81');
    await click('#tryRule');
    await wait('#testResult','预计放行');
    await click('#custom .quiet.dismiss');
    await click('#settings');
    await click('#autorun');
    assert.equal(await p.evaluate(()=>mock.run),true);
    await click('#autorun');
    await click('#export');
    const backup=JSON.parse(await p.evaluate(()=>mock.backup));
    assert.equal(backup.config.fullscreen,true);
    assert.deepEqual(Object.keys(backup),['format','config']);
    const upload=async data=>el('#file').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    await upload({...backup,config:{...backup.config,selected:['6:122']}});
    await wait('#optionsMsg','备份无效');
    assert.ok(await el('#applyImport').isHidden());
    const game={name:'Example',paths:['C:\\Games\\Game.exe'],selected:['1:9']};
    for (const patch of [
      {automatic:true}, {selected:['1:9','1:9']}, {games:[{...game,paths:['relative.exe']}]},
      {games:[game,{...game,name:'Second',paths:['c:/games/game.exe']}]}
    ]) {
      await upload({...backup,config:{...backup.config,...patch}});
      await wait('#optionsMsg','备份无效');
      assert.ok(await el('#applyImport').isHidden());
    }
    backup.config.selected=['0:20'];
    await upload(backup);
    await wait('#importSummary','替换');
    assert.equal(await text('#chosenCount'),'4');
    await click('#applyImport');
    assert.equal(await text('#chosenCount'),'1');
    await click('#settings');
    await click('#checkUpdate');
    await wait('#updateState','限流');
    assert.ok(await el('#releasePage').isVisible());
    await click('#checkUpdate');
    await wait('#updateState','0.10.0');
    assert.equal(requests,2);
    await click('#releasePage');
    assert.ok(await p.evaluate(()=>mock.opened));
    await p.emulateMedia({colorScheme:'dark'});
    await p.waitForFunction(()=>document.documentElement.classList.contains('dark'));
    await el('#theme').selectOption('light');
    assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('dark')),false);
    await el('#theme').selectOption('dark');
    await shot('options');
    await el('#language').selectOption('en');
    await wait('#state','Off');
    assert.equal(await text('#chosenCount'),'1');
    assert.equal(await text('#fullMode'),'Fullscreen');
    assert.equal(await el('html').getAttribute('class'),'dark');
    assert.equal(await p.evaluate(()=>mock.en),true);
    assert.equal(await p.evaluate(()=>newer('0.2.9','0.3.0')),false);
    await click('#rescan');
    await shot('compare-en');
    await p.setViewportSize({width:740,height:545});
    assert.equal(await p.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
    await shot('small');
    await click('#testPanel');
    await click('#tryRule');
    await wait('#testResult','Would pass');
    await shot('tester');
    // The same manual chord in a reopened dialog belongs to a new request,
    // even if the current game or selected key eventually changes back.
    await p.evaluate(()=>{
      localStorage.setItem('keyguard.config.v2',JSON.stringify({
        automatic:true,fullscreen:false,selected:[],flex:[],games:[
          {name:'A',selected:['1:115'],paths:['C:\\Games\\A.exe'],flex:[]},
          {name:'B',selected:['0:20'],paths:['C:\\Games\\B.exe'],flex:[]}
        ]
      }));
    });
    await p.reload();
    for(const [target,fail] of [['1',false],['0',true]]){
      await el('#profile').selectOption('0');
      await click('#testPanel');
      await p.evaluate(()=>{window.delayRule=true;window.pendingRule=$('tryRule').onclick();});
      await click('#custom .quiet.dismiss');
      await el('#profile').selectOption(target);
      await click('#testPanel');
      await p.evaluate(async fail=>{
        window.finishRule(fail);
        await window.pendingRule;
      },fail);
      assert.equal(await text('#testResult'),'');
      await click('#custom .quiet.dismiss');
    }
    await click('#testPanel');
    for(const change of ['editor','revision']){
      await p.evaluate(async change=>{
        const result=$('tryRule').onclick();
        if(change==='editor')changeEditor(1);
        else revision++;
        window.finishRule(false);
        await result;
      },change);
      assert.equal(await text('#testResult'),'');
    }
    assert.deepEqual(errors,[]);
    console.log('Tools UI passed: scan diffs, filters, full screen, pause, counts, capture, testing, backup validation, settings, language and theme.');
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
