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
  LayoutGrid,
  PanelLeft,
  Plus,
  Sparkles,
  Table2,
  TableProperties,
} from 'lucide-react'
import { Toaster } from 'sonner'
import { Sidebar } from '@/components/Sidebar'
import {
  TableGridView,
  type GridPastePayload,
} from '@/components/TableGridView'
import { Toolbar } from '@/components/Toolbar'
import { ViewTabsBar } from '@/components/ViewTabsBar'
import {
  ApiError,
  batchCreateRecordsApi,
  batchDeleteRecordsApi,
  connectTableEvents,
  createFieldApi,
  createRecordApi,
  createTableApi,
  createWorkbookApi,
  deleteFieldApi,
  deleteRecordApi,
  deleteTableApi,
  deleteWorkbookApi,
  fetchTableDetail,
  fetchTemplates,
  fetchWorkbooks,
  updateFieldApi,
  updateRecordApi,
  updateTableApi,
  updateWorkbookApi,
} from '@/lib/api'
import {
  confirmAction,
  openDooTaskAI,
  openDooTaskAddTask,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import {
  buildTaskPayloadFromRecord,
  filterAndSortRecords,
} from '@/lib/format'
import {
  initFormulaEngine,
  recomputeAllRecordsLocally,
  recomputeRecordLocally,
} from '@/lib/formula-engine'
import { useLocale } from '@/lib/i18n'
import type {
  CellValue,
  Field,
  FieldConfig,
  FieldType,
  FilterCondition,
  FormatRule,
  SortRule,
  SummaryAggType,
  TableDetail,
  TableRecord,
  TableSummary,
  TemplateInfo,
  TopTab,
  ViewConfig,
  Workbook,
} from '@/lib/types'

const KanbanView = lazy(() =>
  import('@/components/KanbanView').then((m) => ({ default: m.KanbanView })),
)
const TemplatesView = lazy(() =>
  import('@/components/TemplatesView').then((m) => ({
    default: m.TemplatesView,
  })),
)
const RecordDetailDrawer = lazy(() =>
  import('@/components/RecordDetailDrawer').then((m) => ({
    default: m.RecordDetailDrawer,
  })),
)
const FieldEditorModal = lazy(() =>
  import('@/components/FieldEditorModal').then((m) => ({
    default: m.FieldEditorModal,
  })),
)
const FormatRulesModal = lazy(() =>
  import('@/components/FormatRulesModal').then((m) => ({
    default: m.FormatRulesModal,
  })),
)
const WorkbookModal = lazy(() =>
  import('@/components/WorkbookModal').then((m) => ({
    default: m.WorkbookModal,
  })),
)
const TableNameModal = lazy(() =>
  import('@/components/WorkbookModal').then((m) => ({
    default: m.TableNameModal,
  })),
)
const ImportModal = lazy(() =>
  import('@/components/ImportModal').then((m) => ({ default: m.ImportModal })),
)
const ShareDialogModal = lazy(() =>
  import('@/components/ShareDialogModal').then((m) => ({
    default: m.ShareDialogModal,
  })),
)

const LAST_TABLE_STORAGE_KEY = 'dootask:tables:lastTableId'

interface DeepLinkParams {
  baseId: string | null
  tableId: string | null
  recordId: string | null
}

function readDeepLinkParams(): DeepLinkParams {
  if (typeof window === 'undefined') {
    return { baseId: null, tableId: null, recordId: null }
  }
  const params = new URLSearchParams(window.location.search)
  const baseId =
    params.get('base_id')?.trim() || params.get('workbook_id')?.trim() || null
  const tableId = params.get('table_id')?.trim() || null
  const recordId = params.get('record_id')?.trim() || null
  return { baseId, tableId, recordId }
}

function readCachedTableId(): string | null {
  try {
    return window.localStorage.getItem(LAST_TABLE_STORAGE_KEY) || null
  } catch {
    return null
  }
}

function writeCachedTableId(tableId: string | null): void {
  try {
    if (tableId) {
      window.localStorage.setItem(LAST_TABLE_STORAGE_KEY, tableId)
    } else {
      window.localStorage.removeItem(LAST_TABLE_STORAGE_KEY)
    }
  } catch {
    // ignore storage quota / private mode
  }
}

export function App() {
  const { locale, t } = useLocale()
  const { status: hostStatus, theme } = useDooTask()

  // Top-level navigation & layout
  const [activeTab, setActiveTab] = useState<TopTab>('grid')
  const [sidebarDesktopOpen, setSidebarDesktopOpen] = useState(true)
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false)

  // Data state
  const [workbooks, setWorkbooks] = useState<Workbook[]>([])
  const [templates, setTemplates] = useState<TemplateInfo[]>([])
  const [activeWorkbookId, setActiveWorkbookId] = useState<string | null>(null)
  const [activeTableId, setActiveTableId] = useState<string | null>(null)
  const [tableDetail, setTableDetail] = useState<TableDetail | null>(null)
  const [loadingBoot, setLoadingBoot] = useState(true)
  const [loadingTable, setLoadingTable] = useState(false)
  const [sseConnected, setSseConnected] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [formulaEngineReady, setFormulaEngineReady] = useState(false)

  // Multi-view & active view state
  const [views, setViews] = useState<ViewConfig[]>([])
  const [activeViewId, setActiveViewId] = useState<string | null>(null)
  const [keyword, setKeyword] = useState('')
  const [filters, setFilters] = useState<FilterCondition[]>([])
  const [sorts, setSorts] = useState<SortRule[]>([])
  const [groupByFieldId, setGroupByFieldId] = useState<string | null>(null)
  const [kanbanFieldId, setKanbanFieldId] = useState<string | null>(null)
  const [summaryConfig, setSummaryConfig] = useState<
    Record<string, SummaryAggType>
  >({})
  const [hiddenFieldIds, setHiddenFieldIds] = useState<string[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // Modals & Drawers
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null)
  const [createDrawer, setCreateDrawer] = useState<{
    open: boolean
    initialCells?: Record<string, CellValue>
  }>({ open: false })
  const [autoFocusRecordId, setAutoFocusRecordId] = useState<string | null>(
    null,
  )
  const [fieldModal, setFieldModal] = useState<{
    open: boolean
    field: Field | null
    defaultType?: FieldType
  }>({ open: false, field: null })
  const [workbookModal, setWorkbookModal] = useState<{
    open: boolean
    workbook: Workbook | null
  }>({ open: false, workbook: null })
  const [tableModal, setTableModal] = useState<{
    open: boolean
    workbookId: string | null
    table: TableSummary | null
  }>({ open: false, workbookId: null, table: null })
  const [importOpen, setImportOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [formatRulesOpen, setFormatRulesOpen] = useState(false)

  // Sticky-mount flags so lazy overlays never fetch on initial load yet keep exit animations intact
  const [mountedOverlays, setMountedOverlays] = useState({
    detail: false,
    field: false,
    formatRules: false,
    workbook: false,
    table: false,
    importModal: false,
    share: false,
  })

  useEffect(() => {
    const next = {
      detail: mountedOverlays.detail || Boolean(detailRecordId) || createDrawer.open,
      field: mountedOverlays.field || fieldModal.open,
      formatRules: mountedOverlays.formatRules || formatRulesOpen,
      workbook: mountedOverlays.workbook || workbookModal.open,
      table: mountedOverlays.table || tableModal.open,
      importModal: mountedOverlays.importModal || importOpen,
      share: mountedOverlays.share || shareOpen,
    }
    if (
      next.detail !== mountedOverlays.detail ||
      next.field !== mountedOverlays.field ||
      next.formatRules !== mountedOverlays.formatRules ||
      next.workbook !== mountedOverlays.workbook ||
      next.table !== mountedOverlays.table ||
      next.importModal !== mountedOverlays.importModal ||
      next.share !== mountedOverlays.share
    ) {
      setMountedOverlays(next)
    }
  }, [
    detailRecordId,
    createDrawer.open,
    fieldModal.open,
    formatRulesOpen,
    workbookModal.open,
    tableModal.open,
    importOpen,
    shareOpen,
    mountedOverlays,
  ])

  const tableDetailRef = useRef<TableDetail | null>(null)
  tableDetailRef.current = tableDetail
  const viewsRef = useRef<ViewConfig[]>([])
  viewsRef.current = views
  const activeViewIdRef = useRef<string | null>(null)
  activeViewIdRef.current = activeViewId
  const activeTabRef = useRef<TopTab>('grid')
  activeTabRef.current = activeTab
  const preloadedTableIdRef = useRef<string | null>(null)
  const pendingDeepLinkRecordRef = useRef<{
    tableId: string | null
    recordId: string
  } | null>(null)

  // Initialize MoonBit isomorphic formula engine on mount (Wasm-GC -> JS fallback)
  useEffect(() => {
    void initFormulaEngine().then(() => setFormulaEngineReady(true))
  }, [])

  const applyViewToState = useCallback(
    (view: ViewConfig, tableFields: Field[], switchTopTab = true) => {
      setActiveViewId(view.id)
      if (switchTopTab && activeTabRef.current !== 'templates') {
        setActiveTab(view.type)
      }
      setFilters(view.filters ?? [])
      setSorts(view.sorts ?? [])
      setGroupByFieldId(view.group_by_field_id ?? null)
      setSummaryConfig(view.summary ?? {})
      setHiddenFieldIds(view.hidden_field_ids ?? [])
      const firstSelect = tableFields.find((f) => f.type === 'select')
      setKanbanFieldId(view.kanban_field_id ?? firstSelect?.id ?? null)
    },
    [],
  )

  const applyLoadedTableDetail = useCallback(
    (detail: TableDetail) => {
      const tableId = detail.table.id
      setTableDetail(detail)
      setSelectedIds(new Set())

      const normalizedViews: ViewConfig[] =
        detail.views && detail.views.length > 0
          ? detail.views
          : [
              {
                id: 'view_grid',
                type: 'grid',
                name: t('viewDefaultGrid'),
              },
            ]
      setViews(normalizedViews)

      const preserved =
        tableDetailRef.current?.table.id === tableId &&
        activeViewIdRef.current
          ? normalizedViews.find((v) => v.id === activeViewIdRef.current)
          : null
      const targetView = preserved ?? normalizedViews[0]
      applyViewToState(targetView, detail.fields, !preserved)
    },
    [applyViewToState, t],
  )

  // Load workbooks & templates (and optionally preload cached table in parallel on cold boot)
  const refreshWorkbooks = useCallback(
    async (
      preferTableId?: string | null,
      preloadTableId?: string | null,
      preferWorkbookId?: string | null,
    ) => {
      try {
        const [wbs, tpls, preloadedDetail] = await Promise.all([
          fetchWorkbooks(),
          fetchTemplates().catch(() => [] as TemplateInfo[]),
          preloadTableId
            ? fetchTableDetail(preloadTableId).catch(() => null)
            : Promise.resolve(null),
        ])
        setWorkbooks(wbs)
        if (tpls.length > 0) setTemplates(tpls)

        if (wbs.length === 0) {
          setActiveWorkbookId(null)
          setActiveTableId(null)
          setTableDetail(null)
          writeCachedTableId(null)
          return
        }

        // Resolve target workbook + table (prefer explicit table_id, then base_id/workbook_id)
        const targetId = preferTableId ?? activeTableId ?? preloadTableId
        if (targetId) {
          for (const wb of wbs) {
            const hit = wb.tables.find((tb) => tb.id === targetId)
            if (hit) {
              if (preloadedDetail && preloadedDetail.table.id === hit.id) {
                preloadedTableIdRef.current = hit.id
                applyLoadedTableDetail(preloadedDetail)
              }
              setActiveWorkbookId(wb.id)
              setActiveTableId(hit.id)
              return
            }
          }
        }
        if (preferWorkbookId) {
          const matchedWb = wbs.find((wb) => wb.id === preferWorkbookId)
          if (matchedWb) {
            const wbFirstTableId = matchedWb.tables[0]?.id ?? null
            if (
              wbFirstTableId &&
              preloadedDetail &&
              preloadedDetail.table.id === wbFirstTableId
            ) {
              preloadedTableIdRef.current = wbFirstTableId
              applyLoadedTableDetail(preloadedDetail)
            }
            setActiveWorkbookId(matchedWb.id)
            setActiveTableId(wbFirstTableId)
            return
          }
        }
        const firstWb = wbs.find((wb) => wb.tables.length > 0) ?? wbs[0]
        const firstTableId = firstWb.tables[0]?.id ?? null
        if (
          firstTableId &&
          preloadedDetail &&
          preloadedDetail.table.id === firstTableId
        ) {
          preloadedTableIdRef.current = firstTableId
          applyLoadedTableDetail(preloadedDetail)
        }
        setActiveWorkbookId(firstWb.id)
        setActiveTableId(firstTableId)
      } catch (err) {
        await showToast('error', (err as Error).message)
      }
    },
    [activeTableId, applyLoadedTableDetail],
  )

  // Fire initial data fetches immediately on mount without waiting for host layout/user RPCs
  useEffect(() => {
    let cancelled = false
    setLoadingBoot(true)
    const dl = readDeepLinkParams()
    if (dl.recordId) {
      pendingDeepLinkRecordRef.current = {
        tableId: dl.tableId,
        recordId: dl.recordId,
      }
    }
    const cachedTableId = readCachedTableId()
    const initialTableId = dl.tableId ?? (dl.baseId ? null : cachedTableId)
    void refreshWorkbooks(initialTableId, initialTableId, dl.baseId).finally(
      () => {
        if (!cancelled) setLoadingBoot(false)
      },
    )
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Consume deep-link record_id once the target table's records have loaded
  useEffect(() => {
    const pending = pendingDeepLinkRecordRef.current
    if (!pending || !tableDetail) return
    if (pending.tableId && tableDetail.table.id !== pending.tableId) return
    pendingDeepLinkRecordRef.current = null
    const matched = tableDetail.records.find((r) => r.id === pending.recordId)
    if (matched) {
      if (activeTabRef.current === 'templates') {
        setActiveTab('grid')
      }
      setCreateDrawer({ open: false })
      setDetailRecordId(matched.id)
    }
  }, [tableDetail])

  // Also react to popstate URL query updates (e.g. federated search deep-link navigation)
  useEffect(() => {
    const handlePopState = () => {
      const dl = readDeepLinkParams()
      if (!dl.baseId && !dl.tableId && !dl.recordId) return
      if (dl.recordId) {
        if (
          tableDetailRef.current &&
          (!dl.tableId || tableDetailRef.current.table.id === dl.tableId)
        ) {
          const matched = tableDetailRef.current.records.find(
            (r) => r.id === dl.recordId,
          )
          if (matched) {
            if (activeTabRef.current === 'templates') setActiveTab('grid')
            setCreateDrawer({ open: false })
            setDetailRecordId(matched.id)
          }
          return
        }
        pendingDeepLinkRecordRef.current = {
          tableId: dl.tableId,
          recordId: dl.recordId,
        }
      }
      if (dl.tableId) {
        for (const wb of workbooks) {
          if (wb.tables.some((tb) => tb.id === dl.tableId)) {
            setActiveWorkbookId(wb.id)
            setActiveTableId(dl.tableId)
            if (activeTabRef.current === 'templates') setActiveTab('grid')
            return
          }
        }
        void refreshWorkbooks(dl.tableId, null, dl.baseId)
      } else if (dl.baseId) {
        const matchedWb = workbooks.find((wb) => wb.id === dl.baseId)
        if (matchedWb) {
          setActiveWorkbookId(matchedWb.id)
          setActiveTableId(matchedWb.tables[0]?.id ?? null)
          if (activeTabRef.current === 'templates') setActiveTab('grid')
          return
        }
        void refreshWorkbooks(null, null, dl.baseId)
      }
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [workbooks, refreshWorkbooks])

  // Load active table details
  const loadTable = useCallback(
    async (tableId: string) => {
      setLoadingTable(true)
      try {
        const detail = await fetchTableDetail(tableId)
        applyLoadedTableDetail(detail)
      } catch (err) {
        await showToast('error', (err as Error).message)
      } finally {
        setLoadingTable(false)
      }
    },
    [applyLoadedTableDetail],
  )

  useEffect(() => {
    if (!activeTableId) {
      setTableDetail(null)
      setViews([])
      setActiveViewId(null)
      return
    }
    writeCachedTableId(activeTableId)
    if (preloadedTableIdRef.current === activeTableId) {
      preloadedTableIdRef.current = null
      return
    }
    void loadTable(activeTableId)
  }, [activeTableId, loadTable])

  // Real-time SSE sync for active table
  useEffect(() => {
    if (!activeTableId || hostStatus === 'loading') return
    return connectTableEvents(activeTableId, {
      onStatus: setSseConnected,
      onRecordCreated: (rec) => {
        setTableDetail((prev) => {
          if (!prev || prev.table.id !== activeTableId) return prev
          if (prev.records.some((r) => r.id === rec.id)) return prev
          return { ...prev, records: [...prev.records, rec] }
        })
      },
      onRecordUpdated: (rec) => {
        setTableDetail((prev) => {
          if (!prev || prev.table.id !== activeTableId) return prev
          const exists = prev.records.some((r) => r.id === rec.id)
          return {
            ...prev,
            records: exists
              ? prev.records.map((r) =>
                  r.id === rec.id && rec.version >= r.version ? rec : r,
                )
              : [...prev.records, rec],
          }
        })
      },
      onRecordDeleted: (payload) => {
        const deletedIds = new Set(
          'ids' in payload ? payload.ids : [payload.id],
        )
        setTableDetail((prev) => {
          if (!prev || prev.table.id !== activeTableId) return prev
          return {
            ...prev,
            records: prev.records.filter((r) => !deletedIds.has(r.id)),
          }
        })
      },
      onSchemaUpdated: () => {
        void loadTable(activeTableId)
      },
    })
  }, [activeTableId, hostStatus, loadTable])

  // Persist multi-view list (debounced for live view tweaks, immediate for view CRUD)
  const persistViewTimer = useRef<number | null>(null)
  const persistViewsImmediate = useCallback(
    (nextViews: ViewConfig[]) => {
      if (!activeTableId) return
      if (persistViewTimer.current) {
        window.clearTimeout(persistViewTimer.current)
        persistViewTimer.current = null
      }
      setViews(nextViews)
      setTableDetail((prev) => (prev ? { ...prev, views: nextViews } : prev))
      void updateTableApi(activeTableId, { views: nextViews }).catch(() => {})
    },
    [activeTableId],
  )

  const updateActiveViewPatch = useCallback(
    (patch: Partial<ViewConfig>) => {
      if (!activeTableId) return
      const currentViews = viewsRef.current
      const curId = activeViewIdRef.current ?? currentViews[0]?.id
      if (!curId) return
      const nextViews = currentViews.map((v) =>
        v.id === curId ? { ...v, ...patch } : v,
      )
      setViews(nextViews)
      setTableDetail((prev) => (prev ? { ...prev, views: nextViews } : prev))
      if (persistViewTimer.current) {
        window.clearTimeout(persistViewTimer.current)
      }
      persistViewTimer.current = window.setTimeout(() => {
        void updateTableApi(activeTableId, { views: nextViews }).catch(() => {})
      }, 500)
    },
    [activeTableId],
  )

  // View manager actions
  function handleSelectView(viewId: string) {
    const view = views.find((v) => v.id === viewId)
    if (!view) return
    applyViewToState(view, tableDetail?.fields ?? [], true)
  }

  function handleCreateView(type: 'grid' | 'kanban') {
    const sameTypeCount = views.filter((v) => v.type === type).length
    const baseName =
      type === 'kanban' ? t('viewDefaultKanban') : t('viewDefaultGrid')
    const firstSelect = (tableDetail?.fields ?? []).find(
      (f) => f.type === 'select',
    )
    const newView: ViewConfig = {
      id: `view_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      name: sameTypeCount > 0 ? `${baseName} ${sameTypeCount + 1}` : baseName,
      filters: [],
      sorts: [],
      group_by_field_id: null,
      kanban_field_id: type === 'kanban' ? (firstSelect?.id ?? null) : null,
      hidden_field_ids: [],
    }
    const nextViews = [...views, newView]
    persistViewsImmediate(nextViews)
    applyViewToState(newView, tableDetail?.fields ?? [], true)
  }

  function handleRenameView(viewId: string, name: string) {
    const nextViews = views.map((v) => (v.id === viewId ? { ...v, name } : v))
    persistViewsImmediate(nextViews)
  }

  function handleDuplicateView(viewId: string) {
    const src = views.find((v) => v.id === viewId)
    if (!src) return
    const copy: ViewConfig = {
      ...src,
      id: `view_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: `${src.name}${t('viewCopySuffix')}`,
      filters: src.filters ? src.filters.map((f) => ({ ...f })) : [],
      sorts: src.sorts ? src.sorts.map((s) => ({ ...s })) : [],
      summary: src.summary ? { ...src.summary } : undefined,
      hidden_field_ids: src.hidden_field_ids ? [...src.hidden_field_ids] : [],
    }
    const nextViews = [...views, copy]
    persistViewsImmediate(nextViews)
    applyViewToState(copy, tableDetail?.fields ?? [], true)
  }

  async function handleDeleteView(viewId: string) {
    if (views.length <= 1) return
    const target = views.find((v) => v.id === viewId)
    const ok = await confirmAction({
      title: t('delete'),
      content: target ? target.name : t('delete'),
      okType: 'danger',
    })
    if (!ok) return
    const nextViews = views.filter((v) => v.id !== viewId)
    persistViewsImmediate(nextViews)
    if (activeViewId === viewId && nextViews[0]) {
      applyViewToState(nextViews[0], tableDetail?.fields ?? [], true)
    }
  }

  function handleTopTabSelect(tab: TopTab) {
    if (tab === 'templates') {
      setActiveTab('templates')
      return
    }
    const currentView = views.find((v) => v.id === activeViewId)
    if (currentView && currentView.type === tab) {
      setActiveTab(tab)
      return
    }
    const matchingView = views.find((v) => v.type === tab)
    if (matchingView) {
      applyViewToState(matchingView, tableDetail?.fields ?? [], true)
      return
    }
    setActiveTab(tab)
  }

  const fields = tableDetail?.fields ?? []
  const records = tableDetail?.records ?? []
  const formatRules = tableDetail?.format_rules ?? []

  const visibleFields = useMemo(() => {
    if (hiddenFieldIds.length === 0) return fields
    const hiddenSet = new Set(hiddenFieldIds)
    return fields.filter((f) => f.is_primary || !hiddenSet.has(f.id))
  }, [fields, hiddenFieldIds])

  const activeFormatRulesCount = useMemo(
    () => formatRules.filter((r) => r.enabled).length,
    [formatRules],
  )

  const filteredRecords = useMemo(
    () => filterAndSortRecords(records, fields, keyword, filters, sorts),
    [records, fields, keyword, filters, sorts],
  )

  const detailRecord = useMemo(
    () => records.find((r) => r.id === detailRecordId) ?? null,
    [records, detailRecordId],
  )

  // Save conditional formatting rules
  async function handleSaveFormatRules(nextRules: FormatRule[]) {
    if (!activeTableId) return
    setTableDetail((prev) =>
      prev ? { ...prev, format_rules: nextRules } : prev,
    )
    try {
      await updateTableApi(activeTableId, { format_rules: nextRules })
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
      void loadTable(activeTableId)
    }
  }

  // AI Native Bidirectional Triggers
  function handleAIAnalyze() {
    if (!tableDetail) return
    const fieldNames = tableDetail.fields.map((f) => f.name).join('、')
    const prompt = `请使用 tables 插件的 query-table 工具分析多维表格「${tableDetail.table.name}」（table_id: ${tableDetail.table.id}）。\n字段列表：${fieldNames}\n请统计核心数值列的合计/均值、识别异常高值或异常记录、列出待处理/待审批事项，并给出简明的汇总结论与建议。`
    void openDooTaskAI(prompt, true)
  }

  function handleAICreateTable() {
    const wbHint = activeWorkbookId
      ? `请使用 tables 插件的 create-table 工具，在工作簿 workbook_id="${activeWorkbookId}" 中为我新建一张自定义多维表格`
      : `请使用 tables 插件的 create-table 工具为我新建一张自定义多维表格`
    const prompt = `${wbHint}，包含合理的字段类型（文本、数字、单选、日期、图片等）以及自动计算的 MoonBit 公式列和 3-5 条示例数据。\n\n我想创建的业务场景是：`
    void openDooTaskAI(prompt, false)
  }

  // Cell edit with instant MoonBit local formula recalculation + PATCH
  const handleCellCommit = useCallback(
    async (recordId: string, fieldId: string, value: CellValue) => {
      const current = tableDetailRef.current
      if (!current) return
      const target = current.records.find((r) => r.id === recordId)
      if (!target) return

      const optimisticRaw: TableRecord = {
        ...target,
        cells: { ...target.cells, [fieldId]: value },
      }
      const optimistic = recomputeRecordLocally(current.fields, optimisticRaw)

      // Optimistic update immediately
      setTableDetail((prev) =>
        prev
          ? {
              ...prev,
              records: prev.records.map((r) =>
                r.id === recordId ? optimistic : r,
              ),
            }
          : prev,
      )

      try {
        const saved = await updateRecordApi(
          recordId,
          { [fieldId]: value },
          target.version,
        )
        setTableDetail((prev) =>
          prev
            ? {
                ...prev,
                records: prev.records.map((r) =>
                  r.id === recordId ? saved : r,
                ),
              }
            : prev,
        )
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          await showToast('warning', t('versionConflict'))
          if (err.conflictRecord) {
            setTableDetail((prev) =>
              prev
                ? {
                    ...prev,
                    records: prev.records.map((r) =>
                      r.id === recordId ? err.conflictRecord! : r,
                    ),
                  }
                : prev,
            )
          } else if (activeTableId) {
            void loadTable(activeTableId)
          }
          return
        }
        // Revert on error
        setTableDetail((prev) =>
          prev
            ? {
                ...prev,
                records: prev.records.map((r) =>
                  r.id === recordId ? target : r,
                ),
              }
            : prev,
        )
        await showToast('error', (err as Error).message)
      }
    },
    [activeTableId, loadTable, t],
  )

  // Multi-row Excel / Feishu TSV paste handler
  const handlePasteGrid = useCallback(
    async (payload: GridPastePayload) => {
      const current = tableDetailRef.current
      if (!activeTableId || !current) return

      // 1. Optimistically apply updates to existing rows with local MoonBit recomputation
      if (payload.updates.length > 0) {
        const updateMap = new Map(
          payload.updates.map((u) => [u.recordId, u.cells]),
        )
        setTableDetail((prev) => {
          if (!prev) return prev
          return {
            ...prev,
            records: prev.records.map((r) => {
              const patch = updateMap.get(r.id)
              if (!patch) return r
              return recomputeRecordLocally(prev.fields, {
                ...r,
                cells: { ...r.cells, ...patch },
              })
            }),
          }
        })
      }

      try {
        // Persist existing row updates
        if (payload.updates.length > 0) {
          const updatedRecords = await Promise.all(
            payload.updates.map((u) => updateRecordApi(u.recordId, u.cells)),
          )
          const savedMap = new Map(updatedRecords.map((r) => [r.id, r]))
          setTableDetail((prev) =>
            prev
              ? {
                  ...prev,
                  records: prev.records.map((r) => savedMap.get(r.id) ?? r),
                }
              : prev,
          )
        }

        // Batch-create overflow rows (triggers server MoonBit formula evaluation)
        if (payload.creates.length > 0) {
          await batchCreateRecordsApi(activeTableId, payload.creates)
          await loadTable(activeTableId)
          await refreshWorkbooks(activeTableId)
        }

        await showToast(
          'success',
          t('pastedToast', {
            rows: payload.rowCount,
            cols: payload.colCount,
          }),
        )
      } catch (err) {
        await showToast('error', (err as Error).message)
        void loadTable(activeTableId)
      }
    },
    [activeTableId, loadTable, refreshWorkbooks, t],
  )

  async function handleCreateRecord(
    initialCells: Record<string, CellValue> = {},
    options?: { autoFocusInline?: boolean },
  ) {
    if (!activeTableId) return
    try {
      const created = await createRecordApi(activeTableId, initialCells)
      setTableDetail((prev) => {
        if (!prev) return prev
        if (prev.records.some((r) => r.id === created.id)) return prev
        return { ...prev, records: [...prev.records, created] }
      })
      setWorkbooks((prev) =>
        prev.map((wb) => ({
          ...wb,
          tables: wb.tables.map((tb) =>
            tb.id === activeTableId
              ? { ...tb, record_count: tb.record_count + 1 }
              : tb,
          ),
        })),
      )
      if (options?.autoFocusInline && window.innerWidth >= 768) {
        setAutoFocusRecordId(created.id)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteRecord(record: TableRecord) {
    const ok = await confirmAction({
      title: t('deleteRecordTitle'),
      content: t('deleteRecordDesc'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteRecordApi(record.id)
      setTableDetail((prev) =>
        prev
          ? { ...prev, records: prev.records.filter((r) => r.id !== record.id) }
          : prev,
      )
      setWorkbooks((prev) =>
        prev.map((wb) => ({
          ...wb,
          tables: wb.tables.map((tb) =>
            tb.id === activeTableId
              ? { ...tb, record_count: Math.max(0, tb.record_count - 1) }
              : tb,
          ),
        })),
      )
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(record.id)
        return next
      })
      if (detailRecordId === record.id) setDetailRecordId(null)
      await showToast('success', t('deleted'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleBatchDelete() {
    if (!activeTableId || selectedIds.size === 0) return
    const ids = Array.from(selectedIds)
    const ok = await confirmAction({
      title: t('batchDeleteTitle'),
      content: t('batchDeleteDesc', { n: ids.length }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await batchDeleteRecordsApi(activeTableId, ids)
      const idSet = new Set(ids)
      setTableDetail((prev) =>
        prev
          ? {
              ...prev,
              records: prev.records.filter((r) => !idSet.has(r.id)),
            }
          : prev,
      )
      setSelectedIds(new Set())
      await showToast('success', t('deleted'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleCreateTaskFromRecord(record: TableRecord) {
    if (!tableDetail) return
    const payload = buildTaskPayloadFromRecord(
      tableDetail.table.name,
      tableDetail.fields,
      record,
    )
    const res = await openDooTaskAddTask(payload)
    if (res === 'unsupported') {
      await showToast('info', t('taskStandaloneHint'))
    }
  }

  // Field CRUD
  async function handleSubmitField(payload: {
    name: string
    type: FieldType
    config: FieldConfig
    width: number
  }) {
    if (!activeTableId) return
    try {
      if (fieldModal.field) {
        const updated = await updateFieldApi(fieldModal.field.id, payload)
        setTableDetail((prev) => {
          if (!prev) return prev
          const nextFields = prev.fields.map((f) =>
            f.id === updated.id ? updated : f,
          )
          return {
            ...prev,
            fields: nextFields,
            records: recomputeAllRecordsLocally(nextFields, prev.records),
          }
        })
        await showToast('success', t('saved'))
      } else {
        const created = await createFieldApi(activeTableId, payload)
        setTableDetail((prev) => {
          if (!prev) return prev
          const nextFields = [...prev.fields, created]
          return {
            ...prev,
            fields: nextFields,
            records: recomputeAllRecordsLocally(nextFields, prev.records),
          }
        })
        await showToast('success', t('created'))
      }
      // Refresh authoritative server formula evaluation
      void loadTable(activeTableId)
    } catch (err) {
      await showToast('error', (err as Error).message)
      throw err
    }
  }

  async function handleDeleteField(field: Field) {
    if (!activeTableId) return
    const ok = await confirmAction({
      title: t('deleteFieldTitle'),
      content: t('deleteFieldDesc', { name: field.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteFieldApi(field.id)
      await showToast('success', t('deleted'))
      await loadTable(activeTableId)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleResizeField(field: Field, width: number) {
    setTableDetail((prev) =>
      prev
        ? {
            ...prev,
            fields: prev.fields.map((f) =>
              f.id === field.id ? { ...f, width } : f,
            ),
          }
        : prev,
    )
    try {
      await updateFieldApi(field.id, { width })
    } catch {
      // ignore non-fatal width save errors
    }
  }

  // Workbook & Table CRUD
  async function handleSubmitWorkbook(payload: {
    name: string
    description?: string
    template_id?: string
  }) {
    try {
      if (workbookModal.workbook) {
        await updateWorkbookApi(workbookModal.workbook.id, {
          name: payload.name,
          description: payload.description,
        })
        await showToast('success', t('saved'))
        await refreshWorkbooks(activeTableId)
      } else {
        const created = await createWorkbookApi(payload)
        await showToast('success', t('created'))
        const firstTblId = created.tables?.[0]?.id ?? null
        await refreshWorkbooks(firstTblId)
        setActiveTab('grid')
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
      throw err
    }
  }

  async function handleDeleteWorkbook(wb: Workbook) {
    const ok = await confirmAction({
      title: t('deleteWorkbookTitle'),
      content: t('deleteWorkbookDesc', { name: wb.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteWorkbookApi(wb.id)
      await showToast('success', t('deleted'))
      await refreshWorkbooks(null)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleSubmitTable(name: string) {
    try {
      if (tableModal.table) {
        await updateTableApi(tableModal.table.id, { name })
        await showToast('success', t('saved'))
        await refreshWorkbooks(tableModal.table.id)
        if (activeTableId === tableModal.table.id) {
          setTableDetail((prev) =>
            prev ? { ...prev, table: { ...prev.table, name } } : prev,
          )
        }
      } else if (tableModal.workbookId) {
        const created = await createTableApi(tableModal.workbookId, { name })
        const newId = 'id' in created ? created.id : created.table.id
        await showToast('success', t('created'))
        await refreshWorkbooks(newId)
        setActiveTab('grid')
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
      throw err
    }
  }

  async function handleDeleteTable(tbl: TableSummary) {
    const ok = await confirmAction({
      title: t('deleteTableTitle'),
      content: t('deleteTableDesc', { name: tbl.name }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteTableApi(tbl.id)
      await showToast('success', t('deleted'))
      await refreshWorkbooks(activeTableId === tbl.id ? null : activeTableId)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  // Templates actions
  async function handleCreateWorkbookFromTemplate(tpl: TemplateInfo) {
    try {
      const name = locale === 'en' ? tpl.name_en || tpl.name : tpl.name
      const created = await createWorkbookApi({
        name,
        template_id: tpl.id,
      })
      const firstTblId = created.tables?.[0]?.id ?? null
      await refreshWorkbooks(firstTblId)
      setActiveTab('grid')
      await showToast('success', t('created'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleCreateTableFromTemplate(tpl: TemplateInfo) {
    if (!activeWorkbookId) return
    try {
      const name = locale === 'en' ? tpl.name_en || tpl.name : tpl.name
      const created = await createTableApi(activeWorkbookId, {
        name,
        template_id: tpl.id,
      })
      const newId = 'id' in created ? created.id : created.table.id
      await refreshWorkbooks(newId)
      setActiveTab('grid')
      await showToast('success', t('created'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  // Excel / CSV Import & Export
  async function handleImportNewTable(payload: {
    name: string
    fields: Array<{
      name: string
      type: FieldType
      config: FieldConfig
      width: number
    }>
    records: Array<{ cells: Record<string, CellValue> }>
  }) {
    let targetWbId = activeWorkbookId
    if (!targetWbId) {
      const wb = await createWorkbookApi({ name: payload.name })
      targetWbId = wb.id
    }
    const created = await createTableApi(targetWbId, payload)
    const newId = 'id' in created ? created.id : created.table.id
    await refreshWorkbooks(newId)
    setActiveTab('grid')
    await showToast('success', t('importSuccess', { n: payload.records.length }))
  }

  async function handleImportAppend(
    rows: Array<{ cells: Record<string, CellValue> }>,
  ) {
    if (!activeTableId) return
    const res = await batchCreateRecordsApi(activeTableId, rows)
    await loadTable(activeTableId)
    await refreshWorkbooks(activeTableId)
    await showToast('success', t('importSuccess', { n: res.created }))
  }

  async function handleExportXlsx() {
    if (!tableDetail) return
    setExporting(true)
    try {
      const { exportTableToXlsx } = await import('@/lib/excel')
      await exportTableToXlsx(
        tableDetail.table.name,
        visibleFields,
        filteredRecords,
      )
      await showToast('success', t('exportSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const tabs: Array<{ id: TopTab; label: string; icon: typeof Table2 }> = [
    { id: 'grid', label: t('tabGrid'), icon: Table2 },
    { id: 'kanban', label: t('tabKanban'), icon: LayoutGrid },
    { id: 'templates', label: t('tabTemplates'), icon: Sparkles },
  ]

  const headerTitle =
    activeTab === 'templates'
      ? t('appTitle')
      : tableDetail?.table.name || t('appTitle')

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      <Toaster
        position="top-center"
        theme={theme}
        richColors
        toastOptions={{ duration: 2600 }}
      />

      {/* Transparent, borderless immersive topbar aligned with DooTask capsule */}
      <header className="tb-app-header gap-2.5 md:gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 md:gap-3">
          {/* Sidebar toggle (desktop collapses left sidebar; mobile opens drawer) */}
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth < 768) {
                setSidebarMobileOpen(true)
              } else {
                setSidebarDesktopOpen((v) => !v)
              }
            }}
            title={t('sidebarToggle')}
            className="flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition tb-hover-fill hover:text-[var(--text)]"
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          {/* 28×28 flat solid icon box + title */}
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: '#5E6AE0' }}>
              <TableProperties className="h-4 w-4" />
            </span>
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
              {headerTitle}
            </h1>
          </div>

          {/* Desktop gray segmented pill rail with white active tab */}
          <nav className="hidden items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none md:inline-flex">
            {tabs.map((item) => {
              const active = activeTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTopTabSelect(item.id)}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] transition-all duration-150 ${
                    active
                      ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="leading-none">{item.label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right brand-green pill primary CTA aligned with capsule */}
        {activeTab === 'templates' ? (
          <button
            type="button"
            onClick={() => setWorkbookModal({ open: true, workbook: null })}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition tb-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden leading-none sm:inline">{t('newWorkbook')}</span>
            <span className="leading-none sm:hidden">{t('newRecordShort')}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!activeTableId}
            onClick={() => {
              setDetailRecordId(null)
              setCreateDrawer({ open: true })
            }}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition tb-hover-primary disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden leading-none sm:inline">{t('newRecord')}</span>
            <span className="leading-none sm:hidden">{t('newRecordShort')}</span>
          </button>
        )}
      </header>

      {/* Mobile compact segmented pill bar (transparent, borderless) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTopTabSelect(item.id)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-[13px] transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-[var(--segment-shadow)]'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="truncate leading-none">{item.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area: Symmetrical outer padding + unified desktop workspace card */}
      <main className="flex min-h-0 flex-1 overflow-hidden px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        <div
          className={`flex min-h-0 min-w-0 flex-1 overflow-hidden ${
            activeTab === 'templates'
              ? ''
              : 'md:rounded-2xl md:border md:border-[var(--separator)] md:bg-[var(--block)]'
          }`}
        >
          <Sidebar
            workbooks={workbooks}
            activeWorkbookId={activeWorkbookId}
            activeTableId={activeTableId}
            desktopOpen={sidebarDesktopOpen && activeTab !== 'templates'}
            mobileOpen={sidebarMobileOpen}
            onCloseMobile={() => setSidebarMobileOpen(false)}
            onSelectTable={(wbId, tblId) => {
              setActiveWorkbookId(wbId)
              setActiveTableId(tblId)
              if (activeTab === 'templates') setActiveTab('grid')
            }}
            onCreateWorkbook={() =>
              setWorkbookModal({ open: true, workbook: null })
            }
            onEditWorkbook={(wb) =>
              setWorkbookModal({ open: true, workbook: wb })
            }
            onDeleteWorkbook={(wb) => void handleDeleteWorkbook(wb)}
            onCreateTable={(wbId) =>
              setTableModal({ open: true, workbookId: wbId, table: null })
            }
            onEditTable={(tbl) =>
              setTableModal({
                open: true,
                workbookId: tbl.workbook_id,
                table: tbl,
              })
            }
            onDeleteTable={(tbl) => void handleDeleteTable(tbl)}
            onAICreateTable={handleAICreateTable}
          />

          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden md:gap-0">
            {activeTab === 'templates' ? (
              <Suspense
                fallback={
                  <div className="flex flex-1 items-center justify-center rounded-2xl bg-[var(--block)] text-sm text-[var(--text-3)]">
                    {t('loading')}
                  </div>
                }
              >
                <TemplatesView
                  templates={templates}
                  hasActiveWorkbook={Boolean(activeWorkbookId)}
                  onCreateWorkbookFromTemplate={handleCreateWorkbookFromTemplate}
                  onCreateTableFromTemplate={handleCreateTableFromTemplate}
                  onAICreateTable={handleAICreateTable}
                />
              </Suspense>
            ) : loadingBoot ? (
              <div className="flex flex-1 items-center justify-center rounded-2xl bg-[var(--block)] text-sm text-[var(--text-3)]">
                {t('loading')}
              </div>
            ) : !activeTableId ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-[var(--block)] p-10 text-center">
                <div className="text-sm font-semibold text-[var(--text)]">
                  {t('emptyWorkbooks')}
                </div>
                <div className="mt-1 text-xs text-[var(--text-3)]">
                  {t('emptyWorkbooksHint')}
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setWorkbookModal({ open: true, workbook: null })
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-medium text-white tb-hover-primary"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('newWorkbook')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('templates')}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{t('tabTemplates')}</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <Toolbar
                  fields={fields}
                  keyword={keyword}
                  onKeywordChange={setKeyword}
                  filters={filters}
                  onFiltersChange={(next) => {
                    setFilters(next)
                    updateActiveViewPatch({ filters: next })
                  }}
                  groupByFieldId={groupByFieldId}
                  onGroupByChange={(fid) => {
                    setGroupByFieldId(fid)
                    updateActiveViewPatch({ group_by_field_id: fid })
                  }}
                  sorts={sorts}
                  onSortsChange={(next) => {
                    setSorts(next)
                    updateActiveViewPatch({ sorts: next })
                  }}
                  selectedCount={selectedIds.size}
                  onBatchDelete={() => void handleBatchDelete()}
                  hiddenFieldIds={hiddenFieldIds}
                  onHiddenFieldIdsChange={(next) => {
                    setHiddenFieldIds(next)
                    updateActiveViewPatch({ hidden_field_ids: next })
                  }}
                  activeFormatRulesCount={activeFormatRulesCount}
                  onOpenFormatRules={() => setFormatRulesOpen(true)}
                  onAIAnalyze={handleAIAnalyze}
                  onOpenImport={() => setImportOpen(true)}
                  onExportXlsx={() => void handleExportXlsx()}
                  exporting={exporting}
                  onOpenShare={() => setShareOpen(true)}
                  sseConnected={sseConnected}
                  totalCount={records.length}
                  filteredCount={filteredRecords.length}
                  hideGroupBy={activeTab === 'kanban'}
                />

                {/* Multi-View Tabs Bar */}
                {views.length > 0 && (
                  <ViewTabsBar
                    views={views}
                    activeViewId={activeViewId}
                    onSelectView={handleSelectView}
                    onCreateView={handleCreateView}
                    onRenameView={handleRenameView}
                    onDuplicateView={handleDuplicateView}
                    onDeleteView={handleDeleteView}
                  />
                )}

                {loadingTable && !tableDetail ? (
                  <div className="flex flex-1 items-center justify-center rounded-2xl bg-[var(--block)] text-sm text-[var(--text-3)]">
                    {t('loading')}
                  </div>
                ) : activeTab === 'grid' ? (
                  <TableGridView
                    fields={visibleFields}
                    allFields={fields}
                    records={filteredRecords}
                    formatRules={formatRules}
                    formulaEngineReady={formulaEngineReady}
                    selectedIds={selectedIds}
                    onToggleSelect={(id) => {
                      setSelectedIds((prev) => {
                        const next = new Set(prev)
                        if (next.has(id)) next.delete(id)
                        else next.add(id)
                        return next
                      })
                    }}
                    onToggleSelectAll={() => {
                      setSelectedIds((prev) => {
                        const allIn =
                          filteredRecords.length > 0 &&
                          filteredRecords.every((r) => prev.has(r.id))
                        if (allIn) return new Set()
                        return new Set(filteredRecords.map((r) => r.id))
                      })
                    }}
                    onCellCommit={(rid, fid, val) =>
                      void handleCellCommit(rid, fid, val)
                    }
                    onPasteGrid={handlePasteGrid}
                    onOpenRecord={(rec) => {
                      setCreateDrawer({ open: false })
                      setDetailRecordId(rec.id)
                    }}
                    onCreateRecord={(cells) =>
                      void handleCreateRecord(cells, { autoFocusInline: true })
                    }
                    autoFocusRecordId={autoFocusRecordId}
                    onAutoFocusConsumed={() => setAutoFocusRecordId(null)}
                    onDeleteRecord={(rec) => void handleDeleteRecord(rec)}
                    onCreateTaskFromRecord={(rec) =>
                      void handleCreateTaskFromRecord(rec)
                    }
                    onAddField={() =>
                      setFieldModal({
                        open: true,
                        field: null,
                        defaultType: 'text',
                      })
                    }
                    onEditField={(f) =>
                      setFieldModal({ open: true, field: f })
                    }
                    onDeleteField={(f) => void handleDeleteField(f)}
                    onResizeField={(f, w) => void handleResizeField(f, w)}
                    sorts={sorts}
                    onSortField={(fid, dir) => {
                      const next: SortRule[] = [
                        { field_id: fid, direction: dir },
                      ]
                      setSorts(next)
                      updateActiveViewPatch({ sorts: next })
                    }}
                    groupByFieldId={groupByFieldId}
                    onGroupByField={(fid) => {
                      setGroupByFieldId(fid)
                      updateActiveViewPatch({ group_by_field_id: fid })
                    }}
                    summaryConfig={summaryConfig}
                    onSummaryChange={(fid, agg) => {
                      const next = { ...summaryConfig, [fid]: agg }
                      setSummaryConfig(next)
                      updateActiveViewPatch({ summary: next })
                    }}
                  />
                ) : (
                  <Suspense
                    fallback={
                      <div className="flex flex-1 items-center justify-center rounded-2xl bg-[var(--block)] text-sm text-[var(--text-3)]">
                        {t('loading')}
                      </div>
                    }
                  >
                    <KanbanView
                      fields={visibleFields}
                      records={filteredRecords}
                      kanbanFieldId={kanbanFieldId}
                      onKanbanFieldChange={(fid) => {
                        setKanbanFieldId(fid)
                        updateActiveViewPatch({ kanban_field_id: fid })
                      }}
                      onMoveRecord={(rid, fid, optId) =>
                        void handleCellCommit(rid, fid, optId)
                      }
                      onOpenRecord={(rec) => {
                        setCreateDrawer({ open: false })
                        setDetailRecordId(rec.id)
                      }}
                      onCreateRecord={(cells) => {
                        setDetailRecordId(null)
                        setCreateDrawer({ open: true, initialCells: cells })
                      }}
                      onCreateTaskFromRecord={(rec) =>
                        void handleCreateTaskFromRecord(rec)
                      }
                      onAddSelectField={() =>
                        setFieldModal({
                          open: true,
                          field: null,
                          defaultType: 'select',
                        })
                      }
                    />
                  </Suspense>
                )}
              </>
            )}
          </div>
        </div>
      </main>

      {/* Record Create & Detail Right Slide-Over Drawer */}
      {mountedOverlays.detail && (
        <Suspense fallback={null}>
          <RecordDetailDrawer
            record={detailRecord}
            createOpen={createDrawer.open}
            createInitialCells={createDrawer.initialCells}
            fields={fields}
            onClose={() => {
              setDetailRecordId(null)
              setCreateDrawer({ open: false })
            }}
            onCommitCell={(rid, fid, val) =>
              void handleCellCommit(rid, fid, val)
            }
            onCreateSubmit={async (cells) => {
              await handleCreateRecord(cells)
            }}
            onCreateTask={(rec) => void handleCreateTaskFromRecord(rec)}
            onDelete={(rec) => void handleDeleteRecord(rec)}
          />
        </Suspense>
      )}

      {/* Field & Interactive Formula Editor Modal */}
      {mountedOverlays.field && (
        <Suspense fallback={null}>
          <FieldEditorModal
            open={fieldModal.open}
            field={fieldModal.field}
            defaultType={fieldModal.defaultType}
            allFields={fields}
            sampleRecord={records[0] ?? null}
            onClose={() => setFieldModal((prev) => ({ ...prev, open: false }))}
            onSubmit={handleSubmitField}
          />
        </Suspense>
      )}

      {/* Conditional Formatting Rules Modal */}
      {mountedOverlays.formatRules && (
        <Suspense fallback={null}>
          <FormatRulesModal
            open={formatRulesOpen}
            fields={fields}
            rules={formatRules}
            sampleRecord={records[0] ?? null}
            onClose={() => setFormatRulesOpen(false)}
            onSaveRules={handleSaveFormatRules}
          />
        </Suspense>
      )}

      {/* Workbook Create / Edit Modal */}
      {mountedOverlays.workbook && (
        <Suspense fallback={null}>
          <WorkbookModal
            open={workbookModal.open}
            workbook={workbookModal.workbook}
            templates={templates}
            onClose={() =>
              setWorkbookModal((prev) => ({ ...prev, open: false }))
            }
            onSubmit={handleSubmitWorkbook}
          />
        </Suspense>
      )}

      {/* Table Create / Rename Modal */}
      {mountedOverlays.table && (
        <Suspense fallback={null}>
          <TableNameModal
            open={tableModal.open}
            table={tableModal.table}
            onClose={() => setTableModal((prev) => ({ ...prev, open: false }))}
            onSubmit={handleSubmitTable}
          />
        </Suspense>
      )}

      {/* Excel / CSV Import Modal */}
      {mountedOverlays.importModal && (
        <Suspense fallback={null}>
          <ImportModal
            open={importOpen}
            hasCurrentTable={Boolean(activeTableId)}
            currentFields={fields}
            onClose={() => setImportOpen(false)}
            onImportNewTable={handleImportNewTable}
            onImportAppend={handleImportAppend}
          />
        </Suspense>
      )}

      {/* Unified Share Modal (Public Read-Only Link + DooTask Group Summary) */}
      {mountedOverlays.share && (
        <Suspense fallback={null}>
          <ShareDialogModal
            open={shareOpen}
            tableId={activeTableId}
            tableName={tableDetail?.table.name ?? ''}
            fields={fields}
            records={filteredRecords}
            views={views}
            onClose={() => setShareOpen(false)}
          />
        </Suspense>
      )}
    </div>
  )
}
