import type {
  DashboardData,
  Sku,
  SkuImportRowInput,
  StockLedgerEntry,
  Warehouse,
} from '@/lib/types'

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
    return { wch: Math.min(44, Math.max(10, maxW + 3)) }
  })
}

const LEDGER_TYPE_ZH: Record<string, string> = {
  purchase_in: '采购入库',
  sale_out: '销售出库',
  transfer_out: '调拨出库',
  transfer_in: '调拨入库',
  stocktake_gain: '盘盈入库',
  stocktake_loss: '盘亏出库',
}

/**
 * 动态按需加载 SheetJS (`xlsx`)，构造三工作表真 Excel (`.xlsx`)：
 * 1. 「实时分仓台账」
 * 2. 「出入库变动流水」
 * 3. 「经营毛利汇总」
 */
export async function buildInventoryXlsxBase64(params: {
  skus: Array<Sku>
  warehouses: Array<Warehouse>
  ledger: Array<StockLedgerEntry>
  dashboard: DashboardData
}): Promise<string> {
  const XLSX = await import('xlsx')
  const { skus, warehouses, ledger, dashboard } = params

  // Sheet 1: 实时分仓台账
  const stockHeader: Array<string> = [
    'SKU 编码',
    '商品名称',
    '规格型号',
    '分类',
    '单位',
    '移动加权均价(元)',
    '参考采购价(元)',
    '参考销售价(元)',
    '总库存',
    '库存总货值(元)',
    '安全库存下限',
    '安全库存上限',
    '库存状态',
    ...warehouses.map((w) => `${w.name}(${w.code})`),
  ]
  const stockAoa: Array<Array<string | number>> = [stockHeader]
  for (const s of skus) {
    const whMap = new Map(
      s.warehouseStocks.map((ws) => [ws.warehouseId, ws.quantity]),
    )
    const statusLabel = s.isLowStock
      ? '低库存预警'
      : s.isOverStock
        ? '超储'
        : '正常'
    stockAoa.push([
      s.skuCode,
      s.name,
      s.spec,
      s.category,
      s.unit,
      s.avgCost,
      s.refPurchasePrice,
      s.refSalePrice,
      s.totalStock,
      s.stockValue,
      s.minStock,
      s.maxStock,
      statusLabel,
      ...warehouses.map((w) => whMap.get(w.id) ?? 0),
    ])
  }

  // Sheet 2: 出入库变动流水
  const ledgerAoa: Array<Array<string | number>> = [
    [
      '业务日期',
      '单据编号',
      '变动类型',
      '仓库',
      'SKU 编码',
      '商品名称',
      '单位',
      '变动前数量',
      '变动数量',
      '变动后数量',
      '移动成本均价',
      '业务单价',
      '业务金额',
      '单笔毛利',
      '往来单位/流向',
      '经手人',
      '备注',
    ],
  ]
  for (const l of ledger) {
    ledgerAoa.push([
      l.bizDate,
      l.orderNo,
      LEDGER_TYPE_ZH[l.orderType] ?? l.orderType,
      l.warehouseName,
      l.skuCode,
      l.skuName,
      l.unit,
      l.beforeQty,
      l.deltaQty,
      l.afterQty,
      l.unitCost,
      l.unitPrice,
      l.amount,
      l.profit,
      l.partnerName,
      l.operatorName,
      l.remark,
    ])
  }

  // Sheet 3: 经营毛利汇总
  const profitAoa: Array<Array<string | number>> = [
    ['经营指标汇总', '数值', '说明', '', '', '', '', ''],
    ['库存总货值(元)', dashboard.totalStockValue, `覆盖 ${dashboard.totalSkuCount} 个 SKU`, '', '', '', '', ''],
    ['在库总数量', dashboard.totalStockQty, `低库存预警 ${dashboard.lowStockCount} 个`, '', '', '', '', ''],
    [`近 ${dashboard.days} 天采购入库(元)`, dashboard.periodInboundAmount, '', '', '', '', '', ''],
    [`近 ${dashboard.days} 天销售出库(元)`, dashboard.periodOutboundAmount, '', '', '', '', '', ''],
    [`近 ${dashboard.days} 天销售毛利(元)`, dashboard.periodGrossProfit, `综合毛利率 ${dashboard.periodProfitMargin}%`, '', '', '', '', ''],
    ['', '', '', '', '', '', '', ''],
    [
      'SKU 编码',
      '商品名称',
      '分类',
      '单位',
      '累计销售数量',
      '累计销售额(元)',
      '累计销售成本(元)',
      '累计毛利(元)',
      '毛利率(%)',
    ],
  ]
  for (const p of dashboard.skuProfits) {
    profitAoa.push([
      p.skuCode,
      p.skuName,
      p.category,
      p.unit,
      p.soldQty,
      p.salesRevenue,
      p.salesCost,
      p.grossProfit,
      p.profitMargin,
    ])
  }

  const wb = XLSX.utils.book_new()

  const wsStock = XLSX.utils.aoa_to_sheet(stockAoa)
  wsStock['!cols'] = autoCols(stockAoa)
  XLSX.utils.book_append_sheet(wb, wsStock, '实时分仓台账')

  const wsLedger = XLSX.utils.aoa_to_sheet(ledgerAoa)
  wsLedger['!cols'] = autoCols(ledgerAoa)
  XLSX.utils.book_append_sheet(wb, wsLedger, '出入库变动流水')

  const wsProfit = XLSX.utils.aoa_to_sheet(profitAoa)
  wsProfit['!cols'] = autoCols(profitAoa)
  XLSX.utils.book_append_sheet(wb, wsProfit, '经营毛利汇总')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}

