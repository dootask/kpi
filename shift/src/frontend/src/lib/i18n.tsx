import React, { createContext, useContext, useMemo, useState } from 'react'

export type Lang = 'zh' | 'en'

const ZH: Record<string, string> = {
  appName: '员工排班',
  tabRoster: '排班表',
  tabSwaps: '换班审批',
  tabAttendance: '出勤核验',
  tabStaff: '员工与资格',
  tabReports: '覆盖与报表',
  settings: '规则与运维',
  allStores: '全部门店',
  allPositions: '全部岗位',
  allStatuses: '全部状态',
  reset: '重置',
  saveView: '保存视图',
  exportCsv: '导出交接班 CSV',
  newRoster: '新建周排班',
  addShift: '新增班次',
  aiPreview: '智能补齐预览',
  publishRoster: '发布排班',
  newVersion: '创建新版本',
  requestSwap: '发起换班',
  confirmAttendance: '确认出勤',
  importCsv: 'CSV 批量导入',
  addEmployee: '新增员工',
  addQual: '登记资格',
  addUnavail: '登记不可用',
  kpiCoverage: '岗位覆盖率',
  kpiAssignments: '本周排班人次',
  kpiGaps: '待补覆盖缺口',
  kpiPendingSwaps: '待处理换班',
  kpiAbsence: '缺勤率',
  kpiTempAdjust: '临时调班率',
  kpiOvertime: '加班预警',
  kpiOvernight: '跨午夜班次',
  statusDraft: '草稿',
  statusReview: '待复核',
  statusPublished: '已发布',
  statusActive: '执行中',
  statusClosed: '已归档',
  swapRequested: '待对方确认',
  swapAccepted: '双方同意·待主管批',
  swapApproved: '已批准',
  swapApplied: '已生效',
  swapRejected: '已驳回',
  attPresent: '正常到岗',
  attLate: '迟到',
  attEarlyLeave: '早退',
  attAbsent: '缺勤',
  attReplaced: '替班到岗',
  qualActive: '有效',
  qualExpired: '已过期',
  qualRevoked: '已吊销',
  empActive: '在职',
  empResigned: '已离职',
  btnAccept: '同意换班',
  btnApprove: '主管批准生效',
  btnReject: '驳回',
  btnRetry: '重试投递',
  btnApplySuggestion: '采纳排入',
  btnCancel: '取消',
  btnSave: '保存',
  btnClose: '关闭',
  btnDelete: '移除',
  mon: '周一',
  tue: '周二',
  wed: '周三',
  thu: '周四',
  fri: '周五',
  sat: '周六',
  sun: '周日',
  overnightTag: '跨午夜',
  tempCoverTag: '临时顶班',
  overtimeTag: '加班',
  immutableHint: '已发布版本为只读快照，如需修订请先基于此版本创建新草稿。',
  swapGateHint:
    '换班双门禁：目标同事同意后仅进入「双方同意·待主管批」，主管批准前原排班表不变。',
  payrollBoundaryHint:
    '出勤实际工时仅供核验与交接班导出，不直接写入薪资核算系统。',
  staffIsolationHint: '当前为员工只读/自助视角，仅展示本人关联排班、换班与出勤。',
  emptyList: '暂无符合条件的数据',
  loading: '加载中...',
}

const EN: Record<string, string> = {
  appName: 'Staff Shift',
  tabRoster: 'Roster',
  tabSwaps: 'Swaps',
  tabAttendance: 'Attendance',
  tabStaff: 'Staff & Certs',
  tabReports: 'Reports',
  settings: 'Rules & Ops',
  allStores: 'All Sites',
  allPositions: 'All Roles',
  allStatuses: 'All Statuses',
  reset: 'Reset',
  saveView: 'Save View',
  exportCsv: 'Export Handoff CSV',
  newRoster: 'New Roster',
  addShift: 'Assign Shift',
  aiPreview: 'Auto-Fill Preview',
  publishRoster: 'Publish',
  newVersion: 'New Version',
  requestSwap: 'Request Swap',
  confirmAttendance: 'Confirm Attendance',
  importCsv: 'Batch CSV Import',
  addEmployee: 'Add Staff',
  addQual: 'Add Cert',
  addUnavail: 'Add Unavailability',
  kpiCoverage: 'Coverage Rate',
  kpiAssignments: 'Scheduled Shifts',
  kpiGaps: 'Open Gaps',
  kpiPendingSwaps: 'Pending Swaps',
  kpiAbsence: 'Absence Rate',
  kpiTempAdjust: 'Temp Adjust Rate',
  kpiOvertime: 'Overtime Alerts',
  kpiOvernight: 'Overnight Shifts',
  statusDraft: 'Draft',
  statusReview: 'In Review',
  statusPublished: 'Published',
  statusActive: 'Active',
  statusClosed: 'Closed',
  swapRequested: 'Awaiting Colleague',
  swapAccepted: 'Accepted · Awaiting Mgr',
  swapApproved: 'Approved',
  swapApplied: 'Applied',
  swapRejected: 'Rejected',
  attPresent: 'Present',
  attLate: 'Late',
  attEarlyLeave: 'Early Leave',
  attAbsent: 'Absent',
  attReplaced: 'Covered',
  qualActive: 'Active',
  qualExpired: 'Expired',
  qualRevoked: 'Revoked',
  empActive: 'Active',
  empResigned: 'Resigned',
  btnAccept: 'Accept Swap',
  btnApprove: 'Approve & Apply',
  btnReject: 'Reject',
  btnRetry: 'Retry',
  btnApplySuggestion: 'Apply',
  btnCancel: 'Cancel',
  btnSave: 'Save',
  btnClose: 'Close',
  btnDelete: 'Remove',
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
  overnightTag: 'Overnight',
  tempCoverTag: 'Temp Cover',
  overtimeTag: 'OT',
  immutableHint:
    'Published snapshots are immutable. Create a new draft version to make changes.',
  swapGateHint:
    'Two-gate swap policy: colleague acceptance holds the request until supervisor approval applies it.',
  payrollBoundaryHint:
    'Actual attendance hours are export-only and do not write directly to payroll.',
  staffIsolationHint:
    'Self-service view: showing only your own shifts, swap requests, and attendance records.',
  emptyList: 'No matching records found',
  loading: 'Loading...',
}

interface I18nCtx {
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: string) => string
}

const Ctx = createContext<I18nCtx>({
  lang: 'zh',
  setLang: () => {},
  t: (k) => k,
})

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    if (typeof window === 'undefined') return 'zh'
    const qp = new URLSearchParams(window.location.search).get('lang')
    if (qp) return qp.toLowerCase().startsWith('zh') ? 'zh' : 'en'
    return 'zh'
  })

  const value = useMemo<I18nCtx>(() => {
    const dict = lang === 'en' ? EN : ZH
    return {
      lang,
      setLang,
      t: (key: string) => dict[key] ?? ZH[key] ?? key,
    }
  }, [lang])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n() {
  return useContext(Ctx)
}
