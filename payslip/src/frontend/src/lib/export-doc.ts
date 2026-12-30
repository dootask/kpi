// 导出文档的 HTML 构造器（纯函数，无 window）：工资条 / 发薪凭证 / 薪资证明。
// 同一份 HTML 既用于 html2canvas→jsPDF 生成可下载 PDF，也用于浏览器打印视图，二者同源一致。
// 关键约束：
//  - 颜色一律用 hex/rgb，**不可用 Tailwind 的 oklch**（html2canvas 解析 oklch 会抛错），故全程内联样式自带配色。
//  - 水印复用阶段5 的 watermarkSvgDataUrl，作整页平铺背景，与页面端水印同款。
//  - 金额一律「分」，展示走 format.ts ÷100。
import type { PayslipItem, Payslip } from '#/lib/types'
import { formatMoney, formatPeriod } from '#/lib/format'
import { today, watermarkSvgDataUrl, watermarkText } from '#/lib/watermark'
import type { PeriodStats } from '#/lib/stats'
import { pick } from '#/lib/i18n'

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// A4 宽度按 96dpi ≈ 794px；留白后内容宽约 720px。
const PAGE_CSS = `
*{box-sizing:border-box;margin:0;padding:0;}
.ps-doc{position:relative;width:794px;min-height:1123px;background:#ffffff;color:#1f2430;
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;
  font-size:14px;line-height:1.6;padding:48px 40px;}
.ps-wm{position:absolute;inset:0;pointer-events:none;z-index:0;background-repeat:repeat;}
.ps-body{position:relative;z-index:1;}
.ps-title{font-size:22px;font-weight:700;text-align:center;margin-bottom:4px;}
.ps-sub{text-align:center;color:#6b7280;font-size:13px;margin-bottom:24px;}
.ps-section{border:1px solid #e5e7eb;border-radius:8px;padding:16px 18px;margin-bottom:18px;}
.ps-row{display:flex;justify-content:space-between;gap:16px;margin-bottom:6px;}
.ps-meta{color:#6b7280;font-size:13px;margin-bottom:10px;}
.ps-amts{display:flex;gap:24px;margin:10px 0;flex-wrap:wrap;}
.ps-amts b{color:#111827;}
.ps-net{font-size:18px;font-weight:700;color:#16a34a;}
table{width:100%;border-collapse:collapse;margin-top:8px;font-size:13px;}
th,td{border:1px solid #e5e7eb;padding:7px 10px;text-align:left;}
th{background:#f9fafb;color:#374151;font-weight:600;}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;}
.ps-earn{color:#166534;}
.ps-ded{color:#9a3412;}
.ps-foot{margin-top:32px;display:flex;justify-content:space-between;color:#374151;font-size:13px;}
.ps-seal{margin-top:40px;text-align:right;color:#374151;font-size:13px;line-height:2.2;}
.ps-seal .box{display:inline-block;width:160px;height:90px;border:1px dashed #9ca3af;border-radius:6px;
  text-align:center;color:#9ca3af;line-height:90px;margin-left:12px;vertical-align:middle;}
.ps-para{margin:14px 0;text-indent:2em;font-size:15px;line-height:2.1;}
`

// 包一层文档外壳：标题 + 可选水印背景 + 正文。
function docShell(
  title: string,
  bodyHtml: string,
  watermarkName: string,
): string {
  const wm = watermarkSvgDataUrl(watermarkText(watermarkName))
  return (
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">` +
    `<title>${esc(title)}</title><style>${PAGE_CSS}` +
    `@media print{@page{size:A4;margin:0;}body{margin:0;}.ps-doc{box-shadow:none;}}` +
    `</style></head><body>` +
    `<div class="ps-doc"><div class="ps-wm" style="background-image:url(${wm})"></div>` +
    `<div class="ps-body">${bodyHtml}</div></div>` +
    `</body></html>`
  )
}

