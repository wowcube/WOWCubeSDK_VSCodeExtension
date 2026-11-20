"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DeviceDiscovery = void 0;
const cp = require("child_process");
const path = require("path");
const Configuration_1 = require("./Configuration");
/** Shared paired-device discovery for the sidebar and MCP. Does not pair devices. */
class DeviceDiscovery {
    static list() {
        const current = Configuration_1.Configuration.getCurrentDevice();
        const devices = [];
        for (const item of Configuration_1.Configuration.getLastDetectedDevices() || []) {
            const value = item;
            if (typeof value.name === 'string' && typeof value.mac === 'string' && /^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(value.mac) &&
                !devices.some(device => device.mac.toLowerCase() === value.mac.toLowerCase())) {
                devices.push({ name: value.name, mac: value.mac.toLowerCase() });
            }
        }
        return { devices: devices.map(device => {
                const observation = this.observations.get(device.mac);
                return { ...device, selected: device.mac === current?.mac?.toLowerCase(), busy: Configuration_1.Configuration.isDeviceBusy(device.mac) || this.isRecovering(device.mac),
                    connectionStatus: this.isRecovering(device.mac) ? 'connecting' : observation ? observation.connected ? 'connected' : 'disconnected' : 'unknown', lastCheckedAt: observation?.checkedAt };
            }),
            selectedDevice: current ? { name: current.name, mac: current.mac } : null, source: 'cached paired-device discovery with timestamped connection-probe observations; scan refreshes both' };
    }
    static async probe(mac) {
        const key = mac.toLowerCase();
        if (!/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(key)) {
            throw new Error('Invalid paired-device MAC.');
        }
        const recovery = this.recoveries.get(key);
        if (recovery) {
            const result = await recovery;
            if (result.status !== 'connected') {
                throw new Error(result.reason || 'Post-upload connection was not verified.');
            }
            return { connected: true, firmware: result.firmware };
        }
        const existing = this.probes.get(key);
        if (existing) {
            return existing;
        }
        if (Configuration_1.Configuration.isDeviceBusy(key)) {
            throw Object.assign(new Error('The device is busy; retry its status check after the operation finishes.'), { code: 'DEVICE_BUSY' });
        }
        Configuration_1.Configuration.setDeviceBusy(key, true);
        const pending = this.readStatus(key, 15000).then(result => {
            this.observations.set(key, { connected: result.connected, checkedAt: new Date().toISOString() });
            return result;
        }, error => {
            this.observations.set(key, { connected: false, checkedAt: new Date().toISOString() });
            throw error;
        }).finally(() => { Configuration_1.Configuration.setDeviceBusy(key, false); this.probes.delete(key); });
        this.probes.set(key, pending);
        return pending;
    }
    static readStatus(mac, timeout, signal) {
        return new Promise((resolve, reject) => {
            cp.execFile(path.join(Configuration_1.Configuration.getUtilsPath(), Configuration_1.Configuration.getLoader()), ['ci', '-f', '-a', mac], { timeout, maxBuffer: 1024 * 1024, windowsHide: true, signal }, (error, stdout, stderr) => {
                if (error || /\berror:/i.test(stdout + '\n' + stderr)) {
                    reject(new Error('Device status probe failed.'));
                    return;
                }
                resolve({ connected: true, firmware: stdout.split(/\r?\n/).find(line => line.includes('Firmware:')) });
            });
        });
    }
    static isRecovering(mac) { return this.recoveries.has(mac.toLowerCase()); }
    /** Keep transfer success distinct from a bounded, automatic post-upload reconnect check. */
    static waitForConnection(mac, options = {}) {
        const key = mac.toLowerCase(), existing = this.recoveries.get(key);
        if (existing) {
            return existing;
        }
        if (!/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(key)) {
            return Promise.reject(new Error('Invalid paired-device MAC.'));
        }
        const pending = this.recoverConnection(key, options).finally(() => this.recoveries.delete(key));
        this.recoveries.set(key, pending);
        return pending;
    }
    static async recoverConnection(mac, options) {
        const started = Date.now(), deadline = started + (options.timeoutMs ?? 75000);
        const pause = (milliseconds) => new Promise(resolve => {
            if (options.signal?.aborted || milliseconds <= 0) {
                resolve();
                return;
            }
            const done = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', done); resolve(); };
            const timer = setTimeout(done, milliseconds);
            options.signal?.addEventListener('abort', done, { once: true });
        });
        let attempts = 0, ownsBusy = false;
        options.status?.(mac, 0);
        try {
            await this.probes.get(mac)?.catch(() => undefined);
            while (Configuration_1.Configuration.isDeviceBusy(mac) && Date.now() < deadline && !options.signal?.aborted) {
                await pause(Math.min(250, deadline - Date.now()));
            }
            if (!options.signal?.aborted && Date.now() < deadline) {
                Configuration_1.Configuration.setDeviceBusy(mac, true);
                ownsBusy = true;
                options.output?.('Package uploaded. Waiting for the device to settle, then verifying its connection automatically (up to 75 seconds).\n');
                await pause(Math.min(options.settleMs ?? 5000, deadline - Date.now()));
                while (!options.signal?.aborted && Date.now() < deadline) {
                    attempts++;
                    options.output?.('Post-upload connection check ' + attempts + '...\n');
                    try {
                        const result = await this.readStatus(mac, Math.max(1, Math.min(15000, deadline - Date.now())), options.signal);
                        if (options.signal?.aborted) {
                            break;
                        }
                        const checkedAt = new Date().toISOString();
                        this.observations.set(mac, { connected: true, checkedAt });
                        options.status?.(mac, 1);
                        options.output?.('Device connection verified after upload.\n');
                        return { status: 'connected', attempts, elapsedMs: Date.now() - started, checkedAt, firmware: result.firmware };
                    }
                    catch {
                        if (options.signal?.aborted) {
                            break;
                        }
                        options.output?.('Device is not ready yet; retrying the connection check without uploading again.\n');
                        await pause(Math.min(options.retryMs ?? 3000, deadline - Date.now()));
                    }
                }
            }
            if (options.signal?.aborted) {
                this.observations.delete(mac);
                options.status?.(mac, 2);
                return { status: 'cancelled', attempts, elapsedMs: Date.now() - started, reason: 'Connection verification cancelled after transfer; the package was already uploaded.' };
            }
            const checkedAt = new Date().toISOString();
            if (attempts) {
                this.observations.set(mac, { connected: false, checkedAt });
            }
            else {
                this.observations.delete(mac);
            }
            options.status?.(mac, attempts ? -1 : 2);
            options.output?.('Package was uploaded, but the device connection could not be verified within the recovery window. Do not upload again automatically.\n');
            return { status: 'timed-out', attempts, elapsedMs: Date.now() - started, checkedAt, reason: attempts ? 'Device did not respond before the recovery deadline.' : 'Device remained busy before status verification could start.' };
        }
        finally {
            if (ownsBusy) {
                Configuration_1.Configuration.setDeviceBusy(mac, false);
            }
        }
    }
    /** A scan is complete only after fresh status checks have settled, even without a visible sidebar. */
    static async refreshStatuses(status) {
        const devices = this.list().devices;
        // Bound parallel loader processes while allowing one unreachable cube to time out independently.
        for (let start = 0; start < devices.length; start += 4) {
            const results = await Promise.allSettled(devices.slice(start, start + 4).map(async (device) => {
                const pending = this.probe(device.mac);
                if (this.probes.has(device.mac)) {
                    status?.(device.mac, 0);
                }
                try {
                    await pending;
                    status?.(device.mac, 1);
                }
                catch (error) {
                    if (error.code === 'DEVICE_BUSY') {
                        throw error;
                    }
                    status?.(device.mac, -1);
                }
            }));
            const failure = results.find((result) => result.status === 'rejected');
            if (failure) {
                throw failure.reason;
            }
        }
    }
    static async scan() {
        if (Configuration_1.Configuration.isLinux()) {
            throw new Error('Paired-device discovery is not supported on this platform by the extension.');
        }
        if (this.pending) {
            return this.pending;
        }
        if (Configuration_1.Configuration.isAnyDeviceBusy()) {
            throw new Error('A WOWCube device is busy. Wait for its operation before scanning.');
        }
        this.pending = new Promise((resolve, reject) => {
            cp.execFile(path.join(Configuration_1.Configuration.getUtilsPath(), Configuration_1.Configuration.getLoader()), ['dd'], { timeout: 60000, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
                if (error || /\berror:/i.test(stdout + '\n' + stderr)) {
                    reject(new Error('Paired-device discovery failed. Check the devkit loader, Bluetooth permissions and device pairing.'));
                    return;
                }
                const devices = [];
                for (const line of stdout.split(/\r?\n/)) {
                    const match = /^Name:\s*(.*?)\s+Mac:\s*([0-9a-f]{2}(?::[0-9a-f]{2}){5})\s*$/i.exec(line);
                    if (match && !devices.some(device => device.mac === match[2].toLowerCase())) {
                        devices.push({ name: match[1], mac: match[2].toLowerCase() });
                    }
                }
                Promise.resolve(Configuration_1.Configuration.setLastDetectedDevices(devices)).then(() => resolve(devices), reject);
            });
        });
        try {
            return await this.pending;
        }
        finally {
            this.pending = undefined;
        }
    }
}
exports.DeviceDiscovery = DeviceDiscovery;
DeviceDiscovery.recoveries = new Map();
DeviceDiscovery.probes = new Map();
DeviceDiscovery.observations = new Map();
//# sourceMappingURL=DeviceDiscovery.js.map