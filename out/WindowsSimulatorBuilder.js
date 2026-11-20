"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildWindowsSimulator = buildWindowsSimulator;
const fs = require("fs");
const path = require("path");
const os = require("os");
const cp = require("child_process");
// Quote values in our own batch file, including literal percent signs in paths.
function quote(value) {
    if (/["\r\n\0]/.test(value)) {
        throw new Error('Unsupported character in simulator build path.');
    }
    return '"' + value.replace(/%/g, '%%') + '"';
}
/** Windows compiler launch independent of SDK batch-file Visual Studio discovery. */
async function buildWindowsSimulator(sdk, app, vsDevCmd, env, output) {
    const markers = (await fs.promises.readdir(app, { withFileTypes: true }))
        .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.target'));
    if (markers.length !== 1) {
        throw new Error('The simulator app requires exactly one .target marker file.');
    }
    const name = markers[0].name.slice(0, -7);
    if (!/^[a-z]{3}_[A-Za-z0-9_]+$/.test(name)) {
        throw new Error('Invalid simulator app name: ' + name);
    }
    const sim = path.join(sdk, 'octavios', 'sim', 'src');
    const engine = path.join(sdk, 'octavios', 'engine');
    const telemetry = path.join(sdk, 'telemetry');
    const sources = [path.join(sim, 'sim.cpp'), path.join(telemetry, 'octavios_simulator', 'telemetry_sim.cpp')];
    for (const file of [vsDevCmd, ...sources]) {
        if (!await fs.promises.stat(file).then(stat => stat.isFile(), () => false)) {
            throw new Error('Required simulator build file is missing: ' + file);
        }
    }
    const bin = path.join(app, 'bin');
    await fs.promises.mkdir(bin, { recursive: true });
    const args = [
        '/nologo', '/EHsc', '/std:c++20', '/permissive', '/W4', '/Zi', '/Od', '/MTd',
        '/DOCTSIM', '/D_UNICODE', '/DUNICODE', '/D_CRT_SECURE_NO_WARNINGS',
        '/D_CRT_NONSTDC_NO_DEPRECATE', '/D_ITERATOR_DEBUG_LEVEL=0',
        '"/DSIM_APP_HEADER=\\"app.h\\""',
        ...[sim, engine, path.join(telemetry, 'include'), telemetry, path.join(app, 'src')].map(dir => '/I' + quote(dir)),
        '/Fe:' + quote(path.join(bin, name + '.exe')), '/Fd:' + quote(path.join(bin, name + '.pdb')),
        '/Fo:' + quote(bin + '\\\\'), ...sources.map(quote), '/link', '/SUBSYSTEM:WINDOWS',
        'opengl32.lib', 'ws2_32.lib', 'winmm.lib', 'Bthprops.lib', 'Shlwapi.lib',
        'Comdlg32.lib', 'user32.lib', 'gdi32.lib', 'shell32.lib', 'ole32.lib'
    ];
    const temporary = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wowcube-simulator-'));
    try {
        const script = path.join(temporary, 'build.cmd');
        await fs.promises.writeFile(script, '@echo off\r\nchcp 65001 >nul\r\nsetlocal DisableDelayedExpansion\r\n' +
            'call ' + quote(vsDevCmd) + ' -arch=amd64 -host_arch=amd64 -no_logo\r\n' +
            'if errorlevel 1 exit /b %errorlevel%\r\nsetlocal DisableDelayedExpansion\r\n' +
            'cl.exe ' + args.join(' ') + '\r\nexit /b %errorlevel%\r\n', 'utf8');
        const cmdKey = Object.keys(env).find(key => key.toLowerCase() === 'comspec');
        const rootKey = Object.keys(env).find(key => key.toLowerCase() === 'systemroot');
        const cmd = (cmdKey && env[cmdKey]) || path.join((rootKey && env[rootKey]) || 'C:\\Windows', 'System32', 'cmd.exe');
        output('[build-tools] Using ' + vsDevCmd + '\n');
        await new Promise((resolve, reject) => {
            // CMD requires an outer quote pair around a quoted batch-file command.
            const proc = cp.spawn(cmd, ['/d', '/s', '/c', '""' + script + '""'], { cwd: app, env, windowsHide: true, windowsVerbatimArguments: true });
            proc.stdout?.on('data', data => output(data.toString()));
            proc.stderr?.on('data', data => output(data.toString()));
            proc.on('error', reject);
            proc.on('close', code => code === 0 ? resolve() : reject(new Error('Simulator build failed with exit code ' + code + '.')));
        });
    }
    finally {
        await fs.promises.rm(temporary, { recursive: true, force: true });
    }
}
//# sourceMappingURL=WindowsSimulatorBuilder.js.map