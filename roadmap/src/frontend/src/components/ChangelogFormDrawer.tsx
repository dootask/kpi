import { useEffect, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { roadmapApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type {
  BoardDTO,
  ChangelogCategory,
  ChangelogDTO,
  FeedbackItemDTO,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface ChangelogFormDrawerProps {
  open: boolean
  entry: ChangelogDTO | null
  boards: Array<BoardDTO>
  defaultBoardId: string
  shippedItems: Array<FeedbackItemDTO>
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}

function todayIso(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function ChangelogFormDrawer({
  open,
  entry,
  boards,
  defaultBoardId,
  shippedItems,
  onOpenChange,
  onSaved,
}: ChangelogFormDrawerProps) {
  const { t } = useLocale()
  const frozenEntry = useFrozenSnapshot(entry, open)
  const isEditing = Boolean(frozenEntry)
  const activeBoards = useMemo(
    () => boards.filter((b) => !b.archived),
    [boards],
  )

  const [boardId, setBoardId] = useState('')
  const [version, setVersion] = useState('')
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [content, setContent] = useState('')
  const [releaseDate, setReleaseDate] = useState(todayIso())
  const [category, setCategory] = useState<ChangelogCategory>('feature')
  const [published, setPublished] = useState(true)
  const [linkedItemIds, setLinkedItemIds] = useState<Array<string>>([])
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (entry) {
      setBoardId(entry.boardId)
      setVersion(entry.version)
      setTitle(entry.title)
      setSummary(entry.summary)
      setContent(entry.content)
      setReleaseDate(entry.releaseDate || todayIso())
      setCategory(entry.category)
      setPublished(entry.published)
      setLinkedItemIds(entry.linkedItemIds)
    } else {
      const fallbackBoard =
        activeBoards.find((b) => b.id === defaultBoardId)?.id ??
        activeBoards[0]?.id ??
        ''
      setBoardId(fallbackBoard)
      setVersion('')
      setTitle('')
      setSummary('')
      setContent('')
      setReleaseDate(todayIso())
      setCategory('feature')
      setPublished(true)
      setLinkedItemIds([])
    }
  }, [open, entry, defaultBoardId, activeBoards])

  const boardShippedItems = useMemo(
    () =>
      boardId
        ? shippedItems.filter((it) => it.boardId === boardId)
        : shippedItems,
    [shippedItems, boardId],
  )

  const toggleItem = (id: string) => {
    setLinkedItemIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!version.trim() || !title.trim()) {
      await showToast('warning', `${t('fieldVersion')} / ${t('fieldTitle')}`)
      return
    }
    setSubmitting(true)
    try {
      const payload = {
        boardId: boardId || undefined,
        version: version.trim(),
        title: title.trim(),
        summary: summary.trim(),
        content: content.trim(),
        releaseDate,
        category,
        published,
        linkedItemIds,
      }
      if (entry) {
        await roadmapApi.updateChangelog(entry.id, payload)
      } else {
        await roadmapApi.createChangelog(payload)
      }
      await showToast('success', t('changelogSaved'))
      onSaved()
      onOpenChange(false)
    } catch (err) {
      await showToast(
        'error',
        err instanceof Error ? err.message : t('loadFailed'),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? t('editChangelogTitle') : t('createChangelogTitle')}
      description={frozenEntry ? frozenEntry.version : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] whitespace-nowrap rm-hover-button"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white whitespace-nowrap rm-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {activeBoards.length > 1 ? (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('spaceFieldLabel')}
            </label>
            <AppSelect
              value={boardId}
              onValueChange={setBoardId}
              options={activeBoards.map((b) => ({
                value: b.id,
                label: b.name,
              }))}
            />
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldVersion')}{' '}
              <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input
              type="text"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder={t('fieldVersionPlaceholder')}
              className="rm-input"
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldReleaseDate')}
            </label>
            <input
              type="date"
              value={releaseDate}
              onChange={(e) => setReleaseDate(e.target.value)}
              className="rm-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldTitle')}{' '}
              <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('fieldSummaryPlaceholder')}
              className="rm-input"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldChangelogCategory')}
            </label>
            <AppSelect
              value={category}
              onValueChange={(v) => setCategory(v as ChangelogCategory)}
              options={[
                { value: 'feature', label: t('clCatFeature') },
                { value: 'improvement', label: t('clCatImprovement') },
                { value: 'fix', label: t('clCatFix') },
              ]}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldSummary')}
          </label>
          <input
            type="text"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t('fieldSummaryPlaceholder')}
            className="rm-input"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldContent')}
          </label>
          <textarea
            rows={5}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={t('fieldContentPlaceholder')}
            className="rm-textarea"
          />
        </div>

        {boardShippedItems.length > 0 ? (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldLinkedItems')}
            </label>
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl bg-[var(--block-2)] p-2">
              {boardShippedItems.map((it) => {
                const checked = linkedItemIds.includes(it.id)
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => toggleItem(it.id)}
                    className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs transition-colors rm-hover-fill"
                  >
                    <span className="flex h-5 shrink-0 items-center">
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                          checked
                            ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                            : 'border-[var(--text-4)] bg-transparent'
                        }`}
                      >
                        {checked ? <Check className="h-3 w-3" /> : null}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1 leading-5 text-[var(--text)]">
                      <span className="font-mono text-[var(--text-3)]">
                        [{it.code}]
                      </span>{' '}
                      {it.title}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-xs font-medium text-[var(--text)]">
            {t('fieldPublished')}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={published}
            onClick={() => setPublished((v) => !v)}
            className="rm-switch"
          />
        </div>
      </form>
    </Drawer>
  )
}
