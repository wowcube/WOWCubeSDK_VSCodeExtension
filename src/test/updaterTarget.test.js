const assert = require('assert');
const Module = require('module');

let platform = 'darwin';
let sdkRoot = '/Users/Test Person/WOWCube Development Kit/';
const calls = [];
const originalLoad = Module._load;
Module._load = function(name, parent, isMain) {
    if (parent?.filename.endsWith('/out/SettingsViewProvider.js')) {
        if (name === 'vscode') return {};
        if (name === 'os') return {platform: () => platform};
        if (name === './getNonce' || name === './Providers' || name === './Version') return {};
        if (name === './Configuration') return {Configuration: {
            getWOWSDKPath: () => sdkRoot,
            getWOWSDKContainingFolder: () => { throw new Error('Updater must receive the SDK root, not its parent'); },
            getUtilsPath: () => sdkRoot + 'sdk/tools/',
            getUpdater: () => ({ui: platform === 'win32' ? 'wow-update.exe' : 'wow-updater.app/Contents/MacOS/wow-updater'}),
            getWDKGlobals: () => ({currentVersion: '1.0.0', updateEndpoint: 'https://updates.example.com'})
        }};
        if (name === './Output') return {Output: {
            terminal: () => ({event() {}}), terminalClose: () => ({event() {}, fire() {}}),
            channel: () => ({appendLine() {}})
        }};
        if (name === 'child_process') return {
            execFile: (executable, args, callback) => {
                calls.push({executable, args});
                setImmediate(() => callback(null, '', ''));
                return {exitCode: 0};
            },
            exec: (command, options, callback) => {
                calls.push({command, options});
                setImmediate(() => callback(null, '', ''));
                return {exitCode: 0};
            }
        };
    }
    return originalLoad.call(this, name, parent, isMain);
};
let SettingsViewProvider;
try { ({SettingsViewProvider} = require('../../out/SettingsViewProvider')); }
finally { Module._load = originalLoad; }

async function run() {
    for (const name of ['darwin', 'win32', 'linux']) {
        platform = name;
        sdkRoot = name === 'win32' ? 'C:/Users/Test Person/WOWCube Development Kit/' : '/Users/Test Person/Custom SDK/';
        calls.length = 0;
        await new SettingsViewProvider({}).doUpdate();
        assert.strictEqual(calls.length, 1);
        if (name === 'win32') {
            assert.strictEqual(calls[0].executable, sdkRoot + 'sdk/tools/wow-update.exe');
            assert.deepStrictEqual(calls[0].args, ['check', '-cr', '1.0.0', '-chu', '-tf', sdkRoot, '-de', 'https://updates.example.com']);
        } else {
            assert.strictEqual(calls[0].command, '"' + sdkRoot + 'sdk/tools/wow-updater.app/Contents/MacOS/wow-updater" check -cr 1.0.0 -chu -tf "' + sdkRoot + '" -de https://updates.example.com');
        }
    }
    console.log('PASS: Mac, Windows and Linux updater commands pass the complete SDK root, including spaces and custom installation names.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
