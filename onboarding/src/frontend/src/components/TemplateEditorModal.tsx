import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react'
import { AppSelect } from '@/components/ui/AppSelect'
import { createTemplateApi, updateTemplateApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { type MessageKey, useLocale } from '@/lib/i18n'
import {
  OFFBOARDING_STAGES,
  ONBOARDING_STAGES,
  OWNER_ROLES,
  type OwnerRole,
  type ProcessStage,
  type ProcessTemplate,
  type ProcessType,
} from '@/lib/types'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

interface DraftItem {
  key: string
  stage: ProcessStage
  title: string
  description: string
  ownerRole: OwnerRole
  mandatory: boolean
  dueOffsetDays: number
  resourceLabel: string
  resourceUrl: string
}

interface TemplateEditorModalProps {
  open: boolean
  editingTemplate: ProcessTemplate | null
  onClose: () => void
  onSaved: () => void
}

let draftSeq = 1
function nextKey(): string {
  draftSeq += 1
  return `draft_${draftSeq}`
}

export function TemplateEditorModal({
  open,
  editingTemplate,
  onClose,
  onSaved,
}: TemplateEditorModalProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const frozenEditingRef = useRef<ProcessTemplate | null>(null)
  if (editingTemplate) frozenEditingRef.current = editingTemplate
  const activeEditing = open ? editingTemplate : frozenEditingRef.current

  const [name, setName] = useState('')
  const [processType, setProcessType] = useState<ProcessType>('onboarding')
  const [departmentName, setDepartmentName] = useState('')
  const [description, setDescription] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [items, setItems] = useState<Array<DraftItem>>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editingTemplate) {
      setName(editingTemplate.name)
      setProcessType(editingTemplate.processType)
      setDepartmentName(editingTemplate.departmentName)
      setDescription(editingTemplate.description)
      setIsDefault(editingTemplate.isDefault)
      setItems(
        editingTemplate.items.map((it) => ({
          key: it.id || nextKey(),
          stage: it.stage,
          title: it.title,
          description: it.description,
          ownerRole: it.ownerRole,
          mandatory: it.mandatory,
          dueOffsetDays: it.dueOffsetDays,
          resourceLabel: it.resourceLabel,
          resourceUrl: it.resourceUrl,
        })),
      )
    } else {
      setName('')
      setProcessType('onboarding')
      setDepartmentName('')
      setDescription('')
      setIsDefault(false)
      setItems([
        {
          key: nextKey(),
          stage: 'day_1',
          title: '',
          description: '',
          ownerRole: 'hr',
          mandatory: true,
          dueOffsetDays: 0,
          resourceLabel: '',
          resourceUrl: '',
        },
      ])
    }
  }, [open, editingTemplate])

  if (!rendered) return null

  const stageOptions: Array<ProcessStage> =
    processType === 'offboarding' ? OFFBOARDING_STAGES : ONBOARDING_STAGES

  function handleTypeSwitch(next: ProcessType) {
    setProcessType(next)
    const fallbackStage: ProcessStage =
      next === 'offboarding' ? 'work_handover' : 'day_1'
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        stage: fallbackStage,
      })),
    )
  }

  function addRow() {
    setItems((prev) => [
      ...prev,
      {
        key: nextKey(),
        stage: processType === 'offboarding' ? 'asset_recovery' : 'week_1',
        title: '',
        description: '',
        ownerRole: 'hr',
        mandatory: processType === 'offboarding',
        dueOffsetDays: 0,
        resourceLabel: '',
        resourceUrl: '',
      },
    ])
  }

  function updateRow(key: string, patch: Partial<DraftItem>) {
    setItems((prev) =>
      prev.map((it) => (it.key === key ? { ...it, ...patch } : it)),
    )
  }

  function removeRow(key: string) {
    setItems((prev) => prev.filter((it) => it.key !== key))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    const validItems = items
      .filter((it) => it.title.trim() !== '')
      .map((it, idx) => ({
        stage: it.stage,
        title: it.title.trim(),
        description: it.description.trim(),
        ownerRole: it.ownerRole,
        mandatory: it.mandatory,
        dueOffsetDays: Number(it.dueOffsetDays) || 0,
        resourceLabel: it.resourceLabel.trim(),
        resourceUrl: it.resourceUrl.trim(),
        sortOrder: idx + 1,
      }))

    setSaving(true)
    try {
      if (activeEditing) {
        await updateTemplateApi(activeEditing.id, {
          name: name.trim(),
          departmentName: departmentName.trim(),
          description: description.trim(),
          isDefault,
          items: validItems,
        })
      } else {
        await createTemplateApi({
          name: name.trim(),
          processType,
          departmentName: departmentName.trim(),
          description: description.trim(),
          isDefault,
          items: validItems,
        })
      }
      void showToast('success', t('toastSaved'))
      onSaved()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-state={state}
        onClick={onClose}
        className="ob-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="ob-drawer-panel relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="ob-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] ob-hover-fill"
          >
            <ArrowLeft className="h-4 w-4 md:hidden" />
            <X className="hidden h-4 w-4 md:block" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[var(--text)]">
            {activeEditing ? t('modalTplEditTitle') : t('modalTplCreateTitle')}
          </h2>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('tplNameLabel')}
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('tplNamePlaceholder')}
                className="ob-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('tplTypeLabel')}
              </label>
              <AppSelect
                disabled={Boolean(activeEditing)}
                value={processType}
                onValueChange={(v) => handleTypeSwitch(v as ProcessType)}
                options={[
                  { value: 'onboarding', label: t('type_onboarding') },
                  { value: 'offboarding', label: t('type_offboarding') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t('departmentLabel')}
              </label>
              <input
                type="text"
                value={departmentName}
                onChange={(e) => setDepartmentName(e.target.value)}
                placeholder={t('departmentPlaceholder')}
                className="ob-input"
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-2)]">
                <input
                  type="checkbox"
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="h-4 w-4 rounded accent-[var(--brand)]"
                />
                <span>{t('templateDefaultBadge')}</span>
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {t('tplDescLabel')}
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              className="ob-textarea"
            />
          </div>

          {/* 清单项编辑器 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--text)]">
                {t('tplItemsLabel')} ({items.length})
              </span>
              <button
                type="button"
                onClick={addRow}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t('addTplItem')}</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {items.map((it) => (
                <div
                  key={it.key}
                  className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={it.title}
                      onChange={(e) =>
                        updateRow(it.key, { title: e.target.value })
                      }
                      placeholder={t('itemTitlePlaceholder')}
                      className="ob-input flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => removeRow(it.key)}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <AppSelect
                      value={it.stage}
                      onValueChange={(v) =>
                        updateRow(it.key, { stage: v as ProcessStage })
                      }
                      options={stageOptions.map((st) => ({
                        value: st,
                        label: t(`stage_${st}` as MessageKey),
                      }))}
                    />
                    <AppSelect
                      value={it.ownerRole}
                      onValueChange={(v) =>
                        updateRow(it.key, { ownerRole: v as OwnerRole })
                      }
                      options={OWNER_ROLES.map((r) => ({
                        value: r,
                        label: t(`role_${r}` as MessageKey),
                      }))}
                    />
                    <input
                      type="number"
                      value={it.dueOffsetDays}
                      onChange={(e) =>
                        updateRow(it.key, {
                          dueOffsetDays: Number(e.target.value) || 0,
                        })
                      }
                      placeholder={t('offsetDaysLabel')}
                      title={t('offsetDaysLabel')}
                      className="ob-input"
                    />
                    <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] md:h-8">
                      <input
                        type="checkbox"
                        checked={it.mandatory}
                        onChange={(e) =>
                          updateRow(it.key, { mandatory: e.target.checked })
                        }
                        className="h-4 w-4 rounded accent-[var(--brand)]"
                      />
                      <span className="truncate">{t('mandatoryTag')}</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={it.resourceLabel}
                      onChange={(e) =>
                        updateRow(it.key, { resourceLabel: e.target.value })
                      }
                      placeholder={t('resourceLabelPlaceholder')}
                      className="ob-input"
                    />
                    <input
                      type="text"
                      value={it.resourceUrl}
                      onChange={(e) =>
                        updateRow(it.key, { resourceUrl: e.target.value })
                      }
                      placeholder={t('resourceUrlPlaceholder')}
                      className="ob-input"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center whitespace-nowrap rounded-full bg-[var(--fill)] px-4 text-xs font-medium text-[var(--text-2)] ob-hover-fill md:h-8"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="inline-flex h-10 items-center whitespace-nowrap rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground transition ob-hover-primary disabled:opacity-50 md:h-8"
            >
              {saving ? t('saving') : t('save')}
            </button>
          </div>
        </form>
      </aside>
    </div>
  )
}
