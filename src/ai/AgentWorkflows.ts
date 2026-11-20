import * as vscode from 'vscode';
import * as crypto from 'crypto';
import {AgentCatalog, AgentDefinitions} from './AgentCatalog';
import {fingerprint} from './ConnectionConfig';
import {Operation} from './Operations';
import {SimulatorResult, SimulatorInput} from './SimulatorVerification';

interface Evidence {kind:'file'|'operation'|'note'; value:string; hash?:string; target?:string; simulatorInputs?:SimulatorInput[]; simulatorSources?:unknown;}
interface Report {verdict:'passed'|'changes-requested'|'blocked'|'not-checked'; summary:string; evidence:Evidence[];
    findings:{severity:'critical'|'major'|'minor'; message:string}[]; reviewMode:'self'|'independent'|'not-applicable'; at:string;}
interface Stage {id:string; report?:Report;}
interface HistoryEntry {workflowVersion:number; archivedAt:string; cause:'stage-reopened'|'workflow-replanned'|'report-replaced';
    stageId:string; reason:string; sdk:unknown; sdkFingerprint:string; definitionFingerprint:string; stages:Stage[];}
interface Run {id:string; requestId:string; requestFingerprint:string; goal:string; kind:'create'|'modify'|'review';
    version:number; startedAt:string; updatedAt:string; sdk:unknown; sdkFingerprint:string; definitionFingerprint:string;
    stages:Stage[]; history?:HistoryEntry[]; reopened?:{stageId:string; reason:string; at:string};}
interface Dependencies {catalog:AgentCatalog; sdk:() => Promise<{supported:boolean; reason?:string}>;
    fileHash:(relative:string) => Promise<string>; simulatorProfile?:() => Promise<{sources:unknown}>; operation:(id:string) => Operation; canEdit:() => boolean;}

/** Workflow metadata lives in VS Code workspace storage, never in source files. Roles are executed by the connected assistant. */
export class AgentWorkflows
{
    private queue:Promise<unknown> = Promise.resolve();
    constructor(private state:vscode.Memento) {}

    public execute(owner:string, name:string, args:Record<string,unknown>, deps:Dependencies):Promise<unknown>
    {
        // Serialize reads and writes, including concurrent retries, to avoid losing revisions.
        const pending = this.queue.then(() => this.executeLocked(owner,name,args,deps));
        this.queue = pending.catch(() => {});
        return pending;
    }

