import {
  AlertTriangle,
  Award,
  BarChart3,
  Briefcase,
  Calendar,
  Clock,
  FileSpreadsheet,
  LogOut,
  RotateCcw,
  Search,
  ShieldAlert,
  UserPlus,
} from 'lucide-react'
import {
  DecisionBadge,
  ProcessStatusBadge,
  ProcessTypeBadge,
  UserAvatar,
  UserChip,
} from '@/components/OnboardingBadges'
import { AppSelect } from '@/components/ui/AppSelect'
import { useLocale } from '@/lib/i18n'
import type {
  DashboardSummary,
  EmployeeProcess,
  ProcessStatus,
  ProcessType,
} from '@/lib/types'

interface OverviewViewProps {
  dashboard: DashboardSummary | null
  processes: Array<EmployeeProcess>
  departments: Array<string>
  loading: boolean
  typeFilter: ProcessType | 'all'
  statusFilter: ProcessStatus | 'all'
  deptFilter: string
  probationSoonOnly: boolean
  keyword: string
  onTypeFilterChange: (val: ProcessType | 'all') => void
  onStatusFilterChange: (val: ProcessStatus | 'all') => void
  onDeptFilterChange: (val: string) => void
  onProbationSoonChange: (val: boolean) => void
  onKeywordChange: (val: string) => void
  onResetFilters: () => void
  onSelectProcess: (id: string, tab?: 'checklist' | 'probation') => void
  canExport?: boolean
  exporting?: boolean
  onExportExcel?: () => void
}

