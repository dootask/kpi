import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  Copy,
  Download,
  FileCheck2,
  Lock,
  MapPin,
  Package,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Repeat,
  Route as RouteIcon,
  Scale,
  Search,
  Send,
  Truck,
  Upload,
  UserCheck,
} from 'lucide-react'
import { Toaster } from 'sonner'
import {
  ConservationStrip,
  CountBadge,
  StatusPill,
  statusTone,
  UserAvatar,
} from '@/components/CommonUI'
import {
  AddStopDrawer,
  CreateRouteDrawer,
  CsvImportDrawer,
  ExceptionActionDrawer,
  PodDetailDrawer,
  ReassignDrawer,
} from '@/components/Drawers'
import {
  RouteManifestPrintSheet,
  SingleStopPodPrintSheet,
} from '@/components/PrintSheets'
import { SharePodModal } from '@/components/SharePodModal'
import { api, ApiError } from '@/lib/api'
import {
  confirmAction,
  createDeliveryTaskViaHost,
  HostProvider,
  showToast,
  useHost,
} from '@/lib/dootask'
import {
  LocaleProvider,
  translateCondition,
  translateResolution,
  translateStatus,
  useLocale,
} from '@/lib/i18n'
import {
  loadPendingQueue,
  markPendingPodError,
  removePendingPod,
  subscribeOfflineQueue,
  type PendingSyncItem,
} from '@/lib/offline-queue'
import type {
  AddressTemplate,
  AnalyticsData,
  AuditLog,
  AuthUser,
  DashboardData,
  DeliveryRoute,
  DeliveryStop,
  DepartmentLite,
  DispatchReassignment,
  ReturnHandoff,
  SingleStopPod,
  UnclearedExceptionItem,
} from '@/lib/types'
import { DriverStopPage } from '@/pages/DriverStopPage'
import { PublicPodPage } from '@/pages/PublicPodPage'

type MainTab = 'today' | 'dispatch' | 'exceptions' | 'pods' | 'analytics'

