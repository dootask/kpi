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
  FileSpreadsheet,
  Plus,
  UserCheck,
} from 'lucide-react'
import { OverviewView } from '@/components/OverviewView'
import type { DrawerSubTab } from '@/components/ProcessDetailDrawer'
import {
  buildDualSheetExcelBase64,
  createExportShortLinkApi,
  fetchDashboard,
  fetchDepartments,
  fetchMe,
  fetchProcesses,
  fetchProjects,
  fetchTemplates,
} from '@/lib/api'
import {
  downloadDooTaskFile,
  getAppTokenSafe,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  DashboardSummary,
  DepartmentLite,
  DooTaskProjectLite,
  EmployeeProcess,
  MeResponse,
  ProcessStatus,
  ProcessTemplate,
  ProcessType,
} from '@/lib/types'

const MyOnboardingView = lazy(() =>
  import('@/components/MyOnboardingView').then((m) => ({
    default: m.MyOnboardingView,
  })),
)
const ProbationView = lazy(() =>
  import('@/components/ProbationView').then((m) => ({
    default: m.ProbationView,
  })),
)
const TemplatesView = lazy(() =>
  import('@/components/TemplatesView').then((m) => ({
    default: m.TemplatesView,
  })),
)
const ProcessDetailDrawer = lazy(() =>
  import('@/components/ProcessDetailDrawer').then((m) => ({
    default: m.ProcessDetailDrawer,
  })),
)
const NewProcessModal = lazy(() =>
  import('@/components/NewProcessModal').then((m) => ({
    default: m.NewProcessModal,
  })),
)
const TemplateEditorModal = lazy(() =>
  import('@/components/TemplateEditorModal').then((m) => ({
    default: m.TemplateEditorModal,
  })),
)

type ActiveTab = 'overview' | 'my' | 'probation' | 'templates'

function readInitialDeepLink(): {
  tab: ActiveTab
  processId: string | null
  drawerTab: DrawerSubTab
  hadParams: boolean
} {
  if (typeof window === 'undefined') {
    return {
      tab: 'overview',
      processId: null,
      drawerTab: 'checklist',
      hadParams: false,
    }
  }
  const url = new URL(window.location.href)
  const deepProcessId =
    url.searchParams.get('processId') || url.searchParams.get('process_id')
  const deepTemplateId =
    url.searchParams.get('templateId') || url.searchParams.get('template_id')
  const deepTab = url.searchParams.get('tab')
  let tab: ActiveTab = 'overview'
  let drawerTab: DrawerSubTab = 'checklist'
  let hadParams = Boolean(deepProcessId || deepTemplateId)

  if (
    deepTab === 'overview' ||
    deepTab === 'my' ||
    deepTab === 'probation' ||
    deepTab === 'templates'
  ) {
    tab = deepTab
    hadParams = true
  } else if (deepTemplateId) {
    tab = 'templates'
  }
  if (deepTab === 'probation' && deepProcessId) {
    drawerTab = 'probation'
  }
  return { tab, processId: deepProcessId, drawerTab, hadParams }
}

function TabChunkFallback() {
  return (
    <div className="ob-safe-bottom -mx-4 flex-1 space-y-3 overflow-y-auto px-4 md:-mx-6 md:px-6">
      <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    </div>
  )
}

