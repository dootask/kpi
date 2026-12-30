import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Download,
  FileSpreadsheet,
  GitBranch,
  GitCompare,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react'
import { api, ApiError } from '@/lib/api'
import { hostConfirm, hostToast, initHostBridge } from '@/lib/dootask'
import { I18nProvider, useI18n } from '@/lib/i18n'
import type {
  AuditEventItem,
  CampaignItem,
  DashboardData,
  Lang,
  MainTab,
  MeResponse,
  PrincipalItem,
  ReviewItem,
  ReviewSystem,
  RevocationTask,
  SnapshotDetail,
  SnapshotSummary,
  TemplateItem,
  WorkspaceSettings,
} from '@/lib/types'
import { AppSelect } from '@/components/AppSelect'
import {
  CountBadge,
  decisionI18nKey,
  empStatusI18nKey,
  PrimaryButton,
  principalTypeI18nKey,
  riskI18nKey,
  routingI18nKey,
  SecondaryButton,
  statusI18nKey,
  StatusPill,
  statusTone,
} from '@/components/CommonUI'
import type { CampaignDrawerMode } from '@/components/CampaignFormDrawer'
import type { RevocationDrawerMode } from '@/components/RevocationActionDrawer'
import type { SnapshotDrawerMode } from '@/components/SnapshotImportDrawer'

const CampaignFormDrawer = React.lazy(
  () => import('@/components/CampaignFormDrawer'),
)
const ReviewDecisionDrawer = React.lazy(
  () => import('@/components/ReviewDecisionDrawer'),
)
const RevocationActionDrawer = React.lazy(
  () => import('@/components/RevocationActionDrawer'),
)
const SnapshotImportDrawer = React.lazy(
  () => import('@/components/SnapshotImportDrawer'),
)

