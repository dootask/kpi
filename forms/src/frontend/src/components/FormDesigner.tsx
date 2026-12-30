import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BellRing,
  Calendar,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Copy,
  Eye,
  FileCheck2,
  GitBranch,
  Hash,
  Heading2,
  Image as ImageIcon,
  Link2,
  ListChecks,
  Mail,
  MessagesSquare,
  Monitor,
  Paperclip,
  PenTool,
  Phone,
  Plus,
  Send,
  SeparatorHorizontal,
  Smartphone,
  Star,
  Trash2,
  Type,
  Users,
  X,
} from 'lucide-react'
import { FormRenderer, scrollToFirstErrorField } from '@/components/FormRenderer'
import { AppSelect } from '@/components/ui/AppSelect'
import { UserAvatar } from '@/components/ui/UserAvatar'
import { formsApi } from '@/lib/api'
import {
  fetchDooTaskUsers,
  pickDooTaskGroups,
  pickDooTaskUsers,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import {
  SUBMIT_PAGE_TARGET,
  countPriorVisibleQuestions,
  findNextNonEmptyPageIndex,
  popPageHistory,
  resolveNextPage,
  splitFormIntoPages,
} from '@/lib/pagination'
import type {
  AccessMode,
  DooTaskDialogLite,
  DooTaskProjectLite,
  FieldType,
  FormField,
  FormSettings,
  UserLite,
} from '@/lib/types'
import {
  DEFAULT_TASK_TITLE_TEMPLATE,
  validateSubmissionAnswers,
} from '@/lib/validation'

interface FormDesignerProps {
  formId: string
  botReady?: boolean
  onBotReadyChange?: (ready: boolean) => void
  title: string
  description: string
  fields: Array<FormField>
  settings: FormSettings
  mode: 'design' | 'settings'
  onTitleChange: (v: string) => void
  onDescriptionChange: (v: string) => void
  onFieldsChange: (next: Array<FormField>) => void
  onSettingsChange: (next: FormSettings) => void
}

const FIELD_PALETTE: Array<{
  type: FieldType
  labelKey: string
  icon: typeof Type
}> = [
  { type: 'text', labelKey: 'fieldText', icon: Type },
  { type: 'textarea', labelKey: 'fieldTextarea', icon: AlignLeft },
  { type: 'radio', labelKey: 'fieldRadio', icon: ListChecks },
  { type: 'checkbox', labelKey: 'fieldCheckbox', icon: CheckSquare },
  { type: 'select', labelKey: 'fieldSelect', icon: ChevronDown },
  { type: 'number', labelKey: 'fieldNumber', icon: Hash },
  { type: 'rating', labelKey: 'fieldRating', icon: Star },
  { type: 'date', labelKey: 'fieldDate', icon: Calendar },
  { type: 'datetime', labelKey: 'fieldDatetime', icon: CalendarClock },
  { type: 'email', labelKey: 'fieldEmail', icon: Mail },
  { type: 'phone', labelKey: 'fieldPhone', icon: Phone },
  { type: 'url', labelKey: 'fieldUrl', icon: Link2 },
  { type: 'image', labelKey: 'fieldImage', icon: ImageIcon },
  { type: 'file', labelKey: 'fieldFile', icon: Paperclip },
  { type: 'signature', labelKey: 'fieldSignature', icon: PenTool },
  { type: 'consent', labelKey: 'fieldConsent', icon: FileCheck2 },
  { type: 'section', labelKey: 'fieldSection', icon: Heading2 },
  { type: 'page_break', labelKey: 'fieldPageBreak', icon: SeparatorHorizontal },
]

function makeFieldId(): string {
  return `f_${Math.random().toString(36).slice(2, 9)}`
}

export function FormDesigner({
  formId,
  botReady = false,
  onBotReadyChange,
  title,
  description,
  fields,
  settings,
  mode,
  onTitleChange,
  onDescriptionChange,
  onFieldsChange,
  onSettingsChange,
}: FormDesignerProps) {
  const { t } = useLocale()
  const { hosted } = useDooTask()
  const [previewing, setPreviewing] = useState(false)
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop')
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, unknown>>({})
  const [previewErrors, setPreviewErrors] = useState<Record<string, string>>({})
  const [previewHistory, setPreviewHistory] = useState<Array<number>>([0])
  const [expandedConditionId, setExpandedConditionId] = useState<string | null>(null)
  const [expandedJumpId, setExpandedJumpId] = useState<string | null>(null)

  const previewPages = useMemo(() => splitFormIntoPages(fields), [fields])
  const isPreviewMultiPage = previewPages.length > 1
  const previewPageIndex = isPreviewMultiPage
    ? Math.min(previewPages.length - 1, previewHistory[previewHistory.length - 1] ?? 0)
    : 0
  const previewCurrentPage = previewPages[previewPageIndex]
  const previewNextRes = useMemo(() => {
    if (!isPreviewMultiPage) return { action: 'submit' as const }
    return resolveNextPage(previewPages, previewPageIndex, previewAnswers, fields)
  }, [isPreviewMultiPage, previewPages, previewPageIndex, previewAnswers, fields])
  const previewPriorCount = useMemo(() => {
    if (!isPreviewMultiPage) return 0
    return countPriorVisibleQuestions(previewPages, previewPageIndex, previewAnswers, fields)
  }, [isPreviewMultiPage, previewPages, previewPageIndex, previewAnswers, fields])
  const [resolvedUsers, setResolvedUsers] = useState<Record<number, UserLite>>({})
  const [sendingTest, setSendingTest] = useState(false)
  const [dialogs, setDialogs] = useState<Array<DooTaskDialogLite>>([])
  const [projects, setProjects] = useState<Array<DooTaskProjectLite>>([])
  const dialogsLoadedRef = useRef(false)
  const projectsLoadedRef = useRef(false)

  const allUserIdsKey = [
    ...(settings.notifyUserIds ?? []),
    ...(settings.taskOwnerIds ?? []),
  ].join(',')
  useEffect(() => {
    if (mode !== 'settings') return
    const ids = Array.from(
      new Set([
        ...(settings.notifyUserIds ?? []),
        ...(settings.taskOwnerIds ?? []),
      ]),
    )
    if (ids.length === 0) return
    let cancelled = false
    Promise.all([
      formsApi.resolveUsers(ids).catch(() => null),
      fetchDooTaskUsers(ids).catch(() => ({})),
    ]).then(([apiRes, hostUsers]) => {
      if (cancelled) return
      setResolvedUsers((prev) => {
        const next = { ...prev }
        if (apiRes?.users) {
          for (const [k, u] of Object.entries(apiRes.users)) {
            const uid = Number(k)
            if (uid > 0) next[uid] = { ...next[uid], ...u }
          }
        }
        for (const [k, u] of Object.entries(hostUsers)) {
          const uid = Number(k)
          if (uid > 0) {
            next[uid] = {
              ...next[uid],
              ...u,
              avatar: u.avatar || next[uid]?.avatar,
            }
          }
        }
        return next
      })
    })
    return () => {
      cancelled = true
    }
  }, [mode, allUserIdsKey, settings.notifyUserIds, settings.taskOwnerIds])

  useEffect(() => {
    if (mode !== 'settings' || dialogsLoadedRef.current) return
    let cancelled = false
    formsApi
      .listDialogs()
      .then((res) => {
        if (!cancelled) {
          dialogsLoadedRef.current = true
          setDialogs(res.items)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [mode])

  useEffect(() => {
    if (mode !== 'settings' || projectsLoadedRef.current) return
    let cancelled = false
    formsApi
      .listProjects()
      .then((res) => {
        if (!cancelled) {
          projectsLoadedRef.current = true
          setProjects(res.items)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [mode])

  const addField = (type: FieldType) => {
    const labelItem = FIELD_PALETTE.find((p) => p.type === type)
    const existingBreaks = fields.filter((f) => f.type === 'page_break').length
    const defaultTitle =
      type === 'page_break'
        ? t('pageBadge', { n: existingBreaks + (fields.length === 0 ? 1 : 2) })
        : labelItem
          ? t(labelItem.labelKey)
          : type
    const field: FormField = {
      id: makeFieldId(),
      type,
      title: defaultTitle,
      description: '',
      placeholder: '',
      required: false,
      options:
        type === 'radio' || type === 'checkbox' || type === 'select'
          ? ['选项 1', '选项 2']
          : undefined,
      allowOther: type === 'radio' || type === 'checkbox' ? false : undefined,
      ratingMax: type === 'rating' ? 5 : undefined,
      maxFiles: type === 'image' ? 5 : type === 'file' ? 3 : undefined,
      maxFileSizeMb: type === 'image' ? 10 : type === 'file' ? 20 : undefined,
      consentText:
        type === 'consent' ? '我已阅读并同意相关条款与说明' : undefined,
      condition: null,
      pageJump: null,
    }
    onFieldsChange([...fields, field])
  }

  const updateField = (idx: number, patch: Partial<FormField>) => {
    const next = fields.map((f, i) => (i === idx ? { ...f, ...patch } : f))
    onFieldsChange(next)
  }

  const moveField = (idx: number, dir: -1 | 1) => {
    const target = idx + dir
    if (target < 0 || target >= fields.length) return
    const next = [...fields]
    const [item] = next.splice(idx, 1)
    next.splice(target, 0, item)
    onFieldsChange(next)
  }

  const duplicateField = (idx: number) => {
    const src = fields[idx]
    const copy: FormField = {
      ...src,
      id: makeFieldId(),
      title: `${src.title} (副本)`,
      options: src.options ? [...src.options] : undefined,
      condition: src.condition ? { ...src.condition } : null,
      pageJump: src.pageJump ? { ...src.pageJump } : null,
    }
    const next = [...fields]
    next.splice(idx + 1, 0, copy)
    onFieldsChange(next)
  }

  const removeField = (idx: number) => {
    const removed = fields[idx]
    const next = fields
      .filter((_, i) => i !== idx)
      .map((f) => {
        let updated = f
        if (updated.condition?.fieldId === removed.id) {
          updated = { ...updated, condition: null }
        }
        if (
          updated.pageJump &&
          (updated.pageJump.fieldId === removed.id ||
            updated.pageJump.targetPageId === removed.id)
        ) {
          updated = { ...updated, pageJump: null }
        }
        return updated
      })
    onFieldsChange(next)
  }

  if (mode === 'settings') {
    const accessOptions: Array<{
      value: AccessMode
      title: string
      desc: string
    }> = [
      {
        value: 'public',
        title: t('accessPublic'),
        desc: t('settingsAccessPublicDesc'),
      },
      {
        value: 'internal',
        title: t('accessInternal'),
        desc: t('settingsAccessInternalDesc'),
      },
      {
        value: 'password',
        title: t('accessPassword'),
        desc: t('settingsAccessPasswordDesc'),
      },
    ]

    const handlePickNotifyUsers = async () => {
      if (!hosted) {
        await showToast('info', '请在工作台内使用选人器选择通知成员')
        return
      }
      const picked = await pickDooTaskUsers({
        selected: settings.notifyUserIds ?? [],
        max: 10,
      })
      if (!picked) return
      setResolvedUsers((prev) => {
        const next = { ...prev }
        for (const u of picked) next[u.userid] = u
        return next
      })
      onSettingsChange({
        ...settings,
        notifyUserIds: picked.map((u) => u.userid),
      })
    }

    const handlePickTaskOwners = async () => {
      if (!hosted) {
        await showToast('info', '请在工作台内使用选人器选择默认负责人')
        return
      }
      const picked = await pickDooTaskUsers({
        selected: settings.taskOwnerIds ?? [],
        projectId: settings.targetProjectId || undefined,
        max: 5,
      })
      if (!picked) return
      setResolvedUsers((prev) => {
        const next = { ...prev }
        for (const u of picked) next[u.userid] = u
        return next
      })
      onSettingsChange({
        ...settings,
        taskOwnerIds: picked.map((u) => u.userid),
      })
    }

    const handlePickTargetGroup = async () => {
      const picked = await pickDooTaskGroups({
        selected: settings.targetDialogId ? [settings.targetDialogId] : [],
        max: 1,
      })
      if (picked === null) return
      const nextId = picked[0] ?? null
      if (!nextId) {
        onSettingsChange({
          ...settings,
          targetDialogId: null,
          targetDialogName: '',
        })
        return
      }
      let found = dialogs.find((d) => d.id === nextId)
      if (!found) {
        const refreshed = await formsApi.listDialogs().catch(() => null)
        if (refreshed?.items) {
          dialogsLoadedRef.current = true
          setDialogs(refreshed.items)
          found = refreshed.items.find((d) => d.id === nextId)
        }
      }
      onSettingsChange({
        ...settings,
        targetDialogId: nextId,
        targetDialogName:
          found?.name ||
          (nextId === settings.targetDialogId
            ? settings.targetDialogName ?? ''
            : '') ||
          `群组 #${nextId}`,
      })
    }

    const handleSendTest = async () => {
      setSendingTest(true)
      try {
        const res = await formsApi.sendTestNotification(formId)
        if (res.botReady) onBotReadyChange?.(true)
        await showToast('success', t('testNotifySent'))
      } catch (err) {
        await showToast(
          'error',
          err instanceof Error ? err.message : '发送测试通知失败',
        )
      } finally {
        setSendingTest(false)
      }
    }

    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="rounded-2xl bg-block p-5 space-y-4">
          <h3 className="text-sm font-semibold text-foreground">
            {t('settingsAccessMode')}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {accessOptions.map((opt) => {
              const active = settings.accessMode === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onSettingsChange({ ...settings, accessMode: opt.value })
                  }
                  className={`rounded-xl p-3.5 text-left transition-colors border ${
                    active
                      ? 'bg-primary-soft border-brand text-primary-text'
                      : 'bg-fill border-transparent text-foreground fm-hover-fill'
                  }`}
                >
                  <div className="text-sm font-semibold">{opt.title}</div>
                  <div className="mt-1 text-xs text-text-2 leading-relaxed">
                    {opt.desc}
                  </div>
                </button>
              )
            })}
          </div>

          {settings.accessMode === 'internal' ? (
            <div className="flex items-center justify-between gap-4 pt-2 border-t border-separator">
              <div>
                <div className="text-sm font-medium">{t('settingsAnonymous')}</div>
                <div className="text-xs text-text-2">{t('settingsAnonymousDesc')}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.anonymous}
                onClick={() =>
                  onSettingsChange({ ...settings, anonymous: !settings.anonymous })
                }
                className="fm-switch"
              />
            </div>
          ) : null}

          {settings.accessMode === 'password' ? (
            <div className="space-y-1.5 pt-2 border-t border-separator">
              <label className="text-xs font-medium text-text-2">
                {t('settingsPassword')}
              </label>
              <input
                type="text"
                className="fm-input max-w-xs"
                placeholder={t('settingsPasswordPlaceholder')}
                value={settings.accessPassword ?? ''}
                onChange={(e) =>
                  onSettingsChange({ ...settings, accessPassword: e.target.value })
                }
              />
            </div>
          ) : null}
        </div>

        <div className="rounded-2xl bg-block p-5 space-y-4 min-w-0 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5 min-w-0">
              <label className="text-xs font-medium text-text-2">
                {t('settingsMaxResponses')}
              </label>
              <input
                type="number"
                min={1}
                className="fm-input"
                placeholder={t('settingsMaxResponsesPlaceholder')}
                value={settings.maxResponses ?? ''}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value, 10)
                  onSettingsChange({
                    ...settings,
                    maxResponses: Number.isInteger(n) && n > 0 ? n : null,
                  })
                }}
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <label className="text-xs font-medium text-text-2">
                {t('settingsDeadline')}
              </label>
              <input
                type="datetime-local"
                className="fm-input"
                value={settings.deadlineAt ? settings.deadlineAt.slice(0, 16) : ''}
                onChange={(e) =>
                  onSettingsChange({
                    ...settings,
                    deadlineAt: e.target.value
                      ? new Date(e.target.value).toISOString()
                      : null,
                  })
                }
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-2 border-t border-separator">
            <div>
              <div className="text-sm font-medium">{t('settingsLimitOne')}</div>
              <div className="text-xs text-text-2">{t('settingsLimitOneDesc')}</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.limitOnePerUser}
              onClick={() =>
                onSettingsChange({
                  ...settings,
                  limitOnePerUser: !settings.limitOnePerUser,
                })
              }
              className="fm-switch"
            />
          </div>

          <div className="space-y-1.5 pt-2 border-t border-separator">
            <label className="text-xs font-medium text-text-2">
              {t('settingsSuccessMsg')}
            </label>
            <textarea
              className="fm-textarea"
              placeholder={t('settingsSuccessMsgPlaceholder')}
              value={settings.successMessage ?? ''}
              onChange={(e) =>
                onSettingsChange({ ...settings, successMessage: e.target.value })
              }
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-separator">
            <div>
              <div className="text-sm font-medium">{t('settingsNotifyUsers')}</div>
              <div className="text-xs text-text-2">
                {t('settingsNotifyUsersDesc')}
              </div>
            </div>

            <div className="flex items-start gap-2">
              <div className="flex min-h-10 md:min-h-8 flex-1 min-w-0 flex-wrap items-center gap-1.5 rounded-[10px] md:rounded-lg bg-fill px-2.5 py-1">
                {(settings.notifyUserIds?.length ?? 0) > 0 ? (
                  settings.notifyUserIds!.map((uid) => {
                    const profile = resolvedUsers[uid]
                    const displayName = profile?.nickname || `用户#${uid}`
                    return (
                      <span
                        key={uid}
                        className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft pl-1 pr-2 py-0.5 text-xs font-medium text-primary-text max-w-full"
                      >
                        <UserAvatar
                          name={displayName}
                          avatar={profile?.avatar}
                          seed={uid}
                          size="sm"
                        />
                        <span className="truncate">{displayName}</span>
                        <button
                          type="button"
                          onClick={() =>
                            onSettingsChange({
                              ...settings,
                              notifyUserIds: (settings.notifyUserIds ?? []).filter(
                                (id) => id !== uid,
                              ),
                            })
                          }
                          className="ml-0.5 rounded-full p-0.5 hover:bg-fill shrink-0"
                          aria-label="Remove"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    )
                  })
                ) : (
                  <span className="text-xs text-text-3 truncate">
                    {t('notifyUsersPlaceholder')}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handlePickNotifyUsers()}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-fill-button px-3 text-xs font-medium text-foreground fm-hover-fill whitespace-nowrap shrink-0"
              >
                <Users className="h-3.5 w-3.5 shrink-0" />
                {t('pickUsers')}
              </button>
              {(settings.notifyUserIds?.length ?? 0) > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    onSettingsChange({ ...settings, notifyUserIds: [] })
                  }
                  className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg px-2.5 text-xs text-text-2 fm-hover-fill whitespace-nowrap shrink-0"
                >
                  {t('clearUsers')}
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-block-2 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs min-w-0">
                {botReady ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-brand shrink-0" />
                    <span className="text-foreground font-medium">
                      {t('botStatusReady')}
                    </span>
                  </>
                ) : (
                  <>
                    <BellRing className="h-4 w-4 text-text-3 shrink-0" />
                    <span className="text-text-2">{t('botStatusPending')}</span>
                  </>
                )}
              </div>
              <button
                type="button"
                disabled={sendingTest}
                onClick={() => void handleSendTest()}
                className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-fill-button px-3 text-xs font-medium text-foreground fm-hover-fill disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="h-3 w-3 shrink-0" />
                {sendingTest ? t('sendingTestNotify') : t('sendTestNotify')}
              </button>
            </div>
          </div>
        </div>

        {/* v0.2.0 提交后自动触发动作 */}
        <div className="rounded-2xl bg-block p-5 space-y-4">
          <h3 className="text-sm font-semibold text-foreground">
            {t('autoSectionTitle')}
          </h3>

          {/* 自动化 1：自动推群 */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium">{t('autoPushGroup')}</div>
                <div className="text-xs text-text-2">{t('autoPushGroupDesc')}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(settings.autoPushGroupEnabled)}
                onClick={() =>
                  onSettingsChange({
                    ...settings,
                    autoPushGroupEnabled: !settings.autoPushGroupEnabled,
                  })
                }
                className="fm-switch"
              />
            </div>

            {settings.autoPushGroupEnabled ? (
              <div className="space-y-1.5 rounded-xl bg-block-2 p-3.5 min-w-0">
                <label className="text-xs font-medium text-text-2">
                  {t('selectGroup')}
                </label>
                {hosted ? (
                  <div className="flex items-center gap-2">
                    <div
                      onClick={() => void handlePickTargetGroup()}
                      className="flex min-h-10 md:min-h-8 flex-1 min-w-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-block px-2.5 py-1 border-[1.5px] border-transparent hover:border-[var(--input-border-hover)] cursor-pointer transition-colors"
                    >
                      {settings.targetDialogId ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft pl-2 pr-1.5 py-0.5 text-xs font-medium text-primary-text max-w-full">
                          <MessagesSquare className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            {dialogs.find((d) => d.id === settings.targetDialogId)
                              ?.name ||
                              settings.targetDialogName ||
                              `群组 #${settings.targetDialogId}`}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onSettingsChange({
                                ...settings,
                                targetDialogId: null,
                                targetDialogName: '',
                              })
                            }}
                            className="ml-0.5 rounded-full p-0.5 hover:bg-fill shrink-0"
                            aria-label={t('clearGroup')}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ) : (
                        <span className="text-xs text-text-3 truncate">
                          {t('selectGroupPlaceholder')}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePickTargetGroup()}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-fill-button px-3 text-xs font-medium text-foreground fm-hover-fill whitespace-nowrap shrink-0"
                    >
                      <MessagesSquare className="h-3.5 w-3.5 shrink-0" />
                      {t('pickGroup')}
                    </button>
                    {settings.targetDialogId ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSettingsChange({
                            ...settings,
                            targetDialogId: null,
                            targetDialogName: '',
                          })
                        }
                        className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg px-2.5 text-xs text-text-2 fm-hover-fill whitespace-nowrap shrink-0"
                      >
                        {t('clearGroup')}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <AppSelect
                    className="bg-block"
                    value={settings.targetDialogId ? String(settings.targetDialogId) : ''}
                    placeholder={`-- ${t('selectGroup')} --`}
                    onValueChange={(val) => {
                      const id = Number(val) || null
                      const found = dialogs.find((d) => d.id === id)
                      onSettingsChange({
                        ...settings,
                        targetDialogId: id,
                        targetDialogName: found?.name ?? '',
                      })
                    }}
                    options={[
                      { value: '', label: `-- ${t('selectGroup')} --` },
                      ...dialogs.map((d) => ({ value: String(d.id), label: d.name })),
                      ...(settings.targetDialogId &&
                      !dialogs.some((d) => d.id === settings.targetDialogId)
                        ? [
                            {
                              value: String(settings.targetDialogId),
                              label:
                                settings.targetDialogName ||
                                `群组 #${settings.targetDialogId}`,
                            },
                          ]
                        : []),
                    ]}
                  />
                )}
              </div>
            ) : null}
          </div>

          {/* 自动化 2：自动在指定项目创建 DooTask 任务 */}
          <div className="space-y-3 pt-3 border-t border-separator">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium">{t('autoCreateTask')}</div>
                <div className="text-xs text-text-2">{t('autoCreateTaskDesc')}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(settings.autoCreateTaskEnabled)}
                onClick={() =>
                  onSettingsChange({
                    ...settings,
                    autoCreateTaskEnabled: !settings.autoCreateTaskEnabled,
                  })
                }
                className="fm-switch"
              />
            </div>

            {settings.autoCreateTaskEnabled ? (
              <div className="space-y-3 rounded-xl bg-block-2 p-3.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-text-2">
                    {t('selectProject')}
                  </label>
                  <AppSelect
                    className="bg-block"
                    value={
                      settings.targetProjectId ? String(settings.targetProjectId) : ''
                    }
                    placeholder={`-- ${t('selectProject')} --`}
                    onValueChange={(val) => {
                      const id = Number(val) || null
                      const found = projects.find((p) => p.id === id)
                      onSettingsChange({
                        ...settings,
                        targetProjectId: id,
                        targetProjectName: found?.name ?? '',
                      })
                    }}
                    options={[
                      { value: '', label: `-- ${t('selectProject')} --` },
                      ...projects.map((p) => ({ value: String(p.id), label: p.name })),
                      ...(settings.targetProjectId &&
                      !projects.some((p) => p.id === settings.targetProjectId)
                        ? [
                            {
                              value: String(settings.targetProjectId),
                              label:
                                settings.targetProjectName ||
                                `项目 #${settings.targetProjectId}`,
                            },
                          ]
                        : []),
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-text-2">
                    {t('taskTitleTemplateLabel')}
                  </label>
                  <input
                    type="text"
                    className="fm-input bg-block text-xs"
                    placeholder={DEFAULT_TASK_TITLE_TEMPLATE}
                    value={settings.taskTitleTemplate ?? DEFAULT_TASK_TITLE_TEMPLATE}
                    onChange={(e) =>
                      onSettingsChange({
                        ...settings,
                        taskTitleTemplate: e.target.value,
                      })
                    }
                  />
                  <div className="text-[11px] text-text-3">
                    {t('taskTitleTemplateHint')}
                  </div>
                </div>

                <div className="space-y-1.5 min-w-0">
                  <label className="text-xs font-medium text-text-2">
                    {t('taskOwnersLabel')}
                  </label>
                  <div className="flex items-start gap-2">
                    <div className="flex min-h-10 md:min-h-8 flex-1 min-w-0 flex-wrap items-center gap-1.5 rounded-[10px] md:rounded-lg bg-block px-2.5 py-1">
                      {(settings.taskOwnerIds?.length ?? 0) > 0 ? (
                        settings.taskOwnerIds!.map((uid) => {
                          const profile = resolvedUsers[uid]
                          const displayName = profile?.nickname || `用户#${uid}`
                          return (
                            <span
                              key={uid}
                              className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft pl-1 pr-2 py-0.5 text-xs font-medium text-primary-text max-w-full"
                            >
                              <UserAvatar
                                name={displayName}
                                avatar={profile?.avatar}
                                seed={uid}
                                size="sm"
                              />
                              <span className="truncate">{displayName}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onSettingsChange({
                                    ...settings,
                                    taskOwnerIds: (settings.taskOwnerIds ?? []).filter(
                                      (id) => id !== uid,
                                    ),
                                  })
                                }
                                className="rounded-full p-0.5 hover:bg-fill shrink-0"
                                aria-label="Remove owner"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          )
                        })
                      ) : (
                        <span className="text-xs text-text-3 truncate">
                          {t('taskOwnersPlaceholder')}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePickTaskOwners()}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-fill-button px-3 text-xs font-medium text-foreground fm-hover-fill whitespace-nowrap shrink-0"
                    >
                      <Users className="h-3.5 w-3.5 shrink-0" />
                      {t('pickUsers')}
                    </button>
                    {(settings.taskOwnerIds?.length ?? 0) > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSettingsChange({ ...settings, taskOwnerIds: [] })
                        }
                        className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg px-2.5 text-xs text-text-2 fm-hover-fill whitespace-nowrap shrink-0"
                      >
                        {t('clearUsers')}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    )
  }

  if (previewing) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-block px-4 py-2.5">
          <div className="inline-flex items-center rounded-[12px] bg-fill p-0.5">
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                previewDevice === 'desktop'
                  ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                  : 'text-text-2'
              }`}
            >
              <Monitor className="h-3.5 w-3.5 shrink-0" />
              {t('desktopPreview')}
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('mobile')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                previewDevice === 'mobile'
                  ? 'bg-segment text-foreground shadow-[var(--segment-shadow)]'
                  : 'text-text-2'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5 shrink-0" />
              {t('mobilePreview')}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setPreviewing(false)}
            className="inline-flex h-9 md:h-8 items-center rounded-lg bg-fill-button px-3 text-xs font-medium text-foreground fm-hover-fill whitespace-nowrap shrink-0"
          >
            {t('exitPreview')}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (isPreviewMultiPage && previewCurrentPage && previewNextRes.action === 'goto') {
              const pageCheck = validateSubmissionAnswers(
                previewCurrentPage.fields,
                previewAnswers,
                fields,
              )
              setPreviewErrors(pageCheck.errors)
              if (!pageCheck.valid) {
                scrollToFirstErrorField(previewCurrentPage.fields, pageCheck.errors)
              } else {
                setPreviewHistory((prev) => [...prev, previewNextRes.pageIndex])
              }
              return
            }
            const check = validateSubmissionAnswers(fields, previewAnswers)
            setPreviewErrors(check.errors)
            if (!check.valid) {
              scrollToFirstErrorField(
                isPreviewMultiPage && previewCurrentPage
                  ? previewCurrentPage.fields
                  : fields,
                check.errors,
              )
            } else {
              void showToast('success', '预览校验通过（预览模式不写入数据）')
            }
          }}
          className={`mx-auto space-y-4 transition-all ${
            previewDevice === 'mobile'
              ? 'max-w-[390px] rounded-[28px] border-4 border-separator bg-canvas p-3'
              : 'max-w-2xl'
          }`}
        >
          {isPreviewMultiPage && previewCurrentPage ? (
            <div className="rounded-2xl bg-block px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-foreground truncate">
                  {t('pageProgress', {
                    current: previewPageIndex + 1,
                    total: previewPages.length,
                  })}
                  {previewCurrentPage.title ? ` · ${previewCurrentPage.title}` : ''}
                </span>
                <span className="text-text-3 tabular-nums shrink-0">
                  {Math.round(((previewPageIndex + 1) / previewPages.length) * 100)}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-fill">
                <div
                  className="h-full rounded-full bg-brand transition-all duration-300"
                  style={{
                    width: `${Math.round(((previewPageIndex + 1) / previewPages.length) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ) : null}

          <FormRenderer
            title={title}
            description={description}
            fields={
              isPreviewMultiPage && previewCurrentPage
                ? previewCurrentPage.fields
                : fields
            }
            allFields={fields}
            showHeader={!isPreviewMultiPage || previewPageIndex === 0}
            pageTitle={
              isPreviewMultiPage && previewCurrentPage
                ? previewCurrentPage.title
                : undefined
            }
            pageDescription={
              isPreviewMultiPage && previewCurrentPage
                ? previewCurrentPage.description
                : undefined
            }
            questionStartIndex={isPreviewMultiPage ? previewPriorCount : 0}
            answers={previewAnswers}
            errors={previewErrors}
            onUploadFile={(field, file) =>
              formsApi.uploadAuthFile(
                file,
                field.type === 'image' ? 'image' : 'file',
                { formId, fieldId: field.id, maxSizeMb: field.maxFileSizeMb },
              )
            }
            onChange={(fid, v) => {
              setPreviewAnswers((prev) => ({ ...prev, [fid]: v }))
              if (previewErrors[fid]) {
                setPreviewErrors((prev) => {
                  const next = { ...prev }
                  delete next[fid]
                  return next
                })
              }
            }}
          />

          {isPreviewMultiPage ? (
            <div className="flex items-center gap-2.5">
              {previewHistory.length > 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    const { stack } = popPageHistory(previewHistory)
                    setPreviewHistory(stack)
                    setPreviewErrors({})
                  }}
                  className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-xl md:rounded-lg bg-fill-button px-4 text-sm md:text-[13px] font-medium text-foreground fm-hover-fill whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" />
                  {t('pagePrev')}
                </button>
              ) : null}
              {previewNextRes.action === 'goto' ? (
                <button
                  key="preview-step-next"
                  type="button"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    if (!previewCurrentPage) return
                    const pageCheck = validateSubmissionAnswers(
                      previewCurrentPage.fields,
                      previewAnswers,
                      fields,
                    )
                    setPreviewErrors(pageCheck.errors)
                    if (!pageCheck.valid) {
                      scrollToFirstErrorField(
                        previewCurrentPage.fields,
                        pageCheck.errors,
                      )
                    } else {
                      setPreviewHistory((prev) => [
                        ...prev,
                        previewNextRes.pageIndex,
                      ])
                    }
                  }}
                  className="flex-1 inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-semibold text-white fm-hover-primary whitespace-nowrap"
                >
                  {t('pageNext')}
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
              ) : (
                <button
                  key="preview-step-submit"
                  type="submit"
                  className="flex-1 inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-semibold text-white fm-hover-primary whitespace-nowrap"
                >
                  <Send className="h-4 w-4 shrink-0" />
                  {t('publicSubmit')}
                </button>
              )}
            </div>
          ) : (
            <button
              type="submit"
              className="w-full inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-semibold text-white fm-hover-primary whitespace-nowrap"
            >
              <Send className="h-4 w-4 shrink-0" />
              {t('publicSubmit')}
            </button>
          )}
        </form>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-4 items-start">
      {/* 左侧题型面板 */}
      <div className="rounded-2xl bg-block p-3.5 lg:sticky lg:top-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-text-2">
            {t('addFieldTitle')}
          </span>
          <button
            type="button"
            onClick={() => {
              setPreviewAnswers({})
              setPreviewErrors({})
              const p = splitFormIntoPages(fields)
              const first = p.length > 1 ? findNextNonEmptyPageIndex(p, 0, {}, fields) : 0
              setPreviewHistory([first >= 0 ? first : 0])
              setPreviewing(true)
            }}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary-soft px-2.5 text-xs font-medium text-primary-text whitespace-nowrap shrink-0"
          >
            <Eye className="h-3.5 w-3.5 shrink-0" />
            {t('preview')}
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-2 gap-1.5">
          {FIELD_PALETTE.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.type}
                type="button"
                onClick={() => addField(item.type)}
                className="flex items-center gap-1.5 rounded-xl bg-fill px-2.5 py-2 text-xs font-medium text-foreground fm-hover-fill text-left"
              >
                <Icon className="h-3.5 w-3.5 text-primary-text shrink-0" />
                <span className="truncate">{t(item.labelKey)}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* 中间设计画布 */}
      <div className="space-y-3 min-w-0">
        <div className="rounded-2xl bg-block p-5 space-y-3">
          <div className="h-1.5 w-14 rounded-full bg-brand" />
          <input
            type="text"
            className="fm-input text-base font-semibold"
            placeholder={t('formTitlePlaceholder')}
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
          />
          <textarea
            className="fm-textarea min-h-[64px]"
            placeholder={t('formDescPlaceholder')}
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value)}
          />
        </div>

        {fields.length === 0 ? (
          <div className="rounded-2xl bg-block p-10 text-center text-sm text-text-3">
            {t('noFieldsYet')}
          </div>
        ) : (
          fields.map((field, idx) => {
            const precedingFields = fields
              .slice(0, idx)
              .filter(
                (f) =>
                  f.type === 'radio' ||
                  f.type === 'select' ||
                  f.type === 'checkbox' ||
                  f.type === 'text',
              )
            const condOpen =
              expandedConditionId === field.id || Boolean(field.condition?.fieldId)
            const triggerField = precedingFields.find(
              (f) => f.id === field.condition?.fieldId,
            )

            // 分页符渲染为醒目的分页分隔卡（支持配置本页标题、说明与可选跳页规则）
            if (field.type === 'page_break') {
              const pageIdx = previewPages.findIndex((p) => p.id === field.id)
              const pageNum = pageIdx >= 0 ? pageIdx + 1 : 1
              const laterPages = previewPages.filter(
                (p) => p.index > Math.max(0, pageIdx),
              )
              const jumpOpen =
                expandedJumpId === field.id || Boolean(field.pageJump?.fieldId)
              const jumpTriggerField = precedingFields.find(
                (f) => f.id === field.pageJump?.fieldId,
              )

              return (
                <div
                  key={field.id}
                  className="rounded-2xl border border-dashed border-brand/60 bg-primary-soft/35 p-4 md:p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 items-center gap-1 rounded-md bg-brand px-2 text-xs font-semibold text-white">
                        <SeparatorHorizontal className="h-3.5 w-3.5" />
                        {t('pageBadge', { n: pageNum })}
                      </span>
                      <span className="rounded-md bg-block px-2 py-0.5 text-xs text-text-2">
                        {t('fieldPageBreak')}
                      </span>
                      {field.pageJump?.fieldId ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-info-soft px-2 py-0.5 text-[11px] text-info-text">
                          <GitBranch className="h-3 w-3" />
                          {t('pageJumpTitle')}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveField(idx, -1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-block text-text-2 fm-hover-fill disabled:opacity-35"
                        title="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === fields.length - 1}
                        onClick={() => moveField(idx, 1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-block text-text-2 fm-hover-fill disabled:opacity-35"
                        title="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateField(idx)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-block text-text-2 fm-hover-fill"
                        title={t('actionDuplicate')}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeField(idx)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-danger-soft text-danger-text"
                        title={t('actionDelete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      className="fm-input bg-block font-medium"
                      placeholder={t('pageBreakTitlePlaceholder')}
                      value={field.title}
                      onChange={(e) => updateField(idx, { title: e.target.value })}
                    />
                    <input
                      type="text"
                      className="fm-input bg-block"
                      placeholder={t('pageBreakDescPlaceholder')}
                      value={field.description ?? ''}
                      onChange={(e) =>
                        updateField(idx, { description: e.target.value })
                      }
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-2">
                    <span>{t('pageBreakHint')}</span>
                    {idx > 0 && precedingFields.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedJumpId(
                            jumpOpen && !field.pageJump?.fieldId ? null : field.id,
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-block px-2.5 text-xs text-foreground fm-hover-fill whitespace-nowrap shrink-0"
                      >
                        <GitBranch className="h-3.5 w-3.5 text-primary-text shrink-0" />
                        {t('pageJumpTitle')}
                      </button>
                    ) : null}
                  </div>

                  {idx > 0 && jumpOpen && precedingFields.length > 0 ? (
                    <div className="rounded-xl bg-block p-3 space-y-2">
                      <div className="text-xs font-medium text-text-2">
                        {t('pageJumpTitle')}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(112px,0.8fr)_minmax(0,1fr)_minmax(0,1.4fr)] gap-2">
                        <AppSelect
                          value={field.pageJump?.fieldId ?? ''}
                          onValueChange={(fid) => {
                            if (!fid) {
                              updateField(idx, { pageJump: null })
                              setExpandedJumpId(null)
                            } else {
                              const target = precedingFields.find((f) => f.id === fid)
                              updateField(idx, {
                                pageJump: {
                                  fieldId: fid,
                                  operator: 'equals',
                                  value: target?.options?.[0] ?? '',
                                  targetPageId:
                                    laterPages[0]?.id ?? SUBMIT_PAGE_TARGET,
                                },
                              })
                            }
                          }}
                          options={[
                            { value: '', label: t('pageJumpNone') },
                            ...precedingFields.map((pf) => ({
                              value: pf.id,
                              label: `${t('conditionWhen')}「${pf.title}」`,
                            })),
                          ]}
                        />

                        {field.pageJump?.fieldId ? (
                          <>
                            <AppSelect
                              value={field.pageJump.operator}
                              onValueChange={(op) =>
                                updateField(idx, {
                                  pageJump: {
                                    ...field.pageJump!,
                                    operator: op as
                                      | 'equals'
                                      | 'not_equals'
                                      | 'includes',
                                  },
                                })
                              }
                              options={[
                                { value: 'equals', label: t('conditionEquals') },
                                {
                                  value: 'not_equals',
                                  label: t('conditionNotEquals'),
                                },
                                { value: 'includes', label: t('conditionIncludes') },
                              ]}
                            />

                            {jumpTriggerField?.options &&
                            jumpTriggerField.options.length > 0 ? (
                              <AppSelect
                                value={field.pageJump.value}
                                onValueChange={(v) =>
                                  updateField(idx, {
                                    pageJump: {
                                      ...field.pageJump!,
                                      value: v,
                                    },
                                  })
                                }
                                options={jumpTriggerField.options.map((opt) => ({
                                  value: opt,
                                  label: opt,
                                }))}
                              />
                            ) : (
                              <input
                                type="text"
                                className="fm-input text-xs"
                                placeholder={t('conditionValuePlaceholder')}
                                value={field.pageJump.value}
                                onChange={(e) =>
                                  updateField(idx, {
                                    pageJump: {
                                      ...field.pageJump!,
                                      value: e.target.value,
                                    },
                                  })
                                }
                              />
                            )}

                            <AppSelect
                              value={field.pageJump.targetPageId}
                              onValueChange={(targetPageId) =>
                                updateField(idx, {
                                  pageJump: {
                                    ...field.pageJump!,
                                    targetPageId,
                                  },
                                })
                              }
                              options={[
                                ...laterPages.map((lp) => ({
                                  value: lp.id,
                                  label: `${t('pageJumpTarget')} ${t('pageBadge', { n: lp.index + 1 })}${lp.title ? ` · ${lp.title}` : ''}`,
                                })),
                                {
                                  value: SUBMIT_PAGE_TARGET,
                                  label: `${t('pageJumpTarget')} ${t('pageJumpSubmit')}`,
                                },
                              ]}
                            />
                          </>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              )
            }

            return (
              <div
                key={field.id}
                className="rounded-2xl bg-block p-4 md:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-primary-soft px-1.5 text-xs font-mono font-semibold text-primary-text">
                      {idx + 1}
                    </span>
                    <span className="rounded-md bg-fill px-2 py-0.5 text-xs text-text-2">
                      {t(
                        FIELD_PALETTE.find((p) => p.type === field.type)
                          ?.labelKey ?? 'fieldText',
                      )}
                    </span>
                    {field.condition?.fieldId ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-info-soft px-2 py-0.5 text-[11px] text-info-text">
                        <GitBranch className="h-3 w-3" />
                        {t('conditionLogic')}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveField(idx, -1)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-fill text-text-2 fm-hover-fill disabled:opacity-35"
                      title="Move up"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === fields.length - 1}
                      onClick={() => moveField(idx, 1)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-fill text-text-2 fm-hover-fill disabled:opacity-35"
                      title="Move down"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateField(idx)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-fill text-text-2 fm-hover-fill"
                      title={t('actionDuplicate')}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeField(idx)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-danger-soft text-danger-text"
                      title={t('actionDelete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    className="fm-input font-medium"
                    placeholder={t('fieldTitlePlaceholder')}
                    value={field.title}
                    onChange={(e) => updateField(idx, { title: e.target.value })}
                  />
                  <input
                    type="text"
                    className="fm-input"
                    placeholder={t('fieldDescPlaceholder')}
                    value={field.description ?? ''}
                    onChange={(e) =>
                      updateField(idx, { description: e.target.value })
                    }
                  />
                </div>

                {field.type === 'text' ||
                field.type === 'textarea' ||
                field.type === 'number' ||
                field.type === 'email' ||
                field.type === 'phone' ||
                field.type === 'url' ? (
                  <input
                    type="text"
                    className="fm-input text-xs"
                    placeholder={t('fieldPlaceholderLabel')}
                    value={field.placeholder ?? ''}
                    onChange={(e) =>
                      updateField(idx, { placeholder: e.target.value })
                    }
                  />
                ) : null}

                {field.type === 'section' ? (
                  <div className="rounded-xl bg-block-2 px-3 py-2 text-xs text-text-2">
                    {t('sectionHint')}
                  </div>
                ) : null}

                {field.type === 'consent' ? (
                  <div className="space-y-1">
                    <label className="text-xs text-text-2">
                      {t('consentTextLabel')}
                    </label>
                    <input
                      type="text"
                      className="fm-input text-xs"
                      placeholder={t('consentTextPlaceholder')}
                      value={field.consentText ?? ''}
                      onChange={(e) =>
                        updateField(idx, { consentText: e.target.value })
                      }
                    />
                  </div>
                ) : null}

                {field.type === 'image' || field.type === 'file' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl bg-block-2 p-3">
                    <div className="space-y-1">
                      <label className="text-xs text-text-2">
                        {t('maxFilesLabel')} (1–{field.type === 'image' ? 9 : 10})
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={field.type === 'image' ? 9 : 10}
                        className="fm-input text-xs"
                        value={field.maxFiles ?? (field.type === 'image' ? 5 : 3)}
                        onChange={(e) => {
                          const cap = field.type === 'image' ? 9 : 10
                          const n = Math.min(
                            cap,
                            Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                          )
                          updateField(idx, { maxFiles: n })
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-text-2">
                        {t('maxFileSizeLabel')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={field.type === 'image' ? 20 : 50}
                        className="fm-input text-xs"
                        value={
                          field.maxFileSizeMb ?? (field.type === 'image' ? 10 : 20)
                        }
                        onChange={(e) => {
                          const cap = field.type === 'image' ? 20 : 50
                          const n = Math.min(
                            cap,
                            Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                          )
                          updateField(idx, { maxFileSizeMb: n })
                        }}
                      />
                    </div>
                    {field.type === 'file' ? (
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-xs text-text-2">
                          {t('allowedExtLabel')}
                        </label>
                        <input
                          type="text"
                          className="fm-input text-xs"
                          placeholder="pdf, docx, xlsx, zip"
                          value={(field.allowedExtensions ?? []).join(', ')}
                          onChange={(e) => {
                            const exts = e.target.value
                              .split(',')
                              .map((s) => s.trim().replace(/^\./, '').toLowerCase())
                              .filter(Boolean)
                            updateField(idx, {
                              allowedExtensions: exts.length > 0 ? exts : undefined,
                            })
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {field.type === 'radio' ||
                field.type === 'checkbox' ||
                field.type === 'select' ? (
                  <div className="space-y-2 rounded-xl bg-block-2 p-3">
                    {(field.options ?? []).map((opt, optIdx) => {
                      const quotaVal = field.optionQuotas?.[opt]
                      return (
                        <div key={optIdx} className="flex items-center gap-1.5 sm:gap-2">
                          <input
                            type="text"
                            className="fm-input min-w-0 flex-1 text-xs"
                            value={opt}
                            onChange={(e) => {
                              const nextLabel = e.target.value
                              const nextOpts = [...(field.options ?? [])]
                              nextOpts[optIdx] = nextLabel
                              const nextQuotas = field.optionQuotas
                                ? { ...field.optionQuotas }
                                : undefined
                              if (nextQuotas && opt in nextQuotas && nextLabel !== opt) {
                                nextQuotas[nextLabel] = nextQuotas[opt]
                                delete nextQuotas[opt]
                              }
                              updateField(idx, {
                                options: nextOpts,
                                optionQuotas: nextQuotas,
                              })
                            }}
                          />
                          <input
                            type="number"
                            min={1}
                            className="fm-input w-24 shrink-0 text-xs"
                            placeholder={t('optionQuotaPlaceholder')}
                            title={t('optionQuotaPlaceholder')}
                            value={quotaVal ?? ''}
                            onChange={(e) => {
                              const n = Number.parseInt(e.target.value, 10)
                              const nextQuotas = { ...(field.optionQuotas ?? {}) }
                              if (Number.isInteger(n) && n > 0) {
                                nextQuotas[opt] = n
                              } else {
                                delete nextQuotas[opt]
                              }
                              updateField(idx, {
                                optionQuotas:
                                  Object.keys(nextQuotas).length > 0
                                    ? nextQuotas
                                    : undefined,
                              })
                            }}
                          />
                          <button
                            type="button"
                            disabled={(field.options?.length ?? 0) <= 1}
                            onClick={() => {
                              const nextOpts = (field.options ?? []).filter(
                                (_, i) => i !== optIdx,
                              )
                              const nextQuotas = field.optionQuotas
                                ? { ...field.optionQuotas }
                                : undefined
                              if (nextQuotas && opt in nextQuotas) {
                                delete nextQuotas[opt]
                              }
                              updateField(idx, {
                                options: nextOpts,
                                optionQuotas:
                                  nextQuotas && Object.keys(nextQuotas).length > 0
                                    ? nextQuotas
                                    : undefined,
                              })
                            }}
                            className="flex h-10 w-10 md:h-8 md:w-8 items-center justify-center rounded-lg bg-fill text-text-3 fm-hover-fill disabled:opacity-35 shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )
                    })}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          updateField(idx, {
                            options: [
                              ...(field.options ?? []),
                              `选项 ${(field.options?.length ?? 0) + 1}`,
                            ],
                          })
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-fill-button px-2.5 text-xs font-medium text-foreground fm-hover-fill whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        {t('addOption')}
                      </button>

                      {field.type === 'radio' || field.type === 'checkbox' ? (
                        <label className="inline-flex items-center gap-2 text-xs text-text-2 cursor-pointer">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={Boolean(field.allowOther)}
                            onClick={() =>
                              updateField(idx, {
                                allowOther: !field.allowOther,
                              })
                            }
                            className="fm-switch"
                          />
                          <span>{t('allowOtherLabel')}</span>
                        </label>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {field.type === 'rating' ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-text-2">{t('ratingScale')}:</span>
                    {([5, 10] as const).map((max) => (
                      <button
                        key={max}
                        type="button"
                        onClick={() => updateField(idx, { ratingMax: max })}
                        className={`rounded-lg px-2.5 py-1 font-medium ${
                          (field.ratingMax ?? 5) === max
                            ? 'bg-primary-soft text-primary-text'
                            : 'bg-fill text-text-2'
                        }`}
                      >
                        {max === 5 ? t('rating5') : t('rating10')}
                      </button>
                    ))}
                  </div>
                ) : null}

                {field.type !== 'section' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-separator">
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-2 text-xs text-text-2 cursor-pointer">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={field.required}
                          onClick={() =>
                            updateField(idx, { required: !field.required })
                          }
                          className="fm-switch"
                        />
                        <span>{t('required')}</span>
                      </label>

                      {precedingFields.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedConditionId(
                              condOpen && !field.condition?.fieldId
                                ? null
                                : field.id,
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-fill px-2.5 text-xs text-text-2 fm-hover-fill whitespace-nowrap shrink-0"
                        >
                          <GitBranch className="h-3.5 w-3.5 shrink-0" />
                          {t('conditionLogic')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {condOpen && precedingFields.length > 0 ? (
                  <div className="rounded-xl bg-block-2 p-3 space-y-2">
                    <div className="text-xs font-medium text-text-2">
                      {t('conditionLogic')}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.4fr)_minmax(112px,0.8fr)_minmax(0,1.2fr)] gap-2">
                      <AppSelect
                        value={field.condition?.fieldId ?? ''}
                        onValueChange={(fid) => {
                          if (!fid) {
                            updateField(idx, { condition: null })
                            setExpandedConditionId(null)
                          } else {
                            const target = precedingFields.find((f) => f.id === fid)
                            updateField(idx, {
                              condition: {
                                fieldId: fid,
                                operator: 'equals',
                                value: target?.options?.[0] ?? '',
                              },
                            })
                          }
                        }}
                        options={[
                          { value: '', label: t('conditionNone') },
                          ...precedingFields.map((pf) => ({
                            value: pf.id,
                            label: `${t('conditionWhen')}「${pf.title}」`,
                          })),
                        ]}
                      />

                      {field.condition?.fieldId ? (
                        <>
                          <AppSelect
                            value={field.condition.operator}
                            onValueChange={(op) =>
                              updateField(idx, {
                                condition: {
                                  ...field.condition!,
                                  operator: op as
                                    | 'equals'
                                    | 'not_equals'
                                    | 'includes',
                                },
                              })
                            }
                            options={[
                              { value: 'equals', label: t('conditionEquals') },
                              {
                                value: 'not_equals',
                                label: t('conditionNotEquals'),
                              },
                              { value: 'includes', label: t('conditionIncludes') },
                            ]}
                          />

                          {triggerField?.options && triggerField.options.length > 0 ? (
                            <AppSelect
                              value={field.condition.value}
                              onValueChange={(v) =>
                                updateField(idx, {
                                  condition: {
                                    ...field.condition!,
                                    value: v,
                                  },
                                })
                              }
                              options={triggerField.options.map((opt) => ({
                                value: opt,
                                label: opt,
                              }))}
                            />
                          ) : (
                            <input
                              type="text"
                              className="fm-input text-xs"
                              placeholder={t('conditionValuePlaceholder')}
                              value={field.condition.value}
                              onChange={(e) =>
                                updateField(idx, {
                                  condition: {
                                    ...field.condition!,
                                    value: e.target.value,
                                  },
                                })
                              }
                            />
                          )}
                        </>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
