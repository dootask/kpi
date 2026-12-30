import { formatDateShort } from '@/lib/domain'
import type {
  ClaimStatus,
  ExpenseCategory,
  ExpenseClaim,
  InvoiceType,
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
    return { wch: Math.min(46, Math.max(10, maxW + 3)) }
  })
}

const CAT_ZH: Record<ExpenseCategory, string> = {
  travel: '差旅交通',
  hotel: '酒店住宿',
  meal: '业务餐饮',
  office: '办公用品',
  software: '软件云服务',
  procurement: '采购外包',
  other: '其他费用',
}

const INV_ZH: Record<InvoiceType, string> = {
  vat_special: '增值税专用发票',
  vat_normal: '增值税普通发票',
  none: '无票/收据',
}

const STATUS_ZH: Record<ClaimStatus, string> = {
  draft: '草稿',
  pending: '待审批',
  approved: '已批准待打款',
  paid: '已打款',
  rejected: '已驳回',
}

/**
 * 动态按需加载 SheetJS（xlsx），构造双工作表真 Excel (.xlsx)：
 * - 工作表 1：「报销明细与进项税台账」
 * - 工作表 2：「银行代发打款清册」
 */
export async function buildExpensesXlsxBase64(
  claims: Array<ExpenseClaim>,
): Promise<string> {
  const XLSX = await import('xlsx')

  const ledgerAoa: Array<Array<string | number>> = [
    [
      '报销单号',
      '报销事由',
      '报销人',
      '部门',
      '归属预算池',
      '单据状态',
      '费用科目',
      '发生日期',
      '明细说明',
      '发票类型',
      '发票号码',
      '税率(%)',
      '含税金额',
      '不含税金额',
      '税额',
      '可抵扣进项税额',
      '是否超标',
      '超标差额',
      '超标说明',
      '打款批次号',
      '银行回单号',
    ],
  ]

  const payoutAoa: Array<Array<string | number>> = [
    [
      '报销单号',
      '报销事由',
      '单据状态',
      '收款户名',
      '开户银行及支行',
      '收款银行卡号',
      '报销总额',
      '关联借款单号',
      '借款冲抵金额',
      '实际结算净额',
      '结算方向',
      '打款批次号',
      '银行回单号',
      '打款日期',
    ],
  ]

  for (const c of claims) {
    const settlementDir =
      c.netPayoutAmount > 0
        ? '公司补付员工'
        : c.netPayoutAmount < 0
          ? '员工退回公司'
          : '借款冲平'

    payoutAoa.push([
      c.claimNo,
      c.title,
      STATUS_ZH[c.status] ?? c.status,
      c.bankAccountName || c.applicantName,
      c.bankName,
      c.bankAccountNo || c.bankAccountNoMasked,
      c.totalAmount,
      c.loanNo,
      c.loanOffsetAmount,
      c.netPayoutAmount,
      settlementDir,
      c.payoutBatchNo,
      c.bankReceiptNo,
      c.paidAt ? formatDateShort(c.paidAt) : '',
    ])

    const items = c.items ?? []
    if (items.length === 0) {
      ledgerAoa.push([
        c.claimNo,
        c.title,
        c.applicantName,
        c.department,
        c.budgetName,
        STATUS_ZH[c.status] ?? c.status,
        '',
        '',
        '',
        '',
        '',
        0,
        c.totalAmount,
        c.netExclTax,
        0,
        c.deductibleTax,
        c.hasOverLimit ? '是' : '否',
        c.overLimitAmount,
        c.overLimitReason,
        c.payoutBatchNo,
        c.bankReceiptNo,
      ])
    } else {
      for (const it of items) {
        ledgerAoa.push([
          c.claimNo,
          c.title,
          c.applicantName,
          c.department,
          c.budgetName,
          STATUS_ZH[c.status] ?? c.status,
          CAT_ZH[it.category] ?? it.category,
          it.expenseDate,
          it.description,
          INV_ZH[it.invoiceType] ?? it.invoiceType,
          it.invoiceNo,
          it.taxRate,
          it.amount,
          it.amountExclTax,
          it.taxAmount,
          it.deductibleTax,
          it.isOverLimit ? '超标' : '正常',
          it.overLimitDelta,
          it.isOverLimit ? c.overLimitReason : '',
          c.payoutBatchNo,
          c.bankReceiptNo,
        ])
      }
    }
  }

  const wb = XLSX.utils.book_new()

  const wsLedger = XLSX.utils.aoa_to_sheet(ledgerAoa)
  wsLedger['!cols'] = autoCols(ledgerAoa)
  XLSX.utils.book_append_sheet(wb, wsLedger, '报销明细与进项税台账')

  const wsPayout = XLSX.utils.aoa_to_sheet(payoutAoa)
  wsPayout['!cols'] = autoCols(payoutAoa)
  XLSX.utils.book_append_sheet(wb, wsPayout, '银行代发打款清册')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
