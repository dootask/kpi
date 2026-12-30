import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpDown,
  Bell,
  BellOff,
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  Share2,
  ShieldAlert,
  Trash2,
  Volume2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ActionBtn,
  CopyBtn,
  DownloadIconLabel,
  FileDropZone,
  SegmentedTabs,
  ToolBlock,
} from '@/tools/tool-ui'
import { downloadBlob, downloadTextFile, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { formatClock, useTimer } from '@/lib/timer-store'
import type { ToolRuntimeContext } from '@/lib/types'

// ============================================================
// 23. CSV ↔ JSON & 表格去重 / 转置 / 列提取
// ============================================================
function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || ''
  const tabs = (firstLine.match(/\t/g) || []).length
  const commas = (firstLine.match(/,/g) || []).length
  const semis = (firstLine.match(/;/g) || []).length
  if (tabs >= commas && tabs >= semis && tabs > 0) return '\t'
  if (semis > commas && semis > 0) return ';'
  return ','
}

function parseDelimited(raw: string, delimiter: string): Array<Array<string>> {
  const rows: Array<Array<string>> = []
  let row: Array<string> = []
  let cell = ''
  let inQuotes = false
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
    } else if (ch === '"' && cell.length === 0) {
      inQuotes = true
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += ch
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

function toCsvCell(val: string): string {
  if (/[",\n\r]/.test(val)) return `"${val.replace(/"/g, '""')}"`
  return val
}

function rowsToCsv(rows: Array<Array<string>>): string {
  return rows.map((r) => r.map((c) => toCsvCell(c)).join(',')).join('\r\n')
}

function rowsToMarkdownTable(rows: Array<Array<string>>): string {
  if (rows.length === 0) return ''
  const cols = Math.max(...rows.map((r) => r.length))
  const padRow = (r: Array<string>) =>
    Array.from({ length: cols }, (_, i) => (r[i] ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' '))
  const head = `| ${padRow(rows[0]).join(' | ')} |`
  const sep = `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`
  const body = rows.slice(1).map((r) => `| ${padRow(r).join(' | ')} |`)
  return [head, sep, ...body].join('\n')
}

export function CsvTableTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [rawInput, setRawInput] = useState(
    '姓名,部门,邮箱,城市\n林晓明,研发部,xiaoming@example.com,上海\n周敏,财务部,zhoumin@example.com,北京\n林晓明,研发部,xiaoming@example.com,上海\n陈浩,运营部,chenhao@example.com,深圳',
  )
  const [delimiterMode, setDelimiterMode] = useState<'auto' | ',' | '\t' | ';'>('auto')
  const [dedupeCol, setDedupeCol] = useState<string>('none')
  const [transpose, setTranspose] = useState(false)
  const [selectedCols, setSelectedCols] = useState<Array<number> | null>(null)
  const [exportTab, setExportTab] = useState<'table' | 'json' | 'markdown' | 'csv'>('table')

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.input === 'string') {
      setRawInput(p.input)
      setSelectedCols(null)
    }
  }, [ctx.appliedPreset])

  const parsed = useMemo(() => {
    const delim = delimiterMode === 'auto' ? detectDelimiter(rawInput) : delimiterMode
    const rows = parseDelimited(rawInput, delim)
    if (rows.length === 0) return { headers: [] as Array<string>, body: [] as Array<Array<string>>, delim }
    const colCount = Math.max(...rows.map((r) => r.length))
    const norm = rows.map((r) => Array.from({ length: colCount }, (_, i) => r[i] ?? ''))
    return { headers: norm[0], body: norm.slice(1), delim }
  }, [rawInput, delimiterMode])

  const activeColIndices = useMemo(() => {
    if (selectedCols === null) return parsed.headers.map((_, i) => i)
    const valid = selectedCols.filter((i) => i >= 0 && i < parsed.headers.length)
    return valid.length > 0 ? valid : parsed.headers.map((_, i) => i)
  }, [selectedCols, parsed.headers])

  const processed = useMemo(() => {
    if (parsed.headers.length === 0) {
      return { matrix: [] as Array<Array<string>>, removedDupes: 0 }
    }
    let body = parsed.body
    let removedDupes = 0
    if (dedupeCol !== 'none') {
      const seen = new Set<string>()
      const next: Array<Array<string>> = []
      const colIdx = dedupeCol === 'row' ? -1 : Number(dedupeCol)
      for (const r of body) {
        const key = colIdx < 0 ? r.join('\u0001') : (r[colIdx] ?? '')
        if (seen.has(key)) {
          removedDupes++
        } else {
          seen.add(key)
          next.push(r)
        }
      }
      body = next
    }

    const picked = [
      activeColIndices.map((i) => parsed.headers[i]),
      ...body.map((r) => activeColIndices.map((i) => r[i] ?? '')),
    ]

    if (!transpose) return { matrix: picked, removedDupes }
    const rows = picked.length
    const cols = picked[0]?.length ?? 0
    const trans: Array<Array<string>> = Array.from({ length: cols }, (_, c) =>
      Array.from({ length: rows }, (_, r) => picked[r][c] ?? ''),
    )
    return { matrix: trans, removedDupes }
  }, [parsed, dedupeCol, activeColIndices, transpose])

  const jsonOutput = useMemo(() => {
    if (processed.matrix.length <= 1) return '[]'
    const [head, ...rows] = processed.matrix
    const objs = rows.map((r) => {
      const o: Record<string, string> = {}
      head.forEach((h, i) => {
        o[h || `col_${i + 1}`] = r[i] ?? ''
      })
      return o
    })
    return JSON.stringify(objs, null, 2)
  }, [processed.matrix])

  const mdOutput = useMemo(() => rowsToMarkdownTable(processed.matrix), [processed.matrix])
  const csvOutput = useMemo(() => rowsToCsv(processed.matrix), [processed.matrix])

  const activeExportText =
    exportTab === 'json' ? jsonOutput : exportTab === 'markdown' ? mdOutput : csvOutput

  useEffect(() => {
    ctx.registerSnippetExtractor(() => ({
      title: t('表格转换结果', 'Processed Table Data'),
      content: activeExportText,
      language: exportTab === 'json' ? 'json' : exportTab === 'markdown' ? 'markdown' : 'plaintext',
    }))
    return () => ctx.registerSnippetExtractor(null)
  }, [ctx, activeExportText, exportTab, t])

  const toggleColumn = (idx: number) => {
    const current = new Set(activeColIndices)
    if (current.has(idx)) {
      if (current.size <= 1) return
      current.delete(idx)
    } else {
      current.add(idx)
    }
    setSelectedCols(Array.from(current).sort((a, b) => a - b))
  }

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('粘贴 Excel / CSV 数据或上传文件', 'Paste Excel / CSV or Upload File')}
        extra={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36">
              <AppSelect
                value={delimiterMode}
                onValueChange={(v) => setDelimiterMode(v as 'auto' | ',' | '\t' | ';')}
                options={[
                  { value: 'auto', label: t('分隔符：自动识别', 'Delimiter: Auto') },
                  { value: ',', label: t('逗号 (,)', 'Comma (,)') },
                  { value: '\t', label: t('制表符 (Excel TSV)', 'Tab (Excel)') },
                  { value: ';', label: t('分号 (;)', 'Semicolon (;)') },
                ]}
              />
            </div>
            <ActionBtn
              onClick={() => {
                try {
                  const arr = JSON.parse(rawInput)
                  if (!Array.isArray(arr) || arr.length === 0) throw new Error()
                  const keys = Array.from(
                    new Set(arr.flatMap((o) => (o && typeof o === 'object' ? Object.keys(o) : []))),
                  )
                  const rows = [
                    keys,
                    ...arr.map((o) =>
                      keys.map((k) => {
                        const v = (o as Record<string, unknown>)[k]
                        return v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
                      }),
                    ),
                  ]
                  setRawInput(rowsToCsv(rows))
                  setSelectedCols(null)
                  void showToast('success', t('已将 JSON 数组转为 CSV 表格', 'Converted JSON array to CSV'))
                } catch {
                  void showToast('warning', t('请输入有效的 JSON 对象数组再转 CSV', 'Input must be a valid JSON array of objects'))
                }
              }}
            >
              <span>{t('JSON → CSV', 'JSON → CSV')}</span>
            </ActionBtn>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-9">
            <textarea
              rows={6}
              value={rawInput}
              onChange={(e) => {
                setRawInput(e.target.value)
                setSelectedCols(null)
              }}
              placeholder={t('直接从 Excel 复制粘贴，或输入 CSV / JSON 数组...', 'Paste directly from Excel, or enter CSV / JSON array...')}
              className="tb-textarea font-mono text-xs leading-relaxed"
            />
          </div>
          <div className="lg:col-span-3">
            <FileDropZone
              accept=".csv,.tsv,.txt,.json"
              label={t('导入 .csv / .tsv', 'Upload .csv / .tsv')}
              hint={t('支持 UTF-8 / Excel CSV', 'UTF-8 & Excel CSV')}
              onFiles={async (files) => {
                const f = files[0]
                if (!f) return
                const txt = await f.text()
                setRawInput(txt)
                setSelectedCols(null)
              }}
            />
          </div>
        </div>
      </ToolBlock>

      <ToolBlock
        title={t('清洗与列操作', 'Transform & Column Pick')}
        extra={
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-[var(--fill)] px-2.5 py-0.5 tabular-nums text-[var(--text-2)]">
              {Math.max(0, processed.matrix.length - 1)} {t('行', 'rows')} × {processed.matrix[0]?.length ?? 0} {t('列', 'cols')}
            </span>
            {processed.removedDupes > 0 && (
              <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 font-medium tabular-nums text-[var(--primary-text)]">
                {t(`已去重 ${processed.removedDupes} 行`, `Removed ${processed.removedDupes} dupes`)}
              </span>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-48">
            <AppSelect
              value={dedupeCol}
              onValueChange={setDedupeCol}
              options={[
                { value: 'none', label: t('去重：不启用', 'Dedupe: Off') },
                { value: 'row', label: t('按整行完全去重', 'Dedupe: Entire Row') },
                ...parsed.headers.map((h, i) => ({
                  value: String(i),
                  label: `${t('按列去重', 'Dedupe by')}: ${h || `#${i + 1}`}`,
                })),
              ]}
            />
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 py-1.5 text-xs text-[var(--text-2)] select-none">
            <input
              type="checkbox"
              checked={transpose}
              onChange={(e) => setTranspose(e.target.checked)}
              className="accent-[var(--brand)]"
            />
            <ArrowUpDown className="h-3.5 w-3.5" />
            <span>{t('行列转置', 'Transpose')}</span>
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            {parsed.headers.map((h, i) => {
              const checked = activeColIndices.includes(i)
              return (
                <button
                  key={`${h}-${i}`}
                  type="button"
                  onClick={() => toggleColumn(i)}
                  className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition-colors ${
                    checked
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-3)]'
                  }`}
                >
                  <span>{h || `Col ${i + 1}`}</span>
                </button>
              )
            })}
          </div>
        </div>
      </ToolBlock>

      <ToolBlock
        title={t('预览与导出', 'Preview & Export')}
        extra={
          <div className="flex flex-wrap items-center gap-1.5">
            <SegmentedTabs
              value={exportTab}
              onChange={setExportTab}
              options={[
                { value: 'table', label: t('表格', 'Table') },
                { value: 'json', label: 'JSON' },
                { value: 'markdown', label: 'Markdown' },
                { value: 'csv', label: 'CSV' },
              ]}
            />
            <CopyBtn text={activeExportText} />
            <ActionBtn
              variant="primary"
              disabled={processed.matrix.length === 0}
              onClick={() => {
                // UTF-8 BOM so Excel opens Chinese characters cleanly
                const blob = new Blob(['\uFEFF' + csvOutput], {
                  type: 'text/csv;charset=utf-8',
                })
                downloadBlob(blob, 'table-export.csv')
                void showToast('success', t('已导出带 UTF-8 BOM 的 CSV（Excel 兼容）', 'Exported UTF-8 BOM CSV'))
              }}
            >
              <DownloadIconLabel label={t('导出 BOM CSV', 'Export CSV')} />
            </ActionBtn>
            <ActionBtn
              disabled={!activeExportText}
              onClick={() =>
                ctx.openCreateSnippet({
                  title: t('表格导出数据', 'Table Export'),
                  content: activeExportText,
                  language: exportTab === 'json' ? 'json' : exportTab === 'markdown' ? 'markdown' : 'plaintext',
                })
              }
            >
              <Share2 className="h-3.5 w-3.5" />
            </ActionBtn>
          </div>
        }
      >
        {exportTab === 'table' ? (
          processed.matrix.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('暂无可预览数据', 'No data to preview')}
            </div>
          ) : (
            <div className="max-h-96 overflow-auto rounded-xl bg-[var(--block-2)]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[var(--block-2)] text-[var(--text-2)]">
                  <tr className="border-b border-[var(--separator)]">
                    {processed.matrix[0].map((h, i) => (
                      <th
                        key={i}
                        className={`py-2.5 font-semibold whitespace-nowrap ${
                          i === 0 ? 'pl-4 pr-3' : i === processed.matrix[0].length - 1 ? 'pl-3 pr-4' : 'px-3'
                        }`}
                      >
                        {h || `#${i + 1}`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {processed.matrix.slice(1).map((row, ri) => (
                    <tr key={ri} className="tb-hover-block">
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className={`py-2 text-[var(--text)] whitespace-nowrap ${
                            ci === 0 ? 'pl-4 pr-3' : ci === row.length - 1 ? 'pl-3 pr-4' : 'px-3'
                          }`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <textarea
            readOnly
            rows={12}
            value={activeExportText}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        )}
      </ToolBlock>
    </div>
  )
}

// ============================================================
// 24. 中文金额大写转换 & 财务数字格式化
// ============================================================
const CN_DIGITS = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖']
const CN_RADICES = ['', '拾', '佰', '仟']
const CN_BIG_UNITS = ['', '万', '亿', '万亿']

export function numberToRmbUppercase(raw: string): {
  upper: string
  formatted: string
  error: string
} {
  const cleaned = raw.trim().replace(/[¥￥,\s_]/g, '')
  if (!cleaned) return { upper: '', formatted: '', error: '' }
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { upper: '', formatted: '', error: '请输入合法的数字金额（如 12345.67）' }
  }
  const negative = cleaned.startsWith('-')
  const absStr = negative ? cleaned.slice(1) : cleaned
  const [intRaw, decRaw = ''] = absStr.split('.')
  const intTrimmed = intRaw.replace(/^0+/, '') || '0'
  if (intTrimmed.length > 16) {
    return { upper: '', formatted: '', error: '金额整数部分不能超过 16 位' }
  }

  // Round to 2 decimal places accurately using string/BigInt arithmetic
  const paddedDec = (decRaw + '000').slice(0, 3)
  let totalFen = BigInt(intTrimmed) * 100n + BigInt(paddedDec.slice(0, 2))
  if (Number(paddedDec[2]) >= 5) totalFen += 1n

  const intPartVal = totalFen / 100n
  const fenPart = Number(totalFen % 100n)
  const jiao = Math.floor(fenPart / 10)
  const fen = fenPart % 10

  const intStr = intPartVal.toString()
  const groupedInt = intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const formatted = `${negative && totalFen > 0n ? '-' : ''}¥${groupedInt}.${String(fenPart).padStart(2, '0')}`

  if (totalFen === 0n) {
    return { upper: '零元整', formatted: '¥0.00', error: '' }
  }

  // Split integer into 4-digit sections from right to left
  const sections: Array<string> = []
  for (let i = intStr.length; i > 0; i -= 4) {
    sections.unshift(intStr.slice(Math.max(0, i - 4), i))
  }

  let chineseInt = ''
  let needZero = false

  sections.forEach((sec, sIdx) => {
    const unitIdx = sections.length - 1 - sIdx
    const secNum = Number(sec)
    if (secNum === 0) {
      if (chineseInt.length > 0) needZero = true
      return
    }
    if (needZero || (chineseInt.length > 0 && sec.length === 4 && sec[0] === '0')) {
      chineseInt += '零'
      needZero = false
    }
    let secStr = ''
    let zeroInSec = false
    for (let i = 0; i < sec.length; i++) {
      const d = Number(sec[i])
      const pos = sec.length - 1 - i
      if (d === 0) {
        if (secStr.length > 0) zeroInSec = true
      } else {
        if (zeroInSec) {
          secStr += '零'
          zeroInSec = false
        }
        secStr += CN_DIGITS[d] + CN_RADICES[pos]
      }
    }
    chineseInt += secStr + CN_BIG_UNITS[unitIdx]
    needZero = false
  })

  let result = negative ? '负' : ''
  if (intPartVal > 0n) {
    result += `${chineseInt}元`
  }

  if (jiao === 0 && fen === 0) {
    result += '整'
  } else if (jiao === 0 && fen > 0) {
    result += intPartVal > 0n ? `零${CN_DIGITS[fen]}分` : `${CN_DIGITS[fen]}分`
  } else if (jiao > 0 && fen === 0) {
    result += `${CN_DIGITS[jiao]}角整`
  } else {
    result += `${CN_DIGITS[jiao]}角${CN_DIGITS[fen]}分`
  }

  return { upper: result, formatted, error: '' }
}

export function RmbUppercaseTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [amount, setAmount] = useState('12345.67')
  const [batchText, setBatchText] = useState('10000\n8050.09\n100000000.5\n-320.40')

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.amount === 'string') setAmount(p.amount)
  }, [ctx.appliedPreset])

  const single = useMemo(() => numberToRmbUppercase(amount), [amount])
  const batchRows = useMemo(
    () =>
      batchText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => ({ raw: line, ...numberToRmbUppercase(line) })),
    [batchText],
  )

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('单笔金额转换（财务开票 / 合同 / 报销）', 'Single Amount Converter')}
        extra={
          <div className="flex flex-wrap gap-1.5">
            {['12345.67', '100000', '10050.08', '100000000', '0.50', '-680.25'].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setAmount(v)}
                className="h-7 shrink-0 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 font-mono text-xs text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
              >
                {v}
              </button>
            ))}
          </div>
        }
      >
        <div className="space-y-4">
          <input
            type="text"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={t('输入数字金额（支持逗号/¥前缀/负数）...', 'Enter numeric amount...')}
            className="tb-input font-mono text-base font-medium"
          />
          {single.error ? (
            <div className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
              {single.error}
            </div>
          ) : single.upper ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--primary-soft)] px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-[var(--primary-text)]">
                    {t('人民币大写', 'Chinese RMB Uppercase')}
                  </div>
                  <div className="mt-1 break-words text-lg font-semibold text-[var(--text)]">
                    {single.upper}
                  </div>
                </div>
                <CopyBtn text={single.upper} />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('财务千分位格式', 'Formatted Currency')}
                  </div>
                  <div className="mt-1 break-all font-mono text-lg font-semibold tabular-nums text-[var(--text)]">
                    {single.formatted}
                  </div>
                </div>
                <CopyBtn text={single.formatted} />
              </div>
            </div>
          ) : null}
        </div>
      </ToolBlock>

      <ToolBlock
        title={t('多行批量金额转换', 'Batch Multi-line Conversion')}
        extra={
          <CopyBtn
            text={batchRows.map((r) => `${r.formatted}\t${r.upper}`).join('\n')}
            label={t('复制全部', 'Copy All')}
          />
        }
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <textarea
            rows={6}
            value={batchText}
            onChange={(e) => setBatchText(e.target.value)}
            placeholder={t('每行输入一个数字金额...', 'One amount per line...')}
            className="tb-textarea font-mono text-xs"
          />
          <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
            {batchRows.map((row, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="font-mono tabular-nums text-[var(--text-3)]">
                    {row.error ? row.raw : row.formatted}
                  </div>
                  <div className="mt-0.5 font-medium text-[var(--text)]">
                    {row.error || row.upper}
                  </div>
                </div>
                {!row.error && <CopyBtn text={row.upper} label="" />}
              </div>
            ))}
          </div>
        </div>
      </ToolBlock>
    </div>
  )
}

