import { useRef, useState } from 'react'
import {
  FileText,
  Image as ImageIcon,
  Paperclip,
  Plus,
  Receipt,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { InvoiceMatchBadge } from '@/components/ProcurementBadges'
import {
  createOrderInvoiceApi,
  createUploadShortLinkApi,
  deleteInvoiceApi,
  uploadEvidenceApi,
} from '@/lib/api'
import { formatFileSize, formatMoney, todayIsoDate } from '@/lib/domain'
import { confirmAction, previewImagesSafe, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  InvoiceType,
  PurchaseInvoice,
  ThreeWayMatchSummary,
  UploadedFileRecord,
} from '@/lib/types'

export function ThreeWayMatchBar({
  poId,
  defaultTaxRate = 13,
  threeWayMatch,
  invoices,
  onMutated,
}: {
  poId: string
  defaultTaxRate?: number
  threeWayMatch: ThreeWayMatchSummary
  invoices: Array<PurchaseInvoice>
  onMutated: () => void
}) {
  const { locale, t } = useLocale()
  const [formOpen, setFormOpen] = useState(false)
  const [invoiceNo, setInvoiceNo] = useState('')
  const [invoiceCode, setInvoiceCode] = useState('')
  const [invoiceType, setInvoiceType] = useState<InvoiceType>('vat_special')
  const [amountExclTax, setAmountExclTax] = useState('')
  const [taxRate, setTaxRate] = useState(String(defaultTaxRate))
  const [invoiceDate, setInvoiceDate] = useState(todayIsoDate())
  const [notes, setNotes] = useState('')
  const [uploads, setUploads] = useState<Array<UploadedFileRecord>>([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  function openInvoiceForm() {
    setInvoiceNo('')
    setInvoiceCode('')
    setInvoiceType('vat_special')
    const rate = defaultTaxRate || 13
    setTaxRate(String(rate))
    const remExcl =
      threeWayMatch.pendingInvoiceAmount > 0
        ? (threeWayMatch.pendingInvoiceAmount / (1 + rate / 100)).toFixed(2)
        : ''
    setAmountExclTax(remExcl)
    setInvoiceDate(todayIsoDate())
    setNotes('')
    setUploads([])
    setFormOpen(true)
  }

  async function handleFileSelect(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const added: Array<UploadedFileRecord> = []
      for (const f of Array.from(files)) {
        const rec = await uploadEvidenceApi(f)
        added.push(rec)
      }
      setUploads((prev) => [...prev, ...added])
      await showToast('success', t('toast.uploadSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const exclNum = Number(amountExclTax) || 0
  const rateNum = Number(taxRate) || 0
  const calcTax = Number(((exclNum * rateNum) / 100).toFixed(2))
  const calcTotal = Number((exclNum + calcTax).toFixed(2))

  async function handleSubmit() {
    if (!invoiceNo.trim()) {
      await showToast(
        'warning',
        locale === 'zh' ? '请填写发票号码' : 'Invoice number is required',
      )
      return
    }
    if (exclNum <= 0) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '不含税金额必须大于 0'
          : 'Amount excluding tax must be > 0',
      )
      return
    }
    setSaving(true)
    try {
      await createOrderInvoiceApi(poId, {
        invoiceNo: invoiceNo.trim(),
        invoiceCode: invoiceCode.trim(),
        invoiceType,
        amountExclTax: exclNum,
        taxRate: rateNum,
        invoiceDate,
        notes: notes.trim(),
        attachmentIds: uploads.map((u) => u.id),
      })
      await showToast('success', t('toast.invoiceCreated'))
      setFormOpen(false)
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(inv: PurchaseInvoice) {
    const ok = await confirmAction({
      title: locale === 'zh' ? '删除采购发票记录' : 'Delete Invoice',
      content:
        locale === 'zh'
          ? `确认删除发票 ${inv.invoiceNo}（价税合计 ${formatMoney(inv.totalAmount)}）？`
          : `Delete invoice ${inv.invoiceNo} (${formatMoney(inv.totalAmount)})?`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteInvoiceApi(inv.id)
      await showToast('success', t('toast.deleted'))
      onMutated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function handlePreviewAttachment(att: UploadedFileRecord) {
    try {
      const link = await createUploadShortLinkApi(att.id)
      if (att.isImage) {
        const opened = await previewImagesSafe([link.url], 0)
        if (!opened) window.open(link.url, '_blank', 'noopener,noreferrer')
      } else {
        window.open(link.url, '_blank', 'noopener,noreferrer')
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-3">
      <div
        data-section-header="invoice"
        className="flex min-h-8 items-center justify-between gap-2"
      >
        <div className="flex min-w-0 items-center gap-2">
          <Receipt className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
          <h3 className="truncate text-sm font-semibold text-[var(--text)]">
            {locale === 'zh'
              ? '采购发票登记与三单核销'
              : 'Invoices & 3-Way Match'}
          </h3>
          <InvoiceMatchBadge status={threeWayMatch.matchStatus} />
        </div>
        {formOpen ? (
          <button
            type="button"
            onClick={() => setFormOpen(false)}
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-button-hover)] hover:text-[var(--text)]"
          >
            <X className="h-3.5 w-3.5 shrink-0" />
            <span>{t('action.collapse')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={openInvoiceForm}
            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>{locale === 'zh' ? '登记发票' : 'Add Invoice'}</span>
          </button>
        )}
      </div>

      {/* Three-Way Reconciliation Bar */}
      <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
          <div>
            <div className="text-[11px] text-[var(--text-3)]">
              {locale === 'zh' ? '订单总额' : 'Ordered'}
            </div>
            <div className="mt-0.5 font-semibold text-[var(--text)] tabular-nums">
              {formatMoney(threeWayMatch.orderedAmount)}
            </div>
            {threeWayMatch.rmaDeductionAmount > 0 && (
              <div className="text-[10px] text-[var(--danger-text)] tabular-nums">
                {locale === 'zh' ? '净应付 ' : 'Net '}
                {formatMoney(threeWayMatch.netPayableAmount)}
              </div>
            )}
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-3)]">
              {locale === 'zh' ? '到货验收额' : 'Received'}
            </div>
            <div className="mt-0.5 font-semibold text-[var(--text)] tabular-nums">
              {formatMoney(threeWayMatch.receivedAmount)}
            </div>
            <div className="text-[10px] text-[var(--info-text)] tabular-nums">
              {threeWayMatch.receivedPercent.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-3)]">
              {locale === 'zh' ? '已收票额' : 'Invoiced'}
            </div>
            <div className="mt-0.5 font-semibold text-[var(--primary-text)] tabular-nums">
              {formatMoney(threeWayMatch.invoicedAmount)}
            </div>
            <div className="text-[10px] text-[var(--primary-text)] tabular-nums">
              {threeWayMatch.invoicedPercent.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--text-3)]">
              {locale === 'zh' ? '待收票余额' : 'Pending Invoice'}
            </div>
            <div
              className={`mt-0.5 font-semibold tabular-nums ${
                threeWayMatch.pendingInvoiceAmount > 0.01
                  ? 'text-[var(--warning-text)]'
                  : 'text-[var(--primary-text)]'
              }`}
            >
              {formatMoney(threeWayMatch.pendingInvoiceAmount)}
            </div>
          </div>
        </div>

        {/* Visual dual progress bar */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[10px] text-[var(--text-3)]">
            <span className="w-12 shrink-0">
              {locale === 'zh' ? '到货进度' : 'Recv'}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--fill)]">
              <div
                className="h-full rounded-full bg-[var(--info)] transition-all"
                style={{
                  width: `${Math.min(100, threeWayMatch.receivedPercent)}%`,
                }}
              />
            </div>
            <span className="w-10 text-right tabular-nums">
              {threeWayMatch.receivedPercent.toFixed(0)}%
            </span>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-[var(--text-3)]">
            <span className="w-12 shrink-0">
              {locale === 'zh' ? '收票核销' : 'Inv'}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--fill)]">
              <div
                className="h-full rounded-full bg-[var(--brand)] transition-all"
                style={{
                  width: `${Math.min(100, threeWayMatch.invoicedPercent)}%`,
                }}
              />
            </div>
            <span className="w-10 text-right tabular-nums">
              {threeWayMatch.invoicedPercent.toFixed(0)}%
            </span>
          </div>
        </div>
      </div>

      {/* Inline Add Invoice Form */}
      {formOpen && (
        <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)]">
              {locale === 'zh'
                ? '登记进项采购发票（全局唯一查重）'
                : 'Register Purchase Invoice (Unique Check)'}
            </span>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-xs text-[var(--text-3)] hover:text-[var(--text)]"
            >
              {t('action.cancel')}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="min-w-0">
              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                {locale === 'zh' ? '发票号码 *（唯一查重）' : 'Invoice No. *'}
              </label>
              <input
                type="text"
                value={invoiceNo}
                onChange={(e) => setInvoiceNo(e.target.value)}
                placeholder="31002612..."
                className="proc-input tabular-nums"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                {locale === 'zh' ? '发票代码' : 'Invoice Code'}
              </label>
              <input
                type="text"
                value={invoiceCode}
                onChange={(e) => setInvoiceCode(e.target.value)}
                placeholder="03100..."
                className="proc-input tabular-nums"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                {locale === 'zh' ? '发票类型' : 'Invoice Type'}
              </label>
              <AppSelect
                value={invoiceType}
                onValueChange={(v) => setInvoiceType(v as InvoiceType)}
                options={[
                  { value: 'vat_special', label: t('inv.type.vat_special') },
                  { value: 'vat_normal', label: t('inv.type.vat_normal') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="min-w-0">
              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                {locale === 'zh' ? '不含税金额 (¥) *' : 'Excl. Tax (¥) *'}
              </label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={amountExclTax}
                onChange={(e) => setAmountExclTax(e.target.value)}
                className="proc-input tabular-nums"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                {locale === 'zh' ? '税率 (%)' : 'Tax Rate (%)'}
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="any"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="proc-input tabular-nums"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                {locale === 'zh' ? '开票日期' : 'Invoice Date'}
              </label>
              <input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="proc-input"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--block)] px-3 py-2 text-xs tabular-nums">
            <span className="text-[var(--text-3)]">
              {locale === 'zh' ? '税额 ' : 'Tax '}
              <strong className="text-[var(--text)]">
                {formatMoney(calcTax)}
              </strong>
            </span>
            <span className="text-[var(--text-3)]">
              {locale === 'zh' ? '价税合计 ' : 'Total '}
              <strong className="text-[var(--primary-text)]">
                {formatMoney(calcTotal)}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="min-w-0">
              <input
                ref={fileRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                multiple
                onChange={(e) => void handleFileSelect(e.target.files)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="inline-flex h-10 md:h-8 w-full items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] hover:bg-[var(--fill-hover)]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {uploading
                    ? locale === 'zh'
                      ? '上传中...'
                      : 'Uploading...'
                    : locale === 'zh'
                      ? '上传发票扫描件 (PDF/图片)'
                      : 'Upload Invoice Scan'}
                </span>
              </button>
            </div>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={locale === 'zh' ? '备注说明（可选）' : 'Notes'}
              className="proc-input"
            />
          </div>

          {uploads.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {uploads.map((u) => (
                <span
                  key={u.id}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--block)] px-2.5 py-1 text-[11px] text-[var(--text-2)]"
                >
                  <Paperclip className="h-3 w-3 text-[var(--primary-text)]" />
                  <span className="max-w-[140px] truncate">{u.filename}</span>
                  <span className="text-[var(--text-3)]">
                    ({formatFileSize(u.size)})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setUploads((prev) => prev.filter((x) => x.id !== u.id))
                    }
                    className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
            >
              {t('action.cancel')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit()}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white proc-hover-primary disabled:opacity-50"
            >
              {t('action.save')}
            </button>
          </div>
        </div>
      )}

      {/* Registered Invoices List */}
      {invoices.length === 0 ? (
        <div className="rounded-xl bg-[var(--block-2)] py-5 text-center text-xs text-[var(--text-3)]">
          {locale === 'zh'
            ? '暂未登记采购发票，点击「登记发票」完成三单核销'
            : 'No purchase invoices registered yet'}
        </div>
      ) : (
        <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
          {invoices.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-[var(--text)] tabular-nums">
                    {inv.invoiceNo}
                  </span>
                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-2)]">
                    {t(`inv.type.${inv.invoiceType}`)}
                  </span>
                  <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                    {inv.invoiceDate}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                  {locale === 'zh' ? '不含税 ' : 'Excl. '}
                  {formatMoney(inv.amountExclTax)} +{' '}
                  {locale === 'zh' ? '税额 ' : 'Tax '}
                  {formatMoney(inv.taxAmount)} ({inv.taxRate}%)
                  {inv.notes ? ` · ${inv.notes}` : ''}
                </div>
                {inv.attachments.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {inv.attachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => void handlePreviewAttachment(att)}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--block)] px-2 py-0.5 text-[10px] text-[var(--text-2)] hover:text-[var(--primary-text)]"
                      >
                        {att.isImage ? (
                          <ImageIcon className="h-3 w-3 text-[var(--info-text)]" />
                        ) : (
                          <FileText className="h-3 w-3 text-[var(--text-3)]" />
                        )}
                        <span className="max-w-[130px] truncate">
                          {att.filename}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-semibold text-[var(--primary-text)] tabular-nums">
                  {formatMoney(inv.totalAmount)}
                </span>
                <button
                  type="button"
                  onClick={() => void handleDelete(inv)}
                  title={t('action.delete')}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
