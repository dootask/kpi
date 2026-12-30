import type { AbnormalTicket, InspectionRecord } from '@/lib/types'

function displayWidth(value: unknown): number {
  const str = value == null ? '' : String(value)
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

const TICKET_STATUS_ZH: Record<string, string> = {
  pending: '待整改',
  in_progress: '整改中',
  pending_review: '待复检',
  closed: '已销项',
}

/**
 * 动态懒加载 SheetJS（xlsx）在前端构造双工作表 .xlsx 并返回 Base64：
 * - 工作表 1：巡检打卡明细
 * - 工作表 2：异常整改与销项台账
 */
export async function buildInspectXlsxBase64(
  records: Array<InspectionRecord>,
  tickets: Array<AbnormalTicket>,
): Promise<string> {
  const XLSX = await import('xlsx')

  const recordRows: Array<Array<string | number>> = [
    [
      '打卡时间',
      '点位编号',
      '点位名称',
      '所属区域',
      '检查表模板',
      '巡检结果',
      '异常项数',
      '巡检人',
      '打卡来源',
      '关键检查项明细',
      '现场照数量',
      '备注',
    ],
  ]

  for (const r of records) {
    const detail = r.answers
      .map((a) => {
        if (a.itemType === 'number') {
          const deltaStr =
            a.delta !== null
              ? ` (${a.delta >= 0 ? '+' : ''}${a.delta}${a.unit})`
              : ''
          return `${a.label}:${a.value}${a.unit}${deltaStr}${a.status === 'abnormal' ? '[异常]' : ''}`
        }
        return `${a.label}:${a.status === 'abnormal' ? '异常' : '正常'}`
      })
      .join('；')

    recordRows.push([
      r.checkedAt.replace('T', ' ').slice(0, 19),
      r.pointCode,
      r.pointName,
      r.pointArea,
      r.templateName,
      r.result === 'abnormal' ? '异常' : '正常',
      r.abnormalCount,
      r.inspectorName,
      r.source === 'public_qr' ? '外部扫码' : '工作台内检',
      detail,
      r.photos.length,
      r.remark,
    ])
  }

  const ticketRows: Array<Array<string | number>> = [
    [
      '工单编号',
      '工单状态',
      '风险等级',
      '点位编号',
      '点位名称',
      '所属区域',
      '异常摘要',
      '上报人',
      '责任人',
      '关联任务ID',
      '整改说明',
      '整改人',
      '整改时间',
      '复检意见',
      '复检销项人',
      '销项时间',
      '创建时间',
    ],
  ]

  for (const t of tickets) {
    ticketRows.push([
      t.ticketNo,
      TICKET_STATUS_ZH[t.status] ?? t.status,
      t.severity === 'high' ? '高' : t.severity === 'medium' ? '中' : '低',
      t.pointCode,
      t.pointName,
      t.pointArea,
      t.summary,
      t.reporterName,
      t.assigneeName,
      t.dootaskTaskId > 0 ? t.dootaskTaskId : '',
      t.rectifyNote,
      t.rectifiedByName,
      t.rectifiedAt ? t.rectifiedAt.replace('T', ' ').slice(0, 19) : '',
      t.reviewNote,
      t.reviewedByName,
      t.reviewedAt ? t.reviewedAt.replace('T', ' ').slice(0, 19) : '',
      t.createdAt.replace('T', ' ').slice(0, 19),
    ])
  }

  const wb = XLSX.utils.book_new()
  const ws1 = XLSX.utils.aoa_to_sheet(recordRows)
  ws1['!cols'] = autoCols(recordRows)
  XLSX.utils.book_append_sheet(wb, ws1, '巡检打卡明细')

  const ws2 = XLSX.utils.aoa_to_sheet(ticketRows)
  ws2['!cols'] = autoCols(ticketRows)
  XLSX.utils.book_append_sheet(wb, ws2, '异常整改与销项台账')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
