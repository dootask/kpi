import { useEffect, useState } from 'react'
import { AlertOctagon, Lock, ShieldCheck } from 'lucide-react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/host'
import { t, type Lang } from '@/lib/i18n'
import type { ReleaseCoverageReport } from '@/lib/types'

interface ReleaseDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  coverage: ReleaseCoverageReport | null
  lang: Lang
  onFrozen: () => void
}

export function ReleaseDrawer({
  open,
  onOpenChange,
  projectId,
  coverage,
  lang,
  onFrozen,
}: ReleaseDrawerProps) {
  const [versionTag, setVersionTag] = useState('')
  const [notes, setNotes] = useState('')
  const [fallbackPolicy, setFallbackPolicy] = useState<'block' | 'source'>('block')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setVersionTag('')
    setNotes('')
    setFallbackPolicy((coverage?.fallbackPolicy as 'block' | 'source') || 'block')
  }, [open, coverage])

  const hardErrors = coverage?.blockers.filter((b) => b.hardErrors > 0) ?? []
  const missingCount = (coverage?.blockers.length ?? 0) - hardErrors.length

  const handleFreeze = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!versionTag.trim()) {
      showToast('error', lang === 'zh' ? '请填写版本号' : 'Version tag is required')
      return
    }
    const ok = await confirmAction({
      title: t(lang, 'confirmFreezeTitle'),
      content: `${versionTag.trim()} — ${t(lang, 'confirmFreezeMsg')}`,
      confirmText: t(lang, 'freezeRelease'),
    })
    if (!ok) return

    setSubmitting(true)
    try {
      await api.createRelease(projectId, {
        versionTag: versionTag.trim(),
        notes: notes.trim(),
        fallbackPolicy,
      })
      showToast('success', t(lang, 'releaseFrozen'))
      onFrozen()
      onOpenChange(false)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Freeze blocked')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t(lang, 'freezeRelease')}
      description={coverage?.projectName}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] l10n-hover-button"
          >
            {t(lang, 'cancel')}
          </button>
          <button
            type="submit"
            form="l10n-release-form"
            disabled={submitting || hardErrors.length > 0}
            className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white l10n-hover-primary disabled:opacity-50"
          >
            <Lock className="h-3.5 w-3.5" />
            {submitting ? '...' : t(lang, 'freezeRelease')}
          </button>
        </>
      }
    >
      <form id="l10n-release-form" onSubmit={handleFreeze} className="space-y-4">
        {hardErrors.length > 0 ? (
          <div className="rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertOctagon className="h-4 w-4 shrink-0" />
              {lang === 'zh'
                ? `存在 ${hardErrors.length} 条质检硬错，禁止冻结发布`
                : `${hardErrors.length} hard QA error(s) block release freeze`}
            </div>
            <ul className="mt-1.5 space-y-1 font-mono text-[11px]">
              {hardErrors.slice(0, 6).map((b, i) => (
                <li key={`${b.unitId}-${b.locale}-${i}`}>
                  [{b.locale}] {b.keyPath}: {b.reason}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-xl bg-[var(--primary-soft)] p-3 text-xs text-[var(--primary-text)]">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              {lang === 'zh'
                ? `质检硬错为 0 · 审核覆盖率 ${coverage?.overallCoverage ?? 0}%（缺译/待审 ${missingCount} 项）`
                : `0 hard QA errors · Coverage ${coverage?.overallCoverage ?? 0}% (${missingCount} unapproved)`}
            </span>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'versionTag')} *
          </label>
          <input
            type="text"
            value={versionTag}
            onChange={(e) => setVersionTag(e.target.value)}
            placeholder="v1.1.0"
            required
            className="l10n-input font-mono"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'fallbackPolicy')}
          </label>
          <AppSelect
            value={fallbackPolicy}
            onValueChange={(v) => setFallbackPolicy(v as 'block' | 'source')}
            options={[
              { value: 'block', label: t(lang, 'fallbackBlock') },
              { value: 'source', label: t(lang, 'fallbackSource') },
            ]}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
            {t(lang, 'releaseNotes')}
          </label>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={lang === 'zh' ? '本次冻结发布的变更说明...' : 'Summary of localization updates...'}
            className="l10n-textarea"
          />
        </div>
      </form>
    </Drawer>
  )
}
