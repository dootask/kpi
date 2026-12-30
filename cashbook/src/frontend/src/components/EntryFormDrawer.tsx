import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, FileSpreadsheet } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DrawerShell } from '@/components/DrawerShell'
import { api, parseDecimalInputToMinor } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CashShift } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export type EntryDrawerMode = 'entry' | 'csv' | 'amend'

export interface EntryFormDrawerProps {
  open: boolean
  mode: EntryDrawerMode
  activeShifts: Array<CashShift>
  closedShifts: Array<CashShift>
  defaultShiftId?: string
  onClose: () => void
  onSuccess: () => void
}

const SAMPLE_CSV = `kind,amount,currency,payment_method,source_system,source_key,reason,voucher_no
receipt,120.00,CNY,cash,pos,POS-20270201-099,午后零售现钞汇总,VCH-0201-99
receipt,88.00,CNY,wechat_pay,pos,POS-20270201-WX1,微信扫码（将被拦截）,VCH-WX-01`

export default function EntryFormDrawer({
  open,
  mode,
  activeShifts,
  closedShifts,
  defaultShiftId,
  onClose,
  onSuccess,
}: EntryFormDrawerProps) {
  const { t } = useLocale()
  const displayMode = useFrozenSnapshot(mode, open) ?? 'entry'

  const [shiftId, setShiftId] = useState('')
  const [closedShiftId, setClosedShiftId] = useState('')
  const [kind, setKind] = useState<
    'receipt' | 'refund' | 'cash_payout' | 'float_in' | 'safe_drop'
  >('receipt')
  const [amountStr, setAmountStr] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [sourceSystem, setSourceSystem] = useState('pos')
  const [sourceKey, setSourceKey] = useState('')
  const [voucherNo, setVoucherNo] = useState('')
  const [reason, setReason] = useState('')
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [previewRun, setPreviewRun] = useState<{
    id: string
    total_rows: number
    valid_rows: number
    skipped_rows: number
    error_rows: number
    rows: Array<{
      row_no: number
      status: string
      error_code: string
      error_message: string
    }>
  } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setShiftId(defaultShiftId || activeShifts[0]?.id || '')
    setClosedShiftId(closedShifts[0]?.id || '')
    setKind('receipt')
    setAmountStr('')
    setPaymentMethod('cash')
    setSourceSystem('pos')
    setSourceKey('')
    setVoucherNo('')
    setReason('')
    setPreviewRun(null)
  }, [open, defaultShiftId, activeShifts, closedShifts])

  const selectedShift = activeShifts.find((s) => s.id === shiftId)
  const isOutflow =
    kind === 'refund' || kind === 'cash_payout' || kind === 'safe_drop'

  async function handleSubmitEntry() {
    if (!shiftId) {
      await showToast('warning', t('请选择活动班次', 'Select an active shift'))
      return
    }
    const rawMinor = parseDecimalInputToMinor(amountStr)
    if (!rawMinor || rawMinor === 0) {
      await showToast(
        'warning',
        t('请输入有效的非零金额（最多两位小数）', 'Enter a valid non-zero amount'),
      )
      return
    }
    const signedMinor = isOutflow ? -Math.abs(rawMinor) : Math.abs(rawMinor)
    setSubmitting(true)
    try {
      await api.postEntry({
        shift_id: shiftId,
        kind,
        amount_minor: signedMinor,
        currency: selectedShift?.currency,
        payment_method: paymentMethod,
        source_system: sourceSystem,
        source_key: sourceKey.trim() || undefined,
        voucher_no: voucherNo.trim() || undefined,
        reason: reason.trim() || undefined,
      })
      await showToast('success', t('现金流水已过账', 'Cash entry posted'))
      onSuccess()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handlePreviewCsv() {
    if (!shiftId || !csvText.trim()) {
      await showToast('warning', t('请选择班次并填写 CSV 内容', 'Select shift and enter CSV'))
      return
    }
    setSubmitting(true)
    try {
      const res = await api.previewImport({ shift_id: shiftId, csv: csvText })
      setPreviewRun(res)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleCommitCsv() {
    if (!previewRun) return
    setSubmitting(true)
    try {
      await api.commitImport(previewRun.id)
      await showToast('success', t('有效现金流水已批量导入', 'Valid cash rows imported'))
      onSuccess()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleAmendClosed() {
    if (!closedShiftId) {
      await showToast('warning', t('请选择要引用的已关班次', 'Select a closed shift'))
      return
    }
    const amt = parseDecimalInputToMinor(amountStr)
    if (!amt || amt === 0) {
      await showToast('warning', t('请输入补正金额（正数收现/负数支出）', 'Enter non-zero amendment amount'))
      return
    }
    if (!reason.trim()) {
      await showToast('warning', t('请填写已关班补正说明', 'Enter amendment reason'))
      return
    }
    setSubmitting(true)
    try {
      await api.amendClosedShift(closedShiftId, {
        amount_minor: amt,
        reason: reason.trim(),
        voucher_no: voucherNo.trim() || undefined,
      })
      await showToast(
        'success',
        t('已在当前活动班创建补正记录，原已关班日报保持不变', 'Amendment posted in current active shift'),
      )
      onSuccess()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const title =
    displayMode === 'csv'
      ? t('POS 现金流水 CSV 导入', 'POS Cash CSV Import')
      : displayMode === 'amend'
        ? t('已关班晚到款补正', 'Closed Shift Amendment')
        : t('登记现金收付流水', 'Post Physical Cash Entry')

  const subtitle =
    displayMode === 'csv'
      ? t('自动按来源键去重并逐行拦截电子支付', 'Deduplicates by source key and blocks electronic payments')
      : displayMode === 'amend'
        ? t('在当前活动班入账并引用原已关班，不篡改历史日报', 'Posts in active shift referencing closed shift')
        : t('仅记实物现金，过账后不可直接修改删除', 'Physical cash only; immutable once posted')

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--fill-button)] text-[var(--text)] cb-hover-fill transition-colors"
          >
            {t('取消', 'Cancel')}
          </button>
          {displayMode === 'entry' ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmitEntry()}
              className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary disabled:opacity-50 transition-colors"
            >
              {submitting ? t('过账中...', 'Posting...') : t('确认过账', 'Post Entry')}
            </button>
          ) : displayMode === 'amend' ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleAmendClosed()}
              className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary disabled:opacity-50 transition-colors"
            >
              {submitting ? t('提交中...', 'Submitting...') : t('在当前班补正', 'Post Amendment')}
            </button>
          ) : previewRun && previewRun.valid_rows > 0 ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCommitCsv()}
              className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary disabled:opacity-50 transition-colors"
            >
              {submitting
                ? t('导入中...', 'Importing...')
                : t(`提交有效行 (${previewRun.valid_rows})`, `Commit Valid (${previewRun.valid_rows})`)}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handlePreviewCsv()}
              className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg px-4 text-xs font-medium bg-[var(--brand)] text-white cb-hover-primary disabled:opacity-50 transition-colors"
            >
              {submitting ? t('预检中...', 'Validating...') : t('预检 CSV', 'Preview CSV')}
            </button>
          )}
        </div>
      }
    >
      {displayMode === 'entry' ? (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('目标活动班次', 'Active Shift')}
            </label>
            <AppSelect
              value={shiftId}
              onValueChange={setShiftId}
              placeholder={t('选择活动班次', 'Select active shift')}
              options={activeShifts.map((s) => ({
                value: s.id,
                label: `${s.location_code} · ${s.shift_name} (${s.currency})`,
              }))}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('现金流水类型', 'Entry Kind')}
              </label>
              <AppSelect
                value={kind}
                onValueChange={(v) => setKind(v as typeof kind)}
                options={[
                  { value: 'receipt', label: t('收现 (+)', 'Cash Receipt (+)') },
                  { value: 'float_in', label: t('备用金补入 (+)', 'Float Top-up (+)') },
                  { value: 'refund', label: t('现金退款 (-)', 'Cash Refund (-)') },
                  { value: 'cash_payout', label: t('现金支付 (-)', 'Cash Payout (-)') },
                  { value: 'safe_drop', label: t('向保险箱缴存 (-)', 'Safe Drop (-)') },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('支付介质校验', 'Payment Medium')}
              </label>
              <AppSelect
                value={paymentMethod}
                onValueChange={setPaymentMethod}
                options={[
                  { value: 'cash', label: t('实物现金（允许）', 'Physical Cash (Allowed)') },
                  { value: 'wechat_pay', label: t('微信支付（测试拦截）', 'WeChat Pay (Blocked)') },
                  { value: 'alipay', label: t('支付宝（测试拦截）', 'Alipay (Blocked)') },
                  { value: 'card', label: t('银行刷卡（测试拦截）', 'Card (Blocked)') },
                ]}
              />
            </div>
          </div>

          {paymentMethod !== 'cash' ? (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {t(
                  '非实物现金方式（微信/支付宝/刷卡/储值）不允许计入钱箱余额，提交时服务端将直接返回 422 拦截。',
                  'Electronic payments are not physical cash and will be rejected with HTTP 422 on submit.',
                )}
              </span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('金额（自动按类型定符号）', 'Amount (Auto-signed by kind)')}{' '}
                {selectedShift ? `[${selectedShift.currency}]` : ''}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder={isOutflow ? '200.00' : '500.00'}
                className="cb-input tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('凭证号 / 封袋号', 'Voucher / Seal No.')}
              </label>
              <input
                type="text"
                value={voucherNo}
                onChange={(e) => setVoucherNo(e.target.value)}
                placeholder="VCH-0201-05"
                className="cb-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('来源系统', 'Source System')}
              </label>
              <AppSelect
                value={sourceSystem}
                onValueChange={setSourceSystem}
                options={[
                  { value: 'pos', label: 'POS' },
                  { value: 'manual', label: t('手工现金单', 'Manual') },
                  { value: 'expense', label: t('报销现付引用', 'Expense Ref') },
                  { value: 'safe_drop', label: t('保险箱缴存', 'Safe Drop') },
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('唯一来源单号（防重复导入）', 'Source Key (Dedup)')}
              </label>
              <input
                type="text"
                value={sourceKey}
                onChange={(e) => setSourceKey(e.target.value)}
                placeholder="POS-20270201-010"
                className="cb-input"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('摘要 / 原因说明', 'Reason / Note')}
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('例如：午后零售现金收款或零星配送现付', 'e.g. Retail cash receipt or petty delivery payout')}
              className="cb-textarea"
            />
          </div>
        </div>
      ) : displayMode === 'amend' ? (
        <div className="space-y-4">
          <div className="rounded-xl bg-[var(--info-soft)] p-3 text-xs text-[var(--info-text)]">
            {t(
              '已关班次不可补插或重开覆盖。系统将在同钱箱当前活动班记入一条补正流水并关联原班，原已关班日报金额水位保持不变。',
              'Closed shifts are immutable. Amendments post into the current active shift while referencing the closed shift.',
            )}
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('关联已关班次', 'Original Closed Shift')}
            </label>
            <AppSelect
              value={closedShiftId}
              onValueChange={setClosedShiftId}
              placeholder={t('选择已关班次', 'Select closed shift')}
              options={closedShifts.map((s) => ({
                value: s.id,
                label: `${s.location_code} · ${s.shift_name} (${s.closed_formatted ?? s.book_balance_formatted ?? ''})`,
              }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('补正金额（正数收现 / 负数支出）', 'Amendment Amount (+/-)')}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="50.00"
                className="cb-input tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('凭证号', 'Voucher No.')}
              </label>
              <input
                type="text"
                value={voucherNo}
                onChange={(e) => setVoucherNo(e.target.value)}
                placeholder="AMD-0201-01"
                className="cb-input"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('补正原因（必填）', 'Amendment Reason (Required)')}
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('例如：前班晚到现金 50.00 元，在当前早班补正入账', 'e.g. Late 50.00 cash from previous closed shift')}
              className="cb-textarea"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('导入目标活动班次', 'Target Active Shift')}
            </label>
            <AppSelect
              value={shiftId}
              onValueChange={setShiftId}
              options={activeShifts.map((s) => ({
                value: s.id,
                label: `${s.location_code} · ${s.shift_name} (${s.currency})`,
              }))}
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('UTF-8 CSV 内容', 'UTF-8 CSV Content')}
              </label>
              <button
                type="button"
                onClick={() => {
                  setCsvText(SAMPLE_CSV)
                  setPreviewRun(null)
                }}
                className="inline-flex items-center gap-1 text-xs text-[var(--primary-text)] hover:underline"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {t('填入示例', 'Load Sample')}
              </button>
            </div>
            <textarea
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value)
                setPreviewRun(null)
              }}
              rows={6}
              className="cb-textarea font-mono text-xs"
            />
          </div>

          {previewRun ? (
            <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
              <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
                <span className="text-[var(--primary-text)]">
                  {t(`有效: ${previewRun.valid_rows}`, `Valid: ${previewRun.valid_rows}`)}
                </span>
                <span className="text-[var(--warning-text)]">
                  {t(`重复跳过: ${previewRun.skipped_rows}`, `Duplicate: ${previewRun.skipped_rows}`)}
                </span>
                <span className="text-[var(--danger-text)]">
                  {t(`拦截错误: ${previewRun.error_rows}`, `Rejected: ${previewRun.error_rows}`)}
                </span>
              </div>
              <div className="divide-y divide-[var(--separator)]">
                {previewRun.rows.map((r) => (
                  <div
                    key={r.row_no}
                    className="flex items-center justify-between gap-2 py-1.5 text-xs"
                  >
                    <span className="text-[var(--text-2)]">
                      #{r.row_no} · {r.error_message || t('校验通过', 'Valid')}
                    </span>
                    {r.status === 'valid' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                    ) : (
                      <span className="shrink-0 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] text-[var(--danger-text)]">
                        {r.error_code || r.status}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </DrawerShell>
  )
}
