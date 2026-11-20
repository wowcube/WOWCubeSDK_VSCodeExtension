(function () {
    const vscode = acquireVsCodeApi(), byId = id => document.getElementById(id);
    let state, selectedClient, selectedProject, busy = false, choosing = false, pendingAction;
    const selected = () => state?.assistants.find(a => a.id === selectedClient);
    const connection = () => state?.connections.find(c => c.client === selectedClient && c.project === selectedProject);
    function notice(message, error = false) {
        byId('message').textContent = message;
        byId('message').hidden = !message;
        byId('message').classList.toggle('negative', error);
        byId('message').setAttribute('role', error ? 'alert' : 'status');
        if (message) byId('action-area').hidden = false;
        if (error) byId('troubleshooting').open = true;
    }
    function send(type) {
        if (busy) return;
        notice(''); busy = true; pendingAction = type; render();
        vscode.postMessage({type,client:selectedClient,project:selectedProject,access:byId('access').value});
    }
    function render() {
        if (!state) return;
        const assistant = selected(), saved = connection(), diagnostic = assistant?.diagnostics;
        const guide = assistant?.connectionGuide;
        const problem = saved && ['failed','unavailable'].includes(saved.phase);
        const blocker = diagnostic?.checks.find(c => c.status === 'fail');
        const configured = !!saved, needsHelp = !!problem || !!blocker;
        const connected = configured && !needsHelp && (saved.phase === 'verified' || !!saved.lastVerifiedAt);
        const waiting = configured && !connected;
        const trust = diagnostic?.checks.find(c => c.id === 'client-project-config' && c.status === 'fail' && /trust/i.test(c.detail));
        byId('connection-progress').hidden = !configured;
        byId('connection-progress').classList.toggle('complete',connected);
        byId('progress-title').textContent = connected ? (assistant?.label || 'your assistant') + (saved.phase === 'verified' ? ' connected' : ' connection restored') : 'Finish connecting in ' + (assistant?.label || 'your assistant');
        byId('progress-description').textContent = connected ? (saved.phase === 'verified' ? 'Your assistant successfully used the WOWCube tools. You can continue working in ' + (assistant?.label || 'your assistant') + '.' : 'Your saved connection is restored. Continue in your assistant on this project.') : 'The connection settings are saved. Complete the steps below in ' + (assistant?.label || 'your assistant') + '; this page will confirm the connection automatically.';
        byId('progress-instructions').hidden = connected;
        byId('progress-client').textContent = guide?.surface || assistant?.label || '';
        byId('progress-tools').textContent = guide?.tools || 'Allow the WOWCube connection if prompted. If this chat was already open, reload its tools or start a new chat on this project.';
        byId('progress-project').textContent = state.project?.path || '';
        byId('progress-trust').textContent = trust ? 'Trust this project in Codex. Codex currently ignores this folder’s project settings.' : guide?.trust || 'Trust this project in your assistant if asked. This allows it to load the saved WOWCube connection.';
        byId('progress-waiting').textContent = trust ? 'Waiting for project trust in Codex… This updates automatically.' : blocker ? 'Action needed: ' + blocker.detail + ' ' + (blocker.remedy || '') : problem ? saved.error || 'The VS Code connection is unavailable. See Troubleshooting for details.' : guide?.waiting || 'Waiting for your assistant to use the WOWCube tools… Keep this project open in VS Code.';
        byId('trust-help').hidden = !trust;
        byId('trust-help-text').textContent = trust?.remedy || '';

        byId('loading').hidden = true; byId('setup').hidden = false;
        byId('t1').textContent = configured ? 'AI assistance' : 'Connect AI assistance';
        byId('t2').textContent = configured ? 'Manage your project’s assistant connection' : 'Choose an assistant for your WOWCube project';
        byId('project-context').textContent = state.project ? 'Project: ' + state.project.name : '';
        byId('project-empty').hidden = !!state.project || !!state.blocked;
        byId('open-project').hidden = !!state.project || !!state.blocked;
        byId('connection-summary').hidden = !configured || choosing;
        byId('assistant-choice').hidden = configured && !choosing;
        byId('access-step').hidden = configured;
        byId('access-label').hidden = !configured;
        byId('connected-assistant').textContent = configured ? assistant.label + (connected ? ' — connected' : ' — connection in progress') : '';
        byId('last-used').textContent = saved?.phase === 'verified' ? 'WOWCube tools used successfully in this VS Code session.' : saved?.lastVerifiedAt ? 'Last successful use: ' + new Date(saved.lastVerifiedAt).toLocaleString() : 'Connection settings saved for this project.';
        byId('assistants').replaceChildren();
        state.assistants.forEach(a => {
            const item = document.createElement('div'); item.className = 'item assistant' + (a.id === selectedClient ? ' selected' : '');
            item.setAttribute('role','button'); item.setAttribute('aria-pressed',String(a.id === selectedClient));
            item.setAttribute('aria-disabled',String(busy)); item.tabIndex = busy ? -1 : 0;
            const title = document.createElement('strong'); title.className = 'ai-item-title'; title.textContent = a.label;
            const description = document.createElement('div'); description.className = 'itemdesc';
            const existing = state.connections.find(c => c.project === selectedProject && c.client === a.id);
            description.textContent = existing ? (['failed','unavailable'].includes(existing.phase) ? 'Connection needs attention' : existing.phase === 'verified' || existing.lastVerifiedAt ? 'Connected to this project' : 'Connection in progress') : a.detection.detected ? 'Available on this computer' : 'Setup help available';
            const choose = () => { if (busy) return; selectedClient = a.id; choosing = false; byId('access').value = connection()?.access || 'edit'; notice(''); render(); };
            item.append(title,description); item.onclick = choose;
            item.onkeydown = e => { if (['Enter',' '].includes(e.key)) { e.preventDefault(); choose(); } };
            byId('assistants').append(item);
        });
        byId('installation').hidden = !assistant || !!saved || assistant.detection.detected;
        byId('detection').textContent = assistant?.detection.summary || '';
        byId('access-description').textContent = byId('access').value === 'edit' ? 'Allow project inspection, resource edits and builds.' : 'Allow project inspection only.';
        byId('configuration').textContent = assistant ? 'Connection file: ' + assistant.configFile : 'Select an assistant to see connection details.';
        byId('project-path').textContent = state.project?.path || '';
        byId('diagnostics').hidden = !diagnostic;
        byId('diagnostics-checks').replaceChildren();
        if (diagnostic) {
            byId('diagnostics-time').textContent = 'Last checked: ' + new Date(diagnostic.checkedAt).toLocaleString();
            diagnostic.checks.forEach(check => {
                const row = document.createElement('div'); row.className = 'ai-diagnostic-row';
                const title = document.createElement('strong'); title.textContent = check.label;
                if (check.status === 'fail') title.className = 'negative';
                const detail = document.createElement('p'); detail.textContent = check.detail + (check.remedy ? ' ' + check.remedy : '');
                row.append(title, detail);
                if (['clientSettings','connectionFile'].includes(check.action)) {
                    const button = document.createElement('button'); button.type = 'button'; button.className = 'open-wizard-button';
                    button.textContent = check.action === 'clientSettings' ? 'Open assistant settings file' : 'Open connection file';
                    button.onclick = () => send(check.action === 'clientSettings' ? 'clientSettings' : 'file'); row.append(button);
                }
                byId('diagnostics-checks').append(row);
            });
        }
        const repair = !!problem;
        const changed = saved && saved.access !== byId('access').value;
        byId('connect').hidden = !!saved && !changed && !repair;
        byId('connect').textContent = busy && pendingAction === 'connect' ? 'SAVING…' : !saved ? 'CONNECT ' + (assistant?.label || 'ASSISTANT').toUpperCase() : changed ? 'SAVE ACCESS' : repair ? 'RECONNECT ' + (assistant?.label || 'ASSISTANT').toUpperCase() : 'CONNECT ' + (assistant?.label || 'ASSISTANT').toUpperCase();
        byId('setup-status').textContent = busy ? (pendingAction === 'connect' ? 'Saving connection…' : 'Checking connection…') : state.blocked || (saved ? assistant.label + (connected ? ' — connected' : ' — connection in progress') : 'Choose an assistant to connect');
        byId('setup-next').textContent = needsHelp ? saved?.error || blocker?.detail || 'Open Troubleshooting for details.' : saved ? 'Continue in ' + assistant.label + ' on this project.' : '';
        byId('action-area').hidden = configured && !changed && !repair && !busy && byId('message').hidden;
        byId('setup').setAttribute('aria-busy',String(busy));
        document.querySelectorAll('button, select').forEach(e => { e.disabled = busy; });
        byId('connect').disabled = busy || !assistant || !selectedProject || !!state.blocked;
        byId('config-file').disabled = busy || !saved;
        if (state.blocked) notice(state.blocked,true);
    }
    byId('change-assistant').onclick = () => { choosing = true; notice(''); render(); };
    byId('access').onchange = render;
    byId('setup').onsubmit = e => { e.preventDefault(); send('connect'); };
    [['instructions','instructions'],['trust-settings','clientSettings'],['config-file','file'],['disconnect','disconnect'],['open-project','openProject']].forEach(([id,type]) => { byId(id).onclick = () => send(type); });
    window.addEventListener('message', ({data:message}) => {
        if (message.type === 'state') {
            const previous = selectedClient + '\0' + selectedProject;
            state = message.state;
            const projectChanged = selectedProject !== state.project?.path;
            selectedProject = state.project?.path;
            if (message.selection) { selectedClient = message.selection.client; choosing = false; }
            else if (projectChanged || !selectedClient) {
                const saved = state.connections.filter(c => c.project === selectedProject);
                selectedClient = (saved.find(c => c.phase === 'verified') || saved[0])?.client;
                choosing = false;
            }
            if (!state.assistants.some(a => a.id === selectedClient)) selectedClient = undefined;
            if (previous !== selectedClient + '\0' + selectedProject || pendingAction === 'connect') byId('access').value = connection()?.access || 'edit';
            if (pendingAction === 'connect' && connection()) choosing = false;
            render();
        }
        if (message.type === 'busy') {
            busy = message.busy;
            const focusProgress = !busy && pendingAction === 'connect' && connection();
            if (!busy) pendingAction = undefined;
            render();
            if (focusProgress) { byId('connection-progress').scrollIntoView({block:'start'}); byId('progress-title').focus({preventScroll:true}); }
        }
        if (message.type === 'error' || message.type === 'notice') notice(message.message,message.type === 'error');
    });
    vscode.postMessage({type:'ready'});
}());
