import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Sparkles } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  GenerateSuggestion,
  PublishCheckResult,
  RosterRecord,
  StoreRecord,
} from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  SecondaryButton,
  StatusPill,
} from './CommonUI'

export type RosterDrawerMode = 'create' | 'publish' | 'preview'

export interface PublishRosterDrawerProps {
  open: boolean
  mode: RosterDrawerMode
  onClose: () => void
  stores: StoreRecord[]
  defaultStoreId: string
  roster: RosterRecord | null
  publishCheck: PublishCheckResult | null
  onDone: (newRosterId?: string) => void
}

export default function PublishRosterDrawer({
  open,
  mode,
  onClose,
  stores,
  defaultStoreId,
  roster,
  publishCheck,
  onDone,
}: PublishRosterDrawerProps) {
  const { lang, t } = useI18n()
  const snapMode = useFrozenSnapshot(mode, open) ?? 'create'
  const snapRoster = useFrozenSnapshot(roster, open)
  const snapCheck = useFrozenSnapshot(publishCheck, open)

  // Create mode state
  const [storeId, setStoreId] = useState('')
  const [weekStart, setWeekStart] = useState('2026-05-18')
  const [notes, setNotes] = useState('')

  // Publish mode state
  const [confirmGaps, setConfirmGaps] = useState(false)
  const [confirmReason, setConfirmReason] = useState('')

  // Preview mode state
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [suggestions, setSuggestions] = useState<GenerateSuggestion[]>([])
  const [appliedIdx, setAppliedIdx] = useState<Record<number, boolean>>({})

  const [submitting, setSubmitting] = useState(false)
  const [errMsg, setErrMsg] = useState('')

  useEffect(() => {
    if (!open) return
    setErrMsg('')
    setConfirmGaps(false)
    setConfirmReason('')
    setAppliedIdx({})
    if (mode === 'create') {
      setStoreId(
        defaultStoreId && defaultStoreId !== 'all'
          ? defaultStoreId
          : stores[0]?.id || '',
      )
      setWeekStart('2026-05-18')
      setNotes('')
    } else if (mode === 'preview' && roster) {
      setLoadingPreview(true)
      api
        .generatePreview(roster.id)
        .then((res) => {
          setSuggestions(res.suggestions)
        })
        .catch((err) => {
          setErrMsg(err instanceof ApiError ? err.message : String(err))
        })
        .finally(() => setLoadingPreview(false))
    }
  }, [open, mode, roster, defaultStoreId, stores])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!storeId || !weekStart) return
    setSubmitting(true)
    setErrMsg('')
    try {
      const created = await api.createRoster(
        { storeId, weekStart, notes },
        `roster-${storeId}-${weekStart}-${Date.now()}`,
      )
      await hostToast(
        'success',
        lang === 'en' ? 'Draft roster created' : '周排班草稿已创建',
      )
      onDone(created.id)
      onClose()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrMsg(msg)
      await hostToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  const handlePublish = async () => {
    if (!snapRoster) return
    setSubmitting(true)
    setErrMsg('')
    try {
      const res = await api.publishRoster(
        snapRoster.id,
        { confirmGaps, confirmReason },
        `pub-${snapRoster.id}-${confirmGaps ? 'g' : 'n'}`,
      )
      await hostToast(
        'success',
        lang === 'en'
          ? `Published v${res.roster.version} (${res.notifiedCount} notifications queued)`
          : `已发布 v${res.roster.version}，生成 ${res.notifiedCount} 条员工通知`,
      )
      onDone(res.roster.id)
      onClose()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      setErrMsg(msg)
      await hostToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  const handleApplySuggestion = async (s: GenerateSuggestion, idx: number) => {
    if (!snapRoster) return
    setSubmitting(true)
    try {
      await api.addAssignment(snapRoster.id, {
        employeeId: s.employeeId,
        position: s.position,
        shiftTemplateId: s.shiftTemplateId,
        workDate: s.workDate,
        startTime: s.startTime,
        endTime: s.endTime,
        notes: '采纳智能补齐建议',
      })
      setAppliedIdx((prev) => ({ ...prev, [idx]: true }))
      await hostToast(
        'success',
        lang === 'en'
          ? `Assigned ${s.employeeName}`
          : `已排入 ${s.employeeName} (${s.workDate})`,
      )
      onDone(snapRoster.id)
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : String(err)
      await hostToast('error', msg)
    } finally {
      setSubmitting(false)
    }
  }

  const title =
    snapMode === 'create'
      ? t('newRoster')
      : snapMode === 'preview'
        ? t('aiPreview')
        : t('publishRoster')

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={title}
      subtitle={
        snapMode !== 'create' && snapRoster
          ? `${snapRoster.storeName} · ${snapRoster.weekStart} v${snapRoster.version}`
          : undefined
      }
      footer={
        snapMode === 'create' ? (
          <>
            <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
            <PrimaryButton
              disabled={submitting}
              onClick={() => {
                const f = document.getElementById(
                  'create-roster-form',
                ) as HTMLFormElement | null
                f?.requestSubmit()
              }}
            >
              {submitting ? t('loading') : t('btnSave')}
            </PrimaryButton>
          </>
        ) : snapMode === 'publish' ? (
          <>
            <SecondaryButton onClick={onClose}>{t('btnCancel')}</SecondaryButton>
            <PrimaryButton
              disabled={
                submitting ||
                (snapCheck?.hardBlockerCount ?? 0) > 0 ||
                ((snapCheck?.gapCount ?? 0) > 0 && !confirmGaps)
              }
              onClick={handlePublish}
            >
              {submitting ? t('loading') : t('publishRoster')}
            </PrimaryButton>
          </>
        ) : (
          <SecondaryButton onClick={onClose}>{t('btnClose')}</SecondaryButton>
        )
      }
    >
      {errMsg ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-3 py-2.5 text-xs text-[var(--danger-text)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errMsg}</span>
        </div>
      ) : null}

      {snapMode === 'create' ? (
        <form
          id="create-roster-form"
          onSubmit={handleCreate}
          className="space-y-4"
        >
          <div>
            <FieldLabel required>
              {lang === 'en' ? 'Store / Site' : '所属门店/站点'}
            </FieldLabel>
            <AppSelect
              value={storeId}
              onValueChange={setStoreId}
              options={stores.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.timezone})`,
              }))}
            />
          </div>
          <div className="min-w-0">
            <FieldLabel required>
              {lang === 'en' ? 'Week Start (Monday)' : '周起始日期（周一）'}
            </FieldLabel>
            <input
              type="date"
              className="sh-input"
              value={weekStart}
              onChange={(e) => setWeekStart(e.target.value)}
              required
            />
          </div>
          <div>
            <FieldLabel>{lang === 'en' ? 'Notes' : '排班说明'}</FieldLabel>
            <textarea
              className="sh-textarea"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                lang === 'en'
                  ? 'Promotion week, special hours...'
                  : '如：大促周、节假日调峰说明'
              }
            />
          </div>
        </form>
      ) : snapMode === 'publish' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {lang === 'en' ? 'Gaps' : '岗位缺口'}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--warning-text)]">
                {snapCheck?.gapCount ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {lang === 'en' ? 'Hard Blockers' : '硬性违规'}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--danger-text)]">
                {snapCheck?.hardBlockerCount ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {lang === 'en' ? 'Overtime' : '超时预警'}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {snapCheck?.overtimeCount ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {lang === 'en' ? 'Rest Warnings' : '休息不足'}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {snapCheck?.restWarningCount ?? 0}
              </div>
            </div>
          </div>

          {snapCheck && snapCheck.issues.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-2)]">
                {lang === 'en' ? 'Pre-Publish Findings' : '发布前校验项'}
              </div>
              {snapCheck.issues.map((iss, idx) => (
                <div
                  key={idx}
                  className={`flex items-start gap-2 rounded-xl px-3 py-2 text-xs ${
                    iss.severity === 'error'
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  }`}
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{iss.message}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] px-3 py-2.5 text-xs text-[var(--primary-text)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {lang === 'en'
                  ? 'All coverage, qualification, and rest checks passed!'
                  : '全部岗位覆盖、资格有效性与休息间隔校验通过，可直接发布！'}
              </span>
            </div>
          )}

          {(snapCheck?.gapCount ?? 0) > 0 ? (
            <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5">
              <label className="flex items-start gap-2.5 text-xs text-[var(--text)] cursor-pointer select-none">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={confirmGaps}
                    onChange={(e) => setConfirmGaps(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)] rounded"
                  />
                </span>
                <span className="leading-5 font-medium">
                  {lang === 'en'
                    ? `I explicitly confirm publishing with ${snapCheck?.gapCount} open coverage gap(s)`
                    : `我已核实并显式确认带 ${snapCheck?.gapCount} 个覆盖缺口发布此版本快照`}
                </span>
              </label>
              <div>
                <FieldLabel>
                  {lang === 'en' ? 'Confirmation Reason' : '缺口放行说明'}
                </FieldLabel>
                <input
                  type="text"
                  className="sh-input"
                  value={confirmReason}
                  onChange={(e) => setConfirmReason(e.target.value)}
                  placeholder={
                    lang === 'en'
                      ? 'e.g. Store manager will cover peak hours'
                      : '例如：周三低峰时段由值班店长兼顾收银'
                  }
                />
              </div>
            </div>
          ) : null}

          <p className="text-xs leading-relaxed text-[var(--text-3)]">
            {lang === 'en'
              ? 'Publishing freezes this roster as an immutable snapshot and queues deduplicated personal notifications for all assigned staff.'
              : '发布后本版本将被冻结为不可变快照，并自动通过去重 Outbox 队列向所有已排班员工发送个人通知。'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-xl bg-[var(--info-soft)] px-3 py-2.5 text-xs text-[var(--info-text)]">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {lang === 'en'
                ? 'Dry-run only: suggestions respect active qualifications, unavailability (e.g. Li Yang Wed), rest intervals, and fair weekly hours. Click Apply to commit.'
                : '试算模式（只读不自动写库）：已自动过滤过期资格、不可用时段（如李洋周三）与休息冲突，并按工时公平轮换推荐。人工点击「采纳排入」后生效。'}
            </span>
          </div>

          {loadingPreview ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {t('loading')}
            </div>
          ) : suggestions.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">
              {lang === 'en'
                ? 'No open fillable gaps found for this roster.'
                : '当前排班表暂无可自动补齐的缺口（或已满额覆盖）。'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {suggestions.map((s, idx) => (
                <div
                  key={`${s.workDate}-${s.employeeId}-${idx}`}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-[var(--text)]">
                        {s.employeeName}
                      </span>
                      <StatusPill label={s.position} tone="info" />
                      <span className="text-xs tabular-nums text-[var(--text-2)]">
                        {s.workDate} {s.startTime}-{s.endTime}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-3)]">
                      {s.reason}
                    </div>
                  </div>
                  {appliedIdx[idx] ? (
                    <StatusPill
                      label={lang === 'en' ? 'Applied' : '已排入'}
                      tone="success"
                    />
                  ) : (
                    <PrimaryButton
                      size="sm"
                      disabled={
                        submitting ||
                        (snapRoster?.status !== 'draft' &&
                          snapRoster?.status !== 'review')
                      }
                      onClick={() => handleApplySuggestion(s, idx)}
                    >
                      {t('btnApplySuggestion')}
                    </PrimaryButton>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </RightDrawer>
  )
}
