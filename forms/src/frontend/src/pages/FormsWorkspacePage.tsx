import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  BarChart3,
  Bell,
  BellRing,
  ClipboardList,
  Copy,
  FileEdit,
  Globe,
  LayoutTemplate,
  Loader2,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  Save,
  Search,
  Settings2,
  Share2,
  Shield,
  Trash2,
} from 'lucide-react'
import { formsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { confirmAction, getAppTokenSafe, showToast, useDooTask } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  FormDTO,
  FormField,
  FormSettings,
  FormStatus,
  FormTemplate,
} from '@/lib/types'

const FormDesigner = lazy(() =>
  import('@/components/FormDesigner').then((m) => ({ default: m.FormDesigner })),
)
const FormResponsesView = lazy(() =>
  import('@/components/FormResponsesView').then((m) => ({
    default: m.FormResponsesView,
  })),
)
const ShareModal = lazy(() =>
  import('@/components/ShareModal').then((m) => ({ default: m.ShareModal })),
)
const TemplatesModal = lazy(() =>
  import('@/components/TemplatesModal').then((m) => ({
    default: m.TemplatesModal,
  })),
)

type WorkspaceTab = 'design' | 'settings' | 'responses' | 'analytics'

const STATUS_BADGE: Record<FormStatus, { cls: string; labelKey: string }> = {
  draft: { cls: 'bg-fill text-text-2', labelKey: 'statusDraft' },
  published: { cls: 'bg-primary-soft text-primary-text', labelKey: 'statusPublished' },
  paused: { cls: 'bg-warning-soft text-warning-text', labelKey: 'statusPaused' },
  archived: { cls: 'bg-fill text-text-3', labelKey: 'statusArchived' },
}

