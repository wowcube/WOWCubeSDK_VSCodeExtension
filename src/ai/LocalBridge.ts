import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import {validateTool} from './ToolCatalog';

export interface BridgeConnection {project:string; client:string; descriptor:string; token:string;}

/** Private loopback RPC. MCP itself is served over stdio by McpStdio. */
export class LocalBridge
{
    private readonly runtimeSources = [__filename, path.join(__dirname,'ToolCatalog.js')].map(file => ({file, hash:this.sourceHash(file)}));
    private sourceHash(file:string):string | undefined
    {
        try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return; }
    }
    public async diagnostics(connection?:BridgeConnection):Promise<{active:boolean; runtimeCurrent:boolean}>
    {
        let active = !!connection && !!this.server?.listening && this.connections.get(connection.token) === connection;
        if(active && connection)
        {
            try
            {
                const value = JSON.parse(await fs.promises.readFile(connection.descriptor,'utf8'));
                active = value.pid === process.pid && value.port === this.port && value.token === connection.token && value.project === connection.project;
            }
            catch { active = false; }
        }
        return {active, runtimeCurrent:this.runtimeSources.every(source => !!source.hash && source.hash === this.sourceHash(source.file))};
    }
    private server?:http.Server;
    private connections = new Map<string,BridgeConnection>();
    private port = 0;
    private starting?:Promise<void>;

    constructor(private dispatch:(connection:BridgeConnection, name:string, args:Record<string,unknown>) => Promise<unknown>) {}

    public async start():Promise<void>
    {
        if(this.server) { return; }
        if(this.starting) { return this.starting; }
        this.starting = this.listen().finally(() => { this.starting = undefined; });
        return this.starting;
    }

    private async listen():Promise<void>
    {
        const server = http.createServer((request, response) => { void this.handle(request, response); });
        server.maxHeadersCount = 20;
        server.requestTimeout = 15000;
        server.headersTimeout = 10000;
        await new Promise<void>((resolve, reject) =>
        {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', () => { server.removeListener('error', reject); resolve(); });
        });
        server.on('error', () => {});
        this.server = server;
        this.port = (server.address() as {port:number}).port;
    }

    public async register(directory:string, project:string, client:string):Promise<BridgeConnection>
    {
        await this.start();
        const root = await fs.promises.realpath(project);
        const descriptor = path.join(directory, crypto.createHash('sha256').update(root+'\0'+client).digest('hex')+'.json');
        const current = [...this.connections.values()].find(value => value.descriptor === descriptor);
        if(current) { return current; }
        await fs.promises.mkdir(directory, {recursive:true, mode:0o700});
        try
        {
            const previous = JSON.parse(await fs.promises.readFile(descriptor, 'utf8'));
            if(previous.pid && previous.pid !== process.pid)
            {
                let alive = false;
                try { process.kill(previous.pid, 0); alive = true; } catch(error) { alive = (error as NodeJS.ErrnoException).code === 'EPERM'; }
                if(alive) { throw new Error('This project is already connected in another VS Code window. Close that connection before reconnecting here.'); }
            }
        }
        catch(error) { if((error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error; } }
        const connection = {project:root, client, descriptor, token:crypto.randomBytes(32).toString('hex')};
        const temporary = descriptor+'.'+crypto.randomBytes(8).toString('hex');
        try
        {
            await fs.promises.writeFile(temporary, JSON.stringify({port:this.port, token:connection.token, project:root, pid:process.pid}), {mode:0o600, flag:'wx'});
            await fs.promises.rename(temporary, descriptor);
        }
        finally { await fs.promises.unlink(temporary).catch(() => {}); }
        this.connections.set(connection.token, connection);
        return connection;
    }

    public async unregister(connection:BridgeConnection):Promise<void>
    {
        this.connections.delete(connection.token);
        await this.removeDescriptor(connection);
    }

    private async removeDescriptor(connection:BridgeConnection):Promise<void>
    {
        try
        {
            const current = JSON.parse(await fs.promises.readFile(connection.descriptor, 'utf8'));
            if(current.token === connection.token) { await fs.promises.unlink(connection.descriptor); }
        }
        catch { /* A removed descriptor is already disconnected. */ }
    }

    public async close():Promise<void>
    {
        const server = this.server;
        this.server = undefined;
        await Promise.all([...this.connections.values()].map(connection => this.removeDescriptor(connection)));
        this.connections.clear();
        if(server)
        {
            server.closeAllConnections();
            await new Promise<void>(resolve => server.close(() => resolve()));
        }
    }

    private async handle(request:http.IncomingMessage, response:http.ServerResponse):Promise<void>
    {
        const send = (status:number, value:unknown) =>
        {
            if(response.destroyed) { return; }
            let body = JSON.stringify(value);
            if(Buffer.byteLength(body) > 2*1024*1024) { status = 413; body = JSON.stringify({error:'Result is too large. Narrow the request.'}); }
            response.writeHead(status, {'content-type':'application/json', 'cache-control':'no-store'});
            response.end(body);
        };
        // Browser requests are never a supported route to this private bridge.
        if(request.headers.origin || request.method !== 'POST' || request.url !== '/tools') { send(403, {error:'Not an allowed bridge request.'}); return; }
        const auth = request.headers.authorization || '';
        const connection = this.connections.get(auth.startsWith('Bearer ') ? auth.slice(7) : '');
        if(!connection) { send(401, {error:'Connection is no longer active. Reconnect in WOWCube AI assistance.'}); return; }
        try
        {
            let size = 0;
            const chunks:Buffer[] = [];
            for await(const chunk of request)
            {
                size += chunk.length;
                if(size > 1024*1024) { send(413, {error:'Tool request exceeds 1 MiB.'}); request.resume(); return; }
                chunks.push(chunk);
            }
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if(!payload || typeof payload.name !== 'string') { throw new Error('A tool name is required.'); }
            const args = validateTool(payload.name, payload.arguments || {});
            send(200, await this.dispatch(connection, payload.name, args));
        }
        catch(error) { send(400, {error:error instanceof Error ? error.message : String(error)}); }
    }
}
