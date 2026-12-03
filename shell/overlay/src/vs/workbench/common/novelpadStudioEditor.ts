import type { EditorInput } from 'vs/workbench/common/editor/editorInput';

export function isNovelPadStudioEditor(editor: EditorInput | null | undefined): boolean {
	return editor?.typeId === 'workbench.editors.webviewInput' &&
		editor.editorId === 'mainThreadWebview-novelpad.studio';
}
