import {
  buildRowContextByFieldName,
  evalFormula,
  isFormulaEngineReady,
} from '@/lib/formula-engine'
import type {
  CellValue,
  Field,
  FieldConfig,
  FieldType,
  FilterCondition,
  FormatRule,
  FormatRuleStyle,
  ImageRef,
  MemberRef,
  OptionColor,
  SelectOptionItem,
  SortRule,
  SummaryAggType,
  TableRecord,
  TaskRef,
} from '@/lib/types'

export const FORMAT_RULE_STYLES: FormatRuleStyle[] = [
  'amber',
  'red',
  'green',
  'blue',
  'purple',
]

export function getFormatRulePalette(style: FormatRuleStyle): {
  bg: string
  dot: string
  text: string
} {
  switch (style) {
    case 'amber':
      return {
        bg: 'var(--cf-amber-bg)',
        dot: 'var(--warning)',
        text: 'var(--warning-text)',
      }
    case 'red':
      return {
        bg: 'var(--cf-red-bg)',
        dot: 'var(--danger)',
        text: 'var(--danger-text)',
      }
    case 'green':
      return {
        bg: 'var(--cf-green-bg)',
        dot: 'var(--brand)',
        text: 'var(--primary-text)',
      }
    case 'blue':
      return {
        bg: 'var(--cf-blue-bg)',
        dot: 'var(--info)',
        text: 'var(--info-text)',
      }
    case 'purple':
      return {
        bg: 'var(--cf-purple-bg)',
        dot: 'var(--tag-purple-text)',
        text: 'var(--tag-purple-text)',
      }
  }
}

export function normalizeImageRefs(raw: unknown): ImageRef[] {
  if (!raw) return []
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return trimmed ? [{ url: trimmed }] : []
  }
  if (!Array.isArray(raw)) return []
  const out: ImageRef[] = []
  for (const item of raw) {
    if (typeof item === 'string') {
      const s = item.trim()
      if (s) out.push({ url: s })
    } else if (item && typeof item === 'object') {
      const obj = item as { url?: unknown; path?: unknown; name?: unknown }
      const url = typeof obj.url === 'string' ? obj.url.trim() : ''
      if (url) {
        out.push({
          url,
          path: typeof obj.path === 'string' ? obj.path : undefined,
          name: typeof obj.name === 'string' ? obj.name : undefined,
        })
      }
    }
  }
  return out
}

export interface EvaluatedRowFormatting {
  rowStyle: FormatRuleStyle | null
  cellStyles: Record<string, FormatRuleStyle>
}

export function evaluateFormatRulesForRecord(
  record: TableRecord,
  fields: Field[],
  rules: FormatRule[],
): EvaluatedRowFormatting {
  const result: EvaluatedRowFormatting = { rowStyle: null, cellStyles: {} }
  const enabled = rules.filter((r) => r.enabled && r.expression.trim() !== '')
  if (enabled.length === 0 || !isFormulaEngineReady()) return result

  const rowCtx = buildRowContextByFieldName(fields, record.cells)
  for (const f of fields) {
    if (f.type === 'formula') {
      const comp = record.computed[f.id]
      if (comp && comp.ok) {
        rowCtx[f.name] = comp.value
      }
    }
  }

  for (const rule of enabled) {
    const res = evalFormula(rule.expression, rowCtx)
    const matched =
      res.ok &&
      res.value !== null &&
      res.value !== undefined &&
      res.value !== false &&
      res.value !== 0 &&
      res.value !== ''
    if (!matched) continue
    if (!rule.target_field_id) {
      if (!result.rowStyle) result.rowStyle = rule.style
    } else if (!result.cellStyles[rule.target_field_id]) {
      result.cellStyles[rule.target_field_id] = rule.style
    }
  }
  return result
}

/**
 * Parse TSV clipboard text from Excel / Feishu / Google Sheets, supporting
 * quoted cells containing tabs or newlines.
 */
export function parseTsvClipboard(raw: string): string[][] {
  if (!raw) return []
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"' && field === '') {
      inQuotes = true
    } else if (ch === '\t') {
      row.push(field)
      field = ''
    } else if (ch === '\r') {
      if (raw[i + 1] === '\n') i += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }

  // Strip a single trailing empty line produced by Excel/Feishu copy
  while (
    rows.length > 1 &&
    rows[rows.length - 1].length === 1 &&
    rows[rows.length - 1][0] === ''
  ) {
    rows.pop()
  }
  return rows
}