export function OverviewView({
  dashboard,
  processes,
  departments,
  loading,
  typeFilter,
  statusFilter,
  deptFilter,
  probationSoonOnly,
  keyword,
  onTypeFilterChange,
  onStatusFilterChange,
  onDeptFilterChange,
  onProbationSoonChange,
  onKeywordChange,
  onResetFilters,
  onSelectProcess,
  canExport = false,
  exporting = false,
  onExportExcel,
}: OverviewViewProps) {
  const { t } = useLocale()

  const hasActiveFilters =
    typeFilter !== 'all' ||
    statusFilter !== 'all' ||
    deptFilter !== 'all' ||
    probationSoonOnly ||
    keyword.trim() !== ''

  return (
    <div className="ob-safe-bottom -mx-4 flex-1 space-y-4 overflow-y-auto px-4 md:-mx-6 md:px-6">
      {/* 4 KPI 指标卡 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            onResetFilters()
            onTypeFilterChange('onboarding')
          }}
          className={`group flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left transition ob-card-hover ${
            typeFilter === 'onboarding' && !probationSoonOnly
              ? 'ring-2 ring-[var(--brand)]'
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('kpiActiveOnboarding')}
            </span>
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
              <UserPlus className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-[var(--text)]">
              {dashboard?.activeOnboarding ?? 0}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            onResetFilters()
            onTypeFilterChange('onboarding')
            onProbationSoonChange(true)
          }}
          className={`group flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left transition ob-card-hover ${
            probationSoonOnly ? 'ring-2 ring-[var(--warning)]' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('kpiProbationDueSoon')}
            </span>
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--warning-soft)] text-[var(--warning-text)]">
              <Award className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-[var(--warning-text)]">
              {dashboard?.probationDueSoon ?? 0}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            onResetFilters()
            onTypeFilterChange('offboarding')
          }}
          className={`group flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left transition ob-card-hover ${
            typeFilter === 'offboarding' ? 'ring-2 ring-[var(--danger)]' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('kpiActiveOffboarding')}
            </span>
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)]">
              <LogOut className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold tabular-nums text-[var(--text)]">
              {dashboard?.activeOffboarding ?? 0}
            </span>
          </div>
        </button>

        <div className="flex flex-col justify-between rounded-2xl bg-[var(--block)] p-3.5 text-left">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('kpiOverdueItems')}
            </span>
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)]">
              <AlertTriangle className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold tabular-nums ${
                (dashboard?.overdueItems ?? 0) > 0
                  ? 'text-[var(--danger-text)]'
                  : 'text-[var(--text)]'
              }`}
            >
              {dashboard?.overdueItems ?? 0}
            </span>
          </div>
        </div>
      </div>

      {/* 筛选工具栏 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full basis-full sm:w-auto sm:basis-auto sm:min-w-[200px] sm:flex-1 md:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
          <input
            type="text"
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
            placeholder={t('searchPlaceholder')}
            className="ob-input with-icon"
          />
        </div>

        <AppSelect
          variant="pill"
          value={typeFilter}
          onValueChange={(v) => onTypeFilterChange(v as ProcessType | 'all')}
          options={[
            { value: 'all', label: t('type_all') },
            { value: 'onboarding', label: t('type_onboarding') },
            { value: 'offboarding', label: t('type_offboarding') },
          ]}
        />

        <AppSelect
          variant="pill"
          value={statusFilter}
          onValueChange={(v) =>
            onStatusFilterChange(v as ProcessStatus | 'all')
          }
          options={[
            { value: 'all', label: t('status_all') },
            { value: 'in_progress', label: t('status_in_progress') },
            { value: 'probation_review', label: t('status_probation_review') },
            { value: 'completed', label: t('status_completed') },
          ]}
        />

        {departments.length > 0 && (
          <AppSelect
            variant="pill"
            value={deptFilter}
            onValueChange={onDeptFilterChange}
            options={[
              { value: 'all', label: t('deptAll') },
              ...departments.map((d) => ({ value: d, label: d })),
            ]}
          />
        )}

        <button
          type="button"
          onClick={() => onProbationSoonChange(!probationSoonOnly)}
          className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition md:h-8 ${
            probationSoonOnly
              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
              : 'bg-[var(--block)] text-[var(--text-2)] ob-hover-block hover:text-[var(--text)]'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>{t('probationSoonOnly')}</span>
        </button>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text-2)] transition ob-hover-fill hover:text-[var(--text)] md:h-8"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{t('resetFilters')}</span>
          </button>
        )}

        {canExport && onExportExcel && (
          <button
            type="button"
            disabled={exporting}
            onClick={onExportExcel}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text)] transition ob-hover-block disabled:opacity-50 sm:hidden"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{t('exportExcel')}</span>
          </button>
        )}
      </div>

      {/* 流程档案卡片网格（切 Tab / 筛选静默刷新，仅首屏空白时显示骨架） */}
      {loading && processes.length === 0 ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-52 animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
      ) : processes.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
          <Briefcase className="h-10 w-10 text-[var(--text-4)]" />
          <p className="mt-3 text-sm font-medium text-[var(--text)]">
            {t('noProcesses')}
          </p>
          <p className="mt-1 text-xs text-[var(--text-3)]">
            {t('noProcessesHint')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {processes.map((proc) => {
            const m = proc.metrics
            const isOff = proc.processType === 'offboarding'
            const mandatoryPending = m.mandatoryTotal - m.mandatoryCompleted
            return (
              <div
                key={proc.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectProcess(proc.id, 'checklist')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectProcess(proc.id, 'checklist')
                  }
                }}
                className="group flex cursor-pointer flex-col justify-between rounded-2xl bg-[var(--block)] p-4 text-left transition ob-card-hover"
              >
                <div>
                  {/* 顶部员工信息 + 状态徽章 */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <UserAvatar
                        userid={proc.employeeUserId}
                        name={proc.employeeName}
                        avatar={proc.employeeAvatar}
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--text)]">
                            {proc.employeeName}
                          </span>
                          <ProcessTypeBadge type={proc.processType} />
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                          {[proc.departmentName, proc.jobTitle]
                            .filter(Boolean)
                            .join(' · ') || proc.templateName}
                        </p>
                      </div>
                    </div>
                    <ProcessStatusBadge status={proc.status} />
                  </div>

                  {/* 高亮提示条：即将转正 / 离职未完结任务 / 逾期警告 */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {!isOff && m.probationDueSoon && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelectProcess(proc.id, 'probation')
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warning-text)] transition hover:opacity-90"
                      >
                        <Award className="h-3 w-3" />
                        {m.daysUntilProbation !== null &&
                        m.daysUntilProbation < 0
                          ? t('probationOverdue')
                          : m.daysUntilProbation === 0
                            ? t('probationToday')
                            : `${m.daysUntilProbation} ${t('probationDueIn')}`}
                      </button>
                    )}

                    {!isOff && proc.probationDecision !== 'pending' && (
                      <DecisionBadge decision={proc.probationDecision} />
                    )}

                    {isOff && proc.dootaskPendingTasks > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                        <AlertTriangle className="h-3 w-3" />
                        {proc.dootaskPendingTasks} {t('pendingDooTaskTasks')}
                      </span>
                    )}

                    {isOff &&
                      proc.status !== 'completed' &&
                      mandatoryPending > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
                          <ShieldAlert className="h-3 w-3" />
                          {t('mandatoryProgress')} {m.mandatoryCompleted}/
                          {m.mandatoryTotal}
                        </span>
                      )}

                    {m.overdueItems > 0 && proc.status !== 'completed' && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
                        {t('overdueTag')} {m.overdueItems}
                      </span>
                    )}
                  </div>

                  {/* 进度条 */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-2)]">
                        {t('progressLabel')} · {m.completedItems}/{m.totalItems}
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--text)]">
                        {m.progressPct}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isOff
                            ? mandatoryPending === 0
                              ? 'bg-[var(--brand)]'
                              : 'bg-[var(--danger)]'
                            : 'bg-[var(--brand)]'
                        }`}
                        style={{ width: `${m.progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* 底部关键日期与协作人头像 */}
                <div className="mt-3.5 border-t border-[var(--separator)] pt-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Calendar className="h-3 w-3" />
                      {isOff ? t('leaveDateLabel') : t('startDateLabel')}:{' '}
                      <strong className="font-medium text-[var(--text-2)]">
                        {proc.startDate}
                      </strong>
                    </span>
                    {!isOff && proc.probationEndDate && (
                      <span className="whitespace-nowrap">
                        {t('probationEndLabel')}: {proc.probationEndDate}
                      </span>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {proc.managerName && (
                      <UserChip
                        userid={proc.managerId}
                        name={proc.managerName}
                        avatar={proc.managerAvatar}
                        prefix={t('role_manager')}
                        size="xs"
                      />
                    )}
                    {proc.mentorName && (
                      <UserChip
                        userid={proc.mentorId}
                        name={proc.mentorName}
                        avatar={proc.mentorAvatar}
                        prefix={t('role_mentor')}
                        size="xs"
                      />
                    )}
                    {proc.itName && (
                      <UserChip
                        userid={proc.itId}
                        name={proc.itName}
                        avatar={proc.itAvatar}
                        prefix="IT"
                        size="xs"
                      />
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* 各部门清单按期完成率明细条 */}
      {dashboard && dashboard.departmentStats.length > 0 && (
        <div className="rounded-2xl bg-[var(--block)] p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
            <BarChart3 className="h-4 w-4 text-[var(--primary-text)]" />
            <span>{t('deptOnTimeTitle')}</span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {dashboard.departmentStats.map((d) => (
              <div
                key={d.departmentName}
                className="rounded-xl bg-[var(--block-2)] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold text-[var(--text)]">
                    {d.departmentName}
                  </span>
                  <span className="text-xs font-bold tabular-nums text-[var(--primary-text)]">
                    {d.onTimeRatePct}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className="h-full rounded-full bg-[var(--brand)]"
                    style={{ width: `${d.onTimeRatePct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-3)]">
                  <span>
                    {d.completedItems}/{d.totalItems} {t('deptItems')}
                  </span>
                  {d.overdueItems > 0 && (
                    <span className="text-[var(--danger-text)]">
                      {t('overdueTag')} {d.overdueItems}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
