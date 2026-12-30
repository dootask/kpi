import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  CloudOff,
  MapPin,
  Minus,
  PackageCheck,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  ScanBarcode,
  Send,
  ShieldAlert,
  WifiOff,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ModalShell, StatusPill, statusTone } from '@/components/CommonUI'
import { SignaturePad } from '@/components/SignaturePad'
import { ApiError, api } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { translateRelation, translateStatus, useLocale } from '@/lib/i18n'
import {
  clearStopDraft,
  enqueuePendingPod,
  generateDeviceEventId,
  loadStopDraft,
  saveStopDraft,
} from '@/lib/offline-queue'
import type {
  DeliveryStop,
  PodLineSubmitPayload,
  PodSubmitPayload,
} from '@/lib/types'

interface LineFormState {
  lineId: string
  orderNo: string
  sku: string
  itemName: string
  unit: string
  dispatchedQty: number
  signedQty: number
  rejectedQty: number
  shortageQty: number
  damagedQty: number
  redeliveryQty: number
  exceptionReason: string
}

interface StopDraft {
  deviceEventId: string
  signerName: string
  signerRelation: string
  isProxySign: boolean
  proxyReason: string
  signatureData: string
  photoIds: Array<string>
  notes: string
  lines: Array<LineFormState>
}

