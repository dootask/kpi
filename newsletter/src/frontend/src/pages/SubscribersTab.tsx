import { useEffect, useRef } from 'react'
import {
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  Globe,
  Search,
  Users,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DashboardSummary, MailingList, Subscriber } from '@/lib/types'

export function SubscribersTab({
  dashboard,
  subscribers,
  lists,
  statusFilter,
  setStatusFilter,
  listFilter,
  setListFilter,
  searchQuery,
  setSearchQuery,
  revealEmail,
  setRevealEmail,
  onSelectSubscriber,
  onOpenImport,
  onOpenSegments,
  onOpenPublicShare,
}: {
  dashboard: DashboardSummary | null
  subscribers: Subscriber[]
  lists: MailingList[]
  statusFilter: string
  setStatusFilter: (v: string) => void
  listFilter: string
  setListFilter: (v: string) => void
  searchQuery: string
  setSearchQuery: (v: string) => void
  revealEmail: boolean
  setRevealEmail: (v: boolean) => void
  onSelectSubscriber: (s: Subscriber) => void
  onOpenImport: () => void
  onOpenSegments: () => void
  onOpenPublicShare: () => void
}) {
  const { t } = useI18n()
  const searchRef = useRef<HTMLInputElement | null>(null)

  // Only bind bare '/' key when not focused in an input; NEVER intercept Cmd/Ctrl+K!
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const handleExportProofs = async () => {
    try {
      const res = await api.exportCSV('consent_proofs_csv')
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = res.filename
      a.click()
      URL.revokeObjectURL(url)
      void showToast('success', `已导出 ${res.filename}`)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '导出失败')
    }
  }

  const statusTone = (st: Subscriber['status']) => {
    if (st === 'active') return 'primary' as const
    if (st === 'pending' || st === 'quarantined') return 'warning' as const
    return 'danger' as const
  }

  const statusLabel = (st: Subscriber['status']) => {
    switch (st) {
      case 'active':
        return t('statusActive')
      case 'pending':
        return t('statusPending')
      case 'unsubscribed':
        return t('statusUnsubscribed')
      case 'suppressed':
        return t('statusSuppressed')
      case 'quarantined':
        return t('statusQuarantined')
    }
  }

  const hasFilters = statusFilter !== 'all' || listFilter !== 'all' || searchQuery.trim() !== ''

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl bg-[var(--block)] p-4 nl-card-hover">
          <div className="text-xs text-[var(--text-3)]">{t('kpiActive')}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--primary-text)]">
              {dashboard?.active_subscribers ?? 0}
            </span>
            <span className="text-xs text-[var(--text-3)]">
              / {dashboard?.total_subscribers ?? 0}
            </span>
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4 nl-card-hover">
          <div className="text-xs text-[var(--text-3)]">{t('kpiPending')}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--warning-text)]">
              {(dashboard?.pending_subscribers ?? 0) + (dashboard?.quarantined_subscribers ?? 0)}
            </span>
            <span className="text-xs text-[var(--text-3)]">不可群发</span>
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4 nl-card-hover">
          <div className="text-xs text-[var(--text-3)]">{t('kpiSuppressed')}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--danger-text)]">
              {dashboard?.suppressed_count ?? 0}
            </span>
            <span className="text-xs text-[var(--text-3)]">最高优先阻断</span>
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-4 nl-card-hover">
          <div className="text-xs text-[var(--text-3)]">{t('kpiInbox')}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-[var(--info-text)]">
              {dashboard?.simulated_inbox_count ?? 0}
            </span>
            <span className="text-xs text-[var(--text-3)]">
              {dashboard?.has_external_smtp ? 'SMTP 已配' : '本地模拟中继'}
            </span>
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full md:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              ref={searchRef}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="nl-input with-icon"
            />
          </div>
          <AppSelect
            variant="pill"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={[
              { value: 'all', label: '全部状态' },
              { value: 'active', label: t('statusActive') },
              { value: 'pending', label: t('statusPending') },
              { value: 'quarantined', label: t('statusQuarantined') },
              { value: 'unsubscribed', label: t('statusUnsubscribed') },
              { value: 'suppressed', label: t('statusSuppressed') },
            ]}
          />
          <AppSelect
            variant="pill"
            value={listFilter}
            onValueChange={setListFilter}
            options={[
              { value: 'all', label: '全部名单' },
              ...lists.map((l) => ({ value: l.code, label: l.title })),
            ]}
          />
          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all')
                setListFilter('all')
                setSearchQuery('')
              }}
              className="inline-flex h-8 items-center rounded-full px-2.5 text-xs text-[var(--text-2)] nl-hover-fill hover:text-[var(--text)]"
            >
              {t('reset')}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setRevealEmail(!revealEmail)}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] nl-hover-block hover:text-[var(--text)]"
          >
            {revealEmail ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{revealEmail ? t('maskEmail') : t('revealEmail')}</span>
          </button>
          <button
            type="button"
            onClick={onOpenSegments}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] nl-hover-block"
          >
            <Filter className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{t('segmentsBtn')}</span>
          </button>
          <button
            type="button"
            onClick={onOpenPublicShare}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] nl-hover-block"
          >
            <Globe className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{t('publicFormBtn')}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportProofs()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] nl-hover-block"
          >
            <Download className="h-3.5 w-3.5 text-[var(--text-2)]" />
            <span>{t('exportCsv')}</span>
          </button>
          <button
            type="button"
            onClick={onOpenImport}
            data-testid="open-import-drawer-btn"
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white nl-hover-primary"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>{t('importCsv')}</span>
          </button>
        </div>
      </div>

      {/* Desktop Table (>= 768px) */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        {subscribers.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-[var(--text-3)]">
            <Users className="mb-2 h-8 w-8 opacity-40" />
            <p>{t('emptyList')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">{t('colSubscriber')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('colStatus')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('colGeneration')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('colSourceProof')}</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">{t('colListsTags')}</th>
                  <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">{t('colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {subscribers.map((sub) => (
                  <tr
                    key={sub.id}
                    onClick={() => onSelectSubscriber(sub)}
                    data-testid={`subscriber-row-${sub.id}`}
                    className="cursor-pointer transition-colors nl-hover-block"
                  >
                    <td className="py-3 pl-4 pr-3">
                      <div className="font-medium text-[var(--text)]">
                        {sub.display_name || '—'}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-3)]">
                        {sub.email_original || sub.email_masked}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <StatusBadge tone={statusTone(sub.status)}>{statusLabel(sub.status)}</StatusBadge>
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                      G{sub.consent_generation} · {sub.policy_version}
                    </td>
                    <td className="px-3 py-3 text-[var(--text-2)]">
                      <div>{sub.source}</div>
                      <div className="max-w-[200px] truncate font-mono text-[11px] text-[var(--text-3)]">
                        {sub.proof_ref || '（无依据）'}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {sub.lists.map((l) => (
                          <span
                            key={l}
                            className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]"
                          >
                            {l}
                          </span>
                        ))}
                        {sub.tags.map((tg) => (
                          <span
                            key={tg}
                            className="rounded-md bg-[var(--info-soft)] px-1.5 py-0.5 text-[11px] text-[var(--info-text)]"
                          >
                            #{tg}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelectSubscriber(sub)
                        }}
                        className="rounded-lg bg-[var(--fill)] px-2.5 py-1 text-xs font-medium text-[var(--text)] nl-hover-fill"
                      >
                        证明详情
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Color-Block Cards (< 768px) */}
      <div className="space-y-2.5 md:hidden">
        {subscribers.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
            {t('emptyList')}
          </div>
        ) : (
          subscribers.map((sub) => (
            <div
              key={sub.id}
              onClick={() => onSelectSubscriber(sub)}
              className="rounded-2xl bg-[var(--block)] p-4 active:opacity-90"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[var(--text)]">
                    {sub.display_name || '—'}
                  </div>
                  <div className="truncate font-mono text-xs text-[var(--text-3)]">
                    {sub.email_original || sub.email_masked}
                  </div>
                </div>
                <StatusBadge tone={statusTone(sub.status)}>{statusLabel(sub.status)}</StatusBadge>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                <span>代次 G{sub.consent_generation}</span>
                <span>来源 {sub.source}</span>
                <span>政策 {sub.policy_version}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
