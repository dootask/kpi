import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckSquare,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  ListChecks,
  MinusSquare,
  Search,
  Square,
  Trash2,
  Upload,
} from 'lucide-react'
import {
  CaseTypeBadge,
  PriorityBadge,
  UserChip,
} from '#/components/TestBadges'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  ApiError,
  batchCasesApi,
  createExportShortLinkApi,
  createModuleApi,
  deleteModuleApi,
  duplicateCaseApi,
  fetchCases,
  updateModuleApi,
} from '#/lib/api'
import { CASE_PRIORITIES, CASE_TYPES, todayIsoDate } from '#/lib/domain'
import {
  confirmAction,
  downloadDooTaskFile,
  promptInput,
  showToast,
} from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type {
  AuthUser,
  CasePriority,
  CaseType,
  TestCase,
  TestModule,
} from '#/lib/types'

const CaseDrawer = lazy(() =>
  import('#/components/CaseDrawer').then((m) => ({ default: m.CaseDrawer })),
)
const ImportCasesModal = lazy(() =>
  import('#/components/ImportCasesModal').then((m) => ({
    default: m.ImportCasesModal,
  })),
)

interface CasesViewProps {
  projectId: number
  projectName: string
  currentUser: AuthUser | null
  createTrigger: number
  deepLinkCase?: TestCase | null
  onDeepLinkCaseConsumed?: () => void
  onDataChanged: () => void
}

interface TreeNode {
  module: TestModule
  children: Array<TreeNode>
  totalCases: number
}

function buildModuleTree(modules: Array<TestModule>): Array<TreeNode> {
  const byId = new Map<string, TreeNode>()
  for (const m of modules) {
    byId.set(m.id, { module: m, children: [], totalCases: m.caseCount })
  }
  const roots: Array<TreeNode> = []
  for (const m of modules) {
    const node = byId.get(m.id)!
    if (m.parentId && byId.has(m.parentId)) {
      byId.get(m.parentId)!.children.push(node)
    } else {
      roots.push(node)
    }
  }
  const sumCounts = (node: TreeNode): number => {
    let total = node.module.caseCount
    for (const c of node.children) total += sumCounts(c)
    node.totalCases = total
    return total
  }
  for (const r of roots) sumCounts(r)
  return roots
}

export interface CasesSnapshot {
  modules: Array<TestModule>
  cases: Array<TestCase>
  allCount: number
}

const casesCache = new Map<number, CasesSnapshot>()
const casesInFlight = new Map<number, Promise<CasesSnapshot>>()

export function fetchCasesSnapshotDedup(
  projectId: number,
  force = false,
): Promise<CasesSnapshot> {
  if (!force) {
    const existing = casesInFlight.get(projectId)
    if (existing) return existing
  }
  const promise = fetchCases({ projectId })
    .then((res) => {
      const snap: CasesSnapshot = {
        modules: res.modules ?? [],
        cases: res.items ?? [],
        allCount: res.allProjectCasesCount ?? (res.items ?? []).length,
      }
      casesCache.set(projectId, snap)
      return snap
    })
    .finally(() => {
      if (casesInFlight.get(projectId) === promise) {
        casesInFlight.delete(projectId)
      }
    })
  casesInFlight.set(projectId, promise)
  return promise
}

