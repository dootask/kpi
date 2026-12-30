import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

export type Locale = 'zh' | 'en'

const ZH = {
  appTitle: '团队书签',
  appSubtitle: '常用入口与导航中心',
  newBookmark: '新建书签',
  newShort: '新建',
  scanNow: '立即巡检',
  scanning: '巡检中...',
  quickJump: '快捷直达',
  toolsMenu: '更多工具',
  browseAndFilter: '目录与筛选',
  searchPlaceholder: '搜索标题、网址、短别名、简介或标签...',
  resetFilters: '重置筛选',
  viewAll: '全部书签',
  viewPinned: '置顶常用',
  viewCollections: '专题合集',
  viewBroken: '失效书签',
  viewArchived: '已归档',
  scopeSection: '可见范围',
  scopeAllVisible: '全部可见',
  scopeAll: '全员可见',
  scopeDepartment: '指定部门',
  scopePersonal: '仅自己',
  foldersSection: '文件夹',
  folderAll: '全部目录',
  folderUncategorized: '未分类',
  newFolder: '新建文件夹',
  editFolder: '编辑文件夹',
  deleteFolder: '删除文件夹',
  deleteFolderConfirm: '确定删除文件夹「{name}」？目录内的书签将保留为未分类。',
  folderName: '文件夹名称',
  folderNamePlaceholder: '例如：研发文档、设计规范',
  parentFolder: '上级文件夹',
  noParentFolder: '无（顶层目录）',
  folderIcon: '图标',
  folderColor: '标识色',
  folderSaved: '文件夹已保存',
  folderDeleted: '文件夹已删除',
  tagsSection: '标签',
  allTags: '全部标签',
  pinnedPortalTitle: '置顶常用入口',
  pinnedPortalHint: '团队核心系统与高频工具',
  allBookmarksTitle: '书签列表',
  sortDefault: '置顶优先',
  sortPopular: '按访问热度',
  sortNewest: '最新添加',
  sortTitle: '按名称排序',
  layoutGrid: '卡片视图',
  layoutList: '列表视图',
  brokenAlertTitle: '检测到 {count} 条失效书签',
  brokenAlertDesc: '后台巡检发现无法正常访问的链接，建议及时修复或归档清理。',
  viewBrokenAction: '查看失效书签',
  cleanupBrokenArchive: '一键归档全部死链',
  cleanupBrokenDelete: '批量删除全部死链',
  cleanupBrokenConfirmArchive:
    '确定将当前可见且有编辑权限的 {count} 条失效书签全部归档？归档后可随时恢复。',
  cleanupBrokenConfirmDelete:
    '确定永久删除当前可见且有编辑权限的 {count} 条失效书签？此操作不可撤销。',
  cleanupBrokenDone: '已处理 {count} 条失效书签',
  healthHealthy: '正常',
  healthWarning: '受限',
  healthBroken: '失效',
  healthUnknown: '待检测',
  consecutiveFailures: '连续失败 {count} 次',
  lastChecked: '上次巡检',
  clicksCount: '{count} 次访问',
  openLink: '打开链接',
  copyUrl: '复制链接',
  copiedUrl: '链接已复制到剪贴板',
  pinBookmark: '置顶到常用入口',
  unpinBookmark: '取消置顶',
  recheckHealth: '重新检测可达性',
  editBookmark: '编辑书签',
  fixUrl: '修复链接',
  archiveBookmark: '归档',
  restoreBookmark: '取消归档',
  deleteBookmark: '删除',
  deleteBookmarkConfirm: '确定永久删除书签「{title}」？此操作不可撤销。',
  archiveBookmarkConfirm:
    '确定归档书签「{title}」？归档后将从常规导航视图隐藏，可随时恢复。',
  bookmarkCreated: '书签已添加',
  bookmarkUpdated: '书签已更新',
  bookmarkDeleted: '书签已删除',
  bookmarkArchived: '书签已归档',
  bookmarkRestored: '书签已恢复',
  bookmarkPinned: '已置顶到常用入口',
  bookmarkUnpinned: '已取消置顶',
  checkCompleted: '链接检测完成',
  scanStarted: '已启动后台并发死链巡检',
  scanAlreadyRunning: '当前已有巡检任务正在执行',
  scanFinished: '巡检完成：正常 {healthy}，受限 {warning}，失效 {broken}',
  drawerCreateTitle: '新建书签',
  drawerCreateDesc: '粘贴网址自动抓取标题、简介、封面图与图标',
  drawerEditTitle: '编辑书签',
  drawerEditDesc: '修改链接地址后将自动重置失效预警状态',
  drawerDetailTitle: '书签详情',
  fieldUrl: '网址 URL',
  fieldUrlPlaceholder: 'https://example.com/docs',
  fieldShortcut: '短别名（可选）',
  fieldShortcutPlaceholder: '例如 git、mdn、figma（用于 / 快捷直达）',
  fetchMeta: '抓取元信息',
  fetchingMeta: '抓取中...',
  fetchMetaSuccess: '已自动填充网页元信息',
  fetchMetaBlocked:
    '未能抓取元信息（可能为内网地址或目标站点拒绝访问），可手动填写',
  fieldTitle: '书签标题',
  fieldTitlePlaceholder: '输入易识别的入口名称',
  fieldDesc: '简介说明',
  fieldDescPlaceholder: '简述该入口的用途、使用场景或注意事项',
  fieldFolder: '所属文件夹',
  fieldVisibility: '可见性范围',
  fieldDepartments: '可见部门',
  noDepartmentsHint: '未读取到组织部门列表，请确认当前账号已加入部门',
  fieldTags: '标签',
  addTagPlaceholder: '输入新标签回车添加',
  addTagBtn: '添加',
  fieldPinned: '置顶到常用入口区',
  fieldPinnedHint: '开启后将展示在页面顶部的快捷入口区域',
  fieldOgImage: 'OG 封面图 URL（可选）',
  fieldFavicon: '站点图标 URL（可选）',
  previewCardLabel: '网页预览',
  save: '保存',
  saving: '保存中...',
  cancel: '取消',
  confirm: '确认',
  close: '关闭',
  moreActions: '更多操作',
  emptyTitle: '暂无符合条件的书签',
  emptyDesc: '点击右上角「新建书签」添加团队常用入口，或调整当前筛选条件。',
  emptyBrokenTitle: '太棒了，当前没有失效书签',
  emptyBrokenDesc: '全部可见书签均可正常访问。',
  emptyArchivedTitle: '暂无已归档书签',
  emptyArchivedDesc: '归档的旧链接或失效书签会收纳在此处。',
  authRequiredTitle: '请在工作台内打开',
  authRequiredDesc:
    '当前未检测到有效的应用访问令牌，请从工作台应用中心进入「团队书签」。',
  retry: '重新加载',
  urlRequired: '请输入有效的网址',
  titleRequired: '请输入书签标题',
  deptRequired: '请至少选择一个可见部门',
  createdBy: '创建人',
  updatedAt: '更新于',
  httpStatus: '状态码',
  errorDetail: '异常原因',
  autoIntervalLabel: '每 {minutes} 分钟自动巡检',
  manualOnlyLabel: '仅手动巡检',
  filterCountBadge: '筛选',

  // Import / Export
  importExportTitle: '导入与导出',
  importExportDesc:
    '支持浏览器书签 HTML（Chrome / Edge / Firefox / Safari）、JSON 与 CSV',
  tabImport: '批量导入',
  tabExport: '导出备份',
  uploadBookmarkFile: '选择书签文件',
  uploadFileHint: '支持 .html / .htm / .json / .csv，也可在下方直接粘贴内容',
  pasteBookmarkContent: '或粘贴书签文件内容',
  pastePlaceholder: '粘贴导出的 Netscape HTML、JSON 或 CSV 文本...',
  parsePreview: '解析预览',
  parsing: '解析中...',
  previewSummary:
    '已识别 {format} 格式：共 {total} 条有效书签，{folders} 个目录路径，{dups} 条重复，{invalid} 条无效已忽略',
  preserveFolderTree: '自动保留并创建多级文件夹',
  skipDuplicateUrls: '自动跳过重复网址',
  targetBaseFolder: '导入到的根文件夹',
  commitImport: '确认导入 {count} 条',
  importing: '导入中...',
  importDone:
    '成功导入 {imported} 条书签（新建 {folders} 个目录，跳过 {skipped} 条重复）',
  exportScopeLabel: '导出范围',
  exportScopeCurrent: '当前筛选结果（{count} 条）',
  exportScopeAll: '全部可见书签（{count} 条）',
  exportNetscapeTitle: '浏览器标准 HTML（Netscape）',
  exportNetscapeDesc: '保留完整多级目录树与标签，可直接导回 Chrome / Edge / Firefox / Safari',
  exportJsonTitle: '结构化 JSON 备份',
  exportJsonDesc: '包含短别名、目录路径、封面图与完整元信息，便于程序化迁移',
  exportCsvTitle: 'Excel 表格 CSV（UTF-8 BOM）',
  exportCsvDesc: '自带 UTF-8 BOM 防 Excel 中文乱码，支持表格整理与二次导入',
  exportNow: '立即下载',
  exportDone: '导出文件已开始下载',

  // Batch operations
  batchManage: '批量管理',
  exitBatch: '完成批量',
  selectedCount: '已选 {count} 项',
  selectAll: '全选当前',
  batchMoveFolder: '移动目录',
  batchAddTags: '追加标签',
  batchSetVisibility: '可见范围',
  batchPin: '置顶',
  batchUnpin: '取消置顶',
  batchArchive: '归档',
  batchRestore: '恢复',
  batchDelete: '删除',
  batchDone: '批量操作完成：已更新 {affected} 条',
  batchDeleteConfirm: '确定永久删除已选中的 {count} 条书签？此操作不可撤销。',
  batchArchiveConfirm: '确定归档已选中的 {count} 条书签？归档后可随时恢复。',
  batchMoveTitle: '批量移动到文件夹',
  batchTagsTitle: '批量追加标签',
  batchTagsPlaceholder: '多个标签用逗号分隔，例如：常用,研发',
  batchVisibilityTitle: '批量修改可见范围',
  applyAction: '确认执行',

  // Command palette (/)
  cmdPlaceholder: '输入关键词或短别名（如 git、mdn、figma），回车直达...',
  cmdHint: '↑↓ 选择 · Enter 新标签打开 · Esc 关闭',
  cmdEmpty: '未匹配到书签或专题合集',
  cmdAliasExact: '短别名直达',
  cmdSectionBookmarks: '书签直达',
  cmdSectionCollections: '专题合集',

  // Collections & Public Share
  collectionsTitle: '专题合集与新人导航包',
  collectionsHint: '将高频入口打包为专题或入职门户，支持公开链接与网页嵌入',
  newCollection: '新建合集',
  editCollection: '编辑合集',
  deleteCollection: '删除合集',
  deleteCollectionConfirm: '确定删除专题合集「{title}」？不会删除合集内包含的原始书签。',
  collectionSaved: '专题合集已保存',
  collectionDeleted: '专题合集已删除',
  collectionTitleField: '合集名称',
  collectionTitlePlaceholder: '例如：新人入职必备导航包、研发工具箱',
  collectionDescField: '合集简介',
  collectionDescPlaceholder: '说明本合集的适用人群与使用方式',
  collectionPinField: '置顶展示在首页导航区',
  collectionPinHint: '开启后在首页顶部专题合集区展示，便于成员一键访问',
  collectionPublicField: '开启免登录公开分享页',
  collectionPublicHint: '仅公开展示合集中「全员可见」的未归档书签，不泄露部门或个人私密书签',
  collectionBookmarksField: '包含的书签（已选 {count} 条）',
  collectionSearchBookmarks: '筛选要加入的书签...',
  shareCollection: '分享与嵌入',
  shareModalTitle: '分享专题合集',
  shareTabLink: '链接与二维码',
  shareTabEmbed: '嵌入网站',
  publicShareEnabled: '公开访问已开启',
  publicShareDisabled: '当前未开启公开访问',
  publicShareEnableHint: '开启后可通过下方链接、二维码或 iframe 免登录浏览本合集内的全员书签。',
  copyShareLink: '复制公开链接',
  copiedShareLink: '公开分享链接已复制',
  openPublicPage: '打开公开页',
  regenerateLink: '重置分享链接',
  regenerateLinkConfirm: '重置后原分享链接与嵌入代码将立即失效，确定继续？',
  shareLinkRegenerated: '已生成新的公开分享链接',
  embedHideHeader: '隐藏顶部标题栏（hideHeader=1）',
  embedThemeLabel: '固定主题',
  embedThemeAuto: '跟随系统',
  embedThemeLight: '浅色模式',
  embedThemeDark: '深色模式',
  embedLangLabel: '界面语言',
  embedLangAuto: '自动',
  embedCodeLabel: 'iframe 嵌入代码（支持自动同步高度）',
  copyEmbedCode: '复制嵌入代码',
  copiedEmbedCode: 'iframe 嵌入代码已复制',
  publicPortalBadge: '公开导航合集',
  publicPortalEmpty: '该合集暂无可公开展示的书签',
  publicPortalNotFoundTitle: '专题合集不可用',
  publicPortalNotFoundDesc: '分享链接可能已关闭、已重置或不存在。',
  collectionItemsCount: '{count} 个入口',
  collectionViewAll: '查看合集',
  collectionBackAll: '返回全部书签',

  // Duplicate detection & merge
  duplicateCheckTitle: '重复链接检测与合并',
  duplicateCheckDesc: '按标准化网址聚合重复书签，保留较高点击数、合并全部标签与置顶状态',
  duplicateAlertInline: '检测到相同标准化网址已存在：{names}',
  duplicateInspectExisting: '查看已有项',
  duplicateGroupsCount: '发现 {count} 组重复链接',
  duplicateNoneTitle: '未发现重复链接',
  duplicateNoneDesc: '所有可见书签的标准化网址均为唯一，导航目录非常整洁。',
  duplicateKeepLabel: '保留此项为主书签',
  duplicateMergeBtn: '合并去重（保留 1 条，清理 {count} 条冗余）',
  duplicateMergeConfirm:
    '确定合并该组重复书签？将累加全部访问次数、合并标签并保留置顶状态，删除其余 {count} 条重复项。',
  duplicateMergedDone: '已完成合并，清理了 {removed} 条冗余书签',
  duplicateReadonlyHint: '该组中可编辑条目不足 2 条，暂无法合并',
} as const