    private async executeLocked(owner:string, name:string, args:Record<string,unknown>, deps:Dependencies):Promise<unknown>
    {
        if(!this.state) { throw new Error('Workflow storage is unavailable in this extension host.'); }
        const key = 'ai.workflows.v1.'+fingerprint(owner);
        const runs = JSON.parse(JSON.stringify(this.state.get<Run[]>(key,[]))) as Run[];
        const catalog = await deps.catalog.load();
        const sdk = await deps.sdk(), sdkHash = fingerprint(sdk), definitionHash = fingerprint(catalog);
        if(name === 'wowcube_list_workflows')
        {
            return {workflows:await Promise.all(runs.map(async run => ({id:run.id,goal:run.goal,kind:run.kind,version:run.version,
                ...await this.status(run,sdkHash,definitionHash,deps),history:this.historySummary(run),updatedAt:run.updatedAt}))), limitations:catalog.limitations};
        }
        if(name === 'wowcube_start_workflow')
        {
            const hash = fingerprint({goal:args.goal,kind:args.kind});
            const previous = runs.find(run => run.requestId === args.requestId);
            if(previous)
            {
                if(previous.requestFingerprint !== hash) { throw new Error('This requestId was already used with different workflow arguments.'); }
                return this.view(previous,catalog,sdkHash,definitionHash,deps);
            }
            if(runs.length >= 30) { throw new Error('This connection reached its limit of 30 stored workflows. Resume an existing workflow.'); }
            const kind = args.kind as Run['kind'], now = new Date().toISOString();
            const run:Run = {id:crypto.randomBytes(16).toString('hex'),requestId:args.requestId as string,requestFingerprint:hash,
                goal:args.goal as string,kind,version:1,startedAt:now,updatedAt:now,sdk,sdkFingerprint:sdkHash,definitionFingerprint:definitionHash,
                stages:catalog.workflows[kind].map(id => ({id}))};
            runs.push(run); await this.state.update(key,runs);
            return this.view(run,catalog,sdkHash,definitionHash,deps);
        }
        const run = runs.find(run => run.id === args.workflowId);
        if(!run) { throw new Error('Workflow not found for this project and assistant.'); }
        if(name === 'wowcube_get_workflow') { return this.view(run,catalog,sdkHash,definitionHash,deps); }
        if(name === 'wowcube_get_workflow_history')
        {
            const entries = (run.history || []).filter(entry => args.beforeVersion === undefined || entry.workflowVersion < (args.beforeVersion as number))
                .slice().reverse();
            const page = entries.slice(0,(args.limit as number | undefined) ?? 1);
            return {workflowId:run.id,version:run.version,history:this.historySummary(run),entries:page,
                nextBeforeVersion:entries.length > page.length ? page[page.length-1].workflowVersion : undefined,
                historical:true,usableAsCurrentApproval:false,
                scope:'Recorded past reports and hashes, not revalidated files, retained operation artifacts or current stage approval.'};
        }
        if(args.version !== run.version) { throw new Error('Workflow revision changed. Read wowcube_get_workflow before retrying.'); }
        const index = run.stages.findIndex(stage => stage.id === args.stageId);
        if(index < 0) { throw new Error('Stage does not belong to this workflow.'); }
        if(name === 'wowcube_reopen_workflow')
        {
            const changed = sdkHash !== run.sdkFingerprint || definitionHash !== run.definitionFingerprint;
            if(changed && index !== 0) { throw new Error('SDK or role definitions changed. Reopen the first stage to replan for the current selection.'); }
            if(index > 0 && run.stages.slice(0,index).some(stage => stage.report?.verdict !== 'passed'))
            { throw new Error('Reopen the first incomplete stage or an earlier completed stage.'); }
            this.archive(run,changed ? 'workflow-replanned' : 'stage-reopened',args.stageId as string,args.reason as string,changed ? run.stages : run.stages.slice(index));
            if(changed)
            {
                run.stages = catalog.workflows[run.kind].map(id => ({id}));
                run.sdk = sdk; run.sdkFingerprint = sdkHash; run.definitionFingerprint = definitionHash;
            }
            else { run.stages.slice(index).forEach(stage => { delete stage.report; }); }
            run.reopened = {stageId:run.stages[index].id,reason:args.reason as string,at:new Date().toISOString()};
        }
        else if(name === 'wowcube_report_workflow_stage')
        {
            const current = await this.status(run,sdkHash,definitionHash,deps);
            if(current.needsRecheck.length) { throw new Error('Workflow needs rechecking: '+current.needsRecheck.join('; ')+'. Reopen the affected stage (first stage for SDK/definition changes).'); }
            const next = run.stages.findIndex(stage => stage.report?.verdict !== 'passed');
            if(index !== next) { throw new Error('Report the current stage: '+(run.stages[next]?.id || 'workflow already complete; reopen to change it')+'.'); }
            const definition = catalog.agents.find(agent => agent.id === args.stageId)!;
            if(args.verdict === 'passed')
            {
                if(definition.requiresEdit && !deps.canEdit()) { throw new Error('This stage requires project edit access. Planning and review remain available.'); }
                if(definition.requiresSdk && !sdk.supported) { throw new Error(sdk.reason || 'SDK-specific guidance is unavailable.'); }
            }
            const report:Report = {verdict:args.verdict as Report['verdict'],summary:args.summary as string,
                findings:args.findings as Report['findings'],reviewMode:args.reviewMode as Report['reviewMode'],evidence:[],at:new Date().toISOString()};
            if(report.verdict === 'passed' && report.findings.some(finding => finding.severity !== 'minor'))
            { throw new Error('Resolve critical and major findings before passing a stage.'); }
            if(definition.id.endsWith('reviewer') && report.reviewMode === 'not-applicable') { throw new Error('Review stages must disclose self or independent review. Independence is assistant-reported, not verified by the extension.'); }
            const unique = new Set<string>(); let simulatorReports = 0;
            for(const item of args.evidence as Evidence[])
            {
                const key = item.kind+'\0'+item.value;
                if(unique.has(key)) { throw new Error('Duplicate workflow evidence is not accepted.'); } unique.add(key);
                if(item.kind === 'file') { report.evidence.push({...item,hash:await deps.fileHash(item.value)}); }
                else if(item.kind === 'operation')
                {
                    const op = deps.operation(item.value);
                    const latest = run.stages.find(stage => stage.id === 'developer')?.report?.at || run.reopened?.at || run.startedAt;
                    if(op.status !== 'succeeded' || op.startedAt < latest) { throw new Error('Build evidence must be an owned successful operation started after the implementation stage or workflow start.'); }
                    if(op.target === 'simulator-verification')
                    {
                        if(definition.id !== 'verifier' || ++simulatorReports > 1) { throw new Error('Include one final simulator verification operation in the verifier report only.'); }
                        const result = op.result as SimulatorResult | undefined;
                        if(result?.kind !== 'devkit-simulator-v1' || !result.cleanupConfirmed || !result.captures.length || result.sdkFingerprint !== sdkHash) { throw new Error('Simulator evidence must be an owned completed verification for this SDK with captures and confirmed cleanup.'); }
                        if(!deps.simulatorProfile || fingerprint((await deps.simulatorProfile()).sources) !== fingerprint(result.sources)) { throw new Error('Simulator authority sources changed after verification.'); }
                        for(const input of result.inputs) { if(await deps.fileHash(input.path) !== input.hash) { throw new Error('Simulator inputs changed after verification: '+input.path); } }
                        report.evidence.push({...item,target:op.target,simulatorInputs:result.inputs,simulatorSources:result.sources});
                    }
                    else { report.evidence.push({...item,target:op.target}); }
                }
                else { report.evidence.push(item); }
            }
            if(report.verdict === 'passed' && !report.evidence.length) { throw new Error('A passing report requires evidence.'); }
            if(report.verdict === 'passed' && ['developer','requirements-reviewer','sdk-reviewer'].includes(definition.id) && !report.evidence.some(item => item.kind === 'file'))
            { throw new Error('This stage requires actual project file evidence.'); }
            if(report.verdict === 'passed' && definition.id === 'verifier' && run.kind !== 'review' && !report.evidence.some(item => item.kind === 'operation' && item.target === 'device'))
            { throw new Error('Verification requires a successful device package build after implementation. A package build does not deploy or prove runtime behavior.'); }
            if(report.verdict === 'passed' && definition.id === 'verifier' && run.kind !== 'review' && !report.evidence.some(item => item.kind === 'operation' && item.target === 'simulator-verification'))
            { throw new Error('Verification also requires a successful selected-devkit simulator verification after implementation. Review its captures and report behavior not checked.'); }
            this.archive(run,'report-replaced',args.stageId as string,'A new report superseded the previous result for this stage.',[run.stages[index]]);
            run.stages[index].report = report;
        }
        else { throw new Error('Unsupported workflow tool.'); }
        run.version++; run.updatedAt = new Date().toISOString();
        await this.state.update(key,runs);
        return this.view(run,catalog,sdkHash,definitionHash,deps);
    }