// ============================================================
// 25. 手机号 / 身份证号 / 统一社会信用代码校验与批量脱敏
// ============================================================
const CN_PROVINCES: Record<string, string> = {
  '11': '北京', '12': '天津', '13': '河北', '14': '山西', '15': '内蒙古',
  '21': '辽宁', '22': '吉林', '23': '黑龙江',
  '31': '上海', '32': '江苏', '33': '浙江', '34': '安徽', '35': '福建', '36': '江西', '37': '山东',
  '41': '河南', '42': '湖北', '43': '湖南', '44': '广东', '45': '广西', '46': '海南',
  '50': '重庆', '51': '四川', '52': '贵州', '53': '云南', '54': '西藏',
  '61': '陕西', '62': '甘肃', '63': '青海', '64': '宁夏', '65': '新疆',
  '71': '台湾', '81': '香港', '82': '澳门',
}

const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const ID_CHECK_CHARS = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2']

export function validateCnIdCard(raw: string): {
  valid: boolean
  reason?: string
  province?: string
  birthday?: string
  age?: number
  gender?: string
} {
  const s = raw.trim().toUpperCase()
  if (!/^\d{17}[\dX]$/.test(s)) {
    return { valid: false, reason: '须为 18 位数字（末位可为 X）' }
  }
  const prov = CN_PROVINCES[s.slice(0, 2)]
  if (!prov) return { valid: false, reason: '前两位省级行政区代码无效' }
  const y = Number(s.slice(6, 10))
  const m = Number(s.slice(10, 12))
  const d = Number(s.slice(12, 14))
  const dt = new Date(y, m - 1, d)
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d ||
    y < 1900 ||
    dt.getTime() > Date.now()
  ) {
    return { valid: false, reason: '出生日期部分不合法' }
  }
  let sum = 0
  for (let i = 0; i < 17; i++) sum += Number(s[i]) * ID_WEIGHTS[i]
  const expected = ID_CHECK_CHARS[sum % 11]
  if (s[17] !== expected) {
    return { valid: false, reason: `GB 11643 校验位错误（应为 ${expected}）` }
  }
  const now = new Date()
  let age = now.getFullYear() - y
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--
  const gender = Number(s[16]) % 2 === 1 ? '男' : '女'
  return {
    valid: true,
    province: prov,
    birthday: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    age,
    gender,
  }
}

