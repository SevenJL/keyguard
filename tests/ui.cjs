'use strict';
// Run from the repository root with playwright-core and Edge. No system keys sent.
const {chromium} = require('playwright-core');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');

async function run() {
  const browser = await chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage({viewport:{width:940,height:750}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      localStorage.setItem('keyguard.selection.v1', JSON.stringify(['0:91','1:9','1:115']));
      const apps = ['C:\\Games\\Arena\\Game.exe','D:\\Games\\Solo\\Game.exe'];
      window.session = {active:false,game:null,count:0};
      window.__TAURI__ = {core:{invoke:async (cmd,args) => {
        switch(cmd) {
          case 'validate_config':return;
          case 'tray_start':return false;
          case 'scan': return {checked:1601,unknown:0,busy:[{mods:3,key:81}]};
          case 'running_apps': return apps;
          case 'browse_exe': return 'C:\\Games\\Arena\\Client.exe';
          case 'protect':
            if (args.start) session.active = true;
            session.config = args.config;
            return session;
          case 'stop': session.active = false; session.game = null; return session;
          case 'status': return session;
          default: throw new Error('Unknown command '+cmd);
        }
      }}};
    });
    await page.goto(pathToFileURL('ui/index.html').href);
    const el = selector => page.locator(selector);
    const click = selector => el(selector).click();
    const text = selector => el(selector).innerText();
    const wait = (selector,value) => page.waitForFunction(
      ([s,v]) => document.querySelector(s).textContent.includes(v), [selector,value]);
    const check = name => el('input[aria-label="'+name+'"]');
    await wait('#chosenCount','3');
    await click('[data-tab=found]');
    for (const q of ['Alt+Ctrl+Q','Ctrl + Alt + Q']) {
      await el('#query').fill(q);
      assert.equal(await el('.row').count(),1);
    }
    await click('[data-tab=common]');
    await click('#powerBtn');
    await wait('#hint','立即生效');
    await click('#powerBtn');
    await wait('#hint','勾选');
    await click('#autoMode');
    await el('#running').selectOption({index:1});
    await el('#gameName').fill('竞技游戏');
    await click('#browse');
    assert.equal(await el('.pathItem').count(),2);
    await click('#saveGame');
    await check('Alt + Tab').uncheck();
    assert.equal(await text('#chosenCount'),'2');
    await click('#newGame');
    await el('#running').selectOption({index:1});
    await wait('#gameError','已绑定');
    await el('#running').selectOption({index:2});
    await el('#gameName').fill('单机游戏');
    await click('#saveGame');
    assert.equal(await text('#chosenCount'),'3');
    await page.reload();
    await wait('#chosenCount','3');
    assert.equal(await text('#profile option:checked'),'单机游戏');
    await el('#profile').selectOption('0');
    assert.equal(await text('#chosenCount'),'2');
    assert.equal(await text('#state'),'未开启');
    assert.equal(await el('#profile option').count(),2);
    await el('#profile').selectOption('1');
    assert.ok(await check('Alt + Tab').isChecked());
    await click('#powerBtn');
    await wait('#state','等待游戏');
    const data = await page.evaluate(() => session.config);
    assert.equal(data.automatic,true);
    assert.deepEqual(data.games.map(g => g.selected.length),[2,3]);
    assert.deepEqual(data.games.map(g => g.paths.length),[2,1]);
    if (process.env.KEYGUARD_SCREENSHOT) {
      await page.mouse.move(0,0);
      await page.screenshot({path:process.env.KEYGUARD_SCREENSHOT});
    }
    await page.evaluate(() => {session.game='竞技游戏';});
    await wait('#summary','正在保护 竞技游戏');
    await page.evaluate(() => {session.active=false; session.game=null;});
    await wait('#state','未开启');
    await wait('#hint','勾选');
    await page.setViewportSize({width:740,height:545});
    assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth),true);
    await click('#editGame');
    await el('#gameName').fill('新名称');
    await click('#saveGame');
    assert.equal(await text('#profile option:checked'),'新名称');
    await click('#powerBtn');
    await click('#globalMode');
    assert.equal(await text('#state'),'未开启');
    assert.equal(await text('#chosenCount'),'3');
    await click('#autoMode');
    for (let i=0;i<2;i++) {
      await click('#editGame');
      await click('#deleteGame');
      await click('#deleteGame');
    }
    assert.ok(await el('#powerBtn').isDisabled());
    assert.deepEqual(errors,[]);
    console.log('UI checks passed: migration, search, profiles, scope, focus, stop, persistence and deletion');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode=1; });
