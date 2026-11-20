const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const {createDevkitAIContent}=require('./aiContentFixture');

async function run()
{
    const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-ai-project-')));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-ai-outside-'));
    const devkit=path.join(outside,'devkit');createDevkitAIContent(devkit,path.resolve(__dirname,'../..'));
    const documents = new Map();
    let changes = 0, verified = 0, editable = false;
    const uri = file => ({scheme:'file',fsPath:file,path:file,toString:()=>file});
    const makeDocument = file =>
    {
        if(documents.has(file)) {return documents.get(file);}
        let text = fs.readFileSync(file,'utf8');
        const document = {uri:uri(file),version:1,lineCount:1,isDirty:false,getText:()=>text,update:value=>{text=value;document.version++;document.isDirty=true;}};
        documents.set(file,document);return document;
    };
    const vscode = {Uri:{file:uri,joinPath:(base,...parts)=>uri(path.join(base.fsPath,...parts))},
        Range:class {},WorkspaceEdit:class {replace(uri_,range,text){this.uri=uri_;this.text=text;}},
        workspace:{isTrusted:true,workspaceFolders:[{uri:uri(project)}],openTextDocument:async value=>makeDocument(value.fsPath),
            applyEdit:async edit=>{changes++;documents.get(edit.uri.fsPath).update(edit.text);return true;}}};
    const original = Module._load;
    Module._load = function(name,parent,isMain)
    {
        if(name==='../DeviceDeployment')return {DeviceDeployment:{}};
        if(name==='../Providers')return {Providers:{}};
        if(name==='vscode') {return vscode;}
        if(name==='../Configuration') {return {Configuration:{getSDKSelection:()=>({devkitPath:devkit,version:'test'}),getWOWSDKPath:()=>'/sdk',getCurrentVersion:()=>'test'}};}
        if(name==='../BuildPrerequisites') {return {BuildPrerequisites:{check:async()=>({issues:[],env:{SECRET:'not-returned'}})}};}
        if(name==='../ResourceStudioProvider') {return {ResourceStudioProvider:class {static async flushEdits(){}async validateSpriteSource(){}}};}
        if(name==='../WOWCubeBuildTaskProvider') {return {WOWCubeBuildTaskProvider:{buildForAgent:async()=>{}}};}
        return original.call(this,name,parent,isMain);
    };
    const {ProjectTools} = require('../../out/ai/ProjectTools');Module._load=original;
    const workflowState = new Map();
    const tools = new ProjectTools({extensionPath:path.resolve(__dirname,'../..'),workspaceState:{get:(key,fallback)=>workflowState.get(key)||fallback,update:async(key,value)=>workflowState.set(key,value)}},()=>editable,()=>verified++);
    const connection = {project,client:'codex',token:'test',descriptor:'test'};
    fs.writeFileSync(path.join(project,'wowcubeapp-build.json'),JSON.stringify({appFolder:'.',sdkVersion:'test'}));
    const bundle = {schemaVersion:2,sourceFolders:[],resources:[],registries:{groups:[],types:[],tags:[]},custom:{preserve:true}};
    fs.writeFileSync(path.join(project,'wowcubeapp-resources.json'),JSON.stringify(bundle));
    try
    {
        await tools.execute(connection,'wowcube_get_project',{});assert.strictEqual(verified,1);
        await tools.execute(connection,'wowcube_check_project',{});assert.strictEqual(changes,0);
        for(const client of ['codex','claude','future-provider'])
        {
            const list = await tools.execute({...connection,client},'wowcube_list_reference_topics',{});
            assert.strictEqual(list.sdk.profileStatus,'unsupported-version');
            assert.ok(list.topics.find(topic=>topic.id==='resource-manifest').available);
            const reference=await tools.execute({...connection,client},'wowcube_get_reference',{topicId:'resource-manifest'});
            const agents = await tools.execute({...connection,client},'wowcube_list_agents',{});
            assert.strictEqual(agents.execution,'connected-assistant');
            assert.strictEqual((await tools.execute({...connection,client},'wowcube_get_agent',{agentId:'developer'})).available,false);
            assert.ok(reference.available);assert.ok(reference.content.includes('stable `id`'));
        }
        assert.strictEqual(changes,0);assert.strictEqual(verified,1,'Reading references must not falsely verify an assistant inspection');
        fs.renameSync(path.join(devkit,'knowledge'),path.join(devkit,'knowledge.saved'));
        assert.strictEqual((await tools.execute(connection,'wowcube_get_project',{})).knowledge.sdk.profileStatus,'knowledge-unavailable');
        fs.renameSync(path.join(devkit,'knowledge.saved'),path.join(devkit,'knowledge'));
        assert.deepStrictEqual(await tools.execute(connection,'wowcube_check_environment',{target:'simulator'}),{target:'simulator',issues:[],ready:true});
        const request = {version:1,requestId:'create',changes:[{action:'create',resourceType:'sound',name:'effect',source:'effect.wav'}]};
        fs.writeFileSync(path.join(project,'effect.wav'),'fixture');
        await assert.rejects(tools.execute(connection,'wowcube_apply_resource_changes',request),/inspection access/);
        editable=true;
        const created = await tools.execute(connection,'wowcube_apply_resource_changes',request);
        assert.strictEqual(changes,1);assert.strictEqual(created.saved,false);
        assert.deepStrictEqual(await tools.execute(connection,'wowcube_apply_resource_changes',request),created);assert.strictEqual(changes,1);
        await assert.rejects(tools.execute(connection,'wowcube_apply_resource_changes',{...request,version:2}),/different arguments/);
        await assert.rejects(tools.execute(connection,'wowcube_apply_resource_changes',{...request,requestId:'stale'}),/changed in another editor/);
        const live = await tools.execute(connection,'wowcube_list_resources',{});
        assert.strictEqual(live.version,2);assert.strictEqual(live.dirty,true);assert.deepStrictEqual(live.bundle.custom,{preserve:true});
        const id=live.bundle.resources[0].id;
        fs.writeFileSync(path.join(outside,'outside.wav'),'fixture');fs.symlinkSync(path.join(outside,'outside.wav'),path.join(project,'escape.wav'));
        await assert.rejects(tools.execute(connection,'wowcube_apply_resource_changes',{version:2,requestId:'escape',changes:[{action:'update',id,values:{source:'escape.wav'}}]}),/escapes/);
        assert.strictEqual(changes,1);
        const workflow = await tools.execute(connection,'wowcube_start_workflow',{goal:'Review source',kind:'review',requestId:'review'});
        const report = {workflowId:workflow.id,version:workflow.version,stageId:workflow.nextStage,verdict:'passed',summary:'review',reviewMode:'self',findings:[],evidence:[{kind:'file',value:'escape.wav'}]};
        await assert.rejects(tools.execute(connection,'wowcube_report_workflow_stage',report),/escapes/);
        await assert.rejects(tools.execute({...connection,client:'claude'},'wowcube_get_workflow',{workflowId:workflow.id}),/not found/);
        await tools.execute(connection,'wowcube_report_workflow_stage',{...report,evidence:[{kind:'file',value:'wowcubeapp-resources.json'}]});
        documents.get(path.join(project,'wowcubeapp-resources.json')).update(JSON.stringify(bundle));
        assert.strictEqual((await tools.execute(connection,'wowcube_get_workflow',{workflowId:workflow.id})).status,'needs-recheck');
        await assert.rejects(tools.execute(connection,'wowcube_apply_resource_changes',{version:2,requestId:'invalid' ,changes:[{action:'update',id,values:{source:13}}]}));
        assert.strictEqual(changes,1);
        vscode.workspace.isTrusted=false;await assert.rejects(tools.execute(connection,'wowcube_get_project',{}),/Trust/);
        vscode.workspace.isTrusted=true;vscode.workspace.workspaceFolders=[];await assert.rejects(tools.execute(connection,'wowcube_get_project',{}),/no longer open/);
        console.log('AI project inspection, live edits, permissions, idempotency, conflicts and path confinement tests passed.');
    }
    finally {tools.dispose();fs.rmSync(project,{recursive:true,force:true});fs.rmSync(outside,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