function itemsTable(items: Array<PayslipItem>): string {
  if (items.length === 0) return ''
  const rows = items
    .map(
      (it) =>
        `<tr><td>${esc(it.label)}</td>` +
        `<td>${it.type === 'earning' ? `<span class="ps-earn">${pick('收入', 'Earning')}</span>` : `<span class="ps-ded">${pick('扣除', 'Deduction')}</span>`}</td>` +
        `<td class="num">${it.type === 'earning' ? '+' : '-'}${esc(formatMoney(it.amount))}</td></tr>`,
    )
    .join('')
  return (
    `<table><thead><tr><th>${pick('项目', 'Item')}</th><th>${pick('类型', 'Type')}</th><th class="num">${pick('金额', 'Amount')}</th></tr></thead>` +
    `<tbody>${rows}</tbody></table>`
  )
}

function payslipSection(p: Payslip, showName: boolean): string {
  return (
    `<div class="ps-section">` +
    `<div class="ps-row"><b>${esc(formatPeriod(p.period))}</b>` +
    `${showName && p.employeeName ? `<span>${esc(p.employeeName)}</span>` : ''}</div>` +
    `<div class="ps-meta">${pick('发放时间', 'Issued at')}：${esc(p.issuedAt ? p.issuedAt.replace('T', ' ').replace('Z', '') : '—')}</div>` +
    `<div class="ps-amts">` +
    `<span>${pick('应发合计', 'Gross total')} <b>${esc(formatMoney(p.gross))}</b></span>` +
    `<span>${pick('扣除合计', 'Deductions total')} <b>${esc(formatMoney(p.deduction))}</b></span>` +
    `<span class="ps-net">${pick('实发', 'Net pay')} ${esc(formatMoney(p.net))}</span>` +
    `</div>` +
    itemsTable(p.items) +
    (p.remark ? `<p class="ps-meta" style="margin-top:10px">${pick('备注', 'Remark')}：${esc(p.remark)}</p>` : '') +
    `</div>`
  )
}

// ① 工资条：单条或整月（多条）。watermarkName 用于水印（员工本人姓名 / 「机密」）。
export function buildPayslipDoc(
  payslips: Array<Payslip>,
  opts: {
    heading?: string
    subheading?: string
    showName?: boolean // 多人/管理员导出时在每条显示姓名
    watermarkName: string
  },
): string {
  const heading = opts.heading || pick('工资条', 'Payslip')
  const sub = opts.subheading
    ? `<div class="ps-sub">${esc(opts.subheading)}</div>`
    : ''
  const body =
    `<div class="ps-title">${esc(heading)}</div>${sub}` +
    payslips.map((p) => payslipSection(p, !!opts.showName)).join('')
  return docShell(heading, body, opts.watermarkName)
}

