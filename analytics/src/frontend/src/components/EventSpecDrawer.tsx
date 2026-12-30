import { useEffect, useState } from 'react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { showToast } from '@/lib/host'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { EventSpec } from '@/lib/types'
import type { Dict } from '@/lib/i18n'

export function EventSpecDrawer({
  open,
  onOpenChange,
  siteId,
  spec,
  dict,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  spec: EventSpec | null
  dict: Dict
  onSaved: () => void
}) {
  const snap = useFrozenSnapshot(spec, open)
  const [eventName, setEventName] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [category, setCategory] = useState<EventSpec['category']>('engagement')
  const [description, setDescription] = useState('')
  const [isGoal, setIsGoal] = useState(false)
  const [propsText, setPropsText] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (spec) {
      setEventName(spec.eventName)
      setDisplayName(spec.displayName)
      setCategory(spec.category)
      setDescription(spec.description)
      setIsGoal(spec.isGoal)
      setPropsText(spec.propSchema.map((p) => `${p.name}:${p.type}`).join(', '))
    } else {
      setEventName('')
      setDisplayName('')
      setCategory('engagement')
      setDescription('')
      setIsGoal(false)
      setPropsText('category:string')
    }
  }, [open, spec])

  const submit = async () => {
    if (!eventName.trim()) {
      showToast('warning', 'Event name is required')
      return
    }
    setSaving(true)
    try {
      const propSchema = propsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((entry) => {
          const [name, typ] = entry.split(':').map((x) => x.trim())
          return {
            name,
            type: (typ === 'number' || typ === 'boolean' ? typ : 'string') as 'string' | 'number' | 'boolean',
            description: '',
            allowed: true,
          }
        })
      const payload = {
        eventName: eventName.trim(),
        displayName: displayName.trim() || eventName.trim(),
        category,
        description: description.trim(),
        isGoal,
        propSchema,
      }
      if (snap?.id) {
        await api.updateEventSpec(siteId, snap.id, payload)
      } else {
        await api.createEventSpec(siteId, payload)
      }
      showToast('success', dict.common.save)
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
      title={snap ? dict.events.editSpec : dict.events.addSpec}
      closeLabel={dict.common.close}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] pa-hover-button"
          >
            {dict.common.cancel}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={submit}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pa-hover-primary disabled:opacity-60"
          >
            {saving ? dict.common.saving : dict.common.save}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-2)]">{dict.events.eventName}</span>
          <input
            className="pa-input font-mono"
            placeholder="e.g. checkout_start"
            value={eventName}
            onChange={(e) => setEventName(e.target.value)}
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-2)]">{dict.events.displayName}</span>
          <input
            className="pa-input"
            placeholder="e.g. 发起结账"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </label>

        <div className="space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-2)]">{dict.events.category}</span>
          <AppSelect
            value={category}
            onValueChange={(v) => setCategory(v as EventSpec['category'])}
            options={[
              { value: 'navigation', label: 'navigation' },
              { value: 'engagement', label: 'engagement' },
              { value: 'conversion', label: 'conversion' },
              { value: 'system', label: 'system' },
            ]}
          />
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-2)]">
            {dict.events.props} (name:type, comma-separated)
          </span>
          <input
            className="pa-input font-mono text-xs"
            placeholder="category:string, currency:string"
            value={propsText}
            onChange={(e) => setPropsText(e.target.value)}
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-2)]">{dict.events.description}</span>
          <textarea
            rows={3}
            className="pa-textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>

        <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[var(--text)]">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={isGoal}
              onChange={(e) => setIsGoal(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
          </span>
          <span className="leading-5">{dict.events.isGoal}</span>
        </label>
      </div>
    </Drawer>
  )
}
