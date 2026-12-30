import { useEffect, useMemo, useState } from 'react'
import yaml from 'js-yaml'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Plus,
  Save,
  Share2,
  Trash2,
  Workflow,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ActionBtn, CopyBtn, ToolBlock } from '@/tools/tool-ui'
import { maskSensitiveText } from '@/tools/office-tools'
import { useI18n } from '@/lib/i18n'

export type PipelineOpId =
  | 'url-decode'
  | 'url-encode'
  | 'base64-decode'
  | 'base64-encode'
  | 'json-format'
  | 'json-minify'
  | 'json-sort-keys'
  | 'yaml-to-json'
  | 'json-to-yaml'
  | 'trim-empty-lines'
  | 'dedupe-lines'
  | 'sort-lines'
  | 'mask-sensitive'
  | 'html-escape'
  | 'html-unescape'
  | 'uppercase'
  | 'lowercase'
  | 'sha256-hash'

interface PipelineOpDef {
  id: PipelineOpId
  labelZh: string
  labelEn: string
  run: (input: string) => Promise<string> | string
}

function sortJsonKeysDeep(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortJsonKeysDeep)
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      out[k] = sortJsonKeysDeep((val as Record<string, unknown>)[k])
    }
    return out
  }
  return val
}

const PIPELINE_OPS: Array<PipelineOpDef> = [
  {
    id: 'url-decode',
    labelZh: 'URL 解码',
    labelEn: 'URL Decode',
    run: (s) => decodeURIComponent(s.trim()),
  },
  {
    id: 'url-encode',
    labelZh: 'URL 编码',
    labelEn: 'URL Encode',
    run: (s) => encodeURIComponent(s),
  },
  {
    id: 'base64-decode',
    labelZh: 'Base64 解码 (UTF-8)',
    labelEn: 'Base64 Decode (UTF-8)',
    run: (s) => {
      const clean = s.trim().replace(/\s+/g, '')
      const b64 = clean.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((clean.length + 3) % 4)
      const bin = atob(b64)
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
    },
  },
  {
    id: 'base64-encode',
    labelZh: 'Base64 编码 (UTF-8)',
    labelEn: 'Base64 Encode (UTF-8)',
    run: (s) => {
      const bytes = new TextEncoder().encode(s)
      let bin = ''
      bytes.forEach((b) => (bin += String.fromCharCode(b)))
      return btoa(bin)
    },
  },
  {
    id: 'json-format',
    labelZh: 'JSON 格式化 (2 空格)',
    labelEn: 'JSON Format (2 spaces)',
    run: (s) => JSON.stringify(JSON.parse(s), null, 2),
  },
  {
    id: 'json-minify',
    labelZh: 'JSON 压缩单行',
    labelEn: 'JSON Minify',
    run: (s) => JSON.stringify(JSON.parse(s)),
  },
  {
    id: 'json-sort-keys',
    labelZh: 'JSON 键名递归排序',
    labelEn: 'JSON Sort Keys',
    run: (s) => JSON.stringify(sortJsonKeysDeep(JSON.parse(s)), null, 2),
  },
  {
    id: 'yaml-to-json',
    labelZh: 'YAML 转 JSON',
    labelEn: 'YAML → JSON',
    run: (s) => JSON.stringify(yaml.load(s), null, 2),
  },
  {
    id: 'json-to-yaml',
    labelZh: 'JSON 转 YAML',
    labelEn: 'JSON → YAML',
    run: (s) => yaml.dump(JSON.parse(s), { indent: 2, lineWidth: 100 }),
  },
  {
    id: 'trim-empty-lines',
    labelZh: '去除首尾空白与空行',
    labelEn: 'Trim & Drop Empty Lines',
    run: (s) =>
      s
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\n'),
  },
  {
    id: 'dedupe-lines',
    labelZh: '按行去重（保序）',
    labelEn: 'Dedupe Lines',
    run: (s) => {
      const seen = new Set<string>()
      return s
        .replace(/\r\n/g, '\n')
        .split('\n')
        .filter((l) => {
          if (seen.has(l)) return false
          seen.add(l)
          return true
        })
        .join('\n')
    },
  },
  {
    id: 'sort-lines',
    labelZh: '按行升序排序 (A→Z)',
    labelEn: 'Sort Lines (A→Z)',
    run: (s) =>
      s
        .replace(/\r\n/g, '\n')
        .split('\n')
        .sort((a, b) => a.localeCompare(b))
        .join('\n'),
  },
  {
    id: 'mask-sensitive',
    labelZh: '敏感信息智能脱敏',
    labelEn: 'Mask Sensitive Info',
    run: (s) =>
      maskSensitiveText(s, {
        mobile: true,
        idcard: true,
        uscc: true,
        email: true,
        bank: true,
      }).output,
  },
  {
    id: 'html-escape',
    labelZh: 'HTML 实体转义',
    labelEn: 'HTML Escape',
    run: (s) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;'),
  },
  {
    id: 'html-unescape',
    labelZh: 'HTML 实体反转义',
    labelEn: 'HTML Unescape',
    run: (s) => {
      const ta = document.createElement('textarea')
      ta.innerHTML = s
      return ta.value
    },
  },
  {
    id: 'uppercase',
    labelZh: '转为大写',
    labelEn: 'UPPERCASE',
    run: (s) => s.toUpperCase(),
  },
  {
    id: 'lowercase',
    labelZh: '转为小写',
    labelEn: 'lowercase',
    run: (s) => s.toLowerCase(),
  },
  {
    id: 'sha256-hash',
    labelZh: 'SHA-256 哈希摘要',
    labelEn: 'SHA-256 Hash',
    run: async (s) => {
      const bytes = new TextEncoder().encode(s)
      const buf = await crypto.subtle.digest('SHA-256', bytes)
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
    },
  },
]

