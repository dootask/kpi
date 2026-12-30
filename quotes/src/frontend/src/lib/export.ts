import type { CatalogCategory, CatalogItem, CatalogItemInput, CurrencyCode, Quote } from '@/lib/types'
import { formatDateTime } from '@/lib/domain'

const STATUS_ZH: Record<string, string> = {
  draft: '草稿',
  sent: '已发送待确认',
  confirmed: '客户已确认',
  revision_requested: '客户提出修改',
  expired: '已过期',
  void: '已作废',
}

const DOC_TYPE_ZH: Record<string, string> = {
  quote: '销售报价单',
  statement: '周期对账单',
}

/** 构造双工作表 .xlsx：「报价与转化汇总」+「报价明细台账」 */
export async function buildQuotesXlsxBase64(quotes: Array<Quote>): Promise<string> {
  const XLSX = await import('xlsx')

  const summaryRows = quotes.map((q) => ({
    单号: q.quoteNo,
    版本: `v${q.version}`,
    单据类型: DOC_TYPE_ZH[q.docType] ?? q.docType,
    标题: q.title,
    状态: STATUS_ZH[q.status] ?? q.status,
    客户名称: q.customerName,
    联系人: q.customerContact,
    币种: q.currency,
    不含税小计: q.subtotalExclTax,
    折扣优惠: q.discountTotal,
    增值税额: q.taxTotal,
    含税总计: q.grandTotal,
    内部预估成本: q.costTotal,
    内部预估毛利: q.grossProfit,
    '内部毛利率(%)': q.grossMargin,
    签发日期: q.issueDate,
    有效期至: q.validUntil,
    客户浏览次数: q.viewCount,
    确认人: q.confirmedByName,
    确认时间: q.confirmedAt ? formatDateTime(q.confirmedAt) : '',
    'SHA-256摘要': q.contentSha256,
    商务负责人: q.ownerName,
  }))

  const detailRows: Array<Record<string, string | number>> = []
  for (const q of quotes) {
    for (const it of q.items ?? []) {
      detailRows.push({
        单号: q.quoteNo,
        版本: `v${q.version}`,
        单据类型: DOC_TYPE_ZH[q.docType] ?? q.docType,
        客户名称: q.customerName,
        单据状态: STATUS_ZH[q.status] ?? q.status,
        产品编码: it.code,
        产品名称: it.name,
        规格说明: it.spec,
        单位: it.unit,
        数量: it.quantity,
        '单价(不含税)': it.unitPrice,
        '行折扣(%)': it.discountPercent,
        '不含税行小计': it.lineSubtotal,
        '税率(%)': it.taxRate,
        税额: it.lineTax,
        含税行合计: it.lineTotal,
        '内部成本单价': it.costPrice ?? 0,
        '内部成本合计': it.lineCost ?? 0,
        币种: q.currency,
      })
    }
  }

  const wb = XLSX.utils.book_new()
  const wsSummary = XLSX.utils.json_to_sheet(
    summaryRows.length > 0 ? summaryRows : [{ 提示: '暂无报价单数据' }],
  )
  wsSummary['!cols'] = [
    { wch: 16 },
    { wch: 6 },
    { wch: 12 },
    { wch: 30 },
    { wch: 14 },
    { wch: 24 },
    { wch: 16 },
    { wch: 8 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 13 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 18 },
    { wch: 24 },
    { wch: 12 },
  ]
  XLSX.utils.book_append_sheet(wb, wsSummary, '报价与转化汇总')

  const wsDetails = XLSX.utils.json_to_sheet(
    detailRows.length > 0 ? detailRows : [{ 提示: '暂无明细数据' }],
  )
  wsDetails['!cols'] = [
    { wch: 16 },
    { wch: 6 },
    { wch: 12 },
    { wch: 22 },
    { wch: 12 },
    { wch: 14 },
    { wch: 28 },
    { wch: 30 },
    { wch: 8 },
    { wch: 8 },
    { wch: 12 },
    { wch: 10 },
    { wch: 14 },
    { wch: 8 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 8 },
  ]
  XLSX.utils.book_append_sheet(wb, wsDetails, '报价明细台账')

  return XLSX.write(wb, { bookType: 'xlsx', type: 'base64' })
}

/** 导出产品价格目录表 (.xlsx) */
export async function buildCatalogXlsxBase64(
  items: Array<CatalogItem>,
): Promise<string> {
  const XLSX = await import('xlsx')
  const rows = items.map((it) => ({
    产品编码: it.code,
    产品名称: it.name,
    规格说明: it.spec,
    分类: it.category,
    计量单位: it.unit,
    标准单价: it.unitPrice,
    内部成本价: it.costPrice,
    '默认税率(%)': it.taxRate,
    币种: it.currency,
    状态: it.active ? '启用' : '停用',
  }))
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [
          {
            产品编码: 'SKU-001',
            产品名称: '示例软件服务',
            规格说明: '企业版年度授权',
            分类: 'software',
            计量单位: '套/年',
            标准单价: 10000,
            内部成本价: 2500,
            '默认税率(%)': 6,
            币种: 'CNY',
            状态: '启用',
          },
        ],
  )
  XLSX.utils.book_append_sheet(wb, ws, '产品价格目录')
  return XLSX.write(wb, { bookType: 'xlsx', type: 'base64' })
}

/** 从上传的 .xlsx 文件解析产品价格目录条目 */
export async function parseCatalogXlsxFile(
  file: File,
): Promise<Array<CatalogItemInput>> {
  const XLSX = await import('xlsx')
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array' })
  const sheetName = wb.SheetNames[0]
  if (!sheetName) return []
  const ws = wb.Sheets[sheetName]
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
  })

  const validCats = new Set(['software', 'service', 'hardware', 'support', 'other'])
  const validCur = new Set(['CNY', 'USD', 'EUR', 'HKD'])
  const out: Array<CatalogItemInput> = []

  for (const r of rawRows) {
    const code = String(r['产品编码'] ?? r['code'] ?? r['SKU'] ?? '').trim()
    const name = String(r['产品名称'] ?? r['name'] ?? r['名称'] ?? '').trim()
    if (!code || !name) continue
    const spec = String(r['规格说明'] ?? r['spec'] ?? r['规格'] ?? '').trim()
    const rawCat = String(r['分类'] ?? r['category'] ?? 'software')
      .trim()
      .toLowerCase()
    const category = (validCats.has(rawCat) ? rawCat : 'other') as CatalogCategory
    const unit = String(r['计量单位'] ?? r['unit'] ?? r['单位'] ?? '项').trim() || '项'
    const unitPrice = Number(r['标准单价'] ?? r['unitPrice'] ?? r['单价'] ?? 0) || 0
    const costPrice = Number(r['内部成本价'] ?? r['costPrice'] ?? r['成本价'] ?? 0) || 0
    const taxRate =
      Number(r['默认税率(%)'] ?? r['税率'] ?? r['taxRate'] ?? 6) || 0
    const rawCur = String(r['币种'] ?? r['currency'] ?? 'CNY')
      .trim()
      .toUpperCase()
    const currency = (validCur.has(rawCur) ? rawCur : 'CNY') as CurrencyCode
    const rawStatus = String(r['状态'] ?? r['active'] ?? '启用').trim()
    const active = rawStatus !== '停用' && rawStatus.toLowerCase() !== 'false' && rawStatus !== '0'
    out.push({
      code,
      name,
      spec,
      category,
      unit,
      unitPrice,
      costPrice,
      taxRate,
      currency,
      active,
    })
  }
  return out
}
