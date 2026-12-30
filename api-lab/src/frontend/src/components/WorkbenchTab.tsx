import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckSquare,
  Copy,
  Download,
  FileCode2,
  FolderPlus,
  History,
  Layers,
  Lock,
  Play,
  Plus,
  Printer,
  Save,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  Users,
  Wand2,
} from 'lucide-react'
import { AppSelect } from '@/components/ui/AppSelect'
import { BadgeCount } from '@/components/ui/BadgeCount'
import { ImportDrawer } from '@/components/ImportDrawer'
import { ExampleRedactDrawer } from '@/components/ExampleRedactDrawer'
import { RevisionsDrawer } from '@/components/RevisionsDrawer'
import { BatchOpsDrawer } from '@/components/BatchOpsDrawer'
import { ShareEmbedModal } from '@/components/ShareEmbedModal'
import { api, ApiError } from '@/lib/api'
import {
  confirmAction,
  notifyError,
  notifyInfo,
  notifySuccess,
  openHostAddTask,
  pickHostGroups,
  pickHostUsers,
  promptDialog,
} from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import {
  buildOutboundHeaders,
  diffJsonStructure,
  executeBrowserDirect,
  extractReferencedVars,
  interpolateString,
  personalSecretVault,
  resolveEnvironmentVariables,
} from '@/lib/secret-vault'
import type {
  APIRequest,
  Collection,
  CollectionTree,
  EnvSchema,
  ExecutionResponse,
  KeyValue,
  ResponseExample,
} from '@/lib/types'
import {
  formatBytes,
  isWriteMethod,
  methodBadgeClass,
  statusCodeBadgeClass,
} from '@/lib/utils'

interface WorkbenchTabProps {
  collections: Collection[]
  activeEnv: EnvSchema | null
  canPublishMock: boolean
  initialCollectionId?: string
  initialRequestId?: string
  onDeepLinkHandled?: () => void
  onRefreshAll: () => void
  onSwitchToMocks: () => void
}

