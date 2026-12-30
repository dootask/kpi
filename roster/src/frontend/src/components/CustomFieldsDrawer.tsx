import { useState } from 'react'
import { Plus, SlidersHorizontal, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { CustomFieldDef, CustomFieldType } from '@/lib/types'

export function CustomFieldsDrawer({
  open,
  fields,
  onOpenChange,
  onChanged,
}: {
  open: boolean
  fields: Array<CustomFieldDef>
  onOpenChange: (open: boolean) => void
  onChanged: () => void
}) {
  const { t } = useLocale()
  const [label, setLabel] = useState('')
  const [fieldType, setFieldType] = useState<CustomFieldType>('text')
  const [optionsText, setOptionsText] = useState('')
  const [required, setRequired] = useState(false)
  const [saving, setSaving] = useState(false)

  const typeLabel = (ft: string) => {
    const map: Record<string, string> = {
      text: t('cfTypeText'),
      number: t('cfTypeNumber'),
      date: t('cfTypeDate'),
      select: t('cfTypeSelect'),
    }
    return map[ft] ?? ft
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!label.trim()) return
    setSaving(true)
    try {
      const opts =
        fieldType === 'select'
          ? optionsText
              .split(/[,，\n]/)
              .map((s) => s.trim())
              .filter(Boolean)
          : []
      await api.createCustomField({
        label: label.trim(),
        fieldType,
        options: opts,
        required,
      })
      setLabel('')
      setFieldType('text')
      setOptionsText('')
      setRequired(false)
      await showToast('success', t('saveSuccess'))
      onChanged()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(f: CustomFieldDef) {
    const ok = await confirmAction({
      title: t('cfDeleteConfirmTitle'),
      content: t('cfDeleteConfirmDesc', { name: f.label }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.deleteCustomField(f.id)
      await showToast('success', t('saveSuccess'))
      onChanged()
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('actionFailed'),
      )
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('customFieldsTitle')}
      description={t('customFieldsDesc')}
      sizeClassName="md:max-w-[540px]"
    >
      <div className="space-y-6">
        {/* Add New Field Form */}
        <form
          onSubmit={(e) => void handleAdd(e)}
          className="space-y-3 rounded-xl bg-[var(--block-2)] p-4"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            <span>{t('cfAddTitle')}</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('cfLabel')} *
              </label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t('cfLabelPlaceholder')}
                className="rs-input"
              />
            </div>
            <div className="min-w-0 space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('cfType')}
              </label>
              <AppSelect
                value={fieldType}
                onValueChange={(v) => setFieldType(v as CustomFieldType)}
                options={[
                  { value: 'text', label: t('cfTypeText') },
                  { value: 'number', label: t('cfTypeNumber') },
                  { value: 'date', label: t('cfTypeDate') },
                  { value: 'select', label: t('cfTypeSelect') },
                ]}
              />
            </div>
          </div>

          {fieldType === 'select' && (
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('cfOptions')}
              </label>
              <input
                type="text"
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                placeholder={t('cfOptionsPlaceholder')}
                className="rs-input"
              />
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
              <button
                type="button"
                role="switch"
                aria-checked={required}
                onClick={() => setRequired((v) => !v)}
                className="rs-switch"
              />
              <span>{t('cfRequired')}</span>
            </label>
            <button
              type="submit"
              disabled={saving || !label.trim()}
              className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-semibold text-white rs-hover-primary disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{saving ? t('saving') : t('cfAddBtn')}</span>
            </button>
          </div>
        </form>

        {/* Existing Fields List */}
        {fields.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-3)]">
            {t('noCustomFields')}
          </div>
        ) : (
          <ul className="divide-y divide-[var(--separator)]">
            {fields.map((f) => (
              <li
                key={f.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {f.label}
                    </span>
                    <span className="inline-flex h-5 items-center rounded-full bg-[var(--fill)] px-2 text-[10px] font-medium text-[var(--text-2)]">
                      {typeLabel(f.fieldType)}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-3)]">
                      {f.fieldKey}
                    </span>
                  </div>
                  {f.fieldType === 'select' && f.options.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {f.options.map((opt) => (
                        <span
                          key={opt}
                          className="rounded bg-[var(--block-2)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]"
                        >
                          {opt}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(f)}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  aria-label="Delete"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Drawer>
  )
}
