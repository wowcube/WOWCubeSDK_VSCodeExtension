"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SimulatorVerification = void 0;
exports.parseSimulatorInfo = parseSimulatorInfo;
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const net = require("net");
const crypto = require("crypto");
const ConnectionConfig_1 = require("./ConnectionConfig");
const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const png = (bytes) => {
    if (bytes.length < 33 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || bytes.toString('ascii', 12, 16) !== 'IHDR') {
        throw new Error('Simulator did not produce a PNG capture.');
    }
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    if (!width || !height || width > 640 || height > 640) {
        throw new Error('Simulator capture dimensions exceed the requested limit.');
    }
    return { width, height };
};
/** Windows templates use APP_DIR "../", whose final component in the wire identity is empty. */
function parseSimulatorInfo(info, port, appName, windowsIdentity) {
    const match = info.match(/^ok info (\d+) (\d+) (\d+) (.*)$/);
    if (!match || +match[1] !== port || (windowsIdentity !== undefined ? match[4] !== windowsIdentity : !match[4].startsWith(appName + ' ')) || +match[2] < 1 || +match[3] < 1) {
        throw new Error('Owned simulator identity does not match the connected application.');
    }
    return { width: +match[2], height: +match[3] };
}
/** New devkit-built process only. No scanning, attaching to existing simulators, shell commands or project launch overrides. */
class SimulatorVerification {
    constructor(storage) {
        this.storage = storage;
        this.active = new Set();
    }
    dispose() { for (const controller of this.active) {
        controller.abort();
    } }
    async run(id, options, signal, output) {
        if (!options.profile.platforms.includes(process.platform)) {
            throw new Error('Simulator verification is not reviewed for this platform.');
        }
        await options.guard();
        for (const name of ['bin', 'build-sim', 'out']) {
            const target = path.join(options.appDirectory, name), stat = await fs.promises.lstat(target).catch(() => undefined);
            if (stat?.isSymbolicLink()) {
                throw new Error('Simulator build directories must not be symbolic links: ' + name);
            }
        }
        const before = await options.inputs();
        output('Building simulator from selected devkit SDK ' + options.profile.sdkVersion + '…\n');
        await options.build();
        await options.guard();
        const inputs = await options.inputs();
        if (Buffer.byteLength(JSON.stringify(inputs)) > 512 * 1024) {
            throw new Error('Simulator input evidence exceeds 512 KiB.');
        }
        if ((0, ConnectionConfig_1.fingerprint)(before) !== (0, ConnectionConfig_1.fingerprint)(inputs)) {
            throw new Error('Build updated project inputs. Re-read the project and retry simulator verification with a new requestId.');
        }
        const app = await fs.promises.realpath(options.appDirectory), bin = path.join(app, 'bin');
        let executable, windowsIdentity;
        if (process.platform === 'win32') {
            const targets = (await fs.promises.readdir(app)).filter(name => /^[a-z]{3}_[A-Za-z0-9_]+\.target$/.test(name));
            if (targets.length !== 1) {
                throw new Error('The selected devkit requires exactly one application target marker.');
            }
            executable = path.join(bin, path.basename(targets[0], '.target') + '.exe');
            const wrapper = await fs.promises.readFile(path.join(app, 'src', 'app.h'), 'utf8');
            const declared = wrapper.match(/^\s*#define\s+APP_DIR\s+"([^"]*)"/m)?.[1];
            if (declared === undefined || await fs.promises.realpath(path.resolve(bin, declared)) !== app || options.appTitle === undefined) {
                throw new Error('Windows simulator application identity is not in the reviewed project layout.');
            }
            // APP_DIR is normally ../ on Windows, so the devkit intentionally reports an empty final component.
            windowsIdentity = declared.split(/[\\/]/).pop() + ' ' + options.appTitle;
        }
        else {
            executable = path.join(bin, 'app_' + path.basename(path.dirname(app)));
            const cache = await fs.promises.readFile(path.join(app, 'build-sim', 'CMakeCache.txt'), 'utf8');
            const home = cache.match(/^CMAKE_HOME_DIRECTORY:INTERNAL=(.+)$/m)?.[1]?.trim();
            const appInput = cache.match(/^APP_DIR:(?:UNINITIALIZED|PATH|STRING)=(.+)$/m)?.[1]?.trim();
            if (!home || !appInput || await fs.promises.realpath(home) !== await fs.promises.realpath(options.sdkRoot) || await fs.promises.realpath(appInput) !== app) {
                throw new Error('Simulator build cache does not identify the selected devkit and connected app.');
            }
            const built = await fs.promises.readFile(path.join(app, 'build-sim', 'octavios_sim'));
            if (digest(built) !== digest(await fs.promises.readFile(executable))) {
                throw new Error('Installed simulator executable differs from the selected devkit build.');
            }
        }
        const actual = await fs.promises.realpath(executable), relative = path.relative(options.project, actual);
        if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
            throw new Error('Simulator executable escapes the connected project.');
        }
        const executableSha256 = digest(await fs.promises.readFile(actual));
        const directory = this.directory(options.owner, id);
        await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 });
        if (/[\r\n]/.test(directory)) {
            throw new Error('Simulator artifact directory contains an invalid line separator.');
        }
        const reservation = net.createServer();
        const port = await new Promise((resolve, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', () => resolve(reservation.address().port)); });
        await new Promise(resolve => reservation.close(() => resolve()));
        const controller = new AbortController(), cancel = () => controller.abort();
        this.active.add(controller);
        signal.addEventListener('abort', cancel, { once: true });
        if (signal.aborted) {
            controller.abort();
        }
        const timeout = setTimeout(cancel, 60000);
        timeout.unref();
        let child, closed = false, stopping = false, unexpectedExit = false, logs = '', spawnError;
        const checks = [], captures = [];
        const logNames = ['log_1.txt', 'log_2.txt'];
        const offsets = await Promise.all(logNames.map(name => fs.promises.stat(path.join(bin, name)).then(stat => stat.size, () => 0)));
        const check = async () => { if (controller.signal.aborted) {
            throw new Error('Simulator verification cancelled or exceeded its 60-second runtime limit.');
        } if (spawnError) {
            throw spawnError;
        } if (closed) {
            throw new Error('Simulator exited before verification completed.');
        } await options.guard(); };
        const ask = async (command) => { await check(); const reply = await this.command(port, command, controller.signal); const name = command.split(' ')[0], expected = { info: /^ok info /, idle: /^ok idle$/, shot: /^ok shot \d+ \d+ \d+ \d+$/, face: /^ok camera -?\d+ -?\d+$/, twist: /^ok twist$/, shake: /^ok shake$/, tap: /^ok tap$/ }; if (!expected[name]?.test(reply)) {
            throw new Error('Simulator rejected ' + name + ': ' + reply);
        } checks.push({ command, reply }); return reply; };
        try {
            await check();
            child = cp.spawn(actual, ['--mcp-port', String(port)], { cwd: bin, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
            child.once('error', error => { spawnError = error; });
            child.once('close', () => { closed = true; unexpectedExit = !stopping; });
            const trace = (data) => { const text = data.toString(); logs = (logs + text).slice(-65536); output(text); };
            child.stdout?.on('data', trace);
            child.stderr?.on('data', trace);
            const deadline = Date.now() + 15000, marker = '[mcp] control socket listening on 127.0.0.1:' + port + ' ';
            while (!logs.includes(marker)) {
                await check();
                if (process.platform === 'win32') {
                    for (let i = 0; i < logNames.length; i++) {
                        const handle = await fs.promises.open(path.join(bin, logNames[i]), 'r').catch(() => undefined);
                        if (handle) {
                            try {
                                const buffer = Buffer.alloc(65536);
                                const read = await handle.read(buffer, 0, buffer.length, offsets[i]);
                                logs = (logs + buffer.subarray(0, read.bytesRead).toString()).slice(-65536);
                                offsets[i] += read.bytesRead;
                            }
                            finally {
                                await handle.close();
                            }
                        }
                    }
                }
                if (logs.includes(marker)) {
                    break;
                }
                if (Date.now() > deadline) {
                    throw new Error('Owned simulator did not announce its requested control port. No existing simulator was contacted.');
                }
                await this.delay(100, controller.signal);
            }
            const dimensions = parseSimulatorInfo(await ask('info'), port, path.basename(app), windowsIdentity);
            const capture = async () => {
                const captureId = 'capture-' + captures.length, file = path.join(directory, captureId + '.png');
                await ask('shot 640 ' + file);
                const bytes = await this.captureBytes(file);
                await fs.promises.chmod(file, 0o600);
                captures.push({ id: captureId, path: file, sha256: digest(bytes), ...png(bytes) });
            };
            await ask('idle');
            await this.delay(500, controller.signal);
            await capture();
            for (const step of options.steps) {
                await check();
                switch (step.action) {
                    case 'wait':
                        await this.delay(step.milliseconds, controller.signal);
                        break;
                    case 'capture':
                        await capture();
                        break;
                    case 'face':
                        await ask('face ' + step.plane);
                        break;
                    case 'twist':
                        await ask('twist ' + step.twistId);
                        break;
                    case 'shake':
                        await ask('shake');
                        break;
                    case 'tap':
                        await ask('tap ' + Math.round(step.x * Math.max(0, dimensions.width - 1)) + ' ' + Math.round(step.y * Math.max(0, dimensions.height - 1)));
                        break;
                }
            }
            await ask('idle');
            await capture();
            await check();
            if ((0, ConnectionConfig_1.fingerprint)(inputs) !== (0, ConnectionConfig_1.fingerprint)(await options.inputs())) {
                throw new Error('Project inputs changed during simulator verification. Run it again after completing edits.');
            }
        }
        finally {
            stopping = true;
            clearTimeout(timeout);
            signal.removeEventListener('abort', cancel);
            controller.abort();
            this.active.delete(controller);
            if (child && !closed) {
                child.kill('SIGTERM');
                await Promise.race([new Promise(resolve => child.once('close', () => resolve())), new Promise(resolve => setTimeout(resolve, 1500))]);
                if (!closed) {
                    child.kill('SIGKILL');
                    await Promise.race([new Promise(resolve => child.once('close', () => resolve())), new Promise(resolve => setTimeout(resolve, 1500))]);
                }
                if (!closed) {
                    throw new Error('Could not confirm termination of the owned simulator process.');
                }
            }
        }
        if (unexpectedExit) {
            throw new Error('Simulator exited unexpectedly before owned cleanup.');
        }
        const result = { kind: 'devkit-simulator-v1', project: options.project, sdkVersion: options.profile.sdkVersion, sdkFingerprint: options.profile.sdkFingerprint,
            sources: options.profile.sources, executable: actual, executableSha256, inputs, pid: child.pid, cleanupConfirmed: closed, checks, captures,
            scope: 'Selected-devkit build, owned runtime startup, explicit command acknowledgements and captures. Visual/gameplay correctness requires review; hardware is not tested.' };
        await fs.promises.writeFile(path.join(directory, 'result.json'), JSON.stringify(result), { mode: 0o600, flag: 'wx' });
        return result;
    }
    directory(owner, id) {
        if (!path.isAbsolute(this.storage)) {
            throw new Error('Extension simulator artifact storage is unavailable.');
        }
        if (!/^[a-f0-9]{32}$/.test(id)) {
            throw new Error('Invalid simulator verification operation ID.');
        }
        return path.join(this.storage, 'simulator-verification', (0, ConnectionConfig_1.fingerprint)(owner), id);
    }
    async captureBytes(file) {
        const stat = await fs.promises.lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) {
            throw new Error('Simulator capture must be a regular PNG smaller than 1 MiB.');
        }
        const bytes = await fs.promises.readFile(file);
        if (bytes.length > 1024 * 1024) {
            throw new Error('Simulator capture exceeds 1 MiB.');
        }
        png(bytes);
        return bytes;
    }
    async capture(owner, operationId, captureId) {
        if (!/^capture-\d{1,2}$/.test(captureId)) {
            throw new Error('Invalid simulator capture ID.');
        }
        const directory = this.directory(owner, operationId);
        for (const folder of [path.dirname(directory), directory]) {
            if ((await fs.promises.lstat(folder)).isSymbolicLink()) {
                throw new Error('Simulator artifact folders cannot be symbolic links.');
            }
        }
        const manifest = path.join(directory, 'result.json'), stat = await fs.promises.lstat(manifest);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) {
            throw new Error('Simulator result is unavailable.');
        }
        const result = JSON.parse(await fs.promises.readFile(manifest, 'utf8'));
        const capture = result.captures.find(item => item.id === captureId);
        if (result.kind !== 'devkit-simulator-v1' || !result.cleanupConfirmed || !capture) {
            throw new Error('Capture not found for this connection.');
        }
        const bytes = await this.captureBytes(path.join(directory, captureId + '.png'));
        if (digest(bytes) !== capture.sha256) {
            throw new Error('Simulator capture changed after verification.');
        }
        return { operationId, captureId, width: capture.width, height: capture.height, sha256: capture.sha256,
            image: { mimeType: 'image/png', data: bytes.toString('base64') } };
    }
    async delay(ms, signal) {
        if (signal.aborted) {
            throw new Error('Simulator verification cancelled.');
        }
        return new Promise((resolve, reject) => { const cancel = () => { clearTimeout(timer); reject(new Error('Simulator verification cancelled.')); }; const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, ms); signal.addEventListener('abort', cancel, { once: true }); });
    }
    command(port, command, signal) {
        return new Promise((resolve, reject) => {
            let text = '', done = false;
            const socket = net.createConnection({ host: '127.0.0.1', port });
            const cancel = () => finish(new Error('Simulator verification cancelled.'));
            const finish = (error, value) => { if (done) {
                return;
            } done = true; signal.removeEventListener('abort', cancel); socket.destroy(); error ? reject(error) : resolve(value); };
            socket.setTimeout(8000, () => finish(new Error('Simulator command timed out.')));
            socket.once('connect', () => socket.write(command + '\n'));
            socket.on('error', error => finish(error));
            socket.once('end', () => finish(new Error('Simulator control connection closed.')));
            socket.on('data', data => { text += data.toString(); if (text.length > 8192) {
                finish(new Error('Simulator reply exceeds its limit.'));
            }
            else if (text.includes('\n')) {
                finish(undefined, text.split('\n')[0].replace(/\r$/, ''));
            } });
            signal.addEventListener('abort', cancel, { once: true });
            if (signal.aborted) {
                cancel();
            }
        });
    }
}
exports.SimulatorVerification = SimulatorVerification;
//# sourceMappingURL=SimulatorVerification.js.map