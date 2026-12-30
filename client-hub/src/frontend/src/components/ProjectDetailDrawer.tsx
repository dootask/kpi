import { useEffect, useMemo, useState } from 'react'
import {
  BookmarkPlus,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  History,
  Link2,
  ListTodo,
  Lock,
  MessageSquare,
  Milestone,
  Package,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Send,
  Share2,
  Shield,
  Trash2,
} from 'lucide-react'
import { clientHubApi } from '@/lib/api'
import {
  confirmAction,
  copyToClipboard,
  openExternalUrl,
  openHostAddTask,
  showToast,
} from '@/lib/dootask'
import { buildPortalUrl } from '@/lib/embed'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { useUsers } from '@/lib/use-users'
import type {
  ClientRequestRecord,
  DeliverableRecord,
  MilestoneRecord,
  ProjectDetailResponse,
  ProjectRecord,
  TemplateCategory,
  UpdateVisibility,
} from '@/lib/types'
import { formatBytes, formatDate, formatDateTime } from '@/lib/utils'
import { AppSelect } from './AppSelect'
import { ClientRequestFormDrawer } from './ClientRequestFormDrawer'
import { DeliverableFormDrawer } from './DeliverableFormDrawer'
import { Drawer } from './Drawer'
import { MilestoneFormDrawer } from './MilestoneFormDrawer'
import { Modal } from './Modal'
import {
  PrintDocumentModal,
  type PrintDocumentTarget,
} from './PrintDocumentModal'
import {
  ClientRequestStatusBadge,
  MilestoneStatusBadge,
  ProjectStatusBadge,
} from './StatusBadges'
import { UserChip } from './UserChip'

export type ProjectDetailTab =
  | 'milestones'
  | 'requests'
  | 'deliverables'
  | 'updates'
  | 'comments'
  | 'security'