const OPS_MAP = Object.fromEntries(PIPELINE_OPS.map((o) => [o.id, o])) as Record<
  PipelineOpId,
  PipelineOpDef
>

const PIPELINE_TEMPLATES: Array<{
  id: string
  nameZh: string
  nameEn: string
  steps: Array<PipelineOpId>
  sample: string
}> = [
  {
    id: 'tpl-url-b64-json',
    nameZh: 'URL 解码 → Base64 解码 → JSON 格式化',
    nameEn: 'URL Decode → Base64 Decode → JSON Format',
    steps: ['url-decode', 'base64-decode', 'json-format'],
    sample: 'eyJldmVudCI6Im9yZGVyLnBhaWQiLCJhbW91bnQiOjEyODAwLCJjdXJyZW5jeSI6IkNOWSJ9',
  },
  {
    id: 'tpl-yaml-min-b64',
    nameZh: 'YAML 转 JSON → JSON 压缩 → Base64 编码',
    nameEn: 'YAML → JSON → Minify → Base64',
    steps: ['yaml-to-json', 'json-minify', 'base64-encode'],
    sample: 'service: toolbox\nversion: 0.1.0\nreplicas: 2\n',
  },
  {
    id: 'tpl-json-sort-sha256',
    nameZh: 'JSON 格式化 → 键排序 → SHA-256 哈希',
    nameEn: 'JSON Format → Sort Keys → SHA-256',
    steps: ['json-format', 'json-sort-keys', 'sha256-hash'],
    sample: '{"z":1,"a":"hello","m":true}',
  },
  {
    id: 'tpl-dedupe-sort-mask',
    nameZh: '文本去重排序 → 敏感信息脱敏',
    nameEn: 'Dedupe & Sort → Mask Sensitive Info',
    steps: ['trim-empty-lines', 'dedupe-lines', 'sort-lines', 'mask-sensitive'],
    sample: '  13800138000 ops@example.com\n13912345678\n13800138000 ops@example.com\n110105199003075617',
  },
]

interface StepExecResult {
  opId: PipelineOpId
  output: string
  error: string
}

export interface PipelineWorkbenchProps {
  appliedPreset: { seq: number; payload: Record<string, unknown> } | null
  onSavePreset: (payload: Record<string, unknown>) => void
  onShareSnippet: (draft: { title: string; content: string; language: string }) => void
}

