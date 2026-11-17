"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResourceBuilder = void 0;
const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const cp = require("child_process");
const Configuration_1 = require("./Configuration");
const SoundEditor_1 = require("./SoundEditor");
const ResourceBundle_1 = require("./ResourceBundle");
const Output_1 = require("./Output");
const ResourceStudioProvider_1 = require("./ResourceStudioProvider");
const BuildProcess_1 = require("./BuildProcess");
class ResourceBuilder {
    static register(context) {
        context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(async (document) => {
            if (document.uri.scheme !== 'file' || path.basename(document.uri.fsPath) !== 'wowcubeapp-resources.json') {
                return;
            }
            const folder = path.dirname(document.uri.fsPath);
            try {
                // A save during compilation needs a follow-up build of the latest JSON.
                await this.builds.get(folder)?.catch(() => { });
                await this.build(folder, 'save');
            }
            catch (error) {
                const message = 'Resource compilation failed: ' + (error instanceof Error ? error.message : String(error));
                Output_1.Output.channel().appendLine('[resource-builder] ' + message);
                Output_1.Output.channel().show(true);
                void vscode.window.showErrorMessage(message);
            }
        }));
    }
    static async build(workspace, reason = 'build', signal, output) {
        if (signal?.aborted) {
            throw new Error('Build cancelled.');
        }
        const folder = path.resolve(workspace);
        const pending = this.builds.get(folder);
        if (pending) {
            if (signal) {
                // A save may already be compiling this revision. Wait without taking
                // ownership of that process, then recheck the cache with our signal.
                await pending;
                return this.build(folder, reason, signal, output);
            }
            if (reason !== 'pack') {
                return pending;
            }
            // An explicit pack must run even if the pending request only checks the cache.
            await pending.catch(() => { });
            return this.build(folder, reason);
        }
        // Install the pending promise before saving a dirty document can fire a save event.
        const build = Promise.resolve().then(() => this.compile(folder, reason, signal, output));
        this.builds.set(folder, build);
        try {
            await build;
        }
        finally {
            if (this.builds.get(folder) === build) {
                this.builds.delete(folder);
            }
        }
    }
    static async fingerprint(workspace, contents, executable, bundle) {
        const hash = crypto.createHash('sha256');
        const add = (name, bytes) => { hash.update(JSON.stringify([name, bytes.length]) + '\n').update(bytes); };
        add('manifest', contents);
        add('builder', executable);
        const sources = new Set(['wowcubeapp-build.json']);
        for (const resource of bundle.resources) {
            if (['sprite', 'font', 'sound'].includes(resource.type) && typeof resource.source === 'string') {
                sources.add(resource.source);
            }
            if (resource.type === 'font' && typeof resource.atlas === 'string') {
                sources.add(resource.atlas);
            }
        }
        for (const source of [...sources].sort()) {
            try {
                add(source, await fs.promises.readFile(path.resolve(workspace, source)));
            }
            catch {
                throw new Error('Cannot read resource build input: ' + source + '. Restore the file or update the resource.');
            }
        }
        return hash.digest('hex');
    }
    static async compile(workspace, reason, signal, output) {
        const resources = path.join(workspace, 'wowcubeapp-resources.json');
        await ResourceStudioProvider_1.ResourceStudioProvider.flushEdits(resources);
        const document = vscode.workspace.textDocuments.find(item => item.uri.scheme === 'file' && path.resolve(item.uri.fsPath) === resources);
        if (document?.isDirty && !await document.save()) {
            throw new Error('Unable to save the resource bundle before building.');
        }
        let contents;
        try {
            contents = await fs.promises.readFile(resources);
        }
        catch (error) {
            if (error.code !== 'ENOENT') {
                throw error;
            }
            Output_1.Output.channel().appendLine('[resource-builder] No resource bundle; skipping resource compilation.');
            return;
        }
        const bundle = ResourceBundle_1.ResourceBundles.parse(contents.toString('utf8'));
        const errors = [...ResourceBundle_1.ResourceBundles.getBuildErrors(bundle), ...await SoundEditor_1.SoundEditor.errors(Configuration_1.Configuration.context, vscode.Uri.file(workspace), bundle)];
        if (errors.length) {
            throw new Error([...new Set(errors)].join('\n'));
        }
        const toolsPath = Configuration_1.Configuration.getUtilsPath();
        if (!toolsPath) {
            throw new Error('Configure the WOWCube Development Kit path before building resources.');
        }
        const tool = path.join(toolsPath, Configuration_1.Configuration.getResourceBuilder());
        let executable;
        try {
            executable = await fs.promises.readFile(tool);
        }
        catch {
            throw new Error('Resource builder not found: ' + tool + '. Install it in the SDK tools folder.');
        }
        // A new compiler must rebuild outputs produced by the previous executable.
        const hash = await this.fingerprint(workspace, contents, executable, bundle);
        const key = 'resourceBuilder:' + vscode.Uri.file(resources).toString();
        const state = Configuration_1.Configuration.context.workspaceState;
        const channel = Output_1.Output.channel();
        if (reason !== 'pack' && state.get(key) === hash) {
            channel.appendLine('[resource-builder] Resources are up to date.');
            return;
        }
        channel.appendLine('[resource-builder] ' + (reason === 'save' ? 'Resource file saved. Building resources...' : 'Building resources...'));
        channel.show(true);
        if (signal) {
            await (0, BuildProcess_1.runBuildProcess)(tool, [resources, '--build', path.join(workspace, 'wowcubeapp-build.json')], { cwd: workspace }, text => { channel.append(text); output?.(text); }, signal);
        }
        else {
            await new Promise((resolve, reject) => {
                const child = cp.spawn(tool, [resources, '--build', path.join(workspace, 'wowcubeapp-build.json')], { cwd: workspace, windowsHide: true });
                child.stdout?.on('data', data => channel.append(data.toString()));
                child.stderr?.on('data', data => channel.append(data.toString()));
                child.on('error', reject);
                child.on('close', code => code === 0 ? resolve() : reject(new Error('Resource compilation failed with exit code ' + code + '.')));
            });
        }
        const current = await fs.promises.readFile(resources);
        if (!contents.equals(current) || document?.isDirty || await this.fingerprint(workspace, current, await fs.promises.readFile(tool), bundle) !== hash) {
            throw new Error('Resource build inputs changed during resource compilation. Build again before compiling the app.');
        }
        await state.update(key, hash);
        channel.appendLine('[resource-builder] Resources built successfully.');
        output?.('[resource-builder] Resources built successfully.\n');
    }
}
exports.ResourceBuilder = ResourceBuilder;
ResourceBuilder.builds = new Map();
//# sourceMappingURL=ResourceBuilder.js.map