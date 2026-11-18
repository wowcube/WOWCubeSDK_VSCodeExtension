const assert = require('assert');
const path = require('path');
const fs=require('fs'),os=require('os');
const {createDevkitAIContent}=require('./aiContentFixture');
const {parseContentJson}=require('../../out/ai/DevkitContent');
const {AgentCatalog} = require('../../out/ai/AgentCatalog');
const {fingerprint}=require('../../out/ai/ConnectionConfig');
const {AgentWorkflows} = require('../../out/ai/AgentWorkflows');
const {tools,validateTool} = require('../../out/ai/ToolCatalog');

async function run() {
    const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-devkit-agents-'));
    try {
    const {knowledge}=createDevkitAIContent(temporary,path.resolve(__dirname,'../..'));
    const catalog = new AgentCatalog(temporary);
    const definitions = await catalog.load();
    for(const role of definitions.agents) {
        for(const tool of role.tools) assert.ok(tools.some(item=>item.name===tool),tool);
        for(const topic of role.referenceTopics) assert.ok(knowledge.topics.some(item=>item.id===topic),topic);
    }
    assert.strictEqual((await catalog.list(false)).agents.length,9);
    assert.ok(!(await catalog.get('orchestrator',false,{supported:true})).tools.includes('wowcube_build'));
    assert.strictEqual((await catalog.get('developer',true,{supported:false,reason:'SDK mismatch'})).instructions,undefined);
    assert.strictEqual((await catalog.get('developer',true,{supported:true})).available,true);
    for(const invalid of [{goal:' ',kind:'modify',requestId:'x'},{goal:'x',kind:'other',requestId:'x'},{goal:'x',kind:'review',requestId:'x',project:'/other'}])
        assert.throws(()=>validateTool('wowcube_start_workflow',invalid));
    const store = new Map();
    const state = {get:(key,fallback)=>store.get(key)||fallback,update:async(key,value)=>{store.set(key,JSON.parse(JSON.stringify(value)));}};
    let workflows = new AgentWorkflows(state), sdk={supported:true,selectedVersion:'0.98'}, editable=true, hash='first';
    const ops = new Map();
    const deps={catalog,simulatorProfile:async()=>({sources:[]}),sdk:async()=>sdk,canEdit:()=>editable,fileHash:async file=>{if(file!=='src/app.h')throw Error('escapes');return hash;},operation:id=>{if(!ops.has(id))throw Error('not owned');return ops.get(id);}};
    const call=(name,args,owner='project\0codex')=>workflows.execute(owner,name,validateTool(name,args),deps);
    const start={goal:'Implement a game',kind:'modify',requestId:'request'};
    let result=await call('wowcube_start_workflow',start);
    assert.strictEqual(result.nextStage,'technical-planner');
    assert.strictEqual((await call('wowcube_start_workflow',start)).id,result.id);
    await assert.rejects(call('wowcube_start_workflow',{...start,goal:'different'}),/different/);
    await assert.rejects(call('wowcube_get_workflow',{workflowId:result.id},'project\0claude'),/not found/);
    const id=result.id;
    const report=(patch={})=>({workflowId:id,version:result.version,stageId:result.nextStage,verdict:'passed',summary:'Actual scoped result',reviewMode:'not-applicable',evidence:[{kind:'note',value:'No assets required for this change'}],findings:[],...patch});
    await assert.rejects(call('wowcube_report_workflow_stage',report({stageId:'verifier'})),/current stage/);
    const request=report();
    const parallel=await Promise.allSettled([call('wowcube_report_workflow_stage',request),call('wowcube_report_workflow_stage',request)]);
    assert.strictEqual(parallel.filter(r=>r.status==='fulfilled').length,1);
    result=parallel.find(r=>r.status==='fulfilled').value;
    assert.strictEqual(result.nextStage,'asset-builder');
    editable=false;
    await assert.rejects(call('wowcube_report_workflow_stage',report()),/edit access/);
    editable=true;
    result=await call('wowcube_report_workflow_stage',report());
    await assert.rejects(call('wowcube_report_workflow_stage',report()),/file evidence/);
    result=await call('wowcube_report_workflow_stage',report({evidence:[{kind:'file',value:'src/app.h'}]}));
    await assert.rejects(call('wowcube_report_workflow_stage',report({reviewMode:'self',evidence:[{kind:'file',value:'src/app.h'}],findings:[{severity:'major',message:'Missing behavior'}]})),/critical and major/);
    await assert.rejects(call('wowcube_report_workflow_stage',report({evidence:[{kind:'file',value:'src/app.h'}]})),/disclose/);
    for(let i=0;i<2;i++) result=await call('wowcube_report_workflow_stage',report({reviewMode:'self',evidence:[{kind:'file',value:'src/app.h'}]}));
    assert.strictEqual(result.nextStage,'verifier');
    await assert.rejects(call('wowcube_report_workflow_stage',report()),/device package/);
    ops.set('bad',{status:'failed',target:'device',startedAt:'9999'});
    await assert.rejects(call('wowcube_report_workflow_stage',report({evidence:[{kind:'operation',value:'bad'}]})),/successful/);
    ops.set('old',{status:'succeeded',target:'device',startedAt:'2000'});
    await assert.rejects(call('wowcube_report_workflow_stage',report({evidence:[{kind:'operation',value:'old'}]})),/after/);
    ops.set('success',{status:'succeeded',target:'device',startedAt:'9999'});
    await assert.rejects(call('wowcube_report_workflow_stage',report({evidence:[{kind:'operation',value:'success'}]})),/simulator verification/);
    ops.set('sim',{status:'succeeded',target:'simulator-verification',startedAt:'9999',result:{kind:'devkit-simulator-v1',sdkFingerprint:fingerprint(sdk),sources:[],inputs:[{path:'src/app.h',hash}],captures:[{}],cleanupConfirmed:true}});
    result=await call('wowcube_report_workflow_stage',report({evidence:[{kind:'operation',value:'success'},{kind:'operation',value:'sim'}]}));
    assert.strictEqual(result.status,'completed-with-limitations');
    deps.simulatorProfile=async()=>({sources:['drift']});
    assert.ok((await call('wowcube_get_workflow',{workflowId:id})).needsRecheck.some(reason=>reason.includes('simulator authority')));
    deps.simulatorProfile=async()=>({sources:[]});
    workflows=new AgentWorkflows(state); // extension restart preserves completed evidence
    assert.strictEqual((await call('wowcube_get_workflow',{workflowId:id})).status,'completed-with-limitations');
    hash='changed';
    result=await call('wowcube_get_workflow',{workflowId:id});
    assert.strictEqual(result.status,'needs-recheck');assert.ok(result.needsRecheck[0].includes('developer'));
    result=await call('wowcube_reopen_workflow',{workflowId:id,version:result.version,stageId:'developer',reason:'Fix findings'});
    assert.strictEqual(result.nextStage,'developer');assert.ok(!result.stages.find(s=>s.id==='verifier').report);
    sdk={supported:true,selectedVersion:'0.100'};
    await assert.rejects(call('wowcube_report_workflow_stage',report({evidence:[{kind:'file',value:'src/app.h'}]})),/rechecking/);
    await assert.rejects(call('wowcube_reopen_workflow',{workflowId:id,version:result.version,stageId:'developer',reason:'switch'}),/first stage/);
    result=await call('wowcube_reopen_workflow',{workflowId:id,version:result.version,stageId:'technical-planner',reason:'Replan for SDK 0.100'});
    assert.strictEqual(result.sdk.selectedVersion,'0.100');assert.strictEqual(result.nextStage,'technical-planner');
    sdk={supported:false,reason:'Unverified installation'};
    result=await call('wowcube_reopen_workflow',{workflowId:id,version:result.version,stageId:'technical-planner',reason:'recheck'});
    await assert.rejects(call('wowcube_report_workflow_stage',report()),/Unverified/);
    result=await call('wowcube_report_workflow_stage',report({verdict:'blocked',evidence:[]}));
    assert.strictEqual(result.status,'blocked');
    assert.strictEqual((await call('wowcube_list_workflows',{})).workflows.length,1);
    assert.strictEqual((await call('wowcube_list_workflows',{},'other\0codex')).workflows.length,0);
    if(process.env.WOWCUBE_TEST_DEVKIT) {
        const installed=new AgentCatalog(process.env.WOWCUBE_TEST_DEVKIT);
        const refs=parseContentJson(fs.readFileSync(path.join(process.env.WOWCUBE_TEST_DEVKIT,'knowledge/catalog.json')));
        const real=await installed.load();assert.strictEqual(real.agents.length,9);
        for(const role of real.agents) {
            for(const tool of role.tools) assert.ok(tools.some(item=>item.name===tool),tool);
            for(const topic of role.referenceTopics) assert.ok(refs.topics.some(item=>item.id===topic),topic);
        }
    }
    fs.renameSync(path.join(temporary,'agents'),path.join(temporary,'agents.saved'));
    await assert.rejects(catalog.load(),/Development Kit agents are unavailable/);
    const outside=fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-agents-outside-'));
    fs.cpSync(path.join(temporary,'agents.saved'),outside,{recursive:true});
    fs.symlinkSync(outside,path.join(temporary,'agents'),'junction');
    try { await assert.rejects(catalog.load(),/escapes/); } finally {fs.unlinkSync(path.join(temporary,'agents'));fs.rmSync(outside,{recursive:true,force:true});}
    console.log('Agent roles, workflow persistence, ownership, retries, stage order, permissions, evidence and SDK invalidation tests passed.');
    } finally {fs.rmSync(temporary,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