const USCC_CHARSET = '0123456789ABCDEFGHJKLMNPQRTUWXY'
const USCC_WEIGHTS = [1, 3, 9, 27, 19, 26, 16, 17, 20, 29, 25, 13, 8, 24, 10, 30, 28]
const USCC_DEPTS: Record<string, string> = {
  '1': '机构编制', '5': '民政', '9': '市场监督管理（企业/个体）', Y: '其他',
}

export function validateUscc(raw: string): {
  valid: boolean
  reason?: string
  dept?: string
  region?: string
} {
  const s = raw.trim().toUpperCase()
  if (s.length !== 18) return { valid: false, reason: '统一社会信用代码必须为 18 位' }
  if (!/^[0-9A-HJ-NPQRTUWXY]{18}$/.test(s)) {
    return { valid: false, reason: '包含非法字符（不含 I / O / Z / S / V）' }
  }
  let sum = 0
  for (let i = 0; i < 17; i++) {
    const idx = USCC_CHARSET.indexOf(s[i])
    if (idx < 0) return { valid: false, reason: '字符集不合法' }
    sum += idx * USCC_WEIGHTS[i]
  }
  const checkIdx = (31 - (sum % 31)) % 31
  const expected = USCC_CHARSET[checkIdx]
  if (s[17] !== expected) {
    return { valid: false, reason: `GB 32100 校验位不匹配（应为 ${expected}）` }
  }
  return {
    valid: true,
    dept: USCC_DEPTS[s[0]] || '标准登记管理部门',
    region: CN_PROVINCES[s.slice(2, 4)] || s.slice(2, 8),
  }
}

