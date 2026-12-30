import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/host'
import { useI18n } from '@/lib/i18n'
import type { Store } from '@/lib/types'

interface NewPlanDrawerProps {
  open: boolean
  stores: Store[]
  onClose: () => void
  onCreated: (planId: string) => void
}

export default function NewPlanDrawer({
  open,
  stores,
  onClose,
  onCreated,
}: NewPlanDrawerProps) {
  const { t } = useI18n()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [storeType, setStoreType] = useState('standard_cvs')
  const [fixtureId, setFixtureId] = useState('')
  const [effectiveFrom, setEffectiveFrom] = useState('2027-07-01')
  const [effectiveTo, setEffectiveTo] = useState('2027-09-30')
  const [saving, setSaving] = useState(false)

  const allFixtures = stores.flatMap((s) =>
    (s.fixtures || []).map((f) => ({
      value: f.id,
      label: `${s.code} · ${f.code} ${f.name} (${f.width_mm}mm, ${f.shelves.length}层)`,
    })),
  )

  useEffect(() => {
    if (open && !fixtureId && allFixtures.length > 0) {
      setFixtureId(allFixtures[0].value)
    }
  }, [open, fixtureId, allFixtures.length])

  const handleSubmit = async () => {
    if (!code.trim() || !name.trim() || !fixtureId) {
      void showToast('warning', '请填写方案编码、名称并选择模板货架')
      return
    }
    setSaving(true)
    try {
      const pv = await api.createPlan({
        code: code.trim(),
        name: name.trim(),
        store_type: storeType,
        fixture_template_id: fixtureId,
        effective_from: `${effectiveFrom}T00:00:00Z`,
        effective_to: `${effectiveTo}T23:59:59Z`,
      })
      setCode('')
      setName('')
      void showToast('success', `方案草稿 ${pv.code} v${pv.version_no} 已创建`)
      onCreated(pv.id)
    } catch (e) {
      void showToast('error', (e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t('newPlan')}
      subtitle="按店型与货架模板创建毫米级陈列方案草稿"
      widthClass="md:max-w-[540px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] pg-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSubmit}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white pg-hover-primary disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>创建并配置槽位</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              方案编码
            </label>
            <input
              className="pg-input"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="PL-AUTUMN-01"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              适用店型
            </label>
            <AppSelect
              value={storeType}
              onValueChange={setStoreType}
              options={[
                { value: 'standard_cvs', label: '标准便利店 (standard_cvs)' },
                { value: 'premium_cvs', label: '精品社区店 (premium_cvs)' },
              ]}
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            方案名称
          </label>
          <input
            className="pg-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="秋季热饮与咖啡端架方案"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            参照货架几何模板
          </label>
          <AppSelect
            value={fixtureId}
            onValueChange={setFixtureId}
            options={allFixtures}
            placeholder="选择货架模板"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              生效起日
            </label>
            <input
              type="date"
              className="pg-input"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              生效止日
            </label>
            <input
              type="date"
              className="pg-input"
              value={effectiveTo}
              onChange={(e) => setEffectiveTo(e.target.value)}
            />
          </div>
        </div>
      </div>
    </Drawer>
  )
}
