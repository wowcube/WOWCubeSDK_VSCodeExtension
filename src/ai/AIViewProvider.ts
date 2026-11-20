import * as vscode from 'vscode';
import {getNonce} from '../getNonce';

/** Sidebar entry points share the Cubeapp Project Wizard's layout and styles. */
export class AIViewProvider implements vscode.WebviewViewProvider
{
    private view?:vscode.WebviewView;
    private revision = 0;
    constructor(private readonly extensionUri:vscode.Uri, private state:() => Promise<unknown> = async () => ({})) {}

    public async refresh():Promise<void>
    {
        const view = this.view, revision = ++this.revision;
        if(!view) { return; }
        try {
            const state = await this.state();
            if(this.view === view && revision === this.revision) { await view.webview.postMessage({type:'state',state}); }
        } catch { await view.webview.postMessage({type:'error'}); }
    }

    public resolveWebviewView(view:vscode.WebviewView):void
    {
        this.view = view;
        view.webview.options = {enableScripts:true, localResourceRoots:[this.extensionUri]};
        view.webview.html = this.html(view.webview);
        const messages = view.webview.onDidReceiveMessage(message =>
        {
            if(message?.type === 'ready') { void this.refresh(); }
            if(message?.type === 'setup') { void vscode.commands.executeCommand('WOWCubeSDK.setupAI'); }
        });
        view.onDidDispose(() => { messages.dispose(); if(this.view === view) { this.view = undefined; } });
    }

    private html(webview:vscode.Webview):string
    {
        const nonce = getNonce();
        const resource = (name:string) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri,'media',name));
        return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${['reset.css','vscode.css','main.css'].map(name => `<link href="${resource(name)}" rel="stylesheet">`).join('\n')}
<title>AI Assistance</title></head><body>
<br/>
<div id="ai-summary" role="status" aria-live="polite">Checking AI assistance…</div>
<br/>
<button id="setup-ai" class="open-wizard-button">Connect assistant</button>
<script nonce="${nonce}" src="${resource('aiview.js')}"></script></body></html>`;
    }
}
