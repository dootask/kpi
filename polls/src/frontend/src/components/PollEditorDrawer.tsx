import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarClock,
  CircleDot,
  LayoutTemplate,
  ListChecks,
  ListOrdered,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { UserAvatar } from '@/components/UserAvatar'
import {
  confirmAction,
  pickHostUsers,
  showToast,
  useHost,
  useHydratedUsers,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { localizeBuiltinTemplate } from '@/lib/templates-i18n'
import type {
  OptionDraft,
  PollDetail,
  PollPayload,
  PollTemplate,
  PollType,
  ResultVisibility,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface PollEditorDrawerProps {
  open: boolean
  editingPoll: PollDetail | null
  reuseDraft?: PollPayload | null
  templates: Array<PollTemplate>
  onOpenChange: (open: boolean) => void
  onDeleteTemplate?: (tpl: PollTemplate) => Promise<void>
  onSubmit: (payload: PollPayload, editingId?: string) => Promise<void>
}

function defaultDateOffset(days: number): string {
  const dt = new Date(Date.now() + days * 86_400_000)
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function toLocalDatetimeInput(iso: string): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const dt = new Date(ms)
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  const hh = String(dt.getHours()).padStart(2, '0')
  const mm = String(dt.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${d}T${hh}:${mm}`
}

function defaultSlots(): Array<OptionDraft> {
  const d1 = defaultDateOffset(1)
  const d2 = defaultDateOffset(2)
  return [
    { label: '', slotDate: d1, startTime: '10:00', endTime: '11:00', description: '' },
    { label: '', slotDate: d1, startTime: '15:00', endTime: '16:00', description: '' },
    { label: '', slotDate: d2, startTime: '10:00', endTime: '11:00', description: '' },
  ]
}

function defaultStandardOptions(): Array<OptionDraft> {
  return [
    { label: '', description: '' },
    { label: '', description: '' },
    { label: '', description: '' },
  ]
}

export function PollEditorDrawer({
  open,
  editingPoll,
  reuseDraft = null,
  templates,
  onOpenChange,
  onDeleteTemplate,
  onSubmit,
}: PollEditorDrawerProps) {
  const { t, locale } = useLocale()
  const { hosted } = useHost()
  const displayPoll = useFrozenSnapshot(editingPoll, open)
  const isEdit = Boolean(displayPoll)
  const localizedTemplates = useMemo(
    () => templates.map((tpl) => localizeBuiltinTemplate(tpl, locale)),
    [templates, locale],
  )

  const [pollType, setPollType] = useState<PollType>('schedule')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [options, setOptions] = useState<Array<OptionDraft>>(defaultSlots)
  const [minChoices, setMinChoices] = useState(1)
  const [maxChoices, setMaxChoices] = useState(3)
  const [deadlineLocal, setDeadlineLocal] = useState('')
  const [resultVisibility, setResultVisibility] =
    useState<ResultVisibility>('always')
  const [anonymous, setAnonymous] = useState(false)
  const [allowChangeVote, setAllowChangeVote] = useState(true)
  const [allowAddOption, setAllowAddOption] = useState(false)
  const [publicEnabled, setPublicEnabled] = useState(false)
  const [targetUserIds, setTargetUserIds] = useState<Array<number>>([])
  const [submitting, setSubmitting] = useState(false)

  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const optionsSectionRef = useRef<HTMLDivElement | null>(null)

  const hydratedTargets = useHydratedUsers(targetUserIds)

  useEffect(() => {
    if (!open) return
    if (editingPoll) {
      setPollType(editingPoll.pollType)
      setTitle(editingPoll.title)
      setDescription(editingPoll.description)
      setOptions(
        editingPoll.options.map((o) => ({
          id: o.id,
          label: o.label,
          description: o.description,
          slotDate: o.slotDate,
          startTime: o.startTime,
          endTime: o.endTime,
        })),
      )
      setMinChoices(editingPoll.minChoices || 1)
      setMaxChoices(editingPoll.maxChoices || 0)
      setDeadlineLocal(toLocalDatetimeInput(editingPoll.deadlineAt))
      setResultVisibility(editingPoll.resultVisibility)
      setAnonymous(editingPoll.anonymous)
      setAllowChangeVote(editingPoll.allowChangeVote)
      setAllowAddOption(Boolean(editingPoll.allowAddOption))
      setPublicEnabled(editingPoll.publicEnabled)
      setTargetUserIds([...(editingPoll.targetUserIds || [])])
    } else if (reuseDraft) {
      setPollType(reuseDraft.pollType)
      setTitle(reuseDraft.title)
      setDescription(reuseDraft.description || '')
      setOptions(
        reuseDraft.options.map((o) => ({
          label: o.label,
          description: o.description || '',
          slotDate: o.slotDate || '',
          startTime: o.startTime || '',
          endTime: o.endTime || '',
        })),
      )
      setMinChoices(reuseDraft.minChoices || 1)
      setMaxChoices(reuseDraft.maxChoices || 0)
      setDeadlineLocal(toLocalDatetimeInput(reuseDraft.deadlineAt || ''))
      setResultVisibility(reuseDraft.resultVisibility)
      setAnonymous(reuseDraft.anonymous)
      setAllowChangeVote(reuseDraft.allowChangeVote)
      setAllowAddOption(Boolean(reuseDraft.allowAddOption))
      setPublicEnabled(Boolean(reuseDraft.publicEnabled))
      setTargetUserIds([...(reuseDraft.targetUserIds || [])])
    } else {
      setPollType('schedule')
      setTitle('')
      setDescription('')
      setOptions(defaultSlots())
      setMinChoices(1)
      setMaxChoices(3)
      setDeadlineLocal('')
      setResultVisibility('always')
      setAnonymous(false)
      setAllowChangeVote(true)
      setAllowAddOption(false)
      setPublicEnabled(false)
      setTargetUserIds([])
    }
  }, [open, editingPoll, reuseDraft])

  const applyTemplate = (tpl: PollTemplate) => {
    setPollType(tpl.pollType)
    setTitle(tpl.name)
    setDescription(tpl.description || '')
    setOptions(
      tpl.options.length >= 2
        ? tpl.options.map((o) => ({
            label: o.label || '',
            description: o.description || '',
            slotDate: o.slotDate || '',
            startTime: o.startTime || '',
            endTime: o.endTime || '',
          }))
        : tpl.pollType === 'schedule'
          ? defaultSlots()
          : defaultStandardOptions(),
    )
    setMinChoices(tpl.minChoices || 1)
    setMaxChoices(tpl.maxChoices || 0)
    setResultVisibility(tpl.resultVisibility)
    setAnonymous(tpl.anonymous)
    setAllowChangeVote(tpl.allowChangeVote)
    setAllowAddOption(tpl.allowAddOption)
    void showToast('info', t('templateApplied', { name: tpl.name }))
  }

  const handleDeleteCustomTemplate = async (
    e: React.MouseEvent,
    tpl: PollTemplate,
  ) => {
    e.stopPropagation()
    if (!onDeleteTemplate) return
    const ok = await confirmAction({
      title: t('confirmDeleteTemplateTitle'),
      content: t('confirmDeleteTemplateContent', { name: tpl.name }),
      okType: 'danger',
    })
    if (!ok) return
    await onDeleteTemplate(tpl)
  }

  const handleTypeSwitch = (nextType: PollType) => {
    if (isEdit || nextType === pollType) return
    const wasSchedule = pollType === 'schedule'
    const willBeSchedule = nextType === 'schedule'
    setPollType(nextType)
    if (wasSchedule !== willBeSchedule) {
      setOptions(willBeSchedule ? defaultSlots() : defaultStandardOptions())
    }
    if (nextType !== 'single' && nextType !== 'multiple') {
      setAllowAddOption(false)
    }
  }

  const updateOption = (index: number, patch: Partial<OptionDraft>) => {
    setOptions((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    )
  }

  const addOptionRow = () => {
    if (options.length >= 40) return
    if (pollType === 'schedule') {
      const last = options[options.length - 1]
      setOptions((prev) => [
        ...prev,
        {
          label: '',
          slotDate: last?.slotDate || defaultDateOffset(1),
          startTime: '14:00',
          endTime: '15:00',
          description: '',
        },
      ])
    } else {
      setOptions((prev) => [...prev, { label: '', description: '' }])
    }
  }

  const removeOptionRow = (index: number) => {
    if (options.length <= 2) return
    setOptions((prev) => prev.filter((_, i) => i !== index))
  }

  const applyDeadlinePreset = (hours: number | null) => {
    if (hours === null) {
      setDeadlineLocal('')
      return
    }
    const iso = new Date(Date.now() + hours * 3_600_000).toISOString()
    setDeadlineLocal(toLocalDatetimeInput(iso))
  }

  const handlePickTargetUsers = async () => {
    const picked = await pickHostUsers({
      selected: targetUserIds,
      max: 100,
      title: t('pickTargetUsers'),
    })
    if (picked !== null) {
      setTargetUserIds(picked.map((u) => u.userid))
    }
  }

  const removeTargetUser = (uid: number) => {
    setTargetUserIds((prev) => prev.filter((id) => id !== uid))
  }

  const focusIfDesktop = (el: HTMLElement | null) => {
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    const isTouch = window.matchMedia('(pointer: coarse)').matches
    if (!isTouch && typeof el.focus === 'function') {
      el.focus({ preventScroll: true })
    }
  }

  const handleSave = async () => {
    if (submitting) return
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      await showToast('warning', t('errTitleRequired'))
      focusIfDesktop(titleInputRef.current)
      return
    }

    let cleanedOptions: Array<OptionDraft> = []
    if (pollType === 'schedule') {
      for (const opt of options) {
        if (!opt.slotDate?.trim() || !opt.startTime?.trim()) {
          await showToast('warning', t('errSlotIncomplete'))
          optionsSectionRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          })
          return
        }
        const label =
          opt.label.trim() ||
          (opt.endTime?.trim()
            ? `${opt.slotDate} ${opt.startTime}-${opt.endTime}`
            : `${opt.slotDate} ${opt.startTime}`)
        cleanedOptions.push({
          id: opt.id,
          label,
          description: opt.description?.trim() || '',
          slotDate: opt.slotDate.trim(),
          startTime: opt.startTime.trim(),
          endTime: opt.endTime?.trim() || '',
        })
      }
    } else {
      cleanedOptions = options
        .map((o) => ({
          id: o.id,
          label: o.label.trim(),
          description: o.description?.trim() || '',
        }))
        .filter((o) => o.label !== '')
    }

    if (cleanedOptions.length < 2) {
      await showToast('warning', t('errMinOptions'))
      optionsSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
      return
    }

    let deadlineIso = ''
    if (deadlineLocal.trim()) {
      const parsed = new Date(deadlineLocal)
      if (!Number.isNaN(parsed.getTime())) {
        deadlineIso = parsed.toISOString()
      }
    }

    const payload: PollPayload = {
      title: cleanTitle,
      description: description.trim(),
      pollType,
      anonymous,
      resultVisibility,
      allowChangeVote,
      allowAddOption:
        (pollType === 'single' || pollType === 'multiple') && allowAddOption,
      minChoices: pollType === 'multiple' ? Math.max(1, minChoices) : 1,
      maxChoices: pollType === 'multiple' ? Math.max(0, maxChoices) : 1,
      deadlineAt: deadlineIso,
      publicEnabled,
      publicMode: 'vote',
      targetUserIds,
      options: cleanedOptions,
    }

    setSubmitting(true)
    try {
      await onSubmit(payload, displayPoll?.id)
      onOpenChange(false)
    } finally {
      setSubmitting(false)
    }
  }

  const typeCards: Array<{
    type: PollType
    title: string
    desc: string
    Icon: typeof CalendarClock
  }> = [
    {
      type: 'schedule',
      title: t('typeSchedule'),
      desc: t('typeScheduleDesc'),
      Icon: CalendarClock,
    },
    {
      type: 'single',
      title: t('typeSingle'),
      desc: t('typeSingleDesc'),
      Icon: CircleDot,
    },
    {
      type: 'multiple',
      title: t('typeMultiple'),
      desc: t('typeMultipleDesc'),
      Icon: ListChecks,
    },
    {
      type: 'ranked',
      title: t('typeRanked'),
      desc: t('typeRankedDesc'),
      Icon: ListOrdered,
    },
  ]

  const firstTargetUser =
    targetUserIds.length > 0 ? hydratedTargets.get(targetUserIds[0]) : undefined

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('drawerEditTitle') : t('drawerCreateTitle')}
      description={isEdit ? t('drawerEditDesc') : t('drawerCreateDesc')}
      sizeClassName="md:max-w-[560px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] whitespace-nowrap pl-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSave}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 min-w-[96px] items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-semibold text-white whitespace-nowrap pl-hover-primary disabled:opacity-50"
          >
            {submitting
              ? t('submitting')
              : isEdit
                ? t('save')
                : t('createNow')}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Built-in & Custom Templates Quick-Apply Bar (Create mode only) */}
        {!isEdit && localizedTemplates.length > 0 ? (
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
              <LayoutTemplate className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
              <span>{t('templatesQuickPick')}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {localizedTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => applyTemplate(tpl)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      applyTemplate(tpl)
                    }
                  }}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--block-2)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors pl-hover-fill"
                >
                  <span className="truncate max-w-[160px]">{tpl.name}</span>
                  {!tpl.builtin ? (
                    <>
                      <span className="rounded bg-[var(--primary-soft)] px-1 py-0.5 text-[10px] font-medium text-[var(--primary-text)]">
                        {t('templateCustomTag')}
                      </span>
                      {onDeleteTemplate ? (
                        <button
                          type="button"
                          onClick={(e) => void handleDeleteCustomTemplate(e, tpl)}
                          aria-label={t('delete')}
                          className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* Poll Type Selector */}
        {!isEdit ? (
          <div>
            <label className="mb-2 block text-xs font-semibold text-[var(--text-2)]">
              {t('fieldType')}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {typeCards.map(({ type, title: label, desc, Icon }) => {
                const active = pollType === type
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => handleTypeSwitch(type)}
                    className={`flex items-start gap-2.5 rounded-xl p-3 text-left transition-all ${
                      active
                        ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                        : 'bg-[var(--fill)] pl-hover-fill'
                    }`}
                  >
                    <Icon
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        active
                          ? 'text-[var(--primary-text)]'
                          : 'text-[var(--text-2)]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div
                        className={`text-[13px] font-semibold ${
                          active
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--text)]'
                        }`}
                      >
                        {label}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--text-3)]">
                        {desc}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}

        {/* Title & Description */}
        <div className="space-y-3">
          <div>
            <label
              htmlFor="pl-title"
              className="mb-1.5 block text-xs font-semibold text-[var(--text-2)]"
            >
              {t('fieldTitle')} <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input
              ref={titleInputRef}
              id="pl-title"
              type="text"
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('fieldTitlePlaceholder')}
              className="pl-input"
            />
          </div>

          <div>
            <label
              htmlFor="pl-desc"
              className="mb-1.5 block text-xs font-semibold text-[var(--text-2)]"
            >
              {t('fieldDesc')}
            </label>
            <textarea
              id="pl-desc"
              rows={2}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('fieldDescPlaceholder')}
              className="pl-textarea"
            />
          </div>
        </div>

        {/* Options / Schedule Slots Builder */}
        <div ref={optionsSectionRef} className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[var(--text-2)]">
              {pollType === 'schedule' ? t('fieldSlots') : t('fieldOptions')}{' '}
              <span className="font-normal text-[var(--text-3)] tabular-nums">
                ({options.length})
              </span>
            </label>
            <button
              type="button"
              onClick={addOptionRow}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] whitespace-nowrap hover:bg-[var(--primary-soft-hover)]"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>
                {pollType === 'schedule' ? t('addSlot') : t('addOption')}
              </span>
            </button>
          </div>

          <div className="space-y-2">
            {options.map((opt, idx) =>
              pollType === 'schedule' ? (
                <div
                  key={opt.id || `slot-${idx}`}
                  className="space-y-2 rounded-xl bg-[var(--block-2)] p-3"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_auto]">
                    <div className="min-w-0">
                      <span className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {t('slotDate')}
                      </span>
                      <input
                        type="date"
                        value={opt.slotDate || ''}
                        onChange={(e) =>
                          updateOption(idx, { slotDate: e.target.value })
                        }
                        className="pl-input"
                      />
                    </div>
                    <div className="min-w-0">
                      <span className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {t('slotStart')}
                      </span>
                      <input
                        type="time"
                        value={opt.startTime || ''}
                        onChange={(e) =>
                          updateOption(idx, { startTime: e.target.value })
                        }
                        className="pl-input"
                      />
                    </div>
                    <div className="min-w-0">
                      <span className="mb-1 block text-[11px] text-[var(--text-3)]">
                        {t('slotEnd')}
                      </span>
                      <input
                        type="time"
                        value={opt.endTime || ''}
                        onChange={(e) =>
                          updateOption(idx, { endTime: e.target.value })
                        }
                        className="pl-input"
                      />
                    </div>
                    <div className="flex items-end justify-end">
                      <button
                        type="button"
                        disabled={options.length <= 2}
                        onClick={() => removeOptionRow(idx)}
                        aria-label={t('delete')}
                        className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-10 md:w-8 pointer-coarse:w-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    maxLength={100}
                    value={opt.description || ''}
                    onChange={(e) =>
                      updateOption(idx, { description: e.target.value })
                    }
                    placeholder={t('slotLocationPlaceholder')}
                    className="pl-input"
                  />
                </div>
              ) : (
                <div
                  key={opt.id || `opt-${idx}`}
                  className="flex items-start gap-2"
                >
                  <span className="mt-2 md:mt-1.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--fill)] text-[11px] font-semibold text-[var(--text-2)] tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <input
                      type="text"
                      maxLength={160}
                      value={opt.label}
                      onChange={(e) =>
                        updateOption(idx, { label: e.target.value })
                      }
                      placeholder={t('optionPlaceholder', { n: idx + 1 })}
                      className="pl-input"
                    />
                    <input
                      type="text"
                      maxLength={160}
                      value={opt.description || ''}
                      onChange={(e) =>
                        updateOption(idx, { description: e.target.value })
                      }
                      placeholder={t('optionDescPlaceholder')}
                      className="pl-input text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={options.length <= 2}
                    onClick={() => removeOptionRow(idx)}
                    aria-label={t('delete')}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-10 md:w-8 pointer-coarse:w-10 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)] disabled:opacity-30"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ),
            )}
          </div>
        </div>

        {/* Multiple choice min/max bounds */}
        {pollType === 'multiple' ? (
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label
                htmlFor="pl-min-choices"
                className="mb-1.5 block text-xs font-semibold text-[var(--text-2)]"
              >
                {t('fieldMinChoices')}
              </label>
              <input
                id="pl-min-choices"
                type="number"
                min={1}
                max={options.length}
                value={minChoices}
                onChange={(e) => setMinChoices(Math.max(1, Number(e.target.value) || 1))}
                className="pl-input tabular-nums"
              />
            </div>
            <div className="min-w-0">
              <label
                htmlFor="pl-max-choices"
                className="mb-1.5 block text-xs font-semibold text-[var(--text-2)]"
              >
                {t('fieldMaxChoices')}
              </label>
              <input
                id="pl-max-choices"
                type="number"
                min={0}
                max={40}
                value={maxChoices}
                onChange={(e) => setMaxChoices(Math.max(0, Number(e.target.value) || 0))}
                className="pl-input tabular-nums"
              />
            </div>
          </div>
        ) : null}

        {/* Target Participants Picker (UI_GUIDELINES §5.3: 20x20 avatar co-centered with 16px icon) */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-[var(--text-2)]">
            {t('fieldTargetUsers')}
          </label>
          <button
            type="button"
            disabled={!hosted}
            onClick={() => void handlePickTargetUsers()}
            className={`flex h-10 md:h-8 pointer-coarse:h-10 w-full items-center rounded-[10px] md:rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] text-left text-[14px] md:text-[13px] transition-colors hover:border-[var(--input-border-hover)] disabled:opacity-60 ${
              targetUserIds.length > 0 ? 'pl-[10px] pr-3 gap-1.5' : 'px-3 gap-2'
            }`}
          >
            {targetUserIds.length > 0 ? (
              <UserAvatar
                userid={targetUserIds[0]}
                name={firstTargetUser?.nickname || `#${targetUserIds[0]}`}
                avatar={firstTargetUser?.avatar}
                size={20}
                clickable={false}
              />
            ) : (
              <Users className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
            )}
            <span
              className={`min-w-0 flex-1 truncate ${
                targetUserIds.length > 0
                  ? 'text-[var(--text)] font-medium'
                  : 'text-[var(--text-3)]'
              }`}
            >
              {targetUserIds.length > 0
                ? t('targetUsersCount', { n: targetUserIds.length })
                : t('pickTargetUsers')}
            </span>
          </button>
          <p className="mt-1 text-[11px] text-[var(--text-3)]">
            {t('fieldTargetUsersHint')}
          </p>

          {targetUserIds.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {targetUserIds.map((uid) => {
                const u = hydratedTargets.get(uid)
                const name = u?.nickname || `用户#${uid}`
                return (
                  <span
                    key={uid}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--block-2)] pl-1 pr-2 text-xs text-[var(--text)]"
                  >
                    <UserAvatar
                      userid={uid}
                      name={name}
                      avatar={u?.avatar}
                      size={20}
                      clickable={false}
                    />
                    <span className="max-w-[96px] truncate">{name}</span>
                    <button
                      type="button"
                      onClick={() => removeTargetUser(uid)}
                      aria-label={t('delete')}
                      className="text-[var(--text-3)] hover:text-[var(--danger-text)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )
              })}
            </div>
          ) : null}
        </div>

        {/* Deadline & Result Visibility */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label
              htmlFor="pl-deadline"
              className="mb-1.5 block text-xs font-semibold text-[var(--text-2)]"
            >
              {t('fieldDeadline')}
            </label>
            <input
              id="pl-deadline"
              type="datetime-local"
              value={deadlineLocal}
              onChange={(e) => setDeadlineLocal(e.target.value)}
              className="pl-input"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {[
                { label: '+24h', hours: 24 },
                { label: '+3d', hours: 72 },
                { label: '+7d', hours: 168 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => applyDeadlinePreset(p.hours)}
                  className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)] pl-hover-fill"
                >
                  {p.label}
                </button>
              ))}
              {deadlineLocal ? (
                <button
                  type="button"
                  onClick={() => applyDeadlinePreset(null)}
                  className="rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]"
                >
                  {t('filterReset')}
                </button>
              ) : null}
            </div>
          </div>

          <div className="min-w-0">
            <label
              htmlFor="pl-visibility"
              className="mb-1.5 block text-xs font-semibold text-[var(--text-2)]"
            >
              {t('fieldVisibility')}
            </label>
            <AppSelect
              id="pl-visibility"
              value={resultVisibility}
              onValueChange={(v) => setResultVisibility(v as ResultVisibility)}
              options={[
                { value: 'always', label: t('visAlways') },
                { value: 'after_vote', label: t('visAfterVote') },
                { value: 'after_close', label: t('visAfterClose') },
              ]}
            />
          </div>
        </div>

        {/* Toggle Rules */}
        <div className="space-y-2 pt-1">
          {!isEdit ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text)]">
                  {t('fieldAnonymous')}
                </div>
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('fieldAnonymousHint')}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={anonymous}
                onClick={() => setAnonymous((v) => !v)}
                className="pl-switch"
              />
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--text)]">
                {t('fieldAllowChange')}
              </div>
              <p className="text-[11px] text-[var(--text-3)]">
                {t('fieldAllowChangeHint')}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={allowChangeVote}
              onClick={() => setAllowChangeVote((v) => !v)}
              className="pl-switch"
            />
          </div>

          {pollType === 'single' || pollType === 'multiple' ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text)]">
                  {t('fieldAllowAddOption')}
                </div>
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('fieldAllowAddOptionHint')}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={allowAddOption}
                onClick={() => setAllowAddOption((v) => !v)}
                className="pl-switch"
              />
            </div>
          ) : null}

          {!isEdit ? (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text)]">
                  {t('fieldPublicEnable')}
                </div>
                <p className="text-[11px] text-[var(--text-3)]">
                  {t('fieldPublicEnableHint')}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={publicEnabled}
                onClick={() => setPublicEnabled((v) => !v)}
                className="pl-switch"
              />
            </div>
          ) : null}
        </div>
      </div>
    </Drawer>
  )
}