function identifyCnMobile(raw: string): { valid: boolean; carrier?: string; reason?: string } {
  const s = raw.trim()
  if (!/^1[3-9]\d{9}$/.test(s)) return { valid: false, reason: '须为 11 位中国大陆手机号' }
  const p3 = s.slice(0, 3)
  let carrier = '中国大陆运营商'
  if (/^(13[4-9]|147|15[012789]|172|178|18[23478]|195|197|198)/.test(p3)) carrier = '中国移动'
  else if (/^(13[0-2]|145|15[56]|166|167|171|175|176|18[56]|196)/.test(p3)) carrier = '中国联通'
  else if (/^(133|149|153|173|174|177|18[019]|190|191|193|199)/.test(p3)) carrier = '中国电信'
  else if (p3 === '192') carrier = '中国广电'
  return { valid: true, carrier }
}

export function maskSensitiveText(
  text: string,
  opts: { mobile: boolean; idcard: boolean; uscc: boolean; email: boolean; bank: boolean },
): { output: string; counts: Record<string, number> } {
  const counts = { mobile: 0, idcard: 0, uscc: 0, email: 0, bank: 0 }
  let out = text
  if (opts.idcard) {
    out = out.replace(/(?<!\d)([1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx])(?!\d)/g, (m) => {
      counts.idcard++
      return `${m.slice(0, 4)}**********${m.slice(-4)}`
    })
  }
  if (opts.uscc) {
    out = out.replace(/\b([159Y][1239]\d{6}[0-9A-HJ-NPQRTUWXY]{10})\b/gi, (m) => {
      counts.uscc++
      return `${m.slice(0, 4)}**********${m.slice(-4)}`
    })
  }
  if (opts.bank) {
    out = out.replace(/(?<!\d)(\d{16,19})(?!\d)/g, (m) => {
      counts.bank++
      return `${m.slice(0, 4)} **** **** ${m.slice(-4)}`
    })
  }
  if (opts.mobile) {
    out = out.replace(/(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g, (_, a: string, b: string) => {
      counts.mobile++
      return `${a}****${b}`
    })
  }
  if (opts.email) {
    out = out.replace(/([a-zA-Z0-9._%+-])([a-zA-Z0-9._%+-]*)(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, (_, first: string, _rest: string, dom: string) => {
      counts.email++
      return `${first}***${dom}`
    })
  }
  return { output: out, counts }
}

export function IdMaskValidatorTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'validate' | 'mask'>('validate')
  const [singleInput, setSingleInput] = useState('110105199003075617')
  const [maskInput, setMaskInput] = useState(
    '客户联系人：林先生\n手机号：13800138000\n身份证：110105199003075617\n企业税号：91110000802100433B\n对公邮箱：finance.ops@example.com',
  )
  const [maskOpts, setMaskOpts] = useState({
    mobile: true,
    idcard: true,
    uscc: true,
    email: true,
    bank: true,
  })

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.single === 'string') {
      setTab('validate')
      setSingleInput(p.single)
    } else if (typeof p.text === 'string') {
      setTab('mask')
      setMaskInput(p.text)
    }
  }, [ctx.appliedPreset])

  const singleResult = useMemo(() => {
    const s = singleInput.trim()
    if (!s) return null
    if (/^1[3-9]\d{9}$/.test(s)) {
      return { kind: 'mobile' as const, res: identifyCnMobile(s) }
    }
    if (/^\d{17}[\dXx]$/.test(s)) {
      return { kind: 'idcard' as const, res: validateCnIdCard(s) }
    }
    if (s.length === 18) {
      return { kind: 'uscc' as const, res: validateUscc(s) }
    }
    return {
      kind: 'unknown' as const,
      res: { valid: false, reason: t('未匹配 11 位手机号、18 位身份证号或 18 位统一社会信用代码', 'Does not match CN mobile, 18-digit ID, or 18-char USCC') },
    }
  }, [singleInput, t])

  const masked = useMemo(() => maskSensitiveText(maskInput, maskOpts), [maskInput, maskOpts])
  const totalMasked = Object.values(masked.counts).reduce((a, b) => a + b, 0)

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: 'validate', label: t('单条校验与信息解析', 'Validate & Inspect') },
            { value: 'mask', label: t('多行文本一键合规脱敏', 'Batch Privacy Masking') },
          ]}
        />
      </ToolBlock>

      {tab === 'validate' ? (
        <ToolBlock
          title={t('输入手机号 / 身份证号 / 统一社会信用代码（自动识别）', 'Enter Mobile / ID Card / USCC Tax ID')}
          extra={
            <div className="flex flex-wrap gap-1.5">
              {[
                [t('示例身份证', 'Sample ID'), '110105199003075617'],
                [t('示例税号', 'Sample USCC'), '91110000802100433B'],
                [t('示例手机号', 'Sample Mobile'), '13800138000'],
              ].map(([lbl, val]) => (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => setSingleInput(val)}
                  className="h-7 shrink-0 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
                >
                  {lbl}
                </button>
              ))}
            </div>
          }
        >
          <input
            type="text"
            value={singleInput}
            onChange={(e) => setSingleInput(e.target.value)}
            placeholder={t('输入 11 位手机号、18 位身份证号或 18 位企业税号...', 'Enter 11-digit mobile, 18-digit ID, or 18-char USCC...')}
            className="tb-input mb-4 font-mono text-sm"
          />

          {singleResult && (
            <div className="rounded-xl bg-[var(--block-2)] p-4">
              <div className="flex items-center gap-2">
                {singleResult.res.valid ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 py-1 text-xs font-medium text-[var(--primary-text)]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t('校验通过', 'Valid')}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--danger-soft)] px-3 py-1 text-xs font-medium text-[var(--danger-text)]">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {t('校验未通过', 'Invalid')}
                  </span>
                )}
                <span className="text-xs text-[var(--text-2)]">
                  {singleResult.kind === 'idcard'
                    ? t('中国居民身份证 (GB 11643)', 'CN Resident ID (GB 11643)')
                    : singleResult.kind === 'uscc'
                      ? t('统一社会信用代码 (GB 32100)', 'Unified Social Credit Code (GB 32100)')
                      : singleResult.kind === 'mobile'
                        ? t('中国大陆手机号', 'CN Mobile Number')
                        : ''}
                </span>
              </div>

              {!singleResult.res.valid && singleResult.res.reason && (
                <p className="mt-2.5 text-xs text-[var(--danger-text)]">
                  {singleResult.res.reason}
                </p>
              )}

              {singleResult.res.valid && singleResult.kind === 'idcard' && (
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    [t('籍贯/省份', 'Province'), singleResult.res.province],
                    [t('出生日期', 'Birthday'), singleResult.res.birthday],
                    [t('周岁', 'Age'), `${singleResult.res.age}`],
                    [t('性别', 'Gender'), singleResult.res.gender],
                  ].map(([k, v]) => (
                    <div key={String(k)} className="rounded-lg bg-[var(--block)] px-3 py-2">
                      <div className="text-[11px] text-[var(--text-3)]">{k}</div>
                      <div className="mt-0.5 text-sm font-semibold text-[var(--text)]">{v}</div>
                    </div>
                  ))}
                </div>
              )}

              {singleResult.res.valid && singleResult.kind === 'uscc' && (
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg bg-[var(--block)] px-3 py-2">
                    <div className="text-[11px] text-[var(--text-3)]">{t('登记管理部门', 'Registry Dept')}</div>
                    <div className="mt-0.5 text-sm font-semibold text-[var(--text)]">{singleResult.res.dept}</div>
                  </div>
                  <div className="rounded-lg bg-[var(--block)] px-3 py-2">
                    <div className="text-[11px] text-[var(--text-3)]">{t('注册地区', 'Region')}</div>
                    <div className="mt-0.5 text-sm font-semibold text-[var(--text)]">{singleResult.res.region}</div>
                  </div>
                </div>
              )}

              {singleResult.res.valid && singleResult.kind === 'mobile' && (
                <div className="mt-3 inline-flex rounded-lg bg-[var(--block)] px-3.5 py-2 text-xs">
                  <span className="text-[var(--text-3)]">{t('号段归属运营商：', 'Carrier: ')}</span>
                  <strong className="font-semibold text-[var(--text)]">{singleResult.res.carrier}</strong>
                </div>
              )}
            </div>
          )}
        </ToolBlock>
      ) : (
        <div className="space-y-4">
          <ToolBlock
            title={t('脱敏规则勾选', 'Masking Rules')}
            extra={
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--primary-text)]">
                  {t(`已命中 ${totalMasked} 处`, `${totalMasked} masked`)}
                </span>
                <CopyBtn text={masked.output} />
                <ActionBtn
                  onClick={() =>
                    ctx.openCreateSnippet({
                      title: t('脱敏后文本', 'Masked Text'),
                      content: masked.output,
                      language: 'plaintext',
                    })
                  }
                >
                  <Share2 className="h-3.5 w-3.5" />
                </ActionBtn>
              </div>
            }
          >
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--text-2)]">
              {(
                [
                  ['mobile', t('手机号', 'Mobile')],
                  ['idcard', t('身份证号', 'ID Card')],
                  ['uscc', t('税号/信用代码', 'USCC Tax ID')],
                  ['bank', t('银行卡号', 'Bank Card')],
                  ['email', t('电子邮箱', 'Email')],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-1.5 select-none">
                  <input
                    type="checkbox"
                    checked={maskOpts[key]}
                    onChange={(e) =>
                      setMaskOpts((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                    className="accent-[var(--brand)]"
                  />
                  <span>
                    {label} ({masked.counts[key]})
                  </span>
                </label>
              ))}
            </div>
          </ToolBlock>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ToolBlock title={t('原始多行文本', 'Original Text')}>
              <textarea
                rows={11}
                value={maskInput}
                onChange={(e) => setMaskInput(e.target.value)}
                className="tb-textarea font-mono text-xs leading-relaxed"
              />
            </ToolBlock>
            <ToolBlock title={t('合规脱敏输出（本地处理不上传）', 'Masked Output (100% Local)')}>
              <textarea
                readOnly
                rows={11}
                value={masked.output}
                className="tb-textarea font-mono text-xs leading-relaxed"
              />
            </ToolBlock>
          </div>
        </div>
      )}
    </div>
  )
}

