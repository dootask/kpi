import { useState } from 'react'
import {
  CheckSquare,
  Copy,
  Edit3,
  Info,
  Lock,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CohortMatrix, FunnelChart } from '@/components/Charts'
import type { CohortResult, FunnelRunResult, FunnelSpec } from '@/lib/types'
import type { Dict } from '@/lib/i18n'
import { formatNumber, formatPercent } from '@/lib/utils'

export function FunnelsCohortsPage({
  funnels,
  selectedFunnelId,
  onSelectFunnel,
  funnelResult,
  cohort,
  dict,
  onNewFunnel,
  onEditFunnel,
  onDuplicateFunnel,
  onDeleteFunnel,
  onCreateTaskFromFunnel,
}: {
  funnels: FunnelSpec[]
  selectedFunnelId: string
  onSelectFunnel: (id: string) => void
  funnelResult: FunnelRunResult | null
  cohort: CohortResult | null
  dict: Dict
  onNewFunnel: () => void
  onEditFunnel: (f: FunnelSpec) => void
  onDuplicateFunnel: (f: FunnelSpec) => void
  onDeleteFunnel: (f: FunnelSpec) => void
  onCreateTaskFromFunnel: (res: FunnelRunResult) => void
}) {
  const [subTab, setSubTab] = useState<'funnel' | 'cohort'>('funnel')
  const activeFunnel = funnels.find((f) => f.id === selectedFunnelId) || funnels[0] || null

  return (
    <div className="space-y-4">
      {/* Sub-tab switcher: concentric rounded-[12px] p-0.5 + rounded-[10px] h-[28px] */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setSubTab('funnel')}
            className={`inline-flex h-[28px] items-center rounded-[10px] px-3.5 text-xs font-medium transition-colors ${
              subTab === 'funnel'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            {dict.funnels.subFunnel}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('cohort')}
            className={`inline-flex h-[28px] items-center rounded-[10px] px-3.5 text-xs font-medium transition-colors ${
              subTab === 'cohort'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            {dict.funnels.subCohort}
          </button>
        </div>

        {subTab === 'funnel' && (
          <div className="flex flex-wrap items-center gap-2">
            {funnels.length > 0 && (
              <AppSelect
                variant="pill"
                value={activeFunnel?.id || ''}
                onValueChange={onSelectFunnel}
                options={funnels.map((f) => ({ value: f.id, label: f.name }))}
              />
            )}
            {activeFunnel && (
              <>
                <button
                  type="button"
                  onClick={() => onEditFunnel(activeFunnel)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] pa-row-hover"
                >
                  <Edit3 className="h-3.5 w-3.5 text-[var(--text-2)]" />
                  {dict.common.edit}
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicateFunnel(activeFunnel)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text)] pa-row-hover"
                >
                  <Copy className="h-3.5 w-3.5 text-[var(--text-2)]" />
                  {dict.common.duplicate}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteFunnel(activeFunnel)}
                  className="inline-flex h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10 items-center justify-center rounded-lg bg-[var(--block)] text-[var(--text-2)] pa-row-hover hover:text-[var(--danger-text)]"
                  aria-label={dict.common.delete}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onNewFunnel}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pa-hover-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              {dict.funnels.newFunnel}
            </button>
          </div>
        )}
      </div>

      {subTab === 'funnel' ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-xl bg-[var(--block)] px-4 py-3 text-xs text-[var(--text-2)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--info-text)]" />
            <span>{dict.funnels.funnelRuleNote}</span>
          </div>

          {funnelResult ? (
            <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-[var(--text)]">
                    {funnelResult.funnelName}
                  </h3>
                  <div className="mt-0.5 text-xs tabular-nums text-[var(--text-3)]">
                    {funnelResult.dateFrom} ~ {funnelResult.dateTo} · 30m idle split
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onCreateTaskFromFunnel(funnelResult)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pa-hover-button"
                >
                  <CheckSquare className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  {dict.common.turnIntoTask}
                </button>
              </div>

              {/* Funnel KPI summary */}
              <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs text-[var(--text-3)]">{dict.funnels.entered}</div>
                  <div className="mt-1 text-xl font-bold tabular-nums text-[var(--text)]">
                    {funnelResult.suppressed && funnelResult.enteredSessions === null ? (
                      <span className="inline-flex items-center gap-1 text-sm text-[var(--warning-text)]">
                        <Lock className="h-3.5 w-3.5" />
                        {dict.common.suppressedBadge}
                      </span>
                    ) : (
                      formatNumber(funnelResult.enteredSessions)
                    )}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs text-[var(--text-3)]">{dict.funnels.completed}</div>
                  <div className="mt-1 text-xl font-bold tabular-nums text-[var(--text)]">
                    {funnelResult.suppressed && funnelResult.completedSessions === null ? (
                      <span className="inline-flex items-center gap-1 text-sm text-[var(--warning-text)]">
                        <Lock className="h-3.5 w-3.5" />
                        {dict.common.suppressedBadge}
                      </span>
                    ) : (
                      formatNumber(funnelResult.completedSessions)
                    )}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                  <div className="text-xs text-[var(--text-3)]">{dict.funnels.overallRate}</div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-xl font-bold tabular-nums text-[var(--primary-text)]">
                      {funnelResult.overallConversion !== null
                        ? formatPercent(funnelResult.overallConversion)
                        : funnelResult.suppressed
                          ? dict.common.suppressedBadge
                          : '—'}
                    </span>
                    {funnelResult.conversionDeltaPct !== null && (
                      <span
                        className={`text-xs font-medium tabular-nums ${
                          funnelResult.conversionDeltaPct >= 0
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--danger-text)]'
                        }`}
                      >
                        {funnelResult.conversionDeltaPct >= 0 ? '+' : ''}
                        {funnelResult.conversionDeltaPct.toFixed(1)}pp
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <FunnelChart result={funnelResult} dict={dict} />
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
              {dict.common.empty}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {!cohort ? (
            <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-sm text-[var(--text-3)]">
              {dict.common.empty}
            </div>
          ) : !cohort.retentionAvailable ? (
            <div className="rounded-2xl bg-[var(--block)] p-6">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {dict.funnels.cohortUnavailableTitle}
                  </h3>
                  <p className="text-xs leading-relaxed text-[var(--text-2)]">
                    {cohort.unavailableReason === 'anonymous_pv_no_persistent_id'
                      ? dict.funnels.cohortUnavailableAnon
                      : dict.funnels.cohortUnavailableNone}
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1 text-xs tabular-nums text-[var(--text-3)]">
                    <span>
                      {dict.overview.consentCoverage}: {formatPercent(cohort.consentCoveragePct)}
                    </span>
                    <span>
                      {dict.overview.anonPvNote}: {formatNumber(cohort.anonPageviews)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl bg-[var(--block)] p-4">
                  <div className="text-xs text-[var(--text-2)]">{dict.funnels.cohortDay1}</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                    {formatPercent(cohort.day1AvgRate)}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-3)]">
                    Observed cohorts: {cohort.day1ObservedCohorts}
                  </div>
                </div>
                <div className="rounded-2xl bg-[var(--block)] p-4">
                  <div className="text-xs text-[var(--text-2)]">{dict.funnels.cohortDay7}</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                    {formatPercent(cohort.day7AvgRate)}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-3)]">
                    Observed cohorts: {cohort.day7ObservedCohorts}
                  </div>
                </div>
                <div className="rounded-2xl bg-[var(--block)] p-4">
                  <div className="text-xs text-[var(--text-2)]">{dict.overview.consentCoverage}</div>
                  <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text)]">
                    {formatPercent(cohort.consentCoveragePct)}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-3)]">
                    Consented visitors: {formatNumber(cohort.consentedVisitors)} (excludes historical CSV)
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[var(--block)] p-4 md:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    {dict.funnels.cohortTitle}
                  </h3>
                  <span className="text-xs tabular-nums text-[var(--text-3)]">
                    Ref date: {cohort.referenceDate}
                  </span>
                </div>
                <CohortMatrix cohort={cohort} dict={dict} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
