import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Megaphone, MessageSquareShare, Send, Users, X } from 'lucide-react'
import { pollsApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { pickHostGroups, showToast, useHost } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { DialogLite, PollDetail } from '@/lib/types'
import {
  useAnimatedPresence,
  useFrozenSnapshot,
} from '@/lib/use-animated-presence'

interface GroupPushModalProps {
  poll: PollDetail | null
  mode?: 'invite' | 'result'
  initialNote?: string
  onClose: () => void
}

export function GroupPushModal({
  poll,
  mode = 'invite',
  initialNote = '',
  onClose,
}: GroupPushModalProps) {
  const { t } = useLocale()
  const { hosted } = useHost()
  const open = Boolean(poll)
  const { rendered, state } = useAnimatedPresence(open, 180)
  const activePoll = useFrozenSnapshot(poll, open)

  const [selectedDialogIds, setSelectedDialogIds] = useState<Array<number>>([])
  const [fallbackDialogs, setFallbackDialogs] = useState<Array<DialogLite>>([])
  const [loadingDialogs, setLoadingDialogs] = useState(false)
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    setSelectedDialogIds([])
    setNote(initialNote)
    setLoadingDialogs(true)
    pollsApi
      .listDialogs()
      .then((res) => setFallbackDialogs(res.items || []))
      .catch(() => setFallbackDialogs([]))
      .finally(() => setLoadingDialogs(false))
  }, [open, poll?.id, mode, initialNote])

  if (!rendered || !activePoll || typeof document === 'undefined') return null

  const isResult = mode === 'result'
  const confirmedOpt = activePoll.confirmedOptionId
    ? activePoll.options.find((o) => o.id === activePoll.confirmedOptionId)
    : null

  const handleOpenHostPicker = async () => {
    const picked = await pickHostGroups({
      selected: selectedDialogIds,
      max: 10,
      title: isResult ? t('pushResultTitle') : t('pushModalTitle'),
    })
    if (picked !== null) {
      setSelectedDialogIds(picked)
    }
  }

  const toggleFallbackGroup = (id: number) => {
    setSelectedDialogIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleSend = async () => {
    if (sending) return
    if (selectedDialogIds.length === 0) {
      await showToast('warning', t('pushNoGroupSelected'))
      return
    }
    setSending(true)
    try {
      const res = await pollsApi.pushToGroups(
        activePoll.id,
        selectedDialogIds,
        note.trim(),
        mode,
      )
      if (res.sent > 0 && res.failed === 0) {
        await showToast('success', t('toastPushSuccess', { n: res.sent }))
        onClose()
      } else if (res.sent > 0) {
        await showToast(
          'warning',
          t('toastPushPartial', { ok: res.sent, fail: res.failed }),
        )
        onClose()
      } else {
        await showToast('error', t('toastPushFailed'))
      }
    } catch (e) {
      await showToast('error', (e as Error).message || t('toastPushFailed'))
    } finally {
      setSending(false)
    }
  }

  const dialogNameMap = new Map(fallbackDialogs.map((d) => [d.id, d.name]))

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      onClick={onClose}
    >
      <div data-state={state} className="pl-backdrop fixed inset-0" />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        onClick={(e) => e.stopPropagation()}
        className="pl-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--separator)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] pl-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
          <h2 className="truncate text-[15px] font-semibold">
            {isResult ? t('pushResultTitle') : t('pushModalTitle')}
          </h2>
        </div>

        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain p-4">
          <div className="space-y-2">
            {hosted ? (
              <button
                type="button"
                onClick={handleOpenHostPicker}
                className="inline-flex h-10 md:h-9 w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary-soft)] px-4 text-xs font-semibold text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft-hover)]"
              >
                <Users className="h-4 w-4 shrink-0" />
                <span>
                  {selectedDialogIds.length > 0
                    ? t('pushRepickGroups')
                    : t('pushPickGroups')}
                </span>
              </button>
            ) : null}

            {selectedDialogIds.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedDialogIds.map((id) => (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-medium text-[var(--primary-text)]"
                  >
                    <span>{dialogNameMap.get(id) || `#${id}`}</span>
                    <button
                      type="button"
                      onClick={() => toggleFallbackGroup(id)}
                      className="rounded-full hover:opacity-75"
                      aria-label="Remove"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-3)]">
                {t('pushNoGroupSelected')}
              </p>
            )}
          </div>

          {fallbackDialogs.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[var(--text-2)]">
                {t('pushFallbackGroups')}
              </div>
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl bg-[var(--block-2)] p-1.5">
                {fallbackDialogs.map((d) => {
                  const checked = selectedDialogIds.includes(d.id)
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => toggleFallbackGroup(d.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        checked
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] font-medium'
                          : 'text-[var(--text)] pl-hover-fill'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border-[1.5px] ${
                            checked
                              ? 'border-[var(--brand)] bg-[var(--brand)] text-white'
                              : 'border-[var(--text-4)] bg-[var(--block)]'
                          }`}
                        >
                          {checked ? (
                            <Check className="h-3 w-3 stroke-[3]" />
                          ) : null}
                        </span>
                        <span className="truncate">{d.name}</span>
                      </div>
                      {d.people > 0 ? (
                        <span className="shrink-0 text-[11px] text-[var(--text-3)] tabular-nums">
                          {d.people}
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : !loadingDialogs && !hosted ? (
            <p className="rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-3)]">
              {t('pushNoGroupsFound')}
            </p>
          ) : null}

          <div>
            <label
              htmlFor="pl-push-note"
              className="mb-1.5 block text-xs font-medium text-[var(--text-2)]"
            >
              {t('pushNoteLabel')}
            </label>
            <input
              id="pl-push-note"
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('pushNotePlaceholder')}
              className="pl-input"
            />
          </div>

          {/* Card preview */}
          <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-3)]">
              {isResult ? (
                <Megaphone className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              ) : (
                <MessageSquareShare className="h-3.5 w-3.5" />
              )}
              <span>{t('pushPreviewLabel')}</span>
            </div>
            <div className="font-semibold text-[var(--text)]">
              {isResult ? t('pushResultPreviewTitle') : `【${t('appName')}】`}
              {activePoll.title}
            </div>
            {isResult && confirmedOpt ? (
              <div className="font-medium text-[var(--primary-text)]">
                {t('confirmedTag')}: {confirmedOpt.label}
              </div>
            ) : null}
            <div className="text-[var(--text-2)]">
              {t('votersCount', { n: activePoll.stats.totalVoters })} ·{' '}
              {activePoll.pollType === 'schedule'
                ? t('slotsCount', { n: activePoll.options.length })
                : t('optionsCount', { n: activePoll.options.length })}
            </div>
            {note.trim() ? (
              <div className="text-[var(--text-2)]">{note.trim()}</div>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] pl-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={sending || selectedDialogIds.length === 0}
            onClick={handleSend}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-semibold text-white whitespace-nowrap pl-hover-primary disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5 shrink-0" />
            <span>{sending ? t('pushSending') : t('pushSendNow')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