function AppLogoMark() {
  return (
    <span
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]"
      style={{ backgroundColor: '#0F766E' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4 text-white" fill="none">
        <path
          d="M12 3L5 6V11.5C5 15.8 7.9 19.5 12 20.8C16.1 19.5 19 15.8 19 11.5V6L12 3Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9 12L11 14L15 9.5"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  )
}

function ProgressBar({
  pct,
  tone = 'brand',
}: {
  pct: number
  tone?: 'brand' | 'info' | 'warning'
}) {
  const clamped = Math.max(0, Math.min(100, pct))
  const barColor =
    tone === 'warning'
      ? 'bg-[var(--warning)]'
      : tone === 'info'
        ? 'bg-[var(--info)]'
        : 'bg-[var(--brand)]'
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${barColor}`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}

function WorkspaceInner({
  theme,
}: {
  theme: 'light' | 'dark'
}) {
  const { t, lang } = useI18n()
  const [tab, setTab] = useState<MainTab>(() => {
    const sp = new URLSearchParams(window.location.search)
    const qt = sp.get('tab') as MainTab | null
    if (
      qt &&
      ['campaigns', 'reviews', 'revocations', 'accounts', 'reports'].includes(qt)
    ) {
      return qt
    }
    return 'campaigns'
  })

  const [hasLoaded, setHasLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [me, setMe] = useState<MeResponse | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [systems, setSystems] = useState<ReviewSystem[]>([])
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([])
  const [principals, setPrincipals] = useState<PrincipalItem[]>([])
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([])
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([])
  const [revocations, setRevocations] = useState<RevocationTask[]>([])
  const [auditEvents, setAuditEvents] = useState<AuditEventItem[]>([])
  const [templates, setTemplates] = useState<TemplateItem[]>([])
  const [settings, setSettings] = useState<WorkspaceSettings | null>(null)

  // Filters
  const [keyword, setKeyword] = useState('')
  const [campaignFilter, setCampaignFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [reviewGroupBy, setReviewGroupBy] = useState<'employee' | 'system'>(
    'employee',
  )
  const [conflictsOnly, setConflictsOnly] = useState(false)
  const [anomaliesOnly, setAnomaliesOnly] = useState(false)
  const [selectedReviewIds, setSelectedReviewIds] = useState<string[]>([])
  const [batchReason, setBatchReason] = useState('')
  const [settingsOrgName, setSettingsOrgName] = useState('远航贸易')
  const [settingsWindowDays, setSettingsWindowDays] = useState('45')

  // Independent lazy drawer states
  const [campDrawerOpen, setCampDrawerOpen] = useState(false)
  const [campDrawerMode, setCampDrawerMode] =
    useState<CampaignDrawerMode>('create')
  const [campDrawerTarget, setCampDrawerTarget] = useState<CampaignItem | null>(
    null,
  )

  const [reviewDrawerOpen, setReviewDrawerOpen] = useState(false)
  const [reviewDrawerTarget, setReviewDrawerTarget] =
    useState<ReviewItem | null>(null)

  const [revDrawerOpen, setRevDrawerOpen] = useState(false)
  const [revDrawerMode, setRevDrawerMode] =
    useState<RevocationDrawerMode>('report')
  const [revDrawerTarget, setRevDrawerTarget] = useState<RevocationTask | null>(
    null,
  )

  const [snapDrawerOpen, setSnapDrawerOpen] = useState(false)
  const [snapDrawerMode, setSnapDrawerMode] =
    useState<SnapshotDrawerMode>('import')
  const [snapDetailTarget, setSnapDetailTarget] =
    useState<SnapshotDetail | null>(null)
  const [driftCampaignTarget, setDriftCampaignTarget] =
    useState<CampaignItem | null>(null)

  const searchRef = useRef<HTMLInputElement>(null)

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setErrorMsg('')
    try {
      const [meRes, dashRes, sysRes, snapRes, prRes, campRes, riRes, revRes] =
        await Promise.all([
          api.getMe(),
          api.getDashboard(),
          api.listSystems(),
          api.listSnapshots(),
          api.listPrincipals(),
          api.listCampaigns(),
          api.listReviewItems(),
          api.listRevocations(),
        ])
      setMe(meRes)
      setDashboard(dashRes)
      setSystems(sysRes.items)
      setSnapshots(snapRes.items)
      setPrincipals(prRes.items)
      setCampaigns(campRes.items)
      setReviewItems(riRes.items)
      setRevocations(revRes.items)

      // Reports / settings optional load based on role
      const [audRes, tplRes, setRes] = await Promise.all([
        api.listAuditEvents(40).catch(() => ({ items: [] })),
        api.listTemplates().catch(() => ({ items: [] })),
        api.getSettings().catch(() => null),
      ])
      setAuditEvents(audRes.items)
      setTemplates(tplRes.items)
      if (setRes) {
        setSettings(setRes)
        setSettingsOrgName(setRes.orgName)
        setSettingsWindowDays(String(setRes.expiringWindowDays))
      }
      setHasLoaded(true)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setErrorMsg(msg)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll(false)
  }, [loadAll])

  // Bare `/` focuses local filter (strictly NO Cmd/Ctrl+K host shortcut hijacking)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      if (searchRef.current) {
        e.preventDefault()
        searchRef.current.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const kw = keyword.trim().toLowerCase()

  const filteredCampaigns = useMemo(() => {
    return campaigns.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false
      if (!kw) return true
      return (
        c.code.toLowerCase().includes(kw) ||
        c.title.toLowerCase().includes(kw) ||
        c.systemCode.toLowerCase().includes(kw)
      )
    })
  }, [campaigns, statusFilter, kw])

  const filteredReviews = useMemo(() => {
    return reviewItems.filter((r) => {
      if (campaignFilter !== 'all' && r.campaignId !== campaignFilter)
        return false
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (conflictsOnly && r.status !== 'conflict') return false
      if (!kw) return true
      return (
        r.displayName.toLowerCase().includes(kw) ||
        r.externalAccountId.toLowerCase().includes(kw) ||
        r.entitlementTitle.toLowerCase().includes(kw) ||
        r.systemCode.toLowerCase().includes(kw) ||
        r.grantPaths.some((p) => p.toLowerCase().includes(kw))
      )
    })
  }, [reviewItems, campaignFilter, statusFilter, conflictsOnly, kw])

  const groupedReviews = useMemo(() => {
    const map = new Map<string, ReviewItem[]>()
    for (const item of filteredReviews) {
      const key =
        reviewGroupBy === 'employee'
          ? `${item.displayName} (${item.externalAccountId})`
          : `${item.systemCode} · ${item.campaignCode}`
      const arr = map.get(key) ?? []
      arr.push(item)
      map.set(key, arr)
    }
    return Array.from(map.entries())
  }, [filteredReviews, reviewGroupBy])

  const filteredRevocations = useMemo(() => {
    return revocations.filter((r) => {
      if (campaignFilter !== 'all' && r.campaignId !== campaignFilter)
        return false
      if (statusFilter !== 'all' && r.status !== statusFilter) return false
      if (!kw) return true
      return (
        r.displayName.toLowerCase().includes(kw) ||
        r.externalAccountId.toLowerCase().includes(kw) ||
        r.entitlementTitle.toLowerCase().includes(kw) ||
        r.externalTicket.toLowerCase().includes(kw) ||
        r.requiredPaths.some((p) => p.toLowerCase().includes(kw))
      )
    })
  }, [revocations, campaignFilter, statusFilter, kw])

  const filteredPrincipals = useMemo(() => {
    return principals.filter((p) => {
      if (anomaliesOnly && !p.hasAnomaly) return false
      if (!kw) return true
      return (
        p.displayName.toLowerCase().includes(kw) ||
        p.externalAccountId.toLowerCase().includes(kw) ||
        p.systemCode.toLowerCase().includes(kw) ||
        p.department.toLowerCase().includes(kw)
      )
    })
  }, [principals, anomaliesOnly, kw])

  const hasActiveFilter =
    keyword !== '' ||
    campaignFilter !== 'all' ||
    statusFilter !== 'all' ||
    conflictsOnly ||
    anomaliesOnly

  function resetFilters() {
    setKeyword('')
    setCampaignFilter('all')
    setStatusFilter('all')
    setConflictsOnly(false)
    setAnomaliesOnly(false)
  }

  async function handleCloseCampaign(c: CampaignItem) {
    const ok = await hostConfirm({
      title: t('closeCampaign'),
      content:
        lang === 'zh'
          ? `确认尝试关闭复核活动 ${c.code}？系统将校验 100% 复核覆盖与 100% 独立回收核验，未达标将被阻断。`
          : `Attempt to close campaign ${c.code}? All decisions and revocations must be verified.`,
    })
    if (!ok) return
    try {
      await api.closeCampaign(c.id)
      hostToast(
        'success',
        lang === 'zh' ? `活动 ${c.code} 已正式关闭` : `Campaign ${c.code} closed`,
      )
      loadAll(true)
    } catch (err) {
      if (err instanceof ApiError && err.blockingItems?.length) {
        const preview = err.blockingItems
          .slice(0, 3)
          .map((b) => b.summary || b.id)
          .join('；')
        hostToast(
          'error',
          `${t('closeBlockedTitle')} (${err.blockingItems.length}): ${preview}`,
        )
      } else {
        hostToast('error', err instanceof Error ? err.message : String(err))
      }
    }
  }

  async function handleAbortCampaign(c: CampaignItem) {
    const ok = await hostConfirm({
      title: t('abortCampaign'),
      content:
        lang === 'zh'
          ? `确认正式中止活动 ${c.code}？已生效决定与未完回收清单将被永久保留审计。`
          : `Formally abort ${c.code}? Existing decisions and unfinished items will be preserved.`,
    })
    if (!ok) return
    try {
      await api.abortCampaign(
        c.id,
        lang === 'zh' ? '管理员确认提前中止并保留未完事项清单' : 'Formally aborted by campaign owner',
      )
      hostToast(
        'success',
        lang === 'zh' ? `活动 ${c.code} 已正式中止` : `Campaign ${c.code} aborted`,
      )
      loadAll(true)
    } catch (err) {
      hostToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleDeleteDraft(c: CampaignItem) {
    const ok = await hostConfirm({
      title: t('deleteDraft'),
      content:
        lang === 'zh'
          ? `确认删除未启动的活动草稿 ${c.code}？`
          : `Delete unstarted draft campaign ${c.code}?`,
    })
    if (!ok) return
    try {
      await api.deleteDraft('campaign_draft', c.id)
      hostToast('success', lang === 'zh' ? '已删除草稿' : 'Draft deleted')
      loadAll(true)
    } catch (err) {
      hostToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleGenerateExecList(c: CampaignItem) {
    try {
      const res = await api.createExecutionList(
        c.id,
        lang === 'zh'
          ? `${c.code} 受控 IT 回收清单（未裁定冲突项已自动排除）`
          : `${c.code} controlled IT revocation list`,
      )
      const cnt = Number(res.itemCount ?? 0)
      const excl = Number(res.conflictExcludedCount ?? 0)
      hostToast(
        'success',
        lang === 'zh'
          ? `已生成 IT 清单 ${String(res.code || '')}（含 ${cnt} 项；排除 ${excl} 项未裁定冲突）`
          : `Execution list ${String(res.code || '')} generated (${cnt} tasks, ${excl} conflicts excluded)`,
      )
      loadAll(true)
    } catch (err) {
      hostToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleBatchDecide(decision: 'retain' | 'revoke') {
    if (selectedReviewIds.length === 0) return
    const reason =
      batchReason.trim() ||
      (decision === 'retain'
        ? lang === 'zh'
          ? '低敏岗位常规权限批量保留确认'
          : 'Batch retain low-risk operational access'
        : lang === 'zh'
          ? '冗余权限批量撤销回收'
          : 'Batch revoke redundant access')
    const ok = await hostConfirm({
      title: decision === 'retain' ? t('batchRetain') : t('batchRevoke'),
      content:
        lang === 'zh'
          ? `即将对选中的 ${selectedReviewIds.length} 项执行「${t(decisionI18nKey(decision))}」。高敏项若尝试批量保留将被服务端拦截。`
          : `Apply ${decision} to ${selectedReviewIds.length} selected items (high-risk batch retain is blocked).`,
    })
    if (!ok) return
    try {
      const res = await api.batchDecide({
        itemIds: selectedReviewIds,
        decision,
        reason,
      })
      const okCnt = Number(res.succeededCount ?? 0)
      const failCnt = Number(res.failedCount ?? 0)
      hostToast(
        failCnt > 0 ? 'warning' : 'success',
        lang === 'zh'
          ? `批量提交完成：成功 ${okCnt} 项，跳过/拦截 ${failCnt} 项`
          : `Batch complete: ${okCnt} succeeded, ${failCnt} skipped/blocked`,
      )
      setSelectedReviewIds([])
      setBatchReason('')
      loadAll(true)
    } catch (err) {
      hostToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleClaimOwner(p: PrincipalItem) {
    const ok = await hostConfirm({
      title: t('claimOwner'),
      content:
        lang === 'zh'
          ? `为无主服务账号 ${p.externalAccountId} 认领默认业务责任人（周明 / UID 1002）？认领后仍须由非本人替补复核人执行复核。`
          : `Assign owner Zhou Ming (UID 1002) to ownerless account ${p.externalAccountId}?`,
    })
    if (!ok) return
    try {
      await api.assignPrincipalOwner(p.id, 1002, '周明')
      hostToast(
        'success',
        lang === 'zh' ? '已为服务账号认领责任人' : 'Owner assigned to service account',
      )
      loadAll(true)
    } catch (err) {
      hostToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleInspectSnapshot(s: SnapshotSummary) {
    try {
      const detail = await api.getSnapshot(s.id)
      setSnapDetailTarget(detail)
      setSnapDrawerMode('detail')
      setSnapDrawerOpen(true)
    } catch (err) {
      hostToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleExport(kind: 'reviews' | 'revocations') {
    try {
      const res = await api.createExport(
        kind,
        campaignFilter === 'all' ? '' : campaignFilter,
      )
      const a = document.createElement('a')
      a.href = res.downloadUrl
      a.download = res.filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      hostToast(
        'success',
        lang === 'zh'
          ? `已生成脱敏 CSV（${res.rowCount} 行）`
          : `Masked CSV generated (${res.rowCount} rows)`,
      )
      loadAll(true)
    } catch (err) {
      hostToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleSweepExceptions() {
    try {
      const res = await api.sweepExpiredExceptions()
      hostToast(
        'success',
        lang === 'zh'
          ? `例外巡检完成（基准日 ${res.asOf}），新生成唯一补充复核 ${res.createdSupplementalCount} 项`
          : `Sweep completed (${res.asOf}): ${res.createdSupplementalCount} supplemental reviews created`,
      )
      loadAll(true)
    } catch (err) {
      hostToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  async function handleSaveSettings() {
    try {
      await api.updateSettings({
        orgName: settingsOrgName.trim(),
        expiringWindowDays: Number(settingsWindowDays) || 45,
      })
      hostToast(
        'success',
        lang === 'zh' ? '工作台配置已保存' : 'Workspace settings saved',
      )
      loadAll(true)
    } catch (err) {
      hostToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const tabs: Array<{ id: MainTab; label: string; count?: number; danger?: boolean }> =
    [
      { id: 'campaigns', label: t('tabCampaigns') },
      {
        id: 'reviews',
        label: t('tabReviews'),
        count: dashboard?.pendingReviewCount ?? 0,
        danger: (dashboard?.conflictCount ?? 0) > 0,
      },
      {
        id: 'revocations',
        label: t('tabRevocations'),
        count: dashboard?.openRevocationCount ?? 0,
      },
      {
        id: 'accounts',
        label: t('tabAccounts'),
        count: dashboard?.anomalyCount ?? 0,
        danger: (dashboard?.anomalyCount ?? 0) > 0,
      },
      { id: 'reports', label: t('tabReports') },
    ]

  const metrics = dashboard?.metrics

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      <Toaster theme={theme} position="top-center" richColors />

      {/* Top Header (transparent, aligned with host capsule) */}
      <header className="ar-app-header">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <AppLogoMark />
          <h1 className="truncate text-[15px] font-semibold leading-none text-[var(--text)]">
            {t('appName')}
          </h1>

          {/* Desktop Segmented Tabs (concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
          <nav
            aria-label="Primary"
            className="ml-2 hidden md:inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5"
          >
            {tabs.map((tb) => {
              const active = tab === tb.id
              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => {
                    setTab(tb.id)
                    setStatusFilter('all')
                  }}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  <span className="leading-none">{tb.label}</span>
                  {tb.count ? (
                    <CountBadge
                      count={tb.count}
                      tone={tb.danger ? 'danger' : 'neutral'}
                    />
                  ) : null}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Right Primary Header Action (height matches --capsule-height, 30px) */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => loadAll(true)}
            aria-label={t('refresh')}
            className="inline-flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)] hover:text-[var(--text)] transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading && hasLoaded ? 'animate-spin' : ''}`} />
          </button>
          {tab === 'accounts' ? (
            <button
              type="button"
              onClick={() => {
                setSnapDrawerMode('import')
                setSnapDrawerOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white whitespace-nowrap select-none hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('importSnapshot')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setCampDrawerMode('create')
                setCampDrawerTarget(null)
                setCampDrawerOpen(true)
              }}
              className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white whitespace-nowrap select-none hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] transition-colors"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none hidden sm:inline">
                {t('newCampaign')}
              </span>
              <span className="leading-none sm:hidden">
                {lang === 'zh' ? '新建' : 'New'}
              </span>
            </button>
          )}
        </div>
      </header>

      {/* Mobile Independent Primary Tab Strip */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="ar-no-scrollbar flex items-center gap-1 overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5">
          {tabs.map((tb) => {
            const active = tab === tb.id
            return (
              <button
                key={tb.id}
                type="button"
                onClick={() => {
                  setTab(tb.id)
                  setStatusFilter('all')
                }}
                className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap select-none transition-colors ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <span className="leading-none">{tb.label}</span>
                {tb.count ? (
                  <CountBadge
                    count={tb.count}
                    tone={tb.danger ? 'danger' : 'neutral'}
                  />
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Workspace */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {errorMsg ? (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger-text)]">
            <span className="min-w-0 flex-1">{errorMsg}</span>
            <SecondaryButton size="sm" onClick={() => loadAll(false)}>
              {t('refresh')}
            </SecondaryButton>
          </div>
        ) : null}

        {/* Initial loading skeleton (only before first load; never flashes on tab switch) */}
        {!hasLoaded && loading ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[0, 1, 2, 3].map((k) => (
                <div
                  key={k}
                  className="h-[88px] animate-pulse rounded-2xl bg-[var(--block)] p-4"
                />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl bg-[var(--block)]" />
          </div>
        ) : null}

        {hasLoaded ? (
          <div className="space-y-4">
            {/* KPI Summary Row */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div
                onClick={() => setTab('campaigns')}
                className="ar-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiCoverage')}</span>
                  <ClipboardCheck className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tabular-nums">
                    {metrics?.reviewCoverageRate ?? 0}%
                  </span>
                  <span className="text-xs text-[var(--text-3)] tabular-nums">
                    {metrics?.reviewDecided ?? 0}/{metrics?.reviewDenominator ?? 0}
                  </span>
                </div>
                <div className="mt-2">
                  <ProgressBar pct={metrics?.reviewCoverageRate ?? 0} tone="brand" />
                </div>
              </div>

              <div
                onClick={() => setTab('revocations')}
                className="ar-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiRevocation')}</span>
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tabular-nums">
                    {metrics?.revocationCompletionRate ?? 0}%
                  </span>
                  <span className="text-xs text-[var(--text-3)] tabular-nums">
                    {metrics?.revocationVerified ?? 0}/
                    {metrics?.revocationDenominator ?? 0}
                  </span>
                </div>
                <div className="mt-2">
                  <ProgressBar
                    pct={metrics?.revocationCompletionRate ?? 0}
                    tone="info"
                  />
                </div>
              </div>

              <div
                onClick={() => setTab('reviews')}
                className="ar-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiPendingReviews')}</span>
                  <UserCheck className="h-4 w-4 shrink-0 text-[var(--warning-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tabular-nums">
                    {dashboard?.pendingReviewCount ?? 0}
                  </span>
                  <span className="text-xs text-[var(--danger-text)] tabular-nums">
                    {t('kpiConflicts')}: {dashboard?.conflictCount ?? 0}
                  </span>
                </div>
                <div className="mt-1.5 text-[11px] text-[var(--text-3)] truncate">
                  {dashboard?.orgName} · {me?.user.nickname}
                </div>
              </div>

              <div
                onClick={() => {
                  setTab('accounts')
                  setAnomaliesOnly(true)
                }}
                className="ar-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-2)]">
                  <span className="truncate">{t('kpiAnomalies')}</span>
                  <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                </div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold text-[var(--danger-text)] tabular-nums">
                    {dashboard?.anomalyCount ?? 0}
                  </span>
                  <span className="text-xs text-[var(--text-3)] tabular-nums">
                    {lang === 'zh'
                      ? `离职 ${metrics?.terminatedAnomalyCount ?? 0} / 无主 ${metrics?.ownerlessAnomalyCount ?? 0}`
                      : `Term ${metrics?.terminatedAnomalyCount ?? 0} / Orphan ${metrics?.ownerlessAnomalyCount ?? 0}`}
                  </span>
                </div>
                <div className="mt-1.5 text-[11px] text-[var(--text-3)] truncate">
                  {t('kpiDriftDen')}: {metrics?.driftDenominator ?? 0}
                </div>
              </div>
            </section>

            {/* Filter Toolbar (hidden on reports tab) */}
            {tab !== 'reports' ? (
              <section className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <div className="relative min-w-0 flex-1 md:max-w-sm">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    ref={searchRef}
                    className="ar-input with-icon bg-[var(--block)]"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {tab === 'reviews' || tab === 'revocations' ? (
                    <AppSelect
                      variant="pill"
                      value={campaignFilter}
                      onValueChange={setCampaignFilter}
                      options={[
                        { value: 'all', label: t('allCampaigns') },
                        ...campaigns.map((c) => ({
                          value: c.id,
                          label: `${c.code} · ${c.systemCode}`,
                        })),
                      ]}
                    />
                  ) : null}

                  {tab === 'reviews' ? (
                    <>
                      <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                        <button
                          type="button"
                          onClick={() => setReviewGroupBy('employee')}
                          className={`h-[28px] rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                            reviewGroupBy === 'employee'
                              ? 'bg-[var(--segment)] text-[var(--text)]'
                              : 'text-[var(--text-2)]'
                          }`}
                        >
                          {t('groupByEmployee')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setReviewGroupBy('system')}
                          className={`h-[28px] rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                            reviewGroupBy === 'system'
                              ? 'bg-[var(--segment)] text-[var(--text)]'
                              : 'text-[var(--text-2)]'
                          }`}
                        >
                          {t('groupBySystem')}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setConflictsOnly((v) => !v)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                          conflictsOnly
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--block)] text-[var(--text-2)] ar-hover-block'
                        }`}
                      >
                        <span>{t('conflictsOnly')}</span>
                      </button>
                    </>
                  ) : null}

                  {tab === 'accounts' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setAnomaliesOnly((v) => !v)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                          anomaliesOnly
                            ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                            : 'bg-[var(--block)] text-[var(--text-2)] ar-hover-block'
                        }`}
                      >
                        <span>{t('anomaliesOnly')}</span>
                      </button>
                      <SecondaryButton
                        onClick={() => {
                          setCampDrawerMode('system')
                          setCampDrawerTarget(null)
                          setCampDrawerOpen(true)
                        }}
                      >
                        <Server className="h-3.5 w-3.5" />
                        <span>{t('registerSystem')}</span>
                      </SecondaryButton>
                    </>
                  ) : null}

                  {hasActiveFilter ? (
                    <SecondaryButton size="sm" onClick={resetFilters}>
                      {t('resetFilters')}
                    </SecondaryButton>
                  ) : null}
                </div>
              </section>
            ) : null}

            {/* TAB 1: CAMPAIGNS */}
            {tab === 'campaigns' ? (
              <section className="space-y-3">
                {filteredCampaigns.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                    {t('noData')}
                  </div>
                ) : (
                  filteredCampaigns.map((c) => (
                    <div
                      key={c.id}
                      className="ar-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[var(--primary-text)]">
                              {c.code}
                            </span>
                            <h2 className="text-[15px] font-semibold text-[var(--text)]">
                              {c.title}
                            </h2>
                            <StatusPill
                              tone={statusTone(c.status)}
                              label={t(statusI18nKey(c.status))}
                            />
                            {c.twoStage ? (
                              <StatusPill tone="info" label={t('twoStageLabel')} />
                            ) : null}
                            {c.isSupplemental ? (
                              <StatusPill
                                tone="warning"
                                label={t('supplementalTag')}
                              />
                            ) : null}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                            <span>
                              {lang === 'zh' ? '系统' : 'System'}: {c.systemCode} ({c.systemName})
                            </span>
                            <span>
                              {lang === 'zh' ? '基准快照' : 'Snapshot'}:{' '}
                              <span className="font-mono">{c.baselineSnapshotKey}</span>
                            </span>
                            <span>
                              {lang === 'zh' ? '负责人' : 'Owner'}: {c.ownerName}
                            </span>
                            <span>
                              {lang === 'zh' ? '截止' : 'Due'}: {c.dueAt}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {c.status === 'draft' || c.status === 'ready' ? (
                            <>
                              <PrimaryButton
                                size="sm"
                                onClick={() => {
                                  setCampDrawerMode('start')
                                  setCampDrawerTarget(c)
                                  setCampDrawerOpen(true)
                                }}
                              >
                                <Play className="h-3.5 w-3.5" />
                                <span>{t('previewRouting')} / {t('startCampaign')}</span>
                              </PrimaryButton>
                              <SecondaryButton
                                size="sm"
                                danger
                                onClick={() => handleDeleteDraft(c)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>{t('deleteDraft')}</span>
                              </SecondaryButton>
                            </>
                          ) : null}
                          {c.status === 'running' ||
                          c.status === 'collecting_execution' ||
                          c.status === 'verifying' ? (
                            <>
                              <SecondaryButton
                                size="sm"
                                onClick={() => {
                                  setCampaignFilter(c.id)
                                  setTab('reviews')
                                }}
                              >
                                <span>{t('tabReviews')}</span>
                              </SecondaryButton>
                              <SecondaryButton
                                size="sm"
                                onClick={() => handleGenerateExecList(c)}
                              >
                                <Ticket className="h-3.5 w-3.5" />
                                <span>{t('genExecutionList')}</span>
                              </SecondaryButton>
                              <SecondaryButton
                                size="sm"
                                onClick={() => {
                                  setDriftCampaignTarget(c)
                                  setSnapDrawerMode('drift')
                                  setSnapDrawerOpen(true)
                                }}
                              >
                                <GitCompare className="h-3.5 w-3.5" />
                                <span>{t('checkDrift')}</span>
                              </SecondaryButton>
                              <PrimaryButton
                                size="sm"
                                onClick={() => handleCloseCampaign(c)}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>{t('closeCampaign')}</span>
                              </PrimaryButton>
                              <SecondaryButton
                                size="sm"
                                danger
                                onClick={() => handleAbortCampaign(c)}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                <span>{t('abortCampaign')}</span>
                              </SecondaryButton>
                            </>
                          ) : null}
                        </div>
                      </div>

                      {/* Dual-denominator progress bars */}
                      <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                        <div className="space-y-1.5 rounded-xl bg-[var(--fill-subtle)] p-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text-2)]">
                              {t('kpiCoverage')}
                            </span>
                            <span className="font-semibold tabular-nums">
                              {c.reviewCoverageRate}% ({c.decidedCount}/
                              {c.reviewDenominator})
                            </span>
                          </div>
                          <ProgressBar pct={c.reviewCoverageRate} tone="brand" />
                        </div>
                        <div className="space-y-1.5 rounded-xl bg-[var(--fill-subtle)] p-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text-2)]">
                              {t('kpiRevocation')}
                            </span>
                            <span className="font-semibold tabular-nums">
                              {c.revocationCompletionRate}% ({c.revocationVerified}/
                              {c.revocationTotal})
                            </span>
                          </div>
                          <ProgressBar
                            pct={c.revocationCompletionRate}
                            tone={
                              c.revocationTotal > c.revocationVerified
                                ? 'warning'
                                : 'info'
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </section>
            ) : null}

            {/* TAB 2: MY REVIEWS (Manager & Resource Owner Grouped View) */}
            {tab === 'reviews' ? (
              <section className="space-y-3">
                {/* Batch action bar when items selected */}
                {selectedReviewIds.length > 0 ? (
                  <div className="flex flex-col gap-2 rounded-2xl bg-[var(--block)] p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[var(--primary-text)] tabular-nums">
                        {lang === 'zh'
                          ? `已选 ${selectedReviewIds.length} 项`
                          : `${selectedReviewIds.length} selected`}
                      </span>
                      <span className="text-[var(--text-3)]">
                        {t('highRiskNoBatch')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        className="ar-input sm:w-56"
                        value={batchReason}
                        onChange={(e) => setBatchReason(e.target.value)}
                        placeholder={
                          lang === 'zh' ? '批量复核理由（可选）' : 'Batch reason'
                        }
                      />
                      <PrimaryButton
                        size="sm"
                        onClick={() => handleBatchDecide('retain')}
                      >
                        {t('batchRetain')}
                      </PrimaryButton>
                      <SecondaryButton
                        size="sm"
                        danger
                        onClick={() => handleBatchDecide('revoke')}
                      >
                        {t('batchRevoke')}
                      </SecondaryButton>
                    </div>
                  </div>
                ) : null}

                {groupedReviews.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                    {t('noData')}
                  </div>
                ) : (
                  groupedReviews.map(([groupTitle, items]) => (
                    <div
                      key={groupTitle}
                      className="overflow-hidden rounded-2xl bg-[var(--block)]"
                    >
                      <div className="flex items-center justify-between gap-2 bg-[var(--fill-subtle)] px-4 py-2.5 text-xs font-semibold text-[var(--text)]">
                        <span className="truncate">{groupTitle}</span>
                        <span className="shrink-0 text-[var(--text-3)] tabular-nums">
                          {items.length}
                        </span>
                      </div>

                      {/* Desktop Table (>= 768px) */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                              <th className="w-10 py-2.5 pl-4 pr-2 font-medium whitespace-nowrap">
                                #
                              </th>
                              <th className="py-2.5 px-2 font-medium whitespace-nowrap">
                                {lang === 'zh' ? '权限与继承路径' : 'Entitlement & Paths'}
                              </th>
                              <th className="py-2.5 px-2 font-medium whitespace-nowrap">
                                {lang === 'zh' ? '主体状态' : 'Principal'}
                              </th>
                              <th className="py-2.5 px-2 font-medium whitespace-nowrap">
                                {lang === 'zh' ? '路由 / 复核人' : 'Routing'}
                              </th>
                              <th className="py-2.5 px-2 font-medium whitespace-nowrap">
                                {lang === 'zh' ? '状态与结论' : 'Status'}
                              </th>
                              <th className="py-2.5 pl-2 pr-4 text-right font-medium whitespace-nowrap">
                                {lang === 'zh' ? '操作' : 'Action'}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--separator)]">
                            {items.map((item) => {
                              const checked = selectedReviewIds.includes(item.id)
                              return (
                                <tr
                                  key={item.id}
                                  className="ar-hover-block transition-colors"
                                >
                                  <td className="py-3 pl-4 pr-2 align-top">
                                    <input
                                      type="checkbox"
                                      className="h-4 w-4 accent-[var(--brand)] rounded"
                                      checked={checked}
                                      onChange={() =>
                                        setSelectedReviewIds((prev) =>
                                          prev.includes(item.id)
                                            ? prev.filter((x) => x !== item.id)
                                            : [...prev, item.id],
                                        )
                                      }
                                    />
                                  </td>
                                  <td className="py-3 px-2 align-top space-y-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-medium text-[var(--text)]">
                                        {item.entitlementTitle}
                                      </span>
                                      <StatusPill
                                        tone={statusTone(item.riskLevel)}
                                        label={t(riskI18nKey(item.riskLevel))}
                                      />
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                      {item.grantPaths.map((p) => (
                                        <span
                                          key={p}
                                          className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]"
                                        >
                                          {p}
                                        </span>
                                      ))}
                                    </div>
                                  </td>
                                  <td className="py-3 px-2 align-top whitespace-nowrap space-y-1">
                                    <div>
                                      <StatusPill
                                        tone={statusTone(item.employmentStatus)}
                                        label={t(
                                          empStatusI18nKey(item.employmentStatus),
                                        )}
                                      />
                                    </div>
                                    <div className="text-[11px] text-[var(--text-3)]">
                                      {t(principalTypeI18nKey(item.principalType))}
                                    </div>
                                  </td>
                                  <td className="py-3 px-2 align-top space-y-1">
                                    <StatusPill
                                      tone={statusTone(item.routingStatus)}
                                      label={t(routingI18nKey(item.routingStatus))}
                                    />
                                    <div className="text-[11px] text-[var(--text-2)]">
                                      {item.substituteReviewerName
                                        ? `${lang === 'zh' ? '替补' : 'Sub'}: ${item.substituteReviewerName}`
                                        : item.reviewerName || '—'}
                                    </div>
                                  </td>
                                  <td className="py-3 px-2 align-top whitespace-nowrap space-y-1">
                                    <div className="flex items-center gap-1.5">
                                      <StatusPill
                                        tone={statusTone(item.status)}
                                        label={t(statusI18nKey(item.status))}
                                      />
                                      {item.finalDecision ? (
                                        <StatusPill
                                          tone={statusTone(item.finalDecision)}
                                          label={t(
                                            decisionI18nKey(item.finalDecision),
                                          )}
                                        />
                                      ) : null}
                                    </div>
                                    {item.validUntil ? (
                                      <div className="text-[11px] text-[var(--warning-text)]">
                                        {lang === 'zh' ? '到期' : 'Until'}:{' '}
                                        {item.validUntil}
                                      </div>
                                    ) : null}
                                  </td>
                                  <td className="py-3 pl-2 pr-4 text-right align-top whitespace-nowrap">
                                    <SecondaryButton
                                      size="sm"
                                      onClick={() => {
                                        setReviewDrawerTarget(item)
                                        setReviewDrawerOpen(true)
                                      }}
                                    >
                                      {item.status === 'conflict'
                                        ? t('resolveConflict')
                                        : item.routingStatus !== 'ready'
                                          ? t('delegate')
                                          : item.status === 'decided'
                                            ? t('reopen')
                                            : t('decide')}
                                    </SecondaryButton>
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Cards (< 768px) */}
                      <div className="divide-y divide-[var(--separator)] md:hidden">
                        {items.map((item) => (
                          <div key={item.id} className="p-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="text-[14px] font-medium text-[var(--text)]">
                                  {item.entitlementTitle}
                                </div>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  <StatusPill
                                    tone={statusTone(item.riskLevel)}
                                    label={t(riskI18nKey(item.riskLevel))}
                                  />
                                  <StatusPill
                                    tone={statusTone(item.status)}
                                    label={t(statusI18nKey(item.status))}
                                  />
                                  {item.finalDecision ? (
                                    <StatusPill
                                      tone={statusTone(item.finalDecision)}
                                      label={t(
                                        decisionI18nKey(item.finalDecision),
                                      )}
                                    />
                                  ) : null}
                                </div>
                              </div>
                              <SecondaryButton
                                size="sm"
                                onClick={() => {
                                  setReviewDrawerTarget(item)
                                  setReviewDrawerOpen(true)
                                }}
                              >
                                {item.status === 'conflict'
                                  ? t('resolveConflict')
                                  : item.routingStatus !== 'ready'
                                    ? t('delegate')
                                    : t('decide')}
                              </SecondaryButton>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {item.grantPaths.map((p) => (
                                <span
                                  key={p}
                                  className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]"
                                >
                                  {p}
                                </span>
                              ))}
                            </div>
                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                              <span>
                                {t(routingI18nKey(item.routingStatus))}
                              </span>
                              <span>
                                {item.substituteReviewerName
                                  ? `${lang === 'zh' ? '替补' : 'Sub'}: ${item.substituteReviewerName}`
                                  : item.reviewerName || '—'}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </section>
            ) : null}

            {/* TAB 3: REVOCATIONS & INDEPENDENT VERIFICATION (Role-separated buttons!) */}
            {tab === 'revocations' ? (
              <section className="space-y-3">
                <div className="flex items-start gap-2 rounded-2xl bg-[var(--info-soft)] px-4 py-3 text-xs text-[var(--info-text)]">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t('itNotice')}</span>
                </div>

                {filteredRevocations.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
                    {t('noData')}
                  </div>
                ) : (
                  filteredRevocations.map((task) => (
                    <div
                      key={task.id}
                      className="ar-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-3"
                    >
                      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-semibold text-[var(--text)]">
                              {task.displayName} ({task.externalAccountId}) ·{' '}
                              {task.entitlementTitle}
                            </span>
                            <StatusPill
                              tone={statusTone(task.status)}
                              label={t(statusI18nKey(task.status))}
                            />
                            <StatusPill
                              tone={statusTone(task.riskLevel)}
                              label={t(riskI18nKey(task.riskLevel))}
                            />
                            {task.latestVerificationResult ? (
                              <StatusPill
                                tone={statusTone(task.latestVerificationResult)}
                                label={`${lang === 'zh' ? '复验' : 'Verify'}: ${t(statusI18nKey(task.latestVerificationResult))}`}
                              />
                            ) : null}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                            <span>
                              {task.systemCode} ({task.campaignCode})
                            </span>
                            <span>
                              {lang === 'zh' ? '动作' : 'Action'}:{' '}
                              {t(decisionI18nKey(task.actionType))}
                            </span>
                            <span>
                              {lang === 'zh' ? 'IT 执行员' : 'IT Executor'}:{' '}
                              {task.executorName || '—'}
                            </span>
                            {task.externalTicket ? (
                              <span className="font-mono">
                                {task.externalTicket}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {/* Strictly separated IT Execution vs Independent Verification buttons */}
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {task.status !== 'verified' ? (
                            <>
                              <SecondaryButton
                                size="sm"
                                onClick={() => {
                                  setRevDrawerMode('dispatch')
                                  setRevDrawerTarget(task)
                                  setRevDrawerOpen(true)
                                }}
                              >
                                <Ticket className="h-3.5 w-3.5" />
                                <span>{t('itClaimTicket')}</span>
                              </SecondaryButton>
                              <SecondaryButton
                                size="sm"
                                onClick={() => {
                                  setRevDrawerMode('report')
                                  setRevDrawerTarget(task)
                                  setRevDrawerOpen(true)
                                }}
                              >
                                <GitBranch className="h-3.5 w-3.5" />
                                <span>{t('itReportExec')}</span>
                              </SecondaryButton>
                              <PrimaryButton
                                size="sm"
                                onClick={() => {
                                  setRevDrawerMode('verify')
                                  setRevDrawerTarget(task)
                                  setRevDrawerOpen(true)
                                }}
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                <span>{t('independentVerify')}</span>
                              </PrimaryButton>
                            </>
                          ) : (
                            <SecondaryButton
                              size="sm"
                              onClick={() => {
                                setRevDrawerMode('verify')
                                setRevDrawerTarget(task)
                                setRevDrawerOpen(true)
                              }}
                            >
                              {lang === 'zh' ? '查看复验证据' : 'View Proof'}
                            </SecondaryButton>
                          )}
                        </div>
                      </div>

                      {/* Inheritance paths progress */}
                      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs">
                        <span className="text-[var(--text-3)]">
                          {t('requiredPaths')}:
                        </span>
                        {task.requiredPaths.map((p) => {
                          const removed = task.removedPaths.includes(p)
                          return (
                            <span
                              key={p}
                              className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[11px] ${
                                removed
                                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                  : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                              }`}
                            >
                              {p}{' '}
                              {removed
                                ? lang === 'zh'
                                  ? '（IT 已报移除）'
                                  : '(IT removed)'
                                : lang === 'zh'
                                  ? '（待移除）'
                                  : '(pending)'}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  ))
                )}
              </section>
            ) : null}

            {/* TAB 4: ACCOUNTS, SYSTEMS, SNAPSHOTS & ANOMALIES */}
            {tab === 'accounts' ? (
              <section className="space-y-4">
                {/* Systems & Snapshots balanced 2-column grid */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Server className="h-4 w-4 text-[var(--primary-text)]" />
                        <span>{t('systemsTitle')}</span>
                      </div>
                      <span className="text-xs text-[var(--text-3)] tabular-nums">
                        {systems.length}
                      </span>
                    </div>
                    <div className="divide-y divide-[var(--separator)]">
                      {systems.map((s) => (
                        <div key={s.id} className="px-4 py-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--text)]">
                              {s.code} · {s.name}
                            </span>
                            <StatusPill tone="success" label={s.status} />
                          </div>
                          <div className="text-[var(--text-2)]">
                            {s.description}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                            <span>
                              {lang === 'zh' ? '负责人' : 'Owner'}: {s.ownerName}
                            </span>
                            <span>
                              {lang === 'zh' ? '快照数' : 'Snapshots'}:{' '}
                              {s.snapshotCount}
                            </span>
                            <span>
                              {lang === 'zh' ? '账号数' : 'Principals'}:{' '}
                              {s.principalCount}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <Database className="h-4 w-4 text-[var(--info-text)]" />
                        <span>{t('snapshotsTitle')}</span>
                      </div>
                      <SecondaryButton
                        size="sm"
                        onClick={() => {
                          setSnapDrawerMode('import')
                          setSnapDrawerOpen(true)
                        }}
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        <span>{t('importSnapshot')}</span>
                      </SecondaryButton>
                    </div>
                    <div className="divide-y divide-[var(--separator)]">
                      {snapshots.map((sn) => (
                        <div
                          key={sn.id}
                          className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-semibold text-[var(--text)]">
                                {sn.externalKey}
                              </span>
                              <StatusPill
                                tone={sn.isComplete ? 'success' : 'warning'}
                                label={
                                  sn.isComplete
                                    ? lang === 'zh'
                                      ? '完整快照'
                                      : 'Complete'
                                    : lang === 'zh'
                                      ? '部分快照'
                                      : 'Partial'
                                }
                              />
                            </div>
                            <div className="text-[11px] text-[var(--text-2)] truncate">
                              {sn.systemCode} · {sn.grantCount}{' '}
                              {lang === 'zh' ? '条授权路径' : 'grant paths'} ·{' '}
                              {sn.capturedAt}
                            </div>
                          </div>
                          <SecondaryButton
                            size="sm"
                            onClick={() => handleInspectSnapshot(sn)}
                          >
                            {t('viewSnapshot')}
                          </SecondaryButton>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Principals & Anomaly Detection List */}
                <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <AlertTriangle className="h-4 w-4 text-[var(--warning-text)]" />
                      <span>{t('principalsTitle')}</span>
                    </div>
                    <span className="text-xs text-[var(--text-3)] tabular-nums">
                      {filteredPrincipals.length}
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {filteredPrincipals.map((p) => (
                      <div
                        key={p.id}
                        className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-[var(--text)]">
                              {p.displayName}
                            </span>
                            <span className="font-mono text-[var(--text-3)]">
                              {p.externalAccountId}
                            </span>
                            <StatusPill
                              tone="neutral"
                              label={t(principalTypeI18nKey(p.principalType))}
                            />
                            <StatusPill
                              tone={statusTone(p.employmentStatus)}
                              label={t(empStatusI18nKey(p.employmentStatus))}
                            />
                            {p.anomalyTags.map((tag) => (
                              <StatusPill
                                key={tag}
                                tone="danger"
                                label={
                                  tag === 'terminated_employee'
                                    ? lang === 'zh'
                                      ? '离职未撤权'
                                      : 'Terminated'
                                    : tag === 'ownerless_service_account'
                                      ? lang === 'zh'
                                        ? '无主服务账号'
                                        : 'Ownerless Svc'
                                      : lang === 'zh'
                                        ? '外部顾问临期'
                                        : 'Expiring Ext'
                                }
                              />
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-2)]">
                            <span>{p.systemCode}</span>
                            <span>{p.department || '—'}</span>
                            <span>
                              {lang === 'zh' ? '责任人' : 'Owner'}:{' '}
                              {p.ownerName || (lang === 'zh' ? '未指定' : 'Unassigned')}
                            </span>
                            {p.accountExpiresAt ? (
                              <span className="text-[var(--warning-text)]">
                                {lang === 'zh' ? '有效期至' : 'Expires'}:{' '}
                                {p.accountExpiresAt}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        {p.anomalyTags.includes('ownerless_service_account') ? (
                          <SecondaryButton
                            size="sm"
                            onClick={() => handleClaimOwner(p)}
                          >
                            {t('claimOwner')}
                          </SecondaryButton>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            ) : null}

            {/* TAB 5: REPORTS, EXPORTS, AUDIT TRAIL & SETTINGS */}
            {tab === 'reports' ? (
              <section className="space-y-4">
                <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {t('methodologyTitle')}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <SecondaryButton
                        size="sm"
                        onClick={() => handleExport('reviews')}
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{t('exportReviews')}</span>
                      </SecondaryButton>
                      <SecondaryButton
                        size="sm"
                        onClick={() => handleExport('revocations')}
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{t('exportRevocations')}</span>
                      </SecondaryButton>
                      <PrimaryButton size="sm" onClick={handleSweepExceptions}>
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{t('sweepExceptions')}</span>
                      </PrimaryButton>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--text-2)]">
                    {metrics?.methodologyNote}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Templates & Settings */}
                  <div className="rounded-2xl bg-[var(--block)] p-4 space-y-4">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <Settings className="h-4 w-4 text-[var(--primary-text)]" />
                      <span>{t('roleBindingsTitle')}</span>
                    </div>
                    {settings ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <div className="mb-1 text-[11px] text-[var(--text-2)]">
                              {lang === 'zh' ? '组织名称' : 'Organization'}
                            </div>
                            <input
                              className="ar-input"
                              value={settingsOrgName}
                              onChange={(e) => setSettingsOrgName(e.target.value)}
                            />
                          </div>
                          <div>
                            <div className="mb-1 text-[11px] text-[var(--text-2)]">
                              {lang === 'zh'
                                ? '外部账号临期预警天数'
                                : 'Expiry Warning Days'}
                            </div>
                            <input
                              className="ar-input"
                              type="number"
                              value={settingsWindowDays}
                              onChange={(e) =>
                                setSettingsWindowDays(e.target.value)
                              }
                            />
                          </div>
                        </div>
                        <div className="flex justify-end">
                          <PrimaryButton size="sm" onClick={handleSaveSettings}>
                            {t('saveSettings')}
                          </PrimaryButton>
                        </div>
                        <div className="divide-y divide-[var(--separator)] border-t border-[var(--separator)] pt-2">
                          {settings.roleBindings.map((rb) => (
                            <div
                              key={rb.id}
                              className="flex items-center justify-between py-2 text-xs"
                            >
                              <span className="font-medium">
                                {rb.nickname} (UID {rb.userid})
                              </span>
                              <div className="flex items-center gap-1.5">
                                <StatusPill tone="neutral" label={rb.domainId} />
                                <StatusPill tone="info" label={rb.role} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {templates.length > 0 ? (
                      <div className="border-t border-[var(--separator)] pt-3 space-y-2">
                        <div className="text-xs font-semibold text-[var(--text-2)]">
                          {t('templatesTitle')}
                        </div>
                        {templates.map((tpl) => (
                          <div
                            key={tpl.id}
                            className="flex items-center justify-between rounded-xl bg-[var(--fill-subtle)] px-3 py-2 text-xs"
                          >
                            <span className="truncate font-medium">
                              {tpl.code} · {tpl.name}
                            </span>
                            <StatusPill tone="success" label={`v${tpl.latestVersion}`} />
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {/* Append-Only Audit Trail */}
                  <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--separator)]">
                      <span className="text-xs font-semibold">
                        {t('auditTrailTitle')}
                      </span>
                      <span className="text-xs text-[var(--text-3)] tabular-nums">
                        {auditEvents.length}
                      </span>
                    </div>
                    <div className="divide-y divide-[var(--separator)] max-h-[420px] overflow-y-auto overscroll-contain">
                      {auditEvents.map((ev) => (
                        <div key={ev.id} className="px-4 py-2.5 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-medium text-[var(--primary-text)]">
                              {ev.action}
                            </span>
                            <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                              {ev.createdAt}
                            </span>
                          </div>
                          <div className="text-[var(--text-2)]">
                            {ev.actorName} · {ev.reason || ev.entityId}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        ) : null}
      </main>

      {/* Four Independent <Suspense> boundaries for React.lazy drawers (UI_GUIDELINES §4.3) */}
      <Suspense fallback={null}>
        <CampaignFormDrawer
          open={campDrawerOpen}
          mode={campDrawerMode}
          campaign={campDrawerTarget}
          systems={systems}
          snapshots={snapshots}
          onClose={() => setCampDrawerOpen(false)}
          onSuccess={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ReviewDecisionDrawer
          open={reviewDrawerOpen}
          item={reviewDrawerTarget}
          onClose={() => setReviewDrawerOpen(false)}
          onSuccess={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RevocationActionDrawer
          open={revDrawerOpen}
          mode={revDrawerMode}
          task={revDrawerTarget}
          snapshots={snapshots}
          onClose={() => setRevDrawerOpen(false)}
          onSuccess={() => loadAll(true)}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SnapshotImportDrawer
          open={snapDrawerOpen}
          mode={snapDrawerMode}
          systems={systems}
          snapshots={snapshots}
          snapshotDetail={snapDetailTarget}
          campaign={driftCampaignTarget}
          onClose={() => setSnapDrawerOpen(false)}
          onSuccess={() => loadAll(true)}
        />
      </Suspense>
    </div>
  )
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  const [lang, setLang] = useState<Lang>(() => {
    const sp = new URLSearchParams(window.location.search)
    const l = sp.get('lang')
    return l && !l.toLowerCase().startsWith('zh') ? 'en' : 'zh'
  })

  useEffect(() => {
    return initHostBridge({
      onTheme: (t) => setTheme(t),
      onLang: (l) => setLang(l),
    })
  }, [])

  return (
    <I18nProvider lang={lang}>
      <WorkspaceInner theme={theme} />
    </I18nProvider>
  )
}
