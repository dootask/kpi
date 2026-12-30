import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import {
  BookOpen,
  FolderKanban,
  Languages,
  ShieldCheck,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { BadgeCount } from '@/components/BadgeCount'
import { ProjectDrawer } from '@/components/ProjectDrawer'
import { ImportDiffDrawer } from '@/components/ImportDiffDrawer'
import { ShareModal } from '@/components/ShareModal'
import { ProjectsTab } from '@/pages/ProjectsTab'
import { WorkbenchTab } from '@/pages/WorkbenchTab'
import { GlossaryMemoryTab } from '@/pages/GlossaryMemoryTab'
import { QaReleaseTab } from '@/pages/QaReleaseTab'
import { api } from '@/lib/api'
import { initHostBridge, isInHost, showToast } from '@/lib/host'
import { resolveLang, t, type Lang } from '@/lib/i18n'
import type { ComponentItem, DashboardStats, Project, User } from '@/lib/types'

type MainTab = 'projects' | 'workbench' | 'glossary' | 'qa'

export function App() {
  const sp = useMemo(() => new URLSearchParams(window.location.search), [])
  const hideHeader = sp.get('hideHeader') === '1'

  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  const [lang, setLang] = useState<Lang>(() => resolveLang(sp.get('lang')))
  const [tab, setTab] = useState<MainTab>('projects')

  const [user, setUser] = useState<User | null>(null)
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProjectId, setSelectedProjectId] = useState<string>('')
  const [components, setComponents] = useState<ComponentItem[]>([])
  const [activeLocale, setActiveLocale] = useState<string>('')
  const [jumpUnitId, setJumpUnitId] = useState<string | null>(null)
  const [jumpOpenDetail, setJumpOpenDetail] = useState(false)
  const [ready, setReady] = useState(false)
  const deepLinkConsumed = useRef(false)

  // Drawers & Modals
  const [projectDrawerOpen, setProjectDrawerOpen] = useState(false)
  const [editingProject, setEditingProject] = useState<Project | null>(null)
  const [projectDrawerTab, setProjectDrawerTab] = useState<'settings' | 'members'>('settings')
  const [importDrawerOpen, setImportDrawerOpen] = useState(false)
  const [importComponent, setImportComponent] = useState<ComponentItem | null>(null)
  const [shareModalProject, setShareModalProject] = useState<Project | null>(null)

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? projects[0] ?? null,
    [projects, selectedProjectId],
  )

  const loadWorkspace = useCallback(async () => {
    try {
      const [meRes, dashRes] = await Promise.all([api.getMe(), api.getDashboard()])
      setUser(meRes.user)
      setStats(dashRes.stats)
      setProjects(dashRes.projects)

      const urlProj = sp.get('project')
      setSelectedProjectId((prev) => {
        if (prev && dashRes.projects.some((p) => p.id === prev)) return prev
        if (urlProj) {
          const hit = dashRes.projects.find((p) => p.slug === urlProj || p.id === urlProj)
          if (hit) return hit.id
        }
        return dashRes.projects[0]?.id ?? ''
      })
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load workspace')
    } finally {
      setReady(true)
    }
  }, [sp])

  const loadComponents = useCallback(async (projectId: string) => {
    if (!projectId) {
      setComponents([])
      return
    }
    try {
      const res = await api.listComponents(projectId)
      setComponents(res.components)
    } catch {
      setComponents([])
    }
  }, [])

  useEffect(() => {
    let cleanup: (() => void) | null = null
    let cancelled = false
    initHostBridge({
      onTheme: setTheme,
      onLang: setLang,
    }).then((off) => {
      if (cancelled) off()
      else cleanup = off
      void loadWorkspace()
    })
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [loadWorkspace])

  useEffect(() => {
    if (!selectedProject) return
    void loadComponents(selectedProject.id)
    const locs =
      selectedProject.myLocales && selectedProject.myLocales.length > 0
        ? selectedProject.myLocales
        : selectedProject.targetLocales
    setActiveLocale((prev) => (prev && locs.includes(prev) ? prev : locs[0] || ''))
  }, [selectedProject, loadComponents])

  // Consume deep-link query (?project=...&unit=...&locale=...) from global unified search or task links
  useEffect(() => {
    if (!ready || projects.length === 0 || deepLinkConsumed.current) return
    const current = new URLSearchParams(window.location.search)
    const projParam = (current.get('project') || current.get('project_id') || '').trim()
    const unitParam = (current.get('unit') || current.get('unit_id') || '').trim()
    const localeParam = (current.get('locale') || '').trim()
    if (!projParam && !unitParam && !localeParam) return

    deepLinkConsumed.current = true
    current.delete('project')
    current.delete('project_id')
    current.delete('unit')
    current.delete('unit_id')
    current.delete('locale')
    const qs = current.toString()
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
    window.history.replaceState(null, '', nextUrl)

    const targetProject =
      (projParam
        ? projects.find((p) => p.id === projParam || p.slug === projParam)
        : null) ??
      selectedProject ??
      projects[0]

    if (targetProject) {
      setSelectedProjectId(targetProject.id)
      const allowedLocs =
        targetProject.myLocales && targetProject.myLocales.length > 0
          ? targetProject.myLocales
          : targetProject.targetLocales
      if (localeParam && allowedLocs.includes(localeParam)) {
        setActiveLocale(localeParam)
      } else if (allowedLocs.length > 0) {
        setActiveLocale(allowedLocs[0])
      }
    }

    if (unitParam) {
      setJumpUnitId(unitParam)
      setJumpOpenDetail(true)
      setTab('workbench')
    }
  }, [ready, projects, selectedProject])

  const tabs: Array<{ id: MainTab; label: string; icon: React.ReactNode; badge?: number }> = [
    {
      id: 'projects',
      label: t(lang, 'tabProjects'),
      icon: <FolderKanban className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'workbench',
      label: t(lang, 'tabWorkbench'),
      icon: <Languages className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'glossary',
      label: t(lang, 'tabGlossary'),
      icon: <BookOpen className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'qa',
      label: t(lang, 'tabQaRelease'),
      icon: <ShieldCheck className="h-3.5 w-3.5 shrink-0" />,
      badge: stats?.hardErrorCount && stats.hardErrorCount > 0 ? stats.hardErrorCount : undefined,
    },
  ]

  const renderSegmentedTabs = (mobile = false) => (
    <div
      className={`inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 ${
        mobile ? 'w-full' : ''
      }`}
    >
      {tabs.map((item) => {
        const active = tab === item.id
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium whitespace-nowrap transition-colors select-none ${
              mobile ? 'flex-1' : ''
            } ${
              active
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={active ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            {!mobile && item.icon}
            <span className="leading-none">{item.label}</span>
            {item.badge !== undefined && <BadgeCount count={item.badge} tone="danger" />}
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="flex min-h-dvh flex-col bg-transparent text-[var(--text)]">
      {!isInHost() && <Toaster position="top-center" theme={theme} richColors />}

      {/* Transparent Header aligned with host capsule */}
      {!hideHeader && (
        <header className="l10n-header no-print shrink-0">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex items-center gap-2">
              {/* Pure flat solid icon matching logo.svg */}
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[#0D9488]">
                <svg width="18" height="18" viewBox="0 0 128 128" fill="none" aria-hidden="true">
                  <path
                    d="M24 34H68M46 24V34M32 34C34 50 44 64 62 72M58 34C54 50 42 64 26 72"
                    stroke="#FFFFFF"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M64 98L82 48L100 98M70 83H94"
                    stroke="#FFFFFF"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
                {t(lang, 'appTitle')}
              </span>
            </div>

            <div className="hidden md:block">{renderSegmentedTabs(false)}</div>
          </div>

          {/* Right compact project switcher (matches capsule height, no extra user avatar/switches) */}
          <div className="flex shrink-0 items-center gap-2">
            {projects.length > 0 && tab !== 'projects' && selectedProject && (
              <AppSelect
                variant="pill"
                value={selectedProject.id}
                onValueChange={(id) => setSelectedProjectId(id)}
                options={projects.map((p) => ({ value: p.id, label: p.name }))}
                className="!h-[var(--capsule-height,30px)] max-w-[160px]"
              />
            )}
          </div>
        </header>
      )}

      {/* Mobile Standalone Tab Strip (<768px) */}
      {!hideHeader && (
        <div className="no-print shrink-0 bg-transparent px-4 pt-0 pb-3 md:hidden">
          {renderSegmentedTabs(true)}
        </div>
      )}

      {/* Main Content Area: exact 16px top gap on desktop, 0 top gap on mobile */}
      <main className="min-h-0 flex-1 px-4 pt-0 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-6 md:pt-4 md:pb-[calc(24px+var(--safe-area-bottom,0px))]">
        {!ready ? (
          <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
            {t(lang, 'loading')}
          </div>
        ) : (
          <>
            {tab === 'projects' && (
              <ProjectsTab
                stats={stats}
                projects={projects}
                selectedProject={selectedProject}
                components={components}
                lang={lang}
                onSelectProject={(p) => setSelectedProjectId(p.id)}
                onOpenWorkbench={(p, loc) => {
                  setSelectedProjectId(p.id)
                  if (loc) setActiveLocale(loc)
                  setTab('workbench')
                }}
                onCreateProject={() => {
                  setEditingProject(null)
                  setProjectDrawerTab('settings')
                  setProjectDrawerOpen(true)
                }}
                onEditProject={(p, drawerTab) => {
                  setEditingProject(p)
                  setProjectDrawerTab(drawerTab)
                  setProjectDrawerOpen(true)
                }}
                onAddComponent={() => {
                  setImportComponent(null)
                  setImportDrawerOpen(true)
                }}
                onImportComponent={(c) => {
                  setImportComponent(c)
                  setImportDrawerOpen(true)
                }}
                onOpenShare={(p) => setShareModalProject(p)}
              />
            )}

            {tab === 'workbench' && selectedProject && (
              <WorkbenchTab
                user={user}
                project={selectedProject}
                components={components}
                locale={activeLocale || selectedProject.targetLocales[0] || ''}
                onLocaleChange={setActiveLocale}
                initialUnitId={jumpUnitId}
                autoOpenDetail={jumpOpenDetail}
                onInitialUnitConsumed={() => {
                  setJumpUnitId(null)
                  setJumpOpenDetail(false)
                }}
                lang={lang}
                onDataChanged={() => void loadWorkspace()}
              />
            )}

            {tab === 'glossary' && selectedProject && (
              <GlossaryMemoryTab project={selectedProject} lang={lang} />
            )}

            {tab === 'qa' && selectedProject && (
              <QaReleaseTab
                project={selectedProject}
                lang={lang}
                onJumpToUnit={(unitId, loc) => {
                  setActiveLocale(loc)
                  setJumpUnitId(unitId)
                  setJumpOpenDetail(false)
                  setTab('workbench')
                }}
                onDataChanged={() => void loadWorkspace()}
              />
            )}
          </>
        )}
      </main>

      {/* Shared Drawers & Modals */}
      <ProjectDrawer
        open={projectDrawerOpen}
        onOpenChange={setProjectDrawerOpen}
        project={editingProject}
        initialTab={projectDrawerTab}
        lang={lang}
        onSaved={(saved) => {
          setSelectedProjectId(saved.id)
          void loadWorkspace()
        }}
      />

      {selectedProject && (
        <ImportDiffDrawer
          open={importDrawerOpen}
          onOpenChange={setImportDrawerOpen}
          projectId={selectedProject.id}
          component={importComponent}
          lang={lang}
          onCompleted={() => {
            void loadWorkspace()
            void loadComponents(selectedProject.id)
          }}
        />
      )}

      {shareModalProject && (
        <ShareModal
          open={Boolean(shareModalProject)}
          onOpenChange={(o) => {
            if (!o) setShareModalProject(null)
          }}
          projectSlug={shareModalProject.slug}
          projectName={shareModalProject.name}
          theme={theme}
          lang={lang}
        />
      )}
    </div>
  )
}
export default App
