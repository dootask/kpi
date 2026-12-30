import { useMemo, useState } from 'react'
import {
  Archive,
  Bookmark as BookmarkIcon,
  Building2,
  ChevronRight,
  FolderPlus,
  Globe,
  Hash,
  Layers,
  Link2Off,
  Lock,
  Pencil,
  Pin,
  Trash2,
} from 'lucide-react'
import { FolderIconGlyph } from '@/components/FolderIcons'
import { useI18n } from '@/lib/i18n'
import type {
  BookmarkStats,
  Folder,
  NavView,
  Tag,
  VisibilityScope,
} from '@/lib/types'
import { cn, getAccentClasses } from '@/lib/utils'

export interface NavigationPanelProps {
  activeView: NavView
  onSelectView: (view: NavView) => void
  selectedFolderId: string
  onSelectFolder: (folderId: string) => void
  selectedVisibility: '' | VisibilityScope
  onSelectVisibility: (v: '' | VisibilityScope) => void
  selectedTag: string
  onSelectTag: (tag: string) => void
  folders: Folder[]
  tags: Tag[]
  stats: BookmarkStats
  collectionsCount: number
  currentUserId: number
  isAdmin: boolean
  onCreateFolder: () => void
  onEditFolder: (f: Folder) => void
  onDeleteFolder: (f: Folder) => void
  onAfterSelect?: () => void
}

function CountPill({
  count,
  tone = 'muted',
}: {
  count: number
  tone?: 'muted' | 'danger' | 'brand'
}) {
  if (count <= 0) return null
  return (
    <span
      className={cn(
        'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-semibold leading-none tabular-nums',
        tone === 'danger'
          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
          : tone === 'brand'
            ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
            : 'bg-[var(--fill)] text-[var(--text-3)]',
      )}
    >
      <span>{count}</span>
    </span>
  )
}

