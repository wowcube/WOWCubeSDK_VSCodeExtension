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
        return { devices: devices.map(device => ({ ...device, selected: device.mac === current?.mac?.toLowerCase(), busy: Configuration_1.Configuration.isDeviceBusy(device.mac), connectionStatus: 'unknown' })),
            selectedDevice: current ? { name: current.name, mac: current.mac } : null, source: 'cached paired-device discovery; connection status has not been probed' };
    }
    static async probe(mac) {
        if (!/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(mac)) {
            throw new Error('Invalid paired-device MAC.');
        }
        if (Configuration_1.Configuration.isDeviceBusy(mac)) {
            throw new Error('The device is busy.');
        }
        Configuration_1.Configuration.setDeviceBusy(mac, true);
        try {
            return await new Promise((resolve, reject) => {
                cp.execFile(path.join(Configuration_1.Configuration.getUtilsPath(), Configuration_1.Configuration.getLoader()), ['ci', '-f', '-a', mac], { timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
                    if (error || /\berror:/i.test(stdout + '\n' + stderr)) {
                        reject(new Error('Device status probe failed.'));
                        return;
                    }
                    resolve({ connected: true, firmware: stdout.split(/\r?\n/).find(line => line.includes('Firmware:')) });
                });
            });
        }
        finally {
            Configuration_1.Configuration.setDeviceBusy(mac, false);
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
//# sourceMappingURL=DeviceDiscovery.js.map