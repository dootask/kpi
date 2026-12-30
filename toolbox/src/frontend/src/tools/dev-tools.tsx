import { useEffect, useMemo, useState } from 'react'
import yaml from 'js-yaml'
import { marked } from 'marked'
import { ArrowLeftRight, FileText, Share2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ActionBtn,
  CopyBtn,
  DownloadIconLabel,
  SegmentedTabs,
  ToolBlock,
} from '@/tools/tool-ui'
import { downloadTextFile, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ToolRuntimeContext } from '@/lib/types'

// ============================================================
// 5. JSON 格式化 / 压缩 / 校验 / 转 TypeScript
// ============================================================
function sortJsonKeys(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortJsonKeys)
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      out[k] = sortJsonKeys((val as Record<string, unknown>)[k])
    }
    return out
  }
  return val
}

function toPascal(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('') || 'Root'
}

function jsonToTypeScript(value: unknown, rootName = 'Root'): string {
  const interfaces: Array<string> = []
  const seen = new Set<string>()

  function infer(val: unknown, name: string): string {
    if (val === null) return 'null'
    if (Array.isArray(val)) {
      if (val.length === 0) return 'Array<unknown>'
      const elemTypes = Array.from(new Set(val.map((v) => infer(v, `${name}Item`))))
      return `Array<${elemTypes.join(' | ')}>`
    }
    if (typeof val === 'object') {
      let ifaceName = toPascal(name)
      let idx = 2
      while (seen.has(ifaceName)) {
        ifaceName = `${toPascal(name)}${idx++}`
      }
      seen.add(ifaceName)
      const entries = Object.entries(val as Record<string, unknown>)
      const lines = entries.map(([k, v]) => {
        const safeKey = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : JSON.stringify(k)
        return `  ${safeKey}: ${infer(v, k)}`
      })
      interfaces.push(`export interface ${ifaceName} {\n${lines.join('\n')}\n}`)
      return ifaceName
    }
    return typeof val
  }

  const top = infer(value, rootName)
  if (interfaces.length === 0) return `export type ${rootName} = ${top}\n`
  return interfaces.reverse().join('\n\n') + '\n'
}

