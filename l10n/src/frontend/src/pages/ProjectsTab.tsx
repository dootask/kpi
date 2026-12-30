import {
  AlertTriangle,
  ArrowRight,
  Download,
  FileCode2,
  FolderGit2,
  Plus,
  Settings,
  Share2,
  Upload,
  Users,
} from 'lucide-react'
import { BadgeCount } from '@/components/BadgeCount'
import { downloadAuthorizedFile } from '@/lib/api'
import { showToast } from '@/lib/host'
import { t, type Lang } from '@/lib/i18n'
import type { ComponentItem, DashboardStats, Project } from '@/lib/types'

interface ProjectsTabProps {
  stats: DashboardStats | null
  projects: Project[]
  selectedProject: Project | null
  components: ComponentItem[]
  lang: Lang
  onSelectProject: (p: Project) => void
  onOpenWorkbench: (p: Project, locale?: string) => void
  onCreateProject: () => void
  onEditProject: (p: Project, tab: 'settings' | 'members') => void
  onAddComponent: () => void
  onImportComponent: (c: ComponentItem) => void
  onOpenShare: (p: Project) => void
}

export function ProjectsTab({
  stats,
  projects,
  selectedProject,
  components,
  lang,
  onSelectProject,
  onOpenWorkbench,
  onCreateProject,
  onEditProject,
  onAddComponent,
  onImportComponent,
  onOpenShare,
}: ProjectsTabProps) {
  const canManage = selectedProject?.myRole === 'admin'
  const canImport =
    selectedProject?.myRole === 'admin' || selectedProject?.myRole === 'developer'

  const handleDownloadComponent = async (c: ComponentItem, locale: string) => {
    try {
      await downloadAuthorizedFile(
        `/components/${encodeURIComponent(c.id)}/export?locale=${encodeURIComponent(locale)}`,
        `${c.slug}-${locale}.${c.format === 'xliff' ? 'xlf' : c.format}`,
      )
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed')
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="l10n-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t(lang, 'activeUnits')}</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-2xl font-semibold tabular-nums text-[var(--text)]">
              {stats?.totalActiveUnits ?? 0}
            </span>
            <span className="text-xs text-[var(--text-3)]">
              {stats?.projectCount ?? projects.length} {t(lang, 'projectsCount')}
            </span>
          </div>
        </div>
        <div className="l10n-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t(lang, 'overallCoverage')}</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
              {stats?.overallCoverage ?? 0}%
            </span>
            <span className="text-xs text-[var(--text-3)]">
              {stats?.frozenReleases ?? 0} {t(lang, 'frozenReleases')}
            </span>
          </div>
        </div>
        <div className="l10n-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t(lang, 'pendingReview')}</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-2xl font-semibold tabular-nums text-[var(--info-text)]">
              {stats?.pendingReview ?? 0}
            </span>
            <span className="text-xs text-[var(--warning-text)]">
              {stats?.needsUpdate ?? 0} {t(lang, 'needsUpdate')}
            </span>
          </div>
        </div>
        <div className="l10n-card-hover rounded-2xl bg-[var(--block)] p-4">
          <div className="text-xs text-[var(--text-3)]">{t(lang, 'qaBlockers')}</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span
              className={`text-2xl font-semibold tabular-nums ${
                (stats?.hardErrorCount ?? 0) > 0
                  ? 'text-[var(--danger-text)]'
                  : 'text-[var(--primary-text)]'
              }`}
            >
              {stats?.hardErrorCount ?? 0}
            </span>
            {(stats?.hardErrorCount ?? 0) > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
                <AlertTriangle className="h-3 w-3" />
                {lang === 'zh' ? '阻断发布' : 'Blocking'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Projects Grid */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-[var(--text)]">
          {t(lang, 'tabProjects')}
        </h2>
        <button
          type="button"
          onClick={onCreateProject}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors l10n-hover-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          {t(lang, 'newProject')}
        </button>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] p-10 text-center">
          <FolderGit2 className="mx-auto h-8 w-8 text-[var(--text-4)]" />
          <p className="mt-2 text-sm text-[var(--text-2)]">{t(lang, 'noData')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {projects.map((p) => {
            const active = selectedProject?.id === p.id
            const cov = p.coveragePercent ?? 0
            return (
              <div
                key={p.id}
                onClick={() => onSelectProject(p)}
                className={`l10n-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4 ${
                  active ? 'ring-1 ring-inset ring-[var(--brand)]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-[15px] font-semibold text-[var(--text)]">
                        {p.name}
                      </h3>
                      <span className="shrink-0 rounded-md bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                        {p.branch}
                      </span>
                    </div>
                    {p.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--text-2)]">
                        {p.description}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpenShare(p)
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] l10n-hover-fill"
                      title={t(lang, 'shareDeepLink')}
                    >
                      <Share2 className="h-4 w-4" />
                    </button>
                    {p.myRole === 'admin' && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onEditProject(p, 'members')
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] l10n-hover-fill"
                          title={t(lang, 'members')}
                        >
                          <Users className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onEditProject(p, 'settings')
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] l10n-hover-fill"
                          title={t(lang, 'editProject')}
                        >
                          <Settings className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Coverage bar */}
                <div className="mt-3">
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-[var(--text-2)]">
                      {p.sourceLocale} → {p.targetLocales.join(', ')}
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--primary-text)]">
                      {cov}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--fill)]">
                    <div
                      className="h-full rounded-full bg-[var(--brand)] transition-all"
                      style={{ width: `${Math.min(100, cov)}%` }}
                    />
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-3)]">
                    <span className="tabular-nums">
                      {p.componentCount ?? 0} {lang === 'zh' ? '组件' : 'files'}
                    </span>
                    <span className="tabular-nums">
                      {p.unitCount ?? 0} {lang === 'zh' ? '词条' : 'keys'}
                    </span>
                    {(p.blockingCount ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 text-[var(--danger-text)]">
                        <BadgeCount count={p.blockingCount ?? 0} tone="danger" />
                        {lang === 'zh' ? '硬错' : 'errors'}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onOpenWorkbench(p)
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                  >
                    {t(lang, 'openWorkbench')}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Selected Project Components (Desktop Table / Mobile Cards) */}
      {selectedProject && (
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[15px] font-semibold text-[var(--text)]">
                {t(lang, 'componentsTitle')}
              </h3>
              <p className="text-xs text-[var(--text-3)]">
                {selectedProject.name} · {selectedProject.sourceLocale}
              </p>
            </div>
            {canImport && (
              <button
                type="button"
                onClick={onAddComponent}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] l10n-hover-button"
              >
                <Plus className="h-3.5 w-3.5" />
                {t(lang, 'addComponent')}
              </button>
            )}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                    <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">
                      {t(lang, 'componentName')}
                    </th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">
                      {t(lang, 'format')}
                    </th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap">
                      {t(lang, 'fileTemplate')}
                    </th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap text-right">
                      {t(lang, 'revision')}
                    </th>
                    <th className="px-3 py-3 font-medium whitespace-nowrap text-right">
                      {t(lang, 'activeUnits')}
                    </th>
                    <th className="py-3 pl-3 pr-4 font-medium whitespace-nowrap text-right">
                      {lang === 'zh' ? '操作' : 'Actions'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {components.map((c) => {
                    const exportLocale =
                      selectedProject.myLocales?.[0] || selectedProject.targetLocales[0] || selectedProject.sourceLocale
                    return (
                      <tr key={c.id} className="l10n-row-hover transition-colors">
                        <td className="py-3 pl-4 pr-3 font-medium text-[var(--text)]">
                          <div className="flex items-center gap-2">
                            <FileCode2 className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                            <span>{c.name}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-[11px] font-medium uppercase text-[var(--text-2)]">
                            {c.format}
                          </span>
                        </td>
                        <td className="px-3 py-3 font-mono text-xs text-[var(--text-2)]">
                          {c.fileTemplate}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-[var(--text-2)] whitespace-nowrap">
                          r{c.currentRev}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums font-medium text-[var(--text)] whitespace-nowrap">
                          {c.unitCount ?? 0}
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canImport && (
                              <button
                                type="button"
                                onClick={() => onImportComponent(c)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] l10n-hover-button"
                              >
                                <Upload className="h-3.5 w-3.5" />
                                {t(lang, 'importSource')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDownloadComponent(c, exportLocale)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                              title={`${t(lang, 'downloadLocale')} (${exportLocale})`}
                            >
                              <Download className="h-3.5 w-3.5" />
                              {exportLocale}
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => handleDownloadComponent(c, selectedProject.sourceLocale)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs text-[var(--text-2)] l10n-hover-fill"
                                title={`Source (${selectedProject.sourceLocale})`}
                              >
                                {selectedProject.sourceLocale}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                  {components.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-[var(--text-3)]">
                        {t(lang, 'noData')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards (<768px) */}
          <div className="space-y-2.5 md:hidden">
            {components.map((c) => {
              const exportLocale =
                selectedProject.myLocales?.[0] || selectedProject.targetLocales[0] || selectedProject.sourceLocale
              return (
                <div key={c.id} className="rounded-2xl bg-[var(--block)] p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[var(--text)]">{c.name}</div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-3)]">
                        {c.fileTemplate}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-md bg-[var(--fill)] px-2 py-0.5 font-mono text-[11px] uppercase text-[var(--text-2)]">
                      {c.format}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 text-xs tabular-nums text-[var(--text-3)]">
                      <span>r{c.currentRev}</span>
                      <span>{c.unitCount ?? 0} {lang === 'zh' ? '词条' : 'keys'}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {canImport && (
                        <button
                          type="button"
                          onClick={() => onImportComponent(c)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          {t(lang, 'importSource')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownloadComponent(c, exportLocale)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {exportLocale}
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
