# WOWCube SDK VisualStudio Code Extension README

This extension is designed for WOWCube cubeapp application developers. It simplifies WOWCube device content management and makes overall process of development of the apps more enjoyable.

## Pre-requisites

 WOWCube Development Kit version 1.0.8 or later must be installed on the computer and can be downloaded from https://wowcube.com/devkit

## Features

* New Cubeapp application wizard
* Cubeapp application compiler and builder
* Automatic install and run on selected WOWCube device
* Automatic install and run on WOWCube Emulator 
* Paired WOWCube device detection
* WOWCube device basic information display
* Installed cubeapp applications management
* Installed cubeapp data management
* Built-in WOWCube Development Kit updater  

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
| `wowcube_list_devices` | Read cached paired devices, selected device and busy flags. Connection status is explicitly unknown. |
| `wowcube_scan_devices` | Refresh paired-device discovery through the same devkit loader as the sidebar; poll its operation. Does not pair or select devices. |
| `wowcube_upload_package` | Upload an owned successful device build to an explicit paired-device MAC, after a fresh modal VS Code confirmation. Optional `launch` defaults to false. |

Build with `wowcube_build(target: "device")`, poll success, then pass its operation ID,
target MAC and a fresh request ID to `wowcube_upload_package`. Edit/build access is required
for upload; inspection access permits listing and discovery. The confirmation shows the
project, SDK, package, size, SHA-256, device and whether launch is requested. Declining sends
nothing. There is no tool argument to bypass approval. The assistant must not click approval
or use native UI/terminal deployment as a workaround. A request ID deduplicates upload retries.
Device builds record package hashes and input fingerprints; changed inputs, package or SDK
require a new build. The loader reads a private snapshot of the confirmed bytes. Discovery
and deployment share existing UI implementations, busy locks and platform paths. Operations
report progress/errors and support cancellation; cancelling a transfer cannot roll back
partial device changes. Transfer/launch acknowledgement is not hardware gameplay verification.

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
services are introduced. Knowledge and role definitions are distributed with the **WOWCube Development Kit**, not the extension package. Authoring instructions are in `<devkit>/knowledge/README.md`.

Development checks: `npm run test:ai` verifies installation detection, wizard actions, connection configuration, SDK stdio
handshakes, exact SDK knowledge selection, source-drift checks, project isolation, edit permissions, stale revisions, and cancellation. These local
protocol tests do not require signing in or spending model credits. The optional
`src/test/aiSetupBrowser.test.js` suite uses Playwright (like the existing browser suites)
to check the rendered wizard, access selection, inline feedback and responsive layout.
Actual Codex/Claude account
and UI flows still require a manual smoke test on each supported platform.

## Resource Studio

Use **WOWCube SDK: Open Resource Studio** in the command palette or **Open Resource Studio**
in the Explorer context menu for a project file or folder. The command creates
`wowcubeapp-resources.json` at the selected workspace folder's root if it does not exist.
Opening that JSON file directly uses the Resource Studio custom editor. Use **Edit JSON**
or **Reopen Editor With → Text Editor** to edit the underlying document.

The Workspace layout contains a resource list, visual preview, and property inspector.
Supported resource types are palettes, sprites, and maps:

* Palettes are generated from sprites with `sdk/tools/palette-builder` (`palette-builder.exe`
  on Windows). The tool produces `#RRGGBBAA` colors quantized to RGB565+A5.
  They have editable RGB/RGBA colors and an optional transparent color index.
  They cannot be created as standalone resources.
* Sprites reference source images and shared palettes by stable resource IDs. They have
  an authored-pixel pivot (`null` means center) and an optional collider. The inspector
  provides Full size, Blend, Group, Type and Tags. Number and Frame duration remain hidden
  for static sprites until animation resources are implemented. The inspector and visual
  editor scroll independently and retain their positions across edits. Manage groups,
  types and tags contains creation and deletion; definitions are stored in bundle registries. Deleting
  entries clears affected sprite assignments in one document edit. Entries in use or
  deletions that shift constants require confirmation showing the changed constants.
* Source and indexed previews support zoom up to 128×, Shift + mouse-wheel zoom centered at the
  cursor and click/drag pivot placement.
  Indexed preview assigns source pixels to the nearest generated RGB palette entry,
  then displays that index using the editable palette; it does not modify the source.
  Space + click an image pixel in indexed mode to select its palette entry without moving
  the pivot. Picking respects zoom and scrolling.

