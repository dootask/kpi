import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

const MESSAGES: Record<Locale, Record<string, string>> = {
  zh: {
    appTitle: '发版质检',
    tabCases: '用例库',
    tabPlans: '测试计划',
    tabReports: '质检报告',
    newCase: '新建用例',
    newCaseShort: '新建',
    newPlan: '新建计划',
    newPlanShort: '新建',
    exportReport: '导出报告',
    exportShort: '导出',
    projectLabel: '当前项目',
    allProjects: '全部项目',
    allModules: '全部用例',
    unassignedModule: '未分组',
    addModule: '新建模块',
    addSubModule: '新建子模块',
    renameModule: '重命名',
    deleteModule: '删除模块',
    moduleTreeTitle: '模块目录',
    searchCasePlaceholder: '搜索编号、标题、标签、负责人...',
    searchPlanPlaceholder: '搜索测试计划名称、版本号、负责人...',
    priorityAll: '全部优先级',
    typeAll: '全部类型',
    type_functional: '功能测试',
    type_api: '接口测试',
    type_performance: '性能测试',
    type_security: '安全测试',
    type_compatibility: '兼容性测试',
    status_all: '全部',
    status_untested: '未测',
    status_passed: '通过',
    status_failed: '失败',
    status_blocked: '阻塞',
    status_skipped: '跳过',
    planStatus_all: '全部状态',
    planStatus_active: '进行中',
    planStatus_completed: '已完成',
    planStatus_archived: '已归档',
    verdict_pass: '建议通过',
    verdict_risk: '有风险',
    verdict_block: '禁止发版',
    importExcel: '导入 Excel',
    exportExcel: '导出 Excel',
    downloadTemplate: '下载模板',
    batchSelected: '已选 {n} 项',
    batchPriority: '修改优先级',
    batchMoveModule: '移动模块',
    batchDelete: '批量删除',
    cancelSelect: '取消选择',
    duplicateCase: '复制用例',
    editCase: '编辑用例',
    createCase: '新建测试用例',
    fieldTitle: '用例标题',
    fieldModule: '所属模块',
    fieldPriority: '优先级',
    fieldType: '用例类型',
    fieldOwner: '负责人',
    fieldTags: '标签（逗号分隔）',
    fieldPreconditions: '前置条件',
    fieldSteps: '结构化测试步骤',
    stepAction: '操作步骤',
    stepExpected: '预期结果',
    addStep: '添加步骤',
    pickUser: '选择人员',
    save: '保存',
    saving: '保存中...',
    cancel: '取消',
    delete: '删除',
    close: '关闭',
    backToPlans: '返回计划列表',
    autoAdvance: '标记后自动跳下一条未测',
    actualResultLabel: '实际结果与执行备注',
    actualResultPlaceholder: '记录实际现象、接口返回、报错日志或截图说明...',
    bugTrackingTitle: 'Bug 缺陷追踪（任务双向关联）',
    createBugTask: '一键提 Bug 任务',
    linkExistingBug: '关联已有任务',
    syncBugStatus: '同步任务状态',
    bugCompleted: '已完成',
    bugOpen: '处理中',
    enterWorkbench: '进入执行台',
    pushReport: '推送群/成员',
    exportXlsxReport: '导出 Excel 报告',
    moduleHealthTitle: '模块健康度分布',
    blockersTitle: '阻塞项与失败用例清单',
    noBlockers: '当前无失败或阻塞用例，质量状态健康',
    emptyCases: '当前模块下暂无测试用例',
    emptyCasesHint: '点击右上角「新建用例」或通过 Excel 模板批量导入',
    emptyPlans: '暂无测试计划',
    emptyPlansHint: '提测发版前创建测试计划，从用例库冻结本次回归快照',
    authRequiredTitle: '请在工作台内打开',
    authRequiredDesc: '本应用接口受工作区应用令牌（Bearer Token）保护，当前浏览器独立模式无有效令牌。',
    loading: '加载中...',
    savedSuccess: '已保存',
  },
  en: {
    appTitle: 'Test Hub',
    tabCases: 'Test Cases',
    tabPlans: 'Test Plans',
    tabReports: 'QA Reports',
    newCase: 'New Case',
    newCaseShort: 'New',
    newPlan: 'New Plan',
    newPlanShort: 'New',
    exportReport: 'Export Report',
    exportShort: 'Export',
    projectLabel: 'Project',
    allProjects: 'All Projects',
    allModules: 'All Cases',
    unassignedModule: 'Unassigned',
    addModule: 'Add Module',
    addSubModule: 'Add Sub-module',
    renameModule: 'Rename',
    deleteModule: 'Delete Module',
    moduleTreeTitle: 'Modules',
    searchCasePlaceholder: 'Search code, title, tag, owner...',
    searchPlanPlaceholder: 'Search plan title, version, owner...',
    priorityAll: 'All Priorities',
    typeAll: 'All Types',
    type_functional: 'Functional',
    type_api: 'API',
    type_performance: 'Performance',
    type_security: 'Security',
    type_compatibility: 'Compatibility',
    status_all: 'All',
    status_untested: 'Untested',
    status_passed: 'Passed',
    status_failed: 'Failed',
    status_blocked: 'Blocked',
    status_skipped: 'Skipped',
    planStatus_all: 'All Statuses',
    planStatus_active: 'Active',
    planStatus_completed: 'Completed',
    planStatus_archived: 'Archived',
    verdict_pass: 'Ready to Ship',
    verdict_risk: 'At Risk',
    verdict_block: 'Block Release',
    importExcel: 'Import Excel',
    exportExcel: 'Export Excel',
    downloadTemplate: 'Template',
    batchSelected: '{n} selected',
    batchPriority: 'Set Priority',
    batchMoveModule: 'Move Module',
    batchDelete: 'Delete Selected',
    cancelSelect: 'Clear',
    duplicateCase: 'Duplicate',
    editCase: 'Edit Case',
    createCase: 'New Test Case',
    fieldTitle: 'Title',
    fieldModule: 'Module',
    fieldPriority: 'Priority',
    fieldType: 'Case Type',
    fieldOwner: 'Owner',
    fieldTags: 'Tags (comma-separated)',
    fieldPreconditions: 'Preconditions',
    fieldSteps: 'Structured Test Steps',
    stepAction: 'Action',
    stepExpected: 'Expected Result',
    addStep: 'Add Step',
    pickUser: 'Select',
    save: 'Save',
    saving: 'Saving...',
    cancel: 'Cancel',
    delete: 'Delete',
    close: 'Close',
    backToPlans: 'Back to Plans',
    autoAdvance: 'Auto-advance to next untested',
    actualResultLabel: 'Actual Result & Notes',
    actualResultPlaceholder: 'Record observed behavior, response payload, or error logs...',
    bugTrackingTitle: 'Bug Tracking (Two-Way Task Sync)',
    createBugTask: 'Create Bug Task',
    linkExistingBug: 'Link Existing Task',
    syncBugStatus: 'Sync Status',
    bugCompleted: 'Done',
    bugOpen: 'Open',
    enterWorkbench: 'Execute Run',
    pushReport: 'Push to Chat',
    exportXlsxReport: 'Export Excel Report',
    moduleHealthTitle: 'Module Health Breakdown',
    blockersTitle: 'Failed & Blocked Cases',
    noBlockers: 'No failed or blocked cases. Ready for release.',
    emptyCases: 'No test cases in this module',
    emptyCasesHint: 'Click New Case or batch import via Excel template',
    emptyPlans: 'No test plans yet',
    emptyPlansHint: 'Create a test plan before release to snapshot test cases',
    authRequiredTitle: 'Open inside your workspace',
    authRequiredDesc: 'Internal APIs require a valid workspace Bearer Token.',
    loading: 'Loading...',
    savedSuccess: 'Saved',
  },
}

let currentLocale: Locale = 'zh'
const listeners = new Set<(l: Locale) => void>()

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  if (lower.startsWith('zh')) return 'zh'
  return 'en'
}

export function setAppLocale(next: Locale): void {
  if (currentLocale === next) return
  currentLocale = next
  for (const fn of listeners) fn(next)
}

interface LocaleContextValue {
  locale: Locale
  t: (key: string, vars?: Record<string, string | number>) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (k) => k,
})

function resolveInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  return qp ? normalizeLocale(qp) : normalizeLocale(navigator.language)
}

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLoc] = useState<Locale>(() => {
    const initial = resolveInitialLocale()
    currentLocale = initial
    return initial
  })

  useEffect(() => {
    const onChange = (next: Locale) => setLoc(next)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  return (
    <LocaleContext.Provider
      value={{
        locale,
        t: (key, vars) => {
          let msg = MESSAGES[locale][key] ?? MESSAGES.zh[key] ?? key
          if (vars) {
            for (const [k, v] of Object.entries(vars)) {
              msg = msg.replaceAll(`{${k}}`, String(v))
            }
          }
          return msg
        },
      }}
    >
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
