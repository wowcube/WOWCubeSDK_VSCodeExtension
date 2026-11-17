"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runBuildProcess = runBuildProcess;
const cp = require("child_process");
/** Cancel the process tree, rather than just the shell which launched a build. */
function runBuildProcess(command, args, options, output, signal) {
    if (signal?.aborted) {
        return Promise.reject(new Error('Build cancelled.'));
    }
    return new Promise((resolve, reject) => {
        const windows = process.platform === 'win32';
        const child = cp.spawn(command, args, { ...options, detached: !windows, windowsHide: true });
        let forced;
        const kill = (force) => {
            if (!child.pid) {
                return;
            }
            if (windows) {
                const killer = cp.spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
                killer.on('error', () => child.kill());
            }
            else {
                try {
                    process.kill(-child.pid, force ? 'SIGKILL' : 'SIGTERM');
                }
                catch {
                    child.kill(force ? 'SIGKILL' : 'SIGTERM');
                }
            }
        };
        const cancel = () => { kill(false); forced = setTimeout(() => kill(true), 2000); forced.unref(); };
        const clean = () => { signal?.removeEventListener('abort', cancel); if (forced) {
            clearTimeout(forced);
        } };
        child.stdout?.on('data', data => output(data.toString()));
        child.stderr?.on('data', data => output(data.toString()));
        child.once('error', error => { clean(); reject(error); });
        child.once('close', code => {
            if (signal?.aborted) {
                kill(true);
            }
            clean();
            if (signal?.aborted) {
                reject(new Error('Build cancelled. Generated files and saved edits may remain.'));
            }
            else if (code !== 0) {
                reject(new Error(command + ' failed with exit code ' + code + '.'));
            }
            else {
                resolve();
            }
        });
        signal?.addEventListener('abort', cancel, { once: true });
        if (signal?.aborted) {
            cancel();
        }
    });
}
//# sourceMappingURL=BuildProcess.js.map