export const OPTION_COLORS: OptionColor[] = [
  'green',
  'blue',
  'amber',
  'red',
  'purple',
  'cyan',
  'gray',
]

export function getOptionColorStyle(color?: OptionColor): {
  bg: string
  text: string
  dot: string
} {
  switch (color) {
    case 'green':
      return {
        bg: 'var(--primary-soft)',
        text: 'var(--primary-text)',
        dot: 'var(--brand)',
      }
    case 'blue':
      return {
        bg: 'var(--info-soft)',
        text: 'var(--info-text)',
        dot: 'var(--info)',
      }
    case 'amber':
      return {
        bg: 'var(--warning-soft)',
        text: 'var(--warning-text)',
        dot: 'var(--warning)',
      }
    case 'red':
      return {
        bg: 'var(--danger-soft)',
        text: 'var(--danger-text)',
        dot: 'var(--danger)',
      }
    case 'purple':
      return {
        bg: 'var(--tag-purple-bg)',
        text: 'var(--tag-purple-text)',
        dot: 'var(--tag-purple-text)',
      }
    case 'cyan':
      return {
        bg: 'var(--tag-cyan-bg)',
        text: 'var(--tag-cyan-text)',
        dot: 'var(--tag-cyan-text)',
      }
    default:
      return {
        bg: 'var(--tag-gray-bg)',
        text: 'var(--tag-gray-text)',
        dot: 'var(--text-3)',
      }
  }
}

export function resolveSelectOption(
  field: Field,
  rawVal: unknown,
): SelectOptionItem | null {
  if (!rawVal) return null
  const str = String(rawVal)
  return (
    field.config.options?.find((o) => o.id === str || o.label === str) ?? null
  )
}

export function formatNumberValue(
  val: number,
  config?: Field['config'],
): string {
  if (!Number.isFinite(val)) return '—'
  const precision =
    typeof config?.precision === 'number'
      ? Math.max(0, Math.min(4, config.precision))
      : undefined
  const fmt = config?.format ?? 'number'

  if (fmt === 'percent') {
    const pct = val * 100
    return `${pct.toLocaleString(undefined, {
      minimumFractionDigits: precision ?? 0,
      maximumFractionDigits: precision ?? 2,
    })}%`
  }

  const formatted = val.toLocaleString(undefined, {
    minimumFractionDigits: precision ?? (fmt === 'currency' ? 2 : 0),
    maximumFractionDigits: precision ?? 2,
  })

  if (fmt === 'currency') {
    const symbol = config?.currency || '¥'
    return `${symbol}${formatted}`
  }

  return formatted
}

export function getDisplayText(field: Field, record: TableRecord): string {
  if (field.type === 'formula') {
    const comp = record.computed[field.id]
    if (!comp) return ''
    if (!comp.ok) return `#ERR`
    if (comp.value === null || comp.value === undefined) return ''
    if (typeof comp.value === 'number') {
      return formatNumberValue(comp.value, field.config)
    }
    if (typeof comp.value === 'boolean') return comp.value ? 'TRUE' : 'FALSE'
    return String(comp.value)
  }

  const val = record.cells[field.id]
  if (val === null || val === undefined || val === '') return ''

  switch (field.type) {
    case 'number':
      return typeof val === 'number'
        ? formatNumberValue(val, field.config)
        : String(val)
    case 'checkbox':
      return val ? '✓' : ''
    case 'select': {
      const opt = resolveSelectOption(field, val)
      return opt ? opt.label : String(val)
    }
    case 'multi_select': {
      const arr = Array.isArray(rawArray(val)) ? (val as string[]) : []
      return arr
        .map((v) => resolveSelectOption(field, v)?.label ?? v)
        .join(', ')
    }
    case 'member': {
      const members = Array.isArray(val) ? (val as MemberRef[]) : []
      return members.map((m) => m.nickname).join(', ')
    }
    case 'task': {
      const task = val as TaskRef | null
      return task ? `#${task.id} ${task.name}` : ''
    }
    case 'image': {
      const imgs = normalizeImageRefs(val)
      return imgs.map((i) => i.name || i.url).join(', ')
    }
    default:
      return String(val)
  }
}

function rawArray(v: CellValue): unknown[] | null {
  return Array.isArray(v) ? v : null
}

