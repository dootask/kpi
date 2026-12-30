import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  Box,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  GitCompare,
  Lock,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { RightDrawer } from '@/components/RightDrawer'
import { StatusBadge } from '@/components/StatusBadge'
import { A4DocumentPreview } from '@/components/A4DocumentPreview'
import { ShareModal } from '@/components/ShareModal'
import { ShipmentFormDrawer } from '@/components/ShipmentFormDrawer'
import { api, downloadFile } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  BoxTemplate,
  DocSnapshot,
  DocTemplate,
  DocType,
  DocVersion,
  Goods,
  Package,
  PackageLine,
  Party,
  RevisionDiff,
  ShareGrant,
  Shipment,
  ShipmentDetail,
  SourceOrder,
} from '@/lib/types'

interface WorkbenchTabProps {
  shipments: Shipment[]
  selectedShipmentId: string
  onSelectShipmentId: (id: string) => void
  parties: Party[]
  goods: Goods[]
  boxes: BoxTemplate[]
  orders: SourceOrder[]
  templates: DocTemplate[]
  canIssueOrShare: boolean
  onRefreshGlobal: () => Promise<void>
}

function buildDraftSnapshot(detail: ShipmentDetail): DocSnapshot {
  const s = detail.shipment
  return {
    shipment_id: s.id,
    shipment_no: s.shipment_no,
    invoice_no: s.invoice_no,
    packing_list_no: s.packing_list_no,
    si_no: s.si_no,
    revision_no: 0,
    is_draft: true,
    invoice_date: s.invoice_date,
    etd: s.etd,
    eta: s.eta,
    cutoff_date: s.cutoff_date,
    incoterm: s.incoterm,
    incoterm_version: s.incoterm_version,
    incoterm_place: s.incoterm_place,
    port_of_loading: s.port_of_loading,
    port_of_discharge: s.port_of_discharge,
    final_destination: s.final_destination,
    destination_country: s.destination_country,
    transport_mode: s.transport_mode,
    vessel_voyage: s.vessel_voyage,
    container_no: s.container_no,
    seal_no: s.seal_no,
    currency: s.currency,
    rounding_decimals: s.rounding_decimals,
    payment_terms: s.payment_terms,
    shipping_marks: s.shipping_marks || 'N/M',
    signature_label: s.signature_label,
    shipper: detail.shipper ?? null,
    consignee: detail.consignee ?? null,
    notify_party: detail.notify_party ?? null,
    template_name: detail.template?.name ?? 'Standard Export Set',
    template_lang: detail.template?.lang ?? 'bilingual',
    template_header: detail.template?.header_title ?? '',
    template_footer: detail.template?.footer_note ?? 'Certified true and correct.',
    lines: detail.allocations.map((a) => ({
      order_no: a.order_no,
      sku: a.sku,
      name_en: a.name_en,
      name_zh: a.name_zh,
      hs_code: a.hs_code,
      origin_country: a.origin_country,
      unit: a.unit,
      qty: a.allocated_qty,
      unit_price: a.unit_price,
      line_amount: a.line_amount ?? '0.00',
      currency: s.currency,
    })),
    packages: detail.packages.map((p) => ({
      carton_no_from: p.carton_no_from,
      carton_no_to: p.carton_no_to,
      package_count: p.package_count,
      package_type: p.package_type,
      pallet_no: p.pallet_no,
      container_no: p.container_no,
      seal_no: p.seal_no,
      length_cm: p.length_cm,
      width_cm: p.width_cm,
      height_cm: p.height_cm,
      tare_weight_kg: p.tare_weight_kg,
      net_weight_kg: p.net_weight_kg,
      gross_weight_kg: p.gross_weight_kg,
      cbm: p.cbm ?? '0.000',
      is_mixed: Boolean(p.is_mixed),
      shipping_marks: p.shipping_marks,
      remarks: p.remarks,
      lines: p.lines.map((l) => ({
        sku: l.sku,
        name_en: l.name_en,
        name_zh: l.name_zh ?? '',
        hs_code: l.hs_code,
        qty: l.qty,
        unit: l.unit,
        net_weight_kg: l.net_weight_kg,
      })),
    })),
    totals: detail.totals,
  }
}

