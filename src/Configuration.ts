import * as vscode from "vscode";
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';

export enum InstallationProblem 
{
    None = 0,
    EmscriptedPresent = -1
}

export class Configuration 
{
    private static _currentDevice:any = null;
    private static _lastSetSDKPath:any = null;
    private static _lastSetSDKVersion:any = null;
    private static _windowsRegistrySDKPath = '';

    private static _busyDevices:Map<string,boolean> = new Map<string,boolean>();
    private static _detectedSDKVersions:Array<string> = new Array<string>();

    private static _autoCheckForUpdates:any = null;

    public static context:any;
    
    public static getString(key:string)
    {
        var ret:string = "";
        try
        {
            const conf = vscode.workspace.getConfiguration();
            ret = conf.get(key) as string;
        }
        catch(e)
        {
            ret = "";
        }

        return ret;
    }

    public static setString(key:string, value:string)
    {
        try
        {
            vscode.workspace.getConfiguration().update(key, value,vscode.ConfigurationTarget.Global);
        }
        catch(e)
        {
        }
    }

    public static setDeviceBusy(mac:string, busy:boolean)
    {
        Configuration._busyDevices.set(mac.toLowerCase(),busy);
    }

    public static isDeviceBusy(mac:string):boolean
    {
        var b = Configuration._busyDevices.get(mac.toLowerCase());
        if(typeof(b)=== 'undefined') { return false;}

        return b;
    }

    public static isAnyDeviceBusy():boolean
    {
        return [...Configuration._busyDevices.values()].some(value => value);
    }
    public static setCurrentDevice(device:object)
    {
        try
        {
            const d = JSON.stringify(device);
            Configuration._currentDevice = device;
            Configuration.setString('wowsdk.conf.currentdevice',d);
        }
        catch(e){}
    }

    public static getCurrentDevice()
    {
        var obj = null;
        try
        {
            if(Configuration._currentDevice!==null) {return Configuration._currentDevice;}

            const d = Configuration.getString('wowsdk.conf.currentdevice');   
            obj = JSON.parse(d);
            
            if(typeof(obj.name)==='undefined' || typeof(obj.mac) === 'undefined') {obj = null;}
        }
        catch(e)
        {
            obj = null;
        }

        return obj;
    }

    public static async setLastDetectedDevices(devices:Array<object>):Promise<void>
    {
        await vscode.workspace.getConfiguration().update('wowsdk.conf.detecteddevices',JSON.stringify(devices),vscode.ConfigurationTarget.Global);
    }

    public static getLastDetectedDevices()
    {
        var devices:Array<object> = new Array();

            var d = Configuration.getString('wowsdk.conf.detecteddevices');
            
            try
            {
              devices = JSON.parse(d);
            }
            catch(e){}

        return devices;
    }

    public static getAutoCheckForUpdates() { var v:string = Configuration.getString('wowsdk.conf.autocheckforupdates'); if(v=="") v='1'; return v; }
    public static setAutoCheckForUpdates(value:string) { Configuration.setString('wowsdk.conf.autocheckforupdates',value);}

    public static getLastPath() { return Configuration.getString('wowsdk.conf.wizard');}
    public static setLastPath(value:string) {Configuration.setString('wowsdk.conf.wizard',value);}

    public static getLastLanguage() {return Configuration.getString('wowsdk.conf.language');}
    public static setLastLanguage(value:string) {Configuration.setString('wowsdk.conf.language',value);}

    public static getLoggingMode() 
    {
        var lm:string = Configuration.getString('wowsdk.conf.loggingmode');
         if(lm=="") lm='1'; 
         return lm;
    }
    public static setLoggingMode(value:string) 
    {
        Configuration.setString('wowsdk.conf.loggingmode',value);
    }

    public static getWDKPrivate()
    {
        var p = os.platform();
        var homedir = os.homedir();
        var json = null;

        switch(p)
        {
            case 'darwin'://mac
            {
                homedir+="/Library/WOWCube Development Kit/WDK_private";

                try
                {
                    json = JSON.parse(fs.readFileSync(homedir, 'utf-8'));
                }
                catch(e)
                {}
            }
            break;
            case 'win32': //windows
            {
                homedir+="/AppData/Local/WOWCube Development Kit/WDK_private";

                try
                {
                    json = JSON.parse(fs.readFileSync(homedir, 'utf-8'));
                }
                catch(e)
                {}
            }
            break;
            case 'linux':
            default:
            //unsupported os
            break;        
        }

        return json;
    }

