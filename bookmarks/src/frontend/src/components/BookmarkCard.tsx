import { useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Building2,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Link2Off,
  Lock,
  MoreHorizontal,
  MousePointerClick,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { overlayCollisionPadding } from '@/lib/host-layout'
import { useI18n } from '@/lib/i18n'
import type { Bookmark } from '@/lib/types'
import { cn, extractHostname, getAccentClasses } from '@/lib/utils'

export function FaviconBadge({
  favicon,
  title,
  url,
  size = 'md',
}: {
  favicon?: string
  title: string
  url: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const [failed, setFailed] = useState(false)
  const host = extractHostname(url)
  const initial = (title.trim() || host || 'B').slice(0, 1).toUpperCase()
  const dim =
    size === 'sm'
      ? 'h-6 w-6 rounded-md text-[11px]'
      : size === 'lg'
        ? 'h-10 w-10 rounded-xl text-sm'
        : 'h-8 w-8 rounded-lg text-xs'

  if (favicon && !failed) {
    return (
      <span
        className={cn(
          'inline-flex shrink-0 items-center justify-center overflow-hidden bg-[var(--fill)]',
          dim,
        )}
      >
        <img
          src={favicon}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-4 w-4 object-contain"
          onError={() => setFailed(true)}
        />
      </span>
    )
  }

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)] select-none',
        dim,
      )}
    >
      {initial}
    </span>
  )
}

export function HealthBadge({ bookmark }: { bookmark: Bookmark }) {
  const { t } = useI18n()
  if (bookmark.health_status === 'broken') {
    return (
      <span
        title={bookmark.health_error || undefined}
        className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 text-[11px] font-medium leading-none text-[var(--danger-text)] whitespace-nowrap"
      >
        <Link2Off className="h-3 w-3 shrink-0" />
        <span>
          {t('healthBroken')}
          {bookmark.http_status > 0 ? ` ${bookmark.http_status}` : ''}
        </span>
      </span>
    )
  }
  if (bookmark.health_status === 'warning') {
    return (
      <span
        title={bookmark.health_error || undefined}
        className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 text-[11px] font-medium leading-none text-[var(--warning-text)] whitespace-nowrap"
      >
        <AlertTriangle className="h-3 w-3 shrink-0" />
        <span>
          {t('healthWarning')}
          {bookmark.http_status > 0 ? ` ${bookmark.http_status}` : ''}
        </span>
      </span>
    )
  }
  return null
}

export function VisibilityBadge({ scope }: { scope: Bookmark['visibility'] }) {
  const { t } = useI18n()
  if (scope === 'personal') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-[var(--violet-soft)] px-2 text-[11px] font-medium leading-none text-[var(--violet-text)] whitespace-nowrap">
        <Lock className="h-3 w-3 shrink-0" />
        <span>{t('scopePersonal')}</span>
      </span>
    )
  }
  if (scope === 'department') {
    return (
      <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-[var(--info-soft)] px-2 text-[11px] font-medium leading-none text-[var(--info-text)] whitespace-nowrap">
        <Building2 className="h-3 w-3 shrink-0" />
        <span>{t('scopeDepartment')}</span>
      </span>
    )
  }
  return (
    <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium leading-none text-[var(--text-3)] whitespace-nowrap">
      <Globe className="h-3 w-3 shrink-0" />
      <span>{t('scopeAll')}</span>
    </span>
  )
}

export interface BookmarkActions {
  onOpen: (b: Bookmark) => void
  onInspect: (b: Bookmark) => void
  onCopy: (b: Bookmark) => void
  onEdit: (b: Bookmark) => void
  onTogglePin: (b: Bookmark) => void
  onToggleArchive: (b: Bookmark) => void
  onRecheck: (b: Bookmark) => void
  onDelete: (b: Bookmark) => void
  checkingId?: string | null
}

