import { useEffect, useState } from 'react'
import { Popover as RadixPopover } from 'radix-ui'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Image as ImageIcon,
  Paperclip,
} from 'lucide-react'
import { downloadAttachmentShortLink } from '@/lib/api'
import {
  openUserCardSafe,
  previewDooTaskImages,
  showToast,
  useResolvedUserAvatar,
} from '@/lib/dootask'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { formatDurationMs } from '@/lib/sla'
import type {
  TicketPriority,
  TicketSlaStatus,
  TicketStatus,
  UploadedFileRef,
} from '@/lib/types'

export function StatusBadge({ status }: { status: TicketStatus }) {
  const { t } = useLocale()
  const styles: Record<TicketStatus, string> = {
    open: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    in_progress: 'bg-[var(--primary-soft)] text-[var(--primary-text)]',
    pending_customer: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    resolved: 'bg-[var(--fill)] text-[var(--text-2)]',
    closed: 'bg-[var(--fill)] text-[var(--text-3)]',
  }
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${styles[status]}`}
    >
      {t(`status_${status}`)}
    </span>
  )
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  const { t } = useLocale()
  const styles: Record<TicketPriority, string> = {
    urgent: 'bg-[var(--danger-soft)] text-[var(--danger-text)]',
    high: 'bg-[var(--warning-soft)] text-[var(--warning-text)]',
    normal: 'bg-[var(--info-soft)] text-[var(--info-text)]',
    low: 'bg-[var(--fill)] text-[var(--text-2)]',
  }
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${styles[priority]}`}
    >
      {t(`priority_${priority}`)}
    </span>
  )
}

export function SlaBadge({ sla }: { sla: TicketSlaStatus }) {
  const { t, locale } = useLocale()

  if (sla.overall === 'met') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-medium text-[var(--primary-text)] whitespace-nowrap">
        <CheckCircle2 className="h-3 w-3 shrink-0" />
        {t('slaMet')}
      </span>
    )
  }

  if (sla.overall === 'breached') {
    const label =
      sla.remainingMs !== null
        ? t('slaBreached', { time: formatDurationMs(sla.remainingMs, locale) })
        : t('slaOverdueShort')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-xs font-medium text-[var(--danger-text)] whitespace-nowrap">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        {label}
      </span>
    )
  }

  if (sla.overall === 'warning' && sla.remainingMs !== null) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-xs font-medium text-[var(--warning-text)] whitespace-nowrap">
        <Clock className="h-3 w-3 shrink-0" />
        {t('slaWarning', { time: formatDurationMs(sla.remainingMs, locale) })}
      </span>
    )
  }

  if (sla.remainingMs !== null) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fill)] px-2 py-0.5 text-xs text-[var(--text-2)] whitespace-nowrap">
        <Clock className="h-3 w-3 shrink-0" />
        {t('slaOk', { time: formatDurationMs(sla.remainingMs, locale) })}
      </span>
    )
  }

  return null
}

const AVATAR_PALETTE = [
  'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300',
  'bg-sky-500/18 text-sky-700 dark:text-sky-300',
  'bg-violet-500/18 text-violet-700 dark:text-violet-300',
  'bg-amber-500/18 text-amber-700 dark:text-amber-300',
  'bg-rose-500/18 text-rose-700 dark:text-rose-300',
  'bg-teal-500/18 text-teal-700 dark:text-teal-300',
]

function avatarFallbackColor(userid?: number | null, name?: string): string {
  let seed = userid && userid > 0 ? userid : 0
  if (seed === 0 && name) {
    for (let i = 0; i < name.length; i++) {
      seed = (seed * 31 + name.charCodeAt(i)) | 0
    }
  }
  return AVATAR_PALETTE[Math.abs(seed) % AVATAR_PALETTE.length]
}

