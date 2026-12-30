import { useEffect, useState } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { createSupplierApi, updateSupplierApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { ALL_SUPPLIER_CATEGORIES } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type { Supplier, SupplierCategory, SupplierTier } from '@/lib/types'

export function SupplierFormDrawer({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean
  editing: Supplier | null
  onClose: () => void
  onSaved: () => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)
  const displayEditing = useFrozenSnapshot(editing, open)

  const [name, setName] = useState('')
  const [category, setCategory] = useState<SupplierCategory>('it_hardware')
  const [contactName, setContactName] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [paymentTerms, setPaymentTerms] = useState('月结30天')
  const [settlementDays, setSettlementDays] = useState('30')
  const [bankName, setBankName] = useState('')
  const [bankAccount, setBankAccount] = useState('')
  const [taxId, setTaxId] = useState('')
  const [tier, setTier] = useState<SupplierTier>('A')
  const [serviceScore, setServiceScore] = useState('4.5')
  const [status, setStatus] = useState<'active' | 'inactive'>('active')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    if (editing) {
      setName(editing.name)
      setCategory(editing.category)
      setContactName(editing.contactName)
      setContactPhone(editing.contactPhone)
      setContactEmail(editing.contactEmail)
      setPaymentTerms(editing.paymentTerms)
      setSettlementDays(String(editing.settlementDays))
      setBankName(editing.bankName)
      setBankAccount(editing.bankAccount)
      setTaxId(editing.taxId)
      setTier(editing.tier)
      setServiceScore(String(editing.serviceScore))
      setStatus(editing.status)
      setNotes(editing.notes)
    } else {
      setName('')
      setCategory('it_hardware')
      setContactName('')
      setContactPhone('')
      setContactEmail('')
      setPaymentTerms(locale === 'zh' ? '月结30天' : 'Net 30')
      setSettlementDays('30')
      setBankName('')
      setBankAccount('')
      setTaxId('')
      setTier('A')
      setServiceScore('4.5')
      setStatus('active')
      setNotes('')
    }
  }, [open, editing, locale])

  if (!rendered) return null

  async function handleSave() {
    if (!name.trim()) {
      await showToast(
        'warning',
        locale === 'zh' ? '请填写供应商名称' : 'Supplier name is required',
      )
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        category,
        contactName: contactName.trim(),
        contactPhone: contactPhone.trim(),
        contactEmail: contactEmail.trim(),
        paymentTerms: paymentTerms.trim(),
        settlementDays: Number(settlementDays) || 30,
        bankName: bankName.trim(),
        bankAccount: bankAccount.trim(),
        taxId: taxId.trim(),
        tier,
        serviceScore: Number(serviceScore) || 4.5,
        status,
        notes: notes.trim(),
      }
      if (editing) {
        await updateSupplierApi(editing.id, payload)
      } else {
        await createSupplierApi(payload)
      }
      await showToast('success', t('toast.saved'))
      onSaved()
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-drawer-root="supplier-form"
      data-drawer-open={open ? 'true' : 'false'}
      data-drawer-z={drawerZ}
      style={{ zIndex: drawerZ }}
      className="fixed inset-0 flex justify-end"
    >
      <div
        data-state={state}
        onClick={onClose}
        className="proc-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-back-managed="true"
        data-state={state}
        className="proc-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[540px]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="proc-drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('action.cancel')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors proc-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold leading-snug text-[var(--text)]">
              {displayEditing
                ? locale === 'zh'
                  ? `编辑供应商 · ${displayEditing.code}`
                  : `Edit Supplier · ${displayEditing.code}`
                : locale === 'zh'
                  ? '新增供应商档案'
                  : 'New Supplier Profile'}
            </h2>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '供应商名称 *' : 'Supplier Name *'}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  locale === 'zh'
                    ? '例如：华创智联科技有限公司'
                    : 'e.g., Apex Hardware Supply Ltd.'
                }
                className="proc-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '主营类目' : 'Category'}
                </label>
                <AppSelect
                  value={category}
                  onValueChange={(v) => setCategory(v as SupplierCategory)}
                  options={ALL_SUPPLIER_CATEGORIES.map((c) => ({
                    value: c,
                    label: t(`sup.category.${c}`),
                  }))}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '合作状态' : 'Status'}
                </label>
                <AppSelect
                  value={status}
                  onValueChange={(v) => setStatus(v as 'active' | 'inactive')}
                  options={[
                    { value: 'active', label: t('sup.status.active') },
                    { value: 'inactive', label: t('sup.status.inactive') },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '联系人' : 'Contact'}
                </label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="proc-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '联系电话' : 'Phone'}
                </label>
                <input
                  type="text"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="proc-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '电子邮箱' : 'Email'}
                </label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="proc-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '结算账期描述' : 'Payment Terms'}
                </label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className="proc-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '账期天数' : 'Settlement Days'}
                </label>
                <input
                  type="number"
                  min="0"
                  value={settlementDays}
                  onChange={(e) => setSettlementDays(e.target.value)}
                  className="proc-input tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '开户行' : 'Bank Name'}
                </label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="proc-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '收款账号' : 'Bank Account'}
                </label>
                <input
                  type="text"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  className="proc-input tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '纳税人识别号' : 'Tax ID'}
                </label>
                <input
                  type="text"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  className="proc-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '合作等级' : 'Tier'}
                </label>
                <AppSelect
                  value={tier}
                  onValueChange={(v) => setTier(v as SupplierTier)}
                  options={[
                    { value: 'S', label: 'S 级' },
                    { value: 'A', label: 'A 级' },
                    { value: 'B', label: 'B 级' },
                    { value: 'C', label: 'C 级' },
                  ]}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '服务评分 (1-5)' : 'Service Score (1-5)'}
                </label>
                <input
                  type="number"
                  min="1"
                  max="5"
                  step="0.1"
                  value={serviceScore}
                  onChange={(e) => setServiceScore(e.target.value)}
                  className="proc-input tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '合作备注' : 'Notes'}
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="proc-textarea"
              />
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('action.cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors proc-hover-primary disabled:opacity-50"
          >
            {t('action.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
