import * as cp from 'child_process';
import * as path from 'path';
import {Configuration} from './Configuration';

export interface PairedDevice {name:string; mac:string;}
export interface ConnectionVerification {status:'connected' | 'timed-out' | 'cancelled'; attempts:number; elapsedMs:number; checkedAt?:string; firmware?:string; reason?:string;}
interface RecoveryOptions {signal?:AbortSignal; output?:(text:string) => void; status?:(mac:string,value:number) => void; settleMs?:number; retryMs?:number; timeoutMs?:number;}
/** Shared paired-device discovery for the sidebar and MCP. Does not pair devices. */
export class DeviceDiscovery
{
    private static pending?:Promise<PairedDevice[]>;
    private static recoveries = new Map<string,Promise<ConnectionVerification>>();
    private static probes = new Map<string,Promise<{connected:boolean; firmware?:string}>>();
    private static observations = new Map<string,{connected:boolean; checkedAt:string}>();
    public static list():{devices:(PairedDevice & {selected:boolean; busy:boolean; connectionStatus:'connected' | 'disconnected' | 'connecting' | 'unknown'; lastCheckedAt?:string})[]; selectedDevice:PairedDevice | null; source:string}
    {
        const current = Configuration.getCurrentDevice();
        const devices:PairedDevice[] = [];
        for(const item of Configuration.getLastDetectedDevices() || [])
        {
            const value = item as PairedDevice;
            if(typeof value.name === 'string' && typeof value.mac === 'string' && /^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(value.mac) &&
                !devices.some(device => device.mac.toLowerCase() === value.mac.toLowerCase())) { devices.push({name:value.name,mac:value.mac.toLowerCase()}); }
        }
        return {devices:devices.map(device => {
            const observation = this.observations.get(device.mac);
            return {...device,selected:device.mac === current?.mac?.toLowerCase(),busy:Configuration.isDeviceBusy(device.mac) || this.isRecovering(device.mac),
                connectionStatus:this.isRecovering(device.mac) ? 'connecting' as const : observation ? observation.connected ? 'connected' as const : 'disconnected' as const : 'unknown' as const,lastCheckedAt:observation?.checkedAt};
        }),
            selectedDevice:current ? {name:current.name,mac:current.mac} : null,source:'cached paired-device discovery with timestamped connection-probe observations; scan refreshes both'};
    }
    public static async probe(mac:string):Promise<{connected:boolean; firmware?:string}>
    {
        const key = mac.toLowerCase();
        if(!/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(key)) { throw new Error('Invalid paired-device MAC.'); }
        const recovery = this.recoveries.get(key);
        if(recovery)
        {
            const result = await recovery;
            if(result.status !== 'connected') { throw new Error(result.reason || 'Post-upload connection was not verified.'); }
            return {connected:true,firmware:result.firmware};
        }
        const existing = this.probes.get(key);
        if(existing) { return existing; }
        if(Configuration.isDeviceBusy(key)) { throw Object.assign(new Error('The device is busy; retry its status check after the operation finishes.'),{code:'DEVICE_BUSY'}); }
        Configuration.setDeviceBusy(key,true);
        const pending = this.readStatus(key,15000).then(result => {
            this.observations.set(key,{connected:result.connected,checkedAt:new Date().toISOString()}); return result;
        },error => {
            this.observations.set(key,{connected:false,checkedAt:new Date().toISOString()}); throw error;
        }).finally(() => { Configuration.setDeviceBusy(key,false); this.probes.delete(key); });
        this.probes.set(key,pending);
        return pending;
    }

    private static readStatus(mac:string, timeout:number, signal?:AbortSignal):Promise<{connected:boolean; firmware?:string}>
    {
        return new Promise((resolve,reject) => {
            cp.execFile(path.join(Configuration.getUtilsPath(),Configuration.getLoader()),['ci','-f','-a',mac],
                {timeout,maxBuffer:1024*1024,windowsHide:true,signal},(error,stdout,stderr) => {
                    if(error || /\berror:/i.test(stdout+'\n'+stderr)) { reject(new Error('Device status probe failed.')); return; }
                    resolve({connected:true,firmware:stdout.split(/\r?\n/).find(line => line.includes('Firmware:'))});
                });
        });
    }

    public static isRecovering(mac:string):boolean { return this.recoveries.has(mac.toLowerCase()); }

