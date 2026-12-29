'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');

// Exercise native status independently of window focus. Only our own pipe-
// bound children can match the randomly isolated paths. No keys are sent.
module.exports=async function testProcessPause(p){
  const invoke=(command,args)=>p.evaluate(([command,args])=>window.__TAURI__.core.invoke(command,args),[command,args]);
  if((await invoke('status')).active)throw Error('Start the process check with protection stopped');
  const dir=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'KeyGuard-test-'));
  const paths=['first.exe','second.exe'].map(file=>path.join(dir,file));
  const children=[];
  const start=async file=>{
    const child=spawn(file,['-e',[
      'process.stdin.on("end",()=>process.exit(0))',
      'process.stdin.resume()',
      'setTimeout(()=>process.exit(2),30000)',
      'process.stdout.write("ready")'
    ].join(';')],{windowsHide:true,stdio:['pipe','pipe','inherit']});
    const done=once(child,'close');
    children.push({child,done});
    const signal=await Promise.race([once(child.stdout,'data'),done]);
    assert.equal(String(signal[0]),'ready');
    return async()=>{
      child.stdin.end();
      assert.equal((await done)[0],0);
    };
  };
  let active=false;
  try{
    for(const file of paths)await fs.copyFile(process.execPath,file,fs.constants.COPYFILE_EXCL);
    const name='Process check';
    const config={automatic:true,selected:[],games:[{name,paths,selected:[{mods:1,key:9}]}]};
    const closeFirst=await start(paths[0]);
    await invoke('protect',{config,start:true});
    active=true;
    const paused=await invoke('pause_until_exit',{name});
    assert.deepEqual(paused.until_exit,[name]);
    const closeSecond=await start(paths[1]);
    await closeFirst();
    await delay(1100);
    assert.deepEqual((await invoke('status')).until_exit,[name]);
    await closeSecond();
    for(let i=0;i<50&&(await invoke('status')).until_exit.length;i++)await delay(100);
    const resumed=await invoke('status');
    assert.equal(resumed.active,true);
    assert.deepEqual(resumed.suspended,[]);
    assert.deepEqual(resumed.until_exit,[]);
    console.log('EXE retained the pause through a second process and resumed after both exited.');
  }finally{
    for(const {child} of children)child.stdin.end();
    await Promise.allSettled(children.map(c=>c.done));
    try{
      if(active)await invoke('stop');
    }finally{
      for(const file of paths)await fs.rm(file,{force:true});
      await fs.rmdir(dir);
    }
  }
};
