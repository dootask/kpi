// 批量导入解析（前端侧，仅在浏览器事件回调里调用）。
// 解析库用 SheetJS（xlsx）：动态 import 以便代码分割、避免进入 SSR/主包；同一库同时处理 .xlsx 与 .csv。
//
// ── 导入列格式（首行为表头）─────────────────────────────────────────────
//  元信息列（按别名识别，忽略大小写/空格）：
//    用户ID | userid | user_id | id        → 员工用户ID（优先用于匹配）
//    邮箱   | email  | 电子邮箱             → 用邮箱经主程序解析为用户ID
//    姓名   | 昵称   | name | nickname      → 用姓名（昵称精确）解析为用户ID
//    月份   | period | 工资月份            → YYYY-MM（缺省用弹层选的统一月份）
//    备注   | remark | note               → 备注
//  明细列（其余所有列）：表头即明细项名，单元格填「元」金额（小数可）。
//    列名以 [扣]/(扣)/（扣）/【扣】 结尾、或以 - 开头 → 该列记为「扣除」，否则「收入」。
//    单元格空/0/非数字 → 该员工不含此项（允许各人明细不同）。
//  例：  用户ID,邮箱,姓名,月份,基本工资,绩效奖金,社保[扣],个税[扣],备注

import type * as XLSXModule from 'xlsx'
import { csvSafeCell, sanitizeImportText } from '#/lib/csv'
import { pick } from '#/lib/i18n'

export interface ImportColumn {
  label: string
  type: 'earning' | 'deduction'
}

export interface ParsedRow {
  userId: number | null
  email: string | null
  name: string | null
  period: string | null
  remark: string | null
  // 明细列名 → 原始单元格文本（「元」）。
  amounts: Record<string, string>
}

export interface ParseResult {
  columns: Array<ImportColumn> // 文件中出现的明细列（含类型）
  rows: Array<ParsedRow>
}

// 元信息列别名 → 字段名。
const META_ALIASES: Record<string, keyof Omit<ParsedRow, 'amounts'>> = {
  用户id: 'userId',
  userid: 'userId',
  user_id: 'userId',
  id: 'userId',
  邮箱: 'email',
  电子邮箱: 'email',
  email: 'email',
  姓名: 'name',
  昵称: 'name',
  name: 'name',
  nickname: 'name',
  月份: 'period',
  工资月份: 'period',
  period: 'period',
  备注: 'remark',
  remark: 'remark',
  note: 'note' as never, // 兜底；映射到 remark
}

function metaField(header: string): keyof Omit<ParsedRow, 'amounts'> | null {
  const k = header.trim().toLowerCase().replace(/\s+/g, '')
  if (k === 'note') return 'remark'
  return META_ALIASES[k] ?? null
}

// 扣除标记：中文「[扣]」及变体，或英文「[Deduct]」（导出英文模板回读需识别）。
const DEDUCT_SUFFIX = /\s*[[(（【]\s*(?:扣|deduct)\s*[\])）】]\s*$/i

/** 由明细列表头解析出 { label, type }（剥掉扣除标记）。 */
export function parseItemHeader(header: string): ImportColumn {
  let label = header.trim()
  let type: 'earning' | 'deduction' = 'earning'
  if (DEDUCT_SUFFIX.test(label)) {
    type = 'deduction'
    label = label.replace(DEDUCT_SUFFIX, '').trim()
  } else if (label.startsWith('-')) {
    type = 'deduction'
    label = label.slice(1).trim()
  }
  return { label, type }
}

/** 导出文件时把明细列名带上扣除标记，使下载的模板可被原样回读。 */
export function itemHeaderText(col: ImportColumn): string {
  return col.type === 'deduction'
    ? `${col.label}${pick('[扣]', '[Deduct]')}`
    : col.label
}

async function xlsx() {
  // 动态导入：仅在用户上传/下载时加载，不进入主包，也不在 SSR 阶段执行。
  // xlsx 为 CJS，按 Vite 的互操作可能挂在 default 上，做一次兜底。
  const mod = (await import('xlsx')) as unknown as Record<string, unknown>
  return (mod.default ?? mod) as typeof XLSXModule
}