export function JsonFormatterTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [input, setInput] = useState(
    '{\n  "service": "toolbox",\n  "version": "0.1.0",\n  "offline": true,\n  "toolsCount": 22,\n  "tags": ["dev", "ops", "design"]\n}',
  )
  const [indent, setIndent] = useState('2')
  const [mode, setMode] = useState<'format' | 'minify' | 'ts'>('format')
  const [sortKeys, setSortKeys] = useState(false)

  useEffect(() => {
    ctx.registerPresetExtractor(() => ({ input, indent: Number(indent) || 2 }))
    return () => ctx.registerPresetExtractor(null)
  }, [ctx, input, indent])

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.input === 'string') setInput(p.input)
    if (typeof p.indent === 'number') setIndent(String(p.indent))
  }, [ctx.appliedPreset])

  const computed = useMemo(() => {
    if (!input.trim()) return { output: '', error: '' }
    try {
      const parsed = JSON.parse(input)
      const data = sortKeys ? sortJsonKeys(parsed) : parsed
      if (mode === 'minify') {
        return { output: JSON.stringify(data), error: '' }
      }
      if (mode === 'ts') {
        return { output: jsonToTypeScript(data, 'RootPayload'), error: '' }
      }
      const space = indent === 'tab' ? '\t' : Number(indent) || 2
      return { output: JSON.stringify(data, null, space), error: '' }
    } catch (e) {
      return { output: '', error: (e as Error).message }
    }
  }, [input, indent, mode, sortKeys])

  useEffect(() => {
    ctx.registerSnippetExtractor(() => ({
      title: mode === 'ts' ? 'TypeScript Interfaces' : 'Formatted JSON',
      content: computed.output || input,
      language: mode === 'ts' ? 'typescript' : 'json',
    }))
    return () => ctx.registerSnippetExtractor(null)
  }, [ctx, computed.output, input, mode])

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              value={mode}
              onChange={setMode}
              options={[
                { value: 'format', label: t('格式化', 'Format') },
                { value: 'minify', label: t('压缩', 'Minify') },
                { value: 'ts', label: t('转 TypeScript', 'To TypeScript') },
              ]}
            />
            {mode === 'format' && (
              <div className="w-28">
                <AppSelect
                  value={indent}
                  onValueChange={setIndent}
                  options={[
                    { value: '2', label: t('2 空格', '2 Spaces') },
                    { value: '4', label: t('4 空格', '4 Spaces') },
                    { value: 'tab', label: 'Tab' },
                  ]}
                />
              </div>
            )}
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-2)] select-none">
              <input
                type="checkbox"
                checked={sortKeys}
                onChange={(e) => setSortKeys(e.target.checked)}
                className="accent-[var(--brand)]"
              />
              {t('按键名排序', 'Sort Keys')}
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <CopyBtn text={computed.output} />
            <ActionBtn
              disabled={!computed.output}
              onClick={() =>
                downloadTextFile(
                  computed.output,
                  mode === 'ts' ? 'types.ts' : 'data.json',
                )
              }
            >
              <DownloadIconLabel label={t('下载', 'Download')} />
            </ActionBtn>
            <ActionBtn
              disabled={!computed.output}
              onClick={() =>
                ctx.openCreateSnippet({
                  title: mode === 'ts' ? 'Generated TypeScript' : 'JSON Payload',
                  content: computed.output,
                  language: mode === 'ts' ? 'typescript' : 'json',
                })
              }
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{t('分享片段', 'Snippet')}</span>
            </ActionBtn>
          </div>
        </div>
      </ToolBlock>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ToolBlock
          title={t('JSON 输入', 'JSON Input')}
          extra={
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                computed.error
                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
              }`}
            >
              {computed.error ? t('语法错误', 'Invalid JSON') : t('校验通过', 'Valid JSON')}
            </span>
          }
        >
          <textarea
            rows={16}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='{"hello": "world"}'
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
          {computed.error && (
            <div className="mt-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 font-mono text-xs text-[var(--danger-text)]">
              {computed.error}
            </div>
          )}
        </ToolBlock>

        <ToolBlock title={mode === 'ts' ? 'TypeScript Interfaces' : t('输出结果', 'Output')}>
          <textarea
            readOnly
            rows={16}
            value={computed.output}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
      </div>
    </div>
  )
}

// ============================================================
// 6. YAML ↔ JSON 互转与校验
// ============================================================
export function YamlJsonTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [direction, setDirection] = useState<'yaml2json' | 'json2yaml'>('yaml2json')
  const [input, setInput] = useState(
    'app:\n  name: toolbox\n  version: "0.1.0"\n  replicas: 2\n  features:\n    - presets\n    - snippets\n',
  )

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.input === 'string') setInput(p.input)
    if (p.direction === 'yaml2json' || p.direction === 'json2yaml') setDirection(p.direction)
  }, [ctx.appliedPreset])

  const result = useMemo(() => {
    if (!input.trim()) return { output: '', error: '' }
    try {
      if (direction === 'yaml2json') {
        const parsed = yaml.load(input)
        return { output: JSON.stringify(parsed, null, 2), error: '' }
      }
      const parsed = JSON.parse(input)
      return { output: yaml.dump(parsed, { indent: 2, lineWidth: 100 }), error: '' }
    } catch (e) {
      return { output: '', error: (e as Error).message }
    }
  }, [input, direction])

  useEffect(() => {
    ctx.registerSnippetExtractor(() => ({
      title: direction === 'yaml2json' ? 'Converted JSON' : 'Converted YAML',
      content: result.output || input,
      language: direction === 'yaml2json' ? 'json' : 'yaml',
    }))
    return () => ctx.registerSnippetExtractor(null)
  }, [ctx, result.output, input, direction])

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SegmentedTabs
              value={direction}
              onChange={setDirection}
              options={[
                { value: 'yaml2json', label: 'YAML → JSON' },
                { value: 'json2yaml', label: 'JSON → YAML' },
              ]}
            />
            <ActionBtn
              onClick={() => {
                if (result.output) setInput(result.output)
                setDirection((d) => (d === 'yaml2json' ? 'json2yaml' : 'yaml2json'))
              }}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>{t('对调方向', 'Swap')}</span>
            </ActionBtn>
          </div>
          <div className="flex items-center gap-1.5">
            <CopyBtn text={result.output} />
            <ActionBtn
              disabled={!result.output}
              onClick={() =>
                ctx.openCreateSnippet({
                  title: direction === 'yaml2json' ? 'YAML to JSON' : 'JSON to YAML',
                  content: result.output,
                  language: direction === 'yaml2json' ? 'json' : 'yaml',
                })
              }
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{t('分享片段', 'Snippet')}</span>
            </ActionBtn>
          </div>
        </div>
      </ToolBlock>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ToolBlock title={direction === 'yaml2json' ? 'YAML' : 'JSON'}>
          <textarea
            rows={15}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
          {result.error && (
            <div className="mt-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 font-mono text-xs text-[var(--danger-text)]">
              {result.error}
            </div>
          )}
        </ToolBlock>
        <ToolBlock title={direction === 'yaml2json' ? 'JSON' : 'YAML'}>
          <textarea
            readOnly
            rows={15}
            value={result.output}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
      </div>
    </div>
  )
}

// ============================================================
// 7. SQL 格式化与压缩
// ============================================================
const SQL_MAJOR_CLAUSES = [
  'SELECT',
  'FROM',
  'WHERE',
  'LEFT OUTER JOIN',
  'RIGHT OUTER JOIN',
  'FULL OUTER JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'INNER JOIN',
  'CROSS JOIN',
  'JOIN',
  'GROUP BY',
  'ORDER BY',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'UNION ALL',
  'UNION',
  'INSERT INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE FROM',
  'RETURNING',
  'ON',
]

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'AS', 'ON',
  'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS', 'GROUP', 'BY',
  'ORDER', 'ASC', 'DESC', 'HAVING', 'LIMIT', 'OFFSET', 'UNION', 'ALL', 'DISTINCT',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE',
  'INDEX', 'IF', 'EXISTS', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'DEFAULT',
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'COUNT', 'SUM', 'AVG', 'MIN', 'MAX',
  'BETWEEN', 'LIKE', 'RETURNING', 'WITH',
])

function formatSqlQuery(raw: string, uppercase: boolean, indentSize: number): string {
  const strings: Array<string> = []
  const masked = raw.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"/g, (m) => {
    strings.push(m)
    return `__SQL_STR_${strings.length - 1}__`
  })
  let s = masked.replace(/\s+/g, ' ').trim()
  if (uppercase) {
    s = s.replace(/\b([a-zA-Z_]+)\b/g, (w) =>
      SQL_KEYWORDS.has(w.toUpperCase()) ? w.toUpperCase() : w,
    )
  }
  const pad = ' '.repeat(indentSize)
  for (const clause of SQL_MAJOR_CLAUSES) {
    const re = new RegExp(`\\s+(${clause.replace(/ /g, '\\s+')})\\b`, 'gi')
    s = s.replace(re, (_, matched: string) => `\n${uppercase ? matched.toUpperCase() : matched}`)
  }
  s = s.replace(/\s+(AND|OR)\b/gi, (_, m: string) => `\n${pad}${uppercase ? m.toUpperCase() : m}`)
  s = s.replace(/,\s*/g, `,\n${pad}`)
  s = s.replace(/;\s*/g, ';\n\n').trim()
  return s.replace(/__SQL_STR_(\d+)__/g, (_, i) => strings[Number(i)] ?? '')
}

function minifySqlQuery(raw: string): string {
  const strings: Array<string> = []
  const masked = raw
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'|"(?:""|[^"])*"/g, (m) => {
      strings.push(m)
      return `__SQL_STR_${strings.length - 1}__`
    })
  return masked
    .replace(/\s+/g, ' ')
    .replace(/\s*([(),;])\s*/g, '$1')
    .replace(/,/g, ', ')
    .trim()
    .replace(/__SQL_STR_(\d+)__/g, (_, i) => strings[Number(i)] ?? '')
}

export function SqlFormatterTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [input, setInput] = useState(
    "select u.id, u.nickname, count(p.id) as preset_count from users u left join presets p on p.created_by = u.id where u.active = 1 and p.visibility = 'team' group by u.id, u.nickname order by preset_count desc limit 20;",
  )
  const [mode, setMode] = useState<'format' | 'minify'>('format')
  const [uppercase, setUppercase] = useState(true)
  const [indent, setIndent] = useState('2')

  const output = useMemo(() => {
    if (!input.trim()) return ''
    return mode === 'minify'
      ? minifySqlQuery(input)
      : formatSqlQuery(input, uppercase, Number(indent) || 2)
  }, [input, mode, uppercase, indent])

  useEffect(() => {
    ctx.registerSnippetExtractor(() => ({
      title: 'SQL Query',
      content: output || input,
      language: 'sql',
    }))
    return () => ctx.registerSnippetExtractor(null)
  }, [ctx, output, input])

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedTabs
              value={mode}
              onChange={setMode}
              options={[
                { value: 'format', label: t('美化格式化', 'Beautify') },
                { value: 'minify', label: t('压缩单行', 'Minify') },
              ]}
            />
            {mode === 'format' && (
              <>
                <div className="w-28">
                  <AppSelect
                    value={indent}
                    onValueChange={setIndent}
                    options={[
                      { value: '2', label: t('2 空格', '2 Spaces') },
                      { value: '4', label: t('4 空格', '4 Spaces') },
                    ]}
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-2)]">
                  <input
                    type="checkbox"
                    checked={uppercase}
                    onChange={(e) => setUppercase(e.target.checked)}
                    className="accent-[var(--brand)]"
                  />
                  {t('关键字大写', 'Uppercase Keywords')}
                </label>
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <CopyBtn text={output} />
            <ActionBtn
              disabled={!output}
              onClick={() =>
                ctx.openCreateSnippet({
                  title: 'SQL Query',
                  content: output,
                  language: 'sql',
                })
              }
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{t('分享片段', 'Snippet')}</span>
            </ActionBtn>
          </div>
        </div>
      </ToolBlock>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ToolBlock title={t('原始 SQL', 'Input SQL')}>
          <textarea
            rows={14}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
        <ToolBlock title={t('处理结果', 'Output SQL')}>
          <textarea
            readOnly
            rows={14}
            value={output}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
      </div>
    </div>
  )
}

// ============================================================
// 8. 文本 / 代码 Diff 逐行对比
// ============================================================
interface DiffRow {
  type: 'equal' | 'add' | 'remove'
  leftNo?: number
  rightNo?: number
  text: string
}

function computeLineDiff(
  aText: string,
  bText: string,
  ignoreWhitespace: boolean,
  ignoreCase: boolean,
): Array<DiffRow> {
  const aLines = aText.replace(/\r\n/g, '\n').split('\n')
  const bLines = bText.replace(/\r\n/g, '\n').split('\n')
  const norm = (s: string) => {
    let out = ignoreWhitespace ? s.trim().replace(/\s+/g, ' ') : s
    if (ignoreCase) out = out.toLowerCase()
    return out
  }
  const n = aLines.length
  const m = bLines.length
  const dp: Array<Int32Array> = Array.from({ length: n + 1 }, () => new Int32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    const na = norm(aLines[i])
    for (let j = m - 1; j >= 0; j--) {
      if (na === norm(bLines[j])) {
        dp[i][j] = dp[i + 1][j + 1] + 1
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1]
      }
    }
  }
  const rows: Array<DiffRow> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (norm(aLines[i]) === norm(bLines[j])) {
      rows.push({ type: 'equal', leftNo: i + 1, rightNo: j + 1, text: bLines[j] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: 'remove', leftNo: i + 1, text: aLines[i] })
      i++
    } else {
      rows.push({ type: 'add', rightNo: j + 1, text: bLines[j] })
      j++
    }
  }
  while (i < n) {
    rows.push({ type: 'remove', leftNo: i + 1, text: aLines[i] })
    i++
  }
  while (j < m) {
    rows.push({ type: 'add', rightNo: j + 1, text: bLines[j] })
    j++
  }
  return rows
}

export function TextDiffTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [left, setLeft] = useState(
    'server {\n  listen 80;\n  client_max_body_size 10m;\n  proxy_pass http://app:3000;\n}',
  )
  const [right, setRight] = useState(
    'server {\n  listen 80;\n  client_max_body_size 16m;\n  proxy_read_timeout 120s;\n  proxy_pass http://toolbox:3000/;\n}',
  )
  const [ignoreWs, setIgnoreWs] = useState(false)
  const [ignoreCase, setIgnoreCase] = useState(false)

  const rows = useMemo(
    () => computeLineDiff(left, right, ignoreWs, ignoreCase),
    [left, right, ignoreWs, ignoreCase],
  )
  const added = rows.filter((r) => r.type === 'add').length
  const removed = rows.filter((r) => r.type === 'remove').length
  const patchText = useMemo(
    () =>
      rows
        .map((r) => `${r.type === 'add' ? '+' : r.type === 'remove' ? '-' : ' '} ${r.text}`)
        .join('\n'),
    [rows],
  )

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 font-medium tabular-nums text-[var(--primary-text)]">
              +{added} {t('新增', 'added')}
            </span>
            <span className="rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 font-medium tabular-nums text-[var(--danger-text)]">
              -{removed} {t('删除', 'removed')}
            </span>
            <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-2)]">
              <input
                type="checkbox"
                checked={ignoreWs}
                onChange={(e) => setIgnoreWs(e.target.checked)}
                className="accent-[var(--brand)]"
              />
              {t('忽略首尾空白', 'Ignore Whitespace')}
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[var(--text-2)]">
              <input
                type="checkbox"
                checked={ignoreCase}
                onChange={(e) => setIgnoreCase(e.target.checked)}
                className="accent-[var(--brand)]"
              />
              {t('忽略大小写', 'Ignore Case')}
            </label>
          </div>
          <div className="flex items-center gap-1.5">
            <ActionBtn
              onClick={() => {
                setLeft(right)
                setRight(left)
              }}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>{t('对调', 'Swap')}</span>
            </ActionBtn>
            <CopyBtn text={patchText} label={t('复制补丁', 'Copy Patch')} />
            <ActionBtn
              onClick={() =>
                ctx.openCreateSnippet({
                  title: t('文本 Diff 对比结果', 'Text Diff Patch'),
                  content: patchText,
                  language: 'diff',
                })
              }
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{t('分享', 'Share')}</span>
            </ActionBtn>
          </div>
        </div>
      </ToolBlock>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ToolBlock title={t('原始版本（旧）', 'Original (Left)')}>
          <textarea
            rows={9}
            value={left}
            onChange={(e) => setLeft(e.target.value)}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
        <ToolBlock title={t('目标版本（新）', 'Modified (Right)')}>
          <textarea
            rows={9}
            value={right}
            onChange={(e) => setRight(e.target.value)}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
      </div>

      <ToolBlock title={t('逐行差异高亮', 'Line-by-Line Diff')}>
        <div className="max-h-96 overflow-auto rounded-xl bg-[var(--block-2)] font-mono text-xs">
          {rows.map((r, i) => (
            <div
              key={i}
              className={`flex items-start gap-2 px-3 py-0.5 leading-relaxed ${
                r.type === 'add'
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : r.type === 'remove'
                    ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    : 'text-[var(--text)]'
              }`}
            >
              <span className="w-8 shrink-0 text-right tabular-nums text-[var(--text-3)] select-none">
                {r.leftNo ?? ''}
              </span>
              <span className="w-8 shrink-0 text-right tabular-nums text-[var(--text-3)] select-none">
                {r.rightNo ?? ''}
              </span>
              <span className="w-3 shrink-0 font-bold select-none">
                {r.type === 'add' ? '+' : r.type === 'remove' ? '-' : ' '}
              </span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">
                {r.text || ' '}
              </span>
            </div>
          ))}
        </div>
      </ToolBlock>
    </div>
  )
}

// ============================================================
// 9. HTML / Markdown 预览与转义
// ============================================================
function sanitizeHtml(html: string): string {
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')
  doc.querySelectorAll('script, iframe, object, embed, form, style').forEach((el) => el.remove())
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      const val = attr.value.trim().toLowerCase()
      if (name.startsWith('on') || val.startsWith('javascript:')) {
        el.removeAttribute(attr.name)
      }
    }
  })
  return doc.body.innerHTML
}

function escapeHtmlEntities(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function unescapeHtmlEntities(raw: string): string {
  const ta = document.createElement('textarea')
  ta.innerHTML = raw
  return ta.value
}

function buildStyledStandaloneHtml(bodyHtml: string, title = 'Markdown Export'): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtmlEntities(title)}</title>
<style>
  body { max-width: 820px; margin: 36px auto; padding: 0 24px; font-family: "Helvetica Neue", Helvetica, "PingFang SC", "Microsoft YaHei", sans-serif; color: #1f2329; line-height: 1.7; font-size: 15px; }
  h1, h2, h3 { margin-top: 1.4em; margin-bottom: 0.5em; font-weight: 600; color: #1f2329; }
  h1 { font-size: 1.75em; border-bottom: 1px solid #e5e7eb; padding-bottom: 0.3em; }
  h2 { font-size: 1.35em; }
  p { margin: 0.7em 0; }
  code { background: #f2f3f5; padding: 2px 6px; border-radius: 5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
  pre { background: #f7f8fa; padding: 14px 16px; border-radius: 10px; overflow-x: auto; }
  pre code { background: transparent; padding: 0; }
  blockquote { margin: 1em 0; padding: 8px 14px; border-left: 3px solid #84c56a; background: rgba(132,197,106,0.08); color: #4b5563; border-radius: 0 8px 8px 0; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 14px; }
  th, td { border: 1px solid #e5e7eb; padding: 8px 12px; text-align: left; }
  th { background: #f7f8fa; font-weight: 600; }
  ul, ol { padding-left: 1.5em; }
  hr { border: 0; border-top: 1px solid #e5e7eb; margin: 1.5em 0; }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`
}