function MoreActionsMenu({
  bookmark,
  actions,
}: {
  bookmark: Bookmark
  actions: BookmarkActions
}) {
  const { t } = useI18n()
  const isChecking = actions.checkingId === bookmark.id

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          aria-label={t('moreActions')}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)] outline-none"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={overlayCollisionPadding()}
          onClick={(e) => e.stopPropagation()}
          className="z-[90] min-w-48 max-w-60 rounded-xl bg-[var(--overlay)] p-1.5 text-[var(--text)] animate-in fade-in-0 zoom-in-95 duration-150"
          style={{ boxShadow: 'var(--overlay-shadow)' }}
        >
          <DropdownMenu.Item
            onSelect={() => actions.onOpen(bookmark)}
            className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
          >
            <ExternalLink className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
            <span className="truncate">{t('openLink')}</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={() => actions.onCopy(bookmark)}
            className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
          >
            <Copy className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
            <span className="truncate">{t('copyUrl')}</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={() => actions.onRecheck(bookmark)}
            disabled={isChecking}
            className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)] disabled:opacity-50"
          >
            <Activity className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
            <span className="truncate">{t('recheckHealth')}</span>
          </DropdownMenu.Item>

          {bookmark.can_edit && (
            <>
              <DropdownMenu.Separator className="my-1 mx-2 h-px bg-[var(--separator)]" />
              {!bookmark.is_archived && (
                <DropdownMenu.Item
                  onSelect={() => actions.onTogglePin(bookmark)}
                  className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
                >
                  {bookmark.is_pinned ? (
                    <PinOff className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                  ) : (
                    <Pin className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                  )}
                  <span className="truncate">
                    {bookmark.is_pinned ? t('unpinBookmark') : t('pinBookmark')}
                  </span>
                </DropdownMenu.Item>
              )}
              <DropdownMenu.Item
                onSelect={() => actions.onEdit(bookmark)}
                className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
              >
                <Pencil className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                <span className="truncate">
                  {bookmark.health_status === 'broken'
                    ? t('fixUrl')
                    : t('editBookmark')}
                </span>
              </DropdownMenu.Item>
              <DropdownMenu.Item
                onSelect={() => actions.onToggleArchive(bookmark)}
                className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-[var(--fill-hover)]"
              >
                {bookmark.is_archived ? (
                  <ArchiveRestore className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                ) : (
                  <Archive className="h-4 w-4 shrink-0 text-[var(--text-2)]" />
                )}
                <span className="truncate">
                  {bookmark.is_archived
                    ? t('restoreBookmark')
                    : t('archiveBookmark')}
                </span>
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-1 mx-2 h-px bg-[var(--separator)]" />
              <DropdownMenu.Item
                onSelect={() => actions.onDelete(bookmark)}
                className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 pointer-coarse:py-2.5 text-[13px] text-[var(--danger-text)] outline-none transition-colors data-[highlighted]:bg-[var(--danger-soft)]"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                <span className="truncate">{t('deleteBookmark')}</span>
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export function BookmarkGridCard({
  bookmark,
  actions,
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: {
  bookmark: Bookmark
  actions: BookmarkActions
  selectionMode?: boolean
  selected?: boolean
  onToggleSelect?: (id: string) => void
}) {
  const { t } = useI18n()
  const [coverFailed, setCoverFailed] = useState(false)
  const host = extractHostname(bookmark.url)

  const handleCardClick = () => {
    if (selectionMode) {
      if (bookmark.can_edit) onToggleSelect?.(bookmark.id)
      return
    }
    actions.onInspect(bookmark)
  }

  return (
    <article
      onClick={handleCardClick}
      className={cn(
        'bm-card-hover group flex cursor-pointer flex-col overflow-hidden rounded-2xl bg-[var(--block)]',
        selectionMode && selected && 'ring-2 ring-inset ring-[var(--brand)]',
      )}
    >
      {bookmark.og_image && !coverFailed && (
        <div className="relative h-32 w-full shrink-0 overflow-hidden bg-[var(--block-2)]">
          <img
            src={bookmark.og_image}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            onError={() => setCoverFailed(true)}
          />
        </div>
      )}

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start gap-2.5">
          {selectionMode && (
            <button
              type="button"
              disabled={!bookmark.can_edit}
              onClick={(e) => {
                e.stopPropagation()
                if (bookmark.can_edit) onToggleSelect?.(bookmark.id)
              }}
              aria-label="select"
              className="flex h-8 shrink-0 items-center justify-center disabled:opacity-35"
            >
              <span
                className={cn(
                  'inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors',
                  selected
                    ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                    : 'border-[var(--text-4)] bg-transparent',
                )}
              >
                {selected && <Check className="h-3 w-3 stroke-[3]" />}
              </span>
            </button>
          )}
          <FaviconBadge
            favicon={bookmark.favicon}
            title={bookmark.title}
            url={bookmark.url}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--text)]">
                {bookmark.title}
              </h3>
              {bookmark.is_pinned && (
                <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              {bookmark.shortcut && (
                <span className="inline-flex h-[18px] shrink-0 items-center rounded bg-[var(--fill)] px-1.5 font-mono text-[11px] font-medium leading-none text-[var(--primary-text)]">
                  /{bookmark.shortcut}
                </span>
              )}
              <p className="min-w-0 flex-1 truncate text-xs text-[var(--text-3)]">
                {host}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                actions.onOpen(bookmark)
              }}
              aria-label={t('openLink')}
              title={t('openLink')}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <MoreActionsMenu bookmark={bookmark} actions={actions} />
          </div>
        </div>

        <p className="mt-2.5 line-clamp-2 min-h-[2.5rem] text-[13px] leading-relaxed text-[var(--text-2)]">
          {bookmark.description || bookmark.url}
        </p>

        {/* Broken-link inline quick-fix / archive strip */}
        {bookmark.health_status === 'broken' && bookmark.can_edit && !bookmark.is_archived && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--danger-soft)] px-2.5 py-1.5"
          >
            <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[var(--danger-text)]">
              {bookmark.health_error ||
                t('consecutiveFailures', { count: bookmark.consecutive_failures })}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => actions.onEdit(bookmark)}
                className="rounded-md bg-[var(--block)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill)]"
              >
                {t('fixUrl')}
              </button>
              <button
                type="button"
                onClick={() => actions.onToggleArchive(bookmark)}
                className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[var(--danger-text)] transition-colors hover:bg-[var(--block)]/60"
              >
                {t('archiveBookmark')}
              </button>
            </div>
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 pt-3">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <HealthBadge bookmark={bookmark} />
            {bookmark.folder_name && (
              <span className="inline-flex h-5 max-w-[120px] items-center truncate rounded-full bg-[var(--fill)] px-2 text-[11px] font-medium leading-none text-[var(--text-2)]">
                {bookmark.folder_name}
              </span>
            )}
            <VisibilityBadge scope={bookmark.visibility} />
            {bookmark.tags.slice(0, 2).map((tag) => {
              const accent = getAccentClasses(tag.color)
              return (
                <span
                  key={tag.id}
                  className={cn(
                    'inline-flex h-5 max-w-[96px] items-center truncate rounded-full px-2 text-[11px] font-medium leading-none',
                    accent.bgSoft,
                    accent.text,
                  )}
                >
                  #{tag.name}
                </span>
              )
            })}
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--text-3)] tabular-nums">
            <MousePointerClick className="h-3 w-3 shrink-0" />
            <span>{bookmark.click_count}</span>
          </span>
        </div>
      </div>
    </article>
  )
}

