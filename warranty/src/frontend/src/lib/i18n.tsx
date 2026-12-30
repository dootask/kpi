import React, { createContext, useContext, useMemo, useState } from 'react'

export type Lang = 'zh' | 'en'

const ZH: Record<string, string> = {
  appTitle: '保修服务',
  tabClaims: '报修案件',
  tabPolicies: '政策与资产',
  tabAnalytics: '保修分析',
  tabGovernance: '通知与治理',
  newClaim: '新建报修',
  newPolicy: '新建政策',
  newAsset: '登记资产 / CSV',
  exportCsv: '导出 CSV',
  reset: '重置',
  saveView: '保存视图',
  allStatuses: '全部状态',
  allRegions: '全部区域',
  allPolicies: '全部政策',
  repeatOnly: '仅90天重复故障',
  filterSerial: '按序列号筛选',
  filterClaimNo: '按案件号筛选',
  kpiActive: '进行中案件',
  kpiFtf: '一次修复率',
  kpiRepeat: '90天重复故障',
  kpiAvgHours: '平均处理时长',
  kpiFixedDenom: '已关闭案件分母',
  status_received: '已受理',
  status_verifying: '待核验/补证',
  status_eligible: '判定保内',
  status_ineligible: '判定保外',
  status_authorized: '已授权',
  status_in_repair: '维修中',
  status_awaiting_customer: '待客户确认',
  status_completed: '已确认待结案',
  status_closed: '已关闭',
  status_on_hold: '已挂起',
  status_reopened: '已重开',
  verdict_pending: '未核验',
  verdict_in_warranty: '保内',
  verdict_pending_proof: '待补证',
  verdict_out_of_warranty: '保外',
  mode_remote_guide: '远程指导',
  mode_onsite_repair: '上门维修',
  mode_mail_in: '寄修服务',
  mode_replacement: '整机换新',
  mode_goodwill: '善后关怀',
  test_passed: '测试通过',
  test_failed: '测试未通过',
  test_waived: '豁免测试',
  test_pending: '待测试',
  repeatBadge: '90天重复故障',
  escalatedBadge: '已升级',
  noClaims: '当前筛选条件下暂无保修案件',
  subPolicies: '冻结保修政策',
  subAssets: '在保序列与批次台账',
  publishVersion: '发布新版本',
  frozenTip: '政策按生效日冻结，新版本绝不追溯历史资格判定',
  cancel: '取消',
  submit: '提交',
  saving: '提交中...',
  close: '关闭',
  reopen: '重开',
  hold: '挂起',
  retry: '重试投递',
  grantRole: '新增授权',
  revoke: '撤销',
}

const EN: Record<string, string> = {
  appTitle: 'Warranty Service',
  tabClaims: 'Claims',
  tabPolicies: 'Policies & Assets',
  tabAnalytics: 'Analytics',
  tabGovernance: 'Outbox & Governance',
  newClaim: 'New Claim',
  newPolicy: 'New Policy',
  newAsset: 'Register / CSV',
  exportCsv: 'Export CSV',
  reset: 'Reset',
  saveView: 'Save View',
  allStatuses: 'All Statuses',
  allRegions: 'All Regions',
  allPolicies: 'All Policies',
  repeatOnly: '90d Repeat Only',
  filterSerial: 'Filter by serial no',
  filterClaimNo: 'Filter by claim no',
  kpiActive: 'Active Claims',
  kpiFtf: 'First-Time Fix',
  kpiRepeat: '90d Repeat Faults',
  kpiAvgHours: 'Avg Resolution',
  kpiFixedDenom: 'Closed Denominator',
  status_received: 'Received',
  status_verifying: 'Verifying',
  status_eligible: 'Eligible',
  status_ineligible: 'Ineligible',
  status_authorized: 'Authorized',
  status_in_repair: 'In Repair',
  status_awaiting_customer: 'Awaiting Customer',
  status_completed: 'Completed',
  status_closed: 'Closed',
  status_on_hold: 'On Hold',
  status_reopened: 'Reopened',
  verdict_pending: 'Pending',
  verdict_in_warranty: 'In Warranty',
  verdict_pending_proof: 'Pending Proof',
  verdict_out_of_warranty: 'Out of Warranty',
  mode_remote_guide: 'Remote Guide',
  mode_onsite_repair: 'Onsite Repair',
  mode_mail_in: 'Mail-In Repair',
  mode_replacement: 'Replacement',
  mode_goodwill: 'Goodwill',
  test_passed: 'Passed',
  test_failed: 'Failed',
  test_waived: 'Waived',
  test_pending: 'Pending',
  repeatBadge: '90d Repeat',
  escalatedBadge: 'Escalated',
  noClaims: 'No warranty claims match the current filters',
  subPolicies: 'Frozen Policies',
  subAssets: 'Covered Assets Registry',
  publishVersion: 'New Version',
  frozenTip: 'Policies freeze on effective date; new versions never retroactively alter past checks',
  cancel: 'Cancel',
  submit: 'Submit',
  saving: 'Saving...',
  close: 'Close',
  reopen: 'Reopen',
  hold: 'Hold',
  retry: 'Retry',
  grantRole: 'Grant Role',
  revoke: 'Revoke',
}

interface I18nCtx {
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: string) => string
}

const Ctx = createContext<I18nCtx>({
  lang: 'zh',
  setLang: () => {},
  t: (k) => ZH[k] || k,
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    const sp = new URLSearchParams(window.location.search)
    const raw = sp.get('lang') || navigator.language || 'zh'
    return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  })

  const value = useMemo<I18nCtx>(
    () => ({
      lang,
      setLang,
      t: (key: string) => (lang === 'zh' ? ZH[key] : EN[key]) || key,
    }),
    [lang],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n() {
  return useContext(Ctx)
}