export function DriverStopPage({
  stop,
  pendingSyncCount,
  syncingQueue,
  onSyncQueue,
  onBack,
  onUpdated,
  onOpenShare,
}: {
  stop: DeliveryStop
  pendingSyncCount: number
  syncingQueue: boolean
  onSyncQueue: () => Promise<void>
  onBack: () => void
  onUpdated: (updated: DeliveryStop) => void
  onOpenShare: (stop: DeliveryStop) => void
}) {
  const { locale, L, t } = useLocale()
  useBackLayer(true, onBack, { escape: false })

  const initialLines = useMemo<Array<LineFormState>>(
    () =>
      stop.consignments.flatMap((c) =>
        c.lines.map((l) => ({
          lineId: l.id,
          orderNo: l.orderNo,
          sku: l.sku,
          itemName: l.itemName,
          unit: l.unit,
          dispatchedQty: l.dispatchedQty,
          signedQty:
            l.signedQty +
              l.rejectedQty +
              l.shortageQty +
              l.damagedQty +
              l.redeliveryQty ===
            l.dispatchedQty
              ? l.signedQty
              : l.dispatchedQty,
          rejectedQty: l.rejectedQty,
          shortageQty: l.shortageQty,
          damagedQty: l.damagedQty,
          redeliveryQty: l.redeliveryQty,
          exceptionReason: l.exceptionReason,
        })),
      ),
    [stop],
  )

  const [deviceEventId, setDeviceEventId] = useState<string>(() => {
    const saved = loadStopDraft<StopDraft>(stop.id)
    return saved?.deviceEventId || generateDeviceEventId(stop.id)
  })
  const [scanCode, setScanCode] = useState('')
  const [signerName, setSignerName] = useState<string>(() => {
    const saved = loadStopDraft<StopDraft>(stop.id)
    return saved?.signerName || stop.signerName || stop.contactName || ''
  })
  const [signerRelation, setSignerRelation] = useState<string>(() => {
    const saved = loadStopDraft<StopDraft>(stop.id)
    return saved?.signerRelation || stop.signerRelation || 'self'
  })
  const [proxyReason, setProxyReason] = useState<string>(() => {
    const saved = loadStopDraft<StopDraft>(stop.id)
    return saved?.proxyReason || stop.proxyReason || ''
  })
  const [signatureData, setSignatureData] = useState<string>(() => {
    const saved = loadStopDraft<StopDraft>(stop.id)
    return saved?.signatureData || stop.signatureData || ''
  })
  const [photoIds, setPhotoIds] = useState<Array<string>>(() => {
    const saved = loadStopDraft<StopDraft>(stop.id)
    return saved?.photoIds || stop.photoIds || []
  })
  const [notes, setNotes] = useState<string>(() => {
    const saved = loadStopDraft<StopDraft>(stop.id)
    return saved?.notes || stop.notes || ''
  })
  const [lines, setLines] = useState<Array<LineFormState>>(() => {
    const saved = loadStopDraft<StopDraft>(stop.id)
    return saved?.lines && saved.lines.length === initialLines.length
      ? saved.lines
      : initialLines
  })

  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const isProxySign = signerRelation !== 'self'
  const isCleared = stop.status === 'cleared'

  useEffect(() => {
    if (isCleared) return
    saveStopDraft(stop.id, {
      deviceEventId,
      signerName,
      signerRelation,
      isProxySign,
      proxyReason,
      signatureData,
      photoIds,
      notes,
      lines,
    } satisfies StopDraft)
  }, [
    stop.id,
    isCleared,
    deviceEventId,
    signerName,
    signerRelation,
    isProxySign,
    proxyReason,
    signatureData,
    photoIds,
    notes,
    lines,
  ])

  const totals = useMemo(() => {
    let dispatched = 0
    let signed = 0
    let rejected = 0
    let shortage = 0
    let damaged = 0
    let redelivery = 0
    let allBalanced = true
    for (const l of lines) {
      dispatched += l.dispatchedQty
      signed += l.signedQty
      rejected += l.rejectedQty
      shortage += l.shortageQty
      damaged += l.damagedQty
      redelivery += l.redeliveryQty
      if (
        l.signedQty +
          l.rejectedQty +
          l.shortageQty +
          l.damagedQty +
          l.redeliveryQty !==
        l.dispatchedQty
      ) {
        allBalanced = false
      }
    }
    return {
      dispatched,
      signed,
      rejected,
      shortage,
      damaged,
      redelivery,
      allBalanced,
    }
  }, [lines])

  function adjustQty(
    lineId: string,
    field:
      | 'signedQty'
      | 'rejectedQty'
      | 'shortageQty'
      | 'damagedQty'
      | 'redeliveryQty',
    delta: number,
  ) {
    setLines((prev) =>
      prev.map((l) => {
        if (l.lineId !== lineId) return l
        const nextVal = Math.max(0, Math.min(l.dispatchedQty, l[field] + delta))
        const updated = { ...l, [field]: nextVal }
        if (field !== 'signedQty') {
          const excSum =
            updated.rejectedQty +
            updated.shortageQty +
            updated.damagedQty +
            updated.redeliveryQty
          if (excSum <= updated.dispatchedQty) {
            updated.signedQty = updated.dispatchedQty - excSum
          }
        }
        return updated
      }),
    )
  }

  async function handleLoadScan(code?: string) {
    setBusy(true)
    try {
      const res = await api.loadScanStop(stop.id, code ?? scanCode)
      onUpdated(res.stop)
      setScanCode('')
      await showToast(
        'success',
        L('装车扫码核货已确认', 'Load scan verification confirmed'),
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleArrive() {
    setBusy(true)
    try {
      const res = await api.arriveStop(stop.id)
      onUpdated(res.stop)
      await showToast('success', L('已打卡到达停靠点', 'Marked arrived at stop'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const res = await api.uploadPhoto(file, stop.id, stop.routeId)
      setPhotoIds((prev) => [...prev, res.file.id])
      await showToast('success', L('现场照片已加密留证', 'Evidence photo uploaded'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  async function openPreSignConfirm() {
    if (!totals.allBalanced) {
      await showToast(
        'warning',
        L(
          '每条商品的 实收 + 拒收 + 少货 + 破损 + 待重投 必须严格等于发运量',
          'For every line, Signed + Rejected + Shortage + Damaged + Redelivery must equal Dispatched',
        ),
      )
      return
    }
    if (!signerName.trim()) {
      await showToast('warning', L('请填写签收人姓名', 'Enter signer name'))
      return
    }
    if (isProxySign && !proxyReason.trim()) {
      await showToast(
        'warning',
        L(
          '代收或司机设备代签必须显式说明代签原因，禁止无痕直签',
          'Proxy sign requires an explicit authorization reason',
        ),
      )
      return
    }
    for (const l of lines) {
      if (
        (l.rejectedQty > 0 || l.shortageQty > 0 || l.damagedQty > 0) &&
        !l.exceptionReason.trim()
      ) {
        await showToast(
          'warning',
          L(
            `请为异常商品 ${l.sku} 填写拒收/少损原因`,
            `Enter exception reason for ${l.sku}`,
          ),
        )
        return
      }
    }
    setConfirmOpen(true)
  }

  async function commitPodSubmit() {
    const payload: PodSubmitPayload = {
      dispatchVersion: stop.dispatchVersion,
      deviceEventId,
      signerName: signerName.trim(),
      signerRelation,
      isProxySign,
      proxyReason: proxyReason.trim(),
      signatureData,
      photoIds,
      notes: notes.trim(),
      lines: lines.map<PodLineSubmitPayload>((l) => ({
        lineId: l.lineId,
        signedQty: l.signedQty,
        rejectedQty: l.rejectedQty,
        shortageQty: l.shortageQty,
        damagedQty: l.damagedQty,
        redeliveryQty: l.redeliveryQty,
        exceptionReason: l.exceptionReason.trim(),
      })),
    }

    setBusy(true)
    try {
      const res = await api.submitPod(stop.id, payload)
      clearStopDraft(stop.id)
      setDeviceEventId(generateDeviceEventId(stop.id))
      setConfirmOpen(false)
      onUpdated(res.stop)
      await showToast(
        'success',
        res.idempotent
          ? L(
              '已幂等返回原签收结果（防重复提交生效）',
              'Idempotent replay returned existing POD (no double count)',
            )
          : L(`签收成功！回单号 ${res.stop.podNo}`, `POD submitted: ${res.stop.podNo}`),
      )
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        setConfirmOpen(false)
        await showToast('error', err.message)
      } else {
        enqueuePendingPod({
          id: deviceEventId,
          stopId: stop.id,
          stopNo: stop.stopNo,
          customerName: stop.customerName,
          payload,
          queuedAt: new Date().toISOString(),
          lastError: (err as Error).message || L('网络不可用', 'Network unavailable'),
        })
        setConfirmOpen(false)
        await showToast(
          'warning',
          L(
            '当前网络异常，已保存至本地待同步队列（携带幂等流水号，恢复网络后一键同步绝不重复增量）',
            'Network error: saved to local Pending Sync queue with idempotency key for safe retry',
          ),
        )
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent">
      {/* Compact single-line subpage header per UI_GUIDELINES.md §2.2 */}
      <header className="del-app-header justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] del-hover-fill"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t('back')}</span>
          </button>
          <h1
            title={`${stop.stopNo} · ${stop.customerName}`}
            className="min-w-0 truncate text-[15px] font-semibold text-[var(--text)]"
          >
            #{stop.seqNo} {stop.customerName}
          </h1>
          <StatusPill tone={statusTone(stop.status)}>
            {translateStatus(stop.status, locale)}
          </StatusPill>
        </div>
        <button
          type="button"
          onClick={() => onOpenShare(stop)}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] whitespace-nowrap"
        >
          <QrCode className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {L('客户独立签收码', 'Customer Sign-off QR')}
          </span>
        </button>
      </header>

      {/* Main Scroll Area */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-6 md:px-6 md:pt-4">
        <div className="mx-auto max-w-3xl space-y-4">
          {/* Stop Info & Quick Step Bar */}
          <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-mono text-[var(--text-3)]">
                {stop.routeNo} · {stop.stopNo} · {L('分派版本', 'Dispatch')} v
                {stop.dispatchVersion}
              </div>
              <div className="text-xs text-[var(--text-2)]">
                {L('时间窗', 'Window')} {stop.timeWindowStart}–{stop.timeWindowEnd}
              </div>
            </div>
            <div className="flex items-start gap-2 text-sm text-[var(--text)]">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary-text)]" />
              <span>{stop.address || L('未填写地址', 'No address provided')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-2)]">
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3.5 w-3.5 text-[var(--text-3)]" />
                {stop.contactName} {stop.contactPhone}
              </span>
              <span>
                {L('司机：', 'Driver: ')}
                {stop.driverName || L('未分派', 'Unassigned')}
              </span>
            </div>

            {/* Large Touch Action Stepper: Load Scan & Arrive */}
            {!isCleared ? (
              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                <div className="flex gap-1.5">
                  <input
                    value={scanCode}
                    onChange={(e) => setScanCode(e.target.value)}
                    placeholder={L(
                      '扫码或输入单号/SKU核货',
                      'Scan or enter order / SKU code',
                    )}
                    className="del-input flex-1"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleLoadScan()}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)] whitespace-nowrap"
                  >
                    <ScanBarcode className="h-4 w-4" />
                    <span>{L('核货装车', 'Verify Load')}</span>
                  </button>
                </div>
                <button
                  type="button"
                  disabled={busy || stop.status === 'arrived'}
                  onClick={() => void handleArrive()}
                  className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-4 text-xs font-semibold text-[var(--primary-text)] disabled:opacity-50"
                >
                  <PackageCheck className="h-4 w-4" />
                  <span>
                    {stop.arrivedAt
                      ? L('已打卡到站', 'Arrived Checked-in')
                      : L('打卡到达本站', 'Mark Arrived')}
                  </span>
                </button>
              </div>
            ) : null}
          </div>

          {/* Line-by-Line Large Touch Conservation Counters */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {L(
                  '逐件核对实收与异常（严格数量守恒）',
                  'Verify Item Quantities (Strict Conservation)',
                )}
              </h2>
              <span
                className={`text-xs font-semibold tabular-nums ${
                  totals.allBalanced
                    ? 'text-[var(--primary-text)]'
                    : 'text-[var(--danger-text)]'
                }`}
              >
                {totals.allBalanced
                  ? L(
                      `守恒已平：发运 ${totals.dispatched} = 实收 ${totals.signed} + 拒收 ${totals.rejected} + 少损 ${totals.shortage + totals.damaged} + 重投 ${totals.redelivery}`,
                      `Balanced: Disp ${totals.dispatched} = Signed ${totals.signed} + Rej ${totals.rejected} + Loss ${totals.shortage + totals.damaged} + Redeliv ${totals.redelivery}`,
                    )
                  : L('数量未平，请核对每行总数', 'Unbalanced: check row totals')}
              </span>
            </div>

            {lines.map((l) => {
              const rowSum =
                l.signedQty +
                l.rejectedQty +
                l.shortageQty +
                l.damagedQty +
                l.redeliveryQty
              const balanced = rowSum === l.dispatchedQty
              return (
                <div
                  key={l.lineId}
                  className="rounded-2xl bg-[var(--block)] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[var(--text)]">
                        {l.itemName}
                      </div>
                      <div className="mt-0.5 text-xs text-[var(--text-3)]">
                        {l.orderNo} · {l.sku} · {L('发运', 'Dispatched')}{' '}
                        <strong className="text-[var(--text)] tabular-nums">
                          {l.dispatchedQty} {l.unit}
                        </strong>
                      </div>
                    </div>
                    <StatusPill tone={balanced ? 'primary' : 'danger'}>
                      {balanced
                        ? L('守恒 ✓', 'Balanced ✓')
                        : `${L('差', 'Diff')} ${l.dispatchedQty - rowSum}`}
                    </StatusPill>
                  </div>

                  {/* Large Touch Steppers */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {(
                      [
                        {
                          key: 'signedQty',
                          label: L('实收签收', 'Signed'),
                          color: 'text-[var(--primary-text)]',
                        },
                        {
                          key: 'rejectedQty',
                          label: L('客户拒收', 'Rejected'),
                          color: 'text-[var(--warning-text)]',
                        },
                        {
                          key: 'shortageQty',
                          label: L('少货', 'Shortage'),
                          color: 'text-[var(--danger-text)]',
                        },
                        {
                          key: 'redeliveryQty',
                          label: L('待重投', 'Redelivery'),
                          color: 'text-[var(--info-text)]',
                        },
                      ] as const
                    ).map((ctl) => (
                      <div
                        key={ctl.key}
                        className="rounded-xl bg-[var(--block-2)] p-2.5 text-center"
                      >
                        <div className={`text-[11px] font-medium ${ctl.color}`}>
                          {ctl.label}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-1">
                          <button
                            type="button"
                            disabled={isCleared || l[ctl.key] <= 0}
                            onClick={() => adjustQty(l.lineId, ctl.key, -1)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text)] disabled:opacity-40"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="text-base font-bold tabular-nums text-[var(--text)]">
                            {l[ctl.key]}
                          </span>
                          <button
                            type="button"
                            disabled={isCleared || l[ctl.key] >= l.dispatchedQty}
                            onClick={() => adjustQty(l.lineId, ctl.key, 1)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text)] disabled:opacity-40"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {l.rejectedQty > 0 || l.shortageQty > 0 || l.damagedQty > 0 ? (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--warning-text)]">
                        {L(
                          '异常原因说明（拒收/少货/破损必填）*',
                          'Exception Reason (required for rejection/shortage/damage) *',
                        )}
                      </label>
                      <input
                        disabled={isCleared}
                        value={l.exceptionReason}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x) =>
                              x.lineId === l.lineId
                                ? { ...x, exceptionReason: e.target.value }
                                : x,
                            ),
                          )
                        }
                        placeholder={L(
                          '如：外箱受潮破损客户拒收 / 仓库漏装少1件',
                          'e.g. Water-damaged carton rejected / 1 unit missing',
                        )}
                        className="del-input"
                      />
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>

          {/* Signer, Proxy Attribution, Evidence Photo & Handwriting Signature */}
          <div className="rounded-2xl bg-[var(--block)] p-4 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {L(
                '签收身份、照片留证与手写签名',
                'Signer Identity, Evidence Photos & Signature',
              )}
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {L('签收人姓名 *', 'Signer Name *')}
                </label>
                <input
                  disabled={isCleared}
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder={L(
                    '收货人或授权代收人姓名',
                    'Recipient or authorized proxy name',
                  )}
                  className="del-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {L('签收关系 *', 'Signer Relation *')}
                </label>
                <AppSelect
                  disabled={isCleared}
                  value={signerRelation}
                  onValueChange={setSignerRelation}
                  options={[
                    { value: 'self', label: t('rel_self') },
                    { value: 'colleague', label: t('rel_colleague') },
                    { value: 'frontdesk', label: t('rel_frontdesk') },
                    { value: 'security', label: t('rel_security') },
                    { value: 'driver_proxy', label: t('rel_driver_proxy') },
                  ]}
                />
              </div>
            </div>

            {isProxySign ? (
              <div className="rounded-xl bg-[var(--warning-soft)] p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--warning-text)]">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>
                    {L(
                      '非本人签收将显式标记在回单上，不可伪造客户无痕直签，请注明授权方式与代签原因：',
                      'Proxy sign-off is explicitly marked on the POD. State how authorization was obtained:',
                    )}
                  </span>
                </div>
                <input
                  disabled={isCleared}
                  value={proxyReason}
                  onChange={(e) => setProxyReason(e.target.value)}
                  placeholder={L(
                    '例如：收货人林经理电话授权前台孙女士代收',
                    'e.g. Recipient authorized front desk by phone',
                  )}
                  className="del-input"
                />
              </div>
            ) : null}

            {/* Evidence Photos */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-xs text-[var(--text-2)]">
                {L('现场签收/异常拍照留证：已上传', 'Evidence photos uploaded:')}{' '}
                <strong className="text-[var(--text)] tabular-nums">
                  {photoIds.length}
                </strong>
              </div>
              {!isCleared ? (
                <label className="inline-flex h-9 md:h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
                  <Camera className="h-3.5 w-3.5" />
                  <span>
                    {uploading
                      ? L('上传中…', 'Uploading…')
                      : L('拍照 / 选图上传', 'Take / Upload Photo')}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handlePhotoUpload(e)}
                    className="hidden"
                  />
                </label>
              ) : null}
            </div>

            {!isCleared ? (
              <SignaturePad value={signatureData} onChange={setSignatureData} />
            ) : signatureData ? (
              <img
                src={signatureData}
                alt="Signature"
                className="h-28 rounded-xl bg-white p-2 object-contain"
              />
            ) : null}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {L('现场补充备注', 'Additional Notes')}
              </label>
              <input
                disabled={isCleared}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={L('选填', 'Optional')}
                className="del-input"
              />
            </div>

            {!isCleared ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void openPreSignConfirm()}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-5 text-sm font-semibold text-white del-hover-primary disabled:opacity-50"
              >
                <CheckCircle2 className="h-5 w-5" />
                <span>
                  {L(
                    '核对实收与拒收数量并签收',
                    'Review Signed & Rejected Qty and Submit POD',
                  )}
                </span>
              </button>
            ) : (
              <div className="rounded-xl bg-[var(--primary-soft)] p-3 text-center text-xs font-medium text-[var(--primary-text)]">
                {L(
                  `本站已完成核清（回单号 ${stop.podNo}）`,
                  `Stop cleared (POD ${stop.podNo})`,
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Fixed Bottom Sync Bar: "Pending Sync N" / "待同步 N" */}
      <footer className="shrink-0 flex items-center justify-between gap-3 bg-[var(--block)] px-4 pt-2.5 pb-[calc(12px+var(--safe-area-bottom,0px))] md:px-6">
        <div className="flex items-center gap-2 text-xs">
          {pendingSyncCount > 0 ? (
            <CloudOff className="h-4 w-4 text-[var(--warning-text)]" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
          )}
          <span className="font-semibold text-[var(--text)] tabular-nums">
            {t('syncPending')} {pendingSyncCount}
          </span>
          <span className="hidden sm:inline text-[var(--text-3)]">
            {pendingSyncCount > 0
              ? L(
                  '离线草稿已带幂等流水号暂存，恢复网络后一键同步',
                  'Offline drafts queued with idempotency keys for safe retry',
                )
              : L(
                  '所有作业已与服务端实时同步',
                  'All submissions synced with server',
                )}
          </span>
        </div>
        <button
          type="button"
          disabled={syncingQueue || pendingSyncCount === 0}
          onClick={() => void onSyncQueue()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] disabled:opacity-40"
        >
          {syncingQueue ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
          <span>{t('syncNow')}</span>
        </button>
      </footer>

      {/* Secondary Pre-Sign Confirmation Modal */}
      <ModalShell
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={L('签收前二次确认', 'Confirm Quantities Before Sign-off')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {L('返回修改', 'Go Back')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void commitPodSubmit()}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white del-hover-primary disabled:opacity-50"
            >
              {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{L('确认无误并提交回单', 'Confirm & Submit POD')}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-1.5">
            <div className="font-semibold text-sm text-[var(--text)]">
              {stop.customerName}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
              <div className="rounded-lg bg-[var(--primary-soft)] p-2.5 text-[var(--primary-text)]">
                <div className="text-[11px]">{L('本次实收签收', 'Accepted Qty')}</div>
                <div className="mt-0.5 text-lg font-bold">
                  {totals.signed} {L('件', 'pcs')}
                </div>
              </div>
              <div className="rounded-lg bg-[var(--warning-soft)] p-2.5 text-[var(--warning-text)]">
                <div className="text-[11px]">
                  {L('拒收 / 少损 / 重投', 'Rej / Loss / Redeliv')}
                </div>
                <div className="mt-0.5 text-lg font-bold">
                  {L('拒', 'R')} {totals.rejected} · {L('少', 'L')}{' '}
                  {totals.shortage + totals.damaged} · {L('重', 'D')}{' '}
                  {totals.redelivery}
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-1 text-[var(--text-2)]">
            <div>
              {L('签收人：', 'Signer: ')}
              <strong className="text-[var(--text)]">{signerName}</strong> (
              {translateRelation(signerRelation, locale)})
            </div>
            {isProxySign ? (
              <div className="text-[var(--warning-text)]">
                {L('代签说明：', 'Proxy Reason: ')}
                {proxyReason}
              </div>
            ) : null}
            <div className="font-mono text-[11px] text-[var(--text-3)]">
              {L('幂等事件号：', 'Event ID: ')}
              {deviceEventId} · v{stop.dispatchVersion}
            </div>
          </div>

          {!navigator.onLine ? (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] p-2.5 text-[var(--warning-text)]">
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>
                {L(
                  '检测到离线状态，提交后将自动进入待同步队列。',
                  'Offline detected: submission will queue locally for safe sync.',
                )}
              </span>
            </div>
          ) : null}
        </div>
      </ModalShell>
    </div>
  )
}

export { AlertTriangle }
