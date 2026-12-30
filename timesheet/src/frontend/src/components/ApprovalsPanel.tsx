import { useCallback, useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Unlock,
  X,
} from 'lucide-react'
import {
  AppDialog,
  TimesheetStatusBadge,
  UserAvatarBadge,
  focusFirstError,
} from '@/components/common'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { swrCache } from '@/lib/swr-cache'
import type { ApprovalItem } from '@/lib/types'

export function ApprovalsPanel({
  isAdmin,
  initialWeek,
  onPendingCountChange,
}: {
  isAdmin: boolean
  initialWeek?: string
  onPendingCountChange: (count: number) => void
}) {
  const { t } = useLocale()
  const [statusFilter, setStatusFilter] = useState<string>('submitted')
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const cacheKey = `${statusFilter}::${isAdmin ? scope : 'mine'}::${initialWeek ?? ''}`

  const [items, setItems] = useState<Array<ApprovalItem>>(
    () => swrCache.approvals.get(cacheKey)?.items ?? [],
  )
  const [loading, setLoading] = useState(() => !swrCache.approvals.has(cacheKey))
  const [busyId, setBusyId] = useState<string | null>(null)
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})
  const [selectedIds, setSelectedIds] = useState<Array<string>>([])

  const [rejectTarget, setRejectTarget] = useState<{
    mode: 'single' | 'batch'
    id?: string
    ids?: Array<string>
  } | null>(null)
  const [rejectReason, setRejectReason] = useState('')

  const load = useCallback(async () => {
    const cached = swrCache.approvals.get(cacheKey)
    if (cached) {
      setItems(cached.items)
      setLoading(false)
    } else {
      setLoading(true)
    }
    try {
      const res = await api.listApprovals({
        status: statusFilter,
        week: initialWeek,
        scope: isAdmin ? scope : 'mine',
      })
      swrCache.approvals.set(cacheKey, res)
      setItems(res.items)
      onPendingCountChange(res.pendingCount)
      setSelectedIds((prev) =>
        prev.filter((id) =>
          res.items.some(
            (x) => x.timesheet.id === id && x.timesheet.status === 'submitted',
          ),
        ),
      )
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [cacheKey, statusFilter, initialWeek, isAdmin, scope, onPendingCountChange])

  useEffect(() => {
    void load()
  }, [load])

  const pendingItems = items.filter((x) => x.timesheet.status === 'submitted')

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  function toggleSelectAllPending() {
    if (selectedIds.length === pendingItems.length && pendingItems.length > 0) {
      setSelectedIds([])
    } else {
      setSelectedIds(pendingItems.map((x) => x.timesheet.id))
    }
  }

  async function handleApprove(item: ApprovalItem) {
    const ok = await confirmAction({
      title: t('approveConfirmTitle'),
      content: t('approveConfirmContent', {
        name: item.timesheet.userName,
        week: item.timesheet.weekStart,
        hours: item.totalHours,
      }),
      okType: 'primary',
    })
    if (!ok) return
    setBusyId(item.timesheet.id)
    try {
      const res = await api.approveTimesheet(item.timesheet.id)
      onPendingCountChange(res.pendingCount)
      await showToast('success', t('approvedToast'))
      void load()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '审批失败')
    } finally {
      setBusyId(null)
    }
  }

  async function handleUnlock(item: ApprovalItem) {
    const ok = await confirmAction({
      title: t('unlockConfirmTitle'),
      content: t('unlockConfirmContent', { name: item.timesheet.userName }),
      okType: 'warning',
    })
    if (!ok) return
    setBusyId(item.timesheet.id)
    try {
      const res = await api.unlockTimesheet(item.timesheet.id)
      onPendingCountChange(res.pendingCount)
      await showToast('success', t('unlockedToast'))
      void load()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '解锁失败')
    } finally {
      setBusyId(null)
    }
  }

  async function handleBatchApprove() {
    if (selectedIds.length === 0) return
    const ok = await confirmAction({
      title: t('batchApproveConfirmTitle'),
      content: t('batchApproveConfirmContent', { n: selectedIds.length }),
      okType: 'primary',
    })
    if (!ok) return
    setBusyId('batch')
    try {
      const res = await api.batchApprovals({
        ids: selectedIds,
        action: 'approve',
      })
      onPendingCountChange(res.pendingCount)
      setSelectedIds([])
      await showToast('success', t('approvedToast'))
      void load()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : '批量审批失败',
      )
    } finally {
      setBusyId(null)
    }
  }

  async function handleConfirmReject() {
    if (!rejectTarget) return
    const reason = rejectReason.trim()
    if (!reason) {
      await showToast('warning', t('rejectReasonRequired'))
      focusFirstError(document.getElementById('ts-reject-reason-input'))
      return
    }
    setBusyId(rejectTarget.id || 'batch')
    try {
      if (rejectTarget.mode === 'single' && rejectTarget.id) {
        const res = await api.rejectTimesheet(rejectTarget.id, reason)
        onPendingCountChange(res.pendingCount)
      } else if (rejectTarget.mode === 'batch' && rejectTarget.ids?.length) {
        const res = await api.batchApprovals({
          ids: rejectTarget.ids,
          action: 'reject',
          reason,
        })
        onPendingCountChange(res.pendingCount)
        setSelectedIds([])
      }
      setRejectTarget(null)
      setRejectReason('')
      await showToast('success', t('rejectedToast'))
      void load()
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '驳回失败')
    } finally {
      setBusyId(null)
    }
  }

  const filterTabs = [
    { key: 'submitted', label: t('filterPending') },
    { key: 'approved', label: t('filterApproved') },
    { key: 'rejected', label: t('filterRejected') },
    { key: 'all', label: t('filterAll') },
  ]

  return (
    <div className="space-y-3">
      <div className="ts-card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterTabs.map((ft) => (
            <button
              key={ft.key}
              type="button"
              onClick={() => setStatusFilter(ft.key)}
              className={`h-9 rounded-full px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors md:h-8 ${
                statusFilter === ft.key
                  ? 'bg-primary-soft text-primary-text'
                  : 'bg-fill text-text-2 ts-hover-fill'
              }`}
            >
              {ft.label}
            </button>
          ))}

          {isAdmin ? (
            <div className="ml-1 inline-flex h-9 items-center rounded-full bg-fill p-0.5 md:h-8">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`h-8 rounded-full px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors md:h-7 ${
                  scope === 'all'
                    ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                    : 'text-text-2'
                }`}
              >
                {t('approvalScopeAll')}
              </button>
              <button
                type="button"
                onClick={() => setScope('mine')}
                className={`h-8 rounded-full px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors md:h-7 ${
                  scope === 'mine'
                    ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                    : 'text-text-2'
                }`}
              >
                {t('approvalScopeMine')}
              </button>
            </div>
          ) : null}
        </div>

        {pendingItems.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-5 cursor-pointer items-center gap-2 text-xs text-text-2">
              <input
                type="checkbox"
                checked={
                  selectedIds.length === pendingItems.length &&
                  pendingItems.length > 0
                }
                onChange={toggleSelectAllPending}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              <span>
                {selectedIds.length > 0
                  ? t('selectedCount', { n: selectedIds.length })
                  : t('filterPending')}
              </span>
            </label>

            {selectedIds.length > 0 ? (
              <>
                <button
                  type="button"
                  disabled={busyId === 'batch'}
                  onClick={() => void handleBatchApprove()}
                  className="ts-btn-primary h-9 whitespace-nowrap shrink-0 md:h-8"
                >
                  {busyId === 'batch' ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{t('batchApprove')}</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === 'batch'}
                  onClick={() => {
                    setRejectReason('')
                    setRejectTarget({ mode: 'batch', ids: selectedIds })
                  }}
                  className="ts-btn-danger h-9 whitespace-nowrap shrink-0 md:h-8"
                >
                  <X className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('batchReject')}</span>
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {loading && items.length === 0 ? (
        <div className="space-y-2.5">
          {[1, 2].map((n) => (
            <div key={n} className="ts-card h-24 animate-pulse bg-block" />
          ))}
        </div>
      ) : null}

      {!loading && items.length === 0 ? (
        <div className="ts-card py-12 text-center text-sm text-text-3">
          {t('emptyApprovals')}
        </div>
      ) : null}

      <div className="space-y-2.5">
        {items.map((item) => {
          const ts = item.timesheet
          const expanded = Boolean(expandedIds[ts.id])
          const isPending = ts.status === 'submitted'
          const isBusy = busyId === ts.id
          return (
            <div key={ts.id} className="ts-card space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-2.5">
                  {isPending ? (
                    <span className="inline-flex h-5 items-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(ts.id)}
                        onChange={() => toggleSelect(ts.id)}
                        className="h-4 w-4 accent-[var(--brand)]"
                      />
                    </span>
                  ) : null}
                  <UserAvatarBadge
                    userid={ts.userid}
                    name={ts.userName}
                    avatar={ts.userAvatar}
                  />
                  <span className="rounded-lg bg-fill px-2 py-0.5 text-xs text-text-2">
                    {ts.weekStart}
                  </span>
                  {ts.departmentName ? (
                    <span className="hidden rounded-lg bg-fill px-2 py-0.5 text-xs text-text-2 sm:inline-block">
                      {ts.departmentName}
                    </span>
                  ) : null}
                  <TimesheetStatusBadge status={ts.status} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                  <div className="text-sm font-semibold tabular-nums text-foreground">
                    {item.totalHours}h
                    <span className="ml-1 text-xs font-normal text-text-3">
                      / {item.weeklyCapacity}h
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isPending ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApprove(item)}
                          className="ts-btn-primary"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>{t('approve')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectReason('')
                            setRejectTarget({ mode: 'single', id: ts.id })
                          }}
                          className="ts-btn-danger"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>{t('reject')}</span>
                        </button>
                      </>
                    ) : null}

                    {ts.status === 'approved' || ts.status === 'submitted' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUnlock(item)}
                        className="ts-btn-secondary"
                        title={t('unlock')}
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{t('unlock')}</span>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [ts.id]: !prev[ts.id],
                        }))
                      }
                      className="ts-btn-secondary"
                    >
                      {expanded ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">
                            {t('collapseDetail')}
                          </span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">
                            {t('expandDetail')}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {item.projectBreakdown.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {item.projectBreakdown.map((p) => (
                    <span
                      key={`${p.projectId}-${p.projectName}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-fill px-2 py-1 text-xs text-text-2"
                    >
                      <span className="max-w-[160px] truncate font-medium text-foreground">
                        {p.projectName}
                      </span>
                      <span className="tabular-nums text-primary-text">
                        {p.hours}h
                      </span>
                    </span>
                  ))}
                </div>
              ) : null}

              {ts.status === 'rejected' && ts.rejectReason ? (
                <div className="rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger-text">
                  {t('rejectedBanner', { reason: ts.rejectReason })}
                </div>
              ) : null}

              {expanded ? (
                <div className="space-y-2 rounded-xl bg-block-2 p-3">
                  {item.entries.map((e) => (
                    <div
                      key={e.id}
                      className="flex flex-col gap-1 rounded-lg bg-block px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-text-3">
                            {e.workDate}
                          </span>
                          <span className="rounded bg-primary-soft px-1.5 py-0.5 font-medium text-primary-text">
                            {e.projectName}
                          </span>
                          <span className="font-medium text-foreground">
                            {e.taskName}
                          </span>
                        </div>
                        {e.note ? (
                          <div className="mt-1 text-text-2">{e.note}</div>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 font-semibold tabular-nums">
                        <span className="text-foreground">{e.hours}h</span>
                        <span className="text-[11px] font-normal text-text-3">
                          {e.billable ? t('billable') : t('nonBillable')}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      <AppDialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) setRejectTarget(null)
        }}
        title={t('rejectModalTitle')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setRejectTarget(null)}
              className="ts-btn-secondary h-10 px-4 text-sm whitespace-nowrap shrink-0 md:h-8 md:text-[13px]"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={Boolean(busyId)}
              onClick={() => void handleConfirmReject()}
              className="ts-btn-danger h-10 px-4 text-sm whitespace-nowrap shrink-0 md:h-8 md:text-[13px]"
            >
              {busyId ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                t('confirm')
              )}
            </button>
          </>
        }
      >
        <div>
          <label
            htmlFor="ts-reject-reason-input"
            className="mb-1.5 block text-xs font-medium text-text-2"
          >
            {t('rejectReasonLabel')}
          </label>
          <textarea
            id="ts-reject-reason-input"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder={t('rejectReasonPlaceholder')}
            className="ts-textarea"
          />
        </div>
      </AppDialog>
    </div>
  )
}
