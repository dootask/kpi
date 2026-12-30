import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { Award, FileSpreadsheet, Plus } from 'lucide-react'
import { CultureWallView } from '@/components/CultureWallView'
import {
  buildDualSheetExcelBase64,
  createExportShortLinkApi,
  fetchBadges,
  fetchKudosPosts,
  fetchLeaderboard,
  fetchMe,
  fetchRedemptions,
  fetchRewards,
  markKudosSeenApi,
} from '@/lib/api'
import { downloadDooTaskFile, getAppTokenSafe, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  KudosPost,
  LeaderboardPeriod,
  LeaderboardResponse,
  MeResponse,
  RewardItem,
  UserWalletSummary,
  ValueBadge,
} from '@/lib/types'

const LeaderboardView = lazy(() =>
  import('@/components/LeaderboardView').then((m) => ({
    default: m.LeaderboardView,
  })),
)
const RewardsMallView = lazy(() =>
  import('@/components/RewardsMallView').then((m) => ({
    default: m.RewardsMallView,
  })),
)
const LedgerAdminView = lazy(() =>
  import('@/components/LedgerAdminView').then((m) => ({
    default: m.LedgerAdminView,
  })),
)
const SendKudosModal = lazy(() =>
  import('@/components/SendKudosModal').then((m) => ({
    default: m.SendKudosModal,
  })),
)

type ActiveTab = 'wall' | 'leaderboard' | 'mall' | 'ledger'

function readInitialTab(): ActiveTab {
  if (typeof window === 'undefined') return 'wall'
  const t = new URLSearchParams(window.location.search).get('tab')
  if (t === 'wall' || t === 'leaderboard' || t === 'mall' || t === 'ledger') {
    return t
  }
  return 'wall'
}

function TabChunkFallback() {
  return (
    <div className="kd-safe-bottom -mx-4 flex-1 space-y-3 overflow-y-auto px-4 md:-mx-6 md:px-6">
      <div className="h-24 animate-pulse rounded-2xl bg-[var(--block)]" />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--block)]" />
      </div>
    </div>
  )
}

