import { useCallback, useEffect, useState } from 'react'
import {
  AlertOctagon,
  Archive,
  Bell,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Printer,
} from 'lucide-react'
import { ReleaseDrawer } from '@/components/ReleaseDrawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api, downloadAuthorizedFile } from '@/lib/api'
import { pickGroupFromHost, showToast } from '@/lib/host'
import { t, type Lang } from '@/lib/i18n'
import { formatDateTime } from '@/lib/utils'
import type { Project, Release, ReleaseCoverageReport } from '@/lib/types'

interface QaReleaseTabProps {
  project: Project
  lang: Lang
  onJumpToUnit: (unitId: string, locale: string) => void
  onDataChanged: () => void
}

export function QaReleaseTab({
  project,
  lang,
  onJumpToUnit,
  onDataChanged,
}: QaReleaseTabProps) {
  const [coverage, setCoverage] = useState<ReleaseCoverageReport | null>(null)
  const [releases, setReleases] = useState<Release[]>([])
  const [freezeOpen, setFreezeOpen] = useState(false)
  const [notifying, setNotifying] = useState(false)

  const canManage = project.myRole === 'admin'

  const loadData = useCallback(async () => {
    try {
      const [covRes, relRes] = await Promise.all([
        api.getCoverage(project.id),
        api.listReleases(project.id),
      ])
      setCoverage(covRes)
      setReleases(relRes.releases)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load release status')
    }
  }, [project.id])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleExportZip = async (releaseId?: string, locales?: string[]) => {
    try {
      const sp = new URLSearchParams()
      if (releaseId) sp.set('releaseId', releaseId)
      if (locales && locales.length > 0) sp.set('locales', locales.join(','))
      await downloadAuthorizedFile(
        `/projects/${encodeURIComponent(project.id)}/export/zip?${sp.toString()}`,
        `${project.slug}-${releaseId ? 'release' : 'latest'}.zip`,
      )
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed')
    }
  }

  const handleExportMissingCsv = async () => {
    try {
      await downloadAuthorizedFile(
        `/projects/${encodeURIComponent(project.id)}/reports/missing.csv`,
        `${project.slug}-missing-report.csv`,
      )
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Export failed')
    }
  }

  const handleNotifyGroup = async () => {
    let dialogId = project.notifyDialogId || 0
    if (!dialogId) {
      const grp = await pickGroupFromHost()
      if (!grp) return
      dialogId = grp.dialogId
    }
    setNotifying(true)
    try {
      await api.notifyBlockers(project.id, dialogId)
      showToast('success', t(lang, 'notifySent'))
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Notification failed')
    } finally {
      setNotifying(false)
    }
  }

  const exportAuthorizedLocales =
    project.myRole === 'admin' || project.myRole === 'developer'
      ? undefined
      : project.myLocales

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--text)]">
            {t(lang, 'coverageByLocale')}
          </h2>
          <p className="text-xs text-[var(--text-3)]">
            {project.name} · {lang === 'zh' ? '总覆盖率' : 'Overall'}{' '}
            <span className="font-semibold tabular-nums text-[var(--primary-text)]">
              {coverage?.overallCoverage ?? 0}%
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] l10n-hover-button"
          >
            <Printer className="h-3.5 w-3.5" />
            {t(lang, 'printChecklist')}
          </button>
          <button
            type="button"
            onClick={handleExportMissingCsv}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] l10n-hover-button"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {t(lang, 'exportMissingCsv')}
          </button>
          <button
            type="button"
            onClick={() => void handleExportZip(undefined, exportAuthorizedLocales)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] l10n-hover-button"
          >
            <Archive className="h-3.5 w-3.5" />
            {t(lang, 'exportZip')}
          </button>
          {canManage && (
            <>
              <button
                type="button"
                disabled={notifying}
                onClick={handleNotifyGroup}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--info-soft)] px-3 text-xs font-medium text-[var(--info-text)] disabled:opacity-50"
              >
                <Bell className="h-3.5 w-3.5" />
                {t(lang, 'notifyGroup')}
              </button>
              <button
                type="button"
                onClick={() => setFreezeOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white l10n-hover-primary"
              >
                <Lock className="h-3.5 w-3.5" />
                {t(lang, 'freezeRelease')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Print Checklist Header (only visible in print) */}
      <div className="print-only hidden border-b pb-3">
        <h1 className="text-lg font-bold">
          {project.name} — {t(lang, 'printChecklist')}
        </h1>
        <p className="text-xs">
          Branch: {project.branch} | Source: {project.sourceLocale} | Overall Coverage:{' '}
          {coverage?.overallCoverage ?? 0}% | Generated: {new Date().toISOString()}
        </p>
      </div>

      {/* Coverage Matrix */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {(coverage?.locales || []).map((lc) => (
          <div key={lc.locale} className="rounded-2xl bg-[var(--block)] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold text-[var(--text)]">
                  {lc.locale}
                </span>
                {lc.readyForRelease ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                    <CheckCircle2 className="h-3 w-3" />
                    Ready
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                    <AlertOctagon className="h-3 w-3" />
                    {lc.hardErrors > 0
                      ? `${lc.hardErrors} ${lang === 'zh' ? '硬错' : 'errors'}`
                      : `${lc.totalActive - lc.approved} ${lang === 'zh' ? '未完' : 'open'}`}
                  </span>
                )}
              </div>
              <span className="text-lg font-semibold tabular-nums text-[var(--primary-text)]">
                {lc.coveragePercent}%
              </span>
            </div>

            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--fill)]">
              <div
                className="h-full rounded-full bg-[var(--brand)]"
                style={{ width: `${Math.min(100, lc.coveragePercent)}%` }}
              />
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 text-xs tabular-nums">
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'statusApproved')}</div>
                <div className="font-semibold text-[var(--primary-text)]">
                  {lc.approved}/{lc.totalActive}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'statusPendingReview')}</div>
                <div className="font-semibold text-[var(--info-text)]">{lc.pendingReview}</div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--text-3)]">{t(lang, 'qaBlockers')}</div>
                <div
                  className={`font-semibold ${
                    lc.hardErrors > 0 ? 'text-[var(--danger-text)]' : 'text-[var(--text-2)]'
                  }`}
                >
                  {lc.hardErrors}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Blockers Table / Mobile Cards */}
      <div className="space-y-2.5">
        <h3 className="text-[15px] font-semibold text-[var(--text)]">
          {t(lang, 'blockersList')} ({coverage?.blockers?.length ?? 0})
        </h3>
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {(coverage?.blockers?.length ?? 0) === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--primary-text)]">
              <CheckCircle2 className="mx-auto mb-1.5 h-6 w-6" />
              {lang === 'zh' ? '所有语言与质检项均已就绪，可直接冻结发布' : 'All locales and QA checks passed — ready to freeze release'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                    <th className="py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">Locale</th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">Key Path</th>
                    <th className="px-3 py-2.5 font-medium whitespace-nowrap">Status</th>
                    <th className="py-2.5 pl-3 pr-4 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {(coverage?.blockers || []).slice(0, 50).map((b, idx) => (
                    <tr
                      key={`${b.unitId}-${b.locale}-${idx}`}
                      onClick={() => onJumpToUnit(b.unitId, b.locale)}
                      className="l10n-row-hover cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pl-4 pr-3 font-mono text-xs font-medium whitespace-nowrap text-[var(--text)]">
                        {b.locale}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-[var(--text)]">
                        {b.keyPath}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <StatusBadge status={b.status} lang={lang} />
                      </td>
                      <td
                        className={`py-2.5 pl-3 pr-4 text-xs ${
                          b.hardErrors > 0 ? 'font-medium text-[var(--danger-text)]' : 'text-[var(--text-2)]'
                        }`}
                      >
                        {b.reason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Frozen Releases List */}
      <div className="space-y-2.5">
        <h3 className="text-[15px] font-semibold text-[var(--text)]">
          {t(lang, 'releasesList')} ({releases.length})
        </h3>
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          {releases.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-3)]">{t(lang, 'noData')}</div>
          ) : (
            <div className="divide-y divide-[var(--separator)]">
              {releases.map((rel) => (
                <div
                  key={rel.id}
                  className="l10n-row-hover flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-[var(--text)]">
                        {rel.versionTag}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                        <Lock className="h-3 w-3" />
                        {t(lang, 'frozenBadge')}
                      </span>
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--text-2)]">
                        {rel.overallCoverage}%
                      </span>
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-3)]">
                        policy: {rel.fallbackPolicy}
                      </span>
                    </div>
                    {rel.notes && (
                      <p className="mt-1 text-xs text-[var(--text-2)]">{rel.notes}</p>
                    )}
                    <div className="mt-1 text-[11px] text-[var(--text-3)]">
                      {rel.createdByName} · {formatDateTime(rel.createdAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleExportZip(rel.id, exportAuthorizedLocales)}
                    className="no-print inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] l10n-hover-button"
                  >
                    <Download className="h-3.5 w-3.5" />
                    ZIP
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ReleaseDrawer
        open={freezeOpen}
        onOpenChange={setFreezeOpen}
        projectId={project.id}
        coverage={coverage}
        lang={lang}
        onFrozen={() => {
          void loadData()
          onDataChanged()
        }}
      />
    </div>
  )
}
