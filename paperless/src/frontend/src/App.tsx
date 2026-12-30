import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import {
  BarChart3,
  CalendarClock,
  FolderArchive,
  Inbox,
  KeyRound,
  Plus,
} from 'lucide-react'
import { PrintModal, type PrintPayload } from '@/components/PrintModal'
import { api } from '@/lib/api'
import { showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { InboxTab } from '@/pages/InboxTab'
import { InsightsSettingsTab } from '@/pages/InsightsSettingsTab'
import { LoansTab } from '@/pages/LoansTab'
import { PublicSharePage } from '@/pages/PublicSharePage'
import { RenewalsTab } from '@/pages/RenewalsTab'
import { VaultTab } from '@/pages/VaultTab'
import type {
  DashboardStats,
  DocumentItem,
  Fond,
  SavedView,
  Tag,
  Template,
  UserProfile,
} from '@/lib/types'

const CatalogDrawer = lazy(() =>
  import('@/components/CatalogDrawer').then((m) => ({
    default: m.CatalogDrawer,
  })),
)
const DocumentDetailDrawer = lazy(() =>
  import('@/components/DocumentDetailDrawer').then((m) => ({
    default: m.DocumentDetailDrawer,
  })),
)
const RenewalDrawer = lazy(() =>
  import('@/components/RenewalDrawer').then((m) => ({
    default: m.RenewalDrawer,
  })),
)
const LoanGrantDrawer = lazy(() =>
  import('@/components/LoanGrantDrawer').then((m) => ({
    default: m.LoanGrantDrawer,
  })),
)
const ShareBundleDrawer = lazy(() =>
  import('@/components/ShareBundleDrawer').then((m) => ({
    default: m.ShareBundleDrawer,
  })),
)

type MainTab = 'inbox' | 'vault' | 'renewals' | 'loans' | 'insights'

function parsePublicShareToken(): string | null {
  if (typeof window === 'undefined') return null
  const p = window.location.pathname
  const m = p.match(/\/public\/share\/([^/]+)/)
  if (m && m[1]) return decodeURIComponent(m[1])
  const qp = new URLSearchParams(window.location.search).get('share')
  return qp ? qp.trim() : null
}

export default function App() {
  const publicToken = parsePublicShareToken()
  if (publicToken) {
    return <PublicSharePage token={publicToken} />
  }
  return <VaultWorkspace />
}

function VaultWorkspace() {
  const { t } = useI18n()
  const { status: hostStatus, hosted } = useHost()

  const [tab, setTab] = useState<MainTab>('vault')
  const [user, setUser] = useState<UserProfile | null>(null)
  const [fonds, setFonds] = useState<Fond[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [savedViews, setSavedViews] = useState<SavedView[]>([])
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [allDocs, setAllDocs] = useState<DocumentItem[]>([])
  const [refreshNonce, setRefreshNonce] = useState(0)

  // Drawers & Modals (each lazy drawer mounted in its own independent <Suspense>)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [catalogMode, setCatalogMode] = useState<'catalog' | 'csv'>('catalog')
  const [editingDoc, setEditingDoc] = useState<DocumentItem | null>(null)

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailDocId, setDetailDocId] = useState<string | null>(null)
  const [detailTab, setDetailTab] = useState<
    'overview' | 'pages' | 'history' | 'governance'
  >('overview')
  const [detailPageNo, setDetailPageNo] = useState<number>(1)

  const [renewalOpen, setRenewalOpen] = useState(false)
  const [renewalDoc, setRenewalDoc] = useState<DocumentItem | null>(null)

  const [loanOpen, setLoanOpen] = useState(false)
  const [loanMode, setLoanMode] = useState<'physical' | 'electronic'>('physical')
  const [loanDoc, setLoanDoc] = useState<DocumentItem | null>(null)

  const [shareOpen, setShareOpen] = useState(false)
  const [shareMode, setShareMode] = useState<'share' | 'bundle'>('share')
  const [shareDoc, setShareDoc] = useState<DocumentItem | null>(null)

  const [printPayload, setPrintPayload] = useState<PrintPayload>(null)

  const loadWorkspace = useCallback(async () => {
    try {
      const [meRes, dashRes, docsRes, tagsRes, viewsRes] = await Promise.all([
        api.getMe(),
        api.getDashboard(),
        api.listDocuments({ page_size: 200 }),
        api.listTags(),
        api.listSavedViews(),
      ])
      setUser(meRes.user)
      setFonds(meRes.fonds ?? [])
      setTemplates(meRes.templates ?? [])
      setStats(dashRes)
      setAllDocs(docsRes.documents ?? [])
      setTags(tagsRes.tags ?? [])
      setSavedViews(viewsRes.views ?? [])
    } catch (err) {
      if (hosted) {
        void showToast('error', (err as Error).message)
      }
    }
  }, [hosted])

  useEffect(() => {
    if (hostStatus === 'loading') return
    void loadWorkspace()
  }, [hostStatus, loadWorkspace, refreshNonce])

  // Deep-link support (?doc_id=<id>&tab=pages&page=2 or legacy ?doc=<id>)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    const docParam = sp.get('doc_id') || sp.get('doc')
    if (docParam) {
      const rawTab = sp.get('tab')
      const validTab =
        rawTab === 'pages' || rawTab === 'history' || rawTab === 'governance'
          ? rawTab
          : 'overview'
      const rawPage = Number(sp.get('page'))
      const validPage = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1
      setDetailDocId(docParam)
      setDetailTab(validTab)
      setDetailPageNo(validPage)
      setDetailOpen(true)
      sp.delete('doc_id')
      sp.delete('doc')
      sp.delete('tab')
      sp.delete('page')
      const nextQs = sp.toString()
      const nextUrl = nextQs
        ? `${window.location.pathname}?${nextQs}`
        : window.location.pathname
      window.history.replaceState({}, '', nextUrl)
    }
  }, [])

  const bumpRefresh = () => setRefreshNonce((n) => n + 1)

  const openDetail = (
    docId: string,
    sub: 'overview' | 'pages' | 'history' | 'governance' = 'overview',
    pageNo = 1,
  ) => {
    setDetailDocId(docId)
    setDetailTab(sub)
    setDetailPageNo(pageNo)
    setDetailOpen(true)
  }

  const openCatalog = (
    doc: DocumentItem | null,
    mode: 'catalog' | 'csv' = 'catalog',
  ) => {
    setEditingDoc(doc)
    setCatalogMode(mode)
    setCatalogOpen(true)
  }

  const openRenewal = (doc: DocumentItem) => {
    setRenewalDoc(doc)
    setRenewalOpen(true)
  }

  const openLoan = (doc: DocumentItem | null, mode: 'physical' | 'electronic') => {
    setLoanDoc(doc)
    setLoanMode(mode)
    setLoanOpen(true)
  }

  const openShare = (doc: DocumentItem) => {
    setShareDoc(doc)
    setShareMode('share')
    setShareOpen(true)
  }

  const openBundle = () => {
    setShareDoc(null)
    setShareMode('bundle')
    setShareOpen(true)
  }

  const tabs: Array<{
    key: MainTab
    label: string
    icon: typeof Inbox
    badge?: number
    dangerBadge?: boolean
  }> = [
    {
      key: 'inbox',
      label: t('tabInbox'),
      icon: Inbox,
      badge:
        (stats?.inbox_count ?? 0) + (stats?.pending_review_count ?? 0) ||
        undefined,
    },
    { key: 'vault', label: t('tabVault'), icon: FolderArchive },
    {
      key: 'renewals',
      label: t('tabRenewals'),
      icon: CalendarClock,
      badge:
        (stats?.expired_count ?? 0) + (stats?.expiring_30_days ?? 0) ||
        undefined,
      dangerBadge: (stats?.expired_count ?? 0) > 0,
    },
    {
      key: 'loans',
      label: t('tabLoans'),
      icon: KeyRound,
      badge: stats?.checked_out_count || undefined,
    },
    { key: 'insights', label: t('tabInsights'), icon: BarChart3 },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent text-[var(--text)]">
      {/* Full-Width Transparent Header aligned with Host Capsule */}
      <header className="pl-app-header">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#2563eb] text-white">
            <FolderArchive className="h-4 w-4" />
          </div>
          <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
            {t('appName')}
          </span>
        </div>

        {/* Desktop Segmented Navigation (32px outer = 28px item + 2*2px padding, concentric 12/10 radius) */}
        <nav
          aria-label="Primary"
          className="hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 md:inline-flex"
        >
          {tabs.map((item) => {
            const Icon = item.icon
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 text-xs font-medium transition-colors select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                      item.dangerBadge
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Right Header CTA aligned with capsule height */}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => openCatalog(null, 'catalog')}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors pl-hover-primary whitespace-nowrap select-none"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="leading-none">{t('newDoc')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs Strip (< 768px) */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex w-full overflow-x-auto rounded-[12px] bg-[var(--fill)] p-0.5 pl-no-scrollbar">
          {tabs.map((item) => {
            const active = tab === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex h-[28px] shrink-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-2.5 text-xs font-medium transition-colors select-none ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                      item.dangerBadge
                        ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                        : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    }`}
                  >
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Scrollable Content */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {hostStatus === 'standalone' && !user && (
          <div className="mb-3 rounded-xl bg-[var(--warning-soft)] px-3.5 py-2.5 text-xs text-[var(--warning-text)]">
            {t('standaloneBanner')}
          </div>
        )}

        {tab === 'inbox' && (
          <InboxTab
            docs={allDocs}
            fonds={fonds}
            onRefresh={bumpRefresh}
            onOpenCatalog={openCatalog}
            onOpenDetail={(id, sub) => openDetail(id, sub ?? 'overview')}
          />
        )}

        {tab === 'vault' && (
          <VaultTab
            fonds={fonds}
            tags={tags}
            savedViews={savedViews}
            onOpenDetail={(id, sub, pg) =>
              openDetail(id, sub ?? 'overview', pg ?? 1)
            }
            onOpenBundle={openBundle}
            onViewsChanged={bumpRefresh}
            refreshNonce={refreshNonce}
          />
        )}

        {tab === 'renewals' && (
          <RenewalsTab
            onOpenDetail={(id) => openDetail(id)}
            onOpenRenewal={openRenewal}
            onPrintExpiry={(docs) => setPrintPayload({ kind: 'expiry', docs })}
            refreshNonce={refreshNonce}
            onChanged={bumpRefresh}
          />
        )}

        {tab === 'loans' && (
          <LoansTab
            onOpenLoanDrawer={(mode, docId) =>
              openLoan(
                docId ? (allDocs.find((d) => d.id === docId) ?? null) : null,
                mode,
              )
            }
            onOpenDetail={(id) => openDetail(id)}
            onPrintLoan={(loan) => setPrintPayload({ kind: 'loan', loan })}
            onPrintCabinet={(custody) =>
              setPrintPayload({ kind: 'cabinet', custody })
            }
            refreshNonce={refreshNonce}
            onChanged={bumpRefresh}
          />
        )}

        {tab === 'insights' && (
          <InsightsSettingsTab
            user={user}
            stats={stats}
            fonds={fonds}
            templates={templates}
            onOpenDetail={(id, sub, pg) =>
              openDetail(id, sub ?? 'overview', pg ?? 1)
            }
            onOpenBundle={openBundle}
            onChanged={bumpRefresh}
            refreshNonce={refreshNonce}
          />
        )}
      </main>

      {/* Independent <Suspense> per lazy drawer */}
      <Suspense fallback={null}>
        <CatalogDrawer
          open={catalogOpen}
          onOpenChange={setCatalogOpen}
          mode={catalogMode}
          editingDoc={editingDoc}
          fonds={fonds}
          templates={templates}
          onSaved={bumpRefresh}
        />
      </Suspense>

      <Suspense fallback={null}>
        <DocumentDetailDrawer
          open={detailOpen}
          onOpenChange={setDetailOpen}
          docId={detailDocId}
          initialTab={detailTab}
          initialPage={detailPageNo}
          onChanged={bumpRefresh}
          onOpenEdit={(doc) => openCatalog(doc, 'catalog')}
          onOpenRenewal={openRenewal}
          onOpenLoan={(doc, mode) => openLoan(doc, mode)}
          onOpenShare={openShare}
        />
      </Suspense>

      <Suspense fallback={null}>
        <RenewalDrawer
          open={renewalOpen}
          onOpenChange={setRenewalOpen}
          doc={renewalDoc}
          onSaved={bumpRefresh}
        />
      </Suspense>

      <Suspense fallback={null}>
        <LoanGrantDrawer
          open={loanOpen}
          onOpenChange={setLoanOpen}
          mode={loanMode}
          doc={loanDoc}
          docs={allDocs}
          onSaved={bumpRefresh}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ShareBundleDrawer
          open={shareOpen}
          onOpenChange={setShareOpen}
          mode={shareMode}
          doc={shareDoc}
          fonds={fonds}
          onChanged={bumpRefresh}
        />
      </Suspense>

      <PrintModal
        payload={printPayload}
        onClose={() => setPrintPayload(null)}
      />
    </div>
  )
}
