import { useEffect, useState } from 'react'
import { api, ApiError } from '#/lib/api'
import { alertError, toastSuccess } from '#/lib/dootask'
import { centsToYuan, yuanToCents } from '#/lib/format'
import { useT } from '#/lib/i18n'
import type { CostConfig } from '#/lib/cost'
import { SideDrawer } from '#/components/responsive-modal'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { Loading } from '#/components/ui/misc'

/**
 * 看板与导出设置（管理员）：
 *  - 人力成本预警阈值：月总成本（应发合计）上限、单人月实发上限。留空=停用该项。
 *  - 企业抬头：用于发薪凭证 / 薪资证明的公司名称（留空回落占位「【公司名称】」）。
 * 阈值以「元」录入、提交前转「分」。超阈值会在看板与发放后以红色提示。
 */
export function CostSettingsModal({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: () => void
}) {
  const { t: tr } = useT()
  const [loaded, setLoaded] = useState(false)
  const [total, setTotal] = useState('') // 元
  const [perPerson, setPerPerson] = useState('') // 元
  const [company, setCompany] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setLoaded(false)
    api<CostConfig>('/settings/cost')
      .then((c) => {
        setTotal(c.monthlyTotalCents != null ? String(centsToYuan(c.monthlyTotalCents)) : '')
        setPerPerson(
          c.perPersonNetCents != null ? String(centsToYuan(c.perPersonNetCents)) : '',
        )
        setCompany(c.companyName || '')
      })
      .catch(() => {})
      .finally(() => setLoaded(true))
  }, [open])

  async function save() {
    const t = total.trim()
    const pp = perPerson.trim()
    if (t && !(Number(t) >= 0)) {
      await alertError({ title: tr('viewpw.cost.totalInvalid') })
      return
    }
    if (pp && !(Number(pp) >= 0)) {
      await alertError({ title: tr('viewpw.cost.perPersonInvalid') })
      return
    }
    setSaving(true)
    try {
      await api('/settings/cost', {
        method: 'PUT',
        json: {
          monthlyTotalCents: t ? yuanToCents(t) : null,
          perPersonNetCents: pp ? yuanToCents(pp) : null,
          companyName: company.trim() || null,
        },
      })
      await toastSuccess(tr('viewpw.cost.savedDone'))
      onSaved?.()
      onOpenChange(false)
    } catch (e) {
      await alertError({
        title: tr('viewpw.cost.saveFailTitle'),
        content: e instanceof ApiError ? e.message : tr('viewpw.retryLater'),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <SideDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={tr('viewpw.cost.title')}
      description={tr('viewpw.cost.desc')}
      className="sm:max-w-[520px]"
      footer={
        loaded ? (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              {tr('common.cancel')}
            </Button>
            <Button type="button" onClick={save} disabled={saving}>
              {saving ? tr('common.saving') : tr('common.save')}
            </Button>
          </>
        ) : undefined
      }
    >
      {!loaded ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cs-total">{tr('viewpw.cost.totalLabel')}</Label>
            <Input
              id="cs-total"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              className="tabular-nums"
              placeholder={tr('viewpw.cost.totalPlaceholder')}
              value={total}
              onChange={(e) => setTotal(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {tr('viewpw.cost.totalHint')}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="cs-pp">{tr('viewpw.cost.perPersonLabel')}</Label>
            <Input
              id="cs-pp"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              className="tabular-nums"
              placeholder={tr('viewpw.cost.perPersonPlaceholder')}
              value={perPerson}
              onChange={(e) => setPerPerson(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cs-company">{tr('viewpw.cost.companyLabel')}</Label>
            <Input
              id="cs-company"
              placeholder={tr('viewpw.cost.companyPlaceholder')}
              maxLength={100}
              value={company}
              onChange={(e) => setCompany(e.target.value)}
            />
          </div>
        </div>
      )}
    </SideDrawer>
  )
}
