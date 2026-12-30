import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  BookmarkPlus,
  Building2,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  FileSignature,
  LogIn,
  LogOut,
  MapPin,
  Package,
  ParkingCircle,
  Phone,
  Printer,
  Share2,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { QrCodeCanvas } from '@/components/QrCodeCanvas'
import { SignaturePad } from '@/components/SignaturePad'
import { NdaStatusBadge, VisitStatusBadge } from '@/components/StatusBadge'
import { UserChip } from '@/components/UserAvatar'
import { ApiError, visitorsApi } from '@/lib/api'
import { confirmAction, copyToClipboard, showToast } from '@/lib/dootask'
import { buildPublicUrl } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { AuthUser, VisitCompanion, VisitRecord } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export interface VisitDetailDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  visitId: string | null
  initialVisit: VisitRecord | null
  currentUser: AuthUser | null
  onEdit: (visit: VisitRecord) => void
  onShare: (visit: VisitRecord) => void
  onPrintBadge: (visit: VisitRecord) => void
  onChanged: () => void
}

export function VisitDetailDrawer({
  open,
  onOpenChange,
  visitId,
  initialVisit,
  currentUser,
  onEdit,
  onShare,
  onPrintBadge,
  onChanged,
}: VisitDetailDrawerProps) {
  const { t } = useLocale()
  const [detail, setDetail] = useState<VisitRecord | null>(initialVisit)
  const [ndaTitle, setNdaTitle] = useState('')
  const [ndaContent, setNdaContent] = useState('')
  const [showSignPad, setShowSignPad] = useState(false)
  const [sigData, setSigData] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)

  useEffect(() => {
    if (!open || !visitId) return
    setDetail(initialVisit)
    setShowSignPad(false)
    setSigData('')
    setRejecting(false)
    setRejectReason('')
    let cancelled = false
    visitorsApi
      .getVisit(visitId)
      .then((res) => {
        if (!cancelled) {
          setDetail(res.visit)
          setNdaTitle(res.ndaTitle)
          setNdaContent(res.ndaContent)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, visitId, initialVisit])

  const v = useFrozenSnapshot(detail, open)
  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const passUrl = v
    ? buildPublicUrl(origin, `/public/pass/${encodeURIComponent(v.passToken)}`)
    : ''

  const canApprove =
    Boolean(v && currentUser) &&
    (currentUser!.isAdmin || v!.hostUserid === currentUser!.userid)
  const canCheckin =
    Boolean(v && currentUser) &&
    (currentUser!.isAdmin ||
      currentUser!.isReception ||
      v!.hostUserid === currentUser!.userid)
  const canManage =
    Boolean(v && currentUser) &&
    (currentUser!.isAdmin ||
      v!.hostUserid === currentUser!.userid ||
      v!.createdBy === currentUser!.userid)

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : '操作失败'
      void showToast('error', msg)
    } finally {
      setBusy(false)
    }
  }

  const handleApprove = async () => {
    if (!v) return
    const ok = await confirmAction({
      title: t('confirmApproveTitle'),
      content: t('confirmApproveDesc'),
      okType: 'primary',
    })
    if (!ok) return
    await runAction(async () => {
      const res = await visitorsApi.approveVisit(v.id)
      setDetail(res.visit)
      void showToast('success', t('toastApproved'))
      onChanged()
    })
  }

  const handleRejectSubmit = async () => {
    if (!v) return
    await runAction(async () => {
      const res = await visitorsApi.rejectVisit(v.id, rejectReason)
      setDetail(res.visit)
      setRejecting(false)
      void showToast('success', t('toastRejected'))
      onChanged()
    })
  }

  const handleCheckin = async (checkInAllCompanions = true) => {
    if (!v) return
    if (v.requireNda && !v.ndaSigned && !sigData) {
      setShowSignPad(true)
      void showToast('warning', t('checkinNdaRequiredWarn'))
      return
    }
    await runAction(async () => {
      const res = await visitorsApi.checkinVisit(v.id, {
        signatureData: sigData || undefined,
        signerName: v.visitorName,
        checkInAllCompanions,
      })
      setDetail(res.visit)
      setShowSignPad(false)
      setSigData('')
      void showToast(
        'success',
        res.notified ? t('toastCheckedInNotified') : t('toastCheckedIn'),
      )
      onChanged()
    })
  }

  const handleCompanionToggle = async (
    comp: VisitCompanion,
    action: 'checkin' | 'checkout',
  ) => {
    if (!v) return
    await runAction(async () => {
      const res =
        action === 'checkin'
          ? await visitorsApi.checkinCompanion(v.id, comp.id)
          : await visitorsApi.checkoutCompanion(v.id, comp.id)
      setDetail(res.visit)
      void showToast('success', t('toastCompanionUpdated'))
      onChanged()
    })
  }

  const handleCheckout = async () => {
    if (!v) return
    const ok = await confirmAction({
      title: t('confirmCheckoutTitle'),
      content: t('confirmCheckoutDesc'),
      okType: 'primary',
    })
    if (!ok) return
    await runAction(async () => {
      const res = await visitorsApi.checkoutVisit(v.id)
      setDetail(res.visit)
      void showToast('success', t('toastCheckedOut'))
      onChanged()
    })
  }

  const handleSignNdaOnly = async () => {
    if (!v || !sigData) return
    await runAction(async () => {
      const res = await visitorsApi.signVisitNda(v.id, sigData, v.visitorName)
      setDetail(res.visit)
      setShowSignPad(false)
      setSigData('')
      void showToast('success', t('toastNdaSigned'))
      onChanged()
    })
  }

  const handleCancel = async () => {
    if (!v) return
    const ok = await confirmAction({
      title: t('confirmCancelTitle'),
      content: t('confirmCancelDesc'),
      okType: 'warning',
    })
    if (!ok) return
    await runAction(async () => {
      const res = await visitorsApi.cancelVisit(v.id)
      setDetail(res.visit)
      void showToast('success', t('toastCancelled'))
      onChanged()
    })
  }

  const handleDelete = async () => {
    if (!v) return
    const ok = await confirmAction({
      title: t('confirmDeleteTitle'),
      content: t('confirmDeleteDesc'),
      okType: 'danger',
    })
    if (!ok) return
    await runAction(async () => {
      await visitorsApi.deleteVisit(v.id)
      void showToast('success', t('toastDeleted'))
      onOpenChange(false)
      onChanged()
    })
  }

  const handleSaveFrequent = async () => {
    if (!v) return
    await runAction(async () => {
      await visitorsApi.createFrequent({ fromVisitId: v.id })
      void showToast('success', t('toastSavedFrequent'))
      onChanged()
    })
  }

  const handleResendNotify = async () => {
    if (!v) return
    await runAction(async () => {
      const res = await visitorsApi.resendArrivalNotify(v.id)
      setDetail(res.visit)
      void showToast(
        res.notified ? 'success' : 'warning',
        res.notified ? t('toastNotifySent') : t('toastNotifyFailed'),
      )
      onChanged()
    })
  }

  const showQrPass =
    v &&
    (v.status === 'approved' ||
      v.status === 'checked_in' ||
      v.status === 'checked_out')

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={v ? `${v.visitorName} · ${t('detailTitle')}` : t('detailTitle')}
      description={
        v
          ? `${v.visitorCompany || v.visitorPhone} · ${v.expectedAt.replace('T', ' ')}`
          : undefined
      }
      sizeClassName="md:max-w-[620px]"
      footer={
        v ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {canManage && v.status !== 'checked_out' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onEdit(v)}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] vs-hover-fill hover:text-[var(--text)]"
                >
                  <Edit3 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('edit')}</span>
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveFrequent}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] vs-hover-fill hover:text-[var(--text)]"
              >
                <BookmarkPlus className="h-3.5 w-3.5 shrink-0" />
                <span>{t('actionSaveFrequent')}</span>
              </button>
              {canManage ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDelete}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] hover:opacity-90"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('delete')}</span>
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {v.status === 'pending' && canApprove ? (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setRejecting((r) => !r)}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--danger-soft)] px-3.5 text-xs font-medium text-[var(--danger-text)]"
                  >
                    <XCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('actionReject')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleApprove}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vs-hover-primary"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('actionApprove')}</span>
                  </button>
                </>
              ) : null}

              {v.status === 'approved' && canCheckin ? (
                <>
                  {canManage ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCancel}
                      className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-button-hover)]"
                    >
                      {t('actionCancelVisit')}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCheckin(true)}
                    className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vs-hover-primary"
                  >
                    <LogIn className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {v.requireNda && !v.ndaSigned && sigData
                        ? t('checkinAndSignBtn')
                        : (v.companions?.length ?? 0) > 0
                          ? t('actionCheckinGroup')
                          : t('actionCheckin')}
                    </span>
                  </button>
                </>
              ) : null}

              {v.status === 'checked_in' && canCheckin ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCheckout}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vs-hover-primary"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('actionCheckout')}</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null
      }
    >
      {v ? (
        <div className="space-y-5">
          {/* 超时滞留告警条 */}
          {v.isOverstay ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-[var(--danger-soft)] px-3.5 py-3 text-xs text-[var(--danger-text)]">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold">
                    {t('overstayTag')} · {v.overstayReason}
                  </div>
                  {v.overstayAlertedAt ? (
                    <div className="mt-0.5 text-[11px] opacity-85">
                      {t('overstayAlertedTag')} (
                      {v.overstayAlertedAt.slice(0, 19).replace('T', ' ')})
                    </div>
                  ) : null}
                </div>
              </div>
              {canCheckin ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCheckout}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger)] px-2.5 text-xs font-medium text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{t('actionForceCheckout')}</span>
                </button>
              ) : null}
            </div>
          ) : null}

          {/* 顶部状态与通行二维码区 */}
          <div className="flex flex-col gap-4 rounded-2xl bg-[var(--block-2)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <VisitStatusBadge status={v.status} />
                <NdaStatusBadge
                  requireNda={v.requireNda}
                  ndaSigned={v.ndaSigned}
                />
                <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                  {v.source === 'public'
                    ? t('sourcePublic')
                    : v.source === 'kiosk'
                      ? t('sourceKiosk')
                      : t('sourceInvite')}
                </span>
              </div>
              {showQrPass ? (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t('passCodeLabel')}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xl font-bold tracking-wider text-[var(--primary-text)] select-all">
                      {v.passCode}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyToClipboard(v.passCode)
                        if (ok) {
                          setCopiedCode(true)
                          void showToast('success', t('copied'))
                          setTimeout(() => setCopiedCode(false), 1600)
                        }
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text)]"
                    >
                      {copiedCode ? (
                        <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedCode ? t('copied') : t('copyPassCode')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onPrintBadge(v)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white vs-hover-primary"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>{t('actionPrintBadge')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onShare(v)}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      <span>{t('openShareModal')}</span>
                    </button>
                  </div>
                </div>
              ) : null}
              {v.status === 'rejected' && v.rejectReason ? (
                <div className="text-xs text-[var(--danger-text)]">
                  {v.rejectReason}
                </div>
              ) : null}
            </div>

            {showQrPass && passUrl ? (
              <div className="flex shrink-0 justify-center">
                <QrCodeCanvas
                  value={passUrl}
                  size={108}
                  downloadName={`visitor-pass-${v.passCode}.png`}
                />
              </div>
            ) : null}
          </div>

          {rejecting ? (
            <div className="space-y-2.5 rounded-xl bg-[var(--danger-soft)] p-3.5">
              <div className="text-xs font-semibold text-[var(--danger-text)]">
                {t('rejectPromptTitle')}
              </div>
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder={t('rejectReasonPlaceholder')}
                className="vs-input !bg-[var(--block)]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejecting(false)}
                  className="inline-flex h-8 items-center rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)]"
                >
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRejectSubmit}
                  className="inline-flex h-8 items-center rounded-lg bg-[var(--danger)] px-3.5 text-xs font-medium text-white"
                >
                  {t('confirm')}
                </button>
              </div>
            </div>
          ) : null}

          {/* 核心访客信息网格 */}
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 border-b border-[var(--separator)] pb-4 text-xs sm:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text-3)]">
                <Phone className="h-3.5 w-3.5" />
                <span>{t('fieldVisitorPhone')}</span>
              </div>
              <div className="font-medium text-[var(--text)] tabular-nums">
                {v.visitorPhone}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text-3)]">
                <Building2 className="h-3.5 w-3.5" />
                <span>{t('fieldVisitorCompany')}</span>
              </div>
              <div className="font-medium text-[var(--text)]">
                {v.visitorCompany || '-'}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text-3)]">
                <Users className="h-3.5 w-3.5" />
                <span>{t('fieldHost')}</span>
              </div>
              <div className="flex items-center gap-2">
                <UserChip userid={v.hostUserid} name={v.hostName} />
                {v.hostDept ? (
                  <span className="text-[11px] text-[var(--text-3)]">
                    {v.hostDept}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text-3)]">
                <Calendar className="h-3.5 w-3.5" />
                <span>{t('fieldExpectedAt')}</span>
              </div>
              <div className="font-medium text-[var(--text)] tabular-nums">
                {v.expectedAt.replace('T', ' ')}
                {v.companionCount > 1
                  ? ` · ${v.companionCount} ${t('peopleUnit')}`
                  : ''}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text-3)]">
                <MapPin className="h-3.5 w-3.5" />
                <span>{t('fieldLocation')}</span>
              </div>
              <div className="font-medium text-[var(--text)]">
                {v.receptionLocation || '-'}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--text-3)]">
                <Car className="h-3.5 w-3.5" />
                <span>
                  {t('fieldPlateNumber')} / {t('badgeParkingLabel')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-medium text-[var(--text)]">
                <span>{v.plateNumber || '-'}</span>
                {v.parkingSpotCode ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--primary-text)]">
                    <ParkingCircle className="h-3 w-3 shrink-0" />
                    <span>{v.parkingSpotCode}</span>
                  </span>
                ) : null}
              </div>
            </div>

            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center gap-1.5 text-[var(--text-3)]">
                <Package className="h-3.5 w-3.5" />
                <span>
                  {t('fieldPurpose')} / {t('fieldBelongings')}
                </span>
              </div>
              <div className="font-medium text-[var(--text)]">
                {v.purpose || '-'}
                {v.belongings ? ` · ${v.belongings}` : ''}
              </div>
            </div>

            {v.notes ? (
              <div className="space-y-1 sm:col-span-2">
                <div className="text-[var(--text-3)]">{t('fieldNotes')}</div>
                <div className="text-[var(--text-2)]">{v.notes}</div>
              </div>
            ) : null}
          </div>

          {/* 团体随行人员逐人核验清单 */}
          {(v.companions?.length ?? 0) > 0 ? (
            <div className="space-y-2.5 border-b border-[var(--separator)] pb-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                  <Users className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>
                    {t('companionsSectionTitle')}（{v.companions.length} 位随行）
                  </span>
                </div>
                {v.status === 'approved' && canCheckin ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCheckin(false)}
                    className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    {t('actionCheckinPrimary')}
                  </button>
                ) : null}
              </div>

              <div className="space-y-2">
                {v.companions.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--text)]">
                          {c.name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            c.status === 'checked_in'
                              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              : c.status === 'checked_out'
                                ? 'bg-[var(--fill)] text-[var(--text-3)]'
                                : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                          }`}
                        >
                          {c.status === 'checked_in'
                            ? t('companionStatusCheckedIn')
                            : c.status === 'checked_out'
                              ? t('companionStatusCheckedOut')
                              : t('companionStatusExpected')}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-3 text-[11px] text-[var(--text-3)] tabular-nums">
                        {c.phone ? <span>{c.phone}</span> : null}
                        {c.idNo ? <span>证件：{c.idNo}</span> : null}
                      </div>
                    </div>

                    {canCheckin &&
                    (v.status === 'approved' || v.status === 'checked_in') ? (
                      <div className="flex items-center gap-1.5">
                        {c.status === 'expected' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleCompanionToggle(c, 'checkin')
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                          >
                            <LogIn className="h-3 w-3" />
                            <span>{t('actionCheckin')}</span>
                          </button>
                        ) : null}
                        {c.status === 'checked_in' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleCompanionToggle(c, 'checkout')
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                          >
                            <LogOut className="h-3 w-3" />
                            <span>{t('actionCheckout')}</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* 到达通知状态 */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Bell className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--text)]">
                  {t('arrivalNotifyTitle')}
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  {v.arrivalNotified
                    ? `${t('arrivalNotifySent')}${v.arrivalNotifiedAt ? ` (${v.arrivalNotifiedAt.slice(0, 19).replace('T', ' ')})` : ''}`
                    : v.arrivalNotifyStatus === 'failed'
                      ? t('arrivalNotifyFailed')
                      : t('arrivalNotifyPending')}
                </div>
              </div>
            </div>
            {(v.status === 'checked_in' || v.status === 'approved') &&
            canCheckin &&
            v.hostUserid > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleResendNotify}
                className="inline-flex h-7 shrink-0 items-center rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)] whitespace-nowrap"
              >
                {t('actionResendNotify')}
              </button>
            ) : null}
          </div>

          {/* 入场保密协议 NDA 手写签名留档区 */}
          {v.requireNda ? (
            <div className="space-y-3 border-t border-[var(--separator)] pt-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                  <FileSignature className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>{ndaTitle || t('ndaSectionTitle')}</span>
                </div>
                {!v.ndaSigned &&
                canCheckin &&
                v.status !== 'rejected' &&
                v.status !== 'cancelled' ? (
                  <button
                    type="button"
                    onClick={() => setShowSignPad((s) => !s)}
                    className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    {showSignPad ? t('cancel') : t('ndaSignNow')}
                  </button>
                ) : null}
              </div>

              {v.ndaSigned ? (
                <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                    <span>
                      {t('ndaSignerLabel')}：
                      <strong className="text-[var(--text)]">
                        {v.ndaSignerName || v.visitorName}
                      </strong>
                    </span>
                    <span className="tabular-nums text-[var(--text-3)]">
                      {t('ndaSignedAtLabel')}：
                      {v.ndaSignedAt
                        ? v.ndaSignedAt.slice(0, 19).replace('T', ' ')
                        : '-'}
                    </span>
                  </div>
                  {v.ndaSignatureData ? (
                    <div className="flex items-center justify-center rounded-xl bg-white p-3">
                      <img
                        src={v.ndaSignatureData}
                        alt="NDA Signature"
                        className="max-h-24 w-auto object-contain"
                      />
                    </div>
                  ) : null}
                </div>
              ) : showSignPad ? (
                <div className="space-y-3">
                  {ndaContent ? (
                    <div className="max-h-32 overflow-y-auto rounded-xl bg-[var(--block-2)] p-3 text-xs leading-relaxed text-[var(--text-2)] whitespace-pre-wrap">
                      {ndaContent}
                    </div>
                  ) : null}
                  <SignaturePad onChange={setSigData} height={150} />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={!sigData || busy}
                      onClick={handleSignNdaOnly}
                      className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white disabled:opacity-40"
                    >
                      {t('ndaSubmitSign')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
                  {t('checkinNdaRequiredWarn')}
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </Drawer>
  )
}
