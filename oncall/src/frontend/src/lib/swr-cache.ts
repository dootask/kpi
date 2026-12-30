import type {
  DutyAssignment,
  HandoverRecord,
  ReminderConfig,
  SwapRequestRecord,
} from '@/lib/types'

/**
 * 内存级 SWR 缓存：切换 Tab（排班日历 / 换班与交接 / 排班组管理）时立即展示上次有效数据，
 * 后台静默刷新，实现零骨架屏闪烁。
 */
export const swrCache = {
  assignments: new Map<string, Array<DutyAssignment>>(),
  assignmentsFetchedAt: new Map<string, number>(),
  swaps: new Map<string, Array<SwapRequestRecord>>(),
  handovers: null as Array<HandoverRecord> | null,
  reminder: null as { config: ReminderConfig; botReady: boolean } | null,
}
