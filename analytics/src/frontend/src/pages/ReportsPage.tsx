import {
  BellRing,
  Bookmark,
  Edit3,
  FileSpreadsheet,
  Play,
  Plus,
  QrCode,
  Share2,
  ShieldOff,
  Trash2,
} from 'lucide-react'
import { BadgeCount } from '@/components/BadgeCount'
import type { AlertRule, ImportRun, ReportGrant, SavedView } from '@/lib/types'
import type { Dict } from '@/lib/i18n'

export function ReportsPage({
  shares,
  alerts,
  imports,
  views,
  dict,
  onNewShare,
  onInspectShare,
  onRevokeShare,
  onNewAlert,
  onEditAlert,
  onDeleteAlert,
  onEvaluateAlert,
  onOpenImport,
  onSaveView,
  onApplyView,
  onDeleteView,
}: {
  shares: ReportGrant[]
  alerts: AlertRule[]
  imports: ImportRun[]
  views: SavedView[]
  dict: Dict
  onNewShare: () => void
  onInspectShare: (g: ReportGrant) => void
  onRevokeShare: (g: ReportGrant) => void
  onNewAlert: () => void
  onEditAlert: (r: AlertRule) => void
  onDeleteAlert: (r: AlertRule) => void
  onEvaluateAlert: (r: AlertRule) => void
  onOpenImport: () => void
  onSaveView: () => void
  onApplyView: (v: SavedView) => void
  onDeleteView: (v: SavedView) => void
}) {
  const statusBadge = (st: ReportGrant['status']) => {
    if (st === 'active')
      return <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">{dict.common.active}</span>
    if (st === 'revoked')
      return <span className="rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">{dict.common.revoked}</span>
    return <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-3)]">{st}</span>
  }

  return (
    <div className="space-y-4">
      {/* Frozen report shares */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 md:px-5">
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-[var(--primary-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">{dict.reports.sharesTitle}</h3>
            <BadgeCount count={shares.filter((s) => s.status === 'active').length} tone="primary" />
          </div>
          <button
            type="button"
            onClick={onNewShare}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pa-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            {dict.reports.newShare}
          </button>
        </div>

        {shares.length === 0 ? (
          <div className="px-4 pb-6 pt-2 text-center text-xs text-[var(--text-3)]">
            {dict.common.empty}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)] border-t border-[var(--separator)]">
            {shares.map((g) => (
              <div
                key={g.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 pa-row-hover md:px-5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-xs font-semibold text-[var(--text)]">{g.title}</span>
                    {statusBadge(g.status)}
                    {g.hasPasscode && (
                      <span className="rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                        Passcode
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-[var(--text-3)]">
                    <span>{g.dateFrom} ~ {g.dateTo}</span>
                    <span>Views: {g.viewCount}</span>
                    {g.expiresAt && <span>Exp: {g.expiresAt.slice(0, 10)}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {g.status === 'active' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onInspectShare(g)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] pa-hover-fill"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        {dict.reports.shareTabLink} / Embed
                      </button>
                      <button
                        type="button"
                        onClick={() => onRevokeShare(g)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                      >
                        <ShieldOff className="h-3.5 w-3.5" />
                        {dict.reports.revokeShare}
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Dual-condition alert rules */}
      <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 md:px-5">
          <div>
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-[var(--warning-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">{dict.reports.alertsTitle}</h3>
              <BadgeCount count={alerts.length} />
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-3)]">{dict.reports.dualConditionHint}</p>
          </div>
          <button
            type="button"
            onClick={onNewAlert}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pa-hover-button"
          >
            <Plus className="h-3.5 w-3.5" />
            {dict.reports.newAlert}
          </button>
        </div>

        {alerts.length === 0 ? (
          <div className="px-4 pb-6 pt-2 text-center text-xs text-[var(--text-3)]">
            {dict.common.empty}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)] border-t border-[var(--separator)]">
            {alerts.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 pa-row-hover md:px-5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--text)]">{r.name}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        r.lastStatus === 'triggered'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : r.lastStatus === 'below_threshold'
                            ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                            : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      }`}
                    >
                      {r.lastStatus}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-[var(--text-3)]">
                    <span>Metric: {r.metric}</span>
                    <span>Visitors &gt;= {r.minVisitors}</span>
                    <span>Drop &gt;= {r.dropPercent}% ({r.compareDays}d)</span>
                  </div>
                  {r.lastSummary && (
                    <div className="text-[11px] text-[var(--text-2)]">{r.lastSummary}</div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onEvaluateAlert(r)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] pa-hover-fill"
                  >
                    <Play className="h-3 w-3" />
                    {dict.reports.evaluateNow}
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditAlert(r)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] pa-hover-fill"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteAlert(r)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] pa-hover-fill hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Historical CSV Imports & Saved Views side by side */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="flex items-center justify-between gap-2 px-4 py-3.5 md:px-5">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[var(--info-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">{dict.reports.importsTitle}</h3>
            </div>
            <button
              type="button"
              onClick={onOpenImport}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pa-hover-button"
            >
              <Plus className="h-3.5 w-3.5" />
              {dict.reports.importCsv}
            </button>
          </div>
          {imports.length === 0 ? (
            <div className="px-4 pb-6 pt-2 text-center text-xs text-[var(--text-3)]">
              {dict.common.empty}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)] border-t border-[var(--separator)]">
              {imports.map((run) => (
                <div key={run.id} className="space-y-1 px-4 py-3 text-xs md:px-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[var(--text)]">{run.filename}</span>
                    <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                      {run.createdAt.slice(0, 10)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] tabular-nums text-[var(--text-3)]">
                    <span className="text-[var(--primary-text)]">Imported: {run.rowsImported}</span>
                    <span>Skipped: {run.rowsSkipped}</span>
                    {run.rowsFailed > 0 && (
                      <span className="text-[var(--danger-text)]">Failed: {run.rowsFailed}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-2xl bg-[var(--block)]">
          <div className="flex items-center justify-between gap-2 px-4 py-3.5 md:px-5">
            <div className="flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-[var(--primary-text)]" />
              <h3 className="text-sm font-semibold text-[var(--text)]">{dict.reports.viewsTitle}</h3>
            </div>
            <button
              type="button"
              onClick={onSaveView}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pa-hover-button"
            >
              <Plus className="h-3.5 w-3.5" />
              {dict.reports.saveCurrentView}
            </button>
          </div>
          {views.length === 0 ? (
            <div className="px-4 pb-6 pt-2 text-center text-xs text-[var(--text-3)]">
              {dict.common.empty}
            </div>
          ) : (
            <div className="divide-y divide-[var(--separator)] border-t border-[var(--separator)]">
              {views.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center justify-between gap-2 px-4 py-3 text-xs pa-row-hover md:px-5"
                >
                  <button
                    type="button"
                    onClick={() => onApplyView(v)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-medium text-[var(--text)]">{v.name}</div>
                    <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {v.filters.from} ~ {v.filters.to}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteView(v)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
