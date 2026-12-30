import { useCallback, useEffect, useState } from 'react'
import { CheckSquare, MessageSquare, Send, Trash2 } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { whiteboardApi } from '@/lib/api'
import {
  confirmAction,
  createWorkspaceTask,
  openUserCardSafe,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { formatRelativeTime } from '@/lib/utils'
import type { CommentDTO, UserProfile } from '@/lib/types'

interface CommentsDrawerProps {
  open: boolean
  boardId: string
  boardTitle?: string
  currentUser: UserProfile | null
  guestContext?: {
    shareToken: string
    ticket?: string
    guestName: string
    onGuestNameChange: (name: string) => void
  }
  onOpenChange: (open: boolean) => void
  onCountChange?: (count: number) => void
}

export function CommentsDrawer({
  open,
  boardId,
  boardTitle = '',
  currentUser,
  guestContext,
  onOpenChange,
  onCountChange,
}: CommentsDrawerProps) {
  const { locale, t } = useLocale()
  const [comments, setComments] = useState<CommentDTO[]>([])
  const [loading, setLoading] = useState(false)
  const [content, setContent] = useState('')
  const [sending, setSending] = useState(false)

  const guestShareToken = guestContext?.shareToken
  const guestTicket = guestContext?.ticket

  const load = useCallback(async () => {
    if (!boardId && !guestShareToken) return
    setLoading(true)
    try {
      const list = guestShareToken
        ? await whiteboardApi.listPublicComments(guestShareToken, guestTicket)
        : await whiteboardApi.listComments(boardId)
      setComments(list)
      onCountChange?.(list.length)
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }, [boardId, guestShareToken, guestTicket, onCountChange])

  useEffect(() => {
    if (open) {
      void load()
    }
  }, [open, load])

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault()
    const trimmed = content.trim()
    if (!trimmed || sending) return
    setSending(true)
    try {
      const created = guestContext
        ? await whiteboardApi.createPublicComment(
            guestContext.shareToken,
            {
              guestName: guestContext.guestName.trim() || 'Guest',
              content: trimmed,
            },
            guestContext.ticket,
          )
        : await whiteboardApi.createComment(boardId, trimmed)
      setComments((prev) => {
        const next = [...prev, created]
        onCountChange?.(next.length)
        return next
      })
      setContent('')
      await showToast('success', t('commentPosted'))
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    } finally {
      setSending(false)
    }
  }

  const handleDelete = async (comment: CommentDTO) => {
    if (guestContext) return
    const ok = await confirmAction({
      title: t('deleteCommentConfirmTitle'),
      content: t('deleteCommentConfirmBody'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await whiteboardApi.deleteComment(boardId, comment.id)
      setComments((prev) => {
        const next = prev.filter((c) => c.id !== comment.id)
        onCountChange?.(next.length)
        return next
      })
      await showToast('success', t('commentDeleted'))
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    }
  }

  const handleCreateTask = async (cm: CommentDTO) => {
    const boardUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/apps/whiteboard/boards/${encodeURIComponent(boardId)}`
        : ''
    const summaryTitle =
      cm.content.length > 48 ? `${cm.content.slice(0, 48)}...` : cm.content
    const lines = [
      t('taskPrefillBoardLine', { title: boardTitle || boardId }),
      t('taskPrefillCommentLine', {
        author: cm.userName || `#${cm.userId}`,
        content: cm.content,
      }),
      '',
      t('taskPrefillLinkLine', { url: boardUrl }),
    ]
    await createWorkspaceTask({
      name: `[${boardTitle || t('appTitle')}] ${summaryTitle}`,
      content: lines.join('\n'),
    })
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('commentsTitle')}
      description={t('commentsDesc')}
      footer={
        <form
          onSubmit={(e) => void handleSend(e)}
          className="flex w-full flex-col gap-2"
        >
          {guestContext && (
            <input
              type="text"
              value={guestContext.guestName}
              onChange={(e) => guestContext.onGuestNameChange(e.target.value)}
              placeholder={t('guestNamePlaceholder')}
              maxLength={40}
              className="wb-input text-xs"
            />
          )}
          <div className="flex w-full items-end gap-2">
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault()
                  void handleSend()
                }
              }}
              placeholder={t('commentPlaceholder')}
              rows={2}
              maxLength={1000}
              className="wb-textarea min-h-[56px] flex-1"
            />
            <button
              type="submit"
              disabled={sending || !content.trim()}
              className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white whitespace-nowrap wb-hover-primary disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5 shrink-0" />
              <span>{t('sendComment')}</span>
            </button>
          </div>
        </form>
      }
    >
      {loading && comments.length === 0 ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-20 rounded-xl bg-[var(--block-2)] animate-pulse"
            />
          ))}
        </div>
      ) : comments.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block-2)] px-6 py-10 text-center">
          <MessageSquare className="h-8 w-8 text-[var(--text-4)]" />
          <p className="mt-2.5 text-sm font-medium text-[var(--text)]">
            {t('noComments')}
          </p>
          <p className="mt-1 text-xs text-[var(--text-3)]">
            {t('noCommentsDesc')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {comments.map((cm) => {
            const canDelete =
              !guestContext &&
              Boolean(currentUser) &&
              (currentUser!.id === cm.userId || currentUser!.isAdmin)
            const initial = (cm.userName || '?').slice(0, 1).toUpperCase()
            return (
              <div
                key={cm.id}
                className="group rounded-xl bg-[var(--block-2)] px-3.5 py-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      !guestContext &&
                      cm.userId > 0 &&
                      void openUserCardSafe(cm.userId)
                    }
                    className="flex min-w-0 items-center gap-2 text-left"
                  >
                    {cm.userAvatar ? (
                      <img
                        src={cm.userAvatar}
                        alt={cm.userName}
                        className="h-5 w-5 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
                        {initial}
                      </span>
                    )}
                    <span className="truncate text-xs font-semibold text-[var(--text)]">
                      {cm.userName || `#${cm.userId}`}
                    </span>
                    <span className="shrink-0 text-[11px] text-[var(--text-3)]">
                      {formatRelativeTime(cm.createdAt, locale)}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                    {!guestContext && (
                      <button
                        type="button"
                        onClick={() => void handleCreateTask(cm)}
                        title={t('createTaskFromComment')}
                        aria-label={t('createTaskFromComment')}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)]"
                      >
                        <CheckSquare className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(cm)}
                        aria-label={t('delete')}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[var(--text)]">
                  {cm.content}
                </p>
              </div>
            )
          })}
        </div>
      )}
    </Drawer>
  )
}
