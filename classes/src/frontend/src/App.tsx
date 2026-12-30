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
  AlertCircle,
  ArrowRightLeft,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Lock,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Upload,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { AppSelect } from '@/components/AppSelect'
import {
  AttendanceResultLabel,
  AttendanceStatusBadge,
  CountBadge,
  SessionStatusBadge,
  StatusPill,
  formatMinutesAsLessons,
  formatSessionRange,
} from '@/components/ClassBadges'
import type { ClassStudentDrawerMode } from '@/components/ClassStudentDrawer'
import type { HourLedgerDrawerMode } from '@/components/HourLedgerDrawer'
import type { LeaveMakeupDrawerMode } from '@/components/LeaveMakeupDrawer'
import type { ScheduleDrawerMode } from '@/components/ScheduleDrawer'
import { api } from '@/lib/api'
import {
  HostPlatformProvider,
  confirmAction,
  showToast,
  useHostPlatform,
} from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type {
  ConsumptionPreviewRow,
  HourAdjustmentItem,
  HourPackageItem,
  LeaveRequestItem,
  MainTab,
  MakeupLinkItem,
  MeResponse,
  ResourceBlockItem,
  ResourcesResponse,
  SessionDetail,
  SessionItem,
  StudentItem,
  TeachingClassItem,
  TeachingMetrics,
} from '@/lib/types'

const ScheduleDrawer = lazy(() => import('@/components/ScheduleDrawer'))
const ClassStudentDrawer = lazy(() => import('@/components/ClassStudentDrawer'))
const LeaveMakeupDrawer = lazy(() => import('@/components/LeaveMakeupDrawer'))
const HourLedgerDrawer = lazy(() => import('@/components/HourLedgerDrawer'))

function BrandMark() {
  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#2A7F74] text-white">
      <svg
        viewBox="0 0 24 24"
        width="17"
        height="17"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="3.5"
          y="5.5"
          width="17"
          height="15"
          rx="3"
          stroke="currentColor"
          strokeWidth="2"
        />
        <path d="M3.5 10H20.5" stroke="currentColor" strokeWidth="2" />
        <path
          d="M8 3V6.5M16 3V6.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <rect x="6.5" y="12.5" width="4" height="2.4" rx="0.8" fill="currentColor" />
        <rect x="12" y="12.5" width="5.5" height="2.4" rx="0.8" fill="currentColor" />
        <rect x="6.5" y="16.2" width="6.5" height="2.4" rx="0.8" fill="currentColor" />
        <circle cx="16.2" cy="17.4" r="1.3" fill="currentColor" />
      </svg>
    </div>
  )
}

