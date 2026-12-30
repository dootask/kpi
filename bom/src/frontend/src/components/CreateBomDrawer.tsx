import { useEffect, useState } from 'react'
import { DrawerShell } from '@/components/DrawerShell'
import { AppSelect } from '@/components/AppSelect'
import { copyBom, createBom } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { BomDetail, BomSummary, ItemRecord } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface CreateBomDrawerProps {
  open: boolean
  copySource: BomSummary | null
  items: Array<ItemRecord>
  onClose: () => void
  onCreated: (detail: BomDetail) => void
}

const FACTORIES = [
  { value: 'FAC-SZ-01', label: '深圳一厂 (FAC-SZ-01)' },
  { value: 'FAC-SZ-02', label: '深圳二厂 (FAC-SZ-02)' },
  { value: 'FAC-SUZ-01', label: '苏州制造中心 (FAC-SUZ-01)' },
]

export default function CreateBomDrawer({
  open,
  copySource,
  items,
  onClose,
  onCreated,
}: CreateBomDrawerProps) {
  const { t, locale } = useI18n()
  const displayCopySource = useFrozenSnapshot(copySource, open)

  const [productId, setProductId] = useState('')
  const [factoryId, setFactoryId] = useState('FAC-SZ-01')
  const [bomType, setBomType] = useState<'EBOM' | 'MBOM'>('EBOM')
  const [effectiveFrom, setEffectiveFrom] = useState('')
  const [effectiveTo, setEffectiveTo] = useState('')
  const [changeSummary, setChangeSummary] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (copySource) {
      setProductId(copySource.productId)
      setFactoryId(copySource.factoryId)
      setBomType(copySource.bomType === 'EBOM' ? 'MBOM' : 'MBOM')
      setEffectiveFrom('')
      setEffectiveTo('')
      setChangeSummary(
        locale === 'en'
          ? `Copied from ${copySource.revisionCode}`
          : `基于 ${copySource.revisionCode} 复制修订`,
      )
    } else {
      const firstProd =
        items.find((i) => i.itemType === 'finished' || i.itemType === 'subassembly') ??
        items[0]
      setProductId(firstProd?.id ?? '')
      setFactoryId('FAC-SZ-01')
      setBomType('EBOM')
      setEffectiveFrom('2026-06-01')
      setEffectiveTo('')
      setChangeSummary('')
    }
  }, [open, copySource, items, locale])

  const productOptions = items
    .filter((i) => i.itemType !== 'phantom')
    .map((i) => ({
      value: i.id,
      label: `${i.itemCode} · ${i.name}`,
    }))

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!displayCopySource && !productId) {
      void showToast('warning', locale === 'en' ? 'Select a product item' : '请选择目标产品物料')
      return
    }
    setSaving(true)
    try {
      const facObj = FACTORIES.find((f) => f.value === factoryId)
      const facName = facObj ? facObj.label.split(' (')[0] : factoryId
      let created: BomDetail
      if (displayCopySource) {
        created = await copyBom(displayCopySource.id, {
          factoryId,
          factoryName: facName,
          bomType,
          changeSummary,
        })
        void showToast(
          'success',
          locale === 'en'
            ? `Copied as ${created.revision.revisionCode}`
            : `已复制生成新草稿版本 ${created.revision.revisionCode}`,
        )
      } else {
        created = await createBom({
          productId,
          factoryId,
          factoryName: facName,
          bomType,
          effectiveFrom,
          effectiveTo,
          changeSummary,
        })
        void showToast(
          'success',
          locale === 'en'
            ? `Created ${created.revision.productCode} ${created.revision.revisionCode}`
            : `已创建 ${created.revision.productCode} ${created.revision.revisionCode}`,
        )
      }
      onCreated(created)
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={
        displayCopySource
          ? `${t('copyRevision')} · ${displayCopySource.productCode} ${displayCopySource.revisionCode}`
          : t('newBom')
      }
      subtitle={
        displayCopySource
          ? locale === 'en'
            ? 'Clone lines & alternatives into a new editable draft (supports EBOM -> MBOM or cross-factory)'
            : '保留原结构行、替代组与特征选配，生成可编辑新修订草稿（支持 EBOM 转 MBOM 或跨厂复制）'
          : locale === 'en'
            ? 'Context uniquely defined by Product + Factory + Effectivity Window'
            : '以“产品版本 + 生效区间 + 工厂”为唯一结构上下文创建草稿'
      }
      widthClass="md:max-w-[520px]"
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs md:text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="bom-create-form"
            disabled={saving}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs md:text-[13px] font-medium text-white transition-colors bom-hover-primary disabled:opacity-50"
          >
            {saving ? t('loading') : t('save')}
          </button>
        </div>
      }
    >
      <form id="bom-create-form" onSubmit={handleSubmit} className="space-y-4">
        {displayCopySource ? (
          <div className="rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-2)]">
            {locale === 'en' ? 'Source:' : '源版本：'}
            <span className="ml-1 font-medium text-[var(--text)]">
              {displayCopySource.productCode} {displayCopySource.productName} ({displayCopySource.revisionCode} · {displayCopySource.bomType})
            </span>
          </div>
        ) : (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Product / Assembly Item' : '产品 / 半成品物料'} *
            </label>
            <AppSelect
              value={productId}
              onValueChange={setProductId}
              options={productOptions}
              placeholder={locale === 'en' ? 'Select product' : '选择产品物料'}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'Factory' : '所属工厂'} *
            </label>
            <AppSelect
              value={factoryId}
              onValueChange={setFactoryId}
              options={FACTORIES}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'en' ? 'BOM Type' : '清单类型'} *
            </label>
            <AppSelect
              value={bomType}
              onValueChange={(v) => setBomType(v === 'MBOM' ? 'MBOM' : 'EBOM')}
              options={[
                { value: 'EBOM', label: 'EBOM（工程设计清单）' },
                { value: 'MBOM', label: 'MBOM（制造工艺清单）' },
              ]}
            />
          </div>
        </div>

        {!displayCopySource ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'en' ? 'Planned Effective From' : '计划生效起始日'}
              </label>
              <input
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="bom-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'en' ? 'Effective To (optional)' : '计划失效日期（选填）'}
              </label>
              <input
                type="date"
                value={effectiveTo}
                onChange={(e) => setEffectiveTo(e.target.value)}
                className="bom-input"
              />
            </div>
          </div>
        ) : null}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'en' ? 'Change Summary' : '变更说明'}
          </label>
          <textarea
            value={changeSummary}
            onChange={(e) => setChangeSummary(e.target.value)}
            rows={3}
            placeholder={
              locale === 'en'
                ? 'Describe structural updates, material substitutions, or scrap adjustments'
                : '描述本次版本修订原因、工艺变更或替代料调整'
            }
            className="bom-textarea"
          />
        </div>
      </form>
    </DrawerShell>
  )
}
