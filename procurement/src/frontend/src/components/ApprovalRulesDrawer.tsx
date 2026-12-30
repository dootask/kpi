import { useEffect, useState } from 'react'
import { ArrowLeft, GitBranch, Plus, Trash2, X } from 'lucide-react'
import { UserPicker } from '@/components/UserPicker'
import { fetchApprovalTiersApi, saveApprovalTiersApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { ApprovalTier } from '@/lib/types'

interface StepDraft {
  key: string
  roleCode: string
  roleName: string
  approverId: number
  approverName: string
}

interface TierDraft {
  id: string
  name: string
  minAmount: string
  maxAmount: string
  enabled: boolean
  steps: Array<StepDraft>
}

function tierToDraft(t: ApprovalTier): TierDraft {
  return {
    id: t.id,
    name: t.name,
    minAmount: String(t.minAmount),
    maxAmount: t.maxAmount === null || t.maxAmount < 0 ? '' : String(t.maxAmount),
    enabled: t.enabled,
    steps: t.steps.map((s, idx) => ({
      key: `${t.id}_s_${idx}_${s.stepNo}`,
      roleCode: s.roleCode,
      roleName: s.roleName,
      approverId: s.approverId,
      approverName: s.approverName,
    })),
  }
}

export function ApprovalRulesDrawer({
  open,
  onClose,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  onSaved: (tiers: Array<ApprovalTier>) => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)
  const [tiers, setTiers] = useState<Array<TierDraft>>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    let alive = true
    setLoading(true)
    fetchApprovalTiersApi()
      .then((res) => {
        if (!alive) return
        setTiers(res.tiers.map(tierToDraft))
      })
      .catch((err) => {
        if (alive) void showToast('error', (err as Error).message)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [open])

  if (!rendered) return null

  function updateTier(idx: number, patch: Partial<TierDraft>) {
    setTiers((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)))
  }

  function updateStep(tierIdx: number, stepKey: string, patch: Partial<StepDraft>) {
    setTiers((prev) =>
      prev.map((it, i) =>
        i !== tierIdx
          ? it
          : {
              ...it,
              steps: it.steps.map((s) =>
                s.key === stepKey ? { ...s, ...patch } : s,
              ),
            },
      ),
    )
  }

  function addStep(tierIdx: number) {
    setTiers((prev) =>
      prev.map((it, i) =>
        i !== tierIdx
          ? it
          : {
              ...it,
              steps: [
                ...it.steps,
                {
                  key: `step_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                  roleCode: `role_${it.steps.length + 1}`,
                  roleName:
                    locale === 'zh'
                      ? `第 ${it.steps.length + 1} 级审批`
                      : `Level ${it.steps.length + 1} Approver`,
                  approverId: 0,
                  approverName: '',
                },
              ],
            },
      ),
    )
  }

  function removeStep(tierIdx: number, stepKey: string) {
    setTiers((prev) =>
      prev.map((it, i) =>
        i !== tierIdx
          ? it
          : {
              ...it,
              steps: it.steps.filter((s) => s.key !== stepKey),
            },
      ),
    )
  }

  function addTier() {
    const lastMax =
      tiers.length > 0 ? Number(tiers[tiers.length - 1].maxAmount) || 50000 : 0
    setTiers((prev) => [
      ...prev,
      {
        id: `tier_${Date.now()}`,
        name:
          locale === 'zh'
            ? `新增审批阶梯 ${prev.length + 1}`
            : `Approval Tier ${prev.length + 1}`,
        minAmount: String(lastMax),
        maxAmount: '',
        enabled: true,
        steps: [
          {
            key: `step_${Date.now()}`,
            roleCode: 'dept_manager',
            roleName: locale === 'zh' ? '部门经理审批' : 'Dept Manager',
            approverId: 0,
            approverName: '',
          },
        ],
      },
    ])
  }

  async function handleSave() {
    if (tiers.length === 0) {
      await showToast(
        'warning',
        locale === 'zh' ? '至少保留一档审批阶梯' : 'Keep at least one approval tier',
      )
      return
    }
    setSaving(true)
    try {
      const payload = tiers.map((tr) => ({
        id: tr.id,
        name: tr.name.trim() || '审批阶梯',
        minAmount: Number(tr.minAmount) || 0,
        maxAmount: tr.maxAmount.trim() === '' ? null : Number(tr.maxAmount),
        enabled: tr.enabled,
        steps: tr.steps.map((s, idx) => ({
          stepNo: idx + 1,
          roleCode: s.roleCode || `step_${idx + 1}`,
          roleName: s.roleName.trim() || `审批节点 ${idx + 1}`,
          approverId: s.approverId,
          approverName: s.approverName.trim(),
        })),
      }))
      const res = await saveApprovalTiersApi(payload)
      await showToast('success', t('toast.approvalRulesSaved'))
      onSaved(res.tiers)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-drawer-root="approval-rules"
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
        className="proc-drawer-panel relative z-10 flex h-full w-full flex-col bg-[var(--block)] md:w-[680px]"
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
              {locale === 'zh'
                ? '金额阶梯多级审批规则配置'
                : 'Amount-Tiered Approval Rules'}
            </h2>
            <p className="truncate text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '请购单提交时按预估总额自动匹配阶梯并生成逐级审批流'
                : 'Purchase requests automatically match a tier and generate multi-level steps upon submission'}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {loading ? (
            <div className="py-12 text-center text-xs text-[var(--text-3)]">
              {locale === 'zh' ? '加载审批规则...' : 'Loading rules...'}
            </div>
          ) : (
            <div className="space-y-4">
              {tiers.map((tier, tIdx) => (
                <div
                  key={tier.id}
                  className="space-y-3 rounded-xl bg-[var(--block-2)] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                      <GitBranch className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                      <span>
                        {locale === 'zh' ? `第 ${tIdx + 1} 档` : `Tier ${tIdx + 1}`}
                      </span>
                    </div>
                    {tiers.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setTiers((prev) => prev.filter((_, i) => i !== tIdx))
                        }
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div className="min-w-0 sm:col-span-1">
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '阶梯名称' : 'Tier Name'}
                      </label>
                      <input
                        type="text"
                        value={tier.name}
                        onChange={(e) => updateTier(tIdx, { name: e.target.value })}
                        className="proc-input"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {locale === 'zh' ? '起始金额 (¥)' : 'Min Amount (¥)'}
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={tier.minAmount}
                        onChange={(e) =>
                          updateTier(tIdx, { minAmount: e.target.value })
                        }
                        className="proc-input tabular-nums"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {locale === 'zh'
                          ? '上限金额 (¥，留空不封顶)'
                          : 'Max Amount (empty = ∞)'}
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={tier.maxAmount}
                        onChange={(e) =>
                          updateTier(tIdx, { maxAmount: e.target.value })
                        }
                        placeholder={locale === 'zh' ? '不封顶' : 'No limit'}
                        className="proc-input tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Step Nodes */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-[var(--text-3)]">
                        {locale === 'zh' ? '审批节点流转顺序' : 'Approval Steps'}
                      </span>
                      <button
                        type="button"
                        onClick={() => addStep(tIdx)}
                        className="inline-flex h-6 items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2 text-[11px] font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
                      >
                        <Plus className="h-3 w-3" />
                        <span>{locale === 'zh' ? '添加节点' : 'Add Step'}</span>
                      </button>
                    </div>
                    <div className="space-y-2">
                      {tier.steps.map((st, sIdx) => (
                        <div
                          key={st.key}
                          className="grid grid-cols-1 items-center gap-2 rounded-lg bg-[var(--block)] p-2.5 sm:grid-cols-[24px_1fr_1fr_28px]"
                        >
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-bold text-[var(--primary-text)] tabular-nums">
                            {sIdx + 1}
                          </span>
                          <input
                            type="text"
                            value={st.roleName}
                            onChange={(e) =>
                              updateStep(tIdx, st.key, { roleName: e.target.value })
                            }
                            placeholder={
                              locale === 'zh' ? '审批角色名' : 'Role Name'
                            }
                            className="proc-input"
                          />
                          <UserPicker
                            userid={st.approverId}
                            name={st.approverName}
                            placeholder={
                              locale === 'zh'
                                ? '指定审批人（可选）'
                                : 'Approver (optional)'
                            }
                            onChange={({ userid, name }) =>
                              updateStep(tIdx, st.key, {
                                approverId: userid,
                                approverName: name,
                              })
                            }
                          />
                          <div className="flex justify-end">
                            {tier.steps.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeStep(tIdx, st.key)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={addTier}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--fill)] py-2.5 text-xs font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '新增金额审批阶梯' : 'Add Approval Tier'}</span>
              </button>
            </div>
          )}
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
            disabled={saving || loading}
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