    private archive(run:Run,cause:HistoryEntry['cause'],stageId:string,reason:string,stages:Stage[])
    {
        const reports = stages.filter(stage => stage.report);
        if(!reports.length) { return; }
        const entry:HistoryEntry = {workflowVersion:run.version,archivedAt:new Date().toISOString(),cause,stageId,reason,
            sdk:run.sdk,sdkFingerprint:run.sdkFingerprint,definitionFingerprint:run.definitionFingerprint,stages:reports};
        // Preserve exact old reports/evidence before any stage, SDK or definition is replaced.
        (run.history ||= []).push(JSON.parse(JSON.stringify(entry)) as HistoryEntry);
    }

    private historySummary(run:Run)
    {
        const entries = run.history || [];
        return {entries:entries.length,reports:entries.reduce((count,entry) => count+entry.stages.length,0),
            lastArchivedAt:entries[entries.length-1]?.archivedAt,tool:'wowcube_get_workflow_history'};
    }

    private async status(run:Run,sdkHash:string,definitionHash:string,deps:Dependencies)
    {
        const needsRecheck:string[] = [];
        if(run.sdkFingerprint !== sdkHash) { needsRecheck.push('SDK selection or installed authority sources changed'); }
        if(run.definitionFingerprint !== definitionHash) { needsRecheck.push('role definitions changed'); }
        for(const stage of run.stages)
        {
            // Design/planning evidence describes inputs; implementation is expected to change those inputs.
            // Resource integration, implementation and review/verification evidence assert the current resulting state.
            if(stage.report?.verdict !== 'passed' || !['asset-builder','developer','requirements-reviewer','sdk-reviewer','verifier'].includes(stage.id)) { continue; }
            for(const evidence of stage.report.evidence.filter(item => item.simulatorSources !== undefined))
            {
                try { if(deps.simulatorProfile && fingerprint((await deps.simulatorProfile()).sources) === fingerprint(evidence.simulatorSources)) { continue; } } catch { /* profile/source drift invalidates evidence */ }
                needsRecheck.push(stage.id+': simulator authority sources changed or unavailable');
            }
            for(const input of stage.report.evidence.flatMap(item => item.simulatorInputs || []))
            {
                try { if(await deps.fileHash(input.path) === input.hash) { continue; } } catch { /* unavailable input requires rechecking */ }
                needsRecheck.push(stage.id+': simulator input changed or unavailable: '+input.path);
            }
            for(const item of stage.report.evidence.filter(item => item.kind === 'file'))
            {
                try { if(await deps.fileHash(item.value) === item.hash) { continue; } } catch { /* Missing/escaped evidence requires review too. */ }
                needsRecheck.push(stage.id+': file changed or unavailable: '+item.value);
            }
        }
        const next = run.stages.find(stage => stage.report?.verdict !== 'passed');
        return {status:needsRecheck.length ? 'needs-recheck' : !next ? 'completed-with-limitations' : next.report?.verdict || 'in-progress',
            nextStage:next?.id,needsRecheck};
    }
    private async view(run:Run,catalog:AgentDefinitions,sdkHash:string,definitionHash:string,deps:Dependencies)
    {
        const {history,...current} = run;
        return {...current,history:this.historySummary(run),...await this.status(run,sdkHash,definitionHash,deps),execution:'connected-assistant',limitations:catalog.limitations,
            verificationScope:run.kind === 'review' ? 'Source review only; no build or runtime success is implied.' : 'Source review, device package build and selected-devkit simulator runtime/captures. Visual and gameplay coverage is limited to reported checks; hardware deployment remains unverified.',
            nextAction:'Read the current role with wowcube_get_agent, perform its work, then report evidence. For changes-requested/blocked, fix the cause and retry or reopen an earlier stage. Use wowcube_get_workflow after a lost response. Read previous reports through wowcube_get_workflow_history; history is context, never current approval.',
            evidenceTrust:'File hashes and owned successful operations are checked. Summaries, findings, completeness of file lists, and review independence are assistant-reported. Native assistant tools follow their own permissions.'};
    }
}