export function FormsWorkspacePage() {
  const { hostUser } = useDooTask()
  const { locale, t } = useLocale()

  const [currentUserId, setCurrentUserId] = useState<number | null>(null)
  const [botReady, setBotReady] = useState(false)
  const [forms, setForms] = useState<Array<FormDTO>>([])
  const [templates, setTemplates] = useState<Array<FormTemplate>>([])
  const [loading, setLoading] = useState(true)
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false)
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [keyword, setKeyword] = useState('')
  const [showTemplates, setShowTemplates] = useState(false)
  const [templatesEverOpened, setTemplatesEverOpened] = useState(false)
  const [shareEverOpened, setShareEverOpened] = useState(false)

  // 当前编辑/查看的表单
  const [activeForm, setActiveForm] = useState<FormDTO | null>(null)
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('design')
  const [deepLinkResponseId, setDeepLinkResponseId] = useState<string | null>(null)
  const deepLinkHandledRef = useRef(false)
  const meLoadedRef = useRef(false)
  const templatesLoadedRef = useRef(false)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftDesc, setDraftDesc] = useState('')
  const [draftFields, setDraftFields] = useState<Array<FormField>>([])
  const [draftSettings, setDraftSettings] = useState<FormSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [titleTipOpen, setTitleTipOpen] = useState(false)
  const [shareTarget, setShareTarget] = useState<FormDTO | null>(null)

  const openShareModal = useCallback((form: FormDTO) => {
    setShareEverOpened(true)
    setShareTarget(form)
  }, [])

  const ensureTemplatesLoaded = useCallback(() => {
    if (templatesLoadedRef.current) return
    templatesLoadedRef.current = true
    formsApi
      .listTemplates()
      .then((res) => setTemplates(res.items))
      .catch(() => {
        templatesLoadedRef.current = false
      })
  }, [])

  const openTemplatesModal = useCallback(() => {
    setTemplatesEverOpened(true)
    setShowTemplates(true)
    ensureTemplatesLoaded()
  }, [ensureTemplatesLoaded])

  const toggleTemplatesModal = useCallback(() => {
    setShowTemplates((v) => {
      const next = !v
      if (next) {
        setTemplatesEverOpened(true)
        ensureTemplatesLoaded()
      }
      return next
    })
  }, [ensureTemplatesLoaded])

  useBackLayer(titleTipOpen, () => setTitleTipOpen(false))
  useBackLayer(
    Boolean(activeForm),
    () => {
      setTitleTipOpen(false)
      setActiveForm(null)
    },
    { escape: false },
  )

  const loadForms = useCallback(async () => {
    setLoading(true)
    try {
      // 拿到 getAppToken() 后立即并行发起 /api/me 与核心表单列表，消除与宿主元数据的串行瀑布
      await getAppTokenSafe()
      const [meRes, listRes] = await Promise.all([
        !meLoadedRef.current
          ? formsApi.getMe().catch(() => null)
          : Promise.resolve(null),
        formsApi.listForms({ status: statusFilter, keyword }),
      ])
      if (meRes) {
        meLoadedRef.current = true
        setCurrentUserId(meRes.user.userid)
        setBotReady(Boolean(meRes.botReady))
      }
      setForms(listRes.items)
      setHasLoadedOnce(true)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '加载表单失败')
    } finally {
      setLoading(false)
    }
  }, [statusFilter, keyword])

  const effectiveUserId = currentUserId ?? hostUser?.userid ?? null

  const isSubscribed = (form: FormDTO): boolean => {
    if (!effectiveUserId) return false
    return (form.settings.notifyUserIds ?? []).includes(effectiveUserId)
  }

  const handleToggleSubscription = async (form: FormDTO) => {
    try {
      const res = await formsApi.toggleSubscription(form.id)
      setForms((prev) => prev.map((f) => (f.id === res.form.id ? res.form : f)))
      if (activeForm?.id === res.form.id) {
        setActiveForm(res.form)
        setDraftSettings((prev) =>
          prev ? { ...prev, notifyUserIds: res.notifyUserIds } : prev,
        )
      }
      await showToast(
        'success',
        res.subscribed ? t('subscribedToast') : t('unsubscribedToast'),
      )
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '操作失败')
    }
  }

  useEffect(() => {
    void loadForms()
  }, [loadForms])

  const openFormWorkspace = useCallback(
    (form: FormDTO, tab: WorkspaceTab = 'design') => {
      setActiveForm(form)
      setActiveTab(tab)
      setDraftTitle(form.title)
      setDraftDesc(form.description)
      setDraftFields(form.fields)
      setDraftSettings(form.settings)
    },
    [],
  )

  // 处理来自联邦搜索与消息卡片的深链参数（?form_id=...&submission_id=...&tab=... / ?formId=...&responseId=...&tab=...）
  useEffect(() => {
    if (!hasLoadedOnce || deepLinkHandledRef.current) return
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const targetFormId = (params.get('form_id') ?? params.get('formId'))?.trim()
    if (!targetFormId) {
      deepLinkHandledRef.current = true
      return
    }
    const targetResponseId =
      (
        params.get('submission_id') ??
        params.get('response_id') ??
        params.get('responseId')
      )?.trim() || null
    const rawTab = params.get('tab')?.trim()
    const validTab: WorkspaceTab =
      rawTab === 'design' ||
      rawTab === 'settings' ||
      rawTab === 'responses' ||
      rawTab === 'analytics'
        ? rawTab
        : targetResponseId
          ? 'responses'
          : 'design'

    deepLinkHandledRef.current = true
    params.delete('form_id')
    params.delete('formId')
    params.delete('submission_id')
    params.delete('response_id')
    params.delete('responseId')
    params.delete('tab')
    const qs = params.toString()
    const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`
    window.history.replaceState(null, '', cleanUrl)

    const hit = forms.find((f) => f.id === targetFormId)
    if (hit) {
      openFormWorkspace(hit, validTab)
      if (targetResponseId) setDeepLinkResponseId(targetResponseId)
      return
    }
    formsApi
      .getForm(targetFormId)
      .then((res) => {
        openFormWorkspace(res.form, validTab)
        if (targetResponseId) setDeepLinkResponseId(targetResponseId)
      })
      .catch(() => {})
  }, [hasLoadedOnce, forms, openFormWorkspace])

  const handleCreateBlank = async () => {
    try {
      const res = await formsApi.createForm({
        title: locale === 'en' ? 'Untitled Form' : '未命名表单',
        description: '',
        status: 'draft',
        fields: [
          {
            id: 'f_first',
            type: 'text',
            title: locale === 'en' ? 'Your Name' : '您的姓名',
            required: true,
          },
        ],
      })
      setForms((prev) => [res.form, ...prev])
      openFormWorkspace(res.form, 'design')
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '创建失败')
    }
  }

  const handleCreateFromTemplate = async (tpl: FormTemplate) => {
    try {
      const res = await formsApi.createForm({
        templateKey: tpl.key,
        title: locale === 'en' ? tpl.title.en : tpl.title.zh,
        description: locale === 'en' ? tpl.description.en : tpl.description.zh,
      })
      setShowTemplates(false)
      setForms((prev) => [res.form, ...prev])
      openFormWorkspace(res.form, 'design')
      await showToast('success', `${t('useTemplate')}: ${res.form.title}`)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '创建失败')
    }
  }

  const handleSaveForm = async () => {
    if (!activeForm || !draftSettings) return
    setSaving(true)
    try {
      const res = await formsApi.updateForm(activeForm.id, {
        title: draftTitle.trim() || activeForm.title,
        description: draftDesc,
        fields: draftFields,
        settings: draftSettings,
      })
      setActiveForm(res.form)
      setForms((prev) => prev.map((f) => (f.id === res.form.id ? res.form : f)))
      if (res.automationNotices && res.automationNotices.length > 0) {
        await showToast('warning', res.automationNotices.join('；'))
      } else {
        await showToast('success', t('saved'))
      }
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (form: FormDTO, status: FormStatus) => {
    const confirmConfig: Record<
      FormStatus,
      { title: string; content: string; okType: 'primary' | 'warning' | 'danger' }
    > = {
      published: {
        title: form.status === 'paused' ? t('actionResume') : t('actionPublish'),
        content: t('confirmPublishForm', { title: form.title }),
        okType: 'primary',
      },
      paused: {
        title: t('actionPause'),
        content: t('confirmPauseForm', { title: form.title }),
        okType: 'warning',
      },
      archived: {
        title: t('actionArchive'),
        content: t('confirmArchiveForm', { title: form.title }),
        okType: 'warning',
      },
      draft: {
        title: t('actionUnarchive'),
        content: t('confirmUnarchiveForm', { title: form.title }),
        okType: 'primary',
      },
    }
    const cfg = confirmConfig[status]
    const ok = await confirmAction(cfg)
    if (!ok) return

    try {
      const res = await formsApi.updateStatus(form.id, status)
      setForms((prev) => prev.map((f) => (f.id === res.form.id ? res.form : f)))
      if (activeForm?.id === res.form.id) setActiveForm(res.form)
      if (shareTarget?.id === res.form.id) setShareTarget(res.form)
      await showToast('success', t(STATUS_BADGE[status].labelKey))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '状态更新失败')
    }
  }

  const handleDuplicate = async (form: FormDTO) => {
    const ok = await confirmAction({
      title: t('actionDuplicate'),
      content: t('confirmDuplicateForm', { title: form.title }),
      okType: 'primary',
    })
    if (!ok) return
    try {
      const res = await formsApi.duplicateForm(form.id)
      setForms((prev) => [res.form, ...prev])
      await showToast('success', `${t('actionDuplicate')}: ${res.form.title}`)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '复制失败')
    }
  }

  const handleDelete = async (form: FormDTO) => {
    const ok = await confirmAction({
      title: t('actionDelete'),
      content: t('confirmDeleteForm', { title: form.title }),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await formsApi.deleteForm(form.id)
      setForms((prev) => prev.filter((f) => f.id !== form.id))
      if (activeForm?.id === form.id) setActiveForm(null)
      await showToast('success', '已删除')
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : '删除失败')
    }
  }

  // 表单编辑/统计子视图
  if (activeForm && draftSettings) {
    const badge = STATUS_BADGE[activeForm.status]
    return (
      <div className="min-h-dvh flex flex-col bg-transparent overflow-x-clip">
        <header className="fm-app-header bg-transparent">
          <button
            type="button"
            onClick={() => {
              setTitleTipOpen(false)
              setActiveForm(null)
            }}
            className="flex h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] md:h-8 md:w-8 items-center justify-center rounded-full bg-fill text-text-2 fm-hover-fill shrink-0"
            title={t('backToList')}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <div className="relative min-w-0 flex-1 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTitleTipOpen((v) => !v)}
              className="min-w-0 max-w-full text-left text-[15px] font-semibold tracking-tight text-foreground truncate rounded-md py-0.5 focus:outline-none"
              title={draftTitle || activeForm.title}
              aria-expanded={titleTipOpen}
            >
              {draftTitle || activeForm.title}
            </button>
            <span
              className={`hidden sm:inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium shrink-0 ${badge.cls}`}
            >
              {t(badge.labelKey)}
            </span>

            {titleTipOpen ? (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setTitleTipOpen(false)}
                />
                <div
                  role="tooltip"
                  className="absolute left-0 top-full mt-2 z-50 w-max max-w-[min(24rem,calc(100vw-32px))] rounded-xl bg-overlay px-3.5 py-2.5 text-sm font-medium text-foreground shadow-[var(--overlay-shadow)] border border-separator break-words leading-snug"
                >
                  {draftTitle || activeForm.title}
                </div>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleSubscription(activeForm)}
              className={`inline-flex h-[var(--capsule-height,30px)] md:h-8 w-[var(--capsule-height,30px)] sm:w-auto items-center justify-center gap-1.5 rounded-full sm:px-3 text-xs font-medium transition-colors shrink-0 ${
                isSubscribed(activeForm)
                  ? 'bg-primary-soft text-primary-text'
                  : 'bg-fill-button text-foreground fm-hover-fill'
              }`}
              title={isSubscribed(activeForm) ? t('subscribed') : t('subscribe')}
              aria-label={isSubscribed(activeForm) ? t('subscribed') : t('subscribe')}
            >
              {isSubscribed(activeForm) ? (
                <BellRing className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Bell className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {isSubscribed(activeForm) ? t('subscribed') : t('subscribe')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => openShareModal(activeForm)}
              className="inline-flex h-[var(--capsule-height,30px)] md:h-8 w-[var(--capsule-height,30px)] sm:w-auto items-center justify-center gap-1.5 rounded-full bg-fill-button sm:px-3 text-xs font-medium text-foreground fm-hover-fill shrink-0"
              title={t('actionShare')}
              aria-label={t('actionShare')}
            >
              <Share2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('actionShare')}</span>
            </button>

            {activeForm.status !== 'published' ? (
              <button
                type="button"
                onClick={() => void handleStatusChange(activeForm, 'published')}
                className="inline-flex h-[var(--capsule-height,30px)] md:h-8 w-[var(--capsule-height,30px)] sm:w-auto items-center justify-center gap-1 rounded-full bg-primary-soft sm:px-3 text-xs font-medium text-primary-text shrink-0"
                title={t('actionPublish')}
                aria-label={t('actionPublish')}
              >
                <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('actionPublish')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStatusChange(activeForm, 'paused')}
                className="inline-flex h-[var(--capsule-height,30px)] md:h-8 w-[var(--capsule-height,30px)] sm:w-auto items-center justify-center gap-1 rounded-full bg-warning-soft sm:px-3 text-xs font-medium text-warning-text shrink-0"
                title={t('actionPause')}
                aria-label={t('actionPause')}
              >
                <PauseCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('actionPause')}</span>
              </button>
            )}

            {activeTab === 'design' || activeTab === 'settings' ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveForm()}
                className="inline-flex h-[var(--capsule-height,30px)] md:h-8 w-[var(--capsule-height,30px)] sm:w-auto sm:min-w-[68px] items-center justify-center gap-1.5 rounded-full bg-brand sm:px-3.5 text-xs font-medium text-white fm-hover-primary disabled:opacity-50 shrink-0"
                title={saving ? t('saving') : t('save')}
                aria-label={saving ? t('saving') : t('save')}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <Save className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {saving ? t('saving') : t('save')}
                </span>
              </button>
            ) : null}
          </div>
        </header>

        {/* 二级 Tab：移动端顶栏内容底边→页签 12px、页签→正文 12px；桌面端 header.bottom→页签 16px、页签→正文 16px */}
        <div className="shrink-0 bg-transparent px-4 pt-0 pb-3 md:px-6 md:pt-4 md:pb-0">
          <div className="grid grid-cols-4 sm:flex sm:items-center gap-1">
            {(
              [
                { key: 'design', labelKey: 'tabDesign', icon: FileEdit },
                { key: 'settings', labelKey: 'tabSettings', icon: Settings2 },
                { key: 'responses', labelKey: 'tabResponses', icon: ClipboardList },
                { key: 'analytics', labelKey: 'tabAnalytics', icon: BarChart3 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon
              const active = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-xl px-1.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-primary-soft text-primary-text'
                      : 'text-text-2 fm-hover-fill'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 hidden sm:inline" />
                  <span className="truncate">{t(tab.labelKey)}</span>
                </button>
              )
            })}
          </div>
        </div>

        <main className="flex-1 w-full px-4 pt-0 md:px-6 md:pt-4 fm-safe-bottom">
          <Suspense
            fallback={
              <div className="space-y-3.5">
                <div className="h-28 rounded-2xl bg-block animate-pulse" />
                <div className="h-56 rounded-2xl bg-block animate-pulse" />
              </div>
            }
          >
            {activeTab === 'design' || activeTab === 'settings' ? (
              <FormDesigner
                formId={activeForm.id}
                botReady={botReady}
                onBotReadyChange={setBotReady}
                title={draftTitle}
                description={draftDesc}
                fields={draftFields}
                settings={draftSettings}
                mode={activeTab}
                onTitleChange={setDraftTitle}
                onDescriptionChange={setDraftDesc}
                onFieldsChange={setDraftFields}
                onSettingsChange={setDraftSettings}
              />
            ) : (
              <FormResponsesView
                form={activeForm}
                mode={activeTab}
                initialResponseId={deepLinkResponseId}
                onConsumeInitialResponse={() => setDeepLinkResponseId(null)}
              />
            )}
          </Suspense>
        </main>

        {shareEverOpened ? (
          <Suspense fallback={null}>
            <ShareModal
              form={shareTarget}
              onClose={() => setShareTarget(null)}
              onPublish={async (f) => handleStatusChange(f, 'published')}
            />
          </Suspense>
        ) : null}
      </div>
    )
  }

  // 主工作台列表视图
  const statusPills: Array<{ key: string; labelKey: string }> = [
    { key: 'all', labelKey: 'statusAll' },
    { key: 'published', labelKey: 'statusPublished' },
    { key: 'draft', labelKey: 'statusDraft' },
    { key: 'paused', labelKey: 'statusPaused' },
    { key: 'archived', labelKey: 'statusArchived' },
  ]

  return (
    <div className="min-h-dvh flex flex-col bg-transparent overflow-x-clip">
      <header className="fm-app-header bg-transparent">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="h-7 w-7 rounded-lg text-white inline-flex items-center justify-center shrink-0" style={{ backgroundColor: '#36B5C8' }}>
            <ClipboardList className="h-4 w-4" />
          </div>
          <h1 className="text-[15px] font-semibold tracking-tight text-foreground truncate">
            {t('appTitle')}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={toggleTemplatesModal}
            className="h-[var(--capsule-height,30px)] w-[var(--capsule-height,30px)] sm:w-auto md:h-8 sm:px-3 rounded-full bg-fill-button text-[13px] font-medium text-foreground inline-flex items-center justify-center gap-1.5 shrink-0 fm-hover-fill whitespace-nowrap"
            title={t('fromTemplate')}
            aria-label={t('fromTemplate')}
          >
            <LayoutTemplate className="h-3.5 w-3.5 text-primary-text shrink-0" />
            <span className="hidden sm:inline">{t('fromTemplate')}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCreateBlank()}
            className="h-[var(--capsule-height,30px)] md:h-8 px-3 sm:px-3.5 rounded-full bg-brand text-[13px] font-medium text-white inline-flex items-center justify-center gap-1.5 shrink-0 fm-hover-primary whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="sm:hidden">{t('newBlankFormShort')}</span>
            <span className="hidden sm:inline">{t('newBlankForm')}</span>
          </button>
        </div>
      </header>

      {/* 移动端：顶栏 pb 12px + main pt-0 = 12px；桌面端：header.bottom -> 首元素 = 16px 且左缘 24px 对齐 */}
      <main className="flex-1 w-full px-4 pt-0 md:px-6 md:pt-4 space-y-4 fm-safe-bottom">
        {/* 搜索与状态筛选 */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="relative w-full md:w-64 md:order-2 shrink-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-text-3" />
            <input
              type="text"
              className="fm-input with-icon !h-9 md:!h-8 bg-block"
              placeholder={t('searchPlaceholder')}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 md:order-1">
            {statusPills.map((pill) => {
              const active = statusFilter === pill.key
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setStatusFilter(pill.key)}
                  className={`inline-flex h-9 md:h-8 items-center justify-center rounded-full px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-brand text-white'
                      : 'bg-block text-text-2 fm-hover-fill'
                  }`}
                >
                  {t(pill.labelKey)}
                </button>
              )
            })}
          </div>
        </div>

        {/* 表单卡片网格（SWR：仅首次加载展示骨架屏，切状态/搜索零闪烁） */}
        {loading && !hasLoadedOnce ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-44 rounded-2xl bg-block animate-pulse" />
            ))}
          </div>
        ) : forms.length === 0 ? (
          <div className="rounded-2xl bg-block p-12 text-center space-y-3">
            <div className="text-sm font-medium text-foreground">
              {t('emptyForms')}
            </div>
            <p className="text-xs text-text-2">{t('emptyFormsHint')}</p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={openTemplatesModal}
                className="inline-flex h-10 md:h-8 items-center justify-center rounded-xl md:rounded-lg bg-fill-button px-4 text-sm md:text-[13px] font-medium text-foreground whitespace-nowrap shrink-0 fm-hover-fill"
              >
                {t('fromTemplate')}
              </button>
              <button
                type="button"
                onClick={() => void handleCreateBlank()}
                className="inline-flex h-10 md:h-8 items-center justify-center rounded-xl md:rounded-lg bg-brand px-4 text-sm md:text-[13px] font-medium text-white whitespace-nowrap shrink-0 fm-hover-primary"
              >
                {t('newBlankForm')}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {forms.map((form) => {
              const badge = STATUS_BADGE[form.status]
              return (
                <article
                  key={form.id}
                  className="flex flex-col justify-between rounded-2xl bg-block p-4 md:p-5 space-y-4"
                >
                  <div
                    className="space-y-2 cursor-pointer"
                    onClick={() => openFormWorkspace(form, 'design')}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium shrink-0 ${badge.cls}`}
                      >
                        {t(badge.labelKey)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-text-3">
                        {form.settings.accessMode === 'public' ? (
                          <>
                            <Globe className="h-3 w-3 text-primary-text" />
                            {t('accessPublic')}
                          </>
                        ) : form.settings.accessMode === 'password' ? (
                          <>
                            <Lock className="h-3 w-3 text-warning-text" />
                            {t('accessPassword')}
                          </>
                        ) : (
                          <>
                            <Shield className="h-3 w-3 text-info-text" />
                            {t('accessInternal')}
                          </>
                        )}
                      </span>
                    </div>

                    <h2 className="text-base font-semibold text-foreground line-clamp-1">
                      {form.title}
                    </h2>
                    <p className="text-xs text-text-2 line-clamp-2 min-h-[2.25rem] leading-relaxed">
                      {form.description || '—'}
                    </p>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-separator">
                    <div className="flex items-center justify-between text-xs text-text-2">
                      <span className="font-medium text-foreground tabular-nums">
                        {form.responseCount} {t('responsesUnit')}
                      </span>
                      <span className="text-text-3">
                        {form.fields.length} {t('statsFields')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openFormWorkspace(form, 'design')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-fill px-2.5 text-xs font-medium text-foreground fm-hover-fill whitespace-nowrap shrink-0"
                      >
                        <FileEdit className="h-3.5 w-3.5 shrink-0" />
                        {t('actionDesign')}
                      </button>
                      <button
                        type="button"
                        onClick={() => openFormWorkspace(form, 'analytics')}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-fill px-2.5 text-xs font-medium text-foreground fm-hover-fill whitespace-nowrap shrink-0"
                      >
                        <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                        {t('actionResponses')}
                      </button>
                      <button
                        type="button"
                        onClick={() => openShareModal(form)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary-soft px-2.5 text-xs font-medium text-primary-text whitespace-nowrap shrink-0"
                      >
                        <Share2 className="h-3.5 w-3.5 shrink-0" />
                        {t('actionShare')}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleSubscription(form)}
                        className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          isSubscribed(form)
                            ? 'bg-primary-soft text-primary-text'
                            : 'bg-fill text-text-2 fm-hover-fill'
                        }`}
                        title={isSubscribed(form) ? t('subscribed') : t('subscribe')}
                      >
                        {isSubscribed(form) ? (
                          <BellRing className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Bell className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {isSubscribed(form) ? t('subscribed') : t('subscribe')}
                      </button>

                      <div className="ml-auto flex items-center gap-1">
                        {form.status === 'published' ? (
                          <button
                            type="button"
                            onClick={() => void handleStatusChange(form, 'paused')}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-text-2 fm-hover-fill shrink-0"
                            title={t('actionPause')}
                          >
                            <PauseCircle className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleStatusChange(form, 'published')}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-primary-text fm-hover-fill shrink-0"
                            title={t('actionPublish')}
                          >
                            <PlayCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDuplicate(form)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-text-2 fm-hover-fill shrink-0"
                          title={t('actionDuplicate')}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        {form.status !== 'archived' ? (
                          <button
                            type="button"
                            onClick={() => void handleStatusChange(form, 'archived')}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-text-2 fm-hover-fill shrink-0"
                            title={t('actionArchive')}
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleStatusChange(form, 'draft')}
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-fill text-primary-text fm-hover-fill shrink-0"
                            title={t('actionUnarchive')}
                          >
                            <ArchiveRestore className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(form)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-danger-soft text-danger-text shrink-0"
                          title={t('actionDelete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </main>

      {templatesEverOpened ? (
        <Suspense fallback={null}>
          <TemplatesModal
            open={showTemplates}
            templates={templates}
            onClose={() => setShowTemplates(false)}
            onSelect={(tpl) => void handleCreateFromTemplate(tpl)}
          />
        </Suspense>
      ) : null}

      {shareEverOpened ? (
        <Suspense fallback={null}>
          <ShareModal
            form={shareTarget}
            onClose={() => setShareTarget(null)}
            onPublish={async (f) => handleStatusChange(f, 'published')}
          />
        </Suspense>
      ) : null}
    </div>
  )
}
