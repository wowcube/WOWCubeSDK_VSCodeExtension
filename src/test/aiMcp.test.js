const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const {Client} = require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport} = require('@modelcontextprotocol/sdk/client/stdio.js');
const {LocalBridge} = require('../../out/ai/LocalBridge');
const {callBridge} = require('../../out/ai/McpStdio');
const {runBuildProcess} = require('../../out/BuildProcess');

async function run()
{
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-ai-mcp-test-'));
    const project = path.join(temporary,'project');fs.mkdirSync(project);
    const calls = [];
    const bridge = new LocalBridge(async (connection,name,args) => {calls.push({project:connection.project,client:connection.client,name,args});return name==='wowcube_get_simulator_capture'?{operationId:'test',captureId:'capture-0',image:{mimeType:'image/png',data:'iVBORw0KGgo='}}:{project:connection.project,client:connection.client};});
    const clients = [];
    let controller,sharedTools,sharedInstructions;
    try
    {
        for(const name of ['codex','claude'])
        {
            const descriptor = await bridge.register(path.join(temporary,'connections'),project,name);
            if(process.platform !== 'win32') { assert.strictEqual(fs.statSync(descriptor.descriptor).mode & 0o777,0o600); }
            const transport = new StdioClientTransport({command:process.execPath,args:[path.resolve('out/ai/McpStdio.js'),'--connection',descriptor.descriptor,'--client',name],stderr:'pipe'});
            const client = new Client({name:'test-'+name,version:'1.0.0'});
            clients.push(client);
            await client.connect(transport);
            const list = await client.listTools();
            // Provider setup must not fork the tool catalog or role-selection instructions.
            const instructions=client.getInstructions();
            if(sharedTools) { assert.deepStrictEqual(list.tools,sharedTools);assert.strictEqual(instructions,sharedInstructions); }
            else { sharedTools=list.tools;sharedInstructions=instructions;assert.ok(instructions.includes('workflow')); }
            assert.ok(list.tools.some(tool => tool.name === 'wowcube_get_project'));
            assert.ok(list.tools.some(tool => tool.name === 'wowcube_apply_resource_changes'));
            assert.strictEqual(list.tools.find(tool=>tool.name==='wowcube_get_reference').annotations.readOnlyHint,true);
            assert.strictEqual(list.tools.find(tool=>tool.name==='wowcube_get_workflow_history').annotations.readOnlyHint,true);
            const historyResult=await client.callTool({name:'wowcube_get_workflow_history',arguments:{workflowId:'history-roundtrip',limit:1}});
            assert.ok(!historyResult.isError);assert.strictEqual(JSON.parse(historyResult.content[0].text).client,name);
            assert.ok(list.tools.some(tool=>tool.name==='wowcube_start_workflow'));
            assert.ok(list.tools.some(tool=>tool.name==='wowcube_get_agent'));
            assert.strictEqual(list.tools.find(tool=>tool.name==='wowcube_inspect_font').annotations.readOnlyHint,true);
            assert.ok(list.tools.some(tool=>tool.name==='wowcube_verify_simulator'));
            const capture=await client.callTool({name:'wowcube_get_simulator_capture',arguments:{operationId:'test',captureId:'capture-0'}});
            assert.strictEqual(capture.content[1].type,'image');assert.strictEqual(capture.content[1].mimeType,'image/png');
            const reference=await client.callTool({name:'wowcube_get_reference',arguments:{topicId:'sdk-api'}});
            assert.ok(!reference.isError);assert.strictEqual(JSON.parse(reference.content[0].text).client,name);
            const result = await client.callTool({name:'wowcube_get_project',arguments:{}});
            assert.ok(!result.isError);
            assert.strictEqual(JSON.parse(result.content[0].text).client,name);
            const invalid = await client.callTool({name:'wowcube_build',arguments:{target:'deploy'}});
            assert.strictEqual(invalid.isError,true);
            assert.strictEqual(calls.length,clients.length*4);
        }
        const connection = await bridge.register(path.join(temporary,'connections'),project,'test');
        const descriptor = JSON.parse(fs.readFileSync(connection.descriptor,'utf8'));
        assert.deepStrictEqual(await bridge.diagnostics(connection),{active:true,runtimeCurrent:true});
        fs.writeFileSync(connection.descriptor,JSON.stringify({...descriptor,token:'not-the-current-token'}));
        assert.strictEqual((await bridge.diagnostics(connection)).active,false);
        fs.writeFileSync(connection.descriptor,JSON.stringify(descriptor));
        assert.strictEqual((await bridge.diagnostics()).active,false);
        const raw = (headers,body) => new Promise((resolve,reject) =>
        {
            const request = http.request({hostname:'127.0.0.1',port:descriptor.port,path:'/tools',method:'POST',headers},response => {response.resume();response.on('end',()=>resolve(response.statusCode));});
            request.on('error',reject);request.end(body);
        });
        assert.strictEqual(await raw({},'{}'),401);
        assert.strictEqual(await raw({origin:'https://untrusted.example',authorization:'Bearer '+descriptor.token},'{}'),403);
        assert.strictEqual(await raw({authorization:'Bearer '+descriptor.token},JSON.stringify({name:'wowcube_get_project',arguments:{project:'/other'}})),400);
        await bridge.unregister(connection);
        assert.strictEqual((await bridge.diagnostics(connection)).active,false);
        await assert.rejects(callBridge(connection.descriptor,{name:'wowcube_get_project'}),/ENOENT/);
        // Exercise actual cancellation of a process and the descendant it created.
        const pidFile = path.join(temporary,'child-pid');
        controller = new AbortController();
        const childScript = 'process.on("SIGTERM",()=>{});require("fs").writeFileSync(process.argv[1],String(process.pid));setInterval(()=>{},1000)';
        const script = 'require("child_process").spawn(process.execPath,["-e",'+JSON.stringify(childScript)+',process.argv[1]],{stdio:"ignore"});setInterval(()=>{},1000)';
        const build = runBuildProcess(process.execPath,['-e',script,pidFile],{},()=>{},controller.signal);
        void build.catch(()=>{});
        for(let i=0;i<100 && !fs.existsSync(pidFile);i++) {await new Promise(resolve=>setTimeout(resolve,20));}
        assert.ok(fs.existsSync(pidFile),'child should have started');
        const pid = Number(fs.readFileSync(pidFile,'utf8'));
        controller.abort();await assert.rejects(build,/cancelled/);
        for(let i=0;i<100;i++)
        {
            try {process.kill(pid,0);} catch(error) {if(error.code==='ESRCH') {break;}throw error;}
            await new Promise(resolve=>setTimeout(resolve,20));
        }
        assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');
        console.log('MCP SDK handshake, tool round trip, authentication, isolation and process cancellation tests passed.');
    }
    finally
    {
        controller?.abort();
        await Promise.all(clients.map(client=>client.close()));
        await bridge.close();
        fs.rmSync(temporary,{recursive:true,force:true});
    }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
