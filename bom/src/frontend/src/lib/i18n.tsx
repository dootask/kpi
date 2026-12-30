import { createContext, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

const zhDict = {
  appName: '物料清单',
  appSubtitle: 'EBOM / MBOM 结构、损耗试算与版本生效',
  tabBoms: '产品 BOM',
  tabExplode: '展开试算',
  tabWhereUsed: '反查影响',
  tabItems: '物料与单位',
  newBom: '新建 BOM',
  newBomShort: '新建',
  newItem: '新增物料',
  importCsv: 'CSV 导入',
  exportCsv: '导出 CSV',
  searchPlaceholder: '搜索产品编码、名称、版本或工厂（按 / 聚焦）',
  searchItemsPlaceholder: '搜索物料编码、名称或规格（按 / 聚焦）',
  allFactories: '全部工厂',
  allStatuses: '全部状态',
  allTypes: '全部类型',
  resetFilters: '重置',
  filter: '筛选',
  kpiEffective: '生效中版本',
  kpiReviewing: '待会签评审',
  kpiItems: '有效物料',
  kpiPendingApprovals: '待签核节点',
  statusDraft: '草稿',
  statusReviewing: '评审中',
  statusApproved: '已批准',
  statusEffective: '已生效',
  statusSuperseded: '已替代',
  typeFinished: '成品',
  typeSubassembly: '半成品',
  typeComponent: '标准件/零件',
  typeRaw: '原材料',
  typePhantom: '虚拟件',
  typeOptional: '可选件',
  roleQuality: '质量会签',
  roleManufacturing: '制造会签',
  roleCost: '成本会签',
  colProduct: '产品 / 规格',
  colRevision: '版本 / 类型',
  colFactory: '工厂与生效区间',
  colLines: '结构行数',
  colStatus: '状态与会签',
  colCost: '预估成本',
  colActions: '操作',
  costHidden: '无成本权限',
  readOnlyBadge: '只读快照',
  openDetail: '查看结构',
  copyRevision: '复制修订',
  validateBom: '合规校验',
  submitReview: '提交会签',
  withdrawDraft: '撤回草稿',
  activateEffective: '发布生效',
  addLine: '新增结构行',
  editLine: '编辑结构行',
  deleteLine: '删除行',
  noData: '暂无符合条件的记录',
  loading: '加载中…',
  save: '保存',
  cancel: '取消',
  confirm: '确认',
  close: '关闭',
  retry: '重试',
  refresh: '刷新',
  explodeTitle: '多层级精确分数展开与损耗试算',
  explodeQty: '展开套数',
  explodeDate: '生效基准日期',
  explodeAltStrategy: '替代料策略',
  altPrimary: '默认主料优先',
  altSubstitute: '启用替代料（如钛合金）',
  altLowestCost: '最低成本优先',
  runExplode: '执行试算',
  rollupSummary: '合并物料需求汇总（精确分数，零浮点漂移）',
  treeTrace: '多层级展开明细（可追溯父节点）',
  whereUsedTitle: '零件反查父项与受影响工单分析',
  selectComponent: '选择待反查零件',
  costDeltaSim: '成本变动模拟 (%)',
  runWhereUsed: '执行反查',
  parentBoms: '所属父项 BOM',
  affectedWorkOrders: '受影响生产工单（契约引用）',
  uomsAndConversions: '计量单位与精确分数换算',
  addConversion: '新增换算规则',
  auditLog: '追加审计日志',
  attachments: '工程附件',
  uploadAttachment: '上传附件',
  approvalSection: '并行会签（质量 / 制造 / 成本）',
  approvePass: '签核通过',
  approveReject: '驳回草稿',
  validationPassed: '校验全部通过，无循环引用、孤儿节点或替代组冲突',
  validationFailed: '发现校验错误，请按行修复后再提交',
  downloadErrorCsv: '下载错误 CSV',
  frozenNotice: '该版本已冻结快照并生效/替代，结构行严格只读。如需变更请点击「复制修订」。',
  csvPreviewTitle: '物料 CSV 导入预览（UTF-8 BOM）',
  csvCommitBtn: '提交有效行入库',
  confirmSubmitTitle: '确认提交并行会签',
  confirmSubmitBody: '提交前系统将执行循环引用、单位换算与替代组完整性校验，校验通过后通知质量、制造与成本并行会签。',
  confirmEffectiveTitle: '确认发布版本生效',
  confirmEffectiveBody: '生效后将冻结当前结构快照与签核证据，版本转为只读不可删改。若同工厂存在重叠生效区间将按选择处理。',
  confirmWithdrawTitle: '确认撤回至草稿',
  confirmWithdrawBody: '撤回后已签核记录将被清空，版本退回草稿状态以便重新编辑。',
  confirmDeleteLineTitle: '确认删除结构行',
  confirmDeleteLineBody: '将从当前草稿版本中移除该物料行，删除后不可恢复。',
  outboxTitle: '本地 Outbox 事件队列',
  longTerm: '长期有效',
} as const

type DictKey = keyof typeof zhDict

const enDict: Record<DictKey, string> = {
  appName: 'Bill of Materials',
  appSubtitle: 'EBOM / MBOM Structures, Exact Scrap & Effectivity',
  tabBoms: 'BOMs',
  tabExplode: 'Explosion',
  tabWhereUsed: 'Where-Used',
  tabItems: 'Items & UOMs',
  newBom: 'New BOM',
  newBomShort: 'New',
  newItem: 'New Item',
  importCsv: 'Import CSV',
  exportCsv: 'Export CSV',
  searchPlaceholder: 'Search product code, name, revision, factory (press /)',
  searchItemsPlaceholder: 'Search item code, name, or spec (press /)',
  allFactories: 'All Factories',
  allStatuses: 'All Statuses',
  allTypes: 'All Types',
  resetFilters: 'Reset',
  filter: 'Filter',
  kpiEffective: 'Effective BOMs',
  kpiReviewing: 'In Review',
  kpiItems: 'Active Items',
  kpiPendingApprovals: 'Pending Sign-offs',
  statusDraft: 'Draft',
  statusReviewing: 'Reviewing',
  statusApproved: 'Approved',
  statusEffective: 'Effective',
  statusSuperseded: 'Superseded',
  typeFinished: 'Finished',
  typeSubassembly: 'Subassembly',
  typeComponent: 'Component',
  typeRaw: 'Raw Material',
  typePhantom: 'Phantom',
  typeOptional: 'Optional',
  roleQuality: 'Quality',
  roleManufacturing: 'Manufacturing',
  roleCost: 'Cost',
  colProduct: 'Product / Spec',
  colRevision: 'Rev / Type',
  colFactory: 'Factory & Effectivity',
  colLines: 'Lines',
  colStatus: 'Status & Approvals',
  colCost: 'Est. Cost',
  colActions: 'Actions',
  costHidden: 'Restricted',
  readOnlyBadge: 'Read-only Snapshot',
  openDetail: 'Inspect',
  copyRevision: 'Copy Rev',
  validateBom: 'Validate',
  submitReview: 'Submit Review',
  withdrawDraft: 'Withdraw',
  activateEffective: 'Activate',
  addLine: 'Add Line',
  editLine: 'Edit Line',
  deleteLine: 'Delete Line',
  noData: 'No matching records found',
  loading: 'Loading...',
  save: 'Save',
  cancel: 'Cancel',
  confirm: 'Confirm',
  close: 'Close',
  retry: 'Retry',
  refresh: 'Refresh',
  explodeTitle: 'Multi-Level Exact Rational Explosion & Scrap Calculator',
  explodeQty: 'Batch Quantity',
  explodeDate: 'As-Of Date',
  explodeAltStrategy: 'Alternative Strategy',
  altPrimary: 'Default Primary',
  altSubstitute: 'Use Substitute (e.g. Titanium)',
  altLowestCost: 'Lowest Unit Cost',
  runExplode: 'Run Explosion',
  rollupSummary: 'Rolled-Up Material Demand (Exact Fractions, Zero Float Drift)',
  treeTrace: 'Multi-Level Traceable Structure',
  whereUsedTitle: 'Component Where-Used & Work Order Impact Analysis',
  selectComponent: 'Target Component',
  costDeltaSim: 'Cost Delta Sim (%)',
  runWhereUsed: 'Trace Parents',
  parentBoms: 'Parent BOMs',
  affectedWorkOrders: 'Affected Work Orders (Contract Refs)',
  uomsAndConversions: 'Units of Measure & Exact Conversions',
  addConversion: 'Add Conversion',
  auditLog: 'Append-Only Audit Trail',
  attachments: 'Engineering Attachments',
  uploadAttachment: 'Upload File',
  approvalSection: 'Parallel Approvals (Quality / Manufacturing / Cost)',
  approvePass: 'Approve',
  approveReject: 'Reject to Draft',
  validationPassed: 'All validations passed with no cycles, orphans, or conflicts',
  validationFailed: 'Validation errors found — fix line issues before submitting',
  downloadErrorCsv: 'Download Error CSV',
  frozenNotice: 'This revision is a frozen read-only snapshot. Use "Copy Rev" to create an editable draft.',
  csvPreviewTitle: 'CSV Item Import Preview (UTF-8 BOM)',
  csvCommitBtn: 'Commit Valid Rows',
  confirmSubmitTitle: 'Confirm Review Submission',
  confirmSubmitBody: 'The validator will check circular references, UOM conversions, and alternative groups before routing to Quality, Manufacturing, and Cost reviewers.',
  confirmEffectiveTitle: 'Confirm Revision Activation',
  confirmEffectiveBody: 'Activating freezes an immutable snapshot and makes this revision read-only.',
  confirmWithdrawTitle: 'Confirm Withdraw to Draft',
  confirmWithdrawBody: 'Withdrawing resets existing sign-offs and returns this revision to draft status.',
  confirmDeleteLineTitle: 'Confirm Delete Line',
  confirmDeleteLineBody: 'Remove this component line from the current draft revision?',
  outboxTitle: 'Local Outbox Queue',
  longTerm: 'Open-ended',
}

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: Locale = readInitialLocale()
const listeners = new Set<() => void>()

export function setAppLocale(next: Locale): void {
  if (currentLocale === next) return
  currentLocale = next
  for (const fn of listeners) fn()
}

interface I18nCtx {
  locale: Locale
  t: (key: DictKey) => string
}

const Ctx = createContext<I18nCtx>({
  locale: 'zh',
  t: (k) => zhDict[k],
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)
  useEffect(() => {
    const sync = () => setLocale(currentLocale)
    listeners.add(sync)
    return () => {
      listeners.delete(sync)
    }
  }, [])
  const dict = locale === 'en' ? enDict : zhDict
  return (
    <Ctx.Provider value={{ locale, t: (k) => dict[k] }}>
      {children}
    </Ctx.Provider>
  )
}

export function useI18n(): I18nCtx {
  return useContext(Ctx)
}
