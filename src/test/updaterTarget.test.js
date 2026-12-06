const assert = require('assert');
const fs = require('fs/promises');
const Module = require('module');
const os = require('os');
const path = require('path');

let platform = 'darwin';
let sdkRoot = '/Users/Test Person/Custom SDK/';
let profileRoot;
let tempRoot;
let copyError;
let onWindowsLaunch;
let owners = [];
let warningResult;
const warnings = [];
const calls = [];
const errors = [];
const originalLoad = Module._load;
Module._load = function(name, parent, isMain) {
    if (parent && path.basename(parent.filename) === 'SettingsViewProvider.js') {
        if (name === './WindowsSdkLocks') return {findWindowsSdkLockOwners: async () => owners};
        if (name === 'vscode') return {window: {
            showErrorMessage: message => errors.push(message),
            showWarningMessage: async (message, options, ...buttons) => {
                warnings.push({message, options, buttons});
                return warningResult?.(buttons);
            }
        }};
        if (name === 'os') return {platform: () => platform, homedir: () => profileRoot, tmpdir: () => tempRoot};
        if (name === 'fs') return {promises: {...fs, copyFile: async (...args) => {
            if (copyError) throw copyError;
            return fs.copyFile(...args);
        }}};
        if (name === './getNonce' || name === './Providers' || name === './Version') return {};
        if (name === './Configuration') return {Configuration: {
            getWOWSDKPath: () => sdkRoot,
            getUtilsPath: () => sdkRoot + 'sdk/tools/',
            getUpdater: () => ({ui: platform === 'win32' ? 'wow-update.exe' : 'wow-updater.app/Contents/MacOS/wow-updater'}),
            getWDKGlobals: () => ({currentVersion: '1.0.0', updateEndpoint: 'https://updates.example.com'})
        }};
        if (name === './Output') return {Output: {
            terminal: () => ({event() {}}), terminalClose: () => ({event() {}, fire() {}}),
            channel: () => ({appendLine() {}})
        }};
        if (name === 'child_process') return {
            execFile: (executable, args, options, callback) => {
                calls.push({executable, args, options});
                onWindowsLaunch(callback);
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
    for (const name of ['darwin', 'linux']) {
        platform = name;
        calls.length = 0;
        await new SettingsViewProvider({}).doUpdate();
        assert.strictEqual(calls.length, 1);
        assert.strictEqual(calls[0].command, '"' + sdkRoot + 'sdk/tools/wow-updater.app/Contents/MacOS/wow-updater" check -cr 1.0.0 -chu -tf "' + sdkRoot + '" -de https://updates.example.com');
    }

    platform = 'win32';
    const fixture = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'wowcube-extension-test-'));
    try {
        profileRoot = path.join(fixture, 'User Profile');
        const sdk = path.join(profileRoot, 'Custom SDK');
        sdkRoot = sdk + path.sep;
        const tools = path.join(sdk, 'sdk', 'tools');
        tempRoot = path.join(fixture, 'Windows Temp');
        await fs.mkdir(tools, {recursive: true});
        await fs.mkdir(tempRoot);
        const files = ['wow-update.exe', 'libcrypto-1_1-x64.dll', 'libssl-1_1-x64.dll', 'mfc140u.dll'];
        for (const file of files) await fs.writeFile(path.join(tools, file), file);

        calls.length = 0;

        owners = [{Name: 'ChatGPT', Pid: 1234}, {Name: 'ChatGPT', Pid: 2345}, {Name: 'WOWCube Simulator', Pid: 3456}];
        warningResult = buttons => buttons[1];
        await new SettingsViewProvider({}).doUpdate();
        assert.deepStrictEqual(calls, []);
        const warning = warnings.pop();
        assert.strictEqual(warning.message, 'A new version of the WOWCube Development Kit is available. The apps listed below are blocking the update. Please close them to continue.');
        assert.strictEqual(warning.options.detail, 'ChatGPT\nWOWCube Simulator');
        assert.deepStrictEqual(warning.buttons, [{title: 'I have closed them'}, {title: 'Cancel', isCloseAffordance: true}]);
        assert.deepStrictEqual(await fs.readdir(profileRoot), ['Custom SDK']);

        let confirmations = 0;
        warningResult = buttons => {
            if (++confirmations === 2) owners = [];
            return buttons[0];
        };
        const launched = new Promise(resolve => { onWindowsLaunch = resolve; });
        const running = new SettingsViewProvider({}).doUpdate();
        const finish = await Promise.race([launched, running.then(() => { throw new Error(errors.join('\n')); })]);
        assert.strictEqual(confirmations, 2);
        assert.strictEqual(warnings.length, 2);
        assert.ok(warnings.every(alert => alert.options.detail === 'ChatGPT\nWOWCube Simulator'));
        const staging = calls[0].options.cwd;
        assert.strictEqual(staging, path.join(profileRoot, '.wowcube-sdk-updater'));
        assert.strictEqual(calls[0].executable, path.join(staging, 'wow-update.exe'));
        assert.deepStrictEqual(calls[0].args, ['check', '-cr', '1.0.0', '-chu', '--targetfolder', sdk, '-de', 'https://updates.example.com']);
        for (const file of files) assert.strictEqual(await fs.readFile(path.join(staging, file), 'utf8'), file);
        await new SettingsViewProvider({}).doUpdate();
        assert.strictEqual(calls.length, 1);
        assert.deepStrictEqual((await fs.readdir(profileRoot)).sort(), [path.basename(staging), 'Custom SDK'].sort());
        assert.match(errors.pop(), /already running/);
        finish(null, '', '');
        await running;
        assert.deepStrictEqual(await fs.readdir(profileRoot), ['Custom SDK']);

        for (const [code, message] of [['ENOSPC', /not enough disk space/], ['EACCES', /Could not prepare.*your user profile/]]) {
            copyError = Object.assign(new Error('Test copy failure'), {code});
            await new SettingsViewProvider({}).doUpdate();
            assert.match(errors.pop(), message);
            assert.deepStrictEqual(await fs.readdir(profileRoot), ['Custom SDK']);
            assert.strictEqual(calls.length, 1);
        }
        copyError = undefined;
        onWindowsLaunch = callback => setImmediate(() => callback(new Error('Test launch failure'), '', ''));
        await new SettingsViewProvider({}).doUpdate();
        assert.strictEqual(calls.length, 2);
        assert.strictEqual(calls[1].options.cwd, staging);
        assert.match(errors.pop(), /Could not run/);
        assert.deepStrictEqual(await fs.readdir(tempRoot), []);
        assert.deepStrictEqual(await fs.readdir(profileRoot), ['Custom SDK']);
        if (process.platform === 'win32') {
            const {spawn} = require('child_process');
            const {once} = require('events');
            const {findWindowsSdkLockOwners} = require('../../out/WindowsSdkLocks');
            const child = spawn(process.execPath, ['-e', 'console.log("ready"); setInterval(() => {}, 1000);'],
                {cwd: tools, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']});
            const closed = once(child, 'close');
            try {
                assert.match(String((await once(child.stdout, 'data'))[0]), /ready/);
                const detected = await findWindowsSdkLockOwners(sdk);
                assert.ok(detected.some(owner => owner.Pid === child.pid && /node/i.test(owner.Name)),
                    'Expected to identify the process holding a directory inside the SDK');
            } finally {
                child.kill();
                await closed;
            }
            const released = await findWindowsSdkLockOwners(sdk);
            assert.ok(released.every(owner => owner.Pid !== child.pid), 'Closed app still reported as using the SDK');
        }
    } finally {
        await fs.rm(fixture, {recursive: true, force: true});
    }
    console.log('PASS: updater staging, duplicate launch protection, failure messages, and cleanup.');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