When registering a sprite, choose an existing palette, generate a new palette, or select
**RGB565 — no palette**. RGB565 bypasses palette-builder, supports only Opaque blend, uses Plain
encoding by default, and offers optional Floyd–Steinberg dithering. Select Color Key in
Encoding to choose a transparent color using the color picker or #RRGGBB field, with a
threshold from 0 to 255. The RGB565 preview applies the SDK renderer's quantized-channel
comparison: red/blue tolerance is the threshold and green tolerance is twice that.
Plain and RLE encodings have no transparency. RGB565 offers both alongside Color Key. Switching an existing sprite to RGB565 clears
its palette reference and leaves the palette available for other sprites.

For a new palette, enter its name and color limit (default 256).
The default name is `<resource_name>_palette`, with the resource prefix shortened when
needed to fit the 23-character name limit. Canceling adds nothing.
For later sprites, choose an existing palette or generate a new one. Choosing an existing
palette regenerates it from every assigned sprite, including the new one. Changing a
sprite's source or palette assignment also regenerates its destination palette.
Choose **Generate a new palette…** in an existing sprite's Palette selector to create
and assign `<resource_name>_palette` with a 256-color limit, using just that sprite's source.
If the name already exists, enter a unique name; canceling leaves the assignment unchanged.
Changing a palette's size regenerates it from all assigned source images; individual
colors remain editable without changing the size. Regeneration replaces manual color edits.
The sprite view shows palette swatches and editing controls in two columns below the
preview. Select a swatch and edit its hex RGB/RGBA value or drag the RGBA sliders.
Edits snap to RGB565+A5 precision, matching palette-builder output.
Slider input redraws the indexed sprite immediately; committed edits and completed
rebuilds update the same sprite view. Alpha and Additive previews match source pixels
against the generated RGBA palette and use each edited palette entry's alpha directly;
the optional transparent color index forces that entry transparent.
Generated `mappingColors` are stored separately from the editable `colors`, so manual
color edits preserve pixel indices across redraws and reopening. **Rebuild palette**
regenerates both arrays.

The editor allows any integer palette size from 2 to 256. At most 64 palettes are
allowed, including unused palettes; creating a 65th palette is blocked. The tool may produce fewer
entries when the images have
fewer unique colors. The model stores the requested limit in `colorCount` separately from
the generated `colors`. Both the color limit and mapping colors are required.
Generation uses a temporary input list and output JSON, then removes both. Tool errors,
missing source images, or concurrent document edits leave the bundle unchanged. Configure
the SDK path in Development Kit Settings; the tool is resolved from that SDK's tools folder.

Add any number of project folders in **Source files**. Discovery is recursive and does
not register resources automatically. Removing a source folder or a resource leaves
physical files intact. Missing sources are shown without removing their definitions.
Source paths are relative to the JSON file's containing folder; no fixed asset directory
is required. Source browsing is limited to 5000 entries per refresh, skips symbolic
links, and excludes `.git`, `.vscode`, and `node_modules`. Sprite previews support
PNG files up to 240×240 pixels. Non-fullsize sprites over 120 pixels in either dimension
show a warning because the runtime doubles their size. Additive blended sprites cannot
use FULLSIZE mode: the engine will not draw them, and the editor shows a warning.

All definitions live in one versioned JSON document. Document edits participate in
VS Code save, undo, redo, and recovery. **SAVE CHANGES** and the normal Save command
save the bundle. Palette deletion is blocked until dependent sprites are reassigned.
Palette-mode sprites require a palette; RGB565 and ARGB6666 sprites do not. Bundles now use
`schemaVersion: 2`; version 1 bundles are not migrated or supported. To start again, move
the old bundle aside and use Open Resource Studio to create a new one.
ARGB6666 is available as **ARGB6666 — color + alpha**, using JSON value `rgb6666`.
It supports Plain and RLE encoding (RLE by default), with **Embedded alpha** as its
only blend. Existing `compression: null` means RLE. Dithering affects RGB only; source
alpha is truncated to six bits without dithering. Sprite, map and animation previews
share the same conversion. Changing color modes clears obsolete palette and Color Key
settings. BUMP, DUDV and REFL remain hidden, unsupported model stubs. BG is available through Show advanced blend options.
Runtime Multiply/Add/Subtract/Screen/Hue tint operations are separate from resource
compositing and are not persisted or automatically applied by this resource model.
Unknown resource types and additional
JSON properties are preserved. Resource compilation uses the SDK's `resource-builder` CLI.

