const codeViewContainers = new Set([
	'workbench.view.debug',
	'workbench.panel.repl',
	'workbench.view.extension.test',
	'workbench.panel.testResults',
	'workbench.view.remote',
	'~remote.forwardedPortsContainer',
	'terminal',
]);

export function isCodeViewContainer(id: string): boolean {
	return codeViewContainers.has(id);
}

export function isUnavailableCodeView(id: string): boolean {
	// Extensions can explicitly show a terminal through the VS Code API.
	return id !== 'terminal' && isCodeViewContainer(id);
}

const codeCommandPrefixes = [
	'workbench.action.debug.',
	'workbench.action.terminal.',
	'workbench.action.tasks.',
	'workbench.action.remote.',
	'workbench.debug.',
	'editor.debug.',
	'debug.',
	'testing.',
	'workbench.actions.treeView.testExplorer.',
	'~remote.forwardedPorts',
];

export function isCodeCommand(id: string | null | undefined): boolean {
	return !!id && (isCodeViewContainer(id) || codeCommandPrefixes.some(prefix => id.startsWith(prefix)));
}
