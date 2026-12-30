import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bookmark,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CopyPlus,
  Download,
  FileSpreadsheet,
  Moon,
  Plus,
  RotateCcw,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { api, ApiError } from '@/lib/api'
import {
  hostConfirm,
  hostToast,
  initHostBridge,
  isHostEnvironment,
} from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AttendanceRecord,
  AuthUser,
  AvailabilityRecord,
  CoverageRuleRecord,
  DashboardResponse,
  EmployeeRecord,
  QualificationRecord,
  ReportSummary,
  RosterDetailResponse,
  RosterRecord,
  SavedViewRecord,
  ShiftAssignmentRecord,
  ShiftTemplateRecord,
  StoreRecord,
  SwapRequestRecord,
} from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import {
  attendanceStatusTone,
  CountBadge,
  PrimaryButton,
  rosterStatusTone,
  SecondaryButton,
  StatusPill,
  swapStatusTone,
} from '@/components/CommonUI'
import type { RosterDrawerMode } from '@/components/PublishRosterDrawer'
import type { StaffDrawerMode } from '@/components/StaffCsvDrawer'

// Each lazy drawer is mounted inside its own independent <Suspense> (UI_GUIDELINES §4.3)
const AssignShiftDrawer = lazy(() => import('@/components/AssignShiftDrawer'))
const PublishRosterDrawer = lazy(
  () => import('@/components/PublishRosterDrawer'),
)
const SwapDrawer = lazy(() => import('@/components/SwapDrawer'))
const AttendanceDrawer = lazy(() => import('@/components/AttendanceDrawer'))
const StaffCsvDrawer = lazy(() => import('@/components/StaffCsvDrawer'))
const SettingsDrawer = lazy(() => import('@/components/SettingsDrawer'))

type PrimaryTab = 'roster' | 'swaps' | 'attendance' | 'staff' | 'reports'

function addDays(ymd: string, delta: number): string {
  const parts = ymd.split('-').map(Number)
  if (parts.length !== 3) return ymd
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta))
  const y = dt.getUTCFullYear()
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const d = String(dt.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function weekDays(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
}

function BrandMark() {
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#0F8B7D]">
      <svg
        viewBox="0 0 128 128"
        className="h-5 w-5"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="22" y="28" width="84" height="78" rx="14" />
        <path d="M44 18v18" />
        <path d="M84 18v18" />
        <path d="M22 52h84" />
        <rect x="38" y="66" width="20" height="14" rx="4" fill="#FFFFFF" stroke="none" />
        <rect x="70" y="66" width="20" height="14" rx="4" />
        <path d="M38 92h26" />
        <circle cx="80" cy="92" r="4" fill="#FFFFFF" stroke="none" />
      </svg>
    </span>
  )
}

