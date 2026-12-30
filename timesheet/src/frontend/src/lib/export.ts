import type { ExportDataResponse } from '@/lib/types'

const TS_STATUS_LABEL: Record<string, string> = {
  draft: '草稿',
  submitted: '待审批',
  approved: '已通过',
  rejected: '已驳回',
}

const BUDGET_STATUS_LABEL: Record<string, string> = {
  none: '未设预算',
  normal: '正常',
  warning: '预警',
  exceeded: '已超支',
}

/** 估算单元格显示宽度（中文/全角按 2 计，ASCII 按 1 计） */
function displayWidth(val: string | number | boolean | null | undefined): number {
  const s = val === null || val === undefined ? '' : String(val)
  let width = 0
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0
    width += code > 0x7f ? 2 : 1
  }
  return width
}

function computeColWidths(
  aoa: Array<Array<string | number | boolean>>,
): Array<{ wch: number }> {
  const colCount = aoa[0]?.length ?? 0
  return Array.from({ length: colCount }, (_, c) => {
    let maxW = 0
    for (const row of aoa) {
      const w = displayWidth(row[c])
      if (w > maxW) maxW = w
    }
    return { wch: Math.min(44, Math.max(10, maxW + 3)) }
  })
}

/**
 * 使用 SheetJS（xlsx）在前端构造双工作表真 Excel（.xlsx）并返回 Base64：
 * 1. 「工时明细」：日期、成员、部门、项目、任务、工时(h)、可计费、费率/成本、备注、周报状态
 * 2. 「项目汇总」：维度、名称、总工时(h)、折合人天(8h/天)、可计费工时(h)、估算成本(元)、估算产值(元)、预算工时(h)、预算执行率(%)、状态
 */
export async function buildTimesheetXlsxBase64(
  data: ExportDataResponse,
): Promise<string> {
  const xlsxMod = await import('xlsx')
  const XLSX =
    'utils' in xlsxMod && xlsxMod.utils
      ? xlsxMod
      : ((xlsxMod as unknown as { default: typeof xlsxMod }).default ?? xlsxMod)
  // Sheet 1: 工时明细
  const detailHeaders: Array<string | number | boolean> = [
    '日期',
    '成员',
    '部门',
    '项目',
    '任务',
    '工时(h)',
    '可计费',
    '费率/成本',
    '备注',
    '周报状态',
  ]
  const detailAoa: Array<Array<string | number | boolean>> = [detailHeaders]

  for (const d of data.detailRows) {
    const rateCostText =
      d.costRate > 0
        ? `${d.costRate}元/h (¥${d.estimatedCost})`
        : d.billableRate > 0
          ? `计费${d.billableRate}元/h (¥${d.estimatedRevenue})`
          : '—'
    detailAoa.push([
      d.workDate,
      d.userName,
      d.departmentName || '—',
      d.projectName,
      d.taskName,
      d.hours,
      d.billable ? '是' : '否',
      rateCostText,
      d.note || '',
      TS_STATUS_LABEL[d.status] || d.status,
    ])
  }

  const wsDetail = XLSX.utils.aoa_to_sheet(detailAoa)
  wsDetail['!cols'] = computeColWidths(detailAoa)

  // Sheet 2: 项目汇总（含项目汇总与成员汇总明细）
  const memberMap = new Map<
    number,
    {
      userName: string
      hours: number
      billableHours: number
      cost: number
      revenue: number
    }
  >()
  for (const d of data.detailRows) {
    const cur = memberMap.get(d.userid) ?? {
      userName: d.userName,
      hours: 0,
      billableHours: 0,
      cost: 0,
      revenue: 0,
    }
    cur.hours = Math.round((cur.hours + d.hours) * 100) / 100
    if (d.billable) {
      cur.billableHours = Math.round((cur.billableHours + d.hours) * 100) / 100
    }
    cur.cost = Math.round((cur.cost + d.estimatedCost) * 100) / 100
    cur.revenue = Math.round((cur.revenue + d.estimatedRevenue) * 100) / 100
    memberMap.set(d.userid, cur)
  }

  const summaryAoa: Array<Array<string | number | boolean>> = [
    [
      '维度',
      '名称',
      '总工时(h)',
      '折合人天(8h/天)',
      '可计费工时(h)',
      '估算成本(元)',
      '估算产值(元)',
      '预算工时(h)',
      '预算执行率(%)',
      '状态',
    ],
    ...data.projectReport.projects.map((p): Array<string | number | boolean> => [
      '项目汇总',
      p.projectName,
      p.totalHours,
      p.manDays,
      p.billableHours,
      p.costRate > 0 ? p.estimatedCost : '',
      p.billableRate > 0 ? p.estimatedRevenue : '',
      p.budgetHours ?? '',
      p.burnPct !== null ? `${p.burnPct}%` : '',
      BUDGET_STATUS_LABEL[p.budgetStatus] || p.budgetStatus,
    ]),
    ...Array.from(memberMap.values())
      .sort((a, b) => b.hours - a.hours)
      .map((m): Array<string | number | boolean> => [
        '成员汇总',
        m.userName,
        m.hours,
        Math.round((m.hours / 8) * 100) / 100,
        m.billableHours,
        m.cost > 0 ? m.cost : '',
        m.revenue > 0 ? m.revenue : '',
        '',
        '',
        '',
      ]),
  ]

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryAoa)
  wsSummary['!cols'] = computeColWidths(summaryAoa)

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, wsDetail, '工时明细')
  XLSX.utils.book_append_sheet(wb, wsSummary, '项目汇总')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