Pivot fields use source pixels and snap to half-pixels. Nine pivot presets include
Reset to center. Click/drag places the pivot; Shift allows placement outside the image.
With the canvas focused, arrow keys nudge 0.5 pixels and Shift + arrows nudge 5 pixels.
The inspector displays the derived runtime pivot separately from preview zoom.
Out-of-image pivots remain editable and show V-009. Numeric pivot fields require
half-pixel values; collider fields require finite, nonnegative numbers and the box must
stay within the source image. Dragging and keyboard resizing stop at its edges. Enabling the collider starts
with a box covering the source image. Drag its four blue square corner handles to adjust
it; fields and the overlay update while dragging, with one document edit on release.
Arrow keys adjust a focused handle by 0.5 pixels (Shift: 5). Disabling the collider
resets x, y, width and height to zero. Resource names must use a-z, 0-9
and underscores, be unique, contain at most 23 characters, and avoid reserved names.
New names are normalized from filenames. Validation also enforces registry capacities
(255 groups/types, 32 tags), palette capacity (64 palettes), shared alpha/opaque
compatibility, frame durations, Number limits and valid PNG headers/dimensions.
Encoding-dependent compilation checks are handled by `resource-builder`.

### Simulator debugging

In the project settings editor, **Advanced settings** contains **Show periodic
performance and diagnostic counters in the simulator log**. Checking it sets
`simulatorDebug.macos.env.WOWCUBE_SIM_METRICS` and the matching Windows
`environment` entry to `"1"`; clearing it sets both to `"0"`. Use **SAVE** to persist
the change. Other simulator options and environment variables are preserved.

New Octavios projects use a portable `wowcube-simulator` launch entry. On F5, the
extension resolves it in memory to `lldb-dap` on macOS or `cppvsdbg` on Windows,
then runs the existing simulator pre-launch build task. If the debugger extension
is missing, an **Install** action offers **LLDB DAP**
(`llvm-vs-code-extensions.lldb-dap`) on macOS or **C/C++** (`ms-vscode.cpptools`)
on Windows. Installation requires choosing that action; start debugging again
after it finishes. Generated projects omit these debugger extensions from static
workspace recommendations.

LLDB DAP does **not** bundle the `lldb-dap` executable. A successful SDK or VS Code
extension installation does not establish that this separate dependency is available.
Full Xcode is not required: with Homebrew installed, run `brew install lldb`, then
start debugging again. Apple Command Line Tools are still required to compile the
simulator, but may not include this adapter.

Before a macOS debug launch, the extension checks the selected Apple toolchain,
`wowsdk.buildTools.paths`, `PATH`, and standard Apple Silicon/Intel Homebrew LLDB
and LLVM directories. The discovered path is used for that launch without changing
settings. Explicit `debugAdapterExecutable`, `lldb-dap.executable-path`, and remote
adapter configurations are left to LLDB DAP. For a custom installation, set
`lldb-dap.executable-path` to the full executable path, such as
`/opt/homebrew/opt/lldb/bin/lldb-dap` (Apple Silicon) or
`/usr/local/opt/lldb/bin/lldb-dap` (Intel). If discovery fails, the launch stops with
installation instructions before the pre-launch build.

Platform parameters live in `wowcubeapp-build.json` under `simulatorDebug.macos`
and `simulatorDebug.windows`. The wizard generates both sections. For example:

```json
"simulatorDebug": {
  "macos": {
    "type": "lldb-dap",
    "program": "${workspaceFolder}/app_example/bin/app_${workspaceFolderBasename}",
    "cwd": "${workspaceFolder}/app_example/bin",
    "args": [],
    "stopOnEntry": false,
    "disableASLR": false,
    "enableAutoVariableSummaries": false
  },
  "windows": {
    "type": "cppvsdbg",
    "program": "${workspaceFolder}/app_example/bin/app_${workspaceFolderBasename}.exe",
    "cwd": "${workspaceFolder}/app_example/bin",
    "args": [],
    "stopAtEntry": false,
    "environment": [],
    "console": "integratedTerminal"
  }
}
```

The resolver reads the current platform's section on each launch, before VS Code
substitutes variables. These parameters override corresponding launch entry values;
the launch name, request, and pre-launch task remain controlled by the launch entry.
Older manifests without the section retain the previous defaults and launch overrides.
Existing native launch entries with both the name and pre-launch task
`Build and Debug with WOWCube OcvatiOS Simulator` are also resolved in memory.
Resolving a launch does not rewrite either JSON file. A build manifest with
`appFolder` is required.

Simulator and device builds automatically reset `CMakeCache.txt` and `CMakeFiles`
when the cached SDK source directory or build directory location changes. Matching
caches are retained for incremental builds. This allows SDK upgrades without manually
clearing the CMake cache.

