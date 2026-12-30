import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Edit2,
  ExternalLink,
  QrCode,
  Trash2,
  X,
} from 'lucide-react'
import {
  FrequencyBadge,
  PointStatusBadge,
  SignedPhotoGrid,
  TicketStatusBadge,
  UserChip,
  formatDateTimeShort,
} from '@/components/InspectBadges'
import {
  buildPublicScanUrl,
  deletePointApi,
  fetchPointDetail,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenValue,
} from '@/lib/use-animated-presence'
import type {
  AbnormalTicket,
  ChecklistTemplate,
  InspectionPoint,
  InspectionRecord,
} from '@/lib/types'

export function PointDetailDrawer({
  pointId,
  onClose,
  onEdit,
  onOpenQr,
  onOpenTicket,
  onDeleted,
  isAdmin,
}: {
  pointId: string | null
  onClose: () => void
  onEdit: (pt: InspectionPoint) => void
  onOpenQr: (pt: InspectionPoint) => void
  onOpenTicket: (tkt: AbnormalTicket) => void
  onDeleted: () => void
  isAdmin: boolean
}) {
  const { t } = useLocale()
  const open = pointId !== null
  const { rendered, state } = useAnimatedPresence(open, 200)
  const [detail, setDetail] = useState<{
    point: InspectionPoint
    template: ChecklistTemplate | null
    records: Array<InspectionRecord>
    tickets: Array<AbnormalTicket>
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const frozenDetail = useFrozenValue(detail)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!pointId) return
    let cancelled = false
    setLoading(true)
    void fetchPointDetail(pointId)
      .then((res) => {
        if (!cancelled) setDetail(res)
      })
      .catch((err) => {
        if (!cancelled) void showToast('error', (err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [pointId])

  if (!rendered) return null
  const shown = detail ?? frozenDetail
  const pt = shown?.point ?? null

  async function handleDelete() {
    if (!pt) return
    const ok = await confirmAction({
      title: `删除点位「${pt.name}」？`,
      content: '删除后该点位专属二维码将失效（历史巡检记录将保留用于审计）。',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deletePointApi(pt.id)
      await showToast('success', '点位已删除')
      onDeleted()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-end"
      role="dialog"
      aria-modal="true"
      data-state={state}
    >
      <div
        className="ins-backdrop fixed inset-0"
        data-state={state}
        onClick={onClose}
      />
      <div
        className="ins-drawer-panel relative z-10 flex h-full w-full max-w-xl flex-col bg-[var(--block)]"
        data-state={state}
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="ins-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-2)] ins-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {pt ? pt.name : t('loading')}
            </h3>
            {pt && (
              <div className="truncate text-xs text-[var(--text-2)]">
                {pt.code} · {pt.area || '未分组'}
              </div>
            )}
          </div>
          {pt && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenQr(pt)}
                className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] ins-hover-fill"
              >
                <QrCode className="h-3.5 w-3.5" />
                {t('viewQr')}
              </button>
              <button
                type="button"
                onClick={() => onEdit(pt)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill-button)] text-[var(--text)] ins-hover-fill"
                title={t('edit')}
              >
                <Edit2 className="h-3.5 w-3.5" />
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)]"
                  title={t('delete')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="ins-safe-bottom flex-1 space-y-5 overflow-y-auto px-4 py-4 md:px-5">
          {loading && !pt ? (
            <div className="space-y-3">
              <div className="h-24 animate-pulse rounded-2xl bg-[var(--fill)]" />
              <div className="h-36 animate-pulse rounded-2xl bg-[var(--fill)]" />
            </div>
          ) : pt ? (
            <>
              {/* 状态与基础信息 */}
              <div className="space-y-3 rounded-2xl bg-[var(--block-2)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <PointStatusBadge
                      lastStatus={pt.lastStatus}
                      isOverdue={pt.isOverdue}
                      overdueHours={pt.overdueHours}
                      openTicketCount={pt.openTicketCount}
                    />
                    <FrequencyBadge frequency={pt.frequency} />
                    <span className="inline-flex items-center rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                      {pt.publicScanEnabled ? t('publicScanOn') : t('publicScanOff')}
                    </span>
                    {pt.hasVerifyCode && (
                      <span className="inline-flex items-center rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                        校验码：{pt.verifyCode}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      window.open(buildPublicScanUrl(pt.scanToken), '_blank')
                    }
                    className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white ins-hover-primary"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t('scanNow')}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-[var(--text-3)]">{t('location')}</div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {pt.location || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">{t('template')}</div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {pt.templateName || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">{t('owner')}</div>
                    <div className="mt-1">
                      <UserChip
                        userid={pt.ownerId}
                        name={pt.ownerName}
                        avatar={pt.ownerAvatar}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">{t('lastChecked')}</div>
                    <div className="mt-0.5 font-medium text-[var(--text)]">
                      {formatDateTimeShort(pt.lastCheckedAt)}
                    </div>
                  </div>
                </div>
              </div>

              {/* 关联异常工单 */}
              {shown && shown.tickets.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-[var(--text-2)]">
                    关联异常整改单（{shown.tickets.length}）
                  </h4>
                  <div className="space-y-2">
                    {shown.tickets.map((tk) => (
                      <button
                        key={tk.id}
                        type="button"
                        onClick={() => onOpenTicket(tk)}
                        className="flex w-full items-start justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3 text-left transition ins-hover-fill"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--text)]">
                              {tk.ticketNo}
                            </span>
                            <TicketStatusBadge status={tk.status} />
                          </div>
                          <div className="mt-1 line-clamp-2 text-xs text-[var(--text-2)]">
                            {tk.summary}
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                          {formatDateTimeShort(tk.createdAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 最近巡检记录与数值趋势 */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold text-[var(--text-2)]">
                  最近巡检记录（{shown?.records.length ?? 0}）
                </h4>
                {!shown || shown.records.length === 0 ? (
                  <div className="rounded-xl bg-[var(--fill-subtle)] py-8 text-center text-xs text-[var(--text-3)]">
                    {t('noRecords')}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {shown.records.map((rec) => (
                      <div
                        key={rec.id}
                        className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                rec.result === 'abnormal'
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                  : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              }`}
                            >
                              {rec.result === 'abnormal'
                                ? t('abnormalCountBadge', {
                                    n: rec.abnormalCount,
                                  })
                                : t('statusNormal')}
                            </span>
                            <UserChip
                              userid={rec.inspectorId}
                              name={rec.inspectorName}
                              avatar={rec.inspectorAvatar}
                            />
                          </div>
                          <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                            {formatDateTimeShort(rec.checkedAt)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {rec.answers.map((ans) => (
                            <div
                              key={ans.itemId}
                              className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs ${
                                ans.status === 'abnormal'
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                  : 'bg-[var(--fill-subtle)] text-[var(--text)]'
                              }`}
                            >
                              <span className="truncate text-[var(--text-2)]">
                                {ans.label}
                              </span>
                              <span className="shrink-0 font-medium tabular-nums">
                                {ans.itemType === 'number' ? (
                                  <>
                                    {ans.value}
                                    {ans.unit}
                                    {ans.delta !== null && (
                                      <span className="ml-1 text-[10px] opacity-75">
                                        ({ans.delta >= 0 ? '+' : ''}
                                        {ans.delta})
                                      </span>
                                    )}
                                  </>
                                ) : ans.itemType === 'checkbox' ? (
                                  ans.value === 'true' ? '已确认' : '未确认'
                                ) : ans.itemType === 'text' ? (
                                  ans.value || '—'
                                ) : ans.status === 'abnormal' ? (
                                  '异常'
                                ) : (
                                  '正常'
                                )}
                              </span>
                            </div>
                          ))}
                        </div>

                        {rec.remark && (
                          <p className="text-xs text-[var(--text-2)]">
                            备注：{rec.remark}
                          </p>
                        )}

                        {rec.photos.length > 0 && (
                          <SignedPhotoGrid fileIds={rec.photos} />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
