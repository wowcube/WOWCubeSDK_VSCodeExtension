const assert=require('assert'),cp=require('child_process'),Module=require('module');
const originalLoad=Module._load,originalExec=cp.execFile,locks=new Map();
let cached=[{name:'Old cube',mac:'AA:BB:CC:DD:EE:FF'}],busy=false,linux=false,calls=0,fail=false;
Module._load=function(name,parent,isMain){if(parent?.filename.endsWith('/out/DeviceDiscovery.js')&&name==='./Configuration')return {Configuration:{
 getLastDetectedDevices:()=>cached,getCurrentDevice:()=>({name:'Old cube',mac:'AA:BB:CC:DD:EE:FF'}),isDeviceBusy:mac=>busy||!!locks.get(mac.toLowerCase()),isAnyDeviceBusy:()=>busy||[...locks.values()].some(Boolean),setDeviceBusy:(mac,value)=>locks.set(mac.toLowerCase(),value),
 isLinux:()=>linux,getUtilsPath:()=>'/devkit with spaces/tools',getLoader:()=>'loader',setLastDetectedDevices:v=>cached=v}};return originalLoad.call(this,name,parent,isMain);};
const {DeviceDiscovery}=require('../../out/DeviceDiscovery');Module._load=originalLoad;
cp.execFile=(exe,args,options,callback)=>{calls++;assert.strictEqual(exe,'/devkit with spaces/tools/loader');assert.deepStrictEqual(args,['dd']);assert.strictEqual(options.timeout,60000);assert.strictEqual(options.maxBuffer,1024*1024);
 setImmediate(()=>callback(fail?Error('secret'):null,'Name: My cube Mac: AA:BB:CC:DD:EE:FF\r\nName: Duplicate Mac: aa:bb:cc:dd:ee:ff\nName: invalid Mac: bad\n',''));};
