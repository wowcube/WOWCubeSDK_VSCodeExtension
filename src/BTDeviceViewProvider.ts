import * as vscode from 'vscode';
import { getNonce } from "./getNonce";

import {Configuration} from './Configuration';
import {DeviceDiscovery} from './DeviceDiscovery';
import { DeviceDetailsPanel } from './DeviceDetailsPanel';

export class BTDeviceViewProvider implements vscode.WebviewViewProvider
{
	public static readonly viewType = 'WOWCubeSDK.btdeviceView';
	private _view?: vscode.WebviewView;
	private _busy:boolean;
	private devices:Array<object> = new Array();
    private pendingProbes = new Set<string>();

	constructor(private readonly _extensionUri: vscode.Uri,)
    {
		this._busy = false;
	 }

     public async reload()
     { 
		if(!this._busy)
		{
			this._view?.webview.postMessage({ type: 'beginDiscovery'});
			this._busy = true;

			this.doDeviceDiscovery();
		}
     }

	 public resolveWebviewView( webviewView: vscode.WebviewView, context: vscode.WebviewViewResolveContext,_token: vscode.CancellationToken,) 
	 {
		this._view = webviewView;

		this._view?.onDidChangeVisibility(e=>{

			if(this._view?.visible)
			{
				this._loadeSavedDevices();	
			}
		});

		webviewView.webview.options = 
		{
			// Allow scripts in the webview
			enableScripts: true,

			localResourceRoots: [
				this._extensionUri
			]
		};

		webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

		webviewView.webview.onDidReceiveMessage(data => {
			switch (data.type) {
				case 'buttonPressed':
				{
                    vscode.commands.executeCommand('WOWCubeSDK.scanDevices');
				}
				break;
				case 'manageButtonPressed':
				{
					vscode.commands.executeCommand('WOWCubeSDK.openDeviceDetails');
				}
				break;		
				case 'deviceSelected':
					{
						var currentDevice = Configuration.getCurrentDevice();

						if(currentDevice===null) {currentDevice = {name:"",mac:""};}

						if(currentDevice.name!==data.value.name || currentDevice.mac!==data.value.mac)
						{
							Configuration.setCurrentDevice(data.value);
							DeviceDetailsPanel.setDevice(data.value);
						}
					}
					break;		
				case 'checkDeviceConnection':
				{
					this.doGetDeviceInfo(data.value.mac);
				}
				break;
			}
		});

		this._loadeSavedDevices();	
	}

	public setDeviceStatus(mac:string, status:number)
	{
		this._view?.webview.postMessage({ type: 'setDeviceStatus',value: {mac:mac,status:status}} ); 
	}

	public showWait(b:boolean)
	{
		if(b)
		{
			this._view?.webview.postMessage({ type: 'showWait',value: {show:b}} ); 
		}
		else
		{
			this._view?.webview.postMessage({ type: 'hideWait',value: {show:b}} ); 
		}

	}
	private _loadeSavedDevices()
	{
		var devices = Configuration.getLastDetectedDevices();
		this._view?.webview.postMessage({ type: 'endDiscovery',value: devices});

		var dev = Configuration.getCurrentDevice();
		if(dev!==null)
		{
			this._view?.webview.postMessage({ type: 'selectDevice',value: dev});
		}
	}

	private _getHtmlForWebview(webview: vscode.Webview) 
	{
		const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'btdeviceview.js'));

		// Do the same for the stylesheet.
		const styleResetUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'reset.css'));
		const styleVSCodeUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'vscode.css'));
		const styleMainUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'main.css'));
		const styleWaitUri = webview.asWebviewUri(vscode.Uri.joinPath(this._extensionUri, 'media', 'wait.css'));

		// Use a nonce to only allow a specific script to be run.
		const nonce = getNonce();

		return `<!DOCTYPE html>
			<html lang="en">
			<head>
				<meta charset="UTF-8">
				<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
				<meta name="viewport" content="width=device-width, initial-scale=1.0">
				<link href="${styleResetUri}" rel="stylesheet">
				<link href="${styleVSCodeUri}" rel="stylesheet">
				<link href="${styleMainUri}" rel="stylesheet">
				<link href="${styleWaitUri}" rel="stylesheet">

				<title>Bluetooth Devices</title>
			</head>
			<body>
				<br/>
				<div>Please select WOWCube device from the list</div>
	
				<div id="debug"></div>
				<br/>
				<div class="wait" id="wait">
					<div class="centered">
						<div class="lds-spinner"><div></div><div></div><div></div><div></div><div></div><div></div><div></div><div></div><div></div><div></div><div></div><div></div></div>
					</div>
				</div>
				<div class="visible" id="list">
					<ul class="bt-list" id="bt-list">
					</ul>
				</div>
				<br/>
				<button class="bt-scan-button">Scan For Paired Devices</button>
				<script nonce="${nonce}" src="${scriptUri}"></script>
			</body>
			</html>`;
	}

    private async doGetDeviceInfo(mac:string):Promise<void>
    {
        const key = mac.toLowerCase();
        if(this.pendingProbes.has(key)) { return; }
        if(DeviceDiscovery.isRecovering(mac)) { this.setDeviceStatus(mac,0); return; }
        if(Configuration.isDeviceBusy(mac)) { this.setDeviceStatus(mac,2); return; }
        this.pendingProbes.add(key);
        this.setDeviceStatus(mac,0);
        try
        {
            const status = await DeviceDiscovery.probe(mac);
            if(DeviceDiscovery.isRecovering(mac)) { this.setDeviceStatus(mac,0); return; }
            this.setDeviceStatus(mac,status.connected ? 1 : -1);
            if(status.firmware) { this._view?.webview.postMessage({type:'setDeviceInfo',value:{mac,info:status.firmware}}); }
        }
        catch { this.setDeviceStatus(mac,DeviceDiscovery.isRecovering(mac) ? 0 : -1); }
        finally { this.pendingProbes.delete(key); }
    }

    /** An MCP scan refreshes visible rows without starting probes or changing selection. */
    public refreshSavedDevices():void
    {
        this._view?.webview.postMessage({type:'endDiscovery',value:DeviceDiscovery.list().devices,
            selectedMac:Configuration.getCurrentDevice()?.mac,probe:false});
    }

    private async doDeviceDiscovery():Promise<void>
    {
        try { this.devices = await DeviceDiscovery.scan(); }
        catch(error) { vscode.window.showWarningMessage(error instanceof Error ? error.message : String(error)); }
        finally
        {
            this._view?.webview.postMessage({type:'endDiscovery',value:Configuration.getLastDetectedDevices(),selectedMac:Configuration.getCurrentDevice()?.mac});
            this._busy = false;
        }
    }
}
