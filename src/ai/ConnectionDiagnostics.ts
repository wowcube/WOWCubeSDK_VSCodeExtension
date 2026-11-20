import * as fs from 'fs';
import * as path from 'path';
import {AssistantAdapter, ConnectionCommand, fingerprint, connectionFingerprint, readConnection} from './ConnectionConfig';
import {Detection} from './AssistantDetection';
import {readCodexConfiguration, interpretCodexConfiguration} from './CodexDiagnostics';

export interface DiagnosticCheck
{
    id:string; label:string; status:'pass' | 'fail' | 'unknown'; detail:string; remedy?:string;
    action?:'clientSettings' | 'connectionFile';
}
export interface DiagnosticReport
{
    project:string; client:string; checkedAt:string; summary:'blocked' | 'verified' | 'ready' | 'incomplete'; checks:DiagnosticCheck[];
}
export interface DiagnosticOptions
{
    project:string; adapter:AssistantAdapter; detection:Detection;
    savedFingerprint?:string; savedTransportFingerprint?:string; expectedCommand?:ConnectionCommand;
    bridge:{active:boolean; runtimeCurrent:boolean}; verified:boolean;
    probe?:(executable:string, project:string) => Promise<unknown>;
}

export function withVerification(report:DiagnosticReport, verified:boolean):DiagnosticReport
{
    const checks = report.checks.filter(check => check.id !== 'assistant-session');
    const summary = checks.some(check => check.status === 'fail') ? 'blocked' : verified ? 'verified' :
        checks.some(check => check.status === 'unknown') ? 'incomplete' : 'ready';
    checks.push({id:'assistant-session',label:'Assistant session verification',status:verified ? 'pass' : 'unknown',
        detail:verified ? 'An assistant successfully inspected this connected project during this extension session.' :
            'These checks cannot inspect the folder or loaded tools of your existing assistant chat.',
        remedy:verified ? undefined : 'Use the exact project folder shown above as the assistant project’s primary folder. Start a fresh session on that folder after changing connection settings, then ask your assistant to inspect the project using the WOWCube tools. Completion is detected automatically.'});
    return {...report, checks, summary};
}

