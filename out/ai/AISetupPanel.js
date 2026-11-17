"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AISetupPanel = void 0;
const vscode = require("vscode");
const crypto = require("crypto");
/** An editor tab owns the entire setup and connection-management flow. */
class AISetupPanel {
    constructor(context, state, action, poll = async () => { }) {
        this.context = context;
        this.state = state;
        this.action = action;
        this.poll = poll;
        this.subscriptions = [];
        this.busy = false;
        this.revision = 0;
    }
    async show(selection) {
        this.selection = selection;
        if (this.panel) {
            this.panel.reveal(vscode.ViewColumn.Active);
            await this.refresh();
            return;
        }
        const panel = vscode.window.createWebviewPanel('WOWCubeSDK.aiSetup', 'WOWCube AI assistance', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')] });
        this.panel = panel;
        panel.webview.html = this.html(panel.webview);
        this.subscriptions.push(panel.onDidDispose(() => {
            this.panel = undefined;
            if (this.timer) {
                clearTimeout(this.timer);
                this.timer = undefined;
            }
            this.subscriptions.splice(0).forEach(subscription => subscription.dispose());
        }), panel.webview.onDidReceiveMessage(async (message) => {
            if (message?.type === 'ready') {
                await this.refresh();
                this.schedulePoll();
                return;
            }
            if (this.busy) {
                return;
            }
            this.busy = true;
            await panel.webview.postMessage({ type: 'busy', busy: true });
            try {
                const notice = await this.action(message);
                await this.refresh();
                if (notice) {
                    await panel.webview.postMessage({ type: 'notice', message: notice });
                }
            }
            catch (error) {
                await panel.webview.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
            }
            finally {
                this.busy = false;
                await panel.webview.postMessage({ type: 'busy', busy: false });
            }
        }));
    }
    schedulePoll() {
        if (this.timer) {
            clearTimeout(this.timer);
        }
        this.timer = setTimeout(async () => {
            try {
                if (this.panel && this.panel.visible !== false && !this.busy) {
                    await this.poll();
                }
            }
            catch { /* Diagnostics retain their specific failure details; retry automatically. */ }
            finally {
                if (this.panel) {
                    this.schedulePoll();
                }
            }
        }, 3000);
        this.timer.unref?.();
    }
    async refresh() {
        const panel = this.panel, revision = ++this.revision;
        if (!panel) {
            return;
        }
        try {
            const state = await this.state();
            if (this.panel !== panel || revision !== this.revision) {
                return;
            }
            await panel.webview.postMessage({ type: 'state', state, selection: this.selection });
            this.selection = undefined;
        }
        catch (error) {
            await panel.webview.postMessage({ type: 'error', message: String(error) });
        }
    }
    dispose() { this.panel?.dispose(); }
    html(webview) {
        const nonce = crypto.randomBytes(24).toString('hex');
        const stylesheets = ['reset.css', 'vscode.css', 'main.css', 'aisetup.css'].map(name => webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', name)));
        const script = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'aisetup.js'));
        return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
${stylesheets.map(stylesheet => `<link rel="stylesheet" href="${stylesheet}">`).join('\n')}<title>WOWCube AI assistance</title></head>
<body><div class="ai-setup-page">
<header><h1 id="t1" class="ai-title">AI assistance</h1><p id="t2" class="ai-subtitle">Connect an assistant to your WOWCube project</p><div class="separator"></div></header>
<div class="view">
<div id="loading">Checking your connection…</div>
<form id="setup" hidden>
<p id="project-context" class="itemdesc"></p>
<p id="project-empty" hidden>Open a Cubeapp project to connect an assistant.</p>
<button id="open-project" type="button" class="open-wizard-button" hidden>Open a project folder</button>
<section id="connection-progress" class="connection-progress" role="status" aria-live="polite" hidden>
<h2 id="progress-title" tabindex="-1"></h2><p id="progress-description"></p>
<div id="progress-instructions"><ol>
<li>Open this exact project folder in <span id="progress-client"></span>:<code id="progress-project"></code></li>
<li id="progress-trust"></li>
<li id="progress-tools">Allow the WOWCube connection if prompted. If this chat was already open, reload its tools or start a new chat on this project.</li>
<li>Ask your assistant: “Use the WOWCube tools to inspect this project.”</li>
</ol><p id="progress-waiting"></p>
<details id="trust-help" hidden><summary>How to enable project trust</summary><p id="trust-help-text"></p><button id="trust-settings" type="button" class="open-wizard-button">Open Codex settings file</button></details>
</div></section>
<section id="connection-summary" hidden aria-live="polite"><h2 id="connected-assistant"></h2><p id="last-used" class="itemdesc"></p>
<p>Describe what you want to do in your assistant. It will choose the appropriate workflow and ask you if it needs clarification.</p>
<div class="actions"><button id="change-assistant" type="button" class="open-wizard-button">Change assistant</button><button id="disconnect" type="button" class="open-wizard-button">Disconnect</button></div></section>
<section id="assistant-choice"><div class="ai-section-heading"><h2>Choose your assistant</h2></div>
<div id="assistants" class="items" role="group" aria-label="Assistant"></div>
<div id="installation" class="installation" hidden><p id="detection"></p><button id="instructions" type="button" class="open-wizard-button">Get started with this assistant</button></div></section>
<section id="access-section"><div id="access-step" class="ai-section-heading"><h2>Choose project access</h2></div>
<label id="access-label" for="access" hidden>Project access</label>
<select id="access" class="selector" aria-label="Project access"><option value="edit" selected>Project edits and builds</option><option value="inspect">Inspection only</option></select>
<p id="access-description" class="itemdesc"></p></section>
<details id="troubleshooting"><summary>Troubleshooting</summary>
<p id="configuration" class="itemdesc"></p><code id="project-path"></code>
<p>If your assistant cannot see the WOWCube tools, open this same project there, allow its WOWCube connection, then reconnect its tools.</p>
<div class="actions"><button id="config-file" type="button" class="open-wizard-button">Open connection file</button></div>
<div id="diagnostics" hidden><p id="diagnostics-time" class="itemdesc"></p><div id="diagnostics-checks"></div></div>
</details></form></div>
<div id="action-area" class="ai-action-area"><div id="connection-feedback" role="status" aria-live="polite"><strong id="setup-status">Choose an assistant</strong><p id="setup-next" class="itemdesc"></p></div>
<div id="message" class="itemdesc ai-notice" role="status" aria-live="polite" hidden></div>
<button id="connect" class="ai-primary-action" form="setup" type="submit">CONNECT ASSISTANT</button></div>
</div><script nonce="${nonce}" src="${script}"></script></body></html>`;
    }
}
exports.AISetupPanel = AISetupPanel;
//# sourceMappingURL=AISetupPanel.js.map