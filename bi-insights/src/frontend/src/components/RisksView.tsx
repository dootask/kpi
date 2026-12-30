import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  Clock,
  ExternalLink,
  Search,
  UserCheck,
  X,
} from 'lucide-react'
import { UserAvatarChip } from '#/components/UserAvatarChip'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  buildRisksKey,
  fetchRisks,
  getSwrCached,
  nudgeRiskTaskApi,
} from '#/lib/api'
import { useBackLayer } from '#/lib/back-intercept'
import {
  openDooTaskTask,
  pickDooTaskUsers,
  prefetchUserProfiles,
  showToast,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type { RiskTaskItem, RisksResponse } from '#/lib/types'
import { useAnimatedPresence } from '#/lib/use-animated-presence'

export interface RisksViewProps {
  projectIds: Array<number>
  refreshKey: number
}

function NudgeModal({
  task,
  onClose,
}: {
  task: RiskTaskItem | null
  onClose: () => void
}) {
  const { t } = useLocale()
  const open = task !== null
  const { rendered, state } = useAnimatedPresence(open, 180)
  const frozenRef = useRef<RiskTaskItem | null>(null)
  if (task) frozenRef.current = task
  const displayTask = task ?? frozenRef.current

  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (open) setNote('')
  }, [open])

  if (!rendered || !displayTask) return null

  async function handleSend() {
    if (!displayTask) return
    setSending(true)
    try {
      const res = await nudgeRiskTaskApi(displayTask.taskId, note)
      if (res.ok) {
        await showToast('success', t('nudgeSentOk', { n: res.sentCount }))
        onClose()
      } else {
        await showToast(
          'warning',
          t('nudgeSentFail', { err: res.errors.join('; ') || '未知错误' }),
        )
      }
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : '发送催办失败',
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="bi-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        className="bi-modal-panel relative z-10 w-full max-w-md rounded-2xl bg-[var(--block)] p-5"
        data-state={state}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('nudgeTitle')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--fill)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 rounded-xl bg-[var(--block-2)] p-3 text-xs">
          <div className="font-medium text-[var(--text)]">
            {displayTask.name}
          </div>
          <div className="mt-1 text-[11px] text-[var(--text-3)]">
            {displayTask.projectName}
            {displayTask.endAt ? ` · ${t('dueDateLabel')} ${displayTask.endAt}` : ''}
          </div>
        </div>

        <div className="mt-3">
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('nudgeNoteLabel')}
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('nudgeNotePlaceholder')}
            className="bi-textarea"
            rows={3}
          />
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={sending}
            onClick={() => void handleSend()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground transition bi-hover-primary disabled:opacity-60"
          >
            <Bell className="h-3.5 w-3.5" />
            {sending ? t('sending') : t('nudgeSend')}
          </button>
        </div>
      </div>
    </div>
  )
}

