import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  Cake,
  CalendarClock,
  ClipboardCheck,
  Download,
  FileBadge2,
  Filter,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { AppSelect } from '@/components/AppSelect'
import { BatchImportDrawer } from '@/components/BatchImportDrawer'
import { CelebrationsTab } from '@/components/CelebrationsTab'
import { CertificatesTab } from '@/components/CertificatesTab'
import { ContractRenewModal } from '@/components/ContractRenewModal'
import { CustomFieldsDrawer } from '@/components/CustomFieldsDrawer'
import { EmployeeDetailDrawer } from '@/components/EmployeeDetailDrawer'
import { EmployeeFormDrawer } from '@/components/EmployeeFormDrawer'
import { MovementFormDrawer } from '@/components/MovementFormDrawer'
import { MovementsTab } from '@/components/MovementsTab'
import { OrgChartTab } from '@/components/OrgChartTab'
import {
  PrintCertificateModal,
  type PrintableCertificate,
} from '@/components/PrintCertificateModal'
import { ProfileReviewDrawer } from '@/components/ProfileReviewDrawer'
import { SelfServiceChangeDrawer } from '@/components/SelfServiceChangeDrawer'
import {
  ContractAlertBadge,
  EmployeeStatusBadge,
  EmploymentTypeLabel,
  ProbationAlertBadge,
} from '@/components/StatusBadges'
import { UserAvatar } from '@/components/UserAvatar'
import { ApiError, api } from '@/lib/api'
import { confirmAction, showToast, useDooTask } from '@/lib/dootask'
import { exportEmployeesExcel, exportServerCsv } from '@/lib/export'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  CelebrationsResponse,
  CertificateRecord,
  CertificateTemplate,
  CustomFieldDef,
  DashboardData,
  DepartmentLite,
  Employee,
  MeResponse,
  Movement,
  OrgTreeResponse,
} from '@/lib/types'

type WorkbenchTab =
  | 'roster'
  | 'org'
  | 'movements'
  | 'certificates'
  | 'celebrations'

function RosterAppIcon() {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#3B7AE0] select-none">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 128 128"
        fill="none"
        className="h-5 w-5"
        aria-hidden="true"
      >
        <rect x="26" y="20" width="76" height="88" rx="14" fill="#FFFFFF" />
        <rect x="19" y="34" width="13" height="8" rx="4" fill="#FFFFFF" />
        <rect x="19" y="60" width="13" height="8" rx="4" fill="#FFFFFF" />
        <rect x="19" y="86" width="13" height="8" rx="4" fill="#FFFFFF" />
        <circle cx="52" cy="48" r="10" fill="#3B7AE0" />
        <path
          d="M37 73C37 64.8 43.6 59.5 52 59.5C60.4 59.5 67 64.8 67 73V74H37V73Z"
          fill="#3B7AE0"
        />
        <rect x="74" y="42" width="18" height="6" rx="3" fill="#3B7AE0" />
        <rect
          x="74"
          y="54"
          width="18"
          height="6"
          rx="3"
          fill="#3B7AE0"
          fillOpacity="0.45"
        />
        <rect
          x="74"
          y="66"
          width="14"
          height="6"
          rx="3"
          fill="#3B7AE0"
          fillOpacity="0.45"
        />
        <rect
          x="37"
          y="85"
          width="55"
          height="6"
          rx="3"
          fill="#3B7AE0"
          fillOpacity="0.32"
        />
      </svg>
    </span>
  )
}

