import * as cp from 'child_process';
import * as path from 'path';
import {Configuration} from './Configuration';

export interface PairedDevice {name:string; mac:string;}
/** Shared paired-device discovery for the sidebar and MCP. Does not pair devices. */
export class DeviceDiscovery
{
    private static pending?:Promise<PairedDevice[]>;
    public static list():{devices:(PairedDevice & {selected:boolean; busy:boolean; connectionStatus:'unknown'})[]; selectedDevice:PairedDevice | null; source:string}
    {
        const current = Configuration.getCurrentDevice();
        const devices:PairedDevice[] = [];
        for(const item of Configuration.getLastDetectedDevices() || [])
        {
            const value = item as PairedDevice;
            if(typeof value.name === 'string' && typeof value.mac === 'string' && /^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(value.mac) &&
                !devices.some(device => device.mac.toLowerCase() === value.mac.toLowerCase())) { devices.push({name:value.name,mac:value.mac.toLowerCase()}); }
        }
        return {devices:devices.map(device => ({...device,selected:device.mac === current?.mac?.toLowerCase(),busy:Configuration.isDeviceBusy(device.mac),connectionStatus:'unknown'})),
            selectedDevice:current ? {name:current.name,mac:current.mac} : null,source:'cached paired-device discovery; connection status has not been probed'};
    }
    public static async probe(mac:string):Promise<{connected:boolean; firmware?:string}>
    {
        if(!/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(mac)) { throw new Error('Invalid paired-device MAC.'); }
        if(Configuration.isDeviceBusy(mac)) { throw new Error('The device is busy.'); }
        Configuration.setDeviceBusy(mac,true);
        try
        {
            return await new Promise((resolve,reject) => {
                cp.execFile(path.join(Configuration.getUtilsPath(),Configuration.getLoader()),['ci','-f','-a',mac],
                    {timeout:15000,maxBuffer:1024*1024,windowsHide:true},(error,stdout,stderr) => {
                        if(error || /\berror:/i.test(stdout+'\n'+stderr)) { reject(new Error('Device status probe failed.')); return; }
                        resolve({connected:true,firmware:stdout.split(/\r?\n/).find(line => line.includes('Firmware:'))});
                    });
            });
        }
        finally { Configuration.setDeviceBusy(mac,false); }
    }
    public static async scan():Promise<PairedDevice[]>
    {
        if(Configuration.isLinux()) { throw new Error('Paired-device discovery is not supported on this platform by the extension.'); }
        if(this.pending) { return this.pending; }
        if(Configuration.isAnyDeviceBusy()) { throw new Error('A WOWCube device is busy. Wait for its operation before scanning.'); }
        this.pending = new Promise<PairedDevice[]>((resolve,reject) => {
            cp.execFile(path.join(Configuration.getUtilsPath(),Configuration.getLoader()),['dd'],{timeout:60000,maxBuffer:1024*1024,windowsHide:true},(error,stdout,stderr) => {
                if(error || /\berror:/i.test(stdout+'\n'+stderr)) { reject(new Error('Paired-device discovery failed. Check the devkit loader, Bluetooth permissions and device pairing.')); return; }
                const devices:PairedDevice[] = [];
                for(const line of stdout.split(/\r?\n/))
                {
                    const match = /^Name:\s*(.*?)\s+Mac:\s*([0-9a-f]{2}(?::[0-9a-f]{2}){5})\s*$/i.exec(line);
                    if(match && !devices.some(device => device.mac === match[2].toLowerCase())) { devices.push({name:match[1],mac:match[2].toLowerCase()}); }
                }
                Promise.resolve(Configuration.setLastDetectedDevices(devices)).then(() => resolve(devices),reject);
            });
        });
        try { return await this.pending; } finally { this.pending = undefined; }
    }
}
