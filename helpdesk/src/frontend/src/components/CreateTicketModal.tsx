import { useEffect, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { AttachmentList, UploadButton } from '@/components/TicketBadges'
import { createInternalTicket, uploadAttachment } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { scrollToFieldError, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type {
  QueueItem,
  Ticket,
  TicketPriority,
  UploadedFileRef,
} from '@/lib/types'

const DRAFT_KEY = 'helpdesk:new-ticket-draft:v1'

interface DraftData {
  title: string
  description: string
  priority: TicketPriority
  queueId: string
  attachments: Array<UploadedFileRef>
}

export function CreateTicketModal({
  open,
  queues,
  onClose,
  onCreated,
}: {
  open: boolean
  queues: Array<QueueItem>
  onClose: () => void
  onCreated: (ticket: Ticket) => void
}) {
  const { t } = useLocale()
  const { mounted, state: animState } = useAnimatedPresence(open, 180)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState<TicketPriority>('normal')
  const [queueId, setQueueId] = useState(queues[0]?.id ?? 'q_tech')
  const [attachments, setAttachments] = useState<Array<UploadedFileRef>>([])
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [restoredDraft, setRestoredDraft] = useState(false)
  const [errors, setErrors] = useState<{ title?: string }>({})

  const titleRef = useRef<HTMLInputElement>(null)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY)
      if (raw) {
        const d = JSON.parse(raw) as Partial<DraftData>
        if (
          d.title ||
          d.description ||
          (d.attachments && d.attachments.length > 0)
        ) {
          setTitle(d.title ?? '')
          setDescription(d.description ?? '')
          setPriority(d.priority ?? 'normal')
          if (d.queueId && queues.some((q) => q.id === d.queueId)) {
            setQueueId(d.queueId)
          }
          setAttachments(Array.isArray(d.attachments) ? d.attachments : [])
          setRestoredDraft(true)
          return
        }
      }
    } catch {
      // ignore
    }
    if (queues[0] && !queues.some((q) => q.id === queueId)) {
      setQueueId(queues[0].id)
    }
  }, [open, queues])

  useEffect(() => {
    if (!open) return
    const payload: DraftData = {
      title,
      description,
      priority,
      queueId,
      attachments,
    }
    try {
      if (title.trim() || description.trim() || attachments.length > 0) {
        window.localStorage.setItem(DRAFT_KEY, JSON.stringify(payload))
      } else {
        window.localStorage.removeItem(DRAFT_KEY)
      }
    } catch {
      // ignore
    }
  }, [open, title, description, priority, queueId, attachments])

  if (!mounted) return null

  const clearDraft = () => {
    setTitle('')
    setDescription('')
    setPriority('normal')
    setQueueId(queues[0]?.id ?? 'q_tech')
    setAttachments([])
    setRestoredDraft(false)
    setErrors({})
    try {
      window.localStorage.removeItem(DRAFT_KEY)
    } catch {
      // ignore
    }
  }

  const handleUpload = async (files: FileList) => {
    setUploading(true)
    try {
      const uploaded: Array<UploadedFileRef> = []
      for (const f of Array.from(files).slice(0, 6)) {
        const res = await uploadAttachment(f)
        uploaded.push(res.file)
      }
      setAttachments((prev) => [...prev, ...uploaded].slice(0, 10))
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setUploading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (title.trim().length < 2) {
      setErrors({ title: '请输入至少 2 个字的工单标题' })
      scrollToFieldError(titleRef.current)
      return
    }
    setErrors({})
    setSubmitting(true)
    try {
      const res = await createInternalTicket({
        title: title.trim(),
        description: description.trim(),
        priority,
        queueId: queueId || queues[0]?.id || 'q_tech',
        attachments,
      })
      clearDraft()
      await showToast(
        'success',
        t('ticketCreated', { no: res.ticket.ticketNo }),
      )
      onCreated(res.ticket)
      onClose()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      data-state={animState}
      className="fixed inset-0 z-50 flex items-center justify-center hd-backdrop px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={animState}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[var(--block)] shadow-[var(--overlay-shadow)] hd-modal-panel"
      >
        <div className="flex shrink-0 items-center justify-between px-5 py-4 border-b border-[var(--separator)]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] hd-hover-fill"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="text-base font-semibold text-[var(--text)]">
              {t('createTicketTitle')}
            </h2>
          </div>
          {restoredDraft && (
            <button
              type="button"
              onClick={clearDraft}
              className="text-xs text-[var(--primary-text)] hover:underline"
            >
              {t('clearDraft')}
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {restoredDraft && (
            <div className="rounded-lg bg-[var(--primary-soft)] px-3 py-2 text-xs text-[var(--primary-text)]">
              {t('draftRestored')}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('fieldTitle')}{' '}
              <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input
              ref={titleRef}
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                if (errors.title) setErrors({})
              }}
              placeholder={t('fieldTitlePlaceholder')}
              className="hd-input"
              maxLength={200}
            />
            {errors.title && (
              <p className="mt-1 text-xs text-[var(--danger-text)]">
                {errors.title}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldQueue')}
              </label>
              <AppSelect
                value={queueId}
                onValueChange={setQueueId}
                className="w-full"
                options={queues.map((q) => ({
                  value: q.id,
                  label: q.name,
                  dotColor: q.color,
                }))}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('fieldPriority')}
              </label>
              <AppSelect
                value={priority}
                onValueChange={(v) => setPriority(v as TicketPriority)}
                className="w-full"
                options={[
                  { value: 'urgent', label: t('priority_urgent') },
                  { value: 'high', label: t('priority_high') },
                  { value: 'normal', label: t('priority_normal') },
                  { value: 'low', label: t('priority_low') },
                ]}
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('fieldDesc')}
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('fieldDescPlaceholder')}
              rows={4}
              className="hd-textarea"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-2)]">
                {t('fieldAttachments')}
              </span>
              <UploadButton
                uploading={uploading}
                onSelectFiles={(fl) => void handleUpload(fl)}
              />
            </div>
            <AttachmentList
              attachments={attachments}
              onRemove={(id) =>
                setAttachments((prev) => prev.filter((a) => a.id !== id))
              }
            />
          </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 px-5 py-3 border-t border-[var(--separator)]">
            <button
              type="button"
              onClick={onClose}
              className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] hd-hover-fill whitespace-nowrap shrink-0"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting || uploading}
              className="inline-flex h-10 md:h-8 min-w-[96px] items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white transition-colors hd-hover-primary disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{submitting ? t('submitting') : t('submit')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