// ③ 企业发薪凭证：整月汇总凭证（公司抬头占位）。
export function buildVoucherDoc(
  stats: PeriodStats,
  opts: { companyName?: string | null; date?: string },
): string {
  const company = opts.companyName?.trim() || pick('【公司名称】', '[Company Name]')
  const date = opts.date || today()
  const itemRows = stats.items
    .map(
      (it) =>
        `<tr><td>${esc(it.label)}</td>` +
        `<td>${it.type === 'earning' ? `<span class="ps-earn">${pick('收入', 'Earning')}</span>` : `<span class="ps-ded">${pick('扣除', 'Deduction')}</span>`}</td>` +
        `<td class="num">${esc(it.count)}</td>` +
        `<td class="num">${esc(formatMoney(it.total))}</td></tr>`,
    )
    .join('')
  const body =
    `<div class="ps-title">${esc(company)}</div>` +
    `<div class="ps-sub">${pick('发薪凭证', 'Payroll Voucher')} · ${esc(formatPeriod(stats.period))}</div>` +
    `<div class="ps-section">` +
    `<table><tbody>` +
    `<tr><th>${pick('发放人数', 'Headcount')}</th><td class="num">${esc(stats.headcount)}${pick(' 人', '')}</td>` +
    `<th>${pick('工资条数', 'Payslip count')}</th><td class="num">${esc(stats.count)}${pick(' 条', '')}</td></tr>` +
    `<tr><th>${pick('应发合计', 'Gross total')}</th><td class="num">${esc(formatMoney(stats.grossTotal))}</td>` +
    `<th>${pick('扣除合计', 'Deductions total')}</th><td class="num">${esc(formatMoney(stats.deductionTotal))}</td></tr>` +
    `<tr><th>${pick('实发合计', 'Net total')}</th><td class="num"><b>${esc(formatMoney(stats.netTotal))}</b></td>` +
    `<th></th><td></td></tr>` +
    `</tbody></table>` +
    `</div>` +
    (itemRows
      ? `<div class="ps-section"><b>${pick('明细项汇总', 'Item Summary')}</b>` +
        `<table><thead><tr><th>${pick('项目', 'Item')}</th><th>${pick('类型', 'Type')}</th><th class="num">${pick('笔数', 'Count')}</th><th class="num">${pick('金额合计', 'Total Amount')}</th></tr></thead>` +
        `<tbody>${itemRows}</tbody></table></div>`
      : '') +
    `<div class="ps-foot"><span>${pick('制表日期', 'Date')}：${esc(date)}</span><span>${pick('制表', 'Prepared by')}：____________</span><span>${pick('审核', 'Reviewed by')}：____________</span></div>` +
    `<div class="ps-seal">${pick('（财务专用章 / 公司公章）', '(Finance Seal / Company Seal)')}<span class="box">${pick('盖章处', 'Seal here')}</span></div>`
  return docShell(`${pick('发薪凭证', 'Payroll Voucher')}-${stats.period}`, body, company)
}

// ④ 员工薪资证明：单人开具（抬头 / 盖章位占位）。
export function buildCertDoc(opts: {
  companyName?: string | null
  employeeName: string
  payslips: Array<Payslip> // 该员工最近若干月 issued（用于取月数 + 平均实发）
  date?: string
}): string {
  const company = opts.companyName?.trim() || pick('【公司名称】', '[Company Name]')
  const date = opts.date || today()
  const list = opts.payslips
  const months = list.length
  const avgNet =
    months > 0
      ? Math.round(list.reduce((s, p) => s + p.net, 0) / months)
      : 0
  const avgGross =
    months > 0
      ? Math.round(list.reduce((s, p) => s + p.gross, 0) / months)
      : 0
  const periodsText =
    months > 0
      ? `${formatPeriod(list[list.length - 1].period)} ${pick('至', 'to')} ${formatPeriod(list[0].period)}`
      : '—'
  const body =
    `<div class="ps-title">${esc(company)}</div>` +
    `<div class="ps-sub">${pick('薪 资 证 明', 'Salary Certificate')}</div>` +
    `<p class="ps-para">${pick(`兹证明 <b>${esc(opts.employeeName)}</b> 为本公司员工。`, `This is to certify that <b>${esc(opts.employeeName)}</b> is an employee of this company.`)}` +
    `${months > 0 ? pick(`根据 ${esc(periodsText)} 共 ${months} 个月的工资发放记录，其月平均应发工资为 <b>${esc(formatMoney(avgGross))}</b>，月平均实发工资为 <b>${esc(formatMoney(avgNet))}</b>。`, `Based on the payroll records of ${esc(periodsText)} (${months} month${months > 1 ? 's' : ''} in total), the monthly average gross salary is <b>${esc(formatMoney(avgGross))}</b> and the monthly average net salary is <b>${esc(formatMoney(avgNet))}</b>.`) : pick('其工资发放记录见公司薪资系统。', 'Payroll records are available in the company payroll system.')}</p>` +
    `<p class="ps-para">${pick('特此证明。本证明仅用于证明该员工在本公司的任职与薪资情况，不作其他用途。', 'This certificate is hereby issued. It is solely for the purpose of certifying the employment and salary status of this employee at this company and shall not be used for any other purpose.')}</p>` +
    `<div class="ps-seal">${esc(company)}<br/>${esc(date)}<span class="box">${pick('盖章处', 'Seal here')}</span></div>`
  return docShell(`${pick('薪资证明', 'Salary Certificate')}-${opts.employeeName}`, body, opts.employeeName)
}
