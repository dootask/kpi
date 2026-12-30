import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Building2,
  FolderKanban,
  Layers,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { BudgetProgressBar } from '@/components/ExpenseBadges'
import {
  createBudgetApi,
  deleteBudgetApi,
  fetchBudgets,
  fetchDooTaskProjects,
  updateBudgetApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { formatMoney } from '@/lib/domain'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  BudgetPeriodType,
  BudgetPool,
  BudgetScopeType,
  DooTaskProjectLite,
} from '@/lib/types'

interface BudgetsViewProps {
  isAdmin: boolean
  highlightBudgetId?: string | null
  onHighlightClear?: () => void
  onBudgetsChanged: () => void
}

export function BudgetsView({
  isAdmin,
  highlightBudgetId,
  onHighlightClear,
  onBudgetsChanged,
}: BudgetsViewProps) {
  const { t } = useLocale()
  const [budgets, setBudgets] = useState<Array<BudgetPool>>([])
  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])
  const [loaded, setLoaded] = useState(false)

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<BudgetPool | null>(null)
  const [name, setName] = useState('')
  const [scopeType, setScopeType] = useState<BudgetScopeType>('project')
  const [projectId, setProjectId] = useState('')
  const [departmentName, setDepartmentName] = useState('')
  const [periodType, setPeriodType] = useState<BudgetPeriodType>('quarterly')
  const [periodLabel, setPeriodLabel] = useState('2026-Q4')
  const [totalAmount, setTotalAmount] = useState('')
  const [warnPercent, setWarnPercent] = useState('80')
  const [activeFlag, setActiveFlag] = useState(true)
  const [saving, setSaving] = useState(false)

  const { rendered, state } = useAnimatedPresence(modalOpen, 180)
  useBackLayer(modalOpen, () => setModalOpen(false))

  const frozenEditingRef = useRef<BudgetPool | null>(editing)
  if (modalOpen) frozenEditingRef.current = editing
  const activeEditing = modalOpen ? editing : frozenEditingRef.current

  const loadData = useCallback(async () => {
    try {
      const [bRes, pRes] = await Promise.all([
        fetchBudgets(false),
        fetchDooTaskProjects().catch(() => ({ items: [] })),
      ])
      setBudgets(bRes.items ?? [])
      setProjects(pRes.items ?? [])
      setLoaded(true)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    if (!loaded || !highlightBudgetId) return
    const el = document.querySelector(
      `[data-budget-id="${CSS.escape(highlightBudgetId)}"]`,
    )
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    const timer = window.setTimeout(() => {
      onHighlightClear?.()
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [loaded, highlightBudgetId, onHighlightClear])

  function openCreate() {
    setEditing(null)
    setName('')
    setScopeType('project')
    setProjectId('')
    setDepartmentName('')
    setPeriodType('quarterly')
    setPeriodLabel('2026-Q4')
    setTotalAmount('')
    setWarnPercent('80')
    setActiveFlag(true)
    setModalOpen(true)
  }

  function openEdit(b: BudgetPool) {
    setEditing(b)
    setName(b.name)
    setScopeType(b.scopeType)
    setProjectId(b.projectId ? String(b.projectId) : '')
    setDepartmentName(b.departmentName)
    setPeriodType(b.periodType)
    setPeriodLabel(b.periodLabel)
    setTotalAmount(String(b.totalAmount))
    setWarnPercent(String(b.warnPercent))
    setActiveFlag(b.active)
    setModalOpen(true)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const amt = Number(totalAmount)
    if (!name.trim()) {
      await showToast('warning', '请填写预算池名称')
      return
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      await showToast('warning', '预算总额必须大于 0')
      return
    }
    const selProj = projects.find((p) => String(p.id) === projectId)
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        scopeType,
        projectId:
          scopeType === 'project' && projectId ? Number(projectId) : null,
        projectName:
          scopeType === 'project'
            ? selProj?.name || editing?.projectName || ''
            : '',
        departmentName: departmentName.trim(),
        periodType,
        periodLabel: periodLabel.trim() || '2026-Q4',
        totalAmount: amt,
        warnPercent: Math.max(10, Math.min(100, Number(warnPercent) || 80)),
      }
      if (editing) {
        await updateBudgetApi(editing.id, { ...payload, active: activeFlag })
        await showToast('success', '预算池已更新')
      } else {
        await createBudgetApi(payload)
        await showToast('success', '预算池已创建')
      }
      setModalOpen(false)
      await loadData()
      onBudgetsChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(b: BudgetPool) {
    const ok = await confirmAction({
      title: '删除预算池',
      content: `确定要删除预算池「${b.name}」吗？若已关联报销单将禁止删除。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await deleteBudgetApi(b.id)
      await showToast('success', '预算池已删除')
      await loadData()
      onBudgetsChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const totalPool = budgets.reduce((s, b) => s + b.totalAmount, 0)
  const totalFrozen = budgets.reduce((s, b) => s + b.frozenAmount, 0)
  const totalSpent = budgets.reduce((s, b) => s + b.spentAmount, 0)
  const totalAvail = budgets.reduce((s, b) => s + b.availableAmount, 0)

  return (
    <div className="space-y-4">
      {/* Header & Summary */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
        <div className="rounded-2xl bg-[var(--block)] p-3.5">
          <div className="text-xs text-[var(--text-2)]">{t('budgetTotal')}</div>
          <div className="mt-1.5 text-lg font-bold tabular-nums text-[var(--text)]">
            {formatMoney(totalPool, 'CNY', true)}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
            共 {budgets.length} 个预算池
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-3.5">
          <div className="text-xs text-[var(--text-2)]">{t('budgetFrozen')}</div>
          <div className="mt-1.5 text-lg font-bold tabular-nums text-[var(--warning-text)]">
            {formatMoney(totalFrozen, 'CNY', true)}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
            审批中及待打款占用
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-3.5">
          <div className="text-xs text-[var(--text-2)]">{t('budgetSpent')}</div>
          <div className="mt-1.5 text-lg font-bold tabular-nums text-[var(--primary-text)]">
            {formatMoney(totalSpent, 'CNY', true)}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
            已财务打款核销
          </div>
        </div>
        <div className="rounded-2xl bg-[var(--block)] p-3.5">
          <div className="text-xs text-[var(--text-2)]">{t('budgetAvailable')}</div>
          <div
            className={`mt-1.5 text-lg font-bold tabular-nums ${
              totalAvail < 0 ? 'text-[var(--danger-text)]' : 'text-[var(--text)]'
            }`}
          >
            {formatMoney(totalAvail, 'CNY', true)}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
            剩余可用额度
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-[var(--text)]">
          {t('budgetsTitle')}
        </h2>
        {isAdmin && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-10 md:h-8 items-center gap-1 rounded-full bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition ex-hover-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('newBudget')}</span>
          </button>
        )}
      </div>

      {/* Cards */}
      {!loaded ? (
        <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--text-3)]">
          加载预算池数据中...
        </div>
      ) : budgets.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] p-10 text-center text-xs text-[var(--text-3)]">
          暂无预算池配置
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {budgets.map((b) => {
            const ScopeIcon =
              b.scopeType === 'project'
                ? FolderKanban
                : b.scopeType === 'department'
                  ? Building2
                  : Layers
            const isHighlighted = highlightBudgetId === b.id
            return (
              <div
                key={b.id}
                data-budget-id={b.id}
                onClick={isHighlighted ? () => onHighlightClear?.() : undefined}
                className={`rounded-2xl bg-[var(--block)] p-4 transition ex-card-hover ${
                  !b.active ? 'opacity-65' : ''
                } ${
                  isHighlighted
                    ? 'ex-card-selected ring-2 ring-inset ring-[var(--brand)]'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-text)]">
                        <ScopeIcon className="h-3.5 w-3.5" />
                      </span>
                      <span className="truncate text-sm font-semibold text-[var(--text)]">
                        {b.name}
                      </span>
                      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                        {b.periodLabel}
                      </span>
                      {b.isExceeded && (
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger-text)]">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          {t('budgetExceededBadge')}
                        </span>
                      )}
                      {b.isWarning && !b.isExceeded && (
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warning-text)]">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          {t('budgetWarnBadge')} ≥{b.warnPercent}%
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-3)]">
                      {b.projectName ? `关联项目：${b.projectName}` : ''}
                      {b.projectName && b.departmentName ? ' · ' : ''}
                      {b.departmentName ? `归属部门：${b.departmentName}` : ''}
                    </div>
                  </div>
                  {isAdmin && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(b)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition ex-hover-fill"
                        title="编辑"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(b)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        title="删除"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Progress */}
                <div className="mt-3.5">
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="text-[var(--text-2)]">
                      {t('budgetUsage')}{' '}
                      <strong className="tabular-nums text-[var(--text)]">
                        {b.usagePercent}%
                      </strong>{' '}
                      <span className="text-[var(--text-3)]">
                        (红线 {b.warnPercent}%)
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--text)]">
                      {formatMoney(b.totalAmount)}
                    </span>
                  </div>
                  <BudgetProgressBar
                    percent={b.usagePercent}
                    warnPercent={b.warnPercent}
                    exceeded={b.isExceeded}
                  />
                </div>

                {/* Breakdown */}
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[var(--block-2)] p-2.5 text-xs">
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('budgetFrozen')}
                    </div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--warning-text)]">
                      {formatMoney(b.frozenAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('budgetSpent')}
                    </div>
                    <div className="mt-0.5 font-semibold tabular-nums text-[var(--primary-text)]">
                      {formatMoney(b.spentAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {t('budgetAvailable')}
                    </div>
                    <div
                      className={`mt-0.5 font-semibold tabular-nums ${
                        b.availableAmount < 0
                          ? 'text-[var(--danger-text)]'
                          : 'text-[var(--text)]'
                      }`}
                    >
                      {formatMoney(b.availableAmount)}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Create/Edit Modal */}
      {rendered && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
          <div
            data-state={state}
            onClick={() => setModalOpen(false)}
            className="ex-backdrop fixed inset-0 bg-[var(--mask)]"
          />
          <form
            onSubmit={handleSubmit}
            role="dialog"
            aria-modal="true"
            data-state={state}
            className="ex-modal-panel relative z-10 max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-[var(--block)] p-5"
            style={{ boxShadow: 'var(--overlay-shadow)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text)]">
                {activeEditing ? '编辑预算池' : t('newBudget')}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] ex-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  预算池名称 *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="如：华东大区研发交付项目 Q4 预算"
                  className="ex-input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    预算维度
                  </label>
                  <AppSelect
                    value={scopeType}
                    onValueChange={(v) => setScopeType(v as BudgetScopeType)}
                    options={[
                      { value: 'project', label: '工作区项目' },
                      { value: 'department', label: '部门预算' },
                      { value: 'custom', label: '自由专项池' },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    预算周期
                  </label>
                  <AppSelect
                    value={periodType}
                    onValueChange={(v) => setPeriodType(v as BudgetPeriodType)}
                    options={[
                      { value: 'monthly', label: '月度' },
                      { value: 'quarterly', label: '季度' },
                      { value: 'yearly', label: '年度' },
                    ]}
                  />
                </div>
              </div>

              {scopeType === 'project' && (
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    关联工作区项目
                  </label>
                  <AppSelect
                    value={projectId}
                    onValueChange={(v) => {
                      setProjectId(v)
                      const p = projects.find((x) => String(x.id) === v)
                      if (p && !name.trim()) setName(`${p.name} 预算池`)
                    }}
                    placeholder="选择关联项目"
                    options={[
                      { value: '', label: '暂不绑定具体项目' },
                      ...projects.map((p) => ({
                        value: String(p.id),
                        label: p.name,
                      })),
                    ]}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    归属部门/团队
                  </label>
                  <input
                    type="text"
                    value={departmentName}
                    onChange={(e) => setDepartmentName(e.target.value)}
                    placeholder="如：研发中心"
                    className="ex-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    周期标识
                  </label>
                  <input
                    type="text"
                    value={periodLabel}
                    onChange={(e) => setPeriodLabel(e.target.value)}
                    placeholder="如：2026-Q4 / 2026-12"
                    className="ex-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    预算总额 (CNY) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    placeholder="50000"
                    className="ex-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">
                    预警红线 (%)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={warnPercent}
                    onChange={(e) => setWarnPercent(e.target.value)}
                    className="ex-input tabular-nums"
                  />
                </div>
              </div>

              {activeEditing && (
                <div className="flex items-center justify-between rounded-xl bg-[var(--fill)] px-3 py-2">
                  <span className="text-xs text-[var(--text-2)]">
                    启用该预算池（停用后新报销单不可选用）
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={activeFlag}
                    onClick={() => setActiveFlag(!activeFlag)}
                    className="ex-switch"
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] ex-hover-fill"
              >
                {t('actionCancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white ex-hover-primary disabled:opacity-50"
              >
                {saving ? '保存中...' : t('actionSave')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