    public static getWDKGlobals()
    {
        var json = null;
        try
        {
            var path = Configuration.getWOWSDKPath()+'sdk/globals';
            json = JSON.parse(fs.readFileSync(path, 'utf-8'));

            var pr = this.getWDKPrivate();

            if(pr!==null)
            {
                if(typeof pr.updateEndpoint!=='undefined')
                {
                    json.updateEndpoint = pr.updateEndpoint;
                }
            }
        }
        catch(e){}

        return json;
    }

    public static isClang():boolean
    {
        return true;
        /*
        var ret:boolean = false;
        try
        {
            var pr = this.getWDKPrivate();

            if(pr!==null)
            {
                if(typeof pr.enableClang!=='undefined')
                {
                    ret = pr.enableClang;
                }

            }
        }
        catch(e){}

        return ret;    
        */ 
    }

    public static getClangValue(param:string)
    {
        var ret = null;
        try
        {
            var pr = this.getWDKPrivate();

            if(pr!==null)
            {
                switch(param)
                {
                    case 'enable':
                        {
                            if(typeof pr.enableClang!=='undefined')
                            {
                                ret = pr.enableClang;
                            }
                        }
                    break;
                    case 'options':
                        {
                            if(typeof pr.clangOptions!=='undefined')
                            {
                                ret = pr.clangOptions;
                            }     
                        }
                    break;
                    case 'wasmOptions':
                            if(typeof pr.clangWASMOptions!=='undefined')
                            {
                                ret = pr.clangWASMOptions;
                            } 
                    break;
                    default:
                        break;
                }
            }

        }
        catch(e){}

        return ret;
    }

    public static getWOWSDKContainingFolder()
    {
        var p = os.platform();
        var path = Configuration.getWOWSDKPath();
        var folder = "/";

        switch(p)
        {
            case 'darwin'://mac
            {
                const fname = "/WOWCube Development Kit";
                var pos = path.indexOf(fname);

                folder = path.substring(0,pos);
            }
            break;
            case 'win32': //windows
            break;
            case 'linux':
            default:
            //unsupported os
            break;        
        }

        return folder;
    }

    private static windowsInstalledDevkitPath(folder:string):string
    {
        if(!folder || !path.isAbsolute(folder) || !fs.existsSync(path.join(folder, 'sdk', 'globals'))) { return ''; }
        return path.resolve(folder).replace(/\\/g, '/') + '/';
    }

    private static windowsDevkitPath(configured:string):string
    {
        const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
        return this.windowsInstalledDevkitPath(configured) ||
            this.windowsInstalledDevkitPath(this._windowsRegistrySDKPath) ||
            this.windowsInstalledDevkitPath(path.join(os.homedir(), 'WOWCube Development Kit')) ||
            this.windowsInstalledDevkitPath(path.join(programFiles, 'WOWCube Development Kit')) ||
            configured || '';
    }

    public static async getWOWSDKPathAsync():Promise<string>
    {
         var path:string = Configuration.getString('wowsdk.conf.wowsdkpath');
         var p = os.platform();

         if(p === 'win32')
         {
            const configured = this._lastSetSDKPath ?? path;
            const valid = this.windowsInstalledDevkitPath(configured);
            if(valid) { return valid; }

            const regedit = require('regedit');
            const registryKey = 'HKCU\\SOFTWARE\\WOWCube Development Kit';
            this._windowsRegistrySDKPath = await new Promise<string>(resolve =>
            {
                regedit.list(registryKey, (err:any, result:any) =>
                {
                    const value = err ? undefined : result?.[registryKey]?.values?.['']?.value;
                    resolve(typeof value === 'string' ? value : '');
                });
            });
            return this.getWOWSDKPath();
         }

         if(typeof(path)==='undefined' || path.length===0)
         {
            //try to find the SDK
            switch(p)
            {
                case 'darwin': //mac
                {
                    //if(fs.existsSync("/Applications/WOWCube Development Kit.app"))
                    //{
                        //apparently, if we get here it means there is no record in config yet, so the only option is to set a path that 
                        //we believe would be used by pervailing number of users
                        path = os.homedir()+"/WOWCube Development Kit/"; //default path
                        this.setWOWSDKPath(path);
                    //}
                }
                break;
                case 'linux':
                    path = "/";
                break;
                default:
                //unsupported os
                path = "";
                break; 
            }
         }

         return path;
    }

