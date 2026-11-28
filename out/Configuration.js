"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Configuration = exports.InstallationProblem = void 0;
const vscode = require("vscode");
const os = require("os");
const fs = require("fs");
const path = require("path");
var InstallationProblem;
(function (InstallationProblem) {
    InstallationProblem[InstallationProblem["None"] = 0] = "None";
    InstallationProblem[InstallationProblem["EmscriptedPresent"] = -1] = "EmscriptedPresent";
})(InstallationProblem || (exports.InstallationProblem = InstallationProblem = {}));
class Configuration {
    static getString(key) {
        var ret = "";
        try {
            const conf = vscode.workspace.getConfiguration();
            ret = conf.get(key);
        }
        catch (e) {
            ret = "";
        }
        return ret;
    }
    static setString(key, value) {
        try {
            vscode.workspace.getConfiguration().update(key, value, vscode.ConfigurationTarget.Global);
        }
        catch (e) {
        }
    }
    static setDeviceBusy(mac, busy) {
        Configuration._busyDevices.set(mac.toLowerCase(), busy);
    }
    static isDeviceBusy(mac) {
        var b = Configuration._busyDevices.get(mac.toLowerCase());
        if (typeof (b) === 'undefined') {
            return false;
        }
        return b;
    }
    static isAnyDeviceBusy() {
        return [...Configuration._busyDevices.values()].some(value => value);
    }
    static setCurrentDevice(device) {
        try {
            const d = JSON.stringify(device);
            Configuration._currentDevice = device;
            Configuration.setString('wowsdk.conf.currentdevice', d);
        }
        catch (e) { }
    }
    static getCurrentDevice() {
        var obj = null;
        try {
            if (Configuration._currentDevice !== null) {
                return Configuration._currentDevice;
            }
            const d = Configuration.getString('wowsdk.conf.currentdevice');
            obj = JSON.parse(d);
            if (typeof (obj.name) === 'undefined' || typeof (obj.mac) === 'undefined') {
                obj = null;
            }
        }
        catch (e) {
            obj = null;
        }
        return obj;
    }
    static async setLastDetectedDevices(devices) {
        await vscode.workspace.getConfiguration().update('wowsdk.conf.detecteddevices', JSON.stringify(devices), vscode.ConfigurationTarget.Global);
    }
    static getLastDetectedDevices() {
        var devices = new Array();
        var d = Configuration.getString('wowsdk.conf.detecteddevices');
        try {
            devices = JSON.parse(d);
        }
        catch (e) { }
        return devices;
    }
    static getAutoCheckForUpdates() { var v = Configuration.getString('wowsdk.conf.autocheckforupdates'); if (v == "")
        v = '1'; return v; }
    static setAutoCheckForUpdates(value) { Configuration.setString('wowsdk.conf.autocheckforupdates', value); }
    static getLastPath() { return Configuration.getString('wowsdk.conf.wizard'); }
    static setLastPath(value) { Configuration.setString('wowsdk.conf.wizard', value); }
    static getLastLanguage() { return Configuration.getString('wowsdk.conf.language'); }
    static setLastLanguage(value) { Configuration.setString('wowsdk.conf.language', value); }
    static getLoggingMode() {
        var lm = Configuration.getString('wowsdk.conf.loggingmode');
        if (lm == "")
            lm = '1';
        return lm;
    }
    static setLoggingMode(value) {
        Configuration.setString('wowsdk.conf.loggingmode', value);
    }
    static getWDKPrivate() {
        var p = os.platform();
        var homedir = os.homedir();
        var json = null;
        switch (p) {
            case 'darwin': //mac
                {
                    homedir += "/Library/WOWCube Development Kit/WDK_private";
                    try {
                        json = JSON.parse(fs.readFileSync(homedir, 'utf-8'));
                    }
                    catch (e) { }
                }
                break;
            case 'win32': //windows
                {
                    homedir += "/AppData/Local/WOWCube Development Kit/WDK_private";
                    try {
                        json = JSON.parse(fs.readFileSync(homedir, 'utf-8'));
                    }
                    catch (e) { }
                }
                break;
            case 'linux':
            default:
                //unsupported os
                break;
        }
        return json;
    }
    static getWDKGlobals() {
        var json = null;
        try {
            var path = Configuration.getWOWSDKPath() + 'sdk/globals';
            json = JSON.parse(fs.readFileSync(path, 'utf-8'));
            var pr = this.getWDKPrivate();
            if (pr !== null) {
                if (typeof pr.updateEndpoint !== 'undefined') {
                    json.updateEndpoint = pr.updateEndpoint;
                }
            }
        }
        catch (e) { }
        return json;
    }
    static isClang() {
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
    static getClangValue(param) {
        var ret = null;
        try {
            var pr = this.getWDKPrivate();
            if (pr !== null) {
                switch (param) {
                    case 'enable':
                        {
                            if (typeof pr.enableClang !== 'undefined') {
                                ret = pr.enableClang;
                            }
                        }
                        break;
                    case 'options':
                        {
                            if (typeof pr.clangOptions !== 'undefined') {
                                ret = pr.clangOptions;
                            }
                        }
                        break;
                    case 'wasmOptions':
                        if (typeof pr.clangWASMOptions !== 'undefined') {
                            ret = pr.clangWASMOptions;
                        }
                        break;
                    default:
                        break;
                }
            }
        }
        catch (e) { }
        return ret;
    }
    static getWOWSDKContainingFolder() {
        var p = os.platform();
        var path = Configuration.getWOWSDKPath();
        var folder = "/";
        switch (p) {
            case 'darwin': //mac
                {
                    const fname = "/WOWCube Development Kit";
                    var pos = path.indexOf(fname);
                    folder = path.substring(0, pos);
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
    static windowsInstalledDevkitPath(folder) {
        if (!folder || !path.isAbsolute(folder) || !fs.existsSync(path.join(folder, 'sdk', 'globals'))) {
            return '';
        }
        return path.resolve(folder).replace(/\\/g, '/') + '/';
    }
    static windowsDevkitPath(configured) {
        const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
        return this.windowsInstalledDevkitPath(configured) ||
            this.windowsInstalledDevkitPath(this._windowsRegistrySDKPath) ||
            this.windowsInstalledDevkitPath(path.join(os.homedir(), 'WOWCube Development Kit')) ||
            this.windowsInstalledDevkitPath(path.join(programFiles, 'WOWCube Development Kit')) ||
            configured || '';
    }
    static async getWOWSDKPathAsync() {
        var path = Configuration.getString('wowsdk.conf.wowsdkpath');
        var p = os.platform();
        if (p === 'win32') {
            const configured = this._lastSetSDKPath ?? path;
            const valid = this.windowsInstalledDevkitPath(configured);
            if (valid) {
                return valid;
            }
            const regedit = require('regedit');
            const registryKey = 'HKCU\\SOFTWARE\\WOWCube Development Kit';
            this._windowsRegistrySDKPath = await new Promise(resolve => {
                regedit.list(registryKey, (err, result) => {
                    const value = err ? undefined : result?.[registryKey]?.values?.['']?.value;
                    resolve(typeof value === 'string' ? value : '');
                });
            });
            return this.getWOWSDKPath();
        }
        if (typeof (path) === 'undefined' || path.length === 0) {
            //try to find the SDK
            switch (p) {
                case 'darwin': //mac
                    {
                        //if(fs.existsSync("/Applications/WOWCube Development Kit.app"))
                        //{
                        //apparently, if we get here it means there is no record in config yet, so the only option is to set a path that 
                        //we believe would be used by pervailing number of users
                        path = os.homedir() + "/WOWCube Development Kit/"; //default path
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
    static getWOWSDKPath() {
        var path = "";
        if (Configuration._lastSetSDKPath !== null) {
            path = Configuration._lastSetSDKPath;
        }
        else {
            path = Configuration.getString('wowsdk.conf.wowsdkpath');
        }
        var p = os.platform();
        if (p === 'win32') {
            return this.windowsDevkitPath(path);
        }
        if (typeof (path) === 'undefined' || path.length === 0) {
            //try to find the SDK
            switch (p) {
                case 'darwin': //mac
                    {
                        if (fs.existsSync(os.homedir() + "/WOWCube Development Kit")) {
                            path = os.homedir() + "/WOWCube Development Kit/";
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
    static getSDKSelection() {
        let devkitPath = Configuration._lastSetSDKPath ?? Configuration.getString('wowsdk.conf.wowsdkpath');
        if (os.platform() === 'win32') {
            devkitPath = this.windowsDevkitPath(devkitPath);
        }
        if (!devkitPath && os.platform() === 'darwin') {
            const installed = path.join(os.homedir(), 'WOWCube Development Kit');
            if (fs.existsSync(installed)) {
                devkitPath = installed;
            }
        }
        const version = Configuration._lastSetSDKVersion ?? Configuration.getString('wowsdk.conf.wowsdkversion');
        return { devkitPath: devkitPath || '', version: version || undefined };
    }
    static getVersions() {
        return Configuration._detectedSDKVersions;
    }
    static reloadVersions() {
        Configuration.loadVersionFolders(Configuration.getWOWSDKPath());
    }
    static loadVersionFolders(path) {
        //clear versions, if any
        while (Configuration._detectedSDKVersions.length > 0) {
            Configuration._detectedSDKVersions.pop();
        }
        //enumerate available sdk versions, if any
        if (fs.existsSync(path) === false || fs.existsSync(path + '/sdk') === false) {
            //Configuration._detectedSDKVersions.push('1.0.0');
            return;
        }
        var dirs = fs.readdirSync(path + '/sdk').filter(function (file) {
            return fs.statSync(path + '/sdk/' + file).isDirectory();
        });
        for (var i = 0; i < dirs.length; i++) {
            //version format is NN.NNNN-NNNN
            if (/(?<maj>\d{1,2})\.(?<min>\d{1,2})(\-(?<build>\d{1,4}))?/.test(dirs[i])) {
                // Successful match
                Configuration._detectedSDKVersions.push(dirs[i]);
            }
        }
        Configuration._detectedSDKVersions.sort();
    }
    static getCurrentVersion() {
        var v;
        if (Configuration._lastSetSDKVersion !== null) {
            v = Configuration._lastSetSDKVersion;
        }
        else {
            v = Configuration.getString('wowsdk.conf.wowsdkversion');
        }
        let versionFound = false;
        for (var i = 0; i < Configuration._detectedSDKVersions.length; i++) {
            if (versionFound === false) {
                if (v === Configuration._detectedSDKVersions[i]) {
                    versionFound = true;
                }
            }
        }
        if (versionFound === false) {
            //if current saved version is not in the list of versions present in the bundle, reset to the last (most recent) version in the list
            if (Configuration._detectedSDKVersions.length > 0)
                v = Configuration._detectedSDKVersions[Configuration._detectedSDKVersions.length - 1];
            Configuration.setCurrentVersion(v);
        }
        return v;
    }
    static setCurrentVersion(v) {
        try {
            Configuration.setString('wowsdk.conf.wowsdkversion', v);
            Configuration._lastSetSDKVersion = v;
        }
        catch (e) { }
    }
    static getCC(language) {
        var p = os.platform();
        switch (p) {
            case 'darwin': //mac
            case 'linux':
                {
                    switch (language) {
                        case 'cpp':
                            {
                                if (this.isClang()) {
                                    return 'wasm32-wasip1-clang++';
                                }
                                else {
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
                    switch (language) {
                        case 'cpp':
                            {
                                if (this.isClang()) {
                                    return 'wasm32-wasip1-clang++.exe';
                                }
                                else {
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
    static getPawnCC() {
        var p = os.platform();
        switch (p) {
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
    static getBuilder() {
        var p = os.platform();
        switch (p) {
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
    static getPaletteBuilder() {
        var p = os.platform();
        switch (p) {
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
    static getResourceBuilder() {
        var p = os.platform();
        switch (p) {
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
    static getOctaviosUtils() {
        var p = os.platform();
        switch (p) {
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
    static getEmulator() {
        var p = os.platform();
        switch (p) {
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
    static getLoader() {
        var p = os.platform();
        switch (p) {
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
    static getUpdater() {
        var p = os.platform();
        switch (p) {
            case 'darwin': //mac
                return { cli: 'wow-updater.app/Contents/MacOS/wow-updater', ui: 'wow-updater.app/Contents/MacOS/wow-updater' };
            case 'linux':
                return { cli: 'wow-updater', ui: 'wow-updater' };
            case 'win32': //windows
                return { cli: 'wow-update_cli.exe', ui: 'wow-update.exe' };
            default:
                //unsupported os
                return { cli: 'wow-updater', ui: 'wow-updater' };
        }
    }
    static setWOWSDKPath(value) {
        Configuration.setString('wowsdk.conf.wowsdkpath', value);
        Configuration._lastSetSDKPath = value;
    }
    static makeDirSync(dir) {
        if (fs.existsSync(dir))
            return;
        if (!fs.existsSync(path.dirname(dir))) {
            this.makeDirSync(path.dirname(dir));
        }
        fs.mkdirSync(dir);
    }
    static getPackageDownloadURL(pack) {
        var p = os.platform();
        var url = "https://updates.wowcube.com/packages/";
        if (this.isClang()) {
            pack += "_clang";
        }
        switch (p) {
            case 'darwin': //mac
                {
                    url += pack + "_osx.zip";
                }
                break;
            case 'win32': //windows
                {
                    url += pack + "_windows.zip";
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
    static getFullToolPath(toolname) {
        var p = this.getToolsPath();
        return p + toolname;
    }
    static getToolsPath() {
        var p = os.platform();
        var homedir = os.homedir();
        switch (p) {
            case 'darwin': //mac
            case 'win32': //windows
                {
                    homedir += "/WOWCube Development Kit/Tools/";
                }
                break;
            case 'linux':
            default:
                //unsupported os
                break;
        }
        //try to create if this folder doesn't exist
        try {
            if (!fs.existsSync(homedir)) {
                this.makeDirSync(homedir);
            }
        }
        catch (e) {
            homedir = "";
        }
        return homedir;
    }
    static getCompilerPath(language) {
        var p = os.platform();
        var homedir = os.homedir();
        switch (p) {
            case 'darwin': //mac
            case 'win32': //windows
                {
                    homedir += "/WOWCube Development Kit/Tools/";
                    homedir += language + '/';
                }
                break;
            case 'linux':
            default:
                //unsupported os
                break;
        }
        try {
            if (!fs.existsSync(homedir)) {
                homedir = "";
            }
        }
        catch (e) {
            homedir = "";
        }
        return homedir;
    }
    static getOctaviosUtilsPath() {
        var ret = Configuration.getWOWSDKPath();
        if (typeof (ret) === 'undefined' || ret.length === 0) {
            return "";
        }
        ret += 'sdk/' + Configuration.getCurrentVersion() + '/c/octavios/utils/';
        return ret;
    }
    static getPawnPath() {
        var ret = Configuration.getWOWSDKPath();
        if (typeof (ret) === 'undefined' || ret.length === 0) {
            return "";
        }
        //ret+='bin/pawn/';
        ret += 'sdk/' + Configuration.getCurrentVersion() + '/pawn/bin/';
        return ret;
    }
    static getBuildToolPaths() {
        const paths = vscode.workspace.getConfiguration().get('wowsdk.buildTools.paths');
        return Array.isArray(paths) ? paths.filter((value) => typeof value === 'string' && value.length > 0) : [];
    }
    static getUtilsPath() {
        var ret = Configuration.getWOWSDKPath();
        if (typeof (ret) === 'undefined' || ret.length === 0) {
            return "";
        }
        ret += 'sdk/tools/';
        return ret;
    }
    static getEmulPath() {
        var ret = Configuration.getWOWSDKPath();
        if (typeof (ret) === 'undefined' || ret.length === 0) {
            return "";
        }
        var p = os.platform();
        switch (p) {
            case 'darwin': //mac
                {
                    ret += 'MacOS/';
                }
                break;
            case 'linux':
                ret += "bin/";
                break;
            case 'win32': //windows
                ret += 'bin/';
                break;
            default:
                break;
        }
        return ret;
    }
    static getSlash() {
        var p = os.platform();
        switch (p) {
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
    static isLinux() {
        var p = os.platform();
        switch (p) {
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
    static isWindows() {
        var p = os.platform();
        switch (p) {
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
    static isMac() {
        var p = os.platform();
        switch (p) {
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
    static getAppFolderName(projectName) {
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
        if (!name.startsWith("app_")) {
            name = "app_" + name;
        }
        return name;
    }
    static async init() {
        //detect SDK path 
        var path = await Configuration.getWOWSDKPathAsync();
        if (typeof (path) === 'undefined' || path.length === 0) {
            vscode.window.showErrorMessage("WOWCube Development Kit is not detected.\nPlease make sure WOWCube Development Kit is installed and up to date");
        }
        else {
            Configuration.loadVersionFolders(path);
        }
    }
    static checkCurrentInstallation() {
        //check if emscripten is installed
        var compilerpath = Configuration.getCompilerPath("cpp");
        if (compilerpath.length == 0)
            return false;
        compilerpath += 'em/upstream/emscripten/';
        if (fs.existsSync(compilerpath) === true) {
            return InstallationProblem.EmscriptedPresent;
        }
        var command = '"' + compilerpath + Configuration.getCC("cpp") + '"';
        if (fs.existsSync(compilerpath) === true) {
            return InstallationProblem.EmscriptedPresent;
        }
        return InstallationProblem.None;
    }
    static async sleep(timer) {
        return new Promise(resolve => {
            timer = timer || 2000;
            setTimeout(function () {
                resolve();
            }, timer);
        });
    }
    ;
}
exports.Configuration = Configuration;
Configuration._currentDevice = null;
Configuration._lastSetSDKPath = null;
Configuration._lastSetSDKVersion = null;
Configuration._windowsRegistrySDKPath = '';
Configuration._busyDevices = new Map();
Configuration._detectedSDKVersions = new Array();
Configuration._autoCheckForUpdates = null;
//# sourceMappingURL=Configuration.js.map