(async()=>{try{
 const before=DeviceDiscovery.list();assert.strictEqual(before.devices[0].selected,true);assert.strictEqual(before.devices[0].connectionStatus,'unknown');assert.strictEqual(calls,0);
 const [a,b]=await Promise.all([DeviceDiscovery.scan(),DeviceDiscovery.scan()]);assert.deepStrictEqual(a,b);assert.strictEqual(calls,1);assert.strictEqual(a.length,1);
 busy=true;await assert.rejects(DeviceDiscovery.scan(),/busy/);busy=false;
 fail=true;await assert.rejects(DeviceDiscovery.scan(),/discovery failed/);assert.strictEqual(cached[0].name,'My cube','Failed scan preserves saved devices');
 // Status probes share normalized busy locks and always release on failure/timeout.
 cp.execFile=(exe,args,options,callback)=>{assert.deepStrictEqual(args,['ci','-f','-a','aa:bb:cc:dd:ee:ff']);assert.strictEqual(options.timeout,15000);assert.strictEqual(locks.get(args.at(-1)),true);setImmediate(()=>callback(null,'Firmware: reviewed test firmware\n',''));};
 assert.strictEqual((await DeviceDiscovery.probe('aa:bb:cc:dd:ee:ff')).connected,true);assert.strictEqual(busy,false);
 cp.execFile=(exe,args,options,callback)=>setImmediate(()=>callback(Error('timeout'),'',''));await assert.rejects(DeviceDiscovery.probe('aa:bb:cc:dd:ee:ff'),/probe failed/);assert.strictEqual(busy,false);
 busy=true;await assert.rejects(DeviceDiscovery.probe('aa:bb:cc:dd:ee:ff'),/busy/);busy=false;
 // A completed scan status pass supplies real terminal results and timestamps.
 cached=[{name:'Online',mac:'aa:bb:cc:dd:ee:ff'},{name:'Offline',mac:'00:11:22:33:44:55'}];let statusCalls=0;const updates=[];
 cp.execFile=(exe,args,options,callback)=>{statusCalls++;setImmediate(()=>callback(args.at(-1).startsWith('00:')?Error('unreachable'):null,'Firmware: test\n',''));};
 await DeviceDiscovery.refreshStatuses((mac,status)=>updates.push({mac,status}));
 assert.deepStrictEqual(DeviceDiscovery.list().devices.map(d=>d.connectionStatus),['connected','disconnected']);
 assert.ok(DeviceDiscovery.list().devices.every(d=>!!d.lastCheckedAt));assert.strictEqual(statusCalls,2);
 assert.strictEqual(updates.filter(u=>u.status===0).length,2);assert.ok(updates.some(u=>u.status===1));assert.ok(updates.some(u=>u.status===-1));
 // Simultaneous UI/MCP probes share a single request for the same cube.
 let resolveProbe;cp.execFile=(exe,args,options,callback)=>{statusCalls++;resolveProbe=()=>callback(null,'Firmware: test\n','');};
 const first=DeviceDiscovery.probe('aa:bb:cc:dd:ee:ff'),second=DeviceDiscovery.probe('AA:BB:CC:DD:EE:FF');assert.strictEqual(statusCalls,3);resolveProbe();await Promise.all([first,second]);
 // Post-upload recovery holds the device lock, tolerates an early failed probe, and shares its result.
 let attempts=0;const recoveryUpdates=[];
 cp.execFile=(exe,args,options,callback)=>{attempts++;assert.strictEqual(locks.get(args.at(-1)),true);setImmediate(()=>callback(attempts===1?Error('restarting'):null,'Firmware: recovered\n',''));};
 const recovery=DeviceDiscovery.waitForConnection('aa:bb:cc:dd:ee:ff',{settleMs:1,retryMs:1,timeoutMs:200,status:(mac,status)=>recoveryUpdates.push(status)});
 assert.strictEqual(DeviceDiscovery.list().devices[0].connectionStatus,'connecting');
 const sharedProbe=DeviceDiscovery.probe('AA:BB:CC:DD:EE:FF');const recovered=await recovery;
 assert.strictEqual(recovered.status,'connected');assert.strictEqual(recovered.attempts,2);assert.strictEqual((await sharedProbe).connected,true);
 assert.deepStrictEqual(recoveryUpdates,[0,1],'Transient failed checks must not publish disconnected');assert.strictEqual(locks.get('aa:bb:cc:dd:ee:ff'),false);
 assert.strictEqual(DeviceDiscovery.list().devices[0].connectionStatus,'connected');
 cp.execFile=(exe,args,options,callback)=>setImmediate(()=>callback(Error('still offline'),'',''));
 const timedOut=await DeviceDiscovery.waitForConnection('aa:bb:cc:dd:ee:ff',{settleMs:0,retryMs:1,timeoutMs:15});
 assert.strictEqual(timedOut.status,'timed-out');assert.ok(timedOut.attempts>0);assert.strictEqual(DeviceDiscovery.list().devices[0].connectionStatus,'disconnected');assert.strictEqual(locks.get('aa:bb:cc:dd:ee:ff'),false);
 const controller=new AbortController();let afterCancel=0;cp.execFile=()=>{afterCancel++;};
 const cancelled=DeviceDiscovery.waitForConnection('aa:bb:cc:dd:ee:ff',{signal:controller.signal,settleMs:1000,timeoutMs:2000});controller.abort();
 assert.strictEqual((await cancelled).status,'cancelled');assert.strictEqual(afterCancel,0);assert.strictEqual(DeviceDiscovery.isRecovering('aa:bb:cc:dd:ee:ff'),false);assert.strictEqual(locks.get('aa:bb:cc:dd:ee:ff'),false);
 linux=true;await assert.rejects(DeviceDiscovery.scan(),/not supported/);
 console.log('Device discovery passed: shared loader, cached/unknown status, paired MAC parsing, deduplication, concurrent scans, busy/platform guards and cache preservation.');
}finally{cp.execFile=originalExec;}})().catch(e=>{console.error(e);process.exitCode=1});
