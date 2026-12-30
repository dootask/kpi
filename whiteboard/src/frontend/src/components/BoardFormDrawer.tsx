import { useEffect, useRef, useState } from 'react'
import {
  Compass,
  GitBranch,
  Grid2x2,
  LayoutGrid,
  LayoutTemplate,
  Lock,
  MonitorSmartphone,
  Network,
  StickyNote,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { AppSelect } from '@/components/AppSelect'
import {
  pickHostUsers,
  showToast,
  useHydratedUsers,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  AccessMode,
  BoardSummaryDTO,
  BoardTemplate,
  SpaceDTO,
  TemplateItemDTO,
} from '@/lib/types'

interface BoardFormDrawerProps {
  open: boolean
  editingBoard: BoardSummaryDTO | null
  defaultSpaceId?: string
  spaces: SpaceDTO[]
  templates: TemplateItemDTO[]
  onOpenChange: (open: boolean) => void
  onOpenTemplateCenter?: () => void
  onSubmit: (payload: {
    id?: string
    title: string
    description: string
    spaceId: string
    template: BoardTemplate
    customTemplateId?: string
    accessMode: AccessMode
    editorIds: number[]
  }) => Promise<void>
}

export function BoardFormDrawer({
  open,
  editingBoard,
  defaultSpaceId = '',
  spaces,
  templates,
  onOpenChange,
  onOpenTemplateCenter,
  onSubmit,
}: BoardFormDrawerProps) {
  const { locale, t } = useLocale()
  const displayBoard = useFrozenSnapshot(editingBoard, open)
  const isEdit = Boolean(displayBoard)
  const canManagePerms = !isEdit || Boolean(displayBoard?.canManage)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [spaceId, setSpaceId] = useState('')
  const [template, setTemplate] = useState<BoardTemplate>('blank')
  const [customTemplateId, setCustomTemplateId] = useState('')
  const [accessMode, setAccessMode] = useState<AccessMode>('all_edit')
  const [editorIds, setEditorIds] = useState<number[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const titleInputRef = useRef<HTMLInputElement | null>(null)

  const hydratedEditors = useHydratedUsers(editorIds)

  useEffect(() => {
    if (!open) return
    setError('')
    if (editingBoard) {
      setTitle(editingBoard.title)
      setDescription(editingBoard.description)
      setSpaceId(editingBoard.spaceId || '')
      setTemplate('blank')
      setCustomTemplateId('')
      setAccessMode(editingBoard.accessMode || 'all_edit')
      setEditorIds(editingBoard.editorIds ?? [])
    } else {
      setTitle('')
      setDescription('')
      setSpaceId(
        defaultSpaceId &&
          defaultSpaceId !== 'all' &&
          defaultSpaceId !== 'uncategorized' &&
          defaultSpaceId !== 'trash'
          ? defaultSpaceId
          : '',
      )
      setTemplate('blank')
      setCustomTemplateId('')
      setAccessMode('all_edit')
      setEditorIds([])
    }
  }, [open, editingBoard, defaultSpaceId])

  const spaceOptions = [
    { value: '', label: t('uncategorized') },
    ...spaces.map((sp) => ({ value: sp.id, label: sp.name })),
  ]

  const builtInCards: Array<{
    key: BoardTemplate
    icon: React.ReactNode
  }> = [
    { key: 'blank', icon: <LayoutGrid className="h-4 w-4" /> },
    { key: 'architecture', icon: <Network className="h-4 w-4" /> },
    { key: 'swimlane', icon: <GitBranch className="h-4 w-4" /> },
    { key: 'journey', icon: <Compass className="h-4 w-4" /> },
    { key: 'quadrant', icon: <Grid2x2 className="h-4 w-4" /> },
    { key: 'brainstorm', icon: <StickyNote className="h-4 w-4" /> },
    { key: 'wireframe', icon: <MonitorSmartphone className="h-4 w-4" /> },
  ]

  const tplByKey = new Map(
    templates.filter((it) => it.builtIn && it.key).map((it) => [it.key!, it]),
  )

  const handlePickEditors = async () => {
    const picked = await pickHostUsers({
      selected: editorIds,
      max: 50,
      title: t('editorsWhitelistLabel'),
    })
    if (picked !== null) {
      setEditorIds(picked.map((u) => u.userid))
    }
  }

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (submitting) return
    const trimmed = title.trim()
    if (!trimmed) {
      setError(t('titleRequired'))
      const isCoarse = window.matchMedia('(pointer: coarse)').matches
      titleInputRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
      if (!isCoarse) {
        titleInputRef.current?.focus({ preventScroll: true })
      }
      return
    }
    setError('')
    setSubmitting(true)
    try {
      await onSubmit({
        id: editingBoard?.id,
        title: trimmed,
        description: description.trim(),
        spaceId,
        template,
        customTemplateId: customTemplateId || undefined,
        accessMode,
        editorIds,
      })
      onOpenChange(false)
    } catch (err) {
      await showToast('error', (err as Error).message || t('saveFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('editBoard') : t('newBoard')}
      description={isEdit ? displayBoard?.title : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg pointer-coarse:rounded-[10px] bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] wb-hover-button"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSave()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-4 text-[13px] font-medium text-white wb-hover-primary disabled:opacity-50"
          >
            {submitting
              ? isEdit
                ? t('saving')
                : t('creating')
              : isEdit
                ? t('save')
                : t('create')}
          </button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="wb-board-title"
            className="block text-xs font-medium text-[var(--text-2)]"
          >
            {t('boardTitleLabel')} <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            ref={titleInputRef}
            id="wb-board-title"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value)
              if (error) setError('')
            }}
            placeholder={t('boardTitlePlaceholder')}
            maxLength={120}
            className="wb-input"
          />
          {error && (
            <p className="text-xs text-[var(--danger-text)]">{error}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="wb-board-space"
            className="block text-xs font-medium text-[var(--text-2)]"
          >
            {t('boardSpaceLabel')}
          </label>
          <AppSelect
            id="wb-board-space"
            value={spaceId}
            onValueChange={setSpaceId}
            options={spaceOptions}
            placeholder={t('uncategorized')}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="wb-board-desc"
            className="block text-xs font-medium text-[var(--text-2)]"
          >
            {t('boardDescLabel')}
          </label>
          <textarea
            id="wb-board-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('boardDescPlaceholder')}
            rows={2}
            maxLength={400}
            className="wb-textarea"
          />
        </div>

        {/* Collaboration Access Control */}
        {canManagePerms && (
          <div className="space-y-2.5 pt-1">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('accessModeLabel')}
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setAccessMode('all_edit')}
                className={`flex items-start gap-2.5 rounded-xl p-3 text-left transition-colors ${
                  accessMode === 'all_edit'
                    ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                    : 'bg-[var(--block-2)] wb-hover-fill'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    accessMode === 'all_edit'
                      ? 'bg-[var(--brand)] text-white'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  <Users className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-[13px] font-medium leading-tight ${
                      accessMode === 'all_edit'
                        ? 'text-[var(--primary-text)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {t('accessAllEdit')}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-3)]">
                    {t('accessAllEditDesc')}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setAccessMode('readonly')}
                className={`flex items-start gap-2.5 rounded-xl p-3 text-left transition-colors ${
                  accessMode === 'readonly'
                    ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                    : 'bg-[var(--block-2)] wb-hover-fill'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                    accessMode === 'readonly'
                      ? 'bg-[var(--brand)] text-white'
                      : 'bg-[var(--fill)] text-[var(--text-2)]'
                  }`}
                >
                  <Lock className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-[13px] font-medium leading-tight ${
                      accessMode === 'readonly'
                        ? 'text-[var(--primary-text)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {t('accessReadonly')}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-3)]">
                    {t('accessReadonlyDesc')}
                  </div>
                </div>
              </button>
            </div>

            {accessMode === 'readonly' && (
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('editorsWhitelistLabel')}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handlePickEditors()}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)] whitespace-nowrap wb-hover-button"
                  >
                    <UserPlus className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('selectEditors')}</span>
                  </button>
                </div>

                {editorIds.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-3)]">
                    {t('noExtraEditors')}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {editorIds.map((uid) => {
                      const profile = hydratedEditors.get(uid)
                      const label = profile?.nickname || `#${uid}`
                      const initial = label.slice(0, 1).toUpperCase()
                      return (
                        <span
                          key={uid}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--block)] py-0.5 pl-1 pr-2 text-xs text-[var(--text)]"
                        >
                          {profile?.avatar ? (
                            <img
                              src={profile.avatar}
                              alt={label}
                              className="h-5 w-5 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
                              {initial}
                            </span>
                          )}
                          <span className="max-w-[110px] truncate">{label}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditorIds((prev) =>
                                prev.filter((x) => x !== uid),
                              )
                            }
                            className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[var(--text-3)] hover:bg-[var(--fill)] hover:text-[var(--text)]"
                            aria-label="Remove"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Starting Templates (Create mode only) */}
        {!isEdit && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('boardTemplateLabel')}
              </label>
              {onOpenTemplateCenter && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false)
                    onOpenTemplateCenter()
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:underline"
                >
                  <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('browseAllTemplates')}</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {builtInCards.map((card) => {
                const meta = tplByKey.get(card.key)
                const label =
                  locale === 'en' && meta?.nameEn
                    ? meta.nameEn
                    : meta?.name || card.key
                const desc =
                  locale === 'en' && meta?.descriptionEn
                    ? meta.descriptionEn
                    : meta?.description || ''
                const active = !customTemplateId && template === card.key
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => {
                      setCustomTemplateId('')
                      setTemplate(card.key)
                    }}
                    className={`flex items-start gap-2.5 rounded-xl p-2.5 text-left transition-colors ${
                      active
                        ? 'bg-[var(--primary-soft)] ring-1 ring-inset ring-[var(--brand)]'
                        : 'bg-[var(--block-2)] wb-hover-fill'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                        active
                          ? 'bg-[var(--brand)] text-white'
                          : 'bg-[var(--fill)] text-[var(--text-2)]'
                      }`}
                    >
                      {card.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div
                        className={`truncate text-[13px] font-medium leading-tight ${
                          active
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--text)]'
                        }`}
                      >
                        {label}
                      </div>
                      {desc && (
                        <div className="mt-0.5 line-clamp-1 text-[11px] leading-snug text-[var(--text-3)]">
                          {desc}
                        </div>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </form>
    </Drawer>
  )
}
