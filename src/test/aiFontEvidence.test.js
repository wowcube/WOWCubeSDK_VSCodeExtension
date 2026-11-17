const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),Module=require('module');
const {fontFixture,pngHeader}=require('./fontFixture');
const {createDevkitAIContent}=require('./aiContentFixture');
const {fingerprint}=require('../../out/ai/ConnectionConfig');
const {validateTool}=require('../../out/ai/ToolCatalog');
async function run() {
 const temporary=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-ai-font-evidence-'))),project=path.join(temporary,'project'),devkit=path.join(temporary,'devkit');fs.mkdirSync(project);
 const fixture=createDevkitAIContent(devkit,path.resolve(__dirname,'../..'));
 fixture.agents.agents.find(role=>role.id==='technical-planner').requiresSdk=false;
 fs.writeFileSync(path.join(devkit,'agents/catalog.json'),JSON.stringify(fixture.agents));
 const documents=new Map(),state=new Map();let editCount=0,binaryOpenAttempts=0;
 const uri=file=>({scheme:'file',fsPath:file,path:file});
 const vscode={Uri:{file:uri},workspace:{isTrusted:true,workspaceFolders:[{uri:uri(project)}],get textDocuments(){return [...documents.values()];},
  openTextDocument:async value=>{const file=value.fsPath;if(/\.(fnt|png)$/i.test(file)){binaryOpenAttempts++;throw Error('File seems to be binary');}
   if(!documents.has(file)){let text=fs.readFileSync(file,'utf8');const doc={uri:uri(file),version:1,isDirty:false,getText:()=>text,update:value=>{text=value;doc.version++;doc.isDirty=true;}};documents.set(file,doc);}return documents.get(file);},applyEdit:async()=>{editCount++;throw Error('Inspection must not edit');}}};
 const original=Module._load;
 Module._load=function(name,parent,isMain){
  if(name==='../DeviceDeployment')return {DeviceDeployment:{}};
        if(name==='../Providers')return {Providers:{}};
        if(name==='vscode')return vscode;
  if(name==='../Configuration')return {Configuration:{getSDKSelection:()=>({devkitPath:devkit,version:'test'})}};
  if(name==='../BuildPrerequisites')return {BuildPrerequisites:{}};
  if(name==='../ResourceStudioProvider')return {ResourceStudioProvider:class {}};
  if(name==='../WOWCubeBuildTaskProvider')return {WOWCubeBuildTaskProvider:{}};
  return original.call(this,name,parent,isMain);
 };
 let ProjectTools,ResourceBundles,ResourceTypes;try {({ProjectTools}=require('../../out/ai/ProjectTools'));({ResourceBundles,ResourceTypes}=require('../../out/ResourceBundle'));}finally{Module._load=original;}
 const tools=new ProjectTools({extensionPath:path.resolve(__dirname,'../..'),workspaceState:{get:(k,f)=>state.get(k)||f,update:async(k,v)=>state.set(k,v)}},()=>false,()=>{});
 const connection={project,client:'codex'},call=(name,args={})=>tools.execute(connection,name,validateTool(name,args));
 const bundle=ResourceBundles.create();bundle.resources.push(ResourceTypes.get('palette').create('palette','font_palette'),ResourceTypes.get('font').create('font','font_1','demo.fnt',{atlas:'override.png',paletteId:'palette'}));
 const font=fontFixture([32,65,110,127],'declared.png');fs.writeFileSync(path.join(project,'demo.fnt'),font);fs.writeFileSync(path.join(project,'override.png'),pngHeader());
 fs.writeFileSync(path.join(project,'wowcubeapp-resources.json'),JSON.stringify(bundle));fs.writeFileSync(path.join(project,'wowcubeapp-build.json'),'{}');fs.writeFileSync(path.join(project,'app.h'),'saved source');
 try {
  const inspected=await call('wowcube_inspect_font',{resourceId:'font',text:'AA\nA'});
  assert.strictEqual(inspected.format,'binary-bmfont-v3');assert.strictEqual(inspected.atlas.path,'override.png');assert.strictEqual(inspected.atlas.declaredPage,'declared.png');
  assert.strictEqual(inspected.measurement.complete,true);assert.deepStrictEqual(inspected.measurement.lineAdvances,[28,14]);assert.strictEqual(inspected.measurement.maxAdvance,28);
  assert.ok(inspected.measurement.basis.includes('Not a rendered'));assert.strictEqual(inspected.slot,1);
  assert.strictEqual((await call('wowcube_inspect_font',{resourceId:'font'})).measurement,undefined);
  const missing=await call('wowcube_inspect_font',{resourceId:'font',text:'A\u{1f600}'});assert.strictEqual(missing.measurement.complete,false);assert.strictEqual(missing.measurement.maxAdvance,null);assert.deepStrictEqual(missing.measurement.lineAdvances,[null]);assert.strictEqual(missing.measurement.missing[0].code,0x1f600);
  assert.strictEqual(binaryOpenAttempts,0);assert.strictEqual(editCount,0);
  await assert.rejects(call('wowcube_inspect_font',{resourceId:'missing'}),/font resource ID/);
  assert.throws(()=>validateTool('wowcube_inspect_font',{resourceId:'font',text:'a'.repeat(257)}));
  // Live metadata is authoritative and may use an explicitly configured atlas override.
  const resourceDoc=documents.get(path.join(project,'wowcubeapp-resources.json'));bundle.resources.find(r=>r.type==='font').fullsize=false;resourceDoc.update(JSON.stringify(bundle));
  assert.strictEqual((await call('wowcube_inspect_font',{resourceId:'font'})).fullsize,false);assert.strictEqual((await call('wowcube_inspect_font',{resourceId:'font'})).resourceDirty,true);
  fs.writeFileSync(path.join(project,'override.png'),pngHeader(64,64));await assert.rejects(call('wowcube_inspect_font',{resourceId:'font'}),/dimensions/);fs.writeFileSync(path.join(project,'override.png'),pngHeader());
  fs.writeFileSync(path.join(project,'demo.fnt'),Buffer.from('not a valid font'));await assert.rejects(call('wowcube_inspect_font',{resourceId:'font'}),/binary BMFont/);fs.writeFileSync(path.join(project,'demo.fnt'),font);
  fs.renameSync(path.join(project,'override.png'),path.join(temporary,'atlas.png'));fs.symlinkSync(path.join(temporary,'atlas.png'),path.join(project,'override.png'));
  await assert.rejects(call('wowcube_inspect_font',{resourceId:'font'}),/escapes/);fs.unlinkSync(path.join(project,'override.png'));fs.renameSync(path.join(temporary,'atlas.png'),path.join(project,'override.png'));
  const opened=await vscode.workspace.openTextDocument(uri(path.join(project,'app.h')));opened.update('unsaved source');
  const run=await call('wowcube_start_workflow',{goal:'Binary evidence test',kind:'review',requestId:'binary'});
  const report={workflowId:run.id,version:run.version,stageId:run.nextStage,verdict:'passed',reviewMode:'self',summary:'Inspected binary assets and live source',findings:[],evidence:[...inspected.evidence,{kind:'file',value:'app.h'}]};
  const result=await call('wowcube_report_workflow_stage',report);const evidence=result.stages[0].report.evidence;
  assert.strictEqual(evidence[0].hash,inspected.source.hash);assert.strictEqual(evidence[1].hash,inspected.atlas.hash);assert.strictEqual(evidence[2].hash,fingerprint('unsaved source'));
  assert.strictEqual((await call('wowcube_get_workflow',{workflowId:run.id})).status,'in-progress');
  fs.appendFileSync(path.join(project,'override.png'),'changed');assert.ok((await call('wowcube_get_workflow',{workflowId:run.id})).needsRecheck.some(reason=>reason.includes('override.png')));
  fs.unlinkSync(path.join(project,'demo.fnt'));assert.ok((await call('wowcube_get_workflow',{workflowId:run.id})).needsRecheck.some(reason=>reason.includes('demo.fnt')));fs.writeFileSync(path.join(project,'demo.fnt'),font);
  // Resource-stage binary evidence is rechecked too, not treated as an immutable planning input.
  let assets=await call('wowcube_start_workflow',{goal:'Assets',kind:'modify',requestId:'assets'});
  assets=await call('wowcube_report_workflow_stage',{...report,workflowId:assets.id,version:assets.version,stageId:'technical-planner',reviewMode:'not-applicable',evidence:[{kind:'note',value:'plan'}]});
  // Enable edit access only for the resource-stage reporting permission gate.
  tools.canEdit=()=>true;
  assets=await call('wowcube_report_workflow_stage',{...report,workflowId:assets.id,version:assets.version,stageId:'asset-builder',reviewMode:'not-applicable',evidence:[{kind:'file',value:'demo.fnt'}]});
  fs.appendFileSync(path.join(project,'demo.fnt'),'changed');assert.ok((await call('wowcube_get_workflow',{workflowId:assets.id})).needsRecheck.some(reason=>reason.includes('asset-builder')));
  // Reject oversized files, directories and escaped paths without attempting text decoding.
  const large=path.join(project,'large.png');fs.writeFileSync(large,'');fs.truncateSync(large,32*1024*1024+1);
  const big=path.join(project,'big.png');fs.writeFileSync(big,Buffer.concat([pngHeader(),Buffer.alloc(1024*1024)]));
  const fresh=await call('wowcube_start_workflow',{goal:'Limits',kind:'review',requestId:'limits'});
  const limited={...report,workflowId:fresh.id,version:fresh.version,stageId:fresh.nextStage};
  await assert.rejects(call('wowcube_report_workflow_stage',{...limited,evidence:[{kind:'file',value:'large.png'}]}),/limit/);
  fs.mkdirSync(path.join(project,'directory'));await assert.rejects(call('wowcube_report_workflow_stage',{...limited,evidence:[{kind:'file',value:'directory'}]}),/regular file/);
  await assert.rejects(call('wowcube_report_workflow_stage',{...limited,evidence:[{kind:'file',value:'../outside.png'}]}),/relative path/);
  fs.symlinkSync(path.join(temporary,'atlas.png'),path.join(project,'outside.png'));fs.writeFileSync(path.join(temporary,'atlas.png'),pngHeader());
  await assert.rejects(call('wowcube_report_workflow_stage',{...limited,evidence:[{kind:'file',value:'outside.png'}]}),/escapes/);
  const bigEvidence=await call('wowcube_report_workflow_stage',{...limited,evidence:[{kind:'file',value:'big.png'}]});assert.ok(bigEvidence.stages[0].report.evidence[0].hash.startsWith('sha256-bytes:'));
  assert.strictEqual(binaryOpenAttempts,0);assert.strictEqual(editCount,0);assert.strictEqual(fs.readFileSync(path.join(project,'app.h'),'utf8'),'saved source');
  vscode.workspace.isTrusted=false;await assert.rejects(call('wowcube_inspect_font',{resourceId:'font'}),/Trust/);
  console.log('Binary font inspection and evidence passed: shared parser, atlas override, glyphs/advances, live text, raw hashes, stale assets, limits, confinement and read-only access.');
 }finally{tools.dispose();fs.rmSync(temporary,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
