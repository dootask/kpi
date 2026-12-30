import { useEffect, useState } from 'react'
import { CheckSquare, GitBranch, ShieldCheck, Ticket } from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { RevocationTask, SnapshotSummary } from '@/lib/types'
import { AppSelect } from './AppSelect'
import {
  FieldLabel,
  PrimaryButton,
  RightDrawer,
  riskI18nKey,
  SecondaryButton,
  statusI18nKey,
  StatusPill,
  statusTone,
} from './CommonUI'

export type RevocationDrawerMode = 'dispatch' | 'report' | 'verify'

export default function RevocationActionDrawer({
  open,
  mode,
  task,
  snapshots,
  onClose,
  onSuccess,
}: {
  open: boolean
  mode: RevocationDrawerMode
  task: RevocationTask | null
  snapshots: SnapshotSummary[]
  onClose: () => void
  onSuccess: () => void
}) {
  const { t, lang } = useI18n()
  const displayMode = useFrozenSnapshot(mode, open) ?? 'report'
  const display = useFrozenSnapshot(task, open)

  const [ticket, setTicket] = useState('')
  const [selectedPaths, setSelectedPaths] = useState<string[]>([])
  const [reportResult, setReportResult] = useState<
    'reported_done' | 'partial' | 'failed'
  >('reported_done')
  const [notes, setNotes] = useState('')
  const [verifySnapshotId, setVerifySnapshotId] = useState('')
  const [verifyReason, setVerifyReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open || !task) return
    setTicket(task.externalTicket || `ITSM-2027-${Math.floor(1000 + Math.random() * 8999)}`)
    setSelectedPaths(task.removedPaths.length > 0 ? task.removedPaths : [])
    setReportResult('reported_done')
    setNotes('')
    const sysSnaps = snapshots.filter((s) => s.systemId === task.systemId)
    setVerifySnapshotId(sysSnaps[0]?.id ?? '')
    setVerifyReason('')
  }, [open, task, snapshots])

  function togglePath(p: string) {
    setSelectedPaths((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p],
    )
  }

  async function handleSubmit() {
    if (!display) return
    setSubmitting(true)
    try {
      if (displayMode === 'dispatch') {
        await api.dispatchRevocation(display.id, {
          externalTicket: ticket.trim(),
        })
        hostToast(
          'success',
          lang === 'zh'
            ? 'IT 已领办回收任务（尚未计入核验完成率）'
            : 'Task claimed by IT (not yet counted as verified)',
        )
        onSuccess()
        onClose()
      } else if (displayMode === 'report') {
        await api.reportRevocation(display.id, {
          result: reportResult,
          removedPaths: selectedPaths,
          externalTicket: ticket.trim(),
          notes: notes.trim(),
        })
        hostToast(
          'success',
          lang === 'zh'
            ? 'IT 执行回报已登记，请交由独立复验人核验'
            : 'IT execution reported; awaiting independent verification',
        )
        onSuccess()
        onClose()
      } else if (displayMode === 'verify') {
        const res = await api.verifyRevocation(display.id, {
          snapshotId: verifySnapshotId,
          reason: verifyReason.trim(),
        })
        const vr = String(res.result || '')
        if (vr === 'verified') {
          hostToast(
            'success',
            lang === 'zh'
              ? '独立复验通过：完整快照确认全部继承路径均已清除'
              : 'Verified: complete snapshot confirms all paths removed',
          )
        } else if (vr === 'failed') {
          hostToast(
            'error',
            String(
              res.reason ||
                (lang === 'zh'
                  ? '复验失败：新快照仍检测到未移除的继承路径'
                  : 'Verification failed: remaining grant paths still active'),
            ),
          )
        } else {
          hostToast(
            'warning',
            String(
              res.reason ||
                (lang === 'zh'
                  ? '快照范围不全，结果标为 unknown（不当已撤权）'
                  : 'Partial snapshot: marked unknown, not verified'),
            ),
          )
        }
        onSuccess()
        onClose()
      }
    } catch (err) {
      hostToast('error', err instanceof ApiError ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  const sysSnaps = snapshots.filter(
    (s) => !display || s.systemId === display.systemId,
  )

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        displayMode === 'dispatch'
          ? t('itClaimTicket')
          : displayMode === 'verify'
            ? t('independentVerify')
            : t('itReportExec')
      }
      subtitle={
        display
          ? `${display.displayName} · ${display.entitlementTitle} (${display.systemCode})`
          : ''
      }
      footer={
        <>
          <SecondaryButton onClick={onClose} disabled={submitting}>
            {t('cancel')}
          </SecondaryButton>
          <PrimaryButton onClick={handleSubmit} disabled={submitting || !display}>
            {displayMode === 'verify' ? (
              <>
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{t('independentVerify')}</span>
              </>
            ) : displayMode === 'dispatch' ? (
              <>
                <Ticket className="h-3.5 w-3.5" />
                <span>{t('itClaimTicket')}</span>
              </>
            ) : (
              <>
                <CheckSquare className="h-3.5 w-3.5" />
                <span>{t('itReportExec')}</span>
              </>
            )}
          </PrimaryButton>
        </>
      }
    >
      {display ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              tone={statusTone(display.status)}
              label={t(statusI18nKey(display.status))}
            />
            <StatusPill
              tone={statusTone(display.riskLevel)}
              label={t(riskI18nKey(display.riskLevel))}
            />
            {display.latestVerificationResult ? (
              <StatusPill
                tone={statusTone(display.latestVerificationResult)}
                label={`${lang === 'zh' ? '最近复验' : 'Last Verify'}: ${t(statusI18nKey(display.latestVerificationResult))}`}
              />
            ) : null}
          </div>

          <div className="rounded-xl bg-[var(--fill-subtle)] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
              <GitBranch className="h-3.5 w-3.5 text-[var(--text-3)]" />
              <span>
                {t('requiredPaths')} ({display.requiredPaths.length})
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {display.requiredPaths.map((p) => {
                const done = display.removedPaths.includes(p)
                return (
                  <span
                    key={p}
                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-mono ${
                      done
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    }`}
                  >
                    {p} {done ? '✓' : ''}
                  </span>
                )
              })}
            </div>
          </div>

          {displayMode === 'dispatch' ? (
            <div className="space-y-4">
              <div>
                <FieldLabel>
                  {lang === 'zh' ? '外部 IT 工单号' : 'External ITSM Ticket'}
                </FieldLabel>
                <input
                  className="ar-input"
                  value={ticket}
                  onChange={(e) => setTicket(e.target.value)}
                  placeholder="ITSM-2027-0188"
                />
              </div>
              <p className="text-xs text-[var(--text-3)]">{t('itNotice')}</p>
            </div>
          ) : null}

          {displayMode === 'report' ? (
            <div className="space-y-4">
              <div>
                <FieldLabel>
                  {lang === 'zh'
                    ? '勾选本次已在目标系统移除的继承路径'
                    : 'Select inheritance paths removed in target system'}
                </FieldLabel>
                <div className="space-y-2">
                  {display.requiredPaths.map((p) => (
                    <label
                      key={p}
                      className="flex items-start gap-2.5 rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-xs cursor-pointer select-none"
                    >
                      <span className="flex h-5 items-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[var(--brand)] rounded"
                          checked={selectedPaths.includes(p)}
                          onChange={() => togglePath(p)}
                        />
                      </span>
                      <span className="font-mono leading-5 text-[var(--text)]">
                        {p}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <FieldLabel required>
                    {lang === 'zh' ? '执行结果回报' : 'Execution Outcome'}
                  </FieldLabel>
                  <AppSelect
                    value={reportResult}
                    onValueChange={(v) =>
                      setReportResult(v as 'reported_done' | 'partial' | 'failed')
                    }
                    options={[
                      {
                        value: 'reported_done',
                        label:
                          lang === 'zh'
                            ? '全部路径已撤权（提交待复验）'
                            : 'Reported Done (Awaiting Verify)',
                      },
                      {
                        value: 'partial',
                        label:
                          lang === 'zh' ? '仅完成部分路径' : 'Partially Removed',
                      },
                      {
                        value: 'failed',
                        label: lang === 'zh' ? '执行失败/受阻' : 'Execution Failed',
                      },
                    ]}
                  />
                </div>
                <div>
                  <FieldLabel>
                    {lang === 'zh' ? '外部工单号' : 'External Ticket'}
                  </FieldLabel>
                  <input
                    className="ar-input"
                    value={ticket}
                    onChange={(e) => setTicket(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <FieldLabel>
                  {lang === 'zh' ? '执行说明与变更记录' : 'Execution Notes'}
                </FieldLabel>
                <textarea
                  className="ar-textarea"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    lang === 'zh'
                      ? '记录撤权时间、变更单号或受阻原因'
                      : 'Record change reference or blocker details'
                  }
                />
              </div>
            </div>
          ) : null}

          {displayMode === 'verify' ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
                {lang === 'zh'
                  ? '独立复验规则：IT 执行员严禁自验；仅当完整快照（isComplete=true）确认全部继承路径均不存在时才判定 verified；部分快照缺项严格标为 unknown。'
                  : 'Independent verification: IT executors cannot self-verify. Only a complete snapshot confirming zero remaining paths yields verified; partial snapshots yield unknown.'}
              </div>
              <div>
                <FieldLabel required>
                  {lang === 'zh' ? '对照核验的新权限快照' : 'Verification Snapshot'}
                </FieldLabel>
                <AppSelect
                  value={verifySnapshotId}
                  onValueChange={setVerifySnapshotId}
                  options={sysSnaps.map((s) => ({
                    value: s.id,
                    label: `${s.externalKey} · ${
                      s.isComplete
                        ? lang === 'zh'
                          ? '完整快照'
                          : 'Complete'
                        : lang === 'zh'
                          ? '部分快照 (unknown)'
                          : 'Partial (unknown)'
                    } (${s.grantCount})`,
                  }))}
                />
              </div>
              <div>
                <FieldLabel>
                  {lang === 'zh' ? '复验意见' : 'Verification Note'}
                </FieldLabel>
                <textarea
                  className="ar-textarea"
                  value={verifyReason}
                  onChange={(e) => setVerifyReason(e.target.value)}
                  placeholder={
                    lang === 'zh'
                      ? '可选：补充独立核验说明'
                      : 'Optional verification commentary'
                  }
                />
              </div>
            </div>
          ) : null}

          {/* Execution & Verification History */}
          {display.attempts.length > 0 || display.verifications.length > 0 ? (
            <div className="space-y-2 border-t border-[var(--separator)] pt-3">
              <div className="text-xs font-medium text-[var(--text-2)]">
                {lang === 'zh' ? '执行与复验轨迹' : 'Execution & Verification History'}
              </div>
              {display.verifications.map((v) => (
                <div
                  key={v.id}
                  className="rounded-lg bg-[var(--fill-subtle)] p-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{v.verifierName}</span>
                    <StatusPill
                      tone={statusTone(v.result)}
                      label={t(statusI18nKey(v.result))}
                    />
                  </div>
                  <div className="text-[var(--text-2)]">{v.reason}</div>
                  {v.remainingPaths.length > 0 ? (
                    <div className="text-[11px] text-[var(--danger-text)]">
                      {lang === 'zh' ? '仍存在路径' : 'Remaining'}:{' '}
                      {v.remainingPaths.join(', ')}
                    </div>
                  ) : null}
                </div>
              ))}
              {display.attempts.map((a) => (
                <div
                  key={a.id}
                  className="rounded-lg bg-[var(--fill-subtle)] p-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      IT · {a.executorName} ({a.externalTicket || '-'})
                    </span>
                    <StatusPill tone="info" label={a.result} />
                  </div>
                  {a.notes ? (
                    <div className="text-[var(--text-2)]">{a.notes}</div>
                  ) : null}
                  {a.removedPaths.length > 0 ? (
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('removedPaths')}: {a.removedPaths.join(', ')}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </RightDrawer>
  )
}
