import { useEffect, useState } from 'react'
import { CheckCircle2, Play, XCircle } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { EnvBadge } from '@/components/StatusBadge'
import { api, ApiError } from '@/lib/api'
import { stableBucket } from '@/lib/evaluator'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type { EnvKey, EvaluationResult, FlagRecord } from '@/lib/types'

interface SimulatorDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  envKey: EnvKey
  flags: FlagRecord[]
  initialFlagKey?: string
}

export function SimulatorDrawer({
  open,
  onOpenChange,
  envKey,
  flags,
  initialFlagKey,
}: SimulatorDrawerProps) {
  const t = useT()
  const [flagKey, setFlagKey] = useState(initialFlagKey || '')
  const [subjectKey, setSubjectKey] = useState('user-alpha-01')
  const [attrsJson, setAttrsJson] = useState(
    '{\n  "region": "cn",\n  "plan": "pro",\n  "orders_count": 25\n}',
  )
  const [atTime, setAtTime] = useState('')
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<EvaluationResult | null>(null)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (open) {
      setErrorMsg('')
      setResult(null)
      if (initialFlagKey) {
        setFlagKey(initialFlagKey)
      } else if (!flagKey && flags[0]) {
        setFlagKey(flags[0].key)
      }
    }
  }, [open, initialFlagKey, flags, flagKey])

  const localBucket =
    flagKey && subjectKey.trim()
      ? stableBucket(envKey, flagKey, subjectKey.trim())
      : null

  const runSim = async () => {
    if (!flagKey) return
    let parsedAttrs: Record<string, unknown> = {}
    if (attrsJson.trim()) {
      try {
        parsedAttrs = JSON.parse(attrsJson)
      } catch {
        setErrorMsg('Invalid JSON in attributes')
        return
      }
    }
    setRunning(true)
    setErrorMsg('')
    try {
      const res = await api.simulateEvaluation({
        envKey,
        flagKey,
        subjectKey: subjectKey.trim(),
        attributes: parsedAttrs,
        at: atTime.trim() || undefined,
      })
      setResult(res.result)
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrorMsg(msg)
      void showToast('error', msg)
    } finally {
      setRunning(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        <span className="inline-flex items-center gap-2">
          <span>{t('simulatorTitle')}</span>
          <EnvBadge env={envKey} />
        </span>
      }
      description={t('simulatorDesc')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text-2)] ff-hover-button"
          >
            {t('close')}
          </button>
          <button
            type="button"
            disabled={running || !flagKey}
            onClick={() => void runSim()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white ff-hover-primary disabled:opacity-50"
          >
            <Play className="size-3.5" />
            {running ? t('loading') : t('runSimulation')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('colFlag')}
          </label>
          <AppSelect
            value={flagKey}
            onValueChange={setFlagKey}
            options={flags.map((f) => ({
              value: f.key,
              label: `${f.name} (${f.key})`,
            }))}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('subjectKeyLabel')}
            </label>
            {localBucket !== null && (
              <span className="font-mono text-[11px] text-[var(--primary-text)] tabular-nums">
                TS SHA-256 Bucket: {localBucket} / 9999
              </span>
            )}
          </div>
          <input
            type="text"
            className="ff-input font-mono"
            value={subjectKey}
            onChange={(e) => setSubjectKey(e.target.value)}
            placeholder={t('subjectKeyPlaceholder')}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('attributesLabel')}
          </label>
          <textarea
            rows={4}
            className="ff-textarea font-mono text-xs"
            value={attrsJson}
            onChange={(e) => setAttrsJson(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('evalTimeLabel')}
          </label>
          <input
            type="text"
            className="ff-input font-mono text-xs"
            value={atTime}
            onChange={(e) => setAtTime(e.target.value)}
            placeholder="2026-12-29T10:00:00Z"
          />
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
            {errorMsg}
          </div>
        )}

        {result && (
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-2)]">
                  {t('simResult')}
                </span>
                <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                  rev #{result.revision} · {result.reason}
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="font-mono text-lg font-bold text-[var(--text)]">
                  {result.variantKey}
                </span>
                <span className="font-mono text-xs text-[var(--text-2)]">
                  value = {JSON.stringify(result.value)}
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-[11px] text-[var(--text-3)] font-mono tabular-nums">
                {result.bucket !== undefined && (
                  <span>
                    {t('simBucket')}: {result.bucket}
                  </span>
                )}
                {result.variantBucket !== undefined && (
                  <span>
                    {t('simVariantBucket')}: {result.variantBucket}
                  </span>
                )}
                {result.failedPrereq && (
                  <span className="text-[var(--danger-text)]">
                    failedPrereq: {result.failedPrereq}
                  </span>
                )}
                {result.bucket !== undefined &&
                  localBucket !== null &&
                  result.bucket === localBucket && (
                    <span className="text-[var(--primary-text)]">
                      ✓ {t('simParityBadge')}
                    </span>
                  )}
              </div>
            </div>

            {result.trace && result.trace.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-2)]">
                  {t('simTrace')}
                </div>
                {result.trace.map((step) => (
                  <div
                    key={step.ruleId}
                    className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {step.matched ? (
                        <CheckCircle2 className="size-4 shrink-0 text-[var(--primary-text)]" />
                      ) : (
                        <XCircle className="size-4 shrink-0 text-[var(--text-3)]" />
                      )}
                      <span className="truncate font-medium">
                        {step.ruleName || step.ruleId}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[var(--text-3)] tabular-nums">
                      {step.reason}
                      {step.bucket !== undefined ? ` (b=${step.bucket})` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
