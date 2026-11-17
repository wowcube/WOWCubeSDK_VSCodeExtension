const assert=require('assert'),cp=require('child_process'),Module=require('module');
const originalLoad=Module._load,originalExec=cp.execFile;
let cached=[{name:'Old cube',mac:'AA:BB:CC:DD:EE:FF'}],busy=false,linux=false,calls=0,fail=false;
Module._load=function(name,parent,isMain){if(parent?.filename.endsWith('/out/DeviceDiscovery.js')&&name==='./Configuration')return {Configuration:{
 getLastDetectedDevices:()=>cached,getCurrentDevice:()=>({name:'Old cube',mac:'AA:BB:CC:DD:EE:FF'}),isDeviceBusy:()=>busy,isAnyDeviceBusy:()=>busy,setDeviceBusy:(_mac,value)=>busy=value,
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
 cp.execFile=(exe,args,options,callback)=>{assert.deepStrictEqual(args,['ci','-f','-a','aa:bb:cc:dd:ee:ff']);assert.strictEqual(options.timeout,15000);assert.strictEqual(busy,true);setImmediate(()=>callback(null,'Firmware: reviewed test firmware\n',''));};
 assert.strictEqual((await DeviceDiscovery.probe('aa:bb:cc:dd:ee:ff')).connected,true);assert.strictEqual(busy,false);
 cp.execFile=(exe,args,options,callback)=>setImmediate(()=>callback(Error('timeout'),'',''));await assert.rejects(DeviceDiscovery.probe('aa:bb:cc:dd:ee:ff'),/probe failed/);assert.strictEqual(busy,false);
 busy=true;await assert.rejects(DeviceDiscovery.probe('aa:bb:cc:dd:ee:ff'),/busy/);busy=false;
 linux=true;await assert.rejects(DeviceDiscovery.scan(),/not supported/);
 console.log('Device discovery passed: shared loader, cached/unknown status, paired MAC parsing, deduplication, concurrent scans, busy/platform guards and cache preservation.');
}finally{cp.execFile=originalExec;}})().catch(e=>{console.error(e);process.exitCode=1});
