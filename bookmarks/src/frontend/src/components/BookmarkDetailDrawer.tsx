import { useState } from 'react'
import {
  Activity,
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2Off,
  Loader2,
  MousePointerClick,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react'
import {
  FaviconBadge,
  HealthBadge,
  VisibilityBadge,
  type BookmarkActions,
} from '@/components/BookmarkCard'
import { Drawer } from '@/components/Drawer'
import { openUserCardSafe } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Bookmark } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { cn, extractHostname, formatRelativeTime, getAccentClasses } from '@/lib/utils'

interface BookmarkDetailDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  bookmark: Bookmark | null
  actions: BookmarkActions
}

export function BookmarkDetailDrawer({
  open,
  onOpenChange,
  bookmark,
  actions,
}: BookmarkDetailDrawerProps) {
  const { t, locale } = useI18n()
  const item = useFrozenSnapshot(bookmark, open)
  const [coverFailed, setCoverFailed] = useState(false)

  const isChecking = item ? actions.checkingId === item.id : false

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={item?.title || t('drawerDetailTitle')}
      description={item ? extractHostname(item.url) : undefined}
      footer={
        item && (
          <>
            {item.can_edit && (
              <button
                type="button"
                onClick={() => actions.onEdit(item)}
                className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3.5 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>
                  {item.health_status === 'broken'
                    ? t('fixUrl')
                    : t('editBookmark')}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => actions.onOpen(item)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{t('openLink')}</span>
            </button>
          </>
        )
      }
    >
      {item && (
        <div className="flex flex-col gap-5">
          {item.og_image && !coverFailed && (
            <div className="h-44 w-full overflow-hidden rounded-xl bg-[var(--block-2)]">
              <img
                src={item.og_image}
                alt=""
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
                onError={() => setCoverFailed(true)}
              />
            </div>
          )}

          {/* Header info */}
          <div className="flex items-start gap-3">
            <FaviconBadge
              favicon={item.favicon}
              title={item.title}
              url={item.url}
              size="lg"
            />
            <div className="min-w-0 flex-1">
              <h3 className="text-[16px] font-semibold leading-snug text-[var(--text)] break-words">
                {item.title}
              </h3>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  e.preventDefault()
                  actions.onOpen(item)
                }}
                className="mt-1 inline-block max-w-full break-all text-xs text-[var(--info-text)] hover:underline"
              >
                {item.url}
              </a>
            </div>
          </div>

          {item.description && (
            <p className="text-sm leading-relaxed text-[var(--text-2)] whitespace-pre-wrap">
              {item.description}
            </p>
          )}

          {/* Quick action bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => actions.onCopy(item)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
            >
              <Copy className="h-3.5 w-3.5 text-[var(--text-2)]" />
              <span>{t('copyUrl')}</span>
            </button>
            <button
              type="button"
              onClick={() => actions.onRecheck(item)}
              disabled={isChecking}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)] disabled:opacity-50"
            >
              {isChecking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-2)]" />
              ) : (
                <Activity className="h-3.5 w-3.5 text-[var(--text-2)]" />
              )}
              <span>{t('recheckHealth')}</span>
            </button>
            {item.can_edit && !item.is_archived && (
              <button
                type="button"
                onClick={() => actions.onTogglePin(item)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
              >
                {item.is_pinned ? (
                  <PinOff className="h-3.5 w-3.5 text-[var(--text-2)]" />
                ) : (
                  <Pin className="h-3.5 w-3.5 text-[var(--text-2)]" />
                )}
                <span>
                  {item.is_pinned ? t('unpinBookmark') : t('pinBookmark')}
                </span>
              </button>
            )}
            {item.can_edit && (
              <button
                type="button"
                onClick={() => actions.onToggleArchive(item)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-hover)]"
              >
                {item.is_archived ? (
                  <ArchiveRestore className="h-3.5 w-3.5 text-[var(--text-2)]" />
                ) : (
                  <Archive className="h-3.5 w-3.5 text-[var(--text-2)]" />
                )}
                <span>
                  {item.is_archived
                    ? t('restoreBookmark')
                    : t('archiveBookmark')}
                </span>
              </button>
            )}
            {item.can_edit && (
              <button
                type="button"
                onClick={() => actions.onDelete(item)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-colors hover:opacity-90"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('deleteBookmark')}</span>
              </button>
            )}
          </div>

          {/* Health diagnostics */}
          <div className="flex flex-col gap-2 rounded-xl bg-[var(--block-2)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text)]">
                {item.health_status === 'broken' ? (
                  <Link2Off className="h-4 w-4 text-[var(--danger-text)]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
                )}
                <span>
                  {item.health_status === 'healthy'
                    ? t('healthHealthy')
                    : item.health_status === 'warning'
                      ? t('healthWarning')
                      : item.health_status === 'broken'
                        ? t('healthBroken')
                        : t('healthUnknown')}
                </span>
                <HealthBadge bookmark={item} />
              </div>
              {item.last_checked_at && (
                <span className="text-xs text-[var(--text-3)]">
                  {t('lastChecked')}:{' '}
                  {formatRelativeTime(item.last_checked_at, locale)}
                </span>
              )}
            </div>
            {item.http_status > 0 && (
              <p className="text-xs text-[var(--text-2)] tabular-nums">
                {t('httpStatus')}: {item.http_status}
              </p>
            )}
            {item.health_error && (
              <p className="text-xs text-[var(--danger-text)] break-words">
                {t('errorDetail')}: {item.health_error}
              </p>
            )}
            {item.consecutive_failures > 0 && (
              <p className="text-xs text-[var(--text-3)]">
                {t('consecutiveFailures', { count: item.consecutive_failures })}
              </p>
            )}
          </div>

          {/* Meta details */}
          <div className="flex flex-col gap-2.5 text-[13px]">
            <div className="flex items-center justify-between gap-2 py-1">
              <span className="text-[var(--text-3)]">{t('fieldVisibility')}</span>
              <VisibilityBadge scope={item.visibility} />
            </div>
            {item.folder_name && (
              <div className="flex items-center justify-between gap-2 py-1">
                <span className="text-[var(--text-3)]">{t('fieldFolder')}</span>
                <span className="font-medium text-[var(--text)]">
                  {item.folder_name}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 py-1">
              <span className="text-[var(--text-3)]">
                {t('clicksCount', { count: item.click_count })}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--text-2)] tabular-nums">
                <MousePointerClick className="h-3.5 w-3.5" />
                <span>{item.click_count}</span>
              </span>
            </div>
            {item.creator_name && (
              <div className="flex items-center justify-between gap-2 py-1">
                <span className="text-[var(--text-3)]">{t('createdBy')}</span>
                <button
                  type="button"
                  onClick={() => void openUserCardSafe(item.creator_id)}
                  className="inline-flex items-center gap-1.5 font-medium text-[var(--text)] hover:text-[var(--primary-text)]"
                >
                  {item.creator_avatar && (
                    <img
                      src={item.creator_avatar}
                      alt=""
                      className="h-5 w-5 rounded-full object-cover"
                    />
                  )}
                  <span>{item.creator_name}</span>
                </button>
              </div>
            )}
            {item.tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {item.tags.map((tag) => {
                  const accent = getAccentClasses(tag.color)
                  return (
                    <span
                      key={tag.id}
                      className={cn(
                        'inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium',
                        accent.bgSoft,
                        accent.text,
                      )}
                    >
                      #{tag.name}
                    </span>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  )
}
