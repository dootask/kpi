import type { AppLocale } from '@/lib/i18n'
import type { VisitRecord, VisitSource, VisitStatus } from '@/lib/types'

function statusLabel(status: VisitStatus, locale: AppLocale): string {
  const zh: Record<VisitStatus, string> = {
    pending: '待审批',
    approved: '待到访',
    checked_in: '在访中',
    checked_out: '已签离',
    rejected: '已拒绝',
    cancelled: '已取消',
  }
  const en: Record<VisitStatus, string> = {
    pending: 'Pending',
    approved: 'Expected',
    checked_in: 'In-House',
    checked_out: 'Checked Out',
    rejected: 'Rejected',
    cancelled: 'Cancelled',
  }
  return locale === 'en' ? en[status] : zh[status]
}

function sourceLabel(source: VisitSource, locale: AppLocale): string {
  if (locale === 'en') {
    if (source === 'public') return 'Public Booking'
    if (source === 'kiosk') return 'Kiosk Walk-In'
    return 'Staff Invite'
  }
  if (source === 'public') return '公开预约'
  if (source === 'kiosk') return '前台自助终端'
  return '员工邀约'
}

function buildRows(visits: Array<VisitRecord>, locale: AppLocale) {
  const isEn = locale === 'en'
  return visits.map((v) => ({
    [isEn ? 'Pass Code' : '通行码']: v.passCode,
    [isEn ? 'Status' : '状态']: statusLabel(v.status, locale),
    [isEn ? 'Source' : '来源']: sourceLabel(v.source, locale),
    [isEn ? 'Visitor Name' : '访客姓名']: v.visitorName,
    [isEn ? 'Phone' : '手机号']: v.visitorPhone,
    [isEn ? 'Company' : '单位/公司']: v.visitorCompany,
    [isEn ? 'Purpose' : '来访事由']: v.purpose,
    [isEn ? 'Expected Arrival' : '预计到访']: v.expectedAt.replace('T', ' '),
    [isEn ? 'Guests' : '来访人数']: v.companionCount,
    [isEn ? 'Companions' : '随行人员']: (v.companions ?? [])
      .map((c) => c.name)
      .join(' / '),
    [isEn ? 'Plate Number' : '车牌号']: v.plateNumber,
    [isEn ? 'Parking Spot' : '临时车位']: v.parkingSpotCode || '',
    [isEn ? 'Belongings' : '随行物品']: v.belongings,
    [isEn ? 'Location' : '接待位置']: v.receptionLocation,
    [isEn ? 'Host' : '被访人']: v.hostName,
    [isEn ? 'NDA' : '保密协议']: !v.requireNda
      ? isEn
        ? 'Exempt'
        : '免签'
      : v.ndaSigned
        ? isEn
          ? 'Signed'
          : '已签署'
        : isEn
          ? 'Unsigned'
          : '待签署',
    [isEn ? 'Check-In Time' : '签入时间']: v.checkedInAt || '',
    [isEn ? 'Check-Out Time' : '签离时间']: v.checkedOutAt || '',
    [isEn ? 'Host Notified' : '到达通知']: v.arrivalNotified
      ? isEn
        ? 'Yes'
        : '已通知'
      : isEn
        ? 'No'
        : '未通知',
    [isEn ? 'Notes' : '备注']: v.notes,
  }))
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function exportVisitsExcel(
  visits: Array<VisitRecord>,
  locale: AppLocale,
): Promise<void> {
  const XLSX = await import('xlsx')
  const rows = buildRows(visits, locale)
  const ws = XLSX.utils.json_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, locale === 'en' ? 'Visitors' : '访客台账')
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const dateTag = new Date().toISOString().slice(0, 10)
  triggerBlobDownload(blob, `visitors-ledger-${dateTag}.xlsx`)
}

export function exportVisitsCsv(
  visits: Array<VisitRecord>,
  locale: AppLocale,
): void {
  const rows = buildRows(visits, locale)
  if (rows.length === 0) return
  const headers = Object.keys(rows[0])
  const escape = (val: unknown) => {
    const s = String(val ?? '')
    if (/[",\n\r]/.test(s)) return `"${s.replaceAll('"', '""')}"`
    return s
  }
  const lines = [
    headers.map(escape).join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ]
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], {
    type: 'text/csv;charset=utf-8',
  })
  const dateTag = new Date().toISOString().slice(0, 10)
  triggerBlobDownload(blob, `visitors-ledger-${dateTag}.csv`)
}
