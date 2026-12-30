import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Copy,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { EnvBadge, StatusBadge } from '@/components/StatusBadge'
import { api, ApiError } from '@/lib/api'
import {
  confirmAction,
  openHostAddTask,
  showToast,
  useBeforeCloseGuard,
} from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  EnvKey,
  FlagRecord,
  Prerequisite,
  RevisionRecord,
  RolloutStep,
  Rule,
  SegmentRecord,
} from '@/lib/types'

interface FlagDetailDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  flag: FlagRecord | null
  envKey: EnvKey
  allFlags: FlagRecord[]
  segments: SegmentRecord[]
  onUpdated: () => void
  onOpenSimulator: (flag: FlagRecord) => void
  onOpenKillSwitch: (flag: FlagRecord) => void
}

export function FlagDetailDrawer({
  open,
  onOpenChange,
  flag,
  envKey,
  allFlags,
  segments,
  onUpdated,
  onOpenSimulator,
  onOpenKillSwitch,
}: FlagDetailDrawerProps) {
  const t = useT()
  const displayFlag = useFrozenSnapshot(flag, open)
  const [innerTab, setInnerTab] = useState<'rules' | 'rollout' | 'meta'>('rules')

  // Editable env state
  const [enabled, setEnabled] = useState(false)
  const [defaultVariant, setDefaultVariant] = useState('false')
  const [offVariant, setOffVariant] = useState('false')
  const [prerequisites, setPrerequisites] = useState<Prerequisite[]>([])
  const [excludedText, setExcludedText] = useState('')
  const [rules, setRules] = useState<Rule[]>([])
  const [summary, setSummary] = useState('')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  // Rollout schedule
  const [rollouts, setRollouts] = useState<RolloutStep[]>([])
  const [revisions, setRevisions] = useState<RevisionRecord[]>([])
  const [draftSteps, setDraftSteps] = useState<
    Array<{ targetPercentage: number; scheduledAt: string; windowEndAt: string }>
  >([])
  const [copyTargetEnv, setCopyTargetEnv] = useState<EnvKey>(
    envKey === 'prod' ? 'staging' : 'prod',
  )

  useBeforeCloseGuard(open && dirty, 'Unsaved rule edits will be discarded')

  useEffect(() => {
    if (!open || !flag) return
    setInnerTab('rules')
    setErrorMsg('')
    setSummary('')
    setDirty(false)
    setEnabled(flag.envState.enabled)
    setDefaultVariant(flag.envState.defaultVariant)
    setOffVariant(flag.envState.offVariant)
    setPrerequisites(flag.envState.prerequisites ?? [])
    setExcludedText((flag.envState.excludedSubjects ?? []).join(', '))
    setRules(flag.envState.rules ?? [])
    setCopyTargetEnv(envKey === 'prod' ? 'staging' : 'prod')
    setDraftSteps([])

    void api
      .getFlag(flag.key, envKey)
      .then((res) => {
        setRollouts(res.rollouts ?? [])
        setRevisions(res.revisions ?? [])
      })
      .catch(() => {})
  }, [open, flag, envKey])

  const variantOptions = (displayFlag?.variants ?? []).map((v) => ({
    value: v.key,
    label: `${v.key} (${String(v.value)})`,
  }))

  const otherFlags = allFlags.filter((f) => f.key !== displayFlag?.key)

  const handleAddRule = () => {
    setDirty(true)
    const id = `r_${Date.now().toString(36)}`
    const defaultServe =
      displayFlag?.type === 'boolean'
        ? 'true'
        : displayFlag?.variants[0]?.key || defaultVariant
    setRules((prev) => [
      ...prev,
      {
        id,
        name: `Rule #${prev.length + 1}`,
        enabled: true,
        percentage: 20,
        serveVariant: defaultServe,
        whitelistSubjects: [],
        segmentKeys: [],
        conditions: [],
      },
    ])
  }

  const moveRule = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta
    if (nextIdx < 0 || nextIdx >= rules.length) return
    setDirty(true)
    setRules((prev) => {
      const copy = [...prev]
      const [item] = copy.splice(index, 1)
      copy.splice(nextIdx, 0, item)
      return copy
    })
  }

  const handleSubmitRules = async () => {
    if (!displayFlag) return
    setSaving(true)
    setErrorMsg('')
    try {
      const excludedSubjects = excludedText
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await api.submitFlagChange(displayFlag.key, {
        envKey,
        enabled,
        defaultVariant,
        offVariant,
        prerequisites: prerequisites.filter((p) => p.flagKey.trim() !== ''),
        excludedSubjects,
        rules,
        summary:
          summary.trim() ||
          `Update ${displayFlag.key} rules in ${envKey}`,
      })
      setDirty(false)
      if (res.published) {
        void showToast('success', `${t('publishNow')} · rev #${res.revision.revision}`)
      } else {
        void showToast(
          'info',
          `${t('submitReview')} · rev #${res.revision.revision}`,
        )
      }
      onUpdated()
      onOpenChange(false)
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrorMsg(msg)
      void showToast('error', msg)
    } finally {
      setSaving(false)
    }
  }

  const fillPresetRollout = () => {
    const base = Date.now()
    const mk = (hoursFromNow: number, pct: number) => ({
      targetPercentage: pct,
      scheduledAt: new Date(base + hoursFromNow * 3600_000).toISOString(),
      windowEndAt: new Date(base + (hoursFromNow + 1) * 3600_000).toISOString(),
    })
    setDraftSteps([mk(1, 5), mk(24, 20), mk(48, 50), mk(72, 100)])
  }

  const handleScheduleRollout = async () => {
    if (!displayFlag || draftSteps.length === 0) return
    setSaving(true)
    setErrorMsg('')
    try {
      const ruleId = rules[rules.length - 1]?.id || 'rollout_default'
      await api.scheduleRollouts(
        displayFlag.key,
        envKey,
        draftSteps.map((s) => ({
          ruleId,
          targetPercentage: s.targetPercentage,
          scheduledAt: s.scheduledAt,
          windowEndAt: s.windowEndAt,
        })),
      )
      void showToast('success', t('scheduleSubmit'))
      setDraftSteps([])
      const fresh = await api.getFlag(displayFlag.key, envKey)
      setRollouts(fresh.rollouts ?? [])
      onUpdated()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrorMsg(msg)
      void showToast('error', msg)
    } finally {
      setSaving(false)
    }
  }

  const handleCancelStep = async (stepId: string) => {
    const ok = await confirmAction({
      title: t('cancel'),
      content: 'Cancel this pending progressive rollout step?',
      okType: 'warning',
    })
    if (!ok) return
    try {
      await api.cancelRollout(stepId)
      if (displayFlag) {
        const fresh = await api.getFlag(displayFlag.key, envKey)
        setRollouts(fresh.rollouts ?? [])
      }
      onUpdated()
    } catch (err) {
      void showToast('error', String(err))
    }
  }

  const handleCopyEnv = async () => {
    if (!displayFlag) return
    const ok = await confirmAction({
      title: t('copyToEnv'),
      content: `Copy rules of "${displayFlag.key}" from ${envKey} to ${copyTargetEnv}? SDK tokens are never copied.`,
      okType: copyTargetEnv === 'prod' ? 'warning' : 'primary',
    })
    if (!ok) return
    try {
      const res = await api.copyEnv(displayFlag.key, envKey, copyTargetEnv)
      void showToast(
        res.published ? 'success' : 'info',
        res.published
          ? `Copied & published to ${copyTargetEnv}`
          : `Copied to ${copyTargetEnv} (pending review)`,
      )
      onUpdated()
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const handleRollback = async (targetRev: number) => {
    if (!displayFlag) return
    const ok = await confirmAction({
      title: t('rollback'),
      content: `Rollback "${displayFlag.key}" in ${envKey} to revision #${targetRev}? This creates a new incrementing revision.`,
      okType: 'warning',
    })
    if (!ok) return
    try {
      await api.rollbackFlag(
        displayFlag.key,
        envKey,
        targetRev,
        `Rollback to revision #${targetRev}`,
      )
      void showToast('success', `Rolled back to rev #${targetRev}`)
      onUpdated()
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof ApiError ? err.message : String(err))
    }
  }

  const handleCreateCleanupTask = async () => {
    if (!displayFlag) return
    const status = await openHostAddTask({
      name: `[清理灰度开关] ${displayFlag.name} (${displayFlag.key})`,
      content: [
        `开关键名：${displayFlag.key}`,
        `当前环境：${envKey}（版本 rev #${displayFlag.envState.currentRevision}）`,
        `计划清理日期：${displayFlag.cleanupDate || '未设置'}`,
        `业务用途：${displayFlag.purpose || displayFlag.description || '—'}`,
        `请移除代码中对该开关的分支判断，并在确认后归档此开关。`,
      ].join('\n'),
      owner: displayFlag.ownerUserid ? [displayFlag.ownerUserid] : undefined,
    })
    if (status === 'unsupported') {
      void showToast('info', '请在工作台宿主内创建清理任务')
    }
  }

  const isProdOrRecovering =
    envKey === 'prod' || Boolean(displayFlag?.envState.killSwitch)

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-2xl"
      title={
        displayFlag ? (
          <span className="inline-flex items-center gap-2">
            <span className="truncate">{displayFlag.name}</span>
            <EnvBadge env={envKey} />
          </span>
        ) : (
          ''
        )
      }
      description={
        displayFlag
          ? `${displayFlag.key} · rev #${displayFlag.envState.currentRevision}`
          : undefined
      }
      footer={
        displayFlag && innerTab === 'rules' ? (
          <>
            <button
              type="button"
              onClick={() => onOpenSimulator(displayFlag)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[13px] font-medium text-[var(--text)] ff-hover-button"
            >
              <Play className="size-3.5" />
              {t('simulate')}
            </button>
            {!displayFlag.envState.killSwitch && (
              <button
                type="button"
                onClick={() => onOpenKillSwitch(displayFlag)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-[13px] font-medium text-[var(--danger-text)]"
              >
                <AlertTriangle className="size-3.5" />
                {t('killSwitch')}
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmitRules()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white ff-hover-primary disabled:opacity-50"
            >
              {saving
                ? t('loading')
                : isProdOrRecovering
                  ? t('submitReview')
                  : t('publishNow')}
            </button>
          </>
        ) : undefined
      }
    >
      {displayFlag && (
        <div className="space-y-4">
          {/* Segmented sub-tabs inside drawer (exact rounded-[12px] p-0.5 + rounded-[10px]) */}
          <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
            {(['rules', 'rollout', 'meta'] as const).map((k) => {
              const label =
                k === 'rules'
                  ? t('rulesTab')
                  : k === 'rollout'
                    ? t('rolloutTab')
                    : t('metaTab')
              const active = innerTab === k
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setInnerTab(k)}
                  className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  {label}
                </button>
              )
            })}
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
              {errorMsg}
            </div>
          )}

          {displayFlag.envState.killSwitch && (
            <div className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
              <strong>{t('statusKilled')}:</strong> {t('killWarning')}
            </div>
          )}

          {innerTab === 'rules' && (
            <div className="space-y-4">
              {/* Toggle + Default / Off variant */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="flex h-8 pointer-coarse:h-10 cursor-pointer items-center gap-2 rounded-lg bg-[var(--fill)] px-3 text-[13px] font-medium">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => {
                      setEnabled(e.target.checked)
                      setDirty(true)
                    }}
                    className="size-4 accent-[var(--brand)]"
                  />
                  <span>{t('enabledSwitch')}</span>
                </label>
                <div className="space-y-1">
                  <span className="block text-[11px] text-[var(--text-3)]">
                    {t('defaultVariant')}
                  </span>
                  <AppSelect
                    value={defaultVariant}
                    onValueChange={(v) => {
                      setDefaultVariant(v)
                      setDirty(true)
                    }}
                    options={variantOptions}
                  />
                </div>
                <div className="space-y-1">
                  <span className="block text-[11px] text-[var(--text-3)]">
                    {t('offVariant')}
                  </span>
                  <AppSelect
                    value={offVariant}
                    onValueChange={(v) => {
                      setOffVariant(v)
                      setDirty(true)
                    }}
                    options={variantOptions}
                  />
                </div>
              </div>

              {/* Prerequisites */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('prerequisitesLabel')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDirty(true)
                      setPrerequisites((prev) => [
                        ...prev,
                        {
                          flagKey: otherFlags[0]?.key || '',
                          requiredVariant: 'true',
                        },
                      ])
                    }}
                    disabled={otherFlags.length === 0}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] disabled:opacity-40"
                  >
                    <Plus className="size-3.5" />
                    {t('addPrerequisite')}
                  </button>
                </div>
                {prerequisites.map((pre, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <AppSelect
                        value={pre.flagKey}
                        onValueChange={(v) => {
                          setDirty(true)
                          setPrerequisites((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, flagKey: v } : item,
                            ),
                          )
                        }}
                        options={otherFlags.map((f) => ({
                          value: f.key,
                          label: `${f.name} (${f.key})`,
                        }))}
                      />
                    </div>
                    <input
                      className="ff-input w-28 font-mono"
                      value={pre.requiredVariant}
                      onChange={(e) => {
                        setDirty(true)
                        setPrerequisites((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, requiredVariant: e.target.value }
                              : item,
                          ),
                        )
                      }}
                      placeholder="true"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setDirty(true)
                        setPrerequisites((prev) =>
                          prev.filter((_, i) => i !== idx),
                        )
                      }}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Explicit Excluded Subjects */}
              <div className="space-y-1.5 border-t border-[var(--separator)] pt-3">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('excludedSubjectsLabel')}
                </label>
                <input
                  type="text"
                  className="ff-input font-mono"
                  value={excludedText}
                  onChange={(e) => {
                    setExcludedText(e.target.value)
                    setDirty(true)
                  }}
                  placeholder="merchant-frozen-01, user-test-block"
                />
              </div>

              {/* Ordered Rules */}
              <div className="space-y-3 border-t border-[var(--separator)] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('orderedRulesLabel')}
                  </span>
                  <button
                    type="button"
                    onClick={handleAddRule}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <Plus className="size-3.5" />
                    {t('addRule')}
                  </button>
                </div>

                {rules.map((rule, idx) => (
                  <div
                    key={rule.id}
                    className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3"
                  >
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[11px] font-semibold tabular-nums text-[var(--text-2)]">
                        {idx + 1}
                      </span>
                      <input
                        className="ff-input flex-1"
                        value={rule.name}
                        onChange={(e) => {
                          setDirty(true)
                          setRules((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, name: e.target.value } : r,
                            ),
                          )
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => moveRule(idx, -1)}
                        disabled={idx === 0}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--fill)] disabled:opacity-30"
                      >
                        <ArrowUp className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveRule(idx, 1)}
                        disabled={idx === rules.length - 1}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--fill)] disabled:opacity-30"
                      >
                        <ArrowDown className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDirty(true)
                          setRules((prev) => prev.filter((_, i) => i !== idx))
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <span className="block text-[11px] text-[var(--text-3)]">
                          {t('ruleWhitelist')}
                        </span>
                        <input
                          className="ff-input font-mono text-xs"
                          value={(rule.whitelistSubjects ?? []).join(', ')}
                          onChange={(e) => {
                            setDirty(true)
                            const list = e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean)
                            setRules((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, whitelistSubjects: list } : r,
                              ),
                            )
                          }}
                          placeholder="user-01, qa-02"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="block text-[11px] text-[var(--text-3)]">
                          {t('ruleSegments')}
                        </span>
                        <AppSelect
                          value={(rule.segmentKeys ?? [])[0] ?? ''}
                          onValueChange={(v) => {
                            setDirty(true)
                            setRules((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, segmentKeys: v ? [v] : [] }
                                  : r,
                              ),
                            )
                          }}
                          options={[
                            { value: '', label: '—' },
                            ...segments.map((s) => ({
                              value: s.key,
                              label: `${s.name} (${s.key})`,
                            })),
                          ]}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-3)]">
                          <span>{t('rulePercentage')}</span>
                          <span className="font-mono font-semibold text-[var(--text)] tabular-nums">
                            {rule.percentage ?? 100}% (0–
                            {Math.max(0, Math.round((rule.percentage ?? 100) * 100) - 1)})
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={rule.percentage ?? 100}
                          onChange={(e) => {
                            setDirty(true)
                            const pct = Number(e.target.value)
                            setRules((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, percentage: pct } : r,
                              ),
                            )
                          }}
                          className="w-full accent-[var(--brand)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="block text-[11px] text-[var(--text-3)]">
                          {t('ruleServeVariant')}
                        </span>
                        <AppSelect
                          value={rule.serveVariant || defaultVariant}
                          onValueChange={(v) => {
                            setDirty(true)
                            setRules((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, serveVariant: v } : r,
                              ),
                            )
                          }}
                          options={variantOptions}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Change summary */}
              <div className="space-y-1.5 border-t border-[var(--separator)] pt-3">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('changeSummary')}
                </label>
                <input
                  type="text"
                  className="ff-input"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder={t('changeSummaryPlaceholder')}
                />
              </div>
            </div>
          )}

          {innerTab === 'rollout' && (
            <div className="space-y-4">
              <p className="text-xs text-[var(--text-2)]">
                {t('rolloutNoOverlapHint')}
              </p>

              {/* Existing Rollout Steps */}
              <div className="space-y-2">
                {rollouts.map((step) => (
                  <div
                    key={step.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium">
                        <span className="font-mono font-semibold tabular-nums text-[var(--primary-text)]">
                          {step.targetPercentage}%
                        </span>
                        <StatusBadge
                          status={
                            step.status === 'executed'
                              ? 'active'
                              : step.status === 'cancelled'
                                ? 'rejected'
                                : 'scheduled'
                          }
                        />
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                        {step.scheduledAt}
                        {step.cancelReason ? ` · ${step.cancelReason}` : ''}
                      </div>
                    </div>
                    {step.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => void handleCancelStep(step.id)}
                        className="text-xs font-medium text-[var(--danger-text)] hover:underline"
                      >
                        {t('cancel')}
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* New Progressive Plan Builder */}
              <div className="space-y-3 border-t border-[var(--separator)] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    {t('scheduleRolloutTitle')}
                  </span>
                  <button
                    type="button"
                    onClick={fillPresetRollout}
                    className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                  >
                    {t('presetRollout')}
                  </button>
                </div>

                {draftSteps.map((st, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-2.5 sm:grid-cols-3"
                  >
                    <input
                      type="number"
                      min={1}
                      max={100}
                      className="ff-input font-mono tabular-nums"
                      value={st.targetPercentage}
                      onChange={(e) =>
                        setDraftSteps((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, targetPercentage: Number(e.target.value) }
                              : item,
                          ),
                        )
                      }
                    />
                    <input
                      type="text"
                      className="ff-input font-mono text-xs sm:col-span-2"
                      value={st.scheduledAt}
                      onChange={(e) =>
                        setDraftSteps((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  scheduledAt: e.target.value,
                                  windowEndAt: e.target.value,
                                }
                              : item,
                          ),
                        )
                      }
                    />
                  </div>
                ))}

                {draftSteps.length > 0 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleScheduleRollout()}
                    className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white ff-hover-primary"
                  >
                    {t('scheduleSubmit')}
                  </button>
                )}
              </div>
            </div>
          )}

          {innerTab === 'meta' && (
            <div className="space-y-4">
              {/* Cross-env copy */}
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3.5">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {t('copyToEnv')}
                </div>
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('importNoCredsNote')}
                </p>
                <div className="flex items-center gap-2">
                  <div className="w-40">
                    <AppSelect
                      value={copyTargetEnv}
                      onValueChange={(v) => setCopyTargetEnv(v as EnvKey)}
                      options={(['dev', 'staging', 'prod'] as EnvKey[])
                        .filter((e) => e !== envKey)
                        .map((e) => ({ value: e, label: e.toUpperCase() }))}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyEnv()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ff-hover-button"
                  >
                    <Copy className="size-3.5" />
                    {t('copyToEnv')}
                  </button>
                </div>
              </div>

              {/* Cleanup Task Handoff */}
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3.5">
                <div>
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {t('cleanupTask')}
                  </div>
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('cleanupDate')}: {displayFlag.cleanupDate || '—'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCreateCleanupTask()}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                >
                  <CheckSquare className="size-3.5" />
                  {t('cleanupTask')}
                </button>
              </div>

              {/* Revision History & Quick Rollback */}
              <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {t('revisionHistory')}
                </div>
                {revisions.map((rev) => (
                  <div
                    key={rev.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold tabular-nums">
                          rev #{rev.revision}
                        </span>
                        <StatusBadge status={rev.status} />
                      </div>
                      <div className="truncate text-[11px] text-[var(--text-3)]">
                        {rev.summary || rev.changeType} · {rev.createdByName}
                      </div>
                    </div>
                    {rev.revision !== displayFlag.envState.currentRevision &&
                      rev.status !== 'pending_review' &&
                      rev.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={() => void handleRollback(rev.revision)}
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] ff-hover-button"
                        >
                          <RotateCcw className="size-3" />
                          {t('rollback')}
                        </button>
                      )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
