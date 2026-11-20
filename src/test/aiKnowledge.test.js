const assert=require('assert');
const fs=require('fs');
const os=require('os');
const path=require('path');
const crypto=require('crypto');
const Module=require('module');
const {KnowledgeBase}=require('../../out/ai/KnowledgeBase');
const {devkitContentPaths,parseContentJson}=require('../../out/ai/DevkitContent');
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');

async function run()
{
    const temporary=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-knowledge-')));
    const extension=path.join(temporary,'extension'),devkit=path.join(temporary,'devkit');
    const write=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
    const catalog={schemaVersion:1,profiles:{},topics:[
        {id:'resources',title:'Resources',summary:'Extension contract',scope:'extension',file:'resources.md',sources:[{base:'extension',path:'schema.json',sha256:hash('{}')}]},
        {id:'api',title:'App API',summary:'Selected SDK APIs',scope:'sdk',variants:{}}
    ]};
    for(const version of ['0.98','0.100'])
    {
        const content='SDK '+version+' declarations',extra='SDK '+version+' runtime';
        const source={base:'sdk',path:'engine/oct_api.h',sha256:hash(content)};
        catalog.profiles[version]={sources:[source],features:{localRandom:version==='0.100'}};
        catalog.topics[1].variants[version]={file:version+'.md',sources:[source,{base:'sdk',path:'engine/runtime.h',sha256:hash(extra)}]};
        write(path.join(devkit,'sdk',version,'c/octavios/engine/oct_api.h'),content);
        write(path.join(devkit,'sdk',version,'c/octavios/engine/runtime.h'),extra);
        write(path.join(devkit,'knowledge',version+'.md'),'Reference applies only to SDK '+version);
    }
    write(path.join(devkit,'knowledge/catalog.json'),JSON.stringify(catalog));
    write(path.join(devkit,'knowledge/resources.md'),'Use extension schema and live validation.');
    write(path.join(extension,'schema.json'),'{}');
    const selection={devkitPath:devkit,version:'0.98'};
    const kb=new KnowledgeBase(extension,selection);
    try
    {
        assert.deepStrictEqual(devkitContentPaths('C:\\Program Files\\WOWCube Development Kit\\',path.win32),{agents:'C:\\Program Files\\WOWCube Development Kit\\agents',knowledge:'C:\\Program Files\\WOWCube Development Kit\\knowledge'});
        assert.deepStrictEqual(devkitContentPaths('/opt/WOWCube Development Kit/',path.posix),{agents:'/opt/WOWCube Development Kit/agents',knowledge:'/opt/WOWCube Development Kit/knowledge'});
        assert.throws(()=>devkitContentPaths(''),/absolute/);assert.throws(()=>devkitContentPaths('relative'),/absolute/);
        let result=await kb.get({sdkVersion:'0.98'},'api');
        assert.ok(result.available);assert.ok(result.content.endsWith('0.98'));
        assert.strictEqual(result.sdk.features.localRandom,false);
        assert.strictEqual(result.sources.at(-1).authority,'devkit');
        assert.ok(result.sources.at(-1).path.startsWith(path.join(devkit,'knowledge')));
        assert.ok(result.sources.slice(0,-1).filter(s=>s.authority==='devkit').every(s=>s.path.includes(path.join('sdk','0.98'))));
        selection.version='0.100';
        result=await kb.get({sdkVersion:'0.100'},'api');
        assert.ok(result.available);assert.ok(result.content.endsWith('0.100'));
        assert.strictEqual(result.sdk.features.localRandom,true,'0.100 must remain distinct from 0.98');
        assert.ok(result.sources.slice(0,-1).filter(s=>s.authority==='devkit').every(s=>s.path.includes(path.join('sdk','0.100'))));
        let list=await kb.list({sdkVersion:'0.98'});
        assert.strictEqual(list.sdk.profileStatus,'selection-mismatch');
        assert.strictEqual(list.topics.find(t=>t.id==='api').available,false);
        assert.strictEqual(list.topics.find(t=>t.id==='resources').available,true);
        result=await kb.get({sdkVersion:'0.98'},'api');assert.strictEqual(result.available,false);assert.ok(!('content' in result));
        for(const version of ['0.101','0.100-1','../0.98',undefined])
        {
            selection.version=version;
            result=await kb.get({},'api');assert.strictEqual(result.available,false);
            assert.ok(!('content' in result),'Unknown selections must never borrow a profile');
            assert.ok((await kb.get({},'resources')).available,'Extension contracts remain available without an SDK profile');
        }
        selection.version='0.100';
        assert.strictEqual((await kb.context({sdkVersion:0.1})).profileStatus,'invalid-project-version');
        const api=path.join(devkit,'sdk/0.100/c/octavios/engine/oct_api.h');
        fs.appendFileSync(api,' changed');
        result=await kb.get({},'api');assert.strictEqual(result.available,false);assert.strictEqual(result.sdk.profileStatus,'unverified-installation');
        fs.unlinkSync(api);
        assert.strictEqual((await kb.get({},'api')).available,false,'Missing SDK sources must not enable guidance');
        write(api,'SDK 0.100 declarations');
        fs.appendFileSync(path.join(devkit,'sdk/0.100/c/octavios/engine/runtime.h'),' changed');
        list=await kb.list({});assert.strictEqual(list.topics.find(t=>t.id==='api').available,false,'Topic-specific source drift is visible in discovery');
        write(path.join(devkit,'sdk/0.100/c/octavios/engine/runtime.h'),'SDK 0.100 runtime');
        write(path.join(extension,'schema.json'),'changed');
        assert.strictEqual((await kb.get({},'resources')).available,false,'Changed extension contracts require reference review too');
        await assert.rejects(kb.get({},'../../outside'),/Unknown reference topic/);
        // A source symlink cannot turn a curated reference into an arbitrary file reader.
        const externalDir=path.join(temporary,'outside'),external=path.join(externalDir,'outside.h');write(external,'SDK 0.100 declarations');write(path.join(externalDir,'oct_api.h'),'SDK 0.100 declarations');
        const engine=path.dirname(api),savedEngine=engine+'.saved';fs.renameSync(engine,savedEngine);fs.symlinkSync(externalDir,engine,'junction');
        result=await kb.get({},'api');assert.strictEqual(result.available,false);assert.ok(result.sdk.reason.includes('escapes'));
        fs.unlinkSync(engine);fs.renameSync(savedEngine,engine);

        // Devkit content is mandatory, even if a legacy bundled copy is present.
        write(path.join(extension,'knowledge/catalog.json'),JSON.stringify(catalog));
        fs.renameSync(path.join(devkit,'knowledge'),path.join(devkit,'knowledge.saved'));
        assert.strictEqual((await kb.context({})).profileStatus,'knowledge-unavailable');
        assert.deepStrictEqual((await kb.list({})).topics,[]);
        assert.strictEqual((await kb.get({},'resources')).available,false);
        fs.renameSync(path.join(devkit,'knowledge.saved'),path.join(devkit,'knowledge'));
        fs.renameSync(path.join(devkit,'knowledge'),path.join(devkit,'knowledge.original'));
        fs.cpSync(path.join(devkit,'knowledge.original'),externalDir,{recursive:true});
        fs.symlinkSync(externalDir,path.join(devkit,'knowledge'),'junction');
        write(path.join(extension,'schema.json'),'{}');
        assert.strictEqual((await kb.context({})).profileStatus,'knowledge-unavailable');
        fs.unlinkSync(path.join(devkit,'knowledge'));fs.renameSync(path.join(devkit,'knowledge.original'),path.join(devkit,'knowledge'));

        // The SDK snapshot used by knowledge reads never calls setting-repair getters.
        const original=Module._load;const values={'wowsdk.conf.wowsdkpath':devkit,'wowsdk.conf.wowsdkversion':'0.98'};
        Module._load=function(name,parent,isMain){if(name==='vscode')return {workspace:{getConfiguration:()=>({get:k=>values[k],update:()=>{throw Error('Read-only lookup changed settings');}})}};return original.call(this,name,parent,isMain);};
        let Configuration;try{({Configuration}=require('../../out/Configuration'));}finally{Module._load=original;}
        Configuration.getCurrentVersion=()=>{throw Error('Do not use the repairing SDK getter');};
        assert.deepStrictEqual(Configuration.getSDKSelection(),{devkitPath:devkit,version:'0.98'});
        values['wowsdk.conf.wowsdkversion']='0.100';assert.strictEqual(Configuration.getSDKSelection().version,'0.100');
        const nativePlatform=os.platform;os.platform=()=> 'win32';
        try { values['wowsdk.conf.wowsdkpath']='C:\\Program Files\\WOWCube Development Kit\\';assert.strictEqual(Configuration.getSDKSelection().devkitPath,values['wowsdk.conf.wowsdkpath']); } finally { os.platform=nativePlatform; }
        values['wowsdk.conf.wowsdkpath']=devkit;

        // Opt-in source integration check against an actual installed devkit; no builds or simulator launches.
        if(process.env.WOWCUBE_TEST_DEVKIT)
        {
            const root=path.resolve(__dirname,'../..');
            const installedCatalog=parseContentJson(fs.readFileSync(path.join(process.env.WOWCUBE_TEST_DEVKIT,'knowledge/catalog.json')));
            assert.ok(installedCatalog.topics.length>0);
            for(const version of ['0.98','0.100'])
            {
                const real=new KnowledgeBase(root,{devkitPath:process.env.WOWCUBE_TEST_DEVKIT,version});
                const simulator=await real.simulator({sdkVersion:version});assert.strictEqual(simulator.protocol,'wowcube-line-v1');assert.ok(simulator.sources.length>=7);assert.ok(simulator.sources.every(source=>source.path.includes(path.join('sdk',version))));
                const discovery=await real.list({sdkVersion:version});
                assert.strictEqual(discovery.sdk.profileStatus,'supported');assert.deepStrictEqual(discovery.topics.map(topic=>topic.id).sort(),installedCatalog.topics.map(topic=>topic.id).sort());
                for(const topic of discovery.topics)
                {
                    const reference=await real.get({sdkVersion:version},topic.id);
                    assert.ok(reference.available,version+': '+topic.id+': '+reference.reason);
                    assert.ok(reference.sources.length>0);
                }
                assert.strictEqual(discovery.sdk.features.localRandom,version==='0.100');
            }
            console.log('Installed 0.98 and 0.100 devkit source checks passed for all reference topics.');
        }
        console.log('Knowledge checks passed: exact SDK profiles, selection changes, mismatch/missing/unknown versions, source drift, confinement and read-only configuration.');
    }
    finally {fs.rmSync(temporary,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
