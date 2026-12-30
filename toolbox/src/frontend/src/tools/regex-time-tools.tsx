import { useEffect, useMemo, useState } from 'react'
import { Clock, RefreshCw } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ActionBtn, CopyBtn, SegmentedTabs, ToolBlock } from '@/tools/tool-ui'
import { useI18n } from '@/lib/i18n'
import type { ToolRuntimeContext } from '@/lib/types'

// ============================================================
// 10. 正则表达式实时测试与高亮匹配
// ============================================================
const REGEX_CHEATSHEET = [
  { labelZh: '手机号', labelEn: 'CN Mobile', pattern: '1[3-9]\\d{9}', flags: 'g', sample: '客服 13800138000 / 备用 18612345678' },
  { labelZh: '电子邮箱', labelEn: 'Email', pattern: '[\\w.+-]+@[\\w-]+\\.[\\w.-]+', flags: 'gi', sample: 'Contact dev@example.com or ops.team@company.org' },
  { labelZh: 'URL 链接', labelEn: 'URL', pattern: 'https?:\\/\\/[\\w.-]+(?::\\d+)?(?:\\/[^\\s]*)?', flags: 'gi', sample: 'Visit https://api.example.com:8443/v1/health or http://localhost:3000' },
  { labelZh: '日期 YYYY-MM-DD', labelEn: 'ISO Date', pattern: '(?<year>\\d{4})-(?<month>0[1-9]|1[0-2])-(?<day>0[1-9]|[12]\\d|3[01])', flags: 'g', sample: 'Release dates: 2026-03-15 and 2026-12-29' },
  { labelZh: 'IPv4 地址', labelEn: 'IPv4', pattern: '\\b(?:(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)\\b', flags: 'g', sample: 'Nodes: 10.0.0.1, 192.168.1.254, invalid 999.1.1.1' },
]

interface RegexMatchInfo {
  index: number
  text: string
  groups: Array<string | undefined>
  named: Record<string, string>
}

