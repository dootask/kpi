import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  PackageSearch,
  Plus,
  Send,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserChip } from '@/components/QuoteBadges'
import {
  createQuoteApi,
  fetchCatalog,
  updateQuoteApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  ALL_CURRENCIES,
  ALL_TAX_RATES,
  calculateQuoteTotals,
  formatMoney,
  offsetIsoDate,
  todayIsoDate,
} from '@/lib/domain'
import {
  pickDooTaskUsers,
  registerBeforeClose,
  showToast,
} from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import type {
  CatalogItem,
  CompanySettings,
  CurrencyCode,
  DiscountType,
  Quote,
  QuoteDocType,
  QuoteItemInput,
  SaveQuoteInput,
  UserLite,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface QuoteFormModalProps {
  open: boolean
  editing: Quote | null
  defaultSettings: CompanySettings | null
  currentUser: UserLite | null
  onClose: () => void
  onSaved: (quote: Quote, openShareAfter?: boolean) => void
}

function emptyLine(defaultTax: number): QuoteItemInput {
  return {
    catalogItemId: '',
    code: '',
    name: '',
    spec: '',
    unit: '项',
    quantity: 1,
    unitPrice: 0,
    costPrice: 0,
    discountPercent: 0,
    taxRate: defaultTax,
  }
}

export function QuoteFormModal({
  open,
  editing,
  defaultSettings,
  currentUser,
  onClose,
  onSaved,
}: QuoteFormModalProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  const frozenEditingRef = useRef<Quote | null>(editing)
  if (open) {
    frozenEditingRef.current = editing
  }
  const activeEditing = open ? editing : frozenEditingRef.current

  useBackLayer(open, onClose)

  const [docType, setDocType] = useState<QuoteDocType>('quote')
  const [title, setTitle] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerContact, setCustomerContact] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerAddress, setCustomerAddress] = useState('')
  const [currency, setCurrency] = useState<CurrencyCode>('CNY')
  const [discountType, setDiscountType] = useState<DiscountType>('none')
  const [discountValue, setDiscountValue] = useState('0')
  const [issueDate, setIssueDate] = useState(todayIsoDate())
  const [validUntil, setValidUntil] = useState(offsetIsoDate(30))
  const [billingPeriod, setBillingPeriod] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [bankInfo, setBankInfo] = useState('')
  const [terms, setTerms] = useState('')
  const [notes, setNotes] = useState('')
  const [internalNotes, setInternalNotes] = useState('')
  const [ccUsers, setCcUsers] = useState<Array<UserLite>>([])
  const [items, setItems] = useState<Array<QuoteItemInput>>([emptyLine(6)])
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open || !dirty) return
    let disposed = false
    let unregister: (() => void) | null = null
    void registerBeforeClose('当前表单有未保存的修改，确定离开吗？').then(
      (off) => {
        if (disposed) off()
        else unregister = off
      },
    )
    return () => {
      disposed = true
      unregister?.()
    }
  }, [open, dirty])

  // Catalog picker
  const [catalog, setCatalog] = useState<Array<CatalogItem>>([])
  const [catalogPickerOpen, setCatalogPickerOpen] = useState(false)
  const [catalogQuery, setCatalogQuery] = useState('')

  useEffect(() => {
    if (!open) return
    void fetchCatalog({ activeOnly: true })
      .then((res) => setCatalog(res.items ?? []))
      .catch(() => {})
  }, [open])

  useEffect(() => {
    if (!open) return
    setDirty(false)
    setCatalogPickerOpen(false)
    setCatalogQuery('')
    if (editing) {
      setDocType(editing.docType)
      setTitle(editing.title)
      setCustomerName(editing.customerName)
      setCustomerContact(editing.customerContact)
      setCustomerEmail(editing.customerEmail)
      setCustomerPhone(editing.customerPhone)
      setCustomerAddress(editing.customerAddress)
      setCurrency(editing.currency)
      setDiscountType(editing.discountType)
      setDiscountValue(String(editing.discountValue ?? 0))
      setIssueDate(editing.issueDate || todayIsoDate())
      setValidUntil(editing.validUntil || offsetIsoDate(30))
      setBillingPeriod(editing.billingPeriod || '')
      setCompanyName(editing.companyName || defaultSettings?.companyName || '')
      setBankInfo(editing.bankInfo || defaultSettings?.bankInfo || '')
      setTerms(editing.terms || defaultSettings?.defaultTerms || '')
      setNotes(editing.notes || '')
      setInternalNotes(editing.internalNotes || '')
      setCcUsers(
        (editing.ccUserIds ?? []).map((uid) => ({
          userid: uid,
          nickname: `用户#${uid}`,
        })),
      )
      setItems(
        editing.items.length > 0
          ? editing.items.map((it) => ({
              catalogItemId: it.catalogItemId || '',
              code: it.code,
              name: it.name,
              spec: it.spec,
              unit: it.unit,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              costPrice: it.costPrice ?? 0,
              discountPercent: it.discountPercent,
              taxRate: it.taxRate,
            }))
          : [emptyLine(defaultSettings?.defaultTaxRate ?? 6)],
      )
    } else {
      const defTax = defaultSettings?.defaultTaxRate ?? 6
      setDocType('quote')
      setTitle('')
      setCustomerName('')
      setCustomerContact('')
      setCustomerEmail('')
      setCustomerPhone('')
      setCustomerAddress('')
      setCurrency(defaultSettings?.defaultCurrency ?? 'CNY')
      setDiscountType('none')
      setDiscountValue('0')
      setIssueDate(todayIsoDate())
      setValidUntil(offsetIsoDate(30))
      setBillingPeriod('')
      setCompanyName(defaultSettings?.companyName || '')
      setBankInfo(defaultSettings?.bankInfo || '')
      setTerms(defaultSettings?.defaultTerms || '')
      setNotes('')
      setInternalNotes('')
      setCcUsers([])
      setItems([emptyLine(defTax)])
    }
  }, [open, editing, defaultSettings])

  const liveCalc = useMemo(
    () =>
      calculateQuoteTotals(items, discountType, Number(discountValue) || 0),
    [items, discountType, discountValue],
  )

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase()
    if (!q) return catalog
    return catalog.filter((c) =>
      `${c.code} ${c.name} ${c.spec}`.toLowerCase().includes(q),
    )
  }, [catalog, catalogQuery])

  if (!rendered) return null

  function updateLine(index: number, patch: Partial<QuoteItemInput>) {
    setItems((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    )
  }

  function removeLine(index: number) {
    setItems((prev) =>
      prev.length > 1 ? prev.filter((_, i) => i !== index) : prev,
    )
  }

  function insertCatalogItem(c: CatalogItem) {
    const newRow: QuoteItemInput = {
      catalogItemId: c.id,
      code: c.code,
      name: c.name,
      spec: c.spec,
      unit: c.unit,
      quantity: 1,
      unitPrice: c.unitPrice,
      costPrice: c.costPrice,
      discountPercent: 0,
      taxRate: c.taxRate,
    }
    setItems((prev) => {
      if (prev.length === 1 && !prev[0].name.trim() && prev[0].unitPrice === 0) {
        return [newRow]
      }
      return [...prev, newRow]
    })
    setCatalogPickerOpen(false)
    setCatalogQuery('')
  }

  async function handleSelectCc() {
    const picked = await pickDooTaskUsers({
      selected: ccUsers.map((u) => u.userid),
      max: 10,
    })
    if (picked.status === 'picked') {
      setCcUsers(picked.users)
      setDirty(true)
    } else if (picked.status === 'unsupported') {
      await showToast('info', '请在工作台内使用原生选人组件')
    }
  }

  async function handleSubmit(sendNow: boolean) {
    if (!title.trim()) {
      await showToast('warning', '请填写报价单/对账单标题')
      return
    }
    if (!customerName.trim()) {
      await showToast('warning', '请填写客户公司名称')
      return
    }
    const validItems = items.filter((it) => it.name.trim() !== '')
    if (validItems.length === 0) {
      await showToast('warning', '请至少填写一条有效产品或服务明细')
      return
    }

    const payload: SaveQuoteInput = {
      docType,
      title: title.trim(),
      customerName: customerName.trim(),
      customerContact: customerContact.trim(),
      customerEmail: customerEmail.trim(),
      customerPhone: customerPhone.trim(),
      customerAddress: customerAddress.trim(),
      currency,
      discountType,
      discountValue: Number(discountValue) || 0,
      issueDate,
      validUntil,
      billingPeriod: billingPeriod.trim(),
      companyName: companyName.trim(),
      bankInfo: bankInfo.trim(),
      terms: terms.trim(),
      notes: notes.trim(),
      internalNotes: internalNotes.trim(),
      ownerUserid: activeEditing?.ownerUserid || currentUser?.userid || 0,
      ownerName: activeEditing?.ownerName || currentUser?.nickname || '',
      ownerAvatar: activeEditing?.ownerAvatar || currentUser?.avatar || '',
      ccUserIds: ccUsers.map((u) => u.userid),
      projectId: activeEditing?.projectId || 0,
      sendNow,
      items: validItems,
    }

    setSaving(true)
    try {
      const res = activeEditing
        ? await updateQuoteApi(activeEditing.id, payload)
        : await createQuoteApi(payload)
      await showToast(
        'success',
        activeEditing
          ? '单据已更新'
          : sendNow
            ? '单据已创建并生成分享链接'
            : '已保存单据草稿',
      )
      setDirty(false)
      onSaved(res.quote, sendNow)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      data-state={state}
      className="qt-backdrop fixed inset-0 z-50 flex justify-end bg-mask"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="qt-drawer-panel flex h-full w-full max-w-3xl flex-col bg-block shadow-[var(--drawer-shadow)]"
        onClick={(e) => e.stopPropagation()}
        onInput={() => setDirty(true)}
      >
        {/* Drawer Header */}
        <div className="qt-drawer-header border-b border-separator">
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fill text-text-2 qt-hover-fill"
            aria-label="Close"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
            <h2 className="truncate text-[15px] font-semibold">
              {activeEditing
                ? `${t('editBtn')} ${activeEditing.quoteNo} (v${activeEditing.version})`
                : t('newQuote')}
            </h2>

            <div className="inline-flex rounded-[12px] bg-fill p-0.5 text-xs select-none">
              <button
                type="button"
                onClick={() => {
                  setDocType('quote')
                  setDirty(true)
                }}
                className={`inline-flex h-[28px] items-center whitespace-nowrap rounded-[10px] px-2.5 font-medium transition-colors ${
                  docType === 'quote'
                    ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                    : 'text-text-2'
                }`}
              >
                {t('doc_quote')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDocType('statement')
                  setDirty(true)
                }}
                className={`inline-flex h-[28px] items-center whitespace-nowrap rounded-[10px] px-2.5 font-medium transition-colors ${
                  docType === 'statement'
                    ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                    : 'text-text-2'
                }`}
              >
                {t('doc_statement')}
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {/* Basic & Customer Info */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-medium text-text-2">
                单据标题 *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  docType === 'statement'
                    ? '例如：2026年12月技术服务月度对账单'
                    : '例如：企业私有化协同平台年度部署报价方案'
                }
                className="qt-input"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">币种</label>
              <AppSelect
                value={currency}
                onValueChange={(v) => setCurrency(v as CurrencyCode)}
                options={ALL_CURRENCIES.map((c) => ({ value: c, label: c }))}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('customerName')} *
              </label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="输入客户公司全称"
                className="qt-input"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('customerContact')}
              </label>
              <input
                type="text"
                value={customerContact}
                onChange={(e) => setCustomerContact(e.target.value)}
                placeholder="联系人姓名/职务"
                className="qt-input"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('customerEmail')}
              </label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="name@company.com"
                className="qt-input"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('customerPhone')}
              </label>
              <input
                type="text"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="手机或座机"
                className="qt-input"
              />
            </div>

            <div className="min-w-0 space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('issueDate')}
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="qt-input"
              />
            </div>

            <div className="min-w-0 space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('validUntil')}
              </label>
              <input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="qt-input"
              />
            </div>

            {docType === 'statement' && (
              <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                <label className="text-xs font-medium text-text-2">
                  {t('billingPeriod')}
                </label>
                <input
                  type="text"
                  value={billingPeriod}
                  onChange={(e) => setBillingPeriod(e.target.value)}
                  placeholder="例如：2026-12-01 ~ 2026-12-31"
                  className="qt-input"
                />
              </div>
            )}
          </div>

          {/* Line Items Section */}
          <div className="space-y-2.5 rounded-2xl bg-block-2 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-foreground">
                {t('itemsTitle')} ({items.length})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCatalogPickerOpen((v) => !v)}
                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary-soft px-3 text-xs font-medium text-primary-text transition hover:bg-primary-soft-hover"
                >
                  <PackageSearch className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('insertFromCatalog')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      emptyLine(defaultSettings?.defaultTaxRate ?? 6),
                    ])
                  }
                  className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-fill-button px-2.5 text-xs font-medium text-foreground qt-hover-fill"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('addCustomLine')}</span>
                </button>
              </div>
            </div>

            {/* Catalog Quick Picker */}
            {catalogPickerOpen && (
              <div className="space-y-2 rounded-xl border border-separator bg-block p-2.5">
                <input
                  type="text"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  placeholder={t('catalogSearchHint')}
                  className="qt-input"
                />
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {filteredCatalog.length === 0 ? (
                    <div className="py-4 text-center text-xs text-text-3">
                      未找到匹配的产品条目
                    </div>
                  ) : (
                    filteredCatalog.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => insertCatalogItem(c)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition qt-hover-fill"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-foreground">
                            <span className="mr-1.5 font-mono text-[11px] text-text-3">
                              {c.code}
                            </span>
                            {c.name}
                          </div>
                          {c.spec && (
                            <div className="truncate text-[11px] text-text-3">
                              {c.spec}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="font-semibold text-foreground">
                            {formatMoney(c.unitPrice, c.currency)} / {c.unit}
                          </div>
                          <div className="text-[10px] text-text-3">
                            成本 {formatMoney(c.costPrice, c.currency)} · 税率{' '}
                            {c.taxRate}%
                          </div>
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Editable Rows */}
            <div className="space-y-2">
              {items.map((row, idx) => {
                const lineCalc = liveCalc.lines[idx]
                return (
                  <div
                    key={idx}
                    className="space-y-2 rounded-xl bg-block p-3"
                  >
                    <div className="flex items-start gap-2">
                      <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-12">
                        <div className="sm:col-span-3">
                          <input
                            type="text"
                            value={row.code}
                            onChange={(e) =>
                              updateLine(idx, { code: e.target.value })
                            }
                            placeholder="SKU 编码"
                            className="qt-input font-mono text-xs"
                          />
                        </div>
                        <div className="sm:col-span-5">
                          <input
                            type="text"
                            value={row.name}
                            onChange={(e) =>
                              updateLine(idx, { name: e.target.value })
                            }
                            placeholder="产品或服务名称 *"
                            className="qt-input"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <input
                            type="text"
                            value={row.spec}
                            onChange={(e) =>
                              updateLine(idx, { spec: e.target.value })
                            }
                            placeholder="规格/交付说明"
                            className="qt-input"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={items.length <= 1}
                        onClick={() => removeLine(idx)}
                        className="flex h-10 md:h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-fill text-text-3 transition hover:bg-danger-soft hover:text-danger-text disabled:opacity-30"
                        title="删除行"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                      <div className="space-y-0.5">
                        <span className="text-[10px] text-text-3">
                          {t('colQty')} / {t('colUnit')}
                        </span>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={row.quantity}
                            onChange={(e) =>
                              updateLine(idx, {
                                quantity: Number(e.target.value) || 0,
                              })
                            }
                            className="qt-input w-2/3 tabular-nums"
                          />
                          <input
                            type="text"
                            value={row.unit}
                            onChange={(e) =>
                              updateLine(idx, { unit: e.target.value })
                            }
                            className="qt-input w-1/3 px-1.5 text-center"
                          />
                        </div>
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-[10px] text-text-3">
                          {t('colUnitPrice')}
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={row.unitPrice}
                          onChange={(e) =>
                            updateLine(idx, {
                              unitPrice: Number(e.target.value) || 0,
                            })
                          }
                          className="qt-input tabular-nums"
                        />
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-[10px] text-text-3">
                          {t('colCostPrice')}
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={row.costPrice}
                          onChange={(e) =>
                            updateLine(idx, {
                              costPrice: Number(e.target.value) || 0,
                            })
                          }
                          className="qt-input tabular-nums"
                        />
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-[10px] text-text-3">
                          {t('colDiscount')}
                        </span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="any"
                          value={row.discountPercent}
                          onChange={(e) =>
                            updateLine(idx, {
                              discountPercent: Number(e.target.value) || 0,
                            })
                          }
                          className="qt-input tabular-nums"
                        />
                      </div>

                      <div className="space-y-0.5">
                        <span className="text-[10px] text-text-3">
                          {t('colTaxRate')}
                        </span>
                        <AppSelect
                          value={String(row.taxRate)}
                          onValueChange={(v) =>
                            updateLine(idx, { taxRate: Number(v) || 0 })
                          }
                          options={ALL_TAX_RATES.map((r) => ({
                            value: String(r),
                            label: `${r}%`,
                          }))}
                        />
                      </div>

                      <div className="flex flex-col justify-end text-right">
                        <span className="text-[10px] text-text-3">
                          {t('colLineTotal')}
                        </span>
                        <div className="flex h-10 md:h-8 items-center justify-end font-semibold tabular-nums text-xs text-foreground">
                          {formatMoney(lineCalc?.lineTotal ?? 0, currency)}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Order Discount & Live Financial Summary */}
            <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-2">
              <div className="space-y-2 rounded-xl bg-block p-3">
                <div className="text-xs font-medium text-text-2">
                  {t('orderDiscount')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <AppSelect
                    value={discountType}
                    onValueChange={(v) => setDiscountType(v as DiscountType)}
                    options={[
                      { value: 'none', label: t('discount_none') },
                      { value: 'percent', label: t('discount_percent') },
                      { value: 'amount', label: t('discount_amount') },
                    ]}
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    disabled={discountType === 'none'}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder="0"
                    className="qt-input tabular-nums disabled:opacity-40"
                  />
                </div>
                {/* Internal Margin Live Preview */}
                <div className="mt-2 flex items-center justify-between rounded-lg bg-primary-soft px-2.5 py-2 text-xs text-primary-text">
                  <span className="inline-flex items-center gap-1 font-medium">
                    <TrendingUp className="h-3.5 w-3.5" />
                    内部毛利测算
                  </span>
                  <span className="font-semibold tabular-nums">
                    成本 {formatMoney(liveCalc.costTotal, currency)} · 毛利{' '}
                    {formatMoney(liveCalc.grossProfit, currency)} (
                    {liveCalc.grossMargin.toFixed(1)}%)
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl bg-block p-3 text-xs">
                <div className="flex justify-between text-text-2">
                  <span>{t('subtotalExclTax')}</span>
                  <span className="tabular-nums">
                    {formatMoney(liveCalc.subtotalExclTax, currency)}
                  </span>
                </div>
                <div className="flex justify-between text-text-2">
                  <span>{t('discountTotal')}</span>
                  <span className="tabular-nums text-primary-text">
                    -{formatMoney(liveCalc.discountTotal, currency)}
                  </span>
                </div>
                <div className="flex justify-between text-text-2">
                  <span>{t('taxTotal')}</span>
                  <span className="tabular-nums">
                    {formatMoney(liveCalc.taxTotal, currency)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-separator pt-1.5 text-sm font-bold text-foreground">
                  <span>{t('grandTotal')}</span>
                  <span className="tabular-nums">
                    {formatMoney(liveCalc.grandTotal, currency)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Seller Header, Terms, CC & Internal Notes */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('companyName')}
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="qt-input"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('ccLabel')}
              </label>
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-fill px-2.5 py-1.5 min-h-[40px] md:min-h-[32px]">
                {ccUsers.map((u) => (
                  <UserChip
                    key={u.userid}
                    userid={u.userid}
                    name={u.nickname}
                    avatar={u.avatar}
                    size="xs"
                  />
                ))}
                <button
                  type="button"
                  onClick={() => void handleSelectCc()}
                  className="inline-flex h-6 items-center gap-1 rounded-full bg-block px-2 text-[11px] font-medium text-text-2 qt-hover-fill"
                >
                  <Users className="h-3 w-3" />
                  {t('selectUserBtn')}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('bankInfo')}
              </label>
              <textarea
                rows={3}
                value={bankInfo}
                onChange={(e) => setBankInfo(e.target.value)}
                className="qt-textarea"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('termsLabel')}
              </label>
              <textarea
                rows={3}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                className="qt-textarea"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-text-2">
                {t('notesLabel')}
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="展示在客户公开确认页和打印件的补充说明"
                className="qt-textarea min-h-[64px]"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-warning-text">
                {t('internalNotesLabel')}
              </label>
              <textarea
                rows={2}
                value={internalNotes}
                onChange={(e) => setInternalNotes(e.target.value)}
                placeholder="仅内部团队可见（底价、谈判策略等），对外接口严格剥离"
                className="qt-textarea min-h-[64px]"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-separator px-4 pt-3 md:px-5"
          style={{
            paddingBottom: 'calc(20px + var(--safe-area-bottom, 0px))',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-fill-button px-4 text-xs font-medium text-foreground qt-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-fill-button px-4 text-xs font-semibold text-foreground qt-hover-fill disabled:opacity-50"
          >
            {activeEditing ? t('saveChanges') : t('saveDraft')}
          </button>
          {!activeEditing && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit(true)}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] bg-brand px-4 text-xs font-semibold text-white qt-hover-primary disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{t('saveAndSend')}</span>
            </button>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  )
}
