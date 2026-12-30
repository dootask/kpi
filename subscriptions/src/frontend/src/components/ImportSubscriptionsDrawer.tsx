import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Upload,
  X,
} from 'lucide-react'
import { importSubscriptionsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  DEFAULT_EXCHANGE_RATES,
  formatMoney,
  todayIsoDate,
} from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { downloadImportTemplate } from '@/lib/export'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  BatchImportResult,
  BillingCycle,
  CostAllocation,
  CurrencyCode,
  SaveSubscriptionPayload,
  SubscriptionCategory,
} from '@/lib/types'

interface ImportSubscriptionsDrawerProps {
  open: boolean
  onClose: () => void
  onImported: () => void
}

interface ParsedRow {
  rowIndex: number
  payload: SaveSubscriptionPayload
  errors: Array<string>
}

function normHeader(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replaceAll('*', '')
    .replace(/\(.*?\)/g, '')
    .replace(/（.*?）/g, '')
    .replaceAll(' ', '')
    .replaceAll('_', '')
    .replaceAll('-', '')
}

function findCol(row: Record<string, unknown>, aliases: Array<string>): string {
  for (const [k, v] of Object.entries(row)) {
    const nk = normHeader(k)
    if (aliases.some((a) => nk === a || nk.startsWith(a))) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }
  }
  return ''
}

function parseCategory(raw: string): SubscriptionCategory {
  const s = raw.trim().toLowerCase()
  if (s === 'domain' || s.includes('域名')) return 'domain'
  if (s === 'ssl' || s.includes('证书')) return 'ssl'
  if (s === 'cloud' || s.includes('云')) return 'cloud'
  if (s === 'saas' || s.includes('软件') || s.includes('会员') || s.includes('席位'))
    return 'saas'
  if (s === 'ai_api' || s === 'ai' || s.includes('api') || s.includes('大模型'))
    return 'ai_api'
  if (
    s === 'broadband_rent' ||
    s.includes('宽带') ||
    s.includes('房租') ||
    s.includes('物业') ||
    s.includes('rent')
  )
    return 'broadband_rent'
  return 'other'
}

function parseCycle(raw: string): BillingCycle {
  const s = raw.trim().toLowerCase()
  if (s === 'monthly' || s.includes('月')) return 'monthly'
  if (s === 'quarterly' || s.includes('季')) return 'quarterly'
  if (s === 'semiannual' || s.includes('半年')) return 'semiannual'
  if (s === 'annual' || s === 'yearly' || s.includes('年')) return 'annual'
  if (s === 'custom' || s.includes('自定义')) return 'custom'
  return 'monthly'
}

function parseCurrency(raw: string): CurrencyCode {
  const s = raw.trim().toUpperCase()
  if (s === 'USD' || s === '$') return 'USD'
  if (s === 'EUR' || s === '€') return 'EUR'
  if (s === 'HKD' || s === 'HK$') return 'HKD'
  if (s === 'GBP' || s === '£') return 'GBP'
  if (s === 'JPY') return 'JPY'
  return 'CNY'
}

function parseBool(raw: string): boolean {
  const s = raw.trim().toLowerCase()
  return (
    s === 'true' ||
    s === '1' ||
    s === 'yes' ||
    s === 'y' ||
    s === '是' ||
    s === '自动' ||
    s === '自动续费'
  )
}

function parseDateValue(raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  if (typeof raw === 'number' && raw > 20000 && raw < 90000) {
    // Excel serial date
    const utcDays = Math.floor(raw - 25569)
    const dt = new Date(utcDays * 86400 * 1000)
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10)
    }
  }
  const s = String(raw).trim().replaceAll('/', '-')
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  if (!m) return s
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
}

function parseAllocations(
  raw: string,
): { items: Array<CostAllocation>; error: string | null } {
  const trimmed = raw.trim()
  if (!trimmed) return { items: [], error: null }
  const parts = trimmed
    .split(/[;；,，\n]+/)
    .map((p) => p.trim())
    .filter(Boolean)
  const items: Array<CostAllocation> = []
  for (const p of parts) {
    const m = /^(.+?)[:：=]\s*([\d.]+)%?$/.exec(p)
    if (!m) {
      return { items: [], error: `分摊格式错误: ${p}` }
    }
    const dept = m[1].trim()
    const pct = Number(m[2])
    if (!dept || !Number.isFinite(pct) || pct <= 0) {
      return { items: [], error: `无效分摊项: ${p}` }
    }
    items.push({ department: dept, percent: Math.round(pct * 10) / 10 })
  }
  const sum = items.reduce((a, b) => a + b.percent, 0)
  if (Math.abs(sum - 100) > 0.11) {
    return { items, error: `分摊合计须为 100%（当前 ${Math.round(sum * 10) / 10}%）` }
  }
  return { items, error: null }
}

