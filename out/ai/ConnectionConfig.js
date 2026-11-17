"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assistants = exports.connectionDisplayName = void 0;
exports.fingerprint = fingerprint;
exports.connectionFingerprint = connectionFingerprint;
exports.readConnection = readConnection;
exports.editConnection = editConnection;
const crypto = require("crypto");
const smol_toml_1 = require("smol-toml");
exports.connectionDisplayName = 'WOWCube Development Kit';
/** Only connection setup knows which assistant is being used. */
exports.assistants = [
    { id: 'codex', diagnosticProvider: 'codex-config', label: 'Codex', extensionId: 'openai.chatgpt', executable: 'codex',
        configFile: '.codex/config.toml', format: 'toml', setupUrl: 'https://developers.openai.com/codex/ide/',
        desktopApps: [
            { bundle: 'Codex.app', label: 'Codex desktop app', cliPaths: ['Contents/Resources/codex', 'Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'] },
            { bundle: 'ChatGPT.app', label: 'Codex in the ChatGPT desktop app', requireCli: true,
                cliPaths: ['Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'] }
        ] },
    { id: 'claude', diagnosticProvider: 'claude-code', label: 'Claude Code', extensionId: 'anthropic.claude-code', executable: 'claude',
        configFile: '.mcp.json', format: 'json', setupUrl: 'https://code.claude.com/docs/en/desktop',
        extensionSetupUrl: 'https://code.claude.com/docs/en/vs-code',
        extensionGuide: {
            surface: 'the Claude Code panel in VS Code',
            trust: 'Enable the Claude Code extension and sign in if needed. Approve this project’s WOWCube MCP server when Claude prompts.',
            tools: 'Start a new Claude Code conversation in this exact project folder to load .mcp.json. Use /mcp in the Claude panel to inspect or reconnect WOWCube if needed. No separate CLI installation is required.',
            waiting: 'Waiting for Claude Code to use the WOWCube tools… Keep this project open in VS Code. The desktop app and VS Code extension share this connection; either can verify it.'
        },
        desktopApps: [{ bundle: 'Claude.app', label: 'Claude desktop app (Code tab)', cliPaths: [] }],
        connectionGuide: {
            surface: 'Claude desktop’s Code tab, in a local session',
            trust: 'Allow access to this project if Claude asks. Approve the project’s WOWCube MCP server when prompted.',
            tools: 'Use the original project folder, not a separate worktree or cloud session. If a session was already open, start a new local session on this folder to load .mcp.json.',
            waiting: 'Waiting for Claude Code to use the WOWCube tools… Keep this project open in VS Code. If the Code tab shows “Get Claude Code”, enable Claude Code access in your account first.'
        } }
];
const begin = '# BEGIN WOWCube SDK managed MCP connection';
const end = '# END WOWCube SDK managed MCP connection';
function canonical(value) {
    if (Array.isArray(value)) {
        return '[' + value.map(canonical).join(',') + ']';
    }
    if (value && typeof value === 'object') {
        return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
    }
    return JSON.stringify(value) ?? 'undefined';
}
function fingerprint(value) {
    return crypto.createHash('sha256').update(canonical(value)).digest('hex');
}
/** Ownership covers launcher/transport identity; client approval/tool preferences remain client-owned. */
function connectionFingerprint(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return fingerprint(value);
    }
    const entry = value;
    return fingerprint(Object.fromEntries(['type', 'command', 'args', 'env', 'url', 'cwd'].filter(key => entry[key] !== undefined).map(key => [key, entry[key]])));
}
function object(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('The assistant configuration must contain JSON/TOML objects.');
    }
    return value;
}
function readConnection(text, adapter) {
    const root = object(text.trim() ? adapter.format === 'toml' ? (0, smol_toml_1.parse)(text) : JSON.parse(text) : {});
    const servers = root[adapter.format === 'toml' ? 'mcp_servers' : 'mcpServers'];
    return servers === undefined ? undefined : object(servers).wowcube;
}
/** Preserve unrelated settings and refuse to overwrite user-modified entries. */
function editConnection(text, adapter, command, ownedFingerprint, ownedTransportFingerprint) {
    const root = object(text.trim() ? adapter.format === 'toml' ? (0, smol_toml_1.parse)(text) : JSON.parse(text) : {});
    const key = adapter.format === 'toml' ? 'mcp_servers' : 'mcpServers';
    const servers = root[key] === undefined ? {} : object(root[key]);
    const existing = servers.wowcube;
    const managed = command ? adapter.format === 'json' ? { type: 'stdio', ...command } : { name: exports.connectionDisplayName, ...command } : undefined;
    // A byte-preserving no-op can recover an orphaned entry only when its exact transport
    // already matches this project's expected private bridge. Never replace an unknown launcher.
    if (existing !== undefined && managed !== undefined && connectionFingerprint(existing) === connectionFingerprint(managed)) {
        return text;
    }
    const desired = managed ? { ...(existing === undefined ? {} : object(existing)), ...managed } : undefined;
    if (existing !== undefined && (!ownedFingerprint || fingerprint(existing) !== ownedFingerprint) &&
        (!ownedTransportFingerprint || connectionFingerprint(existing) !== ownedTransportFingerprint)) {
        throw new Error('The existing wowcube connection was created or modified outside this setup. It has been preserved. Rename or remove it manually before reconnecting.');
    }
    if (existing === undefined && desired === undefined) {
        return text;
    }
    if (adapter.format === 'json') {
        if (desired === undefined) {
            delete servers.wowcube;
        }
        else {
            servers.wowcube = desired;
        }
        root[key] = servers;
        return JSON.stringify(root, null, 2) + '\n';
    }
    let updated = text;
    const start = text.indexOf(begin);
    if (existing !== undefined) {
        const finish = text.indexOf(end, start);
        if (start < 0 || finish < 0 || text.indexOf(begin, start + begin.length) >= 0 || text.indexOf(end, finish + end.length) >= 0) {
            throw new Error('The managed connection markers are missing or ambiguous. The configuration has been preserved.');
        }
        updated = text.slice(0, start) + text.slice(finish + end.length).replace(/^\r?\n/, '');
    }
    if (desired !== undefined) {
        updated = updated.trimEnd() + '\n\n' + begin + '\n' + (0, smol_toml_1.stringify)({ mcp_servers: { wowcube: desired } }) + '\n' + end + '\n';
    }
    // Markers inside a TOML multiline string must never cause unrelated data loss.
    const after = object(updated.trim() ? (0, smol_toml_1.parse)(updated) : {});
    const afterServers = after[key] === undefined ? {} : object(after[key]);
    const beforeOthers = { ...servers };
    delete beforeOthers.wowcube;
    const afterOthers = { ...afterServers };
    delete afterOthers.wowcube;
    const beforeRoot = { ...root };
    delete beforeRoot[key];
    const afterRoot = { ...after };
    delete afterRoot[key];
    if (canonical(beforeRoot) !== canonical(afterRoot) || canonical(beforeOthers) !== canonical(afterOthers) ||
        canonical(afterServers.wowcube) !== canonical(desired)) {
        throw new Error('Cannot safely update this TOML configuration. Its contents have been preserved.');
    }
    return updated;
}
//# sourceMappingURL=ConnectionConfig.js.map