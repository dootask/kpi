import { useMemo, useState } from 'react'
import {
  ArrowRight,
  Download,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { MovementTypeBadge } from '@/components/StatusBadges'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { exportMovementsExcel, exportServerCsv } from '@/lib/export'
import { useLocale } from '@/lib/i18n'
import type { Movement } from '@/lib/types'

export function MovementsTab({
  movements,
  isAdmin,
  onSelectEmployee,
  onRefresh,
}: {
  movements: Array<Movement>
  isAdmin: boolean
  onSelectEmployee: (employeeId: string) => void
  onRefresh: () => void
}) {
  const { locale, t } = useLocale()
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [exporting, setExporting] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return movements.filter((m) => {
      if (typeFilter !== 'all' && m.movementType !== typeFilter) return false
      if (dateFrom && m.effectiveDate < dateFrom) return false
      if (!q) return true
      return (
        m.employeeName.toLowerCase().includes(q) ||
        m.employeeNo.toLowerCase().includes(q) ||
        m.beforeDepartment.toLowerCase().includes(q) ||
        m.afterDepartment.toLowerCase().includes(q) ||
        m.beforePosition.toLowerCase().includes(q) ||
        m.afterPosition.toLowerCase().includes(q) ||
        m.reason.toLowerCase().includes(q)
      )
    })
  }, [movements, query, typeFilter, dateFrom])

  const hasFilter = query !== '' || typeFilter !== 'all' || dateFrom !== ''

  async function handleDelete(m: Movement) {
    const ok = await confirmAction({
      title: t('deleteMovementTitle'),
      content: t('deleteMovementDesc'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteMovement(m.id)
      await showToast('success', t('saveSuccess'))
      onRefresh()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  async function handleExport(format: 'xlsx' | 'csv') {
    setExporting(true)
    try {
      if (format === 'xlsx') {
        await exportMovementsExcel(filtered, locale)
      } else {
        await exportServerCsv('movements')
      }
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setExporting(false)
    }
  }

  const statusLabel = (s: string) => {
    const map: Record<string, string> = {
      active: t('statusActive'),
      probation: t('statusProbation'),
      resigning: t('statusResigning'),
      resigned: t('statusResigned'),
    }
    return map[s] ?? s
  }

  const renderDiff = (m: Movement) => {
    const parts: Array<string> = []
    if (m.beforeDepartment !== m.afterDepartment) {
      parts.push(`${m.beforeDepartment || '-'} → ${m.afterDepartment}`)
    }
    if (m.beforePosition !== m.afterPosition) {
      parts.push(`${m.beforePosition || '-'} → ${m.afterPosition}`)
    }
    if (m.beforeLevel !== m.afterLevel) {
      parts.push(`${m.beforeLevel || '-'} → ${m.afterLevel}`)
    }
    if (m.beforeStatus !== m.afterStatus) {
      parts.push(
        `${statusLabel(m.beforeStatus)} → ${statusLabel(m.afterStatus)}`,
      )
    }
    if (
      m.beforeSalary != null &&
      m.afterSalary != null &&
      m.beforeSalary !== m.afterSalary
    ) {
      parts.push(
        `¥${m.beforeSalary.toLocaleString()} → ¥${m.afterSalary.toLocaleString()}`,
      )
    }
    if (parts.length === 0) {
      return (
        <span className="text-[var(--text-3)]">
          {m.afterDepartment} · {m.afterPosition}
        </span>
      )
    }
    return (
      <div className="space-y-0.5">
        {parts.map((p, i) => (
          <div key={i} className="flex items-center gap-1 text-xs">
            <ArrowRight className="h-3 w-3 shrink-0 text-[var(--primary-text)]" />
            <span>{p}</span>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full min-w-0 sm:w-auto sm:max-w-xs sm:flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('searchMovementsPlaceholder')}
              className="rs-input with-icon"
            />
          </div>
          <AppSelect
            value={typeFilter}
            onValueChange={setTypeFilter}
            variant="pill"
            className="max-w-[180px]"
            options={[
              { value: 'all', label: t('allMovementTypes') },
              { value: 'regularization', label: t('movRegularization') },
              { value: 'transfer', label: t('movTransfer') },
              { value: 'promotion', label: t('movPromotion') },
              { value: 'salary_adjust', label: t('movSalaryAdjust') },
              { value: 'contract_renew', label: t('movContractRenew') },
              { value: 'resignation', label: t('movResignation') },
              { value: 'rehire', label: t('movRehire') },
            ]}
          />
          <div className="w-36 shrink-0">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rs-input"
              aria-label={t('colEffectiveDate')}
            />
          </div>
          {hasFilter && (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setTypeFilter('all')
                setDateFrom('')
              }}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] rs-hover-fill hover:text-[var(--text)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('resetFilters')}</span>
            </button>
          )}
        </div>

        {isAdmin && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport('xlsx')}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] rs-hover-block hover:text-[var(--text)] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport('csv')}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text-2)] rs-hover-block hover:text-[var(--text)] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>
          </div>
        )}
      </div>

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] px-6 py-14 text-center">
          <p className="text-sm font-medium text-[var(--text-2)]">
            {t('noMovements')}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                    <th className="whitespace-nowrap py-3 pr-3 pl-4 font-medium">
                      {t('colEffectiveDate')}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {t('colEmployee')}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {t('colMovementType')}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {t('colBeforeAfter')}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {t('colReason')}
                    </th>
                    <th className="whitespace-nowrap px-3 py-3 font-medium">
                      {t('colOperator')}
                    </th>
                    {isAdmin && (
                      <th className="whitespace-nowrap py-3 pr-4 pl-3 text-right font-medium">
                        {t('colActions')}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--separator)]">
                  {filtered.map((m) => (
                    <tr
                      key={m.id}
                      className="group transition-colors rs-hover-block"
                    >
                      <td className="whitespace-nowrap py-3 pr-3 pl-4 tabular-nums font-medium text-[var(--text-2)]">
                        {m.effectiveDate}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <button
                          type="button"
                          onClick={() => onSelectEmployee(m.employeeId)}
                          className="text-left hover:text-[var(--primary-text)]"
                        >
                          <div className="font-semibold text-[var(--text)]">
                            {m.employeeName}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--text-3)]">
                            {m.employeeNo}
                          </div>
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <MovementTypeBadge type={m.movementType} />
                      </td>
                      <td className="px-3 py-3 text-[var(--text)]">
                        {renderDiff(m)}
                      </td>
                      <td className="max-w-xs px-3 py-3 text-[var(--text-2)]">
                        <div className="line-clamp-2">{m.reason || '-'}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-[var(--text-3)]">
                        {m.operatorName || '-'}
                      </td>
                      {isAdmin && (
                        <td className="whitespace-nowrap py-3 pr-4 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => void handleDelete(m)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] opacity-0 invisible transition-opacity group-hover:opacity-100 group-hover:visible focus:opacity-100 focus:visible hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            aria-label="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Color-Block Cards */}
          <div className="space-y-2.5 md:hidden">
            {filtered.map((m) => (
              <div
                key={m.id}
                className="rounded-2xl bg-[var(--block)] p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectEmployee(m.employeeId)}
                    className="min-w-0 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[var(--text)]">
                        {m.employeeName}
                      </span>
                      <MovementTypeBadge type={m.movementType} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                      <span className="font-mono">{m.employeeNo}</span>
                      <span className="tabular-nums">{m.effectiveDate}</span>
                    </div>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(m)}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      aria-label="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <div className="text-xs text-[var(--text)]">{renderDiff(m)}</div>
                {m.reason && (
                  <p className="text-xs leading-relaxed text-[var(--text-2)]">
                    {m.reason}
                  </p>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
