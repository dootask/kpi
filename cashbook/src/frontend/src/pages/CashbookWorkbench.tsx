import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  Download,
  EyeOff,
  FileSpreadsheet,
  History,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Settings2,
  ShieldCheck,
  Undo2,
  Wallet,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  EntryKindBadge,
  ReviewStatusBadge,
  ShiftStatusBadge,
  TransferStatusBadge,
  UserAvatar,
} from '@/components/CashBadges'
import type { EntryDrawerMode } from '@/components/EntryFormDrawer'
import { ApiError, api, formatMinorDisplay } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  ActorMe,
  AuditEvent,
  CashAdjustment,
  CashCount,
  CashDifference,
  CashEntry,
  CashLocation,
  CashMetrics,
  CashReversal,
  CashShift,
  CashTransfer,
  Denomination,
} from '@/lib/types'

const EntryFormDrawer = lazy(() => import('@/components/EntryFormDrawer'))
const BlindCountDrawer = lazy(() => import('@/components/BlindCountDrawer'))
const TransferFormDrawer = lazy(() => import('@/components/TransferFormDrawer'))
const ShiftOpenAndLocationDrawer = lazy(
  () => import('@/components/ShiftOpenAndLocationDrawer'),
)

type TabKey = 'shift' | 'count' | 'transfer' | 'review' | 'report'

