const assert=require('assert');
const fs=require('fs');
const os=require('os');
const path=require('path');
const Module=require('module');

async function run()
{
    const temporary=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-ai-setup-')));
    const project=path.join(temporary,'project with spaces');fs.mkdirSync(project);
    fs.writeFileSync(path.join(project,'wowcubeapp-build.json'),'{}');
    fs.writeFileSync(path.join(project,'.mcp.json'),JSON.stringify({mcpServers:{other:{command:'other'}}}));
    const state=new Map(),unregistered=[],panels=[];
    let toolsInstance, diagnosticCalls=0;const clipboard=[];
    const uri=file=>({fsPath:file,scheme:'file',toString:()=>file});
    const vscode={
        EventEmitter:class {event=()=>{};fire(){}dispose(){}},ThemeIcon:class {},ViewColumn:{Active:1},
        Uri:{file:uri,parse:uri,joinPath:(base,...parts)=>uri(path.join(base.fsPath,...parts))},
        workspace:{isTrusted:true,workspaceFolders:[{uri:uri(project)}],textDocuments:[]},extensions:{getExtension:()=>({})},
        env:{clipboard:{writeText:async text=>clipboard.push(text)},openExternal:async()=>true},commands:{executeCommand:async()=>{}},
        window:{
            showQuickPick:()=>{throw new Error('Setup must not use floating Quick Picks');},
            showInformationMessage:async()=>undefined,showTextDocument:async()=>{},
            createWebviewPanel:(type,title,column,options)=>
            {
                const messages=[];let receive,close;
                const panel={title,type,column,options,messages,webview:{html:'',cspSource:'test:',asWebviewUri:value=>value.toString(),
                    postMessage:async message=>{messages.push(message);return true;},
                    onDidReceiveMessage:handler=>{receive=handler;return {dispose(){}};}},
                    reveal(){this.revealed=true;},onDidDispose:handler=>{close=handler;return {dispose(){}};},
                    dispose(){close?.();},receive:message=>receive(message)};
                panels.push(panel);return panel;
            }
        }
    };
    const original=Module._load;
    Module._load=function(name,parent,isMain)
    {
        if(name==='vscode') {return vscode;}
        if(name==='./ProjectTools') {return {ProjectTools:class {constructor(context,canEdit,verified){this.canEdit=canEdit;this.verified=verified;toolsInstance=this;}dispose(){}}};}
        if(name==='./ConnectionDiagnostics') {return {diagnoseConnection:async options=>{diagnosticCalls++;return {project:options.project,client:options.adapter.id,checkedAt:new Date().toISOString(),summary:'ready',checks:[]};},withVerification:(report,verified)=>({...report,summary:verified?'verified':report.summary})};}
        if(name==='./LocalBridge') {return {LocalBridge:class {async register(directory,root,client){return {project:root,client,descriptor:path.join(directory,client+'.json'),token:'token-'+client};}async unregister(value){unregistered.push(value.client);}async close(){}async diagnostics(){return {active:true,runtimeCurrent:true};}}};}
        return original.call(this,name,parent,isMain);
    };
    const {AIConnections}=require('../../out/ai/AIConnections');Module._load=original;
    const context={extensionPath:'/extension with spaces',extensionUri:uri('/extension with spaces'),globalStorageUri:uri(path.join(temporary,'private')),
        workspaceState:{get:(key,fallback)=>state.has(key)?state.get(key):fallback,update:async(key,value)=>state.set(key,value)}};
    const manager=new AIConnections(context);
    try
    {
        await manager.setup();assert.strictEqual(panels.length,1);
        const panel=panels[0];assert.strictEqual(panel.title,'WOWCube AI assistance');
        assert.ok(panel.webview.html.includes('Choose your assistant'));
        assert.ok(panel.webview.html.includes('Choose project access'));
        assert.ok(panel.webview.html.includes('Troubleshooting'));
        assert.ok(!panel.webview.html.includes('Work with specialist roles'));
        assert.ok(!panel.webview.html.includes('Copy project-check request'));
        assert.ok(panel.webview.html.includes("default-src 'none'"));
        for(const stylesheet of ['reset.css','vscode.css','main.css']) assert.ok(panel.webview.html.includes('/media/'+stylesheet));
        assert.ok(panel.webview.html.includes('class="view"'));
        assert.ok(!panel.webview.html.includes('class="badge_text"'));
        await panel.receive({type:'ready'});
        let model=panel.messages.filter(message=>message.type==='state').at(-1).state;
        assert.strictEqual(model.project.path,project);assert.strictEqual(model.assistants.length,2);
        assert.ok(model.assistants.find(a=>a.id==='claude').connectionGuide.surface.includes('panel in VS Code'));
        assert.strictEqual(model.assistants.find(a=>a.id==='claude').configFile,'.mcp.json');
        await panel.receive({type:'connect',project,client:'codex',access:'inspect'});
        let saved=state.get('ai.connections');assert.strictEqual(saved.length,1);assert.strictEqual(saved[0].client,'codex');
        assert.strictEqual(saved[0].access,'inspect');
        assert.strictEqual(diagnosticCalls,1,'CONNECT checks readiness after saving');
        const sidebarStates=[],sidebarRefreshes=[];
        manager.sidebar={refresh:()=>{const pending=manager.wizardState().then(model=>sidebarStates.push(model));sidebarRefreshes.push(pending);return pending;}};
        const beforeDiagnostics=fs.readFileSync(path.join(project,'.codex/config.toml'),'utf8');
        await panel.receive({type:'refresh',project,client:'codex'});
        assert.strictEqual(diagnosticCalls,2);
        await Promise.all(sidebarRefreshes);
        assert.ok(sidebarStates.some(model=>model.assistants.find(a=>a.id==='codex').diagnostics),
            'Completed diagnostics must notify the sidebar, not only the open page');
        assert.strictEqual(fs.readFileSync(path.join(project,'.codex/config.toml'),'utf8'),beforeDiagnostics,'Diagnostics must not repair settings');
        await manager.pollPending();assert.strictEqual(diagnosticCalls,3,'Pending connections are checked automatically');
        assert.strictEqual(fs.readFileSync(path.join(project,'.codex/config.toml'),'utf8'),beforeDiagnostics,'Automatic monitoring never changes trust or configuration');
        await panel.receive({type:'copyFolder',project,client:'codex'});assert.strictEqual(clipboard.at(-1),project);
        await panel.receive({type:'copy',project,client:'codex'});assert.ok(clipboard.at(-1).includes(JSON.stringify(project)));
        assert.strictEqual(state.get('ai.connections').length,1);
        assert.ok(fs.readFileSync(path.join(project,'.codex/config.toml'),'utf8').includes('McpStdio.js'));
        assert.ok((await manager.wizardState()).connections[0].status.includes('Configured'));
        assert.strictEqual((await manager.wizardState()).connections[0].phase,'configured');
        assert.strictEqual(toolsInstance.canEdit({project,client:'codex'}),false);
        await assert.rejects(manager.wizardAction({type:'copyWorkflow',project,client:'codex',kind:'review',goal:'Review gameplay'}),/Verify/);
        toolsInstance.verified({project,client:'codex'});await manager.wizard.refresh();
        model=panel.messages.filter(message=>message.type==='state').at(-1).state;
        assert.ok(model.connections[0].status.includes('Verified'));
        assert.strictEqual(model.assistants.find(a=>a.id==='codex').diagnostics.summary,'verified');
        assert.strictEqual(model.connections[0].phase,'verified');
        const afterVerification=diagnosticCalls;await manager.pollPending();
        assert.strictEqual(diagnosticCalls,afterVerification,'Successful verification stops repeated probing');
        await assert.rejects(manager.wizardAction({type:'copyWorkflow',project,client:'codex',kind:'modify',goal:'Change gameplay'}),/edits and builds/);
        await manager.wizardAction({type:'copyWorkflow',project,client:'codex',kind:'review',goal:'Review gameplay'});
        assert.ok(clipboard.at(-1).includes('wowcube_start_workflow'));assert.ok(clipboard.at(-1).includes(JSON.stringify(project)));
        await assert.rejects(manager.wizardAction({type:'copyWorkflow',project,client:'codex',kind:'review',goal:' '}),/enter a goal/);
        await panel.receive({type:'connect',project,client:'claude',access:'edit'});
        saved=state.get('ai.connections');assert.strictEqual(saved.length,2);
        assert.strictEqual(toolsInstance.canEdit({project,client:'claude'}),true);
        const config=JSON.parse(fs.readFileSync(path.join(project,'.mcp.json'),'utf8'));
        assert.strictEqual(config.mcpServers.other.command,'other');
        assert.strictEqual(config.mcpServers.wowcube.env.ELECTRON_RUN_AS_NODE,'1');
        assert.ok(config.mcpServers.wowcube.args.includes('/extension with spaces/out/ai/McpStdio.js'));
        await manager.manage(saved[0]);assert.strictEqual(panels.length,1);assert.strictEqual(panel.revealed,true);
        assert.ok(panel.messages.some(message=>message.type==='state' && message.selection?.project===project && message.selection?.client==='codex')); 
        const codexFile=path.join(project,'.codex/config.toml');
        const beforeClientPreferences=fs.readFileSync(codexFile,'utf8');
        fs.writeFileSync(codexFile,beforeClientPreferences.replace('# END WOWCube SDK managed MCP connection','[mcp_servers.wowcube.tools.wowcube_apply_resource_changes]\napproval_mode = "approve"\n# END WOWCube SDK managed MCP connection'));
        const restored=new AIConnections({...context,extensionPath:'/updated extension with spaces'});await restored.restore();
        assert.strictEqual(require('smol-toml').parse(fs.readFileSync(codexFile,'utf8')).mcp_servers.wowcube.tools.wowcube_apply_resource_changes.approval_mode,'approve');
        assert.ok((await restored.wizardState()).connections.find(item=>item.client==='codex').status.includes('Configured'));
        assert.ok((await restored.wizardState()).connections.find(item=>item.client==='codex').lastVerifiedAt,
            'Reload preserves last successful use without claiming current session verification');
        assert.strictEqual((await restored.wizardState()).connections.find(item=>item.client==='codex').phase,'configured');
        assert.ok(fs.readFileSync(path.join(project,'.codex/config.toml'),'utf8').includes('/updated extension with spaces'));restored.dispose();
        config.mcpServers.wowcube.command='user-modified';fs.writeFileSync(path.join(project,'.mcp.json'),JSON.stringify(config));
        await panel.receive({type:'disconnect',project,client:'claude'});
        assert.ok(panel.messages.some(message=>message.type==='error'&&message.message.includes('preserved')));
        assert.ok(unregistered.includes('claude'));assert.strictEqual(state.get('ai.connections').length,2,'Failed cleanup must retain ownership for recovery');
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(project,'.mcp.json'),'utf8')).mcpServers.wowcube.command,'user-modified');
        const before=fs.readFileSync(path.join(project,'.codex/config.toml'),'utf8');
        vscode.workspace.textDocuments=[{uri:uri(path.join(project,'.codex/config.toml')),isDirty:true}];
        await panel.receive({type:'connect',project,client:'codex',access:'inspect'});
        assert.ok(panel.messages.some(message=>message.type==='error'&&message.message.includes('Save or close')));
        assert.strictEqual(fs.readFileSync(path.join(project,'.codex/config.toml'),'utf8'),before);
        await assert.rejects(manager.wizardAction({type:'diagnose',project:'/other/project',client:'codex'}),/current project/);
        await assert.rejects(manager.wizardAction({type:'connect',project:'/other/project',client:'codex',access:'edit'}),/current project/);
        await assert.rejects(manager.wizardAction({type:'connect',project,client:'codex',access:'all'}),/Choose the project access/);
        // Multi-root setup follows the active source editor, never a project picker.
        const other=path.join(temporary,'second project');fs.mkdirSync(other);fs.writeFileSync(path.join(other,'wowcubeapp-build.json'),'{}');
        vscode.workspace.textDocuments=[];
        vscode.workspace.workspaceFolders.push({uri:uri(other)});
        vscode.workspace.getWorkspaceFolder=value=>vscode.workspace.workspaceFolders.find(folder=>value.fsPath.startsWith(folder.uri.fsPath+path.sep));
        vscode.window.activeTextEditor={document:{uri:uri(path.join(other,'src','main.c'))}};
        await manager.setup();
        model=panel.messages.filter(message=>message.type==='state').at(-1).state;
        assert.strictEqual(model.project.path,other);
        assert.ok(!panel.webview.html.includes('id="project"'));
        assert.ok(panel.webview.html.includes('id="access" class="selector"'));
        await assert.rejects(manager.wizardAction({type:'connect',project,client:'codex',access:'inspect'}),/current project/);
        vscode.window.activeTextEditor=undefined;manager.wizardProject=undefined;
        await manager.setup();model=panel.messages.filter(message=>message.type==='state').at(-1).state;
        assert.strictEqual(model.project,undefined);assert.ok(model.blocked.includes('Open a file'));
        manager.wizard.dispose();assert.strictEqual(manager.wizard.timer,undefined,'Closing the page stops monitoring');
        console.log('AI wizard tab, inline actions, config preservation, access, verification and recovery tests passed.');
    }
    finally {manager.dispose();fs.rmSync(temporary,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