function extractPublicShareToken(pathname: string): string | null {
  const m = pathname.match(/(?:^|\/apps\/delivery)\/p\/([^/?#]+)/)
  return m && m[1] ? decodeURIComponent(m[1]) : null
}

function DeliveryWorkspace() {
  const { theme } = useHost()
  const { locale, L, t } = useLocale()

  const [tab, setTab] = useState<MainTab>(() => {
    const qp = new URLSearchParams(window.location.search).get('tab')
    if (
      qp === 'dispatch' ||
      qp === 'exceptions' ||
      qp === 'pods' ||
      qp === 'analytics'
    ) {
      return qp
    }
    return 'today'
  })

  const [hasLoaded, setHasLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [me, setMe] = useState<AuthUser | null>(null)
  const [departments, setDepartments] = useState<Array<DepartmentLite>>([])
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [routes, setRoutes] = useState<Array<DeliveryRoute>>([])
  const [exceptions, setExceptions] = useState<Array<UnclearedExceptionItem>>([])
  const [handoffs, setHandoffs] = useState<Array<ReturnHandoff>>([])
  const [pods, setPods] = useState<Array<SingleStopPod>>([])
  const [templates, setTemplates] = useState<Array<AddressTemplate>>([])
  const [reassignments, setReassignments] = useState<Array<DispatchReassignment>>([])
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null)
  const [auditLogs, setAuditLogs] = useState<Array<AuditLog>>([])

  const [pendingQueue, setPendingQueue] = useState<Array<PendingSyncItem>>(() =>
    loadPendingQueue(),
  )
  const [syncingQueue, setSyncingQueue] = useState(false)
  const [activeStopId, setActiveStopId] = useState<string | null>(null)
  const [deepLinkedStop, setDeepLinkedStop] = useState<DeliveryStop | null>(null)
  const [highlightedRouteId, setHighlightedRouteId] = useState<string | null>(null)
  const [highlightedLineId, setHighlightedLineId] = useState<string | null>(null)
  const [highlightedHandoffId, setHighlightedHandoffId] = useState<string | null>(null)
  const deepLinkAppliedRef = useRef(false)

  const [dispatchStatus, setDispatchStatus] = useState('all')
  const [podKeyword, setPodKeyword] = useState('')
  const [excOnlyUncleared, setExcOnlyUncleared] = useState(true)

  const [createRouteOpen, setCreateRouteOpen] = useState(false)
  const [csvDrawerOpen, setCsvDrawerOpen] = useState(false)
  const [addStopRoute, setAddStopRoute] = useState<DeliveryRoute | null>(null)
  const [addStopOpen, setAddStopOpen] = useState(false)

  const [reassignTarget, setReassignTarget] = useState<
    | { kind: 'route'; route: DeliveryRoute }
    | { kind: 'stop'; stop: DeliveryStop }
    | null
  >(null)
  const [reassignOpen, setReassignOpen] = useState(false)

  const [excDrawerOpen, setExcDrawerOpen] = useState(false)
  const [excDrawerMode, setExcDrawerMode] = useState<'return' | 'loss' | 'redeliver'>(
    'return',
  )
  const [excItem, setExcItem] = useState<UnclearedExceptionItem | null>(null)

  const [detailPod, setDetailPod] = useState<SingleStopPod | null>(null)
  const [detailPodOpen, setDetailPodOpen] = useState(false)

  const [shareStop, setShareStop] = useState<{
    stopId: string
    stopNo: string
    customerName: string
  } | null>(null)
  const [shareModalOpen, setShareModalOpen] = useState(false)

  const [printTarget, setPrintTarget] = useState<
    | { kind: 'pod'; pod: SingleStopPod; mode: 'a4' | 'thermal' }
    | { kind: 'manifest'; route: DeliveryRoute }
    | null
  >(null)

  useEffect(() => {
    return subscribeOfflineQueue(() => {
      setPendingQueue(loadPendingQueue())
    })
  }, [])

  const loadAll = useCallback(async () => {
    setRefreshing(true)
    try {
      const [meRes, dashRes, routesRes, podsRes, tplRes] = await Promise.all([
        api.getMe(),
        api.getDashboard(),
        api.listRoutes(),
        api.listPods(),
        api.listTemplates(),
      ])
      setMe(meRes.user)
      setDashboard(dashRes)
      setRoutes(routesRes.routes)
      setPods(podsRes.pods)
      setTemplates(tplRes.templates)

      if (meRes.user.canViewAll) {
        const [excRes, rhRes, anaRes, audRes, reasRes] = await Promise.all([
          api.listUnclearedExceptions().catch(() => ({ items: [] })),
          api.listReturnHandoffs().catch(() => ({ handoffs: [] })),
          api.getAnalytics().catch(() => null),
          api.listAuditLogs().catch(() => ({ logs: [] })),
          api.listReassignments().catch(() => ({ reassignments: [] })),
        ])
        setExceptions(excRes.items)
        setHandoffs(rhRes.handoffs)
        setAnalytics(anaRes)
        setAuditLogs(audRes.logs)
        setReassignments(reasRes.reassignments)
      }
      api
        .getDepartments()
        .then((r) => setDepartments(r.departments))
        .catch(() => {})
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setHasLoaded(true)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Apply URL deep-link query params once after initial data loads (federated search open.query)
  useEffect(() => {
    if (!hasLoaded || deepLinkAppliedRef.current) return
    deepLinkAppliedRef.current = true
    const params = new URLSearchParams(window.location.search)
    const qTab = params.get('tab') || ''
    const qStopId = (
      params.get('stop_id') ||
      params.get('waybill_id') ||
      ''
    ).trim()
    const qPodId = (params.get('pod_id') || '').trim()
    const qOrderId = (params.get('order_id') || '').trim()
    const qRouteId = (params.get('route_id') || '').trim()
    const qLineId = (params.get('line_id') || '').trim()
    const qHandoffId = (params.get('handoff_id') || '').trim()
    const qView = (params.get('view') || '').trim()

    if (qHandoffId) {
      setTab('exceptions')
      setHighlightedHandoffId(qHandoffId)
      setTimeout(() => {
        document
          .querySelector(`[data-handoff-id="${CSS.escape(qHandoffId)}"]`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 80)
      return
    }

    if (qLineId) {
      setTab('exceptions')
      const matchedExc = exceptions.find((e) => e.lineId === qLineId)
      if (matchedExc?.isCleared) {
        setExcOnlyUncleared(false)
      }
      setHighlightedLineId(qLineId)
      setTimeout(() => {
        document
          .querySelector(`[data-line-id="${CSS.escape(qLineId)}"]`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 80)
      return
    }

    if (qRouteId) {
      setTab('dispatch')
      setDispatchStatus('all')
      setHighlightedRouteId(qRouteId)
      setTimeout(() => {
        document
          .querySelector(`[data-route-id="${CSS.escape(qRouteId)}"]`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 80)
      return
    }

    if (qPodId || ((qTab === 'pods' || qView === 'pod') && (qStopId || qOrderId))) {
      setTab('pods')
      const matchedPod = pods.find(
        (p) =>
          (qStopId && p.stopId === qStopId) ||
          (qPodId && (p.podNo === qPodId || p.stopId === qPodId)) ||
          (qOrderId && p.consignments.some((c) => c.orderNo === qOrderId)),
      )
      if (matchedPod) {
        setDetailPod(matchedPod)
        setDetailPodOpen(true)
      } else if (qStopId) {
        void api
          .getStopPod(qStopId)
          .then((res) => {
            setDetailPod(res.pod)
            setDetailPodOpen(true)
          })
          .catch(() => {})
      }
      return
    }

    if (qStopId || qOrderId) {
      let targetStopId = qStopId
      if (!targetStopId && qOrderId) {
        for (const r of routes) {
          const found = r.stops.find((s) =>
            s.consignments.some((c) => c.orderNo === qOrderId),
          )
          if (found) {
            targetStopId = found.id
            break
          }
        }
      }
      if (targetStopId) {
        let foundInRoutes = false
        for (const r of routes) {
          if (r.stops.some((s) => s.id === targetStopId)) {
            foundInRoutes = true
            break
          }
        }
        setActiveStopId(targetStopId)
        if (!foundInRoutes) {
          void api
            .getStop(targetStopId)
            .then((res) => setDeepLinkedStop(res.stop))
            .catch(() => setActiveStopId(null))
        }
      }
    }
  }, [hasLoaded, routes, pods, exceptions])

  const handleSyncQueue = useCallback(async () => {
    const queue = loadPendingQueue()
    if (queue.length === 0) return
    setSyncingQueue(true)
    let okCount = 0
    let conflictCount = 0
    for (const item of queue) {
      try {
        await api.submitPod(item.stopId, item.payload)
        removePendingPod(item.payload.deviceEventId)
        okCount += 1
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          conflictCount += 1
          markPendingPodError(item.payload.deviceEventId, err.message)
        } else if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
          markPendingPodError(item.payload.deviceEventId, err.message)
        } else {
          markPendingPodError(
            item.payload.deviceEventId,
            (err as Error).message || L('网络不可用', 'Network unavailable'),
          )
        }
      }
    }
    setSyncingQueue(false)
    if (okCount > 0) {
      await showToast(
        'success',
        L(
          `已成功同步 ${okCount} 条离线签收记录`,
          `Synced ${okCount} offline POD record(s)`,
        ),
      )
      await loadAll()
    }
    if (conflictCount > 0) {
      await showToast(
        'warning',
        L(
          `有 ${conflictCount} 条记录因站点改派版本冲突(409)被拦截，请联系调度复核`,
          `${conflictCount} record(s) blocked by reassignment version conflict (409)`,
        ),
      )
    }
  }, [loadAll, L])

  const activeStop = useMemo(() => {
    if (!activeStopId) return null
    for (const r of routes) {
      const found = r.stops.find((s) => s.id === activeStopId)
      if (found) return found
    }
    if (deepLinkedStop && deepLinkedStop.id === activeStopId) {
      return deepLinkedStop
    }
    return null
  }, [routes, activeStopId, deepLinkedStop])

  const unclearedExceptionCount = useMemo(
    () => exceptions.filter((e) => !e.isCleared).length,
    [exceptions],
  )

  const openRoutes = useMemo(
    () => routes.filter((r) => r.status !== 'closed'),
    [routes],
  )

  const filteredDispatchRoutes = useMemo(() => {
    if (dispatchStatus === 'all') return routes
    return routes.filter((r) => r.status === dispatchStatus)
  }, [routes, dispatchStatus])

  const filteredExceptions = useMemo(
    () => (excOnlyUncleared ? exceptions.filter((e) => !e.isCleared) : exceptions),
    [exceptions, excOnlyUncleared],
  )

  const filteredPods = useMemo(() => {
    const kw = podKeyword.trim().toLowerCase()
    if (!kw) return pods
    return pods.filter((p) => {
      const hay = `${p.podNo} ${p.stopNo} ${p.customerName} ${p.signerName} ${p.consignments
        .map((c) => c.orderNo)
        .join(' ')}`.toLowerCase()
      return hay.includes(kw)
    })
  }, [pods, podKeyword])

  function triggerPrintPod(pod: SingleStopPod, mode: 'a4' | 'thermal') {
    setPrintTarget({ kind: 'pod', pod, mode })
    setTimeout(() => window.print(), 120)
  }

  function triggerPrintManifest(route: DeliveryRoute) {
    setPrintTarget({ kind: 'manifest', route })
    setTimeout(() => window.print(), 120)
  }

  async function handleCloseRoute(route: DeliveryRoute) {
    if (!route.conservation.canClose) {
      await showToast(
        'warning',
        L(
          `暂不可关闭：${route.conservation.blockers[0] || '存在未核清站点或异常件'}`,
          `Cannot close route yet: ${route.conservation.pendingReturnQty} pending return(s), ${route.conservation.pendingLossQty} pending loss(es), or open stops remain.`,
        ),
      )
      return
    }
    const ok = await confirmAction({
      title: L('核清并关闭配送线路', 'Clear & Close Route'),
      content: L(
        `确认关闭线路 ${route.routeNo}（${route.title}）？\n发运 ${route.conservation.dispatchedQty} = 净签收 ${route.conservation.signedQty} + 已返仓 ${route.conservation.returnedQty} + 已裁损失 ${route.conservation.settledLossQty}。关闭后不可再追加或改派。`,
        `Close route ${route.routeNo} (${route.title})?\nDispatched ${route.conservation.dispatchedQty} = Signed ${route.conservation.signedQty} + Returned ${route.conservation.returnedQty} + Settled Loss ${route.conservation.settledLossQty}. Closed routes cannot be edited.`,
      ),
      okType: 'primary',
    })
    if (!ok) return
    try {
      await api.closeRoute(route.id)
      await showToast(
        'success',
        L(`线路 ${route.routeNo} 已核清关闭`, `Route ${route.routeNo} closed`),
      )
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleCloneRoute(route: DeliveryRoute) {
    const ok = await confirmAction({
      title: L('复用线路生成新草稿', 'Clone Route as Draft'),
      content: L(
        `确认基于「${route.title}」复用其停靠点与客户配置生成今日新线路草稿？`,
        `Clone "${route.title}" stops and customer setup into a new draft route for today?`,
      ),
    })
    if (!ok) return
    try {
      const today = new Date().toISOString().slice(0, 10)
      await api.cloneRoute(route.id, { routeDate: today })
      await showToast(
        'success',
        L('已复用生成新线路草稿', 'Cloned into new draft route'),
      )
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleMoveStop(route: DeliveryRoute, index: number, delta: number) {
    const targetIdx = index + delta
    if (targetIdx < 0 || targetIdx >= route.stops.length) return
    const ids = route.stops.map((s) => s.id)
    const tmp = ids[index]
    ids[index] = ids[targetIdx]
    ids[targetIdx] = tmp
    try {
      await api.reorderRouteStops(route.id, ids)
      await showToast('success', L('已更新停靠站序', 'Stop sequence updated'))
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleExportReturnsCsv() {
    try {
      const res = await api.exportReturnsCsv()
      const a = document.createElement('a')
      a.href = res.downloadUrl
      a.download = res.filename
      a.click()
      await showToast(
        'success',
        L(
          `已导出 ${res.count} 条退回交接明细 CSV（UTF-8 BOM 防公式注入，可供退换货系统导入）`,
          `Exported ${res.count} return handoff row(s) as formula-safe UTF-8 BOM CSV`,
        ),
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleExceptionToTask(item: UnclearedExceptionItem) {
    const created = await createDeliveryTaskViaHost({
      kind: item.pendingReturnQty > 0 ? 'rejection' : 'shortage',
      refNo: item.stopNo,
      orderNo: item.orderNo,
      summary: `${item.customerName} · ${item.sku} ${item.itemName} (${L('待返仓', 'Pending Return')} ${item.pendingReturnQty} / ${L('待裁损', 'Pending Loss')} ${item.pendingLossQty})`,
      reason: item.exceptionReason || L('配送差异待跟进核清', 'Delivery variance pending clearance'),
    })
    if (created) {
      await showToast(
        'success',
        L(
          `已创建工作台协同任务 #${created.taskId}`,
          `Created workspace task #${created.taskId}`,
        ),
      )
    }
  }

  if (activeStop) {
    return (
      <>
        <Toaster theme={theme} position="top-center" richColors />
        <DriverStopPage
          stop={activeStop}
          pendingSyncCount={pendingQueue.length}
          syncingQueue={syncingQueue}
          onSyncQueue={handleSyncQueue}
          onBack={() => {
            setActiveStopId(null)
            setDeepLinkedStop(null)
          }}
          onUpdated={() => {
            void loadAll()
            if (deepLinkedStop && activeStopId) {
              void api
                .getStop(activeStopId)
                .then((res) => setDeepLinkedStop(res.stop))
                .catch(() => {})
            }
          }}
          onOpenShare={(s) => {
            setShareStop({
              stopId: s.id,
              stopNo: s.stopNo,
              customerName: s.customerName,
            })
            setShareModalOpen(true)
          }}
        />
        <SharePodModal
          open={shareModalOpen}
          stopId={shareStop?.stopId ?? null}
          stopNo={shareStop?.stopNo ?? ''}
          customerName={shareStop?.customerName ?? ''}
          onClose={() => setShareModalOpen(false)}
        />
      </>
    )
  }

  const tabs: Array<{
    id: MainTab
    label: string
    icon: React.ReactNode
    badge?: number
  }> = [
    {
      id: 'today',
      label: t('tabToday'),
      icon: <Truck className="h-3.5 w-3.5 shrink-0" />,
      badge: dashboard?.pendingStops,
    },
    {
      id: 'dispatch',
      label: t('tabDispatch'),
      icon: <RouteIcon className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'exceptions',
      label: t('tabExceptions'),
      icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" />,
      badge: unclearedExceptionCount,
    },
    {
      id: 'pods',
      label: t('tabPods'),
      icon: <FileCheck2 className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'analytics',
      label: t('tabAnalytics'),
      icon: <BarChart3 className="h-3.5 w-3.5 shrink-0" />,
    },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      <Toaster theme={theme} position="top-center" richColors />

      {/* Top Transparent Immersive Header */}
      <header className="del-app-header del-no-print justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#2D8A68] text-white">
            <Truck className="h-4 w-4" strokeWidth={2.2} />
          </div>
          <h1
            title={t('appTitle')}
            className="min-w-0 truncate text-[15px] font-semibold tracking-tight text-[var(--text)] md:shrink-0"
          >
            {t('appTitle')}
          </h1>

          {/* Desktop Concentric Segmented Tabs */}
          <nav
            aria-label="Primary Tabs"
            className="del-no-scrollbar ml-1.5 hidden min-w-0 items-center overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
          >
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap select-none transition-colors xl:gap-1.5 xl:px-2.5 ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  {item.icon}
                  <span className="leading-none">{item.label}</span>
                  {item.badge ? (
                    <CountBadge
                      count={item.badge}
                      tone={item.id === 'exceptions' ? 'danger' : 'primary'}
                    />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Header Controls aligned with capsule height */}
        <div className="flex shrink-0 items-center gap-1.5">
          {me?.canDispatch ? (
            <button
              type="button"
              onClick={() => setCreateRouteOpen(true)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-full bg-[var(--brand)] px-2.5 text-xs font-medium text-white whitespace-nowrap select-none del-hover-primary xl:px-3"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline leading-none">{t('newRoute')}</span>
            </button>
          ) : null}
          <button
            type="button"
            title={t('refresh')}
            aria-label={t('refresh')}
            onClick={() => void loadAll()}
            disabled={refreshing}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] items-center justify-center rounded-full bg-[var(--fill)] text-[var(--text-2)] del-hover-fill disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Mobile Dedicated Primary Tab Strip */}
      <div className="del-no-print shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="del-no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                {item.icon}
                <span className="leading-none">{item.label}</span>
                {item.badge ? (
                  <CountBadge
                    count={item.badge}
                    tone={item.id === 'exceptions' ? 'danger' : 'primary'}
                  />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Fluid Full-Width Content */}
      <main className="del-no-print min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!hasLoaded ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-2xl bg-[var(--block)] p-4"
              />
            ))}
          </div>
        ) : null}

        {/* ==================== TAB 1: TODAY ROUTES & DRIVER STOPS ==================== */}
        {hasLoaded && tab === 'today' ? (
          <div className="space-y-4">
            {/* KPI Row */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="del-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpiPendingStops')}
                </div>
                <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--info-text)] md:text-2xl">
                  {dashboard?.pendingStops ?? 0}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {L(
                    `进行中线路 ${dashboard?.openRoutes ?? 0} 条`,
                    `${dashboard?.openRoutes ?? 0} active route(s)`,
                  )}
                </div>
              </div>
              <div className="del-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpiCompletedStops')}
                </div>
                <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--primary-text)] md:text-2xl">
                  {dashboard?.completedStops ?? 0}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {L(
                    `净签收 ${dashboard?.signedQty ?? 0} / 发运 ${dashboard?.dispatchedQty ?? 0}`,
                    `Signed ${dashboard?.signedQty ?? 0} / Dispatched ${dashboard?.dispatchedQty ?? 0}`,
                  )}
                </div>
              </div>
              <div className="del-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpiUncleared')}
                </div>
                <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--danger-text)] md:text-2xl">
                  {dashboard?.unclearedCount ?? 0}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {L(
                    `待返仓 ${dashboard?.pendingReturnQty ?? 0} · 待裁损 ${dashboard?.pendingLossQty ?? 0}`,
                    `Pending Return ${dashboard?.pendingReturnQty ?? 0} · Loss ${dashboard?.pendingLossQty ?? 0}`,
                  )}
                </div>
              </div>
              <div className="del-card-hover rounded-2xl bg-[var(--block)] p-4">
                <div className="text-xs text-[var(--text-3)]">
                  {t('kpiCompletionRate')}
                </div>
                <div className="mt-1.5 text-xl font-bold tabular-nums text-[var(--text)] md:text-2xl">
                  {dashboard && dashboard.totalStops > 0
                    ? `${dashboard.completionRatePct}%`
                    : '—'}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-3)] tabular-nums">
                  {L(
                    `总停靠点 ${dashboard?.totalStops ?? 0} 站`,
                    `${dashboard?.totalStops ?? 0} total stop(s)`,
                  )}
                </div>
              </div>
            </div>

            {/* Active Routes & Stops */}
            {openRoutes.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                {L('今日暂无进行中的配送线路', 'No active delivery routes for today')}
              </div>
            ) : (
              <div className="space-y-4">
                {openRoutes.map((route) => (
                  <div
                    key={route.id}
                    className="rounded-2xl bg-[var(--block)] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-semibold text-[var(--text)]">
                            {route.title}
                          </h2>
                          <StatusPill tone={statusTone(route.status)}>
                            {translateStatus(route.status, locale)}
                          </StatusPill>
                          <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                            {route.routeNo} · v{route.dispatchVersion}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                          <UserAvatar
                            userid={route.driverUserId}
                            name={route.driverName || L('未分派司机', 'Unassigned')}
                            clickable
                          />
                          <span>
                            {L('车辆', 'Vehicle')} {route.vehicleNo || '—'}
                          </span>
                          <span>
                            {L('片区', 'Zone')} {route.zone || '—'}
                          </span>
                          <span>
                            {L('发运仓', 'Depot')} {route.depotName || '—'}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => triggerPrintManifest(route)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] del-hover-fill"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          <span>{t('printManifest')}</span>
                        </button>
                        {me?.canReview ? (
                          <button
                            type="button"
                            onClick={() => void handleCloseRoute(route)}
                            className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium ${
                              route.conservation.canClose
                                ? 'bg-[var(--brand)] text-white del-hover-primary'
                                : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            }`}
                          >
                            <Lock className="h-3.5 w-3.5" />
                            <span>
                              {route.conservation.canClose
                                ? t('closeRoute')
                                : L('待核清（不可关）', 'Uncleared (Blocked)')}
                            </span>
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <ConservationStrip summary={route.conservation} />

                    {!route.conservation.canClose &&
                    route.conservation.blockers.length > 0 ? (
                      <div className="rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
                        {L(
                          `关单阻断：${route.conservation.blockers.slice(0, 2).join('；')}`,
                          `Closure blocked (${route.conservation.blockers.length} item(s)): pending return ${route.conservation.pendingReturnQty}, pending loss ${route.conservation.pendingLossQty}, open stops remaining.`,
                        )}
                      </div>
                    ) : null}

                    {/* Stops inside Route */}
                    <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-xl bg-[var(--block-2)]">
                      {route.stops.map((s) => (
                        <div
                          key={s.id}
                          className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--primary-soft)] px-1.5 text-[11px] font-bold text-[var(--primary-text)] tabular-nums">
                                {s.seqNo}
                              </span>
                              <span className="text-sm font-semibold text-[var(--text)]">
                                {s.customerName}
                              </span>
                              <StatusPill tone={statusTone(s.status)}>
                                {translateStatus(s.status, locale)}
                              </StatusPill>
                              <span className="font-mono text-[11px] text-[var(--text-3)]">
                                {s.stopNo} · v{s.dispatchVersion}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
                                {s.address}
                              </span>
                              <span>
                                {L('时间窗', 'Window')} {s.timeWindowStart}–
                                {s.timeWindowEnd}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums text-[var(--text-3)]">
                              {s.consignments.map((c) => (
                                <span key={c.id} className="font-mono">
                                  {c.orderNo}
                                </span>
                              ))}
                              <span>
                                {t('consvDispatched')} {s.conservation.dispatchedQty} ·{' '}
                                {t('consvSigned')} {s.conservation.signedQty}
                                {s.conservation.pendingReturnQty > 0
                                  ? ` · ${t('consvPendingReturn')} ${s.conservation.pendingReturnQty}`
                                  : ''}
                                {s.conservation.pendingLossQty > 0
                                  ? ` · ${t('consvPendingLoss')} ${s.conservation.pendingLossQty}`
                                  : ''}
                              </span>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveStopId(s.id)}
                              className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white del-hover-primary"
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              <span>{t('openDriverStop')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setShareStop({
                                  stopId: s.id,
                                  stopNo: s.stopNo,
                                  customerName: s.customerName,
                                })
                                setShareModalOpen(true)
                              }}
                              className="inline-flex h-9 md:h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] del-hover-block"
                            >
                              <QrCode className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                              <span>{t('shareCustomer')}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* ==================== TAB 2: DISPATCH & ROUTE MANAGEMENT ==================== */}
        {hasLoaded && tab === 'dispatch' ? (
          <div className="space-y-4">
            <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: t('filterAll') },
                  { id: 'draft', label: t('st_draft') },
                  { id: 'dispatched', label: t('st_dispatched') },
                  { id: 'in_transit', label: t('st_in_transit') },
                  { id: 'closed', label: t('st_closed') },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setDispatchStatus(f.id)}
                    className={`inline-flex h-8 items-center rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                      dispatchStatus === f.id
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--block)] text-[var(--text-2)] del-hover-block'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {me?.canDispatch ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCsvDrawerOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] del-hover-block"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{t('importCsv')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateRouteOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white del-hover-primary"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('newRoute')}</span>
                  </button>
                </div>
              ) : null}
            </div>

            <div className="space-y-3">
              {filteredDispatchRoutes.map((route) => (
                <div
                  key={route.id}
                  data-route-id={route.id}
                  className={`rounded-2xl bg-[var(--block)] p-4 space-y-3 transition-shadow ${
                    highlightedRouteId === route.id
                      ? 'ring-2 ring-[var(--brand)]'
                      : ''
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text)]">
                          {route.title}
                        </span>
                        <StatusPill tone={statusTone(route.status)}>
                          {translateStatus(route.status, locale)}
                        </StatusPill>
                        <span className="font-mono text-xs text-[var(--text-3)]">
                          {route.routeNo} · {route.routeDate} · v{route.dispatchVersion}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                        <UserAvatar
                          userid={route.driverUserId}
                          name={route.driverName || L('待派司机', 'Unassigned')}
                          clickable
                        />
                        <span>
                          {L('车牌', 'Vehicle')} {route.vehicleNo || '—'}
                        </span>
                        <span>
                          {L('发运仓', 'Depot')} {route.depotName || '—'}
                        </span>
                        <span>
                          {L(`停靠点 ${route.stops.length} 站`, `${route.stops.length} stop(s)`)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {me?.canDispatch && route.status !== 'closed' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setAddStopRoute(route)
                              setAddStopOpen(true)
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>{t('addStop')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReassignTarget({ kind: 'route', route })
                              setReassignOpen(true)
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning-text)]"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>{t('reassignDriver')}</span>
                          </button>
                        </>
                      ) : null}
                      {me?.canDispatch ? (
                        <button
                          type="button"
                          onClick={() => void handleCloneRoute(route)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] del-hover-fill"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>{t('cloneRoute')}</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => triggerPrintManifest(route)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] del-hover-fill"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>{t('printManifest')}</span>
                      </button>
                      {me?.canReview && route.status !== 'closed' ? (
                        <button
                          type="button"
                          onClick={() => void handleCloseRoute(route)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          <span>{t('closeRoute')}</span>
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <ConservationStrip summary={route.conservation} />

                  {/* Reorderable Stops List */}
                  {route.stops.length > 0 ? (
                    <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                      {route.stops.map((s, idx) => (
                        <div
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="font-mono font-semibold text-[var(--primary-text)]">
                              #{s.seqNo}
                            </span>
                            <span className="font-medium text-[var(--text)] truncate">
                              {s.customerName}
                            </span>
                            <StatusPill tone={statusTone(s.status)}>
                              {translateStatus(s.status, locale)}
                            </StatusPill>
                            <span className="hidden sm:inline text-[var(--text-3)]">
                              {s.driverName} · v{s.dispatchVersion}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {me?.canDispatch && route.status !== 'closed' ? (
                              <>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => void handleMoveStop(route, idx, -1)}
                                  title={L('站序上移', 'Move Up')}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--block)] text-[var(--text-2)] disabled:opacity-35"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === route.stops.length - 1}
                                  onClick={() => void handleMoveStop(route, idx, 1)}
                                  title={L('站序下移', 'Move Down')}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[var(--block)] text-[var(--text-2)] disabled:opacity-35"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReassignTarget({ kind: 'stop', stop: s })
                                    setReassignOpen(true)
                                  }}
                                  className="inline-flex h-7 items-center rounded-md bg-[var(--block)] px-2 text-[11px] font-medium text-[var(--warning-text)]"
                                >
                                  {L('单站改派', 'Reassign Stop')}
                                </button>
                              </>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setActiveStopId(s.id)}
                              className="inline-flex h-7 items-center rounded-md bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)]"
                            >
                              {L('单站详情', 'Stop View')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* ==================== TAB 3: EXCEPTIONS & RETURN HANDOFFS ==================== */}
        {hasLoaded && tab === 'exceptions' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExcOnlyUncleared(true)}
                  className={`inline-flex h-8 items-center rounded-full px-3 text-xs font-medium ${
                    excOnlyUncleared
                      ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  {L(
                    `仅看未核清 (${unclearedExceptionCount})`,
                    `Uncleared Only (${unclearedExceptionCount})`,
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setExcOnlyUncleared(false)}
                  className={`inline-flex h-8 items-center rounded-full px-3 text-xs font-medium ${
                    !excOnlyUncleared
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  {L(`全部异常 (${exceptions.length})`, `All Exceptions (${exceptions.length})`)}
                </button>
              </div>
              {me?.canReview ? (
                <button
                  type="button"
                  onClick={() => void handleExportReturnsCsv()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white del-hover-primary"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('exportReturnsCsv')}</span>
                </button>
              ) : null}
            </div>

            {filteredExceptions.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                {L(
                  '当前无待核清异常或待返仓货品',
                  'No uncleared exceptions or pending return items',
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {filteredExceptions.map((item) => (
                  <div
                    key={item.lineId}
                    data-line-id={item.lineId}
                    className={`rounded-2xl bg-[var(--block)] p-4 space-y-3 transition-shadow ${
                      highlightedLineId === item.lineId
                        ? 'ring-2 ring-[var(--brand)]'
                        : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--text)]">
                            {item.orderNo} · {item.sku} {item.itemName}
                          </span>
                          <StatusPill tone={item.isCleared ? 'primary' : 'danger'}>
                            {item.isCleared
                              ? L('已核清', 'Cleared')
                              : L('未核清（阻断关单）', 'Uncleared (Blocks Close)')}
                          </StatusPill>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                          <span>{item.customerName}</span>
                          <span>
                            {item.routeNo} / {item.stopNo}
                          </span>
                          <span>
                            {L('司机', 'Driver')} {item.driverName}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {me?.canReview && item.pendingReturnQty > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setExcItem(item)
                              setExcDrawerMode('return')
                              setExcDrawerOpen(true)
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                          >
                            <Package className="h-3.5 w-3.5" />
                            <span>
                              {L('返仓销账', 'Return Scan')} ({item.pendingReturnQty})
                            </span>
                          </button>
                        ) : null}
                        {me?.canReview && item.pendingLossQty > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setExcItem(item)
                              setExcDrawerMode('loss')
                              setExcDrawerOpen(true)
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                          >
                            <Scale className="h-3.5 w-3.5" />
                            <span>
                              {L('少损裁决', 'Resolve Loss')} ({item.pendingLossQty})
                            </span>
                          </button>
                        ) : null}
                        {me?.canDispatch && item.redeliveryQty > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setExcItem(item)
                              setExcDrawerMode('redeliver')
                              setExcDrawerOpen(true)
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)]"
                          >
                            <Repeat className="h-3.5 w-3.5" />
                            <span>
                              {L('安排重投', 'Redeliver')} ({item.redeliveryQty})
                            </span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void handleExceptionToTask(item)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] del-hover-fill"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>{t('createTask')}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs tabular-nums">
                      <span>
                        {t('consvDispatched')} {item.dispatchedQty}
                        {item.unit}
                      </span>
                      <span className="text-[var(--primary-text)]">
                        {t('consvSigned')} {item.signedQty}
                      </span>
                      <span className="text-[var(--warning-text)]">
                        {L('拒收', 'Rejected')} {item.rejectedQty} ({t('consvReturned')}{' '}
                        {item.returnedQty} / {t('consvPendingReturn')}{' '}
                        {item.pendingReturnQty})
                      </span>
                      <span className="text-[var(--danger-text)]">
                        {L('少损', 'Loss')} {item.shortageQty + item.damagedQty} (
                        {t('consvSettledLoss')} {item.settledLossQty} /{' '}
                        {t('consvPendingLoss')} {item.pendingLossQty})
                      </span>
                    </div>
                    {item.exceptionReason ? (
                      <div className="text-xs text-[var(--text-2)]">
                        {L('现场异常原因：', 'Field Reason: ')}
                        {item.exceptionReason}
                      </div>
                    ) : null}
                    {item.lossResolutionNote ? (
                      <div className="text-xs text-[var(--primary-text)]">
                        {L('裁决结论', 'Ruling')} (
                        {translateResolution(item.lossResolution, locale)}):{' '}
                        {item.lossResolutionNote}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            {/* Completed Return Handoffs */}
            <div className="space-y-2 pt-2">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                {L(
                  '返仓扫码销账流水（可供退换货系统导入）',
                  'Return Handoff Ledger (Ready for Returns CSV Import)',
                )}
              </h3>
              {handoffs.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--text-3)]">
                  {L('暂无返仓销账记录', 'No return handoff records yet')}
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[var(--separator)] text-left text-[var(--text-3)]">
                            <th className="py-3 pl-4 pr-3 whitespace-nowrap">
                              {L('销账单号', 'Handoff No')}
                            </th>
                            <th className="py-3 px-3 whitespace-nowrap">
                              {L('订单 / SKU', 'Order / SKU')}
                            </th>
                            <th className="py-3 px-3 whitespace-nowrap">
                              {L('客户 / 站号', 'Customer / Stop')}
                            </th>
                            <th className="py-3 px-3 text-right whitespace-nowrap">
                              {L('数量', 'Qty')}
                            </th>
                            <th className="py-3 px-3 whitespace-nowrap">
                              {L('品相 / 扫码', 'Condition / Scan')}
                            </th>
                            <th className="py-3 pl-3 pr-4 whitespace-nowrap">
                              {L('复核人 / 时间', 'Clerk / Time')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--separator)]">
                          {handoffs.map((h) => (
                            <tr
                              key={h.id}
                              data-handoff-id={h.id}
                              className={`del-hover-block ${
                                highlightedHandoffId === h.id
                                  ? 'bg-[var(--primary-soft)]'
                                  : ''
                              }`}
                            >
                              <td className="py-3 pl-4 pr-3 font-mono whitespace-nowrap">
                                {h.handoffNo}
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-medium text-[var(--text)]">
                                  {h.orderNo} · {h.sku}
                                </div>
                                <div className="text-[11px] text-[var(--text-3)]">
                                  {h.itemName}
                                </div>
                              </td>
                              <td className="py-3 px-3">
                                <div>{h.customerName}</div>
                                <div className="font-mono text-[11px] text-[var(--text-3)]">
                                  {h.stopNo}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                                {h.qty}
                              </td>
                              <td className="py-3 px-3">
                                <StatusPill
                                  tone={h.condition === 'intact' ? 'primary' : 'warning'}
                                >
                                  {translateCondition(h.condition, locale)}
                                </StatusPill>
                                <div className="mt-0.5 font-mono text-[11px] text-[var(--text-3)]">
                                  {h.scanCode || '—'}
                                </div>
                              </td>
                              <td className="py-3 pl-3 pr-4 whitespace-nowrap text-[var(--text-2)]">
                                <div>{h.receivedByName}</div>
                                <div className="text-[11px] text-[var(--text-3)]">
                                  {h.createdAt.slice(0, 16).replace('T', ' ')}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  {/* Mobile Cards */}
                  <div className="space-y-2.5 md:hidden">
                    {handoffs.map((h) => (
                      <div
                        key={h.id}
                        data-handoff-id={h.id}
                        className={`rounded-2xl bg-[var(--block)] p-3.5 text-xs space-y-1.5 transition-shadow ${
                          highlightedHandoffId === h.id
                            ? 'ring-2 ring-[var(--brand)]'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold text-[var(--text)]">
                            {h.handoffNo}
                          </span>
                          <StatusPill tone="primary">
                            {L('数量', 'Qty')} {h.qty}
                          </StatusPill>
                        </div>
                        <div className="text-[var(--text)]">
                          {h.orderNo} · {h.sku} {h.itemName}
                        </div>
                        <div className="text-[var(--text-3)]">
                          {h.customerName} · {h.receivedByName} ·{' '}
                          {h.createdAt.slice(0, 16).replace('T', ' ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        ) : null}

        {/* ==================== TAB 4: POD ARCHIVE & CUSTOMER SHARE ==================== */}
        {hasLoaded && tab === 'pods' ? (
          <div className="space-y-4">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                <input
                  value={podKeyword}
                  onChange={(e) => setPodKeyword(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="del-input with-icon"
                />
              </div>
              <div className="text-xs text-[var(--text-3)]">
                {L(
                  `单站独立回单共 ${filteredPods.length} 份 · 打印严格隔离同线路其他停靠点`,
                  `${filteredPods.length} isolated single-stop POD(s) · Printing never exposes sibling stops`,
                )}
              </div>
            </div>

            {filteredPods.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                {t('noData')}
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-left text-[var(--text-3)]">
                          <th className="py-3 pl-4 pr-3 whitespace-nowrap">
                            {L('回单号 / 站号', 'POD / Stop No')}
                          </th>
                          <th className="py-3 px-3 whitespace-nowrap">
                            {L('收货客户', 'Customer')}
                          </th>
                          <th className="py-3 px-3 whitespace-nowrap">
                            {L('签收人 / 关系', 'Signer / Time')}
                          </th>
                          <th className="py-3 px-3 text-right whitespace-nowrap">
                            {L('实收 / 发运', 'Signed / Disp.')}
                          </th>
                          <th className="py-3 px-3 whitespace-nowrap">
                            {L('SHA-256 原件摘要', 'Original SHA-256')}
                          </th>
                          <th className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                            {L('操作', 'Actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {filteredPods.map((p) => (
                          <tr key={p.stopId} className="del-hover-block">
                            <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                              <div className="font-mono font-semibold text-[var(--text)]">
                                {p.podNo}
                              </div>
                              <div className="font-mono text-[11px] text-[var(--text-3)]">
                                {p.stopNo}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-medium text-[var(--text)]">
                                {p.customerName}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {p.consignments.map((c) => c.orderNo).join(', ')}
                              </div>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span>{p.signerName || '—'}</span>
                                {p.isProxySign ? (
                                  <StatusPill tone="warning">
                                    {L('代收', 'Proxy')}
                                  </StatusPill>
                                ) : null}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {p.completedAt
                                  ? p.completedAt.slice(0, 16).replace('T', ' ')
                                  : '—'}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                              <span className="font-semibold text-[var(--primary-text)]">
                                {p.conservation.signedQty}
                              </span>
                              <span className="text-[var(--text-3)]">
                                {' '}
                                / {p.conservation.dispatchedQty}
                              </span>
                            </td>
                            <td className="py-3 px-3 font-mono text-[11px] text-[var(--text-3)] whitespace-nowrap">
                              {p.podHash ? `${p.podHash.slice(0, 16)}…` : '—'}
                            </td>
                            <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDetailPod(p)
                                    setDetailPodOpen(true)
                                  }}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                                >
                                  {L('详情/更正', 'Detail / Amend')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => triggerPrintPod(p, 'a4')}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] del-hover-fill"
                                >
                                  A4
                                </button>
                                <button
                                  type="button"
                                  onClick={() => triggerPrintPod(p, 'thermal')}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] del-hover-fill"
                                >
                                  {L('热敏', '80mm')}
                                </button>
                                <button
                                  type="button"
                                  aria-label={t('shareCustomer')}
                                  onClick={() => {
                                    setShareStop({
                                      stopId: p.stopId,
                                      stopNo: p.stopNo,
                                      customerName: p.customerName,
                                    })
                                    setShareModalOpen(true)
                                  }}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] del-hover-fill"
                                >
                                  <QrCode className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {filteredPods.map((p) => (
                    <div
                      key={p.stopId}
                      className="rounded-2xl bg-[var(--block)] p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[var(--text)]">
                          {p.podNo}
                        </span>
                        <StatusPill tone={statusTone(p.status)}>
                          {p.conservation.signedQty}/{p.conservation.dispatchedQty}
                        </StatusPill>
                      </div>
                      <div className="text-sm font-semibold text-[var(--text)]">
                        {p.customerName}
                      </div>
                      <div className="text-xs text-[var(--text-3)]">
                        {L('签收人：', 'Signer: ')}
                        {p.signerName || '—'}
                        {p.isProxySign ? L('（代收）', ' (Proxy)') : ''} ·{' '}
                        {p.completedAt
                          ? p.completedAt.slice(0, 16).replace('T', ' ')
                          : '—'}
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailPod(p)
                            setDetailPodOpen(true)
                          }}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                        >
                          {L('查看回单', 'View POD')}
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerPrintPod(p, 'thermal')}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text)]"
                        >
                          {t('printThermal')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShareStop({
                              stopId: p.stopId,
                              stopNo: p.stopNo,
                              customerName: p.customerName,
                            })
                            setShareModalOpen(true)
                          }}
                          className="inline-flex h-8 items-center rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text)]"
                        >
                          {t('shareCustomer')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* ==================== TAB 5: ANALYTICS & AUDIT TRAIL ==================== */}
        {hasLoaded && tab === 'analytics' ? (
          <div className="space-y-4">
            {analytics ? (
              <>
                <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {L('按司机履约与首投统计', 'Performance by Driver')}
                    </h2>
                    <span className="text-xs text-[var(--text-3)]">
                      {L(
                        analytics.scopeNote,
                        'Scope: all created routes & stops; displays — when denominator is zero',
                      )}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-left text-[var(--text-3)]">
                          <th className="py-2 pr-3 whitespace-nowrap">
                            {L('承运司机', 'Driver')}
                          </th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">
                            {L('总站数', 'Stops')}
                          </th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">
                            {L('首投全清率', 'First-Pass Rate')}
                          </th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">
                            {L('未回单', 'Missing POD')}
                          </th>
                          <th className="py-2 px-3 text-right whitespace-nowrap">
                            {L('发运 / 签收', 'Disp. / Signed')}
                          </th>
                          <th className="py-2 pl-3 text-right whitespace-nowrap">
                            {L('拒收量', 'Rejected')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {analytics.byDriver.map((d) => (
                          <tr key={d.driverName}>
                            <td className="py-2.5 pr-3 font-medium text-[var(--text)]">
                              {d.driverName}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums">
                              {d.stops}
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-[var(--primary-text)]">
                              {d.stops > 0 ? `${d.firstPassRatePct}%` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-[var(--warning-text)]">
                              {d.missingPodCount}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums">
                              {d.dispatchedQty} / {d.signedQty}
                            </td>
                            <td className="py-2.5 pl-3 text-right tabular-nums text-[var(--danger-text)]">
                              {d.rejectedQty}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Reassignments & Audit Trail */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {L(
                        `改派留痕记录（${reassignments.length}）`,
                        `Reassignment History (${reassignments.length})`,
                      )}
                    </h3>
                    {reassignments.length === 0 ? (
                      <div className="py-4 text-center text-xs text-[var(--text-3)]">
                        {L('暂无改派记录', 'No reassignment records yet')}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {reassignments.map((r) => (
                          <div
                            key={r.id}
                            className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-[var(--text)]">
                                {r.oldDriverName || L('未分派', 'Unassigned')} →{' '}
                                {r.newDriverName}
                              </span>
                              <StatusPill tone="info">
                                v{r.oldDispatchVersion} → v{r.newDispatchVersion}
                              </StatusPill>
                            </div>
                            <div className="text-[var(--text-2)]">{r.reason}</div>
                            <div className="text-[11px] text-[var(--text-3)]">
                              {L('操作人：', 'By: ')}
                              {r.operatorName} ·{' '}
                              {r.createdAt.slice(0, 16).replace('T', ' ')}
                              {r.taskId > 0
                                ? ` · ${L('协同任务', 'Task')} #${r.taskId}`
                                : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      {L(
                        `近期审计事件（${auditLogs.length}）`,
                        `Recent Audit Events (${auditLogs.length})`,
                      )}
                    </h3>
                    <div className="max-h-72 space-y-2 overflow-y-auto overscroll-contain">
                      {auditLogs.slice(0, 20).map((log) => (
                        <div
                          key={log.id}
                          className="rounded-xl bg-[var(--block-2)] p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[var(--text)]">
                              {log.action} · {log.actorName}
                            </span>
                            <span className="text-[11px] text-[var(--text-3)]">
                              {log.createdAt.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[var(--text-2)]">
                            {log.reason}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                {L(
                  '仅调度员、文员复核或管理员可查看全局履约分析',
                  'Analytics is restricted to dispatchers, clerks, and administrators',
                )}
              </div>
            )}
          </div>
        ) : null}
      </main>

      {/* Persistent Pending Sync Bar whenever local offline queue is non-empty */}
      {pendingQueue.length > 0 ? (
        <footer className="del-no-print shrink-0 flex items-center justify-between gap-3 bg-[var(--warning-soft)] px-4 py-2 text-xs md:px-6">
          <div className="flex items-center gap-2 text-[var(--warning-text)]">
            <CloudOff className="h-4 w-4 shrink-0" />
            <span className="font-semibold tabular-nums">
              {t('syncPending')} {pendingQueue.length}
            </span>
            <span className="hidden sm:inline">
              {L(
                '存在弱网暂存签收单（已绑定幂等流水号）',
                'Offline POD submissions queued with idempotency keys',
              )}
            </span>
          </div>
          <button
            type="button"
            disabled={syncingQueue}
            onClick={() => void handleSyncQueue()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
          >
            {syncingQueue ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            <span>{t('syncNow')}</span>
          </button>
        </footer>
      ) : null}

      {/* Right Drawers */}
      <CreateRouteDrawer
        open={createRouteOpen}
        departments={departments}
        onClose={() => setCreateRouteOpen(false)}
        onSaved={loadAll}
      />
      <AddStopDrawer
        open={addStopOpen}
        route={addStopRoute}
        templates={templates}
        onClose={() => setAddStopOpen(false)}
        onSaved={loadAll}
      />
      <ReassignDrawer
        open={reassignOpen}
        target={reassignTarget}
        onClose={() => setReassignOpen(false)}
        onSaved={loadAll}
      />
      <CsvImportDrawer
        open={csvDrawerOpen}
        routes={routes}
        onClose={() => setCsvDrawerOpen(false)}
        onImported={loadAll}
      />
      <ExceptionActionDrawer
        open={excDrawerOpen}
        mode={excDrawerMode}
        item={excItem}
        routes={routes}
        onClose={() => setExcDrawerOpen(false)}
        onDone={loadAll}
      />
      <PodDetailDrawer
        open={detailPodOpen}
        pod={detailPod}
        canReview={Boolean(me?.canReview)}
        onClose={() => setDetailPodOpen(false)}
        onPrint={triggerPrintPod}
        onShare={(p) => {
          setShareStop({
            stopId: p.stopId,
            stopNo: p.stopNo,
            customerName: p.customerName,
          })
          setShareModalOpen(true)
        }}
        onAmended={async () => {
          await loadAll()
          if (detailPod) {
            const refreshed = await api
              .getStopPod(detailPod.stopId)
              .catch(() => null)
            if (refreshed) setDetailPod(refreshed.pod)
          }
        }}
      />

      {/* Centered Dual-Tab Customer Share Modal */}
      <SharePodModal
        open={shareModalOpen}
        stopId={shareStop?.stopId ?? null}
        stopNo={shareStop?.stopNo ?? ''}
        customerName={shareStop?.customerName ?? ''}
        onClose={() => setShareModalOpen(false)}
      />

      {/* Isolated Print Layer */}
      {printTarget?.kind === 'pod' ? (
        <SingleStopPodPrintSheet pod={printTarget.pod} mode={printTarget.mode} />
      ) : null}
      {printTarget?.kind === 'manifest' ? (
        <RouteManifestPrintSheet route={printTarget.route} />
      ) : null}
    </div>
  )
}

export default function App() {
  const publicToken = extractPublicShareToken(window.location.pathname)
  if (publicToken) {
    return <PublicPodPage shareToken={publicToken} />
  }
  return (
    <LocaleProvider>
      <HostProvider>
        <DeliveryWorkspace />
      </HostProvider>
    </LocaleProvider>
  )
}
