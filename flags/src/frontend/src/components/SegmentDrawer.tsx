import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import { EnvBadge } from '@/components/StatusBadge'
import { api, ApiError } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useT } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Condition, EnvKey, SegmentRecord } from '@/lib/types'

interface SegmentDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  envKey: EnvKey
  segment: SegmentRecord | null
  onSaved: () => void
}

const OPERATORS = [
  'eq',
  'neq',
  'in',
  'not_in',
  'contains',
  'starts_with',
  'ends_with',
  'gt',
  'gte',
  'lt',
  'lte',
  'exists',
]

export function SegmentDrawer({
  open,
  onOpenChange,
  envKey,
  segment,
  onSaved,
}: SegmentDrawerProps) {
  const t = useT()
  const displaySeg = useFrozenSnapshot(segment, open)
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [matchMode, setMatchMode] = useState<'all' | 'any'>('all')
  const [conditions, setConditions] = useState<Condition[]>([])
  const [includedText, setIncludedText] = useState('')
  const [excludedText, setExcludedText] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (segment) {
      setKey(segment.key)
      setName(segment.name)
      setDescription(segment.description)
      setMatchMode(segment.matchMode)
      setConditions(segment.conditions ?? [])
      setIncludedText((segment.includedSubjects ?? []).join(', '))
      setExcludedText((segment.excludedSubjects ?? []).join(', '))
    } else {
      setKey('')
      setName('')
      setDescription('')
      setMatchMode('all')
      setConditions([{ attribute: 'plan', operator: 'in', values: ['pro'] }])
      setIncludedText('')
      setExcludedText('')
    }
  }, [open, segment])

  const handleSave = async () => {
    if (!key.trim() || !name.trim()) {
      void showToast('error', 'Key and name are required')
      return
    }
    setSaving(true)
    try {
      await api.saveSegment({
        key: key.trim().toLowerCase(),
        envKey,
        name: name.trim(),
        description: description.trim(),
        matchMode,
        conditions: conditions.filter((c) => c.attribute.trim() !== ''),
        includedSubjects: includedText
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean),
        excludedSubjects: excludedText
          .split(/[\n,]/)
          .map((s) => s.trim())
          .filter(Boolean),
      })
      void showToast('success', `${name.trim()} saved`)
      onOpenChange(false)
      onSaved()
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : String(err),
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        <span className="inline-flex items-center gap-2">
          <span>{displaySeg ? displaySeg.name : t('newSegment')}</span>
          <EnvBadge env={envKey} />
        </span>
      }
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text-2)] ff-hover-button"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white ff-hover-primary disabled:opacity-50"
          >
            {saving ? t('loading') : t('save')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('segmentKey')} *
            </label>
            <input
              className="ff-input font-mono"
              value={key}
              disabled={Boolean(displaySeg)}
              onChange={(e) => setKey(e.target.value)}
              placeholder="vip_merchants"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('segmentName')} *
            </label>
            <input
              className="ff-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="高价值商户"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('segmentMatchMode')}
          </label>
          <AppSelect
            value={matchMode}
            onValueChange={(v) => setMatchMode(v === 'any' ? 'any' : 'all')}
            options={[
              { value: 'all', label: t('matchAll') },
              { value: 'any', label: t('matchAny') },
            ]}
          />
        </div>

        <div className="space-y-2 border-t border-[var(--separator)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('conditionsLabel')}
            </span>
            <button
              type="button"
              onClick={() =>
                setConditions((prev) => [
                  ...prev,
                  { attribute: '', operator: 'eq', values: [''] },
                ])
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
            >
              <Plus className="size-3.5" />
              {t('addCondition')}
            </button>
          </div>
          {conditions.map((c, idx) => (
            <div key={idx} className="grid grid-cols-12 items-center gap-2">
              <input
                className="ff-input col-span-4 font-mono text-xs"
                value={c.attribute}
                onChange={(e) =>
                  setConditions((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, attribute: e.target.value } : item,
                    ),
                  )
                }
                placeholder="attribute"
              />
              <div className="col-span-3">
                <AppSelect
                  value={c.operator}
                  onValueChange={(v) =>
                    setConditions((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, operator: v } : item,
                      ),
                    )
                  }
                  options={OPERATORS.map((op) => ({ value: op, label: op }))}
                />
              </div>
              <input
                className="ff-input col-span-4 font-mono text-xs"
                value={(c.values ?? []).join(', ')}
                onChange={(e) =>
                  setConditions((prev) =>
                    prev.map((item, i) =>
                      i === idx
                        ? {
                            ...item,
                            values: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          }
                        : item,
                    ),
                  )
                }
                placeholder="val1, val2"
              />
              <button
                type="button"
                onClick={() =>
                  setConditions((prev) => prev.filter((_, i) => i !== idx))
                }
                className="col-span-1 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('includedSubjects')}
          </label>
          <input
            className="ff-input font-mono text-xs"
            value={includedText}
            onChange={(e) => setIncludedText(e.target.value)}
            placeholder="merchant-pilot-01"
          />
        </div>
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('excludedSubjects')}
          </label>
          <input
            className="ff-input font-mono text-xs"
            value={excludedText}
            onChange={(e) => setExcludedText(e.target.value)}
            placeholder="merchant-legacy-99"
          />
        </div>
      </div>
    </Drawer>
  )
}