export default function App() {
  const { lang, setLang, t } = useI18n()
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [tab, setTab] = useState<PrimaryTab>('roster')

  // Core data
  const [user, setUser] = useState<AuthUser | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [authError, setAuthError] = useState('')
  const [stores, setStores] = useState<StoreRecord[]>([])
  const [rosters, setRosters] = useState<RosterRecord[]>([])
  const [rosterDetail, setRosterDetail] = useState<RosterDetailResponse | null>(
    null,
  )
  const [employees, setEmployees] = useState<EmployeeRecord[]>([])
  const [qualifications, setQualifications] = useState<QualificationRecord[]>(
    [],
  )
  const [availability, setAvailability] = useState<AvailabilityRecord[]>([])
  const [templates, setTemplates] = useState<ShiftTemplateRecord[]>([])
  const [rules, setRules] = useState<CoverageRuleRecord[]>([])
  const [swaps, setSwaps] = useState<SwapRequestRecord[]>([])
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([])
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null)
  const [reports, setReports] = useState<ReportSummary | null>(null)
  const [savedViews, setSavedViews] = useState<SavedViewRecord[]>([])

  // Filters
  const [storeFilter, setStoreFilter] = useState<string>('all')
  const [selectedRosterId, setSelectedRosterId] = useState<string>('')
  const [positionFilter, setPositionFilter] = useState<string>('all')
  const [swapStatusFilter, setSwapStatusFilter] = useState<string>('all')
  const [attStatusFilter, setAttStatusFilter] = useState<string>('all')
  const [attDateFilter, setAttDateFilter] = useState<string>('')
  const [staffSubTab, setStaffSubTab] = useState<
    'employees' | 'qualifications' | 'availability'
  >('employees')
  const [mobileDayIdx, setMobileDayIdx] = useState<number>(0)

  // Drag state (desktop draft matrix)
  const [dragAssignmentId, setDragAssignmentId] = useState<string | null>(null)
  const [dragOverDate, setDragOverDate] = useState<string | null>(null)

  // Drawer states
  const [assignDrawer, setAssignDrawer] = useState<{
    open: boolean
    date?: string
  }>({ open: false })
  const [rosterDrawer, setRosterDrawer] = useState<{
    open: boolean
    mode: RosterDrawerMode
  }>({ open: false, mode: 'create' })
  const [swapDrawerOpen, setSwapDrawerOpen] = useState(false)
  const [attendanceDrawerOpen, setAttendanceDrawerOpen] = useState(false)
  const [staffDrawer, setStaffDrawer] = useState<{
    open: boolean
    mode: StaffDrawerMode
  }>({ open: false, mode: 'employee' })
  const [settingsOpen, setSettingsOpen] = useState(false)

  // Initialize host bridge
  useEffect(() => {
    const off = initHostBridge({
      onTheme: (next) => setTheme(next),
      onLang: (next) => setLang(next),
    })
    return off
  }, [setLang])

  const loadAll = useCallback(
    async (preferRosterId?: string) => {
      try {
        const meRes = await api.me()
        setUser(meRes.user)
        setAuthError('')

        const effStore = storeFilter === 'all' ? '' : storeFilter
        const [
          storesRes,
          rostersRes,
          empsRes,
          qualsRes,
          availRes,
          tplRes,
          covRes,
          swapsRes,
          attRes,
          dashRes,
          viewsRes,
        ] = await Promise.all([
          api.listStores(),
          api.listRosters({ storeId: effStore }),
          api.listEmployees({ storeId: effStore }),
          api.listQualifications({ storeId: effStore }),
          api.listAvailability({ storeId: effStore }),
          api.listTemplates(effStore),
          api.getCoverage({ storeId: effStore }),
          api.listSwaps({ storeId: effStore }),
          api.listAttendance({ storeId: effStore }),
          api.dashboard(effStore),
          api.listViews().catch(() => ({ views: [] })),
        ])

        setStores(storesRes.stores)
        setRosters(rostersRes.rosters)
        setEmployees(empsRes.employees)
        setQualifications(qualsRes.qualifications)
        setAvailability(availRes.availability)
        setTemplates(tplRes.templates)
        setRules(covRes.rules)
        setSwaps(swapsRes.swapRequests)
        setAttendance(attRes.attendance)
        setDashboard(dashRes)
        setSavedViews(viewsRes.views)
        if (dashRes.reports) setReports(dashRes.reports)

        const targetRid =
          preferRosterId ||
          (rostersRes.rosters.some((r) => r.id === selectedRosterId)
            ? selectedRosterId
            : rostersRes.rosters[0]?.id || '')
        setSelectedRosterId(targetRid)

        if (targetRid) {
          const detail = await api.getRosterDetail(targetRid, {
            position: positionFilter === 'all' ? '' : positionFilter,
          })
          setRosterDetail(detail)
          if (meRes.user.canApproveSwap || meRes.user.canAudit) {
            const rep = await api
              .getReports({ storeId: detail.roster.storeId, rosterId: targetRid })
              .catch(() => null)
            if (rep) setReports(rep)
          }
        } else {
          setRosterDetail(null)
        }
        setHasLoaded(true)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthError(err.message)
        } else {
          await hostToast(
            'error',
            err instanceof ApiError ? err.message : String(err),
          )
        }
        setHasLoaded(true)
      }
    },
    [storeFilter, selectedRosterId, positionFilter],
  )

  useEffect(() => {
    loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeFilter, positionFilter])

  const selectRoster = async (rid: string) => {
    setSelectedRosterId(rid)
    setMobileDayIdx(0)
    if (!rid) {
      setRosterDetail(null)
      return
    }
    try {
      const detail = await api.getRosterDetail(rid, {
        position: positionFilter === 'all' ? '' : positionFilter,
      })
      setRosterDetail(detail)
      if (user?.canApproveSwap || user?.canAudit) {
        const rep = await api
          .getReports({ storeId: detail.roster.storeId, rosterId: rid })
          .catch(() => null)
        if (rep) setReports(rep)
      }
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const days = useMemo(
    () =>
      rosterDetail
        ? weekDays(rosterDetail.roster.weekStart)
        : weekDays('2026-05-04'),
    [rosterDetail],
  )

  const dayNames = useMemo(
    () => [t('mon'), t('tue'), t('wed'), t('thu'), t('fri'), t('sat'), t('sun')],
    [t],
  )

  const rosterStatusLabel = (s: string) => {
    switch (s) {
      case 'draft':
        return t('statusDraft')
      case 'review':
        return t('statusReview')
      case 'published':
        return t('statusPublished')
      case 'active':
        return t('statusActive')
      case 'closed':
        return t('statusClosed')
      default:
        return s
    }
  }

  const swapStatusLabel = (s: string) => {
    switch (s) {
      case 'requested':
        return t('swapRequested')
      case 'accepted':
        return t('swapAccepted')
      case 'approved':
        return t('swapApproved')
      case 'applied':
        return t('swapApplied')
      case 'rejected':
        return t('swapRejected')
      default:
        return s
    }
  }

  const attStatusLabel = (s: string) => {
    switch (s) {
      case 'present':
        return t('attPresent')
      case 'late':
        return t('attLate')
      case 'early_leave':
        return t('attEarlyLeave')
      case 'absent':
        return t('attAbsent')
      case 'replaced':
        return t('attReplaced')
      default:
        return s
    }
  }

  // Actions
  const handleDeleteAssignment = async (asg: ShiftAssignmentRecord) => {
    if (!rosterDetail) return
    const ok = await hostConfirm({
      title: lang === 'en' ? 'Remove Shift' : '移除班次',
      content:
        lang === 'en'
          ? `Remove ${asg.employeeName}'s shift on ${asg.workDate} (${asg.startTime}-${asg.endTime})?`
          : `确认从草稿中移除 ${asg.employeeName} 在 ${asg.workDate}（${asg.startTime}-${asg.endTime}）的班次吗？`,
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteAssignment(rosterDetail.roster.id, asg.id)
      await hostToast('success', lang === 'en' ? 'Shift removed' : '班次已移除')
      await loadAll(rosterDetail.roster.id)
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const handleDropOnDate = async (targetDate: string) => {
    const srcId = dragAssignmentId
    setDragAssignmentId(null)
    setDragOverDate(null)
    if (!srcId || !rosterDetail) return
    if (
      rosterDetail.roster.status !== 'draft' &&
      rosterDetail.roster.status !== 'review'
    ) {
      await hostToast('warning', t('immutableHint'))
      return
    }
    const src = rosterDetail.assignments.find((a) => a.id === srcId)
    if (!src || src.workDate === targetDate) return
    // Real-time conflict check without overwriting: try creating on target date first
    try {
      await api.addAssignment(rosterDetail.roster.id, {
        employeeId: src.employeeId,
        position: src.position,
        shiftTemplateId: src.shiftTemplateId,
        workDate: targetDate,
        startTime: src.startTime,
        endTime: src.endTime,
        breakMinutes: src.breakMinutes,
        isTempCover: src.isTempCover,
        notes: src.notes,
      })
      await api.deleteAssignment(rosterDetail.roster.id, src.id)
      await hostToast(
        'success',
        lang === 'en'
          ? `Moved ${src.employeeName} to ${targetDate}`
          : `已将 ${src.employeeName} 调整至 ${targetDate}`,
      )
      await loadAll(rosterDetail.roster.id)
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const handleCreateNewVersion = async () => {
    if (!rosterDetail) return
    const ok = await hostConfirm({
      title: t('newVersion'),
      content:
        lang === 'en'
          ? `Create draft v${rosterDetail.roster.version + 1} from ${rosterDetail.roster.weekStart} v${rosterDetail.roster.version}? The published snapshot remains unchanged.`
          : `确认基于 ${rosterDetail.roster.weekStart} v${rosterDetail.roster.version} 生成新草稿版本吗？原已发布快照将完整保留。`,
    })
    if (!ok) return
    try {
      const next = await api.createRosterNewVersion(rosterDetail.roster.id)
      await hostToast(
        'success',
        lang === 'en'
          ? `Created draft v${next.version}`
          : `已生成新版本草稿 v${next.version}`,
      )
      await loadAll(next.id)
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const handleExportCsv = async () => {
    try {
      const res = await api.getExportShortlink({
        storeId:
          rosterDetail?.roster.storeId ||
          (storeFilter === 'all' ? '' : storeFilter),
        rosterId: rosterDetail?.roster.id || '',
      })
      window.open(res.url, '_blank', 'noopener')
      await hostToast(
        'success',
        lang === 'en'
          ? 'Exporting handoff CSV with timezone & leading zeros'
          : '正在导出交接班与工时 CSV（含时区口径与工号前导零）',
      )
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const handleSaveCurrentView = async () => {
    const name =
      lang === 'en'
        ? `View ${storeFilter === 'all' ? 'All' : storeFilter} · ${positionFilter}`
        : `视图：${stores.find((s) => s.id === storeFilter)?.name || '全部门店'} · ${positionFilter === 'all' ? '全岗位' : positionFilter}`
    try {
      await api.createView({
        name,
        entityType: 'roster',
        filterJson: JSON.stringify({
          storeFilter,
          positionFilter,
        }),
      })
      await hostToast(
        'success',
        lang === 'en' ? 'View saved' : '筛选视图已保存',
      )
      await loadAll(rosterDetail?.roster.id)
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const handleAcceptSwap = async (sw: SwapRequestRecord) => {
    const ok = await hostConfirm({
      title: t('btnAccept'),
      content:
        lang === 'en'
          ? `Accept shift swap with ${sw.requesterName}? Changes will take effect only after supervisor approval.`
          : `确认同意与 ${sw.requesterName} 的换班申请吗？同意后仍需主管批准方正式生效。`,
    })
    if (!ok) return
    try {
      await api.acceptSwap(sw.id)
      await hostToast(
        'success',
        lang === 'en'
          ? 'Accepted — awaiting supervisor approval'
          : '已确认同意换班，等待主管批准后生效',
      )
      await loadAll(rosterDetail?.roster.id)
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const handleApproveSwap = async (sw: SwapRequestRecord) => {
    const ok = await hostConfirm({
      title: t('btnApprove'),
      content:
        lang === 'en'
          ? `Approve and immediately apply swap ${sw.requesterName} ⇄ ${sw.targetName}?`
          : `确认批准 ${sw.requesterName} ⇄ ${sw.targetName} 的换班并立即更新排班表吗？`,
    })
    if (!ok) return
    try {
      await api.approveSwap(sw.id)
      await hostToast(
        'success',
        lang === 'en' ? 'Swap approved and applied' : '换班已批准并正式生效',
      )
      await loadAll(rosterDetail?.roster.id)
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const handleRejectSwap = async (sw: SwapRequestRecord) => {
    const ok = await hostConfirm({
      title: t('btnReject'),
      content:
        lang === 'en'
          ? `Reject swap request from ${sw.requesterName}?`
          : `确认驳回 ${sw.requesterName} 的换班申请吗？`,
      danger: true,
    })
    if (!ok) return
    try {
      await api.rejectSwap(
        sw.id,
        lang === 'en' ? 'Rejected by reviewer' : '审批人驳回',
      )
      await hostToast('info', lang === 'en' ? 'Swap rejected' : '换班已驳回')
      await loadAll(rosterDetail?.roster.id)
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  const handleResignEmployee = async (emp: EmployeeRecord) => {
    const ok = await hostConfirm({
      title: lang === 'en' ? 'Mark Resigned' : '离职停权',
      content:
        lang === 'en'
          ? `Mark ${emp.name} (${emp.empCode}) as resigned? Future shift access will be revoked while historical snapshots remain preserved.`
          : `确认将 ${emp.name}（${emp.empCode}）标记为离职吗？系统将撤销其未来排班权限并完整保留历史快照。`,
      danger: true,
    })
    if (!ok) return
    try {
      await api.resignEmployee(emp.id)
      await hostToast(
        'success',
        lang === 'en' ? 'Employee marked resigned' : '已办理离职停权',
      )
      await loadAll(rosterDetail?.roster.id)
    } catch (err) {
      await hostToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    }
  }

  // Filtered collections
  const filteredSwaps = useMemo(
    () =>
      swaps.filter(
        (s) => swapStatusFilter === 'all' || s.status === swapStatusFilter,
      ),
    [swaps, swapStatusFilter],
  )

  const filteredAttendance = useMemo(
    () =>
      attendance.filter((a) => {
        if (attStatusFilter !== 'all' && a.status !== attStatusFilter)
          return false
        if (attDateFilter && a.workDate !== attDateFilter) return false
        return true
      }),
    [attendance, attStatusFilter, attDateFilter],
  )

  const isDraftEditable =
    rosterDetail !== null &&
    (rosterDetail.roster.status === 'draft' ||
      rosterDetail.roster.status === 'review') &&
    Boolean(user?.canManage)

  const hasActiveFilters = storeFilter !== 'all' || positionFilter !== 'all'

  const tabsList: Array<{
    key: PrimaryTab
    label: string
    icon: React.ReactNode
    badge?: number
  }> = [
    {
      key: 'roster',
      label: t('tabRoster'),
      icon: <CalendarDays className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      key: 'swaps',
      label: t('tabSwaps'),
      icon: <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />,
      badge: dashboard?.pendingSwapCount ?? 0,
    },
    {
      key: 'attendance',
      label: t('tabAttendance'),
      icon: <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      key: 'staff',
      label: t('tabStaff'),
      icon: <Users className="h-3.5 w-3.5 shrink-0" />,
      badge: dashboard?.expiredQualificationCount ?? 0,
    },
    {
      key: 'reports',
      label: t('tabReports'),
      icon: <BarChart3 className="h-3.5 w-3.5 shrink-0" />,
    },
  ]

  const isStaffOnly = Boolean(
    user && !user.canApproveSwap && !user.canAudit && !user.canManage,
  )

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {!isHostEnvironment() ? (
        <Toaster
          theme={theme}
          position="top-center"
          richColors
          closeButton={false}
        />
      ) : null}

      {/* Top Header (transparent, aligned with host capsule) */}
      <header className="sh-app-header">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandMark />
          <span className="truncate text-[15px] font-semibold leading-none tracking-tight text-[var(--text)]">
            {t('appName')}
          </span>
        </div>

        {/* Desktop primary segmented tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
        <nav
          aria-label="Primary"
          className="hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5"
        >
          {tabsList.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                {item.icon}
                <span className="leading-none">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <CountBadge
                    count={item.badge}
                    tone={item.key === 'swaps' ? 'primary' : 'danger'}
                  />
                ) : null}
              </button>
            )
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {user?.canManage || user?.canApproveSwap || user?.canAudit ? (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label={t('settings')}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] transition-colors whitespace-nowrap select-none"
            >
              <Settings2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline leading-none">
                {t('settings')}
              </span>
              {(dashboard?.outboxFailedCount ?? 0) > 0 ? (
                <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--danger)]" />
              ) : null}
            </button>
          ) : null}

          {tab === 'roster' && user?.canManage ? (
            <button
              type="button"
              onClick={() => setRosterDrawer({ open: true, mode: 'create' })}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline leading-none">
                {t('newRoster')}
              </span>
            </button>
          ) : tab === 'swaps' ? (
            <button
              type="button"
              onClick={() => setSwapDrawerOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] transition-colors whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline leading-none">
                {t('requestSwap')}
              </span>
            </button>
          ) : tab === 'attendance' ? (
            <button
              type="button"
              onClick={() => setAttendanceDrawerOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)] transition-colors whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline leading-none">
                {t('confirmAttendance')}
              </span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile Primary Tab Bar (mutually exclusive with desktop nav) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex w-full overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 sh-no-scrollbar">
          {tabsList.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 flex-1 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                }
              >
                <span className="leading-none">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <CountBadge
                    count={item.badge}
                    tone={item.key === 'swaps' ? 'primary' : 'danger'}
                  />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {authError ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
            <AlertTriangle className="mx-auto h-8 w-8 text-[var(--warning-text)]" />
            <p className="mt-2 text-sm font-medium">{authError}</p>
          </div>
        ) : !hasLoaded ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-2xl bg-[var(--block)] p-4"
              />
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {isStaffOnly ? (
              <div className="flex items-center gap-2 rounded-xl bg-[var(--info-soft)] px-3.5 py-2 text-xs text-[var(--info-text)]">
                <UserCheck className="h-4 w-4 shrink-0" />
                <span>{t('staffIsolationHint')}</span>
              </div>
            ) : null}

            {/* ================ TAB 1: ROSTER ================ */}
            {tab === 'roster' ? (
              <>
                {/* KPI Cards */}
                <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
                  <div className="sh-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('kpiCoverage')}
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      <span className="text-xl font-semibold tabular-nums text-[var(--primary-text)] md:text-2xl">
                        {reports?.coverageRatePct ?? 100}%
                      </span>
                      <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                        ({reports?.coverageNumerator ?? 0}/
                        {reports?.coverageDenominator ?? 0})
                      </span>
                    </div>
                  </div>

                  <div className="sh-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('kpiAssignments')}
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      <span className="text-xl font-semibold tabular-nums md:text-2xl">
                        {rosterDetail?.assignments.length ?? 0}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)]">
                        {rosterDetail?.roster.timezone || 'Asia/Shanghai'}
                      </span>
                    </div>
                  </div>

                  <div className="sh-card-hover rounded-2xl bg-[var(--block)] p-3.5 md:p-4">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('kpiGaps')}
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      <span
                        className={`text-xl font-semibold tabular-nums md:text-2xl ${
                          (rosterDetail?.publishCheck.gapCount ?? 0) > 0
                            ? 'text-[var(--warning-text)]'
                            : 'text-[var(--primary-text)]'
                        }`}
                      >
                        {rosterDetail?.publishCheck.gapCount ?? 0}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)]">
                        {rosterDetail?.roster.gapConfirmed
                          ? lang === 'en'
                            ? 'Confirmed'
                            : '已确认放行'
                          : lang === 'en'
                            ? 'Open slots'
                            : '缺口人次'}
                      </span>
                    </div>
                  </div>

                  <div
                    onClick={() => setTab('swaps')}
                    className="sh-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-3.5 md:p-4"
                  >
                    <div className="text-xs text-[var(--text-3)]">
                      {t('kpiPendingSwaps')}
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      <span className="text-xl font-semibold tabular-nums text-[var(--info-text)] md:text-2xl">
                        {dashboard?.pendingSwapCount ?? 0}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)]">
                        {lang === 'en'
                          ? `${dashboard?.awaitingSupervisorApproveCount ?? 0} awaiting mgr`
                          : `${dashboard?.awaitingSupervisorApproveCount ?? 0} 待主管批`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Filter & Action Toolbar */}
                <div className="flex flex-wrap items-center gap-2">
                  <AppSelect
                    variant="pill"
                    value={storeFilter}
                    onValueChange={setStoreFilter}
                    options={[
                      { value: 'all', label: t('allStores') },
                      ...stores.map((s) => ({
                        value: s.id,
                        label: s.name,
                      })),
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={selectedRosterId}
                    onValueChange={selectRoster}
                    placeholder={lang === 'en' ? 'Select week' : '选择排班周'}
                    options={rosters.map((r) => ({
                      value: r.id,
                      label: `${r.storeName} · ${r.weekStart} v${r.version} (${rosterStatusLabel(r.status)})`,
                    }))}
                  />
                  <AppSelect
                    variant="pill"
                    value={positionFilter}
                    onValueChange={setPositionFilter}
                    options={[
                      { value: 'all', label: t('allPositions') },
                      { value: '收银', label: '收银' },
                      { value: '服务台', label: '服务台' },
                      { value: '夜班补货', label: '夜班补货' },
                    ]}
                  />
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={() => {
                        setStoreFilter('all')
                        setPositionFilter('all')
                      }}
                      className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs text-[var(--text-2)] sh-hover-block hover:text-[var(--text)]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      {t('reset')}
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={handleSaveCurrentView}
                    className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs text-[var(--text-2)] sh-hover-block hover:text-[var(--text)]"
                  >
                    <Bookmark className="h-3 w-3" />
                    <span className="hidden sm:inline">{t('saveView')}</span>
                  </button>

                  {savedViews.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        try {
                          const parsed = JSON.parse(v.filterJson) as {
                            storeFilter?: string
                            positionFilter?: string
                          }
                          if (parsed.storeFilter)
                            setStoreFilter(parsed.storeFilter)
                          if (parsed.positionFilter)
                            setPositionFilter(parsed.positionFilter)
                        } catch {
                          // ignore
                        }
                      }}
                      className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                    >
                      <span>{v.name}</span>
                    </button>
                  ))}
                </div>

                {/* Active Roster Header Banner + Actions */}
                {rosterDetail ? (
                  <div className="rounded-2xl bg-[var(--block)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[15px] font-semibold text-[var(--text)]">
                            {rosterDetail.roster.storeName} ·{' '}
                            {rosterDetail.roster.weekStart}{' '}
                            <span className="tabular-nums text-[var(--text-2)]">
                              v{rosterDetail.roster.version}
                            </span>
                          </h3>
                          <StatusPill
                            label={rosterStatusLabel(rosterDetail.roster.status)}
                            tone={rosterStatusTone(rosterDetail.roster.status)}
                          />
                          {rosterDetail.roster.gapConfirmed ? (
                            <StatusPill
                              label={
                                lang === 'en'
                                  ? 'Gap Confirmed'
                                  : '带缺口确认发布'
                              }
                              tone="warning"
                            />
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-[var(--text-3)]">
                          {rosterDetail.roster.notes ||
                            `${rosterDetail.roster.timezone}`}
                          {rosterDetail.versions.length > 1
                            ? ` · ${lang === 'en' ? 'Versions' : '历史版本'}: ${rosterDetail.versions.map((v) => `v${v.version}(${rosterStatusLabel(v.status)})`).join(' / ')}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isDraftEditable ? (
                          <>
                            <SecondaryButton
                              size="sm"
                              onClick={() =>
                                setRosterDrawer({ open: true, mode: 'preview' })
                              }
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              {t('aiPreview')}
                            </SecondaryButton>
                            <SecondaryButton
                              size="sm"
                              onClick={() => setAssignDrawer({ open: true })}
                            >
                              <Plus className="h-3.5 w-3.5" />
                              {t('addShift')}
                            </SecondaryButton>
                            <PrimaryButton
                              size="sm"
                              onClick={() =>
                                setRosterDrawer({ open: true, mode: 'publish' })
                              }
                            >
                              <Send className="h-3.5 w-3.5" />
                              {t('publishRoster')}
                            </PrimaryButton>
                          </>
                        ) : user?.canManage ? (
                          <SecondaryButton
                            size="sm"
                            onClick={handleCreateNewVersion}
                          >
                            <CopyPlus className="h-3.5 w-3.5" />
                            {t('newVersion')}
                          </SecondaryButton>
                        ) : null}

                        {user?.canApproveSwap || user?.canAudit ? (
                          <SecondaryButton size="sm" onClick={handleExportCsv}>
                            <Download className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">
                              {t('exportCsv')}
                            </span>
                          </SecondaryButton>
                        ) : null}
                      </div>
                    </div>

                    {!isDraftEditable && user?.canManage ? (
                      <div className="mt-3 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-2)]">
                        {t('immutableHint')}
                      </div>
                    ) : null}

                    {/* Desktop 7-Day Schedule Matrix (drag-and-drop in draft mode) */}
                    <div className="mt-4 hidden md:block">
                      <div className="min-w-0 overflow-x-auto">
                        <div className="grid min-w-[840px] grid-cols-7 gap-2">
                          {days.map((dateStr, idx) => {
                            const dayShifts = rosterDetail.assignments.filter(
                              (a) => a.workDate === dateStr,
                            )
                            const dayCov =
                              rosterDetail.publishCheck.coverage.filter(
                                (c) => c.workDate === dateStr,
                              )
                            const dayGap = dayCov.reduce(
                              (acc, c) => acc + c.gap,
                              0,
                            )
                            const isDropTarget = dragOverDate === dateStr

                            return (
                              <div
                                key={dateStr}
                                onDragOver={(e) => {
                                  if (!isDraftEditable) return
                                  e.preventDefault()
                                  setDragOverDate(dateStr)
                                }}
                                onDragLeave={() => {
                                  if (dragOverDate === dateStr)
                                    setDragOverDate(null)
                                }}
                                onDrop={(e) => {
                                  e.preventDefault()
                                  handleDropOnDate(dateStr)
                                }}
                                className={`flex min-h-[260px] flex-col rounded-xl bg-[var(--block-2)] p-2.5 transition-shadow ${
                                  isDropTarget
                                    ? 'ring-2 ring-inset ring-[var(--brand)]'
                                    : ''
                                }`}
                              >
                                <div className="mb-2 flex items-center justify-between gap-1">
                                  <div>
                                    <div className="text-xs font-semibold text-[var(--text)]">
                                      {dayNames[idx]}
                                    </div>
                                    <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                                      {dateStr.slice(5)}
                                    </div>
                                  </div>
                                  {dayGap > 0 ? (
                                    <StatusPill
                                      label={
                                        lang === 'en'
                                          ? `-${dayGap}`
                                          : `缺${dayGap}`
                                      }
                                      tone="warning"
                                    />
                                  ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                                  )}
                                </div>

                                <div className="flex-1 space-y-2">
                                  {dayShifts.map((asg) => (
                                    <div
                                      key={asg.id}
                                      draggable={isDraftEditable}
                                      onDragStart={() =>
                                        setDragAssignmentId(asg.id)
                                      }
                                      onDragEnd={() => {
                                        setDragAssignmentId(null)
                                        setDragOverDate(null)
                                      }}
                                      className={`group rounded-lg bg-[var(--block)] p-2 text-xs transition-shadow ${
                                        isDraftEditable
                                          ? 'cursor-grab active:cursor-grabbing sh-card-hover'
                                          : ''
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="truncate font-semibold text-[var(--text)]">
                                          {asg.employeeName}
                                        </span>
                                        {isDraftEditable ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleDeleteAssignment(asg)
                                            }
                                            aria-label={t('btnDelete')}
                                            className="opacity-0 invisible group-hover:opacity-100 group-hover:visible text-[var(--text-3)] hover:text-[var(--danger-text)] transition-opacity"
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                        ) : null}
                                      </div>
                                      <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-2)]">
                                        {asg.startTime}-{asg.endTime}
                                      </div>
                                      <div className="mt-1 flex flex-wrap items-center gap-1">
                                        <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)]">
                                          {asg.position}
                                        </span>
                                        {asg.crossesMidnight ? (
                                          <span className="inline-flex items-center gap-0.5 rounded bg-[var(--info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                                            <Moon className="h-2.5 w-2.5" />
                                            {asg.sameDayHours}h+{asg.nextDayHours}h
                                          </span>
                                        ) : null}
                                        {asg.isTempCover ? (
                                          <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--warning-text)]">
                                            {t('tempCoverTag')}
                                          </span>
                                        ) : null}
                                      </div>
                                    </div>
                                  ))}
                                </div>

                                {isDraftEditable ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAssignDrawer({
                                        open: true,
                                        date: dateStr,
                                      })
                                    }
                                    className="mt-2 inline-flex h-7 w-full items-center justify-center gap-1 rounded-lg bg-[var(--fill)] text-[11px] font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)] transition-colors"
                                  >
                                    <Plus className="h-3 w-3" />
                                    {t('addShift')}
                                  </button>
                                ) : null}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Mobile Day Selector + Card List (degraded cleanly to form-based editing) */}
                    <div className="mt-4 md:hidden">
                      <div className="flex gap-1.5 overflow-x-auto pb-2 sh-no-scrollbar">
                        {days.map((d, idx) => {
                          const active = mobileDayIdx === idx
                          const cnt = rosterDetail.assignments.filter(
                            (a) => a.workDate === d,
                          ).length
                          return (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setMobileDayIdx(idx)}
                              className={`flex shrink-0 flex-col items-center rounded-xl px-3 py-1.5 text-xs transition-colors select-none ${
                                active
                                  ? 'bg-[var(--brand)] text-white'
                                  : 'bg-[var(--block-2)] text-[var(--text-2)]'
                              }`}
                            >
                              <span className="font-medium">
                                {dayNames[idx]}
                              </span>
                              <span className="text-[11px] tabular-nums opacity-85">
                                {d.slice(5)} ({cnt})
                              </span>
                            </button>
                          )
                        })}
                      </div>

                      <div className="mt-2 space-y-2">
                        {rosterDetail.assignments
                          .filter((a) => a.workDate === days[mobileDayIdx])
                          .map((asg) => (
                            <div
                              key={asg.id}
                              className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-[var(--text)]">
                                    {asg.employeeName}
                                  </span>
                                  <StatusPill label={asg.position} tone="info" />
                                  {asg.crossesMidnight ? (
                                    <StatusPill
                                      label={`${t('overnightTag')} ${asg.sameDayHours}h+${asg.nextDayHours}h`}
                                      tone="info"
                                    />
                                  ) : null}
                                  {asg.isTempCover ? (
                                    <StatusPill
                                      label={t('tempCoverTag')}
                                      tone="warning"
                                    />
                                  ) : null}
                                </div>
                                <div className="mt-1 text-xs tabular-nums text-[var(--text-2)]">
                                  {asg.workDate} · {asg.startTime}-{asg.endTime}{' '}
                                  ({asg.totalHours}h)
                                </div>
                              </div>
                              {isDraftEditable ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAssignment(asg)}
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </div>
                          ))}

                        {rosterDetail.assignments.filter(
                          (a) => a.workDate === days[mobileDayIdx],
                        ).length === 0 ? (
                          <div className="rounded-xl bg-[var(--block-2)] py-6 text-center text-xs text-[var(--text-3)]">
                            {t('emptyList')}
                          </div>
                        ) : null}

                        {isDraftEditable ? (
                          <PrimaryButton
                            className="w-full"
                            onClick={() =>
                              setAssignDrawer({
                                open: true,
                                date: days[mobileDayIdx],
                              })
                            }
                          >
                            <Plus className="h-4 w-4" />
                            {t('addShift')} ({days[mobileDayIdx]})
                          </PrimaryButton>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
                    {t('emptyList')}
                  </div>
                )}
              </>
            ) : null}

            {/* ================ TAB 2: SWAPS ================ */}
            {tab === 'swaps' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <AppSelect
                      variant="pill"
                      value={swapStatusFilter}
                      onValueChange={setSwapStatusFilter}
                      options={[
                        { value: 'all', label: t('allStatuses') },
                        { value: 'requested', label: t('swapRequested') },
                        { value: 'accepted', label: t('swapAccepted') },
                        { value: 'applied', label: t('swapApplied') },
                        { value: 'rejected', label: t('swapRejected') },
                      ]}
                    />
                  </div>
                  <div className="text-xs text-[var(--text-3)]">
                    {t('swapGateHint')}
                  </div>
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Swap Parties' : '换班双方'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Shifts' : '调换班次'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Reason' : '事由'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Status' : '审批门禁状态'}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Actions' : '操作'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredSwaps.map((sw) => (
                          <tr key={sw.id} className="sh-hover-block">
                            <td className="py-3 pl-4 pr-3 whitespace-nowrap font-medium text-[var(--text)]">
                              {sw.requesterName} ⇄ {sw.targetName}
                            </td>
                            <td className="px-3 py-3">
                              <div className="tabular-nums text-[var(--text)]">
                                {sw.requesterShiftLabel}
                              </div>
                              {sw.targetShiftLabel ? (
                                <div className="mt-0.5 tabular-nums text-[var(--text-3)]">
                                  ⇄ {sw.targetShiftLabel}
                                </div>
                              ) : null}
                            </td>
                            <td className="max-w-[260px] px-3 py-3 text-[var(--text-2)]">
                              {sw.reason || '-'}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <StatusPill
                                label={swapStatusLabel(sw.status)}
                                tone={swapStatusTone(sw.status)}
                              />
                            </td>
                            <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {sw.status === 'requested' &&
                                (user?.isAdmin ||
                                  user?.employeeId === sw.targetEmployeeId) ? (
                                  <PrimaryButton
                                    size="sm"
                                    onClick={() => handleAcceptSwap(sw)}
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    {t('btnAccept')}
                                  </PrimaryButton>
                                ) : null}
                                {sw.status === 'accepted' &&
                                user?.canApproveSwap ? (
                                  <PrimaryButton
                                    size="sm"
                                    onClick={() => handleApproveSwap(sw)}
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    {t('btnApprove')}
                                  </PrimaryButton>
                                ) : null}
                                {(sw.status === 'requested' ||
                                  sw.status === 'accepted') &&
                                (user?.canApproveSwap ||
                                  user?.employeeId === sw.targetEmployeeId) ? (
                                  <SecondaryButton
                                    size="sm"
                                    danger
                                    onClick={() => handleRejectSwap(sw)}
                                  >
                                    {t('btnReject')}
                                  </SecondaryButton>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {filteredSwaps.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--text-3)]">
                      {t('emptyList')}
                    </div>
                  ) : null}
                </div>

                {/* Mobile Swap Cards */}
                <div className="space-y-2.5 md:hidden">
                  {filteredSwaps.map((sw) => (
                    <div
                      key={sw.id}
                      className="rounded-2xl bg-[var(--block)] p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--text)]">
                          {sw.requesterName} ⇄ {sw.targetName}
                        </span>
                        <StatusPill
                          label={swapStatusLabel(sw.status)}
                          tone={swapStatusTone(sw.status)}
                        />
                      </div>
                      <div className="mt-2 space-y-0.5 tabular-nums text-[var(--text-2)]">
                        <div>{sw.requesterShiftLabel}</div>
                        {sw.targetShiftLabel ? (
                          <div>⇄ {sw.targetShiftLabel}</div>
                        ) : null}
                      </div>
                      {sw.reason ? (
                        <div className="mt-2 text-[var(--text-3)]">
                          {sw.reason}
                        </div>
                      ) : null}
                      <div className="mt-3 flex flex-wrap gap-2">
                        {sw.status === 'requested' &&
                        (user?.isAdmin ||
                          user?.employeeId === sw.targetEmployeeId) ? (
                          <PrimaryButton
                            size="sm"
                            onClick={() => handleAcceptSwap(sw)}
                          >
                            {t('btnAccept')}
                          </PrimaryButton>
                        ) : null}
                        {sw.status === 'accepted' && user?.canApproveSwap ? (
                          <PrimaryButton
                            size="sm"
                            onClick={() => handleApproveSwap(sw)}
                          >
                            {t('btnApprove')}
                          </PrimaryButton>
                        ) : null}
                        {(sw.status === 'requested' ||
                          sw.status === 'accepted') &&
                        (user?.canApproveSwap ||
                          user?.employeeId === sw.targetEmployeeId) ? (
                          <SecondaryButton
                            size="sm"
                            danger
                            onClick={() => handleRejectSwap(sw)}
                          >
                            {t('btnReject')}
                          </SecondaryButton>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  {filteredSwaps.length === 0 ? (
                    <div className="rounded-2xl bg-[var(--block)] py-8 text-center text-xs text-[var(--text-3)]">
                      {t('emptyList')}
                    </div>
                  ) : null}
                </div>
              </>
            ) : null}

            {/* ================ TAB 3: ATTENDANCE ================ */}
            {tab === 'attendance' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <AppSelect
                      variant="pill"
                      value={attStatusFilter}
                      onValueChange={setAttStatusFilter}
                      options={[
                        { value: 'all', label: t('allStatuses') },
                        { value: 'present', label: t('attPresent') },
                        { value: 'late', label: t('attLate') },
                        { value: 'early_leave', label: t('attEarlyLeave') },
                        { value: 'absent', label: t('attAbsent') },
                        { value: 'replaced', label: t('attReplaced') },
                      ]}
                    />
                    <div className="w-36 min-w-0">
                      <input
                        type="date"
                        className="sh-input !rounded-full !bg-[var(--block)]"
                        value={attDateFilter}
                        onChange={(e) => setAttDateFilter(e.target.value)}
                      />
                    </div>
                    {attStatusFilter !== 'all' || attDateFilter ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAttStatusFilter('all')
                          setAttDateFilter('')
                        }}
                        className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs text-[var(--text-2)]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {t('reset')}
                      </button>
                    ) : null}
                  </div>
                  <div className="text-xs text-[var(--text-3)]">
                    {t('payrollBoundaryHint')}
                  </div>
                </div>

                {/* Desktop Attendance Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Date' : '日期'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Employee' : '员工'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Shift' : '排班时段'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Actual' : '实际签到/签退'}
                          </th>
                          <th className="px-3 py-3 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Status' : '出勤状态'}
                          </th>
                          <th className="py-3 pl-3 pr-4 font-medium whitespace-nowrap">
                            {lang === 'en' ? 'Notes' : '备注与替班'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredAttendance.map((att) => (
                          <tr key={att.id} className="sh-hover-block">
                            <td className="py-3 pl-4 pr-3 tabular-nums whitespace-nowrap">
                              {att.workDate}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <span className="font-medium text-[var(--text)]">
                                {att.employeeName}
                              </span>
                              <span className="ml-1.5 font-mono text-[11px] text-[var(--text-3)]">
                                {att.employeeCode}
                              </span>
                            </td>
                            <td className="px-3 py-3 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                              {att.position} · {att.scheduledRange}
                            </td>
                            <td className="px-3 py-3 tabular-nums whitespace-nowrap">
                              {att.checkInAt}-{att.checkOutAt} ({att.actualHours}
                              h)
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              <StatusPill
                                label={attStatusLabel(att.status)}
                                tone={attendanceStatusTone(att.status)}
                              />
                            </td>
                            <td className="py-3 pl-3 pr-4 text-[var(--text-2)]">
                              {att.replacementName
                                ? `替班：${att.replacementName} · `
                                : ''}
                              {att.notes || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {filteredAttendance.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--text-3)]">
                      {t('emptyList')}
                    </div>
                  ) : null}
                </div>

                {/* Mobile Attendance Cards */}
                <div className="space-y-2.5 md:hidden">
                  {filteredAttendance.map((att) => (
                    <div
                      key={att.id}
                      className="rounded-2xl bg-[var(--block)] p-3.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-semibold text-[var(--text)]">
                          {att.employeeName}{' '}
                          <span className="font-mono text-[11px] font-normal text-[var(--text-3)]">
                            {att.employeeCode}
                          </span>
                        </div>
                        <StatusPill
                          label={attStatusLabel(att.status)}
                          tone={attendanceStatusTone(att.status)}
                        />
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 tabular-nums text-[var(--text-2)]">
                        <span>{att.workDate}</span>
                        <span>{att.position}</span>
                        <span>
                          {att.checkInAt}-{att.checkOutAt} ({att.actualHours}h)
                        </span>
                      </div>
                      {att.notes ? (
                        <div className="mt-1.5 text-[var(--text-3)]">
                          {att.notes}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </>
            ) : null}

            {/* ================ TAB 4: STAFF & QUALIFICATIONS ================ */}
            {tab === 'staff' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                    {(
                      [
                        ['employees', lang === 'en' ? 'Employees' : '员工档案'],
                        [
                          'qualifications',
                          lang === 'en' ? 'Qualifications' : '岗位资格',
                        ],
                        [
                          'availability',
                          lang === 'en' ? 'Unavailability' : '不可用时段',
                        ],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setStaffSubTab(k)}
                        className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                          staffSubTab === k
                            ? 'bg-[var(--segment)] text-[var(--text)]'
                            : 'text-[var(--text-2)]'
                        }`}
                        style={
                          staffSubTab === k
                            ? { boxShadow: 'var(--segment-shadow)' }
                            : undefined
                        }
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {user?.canManage ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <SecondaryButton
                        size="sm"
                        onClick={() =>
                          setStaffDrawer({ open: true, mode: 'csv' })
                        }
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        {t('importCsv')}
                      </SecondaryButton>
                      <PrimaryButton
                        size="sm"
                        onClick={() =>
                          setStaffDrawer({
                            open: true,
                            mode:
                              staffSubTab === 'qualifications'
                                ? 'qualification'
                                : staffSubTab === 'availability'
                                  ? 'availability'
                                  : 'employee',
                          })
                        }
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {staffSubTab === 'qualifications'
                          ? t('addQual')
                          : staffSubTab === 'availability'
                            ? t('addUnavail')
                            : t('addEmployee')}
                      </PrimaryButton>
                    </div>
                  ) : null}
                </div>

                {staffSubTab === 'employees' ? (
                  <>
                    <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                      <div className="min-w-0 overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                              <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                                {lang === 'en' ? 'Code' : '工号'}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {lang === 'en' ? 'Name' : '姓名'}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {lang === 'en' ? 'Store' : '所属门店'}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {lang === 'en' ? 'Primary Role' : '主岗位'}
                              </th>
                              <th className="px-3 py-3 font-medium whitespace-nowrap">
                                {lang === 'en' ? 'Status' : '在职状态'}
                              </th>
                              <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                                {lang === 'en' ? 'Actions' : '操作'}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--separator)]">
                            {employees.map((e) => (
                              <tr key={e.id} className="sh-hover-block">
                                <td className="py-3 pl-4 pr-3 font-mono whitespace-nowrap">
                                  {e.empCode}
                                </td>
                                <td className="px-3 py-3 font-medium whitespace-nowrap text-[var(--text)]">
                                  {e.name}
                                  <span className="ml-2 text-[11px] font-normal text-[var(--text-3)]">
                                    {e.phoneMasked}
                                  </span>
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap text-[var(--text-2)]">
                                  {stores.find((s) => s.id === e.storeId)
                                    ?.name || e.storeId}
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap">
                                  <StatusPill
                                    label={e.primaryPosition}
                                    tone="info"
                                  />
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap">
                                  <StatusPill
                                    label={
                                      e.employmentStatus === 'resigned'
                                        ? t('empResigned')
                                        : t('empActive')
                                    }
                                    tone={
                                      e.employmentStatus === 'resigned'
                                        ? 'danger'
                                        : 'success'
                                    }
                                  />
                                </td>
                                <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                                  {user?.canManage &&
                                  e.employmentStatus === 'active' ? (
                                    <SecondaryButton
                                      size="sm"
                                      danger
                                      onClick={() => handleResignEmployee(e)}
                                    >
                                      <UserX className="h-3.5 w-3.5" />
                                      {lang === 'en' ? 'Resign' : '离职停权'}
                                    </SecondaryButton>
                                  ) : (
                                    <span className="text-[11px] text-[var(--text-3)]">
                                      {e.resignedAt || '-'}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="space-y-2.5 md:hidden">
                      {employees.map((e) => (
                        <div
                          key={e.id}
                          className="rounded-2xl bg-[var(--block)] p-3.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-semibold text-[var(--text)]">
                              {e.name}{' '}
                              <span className="font-mono font-normal text-[var(--text-3)]">
                                {e.empCode}
                              </span>
                            </div>
                            <StatusPill
                              label={
                                e.employmentStatus === 'resigned'
                                  ? t('empResigned')
                                  : t('empActive')
                              }
                              tone={
                                e.employmentStatus === 'resigned'
                                  ? 'danger'
                                  : 'success'
                              }
                            />
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[var(--text-2)]">
                            <span>
                              {stores.find((s) => s.id === e.storeId)?.name ||
                                e.storeId}
                            </span>
                            <span>{e.primaryPosition}</span>
                            <span>{e.phoneMasked}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : staffSubTab === 'qualifications' ? (
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="divide-y divide-[var(--separator)]">
                      {qualifications.map((q) => (
                        <div
                          key={q.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs sh-hover-block"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-[var(--text)]">
                                {q.employeeName}
                              </span>
                              <StatusPill label={q.position} tone="info" />
                              <span className="font-mono text-[11px] text-[var(--text-3)]">
                                {q.certCode}
                              </span>
                            </div>
                            <div className="mt-1 text-[var(--text-3)]">
                              {lang === 'en' ? 'Expires' : '到期日'}：
                              <span className="tabular-nums">
                                {q.expiresAt || '-'}
                              </span>
                              {q.notes ? ` · ${q.notes}` : ''}
                            </div>
                          </div>
                          <StatusPill
                            label={
                              q.status === 'expired'
                                ? t('qualExpired')
                                : q.status === 'revoked'
                                  ? t('qualRevoked')
                                  : t('qualActive')
                            }
                            tone={
                              q.status === 'active'
                                ? 'success'
                                : q.status === 'expired'
                                  ? 'danger'
                                  : 'neutral'
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="divide-y divide-[var(--separator)]">
                      {availability.map((av) => (
                        <div
                          key={av.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs sh-hover-block"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-[var(--text)]">
                                {av.employeeName}
                              </span>
                              <StatusPill
                                label={
                                  av.specificDate ||
                                  (av.dayOfWeek >= 1 && av.dayOfWeek <= 7
                                    ? `每${dayNames[av.dayOfWeek - 1]}`
                                    : '-')
                                }
                                tone="warning"
                              />
                              <span className="tabular-nums text-[var(--text-3)]">
                                {av.startTime}-{av.endTime}
                              </span>
                            </div>
                            <div className="mt-1 text-[var(--text-2)]">
                              {av.reason || '-'}
                              {av.sourceRef ? ` (${av.sourceRef})` : ''}
                            </div>
                          </div>
                          <StatusPill
                            label={
                              lang === 'en' ? 'Unavailable' : '不可排班'
                            }
                            tone="danger"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}

            {/* ================ TAB 5: REPORTS ================ */}
            {tab === 'reports' ? (
              reports ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-[var(--text-2)]">
                      {reports.scopeNote}
                    </div>
                    {user?.canApproveSwap || user?.canAudit ? (
                      <PrimaryButton size="sm" onClick={handleExportCsv}>
                        <Download className="h-3.5 w-3.5" />
                        {t('exportCsv')}
                      </PrimaryButton>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
                    <div className="rounded-2xl bg-[var(--block)] p-4">
                      <div className="text-xs text-[var(--text-3)]">
                        {t('kpiCoverage')}
                      </div>
                      <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
                        {reports.coverageRatePct}%
                      </div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-3)]">
                        {reports.coverageNumerator} /{' '}
                        {reports.coverageDenominator}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-[var(--block)] p-4">
                      <div className="text-xs text-[var(--text-3)]">
                        {t('kpiAbsence')}
                      </div>
                      <div className="mt-1 text-2xl font-semibold tabular-nums">
                        {reports.absenceRatePct}%
                      </div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-3)]">
                        {lang === 'en'
                          ? `Base: ${reports.attendanceDenominator} records`
                          : `分母：${reports.attendanceDenominator} 条核验`}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-[var(--block)] p-4">
                      <div className="text-xs text-[var(--text-3)]">
                        {t('kpiTempAdjust')}
                      </div>
                      <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--info-text)]">
                        {reports.tempAdjustRatePct}%
                      </div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-3)]">
                        {lang === 'en'
                          ? `Overtime alerts: ${reports.overtimeAlertCount}`
                          : `加班预警：${reports.overtimeAlertCount} 人次`}
                      </div>
                    </div>
                    <div className="rounded-2xl bg-[var(--block)] p-4">
                      <div className="text-xs text-[var(--text-3)]">
                        {t('kpiOvernight')}
                      </div>
                      <div className="mt-1 text-2xl font-semibold tabular-nums">
                        {reports.overnightShiftCount}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {reports.timezone}
                      </div>
                    </div>
                  </div>

                  {/* Daily Hours Split by Store Timezone (shows midnight split clearly) */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="rounded-2xl bg-[var(--block)] p-4">
                      <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
                        {lang === 'en'
                          ? `Daily Hours (${reports.timezone} · Overnight Split)`
                          : `按日拆分工时统计（${reports.timezone} · 含跨午夜切分）`}
                      </h3>
                      <div className="space-y-2.5">
                        {reports.dailyHours.map((d) => {
                          const maxH = Math.max(
                            ...reports.dailyHours.map((x) => x.hours),
                            1,
                          )
                          const pct = Math.min(100, (d.hours / maxH) * 100)
                          return (
                            <div
                              key={d.date}
                              className="flex items-center gap-3 text-xs"
                            >
                              <span className="w-24 shrink-0 tabular-nums text-[var(--text-2)]">
                                {d.date}
                              </span>
                              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--fill)]">
                                <div
                                  className="h-full rounded-full bg-[var(--brand)]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="w-12 shrink-0 text-right font-medium tabular-nums">
                                {d.hours}h
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--block)] p-4">
                      <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">
                        {lang === 'en'
                          ? 'Employee Weekly Hours & Overtime Check'
                          : '员工周工时汇总与加班预警'}
                      </h3>
                      <div className="divide-y divide-[var(--separator)]">
                        {reports.employeeHours.map((eh) => (
                          <div
                            key={eh.employeeId}
                            className="flex items-center justify-between gap-2 py-2.5 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-medium text-[var(--text)]">
                                {eh.employeeName}
                              </span>
                              <span className="ml-2 font-mono text-[11px] text-[var(--text-3)]">
                                {eh.empCode}
                              </span>
                              <span className="ml-2 text-[var(--text-3)]">
                                {eh.primaryPosition} · {eh.shiftCount}班
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold tabular-nums">
                                {eh.scheduledHours}h
                              </span>
                              {eh.overtimeWarning ? (
                                <StatusPill
                                  label={t('overtimeTag')}
                                  tone="warning"
                                />
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                  {t('emptyList')}
                </div>
              )
            ) : null}
          </div>
        )}
      </main>

      {/* Independent <Suspense> per lazy drawer (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <AssignShiftDrawer
          open={assignDrawer.open}
          onClose={() => setAssignDrawer((prev) => ({ ...prev, open: false }))}
          roster={rosterDetail?.roster ?? null}
          defaultDate={assignDrawer.date}
          employees={employees}
          templates={templates}
          onCreated={() => loadAll(rosterDetail?.roster.id)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <PublishRosterDrawer
          open={rosterDrawer.open}
          mode={rosterDrawer.mode}
          onClose={() => setRosterDrawer((prev) => ({ ...prev, open: false }))}
          stores={stores}
          defaultStoreId={storeFilter}
          roster={rosterDetail?.roster ?? null}
          publishCheck={rosterDetail?.publishCheck ?? null}
          onDone={(newId) => loadAll(newId || rosterDetail?.roster.id)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SwapDrawer
          open={swapDrawerOpen}
          onClose={() => setSwapDrawerOpen(false)}
          assignments={rosterDetail?.assignments ?? []}
          employees={employees}
          onCreated={() => loadAll(rosterDetail?.roster.id)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <AttendanceDrawer
          open={attendanceDrawerOpen}
          onClose={() => setAttendanceDrawerOpen(false)}
          assignments={rosterDetail?.assignments ?? []}
          employees={employees}
          onCreated={() => loadAll(rosterDetail?.roster.id)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <StaffCsvDrawer
          open={staffDrawer.open}
          mode={staffDrawer.mode}
          onClose={() => setStaffDrawer((prev) => ({ ...prev, open: false }))}
          stores={stores}
          employees={employees}
          onSaved={() => loadAll(rosterDetail?.roster.id)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SettingsDrawer
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          user={user}
          stores={stores}
          templates={templates}
          rules={rules}
          onRefresh={() => loadAll(rosterDetail?.roster.id)}
        />
      </Suspense>
    </div>
  )
}