### Building resources

Saving `wowcubeapp-resources.json`, from Resource Studio or the text editor, compiles
changed resources and refreshes the configured IDs header automatically.
Simulator and device builds await resource compilation before compiling app source code.

Before building, the extension checks the prerequisites for the selected target:

- Device: CMake 3.13+, Ninja, and the complete `arm-none-eabi` GCC toolchain.
- macOS simulator: CMake 3.20+, Ninja, Apple Command Line Tools/macOS SDK, and SDL3 development files.
- Windows simulator: Visual Studio C++ Build Tools and the Windows SDK, as required by the SDK's `build_sim.cmd`.

Missing, incompatible, or unusable tools stop the build with a message explaining what to install or repair. The extension does not launch an installer or install tools. Resource-only builds do not require these prerequisites.

Tools are discovered on `PATH`, in common installation directories, and in the SDK tools directory. For custom installations, add their directories to the machine-specific `wowsdk.buildTools.paths` setting. The resolved tool directories are passed to builds without changing the system `PATH`. After installing or repairing prerequisites, run the build again to recheck them.


After a successful device build, the extension uploads the generated `.oct` package to the device selected in WOWCube Devices and, after upload succeeds, refreshes the installed application list and sends a separate launch command using the matching entry’s GUIDs. The entry is matched against `metadata.application.guid1` and `guid2` from the build manifest. If the uploaded application is not listed yet, the extension retries the application-list refresh up to five times, waiting two seconds before each retry. It launches as soon as the matching application appears; the package is uploaded only once. Upload and launch progress appear in Output. If no device is selected, the device is busy, or deployment fails, the task reports that compilation succeeded but deployment failed. Simulator and resource-only builds do not upload.
The **build resources** task runs the same step independently. It saves pending changes
to `wowcubeapp-resources.json` and invokes `sdk/tools/resource-builder`
(`resource-builder.exe` on Windows), passing the workspace's `wowcubeapp-build.json`.
The tool generates packed assets, `index.bin`, and the IDs header in the configured
app folder. Output and warnings appear in **WOWCube SDK** Output.

Resources compile on the first build and whenever the saved resource JSON content differs
from the last successful resource build. The SHA-256 cache also includes the builder
executable, build manifest, referenced sprite PNGs, font definitions/atlases and sounds.
External source edits trigger recompilation; timestamp-only changes and unrelated files
do not. The successful hash persists across restarts. Projects without a resource JSON
skip this step. Failed generation or changed inputs during compilation stop the app
build and do not update the successful hash.

### Maps

Open **Maps** and use **Add resource** to create a cube map. The left library lists
registered sprites. Add the same sprite repeatedly to create independent placements.
Drag sprites on the map, or edit their face-relative X/Y pivot coordinates. Placement
is unrestricted, including gaps and areas outside the net. The outliner is ordered
topmost to bottommost; drag rows or use its stacking buttons to change draw order.
The outliner and selected-placement parameters have separate scrollable panes.
Each placement has a lock toggle: locked sprites remain visible but cannot be selected,
moved, edited, reordered, or deleted until unlocked. Locks are saved as editor view
state for each map and do not change the resource JSON or exported runtime flags.

Net geometry, Background, and Side markers are below the map. Screen size, inner gap,
face-edge gap, frame, and padding are independent. Positions are stored as a face ID
and engine coordinates, so geometry changes preserve device-space placement. At the
default screen size 120, FULLSIZE sprites use 50% of their source dimensions and other
sprites use 100%, including the corresponding pivot offset. Geometry controls also
scale these sizes appropriately when screen size changes. The six stored `~side0`
through `~side5` entries stay at their face centers even when their dots are hidden.
Background images are project-relative files selected through a native file picker.

The map uses the same Fit / 0.5×–128× zoom, Shift-wheel zoom (including horizontal
wheel events), ordinary scrolling, and vertical resize behavior as the sprite preview.
Map view settings and scroll positions are retained independently of sprite previews.
Placement edits keep the map canvas and converted textures alive. Texture loads are
shared through a bounded cache keyed by source revision and rendering settings; drag
redraws are coalesced per animation frame and skip offscreen sprites.
Sprite/palette edits are reflected when the map is redrawn; deleting a referenced
sprite is blocked until its map placements are removed or reassigned.

Map authoring is implemented here. The currently installed `resource-builder` exports
sprites and palettes only and reports maps as skipped; exporting map records requires
a map-capable compiler using the contract in `resource-json-model.txt`.

### Fonts