export function NavigationPanel({
  activeView,
  onSelectView,
  selectedFolderId,
  onSelectFolder,
  selectedVisibility,
  onSelectVisibility,
  selectedTag,
  onSelectTag,
  folders,
  tags,
  stats,
  collectionsCount,
  currentUserId,
  isAdmin,
  onCreateFolder,
  onEditFolder,
  onDeleteFolder,
  onAfterSelect,
}: NavigationPanelProps) {
  const { t } = useI18n()
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const folderTree = useMemo(() => {
    const byParent = new Map<string, Folder[]>()
    for (const f of folders) {
      const pid = f.parent_id || ''
      const arr = byParent.get(pid) ?? []
      arr.push(f)
      byParent.set(pid, arr)
    }
    return byParent
  }, [folders])

  const views: Array<{
    id: NavView
    label: string
    Icon: typeof BookmarkIcon
    count: number
    tone: 'muted' | 'danger' | 'brand'
  }> = [
    {
      id: 'all',
      label: t('viewAll'),
      Icon: BookmarkIcon,
      count: stats.total,
      tone: 'muted',
    },
    {
      id: 'pinned',
      label: t('viewPinned'),
      Icon: Pin,
      count: stats.pinned,
      tone: 'brand',
    },
    {
      id: 'collections',
      label: t('viewCollections'),
      Icon: Layers,
      count: collectionsCount,
      tone: 'brand',
    },
    {
      id: 'broken',
      label: t('viewBroken'),
      Icon: Link2Off,
      count: stats.broken,
      tone: 'danger',
    },
    {
      id: 'archived',
      label: t('viewArchived'),
      Icon: Archive,
      count: stats.archived,
      tone: 'muted',
    },
  ]

  const scopes: Array<{
    id: '' | VisibilityScope
    label: string
    Icon: typeof Globe
  }> = [
    { id: '', label: t('scopeAllVisible'), Icon: Globe },
    { id: 'all', label: t('scopeAll'), Icon: Globe },
    { id: 'department', label: t('scopeDepartment'), Icon: Building2 },
    { id: 'personal', label: t('scopePersonal'), Icon: Lock },
  ]

  const renderFolderNodes = (parentId: string, depth: number) => {
    const list = folderTree.get(parentId) ?? []
    return list.map((f) => {
      const children = folderTree.get(f.id) ?? []
      const hasChildren = children.length > 0
      const isCollapsed = Boolean(collapsed[f.id])
      const active = selectedFolderId === f.id && activeView === 'all'
      const accent = getAccentClasses(f.color)
      const canManage = isAdmin || (currentUserId > 0 && f.created_by === currentUserId)

      return (
        <div key={f.id} className="flex flex-col">
          <div
            className={cn(
              'group flex min-h-[34px] items-center gap-1 rounded-xl pr-1.5 transition-colors',
              active
                ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] font-medium'
                : 'text-[var(--text-2)] bm-pill-hover hover:text-[var(--text)]',
            )}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setCollapsed((prev) => ({ ...prev, [f.id]: !prev[f.id] }))
                }}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-3)] hover:bg-[var(--fill)]"
              >
                <ChevronRight
                  className={cn(
                    'h-3.5 w-3.5 transition-transform duration-150',
                    !isCollapsed && 'rotate-90',
                  )}
                />
              </button>
            ) : (
              <span className="w-2 shrink-0" />
            )}

            <button
              type="button"
              onClick={() => {
                onSelectView('all')
                onSelectFolder(active ? '' : f.id)
                onAfterSelect?.()
              }}
              className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left text-[13px]"
            >
              <FolderIconGlyph
                icon={f.icon}
                className={cn(
                  'h-4 w-4 shrink-0',
                  active ? 'text-[var(--primary-text)]' : accent.text,
                )}
              />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
            </button>

            {canManage && (
              <div className="flex shrink-0 items-center gap-0.5 opacity-0 invisible transition-opacity group-hover:opacity-100 group-hover:visible pointer-coarse:opacity-100 pointer-coarse:visible">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onEditFolder(f)
                  }}
                  aria-label={t('editFolder')}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onDeleteFolder(f)
                  }}
                  aria-label={t('deleteFolder')}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}

            <CountPill count={f.bookmark_count} />
          </div>

          {hasChildren && !isCollapsed && (
            <div className="flex flex-col">
              {renderFolderNodes(f.id, depth + 1)}
            </div>
          )}
        </div>
      )
    })
  }

  return (
    <div className="flex flex-col gap-5 pb-4 select-none">
      {/* Views */}
      <div className="flex flex-col gap-0.5">
        {views.map(({ id, label, Icon, count, tone }) => {
          const active = activeView === id && !selectedFolderId
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectView(id)
                onSelectFolder('')
                onAfterSelect?.()
              }}
              className={cn(
                'flex h-9 items-center gap-2.5 rounded-xl px-2.5 text-[13px] transition-colors',
                active
                  ? 'bg-[var(--primary-soft)] font-semibold text-[var(--primary-text)]'
                  : 'font-medium text-[var(--text-2)] bm-pill-hover hover:text-[var(--text)]',
              )}
            >
              <Icon
                className={cn(
                  'h-4 w-4 shrink-0',
                  active
                    ? 'text-[var(--primary-text)]'
                    : id === 'broken' && count > 0
                      ? 'text-[var(--danger-text)]'
                      : 'text-[var(--text-3)]',
                )}
              />
              <span className="min-w-0 flex-1 truncate text-left leading-none">
                {label}
              </span>
              <CountPill count={count} tone={tone} />
            </button>
          )
        })}
      </div>

      {/* Folders tree */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between px-2.5 pb-0.5">
          <span className="text-[11px] font-semibold tracking-wider text-[var(--text-3)] uppercase">
            {t('foldersSection')}
          </span>
          <button
            type="button"
            onClick={onCreateFolder}
            title={t('newFolder')}
            aria-label={t('newFolder')}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-3)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>
        {renderFolderNodes('', 0)}
      </div>

      {/* Visibility scope */}
      <div className="flex flex-col gap-0.5">
        <span className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-[var(--text-3)] uppercase">
          {t('scopeSection')}
        </span>
        {scopes.map(({ id, label, Icon }) => {
          const active = selectedVisibility === id
          return (
            <button
              key={id || 'any'}
              type="button"
              onClick={() => {
                onSelectVisibility(id)
                onAfterSelect?.()
              }}
              className={cn(
                'flex h-8 items-center gap-2 rounded-xl px-2.5 text-[13px] transition-colors',
                active
                  ? 'bg-[var(--block)] font-medium text-[var(--text)] shadow-xs'
                  : 'text-[var(--text-2)] bm-pill-hover hover:text-[var(--text)]',
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
              <span className="truncate leading-none">{label}</span>
            </button>
          )
        })}
      </div>

      {/* Tags */}
      {tags.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="px-2.5 text-[11px] font-semibold tracking-wider text-[var(--text-3)] uppercase">
            {t('tagsSection')}
          </span>
          <div className="flex flex-wrap gap-1.5 px-1">
            {tags.map((tag) => {
              const active = selectedTag === tag.name
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => {
                    onSelectTag(active ? '' : tag.name)
                    onAfterSelect?.()
                  }}
                  className={cn(
                    'inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors',
                    active
                      ? 'bg-[var(--brand)] text-white'
                      : 'bg-[var(--block)] text-[var(--text-2)] hover:text-[var(--text)]',
                  )}
                >
                  <Hash className="h-3 w-3 shrink-0 opacity-70" />
                  <span className="max-w-[110px] truncate">{tag.name}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
