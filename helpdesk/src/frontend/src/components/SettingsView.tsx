import { useEffect, useRef, useState } from 'react'
import {
  Bell,
  BookOpen,
  CheckCircle2,
  Headset,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { PriorityBadge, UserChip } from '@/components/TicketBadges'
import {
  createCannedApi,
  createFaqApi,
  createQueueApi,
  deleteCannedApi,
  deleteFaqApi,
  deleteQueueApi,
  savePortalSettingsApi,
  saveSlaPoliciesApi,
  sendTestBotNotifyApi,
  updateFaqApi,
  updateQueueApi,
  uploadPortalLogoApi,
} from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  pickDooTaskUsers,
  resolveUserProfilesBatch,
  showToast,
  useDooTask,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  CannedResponse,
  FaqArticle,
  PortalSettings,
  QueueAssignMode,
  QueueItem,
  SlaPolicy,
  UserLite,
} from '@/lib/types'

export function SettingsView({
  queues,
  slaPolicies,
  cannedResponses,
  faqs,
  portalSettings,
  botReady,
  initialFaqId,
  onInitialFaqConsumed,
  onQueuesChange,
  onSlaChange,
  onCannedChange,
  onFaqsChange,
  onPortalChange,
}: {
  queues: Array<QueueItem>
  slaPolicies: Array<SlaPolicy>
  cannedResponses: Array<CannedResponse>
  faqs: Array<FaqArticle>
  portalSettings: PortalSettings
  botReady: boolean
  initialFaqId?: string | null
  onInitialFaqConsumed?: () => void
  onQueuesChange: (q: Array<QueueItem>) => void
  onSlaChange: (p: Array<SlaPolicy>) => void
  onCannedChange: (c: Array<CannedResponse>) => void
  onFaqsChange: (f: Array<FaqArticle>) => void
  onPortalChange: (p: PortalSettings) => void
}) {
  const { t } = useLocale()
  const { hosted } = useDooTask()
  const [localSla, setLocalSla] = useState<Array<SlaPolicy>>(slaPolicies)
  const [savingSla, setSavingSla] = useState(false)

  const [newQueueName, setNewQueueName] = useState('')
  const [newQueueColor, setNewQueueColor] = useState('#84C56A')
  const [addingQueue, setAddingQueue] = useState(false)

  const [editingQueueId, setEditingQueueId] = useState<string | null>(null)
  const [editAssignMode, setEditAssignMode] =
    useState<QueueAssignMode>('manual')
  const [editAgentIds, setEditAgentIds] = useState<Array<number>>([])
  const [savingQueue, setSavingQueue] = useState(false)
  const [userProfiles, setUserProfiles] = useState<Record<number, UserLite>>({})

  const [newCannedTitle, setNewCannedTitle] = useState('')
  const [newCannedContent, setNewCannedContent] = useState('')
  const [addingCanned, setAddingCanned] = useState(false)

  const [testingBot, setTestingBot] = useState(false)
  const [localBotReady, setLocalBotReady] = useState(botReady)

  const [portalTitle, setPortalTitle] = useState(portalSettings.title)
  const [portalSubtitle, setPortalSubtitle] = useState(portalSettings.subtitle)
  const [portalDefaultQueue, setPortalDefaultQueue] = useState(
    portalSettings.defaultQueueId || queues[0]?.id || 'q_tech',
  )
  const [portalLogoUrl, setPortalLogoUrl] = useState(
    portalSettings.logoUrl || '',
  )
  const [portalLogoBroken, setPortalLogoBroken] = useState(false)
  const [uploadingLogo, setUploadingLogo] = useState(false)
  const [savingPortal, setSavingPortal] = useState(false)

  useEffect(() => {
    setPortalTitle(portalSettings.title)
    setPortalSubtitle(portalSettings.subtitle)
    setPortalDefaultQueue(
      portalSettings.defaultQueueId || queues[0]?.id || 'q_tech',
    )
    setPortalLogoUrl(portalSettings.logoUrl || '')
    setPortalLogoBroken(false)
  }, [portalSettings, queues])

  const handleUploadPortalLogo = async (file: File) => {
    setUploadingLogo(true)
    try {
      const res = await uploadPortalLogoApi(file)
      setPortalLogoUrl(res.logoUrl)
      setPortalLogoBroken(false)
      await showToast('success', '图标已上传，点击「保存门户设置」生效')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploadingLogo(false)
    }
  }

  const handleSavePortalBranding = async () => {
    setSavingPortal(true)
    try {
      const res = await savePortalSettingsApi({
        title: portalTitle.trim() || '自助服务与工单提交门户',
        subtitle: portalSubtitle.trim(),
        defaultQueueId: portalDefaultQueue,
        logoUrl: portalLogoUrl.trim(),
      })
      onPortalChange(res.portalSettings)
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingPortal(false)
    }
  }

  const [faqModalOpen, setFaqModalOpen] = useState(false)
  const { mounted: faqModalMounted, state: faqModalState } =
    useAnimatedPresence(faqModalOpen, 180)
  const [editingFaq, setEditingFaq] = useState<FaqArticle | null>(null)
  const frozenEditingFaqRef = useRef<FaqArticle | null>(editingFaq)
  if (faqModalOpen) frozenEditingFaqRef.current = editingFaq
  const activeEditingFaq = faqModalOpen
    ? editingFaq
    : frozenEditingFaqRef.current
  const [faqTitle, setFaqTitle] = useState('')
  const [faqKeywords, setFaqKeywords] = useState('')
  const [faqContent, setFaqContent] = useState('')
  const [faqQueueId, setFaqQueueId] = useState<string>('none')
  const [faqPublished, setFaqPublished] = useState(true)
  const [savingFaq, setSavingFaq] = useState(false)

  useBackLayer(faqModalOpen, () => setFaqModalOpen(false))

  const openCreateFaq = () => {
    setEditingFaq(null)
    setFaqTitle('')
    setFaqKeywords('')
    setFaqContent('')
    setFaqQueueId('none')
    setFaqPublished(true)
    setFaqModalOpen(true)
  }

  const openEditFaq = (f: FaqArticle) => {
    setEditingFaq(f)
    setFaqTitle(f.title)
    setFaqKeywords(f.keywords)
    setFaqContent(f.content)
    setFaqQueueId(f.queueId || 'none')
    setFaqPublished(f.published)
    setFaqModalOpen(true)
  }

  useEffect(() => {
    if (!initialFaqId) return
    const target = faqs.find((f) => f.id === initialFaqId)
    if (target) {
      openEditFaq(target)
      onInitialFaqConsumed?.()
    }
  }, [initialFaqId, faqs, onInitialFaqConsumed])

  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!faqTitle.trim() || !faqContent.trim()) return
    setSavingFaq(true)
    try {
      const payload = {
        title: faqTitle.trim(),
        content: faqContent.trim(),
        keywords: faqKeywords.trim(),
        queueId: faqQueueId === 'none' ? null : faqQueueId,
        published: faqPublished,
      }
      const res = editingFaq
        ? await updateFaqApi(editingFaq.id, payload)
        : await createFaqApi(payload)
      onFaqsChange(res.faqs)
      setFaqModalOpen(false)
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingFaq(false)
    }
  }

  const handleToggleFaqPublished = async (f: FaqArticle) => {
    try {
      const res = await updateFaqApi(f.id, { published: !f.published })
      onFaqsChange(res.faqs)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleDeleteFaq = async (f: FaqArticle) => {
    const ok = await confirmAction({
      title: t('faqSectionTitle'),
      content: `确定删除 FAQ「${f.title}」？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await deleteFaqApi(f.id)
      onFaqsChange(res.faqs)
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  useEffect(() => {
    const allIds = Array.from(
      new Set(queues.flatMap((q) => q.agentUserIds ?? [])),
    )
    if (allIds.length === 0) return
    resolveUserProfilesBatch(allIds)
      .then((users) => setUserProfiles((prev) => ({ ...prev, ...users })))
      .catch(() => {})
  }, [queues])

  const openQueueEditor = (q: QueueItem) => {
    if (editingQueueId === q.id) {
      setEditingQueueId(null)
      return
    }
    setEditingQueueId(q.id)
    setEditAssignMode(q.assignMode ?? 'manual')
    setEditAgentIds(q.agentUserIds ?? [])
  }

  const handlePickQueueAgents = async () => {
    const picked = await pickDooTaskUsers({
      selected: editAgentIds,
      max: 20,
    })
    if (!picked) {
      if (!hosted) {
        await showToast('info', '请在工作台应用内使用选人组件')
      }
      return
    }
    const nextIds = picked.map((u) => u.userid)
    setEditAgentIds(nextIds)
    const mapPatch: Record<number, UserLite> = {}
    for (const u of picked) mapPatch[u.userid] = u
    setUserProfiles((prev) => ({ ...prev, ...mapPatch }))
  }

  const handleSaveQueueConfig = async (queueId: string) => {
    setSavingQueue(true)
    try {
      const res = await updateQueueApi(queueId, {
        assignMode: editAssignMode,
        agentUserIds: editAgentIds,
      })
      onQueuesChange(res.queues)
      setEditingQueueId(null)
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSavingQueue(false)
    }
  }

  const handleSaveSla = async () => {
    setSavingSla(true)
    try {
      const res = await saveSlaPoliciesApi(localSla)
      setLocalSla(res.slaPolicies)
      onSlaChange(res.slaPolicies)
      await showToast('success', t('saved'))
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setSavingSla(false)
    }
  }

  const handleAddQueue = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newQueueName.trim()) return
    setAddingQueue(true)
    try {
      const res = await createQueueApi({
        name: newQueueName.trim(),
        description: '',
        color: newQueueColor,
      })
      onQueuesChange(res.queues)
      setNewQueueName('')
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setAddingQueue(false)
    }
  }

  const handleDeleteQueue = async (q: QueueItem) => {
    const ok = await confirmAction({
      title: t('settingsQueuesTitle'),
      content: `确定删除队列「${q.name}」？该队列下的工单将自动归入默认队列。`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await deleteQueueApi(q.id)
      onQueuesChange(res.queues)
      if (editingQueueId === q.id) setEditingQueueId(null)
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleAddCanned = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newCannedTitle.trim() || !newCannedContent.trim()) return
    setAddingCanned(true)
    try {
      const res = await createCannedApi({
        title: newCannedTitle.trim(),
        content: newCannedContent.trim(),
        category: '通用',
      })
      onCannedChange(res.cannedResponses)
      setNewCannedTitle('')
      setNewCannedContent('')
      await showToast('success', t('saved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setAddingCanned(false)
    }
  }

  const handleDeleteCanned = async (id: string, title: string) => {
    const ok = await confirmAction({
      title: t('settingsCannedTitle'),
      content: `确定删除快捷回复「${title}」？`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      const res = await deleteCannedApi(id)
      onCannedChange(res.cannedResponses)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const handleTestBot = async () => {
    setTestingBot(true)
    try {
      const res = await sendTestBotNotifyApi()
      setLocalBotReady(res.botReady)
      await showToast(
        res.sent ? 'success' : 'info',
        res.sent
          ? '测试告警已发送至消息对话'
          : '本地独立模式未连接主程序机器人',
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setTestingBot(false)
    }
  }

  const modeBadgeClass = (mode: QueueAssignMode) => {
    if (mode === 'round_robin')
      return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
    if (mode === 'least_loaded')
      return 'bg-[var(--info-soft)] text-[var(--info-text)]'
    return 'bg-[var(--fill)] text-[var(--text-2)]'
  }

  return (
    <div className="space-y-4 hd-safe-bottom">
      {/* SLA Policies */}
      <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('settingsSlaTitle')}
          </h3>
          <button
            type="button"
            disabled={savingSla}
            onClick={() => void handleSaveSla()}
            className="inline-flex h-10 md:h-8 min-w-[76px] items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary whitespace-nowrap shrink-0"
          >
            {savingSla && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{savingSla ? t('saving') : t('save')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {localSla.map((p, idx) => (
            <div
              key={p.priority}
              className="rounded-xl bg-[var(--block-2)] p-3 space-y-2"
            >
              <PriorityBadge priority={p.priority} />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                    {t('settingsSlaFr')}
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={43200}
                    value={p.firstResponseMinutes}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 5
                      setLocalSla((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, firstResponseMinutes: val }
                            : item,
                        ),
                      )
                    }}
                    className="hd-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                    {t('settingsSlaRes')}
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={129600}
                    value={p.resolutionMinutes}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 10
                      setLocalSla((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, resolutionMinutes: val }
                            : item,
                        ),
                      )
                    }}
                    className="hd-input"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Portal & Bot */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('settingsPortalTitle')}
            </h3>
            <button
              type="button"
              disabled={savingPortal}
              onClick={() => void handleSavePortalBranding()}
              className="inline-flex h-10 md:h-8 min-w-[96px] items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {savingPortal && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>保存门户设置</span>
            </button>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
            <span className="text-xs font-medium text-[var(--text)]">
              {t('settingsPortalEnabled')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={portalSettings.enabled}
              onClick={() => {
                void savePortalSettingsApi({
                  enabled: !portalSettings.enabled,
                }).then((res) => {
                  onPortalChange(res.portalSettings)
                  void showToast('success', t('saved'))
                })
              }}
              className="hd-switch"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-[var(--block-2)] p-3">
            {portalLogoUrl && !portalLogoBroken ? (
              <img
                src={portalLogoUrl}
                alt="Portal Logo"
                onError={() => setPortalLogoBroken(true)}
                className="h-11 w-11 rounded-xl object-cover bg-[var(--block)] shrink-0"
              />
            ) : (
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--brand)] text-white shrink-0">
                <Headset className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-xs font-medium text-[var(--text)]">
                门户品牌图标（Logo）
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                支持 PNG / JPG / WebP / GIF，大小 ≤ 2MB
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="inline-flex h-9 md:h-8 cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0">
                {uploadingLogo ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                <span>上传图标</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  disabled={uploadingLogo}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) {
                      void handleUploadPortalLogo(f)
                      e.target.value = ''
                    }
                  }}
                />
              </label>
              {portalLogoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setPortalLogoUrl('')
                    setPortalLogoBroken(false)
                  }}
                  title="恢复默认图标"
                  className="inline-flex h-9 md:h-8 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs text-[var(--text-2)] hd-hover-fill whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3 w-3 shrink-0" />
                  <span>恢复默认图标</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                门户标题
              </label>
              <input
                type="text"
                value={portalTitle}
                onChange={(e) => setPortalTitle(e.target.value)}
                placeholder="自助服务与工单提交门户"
                className="hd-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                门户副标题
              </label>
              <input
                type="text"
                value={portalSubtitle}
                onChange={(e) => setPortalSubtitle(e.target.value)}
                placeholder="无需登录即可提交支持请求，并通过专属查询码实时跟踪处理进展。"
                className="hd-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-3)]">
                默认分类队列
              </label>
              <AppSelect
                value={portalDefaultQueue}
                onValueChange={setPortalDefaultQueue}
                className="w-full"
                options={queues.map((q) => ({
                  value: q.id,
                  label: q.name,
                  dotColor: q.color,
                }))}
              />
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('settingsBotTitle')}
          </h3>
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
              <CheckCircle2
                className={`h-4 w-4 shrink-0 ${
                  localBotReady
                    ? 'text-[var(--primary-text)]'
                    : 'text-[var(--text-3)]'
                }`}
              />
              <span>{localBotReady ? t('botReady') : t('botPending')}</span>
            </div>
            <button
              type="button"
              disabled={testingBot}
              onClick={() => void handleTestBot()}
              className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
            >
              {testingBot ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Bell className="h-3.5 w-3.5" />
              )}
              <span>{t('testBotNotify')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Queues & Smart Auto-Assignment */}
      <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text)]">
          {t('settingsQueuesTitle')}
        </h3>
        <div className="space-y-2.5">
          {queues.map((q) => {
            const isEditing = editingQueueId === q.id
            const mode = q.assignMode ?? 'manual'
            const agentCount = q.agentUserIds?.length ?? 0
            return (
              <div
                key={q.id}
                className="rounded-xl bg-[var(--block-2)] p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: q.color }}
                    />
                    <span className="text-sm font-medium text-[var(--text)]">
                      {q.name}
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${modeBadgeClass(mode)}`}
                    >
                      {t(`assign_${mode}`)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                      <Users className="h-3 w-3" />
                      {t('queueAgentsCount', { n: agentCount })}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openQueueEditor(q)}
                      className="inline-flex h-9 md:h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
                    >
                      <Settings2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('editQueue')}</span>
                    </button>
                    {queues.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteQueue(q)}
                        className="inline-flex h-9 w-9 md:h-8 md:w-8 items-center justify-center rounded-lg text-[var(--text-3)] hover:text-[var(--danger-text)] shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="space-y-3 pt-2.5 border-t border-[var(--separator)]">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1 min-w-0">
                        <label className="block text-xs font-medium text-[var(--text-2)]">
                          {t('assignModeLabel')}
                        </label>
                        <AppSelect
                          value={editAssignMode}
                          onValueChange={(v) =>
                            setEditAssignMode(v as QueueAssignMode)
                          }
                          className="w-full"
                          options={[
                            { value: 'manual', label: t('assign_manual') },
                            {
                              value: 'round_robin',
                              label: t('assign_round_robin'),
                            },
                            {
                              value: 'least_loaded',
                              label: t('assign_least_loaded'),
                            },
                          ]}
                        />
                      </div>

                      <div className="space-y-1 min-w-0">
                        <label className="block text-xs font-medium text-[var(--text-2)]">
                          {t('queueAgentsLabel')}
                        </label>
                        <div className="flex min-h-10 md:min-h-8 w-full min-w-0 flex-wrap items-center justify-between gap-2 rounded-[10px] md:rounded-lg bg-[var(--fill)] px-2.5 py-1">
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                            {editAgentIds.length === 0 ? (
                              <span className="truncate text-xs text-[var(--text-3)]">
                                {t('queueAgentsFallbackHint')}
                              </span>
                            ) : (
                              editAgentIds.map((uid) => {
                                const profile = userProfiles[uid]
                                return (
                                  <span
                                    key={uid}
                                    className="inline-flex items-center gap-1 rounded-full bg-[var(--block)] py-0.5 pl-1 pr-1.5"
                                  >
                                    <UserChip
                                      userid={uid}
                                      name={profile?.nickname || `用户#${uid}`}
                                      avatar={profile?.avatar}
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditAgentIds((prev) =>
                                          prev.filter((id) => id !== uid),
                                        )
                                      }
                                      className="text-[var(--text-3)] hover:text-[var(--danger-text)] shrink-0"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </span>
                                )
                              })
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handlePickQueueAgents()}
                            className="inline-flex h-7 md:h-6 items-center gap-1 rounded-md bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] whitespace-nowrap shrink-0"
                          >
                            <UserPlus className="h-3 w-3 shrink-0" />
                            <span>{t('pickQueueAgents')}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingQueueId(null)}
                        className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
                      >
                        {t('cancel')}
                      </button>
                      <button
                        type="button"
                        disabled={savingQueue}
                        onClick={() => void handleSaveQueueConfig(q.id)}
                        className="inline-flex h-10 md:h-8 min-w-[76px] items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary whitespace-nowrap shrink-0"
                      >
                        {savingQueue && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>{t('save')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <form
          onSubmit={(e) => void handleAddQueue(e)}
          className="flex flex-wrap items-center gap-2 pt-1"
        >
          <input
            type="color"
            value={newQueueColor}
            onChange={(e) => setNewQueueColor(e.target.value)}
            className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent"
          />
          <input
            type="text"
            value={newQueueName}
            onChange={(e) => setNewQueueName(e.target.value)}
            placeholder="新队列名称..."
            className="hd-input flex-1 min-w-[160px]"
          />
          <button
            type="submit"
            disabled={addingQueue || !newQueueName.trim()}
            className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('addQueue')}</span>
          </button>
        </form>
      </div>

      {/* Canned Responses */}
      <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text)]">
          {t('settingsCannedTitle')}
        </h3>
        <div className="space-y-2">
          {cannedResponses.map((cr) => (
            <div
              key={cr.id}
              className="flex items-start justify-between gap-2 rounded-xl bg-[var(--block-2)] p-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs font-semibold text-[var(--text)]">
                  {cr.title}
                </div>
                <p className="whitespace-pre-wrap text-xs text-[var(--text-2)]">
                  {cr.content}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDeleteCanned(cr.id, cr.title)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:text-[var(--danger-text)] shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => void handleAddCanned(e)}
          className="space-y-2 pt-2 border-t border-[var(--separator)]"
        >
          <input
            type="text"
            value={newCannedTitle}
            onChange={(e) => setNewCannedTitle(e.target.value)}
            placeholder="快捷回复标题..."
            className="hd-input"
          />
          <textarea
            value={newCannedContent}
            onChange={(e) => setNewCannedContent(e.target.value)}
            placeholder="快捷回复正文..."
            rows={2}
            className="hd-textarea"
          />
          <button
            type="submit"
            disabled={
              addingCanned ||
              !newCannedTitle.trim() ||
              !newCannedContent.trim()
            }
            className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('addCanned')}</span>
          </button>
        </form>
      </div>

      {/* FAQ Knowledge Base */}
      <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <BookOpen className="h-4 w-4 text-[var(--primary-text)]" />
            <h3 className="text-sm font-semibold text-[var(--text)]">
              {t('faqSectionTitle')} ({faqs.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={openCreateFaq}
            className="inline-flex h-9 md:h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white hd-hover-primary whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('faqAddBtn')}</span>
          </button>
        </div>

        <div className="space-y-2">
          {faqs.map((f) => {
            const qObj = queues.find((q) => q.id === f.queueId)
            return (
              <div
                key={f.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-[var(--block-2)] p-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {f.title}
                    </span>
                    {qObj && (
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill)] px-2 py-0.5 text-[10px] text-[var(--text-2)]">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: qObj.color }}
                        />
                        {qObj.name}
                      </span>
                    )}
                  </div>
                  <p className="line-clamp-2 whitespace-pre-wrap text-xs text-[var(--text-2)]">
                    {f.content}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-3)]">
                    <span className="text-[var(--primary-text)]">
                      {t('faqHelpfulCount', { n: f.helpfulCount })}
                    </span>
                    <span>{t('faqUsageCount', { n: f.usageCount })}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={f.published}
                    title={t('faqPublishedLabel')}
                    onClick={() => void handleToggleFaqPublished(f)}
                    className="hd-switch"
                  />
                  <button
                    type="button"
                    onClick={() => openEditFaq(f)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] hd-hover-fill"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteFaq(f)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* FAQ Create / Edit Modal */}
      {faqModalMounted && (
        <div
          data-state={faqModalState}
          className="fixed inset-0 z-50 flex items-center justify-center hd-backdrop px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
          onClick={() => setFaqModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            data-state={faqModalState}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)] shadow-[var(--overlay-shadow)] hd-modal-panel"
          >
            <div className="flex shrink-0 items-center gap-2 px-5 py-4 border-b border-[var(--separator)]">
              <button
                type="button"
                onClick={() => setFaqModalOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hd-hover-fill"
              >
                <X className="h-4 w-4" />
              </button>
              <h3 className="text-base font-semibold text-[var(--text)]">
                {activeEditingFaq ? t('faqEditTitle') : t('faqNewTitle')}
              </h3>
            </div>

            <form
              onSubmit={(e) => void handleSaveFaq(e)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="flex-1 overflow-y-auto p-5 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('faqTitleLabel')} *
                </label>
                <input
                  type="text"
                  value={faqTitle}
                  onChange={(e) => setFaqTitle(e.target.value)}
                  className="hd-input"
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('faqQueueLabel')}
                  </label>
                  <AppSelect
                    value={faqQueueId}
                    onValueChange={setFaqQueueId}
                    className="w-full"
                    options={[
                      { value: 'none', label: t('faqQueueNone') },
                      ...queues.map((q) => ({
                        value: q.id,
                        label: q.name,
                        dotColor: q.color,
                      })),
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('faqKeywordsLabel')}
                  </label>
                  <input
                    type="text"
                    value={faqKeywords}
                    onChange={(e) => setFaqKeywords(e.target.value)}
                    placeholder="密码,登录,重置"
                    className="hd-input"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('faqContentLabel')} *
                </label>
                <textarea
                  value={faqContent}
                  onChange={(e) => setFaqContent(e.target.value)}
                  rows={5}
                  className="hd-textarea"
                  required
                />
              </div>

              <div className="flex items-center justify-between rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
                <span className="text-xs font-medium text-[var(--text)]">
                  {t('faqPublishedLabel')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={faqPublished}
                  onClick={() => setFaqPublished((v) => !v)}
                  className="hd-switch"
                />
              </div>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-2 px-5 py-3 border-t border-[var(--separator)]">
                <button
                  type="button"
                  onClick={() => setFaqModalOpen(false)}
                  className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingFaq || !faqTitle.trim() || !faqContent.trim()}
                  className="inline-flex h-10 md:h-8 min-w-[80px] items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white hd-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {savingFaq && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>{t('save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
