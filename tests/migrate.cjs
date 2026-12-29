'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');

async function run(){
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:480,height:640}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(7000);
    await page.addInitScript(()=>{
      const game=(name,path,id)=>({name,paths:[path],selected:['1:9'],flex:[],...(id?{source_id:id}:{})});
      const games=[
        {...game('Moved','C:\\Old\\One\\Client.exe','steam:1'),disabled:true,double_ms:305,hold:['1:9']},
        game('Renamed','C:\\OLD\\Two\\Play.exe','steam:2'),
        game('Wrong source','C:\\old\\Three.exe','gog:3'),
        game('Not found','C:\\Old\\Four.exe'),
        game('Neighbor','C:\\OldGames\\Outside.exe'),
        game('Existing','D:\\New\\Five.exe'),
        game('Duplicate','C:\\Old\\Five.exe'),
        game('Skipped','C:\\Old\\Six.exe'),
        game('Ambiguous','C:\\Old\\Seven.exe','epic:7'),
        game('Unchecked','C:\\Old\\Other.exe'),
        game('Owned by Two','C:\\Old\\Alien.exe'),
        game('Offline','C:\\Old\\Offline.exe','gog:10'),
        game('Manual mismatch','C:\\Old\\Client.exe'),
        game('Claimed elsewhere','C:\\Old\\App.exe'),
        game('Owner','F:\\Other\\Launcher.exe'),
        {...game('Mixed profile'),paths:['C:\\Old\\Mixed.exe','F:\\Other\\Second.exe']},
        game('Same manual source','C:\\Old\\Valid.exe'),
        game('Ambiguous target','C:\\Old\\Many.exe')
      ];
      const data={automatic:false,fullscreen:true,selected:['1:9'],no_replay:true,games};
      localStorage.setItem('keyguard.config.v2',JSON.stringify(data));
      const setItem=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(window.noBackup&&k==='keyguard.undo')throw Error('No space');
        return setItem.call(this,k,v);
      };
      window.calls=[];
      window.__TAURI__={core:{invoke:async(cmd,a)=>{
        calls.push(cmd);
        switch(cmd){
          case 'version':return '0.7.0';
          case 'status':return {active:!!window.protecting,count:0};
          case 'startup':return 'off';
          case 'scan':return {checked:2,busy:[]};
          case 'pick_migration_folder':return window.pick;
          case 'discover_games':
            if(window.slow)await new Promise(resolve=>{window.finish=resolve;});
            return {checked:50,games:[
              {source_id:window.swap?'steam:99':'steam:1',paths:['D:\\New\\One\\Client.exe']},
              {source_id:'steam:2',paths:['D:\\New\\New Two\\Play.exe','D:\\New\\Alien.exe','D:\\Newer\\Play.exe']},
              {source_id:'gog:42',paths:['D:\\New\\Three.exe']},
              {source_id:'epic:7',paths:['D:\\New\\A\\Seven.exe','D:\\New\\B\\Seven.exe']},
              {source_id:'steam:100',paths:['c:\\OLD\\client.exe']},
              {source_id:'steam:101',paths:['D:\\New\\Client.exe']},
              {source_id:'steam:102',paths:['F:\\Other\\Launcher.exe','D:\\New\\App.exe']},
              {source_id:'steam:103',paths:['C:\\Old\\Mixed.exe']},
              {source_id:'steam:104',paths:['F:\\Other\\Second.exe']},
              {source_id:'steam:105',paths:window.loseId?['D:\\New\\Valid.exe']:['C:\\Old\\Valid.exe','D:\\New\\Valid.exe']},
              {source_id:'steam:106',paths:['D:\\New\\Many.exe']},
              {source_id:'steam:107',paths:['d:\\new\\many.exe']}
            ]};
          case 'check_game_paths':
            return a.paths.map(p=>p.endsWith('Six.exe')?'skipped':p.endsWith('Four.exe')||
              p.endsWith('\\Two\\Play.exe')||p.endsWith('\\Seven.exe')||p===window.gone?'missing':'available');
        }
      }}};
    });
    const el=id=>page.locator('#'+id),click=id=>el(id).click();
    const rows=page.locator('#moveRows input');
    const read=()=>page.evaluate(()=>JSON.parse(encodeProfile(config)));
    const open=async()=>{
      await click('studio');
      await page.locator('[data-pane=discover]').click();
      await page.locator('#moveLibrary summary').click();
      // The native details toggle event populates this datalist asynchronously.
      await page.locator('#moveFolders option').first().waitFor({state:'attached'});
    };
    const preview=async()=>{await click('movePreview');await rows.first().waitFor();};
    const pick=async path=>{await page.evaluate(p=>{window.pick=p;},path);await click('moveNewPick');};
    await page.goto(pathToFileURL('ui/index.html').href);
    await open();
    const original=await read();
    assert.equal(await page.locator('#moveFolders option[value="C:\\\\Old"]').count(),1);
    await el('moveOld').fill('C:\\..\\Old');
    await pick('D:\\New');
    await click('movePreview');
    assert.match(await el('moveStatus').innerText(),/不同的本地目录/);
    await el('moveOld').fill('c:/old/');
    await preview();
    assert.equal(await rows.count(),15);
    assert.match(await el('moveStatus').innerText(),/5 \/ 15/);
    const items=await page.locator('#moveRows label').allTextContents();
    assert.match(items[0],/相对路径.*steam:1/);
    assert.match(items[1],/相同来源 ID.*steam:2[\s\S]*New Two/);
    assert.match(items[2],/来源冲突.*gog:3.*gog:42/);
    assert.match(items[3],/缺失/);
    assert.match(items[4],/路径冲突/);
    assert.match(items[5],/无法核对/);
    assert.match(items[6],/多个候选/);
    assert.match(items[8],/来源冲突/);
    assert.match(items[9],/相对路径.*来源未验证.*gog:10/);
    assert.match(items[10],/来源冲突.*steam:100.*steam:101/);
    assert.match(items[11],/来源冲突.*steam:102/);
    assert.match(items[12],/多个来源.*steam:103.*steam:104/);
    assert.match(items[13],/相对路径.*steam:105/);
    assert.match(items[14],/多个来源.*steam:106.*steam:107/);
    for(const index of [10,11,12,14])assert.ok(await rows.nth(index).isDisabled());
    assert.ok(await el('moveApply').isDisabled());
    await click('moveSelect');
    assert.equal(await page.locator('#moveRows input:checked').count(),5);
    await rows.nth(7).uncheck();
    await pick(null);
    assert.ok(await rows.first().isChecked());
    assert.deepEqual(await read(),original);
    await page.evaluate(()=>{window.protecting=true;sync({active:true,count:0});renderStatus();});
    await click('moveApply');
    assert.match(await el('moveStatus').innerText(),/先解除保护/);
    assert.deepEqual(await read(),original);
    await page.evaluate(()=>{window.protecting=false;sync({active:false,count:0});renderStatus();});
    await page.evaluate(()=>{window.swap=true;});
    await click('moveApply');
    assert.match(await el('moveStatus').innerText(),/重新预览/);
    assert.deepEqual(await read(),original);
    await page.evaluate(()=>{window.swap=false;});
    await preview();
    await rows.nth(1).check();
    await page.evaluate(()=>{window.gone='D:\\New\\New Two\\Play.exe';});
    await click('moveApply');
    assert.match(await el('moveStatus').innerText(),/重新预览/);
    assert.deepEqual(await read(),original);
    await page.evaluate(()=>{window.gone=null;});
    await preview();
    await rows.nth(13).check();
    await page.evaluate(()=>{window.loseId=true;});
    await click('moveApply');
    assert.match(await el('moveStatus').innerText(),/重新预览/);
    assert.deepEqual(await read(),original);
    await page.evaluate(()=>{window.loseId=false;window.noBackup=true;});
    await preview();
    await rows.first().check();
    await click('moveApply');
    assert.deepEqual(await read(),original,'Failure to write the mandatory undo record must abort the change');
    assert.ok(await el('moveUndo').isHidden());
    await page.evaluate(()=>{window.noBackup=false;});
    await preview();
    await rows.first().check();
    await rows.nth(1).check();
    await rows.nth(9).check();
    await rows.nth(13).check();
    await click('moveApply');
    await el('moveUndo').waitFor();
    const changed=structuredClone(original);
    changed.games[0].paths[0]='D:\\New\\One\\Client.exe';
    changed.games[1].paths[0]='D:\\New\\New Two\\Play.exe';
    changed.games[11].paths[0]='D:\\New\\Offline.exe';
    changed.games[16].paths[0]='D:\\New\\Valid.exe';
    assert.equal((await read()).games[16].source_id,undefined,'An inferred ID must never be written to the profile');
    assert.deepEqual(await read(),changed);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem(undoKey))),original);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(loadSnapshots()[0].value)),original);
    await page.locator('#kit .dismiss').click();
    await open();
    await page.evaluate(()=>{window.protecting=true;sync({active:true,count:0});renderStatus();});
    await click('moveUndo');
    assert.match(await el('moveStatus').innerText(),/先解除保护/);
    assert.deepEqual(await read(),changed);
    await page.evaluate(()=>{window.protecting=false;sync({active:false,count:0});renderStatus();});
    await click('moveUndo');
    assert.deepEqual(await read(),original);
    assert.ok(await el('moveUndo').isHidden());
    assert.ok(await page.evaluate(()=>!calls.some(cmd=>['add_library_root','remove_library_root','protect'].includes(cmd))));
    await el('moveOld').fill('C:\\Old');
    await pick('D:\\New');
    await preview();
    await rows.first().check();
    await page.locator('[data-pane=scopePane]').click();
    await el('requireFull').check();
    await page.locator('[data-pane=discover]').click();
    await click('moveApply');
    assert.match(await el('moveStatus').innerText(),/重新预览/);
    assert.deepEqual(await read(),{...original,games_full:true});
    await page.evaluate(()=>{window.slow=true;});
    await click('movePreview');
    await click('moveCancel');
    await page.evaluate(()=>finish());
    assert.equal(await rows.count(),0);
    for(const [language,pattern] of [['en',/Move game paths/],['zh-TW',/批次遷移/],['ja',/一括移行/]]){
      await page.evaluate(l=>localStorage.setItem('keyguard.language',l),language);
      await page.reload();
      await open();
      assert.match(await page.locator('#moveLibrary summary').innerText(),pattern);
      await el('moveOld').fill('C:\\Old');
      await pick('D:\\New');
      await preview();
      assert.ok(await el('moveLibrary').evaluate(n=>n.scrollWidth<=n.clientWidth));
    }
    assert.deepEqual(errors,[]);
    console.log('Library migration passed: boundaries, IDs, conflicts, stale files, backup, undo, cancellation and four locales.');
  }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
