import type { AccountPayable, PurchaseInvoice } from '@/lib/types'
import type { AppLocale } from '@/lib/i18n'

function statusText(status: AccountPayable['status'], locale: AppLocale): string {
  const zh: Record<AccountPayable['status'], string> = {
    unpaid: '未付款',
    partial: '部分付款',
    paid: '已结清',
    overdue: '已逾期',
  }
  const en: Record<AccountPayable['status'], string> = {
    unpaid: 'Unpaid',
    partial: 'Partial',
    paid: 'Paid',
    overdue: 'Overdue',
  }
  return locale === 'zh' ? zh[status] : en[status]
}

function buildRows(items: Array<AccountPayable>, locale: AppLocale) {
  if (locale === 'zh') {
    return items.map((ap) => ({
      应付单号: ap.apNo,
      关联采购单: ap.poNo,
      供应商: ap.supplierName,
      原始订单额: ap.originalAmount,
      RMA冲减额: ap.rmaDeductionAmount,
      应付净额: ap.totalAmount,
      已付金额: ap.paidAmount,
      未付余额: ap.unpaidAmount,
      已收票额: ap.invoicedAmount,
      待收票额: ap.pendingInvoiceAmount,
      到期日期: ap.dueDate,
      状态: statusText(ap.status, locale),
      逾期天数: ap.overdueDays > 0 ? ap.overdueDays : 0,
      发票号: ap.invoiceNo || '',
      备注: ap.notes || '',
    }))
  }
  return items.map((ap) => ({
    'AP No.': ap.apNo,
    'PO No.': ap.poNo,
    Supplier: ap.supplierName,
    'Original Amount': ap.originalAmount,
    'RMA Offset': ap.rmaDeductionAmount,
    'Net Payable': ap.totalAmount,
    'Paid Amount': ap.paidAmount,
    'Unpaid Balance': ap.unpaidAmount,
    'Invoiced Amount': ap.invoicedAmount,
    'Pending Invoice': ap.pendingInvoiceAmount,
    'Due Date': ap.dueDate,
    Status: statusText(ap.status, locale),
    'Overdue Days': ap.overdueDays > 0 ? ap.overdueDays : 0,
    'Invoice No.': ap.invoiceNo || '',
    Notes: ap.notes || '',
  }))
}

function buildInvoiceRows(items: Array<PurchaseInvoice>, locale: AppLocale) {
  if (locale === 'zh') {
    return items.map((inv) => ({
      发票号码: inv.invoiceNo,
      发票代码: inv.invoiceCode || '',
      发票类型: inv.invoiceType === 'vat_special' ? '增值税专票' : '增值税普票',
      关联采购单: inv.poNo,
      供应商: inv.supplierName,
      不含税金额: inv.amountExclTax,
      '税率(%)': inv.taxRate,
      税额: inv.taxAmount,
      价税合计: inv.totalAmount,
      开票日期: inv.invoiceDate,
      核销状态:
        inv.verifyStatus === 'matched'
          ? '三单匹配'
          : inv.verifyStatus === 'verified'
            ? '已核验'
            : '待核验',
      备注: inv.notes || '',
    }))
  }
  return items.map((inv) => ({
    'Invoice No.': inv.invoiceNo,
    'Invoice Code': inv.invoiceCode || '',
    Type: inv.invoiceType === 'vat_special' ? 'VAT Special' : 'VAT General',
    'PO No.': inv.poNo,
    Supplier: inv.supplierName,
    'Excl. Tax': inv.amountExclTax,
    'Tax Rate (%)': inv.taxRate,
    'Tax Amount': inv.taxAmount,
    'Total Amount': inv.totalAmount,
    'Invoice Date': inv.invoiceDate,
    'Verify Status': inv.verifyStatus,
    Notes: inv.notes || '',
  }))
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '')
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`
  }
  return str
}

export async function exportPayablesCsv(
  items: Array<AccountPayable>,
  locale: AppLocale,
): Promise<void> {
  const rows = buildRows(items, locale)
  if (rows.length === 0) return
  const headers = Object.keys(rows[0])
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      headers.map((h) => escapeCsvCell((r as Record<string, unknown>)[h])).join(','),
    ),
  ]
  const csv = `\uFEFF${lines.join('\r\n')}`
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const dateStr = new Date().toISOString().slice(0, 10)
  triggerDownload(blob, `procurement-payables-${dateStr}.csv`)
}

export async function exportPayablesExcel(
  items: Array<AccountPayable>,
  locale: AppLocale,
): Promise<void> {
  const XLSX = await import('xlsx')
  const rows = buildRows(items, locale)
  const sheet = XLSX.utils.json_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    sheet,
    locale === 'zh' ? '应付账款台账' : 'Accounts Payable',
  )
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const dateStr = new Date().toISOString().slice(0, 10)
  triggerDownload(blob, `procurement-payables-${dateStr}.xlsx`)
}

export async function exportInvoicesCsv(
  items: Array<PurchaseInvoice>,
  locale: AppLocale,
): Promise<void> {
  const rows = buildInvoiceRows(items, locale)
  if (rows.length === 0) return
  const headers = Object.keys(rows[0])
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      headers.map((h) => escapeCsvCell((r as Record<string, unknown>)[h])).join(','),
    ),
  ]
  const csv = `\uFEFF${lines.join('\r\n')}`
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const dateStr = new Date().toISOString().slice(0, 10)
  triggerDownload(blob, `procurement-invoices-${dateStr}.csv`)
}

export async function exportInvoicesExcel(
  items: Array<PurchaseInvoice>,
  locale: AppLocale,
): Promise<void> {
  const XLSX = await import('xlsx')
  const rows = buildInvoiceRows(items, locale)
  const sheet = XLSX.utils.json_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    wb,
    sheet,
    locale === 'zh' ? '进项采购发票台账' : 'Purchase Invoices',
  )
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const dateStr = new Date().toISOString().slice(0, 10)
  triggerDownload(blob, `procurement-invoices-${dateStr}.xlsx`)
}