type DictKey = keyof typeof ZH

const EN: Record<DictKey, string> = {
  appTitle: 'Bookmarks',
  appSubtitle: 'Team Navigation & Links',
  newBookmark: 'New Bookmark',
  newShort: 'New',
  scanNow: 'Check Links',
  scanning: 'Checking...',
  quickJump: 'Quick Jump',
  toolsMenu: 'Tools',
  browseAndFilter: 'Browse & Filter',
  searchPlaceholder: 'Search titles, URLs, shortcuts, descriptions, or tags...',
  resetFilters: 'Reset',
  viewAll: 'All Bookmarks',
  viewPinned: 'Pinned Portal',
  viewCollections: 'Collections',
  viewBroken: 'Broken Links',
  viewArchived: 'Archived',
  scopeSection: 'Visibility',
  scopeAllVisible: 'All Visible',
  scopeAll: 'All Members',
  scopeDepartment: 'Departments',
  scopePersonal: 'Personal',
  foldersSection: 'Folders',
  folderAll: 'All Folders',
  folderUncategorized: 'Uncategorized',
  newFolder: 'New Folder',
  editFolder: 'Edit Folder',
  deleteFolder: 'Delete Folder',
  deleteFolderConfirm:
    'Delete folder "{name}"? Bookmarks inside will remain uncategorized.',
  folderName: 'Folder Name',
  folderNamePlaceholder: 'e.g. Engineering Docs, Design System',
  parentFolder: 'Parent Folder',
  noParentFolder: 'None (Top Level)',
  folderIcon: 'Icon',
  folderColor: 'Accent Color',
  folderSaved: 'Folder saved',
  folderDeleted: 'Folder deleted',
  tagsSection: 'Tags',
  allTags: 'All Tags',
  pinnedPortalTitle: 'Pinned Quick Access',
  pinnedPortalHint: 'Core internal portals and frequent links',
  allBookmarksTitle: 'Bookmarks',
  sortDefault: 'Pinned First',
  sortPopular: 'Most Visited',
  sortNewest: 'Newest',
  sortTitle: 'Title A–Z',
  layoutGrid: 'Card Grid',
  layoutList: 'Compact List',
  brokenAlertTitle: '{count} broken bookmark(s) detected',
  brokenAlertDesc:
    'Background health checks found unreachable URLs. Fix or archive them to keep navigation clean.',
  viewBrokenAction: 'View Broken',
  cleanupBrokenArchive: 'Archive All Broken',
  cleanupBrokenDelete: 'Delete All Broken',
  cleanupBrokenConfirmArchive:
    'Archive all {count} editable broken bookmark(s)? You can restore them later from Archived.',
  cleanupBrokenConfirmDelete:
    'Permanently delete all {count} editable broken bookmark(s)? This cannot be undone.',
  cleanupBrokenDone: 'Processed {count} broken bookmark(s)',
  healthHealthy: 'Healthy',
  healthWarning: 'Restricted',
  healthBroken: 'Broken',
  healthUnknown: 'Pending',
  consecutiveFailures: '{count} consecutive failures',
  lastChecked: 'Last checked',
  clicksCount: '{count} visits',
  openLink: 'Open Link',
  copyUrl: 'Copy URL',
  copiedUrl: 'URL copied to clipboard',
  pinBookmark: 'Pin to Quick Access',
  unpinBookmark: 'Unpin',
  recheckHealth: 'Re-check Link',
  editBookmark: 'Edit Bookmark',
  fixUrl: 'Fix URL',
  archiveBookmark: 'Archive',
  restoreBookmark: 'Restore',
  deleteBookmark: 'Delete',
  deleteBookmarkConfirm:
    'Permanently delete "{title}"? This action cannot be undone.',
  archiveBookmarkConfirm:
    'Archive "{title}"? It will be hidden from standard navigation and can be restored anytime.',
  bookmarkCreated: 'Bookmark created',
  bookmarkUpdated: 'Bookmark updated',
  bookmarkDeleted: 'Bookmark deleted',
  bookmarkArchived: 'Bookmark archived',
  bookmarkRestored: 'Bookmark restored',
  bookmarkPinned: 'Pinned to Quick Access',
  bookmarkUnpinned: 'Removed from Quick Access',
  checkCompleted: 'Health check finished',
  scanStarted: 'Dead-link health scan started',
  scanAlreadyRunning: 'A health check scan is already running',
  scanFinished:
    'Scan done: {healthy} healthy, {warning} restricted, {broken} broken',
  drawerCreateTitle: 'New Bookmark',
  drawerCreateDesc:
    'Paste a URL to automatically fetch title, summary, cover image, and favicon',
  drawerEditTitle: 'Edit Bookmark',
  drawerEditDesc:
    'Updating the URL will automatically reset its broken-link alert',
  drawerDetailTitle: 'Bookmark Details',
  fieldUrl: 'URL',
  fieldUrlPlaceholder: 'https://example.com/docs',
  fieldShortcut: 'Short Alias (Optional)',
  fieldShortcutPlaceholder: 'e.g. git, mdn, figma (for / instant jump)',
  fetchMeta: 'Fetch Info',
  fetchingMeta: 'Fetching...',
  fetchMetaSuccess: 'Metadata auto-filled',
  fetchMetaBlocked:
    'Could not auto-fetch metadata (private address or remote error); you can fill fields manually',
  fieldTitle: 'Title',
  fieldTitlePlaceholder: 'Clear display name for this link',
  fieldDesc: 'Description',
  fieldDescPlaceholder: 'Brief note on purpose or usage',
  fieldFolder: 'Folder',
  fieldVisibility: 'Visibility Scope',
  fieldDepartments: 'Allowed Departments',
  noDepartmentsHint: 'No organization departments loaded yet.',
  fieldTags: 'Tags',
  addTagPlaceholder: 'Type a new tag and press Enter',
  addTagBtn: 'Add',
  fieldPinned: 'Pin to Quick Access',
  fieldPinnedHint: 'Display prominently in the top portal strip',
  fieldOgImage: 'OG Cover Image URL (Optional)',
  fieldFavicon: 'Favicon URL (Optional)',
  previewCardLabel: 'Link Preview',
  save: 'Save',
  saving: 'Saving...',
  cancel: 'Cancel',
  confirm: 'Confirm',
  close: 'Close',
  moreActions: 'More Actions',
  emptyTitle: 'No matching bookmarks',
  emptyDesc:
    'Click "New Bookmark" to add a team resource or adjust active filters.',
  emptyBrokenTitle: 'All clear — no broken links',
  emptyBrokenDesc: 'Every visible bookmark is currently reachable.',
  emptyArchivedTitle: 'No archived bookmarks',
  emptyArchivedDesc: 'Archived or retired links will appear here.',
  authRequiredTitle: 'Open inside Workspace',
  authRequiredDesc:
    'No valid application token detected. Please launch Bookmarks from your workspace app center.',
  retry: 'Retry',
  urlRequired: 'Please enter a valid URL',
  titleRequired: 'Please enter a bookmark title',
  deptRequired: 'Select at least one department',
  createdBy: 'Created by',
  updatedAt: 'Updated',
  httpStatus: 'HTTP Status',
  errorDetail: 'Failure Reason',
  autoIntervalLabel: 'Auto-scan every {minutes}m',
  manualOnlyLabel: 'Manual scan only',
  filterCountBadge: 'Filter',

  importExportTitle: 'Import & Export',
  importExportDesc:
    'Supports browser Netscape HTML (Chrome / Edge / Firefox / Safari), JSON, and CSV',
  tabImport: 'Import',
  tabExport: 'Export',
  uploadBookmarkFile: 'Choose Bookmark File',
  uploadFileHint:
    'Supports .html / .htm / .json / .csv, or paste content directly below',
  pasteBookmarkContent: 'Or paste bookmark file content',
  pastePlaceholder: 'Paste exported Netscape HTML, JSON, or CSV content...',
  parsePreview: 'Preview',
  parsing: 'Parsing...',
  previewSummary:
    'Detected {format}: {total} valid bookmark(s), {folders} folder path(s), {dups} duplicate(s), {invalid} invalid skipped',
  preserveFolderTree: 'Preserve & auto-create nested folder hierarchy',
  skipDuplicateUrls: 'Automatically skip duplicate URLs',
  targetBaseFolder: 'Destination Root Folder',
  commitImport: 'Import {count} Bookmark(s)',
  importing: 'Importing...',
  importDone:
    'Imported {imported} bookmark(s) ({folders} folders created, {skipped} duplicates skipped)',
  exportScopeLabel: 'Export Scope',
  exportScopeCurrent: 'Current Filtered View ({count})',
  exportScopeAll: 'All Visible Bookmarks ({count})',
  exportNetscapeTitle: 'Browser Netscape HTML',
  exportNetscapeDesc:
    'Preserves nested folders & tags; ready to import into Chrome, Edge, Firefox, or Safari',
  exportJsonTitle: 'Structured JSON Backup',
  exportJsonDesc:
    'Includes shortcuts, folder paths, cover images, and full metadata',
  exportCsvTitle: 'Spreadsheet CSV (UTF-8 BOM)',
  exportCsvDesc:
    'Includes UTF-8 BOM for clean Excel compatibility and easy re-import',
  exportNow: 'Download',
  exportDone: 'Export download started',

  batchManage: 'Batch Manage',
  exitBatch: 'Done',
  selectedCount: '{count} selected',
  selectAll: 'Select All',
  batchMoveFolder: 'Move Folder',
  batchAddTags: 'Add Tags',
  batchSetVisibility: 'Visibility',
  batchPin: 'Pin',
  batchUnpin: 'Unpin',
  batchArchive: 'Archive',
  batchRestore: 'Restore',
  batchDelete: 'Delete',
  batchDone: 'Batch update finished: {affected} item(s) updated',
  batchDeleteConfirm:
    'Permanently delete {count} selected bookmark(s)? This cannot be undone.',
  batchArchiveConfirm:
    'Archive {count} selected bookmark(s)? You can restore them anytime.',
  batchMoveTitle: 'Move Selected Bookmarks to Folder',
  batchTagsTitle: 'Append Tags to Selected Bookmarks',
  batchTagsPlaceholder: 'Comma-separated tags, e.g. core, engineering',
  batchVisibilityTitle: 'Change Visibility of Selected Bookmarks',
  applyAction: 'Apply',

  cmdPlaceholder:
    'Type a keyword or short alias (e.g. git, mdn, figma), press Enter to open...',
  cmdHint: '↑↓ Navigate · Enter Open in new tab · Esc Close',
  cmdEmpty: 'No matching bookmarks or collections',
  cmdAliasExact: 'Alias Match',
  cmdSectionBookmarks: 'Bookmarks',
  cmdSectionCollections: 'Collections',

  collectionsTitle: 'Collections & Onboarding Packs',
  collectionsHint:
    'Curate portal packs for new hires or teams with optional public share & iframe embed',
  newCollection: 'New Collection',
  editCollection: 'Edit Collection',
  deleteCollection: 'Delete Collection',
  deleteCollectionConfirm:
    'Delete collection "{title}"? Underlying bookmarks will not be deleted.',
  collectionSaved: 'Collection saved',
  collectionDeleted: 'Collection deleted',
  collectionTitleField: 'Collection Name',
  collectionTitlePlaceholder: 'e.g. New Hire Onboarding Pack, Dev Toolbox',
  collectionDescField: 'Description',
  collectionDescPlaceholder: 'Describe who this pack is for and how to use it',
  collectionPinField: 'Pin on Home Portal',
  collectionPinHint: 'Display prominently in the top collections strip',
  collectionPublicField: 'Enable Public Share Page (No Login)',
  collectionPublicHint:
    'Only publishes non-archived "All Members" bookmarks inside this collection',
  collectionBookmarksField: 'Included Bookmarks ({count} selected)',
  collectionSearchBookmarks: 'Filter bookmarks to include...',
  shareCollection: 'Share & Embed',
  shareModalTitle: 'Share Collection',
  shareTabLink: 'Link & QR Code',
  shareTabEmbed: 'Embed in Website',
  publicShareEnabled: 'Public access enabled',
  publicShareDisabled: 'Public access is off',
  publicShareEnableHint:
    'Enable to let anyone open this curated pack via link, QR code, or embedded iframe.',
  copyShareLink: 'Copy Public Link',
  copiedShareLink: 'Public link copied',
  openPublicPage: 'Open Public Page',
  regenerateLink: 'Regenerate Link',
  regenerateLinkConfirm:
    'Regenerating will immediately invalidate the previous link and embed code. Continue?',
  shareLinkRegenerated: 'New share link generated',
  embedHideHeader: 'Hide top header bar (hideHeader=1)',
  embedThemeLabel: 'Fixed Theme',
  embedThemeAuto: 'Follow System',
  embedThemeLight: 'Light Mode',
  embedThemeDark: 'Dark Mode',
  embedLangLabel: 'Language',
  embedLangAuto: 'Auto',
  embedCodeLabel: 'iframe Embed Code (auto-resizes via postMessage)',
  copyEmbedCode: 'Copy Embed Code',
  copiedEmbedCode: 'Embed code copied',
  publicPortalBadge: 'Public Navigation Pack',
  publicPortalEmpty: 'No public bookmarks available in this collection',
  publicPortalNotFoundTitle: 'Collection Unavailable',
  publicPortalNotFoundDesc:
    'This share link may have been disabled, rotated, or removed.',
  collectionItemsCount: '{count} links',
  collectionViewAll: 'Open Pack',
  collectionBackAll: 'Back to All Bookmarks',

  duplicateCheckTitle: 'Duplicate Link Detection & Merge',
  duplicateCheckDesc:
    'Group bookmarks sharing the same normalized URL, merge tags & visits, and remove redundant copies',
  duplicateAlertInline: 'Same normalized URL already exists: {names}',
  duplicateInspectExisting: 'Inspect',
  duplicateGroupsCount: '{count} duplicate group(s) found',
  duplicateNoneTitle: 'No duplicates detected',
  duplicateNoneDesc:
    'Every visible bookmark has a unique normalized URL.',
  duplicateKeepLabel: 'Keep as primary',
  duplicateMergeBtn: 'Merge Group (keep 1, remove {count})',
  duplicateMergeConfirm:
    'Merge this duplicate group? Clicks will be summed, tags & pinned status merged, and {count} redundant copy(s) deleted.',
  duplicateMergedDone: 'Merged successfully, removed {removed} redundant item(s)',
  duplicateReadonlyHint:
    'At least 2 editable items are required to merge this group',
}

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let currentLocale: Locale = (() => {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
})()

const listeners = new Set<(loc: Locale) => void>()

export function setAppLocale(raw?: string | null): Locale {
  const next = normalizeLocale(raw)
  if (next !== currentLocale) {
    currentLocale = next
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next === 'zh' ? 'zh-CN' : 'en'
    }
    for (const fn of listeners) fn(next)
  }
  return next
}

export function getAppLocale(): Locale {
  return currentLocale
}

export function translate(
  locale: Locale,
  key: DictKey,
  vars?: Record<string, string | number>,
): string {
  const dict = locale === 'en' ? EN : ZH
  let text: string = dict[key] ?? ZH[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v))
    }
  }
  return text
}

interface I18nContextValue {
  locale: Locale
  t: (key: DictKey, vars?: Record<string, string | number>) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  t: (k, vars) => translate('zh', k, vars),
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    listeners.add(setLocale)
    return () => {
      listeners.delete(setLocale)
    }
  }, [])

  const t = useCallback(
    (k: DictKey, vars?: Record<string, string | number>) =>
      translate(locale, k, vars),
    [locale],
  )

  const value = useMemo<I18nContextValue>(
    () => ({ locale, t }),
    [locale, t],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}