export function KudosWorkbench() {
  const { locale, t } = useLocale()
  const [tab, setTab] = useState<ActiveTab>(() => readInitialTab())
  const [me, setMe] = useState<MeResponse | null>(null)
  const [badges, setBadges] = useState<Array<ValueBadge>>([])
  const [posts, setPosts] = useState<Array<KudosPost>>([])
  const [leaderboard, setLeaderboard] = useState<LeaderboardResponse | null>(
    null,
  )
  const [rewards, setRewards] = useState<Array<RewardItem>>([])

  const [initialLoading, setInitialLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  // Wall filter states (silent refresh, zero skeleton flicker)
  const [badgeFilter, setBadgeFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [mineOnly, setMineOnly] = useState(false)

  // Leaderboard filter states
  const [lbPeriod, setLbPeriod] = useState<LeaderboardPeriod>('month')
  const [lbBadge, setLbBadge] = useState('all')

  // Send Kudos modal lazy mount
  const [sendOpen, setSendOpen] = useState(false)
  const [sendMounted, setSendMounted] = useState(false)

  const wallFiltersRef = useRef({ badgeFilter, keyword, mineOnly })
  wallFiltersRef.current = { badgeFilter, keyword, mineOnly }
  const lbFiltersRef = useRef({ lbPeriod, lbBadge })
  lbFiltersRef.current = { lbPeriod, lbBadge }
  const firstWallFilter = useRef(true)
  const firstLbFilter = useRef(true)

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  const openSendModal = useCallback(() => {
    setSendMounted(true)
    setSendOpen(true)
  }, [])

  // 首屏单飞 Token + 并行拉取数据
  useEffect(() => {
    let cancelled = false
    async function bootOrRefresh() {
      await getAppTokenSafe()
      if (cancelled) return
      const wf = wallFiltersRef.current
      const lf = lbFiltersRef.current
      const [meRes, badgesRes, postsRes, lbRes, rewardsRes] = await Promise.all([
        fetchMe().catch(() => null),
        fetchBadges(false).catch(() => null),
        fetchKudosPosts({
          badgeId: wf.badgeFilter,
          keyword: wf.keyword,
          mineOnly: wf.mineOnly,
        }).catch(() => null),
        fetchLeaderboard({
          period: lf.lbPeriod,
          badgeId: lf.lbBadge,
        }).catch(() => null),
        fetchRewards(false).catch(() => null),
      ])
      if (cancelled) return
      if (meRes) setMe(meRes)
      if (badgesRes) setBadges(badgesRes.items ?? [])
      if (postsRes) setPosts(postsRes.items ?? [])
      if (lbRes) setLeaderboard(lbRes)
      if (rewardsRes) setRewards(rewardsRes.items ?? [])
      setInitialLoading(false)
    }
    void bootOrRefresh()
    return () => {
      cancelled = true
    }
  }, [refreshKey])

  // 文化墙筛选静默刷新
  useEffect(() => {
    if (firstWallFilter.current) {
      firstWallFilter.current = false
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void fetchKudosPosts({ badgeId: badgeFilter, keyword, mineOnly })
        .then((res) => {
          if (!cancelled) setPosts(res.items ?? [])
        })
        .catch(() => {})
    }, 150)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [badgeFilter, keyword, mineOnly])

  // 荣耀榜单筛选静默刷新
  useEffect(() => {
    if (firstLbFilter.current) {
      firstLbFilter.current = false
      return
    }
    let cancelled = false
    void fetchLeaderboard({ period: lbPeriod, badgeId: lbBadge })
      .then((res) => {
        if (!cancelled) setLeaderboard(res)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [lbPeriod, lbBadge])

  async function handleExportExcel() {
    setExporting(true)
    try {
      const isAdmin = Boolean(me?.user?.isAdmin)
      const [allPostsRes, allRdRes] = await Promise.all([
        fetchKudosPosts({ limit: 200 }),
        fetchRedemptions({ scope: isAdmin ? 'all' : 'mine' }),
      ])
      const { filename, contentBase64 } = await buildDualSheetExcelBase64(
        allPostsRes.items ?? [],
        allRdRes.items ?? [],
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

  async function handleMarkSeen() {
    try {
      const res = await markKudosSeenApi()
      setMe((prev) => (prev ? { ...prev, wallet: res.wallet } : prev))
      void showToast('success', t('markedSeenToast'))
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  function handlePostUpdated(
    updated: KudosPost,
    nextWallet?: UserWalletSummary,
  ) {
    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
    if (nextWallet) {
      setMe((prev) => (prev ? { ...prev, wallet: nextWallet } : prev))
    }
  }

  const isAdmin = Boolean(me?.user?.isAdmin)
  const pendingBadge = me?.wallet?.pendingRedemptions ?? 0
  const unseenBadge = me?.wallet?.unseenKudos ?? 0

  const tabs: Array<{
    id: ActiveTab
    label: string
    mobileLabel: string
    badge?: number
  }> = [
    {
      id: 'wall',
      label: t('tabWall'),
      mobileLabel: t('tabWallShort'),
      badge: unseenBadge,
    },
    {
      id: 'leaderboard',
      label: t('tabLeaderboard'),
      mobileLabel: t('tabLeaderboardShort'),
    },
    {
      id: 'mall',
      label: t('tabMall'),
      mobileLabel: t('tabMallShort'),
    },
    {
      id: 'ledger',
      label: t('tabLedger'),
      mobileLabel: t('tabLedgerShort'),
      badge: isAdmin ? pendingBadge : undefined,
    },
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)] text-[var(--text)]">
      {/* 通透无底边顶栏（28x28 #84c56a 图标盒） */}
      <header className="kd-header">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#E56B9A' }}>
              <Award className="h-4 w-4" />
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

        {/* 右侧操作按钮：移动端隐藏次要导出按钮，主按钮精简 */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportExcel()}
            className="hidden h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--block)] px-3 text-xs font-medium whitespace-nowrap text-[var(--text)] transition kd-hover-block disabled:opacity-50 sm:inline-flex md:h-8"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{exporting ? t('exporting') : t('exportExcel')}</span>
          </button>

          <button
            type="button"
            onClick={openSendModal}
            className="inline-flex h-[var(--capsule-height,30px)] shrink-0 items-center justify-center gap-1 rounded-full bg-primary px-3 text-[13px] font-medium whitespace-nowrap text-primary-foreground transition kd-hover-primary sm:px-3.5 md:h-8"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('sendKudos')}</span>
            <span className="sm:hidden">{t('sendKudosShort')}</span>
          </button>
        </div>
      </header>

      {/* 移动端 <768px 一级页签（0 溢出，严格对齐 shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-1.5 text-[12px] transition-all duration-150 ${
                  active
                    ? 'bg-[var(--segment)] font-semibold text-foreground shadow-xs'
                    : 'font-medium text-muted-foreground'
                }`}
              >
                <span className="truncate">{item.mobileLabel}</span>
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
        {tab === 'wall' && (
          <CultureWallView
            currentUser={me?.user ?? null}
            wallet={me?.wallet ?? null}
            badges={badges}
            posts={posts}
            loading={initialLoading}
            badgeFilter={badgeFilter}
            keyword={keyword}
            mineOnly={mineOnly}
            onBadgeFilterChange={setBadgeFilter}
            onKeywordChange={setKeyword}
            onMineOnlyChange={setMineOnly}
            onResetFilters={() => {
              setBadgeFilter('all')
              setKeyword('')
              setMineOnly(false)
            }}
            onPostUpdated={handlePostUpdated}
            onOpenSendModal={openSendModal}
            onGoMall={() => setTab('mall')}
            onGoLedger={() => setTab('ledger')}
            onMarkSeen={() => void handleMarkSeen()}
            canExport={posts.length > 0}
            exporting={exporting}
            onExportExcel={() => void handleExportExcel()}
          />
        )}

        {tab === 'leaderboard' && (
          <Suspense fallback={<TabChunkFallback />}>
            <LeaderboardView
              data={leaderboard}
              badges={badges}
              period={lbPeriod}
              badgeFilter={lbBadge}
              onPeriodChange={setLbPeriod}
              onBadgeFilterChange={setLbBadge}
            />
          </Suspense>
        )}

        {tab === 'mall' && (
          <Suspense fallback={<TabChunkFallback />}>
            <RewardsMallView
              rewards={rewards}
              wallet={me?.wallet ?? null}
              isAdmin={isAdmin}
              onGoLedger={() => setTab('ledger')}
              onChanged={triggerRefresh}
            />
          </Suspense>
        )}

        {tab === 'ledger' && (
          <Suspense fallback={<TabChunkFallback />}>
            <LedgerAdminView
              isAdmin={isAdmin}
              settings={me?.settings ?? null}
              badges={badges}
              onChanged={triggerRefresh}
            />
          </Suspense>
        )}
      </main>

      {/* 按需懒加载发送赞赏弹窗 */}
      {sendMounted && (
        <Suspense fallback={null}>
          <SendKudosModal
            open={sendOpen}
            currentUser={me?.user ?? null}
            wallet={me?.wallet ?? null}
            settings={me?.settings ?? null}
            badges={badges}
            onClose={() => setSendOpen(false)}
            onSent={(post, nextWallet) => {
              setPosts((prev) => [post, ...prev])
              setMe((prev) => (prev ? { ...prev, wallet: nextWallet } : prev))
              triggerRefresh()
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