export function getRawComparableValue(
  field: Field,
  record: TableRecord,
): string | number | boolean | null {
  if (field.type === 'formula') {
    const comp = record.computed[field.id]
    if (!comp || !comp.ok) return null
    return comp.value ?? null
  }
  const val = record.cells[field.id]
  if (val === undefined || val === null || val === '') return null
  if (field.type === 'number') {
    const num = Number(val)
    return Number.isFinite(num) ? num : null
  }
  if (field.type === 'checkbox') return Boolean(val)
  if (field.type === 'select') {
    return resolveSelectOption(field, val)?.label ?? String(val)
  }
  if (field.type === 'multi_select') {
    const arr = Array.isArray(val) ? (val as string[]) : []
    return arr.map((v) => resolveSelectOption(field, v)?.label ?? v).join(', ')
  }
  if (field.type === 'member') {
    const arr = Array.isArray(val) ? (val as MemberRef[]) : []
    return arr.map((m) => m.nickname).join(', ')
  }
  if (field.type === 'task') {
    const t = val as TaskRef | null
    return t ? t.name : null
  }
  if (field.type === 'image') {
    const imgs = normalizeImageRefs(val)
    return imgs.length > 0 ? imgs.map((i) => i.url).join(', ') : null
  }
  return String(val)
}

export function isCellEmpty(field: Field, record: TableRecord): boolean {
  const val = getRawComparableValue(field, record)
  if (val === null || val === undefined || val === '') return true
  if (field.type === 'checkbox') return false
  return false
}

export function matchesFilter(
  record: TableRecord,
  filter: FilterCondition,
  fieldMap: Map<string, Field>,
): boolean {
  const field = fieldMap.get(filter.field_id)
  if (!field) return true
  const raw = getRawComparableValue(field, record)
  const str = raw === null || raw === undefined ? '' : String(raw).toLowerCase()
  const target = filter.value.trim().toLowerCase()

  switch (filter.operator) {
    case 'is_empty':
      return raw === null || str === ''
    case 'is_not_empty':
      return raw !== null && str !== ''
    case 'contains':
      return str.includes(target)
    case 'not_contains':
      return !str.includes(target)
    case 'eq':
      if (typeof raw === 'number' && target !== '') {
        return raw === Number(target)
      }
      return str === target
    case 'neq':
      if (typeof raw === 'number' && target !== '') {
        return raw !== Number(target)
      }
      return str !== target
    case 'gt':
      return typeof raw === 'number'
        ? raw > Number(target)
        : str > target
    case 'gte':
      return typeof raw === 'number'
        ? raw >= Number(target)
        : str >= target
    case 'lt':
      return typeof raw === 'number'
        ? raw < Number(target)
        : str < target
    case 'lte':
      return typeof raw === 'number'
        ? raw <= Number(target)
        : str <= target
    default:
      return true
  }
}

export function filterAndSortRecords(
  records: TableRecord[],
  fields: Field[],
  keyword: string,
  filters: FilterCondition[],
  sorts: SortRule[],
): TableRecord[] {
  const fieldMap = new Map(fields.map((f) => [f.id, f]))
  const q = keyword.trim().toLowerCase()

  const filtered = records.filter((rec) => {
    if (q) {
      const hit = fields.some((f) =>
        getDisplayText(f, rec).toLowerCase().includes(q),
      )
      if (!hit) return false
    }
    for (const flt of filters) {
      if (!matchesFilter(rec, flt, fieldMap)) return false
    }
    return true
  })

  if (sorts.length === 0) return filtered

  return [...filtered].sort((a, b) => {
    for (const rule of sorts) {
      const field = fieldMap.get(rule.field_id)
      if (!field) continue
      const va = getRawComparableValue(field, a)
      const vb = getRawComparableValue(field, b)
      if (va === vb) continue
      if (va === null) return 1
      if (vb === null) return -1
      let cmp = 0
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb
      } else if (typeof va === 'boolean' && typeof vb === 'boolean') {
        cmp = Number(va) - Number(vb)
      } else {
        cmp = String(va).localeCompare(String(vb), 'zh-CN', { numeric: true })
      }
      if (cmp !== 0) return rule.direction === 'asc' ? cmp : -cmp
    }
    return a.sort_order - b.sort_order
  })
}

