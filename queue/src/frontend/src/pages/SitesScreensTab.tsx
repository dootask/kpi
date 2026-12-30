import {
  Ban,
  CopyPlus,
  Download,
  Edit3,
  Monitor,
  Plus,
  QrCode,
  Settings2,
  Upload,
} from 'lucide-react'
import { WindowStatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { QueueItem, ScreenGrant, Site, WindowItem } from '@/lib/types'

export function SitesScreensTab({
  sites,
  site,
  queues,
  windows,
  grants,
  onSelectSite,
  onRefresh,
  onCreateSite,
  onEditSite,
  onAddQueue,
  onEditQueue,
  onAddWindow,
  onEditWindow,
  onOpenCSVImport,
  onCreateGrant,
  onShareGrant,
}: {
  sites: Site[]
  site: Site
  queues: QueueItem[]
  windows: WindowItem[]
  grants: ScreenGrant[]
  onSelectSite: (id: string) => void
  onRefresh: () => void
  onCreateSite: () => void
  onEditSite: (s: Site) => void
  onAddQueue: () => void
  onEditQueue: (q: QueueItem) => void
  onAddWindow: () => void
  onEditWindow: (w: WindowItem) => void
  onOpenCSVImport: () => void
  onCreateGrant: () => void
  onShareGrant: (g: ScreenGrant) => void
}) {
  const { t } = useI18n()
  const canManage = site.my_role === 'admin' || site.my_role === 'site_manager'

  const handleClone = async (src: Site) => {
    try {
      const res = await api.cloneSite(src.id, {
        name: `${src.name} (${new Date().getMonth() + 1}/${new Date().getDate()})`,
      })
      void showToast('success', t('siteSaved'))
      onRefresh()
      onSelectSite(res.site.id)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleRevokeGrant = async (g: ScreenGrant) => {
    const ok = await confirmAction({
      title: t('revokeConfirmTitle'),
      content: t('revokeConfirmBody'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.revokeGrant(g.id)
      void showToast('info', t('grantRevokedToast'))
      onRefresh()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  const handleExportConfig = async () => {
    try {
      await api.downloadCSV(
        `/sites/${site.id}/export/config.csv`,
        `queue-config-${site.code}.csv`,
      )
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <div className="space-y-4">
      {/* Site Summary & Actions Card */}
      <div className="rounded-2xl bg-[var(--block)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-[var(--text)]">
                {site.name}
              </h3>
              <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                {site.code}
              </span>
              {site.is_template && (
                <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]">
                  {t('templateTag')}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-2)]">
              <span>{site.timezone}</span>
              <span>
                {site.open_time}–{site.close_time}
                {site.lunch_start && site.lunch_end
                  ? ` (${t('siteLunch')} ${site.lunch_start}–${site.lunch_end})`
                  : ''}
              </span>
              <span>
                {t('sitePriorityRatio').split('（')[0]}: {site.priority_ratio_normal}:
                {site.priority_ratio_vip}
              </span>
              <span>
                {t('siteAllowRemote')}:{' '}
                <strong>{site.allow_remote_take ? 'ON' : 'OFF'}</strong>
              </span>
            </div>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onEditSite(site)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>{t('editSite')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleClone(site)}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill"
              >
                <CopyPlus className="h-3.5 w-3.5" />
                <span>{t('cloneTemplate')}</span>
              </button>
              <button
                type="button"
                onClick={onOpenCSVImport}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{t('importCsv')}</span>
              </button>
              <button
                type="button"
                onClick={handleExportConfig}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t('exportCsv')}</span>
              </button>
              <button
                type="button"
                onClick={onCreateSite}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white qd-hover-primary"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('newSite')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Quick Site & Template Switcher Pills */}
        {sites.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--separator)] pt-3">
            {sites.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSite(s.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  s.id === site.id
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--fill)] text-[var(--text-2)] qd-hover-fill'
                }`}
              >
                <span>{s.name}</span>
                {s.is_template && (
                  <span className="text-[10px] opacity-75">
                    ({t('templateTag')})
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Queues & Windows Side-by-Side */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Queues */}
        <div className="rounded-2xl bg-[var(--block)] p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('queuesSection')}
            </h3>
            {canManage && (
              <button
                type="button"
                onClick={onAddQueue}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] qd-hover-fill"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addQueue')}</span>
              </button>
            )}
          </div>
          <div className="space-y-2">
            {queues.map((q) => (
              <div
                key={q.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-xs font-bold text-[var(--primary-text)]">
                      {q.prefix}
                    </span>
                    <span className="truncate text-sm font-medium text-[var(--text)]">
                      {q.name}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-3)]">
                      {q.code}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-[var(--text-3)]">
                    {t('queueStopTime')}: {q.stop_issue_time} · Max{' '}
                    {q.max_waiting} · {q.priority_ratio_normal}:
                    {q.priority_ratio_vip}
                  </div>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => onEditQueue(q)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] qd-hover-fill hover:text-[var(--text)]"
                    aria-label={t('edit')}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Windows */}
        <div className="rounded-2xl bg-[var(--block)] p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('windowsSection')}
            </h3>
            {canManage && (
              <button
                type="button"
                onClick={onAddWindow}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] qd-hover-fill"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addWindow')}</span>
              </button>
            )}
          </div>
          <div className="space-y-2">
            {windows.map((w) => {
              const skillPrefixes = w.skill_queue_ids
                .map((qid) => queues.find((q) => q.id === qid)?.prefix)
                .filter(Boolean)
              return (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium text-[var(--text)]">
                        {w.name}
                      </span>
                      <WindowStatusBadge status={w.status} />
                      <span className="text-xs text-[var(--text-3)]">
                        {w.zone}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-3)]">
                      <span>{w.clerk_name || '—'}</span>
                      <span>
                        Skills:{' '}
                        {skillPrefixes.length > 0
                          ? skillPrefixes.join(', ')
                          : '—'}
                      </span>
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => onEditWindow(w)}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] qd-hover-fill hover:text-[var(--text)]"
                      aria-label={t('edit')}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Screen & Kiosk Grants Section */}
      <div className="rounded-2xl bg-[var(--block)] p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('screensSection')}
          </h3>
          {canManage && (
            <button
              type="button"
              onClick={onCreateGrant}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white qd-hover-primary"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>{t('issueScreenGrant')}</span>
            </button>
          )}
        </div>

        {grants.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-3)]">
            {t('noData')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {grants.map((g) => (
              <div
                key={g.id}
                className="flex flex-col justify-between gap-3 rounded-xl bg-[var(--block-2)] p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)]">
                      {g.grant_type === 'screen' ? (
                        <Monitor className="h-4 w-4" />
                      ) : (
                        <QrCode className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--text)]">
                        {g.name}
                      </div>
                      <div className="text-xs text-[var(--text-3)]">
                        {g.grant_type === 'screen'
                          ? t('grantTypeScreen')
                          : t('grantTypeKiosk')}
                        {g.zone ? ` · ${g.zone}` : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium ${
                      g.is_active
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                    }`}
                  >
                    {g.is_active ? t('grantActive') : t('grantRevoked')}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-2.5">
                  <span className="font-mono text-[11px] text-[var(--text-3)]">
                    {g.token_preview}
                  </span>
                  <div className="flex items-center gap-2">
                    {g.is_active && (
                      <button
                        type="button"
                        onClick={() => onShareGrant(g)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] qd-hover-fill"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        <span>{t('shareAndEmbed')}</span>
                      </button>
                    )}
                    {g.is_active && canManage && (
                      <button
                        type="button"
                        onClick={() => handleRevokeGrant(g)}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>{t('revokeGrant')}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
