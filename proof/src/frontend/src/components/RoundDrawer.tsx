import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { pickUsersSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ReviewRound, RoundTemplate, Version } from '@/lib/types'

interface DraftReviewer {
  user_id: number
  nickname: string
  avatar: string
  is_required: boolean
}

export interface RoundDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  version: Version
  assetName: string
  templates: RoundTemplate[]
  onCreated: (round: ReviewRound) => void
}

export function RoundDrawer({
  open,
  onOpenChange,
  version,
  assetName,
  templates,
  onCreated,
}: RoundDrawerProps) {
  const { t } = useI18n()
  const [name, setName] = useState(`${t('stageInternal')} · v${version.version_num}`)
  const [stage, setStage] = useState<'internal' | 'external'>('internal')
  const [dueAt, setDueAt] = useState('')
  const [externalSummary, setExternalSummary] = useState('')
  const [reviewers, setReviewers] = useState<DraftReviewer[]>([])
  const [saving, setSaving] = useState(false)

  const handleApplyTemplate = (tplId: string) => {
    const tpl = templates.find((item) => item.id === tplId)
    if (!tpl || !tpl.stages.length) return
    const first = tpl.stages[0]
    setName(`${first.name} · v${version.version_num}`)
    setStage(first.stage)
    if (first.due_hours > 0) {
      const dt = new Date(Date.now() + first.due_hours * 3600 * 1000)
      setDueAt(dt.toISOString().slice(0, 16))
    }
  }

  const handlePickReviewers = async () => {
    const res = await pickUsersSafe({
      selected: reviewers.map((r) => r.user_id),
      max: 20,
      title: t('selectMembers'),
    })
    if (res.status === 'picked') {
      const existing = new Map(reviewers.map((r) => [r.user_id, r]))
      setReviewers(
        res.users.map((u) => ({
          user_id: u.userid,
          nickname: u.nickname,
          avatar: u.avatar || '',
          is_required: existing.get(u.userid)?.is_required ?? true,
        })),
      )
    }
  }

  const handleCreate = async () => {
    setSaving(true)
    try {
      const res = await api.createRound({
        version_id: version.id,
        name: name.trim() || `${stage === 'external' ? 'External' : 'Internal'} Review v${version.version_num}`,
        stage,
        due_at: dueAt ? new Date(dueAt).toISOString() : '',
        external_summary: externalSummary.trim(),
        reviewers: reviewers.map((r) => ({
          user_id: r.user_id,
          nickname: r.nickname,
          avatar: r.avatar,
          role: 'internal_reviewer',
          is_required: r.is_required,
        })),
      })
      onCreated(res.round)
      onOpenChange(false)
      await showToast('success', `${res.round.code} ${t('roundCreated')}`)
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Failed to create round')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('newRound')}
      description={`${assetName} · v${version.version_num}`}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] pf-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleCreate}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white pf-hover-primary disabled:opacity-50"
          >
            {t('create')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {templates.length > 0 && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('roundTemplateLabel')}
            </label>
            <AppSelect
              value=""
              onValueChange={handleApplyTemplate}
              placeholder={t('applyTemplatePlaceholder')}
              options={templates.map((tpl) => ({ value: tpl.id, label: tpl.name }))}
            />
          </div>
        )}

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('roundNameLabel')}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="pf-input"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('colStage')}
            </label>
            <AppSelect
              value={stage}
              onValueChange={(v) => setStage(v as 'internal' | 'external')}
              options={[
                { value: 'internal', label: t('stageInternal') },
                { value: 'external', label: t('stageExternal') },
              ]}
            />
          </div>
          <div className="min-w-0">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('dueDateLabel')}
            </label>
            <input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="pf-input"
            />
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('reviewersLabel')}
            </label>
            <button
              type="button"
              onClick={handlePickReviewers}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--primary-soft)] px-2.5 text-xs font-medium text-[var(--primary-text)] hover:bg-[var(--primary-soft-hover)] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('selectMembers')}
            </button>
          </div>
          {reviewers.length === 0 ? (
            <p className="rounded-lg bg-[var(--fill-subtle)] px-3 py-2.5 text-xs text-[var(--text-3)]">
              {t('noReviewersHint')}
            </p>
          ) : (
            <div className="space-y-1.5">
              {reviewers.map((rv) => (
                <div
                  key={rv.user_id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {rv.avatar ? (
                      <img
                        src={rv.avatar}
                        alt={rv.nickname}
                        className="size-5 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-[10px] font-semibold text-[var(--primary-text)]">
                        {rv.nickname.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <span className="truncate text-xs font-medium text-[var(--text)]">
                      {rv.nickname}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setReviewers((prev) =>
                          prev.map((item) =>
                            item.user_id === rv.user_id
                              ? { ...item, is_required: !item.is_required }
                              : item,
                          ),
                        )
                      }
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        rv.is_required
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-3)]'
                      }`}
                    >
                      {rv.is_required ? t('requiredRole') : t('optionalRole')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setReviewers((prev) =>
                          prev.filter((item) => item.user_id !== rv.user_id),
                        )
                      }
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-3)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('externalSummaryLabel')}
          </label>
          <textarea
            value={externalSummary}
            onChange={(e) => setExternalSummary(e.target.value)}
            placeholder={t('externalSummaryPlaceholder')}
            className="pf-textarea"
          />
        </div>
      </div>
    </Drawer>
  )
}