/** Shared read-only checks; assistant-specific effective-config probes live behind adapters. */
export async function diagnoseConnection(options:DiagnosticOptions):Promise<DiagnosticReport>
{
    const {project,adapter} = options;
    const checks:DiagnosticCheck[] = [{id:'project',label:'Connected project folder',status:'pass',detail:project,
        remedy:'The assistant project’s primary folder must be this exact path, not another folder with the same name.'}];
    let configured = false;
    try
    {
        const file = path.join(project,adapter.configFile),stat = await fs.promises.lstat(file);
        if(!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024*1024) { throw new Error('invalid-file'); }
        // Setup also refuses symlinked configuration directories.
        if((await fs.promises.realpath(file)) !== path.resolve(file)) { throw new Error('invalid-file'); }
        const bytes = await fs.promises.readFile(file);
        if(bytes.length > 1024*1024) { throw new Error('invalid-file'); }
        const entry = readConnection(bytes.toString('utf8'),adapter) as any;
        if(!entry) { checks.push({id:'saved-config',label:'Saved connection settings',status:'fail',detail:'No WOWCube entry is saved in this project.',remedy:'Press CONNECT to save this project’s connection settings.'}); }
        else if((!options.savedFingerprint || fingerprint(entry) !== options.savedFingerprint) && (!options.savedTransportFingerprint || connectionFingerprint(entry) !== options.savedTransportFingerprint))
        { checks.push({id:'saved-config',label:'Saved connection settings',status:'fail',detail:'The entry is not owned by this setup or has changed since it was saved.',remedy:'Review the connection file before reconnecting. Existing external edits are preserved.',action:'connectionFile'}); }
        else { configured = true; checks.push({id:'saved-config',label:'Saved connection settings',status:'pass',detail:'The project launcher matches this extension’s saved connection. Client approval and tool preferences are preserved.'}); }
    }
    catch(error)
    {
        checks.push({id:'saved-config',label:'Saved connection settings',status:'fail',
            detail:(error as NodeJS.ErrnoException).code === 'ENOENT' ? 'No project connection file exists.' : 'The project connection file could not be safely read or parsed.',
            remedy:'Use CONNECT to create settings, or review the existing file. No file was changed.',action:'connectionFile'});
    }
    checks.push({id:'bridge',label:'VS Code bridge',status:options.bridge.active ? 'pass' : 'fail',
        detail:options.bridge.active ? 'This VS Code window owns an active bridge and its matching private connection descriptor.' : 'This window has no active matching bridge for the connection.',
        remedy:options.bridge.active ? undefined : 'Keep this project open here and use CONNECT / SAVE / RECONNECT. Close a conflicting connection in another VS Code window first.'});
    checks.push({id:'runtime',label:'Extension runtime',status:options.bridge.runtimeCurrent ? 'pass' : 'fail',
        detail:options.bridge.runtimeCurrent ? 'The loaded bridge and tool catalog match the installed files.' : 'Extension files changed after this bridge was loaded.',
        remedy:options.bridge.runtimeCurrent ? undefined : 'Run Developer: Reload Window in VS Code so the bridge and MCP process use the same tool catalog.'});
    if(configured && options.expectedCommand)
    {
        const command = options.expectedCommand;
        const exists = async (file:string) => fs.promises.stat(file).then(stat => stat.isFile(), () => false);
        const present = await exists(command.command) && await exists(command.args[0]);
        checks.push({id:'mcp-launcher',label:'MCP launcher files',status:present ? 'pass' : 'fail',
            detail:present ? 'The expected VS Code executable and extension MCP script exist.' : 'The expected VS Code executable or extension MCP script is missing.',
            remedy:present ? undefined : 'Reload/reinstall the extension as appropriate, then reconnect this project.'});
    }
    if(adapter.diagnosticProvider === 'codex-config')
    {
        let executable:string | undefined;
        for(const install of options.detection.installations)
        {
            if(!install.location || !['cli','desktop'].includes(install.kind) || /\.(cmd|bat)$/i.test(install.location)) { continue; }
            try
            {
                if(!(await fs.promises.stat(install.location)).isFile()) { continue; }
                if(process.platform !== 'win32') { await fs.promises.access(install.location,fs.constants.X_OK); }
                executable = install.location; break;
            }
            catch { /* Try another detected executable, never the project-configured command. */ }
        }
        if(executable)
        {
            try { checks.push(...interpretCodexConfiguration(await (options.probe || readCodexConfiguration)(executable,project),project,options.expectedCommand)); }
            catch { checks.push({id:'client-config',label:adapter.label+' effective configuration',status:'unknown',
                detail:'The bounded read-only configuration check did not complete. The client may be unavailable, busy, outdated, or unable to read its configuration.',
                remedy:'Check the client installation and configuration, then run diagnostics again. No sign-in or trust changes were attempted.'}); }
        }
        else { checks.push({id:'client-config',label:adapter.label+' effective configuration',status:'unknown',
            detail:'No executable was found for the read-only Codex configuration check. An installed IDE extension alone is not enough for this diagnostic.',
            remedy:'You can still use the existing assistant connection. Compare its project folder and connection settings manually, or install the official Codex CLI to enable this check.'}); }
    }
    else if(adapter.diagnosticProvider === 'claude-code')
    {
        // Desktop Code sessions load .mcp.json without a standalone CLI. Only a tool
        // round trip confirms session approval and loading; never infer those from installation.
        checks.push({id:'client-config',label:'Claude Code session approval',status:'unknown',
            detail:'The project connection uses .mcp.json, shared by the Claude Code VS Code extension, desktop local Code sessions and CLI. Installation detection does not confirm account access or session approval.',
            remedy:'Open the exact project folder in Claude Code’s VS Code panel or a desktop local Code session, approve the WOWCube server if prompted, and ask Claude to inspect the project using WOWCube tools. Other client settings or organization policies may affect loading; completion is detected automatically. Verification identifies the shared Claude Code connection, not which interface made the request.'});
    }
    else { checks.push({id:'client-config',label:adapter.label+' effective configuration',status:'unknown',
        detail:'An effective-configuration diagnostic adapter is not implemented for this assistant yet.',remedy:'Compare the assistant project folder and loaded MCP tools manually.'}); }
    return withVerification({project,client:adapter.id,checkedAt:new Date().toISOString(),summary:'incomplete',checks},options.verified);
}