// ============================================================
// 26. 文本清洗与批量行处理
// ============================================================
export function TextCleanerTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [input, setInput] = useState(
    '  alice@example.com  \n\nbob@company.cn\nalice@example.com\n  https://docs.example.com/guide  \n13800138000\ncharlie@example.com',
  )
  const [trimLines, setTrimLines] = useState(true)
  const [removeEmpty, setRemoveEmpty] = useState(true)
  const [dedupe, setDedupe] = useState(true)
  const [sortMode, setSortMode] = useState<'none' | 'asc' | 'desc' | 'length' | 'reverse'>('none')
  const [prefix, setPrefix] = useState('')
  const [suffix, setSuffix] = useState('')
  const [addLineNo, setAddLineNo] = useState(false)
  const [findStr, setFindStr] = useState('')
  const [replaceStr, setReplaceStr] = useState('')
  const [useRegex, setUseRegex] = useState(false)
  const [extractMode, setExtractMode] = useState<'none' | 'email' | 'url' | 'mobile' | 'ipv4'>('none')

  const result = useMemo(() => {
    let text = input.replace(/\r\n/g, '\n')
    let regexErr = ''

    if (extractMode !== 'none') {
      const patterns: Record<string, RegExp> = {
        email: /[\w.+-]+@[\w-]+\.[\w.-]+/g,
        url: /https?:\/\/[^\s"'<>]+/gi,
        mobile: /(?<!\d)1[3-9]\d{9}(?!\d)/g,
        ipv4: /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\\d)\b/g,
      }
      const re =
        extractMode === 'ipv4'
          ? /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g
          : patterns[extractMode]
      const matches = text.match(re) || []
      text = matches.join('\n')
    } else if (findStr) {
      if (useRegex) {
        try {
          text = text.replace(new RegExp(findStr, 'gm'), replaceStr)
        } catch (e) {
          regexErr = (e as Error).message
        }
      } else {
        text = text.split(findStr).join(replaceStr)
      }
    }

    let lines = text.split('\n')
    if (trimLines) lines = lines.map((l) => l.trim())
    if (removeEmpty) lines = lines.filter((l) => l.length > 0)
    if (dedupe) {
      const seen = new Set<string>()
      lines = lines.filter((l) => {
        if (seen.has(l)) return false
        seen.add(l)
        return true
      })
    }
    if (sortMode === 'asc') lines = [...lines].sort((a, b) => a.localeCompare(b))
    else if (sortMode === 'desc') lines = [...lines].sort((a, b) => b.localeCompare(a))
    else if (sortMode === 'length') lines = [...lines].sort((a, b) => a.length - b.length)
    else if (sortMode === 'reverse') lines = [...lines].reverse()

    if (prefix || suffix || addLineNo) {
      lines = lines.map((l, i) => `${addLineNo ? `${i + 1}. ` : ''}${prefix}${l}${suffix}`)
    }

    return {
      output: lines.join('\n'),
      inLines: input ? input.split(/\r?\n/).length : 0,
      outLines: lines.length,
      regexErr,
    }
  }, [
    input,
    trimLines,
    removeEmpty,
    dedupe,
    sortMode,
    prefix,
    suffix,
    addLineNo,
    findStr,
    replaceStr,
    useRegex,
    extractMode,
  ])

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('行处理规则', 'Line Processing Rules')}
        extra={
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-[var(--fill)] px-2.5 py-0.5 text-xs tabular-nums text-[var(--text-2)]">
              {result.inLines} → {result.outLines} {t('行', 'lines')}
            </span>
            <CopyBtn text={result.output} />
            <ActionBtn onClick={() => downloadTextFile(result.output, 'cleaned-lines.txt')}>
              <DownloadIconLabel label="TXT" />
            </ActionBtn>
            <ActionBtn
              onClick={() =>
                ctx.openCreateSnippet({
                  title: t('文本清洗结果', 'Cleaned Text'),
                  content: result.output,
                  language: 'plaintext',
                })
              }
            >
              <Share2 className="h-3.5 w-3.5" />
            </ActionBtn>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--text-2)]">
            {[
              [t('去首尾空白', 'Trim'), trimLines, setTrimLines],
              [t('去除空行', 'Remove Empty'), removeEmpty, setRemoveEmpty],
              [t('按行去重', 'Dedupe'), dedupe, setDedupe],
              [t('添加行号', 'Line Numbers'), addLineNo, setAddLineNo],
            ].map(([lbl, val, fn]) => (
              <label key={String(lbl)} className="flex cursor-pointer items-center gap-1.5 select-none">
                <input
                  type="checkbox"
                  checked={Boolean(val)}
                  onChange={(e) => (fn as (v: boolean) => void)(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
                <span>{String(lbl)}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <AppSelect
              value={sortMode}
              onValueChange={(v) => setSortMode(v as typeof sortMode)}
              options={[
                { value: 'none', label: t('排序：保持原序', 'Sort: Keep Order') },
                { value: 'asc', label: t('升序 A → Z', 'Sort: A → Z') },
                { value: 'desc', label: t('降序 Z → A', 'Sort: Z → A') },
                { value: 'length', label: t('按行长度', 'Sort: By Length') },
                { value: 'reverse', label: t('倒序翻转', 'Reverse Order') },
              ]}
            />
            <AppSelect
              value={extractMode}
              onValueChange={(v) => setExtractMode(v as typeof extractMode)}
              options={[
                { value: 'none', label: t('智能提取：关闭', 'Extract: Off') },
                { value: 'email', label: t('仅提取邮箱地址', 'Extract Emails') },
                { value: 'url', label: t('仅提取网址 URL', 'Extract URLs') },
                { value: 'mobile', label: t('仅提取手机号', 'Extract Mobiles') },
                { value: 'ipv4', label: t('仅提取 IPv4', 'Extract IPv4') },
              ]}
            />
            <input
              type="text"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder={t('每行前缀（如 - 或 "）', 'Line prefix...')}
              className="tb-input font-mono text-xs"
            />
            <input
              type="text"
              value={suffix}
              onChange={(e) => setSuffix(e.target.value)}
              placeholder={t('每行后缀（如 , 或 "）', 'Line suffix...')}
              className="tb-input font-mono text-xs"
            />
          </div>

          {extractMode === 'none' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-center">
              <div className="sm:col-span-5">
                <input
                  type="text"
                  value={findStr}
                  onChange={(e) => setFindStr(e.target.value)}
                  placeholder={t('查找内容（可选）', 'Find text or regex...')}
                  className="tb-input font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-5">
                <input
                  type="text"
                  value={replaceStr}
                  onChange={(e) => setReplaceStr(e.target.value)}
                  placeholder={t('替换为...', 'Replace with...')}
                  className="tb-input font-mono text-xs"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-2)] sm:col-span-2">
                <input
                  type="checkbox"
                  checked={useRegex}
                  onChange={(e) => setUseRegex(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
                <span>{t('正则模式', 'Regex')}</span>
              </label>
            </div>
          )}
          {result.regexErr && (
            <div className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 font-mono text-xs text-[var(--danger-text)]">
              {result.regexErr}
            </div>
          )}
        </div>
      </ToolBlock>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ToolBlock title={t('原始文本', 'Input Text')}>
          <textarea
            rows={13}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
        <ToolBlock title={t('清洗结果', 'Cleaned Output')}>
          <textarea
            readOnly
            rows={13}
            value={result.output}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
      </div>
    </div>
  )
}

// ============================================================
// 27. 番茄钟 & 会议倒计时
// ============================================================
export function PomodoroTimerTool() {
  const { t } = useI18n()
  const timer = useTimer()

  const progress =
    timer.totalSec > 0 ? Math.min(1, Math.max(0, 1 - timer.remainingSec / timer.totalSec)) : 0
  const radius = 92
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - progress)

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <ToolBlock
        title={t('计时控制台（切换其他工具时后台继续运行）', 'Timer Console (Runs in Background)')}
        extra={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => timer.setMuted(!timer.muted)}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
              title={timer.muted ? t('取消静音', 'Unmute') : t('静音', 'Mute')}
            >
              {timer.muted ? <BellOff className="h-3.5 w-3.5 shrink-0" /> : <Bell className="h-3.5 w-3.5 shrink-0" />}
              <span>{timer.muted ? t('已静音', 'Muted') : t('提示音开', 'Sound On')}</span>
            </button>
            <button
              type="button"
              onClick={() => timer.playChime()}
              className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
            >
              <Volume2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t('试听', 'Test')}</span>
            </button>
          </div>
        }
        className="lg:col-span-7"
      >
        <div className="flex flex-col items-center gap-5 py-2">
          <SegmentedTabs
            value={timer.mode}
            onChange={timer.setMode}
            options={[
              { value: 'pomodoro', label: t('番茄专注', 'Pomodoro Focus') },
              { value: 'meeting', label: t('会议倒计时', 'Meeting Timer') },
            ]}
          />

          {timer.mode === 'pomodoro' ? (
            <div className="flex flex-wrap justify-center gap-1.5">
              {(
                [
                  ['focus', `${t('专注', 'Focus')} (${timer.focusMinutes}m)`],
                  ['short_break', `${t('短休息', 'Short Break')} (${timer.shortBreakMinutes}m)`],
                  ['long_break', `${t('长休息', 'Long Break')} (${timer.longBreakMinutes}m)`],
                ] as const
              ).map(([p, lbl]) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => timer.setPhase(p)}
                  className={`h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors ${
                    timer.phase === p
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap justify-center gap-1.5">
              {[5, 15, 30, 45, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => timer.setMeetingPreset(m)}
                  className={`h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-medium tabular-nums transition-colors ${
                    timer.meetingMinutes === m
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {m} {t('分钟', 'min')}
                </button>
              ))}
            </div>
          )}

          {/* SVG Progress Ring */}
          <div className="relative flex h-56 w-56 items-center justify-center">
            <svg className="h-full w-full -rotate-90" viewBox="0 0 220 220">
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                stroke="var(--fill)"
                strokeWidth="10"
              />
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                stroke="var(--brand)"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <div className="font-mono text-4xl font-bold tabular-nums text-[var(--text)]">
                {formatClock(timer.remainingSec)}
              </div>
              <div className="mt-1 text-xs text-[var(--text-3)]">
                {timer.mode === 'pomodoro'
                  ? timer.phase === 'focus'
                    ? t('专注进行中', 'Focus Time')
                    : t('放松休息', 'Break Time')
                  : timer.meetingTopic.trim() || t('会议倒计时', 'Meeting Countdown')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {timer.running ? (
              <ActionBtn variant="primary" onClick={timer.pause} className="!px-6">
                <Pause className="h-4 w-4" />
                <span>{t('暂停', 'Pause')}</span>
              </ActionBtn>
            ) : (
              <ActionBtn variant="primary" onClick={timer.start} className="!px-6">
                <Play className="h-4 w-4" />
                <span>{t('开始计时', 'Start')}</span>
              </ActionBtn>
            )}
            <ActionBtn onClick={timer.reset}>
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('重置', 'Reset')}</span>
            </ActionBtn>
          </div>
        </div>
      </ToolBlock>

      <div className="space-y-4 lg:col-span-5">
        <ToolBlock title={t('自定义时长设置', 'Custom Duration')}>
          {timer.mode === 'pomodoro' ? (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">{t('专注 (分)', 'Focus (m)')}</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={timer.focusMinutes}
                  onChange={(e) => timer.setFocusMinutes(Number(e.target.value))}
                  className="tb-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">{t('短休 (分)', 'Short (m)')}</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={timer.shortBreakMinutes}
                  onChange={(e) => timer.setShortBreakMinutes(Number(e.target.value))}
                  className="tb-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">{t('长休 (分)', 'Long (m)')}</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={timer.longBreakMinutes}
                  onChange={(e) => timer.setLongBreakMinutes(Number(e.target.value))}
                  className="tb-input tabular-nums"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">{t('会议议题（可选）', 'Meeting Topic (optional)')}</label>
                <input
                  type="text"
                  value={timer.meetingTopic}
                  onChange={(e) => timer.setMeetingTopic(e.target.value)}
                  placeholder={t('例如：周会评审 / 需求对齐', 'e.g. Sprint Review')}
                  className="tb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">{t('自定义分钟数', 'Custom Minutes')}</label>
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={timer.meetingMinutes}
                  onChange={(e) => timer.setMeetingPreset(Number(e.target.value))}
                  className="tb-input tabular-nums"
                />
              </div>
            </div>
          )}
        </ToolBlock>

        <ToolBlock
          title={`${t('专注与计时记录', 'Session History')} (${timer.completedPomodoros})`}
          extra={
            timer.logs.length > 0 && (
              <ActionBtn variant="ghost" onClick={timer.clearLogs}>
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('清空', 'Clear')}</span>
              </ActionBtn>
            )
          }
        >
          {timer.logs.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {t('完成一次计时后将自动记录在此', 'Completed sessions will appear here')}
            </div>
          ) : (
            <div className="max-h-56 divide-y divide-[var(--separator)] overflow-auto rounded-xl bg-[var(--block-2)]">
              {timer.logs.map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--text)]">{log.label}</div>
                    <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {new Date(log.finishedAt).toLocaleTimeString()}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 font-medium tabular-nums text-[var(--primary-text)]">
                    {log.minutes}m
                  </span>
                </div>
              ))}
            </div>
          )}
        </ToolBlock>
      </div>
    </div>
  )
}
