import type { Announcement, ReceiptStats } from '@/lib/types'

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
    return { wch: Math.min(48, Math.max(12, maxW + 3)) }
  })
}

function formatTs(iso: string | null | undefined): string {
  if (!iso) return ''
  return iso.slice(0, 19).replace('T', ' ')
}

function csvEscape(val: unknown): string {
  const s = val == null ? '' : String(val)
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin)
}

/**
 * 使用 SheetJS（xlsx）在前端构造回执统计双工作表真 Excel（.xlsx）并返回 Base64：
 * - 工作表 1「回执明细」：已签收 / 已读未签收 / 未读成员明细
 * - 工作表 2「统计汇总」：公告概况与完成率汇总
 */
export async function buildReceiptsXlsxBase64(
  announcement: Announcement,
  stats: ReceiptStats,
): Promise<string> {
  const XLSX = await import('xlsx')
  const detailAoa: Array<Array<string | number>> = [
    ['用户ID', '成员姓名', '状态', '首次阅读时间', '回执签收时间'],
  ]

  for (const u of stats.ackedUsers) {
    detailAoa.push([
      u.userid,
      u.nickname,
      '已签收',
      formatTs(u.firstReadAt),
      formatTs(u.ackedAt),
    ])
  }
  for (const u of stats.readOnlyUsers) {
    detailAoa.push([
      u.userid,
      u.nickname,
      '已读未签收',
      formatTs(u.firstReadAt),
      '',
    ])
  }
  for (const u of stats.unreadUsers) {
    detailAoa.push([u.userid, u.nickname, '未读/待签收', '', ''])
  }

  const summaryAoa: Array<Array<string | number>> = [
    ['指标', '数值'],
    ['公告标题', announcement.title],
    ['公告分类', announcement.categoryName || announcement.categoryId],
    ['发布人', announcement.authorName],
    ['发布时间', formatTs(announcement.publishedAt || announcement.createdAt)],
    ['是否必读回执', stats.requireAck ? '是' : '否'],
    ['目标总人数', stats.targetCount],
    ['已读人数', stats.readCount],
    ['已签收人数', stats.ackedCount],
    ['未读/未签收人数', stats.unreadCount],
    ['完成率', `${stats.completionRate}%`],
  ]

  const wb = XLSX.utils.book_new()
  const wsDetail = XLSX.utils.aoa_to_sheet(detailAoa)
  wsDetail['!cols'] = autoCols(detailAoa)
  XLSX.utils.book_append_sheet(wb, wsDetail, '回执明细')

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa)
  wsSummary['!cols'] = autoCols(summaryAoa)
  XLSX.utils.book_append_sheet(wb, wsSummary, '统计汇总')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}

/**
 * 构造 UTF-8 BOM CSV 回执名单并返回 Base64，保留 CSV 兼容导出。
 */
export function buildReceiptsCsvBase64(stats: ReceiptStats): string {
  const rows: Array<Array<string | number>> = [
    ['用户ID', '成员姓名', '状态', '首次阅读时间', '回执签收时间'],
  ]
  for (const u of stats.ackedUsers) {
    rows.push([
      u.userid,
      u.nickname,
      '已签收',
      formatTs(u.firstReadAt),
      formatTs(u.ackedAt),
    ])
  }
  for (const u of stats.readOnlyUsers) {
    rows.push([u.userid, u.nickname, '已读未签收', formatTs(u.firstReadAt), ''])
  }
  for (const u of stats.unreadUsers) {
    rows.push([u.userid, u.nickname, '未读/待签收', '', ''])
  }
  const csv = `\uFEFF${rows.map((r) => r.map(csvEscape).join(',')).join('\r\n')}\r\n`
  return utf8ToBase64(csv)
}
