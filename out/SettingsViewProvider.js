"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SettingsViewProvider = void 0;
const vscode = require("vscode");
const getNonce_1 = require("./getNonce");
const os = require("os");
const fs = require("fs");
const cp = require("child_process");
const path = require("path");
const WindowsSdkLocks_1 = require("./WindowsSdkLocks");
const Configuration_1 = require("./Configuration");
const Output_1 = require("./Output");
const Providers_1 = require("./Providers");
const Version_1 = require("./Version");
class SettingsViewProvider {
    constructor(_extensionUri) {
        this._extensionUri = _extensionUri;
        this.checkingForUpdates = false;
        this.writeEmitter = Output_1.Output.terminal();
        this.onDidWrite = this.writeEmitter.event;
        this.closeEmitter = Output_1.Output.terminalClose();
        this.onDidClose = this.closeEmitter.event;
        this._channel = Output_1.Output.channel();
    }
    reload() {
        vscode.window.showInformationMessage("This feature is not implemented yet");
    }
    async resolveWebviewView(webviewView, context, _token) {
        this._view = webviewView;
        this._view?.onDidChangeVisibility(e => {
            if (this._view?.visible) {
                var path = Configuration_1.Configuration.getWOWSDKPath();
                if (typeof (path) === 'undefined')
                    path = '';
                this._view.webview.postMessage({ type: 'folderSelected', value: path });
                if (this.validateSDKPath(path) === false) {
                    this._view.webview.postMessage({ type: 'pathError', value: true });
                }
                else {
                    this._view.webview.postMessage({ type: 'pathError', value: false });
                }
                let version = Configuration_1.Configuration.getCurrentVersion();
                this._view.webview.postMessage({ type: 'setVersion', value: version });
                let check = Configuration_1.Configuration.getAutoCheckForUpdates();
                if (check == '1') {
                    this._view.webview.postMessage({ type: 'setAutoCheck', value: true });
                }
                else {
                    this._view.webview.postMessage({ type: 'setAutoCheck', value: false });
                }
            }
        });
        webviewView.webview.options =
            {
                // Allow scripts in the webview
                enableScripts: true,
                localResourceRoots: [
                    this._extensionUri
                ]
            };
        webviewView.webview.html = await this._getHtmlForWebview(webviewView.webview);
        webviewView.webview.onDidReceiveMessage(data => {
            switch (data.type) {
                case 'autoCheckPressed':
                    {
                        if (data.value == true) {
                            Configuration_1.Configuration.setAutoCheckForUpdates('1');
                        }
                        else {
                            Configuration_1.Configuration.setAutoCheckForUpdates('0');
                        }
                    }
                    break;
                case 'checkPath':
                    {
                        if (this.validateSDKPath(Configuration_1.Configuration.getWOWSDKPath()) === false) {
                            webviewView.webview.postMessage({ type: 'pathError', value: true });
                        }
                        else {
                            webviewView.webview.postMessage({ type: 'pathError', value: false });
                        }
                    }
                    break;
                case 'pathChanged':
                    {
                        Configuration_1.Configuration.setWOWSDKPath(data.value);
                        webviewView.webview.postMessage({ type: 'checkPath', value: true });
                        Providers_1.Providers.examples.reload();
                    }
                    break;
                case 'versionChanged':
                    {
                        Configuration_1.Configuration.setCurrentVersion(data.value);
                        if (this.validateSDKPath(Configuration_1.Configuration.getWOWSDKPath()) === false) {
                            webviewView.webview.postMessage({ type: 'pathError', value: true });
                        }
                        else {
                            webviewView.webview.postMessage({ type: 'pathError', value: false });
                        }
                        Providers_1.Providers.examples.reload();
                    }
                    break;
                case 'buttonCheckForUpdatesPressed':
                    {
                        if (!this.checkingForUpdates) {
                            this.checkingForUpdates = true;
                            this.doCheckUpdate();
                        }
                    }
                    break;
                case 'buttonManageToolsPressed':
                    {
                        vscode.commands.executeCommand('WOWCubeSDK.openExternalTools');
                    }
                    break;
                case 'buttonPressed':
                    {
                        var p = os.platform();
                        var canSelectFiles = false;
                        var canSelectFolders = true;
                        var title = 'Select WOWCube Development Kit Folder';
                        switch (p) {
                            case 'darwin': //mac
                                {
                                    canSelectFiles = true;
                                    canSelectFolders = false;
                                    title = 'Select WOWCube Development Kit Application';
                                }
                                break;
                            case 'linux':
                            case 'win32': //windows
                            default:
                                break;
                        }
                        const options = {
                            canSelectMany: false,
                            openLabel: title,
                            canSelectFiles: canSelectFiles,
                            canSelectFolders: canSelectFolders
                        };
                        vscode.window.showOpenDialog(options).then(fileUri => {
                            if (fileUri && fileUri[0]) {
                                if (this._view) {
                                    //save configuration
                                    if (canSelectFiles === false) {
                                        Configuration_1.Configuration.setWOWSDKPath(fileUri[0].fsPath + Configuration_1.Configuration.getSlash());
                                        this._view.webview.postMessage({ type: 'folderSelected', value: fileUri[0].fsPath + Configuration_1.Configuration.getSlash() });
                                    }
                                    else {
                                        Configuration_1.Configuration.setWOWSDKPath(fileUri[0].fsPath + '/Contents' + Configuration_1.Configuration.getSlash());
                                        this._view.webview.postMessage({ type: 'folderSelected', value: fileUri[0].fsPath + '/Contents' + Configuration_1.Configuration.getSlash() });
                                    }
                                    if (this.validateSDKPath(fileUri[0].fsPath + '/Contents' + Configuration_1.Configuration.getSlash()) === false) {
                                        this._view.webview.postMessage({ type: 'pathError', value: true });
                                    }
                                    else {
                                        this._view.webview.postMessage({ type: 'pathError', value: false });
                                    }
                                }
                            }
                        });
                        break;
                    }
            }
        });
    }
    refreshVersionSelector() {
        Configuration_1.Configuration.reloadVersions();
        let versions = Configuration_1.Configuration.getVersions();
        let version = Configuration_1.Configuration.getCurrentVersion();
        this._view?.webview.postMessage({ type: 'clearVersions', value: true });
        for (var i = 0; i < versions.length; i++) {
            this._view?.webview.postMessage({ type: 'addVersion', value: versions[i] });
        }
        this._view?.webview.postMessage({ type: 'setVersion', value: version });
        let check = Configuration_1.Configuration.getAutoCheckForUpdates();
        if (check == '1') {
            this._view?.webview.postMessage({ type: 'setAutoCheck', value: true });
        }
        else {
            this._view?.webview.postMessage({ type: 'setAutoCheck', value: false });
        }
    }
    async doCheckUpdate() {
        return new Promise((resolve, reject) => {
            var out = new Array();
            var err = false;
            var re = /(?<maj>\d{1,2})\.(?<min>\d{1,2})\.(?<build>\d{1,4})/g;
            this._channel.appendLine("Checking for updates...");
            this._channel.show(true);
            var utilspath = Configuration_1.Configuration.getUtilsPath();
            var command = '"' + utilspath + Configuration_1.Configuration.getUpdater().cli + '"';
            var globals = Configuration_1.Configuration.getWDKGlobals();
            if (globals === null) {
                this._channel.appendLine('Failed to complete the check, WOWCube Development Kit global parameters can not be read\r\n');
                this.closeEmitter.fire(0);
                resolve();
            }
            var currVersion = globals.currentVersion;
            var endpoint = globals.updateEndpoint;
            const cm = re.exec(currVersion);
            const currMaj = cm?.groups?.maj;
            const currMin = cm?.groups?.min;
            const currBuild = cm?.groups?.build;
            command += " check -cr " + currVersion + " -cho -de " + endpoint;
            var child = cp.exec(command, { cwd: "" }, (error, stdout, stderr) => {
                if (error) {
                    //reject({ error, stdout, stderr });
                }
                if (stderr && stderr.length > 0) {
                    out.push(stderr);
                }
                if (stdout && stdout.length > 0) {
                    out.push(stdout);
                }
                if (child.exitCode === 0) {
                    if (out.length === 0) {
                        this._channel.appendLine("WOWCube Development Kit version " + currVersion + " is up to date");
                    }
                    else {
                        out.forEach(line => {
                            if (line.indexOf('Error:') !== -1) {
                                err = true;
                            }
                            else {
                                var l = line.split('\n');
                                let started = false;
                                l.forEach(s => {
                                    if (!started) {
                                        const match = re.exec(s);
                                        if (match !== null) {
                                            const aMaj = match?.groups?.maj;
                                            const aMin = match?.groups?.min;
                                            const aBuild = match?.groups?.build;
                                            const ver = aMaj + '.' + aMin + '.' + aBuild;
                                            const cmp = Version_1.Version.compareWDK(currVersion, ver);
                                            if (cmp !== 2) {
                                                if (cmp !== -1) {
                                                    this._channel.appendLine("WOWCube Development Kit version " + currVersion + " is up to date");
                                                }
                                                else {
                                                    this._channel.appendLine("WOWCube Development Kit current version is " + currVersion + ", available version is " + ver);
                                                    this.doUpdate();
                                                    started = true;
                                                }
                                            }
                                            else {
                                                this._channel.appendLine('Failed to check for updates, version string format is incorrect.\r\n');
                                            }
                                        }
                                    }
                                });
                            }
                        });
                    }
                    this.closeEmitter.fire(0);
                    this.checkingForUpdates = false;
                    resolve();
                }
                else {
                    out.forEach(line => {
                        this._channel.appendLine(line);
                    });
                    this._channel.appendLine('Failed to check for updates.\r\n');
                    this.closeEmitter.fire(0);
                    this.checkingForUpdates = false;
                    resolve();
                }
            });
        });
    }
    async doWindowsUpdate(updater, sdkRoot, version, endpoint) {
        let staging;
        let ownsStaging = false;
        let launching = false;
        try {
            const profile = await fs.promises.realpath(os.homedir());
            const target = await fs.promises.realpath(sdkRoot);
            const directory = path.join(profile, '.wowcube-sdk-updater');
            const relative = path.relative(target, directory);
            if (!relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)))
                throw new Error('The updater staging folder in your user profile must be outside the SDK folder');
            staging = directory;
            // Reserving one directory on disk also prevents duplicate launches from other VS Code windows.
            await fs.promises.mkdir(staging);
            ownsStaging = true;
            while (true) {
                let owners;
                try {
                    owners = await (0, WindowsSdkLocks_1.findWindowsSdkLockOwners)(target);
                }
                catch (error) {
                    this._channel.appendLine('Could not check which apps are using the SDK. ' + error.message);
                    break;
                }
                if (!owners.length)
                    break;
                const appNames = [...new Set(owners.map(owner => owner.Name))].join('\n');
                const diagnostics = owners.map(owner => owner.Name + ' (PID ' + owner.Pid + ')').join('\n');
                this._channel.appendLine('Apps using the SDK:\n' + diagnostics);
                const closed = { title: 'I have closed them' };
                const choice = await vscode.window.showWarningMessage('A new version of the WOWCube Development Kit is available. ' +
                    'The apps listed below are blocking the update. Please close them to continue.', { modal: true, detail: appNames }, closed, { title: 'Cancel', isCloseAffordance: true });
                if (choice !== closed)
                    return;
            }
            const installedTools = path.dirname(updater);
            const required = ['libcrypto-1_1-x64.dll', 'libssl-1_1-x64.dll'];
            const runtimeNames = ['mfc140u.dll', 'msvcp140.dll', 'vcruntime140.dll', 'vcruntime140_1.dll'];
            const bundledRuntimes = (await fs.promises.readdir(installedTools))
                .filter(name => runtimeNames.includes(name.toLowerCase()));
            for (const file of [path.basename(updater), ...required, ...bundledRuntimes])
                await fs.promises.copyFile(path.join(installedTools, file), path.join(staging, file));
            const stagedUpdater = path.join(staging, path.basename(updater));
            launching = true;
            await new Promise((resolve, reject) => {
                cp.execFile(stagedUpdater, ['check', '-cr', version, '-chu', '--targetfolder', target, '-de', endpoint], { cwd: directory }, (error, stdout, stderr) => {
                    if (error) {
                        if (stdout)
                            this._channel.appendLine(stdout);
                        if (stderr)
                            this._channel.appendLine(stderr);
                        reject(error);
                    }
                    else
                        resolve();
                });
            });
        }
        catch (error) {
            const failure = error;
            let message;
            if (!ownsStaging && staging && failure.code === 'EEXIST')
                message = 'A WOWCube updater is already running or its temporary files are still present.';
            else if (!launching && failure.code === 'ENOSPC')
                message = 'There is not enough disk space to copy the WOWCube updater to your user profile. Free some space and try again.';
            else if (!launching)
                message = 'Could not prepare the WOWCube updater in your user profile. ' + failure.message;
            else
                message = 'Could not run the WOWCube updater. ' + failure.message;
            this._channel.appendLine(staging ? message + ' Temporary folder: ' + staging : message);
            void vscode.window.showErrorMessage(message);
        }
        finally {
            if (ownsStaging && staging) {
                try {
                    await fs.promises.rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
                }
                catch (error) {
                    this._channel.appendLine('Could not clean up the WOWCube updater folder ' + staging + '. ' + error.message);
                }
            }
            this.closeEmitter.fire(0);
            this.checkingForUpdates = false;
        }
    }
    async doUpdate() {
        return new Promise((resolve, reject) => {
            var out = new Array();
            const updater = Configuration_1.Configuration.getUtilsPath() + Configuration_1.Configuration.getUpdater().ui;
            const windows = os.platform() === 'win32';
            const wdkPath = Configuration_1.Configuration.getWOWSDKPath();
            var globals = Configuration_1.Configuration.getWDKGlobals();
            if (globals === null) {
                this._channel.appendLine('Failed to complete the update, WOWCube Development Kit global parameters can not be read\r\n');
                this.closeEmitter.fire(0);
                resolve();
                return;
            }
            var currVersion = globals.currentVersion;
            var endpoint = globals.updateEndpoint;
            if (windows) {
                this.doWindowsUpdate(updater, wdkPath, currVersion, endpoint).then(resolve, reject);
                return;
            }
            const onExit = (_error, stdout, stderr) => {
                if (stderr && stderr.length > 0) {
                    out.push(stderr);
                }
                if (stdout && stdout.length > 0) {
                    out.push(stdout);
                }
                if (child.exitCode === 0) {
                    this.closeEmitter.fire(0);
                    this.checkingForUpdates = false;
                    resolve();
                }
                else {
                    out.forEach(line => {
                        this._channel.appendLine(line);
                    });
                    this._channel.appendLine('Failed to complete the update.\r\n');
                    this.closeEmitter.fire(0);
                    resolve();
                }
            };
            const child = cp.exec('"' + updater + '" check -cr ' + currVersion + ' -chu -tf "' + wdkPath + '" -de ' + endpoint, { cwd: "" }, onExit);
        });
    }
    validateSDKPath(path) {
        if (typeof (path) === 'undefined') {
            path = '';
        }
        if (path.length > 0) {
            this.refreshVersionSelector();
            //Pawn
            /*
            var pawnpath = Configuration.getPawnPath();
            if(fs.existsSync(pawnpath)===false)
            {
                this._channel.appendLine("SDK Settings Error: Path \""+pawnpath+"\" is invalid");
                this._channel.show(true);

                return false;
            }
            else
            {
                var exe = pawnpath+ Configuration.getPawnCC();
                if(fs.existsSync(exe)===false)
                {
                    this._channel.appendLine("SDK Settings Error: File "+exe+" does not exist");
                    this._channel.show(true);

                    return false;
                }
            }

            //let's assume if this folder exists, all subfolders for other languages exist too
            var includepath = Configuration.getWOWSDKPath()+'sdk/'+Configuration.getCurrentVersion()+'/pawn/include/';
            if(fs.existsSync(includepath)===false)
            {
                this._channel.appendLine("SDK Settings Error: Path \""+includepath+"\" is invalid");
                this._channel.show(true);

                return false;
            }
            */
            //CPP
            /*
            var cpppath = Configuration.getWOWSDKPath()+'sdk/'+Configuration.getCurrentVersion()+'/cpp/';
            if(fs.existsSync(cpppath)===false)
            {
                this._channel.appendLine("SDK Settings Error: Path \""+cpppath+"\" is invalid");
                this._channel.show(true);
            
                return false;
            }
            */
            //C
            var cpath = Configuration_1.Configuration.getWOWSDKPath() + 'sdk/' + Configuration_1.Configuration.getCurrentVersion() + '/c/';
            if (fs.existsSync(cpath) === false) {
                this._channel.appendLine("SDK Settings Error: Path \"" + cpath + "\" is invalid");
                this._channel.show(true);
                return false;
            }
            //OCTAVIOS
            var octaviospath = Configuration_1.Configuration.getWOWSDKPath() + 'sdk/' + Configuration_1.Configuration.getCurrentVersion() + '/c/octavios';
            if (fs.existsSync(octaviospath) === false) {
                this._channel.appendLine("SDK Settings Error: Path \"" + octaviospath + "\" is invalid");
                this._channel.show(true);
                return false;
            }
            var telemetrypath = Configuration_1.Configuration.getWOWSDKPath() + 'sdk/' + Configuration_1.Configuration.getCurrentVersion() + '/c/telemetry';
            if (fs.existsSync(telemetrypath) === false) {
                this._channel.appendLine("SDK Settings Error: Path \"" + telemetrypath + "\" is invalid");
                this._channel.show(true);
                return false;
            }
            //Utils
            var utilspath = Configuration_1.Configuration.getUtilsPath();
            if (fs.existsSync(utilspath) === false) {
                this._channel.appendLine("SDK Settings Error: Path \"" + utilspath + "\" is invalid");
                this._channel.show(true);
                return false;
            }
            else {
                var exe = utilspath + Configuration_1.Configuration.getBuilder();
                if (fs.existsSync(exe) === false) {
                    this._channel.appendLine("SDK Settings Error: File " + exe + " does not exist");
                    this._channel.show(true);
                    return false;
                }
                exe = utilspath + Configuration_1.Configuration.getLoader();
                if (fs.existsSync(exe) === false) {
                    this._channel.appendLine("SDK Settings Error: File " + exe + " does not exist");
                    this._channel.show(true);
                    return false;
                }
            }
            //Emulator
            /*
            var emulpath = Configuration.getEmulPath();
            if(fs.existsSync(emulpath)===false)
            {
                this._channel.appendLine("SDK Settings Error: Path \""+emulpath+"\" is invalid");
                this._channel.show(true);

                return false;
            }
            else
            {
                var exe = emulpath+Configuration.getEmulator();
                if(fs.existsSync(exe)===false)
                {
                    this._channel.appendLine("SDK Settings Error: File "+exe+" does not exist");
                    this._channel.show(true);

                    return false;
                }
            }
            */
            return true;
        }
        else {
            return true;
        }
    }
    _getHtmlForWebview(webview) {
        const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'settingsview.js'));
        // Do the same for the stylesheet.
        const styleResetUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'reset.css'));
        const styleVSCodeUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'vscode.css'));
        const styleMainUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'main.css'));
        // Use a nonce to only allow a specific script to be run.
        const nonce = (0, getNonce_1.getNonce)();
        var path = Configuration_1.Configuration.getWOWSDKPath();
        if (typeof (path) === 'undefined')
            path = '';
        var path_valid = this.validateSDKPath(path);
        var err_class = "hidden";
        if (path_valid === false) {
            err_class = "visible";
        }
        var body = `<!DOCTYPE html>
		<html lang="en">
		<head>
			<meta charset="UTF-8">
			<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
			<meta name="viewport" content="width=device-width, initial-scale=1.0">
			<link href="${styleResetUri}" rel="stylesheet">
			<link href="${styleVSCodeUri}" rel="stylesheet">
			<link href="${styleMainUri}" rel="stylesheet">
			
			<title>Development Kit Settings</title>
		</head>
		<body>
			<br/>
			<div>Path To WOWCube Development Kit</div>
			<div>
			<input  class='sdk-path' id='sdkpath' value='${path}'></input>
			<button class='sdk-path-button'>...</button>
			</div>
			<div id='path_err' class="${err_class}">
				<div class="negative">Required files can not be found at that path!</div>
				<div class="negative">Please download, install and provide a path to the most recent version of <strong>WOWCube Development Kit</strong></div>
				<div class="negative">and make sure you have selected supported SDK version.</div>
			</div>
			<br/>
			<div>SDK Version</div>
			<select id="versions" class='selector'>`;
        let versions = Configuration_1.Configuration.getVersions();
        let version = Configuration_1.Configuration.getCurrentVersion();
        for (var i = 0; i < versions.length; i++) {
            if (versions[i] !== version) {
                body += `<option value="` + versions[i] + `">` + versions[i] + `</option>`;
            }
            else {
                body += `<option value="` + versions[i] + `" selected>` + versions[i] + `</option>`;
            }
        }
        let check = Configuration_1.Configuration.getAutoCheckForUpdates();
        body += `</select>

			<br/>
			<br/>
			<button id="checkForUpdatesButton" class="share-adhoc-button">Check For Updates</button>
			<br/>
			<div>`;
        if (check == '1') {
            body += `<input type="checkbox" id="autoCheck" checked="true"></input>`;
        }
        else {
            body += `<input type="checkbox" id="autoCheck"></input>`;
        }
        body += `<label>Check for updates automatically</label>
			</div>
			<script nonce="${nonce}" src="${scriptUri}"></script>
		</body>
		</html>`;
        return body;
    }
}
exports.SettingsViewProvider = SettingsViewProvider;
SettingsViewProvider.viewType = 'WOWCubeSDK.settingsView';
//# sourceMappingURL=SettingsViewProvider.js.map