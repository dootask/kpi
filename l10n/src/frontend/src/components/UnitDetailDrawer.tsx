import { useEffect, useState } from 'react'
import { CheckSquare, Clock, MessageSquare, RotateCcw, Send, Trash2 } from 'lucide-react'
import { Drawer } from './Drawer'
import { StatusBadge } from './StatusBadge'
import { api } from '@/lib/api'
import { openHostAddTask, showToast } from '@/lib/host'
import { t, type Lang } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { formatDateTime } from '@/lib/utils'
import type { TranslationHistory, Unit, UnitComment } from '@/lib/types'

interface UnitDetailDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  unit: Unit | null
  locale: string
  canEditMeta: boolean
  lang: Lang
  onUpdated: () => void
}

export function UnitDetailDrawer({
  open,
  onOpenChange,
  unit,
  locale,
  canEditMeta,
  lang,
  onUpdated,
}: UnitDetailDrawerProps) {
  const displayUnit = useFrozenSnapshot(unit, open)
  const [contextText, setContextText] = useState('')
  const [maxLength, setMaxLength] = useState(0)
  const [screenshotUrl, setScreenshotUrl] = useState('')
  const [history, setHistory] = useState<TranslationHistory[]>([])
  const [comments, setComments] = useState<UnitComment[]>([])
  const [commentBody, setCommentBody] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !unit) return
    setContextText(unit.context || '')
    setMaxLength(unit.maxLength || 0)
    setScreenshotUrl(unit.screenshotUrl || '')
    setCommentBody('')
    Promise.all([
      api.listHistory(unit.id, locale).then((r) => setHistory(r.history)),
      api.listComments(unit.id).then((r) => setComments(r.comments)),
    ]).catch(() => {})
  }, [open, unit, locale])

  const handleSaveMeta = async () => {
    if (!displayUnit) return
    setSaving(true)
    try {
      await api.updateUnitMeta(displayUnit.id, {
        context: contextText,
        maxLength: Number(maxLength) || 0,
        screenshotUrl: screenshotUrl.trim(),
      })
      showToast('success', t(lang, 'saveSuccess'))
      onUpdated()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleDeprecated = async () => {
    if (!displayUnit) return
    const nextStatus = displayUnit.status === 'deprecated' ? 'active' : 'deprecated'
    try {
      await api.updateUnitMeta(displayUnit.id, { status: nextStatus })
      showToast('success', t(lang, 'saveSuccess'))
      onUpdated()
      onOpenChange(false)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Update failed')
    }
  }

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!displayUnit || !commentBody.trim()) return
    try {
      const res = await api.addComment(displayUnit.id, {
        locale,
        body: commentBody.trim(),
      })
      setComments((prev) => [...prev, res.comment])
      setCommentBody('')
      onUpdated()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Comment failed')
    }
  }

  const handleCreateTask = async () => {
    if (!displayUnit) return
    const deepUrl = `${window.location.origin}/apps/l10n/?unit=${encodeURIComponent(displayUnit.id)}&locale=${encodeURIComponent(locale)}`
    const opened = await openHostAddTask({
      title: `[L10N] ${displayUnit.keyPath} (${locale})`,
      lines: [
        `Key Path: ${displayUnit.keyPath}`,
        `Component: ${displayUnit.componentName || displayUnit.componentId}`,
        `Target Locale: ${locale}`,
        `Source: ${displayUnit.sourceText}`,
        displayUnit.context ? `Context: ${displayUnit.context}` : '',
        `Link: ${deepUrl}`,
      ],
    })
    if (opened) {
      showToast('success', t(lang, 'taskOpened'))
    } else {
      showToast('info', lang === 'zh' ? '请在工作台宿主环境中发起任务' : 'Open inside the workspace host to create tasks')
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t(lang, 'unitDetails')}
      description={displayUnit?.keyPath}
      sizeClassName="md:max-w-xl"
      footer={
        displayUnit ? (
          <>
            <button
              type="button"
              onClick={handleCreateTask}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] l10n-hover-button"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              {t(lang, 'createTask')}
            </button>
            {canEditMeta && (
              <button
                type="button"
                onClick={handleToggleDeprecated}
                className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text-2)] l10n-hover-button"
              >
                {displayUnit.status === 'deprecated' ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t(lang, 'restoreUnit')}
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    {t(lang, 'deprecateUnit')}
                  </>
                )}
              </button>
            )}
            {canEditMeta && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveMeta}
                className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white l10n-hover-primary disabled:opacity-50"
              >
                {saving ? '...' : t(lang, 'save')}
              </button>
            )}
          </>
        ) : undefined
      }
    >
      {displayUnit && (
        <div className="space-y-5">
          {/* Context & constraints */}
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {t(lang, 'contextNote')}
              </label>
              <textarea
                rows={2}
                value={contextText}
                onChange={(e) => setContextText(e.target.value)}
                disabled={!canEditMeta}
                className="l10n-textarea disabled:opacity-70"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t(lang, 'maxLength')}
                </label>
                <input
                  type="number"
                  min={0}
                  value={maxLength}
                  onChange={(e) => setMaxLength(Number(e.target.value))}
                  disabled={!canEditMeta}
                  className="l10n-input disabled:opacity-70"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t(lang, 'screenshotUrl')}
                </label>
                <input
                  type="url"
                  value={screenshotUrl}
                  onChange={(e) => setScreenshotUrl(e.target.value)}
                  disabled={!canEditMeta}
                  placeholder="https://..."
                  className="l10n-input disabled:opacity-70"
                />
              </div>
            </div>
            {screenshotUrl && screenshotUrl.startsWith('http') && (
              <div className="overflow-hidden rounded-xl bg-[var(--block-2)] p-2">
                <img
                  src={screenshotUrl}
                  alt="Context screenshot"
                  className="max-h-48 w-full rounded-lg object-contain"
                />
              </div>
            )}
          </div>

          {/* Comments */}
          <div className="border-t border-[var(--separator)] pt-4">
            <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <MessageSquare className="h-3.5 w-3.5 text-[var(--text-3)]" />
              {t(lang, 'comments')} ({comments.length})
            </h4>
            <div className="space-y-2">
              {comments.map((c) => (
                <div key={c.id} className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-3)]">
                    <span className="font-medium text-[var(--text-2)]">{c.authorName}</span>
                    <span>{formatDateTime(c.createdAt)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[var(--text)]">{c.body}</p>
                </div>
              ))}
              {comments.length === 0 && (
                <p className="text-xs text-[var(--text-3)]">{t(lang, 'noData')}</p>
              )}
            </div>
            <form onSubmit={handleAddComment} className="mt-2.5 flex items-center gap-2">
              <input
                type="text"
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder={t(lang, 'commentPlaceholder')}
                className="l10n-input flex-1"
              />
              <button
                type="submit"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white l10n-hover-primary"
              >
                <Send className="h-3.5 w-3.5" />
                {t(lang, 'addComment')}
              </button>
            </form>
          </div>

          {/* History */}
          <div className="border-t border-[var(--separator)] pt-4">
            <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <Clock className="h-3.5 w-3.5 text-[var(--text-3)]" />
              {t(lang, 'history')} ({history.length})
            </h4>
            <div className="space-y-2">
              {history.map((h) => (
                <div key={h.id} className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-[var(--text)]">{h.actorName}</span>
                      <StatusBadge status={h.prevStatus} lang={lang} />
                      <span className="text-[var(--text-3)]">→</span>
                      <StatusBadge status={h.nextStatus} lang={lang} />
                    </div>
                    <span className="text-[11px] tabular-nums text-[var(--text-3)]">
                      {formatDateTime(h.createdAt)}
                    </span>
                  </div>
                  {h.prevText !== h.nextText && (
                    <div className="mt-1.5 space-y-0.5 font-mono text-[11px]">
                      {h.prevText && (
                        <div className="text-[var(--danger-text)] line-through">{h.prevText}</div>
                      )}
                      <div className="text-[var(--primary-text)]">{h.nextText}</div>
                    </div>
                  )}
                  {h.note && <div className="mt-1 text-[11px] text-[var(--text-2)]">{h.note}</div>}
                </div>
              ))}
              {history.length === 0 && (
                <p className="text-xs text-[var(--text-3)]">{t(lang, 'noData')}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </Drawer>
  )
}
