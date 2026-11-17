// Minimal generated test data; real role instructions and references ship only in the devkit.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
function createDevkitAIContent(devkit,extension) {
    const ids=['orchestrator','game-designer','technical-planner','art-director','asset-builder','developer','requirements-reviewer','sdk-reviewer','verifier'];
    const workflows={create:ids.slice(1),modify:['technical-planner','asset-builder','developer','requirements-reviewer','sdk-reviewer','verifier'],review:['requirements-reviewer','sdk-reviewer','verifier']};
    const agents={schemaVersion:1,version:'test',commonInstructions:'Fixture only',limitations:['Fixture only'],workflows,agents:ids.map(id=>({id,title:id,responsibility:'Fixture',
        requiresSdk:['developer','technical-planner','sdk-reviewer'].includes(id),requiresEdit:['asset-builder','developer'].includes(id),referenceTopics:['resource-manifest'],
        tools:id==='orchestrator'?['wowcube_get_project','wowcube_build']:['wowcube_get_project'],instructions:'Fixture role: '+id}))};
    fs.mkdirSync(path.join(devkit,'agents'),{recursive:true});fs.writeFileSync(path.join(devkit,'agents/catalog.json'),JSON.stringify(agents));
    const schema='schemas/wowcubeapp-resources.schema.json';
    const knowledge={schemaVersion:1,profiles:{},topics:[{id:'resource-manifest',title:'Resources',summary:'Fixture',scope:'extension',file:'resources.md',sources:[{base:'extension',path:schema,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(extension,schema))).digest('hex')}]}]};
    fs.mkdirSync(path.join(devkit,'knowledge'),{recursive:true});fs.writeFileSync(path.join(devkit,'knowledge/catalog.json'),JSON.stringify(knowledge));
    fs.writeFileSync(path.join(devkit,'knowledge/resources.md'),'Fixture contract: preserve stable `id` fields.');
    return {agents,knowledge};
}
module.exports={createDevkitAIContent};
