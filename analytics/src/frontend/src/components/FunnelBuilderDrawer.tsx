import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Drawer } from './Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/host'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { EventSpec, FunnelSpec, FunnelStepSpec } from '@/lib/types'
import type { Dict } from '@/lib/i18n'

export function FunnelBuilderDrawer({
  open,
  onOpenChange,
  siteId,
  funnel,
  eventSpecs,
  dict,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  funnel: FunnelSpec | null
  eventSpecs: EventSpec[]
  dict: Dict
  onSaved: (createdId?: string) => void
}) {
  const snap = useFrozenSnapshot(funnel, open)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [steps, setSteps] = useState<FunnelStepSpec[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (funnel) {
      setName(funnel.name)
      setDescription(funnel.description)
      setSteps(funnel.steps.map((s) => ({ ...s })))
    } else {
      setName('')
      setDescription('')
      setSteps([
        { eventName: 'page_view', label: '访问页面', pathMatch: '' },
        { eventName: eventSpecs[1]?.eventName || 'add_to_cart', label: '核心互动', pathMatch: '' },
        { eventName: eventSpecs.find((e) => e.isGoal)?.eventName || 'order_paid', label: '目标完成', pathMatch: '' },
      ])
    }
  }, [open, funnel, eventSpecs])

  const updateStep = (idx: number, patch: Partial<FunnelStepSpec>) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)))
  }

  const addStep = () => {
    setSteps((prev) => [...prev, { eventName: '', label: `Step ${prev.length + 1}`, pathMatch: '' }])
  }

  const removeStep = (idx: number) => {
    setSteps((prev) => (prev.length <= 2 ? prev : prev.filter((_, i) => i !== idx)))
  }

  const submit = async () => {
    const cleanSteps = steps
      .map((s) => ({
        eventName: s.eventName.trim(),
        label: s.label.trim() || s.eventName.trim(),
        pathMatch: s.pathMatch?.trim() || '',
      }))
      .filter((s) => s.eventName !== '')
    if (!name.trim() || cleanSteps.length < 2) {
      showToast('warning', 'Provide a funnel name and at least 2 valid steps')
      return
    }
    setSaving(true)
    try {
      let id = snap?.id
      if (snap?.id) {
        await api.updateFunnel(siteId, snap.id, {
          name: name.trim(),
          description: description.trim(),
          steps: cleanSteps,
          windowMinutes: 30,
        })
      } else {
        const created = await api.createFunnel(siteId, {
          name: name.trim(),
          description: description.trim(),
          steps: cleanSteps,
          windowMinutes: 30,
        })
        id = created.id
      }
      showToast('success', dict.common.save)
      onSaved(id)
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
      title={snap ? dict.funnels.editFunnel : dict.funnels.newFunnel}
      description={dict.funnels.funnelRuleNote}
      sizeClassName="md:max-w-xl"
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
          <span className="text-xs font-medium text-[var(--text-2)]">Name</span>
          <input
            className="pa-input"
            placeholder="e.g. 订单结账主漏斗"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-[var(--text-2)]">{dict.events.description}</span>
          <input
            className="pa-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text)]">Ordered Steps</span>
            <button
              type="button"
              onClick={addStep}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] pa-hover-fill"
            >
              <Plus className="h-3.5 w-3.5" />
              {dict.funnels.addStep}
            </button>
          </div>

          <datalist id="pa-event-names">
            {eventSpecs.map((sp) => (
              <option key={sp.eventName} value={sp.eventName}>
                {sp.displayName}
              </option>
            ))}
          </datalist>

          {steps.map((st, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-[24px_1fr_1fr_1fr_32px] sm:items-center"
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--fill)] text-xs font-semibold tabular-nums text-[var(--text-2)]">
                {idx + 1}
              </span>
              <input
                list="pa-event-names"
                className="pa-input pa-input-surface font-mono text-xs"
                placeholder={dict.funnels.stepEvent}
                value={st.eventName}
                onChange={(e) => updateStep(idx, { eventName: e.target.value })}
              />
              <input
                className="pa-input pa-input-surface text-xs"
                placeholder={dict.funnels.stepLabel}
                value={st.label}
                onChange={(e) => updateStep(idx, { label: e.target.value })}
              />
              <input
                className="pa-input pa-input-surface font-mono text-xs"
                placeholder={dict.funnels.stepPath}
                value={st.pathMatch || ''}
                onChange={(e) => updateStep(idx, { pathMatch: e.target.value })}
              />
              <button
                type="button"
                disabled={steps.length <= 2}
                onClick={() => removeStep(idx)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] pa-hover-fill hover:text-[var(--danger-text)] disabled:opacity-30"
                aria-label={dict.common.delete}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </Drawer>
  )
}
