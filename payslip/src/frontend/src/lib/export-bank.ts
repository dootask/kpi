// 银行报盘文件导出（通用 CSV）：管理员把某月已发放工资条导出为银行批量代发可读的表格。
// 字段中「银行账号 / 开户行」本插件数据模型未采集，先做占位空列（见 NOTES 阶段6 的假设）；
// 金额按「分」内部计算，CSV 输出为「元」（两位小数）。CSV 复用 xlsx（与 lib/import 同库）+ UTF-8 BOM。
import type * as XlsxModule from 'xlsx'
import type { Payslip } from '#/lib/types'
import { centsToYuan, formatPeriod } from '#/lib/format'
import { triggerDownload } from '#/lib/download'
import { csvSafeCell } from '#/lib/csv'
import { pick } from '#/lib/i18n'

async function xlsx() {
  const mod = (await import('xlsx')) as unknown as Record<string, unknown>
  return (mod.default ?? mod) as typeof XlsxModule
}

// 表头按当前 UI 语言生成（不能停留在模块加载期固定语言）。
function bankHeaders(): Array<string> {
  return [
    pick('序号', 'No.'),
    pick('员工姓名', 'Employee Name'),
    pick('员工ID', 'Employee ID'),
    pick('银行账号', 'Bank Account'), // 占位：未采集
    pick('开户行', 'Bank Name'), // 占位：未采集
    pick('币种', 'Currency'),
    pick('实发金额(元)', 'Net Pay (CNY)'),
    pick('月份', 'Period'),
    pick('备注', 'Remark'),
  ]
}

/** 导出某月银行报盘 CSV。rows 应为该 period 的 issued 工资条。 */
export async function exportBankCsv(
  rows: Array<Payslip>,
  period: string,
): Promise<number> {
  const list = rows
    .filter((p) => p.status === 'issued' && p.period === period)
    .sort((a, b) => a.userId - b.userId)
  const aoa: Array<Array<string | number>> = [bankHeaders()]
  list.forEach((p, i) => {
    // 文本单元格统一过 csvSafeCell 防公式注入（数值原样返回）；员工姓名/备注是主要风险面。
    aoa.push(
      [
        i + 1,
        p.employeeName || `用户#${p.userId}`,
        p.userId,
        '', // 银行账号占位
        '', // 开户行占位
        'CNY',
        centsToYuan(p.net).toFixed(2),
        p.period,
        p.remark || '',
      ].map(csvSafeCell),
    )
  })
  const XLSX = await xlsx()
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  const csv = XLSX.utils.sheet_to_csv(ws)
  triggerDownload(
    new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }),
    `${pick('银行报盘', 'Bank-Payment')}-${formatPeriod(period).replace(/\s/g, '')}.csv`,
  )
  return list.length
}
