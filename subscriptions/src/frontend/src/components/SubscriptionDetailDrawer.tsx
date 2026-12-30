import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Bell,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  ListTodo,
  Paperclip,
  PauseCircle,
  Pencil,
  PieChart,
  PlayCircle,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Trash2,
  TrendingUp,
  Upload,
  UserMinus,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  AutoRenewBadge,
  CategoryBadge,
  CycleText,
  DueCountdownText,
  OwnerPickerButton,
  PriceChangeBadge,
  SeatUsageBadge,
  StatusBadge,
  UserChip,
} from '@/components/SubscriptionBadges'
import {
  changeSubscriptionStatusApi,
  createSeatApi,
  createUploadShortLinkApi,
  deleteSeatApi,
  deleteSubscriptionApi,
  fetchSubscriptionDetail,
  reclaimSeatApi,
  recordRenewalApi,
  updateSeatApi,
  uploadReceiptApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  advanceBillingDateClient,
  formatDateTime,
  formatFileSize,
  formatMoney,
  todayIsoDate,
} from '@/lib/domain'
import {
  confirmAction,
  createRenewalTaskSafe,
  pickHostUsers,
  previewImagesSafe,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  AlertLog,
  PriceHistoryPoint,
  RenewalRecord,
  SeatStatus,
  SubscriptionItem,
  SubscriptionSeat,
  UploadedFileRecord,
} from '@/lib/types'

interface SubscriptionDetailDrawerProps {
  subscriptionId: string | null
  onClose: () => void
  onEdit: (sub: SubscriptionItem) => void
  onMutated: () => void
}

