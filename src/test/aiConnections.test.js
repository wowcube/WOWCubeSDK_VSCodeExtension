const assert = require('assert');
const {parse} = require('smol-toml');
const {assistants,editConnection,readConnection,fingerprint,connectionFingerprint} = require('../../out/ai/ConnectionConfig');
const {validateTool} = require('../../out/ai/ToolCatalog');
const {Operations} = require('../../out/ai/Operations');

async function run()
{
    assert.doesNotThrow(() => fingerprint(undefined), 'Removed connection entries should produce a repair status, not an internal hash error.');
    const command = {command:'/Applications/Code With Spaces/Code',args:['/extension/out/ai/McpStdio.js','--connection','/private/connection.json'],env:{ELECTRON_RUN_AS_NODE:'1'}};
    for(const adapter of assistants)
    {
        const initial = adapter.format === 'toml' ? '# keep this comment\nmodel = "existing-model"\n[mcp_servers.other]\ncommand = "other"\n' : JSON.stringify({unrelated:42,mcpServers:{other:{command:'other'}}});
        const configured = editConnection(initial,adapter,command);
        const entry = readConnection(configured,adapter);
        assert.strictEqual(entry.command,command.command);
        assert.deepStrictEqual(entry.args,command.args);
        const owned = fingerprint(entry);
        assert.strictEqual(editConnection(configured,adapter,command,owned),configured);
        const changed = {...command,args:[...command.args,'new-argument']};
        const updated = editConnection(configured,adapter,changed,owned);
        assert.ok(readConnection(updated,adapter).args.includes('new-argument'));
        assert.throws(() => editConnection(updated,adapter,command,owned),/preserved/);
        const removed = editConnection(updated,adapter,undefined,fingerprint(readConnection(updated,adapter)));
        assert.strictEqual(readConnection(removed,adapter),undefined);
        const parsed = adapter.format === 'toml' ? parse(removed) : JSON.parse(removed);
        assert.strictEqual((parsed.mcp_servers || parsed.mcpServers).other.command,'other');
        if(adapter.format === 'toml') { assert.ok(removed.includes('# keep this comment')); assert.strictEqual(parsed.model,'existing-model'); }
        else { assert.strictEqual(parsed.unrelated,42); }
        assert.throws(() => editConnection(configured,adapter,changed),/preserved/);
        assert.throws(() => editConnection('not valid configuration',adapter,command));
    }
    // Client-owned approval metadata must survive reconnects and extension-path updates.
    for(const adapter of assistants)
    {
        const original=editConnection('',adapter,command),entry=readConnection(original,adapter);
        const options={tools:{wowcube_apply_resource_changes:{approval_mode:'approve'}},tool_timeout_sec:120};
        const withOptions=adapter.format==='toml' ? original.replace('[mcp_servers.wowcube]\n','[mcp_servers.wowcube]\ntool_timeout_sec = 120\n').replace('# END WOWCube SDK managed MCP connection','[mcp_servers.wowcube.tools.wowcube_apply_resource_changes]\napproval_mode = "approve"\n# END WOWCube SDK managed MCP connection') : JSON.stringify({mcpServers:{wowcube:{...entry,...options}}});
        const transport=connectionFingerprint(entry);
        assert.strictEqual(connectionFingerprint(readConnection(withOptions,adapter)),transport);
        assert.strictEqual(editConnection(withOptions,adapter,command),withOptions,'Orphan recovery with identical private transport must be a byte-preserving no-op');
        const moved={...command,args:['/new-extension/out/ai/McpStdio.js',...command.args.slice(1)]};
        const updated=editConnection(withOptions,adapter,moved,fingerprint(entry),transport);
        assert.deepStrictEqual(JSON.parse(JSON.stringify(readConnection(updated,adapter).tools)),options.tools);
        assert.strictEqual(readConnection(updated,adapter).tool_timeout_sec,120);
        assert.deepStrictEqual(readConnection(updated,adapter).args,moved.args);
        assert.throws(()=>editConnection(updated,adapter,command,fingerprint(entry),transport),/preserved/,'External launcher changes must still be protected');
    }
    const codex = assistants[0];
    const quoted = '["mcp_servers"."wowcube"]\ncommand = "user-command"\n';
    assert.throws(() => editConnection(quoted,codex,command),/preserved/);
    const multiline = 'note = """\n# BEGIN WOWCube SDK managed MCP connection\nDo not delete this.\n# END WOWCube SDK managed MCP connection\n"""\n';
    const configured = editConnection(multiline,codex,command);
    assert.throws(() => editConnection(configured,codex,undefined,fingerprint(readConnection(configured,codex))),/preserved/);
    assert.deepStrictEqual(validateTool('wowcube_get_project',{}),{});
    assert.throws(() => validateTool('wowcube_get_project',{project:'/other'}),/Invalid/);
    assert.throws(() => validateTool('wowcube_build',{target:'deploy',requestId:'a'}),/Invalid/);
    assert.throws(() => validateTool('wowcube_apply_resource_changes',{version:1,requestId:'a',changes:[{action:'execute',command:'bad'}]}),/Invalid/);
    assert.deepStrictEqual(validateTool('wowcube_list_reference_topics',{}),{});
    assert.deepStrictEqual(validateTool('wowcube_get_reference',{topicId:'sdk-api'}),{topicId:'sdk-api'});
    for(const args of [{topicId:'../../secrets'},{topicId:'sdk-api',sdkVersion:'0.100'},{topicId:'sdk-api',project:'/other'},{}])
        assert.throws(()=>validateTool('wowcube_get_reference',args),/Invalid/);
    assert.throws(() => validateTool('unknown',{}),/Unknown/);
    const operations = new Operations();
    let finish;
    const operation = operations.start('client-a','project','simulator',async signal => new Promise(resolve => {finish = resolve; signal.addEventListener('abort',resolve,{once:true});}));
    assert.throws(() => operations.get('client-b',operation.id),/not found/);
    assert.throws(() => operations.start('client-b','project','resources',async () => {}),/already/);
    await new Promise(resolve => setImmediate(resolve));
    operations.cancel('client-a',operation.id);
    await new Promise(resolve => setImmediate(resolve));
    assert.strictEqual(operations.get('client-a',operation.id).status,'cancelled');
    finish(); operations.dispose();
    console.log('AI configuration, schema, ownership and operation tests passed.');
}
run().catch(error => {console.error(error);process.exitCode=1;});