export function UserChip({
  userid,
  name,
  avatar,
  muted,
}: {
  userid?: number | null
  name: string
  avatar?: string
  muted?: boolean
}) {
  const initial = (name || '?').trim().slice(0, 1).toUpperCase()
  const clickable = Boolean(userid && userid > 0)
  const resolvedAvatar = useResolvedUserAvatar(userid, avatar)
  const [imgBroken, setImgBroken] = useState(false)

  useEffect(() => {
    setImgBroken(false)
  }, [resolvedAvatar])

  const showImg = Boolean(resolvedAvatar) && !imgBroken

  const inner = (
    <>
      {showImg ? (
        <img
          src={resolvedAvatar}
          alt={name}
          onError={() => setImgBroken(true)}
          className="h-5 w-5 rounded-full object-cover shrink-0"
        />
      ) : (
        <span
          className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold shrink-0 ${avatarFallbackColor(userid, name)}`}
        >
          {initial}
        </span>
      )}
      <span
        className={`truncate text-xs ${muted ? 'text-[var(--text-3)]' : 'text-[var(--text)]'}`}
      >
        {name}
      </span>
    </>
  )

  if (clickable) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          void openUserCardSafe(userid!)
        }}
        className="inline-flex max-w-full items-center gap-1.5 rounded-full py-0.5 pr-1.5 pl-0.5 transition-colors hd-hover-fill"
      >
        {inner}
      </button>
    )
  }

  return (
    <span className="inline-flex max-w-full items-center gap-1.5">{inner}</span>
  )
}

export function TruncatedTitle({
  title,
  className = '',
}: {
  title: string
  className?: string
}) {
  return (
    <RadixPopover.Root>
      <RadixPopover.Trigger asChild>
        <span
          title={title}
          onClick={(e) => e.stopPropagation()}
          className={`block truncate cursor-pointer ${className}`}
        >
          {title}
        </span>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          sideOffset={6}
          collisionPadding={overlayCollisionPadding()}
          className="z-50 max-w-[280px] rounded-lg bg-[var(--overlay)] px-3 py-2 text-xs leading-relaxed text-[var(--text)] shadow-[var(--overlay-shadow)]"
        >
          {title}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}

export function AttachmentList({
  attachments,
  onRemove,
}: {
  attachments: Array<UploadedFileRef>
  onRemove?: (id: string) => void
}) {
  const { t } = useLocale()
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  if (!attachments.length) return null

  const imageUrls = attachments
    .filter((f) => f.kind === 'image')
    .map((f) => f.url)

  const handleDownload = async (file: UploadedFileRef) => {
    setDownloadingId(file.id)
    try {
      await downloadAttachmentShortLink(file)
    } catch (e) {
      await showToast('error', (e as Error).message)
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {attachments.map((file) => {
        const isImg = file.kind === 'image'
        const imgIdx = isImg ? imageUrls.indexOf(file.url) : -1
        return (
          <div
            key={file.id}
            className="flex items-center gap-2 rounded-lg bg-[var(--fill)] px-2.5 py-1.5 text-xs"
          >
            {isImg ? (
              <button
                type="button"
                onClick={() => {
                  void previewDooTaskImages(
                    imageUrls,
                    Math.max(0, imgIdx),
                  ).then((ok) => {
                    if (!ok) window.open(file.url, '_blank', 'noopener')
                  })
                }}
                className="flex items-center gap-1.5 text-left"
              >
                <img
                  src={file.url}
                  alt={file.name}
                  className="h-7 w-7 rounded object-cover shrink-0"
                />
                <span className="max-w-[140px] truncate text-[var(--text)]">
                  {file.name}
                </span>
              </button>
            ) : (
              <span className="flex items-center gap-1.5">
                <FileText className="h-4 w-4 text-[var(--text-3)] shrink-0" />
                <span className="max-w-[140px] truncate text-[var(--text)]">
                  {file.name}
                </span>
              </span>
            )}

            <button
              type="button"
              onClick={() => void handleDownload(file)}
              disabled={downloadingId === file.id}
              title={t('download')}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-2)] hd-hover-fill"
            >
              <Download className="h-3.5 w-3.5" />
            </button>

            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(file.id)}
                className="text-[var(--text-3)] hover:text-[var(--danger-text)] px-1"
              >
                ×
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function UploadButton({
  uploading,
  onSelectFiles,
  label,
}: {
  uploading: boolean
  onSelectFiles: (files: FileList) => void
  label?: string
}) {
  const { t } = useLocale()
  return (
    <label className="inline-flex h-10 md:h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hd-hover-fill whitespace-nowrap shrink-0">
      {uploading ? (
        <ImageIcon className="h-3.5 w-3.5 animate-pulse" />
      ) : (
        <Paperclip className="h-3.5 w-3.5" />
      )}
      <span>{uploading ? t('uploading') : (label ?? t('uploadBtn'))}</span>
      <input
        type="file"
        multiple
        disabled={uploading}
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onSelectFiles(e.target.files)
            e.target.value = ''
          }
        }}
      />
    </label>
  )
}