export function BookmarkListRow({
  bookmark,
  actions,
  isLast,
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: {
  bookmark: Bookmark
  actions: BookmarkActions
  isLast: boolean
  selectionMode?: boolean
  selected?: boolean
  onToggleSelect?: (id: string) => void
}) {
  const { t } = useI18n()
  const host = extractHostname(bookmark.url)

  const handleRowClick = () => {
    if (selectionMode) {
      if (bookmark.can_edit) onToggleSelect?.(bookmark.id)
      return
    }
    actions.onInspect(bookmark)
  }

  return (
    <div
      onClick={handleRowClick}
      className={cn(
        'bm-row-hover flex min-h-[60px] cursor-pointer items-center gap-3 px-4 py-3 transition-colors',
        !isLast && 'border-b border-[var(--separator)]',
        selectionMode && selected && 'bg-[var(--primary-soft)]/50',
      )}
    >
      {selectionMode && (
        <button
          type="button"
          disabled={!bookmark.can_edit}
          onClick={(e) => {
            e.stopPropagation()
            if (bookmark.can_edit) onToggleSelect?.(bookmark.id)
          }}
          aria-label="select"
          className="flex h-6 shrink-0 items-center justify-center disabled:opacity-35"
        >
          <span
            className={cn(
              'inline-flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors',
              selected
                ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                : 'border-[var(--text-4)] bg-transparent',
            )}
          >
            {selected && <Check className="h-3 w-3 stroke-[3]" />}
          </span>
        </button>
      )}
      <FaviconBadge
        favicon={bookmark.favicon}
        title={bookmark.title}
        url={bookmark.url}
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="min-w-0 truncate text-[14px] font-medium text-[var(--text)]">
            {bookmark.title}
          </span>
          {bookmark.shortcut && (
            <span className="inline-flex h-5 shrink-0 items-center rounded-md bg-[var(--fill)] px-1.5 font-mono text-[11px] font-medium text-[var(--primary-text)]">
              /{bookmark.shortcut}
            </span>
          )}
          {bookmark.is_pinned && (
            <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
          )}
          <HealthBadge bookmark={bookmark} />
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
          <span className="truncate">{host}</span>
          {bookmark.folder_name && (
            <span className="truncate text-[var(--text-2)]">
              {bookmark.folder_name}
            </span>
          )}
          {bookmark.description && (
            <span className="hidden truncate sm:inline max-w-md">
              {bookmark.description}
            </span>
          )}
        </div>
      </div>

      <div className="hidden shrink-0 items-center gap-2 md:flex">
        <VisibilityBadge scope={bookmark.visibility} />
        <span className="inline-flex min-w-[44px] items-center justify-end gap-1 text-xs text-[var(--text-3)] tabular-nums">
          <MousePointerClick className="h-3.5 w-3.5 shrink-0" />
          <span>{bookmark.click_count}</span>
        </span>
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex shrink-0 items-center gap-1"
      >
        <button
          type="button"
          onClick={() => actions.onOpen(bookmark)}
          aria-label={t('openLink')}
          title={t('openLink')}
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-3)] transition-colors hover:bg-[var(--primary-soft)] hover:text-[var(--primary-text)]"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
        <MoreActionsMenu bookmark={bookmark} actions={actions} />
      </div>
    </div>
  )
}