export default function CashbookWorkbench() {
  const { t } = useLocale()
  const [tab, setTab] = useState<TabKey>('shift')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  // Core data
  const [me, setMe] = useState<ActorMe | null>(null)
  const [metrics, setMetrics] = useState<CashMetrics | null>(null)
  const [locations, setLocations] = useState<Array<CashLocation>>([])
  const [denominations, setDenominations] = useState<Array<Denomination>>([])
  const [shifts, setShifts] = useState<Array<CashShift>>([])
  const [selectedShiftId, setSelectedShiftId] = useState<string>('')
  const [selectedShiftDetail, setSelectedShiftDetail] =
    useState<CashShift | null>(null)
  const [entries, setEntries] = useState<Array<CashEntry>>([])
  const [entriesBlindBlocked, setEntriesBlindBlocked] = useState(false)
  const [differences, setDifferences] = useState<Array<CashDifference>>([])
  const [adjustments, setAdjustments] = useState<Array<CashAdjustment>>([])
  const [reversals, setReversals] = useState<Array<CashReversal>>([])
  const [transfers, setTransfers] = useState<Array<CashTransfer>>([])
  const [audits, setAudits] = useState<Array<AuditEvent>>([])

  // Filters
  const [searchQuery, setSearchQuery] = useState('')
  const [currencyFilter, setCurrencyFilter] = useState('all')
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  // Independent lazy drawer states
  const [entryDrawerOpen, setEntryDrawerOpen] = useState(false)
  const [entryDrawerMode, setEntryDrawerMode] =
    useState<EntryDrawerMode>('entry')

  const [countDrawerOpen, setCountDrawerOpen] = useState(false)
  const [activeCountShift, setActiveCountShift] = useState<CashShift | null>(
    null,
  )
  const [activeCount, setActiveCount] = useState<CashCount | null>(null)

  const [transferDrawerOpen, setTransferDrawerOpen] = useState(false)
  const [activeTransfer, setActiveTransfer] = useState<CashTransfer | null>(
    null,
  )

  const [openShiftDrawerOpen, setOpenShiftDrawerOpen] = useState(false)
  const [openShiftDrawerMode, setOpenShiftDrawerMode] = useState<
    'open_shift' | 'new_location'
  >('open_shift')

  const loadAll = useCallback(async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const [
        meRes,
        metRes,
        locRes,
        denRes,
        shRes,
        difRes,
        adjRes,
        revRes,
        trfRes,
        audRes,
      ] = await Promise.all([
        api.getMe(),
        api.getMetrics(),
        api.listLocations(),
        api.listDenominations(),
        api.listShifts(),
        api.listDifferences(),
        api.listAdjustments(),
        api.listReversals(),
        api.listTransfers(),
        api.listAuditEvents(30),
      ])
      setMe(meRes)
      setMetrics(metRes)
      setLocations(locRes.items ?? [])
      setDenominations(denRes.items ?? [])
      const shList = shRes.items ?? []
      setShifts(shList)
      setDifferences(difRes.items ?? [])
      setAdjustments(adjRes.items ?? [])
      setReversals(revRes.items ?? [])
      setTransfers(trfRes.items ?? [])
      setAudits(audRes.items ?? [])

      setSelectedShiftId((prev) => {
        if (prev && shList.some((s) => s.id === prev)) return prev
        const preferred =
          shList.find((s) => s.location_code === 'SZ01-A' && s.status !== 'closed') ??
          shList.find((s) => s.status !== 'closed') ??
          shList[0]
        return preferred?.id ?? ''
      })
      setHasLoaded(true)
    } catch (e) {
      setErrorMsg((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const loadShiftDetail = useCallback(async (sid: string) => {
    if (!sid) {
      setSelectedShiftDetail(null)
      setEntries([])
      setEntriesBlindBlocked(false)
      return
    }
    try {
      const detail = await api.getShift(sid)
      setSelectedShiftDetail(detail)
      // Sync open blind count drawer if currently open on the same shift
      setActiveCount((prev) => {
        if (!prev || prev.shift_id !== sid) return prev
        return detail.counts?.find((c) => c.id === prev.id) ?? prev
      })
      setActiveCountShift((prev) =>
        prev && prev.id === sid ? detail : prev,
      )
      try {
        const entRes = await api.listEntries(sid)
        setEntries(entRes.items ?? [])
        setEntriesBlindBlocked(false)
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) {
          setEntries([])
          setEntriesBlindBlocked(true)
        } else {
          setEntries([])
          setEntriesBlindBlocked(false)
        }
      }
    } catch {
      // keep previous state on transient error
    }
  }, [])

  useEffect(() => {
    if (selectedShiftId) {
      void loadShiftDetail(selectedShiftId)
    }
  }, [selectedShiftId, loadShiftDetail, shifts])

  // Sync open transfer drawer when transfers refresh
  useEffect(() => {
    setActiveTransfer((prev) => {
      if (!prev) return prev
      return transfers.find((item) => item.id === prev.id) ?? prev
    })
  }, [transfers])

  // Bare `/` focuses search outside inputs (NEVER bind Cmd/Ctrl+K!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName ?? '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      if (searchInputRef.current) {
        e.preventDefault()
        searchInputRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const activeShifts = useMemo(
    () =>
      shifts.filter(
        (s) =>
          s.status === 'open' ||
          s.status === 'counting' ||
          s.status === 'awaiting_review',
      ),
    [shifts],
  )
  const closedShifts = useMemo(
    () => shifts.filter((s) => s.status === 'closed'),
    [shifts],
  )

  const pendingReviewsCount =
    adjustments.filter((a) => a.status === 'pending').length +
    reversals.filter((r) => r.status === 'pending').length
  const inTransitCount = transfers.filter((tr) => tr.outstanding_minor > 0).length

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return entries
    return entries.filter(
      (e) =>
        e.reason.toLowerCase().includes(q) ||
        e.source_key.toLowerCase().includes(q) ||
        e.voucher_no.toLowerCase().includes(q) ||
        e.kind.toLowerCase().includes(q),
    )
  }, [entries, searchQuery])

  const filteredTransfers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return transfers.filter((tr) => {
      if (currencyFilter !== 'all' && tr.currency !== currencyFilter) return false
      if (!q) return true
      return (
        tr.code.toLowerCase().includes(q) ||
        tr.source_location_code.toLowerCase().includes(q) ||
        tr.dest_location_code.toLowerCase().includes(q) ||
        tr.bag_seal_no.toLowerCase().includes(q) ||
        tr.note.toLowerCase().includes(q)
      )
    })
  }, [transfers, currencyFilter, searchQuery])

  const tabs: Array<{
    key: TabKey
    label: string
    shortLabel: string
    badge?: number
  }> = [
    {
      key: 'shift',
      label: t('当班现金', 'Active Shift'),
      shortLabel: t('当班', 'Shift'),
    },
    {
      key: 'count',
      label: t('盘点交班', 'Blind Count'),
      shortLabel: t('盘点', 'Count'),
    },
    {
      key: 'transfer',
      label: t('在途移交', 'In-Transit'),
      shortLabel: t('移交', 'Transit'),
      badge: inTransitCount || undefined,
    },
    {
      key: 'review',
      label: t('差异复核', 'Review'),
      shortLabel: t('复核', 'Review'),
      badge: pendingReviewsCount || undefined,
    },
    {
      key: 'report',
      label: t('日报设置', 'Reports'),
      shortLabel: t('日报', 'Reports'),
    },
  ]

  async function handleStartNewCount(
    shift: CashShift,
    countType: 'closing' | 'spot_check',
  ) {
    try {
      const created = await api.startCount(shift.id, {
        count_type: countType,
        bag_seal_no: `BAG-${shift.location_code}-${Date.now().toString().slice(-4)}`,
      })
      await loadAll()
      const detail = await api.getShift(shift.id)
      const matched =
        detail.counts?.find((c) => c.id === created.id) ?? created
      setActiveCountShift(detail)
      setActiveCount(matched)
      setCountDrawerOpen(true)
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleRequestReversal(entry: CashEntry) {
    const ok = await confirmAction({
      title: t('提交错账反向冲正申请', 'Request Entry Reversal'),
      content: t(
        `将对流水 #${entry.seq}（${formatMinorDisplay(entry.amount_minor, entry.currency)}）提交全额反向申请。审批通过前不会改变账面余额，须由独立复核人批准。`,
        `Submit full reversal request for entry #${entry.seq} (${formatMinorDisplay(entry.amount_minor, entry.currency)}). Requires independent reviewer approval.`,
      ),
      okType: 'warning',
    })
    if (!ok) return
    try {
      await api.requestReversal(entry.id, {
        reason: t(
          `申请冲正错账流水 #${entry.seq}（${entry.reason || entry.source_key}）`,
          `Reversal requested for entry #${entry.seq}`,
        ),
      })
      await showToast(
        'success',
        t('已提交反向申请，请等待独立复核人审批', 'Reversal request submitted'),
      )
      await loadAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleRequestAdjustment(diff: CashDifference) {
    const ok = await confirmAction({
      title: t('提交盘盈盘亏调整申请', 'Request Variance Adjustment'),
      content: t(
        `针对 ${diff.location_code} 的差异 ${formatMinorDisplay(diff.difference_minor, diff.currency)} 提交调整申请，须由独立复核人批准后方可以独立流水入账。`,
        `Submit adjustment for ${diff.location_code} (${formatMinorDisplay(diff.difference_minor, diff.currency)}) for independent review.`,
      ),
      okType: 'warning',
    })
    if (!ok) return
    try {
      await api.requestAdjustment(diff.id, {
        amount_minor: diff.difference_minor,
        reason:
          diff.reason ||
          t('盲盘长短款差异，申请独立复核调整', 'Blind count variance adjustment'),
      })
      await showToast('success', t('调整申请已提交，待独立复核', 'Adjustment submitted'))
      await loadAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleReviewAdjustment(
    adj: CashAdjustment,
    decision: 'approve' | 'reject',
  ) {
    const ok = await confirmAction({
      title:
        decision === 'approve'
          ? t('批准盘盈盘亏调整入账', 'Approve Adjustment')
          : t('驳回调整申请', 'Reject Adjustment'),
      content:
        decision === 'approve'
          ? t(
              `批准后将立即向 ${adj.location_code} 记入 ${formatMinorDisplay(adj.amount_minor, adj.currency)} 调整流水，且不修改原封存实盘券别。确认批准？`,
              `Approving posts ${formatMinorDisplay(adj.amount_minor, adj.currency)} to ${adj.location_code} without altering sealed count lines.`,
            )
          : t('确认驳回此调整申请？', 'Reject this adjustment request?'),
      okType: decision === 'approve' ? 'primary' : 'danger',
    })
    if (!ok) return
    try {
      await api.reviewAdjustment(adj.id, {
        decision,
        note:
          decision === 'approve'
            ? t('独立复核人审核通过并入账', 'Approved by independent reviewer')
            : t('独立复核人驳回，请补充证据', 'Rejected by independent reviewer'),
      })
      await showToast(
        'success',
        decision === 'approve'
          ? t('已独立复核通过并原子落账', 'Adjustment approved and posted')
          : t('已驳回调整申请', 'Adjustment rejected'),
      )
      await loadAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleReviewReversal(
    rev: CashReversal,
    decision: 'approve' | 'reject',
  ) {
    const ok = await confirmAction({
      title:
        decision === 'approve'
          ? t('批准错账反向冲正', 'Approve Entry Reversal')
          : t('驳回反向申请', 'Reject Reversal'),
      content:
        decision === 'approve'
          ? t(
              `批准后将原子生成 ${formatMinorDisplay(rev.amount_minor, rev.currency)} 反向冲正流水并更新钱箱余额。`,
              `Approving atomically posts reversal entry (${formatMinorDisplay(rev.amount_minor, rev.currency)}).`,
            )
          : t('确认驳回此反向申请？', 'Reject this reversal request?'),
      okType: decision === 'approve' ? 'primary' : 'danger',
    })
    if (!ok) return
    try {
      await api.reviewReversal(rev.id, {
        decision,
        note:
          decision === 'approve'
            ? t('独立复核同意冲正', 'Approved by reviewer')
            : t('证据不足驳回', 'Rejected'),
      })
      await showToast(
        'success',
        decision === 'approve'
          ? t('反向冲正已批准并落账', 'Reversal approved')
          : t('反向申请已驳回', 'Reversal rejected'),
      )
      await loadAll()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleRebuildBalance(loc: CashLocation) {
    try {
      const res = await api.rebuildBalance(loc.id)
      await showToast(
        res.consistent ? 'success' : 'error',
        res.consistent
          ? t(
              `${loc.code} 核验一致：重建余额 ${formatMinorDisplay(res.rebuilt_minor, loc.currency)} == 缓存余额`,
              `${loc.code} verified: rebuilt ${formatMinorDisplay(res.rebuilt_minor, loc.currency)} matches cache`,
            )
          : t(
              `${loc.code} 检测到不一致：重建 ${res.rebuilt_minor} != 缓存 ${res.cached_minor}`,
              `${loc.code} mismatch detected`,
            ),
      )
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  async function handleExportReport(kind: 'daily_report' | 'entries') {
    try {
      const res = await api.createExport({
        kind,
        shift_id: kind === 'entries' ? selectedShiftId : undefined,
      })
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download =
        kind === 'entries'
          ? `cashbook-entries-${selectedShiftId}.csv`
          : `cashbook-daily-report.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      await showToast('success', t('CSV 导出已生成', 'CSV export downloaded'))
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  function renderPrimaryAction() {
    if (tab === 'transfer') {
      return (
        <button
          type="button"
          onClick={() => {
            setActiveTransfer(null)
            setTransferDrawerOpen(true)
          }}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white cb-hover-primary transition-colors select-none whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('发起移交', 'Transfer')}</span>
        </button>
      )
    }
    if (tab === 'count') {
      const target = selectedShiftDetail ?? activeShifts[0] ?? null
      return (
        <button
          type="button"
          disabled={!target || target.status === 'closed'}
          onClick={() => {
            if (!target) return
            const draft = target.counts?.find((c) => c.status === 'draft')
            if (draft) {
              setActiveCountShift(target)
              setActiveCount(draft)
              setCountDrawerOpen(true)
            } else {
              void handleStartNewCount(target, 'closing')
            }
          }}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white cb-hover-primary disabled:opacity-50 transition-colors select-none whitespace-nowrap"
        >
          <ClipboardCheck className="h-3.5 w-3.5" />
          <span>{t('盲盘点钞', 'Count')}</span>
        </button>
      )
    }
    if (tab === 'report') {
      return (
        <button
          type="button"
          onClick={() => {
            setOpenShiftDrawerMode('new_location')
            setOpenShiftDrawerOpen(true)
          }}
          className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white cb-hover-primary transition-colors select-none whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('新增钱箱', 'Location')}</span>
        </button>
      )
    }
    return (
      <button
        type="button"
        onClick={() => {
          setEntryDrawerMode('entry')
          setEntryDrawerOpen(true)
        }}
        className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white cb-hover-primary transition-colors select-none whitespace-nowrap"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>{t('记一笔现金', 'Post Cash')}</span>
      </button>
    )
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Transparent immersive app header aligned with host capsule */}
      <header className="cb-app-header justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {/* Flat solid-color 28x28 app icon */}
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#2E8B57] text-white select-none">
            <Banknote className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('现金盘点', 'Cashbook')}
          </h1>

          {/* Desktop segmented tabs with strict concentric radius: rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
          <nav
            aria-label={t('主导航', 'Primary navigation')}
            className="hidden md:flex items-center rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            {tabs.map((item) => {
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
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                      <span>{item.badge}</span>
                    </span>
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            aria-label={t('刷新', 'Refresh')}
            className="hidden sm:inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-full bg-[var(--block)] text-[var(--text-2)] cb-hover-block hover:text-[var(--text)] transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {renderPrimaryAction()}
        </div>
      </header>

      {/* Mobile primary tab bar */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="cb-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <span className="leading-none">{item.shortLabel}</span>
                {item.badge ? (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                    <span>{item.badge}</span>
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main full-width scrollable workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {errorMsg && !hasLoaded ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
            <AlertTriangle className="h-8 w-8 text-[var(--danger-text)]" />
            <p className="mt-3 text-sm font-medium text-[var(--text)]">
              {t('加载现金盘点数据失败', 'Failed to load Cashbook data')}
            </p>
            <p className="mt-1 text-xs text-[var(--text-3)]">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="mt-4 h-9 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cb-hover-primary"
            >
              {t('重试', 'Retry')}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Currency-segregated KPI strip (never nets across currencies) */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {(metrics?.by_currency ?? []).slice(0, 2).map((cm) => (
                <div
                  key={cm.currency}
                  className="cb-card-hover rounded-2xl bg-[var(--block)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--text-2)]">
                      {t(`${cm.currency} 在手实物现金`, `${cm.currency} On-Hand Cash`)}
                    </span>
                    <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-2)]">
                      {cm.currency}
                    </span>
                  </div>
                  <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums text-[var(--text)]">
                    {cm.blind_hidden_locations > 0
                      ? t('盲盘隐藏中', 'Blind Hidden')
                      : formatMinorDisplay(cm.on_hand_minor, cm.currency)}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                    {t(
                      `${cm.locations_count} 个位置 · 在途 ${formatMinorDisplay(cm.in_transit_minor, cm.currency)}`,
                      `${cm.locations_count} locations · Transit ${formatMinorDisplay(cm.in_transit_minor, cm.currency)}`,
                    )}
                  </p>
                </div>
              ))}

              <div className="cb-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('活动班次 / 在途移交', 'Active Shifts / Transit')}
                  </span>
                  <ArrowRightLeft className="h-4 w-4 text-[var(--info-text)]" />
                </div>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums text-[var(--text)]">
                  {metrics?.active_shifts_count ?? activeShifts.length}
                  <span className="mx-1.5 text-sm font-normal text-[var(--text-3)]">/</span>
                  {metrics?.in_transit_transfers_count ?? inTransitCount}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-3)]">
                  {t('同钱箱单活动班 · 发出=已收+退回+损失+在途', '1 active shift/till · Conserved transit')}
                </p>
              </div>

              <div className="cb-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('待独立复核事项', 'Pending Reviews')}
                  </span>
                  <Scale className="h-4 w-4 text-[var(--warning-text)]" />
                </div>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums text-[var(--text)]">
                  {pendingReviewsCount}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-3)]">
                  {t(
                    `调整 ${metrics?.pending_adjustments_count ?? 0} · 错账反向 ${metrics?.pending_reversals_count ?? 0}`,
                    `Adjustments ${metrics?.pending_adjustments_count ?? 0} · Reversals ${metrics?.pending_reversals_count ?? 0}`,
                  )}
                </p>
              </div>
            </section>

            {/* TAB 1: Active Shift & Cash Ledger */}
            {tab === 'shift' ? (
              <section className="space-y-4">
                {/* Shift selector & quick actions bar */}
                <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-full sm:w-72">
                      <AppSelect
                        value={selectedShiftId}
                        onValueChange={setSelectedShiftId}
                        placeholder={t('选择钱箱班次', 'Select shift')}
                        options={shifts.map((s) => ({
                          value: s.id,
                          label: `${s.location_code} · ${s.shift_name} (${s.currency})`,
                        }))}
                      />
                    </div>
                    <div className="relative flex-1 sm:w-56 sm:flex-none">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={t('按摘要/单号搜索 (/)', 'Filter entries (/)')}
                        className="cb-input with-icon"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenShiftDrawerMode('open_shift')
                        setOpenShiftDrawerOpen(true)
                      }}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cb-hover-block transition-colors whitespace-nowrap"
                    >
                      <Wallet className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      {t('开新班', 'Open Shift')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEntryDrawerMode('csv')
                        setEntryDrawerOpen(true)
                      }}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cb-hover-block transition-colors whitespace-nowrap"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--info-text)]" />
                      {t('CSV 导入', 'CSV Import')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEntryDrawerMode('amend')
                        setEntryDrawerOpen(true)
                      }}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cb-hover-block transition-colors whitespace-nowrap"
                    >
                      <History className="h-3.5 w-3.5 text-[var(--warning-text)]" />
                      {t('已关班补正', 'Amend Closed')}
                    </button>
                  </div>
                </div>

                {/* Selected shift summary block */}
                {selectedShiftDetail ? (
                  <div className="rounded-2xl bg-[var(--block)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--text)]">
                            {selectedShiftDetail.location_code} ·{' '}
                            {selectedShiftDetail.location_name}
                          </span>
                          <ShiftStatusBadge status={selectedShiftDetail.status} />
                          <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                            {selectedShiftDetail.currency}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
                          <span>
                            {t('班次：', 'Shift: ')}
                            {selectedShiftDetail.shift_name}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            {t('开班保管人：', 'Custodian: ')}
                            <UserAvatar
                              userid={selectedShiftDetail.opened_by}
                              name={selectedShiftDetail.opened_by_name}
                              size={20}
                              clickable
                            />
                          </span>
                          <span className="tabular-nums">
                            {t('期初实物：', 'Opening: ')}
                            {formatMinorDisplay(
                              selectedShiftDetail.opening_minor,
                              selectedShiftDetail.currency,
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <p className="text-[11px] text-[var(--text-3)]">
                            {selectedShiftDetail.blind_hidden
                              ? t('账面余额（盲盘隔离）', 'Book Balance (Blind)')
                              : t('当前账面余额', 'Book Balance')}
                          </p>
                          <p className="text-lg font-semibold tabular-nums text-[var(--text)]">
                            {selectedShiftDetail.blind_hidden
                              ? '••••••'
                              : formatMinorDisplay(
                                  selectedShiftDetail.book_balance_minor,
                                  selectedShiftDetail.currency,
                                )}
                          </p>
                        </div>
                        {selectedShiftDetail.status !== 'closed' ? (
                          <button
                            type="button"
                            onClick={() => {
                              const draft = selectedShiftDetail.counts?.find(
                                (c) => c.status === 'draft',
                              )
                              if (draft) {
                                setActiveCountShift(selectedShiftDetail)
                                setActiveCount(draft)
                                setCountDrawerOpen(true)
                              } else {
                                void handleStartNewCount(
                                  selectedShiftDetail,
                                  'closing',
                                )
                              }
                            }}
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--primary-soft)] px-3.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
                          >
                            <ClipboardCheck className="h-4 w-4" />
                            {t('进入盲盘', 'Blind Count')}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Entries table / mobile cards OR strict blind isolation screen */}
                {entriesBlindBlocked ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--info-soft)] text-[var(--info-text)]">
                      <EyeOff className="h-6 w-6" />
                    </div>
                    <h3 className="mt-3 text-sm font-semibold text-[var(--text)]">
                      {t('盲盘保护已启用：首轮封存前不可查阅明细金额', 'Blind Count Protection Active')}
                    </h3>
                    <p className="mt-1 max-w-md text-xs text-[var(--text-2)]">
                      {t(
                        '为防止收银端通过流水汇总反推账面余额，当前活动班在首轮盘点封存前仅允许继续登记实物现金或前往「盘点交班」录入券别并封存。',
                        'Cash entry sums are hidden from cashiers until the first blind count round is sealed.',
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('count')}
                      className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-xs font-medium text-white cb-hover-primary"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      {t('前往盘点交班', 'Go to Blind Count')}
                    </button>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    {/* Desktop table */}
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                            <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">#</th>
                            <th className="px-3 py-3 font-medium whitespace-nowrap">{t('类型', 'Kind')}</th>
                            <th className="px-3 py-3 font-medium whitespace-nowrap">{t('摘要 / 来源单号', 'Reason / Source')}</th>
                            <th className="px-3 py-3 font-medium whitespace-nowrap">{t('凭证号', 'Voucher')}</th>
                            <th className="px-3 py-3 font-medium whitespace-nowrap">{t('记账人', 'Actor')}</th>
                            <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('变动金额', 'Amount')}</th>
                            <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('实时余额', 'Running')}</th>
                            <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">{t('操作', 'Action')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--separator)]">
                          {filteredEntries.length === 0 ? (
                            <tr>
                              <td
                                colSpan={8}
                                className="px-4 py-10 text-center text-xs text-[var(--text-3)]"
                              >
                                {t('当前班次暂无现金流水', 'No cash entries in this shift')}
                              </td>
                            </tr>
                          ) : (
                            filteredEntries.map((ent) => (
                              <tr
                                key={ent.id}
                                className="cb-hover-block transition-colors"
                              >
                                <td className="py-3 pr-3 pl-4 tabular-nums text-[var(--text-3)]">
                                  {ent.seq}
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap">
                                  <EntryKindBadge kind={ent.kind} />
                                </td>
                                <td className="max-w-xs px-3 py-3">
                                  <p className="truncate font-medium text-[var(--text)]">
                                    {ent.reason || '-'}
                                  </p>
                                  {ent.source_key ? (
                                    <p className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                                      {ent.source_system} · {ent.source_key}
                                    </p>
                                  ) : null}
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                                  {ent.voucher_no || '-'}
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap">
                                  <UserAvatar
                                    userid={ent.posted_by}
                                    name={ent.posted_by_name}
                                    size={20}
                                    clickable
                                  />
                                </td>
                                <td
                                  className={`px-3 py-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                                    ent.amount_minor >= 0
                                      ? 'text-[var(--primary-text)]'
                                      : 'text-[var(--danger-text)]'
                                  }`}
                                >
                                  {ent.amount_minor > 0 ? '+' : ''}
                                  {formatMinorDisplay(ent.amount_minor, ent.currency)}
                                </td>
                                <td className="px-3 py-3 text-right font-medium tabular-nums whitespace-nowrap text-[var(--text)]">
                                  {formatMinorDisplay(
                                    ent.running_balance_minor,
                                    ent.currency,
                                  )}
                                </td>
                                <td className="py-3 pr-4 pl-3 text-right whitespace-nowrap">
                                  {ent.kind !== 'reversal' &&
                                  ent.kind !== 'adjustment' ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleRequestReversal(ent)}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-[11px] font-medium text-[var(--text-2)] cb-hover-fill hover:text-[var(--text)]"
                                    >
                                      <Undo2 className="h-3 w-3" />
                                      {t('申请反向', 'Reverse')}
                                    </button>
                                  ) : (
                                    <span className="text-[11px] text-[var(--text-4)]">
                                      {t('不可再冲', 'Final')}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile cards */}
                    <div className="divide-y divide-[var(--separator)] md:hidden">
                      {filteredEntries.length === 0 ? (
                        <div className="px-4 py-10 text-center text-xs text-[var(--text-3)]">
                          {t('当前班次暂无现金流水', 'No cash entries in this shift')}
                        </div>
                      ) : (
                        filteredEntries.map((ent) => (
                          <div key={ent.id} className="space-y-2 p-4">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-[var(--text-3)] tabular-nums">
                                  #{ent.seq}
                                </span>
                                <EntryKindBadge kind={ent.kind} />
                              </div>
                              <span
                                className={`text-sm font-semibold tabular-nums ${
                                  ent.amount_minor >= 0
                                    ? 'text-[var(--primary-text)]'
                                    : 'text-[var(--danger-text)]'
                                }`}
                              >
                                {ent.amount_minor > 0 ? '+' : ''}
                                {formatMinorDisplay(ent.amount_minor, ent.currency)}
                              </span>
                            </div>
                            <p className="text-xs font-medium text-[var(--text)]">
                              {ent.reason || ent.source_key || '-'}
                            </p>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                              <span>
                                {ent.posted_by_name} · {ent.voucher_no || ent.source_system}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="tabular-nums">
                                  {t('余 ', 'Bal ')}
                                  {formatMinorDisplay(
                                    ent.running_balance_minor,
                                    ent.currency,
                                  )}
                                </span>
                                {ent.kind !== 'reversal' &&
                                ent.kind !== 'adjustment' ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleRequestReversal(ent)}
                                    className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                                  >
                                    {t('申请反向', 'Reverse')}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </section>
            ) : null}

            {/* TAB 2: Blind Count & Handoff */}
            {tab === 'count' ? (
              <section className="space-y-4">
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {shifts.map((sh) => {
                    const isSelected = sh.id === selectedShiftDetail?.id
                    const countsList = isSelected
                      ? (selectedShiftDetail?.counts ?? [])
                      : []
                    return (
                      <div
                        key={sh.id}
                        className="cb-card-hover rounded-2xl bg-[var(--block)] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-[var(--text)]">
                                {sh.location_code} · {sh.shift_name}
                              </span>
                              <ShiftStatusBadge status={sh.status} />
                            </div>
                            <p className="mt-1 text-xs text-[var(--text-2)]">
                              {sh.location_name} · {sh.currency} ·{' '}
                              {t('开班人 ', 'Opened by ')}
                              {sh.opened_by_name}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[11px] text-[var(--text-3)]">
                              {sh.blind_hidden
                                ? t('盲盘隔离', 'Blind')
                                : t('账面余额', 'Book')}
                            </p>
                            <p className="text-sm font-semibold tabular-nums text-[var(--text)]">
                              {sh.blind_hidden
                                ? '••••••'
                                : formatMinorDisplay(
                                    sh.book_balance_minor,
                                    sh.currency,
                                  )}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              setSelectedShiftId(sh.id)
                              const detail = await api.getShift(sh.id)
                              setSelectedShiftDetail(detail)
                              const latest = detail.counts?.[0] ?? null
                              if (latest) {
                                setActiveCountShift(detail)
                                setActiveCount(latest)
                                setCountDrawerOpen(true)
                              } else if (detail.status !== 'closed') {
                                await handleStartNewCount(detail, 'closing')
                              } else {
                                await showToast(
                                  'info',
                                  t('该已关班次无待处理盘点单', 'Shift already closed'),
                                )
                              }
                            }}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            {sh.status === 'closed'
                              ? t('查看封存单', 'View Count')
                              : t('打开盲盘点钞', 'Open Blind Count')}
                          </button>

                          {sh.status !== 'closed' ? (
                            <button
                              type="button"
                              onClick={() => void handleStartNewCount(sh, 'spot_check')}
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] cb-hover-fill hover:text-[var(--text)]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              {t('中途抽盘', 'Spot Check')}
                            </button>
                          ) : null}
                        </div>

                        {countsList.length > 0 ? (
                          <div className="mt-3 divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                            {countsList.map((cnt) => (
                              <button
                                key={cnt.id}
                                type="button"
                                onClick={() => {
                                  setActiveCountShift(selectedShiftDetail)
                                  setActiveCount(cnt)
                                  setCountDrawerOpen(true)
                                }}
                                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs cb-hover-fill transition-colors"
                              >
                                <div className="min-w-0">
                                  <span className="font-medium text-[var(--text)]">
                                    {t(`第 ${cnt.round_no} 轮`, `Round ${cnt.round_no}`)}
                                  </span>
                                  <span className="ml-2 text-[var(--text-3)]">
                                    {cnt.bag_seal_no || cnt.count_type}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-2 tabular-nums">
                                  <span className="font-medium">
                                    {formatMinorDisplay(cnt.actual_minor, sh.currency)}
                                  </span>
                                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-2)]">
                                    {cnt.status}
                                  </span>
                                </div>
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              </section>
            ) : null}

            {/* TAB 3: In-Transit Transfers */}
            {tab === 'transfer' ? (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('搜索移交单号 / 封袋号 (/)', 'Search transfer / seal (/)')}
                      className="cb-input with-icon"
                    />
                  </div>
                  <AppSelect
                    variant="pill"
                    value={currencyFilter}
                    onValueChange={setCurrencyFilter}
                    options={[
                      { value: 'all', label: t('全部币种', 'All Currencies') },
                      { value: 'CNY', label: 'CNY' },
                      { value: 'USD', label: 'USD' },
                    ]}
                  />
                </div>

                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">{t('移交单号', 'Code')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('流向', 'Route')}</th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">{t('状态', 'Status')}</th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('发出', 'Sent')}</th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('已收', 'Received')}</th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('退回/损失', 'Ret / Loss')}</th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('在途余额', 'In Transit')}</th>
                          <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">{t('操作', 'Action')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredTransfers.length === 0 ? (
                          <tr>
                            <td
                              colSpan={8}
                              className="px-4 py-10 text-center text-xs text-[var(--text-3)]"
                            >
                              {t('暂无现金移交记录', 'No cash transfers')}
                            </td>
                          </tr>
                        ) : (
                          filteredTransfers.map((tr) => (
                            <tr
                              key={tr.id}
                              onClick={() => {
                                setActiveTransfer(tr)
                                setTransferDrawerOpen(true)
                              }}
                              className="cursor-pointer cb-hover-block transition-colors"
                            >
                              <td className="py-3 pr-3 pl-4 whitespace-nowrap">
                                <p className="font-semibold text-[var(--text)]">{tr.code}</p>
                                <p className="text-[11px] text-[var(--text-3)]">
                                  {tr.bag_seal_no || '-'} · {tr.currency}
                                </p>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5 font-medium">
                                  <span>{tr.source_location_code}</span>
                                  <ArrowRight className="h-3.5 w-3.5 text-[var(--text-3)]" />
                                  <span>{tr.dest_location_code}</span>
                                </div>
                              </td>
                              <td className="px-3 py-3 whitespace-nowrap">
                                <TransferStatusBadge status={tr.status} />
                              </td>
                              <td className="px-3 py-3 text-right font-medium tabular-nums whitespace-nowrap">
                                {formatMinorDisplay(tr.sent_minor, tr.currency)}
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap text-[var(--primary-text)]">
                                {formatMinorDisplay(tr.received_minor, tr.currency)}
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap text-[var(--text-2)]">
                                {formatMinorDisplay(tr.returned_minor, tr.currency)} /{' '}
                                {formatMinorDisplay(tr.loss_minor, tr.currency)}
                              </td>
                              <td className="px-3 py-3 text-right font-semibold tabular-nums whitespace-nowrap text-[var(--warning-text)]">
                                {formatMinorDisplay(tr.outstanding_minor, tr.currency)}
                              </td>
                              <td className="py-3 pr-4 pl-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setActiveTransfer(tr)
                                    setTransferDrawerOpen(true)
                                  }}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                                >
                                  {tr.outstanding_minor > 0
                                    ? t('签收 / 退回', 'Receive / Return')
                                    : t('查看轨迹', 'Details')}
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile cards */}
                  <div className="divide-y divide-[var(--separator)] md:hidden">
                    {filteredTransfers.map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => {
                          setActiveTransfer(tr)
                          setTransferDrawerOpen(true)
                        }}
                        className="block w-full space-y-2 p-4 text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">{tr.code}</span>
                          <TransferStatusBadge status={tr.status} />
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-[var(--text-2)]">
                          <span>{tr.source_location_code}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                          <span>{tr.dest_location_code}</span>
                          <span className="ml-auto font-semibold tabular-nums text-[var(--warning-text)]">
                            {t('在途 ', 'Transit ')}
                            {formatMinorDisplay(tr.outstanding_minor, tr.currency)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)] tabular-nums">
                          <span>{t('发出 ', 'Sent ')}{formatMinorDisplay(tr.sent_minor, tr.currency)}</span>
                          <span>{t('已收 ', 'Recv ')}{formatMinorDisplay(tr.received_minor, tr.currency)}</span>
                          <span>{t('退回 ', 'Ret ')}{formatMinorDisplay(tr.returned_minor, tr.currency)}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            ) : null}

            {/* TAB 4: Variance & Independent Review */}
            {tab === 'review' ? (
              <section className="space-y-4">
                {/* Pending & historical adjustments */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-3">
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {t('盘盈盘亏调整独立复核', 'Independent Variance Adjustment Review')}
                    </h2>
                    <span className="text-xs text-[var(--text-3)]">
                      {t('严格禁止申请人自批', 'Strict requester != reviewer separation')}
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {adjustments.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">
                        {t('暂无盘盈盘亏调整申请', 'No adjustment requests')}
                      </div>
                    ) : (
                      adjustments.map((adj) => (
                        <div
                          key={adj.id}
                          className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-[var(--text)]">
                                {adj.location_code} · {adj.location_name}
                              </span>
                              <ReviewStatusBadge status={adj.status} />
                              <span className="text-xs font-semibold tabular-nums text-[var(--danger-text)]">
                                {formatMinorDisplay(adj.amount_minor, adj.currency)}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--text-2)]">{adj.reason}</p>
                            <p className="text-[11px] text-[var(--text-3)]">
                              {t('申请人：', 'Requester: ')}
                              {adj.requester_name}
                              {adj.reviewer_name
                                ? ` · ${t('复核人：', 'Reviewer: ')}${adj.reviewer_name}`
                                : ''}
                            </p>
                          </div>

                          {adj.status === 'pending' ? (
                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleReviewAdjustment(adj, 'reject')
                                }
                                className="h-8 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] hover:opacity-90"
                              >
                                {t('驳回', 'Reject')}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleReviewAdjustment(adj, 'approve')
                                }
                                className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cb-hover-primary"
                              >
                                {t('批准入账', 'Approve & Post')}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Differences list */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="border-b border-[var(--separator)] px-4 py-3">
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {t('盲盘长短款差异台账', 'Cash Count Differences')}
                    </h2>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {differences.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">
                        {t('暂无盘点差异记录', 'No count differences')}
                      </div>
                    ) : (
                      differences.map((d) => (
                        <div
                          key={d.id}
                          className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold">
                                {d.location_code} · {d.location_name}
                              </span>
                              <ReviewStatusBadge status={d.status} />
                            </div>
                            <p className="text-xs text-[var(--text-2)]">
                              {d.reason || d.evidence_note}
                            </p>
                            <div className="flex flex-wrap gap-x-3 text-[11px] text-[var(--text-3)] tabular-nums">
                              <span>{t('应有 ', 'Exp ')}{formatMinorDisplay(d.expected_minor, d.currency)}</span>
                              <span>{t('实盘 ', 'Act ')}{formatMinorDisplay(d.actual_minor, d.currency)}</span>
                              <span className="font-semibold text-[var(--danger-text)]">
                                {t('差异 ', 'Diff ')}{formatMinorDisplay(d.difference_minor, d.currency)}
                              </span>
                            </div>
                          </div>
                          {d.status === 'open' ? (
                            <button
                              type="button"
                              onClick={() => void handleRequestAdjustment(d)}
                              className="h-8 shrink-0 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                            >
                              {t('提交调整申请', 'Request Adjustment')}
                            </button>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Entry Reversals */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="border-b border-[var(--separator)] px-4 py-3">
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {t('错账反向申请复核', 'Entry Reversal Review')}
                    </h2>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {reversals.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">
                        {t('暂无错账反向申请', 'No reversal requests')}
                      </div>
                    ) : (
                      reversals.map((rev) => (
                        <div
                          key={rev.id}
                          className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold">
                                {rev.location_code} · {rev.original_entry_id}
                              </span>
                              <ReviewStatusBadge status={rev.status} />
                              <span className="text-xs font-semibold tabular-nums">
                                {formatMinorDisplay(rev.amount_minor, rev.currency)}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--text-2)]">{rev.reason}</p>
                            <p className="text-[11px] text-[var(--text-3)]">
                              {t('申请人：', 'Requester: ')}
                              {rev.requester_name}
                            </p>
                          </div>
                          {rev.status === 'pending' ? (
                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleReviewReversal(rev, 'reject')
                                }
                                className="h-8 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                              >
                                {t('驳回', 'Reject')}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleReviewReversal(rev, 'approve')
                                }
                                className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cb-hover-primary"
                              >
                                {t('批准冲正', 'Approve')}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>
            ) : null}

            {/* TAB 5: Daily Reports, Locations & Audit */}
            {tab === 'report' ? (
              <section className="space-y-4">
                {/* Currency-segregated Daily Cash Report */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3">
                    <div>
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('分币种现金日报（严格禁止跨币种净额）', 'Currency-Segregated Daily Cash Report')}
                      </h2>
                      <p className="text-[11px] text-[var(--text-3)]">
                        {t('各币种独立汇总在手现金、在途现金与物理现金总计', 'Independent totals per currency with zero cross-currency netting')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleExportReport('daily_report')}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] cb-hover-fill"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t('导出日报 CSV', 'Export CSV')}
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap">{t('币种', 'Currency')}</th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('钱箱/库位数', 'Locations')}</th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('在手余额', 'On Hand')}</th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('在途移交', 'In Transit')}</th>
                          <th className="px-3 py-3 text-right font-medium whitespace-nowrap">{t('总实物现金', 'Total Physical')}</th>
                          <th className="py-3 pr-4 pl-3 text-right font-medium whitespace-nowrap">{t('未决差异', 'Open Variance')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {(metrics?.by_currency ?? []).map((cm) => (
                          <tr key={cm.currency} className="cb-hover-block">
                            <td className="py-3 pr-3 pl-4 font-semibold whitespace-nowrap">
                              {cm.currency}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                              {cm.locations_count}
                            </td>
                            <td className="px-3 py-3 text-right font-medium tabular-nums whitespace-nowrap">
                              {cm.blind_hidden_locations > 0
                                ? t('盲盘隐藏', 'Blind Hidden')
                                : formatMinorDisplay(cm.on_hand_minor, cm.currency)}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap text-[var(--warning-text)]">
                              {formatMinorDisplay(cm.in_transit_minor, cm.currency)}
                            </td>
                            <td className="px-3 py-3 text-right font-semibold tabular-nums whitespace-nowrap text-[var(--primary-text)]">
                              {cm.blind_hidden_locations > 0
                                ? t('盲盘隐藏', 'Blind Hidden')
                                : formatMinorDisplay(cm.total_physical_minor, cm.currency)}
                            </td>
                            <td className="py-3 pr-4 pl-3 text-right tabular-nums whitespace-nowrap text-[var(--danger-text)]">
                              {formatMinorDisplay(cm.open_difference_minor, cm.currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Cash Locations & Integrity Rebuild Check */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between border-b border-[var(--separator)] px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Settings2 className="h-4 w-4 text-[var(--text-2)]" />
                      <h2 className="text-sm font-semibold text-[var(--text)]">
                        {t('钱箱位置与余额一致性核验', 'Cash Locations & Balance Integrity')}
                      </h2>
                    </div>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {locations.map((loc) => (
                      <div
                        key={loc.id}
                        className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--text)]">
                              {loc.code} · {loc.name}
                            </span>
                            <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                              {loc.currency} · {loc.location_type}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                            {loc.site_name} · {t('保管人：', 'Custodian: ')}
                            {loc.custodian_name}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-semibold tabular-nums">
                            {loc.blind_hidden
                              ? '••••••'
                              : formatMinorDisplay(loc.balance_minor, loc.currency)}
                          </span>
                          {me?.can_supervise ? (
                            <button
                              type="button"
                              onClick={() => void handleRebuildBalance(loc)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] cb-hover-fill hover:text-[var(--text)]"
                            >
                              <ShieldCheck className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                              {t('重算核验', 'Verify Cache')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Audit Trail */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="border-b border-[var(--separator)] px-4 py-3">
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {t('追加写审计日志', 'Append-Only Audit Log')}
                    </h2>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {audits.slice(0, 12).map((aud) => (
                      <div
                        key={aud.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-[var(--text)]">
                            {aud.actor_name}
                          </span>
                          <span className="mx-1.5 rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                            {aud.action}
                          </span>
                          <span className="text-[var(--text-2)]">
                            {aud.reason || aud.target_id}
                          </span>
                        </div>
                        <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-3)]">
                          {aud.created_at.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        )}
      </main>

      {/* Four independent React.lazy drawers, each inside its OWN <Suspense> boundary */}
      <Suspense fallback={null}>
        <EntryFormDrawer
          open={entryDrawerOpen}
          mode={entryDrawerMode}
          activeShifts={activeShifts}
          closedShifts={closedShifts}
          defaultShiftId={selectedShiftId}
          onClose={() => setEntryDrawerOpen(false)}
          onSuccess={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <BlindCountDrawer
          open={countDrawerOpen}
          shift={activeCountShift}
          count={activeCount}
          denominations={denominations}
          me={me}
          onClose={() => setCountDrawerOpen(false)}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <TransferFormDrawer
          open={transferDrawerOpen}
          transfer={activeTransfer}
          locations={locations}
          me={me}
          onClose={() => setTransferDrawerOpen(false)}
          onChanged={() => void loadAll()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ShiftOpenAndLocationDrawer
          open={openShiftDrawerOpen}
          mode={openShiftDrawerMode}
          locations={locations}
          onClose={() => setOpenShiftDrawerOpen(false)}
          onSuccess={() => void loadAll()}
        />
      </Suspense>
    </div>
  )
}