    public static getWOWSDKPath():string
    {
        var path:string = "";

         if(Configuration._lastSetSDKPath!==null)
         {
             path = Configuration._lastSetSDKPath;
         }
         else
         {
            path = Configuration.getString('wowsdk.conf.wowsdkpath');
         }
         
         var p = os.platform();

         if(p === 'win32') { return this.windowsDevkitPath(path); }

         if(typeof(path)==='undefined' || path.length===0)
         {
            //try to find the SDK
            switch(p)
            {
                case 'darwin': //mac
                {
                    if(fs.existsSync(os.homedir()+"/WOWCube Development Kit"))
                    {
                        path = os.homedir()+"/WOWCube Development Kit/";
                        this.setWOWSDKPath(path);
                    }
                }
                break;
                case 'linux':
                    path = "/";
                break;
                default:
                //unsupported os
                path = "";
                break; 
            }
         }

         return path;
    }

    /** Snapshot the SDK selector without repairing settings or silently selecting a newer SDK. */
    public static getSDKSelection():{devkitPath:string; version:string | undefined}
    {
        let devkitPath = Configuration._lastSetSDKPath ?? Configuration.getString('wowsdk.conf.wowsdkpath');
        if(os.platform() === 'win32')
        {
            devkitPath = this.windowsDevkitPath(devkitPath);
        }
        if(!devkitPath && os.platform() === 'darwin')
        {
            const installed = path.join(os.homedir(), 'WOWCube Development Kit');
            if(fs.existsSync(installed)) { devkitPath = installed; }
        }
        const version = Configuration._lastSetSDKVersion ?? Configuration.getString('wowsdk.conf.wowsdkversion');
        return {devkitPath:devkitPath || '', version:version || undefined};
    }

    public static getVersions():Array<string>
    {
        return Configuration._detectedSDKVersions;
    }

    public static reloadVersions()
    {
        Configuration.loadVersionFolders(Configuration.getWOWSDKPath());
    }

    private static loadVersionFolders(path:string)
    {
            //clear versions, if any
            while(Configuration._detectedSDKVersions.length > 0) 
            {
                Configuration._detectedSDKVersions.pop();
            }

            //enumerate available sdk versions, if any
            if(fs.existsSync(path)===false || fs.existsSync(path+'/sdk')===false) 
            {
                //Configuration._detectedSDKVersions.push('1.0.0');
                return; 
            }


            var dirs:string[] =  fs.readdirSync(path+'/sdk').filter(function (file) 
            {
                return fs.statSync(path+'/sdk/'+file).isDirectory();
            });

            for(var i=0;i<dirs.length;i++)
            {
                //version format is NN.NNNN-NNNN
                if(/(?<maj>\d{1,2})\.(?<min>\d{1,2})(\-(?<build>\d{1,4}))?/.test(dirs[i]))
                {
                    // Successful match
                    Configuration._detectedSDKVersions.push(dirs[i]);
                } 
            }     
            
            Configuration._detectedSDKVersions.sort();

            
    }
    
    public static getCurrentVersion()
    {
        var v:string;   

        if(Configuration._lastSetSDKVersion!==null)
        {
            v = Configuration._lastSetSDKVersion;
        }
        else
        {
           v = Configuration.getString('wowsdk.conf.wowsdkversion');
        }


        let versionFound:Boolean = false;

		for(var i=0;i<Configuration._detectedSDKVersions.length;i++)
		{
			if(versionFound===false)
			{
				if(v === Configuration._detectedSDKVersions[i])
				{
					versionFound = true;
				}
			}
		}

		if(versionFound===false)
		{
			//if current saved version is not in the list of versions present in the bundle, reset to the last (most recent) version in the list
			if(Configuration._detectedSDKVersions.length>0) v = Configuration._detectedSDKVersions[Configuration._detectedSDKVersions.length-1];
			Configuration.setCurrentVersion(v);
		}

        return v;
    }

    public static setCurrentVersion(v:string)
    {
        try
        {
            Configuration.setString('wowsdk.conf.wowsdkversion',v);
            Configuration._lastSetSDKVersion = v;
        }
        catch(e){}
    }

