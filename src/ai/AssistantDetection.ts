import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {AssistantAdapter} from './ConnectionConfig';

export interface Installation {kind:'extension' | 'cli' | 'desktop'; label:string; location?:string;}
export interface Detection {detected:boolean; installations:Installation[]; summary:string;}
export interface DetectionOptions
{
    home?:string; platform?:NodeJS.Platform; environment?:NodeJS.ProcessEnv;
    applicationDirectories?:string[]; extensionDirectories?:string[]; executableDirectories?:string[]; extensionAvailable?:boolean;
}

const file = (name:string) => fs.promises.stat(name).then(value => value.isFile(), () => false);
const directory = (name:string) => fs.promises.stat(name).then(value => value.isDirectory(), () => false);

/** Detection never executes an assistant, reads its credentials or infers sign-in. */
export async function detectAssistant(adapter:AssistantAdapter, options:DetectionOptions = {}):Promise<Detection>
{
    const home = options.home || os.homedir();
    const platform = options.platform || process.platform;
    const environment = options.environment || process.env;
    const installations:Installation[] = [];
    if(options.extensionAvailable) { installations.push({kind:'extension', label:adapter.label+' extension available in this window'}); }
    else
    {
        // Disabled extensions are absent from vscode.extensions in a development host.
        const roots = options.extensionDirectories || ['.vscode','.vscode-insiders','.vscode-oss','.cursor'].map(name => path.join(home,name,'extensions'));
        for(const root of roots)
        {
            const entries = await fs.promises.readdir(root, {withFileTypes:true}).catch(() => []);
            for(const entry of entries.filter(item => item.name.toLowerCase().startsWith(adapter.extensionId.toLowerCase()+'-')).slice(0,20))
            {
                const manifest = path.join(root,entry.name,'package.json');
                try
                {
                    const stat = await fs.promises.stat(manifest);
                    if(stat.size > 512*1024) { continue; }
                    const value = JSON.parse(await fs.promises.readFile(manifest,'utf8'));
                    if((value.publisher+'.'+value.name).toLowerCase() === adapter.extensionId.toLowerCase())
                    {
                        installations.push({kind:'extension', label:adapter.label+' extension installed (may be disabled in this window)', location:path.dirname(manifest)});
                        break;
                    }
                }
                catch { /* Ignore incomplete or removed installations. */ }
            }
            if(installations.some(item => item.kind === 'extension')) { break; }
        }
    }
    const directories = options.executableDirectories || [...(environment.PATH || environment.Path || '').split(platform === 'win32' ? ';' : ':'),
        ...['.local/bin','.npm-global/bin','.volta/bin','.bun/bin','.cargo/bin'].map(name => path.join(home,name))];
    if(!options.executableDirectories && platform === 'win32')
    {
        if(environment.APPDATA) { directories.push(path.join(environment.APPDATA,'npm')); }
        if(environment.LOCALAPPDATA) { directories.push(path.join(environment.LOCALAPPDATA,'Microsoft','WinGet','Links')); }
    }
    else if(!options.executableDirectories) { directories.push('/opt/homebrew/bin','/usr/local/bin'); }
    for(const root of [...new Set(directories.filter(path.isAbsolute))])
    {
        for(const suffix of platform === 'win32' ? ['.exe','.cmd','.bat',''] : [''])
        {
            const executable = path.join(root,adapter.executable+suffix);
            if(await file(executable))
            {
                installations.push({kind:'cli',label:adapter.label+' command-line tool found',location:executable});
                break;
            }
        }
        if(installations.some(item => item.kind === 'cli')) { break; }
    }
    if(platform === 'darwin')
    {
        for(const root of options.applicationDirectories || ['/Applications',path.join(home,'Applications')])
        {
            for(const application of adapter.desktopApps || [])
            {
                const bundle = path.join(root,application.bundle);
                if(!await directory(bundle)) { continue; }
                let executable:string | undefined;
                for(const relative of application.cliPaths)
                {
                    const candidate = path.join(bundle,relative);
                    if(await file(candidate)) { executable = candidate; break; }
                }
                if(application.requireCli && !executable) { continue; }
                installations.push({kind:'desktop',label:application.label+' found',location:executable || bundle});
            }
        }
    }
    return {detected:installations.length > 0,installations,
        summary:installations[0]?.label || 'No installation found in the locations checked. You can still connect an existing installation.'};
}

/** Interface guidance changes with installation; connection identity and tools stay shared. */
export function assistantPresentation(adapter:AssistantAdapter, detection:Detection)
{
    const extension = detection.installations.some(installation => installation.kind === 'extension');
    return {connectionGuide:extension ? adapter.extensionGuide || adapter.connectionGuide : adapter.connectionGuide,
        setupUrl:extension ? adapter.extensionSetupUrl || adapter.setupUrl : adapter.setupUrl};
}
