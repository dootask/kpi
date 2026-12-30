import { createExportApi } from '@/lib/api'
import { todayIsoDate } from '@/lib/domain'
import { downloadFileSafe } from '@/lib/dootask'
import type { Locale } from '@/lib/i18n'
import type { SubscriptionItem } from '@/lib/types'

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

function csvCell(val: string | number | boolean): string {
  const s = String(val ?? '')
  if (/[",\n\r]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`
  }
  return s
}

function cycleLabel(cycle: string, customDays: number, locale: Locale): string {
  if (locale === 'en') {
    if (cycle === 'monthly') return 'Monthly'
    if (cycle === 'quarterly') return 'Quarterly'
    if (cycle === 'semiannual') return 'Semi-Annual'
    if (cycle === 'annual') return 'Annual'
    return `Every ${customDays}d`
  }
  if (cycle === 'monthly') return '月付'
  if (cycle === 'quarterly') return '季付'
  if (cycle === 'semiannual') return '半年付'
  if (cycle === 'annual') return '年付'
  return `每 ${customDays} 天`
}

function statusLabel(status: string, locale: Locale): string {
  if (locale === 'en') {
    if (status === 'expiring') return 'Expiring Soon'
    if (status === 'paused') return 'Paused'
    if (status === 'archived') return 'Archived'
    return 'Active'
  }
  if (status === 'expiring') return '即将到期'
  if (status === 'paused') return '已暂停'
  if (status === 'archived') return '已停用归档'
  return '正常生效'
}

export async function exportSubscriptionsExcel(
  items: Array<SubscriptionItem>,
  locale: Locale,
): Promise<void> {
  const XLSX = await import('xlsx')
  const isZh = locale === 'zh'
  const headers = isZh
    ? [
        '单号',
        '服务名称',
        '供应商',
        '分类',
        '部门',
        '状态',
        '计费周期',
        '原币种金额',
        '币种',
        '折算汇率',
        '单期人民币(¥)',
        '月度固定成本(¥)',
        '年度固定成本(¥)',
        '自动续费',
        '下次到期日',
        '负责人',
        '席位占用',
        '部门分摊',
        '续费涨跌幅',
        '账号/合同号',
        '备注',
      ]
    : [
        'No.',
        'Service',
        'Vendor',
        'Category',
        'Department',
        'Status',
        'Cycle',
        'Amount',
        'Currency',
        'FX Rate',
        'Cycle CNY',
        'Monthly CNY',
        'Annual CNY',
        'Auto-Renew',
        'Next Due Date',
        'Owner',
        'Seats',
        'Cost Allocation',
        'Price Change',
        'Account / Contract',
        'Notes',
      ]

  const rows = items.map((s) => [
    s.subNo,
    s.name,
    s.vendor,
    s.category,
    s.department,
    statusLabel(s.effectiveStatus, locale),
    cycleLabel(s.billingCycle, s.customCycleDays, locale),
    s.amount,
    s.currency,
    s.exchangeRate,
    s.amountCny,
    s.monthlyCostCny,
    s.annualCostCny,
    s.autoRenew ? (isZh ? '是' : 'Yes') : isZh ? '否' : 'No',
    s.nextBillingDate,
    s.ownerName,
    s.seatManaged
      ? `${s.seatSummary.assignedCount}/${s.seatSummary.totalSeats}`
      : '-',
    s.allocations && s.allocations.length > 0
      ? s.allocations.map((a) => `${a.department}:${a.percent}%`).join('; ')
      : s.department,
    s.priceChangePercent != null
      ? `${s.priceChangePercent > 0 ? '+' : ''}${s.priceChangePercent}%`
      : '-',
    s.accountInfo,
    s.notes,
  ])

  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
  ws['!cols'] = [
    { wch: 15 },
    { wch: 28 },
    { wch: 20 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 8 },
    { wch: 10 },
    { wch: 14 },
    { wch: 15 },
    { wch: 15 },
    { wch: 10 },
    { wch: 14 },
    { wch: 12 },
    { wch: 24 },
    { wch: 30 },
  ]
  XLSX.utils.book_append_sheet(wb, ws, isZh ? '订阅账单台账' : 'Subscriptions')

  // Summary sheet by department
  const deptMap = new Map<string, { count: number; monthly: number; annual: number }>()
  for (const s of items) {
    if (s.status !== 'active') continue
    const key = s.department || (isZh ? '未分配部门' : 'Unassigned')
    const prev = deptMap.get(key) ?? { count: 0, monthly: 0, annual: 0 }
    prev.count += 1
    prev.monthly += s.monthlyCostCny
    prev.annual += s.annualCostCny
    deptMap.set(key, prev)
  }
  const summaryRows = [
    isZh
      ? ['部门', '活跃订阅数', '月度固定成本(¥)', '年度固定成本(¥)']
      : ['Department', 'Active Items', 'Monthly Cost (CNY)', 'Annual Cost (CNY)'],
    ...Array.from(deptMap.entries()).map(([dept, v]) => [
      dept,
      v.count,
      Math.round(v.monthly * 100) / 100,
      Math.round(v.annual * 100) / 100,
    ]),
  ]
  const wsSum = XLSX.utils.aoa_to_sheet(summaryRows)
  wsSum['!cols'] = [{ wch: 20 }, { wch: 14 }, { wch: 18 }, { wch: 18 }]
  XLSX.utils.book_append_sheet(wb, wsSum, isZh ? '部门固定成本汇总' : 'Department Summary')

  const outBytes = new Uint8Array(
    XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer,
  )
  const filename = `subscriptions-${todayIsoDate()}.xlsx`
  const link = await createExportApi({
    filename,
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    base64: bytesToBase64(outBytes),
  })
  await downloadFileSafe(link.url, filename)
}

export async function exportSubscriptionsCsv(
  items: Array<SubscriptionItem>,
  locale: Locale,
): Promise<void> {
  const isZh = locale === 'zh'
  const headers = isZh
    ? [
        '单号',
        '服务名称',
        '供应商',
        '分类',
        '部门',
        '状态',
        '计费周期',
        '原币种金额',
        '币种',
        '单期人民币',
        '月度固定成本',
        '年度固定成本',
        '自动续费',
        '下次到期日',
        '负责人',
        '账号信息',
      ]
    : [
        'No.',
        'Service',
        'Vendor',
        'Category',
        'Department',
        'Status',
        'Cycle',
        'Amount',
        'Currency',
        'Cycle CNY',
        'Monthly CNY',
        'Annual CNY',
        'Auto-Renew',
        'Next Due Date',
        'Owner',
        'Account Info',
      ]
  const lines = [
    headers.map(csvCell).join(','),
    ...items.map((s) =>
      [
        s.subNo,
        s.name,
        s.vendor,
        s.category,
        s.department,
        statusLabel(s.effectiveStatus, locale),
        cycleLabel(s.billingCycle, s.customCycleDays, locale),
        s.amount,
        s.currency,
        s.amountCny,
        s.monthlyCostCny,
        s.annualCostCny,
        s.autoRenew ? (isZh ? '是' : 'Yes') : isZh ? '否' : 'No',
        s.nextBillingDate,
        s.ownerName,
        s.accountInfo,
      ]
        .map(csvCell)
        .join(','),
    ),
  ]
  const csvText = `\uFEFF${lines.join('\r\n')}`
  const bytes = new TextEncoder().encode(csvText)
  const filename = `subscriptions-${todayIsoDate()}.csv`
  const link = await createExportApi({
    filename,
    mime: 'text/csv; charset=utf-8',
    base64: bytesToBase64(bytes),
  })
  await downloadFileSafe(link.url, filename)
}

export async function downloadImportTemplate(
  format: 'xlsx' | 'csv',
  locale: Locale,
): Promise<void> {
  const isZh = locale === 'zh'
  const headers = isZh
    ? [
        '服务名称*',
        '供应商',
        '分类(domain/ssl/cloud/saas/ai_api/broadband_rent/other)',
        '归属部门',
        '计费周期(monthly/quarterly/semiannual/annual/custom)',
        '单期金额*',
        '币种(CNY/USD/EUR/HKD/GBP/JPY)',
        '折算汇率',
        '下次到期日*(YYYY-MM-DD)',
        '开通日期(YYYY-MM-DD)',
        '自动续费(是/否)',
        '负责人',
        '总席位数',
        '单席位价格',
        '多部门分摊(如 研发部:60;产品部:40)',
        '账号/合同号',
        '备注',
      ]
    : [
        'Service Name*',
        'Vendor',
        'Category(domain/ssl/cloud/saas/ai_api/broadband_rent/other)',
        'Department',
        'Billing Cycle(monthly/quarterly/semiannual/annual/custom)',
        'Amount*',
        'Currency(CNY/USD/EUR/HKD/GBP/JPY)',
        'FX Rate',
        'Next Due Date*(YYYY-MM-DD)',
        'Start Date(YYYY-MM-DD)',
        'Auto-Renew(Yes/No)',
        'Owner',
        'Total Seats',
        'Seat Unit Price',
        'Cost Allocation(e.g. R&D:60;Product:40)',
        'Account / Contract',
        'Notes',
      ]

  const sampleRows = isZh
    ? [
        [
          'GitHub Enterprise 团队版',
          'GitHub Inc.',
          'saas',
          '研发部',
          'annual',
          4200,
          'USD',
          7.25,
          '2027-03-15',
          '2026-03-15',
          '是',
          '陈明',
          20,
          210,
          '',
          'github-org@corp-cloud.com',
          '核心代码托管与 CI/CD 席位',
        ],
        [
          '腾讯云对象存储 COS + CDN',
          '腾讯云',
          'cloud',
          '研发部',
          'monthly',
          3200,
          'CNY',
          1,
          '2027-01-25',
          '2026-06-25',
          '是',
          '林远',
          0,
          0,
          '研发部:65;产品部:35',
          'cos-prod@corp-cloud.com',
          '跨部门共享媒体存储与加速',
        ],
      ]
    : [
        [
          'GitHub Enterprise Cloud',
          'GitHub Inc.',
          'saas',
          'Engineering',
          'annual',
          4200,
          'USD',
          7.25,
          '2027-03-15',
          '2026-03-15',
          'Yes',
          'Alex Chen',
          20,
          210,
          '',
          'github-org@corp-cloud.com',
          'Source hosting and CI/CD seats',
        ],
        [
          'Cloud Object Storage & CDN',
          'Cloud Provider',
          'cloud',
          'Engineering',
          'monthly',
          3200,
          'CNY',
          1,
          '2027-01-25',
          '2026-06-25',
          'Yes',
          'Liam Lin',
          0,
          0,
          'Engineering:65;Product:35',
          'cdn-prod@corp-cloud.com',
          'Shared media storage and delivery',
        ],
      ]

  if (format === 'xlsx') {
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleRows])
    ws['!cols'] = headers.map(() => ({ wch: 22 }))
    XLSX.utils.book_append_sheet(
      wb,
      ws,
      isZh ? '订阅导入模板' : 'Import Template',
    )
    const outBytes = new Uint8Array(
      XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer,
    )
    const filename = 'subscriptions-import-template.xlsx'
    const link = await createExportApi({
      filename,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      base64: bytesToBase64(outBytes),
    })
    await downloadFileSafe(link.url, filename)
    return
  }

  const lines = [
    headers.map(csvCell).join(','),
    ...sampleRows.map((r) => r.map(csvCell).join(',')),
  ]
  const csvText = `\uFEFF${lines.join('\r\n')}`
  const bytes = new TextEncoder().encode(csvText)
  const filename = 'subscriptions-import-template.csv'
  const link = await createExportApi({
    filename,
    mime: 'text/csv; charset=utf-8',
    base64: bytesToBase64(bytes),
  })
  await downloadFileSafe(link.url, filename)
}