export function RisksView({ projectIds, refreshKey }: RisksViewProps) {
  const { t } = useLocale()
  const [riskType, setRiskType] = useState<string>('all')
  const [priority, setPriority] = useState<string>('all')
  const [assigneeId, setAssigneeId] = useState<number | null>(null)
  const [keyword, setKeyword] = useState('')
  const [nudgeTask, setNudgeTask] = useState<RiskTaskItem | null>(null)

  const swrKey = buildRisksKey({
    projectIds,
    assigneeId,
    priority,
    riskType,
    keyword,
  })
  const [data, setData] = useState<RisksResponse | null>(
    () => getSwrCached<RisksResponse>(swrKey) ?? null,
  )

  useEffect(() => {
    let alive = true
    const cached = getSwrCached<RisksResponse>(swrKey)
    if (cached) setData(cached)
    void fetchRisks({
      projectIds,
      assigneeId,
      priority,
      riskType,
      keyword,
    })
      .then((res) => {
        if (!alive) return
        setData(res)
        const uids = res.items.flatMap((i) =>
          i.assigneeIds.length > 0 ? i.assigneeIds : [i.ownerUserid],
        )
        if (uids.length > 0) {
          void prefetchUserProfiles(uids)
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [swrKey, projectIds, assigneeId, priority, riskType, keyword, refreshKey])

  async function handlePickAssignee() {
    const picked = await pickDooTaskUsers({
      selected: assigneeId ? [assigneeId] : [],
      max: 1,
    })
    if (picked === null) return
    setAssigneeId(picked[0]?.userid ?? null)
  }

  async function handleOpenTask(taskId: number) {
    const ok = await openDooTaskTask(taskId)
    if (!ok) {
      await showToast('info', `Task #${taskId}`)
    }
  }

  const items = data?.items ?? []

  return (
    <div className="space-y-3.5">
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <AlertTriangle className="h-4 w-4 text-[var(--danger-text)]" />
              {t('risksTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">
              {t('risksSub')}
            </p>
          </div>
          {data && (
            <div className="flex items-center gap-2 text-xs tabular-nums">
              <span className="rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 font-medium text-[var(--danger-text)]">
                {t('riskOverdue')} {data.overdueTotal}
              </span>
              <span className="rounded-full bg-[var(--warning-soft)] px-2.5 py-0.5 font-medium text-[var(--warning-text)]">
                {t('riskStale')} {data.staleTotal}
              </span>
            </div>
          )}
        </div>

        {/* Filters Row (100% Radix Select, zero native <select>) */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('searchRiskPlaceholder')}
              className="bi-input with-icon"
            />
          </div>

          <div className="w-32">
            <AppSelect
              value={riskType}
              onValueChange={setRiskType}
              options={[
                { value: 'all', label: t('riskAll') },
                { value: 'overdue', label: t('riskOverdue') },
                { value: 'stale', label: t('riskStale') },
                { value: 'both', label: t('riskBoth') },
              ]}
            />
          </div>

          <div className="w-32">
            <AppSelect
              value={priority}
              onValueChange={setPriority}
              options={[
                { value: 'all', label: t('priorityAll') },
                { value: '1', label: 'P1' },
                { value: '2', label: 'P2' },
                { value: '3', label: 'P3' },
                { value: '4', label: 'P4' },
              ]}
            />
          </div>

          <button
            type="button"
            onClick={() => void handlePickAssignee()}
            className={`inline-flex h-10 md:h-8 items-center rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              assigneeId
                ? 'gap-1.5 bg-[var(--primary-soft)] pl-[10px] pr-3 text-[var(--primary-text)]'
                : 'gap-2 bg-[var(--fill)] px-3 text-[var(--text-2)] bi-hover-fill'
            }`}
          >
            {assigneeId ? (
              <UserAvatarChip
                userid={assigneeId}
                size="sm"
                clickable={false}
              />
            ) : (
              <>
                <UserCheck className="h-4 w-4 shrink-0" />
                <span>{t('assigneeAll')}</span>
              </>
            )}
          </button>

          {assigneeId && (
            <button
              type="button"
              onClick={() => setAssigneeId(null)}
              className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-3)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Risk Tasks List */}
        {items.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-3)]">
            {t('noData')}
          </div>
        ) : (
          <div className="mt-4 divide-y divide-[var(--separator)]">
            {items.map((item) => {
              const primaryUid = item.assigneeIds[0] ?? item.ownerUserid
              return (
                <div
                  key={item.taskId}
                  onClick={() => void handleOpenTask(item.taskId)}
                  className="group flex cursor-pointer flex-wrap items-center justify-between gap-3 py-3 transition-colors hover:bg-[var(--fill-subtle)] sm:flex-nowrap sm:px-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: item.pColor }}
                        title={item.pName}
                      />
                      <span className="truncate text-[13px] font-medium text-[var(--text)] group-hover:text-[var(--primary-text)]">
                        {item.name}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--text-4)] transition-colors group-hover:text-[var(--primary-text)]" />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[var(--text-2)]">
                        {item.projectName}
                      </span>
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5">
                        {item.pName}
                      </span>
                      {item.isOverdue && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 font-semibold text-[var(--danger-text)] tabular-nums">
                          <AlertTriangle className="h-3 w-3" />
                          {t('overdueDaysTag', { d: item.overdueDays })}
                        </span>
                      )}
                      {item.isStale && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 font-semibold text-[var(--warning-text)] tabular-nums">
                          <Clock className="h-3 w-3" />
                          {t('staleDaysTag', { d: item.staleDays })}
                        </span>
                      )}
                      {item.endAt && (
                        <span className="tabular-nums">
                          {t('dueDateLabel')} {item.endAt}
                        </span>
                      )}
                      {item.updatedAt && (
                        <span className="tabular-nums">
                          {t('updatedAtLabel')} {item.updatedAt}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {primaryUid > 0 && (
                      <UserAvatarChip userid={primaryUid} size="sm" />
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setNudgeTask(item)
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)] whitespace-nowrap shrink-0"
                    >
                      <Bell className="h-3.5 w-3.5" />
                      {t('nudgeBtn')}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <NudgeModal task={nudgeTask} onClose={() => setNudgeTask(null)} />
    </div>
  )
}
