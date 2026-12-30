import { useEffect, useState } from 'react'
import {
  Bell,
  Check,
  Globe,
  Link2,
  MapPin,
  MessageSquare,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { OrganizerPicker } from '@/components/OrganizerPicker'
import { createEvent, updateEvent } from '@/lib/api'
import { pickHostGroup, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import {
  COVER_COLOR_PRESETS,
  type AuthUser,
  type CustomFieldDef,
  type CustomFieldType,
  type EventRecord,
  type EventSessionInput,
  type EventStatus,
  type EventType,
  type EventVisibility,
  type TicketTypeInput,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface EventFormDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingEvent: EventRecord | null
  currentUser: AuthUser | null
  onSaved: (event: EventRecord, promotedCount: number) => void
}

interface FormState {
  title: string
  slug: string
  eventType: EventType
  status: EventStatus
  visibility: EventVisibility
  startTime: string
  endTime: string
  location: string
  onlineUrl: string
  coverColor: string
  coverImage: string
  organizerUserid: number
  organizerName: string
  organizerAvatar: string
  capacity: string
  enableWaitlist: boolean
  requireApproval: boolean
  description: string
  customFields: Array<CustomFieldDef>
  ticketTypes: Array<TicketTypeInput>
  sessions: Array<EventSessionInput>
  reminderHours: string
  reminderDialogId: number
  reminderDialogName: string
  enableFeedback: boolean
  enableCertificate: boolean
  certificateIssuer: string
}

function defaultStartEnd(): { start: string; end: string } {
  const now = new Date()
  const nextDay = new Date(now.getTime() + 86400_000)
  const y = nextDay.getFullYear()
  const m = String(nextDay.getMonth() + 1).padStart(2, '0')
  const d = String(nextDay.getDate()).padStart(2, '0')
  return { start: `${y}-${m}-${d}T14:00`, end: `${y}-${m}-${d}T17:00` }
}

function buildInitialState(
  ev: EventRecord | null,
  currentUser: AuthUser | null,
): FormState {
  if (ev) {
    return {
      title: ev.title,
      slug: ev.slug,
      eventType: ev.eventType,
      status: ev.status,
      visibility: ev.visibility,
      startTime: ev.startTime.slice(0, 16),
      endTime: ev.endTime.slice(0, 16),
      location: ev.location,
      onlineUrl: ev.onlineUrl,
      coverColor: ev.coverColor || '#347D1A',
      coverImage: ev.coverImage,
      organizerUserid: ev.organizerUserid,
      organizerName: ev.organizerName,
      organizerAvatar: ev.organizerAvatar,
      capacity: String(ev.capacity),
      enableWaitlist: ev.enableWaitlist,
      requireApproval: ev.requireApproval,
      description: ev.description,
      customFields: ev.customFields.map((f) => ({
        ...f,
        options: [...f.options],
      })),
      ticketTypes: (ev.ticketTypes ?? []).map((tt) => ({
        id: tt.id,
        name: tt.name,
        priceLabel: tt.priceLabel,
        benefits: tt.benefits,
        color: tt.color || '#347D1A',
        capacity: tt.capacity,
        isActive: tt.isActive,
        sortOrder: tt.sortOrder,
      })),
      sessions: (ev.sessions ?? []).map((s) => ({
        id: s.id,
        title: s.title,
        timeRange: s.timeRange,
        roomOrLink: s.roomOrLink,
        speaker: s.speaker,
        description: s.description,
        capacity: s.capacity,
        sortOrder: s.sortOrder,
      })),
      reminderHours: String(ev.reminderHours ?? 0),
      reminderDialogId: ev.reminderDialogId ?? 0,
      reminderDialogName: ev.reminderDialogName ?? '',
      enableFeedback: ev.enableFeedback ?? true,
      enableCertificate: ev.enableCertificate ?? true,
      certificateIssuer: ev.certificateIssuer ?? '',
    }
  }
  const { start, end } = defaultStartEnd()
  return {
    title: '',
    slug: '',
    eventType: 'salon',
    status: 'published',
    visibility: 'both',
    startTime: start,
    endTime: end,
    location: '',
    onlineUrl: '',
    coverColor: '#347D1A',
    coverImage: '',
    organizerUserid: currentUser?.userid ?? 0,
    organizerName: currentUser?.nickname ?? '',
    organizerAvatar: currentUser?.avatar ?? '',
    capacity: '50',
    enableWaitlist: true,
    requireApproval: false,
    description: '',
    customFields: [],
    ticketTypes: [],
    sessions: [],
    reminderHours: '2',
    reminderDialogId: 0,
    reminderDialogName: '',
    enableFeedback: true,
    enableCertificate: true,
    certificateIssuer: '',
  }
}

export function EventFormDrawer({
  open,
  onOpenChange,
  editingEvent,
  currentUser,
  onSaved,
}: EventFormDrawerProps) {
  const { t, locale } = useLocale()
  const displayEvent = useFrozenSnapshot(editingEvent, open)
  const isEditing = Boolean(displayEvent)

  const [form, setForm] = useState<FormState>(() =>
    buildInitialState(editingEvent, currentUser),
  )
  const [submitting, setSubmitting] = useState(false)
  const [manualGroupInput, setManualGroupInput] = useState(false)

  useEffect(() => {
    if (open) {
      setForm(buildInitialState(editingEvent, currentUser))
      setManualGroupInput(false)
    }
  }, [open, editingEvent, currentUser])

  const typeOptions = [
    { value: 'salon', label: t('type_salon') },
    { value: 'team_building', label: t('type_team_building') },
    { value: 'training', label: t('type_training') },
    { value: 'launch', label: t('type_launch') },
    { value: 'seminar', label: t('type_seminar') },
  ]

  const statusOptions = [
    { value: 'draft', label: t('status_draft') },
    { value: 'published', label: t('status_published') },
    { value: 'ongoing', label: t('status_ongoing') },
    { value: 'ended', label: t('status_ended') },
    { value: 'cancelled', label: t('status_cancelled') },
  ]

  const visOptions = [
    { value: 'both', label: t('vis_both') },
    { value: 'public', label: t('vis_public') },
    { value: 'internal', label: t('vis_internal') },
  ]

  const reminderOptions = [
    { value: '0', label: t('reminderOff') },
    { value: '1', label: t('reminderLead1h') },
    { value: '2', label: t('reminderLead2h') },
    { value: '24', label: t('reminderLead24h') },
    { value: '48', label: t('reminderLead48h') },
  ]

  const cfTypeOptions: Array<{ value: CustomFieldType; label: string }> = [
    { value: 'text', label: t('cfType_text') },
    { value: 'single_select', label: t('cfType_single_select') },
    { value: 'multi_select', label: t('cfType_multi_select') },
    { value: 'phone', label: t('cfType_phone') },
    { value: 'email', label: t('cfType_email') },
    { value: 'company', label: t('cfType_company') },
    { value: 'notes', label: t('cfType_notes') },
  ]

  function addTicketType() {
    const colorIdx = form.ticketTypes.length % COVER_COLOR_PRESETS.length
    setForm((prev) => ({
      ...prev,
      ticketTypes: [
        ...prev.ticketTypes,
        {
          id: '',
          name: '',
          priceLabel: locale === 'zh' ? '免费' : 'Free',
          benefits: '',
          color: COVER_COLOR_PRESETS[colorIdx].hex,
          capacity: 30,
          isActive: true,
        },
      ],
    }))
  }

  function updateTicketType(idx: number, patch: Partial<TicketTypeInput>) {
    setForm((prev) => {
      const next = [...prev.ticketTypes]
      next[idx] = { ...next[idx], ...patch }
      return { ...prev, ticketTypes: next }
    })
  }

  function removeTicketType(idx: number) {
    setForm((prev) => ({
      ...prev,
      ticketTypes: prev.ticketTypes.filter((_, i) => i !== idx),
    }))
  }

  function addSession() {
    setForm((prev) => ({
      ...prev,
      sessions: [
        ...prev.sessions,
        {
          id: '',
          title: '',
          timeRange: '',
          roomOrLink: '',
          speaker: '',
          description: '',
          capacity: 0,
        },
      ],
    }))
  }

  function updateSession(idx: number, patch: Partial<EventSessionInput>) {
    setForm((prev) => {
      const next = [...prev.sessions]
      next[idx] = { ...next[idx], ...patch }
      return { ...prev, sessions: next }
    })
  }

  function removeSession(idx: number) {
    setForm((prev) => ({
      ...prev,
      sessions: prev.sessions.filter((_, i) => i !== idx),
    }))
  }

  function addCustomField() {
    const id = `cf_${Date.now().toString(36)}`
    setForm((prev) => ({
      ...prev,
      customFields: [
        ...prev.customFields,
        {
          id,
          label: '',
          type: 'text',
          required: false,
          placeholder: '',
          options: [],
        },
      ],
    }))
  }

  function updateCustomField(idx: number, patch: Partial<CustomFieldDef>) {
    setForm((prev) => {
      const next = [...prev.customFields]
      next[idx] = { ...next[idx], ...patch }
      return { ...prev, customFields: next }
    })
  }

  function removeCustomField(idx: number) {
    setForm((prev) => ({
      ...prev,
      customFields: prev.customFields.filter((_, i) => i !== idx),
    }))
  }

  async function handlePickReminderGroup() {
    const res = await pickHostGroup({
      selected: form.reminderDialogId > 0 ? [form.reminderDialogId] : [],
      title: t('reminderGroupPick'),
    })
    if (res.status === 'picked') {
      setForm((p) => ({
        ...p,
        reminderDialogId: res.group.dialogId,
        reminderDialogName: res.group.name,
      }))
    } else if (res.status === 'standalone') {
      setManualGroupInput(true)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) {
      void showToast(
        'warning',
        locale === 'zh' ? '请填写活动标题' : 'Please enter event title',
      )
      return
    }
    if (!form.startTime || !form.endTime) {
      void showToast(
        'warning',
        locale === 'zh' ? '请填写开始与结束时间' : 'Please set start and end time',
      )
      return
    }
    if (form.endTime < form.startTime) {
      void showToast(
        'warning',
        locale === 'zh'
          ? '结束时间不能早于开始时间'
          : 'End time must be after start time',
      )
      return
    }

    const cleanedFields = form.customFields
      .map((f) => ({
        ...f,
        label: f.label.trim(),
        placeholder: f.placeholder.trim(),
        options: f.options.map((o) => o.trim()).filter(Boolean),
      }))
      .filter((f) => f.label !== '')

    const cleanedTickets = form.ticketTypes
      .map((tt, idx) => ({
        ...tt,
        name: tt.name.trim(),
        priceLabel: tt.priceLabel.trim() || (locale === 'zh' ? '免费' : 'Free'),
        benefits: tt.benefits.trim(),
        capacity: Math.max(0, Number(tt.capacity) || 0),
        sortOrder: idx,
      }))
      .filter((tt) => tt.name !== '')

    const cleanedSessions = form.sessions
      .map((s, idx) => ({
        ...s,
        title: s.title.trim(),
        timeRange: s.timeRange.trim(),
        roomOrLink: s.roomOrLink.trim(),
        speaker: s.speaker.trim(),
        description: s.description.trim(),
        capacity: Math.max(0, Number(s.capacity) || 0),
        sortOrder: idx,
      }))
      .filter((s) => s.title !== '')

    const capNum = Math.max(0, Number.parseInt(form.capacity || '0', 10) || 0)
    const reminderHoursNum = Math.max(
      0,
      Number.parseInt(form.reminderHours || '0', 10) || 0,
    )

    const payload = {
      title: form.title.trim(),
      slug: form.slug.trim(),
      description: form.description.trim(),
      eventType: form.eventType,
      status: form.status,
      startTime: form.startTime,
      endTime: form.endTime,
      location: form.location.trim(),
      onlineUrl: form.onlineUrl.trim(),
      coverColor: form.coverColor,
      coverImage: form.coverImage.trim(),
      organizerUserid: form.organizerUserid,
      organizerName: form.organizerName.trim(),
      organizerAvatar: form.organizerAvatar.trim(),
      capacity: capNum,
      enableWaitlist: form.enableWaitlist,
      requireApproval: form.requireApproval,
      visibility: form.visibility,
      customFields: cleanedFields,
      ticketTypes: cleanedTickets,
      sessions: cleanedSessions,
      reminderHours: reminderHoursNum,
      reminderDialogId: form.reminderDialogId,
      reminderDialogName: form.reminderDialogName.trim(),
      enableFeedback: form.enableFeedback,
      enableCertificate: form.enableCertificate,
      certificateIssuer: form.certificateIssuer.trim(),
    }

    setSubmitting(true)
    try {
      if (editingEvent) {
        const res = await updateEvent(editingEvent.id, payload)
        onSaved(res.event, res.promotedCount)
        onOpenChange(false)
      } else {
        const res = await createEvent(payload)
        onSaved(res.event, 0)
        onOpenChange(false)
      }
    } catch (err) {
      void showToast(
        'error',
        err instanceof Error ? err.message : '保存失败',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? t('editEvent') : t('createEvent')}
      description={
        isEditing && displayEvent ? displayEvent.title : undefined
      }
      sizeClassName="md:max-w-[660px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg px-4 text-sm font-medium text-[var(--text-2)] transition-colors bg-[var(--fill)] ev-hover-fill disabled:opacity-50"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="ev-event-form"
            disabled={submitting}
            className="inline-flex h-8 pointer-coarse:h-10 min-w-[84px] items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-sm font-medium text-white transition-colors ev-hover-primary disabled:opacity-60"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form
        id="ev-event-form"
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        {/* 标题 */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldTitle')} <span className="text-[var(--danger)]">*</span>
          </label>
          <input
            type="text"
            value={form.title}
            onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
            placeholder={t('fieldTitlePlaceholder')}
            className="ev-input"
          />
        </div>

        {/* 类型 / 状态 / 可见范围 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldType')}
            </label>
            <AppSelect
              value={form.eventType}
              onValueChange={(v) =>
                setForm((p) => ({ ...p, eventType: v as EventType }))
              }
              options={typeOptions}
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldStatus')}
            </label>
            <AppSelect
              value={form.status}
              onValueChange={(v) =>
                setForm((p) => ({ ...p, status: v as EventStatus }))
              }
              options={statusOptions}
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldVisibility')}
            </label>
            <AppSelect
              value={form.visibility}
              onValueChange={(v) =>
                setForm((p) => ({ ...p, visibility: v as EventVisibility }))
              }
              options={visOptions}
            />
          </div>
        </div>

        {/* 起止时间 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldStartTime')}{' '}
              <span className="text-[var(--danger)]">*</span>
            </label>
            <input
              type="datetime-local"
              value={form.startTime}
              onChange={(e) =>
                setForm((p) => ({ ...p, startTime: e.target.value }))
              }
              className="ev-input"
            />
          </div>
          <div className="space-y-1.5 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldEndTime')}{' '}
              <span className="text-[var(--danger)]">*</span>
            </label>
            <input
              type="datetime-local"
              value={form.endTime}
              onChange={(e) =>
                setForm((p) => ({ ...p, endTime: e.target.value }))
              }
              className="ev-input"
            />
          </div>
        </div>

        {/* 组织者（20px 头像共心对齐）+ 地点（16px 图标） */}
        <div className="space-y-3">
          <div className="space-y-1.5 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldOrganizer')}
            </label>
            <OrganizerPicker
              userid={form.organizerUserid}
              name={form.organizerName}
              avatar={form.organizerAvatar}
              onChange={(next) =>
                setForm((p) => ({
                  ...p,
                  organizerUserid: next.userid,
                  organizerName: next.name,
                  organizerAvatar: next.avatar,
                }))
              }
            />
          </div>

          <div className="space-y-1.5 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldLocation')}
            </label>
            <div
              data-slot="location-icon-input"
              className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]"
            >
              <MapPin
                data-slot="location-icon"
                className="h-4 w-4 shrink-0 text-[var(--text-3)]"
              />
              <input
                type="text"
                data-slot="location-input-text"
                value={form.location}
                onChange={(e) =>
                  setForm((p) => ({ ...p, location: e.target.value }))
                }
                placeholder={t('fieldLocationPlaceholder')}
                className="min-w-0 flex-1 bg-transparent text-[14px] pointer-coarse:text-[16px] text-[var(--text)] placeholder:text-[var(--text-3)] outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldOnlineUrl')}
              </label>
              <div className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]">
                <Link2 className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <input
                  type="url"
                  value={form.onlineUrl}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, onlineUrl: e.target.value }))
                  }
                  placeholder={t('fieldOnlineUrlPlaceholder')}
                  className="min-w-0 flex-1 bg-transparent text-[14px] pointer-coarse:text-[16px] text-[var(--text)] placeholder:text-[var(--text-3)] outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5 min-w-0">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldSlug')}
              </label>
              <div className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]">
                <Globe className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={form.slug}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, slug: e.target.value }))
                  }
                  placeholder={t('fieldSlugPlaceholder')}
                  className="min-w-0 flex-1 bg-transparent text-[14px] pointer-coarse:text-[16px] text-[var(--text)] placeholder:text-[var(--text-3)] outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 封面主题色 + 海报链接 */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldCoverColor')}
            </label>
            <div className="flex h-8 pointer-coarse:h-10 items-center gap-2.5">
              {COVER_COLOR_PRESETS.map((preset) => {
                const active =
                  form.coverColor.toLowerCase() === preset.hex.toLowerCase()
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    title={locale === 'zh' ? preset.labelZh : preset.labelEn}
                    onClick={() =>
                      setForm((p) => ({ ...p, coverColor: preset.hex }))
                    }
                    className={`relative inline-flex h-6 w-6 items-center justify-center rounded-full transition-transform ${
                      active
                        ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]'
                        : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  >
                    {active && <Check className="h-3.5 w-3.5 text-white" />}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldCoverImage')}
            </label>
            <input
              type="url"
              value={form.coverImage}
              onChange={(e) =>
                setForm((p) => ({ ...p, coverImage: e.target.value }))
              }
              placeholder={t('fieldCoverImagePlaceholder')}
              className="ev-input"
            />
          </div>
        </div>

        {/* 名额与报名策略 */}
        <div className="space-y-3 border-t border-[var(--separator)] pt-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldCapacity')}
              </label>
              <div className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]">
                <Users className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <input
                  type="number"
                  min={0}
                  value={form.capacity}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, capacity: e.target.value }))
                  }
                  className="min-w-0 flex-1 bg-transparent text-[14px] pointer-coarse:text-[16px] tabular-nums text-[var(--text)] outline-none"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() =>
                setForm((p) => ({ ...p, enableWaitlist: !p.enableWaitlist }))
              }
              className="flex w-full items-start gap-2.5 text-left text-[13px] leading-5 text-[var(--text)]"
            >
              <span className="flex h-5 shrink-0 items-center">
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                    form.enableWaitlist
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                      : 'border-[var(--text-4)] bg-transparent'
                  }`}
                >
                  {form.enableWaitlist && (
                    <Check className="h-3 w-3 stroke-[2.5]" />
                  )}
                </span>
              </span>
              <span>{t('fieldEnableWaitlist')}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setForm((p) => ({
                  ...p,
                  requireApproval: !p.requireApproval,
                }))
              }
              className="flex w-full items-start gap-2.5 text-left text-[13px] leading-5 text-[var(--text)]"
            >
              <span className="flex h-5 shrink-0 items-center">
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                    form.requireApproval
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                      : 'border-[var(--text-4)] bg-transparent'
                  }`}
                >
                  {form.requireApproval && (
                    <Check className="h-3 w-3 stroke-[2.5]" />
                  )}
                </span>
              </span>
              <span>{t('fieldRequireApproval')}</span>
            </button>
          </div>
        </div>

        {/* 多票种可视化维护 */}
        <div className="space-y-3 border-t border-[var(--separator)] pt-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-[var(--text)]">
                {t('ticketTypesTitle')}
              </h4>
              <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                {t('ticketTypesHint')}
              </p>
            </div>
            <button
              type="button"
              onClick={addTicketType}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('addTicketType')}</span>
            </button>
          </div>

          {form.ticketTypes.length > 0 && (
            <div className="space-y-2.5">
              {form.ticketTypes.map((tt, idx) => (
                <div
                  key={tt.id || `tt_${idx}`}
                  className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <input
                        type="text"
                        value={tt.name}
                        onChange={(e) =>
                          updateTicketType(idx, { name: e.target.value })
                        }
                        placeholder={t('ticketTypeName')}
                        className="ev-input"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        value={tt.priceLabel}
                        onChange={(e) =>
                          updateTicketType(idx, { priceLabel: e.target.value })
                        }
                        placeholder={t('ticketTypePrice')}
                        className="ev-input"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        min={0}
                        value={tt.capacity}
                        onChange={(e) =>
                          updateTicketType(idx, {
                            capacity: Math.max(
                              0,
                              Number.parseInt(e.target.value || '0', 10) || 0,
                            ),
                          })
                        }
                        placeholder={t('ticketTypeCapacity')}
                        className="ev-input tabular-nums"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-1.5 sm:col-span-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateTicketType(idx, { isActive: !tt.isActive })
                        }
                        className={`inline-flex h-7 items-center rounded-full px-2 text-[11px] font-medium transition-colors ${
                          tt.isActive
                            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                            : 'bg-[var(--fill)] text-[var(--text-3)]'
                        }`}
                      >
                        {tt.isActive
                          ? t('ticketTypeActive')
                          : t('ticketTypePaused')}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeTicketType(idx)}
                        aria-label="Remove ticket type"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={tt.benefits}
                      onChange={(e) =>
                        updateTicketType(idx, { benefits: e.target.value })
                      }
                      placeholder={t('ticketTypeBenefits')}
                      className="ev-input flex-1"
                    />
                    <div className="flex shrink-0 items-center gap-1.5">
                      {COVER_COLOR_PRESETS.map((preset) => {
                        const active =
                          tt.color.toLowerCase() === preset.hex.toLowerCase()
                        return (
                          <button
                            key={preset.hex}
                            type="button"
                            onClick={() =>
                              updateTicketType(idx, { color: preset.hex })
                            }
                            className={`h-5 w-5 rounded-full transition-transform ${
                              active
                                ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block-2)]'
                                : 'hover:scale-105'
                            }`}
                            style={{ backgroundColor: preset.hex }}
                          />
                        )
                      })}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 分会场 / 议程场次可视化维护 */}
        <div className="space-y-3 border-t border-[var(--separator)] pt-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-[var(--text)]">
                {t('sessionsTitle')}
              </h4>
              <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                {t('sessionsHint')}
              </p>
            </div>
            <button
              type="button"
              onClick={addSession}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('addSession')}</span>
            </button>
          </div>

          {form.sessions.length > 0 && (
            <div className="space-y-2.5">
              {form.sessions.map((ses, idx) => (
                <div
                  key={ses.id || `ses_${idx}`}
                  className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={ses.title}
                      onChange={(e) =>
                        updateSession(idx, { title: e.target.value })
                      }
                      placeholder={t('sessionTitlePlaceholder')}
                      className="ev-input flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => removeSession(idx)}
                      aria-label="Remove session"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <input
                      type="text"
                      value={ses.timeRange}
                      onChange={(e) =>
                        updateSession(idx, { timeRange: e.target.value })
                      }
                      placeholder={t('sessionTimePlaceholder')}
                      className="ev-input"
                    />
                    <input
                      type="text"
                      value={ses.roomOrLink}
                      onChange={(e) =>
                        updateSession(idx, { roomOrLink: e.target.value })
                      }
                      placeholder={t('sessionRoomPlaceholder')}
                      className="ev-input"
                    />
                    <input
                      type="text"
                      value={ses.speaker}
                      onChange={(e) =>
                        updateSession(idx, { speaker: e.target.value })
                      }
                      placeholder={t('sessionSpeakerPlaceholder')}
                      className="ev-input"
                    />
                    <input
                      type="number"
                      min={0}
                      value={ses.capacity}
                      onChange={(e) =>
                        updateSession(idx, {
                          capacity: Math.max(
                            0,
                            Number.parseInt(e.target.value || '0', 10) || 0,
                          ),
                        })
                      }
                      placeholder={t('sessionCapacityPlaceholder')}
                      className="ev-input tabular-nums"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 会前提醒与会后服务配置 */}
        <div className="space-y-3 border-t border-[var(--separator)] pt-4">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[var(--primary-text)]" />
            <h4 className="text-xs font-semibold text-[var(--text)]">
              {t('reminderConfigTitle')}
            </h4>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 min-w-0">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('reminderLeadLabel')}
              </label>
              <AppSelect
                value={form.reminderHours}
                onValueChange={(v) =>
                  setForm((p) => ({ ...p, reminderHours: v }))
                }
                options={reminderOptions}
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('reminderGroupLabel')}
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePickReminderGroup()}
                  className="inline-flex h-8 pointer-coarse:h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 text-left text-xs text-[var(--text)] transition-colors hover:border-[var(--input-border-hover)]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <MessageSquare className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                    <span className="truncate">
                      {form.reminderDialogId > 0
                        ? form.reminderDialogName ||
                          `群组 #${form.reminderDialogId}`
                        : t('reminderGroupEmpty')}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium text-[var(--primary-text)]">
                    {t('reminderGroupPick')}
                  </span>
                </button>
                {form.reminderDialogId > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setForm((p) => ({
                        ...p,
                        reminderDialogId: 0,
                        reminderDialogName: '',
                      }))
                    }
                    title={t('reminderGroupClear')}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {manualGroupInput && (
                <input
                  type="number"
                  min={0}
                  value={form.reminderDialogId || ''}
                  onChange={(e) => {
                    const id = Math.max(
                      0,
                      Number.parseInt(e.target.value || '0', 10) || 0,
                    )
                    setForm((p) => ({
                      ...p,
                      reminderDialogId: id,
                      reminderDialogName: id > 0 ? `群组 #${id}` : '',
                    }))
                  }}
                  placeholder={t('reminderGroupManualPlaceholder')}
                  className="ev-input mt-1.5 tabular-nums"
                />
              )}
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() =>
                setForm((p) => ({
                  ...p,
                  enableCertificate: !p.enableCertificate,
                }))
              }
              className="flex w-full items-start gap-2.5 text-left text-[13px] leading-5 text-[var(--text)]"
            >
              <span className="flex h-5 shrink-0 items-center">
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                    form.enableCertificate
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                      : 'border-[var(--text-4)] bg-transparent'
                  }`}
                >
                  {form.enableCertificate && (
                    <Check className="h-3 w-3 stroke-[2.5]" />
                  )}
                </span>
              </span>
              <span>{t('enableCertificateLabel')}</span>
            </button>

            {form.enableCertificate && (
              <div className="space-y-1.5 pl-6">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('certificateIssuerLabel')}
                </label>
                <input
                  type="text"
                  value={form.certificateIssuer}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      certificateIssuer: e.target.value,
                    }))
                  }
                  placeholder={t('certificateIssuerPlaceholder')}
                  className="ev-input"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                setForm((p) => ({ ...p, enableFeedback: !p.enableFeedback }))
              }
              className="flex w-full items-start gap-2.5 text-left text-[13px] leading-5 text-[var(--text)]"
            >
              <span className="flex h-5 shrink-0 items-center">
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                    form.enableFeedback
                      ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                      : 'border-[var(--text-4)] bg-transparent'
                  }`}
                >
                  {form.enableFeedback && (
                    <Check className="h-3 w-3 stroke-[2.5]" />
                  )}
                </span>
              </span>
              <span>{t('enableFeedbackLabel')}</span>
            </button>
          </div>
        </div>

        {/* 简介 */}
        <div className="space-y-1.5 border-t border-[var(--separator)] pt-4">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldDescription')}
          </label>
          <textarea
            rows={3}
            value={form.description}
            onChange={(e) =>
              setForm((p) => ({ ...p, description: e.target.value }))
            }
            placeholder={t('fieldDescriptionPlaceholder')}
            className="ev-textarea"
          />
        </div>

        {/* 自定义报名字段配置器 */}
        <div className="space-y-3 border-t border-[var(--separator)] pt-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-[var(--text)]">
                {t('customFieldsTitle')}
              </h4>
              <p className="mt-0.5 text-[11px] text-[var(--text-3)]">
                {t('customFieldsHint')}
              </p>
            </div>
            <button
              type="button"
              onClick={addCustomField}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('addCustomField')}</span>
            </button>
          </div>

          {form.customFields.length > 0 && (
            <div className="space-y-2.5">
              {form.customFields.map((field, idx) => {
                const needOptions =
                  field.type === 'single_select' ||
                  field.type === 'multi_select'
                return (
                  <div
                    key={field.id}
                    className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3"
                  >
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          value={field.label}
                          onChange={(e) =>
                            updateCustomField(idx, { label: e.target.value })
                          }
                          placeholder={t('customFieldLabel')}
                          className="ev-input"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <AppSelect
                          value={field.type}
                          onValueChange={(v) =>
                            updateCustomField(idx, {
                              type: v as CustomFieldType,
                            })
                          }
                          options={cfTypeOptions}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 sm:col-span-3">
                        <button
                          type="button"
                          onClick={() =>
                            updateCustomField(idx, {
                              required: !field.required,
                            })
                          }
                          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)]"
                        >
                          <span
                            className={`inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                              field.required
                                ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                                : 'border-[var(--text-4)] bg-transparent'
                            }`}
                          >
                            {field.required && (
                              <Check className="h-3 w-3 stroke-[2.5]" />
                            )}
                          </span>
                          <span>{t('customFieldRequired')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCustomField(idx)}
                          aria-label="Remove"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={field.placeholder}
                      onChange={(e) =>
                        updateCustomField(idx, { placeholder: e.target.value })
                      }
                      placeholder={t('customFieldPlaceholder')}
                      className="ev-input"
                    />

                    {needOptions && (
                      <input
                        type="text"
                        value={field.options.join(', ')}
                        onChange={(e) =>
                          updateCustomField(idx, {
                            options: e.target.value
                              .split(/[,，\n]/)
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder={t('customFieldOptions')}
                        className="ev-input"
                      />
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </form>
    </Drawer>
  )
}
