// Browser integration: setup, restored connection, live sidebar and shared wizard styling.
const fs=require('fs'),path=require('path'),assert=require('assert'),Module=require('module');
const {chromium}=require('playwright');
const original=Module._load,uri=file=>({fsPath:file,toString:()=>file});
Module._load=function(name,parent,isMain){if(name==='vscode')return {Uri:{joinPath:(base,...parts)=>uri(path.join(base.fsPath,...parts))}};return original.call(this,name,parent,isMain);};
const {AISetupPanel}=require('../../out/ai/AISetupPanel'),{AIViewProvider}=require('../../out/ai/AIViewProvider');Module._load=original;
const model={project:{path:'/Projects/Orbit',name:'Orbit'},assistants:[
 {id:'codex',label:'Codex',configFile:'.codex/config.toml',detection:{detected:true,summary:'Codex found',installations:[]}},
 {...require('../../out/ai/ConnectionConfig').assistants.find(a=>a.id==='claude'),detection:{detected:false,summary:'No installation found',installations:[]}}
],connections:[]};
const webview={cspSource:'test:',asWebviewUri:value=>value.toString()};
const theme=':root{--vscode-font-family:Arial;--vscode-font-size:13px;--vscode-editor-background:white;--vscode-foreground:#333;--vscode-button-background:#007acc;--vscode-button-foreground:white;--vscode-button-hoverBackground:#0062a3;--vscode-input-background:white;--vscode-input-foreground:#333;--vscode-input-border:#ccc;}';
function documentHtml(sidebar=false,initial=model){
 let html=sidebar?new AIViewProvider(uri('/extension')).html(webview):new AISetupPanel({extensionUri:uri('/extension')},async()=>{},async()=>{}).html(webview);
 html=html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,'').replace(/<link[^>]*>/g,'');
 const boot=`window.model=${JSON.stringify(initial)};window.sent=[];window.emit=data=>window.dispatchEvent(new MessageEvent('message',{data}));window.emitState=()=>window.emit({type:'state',state:window.model});window.acquireVsCodeApi=()=>({postMessage:message=>{window.sent.push(message);if(message.type==='ready')setTimeout(window.emitState,0);else if(message.type==='connect')setTimeout(()=>{window.model.connections=[{project:message.project,client:message.client,access:message.access,phase:'configured',status:'Configured'}];window.emitState();window.emit({type:'busy',busy:false});},20);}});`;
 html=html.replace(/<script nonce="[^"]+" src="[^"]+"><\/script>/,'<script>'+boot+'</script><script>'+fs.readFileSync(path.resolve('media',sidebar?'aiview.js':'aisetup.js'),'utf8')+'</script>');
 return html.replace('</head>','<style>'+theme+['reset.css','vscode.css','main.css',...(sidebar?[]:['aisetup.css'])].map(f=>fs.readFileSync(path.resolve('media',f),'utf8')).join('\n')+'</style></head>');
}
async function run(){
 const browser=await chromium.launch({headless:true,...(process.env.WOWCUBE_BROWSER?{executablePath:process.env.WOWCUBE_BROWSER}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:780}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent(documentHtml());await page.waitForSelector('#setup',{state:'visible'});
  assert.strictEqual(await page.locator('#connect').isDisabled(),true);
  assert.strictEqual(await page.locator('select').count(),1);
  assert.strictEqual(await page.locator('.badge').count(),0);
  assert.strictEqual(await page.locator('#access').inputValue(),'edit');
  assert.strictEqual(await page.locator('#workflow, #copy-folder, #copy').count(),0);
  await page.locator('.assistant').filter({hasText:'Codex'}).click();
  assert.strictEqual(await page.locator('#installation').isVisible(),false);
  await page.locator('#connect').click();await page.waitForSelector('#connection-summary',{state:'visible'});
  assert.strictEqual(await page.locator('#assistant-choice').isVisible(),false);
  assert.strictEqual(await page.locator('#connect').isVisible(),false);
  assert.ok((await page.locator('#setup-status').textContent()).includes('connection in progress'));
  assert.strictEqual(await page.locator('#troubleshooting').getAttribute('open'),null);
  assert.strictEqual(await page.locator('#connection-progress').isVisible(),true);
  assert.ok((await page.locator('#progress-project').textContent()).includes('/Projects/Orbit'));
  assert.strictEqual(await page.locator('#refresh').count(),0);
  await page.evaluate(()=>{window.model.assistants[0].diagnostics={checkedAt:new Date().toISOString(),checks:[{id:'client-project-config',status:'fail',detail:'Codex does not trust this folder.',remedy:'Trust this exact project in Codex settings.'}]};window.emitState();});
  assert.ok((await page.locator('#progress-waiting').textContent()).includes('Waiting for project trust'));
  assert.strictEqual(await page.locator('#trust-help').isVisible(),true);
  assert.strictEqual(await page.locator('#connect').isVisible(),false);
  await page.evaluate(()=>{window.model.assistants[0].diagnostics.checks=[];window.emitState();});
  assert.ok((await page.locator('#progress-waiting').textContent()).includes('Waiting for your assistant to use'));
  assert.strictEqual(await page.locator('#connect').isVisible(),false);
  await page.evaluate(()=>{window.model.connections[0].phase='verified';window.emitState();});
  assert.strictEqual(await page.locator('#progress-title').textContent(),'Codex connected');
  assert.strictEqual(await page.locator('#progress-instructions').isVisible(),false);
  await page.locator('#access').selectOption('inspect');
  assert.strictEqual(await page.locator('#connect').textContent(),'SAVE ACCESS');await page.locator('#connect').click();
  await page.waitForFunction(()=>document.querySelector('#connect').hidden&&!document.querySelector('#access').disabled);
  // Reload-equivalent initial state: saved but not used in this extension session.
  await page.evaluate(()=>{window.model.connections[0].lastVerifiedAt='2026-11-16T08:00:00Z';window.model.connections[0].phase='configured';});
  const restored=await page.evaluate(()=>window.model);model.connections=restored.connections;
  await page.setContent(documentHtml());await page.waitForSelector('#connection-summary',{state:'visible'});
  assert.ok((await page.locator('#last-used').textContent()).includes('Last successful use'));
  assert.strictEqual(await page.locator('#access').inputValue(),'inspect');
  assert.strictEqual(await page.locator('#next-step').isVisible(),false);
  await page.evaluate(()=>{window.model.connections[0].phase='verified';window.emitState();});
  assert.ok((await page.locator('#last-used').textContent()).includes('this VS Code session'));
  await page.locator('#change-assistant').click();await page.locator('.assistant').filter({hasText:'Claude Code'}).click();
  assert.strictEqual(await page.locator('#installation').isVisible(),true);
  assert.strictEqual(await page.locator('#access').inputValue(),'edit');
  // Claude uses the same connect/verify flow, with Code-tab-specific guidance.
  const claudePage=await browser.newPage();await claudePage.setContent(documentHtml());
  await claudePage.locator('#change-assistant').click();
  await claudePage.locator('.assistant').filter({hasText:'Claude Code'}).click();
  await claudePage.locator('#connect').click();
  await claudePage.waitForSelector('#connection-summary',{state:'visible'});
  assert.ok((await claudePage.locator('#progress-client').textContent()).includes('Code tab'));
  assert.ok((await claudePage.locator('#progress-tools').textContent()).includes('not a separate worktree or cloud'));
  assert.ok((await claudePage.locator('#progress-waiting').textContent()).includes('Get Claude Code'));
  assert.strictEqual(await claudePage.locator('#trust-help').isVisible(),false);
  assert.strictEqual(await claudePage.locator('#connect').isVisible(),false);
  await claudePage.evaluate(()=>{window.model.connections[0].phase='verified';window.emitState();});
  assert.strictEqual(await claudePage.locator('#progress-title').textContent(),'Claude Code connected');
  assert.strictEqual(await claudePage.locator('#progress-instructions').isVisible(),false);
  const claudeState=await claudePage.evaluate(()=>{window.model.connections[0].lastVerifiedAt='2026-11-17T08:00:00Z';window.model.connections[0].phase='configured';return window.model;});
  await claudePage.setContent(documentHtml(false,claudeState));
  await claudePage.waitForSelector('#connection-summary',{state:'visible'});
  assert.strictEqual(await claudePage.locator('#progress-title').textContent(),'Claude Code connection restored');
  assert.strictEqual(await claudePage.locator('#assistant-choice').isVisible(),false);
  const claudeSide=await browser.newPage();await claudeSide.setContent(documentHtml(true,claudeState));
  await claudeSide.waitForFunction(()=>document.querySelector('#ai-summary').textContent.includes('Claude Code — connected'));
  await claudeSide.evaluate(()=>{window.model.connections[0].lastVerifiedAt=undefined;window.emitState();});
  assert.ok((await claudeSide.locator('#ai-summary').textContent()).includes('finish setup in Claude Code'));
  await claudeSide.evaluate(()=>{window.model.connections[0].phase='verified';window.emitState();});
  assert.ok((await claudeSide.locator('#ai-summary').textContent()).includes('Claude Code — connected'));
  await claudeSide.close();
  const claudeAdapter=require('../../out/ai/ConnectionConfig').assistants.find(a=>a.id==='claude');
  const {assistantPresentation}=require('../../out/ai/AssistantDetection');
  const extensionState=JSON.parse(JSON.stringify(claudeState));
  const target=extensionState.assistants.find(a=>a.id==='claude');
  target.detection={detected:true,summary:'Claude Code extension available in this window',installations:[{kind:'extension'},{kind:'desktop'}]};
  Object.assign(target,assistantPresentation(claudeAdapter,target.detection));
  extensionState.connections[0].lastVerifiedAt=undefined;
  await claudePage.setContent(documentHtml(false,extensionState));
  await claudePage.waitForSelector('#connection-progress',{state:'visible'});
  assert.ok((await claudePage.locator('#progress-client').textContent()).includes('panel in VS Code'));
  assert.ok((await claudePage.locator('#progress-tools').textContent()).includes('/mcp'));
  assert.ok((await claudePage.locator('#progress-waiting').textContent()).includes('share this connection'));
  assert.strictEqual(await claudePage.locator('#connect').isVisible(),false);
  assert.strictEqual(await claudePage.locator('.assistant').count(),2,'No duplicate provider card');
  await claudePage.evaluate(()=>{window.model.connections[0].phase='verified';window.emitState();});
  assert.strictEqual(await claudePage.locator('#progress-title').textContent(),'Claude Code connected');
  await claudePage.close();
  await page.locator('.assistant').filter({hasText:'Codex'}).click();assert.strictEqual(await page.locator('#access').inputValue(),'inspect');
  // Errors and genuine blockers expose recovery, without hiding saved connection identity.
  await page.evaluate(()=>{window.model.connections[0].phase='failed';window.model.connections[0].error='Bridge unavailable';window.emitState();});
  assert.strictEqual(await page.locator('#connection-progress').isVisible(),true);
  assert.strictEqual(await page.locator('#connect').isVisible(),true);
  assert.strictEqual(await page.locator('#connect').textContent(),'RECONNECT CODEX');
  await page.evaluate(()=>window.emit({type:'error',message:'Settings were edited elsewhere.'}));
  assert.strictEqual(await page.locator('#message').getAttribute('role'),'alert');
  // Shared visual components, including hover styles, come from main.css.
  await page.locator('#change-assistant').click();
  await page.evaluate(()=>{const ref=document.createElement('div');ref.innerHTML='<div class="item selected" id="reference-item">Reference</div><button class="open-wizard-button" id="reference-button">Reference</button><button id="reference-generate" style="height:40px;width:100%;max-width:none">GENERATE NEW PROJECT</button><select class="selector" id="reference-select"><option>Reference</option></select>';ref.style.cssText='position:fixed;left:-5000px';document.body.append(ref);});
  const styles=await page.evaluate(()=>{
   const eq=(a,b,props)=>props.every(p=>getComputedStyle(document.querySelector(a))[p]===getComputedStyle(document.querySelector(b))[p]);
   return {item:eq('.assistant.selected','#reference-item',['backgroundColor','color','borderColor','padding']),button:[...document.querySelectorAll('button')].every(b=>b.id==='connect' || b.id==='reference-generate' || b.classList.contains('open-wizard-button')) && eq('#connect','#reference-generate',['backgroundColor','color','padding','borderRadius','height','maxWidth']),select:eq('#access','#reference-select',['backgroundColor','color','height','fontSize'])};
  });assert.ok(Object.values(styles).every(Boolean),JSON.stringify(styles));
  for(const width of [380,1000]){
   await page.setViewportSize({width,height:780});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No page horizontal overflow');
  }
  await page.setViewportSize({width:1000,height:780});
  await page.evaluate(()=>{window.model.connections[0].phase='verified';window.model.connections[0].error=undefined;window.emitState();document.querySelector('#troubleshooting').open=false;});
  await page.locator('.assistant').filter({hasText:'Codex'}).click();
  if(process.env.WOWCUBE_AI_SCREENSHOT)await page.screenshot({path:process.env.WOWCUBE_AI_SCREENSHOT});
  const side=await browser.newPage();await side.setContent(documentHtml(true));await side.waitForFunction(()=>document.querySelector('#setup-ai').textContent==='Manage connection');
  assert.ok((await side.locator('#ai-summary').textContent()).includes('Codex — connected'));
  await side.evaluate(()=>{window.model.connections[0].lastVerifiedAt=undefined;window.model.connections[0].phase='configured';window.emitState();});
  assert.ok((await side.locator('#ai-summary').textContent()).includes('finish setup in Codex'));
  await side.evaluate(()=>{window.model.connections[0].phase='verified';window.emitState();});
  assert.ok((await side.locator('#ai-summary').textContent()).includes('Codex — connected'));
  await side.evaluate(()=>{window.model.connections[0].phase='failed';window.emitState();});assert.ok((await side.locator('#ai-summary').textContent()).includes('needs attention'));
  await side.evaluate(()=>{window.model.connections=[];window.emitState();});assert.strictEqual(await side.locator('#setup-ai').textContent(),'Connect assistant');
  assert.strictEqual(await side.locator('button').count(),1);assert.deepStrictEqual(errors,[]);
  console.log('Simplified AI setup, restore, live status, access, recovery, sidebar and shared-style browser checks passed.');
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
