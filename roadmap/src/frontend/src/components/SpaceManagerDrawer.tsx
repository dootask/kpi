import { useEffect, useState } from 'react'
import { Archive, Plus, RotateCcw } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { GroupPicker } from '@/components/GroupPicker'
import { roadmapApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { BoardDTO, DialogLiteDTO } from '@/lib/types'

const ACCENT_PALETTE = [
  '#2E9E7F',
  '#2F7AE5',
  '#8A63D2',
  '#E07A2F',
  '#3FA89A',
  '#D14D72',
]

interface SpaceManagerDrawerProps {
  open: boolean
  boards: Array<BoardDTO>
  initialBoardId: string | null
  initialMode?: 'edit' | 'create'
  dialogs: Array<DialogLiteDTO>
  onOpenChange: (open: boolean) => void
  onChanged: (selectBoardId?: string) => void
}

export function SpaceManagerDrawer({
  open,
  boards,
  initialBoardId,
  initialMode = 'edit',
  dialogs,
  onOpenChange,
  onChanged,
}: SpaceManagerDrawerProps) {
  const { t } = useLocale()

  const [mode, setMode] = useState<'edit' | 'create'>(initialMode)
  const [selectedId, setSelectedId] = useState<string>('')

  // Form fields
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [description, setDescription] = useState('')
  const [welcomeMessage, setWelcomeMessage] = useState('')
  const [accentColor, setAccentColor] = useState('#2E9E7F')
  const [isPublic, setIsPublic] = useState(true)
  const [allowPublicSubmit, setAllowPublicSubmit] = useState(true)
  const [allowPublicVote, setAllowPublicVote] = useState(true)
  const [allowPublicComment, setAllowPublicComment] = useState(true)
  const [notifyDialogId, setNotifyDialogId] = useState(0)
  const [notifyDialogName, setNotifyDialogName] = useState('')
  const [saving, setSaving] = useState(false)

  const populateFromBoard = (b: BoardDTO) => {
    setSelectedId(b.id)
    setName(b.name)
    setSlug(b.slug)
    setDescription(b.description)
    setWelcomeMessage(b.welcomeMessage || '')
    setAccentColor(b.accentColor || '#2E9E7F')
    setIsPublic(b.isPublic)
    setAllowPublicSubmit(b.allowPublicSubmit)
    setAllowPublicVote(b.allowPublicVote)
    setAllowPublicComment(b.allowPublicComment)
    setNotifyDialogId(b.notifyDialogId || 0)
    setNotifyDialogName(b.notifyDialogName || '')
  }

  const resetForCreate = () => {
    setMode('create')
    setSelectedId('')
    setName('')
    setSlug('')
    setDescription('')
    setWelcomeMessage('')
    setAccentColor('#2F7AE5')
    setIsPublic(true)
    setAllowPublicSubmit(true)
    setAllowPublicVote(true)
    setAllowPublicComment(true)
    setNotifyDialogId(0)
    setNotifyDialogName('')
  }

  useEffect(() => {
    if (!open) return
    if (initialMode === 'create') {
      resetForCreate()
      return
    }
    setMode('edit')
    const target =
      boards.find((b) => b.id === initialBoardId) ??
      boards.find((b) => !b.archived) ??
      boards[0]
    if (target) {
      populateFromBoard(target)
    } else {
      resetForCreate()
    }
  }, [open, initialBoardId, initialMode, boards])

  const editingBoard =
    mode === 'edit' ? boards.find((b) => b.id === selectedId) ?? null : null
  const activeCount = boards.filter((b) => !b.archived).length

  const handleSave = async () => {
    if (!name.trim()) {
      await showToast('warning', t('fieldPortalName'))
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        slug: slug.trim(),
        description: description.trim(),
        welcomeMessage: welcomeMessage.trim(),
        accentColor,
        isPublic,
        allowPublicSubmit,
        allowPublicVote,
        allowPublicComment,
        notifyDialogId,
        notifyDialogName,
      }
      if (mode === 'create') {
        const res = await roadmapApi.createBoard(payload)
        await showToast('success', t('spaceCreated'))
        onChanged(res.board.id)
        onOpenChange(false)
      } else if (editingBoard) {
        await roadmapApi.updateBoard(editingBoard.id, payload)
        await showToast('success', t('settingsSaved'))
        onChanged(editingBoard.id)
        onOpenChange(false)
      }
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setSaving(false)
    }
  }

  const handleToggleArchive = async () => {
    if (!editingBoard) return
    const nextArchived = !editingBoard.archived
    if (nextArchived) {
      const ok = await confirmAction({
        title: t('spaceArchiveConfirmTitle'),
        content: t('spaceArchiveConfirmDesc'),
        okType: 'warning',
      })
      if (!ok) return
    }
    setSaving(true)
    try {
      await roadmapApi.archiveBoard(editingBoard.id, nextArchived)
      await showToast('success', t('spaceArchivedSuccess'))
      onChanged(nextArchived ? 'all' : editingBoard.id)
      onOpenChange(false)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[560px]"
      title={t('portalSettingsTitle')}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div>
            {editingBoard && (editingBoard.archived || activeCount > 1) ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleToggleArchive()}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] whitespace-nowrap rm-hover-fill hover:text-[var(--text)] disabled:opacity-50"
              >
                {editingBoard.archived ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('spaceUnarchive')}</span>
                  </>
                ) : (
                  <>
                    <Archive className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('spaceArchive')}</span>
                  </>
                )}
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] whitespace-nowrap rm-hover-button"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white whitespace-nowrap rm-hover-primary disabled:opacity-50"
            >
              {saving ? t('saving') : t('save')}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* 空间列表选择器 + 新建入口 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {t('spaceFieldLabel')} ({boards.length})
            </span>
            <button
              type="button"
              onClick={resetForCreate}
              className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === 'create'
                  ? 'bg-[var(--brand)] text-white'
                  : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
              }`}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{t('spaceNew')}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {boards.map((b) => {
              const active = mode === 'edit' && selectedId === b.id
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setMode('edit')
                    populateFromBoard(b)
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                      : 'bg-[var(--fill)] text-[var(--text-2)] rm-hover-fill hover:text-[var(--text)]'
                  }`}
                >
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: b.accentColor || '#2E9E7F' }}
                  />
                  <span className="max-w-[140px] truncate">{b.name}</span>
                  {b.archived ? (
                    <span className="rounded bg-[var(--fill-button)] px-1 text-[10px] text-[var(--text-3)]">
                      {t('spaceArchivedBadge')}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>

        <div className="border-t border-[var(--separator)] pt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldPortalName')}{' '}
                <span className="text-[var(--danger-text)]">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('fieldPortalName')}
                className="rm-input"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldPortalSlug')}
              </label>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="e.g. open-api"
                className="rm-input font-mono"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('spaceAccentColor')}
            </label>
            <div className="flex flex-wrap items-center gap-2.5 py-0.5">
              {ACCENT_PALETTE.map((hex) => {
                const selected = accentColor.toUpperCase() === hex
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAccentColor(hex)}
                    aria-label={hex}
                    className={`h-6 w-6 rounded-full transition-transform ${
                      selected
                        ? 'ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)] scale-105'
                        : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                )
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldPortalDesc')}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="rm-textarea"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('spaceWelcomeLabel')}
            </label>
            <input
              type="text"
              value={welcomeMessage}
              onChange={(e) => setWelcomeMessage(e.target.value)}
              placeholder={t('spaceWelcomePlaceholder')}
              className="rm-input"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('spaceNotifyGroupLabel')}
            </label>
            <GroupPicker
              dialogId={notifyDialogId}
              dialogName={notifyDialogName}
              dialogs={dialogs}
              onChange={(g) => {
                if (g) {
                  setNotifyDialogId(g.id)
                  setNotifyDialogName(g.name)
                } else {
                  setNotifyDialogId(0)
                  setNotifyDialogName('')
                }
              }}
            />
            <p className="text-[11px] text-[var(--text-3)]">
              {t('spaceNotifyGroupHint')}
            </p>
          </div>
        </div>

        <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
          {[
            { label: t('fieldIsPublic'), val: isPublic, set: setIsPublic },
            {
              label: t('fieldAllowSubmit'),
              val: allowPublicSubmit,
              set: setAllowPublicSubmit,
            },
            {
              label: t('fieldAllowVote'),
              val: allowPublicVote,
              set: setAllowPublicVote,
            },
            {
              label: t('fieldAllowComment'),
              val: allowPublicComment,
              set: setAllowPublicComment,
            },
          ].map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between gap-3 py-1"
            >
              <span className="text-xs font-medium text-[var(--text)]">
                {row.label}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={row.val}
                onClick={() => row.set(!row.val)}
                className="rm-switch"
              />
            </div>
          ))}
        </div>
      </div>
    </Drawer>
  )
}
