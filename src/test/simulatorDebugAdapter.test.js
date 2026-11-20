const assert = require('assert');
const fs = require('fs');
const cp = require('child_process');
const Module = require('module');
const path = require('path');
const files = new Map();
let apple;
let override;
let custom = [];
const originalLoad = Module._load;
Module._load = function(name, parent, isMain) {
    if (name === 'vscode') {
        return {workspace: {getConfiguration: section => ({get: () => section === 'lldb-dap' ? override : custom})}};
    }
    return originalLoad.call(this, name, parent, isMain);
};
const {SimulatorDebugAdapter: Adapter} = require('../../out/SimulatorDebugAdapter');
Module._load = originalLoad;
const originals = {stat: fs.promises.stat, access: fs.promises.access, execFile: cp.execFile, path: process.env.PATH};
fs.promises.stat = async file => {
    if (!files.has(file)) { throw new Error('ENOENT'); }
    return {isFile: () => files.get(file) !== 'directory'};
};
fs.promises.access = async (file, mode) => {
    assert.strictEqual(mode, fs.constants.X_OK);
    if (files.get(file) !== 'executable') { throw new Error('EACCES'); }
};
cp.execFile = (file, args, options, callback) => {
    assert.strictEqual(file, '/usr/bin/xcrun');
    assert.deepStrictEqual(args, ['--find', 'lldb-dap']);
    assert.ok(options.timeout > 0);
    callback(apple ? null : new Error('No developer tools installed'), apple || '');
};
const folder = {uri: {fsPath: '/project'}};
async function run() {
    try {
        process.env.PATH = '/empty';
        await assert.rejects(Adapter.resolve(folder, {}), /brew install lldb/);
        await assert.rejects(Adapter.resolve(folder, {}), /Full Xcode is not required/);
        for (const prefix of ['/opt/homebrew', '/usr/local']) {
            const binary = prefix+'/opt/lldb/bin/lldb-dap';
            files.set(binary, 'executable');
            assert.strictEqual(await Adapter.resolve(folder, {}), binary, 'Find keg-only Homebrew without Xcode or PATH changes.');
            files.clear();
        }
        const oldLLVM = '/opt/homebrew/opt/llvm/bin/lldb-dap';
        files.set(oldLLVM, 'executable');
        assert.strictEqual(await Adapter.resolve(folder, {}), oldLLVM);
        files.clear();
        custom = ['/custom LLVM'];
        const binary = path.join(custom[0], 'bin/lldb-dap');
        files.set(binary, 'executable');
        assert.strictEqual(await Adapter.resolve(folder, {}), binary);
        apple = '/selected Xcode/usr/bin/lldb-dap';
        files.set(apple, 'executable');
        assert.strictEqual(await Adapter.resolve(folder, {}), apple, 'Respect the selected Apple toolchain.');
        files.delete(apple);
        assert.strictEqual(await Adapter.resolve(folder, {}), binary, 'Ignore stale xcrun results.');
        files.clear();
        custom = [];
        apple = undefined;
        process.env.PATH = '/custom PATH';
        const onPath = '/custom PATH/lldb-dap';
        files.set(onPath, 'directory');
        await assert.rejects(Adapter.resolve(folder, {}), /executable is missing/);
        files.set(onPath, 'non-executable');
        await assert.rejects(Adapter.resolve(folder, {}), /executable is missing/);
        files.set(onPath, 'executable');
        assert.strictEqual(await Adapter.resolve(folder, {}), onPath);
        files.clear();
        override = '/user chosen/lldb-dap';
        assert.strictEqual(await Adapter.resolve(folder, {}), undefined, 'Preserve LLDB DAP settings.');
        override = undefined;
        assert.strictEqual(await Adapter.resolve(folder, {debugAdapterExecutable: '${workspaceFolder}/lldb-dap'}), undefined);
        assert.strictEqual(await Adapter.resolve(folder, {debugAdapterPort: 1234}), undefined);
        console.log('Simulator debug adapter discovery tests passed.');
    } finally {
        fs.promises.stat = originals.stat;
        fs.promises.access = originals.access;
        cp.execFile = originals.execFile;
        if (originals.path === undefined) { delete process.env.PATH; } else { process.env.PATH = originals.path; }
    }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
