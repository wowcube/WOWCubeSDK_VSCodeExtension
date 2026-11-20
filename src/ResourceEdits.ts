import * as vscode from 'vscode';
import {ResourceBundle, ResourceBundles} from './ResourceBundle';
import {SpriteSequences} from './SpriteSequence';

/** One edit queue shared by Resource Studio and all automation clients. */
export class ResourceEdits
{
    private static queues = new Map<string, Promise<void>>();

    public static async flush(uri:vscode.Uri):Promise<void>
    {
        await this.queues.get(uri.toString());
    }

    public static async apply(document:vscode.TextDocument, version:number,
        change:(bundle:ResourceBundle) => void | boolean | Promise<void | boolean>):Promise<void>
    {
        const key = document.uri.toString();
        const previous = this.queues.get(key) || Promise.resolve();
        const current = previous.catch(() => {}).then(async () =>
        {
            if(document.version !== version) { throw new Error('The bundle changed in another editor. Review the refreshed values and try again.'); }
            const bundle = ResourceBundles.parse(document.getText());
            const previousAliases = SpriteSequences.aliasErrors(bundle);
            if(await change(bundle) === false) { return; }
            if(document.version !== version) { throw new Error('The bundle changed while generating resources. Review the refreshed values and try again.'); }
            const errors = [...ResourceBundles.validate(bundle), ...SpriteSequences.aliasErrors(bundle).filter(error => !previousAliases.includes(error))];
            if(errors.length) { throw new Error(errors.join('\n')); }
            const edit = new vscode.WorkspaceEdit();
            edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), JSON.stringify(bundle, null, 2)+'\n');
            if(!await vscode.workspace.applyEdit(edit)) { throw new Error('Unable to update the resource bundle.'); }
        });
        this.queues.set(key, current);
        try { await current; }
        finally { if(this.queues.get(key) === current) { this.queues.delete(key); } }
    }
}
