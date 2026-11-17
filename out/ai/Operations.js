"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Operations = void 0;
const crypto = require("crypto");
/** Retains bounded operation history and owns each operation's cancellation. */
class Operations {
    constructor() {
        this.entries = new Map();
        this.active = new Set();
    }
    start(owner, project, target, run) {
        if (this.active.has(project)) {
            throw new Error('An AI operation is already running for this project. Wait for it to finish.');
        }
        if (this.entries.size >= 100) {
            const completed = [...this.entries].find(([, value]) => value.operation.finishedAt);
            if (!completed) {
                throw new Error('Too many active operations.');
            }
            this.entries.delete(completed[0]);
        }
        const operation = { id: crypto.randomBytes(16).toString('hex'), owner, target, status: 'running', output: '', startedAt: new Date().toISOString() };
        const controller = new AbortController();
        this.active.add(project);
        this.entries.set(operation.id, { operation, controller });
        void Promise.resolve().then(() => run(controller.signal, text => { operation.output = (operation.output + text).slice(-65536); }, operation.id))
            .then(result => { operation.result = result; operation.status = controller.signal.aborted ? 'cancelled' : 'succeeded'; }, error => {
            operation.status = controller.signal.aborted ? 'cancelled' : 'failed';
            operation.error = error instanceof Error ? error.message : String(error);
        }).finally(() => { operation.finishedAt = new Date().toISOString(); this.active.delete(project); });
        return { ...operation };
    }
    get(owner, id) {
        const entry = this.entries.get(id);
        if (!entry || entry.operation.owner !== owner) {
            throw new Error('Operation not found for this connection.');
        }
        return { ...entry.operation };
    }
    cancel(owner, id) {
        const operation = this.get(owner, id);
        if (operation.status === 'running') {
            const entry = this.entries.get(id);
            entry.operation.status = 'cancelling';
            entry.controller.abort();
        }
        return this.get(owner, id);
    }
    dispose() { for (const entry of this.entries.values()) {
        entry.controller.abort();
    } }
}
exports.Operations = Operations;
//# sourceMappingURL=Operations.js.map