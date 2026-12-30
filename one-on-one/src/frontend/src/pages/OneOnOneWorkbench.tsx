import { useCallback, useEffect, useState } from 'react'
import {
  ArrowRight,
  Calendar,
  Check,
  CheckSquare,
  ChevronRight,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Filter,
  HeartPulse,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  CountPill,
  MoodBadge,
  PairRoleBadge,
  PairStatusBadge,
  UserAvatar,
  WorkloadBadge,
} from '@/components/Badges'
import { GlobalSearchDrawer } from '@/components/GlobalSearchDrawer'
import { PairFormDrawer } from '@/components/PairFormDrawer'
import {
  PairWorkspaceView,
  type WorkspaceTab,
} from '@/components/PairWorkspaceView'
import { TeamHealthView } from '@/components/TeamHealthView'
import { TemplateFormDrawer } from '@/components/TemplateFormDrawer'
import {
  deleteTemplateApi,
  fetchActionsApi,
  fetchMeApi,
  fetchPairsApi,
  fetchTeamHealthApi,
  fetchTemplatesApi,
  markActionTaskConvertedApi,
  updateActionApi,
} from '@/lib/api'
import {
  confirmAction,
  openHostAddTask,
  seedUserProfiles,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  ActionFilterCounts,
  ActionItemWithContext,
  AgendaTemplate,
  DashboardKpi,
  MeResponse,
  PairSummary,
  SearchHit,
  TeamHealthResponse,
} from '@/lib/types'

type ActiveTab = 'pairs' | 'health' | 'actions' | 'templates'

const EMPTY_KPI: DashboardKpi = {
  activePairCount: 0,
  asManagerCount: 0,
  asMemberCount: 0,
  openActionCount: 0,
  myOpenActionCount: 0,
  rolledActionCount: 0,
  upcomingSessionCount: 0,
  avgMoodScore: null,
  totalGrowthCount: 0,
}

