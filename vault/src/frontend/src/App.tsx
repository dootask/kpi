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
  KeyRound,
  Lock,
  Plus,
  Search,
  Shield,
  ShieldCheck,
} from 'lucide-react'
import { AppSelect } from '#/components/ui/AppSelect'
import {
  CredentialTypeBadge,
  CredentialTypeIcon,
  ExpiryBadge,
  StrengthBadge,
} from '#/components/VaultBadges'
import {
  type MeResponse,
  fetchItemMetaApi,
  fetchItemsApi,
  fetchMe,
} from '#/lib/api'
import { getAppTokenSafe, showToast } from '#/lib/dootask'
import { useLocale } from '#/lib/i18n'
import type { CredentialMeta, CredentialType } from '#/lib/types'

const AuditLogsView = lazy(() =>
  import('#/components/AuditLogsView').then((m) => ({
    default: m.AuditLogsView,
  })),
)
const VaultSettingsView = lazy(() =>
  import('#/components/VaultSettingsView').then((m) => ({
    default: m.VaultSettingsView,
  })),
)
const CredentialDetailDrawer = lazy(() =>
  import('#/components/CredentialDetailDrawer').then((m) => ({
    default: m.CredentialDetailDrawer,
  })),
)
const CredentialFormDrawer = lazy(() =>
  import('#/components/CredentialFormDrawer').then((m) => ({
    default: m.CredentialFormDrawer,
  })),
)

type TopTab = 'credentials' | 'audit' | 'settings'
type QuickFilter = 'all' | 'totp' | 'expiring'

const TYPE_OPTIONS: Array<CredentialType | 'all'> = [
  'all',
  'login',
  'api_key',
  'server',
  'ssl_cert',
  'secure_note',
]

function consumeInitialDeepLink(): {
  initialTab: TopTab
  initialItemId: string | null
} {
  if (typeof window === 'undefined') {
    return { initialTab: 'credentials', initialItemId: null }
  }
  try {
    const url = new URL(window.location.href)
    const targetTab = url.searchParams.get('tab')
    const targetItemId = url.searchParams.get('itemId')
    if (targetTab || targetItemId) {
      url.searchParams.delete('tab')
      url.searchParams.delete('itemId')
      window.history.replaceState({}, '', url.toString())
    }
    const initialTab: TopTab =
      targetTab === 'audit' || targetTab === 'settings'
        ? targetTab
        : 'credentials'
    return {
      initialTab: targetItemId ? 'credentials' : initialTab,
      initialItemId: targetItemId || null,
    }
  } catch {
    return { initialTab: 'credentials', initialItemId: null }
  }
}

function ContentSkeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      <div className="flex items-center gap-2">
        <div className="h-9 md:h-8 w-20 rounded-lg bg-[var(--fill)] animate-pulse" />
        <div className="h-9 md:h-8 w-28 rounded-lg bg-[var(--fill)] animate-pulse" />
        <div className="h-9 md:h-8 w-24 rounded-lg bg-[var(--fill)] animate-pulse" />
      </div>
      <div className="h-9 md:h-8 w-full rounded-lg bg-[var(--fill)] animate-pulse" />
      <div className="rounded-xl bg-[var(--block)] p-4 space-y-3.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-lg bg-[var(--fill)] animate-pulse shrink-0" />
            <div className="h-4 flex-1 rounded bg-[var(--fill)] animate-pulse" />
            <div className="h-4 w-20 rounded bg-[var(--fill)] animate-pulse shrink-0" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function App() {
  const { t } = useLocale()
  const deepLinkRef = useRef<{
    initialTab: TopTab
    initialItemId: string | null
  } | null>(null)
  if (!deepLinkRef.current) {
    deepLinkRef.current = consumeInitialDeepLink()
  }

  const [tab, setTab] = useState<TopTab>(deepLinkRef.current.initialTab)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [meLoading, setMeLoading] = useState(true)

  // Filters
  const [vaultId, setVaultId] = useState<string>('all')
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all')
  const [typeFilter, setTypeFilter] = useState<CredentialType | 'all'>('all')
  const [keyword, setKeyword] = useState('')

  // Items (SWR: only show initial loading skeleton before first fetch completes)
  const [items, setItems] = useState<Array<CredentialMeta>>([])
  const [counts, setCounts] = useState({ all: 0, totp: 0, expiring: 0 })
  const [itemsLoading, setItemsLoading] = useState(true)
  const hasLoadedItemsRef = useRef(false)
  const skipNextAutoFetchRef = useRef(false)

  // Drawers (lazy chunk mounted only on first interaction, then kept mounted for exit animations)
  const [detailItem, setDetailItem] = useState<CredentialMeta | null>(null)
  const [hasOpenedDetail, setHasOpenedDetail] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [hasOpenedForm, setHasOpenedForm] = useState(false)
  const [editingItem, setEditingItem] = useState<CredentialMeta | null>(null)

  const openDetail = useCallback((item: CredentialMeta) => {
    setHasOpenedDetail(true)
    setDetailItem(item)
  }, [])

  const openForm = useCallback((editing: CredentialMeta | null) => {
    setHasOpenedForm(true)
    setEditingItem(editing)
    setFormOpen(true)
  }, [])

  const loadMe = useCallback(async () => {
    try {
      const data = await fetchMe()
      setMe(data)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setMeLoading(false)
    }
  }, [])

  const loadItems = useCallback(async () => {
    if (!hasLoadedItemsRef.current) {
      setItemsLoading(true)
    }
    try {
      const res = await fetchItemsApi({
        vaultId,
        type: typeFilter,
        filter: quickFilter,
        keyword,
      })
      setItems(res.items)
      setCounts(res.counts)
      hasLoadedItemsRef.current = true
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setItemsLoading(false)
    }
  }, [vaultId, typeFilter, quickFilter, keyword])

  // 消除初始化串行瀑布：拿到 getAppToken() 后，并行发起 /api/me 与首屏凭据列表（及深链详情）请求
  useEffect(() => {
    let cancelled = false
    const targetItemId = deepLinkRef.current?.initialItemId ?? null

    async function bootstrap() {
      const token = await getAppTokenSafe()
      if (cancelled) return

      const [meSettled, itemsSettled, deepItemSettled] =
        await Promise.allSettled([
          fetchMe(token),
          fetchItemsApi(
            { vaultId: 'all', type: 'all', filter: 'all', keyword: '' },
            token,
          ),
          targetItemId
            ? fetchItemMetaApi(targetItemId, token)
            : Promise.resolve(null),
        ])

      if (cancelled) return

      if (itemsSettled.status === 'fulfilled') {
        setItems(itemsSettled.value.items)
        setCounts(itemsSettled.value.counts)
        hasLoadedItemsRef.current = true
        skipNextAutoFetchRef.current = true
        setItemsLoading(false)
      } else {
        setItemsLoading(false)
      }

      if (meSettled.status === 'fulfilled') {
        setMe(meSettled.value)
      } else {
        await showToast('error', (meSettled.reason as Error).message)
      }
      setMeLoading(false)

      if (
        deepItemSettled.status === 'fulfilled' &&
        deepItemSettled.value?.item
      ) {
        setTab('credentials')
        setHasOpenedDetail(true)
        setDetailItem(deepItemSettled.value.item)
      }
    }

    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!me || tab !== 'credentials') return
    if (skipNextAutoFetchRef.current) {
      skipNextAutoFetchRef.current = false
      return
    }
    const delay = hasLoadedItemsRef.current ? 80 : 0
    const timer = window.setTimeout(() => {
      void loadItems()
    }, delay)
    return () => window.clearTimeout(timer)
  }, [me, tab, loadItems])

  const canCreateCredential = useMemo(() => {
    if (!me) return false
    return me.vaults.some((v) => v.myRole === 'editor' || v.myRole === 'admin')
  }, [me])

  const vaults = me?.vaults ?? []

  return (
    <div className="vt-app-shell flex h-full min-h-screen w-full flex-col overflow-x-hidden bg-[var(--canvas)] text-[var(--text)]">
      {/* 沉浸式顶栏：通透无底色无底边，统一分段胶囊轨风格，严格对齐宿主胶囊 */}
      <header className="vt-app-header">
        <div className="flex min-w-0 items-center gap-2">
          <div className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white shadow-xs" style={{ backgroundColor: '#4A586E' }}>
            <Shield className="h-4 w-4" />
          </div>
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
            {t('appTitle')}
          </h1>
        </div>

        {/* 桌面端一级页签（统一灰底白激活分段胶囊轨） */}
        <nav
          aria-label="Primary"
          className="hidden md:ml-4 md:inline-flex items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5"
        >
          {(
            [
              ['credentials', t('tabCredentials'), me?.expiringBadgeCount ?? 0],
              ['audit', t('tabAudit'), 0],
              ['settings', t('tabSettings'), 0],
            ] as const
          ).map(([key, label, badge]) => {
            const active = tab === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`inline-flex items-center justify-center gap-1.5 h-[28px] px-3 rounded-[10px] text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                  active
                    ? 'bg-[var(--segment)] text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>{label}</span>
                {badge > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                    <span>{badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          {canCreateCredential && tab === 'credentials' && (
            <button
              type="button"
              onClick={() => openForm(null)}
              className="inline-flex h-[var(--capsule-height,30px)] items-center justify-center gap-1 rounded-full bg-primary px-3.5 text-[13px] font-medium text-primary-foreground vt-hover-primary transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('newCredential')}</span>
              <span className="sm:hidden">{t('newCredentialShort')}</span>
            </button>
          )}
        </div>
      </header>

      {/* 移动端一级页签（顶栏下方通透紧凑横排分段胶囊轨，零横向溢出） */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="grid grid-cols-3 items-center gap-0.5 rounded-[12px] bg-muted/80 p-0.5">
          {(
            [
              ['credentials', t('tabCredentials'), me?.expiringBadgeCount ?? 0],
              ['audit', t('tabAudit'), 0],
              ['settings', t('tabSettings'), 0],
            ] as const
          ).map(([key, label, badge]) => {
            const active = tab === key
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`inline-flex items-center justify-center gap-1 h-[28px] px-2 rounded-[10px] text-[13px] font-medium transition-all duration-150 whitespace-nowrap min-w-0 ${
                  active
                    ? 'bg-[var(--segment)] text-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="truncate">{label}</span>
                {badge > 0 && (
                  <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--warning-soft)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--warning-text)]">
                    <span>{badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* 主内容区（移动端 pt-0 承接 12px，桌面端 md:pt-4 精确 16px，左右与顶栏对齐） */}
      <main className="w-full flex-1 space-y-3 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {meLoading ? (
          <ContentSkeleton />
        ) : !me ? (
          <div className="rounded-xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
            {t('noVaultAccess')}
          </div>
        ) : tab === 'credentials' ? (
          vaults.length === 0 ? (
            <div className="rounded-xl bg-[var(--block)] p-10 text-center space-y-2">
              <Lock className="mx-auto h-9 w-9 text-[var(--text-3)]" />
              <div className="text-sm font-medium text-[var(--text)]">
                {t('noVaultAccess')}
              </div>
              <p className="text-xs text-[var(--text-3)]">
                {t('noVaultAccessHint')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {/* 保险库切换条 */}
              <div className="vt-no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setVaultId('all')}
                  className={`inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    vaultId === 'all'
                      ? 'bg-[var(--brand)] text-white'
                      : 'bg-[var(--block)] text-[var(--text-2)] vt-hover-block'
                  }`}
                >
                  <span>{t('allVaults')}</span>
                  <span className="opacity-80">
                    {vaults.reduce((sum, v) => sum + v.itemCount, 0)}
                  </span>
                </button>
                {vaults.map((v) => {
                  const active = vaultId === v.id
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setVaultId(v.id)}
                      className={`inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[var(--brand)] text-white'
                          : 'bg-[var(--block)] text-[var(--text-2)] vt-hover-block'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: active ? '#ffffff' : v.color,
                        }}
                      />
                      <span>{v.name}</span>
                      <span className="opacity-80">{v.itemCount}</span>
                    </button>
                  )
                })}
              </div>

              {/* 搜索 + 快捷视图 + 类型筛选 */}
              <div className="flex flex-col gap-2 md:flex-row md:items-center">
                <div className="relative w-full md:flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                    className="vt-input with-icon"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-0.5 rounded-[12px] bg-[var(--fill)] p-0.5 max-w-full overflow-x-auto vt-no-scrollbar">
                    {(
                      [
                        ['all', `${t('filterAll')} (${counts.all})`],
                        ['totp', `${t('filterTotp')} (${counts.totp})`],
                        [
                          'expiring',
                          `${t('filterExpiring')} (${counts.expiring})`,
                        ],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setQuickFilter(k)}
                        className={`inline-flex h-[28px] items-center rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                          quickFilter === k
                            ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                            : 'text-[var(--text-2)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <AppSelect
                    variant="pill"
                    value={typeFilter}
                    onValueChange={(v) =>
                      setTypeFilter(v as CredentialType | 'all')
                    }
                    options={TYPE_OPTIONS.map((opt) => ({
                      value: opt,
                      label: opt === 'all' ? t('allTypes') : t(`type_${opt}`),
                    }))}
                    className="w-auto min-w-[136px] sm:w-44"
                  />
                </div>
              </div>

              {/* 凭据列表：宽屏表格 + 窄屏色块卡片 */}
              {itemsLoading && !hasLoadedItemsRef.current ? (
                <div className="rounded-xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
                  {t('loading')}
                </div>
              ) : items.length === 0 ? (
                <div className="rounded-xl bg-[var(--block)] p-10 text-center space-y-1.5">
                  <KeyRound className="mx-auto h-8 w-8 text-[var(--text-3)]" />
                  <div className="text-sm font-medium text-[var(--text)]">
                    {t('emptyCredentials')}
                  </div>
                  <p className="text-xs text-[var(--text-3)]">
                    {t('emptyCredentialsHint')}
                  </p>
                </div>
              ) : (
                <>
                  {/* 宽屏数据表 */}
                  <div className="hidden overflow-x-auto rounded-xl bg-[var(--block)] md:block">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                          <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                            {t('colTitle')}
                          </th>
                          <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                            {t('colVault')}
                          </th>
                          <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                            {t('colAccount')}
                          </th>
                          <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                            {t('colSecurity')}
                          </th>
                          <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                            {t('colExpiry')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--separator)]">
                        {items.map((item) => (
                          <tr
                            key={item.id}
                            onClick={() => openDetail(item)}
                            className="cursor-pointer vt-hover-block transition-colors"
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] shrink-0">
                                  <CredentialTypeIcon
                                    type={item.type}
                                    className="h-4 w-4"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-medium text-[var(--text)]">
                                    {item.title}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5">
                                    <CredentialTypeBadge type={item.type} />
                                    {item.tags.slice(0, 2).map((tag) => (
                                      <span
                                        key={tag}
                                        className="text-[11px] text-[var(--text-3)]"
                                      >
                                        #{tag}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
                                <span
                                  className="h-2 w-2 rounded-full shrink-0"
                                  style={{ backgroundColor: item.vaultColor }}
                                />
                                {item.vaultName}
                              </span>
                            </td>
                            <td className="px-4 py-3 max-w-[200px]">
                              <div className="truncate font-mono text-xs text-[var(--text-2)]">
                                {item.username ||
                                  (item.host
                                    ? `${item.host}${item.port ? `:${item.port}` : ''}`
                                    : '-')}
                              </div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                {item.hasTotp && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--primary-text)]">
                                    <ShieldCheck className="h-3 w-3" />
                                    2FA
                                  </span>
                                )}
                                <StrengthBadge
                                  strength={item.passwordStrength}
                                />
                              </div>
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <ExpiryBadge
                                status={item.expiryStatus}
                                daysLeft={item.daysLeft}
                                expiresAt={item.expiresAt}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* 窄屏（< 768px）色块卡片，零横向溢出 */}
                  <div className="space-y-2 md:hidden">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => openDetail(item)}
                        className="cursor-pointer rounded-xl bg-[var(--block)] p-3.5 space-y-2 active:bg-[var(--block-hover)]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-[var(--text)] break-words">
                              {item.title}
                            </div>
                            {(item.username || item.host) && (
                              <div className="mt-0.5 truncate font-mono text-xs text-[var(--text-2)]">
                                {item.username ||
                                  `${item.host}${item.port ? `:${item.port}` : ''}`}
                              </div>
                            )}
                          </div>
                          {item.hasTotp && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--primary-text)] shrink-0">
                              <ShieldCheck className="h-3 w-3" />
                              2FA
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <CredentialTypeBadge type={item.type} />
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]">
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: item.vaultColor }}
                            />
                            {item.vaultName}
                          </span>
                          <ExpiryBadge
                            status={item.expiryStatus}
                            daysLeft={item.daysLeft}
                            expiresAt={item.expiresAt}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )
        ) : tab === 'audit' ? (
          <Suspense
            fallback={
              <div className="rounded-xl bg-[var(--block)] p-8 text-center text-sm text-[var(--text-3)]">
                {t('loading')}
              </div>
            }
          >
            <AuditLogsView vaults={vaults} canViewAudit={me.canViewAudit} />
          </Suspense>
        ) : (
          <Suspense
            fallback={
              <div className="rounded-xl bg-[var(--block)] p-8 text-center text-sm text-[var(--text-3)]">
                {t('loading')}
              </div>
            }
          >
            <VaultSettingsView
              vaults={vaults}
              isGlobalAdmin={me.user.isGlobalAdmin}
              botReady={me.botReady}
              encryptionSource={me.encryption.source}
              expiringBadgeCount={me.expiringBadgeCount}
              onVaultsChanged={(next) => {
                setMe((prev) => (prev ? { ...prev, vaults: next } : prev))
                void loadItems()
              }}
            />
          </Suspense>
        )}
      </main>

      {/* 凭据详情抽屉（按需懒加载，首次打开后保留以支持平滑退场动效） */}
      {hasOpenedDetail && (
        <Suspense fallback={null}>
          <CredentialDetailDrawer
            item={detailItem}
            onClose={() => setDetailItem(null)}
            onEdit={(item) => {
              setDetailItem(null)
              openForm(item)
            }}
            onDeleted={() => {
              setDetailItem(null)
              void loadItems()
              void loadMe()
            }}
          />
        </Suspense>
      )}

      {/* 新建/编辑凭据抽屉（按需懒加载，首次打开后保留以支持平滑退场动效） */}
      {hasOpenedForm && (
        <Suspense fallback={null}>
          <CredentialFormDrawer
            open={formOpen}
            vaults={vaults}
            editing={editingItem}
            defaultVaultId={vaultId !== 'all' ? vaultId : undefined}
            onClose={() => setFormOpen(false)}
            onSaved={(saved) => {
              setFormOpen(false)
              setEditingItem(null)
              openDetail(saved)
              void loadItems()
              void loadMe()
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
