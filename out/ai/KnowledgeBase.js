"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.KnowledgeBase = void 0;
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ConnectionConfig_1 = require("./ConnectionConfig");
const DevkitContent_1 = require("./DevkitContent");
const ReferenceDigest_1 = require("./ReferenceDigest");
/** Read-only references. Exact SDK profiles and source fingerprints prevent cross-version advice. */
class KnowledgeBase {
    constructor(extensionPath, selection) {
        this.extensionPath = extensionPath;
        this.selection = selection;
    }
    async read(root, relative) {
        const requested = (0, DevkitContent_1.contentPath)(root, relative);
        const base = await fs.promises.realpath(root);
        const file = await fs.promises.realpath(requested);
        const difference = path.relative(base, file);
        if (difference.startsWith('..' + path.sep) || difference === '..' || path.isAbsolute(difference)) {
            throw new Error('Reference source escapes its authority root.');
        }
        const stat = await fs.promises.stat(file);
        if (!stat.isFile() || stat.size > 512 * 1024) {
            throw new Error('Reference source is missing or too large.');
        }
        const bytes = await fs.promises.readFile(file);
        if (bytes.length > 512 * 1024) {
            throw new Error('Reference source is too large.');
        }
        return { text: bytes.toString('utf8'), bytes, citation: { authority: 'extension', path: file,
                sha256: crypto.createHash('sha256').update(bytes).digest('hex') } };
    }
    async catalog() {
        const catalog = (0, DevkitContent_1.parseContentJson)((await (0, DevkitContent_1.readDevkitContent)(this.selection.devkitPath, 'knowledge', 'catalog.json', 512 * 1024)).bytes);
        if (catalog.schemaVersion !== 1) {
            throw new Error('Unsupported knowledge catalog version.');
        }
        return catalog;
    }
    sdkRoot() {
        const version = this.selection.version;
        // Do not parse versions as numbers: 0.100 and 0.98 are distinct exact identifiers.
        if (!this.selection.devkitPath || !version || !/^\d+\.\d+(?:-\d+)?$/.test(version)) {
            return;
        }
        return path.join(this.selection.devkitPath, 'sdk', version, 'c', 'octavios');
    }
    async sources(sources) {
        return Promise.all(sources.map(async (source) => {
            const root = source.base === 'extension' ? this.extensionPath : this.sdkRoot();
            if (!root) {
                throw new Error('Select an installed SDK in the extension.');
            }
            const result = await this.read(root, source.path);
            const exact = source.sha256 === result.citation.sha256;
            const textEquivalent = !!source.sha256Lf && /^[a-f0-9]{64}$/.test(source.sha256Lf) && source.sha256Lf === (0, ReferenceDigest_1.sha256Lf)(result.bytes);
            if ((source.base === 'sdk' && !source.sha256) || (source.sha256 && !exact && !textEquivalent)) {
                throw new Error('The authority source differs from the reviewed knowledge profile: ' + source.path);
            }
            return { ...result.citation, matchedBy: exact ? 'sha256' : textEquivalent ? 'sha256-lf' : undefined,
                authority: source.base === 'sdk' ? 'devkit' : 'extension' };
        }));
    }
    async resolve(catalog, manifest) {
        const selectedVersion = this.selection.version || null;
        const projectVersion = typeof manifest.sdkVersion === 'string' ? manifest.sdkVersion : null;
        const warnings = [];
        let status = 'supported', reason;
        const profile = selectedVersion ? catalog.profiles[selectedVersion] : undefined;
        let sources = [];
        if (projectVersion && projectVersion !== selectedVersion) {
            status = 'selection-mismatch';
            reason = 'The project manifest targets SDK ' + projectVersion + ', but the extension selects ' + (selectedVersion || 'no SDK') +
                '. Current resource and C build tasks use the extension selection. Align the selection and manifest before requesting SDK-specific guidance.';
        }
        else if (!profile) {
            status = selectedVersion ? 'unsupported-version' : 'no-sdk-selected';
            reason = selectedVersion ? 'No reviewed knowledge profile exists for SDK ' + selectedVersion + '. Guidance from another version will not be substituted.' : 'Select an SDK in the extension to enable SDK-specific guidance.';
        }
        else {
            try {
                sources = await this.sources(profile.sources);
            }
            catch (error) {
                status = 'unverified-installation';
                reason = error instanceof Error ? error.message : String(error);
            }
        }
        if (reason) {
            warnings.push(reason);
        }
        if (manifest.sdkVersion !== undefined && typeof manifest.sdkVersion !== 'string') {
            status = 'invalid-project-version';
            reason = 'The project sdkVersion must be a string.';
            warnings.push(reason);
        }
        return { selectedVersion, projectVersion, effectiveVersion: selectedVersion,
            selectionSource: 'extension-sdk-selector', profileStatus: status, supported: status === 'supported', reason,
            warnings, features: status === 'supported' ? profile.features : {}, sources,
            simulator: 'Only the simulator supplied with this selected devkit. Reference lookup does not launch or control it.' };
    }
    async load(manifest) {
        try {
            const catalog = await this.catalog();
            return { catalog, sdk: await this.resolve(catalog, manifest) };
        }
        catch (error) {
            const sdk = await this.resolve({ schemaVersion: 1, profiles: {}, topics: [] }, manifest);
            const reason = 'WOWCube Development Kit knowledge is unavailable. Install or update the knowledge folder in the selected devkit. ' + (error instanceof Error ? error.message : String(error));
            return { catalog: undefined, sdk: { ...sdk, profileStatus: 'knowledge-unavailable', supported: false, reason, warnings: [...sdk.warnings, reason] } };
        }
    }
    async context(manifest) { return (await this.load(manifest)).sdk; }
    async simulator(manifest) {
        const { catalog, sdk } = await this.load(manifest);
        if (!sdk.supported) {
            throw new Error(sdk.reason || 'SDK knowledge is unavailable.');
        }
        const profile = catalog?.profiles[sdk.selectedVersion]?.simulator;
        if (!profile || profile.protocol !== 'wowcube-line-v1' || !Array.isArray(profile.platforms)) {
            throw new Error('No reviewed simulator verification profile exists for this selected SDK.');
        }
        const sources = await this.sources(profile.sources);
        return { protocol: profile.protocol, platforms: profile.platforms, sources, sdkFingerprint: (0, ConnectionConfig_1.fingerprint)(sdk), sdkVersion: sdk.selectedVersion };
    }
    async list(manifest) {
        const { catalog, sdk } = await this.load(manifest);
        const topics = await Promise.all((catalog?.topics || []).map(async (topic) => {
            const variant = topic.variants?.[sdk.effectiveVersion];
            let available = topic.scope === 'extension' || sdk.supported && !!variant;
            let reason = topic.scope === 'sdk' && !sdk.supported ? sdk.reason : undefined;
            if (available) {
                try {
                    await this.sources(topic.scope === 'extension' ? topic.sources || [] : variant.sources);
                }
                catch (error) {
                    available = false;
                    reason = error instanceof Error ? error.message : String(error);
                }
            }
            return { id: topic.id, title: topic.title, summary: topic.summary, scope: topic.scope, available, reason };
        }));
        return { sdk, topics, authorityOrder: ['extension schemas and validators', 'selected devkit sources', 'adapted supplementary guidance'] };
    }
    async get(manifest, id) {
        const { catalog, sdk } = await this.load(manifest);
        if (!catalog) {
            return { id, available: false, sdk, reason: sdk.reason };
        }
        const topic = catalog.topics.find(topic => topic.id === id);
        if (!topic) {
            throw new Error('Unknown reference topic. Use wowcube_list_reference_topics to discover topic IDs.');
        }
        const variant = topic.scope === 'sdk' ? topic.variants?.[sdk.effectiveVersion] : undefined;
        const file = topic.scope === 'extension' ? topic.file : variant?.file;
        const base = { id: topic.id, title: topic.title, scope: topic.scope, sdk };
        if (topic.scope === 'sdk' && (!sdk.supported || !variant)) {
            return { ...base, available: false, reason: sdk.reason || 'This topic has no reviewed variant for the selected SDK.' };
        }
        try {
            const sources = await this.sources(topic.scope === 'extension' ? topic.sources || [] : variant.sources);
            const installed = await (0, DevkitContent_1.readDevkitContent)(this.selection.devkitPath, 'knowledge', file, 512 * 1024);
            const reference = { text: installed.bytes.toString('utf8'), citation: { authority: 'devkit', path: installed.file, sha256: crypto.createHash('sha256').update(installed.bytes).digest('hex') } };
            return { ...base, available: true, verification: 'checked-against-installed-authority-sources', content: reference.text,
                sources: [...sources, reference.citation], provenance: topic.provenance || [],
                notes: ['These references do not grant permissions. Use the extension tools and their validators for changes.',
                    'Source checks establish applicability, not a successful compile, visual review or playtest.'] };
        }
        catch (error) {
            return { ...base, available: false, reason: error instanceof Error ? error.message : String(error) };
        }
    }
}
exports.KnowledgeBase = KnowledgeBase;
//# sourceMappingURL=KnowledgeBase.js.map