export function WorkbenchTab({
  shipments,
  selectedShipmentId,
  onSelectShipmentId,
  parties,
  goods,
  boxes,
  orders,
  templates,
  canIssueOrShare,
  onRefreshGlobal,
}: WorkbenchTabProps) {
  const { locale, t } = useI18n()

  const [detail, setDetail] = useState<ShipmentDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit')
  const [leftSection, setLeftSection] = useState<'header' | 'allocations' | 'packing' | 'validation'>('allocations')
  const [docType, setDocType] = useState<DocType>('CI')
  const [selectedRev, setSelectedRev] = useState<string>('draft')
  const [loadedVersion, setLoadedVersion] = useState<DocVersion | null>(null)

  // Drawers & Modals
  const [editHeaderOpen, setEditHeaderOpen] = useState(false)
  const [allocDrawerOpen, setAllocDrawerOpen] = useState(false)
  const [pkgDrawerOpen, setPkgDrawerOpen] = useState(false)
  const [editingPkg, setEditingPkg] = useState<Package | null>(null)
  const [issueDrawerOpen, setIssueDrawerOpen] = useState(false)
  const [diffDrawerOpen, setDiffDrawerOpen] = useState(false)
  const [diffData, setDiffData] = useState<RevisionDiff | null>(null)
  const [shareCreateOpen, setShareCreateOpen] = useState(false)
  const [activeShareGrant, setActiveShareGrant] = useState<ShareGrant | null>(null)
  const [shareModalOpen, setShareModalOpen] = useState(false)

  // Allocation Form
  const [allocOrderLineId, setAllocOrderLineId] = useState('')
  const [allocQty, setAllocQty] = useState('')
  const [allocPrice, setAllocPrice] = useState('')

  // Package / Mixed Carton Form
  const [pkgFrom, setPkgFrom] = useState('1')
  const [pkgTo, setPkgTo] = useState('1')
  const [pkgType, setPkgType] = useState('CTN')
  const [pkgPallet, setPkgPallet] = useState('')
  const [pkgL, setPkgL] = useState('100')
  const [pkgW, setPkgW] = useState('100')
  const [pkgH, setPkgH] = useState('100')
  const [pkgTare, setPkgTare] = useState('4.500')
  const [pkgNet, setPkgNet] = useState('50.000')
  const [pkgGross, setPkgGross] = useState('54.500')
  const [pkgRemarks, setPkgRemarks] = useState('')
  const [pkgLines, setPkgLines] = useState<PackageLine[]>([])

  // Issue Form
  const [issueReason, setIssueReason] = useState('')
  const [issueSig, setIssueSig] = useState('')

  // Share Create Form
  const [shareLabel, setShareLabel] = useState('')
  const [shareDocs, setShareDocs] = useState<DocType[]>(['CI', 'PL', 'SI', 'PD'])
  const [shareHours, setShareHours] = useState('168')
  const [shareLang, setShareLang] = useState<'en' | 'zh'>('en')

  const activeId = selectedShipmentId || shipments[0]?.id || ''

  const loadDetail = async (id: string) => {
    if (!id) return
    setLoading(true)
    try {
      const d = await api.getShipment(id)
      setDetail(d)
      if (d.shipment.current_revision > 0 && d.shipment.status === 'issued') {
        const revStr = String(d.shipment.current_revision)
        setSelectedRev(revStr)
        const ver = await api.getVersion(id, d.shipment.current_revision)
        setLoadedVersion(ver)
      } else {
        setSelectedRev('draft')
        setLoadedVersion(null)
      }
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Load failed')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (activeId) void loadDetail(activeId)
  }, [activeId])

  const handleVersionChange = async (val: string) => {
    setSelectedRev(val)
    if (val === 'draft' || !detail) {
      setLoadedVersion(null)
      return
    }
    try {
      const ver = await api.getVersion(detail.shipment.id, Number(val))
      setLoadedVersion(ver)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed to load snapshot')
    }
  }

  const activeSnapshot = useMemo<DocSnapshot | null>(() => {
    if (selectedRev !== 'draft' && loadedVersion) {
      return loadedVersion.snapshot
    }
    if (!detail) return null
    return buildDraftSnapshot(detail)
  }, [selectedRev, loadedVersion, detail])

  const allOrderLines = useMemo(
    () =>
      orders.flatMap((o) =>
        o.lines.map((l) => ({
          ...l,
          order_no: o.order_no,
          currency: o.currency,
        })),
      ),
    [orders],
  )

  const handleAddAllocation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail || !allocOrderLineId || !allocQty) return
    try {
      const updated = await api.addAllocation(detail.shipment.id, {
        order_line_id: allocOrderLineId,
        allocated_qty: allocQty,
        unit_price: allocPrice,
      })
      setDetail(updated)
      setSelectedRev('draft')
      setLoadedVersion(null)
      setAllocDrawerOpen(false)
      void showToast('success', locale === 'zh' ? '已分配来源订单数量' : 'Order line allocated')
      await onRefreshGlobal()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Allocation failed')
    }
  }

  const handleRemoveAllocation = async (allocId: string) => {
    if (!detail) return
    try {
      const updated = await api.deleteAllocation(detail.shipment.id, allocId)
      setDetail(updated)
      setSelectedRev('draft')
      setLoadedVersion(null)
      void showToast('success', locale === 'zh' ? '已移除分配行' : 'Allocation removed')
      await onRefreshGlobal()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const openPackageDrawer = (pkg: Package | null) => {
    setEditingPkg(pkg)
    if (pkg) {
      setPkgFrom(String(pkg.carton_no_from))
      setPkgTo(String(pkg.carton_no_to))
      setPkgType(pkg.package_type || 'CTN')
      setPkgPallet(pkg.pallet_no || '')
      setPkgL(pkg.length_cm)
      setPkgW(pkg.width_cm)
      setPkgH(pkg.height_cm)
      setPkgTare(pkg.tare_weight_kg || '1.500')
      setPkgNet(pkg.net_weight_kg)
      setPkgGross(pkg.gross_weight_kg)
      setPkgRemarks(pkg.remarks || '')
      setPkgLines(pkg.lines.length > 0 ? pkg.lines : [])
    } else {
      const nextNo =
        detail && detail.packages.length > 0
          ? Math.max(...detail.packages.map((p) => p.carton_no_to)) + 1
          : 1
      setPkgFrom(String(nextNo))
      setPkgTo(String(nextNo))
      setPkgType('CTN')
      setPkgPallet('')
      setPkgL('100')
      setPkgW('100')
      setPkgH('100')
      setPkgTare('4.500')
      setPkgNet('10.000')
      setPkgGross('14.500')
      setPkgRemarks('')
      const firstAlloc = detail?.allocations[0]
      setPkgLines(
        firstAlloc
          ? [
              {
                allocation_id: firstAlloc.id,
                sku: firstAlloc.sku,
                name_en: firstAlloc.name_en,
                hs_code: firstAlloc.hs_code,
                qty: firstAlloc.allocated_qty,
                unit: firstAlloc.unit,
                net_weight_kg: '10.000',
              },
            ]
          : [],
      )
    }
    setPkgDrawerOpen(true)
  }

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail) return
    const payload = {
      carton_no_from: Number(pkgFrom) || 1,
      carton_no_to: Number(pkgTo) || Number(pkgFrom) || 1,
      package_type: pkgType,
      pallet_no: pkgPallet,
      container_no: detail.shipment.container_no,
      seal_no: detail.shipment.seal_no,
      length_cm: pkgL,
      width_cm: pkgW,
      height_cm: pkgH,
      tare_weight_kg: pkgTare,
      net_weight_kg: pkgNet,
      gross_weight_kg: pkgGross,
      remarks: pkgRemarks,
      lines: pkgLines.filter((l) => l.sku.trim() !== ''),
    }
    try {
      const updated = editingPkg
        ? await api.updatePackage(detail.shipment.id, editingPkg.id, payload)
        : await api.addPackage(detail.shipment.id, payload)
      setDetail(updated)
      setSelectedRev('draft')
      setLoadedVersion(null)
      setPkgDrawerOpen(false)
      void showToast('success', locale === 'zh' ? '箱规与混箱明细已保存' : 'Carton saved')
      await onRefreshGlobal()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save package failed')
    }
  }

  const handleDeletePackage = async (pkg: Package) => {
    if (!detail) return
    const ok = await confirmAction({
      title: `${t('delete')} #${pkg.carton_no_from}-${pkg.carton_no_to}`,
      message: locale === 'zh' ? '确定删除该箱头及其箱内 SKU 明细吗？' : 'Delete this carton and its packed SKU lines?',
      confirmText: t('delete'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      const updated = await api.deletePackage(detail.shipment.id, pkg.id)
      setDetail(updated)
      setSelectedRev('draft')
      setLoadedVersion(null)
      void showToast('success', locale === 'zh' ? '已删除箱头' : 'Carton removed')
      await onRefreshGlobal()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const handleRunValidate = async () => {
    if (!detail) return
    try {
      const res = await api.validateShipment(detail.shipment.id)
      const fresh = await api.getShipment(detail.shipment.id)
      setDetail(fresh)
      setLeftSection('validation')
      if (res.validation.valid) {
        void showToast('success', locale === 'zh' ? '跨单校验全部通过，可发放不可变快照' : 'All cross-document checks passed')
      } else {
        void showToast(
          'warning',
          locale === 'zh'
            ? `发现 ${res.validation.error_count} 项阻断冲突，请逐项修正`
            : `Found ${res.validation.error_count} blocking conflicts`,
        )
      }
      await onRefreshGlobal()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Validation failed')
    }
  }

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail) return
    const ok = await confirmAction({
      title: detail.shipment.current_revision > 0 ? t('wbReviseSnapshot') : t('wbIssueSnapshot'),
      message:
        locale === 'zh'
          ? `确定为 ${detail.shipment.shipment_no} 发放不可变快照 Rev #${detail.shipment.current_revision + 1} 吗？发放后抬头与明细将被永久冻结。`
          : `Issue immutable snapshot Rev #${detail.shipment.current_revision + 1} for ${detail.shipment.shipment_no}? Headers and totals will be frozen.`,
      confirmText: locale === 'zh' ? '确认发放' : 'Confirm Issue',
      cancelText: t('cancel'),
    })
    if (!ok) return
    try {
      const res = await api.issueVersion(detail.shipment.id, {
        reason: issueReason,
        signature_label: issueSig,
      })
      setDetail(res.shipment)
      setLoadedVersion(res.version)
      setSelectedRev(String(res.version.revision_no))
      setIssueDrawerOpen(false)
      void showToast('success', `${locale === 'zh' ? '已发放不可变快照' : 'Issued snapshot'} Rev #${res.version.revision_no}`)
      await onRefreshGlobal()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Issue failed')
    }
  }

  const handleOpenDiff = async () => {
    if (!detail) return
    try {
      const fromRev = detail.shipment.current_revision >= 1 ? detail.shipment.current_revision : undefined
      const d = await api.diffRevisions(detail.shipment.id, fromRev, 0)
      setDiffData(d)
      setDiffDrawerOpen(true)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Diff failed')
    }
  }

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail) return
    const revNo = selectedRev !== 'draft' ? Number(selectedRev) : detail.shipment.current_revision
    try {
      const grant = await api.createShare({
        shipment_id: detail.shipment.id,
        revision_no: revNo,
        label: shareLabel || `${detail.shipment.shipment_no} Rev #${revNo}`,
        doc_types: shareDocs,
        lang: shareLang,
        expires_hours: Number(shareHours) || 168,
      })
      setShareCreateOpen(false)
      setActiveShareGrant(grant)
      setShareModalOpen(true)
      await onRefreshGlobal()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Create share failed')
    }
  }

  const handleExport = async (format: 'xlsx' | 'zip') => {
    if (!detail) return
    const revParam = selectedRev !== 'draft' ? `&revision=${selectedRev}` : ''
    try {
      await downloadFile(
        `/api/shipments/${encodeURIComponent(detail.shipment.id)}/export?format=${format}${revParam}`,
        `${detail.shipment.shipment_no}_${selectedRev}.${format}`,
      )
      void showToast('success', `${format.toUpperCase()} ${locale === 'zh' ? '导出已开始' : 'download started'}`)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Export failed')
    }
  }

  // Live header CBM preview inside package drawer
  const liveHeaderCBM = useMemo(() => {
    const l = parseFloat(pkgL) || 0
    const w = parseFloat(pkgW) || 0
    const h = parseFloat(pkgH) || 0
    const count = Math.max(1, (parseInt(pkgTo, 10) || 1) - (parseInt(pkgFrom, 10) || 1) + 1)
    return (((l / 100) * (w / 100) * (h / 100)) * count).toFixed(3)
  }, [pkgL, pkgW, pkgH, pkgFrom, pkgTo])

  const grossLtNetWarning = (parseFloat(pkgGross) || 0) < (parseFloat(pkgNet) || 0)

  if (!activeId) {
    return (
      <div className="rounded-2xl bg-[var(--block)] py-16 text-center text-sm text-[var(--text-3)]">
        {t('empty')}
      </div>
    )
  }

  return (
    <div className="space-y-3.5">
      {/* Workbench Action & Context Bar (hidden on print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--block)] p-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <AppSelect
            value={activeId}
            onValueChange={onSelectShipmentId}
            className="w-52 sm:w-64"
            options={shipments.map((s) => ({
              value: s.id,
              label: `${s.shipment_no} · ${s.consignee_name || s.destination_country}`,
            }))}
          />
          {detail && (
            <AppSelect
              value={selectedRev}
              onValueChange={handleVersionChange}
              className="w-48"
              options={[
                { value: 'draft', label: t('wbVersionDraft') },
                ...detail.versions.map((v) => ({
                  value: String(v.revision_no),
                  label: `${t('wbVersionRev')}${v.revision_no} (${v.status})`,
                })),
              ]}
            />
          )}
          {detail && <StatusBadge status={detail.shipment.status} />}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleRunValidate}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            <span>{t('wbRunValidate')}</span>
          </button>
          {detail && detail.shipment.current_revision > 0 && (
            <button
              type="button"
              onClick={handleOpenDiff}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
            >
              <GitCompare className="h-3.5 w-3.5" />
              <span>{t('wbDiffVersions')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExport('xlsx')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => handleExport('zip')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
          >
            <Archive className="h-3.5 w-3.5" />
            <span>ZIP</span>
          </button>
          {canIssueOrShare && detail && detail.shipment.current_revision > 0 && (
            <button
              type="button"
              onClick={() => {
                setShareLabel(`${detail.shipment.shipment_no} Rev #${selectedRev !== 'draft' ? selectedRev : detail.shipment.current_revision}`)
                setShareCreateOpen(true)
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--info-soft)] px-2.5 text-xs font-medium text-[var(--info-text)] hover:opacity-90"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{t('wbShareForwarder')}</span>
            </button>
          )}
          {canIssueOrShare && detail && (
            <button
              type="button"
              onClick={() => {
                setIssueReason('')
                setIssueSig(detail.shipment.signature_label || detail.shipper?.name_en || '')
                setIssueDrawerOpen(true)
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {detail.shipment.current_revision > 0
                  ? t('wbReviseSnapshot')
                  : t('wbIssueSnapshot')}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Snapshot vs Draft Info Banner */}
      {detail && (
        <div
          className={`no-print flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs ${
            selectedRev !== 'draft'
              ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
              : detail.validation.valid
                ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
          }`}
        >
          <div className="flex items-center gap-2">
            {selectedRev !== 'draft' ? (
              <Lock className="h-3.5 w-3.5 shrink-0" />
            ) : detail.validation.valid ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {selectedRev !== 'draft'
                ? t('wbSnapshotBanner')
                : !detail.validation.valid
                  ? locale === 'zh'
                    ? `跨单校验发现 ${detail.validation.error_count} 项阻断冲突（受影响单证：${detail.validation.affected_docs.join(' / ')}），修正前禁止发放。`
                    : `${detail.validation.error_count} blocking validation errors (${detail.validation.affected_docs.join(' / ')}) must be fixed before issuing.`
                  : t('wbDraftBanner')}
            </span>
          </div>
          {detail.shipment.dirty_docs.length > 0 && selectedRev === 'draft' && (
            <span className="font-medium">
              {t('wbDirtyAlert')} {detail.shipment.dirty_docs.join(', ')}
            </span>
          )}
        </div>
      )}

      {/* Mobile View Switcher (< 1024px) */}
      <div className="no-print lg:hidden">
        <div className="grid grid-cols-2 rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('edit')}
            className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium ${
              viewMode === 'edit'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={viewMode === 'edit' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Edit3 className="h-3.5 w-3.5" />
            <span>{t('wbEditData')}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('preview')}
            className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium ${
              viewMode === 'preview'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={viewMode === 'preview' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{t('wbPreview')}</span>
          </button>
        </div>
      </div>

      {/* Main Split Workbench: Left Data Editor | Right Live A4 Preview */}
      {loading && !detail ? (
        <div className="rounded-2xl bg-[var(--block)] py-16 text-center text-sm text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : detail && activeSnapshot ? (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(400px,1fr)_minmax(480px,1.2fr)] gap-4 items-start">
          {/* LEFT PANEL: Data Editing & Cross-Doc Validation */}
          <div className={`no-print space-y-3 ${viewMode === 'preview' ? 'hidden lg:block' : 'block'}`}>
            {/* Section Segmented Switcher */}
            <div className="inline-flex w-full overflow-x-auto td-no-scrollbar rounded-[12px] bg-[var(--fill)] p-0.5">
              {(
                [
                  { id: 'allocations', label: t('wbAllocations'), count: detail.allocations.length },
                  { id: 'packing', label: t('wbPacking'), count: detail.packages.length },
                  { id: 'validation', label: t('wbValidation'), count: detail.validation.error_count },
                  { id: 'header', label: t('wbHeaderTerms'), count: 0 },
                ] as const
              ).map((item) => {
                const active = leftSection === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLeftSection(item.id)}
                    className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                  >
                    <span>{item.label}</span>
                    {item.count > 0 && (
                      <span
                        className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                          item.id === 'validation'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-2)]'
                        }`}
                      >
                        <span>{item.count}</span>
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {/* Section 1: Order Allocations */}
            {leftSection === 'allocations' && (
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '来源订单分配（支持多单并票 / 一单分运）' : 'Order Allocations (Consolidation & Split)'}
                    </h3>
                    <p className="text-xs text-[var(--text-3)]">
                      {locale === 'zh'
                        ? '服务端严格校验累计分配量 ≤ 订单总量，防超发。'
                        : 'Server strictly enforces cumulative allocated qty <= ordered qty.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const firstLine = allOrderLines.find((l) => Number(l.remaining_qty) > 0) ?? allOrderLines[0]
                      setAllocOrderLineId(firstLine?.id ?? '')
                      setAllocQty(firstLine?.remaining_qty || '10')
                      setAllocPrice(firstLine?.unit_price || '')
                      setAllocDrawerOpen(true)
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('wbAddAllocation')}</span>
                  </button>
                </div>

                <div className="divide-y divide-[var(--separator)]">
                  {detail.allocations.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[var(--text-3)]">{t('empty')}</div>
                  ) : (
                    detail.allocations.map((a) => (
                      <div key={a.id} className="flex items-start justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[13px] text-[var(--text)]">{a.sku}</span>
                            <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                              {a.order_no}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--text-3)]">
                              HS {a.hs_code}
                            </span>
                          </div>
                          <div className="truncate text-xs text-[var(--text-2)]">{a.name_en}</div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-right tabular-nums">
                          <div>
                            <div className="text-xs font-semibold text-[var(--text)]">
                              {a.allocated_qty} {a.unit} × {a.unit_price}
                            </div>
                            <div className="text-xs font-medium text-[var(--primary-text)]">
                              {detail.shipment.currency} {a.line_amount}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveAllocation(a.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                            title={t('delete')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
                  <div className="flex justify-between font-semibold text-[var(--text)] tabular-nums">
                    <span>{locale === 'zh' ? '发票总额 / 总件数' : 'Invoice Total / Qty'}</span>
                    <span>
                      {detail.totals.currency} {detail.totals.total_amount} ({detail.totals.total_invoiced_qty} PCS)
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-2)]">
                    {detail.totals.amount_in_words}
                  </div>
                </div>
              </div>
            )}

            {/* Section 2: Mixed Carton Packing */}
            {leftSection === 'packing' && (
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '装箱与混箱管理' : 'Cartons & Mixed Packing'}
                    </h3>
                    <p className="text-xs text-[var(--text-3)]">{t('wbMixedCartonHint')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openPackageDrawer(null)}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('wbAddPackage')}</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {detail.packages.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[var(--text-3)]">{t('empty')}</div>
                  ) : (
                    detail.packages.map((p) => {
                      const badWeight = parseFloat(p.gross_weight_kg) < parseFloat(p.net_weight_kg)
                      return (
                        <div
                          key={p.id}
                          className={`rounded-xl p-3 space-y-2 ${
                            badWeight ? 'bg-[var(--danger-soft)]' : 'bg-[var(--block-2)]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Box className="h-4 w-4 text-[var(--primary-text)]" />
                              <span className="font-mono text-xs font-semibold text-[var(--text)]">
                                CTN #{p.carton_no_from}
                                {p.carton_no_to > p.carton_no_from ? `-${p.carton_no_to}` : ''}
                              </span>
                              <span className="text-xs text-[var(--text-2)]">
                                ({p.package_count} {p.package_type})
                              </span>
                              {p.is_mixed && (
                                <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warning-text)]">
                                  {locale === 'zh' ? '混箱 (按箱头计体积)' : 'MIXED (Header CBM)'}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openPackageDrawer(p)}
                                className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)]"
                              >
                                {t('edit')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePackage(p)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                            <span>
                              {p.length_cm}×{p.width_cm}×{p.height_cm} cm ={' '}
                              <strong className="text-[var(--text)]">{p.cbm} m³</strong>
                            </span>
                            <span className={badWeight ? 'font-semibold text-[var(--danger-text)]' : ''}>
                              N.W. {p.net_weight_kg} kg / G.W. {p.gross_weight_kg} kg
                            </span>
                            {p.pallet_no && <span>Pallet: {p.pallet_no}</span>}
                          </div>

                          {p.lines.length > 0 && (
                            <div className="space-y-1 border-t border-[var(--separator)] pt-1.5 text-xs">
                              {p.lines.map((ln, idx) => (
                                <div key={idx} className="flex items-center justify-between gap-2 text-[var(--text-2)]">
                                  <span className="truncate">
                                    <strong className="text-[var(--text)]">{ln.sku}</strong> · {ln.name_en}
                                  </span>
                                  <span className="shrink-0 tabular-nums">
                                    {ln.qty} {ln.unit} ({ln.net_weight_kg} kg)
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-center text-xs tabular-nums">
                  <div>
                    <div className="text-[var(--text-3)]">N.W. / G.W.</div>
                    <div className="mt-0.5 font-semibold text-[var(--text)]">
                      {detail.totals.total_net_weight_kg} / {detail.totals.total_gross_weight_kg} kg
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">{locale === 'zh' ? '总体积 (箱头计)' : 'Total CBM'}</div>
                    <div className="mt-0.5 font-semibold text-[var(--primary-text)]">
                      {detail.totals.total_cbm} m³
                    </div>
                  </div>
                  <div>
                    <div className="text-[var(--text-3)]">{locale === 'zh' ? '装箱总数' : 'Packed Qty'}</div>
                    <div className="mt-0.5 font-semibold text-[var(--text)]">
                      {detail.totals.total_packed_qty} / {detail.totals.total_invoiced_qty}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Section 3: Cross-Document Validation */}
            {leftSection === 'validation' && (
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {locale === 'zh' ? '四单跨单校验引擎' : 'Cross-Document Validation Engine'}
                    </h3>
                    <p className="text-xs text-[var(--text-3)]">
                      {locale === 'zh'
                        ? '逐项检查 CI / PL / SI / PD 的数量、金额、毛净重、箱号与条款一致性'
                        : 'Pinpoints quantity, weight, carton, currency, Incoterm, and party conflicts'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const updated = await api.syncOverrides(detail.shipment.id)
                        setDetail(updated)
                        void showToast('success', t('wbSyncOverrides'))
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{t('wbSyncOverrides')}</span>
                    </button>
                  </div>
                </div>

                {detail.validation.issues.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] p-4 text-xs font-medium text-[var(--primary-text)]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      {locale === 'zh'
                        ? '全部跨单校验通过！无数量、毛净重、箱号或条款冲突。'
                        : 'All cross-document checks passed with zero conflicts.'}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detail.validation.issues.map((iss, idx) => (
                      <div
                        key={`${iss.code}-${idx}`}
                        className={`rounded-xl p-3 text-xs space-y-1.5 ${
                          iss.severity === 'error'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-semibold">{iss.code}</span>
                          <div className="flex items-center gap-1">
                            {iss.affected_docs.map((d) => (
                              <span
                                key={d}
                                className="rounded bg-black/10 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold"
                              >
                                {d}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div className="font-medium">
                          {locale === 'zh' ? iss.message_zh : iss.message_en}
                        </div>
                        {(iss.expected || iss.actual) && (
                          <div className="text-[11px] opacity-85 tabular-nums">
                            {locale === 'zh' ? '期望' : 'Expected'}: {iss.expected} ·{' '}
                            {locale === 'zh' ? '当前' : 'Actual'}: {iss.actual}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Section 4: Header & Terms Quick Summary */}
            {leftSection === 'header' && (
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '批次抬头与贸易条款' : 'Shipment Header & Trade Terms'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditHeaderOpen(true)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{t('edit')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[var(--text-3)]">Shipper / Exporter</div>
                    <div className="mt-1 font-semibold text-[var(--text)]">
                      {detail.shipper?.name_en || '—'}
                    </div>
                    <div className="mt-0.5 text-[var(--text-2)]">{detail.shipper?.name_zh}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[var(--text-3)]">Consignee</div>
                    <div className="mt-1 font-semibold text-[var(--text)]">
                      {detail.consignee?.name_en || '—'}
                    </div>
                    <div className="mt-0.5 text-[var(--text-2)]">{detail.consignee?.country_name}</div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[var(--text-3)]">Incoterms & Currency</div>
                    <div className="mt-1 font-semibold text-[var(--text)]">
                      {detail.shipment.incoterm} {detail.shipment.incoterm_place} ({detail.shipment.incoterm_version})
                    </div>
                    <div className="mt-0.5 text-[var(--text-2)]">
                      {detail.shipment.currency} · {detail.shipment.payment_terms}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3">
                    <div className="text-[var(--text-3)]">Vessel / Container / Dates</div>
                    <div className="mt-1 font-semibold text-[var(--text)]">
                      {detail.shipment.vessel_voyage || '—'}
                    </div>
                    <div className="mt-0.5 text-[var(--text-2)] font-mono">
                      {detail.shipment.container_no || '—'} / ETD {detail.shipment.etd || '—'}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT PANEL: Live A4 Paginated Document Preview */}
          <div className={viewMode === 'edit' ? 'hidden lg:block' : 'block'}>
            <A4DocumentPreview
              snapshot={activeSnapshot}
              docType={docType}
              onDocTypeChange={setDocType}
              onPrint={() => window.print()}
            />
          </div>
        </div>
      ) : null}

      {/* Edit Header Drawer */}
      <ShipmentFormDrawer
        open={editHeaderOpen}
        onOpenChange={setEditHeaderOpen}
        editing={detail?.shipment ?? null}
        parties={parties}
        templates={templates}
        onSaved={(updated) => {
          setDetail(updated)
          setSelectedRev('draft')
          setLoadedVersion(null)
          void onRefreshGlobal()
        }}
      />

      {/* Add Order Allocation Drawer */}
      <RightDrawer
        open={allocDrawerOpen}
        onOpenChange={setAllocDrawerOpen}
        title={t('wbAddAllocation')}
        description={
          locale === 'zh'
            ? '从来源订单选择商品行并输入本次分运数量（系统严格拦超额分运）'
            : 'Allocate remaining quantity from any source order (enforced server-side)'
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setAllocDrawerOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="alloc-form"
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              {t('save')}
            </button>
          </>
        }
      >
        <form id="alloc-form" onSubmit={handleAddAllocation} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '来源订单商品行' : 'Source Order Line'}
            </label>
            <AppSelect
              value={allocOrderLineId}
              onValueChange={(val) => {
                setAllocOrderLineId(val)
                const found = allOrderLines.find((l) => l.id === val)
                if (found) {
                  setAllocQty(found.remaining_qty || '1')
                  setAllocPrice(found.unit_price)
                }
              }}
              options={allOrderLines.map((l) => ({
                value: l.id,
                label: `${l.order_no} · ${l.sku} (${locale === 'zh' ? '余' : 'Rem'} ${l.remaining_qty}/${l.ordered_qty} ${l.unit})`,
              }))}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '本次分配数量' : 'Allocated Qty'}
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                value={allocQty}
                onChange={(e) => setAllocQty(e.target.value)}
                className="td-input tabular-nums"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '单价' : 'Unit Price'}
              </label>
              <input
                type="number"
                step="any"
                min="0.0001"
                value={allocPrice}
                onChange={(e) => setAllocPrice(e.target.value)}
                className="td-input tabular-nums"
                required
              />
            </div>
          </div>
        </form>
      </RightDrawer>

      {/* Add/Edit Mixed Carton Package Drawer */}
      <RightDrawer
        open={pkgDrawerOpen}
        onOpenChange={setPkgDrawerOpen}
        title={editingPkg ? `${t('edit')} CTN #${editingPkg.carton_no_from}-${editingPkg.carton_no_to}` : t('wbAddPackage')}
        description={t('wbMixedCartonHint')}
        sizeClassName="md:max-w-[620px]"
        footer={
          <>
            <button
              type="button"
              onClick={() => setPkgDrawerOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="pkg-form"
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              {t('save')}
            </button>
          </>
        }
      >
        <form id="pkg-form" onSubmit={handleSavePackage} className="space-y-4">
          {boxes.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '快捷套用箱规模板' : 'Quick Fill Box Template'}
              </label>
              <AppSelect
                value=""
                placeholder={locale === 'zh' ? '选择箱规模板自动填充长宽高...' : 'Pick box template...'}
                onValueChange={(boxId) => {
                  const b = boxes.find((x) => x.id === boxId)
                  if (b) {
                    setPkgL(b.length_cm)
                    setPkgW(b.width_cm)
                    setPkgH(b.height_cm)
                    setPkgTare(b.tare_weight_kg)
                    setPkgType(b.package_type)
                  }
                }}
                options={boxes.map((b) => ({
                  value: b.id,
                  label: `${b.code} · ${b.length_cm}×${b.width_cm}×${b.height_cm}cm (${b.package_type})`,
                }))}
              />
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '起始箱号' : 'Carton From'}
              </label>
              <input type="number" min="1" value={pkgFrom} onChange={(e) => setPkgFrom(e.target.value)} className="td-input tabular-nums" required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '结束箱号' : 'Carton To'}
              </label>
              <input type="number" min="1" value={pkgTo} onChange={(e) => setPkgTo(e.target.value)} className="td-input tabular-nums" required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '包装类型' : 'Pkg Type'}
              </label>
              <AppSelect
                value={pkgType}
                onValueChange={setPkgType}
                options={[
                  { value: 'CTN', label: 'CTN (Carton)' },
                  { value: 'PLT', label: 'PLT (Pallet)' },
                  { value: 'WOODEN_CASE', label: 'Wooden Case' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '托盘号' : 'Pallet No'}
              </label>
              <input type="text" value={pkgPallet} onChange={(e) => setPkgPallet(e.target.value)} className="td-input" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">L (cm)</label>
              <input type="number" step="any" min="0.1" value={pkgL} onChange={(e) => setPkgL(e.target.value)} className="td-input tabular-nums" required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">W (cm)</label>
              <input type="number" step="any" min="0.1" value={pkgW} onChange={(e) => setPkgW(e.target.value)} className="td-input tabular-nums" required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">H (cm)</label>
              <input type="number" step="any" min="0.1" value={pkgH} onChange={(e) => setPkgH(e.target.value)} className="td-input tabular-nums" required />
            </div>
          </div>

          <div className="rounded-xl bg-[var(--primary-soft)] px-3 py-2 text-xs text-[var(--primary-text)] tabular-nums">
            {locale === 'zh' ? '按箱头换算米制体积：' : 'Header-level CBM: '}
            <strong>{liveHeaderCBM} m³</strong>{' '}
            ({locale === 'zh' ? '即使装入多个 SKU 也不重复累加' : 'invariant regardless of SKU count inside'})
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '皮重 (kg)' : 'Tare (kg)'}
              </label>
              <input type="number" step="any" value={pkgTare} onChange={(e) => setPkgTare(e.target.value)} className="td-input tabular-nums" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '总净重 (kg)' : 'Net Wt (kg)'}
              </label>
              <input type="number" step="any" value={pkgNet} onChange={(e) => setPkgNet(e.target.value)} className="td-input tabular-nums" required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '总毛重 (kg)' : 'Gross Wt (kg)'}
              </label>
              <input type="number" step="any" value={pkgGross} onChange={(e) => setPkgGross(e.target.value)} className="td-input tabular-nums" required />
            </div>
          </div>

          {grossLtNetWarning && (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs font-medium text-[var(--danger-text)]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{t('wbGrossNetError')}</span>
            </div>
          )}

          {/* Mixed-Carton Multi-SKU Lines */}
          <div className="space-y-2 border-t border-[var(--separator)] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text)]">
                {locale === 'zh' ? '箱内 SKU 明细（添加多行即构成混箱）' : 'Carton SKU Lines (Multiple rows = Mixed Carton)'}
              </span>
              <button
                type="button"
                onClick={() => {
                  const first = detail?.allocations[0] ?? goods[0]
                  setPkgLines((prev) => [
                    ...prev,
                    {
                      allocation_id: detail?.allocations[0]?.id ?? '',
                      sku: first?.sku ?? '',
                      name_en: first?.name_en ?? '',
                      hs_code: first?.hs_code ?? '',
                      qty: '10',
                      unit: first?.unit ?? 'PCS',
                      net_weight_kg: '5.000',
                    },
                  ])
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2 text-xs font-medium text-[var(--text)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '添加混箱 SKU' : 'Add SKU Line'}</span>
              </button>
            </div>

            {pkgLines.map((ln, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center rounded-xl bg-[var(--block-2)] p-2.5">
                <div className="col-span-5">
                  <AppSelect
                    value={ln.sku}
                    onValueChange={(skuVal) => {
                      const alloc = detail?.allocations.find((a) => a.sku === skuVal)
                      const g = goods.find((x) => x.sku === skuVal)
                      setPkgLines((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                allocation_id: alloc?.id ?? row.allocation_id,
                                sku: skuVal,
                                name_en: alloc?.name_en ?? g?.name_en ?? skuVal,
                                hs_code: alloc?.hs_code ?? g?.hs_code ?? '',
                                unit: alloc?.unit ?? g?.unit ?? 'PCS',
                              }
                            : row,
                        ),
                      )
                    }}
                    options={(detail?.allocations.length
                      ? detail.allocations.map((a) => ({ value: a.sku, label: `${a.sku} (${a.allocated_qty})` }))
                      : goods.map((g) => ({ value: g.sku, label: g.sku }))
                    ).filter((v, i, arr) => arr.findIndex((x) => x.value === v.value) === i)}
                  />
                </div>
                <div className="col-span-3">
                  <input
                    type="number"
                    step="any"
                    value={ln.qty}
                    onChange={(e) =>
                      setPkgLines((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, qty: e.target.value } : row)),
                      )
                    }
                    placeholder="Qty"
                    className="td-input tabular-nums"
                  />
                </div>
                <div className="col-span-3">
                  <input
                    type="number"
                    step="any"
                    value={ln.net_weight_kg}
                    onChange={(e) =>
                      setPkgLines((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, net_weight_kg: e.target.value } : row,
                        ),
                      )
                    }
                    placeholder="N.W. kg"
                    className="td-input tabular-nums"
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setPkgLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '箱规备注' : 'Remarks'}
            </label>
            <input type="text" value={pkgRemarks} onChange={(e) => setPkgRemarks(e.target.value)} className="td-input" />
          </div>
        </form>
      </RightDrawer>

      {/* Issue / Revise Immutable Snapshot Drawer */}
      <RightDrawer
        open={issueDrawerOpen}
        onOpenChange={setIssueDrawerOpen}
        title={
          detail && detail.shipment.current_revision > 0
            ? t('wbReviseSnapshot')
            : t('wbIssueSnapshot')
        }
        description={
          locale === 'zh'
            ? '发放后将冻结全套四单数据源（抬头、明细、箱规与大写金额），后续主数据变更不污染此版本'
            : 'Freezes all four documents into an immutable snapshot immune to later master data changes'
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setIssueDrawerOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="issue-form"
              disabled={!detail?.validation.valid}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
            >
              {locale === 'zh' ? '发放不可变快照' : 'Issue Immutable Snapshot'}
            </button>
          </>
        }
      >
        <form id="issue-form" onSubmit={handleIssue} className="space-y-4">
          {detail && !detail.validation.valid && (
            <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              {locale === 'zh'
                ? `当前存在 ${detail.validation.error_count} 项阻断错误，请先在「跨单校验」中修正后再发放。`
                : `${detail.validation.error_count} blocking validation errors must be resolved first.`}
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '签发章 / 签字抬头（复制批次时绝不继承）' : 'Authorized Signature Label'}
            </label>
            <input
              type="text"
              value={issueSig}
              onChange={(e) => setIssueSig(e.target.value)}
              className="td-input"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '发放 / 修订说明' : 'Issuance / Revision Reason'}
            </label>
            <textarea
              rows={3}
              value={issueReason}
              onChange={(e) => setIssueReason(e.target.value)}
              placeholder={locale === 'zh' ? '例如：首版报关及货代放行单证 / 客户要求更新船名航次' : 'e.g. Initial export set for vessel cutoff'}
              className="td-textarea"
            />
          </div>
        </form>
      </RightDrawer>

      {/* Revision Diff Drawer */}
      <RightDrawer
        open={diffDrawerOpen}
        onOpenChange={setDiffDrawerOpen}
        title={t('wbDiffVersions')}
        description={diffData ? `${diffData.from_label} → ${diffData.to_label}` : ''}
      >
        {!diffData || !diffData.changed ? (
          <div className="rounded-xl bg-[var(--primary-soft)] p-4 text-xs text-[var(--primary-text)]">
            {locale === 'zh' ? '两个版本之间没有字段差异。' : 'No differences detected between these revisions.'}
          </div>
        ) : (
          <div className="space-y-2.5">
            {diffData.changes.map((c, idx) => (
              <div key={idx} className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-[var(--text)]">{c.field}</span>
                  <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] uppercase text-[var(--text-3)]">
                    {c.section}
                  </span>
                </div>
                <div className="text-[var(--danger-text)] line-through">- {c.before || '(empty)'}</div>
                <div className="font-medium text-[var(--primary-text)]">+ {c.after || '(empty)'}</div>
              </div>
            ))}
          </div>
        )}
      </RightDrawer>

      {/* Create Forwarder Share Grant Drawer */}
      <RightDrawer
        open={shareCreateOpen}
        onOpenChange={setShareCreateOpen}
        title={t('wbShareForwarder')}
        description={t('shareInternalExcluded')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setShareCreateOpen(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="share-create-form"
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              {locale === 'zh' ? '生成限时只读单证包' : 'Generate Share Link'}
            </button>
          </>
        }
      >
        <form id="share-create-form" onSubmit={handleCreateShare} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '分享标签 / 接收货代' : 'Share Label / Forwarder'}
            </label>
            <input
              type="text"
              value={shareLabel}
              onChange={(e) => setShareLabel(e.target.value)}
              className="td-input"
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '授权可见单证范围' : 'Authorized Document Scope'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['CI', 'PL', 'SI', 'PD'] as DocType[]).map((dt) => {
                const checked = shareDocs.includes(dt)
                return (
                  <label
                    key={dt}
                    className="flex cursor-pointer items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text)]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        if (e.target.checked) setShareDocs((p) => [...p, dt])
                        else if (shareDocs.length > 1) setShareDocs((p) => p.filter((x) => x !== dt))
                      }}
                      className="h-4 w-4 accent-[var(--brand)]"
                    />
                    <span>{t(`doc_${dt}`)}</span>
                  </label>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '有效时长' : 'Expiry Duration'}
              </label>
              <AppSelect
                value={shareHours}
                onValueChange={setShareHours}
                options={[
                  { value: '24', label: locale === 'zh' ? '24 小时' : '24 Hours' },
                  { value: '72', label: locale === 'zh' ? '3 天' : '3 Days' },
                  { value: '168', label: locale === 'zh' ? '7 天（默认）' : '7 Days (Default)' },
                  { value: '720', label: locale === 'zh' ? '30 天' : '30 Days' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '默认语言' : 'Default Language'}
              </label>
              <AppSelect
                value={shareLang}
                onValueChange={(v) => setShareLang(v as 'en' | 'zh')}
                options={[
                  { value: 'en', label: 'English' },
                  { value: 'zh', label: '简体中文' },
                ]}
              />
            </div>
          </div>
        </form>
      </RightDrawer>

      {/* Dual-Tab Share Modal (Link/QR + Embed Code) */}
      <ShareModal
        open={shareModalOpen}
        onOpenChange={setShareModalOpen}
        grant={activeShareGrant}
      />
    </div>
  )
}
