import { uploadExportApi } from '@/lib/api'
import { downloadDooTaskFile } from '@/lib/dootask'
import { getDisplayText, OPTION_COLORS } from '@/lib/format'
import type {
  Field,
  FieldConfig,
  FieldType,
  SelectOptionItem,
  TableRecord,
} from '@/lib/types'

let xlsxModulePromise: Promise<typeof import('xlsx')> | null = null

function loadXlsx(): Promise<typeof import('xlsx')> {
  xlsxModulePromise ??= import('xlsx')
  return xlsxModulePromise
}

export interface ParsedImportColumn {
  name: string
  detectedType: FieldType
  config: FieldConfig
}

export interface ParsedImportData {
  suggestedTableName: string
  columns: ParsedImportColumn[]
  rawRows: Array<Record<string, unknown>>
}

const DATE_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s]\d{1,2}:\d{2}(?::\d{2})?)?$/
const URL_RE = /^https?:\/\/\S+$/i

function detectColumnType(values: unknown[]): {
  type: FieldType
  config: FieldConfig
} {
  const nonEmpty = values.filter(
    (v) => v !== null && v !== undefined && String(v).trim() !== '',
  )
  if (nonEmpty.length === 0) return { type: 'text', config: {} }

  // Check boolean / checkbox
  const allBool = nonEmpty.every((v) => {
    if (typeof v === 'boolean') return true
    const s = String(v).trim().toLowerCase()
    return ['true', 'false', '是', '否', 'yes', 'no', '✓'].includes(s)
  })
  if (allBool) return { type: 'checkbox', config: {} }

  // Check number (including currency symbols / commas)
  let hasCurrency = false
  let hasPercent = false
  const allNum = nonEmpty.every((v) => {
    if (typeof v === 'number' && Number.isFinite(v)) return true
    const s = String(v).trim()
    if (s.startsWith('¥') || s.startsWith('$') || s.startsWith('￥')) {
      hasCurrency = true
    }
    if (s.endsWith('%')) {
      hasPercent = true
    }
    const cleaned = s.replace(/[¥￥$,%\s]/g, '')
    return cleaned !== '' && !Number.isNaN(Number(cleaned))
  })
  if (allNum) {
    return {
      type: 'number',
      config: {
        format: hasPercent ? 'percent' : hasCurrency ? 'currency' : 'number',
        precision: hasCurrency ? 2 : 0,
        currency: '¥',
      },
    }
  }

  // Check date
  const allDate = nonEmpty.every((v) => {
    if (v instanceof Date) return true
    return DATE_RE.test(String(v).trim())
  })
  if (allDate) return { type: 'date', config: { include_time: false } }

  // Check URL
  const allUrl = nonEmpty.every((v) => URL_RE.test(String(v).trim()))
  if (allUrl) return { type: 'url', config: {} }

  // Check select (low cardinality categorical strings)
  const uniqueStrings = Array.from(
    new Set(nonEmpty.map((v) => String(v).trim())),
  )
  if (
    nonEmpty.length >= 3 &&
    uniqueStrings.length >= 2 &&
    uniqueStrings.length <= Math.min(8, Math.ceil(nonEmpty.length * 0.6)) &&
    uniqueStrings.every((s) => s.length <= 20)
  ) {
    const options: SelectOptionItem[] = uniqueStrings.map((label, idx) => ({
      id: `opt_${idx + 1}`,
      label,
      color: OPTION_COLORS[idx % OPTION_COLORS.length],
    }))
    return { type: 'select', config: { options } }
  }

  return { type: 'text', config: {} }
}

