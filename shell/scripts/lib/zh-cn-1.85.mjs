// 1.85.0 中文包缺少一批移到新模块的词条。同一个菜单在标题栏、右键菜单和
// 命令面板各有一套键。只补缺失项，保留上游已翻译的文案和快捷键。
const accountActions = { manage: "管理", accounts: "账户" };
const windowActions = {
  moveEditorToNewWindow: "将编辑器移到新窗口",
  miMoveEditorToNewWindow: "将编辑器移到新窗口(&&M)",
  copyEditorToNewWindow: "将编辑器复制到新窗口",
  miCopyEditorToNewWindow: "将编辑器复制到新窗口(&&C)",
};
const saveActions = {
  overwriteIrreversible: "文件夹“{1}”中已有名为“{0}”的文件或文件夹。替换将覆盖其当前内容。",
  confirmMakeWriteable: "“{0}”已标记为只读。仍要保存吗？",
  confirmMakeWriteableDetail: "可在设置中将路径设为只读。",
  makeWriteableButtonLabel: "仍然保存(&&S)",
};

const additions = {
  "vs/workbench/browser/parts/globalCompositeBar": {
    ...accountActions,
    hideAccounts: "隐藏账户",
    loading: "正在加载…",
    authProviderUnavailable: "{0} 当前不可用",
    manageTrustedExtensions: "管理受信任的扩展",
    signOut: "注销",
    noAccounts: "你尚未登录任何账户",
    "manage profile": "管理 {0} (配置文件)",
  },
  "vs/workbench/browser/parts/titlebar/titlebarActions": {
    ...accountActions,
    "toggle.commandCenter": "命令中心",
    "toggle.layout": "布局控件",
    "toggle.editorActions": "编辑器操作",
  },
  "vs/workbench/browser/parts/paneCompositePart": {
    "pane.emptyMessage": "将视图拖到这里即可显示。",
    moreActions: "更多操作...",
    views: "视图",
  },
  "vs/workbench/browser/parts/paneCompositeBar": { resetLocation: "重置位置" },
  "vs/workbench/browser/parts/sidebar/sidebarPart": { toggleActivityBar: "切换活动栏可见性" },
  "vs/workbench/browser/parts/activitybar/activitybarPart": {
    "activity bar position": "活动栏位置",
    positionActivituBar: "活动栏位置",
    positionActivityBarSide: "将活动栏移到侧边",
    positionActivityBarTop: "将活动栏移到顶部",
    hideActivityBar: "隐藏活动栏",
    miSideActivityBar: "侧边(&&S)",
    miTopActivityBar: "顶部(&&T)",
    miHideActivityBar: "隐藏(&&H)",
    side: "侧边",
    top: "顶部",
    hide: "隐藏",
    previousSideBarView: "上一个主侧栏视图",
    nextSideBarView: "下一个主侧栏视图",
    focusActivityBar: "聚焦活动栏",
  },
  "vs/workbench/browser/actions/layoutActions": {
    hideEditorTabs: "隐藏编辑器标签页",
    showMultipleEditorTabs: "显示多个编辑器标签页",
    showSingleEditorTab: "显示单个编辑器标签页",
    tabBar: "标签栏",
    moveEditorActionsToTitleBar: "将编辑器操作移到标题栏",
    moveEditorActionsToTabBar: "将编辑器操作移到标签栏",
    hideEditorActons: "隐藏编辑器操作",
    showEditorActons: "显示编辑器操作",
    editorActionsPosition: "编辑器操作位置",
  },
  "vs/workbench/browser/parts/editor/editor.contribution": {
    ...windowActions,
    lockGroupAction: "锁定组",
    lockEditorGroup: "锁定组",
    newWindow: "新建窗口",
    moveEditorGroupToNewWindow: "移到新窗口",
    copyEditorGroupToNewWindow: "复制到新窗口",
    tabBar: "标签栏",
    multipleTabs: "多个标签页",
    singleTab: "单个标签页",
    hideTabs: "隐藏",
    editorActionsPosition: "编辑器操作位置",
    titleBar: "标题栏",
    hidden: "隐藏",
    moveToNewWindow: "移到新窗口",
    copyToNewWindow: "复制到新窗口",
    maximizeGroup: "最大化组",
    unmaximizeGroup: "还原组",
  },
  "vs/workbench/browser/parts/editor/editorActions": {
    ...windowActions,
    minimizeOtherEditorGroupsHideSidebar: "展开编辑器组并隐藏侧栏",
    maximizeEditorHideSidebar: "最大化编辑器组并隐藏侧栏",
    toggleMaximizeEditorGroup: "切换编辑器组最大化",
    moveEditorGroupToNewWindow: "将编辑器组移到新窗口",
    miMoveEditorGroupToNewWindow: "将编辑器组移到新窗口(&&M)",
    copyEditorGroupToNewWindow: "将编辑器组复制到新窗口",
    miCopyEditorGroupToNewWindow: "将编辑器组复制到新窗口(&&C)",
    restoreEditorsToMainWindow: "将编辑器还原到主窗口",
    miRestoreEditorsToMainWindow: "将编辑器还原到主窗口(&&R)",
    newEmptyEditorWindow: "新建空编辑器窗口",
    miNewEmptyEditorWindow: "新建空编辑器窗口(&&N)",
  },
  "vs/workbench/contrib/search/browser/quickTextSearch/textSearchQuickAccess": {
    noAnythingResults: "没有匹配的结果",
  },
  "vs/workbench/contrib/files/browser/fileActions": {
    confirmPasteNative: "确定要粘贴“{0}”吗？",
    confirmMultiPasteNative: "确定要粘贴以下 {0} 项吗？",
    pasteButtonLabel: "粘贴(&&P)",
    toggleAutoSaveDescription: "切换输入后自动保存文件的功能",
  },
  "vs/workbench/services/textfile/browser/textFileService": saveActions,
  "vs/workbench/services/workingCopy/common/fileWorkingCopyManager": saveActions,
  "vs/platform/workspaces/electron-main/workspacesHistoryMainService": {
    clearButtonLabel: "清除(&&C)",
    cancel: "取消(&&C)",
    confirmClearRecentsMessage: "是否要清除最近打开的所有文件和工作区?",
    confirmClearDetail: "此操作不可逆!",
  },
};

export function fillChineseTranslations(contents) {
  let added = 0;
  for (const [module, messages] of Object.entries(additions)) {
    const target = contents[module] ??= {};
    for (const [key, translation] of Object.entries(messages)) {
      if (Object.hasOwn(target, key)) continue;
      target[key] = translation;
      added++;
    }
  }
  return added;
}
