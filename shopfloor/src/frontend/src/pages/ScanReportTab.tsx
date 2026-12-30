import { useEffect, useState } from 'react'
import {
  ArrowRightLeft,
  Camera,
  CheckCircle2,
  CloudOff,
  Lock,
  PackageCheck,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  Send,
  Trash2,
  WifiOff,
} from 'lucide-react'
import { GloveKeypad, ProcessFlowSvg, StatusBadge } from '@/components/CommonUI'
import {
  ApiError,
  receiveTransferApi,
  scanLookupApi,
  startOperationApi,
  submitReportApi,
} from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { formatShortTime, useT } from '@/lib/i18n'
import {
  enqueueOfflineReport,
  generateDeviceEventId,
  loadOfflineQueueForOperator,
  markOfflineReportConflict,
  removeOfflineReport,
  subscribeOfflineQueue,
  type PendingOfflineReport,
} from '@/lib/offline-queue'
import type { AuthUser, Operation, TransferRecord } from '@/lib/types'

export function ScanReportTab({
  user,
  operations,
  inTransitTransfers,
  onRefresh,
  onOpenHandoff,
  onOpenPause,
}: {
  user: AuthUser | null
  operations: Array<Operation>
  inTransitTransfers: Array<TransferRecord>
  onRefresh: () => void
  onOpenHandoff: (op: Operation) => void
  onOpenPause: (op: Operation) => void
}) {
  const t = useT()
  const [scanInput, setScanInput] = useState('')
  const [scanning, setScanning] = useState(false)
  const [selectedOpId, setSelectedOpId] = useState('')
  const [activeField, setActiveField] = useState<'good' | 'hold' | 'scrap' | 'material'>('good')
  const [goodQty, setGoodQty] = useState(0)
  const [holdQty, setHoldQty] = useState(0)
  const [scrapQty, setScrapQty] = useState(0)
  const [materialQty, setMaterialQty] = useState(0)
  const [defectReason, setDefectReason] = useState('')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [offlineMode, setOfflineMode] = useState(false)
  const [stationLocked, setStationLocked] = useState(false)
  const [offlineQueue, setOfflineQueue] = useState<Array<PendingOfflineReport>>([])
  const [syncing, setSyncing] = useState(false)

  const activeOps = operations.filter(
    (o) => o.wipQty > 0 || o.goodRetainedQty > 0 || o.status === 'paused',
  )
  const selectedOp =
    operations.find((o) => o.id === selectedOpId) ??
    activeOps.find((o) => o.wipQty > 0) ??
    activeOps[0] ??
    null

  const lotSiblings = selectedOp
    ? operations.filter((o) => o.lotId === selectedOp.lotId)
    : []

  useEffect(() => {
    const uid = user?.userid ?? 0
    const reload = () => setOfflineQueue(loadOfflineQueueForOperator(uid))
    reload()
    return subscribeOfflineQueue(reload)
  }, [user?.userid])

  const selectOp = (op: Operation) => {
    setSelectedOpId(op.id)
    setGoodQty(0)
    setHoldQty(0)
    setScrapQty(0)
    setMaterialQty(0)
    setDefectReason('')
    setNotes('')
    setActiveField('good')
  }

  const handleScanLookup = async (codeRaw?: string) => {
    const code = (codeRaw ?? scanInput).trim()
    if (!code) return
    setScanning(true)
    try {
      const res = await scanLookupApi(code)
      if (res.kind === 'transfer' && res.transfer) {
        const recv = await receiveTransferApi(res.transfer.scanToken)
        await showToast(
          recv.alreadyReceived ? 'info' : 'success',
          recv.alreadyReceived
            ? t(
                `重复扫码防护：交接单 ${recv.transfer.transferNo} 已接收，不重复计产`,
                `Duplicate scan guarded: ${recv.transfer.transferNo} already received`,
              )
            : t(
                `已扫码接收 ${recv.transfer.qty} 件至 OP${recv.transfer.toStepSeq}`,
                `Received ${recv.transfer.qty} units into OP${recv.transfer.toStepSeq}`,
              ),
        )
        setScanInput('')
        onRefresh()
        return
      }
      if (res.lot && res.lot.operations.length > 0) {
        const target =
          res.lot.operations.find((o) => o.wipQty > 0) ?? res.lot.operations[0]
        selectOp(target)
        await showToast(
          'success',
          t(`已定位批次 ${res.lot.lotNo} · ${target.stepCode}`, `Located ${res.lot.lotNo} · ${target.stepCode}`),
        )
        setScanInput('')
      }
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setScanning(false)
    }
  }

  const handleCameraScan = async () => {
    if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
      await showToast(
        'info',
        t(
          '当前浏览器不支持原生摄像头扫码，请使用扫码枪或手工输入批次短码',
          'Native camera scanner unavailable; use barcode gun or enter short code',
        ),
      )
      return
    }
    await showToast(
      'info',
      t('已就绪：请使用手持扫码枪直接扫描或粘贴批次条码', 'Ready: scan with handheld gun or enter code'),
    )
  }

  const handleStartOrResume = async () => {
    if (!selectedOp) return
    setSubmitting(true)
    try {
      await startOperationApi(selectedOp.id, { materialAddQty: materialQty })
      setMaterialQty(0)
      await showToast(
        'success',
        selectedOp.status === 'paused'
          ? t('工序已恢复加工', 'Operation resumed')
          : t('已认领开工并登记领料', 'Operation claimed & started'),
      )
      onRefresh()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmitReport = async () => {
    if (!selectedOp || !user) return
    const total = goodQty + holdQty + scrapQty
    if (total <= 0) {
      await showToast('warning', t('请输入合格、待判或报废数量', 'Enter report quantities'))
      return
    }
    if (total > selectedOp.wipQty) {
      await showToast(
        'error',
        t(
          `报工总量(${total})超出当前在制余额(${selectedOp.wipQty})`,
          `Total (${total}) exceeds WIP balance (${selectedOp.wipQty})`,
        ),
      )
      return
    }
    if ((holdQty > 0 || scrapQty > 0) && !defectReason.trim()) {
      await showToast('warning', t('存在待判或报废时必须填写不良原因', 'Defect reason required for hold/scrap'))
      return
    }

    const payload = {
      opId: selectedOp.id,
      goodQty,
      holdQty,
      scrapQty,
      materialQty,
      defectCode: holdQty > 0 || scrapQty > 0 ? 'QC-DEF' : '',
      defectReason: defectReason.trim(),
      photoIds: [],
      notes: notes.trim(),
      deviceEventId: generateDeviceEventId('rep'),
      opVersionSnapshot: selectedOp.version,
      offlineSync: false,
      originalOperatorId: user.userid,
    }

    if (offlineMode || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      enqueueOfflineReport({
        id: payload.deviceEventId,
        operatorId: user.userid,
        operatorName: user.nickname,
        woNo: selectedOp.woNo,
        lotNo: selectedOp.lotNo,
        stepCode: selectedOp.stepCode,
        stepName: selectedOp.stepName,
        payload: { ...payload, offlineSync: true },
        queuedAt: new Date().toISOString(),
        status: 'pending',
      })
      setGoodQty(0)
      setHoldQty(0)
      setScrapQty(0)
      setMaterialQty(0)
      setDefectReason('')
      setNotes('')
      await showToast(
        'info',
        t(
          '弱网队列已暂存（按当前操作人隔离，重连后逐条校验且不自动放行下道）',
          'Queued offline (isolated to current operator; validated on sync without auto-handoff)',
        ),
      )
      return
    }

    setSubmitting(true)
    try {
      const res = await submitReportApi(payload)
      await showToast(
        'success',
        t(
          `报工成功 ${res.report.reportNo}（合格 ${goodQty} / 待判 ${holdQty} / 报废 ${scrapQty}）`,
          `Reported ${res.report.reportNo} (Good ${goodQty} / Hold ${holdQty} / Scrap ${scrapQty})`,
        ),
      )
      setGoodQty(0)
      setHoldQty(0)
      setScrapQty(0)
      setMaterialQty(0)
      setDefectReason('')
      setNotes('')
      onRefresh()
    } catch (e) {
      if (e instanceof TypeError) {
        // Network failure fallback -> enqueue offline!
        enqueueOfflineReport({
          id: payload.deviceEventId,
          operatorId: user.userid,
          operatorName: user.nickname,
          woNo: selectedOp.woNo,
          lotNo: selectedOp.lotNo,
          stepCode: selectedOp.stepCode,
          stepName: selectedOp.stepName,
          payload: { ...payload, offlineSync: true },
          queuedAt: new Date().toISOString(),
          status: 'pending',
        })
        await showToast('warning', t('网络断开，报工已自动转入本机离线待同步队列', 'Network lost; saved to offline sync queue'))
      } else {
        await showToast('error', (e as Error).message)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleSyncOfflineQueue = async () => {
    if (!user || offlineQueue.length === 0) return
    setSyncing(true)
    let okCnt = 0
    let conflictCnt = 0
    for (const item of offlineQueue) {
      try {
        await submitReportApi({
          ...item.payload,
          offlineSync: true,
          originalOperatorId: item.operatorId,
        })
        removeOfflineReport(user.userid, item.payload.deviceEventId)
        okCnt += 1
      } catch (e) {
        conflictCnt += 1
        const msg = e instanceof ApiError ? e.message : (e as Error).message
        markOfflineReportConflict(user.userid, item.payload.deviceEventId, msg)
      }
    }
    setSyncing(false)
    onRefresh()
    await showToast(
      conflictCnt > 0 ? 'warning' : 'success',
      t(
        `离线同步完成：成功 ${okCnt} 条，冲突隔离 ${conflictCnt} 条`,
        `Sync complete: ${okCnt} synced, ${conflictCnt} isolated on conflict`,
      ),
    )
  }

  const handleReceiveTransfer = async (trf: TransferRecord) => {
    try {
      const res = await receiveTransferApi(trf.scanToken)
      await showToast(
        res.alreadyReceived ? 'info' : 'success',
        res.alreadyReceived
          ? t('该交接单已接收（重复扫码已防重）', 'Already received (duplicate guarded)')
          : t(`已接收 ${trf.qty} 件至 ${trf.toStepName}`, `Received ${trf.qty} into ${trf.toStepName}`),
      )
      onRefresh()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const currentFieldVal =
    activeField === 'good'
      ? goodQty
      : activeField === 'hold'
        ? holdQty
        : activeField === 'scrap'
          ? scrapQty
          : materialQty

  const remainingForField = selectedOp
    ? activeField === 'material'
      ? selectedOp.receivedQty + selectedOp.reworkInQty
      : Math.max(
          0,
          selectedOp.wipQty -
            (activeField === 'good' ? 0 : goodQty) -
            (activeField === 'hold' ? 0 : holdQty) -
            (activeField === 'scrap' ? 0 : scrapQty),
        )
    : 0

  const setCurrentFieldVal = (v: number) => {
    if (activeField === 'good') setGoodQty(v)
    else if (activeField === 'hold') setHoldQty(v)
    else if (activeField === 'scrap') setScrapQty(v)
    else setMaterialQty(v)
  }

  if (stationLocked) {
    return (
      <div className="mx-auto max-w-md rounded-2xl bg-[var(--block)] p-6 text-center space-y-3">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-2)]">
          <Lock className="h-6 w-6" />
        </div>
        <h3 className="text-base font-semibold">
          {t('共享工位已锁定并清屏', 'Shared Station Locked')}
        </h3>
        <p className="text-xs text-[var(--text-2)]">
          {t(
            '原操作员的未同步离线记录已按工号隔离保存，交班后下一位操作员请使用本人工作台身份重新进入报工。',
            'Previous operator offline records remain strictly isolated by user ID. Resume with your own identity.',
          )}
        </p>
        <button
          type="button"
          onClick={() => setStationLocked(false)}
          className="inline-flex h-10 items-center justify-center rounded-xl bg-[var(--brand)] px-5 text-sm font-medium text-white sf-hover-primary"
        >
          {t('解锁当前工位', 'Unlock Station')}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Top Scan Bar & Shared Station Controls */}
      <div className="rounded-2xl bg-[var(--block)] p-4">
        <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
          <div className="relative flex-1 min-w-0">
            <QrCode className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              className="sf-input with-icon"
              placeholder={t(
                '扫码或输入批次码（如 LOT-2026-0101-A）或交接码（TRF-2026-0101-01）回车定位...',
                'Scan or type lot code (LOT-2026-0101-A) or transfer code (TRF-...)...',
              )}
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleScanLookup()
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={scanning || !scanInput.trim()}
              onClick={() => handleScanLookup()}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
            >
              <QrCode className="h-3.5 w-3.5" />
              {t('扫码定位', 'Scan Lookup')}
            </button>
            <button
              type="button"
              onClick={handleCameraScan}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sf-hover-fill"
            >
              <Camera className="h-3.5 w-3.5" />
              {t('摄像头', 'Camera')}
            </button>
            <button
              type="button"
              onClick={() => setOfflineMode((v) => !v)}
              className={`inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition ${
                offlineMode
                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  : 'bg-[var(--fill-button)] text-[var(--text-2)] sf-hover-fill'
              }`}
            >
              <WifiOff className="h-3.5 w-3.5" />
              {offlineMode ? t('弱网缓存中', 'Offline Queue ON') : t('弱网模拟', 'Offline Mode')}
            </button>
            <button
              type="button"
              onClick={() => setStationLocked(true)}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] sf-hover-fill"
            >
              <Lock className="h-3.5 w-3.5" />
              {t('交班锁屏', 'Lock Station')}
            </button>
          </div>
        </div>

        {/* In-Transit Pending Transfers quick receive strip */}
        {inTransitTransfers.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--separator)] pt-3">
            <span className="text-xs font-medium text-[var(--warning-text)]">
              {t('待下道扫码接收：', 'Incoming transfers to receive:')}
            </span>
            {inTransitTransfers.map((trf) => (
              <button
                key={trf.id}
                type="button"
                onClick={() => handleReceiveTransfer(trf)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)] hover:opacity-90"
              >
                <PackageCheck className="h-3.5 w-3.5" />
                {trf.transferNo} · {trf.lotNo} ({trf.qty} → OP{trf.toStepSeq})
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Main Split: Left Active Operations List / Right Glove-Friendly Reporting Bench */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-2.5 lg:col-span-5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-semibold text-[var(--text-2)]">
              {t(`可报工 / 待交接工序 (${activeOps.length})`, `Active Operations (${activeOps.length})`)}
            </h2>
          </div>
          <div className="space-y-2">
            {activeOps.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--text-3)]">
                {t('暂无在制或待交接工序，请先在「生产单」下达投产', 'No active operations. Release a work order first.')}
              </div>
            ) : (
              activeOps.map((op) => {
                const isSel = selectedOp?.id === op.id
                return (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() => selectOp(op)}
                    className={`w-full rounded-2xl bg-[var(--block)] p-3.5 text-left transition sf-card-hover ${
                      isSel ? 'ring-2 ring-[var(--brand)]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="truncate font-mono text-xs font-semibold text-[var(--text)]">
                          {op.lotNo}
                        </span>
                        {op.lotType !== 'main' ? (
                          <StatusBadge status={op.lotType} />
                        ) : null}
                      </div>
                      <StatusBadge status={op.status} />
                    </div>
                    <div className="mt-1 text-sm font-semibold text-[var(--text)]">
                      {op.stepCode} {op.stepName} · {op.productName}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                      <span>{op.stationCode}</span>
                      <span className="font-semibold text-[var(--info-text)] tabular-nums">
                        {t('在制', 'WIP')} {op.wipQty}
                      </span>
                      <span className="font-semibold text-[var(--primary-text)] tabular-nums">
                        {t('留存合格', 'Retained')} {op.goodRetainedQty}
                      </span>
                      {op.holdQty > 0 ? (
                        <span className="font-semibold text-[var(--warning-text)] tabular-nums">
                          {t('待判', 'Hold')} {op.holdQty}
                        </span>
                      ) : null}
                    </div>
                  </button>
                )
              })
            )}
          </div>

          {/* Isolated Per-Operator Offline Queue */}
          {offlineQueue.length > 0 ? (
            <div className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warning-text)]">
                  <CloudOff className="h-4 w-4" />
                  {t(
                    `本人待同步离线队列 (${offlineQueue.length})`,
                    `My Offline Sync Queue (${offlineQueue.length})`,
                  )}
                </div>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={handleSyncOfflineQueue}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white sf-hover-primary disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                  {t('逐条校验同步', 'Sync Now')}
                </button>
              </div>
              <div className="space-y-1.5 text-xs">
                {offlineQueue.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-[var(--block-2)] p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium">
                        {item.lotNo} · {item.stepCode} (v{item.payload.opVersionSnapshot})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          user && removeOfflineReport(user.userid, item.payload.deviceEventId)
                        }
                        className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                      {t('合格', 'Good')} {item.payload.goodQty} / {t('待判', 'Hold')}{' '}
                      {item.payload.holdQty} / {t('报废', 'Scrap')} {item.payload.scrapQty} ·{' '}
                      {formatShortTime(item.queuedAt)}
                    </div>
                    {item.lastError ? (
                      <div className="text-[11px] text-[var(--danger-text)]">
                        {t('冲突隔离：', 'Isolated: ')}
                        {item.lastError}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Right: Large Glove-Friendly Operation Reporting Bench */}
        <div className="lg:col-span-7">
          {selectedOp ? (
            <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                      {selectedOp.woNo}
                    </span>
                    <span className="font-mono text-xs text-[var(--text-2)]">
                      {selectedOp.lotNo}
                    </span>
                    <StatusBadge status={selectedOp.status} />
                    {selectedOp.isTerminal ? (
                      <StatusBadge status="completed" customLabel={t('末道计产工序', 'Terminal Output Step')} />
                    ) : null}
                  </div>
                  <h2 className="mt-1 text-base font-bold text-[var(--text)]">
                    {selectedOp.stepCode} {selectedOp.stepName} — {selectedOp.productName}
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-3)]">
                    {selectedOp.stationName} ({selectedOp.stationCode}) · {selectedOp.teamName} · v{selectedOp.version}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedOp.status === 'waiting' || selectedOp.status === 'paused' ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleStartOrResume}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--info)] px-4 text-xs font-semibold text-white"
                    >
                      <Play className="h-4 w-4" />
                      {selectedOp.status === 'paused'
                        ? t('恢复开工', 'Resume')
                        : t('认领开工', 'Claim & Start')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenPause(selectedOp)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--danger-soft)] px-3.5 text-xs font-semibold text-[var(--danger-text)]"
                    >
                      <Pause className="h-4 w-4" />
                      {t('暂停/缺料', 'Pause')}
                    </button>
                  )}
                  {!selectedOp.isTerminal && selectedOp.goodRetainedQty > 0 ? (
                    <button
                      type="button"
                      onClick={() => onOpenHandoff(selectedOp)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--primary-soft)] px-3.5 text-xs font-semibold text-[var(--primary-text)]"
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                      {t(`交接下道 (${selectedOp.goodRetainedQty})`, `Handoff (${selectedOp.goodRetainedQty})`)}
                    </button>
                  ) : null}
                </div>
              </div>

              {selectedOp.pauseReason ? (
                <div className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
                  {t('当前停机原因：', 'Paused Reason: ')}
                  {selectedOp.pauseReason}
                </div>
              ) : null}

              {/* Live SVG Process Flow for this Lot */}
              <ProcessFlowSvg
                operations={lotSiblings}
                selectedOpId={selectedOp.id}
                onSelectOp={selectOp}
              />

              {/* 4 Large Touch Metric Selectors */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {(
                  [
                    ['good', t('本次合格', 'Good'), goodQty, 'text-[var(--primary-text)]'],
                    ['hold', t('本次待判', 'Hold QA'), holdQty, 'text-[var(--warning-text)]'],
                    ['scrap', t('本次报废', 'Scrap'), scrapQty, 'text-[var(--danger-text)]'],
                    ['material', t('补登领料', 'Material'), materialQty, 'text-[var(--info-text)]'],
                  ] as const
                ).map(([key, label, val, colorCls]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveField(key)}
                    className={`rounded-xl p-3 text-left transition ${
                      activeField === key
                        ? 'bg-[var(--primary-soft)] ring-2 ring-[var(--brand)]'
                        : 'bg-[var(--block-2)] sf-hover-fill'
                    }`}
                  >
                    <div className="text-[11px] font-medium text-[var(--text-2)]">
                      {label}
                    </div>
                    <div className={`mt-1 text-2xl font-bold tabular-nums ${colorCls}`}>
                      {val}
                    </div>
                  </button>
                ))}
              </div>

              {/* Glove-Friendly Numeric Keypad */}
              <GloveKeypad
                value={currentFieldVal}
                max={remainingForField}
                onChange={setCurrentFieldVal}
              />

              {(holdQty > 0 || scrapQty > 0) ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--danger-text)]">
                    {t('不良原因说明（存在待判或报废时必填）*', 'Defect Reason (Required) *')}
                  </label>
                  <input
                    className="sf-input"
                    placeholder={t('如：倒角毛刺待判 / 尺寸超差报废', 'Describe defect...')}
                    value={defectReason}
                    onChange={(e) => setDefectReason(e.target.value)}
                  />
                </div>
              ) : null}

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <input
                  className="sf-input flex-1"
                  placeholder={t('报工备注（可选）', 'Notes (optional)')}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
                <button
                  type="button"
                  disabled={submitting || selectedOp.wipQty <= 0 || goodQty + holdQty + scrapQty <= 0}
                  onClick={handleSubmitReport}
                  className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-6 text-sm font-semibold text-white sf-hover-primary disabled:opacity-45"
                >
                  {offlineMode ? (
                    <CloudOff className="h-4 w-4" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {offlineMode
                    ? t('存入离线队列', 'Queue Offline')
                    : t(
                        `提交报工 (${goodQty + holdQty + scrapQty} ${selectedOp.unit})`,
                        `Submit (${goodQty + holdQty + scrapQty})`,
                      )}
                </button>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                {t(
                  `当前可报在制余额：${selectedOp.wipQty} ${selectedOp.unit}；自动携带幂等流水号防重复提交`,
                  `Available WIP: ${selectedOp.wipQty} ${selectedOp.unit}; automatic idempotency key prevents duplicate output`,
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
              {t('请在左侧选择一道在制工序或扫描批次二维码开始报工', 'Select an operation or scan a lot barcode to begin')}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