Open **Fonts** and choose **+ Add new font**. Select a binary BMFont v3 `.fnt`
file inside the project. The PNG atlas is resolved from the page reference stored
in that file, which can differ from its basename. Missing or mismatched atlases
can be replaced explicitly; **Choose PNG atlas…** also allows correcting a valid
but incorrectly referenced image. The editor never rewrites the source files.
Only one unpacked PNG page is supported. Atlas dimensions must match the `.fnt`;
the atlas may exceed the static sprite limit, while each glyph is limited to
240×240 pixels. Characters 32–127 are supported and `n` (110) is required.
Unsupported characters are reported and excluded from the supported glyph set.

Each font occupies one unique engine slot (1–3), with a uniform FULLSIZE setting
and alpha blend. FULLSIZE is enabled by default when importing a font. Choose an existing alpha-compatible palette or generate one
(default: 32 colors, adjustable from 2 to 256). Sharing with opaque artwork is
blocked. Generated glyph names `font_<slot>_<five-digit-character-code>` are
reserved against resource and animation names.

Text preview, Glyph grid and Atlas modes use the current indexed palette.
Click a glyph to inspect its bounds, offsets and advance. Sample text, alignment,
guides, background and multiplicative RGB565 tint affect only the preview.
Text layout uses BMFont offsets/advances and line height without kerning; spaces and missing
characters advance by the width of `n`. Runtime layout conversion remains part
of the font exporter. The preview has the shared Fit / 0.5×–128× zoom,
Shift-wheel zoom, ordinary wheel scrolling and vertical resize handle.

Fonts compile through `resource-builder` into the ordinary glyph sprite assets
used by the engine. The compiler generates glyph IDs and converts BMFont offsets,
advances and line height into the runtime layout fields.

### Sounds

Open **Sounds** and choose **+ Add sounds…**, drop audio files onto the view, or
use **+ Add sound** beside an unregistered audio source in **Source files**.
A single import review supports multiple files, editable proposed names,
per-file diagnostics and excluding individual files. External files require an
explicit **Copy into project folder…** action. Sources are never moved or renamed.