export function RegexTesterTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { locale, t } = useI18n()
  const [pattern, setPattern] = useState('(?<year>\\d{4})-(?<month>\\d{2})-(?<day>\\d{2})')
  const [flags, setFlags] = useState('gm')
  const [sample, setSample] = useState('发布日期：2026-03-15\n截止日期：2026-12-29\n备份归档：2027-01-01')
  const [replacement, setReplacement] = useState('$<year>/$<month>/$<day>')

  useEffect(() => {
    ctx.registerPresetExtractor(() => ({ pattern, flags, sample }))
    return () => ctx.registerPresetExtractor(null)
  }, [ctx, pattern, flags, sample])

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.pattern === 'string') setPattern(p.pattern)
    if (typeof p.flags === 'string') setFlags(p.flags)
    if (typeof p.sample === 'string') setSample(p.sample)
  }, [ctx.appliedPreset])

  const toggleFlag = (f: string) => {
    setFlags((cur) => (cur.includes(f) ? cur.replace(f, '') : cur + f))
  }

  const evalResult = useMemo(() => {
    if (!pattern) return { matches: [] as Array<RegexMatchInfo>, error: '', replaced: sample, segments: [{ text: sample, hit: false }] }
    try {
      const re = new RegExp(pattern, flags)
      const matches: Array<RegexMatchInfo> = []
      const segments: Array<{ text: string; hit: boolean }> = []

      if (flags.includes('g')) {
        let lastIdx = 0
        let m: RegExpExecArray | null
        let guard = 0
        while ((m = re.exec(sample)) !== null && guard < 1000) {
          guard++
          if (m.index > lastIdx) {
            segments.push({ text: sample.slice(lastIdx, m.index), hit: false })
          }
          segments.push({ text: m[0], hit: true })
          matches.push({
            index: m.index,
            text: m[0],
            groups: m.slice(1),
            named: m.groups ? { ...m.groups } : {},
          })
          lastIdx = m.index + m[0].length
          if (m[0].length === 0) re.lastIndex++
        }
        if (lastIdx < sample.length) {
          segments.push({ text: sample.slice(lastIdx), hit: false })
        }
      } else {
        const m = re.exec(sample)
        if (m) {
          if (m.index > 0) segments.push({ text: sample.slice(0, m.index), hit: false })
          segments.push({ text: m[0], hit: true })
          if (m.index + m[0].length < sample.length) {
            segments.push({ text: sample.slice(m.index + m[0].length), hit: false })
          }
          matches.push({
            index: m.index,
            text: m[0],
            groups: m.slice(1),
            named: m.groups ? { ...m.groups } : {},
          })
        } else {
          segments.push({ text: sample, hit: false })
        }
      }

      const replaced = sample.replace(new RegExp(pattern, flags), replacement)
      return { matches, error: '', replaced, segments }
    } catch (e) {
      return {
        matches: [] as Array<RegexMatchInfo>,
        error: (e as Error).message,
        replaced: '',
        segments: [{ text: sample, hit: false }],
      }
    }
  }, [pattern, flags, sample, replacement])

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('正则表达式', 'Regular Expression')}
        extra={
          <div className="flex flex-wrap items-center gap-1.5">
            {REGEX_CHEATSHEET.map((item) => (
              <button
                key={item.labelEn}
                type="button"
                onClick={() => {
                  setPattern(item.pattern)
                  setFlags(item.flags)
                  setSample(item.sample)
                }}
                className="h-7 shrink-0 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
              >
                {locale === 'zh' ? item.labelZh : item.labelEn}
              </button>
            ))}
          </div>
        }
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="font-mono text-sm text-[var(--text-3)]">/</span>
            <input
              type="text"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              placeholder={t('输入正则表达式...', 'Enter regex pattern...')}
              className="tb-input flex-1 font-mono text-xs"
            />
            <span className="font-mono text-sm text-[var(--text-3)]">/{flags}</span>
          </div>
          <div className="flex items-center gap-1">
            {(['g', 'i', 'm', 's', 'u'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => toggleFlag(f)}
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-semibold transition-colors ${
                  flags.includes(f)
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {f}
              </button>
            ))}
            <CopyBtn text={`/${pattern}/${flags}`} />
          </div>
        </div>
        {evalResult.error && (
          <div className="mt-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 font-mono text-xs text-[var(--danger-text)]">
            {evalResult.error}
          </div>
        )}
      </ToolBlock>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ToolBlock title={t('测试文本', 'Test String')}>
          <textarea
            rows={8}
            value={sample}
            onChange={(e) => setSample(e.target.value)}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>

        <ToolBlock
          title={t('高亮匹配预览', 'Match Highlights')}
          extra={
            <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--primary-text)]">
              {evalResult.matches.length} {t('处匹配', 'matches')}
            </span>
          }
        >
          <div className="min-h-[168px] whitespace-pre-wrap break-all rounded-xl bg-[var(--block-2)] p-3 font-mono text-xs leading-relaxed text-[var(--text)]">
            {evalResult.segments.map((seg, i) =>
              seg.hit ? (
                <mark
                  key={i}
                  className="rounded bg-[var(--primary-soft)] px-0.5 text-[var(--primary-text)] font-semibold"
                >
                  {seg.text || '∅'}
                </mark>
              ) : (
                <span key={i}>{seg.text}</span>
              ),
            )}
          </div>
        </ToolBlock>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ToolBlock title={t('捕获组明细', 'Capture Groups')}>
          {evalResult.matches.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--text-3)]">
              {t('暂无匹配项', 'No matches')}
            </div>
          ) : (
            <div className="max-h-60 overflow-auto rounded-xl bg-[var(--block-2)] divide-y divide-[var(--separator)]">
              {evalResult.matches.map((m, idx) => (
                <div key={idx} className="space-y-1 px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[var(--primary-text)]">
                      #{idx + 1} · {m.text}
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                      index {m.index}
                    </span>
                  </div>
                  {(m.groups.length > 0 || Object.keys(m.named).length > 0) && (
                    <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                      {m.groups.map((g, gi) => (
                        <span
                          key={gi}
                          className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[var(--text-2)]"
                        >
                          ${gi + 1}: {g ?? 'undefined'}
                        </span>
                      ))}
                      {Object.entries(m.named).map(([k, v]) => (
                        <span
                          key={k}
                          className="rounded bg-[var(--info-soft)] px-1.5 py-0.5 text-[var(--info-text)]"
                        >
                          {k}: {v}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </ToolBlock>

        <ToolBlock
          title={t('替换预览', 'Replace Preview')}
          extra={<CopyBtn text={evalResult.replaced} />}
        >
          <input
            type="text"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            placeholder={t('替换模板，如 $1 或 $<name>', 'Replacement template, e.g. $1 or $<name>')}
            className="tb-input mb-2.5 font-mono text-xs"
          />
          <textarea
            readOnly
            rows={5}
            value={evalResult.replaced}
            className="tb-textarea font-mono text-xs leading-relaxed"
          />
        </ToolBlock>
      </div>
    </div>
  )
}

// ============================================================
// 11. Cron 表达式解析与未来 10 次触发时间预览 (支持 5/6 段)
// ============================================================
function parseCronPart(part: string, min: number, max: number): Set<number> | null {
  const result = new Set<number>()
  for (const seg of part.split(',')) {
    const trimmed = seg.trim()
    if (!trimmed) return null
    const [rangePart, stepPart] = trimmed.split('/')
    const step = stepPart !== undefined ? Number(stepPart) : 1
    if (!Number.isInteger(step) || step <= 0) return null

    let start = min
    let end = max
    if (rangePart !== '*' && rangePart !== '?') {
      if (rangePart.includes('-')) {
        const [a, b] = rangePart.split('-').map(Number)
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < min || b > max || a > b) {
          return null
        }
        start = a
        end = b
      } else {
        const n = Number(rangePart)
        if (!Number.isInteger(n) || n < min || n > max) return null
        start = n
        end = stepPart !== undefined ? max : n
      }
    }
    for (let v = start; v <= end; v += step) {
      result.add(v === 7 && max === 7 ? 0 : v)
    }
  }
  return result.size > 0 ? result : null
}

function computeNextCronRuns(expr: string, mode: '5' | '6', count = 10): { runs: Array<Date>; error: string } {
  const parts = expr.trim().split(/\s+/).filter(Boolean)
  const expected = mode === '6' ? 6 : 5
  if (parts.length !== expected) {
    return {
      runs: [],
      error: `Expected ${expected} fields (${mode === '6' ? 'sec min hour dom mon dow' : 'min hour dom mon dow'}), got ${parts.length}`,
    }
  }
  const [secRaw, minRaw, hourRaw, domRaw, monRaw, dowRaw] =
    mode === '6' ? parts : ['0', ...parts]

  const secs = parseCronPart(secRaw, 0, 59)
  const mins = parseCronPart(minRaw, 0, 59)
  const hours = parseCronPart(hourRaw, 0, 23)
  const doms = parseCronPart(domRaw, 1, 31)
  const mons = parseCronPart(monRaw, 1, 12)
  const dows = parseCronPart(dowRaw, 0, 7)

  if (!secs || !mins || !hours || !doms || !mons || !dows) {
    return { runs: [], error: 'Invalid Cron field syntax or out-of-range value' }
  }

  const domWild = domRaw === '*' || domRaw === '?'
  const dowWild = dowRaw === '*' || dowRaw === '?'
  const runs: Array<Date> = []
  const cursor = new Date()
  cursor.setMilliseconds(0)
  cursor.setSeconds(cursor.getSeconds() + 1)

  const maxLimit = Date.now() + 366 * 24 * 3600 * 1000 * 2
  let iter = 0
  while (runs.length < count && cursor.getTime() < maxLimit && iter < 500_000) {
    iter++
    if (!mons.has(cursor.getMonth() + 1)) {
      cursor.setMonth(cursor.getMonth() + 1, 1)
      cursor.setHours(0, 0, 0, 0)
      continue
    }
    const domMatch = doms.has(cursor.getDate())
    const dowMatch = dows.has(cursor.getDay())
    const dayOk =
      domWild && dowWild
        ? true
        : domWild
          ? dowMatch
          : dowWild
            ? domMatch
            : domMatch || dowMatch
    if (!dayOk) {
      cursor.setDate(cursor.getDate() + 1)
      cursor.setHours(0, 0, 0, 0)
      continue
    }
    if (!hours.has(cursor.getHours())) {
      cursor.setHours(cursor.getHours() + 1, 0, 0, 0)
      continue
    }
    if (!mins.has(cursor.getMinutes())) {
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0)
      continue
    }
    if (!secs.has(cursor.getSeconds())) {
      cursor.setSeconds(cursor.getSeconds() + 1, 0)
      continue
    }
    runs.push(new Date(cursor.getTime()))
    cursor.setSeconds(cursor.getSeconds() + (mode === '6' ? 1 : 60))
  }

  return { runs, error: '' }
}

const CRON_EXAMPLES = [
  { labelZh: '每 5 分钟', labelEn: 'Every 5 min', expr: '*/5 * * * *', mode: '5' as const },
  { labelZh: '工作日 09:30', labelEn: 'Workdays 09:30', expr: '30 9 * * 1-5', mode: '5' as const },
  { labelZh: '每日凌晨 02:00', labelEn: 'Daily 02:00', expr: '0 2 * * *', mode: '5' as const },
  { labelZh: '每月 1 号 00:00', labelEn: 'Monthly 1st', expr: '0 0 1 * *', mode: '5' as const },
  { labelZh: '每 30 秒 (6段)', labelEn: 'Every 30s (6-field)', expr: '*/30 * * * * *', mode: '6' as const },
]

export function CronParserTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { locale, t } = useI18n()
  const [mode, setMode] = useState<'5' | '6'>('5')
  const [expression, setExpression] = useState('30 9 * * 1-5')

  useEffect(() => {
    ctx.registerPresetExtractor(() => ({ expression, mode }))
    return () => ctx.registerPresetExtractor(null)
  }, [ctx, expression, mode])

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.expression === 'string') setExpression(p.expression)
    if (p.mode === '5' || p.mode === '6') setMode(p.mode)
  }, [ctx.appliedPreset])

  const parsed = useMemo(() => computeNextCronRuns(expression, mode, 10), [expression, mode])
  const fieldLabels =
    mode === '6'
      ? [t('秒', 'Sec'), t('分', 'Min'), t('时', 'Hour'), t('日', 'Day'), t('月', 'Mon'), t('周', 'DOW')]
      : [t('分', 'Min'), t('时', 'Hour'), t('日', 'Day'), t('月', 'Mon'), t('周', 'DOW')]
  const tokens = expression.trim().split(/\s+/).filter(Boolean)

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('Cron 表达式', 'Cron Expression')}
        extra={
          <SegmentedTabs
            value={mode}
            onChange={(m) => {
              setMode(m)
              const cur = expression.trim().split(/\s+/)
              if (m === '6' && cur.length === 5) setExpression(`0 ${expression.trim()}`)
              if (m === '5' && cur.length === 6) setExpression(cur.slice(1).join(' '))
            }}
            options={[
              { value: '5', label: t('5 段标准', '5-Field Standard') },
              { value: '6', label: t('6 段含秒', '6-Field Quartz/Sec') },
            ]}
          />
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
              className="tb-input flex-1 font-mono text-sm font-medium tracking-wider"
            />
            <CopyBtn text={expression} />
          </div>

          <div className="grid grid-cols-5 gap-2 sm:grid-cols-6">
            {fieldLabels.map((lbl, idx) => (
              <div
                key={lbl}
                className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-center"
              >
                <div className="font-mono text-sm font-semibold text-[var(--primary-text)]">
                  {tokens[idx] ?? '—'}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-3)]">{lbl}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {CRON_EXAMPLES.map((ex) => (
              <button
                key={ex.labelEn}
                type="button"
                onClick={() => {
                  setMode(ex.mode)
                  setExpression(ex.expr)
                }}
                className="h-7 shrink-0 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
              >
                {locale === 'zh' ? ex.labelZh : ex.labelEn}
              </button>
            ))}
          </div>

          {parsed.error && (
            <div className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
              {parsed.error}
            </div>
          )}
        </div>
      </ToolBlock>

      <ToolBlock title={t('未来 10 次触发时间预览', 'Next 10 Trigger Times')}>
        {parsed.runs.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-3)]">
            {t('请输入有效的 Cron 表达式', 'Enter a valid Cron expression')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
            {parsed.runs.map((dt, idx) => (
              <div
                key={dt.getTime()}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[11px] font-semibold tabular-nums text-[var(--primary-text)]">
                    {idx + 1}
                  </span>
                  <span className="font-mono font-medium tabular-nums text-[var(--text)]">
                    {dt.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', {
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                      hour12: false,
                    })}
                  </span>
                </div>
                <span className="text-[var(--text-3)]">
                  {dt.toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US', {
                    weekday: 'short',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </ToolBlock>
    </div>
  )
}

// ============================================================
// 12. 时间戳与多时区日期互转
// ============================================================
const TIMEZONES = [
  { id: 'UTC', label: 'UTC (GMT+0)' },
  { id: 'Asia/Shanghai', label: 'Asia/Shanghai (CST +8)' },
  { id: 'Asia/Tokyo', label: 'Asia/Tokyo (JST +9)' },
  { id: 'Europe/London', label: 'Europe/London' },
  { id: 'America/New_York', label: 'America/New_York' },
  { id: 'America/Los_Angeles', label: 'America/Los_Angeles' },
]

export function TimestampConverterTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { locale, t } = useI18n()
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [inputTs, setInputTs] = useState(() => String(Math.floor(Date.now() / 1000)))
  const [dateInput, setDateInput] = useState(() => {
    const d = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  })

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.input === 'string') setInputTs(p.input)
  }, [ctx.appliedPreset])

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const targetDate = useMemo(() => {
    const raw = inputTs.trim()
    if (!raw) return null
    const num = Number(raw)
    if (Number.isFinite(num)) {
      const ms = Math.abs(num) < 1e11 ? num * 1000 : num
      const d = new Date(ms)
      return Number.isNaN(d.getTime()) ? null : d
    }
    const d = new Date(raw)
    return Number.isNaN(d.getTime()) ? null : d
  }, [inputTs])

  const relativeText = useMemo(() => {
    if (!targetDate) return ''
    const diffSec = Math.round((targetDate.getTime() - nowMs) / 1000)
    const abs = Math.abs(diffSec)
    const suffix = diffSec >= 0 ? t('后', 'from now') : t('前', 'ago')
    if (abs < 60) return `${abs} ${t('秒', 's')} ${suffix}`
    if (abs < 3600) return `${Math.round(abs / 60)} ${t('分钟', 'min')} ${suffix}`
    if (abs < 86400) return `${Math.round(abs / 3600)} ${t('小时', 'h')} ${suffix}`
    return `${Math.round(abs / 86400)} ${t('天', 'd')} ${suffix}`
  }, [targetDate, nowMs, t])

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('当前实时时间戳', 'Current Live Timestamp')}
        extra={
          <ActionBtn
            onClick={() => setInputTs(String(Math.floor(Date.now() / 1000)))}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{t('填入当前时间', 'Use Now')}</span>
          </ActionBtn>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] text-[var(--text-3)]">{t('Unix 秒 (s)', 'Unix Seconds')}</div>
              <div className="mt-0.5 truncate font-mono text-base font-semibold tabular-nums text-[var(--text)]">
                {Math.floor(nowMs / 1000)}
              </div>
            </div>
            <CopyBtn text={String(Math.floor(nowMs / 1000))} />
          </div>
          <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] text-[var(--text-3)]">{t('Unix 毫秒 (ms)', 'Unix Milliseconds')}</div>
              <div className="mt-0.5 truncate font-mono text-base font-semibold tabular-nums text-[var(--text)]">
                {nowMs}
              </div>
            </div>
            <CopyBtn text={String(nowMs)} />
          </div>
        </div>
      </ToolBlock>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ToolBlock title={t('时间戳 / ISO 输入', 'Timestamp / ISO Input')}>
          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs text-[var(--text-2)]">
                {t('输入秒、毫秒时间戳或 ISO 8601 字符串', 'Enter seconds, milliseconds, or ISO string')}
              </label>
              <input
                type="text"
                value={inputTs}
                onChange={(e) => setInputTs(e.target.value)}
                className="tb-input font-mono"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs text-[var(--text-2)]">
                {t('或选择日期时间反查时间戳', 'Or pick a date & time')}
              </label>
              <input
                type="datetime-local"
                value={dateInput}
                onChange={(e) => {
                  setDateInput(e.target.value)
                  const d = new Date(e.target.value)
                  if (!Number.isNaN(d.getTime())) {
                    setInputTs(String(Math.floor(d.getTime() / 1000)))
                  }
                }}
                className="tb-input"
              />
            </div>
            {targetDate && (
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-3)]">ISO 8601 / RFC 3339</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[var(--text)]">{targetDate.toISOString()}</span>
                    <CopyBtn text={targetDate.toISOString()} label="" />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-3)]">{t('秒 / 毫秒', 'Sec / Ms')}</span>
                  <span className="font-mono tabular-nums text-[var(--text)]">
                    {Math.floor(targetDate.getTime() / 1000)} / {targetDate.getTime()}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-3)]">{t('相对当前', 'Relative')}</span>
                  <span className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)]">
                    <Clock className="h-3 w-3" />
                    {relativeText}
                  </span>
                </div>
              </div>
            )}
          </div>
        </ToolBlock>

        <ToolBlock title={t('多时区对照表', 'Multi-Timezone View')}>
          {!targetDate ? (
            <div className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('无法解析输入的时间戳', 'Invalid timestamp')}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {TIMEZONES.map((tz) => {
                const formatted = new Intl.DateTimeFormat(
                  locale === 'zh' ? 'zh-CN' : 'en-US',
                  {
                    timeZone: tz.id,
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: false,
                  },
                ).format(targetDate)
                return (
                  <div
                    key={tz.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <span className="text-[var(--text-2)]">{tz.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {formatted}
                      </span>
                      <CopyBtn text={formatted} label="" />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </ToolBlock>
      </div>
    </div>
  )
}

// ============================================================
// 13. 字数/行数/字节统计与大小写转换
// ============================================================
function splitIdentifierWords(raw: string): Array<string> {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-.\/]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

export function TextStatsCaseTool() {
  const { t } = useI18n()
  const [text, setText] = useState('userProfileSettings_v2\nHello Toolbox 实用工具箱')

  const stats = useMemo(() => {
    const chars = Array.from(text).length
    const noSpace = Array.from(text.replace(/\s+/g, '')).length
    const bytes = new TextEncoder().encode(text).length
    const lines = text ? text.split(/\r\n|\r|\n/).length : 0
    const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length
    const words = (text.trim().match(/[\u4e00-\u9fff]|[A-Za-z0-9_]+/g) || []).length
    return { chars, noSpace, bytes, lines, cjk, words }
  }, [text])

  const firstLine = text.split(/\r?\n/)[0] || ''
  const conversions = useMemo(() => {
    const words = splitIdentifierWords(firstLine)
    const lower = words.map((w) => w.toLowerCase())
    const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : '')
    return [
      { label: 'camelCase', value: lower.map((w, i) => (i === 0 ? w : cap(w))).join('') },
      { label: 'PascalCase', value: words.map(cap).join('') },
      { label: 'snake_case', value: lower.join('_') },
      { label: 'SCREAMING_SNAKE_CASE', value: lower.join('_').toUpperCase() },
      { label: 'kebab-case', value: lower.join('-') },
      { label: 'dot.case', value: lower.join('.') },
      { label: 'Title Case', value: words.map(cap).join(' ') },
      { label: 'Sentence case', value: lower.length ? `${cap(lower[0])} ${lower.slice(1).join(' ')}`.trim() : '' },
      { label: 'UPPERCASE', value: text.toUpperCase() },
      { label: 'lowercase', value: text.toLowerCase() },
    ]
  }, [firstLine, text])

  const [caseScope, setCaseScope] = useState<'first' | 'all'>('first')

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          [t('字符数', 'Characters'), stats.chars],
          [t('不含空白', 'No Spaces'), stats.noSpace],
          [t('词 / 字数', 'Words'), stats.words],
          [t('中文字符', 'CJK Chars'), stats.cjk],
          [t('行数', 'Lines'), stats.lines],
          [t('UTF-8 字节', 'UTF-8 Bytes'), stats.bytes],
        ].map(([label, val]) => (
          <ToolBlock key={String(label)} className="!p-3.5">
            <div className="text-[11px] text-[var(--text-3)]">{label}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--text)]">
              {val}
            </div>
          </ToolBlock>
        ))}
      </div>

      <ToolBlock
        title={t('输入文本或变量名', 'Input Text or Identifier')}
        extra={
          <div className="w-40">
            <AppSelect
              value={caseScope}
              onValueChange={(v) => setCaseScope(v as 'first' | 'all')}
              options={[
                { value: 'first', label: t('命名转换：首行', 'Case: First Line') },
                { value: 'all', label: t('命名转换：逐行', 'Case: All Lines') },
              ]}
            />
          </div>
        }
      >
        <textarea
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('输入任意文本进行统计与大小写风格转换...', 'Enter text to count & transform...')}
          className="tb-textarea font-mono text-xs leading-relaxed"
        />
      </ToolBlock>

      <ToolBlock title={t('多风格大小写 / 命名转换', 'Case Conversions')}>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {conversions.map((item) => {
            const val =
              caseScope === 'all' &&
              item.label !== 'UPPERCASE' &&
              item.label !== 'lowercase'
                ? text
                    .split(/\r?\n/)
                    .map((ln) => {
                      const ws = splitIdentifierWords(ln)
                      const lw = ws.map((w) => w.toLowerCase())
                      const cap = (w: string) =>
                        w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''
                      switch (item.label) {
                        case 'camelCase':
                          return lw.map((w, i) => (i === 0 ? w : cap(w))).join('')
                        case 'PascalCase':
                          return ws.map(cap).join('')
                        case 'snake_case':
                          return lw.join('_')
                        case 'SCREAMING_SNAKE_CASE':
                          return lw.join('_').toUpperCase()
                        case 'kebab-case':
                          return lw.join('-')
                        case 'dot.case':
                          return lw.join('.')
                        case 'Title Case':
                          return ws.map(cap).join(' ')
                        default:
                          return lw.length
                            ? `${cap(lw[0])} ${lw.slice(1).join(' ')}`.trim()
                            : ''
                      }
                    })
                    .join('\n')
                : item.value

            return (
              <div
                key={item.label}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] text-[var(--text-3)]">{item.label}</div>
                  <div className="truncate font-mono text-xs font-medium text-[var(--text)]">
                    {val || '—'}
                  </div>
                </div>
                <CopyBtn text={val} label="" />
              </div>
            )
          })}
        </div>
      </ToolBlock>
    </div>
  )
}
