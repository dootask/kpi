import { useEffect, useRef, useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'

interface SaveTemplateDrawerProps {
  open: boolean
  defaultName: string
  defaultDescription: string
  onOpenChange: (open: boolean) => void
  onSubmit: (payload: {
    name: string
    description: string
    scope: 'team' | 'personal'
  }) => Promise<void>
}

export function SaveTemplateDrawer({
  open,
  defaultName,
  defaultDescription,
  onOpenChange,
  onSubmit,
}: SaveTemplateDrawerProps) {
  const { t } = useLocale()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [scope, setScope] = useState<'team' | 'personal'>('team')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const nameRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!open) return
    setError('')
    setName(defaultName)
    setDescription(defaultDescription)
    setScope('team')
  }, [open, defaultName, defaultDescription])

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (submitting) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError(t('templateNameRequired'))
      const isCoarse = window.matchMedia('(pointer: coarse)').matches
      nameRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (!isCoarse) nameRef.current?.focus({ preventScroll: true })
      return
    }
    setSubmitting(true)
    try {
      await onSubmit({
        name: trimmed,
        description: description.trim(),
        scope,
      })
      onOpenChange(false)
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('saveAsTemplate')}
      description={t('saveAsTemplateDesc')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] wb-hover-button"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSave()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-4 text-[13px] font-medium text-white wb-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="wb-tpl-name"
            className="block text-xs font-medium text-[var(--text-2)]"
          >
            {t('templateNameLabel')} <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            ref={nameRef}
            id="wb-tpl-name"
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (error) setError('')
            }}
            placeholder={t('templateNamePlaceholder')}
            maxLength={80}
            className="wb-input"
          />
          {error && (
            <p className="text-xs text-[var(--danger-text)]">{error}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="wb-tpl-desc"
            className="block text-xs font-medium text-[var(--text-2)]"
          >
            {t('templateDescLabel')}
          </label>
          <textarea
            id="wb-tpl-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('templateDescPlaceholder')}
            rows={3}
            maxLength={240}
            className="wb-textarea"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('templateScopeLabel')}
          </label>
          <div className="grid grid-cols-2 rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
            {(
              [
                ['team', t('templateScopeTeam')],
                ['personal', t('templateScopePersonal')],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setScope(val)}
                className={`inline-flex h-[28px] items-center justify-center rounded-[10px] px-2.5 font-medium whitespace-nowrap transition-colors ${
                  scope === val
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </form>
    </Drawer>
  )
}