/** 构造商品批量导入标准 `.xlsx` 模板（base64） */
export async function buildSkuImportTemplateBase64(): Promise<string> {
  const XLSX = await import('xlsx')
  const aoa: Array<Array<string | number>> = [
    [
      'SKU编码*',
      '商品名称*',
      '规格型号',
      '分类',
      '单位',
      '安全库存下限',
      '安全库存上限',
      '参考采购价',
      '参考销售价',
      '商品条码',
      '备注',
    ],
    [
      'SKU-MOUSE-01',
      '人体工学无线静音鼠标',
      '双模蓝牙 / Type-C 充电',
      '网络配件',
      '只',
      20,
      100,
      85,
      149,
      '6901002026901',
      '示例行，导入前可修改或新增更多行',
    ],
  ]
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = autoCols(aoa)
  XLSX.utils.book_append_sheet(wb, ws, 'SKU批量导入模板')
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}

function cleanFormulaCell(raw: unknown): string {
  let s = raw == null ? '' : String(raw).trim()
  while (s.length > 0 && ['=', '+', '@', '\t', '\r', "'"].includes(s[0])) {
    s = s.slice(1).trim()
  }
  if (s.startsWith('-') && Number.isNaN(Number(s))) {
    s = s.slice(1).trim()
  }
  return s
}

function toSafeNum(raw: unknown): number {
  const n = Number(String(raw ?? '').replace(/,/g, '').trim())
  return Number.isFinite(n) && n >= 0 ? n : 0
}

/** 前端解析用户上传的 `.xlsx` 文件，输出防公式注入的 SKU 导入行 */
export async function parseSkuImportXlsx(
  file: File,
): Promise<Array<SkuImportRowInput>> {
  const XLSX = await import('xlsx')
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array' })
  const firstSheet = wb.SheetNames[0]
  if (!firstSheet) return []
  const ws = wb.Sheets[firstSheet]
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
  })

  const out: Array<SkuImportRowInput> = []
  for (const r of rows) {
    const skuCode = cleanFormulaCell(
      r['SKU编码*'] ?? r['SKU编码'] ?? r['SKU 编码'] ?? r.skuCode ?? r.SKU,
    )
    const name = cleanFormulaCell(
      r['商品名称*'] ?? r['商品名称'] ?? r.name ?? r.Name,
    )
    if (!skuCode && !name) continue
    out.push({
      skuCode,
      name,
      spec: cleanFormulaCell(r['规格型号'] ?? r.spec ?? ''),
      category: cleanFormulaCell(r['分类'] ?? r.category ?? '未分类') || '未分类',
      unit: cleanFormulaCell(r['单位'] ?? r.unit ?? '件') || '件',
      minStock: toSafeNum(r['安全库存下限'] ?? r.minStock),
      maxStock: toSafeNum(r['安全库存上限'] ?? r.maxStock),
      refPurchasePrice: toSafeNum(r['参考采购价'] ?? r.refPurchasePrice),
      refSalePrice: toSafeNum(r['参考销售价'] ?? r.refSalePrice),
      barcode: cleanFormulaCell(r['商品条码'] ?? r['条码'] ?? r.barcode ?? ''),
      remark: cleanFormulaCell(r['备注'] ?? r.remark ?? ''),
    })
  }
  return out
}
