import type {
  ApprovalItem,
  ProjectsReportResponse,
  ReminderConfig,
  WeeklyTimesheetResponse,
  WorkCalendarOverride,
  WorkloadReportResponse,
} from '@/lib/types'

/**
 * 内存级 SWR 缓存：切换 5 个 Tab（我的工时 / 周报审批 / 资源负荷 / 项目报表 / 提醒设置）时
 * 立即展示上次有效数据并在后台静默刷新，实现零骨架屏闪烁。
 */
export const swrCache = {
  timesheets: new Map<string, WeeklyTimesheetResponse>(),
  approvals: new Map<
    string,
    { items: Array<ApprovalItem>; pendingCount: number; canViewAll: boolean }
  >(),
  workloads: new Map<string, WorkloadReportResponse>(),
  reports: new Map<string, ProjectsReportResponse>(),
  reminder: null as { config: ReminderConfig; botReady: boolean } | null,
  calendar: new Map<number, Array<WorkCalendarOverride>>(),
}