export function ProjectDetailDrawer({
  open,
  projectId,
  initialTab = 'milestones',
  onOpenChange,
  onEditProject,
  onOpenShare,
  onTemplatesChanged,
  onProjectChanged,
  onProjectDeleted,
}: {
  open: boolean
  projectId: string | null
  initialTab?: ProjectDetailTab
  onOpenChange: (open: boolean) => void
  onEditProject: (project: ProjectRecord) => void
  onOpenShare: (project: ProjectRecord) => void
  onTemplatesChanged?: () => void
  onProjectChanged: () => void
  onProjectDeleted: () => void
}) {
  const { t, locale } = useI18n()
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<ProjectDetailTab>(initialTab)

  // Nested drawers & modals
  const [msDrawerOpen, setMsDrawerOpen] = useState(false)
  const [editingMilestone, setEditingMilestone] = useState<MilestoneRecord | null>(
    null,
  )
  const [reqDrawerOpen, setReqDrawerOpen] = useState(false)
  const [editingRequest, setEditingRequest] =
    useState<ClientRequestRecord | null>(null)
  const [delDrawerOpen, setDelDrawerOpen] = useState(false)

  // Reject client request modal
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectTarget, setRejectTarget] = useState<ClientRequestRecord | null>(
    null,
  )
  const [rejectNote, setRejectNote] = useState('')
  const [submittingReview, setSubmittingReview] = useState(false)

  // Save project as template modal
  const [saveTplOpen, setSaveTplOpen] = useState(false)
  const [tplName, setTplName] = useState('')
  const [tplDesc, setTplDesc] = useState('')
  const [tplCategory, setTplCategory] = useState<TemplateCategory>('custom')
  const [savingTpl, setSavingTpl] = useState(false)

  // Print A4 preview modal
  const [printOpen, setPrintOpen] = useState(false)
  const [printTarget, setPrintTarget] = useState<PrintDocumentTarget | null>(
    null,
  )

  // Inline update form
  const [updateTitle, setUpdateTitle] = useState('')
  const [updateContent, setUpdateContent] = useState('')
  const [updateVisibility, setUpdateVisibility] =
    useState<UpdateVisibility>('client')
  const [postingUpdate, setPostingUpdate] = useState(false)

  // Inline comment form
  const [commentText, setCommentText] = useState('')
  const [postingComment, setPostingComment] = useState(false)
  const [resettingToken, setResettingToken] = useState(false)

  const frozenDetail = useFrozenSnapshot(detail, open)
  const activeDetail = open ? detail ?? frozenDetail : frozenDetail

  async function loadDetail(id: string, markRead = false) {
    setLoading(true)
    try {
      const data = await clientHubApi.getProjectDetail(id, markRead)
      setDetail(data)
      if (markRead) {
        onProjectChanged()
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Load failed', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open || !projectId) return
    setTab(initialTab)
    void loadDetail(projectId, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, projectId, initialTab])

  const userIds = useMemo(() => {
    if (!activeDetail) return []
    const ids: number[] = []
    if (activeDetail.project.ownerId > 0) ids.push(activeDetail.project.ownerId)
    for (const m of activeDetail.milestones) {
      if (m.ownerId > 0) ids.push(m.ownerId)
    }
    return ids
  }, [activeDetail])

  const userOf = useUsers(userIds)

  const groupedDeliverables = useMemo(() => {
    const map = new Map<string, DeliverableRecord[]>()
    if (!activeDetail) return []
    for (const d of activeDetail.deliverables) {
      const key = d.packageName || t('fieldPackageNamePh')
      const arr = map.get(key) ?? []
      arr.push(d)
      map.set(key, arr)
    }
    return Array.from(map.entries())
  }, [activeDetail, t])

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const portalUrl = activeDetail
    ? buildPortalUrl(origin, activeDetail.project.shareToken)
    : ''

  async function handleDeleteProject() {
    if (!activeDetail) return
    const ok = await confirmAction({
      title: t('confirmDeleteProjectTitle'),
      message: t('confirmDeleteProjectMsg', { name: activeDetail.project.name }),
      confirmText: t('delete'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await clientHubApi.deleteProject(activeDetail.project.id)
      showToast(t('projectDeleted'), 'success')
      onOpenChange(false)
      onProjectDeleted()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    }
  }

  async function handleDeleteMilestone(ms: MilestoneRecord) {
    if (!activeDetail) return
    const ok = await confirmAction({
      title: t('confirmDeleteMilestoneTitle'),
      message: t('confirmDeleteMilestoneMsg', { title: ms.title }),
      confirmText: t('delete'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await clientHubApi.deleteMilestone(activeDetail.project.id, ms.id)
      showToast(t('milestoneDeleted'), 'success')
      await loadDetail(activeDetail.project.id)
      onProjectChanged()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    }
  }

  async function handleDeleteDeliverable(del: DeliverableRecord) {
    if (!activeDetail) return
    const ok = await confirmAction({
      title: t('confirmDeleteDeliverableTitle'),
      message: t('confirmDeleteDeliverableMsg', { title: del.title }),
      confirmText: t('delete'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await clientHubApi.deleteDeliverable(activeDetail.project.id, del.id)
      showToast(t('deliverableDeleted'), 'success')
      await loadDetail(activeDetail.project.id)
      onProjectChanged()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    }
  }

  async function handleDownloadInternal(del: DeliverableRecord) {
    if (!activeDetail) return
    try {
      await clientHubApi.downloadInternalDeliverable(activeDetail.project.id, del)
      await loadDetail(activeDetail.project.id)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download failed', 'error')
    }
  }

  async function handlePublishUpdate(e: React.FormEvent) {
    e.preventDefault()
    if (!activeDetail || !updateTitle.trim() || !updateContent.trim()) return
    setPostingUpdate(true)
    try {
      await clientHubApi.createUpdate(activeDetail.project.id, {
        title: updateTitle.trim(),
        content: updateContent.trim(),
        visibility: updateVisibility,
        kind: 'progress',
      })
      setUpdateTitle('')
      setUpdateContent('')
      showToast(t('updateCreated'), 'success')
      await loadDetail(activeDetail.project.id)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Publish failed', 'error')
    } finally {
      setPostingUpdate(false)
    }
  }

  async function handleDeleteUpdate(id: string, title: string) {
    if (!activeDetail) return
    const ok = await confirmAction({
      title: t('confirmDeleteUpdateTitle'),
      message: t('confirmDeleteUpdateMsg', { title }),
      confirmText: t('delete'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await clientHubApi.deleteUpdate(activeDetail.project.id, id)
      showToast(t('updateDeleted'), 'success')
      await loadDetail(activeDetail.project.id)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    }
  }

  async function handleSendComment(e: React.FormEvent) {
    e.preventDefault()
    if (!activeDetail || !commentText.trim()) return
    setPostingComment(true)
    try {
      await clientHubApi.createTeamComment(activeDetail.project.id, {
        content: commentText.trim(),
      })
      setCommentText('')
      showToast(t('commentSent'), 'success')
      await loadDetail(activeDetail.project.id)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Send failed', 'error')
    } finally {
      setPostingComment(false)
    }
  }

  async function handleResetToken() {
    if (!activeDetail) return
    const ok = await confirmAction({
      title: t('confirmResetTokenTitle'),
      message: t('confirmResetTokenMsg'),
      confirmText: t('resetToken'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    setResettingToken(true)
    try {
      await clientHubApi.resetProjectToken(activeDetail.project.id)
      showToast(t('resetTokenSuccess'), 'success')
      await loadDetail(activeDetail.project.id)
      onProjectChanged()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reset failed', 'error')
    } finally {
      setResettingToken(false)
    }
  }

  async function handleDeleteRequest(req: ClientRequestRecord) {
    if (!activeDetail) return
    const ok = await confirmAction({
      title: t('confirmDeleteRequestTitle'),
      message: t('confirmDeleteRequestMsg', { title: req.title }),
      confirmText: t('delete'),
      cancelText: t('cancel'),
      danger: true,
    })
    if (!ok) return
    try {
      await clientHubApi.deleteClientRequest(activeDetail.project.id, req.id)
      showToast(t('requestDeleted'), 'success')
      await loadDetail(activeDetail.project.id)
      onProjectChanged()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed', 'error')
    }
  }

  async function handleApproveRequest(req: ClientRequestRecord) {
    if (!activeDetail) return
    setSubmittingReview(true)
    try {
      await clientHubApi.reviewClientRequest(activeDetail.project.id, req.id, {
        action: 'approve',
      })
      showToast(t('requestApprovedToast'), 'success')
      await loadDetail(activeDetail.project.id)
      onProjectChanged()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed', 'error')
    } finally {
      setSubmittingReview(false)
    }
  }

  async function handleConfirmReject(e: React.FormEvent) {
    e.preventDefault()
    if (!activeDetail || !rejectTarget || !rejectNote.trim()) return
    setSubmittingReview(true)
    try {
      await clientHubApi.reviewClientRequest(
        activeDetail.project.id,
        rejectTarget.id,
        {
          action: 'request_revision',
          reviewNote: rejectNote.trim(),
        },
      )
      showToast(t('requestRejectedToast'), 'success')
      setRejectOpen(false)
      setRejectNote('')
      await loadDetail(activeDetail.project.id)
      onProjectChanged()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed', 'error')
    } finally {
      setSubmittingReview(false)
    }
  }

  async function handleDownloadRequestFile(req: ClientRequestRecord) {
    if (!activeDetail) return
    try {
      await clientHubApi.downloadInternalClientRequest(
        activeDetail.project.id,
        req,
      )
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download failed', 'error')
    }
  }

  async function handleSaveAsTemplate(e: React.FormEvent) {
    e.preventDefault()
    if (!activeDetail || !tplName.trim()) return
    setSavingTpl(true)
    try {
      await clientHubApi.saveProjectAsTemplate(activeDetail.project.id, {
        name: tplName.trim(),
        description: tplDesc.trim(),
        category: tplCategory,
      })
      showToast(t('projectSavedAsTemplate'), 'success')
      setSaveTplOpen(false)
      onTemplatesChanged?.()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed', 'error')
    } finally {
      setSavingTpl(false)
    }
  }

  async function handleConvertMilestoneToTask(ms: MilestoneRecord) {
    if (!activeDetail) return
    const p = activeDetail.project
    const taskName = `[${p.clientName}] ${ms.title}`
    const lines = [
      `${t('fieldProjectName')}：${p.name}`,
      `${t('fieldClientName')}：${p.clientName}${p.contactName ? `（${p.contactName}）` : ''}`,
      `${t('milestoneStatus')}：${t(`ms.${ms.status}`)}`,
      ms.dueDate ? `${t('milestoneDueDate')}：${formatDate(ms.dueDate)}` : '',
      ms.description ? `${t('milestoneDesc')}：${ms.description}` : '',
      ms.acceptanceNote ? `${t('acceptanceNote')}：${ms.acceptanceNote}` : '',
    ].filter(Boolean)
    const content = lines.join('\n')
    const owner = ms.ownerId > 0 ? [ms.ownerId] : p.ownerId > 0 ? [p.ownerId] : undefined
    const times: [string, string] | undefined = ms.dueDate
      ? [
          `${formatDate(new Date().toISOString())} 09:00`,
          `${formatDate(ms.dueDate)} 18:00`,
        ]
      : undefined
    const res = await openHostAddTask({ name: taskName, content, owner, times })
    if (res === 'opened') {
      showToast(t('taskDialogOpened'), 'success')
    } else {
      await copyToClipboard(`${taskName}\n\n${content}`)
      showToast(t('taskStandaloneCopied'), 'info')
    }
  }

  async function handleConvertRequestToTask(req: ClientRequestRecord) {
    if (!activeDetail) return
    const p = activeDetail.project
    const taskName = `[${t('tabRequests')}] ${p.clientName} · ${req.title}`
    const lines = [
      `${t('fieldProjectName')}：${p.name}`,
      `${t('fieldClientName')}：${p.clientName}${p.contactName ? `（${p.contactName}）` : ''}`,
      `${t('requestKind')}：${t(`reqKind.${req.kind}`)}`,
      `${t('colStatus')}：${t(`reqStatus.${req.status}`)}`,
      req.dueDate ? `${t('requestDueDate')}：${formatDate(req.dueDate)}` : '',
      req.description ? `${t('requestDesc')}：${req.description}` : '',
      req.reviewNote ? `${t('revisionNoticeLabel')}：${req.reviewNote}` : '',
    ].filter(Boolean)
    const content = lines.join('\n')
    const owner = p.ownerId > 0 ? [p.ownerId] : undefined
    const times: [string, string] | undefined = req.dueDate
      ? [
          `${formatDate(new Date().toISOString())} 09:00`,
          `${formatDate(req.dueDate)} 18:00`,
        ]
      : undefined
    const res = await openHostAddTask({ name: taskName, content, owner, times })
    if (res === 'opened') {
      showToast(t('taskDialogOpened'), 'success')
    } else {
      await copyToClipboard(`${taskName}\n\n${content}`)
      showToast(t('taskStandaloneCopied'), 'info')
    }
  }

  const pendingReviewCount =
    activeDetail?.clientRequests.filter((r) => r.status === 'submitted')
      .length ?? 0

  const tabs: Array<{
    id: ProjectDetailTab
    label: string
    count?: number
    highlight?: boolean
  }> = [
    {
      id: 'milestones',
      label: t('tabMilestones'),
      count: activeDetail?.milestones.length,
    },
    {
      id: 'requests',
      label: t('tabRequests'),
      count:
        pendingReviewCount > 0
          ? pendingReviewCount
          : activeDetail?.clientRequests.length,
      highlight: pendingReviewCount > 0,
    },
    {
      id: 'deliverables',
      label: t('tabDeliverables'),
      count: activeDetail?.deliverables.length,
    },
    {
      id: 'updates',
      label: t('tabUpdates'),
      count: activeDetail?.updates.length,
    },
    {
      id: 'comments',
      label: t('tabComments'),
      count: activeDetail?.comments.length,
    },
    { id: 'security', label: t('tabSecurity') },
  ]

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={onOpenChange}
        title={activeDetail?.project.name ?? t('loading')}
        description={
          activeDetail
            ? `${activeDetail.project.clientName}${activeDetail.project.contactName ? ` · ${activeDetail.project.contactName}` : ''}`
            : undefined
        }
        sizeClassName="md:max-w-2xl"
        footer={
          activeDetail ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onEditProject(activeDetail.project)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>{t('edit')}</span>
                </button>
                <button
                  type="button"
                  data-testid="save-as-template-btn"
                  onClick={() => {
                    setTplName(`${activeDetail.project.name} 模板`)
                    setTplDesc(activeDetail.project.description || '')
                    setTplCategory('custom')
                    setSaveTplOpen(true)
                  }}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('saveAsTemplate')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteProject()}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--danger-soft)]"
                  title={t('delete')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="print-closing-report-btn"
                  onClick={() => {
                    setPrintTarget({ mode: 'project_report' })
                    setPrintOpen(true)
                  }}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{t('printClosingReport')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openExternalUrl(portalUrl)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('openPortal')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenShare(activeDetail.project)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)]"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{t('share')}</span>
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        {!activeDetail ? (
          <div className="py-12 text-center text-sm text-[var(--text-3)]">
            {t('loading')}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Compact Project Meta Header (flat surface, no nested card) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: activeDetail.project.accentColor }}
                />
                <ProjectStatusBadge status={activeDetail.project.status} />
                {activeDetail.project.hasPasscode && (
                  <span className="inline-flex h-5 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium text-[var(--warning-text)]">
                    <Lock className="h-3 w-3" />
                    <span>{t('passcodeProtected')}</span>
                  </span>
                )}
                {!activeDetail.project.portalEnabled && (
                  <span className="inline-flex h-5 items-center rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-medium text-[var(--danger-text)]">
                    {t('portalDisabled')}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-[11px] tabular-nums text-[var(--text-3)]">
                  <Clock className="h-3 w-3" />
                  <span>
                    {t('lastClientVisit')}：
                    {activeDetail.project.lastClientVisitAt
                      ? formatDateTime(
                          activeDetail.project.lastClientVisitAt,
                          locale,
                        )
                      : t('neverVisited')}
                  </span>
                </span>
              </div>
              <UserChip
                user={userOf(
                  activeDetail.project.ownerId,
                  activeDetail.project.ownerName,
                )}
              />
            </div>

            {activeDetail.project.description && (
              <p className="text-[13px] leading-relaxed text-[var(--text-2)]">
                {activeDetail.project.description}
              </p>
            )}

            {/* Concentric Segmented Tabs */}
            <div className="overflow-x-auto pb-0.5">
              <div className="inline-flex min-w-full items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
                {tabs.map((item) => {
                  const active = tab === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`detail-tab-${item.id}`}
                      onClick={() => setTab(item.id)}
                      className={`inline-flex h-[28px] flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[var(--segment)] text-[var(--text)]'
                          : 'text-[var(--text-2)] hover:text-[var(--text)]'
                      }`}
                      style={
                        active ? { boxShadow: 'var(--segment-shadow)' } : undefined
                      }
                    >
                      <span>{item.label}</span>
                      {typeof item.count === 'number' && item.count > 0 && (
                        <span
                          className={`inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums ${
                            item.highlight
                              ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                              : 'bg-[var(--fill)] text-[var(--text-2)]'
                          }`}
                        >
                          <span>{item.count}</span>
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* TAB 1: Milestones */}
            {tab === 'milestones' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-3)]">
                    {t('milestonesProgress', {
                      done: activeDetail.milestones.filter(
                        (m) => m.status === 'approved',
                      ).length,
                      total: activeDetail.milestones.length,
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMilestone(null)
                      setMsDrawerOpen(true)
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('addMilestone')}</span>
                  </button>
                </div>

                {activeDetail.milestones.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-4 py-8 text-center">
                    <Milestone className="mx-auto h-7 w-7 text-[var(--text-4)]" />
                    <div className="mt-2 text-[13px] font-medium text-[var(--text)]">
                      {t('noMilestones')}
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-3)]">
                      {t('noMilestonesDesc')}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)]">
                    {activeDetail.milestones.map((ms, idx) => (
                      <div key={ms.id} className="py-3.5 first:pt-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                                <span>{idx + 1}</span>
                              </span>
                              <span className="text-[14px] font-semibold text-[var(--text)]">
                                {ms.title}
                              </span>
                              <MilestoneStatusBadge status={ms.status} />
                            </div>
                            {ms.description && (
                              <p className="text-[13px] text-[var(--text-2)]">
                                {ms.description}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs text-[var(--text-3)]">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5" />
                                <span>{formatDate(ms.dueDate)}</span>
                              </span>
                              <UserChip
                                user={userOf(ms.ownerId, ms.ownerName)}
                                clickable={false}
                                className="text-xs"
                              />
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {ms.status === 'approved' && (
                              <button
                                type="button"
                                data-testid={`print-cert-${ms.id}`}
                                onClick={() => {
                                  setPrintTarget({
                                    mode: 'milestone',
                                    milestone: ms,
                                  })
                                  setPrintOpen(true)
                                }}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                                title={t('printCertificate')}
                              >
                                <Printer className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">
                                  {t('printCertificate')}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              data-testid={`ms-to-task-${ms.id}`}
                              onClick={() => void handleConvertMilestoneToTask(ms)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                              title={t('convertToTask')}
                            >
                              <ListTodo className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMilestone(ms)
                                setMsDrawerOpen(true)
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                              title={t('edit')}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteMilestone(ms)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                              title={t('delete')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Client Sign-Off Evidence */}
                        {ms.acceptedBy && (
                          <div className="mt-2.5 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text)]">
                                <CheckCircle2
                                  className={`h-3.5 w-3.5 ${
                                    ms.status === 'approved'
                                      ? 'text-[var(--primary-text)]'
                                      : 'text-[var(--danger-text)]'
                                  }`}
                                />
                                <span>
                                  {t('acceptedRecord')} · {ms.acceptedBy}
                                </span>
                              </span>
                              <span className="tabular-nums text-[var(--text-3)]">
                                {formatDateTime(ms.acceptedAt, locale)}
                              </span>
                            </div>
                            {ms.acceptanceNote && (
                              <p className="mt-1 text-[var(--text-2)]">
                                {ms.acceptanceNote}
                              </p>
                            )}
                            {ms.signatureType === 'drawn' && ms.signatureData ? (
                              <div className="mt-2 inline-block rounded-lg bg-white p-1.5">
                                <img
                                  src={ms.signatureData}
                                  alt="Client Signature"
                                  className="h-12 max-w-[200px] object-contain"
                                />
                              </div>
                            ) : ms.signatureData ? (
                              <div className="mt-1.5 text-xs italic text-[var(--text-2)]">
                                {t('signatureLabel')}: {ms.signatureData}
                              </div>
                            ) : null}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 1.5: Client Material Requests & Review */}
            {tab === 'requests' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-3)]">
                    {t('requestsProgress', {
                      done: activeDetail.clientRequests.filter(
                        (r) => r.status === 'approved',
                      ).length,
                      total: activeDetail.clientRequests.length,
                    })}
                  </span>
                  <button
                    type="button"
                    data-testid="add-client-request-btn"
                    onClick={() => {
                      setEditingRequest(null)
                      setReqDrawerOpen(true)
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('addClientRequest')}</span>
                  </button>
                </div>

                {activeDetail.clientRequests.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-4 py-8 text-center">
                    <ClipboardList className="mx-auto h-7 w-7 text-[var(--text-4)]" />
                    <div className="mt-2 text-[13px] font-medium text-[var(--text)]">
                      {t('noClientRequests')}
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-3)]">
                      {t('noClientRequestsDesc')}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--separator)]">
                    {activeDetail.clientRequests.map((req, idx) => (
                      <div
                        key={req.id}
                        data-testid={`detail-request-${req.id}`}
                        className="py-3.5 first:pt-1 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1 text-[11px] font-semibold leading-none tabular-nums text-[var(--text-2)]">
                                <span>{idx + 1}</span>
                              </span>
                              <span className="text-[14px] font-semibold text-[var(--text)]">
                                {req.title}
                              </span>
                              <ClientRequestStatusBadge status={req.status} />
                              {req.required && (
                                <span className="inline-flex h-5 items-center rounded-full bg-[var(--danger-soft)] px-2 text-[10px] font-medium text-[var(--danger-text)]">
                                  {t('requestRequired')}
                                </span>
                              )}
                            </div>
                            {req.description && (
                              <p className="text-[13px] text-[var(--text-2)]">
                                {req.description}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
                              <span>{t(`reqKind.${req.kind}`)}</span>
                              {req.dueDate && (
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Clock className="h-3.5 w-3.5" />
                                  <span>{formatDate(req.dueDate)}</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleConvertRequestToTask(req)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                              title={t('convertToTask')}
                            >
                              <ListTodo className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRequest(req)
                                setReqDrawerOpen(true)
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
                              title={t('edit')}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteRequest(req)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                              title={t('delete')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Client Submission & Review Actions */}
                        {(req.submittedAt || req.fileName || req.reviewNote) && (
                          <div className="rounded-xl bg-[var(--block-2)] px-3.5 py-2.5 text-xs space-y-2">
                            {req.submittedAt && (
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-[var(--text)]">
                                  {t('submittedByLabel')}：{req.submittedBy}
                                </span>
                                <span className="tabular-nums text-[var(--text-3)]">
                                  {formatDateTime(req.submittedAt, locale)}
                                </span>
                              </div>
                            )}
                            {req.submittedNote && (
                              <p className="text-[var(--text-2)]">
                                {req.submittedNote}
                              </p>
                            )}
                            {req.fileName && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--fill)] px-2.5 py-1.5">
                                <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--text)]">
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                                  <span className="truncate font-medium">
                                    {req.fileName}
                                  </span>
                                  <span className="shrink-0 tabular-nums text-[var(--text-3)]">
                                    ({formatBytes(req.fileSize)})
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadRequestFile(req)}
                                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-[var(--block)] px-2 text-[11px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                                >
                                  <Download className="h-3 w-3" />
                                  <span>{t('download')}</span>
                                </button>
                              </div>
                            )}
                            {req.reviewNote && (
                              <div className="rounded-lg bg-[var(--warning-soft)] px-2.5 py-1.5 text-[var(--warning-text)]">
                                {t('reviewedByLabel')}（{req.reviewedByName}）：
                                {req.reviewNote}
                              </div>
                            )}
                            {req.status === 'submitted' && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  data-testid={`approve-request-${req.id}`}
                                  disabled={submittingReview}
                                  onClick={() => void handleApproveRequest(req)}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>{t('approveRequestBtn')}</span>
                                </button>
                                <button
                                  type="button"
                                  data-testid={`reject-request-${req.id}`}
                                  disabled={submittingReview}
                                  onClick={() => {
                                    setRejectTarget(req)
                                    setRejectNote('')
                                    setRejectOpen(true)
                                  }}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-90 disabled:opacity-60"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  <span>{t('rejectRequestBtn')}</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: Deliverables & Download Audit */}
            {tab === 'deliverables' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-3)]">
                    {t('downloadsCount', {
                      n: activeDetail.project.downloadCount,
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDelDrawerOpen(true)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t('addDeliverable')}</span>
                  </button>
                </div>

                {groupedDeliverables.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-4 py-8 text-center">
                    <Package className="mx-auto h-7 w-7 text-[var(--text-4)]" />
                    <div className="mt-2 text-[13px] font-medium text-[var(--text)]">
                      {t('noDeliverables')}
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-3)]">
                      {t('noDeliverablesDesc')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {groupedDeliverables.map(([pkg, items]) => (
                      <div key={pkg} className="space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                          <Package className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                          <span>{pkg}</span>
                        </div>
                        <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                          {items.map((del) => (
                            <div
                              key={del.id}
                              className="flex items-start justify-between gap-3 px-3.5 py-3"
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  {del.kind === 'link' ? (
                                    <Link2 className="h-4 w-4 shrink-0 text-[var(--info-text)]" />
                                  ) : (
                                    <FileText className="h-4 w-4 shrink-0 text-[var(--primary-text)]" />
                                  )}
                                  <span className="truncate text-[13px] font-medium text-[var(--text)]">
                                    {del.title}
                                  </span>
                                  <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-2)]">
                                    {del.version}
                                  </span>
                                </div>
                                {del.description && (
                                  <p className="text-xs text-[var(--text-3)]">
                                    {del.description}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-3)] tabular-nums">
                                  {del.kind === 'file' && (
                                    <span>
                                      {del.fileName} ({formatBytes(del.fileSize)})
                                    </span>
                                  )}
                                  <span>
                                    {t('downloadsCount', { n: del.downloadCount })}
                                  </span>
                                  <span>
                                    {formatDateTime(del.createdAt, locale)}
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadInternal(del)}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                                >
                                  {del.kind === 'link' ? (
                                    <>
                                      <ExternalLink className="h-3.5 w-3.5" />
                                      <span>{t('openLink')}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Download className="h-3.5 w-3.5" />
                                      <span>{t('download')}</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteDeliverable(del)}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Download Audit Log */}
                <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                    <History className="h-3.5 w-3.5 text-[var(--text-3)]" />
                    <span>{t('downloadAuditTitle')}</span>
                  </div>
                  {activeDetail.downloadLogs.length === 0 ? (
                    <p className="text-xs text-[var(--text-3)]">
                      {t('noDownloadLogs')}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                      {activeDetail.downloadLogs.slice(0, 20).map((log) => (
                        <div
                          key={log.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex h-4 items-center rounded-full px-1.5 text-[10px] font-medium ${
                                  log.actorType === 'client'
                                    ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                                    : 'bg-[var(--fill)] text-[var(--text-2)]'
                                }`}
                              >
                                {log.actorType === 'client'
                                  ? t('actorClient')
                                  : t('actorTeam')}
                              </span>
                              <span className="font-medium text-[var(--text)]">
                                {log.actorName}
                              </span>
                              <span className="truncate text-[var(--text-2)]">
                                {log.deliverableTitle}
                              </span>
                            </div>
                            <div className="truncate text-[11px] text-[var(--text-3)]">
                              {log.fileName}
                            </div>
                          </div>
                          <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-3)]">
                            {formatDateTime(log.downloadedAt, locale)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: Project Updates (Client Visible vs Internal Only) */}
            {tab === 'updates' && (
              <div className="space-y-4">
                <form
                  onSubmit={handlePublishUpdate}
                  className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5"
                >
                  <input
                    type="text"
                    value={updateTitle}
                    onChange={(e) => setUpdateTitle(e.target.value)}
                    placeholder={t('updateTitlePh')}
                    className="ch-input"
                    required
                  />
                  <textarea
                    rows={3}
                    value={updateContent}
                    onChange={(e) => setUpdateContent(e.target.value)}
                    placeholder={t('updateContentPh')}
                    className="ch-textarea"
                    required
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="w-40">
                      <AppSelect
                        value={updateVisibility}
                        onValueChange={(v) =>
                          setUpdateVisibility(v as UpdateVisibility)
                        }
                        options={[
                          { value: 'client', label: t('visibilityClient') },
                          { value: 'internal', label: t('visibilityInternal') },
                        ]}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={postingUpdate}
                      className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{t('publishUpdate')}</span>
                    </button>
                  </div>
                </form>

                {activeDetail.updates.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-3)]">
                    {t('noUpdates')}
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--separator)]">
                    {activeDetail.updates.map((upd) => (
                      <div key={upd.id} className="py-3.5 first:pt-1 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-semibold text-[var(--text)]">
                              {upd.title}
                            </span>
                            <span
                              className={`inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium ${
                                upd.visibility === 'client'
                                  ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                                  : 'bg-[var(--violet-soft)] text-[var(--violet-text)]'
                              }`}
                            >
                              {upd.visibility === 'client' ? (
                                <Eye className="h-3 w-3" />
                              ) : (
                                <EyeOff className="h-3 w-3" />
                              )}
                              <span>
                                {upd.visibility === 'client'
                                  ? t('visibilityClient')
                                  : t('visibilityInternal')}
                              </span>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleDeleteUpdate(upd.id, upd.title)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--text-2)]">
                          {upd.content}
                        </p>
                        <div className="flex items-center gap-3 text-[11px] text-[var(--text-3)] tabular-nums">
                          <span>{upd.authorName}</span>
                          <span>{formatDateTime(upd.createdAt, locale)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: Bidirectional Comments */}
            {tab === 'comments' && (
              <div className="space-y-4">
                {activeDetail.comments.length === 0 ? (
                  <div className="rounded-xl bg-[var(--block-2)] px-4 py-8 text-center">
                    <MessageSquare className="mx-auto h-7 w-7 text-[var(--text-4)]" />
                    <div className="mt-2 text-[13px] font-medium text-[var(--text)]">
                      {t('noComments')}
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-3)]">
                      {t('noCommentsDesc')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {activeDetail.comments.map((cmt) => {
                      const isTeam = cmt.authorRole === 'team'
                      return (
                        <div
                          key={cmt.id}
                          className={`rounded-xl px-3.5 py-3 ${
                            isTeam ? 'bg-[var(--primary-soft)]' : 'bg-[var(--block-2)]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium ${
                                  isTeam
                                    ? 'bg-[var(--brand)] text-white'
                                    : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                                }`}
                              >
                                {isTeam ? t('roleTeam') : t('roleClient')}
                              </span>
                              <span className="text-[13px] font-semibold text-[var(--text)]">
                                {cmt.authorName}
                              </span>
                            </div>
                            <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                              {formatDateTime(cmt.createdAt, locale)}
                            </span>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-[var(--text)]">
                            {cmt.content}
                          </p>
                        </div>
                      )
                    })}
                  </div>
                )}

                <form
                  onSubmit={handleSendComment}
                  className="flex items-end gap-2 border-t border-[var(--separator)] pt-3"
                >
                  <textarea
                    rows={2}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={t('commentPlaceholder')}
                    className="ch-textarea flex-1"
                    required
                  />
                  <button
                    type="submit"
                    disabled={postingComment}
                    className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{t('sendReply')}</span>
                  </button>
                </form>
              </div>
            )}

            {/* TAB 5: Security & Portal Control */}
            {tab === 'security' && (
              <div className="space-y-4">
                <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                    <Shield className="h-4 w-4 text-[var(--primary-text)]" />
                    <span>{t('portalUrlLabel')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={portalUrl}
                      className="ch-input flex-1 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void copyToClipboard(portalUrl).then((ok) =>
                          showToast(
                            ok ? t('copied') : t('copyFailed'),
                            ok ? 'success' : 'error',
                          ),
                        )
                      }}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{t('copyLink')}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('fieldPasscode')}
                    </div>
                    <div className="mt-1 text-[13px] font-semibold text-[var(--text)]">
                      {activeDetail.project.hasPasscode
                        ? t('passcodeStateOn')
                        : t('passcodeStateOff')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('fieldExpiresAt')}
                    </div>
                    <div className="mt-1 text-[13px] font-semibold tabular-nums text-[var(--text)]">
                      {activeDetail.project.expiresAt
                        ? formatDate(activeDetail.project.expiresAt)
                        : t('expiresNever')}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('portalVisitsLabel')}
                    </div>
                    <div className="mt-1 text-[13px] font-semibold tabular-nums text-[var(--text)]">
                      {activeDetail.project.portalVisits}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--block-2)] p-3.5">
                    <div className="text-xs text-[var(--text-3)]">
                      {t('lastClientVisit')}
                    </div>
                    <div className="mt-1 text-[13px] font-semibold tabular-nums text-[var(--text)]">
                      {activeDetail.project.lastClientVisitAt
                        ? formatDateTime(
                            activeDetail.project.lastClientVisitAt,
                            locale,
                          )
                        : t('neverVisited')}
                    </div>
                  </div>
                </div>

                {/* Portal Visit Read Receipts Log */}
                <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
                    <Eye className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                    <span>{t('portalVisitLogsTitle')}</span>
                  </div>
                  {activeDetail.portalVisits.length === 0 ? (
                    <p className="text-xs text-[var(--text-3)]">
                      {t('noPortalVisits')}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                      {activeDetail.portalVisits.slice(0, 15).map((vis) => (
                        <div
                          key={vis.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-[var(--text)]">
                                {vis.visitorName || t('roleClient')}
                              </span>
                              {vis.visitorIp && (
                                <span className="font-mono text-[11px] text-[var(--text-3)]">
                                  {vis.visitorIp}
                                </span>
                              )}
                            </div>
                            {vis.userAgent && (
                              <div className="truncate text-[11px] text-[var(--text-3)]">
                                {vis.userAgent}
                              </div>
                            )}
                          </div>
                          <span className="shrink-0 tabular-nums text-[11px] text-[var(--text-3)]">
                            {formatDateTime(vis.visitedAt, locale)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onEditProject(activeDetail.project)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{t('editProjectTitle')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={resettingToken}
                    onClick={() => void handleResetToken()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-90 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${resettingToken ? 'animate-spin' : ''}`}
                    />
                    <span>{t('resetToken')}</span>
                  </button>
                </div>
              </div>
            )}

            {loading && (
              <div className="text-right text-[11px] text-[var(--text-3)]">
                {t('loading')}
              </div>
            )}
          </div>
        )}
      </Drawer>

      {activeDetail && (
        <>
          <MilestoneFormDrawer
            open={msDrawerOpen}
            projectId={activeDetail.project.id}
            milestone={editingMilestone}
            defaultOwnerId={activeDetail.project.ownerId}
            defaultOwnerName={activeDetail.project.ownerName}
            onOpenChange={setMsDrawerOpen}
            onSaved={() => {
              void loadDetail(activeDetail.project.id)
              onProjectChanged()
            }}
          />
          <DeliverableFormDrawer
            open={delDrawerOpen}
            projectId={activeDetail.project.id}
            milestones={activeDetail.milestones}
            onOpenChange={setDelDrawerOpen}
            onSaved={() => {
              void loadDetail(activeDetail.project.id)
              onProjectChanged()
            }}
          />
          <ClientRequestFormDrawer
            open={reqDrawerOpen}
            projectId={activeDetail.project.id}
            request={editingRequest}
            onOpenChange={setReqDrawerOpen}
            onSaved={() => {
              void loadDetail(activeDetail.project.id)
              onProjectChanged()
            }}
          />

          {/* Reject Client Request Reason Modal */}
          <Modal
            open={rejectOpen}
            onOpenChange={setRejectOpen}
            title={t('rejectReasonModalTitle')}
            description={rejectTarget?.title}
            maxWidthClassName="max-w-md"
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setRejectOpen(false)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg px-3.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill)]"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  form="ch-reject-request-form"
                  disabled={submittingReview}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--danger)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--danger-hover)] disabled:opacity-60"
                >
                  {t('confirmRejectSubmit')}
                </button>
              </>
            }
          >
            <form
              id="ch-reject-request-form"
              onSubmit={handleConfirmReject}
              className="space-y-3"
            >
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('rejectReasonLabel')}{' '}
                <span className="text-[var(--danger-text)]">*</span>
              </label>
              <textarea
                rows={3}
                data-testid="reject-reason-input"
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder={t('rejectReasonPh')}
                className="ch-textarea"
                required
                autoFocus
              />
            </form>
          </Modal>

          {/* Save Project As Template Modal */}
          <Modal
            open={saveTplOpen}
            onOpenChange={setSaveTplOpen}
            title={t('saveAsTemplate')}
            description={t('saveAsTemplateDesc')}
            maxWidthClassName="max-w-md"
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setSaveTplOpen(false)}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg px-3.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill)]"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  form="ch-save-as-template-form"
                  disabled={savingTpl}
                  className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
                >
                  {savingTpl ? t('saving') : t('save')}
                </button>
              </>
            }
          >
            <form
              id="ch-save-as-template-form"
              onSubmit={handleSaveAsTemplate}
              className="space-y-3.5"
            >
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldTemplateName')}{' '}
                  <span className="text-[var(--danger-text)]">*</span>
                </label>
                <input
                  type="text"
                  data-testid="save-tpl-name-input"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="ch-input"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldTemplateCategory')}
                </label>
                <AppSelect
                  value={tplCategory}
                  onValueChange={(v) => setTplCategory(v as TemplateCategory)}
                  options={[
                    { value: 'software', label: t('tplCat.software') },
                    { value: 'brand', label: t('tplCat.brand') },
                    { value: 'consulting', label: t('tplCat.consulting') },
                    { value: 'event', label: t('tplCat.event') },
                    { value: 'custom', label: t('tplCat.custom') },
                  ]}
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[var(--text-2)]">
                  {t('fieldTemplateDesc')}
                </label>
                <textarea
                  rows={2}
                  value={tplDesc}
                  onChange={(e) => setTplDesc(e.target.value)}
                  className="ch-textarea"
                />
              </div>
            </form>
          </Modal>

          {/* A4 Print Preview Modal */}
          <PrintDocumentModal
            open={printOpen}
            target={printTarget}
            detail={activeDetail}
            onOpenChange={setPrintOpen}
          />
        </>
      )}
    </>
  )
}
