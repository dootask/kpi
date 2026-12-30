import { formatBookingTimeRange } from '@/lib/slots'
import type { Booking, BookingStatus, MeetingType } from '@/lib/types'

function displayWidth(val: unknown): number {
  const str = val == null ? '' : String(val)
  let w = 0
  for (const ch of str) {
    w += ch.charCodeAt(0) > 255 ? 2 : 1
  }
  return w
}

function autoCols(aoa: Array<Array<unknown>>): Array<{ wch: number }> {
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

const STATUS_LABEL: Record<BookingStatus, string> = {
  confirmed: '即将到来',
  completed: '已完成',
  cancelled: '已取消',
}

const MEETING_LABEL: Record<MeetingType, string> = {
  online: '线上会议',
  phone: '电话沟通',
  in_person: '线下面谈',
}

/**
 * 使用 SheetJS（xlsx）在前端构造双工作表真 Excel（.xlsx）并返回 Base64：
 * - 工作表 1「预约明细」
 * - 工作表 2「预约类型汇总」
 * 自动按中英文字符宽度计算 !cols 列宽。
 */
export async function buildBookingsXlsxBase64(
  bookings: Array<Booking>,
): Promise<string> {
  const XLSX = await import('xlsx')
  const detailAoa: Array<Array<string | number>> = [
    [
      '预约编号',
      '预约类型',
      '状态',
      '预约日期',
      '时间段',
      '时长(分钟)',
      '时区',
      '会议方式',
      '会议地点/链接',
      '接待人',
      '访客姓名',
      '访客联系方式',
      '访客备注',
      '接待备注',
      '取消原因',
      '创建时间',
    ],
  ]

  const typeMap = new Map<
    string,
    {
      eventTitle: string
      total: number
      confirmed: number
      completed: number
      cancelled: number
      totalMinutes: number
    }
  >()

  for (const b of bookings) {
    const tr = formatBookingTimeRange(b.startTime, b.endTime, b.timezone)
    detailAoa.push([
      b.bookingCode,
      b.eventTitle,
      STATUS_LABEL[b.status] ?? b.status,
      tr.date,
      `${tr.startHHmm}-${tr.endHHmm}`,
      b.durationMinutes,
      b.timezone,
      MEETING_LABEL[b.meetingType] ?? b.meetingType,
      b.meetingLocation,
      b.hostUserName,
      b.guestName,
      b.guestContact,
      b.guestNotes,
      b.hostNotes,
      b.cancelReason,
      b.createdAt.slice(0, 19).replace('T', ' '),
    ])

    const key = b.eventTypeId || b.eventTitle
    let stat = typeMap.get(key)
    if (!stat) {
      stat = {
        eventTitle: b.eventTitle || key,
        total: 0,
        confirmed: 0,
        completed: 0,
        cancelled: 0,
        totalMinutes: 0,
      }
      typeMap.set(key, stat)
    }
    stat.total += 1
    if (b.status === 'confirmed') {
      stat.confirmed += 1
      stat.totalMinutes += b.durationMinutes
    } else if (b.status === 'completed') {
      stat.completed += 1
      stat.totalMinutes += b.durationMinutes
    } else if (b.status === 'cancelled') {
      stat.cancelled += 1
    }
  }

  const summaryAoa: Array<Array<string | number>> = [
    [
      '预约类型',
      '总预约数',
      '即将到来',
      '已完成',
      '已取消',
      '取消率',
      '有效接待时长(分钟)',
    ],
  ]

  for (const stat of Array.from(typeMap.values()).sort(
    (a, b) => b.total - a.total,
  )) {
    const rate =
      stat.total > 0
        ? `${(Math.round((stat.cancelled / stat.total) * 1000) / 10).toFixed(1)}%`
        : '0.0%'
    summaryAoa.push([
      stat.eventTitle,
      stat.total,
      stat.confirmed,
      stat.completed,
      stat.cancelled,
      rate,
      stat.totalMinutes,
    ])
  }

  const wb = XLSX.utils.book_new()

  const wsDetail = XLSX.utils.aoa_to_sheet(detailAoa)
  wsDetail['!cols'] = autoCols(detailAoa)
  XLSX.utils.book_append_sheet(wb, wsDetail, '预约明细')

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa)
  wsSummary['!cols'] = autoCols(summaryAoa)
  XLSX.utils.book_append_sheet(wb, wsSummary, '预约类型汇总')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