export function WorkbenchTab({
  collections,
  activeEnv,
  canPublishMock,
  initialCollectionId,
  initialRequestId,
  onDeepLinkHandled,
  onRefreshAll,
  onSwitchToMocks,
}: WorkbenchTabProps) {
  const { locale, t } = useI18n()
  const [selectedCollectionId, setSelectedCollectionId] = useState(
    initialCollectionId || collections[0]?.id || '',
  )
  const pendingRequestIdRef = useRef(initialRequestId || '')
  const [tree, setTree] = useState<CollectionTree | null>(null)
  const [search, setSearch] = useState('')
  const [favOnly, setFavOnly] = useState(false)
  const [uncoveredOnly, setUncoveredOnly] = useState(false)
  const [selectedRequestId, setSelectedRequestId] = useState('')
  const [mobileView, setMobileView] = useState<'tree' | 'bench'>('tree')

  // Editable request draft
  const [draft, setDraft] = useState<APIRequest | null>(null)
  const [examples, setExamples] = useState<ResponseExample[]>([])
  const [reqSubTab, setReqSubTab] = useState<
    'query' | 'headers' | 'body' | 'auth' | 'overrides' | 'examples'
  >('query')
  const [adhocOverrides, setAdhocOverrides] = useState<Record<string, string>>({})
  const [vaultTick, setVaultTick] = useState(0)

  // Execution & Response state
  const abortRef = useRef<AbortController | null>(null)
  const [sending, setSending] = useState(false)
  const [response, setResponse] = useState<ExecutionResponse | null>(null)
  const [respView, setRespView] = useState<'pretty' | 'raw' | 'diff'>('pretty')
  const [respSearch, setRespSearch] = useState('')

  // Drawers & Modals
  const [importOpen, setImportOpen] = useState(false)
  const [redactOpen, setRedactOpen] = useState(false)
  const [revisionsOpen, setRevisionsOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)

  useEffect(() => {
    return personalSecretVault.subscribe(() => setVaultTick((v) => v + 1))
  }, [])

  useEffect(() => {
    if (!selectedCollectionId && collections.length > 0) {
      setSelectedCollectionId(collections[0].id)
    }
  }, [collections, selectedCollectionId])

  const loadTree = async (colId: string) => {
    if (!colId) {
      setTree(null)
      return
    }
    try {
      const data = await api.getCollectionTree(colId)
      setTree(data)
      if (data.requests.length > 0) {
        const pendingReqId = pendingRequestIdRef.current
        if (pendingReqId) {
          pendingRequestIdRef.current = ''
          const match = data.requests.find((r) => r.id === pendingReqId)
          if (match) {
            void loadRequestDetail(match.id)
            setMobileView('bench')
            onDeepLinkHandled?.()
            return
          }
          onDeepLinkHandled?.()
        }
        const stillExists = data.requests.some((r) => r.id === selectedRequestId)
        if (!stillExists) {
          void loadRequestDetail(data.requests[0].id)
        }
      } else {
        if (pendingRequestIdRef.current) {
          pendingRequestIdRef.current = ''
          onDeepLinkHandled?.()
        }
        setSelectedRequestId('')
        setDraft(null)
        setExamples([])
      }
    } catch {
      setTree(null)
    }
  }

  const loadRequestDetail = async (reqId: string) => {
    setSelectedRequestId(reqId)
    try {
      const res = await api.getRequest(reqId)
      setDraft(res.request)
      setExamples(res.examples)
      setResponse(null)
      setAdhocOverrides({})
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  useEffect(() => {
    if (selectedCollectionId) {
      void loadTree(selectedCollectionId)
    }
  }, [selectedCollectionId])

  useEffect(() => {
    if (!initialCollectionId && !initialRequestId) return
    const targetColId = initialCollectionId || selectedCollectionId
    if (initialRequestId) {
      pendingRequestIdRef.current = initialRequestId
    }
    if (targetColId && targetColId !== selectedCollectionId) {
      setSelectedCollectionId(targetColId)
      if (!initialRequestId) {
        onDeepLinkHandled?.()
      }
      return
    }
    if (initialRequestId && tree && tree.collection.id === targetColId) {
      pendingRequestIdRef.current = ''
      const match = tree.requests.find((r) => r.id === initialRequestId)
      if (match) {
        void loadRequestDetail(match.id)
        setMobileView('bench')
      }
      onDeepLinkHandled?.()
    } else if (!initialRequestId) {
      onDeepLinkHandled?.()
    }
  }, [initialCollectionId, initialRequestId, selectedCollectionId, tree]) // eslint-disable-line react-hooks/exhaustive-deps

  const resolvedVars = useMemo(() => {
    void vaultTick
    return resolveEnvironmentVariables(activeEnv, personalSecretVault, adhocOverrides)
  }, [activeEnv, adhocOverrides, vaultTick])

  const referencedVarNames = useMemo(() => {
    if (!draft) return []
    const raw = [
      draft.path,
      draft.bodyContent,
      ...(draft.query ?? []).map((q) => q.value),
      ...(draft.headers ?? []).map((h) => h.value),
    ].join(' ')
    const set = new Set<string>(extractReferencedVars(raw))
    if (draft.authType !== 'none') {
      set.add('api_token')
    }
    return Array.from(set)
  }, [draft])

  const filteredRequests = useMemo(() => {
    const list = tree?.requests ?? []
    const kw = search.trim().toLowerCase()
    return list.filter((r) => {
      if (favOnly && !r.isFavorite) return false
      if (uncoveredOnly && r.exampleCount > 0) return false
      if (!kw) return true
      return (
        r.name.toLowerCase().includes(kw) ||
        r.path.toLowerCase().includes(kw) ||
        r.method.toLowerCase().includes(kw)
      )
    })
  }, [tree, search, favOnly, uncoveredOnly])

  const personalAuthSecret = activeEnv
    ? personalSecretVault.get(activeEnv.id, 'api_token')
    : ''

  const handleSaveRequest = async () => {
    if (!draft) return
    try {
      const res = await api.updateRequest(draft.id, {
        ...draft,
        summary: `Updated ${draft.method} ${draft.path}`,
      })
      setDraft(res.request)
      const extra =
        res.redactedFields.length > 0
          ? locale === 'zh'
            ? `（已拦截脱敏 ${res.redactedFields.length} 项敏感字段）`
            : ` (${res.redactedFields.length} sensitive fields redacted)`
          : ''
      await notifySuccess((locale === 'zh' ? '接口已保存' : 'Request saved') + extra)
      void loadTree(draft.collectionId)
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleCreateCollection = async () => {
    const name = await promptDialog({
      title: locale === 'zh' ? '新建集合' : 'New Collection',
      placeholder:
        locale === 'zh' ? '请输入新集合名称' : 'New collection name',
    })
    if (!name?.trim()) return
    try {
      const created = await api.createCollection({
        name: name.trim(),
        status: 'draft',
      })
      onRefreshAll()
      setSelectedCollectionId(created.id)
      await notifySuccess(locale === 'zh' ? '集合已创建' : 'Collection created')
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleCreateFolder = async () => {
    if (!selectedCollectionId) return
    const name = await promptDialog({
      title: locale === 'zh' ? '新建目录' : 'New Folder',
      placeholder: locale === 'zh' ? '请输入新目录名称' : 'New folder name',
    })
    if (!name?.trim()) return
    try {
      await api.createFolder(selectedCollectionId, name.trim())
      void loadTree(selectedCollectionId)
      await notifySuccess(locale === 'zh' ? '目录已创建' : 'Folder created')
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleCreateRequest = async () => {
    if (!selectedCollectionId) return
    try {
      const res = await api.createRequest({
        collectionId: selectedCollectionId,
        folderId: tree?.folders[0]?.id ?? '',
        name: locale === 'zh' ? '新接口请求' : 'New Endpoint',
        method: 'GET',
        path: '/orders/custom',
        query: [],
        headers: [],
        bodyType: 'none',
        authType: 'none',
        authConfig: {},
        timeoutMs: 15000,
      })
      await loadTree(selectedCollectionId)
      await loadRequestDetail(res.request.id)
      setMobileView('bench')
      await notifySuccess(locale === 'zh' ? '接口已创建' : 'Request created')
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleDeleteRequest = async () => {
    if (!draft) return
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除接口' : 'Delete Request',
      content:
        locale === 'zh'
          ? `确认删除接口「${draft.name}」及其全部修订历史和示例吗？`
          : `Delete "${draft.name}" along with its revisions and examples?`,
      confirmText: t('delete'),
      cancelText: t('cancel'),
      type: 'error',
    })
    if (!ok) return
    try {
      await api.deleteRequest(draft.id)
      await notifySuccess(locale === 'zh' ? '接口已删除' : 'Request deleted')
      await loadTree(draft.collectionId)
      onRefreshAll()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleDuplicateRequest = async () => {
    if (!draft) return
    try {
      const dup = await api.duplicateRequest(draft.id)
      await loadTree(draft.collectionId)
      await loadRequestDetail(dup.id)
      await notifySuccess(locale === 'zh' ? '已复制接口' : 'Request duplicated')
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleExportCollection = async () => {
    if (!selectedCollectionId) return
    try {
      const bundle = await api.exportCollection(selectedCollectionId)
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${selectedCollectionId}-redacted.json`
      a.click()
      URL.revokeObjectURL(url)
      await notifySuccess(
        locale === 'zh'
          ? '已导出脱敏集合 JSON（不含任何敏感值）'
          : 'Exported redacted collection JSON',
      )
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleShareMembers = async () => {
    if (!tree) return
    const res = await pickHostUsers({
      selected: tree.collection.sharedUserIds,
      max: 20,
    })
    if (res.status === 'standalone') {
      await notifyInfo(
        locale === 'zh'
          ? '独立预览模式下请在工作台宿主页使用组织选人'
          : 'Member picker requires workspace host mode',
      )
      return
    }
    if (res.status !== 'picked') return
    try {
      await api.updateCollection(tree.collection.id, {
        name: tree.collection.name,
        description: tree.collection.description,
        sharedUserIds: res.users.map((u) => u.userid),
      })
      if (tree.collection.status === 'draft') {
        await api.transitionCollectionStatus(tree.collection.id, 'shared')
      }
      await loadTree(tree.collection.id)
      onRefreshAll()
      await notifySuccess(
        locale === 'zh'
          ? `已共享给 ${res.users.length} 位成员`
          : `Shared with ${res.users.length} members`,
      )
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleNotifyGroup = async () => {
    if (!draft) return
    const res = await pickHostGroups({ max: 1 })
    if (res.status === 'standalone') {
      await notifyInfo(
        locale === 'zh'
          ? '请在工作台内打开以选择目标群聊推送契约变更'
          : 'Open inside workspace host to select a group',
      )
      return
    }
    if (res.status !== 'picked') return
    const target = res.groups[0]
    await notifySuccess(
      locale === 'zh'
        ? `已准备向「${target.name}」发送脱敏契约摘要：${draft.method} ${draft.path} (v${draft.version})`
        : `Contract change prepared for "${target.name}": ${draft.method} ${draft.path} (v${draft.version})`,
    )
  }

  const handleAddTask = async () => {
    if (!draft) return
    const diffSummary =
      response && defaultExample
        ? (() => {
            const d = diffJsonStructure(defaultExample.body, response.body)
            return d.valid
              ? `Schema diff items: ${d.items.length}`
              : 'Response is non-JSON'
          })()
        : `Revision v${draft.version}`
    const res = await openHostAddTask({
      name: `[API] ${draft.method} ${draft.path} - ${draft.name}`,
      lines: [
        `Collection: ${tree?.collection.name ?? ''}`,
        `Endpoint: ${draft.method} ${draft.path}`,
        `Summary: ${diffSummary}`,
        'Note: Redacted contract reference only. Personal credentials are never included.',
      ],
    })
    if (res.status === 'created') {
      await notifySuccess(
        locale === 'zh' ? `已创建任务 #${res.taskId}` : `Task #${res.taskId} created`,
      )
    } else if (res.status === 'standalone') {
      await notifyInfo(
        locale === 'zh'
          ? '请在工作台宿主页使用「转任务」能力'
          : 'Create Task requires workspace host mode',
      )
    }
  }

  const handleSend = async () => {
    if (!draft || !activeEnv) return
    const resolvedPath = interpolateString(draft.path, resolvedVars)
    const resolvedBody = interpolateString(draft.bodyContent || '', resolvedVars)
    const resolvedQuery: KeyValue[] = (draft.query ?? [])
      .filter((q) => q.enabled && q.key.trim() !== '')
      .map((q) => ({
        ...q,
        value: interpolateString(q.value, resolvedVars),
      }))
    const outboundHeaders = buildOutboundHeaders(
      draft,
      resolvedVars,
      personalAuthSecret,
    )

    const qs = new URLSearchParams()
    for (const q of resolvedQuery) {
      qs.append(q.key.trim(), q.value)
    }
    const cleanBase = activeEnv.baseUrl.replace(/\/$/, '')
    const cleanPath = resolvedPath.startsWith('/') ? resolvedPath : `/${resolvedPath}`
    const fullUrl = `${cleanBase}${cleanPath}${qs.toString() ? `?${qs.toString()}` : ''}`

    // Production write confirmation guard
    if (activeEnv.isProduction && isWriteMethod(draft.method)) {
      const ok = await confirmAction({
        title: t('prodWriteConfirmTitle'),
        content: t('prodWriteConfirmDesc', {
          url: `${cleanBase}${cleanPath}`,
          method: draft.method,
        }),
        confirmText: t('sendRequest'),
        cancelText: t('cancel'),
        type: 'warning',
      })
      if (!ok) return
    }

    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setSending(true)
    setResponse(null)

    try {
      if (activeEnv.serverForwardEnabled) {
        // Controlled Admin-Whitelisted Server-Side Forward
        const resp = await api.forwardRequest(
          {
            envId: activeEnv.id,
            targetBaseUrl: activeEnv.baseUrl,
            requestId: draft.id,
            pathTemplate: draft.path,
            method: draft.method,
            path: cleanPath,
            query: resolvedQuery,
            headers: outboundHeaders,
            body: resolvedBody,
            timeoutMs: draft.timeoutMs || activeEnv.forwardTimeoutMs || 15000,
          },
          ctrl.signal,
        )
        setResponse({ ...resp, outcome: 'success', mode: 'server_forward' })
      } else {
        // Default: Browser Direct via fetch + AbortController
        const resp = await executeBrowserDirect(
          {
            url: fullUrl,
            method: draft.method,
            headers: outboundHeaders,
            body: resolvedBody,
            timeoutMs: draft.timeoutMs || 15000,
          },
          ctrl.signal,
        )
        setResponse(resp)
        // Record strictly redacted template history (zero secrets!)
        void api
          .recordHistory({
            requestId: draft.id,
            envId: activeEnv.id,
            envName: activeEnv.name,
            method: draft.method,
            pathTemplate: draft.path,
            executionMode: 'browser_direct',
            statusCode: resp.statusCode,
            outcome: resp.outcome,
            durationMs: resp.durationMs,
            responseSize: resp.sizeBytes,
            redactedSummary: resp.isCorsBlocked
              ? 'Blocked by CORS (browser direct)'
              : resp.outcome === 'cancelled'
                ? 'Cancelled by user'
                : `HTTP ${resp.statusCode} (${resp.durationMs} ms)`,
          })
          .catch(() => {})
      }
    } catch (err) {
      if (ctrl.signal.aborted) {
        setResponse({
          statusCode: 0,
          statusText: 'Cancelled',
          durationMs: 0,
          sizeBytes: 0,
          truncated: false,
          isBinary: false,
          contentType: '',
          headers: [],
          body: '',
          mode: activeEnv.serverForwardEnabled ? 'server_forward' : 'browser_direct',
          outcome: 'cancelled',
        })
      } else {
        const msg =
          err instanceof ApiError
            ? `[${err.status} ${err.code}] ${err.message}`
            : err instanceof Error
              ? err.message
              : String(err)
        setResponse({
          statusCode: err instanceof ApiError ? err.status : 0,
          statusText: err instanceof ApiError ? err.code : 'Error',
          durationMs: 0,
          sizeBytes: 0,
          truncated: false,
          isBinary: false,
          contentType: '',
          headers: [],
          body: '',
          mode: activeEnv.serverForwardEnabled ? 'server_forward' : 'browser_direct',
          outcome: 'failed',
          errorMessage: msg,
        })
      }
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null
      }
      setSending(false)
    }
  }

  const handleCancelSend = () => {
    abortRef.current?.abort()
  }

  const handleCreateMockFromExample = async (ex: ResponseExample) => {
    if (!draft) return
    try {
      await api.createMockFromExample({
        exampleId: ex.id,
        namespace: 'order-demo',
        pathTemplate: draft.path,
        activate: canPublishMock,
        delayMs: 30,
      })
      await notifySuccess(
        locale === 'zh'
          ? `已从样例生成静态 Mock：/mock/order-demo${draft.path}`
          : `Static Mock created at /mock/order-demo${draft.path}`,
      )
      onRefreshAll()
      onSwitchToMocks()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const defaultExample = examples.find((e) => e.isDefault) ?? examples[0] ?? null

  const formattedResponseBody = useMemo(() => {
    if (!response?.body) return ''
    if (respView === 'raw') return response.body
    try {
      return JSON.stringify(JSON.parse(response.body), null, 2)
    } catch {
      return response.body
    }
  }, [response, respView])

  const filteredResponseText = useMemo(() => {
    if (!respSearch.trim()) return formattedResponseBody
    const kw = respSearch.trim().toLowerCase()
    return formattedResponseBody
      .split('\n')
      .filter((line) => line.toLowerCase().includes(kw))
      .join('\n')
  }, [formattedResponseBody, respSearch])

  const structureDiff = useMemo(() => {
    if (!response?.body || !defaultExample?.body) return null
    return diffJsonStructure(defaultExample.body, response.body)
  }, [response, defaultExample])

  const updateKeyValueList = (
    field: 'query' | 'headers',
    idx: number,
    patch: Partial<KeyValue>,
  ) => {
    if (!draft) return
    const next = (draft[field] ?? []).map((item, i) =>
      i === idx ? { ...item, ...patch } : item,
    )
    setDraft({ ...draft, [field]: next })
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-[296px_minmax(0,1fr)]">
      {/* Left Collection & Request Tree */}
      <aside
        className={`no-print flex flex-col overflow-hidden rounded-2xl bg-[var(--block)] ${
          mobileView === 'bench' ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="space-y-2.5 border-b border-[var(--separator)] p-3.5">
          <div className="flex items-center gap-1.5">
            <AppSelect
              value={selectedCollectionId}
              onValueChange={setSelectedCollectionId}
              options={collections.map((c) => ({ value: c.id, label: c.name }))}
              placeholder={locale === 'zh' ? '选择集合' : 'Select Collection'}
              className="flex-1"
            />
            <button
              type="button"
              onClick={handleCreateCollection}
              title={t('newCollection')}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          {tree && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span
                className={`rounded-full px-2 py-0.5 font-medium ${
                  tree.collection.status === 'shared'
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : tree.collection.status === 'archived'
                      ? 'bg-[var(--fill)] text-[var(--text-3)]'
                      : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                }`}
              >
                {tree.collection.status === 'shared'
                  ? t('statusShared')
                  : tree.collection.status === 'archived'
                    ? t('statusArchived')
                    : t('statusDraft')}
              </span>
              <BadgeCount count={tree.requests.length} />
              <div className="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  title={t('importSpec')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleExportCollection}
                  title={t('exportJson')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setBatchOpen(true)}
                  title={t('batchOps')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                >
                  <Layers className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShareOpen(true)}
                  title={t('shareDocs')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                >
                  <Share2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  title={t('printDocs')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                >
                  <Printer className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchRequests')}
              className="al-input pl-8"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFavOnly((v) => !v)}
              className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors ${
                favOnly
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Star className="h-3 w-3" />
              {t('favoritesOnly')}
            </button>
            <button
              type="button"
              onClick={() => setUncoveredOnly((v) => !v)}
              className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors ${
                uncoveredOnly
                  ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              {t('uncoveredOnly')}
            </button>
            <button
              type="button"
              onClick={handleShareMembers}
              className="ml-auto inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] hover:text-[var(--text)]"
            >
              <Users className="h-3 w-3" />
              {locale === 'zh' ? '共享' : 'Share'}
            </button>
          </div>
        </div>

        {/* Request List */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          <div className="mb-2 flex items-center gap-1.5 px-1">
            <button
              type="button"
              onClick={handleCreateRequest}
              className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--primary-soft)] text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('newRequest')}
            </button>
            <button
              type="button"
              onClick={handleCreateFolder}
              title={t('newFolder')}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          {filteredRequests.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-3)]">
              {t('noData')}
            </div>
          ) : (
            <div className="space-y-0.5">
              {filteredRequests.map((req) => {
                const active = req.id === selectedRequestId
                const folderName = tree?.folders.find((f) => f.id === req.folderId)?.name
                return (
                  <button
                    key={req.id}
                    type="button"
                    onClick={() => {
                      void loadRequestDetail(req.id)
                      setMobileView('bench')
                    }}
                    className={`group flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      active
                        ? 'bg-[var(--primary-soft)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:bg-[var(--fill)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span
                      className={`inline-flex w-11 shrink-0 justify-center rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${methodBadgeClass(req.method)}`}
                    >
                      {req.method}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="truncate text-xs font-medium text-[var(--text)]">
                          {req.name}
                        </span>
                        {req.isFavorite && (
                          <Star className="h-3 w-3 shrink-0 fill-[var(--warning)] text-[var(--warning)]" />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-3)]">
                        <span className="truncate font-mono">{req.path}</span>
                        {folderName && (
                          <span className="hidden shrink-0 rounded bg-[var(--fill)] px-1 text-[10px] sm:inline">
                            {folderName}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Right Split Pane: Request Builder (Top) + Response Viewer (Bottom) */}
      <div
        className={`min-w-0 flex-col gap-4 ${
          mobileView === 'tree' ? 'hidden md:flex' : 'flex'
        }`}
      >
        {!draft ? (
          <div className="flex min-h-80 flex-col items-center justify-center gap-3 rounded-2xl bg-[var(--block)] p-8 text-center">
            <FileCode2 className="h-8 w-8 text-[var(--text-3)]" />
            <p className="text-sm font-medium text-[var(--text-2)]">
              {locale === 'zh'
                ? '从左侧选择一个接口，或导入 OpenAPI / Postman 规范开始协作调试'
                : 'Select an endpoint from the left or import an OpenAPI / Postman spec'}
            </p>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              <Upload className="h-3.5 w-3.5" />
              {t('importSpec')}
            </button>
          </div>
        ) : (
          <>
            {/* Mobile compact back bar */}
            <div className="no-print flex items-center gap-2 md:hidden">
              <button
                type="button"
                onClick={() => setMobileView('tree')}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)]"
              >
                <ArrowLeft className="h-4 w-4" />
                {t('back')}
              </button>
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text)]">
                {draft.name}
              </span>
              <button
                type="button"
                onClick={handleSaveRequest}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
              >
                <Save className="h-3.5 w-3.5" />
                {t('save')}
              </button>
            </div>

            {/* TOP PANEL: Request Builder */}
            <section className="print-break-avoid space-y-3.5 rounded-2xl bg-[var(--block)] p-4">
              {/* Endpoint Title + Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="al-input min-w-44 flex-1 font-semibold"
                  placeholder={locale === 'zh' ? '接口名称' : 'Endpoint name'}
                />
                <div className="no-print flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const nextFav = !draft.isFavorite
                      setDraft({ ...draft, isFavorite: nextFav })
                      void api.toggleFavorite(draft.id, nextFav).then(() => loadTree(draft.collectionId))
                    }}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--warning)]"
                    title={t('favoritesOnly')}
                  >
                    <Star
                      className={`h-4 w-4 ${draft.isFavorite ? 'fill-[var(--warning)] text-[var(--warning)]' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevisionsOpen(true)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    <History className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">v{draft.version}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNotifyGroup}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                    title={t('notifyGroup')}
                  >
                    <Bell className="h-3.5 w-3.5" />
                    <span className="hidden lg:inline">{t('notifyGroup')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddTask}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
                    title={t('addTask')}
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                    <span className="hidden lg:inline">{t('addTask')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDuplicateRequest}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]"
                    title={t('duplicate')}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteRequest}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    title={t('delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveRequest}
                    className="hidden h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] md:inline-flex"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {t('saveRequest')}
                  </button>
                </div>
              </div>

              {/* URL Bar: Method + Approved Base URL + Path + Send/Cancel */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <AppSelect
                  value={draft.method}
                  onValueChange={(m) => setDraft({ ...draft, method: m })}
                  options={['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map(
                    (m) => ({ value: m, label: m }),
                  )}
                  className="sm:w-28"
                />
                <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5">
                  <span
                    className="max-w-44 shrink-0 truncate font-mono text-[11px] text-[var(--text-3)]"
                    title={activeEnv?.baseUrl}
                  >
                    {activeEnv?.baseUrl || 'https://...'}
                  </span>
                  <span className="text-[var(--text-4)]">/</span>
                  <input
                    type="text"
                    value={draft.path}
                    onChange={(e) => setDraft({ ...draft, path: e.target.value })}
                    placeholder="/orders/summary"
                    className="h-8 pointer-coarse:h-10 min-w-0 flex-1 bg-transparent font-mono text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none"
                  />
                </div>
                {sending ? (
                  <button
                    type="button"
                    onClick={handleCancelSend}
                    className="no-print inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--danger)] px-4 text-xs font-medium text-white hover:bg-[var(--danger-hover)]"
                  >
                    <Square className="h-3.5 w-3.5" />
                    {t('cancelRequest')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!activeEnv}
                    onClick={handleSend}
                    className="no-print inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)] disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {t('sendRequest')}
                  </button>
                )}
              </div>

              {/* Variable Inheritance Provenance Bar */}
              {referencedVarNames.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-[var(--text-3)]">
                    {locale === 'zh' ? '变量继承：' : 'Variables:'}
                  </span>
                  {referencedVarNames.map((varName) => {
                    const resolved = resolvedVars.get(varName)
                    const source = resolved?.source ?? 'missing'
                    const badgeStyle =
                      source === 'override'
                        ? 'bg-[var(--violet-soft)] text-[var(--violet-text)]'
                        : source === 'personal'
                          ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                          : source === 'public'
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                    const sourceLabel =
                      source === 'override'
                        ? t('varSourceOverride')
                        : source === 'personal'
                          ? t('varSourcePersonal')
                          : source === 'public'
                            ? t('varSourcePublic')
                            : t('varSourceMissing')
                    return (
                      <span
                        key={varName}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono ${badgeStyle}`}
                      >
                        {resolved?.isSecret && <Lock className="h-2.5 w-2.5" />}
                        <span>{`{{${varName}}}`}</span>
                        <span className="opacity-75">· {sourceLabel}</span>
                      </span>
                    )
                  })}
                </div>
              )}

              {/* Request Sub-tabs (concentric rounded-[12px] p-0.5 + rounded-[10px]) */}
              <div className="no-print flex flex-wrap items-center gap-2">
                <div className="inline-flex flex-wrap rounded-[12px] bg-[var(--fill)] p-0.5">
                  {(
                    [
                      ['query', 'Query', draft.query.length],
                      ['headers', 'Headers', draft.headers.length],
                      ['body', 'Body', draft.bodyType !== 'none' ? 1 : 0],
                      ['auth', locale === 'zh' ? '授权' : 'Auth', draft.authType !== 'none' ? 1 : 0],
                      ['overrides', locale === 'zh' ? '临时覆盖' : 'Overrides', Object.keys(adhocOverrides).length],
                      ['examples', t('examples'), examples.length],
                    ] as const
                  ).map(([key, label, cnt]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setReqSubTab(key)}
                      className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                        reqSubTab === key
                          ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                          : 'text-[var(--text-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      <span>{label}</span>
                      {cnt > 0 && <BadgeCount count={cnt} />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sub-tab content */}
              {reqSubTab === 'query' && (
                <KeyValueEditor
                  items={draft.query}
                  onChange={(next) => setDraft({ ...draft, query: next })}
                  addLabel={locale === 'zh' ? '添加 Query 参数' : 'Add Query Param'}
                  onUpdateRow={(idx, patch) => updateKeyValueList('query', idx, patch)}
                />
              )}

              {reqSubTab === 'headers' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh'
                      ? '请勿在此处保存明文 Authorization / Cookie / X-API-Key；保存时将自动拦截脱敏，请使用「授权」页签的个人内存令牌。'
                      : 'Never store plaintext Authorization / Cookie / X-API-Key here; sensitive literals are automatically stripped on save.'}
                  </p>
                  <KeyValueEditor
                    items={draft.headers}
                    onChange={(next) => setDraft({ ...draft, headers: next })}
                    addLabel={locale === 'zh' ? '添加请求头' : 'Add Header'}
                    onUpdateRow={(idx, patch) => updateKeyValueList('headers', idx, patch)}
                  />
                </div>
              )}

              {reqSubTab === 'body' && (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <AppSelect
                      value={draft.bodyType}
                      onValueChange={(v) => setDraft({ ...draft, bodyType: v })}
                      options={[
                        { value: 'none', label: 'None' },
                        { value: 'json', label: 'JSON (application/json)' },
                        { value: 'form', label: 'Form (x-www-form-urlencoded)' },
                        { value: 'text', label: 'Plain Text' },
                      ]}
                      className="max-w-56"
                    />
                  </div>
                  {draft.bodyType !== 'none' && (
                    <textarea
                      rows={6}
                      value={draft.bodyContent}
                      onChange={(e) => setDraft({ ...draft, bodyContent: e.target.value })}
                      placeholder='{"tenantId": "{{tenant_id}}"}'
                      className="al-textarea font-mono text-xs"
                    />
                  )}
                </div>
              )}

              {reqSubTab === 'auth' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                        {locale === 'zh'
                          ? '契约授权类型声明（可保存至团队资产）'
                          : 'Contract Auth Type Declaration (Shared)'}
                      </label>
                      <AppSelect
                        value={draft.authType}
                        onValueChange={(v) =>
                          setDraft({
                            ...draft,
                            authType: v,
                            authConfig:
                              v === 'bearer'
                                ? { headerName: 'Authorization', prefix: 'Bearer' }
                                : v === 'api_key'
                                  ? { headerName: 'X-API-Key', in: 'header' }
                                  : v === 'basic'
                                    ? { headerName: 'Authorization', prefix: 'Basic' }
                                    : {},
                          })
                        }
                        options={[
                          { value: 'none', label: 'None' },
                          { value: 'bearer', label: 'Bearer Token' },
                          { value: 'api_key', label: 'API Key (Header)' },
                          { value: 'basic', label: 'Basic Auth' },
                        ]}
                      />
                    </div>
                    {draft.authType !== 'none' && (
                      <div>
                        <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
                          <Lock className="h-3.5 w-3.5 text-[var(--info-text)]" />
                          {locale === 'zh'
                            ? `当前环境个人令牌（${activeEnv?.name ?? '—'} · 仅内存）`
                            : `Personal Token (${activeEnv?.name ?? '—'} · Memory Only)`}
                        </label>
                        <input
                          type="password"
                          autoComplete="off"
                          value={personalAuthSecret}
                          disabled={!activeEnv}
                          onChange={(e) => {
                            if (activeEnv) {
                              personalSecretVault.set(
                                activeEnv.id,
                                'api_token',
                                e.target.value,
                              )
                            }
                          }}
                          placeholder={
                            locale === 'zh'
                              ? '临时输入合法授权值（切换环境自动隔离，绝不落库）'
                              : 'Enter temporary credential (isolated per env, never persisted)'
                          }
                          className="al-input font-mono"
                        />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-[11px] text-[var(--text-2)]">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                    <span>{t('memoryOnlyNotice')}</span>
                  </div>
                </div>
              )}

              {reqSubTab === 'overrides' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-[var(--text-3)]">
                    {locale === 'zh'
                      ? '本次临时覆盖优先级最高（覆盖环境公共配置与个人内存值），仅作用于当前调试，不会回写团队资产。'
                      : 'Highest precedence for the current run only; never saved back to shared collections.'}
                  </p>
                  <div className="space-y-1.5">
                    {referencedVarNames.map((vName) => (
                      <div key={vName} className="grid grid-cols-[140px_1fr] items-center gap-2">
                        <code className="truncate font-mono text-xs text-[var(--text-2)]">
                          {`{{${vName}}}`}
                        </code>
                        <input
                          type="text"
                          value={adhocOverrides[vName] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value
                            setAdhocOverrides((prev) => {
                              const next = { ...prev }
                              if (!val) delete next[vName]
                              else next[vName] = val
                              return next
                            })
                          }}
                          placeholder={
                            locale === 'zh'
                              ? `留空沿用继承值（当前：${resolvedVars.get(vName)?.source ?? 'missing'}）`
                              : `Leave empty to inherit (${resolvedVars.get(vName)?.source ?? 'missing'})`
                          }
                          className="al-input font-mono"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {reqSubTab === 'examples' && (
                <div className="space-y-2">
                  {examples.length === 0 ? (
                    <div className="rounded-xl bg-[var(--block-2)] py-6 text-center text-xs text-[var(--text-3)]">
                      {locale === 'zh'
                        ? '暂无脱敏示例；发送请求后可在下方响应面板点击「存为脱敏示例」。'
                        : 'No saved examples yet. Run a request and click "Save as Example" below.'}
                    </div>
                  ) : (
                    examples.map((ex) => (
                      <div
                        key={ex.id}
                        className="rounded-xl bg-[var(--block-2)] p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${statusCodeBadgeClass(ex.statusCode)}`}
                            >
                              {ex.statusCode}
                            </span>
                            <span className="font-semibold text-[var(--text)]">{ex.name}</span>
                            {ex.isDefault && (
                              <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] text-[var(--info-text)]">
                                default
                              </span>
                            )}
                          </div>
                          <div className="no-print flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleCreateMockFromExample(ex)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                            >
                              <Wand2 className="h-3 w-3" />
                              {t('createMockFromExample')}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.deleteExample(ex.id)
                                void loadRequestDetail(draft.id)
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-[var(--block)] p-2.5 font-mono text-[11px] text-[var(--text-2)]">
                          {ex.body || '(empty)'}
                        </pre>
                      </div>
                    ))
                  )}
                </div>
              )}
            </section>

            {/* BOTTOM PANEL: Response Viewer */}
            <section className="no-print space-y-3 rounded-2xl bg-[var(--block)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '响应结果' : 'Response'}
                  </span>
                  {response && (
                    <>
                      {response.statusCode > 0 && (
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${statusCodeBadgeClass(response.statusCode)}`}
                        >
                          {response.statusCode} {response.statusText}
                        </span>
                      )}
                      <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-2)] tabular-nums">
                        {response.durationMs} ms
                      </span>
                      <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-2)] tabular-nums">
                        {formatBytes(response.sizeBytes)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          response.mode === 'server_forward'
                            ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                            : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        }`}
                      >
                        {response.mode === 'server_forward' ? t('modeForward') : t('modeDirect')}
                      </span>
                    </>
                  )}
                </div>

                {response && response.outcome === 'success' && !response.isBinary && (
                  <button
                    type="button"
                    onClick={() => setRedactOpen(true)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {t('saveAsExample')}
                  </button>
                )}
              </div>

              {!response ? (
                <div className="rounded-xl bg-[var(--block-2)] py-10 text-center text-xs text-[var(--text-3)]">
                  {sending
                    ? t('sending')
                    : locale === 'zh'
                      ? '点击「发送」发起受控调试，或在「Mock」页签快速体验内置静态 Mock 路由。'
                      : 'Click Send to execute, or test built-in static Mock routes in the Mock tab.'}
                </div>
              ) : response.outcome === 'cancelled' ? (
                <div className="flex items-start gap-2.5 rounded-xl bg-[var(--warning-soft)] p-3.5 text-xs text-[var(--warning-text)]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t('cancelledNotice')}</span>
                </div>
              ) : response.isCorsBlocked ? (
                <div className="space-y-1.5 rounded-xl bg-[var(--warning-soft)] p-3.5 text-xs text-[var(--warning-text)]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    {t('corsBlockedTitle')}
                  </div>
                  <p className="leading-relaxed">{t('corsBlockedDetail')}</p>
                </div>
              ) : response.errorMessage ? (
                <div className="flex items-start gap-2.5 rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="break-all">{response.errorMessage}</span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {response.truncated && (
                    <div className="rounded-lg bg-[var(--warning-soft)] px-3 py-1.5 text-[11px] text-[var(--warning-text)]">
                      {t('truncatedNotice')}
                    </div>
                  )}

                  {response.isBinary ? (
                    <div className="rounded-xl bg-[var(--block-2)] p-6 text-center text-xs text-[var(--text-2)]">
                      {t('binarySuppressed')} ({response.contentType || 'binary'}, {formatBytes(response.sizeBytes)})
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                          {(
                            [
                              ['pretty', t('jsonFormatted')],
                              ['raw', t('rawText')],
                              ['diff', t('structureDiff')],
                            ] as const
                          ).map(([k, lbl]) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setRespView(k)}
                              className={`h-[28px] rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                                respView === k
                                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                        {respView !== 'diff' && (
                          <div className="relative w-full sm:w-56">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                            <input
                              type="text"
                              value={respSearch}
                              onChange={(e) => setRespSearch(e.target.value)}
                              placeholder={locale === 'zh' ? '筛选响应行…' : 'Filter response lines…'}
                              className="al-input pl-8"
                            />
                          </div>
                        )}
                      </div>

                      {respView === 'diff' ? (
                        !defaultExample ? (
                          <div className="rounded-xl bg-[var(--block-2)] p-4 text-xs text-[var(--text-3)]">
                            {locale === 'zh'
                              ? '当前接口尚未保存对比样例。'
                              : 'No saved example available to compare against.'}
                          </div>
                        ) : !structureDiff?.valid ? (
                          <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                            {structureDiff?.error}
                          </div>
                        ) : structureDiff.items.length === 0 ? (
                          <div className="rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
                            {locale === 'zh'
                              ? `结构完全一致（对比基准：${defaultExample.name}）`
                              : `Schema matches "${defaultExample.name}" cleanly`}
                          </div>
                        ) : (
                          <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)] text-xs">
                            {structureDiff.items.map((item, idx) => (
                              <div key={idx} className="flex items-center justify-between gap-2 px-3 py-2">
                                <code className="font-mono text-[var(--text)]">{item.path}</code>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                    item.kind === 'missing'
                                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                                      : item.kind === 'added'
                                        ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                                        : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                                  }`}
                                >
                                  {item.kind === 'type_mismatch'
                                    ? `${item.expectedType} → ${item.actualType}`
                                    : item.kind}
                                </span>
                              </div>
                            ))}
                          </div>
                        )
                      ) : (
                        <pre className="max-h-96 overflow-auto rounded-xl bg-[var(--block-2)] p-3.5 font-mono text-xs leading-relaxed text-[var(--text)]">
                          {filteredResponseText || '(empty response)'}
                        </pre>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Drawers & Modals */}
      <ImportDrawer
        open={importOpen}
        onOpenChange={setImportOpen}
        collections={collections}
        activeCollectionId={selectedCollectionId}
        onImported={(colId) => {
          onRefreshAll()
          setSelectedCollectionId(colId)
          void loadTree(colId)
        }}
      />

      <ExampleRedactDrawer
        open={redactOpen}
        onOpenChange={setRedactOpen}
        requestId={draft?.id ?? ''}
        response={response}
        onSaved={() => {
          if (draft) void loadRequestDetail(draft.id)
          onRefreshAll()
        }}
      />

      <RevisionsDrawer
        open={revisionsOpen}
        onOpenChange={setRevisionsOpen}
        request={draft}
        onRestored={(updated) => {
          setDraft(updated)
          void loadTree(updated.collectionId)
        }}
      />

      <BatchOpsDrawer
        open={batchOpen}
        onOpenChange={setBatchOpen}
        collectionId={selectedCollectionId}
        folders={tree?.folders ?? []}
        requests={tree?.requests ?? []}
        onUpdated={() => {
          if (selectedCollectionId) void loadTree(selectedCollectionId)
          onRefreshAll()
        }}
      />

      <ShareEmbedModal
        open={shareOpen}
        onOpenChange={setShareOpen}
        collectionId={selectedCollectionId}
        collectionName={tree?.collection.name ?? ''}
      />
    </div>
  )
}

function KeyValueEditor({
  items,
  onChange,
  addLabel,
  onUpdateRow,
}: {
  items: KeyValue[]
  onChange: (next: KeyValue[]) => void
  addLabel: string
  onUpdateRow: (idx: number, patch: Partial<KeyValue>) => void
}) {
  return (
    <div className="space-y-2">
      {items.map((row, idx) => (
        <div
          key={idx}
          className="grid grid-cols-[auto_1fr_1fr_auto] items-center gap-2"
        >
          <input
            type="checkbox"
            checked={row.enabled}
            onChange={(e) => onUpdateRow(idx, { enabled: e.target.checked })}
            className="h-4 w-4 accent-[var(--brand)]"
          />
          <input
            type="text"
            value={row.key}
            onChange={(e) => onUpdateRow(idx, { key: e.target.value })}
            placeholder="key"
            className="al-input font-mono"
          />
          <input
            type="text"
            value={row.value}
            onChange={(e) => onUpdateRow(idx, { value: e.target.value })}
            placeholder="value or {{variable}}"
            className="al-input font-mono"
          />
          <button
            type="button"
            onClick={() => onChange(items.filter((_, i) => i !== idx))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([...items, { key: '', value: '', enabled: true, description: '' }])
        }
        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
      >
        <Plus className="h-3.5 w-3.5" />
        {addLabel}
      </button>
    </div>
  )
}
