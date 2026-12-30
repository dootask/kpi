import { useEffect, useState } from 'react'
import {
  ChevronRight,
  ClipboardList,
  Edit3,
  Milestone,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { clientHubApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  ClientRequestKind,
  ProjectTemplateRecord,
  TemplateCategory,
  TemplateMilestoneItem,
  TemplateRequestItem,
} from '@/lib/types'
import { ACCENT_PRESETS } from '@/lib/utils'
import { AppSelect } from './AppSelect'
import { Drawer } from './Drawer'

function TemplateFormDrawer({
  open,
  template,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  template: ProjectTemplateRecord | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t } = useI18n()
  const displayTpl = useFrozenSnapshot(template, open)
  const isEdit = Boolean(displayTpl)

  const [name, setName] = useState('')
  const [category, setCategory] = useState<TemplateCategory>('custom')
  const [description, setDescription] = useState('')
  const [accentColor, setAccentColor] = useState('#2A74E8')
  const [welcomeMessage, setWelcomeMessage] = useState('')
  const [milestones, setMilestones] = useState<TemplateMilestoneItem[]>([])
  const [requests, setRequests] = useState<TemplateRequestItem[]>([])
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (template) {
      setName(template.name)
      setCategory(template.category || 'custom')
      setDescription(template.description)
      setAccentColor(template.accentColor || '#2A74E8')
      setWelcomeMessage(template.welcomeMessage)
      setMilestones(
        template.milestones.length > 0
          ? template.milestones.map((m) => ({ ...m }))
          : [{ title: '', description: '', offsetDays: 7 }],
      )
      setRequests(
        template.requests.map((r) => ({ ...r })),
      )
    } else {
      setName('')
      setCategory('custom')
      setDescription('')
      setAccentColor('#2A74E8')
      setWelcomeMessage('')
      setMilestones([
        { title: '', description: '', offsetDays: 7 },
        { title: '', description: '', offsetDays: 21 },
      ])
      setRequests([
        {
          title: '',
          description: '',
          kind: 'file_upload',
          required: true,
          offsetDays: 3,
        },
      ])
    }
  }, [open, template])

  const categoryOptions = [
    { value: 'software', label: t('tplCat.software') },
    { value: 'brand', label: t('tplCat.brand') },
    { value: 'consulting', label: t('tplCat.consulting') },
    { value: 'event', label: t('tplCat.event') },
    { value: 'custom', label: t('tplCat.custom') },
  ]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    try {
      const payload = {
        name: name.trim(),
        category,
        description: description.trim(),
        accentColor,
        welcomeMessage: welcomeMessage.trim(),
        milestones: milestones
          .filter((m) => m.title.trim() !== '')
          .map((m) => ({
            title: m.title.trim(),
            description: m.description.trim(),
            offsetDays: Math.max(0, Number(m.offsetDays) || 0),
          })),
        requests: requests
          .filter((r) => r.title.trim() !== '')
          .map((r) => ({
            title: r.title.trim(),
            description: r.description.trim(),
            kind: r.kind,
            required: r.required,
            offsetDays: Math.max(0, Number(r.offsetDays) || 0),
          })),
      }
      if (template) {
        await clientHubApi.updateTemplate(template.id, payload)
      } else {
        await clientHubApi.createTemplate(payload)
      }
      showToast(t('templateSaved'), 'success')
      onSaved()
      onOpenChange(false)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('editTemplate') : t('newTemplate')}
      sizeClassName="md:max-w-xl"
      zIndexClassName="z-[60]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg px-3.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="ch-template-form"
            disabled={submitting}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form id="ch-template-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldTemplateName')} <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            type="text"
            data-testid="template-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('fieldTemplateNamePh')}
            className="ch-input"
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldTemplateCategory')}
            </label>
            <AppSelect
              value={category}
              onValueChange={(v) => setCategory(v as TemplateCategory)}
              options={categoryOptions}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldAccentColor')}
            </label>
            <div className="flex h-8 pointer-coarse:h-10 items-center gap-2.5">
              {ACCENT_PRESETS.map((color) => {
                const active = accentColor.toLowerCase() === color.toLowerCase()
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setAccentColor(color)}
                    aria-label={color}
                    className={`h-6 w-6 rounded-full transition-transform ${
                      active
                        ? 'scale-105 ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                )
              })}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldTemplateDesc')}
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('fieldTemplateDescPh')}
            className="ch-textarea"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldWelcomeMessage')}
          </label>
          <textarea
            rows={2}
            value={welcomeMessage}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            placeholder={t('fieldWelcomeMessagePh')}
            className="ch-textarea"
          />
        </div>

        {/* Preset Milestones */}
        <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-2)]">
              {t('templateMilestonesLabel')}
            </span>
            <button
              type="button"
              onClick={() =>
                setMilestones((prev) => [
                  ...prev,
                  {
                    title: '',
                    description: '',
                    offsetDays: (prev.length + 1) * 7,
                  },
                ])
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('addTemplateMilestone')}</span>
            </button>
          </div>
          <div className="space-y-2">
            {milestones.map((m, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={m.title}
                    onChange={(e) =>
                      setMilestones((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={t('milestoneTitlePh')}
                    className="ch-input flex-1"
                  />
                  <div className="flex w-24 shrink-0 items-center gap-1">
                    <span className="text-[11px] text-[var(--text-3)]">+</span>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={m.offsetDays}
                      onChange={(e) =>
                        setMilestones((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, offsetDays: Number(e.target.value) }
                              : item,
                          ),
                        )
                      }
                      aria-label={t('offsetDaysLabel')}
                      className="ch-input tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setMilestones((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <input
                  type="text"
                  value={m.description}
                  onChange={(e) =>
                    setMilestones((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? { ...item, description: e.target.value }
                          : item,
                      ),
                    )
                  }
                  placeholder={t('milestoneDescPh')}
                  className="ch-input"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Preset Client Requests */}
        <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-2)]">
              {t('templateRequestsLabel')}
            </span>
            <button
              type="button"
              onClick={() =>
                setRequests((prev) => [
                  ...prev,
                  {
                    title: '',
                    description: '',
                    kind: 'file_upload',
                    required: true,
                    offsetDays: (prev.length + 1) * 5,
                  },
                ])
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('addTemplateRequest')}</span>
            </button>
          </div>
          <div className="space-y-2">
            {requests.map((r, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={r.title}
                    onChange={(e) =>
                      setRequests((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item,
                        ),
                      )
                    }
                    placeholder={t('requestTitlePh')}
                    className="ch-input flex-1"
                  />
                  <div className="w-36 shrink-0">
                    <AppSelect
                      value={r.kind}
                      onValueChange={(v) =>
                        setRequests((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, kind: v as ClientRequestKind }
                              : item,
                          ),
                        )
                      }
                      options={[
                        { value: 'file_upload', label: t('reqKind.file_upload') },
                        { value: 'confirm_only', label: t('reqKind.confirm_only') },
                      ]}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setRequests((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={r.description}
                    onChange={(e) =>
                      setRequests((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, description: e.target.value }
                            : item,
                        ),
                      )
                    }
                    placeholder={t('requestDescPh')}
                    className="ch-input flex-1"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-2)]">
                    <input
                      type="checkbox"
                      checked={r.required}
                      onChange={(e) =>
                        setRequests((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, required: e.target.checked }
                              : item,
                          ),
                        )
                      }
                      className="h-3.5 w-3.5 rounded accent-[var(--brand)]"
                    />
                    <span>{t('requestRequired')}</span>
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      </form>
    </Drawer>
  )
}

export function TemplateLibraryDrawer({
  open,
  templates,
  onOpenChange,
  onUseTemplate,
  onTemplatesChanged,
}: {
  open: boolean
  templates: ProjectTemplateRecord[]
  onOpenChange: (open: boolean) => void
  onUseTemplate: (tpl: ProjectTemplateRecord) => void
  onTemplatesChanged: () => void
}) {
  const { t } = useI18n()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editingTpl, setEditingTpl] = useState<ProjectTemplateRecord | null>(
    null,
  )

  async function handleDelete(tpl: ProjectTemplateRecord) {
    const ok = await confirmAction({
      title: t('confirmDeleteTemplateTitle'),
      message: t('confirmDeleteTemplateMsg', { name: tpl.name }),
      confirmText: t('delete'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await clientHubApi.deleteTemplate(tpl.id)
      showToast(t('templateDeleted'), 'success')
      onTemplatesChanged()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    }
  }

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        title={t('templateLibraryTitle')}
        description={t('templateLibraryDesc')}
        sizeClassName="md:max-w-2xl"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs text-[var(--text-3)] tabular-nums">
              {t('templatesTotalCount', { n: templates.length })}
            </span>
            <button
              type="button"
              data-testid="new-template-btn"
              onClick={() => {
                setEditingTpl(null)
                setFormOpen(true)
              }}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('newTemplate')}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          {templates.map((tpl) => {
            const expanded = expandedId === tpl.id
            return (
              <div
                key={tpl.id}
                data-testid={`template-item-${tpl.id}`}
                className="overflow-hidden rounded-xl bg-[var(--block-2)]"
              >
                <div className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: tpl.accentColor }}
                        />
                        <h3 className="text-[14px] font-semibold text-[var(--text)]">
                          {tpl.name}
                        </h3>
                        <span
                          className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium ${
                            tpl.isBuiltin
                              ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                              : 'bg-[var(--violet-soft)] text-[var(--violet-text)]'
                          }`}
                        >
                          {tpl.isBuiltin
                            ? t('templateBuiltin')
                            : t('templateCustom')}
                        </span>
                      </div>
                      {tpl.description && (
                        <p className="text-xs leading-relaxed text-[var(--text-2)]">
                          {tpl.description}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs text-[var(--text-3)]">
                        <span className="inline-flex items-center gap-1">
                          <Milestone className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                          <span>
                            {t('templateMilestonesCount', {
                              n: tpl.milestones.length,
                            })}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <ClipboardList className="h-3.5 w-3.5 text-[var(--info-text)]" />
                          <span>
                            {t('templateRequestsCount', {
                              n: tpl.requests.length,
                            })}
                          </span>
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`use-template-${tpl.id}`}
                        onClick={() => {
                          onOpenChange(false)
                          onUseTemplate(tpl)
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{t('useTemplate')}</span>
                      </button>
                      {!tpl.isBuiltin && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTpl(tpl)
                              setFormOpen(true)
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
                            title={t('edit')}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(tpl)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                            title={t('delete')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Disclosure toggle (single-surface, no divider line) */}
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setExpandedId((prev) => (prev === tpl.id ? null : tpl.id))
                    }
                    className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-[var(--text-2)] transition-colors hover:text-[var(--text)]"
                  >
                    <ChevronRight
                      className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
                    />
                    <span>
                      {expanded ? t('collapseTemplate') : t('previewTemplate')}
                    </span>
                  </button>
                </div>

                <div
                  className="grid transition-[grid-template-rows] duration-200"
                  style={{ gridTemplateRows: expanded ? '1fr' : '0fr' }}
                >
                  <div className="min-h-0 overflow-hidden">
                    <div className="space-y-3 bg-black/[0.025] px-4 py-3.5 dark:bg-white/[0.03]">
                      {tpl.welcomeMessage && (
                        <div className="text-xs leading-relaxed text-[var(--text-2)]">
                          <span className="font-medium text-[var(--text)]">
                            {t('fieldWelcomeMessage')}：
                          </span>
                          {tpl.welcomeMessage}
                        </div>
                      )}

                      {tpl.milestones.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">
                            {t('templateMilestonesLabel')}
                          </div>
                          <div className="space-y-1">
                            {tpl.milestones.map((m, idx) => (
                              <div
                                key={idx}
                                className="flex items-start justify-between gap-2 text-xs"
                              >
                                <span className="text-[var(--text)]">
                                  {idx + 1}. {m.title}
                                </span>
                                <span className="shrink-0 tabular-nums text-[var(--text-3)]">
                                  {t('templateOffsetDays', { d: m.offsetDays })}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {tpl.requests.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">
                            {t('templateRequestsLabel')}
                          </div>
                          <div className="space-y-1">
                            {tpl.requests.map((r, idx) => (
                              <div
                                key={idx}
                                className="flex items-start justify-between gap-2 text-xs"
                              >
                                <span className="text-[var(--text)]">
                                  {idx + 1}. {r.title}
                                </span>
                                <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                                  {t(`reqKind.${r.kind}`)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </Drawer>

      <TemplateFormDrawer
        open={formOpen}
        template={editingTpl}
        onOpenChange={setFormOpen}
        onSaved={onTemplatesChanged}
      />
    </>
  )
}
