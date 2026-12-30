import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  KeyRound,
  Pause,
  Play,
  Plus,
  Settings2,
  Trash2,
  Zap,
} from 'lucide-react'
import { MockFormDrawer } from '@/components/MockFormDrawer'
import { Modal } from '@/components/ui/Modal'
import { api } from '@/lib/api'
import { confirmAction, notifyError, notifySuccess } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { MockCoverageReport, MockRoute } from '@/lib/types'
import { methodBadgeClass, statusCodeBadgeClass } from '@/lib/utils'

interface MocksTabProps {
  canPublish: boolean
  initialMockId?: string
  onDeepLinkHandled?: () => void
  onRefreshDashboard: () => void
}

export function MocksTab({
  canPublish,
  initialMockId,
  onDeepLinkHandled,
  onRefreshDashboard,
}: MocksTabProps) {
  const { locale, t } = useI18n()
  const [coverage, setCoverage] = useState<MockCoverageReport | null>(null)
  const [statusFilter, setStatusFilter] = useState('all')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingRoute, setEditingRoute] = useState<MockRoute | null>(null)

  // Quick Try Mock Modal
  const [tryRoute, setTryRoute] = useState<MockRoute | null>(null)
  const [tryPath, setTryPath] = useState('')
  const [tryScenario, setTryScenario] = useState('')
  const [tryMockKey, setTryMockKey] = useState('')
  const [tryResult, setTryResult] = useState<{
    status: number
    matchType: string
    scenario: string
    body: string
  } | null>(null)

  const loadData = async () => {
    try {
      const rep = await api.getMockCoverage()
      setCoverage(rep)
    } catch {}
  }

  useEffect(() => {
    void loadData()
  }, [])

  useEffect(() => {
    if (!initialMockId || !coverage) return
    const target = coverage.routes.find((r) => r.id === initialMockId)
    if (target) {
      setStatusFilter('all')
      setEditingRoute(target)
      setDrawerOpen(true)
    }
    onDeepLinkHandled?.()
  }, [initialMockId, coverage]) // eslint-disable-line react-hooks/exhaustive-deps

  const routes = (coverage?.routes ?? []).filter(
    (r) => statusFilter === 'all' || r.status === statusFilter,
  )

  const handleStatusChange = async (route: MockRoute, nextStatus: string) => {
    const ok = await confirmAction({
      title:
        nextStatus === 'paused'
          ? locale === 'zh'
            ? '暂停静态 Mock 路由'
            : 'Pause Static Mock'
          : nextStatus === 'expired'
            ? locale === 'zh'
              ? '标记 Mock 已过期'
              : 'Expire Static Mock'
            : locale === 'zh'
              ? '启用静态 Mock 路由'
              : 'Activate Static Mock',
      content:
        nextStatus === 'active'
          ? locale === 'zh'
            ? `启用 /mock/${route.namespace}${route.pathTemplate} 后，调用方将立即收到配置的静态样例响应。`
            : `Activating /mock/${route.namespace}${route.pathTemplate} immediately serves configured static scenarios.`
          : locale === 'zh'
            ? `切换为「${nextStatus}」后，/mock/${route.namespace}${route.pathTemplate} 将立即返回 410 Gone 拒绝服务。`
            : `Setting /mock/${route.namespace}${route.pathTemplate} to "${nextStatus}" immediately returns 410 Gone.`,
      confirmText: t('confirm'),
      cancelText: t('cancel'),
    })
    if (!ok) return
    try {
      await api.transitionMockStatus(route.id, nextStatus)
      await notifySuccess(locale === 'zh' ? 'Mock 状态已更新' : 'Mock status updated')
      void loadData()
      onRefreshDashboard()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleDelete = async (route: MockRoute) => {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除静态 Mock' : 'Delete Mock Route',
      content:
        locale === 'zh'
          ? `确认删除 /mock/${route.namespace}${route.pathTemplate} 及其全部场景配置吗？`
          : `Delete /mock/${route.namespace}${route.pathTemplate} and all scenarios?`,
      confirmText: t('delete'),
      cancelText: t('cancel'),
      type: 'error',
    })
    if (!ok) return
    try {
      await api.deleteMock(route.id)
      await notifySuccess(locale === 'zh' ? 'Mock 已删除' : 'Mock deleted')
      void loadData()
      onRefreshDashboard()
    } catch (err) {
      await notifyError(err instanceof Error ? err.message : String(err))
    }
  }

  const openTryModal = (r: MockRoute) => {
    setTryRoute(r)
    setTryPath(r.pathTemplate.replace(/\{[^}]+\}/g, 'ORD-DEMO-1001'))
    setTryScenario(r.scenarios?.[0]?.scenarioKey ?? '')
    setTryMockKey('')
    setTryResult(null)
  }

  const runTryMock = async () => {
    if (!tryRoute) return
    const url = `${api.baseUrl}/mock/${tryRoute.namespace}${tryPath.startsWith('/') ? tryPath : `/${tryPath}`}`
    const headers: Record<string, string> = {}
    if (tryScenario.trim()) headers['X-Mock-Scenario'] = tryScenario.trim()
    if (tryMockKey.trim()) headers['X-Mock-Key'] = tryMockKey.trim()
    try {
      const resp = await fetch(url, {
        method: tryRoute.method,
        headers,
      })
      const text = await resp.text()
      let pretty = text
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2)
      } catch {}
      setTryResult({
        status: resp.status,
        matchType: resp.headers.get('X-Mock-Match-Type') || '—',
        scenario: resp.headers.get('X-Mock-Scenario') || '—',
        body: pretty,
      })
      void loadData()
      onRefreshDashboard()
    } catch (err) {
      setTryResult({
        status: 0,
        matchType: 'error',
        scenario: '—',
        body: String(err),
      })
    }
  }

  const statusPill = (status: string) => {
    switch (status) {
      case 'active':
        return (
          <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
            {t('statusActive')}
          </span>
        )
      case 'paused':
        return (
          <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
            {t('statusPaused')}
          </span>
        )
      case 'expired':
        return (
          <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
            {t('statusExpired')}
          </span>
        )
      default:
        return (
          <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
            {t('statusDraft')}
          </span>
        )
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card-hover rounded-2xl bg-[var(--block)] p-4 transition-shadow">
          <div className="text-xs text-[var(--text-3)]">
            {locale === 'zh' ? '已启用静态 Mock' : 'Active Mocks'}
          </div>
          <div className="mt-1 text-2xl font-semibold text-[var(--text)] tabular-nums">
            {(coverage?.routes ?? []).filter((r) => r.status === 'active').length}
          </div>
        </div>
        <div className="card-hover rounded-2xl bg-[var(--block)] p-4 transition-shadow">
          <div className="text-xs text-[var(--text-3)]">
            {locale === 'zh' ? '接口 Mock 覆盖率' : 'Mock Coverage'}
          </div>
          <div className="mt-1 text-2xl font-semibold text-[var(--primary-text)] tabular-nums">
            {coverage ? `${Math.round(coverage.mockCoverageRatio * 100)}%` : '—'}
          </div>
        </div>
        <div className="card-hover rounded-2xl bg-[var(--block)] p-4 transition-shadow">
          <div className="text-xs text-[var(--text-3)]">
            {locale === 'zh' ? '累计静态命中' : 'Total Hits'}
          </div>
          <div className="mt-1 text-2xl font-semibold text-[var(--text)] tabular-nums">
            {(coverage?.routes ?? []).reduce((sum, r) => sum + r.totalHits, 0)}
          </div>
        </div>
        <div className="card-hover rounded-2xl bg-[var(--block)] p-4 transition-shadow">
          <div className="text-xs text-[var(--text-3)]">
            {locale === 'zh' ? '未覆盖 Mock 接口' : 'Uncovered Endpoints'}
          </div>
          <div className="mt-1 text-2xl font-semibold text-[var(--warning-text)] tabular-nums">
            {coverage?.uncoveredRequests.length ?? 0}
          </div>
        </div>
      </div>

      {/* Filter & CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          {(['all', 'active', 'paused', 'draft', 'expired'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
                statusFilter === st
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              {st === 'all'
                ? t('all')
                : st === 'active'
                  ? t('statusActive')
                  : st === 'paused'
                    ? t('statusPaused')
                    : st === 'expired'
                      ? t('statusExpired')
                      : t('statusDraft')}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingRoute(null)
            setDrawerOpen(true)
          }}
          className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
        >
          <Plus className="h-3.5 w-3.5" />
          {t('createMock')}
        </button>
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                  {locale === 'zh' ? 'Mock 路由' : 'Mock Endpoint'}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {locale === 'zh' ? '匹配优先级' : 'Priority'}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {locale === 'zh' ? '状态' : 'Status'}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {locale === 'zh' ? '场景 / 鉴权' : 'Scenarios / Auth'}
                </th>
                <th className="px-3 py-3 font-medium whitespace-nowrap">
                  {locale === 'zh' ? '今日命中 / 配额' : 'Today / Quota'}
                </th>
                <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                  {locale === 'zh' ? '操作' : 'Actions'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {routes.map((rt) => (
                <tr key={rt.id} className="al-hover-block transition-colors">
                  <td className="py-3 pl-4 pr-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex w-12 shrink-0 justify-center rounded px-1 py-0.5 font-mono text-[10px] font-semibold ${methodBadgeClass(rt.method)}`}
                      >
                        {rt.method}
                      </span>
                      <div className="min-w-0">
                        <div className="font-mono text-xs font-medium text-[var(--text)]">
                          /mock/{rt.namespace}
                          {rt.pathTemplate}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)]">{rt.name}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        rt.matchPriority === 'exact_static'
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                      }`}
                    >
                      {rt.matchPriority === 'exact_static' ? t('priorityExact') : t('priorityParam')}
                    </span>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">{statusPill(rt.status)}</td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span className="tabular-nums text-[var(--text-2)]">
                        {rt.scenarios.length} {locale === 'zh' ? '场景' : 'scenarios'}
                      </span>
                      {rt.hasAccessKey && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--violet-soft)] px-2 py-0.5 text-[10px] text-[var(--violet-text)]">
                          <KeyRound className="h-3 w-3" />
                          Key
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                    <span
                      className={
                        rt.quotaAlert
                          ? 'inline-flex items-center gap-1 font-medium text-[var(--warning-text)]'
                          : 'text-[var(--text-2)]'
                      }
                    >
                      {rt.quotaAlert && <AlertTriangle className="h-3.5 w-3.5" />}
                      {rt.todayHits} / {rt.quotaDaily}
                    </span>
                  </td>
                  <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openTryModal(rt)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                      >
                        <Zap className="h-3 w-3" />
                        {t('tryMock')}
                      </button>
                      {rt.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => void handleStatusChange(rt, 'paused')}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--warning-text)] hover:bg-[var(--warning-soft)]"
                          title={locale === 'zh' ? '暂停' : 'Pause'}
                        >
                          <Pause className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        canPublish && (
                          <button
                            type="button"
                            onClick={() => void handleStatusChange(rt, 'active')}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--primary-text)] hover:bg-[var(--primary-soft)]"
                            title={locale === 'zh' ? '启用' : 'Activate'}
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRoute(rt)
                          setDrawerOpen(true)
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hover:bg-[var(--fill)]"
                        title={locale === 'zh' ? '配置场景' : 'Configure'}
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(rt)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        title={t('delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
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
      <div className="space-y-3 md:hidden">
        {routes.map((rt) => (
          <div key={rt.id} className="space-y-2.5 rounded-2xl bg-[var(--block)] p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${methodBadgeClass(rt.method)}`}
                  >
                    {rt.method}
                  </span>
                  <span className="truncate font-mono text-xs font-semibold text-[var(--text)]">
                    /mock/{rt.namespace}
                    {rt.pathTemplate}
                  </span>
                </div>
                <div className="mt-1 text-xs text-[var(--text-3)]">{rt.name}</div>
              </div>
              {statusPill(rt.status)}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-2)]">
              <span>
                {rt.matchPriority === 'exact_static' ? t('priorityExact') : t('priorityParam')}
              </span>
              <span className="tabular-nums">
                {rt.todayHits}/{rt.quotaDaily} hits
              </span>
              <span>{rt.scenarios.length} scenarios</span>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-[var(--separator)] pt-2">
              <button
                type="button"
                onClick={() => openTryModal(rt)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
              >
                <Zap className="h-3.5 w-3.5" />
                {t('tryMock')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingRoute(rt)
                  setDrawerOpen(true)
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)]"
              >
                <Settings2 className="h-3.5 w-3.5" />
                {locale === 'zh' ? '场景' : 'Edit'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <MockFormDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        route={editingRoute}
        canPublish={canPublish}
        onSaved={() => {
          void loadData()
          onRefreshDashboard()
        }}
      />

      <Modal
        open={Boolean(tryRoute)}
        onOpenChange={(v) => {
          if (!v) setTryRoute(null)
        }}
        title={t('tryMock')}
        description={tryRoute ? `${tryRoute.method} /mock/${tryRoute.namespace}${tryRoute.pathTemplate}` : ''}
      >
        {tryRoute && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {locale === 'zh' ? '测试路径' : 'Test Path'}
                </label>
                <input
                  type="text"
                  value={tryPath}
                  onChange={(e) => setTryPath(e.target.value)}
                  className="al-input font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  X-Mock-Scenario
                </label>
                <input
                  type="text"
                  value={tryScenario}
                  onChange={(e) => setTryScenario(e.target.value)}
                  placeholder="default / not-found"
                  className="al-input font-mono"
                />
              </div>
            </div>
            {tryRoute.hasAccessKey && (
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">X-Mock-Key</label>
                <input
                  type="password"
                  value={tryMockKey}
                  onChange={(e) => setTryMockKey(e.target.value)}
                  className="al-input font-mono"
                />
              </div>
            )}
            <button
              type="button"
              onClick={runTryMock}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
            >
              <Play className="h-3.5 w-3.5" />
              {locale === 'zh' ? '发起静态 Mock 请求' : 'Invoke Static Mock'}
            </button>

            {tryResult && (
              <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono font-semibold tabular-nums ${statusCodeBadgeClass(tryResult.status)}`}
                  >
                    HTTP {tryResult.status}
                  </span>
                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                    match: {tryResult.matchType}
                  </span>
                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                    scenario: {tryResult.scenario}
                  </span>
                </div>
                <pre className="max-h-64 overflow-auto rounded-xl bg-[var(--block-2)] p-3 font-mono text-xs text-[var(--text)]">
                  {tryResult.body}
                </pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
