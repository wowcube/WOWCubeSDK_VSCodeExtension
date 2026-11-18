## AI assistance

The extension can connect **Codex** and **Claude Code** to the same WOWCube project tools.
Use the assistant's existing interface and account; this extension does not request a model
provider API key or install specialist agents. Requires local VS Code Desktop 1.101 or later.
Remote workspaces are not supported by this initial connection setup.

1. Open a Cubeapp project containing `wowcubeapp-build.json`.
2. In **AI assistance**, select **Connect assistant**, choose Codex or Claude Code,
   choose project access, and connect. New connections default to **Project edits and builds**.
   The command palette also provides **WOWCube SDK: Set up AI assistance**.
3. Open this same project in your assistant, allow its WOWCube connection when prompted,
   and describe your goal there. Reconnect the assistant's tools if it was already running.
   After CONNECT, a prominent message guides the remaining steps in the assistant. The page
   monitors setup automatically and confirms completion after successful WOWCube tool use.
   No repeated CONNECT/check button or specialist-role selection is required.

The sidebar displays saved connections and provides **Manage connection**. The page opens
with the saved assistant selected, its connection state, and its existing access. It records
last successful tool use separately from verification in the current VS Code session.
Connections are restored after reload; a previous success is not a claim about a new assistant chat.
Access changes and disconnect are available in the connection view. Installation help appears
only for an unconfigured assistant that was not detected. Checks run automatically on opening
saved connections and after connecting; pending connections are monitored while the page is visible. Configuration details remain under **Troubleshooting**.

Keep this project open in VS Code while using its tools. In a multi-folder workspace, open a
source file from the desired Cubeapp before opening AI assistance; management stays bound
to that project. The shared MCP instructions tell the assistant to choose and coordinate the
appropriate workflow, use the selected SDK's guidance, and ask for clarification in its own
conversation when needed. This is assistant guidance, not an extension-hosted model session.

Setup writes only the project's `.codex/config.toml` entry for Codex or `.mcp.json` entry for
Claude Code. Other servers/settings are preserved. Modified existing `wowcube` entries and
unsaved configuration edits are preserved and require manual review. Disconnect revokes the
live connection even when a modified configuration entry cannot be removed automatically.
The generated launch paths are machine-specific; reconnect when moving a project to another
computer. Unmodified managed entries are refreshed after extension installation-path changes.
Private connection credentials remain in extension storage and are not written into the project.

The tools available to both assistants are:

| Tool | Purpose |
| --- | --- |
| `wowcube_get_project` | Inspect project/SDK configuration and resource state; verify the connection. |
| `wowcube_check_project` | Validate resource definitions and report missing sources without saving/building. |
| `wowcube_get_simulator_capabilities` | Discover reviewed support for the selected devkit/SDK and platform. |
| `wowcube_verify_simulator` | Build/launch only the selected devkit simulator, run bounded actions/captures, then stop its owned process. Poll the operation. |
| `wowcube_get_simulator_capture` | Retrieve an owned capture as an MCP image, checked against its saved hash. |
| `wowcube_inspect_font` | Read a live font resource with the shared binary BMFont v3/PNG parser; check glyph coverage and authored advances for optional text without saving or building. |
| `wowcube_list_resources` | Read the live bundle, revision, stable IDs and warnings, including unsaved document edits. |
| `wowcube_check_environment` | Check simulator or device build prerequisites; install nothing. |
| `wowcube_apply_resource_changes` | Apply atomic create/update/remove operations with revision checks and normal undo. |
| `wowcube_build` | Build resources, the simulator executable, or a device package. |
| `wowcube_get_operation` | Read build/runtime status, captured output and verification artifact metadata. |
| `wowcube_cancel_operation` | Cancel an owned build or simulator verification operation. |

Device tools are shared by every MCP client:

| Tool | Purpose |
| --- | --- |
| `wowcube_list_devices` | Read cached paired devices, selected device and busy flags. Connection status is the latest timestamped observation; unknown means not yet checked in this session. |
| `wowcube_scan_devices` | Refresh paired-device discovery and await bounded connection checks through the shared devkit loader; poll its operation. Does not pair or select devices. |
| `wowcube_upload_package` | Upload an owned successful device build to an explicit paired-device MAC, after explicit confirmation in the assistant conversation. Optional `launch` defaults to false. |

Build with `wowcube_build(target: "device")`, poll success, then call
`wowcube_upload_package` with its build operation ID, explicit target MAC and a fresh
request ID. This first call **does not upload**: it returns `awaiting-user-confirmation`,
exact project/SDK/package/size/hash/device/launch details and a `confirmationId` valid for
15 minutes. The assistant must show those details, ask the user in its own conversation
and wait for an explicit answer. With multiple connected devices it must always ask which
device to use, even if one is selected. Declining sends nothing; no VS Code popup is shown.

