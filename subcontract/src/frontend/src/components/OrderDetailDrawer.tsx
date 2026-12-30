import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Eye,
  FileUp,
  GitBranch,
  History,
  Link2,
  Lock,
  Package,
  ShieldAlert,
  Truck,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import {
  CountPill,
  QuantityProgressBar,
  StatusBadge,
} from '@/components/StatusBadges'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  AuthUser,
  ShipmentRecord,
  SubOrderDetail,
} from '@/lib/types'

interface Props {
  open: boolean
  orderId: string | null
  initialTab?: DetailTab
  user: AuthUser | null
  onClose: () => void
  onChanged: () => void
  onOpenReceive: (shipment: ShipmentRecord) => void
}

export type DetailTab = 'overview' | 'shipments' | 'drawings' | 'quality' | 'grants' | 'audit'

export default function OrderDetailDrawer({
  open,
  orderId,
  initialTab,
  user,
  onClose,
  onChanged,
  onOpenReceive,
}: Props) {
  const { locale, t } = useI18n()
  const [rawDetail, setRawDetail] = useState<SubOrderDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [subTab, setSubTab] = useState<DetailTab>('overview')
  const [busy, setBusy] = useState(false)

  // Inline action states
  const [showShipForm, setShowShipForm] = useState(false)
  const [boxNo, setBoxNo] = useState('')
  const [lotNo, setLotNo] = useState('')
  const [shipQty, setShipQty] = useState('')
  const [trackingNo, setTrackingNo] = useState('')
  const [carrier, setCarrier] = useState('顺丰快运')

  const [showCrForm, setShowCrForm] = useState(false)
  const [newDwgVer, setNewDwgVer] = useState('')
  const [crSummary, setCrSummary] = useState('')
  const [crReason, setCrReason] = useState('')

  const [showQfForm, setShowQfForm] = useState(false)
  const [qfBoxNo, setQfBoxNo] = useState('')
  const [qfQty, setQfQty] = useState('1')
  const [qfDesc, setQfDesc] = useState('')
  const [qfDisp, setQfDisp] = useState('rework')
  const [qfSeverity, setQfSeverity] = useState('major')
  const [qfDue, setQfDue] = useState('2026-05-05')

  const [createdPortalUrl, setCreatedPortalUrl] = useState('')
  const [grantScope, setGrantScope] = useState('order_collaborate')
  const [grantHours, setGrantHours] = useState('72')

  const [drawingPreviewUrl, setDrawingPreviewUrl] = useState<string | null>(null)

  const detail = useFrozenSnapshot(rawDetail, open)

  const loadDetail = async (id: string) => {
    setLoading(true)
    try {
      const res = await api.getSubOrder(id)
      setRawDetail(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && orderId) {
      setCreatedPortalUrl('')
      setShowShipForm(false)
      setShowCrForm(false)
      setShowQfForm(false)
      setSubTab(initialTab ?? 'overview')
      void loadDetail(orderId)
    }
  }, [open, orderId, initialTab])

  useEffect(() => {
    return () => {
      if (drawingPreviewUrl) URL.revokeObjectURL(drawingPreviewUrl)
    }
  }, [drawingPreviewUrl])

  const order = detail?.order ?? null

  const refreshAll = async () => {
    if (orderId) await loadDetail(orderId)
    onChanged()
  }

  const handleInvite = async () => {
    if (!order) return
    setBusy(true)
    try {
      await api.inviteSubOrder(order.id, order.version, '请确认交期与受控图纸版本')
      await showToast('success', locale === 'zh' ? '已向外协厂发送协同邀约' : 'Invitation sent')
      await refreshAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleConfirm = async () => {
    if (!order) return
    const ok = await confirmAction({
      title: order.pendingReconfirm ? t('reconfirmDrawing') : t('confirmOrder'),
      content: order.pendingReconfirm
        ? locale === 'zh'
          ? `确认外协厂已接受最新图纸版本 ${order.drawingVersion} 并解除发运锁定？`
          : `Confirm vendor acceptance of drawing ${order.drawingVersion} and unlock shipping?`
        : locale === 'zh'
          ? `确认外协任务 ${order.orderNo} 并冻结当前图纸与数量版本？`
          : `Confirm ${order.orderNo} and freeze revision snapshot?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.confirmSubOrder(order.id, {
        version: order.version,
        offeredQty: order.orderedTotal,
        promisedDate: order.promisedDate,
        processCommitment:
          order.vendorProcessCommitment ||
          `确认按 ${order.drawingCode} ${order.drawingVersion} 加工交付`,
      })
      await showToast(
        'success',
        order.pendingReconfirm
          ? locale === 'zh'
            ? '图纸变更已重新确认，发运已解锁'
            : 'Drawing change reconfirmed'
          : locale === 'zh'
            ? '任务已确认并冻结版本'
            : 'Order confirmed & frozen',
      )
      await refreshAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleTransition = async (
    action: 'hold' | 'resume' | 'cancel' | 'close',
  ) => {
    if (!order) return
    const labels: Record<string, { title: string; content: string; okType: 'primary' | 'danger' | 'warning' }> = {
      hold: {
        title: t('holdOrder'),
        content:
          locale === 'zh'
            ? `确定挂起任务 ${order.orderNo}？挂起期间将暂停新建发货。`
            : `Put ${order.orderNo} on hold?`,
        okType: 'warning',
      },
      resume: {
        title: t('resumeOrder'),
        content:
          locale === 'zh'
            ? `恢复任务 ${order.orderNo} 继续执行？`
            : `Resume ${order.orderNo}?`,
        okType: 'primary',
      },
      cancel: {
        title: t('cancelOrder'),
        content:
          locale === 'zh'
            ? `确定取消外协任务 ${order.orderNo}？取消后不可恢复。`
            : `Cancel ${order.orderNo}? This cannot be undone.`,
        okType: 'danger',
      },
      close: {
        title: t('closeOrder'),
        content:
          locale === 'zh'
            ? `确认结单归档 ${order.orderNo}？结单后将计入「已关闭任务」供应商绩效分母。`
            : `Close ${order.orderNo}? Closed orders enter the supplier scorecard denominator.`,
        okType: 'primary',
      },
    }
    const cfg = labels[action]
    const ok = await confirmAction(cfg)
    if (!ok) return
    setBusy(true)
    try {
      await api.transitionSubOrder(order.id, action, {
        version: order.version,
        reason:
          action === 'hold'
            ? locale === 'zh'
              ? '来料质量异常复核挂起'
              : 'Held for quality review'
            : action === 'cancel'
              ? locale === 'zh'
                ? '生产计划调整取消委外'
                : 'Cancelled due to plan change'
              : '',
      })
      await showToast('success', locale === 'zh' ? '任务状态已更新' : 'Order status updated')
      await refreshAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateShipment = async () => {
    if (!order) return
    if (!boxNo.trim() || !(Number(shipQty) > 0)) {
      await showToast('warning', locale === 'zh' ? '请填写箱号与发货数量' : 'Enter box no. and shipped qty')
      return
    }
    setBusy(true)
    try {
      await api.createShipment({
        subOrderId: order.id,
        boxNo: boxNo.trim(),
        lotNo: lotNo.trim(),
        shippedQty: Number(shipQty),
        prodDate: new Date().toISOString().slice(0, 10),
        trackingNo: trackingNo.trim(),
        carrier: carrier.trim(),
        autoDispatch: true,
      })
      await showToast('success', locale === 'zh' ? `箱号 ${boxNo.trim()} 已发运` : `Dispatched ${boxNo.trim()}`)
      setBoxNo('')
      setShipQty('')
      setTrackingNo('')
      setShowShipForm(false)
      await refreshAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateCr = async () => {
    if (!order) return
    if (!newDwgVer.trim() || !crSummary.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写新图纸版本号与变更摘要' : 'Enter new drawing version and summary')
      return
    }
    setBusy(true)
    try {
      await api.createChangeRequest(order.id, {
        changeType: 'drawing_revision',
        newDrawingVersion: newDwgVer.trim(),
        summary: crSummary.trim(),
        reason: crReason.trim(),
        version: order.version,
      })
      await showToast(
        'success',
        locale === 'zh'
          ? `已发起图纸变更至 ${newDwgVer.trim()}，外协重新确认前已锁定发运`
          : `Change request created (${newDwgVer.trim()}). Reconfirmation required.`,
      )
      setNewDwgVer('')
      setCrSummary('')
      setCrReason('')
      setShowCrForm(false)
      await refreshAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateQf = async () => {
    if (!order) return
    if (!qfDesc.trim() || !(Number(qfQty) > 0)) {
      await showToast('warning', locale === 'zh' ? '请填写不良数量与缺陷描述' : 'Enter defect qty and description')
      return
    }
    setBusy(true)
    try {
      await api.createQualityFeedback({
        subOrderId: order.id,
        boxNo: qfBoxNo.trim(),
        defectQty: Number(qfQty),
        defectDesc: qfDesc.trim(),
        severity: qfSeverity,
        disposition: qfDisp,
        rectificationDueDate: qfDue,
      })
      await showToast('success', locale === 'zh' ? '已下达质量处置反馈' : 'Quality feedback logged')
      setQfDesc('')
      setShowQfForm(false)
      await refreshAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateGrant = async () => {
    if (!order) return
    setBusy(true)
    try {
      const res = await api.createShareGrant({
        subOrderId: order.id,
        scopeLevel: grantScope,
        expiresInHours: Number(grantHours) || 72,
      })
      const fullUrl = `${window.location.origin}${res.portalPath}`
      setCreatedPortalUrl(fullUrl)
      await showToast('success', locale === 'zh' ? '已生成受限外协协同短链（仅展示一次）' : 'Share grant created (shown once)')
      await refreshAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleRevokeGrant = async (grantId: string) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '撤销受限协同链接' : 'Revoke Share Grant',
      content:
        locale === 'zh'
          ? '撤销后外部访问该链接将立即统一返回「对象不存在或访问链接已失效」。确定撤销？'
          : 'Revoking immediately invalidates this link with a uniform not-found response. Continue?',
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.revokeShareGrant(grantId)
      await showToast('success', locale === 'zh' ? '协同链接已撤销' : 'Share grant revoked')
      await refreshAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleUploadFile = async (file: File) => {
    if (!order) return
    if (file.size > 20 * 1024 * 1024) {
      await showToast('error', locale === 'zh' ? '单个附件不得超过 20 MB' : 'File exceeds 20 MB limit')
      return
    }
    setBusy(true)
    try {
      const buf = await file.arrayBuffer()
      let bin = ''
      const bytes = new Uint8Array(buf)
      for (let i = 0; i < bytes.length; i += 1) {
        bin += String.fromCharCode(bytes[i])
      }
      const b64 = btoa(bin)
      await api.uploadAttachment(order.id, {
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        contentBase64: b64,
        entityType: 'sub_order_drawing',
        watermarkRequired: order.watermarkEnabled,
      })
      await showToast('success', locale === 'zh' ? `已上传受控附件 ${file.name}` : `Uploaded ${file.name}`)
      await refreshAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handlePreviewDrawing = async (attId: string) => {
    try {
      const url = await api.fetchAttachmentBlobUrl(attId)
      if (drawingPreviewUrl) URL.revokeObjectURL(drawingPreviewUrl)
      setDrawingPreviewUrl(url)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={order ? `${order.orderNo} · ${order.title}` : t('loading')}
      subtitle={
        order
          ? `${order.vendorName} · ${order.drawingCode} (${order.drawingVersion}) · v${order.version}`
          : ''
      }
      badge={order ? <StatusBadge status={order.status} /> : null}
      widthClass="md:max-w-[780px]"
      footer={
        order ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {user?.canManageOrders && order.status === 'draft' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleInvite}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sc-hover-primary"
                >
                  {t('inviteVendor')}
                </button>
              ) : null}
              {(order.status === 'invited' || order.pendingReconfirm) ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirm}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sc-hover-primary"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {order.pendingReconfirm ? t('reconfirmDrawing') : t('confirmOrder')}
                </button>
              ) : null}
              {user?.canManageOrders &&
              (order.status === 'received' || order.status === 'partially_received') &&
              order.pendingTotal === 0 &&
              !order.pendingReconfirm ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTransition('close')}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sc-hover-primary"
                >
                  {t('closeOrder')}
                </button>
              ) : null}
              {user?.canManageOrders &&
              !['closed', 'cancelled', 'on_hold'].includes(order.status) ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTransition('hold')}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                >
                  {t('holdOrder')}
                </button>
              ) : null}
              {user?.canManageOrders && order.status === 'on_hold' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTransition('resume')}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                >
                  {t('resumeOrder')}
                </button>
              ) : null}
              {user?.canManageOrders &&
              !['closed', 'cancelled'].includes(order.status) &&
              order.receivedOkTotal === 0 ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTransition('cancel')}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                >
                  {t('cancelOrder')}
                </button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {t('close')}
            </button>
          </div>
        ) : null
      }
    >
      {!detail || loading ? (
        <div className="py-12 text-center text-sm text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : (
        <div className="space-y-4">
          {detail.order.pendingReconfirm ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">
                  {locale === 'zh'
                    ? `图纸已升版至 ${detail.order.drawingVersion}，等待外协重新确认`
                    : `Drawing revised to ${detail.order.drawingVersion} — vendor re-confirmation required`}
                </div>
                <div className="mt-0.5 opacity-90">
                  {locale === 'zh'
                    ? '重新确认完成前，系统自动锁定新建发运与结单操作，确保外协按最新受控图纸加工。'
                    : 'Shipping and closing remain locked until the vendor re-confirms the updated revision.'}
                </div>
              </div>
            </div>
          ) : null}

          {/* Concentric segmented sub-tabs */}
          <div className="flex items-center gap-1 overflow-x-auto sc-no-scrollbar rounded-[12px] bg-[var(--fill)] p-0.5">
            {(
              [
                ['overview', locale === 'zh' ? '概览与守恒' : 'Overview', 0],
                ['shipments', locale === 'zh' ? '分箱与收货' : 'Boxes', detail.shipments.length],
                ['drawings', locale === 'zh' ? '图纸与变更' : 'Drawings', detail.changeRequests.length],
                ['quality', locale === 'zh' ? '质量处置' : 'Quality', detail.qualityFeedback.length],
                ...(user?.isInternal
                  ? ([['grants', locale === 'zh' ? '协同短链' : 'Links', detail.shareGrants.length]] as Array<[DetailTab, string, number]>)
                  : []),
                ['audit', locale === 'zh' ? '审计' : 'Audit', detail.auditEvents.length],
              ] as Array<[DetailTab, string, number]>
            ).map(([key, label, cnt]) => {
              const active = subTab === key
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubTab(key)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{label}</span>
                  {cnt > 0 ? <CountPill count={cnt} /> : null}
                </button>
              )
            })}
          </div>

          {/* Sub-tab: Overview */}
          {subTab === 'overview' ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '数量守恒核对（委外 = 已发 + 余量；已发 = 合格 + 不良 + 短装 + 在途）' : 'Quantity Conservation Ledger'}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--primary-text)]">
                    {detail.order.orderedTotal} = {detail.order.shippedTotal} + {detail.order.remainingTotal}
                  </span>
                </div>
                <QuantityProgressBar
                  ordered={detail.order.orderedTotal}
                  ok={detail.order.receivedOkTotal}
                  ng={detail.order.receivedNgTotal}
                  short={detail.order.shortTotal}
                  pending={detail.order.pendingTotal}
                />
                <div className="grid grid-cols-3 gap-2 pt-1 text-xs md:grid-cols-6">
                  {[
                    [t('ordered'), detail.order.orderedTotal, 'text-[var(--text)]'],
                    [t('shipped'), detail.order.shippedTotal, 'text-[var(--info-text)]'],
                    [t('remaining'), detail.order.remainingTotal, 'text-[var(--text-2)]'],
                    [t('ok'), detail.order.receivedOkTotal, 'text-[var(--primary-text)]'],
                    [t('ng'), detail.order.receivedNgTotal, 'text-[var(--danger-text)]'],
                    [t('short'), detail.order.shortTotal, 'text-[var(--warning-text)]'],
                  ].map(([lbl, num, cls]) => (
                    <div key={String(lbl)}>
                      <div className="text-[11px] text-[var(--text-3)]">{lbl}</div>
                      <div className={`mt-0.5 text-sm font-semibold tabular-nums ${cls}`}>
                        {Number(num).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs md:grid-cols-2">
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '工艺要求：' : 'Process: '}</span>
                  <span className="text-[var(--text)]">{detail.order.processType || '—'}</span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '承诺交期：' : 'Promised Date: '}</span>
                  <span className="font-mono text-[var(--text)]">{detail.order.promisedDate || '—'}</span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '质量门槛：' : 'Quality Gate: '}</span>
                  <span className="text-[var(--text)]">{detail.order.qualityThreshold || '—'}</span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '包装规范：' : 'Packaging: '}</span>
                  <span className="text-[var(--text)]">{detail.order.packagingSpec || '—'}</span>
                </div>
                <div className="md:col-span-2">
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '外协工艺承诺：' : 'Commitment: '}</span>
                  <span className="text-[var(--text)]">{detail.order.vendorProcessCommitment || '—'}</span>
                </div>
                {user?.isInternal && detail.order.vendorPriceNote ? (
                  <div className="md:col-span-2 rounded-lg bg-[var(--fill)] px-3 py-2">
                    <span className="font-medium text-[var(--text-2)]">
                      {locale === 'zh' ? '内部核价备注（外协端不可见）：' : 'Internal Price Note (Hidden from Vendors): '}
                    </span>
                    <span className="text-[var(--text)]">{detail.order.vendorPriceNote}</span>
                  </div>
                ) : null}
              </div>

              <div className="border-t border-[var(--separator)] pt-3">
                <div className="mb-2 text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '委外物料明细行' : 'Order Lines'}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                        <th className="py-2 pr-3 font-medium whitespace-nowrap">{locale === 'zh' ? '料号 / 品名' : 'Part'}</th>
                        <th className="py-2 px-2 font-medium whitespace-nowrap">{locale === 'zh' ? '图纸版本' : 'Rev'}</th>
                        <th className="py-2 px-2 text-right font-medium whitespace-nowrap">{t('ordered')}</th>
                        <th className="py-2 px-2 text-right font-medium whitespace-nowrap">{t('shipped')}</th>
                        <th className="py-2 px-2 text-right font-medium whitespace-nowrap">{t('ok')}</th>
                        <th className="py-2 px-2 text-right font-medium whitespace-nowrap">{t('ng')}</th>
                        <th className="py-2 px-2 text-right font-medium whitespace-nowrap">{t('short')}</th>
                        <th className="py-2 pl-2 text-right font-medium whitespace-nowrap">{t('pending')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.lines.map((l) => (
                        <tr key={l.id} className="border-b border-[var(--separator)]">
                          <td className="py-2.5 pr-3">
                            <div className="font-medium text-[var(--text)]">{l.partName}</div>
                            <div className="font-mono text-[11px] text-[var(--text-3)]">{l.partCode} · {l.spec}</div>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <span className="font-mono">{l.drawingVersion}</span>
                            {l.requiresReconfirm ? (
                              <span className="ml-1.5 rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] text-[var(--warning-text)]">
                                {locale === 'zh' ? '待重确认' : 'Reconfirm'}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums font-medium">{l.orderedQty}</td>
                          <td className="py-2.5 px-2 text-right tabular-nums">{l.shippedQty}</td>
                          <td className="py-2.5 px-2 text-right tabular-nums text-[var(--primary-text)]">{l.receivedOk}</td>
                          <td className="py-2.5 px-2 text-right tabular-nums text-[var(--danger-text)]">{l.receivedNg}</td>
                          <td className="py-2.5 px-2 text-right tabular-nums text-[var(--warning-text)]">{l.shortQty}</td>
                          <td className="py-2.5 pl-2 text-right tabular-nums text-[var(--info-text)]">{l.pendingQty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}

          {/* Sub-tab: Shipments & Carton Receiving */}
          {subTab === 'shipments' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[var(--text-2)]">
                  {locale === 'zh'
                    ? `当前可发余额：${detail.order.remainingTotal} 件 · 在途待核收：${detail.order.pendingTotal} 件`
                    : `Remaining: ${detail.order.remainingTotal} · In transit: ${detail.order.pendingTotal}`}
                </div>
                {detail.order.remainingTotal > 0 &&
                !detail.order.pendingReconfirm &&
                ['confirmed', 'in_progress', 'partially_received'].includes(detail.order.status) ? (
                  <button
                    type="button"
                    onClick={() => setShowShipForm((v) => !v)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sc-hover-primary"
                  >
                    <Truck className="h-3.5 w-3.5" />
                    {t('dispatchBox')}
                  </button>
                ) : null}
              </div>

              {showShipForm ? (
                <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <input
                      className="sc-input font-mono"
                      placeholder={locale === 'zh' ? '箱号 * (如 BOX-260425-03)' : 'Box No. *'}
                      value={boxNo}
                      onChange={(e) => setBoxNo(e.target.value)}
                    />
                    <input
                      className="sc-input font-mono"
                      placeholder={locale === 'zh' ? '批号 (如 LOT-SZJX-03)' : 'Lot No.'}
                      value={lotNo}
                      onChange={(e) => setLotNo(e.target.value)}
                    />
                    <input
                      type="number"
                      min={1}
                      max={detail.order.remainingTotal}
                      className="sc-input tabular-nums"
                      placeholder={`${locale === 'zh' ? '本箱发货数 ≤' : 'Qty <='} ${detail.order.remainingTotal}`}
                      value={shipQty}
                      onChange={(e) => setShipQty(e.target.value)}
                    />
                    <input
                      className="sc-input"
                      placeholder={locale === 'zh' ? '运输单号' : 'Tracking No.'}
                      value={trackingNo}
                      onChange={(e) => setTrackingNo(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowShipForm(false)}
                      className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs"
                    >
                      {t('cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleCreateShipment}
                      className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                    >
                      {t('submit')}
                    </button>
                  </div>
                </div>
              ) : null}

              {detail.shipments.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
              ) : (
                <div className="space-y-2.5">
                  {detail.shipments.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Package className="h-4 w-4 text-[var(--text-2)]" />
                          <span className="font-mono font-semibold text-[var(--text)]">{s.boxNo}</span>
                          <span className="font-mono text-[var(--text-3)]">{s.lotNo}</span>
                          <StatusBadge status={s.status} />
                        </div>
                        {user?.canReceive && s.status === 'dispatched' && s.pendingQty > 0 ? (
                          <button
                            type="button"
                            onClick={() => onOpenReceive(s)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white sc-hover-primary"
                          >
                            {t('bookReceipt')}
                          </button>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-[var(--text-2)]">
                        <span>{t('shipped')}: <strong className="text-[var(--text)]">{s.shippedQty}</strong></span>
                        <span>{t('ok')}: <strong className="text-[var(--primary-text)]">{s.receivedOk}</strong></span>
                        <span>{t('ng')}: <strong className="text-[var(--danger-text)]">{s.receivedNg}</strong></span>
                        <span>{t('short')}: <strong className="text-[var(--warning-text)]">{s.shortQty}</strong></span>
                        <span>{t('pending')}: <strong className="text-[var(--info-text)]">{s.pendingQty}</strong></span>
                        {s.overQty > 0 ? (
                          <span className="text-[var(--danger-text)]">{t('overage')}: +{s.overQty}</span>
                        ) : null}
                      </div>
                      {s.trackingNo ? (
                        <div className="text-[11px] text-[var(--text-3)]">
                          {s.carrier} · {s.trackingNo}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {detail.receipts.length > 0 ? (
                <div className="border-t border-[var(--separator)] pt-3 space-y-2">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '收货与异常台账（原发货数不可篡改）' : 'Receipt & Exception Ledger'}
                  </div>
                  {detail.receipts.map((r) => (
                    <div key={r.id} className="rounded-xl bg-[var(--fill-subtle)] p-3 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-medium">{r.receiptNo} · {r.boxNo}</span>
                        <StatusBadge status={r.status} />
                      </div>
                      <div className="text-[var(--text-2)] tabular-nums">
                        {t('shipped')} {r.shippedQty} → {t('ok')} {r.receivedOk} / {t('ng')} {r.receivedNg} / {t('short')} {r.shortQty}
                        {r.overQty > 0 ? ` / ${t('overage')} +${r.overQty}` : ''}
                      </div>
                      {r.exceptionNote ? (
                        <p className="text-[var(--warning-text)]">{r.exceptionNote}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Sub-tab: Drawings & Change Requests */}
          {subTab === 'drawings' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-[var(--text)]">
                    {detail.order.drawingCode || '—'} ({detail.order.drawingVersion})
                  </span>
                  {detail.order.watermarkEnabled ? (
                    <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                      {t('watermarkTag')}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {user?.canManageOrders ? (
                    <>
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]">
                        <FileUp className="h-3.5 w-3.5" />
                        <span>{t('uploadAttachment')}</span>
                        <input
                          type="file"
                          className="hidden"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,.svg,.csv,.txt"
                          onChange={(e) => {
                            const f = e.target.files?.[0]
                            if (f) void handleUploadFile(f)
                            e.currentTarget.value = ''
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowCrForm((v) => !v)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sc-hover-primary"
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                        {t('issueChange')}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>

              {showCrForm ? (
                <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5">
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    <input
                      className="sc-input font-mono"
                      placeholder={locale === 'zh' ? '新图纸版本 * (如 V2.4)' : 'New Drawing Rev *'}
                      value={newDwgVer}
                      onChange={(e) => setNewDwgVer(e.target.value)}
                    />
                    <input
                      className="sc-input"
                      placeholder={locale === 'zh' ? '变更摘要 *' : 'Change Summary *'}
                      value={crSummary}
                      onChange={(e) => setCrSummary(e.target.value)}
                    />
                  </div>
                  <textarea
                    className="sc-textarea"
                    placeholder={locale === 'zh' ? '变更原因与影响说明（提交后外协必须重新确认受影响行）' : 'Reason & impact'}
                    value={crReason}
                    onChange={(e) => setCrReason(e.target.value)}
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowCrForm(false)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                      {t('cancel')}
                    </button>
                    <button type="button" disabled={busy} onClick={handleCreateCr} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                      {t('submit')}
                    </button>
                  </div>
                </div>
              ) : null}

              {detail.attachments.length > 0 ? (
                <div className="space-y-2">
                  {detail.attachments.map((att) => (
                    <div key={att.id} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--text)]">
                          {att.filename} · {att.drawingVersion}
                        </div>
                        <div className="truncate text-[11px] text-[var(--text-3)]">
                          {att.watermarkText || `${(att.sizeBytes / 1024).toFixed(1)} KB`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePreviewDrawing(att.id)}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {t('downloadDrawing')}
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              {drawingPreviewUrl ? (
                <div className="overflow-hidden rounded-xl bg-[var(--block-2)] p-2">
                  <img
                    src={drawingPreviewUrl}
                    alt="Controlled watermarked drawing"
                    className="max-h-72 w-full object-contain rounded-lg"
                  />
                </div>
              ) : null}

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '变更单与重新确认记录' : 'Change Requests'}
                </div>
                {detail.changeRequests.length === 0 ? (
                  <div className="py-4 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
                ) : (
                  detail.changeRequests.map((cr) => (
                    <div key={cr.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-semibold">
                          {cr.crNo} · {cr.oldDrawingVersion} → {cr.newDrawingVersion}
                        </span>
                        <StatusBadge status={cr.status} />
                      </div>
                      <div className="text-[var(--text)]">{cr.summary}</div>
                      {cr.reconfirmedBy ? (
                        <div className="text-[11px] text-[var(--primary-text)]">
                          {locale === 'zh' ? '已由外协重新确认' : 'Reconfirmed by'}: {cr.reconfirmedBy} ({cr.reconfirmedAt.slice(0, 16).replace('T', ' ')})
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}

          {/* Sub-tab: Quality Feedback */}
          {subTab === 'quality' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '返工 / 补发 / 让步接收 / 退回闭环' : 'Rework / Reship / Concession / Return'}
                </span>
                {(user?.canManageQuality || user?.canManageOrders) ? (
                  <button
                    type="button"
                    onClick={() => setShowQfForm((v) => !v)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {t('logQuality')}
                  </button>
                ) : null}
              </div>

              {showQfForm ? (
                <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2.5">
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                    <input
                      className="sc-input font-mono"
                      placeholder={locale === 'zh' ? '关联箱号' : 'Box No.'}
                      value={qfBoxNo}
                      onChange={(e) => setQfBoxNo(e.target.value)}
                    />
                    <input
                      type="number"
                      min={1}
                      className="sc-input tabular-nums"
                      placeholder={locale === 'zh' ? '不良数量 *' : 'Defect Qty *'}
                      value={qfQty}
                      onChange={(e) => setQfQty(e.target.value)}
                    />
                    <input
                      type="date"
                      className="sc-input"
                      value={qfDue}
                      onChange={(e) => setQfDue(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <AppSelect
                      value={qfDisp}
                      onValueChange={setQfDisp}
                      options={[
                        { value: 'rework', label: t('dispRework') },
                        { value: 'reship', label: t('dispReship') },
                        { value: 'concession', label: t('dispConcession') },
                        { value: 'return', label: t('dispReturn') },
                      ]}
                    />
                    <AppSelect
                      value={qfSeverity}
                      onValueChange={setQfSeverity}
                      options={[
                        { value: 'minor', label: t('sevMinor') },
                        { value: 'major', label: t('sevMajor') },
                        { value: 'critical', label: t('sevCritical') },
                      ]}
                    />
                  </div>
                  <textarea
                    className="sc-textarea"
                    placeholder={locale === 'zh' ? '描述不合格检验项与处置要求 *' : 'Describe defect and required action *'}
                    value={qfDesc}
                    onChange={(e) => setQfDesc(e.target.value)}
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowQfForm(false)} className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs">
                      {t('cancel')}
                    </button>
                    <button type="button" disabled={busy} onClick={handleCreateQf} className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white">
                      {t('submit')}
                    </button>
                  </div>
                </div>
              ) : null}

              {detail.qualityFeedback.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
              ) : (
                detail.qualityFeedback.map((qf) => (
                  <div key={qf.id} className="rounded-xl bg-[var(--block-2)] p-3.5 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold">{qf.feedbackNo} · {qf.boxNo || '—'}</span>
                      <StatusBadge status={qf.status} />
                    </div>
                    <p className="text-[var(--text)]">{qf.defectDesc}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--text-2)]">
                      <span>{locale === 'zh' ? '不良数' : 'Defects'}: <strong className="text-[var(--danger-text)]">{qf.defectQty}</strong></span>
                      <span>{locale === 'zh' ? '处置' : 'Disposition'}: {qf.disposition}</span>
                      <span>{locale === 'zh' ? '整改截止' : 'Due'}: {qf.rectificationDueDate || '—'}</span>
                    </div>
                    {qf.vendorResponse ? (
                      <div className="rounded-lg bg-[var(--fill)] px-2.5 py-1.5 text-[var(--text-2)]">
                        {locale === 'zh' ? '外协整改答复：' : 'Vendor Response: '}
                        {qf.vendorResponse}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          ) : null}

          {/* Sub-tab: Restricted Share Grants */}
          {subTab === 'grants' && user?.isInternal ? (
            <div className="space-y-3">
              <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                  <Lock className="h-4 w-4 text-[var(--primary-text)]" />
                  {locale === 'zh' ? '签发受限外协协同短链（仅存 SHA-256 摘要，过期或撤销统一返回无对象提示）' : 'Issue Restricted Share Grant (Hash-only storage)'}
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                  <AppSelect
                    value={grantScope}
                    onValueChange={setGrantScope}
                    options={[
                      { value: 'order_collaborate', label: locale === 'zh' ? '协同确认与发货' : 'Collaborate & Ship' },
                      { value: 'order_readonly', label: locale === 'zh' ? '仅查看本单进度' : 'Order Read-Only' },
                      { value: 'drawing_view', label: locale === 'zh' ? '仅查阅水印图纸' : 'Watermarked Drawing Only' },
                    ]}
                  />
                  <AppSelect
                    value={grantHours}
                    onValueChange={setGrantHours}
                    options={[
                      { value: '24', label: locale === 'zh' ? '24 小时有效' : '24 Hours' },
                      { value: '72', label: locale === 'zh' ? '72 小时有效' : '72 Hours' },
                      { value: '168', label: locale === 'zh' ? '7 天有效' : '7 Days' },
                    ]}
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreateGrant}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sc-hover-primary"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    {locale === 'zh' ? '生成短链' : 'Generate Link'}
                  </button>
                </div>

                {createdPortalUrl ? (
                  <div className="flex items-center gap-2 rounded-lg bg-[var(--primary-soft)] p-2.5 text-xs">
                    <code className="min-w-0 flex-1 truncate text-[var(--primary-text)]">
                      {createdPortalUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(createdPortalUrl)
                        void showToast('success', locale === 'zh' ? '已复制外协协同短链' : 'Portal link copied')
                      }}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-[var(--brand)] px-2.5 text-white"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {t('copyLink')}
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="space-y-2">
                {detail.shareGrants.map((g) => (
                  <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-medium">{g.tokenPrefix}••••</span>
                        <StatusBadge status={g.status} />
                        <span className="text-[var(--text-3)]">{g.scopeLevel}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '到期' : 'Expires'}: {g.expiresAt.slice(0, 16).replace('T', ' ')} · {locale === 'zh' ? '访问次数' : 'Hits'}: {g.accessCount}
                      </div>
                    </div>
                    {g.status === 'active' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRevokeGrant(g.id)}
                        className="h-7 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                      >
                        {t('revoke')}
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Sub-tab: Audit & Vendor Revisions */}
          {subTab === 'audit' ? (
            <div className="space-y-4">
              {detail.vendorRevisions.length > 0 ? (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--text)]">{t('revisionsTitle')}</div>
                  {detail.vendorRevisions.map((vr) => (
                    <div key={vr.id} className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-medium">
                          Rev #{vr.revisionNo} · {vr.drawingVersion} · {vr.offeredQty} pcs · {vr.promisedDate}
                        </span>
                        <span className="text-[11px] text-[var(--text-3)]">{vr.submittedBy}</span>
                      </div>
                      <p className="text-[var(--text-2)]">{vr.processCommitment}</p>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <History className="h-3.5 w-3.5" />
                  {t('auditTitle')}
                </div>
                {detail.auditEvents.map((ev) => (
                  <div key={ev.id} className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-medium text-[var(--text)]">{ev.action}</span>
                      <span className="text-[11px] text-[var(--text-3)]">
                        {ev.actorName} ({ev.actorRole}) · {ev.createdAt.slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </DrawerShell>
  )
}