function inlineRichTextHtml(bodyHtml: string): string {
  const doc = new DOMParser().parseFromString(bodyHtml, 'text/html')
  doc.querySelectorAll('table').forEach((el) => {
    el.setAttribute('style', 'border-collapse:collapse;width:100%;margin:12px 0;font-size:14px;')
  })
  doc.querySelectorAll('th').forEach((el) => {
    el.setAttribute('style', 'border:1px solid #d9dce1;padding:8px 12px;background:#f7f8fa;font-weight:600;text-align:left;')
  })
  doc.querySelectorAll('td').forEach((el) => {
    el.setAttribute('style', 'border:1px solid #d9dce1;padding:8px 12px;text-align:left;')
  })
  doc.querySelectorAll('pre').forEach((el) => {
    el.setAttribute('style', 'background:#f7f8fa;padding:12px 14px;border-radius:8px;font-family:monospace;font-size:13px;overflow:auto;')
  })
  doc.querySelectorAll('blockquote').forEach((el) => {
    el.setAttribute('style', 'margin:10px 0;padding:8px 12px;border-left:3px solid #84c56a;background:#f5faf2;color:#4b5563;')
  })
  return `<div style="font-family:'Helvetica Neue','PingFang SC','Microsoft YaHei',sans-serif;font-size:14px;line-height:1.65;color:#1f2329;">${doc.body.innerHTML}</div>`
}

