import * as crypto from 'crypto';
import {parse as parseToml, stringify as stringifyToml} from 'smol-toml';

export interface ConnectionGuide {surface:string; trust:string; tools:string; waiting:string;}

export interface AssistantAdapter
{
    id:string;
    label:string;
    extensionId:string;
    executable:string;
    configFile:string;
    format:'toml' | 'json';
    setupUrl:string;
    diagnosticProvider?:'codex-config' | 'claude-code';
    connectionGuide?:ConnectionGuide;
    extensionGuide?:ConnectionGuide;
    extensionSetupUrl?:string;
    desktopApps?:{bundle:string; label:string; cliPaths:string[]; requireCli?:boolean}[];
}

export const connectionDisplayName = 'WOWCube Development Kit';

/** Only connection setup knows which assistant is being used. */
export const assistants:AssistantAdapter[] = [
    {id:'codex', diagnosticProvider:'codex-config', label:'Codex', extensionId:'openai.chatgpt', executable:'codex',
        configFile:'.codex/config.toml', format:'toml', setupUrl:'https://developers.openai.com/codex/ide/',
        desktopApps:[
            {bundle:'Codex.app', label:'Codex desktop app', cliPaths:['Contents/Resources/codex','Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex']},
            {bundle:'ChatGPT.app', label:'Codex in the ChatGPT desktop app', requireCli:true,
                cliPaths:['Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex']}
        ]},
    {id:'claude', diagnosticProvider:'claude-code', label:'Claude Code', extensionId:'anthropic.claude-code', executable:'claude',
        configFile:'.mcp.json', format:'json', setupUrl:'https://code.claude.com/docs/en/desktop',
        extensionSetupUrl:'https://code.claude.com/docs/en/vs-code',
        extensionGuide:{
            surface:'the Claude Code panel in VS Code',
            trust:'Enable the Claude Code extension and sign in if needed. Approve this project’s WOWCube MCP server when Claude prompts.',
            tools:'Start a new Claude Code conversation in this exact project folder to load .mcp.json. Use /mcp in the Claude panel to inspect or reconnect WOWCube if needed. No separate CLI installation is required.',
            waiting:'Waiting for Claude Code to use the WOWCube tools… Keep this project open in VS Code. The desktop app and VS Code extension share this connection; either can verify it.'
        },
        desktopApps:[{bundle:'Claude.app',label:'Claude desktop app (Code tab)',cliPaths:[]}],
        connectionGuide:{
            surface:'Claude desktop’s Code tab, in a local session',
            trust:'Allow access to this project if Claude asks. Approve the project’s WOWCube MCP server when prompted.',
            tools:'Use the original project folder, not a separate worktree or cloud session. If a session was already open, start a new local session on this folder to load .mcp.json.',
            waiting:'Waiting for Claude Code to use the WOWCube tools… Keep this project open in VS Code. If the Code tab shows “Get Claude Code”, enable Claude Code access in your account first.'
        }}
];

export interface ConnectionCommand {command:string; args:string[]; env:Record<string,string>;}
const begin = '# BEGIN WOWCube SDK managed MCP connection';
const end = '# END WOWCube SDK managed MCP connection';

function canonical(value:unknown):string
{
    if(Array.isArray(value)) { return '['+value.map(canonical).join(',')+']'; }
    if(value && typeof value === 'object')
    {
        return '{'+Object.keys(value).sort().map(key => JSON.stringify(key)+':'+canonical((value as Record<string,unknown>)[key])).join(',')+'}';
    }
    return JSON.stringify(value) ?? 'undefined';
}

export function fingerprint(value:unknown):string
{
    return crypto.createHash('sha256').update(canonical(value)).digest('hex');
}

/** Ownership covers launcher/transport identity; client approval/tool preferences remain client-owned. */
export function connectionFingerprint(value:unknown):string
{
    if(!value || typeof value !== 'object' || Array.isArray(value)) { return fingerprint(value); }
    const entry = value as Record<string,unknown>;
    return fingerprint(Object.fromEntries(['type','command','args','env','url','cwd'].filter(key => entry[key] !== undefined).map(key => [key,entry[key]])));
}

