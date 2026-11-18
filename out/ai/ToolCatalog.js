"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.tools = void 0;
exports.validateTool = validateTool;
const ajv_provider_js_1 = require("@modelcontextprotocol/sdk/validation/ajv-provider.js");
const text = { type: 'string', minLength: 1, maxLength: 512 };
const revision = { type: 'integer', minimum: 1 };
const requestId = { ...text, description: 'Unique idempotency key for this requested change. Reuse only to retry the exact same request.' };
const step = (action, properties = {}, required = []) => ({ type: 'object', additionalProperties: false, properties: { action: { const: action, type: 'string' }, ...properties }, required: ['action', ...required] });
const steps = { type: 'array', maxItems: 8, items: { oneOf: [step('capture'), step('shake'), step('wait', { milliseconds: { type: 'integer', minimum: 50, maximum: 10000 } }, ['milliseconds']),
            step('face', { plane: { type: 'integer', minimum: 0, maximum: 5 } }, ['plane']), step('twist', { twistId: { type: 'integer', minimum: 0, maximum: 23 } }, ['twistId']),
            step('tap', { x: { type: 'number', minimum: 0, maximum: 1 }, y: { type: 'number', minimum: 0, maximum: 1 } }, ['x', 'y'])] } };
const definitions = [
    ['wowcube_list_agents', 'List provider-neutral specialist roles, workflow stage order, required access and limitations. Roles run in the connected assistant, not in a hosted model service.', {}, []],
    ['wowcube_get_agent', 'Read role instructions matched to this project SDK and connection access. Tool lists guide the assistant; native tools retain their own permissions.', { agentId: text }, ['agentId']],
    ['wowcube_start_workflow', 'Start a resumable create, modify or source-review workflow in extension workspace storage. Does not edit project files or launch a model. Create requires an existing Cubeapp scaffold. Read the orchestrator role first.',
        { goal: { type: 'string', minLength: 1, maxLength: 4000, pattern: '\\S' }, kind: { type: 'string', enum: ['create', 'modify', 'review'] }, requestId }, ['goal', 'kind', 'requestId']],
    ['wowcube_list_workflows', 'List workflows owned by this project and assistant, including stale SDK or file evidence.', {}, []],
    ['wowcube_get_workflow', 'Resume a workflow: inspect current revision, next role, reports, history summary and evidence that needs rechecking.', { workflowId: text }, ['workflowId']],
    ['wowcube_get_workflow_history', 'Read archived reports for an owned workflow, newest first. Use nextBeforeVersion to page backward. History preserves findings, evidence hashes and original SDK/role fingerprints, but never counts as current approval or guarantees old artifacts still exist.',
        { workflowId: text, beforeVersion: revision, limit: { type: 'integer', minimum: 1, maximum: 5, default: 1 } }, ['workflowId']],
    ['wowcube_reopen_workflow', 'Reopen a stage, archive its current/downstream reports and require new approvals. SDK or role changes require reopening the first stage. Changes workflow metadata only.',
        { workflowId: text, version: revision, stageId: text, reason: { type: 'string', minLength: 1, maxLength: 2000 } }, ['workflowId', 'version', 'stageId', 'reason']],
    ['wowcube_report_workflow_stage', 'Record actual stage results, findings and evidence using the current workflow revision. File evidence supports bounded text and binary assets; passing reviews require file evidence; create/modify verification requires a successful owned device package build after development. Use one final simulator-verification operation in the verifier report; describe earlier attempts in notes. No runtime success or independent review is inferred.',
        { workflowId: text, version: revision, stageId: text, verdict: { type: 'string', enum: ['passed', 'changes-requested', 'blocked', 'not-checked'] },
            summary: { type: 'string', minLength: 1, maxLength: 4000 }, reviewMode: { type: 'string', enum: ['self', 'independent', 'not-applicable'] },
            evidence: { type: 'array', maxItems: 30, items: { type: 'object', additionalProperties: false, properties: { kind: { type: 'string', enum: ['file', 'operation', 'note'] }, value: { type: 'string', minLength: 1, maxLength: 2000 } }, required: ['kind', 'value'] } },
            findings: { type: 'array', maxItems: 30, items: { type: 'object', additionalProperties: false, properties: { severity: { type: 'string', enum: ['critical', 'major', 'minor'] }, message: { type: 'string', minLength: 1, maxLength: 2000 } }, required: ['severity', 'message'] } } },
        ['workflowId', 'version', 'stageId', 'verdict', 'summary', 'reviewMode', 'evidence', 'findings']],
    ['wowcube_get_simulator_capabilities', 'Discover reviewed simulator verification support for the selected devkit/SDK and current platform. Read-only; no build or launch.', {}, []],
    ['wowcube_verify_simulator', 'Build the simulator using only the selected devkit and run a fresh owned instance for up to 60 runtime seconds. Captures initial/final views plus optional bounded actions, then stops only that process. Requires edit/build access. May open a simulator window. Does not deploy or certify gameplay. Poll its operation, then review captures.', { requestId, steps }, ['requestId']],
    ['wowcube_get_simulator_capture', 'Read a PNG from an owned completed simulator verification as an MCP image. Use only operation/capture IDs returned by verification. Does not launch, build or change the project.', { operationId: text, captureId: text }, ['operationId', 'captureId']],
    ['wowcube_get_project', 'Inspect the connected WOWCube project and live resource document. Call this first. Does not save, build, install or deploy.', {}, []],
    ['wowcube_list_reference_topics', 'List WOWCube reference topics for this connected project and the extension-selected SDK. Reports exact SDK applicability, manifest disagreements and unreviewed installations. Read-only; no settings are changed.', {}, []],
    ['wowcube_get_reference', 'Read an applicable WOWCube reference topic. Extension schemas/validators and the selected installed devkit are authoritative. SDK-specific references fail closed on mismatches or unknown versions; never substitute another SDK. No execution or edits.',
        { topicId: { type: 'string', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', minLength: 1, maxLength: 80 } }, ['topicId']],
    ['wowcube_check_project', 'Read-only project health check: SDK configuration, resource validation and missing sources. Does not compile or save.', {}, []],
    ['wowcube_list_resources', 'Read the live resource bundle, document revision, warnings and stable resource IDs. Does not save.', {}, []],
    ['wowcube_inspect_font', 'Inspect a font resource from the live bundle using the extension binary BMFont v3 parser and configured PNG atlas. Optionally check glyph coverage and authored advances for text. Read-only; binary files are never decoded as UTF-8. This does not prove rendered size or runtime behavior.', { resourceId: text, text: { type: 'string', maxLength: 256 } }, ['resourceId']],
    ['wowcube_check_environment', 'Check installed build prerequisites for the requested target. Runs version probes; installs nothing and does not build.', { target: { type: 'string', enum: ['simulator', 'device'] } }, ['target']],
    ['wowcube_apply_resource_changes', 'Apply an atomic resource change using the shared editor validation and undo path. The document remains unsaved. Requires project edit access. Preserve existing fields and IDs; read current revision first.',
        { version: revision, requestId, changes: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', additionalProperties: false,
                    properties: { action: { type: 'string', enum: ['create', 'update', 'remove'] }, id: text, resourceType: text, name: text, source: text,
                        values: { type: 'object' }, options: { type: 'object' } }, required: ['action'] } } }, ['version', 'requestId', 'changes']],
    ['wowcube_list_devices', 'List cached paired WOWCube devices, selected device and busy flags. Returns the last observed connection status and check timestamp; unknown means not checked in this session. Does not scan, pair or select a device.', {}, []],
    ['wowcube_scan_devices', 'Refresh paired-device discovery and connection status through the selected devkit loader. Includes bounded 15-second status checks, shared with the sidebar. Does not pair or upload. Returns an operation ID; poll wowcube_get_operation. Available with inspection access.', { requestId }, ['requestId']],
    ['wowcube_upload_package', 'Upload the package from a successful device build owned by this connection to an explicit paired device MAC. Two-phase confirmation in the assistant conversation: call without confirmationId to prepare details (no transfer), ask the user and wait, then call again with matching confirmationId, userConfirmed:true and a NEW requestId. No VS Code popup. Requires edit/build access. Confirmation expires after 15 minutes and is single-use. Rejects changed build inputs/packages/SDK. Optional launch defaults to false. Preparation returns status awaiting-user-confirmation (not an operation). Confirmed calls return an operation ID; poll until automatic post-upload connection recovery finishes (up to 75 seconds after transfer). Result distinguishes uploaded from connectionVerification; a verification timeout must not trigger another upload. Retries with the same requestId never upload twice. Cancellation may leave partial device changes.',
        { buildOperationId: text, deviceMac: { type: 'string', pattern: '^[0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5}$' }, launch: { type: 'boolean', default: false }, confirmationId: text, userConfirmed: { type: 'boolean', const: true }, requestId }, ['buildOperationId', 'deviceMac', 'requestId']],
    ['wowcube_build', 'Build resources, simulator, or a device package. Saves pending resource edits and runs project build tools. Device builds through this tool never upload or launch. Returns an operation ID; poll wowcube_get_operation.',
        { target: { type: 'string', enum: ['resources', 'simulator', 'device'] }, requestId }, ['target', 'requestId']],
    ['wowcube_get_operation', 'Read the state and captured output of an operation started by this connection.', { operationId: text }, ['operationId']],
    ['wowcube_cancel_operation', 'Cancel an owned build or simulator verification operation. Simulator cleanup stops only its owned process. Already saved edits or generated outputs remain. Poll its result for the final state.', { operationId: text }, ['operationId']]
];
exports.tools = definitions.map(([name, description, properties, required]) => ({ name, description,
    inputSchema: { type: 'object', properties, required: [...required], additionalProperties: false },
    annotations: { readOnlyHint: !['wowcube_apply_resource_changes', 'wowcube_build', 'wowcube_cancel_operation', 'wowcube_start_workflow', 'wowcube_report_workflow_stage', 'wowcube_reopen_workflow', 'wowcube_verify_simulator', 'wowcube_scan_devices', 'wowcube_upload_package'].includes(name),
        destructiveHint: ['wowcube_apply_resource_changes', 'wowcube_upload_package'].includes(name), openWorldHint: name === 'wowcube_upload_package' } }));
const validator = new ajv_provider_js_1.AjvJsonSchemaValidator();
const validators = new Map(exports.tools.map(tool => [tool.name, validator.getValidator(tool.inputSchema)]));
function validateTool(name, args) {
    const validate = validators.get(name);
    if (!validate) {
        throw new Error('Unknown WOWCube tool: ' + name);
    }
    const result = validate(args);
    if (!result.valid) {
        throw new Error('Invalid tool arguments: ' + result.errorMessage);
    }
    return result.data;
}
//# sourceMappingURL=ToolCatalog.js.map