import { useEffect, useState } from 'react'
import { ArrowLeft, BookOpen, GitBranch, Plus, Search, Trash2, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { UserPicker } from '@/components/UserPicker'
import { createRequestApi, updateRequestApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { addDaysIsoClient, formatMoney, todayIsoDate } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'
import type {
  ApprovalTier,
  CatalogItem,
  MeResponse,
  PrItem,
  PrUrgency,
  PurchaseRequest,
} from '@/lib/types'

interface LineDraft {
  key: string
  itemName: string
  spec: string
  unit: string
  quantity: string
  estimatedUnitPrice: string
  remark: string
}

function emptyLine(): LineDraft {
  return {
    key: `line_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    itemName: '',
    spec: '',
    unit: '台',
    quantity: '1',
    estimatedUnitPrice: '',
    remark: '',
  }
}

export function RequestFormDrawer({
  open,
  editing,
  editingItems,
  me,
  departments,
  catalogItems = [],
  approvalTiers = [],
  onClose,
  onSaved,
}: {
  open: boolean
  editing: PurchaseRequest | null
  editingItems?: Array<PrItem>
  me: MeResponse | null
  departments: Array<string>
  catalogItems?: Array<CatalogItem>
  approvalTiers?: Array<ApprovalTier>
  onClose: () => void
  onSaved: (pr: PurchaseRequest) => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)
  const displayEditing = useFrozenSnapshot(editing, open)

  const [title, setTitle] = useState('')
  const [department, setDepartment] = useState('')
  const [requesterId, setRequesterId] = useState(0)
  const [requesterName, setRequesterName] = useState('')
  const [approverId, setApproverId] = useState(0)
  const [approverName, setApproverName] = useState('')
  const [neededDate, setNeededDate] = useState('')
  const [urgency, setUrgency] = useState<PrUrgency>('normal')
  const [reason, setReason] = useState('')
  const [lines, setLines] = useState<Array<LineDraft>>([emptyLine()])
  const [saving, setSaving] = useState(false)
  const [catalogPickerOpen, setCatalogPickerOpen] = useState(false)
  const [catalogSearch, setCatalogSearch] = useState('')

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    setCatalogPickerOpen(false)
    setCatalogSearch('')
    if (editing) {
      setTitle(editing.title)
      setDepartment(editing.department)
      setRequesterId(editing.requesterId)
      setRequesterName(editing.requesterName)
      setApproverId(editing.approverId)
      setApproverName(editing.approverName)
      setNeededDate(editing.neededDate || addDaysIsoClient(todayIsoDate(), 14))
      setUrgency(editing.urgency)
      setReason(editing.reason)
      if (editingItems && editingItems.length > 0) {
        setLines(
          editingItems.map((it) => ({
            key: it.id,
            itemName: it.itemName,
            spec: it.spec,
            unit: it.unit,
            quantity: String(it.quantity),
            estimatedUnitPrice: String(it.estimatedUnitPrice),
            remark: it.remark,
          })),
        )
      } else {
        setLines([emptyLine()])
      }
    } else {
      setTitle('')
      setDepartment(departments[0] || (locale === 'zh' ? '研发中心' : 'R&D'))
      setRequesterId(me?.userid ?? 0)
      setRequesterName(me?.nickname ?? '')
      setApproverId(0)
      setApproverName('')
      setNeededDate(addDaysIsoClient(todayIsoDate(), 14))
      setUrgency('normal')
      setReason('')
      setLines([emptyLine()])
    }
  }, [open, editing, editingItems, me, departments, locale])

  if (!rendered) return null

  const estimatedTotal = lines.reduce((sum, l) => {
    const q = Number(l.quantity) || 0
    const p = Number(l.estimatedUnitPrice) || 0
    return sum + q * p
  }, 0)

  const activeCatalog = catalogItems.filter((c) => {
    if (c.status !== 'active') return false
    const q = catalogSearch.trim().toLowerCase()
    if (!q) return true
    return `${c.sku} ${c.itemName} ${c.spec} ${c.preferredSupplierName}`
      .toLowerCase()
      .includes(q)
  })

  const matchedTier = (() => {
    const enabled = approvalTiers.filter((tr) => tr.enabled && tr.steps.length > 0)
    if (enabled.length === 0) return null
    for (const tr of enabled) {
      const upperOk = tr.maxAmount === null || tr.maxAmount < 0 || estimatedTotal <= tr.maxAmount
      if (estimatedTotal >= tr.minAmount && upperOk) return tr
    }
    return enabled[enabled.length - 1]
  })()

  function pickCatalogItem(cat: CatalogItem) {
    const remarkText = cat.preferredSupplierName
      ? `${locale === 'zh' ? '协议参考价 · 首选供应商：' : 'Catalog price · Preferred: '}${cat.preferredSupplierName}`
      : cat.sku
    const newLine: LineDraft = {
      key: `cat_${cat.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      itemName: cat.itemName,
      spec: cat.spec,
      unit: cat.unit,
      quantity: '1',
      estimatedUnitPrice: String(cat.agreementPrice),
      remark: remarkText,
    }
    setLines((prev) => {
      if (
        prev.length === 1 &&
        !prev[0].itemName.trim() &&
        !prev[0].estimatedUnitPrice.trim()
      ) {
        return [newLine]
      }
      return [...prev, newLine]
    })
    void showToast(
      'success',
      locale === 'zh'
        ? `已带出「${cat.itemName}」协议参考价 ${formatMoney(cat.agreementPrice)}`
        : `Added "${cat.itemName}" at ${formatMoney(cat.agreementPrice)}`,
    )
  }

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    )
  }

  async function handleSubmit(submitNow: boolean) {
    if (!title.trim()) {
      await showToast(
        'warning',
        locale === 'zh' ? '请填写请购标题' : 'Please enter request title',
      )
      return
    }
    const validItems = lines
      .filter((l) => l.itemName.trim() !== '')
      .map((l) => ({
        itemName: l.itemName.trim(),
        spec: l.spec.trim(),
        unit: l.unit.trim() || '件',
        quantity: Number(l.quantity) || 0,
        estimatedUnitPrice: Number(l.estimatedUnitPrice) || 0,
        remark: l.remark.trim(),
      }))
    if (validItems.length === 0) {
      await showToast(
        'warning',
        locale === 'zh'
          ? '请至少填写一条采购物料明细'
          : 'Add at least one purchase item',
      )
      return
    }
    if (validItems.some((it) => it.quantity <= 0)) {
      await showToast(
        'warning',
        locale === 'zh' ? '物料数量必须大于 0' : 'Quantity must be greater than 0',
      )
      return
    }

    setSaving(true)
    try {
      const payload = {
        title: title.trim(),
        department: department.trim() || '综合部',
        requesterId,
        requesterName: requesterName.trim(),
        approverId,
        approverName: approverName.trim(),
        neededDate,
        urgency,
        reason: reason.trim(),
        submitNow,
        items: validItems,
      }
      const res = editing
        ? await updateRequestApi(editing.id, payload)
        : await createRequestApi(payload)
      await showToast(
        'success',
        submitNow ? t('toast.submitted') : t('toast.saved'),
      )
      onSaved(res.request)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-drawer-root="request-form"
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
        className="proc-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[640px]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        {/* Header: close button strictly on the left */}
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
                  ? `编辑请购单 · ${displayEditing.prNo}`
                  : `Edit Request · ${displayEditing.prNo}`
                : locale === 'zh'
                  ? '新建采购请购单'
                  : 'New Purchase Request'}
            </h2>
          </div>
        </div>

        {/* Single-surface body (no nested cards) */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '请购标题 *' : 'Request Title *'}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  locale === 'zh'
                    ? '例如：研发中心 Q4 笔记本与显示器采购'
                    : 'e.g., Q4 Engineering Laptops & Monitors'
                }
                className="proc-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '请购部门' : 'Department'}
                </label>
                <input
                  type="text"
                  list="proc-dept-list"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder={locale === 'zh' ? '选择或输入部门' : 'Department'}
                  className="proc-input"
                />
                <datalist id="proc-dept-list">
                  {departments.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '紧急程度' : 'Urgency'}
                </label>
                <AppSelect
                  value={urgency}
                  onValueChange={(v) => setUrgency(v as PrUrgency)}
                  options={[
                    { value: 'normal', label: t('pr.urgency.normal') },
                    { value: 'urgent', label: t('pr.urgency.urgent') },
                    { value: 'critical', label: t('pr.urgency.critical') },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '请购人' : 'Requester'}
                </label>
                <UserPicker
                  userid={requesterId}
                  name={requesterName}
                  placeholder={locale === 'zh' ? '选择请购人' : 'Select requester'}
                  onChange={({ userid, name }) => {
                    setRequesterId(userid)
                    setRequesterName(name)
                  }}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '审批人' : 'Approver'}
                </label>
                <UserPicker
                  userid={approverId}
                  name={approverName}
                  placeholder={locale === 'zh' ? '选择审批人' : 'Select approver'}
                  onChange={({ userid, name }) => {
                    setApproverId(userid)
                    setApproverName(name)
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '期望交期' : 'Needed By'}
                </label>
                <input
                  type="date"
                  value={neededDate}
                  onChange={(e) => setNeededDate(e.target.value)}
                  className="proc-input"
                />
              </div>
              <div className="min-w-0 flex flex-col justify-end">
                <div className="flex h-10 md:h-8 items-center justify-between rounded-[10px] md:rounded-lg bg-[var(--block-2)] px-3 text-xs">
                  <span className="text-[var(--text-3)]">
                    {locale === 'zh' ? '预估合计' : 'Est. Total'}
                  </span>
                  <span className="font-semibold text-[var(--text)] tabular-nums">
                    {formatMoney(estimatedTotal)}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '请购说明' : 'Justification / Notes'}
              </label>
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  locale === 'zh'
                    ? '说明采购背景、使用场景或交付要求'
                    : 'Purpose, delivery notes, or budget context'
                }
                className="proc-textarea"
              />
            </div>

            {/* Purchase Line Items */}
            <div className="pt-1">
              <div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '采购物料明细 *' : 'Line Items *'}
                  </h3>
                  {matchedTier && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--info-text)]">
                      <GitBranch className="h-3 w-3 shrink-0" />
                      <span>
                        {matchedTier.name} ({matchedTier.steps.length}
                        {locale === 'zh' ? '级审批' : '-step'})
                      </span>
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCatalogPickerOpen((v) => !v)}
                    className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                      catalogPickerOpen
                        ? 'bg-[var(--brand)] text-white'
                        : 'bg-[var(--info-soft)] text-[var(--info-text)] hover:opacity-85'
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>
                      {locale === 'zh' ? '从物料目录点选' : 'Pick from Catalog'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLines((prev) => [...prev, emptyLine()])}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{locale === 'zh' ? '添加物料' : 'Add Item'}</span>
                  </button>
                </div>
              </div>

              {/* Searchable Catalog Quick Picker */}
              {catalogPickerOpen && (
                <div className="mb-3 space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
                      <input
                        type="text"
                        value={catalogSearch}
                        onChange={(e) => setCatalogSearch(e.target.value)}
                        placeholder={
                          locale === 'zh'
                            ? '筛选目录物料 SKU / 品名 / 首选供应商...'
                            : 'Filter catalog by SKU, item, supplier...'
                        }
                        className="proc-input with-icon bg-[var(--block)]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setCatalogPickerOpen(false)}
                      className="inline-flex h-8 shrink-0 items-center rounded-lg px-2 text-xs text-[var(--text-3)] hover:text-[var(--text)]"
                    >
                      {locale === 'zh' ? '收起' : 'Close'}
                    </button>
                  </div>
                  <div className="max-h-52 space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
                    {activeCatalog.length === 0 ? (
                      <div className="py-4 text-center text-xs text-[var(--text-3)]">
                        {locale === 'zh'
                          ? '未找到启用的目录物料'
                          : 'No active catalog items found'}
                      </div>
                    ) : (
                      activeCatalog.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => pickCatalogItem(cat)}
                          className="flex w-full items-center justify-between gap-3 rounded-lg bg-[var(--block)] px-3 py-2 text-left transition-colors proc-hover-block"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-2)] tabular-nums">
                                {cat.sku}
                              </span>
                              <span className="truncate text-xs font-semibold text-[var(--text)]">
                                {cat.itemName}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-[var(--text-3)]">
                              {cat.spec || '—'} · {cat.unit}
                              {cat.preferredSupplierName
                                ? ` · ${cat.preferredSupplierName}`
                                : ''}
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <div className="text-xs font-semibold text-[var(--primary-text)]">
                              {formatMoney(cat.agreementPrice)}
                            </div>
                            <div className="text-[10px] text-[var(--text-3)]">
                              {locale === 'zh' ? '点击带出' : 'Add'}
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-3">
                {lines.map((line, idx) => (
                  <div
                    key={line.key}
                    className="rounded-xl bg-[var(--block-2)] p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--text-3)] tabular-nums">
                        #{idx + 1}
                      </span>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setLines((prev) =>
                              prev.filter((x) => x.key !== line.key),
                            )
                          }
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={line.itemName}
                        onChange={(e) =>
                          updateLine(line.key, { itemName: e.target.value })
                        }
                        placeholder={
                          locale === 'zh' ? '物料名称 *' : 'Item Name *'
                        }
                        className="proc-input"
                      />
                      <input
                        type="text"
                        value={line.spec}
                        onChange={(e) =>
                          updateLine(line.key, { spec: e.target.value })
                        }
                        placeholder={
                          locale === 'zh' ? '规格型号' : 'Specification'
                        }
                        className="proc-input"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={line.unit}
                        onChange={(e) =>
                          updateLine(line.key, { unit: e.target.value })
                        }
                        placeholder={locale === 'zh' ? '单位' : 'Unit'}
                        className="proc-input"
                      />
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        value={line.quantity}
                        onChange={(e) =>
                          updateLine(line.key, { quantity: e.target.value })
                        }
                        placeholder={locale === 'zh' ? '数量' : 'Qty'}
                        className="proc-input tabular-nums"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={line.estimatedUnitPrice}
                        onChange={(e) =>
                          updateLine(line.key, {
                            estimatedUnitPrice: e.target.value,
                          })
                        }
                        placeholder={
                          locale === 'zh' ? '预估单价 (¥)' : 'Est. Price'
                        }
                        className="proc-input tabular-nums"
                      />
                    </div>
                    {line.remark && (
                      <div className="text-[11px] text-[var(--primary-text)]">
                        {line.remark}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Sticky footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
          >
            {t('action.saveDraft')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit(true)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors proc-hover-primary disabled:opacity-50"
          >
            {t('action.saveAndSubmit')}
          </button>
        </div>
      </div>
    </div>
  )
}