export function CasesView({
  projectId,
  projectName,
  currentUser,
  createTrigger,
  deepLinkCase,
  onDeepLinkCaseConsumed,
  onDataChanged,
}: CasesViewProps) {
  const { t } = useLocale()
  const initialCached = casesCache.get(projectId)
  const [modules, setModules] = useState<Array<TestModule>>(
    () => initialCached?.modules ?? [],
  )
  const [cases, setCases] = useState<Array<TestCase>>(
    () => initialCached?.cases ?? [],
  )
  const [allCount, setAllCount] = useState(() => initialCached?.allCount ?? 0)
  const [loading, setLoading] = useState(() => !initialCached)
  const [hasLoaded, setHasLoaded] = useState(() => Boolean(initialCached))

  // 筛选
  const [selectedModuleId, setSelectedModuleId] = useState<string>('all')
  const [priorityFilter, setPriorityFilter] = useState<CasePriority | 'all'>('all')
  const [typeFilter, setTypeFilter] = useState<CaseType | 'all'>('all')
  const [keyword, setKeyword] = useState('')
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set())

  // 批量勾选
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [batchPriorityVal, setBatchPriorityVal] = useState<string>('')
  const [batchMoveVal, setBatchMoveVal] = useState<string>('')

  // 抽屉与弹窗（首次打开后才按需挂载懒加载分包，保留退场动画状态）
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerMounted, setDrawerMounted] = useState(false)
  const [editingCase, setEditingCase] = useState<TestCase | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importMounted, setImportMounted] = useState(false)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    if (drawerOpen) setDrawerMounted(true)
  }, [drawerOpen])

  useEffect(() => {
    if (importOpen) setImportMounted(true)
  }, [importOpen])

  // 切换项目时复位筛选与选中，若有缓存则立即回填避免闪屏
  useEffect(() => {
    setSelectedModuleId('all')
    setSelectedIds(new Set())
    const cached = casesCache.get(projectId)
    if (cached) {
      setModules(cached.modules)
      setCases(cached.cases)
      setAllCount(cached.allCount)
      setHasLoaded(true)
    } else {
      setHasLoaded(false)
    }
  }, [projectId])

  // 响应顶栏主 CTA「新建用例」
  useEffect(() => {
    if (createTrigger <= 0) return
    setEditingCase(null)
    setDrawerOpen(true)
  }, [createTrigger])

  // 响应全局搜索深链直达用例详情抽屉
  useEffect(() => {
    if (!deepLinkCase) return
    setEditingCase(deepLinkCase)
    setDrawerOpen(true)
    onDeepLinkCaseConsumed?.()
  }, [deepLinkCase, onDeepLinkCaseConsumed])

  const loadData = useCallback(
    async (force = false) => {
      setLoading(true)
      try {
        const isDefaultQuery =
          selectedModuleId === 'all' &&
          priorityFilter === 'all' &&
          typeFilter === 'all' &&
          !keyword.trim()

        if (isDefaultQuery) {
          const snap = await fetchCasesSnapshotDedup(projectId, force)
          setCases(snap.cases)
          setModules(snap.modules)
          setAllCount(snap.allCount)
          setHasLoaded(true)
        } else {
          const res = await fetchCases({
            projectId,
            moduleId: selectedModuleId,
            priority: priorityFilter,
            caseType: typeFilter,
            keyword,
          })
          const nextCases = res.items ?? []
          const nextModules = res.modules ?? []
          const nextAllCount = res.allProjectCasesCount ?? nextCases.length
          setCases(nextCases)
          setModules(nextModules)
          setAllCount(nextAllCount)
          setHasLoaded(true)
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          return
        }
        await showToast('error', (err as Error).message)
      } finally {
        setLoading(false)
      }
    },
    [projectId, selectedModuleId, priorityFilter, typeFilter, keyword],
  )

  useEffect(() => {
    void loadData()
  }, [loadData])

  const moduleTree = useMemo(() => buildModuleTree(modules), [modules])

  const unassignedCount = useMemo(() => {
    const assigned = modules.reduce((acc, m) => acc + m.caseCount, 0)
    return Math.max(0, allCount - assigned)
  }, [modules, allCount])

  function toggleCollapse(id: string) {
    setCollapsedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function handleAddModule(parentId: string | null) {
    const name = await promptInput({
      title: parentId ? t('addSubModule') : t('addModule'),
      placeholder: '例如：用户认证 / 订单支付',
    })
    if (!name?.trim()) return
    try {
      const res = await createModuleApi({
        projectId,
        parentId,
        name: name.trim(),
      })
      setSelectedModuleId(res.module.id)
      await loadData(true)
      await showToast('success', `已创建模块「${res.module.name}」`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleRenameModule(mod: TestModule) {
    const name = await promptInput({
      title: t('renameModule'),
      value: mod.name,
      placeholder: '输入新的模块名称',
    })
    if (!name?.trim() || name.trim() === mod.name) return
    try {
      await updateModuleApi(mod.id, { name: name.trim() })
      await loadData(true)
      await showToast('success', '模块已重命名')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteModule(mod: TestModule) {
    const ok = await confirmAction({
      title: t('deleteModule'),
      content: `确定删除模块「${mod.name}」吗？该模块下的用例与子模块将自动归入上级模块。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteModuleApi(mod.id)
      if (selectedModuleId === mod.id) setSelectedModuleId('all')
      await loadData(true)
      await showToast('success', '模块已删除')
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  function toggleCaseSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAll() {
    if (cases.length > 0 && selectedIds.size === cases.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(cases.map((c) => c.id)))
    }
  }

  async function handleBatchPriority(p: string) {
    if (!p || selectedIds.size === 0) return
    setBatchPriorityVal('')
    const ok = await confirmAction({
      title: t('batchPriority'),
      content: `确定将已勾选的 ${selectedIds.size} 条用例优先级修改为 ${p} 吗？`,
    })
    if (!ok) return
    try {
      const res = await batchCasesApi({
        projectId,
        ids: Array.from(selectedIds),
        action: 'update_priority',
        priority: p as CasePriority,
      })
      await showToast('success', `已将 ${res.affected} 条用例修改为 ${p}`)
      setSelectedIds(new Set())
      await loadData(true)
      onDataChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleBatchMove(modVal: string) {
    if (!modVal || selectedIds.size === 0) return
    setBatchMoveVal('')
    const targetModId = modVal === '__unassigned__' ? null : modVal
    const targetModName =
      targetModId === null
        ? t('unassignedModule')
        : modules.find((m) => m.id === targetModId)?.name || '目标模块'
    const ok = await confirmAction({
      title: t('batchMoveModule'),
      content: `确定将已勾选的 ${selectedIds.size} 条用例移动到「${targetModName}」吗？`,
    })
    if (!ok) return
    try {
      const res = await batchCasesApi({
        projectId,
        ids: Array.from(selectedIds),
        action: 'move_module',
        moduleId: targetModId,
      })
      await showToast('success', `已移动 ${res.affected} 条用例`)
      setSelectedIds(new Set())
      await loadData(true)
      onDataChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleBatchDelete() {
    if (selectedIds.size === 0) return
    const ok = await confirmAction({
      title: t('batchDelete'),
      content: `确定永久删除已勾选的 ${selectedIds.size} 条测试用例吗？此操作不可恢复。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await batchCasesApi({
        projectId,
        ids: Array.from(selectedIds),
        action: 'delete',
      })
      await showToast('success', `已删除 ${res.affected} 条用例`)
      setSelectedIds(new Set())
      await loadData(true)
      onDataChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleQuickDuplicate(tc: TestCase) {
    try {
      const res = await duplicateCaseApi(tc.id)
      await showToast('success', `已复制为 ${res.testCase.caseCode}`)
      await loadData(true)
      onDataChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleExportExcel() {
    setExporting(true)
    try {
      const { buildCasesExportXlsxBase64 } = await import('#/lib/excel')
      const contentBase64 = await buildCasesExportXlsxBase64(cases, projectName)
      const filename = `test-cases-${projectId}-${todayIsoDate()}.xlsx`
      const res = await createExportShortLinkApi({
        filename,
        contentBase64,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      await downloadDooTaskFile(res.url, res.filename)
      await showToast('success', `已导出 ${cases.length} 条测试用例 (.xlsx)`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const priorityFilterOptions = [
    { value: 'all', label: t('priorityAll') },
    ...CASE_PRIORITIES.map((p) => ({ value: p, label: p })),
  ]

  const typeFilterOptions = [
    { value: 'all', label: t('typeAll') },
    ...CASE_TYPES.map((ct) => ({ value: ct, label: t(`type_${ct}`) })),
  ]

  const mobileModuleOptions = [
    { value: 'all', label: `${t('allModules')} (${allCount})` },
    ...modules.map((m) => ({ value: m.id, label: `${m.name} (${m.caseCount})` })),
    ...(unassignedCount > 0
      ? [{ value: 'unassigned', label: `${t('unassignedModule')} (${unassignedCount})` }]
      : []),
  ]

  const renderTreeNodes = (nodes: Array<TreeNode>, depth = 0) =>
    nodes.map((node) => {
      const { module: mod, children, totalCases } = node
      const active = selectedModuleId === mod.id
      const isCollapsed = collapsedIds.has(mod.id)
      const hasChildren = children.length > 0

      return (
        <div key={mod.id}>
          <div
            onClick={() => setSelectedModuleId(mod.id)}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`group flex min-h-8 cursor-pointer items-center justify-between gap-1 rounded-xl py-1 pr-2 text-xs transition ${
              active
                ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                : 'text-[var(--text-2)] th-hover-fill hover:text-[var(--text)]'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    toggleCollapse(mod.id)
                  }}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-[var(--fill)]"
                >
                  <ChevronRight
                    className={`h-3 w-3 transition-transform ${
                      isCollapsed ? '' : 'rotate-90'
                    }`}
                  />
                </button>
              ) : (
                <span className="inline-block w-4 shrink-0" />
              )}
              {active ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 opacity-75" />
              )}
              <span className="truncate">{mod.name}</span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <div className="flex items-center gap-0.5 opacity-0 invisible transition group-hover:opacity-100 group-hover:visible pointer-coarse:opacity-100 pointer-coarse:visible">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    void handleAddModule(mod.id)
                  }}
                  className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--fill-hover)]"
                  title={t('addSubModule')}
                >
                  <FolderPlus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    void handleRenameModule(mod)
                  }}
                  className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-[var(--fill-hover)]"
                  title={t('renameModule')}
                >
                  <Edit3 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    void handleDeleteModule(mod)
                  }}
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                  title={t('deleteModule')}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
              <span className="inline-flex min-w-[18px] justify-end text-[11px] tabular-nums opacity-70">
                {totalCases}
              </span>
            </div>
          </div>
          {hasChildren && !isCollapsed && renderTreeNodes(children, depth + 1)}
        </div>
      )
    })

  return (
    <div className="flex flex-col gap-3.5 lg:flex-row lg:items-start">
      {/* 桌面端左侧多级模块目录树 */}
      <aside className="hidden w-60 shrink-0 rounded-2xl bg-[var(--block)] p-3 lg:block">
        <div className="mb-2 flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
            <Layers className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{t('moduleTreeTitle')}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleAddModule(null)}
            className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-2)] transition th-hover-fill hover:text-[var(--primary-text)]"
            title={t('addModule')}
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => setSelectedModuleId('all')}
            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${
              selectedModuleId === 'all'
                ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                : 'text-[var(--text-2)] th-hover-fill hover:text-[var(--text)]'
            }`}
          >
            <span className="flex items-center gap-1.5">
              <ListChecks className="h-3.5 w-3.5" />
              <span>{t('allModules')}</span>
            </span>
            <span className="tabular-nums opacity-75">{allCount}</span>
          </button>

          {renderTreeNodes(moduleTree)}

          {unassignedCount > 0 && (
            <button
              type="button"
              onClick={() => setSelectedModuleId('unassigned')}
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${
                selectedModuleId === 'unassigned'
                  ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                  : 'text-[var(--text-3)] th-hover-fill hover:text-[var(--text)]'
              }`}
            >
              <span>{t('unassignedModule')}</span>
              <span className="tabular-nums">{unassignedCount}</span>
            </button>
          )}
        </div>
      </aside>

      {/* 右侧主区域：工具栏 + 批量操作条 + 用例表/卡片 */}
      <div className="min-w-0 flex-1 space-y-3">
        {/* 搜索与筛选工具栏 */}
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {/* 移动端模块切换器 + 新建模块 */}
            <div className="flex w-full items-center gap-2 lg:hidden">
              <div className="min-w-0 flex-1">
                <AppSelect
                  value={selectedModuleId}
                  onValueChange={setSelectedModuleId}
                  options={mobileModuleOptions}
                  variant="pill"
                  active={selectedModuleId !== 'all'}
                  className="w-full"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleAddModule(null)}
                className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition th-hover-block md:h-8"
              >
                <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                <span>模块</span>
              </button>
            </div>

            <div className="relative w-full md:min-w-[200px] md:max-w-xs md:flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('searchCasePlaceholder')}
                className="th-input with-icon !h-9 !rounded-full !bg-[var(--block)] md:!h-8"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <AppSelect
                variant="pill"
                value={priorityFilter}
                onValueChange={(v) =>
                  setPriorityFilter(v as CasePriority | 'all')
                }
                options={priorityFilterOptions}
              />
              <AppSelect
                variant="pill"
                value={typeFilter}
                onValueChange={(v) => setTypeFilter(v as CaseType | 'all')}
                options={typeFilterOptions}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition th-hover-block hover:text-[var(--text)] md:h-8"
            >
              <Upload className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
              <span>{t('importExcel')}</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={handleExportExcel}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] transition th-hover-block hover:text-[var(--text)] disabled:opacity-50 md:h-8"
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
              <span>{exporting ? '导出中...' : t('exportExcel')}</span>
            </button>
          </div>
        </div>

        {/* 批量勾选操作栏 */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--primary-soft)] px-3.5 py-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--primary-text)]">
              <span>{t('batchSelected', { n: selectedIds.size })}</span>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-[11px] font-medium underline opacity-80 hover:opacity-100"
              >
                {t('cancelSelect')}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <AppSelect
                variant="pill"
                value={batchPriorityVal}
                onValueChange={(v) => void handleBatchPriority(v)}
                placeholder={t('batchPriority')}
                options={CASE_PRIORITIES.map((p) => ({
                  value: p,
                  label: `设为 ${p}`,
                }))}
              />
              <AppSelect
                variant="pill"
                value={batchMoveVal}
                onValueChange={(v) => void handleBatchMove(v)}
                placeholder={t('batchMoveModule')}
                className="max-w-[200px]"
                options={[
                  { value: '__unassigned__', label: t('unassignedModule') },
                  ...modules.map((m) => ({ value: m.id, label: m.name })),
                ]}
              />
              <button
                type="button"
                onClick={() => void handleBatchDelete()}
                className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger)] px-3 text-xs font-medium text-white transition hover:bg-[var(--danger-hover)] md:h-8"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>{t('batchDelete')}</span>
              </button>
            </div>
          </div>
        )}

        {/* 加载/空态：已有缓存或已加载数据时静默刷新，不闪出全屏骨架屏 */}
        {loading && !hasLoaded ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-14 animate-pulse rounded-2xl bg-[var(--block)]"
              />
            ))}
          </div>
        ) : cases.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
            <FileSpreadsheet className="h-10 w-10 text-[var(--text-4)]" />
            <div className="mt-3 text-sm font-semibold text-[var(--text)]">
              {t('emptyCases')}
            </div>
            <div className="mt-1 text-xs text-[var(--text-3)]">
              {t('emptyCasesHint')}
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingCase(null)
                  setDrawerOpen(true)
                }}
                className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition th-hover-primary md:h-8 md:text-[13px]"
              >
                <span>{t('newCase')}</span>
              </button>
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--fill-button)] px-4 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] md:h-8 md:text-[13px]"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" />
                <span>{t('importExcel')}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* 桌面端结构化数据表 */}
            <div className="hidden overflow-x-auto rounded-2xl bg-[var(--block)] md:block">
              <table className="w-full min-w-[680px] table-fixed border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[11px] font-medium text-[var(--text-3)]">
                    <th className="w-10 py-2.5 pl-3.5 pr-1">
                      <button
                        type="button"
                        onClick={toggleSelectAll}
                        aria-label="全选"
                        className="inline-flex items-center justify-center text-[var(--text-3)] hover:text-[var(--primary-text)]"
                      >
                        {selectedIds.size === cases.length && cases.length > 0 ? (
                          <CheckSquare className="h-4 w-4 text-[var(--primary-text)]" />
                        ) : selectedIds.size > 0 ? (
                          <MinusSquare className="h-4 w-4 text-[var(--primary-text)]" />
                        ) : (
                          <Square className="h-4 w-4" />
                        )}
                      </button>
                    </th>
                    <th className="w-20 whitespace-nowrap py-2.5 pr-2">编号</th>
                    <th className="whitespace-nowrap py-2.5 pr-3">
                      用例标题 / 模块
                    </th>
                    <th className="w-16 whitespace-nowrap py-2.5 pr-2">优先级</th>
                    <th className="w-24 whitespace-nowrap py-2.5 pr-2">类型</th>
                    <th className="w-16 whitespace-nowrap py-2.5 pr-2">步骤</th>
                    <th className="w-28 whitespace-nowrap py-2.5 pr-2">负责人</th>
                    <th className="w-16 whitespace-nowrap py-2.5 pr-3.5 text-right">
                      操作
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {cases.map((tc) => {
                    const checked = selectedIds.has(tc.id)
                    return (
                      <tr
                        key={tc.id}
                        onClick={() => {
                          setEditingCase(tc)
                          setDrawerOpen(true)
                        }}
                        className={`cursor-pointer transition th-hover-block ${
                          checked ? 'bg-[var(--primary-soft)]/35' : ''
                        }`}
                      >
                        <td
                          className="py-3 pl-3.5 pr-1"
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleCaseSelected(tc.id)
                          }}
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-[var(--primary-text)]" />
                          ) : (
                            <Square className="h-4 w-4 text-[var(--text-4)]" />
                          )}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-2 font-mono text-[11px] font-semibold text-[var(--text-2)]">
                          {tc.caseCode}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="truncate font-medium text-[var(--text)]">
                            {tc.title}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                            <span className="truncate">{tc.modulePath}</span>
                            {tc.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="whitespace-nowrap py-3 pr-2">
                          <PriorityBadge priority={tc.priority} />
                        </td>
                        <td className="whitespace-nowrap py-3 pr-2">
                          <CaseTypeBadge caseType={tc.caseType} />
                        </td>
                        <td className="whitespace-nowrap py-3 pr-2 tabular-nums text-[var(--text-2)]">
                          {tc.steps.length} 步
                        </td>
                        <td className="py-3 pr-2">
                          <UserChip
                            userid={tc.ownerId}
                            name={tc.ownerName}
                            avatar={tc.ownerAvatar}
                          />
                        </td>
                        <td
                          className="py-3 pr-3.5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => void handleQuickDuplicate(tc)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition th-hover-fill hover:text-[var(--text)]"
                            title={t('duplicateCase')}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* 窄屏（<768px）色块卡片列表：零横向滚动 */}
            <div className="space-y-2 md:hidden">
              {cases.map((tc) => {
                const checked = selectedIds.has(tc.id)
                return (
                  <div
                    key={tc.id}
                    onClick={() => {
                      setEditingCase(tc)
                      setDrawerOpen(true)
                    }}
                    className={`rounded-2xl bg-[var(--block)] p-3.5 transition ${
                      checked ? 'ring-2 ring-inset ring-[var(--brand)]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleCaseSelected(tc.id)
                          }}
                          className="mt-0.5 shrink-0"
                        >
                          {checked ? (
                            <CheckSquare className="h-4 w-4 text-[var(--primary-text)]" />
                          ) : (
                            <Square className="h-4 w-4 text-[var(--text-4)]" />
                          )}
                        </button>
                        <span className="font-mono text-[11px] font-semibold text-[var(--text-2)]">
                          {tc.caseCode}
                        </span>
                        <PriorityBadge priority={tc.priority} />
                        <CaseTypeBadge caseType={tc.caseType} />
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleQuickDuplicate(tc)
                        }}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-2)]"
                        title={t('duplicateCase')}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mt-2 text-[14px] font-semibold leading-snug text-[var(--text)]">
                      {tc.title}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                      <span className="truncate">{tc.modulePath}</span>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums">{tc.steps.length} 步</span>
                        <UserChip
                          userid={tc.ownerId}
                          name={tc.ownerName}
                          avatar={tc.ownerAvatar}
                        />
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      {drawerMounted && (
        <Suspense fallback={null}>
          <CaseDrawer
            open={drawerOpen}
            projectId={projectId}
            modules={modules}
            defaultModuleId={selectedModuleId}
            editingCase={editingCase}
            currentUser={currentUser}
            onClose={() => setDrawerOpen(false)}
            onSaved={() => {
              void loadData(true)
              onDataChanged()
            }}
            onSelectCase={(tc) => setEditingCase(tc)}
          />
        </Suspense>
      )}

      {importMounted && (
        <Suspense fallback={null}>
          <ImportCasesModal
            open={importOpen}
            projectId={projectId}
            projectName={projectName}
            modules={modules}
            defaultModuleId={selectedModuleId}
            onClose={() => setImportOpen(false)}
            onImported={() => {
              void loadData(true)
              onDataChanged()
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