    public static getCC(language:string)
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
            case 'linux':
                {
                    switch(language)
                    {                 
                        case 'cpp':
                            {
                            if(this.isClang())
                                {
                                    return 'wasm32-wasip1-clang++';     
                                }
                                else
                                {
                                    return 'em++';
                                }
                            }
                        case 'rust':
                                return 'cargo';                            
                        default:
                            return '';
                    }
                }
            case 'win32': //windows
                {
                    switch(language)
                    {
                        case 'cpp':
                            {
                                if(this.isClang())
                                {
                                    return 'wasm32-wasip1-clang++.exe';
                                }
                                else
                                {
                                    return 'em++.bat';
                                }
                            }
                        case 'rust':
                            return 'cargo.exe';
                        default:
                            return '';
                    }
                }
            default:
            //unsupported os
            return '';
        }
    }
  
    public static getPawnCC()
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
            case 'linux':
                return 'pawncc';
            case 'win32': //windows
                return 'pawncc.exe';
            default:
            //unsupported os
            return 'pawncc';
        }
    }

    public static getBuilder()
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
            case 'linux':
                return 'oct-builder';
            case 'win32': //windows
                return 'oct-builder.exe';
            default:
            //unsupported os
            return 'oct-builder';
        }
    }

    public static getPaletteBuilder()
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
            case 'linux':
                return 'palette-builder';
            case 'win32': //windows
                return 'palette-builder.exe';
            default:
            //unsupported os
            return 'palette-builder';
        }
    }

    public static getResourceBuilder()
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
            case 'linux':
                return 'resource-builder';
            case 'win32': //windows
                return 'resource-builder.exe';
            default:
            //unsupported os
            return 'resource-builder';
        }
    }

    public static getOctaviosUtils()
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
            case 'linux':
                return 'utils';
            case 'win32': //windows
                return 'utils.exe';
            default:
            //unsupported os
            return 'utils';
        }
    }

    public static getEmulator()
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
            case 'linux':
                return 'WOWCube Emulator';
            case 'win32': //windows
                return 'WOWCube Emulator.exe';
            default:
            //unsupported os
            return 'WOWCube Emulator';
        }
    }

    public static getLoader()
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
                return 'wowcube-loader.app/Contents/MacOS/wowcube-loader';
            case 'linux':
                return 'wowcube-loader';
            case 'win32': //windows
                return 'wowcube-loader.exe';
            default:
            //unsupported os
            return 'wowcube-loader';
        }
    }

    public static getUpdater()
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
                return {cli:'wow-updater.app/Contents/MacOS/wow-updater',ui:'wow-updater.app/Contents/MacOS/wow-updater'};
            case 'linux':
                return {cli:'wow-updater',ui:'wow-updater'};
            case 'win32': //windows
                return {cli:'wow-update_cli.exe',ui:'wow-update.exe'};
            default:
            //unsupported os
            return {cli:'wow-updater',ui:'wow-updater'};
        }
    }

    public static setWOWSDKPath(value:string) 
    {
        Configuration.setString('wowsdk.conf.wowsdkpath',value);
        Configuration._lastSetSDKPath = value;
    }

    private static makeDirSync(dir: string) 
    {
        if (fs.existsSync(dir)) return;
        if (!fs.existsSync(path.dirname(dir))) 
        {
            this.makeDirSync(path.dirname(dir));
        }
        fs.mkdirSync(dir);
    }

    public static getPackageDownloadURL(pack:string)
    {
        var p = os.platform();
        var url = "https://updates.wowcube.com/packages/";

        if(this.isClang())
        {
            pack+="_clang";
        }

        switch(p)
        {
            case 'darwin'://mac
            {
                url+=pack+"_osx.zip";
            }
            break;
            case 'win32': //windows
            {
                url+=pack+"_windows.zip";
            }
            break;
            case 'linux':
            default:
            {
                url = "";
            }
            break;        
        }
        return url;
    }

    public static getFullToolPath(toolname:string)
    {
        var p:string = this.getToolsPath();
        return p+toolname;
    }

    public static getToolsPath()
    {
        var p = os.platform();
        var homedir = os.homedir();

        switch(p)
        {
            case 'darwin'://mac
            case 'win32': //windows
            {
                homedir+="/WOWCube Development Kit/Tools/";
            }
            break;
            case 'linux':
            default:
            //unsupported os
            break;        
        }

        //try to create if this folder doesn't exist
        try
        {
            if(!fs.existsSync(homedir))
            {
                this.makeDirSync(homedir);
            }
        }
        catch(e)
        {
            homedir = "";
        }

        return homedir;
    }

    public static getCompilerPath(language:string)
    {
        var p = os.platform();
        var homedir = os.homedir();

        switch(p)
        {
            case 'darwin'://mac
            case 'win32': //windows
            {
                homedir+="/WOWCube Development Kit/Tools/";
                homedir+=language+'/';
            }
            break;
            case 'linux':
            default:
            //unsupported os
            break;        
        }

        try
        {
            if(!fs.existsSync(homedir))
            {
                homedir = "";
            }
        }
        catch(e)
        {
            homedir = "";
        }

        return homedir;
    }

    public static getOctaviosUtilsPath()
    {
        var ret:string =  Configuration.getWOWSDKPath();

        if(typeof(ret)==='undefined' || ret.length===0)
        {
            return "";
        }

        ret+='sdk/'+Configuration.getCurrentVersion()+'/c/octavios/utils/';
        return ret;
    }

    public static getPawnPath()
    {
        var ret:string =  Configuration.getWOWSDKPath();

        if(typeof(ret)==='undefined' || ret.length===0)
        {
            return "";
        }

        //ret+='bin/pawn/';
        ret+='sdk/'+Configuration.getCurrentVersion()+'/pawn/bin/';
        return ret;
    }

    public static getBuildToolPaths():string[]
    {
        const paths = vscode.workspace.getConfiguration().get<unknown>('wowsdk.buildTools.paths');
        return Array.isArray(paths) ? paths.filter((value):value is string => typeof value === 'string' && value.length > 0) : [];
    }

    public static getUtilsPath()
    {
        var ret:string = Configuration.getWOWSDKPath();

        if(typeof(ret)==='undefined' || ret.length===0)
        {
            return "";
        }

        ret+='sdk/tools/';
        return ret;
    }

    public static getEmulPath()
    {
        var ret:string = Configuration.getWOWSDKPath();

        if(typeof(ret)==='undefined' || ret.length===0)
        {
            return "";
        }

        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
            {
                ret+='MacOS/';
            }
            break;
            case 'linux':
                ret+="bin/";
            break;
            case 'win32': //windows
                ret+='bin/';
            break;
            default:
            break;
        }
        return ret;
    }

    public static getSlash()
    {
        var p = os.platform();
        switch(p)
        {
            case 'darwin': //mac
            case 'linux':
            {
                return '/';
            }
            break;
            case 'win32': //windows
                return '\\';
            break;
            default:
            break;
        }
        return '';
    }

    public static isLinux()
    {
        var p = os.platform();

        switch(p)
        {
            case 'linux':
            {
                return true;
            }
            break;
            case 'darwin': //mac
            case 'win32': //windows
                return false;
            break;
        }
        return true;
    }

    public static isWindows()
    {
        var p = os.platform();

        switch(p)
        {
            case 'win32':
            {
                return true;
            }
            break;
            case 'linux': //linux
            case 'darwin': //mac
                return false;
            break;
        }
        return false;
    }

    public static isMac()
    {
        var p = os.platform();

        switch(p)
        {
            case 'darwin':
            {
                return true;
            }
            break;
            case 'linux': //linux
            case 'win32': //windows
                return false;
            break;
        }
        return false;
    }

    //octavios
    public static getAppFolderName(projectName: string): string 
    {
        let name = projectName;
    
        // Replace non-ASCII characters
        name = name.replace(/[^\x20-\x7E]/g, "_");
    
        // Replace spaces
        name = name.replace(/ /g, "_");
    
        // Replace characters not allowed in Windows folder names
        name = name.replace(/[<>:"/\\|?*]/g, "_");
    
        // Windows folder names cannot end with a dot or space
        name = name.replace(/[. ]+$/g, "_");
    
        // Ensure app_ prefix
        if (!name.startsWith("app_")) 
        {
            name = "app_" + name;
        }
    
        return name;
    }

    public static async init()
    {
        //detect SDK path 

        var path:string = await Configuration.getWOWSDKPathAsync();
        if(typeof(path)==='undefined' || path.length===0)
        {
            vscode.window.showErrorMessage("WOWCube Development Kit is not detected.\nPlease make sure WOWCube Development Kit is installed and up to date"); 
        }
        else
        {
            Configuration.loadVersionFolders(path);
        }
    }

    public static checkCurrentInstallation()
    {
        //check if emscripten is installed

        var compilerpath = Configuration.getCompilerPath("cpp");
        if(compilerpath.length==0) return false;

        compilerpath+='em/upstream/emscripten/';

        if(fs.existsSync(compilerpath)===true)
        {
            return InstallationProblem.EmscriptedPresent;
        }

        var command = '"'+compilerpath+ Configuration.getCC("cpp")+'"';

        if(fs.existsSync(compilerpath)===true)
        {
            return InstallationProblem.EmscriptedPresent;
        }

        return InstallationProblem.None;
    }

    static async sleep(timer:number) 
    {
        return new Promise<void>(resolve => 
            {
            timer = timer || 2000;
            setTimeout(function () 
            {
                resolve();
            }, timer);
        });
    };
}