export function SubscriptionDetailDrawer({
  subscriptionId,
  onClose,
  onEdit,
  onMutated,
}: SubscriptionDetailDrawerProps) {
  const { locale, t } = useLocale()
  const open = Boolean(subscriptionId)
  const { rendered, state } = useAnimatedPresence(open, 200)

  const [sub, setSub] = useState<SubscriptionItem | null>(null)
  const [renewals, setRenewals] = useState<Array<RenewalRecord>>([])
  const [alertLogs, setAlertLogs] = useState<Array<AlertLog>>([])
  const [seats, setSeats] = useState<Array<SubscriptionSeat>>([])
  const [priceHistory, setPriceHistory] = useState<Array<PriceHistoryPoint>>([])
  const [canManage, setCanManage] = useState(false)
  const [busy, setBusy] = useState(false)

  // Inline assign-seat form state
  const [seatFormOpen, setSeatFormOpen] = useState(false)
  const [seatUserId, setSeatUserId] = useState(0)
  const [seatUserName, setSeatUserName] = useState('')
  const [seatUserAvatar, setSeatUserAvatar] = useState('')
  const [seatEmail, setSeatEmail] = useState('')
  const [seatAssignedDate, setSeatAssignedDate] = useState(todayIsoDate())
  const [seatLastActiveDate, setSeatLastActiveDate] = useState(todayIsoDate())
  const [seatStatus, setSeatStatus] = useState<SeatStatus>('active')
  const [seatNote, setSeatNote] = useState('')

  // Inline renewal form state
  const [renewOpen, setRenewOpen] = useState(false)
  const [paidDate, setPaidDate] = useState(todayIsoDate())
  const [paidAmount, setPaidAmount] = useState('')
  const [nextDue, setNextDue] = useState('')
  const [invoiceNo, setInvoiceNo] = useState('')
  const [renewNote, setRenewNote] = useState('')
  const [uploadedFiles, setUploadedFiles] = useState<Array<UploadedFileRecord>>(
    [],
  )
  const [uploading, setUploading] = useState(false)
  const [lightbox, setLightbox] = useState<{
    url: string
    filename: string
  } | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Freeze displayed record during exit animation so there is zero content flicker
  const frozenSubRef = useRef<SubscriptionItem | null>(null)
  if (open && sub) frozenSubRef.current = sub
  const display = open ? (sub ?? frozenSubRef.current) : frozenSubRef.current

  useBackLayer(open && !lightbox, onClose)
  useBackLayer(Boolean(lightbox), () => setLightbox(null))

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadDetail = useCallback(async (id: string) => {
    try {
      const res = await fetchSubscriptionDetail(id)
      setSub(res.subscription)
      setRenewals(res.renewals ?? [])
      setAlertLogs(res.alertLogs ?? [])
      setSeats(res.seats ?? [])
      setPriceHistory(res.priceHistory ?? [])
      setCanManage(Boolean(res.canManage))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [])

  useEffect(() => {
    if (subscriptionId) {
      setRenewOpen(false)
      setSeatFormOpen(false)
      void loadDetail(subscriptionId)
    }
  }, [subscriptionId, loadDetail])

  // Reset inline renewal/seat state only after exit unmount completes
  useEffect(() => {
    if (!rendered) {
      setRenewOpen(false)
      setSeatFormOpen(false)
      setUploadedFiles([])
      setInvoiceNo('')
      setRenewNote('')
    }
  }, [rendered])

  function openSeatForm() {
    const today = todayIsoDate()
    setSeatUserId(0)
    setSeatUserName('')
    setSeatUserAvatar('')
    setSeatEmail('')
    setSeatAssignedDate(today)
    setSeatLastActiveDate(today)
    setSeatStatus('active')
    setSeatNote('')
    setSeatFormOpen(true)
  }

  async function handlePickSeatUser() {
    const picked = await pickHostUsers({
      selected: seatUserId > 0 ? [seatUserId] : undefined,
      max: 1,
    })
    if (!picked) return
    if (picked.length === 0) {
      setSeatUserId(0)
      setSeatUserName('')
      setSeatUserAvatar('')
      return
    }
    const u = picked[0]
    setSeatUserId(u.userid)
    setSeatUserName(u.nickname)
    setSeatUserAvatar(u.avatar || '')
    if (u.email && !seatEmail) setSeatEmail(u.email)
  }

  async function handleSubmitSeat(e: React.FormEvent) {
    e.preventDefault()
    if (!sub) return
    if (!seatUserName.trim() && !seatEmail.trim() && seatUserId <= 0) {
      await showToast('warning', t('seats.userOrEmailRequired'))
      return
    }
    setBusy(true)
    try {
      await createSeatApi(sub.id, {
        userid: seatUserId,
        userName: seatUserName.trim(),
        userAvatar: seatUserAvatar,
        accountEmail: seatEmail.trim(),
        assignedDate: seatAssignedDate,
        lastActiveDate: seatLastActiveDate,
        status: seatStatus,
        note: seatNote.trim(),
      })
      await showToast('success', t('seats.toastAssigned'))
      setSeatFormOpen(false)
      await loadDetail(sub.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleSeatStatus(seat: SubscriptionSeat, nextStatus: SeatStatus) {
    if (!sub) return
    setBusy(true)
    try {
      await updateSeatApi(sub.id, seat.id, {
        status: nextStatus,
        lastActiveDate: nextStatus === 'active' ? todayIsoDate() : seat.lastActiveDate,
        note: seat.note,
      })
      await showToast('success', t('seats.toastUpdated'))
      await loadDetail(sub.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleReclaimSeat(seat: SubscriptionSeat) {
    if (!sub) return
    const unitMonthly = sub.seatSummary?.unitMonthlyCny ?? 0
    const ok = await confirmAction({
      title: t('seats.confirmReclaimTitle'),
      content: t('seats.confirmReclaimContent', {
        user: seat.userName || seat.accountEmail,
        monthly: formatMoney(unitMonthly, 'CNY'),
      }),
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await reclaimSeatApi(sub.id, seat.id)
      await showToast('success', t('seats.toastReclaimed'))
      await loadDetail(sub.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteSeat(seat: SubscriptionSeat) {
    if (!sub) return
    const ok = await confirmAction({
      title: t('seats.confirmDeleteTitle'),
      content: t('seats.confirmDeleteContent', {
        user: seat.userName || seat.accountEmail,
      }),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteSeatApi(sub.id, seat.id)
      await showToast('success', t('seats.toastDeleted'))
      await loadDetail(sub.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function openRenewPanel(target: SubscriptionItem) {
    setPaidDate(todayIsoDate())
    setPaidAmount(String(target.amount))
    setNextDue(
      advanceBillingDateClient(
        target.nextBillingDate,
        target.billingCycle,
        target.customCycleDays,
      ),
    )
    setInvoiceNo('')
    setRenewNote('')
    setUploadedFiles([])
    setRenewOpen(true)
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length === 0) return
    setUploading(true)
    try {
      for (const f of files) {
        const res = await uploadReceiptApi(f)
        setUploadedFiles((prev) => [...prev, res.file])
      }
      await showToast('success', t('toast.uploadSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  async function handleSubmitRenewal(e: React.FormEvent) {
    e.preventDefault()
    if (!sub) return
    const amt = Number(paidAmount)
    if (!Number.isFinite(amt) || amt < 0) {
      await showToast('warning', t('toast.amountInvalid'))
      return
    }
    setBusy(true)
    try {
      await recordRenewalApi(sub.id, {
        paidDate,
        amount: amt,
        currency: sub.currency,
        exchangeRate: sub.exchangeRate,
        nextBillingDate: nextDue,
        invoiceNo: invoiceNo.trim(),
        note: renewNote.trim(),
        attachmentIds: uploadedFiles.map((f) => f.id),
      })
      await showToast('success', t('toast.renewed'))
      setRenewOpen(false)
      setUploadedFiles([])
      await loadDetail(sub.id)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleStatusAction(action: 'pause' | 'resume' | 'archive') {
    if (!sub) return
    const titleKey =
      action === 'pause'
        ? 'confirm.pauseTitle'
        : action === 'resume'
          ? 'confirm.resumeTitle'
          : 'confirm.archiveTitle'
    const contentKey =
      action === 'pause'
        ? 'confirm.pauseContent'
        : action === 'resume'
          ? 'confirm.resumeContent'
          : 'confirm.archiveContent'
    const ok = await confirmAction({
      title: t(titleKey),
      content: t(contentKey, { name: sub.name }),
      okType: action === 'archive' ? 'warning' : 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await changeSubscriptionStatusApi(sub.id, action)
      setSub(res.subscription)
      await showToast('success', t('toast.statusChanged'))
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete() {
    if (!sub) return
    const ok = await confirmAction({
      title: t('confirm.deleteTitle'),
      content: t('confirm.deleteContent', { name: sub.name }),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await deleteSubscriptionApi(sub.id)
      await showToast('success', t('toast.deleted'))
      onMutated()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handlePreviewFile(file: UploadedFileRecord) {
    try {
      const link = await createUploadShortLinkApi(file.id, true)
      if (file.isImage) {
        const handled = await previewImagesSafe([link.url], 0)
        if (!handled) {
          setLightbox({ url: link.url, filename: file.filename })
        }
      } else {
        window.open(link.url, '_blank', 'noopener,noreferrer')
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  if (!rendered) return null

  return (
    <>
      <div className="fixed inset-0 z-50 flex justify-end">
        <div
          data-state={state}
          onClick={onClose}
          className="sub-backdrop fixed inset-0 bg-[var(--mask)]"
        />
        <aside
          role="dialog"
          aria-modal="true"
          data-state={state}
          className="sub-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[600px]"
          style={{ boxShadow: 'var(--drawer-shadow)' }}
        >
          {/* Drawer Header: close button STRICTLY on LEFT of title */}
          <header className="sub-drawer-header border-b border-[var(--separator)]">
            <button
              type="button"
              onClick={onClose}
              aria-label={t('form.cancel')}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
            >
              <ArrowLeft className="size-4 md:hidden" />
              <X className="hidden size-4 md:block" />
            </button>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
                {display?.name ?? '...'}
              </h2>
              {display && (
                <div className="mt-0.5 flex items-center gap-2 text-[12px] text-[var(--text-3)]">
                  <span className="tabular-nums">{display.subNo}</span>
                  <span>{t(`cat.${display.category}`)}</span>
                </div>
              )}
            </div>
          </header>

          {/* Single-surface scrollable body (NO inner bordered cards) */}
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
            {display && (
              <>
                {/* Status + Auto-Renew + Price Change Strip */}
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    status={display.effectiveStatus}
                    isOverdue={display.isOverdue}
                  />
                  <CategoryBadge category={display.category} />
                  <AutoRenewBadge
                    autoRenew={display.autoRenew}
                    isZombieRisk={display.isZombieRisk}
                  />
                  <PriceChangeBadge percent={display.priceChangePercent} />
                  <SeatUsageBadge
                    seatManaged={display.seatManaged}
                    summary={display.seatSummary}
                  />
                  <span className="ml-auto text-[12px] text-[var(--text-3)]">
                    <CycleText
                      cycle={display.billingCycle}
                      customDays={display.customCycleDays}
                    />
                  </span>
                </div>

                {/* Zombie Risk Warning Banner */}
                {display.isZombieRisk && (
                  <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] px-3.5 py-3 text-[12px] text-[var(--warning-text)]">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <div>
                      <div className="font-semibold">
                        {t('detail.zombieBannerTitle')}
                      </div>
                      <div className="mt-0.5 opacity-90">
                        {t('detail.zombieBannerDesc')}
                      </div>
                    </div>
                  </div>
                )}

                {/* 3 Cost Metrics Flat Strip */}
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--fill-subtle)] p-3.5 tabular-nums">
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('detail.cycleSpend')}
                    </div>
                    <div className="mt-1 text-[16px] font-semibold text-[var(--text)]">
                      {formatMoney(display.amount, display.currency)}
                    </div>
                    {display.currency !== 'CNY' && (
                      <div className="text-[11px] text-[var(--text-3)]">
                        ≈ {formatMoney(display.amountCny, 'CNY')}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('detail.monthlyNormalized')}
                    </div>
                    <div className="mt-1 text-[16px] font-semibold text-[var(--primary-text)]">
                      {formatMoney(display.monthlyCostCny, 'CNY')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('detail.annualNormalized')}
                    </div>
                    <div className="mt-1 text-[16px] font-semibold text-[var(--text)]">
                      {formatMoney(display.annualCostCny, 'CNY')}
                    </div>
                  </div>
                </div>

                {/* Inline Record Renewal Form */}
                {renewOpen && sub && (
                  <form
                    onSubmit={(e) => void handleSubmitRenewal(e)}
                    className="space-y-3 rounded-xl bg-[var(--block-2)] p-4"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
                        <Receipt className="size-4 text-[var(--primary-text)]" />
                        <span>{t('detail.renewFormTitle')}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRenewOpen(false)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                      >
                        <X className="size-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="space-y-1 min-w-0">
                        <label className="block text-[12px] text-[var(--text-2)]">
                          {t('detail.paidDate')}
                        </label>
                        <input
                          type="date"
                          value={paidDate}
                          onChange={(e) => setPaidDate(e.target.value)}
                          className="sub-input"
                        />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <label className="block text-[12px] text-[var(--text-2)]">
                          {t('detail.paidAmount')} ({sub.currency})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={paidAmount}
                          onChange={(e) => setPaidAmount(e.target.value)}
                          className="sub-input tabular-nums"
                        />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <label className="block text-[12px] text-[var(--text-2)]">
                          {t('detail.nextDueAfterRenew')}
                        </label>
                        <input
                          type="date"
                          value={nextDue}
                          onChange={(e) => setNextDue(e.target.value)}
                          className="sub-input"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1 min-w-0">
                        <label className="block text-[12px] text-[var(--text-2)]">
                          {t('detail.invoiceNo')}
                        </label>
                        <input
                          type="text"
                          value={invoiceNo}
                          onChange={(e) => setInvoiceNo(e.target.value)}
                          placeholder={t('detail.invoicePlaceholder')}
                          className="sub-input"
                        />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <label className="block text-[12px] text-[var(--text-2)]">
                          {t('detail.renewNote')}
                        </label>
                        <input
                          type="text"
                          value={renewNote}
                          onChange={(e) => setRenewNote(e.target.value)}
                          placeholder={t('detail.renewNotePlaceholder')}
                          className="sub-input"
                        />
                      </div>
                    </div>

                    {/* Receipt Upload */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-60"
                        >
                          <Upload className="size-3.5" />
                          <span>
                            {uploading
                              ? t('detail.uploading')
                              : t('detail.uploadReceipt')}
                          </span>
                        </button>
                        <span className="text-[11px] text-[var(--text-3)]">
                          {t('detail.uploadHint')}
                        </span>
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          accept=".jpg,.jpeg,.png,.webp,.pdf"
                          className="hidden"
                          onChange={(e) => void handleFileSelect(e)}
                        />
                      </div>

                      {uploadedFiles.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {uploadedFiles.map((f) => (
                            <span
                              key={f.id}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 py-1 text-[12px] text-[var(--text)]"
                            >
                              <Paperclip className="size-3 text-[var(--text-3)]" />
                              <span className="max-w-[160px] truncate">
                                {f.filename}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setUploadedFiles((prev) =>
                                    prev.filter((x) => x.id !== f.id),
                                  )
                                }
                                className="text-[var(--text-3)] hover:text-[var(--danger)]"
                              >
                                <X className="size-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setRenewOpen(false)}
                        className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                      >
                        {t('form.cancel')}
                      </button>
                      <button
                        type="submit"
                        disabled={busy || uploading}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-[12px] font-medium text-white sub-hover-primary disabled:opacity-60"
                      >
                        <CheckCircle2 className="size-3.5" />
                        <span>{t('detail.submitRenew')}</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* Basic Metadata Grid */}
                <section className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                  <h3 className="text-[13px] font-semibold text-[var(--text)]">
                    {t('detail.basicInfo')}
                  </h3>
                  <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-[13px] sm:grid-cols-2">
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-[12px] text-[var(--text-3)]">
                        {t('detail.vendor')}
                      </dt>
                      <dd className="text-[var(--text)]">
                        {display.vendor || '-'}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-[12px] text-[var(--text-3)]">
                        {t('detail.department')}
                      </dt>
                      <dd className="text-[var(--text)]">
                        {display.department || '-'}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-[12px] text-[var(--text-3)]">
                        {t('detail.nextDue')}
                      </dt>
                      <dd className="flex items-center gap-2 tabular-nums">
                        <span className="font-medium text-[var(--text)]">
                          {display.nextBillingDate}
                        </span>
                        <DueCountdownText
                          daysUntilDue={display.daysUntilDue}
                          status={display.status}
                        />
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-[12px] text-[var(--text-3)]">
                        {t('detail.startDate')}
                      </dt>
                      <dd className="text-[var(--text)] tabular-nums">
                        {display.startDate || '-'}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-[12px] text-[var(--text-3)]">
                        {t('detail.owner')}
                      </dt>
                      <dd>
                        <UserChip
                          userid={display.ownerId}
                          name={display.ownerName}
                          avatar={display.ownerAvatar}
                        />
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-[12px] text-[var(--text-3)]">
                        {t('detail.notifyGroup')}
                      </dt>
                      <dd className="text-[var(--text)]">
                        {display.notifyDialogId > 0
                          ? display.notifyDialogName ||
                            `#${display.notifyDialogId}`
                          : t('detail.defaultGroup')}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 sm:col-span-2">
                      <dt className="text-[12px] text-[var(--text-3)]">
                        {t('detail.accountInfo')}
                      </dt>
                      <dd className="break-all text-[var(--text)]">
                        {display.accountInfo || '-'}
                      </dd>
                    </div>
                    {display.notes && (
                      <div className="flex flex-col gap-0.5 sm:col-span-2">
                        <dt className="text-[12px] text-[var(--text-3)]">
                          {t('detail.notes')}
                        </dt>
                        <dd className="whitespace-pre-wrap text-[var(--text-2)]">
                          {display.notes}
                        </dd>
                      </div>
                    )}
                    {display.allocations && display.allocations.length > 0 && (
                      <div className="flex flex-col gap-1.5 sm:col-span-2 pt-1">
                        <dt className="flex items-center gap-1.5 text-[12px] text-[var(--text-3)]">
                          <PieChart className="size-3.5 text-[var(--info-text)]" />
                          <span>{t('alloc.detailTitle')}</span>
                        </dt>
                        <dd className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          {display.allocations.map((a) => (
                            <div
                              key={a.department}
                              className="flex items-center justify-between gap-2 rounded-lg bg-[var(--fill-subtle)] px-2.5 py-1.5 text-[12px] tabular-nums"
                            >
                              <span className="truncate font-medium text-[var(--text)]">
                                {a.department}
                              </span>
                              <span className="shrink-0 text-[var(--text-2)]">
                                {a.percent}% ·{' '}
                                {formatMoney(
                                  (display.monthlyCostCny * a.percent) / 100,
                                  'CNY',
                                )}
                                /{t('dashboard.monthlyLabel')}
                              </span>
                            </div>
                          ))}
                        </dd>
                      </div>
                    )}
                  </dl>
                </section>

                {/* Software Seats & Assignment Ledger */}
                {(display.seatManaged || seats.length > 0 || display.category === 'saas') && (
                  <section className="space-y-3 border-t border-[var(--separator)] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Users className="size-4 text-[var(--primary-text)]" />
                        <h3 className="text-[13px] font-semibold text-[var(--text)]">
                          {t('seats.title')}
                        </h3>
                      </div>
                      {canManage && display.status !== 'archived' && (
                        <button
                          type="button"
                          onClick={openSeatForm}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
                        >
                          <Plus className="size-3.5" />
                          <span>{t('seats.assignBtn')}</span>
                        </button>
                      )}
                    </div>

                    {/* Seat Summary + Idle Waste Banner */}
                    {display.seatManaged && display.seatSummary.totalSeats > 0 && (
                      <div className="space-y-2.5 rounded-xl bg-[var(--fill-subtle)] p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums">
                          <div className="flex items-center gap-2">
                            <span className="text-[14px] font-semibold text-[var(--text)]">
                              {t('seats.assignedSummary', {
                                assigned: display.seatSummary.assignedCount,
                                total: display.seatSummary.totalSeats,
                              })}
                            </span>
                            <span className="text-[var(--text-3)]">
                              ({display.seatSummary.utilizationPercent}%)
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="rounded bg-[var(--primary-soft)] px-1.5 py-0.5 font-medium text-[var(--primary-text)]">
                              {t('seats.activeCount', {
                                count: display.seatSummary.activeCount,
                              })}
                            </span>
                            {display.seatSummary.idleCount > 0 && (
                              <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 font-medium text-[var(--warning-text)]">
                                {t('seats.idleCount', {
                                  count: display.seatSummary.idleCount,
                                })}
                              </span>
                            )}
                            {display.seatSummary.reclaimedCount > 0 && (
                              <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[var(--text-3)]">
                                {t('seats.reclaimedCount', {
                                  count: display.seatSummary.reclaimedCount,
                                })}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                          <div className="flex h-full w-full">
                            <div
                              className="h-full bg-[var(--brand)] transition-all"
                              style={{
                                width: `${Math.min(
                                  100,
                                  (display.seatSummary.activeCount /
                                    display.seatSummary.totalSeats) *
                                    100,
                                )}%`,
                              }}
                            />
                            <div
                              className="h-full bg-[var(--warning)] transition-all"
                              style={{
                                width: `${Math.min(
                                  100,
                                  (display.seatSummary.idleCount /
                                    display.seatSummary.totalSeats) *
                                    100,
                                )}%`,
                              }}
                            />
                          </div>
                        </div>

                        {display.seatSummary.idleCount > 0 &&
                          display.seatSummary.wastedMonthlyCny > 0 && (
                            <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--warning-soft)] px-3 py-2 text-[12px] font-medium text-[var(--warning-text)] tabular-nums">
                              <span className="flex items-center gap-1.5">
                                <AlertTriangle className="size-3.5 shrink-0" />
                                <span>
                                  {t('seats.idleBadge', {
                                    count: display.seatSummary.idleCount,
                                  })}
                                </span>
                              </span>
                              <span>
                                {t('seats.wasteEstimate', {
                                  monthly: formatMoney(
                                    display.seatSummary.wastedMonthlyCny,
                                    'CNY',
                                  ),
                                  annual: formatMoney(
                                    display.seatSummary.reclaimableAnnualCny,
                                    'CNY',
                                  ),
                                })}
                              </span>
                            </div>
                          )}
                      </div>
                    )}

                    {/* Inline Assign Seat Form */}
                    {seatFormOpen && sub && (
                      <form
                        onSubmit={(e) => void handleSubmitSeat(e)}
                        className="space-y-3 rounded-xl bg-[var(--block-2)] p-3.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[13px] font-semibold text-[var(--text)]">
                            {t('seats.assignBtn')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setSeatFormOpen(false)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                          >
                            <X className="size-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div className="space-y-1 min-w-0">
                            <label className="block text-[12px] text-[var(--text-2)]">
                              {t('seats.pickUser')}
                            </label>
                            <OwnerPickerButton
                              userid={seatUserId}
                              name={seatUserName}
                              avatar={seatUserAvatar}
                              placeholder={t('seats.pickUser')}
                              onClick={() => void handlePickSeatUser()}
                            />
                          </div>
                          <div className="space-y-1 min-w-0">
                            <label className="block text-[12px] text-[var(--text-2)]">
                              {t('seats.userName')}
                            </label>
                            <input
                              type="text"
                              value={seatUserName}
                              onChange={(e) => setSeatUserName(e.target.value)}
                              placeholder={t('seats.userNamePlaceholder')}
                              className="sub-input"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div className="space-y-1 min-w-0">
                            <label className="block text-[12px] text-[var(--text-2)]">
                              {t('seats.accountEmail')}
                            </label>
                            <input
                              type="text"
                              value={seatEmail}
                              onChange={(e) => setSeatEmail(e.target.value)}
                              placeholder={t('seats.accountEmailPlaceholder')}
                              className="sub-input"
                            />
                          </div>
                          <div className="space-y-1 min-w-0">
                            <label className="block text-[12px] text-[var(--text-2)]">
                              {t('seats.status')}
                            </label>
                            <AppSelect
                              value={seatStatus}
                              onValueChange={(v) =>
                                setSeatStatus(v as SeatStatus)
                              }
                              options={[
                                { value: 'active', label: t('seats.statusActive') },
                                { value: 'idle', label: t('seats.statusIdle') },
                              ]}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div className="space-y-1 min-w-0">
                            <label className="block text-[12px] text-[var(--text-2)]">
                              {t('seats.assignedDate')}
                            </label>
                            <input
                              type="date"
                              value={seatAssignedDate}
                              onChange={(e) =>
                                setSeatAssignedDate(e.target.value)
                              }
                              className="sub-input"
                            />
                          </div>
                          <div className="space-y-1 min-w-0">
                            <label className="block text-[12px] text-[var(--text-2)]">
                              {t('seats.lastActiveDate')}
                            </label>
                            <input
                              type="date"
                              value={seatLastActiveDate}
                              onChange={(e) =>
                                setSeatLastActiveDate(e.target.value)
                              }
                              className="sub-input"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[12px] text-[var(--text-2)]">
                            {t('seats.note')}
                          </label>
                          <input
                            type="text"
                            value={seatNote}
                            onChange={(e) => setSeatNote(e.target.value)}
                            placeholder={t('seats.notePlaceholder')}
                            className="sub-input"
                          />
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setSeatFormOpen(false)}
                            className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                          >
                            {t('form.cancel')}
                          </button>
                          <button
                            type="submit"
                            disabled={busy}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-[12px] font-medium text-white sub-hover-primary disabled:opacity-60"
                          >
                            <CheckCircle2 className="size-3.5" />
                            <span>{t('seats.assignBtn')}</span>
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Seat Assignment List */}
                    {seats.length === 0 ? (
                      <p className="text-[12px] text-[var(--text-3)]">
                        {t('seats.empty')}
                      </p>
                    ) : (
                      <div className="divide-y divide-[var(--separator)]">
                        {seats.map((seat) => (
                          <div
                            key={seat.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-1"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <UserChip
                                  userid={seat.userid}
                                  name={seat.userName}
                                  avatar={seat.userAvatar}
                                />
                                {seat.status === 'active' && (
                                  <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--primary-text)]">
                                    {t('seats.statusActive')}
                                  </span>
                                )}
                                {seat.status === 'idle' && (
                                  <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--warning-text)]">
                                    {t('seats.statusIdle')}
                                  </span>
                                )}
                                {seat.status === 'reclaimed' && (
                                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium leading-none text-[var(--text-3)]">
                                    {t('seats.statusReclaimed')}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                                {seat.accountEmail && (
                                  <span>{seat.accountEmail}</span>
                                )}
                                {seat.lastActiveDate && (
                                  <span>
                                    {t('seats.lastActiveDate')}:{' '}
                                    {seat.lastActiveDate}
                                  </span>
                                )}
                                {seat.note && <span>{seat.note}</span>}
                              </div>
                            </div>

                            {canManage && (
                              <div className="flex shrink-0 items-center gap-1.5">
                                {seat.status === 'active' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleToggleSeatStatus(seat, 'idle')
                                    }
                                    className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)] whitespace-nowrap"
                                  >
                                    {t('seats.markIdle')}
                                  </button>
                                )}
                                {seat.status === 'idle' && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void handleToggleSeatStatus(
                                          seat,
                                          'active',
                                        )
                                      }
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)] whitespace-nowrap"
                                    >
                                      <RotateCcw className="size-3" />
                                      <span>{t('seats.markActive')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void handleReclaimSeat(seat)}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2.5 text-[11px] font-semibold text-[var(--warning-text)] transition-opacity hover:opacity-85 whitespace-nowrap"
                                    >
                                      <UserMinus className="size-3" />
                                      <span>{t('seats.reclaim')}</span>
                                    </button>
                                  </>
                                )}
                                {seat.status === 'reclaimed' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDeleteSeat(seat)}
                                    className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-[11px] text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] whitespace-nowrap"
                                  >
                                    {t('seats.remove')}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* Historical Price Trend */}
                {priceHistory.length > 0 && (
                  <section className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <TrendingUp className="size-4 text-[var(--info-text)]" />
                        <h3 className="text-[13px] font-semibold text-[var(--text)]">
                          {t('price.historyTitle')}
                        </h3>
                      </div>
                      <PriceChangeBadge percent={display.priceChangePercent} />
                    </div>
                    {(() => {
                      const maxCny = Math.max(
                        1,
                        ...priceHistory.map((p) => p.amountCny),
                      )
                      return (
                        <div className="space-y-2">
                          {priceHistory.map((pt, idx) => {
                            const prev = idx > 0 ? priceHistory[idx - 1] : null
                            const deltaPct =
                              prev && prev.amountCny > 0
                                ? Math.round(
                                    ((pt.amountCny - prev.amountCny) /
                                      prev.amountCny) *
                                      1000,
                                  ) / 10
                                : null
                            const srcKey =
                              pt.source === 'renewal'
                                ? 'price.sourceRenewal'
                                : pt.source === 'update'
                                  ? 'price.sourceUpdate'
                                  : pt.source === 'import'
                                    ? 'price.sourceImport'
                                    : 'price.sourceInitial'
                            const barPct = Math.max(
                              12,
                              Math.min(100, (pt.amountCny / maxCny) * 100),
                            )
                            return (
                              <div
                                key={pt.id}
                                className="space-y-1 rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-[12px]"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                                  <div className="flex items-center gap-2">
                                    <span className="font-medium text-[var(--text)]">
                                      {pt.recordedDate}
                                    </span>
                                    <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]">
                                      {t(srcKey)}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-[var(--text)]">
                                      {formatMoney(pt.amount, pt.currency)}
                                    </span>
                                    {pt.currency !== 'CNY' && (
                                      <span className="text-[11px] text-[var(--text-3)]">
                                        ({formatMoney(pt.amountCny, 'CNY')})
                                      </span>
                                    )}
                                    <PriceChangeBadge percent={deltaPct} />
                                  </div>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${barPct}%`,
                                      backgroundColor:
                                        deltaPct != null && deltaPct > 0
                                          ? 'var(--danger)'
                                          : 'var(--brand)',
                                    }}
                                  />
                                </div>
                                {pt.note && (
                                  <div className="text-[11px] text-[var(--text-3)]">
                                    {pt.note}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )
                    })()}
                  </section>
                )}

                {/* Renewal History & Receipts */}
                <section className="space-y-2.5 border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[13px] font-semibold text-[var(--text)]">
                      {t('detail.renewHistory')}
                    </h3>
                    <span className="text-[12px] text-[var(--text-3)] tabular-nums">
                      {renewals.length}
                    </span>
                  </div>
                  {renewals.length === 0 ? (
                    <p className="text-[12px] text-[var(--text-3)]">
                      {t('detail.noRenewals')}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--separator)]">
                      {renewals.map((r) => (
                        <div key={r.id} className="space-y-1.5 py-3 first:pt-1">
                          <div className="flex items-center justify-between gap-2 text-[13px]">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-[var(--text)] tabular-nums">
                                {formatMoney(r.amount, r.currency)}
                              </span>
                              {r.currency !== 'CNY' && (
                                <span className="text-[12px] text-[var(--text-3)] tabular-nums">
                                  ({formatMoney(r.amountCny, 'CNY')})
                                </span>
                              )}
                              {r.invoiceNo && (
                                <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)] tabular-nums">
                                  {r.invoiceNo}
                                </span>
                              )}
                            </div>
                            <span className="text-[12px] text-[var(--text-3)] tabular-nums">
                              {r.paidDate}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--text-3)] tabular-nums">
                            <span>
                              {t('detail.dueShift')}: {r.previousDueDate} →{' '}
                              {r.nextDueDate}
                            </span>
                            {r.recordedByName && (
                              <span>{r.recordedByName}</span>
                            )}
                          </div>
                          {r.note && (
                            <div className="text-[12px] text-[var(--text-2)]">
                              {r.note}
                            </div>
                          )}
                          {r.attachments.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {r.attachments.map((att) => (
                                <button
                                  key={att.id}
                                  type="button"
                                  onClick={() => void handlePreviewFile(att)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-[12px] text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                                >
                                  {att.isImage ? (
                                    <ImageIcon className="size-3.5 text-[var(--primary-text)]" />
                                  ) : (
                                    <FileText className="size-3.5 text-[var(--info-text)]" />
                                  )}
                                  <span className="max-w-[180px] truncate">
                                    {att.filename}
                                  </span>
                                  <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                                    {formatFileSize(att.size)}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Alert Logs for this subscription */}
                <section className="space-y-2 border-t border-[var(--separator)] pt-4">
                  <div className="flex items-center gap-1.5">
                    <Bell className="size-3.5 text-[var(--text-3)]" />
                    <h3 className="text-[13px] font-semibold text-[var(--text)]">
                      {t('detail.alertLogs')}
                    </h3>
                  </div>
                  {alertLogs.length === 0 ? (
                    <p className="text-[12px] text-[var(--text-3)]">
                      {t('detail.noAlerts')}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--separator)]">
                      {alertLogs.map((lg) => (
                        <div key={lg.id} className="space-y-1 py-2.5 first:pt-1">
                          <div className="flex items-center justify-between gap-2 text-[12px]">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--warning-text)]">
                                {lg.tier}
                              </span>
                              <span className="text-[var(--text-2)]">
                                {lg.targetDesc}
                              </span>
                            </span>
                            <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                              {formatDateTime(lg.sentAt)}
                            </span>
                          </div>
                          <div className="text-[12px] text-[var(--text-3)]">
                            {lg.messageSummary}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>

          {/* Sticky Drawer Footer */}
          {display && canManage && (
            <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
              <div className="flex flex-wrap items-center gap-2">
                {display.status === 'active' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStatusAction('pause')}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[12px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)] whitespace-nowrap"
                  >
                    <PauseCircle className="size-3.5" />
                    <span>{t('detail.pause')}</span>
                  </button>
                )}
                {(display.status === 'paused' ||
                  display.status === 'archived') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStatusAction('resume')}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[12px] font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
                  >
                    <PlayCircle className="size-3.5" />
                    <span>{t('detail.resume')}</span>
                  </button>
                )}
                {display.status !== 'archived' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStatusAction('archive')}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[12px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)] whitespace-nowrap"
                  >
                    <Archive className="size-3.5" />
                    <span>{t('detail.archive')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDelete()}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-[12px] font-medium text-[var(--danger-text)] transition-opacity hover:opacity-85 whitespace-nowrap"
                  >
                    <Trash2 className="size-3.5" />
                    <span>{t('detail.delete')}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {display.status !== 'archived' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (sub) void createRenewalTaskSafe(sub, locale)
                    }}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--info-soft)] px-3 text-[12px] font-medium text-[var(--info-text)] transition-opacity hover:opacity-85 whitespace-nowrap"
                  >
                    <ListTodo className="size-3.5" />
                    <span>{t('task.createRenewal')}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (sub) onEdit(sub)
                  }}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
                >
                  <Pencil className="size-3.5" />
                  <span>{t('detail.edit')}</span>
                </button>
                {display.status !== 'archived' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (sub) openRenewPanel(sub)
                    }}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white transition-colors sub-hover-primary whitespace-nowrap"
                  >
                    <RefreshCw className="size-3.5" />
                    <span>{t('detail.renew')}</span>
                  </button>
                )}
              </div>
            </footer>
          )}
        </aside>
      </div>

      {/* Standalone image preview fallback lightbox (safe area aware) */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-2.5">
              <span className="truncate text-[13px] font-medium text-[var(--text)]">
                {lightbox.filename}
              </span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-[var(--block-2)] p-2">
              <img
                src={lightbox.url}
                alt={lightbox.filename}
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
