import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { addHours, format } from 'date-fns'
import { Toaster } from 'sonner'
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Download,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  Share2,
  ShieldAlert,
  Upload,
  Wallet,
  Wrench,
} from 'lucide-react'
import { api } from '@/lib/api'
import { hostConfirm, hostToast, initHostBridge, normalizeLang } from '@/lib/dootask'
import { formatMoney, I18nProvider, useI18n, type DictKey, type Lang } from '@/lib/i18n'
import type {
  AtRiskResponse,
  AuditEvent,
  AuthUser,
  AvailabilityItem,
  Booking,
  DashboardReport,
  Depot,
  DepositEntry,
  Handoff,
  MaintenanceBlock,
  Pool,
  RateVersion,
  UnitItem,
} from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import {
  bookingStatusTone,
  CountBadge,
  PrimaryButton,
  SecondaryButton,
  StatusPill,
  unitStatusTone,
} from '@/components/CommonUI'
import { GuestPortalPage } from '@/pages/GuestPortalPage'

const BookingCreateDrawer = React.lazy(() =>
  import('@/components/Drawers').then((m) => ({ default: m.BookingCreateDrawer })),
)
const BookingDetailDrawer = React.lazy(() =>
  import('@/components/Drawers').then((m) => ({ default: m.BookingDetailDrawer })),
)
const HandoffDrawer = React.lazy(() =>
  import('@/components/Drawers').then((m) => ({ default: m.HandoffDrawer })),
)
const FinanceDamageDrawer = React.lazy(() =>
  import('@/components/Drawers').then((m) => ({ default: m.FinanceDamageDrawer })),
)
const ResourceManageDrawer = React.lazy(() =>
  import('@/components/Drawers').then((m) => ({ default: m.ResourceManageDrawer })),
)
const ShareGuestModal = React.lazy(() =>
  import('@/components/ShareGuestModal').then((m) => ({ default: m.ShareGuestModal })),
)
const PrintBookingSlipModal = React.lazy(() =>
  import('@/components/PrintSheets').then((m) => ({ default: m.PrintBookingSlipModal })),
)
const PrintQrLabelsModal = React.lazy(() =>
  import('@/components/PrintSheets').then((m) => ({ default: m.PrintQrLabelsModal })),
)

type MainTab = 'availability' | 'my' | 'handoff' | 'pools' | 'deposits'

function toLocalDT(ms: number): string {
  return format(new Date(ms), "yyyy-MM-dd'T'HH:mm")
}

