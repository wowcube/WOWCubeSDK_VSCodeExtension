"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.callBridge = callBridge;
exports.main = main;
/** Standalone stdio entry point. Never import vscode or write logs to stdout. */
const fs = require("fs");
const http = require("http");
const ConnectionConfig_1 = require("./ConnectionConfig");
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const ToolCatalog_1 = require("./ToolCatalog");
async function callBridge(descriptorFile, payload, signal) {
    // Reload on every request: extension reloads rotate the port and credential.
    const descriptor = JSON.parse(await fs.promises.readFile(descriptorFile, 'utf8'));
    if (!Number.isInteger(descriptor.port) || descriptor.port < 1 || descriptor.port > 65535 || !/^[a-f0-9]{64}$/.test(descriptor.token)) {
        throw new Error('Invalid WOWCube connection. Reconnect from Set up AI assistance in VS Code.');
    }
    const body = JSON.stringify(payload);
    return new Promise((resolve, reject) => {
        const request = http.request({ hostname: '127.0.0.1', port: descriptor.port, path: '/tools', method: 'POST', signal,
            headers: { authorization: 'Bearer ' + descriptor.token, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, response => {
            let result = '';
            response.setEncoding('utf8');
            response.on('data', chunk => {
                result += chunk;
                if (Buffer.byteLength(result) > 2 * 1024 * 1024) {
                    request.destroy(new Error('WOWCube response exceeds the size limit.'));
                }
            });
            response.on('error', reject);
            response.on('end', () => {
                try {
                    const value = JSON.parse(result);
                    if (response.statusCode !== 200) {
                        reject(new Error(value.error || 'WOWCube connection failed.'));
                    }
                    else {
                        resolve(value);
                    }
                }
                catch {
                    reject(new Error('Invalid response from WOWCube. Reconnect in VS Code.'));
                }
            });
        });
        request.setTimeout(120000, () => request.destroy(new Error('WOWCube request timed out. Check the connection in VS Code.')));
        request.on('error', reject);
        request.end(body);
    });
}
async function main(args) {
    const option = (name) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
    const connection = option('--connection');
    const caller = option('--client') || 'mcp';
    if (!connection) {
        throw new Error('Missing --connection. Use WOWCube SDK: Set up AI assistance in VS Code.');
    }
    const server = new index_js_1.Server({ name: 'wowcube-sdk', title: ConnectionConfig_1.connectionDisplayName, version: '1.0.0' }, { capabilities: { tools: {} },
        instructions: 'Use WOWCube tools for live project/resource state and validated edits. Start with wowcube_get_project. Use wowcube_list_reference_topics and wowcube_get_reference for SDK-matched guidance; heed applicability warnings. Keep the connected project open in VS Code. Read a document revision before editing. Inspect fonts with wowcube_inspect_font; .fnt and PNG files are binary and are accepted directly as file evidence. Resource edits remain unsaved; builds save and compile. Device package builds never deploy automatically. Use wowcube_list_devices and wowcube_scan_devices for paired hardware. Upload only when the user requests it, using wowcube_upload_package with an explicit device MAC and an owned successful device build. Prepare the upload without confirmationId to retrieve exact package and device details. Ask the user for explicit approval in this assistant conversation and wait for their answer; if multiple devices are connected always ask which device to use. Only then submit the matching confirmationId, userConfirmed:true and a fresh requestId. Never invent approval, skip the question or fall back to UI/terminal upload. No VS Code popup is used. Optional launch is separate from upload and does not prove gameplay. Use wowcube_get_simulator_capabilities and wowcube_verify_simulator for fresh selected-devkit runtime checks; review returned captures with wowcube_get_simulator_capture. Command acknowledgements and captured images do not by themselves prove gameplay correctness. Automatically choose and coordinate the appropriate specialist workflow for the user goal; do not ask the user to select roles or copy workflow prompts from VS Code. Read the orchestrator role, use the selected SDK guidance, and start or resume the matching workflow for substantive planning, implementation, review and verification tasks. Ask the user in the assistant conversation when intent or requirements need clarification. Do not require a specialist workflow for simple factual questions. For specialist workflows use wowcube_list_agents, read the orchestrator with wowcube_get_agent, and start or resume a workflow. Execute roles in the connected assistant and report real evidence; the extension does not host model sessions or prove independent review.' });
    server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => ({ tools: ToolCatalog_1.tools }));
    server.setRequestHandler(types_js_1.CallToolRequestSchema, async (request, extra) => {
        try {
            const arguments_ = (0, ToolCatalog_1.validateTool)(request.params.name, request.params.arguments || {});
            const result = await callBridge(connection, { name: request.params.name, arguments: arguments_, caller }, extra.signal);
            if (request.params.name === 'wowcube_get_simulator_capture') {
                const { image, ...metadata } = result;
                return { content: [{ type: 'text', text: JSON.stringify(metadata) }, { type: 'image', mimeType: image.mimeType, data: image.data }] };
            }
            return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        catch (error) {
            return { isError: true, content: [{ type: 'text', text: (error instanceof Error ? error.message : String(error)) + '. Keep the project open in VS Code and check WOWCube AI assistance.' }] };
        }
    });
    await server.connect(new stdio_js_1.StdioServerTransport());
    const close = () => { void server.close().finally(() => process.exit(0)); };
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
}
if (require.main === module) {
    main(process.argv.slice(2)).catch(error => { process.stderr.write(String(error) + '\n'); process.exitCode = 1; });
}
//# sourceMappingURL=McpStdio.js.map