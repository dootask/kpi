import { useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Category } from '@/lib/types'

export default function SchemaDrawer({
  open,
  onOpenChange,
  mode,
  categories,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'category' | 'attribute'
  categories: Category[]
  onCreated: () => void
}) {
  const { t, locale } = useI18n()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [nameEn, setNameEn] = useState('')
  const [parentId, setParentId] = useState('')
  const [attrType, setAttrType] = useState('text')
  const [unit, setUnit] = useState('')
  const [enumText, setEnumText] = useState('')
  const [isLoc, setIsLoc] = useState(false)
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim() || !name.trim()) return
    setBusy(true)
    try {
      if (mode === 'category') {
        await api.createCategory({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          name_en: nameEn.trim(),
          parent_id: parentId,
        })
        void showToast('success', locale === 'zh' ? '类目已创建' : 'Category created')
      } else {
        await api.createAttribute({
          code: code.trim().toLowerCase(),
          name: name.trim(),
          name_en: nameEn.trim(),
          type: attrType,
          unit: unit.trim(),
          enum_options: enumText ? enumText.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [],
          scale: attrType === 'decimal' ? 2 : 0,
          is_localizable: isLoc,
        })
        void showToast('success', locale === 'zh' ? '属性定义已创建' : 'Attribute created')
      }
      setCode('')
      setName('')
      setNameEn('')
      setUnit('')
      setEnumText('')
      onOpenChange(false)
      onCreated()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Create failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={mode === 'category' ? t('newCategory') : t('newAttribute')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="cat-schema-form"
            disabled={busy}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cat-hover-primary"
          >
            {busy ? t('saving') : t('confirm')}
          </button>
        </>
      }
    >
      <form id="cat-schema-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '编码 *' : 'Code *'}
          </label>
          <input
            type="text"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={mode === 'category' ? 'CAT-OUTDOOR' : 'shelf_life_days'}
            className="cat-input font-mono"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '中文名称 *' : 'Chinese Name *'}
            </label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="cat-input" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '英文名称' : 'English Name'}
            </label>
            <input type="text" value={nameEn} onChange={(e) => setNameEn(e.target.value)} className="cat-input" />
          </div>
        </div>

        {mode === 'category' ? (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '上级类目（可选）' : 'Parent Category (optional)'}
            </label>
            <AppSelect
              value={parentId}
              onValueChange={setParentId}
              options={[
                { value: '', label: locale === 'zh' ? '无（顶级类目）' : 'None (Root)' },
                ...categories.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` })),
              ]}
            />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '数据类型' : 'Data Type'}
                </label>
                <AppSelect
                  value={attrType}
                  onValueChange={setAttrType}
                  options={[
                    { value: 'text', label: 'text (文本)' },
                    { value: 'number', label: 'number (数值)' },
                    { value: 'decimal', label: 'decimal (定点小数)' },
                    { value: 'boolean', label: 'boolean (布尔)' },
                    { value: 'date', label: 'date (日期)' },
                    { value: 'enum', label: 'enum (枚举)' },
                    { value: 'reference', label: 'reference (引用)' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '单位' : 'Unit'}
                </label>
                <input type="text" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="ml / g / CNY" className="cat-input" />
              </div>
            </div>
            {attrType === 'enum' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '枚举选项（逗号分隔）' : 'Enum Options (comma separated)'}
                </label>
                <input type="text" value={enumText} onChange={(e) => setEnumText(e.target.value)} className="cat-input" />
              </div>
            )}
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
              <input type="checkbox" checked={isLoc} onChange={(e) => setIsLoc(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
              <span>{locale === 'zh' ? '支持多语言分别维护' : 'Localizable per language'}</span>
            </label>
          </>
        )}
      </form>
    </Drawer>
  )
}
