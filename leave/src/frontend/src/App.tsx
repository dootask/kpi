import { useCallback, useEffect, useState } from 'react'
import { Calculator } from 'lucide-react'
import { Toaster } from 'sonner'
import { apiGet } from '@/lib/api'
import { HostProvider, showToast, useHost } from '@/lib/dootask'
import { I18nProvider, useT } from '@/lib/i18n'
import { SimulateDrawer } from '@/components/SimulateDrawer'
import { LedgerAdminTab } from '@/pages/LedgerAdminTab'
import { MyLeaveTab } from '@/pages/MyLeaveTab'
import { PolicyCloseTab } from '@/pages/PolicyCloseTab'
import { TeamCalendarTab } from '@/pages/TeamCalendarTab'
import type {
  BalanceSummary,
  DepartmentLite,
  DisputeRecord,
  EmployeeProfile,
  GrantBucket,
  HoldRecord,
  LeaveType,
  LedgerEntry,
  MeResponse,
  ShiftDefinition,
} from '@/lib/types'

type MainTab = 'my' | 'calendar' | 'ledger' | 'policy'

function AppLogoIcon() {
  return (
    <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#2B9E6F]">
      <svg viewBox="0 0 128 128" fill="none" className="size-7">
        <rect width="128" height="128" rx="32" fill="#2B9E6F" />
        <g transform="translate(64 64) scale(0.85) translate(-64 -64)">
          <rect x="22" y="28" width="84" height="78" rx="16" fill="#FFFFFF" />
          <rect x="40" y="16" width="10" height="22" rx="5" fill="#FFFFFF" />
          <rect x="78" y="16" width="10" height="22" rx="5" fill="#FFFFFF" />
          <rect x="34" y="44" width="60" height="7" rx="3.5" fill="#2B9E6F" fillOpacity="0.22" />
          <path d="M44 74L58 88L86 60" stroke="#2B9E6F" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    </span>
  )
}