function RentalWorkspace() {
  const { lang, t } = useI18n()
  const [tab, setTab] = useState<MainTab>('availability')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  // Core data
  const [me, setMe] = useState<AuthUser | null>(null)
  const [dashboard, setDashboard] = useState<DashboardReport | null>(null)
  const [atRisk, setAtRisk] = useState<AtRiskResponse | null>(null)
  const [depots, setDepots] = useState<Depot[]>([])
  const [rates, setRates] = useState<RateVersion[]>([])
  const [pools, setPools] = useState<Pool[]>([])
  const [units, setUnits] = useState<UnitItem[]>([])
  const [bookings, setBookings] = useState<Booking[]>([])
  const [deposits, setDeposits] = useState<DepositEntry[]>([])
  const [blocks, setBlocks] = useState<MaintenanceBlock[]>([])
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([])

  // Availability search state
  const [availStart, setAvailStart] = useState(() => toLocalDT(addHours(new Date(), 1).getTime()))
  const [availEnd, setAvailEnd] = useState(() => toLocalDT(addHours(new Date(), 5).getTime()))
  const [depotFilter, setDepotFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [availItems, setAvailItems] = useState<AvailabilityItem[]>([])

  // My rentals filter state
  const [searchText, setSearchText] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [onlyMine, setOnlyMine] = useState(false)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Handoff lookup state
  const [scanCode, setScanCode] = useState('')
  const [scanResult, setScanResult] = useState<{ unit: UnitItem; currentBooking: Booking | null } | null>(null)

  // Drawers & Modals
  const [createOpen, setCreateOpen] = useState(false)
  const [createInitPool, setCreateInitPool] = useState('')
  const [detailBookingId, setDetailBookingId] = useState<string | null>(null)
  const [highlightedPoolId, setHighlightedPoolId] = useState<string | null>(null)
  const [highlightedUnitKey, setHighlightedUnitKey] = useState<string | null>(null)
  const [handoffState, setHandoffState] = useState<{ open: boolean; booking: Booking | null; mode: 'checkout' | 'return' }>({
    open: false,
    booking: null,
    mode: 'checkout',
  })
  const [finDrawer, setFinDrawer] = useState<{ open: boolean; mode: 'deposit' | 'damage'; booking: Booking | null }>({
    open: false,
    mode: 'deposit',
    booking: null,
  })
  const [resDrawer, setResDrawer] = useState<{ open: boolean; mode: 'pool' | 'unit' | 'csv' }>({
    open: false,
    mode: 'pool',
  })
  const [shareOpen, setShareOpen] = useState(false)
  const [printSlip, setPrintSlip] = useState<{ open: boolean; booking: Booking | null; handoffs: Handoff[]; deposits: DepositEntry[] }>({
    open: false,
    booking: null,
    handoffs: [],
    deposits: [],
  })
  const [qrPrintOpen, setQrPrintOpen] = useState(false)

  // Consume federated search / deep-link query params once and clean URL via replaceState
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const sp = url.searchParams
    const deepTab = sp.get('tab')
    const deepBookingId = sp.get('booking_id') || sp.get('bookingId') || sp.get('order_id')
    const deepPoolId = sp.get('pool_id') || sp.get('poolId')
    const deepUnitId = sp.get('unit_id') || sp.get('unitId')
    const deepSerialNo = sp.get('serial_no') || sp.get('serialNo')

    let changed = false
    const validTabs: MainTab[] = ['availability', 'my', 'handoff', 'pools', 'deposits']
    const resolvedTab =
      deepTab && validTabs.includes(deepTab as MainTab) ? (deepTab as MainTab) : null

    if (deepBookingId) {
      setTab(resolvedTab || 'my')
      setDetailBookingId(deepBookingId)
      changed = true
    } else if (deepUnitId || deepSerialNo) {
      setTab(resolvedTab || 'pools')
      setHighlightedUnitKey(deepUnitId || deepSerialNo)
      if (resolvedTab === 'handoff' && deepSerialNo) {
        setScanCode(deepSerialNo)
      }
      changed = true
    } else if (deepPoolId) {
      setTab(resolvedTab || 'availability')
      setHighlightedPoolId(deepPoolId)
      changed = true
    } else if (resolvedTab) {
      setTab(resolvedTab)
      changed = true
    }

    if (changed) {
      for (const k of [
        'tab',
        'booking_id',
        'bookingId',
        'order_id',
        'pool_id',
        'poolId',
        'unit_id',
        'unitId',
        'serial_no',
        'serialNo',
      ]) {
        sp.delete(k)
      }
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    }
  }, [])

  // Scroll deep-linked pool card into view once availability items render
  useEffect(() => {
    if (!highlightedPoolId || tab !== 'availability' || availItems.length === 0) return
    const timer = window.setTimeout(() => {
      const el = document.querySelector(`[data-pool-id="${CSS.escape(highlightedPoolId)}"]`)
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
    const clearTimer = window.setTimeout(() => setHighlightedPoolId(null), 5000)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(clearTimer)
    }
  }, [highlightedPoolId, tab, availItems.length])

  // Scroll deep-linked physical unit into view once units render
  useEffect(() => {
    if (!highlightedUnitKey || tab !== 'pools' || units.length === 0) return
    const matched = units.find(
      (u) => u.id === highlightedUnitKey || u.serialNo === highlightedUnitKey,
    )
    if (!matched) return
    const timer = window.setTimeout(() => {
      const els = document.querySelectorAll(`[data-unit-id="${CSS.escape(matched.id)}"]`)
      for (const el of Array.from(els)) {
        if ((el as HTMLElement).offsetParent !== null) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' })
          break
        }
      }
    }, 80)
    const clearTimer = window.setTimeout(() => setHighlightedUnitKey(null), 5000)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(clearTimer)
    }
  }, [highlightedUnitKey, tab, units])

  // Bare `/` shortcut to focus search (NEVER Cmd/Ctrl+K!)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      if (searchInputRef.current) {
        e.preventDefault()
        searchInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const loadAvailability = useCallback(async () => {
    const sMs = new Date(availStart).getTime()
    const eMs = new Date(availEnd).getTime()
    if (!sMs || !eMs || eMs <= sMs) return
    try {
      const res = await api.searchAvailability({
        startMs: sMs,
        endMs: eMs,
        depotId: depotFilter || undefined,
        category: categoryFilter || undefined,
      })
      setAvailItems(res.items || [])
    } catch {
      // Ignore transient
    }
  }, [availStart, availEnd, depotFilter, categoryFilter])

  const loadAll = useCallback(async () => {
    setRefreshing(true)
    try {
      const [meRes, dashRes, riskRes, depRes, rateRes, poolRes, unitRes, bkRes, depLedRes, blkRes] =
        await Promise.all([
          api.getMe().catch(() => null),
          api.getDashboard().catch(() => null),
          api.getAtRisk().catch(() => null),
          api.getDepots().catch(() => ({ depots: [] })),
          api.getRates().catch(() => ({ rates: [] })),
          api.getPools().catch(() => ({ pools: [] })),
          api.getUnits().catch(() => ({ units: [] })),
          api.getBookings().catch(() => ({ bookings: [] })),
          api.getDeposits().catch(() => ({ entries: [] })),
          api.getMaintenanceBlocks().catch(() => ({ blocks: [] })),
        ])
      if (meRes) setMe(meRes.user)
      if (dashRes) setDashboard(dashRes)
      if (riskRes) setAtRisk(riskRes)
      setDepots(depRes.depots || [])
      setRates(rateRes.rates || [])
      setPools(poolRes.pools || [])
      setUnits(unitRes.units || [])
      setBookings(bkRes.bookings || [])
      setDeposits(depLedRes.entries || [])
      setBlocks(blkRes.blocks || [])
      api
        .getAuditEvents()
        .then((r) => setAuditEvents(r.events || []))
        .catch(() => {})
      setHasLoaded(true)
    } finally {
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  useEffect(() => {
    loadAvailability()
  }, [loadAvailability])

  const filteredBookings = useMemo(() => {
    const kw = searchText.trim().toLowerCase()
    return bookings.filter((b) => {
      if (onlyMine && me && b.borrowerUserid !== me.userid) return false
      if (depotFilter && b.depotId !== depotFilter) return false
      if (statusFilter && b.status !== statusFilter) return false
      if (kw) {
        const hay = `${b.bookingNo} ${b.borrowerName} ${b.externalGuestName} ${b.purpose} ${b.reservations.map((r) => `${r.poolName} ${r.unitSerial}`).join(' ')}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [bookings, onlyMine, me, depotFilter, statusFilter, searchText])

  const partialReturnBookings = useMemo(
    () => bookings.filter((b) => b.status === 'partially_returned'),
    [bookings],
  )
  const pendingInspectUnits = useMemo(
    () => units.filter((u) => u.status === 'pending_inspect' || u.status === 'in_transit'),
    [units],
  )
  const handoffReadyBookings = useMemo(
    () =>
      bookings.filter((b) =>
        ['reserved', 'staging', 'partially_out', 'checked_out', 'partially_returned'].includes(
          b.status,
        ),
      ),
    [bookings],
  )

  const handleScanLookup = async () => {
    if (!scanCode.trim()) return
    try {
      const res = await api.lookupUnit(scanCode.trim())
      setScanResult(res)
    } catch (err) {
      setScanResult(null)
      await hostToast('warning', (err as Error).message)
    }
  }

  const handleInspectUnit = async (u: UnitItem, outcome: 'pass' | 'maintenance' | 'transfer_arrived') => {
    const ok = await hostConfirm({
      title:
        outcome === 'pass'
          ? lang === 'zh'
            ? '确认复检放行回可用池'
            : 'Pass Inspection'
          : outcome === 'maintenance'
            ? lang === 'zh'
              ? '确认隔离维修封锁'
              : 'Quarantine for Maintenance'
            : lang === 'zh'
              ? '确认异地转运到库'
              : 'Confirm Transfer Arrival',
      content: `${u.serialNo} (${u.poolName})`,
    })
    if (!ok) return
    try {
      await api.inspectUnit(u.id, {
        outcome,
        reason: outcome === 'pass' ? '复检合格放行' : outcome === 'maintenance' ? '检修封锁' : '已转运回库',
      })
      await hostToast('success', lang === 'zh' ? '实物状态已更新' : 'Unit status updated')
      loadAll()
      loadAvailability()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handleReviewDeposit = async (entry: DepositEntry, approve: boolean) => {
    const ok = await hostConfirm({
      title: approve
        ? lang === 'zh'
          ? '复核通过押金抵扣'
          : 'Approve Deposit Deduction'
        : lang === 'zh'
          ? '驳回押金抵扣'
          : 'Reject Deposit Deduction',
      content: `${entry.entryNo} · ${entry.bookingNo} · ${formatMoney(entry.amountCents)}`,
    })
    if (!ok) return
    try {
      await api.reviewDepositEntry(entry.id, approve, approve ? '复核通过' : '驳回申请')
      await hostToast('success', approve ? (lang === 'zh' ? '押金抵扣已生效' : 'Deduction approved') : (lang === 'zh' ? '已驳回' : 'Rejected'))
      loadAll()
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const handleExport = async (kind: 'bookings' | 'deposits') => {
    try {
      const res = kind === 'bookings' ? await api.exportBookingsCsv() : await api.exportDepositsCsv()
      window.open(res.downloadUrl, '_blank', 'noopener,noreferrer')
      await hostToast('success', lang === 'zh' ? `已生成导出文件 ${res.filename}` : `Export ready: ${res.filename}`)
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const tabs: Array<{ id: MainTab; label: string; badge?: number }> = [
    { id: 'availability', label: t('tabAvailability') },
    { id: 'my', label: t('tabMyRentals'), badge: dashboard?.pendingApprovalCount || 0 },
    {
      id: 'handoff',
      label: t('tabHandoff'),
      badge: (atRisk?.overdueCount || 0) + pendingInspectUnits.length,
    },
    { id: 'pools', label: t('tabPools') },
    { id: 'deposits', label: t('tabDeposits') },
  ]

  // Build 48-hour segmented timeline buckets for desktop availability view
  const timelineStartMs = useMemo(() => {
    const s = new Date(availStart).getTime()
    return Number.isFinite(s) ? s - 2 * 3_600_000 : Date.now()
  }, [availStart])
  const timelineSpanMs = 24 * 3_600_000 // 24-hour visible window

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Transparent Full-Width Header aligned with Host Capsule */}
      <header className="rn-app-header no-print">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2E8B57] text-white">
            <ArrowRightLeft className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appName')}
          </h1>

          {/* Desktop Concentric Segmented Tabs (rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav className="ml-2 hidden h-8 items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{item.label}</span>
                  {item.badge ? (
                    <CountBadge
                      count={item.badge}
                      tone={item.id === 'handoff' && (atRisk?.overdueCount || 0) > 0 ? 'danger' : 'neutral'}
                    />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Header Inline Actions: height matches capsule (--capsule-height, 30px) */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              loadAll()
              loadAvailability()
            }}
            title={t('refresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)] transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          {(me?.isDispatcher || me?.isCustodian || me?.isAdmin) ? (
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="hidden h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-hover)] sm:inline-flex"
            >
              <Share2 className="h-3.5 w-3.5 text-[var(--text-2)]" />
              <span>{t('guestPortal')}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setCreateInitPool('')
              setCreateOpen(true)
            }}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{lang === 'zh' ? '预约' : 'Book'}</span>
          </button>
        </div>
      </header>

      {/* Mobile Separate First-Level Tab Strip (px-4 pt-0 pb-3 md:hidden) */}
      <div className="no-print shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="rn-no-scrollbar flex w-full overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] shrink-0 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge ? <CountBadge count={item.badge} tone={item.id === 'handoff' ? 'danger' : 'neutral'} /> : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {/* TAB 1: AVAILABILITY & TIMELINE */}
        {tab === 'availability' ? (
          <div className="space-y-4">
            {/* KPI Summary Row */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <div className="rn-card-hover rounded-2xl bg-[var(--block)] p-3.5">
                <div className="text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '可用实物 / 总实物' : 'Available / Total Units'}
                </div>
                <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--text)]">
                  {dashboard ? `${dashboard.availableUnitCount} / ${dashboard.unitCount}` : '—'}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh' ? `共 ${dashboard?.poolCount ?? 0} 个资源与套装池` : `${dashboard?.poolCount ?? 0} resource pools`}
                </div>
              </div>
              <div className="rn-card-hover rounded-2xl bg-[var(--block)] p-3.5">
                <div className="text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '当前在外借出' : 'Checked Out Now'}
                </div>
                <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--info-text)]">
                  {dashboard?.activeOutCount ?? '—'}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh' ? `含部分归还待追配件 ${dashboard?.partialReturnCount ?? 0} 单` : `Partial return: ${dashboard?.partialReturnCount ?? 0}`}
                </div>
              </div>
              <div
                onClick={() => setTab('handoff')}
                className="rn-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-3.5"
              >
                <div className="text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '超期阻断预警' : 'Overdue / Blocked'}
                </div>
                <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--danger-text)]">
                  {atRisk ? `${atRisk.overdueCount} / ${atRisk.impactedCount}` : '—'}
                </div>
                <div className="mt-1 text-[11px] text-[var(--danger-text)]">
                  {lang === 'zh' ? '超期实物自动阻断下一单交接' : 'Blocks next handoff automatically'}
                </div>
              </div>
              <div
                onClick={() => setTab('deposits')}
                className="rn-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-3.5"
              >
                <div className="text-xs text-[var(--text-3)]">
                  {lang === 'zh' ? '外租租金（不含押金）' : 'Rental Revenue (Excl. Deposit)'}
                </div>
                <div className="mt-1.5 text-xl font-semibold tabular-nums text-[var(--primary-text)]">
                  {dashboard ? formatMoney(dashboard.rentalRevenueCents) : '—'}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)]">
                  {lang === 'zh'
                    ? `在押余额 ${formatMoney(dashboard?.depositHeldCents || 0)}`
                    : `Deposit held ${formatMoney(dashboard?.depositHeldCents || 0)}`}
                </div>
              </div>
            </div>

            {/* Availability Search Toolbar */}
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
                <div className="min-w-0">
                  <label className="mb-1 block text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '借出时间' : 'Start'}
                  </label>
                  <input
                    type="datetime-local"
                    className="rn-input"
                    value={availStart}
                    onChange={(e) => setAvailStart(e.target.value)}
                  />
                </div>
                <div className="min-w-0">
                  <label className="mb-1 block text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '归还时间' : 'End'}
                  </label>
                  <input
                    type="datetime-local"
                    className="rn-input"
                    value={availEnd}
                    onChange={(e) => setAvailEnd(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '库点' : 'Depot'}
                  </label>
                  <AppSelect
                    value={depotFilter}
                    onValueChange={setDepotFilter}
                    options={[
                      { value: '', label: t('allDepots') },
                      ...depots.map((d) => ({ value: d.id, label: d.name })),
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-3)]">
                    {lang === 'zh' ? '分类' : 'Category'}
                  </label>
                  <AppSelect
                    value={categoryFilter}
                    onValueChange={setCategoryFilter}
                    options={[
                      { value: '', label: t('allCategories') },
                      { value: 'camera', label: lang === 'zh' ? '影像主机' : 'Camera' },
                      { value: 'lens', label: lang === 'zh' ? '镜头' : 'Lens' },
                      { value: 'bundle', label: lang === 'zh' ? '组合套装' : 'Bundle Kit' },
                      { value: 'audio', label: lang === 'zh' ? '音频收音' : 'Audio' },
                      { value: 'device', label: lang === 'zh' ? '测试样机' : 'Test Device' },
                      { value: 'support', label: lang === 'zh' ? '支架配件' : 'Support' },
                      { value: 'instrument', label: lang === 'zh' ? '仪器仪表' : 'Instrument' },
                    ]}
                  />
                </div>
                <div className="flex items-end">
                  <PrimaryButton className="w-full" onClick={loadAvailability}>
                    <CalendarClock className="h-4 w-4" />
                    {lang === 'zh' ? '检索档期' : 'Check Slots'}
                  </PrimaryButton>
                </div>
              </div>
            </div>

            {/* Desktop Self-Drawn Segmented Timeline Matrix */}
            <div className="hidden rounded-2xl bg-[var(--block)] p-4 md:block">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    {lang === 'zh' ? '24 小时分段时间轴（左闭右开 + 取还缓冲）' : '24h Segmented Timeline (Half-Open + Buffer)'}
                  </h2>
                  <p className="text-xs text-[var(--text-3)]">
                    {lang === 'zh'
                      ? '深绿为已预订/在外占用，虚纹浅橙为清洁检测缓冲期；点击右侧直接预订或加入候补'
                      : 'Solid bars show active/checked-out slots; amber strips show turnaround buffers'}
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-[var(--text-2)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[var(--brand)]" />
                    {lang === 'zh' ? '档期占用' : 'Booked'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[var(--warning)]" />
                    {lang === 'zh' ? '取还缓冲' : 'Buffer'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[var(--danger)]" />
                    {lang === 'zh' ? '超期/维修' : 'Overdue / Maint'}
                  </span>
                </div>
              </div>

              <div className="min-w-0 overflow-x-auto">
                <div className="min-w-[680px]">
                  <div className="grid grid-cols-[200px_1fr_110px] items-center border-b border-[var(--separator)] pb-2 text-[11px] text-[var(--text-3)]">
                    <div className="pl-2">{lang === 'zh' ? '资源/套装池' : 'Resource Pool'}</div>
                    <div className="grid grid-cols-6 text-center tabular-nums">
                      {[0, 4, 8, 12, 16, 20].map((offsetH) => (
                        <span key={offsetH}>
                          {format(new Date(timelineStartMs + offsetH * 3_600_000), 'MM-dd HH:mm')}
                        </span>
                      ))}
                    </div>
                    <div className="pr-2 text-right">{lang === 'zh' ? '当前窗口' : 'Action'}</div>
                  </div>

                  <div className="divide-y divide-[var(--separator)]">
                    {availItems.map((it) => {
                      const poolBookings = bookings.filter(
                        (b) =>
                          !['cancelled', 'no_show', 'closed'].includes(b.status) &&
                          b.reservations.some((r) => r.poolId === it.poolId),
                      )
                      return (
                        <div
                          key={it.poolId}
                          className="grid grid-cols-[200px_1fr_110px] items-center py-2.5 hover:bg-[var(--block-hover)] transition-colors"
                        >
                          <div className="min-w-0 pl-2 pr-3">
                            <div className="truncate text-xs font-medium text-[var(--text)]">
                              {it.name}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                              <span>{t(`type_${it.poolType}` as DictKey)}</span>
                              <span>·</span>
                              <span className="tabular-nums">
                                {it.availableQty}/{it.totalQty}
                              </span>
                              <span>· +{it.bufferAfterMin}m</span>
                            </div>
                          </div>

                          <div className="relative h-7 overflow-hidden rounded-lg bg-[var(--fill)]">
                            {poolBookings.map((b) => {
                              const r = b.reservations.find((x) => x.poolId === it.poolId)
                              if (!r) return null
                              const leftPct = Math.max(
                                0,
                                ((r.startMs - timelineStartMs) / timelineSpanMs) * 100,
                              )
                              const rightPct = Math.min(
                                100,
                                ((r.endMs - timelineStartMs) / timelineSpanMs) * 100,
                              )
                              const bufRightPct = Math.min(
                                100,
                                ((r.effectiveEndMs - timelineStartMs) / timelineSpanMs) * 100,
                              )
                              if (bufRightPct <= 0 || leftPct >= 100) return null
                              return (
                                <React.Fragment key={r.id}>
                                  {rightPct > leftPct ? (
                                    <button
                                      type="button"
                                      onClick={() => setDetailBookingId(b.id)}
                                      title={`${b.bookingNo} (${b.borrowerName || b.externalGuestName})`}
                                      className={`absolute top-1 bottom-1 truncate rounded px-1.5 text-[10px] font-medium text-white ${
                                        b.isOverdue ? 'bg-[var(--danger)]' : 'bg-[var(--brand)]'
                                      }`}
                                      style={{
                                        left: `${leftPct}%`,
                                        width: `${Math.max(2, rightPct - leftPct)}%`,
                                      }}
                                    >
                                      {b.bookingNo}
                                    </button>
                                  ) : null}
                                  {bufRightPct > rightPct ? (
                                    <div
                                      title={t('bufferHint')}
                                      className="absolute top-1 bottom-1 rounded-r bg-[var(--warning)]/70"
                                      style={{
                                        left: `${Math.max(0, rightPct)}%`,
                                        width: `${Math.max(1, bufRightPct - Math.max(0, rightPct))}%`,
                                      }}
                                    />
                                  ) : null}
                                </React.Fragment>
                              )
                            })}
                          </div>

                          <div className="flex justify-end pr-2">
                            <SecondaryButton
                              size="sm"
                              onClick={() => {
                                setCreateInitPool(it.poolId)
                                setCreateOpen(true)
                              }}
                            >
                              {it.isAvailable ? t('bookNow') : t('joinWaitlist')}
                            </SecondaryButton>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Availability Cards Grid (Mobile day-list alternative + Desktop quick cards) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {availItems.map((it) => (
                <div
                  key={it.poolId}
                  data-pool-id={it.poolId}
                  className={`rn-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 transition-shadow ${
                    highlightedPoolId === it.poolId ? 'ring-2 ring-[var(--brand)]' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[var(--text)]">
                          {it.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-3)]">
                          <span className="font-mono">{it.code}</span>
                          <span>{it.depotName}</span>
                          <span>{t(`type_${it.poolType}` as DictKey)}</span>
                        </div>
                      </div>
                      <StatusPill
                        label={
                          it.isAvailable
                            ? `${t('available')} ${it.availableQty}/${it.totalQty}`
                            : t('unavailable')
                        }
                        tone={it.isAvailable ? 'success' : 'warning'}
                      />
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs text-[var(--text-2)]">
                      {it.description}
                    </p>
                    {it.parts && it.parts.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {it.parts.map((pt) => (
                          <span
                            key={pt.id}
                            className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]"
                          >
                            {pt.label || pt.componentPoolName}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {!it.isAvailable && it.earliestAvailableIso ? (
                      <div className="mt-2 rounded-lg bg-[var(--warning-soft)] px-2.5 py-1.5 text-[11px] text-[var(--warning-text)]">
                        {lang === 'zh' ? '最早可借：' : 'Earliest: '}
                        <strong className="tabular-nums">
                          {it.earliestAvailableIso.slice(0, 16).replace('T', ' ')}
                        </strong>
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-[var(--separator)] pt-3">
                    <div className="text-xs text-[var(--text-2)]">
                      <span>+{it.bufferAfterMin}m {lang === 'zh' ? '缓冲' : 'buf'}</span>
                      {it.allowExternal ? (
                        <span className="ml-2 text-[var(--primary-text)]">
                          {lang === 'zh' ? '可外租' : 'Ext OK'}
                        </span>
                      ) : null}
                    </div>
                    <PrimaryButton
                      size="sm"
                      onClick={() => {
                        setCreateInitPool(it.poolId)
                        setCreateOpen(true)
                      }}
                    >
                      {it.isAvailable ? t('bookNow') : t('joinWaitlist')}
                    </PrimaryButton>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* TAB 2: MY RENTALS / BOOKINGS */}
        {tab === 'my' ? (
          <div className="space-y-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative min-w-0 flex-1 sm:max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  ref={searchInputRef}
                  className="rn-input with-icon"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <AppSelect
                  variant="pill"
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                  options={[
                    { value: '', label: t('allStatus') },
                    { value: 'pending_approval', label: t('status_pending_approval') },
                    { value: 'reserved', label: t('status_reserved') },
                    { value: 'checked_out', label: t('status_checked_out') },
                    { value: 'partially_returned', label: t('status_partially_returned') },
                    { value: 'pending_inspect', label: t('status_pending_inspect') },
                    { value: 'pending_settlement', label: t('status_pending_settlement') },
                    { value: 'closed', label: t('status_closed') },
                  ]}
                />
                <button
                  type="button"
                  onClick={() => setOnlyMine((v) => !v)}
                  className={`inline-flex h-10 items-center rounded-full px-3 text-xs font-medium md:h-8 ${
                    onlyMine
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  {lang === 'zh' ? '仅看本人' : 'Mine Only'}
                </button>
                {(searchText || statusFilter || onlyMine) ? (
                  <SecondaryButton
                    size="sm"
                    onClick={() => {
                      setSearchText('')
                      setStatusFilter('')
                      setOnlyMine(false)
                    }}
                  >
                    {t('reset')}
                  </SecondaryButton>
                ) : null}
              </div>
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
              <div className="min-w-0 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="whitespace-nowrap py-3 pl-4 pr-3 font-medium">
                        {lang === 'zh' ? '单号' : 'Booking No'}
                      </th>
                      <th className="whitespace-nowrap py-3 pr-3 font-medium">
                        {lang === 'zh' ? '借用方' : 'Borrower'}
                      </th>
                      <th className="whitespace-nowrap py-3 pr-3 font-medium">
                        {lang === 'zh' ? '器材与序列号' : 'Items'}
                      </th>
                      <th className="whitespace-nowrap py-3 pr-3 font-medium">
                        {lang === 'zh' ? '租期窗口' : 'Window'}
                      </th>
                      <th className="whitespace-nowrap py-3 pr-3 font-medium">
                        {lang === 'zh' ? '租金 / 押金余' : 'Fee / Deposit'}
                      </th>
                      <th className="whitespace-nowrap py-3 pr-3 font-medium">
                        {lang === 'zh' ? '状态' : 'Status'}
                      </th>
                      <th className="whitespace-nowrap py-3 pr-4 text-right font-medium">
                        {lang === 'zh' ? '操作' : 'Action'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {filteredBookings.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-[var(--text-3)]">
                          {hasLoaded ? t('emptyList') : t('loading')}
                        </td>
                      </tr>
                    ) : (
                      filteredBookings.map((b) => (
                        <tr
                          key={b.id}
                          onClick={() => setDetailBookingId(b.id)}
                          className="cursor-pointer hover:bg-[var(--block-hover)] transition-colors"
                        >
                          <td className="whitespace-nowrap py-3 pl-4 pr-3 font-mono font-medium text-[var(--text)]">
                            {b.bookingNo}
                          </td>
                          <td className="whitespace-nowrap py-3 pr-3">
                            <div className="font-medium text-[var(--text)]">
                              {b.bookingType === 'external' ? b.externalGuestName : b.borrowerName}
                            </div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {b.bookingType === 'external' ? b.externalGuestOrg || t('externalPaid') : t('internalFree')}
                            </div>
                          </td>
                          <td className="max-w-[240px] py-3 pr-3">
                            <div className="truncate font-medium text-[var(--text)]">
                              {b.reservations.map((r) => r.poolName).join(' + ') || '—'}
                            </div>
                            <div className="truncate text-[11px] text-[var(--text-3)]">
                              {b.reservations.map((r) => r.unitSerial || `×${r.qty}`).join(', ')}
                            </div>
                          </td>
                          <td className="whitespace-nowrap py-3 pr-3 tabular-nums text-[var(--text-2)]">
                            <div>{b.startIso.slice(5, 16).replace('T', ' ')}</div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              → {b.endIso.slice(5, 16).replace('T', ' ')}
                            </div>
                          </td>
                          <td className="whitespace-nowrap py-3 pr-3 tabular-nums">
                            <div className="font-medium">{formatMoney(b.finalFeeCents || b.estimatedFeeCents)}</div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {lang === 'zh' ? '押余' : 'Dep'} {formatMoney(b.depositBalanceCents)}
                            </div>
                          </td>
                          <td className="whitespace-nowrap py-3 pr-3">
                            <div className="flex items-center gap-1.5">
                              <StatusPill
                                label={t(`status_${b.status}` as DictKey)}
                                tone={bookingStatusTone(b.status, b.isOverdue)}
                              />
                              {b.isOverdue ? <StatusPill label={lang === 'zh' ? '超期' : 'Overdue'} tone="danger" /> : null}
                            </div>
                          </td>
                          <td
                            className="whitespace-nowrap py-3 pr-4 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <SecondaryButton size="sm" onClick={() => setDetailBookingId(b.id)}>
                              {lang === 'zh' ? '详情' : 'Detail'}
                            </SecondaryButton>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Cards (<768px) */}
            <div className="space-y-2.5 md:hidden">
              {filteredBookings.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
                  {hasLoaded ? t('emptyList') : t('loading')}
                </div>
              ) : (
                filteredBookings.map((b) => (
                  <div
                    key={b.id}
                    onClick={() => setDetailBookingId(b.id)}
                    className="rounded-2xl bg-[var(--block)] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[var(--text)]">
                        {b.bookingNo}
                      </span>
                      <StatusPill
                        label={t(`status_${b.status}` as DictKey)}
                        tone={bookingStatusTone(b.status, b.isOverdue)}
                      />
                    </div>
                    <div className="mt-1.5 text-sm font-medium text-[var(--text)]">
                      {b.reservations.map((r) => r.poolName).join(' + ')}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                      <span>{b.bookingType === 'external' ? b.externalGuestName : b.borrowerName}</span>
                      <span className="tabular-nums">
                        {b.startIso.slice(5, 16).replace('T', ' ')} → {b.endIso.slice(5, 16).replace('T', ' ')}
                      </span>
                    </div>
                    {b.conflictRiskNote ? (
                      <div className="mt-2 rounded-lg bg-[var(--danger-soft)] px-2.5 py-1 text-[11px] text-[var(--danger-text)]">
                        {b.conflictRiskNote}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}

        {/* TAB 3: HANDOFF DESK */}
        {tab === 'handoff' ? (
          <div className="space-y-4">
            {/* Overdue & Impacted Next-Booking Alerts (never auto-bumps!) */}
            {atRisk && (atRisk.overdueCount > 0 || atRisk.impactedCount > 0) ? (
              <div className="space-y-2.5 rounded-2xl bg-[var(--danger-soft)] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--danger-text)]">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>
                    {lang === 'zh'
                      ? `超期与下单一单受阻预警（超期 ${atRisk.overdueCount} 单 · 影响后续 ${atRisk.impactedCount} 单，系统绝不自动顶掉）`
                      : `Overdue (${atRisk.overdueCount}) & Impacted Next Bookings (${atRisk.impactedCount}) — Never Auto-Bumped`}
                  </span>
                </div>
                {atRisk.impactedBookings.map((al) => (
                  <div
                    key={al.booking.id}
                    className="flex flex-col justify-between gap-2.5 rounded-xl bg-[var(--block)] p-3 text-xs sm:flex-row sm:items-center"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-[var(--text)]">
                        {al.booking.bookingNo} ({al.booking.borrowerName}) ·{' '}
                        <span className="text-[var(--danger-text)]">
                          {lang === 'zh'
                            ? `受超期单 ${al.blockerBookingNo} 占用的 ${al.blockedUnitSerial} 阻断`
                            : `Blocked by ${al.blockerBookingNo} holding ${al.blockedUnitSerial}`}
                        </span>
                      </div>
                      <div className="text-[var(--text-2)]">
                        {al.suggestedReplacements.length > 0
                          ? lang === 'zh'
                            ? `推荐替换机：${al.suggestedReplacements.map((x) => x.serialNo).join('、')}`
                            : `Suggested replacement: ${al.suggestedReplacements.map((x) => x.serialNo).join(', ')}`
                          : lang === 'zh'
                            ? '当前同池暂无可用替换机，请催还或协调改期'
                            : 'No idle replacement unit in pool'}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {al.suggestedReplacements[0] ? (
                        <PrimaryButton
                          size="sm"
                          onClick={async () => {
                            const repl = al.suggestedReplacements[0]
                            const ok = await hostConfirm({
                              title: t('swapUnit'),
                              content:
                                lang === 'zh'
                                  ? `将 ${al.booking.bookingNo} 改配为可用替换机 ${repl.serialNo}？`
                                  : `Swap ${al.booking.bookingNo} to ${repl.serialNo}?`,
                            })
                            if (!ok) return
                            try {
                              await api.rescheduleBooking(al.booking.id, {
                                startMs: al.booking.startMs,
                                endMs: al.booking.endMs,
                                swapUnitId: repl.unitId,
                                dryRun: false,
                              })
                              await hostToast('success', lang === 'zh' ? `已改配替换机 ${repl.serialNo}` : `Swapped to ${repl.serialNo}`)
                              loadAll()
                            } catch (err) {
                              await hostToast('error', (err as Error).message)
                            }
                          }}
                        >
                          {lang === 'zh' ? `一键换机 ${al.suggestedReplacements[0].serialNo}` : `Swap ${al.suggestedReplacements[0].serialNo}`}
                        </PrimaryButton>
                      ) : null}
                      <SecondaryButton size="sm" onClick={() => setDetailBookingId(al.booking.id)}>
                        {lang === 'zh' ? '查看详情' : 'Inspect'}
                      </SecondaryButton>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {/* QR / Serial Quick Scanner Desk */}
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1">
                  <ScanLine className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    className="rn-input with-icon font-mono"
                    value={scanCode}
                    onChange={(e) => setScanCode(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleScanLookup()}
                    placeholder={
                      lang === 'zh'
                        ? '扫码或手输序列号 / 实物二维码（如 SN-FX3-002、QR-RN-DEV-002）…'
                        : 'Scan or type Serial / QR code (e.g. SN-FX3-002)…'
                    }
                  />
                </div>
                <PrimaryButton onClick={handleScanLookup}>
                  <QrCode className="h-4 w-4" />
                  {lang === 'zh' ? '定位实物' : 'Lookup Unit'}
                </PrimaryButton>
              </div>
              {scanResult ? (
                <div className="mt-3 flex flex-col justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs sm:flex-row sm:items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold">{scanResult.unit.serialNo}</span>
                      <span>{scanResult.unit.poolName}</span>
                      <StatusPill
                        label={t(`unit_${scanResult.unit.status}` as DictKey)}
                        tone={unitStatusTone(scanResult.unit.status)}
                      />
                    </div>
                    <div className="mt-0.5 text-[var(--text-3)]">
                      {lang === 'zh' ? '必选配件：' : 'Accessories: '}
                      {scanResult.unit.accessories.join('、') || '—'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {scanResult.currentBooking ? (
                      <PrimaryButton
                        size="sm"
                        onClick={() =>
                          setHandoffState({
                            open: true,
                            booking: scanResult.currentBooking,
                            mode: 'return',
                          })
                        }
                      >
                        {t('returnItem')}
                      </PrimaryButton>
                    ) : null}
                    {scanResult.unit.status === 'pending_inspect' ? (
                      <SecondaryButton
                        size="sm"
                        onClick={() => handleInspectUnit(scanResult.unit, 'pass')}
                      >
                        {t('inspectRelease')}
                      </SecondaryButton>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Permanent Missing-Accessories Watchlist */}
            {partialReturnBookings.length > 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--warning-text)]">
                  <AlertTriangle className="h-4 w-4" />
                  <span>
                    {lang === 'zh' ? '常显缺件追缴台（主机已还但配件未释放）' : 'Missing Accessories Watchlist (Main Unit Returned, Accessories Pending)'}
                  </span>
                </div>
                <div className="space-y-2">
                  {partialReturnBookings.map((b) => (
                    <div
                      key={b.id}
                      className="flex flex-col justify-between gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs sm:flex-row sm:items-center"
                    >
                      <div>
                        <div className="font-semibold text-[var(--text)]">
                          {b.bookingNo} · {b.borrowerName || b.externalGuestName}
                        </div>
                        <div className="mt-0.5 text-[var(--warning-text)]">
                          {lang === 'zh' ? '未还配件：' : 'Unreturned: '}
                          <strong>
                            {b.reservations.flatMap((r) => r.accessoriesMissing).join('、')}
                          </strong>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <PrimaryButton
                          size="sm"
                          onClick={() => setHandoffState({ open: true, booking: b, mode: 'return' })}
                        >
                          {lang === 'zh' ? '补还配件登记' : 'Return Remaining'}
                        </PrimaryButton>
                        <SecondaryButton
                          size="sm"
                          onClick={() => setFinDrawer({ open: true, mode: 'damage', booking: b })}
                        >
                          {t('reportDamage')}
                        </SecondaryButton>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Pending Inspection & Transfer-In Units */}
            {pendingInspectUnits.length > 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="mb-3 text-sm font-semibold">
                  {lang === 'zh' ? '待复检与异地转运实物（复检合格后才回可用池）' : 'Pending Inspection & In-Transit Units'}
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {pendingInspectUnits.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold">{u.serialNo}</span>
                          <StatusPill label={t(`unit_${u.status}` as DictKey)} tone="warning" />
                        </div>
                        <div className="mt-0.5 truncate text-[var(--text-2)]">{u.poolName} · {u.notes}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <PrimaryButton size="sm" onClick={() => handleInspectUnit(u, u.status === 'in_transit' ? 'transfer_arrived' : 'pass')}>
                          {u.status === 'in_transit' ? (lang === 'zh' ? '到库签收' : 'Arrived') : t('inspectRelease')}
                        </PrimaryButton>
                        <SecondaryButton size="sm" danger onClick={() => handleInspectUnit(u, 'maintenance')}>
                          <Wrench className="h-3.5 w-3.5" />
                        </SecondaryButton>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Active Handoff Queue */}
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <h3 className="mb-3 text-sm font-semibold">
                {lang === 'zh' ? '待出借与待归还交接队列' : 'Checkout & Return Queue'}
              </h3>
              <div className="divide-y divide-[var(--separator)]">
                {handoffReadyBookings.map((b) => {
                  const canOut = ['reserved', 'staging', 'partially_out'].includes(b.status)
                  const canIn = ['checked_out', 'partially_out', 'partially_returned'].includes(b.status)
                  return (
                    <div
                      key={b.id}
                      className="flex flex-col justify-between gap-2.5 py-3 text-xs sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailBookingId(b.id)}
                            className="font-mono font-semibold text-[var(--link)] hover:underline"
                          >
                            {b.bookingNo}
                          </button>
                          <StatusPill
                            label={t(`status_${b.status}` as DictKey)}
                            tone={bookingStatusTone(b.status, b.isOverdue)}
                          />
                          <span className="text-[var(--text-2)]">
                            {b.bookingType === 'external' ? b.externalGuestName : b.borrowerName}
                          </span>
                        </div>
                        <div className="mt-1 text-[var(--text-2)]">
                          {b.reservations.map((r) => `${r.poolName}${r.unitSerial ? `(${r.unitSerial})` : `×${r.qty}`}`).join(' + ')}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {canOut ? (
                          <PrimaryButton
                            size="sm"
                            onClick={() => setHandoffState({ open: true, booking: b, mode: 'checkout' })}
                          >
                            {t('checkout')}
                          </PrimaryButton>
                        ) : null}
                        {canIn ? (
                          <PrimaryButton
                            size="sm"
                            onClick={() => setHandoffState({ open: true, booking: b, mode: 'return' })}
                          >
                            {t('returnItem')}
                          </PrimaryButton>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 4: RESOURCE POOLS & UNITS */}
        {tab === 'pools' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--text-2)]">{t('assetHubNote')}</div>
              <div className="flex flex-wrap items-center gap-2">
                <SecondaryButton size="sm" onClick={() => setQrPrintOpen(true)}>
                  <QrCode className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '打印二维码标签' : 'Print QR Labels'}
                </SecondaryButton>
                {(me?.isCustodian || me?.isAdmin) ? (
                  <>
                    <SecondaryButton
                      size="sm"
                      onClick={() => setResDrawer({ open: true, mode: 'csv' })}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {t('importCsv')}
                    </SecondaryButton>
                    <SecondaryButton
                      size="sm"
                      onClick={() => setResDrawer({ open: true, mode: 'unit' })}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {lang === 'zh' ? '登记序列实物' : 'Add Unit'}
                    </SecondaryButton>
                    <PrimaryButton
                      size="sm"
                      onClick={() => setResDrawer({ open: true, mode: 'pool' })}
                    >
                      <Package className="h-3.5 w-3.5" />
                      {lang === 'zh' ? '新建资源池' : 'New Pool'}
                    </PrimaryButton>
                  </>
                ) : null}
              </div>
            </div>

            {/* Units Table / Cards */}
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <h3 className="mb-3 text-sm font-semibold">
                {lang === 'zh' ? `实物序列台账与唯一入口锁（${units.length} 件）` : `Physical Units & Asset-Hub Exclusive Lock (${units.length})`}
              </h3>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="whitespace-nowrap py-2.5 pl-3 pr-3">序列号 / QR</th>
                      <th className="whitespace-nowrap py-2.5 pr-3">所属池</th>
                      <th className="whitespace-nowrap py-2.5 pr-3">资产中心引用</th>
                      <th className="whitespace-nowrap py-2.5 pr-3">成色</th>
                      <th className="whitespace-nowrap py-2.5 pr-3">必选配件包</th>
                      <th className="whitespace-nowrap py-2.5 pr-3">状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {units.map((u) => {
                      const isUnitHighlighted =
                        highlightedUnitKey === u.id || highlightedUnitKey === u.serialNo
                      return (
                      <tr
                        key={u.id}
                        data-unit-id={u.id}
                        className={`hover:bg-[var(--block-hover)] ${
                          isUnitHighlighted ? 'bg-[var(--primary-soft)]' : ''
                        }`}
                      >
                        <td className="whitespace-nowrap py-2.5 pl-3 pr-3">
                          <div className="font-mono font-medium">{u.serialNo}</div>
                          <div className="font-mono text-[10px] text-[var(--text-3)]">{u.qrCode}</div>
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3 font-medium">{u.poolName}</td>
                        <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-[var(--text-2)]">
                          {u.assetHubRef || '—'}
                          {u.exclusivePoolLock ? (
                            <span className="ml-1.5 rounded bg-[var(--primary-soft)] px-1.5 py-0.5 text-[10px] text-[var(--primary-text)]">
                              唯一入口
                            </span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3">{u.conditionGrade}</td>
                        <td className="max-w-[260px] py-2.5 pr-3 text-[var(--text-2)]">
                          <div className="truncate">{u.accessories.join('、') || '—'}</div>
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3">
                          <StatusPill label={t(`unit_${u.status}` as DictKey)} tone={unitStatusTone(u.status)} />
                        </td>
                      </tr>
                    )})}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2 md:hidden">
                {units.map((u) => {
                  const isUnitHighlighted =
                    highlightedUnitKey === u.id || highlightedUnitKey === u.serialNo
                  return (
                  <div
                    key={u.id}
                    data-unit-id={u.id}
                    className={`rounded-xl bg-[var(--block-2)] p-3 text-xs ${
                      isUnitHighlighted ? 'ring-2 ring-[var(--brand)]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold">{u.serialNo}</span>
                      <StatusPill label={t(`unit_${u.status}` as DictKey)} tone={unitStatusTone(u.status)} />
                    </div>
                    <div className="mt-1 font-medium">{u.poolName}</div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {u.assetHubRef ? `${u.assetHubRef} · ` : ''}{u.accessories.join('、')}
                    </div>
                  </div>
                )})}
              </div>
            </div>

            {/* Maintenance Blocks */}
            {blocks.length > 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="mb-2.5 text-sm font-semibold">
                  {lang === 'zh' ? '清洁与维修封锁记录' : 'Maintenance & Cleaning Blocks'}
                </h3>
                <div className="space-y-2">
                  {blocks.map((mb) => (
                    <div
                      key={mb.id}
                      className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-medium">{mb.poolName}</span>
                        {mb.unitSerial ? <span className="ml-1.5 font-mono text-[var(--text-2)]">({mb.unitSerial})</span> : null}
                        <span className="ml-2 text-[var(--text-3)]">{mb.reason}</span>
                      </div>
                      <StatusPill label={mb.status} tone={mb.status === 'active' ? 'danger' : 'neutral'} />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* TAB 5: DEPOSITS, UTILIZATION REPORTS & AUDIT */}
        {tab === 'deposits' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--text-2)]">{t('depositNote')}</div>
              <div className="flex items-center gap-2">
                <SecondaryButton size="sm" onClick={() => handleExport('bookings')}>
                  <Download className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '导出档期 CSV' : 'Export Bookings'}
                </SecondaryButton>
                <SecondaryButton size="sm" onClick={() => handleExport('deposits')}>
                  <Download className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '导出押金 CSV' : 'Export Deposits'}
                </SecondaryButton>
              </div>
            </div>

            {/* Financial KPI Cards */}
            <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
              <div className="rounded-2xl bg-[var(--block)] p-3.5">
                <div className="text-xs text-[var(--text-3)]">{lang === 'zh' ? '累计实收押金' : 'Deposits Collected'}</div>
                <div className="mt-1 text-lg font-semibold tabular-nums">
                  {formatMoney(dashboard?.depositCollectedCents || 0)}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-3.5">
                <div className="text-xs text-[var(--text-3)]">{lang === 'zh' ? '已退还 / 已批准抵扣' : 'Refunded / Deducted'}</div>
                <div className="mt-1 text-lg font-semibold tabular-nums">
                  {formatMoney(dashboard?.depositRefundedCents || 0)} / {formatMoney(dashboard?.depositDeductedCents || 0)}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-3.5">
                <div className="text-xs text-[var(--text-3)]">{lang === 'zh' ? '当前在押余额（≥0）' : 'Current Deposit Held'}</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--info-text)]">
                  {formatMoney(dashboard?.depositHeldCents || 0)}
                </div>
              </div>
              <div className="rounded-2xl bg-[var(--block)] p-3.5">
                <div className="text-xs text-[var(--text-3)]">{lang === 'zh' ? '租金收入（严禁含押金）' : 'Rent Revenue (Excl. Deposit)'}</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--primary-text)]">
                  {formatMoney(dashboard?.rentalRevenueCents || 0)}
                </div>
              </div>
            </div>

            {/* Deposit Ledger Table */}
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <Wallet className="h-4 w-4 text-[var(--primary-text)]" />
                  {lang === 'zh' ? '押金与额外应收账本' : 'Deposit & Receivable Ledger'}
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="whitespace-nowrap py-2.5 pl-3 pr-3">流水号</th>
                      <th className="whitespace-nowrap py-2.5 pr-3">预约单</th>
                      <th className="whitespace-nowrap py-2.5 pr-3">类型</th>
                      <th className="whitespace-nowrap py-2.5 pr-3">金额</th>
                      <th className="whitespace-nowrap py-2.5 pr-3">状态</th>
                      <th className="py-2.5 pr-3">原因说明</th>
                      <th className="whitespace-nowrap py-2.5 pr-3 text-right">复核</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {deposits.map((e) => (
                      <tr key={e.id} className="hover:bg-[var(--block-hover)]">
                        <td className="whitespace-nowrap py-2.5 pl-3 pr-3 font-mono">{e.entryNo}</td>
                        <td className="whitespace-nowrap py-2.5 pr-3 font-mono">
                          <button
                            type="button"
                            onClick={() => setDetailBookingId(e.bookingId)}
                            className="text-[var(--link)] hover:underline"
                          >
                            {e.bookingNo}
                          </button>
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3">
                          {t(`dep_${e.entryType}` as DictKey)}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3 font-semibold tabular-nums">
                          {formatMoney(e.amountCents, e.currency)}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pr-3">
                          <StatusPill
                            label={t(`dep_${e.status}` as DictKey)}
                            tone={
                              e.status === 'posted'
                                ? 'success'
                                : e.status === 'pending_approval'
                                  ? 'warning'
                                  : 'danger'
                            }
                          />
                        </td>
                        <td className="py-2.5 pr-3 text-[var(--text-2)]">{e.reason || '—'}</td>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-right">
                          {e.status === 'pending_approval' && (me?.isFinance || me?.isAdmin) ? (
                            <div className="inline-flex items-center gap-1.5">
                              <PrimaryButton size="sm" onClick={() => handleReviewDeposit(e, true)}>
                                {t('approveDeduction')}
                              </PrimaryButton>
                              <SecondaryButton size="sm" danger onClick={() => handleReviewDeposit(e, false)}>
                                {t('rejectDeduction')}
                              </SecondaryButton>
                            </div>
                          ) : (
                            <span className="text-[var(--text-3)]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Utilization & Idle Ranking */}
            {dashboard?.utilization ? (
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">
                    {lang === 'zh' ? '可租时长利用率与闲置榜' : 'Utilization & Idle Ranking'}
                  </h3>
                  <span className="text-[11px] text-[var(--text-3)]">{dashboard.sampleScope}</span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {dashboard.utilization.map((u) => (
                    <div key={u.poolId} className="rounded-xl bg-[var(--block-2)] p-3 text-xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-medium">{u.name}</span>
                        {u.isIdle ? (
                          <StatusPill label={lang === 'zh' ? '闲置' : 'Idle'} tone="warning" />
                        ) : null}
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                        <div
                          className="h-full rounded-full bg-[var(--brand)]"
                          style={{ width: `${Math.min(100, Math.max(2, u.utilizationPct))}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-3)] tabular-nums">
                        <span>{u.utilizationPct}%</span>
                        <span>{u.rentedHours}h · {u.bookingCount} {lang === 'zh' ? '单' : 'orders'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Recent Audit Events */}
            {auditEvents.length > 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-4">
                <h3 className="mb-2.5 text-sm font-semibold">
                  {lang === 'zh' ? '不可篡改审计追踪' : 'Immutable Audit Trail'}
                </h3>
                <div className="divide-y divide-[var(--separator)] text-xs">
                  {auditEvents.slice(0, 12).map((ev) => (
                    <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--text)]">{ev.actorName}</span>{' '}
                        <span className="text-[var(--text-2)]">[{ev.action}]</span>{' '}
                        <span className="text-[var(--text-2)]">{ev.reason}</span>
                      </div>
                      <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                        {ev.createdAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </main>

      {/* Independent Suspense Boundaries per Drawer/Modal (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <BookingCreateDrawer
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          pools={pools}
          rates={rates}
          initialPoolId={createInitPool}
          initialStartMs={new Date(availStart).getTime()}
          initialEndMs={new Date(availEnd).getTime()}
          onCreated={() => {
            loadAll()
            loadAvailability()
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <BookingDetailDrawer
          open={detailBookingId !== null}
          onClose={() => setDetailBookingId(null)}
          bookingId={detailBookingId}
          me={me}
          units={units}
          onOpenHandoff={(bk, mode) => setHandoffState({ open: true, booking: bk, mode })}
          onOpenDeposit={(bk) => setFinDrawer({ open: true, mode: 'deposit', booking: bk })}
          onOpenDamage={(bk) => setFinDrawer({ open: true, mode: 'damage', booking: bk })}
          onOpenPrint={(bk, hos, deps) =>
            setPrintSlip({ open: true, booking: bk, handoffs: hos, deposits: deps })
          }
          onMutated={() => {
            loadAll()
            loadAvailability()
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <HandoffDrawer
          open={handoffState.open}
          onClose={() => setHandoffState((prev) => ({ ...prev, open: false }))}
          booking={handoffState.booking}
          mode={handoffState.mode}
          depots={depots}
          onCompleted={() => {
            loadAll()
            loadAvailability()
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <FinanceDamageDrawer
          open={finDrawer.open}
          onClose={() => setFinDrawer((prev) => ({ ...prev, open: false }))}
          mode={finDrawer.mode}
          booking={finDrawer.booking}
          onSaved={() => loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ResourceManageDrawer
          open={resDrawer.open}
          onClose={() => setResDrawer((prev) => ({ ...prev, open: false }))}
          mode={resDrawer.mode}
          depots={depots}
          pools={pools}
          rates={rates}
          onSaved={() => {
            loadAll()
            loadAvailability()
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ShareGuestModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          depots={depots}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PrintBookingSlipModal
          open={printSlip.open}
          onClose={() => setPrintSlip((prev) => ({ ...prev, open: false }))}
          booking={printSlip.booking}
          handoffs={printSlip.handoffs}
          deposits={printSlip.deposits}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PrintQrLabelsModal
          open={qrPrintOpen}
          onClose={() => setQrPrintOpen(false)}
          units={units}
        />
      </Suspense>
    </div>
  )
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    const sp = new URLSearchParams(window.location.search)
    return normalizeLang(sp.get('lang') || navigator.language)
  })
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )

  useEffect(() => {
    return initHostBridge({
      onTheme: setTheme,
      onLang: setLang,
    })
  }, [])

  const sp = new URLSearchParams(window.location.search)
  const portalToken = sp.get('portal') || ''
  const guestToken = sp.get('guest') || ''

  return (
    <I18nProvider lang={lang}>
      <Toaster theme={theme} position="top-center" richColors />
      {portalToken ? (
        <GuestPortalPage mode="portal" token={portalToken} />
      ) : guestToken ? (
        <GuestPortalPage mode="booking" token={guestToken} />
      ) : (
        <RentalWorkspace />
      )}
    </I18nProvider>
  )
}
