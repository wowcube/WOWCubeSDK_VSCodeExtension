"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResourceEdits = void 0;
const vscode = require("vscode");
const ResourceBundle_1 = require("./ResourceBundle");
const SpriteSequence_1 = require("./SpriteSequence");
/** One edit queue shared by Resource Studio and all automation clients. */
class ResourceEdits {
    static async flush(uri) {
        await this.queues.get(uri.toString());
    }
    static async apply(document, version, change) {
        const key = document.uri.toString();
        const previous = this.queues.get(key) || Promise.resolve();
        const current = previous.catch(() => { }).then(async () => {
            if (document.version !== version) {
                throw new Error('The bundle changed in another editor. Review the refreshed values and try again.');
            }
            const bundle = ResourceBundle_1.ResourceBundles.parse(document.getText());
            const previousAliases = SpriteSequence_1.SpriteSequences.aliasErrors(bundle);
            if (await change(bundle) === false) {
                return;
            }
            if (document.version !== version) {
                throw new Error('The bundle changed while generating resources. Review the refreshed values and try again.');
            }
            const errors = [...ResourceBundle_1.ResourceBundles.validate(bundle), ...SpriteSequence_1.SpriteSequences.aliasErrors(bundle).filter(error => !previousAliases.includes(error))];
            if (errors.length) {
                throw new Error(errors.join('\n'));
            }
            const edit = new vscode.WorkspaceEdit();
            edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), JSON.stringify(bundle, null, 2) + '\n');
            if (!await vscode.workspace.applyEdit(edit)) {
                throw new Error('Unable to update the resource bundle.');
            }
        });
        this.queues.set(key, current);
        try {
            await current;
        }
        finally {
            if (this.queues.get(key) === current) {
                this.queues.delete(key);
            }
        }
    }
}
exports.ResourceEdits = ResourceEdits;
ResourceEdits.queues = new Map();
//# sourceMappingURL=ResourceEdits.js.map