import React, { createContext, useContext } from 'react'
import type { Lang } from './types'

const dict = {
  zh: {
    appName: '权限复核',
    tabCampaigns: '复核活动',
    tabReviews: '待我复核',
    tabRevocations: '待回收与核验',
    tabAccounts: '账号与漂移',
    tabReports: '报告设置',

    kpiCoverage: '复核覆盖率',
    kpiRevocation: '回收完成率',
    kpiPendingReviews: '待复核权限',
    kpiAnomalies: '异常与无主账号',
    kpiConflicts: '阶段冲突队列',
    kpiDriftDen: '漂移补充分母',

    newCampaign: '新建复核活动',
    importSnapshot: '导入权限快照',
    registerSystem: '登记系统',
    refresh: '刷新',
    searchPlaceholder: '搜索账号、权限、系统或活动（按 / 聚焦）',
    allCampaigns: '全部活动',
    allStatuses: '全部状态',
    resetFilters: '重置',
    groupByEmployee: '按员工分组',
    groupBySystem: '按系统分组',
    conflictsOnly: '仅看冲突队列',
    anomaliesOnly: '仅看异常账号',

    // Actions
    previewRouting: '路由预检',
    startCampaign: '启动活动',
    genExecutionList: '生成 IT 回收清单',
    checkDrift: '漂移比对',
    closeCampaign: '关闭活动',
    abortCampaign: '正式中止',
    deleteDraft: '删除草稿',
    decide: '提交决定',
    delegate: '指派替补/转交',
    resolveConflict: '独立裁定冲突',
    reopen: '重开复核',
    batchRetain: '批量保留（仅低敏）',
    batchRevoke: '批量撤销',
    itClaimTicket: 'IT 领办工单',
    itReportExec: 'IT 回报撤权路径',
    independentVerify: '独立快照复验',
    claimOwner: '认领责任人',
    viewSnapshot: '查看快照',
    exportReviews: '导出复核清单（脱敏 CSV）',
    exportRevocations: '导出回收核验清单（脱敏 CSV）',
    sweepExceptions: '巡检到期例外',
    saveSettings: '保存配置',
    cancel: '取消',
    confirm: '确认',
    submit: '提交',

    // Status labels
    stDraft: '草稿',
    stReady: '就绪',
    stRunning: '复核进行中',
    stCollectingExecution: '待 IT 回收',
    stVerifying: '独立复验中',
    stClosed: '已关闭',
    stCancelled: '已取消',
    stAborted: '已中止',
    stPending: '待复核',
    stDecided: '已决定',
    stConflict: '阶段冲突',
    stReopened: '已重开',
    stDispatched: '已领办',
    stReportedDone: 'IT 已回报',
    stVerified: '复验通过',
    stFailed: '复验失败',
    stUnknown: '未知（范围不全）',

    // Risk & Decision labels
    riskLow: '低敏',
    riskMedium: '中敏',
    riskHigh: '高敏',
    riskCritical: '极高敏',
    decRetain: '保留',
    decRevoke: '撤销',
    decDowngrade: '降权',
    decException: '限期例外',

    // Principal / routing badges
    pEmployee: '员工',
    pExternal: '外部顾问',
    pServiceAccount: '服务账号',
    pOrphan: '孤儿账号',
    empActive: '在岗',
    empTerminated: '已离职',
    empExpiring: '即将到期',
    empUnknown: '状态未知',
    rtReady: '路由就绪',
    rtNeedsOwner: '缺责任人（异常队列）',
    rtSelfBlocked: '自审阻断（待选替补）',

    // Section headers & hints
    twoStageLabel: '双阶段复核',
    supplementalTag: '补充复核',
    inheritancePaths: '授权继承路径',
    requiredPaths: '应移除路径',
    removedPaths: 'IT 已报移除',
    noData: '暂无匹配记录',
    closeBlockedTitle: '活动关闭被门禁阻断',
    itNotice:
      'IT 执行员仅负责领办工单与回报撤权路径；最终「复验通过」仅能由独立复验人对照完整新快照确认。',
    selfReviewBanner: '严禁自审：经理本人权限须由替补复核人接办',
    highRiskNoBatch: '高敏权限禁止批量保留，请逐项人工复核确认',
    methodologyTitle: '双分母统计口径说明',
    auditTrailTitle: '不可变审计日志（追加写）',
    templatesTitle: '版本化模板',
    roleBindingsTitle: '域角色绑定与配置',
    systemsTitle: '受控系统与数据新鲜度',
    snapshotsTitle: '不可变权限快照',
    principalsTitle: '账号清单与异常检测',
  },
  en: {
    appName: 'Access Review',
    tabCampaigns: 'Campaigns',
    tabReviews: 'My Reviews',
    tabRevocations: 'Revocations & Verify',
    tabAccounts: 'Accounts & Drift',
    tabReports: 'Reports & Settings',

    kpiCoverage: 'Review Coverage',
    kpiRevocation: 'Revocation Verified',
    kpiPendingReviews: 'Pending Reviews',
    kpiAnomalies: 'Account Anomalies',
    kpiConflicts: 'Conflict Queue',
    kpiDriftDen: 'Drift Supplement',

    newCampaign: 'New Campaign',
    importSnapshot: 'Import Snapshot',
    registerSystem: 'Register System',
    refresh: 'Refresh',
    searchPlaceholder: 'Search account, entitlement, system or campaign (press /)',
    allCampaigns: 'All Campaigns',
    allStatuses: 'All Statuses',
    resetFilters: 'Reset',
    groupByEmployee: 'By Account',
    groupBySystem: 'By System',
    conflictsOnly: 'Conflicts Only',
    anomaliesOnly: 'Anomalies Only',

    previewRouting: 'Routing Preview',
    startCampaign: 'Start Campaign',
    genExecutionList: 'IT Execution List',
    checkDrift: 'Drift Check',
    closeCampaign: 'Close Campaign',
    abortCampaign: 'Abort',
    deleteDraft: 'Delete Draft',
    decide: 'Decide',
    delegate: 'Assign Substitute',
    resolveConflict: 'Resolve Conflict',
    reopen: 'Reopen',
    batchRetain: 'Batch Retain (Low Risk)',
    batchRevoke: 'Batch Revoke',
    itClaimTicket: 'IT Claim Ticket',
    itReportExec: 'IT Report Removal',
    independentVerify: 'Independent Verify',
    claimOwner: 'Assign Owner',
    viewSnapshot: 'Inspect Snapshot',
    exportReviews: 'Export Reviews (Masked CSV)',
    exportRevocations: 'Export Revocations (Masked CSV)',
    sweepExceptions: 'Sweep Expired Exceptions',
    saveSettings: 'Save Settings',
    cancel: 'Cancel',
    confirm: 'Confirm',
    submit: 'Submit',

    stDraft: 'Draft',
    stReady: 'Ready',
    stRunning: 'Running',
    stCollectingExecution: 'IT Revoking',
    stVerifying: 'Verifying',
    stClosed: 'Closed',
    stCancelled: 'Cancelled',
    stAborted: 'Aborted',
    stPending: 'Pending',
    stDecided: 'Decided',
    stConflict: 'Conflict',
    stReopened: 'Reopened',
    stDispatched: 'Dispatched',
    stReportedDone: 'IT Reported',
    stVerified: 'Verified',
    stFailed: 'Verify Failed',
    stUnknown: 'Unknown (Partial)',

    riskLow: 'Low',
    riskMedium: 'Medium',
    riskHigh: 'High',
    riskCritical: 'Critical',
    decRetain: 'Retain',
    decRevoke: 'Revoke',
    decDowngrade: 'Downgrade',
    decException: 'Time-boxed Exception',

    pEmployee: 'Employee',
    pExternal: 'External',
    pServiceAccount: 'Service Acct',
    pOrphan: 'Orphan',
    empActive: 'Active',
    empTerminated: 'Terminated',
    empExpiring: 'Expiring',
    empUnknown: 'Unknown',
    rtReady: 'Routed',
    rtNeedsOwner: 'Ownerless Queue',
    rtSelfBlocked: 'Self-Review Blocked',

    twoStageLabel: 'Two-Stage',
    supplementalTag: 'Supplemental',
    inheritancePaths: 'Grant Paths',
    requiredPaths: 'Required Paths',
    removedPaths: 'IT Removed',
    noData: 'No matching records',
    closeBlockedTitle: 'Campaign Close Blocked',
    itNotice:
      'IT executors claim tickets and report removed paths; final Verified status requires an independent verifier checking a complete snapshot.',
    selfReviewBanner:
      'Self-review forbidden: manager entitlements must be reviewed by a substitute',
    highRiskNoBatch:
      'High-risk entitlements cannot be batch-retained; decide each individually',
    methodologyTitle: 'Separate Denominator Methodology',
    auditTrailTitle: 'Immutable Audit Trail (Append-Only)',
    templatesTitle: 'Versioned Templates',
    roleBindingsTitle: 'Domain Role Bindings & Settings',
    systemsTitle: 'Controlled Systems & Freshness',
    snapshotsTitle: 'Immutable Permission Snapshots',
    principalsTitle: 'Accounts & Anomaly Detection',
  },
} as const

export type I18nKey = keyof typeof dict.zh

const I18nContext = createContext<{
  lang: Lang
  t: (k: I18nKey) => string
}>({
  lang: 'zh',
  t: (k) => dict.zh[k],
})

export function I18nProvider({
  lang,
  children,
}: {
  lang: Lang
  children: React.ReactNode
}) {
  const t = (k: I18nKey) => dict[lang][k] ?? dict.zh[k]
  return (
    <I18nContext.Provider value={{ lang, t }}>{children}</I18nContext.Provider>
  )
}

export function useI18n() {
  return useContext(I18nContext)
}