function ClassesWorkbench() {
  const { t } = useI18n()
  const { theme } = useHostPlatform()

  const [tab, setTab] = useState<MainTab>('schedule')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [me, setMe] = useState<MeResponse | null>(null)
  const [resources, setResources] = useState<ResourcesResponse | null>(null)
  const [metrics, setMetrics] = useState<TeachingMetrics | null>(null)
  const [classes, setClasses] = useState<Array<TeachingClassItem>>([])
  const [students, setStudents] = useState<Array<StudentItem>>([])
  const [sessions, setSessions] = useState<Array<SessionItem>>([])
  const [blocks, setBlocks] = useState<Array<ResourceBlockItem>>([])
  const [leaves, setLeaves] = useState<Array<LeaveRequestItem>>([])
  const [makeups, setMakeups] = useState<Array<MakeupLinkItem>>([])
  const [packages, setPackages] = useState<Array<HourPackageItem>>([])
  const [adjustments, setAdjustments] = useState<Array<HourAdjustmentItem>>([])

  // Filters
  const [campusFilter, setCampusFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [searchText, setSearchText] = useState('')
  const [highlightedId, setHighlightedId] = useState<string | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const deepLinkConsumed = useRef(false)

  // Attendance workbench state
  const [selectedSessionId, setSelectedSessionId] = useState('')
  const [sessionDetail, setSessionDetail] = useState<SessionDetail | null>(null)
  const [draftAttendance, setDraftAttendance] = useState<
    Record<string, { result: string; actual_minutes: number }>
  >({})
  const [consumptionPreview, setConsumptionPreview] = useState<
    Array<ConsumptionPreviewRow>
  >([])
  const [attBusy, setAttBusy] = useState(false)

  // Independent lazy drawer states (each wrapped in its own <Suspense>)
  const [scheduleDrawer, setScheduleDrawer] = useState<{
    open: boolean
    mode: ScheduleDrawerMode | null
  }>({ open: false, mode: null })
  const [classStudentDrawer, setClassStudentDrawer] = useState<{
    open: boolean
    mode: ClassStudentDrawerMode | null
  }>({ open: false, mode: null })
  const [leaveMakeupDrawer, setLeaveMakeupDrawer] = useState<{
    open: boolean
    mode: LeaveMakeupDrawerMode | null
  }>({ open: false, mode: null })
  const [hourDrawer, setHourDrawer] = useState<{
    open: boolean
    mode: HourLedgerDrawerMode | null
  }>({ open: false, mode: null })

  const loadAll = useCallback(async () => {
    try {
      setError(null)
      const [
        meRes,
        resData,
        metRes,
        clsRes,
        stuRes,
        sesRes,
        blkRes,
        lvRes,
        mkpRes,
        pkgRes,
        adjRes,
      ] = await Promise.all([
        api.getMe(),
        api.getResources(),
        api.getMetrics(),
        api.listClasses(),
        api.listStudents(),
        api.listSessions(),
        api.listResourceBlocks(),
        api.listLeaveRequests(),
        api.listMakeupLinks(),
        api.listHourPackages(),
        api.listHourAdjustments(),
      ])
      setMe(meRes)
      setResources(resData)
      setMetrics(metRes)
      setClasses(clsRes.items ?? [])
      setStudents(stuRes.items ?? [])
      const sesList = sesRes.items ?? []
      setSessions(sesList)
      setBlocks(blkRes.items ?? [])
      setLeaves(lvRes.items ?? [])
      setMakeups(mkpRes.items ?? [])
      setPackages(pkgRes.items ?? [])
      setAdjustments(adjRes.items ?? [])
      setSelectedSessionId((prev) => {
        if (prev && sesList.some((s) => s.id === prev)) return prev
        const active = sesList.find(
          (s) => s.status !== 'cancelled' && s.status !== 'rescheduled',
        )
        return active?.id ?? sesList[0]?.id ?? ''
      })
      setHasLoaded(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Consume deep-link ?tab=...&class_id=...&session_id=...&student_id=... from global federated search
  // (preserves host params like `theme` and `lang`)
  useEffect(() => {
    if (!hasLoaded || deepLinkConsumed.current) return
    const sp = new URLSearchParams(window.location.search)
    const tabParam = sp.get('tab')
    const classIdParam = sp.get('class_id')
    const sessionIdParam = sp.get('session_id')
    const studentIdParam = sp.get('student_id')
    if (!tabParam && !classIdParam && !sessionIdParam && !studentIdParam) return
    deepLinkConsumed.current = true
    sp.delete('tab')
    sp.delete('class_id')
    sp.delete('session_id')
    sp.delete('student_id')
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    const validTabs: Array<MainTab> = [
      'schedule',
      'classes',
      'attendance',
      'leave',
      'hours',
    ]

    if (sessionIdParam) {
      const matched = sessions.find((s) => s.id === sessionIdParam)
      const isInactive =
        matched?.status === 'cancelled' || matched?.status === 'rescheduled'
      if (tabParam === 'schedule' || isInactive) {
        setTab('schedule')
        setCampusFilter('')
        setStatusFilter('')
        if (matched) setSearchText(matched.class_code)
        setHighlightedId(sessionIdParam)
      } else {
        setTab('attendance')
        setSelectedSessionId(sessionIdParam)
      }
      return
    }

    if (classIdParam) {
      setTab('classes')
      setCampusFilter('')
      setStatusFilter('')
      const matched = classes.find((c) => c.id === classIdParam)
      if (matched) setSearchText(matched.code)
      setHighlightedId(classIdParam)
      return
    }

    if (studentIdParam) {
      setTab('classes')
      setCampusFilter('')
      setStatusFilter('')
      const matched = students.find((s) => s.id === studentIdParam)
      if (matched) {
        setSearchText(matched.code)
        setHighlightedId(studentIdParam)
        const canViewLedger = Boolean(
          !me?.is_teacher ||
            me?.is_academic ||
            me?.is_admin ||
            me?.is_reviewer ||
            me?.is_guardian,
        )
        if (canViewLedger) {
          setHourDrawer({ open: true, mode: { kind: 'ledger', student: matched } })
        }
      }
      return
    }

    if (tabParam && validTabs.includes(tabParam as MainTab)) {
      setTab(tabParam as MainTab)
    }
  }, [hasLoaded, sessions, classes, students, me])

  // Smoothly scroll deep-linked item into view and clear highlight after a brief moment
  useEffect(() => {
    if (!highlightedId) return
    const raf = window.requestAnimationFrame(() => {
      const el = document.querySelector(
        `[data-deep-link-id="${CSS.escape(highlightedId)}"]`,
      )
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
    const timer = window.setTimeout(() => setHighlightedId(null), 3500)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(timer)
    }
  }, [highlightedId])

  // Bare `/` focuses search input when no input is focused (never hijack Cmd/Ctrl+K)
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

  const loadSessionDetail = useCallback(async (sid: string) => {
    if (!sid) {
      setSessionDetail(null)
      setConsumptionPreview([])
      return
    }
    try {
      const detail = await api.getSession(sid)
      setSessionDetail(detail)
      const nextDraft: Record<string, { result: string; actual_minutes: number }> = {}
      for (const st of detail.students) {
        const defaultRes =
          st.result ||
          (st.leave_status === 'approved'
            ? 'excused_leave'
            : st.attendance_scope === 'makeup'
              ? 'makeup_present'
              : 'present')
        const defaultMin =
          st.attendance_id
            ? st.actual_minutes
            : defaultRes === 'excused_leave' || defaultRes === 'unexcused_absent'
              ? 0
              : detail.standard_minutes
        nextDraft[st.student_id] = {
          result: defaultRes,
          actual_minutes: defaultMin,
        }
      }
      setDraftAttendance(nextDraft)
      const prevRes = await api.previewConsumption(
        sid,
        Object.entries(nextDraft).map(([student_id, v]) => ({
          student_id,
          result: v.result,
          actual_minutes: v.actual_minutes,
        })),
      )
      setConsumptionPreview(prevRes.items ?? [])
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }, [])

  useEffect(() => {
    if (tab === 'attendance' && selectedSessionId) {
      void loadSessionDetail(selectedSessionId)
    }
  }, [tab, selectedSessionId, loadSessionDetail])

  const filteredSessions = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    return sessions.filter((s) => {
      if (campusFilter && s.campus_id !== campusFilter) return false
      if (statusFilter && s.status !== statusFilter) return false
      if (
        q &&
        !s.class_code.toLowerCase().includes(q) &&
        !s.class_name.toLowerCase().includes(q) &&
        !s.teacher_name.toLowerCase().includes(q) &&
        !s.room_name.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [sessions, campusFilter, statusFilter, searchText])

  const filteredClasses = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    return classes.filter((c) => {
      if (campusFilter && c.campus_id !== campusFilter) return false
      if (
        q &&
        !c.code.toLowerCase().includes(q) &&
        !c.name.toLowerCase().includes(q) &&
        !c.default_teacher_name.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [classes, campusFilter, searchText])

  const filteredStudents = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    return students.filter((s) => {
      if (campusFilter && s.campus_id !== campusFilter) return false
      if (
        q &&
        !s.code.toLowerCase().includes(q) &&
        !s.name.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [students, campusFilter, searchText])

  const refreshAllAndDetail = useCallback(async () => {
    await loadAll()
    if (selectedSessionId) {
      await loadSessionDetail(selectedSessionId)
    }
  }, [loadAll, loadSessionDetail, selectedSessionId])

  const handlePublishSession = async (s: SessionItem) => {
    try {
      await api.publishSession(s.id, s.version)
      void showToast(
        'success',
        t('课次已发布并冻结当前名单与消课规则', 'Session published & frozen'),
      )
      await refreshAllAndDetail()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleStartSession = async (s: SessionItem) => {
    try {
      await api.startSession(s.id)
      void showToast('success', t('已确认开课，可开始点名', 'Session started'))
      await refreshAllAndDetail()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleCancelSession = async (s: SessionItem) => {
    const ok = await confirmAction({
      title: t('确认机构取消课次？', 'Cancel teaching session?'),
      content: t(
        `取消 ${s.class_code}（${formatSessionRange(s.start_at, s.end_at, s.timezone)}）后，所有已扣课时将精确冲回原包且不生成虚构出勤。`,
        `Cancelling ${s.class_code} will reverse any deducted hours back to original packages without creating synthetic attendance.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await api.cancelSession(
        s.id,
        t('机构停课取消', 'Institution cancelled session'),
        s.version,
      )
      const rev = Number(res.reversed_minutes ?? 0)
      void showToast(
        'success',
        rev > 0
          ? t(`课次已取消，已精确冲回 ${rev} 分钟`, `Cancelled; reversed ${rev} min`)
          : t('课次已取消', 'Session cancelled'),
      )
      await refreshAllAndDetail()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handlePreviewAttendance = async () => {
    if (!selectedSessionId) return
    setAttBusy(true)
    try {
      const prev = await api.previewConsumption(
        selectedSessionId,
        Object.entries(draftAttendance).map(([student_id, v]) => ({
          student_id,
          result: v.result,
          actual_minutes: v.actual_minutes,
        })),
      )
      setConsumptionPreview(prev.items ?? [])
      void showToast('info', t('已更新消课试算结果', 'Consumption preview updated'))
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setAttBusy(false)
    }
  }

  const handleSaveAttendance = async () => {
    if (!selectedSessionId) return
    setAttBusy(true)
    try {
      await api.saveAttendance(
        selectedSessionId,
        Object.entries(draftAttendance).map(([student_id, v]) => ({
          student_id,
          result: v.result,
          actual_minutes: v.actual_minutes,
        })),
      )
      void showToast(
        'success',
        t('出勤事实已提交，等待复核确认消课', 'Attendance facts saved'),
      )
      await refreshAllAndDetail()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setAttBusy(false)
    }
  }

  const handleConfirmAttendance = async () => {
    if (!sessionDetail) return
    const ok = await confirmAction({
      title: t('确认复核并执行消课结算？', 'Confirm attendance & settle hours?'),
      content: t(
        `将按冻结规则对 ${sessionDetail.class_code} 的出勤逐学员扣减分钟；余额不足学员保留出勤事实并进入待结算，绝不产生负余额。`,
        `Hours will be deducted per student under frozen policy; insufficient balances will move to settlement_pending without negative balance.`,
      ),
      okType: 'primary',
    })
    if (!ok) return
    setAttBusy(true)
    try {
      const res = await api.confirmAttendance(sessionDetail.id)
      const pending = Number(res.settlement_pending_count ?? 0)
      void showToast(
        pending > 0 ? 'warning' : 'success',
        pending > 0
          ? t(
              `结算完成：已结 ${res.settled_count} 人，${pending} 人余额不足转入待结算`,
              `Settled ${res.settled_count}; ${pending} moved to settlement_pending`,
            )
          : t('全班消课结算完成', 'All students settled'),
      )
      await refreshAllAndDetail()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setAttBusy(false)
    }
  }

  const handleRetrySettlement = async (attendanceId: string) => {
    try {
      const res = await api.retrySettlement(attendanceId)
      if (res.already_settled) {
        void showToast('info', t('该记录已完成结算，未重复扣课', 'Already settled (idempotent)'))
      } else if (res.status === 'settled') {
        void showToast(
          'success',
          t(
            `重试结算成功，扣减 ${res.charged_minutes} 分钟`,
            `Settled ${res.charged_minutes} min`,
          ),
        )
      } else {
        void showToast(
          'warning',
          t(
            '可用课时仍不足，请先经独立复核审批增补课时后再重试',
            'Balance still insufficient; approve a top-up first',
          ),
        )
      }
      await refreshAllAndDetail()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleReviewLeave = async (
    lv: LeaveRequestItem,
    decision: 'approved' | 'rejected',
  ) => {
    const ok = await confirmAction({
      title:
        decision === 'approved'
          ? t('批准请假（按冻结规则免扣）？', 'Approve leave (no charge)?')
          : t('驳回请假申请？', 'Reject leave request?'),
      content: `${lv.student_name} · ${lv.class_code} · ${lv.reason}`,
      okType: decision === 'approved' ? 'primary' : 'danger',
    })
    if (!ok) return
    try {
      await api.reviewLeave(lv.id, decision, 'no_charge', '', lv.version)
      void showToast(
        'success',
        decision === 'approved'
          ? t('请假已批准（免扣课时）', 'Leave approved (0 charge)')
          : t('请假已驳回', 'Leave rejected'),
      )
      await refreshAllAndDetail()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleReviewAdjustment = async (
    adj: HourAdjustmentItem,
    decision: 'approved' | 'rejected',
  ) => {
    const ok = await confirmAction({
      title:
        decision === 'approved'
          ? t('独立审批通过该课时调整？', 'Approve hour adjustment?')
          : t('驳回该课时调整？', 'Reject hour adjustment?'),
      content: `${adj.student_name} · ${adj.kind} (${adj.delta_minutes}m) · ${adj.reason}`,
      okType: decision === 'approved' ? 'primary' : 'danger',
    })
    if (!ok) return
    try {
      await api.reviewHourAdjustment(adj.id, decision, '', adj.version)
      void showToast(
        'success',
        decision === 'approved'
          ? t('已审批通过并入账', 'Adjustment approved & posted')
          : t('已驳回调整申请', 'Adjustment rejected'),
      )
      await refreshAllAndDetail()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const handleExportCsv = async (kind: 'roster' | 'ledger') => {
    try {
      const res = await api.createExport(kind)
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = res.filename
      a.click()
      URL.revokeObjectURL(url)
      void showToast(
        'success',
        t(
          `已导出防公式注入脱敏报表：${res.filename}`,
          `Exported sanitized CSV: ${res.filename}`,
        ),
      )
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const tabs: Array<{ id: MainTab; label: string; badge?: number }> = [
    { id: 'schedule', label: t('周课表', 'Schedule') },
    { id: 'classes', label: t('班级学员', 'Classes') },
    {
      id: 'attendance',
      label: t('点名消课', 'Attendance'),
      badge: metrics?.pending_settlements ?? 0,
    },
    {
      id: 'leave',
      label: t('请假补课', 'Leave & Makeup'),
      badge: metrics?.pending_leaves ?? 0,
    },
    {
      id: 'hours',
      label: t('课时与报表', 'Hours & Reports'),
      badge: metrics?.pending_adjustments ?? 0,
    },
  ]

  const campusOptions = [
    { value: '', label: t('全部校区', 'All Campuses') },
    ...(resources?.campuses ?? []).map((c) => ({ value: c.id, label: c.name })),
  ]

  const isAcademic = Boolean(me?.is_academic || me?.is_admin)
  const isReviewer = Boolean(me?.is_reviewer || me?.is_admin)

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      <Toaster
        position="top-center"
        theme={theme}
        richColors
        toastOptions={{ className: 'text-xs' }}
      />

      {/* Top Header aligned to host capsule */}
      <header className="cl-app-header justify-between">
        <div className="flex min-w-0 items-center gap-2.5 md:gap-3">
          <BrandMark />
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('教务排课', 'Class Scheduling')}
          </span>

          {/* Desktop concentric segmented tabs */}
          <nav
            aria-label={t('主导航', 'Main navigation')}
            className="ml-2 hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <span className="leading-none">{item.label}</span>
                  <CountBadge count={item.badge ?? 0} />
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right contextual CTA aligned with capsule height */}
        <div className="flex shrink-0 items-center gap-1.5">
          {tab === 'schedule' && isAcademic ? (
            <button
              type="button"
              onClick={() =>
                setScheduleDrawer({ open: true, mode: { kind: 'create' } })
              }
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white cl-hover-primary transition-colors whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('排课', 'Schedule')}</span>
            </button>
          ) : null}
          {tab === 'classes' && isAcademic ? (
            <button
              type="button"
              onClick={() =>
                setClassStudentDrawer({
                  open: true,
                  mode: { kind: 'new_class' },
                })
              }
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white cl-hover-primary transition-colors whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('建班', 'Class')}</span>
            </button>
          ) : null}
          {tab === 'leave' ? (
            <button
              type="button"
              onClick={() =>
                setLeaveMakeupDrawer({ open: true, mode: { kind: 'leave' } })
              }
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white cl-hover-primary transition-colors whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('请假', 'Leave')}</span>
            </button>
          ) : null}
          {tab === 'hours' && isReviewer ? (
            <button
              type="button"
              onClick={() =>
                setHourDrawer({ open: true, mode: { kind: 'new_package' } })
              }
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white cl-hover-primary transition-colors whitespace-nowrap select-none"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('授时', 'Grant')}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile primary tab strip */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="cl-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                <CountBadge count={item.badge ?? 0} />
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Fluid Scrollable Workbench */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {error && !hasLoaded ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center space-y-3">
            <AlertCircle className="mx-auto h-7 w-7 text-[var(--danger-text)]" />
            <div className="text-sm font-medium">{t('加载失败', 'Failed to load')}</div>
            <div className="text-xs text-[var(--text-3)]">{error}</div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t('重试', 'Retry')}
            </button>
          </div>
        ) : loading && !hasLoaded ? (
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
            {/* VIEW 1: WEEKLY SCHEDULE */}
            {tab === 'schedule' ? (
              <>
                <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
                  <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('有效排课节数', 'Active Sessions')}
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                      {metrics?.active_sessions ?? 0}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {t('半开区间 [start,end) 防重', 'Half-open conflict guard')}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('跨校区交通缓冲', 'Cross-Campus Buffer')}
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--info-text)]">
                      {resources?.travel_buffer_minutes ?? 90}m
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {t('上海 / 苏州跨校自动拦截', 'Shanghai / Suzhou auto check')}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('待审批请假', 'Pending Leaves')}
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
                      {metrics?.pending_leaves ?? 0}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {t('批准提前请假默认 0 扣课', 'Approved early leave 0m')}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('余额不足待结算', 'Pending Settlements')}
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums text-[var(--danger-text)]">
                      {metrics?.pending_settlements ?? 0}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {t('保留出勤事实 · 严禁负课时', 'Non-negative balance lock')}
                    </div>
                  </div>
                </div>

                {/* Toolbar */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                    <input
                      ref={searchInputRef}
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder={t('按班级、老师或教室筛选 ( / )', 'Filter class, teacher, room ( / )')}
                      className="cl-input with-icon"
                    />
                  </div>
                  <AppSelect
                    variant="pill"
                    value={campusFilter}
                    onValueChange={setCampusFilter}
                    options={campusOptions}
                  />
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: '', label: t('全部状态', 'All Status') },
                      { value: 'planned', label: t('计划中', 'Planned') },
                      { value: 'published', label: t('已发布', 'Published') },
                      { value: 'in_progress', label: t('上课中', 'In Progress') },
                      { value: 'attendance_pending', label: t('待确认消课', 'Pending Settle') },
                      { value: 'settled', label: t('已结算', 'Settled') },
                      { value: 'cancelled', label: t('已取消', 'Cancelled') },
                    ]}
                  />
                  {campusFilter || statusFilter || searchText ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCampusFilter('')
                        setStatusFilter('')
                        setSearchText('')
                      }}
                      className="inline-flex h-10 md:h-8 items-center rounded-full bg-[var(--fill)] px-3 text-xs text-[var(--text-2)] cl-hover-fill"
                    >
                      {t('重置', 'Reset')}
                    </button>
                  ) : null}
                </div>

                {/* Session Cards / Table */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  {filteredSessions.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[var(--text-3)]">
                      {t('当前筛选条件下暂无排课记录', 'No sessions match current filters')}
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--separator)]">
                      {filteredSessions.map((s) => (
                        <div
                          key={s.id}
                          data-deep-link-id={s.id}
                          className={`flex flex-col gap-3 px-4 py-3.5 cl-hover-block transition-colors md:flex-row md:items-center md:justify-between ${
                            highlightedId === s.id
                              ? 'bg-[var(--primary-soft)]'
                              : ''
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                                {s.class_code}
                              </span>
                              <span className="text-sm font-semibold text-[var(--text)]">
                                {s.class_name}
                              </span>
                              <SessionStatusBadge status={s.status} />
                              {s.replaces_session_id ? (
                                <StatusPill
                                  label={t('调课替代链', 'Rescheduled Chain')}
                                  tone="info"
                                />
                              ) : null}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <CalendarClock className="h-3.5 w-3.5 text-[var(--text-3)]" />
                                {formatSessionRange(s.start_at, s.end_at, s.timezone)}
                              </span>
                              <span>
                                {s.campus_name} · {s.room_name}
                              </span>
                              <span>
                                {t('授课：', 'Instructor: ')}
                                {s.teacher_name}
                                {s.original_teacher_name &&
                                s.original_teacher_name !== s.teacher_name
                                  ? ` (${t('原', 'Orig')}: ${s.original_teacher_name})`
                                  : ''}
                              </span>
                              <span className="tabular-nums text-[var(--text-3)]">
                                {s.student_count} {t('人', 'students')} · {s.standard_minutes}m
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {s.allowed_actions.includes('publish') ? (
                              <button
                                type="button"
                                onClick={() => void handlePublishSession(s)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                              >
                                <Send className="h-3.5 w-3.5" />
                                {t('发布冻结', 'Publish')}
                              </button>
                            ) : null}
                            {s.allowed_actions.includes('start') ? (
                              <button
                                type="button"
                                onClick={() => void handleStartSession(s)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-2.5 text-xs font-medium text-[var(--info-text)]"
                              >
                                <Play className="h-3.5 w-3.5" />
                                {t('开课', 'Start')}
                              </button>
                            ) : null}
                            {s.status !== 'cancelled' && s.status !== 'rescheduled' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedSessionId(s.id)
                                  setTab('attendance')
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] cl-hover-fill"
                              >
                                <ClipboardCheck className="h-3.5 w-3.5" />
                                {t('点名', 'Roll Call')}
                              </button>
                            ) : null}
                            {s.allowed_actions.includes('reschedule') ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setScheduleDrawer({
                                    open: true,
                                    mode: { kind: 'reschedule', session: s },
                                  })
                                }
                                className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] cl-hover-fill"
                              >
                                {t('调课', 'Reschedule')}
                              </button>
                            ) : null}
                            {s.allowed_actions.includes('substitute') ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setScheduleDrawer({
                                    open: true,
                                    mode: { kind: 'substitute', session: s },
                                  })
                                }
                                className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] cl-hover-fill"
                              >
                                {t('代课', 'Sub')}
                              </button>
                            ) : null}
                            {s.allowed_actions.includes('cancel') ? (
                              <button
                                type="button"
                                onClick={() => void handleCancelSession(s)}
                                className="inline-flex h-8 items-center rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                              >
                                {t('取消', 'Cancel')}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : null}

            {/* VIEW 2: CLASSES & STUDENTS */}
            {tab === 'classes' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 flex-1">
                    <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                      <input
                        ref={searchInputRef}
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        placeholder={t('搜索班级或学员姓名 ( / )', 'Search class or student ( / )')}
                        className="cl-input with-icon"
                      />
                    </div>
                    <AppSelect
                      variant="pill"
                      value={campusFilter}
                      onValueChange={setCampusFilter}
                      options={campusOptions}
                    />
                  </div>
                  {isAcademic ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setClassStudentDrawer({
                            open: true,
                            mode: { kind: 'new_student' },
                          })
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cl-hover-fill"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        {t('新增学员', 'New Student')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setClassStudentDrawer({
                            open: true,
                            mode: { kind: 'block' },
                          })
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cl-hover-fill"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        {t('登记阻塞时段', 'Add Block')}
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Classes Grid */}
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {filteredClasses.map((cls) => {
                    const pct = Math.min(
                      100,
                      Math.round((cls.active_enrollment_count / cls.capacity) * 100),
                    )
                    const full = cls.active_enrollment_count >= cls.capacity
                    return (
                      <div
                        key={cls.id}
                        data-deep-link-id={cls.id}
                        className={`flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4 cl-card-hover transition-shadow ${
                          highlightedId === cls.id
                            ? 'ring-2 ring-[var(--brand)]'
                            : ''
                        }`}
                      >
                        <div className="space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                                  {cls.code}
                                </span>
                                <h3 className="truncate text-sm font-semibold">
                                  {cls.name}
                                </h3>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                                <span>{cls.campus_name}</span>
                                <span>
                                  {cls.default_room_name || '—'} ({t('容', 'Cap')}{' '}
                                  {cls.default_room_capacity})
                                </span>
                                <span>
                                  {t('教师', 'Teacher')}: {cls.default_teacher_name || '—'}
                                </span>
                                <span className="tabular-nums">
                                  {cls.standard_minutes}m / {t('课时', 'les.')}
                                </span>
                              </div>
                            </div>
                            <StatusPill
                              label={
                                full
                                  ? `${t('满员', 'Full')} ${cls.active_enrollment_count}/${cls.capacity}`
                                  : `${cls.active_enrollment_count}/${cls.capacity}`
                              }
                              tone={full ? 'danger' : 'primary'}
                            />
                          </div>

                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: full
                                  ? 'var(--danger)'
                                  : 'var(--brand)',
                              }}
                            />
                          </div>

                          {/* Enrolled students with atomic transfer */}
                          <div className="flex flex-wrap gap-1.5">
                            {cls.enrollments.length === 0 ? (
                              <span className="text-xs text-[var(--text-3)]">
                                {t('暂无在读学员', 'No enrolled students')}
                              </span>
                            ) : (
                              cls.enrollments.map((enr) => (
                                <div
                                  key={enr.id}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--fill)] py-1 pr-2 pl-2.5 text-xs"
                                >
                                  <span className="font-medium text-[var(--text)]">
                                    {enr.student_name}
                                  </span>
                                  {isAcademic ? (
                                    <button
                                      type="button"
                                      title={t('原子转班', 'Transfer class')}
                                      onClick={() =>
                                        setClassStudentDrawer({
                                          open: true,
                                          mode: {
                                            kind: 'transfer',
                                            cls,
                                            enrollment: enr,
                                          },
                                        })
                                      }
                                      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                                    >
                                      <ArrowRightLeft className="h-3 w-3" />
                                    </button>
                                  ) : null}
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        {isAcademic ? (
                          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--separator)]">
                            <button
                              type="button"
                              disabled={full}
                              onClick={() =>
                                setClassStudentDrawer({
                                  open: true,
                                  mode: { kind: 'enroll', cls },
                                })
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] disabled:opacity-45"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              {full
                                ? t('容量已满', 'Class Full')
                                : t('办理入班', 'Enroll')}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>

                {/* Scoped Student Roster with Guardian Privacy Masking */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <Users className="h-4 w-4 text-[var(--primary-text)]" />
                      <span>
                        {t('授权范围内学员档案（监护人最小隐私隔离）', 'Scoped Student Roster (Minimal Guardian Privacy)')}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                      <Lock className="h-3 w-3" />
                      {me?.can_view_guardian_contact
                        ? t('已授监护明文权', 'Guardian Contact Authorized')
                        : t('联系方式默认脱敏', 'Contacts Masked')}
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {filteredStudents.map((st) => (
                      <div
                        key={st.id}
                        data-deep-link-id={st.id}
                        className={`flex flex-col gap-2 px-4 py-3 cl-hover-block transition-colors md:flex-row md:items-center md:justify-between ${
                          highlightedId === st.id
                            ? 'bg-[var(--primary-soft)]'
                            : ''
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-[var(--text-3)]">
                              {st.code}
                            </span>
                            <span className="text-sm font-medium">{st.name}</span>
                            {st.pending_settlement_count &&
                            st.pending_settlement_count > 0 ? (
                              <StatusPill
                                label={t(
                                  `欠结算 ${st.pending_settlement_count}`,
                                  `Pending ${st.pending_settlement_count}`,
                                )}
                                tone="danger"
                              />
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                            {st.guardians.map((g) => (
                              <span key={g.id} className="tabular-nums">
                                {g.relationship} · {g.guardian_name} (
                                {g.contact_ref || '—'})
                              </span>
                            ))}
                            {st.note ? <span>{st.note}</span> : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          {st.available_minutes !== undefined ? (
                            <div className="text-right tabular-nums">
                              <div className="text-xs font-semibold text-[var(--text)]">
                                {st.available_minutes}m
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                ≈ {formatMinutesAsLessons(st.available_minutes, 45)}{' '}
                                {t('课时', 'les.')}
                              </div>
                            </div>
                          ) : null}
                          {!me?.is_teacher || isAcademic || isReviewer || me?.is_guardian ? (
                            <button
                              type="button"
                              onClick={() =>
                                setHourDrawer({
                                  open: true,
                                  mode: { kind: 'ledger', student: st },
                                })
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] cl-hover-fill"
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              {t('课时账本', 'Ledger')}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {blocks.length > 0 ? (
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="px-4 py-3 text-xs font-semibold border-b border-[var(--separator)]">
                      {t('已登记教师/教室不可用阻塞时段', 'Resource Unavailability Blocks')}
                    </div>
                    <div className="divide-y divide-[var(--separator)]">
                      {blocks.map((b) => (
                        <div
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <StatusPill label={b.resource_type} tone="warning" />
                            <span className="font-mono">{b.resource_id}</span>
                            <span className="text-[var(--text-2)]">{b.reason}</span>
                          </div>
                          <span className="tabular-nums text-[var(--text-3)]">
                            {formatSessionRange(b.start_at, b.end_at)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            {/* VIEW 3: ATTENDANCE & MINUTE CONSUMPTION */}
            {tab === 'attendance' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] p-4">
                  <div className="min-w-[240px] flex-1">
                    <div className="mb-1 text-xs font-medium text-[var(--text-2)]">
                      {t('选择点名课次', 'Select Session for Roll Call')}
                    </div>
                    <AppSelect
                      value={selectedSessionId}
                      onValueChange={setSelectedSessionId}
                      options={sessions
                        .filter(
                          (s) =>
                            s.status !== 'cancelled' && s.status !== 'rescheduled',
                        )
                        .map((s) => ({
                          value: s.id,
                          label: `${s.class_code} ${s.class_name} · ${formatSessionRange(s.start_at, s.end_at, s.timezone)} (${s.status})`,
                        }))}
                    />
                  </div>
                  {sessionDetail ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={attBusy}
                        onClick={() => void handlePreviewAttendance()}
                        className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cl-hover-fill"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {t('消课试算', 'Preview')}
                      </button>
                      {(me?.is_teacher || isAcademic) &&
                      sessionDetail.status !== 'settled' ? (
                        <button
                          type="button"
                          disabled={attBusy}
                          onClick={() => void handleSaveAttendance()}
                          className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)]"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          {t('提交点名事实', 'Save Facts')}
                        </button>
                      ) : null}
                      {(isReviewer || isAcademic) ? (
                        <button
                          type="button"
                          disabled={attBusy}
                          onClick={() => void handleConfirmAttendance()}
                          className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white cl-hover-primary"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t('复核并结算消课', 'Confirm & Settle')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {sessionDetail ? (
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[var(--separator)] text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">
                          {sessionDetail.class_code} · {sessionDetail.class_name}
                        </span>
                        <SessionStatusBadge status={sessionDetail.status} />
                        <span className="text-[var(--text-3)]">
                          {t('冻结规则 v', 'Frozen Policy v')}
                          {sessionDetail.policy_version} ·{' '}
                          {sessionDetail.standard_minutes}m = 1{' '}
                          {t('展示课时', 'lesson')}
                        </span>
                      </div>
                      <span className="text-[var(--text-3)] tabular-nums">
                        {formatSessionRange(
                          sessionDetail.start_at,
                          sessionDetail.end_at,
                          sessionDetail.timezone,
                        )}
                      </span>
                    </div>

                    {/* Desktop table & mobile cards */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                            <th className="py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">
                              {t('学员', 'Student')}
                            </th>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                              {t('出勤结果', 'Attendance')}
                            </th>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                              {t('实上分钟', 'Actual (m)')}
                            </th>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                              {t('预计/已扣', 'Charge')}
                            </th>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                              {t('可用余额', 'Available')}
                            </th>
                            <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                              {t('结算状态', 'Settlement')}
                            </th>
                            <th className="py-2.5 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                              {t('操作', 'Actions')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--separator)]">
                          {sessionDetail.students.map((st) => {
                            const draft = draftAttendance[st.student_id] ?? {
                              result: st.result || 'present',
                              actual_minutes:
                                st.actual_minutes ||
                                sessionDetail.standard_minutes,
                            }
                            const prevRow = consumptionPreview.find(
                              (p) => p.student_id === st.student_id,
                            )
                            const isSettled = st.attendance_status === 'settled'
                            return (
                              <tr
                                key={st.student_id}
                                className="cl-hover-block transition-colors"
                              >
                                <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                                  <div className="font-medium text-[var(--text)]">
                                    {st.student_name}
                                  </div>
                                  <div className="text-[11px] text-[var(--text-3)]">
                                    {st.student_code}
                                    {st.leave_status === 'approved'
                                      ? ` · ${t('请假已批', 'Leave Approved')}`
                                      : ''}
                                    {st.makeup_charge_policy === 'free_makeup'
                                      ? ` · ${t('免费补课', 'Free Makeup')}`
                                      : ''}
                                  </div>
                                </td>
                                <td className="py-3 px-3 min-w-[160px]">
                                  {isSettled ? (
                                    <AttendanceResultLabel result={st.result} />
                                  ) : (
                                    <AppSelect
                                      value={draft.result}
                                      onValueChange={(v) =>
                                        setDraftAttendance((prev) => ({
                                          ...prev,
                                          [st.student_id]: {
                                            result: v,
                                            actual_minutes:
                                              v === 'excused_leave' ||
                                              v === 'unexcused_absent'
                                                ? 0
                                                : sessionDetail.standard_minutes,
                                          },
                                        }))
                                      }
                                      options={[
                                        { value: 'present', label: t('正常出勤', 'Present') },
                                        { value: 'late', label: t('迟到', 'Late') },
                                        { value: 'early_leave', label: t('早退', 'Early Leave') },
                                        { value: 'excused_leave', label: t('批准请假', 'Excused Leave') },
                                        { value: 'unexcused_absent', label: t('未请假缺席', 'Unexcused Absent') },
                                        { value: 'makeup_present', label: t('补课出勤', 'Makeup Present') },
                                      ]}
                                    />
                                  )}
                                </td>
                                <td className="py-3 px-3 w-24">
                                  {isSettled ? (
                                    <span className="tabular-nums">
                                      {st.actual_minutes}m
                                    </span>
                                  ) : (
                                    <input
                                      type="number"
                                      min={0}
                                      max={240}
                                      value={draft.actual_minutes}
                                      onChange={(e) =>
                                        setDraftAttendance((prev) => ({
                                          ...prev,
                                          [st.student_id]: {
                                            ...draft,
                                            actual_minutes:
                                              Number(e.target.value) || 0,
                                          },
                                        }))
                                      }
                                      className="cl-input tabular-nums"
                                    />
                                  )}
                                </td>
                                <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                                  {isSettled ? (
                                    <span className="font-semibold">
                                      -{st.charged_minutes}m
                                    </span>
                                  ) : prevRow ? (
                                    <span
                                      className={
                                        prevRow.sufficient
                                          ? 'text-[var(--text)]'
                                          : 'font-semibold text-[var(--danger-text)]'
                                      }
                                    >
                                      -{prevRow.charge_minutes}m
                                      {!prevRow.sufficient
                                        ? ` (${t('欠额', 'Short')})`
                                        : ''}
                                    </span>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                                  {st.available_minutes !== undefined ? (
                                    <div>
                                      <span className="font-medium">
                                        {st.available_minutes}m
                                      </span>
                                      <span className="ml-1 text-[11px] text-[var(--text-3)]">
                                        (
                                        {formatMinutesAsLessons(
                                          st.available_minutes,
                                          sessionDetail.standard_minutes,
                                        )}
                                        {t('课', 'l')})
                                      </span>
                                    </div>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="py-3 px-3 whitespace-nowrap">
                                  <AttendanceStatusBadge
                                    status={st.attendance_status}
                                  />
                                </td>
                                <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    {st.attendance_status ===
                                    'settlement_pending' ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleRetrySettlement(
                                            st.attendance_id,
                                          )
                                        }
                                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning-text)]"
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                        {t('重试结算', 'Retry')}
                                      </button>
                                    ) : null}
                                    {st.attendance_id && isReviewer ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setLeaveMakeupDrawer({
                                            open: true,
                                            mode: {
                                              kind: 'correct_attendance',
                                              attendanceId: st.attendance_id,
                                              studentName: st.student_name,
                                              currentResult: st.result,
                                              actualMinutes: st.actual_minutes,
                                              version: st.attendance_version,
                                            },
                                          })
                                        }
                                        className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] cl-hover-fill"
                                      >
                                        {t('更正冲回', 'Correct')}
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile cards */}
                    <div className="divide-y divide-[var(--separator)] md:hidden">
                      {sessionDetail.students.map((st) => {
                        const draft = draftAttendance[st.student_id] ?? {
                          result: st.result || 'present',
                          actual_minutes:
                            st.actual_minutes || sessionDetail.standard_minutes,
                        }
                        const isSettled = st.attendance_status === 'settled'
                        return (
                          <div key={st.student_id} className="p-4 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-medium">
                                {st.student_name}
                              </span>
                              <AttendanceStatusBadge
                                status={st.attendance_status}
                              />
                            </div>
                            {!isSettled ? (
                              <div className="grid grid-cols-2 gap-2">
                                <AppSelect
                                  value={draft.result}
                                  onValueChange={(v) =>
                                    setDraftAttendance((prev) => ({
                                      ...prev,
                                      [st.student_id]: {
                                        result: v,
                                        actual_minutes:
                                          v === 'excused_leave' ||
                                          v === 'unexcused_absent'
                                            ? 0
                                            : sessionDetail.standard_minutes,
                                      },
                                    }))
                                  }
                                  options={[
                                    { value: 'present', label: t('正常出勤', 'Present') },
                                    { value: 'late', label: t('迟到', 'Late') },
                                    { value: 'early_leave', label: t('早退', 'Early Leave') },
                                    { value: 'excused_leave', label: t('批准请假', 'Excused Leave') },
                                    { value: 'unexcused_absent', label: t('未请假缺席', 'Unexcused Absent') },
                                    { value: 'makeup_present', label: t('补课出勤', 'Makeup Present') },
                                  ]}
                                />
                                <input
                                  type="number"
                                  min={0}
                                  value={draft.actual_minutes}
                                  onChange={(e) =>
                                    setDraftAttendance((prev) => ({
                                      ...prev,
                                      [st.student_id]: {
                                        ...draft,
                                        actual_minutes:
                                          Number(e.target.value) || 0,
                                      },
                                    }))
                                  }
                                  className="cl-input tabular-nums"
                                />
                              </div>
                            ) : (
                              <div className="text-xs text-[var(--text-2)] tabular-nums">
                                <AttendanceResultLabel result={st.result} /> ·{' '}
                                {st.actual_minutes}m · -{st.charged_minutes}m
                              </div>
                            )}
                            <div className="flex items-center justify-between text-xs text-[var(--text-3)]">
                              <span className="tabular-nums">
                                {t('可用余额', 'Avail')}:{' '}
                                {st.available_minutes ?? '—'}m
                              </span>
                              <div className="flex items-center gap-1.5">
                                {st.attendance_status === 'settlement_pending' ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleRetrySettlement(st.attendance_id)
                                    }
                                    className="rounded-lg bg-[var(--warning-soft)] px-2.5 py-1 text-xs font-medium text-[var(--warning-text)]"
                                  >
                                    {t('重试结算', 'Retry')}
                                  </button>
                                ) : null}
                                {st.attendance_id && isReviewer ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLeaveMakeupDrawer({
                                        open: true,
                                        mode: {
                                          kind: 'correct_attendance',
                                          attendanceId: st.attendance_id,
                                          studentName: st.student_name,
                                          currentResult: st.result,
                                          actualMinutes: st.actual_minutes,
                                          version: st.attendance_version,
                                        },
                                      })
                                    }
                                    className="rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text-2)]"
                                  >
                                    {t('更正', 'Correct')}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ) : null}

                {/* Global Pending Settlement Exception Queue */}
                {(metrics?.settlement_pending_items.length ?? 0) > 0 ? (
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="px-4 py-3 text-xs font-semibold text-[var(--danger-text)] border-b border-[var(--separator)]">
                      {t(
                        '余额不足待结算队列（审批增补课时后点击重试，双击防重扣）',
                        'Pending Settlement Queue (Idempotent Retry After Top-Up)',
                      )}
                    </div>
                    <div className="divide-y divide-[var(--separator)]">
                      {metrics?.settlement_pending_items.map((item) => (
                        <div
                          key={item.attendance_id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                        >
                          <div className="space-y-0.5">
                            <div className="font-medium">
                              {item.student_name} · {item.class_code}{' '}
                              {item.class_name}
                            </div>
                            <div className="text-[var(--text-3)]">
                              {item.reason}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setHourDrawer({
                                  open: true,
                                  mode: {
                                    kind: 'new_adjustment',
                                    defaultStudentId: item.student_id,
                                  },
                                })
                              }
                              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text)] cl-hover-fill"
                            >
                              {t('申请增补课时', 'Request Top-Up')}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleRetrySettlement(item.attendance_id)
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cl-hover-primary"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {t('重试结算', 'Retry Settle')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            {/* VIEW 4: LEAVE & MAKEUP */}
            {tab === 'leave' ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Leave requests */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
                    <span className="text-xs font-semibold">
                      {t('请假审批队列', 'Leave Requests')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setLeaveMakeupDrawer({
                          open: true,
                          mode: { kind: 'leave' },
                        })
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] cl-hover-fill"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('新建请假', 'New Leave')}
                    </button>
                  </div>
                  {leaves.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--text-3)]">
                      {t('暂无请假申请', 'No leave requests')}
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--separator)]">
                      {leaves.map((lv) => (
                        <div key={lv.id} className="p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="font-medium text-sm">
                              {lv.student_name} ·{' '}
                              <span className="text-xs text-[var(--text-2)]">
                                {lv.class_code}
                              </span>
                            </div>
                            <StatusPill
                              label={
                                lv.status === 'approved'
                                  ? t('已批准(免扣)', 'Approved')
                                  : lv.status === 'rejected'
                                    ? t('已驳回', 'Rejected')
                                    : t('待审核', 'Pending')
                              }
                              tone={
                                lv.status === 'approved'
                                  ? 'primary'
                                  : lv.status === 'rejected'
                                    ? 'danger'
                                    : 'warning'
                              }
                            />
                          </div>
                          <div className="text-xs text-[var(--text-2)]">
                            {lv.reason}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                            <span className="tabular-nums">
                              {formatSessionRange(
                                lv.session_start_at,
                                lv.session_end_at,
                              )}
                            </span>
                            {lv.status === 'pending' && isAcademic ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleReviewLeave(lv, 'approved')
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  {t('批准免扣', 'Approve')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleReviewLeave(lv, 'rejected')
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                                >
                                  <XCircle className="h-3 w-3" />
                                  {t('驳回', 'Reject')}
                                </button>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Makeup links */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
                    <span className="text-xs font-semibold">
                      {t('补课关联记录（防双扣校验）', 'Makeup Links (Anti-Double-Charge)')}
                    </span>
                    {isAcademic ? (
                      <button
                        type="button"
                        onClick={() =>
                          setLeaveMakeupDrawer({
                            open: true,
                            mode: { kind: 'makeup' },
                          })
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {t('安排补课', 'Arrange Makeup')}
                      </button>
                    ) : null}
                  </div>
                  {makeups.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--text-3)]">
                      {t(
                        '暂无补课关联；缺席扣课后可点右上角安排免费补课',
                        'No makeup links yet; arrange free makeup after absence charge',
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--separator)]">
                      {makeups.map((mk) => (
                        <div key={mk.id} className="p-4 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sm">
                              {mk.student_name} → {mk.makeup_class_code}
                            </span>
                            <StatusPill
                              label={
                                mk.charge_policy === 'free_makeup'
                                  ? t('免费补课(防双扣)', 'Free Makeup')
                                  : t('按次计费', 'Charge Once')
                              }
                              tone={
                                mk.charge_policy === 'free_makeup'
                                  ? 'primary'
                                  : 'info'
                              }
                            />
                          </div>
                          <div className="text-[var(--text-2)] tabular-nums">
                            {t('原出勤：', 'Orig: ')}
                            {mk.original_result} ({t('已扣', 'Charged')}{' '}
                            {mk.original_charged_minutes}m)
                          </div>
                          <div className="text-[var(--text-3)] tabular-nums">
                            {t('补课时间：', 'Makeup: ')}
                            {formatSessionRange(
                              mk.makeup_start_at,
                              mk.makeup_end_at,
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            {/* VIEW 5: HOURS & REPORTS */}
            {tab === 'hours' ? (
              <>
                {/* Separated Attendance vs Minute Consumption KPIs */}
                <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
                  <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('可用总课时（分钟）', 'Total Available')}
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold text-[var(--primary-text)] tabular-nums">
                      {metrics?.consumption_summary.available_minutes ?? 0}m
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      {t('冻结', 'Frozen')}:{' '}
                      {metrics?.consumption_summary.frozen_minutes ?? 0}m ·{' '}
                      {t('受限', 'Restr')}:{' '}
                      {metrics?.consumption_summary.restricted_minutes ?? 0}m
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('已结算消课（分钟）', 'Consumed (Settled)')}
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                      {metrics?.consumption_summary.consumed_minutes ?? 0}m
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      {t('失效子账', 'Expired')}:{' '}
                      {metrics?.consumption_summary.expired_minutes ?? 0}m
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('出勤统计口径（独立分列）', 'Attendance Stats (Separate)')}
                    </div>
                    <div className="mt-1.5 text-2xl font-semibold tabular-nums">
                      {metrics?.attendance_summary.present_count ?? 0} /{' '}
                      {metrics?.attendance_summary.total_records ?? 0}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                      {t('请假', 'Leave')}:{' '}
                      {metrics?.attendance_summary.excused_leave_count ?? 0} ·{' '}
                      {t('缺席', 'Absent')}:{' '}
                      {metrics?.attendance_summary.unexcused_absent_count ?? 0}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[var(--block)] p-4 cl-card-hover">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('全库账本守恒校验', 'Ledger Conservation')}
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5 text-lg font-semibold text-[var(--primary-text)]">
                      <ShieldCheck className="h-5 w-5" />
                      <span>
                        {metrics?.consumption_summary.ledger_balanced
                          ? t('平衡通过', 'Balanced')
                          : t('待核对', 'Check')}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {t('流水汇总 = 四类子账余额', 'Ledger sum == sub-accounts')}
                    </div>
                  </div>
                </div>

                {/* Action bar for Adjustments & CSV */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setHourDrawer({
                          open: true,
                          mode: { kind: 'new_adjustment' },
                        })
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cl-hover-fill"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('申请增减/冻结/到期', 'Request Adjustment')}
                    </button>
                    {isAcademic ? (
                      <button
                        type="button"
                        onClick={() =>
                          setHourDrawer({
                            open: true,
                            mode: { kind: 'csv_import' },
                          })
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cl-hover-fill"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {t('CSV 批量导入', 'CSV Import')}
                      </button>
                    ) : null}
                  </div>
                  {isAcademic ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleExportCsv('roster')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] cl-hover-block"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {t('导出脱敏点名册', 'Export Roster CSV')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportCsv('ledger')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] cl-hover-block"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {t('导出课时流水', 'Export Ledger CSV')}
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Hour packages */}
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="px-4 py-3 text-xs font-semibold border-b border-[var(--separator)]">
                      {t('课时包总览（分钟制 · 按效期优先消耗）', 'Hour Packages (Minute-Precision)')}
                    </div>
                    <div className="divide-y divide-[var(--separator)]">
                      {packages.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-3 px-4 py-3 text-xs cl-hover-block"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-sm text-[var(--text)]">
                              {p.student_name}{' '}
                              <span className="text-xs font-normal text-[var(--text-3)]">
                                · {p.course_name}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                              {t('来源', 'Ref')}: {p.source_ref} ·{' '}
                              {t('效期至', 'Exp')}: {p.expires_on}
                            </div>
                          </div>
                          <div className="text-right tabular-nums shrink-0">
                            <div className="font-semibold text-[var(--text)]">
                              {p.available_minutes}m{' '}
                              <span className="text-[11px] font-normal text-[var(--text-3)]">
                                ({p.display_lessons}
                                {t('课时', 'l')})
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {t('冻', 'F')}:{p.frozen_minutes}m · {t('限', 'R')}:
                              {p.restricted_minutes}m
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Hour adjustment approval queue */}
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="px-4 py-3 text-xs font-semibold border-b border-[var(--separator)]">
                      {t('课时调整与冻结审批队列（禁止自提自审）', 'Adjustment Approval Queue (No Self-Approval)')}
                    </div>
                    {adjustments.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[var(--text-3)]">
                        {t('暂无课时调整申请', 'No hour adjustment requests')}
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--separator)]">
                        {adjustments.map((adj) => (
                          <div key={adj.id} className="p-4 space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-sm">
                                {adj.student_name} · {adj.kind} ({adj.delta_minutes}m)
                              </span>
                              <StatusPill
                                label={adj.status}
                                tone={
                                  adj.status === 'approved'
                                    ? 'primary'
                                    : adj.status === 'rejected'
                                      ? 'danger'
                                      : 'warning'
                                }
                              />
                            </div>
                            <div className="text-[var(--text-2)]">{adj.reason}</div>
                            {adj.status === 'pending' && isReviewer ? (
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleReviewAdjustment(adj, 'approved')
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  {t('独立批准', 'Approve')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleReviewAdjustment(adj, 'rejected')
                                  }
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                                >
                                  <XCircle className="h-3 w-3" />
                                  {t('驳回', 'Reject')}
                                </button>
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        )}
      </main>

      {/* Independent Suspense boundary per lazy drawer */}
      <Suspense fallback={null}>
        <ScheduleDrawer
          open={scheduleDrawer.open}
          mode={scheduleDrawer.mode}
          resources={resources}
          classes={classes}
          onClose={() => setScheduleDrawer((s) => ({ ...s, open: false }))}
          onChanged={() => void refreshAllAndDetail()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ClassStudentDrawer
          open={classStudentDrawer.open}
          mode={classStudentDrawer.mode}
          resources={resources}
          classes={classes}
          students={students}
          onClose={() => setClassStudentDrawer((s) => ({ ...s, open: false }))}
          onChanged={() => void refreshAllAndDetail()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <LeaveMakeupDrawer
          open={leaveMakeupDrawer.open}
          mode={leaveMakeupDrawer.mode}
          students={students}
          sessions={sessions}
          onClose={() => setLeaveMakeupDrawer((s) => ({ ...s, open: false }))}
          onChanged={() => void refreshAllAndDetail()}
        />
      </Suspense>

      <Suspense fallback={null}>
        <HourLedgerDrawer
          open={hourDrawer.open}
          mode={hourDrawer.mode}
          resources={resources}
          students={students}
          packages={packages}
          onClose={() => setHourDrawer((s) => ({ ...s, open: false }))}
          onChanged={() => void refreshAllAndDetail()}
        />
      </Suspense>
    </div>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <HostPlatformProvider>
        <ClassesWorkbench />
      </HostPlatformProvider>
    </I18nProvider>
  )
}
