import { useEffect, useState } from 'react'
import { ArrowRightLeft, FileCode2, GitBranch, Plus, Trash2, Upload } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ReleaseDrawer, SourceMapDrawer } from '@/components/ReleaseAndImportDrawers'
import { t, type Lang } from '@/lib/i18n'
import type { ArtifactMap, Project, Release, ReleaseCompareResult } from '@/lib/types'
import { compareReleases, deleteSourceMap, fetchSourceMaps } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/host'
import { formatBytes, formatCount, formatShortDateTime } from '@/lib/utils'

interface ReleasesTabProps {
  lang: Lang
  projects: Project[]
  selectedProjectId: string
  releases: Release[]
  onSelectProject: (id: string) => void
  onRefreshReleases: () => void
  onOpenIssue: (id: string) => void
}

export function ReleasesTab({
  lang,
  projects,
  selectedProjectId,
  releases,
  onSelectProject,
  onRefreshReleases,
  onOpenIssue,
}: ReleasesTabProps) {
  const activeProjectId = selectedProjectId || projects[0]?.id || ''
  const activeProject = projects.find((p) => p.id === activeProjectId)

  const [fromVer, setFromVer] = useState('')
  const [toVer, setToVer] = useState('')
  const [compare, setCompare] = useState<ReleaseCompareResult | null>(null)
  const [sourceMaps, setSourceMaps] = useState<ArtifactMap[]>([])
  const [releaseDrawerOpen, setReleaseDrawerOpen] = useState(false)
  const [smDrawerOpen, setSmDrawerOpen] = useState(false)
  const [smDefaultRel, setSmDefaultRel] = useState('')

  useEffect(() => {
    if (releases.length >= 2) {
      setToVer((prev) => prev || releases[0].version)
      setFromVer((prev) => prev || releases[1].version)
    } else if (releases.length === 1) {
      setToVer(releases[0].version)
      setFromVer(releases[0].version)
    }
  }, [releases])

  const loadSourceMaps = async () => {
    if (!activeProjectId) return
    try {
      const list = await fetchSourceMaps(activeProjectId)
      setSourceMaps(list)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadSourceMaps()
  }, [activeProjectId])

  useEffect(() => {
    if (!activeProjectId || !fromVer || !toVer) return
    compareReleases(activeProjectId, fromVer, toVer)
      .then(setCompare)
      .catch(() => setCompare(null))
  }, [activeProjectId, fromVer, toVer, releases])

  const handleDeleteMap = async (m: ArtifactMap) => {
    const ok = await confirmAction({
      title: lang === 'zh' ? '删除离线 SourceMap' : 'Delete SourceMap Artifact',
      content:
        lang === 'zh'
          ? `确认删除 ${m.releaseVersion} 的 ${m.minifiedFile} SourceMap 制品？`
          : `Delete SourceMap ${m.minifiedFile} for ${m.releaseVersion}?`,
      confirmText: t(lang, 'delete'),
      cancelText: t(lang, 'cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await deleteSourceMap(m.id)
      showToast('success', lang === 'zh' ? '已删除 SourceMap' : 'SourceMap deleted')
      await loadSourceMaps()
      onRefreshReleases()
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Delete failed')
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {projects.length > 1 && (
            <AppSelect
              variant="pill"
              value={activeProjectId}
              onValueChange={onSelectProject}
              options={projects.map((p) => ({ value: p.id, label: p.name }))}
            />
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSmDefaultRel(releases[0]?.version || '')
              setSmDrawerOpen(true)
            }}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] err-row-hover whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{t(lang, 'uploadSourceMap')}</span>
          </button>
          <button
            type="button"
            onClick={() => setReleaseDrawerOpen(true)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white err-hover-primary whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t(lang, 'newRelease')}</span>
          </button>
        </div>
      </div>

      {/* Release Comparison Card */}
      {releases.length >= 2 && (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="h-4 w-4 text-[var(--primary-text)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {t(lang, 'compareReleases')}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-40">
                <AppSelect
                  value={fromVer}
                  onValueChange={setFromVer}
                  options={releases.map((r) => ({
                    value: r.version,
                    label: `${r.version} (#${r.deploySeq})`,
                  }))}
                />
              </div>
              <span className="text-xs text-[var(--text-3)]">→</span>
              <div className="w-40">
                <AppSelect
                  value={toVer}
                  onValueChange={setToVer}
                  options={releases.map((r) => ({
                    value: r.version,
                    label: `${r.version} (#${r.deploySeq})`,
                  }))}
                />
              </div>
            </div>
          </div>

          {compare && (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
                  <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'compareNew')}</div>
                  <div className="mt-1 text-lg font-semibold text-[var(--text)] tabular-nums">
                    {compare.newIssues.length}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t(lang, 'compareRegressed')}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-[var(--danger-text)] tabular-nums">
                    {compare.regressedIssues.length}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
                  <div className="text-[11px] text-[var(--text-3)]">
                    {t(lang, 'compareResolved')}
                  </div>
                  <div className="mt-1 text-lg font-semibold text-[var(--primary-text)] tabular-nums">
                    {compare.resolvedIssues.length}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5">
                  <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'compareDelta')}</div>
                  <div className="mt-1 text-lg font-semibold text-[var(--text)] tabular-nums">
                    {compare.eventDelta > 0 ? `+${compare.eventDelta}` : compare.eventDelta}
                    {compare.eventDeltaPercent !== null && (
                      <span className="ml-1 text-xs font-normal text-[var(--text-3)]">
                        ({compare.eventDeltaPercent >= 0 ? '+' : ''}
                        {compare.eventDeltaPercent.toFixed(0)}%)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {(compare.regressedIssues.length > 0 || compare.newIssues.length > 0) && (
                <div className="flex flex-wrap gap-2">
                  {[...compare.regressedIssues, ...compare.newIssues].slice(0, 6).map((is) => (
                    <button
                      key={is.id}
                      type="button"
                      onClick={() => onOpenIssue(is.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                    >
                      <span className="font-mono text-[var(--text-3)]">{is.shortCode}</span>
                      <span className="font-medium">{is.errorType}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Releases Sequence Table / Mobile Cards */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="border-b border-[var(--separator)] px-4 py-3 md:px-5">
          <h3 className="text-sm font-semibold text-[var(--text)]">{t(lang, 'releasesTitle')}</h3>
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                <th className="whitespace-nowrap py-3 pl-4 pr-3">{t(lang, 'deploySeqLabel')}</th>
                <th className="whitespace-nowrap py-3 px-3">Version</th>
                <th className="whitespace-nowrap py-3 px-3">Env</th>
                <th className="whitespace-nowrap py-3 px-3 text-right">Events</th>
                <th className="whitespace-nowrap py-3 px-3 text-right">{t(lang, 'compareNew')}</th>
                <th className="whitespace-nowrap py-3 px-3 text-right">
                  {t(lang, 'compareRegressed')}
                </th>
                <th className="whitespace-nowrap py-3 px-3 text-right">
                  {t(lang, 'compareResolved')}
                </th>
                <th className="whitespace-nowrap py-3 px-3 text-right">SourceMaps</th>
                <th className="whitespace-nowrap py-3 pl-3 pr-4 text-right">Deployed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {releases.map((r) => (
                <tr key={r.id} className="err-row-hover">
                  <td className="whitespace-nowrap py-3 pl-4 pr-3 font-mono text-xs font-semibold text-[var(--primary-text)] tabular-nums">
                    #{r.deploySeq}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-2">
                      <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                      <span className="font-mono font-semibold text-[var(--text)]">
                        {r.version}
                      </span>
                      {r.commitSha && (
                        <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-3)]">
                          {r.commitSha.slice(0, 7)}
                        </span>
                      )}
                    </div>
                    {r.notes && (
                      <p className="mt-0.5 max-w-md truncate text-xs text-[var(--text-3)]">
                        {r.notes}
                      </p>
                    )}
                  </td>
                  <td className="whitespace-nowrap py-3 px-3 text-xs text-[var(--text-2)]">
                    {r.environment}
                  </td>
                  <td className="whitespace-nowrap py-3 px-3 text-right font-semibold tabular-nums">
                    {formatCount(r.eventCount)}
                  </td>
                  <td className="whitespace-nowrap py-3 px-3 text-right tabular-nums text-[var(--text-2)]">
                    {r.newIssueCount}
                  </td>
                  <td className="whitespace-nowrap py-3 px-3 text-right tabular-nums text-[var(--danger-text)]">
                    {r.regressedCount}
                  </td>
                  <td className="whitespace-nowrap py-3 px-3 text-right tabular-nums text-[var(--primary-text)]">
                    {r.fixedIssueCount}
                  </td>
                  <td className="whitespace-nowrap py-3 px-3 text-right tabular-nums">
                    <button
                      type="button"
                      onClick={() => {
                        setSmDefaultRel(r.version)
                        setSmDrawerOpen(true)
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-[var(--fill)] px-2 py-0.5 text-xs text-[var(--text-2)] hover:text-[var(--text)]"
                    >
                      <FileCode2 className="h-3 w-3" />
                      <span>{r.sourceMapCount}</span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap py-3 pl-3 pr-4 text-right text-xs text-[var(--text-3)] tabular-nums">
                    {formatShortDateTime(r.deployedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile release list */}
        <div className="divide-y divide-[var(--separator)] md:hidden">
          {releases.map((r) => (
            <div key={r.id} className="space-y-1.5 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-[var(--primary-soft)] px-1.5 py-0.5 font-mono text-xs font-semibold text-[var(--primary-text)] tabular-nums">
                    #{r.deploySeq}
                  </span>
                  <span className="font-mono text-sm font-semibold text-[var(--text)]">
                    {r.version}
                  </span>
                </div>
                <span className="text-xs text-[var(--text-3)]">{r.environment}</span>
              </div>
              {r.notes && <p className="text-xs text-[var(--text-2)]">{r.notes}</p>}
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-3)] tabular-nums">
                <span>{formatCount(r.eventCount)} events</span>
                <span>+{r.newIssueCount} new</span>
                <span className="text-[var(--danger-text)]">{r.regressedCount} regressed</span>
                <span>{r.sourceMapCount} maps</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Uploaded Offline SourceMap Artifacts */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] px-4 py-3 md:px-5">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t(lang, 'sourceMapsTitle')}
            </h3>
            <p className="text-xs text-[var(--text-3)]">{t(lang, 'sourceMapsHint')}</p>
          </div>
        </div>
        {sourceMaps.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[var(--text-3)]">
            {t(lang, 'noSourceMaps')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {sourceMaps.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs md:px-5"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono font-semibold text-[var(--text)]">
                      {m.releaseVersion}
                    </span>
                    <span className="truncate font-mono text-[var(--text)]">{m.minifiedFile}</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                    {formatBytes(m.sizeBytes)} · {m.uploadedByName || 'System'} ·{' '}
                    {formatShortDateTime(m.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteMap(m)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  aria-label={t(lang, 'delete')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <ReleaseDrawer
        open={releaseDrawerOpen}
        projectId={activeProjectId}
        environments={activeProject?.environments ?? ['production', 'staging']}
        lang={lang}
        onClose={() => setReleaseDrawerOpen(false)}
        onCreated={onRefreshReleases}
      />

      <SourceMapDrawer
        open={smDrawerOpen}
        projectId={activeProjectId}
        releases={releases}
        defaultRelease={smDefaultRel}
        lang={lang}
        onClose={() => setSmDrawerOpen(false)}
        onUploaded={() => {
          void loadSourceMaps()
          onRefreshReleases()
        }}
      />
    </div>
  )
}