function BrandLogoMark() {
  return (
    <span
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg select-none"
      style={{ backgroundColor: '#6D5BD0' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 128 128" className="size-7">
        <g transform="translate(64 64) scale(0.86) translate(-64 -64)">
          <path
            d="M26 36C26 30.477 30.477 26 36 26H74C79.523 26 84 30.477 84 36V60C84 65.523 79.523 70 74 70H50L35 81C33.343 82.215 31 81.032 31 78.977V70H36C30.477 70 26 65.523 26 60V36Z"
            fill="#FFFFFF"
          />
          <path
            d="M54 58C48.477 58 44 62.477 44 68V86C44 91.523 48.477 96 54 96H78L93 107C94.657 108.215 97 107.032 97 104.977V96H92C97.523 96 102 91.523 102 86V68C102 62.477 97.523 58 92 58H54Z"
            fill="#FFFFFF"
            fillOpacity="0.88"
          />
          <rect x="40" y="42" width="30" height="5.5" rx="2.75" fill="#6D5BD0" />
          <rect
            x="40"
            y="52.5"
            width="19"
            height="5.5"
            rx="2.75"
            fill="#6D5BD0"
          />
          <rect
            x="58"
            y="71.5"
            width="28"
            height="5.5"
            rx="2.75"
            fill="#6D5BD0"
          />
          <rect
            x="58"
            y="82"
            width="18"
            height="5.5"
            rx="2.75"
            fill="#6D5BD0"
          />
        </g>
      </svg>
    </span>
  )
}

export function OneOnOneWorkbench() {
  const { locale, t } = useLocale()
  const [tab, setTab] = useState<ActiveTab>('pairs')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [kpi, setKpi] = useState<DashboardKpi>(EMPTY_KPI)
  const [pairs, setPairs] = useState<Array<PairSummary>>([])
  const [teamHealth, setTeamHealth] = useState<TeamHealthResponse | null>(null)
  const [healthLoading, setHealthLoading] = useState(false)
  const [actions, setActions] = useState<Array<ActionItemWithContext>>([])
  const [actionCounts, setActionCounts] = useState<ActionFilterCounts | null>(
    null,
  )
  const [templates, setTemplates] = useState<Array<AgendaTemplate>>([])

  // Active Pair Workspace (embedded sub-view)
  const [activePairId, setActivePairId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    return new URLSearchParams(window.location.search).get('pair')
  })
  const [initialSessionId, setInitialSessionId] = useState<string | null>(
    () => {
      if (typeof window === 'undefined') return null
      return new URLSearchParams(window.location.search).get('session')
    },
  )
  const [initialWsTab, setInitialWsTab] = useState<WorkspaceTab | undefined>(
    undefined,
  )
  const [autoOpenNewSession, setAutoOpenNewSession] = useState(false)
  const [searchDrawerOpen, setSearchDrawerOpen] = useState(false)

  // Filters
  const [pairKeyword, setPairKeyword] = useState('')
  const [pairRole, setPairRole] = useState('all')
  const [pairStatus, setPairStatus] = useState('all')
  const [mobilePairFiltersOpen, setMobilePairFiltersOpen] = useState(false)

  const [actionKeyword, setActionKeyword] = useState('')
  const [actionScope, setActionScope] = useState('all')
  const [actionStatus, setActionStatus] = useState('open')

  // Drawers
  const [pairDrawerOpen, setPairDrawerOpen] = useState(false)
  const [editingPair, setEditingPair] = useState<PairSummary | null>(null)
  const [templateDrawerOpen, setTemplateDrawerOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<AgendaTemplate | null>(
    null,
  )

  const loadAll = useCallback(async () => {
    try {
      const [meRes, pairsRes, tplRes, healthRes] = await Promise.all([
        fetchMeApi(),
        fetchPairsApi({
          status: pairStatus,
          role: pairRole,
          keyword: pairKeyword,
        }),
        fetchTemplatesApi(),
        fetchTeamHealthApi().catch(() => null),
      ])
      setMe(meRes)
      if (meRes.user.userid > 0) {
        seedUserProfiles([meRes.user])
      }
      setPairs(pairsRes.pairs)
      setKpi(pairsRes.kpi)
      setTemplates(tplRes.templates)
      if (healthRes) setTeamHealth(healthRes)
      setHasLoaded(true)
    } catch (err) {
      setHasLoaded(true)
      await showToast('error', (err as Error).message)
    }
  }, [pairStatus, pairRole, pairKeyword])

  const loadHealth = useCallback(async () => {
    setHealthLoading(true)
    try {
      const res = await fetchTeamHealthApi()
      setTeamHealth(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setHealthLoading(false)
    }
  }, [])

  const loadActions = useCallback(async () => {
    try {
      const res = await fetchActionsApi({
        status: actionStatus,
        scope: actionScope,
        keyword: actionKeyword,
      })
      setActions(res.actions)
      if (res.counts) setActionCounts(res.counts)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [actionStatus, actionScope, actionKeyword])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  useEffect(() => {
    if (tab === 'actions') {
      void loadActions()
    } else if (tab === 'health') {
      void loadHealth()
    }
  }, [tab, loadActions, loadHealth])

  // Single-key `/` shortcut for Global Search Drawer (strictly avoids host modifier shortcuts)
  useEffect(() => {
    function isEditableTarget(el: EventTarget | null): boolean {
      if (!(el instanceof HTMLElement)) return false
      if (
        el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable
      ) {
        return true
      }
      return (
        el.closest('[contenteditable="true"], [contenteditable=""]') !== null
      )
    }

    function onKeyDown(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        e.key !== '/'
      ) {
        return
      }
      if (isEditableTarget(document.activeElement) || isEditableTarget(e.target)) {
        return
      }
      if (
        searchDrawerOpen ||
        pairDrawerOpen ||
        templateDrawerOpen ||
        document.querySelector(
          '[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), [role="listbox"][data-state="open"], [role="menu"][data-state="open"], [data-radix-popper-content-wrapper]',
        ) !== null
      ) {
        return
      }
      e.preventDefault()
      setSearchDrawerOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [searchDrawerOpen, pairDrawerOpen, templateDrawerOpen])

  function handleSelectSearchHit(hit: SearchHit) {
    setActivePairId(hit.pairId)
    setInitialSessionId(hit.sessionId || null)
    setInitialWsTab(hit.scope === 'growth' && !hit.sessionId ? 'growth' : 'sessions')
    setAutoOpenNewSession(false)
  }

  const activePairFilterCount =
    (pairRole !== 'all' ? 1 : 0) +
    (pairStatus !== 'all' ? 1 : 0) +
    (pairKeyword.trim() ? 1 : 0)

  const activeActionFilterCount =
    (actionScope !== 'all' ? 1 : 0) +
    (actionStatus !== 'open' ? 1 : 0) +
    (actionKeyword.trim() ? 1 : 0)

  async function handleToggleGlobalAction(item: ActionItemWithContext) {
    const next = item.status === 'done' ? 'open' : 'done'
    try {
      await updateActionApi(item.id, { status: next })
      await Promise.all([loadActions(), loadAll()])
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleGlobalConvertToTask(item: ActionItemWithContext) {
    const lines = [
      locale === 'zh'
        ? `来源：一对一谈话「${item.sessionTitle}」（${item.sessionDate}）`
        : `Source: 1-on-1 Session "${item.sessionTitle}" (${item.sessionDate})`,
      locale === 'zh'
        ? `谈话对象：${item.partnerName}`
        : `Partner: ${item.partnerName}`,
      locale === 'zh'
        ? `负责人：${item.ownerName}`
        : `Assignee: ${item.ownerName}`,
      ...(item.dueDate
        ? [
            locale === 'zh'
              ? `期望截止日期：${item.dueDate}`
              : `Target Due Date: ${item.dueDate}`,
          ]
        : []),
    ]
    const hostRes = await openHostAddTask({
      name: item.title,
      content: lines.join('\n'),
      owner: item.ownerId > 0 ? [item.ownerId] : [],
    })
    if (hostRes === 'unsupported') {
      const ok = await confirmAction({
        title: locale === 'zh' ? '标记为已转项目任务' : 'Mark Converted to Task',
        content:
          locale === 'zh'
            ? `当前环境未检测到工作台任务弹窗，是否将「${item.title}」标记为已转任务？`
            : `Workspace task dialog is unavailable in standalone mode. Mark "${item.title}" as converted?`,
      })
      if (!ok) return
    }
    try {
      await markActionTaskConvertedApi(item.id, item.title)
      await showToast(
        'success',
        locale === 'zh' ? '已关联为工作台项目任务' : 'Linked as workspace task',
      )
      await loadActions()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handleDeleteTemplate(tpl: AgendaTemplate) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除议程模板' : 'Delete Template',
      content:
        locale === 'zh'
          ? `确定删除自定义模板「${tpl.name}」吗？`
          : `Delete personal template "${tpl.name}"?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteTemplateApi(tpl.id)
      await showToast(
        'success',
        locale === 'zh' ? '模板已删除' : 'Template deleted',
      )
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const hasDirectTeam =
    kpi.asManagerCount > 0 ||
    (teamHealth !== null && teamHealth.summary.directReportCount > 0)

  const tabs: Array<{
    key: ActiveTab
    label: string
    mobileLabel?: string
    badge?: number
    tone?: 'neutral' | 'warning' | 'danger'
  }> = [
    {
      key: 'pairs',
      label: t('tab.pairs'),
      badge: kpi.activePairCount,
      tone: 'neutral',
    },
    ...(hasDirectTeam
      ? [
          {
            key: 'health' as const,
            label: t('tab.health'),
            mobileLabel: t('tab.healthShort'),
            badge: teamHealth?.summary.atRiskCount ?? 0,
            tone: 'danger' as const,
          },
        ]
      : []),
    {
      key: 'actions',
      label: t('tab.actions'),
      badge: kpi.openActionCount,
      tone: 'warning',
    },
    { key: 'templates', label: t('tab.templates') },
  ]

  const todayIso = new Date().toISOString().slice(0, 10)

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Top App Header — aligned with host capsule center, transparent no bottom border */}
      <header className="ooo-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <BrandLogoMark />
          <span className="truncate text-[15px] font-semibold leading-none tracking-tight text-[var(--text)]">
            {t('app.title')}
          </span>

          {/* Desktop segmented tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden h-[var(--capsule-height,30px)] items-center md:inline-flex"
          >
            <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5">
              {tabs.map((item) => {
                const active = !activePairId && tab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActivePairId(null)
                      setInitialSessionId(null)
                      setTab(item.key)
                    }}
                    className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                      active
                        ? 'bg-[var(--segment)] text-[var(--text)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                    style={
                      active
                        ? { boxShadow: 'var(--segment-shadow)' }
                        : undefined
                    }
                  >
                    <span className="leading-none">{item.label}</span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <CountPill
                        count={item.badge}
                        tone={item.tone ?? 'neutral'}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </nav>
        </div>

        {/* Right Actions: Global Search + Primary CTA — height aligned to --capsule-height */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setSearchDrawerOpen(true)}
            aria-label={t('cta.globalSearch')}
            title={`${t('cta.globalSearch')} (/)`}
            className="inline-flex h-[var(--capsule-height,30px)] items-center justify-center gap-1.5 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)] whitespace-nowrap select-none"
          >
            <Search className="size-3.5 shrink-0" />
            <span className="hidden lg:inline">{t('cta.globalSearch')}</span>
          </button>
          {tab === 'templates' && !activePairId ? (
            <button
              type="button"
              onClick={() => {
                setEditingTemplate(null)
                setTemplateDrawerOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ooo-hover-primary whitespace-nowrap select-none"
            >
              <Plus className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('cta.newTemplate')}</span>
              <span className="sm:hidden">{t('cta.newPairShort')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingPair(null)
                setPairDrawerOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-full bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors ooo-hover-primary whitespace-nowrap select-none"
            >
              <Plus className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('cta.newPair')}</span>
              <span className="sm:hidden">{t('cta.newPairShort')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile independent level-1 tab bar (UI_GUIDELINES.md §2.2) */}
      {!activePairId && (
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          <div
            className={`grid rounded-[12px] bg-[var(--fill)] p-0.5 ${
              tabs.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
            }`}
          >
            {tabs.map((item) => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex h-[28px] items-center justify-center gap-1 rounded-[10px] px-1.5 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)]'
                  }`}
                  style={
                    active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                  }
                >
                  <span className="truncate leading-none">
                    {item.mobileLabel ?? item.label}
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <CountPill
                      count={item.badge}
                      tone={item.tone ?? 'neutral'}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Main Scroll Area: Desktop px-6 pt-4 (exact 16px from header bottom), Mobile px-4 pt-0 */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {activePairId ? (
          <PairWorkspaceView
            pairId={activePairId}
            initialSessionId={initialSessionId}
            initialWsTab={initialWsTab}
            autoOpenNewSession={autoOpenNewSession}
            onAutoOpenConsumed={() => setAutoOpenNewSession(false)}
            currentUserId={me?.user.userid ?? 0}
            templates={templates}
            onBack={() => {
              setActivePairId(null)
              setInitialSessionId(null)
              setInitialWsTab(undefined)
              setAutoOpenNewSession(false)
              void loadAll()
            }}
            onEditPair={(p) => {
              setEditingPair(p)
              setPairDrawerOpen(true)
            }}
            onPairChanged={() => {
              void loadAll()
            }}
          />
        ) : !hasLoaded ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-[88px] animate-pulse rounded-2xl bg-[var(--block)]"
                />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : tab === 'pairs' ? (
          <div className="space-y-4">
            {/* 4 KPI Cards (borderless surface layering, card-hover green ring) */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="ooo-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpi.activePairs')}</span>
                  <Users className="size-4 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold leading-none tabular-nums text-[var(--text)]">
                  {kpi.activePairCount}
                </div>
                <div className="mt-2 flex items-center gap-2 text-[11px] tabular-nums text-[var(--text-3)]">
                  <span>
                    {t('kpi.asManager')} {kpi.asManagerCount}
                  </span>
                  <span>
                    {t('kpi.asMember')} {kpi.asMemberCount}
                  </span>
                </div>
              </div>

              <div
                onClick={() => {
                  setActionStatus('open')
                  setActionScope('all')
                  setTab('actions')
                }}
                className="ooo-card-hover flex cursor-pointer flex-col justify-between rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpi.openActions')}</span>
                  <CheckSquare className="size-4 text-[var(--info-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold leading-none tabular-nums text-[var(--text)]">
                  {kpi.openActionCount}
                </div>
                <div className="mt-2 text-[11px] tabular-nums text-[var(--text-3)]">
                  {t('kpi.assignedToMe')} {kpi.myOpenActionCount}
                </div>
              </div>

              <div
                onClick={() => {
                  setActionStatus('open')
                  setActionScope('rolled')
                  setTab('actions')
                }}
                className="ooo-card-hover flex cursor-pointer flex-col justify-between rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpi.rolledActions')}</span>
                  <RefreshCw className="size-4 text-[var(--warning-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                  {kpi.rolledActionCount}
                </div>
                <div className="mt-2 text-[11px] text-[var(--text-3)]">
                  {t('kpi.needFollowup')}
                </div>
              </div>

              <div className="ooo-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4">
                <div className="flex items-center justify-between text-xs text-[var(--text-2)]">
                  <span>{t('kpi.avgMood')}</span>
                  <HeartPulse className="size-4 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 text-2xl font-semibold leading-none tabular-nums text-[var(--text)]">
                  {kpi.avgMoodScore !== null ? `${kpi.avgMoodScore} / 5` : '—'}
                </div>
                <div className="mt-2 text-[11px] tabular-nums text-[var(--text-3)]">
                  {kpi.totalGrowthCount} {t('kpi.growthRecords')}
                </div>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-2 md:flex-1 md:max-w-sm">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={pairKeyword}
                    onChange={(e) => setPairKeyword(e.target.value)}
                    placeholder={t('pairs.searchPlaceholder')}
                    className="ooo-input with-icon bg-[var(--block)]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setMobilePairFiltersOpen((v) => !v)}
                  className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium md:hidden ${
                    activePairFilterCount > 0
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  <Filter className="size-3.5" />
                  <span>{t('common.filter')}</span>
                  <CountPill count={activePairFilterCount} tone="primary" />
                </button>
              </div>

              <div
                className={`${
                  mobilePairFiltersOpen ? 'flex' : 'hidden'
                } flex-wrap items-center gap-2 md:flex`}
              >
                <AppSelect
                  variant="pill"
                  value={pairRole}
                  onValueChange={setPairRole}
                  options={[
                    { value: 'all', label: `${t('pairs.filterRole')}: ${t('common.all')}` },
                    { value: 'manager', label: t('role.manager') },
                    { value: 'member', label: t('role.member') },
                  ]}
                />
                <AppSelect
                  variant="pill"
                  value={pairStatus}
                  onValueChange={setPairStatus}
                  options={[
                    { value: 'all', label: `${t('pairs.filterStatus')}: ${t('common.all')}` },
                    { value: 'active', label: t('pair.status.active') },
                    { value: 'paused', label: t('pair.status.paused') },
                    { value: 'archived', label: t('pair.status.archived') },
                  ]}
                />
                {activePairFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPairKeyword('')
                      setPairRole('all')
                      setPairStatus('all')
                      setMobilePairFiltersOpen(false)
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
                  >
                    <RotateCcw className="size-3" />
                    <span>{t('common.reset')}</span>
                  </button>
                )}
                <span className="ml-auto hidden items-center gap-1.5 rounded-full bg-[var(--private-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--private-text)] lg:inline-flex">
                  <ShieldCheck className="size-3.5 shrink-0" />
                  <span>{t('common.privacyBadge')}</span>
                </span>
              </div>
            </div>

            {/* Pairs List: Desktop Table / Mobile Cards */}
            {pairs.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-16 text-center">
                <div className="flex size-12 items-center justify-center rounded-2xl bg-[var(--private-soft)] text-[var(--private-text)]">
                  <Lock className="size-5" />
                </div>
                <h3 className="mt-3 text-sm font-semibold text-[var(--text)]">
                  {t('pairs.emptyTitle')}
                </h3>
                <p className="mt-1 max-w-sm text-xs text-[var(--text-3)]">
                  {t('pairs.emptyDesc')}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPair(null)
                    setPairDrawerOpen(true)
                  }}
                  className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors ooo-hover-primary"
                >
                  <Plus className="size-3.5" />
                  <span>{t('cta.newPair')}</span>
                </button>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                        <th className="py-3 pl-5 pr-3 font-medium whitespace-nowrap">
                          {t('pairs.col.partner')}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {t('pairs.col.role')}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {t('pairs.col.cadence')}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {t('pairs.col.actions')}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {t('pairs.col.pulse')}
                        </th>
                        <th className="px-3 py-3 font-medium whitespace-nowrap">
                          {t('pairs.col.status')}
                        </th>
                        <th className="py-3 pl-3 pr-5 text-right font-medium whitespace-nowrap">
                          {locale === 'zh' ? '进入' : 'Open'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {pairs.map((p) => (
                        <tr
                          key={p.id}
                          onClick={() => {
                            setActivePairId(p.id)
                            setInitialSessionId(p.latestSessionId || null)
                          }}
                          className="group cursor-pointer transition-colors ooo-hover-block"
                        >
                          <td className="py-3.5 pl-5 pr-3">
                            <div className="flex items-center gap-2.5">
                              <UserAvatar
                                userid={p.partnerId}
                                name={p.partnerName}
                                size={32}
                              />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-semibold text-[var(--text)]">
                                  {p.partnerName}
                                </div>
                                {p.notes && (
                                  <div className="mt-0.5 max-w-[260px] truncate text-[11px] text-[var(--text-3)]">
                                    {p.notes}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3.5 whitespace-nowrap">
                            <PairRoleBadge role={p.myRole} />
                          </td>
                          <td className="px-3 py-3.5 whitespace-nowrap">
                            <div className="font-medium text-[var(--text)]">
                              {t(`cadence.${p.cadence}`)} ·{' '}
                              {t(`weekday.${p.preferredWeekday}`)}{' '}
                              {p.preferredTime}
                            </div>
                            <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-3)]">
                              {p.nextSessionDate
                                ? `${t('pairs.nextSession')} ${p.nextSessionDate}`
                                : `${p.sessionCount} ${t('pairs.sessionsCount')}`}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 tabular-nums">
                              <span className="font-medium text-[var(--text)]">
                                {p.openActionCount}{' '}
                                {locale === 'zh' ? '待办' : 'open'}
                              </span>
                              {p.rolledActionCount > 0 && (
                                <span className="inline-flex h-[20px] items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium leading-none text-[var(--warning-text)]">
                                  <RefreshCw className="size-3" />
                                  <span>{p.rolledActionCount}</span>
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <MoodBadge
                                score={p.latestMoodScore}
                                showLabel={false}
                              />
                              <WorkloadBadge level={p.latestWorkloadLevel} />
                            </div>
                          </td>
                          <td className="px-3 py-3.5 whitespace-nowrap">
                            <PairStatusBadge status={p.status} />
                          </td>
                          <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                            <span className="inline-flex size-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors group-hover:text-[var(--primary-text)]">
                              <ChevronRight className="size-4" />
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="space-y-2.5 md:hidden">
                  {pairs.map((p) => (
                    <article
                      key={p.id}
                      onClick={() => {
                        setActivePairId(p.id)
                        setInitialSessionId(p.latestSessionId || null)
                      }}
                      className="rounded-2xl bg-[var(--block)] p-4 active:opacity-90"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <UserAvatar
                            userid={p.partnerId}
                            name={p.partnerName}
                            size={34}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-[var(--text)]">
                              {p.partnerName}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <PairRoleBadge role={p.myRole} compact />
                              <PairStatusBadge status={p.status} />
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="mt-1 size-4 shrink-0 text-[var(--text-3)]" />
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--text-2)]">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="size-3.5 text-[var(--text-3)]" />
                          <span>
                            {t(`cadence.${p.cadence}`)} ·{' '}
                            {t(`weekday.${p.preferredWeekday}`)}{' '}
                            {p.preferredTime}
                          </span>
                        </span>
                        <span className="tabular-nums text-[var(--text-3)]">
                          {p.sessionCount} {t('pairs.sessionsCount')}
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        <MoodBadge
                          score={p.latestMoodScore}
                          showLabel={false}
                        />
                        <WorkloadBadge level={p.latestWorkloadLevel} />
                        {p.rolledActionCount > 0 && (
                          <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium leading-none text-[var(--warning-text)] tabular-nums">
                            <RefreshCw className="size-3" />
                            <span>
                              {p.rolledActionCount}{' '}
                              {locale === 'zh' ? '滚入项' : 'rolled'}
                            </span>
                          </span>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>
        ) : tab === 'health' ? (
          <TeamHealthView
            health={teamHealth}
            loading={healthLoading}
            onOpenPair={(pid, sid) => {
              setActivePairId(pid)
              setInitialSessionId(sid || null)
              setInitialWsTab('sessions')
              setAutoOpenNewSession(false)
            }}
            onStartSession={(pid) => {
              setActivePairId(pid)
              setInitialSessionId(null)
              setInitialWsTab('sessions')
              setAutoOpenNewSession(true)
            }}
          />
        ) : tab === 'actions' ? (
          <div className="space-y-4">
            {/* Global Action Items Quick Scope Filter Pills + Search */}
            <div className="space-y-2.5">
              <div className="ooo-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {(
                  [
                    ['all', t('action.scope.all'), actionCounts?.all],
                    ['mine', t('action.scope.mine'), actionCounts?.mine],
                    ['partner', t('action.scope.partner'), actionCounts?.partner],
                    ['rolled', t('action.scope.rolled'), actionCounts?.rolled],
                    ['overdue', t('action.scope.overdue'), actionCounts?.overdue],
                  ] as const
                ).map(([key, label, cnt]) => {
                  const active = actionScope === key
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActionScope(key)}
                      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors whitespace-nowrap select-none ${
                        active
                          ? key === 'overdue'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : key === 'rolled'
                              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                              : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--block)] text-[var(--text-2)] ooo-hover-block hover:text-[var(--text)]'
                      }`}
                    >
                      <span>{label}</span>
                      {cnt !== undefined && cnt > 0 && (
                        <CountPill
                          count={cnt}
                          tone={
                            key === 'overdue'
                              ? 'danger'
                              : key === 'rolled'
                                ? 'warning'
                                : 'neutral'
                          }
                        />
                      )}
                    </button>
                  )
                })}
              </div>

              <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
                <div className="relative min-w-0 flex-1 md:max-w-sm">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={actionKeyword}
                    onChange={(e) => setActionKeyword(e.target.value)}
                    placeholder={t('action.searchPlaceholder')}
                    className="ooo-input with-icon bg-[var(--block)]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AppSelect
                    variant="pill"
                    value={actionStatus}
                    onValueChange={setActionStatus}
                    options={[
                      { value: 'open', label: t('action.status.open') },
                      { value: 'done', label: t('action.status.done') },
                      { value: 'all', label: t('common.all') },
                    ]}
                  />
                  {activeActionFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionKeyword('')
                        setActionScope('all')
                        setActionStatus('open')
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors ooo-hover-fill"
                    >
                      <RotateCcw className="size-3" />
                      <span>{t('common.reset')}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {actions.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] px-6 py-14 text-center text-xs text-[var(--text-3)]">
                {t('action.empty')}
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl bg-[var(--block)] divide-y divide-[var(--separator)]">
                {actions.map((item) => {
                  const isDone = item.status === 'done'
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-2.5 px-4 py-3.5 transition-colors ooo-hover-block md:flex-row md:items-center md:justify-between md:px-5"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div className="flex h-5 shrink-0 items-center">
                          <button
                            type="button"
                            onClick={() => void handleToggleGlobalAction(item)}
                            className={`inline-flex size-4 items-center justify-center rounded-[5px] border transition-colors ${
                              isDone
                                ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                : 'border-[var(--fill-strong)] bg-transparent hover:border-[var(--brand)]'
                            }`}
                          >
                            {isDone && <Check className="size-3 stroke-[2.8]" />}
                          </button>
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-sm font-medium leading-5 ${
                              isDone
                                ? 'text-[var(--text-3)] line-through'
                                : 'text-[var(--text)]'
                            }`}
                          >
                            {item.title}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                            <span className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
                              <UserAvatar
                                userid={item.ownerId}
                                name={item.ownerName}
                                size={18}
                              />
                              <span>{item.ownerName}</span>
                            </span>
                            <span>
                              {item.partnerName} · {item.sessionDate}
                            </span>
                            {item.dueDate && (
                              <span
                                className={`inline-flex items-center gap-1 tabular-nums ${
                                  !isDone && item.dueDate < todayIso
                                    ? 'font-medium text-[var(--danger-text)]'
                                    : ''
                                }`}
                              >
                                <Calendar className="size-3" />
                                <span>{item.dueDate}</span>
                              </span>
                            )}
                            {!isDone && item.dueDate && item.dueDate < todayIso && (
                              <span className="inline-flex h-[20px] items-center rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-medium leading-none text-[var(--danger-text)]">
                                {t('action.overdueBadge')}
                              </span>
                            )}
                            {item.rolloverCount > 0 && (
                              <span className="inline-flex h-[20px] items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium leading-none text-[var(--warning-text)] tabular-nums">
                                <RefreshCw className="size-3" />
                                <span>
                                  {t('action.rolledFrom')} {item.rolledFromDate}
                                  {item.rolloverCount > 1
                                    ? ` ×${item.rolloverCount}`
                                    : ''}
                                </span>
                              </span>
                            )}
                            {item.taskConverted && (
                              <span className="inline-flex h-[20px] items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 text-[11px] font-medium leading-none text-[var(--primary-text)]">
                                <ClipboardCheck className="size-3" />
                                <span>{t('action.convertedTask')}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 pl-7 md:pl-0">
                        {!item.taskConverted && (
                          <button
                            type="button"
                            onClick={() => void handleGlobalConvertToTask(item)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)] whitespace-nowrap"
                          >
                            <ExternalLink className="size-3" />
                            <span>{t('action.convertTask')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setActivePairId(item.pairId)
                            setInitialSessionId(item.sessionId)
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-[11px] font-medium text-[var(--text-2)] transition-colors ooo-hover-fill hover:text-[var(--text)] whitespace-nowrap"
                        >
                          <span>{t('action.goSession')}</span>
                          <ArrowRight className="size-3" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          /* ==================== TAB 3: AGENDA TEMPLATES ==================== */
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {templates.map((tpl) => {
              const displayName =
                locale === 'en' && tpl.nameEn ? tpl.nameEn : tpl.name
              const displayDesc =
                locale === 'en' && tpl.descriptionEn
                  ? tpl.descriptionEn
                  : tpl.description
              return (
                <article
                  key={tpl.id}
                  className="ooo-card-hover flex flex-col justify-between rounded-2xl bg-[var(--block)] p-4 md:p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                          <FileText className="size-4" />
                        </span>
                        <div>
                          <h3 className="text-sm font-semibold text-[var(--text)]">
                            {displayName}
                          </h3>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-3)]">
                            <span
                              className={`inline-flex h-[18px] items-center rounded-full px-1.5 font-medium leading-none ${
                                tpl.isBuiltin
                                  ? 'bg-[var(--fill)] text-[var(--text-2)]'
                                  : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                              }`}
                            >
                              {tpl.isBuiltin
                                ? t('tpl.builtin')
                                : t('tpl.custom')}
                            </span>
                            <span className="tabular-nums">
                              {tpl.items.length} {t('tpl.itemsCount')}
                            </span>
                          </div>
                        </div>
                      </div>

                      {!tpl.isBuiltin && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTemplate(tpl)
                              setTemplateDrawerOpen(true)
                            }}
                            aria-label={t('common.edit')}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors ooo-hover-fill hover:text-[var(--text)]"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteTemplate(tpl)}
                            aria-label={t('common.delete')}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {displayDesc && (
                      <p className="mt-2.5 text-xs leading-relaxed text-[var(--text-2)]">
                        {displayDesc}
                      </p>
                    )}

                    <ul className="mt-3 space-y-1.5 rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
                      {tpl.items.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--brand)]" />
                          <span className="leading-relaxed">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </main>

      {/* Drawers */}
      <PairFormDrawer
        open={pairDrawerOpen}
        editing={editingPair}
        templates={templates}
        onClose={() => {
          setPairDrawerOpen(false)
          setEditingPair(null)
        }}
        onSaved={(savedPair) => {
          void loadAll()
          if (!editingPair) {
            setActivePairId(savedPair.id)
          }
        }}
      />

      <TemplateFormDrawer
        open={templateDrawerOpen}
        editing={editingTemplate}
        onClose={() => {
          setTemplateDrawerOpen(false)
          setEditingTemplate(null)
        }}
        onSaved={() => {
          void loadAll()
        }}
      />

      <GlobalSearchDrawer
        open={searchDrawerOpen}
        onClose={() => setSearchDrawerOpen(false)}
        onSelectHit={handleSelectSearchHit}
      />
    </div>
  )
}