export function computeSummaryValue(
  field: Field,
  records: TableRecord[],
  agg: SummaryAggType,
): string {
  if (agg === 'none') return ''
  if (agg === 'count') {
    const filled = records.filter((r) => !isCellEmpty(field, r)).length
    return String(filled)
  }
  if (agg === 'empty') {
    const empty = records.filter((r) => isCellEmpty(field, r)).length
    return String(empty)
  }
  const nums: number[] = []
  for (const rec of records) {
    const v = getRawComparableValue(field, rec)
    if (typeof v === 'number' && Number.isFinite(v)) {
      nums.push(v)
    }
  }
  if (nums.length === 0) return '—'
  const total = nums.reduce((acc, n) => acc + n, 0)
  const val = agg === 'avg' ? total / nums.length : total
  return formatNumberValue(val, field.config)
}

export function getPrimaryField(fields: Field[]): Field | undefined {
  return fields.find((f) => f.is_primary) ?? fields[0]
}

export function buildTaskPayloadFromRecord(
  tableName: string,
  fields: Field[],
  record: TableRecord,
): { name: string; content: string } {
  const primary = getPrimaryField(fields)
  const primaryText = primary ? getDisplayText(primary, record) : ''
  const name = primaryText
    ? `[${tableName}] ${primaryText}`
    : `[${tableName}] 记录 #${record.id.slice(-6)}`

  const lines = fields
    .map((f) => {
      const txt = getDisplayText(f, record)
      return txt ? `${f.name}：${txt}` : null
    })
    .filter(Boolean)

  return {
    name,
    content: lines.join('\n'),
  }
}

export function buildTableShareSummary(
  tableName: string,
  fields: Field[],
  records: TableRecord[],
): string {
  const lines: string[] = [
    `📊 【${tableName}】数据汇总`,
    `记录总数：${records.length} 条`,
  ]

  // Summarize numeric & formula columns
  const numericFields = fields.filter(
    (f) =>
      f.type === 'number' ||
      (f.type === 'formula' && f.config.format !== 'text'),
  )
  for (const nf of numericFields.slice(0, 4)) {
    const sum = computeSummaryValue(nf, records, 'sum')
    if (sum && sum !== '—') {
      lines.push(`• ${nf.name} 合计：${sum}`)
    }
  }

  // Status distribution for first select field
  const selectField = fields.find((f) => f.type === 'select')
  if (selectField && records.length > 0) {
    const counts = new Map<string, number>()
    for (const r of records) {
      const label = getDisplayText(selectField, r) || '未分类'
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    const dist = Array.from(counts.entries())
      .map(([k, v]) => `${k}(${v})`)
      .join(' / ')
    lines.push(`• ${selectField.name} 分布：${dist}`)
  }

  return lines.join('\n')
}

export function coerceImportedCell(
  raw: unknown,
  type: FieldType,
  config?: FieldConfig,
): CellValue {
  if (raw === null || raw === undefined || raw === '') {
    if (type === 'checkbox') return false
    if (type === 'number') return null
    if (type === 'multi_select') return []
    return ''
  }

  switch (type) {
    case 'number': {
      if (typeof raw === 'number') return raw
      const s = String(raw).trim()
      const isPct = s.endsWith('%')
      const num = Number(s.replace(/[¥￥$,%\s]/g, ''))
      if (!Number.isFinite(num)) return null
      return isPct && config?.format === 'percent' ? num / 100 : num
    }
    case 'checkbox': {
      if (typeof raw === 'boolean') return raw
      const s = String(raw).trim().toLowerCase()
      return ['true', '是', 'yes', '1', '✓'].includes(s)
    }
    case 'date': {
      if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
        return raw.toISOString().slice(0, 10)
      }
      return String(raw).trim().replace(/\//g, '-').slice(0, 10)
    }
    case 'select': {
      const s = String(raw).trim()
      const opt = config?.options?.find((o) => o.label === s || o.id === s)
      return opt ? opt.id : s
    }
    case 'multi_select': {
      return String(raw)
        .split(/[,，、;；]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((token) => {
          const opt = config?.options?.find(
            (o) =>
              o.label === token ||
              o.id === token ||
              o.label.toLowerCase() === token.toLowerCase(),
          )
          return opt ? opt.id : token
        })
    }
    case 'image': {
      const urls = String(raw)
        .split(/[\n,，]+/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//i.test(s) || s.startsWith('/'))
      return urls.map((url) => ({ url }))
    }
    default:
      return String(raw).trim()
  }
}
