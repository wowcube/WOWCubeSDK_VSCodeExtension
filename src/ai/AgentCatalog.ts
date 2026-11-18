import {readDevkitContent,parseContentJson} from './DevkitContent';
import {fingerprint} from './ConnectionConfig';

export interface AgentDefinition {id:string; title:string; responsibility:string; requiresSdk:boolean; requiresEdit:boolean;
    referenceTopics:string[]; tools:string[]; instructions:string;}
export interface AgentDefinitions {schemaVersion:1; version:string; commonInstructions:string; limitations:string[];
    agents:AgentDefinition[]; workflows:Record<'create'|'modify'|'review',string[]>;}
const editTools = new Set(['wowcube_apply_resource_changes','wowcube_build','wowcube_cancel_operation','wowcube_verify_simulator','wowcube_upload_package']);

/** The same role contracts are served to every connected assistant. No provider API is used. */
export class AgentCatalog
{
    constructor(private devkitPath:string) {}
    public async load():Promise<AgentDefinitions>
    {
        let bytes:Buffer;
        try { bytes = (await readDevkitContent(this.devkitPath,'agents','catalog.json',256*1024)).bytes; }
        catch(error) { throw new Error('WOWCube Development Kit agents are unavailable. Install or update the agents folder in the selected devkit. '+(error instanceof Error ? error.message : String(error))); }
        const value = parseContentJson(bytes) as AgentDefinitions;
        if(value.schemaVersion !== 1 || !Array.isArray(value.agents)) { throw new Error('Unsupported agent catalog.'); }
        return value;
    }
    public async list(canEdit:boolean)
    {
        const catalog = await this.load();
        return {version:catalog.version, definitionFingerprint:fingerprint(catalog), execution:'connected-assistant', limitations:catalog.limitations,
            agents:catalog.agents.map(({instructions,...agent}) => ({...agent,tools:agent.tools.filter(tool => canEdit || !editTools.has(tool)),
                accessReady:!agent.requiresEdit || canEdit})), workflows:catalog.workflows};
    }
    public async get(id:string, canEdit:boolean, sdk:{supported:boolean; reason?:string})
    {
        const catalog = await this.load(), agent = catalog.agents.find(agent => agent.id === id);
        if(!agent) { throw new Error('Unknown agent role. Use wowcube_list_agents.'); }
        const available = !agent.requiresSdk || sdk.supported;
        return {...agent, available, reason:available ? undefined : sdk.reason,
            accessReady:!agent.requiresEdit || canEdit, tools:agent.tools.filter(tool => canEdit || !editTools.has(tool)),
            instructions:available ? catalog.commonInstructions+'\n\n'+agent.instructions : undefined,
            definitionFingerprint:fingerprint(catalog), limitations:catalog.limitations, sdk,
            outputContract:{verdict:['passed','changes-requested','blocked','not-checked'],summary:'What was done or inspected.',
                evidence:'Project-relative text or binary file paths (32 MiB limit per file) and/or owned successful build operation IDs. Binary files are hashed from saved bytes; live text edits are included.',
                findings:'Severity and description; unresolved critical/major findings cannot pass.', reviewMode:['self','independent','not-applicable']}};
    }
}
