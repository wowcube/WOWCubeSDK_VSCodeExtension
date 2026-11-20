const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process');
const {assistants,fingerprint,editConnection,connectionDisplayName,connectionFingerprint}=require('../../out/ai/ConnectionConfig');
const {diagnoseConnection,withVerification}=require('../../out/ai/ConnectionDiagnostics');
const {readCodexConfiguration,interpretCodexConfiguration}=require('../../out/ai/CodexDiagnostics');

async function run()
{
    const temporary=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-diagnostics-'))),project=path.join(temporary,'project with spaces-куб');fs.mkdirSync(project);
    const adapter=assistants.find(a=>a.id==='codex');
    const script=path.join(temporary,'McpStdio.js');fs.writeFileSync(script,'// fixture');
    const command={command:process.execPath,args:[script,'--connection','private.json','--client','codex'],env:{ELECTRON_RUN_AS_NODE:'1'}};
    const entry={name:connectionDisplayName,...command};const config=path.join(project,'.codex/config.toml');fs.mkdirSync(path.dirname(config));
    const contents=editConnection('',adapter,command);fs.writeFileSync(config,contents);
    const effective=()=>({config:{mcp_servers:{wowcube:{...command}},secret:'DO_NOT_EXPOSE_CONFIG_SECRET'},layers:[{name:{type:'project',dotCodexFolder:path.join(project,'.codex')},config:{secret:'DO_NOT_EXPOSE_LAYER_SECRET'}}]});
    const base={project,adapter,detection:{detected:true,installations:[{kind:'cli',label:'Codex',location:process.execPath}],summary:'found'},
        savedFingerprint:fingerprint(entry),expectedCommand:command,bridge:{active:true,runtimeCurrent:true},verified:false,probe:async()=>effective()};
    try
    {
        let report=await diagnoseConnection(base);
        assert.strictEqual(report.summary,'ready');assert.strictEqual(report.checks.find(c=>c.id==='assistant-session').status,'unknown');
        assert.ok(!JSON.stringify(report).includes('DO_NOT_EXPOSE'));
        assert.strictEqual(withVerification(report,true).summary,'verified');
        assert.strictEqual(fs.readFileSync(config,'utf8'),contents);
        assert.strictEqual(interpretCodexConfiguration({config:null,layers:[]},project,command)[0].status,'unknown');
        const disabled=effective();disabled.layers[0].disabledReason='Project not trusted; DO_NOT_EXPOSE_RAW_REASON';
        report=await diagnoseConnection({...base,verified:true,probe:async()=>disabled});
        assert.strictEqual(report.summary,'blocked','A known blocker must override earlier verification');
        assert.strictEqual(report.checks.find(c=>c.id==='client-project-config').status,'fail');
        assert.ok(report.checks.find(c=>c.id==='client-project-config').remedy.includes('trust_level = "trusted"'));
        assert.ok(!JSON.stringify(report).includes('DO_NOT_EXPOSE'));
        for(const [mutate,id] of [
            [r=>delete r.config.mcp_servers.wowcube,'client-tools'],
            [r=>r.config.mcp_servers.wowcube.enabled=false,'client-tools'],
            [r=>r.config.mcp_servers.wowcube.command='/another-project/launcher','client-tools'],
            [r=>r.config.mcp_servers.wowcube.disabled_tools=['wowcube_get_project'],'client-tools']])
        {
            const value=effective();mutate(value);const checks=interpretCodexConfiguration(value,project,command);
            assert.strictEqual(checks.find(c=>c.id===id).status,'fail');
        }
        report=await diagnoseConnection({...base,detection:{detected:false,installations:[],summary:'missing'}});
        assert.strictEqual(report.summary,'incomplete');
        report=await diagnoseConnection({...base,probe:async()=>{throw Error('secret-from-stderr');}});
        assert.strictEqual(report.summary,'incomplete');assert.ok(!JSON.stringify(report).includes('secret-from-stderr'));
        report=await diagnoseConnection({...base,bridge:{active:false,runtimeCurrent:false}});
        assert.strictEqual(report.checks.find(c=>c.id==='bridge').status,'fail');assert.strictEqual(report.checks.find(c=>c.id==='runtime').status,'fail');
        report=await diagnoseConnection({...base,adapter:{...adapter,id:'future',diagnosticProvider:undefined},probe:async()=>{throw Error('Must not invoke Codex for another provider');}});
        assert.strictEqual(report.summary,'incomplete');
        const claude=assistants.find(a=>a.id==='claude');
        const claudeCommand={...command,args:[script,'--connection','private.json','--client','claude']};
        fs.writeFileSync(path.join(project,'.mcp.json'),editConnection('',claude,claudeCommand));
        report=await diagnoseConnection({...base,adapter:claude,expectedCommand:claudeCommand,
            savedFingerprint:fingerprint({type:'stdio',...claudeCommand}),
            detection:{detected:true,installations:[{kind:'desktop',label:'Claude',location:'/Applications/Claude.app'}],summary:'found'},
            probe:async()=>{throw Error('Claude must not execute a Codex or CLI probe');}});
        assert.strictEqual(report.summary,'incomplete');
        assert.ok(report.checks.find(c=>c.id==='client-config').detail.includes('.mcp.json'));
        assert.strictEqual(withVerification(report,true).summary,'verified');
        assert.ok(!JSON.stringify(report).includes('not implemented'));
        // Approval preferences change the whole-entry hash, not bridge ownership.
        const approved=contents.replace('# END WOWCube SDK managed MCP connection','[mcp_servers.wowcube.tools.wowcube_apply_resource_changes]\napproval_mode = "approve"\n# END WOWCube SDK managed MCP connection');
        fs.writeFileSync(config,approved);
        report=await diagnoseConnection({...base,savedTransportFingerprint:connectionFingerprint(entry)});
        assert.strictEqual(report.checks.find(c=>c.id==='saved-config').status,'pass');
        assert.strictEqual(fs.readFileSync(config,'utf8'),approved);
        fs.writeFileSync(config,'token = "DO_NOT_EXPOSE_SECRET"\nthis is not toml');
        report=await diagnoseConnection(base);assert.strictEqual(report.summary,'blocked');assert.ok(!JSON.stringify(report).includes('DO_NOT_EXPOSE'));
        fs.writeFileSync(config,contents);fs.unlinkSync(script);
        report=await diagnoseConnection(base);assert.strictEqual(report.checks.find(c=>c.id==='mcp-launcher').status,'fail');

        // Exercise the actual bounded JSONL subprocess protocol with a fake client.
        const fixture=path.join(temporary,'client.cjs'),requests=path.join(temporary,'requests.jsonl');
        fs.writeFileSync(fixture,`const fs=require('fs'),rl=require('readline').createInterface({input:process.stdin});
rl.on('line',line=>{const m=JSON.parse(line);fs.appendFileSync(process.env.WOWCUBE_DIAG_REQUESTS,line+'\\n');
if(process.env.WOWCUBE_DIAG_MODE==='timeout')return;
if(process.env.WOWCUBE_DIAG_MODE==='oversize'){process.stdout.write('x'.repeat(2*1024*1024+1));return;}
if(m.method==='initialize')process.stdout.write('null\\n[]\\n42\\n');
if(m.method==='initialize')console.log(JSON.stringify({id:m.id,result:{}}));
if(m.method==='config/read')console.log(JSON.stringify(process.env.WOWCUBE_DIAG_MODE==='error'?{id:m.id,error:{message:'DO_NOT_EXPOSE_RPC_SECRET'}}:{id:m.id,result:{config:{},layers:[]}}));});`);
        const original=cp.spawn;let mode='ok';
        cp.spawn=(exe,args,options)=>{
            assert.strictEqual(exe,process.execPath);assert.deepStrictEqual(args,['app-server']);assert.strictEqual(options.cwd,project);
            return original(process.execPath,[fixture],{...options,env:{...process.env,WOWCUBE_DIAG_MODE:mode,WOWCUBE_DIAG_REQUESTS:requests}});
        };
        try
        {
            assert.deepStrictEqual(await readCodexConfiguration(process.execPath,project,2000),{config:{},layers:[]});
            const sent=fs.readFileSync(requests,'utf8').trim().split('\n').map(JSON.parse);
            assert.deepStrictEqual(sent.map(m=>m.method),['initialize','initialized','config/read']);
            assert.strictEqual(sent[2].params.cwd,project);
            mode='error';await assert.rejects(readCodexConfiguration(process.execPath,project,2000),e=>!e.message.includes('DO_NOT_EXPOSE'));
            mode='timeout';await assert.rejects(readCodexConfiguration(process.execPath,project,300),/timed out/);
            mode='oversize';await assert.rejects(readCodexConfiguration(process.execPath,project,2000),/size limit/);
        }
        finally {cp.spawn=original;}
        console.log('Connection diagnostics passed: trust/config blockers, exact folders, disabled/overridden tools, missing launchers, bridge/runtime state, verification separation, provider isolation, read-only JSONL, timeout/size bounds and secret redaction.');
    }
    finally {fs.rmSync(temporary,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
