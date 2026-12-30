import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  MapPin,
  Radar,
  RotateCcw,
  Stamp,
} from 'lucide-react'
import {
  OverdueBadge,
  RequestStatusBadge,
  UsageNoBadge,
  UserChip,
} from '@/components/SealBadges'
import { fetchOutings, scanOverdueApi, sendRemindApi } from '@/lib/api'
import { formatDateTimeShort, formatDurationHours } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { MeResponse, SealRequestRecord } from '@/lib/types'

export function OutingsView({
  me,
  refreshKey,
  onSelectRequest,
  onMutated,
}: {
  me: MeResponse | null
  refreshKey: number
  onSelectRequest: (id: string) => void
  onMutated: () => void
}) {
  const { locale, t } = useLocale()
  const [active, setActive] = useState<Array<SealRequestRecord>>([])
  const [history, setHistory] = useState<Array<SealRequestRecord>>([])
  const [overdueCount, setOverdueCount] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [remindingId, setRemindingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetchOutings()
      setActive(res.active ?? [])
      setHistory(res.history ?? [])
      setOverdueCount(res.overdueCount ?? 0)
      setLoaded(true)
    } catch (err) {
      setLoaded(true)
      await showToast('error', (err as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  async function handleScanOverdue() {
    setScanning(true)
    try {
      const res = await scanOverdueApi()
      await showToast(
        'success',
        `已扫描 ${res.result.scannedOutings} 条外带记录，发现超期 ${res.result.overdueOutings} 枚，新发送告警 ${res.result.alertsSent} 条`,
      )
      onMutated()
      await load()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setScanning(false)
    }
  }

  async function handleRemind(id: string) {
    setRemindingId(id)
    try {
      const res = await sendRemindApi(id)
      await showToast(res.sent ? 'success' : 'info', res.message)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setRemindingId(null)
    }
  }

  return (
    <div className="space-y-4">
      {/* Overdue Alert Banner */}
      {overdueCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--danger)]/35 bg-[var(--danger-soft)] px-4 py-3">
          <div className="flex items-center gap-2.5 text-xs text-[var(--danger-text)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <div>
              <span className="font-semibold">
                当前有 {overdueCount} 枚外带印章已超过预计归还时间未归还
              </span>
              <span className="ml-2 opacity-85">
                请及时联系借用人及同行监督人核实并完成验章入库
              </span>
            </div>
          </div>
          {(me?.isAdmin || me?.isKeeper) && (
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleScanOverdue()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--danger)] px-3.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              <Radar className="h-3.5 w-3.5" />
              <span>{scanning ? t('scanning') : t('scanOverdue')}</span>
            </button>
          )}
        </div>
      )}

      {/* Active Outings */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text)]">
            正在外带借出中（{active.length}）
          </h2>
          {overdueCount === 0 && (me?.isAdmin || me?.isKeeper) && (
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleScanOverdue()}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] sl-hover-block disabled:opacity-50"
            >
              <Radar className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span>{scanning ? t('scanning') : t('scanOverdue')}</span>
            </button>
          )}
        </div>

        {!loaded ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="h-36 animate-pulse rounded-2xl bg-[var(--block)]" />
            <div className="h-36 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : active.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
            <CheckCircle2 className="mx-auto h-9 w-9 text-[var(--brand)]" />
            <div className="mt-2.5 text-sm font-semibold text-[var(--text-2)]">
              {t('emptyOutings')}
            </div>
            <div className="mt-1 text-xs text-[var(--text-3)]">
              {t('emptyOutingsHint')}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {active.map((r) => (
              <div
                key={r.id}
                onClick={() => onSelectRequest(r.id)}
                className={`cursor-pointer rounded-2xl bg-[var(--block)] p-4 sl-card-hover ${
                  r.isOverdue
                    ? 'sl-card-selected-danger ring-1 ring-inset ring-[var(--danger)]/50'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {r.seals.map((s) => (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-0.5 text-xs font-semibold text-[var(--text)]"
                        >
                          <Stamp className="h-3 w-3 text-[var(--primary-text)]" />
                          <span>{s.name}</span>
                          <span className="font-mono text-[10px] text-[var(--text-3)]">
                            {s.sealCode}
                          </span>
                        </span>
                      ))}
                    </div>
                    <div className="truncate text-sm font-semibold text-[var(--text)]">
                      {r.docTitle}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {r.isOverdue ? (
                      <OverdueBadge hours={r.overdueHours} />
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                        <Clock className="h-3 w-3" />
                        <span>
                          {t('borrowedDuration', {
                            d: formatDurationHours(r.borrowedHours, locale),
                          })}
                        </span>
                      </span>
                    )}
                    <UsageNoBadge usageNo={r.usageNo} />
                  </div>
                </div>

                <div className="mt-3 space-y-1.5 text-xs text-[var(--text-2)]">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[var(--text-3)]">借用人：</span>
                      <UserChip
                        userid={r.applicantId}
                        name={r.applicantName}
                        avatar={r.applicantAvatar}
                        size="xs"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[var(--text-3)]">同行监督人：</span>
                      <UserChip
                        userid={r.companionId}
                        name={r.companionName}
                        avatar={r.companionAvatar}
                        size="xs"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-[var(--text-2)]">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                    <span className="truncate">{r.outingLocation || '-'}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-3)]">
                    <span>借出：{formatDateTimeShort(r.stampedAt)}</span>
                    <span
                      className={
                        r.isOverdue
                          ? 'font-semibold text-[var(--danger-text)]'
                          : ''
                      }
                    >
                      预计归还：{formatDateTimeShort(r.expectedReturnAt)}
                    </span>
                  </div>
                </div>

                <div
                  className="mt-3.5 flex items-center justify-end gap-2 border-t border-[var(--separator)] pt-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={remindingId === r.id}
                    onClick={() => void handleRemind(r.id)}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sl-hover-fill disabled:opacity-50"
                  >
                    <BellRing className="h-3.5 w-3.5 text-[var(--warning-text)]" />
                    <span>
                      {remindingId === r.id ? '发送中...' : t('remindReturn')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectRequest(r.id)}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground sl-hover-primary"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t('confirmReturn')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Returned Outing History */}
      {history.length > 0 && (
        <div>
          <h2 className="mb-2.5 text-sm font-semibold text-[var(--text)]">
            历史外带归还记录（{history.length}）
          </h2>
          <div className="space-y-2">
            {history.map((r) => (
              <div
                key={r.id}
                onClick={() => onSelectRequest(r.id)}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-4 py-3 sl-card-hover"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-[var(--text)]">
                      {r.docTitle}
                    </span>
                    <UsageNoBadge usageNo={r.usageNo} />
                    <RequestStatusBadge status={r.status} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                    <span>
                      {r.seals.map((s) => s.name).join('、')}
                    </span>
                    <span>借用人：{r.applicantName}</span>
                    <span>归还：{formatDateTimeShort(r.returnedAt)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
