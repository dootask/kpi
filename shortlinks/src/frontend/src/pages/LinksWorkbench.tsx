import { useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Archive,
  BarChart3,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  GitBranch,
  Link2,
  Lock,
  Minus,
  MousePointerClick,
  Pencil,
  Power,
  QrCode,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  X,
  Zap,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { api } from '@/lib/api'
import {
  confirmAction,
  copyToClipboard,
  openExternalUrl,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { buildStyledQrSvg, renderSvgToPngBytes } from '@/lib/qr'
import type {
  LinkKpi,
  LinkStatus,
  RiskAlertSummary,
  ShortLinkItem,
} from '@/lib/types'
import { createZipBlob, triggerBlobDownload } from '@/lib/zip'

function StatusPill({ status }: { status: LinkStatus }) {
  const { t } = useLocale()
  const styles: Record<LinkStatus, string> = {
    active: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    disabled: 'bg-[var(--fill)] text-[var(--text-3)]',
    scheduled: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    expired: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    limit_reached: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
  }
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${styles[status]}`}
    >
      {t.status[status]}
    </span>
  )
}

function BrandCheckbox({
  checked,
  indeterminate = false,
  onChange,
  ariaLabel,
}: {
  checked: boolean
  indeterminate?: boolean
  onChange: () => void
  ariaLabel: string
}) {
  const active = checked || indeterminate
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation()
        onChange()
      }}
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] transition-colors ${
        active
          ? 'bg-[var(--brand)] text-white'
          : 'border border-[var(--fill-strong)] bg-transparent hover:border-[var(--brand)]'
      }`}
    >
      {indeterminate ? (
        <Minus className="h-3 w-3 stroke-[3]" />
      ) : checked ? (
        <Check className="h-3 w-3 stroke-[3]" />
      ) : null}
    </button>
  )
}

