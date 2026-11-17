"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AIViewProvider = void 0;
const vscode = require("vscode");
const getNonce_1 = require("../getNonce");
/** Sidebar entry points share the Cubeapp Project Wizard's layout and styles. */
class AIViewProvider {
    constructor(extensionUri, state = async () => ({})) {
        this.extensionUri = extensionUri;
        this.state = state;
        this.revision = 0;
    }
    async refresh() {
        const view = this.view, revision = ++this.revision;
        if (!view) {
            return;
        }
        try {
            const state = await this.state();
            if (this.view === view && revision === this.revision) {
                await view.webview.postMessage({ type: 'state', state });
            }
        }
        catch {
            await view.webview.postMessage({ type: 'error' });
        }
    }
    resolveWebviewView(view) {
        this.view = view;
        view.webview.options = { enableScripts: true, localResourceRoots: [this.extensionUri] };
        view.webview.html = this.html(view.webview);
        const messages = view.webview.onDidReceiveMessage(message => {
            if (message?.type === 'ready') {
                void this.refresh();
            }
            if (message?.type === 'setup') {
                void vscode.commands.executeCommand('WOWCubeSDK.setupAI');
            }
        });
        view.onDidDispose(() => { messages.dispose(); if (this.view === view) {
            this.view = undefined;
        } });
    }
    html(webview) {
        const nonce = (0, getNonce_1.getNonce)();
        const resource = (name) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', name));
        return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${['reset.css', 'vscode.css', 'main.css'].map(name => `<link href="${resource(name)}" rel="stylesheet">`).join('\n')}
<title>AI Assistance</title></head><body>
<br/>
<div id="ai-summary" role="status" aria-live="polite">Checking AI assistance…</div>
<br/>
<button id="setup-ai" class="open-wizard-button">Connect assistant</button>
<script nonce="${nonce}" src="${resource('aiview.js')}"></script></body></html>`;
    }
}
exports.AIViewProvider = AIViewProvider;
//# sourceMappingURL=AIViewProvider.js.map