After approval, repeat the same build/device/launch with that `confirmationId`,
`userConfirmed: true` and a **new requestId**, then poll the returned operation ID.
The confirmation is bound to that connection and exact prepared action, is single-use,
and expires. Reusing the same confirmed request ID returns its prior operation rather
than transferring again. The server revalidates package/input hashes, SDK, ownership and
access; the connected assistant is responsible for obtaining actual user consent. The
confirmation fields record the assistant’s assertion of consent, not an independently
verified transcript. Native client tool-approval policies remain separate and may still
prompt. Edit/build access is required for upload; inspection access permits discovery.
Never fabricate consent or use native UI/terminal deployment to skip the conversation.
Device builds record package hashes and input fingerprints; changed inputs, package or SDK
require a new build. The loader reads a private snapshot of the confirmed bytes. Discovery
and deployment share existing UI implementations, busy locks and platform paths. Operations
report progress/errors and support cancellation; cancelling a transfer cannot roll back
partial device changes. After transfer, the same upload operation automatically waits five seconds for the target
to settle, then retries bounded connection checks for up to 75 seconds total. It holds the
device busy and shows Connecting while recovery is active; intermediate failed checks do
not leave the sidebar disconnected. On success it publishes Connected with a fresh check
timestamp. No follow-up scan is required. The result keeps `uploaded: true` separate from
`connectionVerification.status` (`connected`, `timed-out`, or `cancelled`). A verification
timeout does not mean transfer failed and must not cause an automatic re-upload. Cancellation
after transfer cannot undo it. Transfer/launch acknowledgement is not hardware gameplay verification.

Resource edits remain unsaved. Builds save pending resource changes and may regenerate packed
assets and headers. A device-package build through MCP **never uploads or launches** on a cube.
Hardware upload is a separate, explicitly confirmed MCP operation; palette generation remains in Resource Studio. Selected-devkit simulator verification is available through the bounded verification tools. Source editing remains
with the assistant's existing editor tools. Resource creation uses existing palettes or raw-color
sprites; create/regenerate palettes in Resource Studio.

Inspection access blocks resource mutations and builds through WOWCube tools. Access settings
apply to these tools; the assistant's own file/terminal tools retain their separately configured
permissions. Requests are confined to the connected, trusted project. Build cancellation does
not roll back saved edits or generated files. Operation history and request deduplication are
kept for the current extension session; after a reload, inspect current state before repeating
an unfinished change.

For another MCP client, reuse the `wowcube` stdio command/arguments/environment from the generated
connection file. It uses the same tools without a new model-provider integration. Client-specific
setup adapters live separately from the shared tool schemas and project operations.

**Connection diagnostics:** CONNECT saves the project connection and runs diagnostics.
The prominent message explains the remaining assistant-side steps and updates automatically. Checks distinguish the exact project folder,
owned connection settings, the VS Code bridge, changed runtime files, launcher files,
client configuration loading and actual assistant verification. Results remain visible next
in Troubleshooting, with the exact project folder shown in the connection instructions.
The connection is verified after the assistant successfully calls `wowcube_get_project`.

The first client-specific diagnostic adapter is Codex. When a detected Codex executable is
available, the extension starts a bounded `codex app-server` process and sends only
`initialize`, `initialized`, and read-only `config/read` for this project. It does not start
an agent/thread or call project tools. It checks whether Codex enables the exact project
configuration layer and expected WOWCube entry, including disabled/overridden entries and
filters that exclude `wowcube_get_project`. A trust blocker includes a settings-file action
and a project-specific example to review; trust/configuration is never changed automatically.
Raw configuration, credentials, stderr and provider error text are not sent to the webview.
Timeouts, unsupported client responses, or a missing CLI produce an unconfirmed result,
not a false success. Existing IDE-only connections remain usable without installing a CLI.

A configuration diagnostic cannot inspect the primary folder or tool cache of an existing
Codex desktop chat. It explicitly reports that limit and asks for verification through an
actual project inspection. It does not infer sign-in or mark the assistant verified.
The shared report/check model and bridge checks are independent of the client; additional
clients can supply their own effective-configuration adapter. Specialist workflows use the shared devkit role catalog.

