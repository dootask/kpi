import { createContext, createElement, useContext, useEffect, useState } from 'react'

export type AppLocale = 'zh' | 'en'

const dict = {
  zh: {
    appTitle: '陈列巡店',
    tabPlans: '陈列方案',
    tabTasks: '门店任务',
    tabCapture: '巡店拍照',
    tabRemediation: '整改复验',
    tabBoard: '区域看板',
    searchPlaceholder: '搜索门店、方案编码或槽位（按 / 聚焦）',
    allRegions: '全部区域',
    allStatuses: '全部状态',
    allStoreTypes: '全部店型',
    resetFilters: '重置',
    newPlan: '新建方案',
    storesAndFixtures: '门店货架',
    exportReport: '导出报告',
    refresh: '刷新',
    loading: '加载中…',
    noData: '暂无记录',
    standaloneNotice: '当前处于独立预览模式，请在工作台内打开以使用完整身份与权限功能。',
    authRequired: '需要工作台身份凭证，请在已登录的工作台窗口中打开本应用。',
    rawCompliance: '原始巡店合规率',
    postFixCompliance: '整改后合规率',
    unverifiedSlots: '不可核验槽位',
    missingMustHave: '必陈缺失',
    openIssues: '待整改/待复验',
    incompleteVisits: '未完成任务',
    pausedVisits: '撤版暂停',
    activePlans: '生效方案',
    storeCount: '门店数',
    dimensionVerified: '尺寸已核验',
    dimensionUnverified: '尺寸未校验',
    requiredSlot: '必查',
    optionalSlot: '常规',
    svgView: '货架图',
    tableView: '槽位表',
    keyboardHint: '键盘：方向键切换槽位，+/- 调整排面',
    shelfCapacity: '层板宽度利用率',
    overflowWarning: '超宽阻断',
    facings: '排面',
    targetQty: '目标陈列量',
    orientation: '朝向',
    orientFront: '正面',
    orientSide: '侧面',
    orientRotated: '横放',
    validatePlan: '校验容量',
    saveDraft: '保存草稿',
    submitReview: '提交审核',
    approvePlan: '审核通过',
    returnPlan: '退回修改',
    publishPlan: '冻结发布',
    withdrawPlan: '紧急撤回',
    assignStores: '分配门店',
    cloneVersion: '复制新版',
    startVisit: '开始巡店',
    openCapture: '进入拍照',
    submitVisit: '提交巡店',
    reviewApprove: '审核通过并建问题单',
    reviewReturn: '退回重拍',
    reassignVisit: '撤版重分配',
    saveOfflineDraft: '暂存本机草稿',
    syncNow: '立即同步',
    clearSyncedCache: '清理已同步缓存',
    offlineQueueTitle: '本机弱网队列（账号隔离，上限 100 MB）',
    conflictBannerTitle: '方案已紧急撤回（409 冲突保护）',
    conflictBannerDesc: '本机未同步草稿与照片已完整保留，不会自动套用新版本判通过；请联系督导显式重新分配任务。',
    uploadPhoto: '上传照片',
    overviewPhoto: '全景图',
    detailPhoto: '局部图',
    fixPhoto: '整改补图',
    exifStripped: '衍生图已剥离 GPS/EXIF',
    addAnnotation: '添加框选标注',
    requestExemption: '申请不适用豁免',
    approveExemption: '总部批准豁免',
    rejectExemption: '驳回豁免',
    submitFix: '提交整改补图',
    verifyPass: '独立复验通过',
    verifyReject: '驳回继续整改',
    selfVerifyBlocked: '整改提交人与复验人必须不同，禁止自验',
    createHostTask: '转为工作台任务',
    replenishmentRef: '补货建议引用号（不扣仓库库存）',
    preExemptionBaseline: '豁免前原始口径',
    compareStandard: '标准排面',
    compareDefect: '原缺陷图',
    compareFix: '整改补图',
    statusDraft: '草稿',
    statusInReview: '待审核',
    statusApproved: '已批准',
    statusActive: '生效中',
    statusSuperseded: '已替代',
    statusWithdrawn: '已撤回',
    statusAssigned: '待执行',
    statusInProgress: '巡店中',
    statusSubmitted: '已提交',
    statusReviewing: '审核中',
    statusCompleted: '已完成',
    statusPaused: '已暂停',
    statusCancelled: '已取消',
    statusReassigned: '已重派',
    resPass: '通过',
    resFail: '不符',
    resUnverified: '待核验',
    resNotApplicable: '不适用',
    resPending: '待查',
    issueOpen: '待整改',
    issueFixing: '整改中',
    issuePendingVerify: '待独立复验',
    issueVerified: '已复验通过',
    reasonOutOfStock: '缺货',
    reasonMisplaced: '摆错位置',
    reasonInsufficientFacings: '排面不足',
    reasonDamagedMaterial: '物料损坏',
    reasonMissingPhoto: '必查缺图',
    reasonOther: '其他异常',
    cancel: '取消',
    confirm: '确认',
    save: '保存',
    close: '关闭',
  },
  en: {
    appTitle: 'Planogram',
    tabPlans: 'Planograms',
    tabTasks: 'Store Tasks',
    tabCapture: 'Visit Capture',
    tabRemediation: 'Remediation',
    tabBoard: 'Regional Board',
    searchPlaceholder: 'Search stores, plan codes, or slots (press /)',
    allRegions: 'All Regions',
    allStatuses: 'All Statuses',
    allStoreTypes: 'All Store Types',
    resetFilters: 'Reset',
    newPlan: 'New Plan',
    storesAndFixtures: 'Stores & Fixtures',
    exportReport: 'Export',
    refresh: 'Refresh',
    loading: 'Loading…',
    noData: 'No records found',
    standaloneNotice: 'Running in standalone mode. Open inside the workspace for full identity and permission context.',
    authRequired: 'Workspace authentication token required. Open this app inside a signed-in workspace session.',
    rawCompliance: 'Raw Compliance',
    postFixCompliance: 'Post-Fix Compliance',
    unverifiedSlots: 'Unverified Slots',
    missingMustHave: 'Missing Must-Have',
    openIssues: 'Open / Pending Verify',
    incompleteVisits: 'Incomplete Visits',
    pausedVisits: 'Paused (Withdrawn)',
    activePlans: 'Active Plans',
    storeCount: 'Stores',
    dimensionVerified: 'Dimensions Verified',
    dimensionUnverified: 'Unverified Size',
    requiredSlot: 'Required',
    optionalSlot: 'Standard',
    svgView: 'Shelf SVG',
    tableView: 'Slot Table',
    keyboardHint: 'Keys: Arrows select slot, +/- adjust facings',
    shelfCapacity: 'Shelf Width Usage',
    overflowWarning: 'Width Overflow',
    facings: 'Facings',
    targetQty: 'Target Qty',
    orientation: 'Orientation',
    orientFront: 'Front',
    orientSide: 'Side',
    orientRotated: 'Rotated',
    validatePlan: 'Validate',
    saveDraft: 'Save Draft',
    submitReview: 'Submit Review',
    approvePlan: 'Approve',
    returnPlan: 'Return',
    publishPlan: 'Freeze & Publish',
    withdrawPlan: 'Emergency Withdraw',
    assignStores: 'Assign Stores',
    cloneVersion: 'Clone Version',
    startVisit: 'Start Visit',
    openCapture: 'Capture',
    submitVisit: 'Submit Visit',
    reviewApprove: 'Approve & Open Issues',
    reviewReturn: 'Return for Retake',
    reassignVisit: 'Reassign Visit',
    saveOfflineDraft: 'Save Local Draft',
    syncNow: 'Sync Now',
    clearSyncedCache: 'Clear Synced Cache',
    offlineQueueTitle: 'Local Offline Queue (Account-Isolated, 100 MB Cap)',
    conflictBannerTitle: 'Plan Emergency Withdrawn (409 Conflict Protection)',
    conflictBannerDesc: 'Unsynced local draft and photos are preserved and will not auto-pass under a newer version. Ask a supervisor to reassign.',
    uploadPhoto: 'Upload Photo',
    overviewPhoto: 'Overview',
    detailPhoto: 'Detail',
    fixPhoto: 'Fix Photo',
    exifStripped: 'GPS/EXIF stripped on derivative',
    addAnnotation: 'Add Box Annotation',
    requestExemption: 'Request Exemption',
    approveExemption: 'HQ Approve Exemption',
    rejectExemption: 'Reject Exemption',
    submitFix: 'Submit Fix Photo',
    verifyPass: 'Verify Pass',
    verifyReject: 'Reject Fix',
    selfVerifyBlocked: 'Submitter cannot self-verify remediation',
    createHostTask: 'Create Workspace Task',
    replenishmentRef: 'Replenishment Reference (No Inventory Mutation)',
    preExemptionBaseline: 'Pre-Exemption Baseline',
    compareStandard: 'Standard',
    compareDefect: 'Defect Photo',
    compareFix: 'Fix Photo',
    statusDraft: 'Draft',
    statusInReview: 'In Review',
    statusApproved: 'Approved',
    statusActive: 'Active',
    statusSuperseded: 'Superseded',
    statusWithdrawn: 'Withdrawn',
    statusAssigned: 'Assigned',
    statusInProgress: 'In Progress',
    statusSubmitted: 'Submitted',
    statusReviewing: 'Reviewing',
    statusCompleted: 'Completed',
    statusPaused: 'Paused',
    statusCancelled: 'Cancelled',
    statusReassigned: 'Reassigned',
    resPass: 'Pass',
    resFail: 'Fail',
    resUnverified: 'Unverified',
    resNotApplicable: 'N/A',
    resPending: 'Pending',
    issueOpen: 'Open',
    issueFixing: 'Fixing',
    issuePendingVerify: 'Pending Verify',
    issueVerified: 'Verified',
    reasonOutOfStock: 'Out of Stock',
    reasonMisplaced: 'Misplaced',
    reasonInsufficientFacings: 'Low Facings',
    reasonDamagedMaterial: 'Damaged POP',
    reasonMissingPhoto: 'Missing Photo',
    reasonOther: 'Other',
    cancel: 'Cancel',
    confirm: 'Confirm',
    save: 'Save',
    close: 'Close',
  },
} as const

export type MessageKey = keyof typeof dict.zh

export function normalizeLocale(raw?: string | null): AppLocale {
  const s = (raw || '').toLowerCase()
  if (s.startsWith('zh')) return 'zh'
  return 'en'
}

function initialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language || 'zh')
}

let currentLocale: AppLocale = initialLocale()
const listeners = new Set<(loc: AppLocale) => void>()

export function setAppLocale(loc: AppLocale): void {
  currentLocale = loc
  if (typeof document !== 'undefined') {
    document.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en'
  }
  for (const fn of listeners) fn(loc)
}

const I18nContext = createContext<{
  locale: AppLocale
  t: (key: MessageKey) => string
}>({
  locale: currentLocale,
  t: (key) => dict[currentLocale][key],
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<AppLocale>(currentLocale)

  useEffect(() => {
    const fn = (next: AppLocale) => setLocale(next)
    listeners.add(fn)
    document.documentElement.lang = currentLocale === 'zh' ? 'zh-CN' : 'en'
    return () => {
      listeners.delete(fn)
    }
  }, [])

  const t = (key: MessageKey) => dict[locale][key]
  return createElement(I18nContext.Provider, { value: { locale, t } }, children)
}

export function useI18n() {
  return useContext(I18nContext)
}
