import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as cp from 'child_process';

/** Finds adapters outside the GUI application's PATH without changing user settings. */
export class SimulatorDebugAdapter
{
    public static async resolve(folder: vscode.WorkspaceFolder, config: vscode.DebugConfiguration): Promise<string | undefined>
    {
        // LLDB DAP handles explicit overrides (including VS Code variables) and remote adapters.
        if (config.debugAdapterPort !== undefined || config.debugAdapterExecutable)
        {
            return undefined;
        }
        const configured = vscode.workspace.getConfiguration('lldb-dap', folder.uri).get<string>('executable-path');
        if (configured) { return undefined; }

        const executable = async (filename: string): Promise<boolean> =>
        {
            try
            {
                if (!(await fs.promises.stat(filename)).isFile()) { return false; }
                await fs.promises.access(filename, fs.constants.X_OK);
                return true;
            }
            catch { return false; }
        };
        const apple = await new Promise<string | undefined>(resolve =>
            cp.execFile('/usr/bin/xcrun', ['--find', 'lldb-dap'], {timeout: 5000, maxBuffer: 65536}, (error, stdout) =>
                resolve(error ? undefined : stdout.trim())));
        if (apple && path.isAbsolute(apple) && await executable(apple)) { return apple; }

        const custom = vscode.workspace.getConfiguration('wowsdk', folder.uri).get<string[]>('buildTools.paths', []);
        const directories = [
            ...custom.flatMap(directory => [directory, path.join(directory, 'bin')]),
            ...(process.env.PATH || '').split(path.delimiter),
            // Homebrew LLDB is keg-only; older LLVM packages also included the adapter.
            ...['/opt/homebrew', '/usr/local'].flatMap(prefix =>
                [path.join(prefix, 'opt/lldb/bin'), path.join(prefix, 'opt/llvm/bin'), path.join(prefix, 'bin')]),
            '/Library/Developer/CommandLineTools/usr/bin'
        ];
        for (const directory of new Set(directories.filter(directory => path.isAbsolute(directory))))
        {
            const filename = path.join(directory, 'lldb-dap');
            if (await executable(filename)) { return filename; }
        }
        throw new Error('LLDB DAP is installed, but the lldb-dap executable is missing. '+
            'Full Xcode is not required. With Homebrew, run brew install lldb, then start debugging again. '+
            'For another LLVM installation, set lldb-dap.executable-path to its lldb-dap executable '+
            '(for example '+(os.arch() === 'arm64' ? '/opt/homebrew' : '/usr/local')+'/opt/lldb/bin/lldb-dap). '+
            'Apple Command Line Tools alone may not include this adapter.');
    }
}
