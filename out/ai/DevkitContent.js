"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.devkitContentPaths = devkitContentPaths;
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
/** Read installed devkit content only. No package fallback, directory creation, or setting repair. */
async function readDevkitContent(devkitPath, folder, relative, limit) {
    const roots = devkitContentPaths(devkitPath);
    if (!relative || path.isAbsolute(relative) || relative.split(/[\\/]/).some(part => part === '..')) {
        throw new Error('Invalid devkit content path.');
    }
    const base = await fs.promises.realpath(devkitPath);
    const contentRoot = await fs.promises.realpath(roots[folder]);
    const file = await fs.promises.realpath(path.join(contentRoot, relative));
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