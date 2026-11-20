const assert=require('assert'),Module=require('module');
let recovering=false,busy=false,release,probeCalls=0,fail=false;
const original=Module._load,messages=[];
Module._load=function(name,parent,isMain){
 if(name==='vscode')return {};
 if(parent?.filename.endsWith('/out/BTDeviceViewProvider.js')){
  if(name==='./Configuration')return {Configuration:{isDeviceBusy:()=>busy,getLastDetectedDevices:()=>[{name:'Cube',mac:'aa:bb:cc:dd:ee:ff'}],getCurrentDevice:()=>({mac:'aa:bb:cc:dd:ee:ff'})}};
  if(name==='./DeviceDiscovery')return {DeviceDiscovery:{isRecovering:()=>recovering,list:()=>({devices:[{name:'Cube',mac:'aa:bb:cc:dd:ee:ff',connectionStatus:'unknown'}]}),probe:()=>{probeCalls++;return new Promise((resolve,reject)=>{release=()=>fail?reject(Error('timeout')):resolve({connected:true});});}}};
  if(name==='./DeviceDetailsPanel')return {};
 }
 return original.call(this,name,parent,isMain);
};
const {BTDeviceViewProvider}=require('../../out/BTDeviceViewProvider');Module._load=original;
(async()=>{const view=new BTDeviceViewProvider({});view._view={webview:{postMessage:m=>messages.push(m)}};const mac='aa:bb:cc:dd:ee:ff';
 busy=true;await view.doGetDeviceInfo(mac);assert.strictEqual(probeCalls,0);assert.strictEqual(messages.at(-1).value.status,2,'Skipped busy probe must be unknown, not connecting');
 recovering=true;await view.doGetDeviceInfo(mac);assert.strictEqual(messages.at(-1).value.status,0,'Recovery must stay connecting, not become unknown');assert.strictEqual(probeCalls,0);recovering=false;
 busy=false;const pending=view.doGetDeviceInfo(mac);assert.strictEqual(messages.at(-1).value.status,0);await view.doGetDeviceInfo(mac.toUpperCase());assert.strictEqual(probeCalls,1,'Duplicate probes share the pending result');
 view.refreshSavedDevices();assert.strictEqual(messages.at(-1).probe,false);release();await pending;assert.strictEqual(messages.at(-1).value.status,1);
 fail=true;const failed=view.doGetDeviceInfo(mac);release();await failed;assert.strictEqual(messages.at(-1).value.status,-1,'Timeout/failure ends the connecting state');
 fail=false;const retry=view.doGetDeviceInfo(mac);release();await retry;assert.strictEqual(messages.at(-1).value.status,1,'Probe guard clears after failure');
 console.log('Device status checks passed: busy skips, host-driven connecting, duplicate probes, refresh during a probe, completion, failure and retry.');
})().catch(e=>{console.error(e);process.exitCode=1});
