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
  Check,
  CheckCircle2,
  Clock,
  Filter,
  Eye,
  Globe,
  Megaphone,
  MessageSquare,
  Pin,
  Plus,
  Search,
  Users,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { announcementsApi } from '@/lib/api'
import { getAppTokenSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  Announcement,
  AnnouncementListItem,
  AuthUser,
  Category,
  DepartmentLite,
  PluginSettings,
} from '@/lib/types'

const AnnouncementDetailDrawer = lazy(() =>
  import('@/components/AnnouncementDetailDrawer').then((m) => ({
    default: m.AnnouncementDetailDrawer,
  })),
)
const AnnouncementEditorDrawer = lazy(() =>
  import('@/components/AnnouncementEditorDrawer').then((m) => ({
    default: m.AnnouncementEditorDrawer,
  })),
)
const ShareModal = lazy(() =>
  import('@/components/ShareModal').then((m) => ({
    default: m.ShareModal,
  })),
)
const SettingsPanel = lazy(() =>
  import('@/components/SettingsPanel').then((m) => ({
    default: m.SettingsPanel,
  })),
)

type MainTab = 'board' | 'mine' | 'settings'

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function AnnouncementsWorkbench() {
  const { t } = useI18n()

  const [activeTab, setActiveTab] = useState<MainTab>('board')
  const [user, setUser] = useState<AuthUser | null>(null)
  const [unreadRequiredCount, setUnreadRequiredCount] = useState(0)
  const [categories, setCategories] = useState<Array<Category>>([])
  const [departments, setDepartments] = useState<Array<DepartmentLite>>([])
  const [settings, setSettings] = useState<PluginSettings>({
    nudgeCooldownMinutes: 30,
    defaultWatermark: false,
    defaultCommentsEnabled: true,
  })

  const [items, setItems] = useState<Array<AnnouncementListItem>>([])
  const [loading, setLoading] = useState(true)
  const [hasLoaded, setHasLoaded] = useState(false)
  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [keyword, setKeyword] = useState('')
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)

  // Drawers & Modals (lazy-mounted on first activation to keep first-screen bundle lean while preserving exit transitions)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [detailActivated, setDetailActivated] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editorActivated, setEditorActivated] = useState(false)
  const [editingAnnouncement, setEditingAnnouncement] =
    useState<Announcement | null>(null)
  const [shareAnnouncement, setShareAnnouncement] =
    useState<Announcement | null>(null)
  const [shareActivated, setShareActivated] = useState(false)

  const listReqSeqRef = useRef(0)
  const didInitFilterRef = useRef(false)
  const prevKeywordRef = useRef(keyword)
  const departmentsLoadedRef = useRef(false)

  const openDetail = useCallback((id: string) => {
    setDetailActivated(true)
    setDetailId(id)
  }, [])

  const openEditor = useCallback((ann: Announcement | null) => {
    setEditorActivated(true)
    setEditingAnnouncement(ann)
    setEditorOpen(true)
  }, [])

  const openShare = useCallback((ann: Announcement) => {
    setShareActivated(true)
    setShareAnnouncement(ann)
  }, [])

  // 消费机器人卡片或联邦搜索深链 ?announcementId=... / ?announcement_id=... 并清理 URL 参数
  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const targetId =
      url.searchParams.get('announcementId') ||
      url.searchParams.get('announcement_id')
    if (targetId) {
      openDetail(targetId)
      url.searchParams.delete('announcementId')
      url.searchParams.delete('announcement_id')
      window.history.replaceState(null, '', url.pathname + url.search + url.hash)
    }
  }, [openDetail])

  // 启动去瀑布流：获取一次 appToken 后并行拉取 /api/me、分类与首屏公告列表
  useEffect(() => {
    let cancelled = false
    async function boot() {
      const seq = ++listReqSeqRef.current
      try {
        await getAppTokenSafe()
        const [meRes, catRes, listRes] = await Promise.all([
          announcementsApi.getMe(),
          announcementsApi.listCategories(),
          announcementsApi.listAnnouncements({
            tab: 'board',
            status: 'all',
            categoryId: 'all',
            keyword: '',
          }),
        ])
        if (cancelled) return
        setUser(meRes.user)
        setSettings(meRes.settings)
        setCategories(catRes.categories)
        if (listReqSeqRef.current === seq) {
          setItems(listRes.items)
          setUnreadRequiredCount(listRes.unreadRequiredCount)
          setHasLoaded(true)
          setLoading(false)
        } else {
          setUnreadRequiredCount(meRes.unreadRequiredCount)
        }
      } catch (e) {
        if (!cancelled) {
          setLoading(false)
          await showToast('error', (e as Error).message)
        }
      }
    }
    void boot()
    return () => {
      cancelled = true
    }
  }, [])

  // 仅在首次打开编辑器时按需加载组织部门列表，避免首屏多余请求
  useEffect(() => {
    if (!editorOpen || departmentsLoadedRef.current) return
    departmentsLoadedRef.current = true
    announcementsApi
      .listDepartments()
      .then((res) => setDepartments(res.departments))
      .catch(() => {
        departmentsLoadedRef.current = false
      })
  }, [editorOpen])

  const loadList = useCallback(async () => {
    if (activeTab === 'settings') return
    const seq = ++listReqSeqRef.current
    setLoading(true)
    try {
      const res = await announcementsApi.listAnnouncements({
        tab: activeTab === 'mine' ? 'mine' : 'board',
        status: statusFilter,
        categoryId: categoryFilter,
        keyword,
      })
      if (listReqSeqRef.current !== seq) return
      setItems(res.items)
      setUnreadRequiredCount(res.unreadRequiredCount)
      setHasLoaded(true)
    } catch (e) {
      if (listReqSeqRef.current === seq) {
        await showToast('error', (e as Error).message)
      }
    } finally {
      if (listReqSeqRef.current === seq) {
        setLoading(false)
      }
    }
  }, [activeTab, statusFilter, categoryFilter, keyword])

  useEffect(() => {
    if (!didInitFilterRef.current) {
      didInitFilterRef.current = true
      prevKeywordRef.current = keyword
      return
    }
    const keywordChanged = prevKeywordRef.current !== keyword
    prevKeywordRef.current = keyword
    if (activeTab === 'settings') return
    if (!keywordChanged) {
      void loadList()
      return
    }
    const timer = setTimeout(() => {
      void loadList()
    }, 150)
    return () => clearTimeout(timer)
  }, [activeTab, loadList, keyword])

  const activeFilterCount = useMemo(() => {
    let c = 0
    if (statusFilter !== 'all') c += 1
    if (categoryFilter !== 'all') c += 1
    if (keyword.trim()) c += 1
    return c
  }, [statusFilter, categoryFilter, keyword])

  const statusPills = useMemo(
    () => [
      { id: 'all', label: t.statusAll },
      {
        id: 'unread_required',
        label: t.statusUnreadRequired,
        badge: unreadRequiredCount,
      },
      { id: 'published', label: t.statusPublished },
      { id: 'scheduled', label: t.statusScheduled },
      { id: 'draft', label: t.statusDraft },
      { id: 'expired', label: t.statusExpired },
    ],
    [t, unreadRequiredCount],
  )

  const statusLabel = (s: string) => {
    switch (s) {
      case 'published':
        return {
          text: t.statusPublished,
          cls: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
        }
      case 'scheduled':
        return {
          text: t.statusScheduled,
          cls: 'bg-[var(--info-soft)] text-[var(--info-text)]',
        }
      case 'draft':
        return {
          text: t.statusDraft,
          cls: 'bg-[var(--fill)] text-[var(--text-2)]',
        }
      case 'expired':
        return {
          text: t.statusExpired,
          cls: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
        }
      case 'revoked':
        return {
          text: t.statusRevoked,
          cls: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
        }
      case 'archived':
        return {
          text: t.statusArchived,
          cls: 'bg-[var(--fill)] text-[var(--text-3)]',
        }
      default:
        return { text: s, cls: 'bg-[var(--fill)] text-[var(--text-2)]' }
    }
  }

  const scopeLabel = (item: AnnouncementListItem) => {
    if (item.scopeType === 'all') return t.scopeAll
    if (item.scopeType === 'departments') {
      const names = item.scopeDepartmentNames.slice(0, 2).join('、')
      return names
        ? `${names}${item.scopeDepartmentNames.length > 2 ? '…' : ''}`
        : t.scopeDepartments
    }
    return `${t.scopeUsers} (${item.scopeUserIds.length})`
  }

  return (
    <div className="min-h-screen w-full flex flex-col bg-transparent text-[var(--text)] overflow-x-hidden">
      {/* Immersive Transparent Borderless Top Bar aligned to host capsule */}
      <header className="ann-app-header bg-transparent">
        <div className="flex min-w-0 items-center gap-2">
          <div className="h-7 w-7 rounded-lg text-white inline-flex items-center justify-center shrink-0 shadow-xs" style={{ backgroundColor: '#F06866' }}>
            <Megaphone className="w-4 h-4" />
          </div>
          <h1 className="text-[15px] font-semibold tracking-tight text-foreground truncate">
            {t.appTitle}
          </h1>
        </div>

        {/* Desktop Segmented Pill Tabs */}
        <nav className="hidden md:inline-flex items-center gap-0.5 ml-3 rounded-[12px] bg-muted/80 p-0.5">
          {(
            [
              { id: 'board', label: t.tabBoard },
              { id: 'mine', label: t.tabMine },
              { id: 'settings', label: t.tabSettings },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center justify-center gap-1.5 h-[28px] px-3 rounded-[10px] text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-[var(--segment)] text-foreground shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span>{tab.label}</span>
              {tab.id === 'board' && unreadRequiredCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--danger)] text-white text-[11px] font-semibold leading-none tabular-nums shrink-0">
                  <span>{unreadRequiredCount}</span>
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="flex-1" />

        {/* Desktop Search Pill */}
        {activeTab !== 'settings' && (
          <div className="hidden lg:block relative w-56">
            <Search className="w-3.5 h-3.5 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="ann-input with-icon !h-8 !rounded-full text-xs"
            />
          </div>
        )}

        <button
          type="button"
          onClick={() => openEditor(null)}
          className="h-[var(--capsule-height,30px)] md:h-8 px-3.5 rounded-full bg-primary text-primary-foreground text-[13px] font-medium inline-flex items-center justify-center gap-1.5 shrink-0 ann-hover-primary whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>{t.newAnnouncement}</span>
        </button>
      </header>

      {/* Mobile Tabs Row */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="w-full flex items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {(
            [
              { id: 'board', label: t.tabBoard },
              { id: 'mine', label: t.tabMine },
              { id: 'settings', label: t.tabSettings },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 h-[28px] px-2 rounded-[10px] text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-[var(--segment)] text-foreground shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <span className="truncate">{tab.label}</span>
              {tab.id === 'board' && unreadRequiredCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--danger)] text-white text-[11px] font-semibold leading-none tabular-nums shrink-0">
                  <span>{unreadRequiredCount}</span>
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content: mobile pt-0 (12px from header/tabs), desktop md:pt-4 (16px from header.bottom) */}
      <main className="flex-1 w-full flex flex-col gap-3 px-4 pt-0 pb-6 md:px-6 md:pt-4 ann-safe-bottom">
        {activeTab === 'settings' ? (
          <Suspense
            fallback={
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3 animate-pulse">
                  <div className="h-4 bg-[var(--fill)] rounded w-28" />
                  <div className="h-9 bg-[var(--fill)] rounded w-full" />
                  <div className="h-9 bg-[var(--fill)] rounded w-full" />
                </div>
                <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3 animate-pulse">
                  <div className="h-4 bg-[var(--fill)] rounded w-28" />
                  <div className="h-9 bg-[var(--fill)] rounded w-36" />
                  <div className="h-9 bg-[var(--fill)] rounded w-full" />
                </div>
              </div>
            }
          >
            <SettingsPanel
              user={user}
              categories={categories}
              onCategoriesChange={setCategories}
              settings={settings}
              onSettingsChange={setSettings}
            />
          </Suspense>
        ) : (
          <>
            {/* Mobile & Tablet Search + Filter Bar (< 1024px) */}
            <div className="flex flex-col md:flex-row md:items-center gap-2 lg:hidden">
              <div className="relative w-full md:flex-1 min-w-0">
                <Search className="w-4 h-4 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="ann-input with-icon !h-9 md:!h-8 text-sm md:text-[13px]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {unreadRequiredCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter((prev) =>
                        prev === 'unread_required' ? 'all' : 'unread_required',
                      )
                      setMobileFilterOpen(false)
                    }}
                    className={`h-9 md:h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                      statusFilter === 'unread_required'
                        ? 'bg-[var(--brand)] text-white'
                        : 'bg-[var(--block)] text-[var(--text)]'
                    }`}
                  >
                    <span>{t.statusUnreadRequired}</span>
                    <span
                      className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold leading-none tabular-nums shrink-0 ${
                        statusFilter === 'unread_required'
                          ? 'bg-white/25 text-white'
                          : 'bg-[var(--danger)] text-white'
                      }`}
                    >
                      <span>{unreadRequiredCount}</span>
                    </span>
                  </button>
                )}

                <AppSelect
                  variant="pill"
                  value={categoryFilter}
                  onValueChange={(val) => {
                    setCategoryFilter(val)
                    setMobileFilterOpen(false)
                  }}
                  options={[
                    { value: 'all', label: t.allCategories },
                    ...categories.map((cat) => ({
                      value: cat.id,
                      label: cat.name,
                    })),
                  ]}
                  aria-label={t.allCategories}
                  className="bg-[var(--block)]"
                />

                <button
                  type="button"
                  onClick={() => setMobileFilterOpen((v) => !v)}
                  className={`h-9 md:h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    mobileFilterOpen || statusFilter !== 'all'
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--block)] text-[var(--text-2)]'
                  }`}
                >
                  <Filter className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.filterBtn}</span>
                  {activeFilterCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand)] text-white text-[11px] font-semibold leading-none tabular-nums shrink-0">
                      <span>{activeFilterCount}</span>
                    </span>
                  )}
                </button>

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all')
                      setCategoryFilter('all')
                      setKeyword('')
                      setMobileFilterOpen(false)
                    }}
                    className="h-9 md:h-8 px-3 rounded-full text-xs font-medium text-[var(--primary-text)] bg-[var(--block)] ann-hover-fill whitespace-nowrap shrink-0"
                  >
                    {t.resetFilter}
                  </button>
                )}
              </div>
            </div>

            {/* Filter Strip */}
            <div
              className={`${
                mobileFilterOpen ? 'flex' : 'hidden lg:flex'
              } flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] p-3`}
            >
              <div className="flex flex-wrap items-center gap-2">
                {statusPills.map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(pill.id)
                      setMobileFilterOpen(false)
                    }}
                    className={`h-9 md:h-8 px-3 rounded-full text-xs font-medium transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                      statusFilter === pill.id
                        ? 'bg-[var(--brand)] text-white'
                        : 'bg-[var(--fill)] text-[var(--text-2)] ann-hover-fill'
                    }`}
                  >
                    <span>{pill.label}</span>
                    {pill.badge !== undefined && pill.badge > 0 && (
                      <span
                        className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold leading-none tabular-nums shrink-0 ${
                          statusFilter === pill.id
                            ? 'bg-white/25 text-white'
                            : 'bg-[var(--danger)] text-white'
                        }`}
                      >
                        <span>{pill.badge}</span>
                      </span>
                    )}
                  </button>
                ))}
              </div>

              <div className="hidden lg:flex items-center gap-2 shrink-0">
                <AppSelect
                  variant="pill"
                  value={categoryFilter}
                  onValueChange={(val) => {
                    setCategoryFilter(val)
                    setMobileFilterOpen(false)
                  }}
                  options={[
                    { value: 'all', label: t.allCategories },
                    ...categories.map((cat) => ({
                      value: cat.id,
                      label: cat.name,
                    })),
                  ]}
                  aria-label={t.allCategories}
                />

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter('all')
                      setCategoryFilter('all')
                      setKeyword('')
                      setMobileFilterOpen(false)
                    }}
                    className="h-8 px-3 rounded-full text-xs font-medium text-[var(--primary-text)] ann-hover-fill whitespace-nowrap shrink-0"
                  >
                    {t.resetFilter}
                  </button>
                )}
              </div>
            </div>

            {/* Announcement Feed: SWR keeps previous list during tab/filter switch (zero skeleton flicker) */}
            {loading && !hasLoaded ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="rounded-2xl bg-[var(--block)] p-4 space-y-2 animate-pulse"
                  >
                    <div className="h-5 bg-[var(--fill)] rounded w-1/2" />
                    <div className="h-3.5 bg-[var(--fill)] rounded w-3/4" />
                    <div className="h-3 bg-[var(--fill)] rounded w-1/4" />
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="rounded-2xl bg-[var(--block)] py-14 px-6 text-center space-y-2">
                <Megaphone className="w-10 h-10 text-[var(--text-3)] mx-auto" />
                <div className="text-sm font-semibold">{t.emptyTitle}</div>
                <p className="text-xs text-[var(--text-2)]">{t.emptyDesc}</p>
              </div>
            ) : (
              <div
                className={`transition-opacity duration-150 ${
                  loading ? 'opacity-70' : 'opacity-100'
                }`}
              >
                {/* Desktop List (>= 768px) */}
                <div className="hidden md:block rounded-2xl bg-[var(--block)] overflow-hidden divide-y divide-[var(--separator)]">
                  {items.map((item) => {
                    const st = statusLabel(item.status)
                    const needsAck =
                      item.status === 'published' &&
                      item.requireAck &&
                      !item.myReceipt.ackedAt
                    const isAcked =
                      item.requireAck && Boolean(item.myReceipt.ackedAt)
                    const hasLeftTags =
                      item.isPinned ||
                      Boolean(item.categoryName) ||
                      item.status !== 'published' ||
                      item.publicEnabled
                    return (
                      <div
                        key={item.id}
                        onClick={() => openDetail(item.id)}
                        className="px-5 py-4 cursor-pointer ann-hover-fill transition-colors flex items-start justify-between gap-4"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          {hasLeftTags && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {item.isPinned && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--warning-soft)] text-[var(--warning-text)] text-[11px] font-medium">
                                  <Pin className="w-3 h-3" />
                                  {t.pinned}
                                </span>
                              )}
                              {item.categoryName && (
                                <span
                                  className="ann-cat-tag px-1.5 py-0.5 rounded text-[11px] font-medium whitespace-nowrap"
                                  style={
                                    item.categoryColor
                                      ? ({
                                          '--cat-color': item.categoryColor,
                                        } as React.CSSProperties)
                                      : undefined
                                  }
                                >
                                  {item.categoryName}
                                </span>
                              )}
                              {item.status !== 'published' && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${st.cls}`}
                                >
                                  {st.text}
                                </span>
                              )}
                              {item.publicEnabled && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--info-soft)] text-[var(--info-text)] text-[11px] font-medium">
                                  <Globe className="w-3 h-3" />
                                  {t.publicBadge}
                                </span>
                              )}
                            </div>
                          )}

                          <h3 className="text-[15px] font-semibold leading-snug truncate">
                            {item.title}
                          </h3>

                          {item.summary && (
                            <p className="text-xs text-[var(--text-2)] line-clamp-2 leading-relaxed">
                              {item.summary}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[var(--text-3)] pt-0.5">
                            <span>{item.authorName}</span>
                            <span className="inline-flex items-center gap-1">
                              <Users className="w-3 h-3" />
                              {scopeLabel(item)}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatShortDate(
                                item.publishedAt ||
                                  item.scheduledAt ||
                                  item.createdAt,
                              )}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col items-end justify-between self-stretch gap-2 shrink-0 text-xs text-[var(--text-3)]">
                          <div>
                            {needsAck ? (
                              <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-[var(--danger)] text-white text-[11px] font-semibold leading-none tracking-wide shadow-[0_1px_2px_rgba(240,74,74,0.28)] whitespace-nowrap shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0" />
                                {t.unreadAck}
                              </span>
                            ) : isAcked ? (
                              <span className="inline-flex items-center gap-1 h-6 px-2.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary-text)] text-[11px] font-medium leading-none whitespace-nowrap shrink-0">
                                <Check className="w-3 h-3 shrink-0" />
                                {t.acked}
                              </span>
                            ) : null}
                          </div>

                          <div className="flex items-center gap-3 mt-auto">
                            <span className="inline-flex items-center gap-1">
                              <Eye className="w-3.5 h-3.5" />
                              {item.viewCount}
                            </span>
                            {item.requireAck && (
                              <span className="inline-flex items-center gap-1 text-[var(--primary-text)] font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {item.stats.ackedCount}/
                                {item.stats.targetCount || item.stats.readCount}
                              </span>
                            )}
                            {item.commentsEnabled && (
                              <span className="inline-flex items-center gap-1">
                                <MessageSquare className="w-3.5 h-3.5" />
                                {item.stats.commentCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Mobile Color-Block Cards (< 768px, zero horizontal overflow) */}
                <div className="md:hidden space-y-2.5">
                  {items.map((item) => {
                    const st = statusLabel(item.status)
                    const needsAck =
                      item.status === 'published' &&
                      item.requireAck &&
                      !item.myReceipt.ackedAt
                    const isAcked =
                      item.requireAck && Boolean(item.myReceipt.ackedAt)
                    const hasTopRow =
                      item.isPinned ||
                      Boolean(item.categoryName) ||
                      item.status !== 'published' ||
                      item.publicEnabled ||
                      needsAck ||
                      isAcked
                    return (
                      <div
                        key={item.id}
                        onClick={() => openDetail(item.id)}
                        className="rounded-2xl bg-[var(--block)] p-4 space-y-2 active:opacity-90"
                      >
                        {hasTopRow && (
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                              {item.isPinned && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--warning-soft)] text-[var(--warning-text)] text-[11px] font-medium">
                                  <Pin className="w-3 h-3" />
                                  {t.pinned}
                                </span>
                              )}
                              {item.categoryName && (
                                <span
                                  className="ann-cat-tag px-1.5 py-0.5 rounded text-[11px] font-medium whitespace-nowrap"
                                  style={
                                    item.categoryColor
                                      ? ({
                                          '--cat-color': item.categoryColor,
                                        } as React.CSSProperties)
                                      : undefined
                                  }
                                >
                                  {item.categoryName}
                                </span>
                              )}
                              {item.status !== 'published' && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${st.cls}`}
                                >
                                  {st.text}
                                </span>
                              )}
                              {item.publicEnabled && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--info-soft)] text-[var(--info-text)] text-[11px] font-medium">
                                  <Globe className="w-3 h-3" />
                                  {t.publicBadge}
                                </span>
                              )}
                            </div>

                            {needsAck ? (
                              <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-[var(--danger)] text-white text-[11px] font-semibold leading-none tracking-wide shadow-[0_1px_2px_rgba(240,74,74,0.28)] whitespace-nowrap shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0" />
                                {t.unreadAck}
                              </span>
                            ) : isAcked ? (
                              <span className="inline-flex items-center gap-1 h-6 px-2.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary-text)] text-[11px] font-medium leading-none whitespace-nowrap shrink-0">
                                <Check className="w-3 h-3 shrink-0" />
                                {t.acked}
                              </span>
                            ) : null}
                          </div>
                        )}

                        <h3 className="text-[15px] font-semibold leading-snug break-words">
                          {item.title}
                        </h3>

                        {item.summary && (
                          <p className="text-xs text-[var(--text-2)] line-clamp-2 leading-relaxed break-words">
                            {item.summary}
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-3)] pt-1">
                          <span className="truncate">
                            {item.authorName} ·{' '}
                            {formatShortDate(
                              item.publishedAt ||
                                item.scheduledAt ||
                                item.createdAt,
                            )}
                          </span>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="inline-flex items-center gap-0.5">
                              <Eye className="w-3 h-3" />
                              {item.viewCount}
                            </span>
                            {item.requireAck && (
                              <span className="inline-flex items-center gap-0.5 text-[var(--primary-text)]">
                                <CheckCircle2 className="w-3 h-3" />
                                {item.stats.ackedCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Lazy-loaded Drawers & Modals (activated on first open, kept mounted for exit transitions) */}
      {detailActivated && (
        <Suspense fallback={null}>
          <AnnouncementDetailDrawer
            announcementId={detailId}
            currentUser={user}
            onClose={() => setDetailId(null)}
            onEdit={(ann) => {
              setDetailId(null)
              openEditor(ann)
            }}
            onShare={(ann) => openShare(ann)}
            onChanged={(nextUnread) => {
              if (typeof nextUnread === 'number') {
                setUnreadRequiredCount(nextUnread)
              }
              void loadList()
            }}
          />
        </Suspense>
      )}

      {editorActivated && (
        <Suspense fallback={null}>
          <AnnouncementEditorDrawer
            open={editorOpen}
            editing={editingAnnouncement}
            categories={categories}
            departments={departments}
            settings={settings}
            onClose={() => setEditorOpen(false)}
            onSaved={(saved) => {
              setEditorOpen(false)
              setEditingAnnouncement(null)
              void loadList()
              openDetail(saved.id)
            }}
          />
        </Suspense>
      )}

      {shareActivated && (
        <Suspense fallback={null}>
          <ShareModal
            open={Boolean(shareAnnouncement)}
            announcement={shareAnnouncement}
            onClose={() => setShareAnnouncement(null)}
            onUpdated={(updated) => {
              setShareAnnouncement(updated)
              void loadList()
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