export function RosterWorkbench() {
  const { status: hostStatus } = useDooTask()
  const { locale, t } = useLocale()

  const [tab, setTab] = useState<WorkbenchTab>(() => {
    if (typeof window === 'undefined') return 'roster'
    const qp = new URLSearchParams(window.location.search).get('tab')
    if (
      qp === 'org' ||
      qp === 'movements' ||
      qp === 'certificates' ||
      qp === 'celebrations'
    ) {
      return qp
    }
    return 'roster'
  })

  const [me, setMe] = useState<MeResponse | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [employees, setEmployees] = useState<Array<Employee>>([])
  const [departments, setDepartments] = useState<Array<DepartmentLite>>([])
  const [movements, setMovements] = useState<Array<Movement>>([])
  const [templates, setTemplates] = useState<Array<CertificateTemplate>>([])
  const [certRecords, setCertRecords] = useState<Array<CertificateRecord>>([])
  const [celebrations, setCelebrations] = useState<CelebrationsResponse | null>(
    null,
  )
  const [orgTree, setOrgTree] = useState<OrgTreeResponse | null>(null)
  const [customFields, setCustomFields] = useState<Array<CustomFieldDef>>([])

  const [hasLoaded, setHasLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [syncingOrg, setSyncingOrg] = useState(false)

  // Roster filters
  const [query, setQuery] = useState('')
  const [deptFilter, setDeptFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [contractFilter, setContractFilter] = useState('all')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)

  // Drawers & Modals
  const deepLinkConsumedRef = useRef(false)
  const [detailEmpId, setDetailEmpId] = useState<string | null>(null)
  const [detailRefreshKey, setDetailRefreshKey] = useState(0)
  const [empFormOpen, setEmpFormOpen] = useState(false)
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null)
  const [selfServiceEmp, setSelfServiceEmp] = useState<Employee | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [customFieldsOpen, setCustomFieldsOpen] = useState(false)
  const [renewEmp, setRenewEmp] = useState<Employee | null>(null)
  const [movFormOpen, setMovFormOpen] = useState(false)
  const [movPreselectEmpId, setMovPreselectEmpId] = useState<string | null>(
    null,
  )
  const [certPreselectEmpId, setCertPreselectEmpId] = useState<string | null>(
    null,
  )
  const [printingCert, setPrintingCert] =
    useState<PrintableCertificate | null>(null)

  const loadAll = useCallback(async () => {
    try {
      const [
        meRes,
        dashRes,
        empRes,
        deptRes,
        movRes,
        tplRes,
        certRes,
        celebRes,
        treeRes,
        cfRes,
      ] = await Promise.all([
        api.getMe(),
        api.getDashboard(),
        api.listEmployees(),
        api.getDepartments(),
        api.listMovements(),
        api.listCertTemplates(),
        api.listCertRecords(),
        api.getCelebrations(),
        api.getOrgTree(),
        api.listCustomFields(),
      ])
      setMe(meRes)
      setDashboard(dashRes)
      setEmployees(empRes.employees)
      setDepartments(deptRes.departments)
      setMovements(movRes.movements)
      setTemplates(tplRes.templates)
      setCertRecords(certRes.records)
      setCelebrations(celebRes)
      setOrgTree(treeRes)
      setCustomFields(cfRes.fields)
      setLoadError(null)
      setHasLoaded(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setLoadError(t('unauthorizedError'))
      } else {
        setLoadError(err instanceof Error ? err.message : t('loadingError'))
      }
      setHasLoaded(true)
    }
  }, [t])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadAll()
  }, [hostStatus, loadAll])

  // Consume deep-link ?employeeId=... (or ?employee_id=...) from global unified search
  useEffect(() => {
    if (!hasLoaded || loadError || deepLinkConsumedRef.current) return
    const sp = new URLSearchParams(window.location.search)
    const eid = sp.get('employeeId') || sp.get('employee_id')
    if (!eid) return
    deepLinkConsumedRef.current = true
    sp.delete('employeeId')
    sp.delete('employee_id')
    const nextUrl = `${window.location.pathname}${sp.toString() ? `?${sp.toString()}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    if (employees.some((e) => e.id === eid)) {
      setTab('roster')
      setDetailEmpId(eid)
    }
  }, [hasLoaded, loadError, employees])

  const isAdmin = me?.isAdmin ?? false

  const deptOptions = useMemo(() => {
    const names = Array.from(
      new Set([
        ...departments.map((d) => d.name),
        ...employees.map((e) => e.departmentName),
      ]),
    ).filter(Boolean)
    return [
      { value: 'all', label: t('allDepartments') },
      ...names.map((n) => ({ value: n, label: n })),
    ]
  }, [departments, employees, t])

  const filteredEmployees = useMemo(() => {
    const q = query.trim().toLowerCase()
    return employees.filter((e) => {
      if (deptFilter !== 'all' && e.departmentName !== deptFilter) return false
      if (statusFilter !== 'all' && e.status !== statusFilter) return false
      if (contractFilter !== 'all') {
        if (contractFilter === 'expired') {
          if (e.contractAlertTier !== 'expired') return false
        } else if (contractFilter === '15') {
          if (e.contractDaysLeft == null || e.contractDaysLeft > 15) return false
        } else if (contractFilter === '30') {
          if (e.contractDaysLeft == null || e.contractDaysLeft > 30) return false
        } else if (contractFilter === '60') {
          if (e.contractDaysLeft == null || e.contractDaysLeft > 60) return false
        }
      }
      if (!q) return true
      return (
        e.name.toLowerCase().includes(q) ||
        e.englishName.toLowerCase().includes(q) ||
        e.employeeNo.toLowerCase().includes(q) ||
        e.departmentName.toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q) ||
        e.phone.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q) ||
        e.workLocation.toLowerCase().includes(q)
      )
    })
  }, [employees, query, deptFilter, statusFilter, contractFilter])

  const activeFilterCount =
    (deptFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (contractFilter !== 'all' ? 1 : 0)
  const hasAnyFilter = query !== '' || activeFilterCount > 0

  const detailInitialEmp = useMemo(
    () => employees.find((e) => e.id === detailEmpId) ?? null,
    [employees, detailEmpId],
  )

  async function handleSyncOrg() {
    setSyncingOrg(true)
    try {
      const res = await api.syncOrg()
      await showToast(
        'success',
        t('orgSyncResult', {
          depts: res.departments,
          fetched: res.fetchedUsers,
          created: res.created,
          updated: res.updated,
        }),
      )
      await loadAll()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setSyncingOrg(false)
    }
  }

  async function handleExportEmployees(format: 'xlsx' | 'csv') {
    try {
      if (format === 'xlsx') {
        await exportEmployeesExcel(filteredEmployees, locale, customFields)
      } else {
        await exportServerCsv('employees')
      }
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  async function handleRegularizeEmployee(emp: Employee) {
    const ok = await confirmAction({
      title: t('regularizeConfirmTitle'),
      content: t('regularizeConfirmDesc', { name: emp.name }),
    })
    if (!ok) return
    try {
      await api.regularizeEmployee(emp.id)
      await showToast('success', t('regularizeSuccess'))
      refreshAllAndDetail()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  const refreshAllAndDetail = useCallback(() => {
    setDetailRefreshKey((k) => k + 1)
    void loadAll()
  }, [loadAll])

  const alertBadgeCount =
    (dashboard?.contractExpiring30 ?? 0) +
    (dashboard?.probationExpiring30 ?? 0) +
    (dashboard?.credentialExpiring30 ?? 0)

  const pendingReviewCount =
    dashboard?.pendingReviewCount ?? me?.pendingReviewCount ?? 0

  const tabs: Array<{ key: WorkbenchTab; label: string; badge?: number }> = [
    { key: 'roster', label: t('tabRoster') },
    { key: 'org', label: t('tabOrgChart') },
    { key: 'movements', label: t('tabMovements') },
    { key: 'certificates', label: t('tabCertificates') },
    {
      key: 'celebrations',
      label: t('tabCelebrations'),
      badge: alertBadgeCount,
    },
  ]

  return (
    <div className="flex h-[100dvh] min-h-0 w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Top Bar: Transparent, vertically centered with host capsule, zero bottom border */}
      <header className="rs-app-header shrink-0" data-slot="app-header">
        <div className="flex h-[var(--capsule-height,30px)] w-full min-w-0 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex shrink-0 items-center gap-2">
              <RosterAppIcon />
              <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
                {t('appName')}
              </h1>
            </div>

            {/* Desktop Segmented Tabs: concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
            <nav
              aria-label="Primary"
              className="hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none md:inline-flex"
            >
              {tabs.map((item) => {
                const active = tab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span className="leading-none">{item.label}</span>
                    {item.badge != null && item.badge > 0 && (
                      <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                        <span>{item.badge}</span>
                      </span>
                    )}
                  </button>
                )
              })}
            </nav>
          </div>

          {/* Right Header Actions: height matches var(--capsule-height, 30px) */}
          <div className="flex shrink-0 items-center gap-2">
            {isAdmin && tab === 'roster' && (
              <>
                <button
                  type="button"
                  disabled={syncingOrg}
                  onClick={() => void handleSyncOrg()}
                  className="hidden h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] rs-hover-block hover:text-[var(--text)] disabled:opacity-60 lg:inline-flex"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncingOrg ? 'animate-spin' : ''}`}
                  />
                  <span>{syncingOrg ? t('syncingOrg') : t('syncOrg')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingEmp(null)
                    setEmpFormOpen(true)
                  }}
                  className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3 text-xs font-semibold text-white rs-hover-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('addEmployee')}</span>
                  <span className="sm:hidden">{t('addShort')}</span>
                </button>
              </>
            )}
            {isAdmin && tab === 'movements' && (
              <button
                type="button"
                onClick={() => {
                  setMovPreselectEmpId(null)
                  setMovFormOpen(true)
                }}
                className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--brand)] px-3 text-xs font-semibold text-white rs-hover-primary"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('recordMovement')}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Primary Segmented Tabs */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex w-full overflow-x-auto rs-no-scrollbar rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] flex-1 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge != null && item.badge > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Content Area: Desktop pt-4 (16px exact gap), Mobile pt-0 */}
      <main
        data-slot="app-main"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(24px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(28px+var(--safe-area-bottom,0px))]"
      >
        {!hasLoaded ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-[92px] animate-pulse rounded-2xl bg-[var(--block)] p-4"
                />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
            <ShieldAlert className="h-8 w-8 text-[var(--warning-text)]" />
            <p className="mt-3 text-sm font-medium text-[var(--text)]">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white rs-hover-primary"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重试</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {!isAdmin && tab === 'roster' && (
              <div className="rounded-2xl bg-[var(--info-soft)] px-4 py-3 text-xs text-[var(--info-text)]">
                {t('selfViewBanner')}
              </div>
            )}

            {/* TAB 1: ROSTER DIRECTORY */}
            {tab === 'roster' && (
              <div className="space-y-4">
                {/* 4 Clickable KPI Cards (first content element -> 16px below header on desktop) */}
                <div className="grid grid-cols-2 gap-2.5 md:gap-3 lg:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all')
                      setContractFilter('all')
                    }}
                    className={`rounded-2xl bg-[var(--block)] p-4 text-left rs-card-hover ${
                      statusFilter === 'all' && contractFilter === 'all'
                        ? ''
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[var(--text-2)]">
                        {t('kpiActive')}
                      </span>
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
                        <Users className="h-4 w-4" />
                      </span>
                    </div>
                    <div className="mt-2 text-2xl font-bold leading-none tabular-nums text-[var(--text)]">
                      {dashboard?.totalActive ?? 0}
                    </div>
                    <div className="mt-2 truncate text-[11px] text-[var(--text-3)]">
                      {t('kpiActiveSub', {
                        regular: dashboard?.activeRegular ?? 0,
                        resigning: dashboard?.resigningCount ?? 0,
                      })}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setContractFilter('all')
                      setStatusFilter((prev) =>
                        prev === 'probation' ? 'all' : 'probation',
                      )
                    }}
                    className={`rounded-2xl bg-[var(--block)] p-4 text-left rs-card-hover ${
                      statusFilter === 'probation' ? 'rs-card-selected' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[var(--text-2)]">
                        {t('kpiProbation')}
                      </span>
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--info-soft)] text-[var(--info-text)]">
                        <UserCheck className="h-4 w-4" />
                      </span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-2xl font-bold leading-none tabular-nums text-[var(--text)]">
                        {dashboard?.probationCount ?? 0}
                      </span>
                      {(dashboard?.probationExpiring30 ?? 0) > 0 && (
                        <span className="inline-flex h-[18px] items-center rounded-full bg-[var(--warning-soft)] px-1.5 text-[10px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                          <span>30d {dashboard?.probationExpiring30}</span>
                        </span>
                      )}
                    </div>
                    <div className="mt-2 truncate text-[11px] text-[var(--text-3)]">
                      {t('kpiProbationSub', {
                        p30: dashboard?.probationExpiring30 ?? 0,
                        resigned: dashboard?.resignedCount ?? 0,
                      })}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all')
                      setContractFilter((prev) =>
                        prev === '60' ? 'all' : '60',
                      )
                    }}
                    className={`rounded-2xl bg-[var(--block)] p-4 text-left rs-card-hover ${
                      contractFilter !== 'all' ? 'rs-card-selected-danger' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[var(--text-2)]">
                        {t('kpiContractAlert')}
                      </span>
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--warning-soft)] text-[var(--warning-text)]">
                        <AlertTriangle className="h-4 w-4" />
                      </span>
                    </div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-2xl font-bold leading-none tabular-nums text-[var(--text)]">
                        {(dashboard?.contractExpiring60 ?? 0) +
                          (dashboard?.credentialExpiring60 ?? 0)}
                      </span>
                      {((dashboard?.contractExpired ?? 0) +
                        (dashboard?.credentialExpired ?? 0)) > 0 && (
                        <span className="inline-flex h-[18px] items-center rounded-full bg-[var(--danger-soft)] px-1.5 text-[10px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                          <span>
                            {t('contractExpired')}{' '}
                            {(dashboard?.contractExpired ?? 0) +
                              (dashboard?.credentialExpired ?? 0)}
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="mt-2 truncate text-[11px] text-[var(--text-3)]">
                      {t('kpiContractAlertSub', {
                        c60: dashboard?.contractExpiring60 ?? 0,
                        cred60: dashboard?.credentialExpiring60 ?? 0,
                        expired:
                          (dashboard?.contractExpired ?? 0) +
                          (dashboard?.credentialExpired ?? 0),
                      })}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTab('celebrations')}
                    className="rounded-2xl bg-[var(--block)] p-4 text-left rs-card-hover"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[var(--text-2)]">
                        {t('kpiCelebrations')}
                      </span>
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
                        <Cake className="h-4 w-4" />
                      </span>
                    </div>
                    <div className="mt-2 text-2xl font-bold leading-none tabular-nums text-[var(--text)]">
                      {(dashboard?.upcomingBirthdays30 ?? 0) +
                        (dashboard?.upcomingAnniversaries30 ?? 0)}
                    </div>
                    <div className="mt-2 truncate text-[11px] text-[var(--text-3)]">
                      {t('kpiCelebrationsSub', {
                        bday: dashboard?.upcomingBirthdays30 ?? 0,
                        anniv: dashboard?.upcomingAnniversaries30 ?? 0,
                      })}
                    </div>
                  </button>
                </div>

                {/* Filter Toolbar */}
                <div className="space-y-2.5">
                  <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                    <div className="flex min-w-0 flex-1 flex-col gap-2 md:flex-row md:items-center">
                      <div className="relative w-full min-w-0 md:max-w-xs md:flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                        <input
                          type="text"
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                          placeholder={t('searchPlaceholder')}
                          className="rs-input with-icon"
                        />
                      </div>

                      {/* Desktop Inline Filters */}
                      <div className="hidden items-center gap-2 md:flex">
                        <AppSelect
                          value={deptFilter}
                          onValueChange={setDeptFilter}
                          variant="pill"
                          options={deptOptions}
                        />
                        <AppSelect
                          value={statusFilter}
                          onValueChange={setStatusFilter}
                          variant="pill"
                          options={[
                            { value: 'all', label: t('allStatuses') },
                            { value: 'active', label: t('statusActive') },
                            { value: 'probation', label: t('statusProbation') },
                            { value: 'resigning', label: t('statusResigning') },
                            { value: 'resigned', label: t('statusResigned') },
                          ]}
                        />
                        <AppSelect
                          value={contractFilter}
                          onValueChange={setContractFilter}
                          variant="pill"
                          options={[
                            { value: 'all', label: t('allContracts') },
                            { value: 'expired', label: t('contractExpired') },
                            { value: '15', label: t('contract15') },
                            { value: '30', label: t('contract30') },
                            { value: '60', label: t('contract60') },
                          ]}
                        />
                        {hasAnyFilter && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuery('')
                              setDeptFilter('all')
                              setStatusFilter('all')
                              setContractFilter('all')
                            }}
                            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{t('resetFilters')}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Utility Actions (Mobile 2nd row, Desktop right-aligned) */}
                    <div className="flex shrink-0 items-center justify-between gap-2 md:justify-end">
                      {/* Mobile Filter Toggle */}
                      <button
                        type="button"
                        onClick={() => setMobileFilterOpen((v) => !v)}
                        className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-medium md:hidden ${
                          activeFilterCount > 0
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--block)] text-[var(--text-2)]'
                        }`}
                      >
                        <Filter className="h-3.5 w-3.5" />
                        <span>{t('filters')}</span>
                        {activeFilterCount > 0 && (
                          <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                            <span>{activeFilterCount}</span>
                          </span>
                        )}
                      </button>

                      {isAdmin && (
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setReviewOpen(true)}
                            className="inline-flex h-9 md:h-8 pointer-coarse:h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] rs-hover-block"
                          >
                            <ClipboardCheck className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                            <span>{t('profileReviewBtn')}</span>
                            {pendingReviewCount > 0 && (
                              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                                <span>{pendingReviewCount}</span>
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setImportOpen(true)}
                            className="inline-flex h-9 md:h-8 pointer-coarse:h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] rs-hover-block hover:text-[var(--text)]"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            <span>{t('batchImport')}</span>
                          </button>

                          <DropdownMenu.Root>
                            <DropdownMenu.Trigger asChild>
                              <button
                                type="button"
                                className="inline-flex h-9 md:h-8 pointer-coarse:h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] rs-hover-block hover:text-[var(--text)]"
                              >
                                <Download className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">
                                  {t('exportData')}
                                </span>
                              </button>
                            </DropdownMenu.Trigger>
                            <DropdownMenu.Portal>
                              <DropdownMenu.Content
                                align="end"
                                sideOffset={4}
                                collisionPadding={overlayCollisionPadding()}
                                className="z-[90] min-w-48 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)]"
                                style={{ boxShadow: 'var(--overlay-shadow)' }}
                              >
                                <DropdownMenu.Item
                                  onSelect={() =>
                                    void handleExportEmployees('xlsx')
                                  }
                                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                                >
                                  <Download className="h-4 w-4 text-[var(--text-2)]" />
                                  <span>{t('exportExcel')}</span>
                                </DropdownMenu.Item>
                                <DropdownMenu.Item
                                  onSelect={() =>
                                    void handleExportEmployees('csv')
                                  }
                                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                                >
                                  <Download className="h-4 w-4 text-[var(--text-2)]" />
                                  <span>{t('exportCsv')}</span>
                                </DropdownMenu.Item>
                                <DropdownMenu.Separator className="my-1 h-px bg-[var(--separator)]" />
                                <DropdownMenu.Item
                                  onSelect={() => setCustomFieldsOpen(true)}
                                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                                >
                                  <SlidersHorizontal className="h-4 w-4 text-[var(--text-2)]" />
                                  <span>{t('customFieldsBtn')}</span>
                                </DropdownMenu.Item>
                                <DropdownMenu.Item
                                  disabled={syncingOrg}
                                  onSelect={() => void handleSyncOrg()}
                                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)] lg:hidden"
                                >
                                  <RefreshCw className="h-4 w-4 text-[var(--text-2)]" />
                                  <span>{t('syncOrg')}</span>
                                </DropdownMenu.Item>
                              </DropdownMenu.Content>
                            </DropdownMenu.Portal>
                          </DropdownMenu.Root>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Mobile Collapsible Filters Panel */}
                  {mobileFilterOpen && (
                    <div className="space-y-2.5 rounded-2xl bg-[var(--block)] p-3.5 md:hidden">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <AppSelect
                          value={deptFilter}
                          onValueChange={setDeptFilter}
                          options={deptOptions}
                        />
                        <AppSelect
                          value={statusFilter}
                          onValueChange={setStatusFilter}
                          options={[
                            { value: 'all', label: t('allStatuses') },
                            { value: 'active', label: t('statusActive') },
                            { value: 'probation', label: t('statusProbation') },
                            { value: 'resigning', label: t('statusResigning') },
                            { value: 'resigned', label: t('statusResigned') },
                          ]}
                        />
                        <AppSelect
                          value={contractFilter}
                          onValueChange={setContractFilter}
                          options={[
                            { value: 'all', label: t('allContracts') },
                            { value: 'expired', label: t('contractExpired') },
                            { value: '15', label: t('contract15') },
                            { value: '30', label: t('contract30') },
                            { value: '60', label: t('contract60') },
                          ]}
                        />
                      </div>
                      {hasAnyFilter && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setQuery('')
                              setDeptFilter('all')
                              setStatusFilter('all')
                              setContractFilter('all')
                              setMobileFilterOpen(false)
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>{t('resetFilters')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Employee List: Desktop Table / Mobile Cards */}
                {filteredEmployees.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
                    <p className="text-sm font-semibold text-[var(--text)]">
                      {t('noEmployeesTitle')}
                    </p>
                    <p className="mt-1.5 text-xs text-[var(--text-3)]">
                      {t('noEmployeesDesc')}
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Desktop Table (>= 768px) */}
                    <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                      <div className="min-w-0 overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                              <th className="whitespace-nowrap py-3 pr-3 pl-4 font-medium">
                                {t('colEmployee')}
                              </th>
                              <th className="whitespace-nowrap px-3 py-3 font-medium">
                                {t('colDeptPosition')}
                              </th>
                              <th className="whitespace-nowrap px-3 py-3 font-medium">
                                {t('colStatus')}
                              </th>
                              <th className="whitespace-nowrap px-3 py-3 font-medium">
                                {t('colHireTenure')}
                              </th>
                              <th className="whitespace-nowrap px-3 py-3 font-medium">
                                {t('colContract')}
                              </th>
                              <th className="whitespace-nowrap px-3 py-3 font-medium">
                                {t('colContact')}
                              </th>
                              <th className="whitespace-nowrap py-3 pr-4 pl-3 text-right font-medium">
                                {t('colActions')}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--separator)]">
                            {filteredEmployees.map((emp) => (
                              <tr
                                key={emp.id}
                                onClick={() => setDetailEmpId(emp.id)}
                                className="group cursor-pointer transition-colors rs-hover-block"
                              >
                                <td className="whitespace-nowrap py-3 pr-3 pl-4">
                                  <div className="flex items-center gap-2.5">
                                    <UserAvatar
                                      name={emp.name}
                                      avatar={emp.avatar}
                                      userid={emp.userid}
                                      size="md"
                                    />
                                    <div className="min-w-0">
                                      <div className="font-semibold text-[var(--text)]">
                                        {emp.name}
                                      </div>
                                      <div className="font-mono text-[11px] text-[var(--text-3)]">
                                        {emp.employeeNo}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3">
                                  <div className="font-medium text-[var(--text)]">
                                    {emp.departmentName || '-'}
                                  </div>
                                  <div className="text-[11px] text-[var(--text-3)]">
                                    {emp.position || '-'}
                                    {emp.jobLevel ? ` · ${emp.jobLevel}` : ''}
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3">
                                  <div className="flex flex-col items-start gap-1">
                                    <div className="flex items-center gap-1.5">
                                      <EmployeeStatusBadge status={emp.status} />
                                      <EmploymentTypeLabel
                                        type={emp.employmentType}
                                      />
                                    </div>
                                    {emp.status === 'probation' && (
                                      <ProbationAlertBadge
                                        daysLeft={emp.probationDaysLeft}
                                        tier={emp.probationAlertTier}
                                      />
                                    )}
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                                  <div className="font-medium text-[var(--text)]">
                                    {locale === 'zh'
                                      ? emp.tenureLabelZh
                                      : emp.tenureLabelEn}
                                  </div>
                                  <div className="text-[11px] text-[var(--text-3)]">
                                    {emp.hireDate || '-'}
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3">
                                  <div className="flex flex-col items-start gap-1">
                                    <ContractAlertBadge
                                      daysLeft={emp.contractDaysLeft}
                                      tier={emp.contractAlertTier}
                                      contractType={emp.contractType}
                                    />
                                    {emp.contractType !== 'open_ended' &&
                                      emp.contractEndDate && (
                                        <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                                          {emp.contractEndDate}
                                        </span>
                                      )}
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3">
                                  <div className="tabular-nums text-[var(--text)]">
                                    {emp.phone || '-'}
                                  </div>
                                  <div className="max-w-[160px] truncate text-[11px] text-[var(--text-3)]">
                                    {emp.workLocation || emp.email || '-'}
                                  </div>
                                </td>
                                <td
                                  className="whitespace-nowrap py-3 pr-4 pl-3 text-right"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCertPreselectEmpId(emp.id)
                                        setTab('certificates')
                                      }}
                                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] opacity-0 invisible transition-opacity group-hover:opacity-100 group-hover:visible focus:opacity-100 focus:visible rs-hover-fill hover:text-[var(--text)]"
                                      title={t('issueCertificate')}
                                    >
                                      <FileBadge2 className="h-3.5 w-3.5" />
                                    </button>
                                    {isAdmin && (
                                      <DropdownMenu.Root>
                                        <DropdownMenu.Trigger asChild>
                                          <button
                                            type="button"
                                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
                                            aria-label="More"
                                          >
                                            <MoreHorizontal className="h-4 w-4" />
                                          </button>
                                        </DropdownMenu.Trigger>
                                        <DropdownMenu.Portal>
                                          <DropdownMenu.Content
                                            align="end"
                                            sideOffset={4}
                                            collisionPadding={overlayCollisionPadding()}
                                            className="z-[90] min-w-44 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)]"
                                            style={{
                                              boxShadow:
                                                'var(--overlay-shadow)',
                                            }}
                                          >
                                            <DropdownMenu.Item
                                              onSelect={() => {
                                                setEditingEmp(emp)
                                                setEmpFormOpen(true)
                                              }}
                                              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                                            >
                                              <Users className="h-4 w-4 text-[var(--text-2)]" />
                                              <span>{t('editProfile')}</span>
                                            </DropdownMenu.Item>
                                            <DropdownMenu.Item
                                              onSelect={() => setRenewEmp(emp)}
                                              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                                            >
                                              <CalendarClock className="h-4 w-4 text-[var(--text-2)]" />
                                              <span>{t('renewContract')}</span>
                                            </DropdownMenu.Item>
                                            <DropdownMenu.Item
                                              onSelect={() => {
                                                setMovPreselectEmpId(emp.id)
                                                setMovFormOpen(true)
                                              }}
                                              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                                            >
                                              <ArrowRightLeft className="h-4 w-4 text-[var(--text-2)]" />
                                              <span>{t('recordMovement')}</span>
                                            </DropdownMenu.Item>
                                            <DropdownMenu.Item
                                              onSelect={() => {
                                                setCertPreselectEmpId(emp.id)
                                                setTab('certificates')
                                              }}
                                              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs outline-none data-[highlighted]:bg-[var(--fill-hover)]"
                                            >
                                              <FileBadge2 className="h-4 w-4 text-[var(--text-2)]" />
                                              <span>
                                                {t('issueCertificate')}
                                              </span>
                                            </DropdownMenu.Item>
                                          </DropdownMenu.Content>
                                        </DropdownMenu.Portal>
                                      </DropdownMenu.Root>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Mobile Color-Block Cards (< 768px) */}
                    <div className="space-y-2.5 md:hidden">
                      {filteredEmployees.map((emp) => (
                        <div
                          key={emp.id}
                          onClick={() => setDetailEmpId(emp.id)}
                          className="cursor-pointer rounded-2xl bg-[var(--block)] p-4 rs-card-hover space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <UserAvatar
                                name={emp.name}
                                avatar={emp.avatar}
                                userid={emp.userid}
                                size="md"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="truncate text-sm font-semibold text-[var(--text)]">
                                    {emp.name}
                                  </span>
                                  <EmployeeStatusBadge status={emp.status} />
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[var(--text-3)]">
                                  <span className="font-mono">
                                    {emp.employeeNo}
                                  </span>
                                  <span>{emp.departmentName || '-'}</span>
                                  <span>{emp.position || '-'}</span>
                                </div>
                              </div>
                            </div>
                            <ContractAlertBadge
                              daysLeft={emp.contractDaysLeft}
                              tier={emp.contractAlertTier}
                              contractType={emp.contractType}
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-2.5 text-xs text-[var(--text-2)]">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                              <span>
                                {locale === 'zh'
                                  ? emp.tenureLabelZh
                                  : emp.tenureLabelEn}
                              </span>
                              <span>{emp.hireDate || '-'}</span>
                            </div>
                            <div
                              className="flex items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setCertPreselectEmpId(emp.id)
                                  setTab('certificates')
                                }}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text)]"
                              >
                                <FileBadge2 className="h-3.5 w-3.5" />
                                <span>{t('issueCertificate')}</span>
                              </button>
                              {isAdmin &&
                                (emp.contractAlertTier === 'expired' ||
                                  emp.contractAlertTier === 'urgent_15' ||
                                  emp.contractAlertTier === 'soon_30') && (
                                  <button
                                    type="button"
                                    onClick={() => setRenewEmp(emp)}
                                    className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-semibold text-[var(--primary-text)]"
                                  >
                                    {t('renewContract')}
                                  </button>
                                )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 2: ORG CHART & WORKFORCE ANALYTICS */}
            {tab === 'org' && (
              <OrgChartTab
                data={orgTree}
                onSelectEmployee={(id) => setDetailEmpId(id)}
              />
            )}

            {/* TAB 3: MOVEMENTS LEDGER */}
            {tab === 'movements' && (
              <MovementsTab
                movements={movements}
                isAdmin={isAdmin}
                onSelectEmployee={(id) => setDetailEmpId(id)}
                onRefresh={refreshAllAndDetail}
              />
            )}

            {/* TAB 4: CERTIFICATES & A4 PRINTING */}
            {tab === 'certificates' && (
              <CertificatesTab
                employees={employees}
                templates={templates}
                records={certRecords}
                defaultCompanyName={me?.companyName || '本公司'}
                preselectedEmployeeId={certPreselectEmpId}
                isAdmin={isAdmin}
                onPrint={(cert) => setPrintingCert(cert)}
                onRefresh={refreshAllAndDetail}
              />
            )}

            {/* TAB 5: CELEBRATIONS, PROBATION, CREDENTIAL & CONTRACT ALERTS */}
            {tab === 'celebrations' && (
              <CelebrationsTab
                data={celebrations}
                employees={employees}
                isAdmin={isAdmin}
                onRenewEmployee={(empId) => {
                  const found = employees.find((e) => e.id === empId)
                  if (found) setRenewEmp(found)
                }}
                onRegularizeEmployee={(empId) => {
                  const found = employees.find((e) => e.id === empId)
                  if (found) void handleRegularizeEmployee(found)
                }}
                onSelectEmployee={(empId) => setDetailEmpId(empId)}
                onRefresh={refreshAllAndDetail}
              />
            )}
          </div>
        )}
      </main>

      {/* Drawers & Modals */}
      <EmployeeDetailDrawer
        employeeId={detailEmpId}
        initialEmployee={detailInitialEmp}
        customFields={customFields}
        isAdmin={isAdmin}
        onClose={() => setDetailEmpId(null)}
        onEdit={(emp) => {
          setEditingEmp(emp)
          setEmpFormOpen(true)
        }}
        onSelfServiceEdit={(emp) => setSelfServiceEmp(emp)}
        onRenewContract={(emp) => setRenewEmp(emp)}
        onRegularize={(emp) => void handleRegularizeEmployee(emp)}
        onRecordMovement={(emp) => {
          setMovPreselectEmpId(emp.id)
          setMovFormOpen(true)
        }}
        onIssueCertificate={(emp) => {
          setDetailEmpId(null)
          setCertPreselectEmpId(emp.id)
          setTab('certificates')
        }}
        onPrintCertificate={(rec) =>
          setPrintingCert({
            certNo: rec.certNo,
            renderedTitle: rec.renderedTitle,
            renderedSubtitle: rec.renderedSubtitle,
            renderedBody: rec.renderedBody,
            renderedFooter: rec.renderedFooter,
            companyName: rec.companyName,
            issueDate: rec.issueDate,
          })
        }
        onDeleted={refreshAllAndDetail}
        refreshKey={detailRefreshKey}
      />

      <EmployeeFormDrawer
        open={empFormOpen}
        employee={editingEmp}
        employees={employees}
        departments={departments}
        customFields={customFields}
        onOpenChange={setEmpFormOpen}
        onSaved={() => refreshAllAndDetail()}
      />

      <BatchImportDrawer
        open={importOpen}
        customFields={customFields}
        onOpenChange={setImportOpen}
        onImported={refreshAllAndDetail}
      />

      <ProfileReviewDrawer
        open={reviewOpen}
        customFields={customFields}
        onOpenChange={setReviewOpen}
        onReviewed={refreshAllAndDetail}
      />

      <CustomFieldsDrawer
        open={customFieldsOpen}
        fields={customFields}
        onOpenChange={setCustomFieldsOpen}
        onChanged={refreshAllAndDetail}
      />

      <SelfServiceChangeDrawer
        open={Boolean(selfServiceEmp)}
        employee={selfServiceEmp}
        customFields={customFields}
        onOpenChange={(next) => {
          if (!next) setSelfServiceEmp(null)
        }}
        onSubmitted={refreshAllAndDetail}
      />

      <ContractRenewModal
        employee={renewEmp}
        onClose={() => setRenewEmp(null)}
        onRenewed={refreshAllAndDetail}
      />

      <MovementFormDrawer
        open={movFormOpen}
        employees={employees}
        departments={departments}
        preselectedEmployeeId={movPreselectEmpId}
        onOpenChange={setMovFormOpen}
        onCreated={refreshAllAndDetail}
      />

      <PrintCertificateModal
        certificate={printingCert}
        onClose={() => setPrintingCert(null)}
      />
    </div>
  )
}
