const assert=require('assert'),fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
const {SimulatorVerification,parseSimulatorInfo}=require('../../out/ai/SimulatorVerification');
const {validateTool}=require('../../out/ai/ToolCatalog');
const {pngHeader}=require('./fontFixture');
async function run(){
 assert.deepStrictEqual(parseSimulatorInfo('ok info 42 1280 720  TEST1234',42,'app',' TEST1234'),{width:1280,height:720});
 assert.deepStrictEqual(parseSimulatorInfo('ok info 42 1280 720 app TEST1234',42,'app'),{width:1280,height:720});
 assert.throws(()=>parseSimulatorInfo('ok info 42 1280 720 app OTHER',42,'app',' TEST1234'),/identity/);
 assert.throws(()=>parseSimulatorInfo('ok info 43 1280 720 app TEST1234',42,'app'),/identity/);
 for(const steps of [[{action:'wait',milliseconds:10001}],[{action:'twist',twistId:24}],[{action:'tap',x:1.1,y:0}],[{action:'capture',path:'/outside'}],Array(9).fill({action:'shake'})])assert.throws(()=>validateTool('wowcube_verify_simulator',{requestId:'test',steps}));
 validateTool('wowcube_verify_simulator',{requestId:'valid-wait',steps:[{action:'wait',milliseconds:5000}]});
 if(process.platform==='win32'){console.log('Simulator schema checks passed; native POSIX fixture is not run on Windows.');return;}
 const temporary=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-sim-verification-'))),project=path.join(temporary,'project'),app=path.join(project,'app'),sdk=path.join(temporary,'sdk'),storage=path.join(temporary,'storage');
 for(const dir of [path.join(app,'bin'),path.join(app,'build-sim'),sdk])fs.mkdirSync(dir,{recursive:true});
 const executable=path.join(app,'bin/app_project'),built=path.join(app,'build-sim/octavios_sim'),pidfile=path.join(temporary,'pid');
 const cache=path.join(app,'build-sim/CMakeCache.txt'),correctCache='CMAKE_HOME_DIRECTORY:INTERNAL='+sdk+'\nAPP_DIR:UNINITIALIZED='+app+'\n';fs.writeFileSync(cache,correctCache);
 const fixture=mode=>`#!${process.execPath}\nconst fs=require('fs'),net=require('net');const port=Number(process.argv[process.argv.indexOf('--mcp-port')+1]);fs.writeFileSync(${JSON.stringify(pidfile)},String(process.pid));
const server=net.createServer(socket=>{let buffer='';socket.on('data',bytes=>{buffer+=bytes;const i=buffer.indexOf('\\n');if(i<0)return;const cmd=buffer.slice(0,i);if(${JSON.stringify(mode)}==='hang')return;
let reply='ok '+cmd.split(' ')[0];if(cmd.startsWith('face '))reply='ok camera 0 0';if(cmd==='info')reply='ok info '+port+' 1280 720 '+(${JSON.stringify(mode)}==='wrong'?'other':'app')+' fixture';
if(cmd.startsWith('shot ')){fs.writeFileSync(cmd.slice('shot 640 '.length),Buffer.from(${JSON.stringify(pngHeader(640,360).toString('base64'))},'base64'));reply='ok shot 640 360 1280 720';}socket.end(reply+'\\n');});});
server.listen(port,'127.0.0.1',()=>process.stderr.write('[mcp] control socket listening on 127.0.0.1:'+(${JSON.stringify(mode)}==='wrong-port'?port+1:port)+' (app)\\n'));`;
 const write=mode=>{const script=fixture(mode);fs.writeFileSync(executable,script,{mode:0o755});fs.writeFileSync(built,script);};write('normal');
 const verifier=new SimulatorVerification(storage),owner=project+'\0codex',id=n=>n.toString(16).padStart(32,'0');let builds=0,checks=0;
 const options={owner,project,appDirectory:app,sdkRoot:sdk,profile:{sdkVersion:'0.100',sdkFingerprint:'sdk',platforms:[process.platform],sources:[]},steps:[{action:'face',plane:0},{action:'capture'},{action:'twist',twistId:0},{action:'shake'},{action:'tap',x:.5,y:.5},{action:'wait',milliseconds:50}],build:async()=>{builds++;},guard:async()=>{checks++;},inputs:async()=>[{path:'src/app.h',hash:'input'}]};
 const dead=()=>{const pid=Number(fs.readFileSync(pidfile));assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH','Owned process must be gone');};
 try{
 const result=await verifier.run(id(1),options,new AbortController().signal,()=>{});
 assert.strictEqual(result.kind,'devkit-simulator-v1');assert.strictEqual(result.cleanupConfirmed,true);assert.strictEqual(result.captures.length,3);assert.ok(result.checks.some(c=>c.command==='tap 640 360'));assert.ok(checks>5);dead();
 const image=await verifier.capture(owner,id(1),'capture-0');assert.strictEqual(image.image.mimeType,'image/png');assert.strictEqual(image.sha256,crypto.createHash('sha256').update(Buffer.from(image.image.data,'base64')).digest('hex'));
 // Artifact ownership persists without the old Operations object or process.
 assert.strictEqual((await new SimulatorVerification(storage).capture(owner,id(1),'capture-0')).sha256,image.sha256);
 await assert.rejects(verifier.capture(project+'\0claude',id(1),'capture-0'));
 await assert.rejects(verifier.capture(owner,'../../outside','capture-0'),/Invalid/);
 await assert.rejects(verifier.capture(owner,id(1),'../outside'),/Invalid/);
 fs.appendFileSync(result.captures[0].path,'changed');await assert.rejects(verifier.capture(owner,id(1),'capture-0'),/changed/);
 write('wrong');await assert.rejects(verifier.run(id(2),options,new AbortController().signal,()=>{}),/identity/);dead();
 // Cancellation during startup never attaches to any port not announced by this child.
 write('wrong-port');const cancelled=new AbortController();setTimeout(()=>cancelled.abort(),200);
 await assert.rejects(verifier.run(id(3),options,cancelled.signal,()=>{}),/cancelled/);dead();
 write('hang');const hanging=new AbortController();setTimeout(()=>hanging.abort(),250);
 await assert.rejects(verifier.run(id(4),options,hanging.signal,()=>{}),/cancelled/);dead();
 write('normal');let snapshots=0;await assert.rejects(verifier.run(id(5),{...options,inputs:async()=>[{path:'src/app.h',hash:String(snapshots++)}]},new AbortController().signal,()=>{}),/Build updated project inputs/);
 fs.writeFileSync(cache,correctCache.replace(sdk,temporary));await assert.rejects(verifier.run(id(6),options,new AbortController().signal,()=>{}),/build cache/);fs.writeFileSync(cache,correctCache);
 fs.appendFileSync(executable,'\n// replacement');await assert.rejects(verifier.run(id(7),options,new AbortController().signal,()=>{}),/differs/);write('normal');
 await assert.rejects(verifier.run(id(8),{...options,build:async()=>{throw Error('Build failure');}},new AbortController().signal,()=>{}),/Build failure/);
 const moved=path.join(app,'build-sim.saved');fs.renameSync(path.join(app,'build-sim'),moved);fs.symlinkSync(moved,path.join(app,'build-sim'));
 await assert.rejects(verifier.run(id(9),options,new AbortController().signal,()=>{}),/symbolic links/);
 assert.ok(builds>=5);
 console.log('Simulator verification passed: provenance, bounded protocol/actions, captures, persistence/ownership, cancellation/cleanup, source drift and replacement rejection.');
 }finally{verifier.dispose();fs.rmSync(temporary,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
