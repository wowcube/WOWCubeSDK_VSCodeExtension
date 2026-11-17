const assert=require('assert'),fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto'),Module=require('module');
const {validateTool,tools:catalog}=require('../../out/ai/ToolCatalog');
const project=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-ai-devices-'))),storage=path.join(project,'storage');fs.mkdirSync(path.join(project,'app','src'),{recursive:true});
const manifest=path.join(project,'wowcubeapp-build.json'),source=path.join(project,'app','src','app.h'),pkg=path.join(project,'app','app.oct');
fs.writeFileSync(manifest,JSON.stringify({appFolder:'app',sdkVersion:'0.100',metadata:{application:{guid1:'1',guid2:'0'}}}));fs.writeFileSync(source,'original');
let editable=true,approved,confirmations=0,uploads=0,scans=0,refreshes=0,selection={devkitPath:'/kit',version:'0.100'},duringConfirm=async()=>{};
const mac='aa:bb:cc:dd:ee:ff',uri=fsPath=>({scheme:'file',fsPath});
const vscode={Uri:{file:uri},workspace:{isTrusted:true,workspaceFolders:[{uri:uri(project)}],textDocuments:[]},window:{showWarningMessage:async(message,options,button)=>{
 confirmations++;assert.ok(message.includes(mac));assert.ok(options.modal);assert.ok(options.detail.includes('SHA-256'));assert.strictEqual(button,'Upload');await duringConfirm();return approved;}}};
