const assert=require('assert');
const fs=require('fs');
const os=require('os');
const path=require('path');
const {assistants}=require('../../out/ai/ConnectionConfig');
const {detectAssistant,assistantPresentation}=require('../../out/ai/AssistantDetection');

async function run()
{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-ai-detection-'));
    const applications=path.join(root,'Applications'),extensions=path.join(root,'extensions'),bin=path.join(root,'bin');
    for(const directory of [applications,extensions,bin])fs.mkdirSync(directory);
    const options={home:root,platform:'darwin',environment:{PATH:''},applicationDirectories:[applications],extensionDirectories:[extensions],executableDirectories:[bin]};
    try
    {
        let result=await detectAssistant(assistants[0],options);assert.strictEqual(result.detected,false);
        // Regression: VS Code launched from the GUI does not inherit Codex's CLI path.
        const bundled=path.join(applications,'ChatGPT.app','Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex');
        fs.mkdirSync(path.dirname(bundled),{recursive:true});fs.writeFileSync(bundled,'fixture');
        result=await detectAssistant(assistants[0],options);
        assert.strictEqual(result.detected,true);assert.strictEqual(result.installations[0].kind,'desktop');
        assert.strictEqual(result.installations[0].location,bundled);
        assert.ok(result.summary.includes('ChatGPT'));
        fs.unlinkSync(bundled);result=await detectAssistant(assistants[0],options);
        assert.strictEqual(result.detected,false,'ChatGPT without Codex is not a Codex installation');
        const installed=path.join(extensions,'openai.chatgpt-1.0.0');fs.mkdirSync(installed);
        fs.writeFileSync(path.join(installed,'package.json'),JSON.stringify({publisher:'openai',name:'chatgpt'}));
        result=await detectAssistant(assistants[0],options);
        assert.strictEqual(result.detected,true);assert.strictEqual(result.installations[0].kind,'extension');
        assert.ok(result.summary.includes('may be disabled'));
        fs.writeFileSync(path.join(installed,'package.json'),'corrupt');
        result=await detectAssistant(assistants[0],options);assert.strictEqual(result.detected,false);
        // Desktop Code tab is usable without a standalone CLI or IDE extension.
        fs.mkdirSync(path.join(applications,'Claude.app'));
        result=await detectAssistant(assistants[1],options);
        assert.strictEqual(result.detected,true);assert.strictEqual(result.installations[0].kind,'desktop');
        assert.strictEqual(result.installations[0].location,path.join(applications,'Claude.app'));
        assert.ok(result.summary.includes('Code tab'));
        assert.ok(assistantPresentation(assistants[1],result).connectionGuide.surface.includes('Code tab'));
        // Both surfaces reuse one adapter/config; prefer in-editor guidance when installed.
        const both=await detectAssistant(assistants[1],{...options,extensionAvailable:true});
        assert.ok(both.installations.some(i=>i.kind==='desktop'));
        assert.ok(assistantPresentation(assistants[1],both).connectionGuide.surface.includes('panel in VS Code'));
        assert.ok(assistantPresentation(assistants[1],both).setupUrl.endsWith('/vs-code'));
        const claudeExtension=path.join(extensions,'anthropic.claude-code-2.0.0');fs.mkdirSync(claudeExtension);
        fs.writeFileSync(path.join(claudeExtension,'package.json'),JSON.stringify({publisher:'anthropic',name:'claude-code'}));
        fs.rmdirSync(path.join(applications,'Claude.app'));
        const extensionOnly=await detectAssistant(assistants[1],options);
        assert.strictEqual(extensionOnly.installations.length,1);assert.strictEqual(extensionOnly.installations[0].kind,'extension');
        assert.ok(assistantPresentation(assistants[1],extensionOnly).connectionGuide.trust.includes('Enable'));
        fs.rmSync(claudeExtension,{recursive:true});
        assert.strictEqual(assistantPresentation(assistants[0],both).connectionGuide,assistants[0].connectionGuide);
        fs.writeFileSync(path.join(bin,'claude'),'fixture');
        result=await detectAssistant(assistants[1],options);assert.strictEqual(result.installations[0].kind,'cli');
        fs.unlinkSync(path.join(bin,'claude'));fs.writeFileSync(path.join(bin,'claude.cmd'),'fixture');
        result=await detectAssistant(assistants[1],{...options,platform:'win32'});assert.strictEqual(result.detected,true);
        result=await detectAssistant(assistants[1],{...options,extensionAvailable:true});assert.strictEqual(result.installations[0].kind,'extension');
        assert.ok(result.summary.includes('available in this window'));
        console.log('Assistant detection passed: GUI PATH, bundled Codex, inactive extensions, invalid manifests and Windows launchers.');
    }
    finally {fs.rmSync(root,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
