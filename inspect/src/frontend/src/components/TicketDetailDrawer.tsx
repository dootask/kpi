import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardList,
  Play,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react'
import {
  SeverityBadge,
  SignedPhotoGrid,
  TicketStatusBadge,
  UserChip,
  formatDateTimeShort,
} from '@/components/InspectBadges'
import { updateTicketApi, uploadAuthPhotoApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { openDooTaskAddTask, showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenValue,
} from '@/lib/use-animated-presence'
import { burnPhotoWatermark } from '@/lib/watermark'
import type { AbnormalTicket } from '@/lib/types'

export function TicketDetailDrawer({
  ticket,
  currentUserName,
  isAdmin,
  onClose,
  onUpdated,
}: {
  ticket: AbnormalTicket | null
  currentUserName: string
  isAdmin: boolean
  onClose: () => void
  onUpdated: (tk: AbnormalTicket) => void
}) {
  const { t } = useLocale()
  const open = ticket !== null
  const { rendered, state } = useAnimatedPresence(open, 200)
  const frozen = useFrozenValue(ticket)
  const shown = ticket ?? frozen

  const [rectifyNote, setRectifyNote] = useState('')
  const [rectifyPhotos, setRectifyPhotos] = useState<Array<string>>([])
  const [reviewNote, setReviewNote] = useState('')
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!ticket) return
    setRectifyNote(ticket.rectifyNote || '')
    setRectifyPhotos(ticket.rectifyPhotos ?? [])
    setReviewNote(ticket.reviewNote || '')
  }, [ticket?.id, ticket?.updatedAt])

  if (!rendered || !shown) return null

  async function handleUploadRectifyPhoto(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !shown) return
    setUploading(true)
    try {
      const watermarked = await burnPhotoWatermark(file, {
        pointName: shown.pointName,
        pointCode: shown.pointCode,
        inspectorName: currentUserName || '整改人',
        tag: '整改复检留证',
      })
      const res = await uploadAuthPhotoApi(
        watermarked,
        'rectify',
        shown.pointId,
      )
      setRectifyPhotos((prev) => [...prev, res.fileId])
      await showToast('success', '整改现场照已加水印上传')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function transitionTo(nextStatus: string) {
    if (!shown) return
    if (nextStatus === 'pending_review' && !rectifyNote.trim()) {
      await showToast('warning', '请先填写整改处理说明')
      return
    }
    setSubmitting(true)
    try {
      const payload: Record<string, unknown> = { status: nextStatus }
      if (nextStatus === 'pending_review') {
        payload.rectifyNote = rectifyNote.trim()
        payload.rectifyPhotos = rectifyPhotos
      } else if (nextStatus === 'closed' || nextStatus === 'in_progress') {
        if (reviewNote.trim()) payload.reviewNote = reviewNote.trim()
      }
      const res = await updateTicketApi(shown.id, payload)
      onUpdated(res.ticket)
      await showToast('success', '异常工单状态已更新')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCreateDooTaskTask() {
    if (!shown) return
    const details = shown.abnormalItems
      .map((a) =>
        a.itemType === 'number'
          ? `- ${a.label}：${a.value}${a.unit}（异常）`
          : `- ${a.label}：异常${a.note ? `（${a.note}）` : ''}`,
      )
      .join('\n')
    const content = [
      `异常工单：${shown.ticketNo}`,
      `巡检点位：${shown.pointName}（${shown.pointCode}）`,
      `所属区域：${shown.pointArea || '—'}`,
      `异常项与读数：`,
      details || shown.summary,
      `上报人：${shown.reporterName}`,
      `上报时间：${formatDateTimeShort(shown.createdAt)}`,
    ].join('\n')

    const res = await openDooTaskAddTask({
      name: `【巡检异常整改】${shown.pointName}（${shown.pointCode}）`,
      content,
      owner: shown.assigneeId > 0 ? [shown.assigneeId] : undefined,
    })
    if (res === 'opened') {
      if (shown.status === 'pending') {
        try {
          const updated = await updateTicketApi(shown.id, {
            status: 'in_progress',
          })
          onUpdated(updated.ticket)
        } catch {
          // ignore
        }
      }
    } else {
      await showToast('info', '请在工作台应用内使用一键创建维修任务')
    }
  }

  const canStart = shown.status === 'pending'
  const canSubmitRectify =
    shown.status === 'pending' || shown.status === 'in_progress'
  const canReview = shown.status === 'pending_review'
  const canReopen = shown.status === 'closed' && isAdmin

  return (
    <div
      className="fixed inset-0 z-[65] flex justify-end"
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
        className="ins-drawer-panel relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--block)]"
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
            <div className="flex items-center gap-2">
              <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
                {shown.ticketNo}
              </h3>
              <TicketStatusBadge status={shown.status} />
              <SeverityBadge severity={shown.severity} />
            </div>
            <div className="truncate text-xs text-[var(--text-2)]">
              {shown.pointName}（{shown.pointCode}）· {shown.pointArea || '—'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCreateDooTaskTask()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)] hover:opacity-90"
          >
            <ClipboardList className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('createDooTaskTask')}</span>
            <span className="sm:hidden">派任务</span>
          </button>
        </div>

        <div className="ins-safe-bottom flex-1 space-y-5 overflow-y-auto px-4 py-4 md:px-5">
          {/* 异常明细卡片 */}
          <div className="space-y-3 rounded-2xl bg-[var(--block-2)] p-4">
            <div className="text-xs font-semibold text-[var(--danger-text)]">
              异常项汇总
            </div>
            <p className="text-sm leading-relaxed text-[var(--text)]">
              {shown.summary}
            </p>
            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-2)]">
              <span className="inline-flex items-center gap-1.5">
                责任人：
                <UserChip
                  userid={shown.assigneeId}
                  name={shown.assigneeName}
                  avatar={shown.assigneeAvatar}
                />
              </span>
              <span>上报人：{shown.reporterName}</span>
              <span>上报时间：{formatDateTimeShort(shown.createdAt)}</span>
            </div>
          </div>

          {/* 异常现场照 vs 整改复检照 左右并排对比 */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-2xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--danger-text)]">
                  {t('issuePhotosTitle')}（{shown.issuePhotos.length}）
                </span>
                <span className="text-[11px] text-[var(--text-3)]">整改前</span>
              </div>
              <SignedPhotoGrid
                fileIds={shown.issuePhotos}
                emptyText="上报时未附带现场照"
              />
            </div>

            <div className="space-y-2 rounded-2xl bg-[var(--block-2)] p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--primary-text)]">
                  {t('rectifyPhotosTitle')}（{rectifyPhotos.length}）
                </span>
                <span className="text-[11px] text-[var(--text-3)]">整改后</span>
              </div>
              <SignedPhotoGrid
                fileIds={rectifyPhotos}
                emptyText="暂未上传整改复检照"
              />
              {canSubmitRectify && (
                <div className="pt-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    onChange={(e) => void handleUploadRectifyPhoto(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium text-[var(--text)] ins-hover-fill disabled:opacity-50"
                  >
                    {uploading ? (
                      <Upload className="h-3.5 w-3.5 animate-bounce" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                    {uploading ? '加水印上传中...' : '拍摄/上传整改后照片'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 整改处理区 */}
          <div className="space-y-2.5 rounded-2xl bg-[var(--block-2)] p-4">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[var(--text)]">
                {t('rectifyNoteLabel')}
              </label>
              {shown.rectifiedAt && (
                <span className="text-[11px] text-[var(--text-3)]">
                  {shown.rectifiedByName} · {formatDateTimeShort(shown.rectifiedAt)}
                </span>
              )}
            </div>
            {canSubmitRectify ? (
              <textarea
                className="ins-textarea"
                value={rectifyNote}
                onChange={(e) => setRectifyNote(e.target.value)}
                placeholder="请描述故障排查原因、维修/更换措施及复测读数..."
              />
            ) : (
              <p className="text-sm text-[var(--text)]">
                {shown.rectifyNote || '—'}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {canStart && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void transitionTo('in_progress')}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3.5 text-xs font-medium text-[var(--warning-text)] disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {t('rectifyStart')}
                </button>
              )}
              {canSubmitRectify && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void transitionTo('pending_review')}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ins-hover-primary disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('rectifySubmit')}
                </button>
              )}
            </div>
          </div>

          {/* 复检销项区 */}
          {(canReview || shown.status === 'closed') && (
            <div className="space-y-2.5 rounded-2xl bg-[var(--block-2)] p-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[var(--text)]">
                  {t('reviewNoteLabel')}
                </label>
                {shown.reviewedAt && (
                  <span className="text-[11px] text-[var(--text-3)]">
                    {shown.reviewedByName} · {formatDateTimeShort(shown.reviewedAt)}
                  </span>
                )}
              </div>
              {canReview ? (
                <>
                  <textarea
                    className="ins-textarea"
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="填写现场复检确认意见或退回原因（可选）"
                  />
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void transitionTo('closed')}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ins-hover-primary disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('reviewApprove')}
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void transitionTo('in_progress')}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3.5 text-xs font-medium text-[var(--danger-text)] disabled:opacity-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t('reviewReject')}
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm text-[var(--text)]">
                    {shown.reviewNote || '复检合格，已销项'}
                  </p>
                  {canReopen && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void transitionTo('in_progress')}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ins-hover-fill"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t('reopenTicket')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
