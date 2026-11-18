const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const {KnowledgeBase}=require('../../out/ai/KnowledgeBase');
const {AgentCatalog}=require('../../out/ai/AgentCatalog');
const {contentPath,devkitContentPaths,parseContentJson}=require('../../out/ai/DevkitContent');
const {sha256Lf}=require('../../out/ai/ReferenceDigest');
const {createDevkitAIContent}=require('./aiContentFixture');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
async function run(){
 const temp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wowcube-ai-portability-')));
 const devkit=path.join(temp,'Development Kit Ω with spaces'),extension=path.join(temp,'Installed Extension');
 const write=(file,bytes)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);};
 const json=(file,value)=>write(file,'\uFEFF'+JSON.stringify(value,null,2).replace(/\n/g,'\r\n'));
 try{
  for(const root of ['C:\\Program Files\\WOWCube Development Kit','D:\\开发\\Devkit','\\\\server\\share\\WOWCube Development Kit']){
   assert.equal(devkitContentPaths(root,path.win32).agents,path.win32.join(root,'agents'));
   assert.equal(contentPath(root,'sdk/0.100\\c/octavios',path.win32),path.win32.join(root,'sdk','0.100','c','octavios'));
  }
  for(const relative of ['../secret','..\\secret','a/../../secret','C:\\secret','C:secret','file:stream','\\\\host\\share\\secret','/secret','\\secret','a\0b']){
   assert.throws(()=>contentPath(temp,relative),/Invalid/);
   assert.throws(()=>contentPath('C:\\Devkit',relative,path.win32),/Invalid/);
  }
  assert.throws(()=>devkitContentPaths('C:relative',path.win32),/absolute/);
  const lf='// reviewed UTF-8 Ω\nint value = 1;\n',crlf=lf.replace(/\n/g,'\r\n');
  const schema='schemas/wowcubeapp-resources.schema.json';write(path.join(extension,schema),'{}');
  const {agents}=createDevkitAIContent(devkit,extension);
  const agentCatalog=new AgentCatalog(devkit),before=(await agentCatalog.list(true)).definitionFingerprint;
  json(path.join(devkit,'agents/catalog.json'),agents);
  assert.equal((await agentCatalog.list(true)).definitionFingerprint,before,'JSON BOM/formatting cannot invalidate agent roles');
  const source=(base,relative)=>({base,path:relative,sha256:hash(lf),sha256Lf:sha256Lf(Buffer.from(lf))});
  const catalog={schemaVersion:1,profiles:{},topics:[{id:'shared',title:'Shared',summary:'Portable authority',scope:'extension',file:'shared\\reference.md',sources:[source('extension','media\\validator.js')]}]};
  write(path.join(extension,'media/validator.js'),crlf);write(path.join(devkit,'knowledge/shared/reference.md'),'Reference\r\n');
  for(const version of ['0.98','0.100']){
   const sources=[source('sdk','engine\\api.h')];
   catalog.profiles[version]={features:{localRandom:version==='0.100'},sources,simulator:{protocol:'wowcube-line-v1',platforms:['darwin','win32'],sources}};
   catalog.topics.push({id:'sdk-'+version,title:version,summary:version,scope:'sdk',variants:{[version]:{file:version+'.md',sources}}});
   write(path.join(devkit,'sdk',version,'c/octavios/engine/api.h'),crlf);write(path.join(devkit,'knowledge',version+'.md'),version+'\r\n');
  }
  const save=()=>json(path.join(devkit,'knowledge/catalog.json'),catalog);save();
  for(const version of ['0.98','0.100']){
   const kb=new KnowledgeBase(extension,{devkitPath:devkit,version});
   const sdk=await kb.context({sdkVersion:version});assert(sdk.supported);assert.equal(sdk.sources[0].sha256,hash(crlf));assert.equal(sdk.sources[0].matchedBy,'sha256-lf');
   assert((await kb.get({},'shared')).available);assert((await kb.get({},'sdk-'+version)).available);
   assert((await kb.simulator({})).platforms.includes('win32'));
   assert.equal((await kb.get({sdkVersion:version==='0.98'?'0.100':'0.98'},'sdk-'+version)).available,false);
   const file=path.join(devkit,'sdk',version,'c/octavios/engine/api.h');write(file,crlf.replace('= 1','= 2'));
   assert.equal((await kb.context({})).profileStatus,'unverified-installation','Real source edits must fail closed');write(file,crlf);
   const ref=catalog.profiles[version].sources[0];delete ref.sha256Lf;save();
   assert.equal((await kb.context({})).profileStatus,'unverified-installation','Legacy byte-only digests remain strict');
   write(file,lf);assert((await kb.context({})).supported);ref.sha256Lf=sha256Lf(Buffer.from(lf));save();
   write(file,Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(lf)]));assert.equal((await kb.context({})).supported,false,'Do not normalize source BOMs');
   write(file,lf.replace(/\n/g,'\r'));assert.equal((await kb.context({})).supported,false,'Do not normalize bare CR');write(file,crlf);
   ref.sha256=hash(crlf);save();write(file,lf);assert.equal((await kb.context({})).sources[0].matchedBy,'sha256-lf','CRLF-reviewed text also accepts LF installs');
  }
  assert.equal(sha256Lf(Buffer.from([0xff,0x0d,0x0a])),undefined);assert.equal(sha256Lf(Buffer.from('binary\0\r\n')),undefined);
  const kb=new KnowledgeBase(extension,{devkitPath:devkit,version:'0.100'});
  write(path.join(extension,'media/validator.js'),crlf+'// changed\r\n');assert.equal((await kb.get({},'shared')).available,false);
  // Binary authority bytes never acquire line-ending equivalence.
  const binary=Buffer.from('binary\0\r\n');const binaryPath=path.join(extension,'media/binary.dat');write(binaryPath,binary);
  catalog.topics[0].sources=[{base:'extension',path:'media/binary.dat',sha256:hash(binary),sha256Lf:hash(Buffer.from('binary\0\n'))}];save();
  assert((await kb.get({},'shared')).available);write(binaryPath,Buffer.from('binary\0\n'));assert.equal((await kb.get({},'shared')).available,false);
  if(process.env.WOWCUBE_TEST_DEVKIT){
   // Exercise the real distribution from new native paths with CRLF text, no SDK build/tool execution.
   const original=process.env.WOWCUBE_TEST_DEVKIT,repo=path.resolve(__dirname,'../..');
   const relocated=path.join(temp,'Relocated Devkit Ω'),installedExtension=path.join(temp,'Relocated Extension Ω');
   const realCatalog=parseContentJson(fs.readFileSync(path.join(original,'knowledge/catalog.json'))),refs=[];
   function collect(x){if(Array.isArray(x))x.forEach(collect);else if(x&&typeof x==='object'){if(x.base&&x.path)refs.push(x);Object.values(x).forEach(collect);}}
   collect(realCatalog);
   for(const folder of ['agents','knowledge'])fs.cpSync(path.join(original,folder),path.join(relocated,folder),{recursive:true});
   for(const folder of ['agents','knowledge']){
    const file=path.join(relocated,folder,'catalog.json');json(file,parseContentJson(fs.readFileSync(file)));
   }
   const seen=new Set();
   for(const ref of refs)for(const version of (ref.base==='sdk'?['0.98','0.100']:[''])){
    const from=ref.base==='sdk'?contentPath(path.join(original,'sdk',version,'c/octavios'),ref.path):contentPath(repo,ref.path);
    const to=ref.base==='sdk'?contentPath(path.join(relocated,'sdk',version,'c/octavios'),ref.path):contentPath(installedExtension,ref.path);
    if(seen.has(to)||!fs.existsSync(from))continue;seen.add(to);
    const bytes=fs.readFileSync(from),normalized=sha256Lf(bytes);
    // Only opt-in reviewed text gets converted. Legacy entries and binary bytes stay untouched.
    write(to,ref.sha256Lf&&normalized?bytes.toString('utf8').replace(/\r\n/g,'\n').replace(/\n/g,'\r\n'):bytes);
   }
   assert((await new AgentCatalog(relocated).load()).agents.length>0);
   for(const version of ['0.98','0.100']){
    const moved=new KnowledgeBase(installedExtension,{devkitPath:relocated,version});
    const topics=(await moved.list({sdkVersion:version})).topics;assert(topics.length>0);
    for(const topic of topics){const ref=await moved.get({},topic.id);assert(ref.available,version+': '+topic.id+': '+ref.reason);assert(ref.sources.every(source=>source.path.startsWith(temp)));}
    assert.equal((await moved.simulator({})).protocol,'wowcube-line-v1');
   }
   console.log('Installed distribution passed relocated BOM/CRLF loading for every topic in SDK 0.98 and 0.100.');
  }
  console.log('AI portability passed: native filesystem loading, Unicode/spaces, Windows drive/UNC/separators, confinement, agent JSON BOM/CRLF, SDK 0.98/0.100 and explicit UTF-8 LF digests; byte citations and real-drift rejection preserved.');
 }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