Sources support PCM WAV (8/16/24-bit), 32-bit floating-point WAV, mono or stereo,
and MP3. OGG and FLAC are currently reported as unsupported. MP3 analysis uses
[mpg123-decoder](https://github.com/eshaz/wasm-audio-decoders/tree/main/src/mpg123-decoder),
which runs in the extension host without a system audio converter.
The default preview averages channels to mono and resamples to 22,050 Hz;
it is labelled **Approximate** because MP3 encoding artefacts are not included.
**Original** plays the source for comparison. Only one preview plays at a time.
Waveforms and peak meters describe the converted mono signal.

The inspector supports renaming, revealing and replacing sources, and confirmed
deletion of a record while keeping its source file. It displays source properties,
estimated device size and plain-language diagnostics. The 64 KB device limit is a
build error; above 48 KB shows a warning. Silence uses a −60 dBFS threshold.
Duplicate source confirmations are stored in VS Code workspace state, keyed to
the source path and resource IDs; no confirmation fields are added to the JSON.
Renaming may require updating app code that references `SND_<name>`.

Each new sound record contains only `id`, `name`, `type:"sound"` and `source`.
Derived audio data is transient, and future fields remain preserved. Sound
semantic errors can be saved and corrected in the editor, but block builds.
Sound names additionally exclude Windows device names, `none`/`last`, all
`font_<digits>_<five digits>` names, and resource/animation identifiers.

Sounds compile through `resource-builder` into device-format MP3 files and
generated `SND_<name>` IDs. Sources already in the exact device format can be
copied by the compiler; other sources require the `ffmpeg` executable beside
`resource-builder` in the SDK tools folder. The editor does not write converted
assets, IDs headers, or changes to `wowcubeapp-build.json`.

### Adding resource types

Register a model descriptor in `src/ResourceBundle.ts` using `ResourceTypes.register`.
It provides the type name, label, defaults (`create`), validation, and references
(`getReferences`, used to protect deletions). Then register its webview descriptor in
`media/resourcetypes.js` using `ResourceStudioTypes.register`: section, label, icon,
summary, inspector, preview, change handler, and optional preview mounting/cleanup,
creation fields, and creation validation. The editor derives its sections and type
picker from these registries. Extend `schemas/wowcubeapp-resources.schema.json` to provide
raw JSON completion and validation for the new type.
Set `canCreate:false` on model/UI descriptors for types created indirectly. Resource types
that use shared palettes provide `getPaletteSource(resource)` in the model descriptor to
participate in automatic palette generation.

Run `npm run test:resources` for model, webview handler, and provider tests without
starting an Extension Host. Press F5 to launch the extension for a full UI check.
`src/test/fontBrowser.test.js`, `src/test/sequenceBrowser.test.js` and
`src/test/mapBrowser.test.js` additionally exercises the real editor in Chromium when
Playwright is available; set `WOWCUBE_BROWSER` to a Chromium executable if necessary.

## Extension Settings

This extension contributes the next settings:

* `wowsdk.conf.wizard`: a folder that has been used for new project generation last time
* `wowsdk.conf.wowsdkpath`: a path to installed WOWCube SDK
* `wowsdk.conf.wowsdkversion"`: a version of WOWCube SDK that will be used
* `wwowsdk.conf.currentdevice`: selected WOWCube device
* `wowsdk.conf.detecteddevices`: a list of paired WOWCube devices
* `wowsdk.conf.loggingmode`: current mode of retrieval of application logs over bluetooth connection
* `wowsdk.conf.autocheckforupdates`: a flag that indicates whether auto-check for updates is turned on or off


## Third-party Components

* Model Context Protocol TypeScript SDK — MIT license.
* smol-toml — BSD-3-Clause license.

This extension uses syntax colorization for both the output/debug/extensions pane and *.log files.

**Note: If you are using other extensions that colorize the output panel, it could override and disable colorization!**

https://code.visualstudio.com/docs/customization/colorizer


## Known Issues

Although the extension can be used on Linux, it provides limited functionality and DOES NOT support any bluetooth-related features. 

## Release Notes

### 2.5.5
* Fixed the inability to use nested folders in С++ project structure

### 2.5.4
* Improved file validation for Ad-Hoc sharing
* Improved management of cubeapps

### 2.5.4
* Improved file validation for Ad-Hoc sharing
* Improved management of cubeapps

### 2.5.3
* Minor UI tweaks

### 2.5.2
* Minor UI tweaks

### 2.5.1
* Improved support for unicode character-containing project names

### 2.5.0
* Added generation of icons with an abbreviated project name when creating a new cubeapp

### 2.4.7
* Fix for incorrect documents database indexing after changing the SDK version

### 2.4.6
* Bugfix

### 2.4.5
* Support for WOWCube SDK 6.2

### 2.4.4
* Support for WOWCube SDK 6.1
* Experimental support for building Rust projects with WASI
* Minor UI tweaks

### 2.4.3
* Bugfix

### 2.4.2
* Minor UI tweaks
* Experimental support for building C++ project with WASI 

### 2.4.1
* Experimental support for building C++ project with WASI 

### 2.4.0
* Search over documentation and examples
* Some UI improvements

### 2.3.1
* Experimental support for Rust language (Windows and Mac)

### 2.3.0
* Experimental support for Rust language (Windows only)

### 2.2.5
* Fix for incorrect logging mode selection

### 2.2.4
* Minor UI tweaks

### 2.2.3
* Fix for incorrect installing of C++ Compiler support package on certain verions of Windows

### 2.2.1
* Improved compilation errors handling for Pawn

### 2.2.0
* SDK Version 6.0 support
* Minor bug fixes and improvements 

### 2.1.11
* Improved console output

### 2.1.10
* Improved handling of initial configuration of the extension
* Fix for incorrect rendering of additional C++ project include directories

### 2.1.9
* Fix for extension startup issues

### 2.1.8
* Option for toggling automatic checks for available updates

### 2.1.7
* Improved validation of cubeapp version value

### 2.1.6
* Fixed CPP documentation navigation bug
* Support for long cubapp names 

### 2.1.5
* Minor changes in order to support SDK Version 5.1

### 2.1.4
* Removed debug information from pawn cublets built for WOWCube emulator
* Ad-hoc descriptions are now saved to project file

### 2.1.3
* Ability to receive logs from all modules

### 2.1.2
* GFX + splash screen project template is added

### 2.1.1
* WOWCube store domain name tweak 

### 2.1.0
* Ability to receive real-time application logs from cubeapps running on WOWCube device via bluetooth 

### 2.0.7
### 2.0.6
* Minor UI tweaks

### 2.0.5
* Minor bugfix

### 2.0.4
* GFX Engine sample projects
* Minor tweaks

### 2.0.3
* GFX Engine

### 2.0.2
* Improved terminal output

### 2.0.1
* OSX bugfix

### 2.0.0
* C++ compiler support for building cubeapp applications
* External tools management
* Minor bugfix

### 1.20.2
* Regression bugfix

### 1.20.1
* Minor bugfix for correct badge assignment

### 1.20.0
* Minor UI tweaks

### 1.19.0
* Ability to clear cubeapp local data
* Support for embedded images in example projects documentation
* Imporved handling of sound assets
* Minor bugfixes

### 1.18.2
* Minor bugfix

### 1.18.1
* Minor change in updater output

### 1.18.0
* Support for icon background image file setting
* Support for Cubeapp application badge setting
* Improved compatibility with earlier formats of project file
* Improved handling of Cubeapp project file settings

### 1.17.2
* Improved handling of Cubeapp project file settings

### 1.17.1
* Windows compatibility fix

### 1.17.0
* Improved handling of Cubeapp project file settings

### 1.16.0
* Improved support for WOWCube Development Kit updates checker

### 1.15.0
* Improved support for WOWCube Development Kit updates checker
* The size of a cubeapp is not limited anymore
* Compilation of cubeapps for running on emulator is now done with full debug information and dynamic checking

### 1.14.0
* Added user interface for project assets management
* Added support for WOWCube Development Kit updates checker

### 1.13.0
* Added 'SDK Files' section to Documentation & Code Examples
* Pawn project folder names are changed

### 1.12.0
* Bugfix 

### 1.11.0
* Improved new project templates support for different versions of WOWCubeSDK 

### 1.10.0
* Added visual editor for cubeapp project file 

### 1.9.0
* Improved management and handling of versions of WOWCubeSD

### 1.8.0
* Improved fetching for device general information 

### 1.7.0
* Added Ad-Hoc cubeapp file sharing 

### 1.6.0
* New WOWCube Development Kit bluetooth bridging app support

### 1.5.3
* Bugfixes

### 1.5.2
* Improved document scrolling

### 1.5.0
* WOWCube Development Kit support
* Minor bugfixes and improvements

### 1.4.0
* Added support for versioned examples and documentation 
* Added support for new SDK folders structure
* Minor bugfixes and improvements

### 1.3.0
* Added WOWCube SDK version selection support
* Improved support for custom pathes defined in wowcube-build file

### 1.2.2
* Fix for 'No task to run on cube' issue
* Bluetooth loader response parsing is slightly improved

### 1.2.0
* Introduced new "Run Cubeapp" feature

### 1.1.0
* Introduced new "Upload CUB File to Device" feature
* Added WOWCube SDK path validation
* Minor UI tweaks and fixes

### 1.0.0
* Production build

### 0.9.9
* Fixed for inclusion of local .inc files on Windows

### 0.9.8
* Fixed for WOWCube emulator executable path on Linux

### 0.9.7
* Changes to support WOWCube SDK 2.3.4-alpha5
* Fixed filenames inconsistency for case-sensitive file systems
* Fixed backslash character support in path names
* Improved handling of new project creation failure
* Minor UI improvements and bugfixes
* Minor changes for better compatibility with Linux

### 0.9.5
* Added output and log colorization
* Fixed virtual terminal - related bug

### 0.9.4
### 0.9.3
### 0.9.2
* Minor UI changed

### 0.9.1
* Second release candidate for internal testing
* Improved syncronization of views
* Minor UI changed

### 0.9.0
* Release candidate for internal testing


### Raw-format simulator regression tests

The optional macOS/Linux host test builds real sprite/animation assets with the installed
resource builder, then exercises the installed SDK's simulator renderer under AddressSanitizer
and UndefinedBehaviorSanitizer. It checks 1,600 Plain/RLE comparisons across ARGB6666 and
RGB565, both source frame sizes, 1x/2x rendering, four rotations, clipping, flips and runtime
transparency. It also checks fully transparent, partial-alpha and opaque ARGB6666 pixels,
and that RGB565 RLE retains opaque black.

Set `WOWCUBE_SDK_C` to the SDK's versioned `c` directory, `WOWCUBE_ENGINE_TESTS` to the
engine source checkout's `tests` directory (which provides `oct_test_shim.h`), and
`WOWCUBE_RESOURCE_BUILDER` to the installed resource-builder executable. Then run
`npm run test:simulator-formats`. This is a headless renderer test, not a Windows GUI or
physical-device test. `src/test/rawSimulatorFixture.js <temporary-directory>` also creates
a gallery app for the interactive simulator, with Plain/RLE pairs, two animation frame
sizes, different hold times, rotation and an ARGB6666 runtime-transparency cycle.

### Specialist roles and resumable workflows

Describe your goal directly in the connected assistant. Shared server and project-tool instructions direct it to choose and coordinate specialist roles automatically, resume an applicable workflow, and ask for clarification in the assistant conversation when needed. There is no role picker or workflow prompt-copying UI. Create works inside an existing project scaffolded with New Cubeapp Wizard. Implementation requires **Project edits and builds** access; inspection access supports review and planning.

The extension serves the same role definitions to every MCP client: orchestrator, game designer, technical planner, art director, resource integration specialist, developer/fixer, requirements reviewer, SDK reviewer and verifier. Definitions live in `<devkit>/agents/catalog.json`; reference content lives in `<devkit>/knowledge` with exact SDK variants in `knowledge/sdk/<version>`. The root comes from `Configuration.getSDKSelection()` using the existing configured or platform-discovered devkit location, and child paths use native path joins. Neither folder is bundled with the extension. There is no extension-content fallback or implicit content installation; missing devkit AI content is reported explicitly while ordinary project inspection remains usable. This adapts the useful role responsibilities from the Claude skills without importing their manifests, scripts, simulator or provider configuration. Roles retrieve the current SDK 0.98/0.100 knowledge; the extension and selected installed devkit remain authoritative. Unknown or conflicting SDK selections block SDK-dependent stages.

The connected assistant executes roles sequentially, or delegates using its own capabilities when available and authorized. The extension does not start model sessions, charge a provider API, provide a native code editor/image generator, or guarantee independent reviewers. Role tool lists are guidance; MCP access checks still apply, and native assistant tools retain their own permissions. A self-review must be labelled as such.

Use `wowcube_list_agents` / `wowcube_get_agent` for role instructions and `wowcube_start_workflow` / `wowcube_list_workflows` / `wowcube_get_workflow` for runs. `wowcube_report_workflow_stage` records evidence and findings; `wowcube_reopen_workflow` resets an affected stage and all downstream reports. Metadata is persisted in VS Code workspace storage, scoped to the canonical project and client, with revision checks and idempotent start requests. It does not implicitly create project files. There is a limit of 30 stored runs per project/client; prefer resuming existing work.

Passing developer/reviewer reports require project-file evidence, which is confined to the project and hashed from live VS Code text documents (including unsaved edits) or saved binary bytes, with a 32 MiB per-file limit. Fonts and PNG atlases are accepted directly as file evidence; binary hashes are prefixed `sha256-bytes:`. Existing text hash formats are retained. Use `wowcube_inspect_font` for binary font inspection instead of decoding .fnt files as UTF-8. Authored advances are not a rendered-size or visual test. Changed or unavailable resource integration/implementation/review evidence requires rechecking (earlier planning evidence records the inputs); SDK or role-definition changes require reopening the first stage. Critical/major findings cannot pass. For create/modify, final verification requires owned successful device-package and selected-devkit simulator-verification operations started after implementation; build operations are started explicitly and do not deploy. Review workflows do not require a build. Passing completion is labelled **completed with limitations**: source-file coverage, narrative claims and review independence remain assistant-reported, and simulator playtesting/hardware testing are not implied. Only the simulator bundled with the selected devkit is applicable; bounded simulator startup, explicit actions and captures are exposed, while hardware transfer is a separate confirmed operation and does not establish gameplay correctness. Visual/gameplay correctness is limited to the checks actually performed and reviewed.


Simulator verification is provider-neutral. `wowcube_verify_simulator` builds from the selector’s exact SDK, checks reviewed control/build sources, rejects custom executable/debugger overrides, and validates its build provenance and application identity. It uses a new process and requested loopback port only; existing simulators are neither scanned nor controlled. Optional steps (maximum eight) are wait (50–10000 ms), face (0–5), twist (0–23), shake, normalized window tap, and capture. Initial/final window captures are automatic. Runtime is capped at 60 seconds after building; cleanup is confirmed before success. It may briefly show a simulator window. Cancellation uses the owned operation and does not kill processes by name.

Results include input/executable hashes, SDK provenance, commands/replies and PNG captures in extension storage. Capture retrieval checks ownership and hashes and returns MCP images; capture metadata remains available after reload. The verifier must inspect images before visual claims and report untested behavior. A successful launch/acknowledgement is not a gameplay assertion. Source inputs must be saved; normal resource saves/generated outputs still occur through the existing build path. Input or selected-SDK changes invalidate evidence. Current profiles cover SDK 0.98/0.100; unsupported or changed sources fail closed. No devkit sources are modified. Source-only review workflows do not require launching a simulator.

Verifier reports retain one final simulator-verification operation as typed evidence; record earlier attempts/capture IDs in notes. Longer waits are supported within the same 60-second overall runtime bound.
