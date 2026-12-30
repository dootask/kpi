import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  Archive,
  Award,
  Box,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Undo2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CountBadge, StatusPill, useStatusMeta } from '@/components/StatusBadge'
import { samplesApi } from '@/lib/api'
import { confirmAction, createHostTaskSafe, showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import type {
  AuthMe,
  GoldenSample,
  SampleDisposition,
  SampleInventoryCount,
  SampleLoan,
  SampleLocation,
  SampleMetrics,
  SampleRequestSummary,
  SampleShipment,
  SampleUnit,
} from '@/lib/types'
import type { CustodyDrawerMode } from '@/components/CustodyOpsDrawer'

const CreateRequestDrawer = lazy(
  () => import('@/components/CreateRequestDrawer'),
)
const RequestDrawer = lazy(() => import('@/components/RequestDrawer'))
const ShipmentDrawer = lazy(() => import('@/components/ShipmentDrawer'))
const CustodyOpsDrawer = lazy(() => import('@/components/CustodyOpsDrawer'))

type TabKey = 'requests' | 'units' | 'shipments' | 'custody' | 'room'

export function SamplesWorkbench() {
  const t = useT()
  const meta = useStatusMeta()
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const [tab, setTab] = useState<TabKey>('requests')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState('')

  const [me, setMe] = useState<AuthMe | null>(null)
  const [metrics, setMetrics] = useState<SampleMetrics | null>(null)
  const [locations, setLocations] = useState<SampleLocation[]>([])
  const [requests, setRequests] = useState<SampleRequestSummary[]>([])
  const [units, setUnits] = useState<SampleUnit[]>([])
  const [shipments, setShipments] = useState<SampleShipment[]>([])
  const [goldenSamples, setGoldenSamples] = useState<GoldenSample[]>([])
  const [loans, setLoans] = useState<SampleLoan[]>([])
  const [dispositions, setDispositions] = useState<SampleDisposition[]>([])
  const [counts, setCounts] = useState<SampleInventoryCount[]>([])

  // Filters
  const [searchQ, setSearchQ] = useState('')
  const [reqStatusFilter, setReqStatusFilter] = useState('all')
  const [unitStatusFilter, setUnitStatusFilter] = useState('all')
  const [scanCodeInput, setScanCodeInput] = useState('')
  const [scannedUnit, setScannedUnit] = useState<SampleUnit | null>(null)

  // Independent drawer states
  const [createReqOpen, setCreateReqOpen] = useState(false)
  const [detailReqId, setDetailReqId] = useState<string | null>(null)
  const [detailSpecId, setDetailSpecId] = useState<string | null>(null)
  const [detailReqOpen, setDetailReqOpen] = useState(false)

  // Deep-link focus highlight states (from federated unified search open.query)
  const deepLinkConsumed = useRef(false)
  const [focusedShipmentId, setFocusedShipmentId] = useState<string | null>(null)
  const [focusedGoldenId, setFocusedGoldenId] = useState<string | null>(null)
  const [focusedLoanId, setFocusedLoanId] = useState<string | null>(null)

  const [shipOpen, setShipOpen] = useState(false)
  const [shipPreUnitId, setShipPreUnitId] = useState<string | null>(null)

  const [custodyOpen, setCustodyOpen] = useState(false)
  const [custodyMode, setCustodyMode] = useState<CustodyDrawerMode>('loan')
  const [custodyUnit, setCustodyUnit] = useState<SampleUnit | null>(null)

  // Inline dispatch/tracking quick state on shipment row
  const [dispatchShpId, setDispatchShpId] = useState<string | null>(null)
  const [dispatchCarrier, setDispatchCarrier] = useState('顺丰演示速运')
  const [dispatchTrackNo, setDispatchTrackNo] = useState('')

  // Bare `/` shortcut focuses search input (NEVER hijacks Cmd/Ctrl+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      e.preventDefault()
      searchInputRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true)
    setLoadError('')
    try {
      const [
        meRes,
        metRes,
        locRes,
        reqRes,
        unitRes,
        shpRes,
        gsRes,
        lnRes,
        dpRes,
        cntRes,
      ] = await Promise.all([
        samplesApi.getMe(),
        samplesApi.getMetrics(),
        samplesApi.listLocations(),
        samplesApi.listRequests(),
        samplesApi.listUnits(),
        samplesApi.listShipments(),
        samplesApi.listGoldenSamples(),
        samplesApi.listLoans(),
        samplesApi.listDispositions(),
        samplesApi.listCounts(),
      ])
      setMe(meRes)
      setMetrics(metRes)
      setLocations(locRes.items ?? [])
      setRequests(reqRes.items ?? [])
      setUnits(unitRes.items ?? [])
      setShipments(shpRes.items ?? [])
      setGoldenSamples(gsRes.items ?? [])
      setLoans(lnRes.items ?? [])
      setDispositions(dpRes.items ?? [])
      setCounts(cntRes.items ?? [])
      setHasLoaded(true)
    } catch (err) {
      setLoadError((err as Error).message)
    } finally {
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadAll(false)
  }, [loadAll])

  // Consume deep-link query params (open.query from workspace global search)
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumed.current || typeof window === 'undefined') {
      return
    }
    const sp = new URLSearchParams(window.location.search)
    const tabParam = sp.get('tab')?.trim() || ''
    const reqId = sp.get('request_id')?.trim() || ''
    const specId = sp.get('spec_id')?.trim() || ''
    const unitId = sp.get('unit_id')?.trim() || ''
    const unitCode = sp.get('unit_code')?.trim() || ''
    const shipmentId = sp.get('shipment_id')?.trim() || ''
    const shipmentCode = sp.get('shipment_code')?.trim() || ''
    const goldenId = sp.get('golden_id')?.trim() || ''
    const loanId = sp.get('loan_id')?.trim() || ''
    const loanCode = sp.get('loan_code')?.trim() || ''

    if (
      !tabParam &&
      !reqId &&
      !specId &&
      !unitId &&
      !unitCode &&
      !shipmentId &&
      !shipmentCode &&
      !goldenId &&
      !loanId &&
      !loanCode
    ) {
      return
    }

    deepLinkConsumed.current = true
    const cleanKeys = [
      'tab',
      'request_id',
      'spec_id',
      'unit_id',
      'unit_code',
      'shipment_id',
      'shipment_code',
      'golden_id',
      'loan_id',
      'loan_code',
    ]
    for (const k of cleanKeys) sp.delete(k)
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    const validTabs: TabKey[] = ['requests', 'units', 'shipments', 'custody', 'room']
    const isValidTab = (v: string): v is TabKey =>
      (validTabs as string[]).includes(v)

    if (tabParam === 'units' || (!tabParam && (unitId || unitCode) && !goldenId && !loanId)) {
      setTab('units')
      const matched = units.find(
        (u) =>
          (unitId && u.id === unitId) ||
          (unitCode && u.unit_code.toUpperCase() === unitCode.toUpperCase()),
      )
      if (matched) {
        setScanCodeInput(matched.unit_code)
        setScannedUnit(matched)
      } else if (unitCode) {
        setScanCodeInput(unitCode)
      }
      return
    }

    if (tabParam === 'shipments' || (!tabParam && (shipmentId || shipmentCode))) {
      setTab('shipments')
      const matched = shipments.find(
        (s) =>
          (shipmentId && s.id === shipmentId) ||
          (shipmentCode && s.code.toUpperCase() === shipmentCode.toUpperCase()),
      )
      if (matched) {
        setFocusedShipmentId(matched.id)
      }
      return
    }

    if (tabParam === 'custody' || (!tabParam && (goldenId || loanId || loanCode))) {
      setTab('custody')
      if (goldenId || unitCode) {
        const matchedGs = goldenSamples.find(
          (g) =>
            (goldenId && g.id === goldenId) ||
            (unitCode && g.unit_code.toUpperCase() === unitCode.toUpperCase()),
        )
        if (matchedGs) setFocusedGoldenId(matchedGs.id)
      }
      if (loanId || loanCode) {
        const matchedLn = loans.find(
          (l) =>
            (loanId && l.id === loanId) ||
            (loanCode && l.code.toUpperCase() === loanCode.toUpperCase()),
        )
        if (matchedLn) setFocusedLoanId(matchedLn.id)
      }
      return
    }

    if (isValidTab(tabParam)) {
      setTab(tabParam)
    }
    if (reqId) {
      setTab('requests')
      setDetailReqId(reqId)
      setDetailSpecId(specId || null)
      setDetailReqOpen(true)
    }
  }, [hasLoaded, units, shipments, goldenSamples, loans])

  useEffect(() => {
    if (!focusedShipmentId && !focusedGoldenId && !focusedLoanId) return
    const targetDomId = focusedShipmentId
      ? `shipment-${focusedShipmentId}`
      : focusedGoldenId
        ? `golden-${focusedGoldenId}`
        : `loan-${focusedLoanId}`
    const timer = window.setTimeout(() => {
      document
        .getElementById(targetDomId)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 60)
    return () => window.clearTimeout(timer)
  }, [tab, focusedShipmentId, focusedGoldenId, focusedLoanId])

  const availableUnits = units.filter((u) => u.custody_status === 'available')
  const pendingGovCount =
    (metrics?.version_pipeline.pending_dispositions ?? 0) +
    (metrics?.version_pipeline.pending_unseals ?? 0)

  // Filtered lists
  const qLow = searchQ.trim().toLowerCase()
  const filteredRequests = requests.filter((r) => {
    if (reqStatusFilter !== 'all' && r.status !== reqStatusFilter) return false
    if (!qLow) return true
    return (
      r.code.toLowerCase().includes(qLow) ||
      r.title.toLowerCase().includes(qLow) ||
      r.customer_name.toLowerCase().includes(qLow) ||
      r.product_ref.toLowerCase().includes(qLow)
    )
  })

  const filteredUnits = units.filter((u) => {
    if (unitStatusFilter !== 'all' && u.custody_status !== unitStatusFilter)
      return false
    if (!qLow) return true
    return (
      u.unit_code.toLowerCase().includes(qLow) ||
      u.request_code.toLowerCase().includes(qLow) ||
      u.request_title.toLowerCase().includes(qLow) ||
      u.customer_name.toLowerCase().includes(qLow) ||
      u.location_code.toLowerCase().includes(qLow)
    )
  })

  const filteredShipments = shipments.filter((s) => {
    if (!qLow) return true
    return (
      s.code.toLowerCase().includes(qLow) ||
      s.customer_name.toLowerCase().includes(qLow) ||
      s.tracking_no.toLowerCase().includes(qLow) ||
      s.request_code.toLowerCase().includes(qLow)
    )
  })

  function handleScanLookup(e: React.FormEvent) {
    e.preventDefault()
    const target = scanCodeInput.trim().toUpperCase()
    if (!target) {
      setScannedUnit(null)
      return
    }
    const found = units.find((u) => u.unit_code.toUpperCase() === target)
    if (!found) {
      setScannedUnit(null)
      void showToast('warning', t(`未找到实物码 ${target}`, `Unit code ${target} not found`))
      return
    }
    setScannedUnit(found)
  }

  async function handleDispatchShipment(shId: string) {
    if (!dispatchCarrier.trim() || !dispatchTrackNo.trim()) {
      void showToast('warning', t('请填写承运商和运单号', 'Carrier and tracking number required'))
      return
    }
    try {
      await samplesApi.dispatchShipment(shId, dispatchCarrier.trim(), dispatchTrackNo.trim())
      setDispatchShpId(null)
      setDispatchTrackNo('')
      void showToast('success', t('已登记发运，实物转为在途', 'Shipment dispatched'))
      await loadAll(true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleMarkDelivered(sh: SampleShipment) {
    try {
      await samplesApi.recordTracking(sh.id, {
        status: 'delivered',
        location: sh.customer_name,
        note: t('承运人节点显示妥投（不自动客户实收或技术确认）', 'Carrier delivered (does not auto-confirm)'),
      })
      void showToast(
        'info',
        t('已记录物流妥投节点；需另行确认客户实物签收与技术结论', 'Carrier delivered recorded; physical receipt & tech confirmation remain separate'),
      )
      await loadAll(true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handlePhysicalReceipt(sh: SampleShipment) {
    const ok = await confirmAction({
      title: t('确认客户实物签收', 'Confirm Customer Physical Receipt'),
      content: t(
        `确认寄样单 ${sh.code} 实物已由 ${sh.customer_name} 实收？此操作仅将实物状态转为“客户处”，不会自动生成技术确认结论。`,
        `Mark ${sh.code} physically received by ${sh.customer_name}? Does not auto-create technical confirmation.`,
      ),
    })
    if (!ok) return
    try {
      await samplesApi.confirmPhysicalReceipt(sh.id, t('客户拆包清点实收', 'Customer unpacked & received'))
      void showToast('success', t('已确认客户实物签收，实物转为客户处', 'Physical receipt confirmed'))
      await loadAll(true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleRequestUnseal(gs: GoldenSample) {
    const ok = await confirmAction({
      title: t('申请解封金样', 'Request Golden Sample Unseal'),
      content: t(
        `为金样 ${gs.seal_no} (${gs.unit_code}) 发起解封申请？提交后须由另一位独立审批人批准方可解封。`,
        `Request unseal for ${gs.seal_no} (${gs.unit_code})? Requires independent dual approval.`,
      ),
      okType: 'warning',
    })
    if (!ok) return
    try {
      await samplesApi.requestGoldenUnseal(
        gs.id,
        t('大货首件对色与工艺复核借用', 'First-article production color check'),
        'available',
      )
      void showToast('success', t('解封申请已提交，等待独立审批人复核', 'Unseal request submitted'))
      await loadAll(true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleReviewUnseal(gs: GoldenSample, decision: 'approve' | 'reject') {
    const ok = await confirmAction({
      title:
        decision === 'approve'
          ? t('独立批准解封金样', 'Approve Golden Unseal')
          : t('驳回解封申请', 'Reject Golden Unseal'),
      content: t(
        `审批金样 ${gs.seal_no} (${gs.unit_code}) 解封申请（申请人：${gs.unseal_requested_by_name}）。严禁自提自审。`,
        `Review unseal request for ${gs.seal_no} (requester: ${gs.unseal_requested_by_name}). Self-approval is blocked.`,
      ),
      okType: decision === 'approve' ? 'warning' : 'danger',
    })
    if (!ok) return
    try {
      await samplesApi.reviewGoldenUnseal(
        gs.id,
        decision,
        decision === 'approve'
          ? t('独立审批通过解封', 'Approved by independent reviewer')
          : t('保持封存，驳回解封', 'Rejected; keep sealed'),
      )
      void showToast('success', t('金样解封审批已生效', 'Unseal review completed'))
      await loadAll(true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleReturnLoanUnit(
    loan: SampleLoan,
    unitId: string,
    unitCode: string,
    condition: 'good' | 'damaged',
  ) {
    const ok = await confirmAction({
      title:
        condition === 'good'
          ? t(`完好归还 ${unitCode}`, `Return Good: ${unitCode}`)
          : t(`破损归还入隔离 ${unitCode}`, `Return Damaged to Quarantine: ${unitCode}`),
      content:
        condition === 'good'
          ? t(`确认 ${unitCode} 归还检验完好并恢复为在库可用？`, `Return ${unitCode} to available?`)
          : t(
              `确认 ${unitCode} 破损并转入隔离待处置（quarantine）？隔离后不可再借出，须经独立处置审批。`,
              `Move damaged ${unitCode} into quarantine? Unborrowable until disposition approval.`,
            ),
      okType: condition === 'damaged' ? 'danger' : 'primary',
    })
    if (!ok) return
    try {
      await samplesApi.returnLoanUnits(loan.id, [
        {
          unit_id: unitId,
          condition_after: condition,
          notes:
            condition === 'good'
              ? t('外观尺寸检验完好', 'Inspected good')
              : t('归还发现破损转隔离架', 'Damaged on return -> quarantine'),
        },
      ])
      void showToast(
        'success',
        condition === 'good'
          ? t(`${unitCode} 已完好归还入库`, `${unitCode} returned to stock`)
          : t(`${unitCode} 已转入隔离待处置`, `${unitCode} moved to quarantine`),
      )
      await loadAll(true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleReviewDisposition(
    d: SampleDisposition,
    decision: 'approve' | 'reject',
  ) {
    const ok = await confirmAction({
      title:
        decision === 'approve'
          ? t(`批准处置 · ${d.unit_code}`, `Approve Disposition · ${d.unit_code}`)
          : t(`驳回处置 · ${d.unit_code}`, `Reject Disposition · ${d.unit_code}`),
      content: t(
        `处置类型：${d.type}，申请人：${d.requested_by_name}，原因：${d.reason}`,
        `Type: ${d.type}, Requester: ${d.requested_by_name}, Reason: ${d.reason}`,
      ),
      okType: decision === 'approve' ? 'danger' : 'primary',
    })
    if (!ok) return
    try {
      await samplesApi.reviewDisposition(
        d.id,
        decision,
        decision === 'approve'
          ? t('独立审批确认处置生效', 'Approved independently')
          : t('驳回处置申请', 'Rejected'),
      )
      void showToast('success', t('实物处置审批已完成，守恒桶已实时更新', 'Disposition review applied'))
      await loadAll(true)
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleExport(kind: 'sample_units' | 'golden_manifest') {
    try {
      const res = await samplesApi.createExport(kind)
      const blob = new Blob([res.csv_content], {
        type: 'text/csv;charset=utf-8;',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download =
        kind === 'golden_manifest'
          ? 'golden-samples-manifest.csv'
          : 'sample-units-ledger.csv'
      a.click()
      URL.revokeObjectURL(url)
      void showToast(
        'success',
        t(`已导出 ${res.row_count} 行 UTF-8 BOM CSV`, `Exported ${res.row_count} CSV rows`),
      )
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  async function handleCreateFollowupTask(req: SampleRequestSummary) {
    const ok = await createHostTaskSafe({
      title: t(`[打样跟进] ${req.code} ${req.title}`, `[Sample Follow-up] ${req.code} ${req.title}`),
      lines: [
        `${t('客户', 'Customer')}: ${req.customer_name}`,
        `${t('当前版次', 'Latest Spec')}: Rev ${req.latest_rev_label || 'A'} (${req.latest_color || '—'})`,
        `${t('目标交期', 'Target Date')}: ${req.target_on}`,
      ],
      owners: req.owner_id > 0 ? [req.owner_id] : undefined,
    })
    if (!ok) {
      void showToast('info', t('当前不在工作台宿主内，请在工作台环境中创建跟进任务', 'Available inside workspace host'))
    }
  }

  const navItems: Array<{ key: TabKey; label: string; badge?: number }> = [
    { key: 'requests', label: t('打样需求', 'Requests') },
    { key: 'units', label: t('版次与实物', 'Units') },
    { key: 'shipments', label: t('寄样确认', 'Shipments') },
    {
      key: 'custody',
      label: t('封样与借还', 'Custody'),
      badge: pendingGovCount > 0 ? pendingGovCount : undefined,
    },
    { key: 'room', label: t('样品间看板', 'Room') },
  ]

  const cc = metrics?.custody_conservation
  const vp = metrics?.version_pipeline

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Transparent Topbar aligned with host capsule */}
      <header className="sp-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white">
            <Package className="h-4 w-4" />
          </span>
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t('样品管理', 'Samples')}
          </h1>

          {/* Desktop concentric segmented Tabs */}
          <nav
            aria-label={t('主导航', 'Primary navigation')}
            className="ml-2 hidden shrink-0 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {navItems.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <span className="leading-none">{item.label}</span>
                  {item.badge ? (
                    <CountBadge count={item.badge} tone="warning" />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right inline actions matched to --capsule-height (30px) */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll(false)}
            aria-label={t('刷新', 'Refresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] sp-hover-block hover:text-[var(--text)] transition-colors"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
          </button>
          <button
            type="button"
            onClick={() => {
              if (tab === 'shipments') {
                setShipPreUnitId(null)
                setShipOpen(true)
              } else if (tab === 'custody') {
                setCustodyMode('loan')
                setCustodyUnit(null)
                setCustodyOpen(true)
              } else if (tab === 'room') {
                setCustodyMode('count')
                setCustodyUnit(null)
                setCustodyOpen(true)
              } else {
                setCreateReqOpen(true)
              }
            }}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white whitespace-nowrap select-none sp-hover-primary transition-colors"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none">
              {tab === 'shipments'
                ? t('寄样', 'Ship')
                : tab === 'custody'
                  ? t('借样', 'Loan')
                  : tab === 'room'
                    ? t('盘点', 'Count')
                    : t('新建需求', 'New')}
            </span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs Strip */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="sp-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {navItems.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge ? (
                  <CountBadge count={item.badge} tone="warning" />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Fluid Scrollable Workbench */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {loadError && !hasLoaded ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
            <p className="text-sm font-medium text-[var(--danger-text)]">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => void loadAll(false)}
              className="mt-3 h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
            >
              {t('重新加载', 'Retry')}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Top KPI Cards — Separated Version Pipeline vs Physical Custody */}
            <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <div className="sp-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('打样需求 / 已确认', 'Requests / Confirmed')}</span>
                  <Box className="h-4 w-4 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-xl font-semibold text-[var(--text)]">
                    {vp?.total_requests ?? 0}
                  </span>
                  <span className="text-xs text-[var(--primary-text)]">
                    / {vp?.confirmed_requests ?? 0} {t('确认', 'confirmed')}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {t('冻结技术版', 'Frozen specs')}: {vp?.frozen_specs ?? 0}
                </div>
              </div>

              <div className="sp-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('样品间在库（可用 / 封样）', 'In-Room (Avail / Sealed)')}</span>
                  <Award className="h-4 w-4 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-xl font-semibold text-[var(--text)]">
                    {cc?.in_room_total ?? 0}
                  </span>
                  <span className="text-xs text-[var(--text-2)]">
                    ({cc?.buckets.available ?? 0} / {cc?.buckets.sealed ?? 0})
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {t('预留', 'Res')}: {cc?.buckets.reserved ?? 0} ·{' '}
                  <span className={(cc?.buckets.quarantine ?? 0) > 0 ? 'text-[var(--danger-text)]' : ''}>
                    {t('隔离', 'Quar')}: {cc?.buckets.quarantine ?? 0}
                  </span>
                </div>
              </div>

              <div className="sp-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('在外流转（在借 / 在途 / 客户）', 'Active External')}</span>
                  <Truck className="h-4 w-4 text-[var(--info-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-xl font-semibold text-[var(--text)]">
                    {cc?.external_active_total ?? 0}
                  </span>
                  <span className="text-xs text-[var(--text-2)]">
                    ({cc?.buckets.on_loan ?? 0} / {cc?.buckets.in_transit ?? 0} /{' '}
                    {cc?.buckets.at_customer ?? 0})
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {t('活动寄样', 'Shipments')}: {vp?.active_shipments ?? 0} ·{' '}
                  {t('在借单', 'Loans')}: {vp?.active_loans ?? 0}
                </div>
              </div>

              <div className="sp-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('实物守恒与待审批', 'Conservation & Pending')}</span>
                  <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 flex items-center gap-2 tabular-nums">
                  <span className="text-xl font-semibold text-[var(--text)]">
                    {cc?.unit_total ?? 0}
                  </span>
                  <StatusPill
                    label={
                      cc?.conservation_balanced
                        ? t('账实守恒', 'Balanced')
                        : t('需核查', 'Check')
                    }
                    tone={cc?.conservation_balanced ? 'primary' : 'danger'}
                  />
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {t('终态', 'Terminal')}: {cc?.terminal_total ?? 0} ·{' '}
                  {t('待审批', 'Pending')}: {pendingGovCount}
                </div>
              </div>
            </section>

            {/* TAB 1: 打样需求 */}
            {tab === 'requests' ? (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px] flex-1 md:max-w-xs">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      ref={searchInputRef}
                      className="sp-input with-icon"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder={t('搜索编号、产品或客户（按 / 聚焦）', 'Search code, product, customer (/)')}
                    />
                  </div>
                  <AppSelect
                    variant="pill"
                    value={reqStatusFilter}
                    onValueChange={setReqStatusFilter}
                    options={[
                      { value: 'all', label: t('全部状态', 'All Status') },
                      { value: 'draft', label: t('草稿', 'Draft') },
                      { value: 'clarifying', label: t('澄清改版', 'Clarifying') },
                      { value: 'sampling', label: t('制样中', 'Sampling') },
                      { value: 'customer_review', label: t('待客户确认', 'Customer Review') },
                      { value: 'confirmed', label: t('已确认', 'Confirmed') },
                    ]}
                  />
                  {searchQ || reqStatusFilter !== 'all' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQ('')
                        setReqStatusFilter('all')
                      }}
                      className="h-8 rounded-full px-3 text-xs text-[var(--text-2)] sp-hover-fill"
                    >
                      {t('重置', 'Reset')}
                    </button>
                  ) : null}
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">{t('需求编号 / 产品', 'Request / Product')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('客户', 'Customer')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('最新版次', 'Latest Spec')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('状态', 'Status')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap tabular-nums">{t('实物数 / 目标', 'Units / Target')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('负责人 / 交期', 'Owner / Target')}</th>
                          <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">{t('操作', 'Actions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredRequests.map((r) => (
                          <tr
                            key={r.id}
                            onClick={() => {
                              setDetailReqId(r.id)
                              setDetailSpecId(null)
                              setDetailReqOpen(true)
                            }}
                            className="cursor-pointer sp-hover-block transition-colors"
                          >
                            <td className="py-3 pr-3 pl-4">
                              <div className="font-semibold text-[var(--text)]">
                                {r.code} · {r.title}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                {r.product_ref} · {r.purpose}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-[var(--text-2)] whitespace-nowrap">
                              {r.customer_name}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-[var(--text)]">
                                  Rev {r.latest_rev_label || 'A'}
                                </span>
                                {r.latest_rev_status ? (
                                  <StatusPill {...meta.specStatus(r.latest_rev_status)} />
                                ) : null}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                                {r.latest_color} {r.latest_dimensions}
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <StatusPill {...meta.requestStatus(r.status)} />
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap tabular-nums text-[var(--text)]">
                              {r.unit_count} / {r.target_qty}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                              <div>{r.owner_name}</div>
                              <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                                {r.target_on}
                              </div>
                            </td>
                            <td
                              className="py-3 pr-4 pl-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailReqId(r.id)
                                    setDetailReqOpen(true)
                                  }}
                                  className="h-7 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] sp-hover-fill"
                                >
                                  {t('版次与制样', 'Specs & Builds')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCreateFollowupTask(r)}
                                  className="h-7 rounded-lg bg-[var(--fill)] px-2 text-[11px] text-[var(--text-2)] sp-hover-fill"
                                >
                                  {t('转任务', 'Task')}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {filteredRequests.map((r) => (
                    <div
                      key={r.id}
                      onClick={() => {
                        setDetailReqId(r.id)
                        setDetailReqOpen(true)
                      }}
                      className="rounded-2xl bg-[var(--block)] p-3.5 active:opacity-90"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-[var(--text)]">
                            {r.code} · {r.title}
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--text-2)]">
                            {r.customer_name}
                          </div>
                        </div>
                        <StatusPill {...meta.requestStatus(r.status)} />
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                        <span>Rev {r.latest_rev_label || 'A'} ({r.latest_color || '—'})</span>
                        <span className="tabular-nums">
                          {t('实物', 'Units')}: {r.unit_count}/{r.target_qty}
                        </span>
                        <span className="tabular-nums">{r.target_on}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* TAB 2: 版次与实物（含实物码扫码/手输查询） */}
            {tab === 'units' ? (
              <section className="space-y-3">
                {/* Quick Scan / Lookup Unit Code Bar */}
                <form
                  onSubmit={handleScanLookup}
                  className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--block)] p-3"
                >
                  <div className="relative min-w-[200px] flex-1">
                    <QrCode className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      className="sp-input with-icon font-mono"
                      value={scanCodeInput}
                      onChange={(e) => setScanCodeInput(e.target.value)}
                      placeholder={t('扫码或手输实物码快速定位（如 SP021-B-01 / SP024-A-01）', 'Scan or enter unit code (e.g. SP021-B-01)')}
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-10 md:h-8 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white sp-hover-primary"
                  >
                    {t('定位实物', 'Lookup')}
                  </button>
                  <AppSelect
                    variant="pill"
                    value={unitStatusFilter}
                    onValueChange={setUnitStatusFilter}
                    options={[
                      { value: 'all', label: t('全部保管状态', 'All Custody') },
                      { value: 'available', label: t('在库可用', 'Available') },
                      { value: 'reserved', label: t('在库预留', 'Reserved') },
                      { value: 'sealed', label: t('已封金样', 'Sealed Golden') },
                      { value: 'quarantine', label: t('隔离待处置', 'Quarantine') },
                      { value: 'on_loan', label: t('内部在借', 'On Loan') },
                      { value: 'in_transit', label: t('寄样在途', 'In Transit') },
                      { value: 'at_customer', label: t('客户处', 'At Customer') },
                      { value: 'customer_retained', label: t('客户留样', 'Retained') },
                      { value: 'scrapped', label: t('已报废', 'Scrapped') },
                    ]}
                  />
                </form>

                {scannedUnit ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--primary-soft)] p-3.5 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-[var(--primary-text)]">
                          {scannedUnit.unit_code}
                        </span>
                        <StatusPill {...meta.custodyStatus(scannedUnit.custody_status)} />
                      </div>
                      <div className="text-[var(--text-2)]">
                        {scannedUnit.request_code} · {scannedUnit.request_title} · Rev {scannedUnit.rev_label} ({scannedUnit.color}) · {scannedUnit.location_code}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {scannedUnit.custody_status === 'available' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setShipPreUnitId(scannedUnit.id)
                              setShipOpen(true)
                            }}
                            className="h-8 rounded-lg bg-[var(--brand)] px-3 font-medium text-white"
                          >
                            {t('寄样', 'Ship')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCustodyMode('loan')
                              setCustodyUnit(scannedUnit)
                              setCustodyOpen(true)
                            }}
                            className="h-8 rounded-lg bg-[var(--block)] px-3 font-medium text-[var(--text)]"
                          >
                            {t('借样', 'Borrow')}
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setDetailReqId(scannedUnit.request_id)
                          setDetailSpecId(scannedUnit.spec_version_id)
                          setDetailReqOpen(true)
                        }}
                        className="h-8 rounded-lg bg-[var(--block)] px-3 font-medium text-[var(--text)]"
                      >
                        {t('查看需求', 'Request')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setScannedUnit(null)}
                        className="h-8 rounded-lg px-2 text-[var(--text-2)]"
                      >
                        {t('收起', 'Dismiss')}
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Units Table (Desktop) */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">{t('唯一实物码', 'Unit Code')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('需求与版次', 'Request & Rev')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('保管状态', 'Custody')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('柜位', 'Location')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('当前持有人 / 去向', 'Holder')}</th>
                          <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">{t('操作', 'Actions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredUnits.map((u) => (
                          <tr key={u.id} className="sp-hover-block transition-colors">
                            <td className="py-3 pr-3 pl-4 whitespace-nowrap">
                              <span className="font-mono font-semibold text-[var(--text)]">
                                {u.unit_code}
                              </span>
                            </td>
                            <td className="px-3 py-3">
                              <div className="font-medium text-[var(--text)]">
                                {u.request_code} · {u.request_title} (Rev {u.rev_label})
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {u.customer_name} · {u.color} · {u.dimensions}
                              </div>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <StatusPill {...meta.custodyStatus(u.custody_status)} />
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                              {u.location_code}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                              {u.current_holder_name || '—'}
                            </td>
                            <td className="py-3 pr-4 pl-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {u.custody_status === 'available' ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setShipPreUnitId(u.id)
                                        setShipOpen(true)
                                      }}
                                      className="h-7 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] sp-hover-fill"
                                    >
                                      {t('寄样', 'Ship')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCustodyMode('loan')
                                        setCustodyUnit(u)
                                        setCustodyOpen(true)
                                      }}
                                      className="h-7 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)] sp-hover-fill"
                                    >
                                      {t('借样', 'Loan')}
                                    </button>
                                  </>
                                ) : null}
                                {u.custody_status === 'quarantine' ||
                                u.custody_status === 'at_customer' ||
                                u.custody_status === 'lost' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCustodyMode('disposition')
                                      setCustodyUnit(u)
                                      setCustodyOpen(true)
                                    }}
                                    className="h-7 rounded-lg bg-[var(--warning-soft)] px-2.5 text-[11px] font-medium text-[var(--warning-text)]"
                                  >
                                    {t('申请处置', 'Dispose')}
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailReqId(u.request_id)
                                    setDetailReqOpen(true)
                                  }}
                                  className="h-7 rounded-lg bg-[var(--fill)] px-2 text-[11px] text-[var(--text-2)] sp-hover-fill"
                                >
                                  {t('需求', 'Req')}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {filteredUnits.map((u) => (
                    <div key={u.id} className="rounded-2xl bg-[var(--block)] p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-[var(--text)]">
                          {u.unit_code}
                        </span>
                        <StatusPill {...meta.custodyStatus(u.custody_status)} />
                      </div>
                      <div className="text-xs text-[var(--text-2)]">
                        {u.request_code} · {u.request_title} (Rev {u.rev_label})
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-3)]">
                        <span>{u.location_code} · {u.current_holder_name || '—'}</span>
                        {u.custody_status === 'available' ? (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setShipPreUnitId(u.id)
                                setShipOpen(true)
                              }}
                              className="h-7 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
                            >
                              {t('寄样', 'Ship')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCustodyMode('loan')
                                setCustodyUnit(u)
                                setCustodyOpen(true)
                              }}
                              className="h-7 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
                            >
                              {t('借样', 'Loan')}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* TAB 3: 寄样确认 */}
            {tab === 'shipments' ? (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] px-4 py-3 text-xs">
                  <div className="flex items-center gap-2 text-[var(--text-2)]">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
                    <span>
                      {t(
                        '物流妥投仅更新承运节点，不自动视为客户实收或技术确认；技术确认请进入对应需求版次人工代录（附证据）或开启一次性确认外链。',
                        'Carrier delivery never auto-confirms physical receipt or technical acceptance.',
                      )}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {filteredShipments.map((s) => (
                    <div
                      key={s.id}
                      id={`shipment-${s.id}`}
                      onClick={() => {
                        if (focusedShipmentId === s.id) setFocusedShipmentId(null)
                      }}
                      className={`rounded-2xl bg-[var(--block)] p-4 space-y-3 transition-shadow ${
                        focusedShipmentId === s.id ? 'ring-2 ring-[var(--brand)]' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-[var(--text)]">
                              {s.code}
                            </span>
                            <StatusPill {...meta.shipmentStatus(s.status)} />
                            <span className="text-xs text-[var(--text-2)]">
                              {s.request_code} · Rev {s.rev_label}
                            </span>
                          </div>
                          <div className="mt-1 text-xs text-[var(--text-2)]">
                            {s.customer_name} · {t('收件人', 'Recipient')}: {s.recipient_name}{' '}
                            {s.recipient_phone_masked}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {t('收件地址', 'Address')}: {s.shipping_address || '—'}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {s.status === 'reserved' ? (
                            <button
                              type="button"
                              onClick={() =>
                                setDispatchShpId(dispatchShpId === s.id ? null : s.id)
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                            >
                              <Send className="h-3.5 w-3.5" />
                              {t('登记发运', 'Dispatch')}
                            </button>
                          ) : null}
                          {s.status === 'in_transit' ? (
                            <button
                              type="button"
                              onClick={() => void handleMarkDelivered(s)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
                            >
                              <Truck className="h-3.5 w-3.5" />
                              {t('录物流妥投', 'Mark Delivered')}
                            </button>
                          ) : null}
                          {s.status === 'in_transit' || s.status === 'delivered' ? (
                            <button
                              type="button"
                              onClick={() => void handlePhysicalReceipt(s)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {t('确认客户实收', 'Confirm Receipt')}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              setDetailReqId(s.request_id)
                              setDetailReqOpen(true)
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] sp-hover-fill"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            {t('客户确认 / 外链', 'Confirm / Link')}
                          </button>
                        </div>
                      </div>

                      {dispatchShpId === s.id ? (
                        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--block-2)] p-3">
                          <input
                            className="sp-input max-w-[180px]"
                            value={dispatchCarrier}
                            onChange={(e) => setDispatchCarrier(e.target.value)}
                            placeholder={t('承运商', 'Carrier')}
                          />
                          <input
                            className="sp-input max-w-[220px] font-mono"
                            value={dispatchTrackNo}
                            onChange={(e) => setDispatchTrackNo(e.target.value)}
                            placeholder={t('运单号（如 SF9900...）', 'Tracking No')}
                          />
                          <button
                            type="button"
                            onClick={() => void handleDispatchShipment(s.id)}
                            className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                          >
                            {t('确认发运', 'Confirm')}
                          </button>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-[var(--text-3)]">{t('寄出实物码：', 'Units:')}</span>
                        {s.units.map((u) => (
                          <span
                            key={u.id}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--block-2)] px-2 py-0.5 font-mono text-[11px]"
                          >
                            <span>{u.unit_code}</span>
                            <StatusPill {...meta.custodyStatus(u.custody_status)} />
                          </span>
                        ))}
                        {s.carrier ? (
                          <span className="ml-auto text-[11px] text-[var(--text-2)] font-mono">
                            {s.carrier} · {s.tracking_no || '—'}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* TAB 4: 封样与借还（金样双人解封 + 内部借还 + 处置审批） */}
            {tab === 'custody' ? (
              <section className="space-y-4">
                {/* Golden Samples */}
                <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Award className="h-4 w-4 text-[var(--primary-text)]" />
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('金样封存台账（无条件确认才可封样 · 解封须双人审批）', 'Golden Samples (Unconditional Confirm + Dual-Approval Unseal)')}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleExport('golden_manifest')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] sp-hover-fill"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t('导出产前封样引用清单', 'Export Golden Manifest')}
                    </button>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {goldenSamples.map((g) => (
                      <div
                        key={g.id}
                        id={`golden-${g.id}`}
                        onClick={() => {
                          if (focusedGoldenId === g.id) setFocusedGoldenId(null)
                        }}
                        className={`flex flex-wrap items-center justify-between gap-3 py-3 text-xs rounded-xl transition-colors ${
                          focusedGoldenId === g.id ? 'bg-[var(--primary-soft)] px-3 -mx-1' : ''
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[var(--text)]">
                              {g.seal_no}
                            </span>
                            <span className="font-mono text-[var(--primary-text)]">
                              {g.unit_code}
                            </span>
                            <StatusPill
                              label={
                                g.status === 'sealed'
                                  ? t('封存保护中', 'Sealed')
                                  : g.status === 'unseal_requested'
                                    ? t('解封待独立审批', 'Unseal Pending')
                                    : g.status
                              }
                              tone={
                                g.status === 'sealed'
                                  ? 'primary'
                                  : g.status === 'unseal_requested'
                                    ? 'warning'
                                    : 'neutral'
                              }
                            />
                          </div>
                          <div className="text-[var(--text-2)]">
                            {g.request_code} · {g.request_title} (Rev {g.rev_label}) · {g.customer_name}
                          </div>
                          <div className="text-[11px] text-[var(--text-3)]">
                            {t('柜位', 'Loc')}: {g.location_code} · {t('保管人', 'Custodian')}: {g.custodian_name} · {t('保留至', 'Retain until')}: {g.retain_until}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {g.status === 'sealed' ? (
                            <button
                              type="button"
                              onClick={() => void handleRequestUnseal(g)}
                              className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] sp-hover-fill"
                            >
                              {t('申请解封', 'Request Unseal')}
                            </button>
                          ) : null}
                          {g.status === 'unseal_requested' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleReviewUnseal(g, 'approve')}
                                className="h-8 rounded-lg bg-[var(--warning)] px-3 text-xs font-medium text-white"
                              >
                                {t('独立批准解封', 'Approve Unseal')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleReviewUnseal(g, 'reject')}
                                className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text)]"
                              >
                                {t('驳回', 'Reject')}
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Dispositions Queue (Scrap / Customer Retain / Repair Release) */}
                <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Archive className="h-4 w-4 text-[var(--warning-text)]" />
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {t('隔离与终态处置独立审批', 'Independent Disposition Approvals')}
                    </h2>
                  </div>
                  {dispositions.length === 0 ? (
                    <p className="text-xs text-[var(--text-3)]">{t('暂无处置记录', 'No dispositions')}</p>
                  ) : (
                    <div className="divide-y divide-[var(--separator)]">
                      {dispositions.map((d) => (
                        <div
                          key={d.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-[var(--text)]">
                                {d.unit_code}
                              </span>
                              <StatusPill
                                label={d.type}
                                tone={d.type === 'scrap' || d.type === 'loss' ? 'danger' : 'info'}
                              />
                              <StatusPill
                                label={
                                  d.status === 'pending'
                                    ? t('待独立审批', 'Pending Review')
                                    : d.status === 'approved'
                                      ? t('已批准', 'Approved')
                                      : t('已驳回', 'Rejected')
                                }
                                tone={
                                  d.status === 'pending'
                                    ? 'warning'
                                    : d.status === 'approved'
                                      ? 'primary'
                                      : 'neutral'
                                }
                              />
                            </div>
                            <div className="text-[var(--text-2)]">{d.reason}</div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {t('申请人', 'Requested by')}: {d.requested_by_name}
                              {d.approver_name
                                ? ` · ${t('审批人', 'Approved by')}: ${d.approver_name}`
                                : ''}
                              {d.evidence_ref ? ` · ${t('证据', 'Evidence')}: ${d.evidence_ref}` : ''}
                            </div>
                          </div>
                          {d.status === 'pending' ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleReviewDisposition(d, 'approve')}
                                className="h-8 rounded-lg bg-[var(--danger)] px-3 text-xs font-medium text-white"
                              >
                                {t('批准生效', 'Approve')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleReviewDisposition(d, 'reject')}
                                className="h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text)]"
                              >
                                {t('驳回', 'Reject')}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Internal Loans */}
                <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Undo2 className="h-4 w-4 text-[var(--info-text)]" />
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('样品间内部借还记录（破损归还自动转隔离）', 'Internal Loans (Damaged Return -> Quarantine)')}
                      </h2>
                    </div>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {loans.map((ln) => (
                      <div
                        key={ln.id}
                        id={`loan-${ln.id}`}
                        onClick={() => {
                          if (focusedLoanId === ln.id) setFocusedLoanId(null)
                        }}
                        className={`py-3 space-y-2 text-xs rounded-xl transition-colors ${
                          focusedLoanId === ln.id ? 'bg-[var(--primary-soft)] px-3 -mx-1' : ''
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[var(--text)]">
                              {ln.code}
                            </span>
                            <StatusPill
                              label={ln.status}
                              tone={
                                ln.status === 'returned'
                                  ? 'primary'
                                  : ln.status === 'overdue'
                                    ? 'danger'
                                    : 'warning'
                              }
                            />
                            <span className="text-[var(--text-2)]">
                              {ln.borrower_name} · {ln.purpose}
                            </span>
                          </div>
                          <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                            {t('应还日', 'Due')}: {ln.due_on}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {ln.units.map((u) => (
                            <div
                              key={u.unit_id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold text-[var(--text)]">
                                  {u.unit_code}
                                </span>
                                <StatusPill {...meta.custodyStatus(u.custody_status)} />
                                {u.return_notes ? (
                                  <span className="text-[11px] text-[var(--text-2)]">
                                    {u.return_notes}
                                  </span>
                                ) : null}
                              </div>
                              {!u.returned_at ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleReturnLoanUnit(ln, u.unit_id, u.unit_code, 'good')
                                    }
                                    className="h-7 rounded-lg bg-[var(--brand)] px-2.5 text-[11px] font-medium text-white"
                                  >
                                    {t('完好归还', 'Return Good')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleReturnLoanUnit(ln, u.unit_id, u.unit_code, 'damaged')
                                    }
                                    className="h-7 rounded-lg bg-[var(--danger-soft)] px-2.5 text-[11px] font-medium text-[var(--danger-text)]"
                                  >
                                    {t('破损入隔离', 'Damaged -> Quarantine')}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-[var(--text-3)]">
                                  {t('已归还', 'Returned')} ({u.condition_after})
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            ) : null}

            {/* TAB 5: 样品间看板（互斥守恒桶 + 柜位占用 + 盘点记录 + CSV导出） */}
            {tab === 'room' ? (
              <section className="space-y-4">
                {/* Conservation Equation Block */}
                <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('实物去向互斥守恒看板', 'Physical Custody Mutual-Exclusion Conservation')}
                      </h2>
                      <p className="mt-0.5 text-xs text-[var(--text-3)]">
                        {t(
                          '有效验收入库 = 在库可用 + 在库预留 + 隔离待处置 + 封样 + 在借 + 在途 + 客户处 + 客户留样 + 已报废 + 已确认遗失（拒收品不入可用实物）',
                          'Accepted Units = Available + Reserved + Quarantine + Sealed + On Loan + In Transit + At Customer + Retained + Scrapped + Lost',
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleExport('sample_units')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] sp-hover-fill"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t('导出实物履历 CSV', 'Export Units CSV')}
                    </button>
                  </div>

                  {cc ? (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                      {(
                        [
                          ['available', t('在库可用', 'Available'), cc.buckets.available],
                          ['reserved', t('在库预留', 'Reserved'), cc.buckets.reserved],
                          ['quarantine', t('隔离待处置', 'Quarantine'), cc.buckets.quarantine],
                          ['sealed', t('封存金样', 'Sealed'), cc.buckets.sealed],
                          ['on_loan', t('内部在借', 'On Loan'), cc.buckets.on_loan],
                          ['in_transit', t('在途物流', 'In Transit'), cc.buckets.in_transit],
                          ['at_customer', t('客户处', 'At Customer'), cc.buckets.at_customer],
                          ['customer_retained', t('客户留样', 'Retained'), cc.buckets.customer_retained],
                          ['scrapped', t('已报废', 'Scrapped'), cc.buckets.scrapped],
                          ['lost', t('已确认遗失', 'Lost'), cc.buckets.lost],
                        ] as const
                      ).map(([k, label, val]) => (
                        <div
                          key={k}
                          className="rounded-xl bg-[var(--block-2)] px-3 py-2.5"
                        >
                          <div className="text-[11px] text-[var(--text-3)]">{label}</div>
                          <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--text)]">
                            {val}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* Cabinets / Locations */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {locations.map((loc) => (
                    <div key={loc.id} className="rounded-2xl bg-[var(--block)] p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-[var(--text)]">
                          {loc.code}
                        </span>
                        <StatusPill
                          label={
                            loc.zone_type === 'golden'
                              ? t('金样专区', 'Golden Zone')
                              : loc.zone_type === 'quarantine'
                                ? t('隔离专区', 'Quarantine Zone')
                                : t('通用周转', 'General Zone')
                          }
                          tone={
                            loc.zone_type === 'golden'
                              ? 'primary'
                              : loc.zone_type === 'quarantine'
                                ? 'danger'
                                : 'info'
                          }
                        />
                      </div>
                      <div className="text-xs font-medium text-[var(--text)]">
                        {loc.cabinet} · {loc.shelf}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)]">{loc.note}</div>
                      <div className="pt-1 text-xs text-[var(--text-2)] tabular-nums">
                        {t('当前在柜', 'Occupied')}: <strong>{loc.occupied}</strong> / {loc.capacity}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Inventory Count History */}
                <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="h-4 w-4 text-[var(--primary-text)]" />
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('柜位盘点记录（缺件仅标记调查，绝不自动删除或补造实物）', 'Inventory Count Logs')}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCustodyMode('count')
                        setCustodyUnit(null)
                        setCustodyOpen(true)
                      }}
                      className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sp-hover-primary"
                    >
                      {t('发起新盘点', 'New Count')}
                    </button>
                  </div>
                  {counts.length === 0 ? (
                    <p className="text-xs text-[var(--text-3)]">
                      {t('尚未执行柜位盘点，点击右上角“发起新盘点”核对在库实物码。', 'No counts recorded yet.')}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--separator)]">
                      {counts.map((c) => (
                        <div key={c.id} className="py-2.5 text-xs space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold">{c.code}</span>
                              <span className="text-[var(--text-2)]">{c.location_code}</span>
                              <StatusPill
                                label={
                                  c.status === 'balanced'
                                    ? t('账实一致', 'Balanced')
                                    : t('存在差异待查', 'Discrepancy Pending')
                                }
                                tone={c.status === 'balanced' ? 'primary' : 'warning'}
                              />
                            </div>
                            <span className="text-[11px] text-[var(--text-3)]">
                              {c.counted_by_name} · {c.cutoff_at.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-2)] tabular-nums">
                            {t('应盘', 'Expected')}: {c.expected_units.length} ·{' '}
                            {t('实盘', 'Counted')}: {c.counted_units.length} ·{' '}
                            {t('缺件', 'Missing')}: {c.missing_units.join(', ') || '0'} ·{' '}
                            {t('盈余', 'Surplus')}: {c.surplus_units.join(', ') || '0'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            ) : null}
          </div>
        )}
      </main>

      {/* Independent Suspense boundary per React.lazy drawer */}
      <Suspense fallback={null}>
        <CreateRequestDrawer
          open={createReqOpen}
          onClose={() => setCreateReqOpen(false)}
          onCreated={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RequestDrawer
          open={detailReqOpen}
          requestId={detailReqId}
          initialSpecId={detailSpecId}
          locations={locations}
          onClose={() => {
            setDetailReqOpen(false)
            setDetailSpecId(null)
          }}
          onMutated={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ShipmentDrawer
          open={shipOpen}
          availableUnits={availableUnits}
          preselectedUnitId={shipPreUnitId}
          onClose={() => setShipOpen(false)}
          onCreated={() => void loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CustodyOpsDrawer
          open={custodyOpen}
          mode={custodyMode}
          availableUnits={availableUnits}
          locations={locations}
          targetUnit={custodyUnit}
          onClose={() => setCustodyOpen(false)}
          onCompleted={() => void loadAll(true)}
        />
      </Suspense>

      {/* Subtle role badge footer (only in standalone non-hosted preview) */}
      {me ? <span className="sr-only">{me.nickname}</span> : null}
    </div>
  )
}
