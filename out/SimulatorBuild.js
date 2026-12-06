"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildSimulator = buildSimulator;
const fs = require("fs");
const path = require("path");
const CMakeBuildCache_1 = require("./CMakeBuildCache");
const BuildProcess_1 = require("./BuildProcess");
const WindowsSimulatorBuilder_1 = require("./WindowsSimulatorBuilder");
async function getSimulatorScript(languageRoot, windows) {
    const manifestPath = path.join(languageRoot, 'sdk-build.json');
    const manifestFile = await fs.promises.lstat(manifestPath).catch((error) => {
        if (error.code === 'ENOENT') {
            return undefined;
        }
        throw error;
    });
    if (!manifestFile) {
        return undefined;
    }
    if (!manifestFile.isFile()) {
        throw new Error('SDK build manifest must be a file: ' + manifestPath);
    }
    const content = await fs.promises.readFile(manifestPath, 'utf8');
    let manifest;
    try {
        manifest = JSON.parse(content.replace(/^\uFEFF/, ''));
    }
    catch {
        throw new Error('Invalid JSON in SDK build manifest: ' + manifestPath);
    }
    if (manifest?.version !== 1) {
        throw new Error('Unsupported SDK build manifest version: ' + manifestPath);
    }
    const platform = windows ? 'win32' : 'posix';
    const entry = manifest.simulator?.[platform];
    const extension = windows ? '.cmd' : '.sh';
    if (typeof entry !== 'string' || !/^[a-zA-Z0-9._/-]+$/.test(entry) || !entry.endsWith(extension) ||
        entry.split('/').some(part => part === '' || part === '.' || part === '..')) {
        throw new Error('SDK build manifest requires a relative ' + extension + ' simulator script for ' + platform + ': ' + manifestPath);
    }
    const script = path.join(languageRoot, entry);
    const root = await fs.promises.realpath(languageRoot);
    const resolved = await fs.promises.realpath(script).catch((error) => {
        if (error.code === 'ENOENT') {
            throw new Error('SDK simulator build script was not found: ' + script);
        }
        throw error;
    });
    const relative = path.relative(root, resolved);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) ||
        !(await fs.promises.stat(resolved)).isFile()) {
        throw new Error('SDK simulator build script must be a file inside the SDK language folder: ' + script);
    }
    return script;
}
async function buildSimulator(languageRoot, appFolder, tools, output, signal) {
    if (signal?.aborted) {
        throw new Error('Build cancelled.');
    }
    const windows = process.platform === 'win32';
    const octavios = path.join(languageRoot, 'octavios');
    const script = await getSimulatorScript(languageRoot, windows);
    const options = { cwd: appFolder, env: tools.env };
    if (windows) {
        if (!tools.vsDevCmd) {
            throw new Error('Visual Studio C++ environment was not selected.');
        }
        if (!script) {
            await (0, WindowsSimulatorBuilder_1.buildWindowsSimulator)(languageRoot, appFolder, tools.vsDevCmd, tools.env, output);
            return;
        }
        output('[build-tools] Using SDK simulator script ' + script + '\n');
        const env = { ...tools.env, WOWCUBE_SIMULATOR_SCRIPT: script, WOWCUBE_VSDEVCMD: tools.vsDevCmd };
        await (0, BuildProcess_1.runBuildProcess)(process.env.ComSpec || 'cmd.exe', ['/d', '/v:off', '/s', '/c', '""%WOWCUBE_SIMULATOR_SCRIPT%""'], { ...options, env, windowsVerbatimArguments: true }, output, signal);
        return;
    }
    if (await CMakeBuildCache_1.CMakeBuildCache.prepare(path.join(appFolder, 'build-sim'), octavios)) {
        output('SDK source or project location changed. Reset simulator CMake cache.\n');
    }
    const buildScript = script ?? path.join(octavios, 'apps', 'build_sim.sh');
    if (script) {
        output('[build-tools] Using SDK simulator script ' + script + '\n');
    }
    await (0, BuildProcess_1.runBuildProcess)('/bin/bash', [buildScript, appFolder], options, output, signal);
}
//# sourceMappingURL=SimulatorBuild.js.map