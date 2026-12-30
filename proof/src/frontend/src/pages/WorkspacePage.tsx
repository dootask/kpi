import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Film,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ProjectDrawer } from '@/components/ProjectDrawer'
import { StatusBadge } from '@/components/StatusBadge'
import { UploadDrawer } from '@/components/UploadDrawer'
import { api } from '@/lib/api'
import { formatBytes } from '@/lib/coords'
import { confirmAction, promptDialog, showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { ProofStudioPage } from '@/pages/ProofStudioPage'
import type {
  Asset,
  DashboardStats,
  Department,
  Folder,
  Project,
  ReviewRound,
  RoundTemplate,
  User,
} from '@/lib/types'

type MainTab = 'pending' | 'projects' | 'rounds' | 'stats'

function MediaIcon({ kind }: { kind: string }) {
  if (kind === 'pdf') return <FileText className="h-4 w-4 text-[var(--danger-text)]" />
  if (kind === 'video') return <Film className="h-4 w-4 text-[var(--info-text)]" />
  return <ImageIcon className="h-4 w-4 text-[var(--primary-text)]" />
}

export function WorkspacePage() {
  const { t } = useI18n()
  const host = useHost()

  const [tab, setTab] = useState<MainTab>(() => {
    const sp = new URLSearchParams(window.location.search)
    if (sp.get('round_id') && !sp.get('asset_id') && !sp.get('asset')) {
      return 'rounds'
    }
    return 'projects'
  })
  const [hasLoaded, setHasLoaded] = useState(false)
  const [me, setMe] = useState<User | null>(null)
  const [departments, setDepartments] = useState<Department[]>([])
  const [dashboard, setDashboard] = useState<DashboardStats | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [folders, setFolders] = useState<Folder[]>([])
  const [assets, setAssets] = useState<Asset[]>([])
  const [rounds, setRounds] = useState<ReviewRound[]>([])
  const [pendingRounds, setPendingRounds] = useState<ReviewRound[]>([])
  const [templates, setTemplates] = useState<RoundTemplate[]>([])

  // Filters
  const [selectedProjectId, setSelectedProjectId] = useState(() => {
    const sp = new URLSearchParams(window.location.search)
    return sp.get('project_id') || 'all'
  })
  const [selectedFolderId, setSelectedFolderId] = useState('all')
  const [mediaFilter, setMediaFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [searchText, setSearchText] = useState('')
  const [selectedAssetIds, setSelectedAssetIds] = useState<Set<string>>(new Set())

  // Studio sub-page state
  const [activeStudio, setActiveStudio] = useState<{
    assetId: string
    versionId?: string
    annotationId?: string
  } | null>(() => {
    const sp = new URLSearchParams(window.location.search)
    const a = sp.get('asset_id') || sp.get('asset')
    return a
      ? {
          assetId: a,
          versionId: sp.get('version_id') || sp.get('version') || undefined,
          annotationId: sp.get('annotation_id') || undefined,
        }
      : null
  })

  // Drawers
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [uploadDrawerOpen, setUploadDrawerOpen] = useState(false)

  const loadWorkspace = useCallback(async () => {
    try {
      const [meRes, dashRes, projRes, rndRes, pendRes, tplRes, deptRes] =
        await Promise.all([
          api.getMe().catch(() => null),
          api.getDashboard().catch(() => null),
          api.listProjects('active').catch(() => ({ projects: [] })),
          api.listRounds({}).catch(() => ({ rounds: [] })),
          api.listRounds({ mine: true }).catch(() => ({ rounds: [] })),
          api.getRoundTemplates().catch(() => ({ templates: [] })),
          api.getDepartments().catch(() => ({ departments: [] })),
        ])
      if (meRes) setMe(meRes.user)
      if (dashRes) setDashboard(dashRes)
      setProjects(projRes.projects)
      setRounds(rndRes.rounds)
      setPendingRounds(pendRes.rounds)
      setTemplates(tplRes.templates)
      setDepartments(deptRes.departments)
      setHasLoaded(true)
    } catch {
      setHasLoaded(true)
    }
  }, [])

  const loadAssets = useCallback(async () => {
    try {
      const res = await api.listAssets({
        project_id: selectedProjectId === 'all' ? '' : selectedProjectId,
        folder_id: selectedFolderId === 'all' ? '' : selectedFolderId,
        media_kind: mediaFilter === 'all' ? '' : mediaFilter,
        status: statusFilter === 'all' ? '' : statusFilter,
        q: searchText,
      })
      setAssets(res.assets)
    } catch {
      // ignore
    }
  }, [selectedProjectId, selectedFolderId, mediaFilter, statusFilter, searchText])

  useEffect(() => {
    if (host.status === 'loading') return
    void loadWorkspace()
  }, [host.status, loadWorkspace])

  useEffect(() => {
    if (host.status === 'loading') return
    void loadAssets()
  }, [host.status, loadAssets])

  useEffect(() => {
    if (selectedProjectId && selectedProjectId !== 'all') {
      void api
        .listFolders(selectedProjectId)
        .then((r) => setFolders(r.folders))
        .catch(() => setFolders([]))
    } else if (projects[0]) {
      void api
        .listFolders(projects[0].id)
        .then((r) => setFolders(r.folders))
        .catch(() => setFolders([]))
    }
  }, [selectedProjectId, projects])

  const activeProjectObj = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || null,
    [projects, selectedProjectId],
  )

  const handleCreateFolder = async () => {
    const pid = activeProjectObj?.id || projects[0]?.id
    if (!pid) return
    const name = await promptDialog({
      title: t('newFolderPrompt'),
      placeholder: t('newFolderPrompt'),
    })
    if (!name?.trim()) return
    try {
      await api.createFolder(pid, name.trim())
      const res = await api.listFolders(pid)
      setFolders(res.folders)
      await showToast('success', t('folderCreated'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Failed')
    }
  }

  const handleBatchArchive = async () => {
    if (selectedAssetIds.size === 0) return
    const ok = await confirmAction({
      title: t('batchArchive'),
      content: `${t('archiveSelectedConfirm')} (${selectedAssetIds.size})`,
      okType: 'warning',
    })
    if (!ok) return
    try {
      await api.batchArchiveAssets(Array.from(selectedAssetIds))
      setSelectedAssetIds(new Set())
      await Promise.all([loadAssets(), loadWorkspace()])
      await showToast('success', t('archivedSuccess'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Archive failed')
    }
  }

  const handleCleanupStorage = async () => {
    const ok = await confirmAction({
      title: t('cleanupOrphans'),
      content: t('cleanupConfirm'),
      okType: 'warning',
    })
    if (!ok) return
    try {
      await api.cleanupStorage()
      await loadWorkspace()
      await showToast('success', t('cleanupDone'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Cleanup failed')
    }
  }

  if (activeStudio) {
    return (
      <ProofStudioPage
        assetId={activeStudio.assetId}
        initialVersionId={activeStudio.versionId}
        initialAnnotationId={activeStudio.annotationId}
        currentUser={me}
        projects={projects}
        folders={folders}
        templates={templates}
        onBack={() => setActiveStudio(null)}
        onChanged={() => {
          void loadWorkspace()
          void loadAssets()
        }}
      />
    )
  }

  const tabs: Array<{ id: MainTab; label: string; badge?: number }> = [
    {
      id: 'pending',
      label: t('tabPending'),
      badge: pendingRounds.length || undefined,
    },
    { id: 'projects', label: t('tabProjects') },
    { id: 'rounds', label: t('tabRounds') },
    { id: 'stats', label: t('tabStats') },
  ]

  const hasFilters =
    selectedProjectId !== 'all' ||
    selectedFolderId !== 'all' ||
    mediaFilter !== 'all' ||
    statusFilter !== 'all' ||
    searchText.trim() !== ''

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Full-Width Transparent Header aligned to host capsule */}
      <header className="pf-app-header justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E]">
              <svg viewBox="0 0 128 128" className="h-5 w-5" fill="none">
                <rect x="20" y="24" width="88" height="80" rx="14" fill="#FFFFFF" />
                <rect x="30" y="34" width="68" height="46" rx="8" fill="#0F766E" />
                <circle cx="88" cy="84" r="14" fill="#0F766E" />
                <circle cx="88" cy="84" r="10" fill="#FFFFFF" />
                <path
                  d="M83.5 84L86.8 87.3L93 80.8"
                  stroke="#0F766E"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('appTitle')}
            </span>
          </div>

          {/* Desktop Segmented Tabs: explicit rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
          <nav className="hidden items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none md:inline-flex">
            {tabs.map((item) => {
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="leading-none">{item.label}</span>
                  {item.badge !== undefined && (
                    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                      <span>{item.badge}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingProject(null)
              setProjectDrawerOpen(true)
            }}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-block whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{t('newProject')}</span>
          </button>
          <button
            type="button"
            onClick={() => setUploadDrawerOpen(true)}
            disabled={projects.length === 0 || dashboard?.storage.quota_exceeded}
            className="inline-flex h-[var(--capsule-height,30px)] items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pf-hover-primary disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span>{t('uploadAsset')}</span>
          </button>
        </div>
      </header>

      {/* Mobile Primary Tabs Strip */}
      <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
        <div className="flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          {tabs.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-medium whitespace-nowrap ${
                  active
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <span className="leading-none">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="inline-flex h-[16px] min-w-[16px] shrink-0 items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-semibold leading-none tabular-nums text-white">
                    <span>{item.badge}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Main Content Area (UI_GUIDELINES §2.2 exact spacing) */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        <div className="space-y-4">
          {host.status === 'standalone' && (
            <div className="rounded-2xl bg-[var(--warning-soft)] px-4 py-2.5 text-xs text-[var(--warning-text)]">
              {t('standaloneNotice')}
            </div>
          )}

          {dashboard?.storage.warning_80 && (
            <div
              className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium ${
                dashboard.storage.quota_exceeded
                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
              }`}
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {dashboard.storage.quota_exceeded
                  ? t('storageFull')
                  : t('storageWarning')}{' '}
                ({formatBytes(dashboard.storage.used_bytes)} /{' '}
                {formatBytes(dashboard.storage.quota_bytes)})
              </span>
            </div>
          )}

          {/* TAB 1: PENDING MY REVIEW */}
          {tab === 'pending' && (
            <section className="space-y-3">
              {pendingRounds.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
                  <ClipboardCheck className="mx-auto h-9 w-9 text-[var(--primary-text)]" />
                  <h2 className="mt-3 text-sm font-semibold text-[var(--text)]">
                    {t('noPendingTitle')}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-3)]">
                    {t('noPendingDesc')}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {pendingRounds.map((rr) => (
                    <div
                      key={rr.id}
                      onClick={() =>
                        setActiveStudio({
                          assetId: rr.asset_id,
                          versionId: rr.version_id,
                        })
                      }
                      className="pf-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <MediaIcon kind={rr.media_kind || 'image'} />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[var(--text)]">
                              {rr.asset_name} · v{rr.version_num}
                            </p>
                            <p className="truncate text-xs text-[var(--text-3)]">
                              {rr.project_name} · {rr.name}
                            </p>
                          </div>
                        </div>
                        <StatusBadge status={rr.status} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                        <span>{rr.code}</span>
                        <span>
                          {rr.stage === 'external'
                            ? t('stageExternal')
                            : t('stageInternal')}
                        </span>
                        <span>{rr.open_count} {t('openShort')}</span>
                        {rr.due_at && <span>{t('duePrefix')} {rr.due_at.slice(0, 10)}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 2: PROJECTS & ASSETS */}
          {tab === 'projects' && (
            <section className="space-y-4">
              {/* Filter & Project Toolbar */}
              <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
                <div className="relative min-w-0 flex-1 md:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={t('searchPlaceholder')}
                    className="pf-input with-icon"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <AppSelect
                    variant="pill"
                    value={selectedProjectId}
                    onValueChange={(v) => {
                      setSelectedProjectId(v)
                      setSelectedFolderId('all')
                    }}
                    options={[
                      { value: 'all', label: t('allProjects') },
                      ...projects.map((p) => ({ value: p.id, label: p.name })),
                    ]}
                  />
                  {folders.length > 0 && (
                    <AppSelect
                      variant="pill"
                      value={selectedFolderId}
                      onValueChange={setSelectedFolderId}
                      options={[
                        { value: 'all', label: t('allFolders') },
                        ...folders.map((f) => ({ value: f.id, label: f.name })),
                      ]}
                    />
                  )}
                  <AppSelect
                    variant="pill"
                    value={mediaFilter}
                    onValueChange={setMediaFilter}
                    options={[
                      { value: 'all', label: t('allKinds') },
                      { value: 'image', label: t('kindImage') },
                      { value: 'pdf', label: t('kindPdf') },
                      { value: 'video', label: t('kindVideo') },
                    ]}
                  />
                  <AppSelect
                    variant="pill"
                    value={statusFilter}
                    onValueChange={setStatusFilter}
                    options={[
                      { value: 'all', label: t('allStatus') },
                      { value: 'ready', label: t('statusReady') },
                      { value: 'in_review', label: t('statusInReview') },
                      { value: 'changes_requested', label: t('statusChanges') },
                      { value: 'approved', label: t('statusApproved') },
                      { value: 'locked', label: t('statusLocked') },
                    ]}
                  />
                  {hasFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProjectId('all')
                        setSelectedFolderId('all')
                        setMediaFilter('all')
                        setStatusFilter('all')
                        setSearchText('')
                      }}
                      className="inline-flex h-8 items-center rounded-full px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft)]"
                    >
                      {t('reset')}
                    </button>
                  )}
                </div>
              </div>

              {/* Active Project Strip */}
              {activeProjectObj && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <FolderOpen className="h-4 w-4 text-[var(--primary-text)]" />
                      <span className="font-semibold text-[var(--text)]">
                        {activeProjectObj.name}
                      </span>
                      <span className="text-xs text-[var(--text-3)]">
                        {activeProjectObj.code}
                      </span>
                    </div>
                    {activeProjectObj.description && (
                      <p className="mt-0.5 text-xs text-[var(--text-2)]">
                        {activeProjectObj.description}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCreateFolder()}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-fill"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      {t('newFolder')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void api.downloadWithAuth(
                          `/projects/${activeProjectObj.id}/export-bundle`,
                          `${activeProjectObj.code}-bundle.zip`,
                        )
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-fill"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t('exportBundle')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProject(activeProjectObj)
                        setProjectDrawerOpen(true)
                      }}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] pf-hover-fill"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      {t('projectSettings')}
                    </button>
                  </div>
                </div>
              )}

              {selectedAssetIds.size > 0 && (
                <div className="flex items-center justify-between rounded-2xl bg-[var(--primary-soft)] px-4 py-2.5 text-xs">
                  <span className="font-medium text-[var(--primary-text)]">
                    {selectedAssetIds.size} {t('selectedUnit')}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleBatchArchive()}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-3 font-medium text-[var(--warning-text)]"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    {t('batchArchive')}
                  </button>
                </div>
              )}

              {/* Asset List: Wide-screen Table / Narrow-screen Block Cards */}
              {!hasLoaded ? (
                <div className="h-48 animate-pulse rounded-2xl bg-[var(--block)]" />
              ) : assets.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
                  <ImageIcon className="mx-auto h-9 w-9 text-[var(--text-3)]" />
                  <h2 className="mt-3 text-sm font-semibold text-[var(--text)]">
                    {t('noAssetsTitle')}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-3)]">
                    {t('noAssetsDesc')}
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                    <div className="min-w-0 overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                            <th className="w-10 py-3 pl-4 pr-2">
                              <input
                                type="checkbox"
                                checked={
                                  assets.length > 0 &&
                                  selectedAssetIds.size === assets.length
                                }
                                onChange={(e) =>
                                  setSelectedAssetIds(
                                    e.target.checked
                                      ? new Set(assets.map((a) => a.id))
                                      : new Set(),
                                  )
                                }
                                className="accent-[var(--brand)]"
                              />
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('colAsset')}
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('colProject')}
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('colVersion')}
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('colOpenItems')}
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('colStatus')}
                            </th>
                            <th className="py-3 pr-4 text-right font-medium whitespace-nowrap">
                              {t('colAction')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--separator)]">
                          {assets.map((a) => (
                            <tr
                              key={a.id}
                              onClick={() => setActiveStudio({ assetId: a.id })}
                              className="cursor-pointer transition-colors pf-hover-block"
                            >
                              <td
                                className="py-3 pl-4 pr-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  checked={selectedAssetIds.has(a.id)}
                                  onChange={(e) => {
                                    setSelectedAssetIds((prev) => {
                                      const next = new Set(prev)
                                      if (e.target.checked) next.add(a.id)
                                      else next.delete(a.id)
                                      return next
                                    })
                                  }}
                                  className="accent-[var(--brand)]"
                                />
                              </td>
                              <td className="py-3 pr-3">
                                <div className="flex items-center gap-2.5">
                                  <MediaIcon kind={a.media_kind} />
                                  <div className="min-w-0">
                                    <p className="truncate font-medium text-[var(--text)]">
                                      {a.name}
                                    </p>
                                    <p className="text-[11px] text-[var(--text-3)] tabular-nums">
                                      {a.code} · {a.media_kind === 'pdf' ? t('kindPdf') : a.media_kind === 'video' ? t('kindVideo') : t('kindImage')}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 pr-3 text-[var(--text-2)]">
                                {a.project_name}
                              </td>
                              <td className="py-3 pr-3 font-medium tabular-nums">
                                v{a.latest_version_num}
                              </td>
                              <td className="py-3 pr-3 tabular-nums text-[var(--text-2)]">
                                {a.open_annotations}
                              </td>
                              <td className="py-3 pr-3">
                                <StatusBadge status={a.status} />
                              </td>
                              <td className="py-3 pr-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setActiveStudio({ assetId: a.id })
                                  }}
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                                >
                                  {t('openProof')}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Mobile Block Cards (<768px) */}
                  <div className="space-y-2.5 md:hidden">
                    {assets.map((a) => (
                      <div
                        key={a.id}
                        onClick={() => setActiveStudio({ assetId: a.id })}
                        className="pf-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <MediaIcon kind={a.media_kind} />
                            <p className="truncate text-sm font-semibold text-[var(--text)]">
                              {a.name}
                            </p>
                          </div>
                          <StatusBadge status={a.status} />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                          <span>{a.code}</span>
                          <span>{a.project_name}</span>
                          <span>v{a.latest_version_num}</span>
                          <span>{a.open_annotations} {t('openShort')}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}

          {/* TAB 3: REVIEW ROUNDS */}
          {tab === 'rounds' && (
            <section className="space-y-3">
              {rounds.length === 0 ? (
                <div className="rounded-2xl bg-[var(--block)] px-6 py-12 text-center">
                  <CheckCircle2 className="mx-auto h-9 w-9 text-[var(--text-3)]" />
                  <h2 className="mt-3 text-sm font-semibold text-[var(--text)]">
                    {t('noRoundsTitle')}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-3)]">
                    {t('noRoundsDesc')}
                  </p>
                </div>
              ) : (
                <>
                  <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
                    <div className="min-w-0 overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                            <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                              {t('colRound')}
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('colAssetVersion')}
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('colStage')}
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('requiredReviewers')}
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('colBlockers')}
                            </th>
                            <th className="py-3 pr-3 font-medium whitespace-nowrap">
                              {t('colStatus')}
                            </th>
                            <th className="py-3 pr-4 text-right font-medium whitespace-nowrap">
                              {t('colAction')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--separator)]">
                          {rounds.map((rr) => (
                            <tr
                              key={rr.id}
                              onClick={() =>
                                setActiveStudio({
                                  assetId: rr.asset_id,
                                  versionId: rr.version_id,
                                })
                              }
                              className="cursor-pointer transition-colors pf-hover-block"
                            >
                              <td className="py-3 pl-4 pr-3">
                                <p className="font-medium text-[var(--text)]">
                                  {rr.name}
                                </p>
                                <p className="text-[11px] text-[var(--text-3)]">
                                  {rr.code} · {rr.project_name}
                                </p>
                              </td>
                              <td className="py-3 pr-3 tabular-nums">
                                {rr.asset_name} · v{rr.version_num}
                              </td>
                              <td className="py-3 pr-3 whitespace-nowrap">
                                {rr.stage === 'external'
                                  ? t('stageExternal')
                                  : t('stageInternal')}
                              </td>
                              <td className="py-3 pr-3 tabular-nums">
                                {rr.required_approved} / {rr.required_total}
                              </td>
                              <td className="py-3 pr-3 tabular-nums">
                                {rr.blocking_count > 0 ? (
                                  <span className="font-medium text-[var(--danger-text)]">
                                    {rr.blocking_count}
                                  </span>
                                ) : (
                                  '0'
                                )}
                              </td>
                              <td className="py-3 pr-3">
                                <StatusBadge status={rr.status} />
                              </td>
                              <td className="py-3 pr-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  className="inline-flex h-7 items-center rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                                >
                                  {t('openProof')}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="space-y-2.5 md:hidden">
                    {rounds.map((rr) => (
                      <div
                        key={rr.id}
                        onClick={() =>
                          setActiveStudio({
                            assetId: rr.asset_id,
                            versionId: rr.version_id,
                          })
                        }
                        className="pf-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-[var(--text)]">
                            {rr.name}
                          </p>
                          <StatusBadge status={rr.status} />
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)] tabular-nums">
                          <span>{rr.asset_name} v{rr.version_num}</span>
                          <span>
                            {rr.required_approved}/{rr.required_total} {t('approvedShort')}
                          </span>
                          <span>{rr.blocking_count} {t('blockersShort')}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}

          {/* TAB 4: INSIGHTS & STORAGE */}
          {tab === 'stats' && dashboard && (
            <section className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
                {[
                  { label: t('kpiPending'), val: dashboard.pending_my_reviews },
                  { label: t('kpiProjects'), val: dashboard.active_projects },
                  { label: t('kpiRounds'), val: dashboard.active_rounds },
                  { label: t('kpiOpenAnns'), val: dashboard.open_annotations },
                  { label: t('kpiLocked'), val: dashboard.locked_versions },
                  {
                    label: t('kpiTurnaround'),
                    val:
                      dashboard.avg_turnaround_hours > 0
                        ? `${dashboard.avg_turnaround_hours} ${t('hoursUnit')}`
                        : '—',
                  },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-2xl bg-[var(--block)] p-4"
                  >
                    <p className="text-xs text-[var(--text-3)]">{kpi.label}</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums text-[var(--text)]">
                      {kpi.val}
                    </p>
                  </div>
                ))}
              </div>

              {/* Storage Quota Block */}
              <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-[var(--primary-text)]" />
                    <span className="text-sm font-semibold text-[var(--text)]">
                      {t('storageQuota')}
                    </span>
                  </div>
                  {me?.is_admin && (
                    <button
                      type="button"
                      onClick={() => void handleCleanupStorage()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] pf-hover-fill"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t('cleanupOrphans')}
                    </button>
                  )}
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className={`h-full ${
                      dashboard.storage.quota_exceeded
                        ? 'bg-[var(--danger)]'
                        : dashboard.storage.warning_80
                          ? 'bg-[var(--warning)]'
                          : 'bg-[var(--brand)]'
                    }`}
                    style={{
                      width: `${Math.min(100, Math.max(1, dashboard.storage.usage_percent))}%`,
                    }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-2)] tabular-nums">
                  <span>
                    {formatBytes(dashboard.storage.used_bytes)} /{' '}
                    {formatBytes(dashboard.storage.quota_bytes)} (
                    {dashboard.storage.usage_percent.toFixed(1)}%)
                  </span>
                  <span>
                    {t('maxFileLabel')}: {formatBytes(dashboard.storage.max_file_bytes)} · {t('maxVideoLabel')}:{' '}
                    {formatBytes(dashboard.storage.max_video_bytes)}
                  </span>
                </div>
              </div>

              {/* Per-Version Turnaround & Open Items */}
              <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
                <div className="flex items-center gap-2 border-b border-[var(--separator)] px-4 py-3">
                  <BarChart3 className="h-4 w-4 text-[var(--primary-text)]" />
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {t('versionBreakdownTitle')}
                  </h3>
                </div>
                <div className="min-w-0 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                        <th className="py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">
                          {t('colAsset')}
                        </th>
                        <th className="py-2.5 pr-3 font-medium whitespace-nowrap">
                          {t('colVersion')}
                        </th>
                        <th className="py-2.5 pr-3 font-medium whitespace-nowrap">
                          {t('colOpenResolved')}
                        </th>
                        <th className="py-2.5 pr-3 font-medium whitespace-nowrap">
                          {t('colTurnaround')}
                        </th>
                        <th className="py-2.5 pr-4 font-medium whitespace-nowrap">
                          {t('colStatus')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--separator)]">
                      {dashboard.version_metrics.map((m) => (
                        <tr
                          key={`${m.asset_id}-${m.version_num}`}
                          onClick={() => setActiveStudio({ assetId: m.asset_id })}
                          className="cursor-pointer pf-hover-block"
                        >
                          <td className="py-2.5 pl-4 pr-3 font-medium text-[var(--text)]">
                            {m.asset_name}
                            <span className="ml-1.5 text-[11px] text-[var(--text-3)]">
                              {m.project_name}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 tabular-nums">
                            v{m.version_num}
                          </td>
                          <td className="py-2.5 pr-3 tabular-nums">
                            {m.open_count} / {m.resolved_count}
                          </td>
                          <td className="py-2.5 pr-3 tabular-nums text-[var(--text-2)]">
                            {m.turnaround_hours > 0
                              ? `${m.turnaround_hours} ${t('hoursUnit')}`
                              : '—'}
                          </td>
                          <td className="py-2.5 pr-4">
                            <StatusBadge status={m.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Drawers */}
      <ProjectDrawer
        open={projectDrawerOpen}
        onOpenChange={setProjectDrawerOpen}
        project={editingProject}
        departments={departments}
        onSaved={() => {
          void loadWorkspace()
        }}
      />

      <UploadDrawer
        open={uploadDrawerOpen}
        onOpenChange={setUploadDrawerOpen}
        projects={projects}
        defaultProjectId={
          selectedProjectId !== 'all' ? selectedProjectId : projects[0]?.id || ''
        }
        folders={folders}
        onUploaded={() => {
          void loadAssets()
          void loadWorkspace()
        }}
      />
    </div>
  )
}
