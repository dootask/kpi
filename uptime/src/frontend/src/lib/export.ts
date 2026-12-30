import type {
  Incident,
  IncidentStatus,
  MonitorStatus,
  SlaSummaryRow,
} from '#/lib/types'

function displayWidth(val: unknown): number {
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

const MONITOR_STATUS_ZH: Record<MonitorStatus, string> = {
  up: '正常',
  degraded: '波动',
  down: '异常',
  paused: '已暂停',
  pending: '待探测',
}

const INCIDENT_STATUS_ZH: Record<IncidentStatus, string> = {
  investigating: '调查中',
  identified: '已定位',
  monitoring: '监控观察',
  resolved: '已恢复',
  scheduled: '计划中',
  in_progress: '维护中',
  completed: '已完成',
}

/**
 * 使用 SheetJS (xlsx) 在前端构造双工作表真 Excel (.xlsx) 并返回 Base64：
 * 1. 「服务 SLA 汇总」
 * 2. 「故障事件明细」
 * 自动按中英文字符宽度计算 !cols 列宽。
 */
export async function buildSlaReportXlsxBase64(
  summary: Array<SlaSummaryRow>,
  incidents: Array<Incident>,
): Promise<string> {
  const XLSX = await import('xlsx')
  const slaAoa: Array<Array<string | number>> = [
    [
      '监控名称',
      '分组',
      '协议类型',
      '总探测次数',
      '成功次数',
      '可用率 (%)',
      '平均延迟 (ms)',
      '宕机总分钟',
      '当前状态',
      'SSL 剩余天数',
    ],
    ...summary.map((s) => [
      s.name,
      s.groupName,
      s.type.toUpperCase(),
      s.totalChecks,
      s.okChecks,
      s.uptimePct,
      s.avgLatencyMs,
      s.downtimeMinutes,
      MONITOR_STATUS_ZH[s.status] ?? s.status,
      s.sslDaysRemaining !== null ? s.sslDaysRemaining : '-',
    ]),
  ]

  const incAoa: Array<Array<string | number>> = [
    [
      '事件标题',
      '事件类型',
      '关联服务',
      '严重级别',
      '当前状态',
      '开始时间',
      '恢复时间',
      '恢复时长 MTTR (分钟)',
      '事件摘要',
    ],
    ...incidents.map((inc) => [
      inc.title,
      inc.kind === 'maintenance' ? '计划维护' : '故障事件',
      inc.monitorName || '-',
      inc.severity,
      INCIDENT_STATUS_ZH[inc.status] ?? inc.status,
      inc.startedAt.replace('T', ' ').slice(0, 19),
      inc.resolvedAt ? inc.resolvedAt.replace('T', ' ').slice(0, 19) : '-',
      inc.mttrSeconds !== null ? Number((inc.mttrSeconds / 60).toFixed(1)) : '-',
      inc.summary || inc.errorDetail || '',
    ]),
  ]

  const wb = XLSX.utils.book_new()

  const wsSla = XLSX.utils.aoa_to_sheet(slaAoa)
  wsSla['!cols'] = computeColWidths(slaAoa)
  XLSX.utils.book_append_sheet(wb, wsSla, '服务 SLA 汇总')

  const wsInc = XLSX.utils.aoa_to_sheet(incAoa)
  wsInc['!cols'] = computeColWidths(incAoa)
  XLSX.utils.book_append_sheet(wb, wsInc, '故障事件明细')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