/** 解析上传的 .xlsx/.csv 文件 → 列定义 + 行数据。失败抛错由调用方提示。 */
export async function parseSpreadsheet(file: File): Promise<ParseResult> {
  const XLSX = await xlsx()
  const isCsv = /\.csv$/i.test(file.name)
  const wb = isCsv
    ? XLSX.read(await file.text(), { type: 'string' })
    : XLSX.read(await file.arrayBuffer(), { type: 'array' })
  const sheet = wb.Sheets[wb.SheetNames[0]]
  if (!sheet) return { columns: [], rows: [] }
  // header:1 → 二维数组；raw:false 让金额以格式化字符串返回；defval 补空串。
  const aoa = XLSX.utils.sheet_to_json<Array<string>>(sheet, {
    header: 1,
    raw: false,
    defval: '',
    blankrows: false,
  })
  if (aoa.length === 0) return { columns: [], rows: [] }

  const headers = (aoa[0] ?? []).map((h) => String(h ?? '').trim())
  // 逐列分类：元信息列 or 明细列。
  const metaCols: Array<{ index: number; field: keyof Omit<ParsedRow, 'amounts'> }> = []
  const itemCols: Array<{ index: number; col: ImportColumn }> = []
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i]
    if (!h) continue
    const mf = metaField(h)
    if (mf) metaCols.push({ index: i, field: mf })
    else itemCols.push({ index: i, col: parseItemHeader(h) })
  }

  const columns = itemCols.map((c) => c.col)
  const rows: Array<ParsedRow> = []
  for (let r = 1; r < aoa.length; r++) {
    const cells = aoa[r] ?? []
    const row: ParsedRow = {
      userId: null,
      email: null,
      name: null,
      period: null,
      remark: null,
      amounts: {},
    }
    let hasAny = false
    for (const m of metaCols) {
      const v = String(cells[m.index] ?? '').trim()
      if (!v) continue
      hasAny = true
      if (m.field === 'userId') {
        const n = parseInt(v, 10)
        row.userId = Number.isFinite(n) && n > 0 ? n : null
      } else if (m.field === 'period') {
        row.period = v
      } else if (m.field === 'name' || m.field === 'remark') {
        // 姓名/备注落库或参与导出，导入即清洗，避免上传文件里的公式注入载荷流出。
        row[m.field] = sanitizeImportText(v)
      } else {
        row[m.field] = v
      }
    }
    for (const c of itemCols) {
      const v = String(cells[c.index] ?? '').trim()
      if (v) {
        hasAny = true
        row.amounts[c.col.label] = v
      }
    }
    if (hasAny) rows.push(row)
  }
  return { columns, rows }
}

/** 触发浏览器下载一个 Blob。 */
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 生成并下载导入模板（含表头 + 一行占位示例）。format: 'csv' | 'xlsx'。 */
export async function downloadTemplate(
  columns: Array<ImportColumn>,
  format: 'csv' | 'xlsx',
): Promise<void> {
  const cols =
    columns.length > 0
      ? columns
      : [
          { label: pick('基本工资', 'Base Salary'), type: 'earning' as const },
          { label: pick('绩效奖金', 'Performance Bonus'), type: 'earning' as const },
          { label: pick('社保', 'Social Insurance'), type: 'deduction' as const },
          { label: pick('个税', 'Income Tax'), type: 'deduction' as const },
        ]
  const headers = [
    pick('用户ID', 'User ID'),
    pick('邮箱', 'Email'),
    pick('姓名', 'Name'),
    pick('月份', 'Period'),
    ...cols.map(itemHeaderText),
    pick('备注', 'Remark'),
  ]
  // 示例行：演示三种员工标识各填一种即可（这里给注释式占位，导入时空行会被忽略）。
  const sample = [
    '1001',
    '',
    '',
    '',
    ...cols.map((c) => (c.type === 'earning' ? '5000' : '500')),
    pick('可留空', 'Optional'),
  ]
  const XLSX = await xlsx()
  if (format === 'csv') {
    // CSV 才有公式注入风险：列名（模板项标签可含 = 等）与示例文本统一过 csvSafeCell。
    const safe = [headers, sample].map((row) => row.map(csvSafeCell))
    const ws = XLSX.utils.aoa_to_sheet(safe)
    const csv = XLSX.utils.sheet_to_csv(ws)
    // 加 BOM 便于 Excel 正确识别 UTF-8 中文。
    download(
      new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }),
      pick('工资条导入模板.csv', 'payslip-import-template.csv'),
    )
  } else {
    const ws = XLSX.utils.aoa_to_sheet([headers, sample])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, pick('工资条', 'Payslip'))
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
    download(
      new Blob([out], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      pick('工资条导入模板.xlsx', 'payslip-import-template.xlsx'),
    )
  }
}
