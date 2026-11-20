"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.devkitContentPaths = devkitContentPaths;
exports.contentPath = contentPath;
exports.parseContentJson = parseContentJson;
exports.readDevkitContent = readDevkitContent;
const fs = require("fs");
const path = require("path");
/** The root comes from Configuration.getSDKSelection(), including its platform-specific discovery. */
function devkitContentPaths(devkitPath, paths = path) {
    if (!devkitPath || !paths.isAbsolute(devkitPath)) {
        throw new Error('Select an absolute WOWCube Development Kit path in the extension settings.');
    }
    return { agents: paths.join(devkitPath, 'agents'), knowledge: paths.join(devkitPath, 'knowledge') };
}
/** Portable catalog paths accept either separator, never another drive or authority root. */
function contentPath(root, relative, paths = path) {
    if (!relative || path.posix.isAbsolute(relative) || path.win32.isAbsolute(relative) ||
        relative.includes(':') || relative.split(/[\\/]/).some(part => part === '..') || relative.includes('\0')) {
        throw new Error('Invalid devkit content path.');
    }
    return paths.join(root, ...relative.split(/[\\/]/));
}
/** Windows editors may add a UTF-8 BOM to JSON without changing its definitions. */
function parseContentJson(bytes) { return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')); }
/** Read installed devkit content only. No package fallback, directory creation, or setting repair. */
async function readDevkitContent(devkitPath, folder, relative, limit) {
    const roots = devkitContentPaths(devkitPath);
    const requested = contentPath(roots[folder], relative);
    const base = await fs.promises.realpath(devkitPath);
    const contentRoot = await fs.promises.realpath(roots[folder]);
    const file = await fs.promises.realpath(requested);
    for (const [root, target] of [[base, contentRoot], [contentRoot, file]]) {
        const difference = path.relative(root, target);
        if (difference === '..' || difference.startsWith('..' + path.sep) || path.isAbsolute(difference)) {
            throw new Error('AI content escapes its devkit folder.');
        }
    }
    const stat = await fs.promises.stat(file);
    if (!stat.isFile() || stat.size > limit) {
        throw new Error('Devkit AI content is missing or too large.');
    }
    const bytes = await fs.promises.readFile(file);
    if (bytes.length > limit) {
        throw new Error('Devkit AI content is too large.');
    }
    return { bytes, file };
}
//# sourceMappingURL=DevkitContent.js.map