**Claude Code in VS Code:** the same project `.mcp.json`, connection identity, access controls,
SDK knowledge and role workflow also serve the official `anthropic.claude-code` extension.
When it is detected, AI Assistance shows instructions for the Claude Code panel in VS Code;
when both desktop and extension are installed, either can use the same connection. Start a
new conversation on the exact connected project folder and approve WOWCube if prompted.
Use `/mcp` in Claude’s panel to inspect/reconnect the server when needed. The extension bundles
its runtime; a separate CLI installation is not required. Detection of an installed extension
does not guarantee it is enabled, signed in or approved. Verification records successful
use of the shared Claude Code connection; it does not identify the desktop/IDE interface.
See [Claude Code in VS Code](https://code.claude.com/docs/en/vs-code#connect-to-external-tools-with-mcp).

**Claude desktop (Code tab):** select Claude Code and press CONNECT. The extension writes
only the project’s `.mcp.json`; it preserves unrelated servers and leaves regular Chat’s
`claude_desktop_config.json` unchanged. Open Claude’s Code tab and start a **local session**
on the exact folder displayed by the extension. Use that original folder, rather than an
isolated worktree or cloud environment: the bridge is pinned to the open VS Code project.
Allow project access and the WOWCube server when Claude prompts, then ask:
“Use the WOWCube tools to inspect this project.” Keep the project open in VS Code.
A previously open session may need a new local session to load the saved configuration.
The status updates automatically after a successful tool call.

No separate Claude CLI, VS Code Claude extension or provider API key is needed for this
Code-tab connection. The Claude account must have Code access; a “Get Claude Code” screen
must be resolved in Claude before a session can use the tools. Detection reports installation,
not sign-in, entitlement or approval. Claude diagnostics check the shared saved entry,
bridge and launcher; they do not claim to resolve effective Claude settings, managed policies,
server precedence or session permissions. Conflicting client settings can still prevent loading.

Claude receives the same MCP instructions, SDK-selected devkit knowledge and specialist
workflow tools as Codex. The assistant selects roles automatically and asks questions in its
own conversation. No duplicate knowledge, role definitions or provider-specific model runner
is added to the extension. See [Claude’s desktop configuration reference](https://code.claude.com/docs/en/desktop#shared-configuration).

The shared MCP bridge also provides **SDK-dependent reference knowledge**:
`wowcube_list_reference_topics` discovers available topics and `wowcube_get_reference`
accepts a `topicId`. The initial library has ten topics, covering project/resource contracts,
troubleshooting, verification, API availability, synchronized state, rendering/fonts,
audio/saves, and builds/the devkit simulator. Both tools are read-only and work with
inspection access in Codex, Claude Code, or another MCP client.

References use exact profiles for **0.98** and **0.100**. Each SDK topic checks SHA-256
fingerprints of its reviewed installed devkit sources and returns provenance and authority
file paths. Unknown SDK versions, missing/modified source files, and disagreements between
the extension's SDK selector and the manifest's `sdkVersion` are reported explicitly;
SDK-specific content is withheld instead of borrowing another version's guidance.
The current resource and C build paths use the extension SDK selector. Lookup reads that
selection without repairing settings, changing versions, saving files or starting processes.
The next request picks up selection changes. Shared extension-contract guidance remains
available when its own cited sources match. `wowcube_get_project` includes this knowledge
context and the reference-tool names.

The extension schema/validators and selected installed devkit remain authoritative. Only
the simulator supplied with that devkit is covered. Source checks are not a runtime test;
no custom simulator patches, model-provider APIs or paid
services are introduced. Knowledge and role definitions are distributed with the **WOWCube Development Kit**, not the extension package. Profile authoring instructions are in `<devkit>/knowledge/README.md`; maintainer checks are described below.

Development checks: `npm run test:ai` verifies installation detection, wizard actions, connection configuration, SDK stdio
handshakes, exact SDK knowledge selection, source-drift checks, project isolation, edit permissions, stale revisions, and cancellation. These local
protocol tests do not require signing in or spending model credits. The optional
`src/test/aiSetupBrowser.test.js` suite uses Playwright (like the existing browser suites)
to check the rendered wizard, access selection, inline feedback and responsive layout.
Actual Codex/Claude account
and UI flows still require a manual smoke test on each supported platform.

### Devkit AI content release validation

These steps are for maintainers working in an extension source checkout with its development dependencies installed. End users and connected assistants do not need this repository or its test runner. The installed extension loads `agents/` and `knowledge/` directly from the configured devkit.

Before shipping an updated devkit AI distribution:

1. Keep the agent catalog schema compatible with the extension loader and use supported role, tool and reference-topic IDs. Changed role definitions invalidate workflow definition fingerprints and require replanning.
2. Review knowledge against the exact SDK and extension files being released. Record reviewed digests only after reviewing changes; do not automatically accept source drift. Extension citations must target files included in the installed extension package, not development-only source or test files.
3. From the extension repository root, run the full AI suite against the candidate devkit containing SDK 0.98 and 0.100:

   ```sh
   WOWCUBE_TEST_DEVKIT='/path/to/candidate/WOWCube Development Kit' npm run test:ai
   ```

   On Windows PowerShell, use:

   ```powershell
   $env:WOWCUBE_TEST_DEVKIT = 'C:\path\to\candidate\WOWCube Development Kit'
   npm run test:ai
   Remove-Item Env:WOWCUBE_TEST_DEVKIT
   ```

   `WOWCUBE_TEST_DEVKIT` is a test-only environment variable identifying the candidate distribution. The suite compiles the extension and adds installed-content checks: all reference topics for both versions, selected simulator source profiles, and agent tool/topic compatibility. A focused knowledge check after compilation is:

   ```sh
   WOWCUBE_TEST_DEVKIT='/path/to/candidate/WOWCube Development Kit' node src/test/aiKnowledge.test.js
   ```

   Installed-content checks read the candidate devkit; they do not build an application, start its simulator, call a model provider or upload to a device. Runtime build, simulator and provider UI smoke tests are separate release checks.
4. Audit distributed `agents/` and `knowledge/` content for machine-specific absolute paths, development checkout requirements and symlinks outside the distribution. Verify loading from a different installation directory with the installed extension's package files. Original-repository paths retained as attribution must not become runtime dependencies.
5. For reviewed UTF-8 authority sources, retain the original byte `sha256` and optionally record `sha256Lf` after replacing CRLF with LF. Check the original reviewed digest before adding a text digest. Do not refresh hashes blindly to accept changed code. Binary assets, build packages, captures and workflow file evidence retain exact byte hashing.

#### Windows validation status and release gate

`aiPortability.test.js` runs on the host OS and checks real temporary-folder loading with spaces/Unicode, BOM/CRLF catalogs, both SDK profiles, explicit source-text line-ending equivalence, strict legacy/binary handling and rejection of source drift. It exercises drive/UNC/separator rules using Node's Windows path implementation even on macOS. Knowledge confinement fixtures use directory junctions on Windows rather than privileged file symlinks. These are portability checks, not evidence of a Windows end-to-end run.

Still required on a real Windows machine before claiming platform parity:

- Run the AI suite against the packaged Windows devkit for SDK 0.98 and 0.100, including the portability and junction-confinement tests. With `WOWCUBE_TEST_DEVKIT` set, the portability suite also relocates all actual reference topics and checks BOM/CRLF loading for both SDK versions. Verify configured paths with spaces/Unicode and the installer-discovered root; confirm source fingerprints and actual installed-package citations.
- Test Codex and Claude Code connections, role discovery and planning/implementation/review with SDK switching. Verify native project paths, evidence ownership and reload/resume behavior.
- Build device packages with Windows prerequisites and run the selected devkit's simulator: capture retrieval, tap/twist/shake behavior, app identity, cancellation and child-process cleanup. The existing `aiSimulator.test.js` process fixture still skips on Windows; its schema checks are not a substitute for this test.
- Scan paired devices and test chat-confirmed upload, automatic post-upload recovery and stable sidebar statuses. Verify the native Windows loader and Bluetooth stack; mocked tests do not establish this.
- Confirm that LF/CRLF packaging differences are accepted only for reviewed text entries and real source changes remain blocked. Windows-specific SDK source differences beyond line endings need separately reviewed profiles; do not approve them by rewriting hashes.


### Specialist roles and resumable workflows

Describe your goal directly in the connected assistant. Shared server and project-tool instructions direct it to choose and coordinate specialist roles automatically, resume an applicable workflow, and ask for clarification in the assistant conversation when needed. There is no role picker or workflow prompt-copying UI. Create works inside an existing project scaffolded with New Cubeapp Wizard. Implementation requires **Project edits and builds** access; inspection access supports review and planning.

The extension serves the same role definitions to every MCP client: orchestrator, game designer, technical planner, art director, resource integration specialist, developer/fixer, requirements reviewer, SDK reviewer and verifier. Definitions live in `<devkit>/agents/catalog.json`; reference content lives in `<devkit>/knowledge` with exact SDK variants in `knowledge/sdk/<version>`. The root comes from `Configuration.getSDKSelection()` using the existing configured or platform-discovered devkit location, and child paths use native path joins. Neither folder is bundled with the extension. There is no extension-content fallback or implicit content installation; missing devkit AI content is reported explicitly while ordinary project inspection remains usable. This adapts the useful role responsibilities from the Claude skills without importing their manifests, scripts, simulator or provider configuration. Roles retrieve the current SDK 0.98/0.100 knowledge; the extension and selected installed devkit remain authoritative. Unknown or conflicting SDK selections block SDK-dependent stages.

The connected assistant executes roles sequentially, or delegates using its own capabilities when available and authorized. The extension does not start model sessions, charge a provider API, provide a native code editor/image generator, or guarantee independent reviewers. Role tool lists are guidance; MCP access checks still apply, and native assistant tools retain their own permissions. A self-review must be labelled as such.

Use `wowcube_list_agents` / `wowcube_get_agent` for role instructions and `wowcube_start_workflow` / `wowcube_list_workflows` / `wowcube_get_workflow` for runs. `wowcube_report_workflow_stage` records evidence and findings; `wowcube_reopen_workflow` resets an affected stage and all downstream reports. Metadata is persisted in VS Code workspace storage, scoped to the canonical project and client, with revision checks and idempotent start requests. It does not implicitly create project files. There is a limit of 30 stored runs per project/client; prefer resuming existing work.

Passing developer/reviewer reports require project-file evidence, which is confined to the project and hashed from live VS Code text documents (including unsaved edits) or saved binary bytes, with a 32 MiB per-file limit. Fonts and PNG atlases are accepted directly as file evidence; binary hashes are prefixed `sha256-bytes:`. Existing text hash formats are retained. Use `wowcube_inspect_font` for binary font inspection instead of decoding .fnt files as UTF-8. Authored advances are not a rendered-size or visual test. Changed or unavailable resource integration/implementation/review evidence requires rechecking (earlier planning evidence records the inputs); SDK or role-definition changes require reopening the first stage. Critical/major findings cannot pass. For create/modify, final verification requires owned successful device-package and selected-devkit simulator-verification operations started after implementation; build operations are started explicitly and do not deploy. Review workflows do not require a build. Passing completion is labelled **completed with limitations**: source-file coverage, narrative claims and review independence remain assistant-reported, and simulator playtesting/hardware testing are not implied. Only the simulator bundled with the selected devkit is applicable; bounded simulator startup, explicit actions and captures are exposed, while hardware transfer is a separate confirmed operation and does not establish gameplay correctness. Visual/gameplay correctness is limited to the checks actually performed and reviewed.


Simulator verification is provider-neutral. `wowcube_verify_simulator` builds from the selector’s exact SDK, checks reviewed control/build sources, rejects custom executable/debugger overrides, and validates its build provenance and application identity. It uses a new process and requested loopback port only; existing simulators are neither scanned nor controlled. Optional steps (maximum eight) are wait (50–10000 ms), face (0–5), twist (0–23), shake, normalized window tap, and capture. Initial/final window captures are automatic. Runtime is capped at 60 seconds after building; cleanup is confirmed before success. It may briefly show a simulator window. Cancellation uses the owned operation and does not kill processes by name.

Results include input/executable hashes, SDK provenance, commands/replies and PNG captures in extension storage. Capture retrieval checks ownership and hashes and returns MCP images; capture metadata remains available after reload. The verifier must inspect images before visual claims and report untested behavior. A successful launch/acknowledgement is not a gameplay assertion. Source inputs must be saved; normal resource saves/generated outputs still occur through the existing build path. Input or selected-SDK changes invalidate evidence. Current profiles cover SDK 0.98/0.100; unsupported or changed sources fail closed. No devkit sources are modified. Source-only review workflows do not require launching a simulator.

Verifier reports retain one final simulator-verification operation as typed evidence; record earlier attempts/capture IDs in notes. Longer waits are supported within the same 60-second overall runtime bound.


### Workflow report history

Reopening a stage archives its report and affected downstream reports before clearing their current approvals. SDK/role replanning archives all current reports before replacing the stage layout. Replacing a blocked or changes-requested report also preserves the prior result. Each archive records the workflow revision, time, reason, original SDK context and definition fingerprint, and exact reports with their findings/evidence hashes. Archives are append-only in workspace storage and retain the existing project/client ownership boundary.

`wowcube_get_workflow` and list responses expose a history summary. Read full snapshots with `wowcube_get_workflow_history` (newest first, default one entry, maximum five per call); pass `nextBeforeVersion` as `beforeVersion` for older entries. Archived evidence never satisfies current stages and is not rehashed as part of current workflow status. History does not retain expired build-operation state or deleted capture files. Existing workflows without history remain readable and start preserving reports on their next reopen/replacement; previously discarded reports cannot be reconstructed. Reads do not change revisions. Failed/stale mutations do not append history.
