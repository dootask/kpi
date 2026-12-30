import { useEffect, useState } from 'react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { showToast } from '@/lib/host'
import { t, type Lang } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { GlossaryTerm } from '@/lib/types'

interface GlossaryDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  targetLocales: string[]
  term: GlossaryTerm | null
  lang: Lang
  onSaved: () => void
}

export function GlossaryDrawer({
  open,
  onOpenChange,
  projectId,
  targetLocales,
  term,
  lang,
  onSaved,
}: GlossaryDrawerProps) {
  const displayTerm = useFrozenSnapshot(term, open)
  const isEdit = Boolean(displayTerm)

  const [sourceTerm, setSourceTerm] = useState('')
  const [targetLocale, setTargetLocale] = useState('*')
  const [translation, setTranslation] = useState('')
  const [description, setDescription] = useState('')
  const [doNotTranslate, setDoNotTranslate] = useState(false)
  const [forbidden, setForbidden] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (term) {
      setSourceTerm(term.term)
      setTargetLocale(term.targetLocale || '*')
      setTranslation(term.translation || '')
      setDescription(term.description || '')
      setDoNotTranslate(term.doNotTranslate)
      setForbidden(term.forbidden)
    } else {
      setSourceTerm('')
      setTargetLocale('*')
      setTranslation('')
      setDescription('')
      setDoNotTranslate(false)
      setForbidden(false)
    }
  }, [open, term])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!sourceTerm.trim()) {
      showToast('error', lang === 'zh' ? '请填写源术语' : 'Source term is required')
      return
    }
    setSaving(true)
    try {
      const payload = {
        term: sourceTerm.trim(),
        targetLocale: targetLocale || '*',
        translation: doNotTranslate ? sourceTerm.trim() : translation.trim(),
        description: description.trim(),
        doNotTranslate,
        forbidden,
      }
      if (isEdit && displayTerm) {
        await api.updateGlossary(projectId, displayTerm.id, payload)
      } else {
        await api.createGlossary(projectId, payload)
      }
      showToast('success', t(lang, 'saveSuccess'))
      onSaved()
      onOpenChange(false)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t(lang, 'editTerm') : t(lang, 'addTerm')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] l10n-hover-button"
          >
            {t(lang, 'cancel')}
          </button>
          <button
            type="submit"
            form="l10n-glossary-form"
            disabled={saving}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white l10n-hover-primary disabled:opacity-50"
          >
            {saving ? '...' : t(lang, 'save')}
          </button>
        </>
      }
    >
      <form id="l10n-glossary-form" onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'termSource')} *
          </label>
          <input
            type="text"
            value={sourceTerm}
            onChange={(e) => setSourceTerm(e.target.value)}
            required
            className="l10n-input"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'termLocale')}
          </label>
          <AppSelect
            value={targetLocale}
            onValueChange={setTargetLocale}
            options={[
              { value: '*', label: lang === 'zh' ? '* （全部目标语言）' : '* (All target locales)' },
              ...targetLocales.map((l) => ({ value: l, label: l })),
            ]}
          />
        </div>

        <div className="space-y-2">
          <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-[var(--text)]">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={doNotTranslate}
                onChange={(e) => {
                  setDoNotTranslate(e.target.checked)
                  if (e.target.checked) setForbidden(false)
                }}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span className="leading-5">{t(lang, 'doNotTranslate')}</span>
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-[var(--text)]">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={forbidden}
                onChange={(e) => {
                  setForbidden(e.target.checked)
                  if (e.target.checked) setDoNotTranslate(false)
                }}
                className="h-4 w-4 accent-[var(--danger)]"
              />
            </span>
            <span className="leading-5">{t(lang, 'forbiddenTerm')}</span>
          </label>
        </div>

        {!doNotTranslate && !forbidden && (
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t(lang, 'termTarget')}
            </label>
            <input
              type="text"
              value={translation}
              onChange={(e) => setTranslation(e.target.value)}
              className="l10n-input"
            />
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'termDesc')}
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="l10n-textarea"
          />
        </div>
      </form>
    </Drawer>
  )
}
