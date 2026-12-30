import { getIsoWeekday } from '@/lib/dates'
import type { DutyAssignment } from '@/lib/types'

const WEEKDAY_ZH = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']

function sourceLabel(source: DutyAssignment['source']): string {
  if (source === 'auto') return '自动轮转'
  if (source === 'swap') return '换班/代班'
  return '手动调整'
}

/** 估算字符串在 Excel 中的显示宽度（中文/全角按 2 计，ASCII 按 1 计） */
function displayWidth(val: string | number | null | undefined): number {
  const s = val === null || val === undefined ? '' : String(val)
  let width = 0
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0
    width += code > 0x7f ? 2 : 1
  }
  return width
}

function computeColWidths(
  aoa: Array<Array<string | number>>,
): Array<{ wch: number }> {
  const colCount = aoa[0]?.length ?? 0
  return Array.from({ length: colCount }, (_, colIdx) => {
    let maxW = 0
    for (const row of aoa) {
      const w = displayWidth(row[colIdx])
      if (w > maxW) maxW = w
    }
    return { wch: Math.min(48, Math.max(10, maxW + 3)) }
  })
}

/**
 * 使用 SheetJS（xlsx）在前端构造与原版 100% 一致的双工作表真 Excel（.xlsx）并返回 Base64：
 * 1. 「排班明细」：日期、星期、排班组、班次、时段、主值班人、备值班人、来源、备注
 * 2. 「值班统计汇总」：排班组、成员、主值班次数、备值班次数、合计次数
 */
export async function buildScheduleXlsxBase64(
  rows: Array<DutyAssignment>,
): Promise<string> {
  const XLSX = await import('xlsx')
  // Sheet 1: 排班明细
  const detailHeaders: Array<string | number> = [
    '日期',
    '星期',
    '排班组',
    '班次',
    '时段',
    '主值班人',
    '备值班人',
    '来源',
    '备注',
  ]
  const detailAoa: Array<Array<string | number>> = [detailHeaders]
  for (const r of rows) {
    const wd = WEEKDAY_ZH[getIsoWeekday(r.dutyDate)] ?? ''
    const timeRange =
      r.startTime && r.endTime ? `${r.startTime}-${r.endTime}` : ''
    detailAoa.push([
      r.dutyDate,
      wd,
      r.scheduleName ?? '',
      r.shiftName ?? '',
      timeRange,
      r.primaryName,
      r.backupName || '-',
      sourceLabel(r.source),
      r.note || '',
    ])
  }

  const wsDetail = XLSX.utils.aoa_to_sheet(detailAoa)
  wsDetail['!cols'] = computeColWidths(detailAoa)

  // Sheet 2: 值班统计汇总
  const summaryMap = new Map<
    string,
    {
      scheduleName: string
      memberName: string
      primaryCount: number
      backupCount: number
    }
  >()

  const bump = (
    scheduleName: string,
    userid: number,
    memberName: string,
    role: 'primary' | 'backup',
  ) => {
    const key = `${scheduleName}::${userid}`
    const item = summaryMap.get(key) ?? {
      scheduleName,
      memberName: memberName || `用户#${userid}`,
      primaryCount: 0,
      backupCount: 0,
    }
    if (role === 'primary') item.primaryCount += 1
    else item.backupCount += 1
    summaryMap.set(key, item)
  }

  for (const r of rows) {
    const schedName = r.scheduleName || r.scheduleId
    if (r.primaryUserId > 0) {
      bump(schedName, r.primaryUserId, r.primaryName, 'primary')
    }
    if (r.backupUserId && r.backupUserId > 0) {
      bump(schedName, r.backupUserId, r.backupName, 'backup')
    }
  }

  const summaryList = Array.from(summaryMap.values()).sort((a, b) => {
    const sc = a.scheduleName.localeCompare(b.scheduleName, 'zh-CN')
    if (sc !== 0) return sc
    const totalDiff =
      b.primaryCount + b.backupCount - (a.primaryCount + a.backupCount)
    if (totalDiff !== 0) return totalDiff
    return a.memberName.localeCompare(b.memberName, 'zh-CN')
  })

  const summaryAoa: Array<Array<string | number>> = [
    ['排班组', '成员', '主值班次数', '备值班次数', '合计次数'],
    ...summaryList.map((s) => [
      s.scheduleName,
      s.memberName,
      s.primaryCount,
      s.backupCount,
      s.primaryCount + s.backupCount,
    ]),
  ]
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa)
  wsSummary['!cols'] = computeColWidths(summaryAoa)

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, wsDetail, '排班明细')
  XLSX.utils.book_append_sheet(wb, wsSummary, '值班统计汇总')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
