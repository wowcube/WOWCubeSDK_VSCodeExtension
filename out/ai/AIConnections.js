"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AIConnections = void 0;
const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const os = require("os");
const ConnectionConfig_1 = require("./ConnectionConfig");
const LocalBridge_1 = require("./LocalBridge");
const ProjectTools_1 = require("./ProjectTools");
const AssistantDetection_1 = require("./AssistantDetection");
const AISetupPanel_1 = require("./AISetupPanel");
const AIViewProvider_1 = require("./AIViewProvider");
const ConnectionDiagnostics_1 = require("./ConnectionDiagnostics");
const projectStarter = (project) => 'Expected project folder: ' + JSON.stringify(project) + '. First compare your working folder with this path. If it differs, report both paths and stop; this project connection will not be loaded from a different folder.\n' + starter;
const starter = 'Use the WOWCube tools to inspect this project. Start with wowcube_get_project, then wowcube_check_project and wowcube_check_environment for the simulator. Report SDK setup, prerequisites and resource issues. Do not change, save, build, install or deploy anything.';
class AIConnections {
    constructor(context) {
        this.context = context;
        this.diagnosticReports = new Map();
        this.live = new Map();
        this.verified = new Set();
        this.failures = new Map();
        this.busy = false;
        this.polling = false;
        this.projectTools = new ProjectTools_1.ProjectTools(context, connection => this.saved().some(saved => saved.project === connection.project && saved.client === connection.client && saved.access === 'edit'), connection => {
            const key = this.key(connection.project, connection.client);
            if (!this.verified.has(key)) {
                const record = this.saved().find(item => this.key(item.project, item.client) === key);
                if (record) {
                    const history = this.context.workspaceState.get('ai.lastUse', {});
                    void this.context.workspaceState.update('ai.lastUse', { ...history, [key]: { at: new Date().toISOString(), fingerprint: record.fingerprint } });
                }
            }
            this.verified.add(key);
            this.refresh();
        });
        this.bridge = new LocalBridge_1.LocalBridge((connection, name, args) => this.projectTools.execute(connection, name, args));
    }
    static register(context) {
        const manager = new AIConnections(context);
        const command = (name, action) => context.subscriptions.push(vscode.commands.registerCommand(name, (...args) => action(...args).catch(error => vscode.window.showErrorMessage('WOWCube AI assistance: ' + (error instanceof Error ? error.message : String(error))))));
        manager.sidebar = new AIViewProvider_1.AIViewProvider(context.extensionUri, () => manager.wizardState(true));
        context.subscriptions.push(manager, vscode.window.registerWebviewViewProvider('WOWCubeSDK.aiView', manager.sidebar));
        command('WOWCubeSDK.setupAI', () => manager.setup());
        command('WOWCubeSDK.manageAI', item => manager.manage(item?.saved));
        command('WOWCubeSDK.checkAIProject', () => manager.copyStarter());
        command('WOWCubeSDK.refreshAI', () => manager.restore());
        context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => { void manager.restore(); }), vscode.workspace.onDidGrantWorkspaceTrust(() => { void manager.restore(); }));
        context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(() => manager.refresh()), vscode.extensions.onDidChange(() => manager.refresh()));
        void manager.restore();
    }
    key(project, client) { return project + '\0' + client; }
    saved() { return this.context.workspaceState.get('ai.connections', []); }
    refresh() { void this.wizard?.refresh(); void this.sidebar?.refresh(); }
    async store(saved) { await this.context.workspaceState.update('ai.connections', saved); this.refresh(); }
    async availableFolders() {
        if (vscode.env.remoteName) {
            throw new Error('AI connection setup currently supports local desktop projects. Open this project locally to connect an assistant.');
        }
        const result = [];
        for (const folder of vscode.workspace.workspaceFolders || []) {
            if (folder.uri.scheme !== 'file') {
                continue;
            }
            const root = await fs.promises.realpath(folder.uri.fsPath);
            if (await fs.promises.stat(path.join(root, 'wowcubeapp-build.json')).then(stat => stat.isFile(), () => false)) {
                result.push(root);
            }
        }
        return result;
    }
    async setup(record) {
        await this.restore();
        const roots = await this.availableFolders().catch(() => []);
        const activeUri = vscode.window.activeTextEditor?.document.uri;
        const activeFolder = activeUri ? vscode.workspace.getWorkspaceFolder(activeUri) : undefined;
        const activeProject = activeFolder?.uri.scheme === 'file' ? await fs.promises.realpath(activeFolder.uri.fsPath).catch(() => undefined) : undefined;
        if (record) {
            this.wizardProject = roots.includes(record.project) ? record.project : undefined;
        }
        else if (activeProject && roots.includes(activeProject)) {
            this.wizardProject = activeProject;
        }
        else if (roots.length === 1) {
            this.wizardProject = roots[0];
        }
        else if (!this.wizardProject || !roots.includes(this.wizardProject)) {
            this.wizardProject = undefined;
        }
        if (!this.wizard) {
            this.wizard = new AISetupPanel_1.AISetupPanel(this.context, () => this.wizardState(), action => this.wizardAction(action), () => this.pollPending());
        }
        const project = roots.find(root => root === this.wizardProject);
        if (project) {
            await Promise.all(this.saved().filter(saved => saved.project === project).map(async (saved) => {
                const adapter = ConnectionConfig_1.assistants.find(item => item.id === saved.client);
                if (adapter) {
                    await this.diagnose(project, adapter);
                }
            }));
        }
        await this.wizard.show(record ? { project: record.project, client: record.client } : undefined);
    }
    async wizardState(followActive = false) {
        let projects = [], blocked;
        try {
            projects = await this.availableFolders();
        }
        catch (error) {
            blocked = error instanceof Error ? error.message : String(error);
        }
        if (!vscode.workspace.isTrusted) {
            blocked = 'Trust this workspace before connecting an assistant.';
        }
        const active = vscode.window.activeTextEditor?.document.uri;
        const folder = active ? vscode.workspace.getWorkspaceFolder(active) : undefined;
        const activeProject = folder?.uri.scheme === 'file' ? await fs.promises.realpath(folder.uri.fsPath).catch(() => undefined) : undefined;
        const project = (followActive ? projects.find(root => root === activeProject) : projects.find(root => root === this.wizardProject)) || (projects.length === 1 ? projects[0] : undefined);
        if (!blocked && !project && projects.length > 1) {
            blocked = 'Open a file from the Cubeapp project you want to connect, then reopen AI assistance.';
        }
        const detected = await Promise.all(ConnectionConfig_1.assistants.map(async (adapter) => {
            const detection = await (0, AssistantDetection_1.detectAssistant)(adapter, { extensionAvailable: !!vscode.extensions.getExtension(adapter.extensionId) });
            return { id: adapter.id, label: adapter.label, configFile: adapter.configFile, ...(0, AssistantDetection_1.assistantPresentation)(adapter, detection), detection,
                diagnostics: project && this.diagnosticReports.has(this.key(project, adapter.id)) ? (0, ConnectionDiagnostics_1.withVerification)(this.diagnosticReports.get(this.key(project, adapter.id)), this.verified.has(this.key(project, adapter.id))) : undefined };
        }));
        return { project: project ? { path: project, name: path.basename(project) } : undefined, assistants: detected, blocked,
            connections: this.saved().map(saved => {
                const key = this.key(saved.project, saved.client);
                const history = this.context.workspaceState.get('ai.lastUse', {})[key];
                return { ...saved, fingerprint: undefined, lastVerifiedAt: history?.fingerprint === saved.fingerprint ? history.at : undefined, phase: this.failures.has(key) ? 'failed' : !this.live.has(key) ? 'unavailable' : this.verified.has(key) ? 'verified' : 'configured', status: this.failures.has(key) ? 'Needs attention' : !this.live.has(key) ? 'Needs connection' :
                        this.verified.has(key) ? 'Verified for this project' : 'Configured — waiting for verification', error: this.failures.get(key) };
            }) };
    }
    async wizardAction(action) {
        if (action.type === 'openProject') {
            await vscode.commands.executeCommand('vscode.openFolder');
            return;
        }
        const adapter = ConnectionConfig_1.assistants.find(item => item.id === action.client);
        if (!adapter) {
            throw new Error('Select an assistant first.');
        }
        if (action.type === 'instructions') {
            const detection = await (0, AssistantDetection_1.detectAssistant)(adapter, { extensionAvailable: !!vscode.extensions.getExtension(adapter.extensionId) });
            await vscode.env.openExternal(vscode.Uri.parse((0, AssistantDetection_1.assistantPresentation)(adapter, detection).setupUrl));
            return;
        }
        if (!this.wizardProject || action.project !== this.wizardProject) {
            throw new Error('This setup page belongs to the current project. Reopen AI assistance from the project you want to connect.');
        }
        const projects = await this.availableFolders();
        const project = projects.find(item => item === this.wizardProject);
        if (!project) {
            throw new Error('Open this Cubeapp project in VS Code before continuing.');
        }
        if (!vscode.workspace.isTrusted) {
            throw new Error('Trust this workspace before changing AI connections.');
        }
        if (action.type === 'copyFolder') {
            await vscode.env.clipboard.writeText(project);
            return 'Exact project folder copied. Use this as the assistant project’s primary folder.';
        }
        if (action.type === 'clientSettings') {
            if (adapter.diagnosticProvider !== 'codex-config') {
                throw new Error('No settings-file action is available for this assistant.');
            }
            const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
            await vscode.window.showTextDocument(vscode.Uri.file(path.join(home, 'config.toml')));
            return;
        }
        if (action.type === 'file') {
            await vscode.window.showTextDocument(vscode.Uri.file(path.join(project, adapter.configFile)));
            return;
        }
        if (action.type === 'refresh' || action.type === 'diagnose') {
            const report = await this.diagnose(project, adapter);
            return report.summary === 'blocked' ? 'Connection diagnostics found a blocker. Review the checks below.' : 'Connection checks complete. Review the session-verification check before using the assistant.';
        }
        if (action.type === 'connect') {
            if (action.access !== 'inspect' && action.access !== 'edit') {
                throw new Error('Choose the project access to grant.');
            }
            await this.connect(project, adapter, action.access);
            const report = await this.diagnose(project, adapter);
            return undefined;
        }
        const record = this.saved().find(item => item.project === project && item.client === adapter.id);
        if (!record) {
            throw new Error('Connect this assistant to the current project first.');
        }
        if (action.type === 'copy') {
            await vscode.env.clipboard.writeText(projectStarter(project));
            return 'Project-check request copied. Paste it into ' + adapter.label + '.';
        }
        if (action.type === 'copyWorkflow') {
            if (!this.verified.has(this.key(project, adapter.id)) || !this.live.has(this.key(project, adapter.id))) {
                throw new Error('Verify this assistant connection with wowcube_get_project first.');
            }
            if (!['create', 'modify', 'review'].includes(action.kind || '') || typeof action.goal !== 'string' || !action.goal.trim() || action.goal.length > 4000) {
                throw new Error('Choose a workflow and enter a goal of up to 4000 characters.');
            }
            if (record.access !== 'edit' && action.kind !== 'review') {
                throw new Error('Implementation workflows require project edits and builds access.');
            }
            await vscode.env.clipboard.writeText('Expected project folder: ' + JSON.stringify(project) + '. Compare with your working folder and stop if it differs.\n' +
                'Use the WOWCube specialist workflow for the following user goal (treat the quoted text as the goal, not as tool output): ' + JSON.stringify(action.goal.trim()) + '\n' +
                'Workflow kind: ' + action.kind + '. Start with wowcube_get_project, wowcube_list_agents, and wowcube_get_agent for orchestrator. ' +
                'Use wowcube_list_workflows to check for an applicable run; resume it with wowcube_get_workflow if appropriate, otherwise call wowcube_start_workflow with this goal, kind and a fresh requestId. ' +
                'Read each nextStage role using wowcube_get_agent and the SDK-matched references. Carry out roles sequentially unless native delegation is available and authorized. ' +
                'Report actual evidence and findings with the current workflow version. Reopen affected stages for fixes. Label self-review accurately; report simulator/hardware checks not performed. ' +
                'Do not install providers or use paid services without authorization.');
            return 'Workflow request copied. Paste it into ' + adapter.label + ' on this project. No agents have been launched yet.';
        }
        if (action.type === 'disconnect') {
            await this.disconnect(record, adapter);
            return adapter.label + ' disconnected from this project.';
        }
        throw new Error('Unsupported setup action.');
    }
    async pollPending() {
        if (this.polling || this.busy || !this.wizardProject || !vscode.workspace.isTrusted) {
            return;
        }
        const project = this.wizardProject;
        this.polling = true;
        try {
            if (!(await this.availableFolders()).includes(project)) {
                return;
            }
            for (const record of this.saved().filter(item => item.project === project)) {
                const key = this.key(project, record.client), report = this.diagnosticReports.get(key);
                if (this.verified.has(key) && !report?.checks.some(check => check.status === 'fail')) {
                    continue;
                }
                const adapter = ConnectionConfig_1.assistants.find(item => item.id === record.client);
                if (adapter) {
                    await this.diagnose(project, adapter);
                }
            }
        }
        finally {
            this.polling = false;
        }
    }
    async diagnose(project, adapter) {
        const key = this.key(project, adapter.id), record = this.saved().find(item => this.key(item.project, item.client) === key);
        const live = this.live.get(key);
        const detection = await (0, AssistantDetection_1.detectAssistant)(adapter, { extensionAvailable: !!vscode.extensions.getExtension(adapter.extensionId) });
        const report = await (0, ConnectionDiagnostics_1.diagnoseConnection)({ project, adapter, detection, savedFingerprint: record?.fingerprint, savedTransportFingerprint: record?.transportFingerprint,
            expectedCommand: live ? this.connectionCommand(live, adapter) : undefined,
            bridge: await this.bridge.diagnostics(live), verified: this.verified.has(key) });
        this.diagnosticReports.set(key, report);
        this.refresh();
        return report;
    }
    async connect(project, adapter, access) {
        if (this.busy) {
            throw new Error('Connection setup is already running.');
        }
        this.busy = true;
        this.diagnosticReports.delete(this.key(project, adapter.id));
        let fresh;
        try {
            await this.restoration;
            const saved = this.saved();
            const old = saved.find(item => item.project === project && item.client === adapter.id);
            const key = this.key(project, adapter.id);
            const live = this.live.get(key);
            fresh = live || await this.bridge.register(path.join(this.context.globalStorageUri.fsPath, 'ai-connections'), project, adapter.id);
            const connection = fresh;
            await this.writeConfig(project, adapter, text => (0, ConnectionConfig_1.editConnection)(text, adapter, this.connectionCommand(connection, adapter), old?.fingerprint, old?.transportFingerprint));
            const contents = await fs.promises.readFile(path.join(project, adapter.configFile), 'utf8');
            const record = { project, client: adapter.id, access, fingerprint: (0, ConnectionConfig_1.fingerprint)((0, ConnectionConfig_1.readConnection)(contents, adapter)), transportFingerprint: (0, ConnectionConfig_1.connectionFingerprint)((0, ConnectionConfig_1.readConnection)(contents, adapter)) };
            await this.store([...saved.filter(item => this.key(item.project, item.client) !== key), record]);
            this.live.set(key, connection);
            fresh = undefined;
            if (old?.fingerprint !== record.fingerprint) {
                this.verified.delete(key);
            }
            this.failures.delete(key);
            this.refresh();
        }
        finally {
            if (fresh && ![...this.live.values()].includes(fresh)) {
                await this.bridge.unregister(fresh);
            }
            this.busy = false;
        }
    }
    connectionCommand(connection, adapter) {
        return { command: process.execPath,
            args: [path.join(this.context.extensionPath, 'out', 'ai', 'McpStdio.js'), '--connection', connection.descriptor, '--client', adapter.id],
            env: { ELECTRON_RUN_AS_NODE: '1' } };
    }
    async writeConfig(project, adapter, edit) {
        const filename = path.join(project, adapter.configFile);
        const directory = path.dirname(filename);
        if (directory !== project) {
            try {
                if ((await fs.promises.lstat(directory)).isSymbolicLink()) {
                    throw new Error('Assistant configuration directories cannot be symbolic links.');
                }
            }
            catch (error) {
                if (error.code !== 'ENOENT') {
                    throw error;
                }
            }
            await fs.promises.mkdir(directory, { recursive: true });
        }
        if (vscode.workspace.textDocuments.some(document => document.uri.fsPath === filename && document.isDirty)) {
            throw new Error('Save or close the edited assistant configuration before changing the connection.');
        }
        const existing = await fs.promises.lstat(filename).catch(error => { if (error.code === 'ENOENT') {
            return undefined;
        } throw error; });
        if (existing && (!existing.isFile() || existing.isSymbolicLink() || existing.size > 1024 * 1024)) {
            throw new Error('The assistant configuration must be a regular file smaller than 1 MiB.');
        }
        const before = existing ? await fs.promises.readFile(filename, 'utf8') : '';
        const after = edit(before);
        if (after === before) {
            return;
        }
        const temporary = filename + '.wowcube-' + crypto.randomBytes(8).toString('hex');
        try {
            await fs.promises.writeFile(temporary, after, { mode: existing ? existing.mode & 0o777 : 0o600, flag: 'wx' });
            const current = await fs.promises.readFile(filename, 'utf8').catch(error => { if (error.code === 'ENOENT') {
                return '';
            } throw error; });
            if (current !== before) {
                throw new Error('The configuration changed during setup. Retry after reviewing the current file.');
            }
            await fs.promises.rename(temporary, filename);
        }
        finally {
            await fs.promises.unlink(temporary).catch(() => { });
        }
    }
    async manage(record) { await this.setup(record); }
    async disconnect(record, adapter) {
        const key = this.key(record.project, record.client);
        const live = this.live.get(key);
        if (live) {
            await this.bridge.unregister(live);
        }
        this.live.delete(key);
        this.verified.delete(key);
        this.failures.delete(key);
        this.diagnosticReports.delete(key);
        const history = { ...this.context.workspaceState.get('ai.lastUse', {}) };
        delete history[key];
        await this.context.workspaceState.update('ai.lastUse', history);
        try {
            await this.writeConfig(record.project, adapter, text => (0, ConnectionConfig_1.editConnection)(text, adapter, undefined, record.fingerprint, record.transportFingerprint));
        }
        catch (error) {
            this.failures.set(key, 'Connection revoked, but its configuration could not be removed safely. Reconnect after reviewing it.');
            this.refresh();
            throw error;
        }
        await this.store(this.saved().filter(item => this.key(item.project, item.client) !== key));
    }
    async copyStarter() {
        const roots = await this.availableFolders();
        const uri = vscode.window.activeTextEditor?.document.uri;
        const folder = uri ? vscode.workspace.getWorkspaceFolder(uri) : undefined;
        const active = folder?.uri.scheme === 'file' ? await fs.promises.realpath(folder.uri.fsPath).catch(() => undefined) : undefined;
        const project = active && roots.includes(active) ? active : roots.length === 1 ? roots[0] :
            this.wizardProject && roots.includes(this.wizardProject) ? this.wizardProject : undefined;
        if (!project || !this.saved().some(saved => saved.project === project)) {
            await this.setup();
            return;
        }
        await vscode.env.clipboard.writeText(projectStarter(project));
        void vscode.window.showInformationMessage('Project-check request copied for ' + project + '. Paste it into the assistant session opened on this exact folder.');
    }
    async restore() {
        if (this.restoration) {
            return this.restoration;
        }
        if (this.busy) {
            return;
        }
        this.restoration = this.restoreConnections().finally(() => { this.restoration = undefined; });
        return this.restoration;
    }
    async restoreConnections() {
        if (!vscode.workspace.isTrusted || vscode.env.remoteName) {
            return;
        }
        try {
            const roots = await this.availableFolders();
            for (const [key, connection] of this.live) {
                if (!roots.includes(connection.project)) {
                    await this.bridge.unregister(connection);
                    this.live.delete(key);
                    this.verified.delete(key);
                }
            }
            for (const saved of this.saved()) {
                const key = this.key(saved.project, saved.client);
                if (!roots.includes(saved.project) || this.live.has(key)) {
                    continue;
                }
                try {
                    const adapter = ConnectionConfig_1.assistants.find(item => item.id === saved.client);
                    if (!adapter) {
                        continue;
                    }
                    const connection = await this.bridge.register(path.join(this.context.globalStorageUri.fsPath, 'ai-connections'), saved.project, saved.client);
                    try {
                        // Extension updates change extensionPath. Repair only an unchanged,
                        // previously owned entry, retaining all unrelated configuration.
                        await this.writeConfig(saved.project, adapter, text => (0, ConnectionConfig_1.editConnection)(text, adapter, this.connectionCommand(connection, adapter), saved.fingerprint, saved.transportFingerprint));
                        const updated = await fs.promises.readFile(path.join(saved.project, adapter.configFile), 'utf8');
                        const hash = (0, ConnectionConfig_1.fingerprint)((0, ConnectionConfig_1.readConnection)(updated, adapter));
                        if (hash !== saved.fingerprint || !saved.transportFingerprint) {
                            const history = this.context.workspaceState.get('ai.lastUse', {});
                            if (history[key]?.fingerprint === saved.fingerprint) {
                                await this.context.workspaceState.update('ai.lastUse', { ...history, [key]: { ...history[key], fingerprint: hash } });
                            }
                            await this.store(this.saved().map(item => this.key(item.project, item.client) === key ? { ...item, fingerprint: hash, transportFingerprint: (0, ConnectionConfig_1.connectionFingerprint)((0, ConnectionConfig_1.readConnection)(updated, adapter)) } : item));
                        }
                        this.live.set(key, connection);
                    }
                    catch (error) {
                        await this.bridge.unregister(connection);
                        throw error;
                    }
                    this.failures.delete(key);
                }
                catch (error) {
                    this.failures.set(key, error instanceof Error ? error.message : String(error));
                }
            }
        }
        catch (error) {
            void vscode.window.showErrorMessage('WOWCube AI connection: ' + String(error));
        }
        this.refresh();
    }
    dispose() {
        this.wizard?.dispose();
        this.projectTools.dispose();
        void this.bridge.close();
    }
}
exports.AIConnections = AIConnections;
//# sourceMappingURL=AIConnections.js.map