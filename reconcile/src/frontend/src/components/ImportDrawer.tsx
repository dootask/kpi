import { useState, type ChangeEvent } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { RightDrawer } from '@/components/RightDrawer'
import { api, downloadWithAuth, formatMoney, parseMoneyToCents } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Account, ImportPreviewResult, MappingTemplate } from '@/lib/types'

interface ImportDrawerProps {
  open: boolean
  onClose: () => void
  accounts: Account[]
  templates: MappingTemplate[]
  defaultAccountId: string
  onImported: () => void
}

export function ImportDrawer({
  open,
  onClose,
  accounts,
  templates,
  defaultAccountId,
  onImported,
}: ImportDrawerProps) {
  const { t } = useI18n()
  const [sourceType, setSourceType] = useState<'bank' | 'payment' | 'open_items'>('bank')
  const [accountId, setAccountId] = useState(defaultAccountId || accounts[0]?.id || '')
  const [templateId, setTemplateId] = useState('')
  const [skipRows, setSkipRows] = useState('0')
  const [encoding, setEncoding] = useState('auto')
  const [openingInput, setOpeningInput] = useState('')
  const [closingInput, setClosingInput] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null)
  const [busy, setBusy] = useState(false)

  const activeAccount = accounts.find((a) => a.id === accountId) || accounts[0]
  const currency = activeAccount?.currency || 'CNY'

  const handleTemplateSelect = (id: string) => {
    setTemplateId(id)
    const tpl = templates.find((item) => item.id === id)
    if (tpl) {
      setSourceType(tpl.source_type)
      setSkipRows(String(tpl.skip_rows))
      setEncoding(tpl.encoding || 'auto')
    }
  }

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null
    setFile(f)
    setPreview(null)
  }

  const buildFormData = (): FormData | null => {
    if (!file) {
      void showToast('warning', t.importWizard.chooseFile)
      return null
    }
    const fd = new FormData()
    fd.append('file', file)
    const tpl = templates.find((item) => item.id === templateId)
    const opts: Record<string, unknown> = {
      account_id: sourceType === 'open_items' ? '' : accountId || accounts[0]?.id || '',
      source_type: sourceType,
      file_name: file.name,
      skip_rows: Math.max(0, Number(skipRows) || 0),
      encoding,
      amount_mode: tpl?.amount_mode || (sourceType === 'bank' ? 'dual_dc' : 'signed'),
      column_map: tpl?.column_map || {},
      clean_patterns: tpl?.clean_patterns || [],
      entity_name: activeAccount?.entity_name || '',
      currency,
    }
    const openCents = parseMoneyToCents(openingInput, currency)
    if (openCents !== null) opts.opening_balance_cents = openCents
    const closeCents = parseMoneyToCents(closingInput, currency)
    if (closeCents !== null) opts.closing_balance_cents = closeCents
    fd.append('options', JSON.stringify(opts))
    return fd
  }

  const handlePreview = async () => {
    const fd = buildFormData()
    if (!fd) return
    setBusy(true)
    try {
      const res = await api.previewImport(fd)
      setPreview(res)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Preview failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    const fd = buildFormData()
    if (!fd) return
    setBusy(true)
    try {
      const res = await api.commitImport(fd)
      if (res.duplicate_file) {
        void showToast('warning', t.importWizard.dupFileWarn)
      } else {
        void showToast(
          'success',
          `${res.inserted_rows} inserted / ${res.skipped_rows} skipped`,
        )
        setFile(null)
        setPreview(null)
        onImported()
        onClose()
      }
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={t.importWizard.title}
      subtitle="CSV (UTF-8 / BOM / GB18030) · XLSX"
      widthClass="md:w-[640px]"
      footer={
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() =>
              void downloadWithAuth(
                `/imports/sample?type=${sourceType}`,
                `sample_${sourceType}.csv`,
              ).catch((e) => showToast('error', String(e)))
            }
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t.importWizard.downloadSample}</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePreview}
              disabled={busy || !file}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
            >
              {t.importWizard.previewBtn}
            </button>
            <button
              type="button"
              onClick={handleCommit}
              disabled={busy || !file || Boolean(preview?.duplicate_file)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{t.importWizard.commitBtn}</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.importWizard.sourceType}
            </label>
            <AppSelect
              value={sourceType}
              onValueChange={(v) => {
                setSourceType(v as 'bank' | 'payment' | 'open_items')
                setPreview(null)
              }}
              options={[
                { value: 'bank', label: t.importWizard.bankSource },
                { value: 'payment', label: t.importWizard.paymentSource },
                { value: 'open_items', label: t.importWizard.openItemsSource },
              ]}
            />
          </div>

          {sourceType !== 'open_items' ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t.common.account}
              </label>
              <AppSelect
                value={accountId || accounts[0]?.id || ''}
                onValueChange={(v) => {
                  setAccountId(v)
                  setPreview(null)
                }}
                options={accounts.map((a) => ({
                  value: a.id,
                  label: `${a.name} (${a.currency})`,
                }))}
              />
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t.importWizard.template}
            </label>
            <AppSelect
              value={templateId}
              onValueChange={handleTemplateSelect}
              placeholder="Auto-detect"
              options={[
                { value: '', label: 'Auto-detect' },
                ...templates.map((tpl) => ({ value: tpl.id, label: tpl.name })),
              ]}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t.importWizard.skipRows}
              </label>
              <input
                type="number"
                min={0}
                max={20}
                value={skipRows}
                onChange={(e) => setSkipRows(e.target.value)}
                className="rc-input tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t.importWizard.encoding}
              </label>
              <AppSelect
                value={encoding}
                onValueChange={setEncoding}
                options={[
                  { value: 'auto', label: 'Auto (BOM/GB18030)' },
                  { value: 'utf-8', label: 'UTF-8' },
                  { value: 'gb18030', label: 'GB18030 / GBK' },
                ]}
              />
            </div>
          </div>
        </div>

        {sourceType !== 'open_items' ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t.importWizard.openingBal}
              </label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 500000.00"
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                className="rc-input tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t.importWizard.closingBal}
              </label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 502500.00"
                value={closingInput}
                onChange={(e) => setClosingInput(e.target.value)}
                className="rc-input tabular-nums"
              />
            </div>
          </div>
        ) : null}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t.importWizard.chooseFile}
          </label>
          <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-[var(--fill)] px-4 py-3 transition-colors hover:bg-[var(--fill-hover)]">
            <FileSpreadsheet className="h-5 w-5 shrink-0 text-[var(--primary-text)]" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-[var(--text)]">
                {file ? file.name : t.importWizard.chooseFile}
              </div>
              <div className="text-xs text-[var(--text-3)]">
                {file ? `${(file.size / 1024).toFixed(1)} KB` : '.csv / .xlsx (max 10 MB, 10,000 rows)'}
              </div>
            </div>
            <input
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
        </div>

        {preview ? (
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-[var(--fill)] px-2.5 py-1 text-[var(--text-2)]">
                {preview.detected_format.toUpperCase()} · {preview.detected_encoding}
              </span>
              <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-1 font-medium text-[var(--primary-text)] tabular-nums">
                Valid: {preview.valid_rows} / {preview.total_rows}
              </span>
              {preview.duplicate_tx_count > 0 ? (
                <span className="rounded-full bg-[var(--warning-soft)] px-2.5 py-1 font-medium text-[var(--warning-text)] tabular-nums">
                  {t.importWizard.dupTxWarn}: {preview.duplicate_tx_count}
                </span>
              ) : null}
              {preview.suspected_dup_count > 0 ? (
                <span className="rounded-full bg-[var(--warning-soft)] px-2.5 py-1 font-medium text-[var(--warning-text)] tabular-nums">
                  {t.importWizard.susDupWarn}: {preview.suspected_dup_count}
                </span>
              ) : null}
            </div>

            {preview.duplicate_file ? (
              <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t.importWizard.dupFileWarn}</span>
              </div>
            ) : null}

            {sourceType !== 'open_items' ? (
              <div
                className={`flex items-center justify-between gap-2 rounded-xl p-3 text-xs ${
                  preview.balance_check_ok
                    ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                    : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  {preview.balance_check_ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                  )}
                  <span>
                    {preview.balance_check_ok
                      ? t.importWizard.balanceOk
                      : `${t.importWizard.balanceFail}: ${formatMoney(preview.balance_diff_cents, currency, true)}`}
                  </span>
                </div>
                <span className="tabular-nums">
                  Net: {formatMoney(preview.net_inflow_cents, currency, true)}
                </span>
              </div>
            ) : null}

            {preview.error_rows.length > 0 ? (
              <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                <div className="mb-1 font-semibold">
                  Row errors ({preview.error_rows.length})
                </div>
                <ul className="max-h-28 space-y-1 overflow-y-auto">
                  {preview.error_rows.slice(0, 10).map((e, i) => (
                    <li key={i} className="tabular-nums">
                      Row #{e.row_num}: {e.message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {preview.bank_rows && preview.bank_rows.length > 0 ? (
              <div className="overflow-x-auto rounded-xl bg-[var(--block-2)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="whitespace-nowrap py-2 pl-3 pr-2">{t.common.date}</th>
                      <th className="whitespace-nowrap px-2 py-2">{t.common.counterparty}</th>
                      <th className="whitespace-nowrap px-2 py-2 text-right">{t.common.amount}</th>
                      <th className="whitespace-nowrap py-2 pl-2 pr-3">{t.common.status}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.bank_rows.slice(0, 8).map((r) => (
                      <tr key={r.row_num} className="border-b border-[var(--separator)] last:border-b-0">
                        <td className="whitespace-nowrap py-2 pl-3 pr-2 tabular-nums">{r.tx_date}</td>
                        <td className="max-w-[180px] truncate px-2 py-2">{r.counterparty_clean || r.counterparty}</td>
                        <td className={`whitespace-nowrap px-2 py-2 text-right font-medium tabular-nums ${r.direction === 'in' ? 'text-[var(--primary-text)]' : 'text-[var(--text)]'}`}>
                          {r.direction === 'in' ? '+' : '-'}
                          {formatMoney(r.amount_cents, currency)}
                        </td>
                        <td className="whitespace-nowrap py-2 pl-2 pr-3">
                          {r.duplicate_tx_no ? (
                            <span className="text-[var(--warning-text)]">Dup tx_no (skip)</span>
                          ) : r.suspected_duplicate ? (
                            <span className="text-[var(--warning-text)]">Suspected dup</span>
                          ) : (
                            <span className="text-[var(--primary-text)]">Ready</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </RightDrawer>
  )
}
