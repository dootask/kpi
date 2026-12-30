// 导出门面（浏览器侧）：把工资条数据 → export-doc 的 HTML → pdf.ts 的下载/打印 串起来，
// 供看板、工资条卡片、薪资证明弹层复用，避免各处重复拼装。
import type { Payslip } from '#/lib/types'
import type { PeriodStats } from '#/lib/stats'
import { formatPeriod } from '#/lib/format'
import {
  buildCertDoc,
  buildPayslipDoc,
  buildVoucherDoc,
} from '#/lib/export-doc'
import { htmlToPdf, printHtml } from '#/lib/pdf'
import { pick } from '#/lib/i18n'

const slug = (period: string) => formatPeriod(period).replace(/\s/g, '')

// ① 单条工资条 → PDF。
export function exportPayslipPdf(
  p: Payslip,
  watermarkName: string,
): Promise<void> {
  const html = buildPayslipDoc([p], {
    heading: pick('工资条', 'Payslip'),
    subheading: `${p.employeeName || ''} ${formatPeriod(p.period)}`.trim(),
    watermarkName,
  })
  return htmlToPdf(html, `${pick('工资条', 'Payslip')}-${slug(p.period)}.pdf`)
}

// ① 单条工资条 → 浏览器打印视图。
export function printPayslip(p: Payslip, watermarkName: string): Promise<void> {
  const html = buildPayslipDoc([p], {
    heading: pick('工资条', 'Payslip'),
    subheading: `${p.employeeName || ''} ${formatPeriod(p.period)}`.trim(),
    watermarkName,
  })
  return printHtml(html)
}

// ① 整月工资条（管理员，多人）→ PDF。rows 须为该 period 的 issued。
export function exportMonthPayslipsPdf(
  rows: Array<Payslip>,
  period: string,
  watermarkName: string,
): Promise<void> {
  const list = rows
    .filter((p) => p.status === 'issued' && p.period === period)
    .sort((a, b) => a.userId - b.userId)
  const html = buildPayslipDoc(list, {
    heading: pick('工资条（整月）', 'Payslips (Full Month)'),
    subheading: `${formatPeriod(period)} · ${pick(`共 ${list.length} 人`, `${list.length} people`)}`,
    showName: true,
    watermarkName,
  })
  return htmlToPdf(html, `${pick('整月工资条', 'Monthly-Payslips')}-${slug(period)}.pdf`)
}

// ③ 企业发薪凭证（整月汇总）→ PDF。
export function exportVoucherPdf(
  stats: PeriodStats,
  companyName: string | null,
): Promise<void> {
  const html = buildVoucherDoc(stats, { companyName })
  return htmlToPdf(html, `${pick('发薪凭证', 'Payroll-Voucher')}-${slug(stats.period)}.pdf`)
}

// ④ 员工薪资证明 → PDF。payslips 为该员工最近若干月 issued。
export function exportCertPdf(opts: {
  companyName: string | null
  employeeName: string
  payslips: Array<Payslip>
}): Promise<void> {
  const html = buildCertDoc(opts)
  return htmlToPdf(html, `${pick('薪资证明', 'Salary-Certificate')}-${opts.employeeName}.pdf`)
}