    /** Keep transfer success distinct from a bounded, automatic post-upload reconnect check. */
    public static waitForConnection(mac:string, options:RecoveryOptions = {}):Promise<ConnectionVerification>
    {
        const key = mac.toLowerCase(), existing = this.recoveries.get(key);
        if(existing) { return existing; }
        if(!/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/i.test(key)) { return Promise.reject(new Error('Invalid paired-device MAC.')); }
        const pending = this.recoverConnection(key,options).finally(() => this.recoveries.delete(key));
        this.recoveries.set(key,pending);
        return pending;
    }

    private static async recoverConnection(mac:string, options:RecoveryOptions):Promise<ConnectionVerification>
    {
        const started = Date.now(), deadline = started+(options.timeoutMs ?? 75000);
        const pause = (milliseconds:number) => new Promise<void>(resolve => {
            if(options.signal?.aborted || milliseconds <= 0) { resolve(); return; }
            const done = () => { clearTimeout(timer); options.signal?.removeEventListener('abort',done); resolve(); };
            const timer = setTimeout(done,milliseconds);
            options.signal?.addEventListener('abort',done,{once:true});
        });
        let attempts = 0, ownsBusy = false;
        options.status?.(mac,0);
        try
        {
            await this.probes.get(mac)?.catch(() => undefined);
            while(Configuration.isDeviceBusy(mac) && Date.now() < deadline && !options.signal?.aborted) { await pause(Math.min(250,deadline-Date.now())); }
            if(!options.signal?.aborted && Date.now() < deadline)
            {
                Configuration.setDeviceBusy(mac,true); ownsBusy = true;
                options.output?.('Package uploaded. Waiting for the device to settle, then verifying its connection automatically (up to 75 seconds).\n');
                await pause(Math.min(options.settleMs ?? 5000,deadline-Date.now()));
                while(!options.signal?.aborted && Date.now() < deadline)
                {
                    attempts++;
                    options.output?.('Post-upload connection check '+attempts+'...\n');
                    try
                    {
                        const result = await this.readStatus(mac,Math.max(1,Math.min(15000,deadline-Date.now())),options.signal);
                        if(options.signal?.aborted) { break; }
                        const checkedAt = new Date().toISOString();
                        this.observations.set(mac,{connected:true,checkedAt}); options.status?.(mac,1);
                        options.output?.('Device connection verified after upload.\n');
                        return {status:'connected',attempts,elapsedMs:Date.now()-started,checkedAt,firmware:result.firmware};
                    }
                    catch
                    {
                        if(options.signal?.aborted) { break; }
                        options.output?.('Device is not ready yet; retrying the connection check without uploading again.\n');
                        await pause(Math.min(options.retryMs ?? 3000,deadline-Date.now()));
                    }
                }
            }
            if(options.signal?.aborted)
            {
                this.observations.delete(mac); options.status?.(mac,2);
                return {status:'cancelled',attempts,elapsedMs:Date.now()-started,reason:'Connection verification cancelled after transfer; the package was already uploaded.'};
            }
            const checkedAt = new Date().toISOString();
            if(attempts) { this.observations.set(mac,{connected:false,checkedAt}); }
            else { this.observations.delete(mac); }
            options.status?.(mac,attempts ? -1 : 2);
            options.output?.('Package was uploaded, but the device connection could not be verified within the recovery window. Do not upload again automatically.\n');
            return {status:'timed-out',attempts,elapsedMs:Date.now()-started,checkedAt,reason:attempts ? 'Device did not respond before the recovery deadline.' : 'Device remained busy before status verification could start.'};
        }
        finally { if(ownsBusy) { Configuration.setDeviceBusy(mac,false); } }
    }

    /** A scan is complete only after fresh status checks have settled, even without a visible sidebar. */
    public static async refreshStatuses(status?:(mac:string, value:number) => void):Promise<void>
    {
        const devices = this.list().devices;
        // Bound parallel loader processes while allowing one unreachable cube to time out independently.
        for(let start = 0; start < devices.length; start += 4)
        {
            const results = await Promise.allSettled(devices.slice(start,start+4).map(async device => {
                const pending = this.probe(device.mac);
                if(this.probes.has(device.mac)) { status?.(device.mac,0); }
                try { await pending; status?.(device.mac,1); }
                catch(error)
                {
                    if((error as {code?:string}).code === 'DEVICE_BUSY') { throw error; }
                    status?.(device.mac,-1);
                }
            }));
            const failure = results.find((result):result is PromiseRejectedResult => result.status === 'rejected');
            if(failure) { throw failure.reason; }
        }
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