export function HtmlMarkdownTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'markdown' | 'escape'>('markdown')
  const [mdInput, setMdInput] = useState(
    '# 项目发布评审单\n\n> 支持 **GFM 表格**、任务清单、代码块实时预览，以及**一键复制富文本**粘贴到邮件或在线文档。\n\n## 发布检查项\n\n- [x] 接口自动化测试全部通过\n- [x] 数据库平滑增量迁移验证\n- [ ] 灰度观察 30 分钟\n\n| 模块 | 负责人 | 状态 |\n| --- | --- | --- |\n| 核心服务 | 研发组 | 已就绪 |\n| 体验验收 | 产品组 | 进行中 |\n\n```json\n{\n  "offline": true,\n  "tools": 28\n}\n```\n',
  )
  const [escapeDir, setEscapeDir] = useState<'escape' | 'unescape'>('escape')
  const [htmlInput, setHtmlInput] = useState('<div class="card">Hello & "World"</div>')

  const renderedHtml = useMemo(() => {
    const raw = marked.parse(mdInput, { async: false, gfm: true, breaks: true }) as string
    return sanitizeHtml(raw)
  }, [mdInput])

  const escapedResult = useMemo(() => {
    if (!htmlInput) return ''
    return escapeDir === 'escape'
      ? escapeHtmlEntities(htmlInput)
      : unescapeHtmlEntities(htmlInput)
  }, [htmlInput, escapeDir])

  const copyRichText = async () => {
    const styled = inlineRichTextHtml(renderedHtml)
    const plain = mdInput
    try {
      if (navigator.clipboard && typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        const item = new ClipboardItem({
          'text/html': new Blob([styled], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' }),
        })
        await navigator.clipboard.write([item])
        void showToast('success', t('已复制富文本，可直接粘贴至邮件或文档', 'Copied rich text! Paste directly into email or docs'))
        return
      }
    } catch {
      // fall through to selection copy fallback
    }
    try {
      const host = document.createElement('div')
      host.innerHTML = styled
      host.style.position = 'fixed'
      host.style.left = '-9999px'
      document.body.appendChild(host)
      const range = document.createRange()
      range.selectNodeContents(host)
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
      document.execCommand('copy')
      sel?.removeAllRanges()
      host.remove()
      void showToast('success', t('已复制富文本（兼容模式）', 'Copied rich text (fallback)'))
    } catch {
      void showToast('error', t('当前环境不支持富文本剪贴板，请改用导出 HTML', 'Rich text copy unavailable; try Export HTML'))
    }
  }

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            options={[
              { value: 'markdown', label: t('Markdown GFM 预览与富文本', 'Markdown GFM & Rich Text') },
              { value: 'escape', label: t('HTML 实体转义', 'HTML Escape / Unescape') },
            ]}
          />
          {tab === 'markdown' ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <ActionBtn variant="primary" onClick={() => void copyRichText()}>
                <FileText className="h-3.5 w-3.5" />
                <span>{t('复制富文本', 'Copy Rich Text')}</span>
              </ActionBtn>
              <ActionBtn
                onClick={() =>
                  downloadTextFile(
                    buildStyledStandaloneHtml(renderedHtml, 'Document'),
                    'document.html',
                    'text/html;charset=utf-8',
                  )
                }
              >
                <DownloadIconLabel label={t('导出独立 HTML', 'Export HTML')} />
              </ActionBtn>
              <CopyBtn text={renderedHtml} label={t('HTML 源码', 'HTML Source')} />
              <ActionBtn
                onClick={() =>
                  ctx.openCreateSnippet({
                    title: 'Markdown Document',
                    content: mdInput,
                    language: 'markdown',
                  })
                }
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>{t('分享片段', 'Snippet')}</span>
              </ActionBtn>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <SegmentedTabs
                value={escapeDir}
                onChange={setEscapeDir}
                options={[
                  { value: 'escape', label: t('转义 (Escape)', 'Escape') },
                  { value: 'unescape', label: t('反转义 (Unescape)', 'Unescape') },
                ]}
              />
              <CopyBtn text={escapedResult} />
            </div>
          )}
        </div>
      </ToolBlock>

      {tab === 'markdown' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ToolBlock title="Markdown (GFM)">
            <textarea
              rows={18}
              value={mdInput}
              onChange={(e) => setMdInput(e.target.value)}
              className="tb-textarea font-mono text-xs leading-relaxed"
            />
          </ToolBlock>
          <ToolBlock title={t('实时安全渲染预览', 'Safe Rendered Preview')}>
            <div
              className="min-h-[340px] space-y-2.5 overflow-x-auto rounded-xl bg-[var(--block-2)] p-4 text-sm leading-relaxed text-[var(--text)] [&_blockquote]:border-l-[3px] [&_blockquote]:border-[var(--brand)] [&_blockquote]:bg-[var(--primary-soft)] [&_blockquote]:px-3 [&_blockquote]:py-2 [&_blockquote]:rounded-r-lg [&_code]:rounded [&_code]:bg-[var(--fill)] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-auto [&_pre]:rounded-lg [&_pre]:bg-[var(--fill)] [&_pre]:p-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-[var(--separator)] [&_td]:px-3 [&_td]:py-1.5 [&_th]:border [&_th]:border-[var(--separator)] [&_th]:bg-[var(--fill)] [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold [&_ul]:list-disc [&_ul]:pl-5"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          </ToolBlock>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ToolBlock title={t('输入文本', 'Input')}>
            <textarea
              rows={12}
              value={htmlInput}
              onChange={(e) => setHtmlInput(e.target.value)}
              className="tb-textarea font-mono text-xs leading-relaxed"
            />
          </ToolBlock>
          <ToolBlock title={t('转换结果', 'Result')}>
            <textarea
              readOnly
              rows={12}
              value={escapedResult}
              className="tb-textarea font-mono text-xs leading-relaxed"
            />
          </ToolBlock>
        </div>
      )}
    </div>
  )
}
