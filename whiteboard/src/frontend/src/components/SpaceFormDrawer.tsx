import { useEffect, useRef, useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { useLocale } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { showToast } from '@/lib/dootask'
import type { SpaceDTO } from '@/lib/types'

const SPACE_COLORS = [
  '#5B6EF5',
  '#5E9E48',
  '#2F7AE5',
  '#10B981',
  '#F5A524',
  '#8A63D2',
  '#F04A4A',
  '#0EA5E9',
]

interface SpaceFormDrawerProps {
  open: boolean
  editingSpace: SpaceDTO | null
  onOpenChange: (open: boolean) => void
  onSubmit: (payload: {
    id?: string
    name: string
    description: string
    color: string
  }) => Promise<void>
}

export function SpaceFormDrawer({
  open,
  editingSpace,
  onOpenChange,
  onSubmit,
}: SpaceFormDrawerProps) {
  const { t } = useLocale()
  const displaySpace = useFrozenSnapshot(editingSpace, open)
  const isEdit = Boolean(displaySpace)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState(SPACE_COLORS[0])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const nameRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!open) return
    setError('')
    if (editingSpace) {
      setName(editingSpace.name)
      setDescription(editingSpace.description)
      setColor(editingSpace.color || SPACE_COLORS[0])
    } else {
      setName('')
      setDescription('')
      setColor(SPACE_COLORS[0])
    }
  }, [open, editingSpace])

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (submitting) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError(t('spaceNameRequired'))
      const isCoarse = window.matchMedia('(pointer: coarse)').matches
      nameRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (!isCoarse) nameRef.current?.focus({ preventScroll: true })
      return
    }
    setSubmitting(true)
    try {
      await onSubmit({
        id: editingSpace?.id,
        name: trimmed,
        description: description.trim(),
        color,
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
      title={isEdit ? t('editSpace') : t('newSpace')}
      description={isEdit ? displaySpace?.name : undefined}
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
            {submitting
              ? isEdit
                ? t('saving')
                : t('creating')
              : isEdit
                ? t('save')
                : t('create')}
          </button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="wb-space-name"
            className="block text-xs font-medium text-[var(--text-2)]"
          >
            {t('spaceNameLabel')} <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            ref={nameRef}
            id="wb-space-name"
            type="text"
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (error) setError('')
            }}
            placeholder={t('spaceNamePlaceholder')}
            maxLength={60}
            className="wb-input"
          />
          {error && (
            <p className="text-xs text-[var(--danger-text)]">{error}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="wb-space-desc"
            className="block text-xs font-medium text-[var(--text-2)]"
          >
            {t('spaceDescLabel')}
          </label>
          <textarea
            id="wb-space-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('spaceDescPlaceholder')}
            rows={3}
            maxLength={200}
            className="wb-textarea"
          />
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('spaceColorLabel')}
          </label>
          <div className="flex flex-wrap items-center gap-2.5">
            {SPACE_COLORS.map((hex) => {
              const selected = color.toLowerCase() === hex.toLowerCase()
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  aria-label={hex}
                  className={`h-7 w-7 rounded-full transition-transform ${
                    selected
                      ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)] scale-105'
                      : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              )
            })}
          </div>
        </div>
      </form>
    </Drawer>
  )
}
