import type { Ticket, TicketPriority, TicketStatus } from '@/lib/types'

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

const STATUS_LABEL: Record<TicketStatus, string> = {
  open: '待受理',
  in_progress: '处理中',
  pending_customer: '待反馈',
  resolved: '已解决',
  closed: '已关闭',
}

const PRIORITY_LABEL: Record<TicketPriority, string> = {
  urgent: 'P0 紧急',
  high: 'P1 高',
  normal: 'P2 中',
  low: 'P3 低',
}

const SLA_LABEL: Record<string, string> = {
  ok: '正常',
  warning: '预警',
  breached: '已超时',
  met: '已达标',
}

/**
 * 使用 SheetJS（xlsx）在前端构造双工作表真 Excel（.xlsx）并返回 Base64：
 * - 工作表 1「工单明细」
 * - 工作表 2「队列统计汇总」
 * 自动按中英文字符宽度计算 !cols 列宽。
 */
export async function buildTicketsXlsxBase64(
  tickets: Array<Ticket>,
): Promise<string> {
  const XLSX = await import('xlsx')
  const detailAoa: Array<Array<string | number>> = [
    [
      '工单号',
      '标题',
      '状态',
      '优先级',
      '分类队列',
      '来源',
      '提交人',
      '提交人邮箱',
      '处理坐席',
      'SLA状态',
      '首次响应时间',
      '解决时间',
      '满意度评分',
      '满意度评语',
      '创建时间',
    ],
  ]

  const queueMap = new Map<
    string,
    {
      queueName: string
      total: number
      active: number
      resolved: number
      breached: number
      csatSum: number
      csatCount: number
    }
  >()

  for (const t of tickets) {
    detailAoa.push([
      t.ticketNo,
      t.title,
      STATUS_LABEL[t.status] ?? t.status,
      PRIORITY_LABEL[t.priority] ?? t.priority,
      t.queueName,
      t.source === 'portal' ? '外部自助' : '内部提单',
      t.requesterName,
      t.requesterEmail,
      t.assigneeName || '未分配',
      SLA_LABEL[t.slaStatus.overall] ?? t.slaStatus.overall,
      t.firstRespondedAt
        ? t.firstRespondedAt.slice(0, 19).replace('T', ' ')
        : '',
      t.resolvedAt ? t.resolvedAt.slice(0, 19).replace('T', ' ') : '',
      t.csatScore ?? '',
      t.csatComment,
      t.createdAt.slice(0, 19).replace('T', ' '),
    ])

    let stat = queueMap.get(t.queueId)
    if (!stat) {
      stat = {
        queueName: t.queueName || t.queueId,
        total: 0,
        active: 0,
        resolved: 0,
        breached: 0,
        csatSum: 0,
        csatCount: 0,
      }
      queueMap.set(t.queueId, stat)
    }
    stat.total += 1
    if (t.status === 'resolved' || t.status === 'closed') {
      stat.resolved += 1
    } else {
      stat.active += 1
    }
    if (t.slaStatus.overall === 'breached') {
      stat.breached += 1
    }
    if (typeof t.csatScore === 'number') {
      stat.csatSum += t.csatScore
      stat.csatCount += 1
    }
  }

  const summaryAoa: Array<Array<string | number>> = [
    [
      '分类队列',
      '总工单数',
      '处理中/待受理',
      '已解决/关闭',
      'SLA超时数',
      'SLA达标率',
      '平均满意度',
    ],
  ]

  for (const s of Array.from(queueMap.values()).sort(
    (a, b) => b.total - a.total,
  )) {
    const slaRate =
      s.total > 0
        ? `${(((s.total - s.breached) / s.total) * 100).toFixed(1)}%`
        : '100.0%'
    const avgCsat =
      s.csatCount > 0 ? (s.csatSum / s.csatCount).toFixed(1) : '-'
    summaryAoa.push([
      s.queueName,
      s.total,
      s.active,
      s.resolved,
      s.breached,
      slaRate,
      avgCsat,
    ])
  }

  const wb = XLSX.utils.book_new()

  const wsDetail = XLSX.utils.aoa_to_sheet(detailAoa)
  wsDetail['!cols'] = autoCols(detailAoa)
  XLSX.utils.book_append_sheet(wb, wsDetail, '工单明细')

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa)
  wsSummary['!cols'] = autoCols(summaryAoa)
  XLSX.utils.book_append_sheet(wb, wsSummary, '队列统计汇总')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
