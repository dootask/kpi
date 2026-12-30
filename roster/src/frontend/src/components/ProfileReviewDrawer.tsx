import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, X } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { ChangeRequestStatusBadge } from '@/components/StatusBadges'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CustomFieldDef, ProfileChangeRequest } from '@/lib/types'

export function ProfileReviewDrawer({
  open,
  customFields,
  onOpenChange,
  onReviewed,
}: {
  open: boolean
  customFields: Array<CustomFieldDef>
  onOpenChange: (open: boolean) => void
  onReviewed: () => void
}) {
  const { t } = useLocale()
  const [filter, setFilter] = useState<'pending' | 'processed' | 'all'>(
    'pending',
  )
  const [requests, setRequests] = useState<Array<ProfileChangeRequest>>([])
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({})

  async function loadRequests() {
    setLoading(true)
    try {
      const res = await api.listProfileChangeRequests()
      setRequests(res.requests)
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    void loadRequests()
  }, [open])

  const cfLabelMap = useMemo(() => {
    const m: Record<string, string> = {}
    for (const f of customFields) m[f.fieldKey] = f.label
    return m
  }, [customFields])

  const fieldLabel = (key: string): string => {
    if (key.startsWith('cf:')) {
      const ck = key.slice(3)
      return cfLabelMap[ck] ?? ck
    }
    const map: Record<string, string> = {
      phone: t('fieldPhone'),
      email: t('fieldEmail'),
      workLocation: t('fieldWorkLocation'),
      birthday: t('fieldBirthday'),
      education: t('fieldEducation'),
      school: t('fieldSchool'),
      major: t('fieldMajor'),
      idCardNo: t('fieldIdCardNo'),
      emergencyContactName: t('fieldEmergencyName'),
      emergencyContactRelation: t('fieldEmergencyRelation'),
      emergencyContactPhone: t('fieldEmergencyPhone'),
    }
    return map[key] ?? key
  }

  const filtered = useMemo(() => {
    if (filter === 'pending')
      return requests.filter((r) => r.status === 'pending')
    if (filter === 'processed')
      return requests.filter((r) => r.status !== 'pending')
    return requests
  }, [requests, filter])

  const pendingCount = requests.filter((r) => r.status === 'pending').length

  async function handleApprove(req: ProfileChangeRequest) {
    const changeKeys = Object.keys(req.changes)
    const ok = await confirmAction({
      title: t('reviewApproveConfirmTitle'),
      content: t('reviewApproveConfirmDesc', {
        name: req.employeeName,
        count: changeKeys.length,
      }),
    })
    if (!ok) return
    setBusyId(req.id)
    try {
      await api.reviewProfileChangeRequest(req.id, { action: 'approve' })
      await showToast('success', t('reviewApprovedToast'))
      await loadRequests()
      onReviewed()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setBusyId(null)
    }
  }

  async function handleReject(req: ProfileChangeRequest) {
    setBusyId(req.id)
    try {
      await api.reviewProfileChangeRequest(req.id, {
        action: 'reject',
        reviewNote: (rejectNotes[req.id] ?? '').trim(),
      })
      await showToast('info', t('reviewRejectedToast'))
      await loadRequests()
      onReviewed()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('profileReviewTitle')}
      description={t('profileReviewDesc')}
      sizeClassName="md:max-w-[720px]"
    >
      <div className="space-y-4">
        {/* Segmented Filter */}
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {(
            [
              ['pending', t('reviewTabPending'), pendingCount],
              ['processed', t('reviewTabProcessed'), 0],
              ['all', t('reviewTabAll'), requests.length],
            ] as const
          ).map(([key, label, cnt]) => {
            const active = filter === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <span className="leading-none">{label}</span>
                {cnt > 0 && (
                  <span
                    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                      key === 'pending'
                        ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)]'
                    }`}
                  >
                    <span>{cnt}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {loading && requests.length === 0 ? (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div
                key={i}
                className="h-32 animate-pulse rounded-xl bg-[var(--block-2)]"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-3)]">
            {t('noReviewRequests')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {filtered.map((req) => {
              const keys = Object.keys(req.changes)
              return (
                <div key={req.id} className="space-y-3 py-4 first:pt-1">
                  {/* Header info */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text)]">
                          {req.employeeName}
                        </span>
                        <span className="font-mono text-xs text-[var(--text-3)]">
                          {req.employeeNo}
                        </span>
                        <span className="text-xs text-[var(--text-3)]">
                          {req.departmentName}
                        </span>
                        <ChangeRequestStatusBadge status={req.status} />
                      </div>
                      {req.reason && (
                        <p className="mt-1 text-xs text-[var(--text-2)]">
                          {req.reason}
                        </p>
                      )}
                    </div>
                    <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {req.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>

                  {/* Side-by-side Diff Table */}
                  <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)]">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="whitespace-nowrap py-2 pr-2 pl-3 font-medium">
                            {t('reviewFieldCol')}
                          </th>
                          <th className="whitespace-nowrap px-2 py-2 font-medium">
                            {t('reviewBeforeCol')}
                          </th>
                          <th className="w-6 px-1 py-2" />
                          <th className="whitespace-nowrap py-2 pr-3 pl-2 font-medium">
                            {t('reviewAfterCol')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {keys.map((k) => (
                          <tr key={k}>
                            <td className="whitespace-nowrap py-2 pr-2 pl-3 font-medium text-[var(--text)]">
                              {fieldLabel(k)}
                            </td>
                            <td className="px-2 py-2 text-[var(--text-3)] line-through">
                              {req.before[k] || '-'}
                            </td>
                            <td className="px-1 py-2 text-center text-[var(--text-3)]">
                              <ArrowRight className="inline h-3.5 w-3.5" />
                            </td>
                            <td className="py-2 pr-3 pl-2 font-semibold text-[var(--primary-text)]">
                              {req.changes[k] || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Action bar for pending requests */}
                  {req.status === 'pending' ? (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <input
                        type="text"
                        value={rejectNotes[req.id] ?? ''}
                        onChange={(e) =>
                          setRejectNotes((p) => ({
                            ...p,
                            [req.id]: e.target.value,
                          }))
                        }
                        placeholder={t('reviewRejectPlaceholder')}
                        className="rs-input sm:max-w-xs"
                      />
                      <div className="flex shrink-0 items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => void handleReject(req)}
                          className="inline-flex h-9 md:h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-opacity hover:opacity-85 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>{t('reviewReject')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => void handleApprove(req)}
                          className="inline-flex h-9 md:h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white rs-hover-primary disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>{t('reviewApprove')}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-[var(--text-3)]">
                      {req.reviewerName} ·{' '}
                      {req.reviewedAt.slice(0, 16).replace('T', ' ')}
                      {req.reviewNote ? ` · ${req.reviewNote}` : ''}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </Drawer>
  )
}