function object(value:unknown):Record<string,unknown>
{
    if(!value || typeof value !== 'object' || Array.isArray(value)) { throw new Error('The assistant configuration must contain JSON/TOML objects.'); }
    return value as Record<string,unknown>;
}

export function readConnection(text:string, adapter:AssistantAdapter):unknown
{
    const root = object(text.trim() ? adapter.format === 'toml' ? parseToml(text) : JSON.parse(text) : {});
    const servers = root[adapter.format === 'toml' ? 'mcp_servers' : 'mcpServers'];
    return servers === undefined ? undefined : object(servers).wowcube;
}

/** Preserve unrelated settings and refuse to overwrite user-modified entries. */
export function editConnection(text:string, adapter:AssistantAdapter, command:ConnectionCommand | undefined,
    ownedFingerprint?:string, ownedTransportFingerprint?:string):string
{
    const root = object(text.trim() ? adapter.format === 'toml' ? parseToml(text) : JSON.parse(text) : {});
    const key = adapter.format === 'toml' ? 'mcp_servers' : 'mcpServers';
    const servers = root[key] === undefined ? {} : object(root[key]);
    const existing = servers.wowcube;
    const managed = command ? adapter.format === 'json' ? {type:'stdio', ...command} : {name:connectionDisplayName, ...command} : undefined;
    // A byte-preserving no-op can recover an orphaned entry only when its exact transport
    // already matches this project's expected private bridge. Never replace an unknown launcher.
    if(existing !== undefined && managed !== undefined && connectionFingerprint(existing) === connectionFingerprint(managed)) { return text; }
    const desired = managed ? {...(existing === undefined ? {} : object(existing)),...managed} : undefined;
    if(existing !== undefined && (!ownedFingerprint || fingerprint(existing) !== ownedFingerprint) &&
        (!ownedTransportFingerprint || connectionFingerprint(existing) !== ownedTransportFingerprint))
    {
        throw new Error('The existing wowcube connection was created or modified outside this setup. It has been preserved. Rename or remove it manually before reconnecting.');
    }
    if(existing === undefined && desired === undefined) { return text; }
    if(adapter.format === 'json')
    {
        if(desired === undefined) { delete servers.wowcube; } else { servers.wowcube = desired; }
        root[key] = servers;
        return JSON.stringify(root, null, 2)+'\n';
    }
    let updated = text;
    const start = text.indexOf(begin);
    if(existing !== undefined)
    {
        const finish = text.indexOf(end, start);
        if(start < 0 || finish < 0 || text.indexOf(begin, start+begin.length) >= 0 || text.indexOf(end, finish+end.length) >= 0)
        {
            throw new Error('The managed connection markers are missing or ambiguous. The configuration has been preserved.');
        }
        updated = text.slice(0, start)+text.slice(finish+end.length).replace(/^\r?\n/, '');
    }
    if(desired !== undefined)
    {
        updated = updated.trimEnd()+'\n\n'+begin+'\n'+stringifyToml({mcp_servers:{wowcube:desired}})+'\n'+end+'\n';
    }
    // Markers inside a TOML multiline string must never cause unrelated data loss.
    const after = object(updated.trim() ? parseToml(updated) : {});
    const afterServers = after[key] === undefined ? {} : object(after[key]);
    const beforeOthers = {...servers}; delete beforeOthers.wowcube;
    const afterOthers = {...afterServers}; delete afterOthers.wowcube;
    const beforeRoot = {...root}; delete beforeRoot[key];
    const afterRoot = {...after}; delete afterRoot[key];
    if(canonical(beforeRoot) !== canonical(afterRoot) || canonical(beforeOthers) !== canonical(afterOthers) ||
        canonical(afterServers.wowcube) !== canonical(desired))
    {
        throw new Error('Cannot safely update this TOML configuration. Its contents have been preserved.');
    }
    return updated;
}
