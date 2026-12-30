import { useState } from 'react'
import { Edit3, Plus, ShieldCheck, Target, Trash2 } from 'lucide-react'
import { BadgeCount } from '@/components/BadgeCount'
import { AppSelect } from '@/components/AppSelect'
import type { EventRecord, EventSpec, IngestHealthSummary } from '@/lib/types'
import type { Dict } from '@/lib/i18n'
import { formatNumber } from '@/lib/utils'

export function EventsPage({
  specs,
  recent,
  health,
  eventFilter,
  onEventFilterChange,
  dict,
  onNewSpec,
  onEditSpec,
  onDeleteSpec,
  onOpenDebugger,
}: {
  specs: EventSpec[]
  recent: EventRecord[]
  health: IngestHealthSummary | null
  eventFilter: string
  onEventFilterChange: (v: string) => void
  dict: Dict
  onNewSpec: () => void
  onEditSpec: (spec: EventSpec) => void
  onDeleteSpec: (spec: EventSpec) => void
  onOpenDebugger: () => void
}) {
  const [search, setSearch] = useState('')
  const filteredSpecs = specs.filter(
    (s) =>
      !search.trim() ||
      s.eventName.toLowerCase().includes(search.toLowerCase()) ||
      s.displayName.toLowerCase().includes(search.toLowerCase()),
  )

  return (
    <div className="space-y-4">
      {/* Ingest health summary bar */}
      {health && (
        <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">{dict.events.ingestHealth}</h3>
              <p className="mt-0.5 text-xs text-[var(--text-3)]">{dict.events.propAllowlistHint}</p>
            </div>
            <button
              type="button"
              onClick={onOpenDebugger}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pa-hover-button"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              {dict.common.sdkDebugger}
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">Accepted</div>
              <div className="mt-1 text-base font-semibold tabular-nums text-[var(--primary-text)]">
                {formatNumber(health.totalAccepted)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{dict.overview.botFiltered}</div>
              <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                {formatNumber(health.totalBotFiltered)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{dict.overview.consentDropped}</div>
              <div className="mt-1 text-base font-semibold tabular-nums text-[var(--warning-text)]">
                {formatNumber(health.totalConsentDropped)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{dict.overview.dedupCount}</div>
              <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                {formatNumber(health.totalDedup)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-3">
              <div className="text-[11px] text-[var(--text-3)]">{dict.events.quotaUsage}</div>
              <div className="mt-1 text-base font-semibold tabular-nums text-[var(--text)]">
                {formatNumber(health.todayAccepted)} / {formatNumber(health.dailyQuota)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Event dictionary */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 md:px-5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">{dict.events.dictionaryTitle}</h3>
            <BadgeCount count={filteredSpecs.length} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="pa-input w-44 sm:w-56"
              placeholder={dict.common.search}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              onClick={onNewSpec}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pa-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              {dict.events.addSpec}
            </button>
          </div>
        </div>

        {/* Desktop table */}
        <div className="hidden md:block">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-t border-[var(--separator)] text-[var(--text-3)]">
                <th className="whitespace-nowrap py-2.5 pl-5 pr-3 font-medium">{dict.events.eventName}</th>
                <th className="whitespace-nowrap px-3 py-2.5 font-medium">{dict.events.displayName}</th>
                <th className="whitespace-nowrap px-3 py-2.5 font-medium">{dict.events.category}</th>
                <th className="whitespace-nowrap px-3 py-2.5 font-medium">{dict.events.props}</th>
                <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">Count</th>
                <th className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right font-medium">{dict.common.actions}</th>
              </tr>
            </thead>
            <tbody>
              {filteredSpecs.map((sp) => (
                <tr key={sp.id} className="border-t border-[var(--separator)] pa-row-hover">
                  <td className="whitespace-nowrap py-2.5 pl-5 pr-3 font-mono font-medium text-[var(--text)]">
                    <span className="inline-flex items-center gap-1.5">
                      {sp.eventName}
                      {sp.isGoal && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 font-sans text-[10px] font-medium text-[var(--primary-text)]">
                          <Target className="h-2.5 w-2.5" />
                          {dict.events.goalBadge}
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-[var(--text)]">{sp.displayName}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-[var(--text-2)]">{sp.category}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {sp.propSchema.length === 0 ? (
                        <span className="text-[var(--text-4)]">—</span>
                      ) : (
                        sp.propSchema.map((p) => (
                          <span
                            key={p.name}
                            className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
                          >
                            {p.name}:{p.type}
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums text-[var(--text)]">
                    {formatNumber(sp.eventCount)}
                  </td>
                  <td className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditSpec(sp)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] pa-hover-fill"
                        aria-label={dict.common.edit}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSpec(sp)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] pa-hover-fill hover:text-[var(--danger-text)]"
                        aria-label={dict.common.delete}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="divide-y divide-[var(--separator)] border-t border-[var(--separator)] md:hidden">
          {filteredSpecs.map((sp) => (
            <div key={sp.id} className="space-y-1.5 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs font-semibold text-[var(--text)]">
                    {sp.eventName}
                  </div>
                  <div className="text-xs text-[var(--text-2)]">{sp.displayName}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-xs font-semibold tabular-nums text-[var(--text)]">
                    {formatNumber(sp.eventCount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onEditSpec(sp)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSpec(sp)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
                <span>{sp.category}</span>
                {sp.isGoal && (
                  <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary-text)]">
                    {dict.events.goalBadge}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Recent sanitized events stream */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 md:px-5">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">{dict.events.recentTitle}</h3>
            <BadgeCount count={recent.length} tone="primary" />
          </div>
          <AppSelect
            variant="pill"
            value={eventFilter}
            onValueChange={onEventFilterChange}
            options={[
              { value: '', label: dict.common.all },
              ...specs.map((s) => ({ value: s.eventName, label: `${s.displayName} (${s.eventName})` })),
            ]}
          />
        </div>

        {recent.length === 0 ? (
          <div className="px-4 pb-6 pt-2 text-center text-xs text-[var(--text-3)]">
            {dict.common.empty}
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-t border-[var(--separator)] text-[var(--text-3)]">
                    <th className="whitespace-nowrap py-2.5 pl-5 pr-3 font-medium">{dict.events.eventName}</th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-medium">{dict.events.pathTemplate}</th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-medium">{dict.events.referrerHost}</th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-medium">{dict.events.props}</th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-medium">{dict.events.sessionId}</th>
                    <th className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right font-medium">{dict.events.occurredAt}</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.slice(0, 40).map((ev) => (
                    <tr key={ev.id} className="border-t border-[var(--separator)] pa-row-hover">
                      <td className="whitespace-nowrap py-2.5 pl-5 pr-3 font-mono font-medium text-[var(--text)]">
                        {ev.eventName}
                      </td>
                      <td className="max-w-[180px] truncate px-3 py-2.5 font-mono text-[var(--text-2)]">
                        {ev.pathTemplate}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-[var(--text-2)]">
                        {ev.utmSource ? `utm:${ev.utmSource}` : ev.referrerHost}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {Object.entries(ev.props).map(([k, v]) => (
                            <span
                              key={k}
                              className="rounded bg-[var(--fill)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
                            >
                              {k}={v}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[var(--text-3)]">
                        {ev.sessionId || '—'}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pl-3 pr-5 text-right tabular-nums text-[var(--text-3)]">
                        {ev.occurredAt.replace('T', ' ').slice(0, 16)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-[var(--separator)] border-t border-[var(--separator)] md:hidden">
              {recent.slice(0, 25).map((ev) => (
                <div key={ev.id} className="space-y-1 px-4 py-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[var(--text)]">{ev.eventName}</span>
                    <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                      {ev.occurredAt.replace('T', ' ').slice(5, 16)}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-[var(--text-2)]">{ev.pathTemplate}</div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)]">
                    <span>{ev.utmSource ? `utm:${ev.utmSource}` : ev.referrerHost}</span>
                    <span>{ev.deviceType}</span>
                    <span className="font-mono">{ev.sessionId}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