function csvEscapeCell(val: string): string {
  if (/[",\r\n]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`
  }
  return val
}

export function LinksWorkbench({
  links,
  kpi,
  alerts,
  groups,
  loading,
  hasLoaded,
  search,
  onSearchChange,
  modeFilter,
  onModeFilterChange,
  statusFilter,
  onStatusFilterChange,
  groupFilter,
  onGroupFilterChange,
  riskFilter,
  onRiskFilterChange,
  onResetFilters,
  onOpenBatchImport,
  onEdit,
  onDetail,
  onShare,
  onRefresh,
}: {
  links: ShortLinkItem[]
  kpi: LinkKpi
  alerts: RiskAlertSummary
  groups: string[]
  loading: boolean
  hasLoaded: boolean
  search: string
  onSearchChange: (v: string) => void
  modeFilter: string
  onModeFilterChange: (v: string) => void
  statusFilter: string
  onStatusFilterChange: (v: string) => void
  groupFilter: string
  onGroupFilterChange: (v: string) => void
  riskFilter: string
  onRiskFilterChange: (v: string) => void
  onResetFilters: () => void
  onOpenBatchImport: () => void
  onEdit: (item: ShortLinkItem) => void
  onDetail: (item: ShortLinkItem) => void
  onShare: (item: ShortLinkItem) => void
  onRefresh: () => void
}) {
  const { t } = useLocale()
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [packagingZip, setPackagingZip] = useState(false)
  const [checkingAllHealth, setCheckingAllHealth] = useState(false)
  const [checkingOneId, setCheckingOneId] = useState<string | null>(null)

  // Prune selection when links list changes
  useEffect(() => {
    const valid = new Set(links.map((l) => l.id))
    setSelectedIds((prev) => {
      const next = prev.filter((id) => valid.has(id))
      return next.length === prev.length ? prev : next
    })
  }, [links])

  const activeFilterCount =
    (modeFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (groupFilter !== 'all' ? 1 : 0) +
    (riskFilter !== 'all' ? 1 : 0)
  const hasAnyFilter = activeFilterCount > 0 || search.trim() !== ''

  const origin =
    typeof window !== 'undefined' ? window.location.origin : ''

  const allSelected =
    links.length > 0 && selectedIds.length === links.length
  const someSelected =
    selectedIds.length > 0 && selectedIds.length < links.length

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(links.map((l) => l.id))
    }
  }

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleCopy = async (item: ShortLinkItem) => {
    const ok = await copyToClipboard(`${origin}${item.shortPath}`)
    if (ok) showToast(t.actions.copied, 'success')
  }

  const handleToggle = async (item: ShortLinkItem) => {
    if (item.enabled) {
      const confirmed = await confirmAction({
        title: t.actions.confirmDisableTitle,
        message: t.actions.confirmDisableMsg.replace('{title}', item.title),
        confirmText: t.actions.disable,
        cancelText: t.actions.cancel,
        danger: true,
      })
      if (!confirmed) return
    }
    try {
      await api.toggleLink(item.id, !item.enabled)
      showToast(
        item.enabled ? t.actions.disabledMsg : t.actions.enabledMsg,
        'success',
      )
      onRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed', 'error')
    }
  }

  const handleDelete = async (item: ShortLinkItem) => {
    const confirmed = await confirmAction({
      title: t.actions.confirmDeleteTitle,
      message: t.actions.confirmDeleteMsg.replace('{title}', item.title),
      confirmText: t.actions.delete,
      cancelText: t.actions.cancel,
      danger: true,
    })
    if (!confirmed) return
    try {
      await api.deleteLink(item.id)
      showToast(t.actions.deleted, 'success')
      onRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed', 'error')
    }
  }

  const handleCheckOneHealth = async (item: ShortLinkItem) => {
    setCheckingOneId(item.id)
    try {
      const res = await api.checkLinkHealth(item.id)
      showToast(
        res.link.healthStatus === 'ok'
          ? `${item.code}: ${t.health.ok} (HTTP ${res.link.lastHttpCode || 200})`
          : `${item.code}: ${t.health.broken} (${res.link.healthError || 'Error'})`,
        res.link.healthStatus === 'ok' ? 'success' : 'error',
      )
      onRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Check failed', 'error')
    } finally {
      setCheckingOneId(null)
    }
  }

  const handleCheckAllHealth = async () => {
    setCheckingAllHealth(true)
    try {
      const res = await api.checkAllHealth()
      showToast(
        t.health.checkedSummary
          .replace('{checked}', String(res.checked))
          .replace('{ok}', String(res.ok))
          .replace('{broken}', String(res.broken)),
        res.broken > 0 ? 'info' : 'success',
      )
      onRefresh()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Check failed', 'error')
    } finally {
      setCheckingAllHealth(false)
    }
  }

  const handleDownloadSelectedZip = async () => {
    const picked = links.filter((l) => selectedIds.includes(l.id))
    if (picked.length === 0) return
    setPackagingZip(true)
    try {
      const entries: Array<{ name: string; data: Uint8Array }> = []
      const manifestLines = ['code,title,short_url,target_url']
      for (const item of picked) {
        const shortUrl = `${origin}${item.shortPath}`
        const svg = buildStyledQrSvg(shortUrl, item.qrStyle)
        const pngBytes = await renderSvgToPngBytes(svg, 3)
        entries.push({
          name: `qr-${item.code}.png`,
          data: pngBytes,
        })
        manifestLines.push(
          [
            csvEscapeCell(item.code),
            csvEscapeCell(item.title),
            csvEscapeCell(shortUrl),
            csvEscapeCell(item.targetUrl || shortUrl),
          ].join(','),
        )
      }
      const csvBytes = new TextEncoder().encode(
        `\uFEFF${manifestLines.join('\r\n')}\r\n`,
      )
      entries.push({ name: 'manifest.csv', data: csvBytes })
      const zipBlob = createZipBlob(entries)
      triggerBlobDownload(
        zipBlob,
        `shortlinks-qrcodes-${picked.length}.zip`,
      )
      showToast(
        t.batch.zipReady.replace('{n}', String(picked.length)),
        'success',
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ZIP failed', 'error')
    } finally {
      setPackagingZip(false)
    }
  }

  const kpiCards = [
    {
      label: t.kpi.totalLinks,
      value: kpi.totalLinks,
      icon: Link2,
      tint: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
    {
      label: t.kpi.totalClicks,
      value: kpi.totalClicks,
      icon: MousePointerClick,
      tint: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    },
    {
      label: t.kpi.todayClicks,
      value: kpi.todayClicks,
      icon: Zap,
      tint: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    {
      label: t.kpi.activeLiveQr,
      value: kpi.activeLiveQr,
      icon: QrCode,
      tint: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    },
  ]

  const modeOptions = [
    { value: 'all', label: t.filter.modeAll },
    { value: 'redirect', label: t.filter.modeRedirect },
    { value: 'live_qr', label: t.filter.modeLiveQr },
  ]
  const statusOptions = [
    { value: 'all', label: t.filter.statusAll },
    { value: 'active', label: t.filter.statusActive },
    { value: 'disabled', label: t.filter.statusDisabled },
    { value: 'expired', label: t.filter.statusExpired },
  ]
  const groupOptions = [
    { value: 'all', label: t.filter.groupAll },
    ...groups.map((g) => ({ value: g, label: g })),
  ]

  const allRiskChips: Array<{
    key: 'broken' | 'expiring' | 'quota_high' | 'low_cards'
    label: string
    count: number
    tone: string
  }> = [
    {
      key: 'broken',
      label: t.alerts.broken,
      count: alerts.brokenCount,
      tone: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
    {
      key: 'expiring',
      label: t.alerts.expiring,
      count: alerts.expiringCount,
      tone: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    {
      key: 'quota_high',
      label: t.alerts.quotaHigh,
      count: alerts.quotaHighCount,
      tone: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    },
    {
      key: 'low_cards',
      label: t.alerts.lowCards,
      count: alerts.lowCardsCount,
      tone: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    },
  ]
  const riskChips = allRiskChips.filter((c) => c.count > 0)

  const renderLiveCardMiniProgress = (item: ShortLinkItem) => {
    if (item.mode !== 'live_qr' || item.liveItems.length === 0) return null
    const capped = item.liveItems.filter((c) => c.enabled && c.maxScans > 0)
    if (capped.length === 0) return null
    const activeCard =
      capped.find((c) => c.isActive && !c.isFull) ??
      capped.find((c) => !c.isFull) ??
      capped[0]
    const pct = Math.min(
      100,
      Math.round((activeCard.scanCount / Math.max(1, activeCard.maxScans)) * 100),
    )
    return (
      <div className="mt-1.5 flex items-center gap-2">
        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--fill)]">
          <div
            className={`h-full rounded-full ${
              activeCard.isFull
                ? 'bg-[var(--danger)]'
                : pct >= 85
                  ? 'bg-[var(--warning)]'
                  : 'bg-[var(--brand)]'
            }`}
            style={{ width: `${Math.max(6, pct)}%` }}
          />
        </div>
        <span className="text-[11px] tabular-nums text-[var(--text-3)]">
          {activeCard.scanCount}/{activeCard.maxScans}
        </span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Risk Alert Banner — auto-hidden when alerts.total === 0 */}
      {alerts.total > 0 && (
        <div
          role="region"
          aria-label={t.alerts.title}
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--block)] px-4 py-3"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                alerts.brokenCount > 0 || alerts.lowCardsCount > 0
                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[var(--text)]">
                {t.alerts.title}
                <span className="ml-1.5 font-normal text-xs text-[var(--text-2)]">
                  {t.alerts.summary.replace('{n}', String(alerts.total))}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {riskChips.map((chip) => {
              const active = riskFilter === chip.key
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() =>
                    onRiskFilterChange(active ? 'all' : chip.key)
                  }
                  className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium transition-all ${
                    chip.tone
                  } ${
                    active
                      ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]'
                      : 'opacity-90 hover:opacity-100'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--block)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text)]">
                    <span>{chip.count}</span>
                  </span>
                </button>
              )
            })}
            {riskFilter !== 'all' && (
              <button
                type="button"
                onClick={() => onRiskFilterChange('all')}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
              >
                <X className="h-3 w-3" />
                <span>{t.alerts.clearRisk}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4 KPI Cards — white surface stays white on hover with soft shadow + 1px brand green ring */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon
          return (
            <div
              key={card.label}
              className="sl-card-hover flex items-center justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
            >
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-[var(--text-2)]">
                  {card.label}
                </div>
                <div className="mt-1.5 text-2xl font-bold leading-none tabular-nums text-[var(--text)]">
                  {card.value.toLocaleString()}
                </div>
              </div>
              <span
                className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${card.tint}`}
              >
                <Icon className="h-5 w-5" />
              </span>
            </div>
          )
        })}
      </div>

      {/* Filter & Quick Operations Toolbar */}
      <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between">
        <div className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:flex-1">
          <div className="flex items-center gap-2 md:min-w-[240px] md:max-w-xs md:flex-1">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={t.filter.searchPlaceholder}
                className="sl-input pl-9 bg-[var(--block)]"
              />
            </div>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((v) => !v)}
              className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-medium md:hidden ${
                activeFilterCount > 0
                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--block)] text-[var(--text-2)]'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>{t.filter.filterBtn}</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--brand)] px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                  <span>{activeFilterCount}</span>
                </span>
              )}
            </button>
          </div>

          {/* Desktop Pill Filters */}
          <div className="hidden flex-wrap items-center gap-2 md:flex">
            <AppSelect
              variant="pill"
              value={modeFilter}
              onValueChange={onModeFilterChange}
              options={modeOptions}
              className="max-w-[150px]"
            />
            <AppSelect
              variant="pill"
              value={statusFilter}
              onValueChange={onStatusFilterChange}
              options={statusOptions}
              className="max-w-[150px]"
            />
            {groups.length > 0 && (
              <AppSelect
                variant="pill"
                value={groupFilter}
                onValueChange={onGroupFilterChange}
                options={groupOptions}
                className="max-w-[160px]"
              />
            )}
            {hasAnyFilter && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t.filter.reset}</span>
              </button>
            )}
          </div>
        </div>

        {/* Batch Import & Health Check Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenBatchImport}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] sl-hover-block transition-colors"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{t.cta.batchImport}</span>
          </button>
          <button
            type="button"
            disabled={checkingAllHealth}
            onClick={() => void handleCheckAllHealth()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] sl-hover-block transition-colors disabled:opacity-50"
          >
            <Activity
              className={`h-3.5 w-3.5 text-[var(--info-text)] ${
                checkingAllHealth ? 'animate-spin' : ''
              }`}
            />
            <span>
              {checkingAllHealth
                ? t.cta.checkingHealth
                : t.cta.checkAllHealth}
            </span>
          </button>
        </div>

        {/* Mobile Collapsible Filter Panel */}
        {mobileFiltersOpen && (
          <div className="grid grid-cols-1 gap-2 rounded-2xl bg-[var(--block)] p-3 md:hidden">
            <AppSelect
              value={modeFilter}
              onValueChange={onModeFilterChange}
              options={modeOptions}
            />
            <AppSelect
              value={statusFilter}
              onValueChange={onStatusFilterChange}
              options={statusOptions}
            />
            {groups.length > 0 && (
              <AppSelect
                value={groupFilter}
                onValueChange={onGroupFilterChange}
                options={groupOptions}
              />
            )}
            {hasAnyFilter && (
              <button
                type="button"
                onClick={() => {
                  onResetFilters()
                  setMobileFiltersOpen(false)
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium text-[var(--text)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t.filter.reset}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Multi-Select Batch Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl bg-[var(--primary-soft)] px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <BrandCheckbox
              checked={allSelected}
              indeterminate={someSelected}
              onChange={toggleSelectAll}
              ariaLabel="Select all"
            />
            <span className="text-xs font-semibold text-[var(--primary-text)]">
              {t.batch.selectedCount.replace(
                '{n}',
                String(selectedIds.length),
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={packagingZip}
              onClick={() => void handleDownloadSelectedZip()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-50"
            >
              <Archive className="h-3.5 w-3.5 shrink-0" />
              <span>
                {packagingZip ? t.batch.packagingZip : t.batch.downloadZip}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t.batch.clearSelection}</span>
            </button>
          </div>
        </div>
      )}

      {/* Loading Skeleton (first load only; subsequent refreshes stay silent) */}
      {!hasLoaded && loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-20 animate-pulse rounded-2xl bg-[var(--block)]"
            />
          ))}
        </div>
      ) : links.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
          <span className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--fill)] text-[var(--text-3)]">
            <QrCode className="h-6 w-6" />
          </span>
          <h3 className="text-[15px] font-semibold text-[var(--text)]">
            {t.table.emptyTitle}
          </h3>
          <p className="mt-1 max-w-sm text-xs text-[var(--text-3)]">
            {t.table.emptyDesc}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table (>= 768px) */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-xs font-medium text-[var(--text-3)]">
                    <th className="w-10 py-3 pr-1 pl-4">
                      <div className="flex items-center">
                        <BrandCheckbox
                          checked={allSelected}
                          indeterminate={someSelected}
                          onChange={toggleSelectAll}
                          ariaLabel="Select all links"
                        />
                      </div>
                    </th>
                    <th className="whitespace-nowrap py-3 pr-2 pl-2">
                      {t.table.titleAndCode}
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-3">
                      {t.table.modeAndTarget}
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-3">
                      {t.table.policy}
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-3 text-right">
                      {t.table.clicks}
                    </th>
                    <th className="whitespace-nowrap px-2.5 py-3">
                      {t.table.status}
                    </th>
                    <th className="whitespace-nowrap py-3 pr-4 pl-2 text-right">
                      {t.table.actions}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {links.map((item) => {
                    const checked = selectedIds.includes(item.id)
                    return (
                      <tr
                        key={item.id}
                        className="sl-row-hover transition-colors"
                      >
                        <td className="w-10 py-3.5 pr-1 pl-4 align-middle">
                          <div className="flex items-center">
                            <BrandCheckbox
                              checked={checked}
                              onChange={() => toggleSelectOne(item.id)}
                              ariaLabel={`Select ${item.title}`}
                            />
                          </div>
                        </td>

                        <td className="max-w-[200px] xl:max-w-[250px] py-3.5 pr-2 pl-2 align-middle">
                          <button
                            type="button"
                            onClick={() => onDetail(item)}
                            className="block w-full text-left"
                          >
                            <div className="truncate text-[14px] font-semibold text-[var(--text)] hover:text-[var(--primary-text)]">
                              {item.title}
                            </div>
                          </button>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                            <span className="font-mono font-medium text-[var(--primary-text)]">
                              /r/{item.code}
                            </span>
                            {item.groupName && (
                              <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                                {item.groupName}
                              </span>
                            )}
                            {item.tags.slice(0, 2).map((tg) => (
                              <span
                                key={tg}
                                className="text-[11px] text-[var(--text-3)]"
                              >
                                #{tg}
                              </span>
                            ))}
                          </div>
                        </td>

                        <td className="max-w-[210px] xl:max-w-[260px] px-2.5 py-3.5 align-middle">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                item.mode === 'live_qr'
                                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                  : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                              }`}
                            >
                              {item.mode === 'live_qr' ? (
                                <QrCode className="h-3 w-3" />
                              ) : (
                                <Link2 className="h-3 w-3" />
                              )}
                              <span>{t.mode[item.mode]}</span>
                            </span>
                            {item.mode === 'redirect' &&
                              item.routingMode === 'device' && (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                                  <Smartphone className="h-3 w-3" />
                                  <span>{t.routing.device}</span>
                                </span>
                              )}
                            {item.mode === 'redirect' &&
                              item.routingMode === 'ab_split' && (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[var(--warning-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                                  <GitBranch className="h-3 w-3" />
                                  <span>
                                    {t.routing.ab_split} ({item.abVariants.length})
                                  </span>
                                </span>
                              )}
                            {item.mode === 'live_qr' && (
                              <span className="whitespace-nowrap text-[11px] text-[var(--text-3)]">
                                {t.table.cardsCount.replace(
                                  '{n}',
                                  String(item.liveItems.length),
                                )}{' '}
                                ·{' '}
                                {item.rotationMode === 'round_robin'
                                  ? t.table.roundRobin
                                  : t.table.manual}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 truncate text-xs text-[var(--text-2)]">
                            {item.mode === 'live_qr'
                              ? item.announcement ||
                                item.liveItems[0]?.label ||
                                item.targetUrl
                              : item.targetUrl}
                          </div>
                          {renderLiveCardMiniProgress(item)}
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-3.5 align-middle">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-2)]">
                            {item.healthStatus === 'broken' && (
                              <span
                                title={item.healthError}
                                className="inline-flex items-center gap-1 rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]"
                              >
                                <Activity className="h-3 w-3" />
                                <span>
                                  {t.health.broken}
                                  {item.lastHttpCode > 0
                                    ? ` ${item.lastHttpCode}`
                                    : ''}
                                </span>
                              </span>
                            )}
                            {item.healthStatus === 'ok' && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                                <Activity className="h-3 w-3" />
                                <span>{t.health.ok}</span>
                              </span>
                            )}
                            {item.hasPasscode && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                                <Lock className="h-3 w-3" />
                                <span>{t.table.passcodeSet}</span>
                              </span>
                            )}
                            {item.maxClicks > 0 && (
                              <span className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--text-2)]">
                                {item.clickCount}/{item.maxClicks}
                              </span>
                            )}
                            {item.expiresAt && (
                              <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-[var(--text-3)]">
                                <Clock className="h-3 w-3" />
                                <span>{item.expiresAt.slice(0, 10)}</span>
                              </span>
                            )}
                            {item.healthStatus === 'unknown' &&
                              !item.hasPasscode &&
                              item.maxClicks === 0 &&
                              !item.expiresAt && (
                                <span className="text-[11px] text-[var(--text-3)]">
                                  {t.table.unlimited}
                                </span>
                              )}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-3.5 text-right align-middle tabular-nums">
                          <div className="text-[14px] font-semibold text-[var(--text)]">
                            {item.clickCount.toLocaleString()}
                          </div>
                          <div className="text-[11px] text-[var(--primary-text)]">
                            +{item.todayClicks}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-3.5 align-middle">
                          <StatusPill status={item.status} />
                        </td>

                        <td className="whitespace-nowrap py-3.5 pr-4 pl-2 text-right align-middle">
                          <div className="inline-flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => void handleCopy(item)}
                              title={t.actions.copyLink}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onShare(item)}
                              title={t.actions.shareQr}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDetail(item)}
                              title={t.actions.detail}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                            >
                              <BarChart3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={checkingOneId === item.id}
                              onClick={() => void handleCheckOneHealth(item)}
                              title={t.health.checkOne}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)] disabled:opacity-50"
                            >
                              <Activity
                                className={`h-3.5 w-3.5 ${
                                  checkingOneId === item.id ? 'animate-spin' : ''
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEdit(item)}
                              title={t.actions.edit}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggle(item)}
                              title={
                                item.enabled
                                  ? t.actions.disable
                                  : t.actions.enable
                              }
                              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                                item.enabled
                                  ? 'text-[var(--primary-text)] hover:bg-[var(--primary-soft)]'
                                  : 'text-[var(--text-3)] hover:bg-[var(--fill)]'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(item)}
                              title={t.actions.delete}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Card List (< 768px) */}
          <div className="space-y-3 md:hidden">
            {links.map((item) => {
              const checked = selectedIds.includes(item.id)
              return (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[var(--block)] p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <div className="flex h-5 items-center">
                        <BrandCheckbox
                          checked={checked}
                          onChange={() => toggleSelectOne(item.id)}
                          ariaLabel={`Select ${item.title}`}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => onDetail(item)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <h3 className="truncate text-[15px] font-semibold leading-5 text-[var(--text)]">
                          {item.title}
                        </h3>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                          <span className="font-mono font-medium text-[var(--primary-text)]">
                            /r/{item.code}
                          </span>
                          {item.groupName && (
                            <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                              {item.groupName}
                            </span>
                          )}
                        </div>
                      </button>
                    </div>
                    <StatusPill status={item.status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                    <span className="inline-flex items-center gap-1">
                      {item.mode === 'live_qr' ? (
                        <QrCode className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5 text-[var(--info-text)]" />
                      )}
                      <span>{t.mode[item.mode]}</span>
                    </span>
                    {item.mode === 'redirect' &&
                      item.routingMode === 'device' && (
                        <span className="inline-flex items-center gap-1 text-[var(--primary-text)]">
                          <Smartphone className="h-3 w-3" />
                          <span>{t.routing.device}</span>
                        </span>
                      )}
                    {item.mode === 'redirect' &&
                      item.routingMode === 'ab_split' && (
                        <span className="inline-flex items-center gap-1 text-[var(--warning-text)]">
                          <GitBranch className="h-3 w-3" />
                          <span>{t.routing.ab_split}</span>
                        </span>
                      )}
                    <span className="tabular-nums font-medium text-[var(--text)]">
                      {item.clickCount} {t.analytics.clicksUnit}
                    </span>
                    {item.healthStatus === 'broken' && (
                      <span className="inline-flex items-center gap-1 text-[var(--danger-text)]">
                        <Activity className="h-3 w-3" />
                        <span>{t.health.broken}</span>
                      </span>
                    )}
                    {item.hasPasscode && (
                      <span className="inline-flex items-center gap-1 text-[var(--warning-text)]">
                        <Lock className="h-3 w-3" />
                        <span>{t.table.passcodeSet}</span>
                      </span>
                    )}
                  </div>

                  {renderLiveCardMiniProgress(item)}

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--separator)] pt-2.5">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopy(item)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>{t.actions.copyLink}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onShare(item)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)]"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        <span>QR</span>
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          openExternalUrl(`${origin}${item.shortPath}`)
                        }
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)]"
                        aria-label={t.actions.openTest}
                      >
                        <ExternalLink className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(item)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)]"
                        aria-label={t.actions.edit}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger-text)]"
                        aria-label={t.actions.delete}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
