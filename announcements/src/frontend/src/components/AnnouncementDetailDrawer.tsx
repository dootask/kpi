import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Archive,
  ArrowLeft,
  BellRing,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  MessageSquare,
  Paperclip,
  Pin,
  RotateCcw,
  Send,
  Share2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { UserAvatar } from '@/components/UserAvatar'
import { announcementsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import {
  confirmAction,
  downloadDooTaskFile,
  fetchDooTaskUserProfiles,
  openUserCardSafe,
  showToast,
} from '@/lib/dootask'
import {
  buildReceiptsCsvBase64,
  buildReceiptsXlsxBase64,
} from '@/lib/export'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useI18n } from '@/lib/i18n'
import { renderMarkdownToSafeHtml } from '@/lib/markdown'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  Announcement,
  AuthUser,
  CommentItem,
  ReceiptStats,
} from '@/lib/types'

interface DetailDrawerProps {
  announcementId: string | null
  currentUser: AuthUser | null
  onClose: () => void
  onEdit: (ann: Announcement) => void
  onShare: (ann: Announcement) => void
  onChanged: (nextUnreadCount?: number) => void
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function AnnouncementDetailDrawer({
  announcementId,
  currentUser,
  onClose,
  onEdit,
  onShare,
  onChanged,
}: DetailDrawerProps) {
  const { t } = useI18n()
  const [loading, setLoading] = useState(false)
  const [announcement, setAnnouncement] = useState<Announcement | null>(null)
  const [myReceipt, setMyReceipt] = useState<{
    firstReadAt: string | null
    ackedAt: string | null
  }>({ firstReadAt: null, ackedAt: null })
  const [comments, setComments] = useState<Array<CommentItem>>([])
  const [receiptStats, setReceiptStats] = useState<ReceiptStats | null>(null)
  const [canManage, setCanManage] = useState(false)
  const [activeTab, setActiveTab] = useState<'content' | 'receipts'>('content')
  const [acking, setAcking] = useState(false)
  const [nudging, setNudging] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [commentText, setCommentText] = useState('')
  const [postingComment, setPostingComment] = useState(false)
  const [avatarByUserId, setAvatarByUserId] = useState<Record<number, string>>({})

  const open = Boolean(announcementId)
  const { mounted, state: animState } = useAnimatedPresence(open, 200)
  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  const loadDetail = useCallback(
    async (id: string) => {
      setLoading(true)
      try {
        const res = await announcementsApi.getAnnouncement(id)
        setAnnouncement(res.announcement)
        setMyReceipt(res.myReceipt)
        setComments(res.comments)
        setReceiptStats(res.receiptStats)
        setCanManage(res.canManage)
      } catch (e) {
        await showToast('error', (e as Error).message)
        onClose()
      } finally {
        setLoading(false)
      }
    },
    [onClose],
  )

  useEffect(() => {
    // 关闭时冻结现有内容直到退出动画完成，避免抖动
    if (!announcementId) return
    setActiveTab('content')
    void loadDetail(announcementId)
  }, [announcementId, loadDetail])

  // 补全作者、回执成员与评论者缺失的头像（通过 DooTask fetchUsers）
  useEffect(() => {
    if (!open) return
    const missingIds: Array<number> = []
    if (announcement && announcement.authorId > 0 && !announcement.authorAvatar) {
      missingIds.push(announcement.authorId)
    }
    for (const c of comments) {
      if (c.userId > 0 && !c.userAvatar) missingIds.push(c.userId)
    }
    if (receiptStats) {
      for (const u of receiptStats.unreadUsers) {
        if (u.userid > 0 && !u.avatar) missingIds.push(u.userid)
      }
      for (const u of receiptStats.ackedUsers) {
        if (u.userid > 0 && !u.avatar) missingIds.push(u.userid)
      }
      for (const u of receiptStats.readOnlyUsers) {
        if (u.userid > 0 && !u.avatar) missingIds.push(u.userid)
      }
    }
    const uniqueMissing = Array.from(new Set(missingIds)).filter(
      (id) => !avatarByUserId[id],
    )
    if (uniqueMissing.length === 0) return

    let cancelled = false
    void fetchDooTaskUserProfiles(uniqueMissing).then((map) => {
      if (cancelled || map.size === 0) return
      setAvatarByUserId((prev) => {
        let changed = false
        const next = { ...prev }
        for (const [uid, prof] of map.entries()) {
          if (prof.userimg && next[uid] !== prof.userimg) {
            next[uid] = prof.userimg
            changed = true
          }
        }
        return changed ? next : prev
      })
    })
    return () => {
      cancelled = true
    }
  }, [open, announcement, comments, receiptStats, avatarByUserId])

  const renderedHtml = useMemo(
    () => renderMarkdownToSafeHtml(announcement?.contentMd || ''),
    [announcement?.contentMd],
  )

  if (!mounted) return null

  const handleAck = async () => {
    if (!announcement) return
    setAcking(true)
    try {
      const res = await announcementsApi.ackAnnouncement(announcement.id)
      setMyReceipt({
        firstReadAt: res.receipt.firstReadAt,
        ackedAt: res.receipt.ackedAt,
      })
      if (canManage) {
        const statsRes = await announcementsApi.getReceipts(announcement.id)
        setReceiptStats(statsRes.stats)
      }
      await showToast('success', t.acked)
      onChanged(res.unreadRequiredCount)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setAcking(false)
    }
  }

  const handleNudge = async () => {
    if (!announcement) return
    const ok = await confirmAction({
      title: t.confirmNudgeTitle,
      content: t.confirmNudgeDesc,
      okType: 'primary',
    })
    if (!ok) return

    setNudging(true)
    try {
      const res = await announcementsApi.nudgeUnread(announcement.id)
      setReceiptStats(res.stats)
      await showToast('success', `${t.nudgeSent} (${res.sentCount}/${res.targetCount})`)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setNudging(false)
    }
  }

  const handleExportReceipts = async (format: 'xlsx' | 'csv') => {
    if (!announcement || !receiptStats) return
    setExporting(true)
    try {
      const safeTitle = announcement.title
        .replace(/[\\/:*?"<>|]/g, '_')
        .slice(0, 40)
      const isCsv = format === 'csv'
      const filename = `${safeTitle || announcement.id}-回执统计.${isCsv ? 'csv' : 'xlsx'}`
      const contentBase64 = isCsv
        ? buildReceiptsCsvBase64(receiptStats)
        : await buildReceiptsXlsxBase64(announcement, receiptStats)
      const mime = isCsv
        ? 'text/csv; charset=utf-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      const res = await announcementsApi.createExport({
        filename,
        contentBase64,
        mime,
      })
      await downloadDooTaskFile(res.url, res.filename)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setExporting(false)
    }
  }

  const handleStatusAction = async (action: 'publish' | 'revoke' | 'archive') => {
    if (!announcement) return
    const map = {
      publish: {
        title: t.confirmPublishTitle,
        content: t.confirmPublishDesc,
        okType: 'primary' as const,
      },
      revoke: {
        title: t.confirmRevokeTitle,
        content: t.confirmRevokeDesc,
        okType: 'warning' as const,
      },
      archive: {
        title: t.confirmArchiveTitle,
        content: t.confirmArchiveDesc,
        okType: 'warning' as const,
      },
    }
    const ok = await confirmAction(map[action])
    if (!ok) return

    try {
      const res = await announcementsApi.changeStatus(announcement.id, action)
      setAnnouncement(res.announcement)
      onChanged()
      await loadDetail(announcement.id)
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const handleDelete = async () => {
    if (!announcement) return
    const ok = await confirmAction({
      title: t.confirmDeleteTitle,
      content: t.confirmDeleteDesc,
      okType: 'danger',
    })
    if (!ok) return

    try {
      await announcementsApi.deleteAnnouncement(announcement.id)
      onChanged()
      onClose()
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const handleDownloadAttachment = async (fileId: string, filename: string) => {
    try {
      const signed = await announcementsApi.signDownload(fileId)
      await downloadDooTaskFile(signed.url, filename)
    } catch (e) {
      await showToast('error', (e as Error).message)
    }
  }

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!announcement || !commentText.trim()) return
    setPostingComment(true)
    try {
      const res = await announcementsApi.createComment(
        announcement.id,
        commentText.trim(),
      )
      setComments((prev) => [...prev, res.comment])
      setCommentText('')
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setPostingComment(false)
    }
  }

  const handleDeleteComment = async (commentId: string) => {
    if (!announcement) return
    const ok = await confirmAction({
      title: '删除评论',
      content: '确认删除这条评论吗？',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await announcementsApi.deleteComment(announcement.id, commentId)
      setComments((prev) => prev.filter((c) => c.id !== commentId))
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  const watermarkText = currentUser
    ? `${currentUser.nickname} #${currentUser.userid}`
    : ''

  return (
    <div
      data-state={animState}
      className="ann-backdrop fixed inset-0 z-40 flex justify-end"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        className="ann-drawer-panel w-full md:max-w-3xl h-full bg-[var(--block)] shadow-[var(--drawer-shadow)] flex flex-col overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="ann-drawer-header border-b border-[var(--separator)]">
          <button
            type="button"
            onClick={onClose}
            className="ann-header-btn w-8 rounded-lg flex items-center justify-center text-[var(--text-2)] ann-hover-fill shrink-0"
            aria-label={t.detailBack}
          >
            <ArrowLeft className="w-4 h-4 md:hidden" />
            <X className="w-4 h-4 hidden md:block" />
          </button>
          <div className="flex-1 min-w-0">
            <h2 className="text-[15px] font-semibold truncate">
              {announcement?.title || '...'}
            </h2>
          </div>
          {announcement && canManage && (
            <div className="flex items-center gap-1 shrink-0">
              {announcement.status === 'published' && (
                <button
                  type="button"
                  onClick={() => onShare(announcement)}
                  className="ann-header-btn px-2.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium flex items-center gap-1 ann-hover-fill"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t.actionShare}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onEdit(announcement)}
                className="ann-header-btn px-2.5 rounded-lg bg-[var(--fill-button)] text-xs font-medium flex items-center gap-1 ann-hover-fill"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.actionEdit}</span>
              </button>
            </div>
          )}
        </div>

        {/* Sub-tabs for managers */}
        {announcement && canManage && (
          <div className="px-4 md:px-5 py-2 border-b border-[var(--separator)] flex shrink-0 items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('content')}
                className={`h-[28px] px-3 rounded-[10px] font-medium ${
                  activeTab === 'content'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                {t.detailTabContent}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('receipts')}
                className={`h-[28px] px-3 rounded-[10px] font-medium flex items-center gap-1.5 ${
                  activeTab === 'receipts'
                    ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                    : 'text-[var(--text-2)]'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                {t.detailTabReceipts}
                {receiptStats && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-[var(--primary-soft)] text-[var(--primary-text)] text-[11px] font-semibold leading-none tabular-nums shrink-0">
                    <span>{receiptStats.completionRate}%</span>
                  </span>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(announcement.status === 'draft' ||
                announcement.status === 'scheduled' ||
                announcement.status === 'revoked') && (
                <button
                  type="button"
                  onClick={() => handleStatusAction('publish')}
                  className="h-8 md:h-7 px-2.5 rounded-lg bg-[var(--brand)] text-white text-xs font-medium ann-hover-primary whitespace-nowrap shrink-0"
                >
                  {t.actionPublish}
                </button>
              )}
              {announcement.status === 'published' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleStatusAction('revoke')}
                    className="h-8 md:h-7 px-2.5 rounded-lg bg-[var(--warning-soft)] text-[var(--warning-text)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    {t.actionRevoke}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStatusAction('archive')}
                    className="h-8 md:h-7 px-2.5 rounded-lg bg-[var(--fill-button)] text-[var(--text-2)] text-xs font-medium inline-flex items-center gap-1 ann-hover-fill whitespace-nowrap shrink-0"
                  >
                    <Archive className="w-3 h-3 shrink-0" />
                    {t.actionArchive}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleDelete}
                className="h-8 md:h-7 px-2 rounded-lg bg-[var(--danger-soft)] text-[var(--danger-text)] text-xs font-medium inline-flex items-center justify-center shrink-0"
                title={t.actionDelete}
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-5 ann-safe-bottom relative">
          {loading && !announcement ? (
            <div className="space-y-3 animate-pulse">
              <div className="h-6 bg-[var(--fill)] rounded w-2/3" />
              <div className="h-4 bg-[var(--fill)] rounded w-1/3" />
              <div className="h-32 bg-[var(--fill)] rounded w-full" />
            </div>
          ) : !announcement ? null : activeTab === 'receipts' && receiptStats ? (
            <div className="space-y-5">
              {/* Summary card */}
              <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className="text-xs text-[var(--text-2)]">
                      {receiptStats.requireAck ? t.receiptRate : t.readRate}
                    </div>
                    <div className="text-2xl font-bold mt-0.5 text-[var(--primary-text)]">
                      {receiptStats.completionRate}%
                      <span className="text-xs font-normal text-[var(--text-2)] ml-2">
                        {receiptStats.requireAck
                          ? `${receiptStats.ackedCount} / ${receiptStats.targetCount}`
                          : `${receiptStats.readCount} / ${receiptStats.targetCount}`}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleExportReceipts('xlsx')}
                      className="h-9 md:h-8 px-3 rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1.5 ann-hover-fill disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                      {exporting ? t.exporting : t.exportXlsx}
                    </button>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleExportReceipts('csv')}
                      className="h-9 md:h-8 px-3 rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1.5 ann-hover-fill disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      {t.exportCsv}
                    </button>
                    {announcement.status === 'published' && (
                      <button
                        type="button"
                        disabled={
                          nudging ||
                          receiptStats.unreadUsers.length === 0 ||
                          receiptStats.cooldownRemainingSeconds > 0
                        }
                        onClick={handleNudge}
                        className="h-9 md:h-8 px-3.5 rounded-lg bg-[var(--brand)] text-white text-xs font-medium inline-flex items-center gap-1.5 ann-hover-primary disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <BellRing className="w-3.5 h-3.5 shrink-0" />
                        {receiptStats.cooldownRemainingSeconds > 0
                          ? `${t.nudgeCooldown} (${Math.ceil(receiptStats.cooldownRemainingSeconds / 60)}m)`
                          : `${t.nudgeBtn} (${receiptStats.unreadCount})`}
                      </button>
                    )}
                  </div>
                </div>

                <div className="h-2 rounded-full bg-[var(--fill)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--brand)] transition-all"
                    style={{ width: `${receiptStats.completionRate}%` }}
                  />
                </div>
              </div>

              {/* Unread users */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {t.unreadList} ({receiptStats.unreadUsers.length})
                </div>
                {receiptStats.unreadUsers.length === 0 ? (
                  <div className="text-xs text-[var(--text-3)]">{t.noUnread}</div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {receiptStats.unreadUsers.map((u) => (
                      <button
                        key={u.userid}
                        type="button"
                        onClick={() => openUserCardSafe(u.userid)}
                        className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[var(--warning-soft)] text-[var(--warning-text)] text-xs font-medium hover:opacity-90"
                      >
                        <UserAvatar
                          name={u.nickname}
                          src={u.avatar || avatarByUserId[u.userid]}
                          userId={u.userid}
                          size="xs"
                        />
                        <span>{u.nickname}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Acked users */}
              <div className="pt-4 border-t border-[var(--separator)] space-y-2.5">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {t.ackedList} ({receiptStats.ackedUsers.length})
                </div>
                {receiptStats.ackedUsers.length === 0 ? (
                  <div className="text-xs text-[var(--text-3)]">{t.noAcked}</div>
                ) : (
                  <div className="divide-y divide-[var(--separator)]">
                    {receiptStats.ackedUsers.map((u) => (
                      <div
                        key={u.userid}
                        className="py-2 flex items-center justify-between gap-2 text-sm"
                      >
                        <button
                          type="button"
                          onClick={() => openUserCardSafe(u.userid)}
                          className="inline-flex items-center gap-2 font-medium text-left hover:underline min-w-0"
                        >
                          <UserAvatar
                            name={u.nickname}
                            src={u.avatar || avatarByUserId[u.userid]}
                            userId={u.userid}
                            size="md"
                          />
                          <span className="truncate">{u.nickname}</span>
                        </button>
                        <span className="text-xs text-[var(--text-3)] shrink-0">
                          {formatDateTime(u.ackedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Read-only users */}
              {receiptStats.readOnlyUsers.length > 0 && (
                <div className="pt-4 border-t border-[var(--separator)] space-y-2.5">
                  <div className="text-xs font-semibold text-[var(--text-2)]">
                    {t.readOnlyList} ({receiptStats.readOnlyUsers.length})
                  </div>
                  <div className="divide-y divide-[var(--separator)]">
                    {receiptStats.readOnlyUsers.map((u) => (
                      <div
                        key={u.userid}
                        className="py-2 flex items-center justify-between gap-2 text-sm"
                      >
                        <button
                          type="button"
                          onClick={() => openUserCardSafe(u.userid)}
                          className="inline-flex items-center gap-2 font-medium text-left hover:underline min-w-0"
                        >
                          <UserAvatar
                            name={u.nickname}
                            src={u.avatar || avatarByUserId[u.userid]}
                            userId={u.userid}
                            size="md"
                          />
                          <span className="truncate">{u.nickname}</span>
                        </button>
                        <span className="text-xs text-[var(--text-3)] shrink-0">
                          {formatDateTime(u.firstReadAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Article Content with optional watermark */}
              <article className="relative overflow-hidden">
                {announcement.watermarkEnabled && watermarkText && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute inset-0 overflow-hidden opacity-[0.06] grid grid-cols-3 gap-12 p-6"
                  >
                    {Array.from({ length: 12 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="text-xs font-semibold -rotate-24 whitespace-nowrap"
                      >
                        {watermarkText}
                      </div>
                    ))}
                  </div>
                )}

                <div className="relative z-10 space-y-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {announcement.isPinned && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--warning-soft)] text-[var(--warning-text)] text-xs font-medium">
                        <Pin className="w-3 h-3" />
                        {t.pinned}
                      </span>
                    )}
                    {announcement.categoryName && (
                      <span
                        className="ann-cat-tag px-2 py-0.5 rounded-md text-xs font-medium whitespace-nowrap"
                        style={
                          announcement.categoryColor
                            ? ({
                                '--cat-color': announcement.categoryColor,
                              } as React.CSSProperties)
                            : undefined
                        }
                      >
                        {announcement.categoryName}
                      </span>
                    )}
                    {announcement.requireAck && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--danger-soft)] text-[var(--danger-text)] text-xs font-medium">
                        <ShieldCheck className="w-3 h-3" />
                        {t.requireAck}
                      </span>
                    )}
                  </div>

                  <h1 className="text-xl font-bold leading-snug">
                    {announcement.title}
                  </h1>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-2)] pb-3 border-b border-[var(--separator)]">
                    <button
                      type="button"
                      onClick={() => openUserCardSafe(announcement.authorId)}
                      className="inline-flex items-center gap-1.5 font-medium text-[var(--text)] hover:underline"
                    >
                      <UserAvatar
                        name={announcement.authorName}
                        src={
                          announcement.authorAvatar ||
                          avatarByUserId[announcement.authorId]
                        }
                        userId={announcement.authorId}
                        size="xs"
                      />
                      <span>{announcement.authorName}</span>
                    </button>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {formatDateTime(
                        announcement.publishedAt ||
                          announcement.scheduledAt ||
                          announcement.createdAt,
                      )}
                    </span>
                    <span>
                      {announcement.viewCount} {t.views}
                    </span>
                    {announcement.expiresAt && (
                      <span className="text-[var(--warning-text)]">
                        {t.fieldExpiresAt.split('（')[0]}:{' '}
                        {formatDateTime(announcement.expiresAt)}
                      </span>
                    )}
                  </div>

                  <div
                    className="ann-md"
                    dangerouslySetInnerHTML={{ __html: renderedHtml }}
                  />

                  {announcement.attachments.length > 0 && (
                    <div className="pt-4 border-t border-[var(--separator)] space-y-2">
                      <div className="text-xs font-semibold text-[var(--text-2)] flex items-center gap-1.5">
                        <Paperclip className="w-3.5 h-3.5" />
                        {t.attachmentsTitle} ({announcement.attachments.length})
                      </div>
                      <div className="space-y-1.5">
                        {announcement.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--block-2)] text-sm"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium text-xs sm:text-sm">
                                {att.name}
                              </div>
                              <div className="text-[11px] text-[var(--text-3)]">
                                {formatFileSize(att.size)}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                handleDownloadAttachment(att.id, att.name)
                              }
                              className="h-9 md:h-8 px-3 rounded-lg bg-[var(--fill-button)] text-xs font-medium inline-flex items-center gap-1 shrink-0 ann-hover-fill whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5 shrink-0" />
                              {t.downloadBtn}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </article>

              {/* Mandatory Ack Banner */}
              {announcement.requireAck && announcement.status === 'published' && (
                <div className="rounded-xl bg-[var(--block-2)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {myReceipt.ackedAt ? (
                    <div className="flex items-center gap-2.5 text-sm text-[var(--primary-text)]">
                      <CheckCircle2 className="w-5 h-5 shrink-0" />
                      <div>
                        <span className="font-medium">{t.ackedAtLabel}</span>{' '}
                        <span>{formatDateTime(myReceipt.ackedAt)}</span>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="text-sm text-[var(--text)]">
                        <span className="font-semibold text-[var(--danger-text)]">
                          {t.requireAck}
                        </span>
                        <span className="text-[var(--text-2)] ml-2 text-xs">
                          请阅读上方完整内容并点击右侧按钮确认签收
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={acking}
                        onClick={handleAck}
                        className="h-10 md:h-9 px-5 rounded-xl bg-[var(--brand)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 ann-hover-primary disabled:opacity-60 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        {acking ? t.acking : t.ackBtn}
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Comments Section */}
              <section className="pt-4 border-t border-[var(--separator)] space-y-3">
                <div className="text-xs font-semibold text-[var(--text-2)] flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" />
                  {t.comments} ({comments.length})
                </div>

                {!announcement.commentsEnabled ? (
                  <div className="text-xs text-[var(--text-3)]">
                    {t.commentsClosed}
                  </div>
                ) : (
                  <>
                    {announcement.status === 'published' && (
                      <form onSubmit={handleAddComment} className="flex items-center gap-2">
                        <input
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          placeholder={t.commentPlaceholder}
                          maxLength={2000}
                          className="ann-input flex-1 min-w-0"
                        />
                        <button
                          type="submit"
                          disabled={postingComment || !commentText.trim()}
                          className="h-10 md:h-8 px-4 rounded-[10px] md:rounded-lg bg-[var(--brand)] text-white text-sm md:text-[13px] font-medium inline-flex items-center gap-1.5 shrink-0 ann-hover-primary disabled:opacity-50 whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5 shrink-0" />
                          {t.sendComment}
                        </button>
                      </form>
                    )}

                    {comments.length === 0 ? (
                      <div className="text-xs text-[var(--text-3)] py-2">
                        {t.noComments}
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--separator)]">
                        {comments.map((c) => {
                          const canDel =
                            currentUser?.isAdmin ||
                            currentUser?.userid === c.userId
                          return (
                            <div key={c.id} className="py-2.5 space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <button
                                  type="button"
                                  onClick={() => openUserCardSafe(c.userId)}
                                  className="inline-flex items-center gap-1.5 font-semibold text-[var(--text)] hover:underline min-w-0"
                                >
                                  <UserAvatar
                                    name={c.userName}
                                    src={
                                      c.userAvatar || avatarByUserId[c.userId]
                                    }
                                    userId={c.userId}
                                    size="sm"
                                  />
                                  <span className="truncate">{c.userName}</span>
                                </button>
                                <div className="flex items-center gap-2 text-[var(--text-3)]">
                                  <span>{formatDateTime(c.createdAt)}</span>
                                  {canDel && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteComment(c.id)}
                                      className="text-[var(--danger-text)] hover:opacity-80"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p className="text-sm text-[var(--text)] whitespace-pre-wrap break-words">
                                {c.content}
                              </p>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
