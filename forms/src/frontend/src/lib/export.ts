import type { FormDTO, FormField, FormResponseDTO, UploadedFileRef } from '@/lib/types'
import { formatOptionDisplay } from '@/lib/validation'

function displayWidth(val: unknown): number {
  const str = val == null ? '' : String(val)
  let width = 0
  for (const ch of str) {
    width += ch.charCodeAt(0) > 0x7f ? 2 : 1
  }
  return width
}

function autoCols(aoa: Array<Array<unknown>>): Array<{ wch: number }> {
  const colCount = aoa[0]?.length ?? 0
  return Array.from({ length: colCount }, (_, colIdx) => {
    let maxW = 0
    for (const row of aoa) {
      const w = displayWidth(row[colIdx])
      if (w > maxW) maxW = w
    }
    return { wch: Math.min(50, Math.max(10, maxW + 3)) }
  })
}

function formatExportDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function formatXlsxCell(field: FormField, value: unknown): string | number {
  if (value === null || value === undefined || value === '') return ''
  if (field.type === 'number' || field.type === 'rating') {
    const num = Number(value)
    if (Number.isFinite(num)) return num
  }
  if (field.type === 'consent') {
    return value === true || value === 'true' || value === 1 ? '已同意' : '未勾选'
  }
  if (field.type === 'signature') {
    return '已签名'
  }
  if (field.type === 'datetime') {
    return String(value).replace('T', ' ')
  }
  if (field.type === 'image' || field.type === 'file') {
    if (Array.isArray(value)) {
      return (value as Array<UploadedFileRef>)
        .map((item) =>
          item && typeof item === 'object' && 'name' in item
            ? String(item.name)
            : String(item),
        )
        .join('; ')
    }
    return String(value)
  }
  if (Array.isArray(value)) {
    return value.map((item) => formatOptionDisplay(String(item))).join('; ')
  }
  return formatOptionDisplay(String(value))
}

/**
 * 使用 SheetJS 在前端构造真 Excel（.xlsx）并返回 Base64 与安全文件名：
 * - 自动过滤 section / page_break 布局项
 * - 自动按中英文显示宽度计算每列 !cols 列宽
 */
export async function buildFormResponsesXlsxBase64(
  form: FormDTO,
  responses: Array<FormResponseDTO>,
): Promise<{ filename: string; contentBase64: string }> {
  const XLSX = await import('xlsx')
  const answerFields = form.fields.filter(
    (f) => f.type !== 'section' && f.type !== 'page_break',
  )

  const headers: Array<string> = [
    '回执编号',
    '提交时间',
    '提交人',
    '关联任务ID',
    ...answerFields.map((f) => f.title),
  ]

  const aoa: Array<Array<string | number>> = [headers]
  for (const r of responses) {
    aoa.push([
      r.receiptCode ?? '',
      formatExportDateTime(r.submittedAt),
      r.isAnonymous ? '匿名成员' : r.submitterName,
      r.linkedTaskId ?? '',
      ...answerFields.map((f) => formatXlsxCell(f, r.answers[f.id])),
    ])
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = autoCols(aoa)

  const wb = XLSX.utils.book_new()
  const sheetName =
    form.title.replace(/[\\/?*[\]:]/g, '').trim().slice(0, 31) || '回复记录'
  XLSX.utils.book_append_sheet(wb, ws, sheetName)

  const contentBase64 = XLSX.write(wb, {
    type: 'base64',
    bookType: 'xlsx',
  }) as string

  const safeTitle =
    form.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40) || 'forms'
  return {
    filename: `${safeTitle}_responses.xlsx`,
    contentBase64,
  }
}
