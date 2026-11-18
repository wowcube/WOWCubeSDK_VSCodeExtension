const assert=require('assert'),fs=require('fs'),path=require('path');
const {chromium}=require('playwright');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.WOWCUBE_BROWSER?{executablePath:process.env.WOWCUBE_BROWSER}:{})});try{
 const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.setContent('<div id="wait"></div><div id="list"><ul id="bt-list"></ul></div><div id="debug"></div><button class="bt-scan-button">Scan</button>');
 await p.addScriptTag({content:'window.sent=[];window.acquireVsCodeApi=()=>({postMessage:m=>sent.push(m)});window.emit=m=>window.dispatchEvent(new MessageEvent("message",{data:m}));'});
 await p.addScriptTag({content:fs.readFileSync(path.resolve('media/btdeviceview.js'),'utf8')});
 const devices=[{name:'First cube',mac:'aa:bb:cc:dd:ee:ff'},{name:'Selected cube',mac:'00:11:22:33:44:55'}];
 for(let i=0;i<2;i++)await p.evaluate(devices=>emit({type:'endDiscovery',value:devices,selectedMac:'00:11:22:33:44:55',probe:false}),devices);
 assert.strictEqual(await p.locator('#bt-list > li').count(),2,'Refresh must replace, not duplicate, device rows');
 const sent=await p.evaluate(()=>window.sent);assert.strictEqual(sent.filter(m=>m.type==='checkDeviceConnection').length,0);
 assert.ok(sent.filter(m=>m.type==='deviceSelected').every(m=>m.value.name==='Selected cube'),'Never select the first cube during refresh');
 await p.evaluate(devices=>emit({type:'endDiscovery',value:devices,selectedMac:'00:11:22:33:44:55'}),devices);
 assert.strictEqual(await p.evaluate(()=>sent.filter(m=>m.type==='checkDeviceConnection').length),2,'Normal UI loads still probe status');
 // New rows must not claim a connection attempt when MCP explicitly skips probes.
 await p.evaluate(devices=>emit({type:'endDiscovery',value:devices,selectedMac:'00:11:22:33:44:55',probe:false}),devices);
 assert.ok(!(await p.locator('#bt-list').textContent()).includes('Connecting...'));
 assert.ok((await p.locator('#bt-list').textContent()).includes('Unknown'));
 // Completed results survive repeated scan refreshes, including MAC case differences.
 await p.evaluate(()=>{emit({type:'setDeviceStatus',value:{mac:'AA:BB:CC:DD:EE:FF',status:1}});emit({type:'setDeviceStatus',value:{mac:'00:11:22:33:44:55',status:-1}});});
 for(let i=0;i<2;i++)await p.evaluate(devices=>emit({type:'endDiscovery',value:devices,selectedMac:'00:11:22:33:44:55',probe:false}),devices);
 assert.ok((await p.locator('#bt-list > li').nth(0).textContent()).includes('Connected'));
 assert.ok((await p.locator('#bt-list > li').nth(1).textContent()).includes('Not Connected'));
 // Connecting is host-driven. A refresh cannot strand an old in-progress label.
 await p.evaluate(()=>emit({type:'setDeviceStatus',value:{mac:'aa:bb:cc:dd:ee:ff',status:0}}));
 assert.ok((await p.locator('#bt-list > li').nth(0).textContent()).includes('Connecting...'));
 await p.evaluate(devices=>emit({type:'endDiscovery',value:devices,probe:false}),devices);
 assert.ok((await p.locator('#bt-list > li').nth(0).textContent()).includes('Unknown'));
 await p.evaluate(()=>emit({type:'setDeviceStatus',value:{mac:'aa:bb:cc:dd:ee:ff',status:1}}));
 assert.ok(!(await p.locator('#bt-list').textContent()).includes('Connecting...'));
 // A fresh sidebar uses terminal observations supplied by the host after an MCP scan.
 await p.evaluate(devices=>{emit({type:'beginDiscovery'});emit({type:'endDiscovery',probe:false,value:devices.map((d,i)=>({...d,connectionStatus:i===0?'connected':'disconnected'}))});},devices);
 assert.ok((await p.locator('#bt-list > li').nth(0).textContent()).includes('Connected'));
 assert.ok((await p.locator('#bt-list > li').nth(1).textContent()).includes('Not Connected'));
 assert.ok(!(await p.locator('#bt-list').textContent()).includes('Unknown'));
 assert.ok(!(await p.locator('#bt-list').textContent()).includes('Connecting...'));
 // A row rebuilt while upload recovery is active reflects that active check, then settles.
 await p.evaluate(devices=>emit({type:'endDiscovery',probe:false,value:devices.map(d=>({...d,connectionStatus:'connecting'}))}),devices);
 assert.strictEqual(await p.locator('#bt-list').getByText('Connecting...', {exact:true}).count(),2);
 await p.evaluate(()=>{emit({type:'setDeviceStatus',value:{mac:'aa:bb:cc:dd:ee:ff',status:1}});emit({type:'setDeviceStatus',value:{mac:'00:11:22:33:44:55',status:-1}});});
 assert.ok(!(await p.locator('#bt-list').textContent()).includes('Connecting...'));
 assert.strictEqual(await p.locator('#debug').textContent(),'');assert.deepStrictEqual(errors,[]);
 console.log('Device sidebar browser checks passed: repeated refresh preserves explicit selection, replaces rows, skips MCP probes and retains normal UI status checks.');
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
