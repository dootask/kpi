import { Check } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { useLocale } from '@/lib/i18n'
import type { CustomFieldDef } from '@/lib/types'

export interface CustomFieldsInputProps {
  fields: Array<CustomFieldDef>
  answers: Record<string, string>
  onChange: (next: Record<string, string>) => void
  disabled?: boolean
}

export function CustomFieldsInput({
  fields,
  answers,
  onChange,
  disabled = false,
}: CustomFieldsInputProps) {
  const { locale } = useLocale()
  if (fields.length === 0) return null

  const updateField = (id: string, val: string) => {
    onChange({ ...answers, [id]: val })
  }

  const toggleMulti = (id: string, opt: string) => {
    const raw = answers[id] ?? ''
    const list = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const exists = list.includes(opt)
    const next = exists ? list.filter((x) => x !== opt) : [...list, opt]
    updateField(id, next.join(', '))
  }

  return (
    <div className="space-y-3.5">
      {fields.map((field) => {
        const val = answers[field.id] ?? ''
        const selectedMulti = val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)

        return (
          <div key={field.id} className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {field.label}
              {field.required && (
                <span className="ml-0.5 text-[var(--danger)]">*</span>
              )}
            </label>

            {field.type === 'single_select' && field.options.length > 0 ? (
              <AppSelect
                value={val}
                onValueChange={(next) => updateField(field.id, next)}
                options={field.options.map((opt) => ({
                  value: opt,
                  label: opt,
                }))}
                placeholder={
                  field.placeholder ||
                  (locale === 'zh' ? '请选择' : 'Please select')
                }
                disabled={disabled}
              />
            ) : field.type === 'multi_select' && field.options.length > 0 ? (
              <div className="flex flex-wrap gap-2 pt-0.5">
                {field.options.map((opt) => {
                  const checked = selectedMulti.includes(opt)
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleMulti(field.id, opt)}
                      className={`inline-flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] leading-5 transition-colors select-none disabled:opacity-50 ${
                        checked
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text)] ev-hover-fill'
                      }`}
                    >
                      <span className="flex h-5 shrink-0 items-center">
                        <span
                          className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                            checked
                              ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                              : 'border-[var(--text-4)] bg-transparent'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                        </span>
                      </span>
                      <span>{opt}</span>
                    </button>
                  )
                })}
              </div>
            ) : field.type === 'notes' ? (
              <textarea
                rows={2}
                value={val}
                disabled={disabled}
                onChange={(e) => updateField(field.id, e.target.value)}
                placeholder={field.placeholder || ''}
                className="ev-textarea"
              />
            ) : (
              <input
                type={
                  field.type === 'email'
                    ? 'email'
                    : field.type === 'phone'
                      ? 'tel'
                      : 'text'
                }
                value={val}
                disabled={disabled}
                onChange={(e) => updateField(field.id, e.target.value)}
                placeholder={field.placeholder || ''}
                className="ev-input"
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