export function OnboardingWorkbench() {
  const { locale, t } = useLocale()
  const initialLinkRef = useRef<ReturnType<typeof readInitialDeepLink> | null>(
    null,
  )
  if (!initialLinkRef.current) {
    initialLinkRef.current = readInitialDeepLink()
  }

  const [tab, setTab] = useState<ActiveTab>(initialLinkRef.current.tab)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null)
  const [processes, setProcesses] = useState<Array<EmployeeProcess>>([])
  const [allProcesses, setAllProcesses] = useState<Array<EmployeeProcess>>([])
  const [templates, setTemplates] = useState<Array<ProcessTemplate>>([])
  const [departments, setDepartments] = useState<Array<DepartmentLite>>([])
  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])

  const [initialLoading, setInitialLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  // 筛选状态（静默刷新，无骨架屏闪烁）
  const [typeFilter, setTypeFilter] = useState<ProcessType | 'all'>('all')
  const [statusFilter, setStatusFilter] = useState<ProcessStatus | 'all'>('all')
  const [deptFilter, setDeptFilter] = useState('all')
  const [probationSoonOnly, setProbationSoonOnly] = useState(false)
  const [keyword, setKeyword] = useState('')

  // 懒加载抽屉与弹窗
  const [selectedProcessId, setSelectedProcessId] = useState<string | null>(
    initialLinkRef.current.processId,
  )
  const [drawerInitialTab, setDrawerInitialTab] = useState<DrawerSubTab>(
    initialLinkRef.current.drawerTab,
  )
  const [drawerMounted, setDrawerMounted] = useState(
    Boolean(initialLinkRef.current.processId),
  )

  const [newProcessOpen, setNewProcessOpen] = useState(false)
  const [newProcessMounted, setNewProcessMounted] = useState(false)
  const [presetTemplate, setPresetTemplate] = useState<ProcessTemplate | null>(
    null,
  )

  const [tplModalOpen, setTplModalOpen] = useState(false)
  const [tplModalMounted, setTplModalMounted] = useState(false)
  const [editingTemplate, setEditingTemplate] =
    useState<ProcessTemplate | null>(null)

  const filtersRef = useRef({
    typeFilter,
    statusFilter,
    deptFilter,
    probationSoonOnly,
    keyword,
  })
  filtersRef.current = {
    typeFilter,
    statusFilter,
    deptFilter,
    probationSoonOnly,
    keyword,
  }
  const firstFilterMount = useRef(true)

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  const openProcessDrawer = useCallback(
    (id: string, subTab: DrawerSubTab = 'checklist') => {
      setDrawerInitialTab(subTab)
      setDrawerMounted(true)
      setSelectedProcessId(id)
    },
    [],
  )

  const openNewProcessModal = useCallback((tpl: ProcessTemplate | null) => {
    setPresetTemplate(tpl)
    setNewProcessMounted(true)
    setNewProcessOpen(true)
  }, [])

  const openTemplateModal = useCallback((tpl: ProcessTemplate | null) => {
    setEditingTemplate(tpl)
    setTplModalMounted(true)
    setTplModalOpen(true)
  }, [])

  // 清除深链查询参数
  useEffect(() => {
    if (typeof window === 'undefined' || !initialLinkRef.current?.hadParams) {
      return
    }
    const url = new URL(window.location.href)
    url.searchParams.delete('processId')
    url.searchParams.delete('process_id')
    url.searchParams.delete('templateId')
    url.searchParams.delete('template_id')
    url.searchParams.delete('tab')
    window.history.replaceState({}, '', url.pathname + url.search + url.hash)
  }, [])

  // 首屏单飞 Token + 并行拉取 /api/me、看板、流程、模板、部门、项目
  useEffect(() => {
    let cancelled = false
    async function bootOrRefresh() {
      await getAppTokenSafe()
      if (cancelled) return
      const f = filtersRef.current
      const [meRes, dashRes, procRes, allRes, tplRes, deptRes, projRes] =
        await Promise.all([
          fetchMe().catch(() => null),
          fetchDashboard().catch(() => null),
          fetchProcesses({
            type: f.typeFilter,
            status: f.statusFilter,
            department: f.deptFilter,
            probationSoon: f.probationSoonOnly,
            keyword: f.keyword,
          }).catch(() => null),
          fetchProcesses().catch(() => null),
          fetchTemplates().catch(() => null),
          fetchDepartments().catch(() => null),
          fetchProjects().catch(() => null),
        ])
      if (cancelled) return
      if (meRes) setMe(meRes)
      if (dashRes) setDashboard(dashRes)
      if (procRes) setProcesses(procRes.items ?? [])
      if (allRes) setAllProcesses(allRes.items ?? [])
      if (tplRes) setTemplates(tplRes.items ?? [])
      if (deptRes) setDepartments(deptRes.items ?? [])
      if (projRes) setProjects(projRes.items ?? [])
      setInitialLoading(false)
    }
    void bootOrRefresh()
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  // 筛选条件变化 -> 静默刷新列表（绝不闪骨架屏）
  useEffect(() => {
    if (firstFilterMount.current) {
      firstFilterMount.current = false
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void fetchProcesses({
        type: typeFilter,
        status: statusFilter,
        department: deptFilter,
        probationSoon: probationSoonOnly,
        keyword,
      })
        .then((res) => {
          if (!cancelled) setProcesses(res.items ?? [])
        })
        .catch(() => {})
    }, 160)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [typeFilter, statusFilter, deptFilter, probationSoonOnly, keyword])

  const deptNameList = useMemo(() => {
    const set = new Set<string>()
    for (const p of allProcesses) {
      if (p.departmentName) set.add(p.departmentName)
    }
    for (const d of departments) {
      if (d.name) set.add(d.name)
    }
    return Array.from(set)
  }, [allProcesses, departments])

  const onboardingProcesses = useMemo(
    () => allProcesses.filter((p) => p.processType === 'onboarding'),
    [allProcesses],
  )

  async function handleExportExcel() {
    setExporting(true)
    try {
      const { filename, contentBase64 } = await buildDualSheetExcelBase64(
        allProcesses,
        dashboard?.departmentStats ?? [],
        locale,
      )
      const signed = await createExportShortLinkApi({
        filename,
        contentBase64,
      })
      void showToast('success', t('toastExported'))
      await downloadDooTaskFile(signed.url, signed.filename)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const isAdmin = Boolean(me?.user?.isAdmin)
  const probationSoonBadge = dashboard?.probationDueSoon ?? 0

  const tabs: Array<{ id: ActiveTab; label: string; badge?: number }> = [
    { id: 'overview', label: t('tabOverview') },
    { id: 'my', label: t('tabMyOnboarding') },
    {
      id: 'probation',
      label: t('tabProbation'),
      badge: probationSoonBadge,
    },
    { id: 'templates', label: t('tabTemplates') },
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)] text-[var(--text)]">
      {/* 通透无底边顶栏（28x28 #84c56a 图标盒） */}
      <header className="ob-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#35B5AC' }}>
              <UserCheck className="h-4 w-4" />
            </div>
            <h1 className="truncate text-[15px] font-bold tracking-tight text-[var(--text)]">
              {t('appTitle')}
            </h1>
          </div>

          {/* 桌面端 >=768px 一级分段页签 */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-[10px] px-3 text-[13px] whitespace-nowrap transition-all duration-150 ${
                    active
                      ? 'bg-[var(--segment)] font-semibold text-[var(--text)] shadow-xs'
                      : 'font-medium text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* 右侧主操作按钮 */}
        <div className="flex shrink-0 items-center gap-2">
          {tab === 'overview' && allProcesses.length > 0 && (
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportExcel()}
              className="hidden h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text)] transition ob-hover-block disabled:opacity-50 sm:inline-flex md:h-8"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span>{t('exportExcel')}</span>
            </button>
          )}

          {tab === 'templates' && isAdmin ? (
            <button
              type="button"
              onClick={() => openTemplateModal(null)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3 text-[13px] font-medium whitespace-nowrap text-primary-foreground transition ob-hover-primary sm:px-3.5 md:h-8"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('newTemplate')}</span>
              <span className="sm:hidden">{t('newTemplateShort')}</span>
            </button>
          ) : isAdmin ? (
            <button
              type="button"
              onClick={() => openNewProcessModal(null)}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3 text-[13px] font-medium whitespace-nowrap text-primary-foreground transition ob-hover-primary sm:px-3.5 md:h-8"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t('initiateProcess')}</span>
              <span className="sm:hidden">{t('initiateShort')}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* 移动端 <768px 一级页签（严格对齐 shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1.5 text-[12px] transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="truncate">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="inline-flex h-[16px] min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[10px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主内容区：桌面 >=768px 全宽 px-6，header.bottom -> firstContent.top = 16px (md:pt-4) */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-0 md:px-6 md:pt-4">
        {tab === 'overview' && (
          <OverviewView
            dashboard={dashboard}
            processes={processes}
            departments={deptNameList}
            loading={initialLoading}
            typeFilter={typeFilter}
            statusFilter={statusFilter}
            deptFilter={deptFilter}
            probationSoonOnly={probationSoonOnly}
            keyword={keyword}
            onTypeFilterChange={setTypeFilter}
            onStatusFilterChange={setStatusFilter}
            onDeptFilterChange={setDeptFilter}
            onProbationSoonChange={setProbationSoonOnly}
            onKeywordChange={setKeyword}
            onResetFilters={() => {
              setTypeFilter('all')
              setStatusFilter('all')
              setDeptFilter('all')
              setProbationSoonOnly(false)
              setKeyword('')
            }}
            onSelectProcess={(id, sub) => openProcessDrawer(id, sub)}
            canExport={allProcesses.length > 0}
            exporting={exporting}
            onExportExcel={() => void handleExportExcel()}
          />
        )}

        {tab === 'my' && (
          <Suspense fallback={<TabChunkFallback />}>
            <MyOnboardingView
              allOnboardingProcesses={onboardingProcesses}
              isAdmin={isAdmin}
              onOpenProbation={(pid) => openProcessDrawer(pid, 'probation')}
              onChanged={triggerRefresh}
            />
          </Suspense>
        )}

        {tab === 'probation' && (
          <Suspense fallback={<TabChunkFallback />}>
            <ProbationView
              processes={allProcesses}
              onOpenProbation={(pid) => openProcessDrawer(pid, 'probation')}
            />
          </Suspense>
        )}

        {tab === 'templates' && (
          <Suspense fallback={<TabChunkFallback />}>
            <TemplatesView
              templates={templates}
              isAdmin={isAdmin}
              onUseTemplate={(tpl) => openNewProcessModal(tpl)}
              onEditTemplate={(tpl) => openTemplateModal(tpl)}
              onChanged={triggerRefresh}
            />
          </Suspense>
        )}
      </main>

      {/* 按需懒加载抽屉与弹窗 */}
      {drawerMounted && (
        <Suspense fallback={null}>
          <ProcessDetailDrawer
            processId={selectedProcessId}
            initialTab={drawerInitialTab}
            currentUser={me?.user ?? null}
            projects={projects}
            onClose={() => setSelectedProcessId(null)}
            onChanged={triggerRefresh}
          />
        </Suspense>
      )}

      {newProcessMounted && (
        <Suspense fallback={null}>
          <NewProcessModal
            open={newProcessOpen}
            initialTemplate={presetTemplate}
            templates={templates}
            departments={departments}
            projects={projects}
            currentUser={me?.user ?? null}
            defaultItUsers={me?.defaultItUsers ?? []}
            onClose={() => setNewProcessOpen(false)}
            onCreated={(detail) => {
              triggerRefresh()
              openProcessDrawer(detail.process.id, 'checklist')
            }}
          />
        </Suspense>
      )}

      {tplModalMounted && (
        <Suspense fallback={null}>
          <TemplateEditorModal
            open={tplModalOpen}
            editingTemplate={editingTemplate}
            onClose={() => setTplModalOpen(false)}
            onSaved={triggerRefresh}
          />
        </Suspense>
      )}
    </div>
  )
}
