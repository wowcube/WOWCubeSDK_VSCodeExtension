"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readCodexConfiguration = readCodexConfiguration;
exports.interpretCodexConfiguration = interpretCodexConfiguration;
const cp = require("child_process");
const path = require("path");
const smol_toml_1 = require("smol-toml");
const ConnectionConfig_1 = require("./ConnectionConfig");
/** Only initialize and config/read are sent: no threads, tool calls, edits or trust changes. */
function readCodexConfiguration(executable, project, timeoutMs = 12000) {
    return new Promise((resolve, reject) => {
        const child = cp.spawn(executable, ['app-server'], { cwd: project, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        let done = false, buffer = '', size = 0, initialized = false;
        const finish = (error, value) => {
            if (done) {
                return;
            }
            done = true;
            clearTimeout(timer);
            child.stdin.end();
            child.kill();
            const force = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) {
                child.kill('SIGKILL');
            } }, 500);
            force.unref();
            child.once('close', () => clearTimeout(force));
            if (error) {
                reject(error);
            }
            else {
                resolve(value);
            }
        };
        const timer = setTimeout(() => finish(new Error('Codex configuration check timed out.')), timeoutMs);
        const send = (message) => child.stdin.write(JSON.stringify(message) + '\n');
        child.stdin.on('error', () => finish(new Error('Codex configuration check could not communicate with the installed client.')));
        child.on('error', () => finish(new Error('The installed Codex executable could not be started.')));
        child.on('exit', () => finish(new Error('Codex exited before returning its configuration.')));
        // Drain stderr without retaining credentials, configuration values, or raw provider errors.
        child.stderr.on('data', () => { });
        child.stdout.setEncoding('utf8');
        child.stdout.on('error', () => finish(new Error('Codex configuration output could not be read.')));
        child.stderr.on('error', () => { });
        child.stdout.on('data', (chunk) => {
            if (done) {
                return;
            }
            size += Buffer.byteLength(chunk);
            if (size > 2 * 1024 * 1024) {
                finish(new Error('Codex configuration response exceeded the diagnostic size limit.'));
                return;
            }
            buffer += chunk;
            let newline;
            while (!done && (newline = buffer.indexOf('\n')) >= 0) {
                const line = buffer.slice(0, newline);
                buffer = buffer.slice(newline + 1);
                let message;
                try {
                    message = JSON.parse(line);
                }
                catch {
                    continue;
                }
                if (!message || typeof message !== 'object' || Array.isArray(message)) {
                    continue;
                }
                if (message.id !== 1 && message.id !== 2) {
                    continue;
                }
                if (message.error) {
                    finish(new Error('Codex could not read its effective configuration. Review its configuration file and client version.'));
                    return;
                }
                if (message.id === 1 && !initialized) {
                    initialized = true;
                    send({ method: 'initialized', params: {} });
                    send({ id: 2, method: 'config/read', params: { cwd: project, includeLayers: true } });
                }
                else if (message.id === 2 && initialized) {
                    finish(undefined, message.result);
                }
            }
        });
        send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'wowcube_connection_diagnostics', version: '1.0.0' }, capabilities: { experimentalApi: true } } });
    });
}
const normalized = (value) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
/** Strip raw configuration at the provider boundary. Only human-readable checks leave this adapter. */
function interpretCodexConfiguration(value, project, expected) {
    const result = value;
    if (!result || !result.config || typeof result.config !== 'object' || Array.isArray(result.config) || !Array.isArray(result.layers)) {
        return [{ id: 'client-config', label: 'Codex configuration', status: 'unknown', detail: 'This Codex version did not return the supported configuration format.', remedy: 'Update Codex or compare the project connection settings manually.' }];
    }
    const layer = result.layers.find((item) => item?.name?.type === 'project' && typeof item.name.dotCodexFolder === 'string' &&
        normalized(item.name.dotCodexFolder) === normalized(path.join(project, '.codex')));
    const checks = [];
    if (layer?.disabledReason) {
        const trustBlocked = /trust/i.test(String(layer.disabledReason));
        const example = (0, smol_toml_1.stringify)({ projects: { [project]: { trust_level: 'trusted' } } }).trim();
        checks.push({ id: 'client-project-config', label: 'Codex project configuration', status: 'fail',
            detail: trustBlocked ? 'Codex does not trust this folder and ignores its project configuration, including the WOWCube entry.' : 'Codex disables the configuration layer for this project, so it cannot load this project’s WOWCube entry.',
            remedy: trustBlocked ? 'If you trust this folder, review its entry in the Codex settings file. The intended setting is:\n' + example + '\nEdit an existing entry rather than adding a duplicate. Trust enables this project’s configuration, hooks and execution policies. No trust setting was changed by this check.' :
                'Review Codex project configuration and policy settings. This check did not change them.', action: 'clientSettings' });
    }
    else {
        checks.push({ id: 'client-project-config', label: 'Codex project configuration', status: layer ? 'pass' : 'unknown',
            detail: layer ? 'Codex includes this exact project’s configuration layer.' : 'Codex did not report a configuration layer for this folder.',
            remedy: layer ? undefined : 'Confirm the Codex project uses the exact folder shown above. This page will detect the saved connection automatically.' });
    }
    const entry = result.config.mcp_servers?.wowcube;
    if (!entry) {
        checks.push({ id: 'client-tools', label: 'WOWCube entry loaded by Codex', status: 'fail', detail: 'The effective Codex configuration has no wowcube MCP entry.', remedy: 'Resolve the project configuration requirement above, then reload the tools in Codex. This page updates automatically.' });
    }
    else if (entry.enabled === false) {
        checks.push({ id: 'client-tools', label: 'WOWCube entry loaded by Codex', status: 'fail', detail: 'The wowcube MCP server is disabled in Codex.', remedy: 'Review enabled=false in Codex’s effective MCP settings; enable this server only if intended.', action: 'clientSettings' });
    }
    else if (expected && (0, ConnectionConfig_1.fingerprint)({ command: entry.command, args: entry.args || [], env: entry.env || {} }) !== (0, ConnectionConfig_1.fingerprint)(expected)) {
        checks.push({ id: 'client-tools', label: 'WOWCube entry loaded by Codex', status: 'fail', detail: 'Codex resolves a different WOWCube command or connection than this VS Code project.', remedy: 'Review project/global overrides and reconnect this project. Do not copy another project’s connection.', action: 'connectionFile' });
    }
    else if (entry.disabled_tools?.includes('wowcube_get_project') || Array.isArray(entry.enabled_tools) && !entry.enabled_tools.includes('wowcube_get_project')) {
        checks.push({ id: 'client-tools', label: 'WOWCube entry loaded by Codex', status: 'fail', detail: 'Codex tool filtering disables wowcube_get_project, which is needed for verification.', remedy: 'Review the server’s enabled_tools/disabled_tools policy in Codex.', action: 'clientSettings' });
    }
    else {
        checks.push({ id: 'client-tools', label: 'WOWCube entry loaded by Codex', status: 'pass', detail: 'Codex’s effective configuration enables the expected WOWCube entry for this folder. This does not establish that an existing chat has reloaded it.' });
    }
    return checks;
}
//# sourceMappingURL=CodexDiagnostics.js.map