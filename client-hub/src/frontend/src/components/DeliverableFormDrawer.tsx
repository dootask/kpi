import { useEffect, useState } from 'react'
import { FileUp, Link2, UploadCloud } from 'lucide-react'
import { clientHubApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DeliverableKind, MilestoneRecord } from '@/lib/types'
import { formatBytes } from '@/lib/utils'
import { AppSelect } from './AppSelect'
import { Drawer } from './Drawer'

export function DeliverableFormDrawer({
  open,
  projectId,
  milestones,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  projectId: string
  milestones: MilestoneRecord[]
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t } = useI18n()
  const [kind, setKind] = useState<DeliverableKind>('file')
  const [packageName, setPackageName] = useState('')
  const [title, setTitle] = useState('')
  const [version, setVersion] = useState('v1.0')
  const [milestoneId, setMilestoneId] = useState('')
  const [description, setDescription] = useState('')
  const [externalUrl, setExternalUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setKind('file')
    setPackageName('')
    setTitle('')
    setVersion('v1.0')
    setMilestoneId('')
    setDescription('')
    setExternalUrl('')
    setFile(null)
  }, [open])

  const milestoneOptions = [
    { value: '', label: t('noMilestoneLink') },
    ...milestones.map((m) => ({ value: m.id, label: m.title })),
  ]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (kind === 'file' && !file) {
      showToast(t('fieldChooseFile'), 'error')
      return
    }
    if (kind === 'link' && !externalUrl.trim()) {
      showToast(t('fieldExternalUrlPh'), 'error')
      return
    }

    setSubmitting(true)
    try {
      if (kind === 'file' && file) {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('title', title.trim() || file.name)
        fd.append('packageName', packageName.trim() || t('fieldPackageNamePh'))
        fd.append('version', version.trim() || 'v1.0')
        fd.append('description', description.trim())
        fd.append('milestoneId', milestoneId)
        await clientHubApi.uploadDeliverableFile(projectId, fd)
      } else {
        await clientHubApi.createDeliverableLink(projectId, {
          title: title.trim() || externalUrl.trim(),
          packageName: packageName.trim() || t('fieldPackageNamePh'),
          version: version.trim() || 'v1.0',
          description: description.trim(),
          milestoneId,
          externalUrl: externalUrl.trim(),
        })
      }
      showToast(t('deliverableCreated'), 'success')
      onSaved()
      onOpenChange(false)
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('addDeliverable')}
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
            form="ch-deliverable-form"
            disabled={submitting}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form
        id="ch-deliverable-form"
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        {/* Concentric segmented switch */}
        <div className="inline-flex w-full items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          <button
            type="button"
            onClick={() => setKind('file')}
            className={`flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
              kind === 'file'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              kind === 'file'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            <FileUp className="h-3.5 w-3.5 shrink-0" />
            <span>{t('deliverableKindFile')}</span>
          </button>
          <button
            type="button"
            onClick={() => setKind('link')}
            className={`flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
              kind === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={
              kind === 'link'
                ? { boxShadow: 'var(--segment-shadow)' }
                : undefined
            }
          >
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            <span>{t('deliverableKindLink')}</span>
          </button>
        </div>

        {kind === 'file' ? (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldChooseFile')} <span className="text-[var(--danger-text)]">*</span>
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl bg-[var(--fill)] px-4 py-6 text-center transition-colors hover:bg-[var(--fill-hover)]">
              <UploadCloud className="h-6 w-6 text-[var(--primary-text)]" />
              <span className="text-[13px] font-medium text-[var(--text)]">
                {file ? `${file.name} (${formatBytes(file.size)})` : t('fieldChooseFile')}
              </span>
              <span className="text-[11px] text-[var(--text-3)]">
                {t('chooseFileHint')}
              </span>
              <input
                type="file"
                className="hidden"
                onChange={(e) => {
                  const chosen = e.target.files?.[0] ?? null
                  setFile(chosen)
                  if (chosen && !title) {
                    setTitle(chosen.name.replace(/\.[^.]+$/, ''))
                  }
                }}
              />
            </label>
          </div>
        ) : (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldExternalUrl')} <span className="text-[var(--danger-text)]">*</span>
            </label>
            <input
              type="url"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder={t('fieldExternalUrlPh')}
              className="ch-input"
              required
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldDeliverableTitle')}
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('fieldDeliverableTitlePh')}
            className="ch-input"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldPackageName')}
            </label>
            <input
              type="text"
              value={packageName}
              onChange={(e) => setPackageName(e.target.value)}
              placeholder={t('fieldPackageNamePh')}
              className="ch-input"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldVersion')}
            </label>
            <input
              type="text"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder={t('fieldVersionPh')}
              className="ch-input"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldLinkedMilestone')}
          </label>
          <AppSelect
            value={milestoneId}
            onValueChange={setMilestoneId}
            options={milestoneOptions}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldDeliverableDesc')}
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('fieldDeliverableDescPh')}
            className="ch-textarea"
          />
        </div>
      </form>
    </Drawer>
  )
}
