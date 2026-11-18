"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProjectTools = void 0;
const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const util_1 = require("util");
const BitmapFont_1 = require("../BitmapFont");
const Configuration_1 = require("../Configuration");
const DeviceDiscovery_1 = require("../DeviceDiscovery");
const DeviceDeployment_1 = require("../DeviceDeployment");
const Providers_1 = require("../Providers");
const BuildPrerequisites_1 = require("../BuildPrerequisites");
const ResourceBundle_1 = require("../ResourceBundle");
const ResourceEdits_1 = require("../ResourceEdits");
const ResourceStudioProvider_1 = require("../ResourceStudioProvider");
const WOWCubeBuildTaskProvider_1 = require("../WOWCubeBuildTaskProvider");
const Operations_1 = require("./Operations");
const ConnectionConfig_1 = require("./ConnectionConfig");
const AgentCatalog_1 = require("./AgentCatalog");
const AgentWorkflows_1 = require("./AgentWorkflows");
const SimulatorVerification_1 = require("./SimulatorVerification");
const KnowledgeBase_1 = require("./KnowledgeBase");
class ProjectTools {
    constructor(context, canEdit, verified) {
        this.context = context;
        this.canEdit = canEdit;
        this.verified = verified;
        this.operations = new Operations_1.Operations();
        this.requests = new Map();
        this.uploadConfirmations = new Map();
        this.workflows = new AgentWorkflows_1.AgentWorkflows(context.workspaceState);
        this.simulator = new SimulatorVerification_1.SimulatorVerification(context.globalStorageUri?.fsPath || '');
    }
    dispose() { this.operations.dispose(); this.simulator.dispose(); }
    async execute(connection, name, args) {
        if (!vscode.workspace.isTrusted) {
            throw new Error('Trust this workspace in VS Code before using AI project tools.');
        }
        const folders = vscode.workspace.workspaceFolders || [];
        const roots = await Promise.all(folders.filter(folder => folder.uri.scheme === 'file').map(folder => fs.promises.realpath(folder.uri.fsPath)));
        if (!roots.includes(connection.project)) {
            throw new Error('The connected project is no longer open in this VS Code window.');
        }
        const owner = connection.project + '\0' + connection.client;
        if (name === 'wowcube_list_agents' || name === 'wowcube_get_agent' || name.endsWith('_workflow') || name === 'wowcube_list_workflows' || name === 'wowcube_get_workflow_history' || name === 'wowcube_report_workflow_stage') {
            const catalog = new AgentCatalog_1.AgentCatalog(Configuration_1.Configuration.getSDKSelection().devkitPath);
            const sdk = () => this.manifest(connection.project).then(manifest => this.knowledge().context(manifest));
            if (name === 'wowcube_list_agents') {
                return catalog.list(this.canEdit(connection));
            }
            if (name === 'wowcube_get_agent') {
                return catalog.get(args.agentId, this.canEdit(connection), await sdk());
            }
            return this.workflows.execute(owner, name, args, { catalog, sdk, canEdit: () => this.canEdit(connection),
                fileHash: relative => this.fileHash(connection.project, relative),
                simulatorProfile: () => this.manifest(connection.project).then(manifest => this.knowledge().simulator(manifest)),
                operation: id => this.operations.get(owner, id) });
        }
        if (name === 'wowcube_get_project') {
            const result = await this.project(connection.project);
            this.verified(connection);
            return { ...result, access: this.canEdit(connection) ? 'projectEditsAndBuilds' : 'inspectionOnly' };
        }
        if (name === 'wowcube_list_reference_topics' || name === 'wowcube_get_reference') {
            const manifest = await this.manifest(connection.project);
            const knowledge = this.knowledge();
            return { project: connection.project, ...await (name === 'wowcube_list_reference_topics' ? knowledge.list(manifest) : knowledge.get(manifest, args.topicId)) };
        }
        if (name === 'wowcube_check_project') {
            return this.health(connection.project);
        }
        if (name === 'wowcube_list_resources') {
            return this.resources(connection.project);
        }
        if (name === 'wowcube_inspect_font') {
            return this.inspectFont(connection.project, args.resourceId, args.text);
        }
        if (name === 'wowcube_check_environment') {
            const result = await BuildPrerequisites_1.BuildPrerequisites.check(args.target);
            return { target: args.target, issues: result.issues, ready: result.issues.length === 0 };
        }
        if (name === 'wowcube_get_simulator_capabilities') {
            return this.simulatorCapabilities(connection.project);
        }
        if (name === 'wowcube_get_simulator_capture') {
            return this.simulator.capture(owner, args.operationId, args.captureId);
        }
        if (name === 'wowcube_get_operation') {
            return this.operations.get(owner, args.operationId);
        }
        if (name === 'wowcube_cancel_operation') {
            return this.operations.cancel(owner, args.operationId);
        }
        if (name === 'wowcube_list_devices') {
            return DeviceDiscovery_1.DeviceDiscovery.list();
        }
        if (name !== 'wowcube_scan_devices' && !this.canEdit(connection)) {
            throw new Error('This connection has inspection access. Enable project edits and builds in WOWCube AI assistance to use this tool.');
        }
        if (name === 'wowcube_apply_resource_changes' || name === 'wowcube_build' || name === 'wowcube_verify_simulator' || name === 'wowcube_scan_devices' || name === 'wowcube_upload_package') {
            const key = owner + '\0' + args.requestId;
            const hash = (0, ConnectionConfig_1.fingerprint)({ name, args });
            const previous = this.requests.get(key);
            if (previous) {
                if (previous.fingerprint !== hash) {
                    throw new Error('This requestId was already used with different arguments. Use a new requestId.');
                }
                return previous.promise;
            }
            // Never evict a request that could otherwise be accidentally replayed.
            if (this.requests.size >= 1000) {
                throw new Error('This session reached its request history limit. Reconnect in VS Code before continuing.');
            }
            const promise = Promise.resolve().then(async () => {
                if (name === 'wowcube_scan_devices') {
                    return this.operations.start(owner, connection.project, 'paired-device-scan', async (signal) => {
                        if (signal.aborted) {
                            throw new Error('Scan cancelled.');
                        }
                        await DeviceDiscovery_1.DeviceDiscovery.scan();
                        Providers_1.Providers.btdevices?.refreshSavedDevices();
                        await DeviceDiscovery_1.DeviceDiscovery.refreshStatuses((mac, status) => Providers_1.Providers.btdevices?.setDeviceStatus(mac, status));
                        return DeviceDiscovery_1.DeviceDiscovery.list();
                    });
                }
                if (name === 'wowcube_upload_package') {
                    return this.uploadPackage(connection, owner, args);
                }
                if (name === 'wowcube_apply_resource_changes') {
                    return this.change(connection.project, args);
                }
                const manifest = await this.manifest(connection.project);
                if (typeof manifest.appFolder !== 'string') {
                    throw new Error('The build manifest requires appFolder.');
                }
                const appDirectory = await this.confined(connection.project, manifest.appFolder);
                if (name === 'wowcube_verify_simulator') {
                    const selection = Configuration_1.Configuration.getSDKSelection(), profile = await this.knowledge().simulator(manifest);
                    const sdkRoot = await fs.promises.realpath(path.join(selection.devkitPath, 'sdk', profile.sdkVersion, 'c', 'octavios'));
                    const kit = await fs.promises.realpath(selection.devkitPath), difference = path.relative(kit, sdkRoot);
                    if (difference === '..' || difference.startsWith('..' + path.sep) || path.isAbsolute(difference)) {
                        throw new Error('Simulator sources escape the selected devkit.');
                    }
                    const guard = async () => {
                        if (!vscode.workspace.isTrusted || !this.canEdit(connection)) {
                            throw new Error('Simulator verification requires a trusted workspace and project edits/builds access.');
                        }
                        const roots = await Promise.all((vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file').map(folder => fs.promises.realpath(folder.uri.fsPath)));
                        if (!roots.includes(connection.project)) {
                            throw new Error('The verified project is no longer open.');
                        }
                        if ((0, ConnectionConfig_1.fingerprint)(Configuration_1.Configuration.getSDKSelection()) !== (0, ConnectionConfig_1.fingerprint)(selection) || (0, ConnectionConfig_1.fingerprint)(await this.knowledge().simulator(await this.manifest(connection.project))) !== (0, ConnectionConfig_1.fingerprint)(profile)) {
                            throw new Error('SDK selection, manifest or simulator authority sources changed. Start a new verification after replanning.');
                        }
                        for (const document of vscode.workspace.textDocuments || []) {
                            const relative = path.relative(connection.project, document.uri.fsPath);
                            if (document.isDirty && document.uri.scheme === 'file' && relative !== 'wowcubeapp-resources.json' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
                                throw new Error('Save source/configuration edits before simulator verification: ' + relative);
                            }
                        }
                    };
                    return this.operations.start(owner, connection.project, 'simulator-verification', (signal, output, id) => this.simulator.run(id, { owner, project: connection.project, appDirectory, sdkRoot, profile,
                        appTitle: typeof manifest.metadata?.application?.name === 'string' ? manifest.metadata.application.name : undefined,
                        steps: (args.steps || []), guard, inputs: () => this.simulatorInputs(connection.project, manifest),
                        build: () => WOWCubeBuildTaskProvider_1.WOWCubeBuildTaskProvider.buildForAgent(connection.project, 'simulator', signal, output) }, signal, output));
                }
                if (args.target === 'resources' && !(await this.resources(connection.project)).bundle) {
                    throw new Error('No resource bundle exists in this project.');
                }
                return this.operations.start(owner, connection.project, args.target, async (signal, output) => {
                    if (args.target === 'device') {
                        this.requireSavedInputs(connection.project, true);
                    }
                    await WOWCubeBuildTaskProvider_1.WOWCubeBuildTaskProvider.buildForAgent(connection.project, args.target, signal, output);
                    if (args.target !== 'device') {
                        return;
                    }
                    this.requireSavedInputs(connection.project);
                    const currentManifest = await this.manifest(connection.project);
                    const relative = path.posix.join(currentManifest.appFolder, path.basename(currentManifest.appFolder) + '.oct');
                    const bytes = await this.bytes(connection.project, relative);
                    if (!bytes.length) {
                        throw new Error('The device build produced an empty package.');
                    }
                    return { kind: 'device-package-v1', packagePath: relative, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), size: bytes.length,
                        sdkSelection: Configuration_1.Configuration.getSDKSelection(), manifest: currentManifest, inputs: await this.simulatorInputs(connection.project, currentManifest) };
                });
            });
            this.requests.set(key, { fingerprint: hash, promise });
            return promise;
        }
        throw new Error('Unsupported tool: ' + name);
    }
    requireSavedInputs(project, allowResourceSave = false) {
        for (const document of vscode.workspace.textDocuments || []) {
            const relative = path.relative(project, document.uri.fsPath);
            if (document.isDirty && document.uri.scheme === 'file' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative) &&
                !(allowResourceSave && relative === 'wowcubeapp-resources.json')) {
                throw new Error('Save project source/configuration edits before building or uploading: ' + relative);
            }
        }
    }
    async uploadPackage(connection, owner, args) {
        const build = this.operations.get(owner, args.buildOperationId), artifact = build.result;
        if (build.status !== 'succeeded' || build.target !== 'device' || artifact?.kind !== 'device-package-v1') {
            throw new Error('Upload requires a successful device package build from this connection. Build again if its artifact is unavailable.');
        }
        const mac = args.deviceMac.toLowerCase();
        if (!/^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/.test(mac)) {
            throw new Error('Expected a paired device MAC address.');
        }
        const device = DeviceDiscovery_1.DeviceDiscovery.list().devices.find(device => device.mac === mac);
        if (!device) {
            throw new Error('Device is not in the paired-device list. Scan paired devices first.');
        }
        const launch = args.launch === true;
        const application = artifact.manifest.metadata?.application;
        if (launch && (!application || ![application.guid1, application.guid2].every(value => typeof value === 'string' && /^[0-9a-f]{1,16}$/i.test(value)))) {
            throw new Error('Launch requires valid application GUIDs in the build manifest.');
        }
        const guard = async (signal) => {
            if (signal?.aborted || !vscode.workspace.isTrusted || !this.canEdit(connection)) {
                throw new Error('Upload cancelled or project edit/build access revoked.');
            }
            const roots = await Promise.all((vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file').map(folder => fs.promises.realpath(folder.uri.fsPath)));
            if (!roots.includes(connection.project)) {
                throw new Error('The upload project is no longer open.');
            }
            if ((0, ConnectionConfig_1.fingerprint)(Configuration_1.Configuration.getSDKSelection()) !== (0, ConnectionConfig_1.fingerprint)(artifact.sdkSelection) || (0, ConnectionConfig_1.fingerprint)(await this.manifest(connection.project)) !== (0, ConnectionConfig_1.fingerprint)(artifact.manifest)) {
                throw new Error('SDK selection or manifest changed. Build the package again.');
            }
            if (!DeviceDiscovery_1.DeviceDiscovery.list().devices.some(device => device.mac === mac)) {
                throw new Error('Target device is no longer in the paired-device list.');
            }
            this.requireSavedInputs(connection.project);
            if ((0, ConnectionConfig_1.fingerprint)(await this.simulatorInputs(connection.project, artifact.manifest)) !== (0, ConnectionConfig_1.fingerprint)(artifact.inputs)) {
                throw new Error('Project inputs changed after the build. Build again before uploading.');
            }
            const bytes = await this.bytes(connection.project, artifact.packagePath);
            if (crypto.createHash('sha256').update(bytes).digest('hex') !== artifact.sha256) {
                throw new Error('Package changed after the build. Build again before uploading.');
            }
            return bytes;
        };
        const bytes = await guard();
        const signature = (0, ConnectionConfig_1.fingerprint)({ owner, build: build.id, mac, launch, artifact });
        if (!args.confirmationId) {
            if (args.userConfirmed !== undefined) {
                throw new Error('Prepare the upload first, then ask the user before submitting confirmation.');
            }
            for (const [id, confirmation] of this.uploadConfirmations) {
                if (confirmation.expiresAt < Date.now()) {
                    this.uploadConfirmations.delete(id);
                }
            }
            if (this.uploadConfirmations.size >= 100) {
                throw new Error('Too many pending upload confirmations. Wait for them to expire or reconnect.');
            }
            const confirmationId = crypto.randomBytes(24).toString('hex'), expiresAt = Date.now() + 15 * 60 * 1000;
            this.uploadConfirmations.set(confirmationId, { owner, signature, expiresAt });
            return { status: 'awaiting-user-confirmation', uploaded: false, confirmationId, expiresAt: new Date(expiresAt).toISOString(),
                project: connection.project, buildOperationId: build.id, device, packagePath: artifact.packagePath, packageBytes: bytes.length, sha256: artifact.sha256, sdkVersion: artifact.sdkSelection.version, launchRequested: launch,
                question: 'Upload ' + path.basename(artifact.packagePath) + ' (' + bytes.length + ' bytes, SDK ' + artifact.sdkSelection.version + ') from ' + connection.project + ' to ' + device.name + ' (' + mac + ')' + (launch ? ' and launch it' : ', without launching it') + '? This may replace the existing application on that device.',
                nextAction: 'Ask the user this question in the assistant conversation and wait for their explicit answer. If multiple devices are connected, always ask which device to use. Only after approval call wowcube_upload_package with the same build/device/launch, this confirmationId, userConfirmed:true and a NEW requestId. If declined, do not call upload again. No VS Code confirmation dialog is shown.' };
        }
        const confirmation = this.uploadConfirmations.get(args.confirmationId);
        if (args.userConfirmed !== true || !confirmation || confirmation.owner !== owner || confirmation.signature !== signature || confirmation.expiresAt < Date.now()) {
            throw new Error('Upload confirmation is missing, expired, already used, or does not match this package/device. Prepare a new upload and ask the user again.');
        }
        // This records the connected assistant's assertion of user consent; the server binds
        // the prepared action, but cannot independently read or authenticate that conversation.
        this.uploadConfirmations.delete(args.confirmationId);
        return this.operations.start(owner, connection.project, 'device-upload', async (signal, output, id) => {
            await guard(signal);
            output('Upload confirmed in the assistant conversation.\n');
            const directory = path.join(this.context.globalStorageUri.fsPath, 'device-uploads', id);
            await fs.promises.mkdir(directory, { recursive: true, mode: 0o700 });
            const snapshot = path.join(directory, path.basename(artifact.packagePath));
            try {
                await fs.promises.writeFile(snapshot, bytes, { flag: 'wx', mode: 0o600 });
                await DeviceDeployment_1.DeviceDeployment.upload(mac, snapshot, launch ? application : undefined, { signal, output, guard: async () => { await guard(signal); } });
                output('Upload completed' + (launch ? '; launch command sent' : '') + '.\n');
                const connectionVerification = await DeviceDiscovery_1.DeviceDiscovery.waitForConnection(mac, { signal, output,
                    status: (deviceMac, status) => Providers_1.Providers.btdevices?.setDeviceStatus(deviceMac, status) });
                const currentDevice = DeviceDiscovery_1.DeviceDiscovery.list().devices.find(device => device.mac === mac) || device;
                return { uploaded: true, connectionVerification, confirmationSource: 'assistant-conversation', device: currentDevice, project: connection.project, buildOperationId: build.id, packagePath: artifact.packagePath, sha256: artifact.sha256, launchRequested: launch, launchCommandSent: launch,
                    scope: 'Loader confirmed transfer; launch acknowledgement does not prove gameplay or hardware correctness.' };
            }
            finally {
                await fs.promises.rm(directory, { recursive: true, force: true });
            }
        });
    }
    /** Realpath confinement also rejects project-relative symlinks escaping the project. */
    async confined(root, relative) {
        if (!(0, ResourceBundle_1.isResourcePath)(relative, true)) {
            throw new Error('Expected a project-relative path: ' + relative);
        }
        const resolved = await fs.promises.realpath(path.join(root, relative));
        const difference = path.relative(root, resolved);
        if (difference.startsWith('..' + path.sep) || difference === '..' || path.isAbsolute(difference)) {
            throw new Error('Path escapes the connected project: ' + relative);
        }
        return resolved;
    }
    async document(root, filename) {
        const file = await this.confined(root, filename);
        if ((await fs.promises.stat(file)).size > 1024 * 1024) {
            throw new Error(filename + ' exceeds the 1 MiB inspection limit.');
        }
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        if (Buffer.byteLength(document.getText()) > 1024 * 1024) {
            throw new Error(filename + ' exceeds the 1 MiB inspection limit.');
        }
        return document;
    }
    /** Bounded binary reads never pass fonts/images through openTextDocument. */
    async bytes(root, relative, limit = 32 * 1024 * 1024) {
        const file = await this.confined(root, relative);
        if (!(await fs.promises.stat(file)).isFile()) {
            throw new Error('Evidence must be a regular file: ' + relative);
        }
        const handle = await fs.promises.open(file, 'r');
        try {
            const stat = await handle.stat();
            if (!stat.isFile()) {
                throw new Error('Evidence must be a regular file: ' + relative);
            }
            if (stat.size > limit) {
                throw new Error(relative + ' exceeds the ' + limit + ' byte inspection/evidence limit.');
            }
            const chunks = [];
            let total = 0;
            for (;;) {
                const chunk = Buffer.alloc(Math.min(65536, limit + 1 - total));
                const result = await handle.read(chunk, 0, chunk.length, null);
                if (!result.bytesRead) {
                    break;
                }
                total += result.bytesRead;
                if (total > limit) {
                    throw new Error(relative + ' exceeds the ' + limit + ' byte inspection/evidence limit.');
                }
                chunks.push(chunk.subarray(0, result.bytesRead));
            }
            return Buffer.concat(chunks, total);
        }
        finally {
            await handle.close();
        }
    }
    async fileHash(root, relative) {
        const file = await this.confined(root, relative);
        const bytes = await this.bytes(root, relative);
        const open = vscode.workspace.textDocuments?.find(document => document.uri.scheme === 'file' && document.uri.fsPath === file);
        const textHash = (document) => {
            const text = document.getText();
            if (Buffer.byteLength(text) > 32 * 1024 * 1024) {
                throw new Error('Live text evidence exceeds the 32 MiB limit.');
            }
            // Retain the existing text digest format so saved workflows remain readable.
            return (0, ConnectionConfig_1.fingerprint)(text);
        };
        const binaryExtension = ['.fnt', '.png'].includes(path.extname(file).toLowerCase());
        if (open && !binaryExtension) {
            return textHash(open);
        }
        const utf16 = bytes.length >= 2 && (bytes[0] === 255 && bytes[1] === 254 || bytes[0] === 254 && bytes[1] === 255);
        let binary = binaryExtension;
        if (!utf16) {
            binary || (binary = bytes.some(byte => byte < 9 || byte > 13 && byte < 32));
            try {
                new util_1.TextDecoder('utf-8', { fatal: true }).decode(bytes);
            }
            catch {
                binary = true;
            }
        }
        if (binary) {
            return 'sha256-bytes:' + crypto.createHash('sha256').update(bytes).digest('hex');
        }
        return textHash(await vscode.workspace.openTextDocument(vscode.Uri.file(file)));
    }
    async inspectFont(root, resourceId, text) {
        const live = await this.resources(root);
        if (!live.bundle || live.errors.length) {
            throw new Error('Fix resource bundle validation before inspecting a font: ' + live.errors.join('; '));
        }
        const resource = live.bundle.resources.find(item => item.id === resourceId);
        if (!resource || resource.type !== 'font') {
            throw new Error('Choose a font resource ID from wowcube_list_resources.');
        }
        const fontResource = resource;
        const source = await this.bytes(root, fontResource.source), atlas = await this.bytes(root, fontResource.atlas);
        const font = (0, BitmapFont_1.parseBitmapFontWithAtlas)(source, atlas);
        const glyphs = new Map(font.glyphs.map(glyph => [glyph.code, glyph]));
        const lines = text?.split(/\r\n|\r|\n/);
        const missing = [...new Set([...(text || '').replace(/[\r\n]/g, '')])].filter(character => !glyphs.has(character.codePointAt(0)))
            .map(character => ({ character, code: character.codePointAt(0) }));
        const advances = lines?.map(line => [...line].some(character => !glyphs.has(character.codePointAt(0))) ? null :
            [...line].reduce((width, character) => width + glyphs.get(character.codePointAt(0)).advance, 0));
        return { resourceId: resource.id, name: resource.name, resourceVersion: live.version, resourceDirty: live.dirty,
            source: { path: fontResource.source, bytes: source.length, hash: 'sha256-bytes:' + crypto.createHash('sha256').update(source).digest('hex') },
            atlas: { path: fontResource.atlas, bytes: atlas.length, hash: 'sha256-bytes:' + crypto.createHash('sha256').update(atlas).digest('hex'), width: font.width, height: font.height, declaredPage: font.page },
            format: 'binary-bmfont-v3', family: font.family, size: font.size, lineHeight: font.lineHeight, baseline: font.baseline, glyphCount: font.glyphs.length,
            slot: fontResource.slot, fullsize: fontResource.fullsize, blend: fontResource.blend, paletteId: fontResource.paletteId,
            measurement: text === undefined ? undefined : { text, complete: missing.length === 0, missing, lineAdvances: advances,
                maxAdvance: missing.length ? null : Math.max(0, ...advances.filter((value) => value !== null)), basis: 'Authored glyph advances, no kerning or runtime scaling. Not a rendered bounding box or visual test.' },
            evidence: [{ kind: 'file', value: fontResource.source }, { kind: 'file', value: fontResource.atlas }],
            notes: ['Uses the same binary parser and atlas dimension validation as Resource Studio. The configured atlas override is authoritative.',
                'Font and atlas are read from saved file bytes; resource metadata includes live unsaved text edits. Nothing is saved or built.',
                'Binary file evidence is accepted directly; do not decode .fnt or PNG files as UTF-8.'] };
    }
    async manifest(root) {
        const value = JSON.parse((await this.document(root, 'wowcubeapp-build.json')).getText());
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new Error('The project build manifest must be an object.');
        }
        return value;
    }
    async resources(root) {
        let document;
        try {
            document = await this.document(root, 'wowcubeapp-resources.json');
        }
        catch (error) {
            if (error.code === 'ENOENT') {
                return { bundle: null, errors: [], warnings: ['No resource bundle exists. Open Resource Studio to create one.'] };
            }
            throw error;
        }
        let bundle;
        try {
            bundle = JSON.parse(document.getText());
        }
        catch (error) {
            return { bundle: null, version: document.version, dirty: document.isDirty, errors: ['Invalid resource JSON: ' + String(error)], warnings: [] };
        }
        const errors = ResourceBundle_1.ResourceBundles.validate(bundle);
        return { bundle, version: document.version, dirty: document.isDirty, errors,
            warnings: errors.length ? [] : ResourceBundle_1.ResourceBundles.getWarnings(bundle) };
    }
    knowledge() {
        return new KnowledgeBase_1.KnowledgeBase(this.context.extensionPath || path.resolve(__dirname, '../..'), Configuration_1.Configuration.getSDKSelection());
    }
    async project(root) {
        const manifest = await this.manifest(root);
        const resources = await this.resources(root);
        const selection = Configuration_1.Configuration.getSDKSelection();
        const sdk = await new KnowledgeBase_1.KnowledgeBase(this.context.extensionPath || path.resolve(__dirname, '../..'), selection).context(manifest);
        return { project: root, manifest, sdkPath: selection.devkitPath, sdkVersion: selection.version,
            knowledge: { sdk, listTool: 'wowcube_list_reference_topics', referenceTool: 'wowcube_get_reference' },
            resources: { version: resources.version, dirty: resources.dirty, count: resources.bundle?.resources?.length || 0,
                errors: resources.errors, warnings: resources.warnings }, resourceTypes: ResourceBundle_1.ResourceTypes.getAll().map(type => ({ type: type.type, canCreate: type.canCreate !== false })),
            capabilities: ['inspect', 'validate', 'readReferences', 'editResources', 'buildResources', 'buildSimulator', 'buildDevicePackage', 'specialistRoles', 'resumableWorkflows', 'inspectFonts', 'verifyDevkitSimulator', 'listPairedDevices', 'scanPairedDevices', 'uploadConfirmedPackage'],
            simulator: await this.simulatorCapabilities(root),
            agents: { listTool: 'wowcube_list_agents', roleTool: 'wowcube_get_agent', startTool: 'wowcube_start_workflow', resumeTool: 'wowcube_list_workflows', historyTool: 'wowcube_get_workflow_history', execution: 'connected-assistant', instructions: 'Automatically choose and coordinate the appropriate specialist workflow for the user goal; do not ask the user to select roles or copy workflow prompts from VS Code. Read the orchestrator role, use the selected SDK guidance, and start or resume the matching workflow for substantive planning, implementation, review and verification tasks. Ask the user in the assistant conversation when intent or requirements need clarification. Do not require a specialist workflow for simple factual questions. ' },
            notes: ['Resource reads include unsaved document edits. Uncommitted webview input is not forced to save.',
                'Device package builds do not deploy. Simulator verification builds and launches only the selected devkit simulator, records evidence, then stops its owned process. Use wowcube_list_devices / wowcube_scan_devices for paired devices and wowcube_upload_package for a confirmed upload of an owned device build. Upload always requires explicit device selection and VS Code confirmation.'] };
    }
    async simulatorCapabilities(root) {
        try {
            const profile = await this.knowledge().simulator(await this.manifest(root));
            return { ...profile, available: profile.platforms.includes(process.platform), platform: process.platform,
                tool: 'wowcube_verify_simulator', captureTool: 'wowcube_get_simulator_capture', actions: ['wait', 'capture', 'face', 'twist', 'shake', 'tap'],
                scope: 'Fresh selected-devkit build and owned bounded runtime with captures. Visual/gameplay results require review; no hardware deployment.' };
        }
        catch (error) {
            return { available: false, reason: error instanceof Error ? error.message : String(error) };
        }
    }
    async simulatorInputs(root, manifest) {
        const names = new Set(['wowcubeapp-build.json']);
        const resources = await this.resources(root);
        if (resources.bundle) {
            names.add('wowcubeapp-resources.json');
            for (const resource of resources.bundle.resources) {
                for (const field of ['source', 'atlas']) {
                    if (typeof resource[field] === 'string' && resource[field]) {
                        names.add(resource[field]);
                    }
                }
            }
        }
        const scan = async (relative) => {
            const directory = await this.confined(root, relative);
            for (const entry of await fs.promises.readdir(directory, { withFileTypes: true })) {
                const child = path.posix.join(relative, entry.name);
                if (entry.isSymbolicLink()) {
                    throw new Error('Simulator source directories must not contain symbolic links: ' + child);
                }
                if (entry.isDirectory()) {
                    await scan(child);
                }
                else if (entry.isFile()) {
                    names.add(child);
                }
                if (names.size > 1000) {
                    throw new Error('Simulator verification input list exceeds 1000 files.');
                }
            }
        };
        await scan(path.posix.join(manifest.appFolder, 'src'));
        const app = await this.confined(root, manifest.appFolder);
        for (const name of await fs.promises.readdir(app)) {
            if (name.endsWith('.target')) {
                names.add(path.posix.join(manifest.appFolder, name));
            }
        }
        return Promise.all([...names].sort().map(async (relative) => ({ path: relative, hash: await this.fileHash(root, relative) })));
    }
    async health(root) {
        const project = await this.project(root);
        const resources = await this.resources(root);
        const missingSources = [];
        if (resources.bundle && !resources.errors.length) {
            for (const resource of resources.bundle.resources) {
                for (const key of ['source', 'atlas']) {
                    if (typeof resource[key] !== 'string' || !resource[key]) {
                        continue;
                    }
                    try {
                        await this.confined(root, resource[key]);
                    }
                    catch {
                        missingSources.push(resource.name + ': ' + resource[key]);
                    }
                }
            }
        }
        return { project, missingSources, buildErrors: resources.bundle && !resources.errors.length ? ResourceBundle_1.ResourceBundles.getBuildErrors(resources.bundle) : [],
            nextStep: 'Use wowcube_check_environment with the desired build target to inspect installed build prerequisites. No files have been saved or built.' };
    }
    async change(root, args) {
        await ResourceStudioProvider_1.ResourceStudioProvider.flushEdits(path.join(root, 'wowcubeapp-resources.json'));
        const document = await this.document(root, 'wowcubeapp-resources.json');
        const changed = [];
        await ResourceEdits_1.ResourceEdits.apply(document, args.version, async (bundle) => {
            for (const change of args.changes) {
                let resource;
                if (change.action === 'create') {
                    const type = ResourceBundle_1.ResourceTypes.get(change.resourceType);
                    if (!type || type.canCreate === false || typeof change.name !== 'string') {
                        throw new Error('Creation requires a supported resourceType and name. Palettes are managed in Resource Studio.');
                    }
                    resource = type.create(crypto.randomBytes(16).toString('hex'), change.name, change.source, change.options);
                    bundle.resources.push(resource);
                }
                else {
                    const index = bundle.resources.findIndex(item => item.id === change.id);
                    if (index < 0) {
                        throw new Error('Resource not found: ' + String(change.id));
                    }
                    resource = bundle.resources[index];
                    if (change.action === 'remove') {
                        if (ResourceBundle_1.ResourceBundles.getDependents(bundle, resource.id).length) {
                            throw new Error('Reassign dependent resources before removing ' + resource.name + '.');
                        }
                        bundle.resources.splice(index, 1);
                        changed.push(resource.id);
                        continue;
                    }
                    const values = change.values;
                    if (!values || ['id', 'type', '__proto__', 'constructor', 'prototype'].some(key => Object.prototype.hasOwnProperty.call(values, key))) {
                        throw new Error('Updates require values and cannot change resource IDs or types.');
                    }
                    resource = { ...resource, ...values };
                    bundle.resources[index] = resource;
                }
                // Validate source confinement before any helper reads source content.
                for (const key of ['source', 'atlas']) {
                    if (typeof resource[key] === 'string' && resource[key]) {
                        await this.confined(root, resource[key]);
                    }
                }
                if (resource.type === 'sprite') {
                    await new ResourceStudioProvider_1.ResourceStudioProvider(this.context).validateSpriteSource(vscode.Uri.file(root), resource.source);
                }
                changed.push(resource.id);
            }
        });
        return { changed, version: document.version, dirty: document.isDirty, saved: false,
            warnings: ResourceBundle_1.ResourceBundles.getWarnings(ResourceBundle_1.ResourceBundles.parse(document.getText())), note: 'Changes are undoable and unsaved. Saving or building compiles resources.' };
    }
}
exports.ProjectTools = ProjectTools;
//# sourceMappingURL=ProjectTools.js.map