export async function parseSpreadsheetFile(
  file: File,
): Promise<ParsedImportData> {
  const [XLSX, buf] = await Promise.all([loadXlsx(), file.arrayBuffer()])
  const wb = XLSX.read(buf, { type: 'array', cellDates: true })
  const sheetName = wb.SheetNames[0]
  if (!sheetName) {
    throw new Error('文件中未找到工作表')
  }
  const sheet = wb.Sheets[sheetName]
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
  })

  if (matrix.length === 0) {
    throw new Error('工作表为空')
  }

  const headerRow = (matrix[0] ?? []).map((cell, idx) => {
    const s = String(cell ?? '').trim()
    return s || `列${idx + 1}`
  })

  // Deduplicate headers
  const seen = new Map<string, number>()
  const headers = headerRow.map((h) => {
    const count = seen.get(h) ?? 0
    seen.set(h, count + 1)
    return count === 0 ? h : `${h}_${count + 1}`
  })

  const rawRows: Array<Record<string, unknown>> = []
  for (let r = 1; r < matrix.length; r++) {
    const rowArr = matrix[r] ?? []
    const hasAny = rowArr.some(
      (c) => c !== null && c !== undefined && String(c).trim() !== '',
    )
    if (!hasAny) continue
    const obj: Record<string, unknown> = {}
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = rowArr[c] ?? ''
    }
    rawRows.push(obj)
  }

  const columns: ParsedImportColumn[] = headers.map((name) => {
    const vals = rawRows.map((r) => r[name])
    const detected = detectColumnType(vals)
    return {
      name,
      detectedType: detected.type,
      config: detected.config,
    }
  })

  const baseName = file.name.replace(/\.(xlsx|xls|csv)$/i, '')
  return {
    suggestedTableName: baseName || sheetName || '导入数据表',
    columns,
    rawRows,
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...slice)
  }
  return btoa(binary)
}

async function buildXlsxBytes(
  tableName: string,
  fields: Field[],
  records: TableRecord[],
): Promise<{ bytes: Uint8Array; filename: string; mime: string }> {
  const XLSX = await loadXlsx()
  const headers = fields.map((f) => f.name)
  const aoa: Array<Array<string | number | boolean>> = [headers]

  const colWidths = headers.map((h) => Math.max(12, h.length * 2 + 4))

  for (const rec of records) {
    const row: Array<string | number | boolean> = fields.map((f, idx) => {
      let cellOut: string | number | boolean = ''
      if (f.type === 'formula') {
        const comp = rec.computed[f.id]
        if (comp && comp.ok && comp.value !== null && comp.value !== undefined) {
          cellOut = comp.value
        } else if (comp && !comp.ok) {
          cellOut = `#ERR: ${comp.error.message}`
        }
      } else if (f.type === 'number') {
        const v = rec.cells[f.id]
        cellOut = typeof v === 'number' ? v : ''
      } else if (f.type === 'checkbox') {
        cellOut = Boolean(rec.cells[f.id])
      } else {
        cellOut = getDisplayText(f, rec)
      }

      const len = String(cellOut).length
      const approx = /[\u4e00-\u9fa5]/.test(String(cellOut)) ? len * 2 : len
      if (approx + 3 > colWidths[idx]) {
        colWidths[idx] = Math.min(48, approx + 3)
      }
      return cellOut
    })
    aoa.push(row)
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = colWidths.map((wch) => ({ wch }))

  const wb = XLSX.utils.book_new()
  const safeSheetName = (tableName || 'Sheet1')
    .replace(/[\\/?*[\]:]/g, '_')
    .slice(0, 31)
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName || 'Sheet1')

  const xlsxBytes = XLSX.write(wb, {
    bookType: 'xlsx',
    type: 'array',
  }) as ArrayBuffer

  const bytes = new Uint8Array(xlsxBytes)
  const filename = `${tableName.replace(/[\\/:*?"<>|\s]+/g, '_') || 'tables'}-${new Date().toISOString().slice(0, 10)}.xlsx`
  const mime =
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  return { bytes, filename, mime }
}

function triggerLocalDownload(
  bytes: Uint8Array,
  filename: string,
  mime: string,
): void {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/**
 * Direct client-side `.xlsx` download via SheetJS (used on unauthenticated
 * public share pages when `allow_export` is enabled).
 */
export async function exportTableToXlsxDirect(
  tableName: string,
  fields: Field[],
  records: TableRecord[],
): Promise<void> {
  const { bytes, filename, mime } = await buildXlsxBytes(
    tableName,
    fields,
    records,
  )
  triggerLocalDownload(bytes, filename, mime)
}

/**
 * Generate a real `.xlsx` workbook via SheetJS with evaluated formula values
 * and auto-calculated column widths, upload to `POST /api/exports` for a 60s
 * short-link relay, and trigger host `download()` (or standalone fallback).
 */
export async function exportTableToXlsx(
  tableName: string,
  fields: Field[],
  records: TableRecord[],
): Promise<void> {
  const { bytes, filename, mime } = await buildXlsxBytes(
    tableName,
    fields,
    records,
  )

  try {
    const relay = await uploadExportApi({
      filename,
      content_base64: uint8ToBase64(bytes),
      mime,
    })
    await downloadDooTaskFile(relay.download_path, filename)
  } catch {
    // Fallback to local Blob download if backend relay unavailable in standalone dev
    triggerLocalDownload(bytes, filename, mime)
  }
}
