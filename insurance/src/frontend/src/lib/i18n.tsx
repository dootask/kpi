import { createContext, createElement, useContext, useEffect, useState } from 'react'

export type Locale = 'zh' | 'en'

const listeners = new Set<(loc: Locale) => void>()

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

export function setAppLocale(loc: Locale): void {
  if (currentLocale === loc) return
  currentLocale = loc
  for (const fn of listeners) fn(loc)
}

const dict: Record<Locale, Record<string, string>> = {
  zh: {
    appTitle: '保险理赔',
    tabPolicies: '保单保障',
    tabClaims: '事故案件',
    tabDeadlines: '补件期限',
    tabSettlements: '核赔到账',
    tabSettings: '统计设置',
    newPolicy: '登记保单',
    newIncident: '报案立项',
    exportCsv: '导出台账',
    searchPlaceholder: '搜索保单号、事故号、案件号或保险人（按 / 聚焦）',
    allStatuses: '全部状态',
    refresh: '刷新',
    reset: '重置',
    emptyTitle: '暂无记录',
    emptyDesc: '当前筛选条件下暂无符合的保单或理赔记录',
    kpiAggregateLimit: '在保累计限额',
    kpiConfirmedSettlement: '已确认核赔净额',
    kpiVerifiedPayout: '已核验赔款净到账',
    kpiReceivable: '待收核赔应收余额',
    kpiRemainingLimit: '累计剩余额度',
    kpiDueDeadlines: '待办与延期期限',
    kpiActiveHolds: '争议冻结保全',
    kpiLimitExceptions: '待核超额异常',
    estimateBadge: '估算待保险人核定',
    manualAssessmentBadge: '人工核赔',
    privacyRedactedBadge: '隐私受限',
    retentionHoldBadge: '争议保全冻结',
    expiredInTermHint: '保单已届满，但不阻断保障期内事故理赔',
    outsideTermHint: '事发在保障期外，仅标待核不自动拒赔',
    timezoneLabel: '时区',
    ruleBasisLabel: '规则依据',
    lastVerifiedLabel: '最近人工核验日',
    originalDueLabel: '原截止日',
    currentDueLabel: '当前截止',
    verifyPolicy: '双人核对生效',
    renewPolicy: '续保新建期',
    addEndorsement: '登记批单',
    runEstimate: '透明估赔试算',
    recordSettlement: '录入核赔草稿',
    confirmSettlement: '双人确认占额',
    recordReceipt: '登记分批到账',
    verifyReceipt: '财务核验到账',
    reverseReceipt: '登记退回冲回',
    openDispute: '发起争议保全',
    closeClaim: '结案归档',
    reopenClaim: '复开案件',
    addDocument: '新增材料版本',
    checkDocument: '独立核验材料',
    recordSubmission: '登记提交回执',
    recordSupplement: '登记补件通知',
    addDeadline: '设置人工期限',
    extendDeadline: '延期留痕',
    createTask: '转协作任务',
    save: '保存提交',
    cancel: '取消',
    close: '关闭',
    loading: '正在加载理赔数据…',
    noData: '暂无明细',
    disclaimerBanner:
      '系统估赔与期限倒计时仅供企业理赔协作参考，不构成保险人赔付承诺或法律意见；核赔占额须经双人复核，到账核验仅结清应收余额、不重复扣减保单限额。',
  },
  en: {
    appTitle: 'Insurance Claims',
    tabPolicies: 'Policies',
    tabClaims: 'Claims',
    tabDeadlines: 'Deadlines',
    tabSettlements: 'Settlements',
    tabSettings: 'Analytics & Settings',
    newPolicy: 'New Policy',
    newIncident: 'Report Incident',
    exportCsv: 'Export CSV',
    searchPlaceholder: 'Search policy, incident, claim code or insurer (press /)',
    allStatuses: 'All Statuses',
    refresh: 'Refresh',
    reset: 'Reset',
    emptyTitle: 'No records found',
    emptyDesc: 'No matching policies or claims under current filters',
    kpiAggregateLimit: 'Active Aggregate Limit',
    kpiConfirmedSettlement: 'Confirmed Settlements',
    kpiVerifiedPayout: 'Verified Payout Net',
    kpiReceivable: 'Outstanding Receivable',
    kpiRemainingLimit: 'Remaining Aggregate',
    kpiDueDeadlines: 'Active & Extended Deadlines',
    kpiActiveHolds: 'Retention Holds',
    kpiLimitExceptions: 'Limit Exceptions',
    estimateBadge: 'Estimate Pending Insurer Determination',
    manualAssessmentBadge: 'Manual Assessment Required',
    privacyRedactedBadge: 'Privacy Protected',
    retentionHoldBadge: 'Dispute Retention Hold',
    expiredInTermHint: 'Policy expired; in-term incidents remain claimable',
    outsideTermHint: 'Outside coverage window; flagged for manual review (never auto-denied)',
    timezoneLabel: 'Timezone',
    ruleBasisLabel: 'Rule Basis',
    lastVerifiedLabel: 'Last Manual Verification',
    originalDueLabel: 'Original Due',
    currentDueLabel: 'Current Due',
    verifyPolicy: 'Verify & Activate',
    renewPolicy: 'Renew New Term',
    addEndorsement: 'Add Endorsement',
    runEstimate: 'Run Transparent Estimate',
    recordSettlement: 'Draft Settlement',
    confirmSettlement: 'Dual-Review Confirm',
    recordReceipt: 'Record Payout Receipt',
    verifyReceipt: 'Verify Receipt',
    reverseReceipt: 'Record Reversal',
    openDispute: 'Open Dispute & Hold',
    closeClaim: 'Close Claim',
    reopenClaim: 'Reopen Claim',
    addDocument: 'Add Document Revision',
    checkDocument: 'Independent Check',
    recordSubmission: 'Record Submission Receipt',
    recordSupplement: 'Log Supplement Request',
    addDeadline: 'Configure Deadline',
    extendDeadline: 'Extend Deadline',
    createTask: 'Create Task',
    save: 'Submit',
    cancel: 'Cancel',
    close: 'Close',
    loading: 'Loading insurance claims data...',
    noData: 'No items yet',
    disclaimerBanner:
      'Estimates and deadline countdowns are for internal coordination only and do not constitute insurer commitments or legal advice. Confirmed settlements consume limits atomically; payout receipts settle receivables without double-consuming limits.',
  },
}

interface I18nContextValue {
  locale: Locale
  t: (key: string) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  t: (k) => dict.zh[k] ?? k,
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(currentLocale)

  useEffect(() => {
    const onChange = (loc: Locale) => setLocale(loc)
    listeners.add(onChange)
    return () => {
      listeners.delete(onChange)
    }
  }, [])

  const t = (key: string) => dict[locale][key] ?? dict.zh[key] ?? key

  return createElement(I18nContext.Provider, { value: { locale, t } }, children)
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext)
}

export function formatMoney(minor: number, currency = 'CNY'): string {
  const sign = minor < 0 ? '-' : ''
  const abs = Math.abs(minor)
  const val = (abs / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return `${sign}${currency} ${val}`
}

export function formatDateShort(iso?: string): string {
  if (!iso) return '—'
  return iso.slice(0, 10)
}

export function formatDateTimeShort(iso?: string): string {
  if (!iso) return '—'
  return iso.replace('T', ' ').slice(0, 16)
}
