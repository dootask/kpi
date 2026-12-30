import { useEffect, useState } from 'react'
import { GitMerge } from 'lucide-react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { StatusBadge } from './StatusBadge'
import { t, type Lang } from '@/lib/i18n'
import type { Issue } from '@/lib/types'
import { mergeIssues } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/host'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import { formatCount } from '@/lib/utils'

interface MergeIssuesDrawerProps {
  open: boolean
  selectedIssues: Issue[]
  lang: Lang
  onClose: () => void
  onMerged: () => void
}

export function MergeIssuesDrawer({
  open,
  selectedIssues,
  lang,
  onClose,
  onMerged,
}: MergeIssuesDrawerProps) {
  const displayIssues = useFrozenSnapshot(selectedIssues, open) ?? []
  const [targetId, setTargetId] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open && selectedIssues.length > 0) {
      setTargetId(selectedIssues[0].id)
    }
  }, [open, selectedIssues])

  const sources = displayIssues.filter((i) => i.id !== targetId)

  const handleConfirm = async () => {
    if (!targetId || sources.length === 0) return
    const target = displayIssues.find((i) => i.id === targetId)
    const ok = await confirmAction({
      title: t(lang, 'mergeDrawerTitle'),
      content:
        lang === 'zh'
          ? `确认将 ${sources.length} 个问题合并入 ${target?.shortCode ?? targetId}？原指纹映射将保留，后续同类事件自动归入主问题。`
          : `Merge ${sources.length} issue(s) into ${target?.shortCode ?? targetId}? Original fingerprints remain mapped.`,
      confirmText: t(lang, 'mergeConfirmBtn'),
      cancelText: t(lang, 'cancel'),
    })
    if (!ok) return
    setBusy(true)
    try {
      await mergeIssues(
        targetId,
        sources.map((s) => s.id),
      )
      showToast('success', lang === 'zh' ? '问题合并成功' : 'Issues merged')
      onMerged()
      onClose()
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Merge failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose()
      }}
      title={t(lang, 'mergeDrawerTitle')}
      sizeClassName="md:max-w-lg"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text-2)] err-hover-button"
          >
            {t(lang, 'cancel')}
          </button>
          <button
            type="button"
            disabled={busy || !targetId || sources.length === 0}
            onClick={() => void handleConfirm()}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white err-hover-primary disabled:opacity-50"
          >
            <GitMerge className="h-3.5 w-3.5" />
            <span>{t(lang, 'mergeConfirmBtn')}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'mergeTargetLabel')}
          </label>
          <AppSelect
            value={targetId}
            onValueChange={setTargetId}
            options={displayIssues.map((i) => ({
              value: i.id,
              label: `${i.shortCode} · ${i.errorType} (${formatCount(i.eventCount)})`,
            }))}
          />
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'mergeSourceLabel')} ({sources.length})
          </div>
          <div className="space-y-2">
            {sources.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-[var(--text)]">{s.shortCode}</span>
                    <StatusBadge status={s.status} lang={lang} />
                  </div>
                  <p className="mt-0.5 truncate text-[var(--text-2)]">{s.title}</p>
                </div>
                <span className="shrink-0 font-semibold text-[var(--text)] tabular-nums">
                  {formatCount(s.eventCount)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Drawer>
  )
}