export function PipelineWorkbench({
  appliedPreset,
  onSavePreset,
  onShareSnippet,
}: PipelineWorkbenchProps) {
  const { locale, t } = useI18n()
  const [input, setInput] = useState(PIPELINE_TEMPLATES[0].sample)
  const [steps, setSteps] = useState<Array<PipelineOpId>>(PIPELINE_TEMPLATES[0].steps)
  const [nextOp, setNextOp] = useState<PipelineOpId>('json-format')
  const [results, setResults] = useState<Array<StepExecResult>>([])
  const [expandedStep, setExpandedStep] = useState<number | null>(null)

  useEffect(() => {
    if (!appliedPreset) return
    const p = appliedPreset.payload
    if (Array.isArray(p.steps)) {
      const valid = p.steps.filter(
        (s): s is PipelineOpId => typeof s === 'string' && s in OPS_MAP,
      )
      if (valid.length > 0) setSteps(valid)
    }
    if (typeof p.sample === 'string') setInput(p.sample)
  }, [appliedPreset])

  useEffect(() => {
    let cancelled = false
    async function execute() {
      const out: Array<StepExecResult> = []
      let cur = input
      let broken = false
      for (const opId of steps) {
        if (broken) {
          out.push({ opId, output: '', error: t('前置步骤失败，已跳过', 'Skipped due to earlier error') })
          continue
        }
        try {
          const next = await OPS_MAP[opId].run(cur)
          out.push({ opId, output: next, error: '' })
          cur = next
        } catch (e) {
          broken = true
          out.push({
            opId,
            output: '',
            error: (e as Error).message || t('转换失败', 'Transform failed'),
          })
        }
      }
      if (!cancelled) setResults(out)
    }
    void execute()
    return () => {
      cancelled = true
    }
  }, [input, steps, t])

  const finalOutput = useMemo(() => {
    if (results.length === 0) return input
    const last = results[results.length - 1]
    return last.error ? '' : last.output
  }, [results, input])

  const moveStep = (idx: number, delta: -1 | 1) => {
    setSteps((prev) => {
      const target = idx + delta
      if (target < 0 || target >= prev.length) return prev
      const copy = [...prev]
      ;[copy[idx], copy[target]] = [copy[target], copy[idx]]
      return copy
    })
  }

  return (
    <div className="space-y-4">
      <ToolBlock
        title={
          <span className="inline-flex items-center gap-1.5">
            <Workflow className="h-4 w-4 text-[var(--primary-text)]" />
            {t('高频一键管道模板', 'Built-in Pipeline Templates')}
          </span>
        }
        extra={
          <div className="flex flex-wrap items-center gap-1.5">
            <ActionBtn
              onClick={() => onSavePreset({ steps, sample: input })}
            >
              <Save className="h-3.5 w-3.5" />
              <span>{t('保存配方为预设', 'Save Recipe')}</span>
            </ActionBtn>
            <CopyBtn text={finalOutput} label={t('复制最终结果', 'Copy Final')} />
            <ActionBtn
              variant="primary"
              disabled={!finalOutput}
              onClick={() =>
                onShareSnippet({
                  title: t('链式管道处理结果', 'Pipeline Output'),
                  content: finalOutput,
                  language: 'plaintext',
                })
              }
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{t('分享结果片段', 'Share')}</span>
            </ActionBtn>
          </div>
        }
      >
        <div className="flex flex-wrap gap-2">
          {PIPELINE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                setSteps(tpl.steps)
                setInput(tpl.sample)
              }}
              className="shrink-0 whitespace-nowrap rounded-xl bg-[var(--fill)] px-3 py-1.5 text-xs font-medium text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)] transition-colors"
            >
              {locale === 'zh' ? tpl.nameZh : tpl.nameEn}
            </button>
          ))}
        </div>
      </ToolBlock>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <ToolBlock title={t('初始输入', 'Initial Input')} className="lg:col-span-4">
          <textarea
            rows={14}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t('在此输入初始文本、编码串、JSON 或 YAML...', 'Paste initial text, payload, JSON, or YAML...')}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>

        <ToolBlock
          title={`${t('串联步骤', 'Pipeline Steps')} (${steps.length})`}
          className="lg:col-span-4"
        >
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <AppSelect
                  value={nextOp}
                  onValueChange={(v) => setNextOp(v as PipelineOpId)}
                  options={PIPELINE_OPS.map((o) => ({
                    value: o.id,
                    label: locale === 'zh' ? o.labelZh : o.labelEn,
                  }))}
                />
              </div>
              <ActionBtn
                variant="primary"
                onClick={() => setSteps((prev) => [...prev, nextOp])}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('添加', 'Add')}</span>
              </ActionBtn>
            </div>

            {steps.length === 0 ? (
              <div className="rounded-xl bg-[var(--block-2)] py-8 text-center text-xs text-[var(--text-3)]">
                {t('请添加至少一个处理步骤', 'Add at least one step')}
              </div>
            ) : (
              <div className="space-y-2">
                {steps.map((opId, idx) => {
                  const res = results[idx]
                  const opDef = OPS_MAP[opId]
                  const isExpanded = expandedStep === idx
                  return (
                    <div
                      key={`${opId}-${idx}`}
                      className="overflow-hidden rounded-xl bg-[var(--block-2)]"
                    >
                      <div className="flex items-center justify-between gap-2 px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setExpandedStep(isExpanded ? null : idx)}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                          )}
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[11px] font-semibold tabular-nums text-[var(--primary-text)]">
                            {idx + 1}
                          </span>
                          <span className="truncate text-xs font-medium text-[var(--text)]">
                            {locale === 'zh' ? opDef.labelZh : opDef.labelEn}
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveStep(idx, -1)}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-2)] tb-hover-fill disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === steps.length - 1}
                            onClick={() => moveStep(idx, 1)}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-2)] tb-hover-fill disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-2)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {res?.error && (
                        <div className="bg-[var(--danger-soft)] px-3 py-1.5 font-mono text-[11px] text-[var(--danger-text)]">
                          {res.error}
                        </div>
                      )}

                      {isExpanded && res && !res.error && (
                        <div className="border-t border-[var(--separator)] px-3 py-2">
                          <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--text-3)]">
                            <span>{t('此步骤中间输出', 'Intermediate Output')}</span>
                            <CopyBtn text={res.output} label="" />
                          </div>
                          <pre className="max-h-36 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-[var(--text-2)]">
                            {res.output}
                          </pre>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </ToolBlock>

        <ToolBlock
          title={t('最终输出', 'Final Output')}
          extra={<CopyBtn text={finalOutput} />}
          className="lg:col-span-4"
        >
          <textarea
            readOnly
            rows={14}
            value={finalOutput}
            placeholder={t('执行结果将实时显示在此处...', 'Final result appears here...')}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
      </div>
    </div>
  )
}
