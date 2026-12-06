"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.findWindowsSdkLockOwners = findWindowsSdkLockOwners;
const child_process_1 = require("child_process");
const path = require("path");
const query = [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
    'Add-Type -Path $env:WOWCUBE_SDK_LOCK_SOURCE',
    '$apps = @([WowCubeSdkLocks]::Find($env:WOWCUBE_SDK_LOCK_TARGET))',
    'ConvertTo-Json -InputObject $apps -Compress'
].join('; ');
function findWindowsSdkLockOwners(sdkRoot) {
    const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return new Promise((resolve, reject) => {
        (0, child_process_1.execFile)(powershell, ['-NoProfile', '-NonInteractive', '-Command', query], {
            cwd: path.dirname(__dirname),
            windowsHide: true,
            timeout: 10000,
            env: { ...process.env,
                WOWCUBE_SDK_LOCK_SOURCE: path.join(__dirname, '..', 'media', 'windows-sdk-locks.cs'),
                WOWCUBE_SDK_LOCK_TARGET: sdkRoot }
        }, (error, stdout) => {
            if (error) {
                reject(error);
                return;
            }
            try {
                const owners = JSON.parse(stdout);
                resolve(owners.sort((a, b) => a.Name.localeCompare(b.Name) || a.Pid - b.Pid));
            }
            catch (parseError) {
                reject(parseError);
            }
        });
    });
}
//# sourceMappingURL=WindowsSdkLocks.js.map