function LeaveWorkspace() {
  const t = useT()
  const { status, theme } = useHost()
  const [tab, setTab] = useState<MainTab>('my')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [authError, setAuthError] = useState('')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [asOf, setAsOf] = useState('')
  const [balances, setBalances] = useState<BalanceSummary[]>([])
  const [buckets, setBuckets] = useState<GrantBucket[]>([])
  const [holds, setHolds] = useState<HoldRecord[]>([])
  const [ledger, setLedger] = useState<LedgerEntry[]>([])
  const [disputes, setDisputes] = useState<DisputeRecord[]>([])
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([])
  const [shifts, setShifts] = useState<ShiftDefinition[]>([])
  const [employees, setEmployees] = useState<EmployeeProfile[]>([])
  const [departments, setDepartments] = useState<DepartmentLite[]>([])
  const [simulateOpen, setSimulateOpen] = useState(false)

  const refresh = useCallback(async () => {
    try {
      setAuthError('')
      const [meRes, balRes, ltRes, shRes, empRes, deptRes, dspRes] = await Promise.all([
        apiGet<MeResponse>('/me'),
        apiGet<{
          as_of: string
          balances: BalanceSummary[]
          buckets: GrantBucket[]
          holds: HoldRecord[]
          ledger: LedgerEntry[]
        }>('/my/balance'),
        apiGet<{ leave_types: LeaveType[] }>('/leave-types'),
        apiGet<{ shifts: ShiftDefinition[] }>('/shifts'),
        apiGet<{ employees: EmployeeProfile[] }>('/employees'),
        apiGet<{ departments: DepartmentLite[] }>('/org/departments'),
        apiGet<{ disputes: DisputeRecord[] }>('/disputes'),
      ])
      setMe(meRes)
      setAsOf(balRes.as_of)
      setBalances(balRes.balances ?? [])
      setBuckets(balRes.buckets ?? [])
      setHolds(balRes.holds ?? [])
      setLedger(balRes.ledger ?? [])
      setLeaveTypes(ltRes.leave_types ?? [])
      setShifts(shRes.shifts ?? [])
      setEmployees(empRes.employees ?? [])
      setDepartments(deptRes.departments ?? [])
      setDisputes((dspRes.disputes ?? []).filter((d) => d.userid === meRes.userid))
      setHasLoaded(true)
    } catch (e) {
      const msg = (e as Error).message || t('无法连接到假期账户服务', 'Unable to connect to Leave Balance service')
      setAuthError(msg)
      if (hasLoaded) {
        await showToast('error', msg)
      }
      setHasLoaded(true)
    }
  }, [hasLoaded, t])

  useEffect(() => {
    if (status === 'loading') return
    void refresh()
  }, [status, refresh])

  const isHr = Boolean(me?.is_hr || me?.is_admin)
  const isReviewer = Boolean(me?.is_reviewer || me?.is_admin)
  const isAdmin = Boolean(me?.is_admin)
  const ledgerBadge =
    (me?.counters.reviewable_adjustments ?? 0) +
    (isHr ? (me?.counters.source_exceptions ?? 0) + (me?.counters.open_disputes ?? 0) : 0)

  const tabs: Array<{ key: MainTab; label: string; badge?: number; visible: boolean }> = [
    { key: 'my', label: t('我的假期', 'My Leave'), visible: true },
    { key: 'calendar', label: t('团队日历', 'Team Calendar'), visible: true },
    { key: 'ledger', label: t('权益台账', 'Ledger'), badge: ledgerBadge, visible: isHr || isReviewer },
    { key: 'policy', label: t('政策与年结', 'Policy & Close'), visible: isHr },
  ]
  const visibleTabs = tabs.filter((item) => item.visible)

  const renderTabBar = (mobile: boolean) => (
    <div
      className={`inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 ${
        mobile ? 'w-full overflow-x-auto lv-no-scrollbar' : ''
      }`}
    >
      {visibleTabs.map((item) => {
        const active = tab === item.key
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap transition-colors select-none ${
              mobile ? 'flex-1' : ''
            } ${
              active
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <span className="leading-none">{item.label}</span>
            {item.badge && item.badge > 0 ? (
              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--danger-text)]">
                <span>{item.badge}</span>
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="flex h-dvh flex-col bg-transparent text-[var(--text)]">
      {/* Transparent Full-Width App Header */}
      <header className="lv-app-header justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <AppLogoIcon />
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('假期账户', 'Leave Balance')}
          </span>
          <div className="ml-2 hidden md:block">{renderTabBar(false)}</div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setSimulateOpen(true)}
            style={{ height: 'var(--capsule-height, 30px)' }}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white lv-hover-primary whitespace-nowrap select-none"
          >
            <Calculator className="size-3.5 shrink-0" />
            <span>{t('试算', 'Simulate')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tab Strip */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        {renderTabBar(true)}
      </div>

      {/* Main Scrollable Area */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-28 animate-pulse rounded-2xl bg-[var(--block)]" />
            ))}
          </div>
        ) : authError && !me ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center space-y-2">
            <div className="text-sm font-semibold text-[var(--text)]">
              {t('请在工作台应用中心打开本应用', 'Please open this app from the workspace')}
            </div>
            <div className="text-xs text-[var(--text-3)]">{authError}</div>
          </div>
        ) : (
          <>
            {tab === 'my' && (
              <MyLeaveTab
                asOf={asOf}
                employee={me?.employee ?? null}
                balances={balances}
                buckets={buckets}
                holds={holds}
                ledger={ledger}
                disputes={disputes}
                leaveTypes={leaveTypes}
                isHr={isHr}
                onOpenSimulate={() => setSimulateOpen(true)}
                onRefresh={() => void refresh()}
              />
            )}
            {tab === 'calendar' && <TeamCalendarTab departments={departments} />}
            {tab === 'ledger' && (isHr || isReviewer) && (
              <LedgerAdminTab
                currentUserId={me?.userid ?? 0}
                isHr={isHr}
                isReviewer={isReviewer}
                employees={employees}
                departments={departments}
                leaveTypes={leaveTypes}
                onRefreshAll={() => void refresh()}
              />
            )}
            {tab === 'policy' && isHr && (
              <PolicyCloseTab
                isAdmin={isAdmin}
                employees={employees}
                departments={departments}
                leaveTypes={leaveTypes}
                shifts={shifts}
                onRefreshAll={() => void refresh()}
              />
            )}
          </>
        )}
      </main>

      <SimulateDrawer
        open={simulateOpen}
        onOpenChange={setSimulateOpen}
        currentUserId={me?.userid ?? 0}
        isHr={isHr}
        leaveTypes={leaveTypes}
        shifts={shifts}
        employees={employees}
        onHoldCreated={() => void refresh()}
      />

      <Toaster theme={theme} position="top-center" richColors />
    </div>
  )
}

export function App() {
  return (
    <I18nProvider>
      <HostProvider>
        <LeaveWorkspace />
      </HostProvider>
    </I18nProvider>
  )
}
