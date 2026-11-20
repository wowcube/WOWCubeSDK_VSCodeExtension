const assert=require('assert');
const fs=require('fs');
const os=require('os');
const path=require('path');
const cp=require('child_process');
const {EventEmitter}=require('events');
const Module=require('module');

async function run()
{
    const project=fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-ai-build-'));
    fs.mkdirSync(path.join(project,'app'));
    fs.writeFileSync(path.join(project,'wowcubeapp-build.json'),JSON.stringify({appFolder:'app',metadata:{application:{guid1:'1',guid2:'2'}}}));
    let uploads=0,resources=0;
    const calls=[];
    class Emitter {listeners=new Set();event=handler=>{this.listeners.add(handler);return {dispose:()=>this.listeners.delete(handler)};};fire(value){for(const listener of this.listeners){listener(value);}}}
    const output=new Emitter(),closed=new Emitter();
    const originalSpawn=cp.spawn,originalLoad=Module._load;
    cp.spawn=(command,args)=>
    {
        calls.push({command,args});const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();
        setImmediate(()=>child.emit('close',0));return child;
    };
    Module._load=function(name,parent,isMain)
    {
        if(name==='vscode') {return {TaskScope:{Workspace:1},Task:class {constructor(definition,scope,name,source,execution){this.definition=definition;this.execution=execution;}},CustomExecution:class {constructor(callback){this.callback=callback;}}};}
        if(name==='./Configuration') {return {Configuration:{getWOWSDKPath:()=>'/sdk',getCurrentVersion:()=>'test',getUtilsPath:()=>'/sdk/tools',getBuilder:()=>'oct-builder',isWindows:()=>false}};}
        if(name==='./Output') {return {Output:{terminal:()=>output,terminalClose:()=>closed,channel:()=>({append(){},appendLine(){},show(){}})}};}
        if(name==='./ResourceBuilder') {return {ResourceBuilder:{build:async()=>{resources++;}}};}
        if(name==='./DeviceDeployment') {return {DeviceDeployment:{uploadAndRun:async()=>{uploads++;}}};}
        if(name==='./BuildPrerequisites') {return {BuildPrerequisites:{require:async()=>({cmake:'cmake',env:{}})}};}
        if(name==='./CMakeBuildCache') {return {CMakeBuildCache:{prepare:async()=>false}};}
        if(parent?.filename.endsWith('/out/WOWCubeBuildTaskProvider.js')&&['./Project','./Providers','./Script','./NameBeautifier'].includes(name)){return {};}
        return originalLoad.call(this,name,parent,isMain);
    };
    const {WOWCubeBuildTaskProvider}=require('../../out/WOWCubeBuildTaskProvider');Module._load=originalLoad;
    try
    {
        const signal=new AbortController().signal;
        const build=WOWCubeBuildTaskProvider.buildForAgent(project,'device',signal,()=>{});
        await assert.rejects(WOWCubeBuildTaskProvider.buildForAgent(project,'device',signal,()=>{}),/already running/);
        await build;
        assert.strictEqual(resources,1);assert.strictEqual(uploads,0,'MCP package builds must not deploy');
        assert.deepStrictEqual(calls.map(call=>path.basename(call.command)),['cmake','cmake','oct-builder']);
        const tasks=await new WOWCubeBuildTaskProvider(project).provideTasks();
        const terminal=await tasks.find(task=>task.definition.target==='device').execution.callback();
        await new Promise(resolve=>{const listener=terminal.onDidClose(code=>{assert.strictEqual(code,0);listener.dispose();resolve();});terminal.open();});
        assert.strictEqual(uploads,1,'The existing user-facing build-and-run workflow is preserved');
        const cancelled=new AbortController();cancelled.abort();
        const count=calls.length;
        await assert.rejects(WOWCubeBuildTaskProvider.buildForAgent(project,'device',cancelled.signal,()=>{}),/cancelled/);
        assert.strictEqual(calls.length,count);
        console.log('AI build isolation, cancellation and package-only behavior passed; existing UI deployment preserved.');
    }
    finally {cp.spawn=originalSpawn;Module._load=originalLoad;fs.rmSync(project,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
