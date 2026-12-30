import { useEffect, useState } from 'react'
import { Globe, Plus, Settings2, ShieldCheck, Terminal, Trash2 } from 'lucide-react'
import { fetchHostUsers, openHostUserCard, type HostUserSummary } from '@/lib/host'
import type { Site } from '@/lib/types'
import type { Dict } from '@/lib/i18n'
import { formatNumber } from '@/lib/utils'

export function SitesPage({
  sites,
  activeSiteId,
  dict,
  onSelectSite,
  onNewSite,
  onEditSite,
  onOpenDebugger,
  onDeleteSite,
}: {
  sites: Site[]
  activeSiteId: string
  dict: Dict
  onSelectSite: (id: string) => void
  onNewSite: () => void
  onEditSite: (s: Site) => void
  onOpenDebugger: (s: Site) => void
  onDeleteSite: (s: Site) => void
}) {
  const [userMap, setUserMap] = useState<Record<number, HostUserSummary>>({})

  useEffect(() => {
    const ids = sites.flatMap((s) => (s.members || []).map((m) => m.userId))
    if (ids.length === 0) return
    fetchHostUsers(ids).then((list) => {
      const m: Record<number, HostUserSummary> = {}
      for (const u of list) m[u.userid] = u
      setUserMap(m)
    })
  }, [sites])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text)]">{dict.sites.title}</h2>
        <button
          type="button"
          onClick={onNewSite}
          className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pa-hover-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          {dict.sites.newSite}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {sites.map((site) => {
          const isSelected = site.id === activeSiteId
          const quotaPct =
            site.dailyEventQuota > 0
              ? Math.min(100, Math.round((site.todayEvents * 100) / site.dailyEventQuota))
              : 0
          return (
            <div
              key={site.id}
              onClick={() => onSelectSite(site.id)}
              className={`pa-card-hover cursor-pointer rounded-2xl bg-[var(--block)] p-4 md:p-5 ${
                isSelected ? 'ring-1 ring-[var(--brand)]' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Globe className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                    <h3 className="truncate text-sm font-semibold text-[var(--text)]">{site.name}</h3>
                    <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--primary-text)]">
                      {site.consentMode === 'consent_required'
                        ? dict.common.consentRequired
                        : dict.common.anonymousPv}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-[var(--text-2)]">
                    {site.description || site.slug}
                  </p>
                </div>

                <div
                  className="flex shrink-0 items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onOpenDebugger(site)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] pa-hover-fill"
                    title={dict.common.sdkDebugger}
                  >
                    <Terminal className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditSite(site)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] pa-hover-fill"
                    title={dict.sites.editSite}
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSite(site)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] pa-hover-fill hover:text-[var(--danger-text)]"
                    title={dict.common.delete}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                {site.domainAllowlist.map((d) => (
                  <span
                    key={d}
                    className="rounded-md bg-[var(--block-2)] px-2 py-0.5 font-mono text-[var(--text-2)]"
                  >
                    {d}
                  </span>
                ))}
                {site.botFilterEnabled && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--info-soft)] px-2 py-0.5 text-[var(--info-text)]">
                    <ShieldCheck className="h-3 w-3" />
                    Bot Filter
                  </span>
                )}
              </div>

              {/* Quota bar */}
              <div className="mt-3.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] tabular-nums text-[var(--text-3)]">
                  <span>{dict.events.quotaUsage}</span>
                  <span>
                    {formatNumber(site.todayEvents)} / {formatNumber(site.dailyEventQuota)} ({quotaPct}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className="h-full rounded-full bg-[var(--brand)]"
                    style={{ width: `${Math.max(2, quotaPct)}%` }}
                  />
                </div>
              </div>

              {/* Members */}
              {site.members && site.members.length > 0 && (
                <div
                  className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--separator)] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  {site.members.map((m) => {
                    const prof = userMap[m.userId]
                    const name = prof?.nickname || m.userName
                    return (
                      <button
                        key={m.userId}
                        type="button"
                        onClick={() => openHostUserCard(m.userId)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--block-2)] py-0.5 pl-1 pr-2 text-[11px] text-[var(--text-2)] pa-hover-fill"
                      >
                        {prof?.avatar ? (
                          <img
                            src={prof.avatar}
                            alt={name}
                            className="h-5 w-5 rounded-full object-cover"
                          />
                        ) : (
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
                            {name.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span className="max-w-[100px] truncate">{name}</span>
                        <span className="text-[10px] text-[var(--text-3)]">{m.role}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