const original=Module._load;
Module._load=function(name,parent,isMain){
 if(name==='vscode')return vscode;
 if(name==='../Configuration')return {Configuration:{getSDKSelection:()=>selection}};
 if(name==='../DeviceDiscovery')return {DeviceDiscovery:{list:()=>({devices:[{name:'Test cube',mac}],selectedDevice:null}),scan:async()=>{scans++;return [{name:'Test cube',mac}]}}};
 if(name==='../DeviceDeployment')return {DeviceDeployment:{upload:async(target,snapshot,application,options)=>{uploads++;assert.strictEqual(target,mac);assert.notStrictEqual(snapshot,pkg);assert.strictEqual(fs.readFileSync(snapshot,'utf8'),'package');assert.ok(options.signal);await options.guard();options.output('loader success\n');}}};
 if(name==='../Providers')return {Providers:{btdevices:{refreshSavedDevices:()=>refreshes++}}};
 if(name==='../WOWCubeBuildTaskProvider')return {WOWCubeBuildTaskProvider:{buildForAgent:async()=>fs.writeFileSync(pkg,'package')}};
 if(name==='../ResourceStudioProvider')return {ResourceStudioProvider:class {}};
 if(name==='../BuildPrerequisites')return {};
 return original.call(this,name,parent,isMain);
};
const {ProjectTools}=require('../../out/ai/ProjectTools');Module._load=original;
const connection={project,client:'claude'},tools=new ProjectTools({globalStorageUri:uri(storage),workspaceState:{}},()=>editable,()=>{});
tools.manifest=async()=>JSON.parse(fs.readFileSync(manifest,'utf8'));
tools.simulatorInputs=async()=>[{path:'app/src/app.h',hash:crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex')}];
let seq=0;
const call=(name,args={})=>tools.execute(connection,name,args);
async function complete(op){for(let i=0;i<100;i++){const o=tools.operations.get(project+'\0claude',op.id);if(o.status!=='running'&&o.status!=='cancelling')return o;await new Promise(r=>setTimeout(r,5));}throw Error('operation timed out');}
async function build(){const op=await complete(await call('wowcube_build',{target:'device',requestId:'build-'+seq++}));assert.strictEqual(op.status,'succeeded',op.error);return op;}
async function upload(build,args={}){return call('wowcube_upload_package',{buildOperationId:build.id,deviceMac:mac,requestId:'upload-'+seq++,...args});}
(async()=>{try{
 assert.throws(()=>validateTool('wowcube_upload_package',{buildOperationId:'x',deviceMac:'bad',requestId:'a'}),/Invalid/);
 assert.strictEqual(catalog.find(t=>t.name==='wowcube_upload_package').annotations.readOnlyHint,false);
 editable=false;await call('wowcube_list_devices');const scan=await complete(await call('wowcube_scan_devices',{requestId:'scan'}));assert.strictEqual(scan.status,'succeeded');assert.strictEqual(scans,1);assert.strictEqual(refreshes,1);
 await assert.rejects(upload({id:'fake'}),/inspection access/);editable=true;
 vscode.workspace.textDocuments=[{uri:uri(source),isDirty:true}];
 const dirty=await complete(await call('wowcube_build',{target:'device',requestId:'dirty'}));assert.strictEqual(dirty.status,'failed');vscode.workspace.textDocuments=[];
 const built=await build();assert.strictEqual(built.result.sha256,crypto.createHash('sha256').update('package').digest('hex'));
 approved=undefined;const declined=await complete(await upload(built));assert.strictEqual(declined.result.uploaded,false);assert.strictEqual(uploads,0);
 vscode.workspace.textDocuments=[{uri:uri(source),isDirty:true}];assert.strictEqual((await complete(await upload(built))).status,'failed');vscode.workspace.textDocuments=[];
 approved='Upload';const args={buildOperationId:built.id,deviceMac:mac,requestId:'same'};
 const [first,duplicate]=await Promise.all([call('wowcube_upload_package',args),call('wowcube_upload_package',args)]);assert.strictEqual(first.id,duplicate.id);
 const success=await complete(first);assert.strictEqual(success.status,'succeeded',success.error);assert.strictEqual(success.result.uploaded,true);assert.strictEqual(success.result.launchCommandSent,false);assert.strictEqual(uploads,1);
 assert.deepStrictEqual(fs.readdirSync(path.join(storage,'device-uploads')),[],'Private snapshot cleaned');
 await assert.rejects(call('wowcube_upload_package',{...args,launch:true}),/different arguments/);
 await assert.rejects(tools.execute({...connection,client:'codex'},'wowcube_upload_package',{...args,requestId:'foreign'}),/not found/);
 fs.writeFileSync(pkg,'tampered');const n=confirmations;assert.strictEqual((await complete(await upload(built))).status,'failed');assert.strictEqual(confirmations,n);fs.writeFileSync(pkg,'package');
 fs.writeFileSync(source,'changed');assert.strictEqual((await complete(await upload(built))).status,'failed');fs.writeFileSync(source,'original');
 selection={...selection,version:'0.98'};assert.strictEqual((await complete(await upload(built))).status,'failed');selection={...selection,version:'0.100'};
 duringConfirm=async()=>{fs.writeFileSync(pkg,'changed-during-confirmation');};assert.strictEqual((await complete(await upload(built))).status,'failed');assert.strictEqual(uploads,1);fs.writeFileSync(pkg,'package');
 duringConfirm=async()=>{editable=false;};assert.strictEqual((await complete(await upload(built))).status,'failed');assert.strictEqual(uploads,1);editable=true;
 duringConfirm=async()=>{vscode.workspace.workspaceFolders=[];};assert.strictEqual((await complete(await upload(built))).status,'failed');assert.strictEqual(uploads,1);vscode.workspace.workspaceFolders=[{uri:uri(project)}];
 // Cancellation while confirmation is pending cannot result in a transfer.
 let release;duringConfirm=()=>new Promise(r=>release=r);const pending=await upload(built);for(let i=0;!release&&i<100;i++)await new Promise(r=>setTimeout(r,5));
 await call('wowcube_cancel_operation',{operationId:pending.id});release();assert.strictEqual((await complete(pending)).status,'cancelled');assert.strictEqual(uploads,1);
 console.log('MCP devices passed: inspection discovery, owned build hashes, confirmation/decline, deduplication, foreign ownership, stale package/source/SDK, mutation and access revocation during approval, cancellation and snapshot cleanup.');
}finally{tools.dispose();fs.rmSync(project,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1});
