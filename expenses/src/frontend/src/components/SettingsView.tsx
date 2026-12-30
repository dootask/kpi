import { useEffect, useState } from 'react'
import { ShieldAlert, Save } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { fetchPolicies, upsertPolicyApi } from '@/lib/api'
import { ALL_CATEGORIES } from '@/lib/domain'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  ExpenseCategory,
  ExpensePolicy,
  PolicyLimitType,
} from '@/lib/types'

interface SettingsViewProps {
  isAdmin: boolean
  onPoliciesChanged: () => void
}

interface PolicyDraft {
  category: ExpenseCategory
  limitType: PolicyLimitType
  maxAmount: string
  enabled: boolean
  note: string
}

export function SettingsView({
  isAdmin,
  onPoliciesChanged,
}: SettingsViewProps) {
  const { t } = useLocale()
  const [drafts, setDrafts] = useState<Array<PolicyDraft>>([])
  const [savingCat, setSavingCat] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const res = await fetchPolicies()
        if (!active) return
        const byCat = new Map<ExpenseCategory, ExpensePolicy>()
        for (const p of res.items ?? []) byCat.set(p.category, p)
        setDrafts(
          ALL_CATEGORIES.map((cat) => {
            const existing = byCat.get(cat)
            return {
              category: cat,
              limitType: existing?.limitType ?? 'per_item',
              maxAmount: existing ? String(existing.maxAmount) : '1000',
              enabled: existing ? existing.enabled : false,
              note: existing?.note ?? '',
            }
          }),
        )
        setLoaded(true)
      } catch (err) {
        await showToast('error', (err as Error).message)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [])

  function updateDraft(
    cat: ExpenseCategory,
    patch: Partial<PolicyDraft>,
  ) {
    setDrafts((prev) =>
      prev.map((d) => (d.category === cat ? { ...d, ...patch } : d)),
    )
  }

  async function saveRow(row: PolicyDraft) {
    const amt = Number(row.maxAmount)
    if (!Number.isFinite(amt) || amt <= 0) {
      await showToast('warning', '限额金额必须大于 0')
      return
    }
    setSavingCat(row.category)
    try {
      await upsertPolicyApi({
        category: row.category,
        limitType: row.limitType,
        maxAmount: amt,
        enabled: row.enabled,
        note: row.note,
      })
      onPoliciesChanged()
      await showToast('success', `${t(`cat_${row.category}`)} 费用标准已保存`)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingCat(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl bg-[var(--block)] p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--warning-soft)] text-[var(--warning-text)]">
            <ShieldAlert className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('settingsTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-2)]">
              {t('settingsHint')}
            </p>
            {!isAdmin && (
              <p className="mt-1 text-xs text-[var(--warning-text)]">
                {t('adminOnlyHint')}
              </p>
            )}
          </div>
        </div>
      </div>

      {!loaded ? (
        <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-xs text-[var(--text-3)]">
          加载费用标准规则中...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {drafts.map((row) => (
            <div
              key={row.category}
              className="rounded-2xl bg-[var(--block)] p-4 transition ex-card-hover"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--text)]">
                    {t(`cat_${row.category}`)}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      row.enabled
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-3)]'
                    }`}
                  >
                    {row.enabled ? '已启用红线' : '未启用'}
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={row.enabled}
                  disabled={!isAdmin}
                  onClick={() =>
                    updateDraft(row.category, { enabled: !row.enabled })
                  }
                  className="ex-switch disabled:opacity-50"
                />
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                    控制维度
                  </label>
                  <AppSelect
                    value={row.limitType}
                    disabled={!isAdmin}
                    onValueChange={(v) =>
                      updateDraft(row.category, {
                        limitType: v as PolicyLimitType,
                      })
                    }
                    options={[
                      { value: 'daily', label: t('limitDaily') },
                      { value: 'per_item', label: t('limitPerItem') },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                    标准限额 (CNY)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="1"
                    disabled={!isAdmin}
                    value={row.maxAmount}
                    onChange={(e) =>
                      updateDraft(row.category, { maxAmount: e.target.value })
                    }
                    className="ex-input tabular-nums"
                  />
                </div>
              </div>

              <div className="mt-2.5 flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <label className="mb-1 block text-[11px] text-[var(--text-2)]">
                    标准说明
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={row.note}
                    placeholder="如：一线城市酒店每日住宿上限 500 元"
                    onChange={(e) =>
                      updateDraft(row.category, { note: e.target.value })
                    }
                    className="ex-input"
                  />
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={savingCat === row.category}
                    onClick={() => void saveRow(row)}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition ex-hover-primary disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{t('actionSave')}</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
