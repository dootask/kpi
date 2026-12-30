import { useEffect, useState } from 'react'
import { Calendar } from 'lucide-react'
import { clientHubApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { MilestoneRecord, MilestoneStatus } from '@/lib/types'
import { AppSelect } from './AppSelect'
import { Drawer } from './Drawer'
import { OwnerPicker } from './OwnerPicker'

export function MilestoneFormDrawer({
  open,
  projectId,
  milestone,
  defaultOwnerId,
  defaultOwnerName,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  projectId: string
  milestone: MilestoneRecord | null
  defaultOwnerId: number
  defaultOwnerName: string
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t } = useI18n()
  const frozen = useFrozenSnapshot(milestone, open)
  const isEdit = Boolean(frozen)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [status, setStatus] = useState<MilestoneStatus>('in_progress')
  const [ownerId, setOwnerId] = useState(defaultOwnerId)
  const [ownerName, setOwnerName] = useState(defaultOwnerName)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (milestone) {
      setTitle(milestone.title)
      setDescription(milestone.description)
      setDueDate(milestone.dueDate ? milestone.dueDate.slice(0, 10) : '')
      setStatus(milestone.status)
      setOwnerId(milestone.ownerId || defaultOwnerId)
      setOwnerName(milestone.ownerName || defaultOwnerName)
    } else {
      setTitle('')
      setDescription('')
      setDueDate('')
      setStatus('in_progress')
      setOwnerId(defaultOwnerId)
      setOwnerName(defaultOwnerName)
    }
  }, [open, milestone, defaultOwnerId, defaultOwnerName])

  const statusOptions = [
    { value: 'not_started', label: t('ms.not_started') },
    { value: 'in_progress', label: t('ms.in_progress') },
    { value: 'pending_acceptance', label: t('ms.pending_acceptance') },
    { value: 'approved', label: t('ms.approved') },
    { value: 'changes_requested', label: t('ms.changes_requested') },
  ]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    setSubmitting(true)
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        dueDate: dueDate.trim(),
        status,
        ownerId,
        ownerName,
      }
      if (milestone) {
        await clientHubApi.updateMilestone(projectId, milestone.id, payload)
      } else {
        await clientHubApi.createMilestone(projectId, payload)
      }
      showToast(t('milestoneSaved'), 'success')
      onSaved()
      onOpenChange(false)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('editMilestone') : t('addMilestone')}
      sizeClassName="md:max-w-md"
      zIndexClassName="z-[60]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg px-3.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="ch-milestone-form"
            disabled={submitting}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form
        id="ch-milestone-form"
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('milestoneTitle')} <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('milestoneTitlePh')}
            className="ch-input"
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('milestoneDueDate')}
            </label>
            <div className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]">
              <Calendar className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full min-w-0 bg-transparent text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('milestoneStatus')}
            </label>
            <AppSelect
              value={status}
              onValueChange={(v) => setStatus(v as MilestoneStatus)}
              options={statusOptions}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('milestoneOwner')}
          </label>
          <OwnerPicker
            ownerId={ownerId}
            ownerName={ownerName}
            onChange={({ ownerId: id, ownerName: nm }) => {
              setOwnerId(id)
              setOwnerName(nm)
            }}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('milestoneDesc')}
          </label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('milestoneDescPh')}
            className="ch-textarea"
          />
        </div>
      </form>
    </Drawer>
  )
}
