import * as crypto from 'crypto';

export interface Operation
{
    id:string; owner:string; target:string;
    status:'running' | 'cancelling' | 'succeeded' | 'failed' | 'cancelled';
    output:string; result?:unknown; error?:string; startedAt:string; finishedAt?:string;
}

/** Retains bounded operation history and owns each operation's cancellation. */
export class Operations
{
    private entries = new Map<string,{operation:Operation; controller:AbortController}>();
    private active = new Set<string>();

    public start(owner:string, project:string, target:string, run:(signal:AbortSignal, output:(text:string) => void, id:string) => Promise<unknown>):Operation
    {
        if(this.active.has(project)) { throw new Error('An AI operation is already running for this project. Wait for it to finish.'); }
        if(this.entries.size >= 100)
        {
            const completed = [...this.entries].find(([, value]) => value.operation.finishedAt);
            if(!completed) { throw new Error('Too many active operations.'); }
            this.entries.delete(completed[0]);
        }
        const operation:Operation = {id:crypto.randomBytes(16).toString('hex'), owner, target, status:'running', output:'', startedAt:new Date().toISOString()};
        const controller = new AbortController();
        this.active.add(project);
        this.entries.set(operation.id, {operation, controller});
        void Promise.resolve().then(() => run(controller.signal, text => { operation.output = (operation.output+text).slice(-65536); }, operation.id))
            .then(result => { operation.result = result; operation.status = controller.signal.aborted ? 'cancelled' : 'succeeded'; }, error =>
            {
                operation.status = controller.signal.aborted ? 'cancelled' : 'failed';
                operation.error = error instanceof Error ? error.message : String(error);
            }).finally(() => { operation.finishedAt = new Date().toISOString(); this.active.delete(project); });
        return {...operation};
    }

    public get(owner:string, id:string):Operation
    {
        const entry = this.entries.get(id);
        if(!entry || entry.operation.owner !== owner) { throw new Error('Operation not found for this connection.'); }
        return {...entry.operation};
    }

    public cancel(owner:string, id:string):Operation
    {
        const operation = this.get(owner, id);
        if(operation.status === 'running')
        {
            const entry = this.entries.get(id)!;
            entry.operation.status = 'cancelling';
            entry.controller.abort();
        }
        return this.get(owner, id);
    }

    public dispose():void { for(const entry of this.entries.values()) { entry.controller.abort(); } }
}