export function ImportSubscriptionsDrawer({
  open,
  onClose,
  onImported,
}: ImportSubscriptionsDrawerProps) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)

  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState<Array<ParsedRow>>([])
  const [skipDuplicates, setSkipDuplicates] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [downloadingTpl, setDownloadingTpl] = useState(false)
  const [report, setReport] = useState<BatchImportResult | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  // Reset only after exit unmount completes (zero exit flicker)
  useEffect(() => {
    if (!rendered) {
      setFileName('')
      setRows([])
      setReport(null)
      setSkipDuplicates(true)
    }
  }, [rendered])

  async function handleDownloadTemplate(format: 'xlsx' | 'csv') {
    setDownloadingTpl(true)
    try {
      await downloadImportTemplate(format, locale)
      await showToast('success', t('import.toastTemplateReady'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setDownloadingTpl(false)
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setReport(null)
    try {
      const XLSX = await import('xlsx')
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'array' })
      const firstSheet = wb.SheetNames[0]
      if (!firstSheet) {
        await showToast('warning', t('import.emptyFile'))
        return
      }
      const ws = wb.Sheets[firstSheet]
      const rawJson = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
        defval: '',
        raw: true,
      })
      if (rawJson.length === 0) {
        await showToast('warning', t('import.emptyFile'))
        return
      }

      const today = todayIsoDate()
      const parsed: Array<ParsedRow> = rawJson.map((r, idx) => {
        const errors: Array<string> = []
        const name = findCol(r, [
          '服务名称',
          '订阅名称',
          '名称',
          'servicename',
          'service',
          'name',
        ])
        const vendor = findCol(r, ['供应商', '服务商', 'vendor', 'provider'])
        const categoryRaw = findCol(r, ['分类', '服务分类', 'category'])
        const department = findCol(r, ['归属部门', '部门', 'department', 'dept'])
        const cycleRaw = findCol(r, ['计费周期', '周期', 'billingcycle', 'cycle'])
        const amountRaw = findCol(r, [
          '单期金额',
          '原币种金额',
          '金额',
          'amount',
          'price',
        ])
        const currencyRaw = findCol(r, ['币种', '货币', 'currency'])
        const rateRaw = findCol(r, ['折算汇率', '汇率', 'fxrate', 'exchangerate'])
        const nextDueKey = Object.keys(r).find((k) => {
          const nk = normHeader(k)
          return (
            nk.startsWith('下次到期') ||
            nk.startsWith('到期日') ||
            nk.startsWith('nextdue') ||
            nk.startsWith('nextbilling')
          )
        })
        const startKey = Object.keys(r).find((k) => {
          const nk = normHeader(k)
          return (
            nk.startsWith('开通日期') ||
            nk.startsWith('起算') ||
            nk.startsWith('startdate')
          )
        })
        const nextDue = nextDueKey ? parseDateValue(r[nextDueKey]) : ''
        const startDate = startKey ? parseDateValue(r[startKey]) : today
        const autoRenewRaw = findCol(r, ['自动续费', 'autorenew'])
        const ownerName = findCol(r, ['负责人', 'owner'])
        const seatTotalRaw = findCol(r, ['总席位数', '席位数', 'totalseats', 'seats'])
        const seatUnitRaw = findCol(r, [
          '单席位价格',
          '席位单价',
          'seatunitprice',
          'seatprice',
        ])
        const allocRaw = findCol(r, [
          '多部门分摊',
          '部门分摊',
          '成本分摊',
          'costallocation',
          'allocation',
        ])
        const accountInfo = findCol(r, [
          '账号',
          '合同号',
          'account',
          'accountinfo',
        ])
        const notes = findCol(r, ['备注', '说明', 'notes', 'note'])

        const currency = parseCurrency(currencyRaw)
        const amount = Number(String(amountRaw).replaceAll(',', ''))
        const rateParsed = Number(rateRaw)
        const exchangeRate =
          Number.isFinite(rateParsed) && rateParsed > 0
            ? rateParsed
            : DEFAULT_EXCHANGE_RATES[currency] ?? 1
        const seatTotal = Math.max(0, Math.floor(Number(seatTotalRaw) || 0))
        const seatUnitPrice = Math.max(0, Number(seatUnitRaw) || 0)
        const allocParsed = parseAllocations(allocRaw)

        if (!name) {
          errors.push(locale === 'zh' ? '缺少服务名称' : 'Missing service name')
        }
        if (!Number.isFinite(amount) || amount < 0 || amountRaw === '') {
          errors.push(locale === 'zh' ? '金额无效' : 'Invalid amount')
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDue)) {
          errors.push(
            locale === 'zh'
              ? '下次到期日须为 YYYY-MM-DD'
              : 'Next due date must be YYYY-MM-DD',
          )
        }
        if (allocParsed.error) {
          errors.push(allocParsed.error)
        }

        return {
          rowIndex: idx + 2,
          errors,
          payload: {
            name,
            vendor,
            category: parseCategory(categoryRaw),
            department:
              department ||
              (allocParsed.items.length > 0
                ? allocParsed.items[0].department
                : ''),
            billingCycle: parseCycle(cycleRaw),
            customCycleDays: 30,
            amount: Number.isFinite(amount) ? amount : 0,
            currency,
            exchangeRate,
            autoRenew: parseBool(autoRenewRaw),
            startDate: /^\d{4}-\d{2}-\d{2}$/.test(startDate)
              ? startDate
              : today,
            nextBillingDate: nextDue,
            ownerId: 0,
            ownerName,
            ownerAvatar: '',
            notifyDialogId: 0,
            notifyDialogName: '',
            accountInfo,
            notes,
            seatManaged: seatTotal > 0,
            seatTotal,
            seatUnitPrice,
            allocations: allocParsed.items,
          },
        }
      })

      setFileName(file.name)
      setRows(parsed)
    } catch {
      await showToast('error', t('import.parseFailed'))
    }
  }

  const validRows = rows.filter((r) => r.errors.length === 0)
  const invalidRows = rows.filter((r) => r.errors.length > 0)

  async function handleSubmitImport() {
    if (validRows.length === 0) return
    setSubmitting(true)
    try {
      const res = await importSubscriptionsApi({
        skipDuplicates,
        items: validRows.map((r) => r.payload),
      })
      setReport(res)
      await showToast(
        'success',
        t('import.toastDone', {
          imported: res.importedCount,
          skipped: res.skippedCount,
        }),
      )
      if (res.importedCount > 0) {
        onImported()
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  if (!rendered) return null

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="sub-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="sub-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[640px]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Drawer Header: close button STRICTLY on LEFT of title */}
        <header className="sub-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('form.cancel')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="size-4 md:hidden" />
            <X className="hidden size-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-tight text-[var(--text)]">
              {t('import.title')}
            </h2>
            <div className="mt-0.5 truncate text-[12px] text-[var(--text-3)]">
              {t('import.subtitle')}
            </div>
          </div>
        </header>

        {/* Scrollable single-surface body */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {/* Step 1: Template download */}
          <section className="space-y-2.5">
            <h3 className="text-[13px] font-semibold text-[var(--text)]">
              {t('import.step1')}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingTpl}
                onClick={() => void handleDownloadTemplate('xlsx')}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-60"
              >
                <FileSpreadsheet className="size-3.5 text-[var(--primary-text)]" />
                <span>{t('import.downloadXlsx')}</span>
                <Download className="size-3 text-[var(--text-3)]" />
              </button>
              <button
                type="button"
                disabled={downloadingTpl}
                onClick={() => void handleDownloadTemplate('csv')}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-60"
              >
                <FileText className="size-3.5 text-[var(--info-text)]" />
                <span>{t('import.downloadCsv')}</span>
                <Download className="size-3 text-[var(--text-3)]" />
              </button>
            </div>
          </section>

          {/* Step 2: Upload Dropzone */}
          <section className="space-y-2.5 border-t border-[var(--separator)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-[var(--text)]">
                {t('import.step2')}
              </h3>
              {fileName && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-[12px] font-medium text-[var(--primary-text)] hover:underline"
                >
                  {t('import.reselect')}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl bg-[var(--fill-subtle)] px-4 py-6 text-center transition-colors hover:bg-[var(--fill)]"
            >
              <Upload className="size-6 text-[var(--primary-text)]" />
              <div className="text-[13px] font-medium text-[var(--text)]">
                {fileName || t('import.dropHint')}
              </div>
              <div className="text-[12px] text-[var(--text-3)]">
                {t('import.dropSub')}
              </div>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => void handleFileChange(e)}
            />

            {/* Skip duplicates switch */}
            <div className="flex items-center justify-between gap-4 rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5">
              <span className="text-[13px] text-[var(--text)]">
                {t('import.skipDuplicates')}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={skipDuplicates}
                onClick={() => setSkipDuplicates((v) => !v)}
                className="sub-switch"
              />
            </div>
          </section>

          {/* Import Completion Report */}
          {report && (
            <section className="space-y-2 rounded-xl bg-[var(--primary-soft)] p-3.5 text-[13px]">
              <div className="flex items-center gap-2 font-semibold text-[var(--primary-text)]">
                <CheckCircle2 className="size-4 shrink-0" />
                <span>{t('import.reportTitle')}</span>
              </div>
              <div className="text-[12px] text-[var(--text)] tabular-nums">
                {t('import.reportStats', {
                  imported: report.importedCount,
                  skipped: report.skippedCount,
                  failed: report.failedCount,
                })}
              </div>
              {report.skipped.length > 0 && (
                <div className="space-y-1 pt-1 text-[12px] text-[var(--text-2)]">
                  {report.skipped.slice(0, 5).map((item, i) => (
                    <div key={i}>
                      #{item.rowIndex} {item.name} — {item.reason}
                    </div>
                  ))}
                </div>
              )}
              {report.errors.length > 0 && (
                <div className="space-y-1 pt-1 text-[12px] text-[var(--danger-text)]">
                  {report.errors.slice(0, 5).map((item, i) => (
                    <div key={i}>
                      #{item.rowIndex} {item.name} — {item.reason}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Parsed Rows Preview */}
          {rows.length > 0 && (
            <section className="space-y-2.5 border-t border-[var(--separator)] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--text-2)] tabular-nums">
                  {t('import.previewSummary', {
                    total: rows.length,
                    valid: validRows.length,
                    invalid: invalidRows.length,
                  })}
                </span>
              </div>

              <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-xl bg-[var(--block-2)]">
                {rows.map((r) => {
                  const hasErr = r.errors.length > 0
                  return (
                    <div
                      key={r.rowIndex}
                      className={`px-3.5 py-2.5 text-[12px] ${
                        hasErr ? 'bg-[var(--danger-soft)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                            L{r.rowIndex}
                          </span>
                          <span className="truncate font-medium text-[var(--text)]">
                            {r.payload.name || '-'}
                          </span>
                          {r.payload.vendor && (
                            <span className="truncate text-[var(--text-3)]">
                              {r.payload.vendor}
                            </span>
                          )}
                        </div>
                        {hasErr ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger-text)]">
                            <AlertCircle className="size-3" />
                            <span>{t('import.errorTag')}</span>
                          </span>
                        ) : (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--primary-text)]">
                            <CheckCircle2 className="size-3" />
                            <span>{t('import.validTag')}</span>
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                        <span>{t(`cat.${r.payload.category}`)}</span>
                        <span>{r.payload.department || '-'}</span>
                        <span>
                          {formatMoney(r.payload.amount, r.payload.currency)}
                        </span>
                        <span>{r.payload.nextBillingDate || '-'}</span>
                        {r.payload.seatManaged && (
                          <span>{r.payload.seatTotal} seats</span>
                        )}
                        {r.payload.allocations &&
                          r.payload.allocations.length > 0 && (
                            <span>
                              {r.payload.allocations
                                .map((a) => `${a.department}:${a.percent}%`)
                                .join(' / ')}
                            </span>
                          )}
                      </div>

                      {hasErr && (
                        <div className="mt-1 font-medium text-[var(--danger-text)]">
                          {r.errors.join('；')}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )}
        </div>

        {/* Sticky Footer */}
        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] whitespace-nowrap"
          >
            {t('form.cancel')}
          </button>
          <button
            type="button"
            disabled={submitting || validRows.length === 0}
            onClick={() => void handleSubmitImport()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors sub-hover-primary disabled:opacity-50 whitespace-nowrap"
          >
            <Upload className="size-3.5" />
            <span>
              {submitting
                ? t('import.importing')
                : t('import.submitBtn', { count: validRows.length })}
            </span>
          </button>
        </footer>
      </aside>
    </div>
  )
}
