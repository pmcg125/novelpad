import { MenuId, MenuRegistry } from 'vs/platform/actions/common/actions';
import { ContextKeyExpr } from 'vs/platform/contextkey/common/contextkey';

const manuscriptMenu = new MenuId('NovelPadManuscriptMenu');
const hasProject = ContextKeyExpr.has('novelpad.hasProject');

MenuRegistry.appendMenuItem(MenuId.MenubarMainMenu, {
	submenu: manuscriptMenu,
	title: { value: '稿件', original: 'Manuscript', mnemonicTitle: '稿件(&&M)' },
	order: 6,
});

MenuRegistry.appendMenuItems([
	{ id: manuscriptMenu, item: { command: { id: 'novelpad.studio', title: '打开书房' }, group: '1_project', order: 1 } },
	{ id: manuscriptMenu, item: { command: { id: 'novelpad.initProject', title: '新建作品…' }, group: '1_project', order: 2 } },
	{ id: manuscriptMenu, item: { command: { id: 'novelpad.check', title: '检查设定一致性' }, when: hasProject, group: '2_review', order: 1 } },
	{ id: manuscriptMenu, item: { command: { id: 'workbench.action.problems.focus', title: '查看稿件问题' }, group: '2_review', order: 2 } },
	{ id: manuscriptMenu, item: { command: { id: 'novelpad.stats', title: '查看字数统计' }, when: hasProject, group: '2_review', order: 3 } },
	{ id: manuscriptMenu, item: { command: { id: 'novelpad.timeline', title: '打开稿本时间线' }, when: hasProject, group: '3_history', order: 1 } },
	{ id: manuscriptMenu, item: { command: { id: 'novelpad.exportTxt', title: '导出 TXT…' }, when: hasProject, group: '4_export', order: 1 } },
	{ id: manuscriptMenu, item: { command: { id: 'novelpad.exportDocx', title: '导出 Word…' }, when: hasProject, group: '4_export', order: 2 } },
]);
