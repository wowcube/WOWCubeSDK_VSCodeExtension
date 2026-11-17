(function () {
    const vscode = acquireVsCodeApi();
    const summary = document.getElementById('ai-summary'), button = document.getElementById('setup-ai');
    button.onclick = () => vscode.postMessage({type:'setup'});
    window.addEventListener('message', ({data}) => {
        if (data.type === 'error') { summary.textContent = 'Connection status unavailable. Open AI assistance for details.'; return; }
        if (data.type !== 'state') return;
        const state = data.state, saved = (state.connections || []).filter(c => c.project === state.project?.path);
        button.textContent = saved.length ? 'Manage connection' : 'Connect assistant';
        if (state.blocked) { summary.textContent = state.blocked; return; }
        if (!state.project) { summary.textContent = 'Open a Cubeapp project to use AI assistance.'; return; }
        if (!saved.length) { summary.textContent = 'Connect an assistant to ' + state.project.name + '.'; return; }
        summary.replaceChildren();
        saved.forEach(connection => {
            const row = document.createElement('div'), label = state.assistants.find(a => a.id === connection.client)?.label || connection.client;
            const diagnostic = state.assistants.find(a => a.id === connection.client)?.diagnostics;
            row.textContent = label + (['failed','unavailable'].includes(connection.phase) || diagnostic?.checks.some(c => c.status === 'fail') ? ' — needs attention' : connection.phase === 'verified' || connection.lastVerifiedAt ? ' — connected' : ' — finish setup in ' + label) + ' · ' + state.project.name;
            summary.append(row);
        });
    });
    vscode.postMessage({type:'ready'});
}());
