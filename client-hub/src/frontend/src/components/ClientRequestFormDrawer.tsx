import { useEffect, useState } from 'react'
import { Calendar } from 'lucide-react'
import { clientHubApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ClientRequestKind, ClientRequestRecord } from '@/lib/types'
import { AppSelect } from './AppSelect'
import { Drawer } from './Drawer'

export function ClientRequestFormDrawer({
  open,
  projectId,
  request,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  projectId: string
  request: ClientRequestRecord | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  const { t } = useI18n()
  const displayReq = useFrozenSnapshot(request, open)
  const isEdit = Boolean(displayReq)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [kind, setKind] = useState<ClientRequestKind>('file_upload')
  const [required, setRequired] = useState(true)
  const [dueDate, setDueDate] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (request) {
      setTitle(request.title)
      setDescription(request.description)
      setKind(request.kind)
      setRequired(request.required)
      setDueDate(request.dueDate ? request.dueDate.slice(0, 10) : '')
    } else {
      setTitle('')
      setDescription('')
      setKind('file_upload')
      setRequired(true)
      setDueDate('')
    }
  }, [open, request])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    setSubmitting(true)
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        kind,
        required,
        dueDate: dueDate.trim(),
      }
      if (request) {
        await clientHubApi.updateClientRequest(projectId, request.id, payload)
      } else {
        await clientHubApi.createClientRequest(projectId, payload)
      }
      showToast(t('requestSaved'), 'success')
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
      title={isEdit ? t('editClientRequest') : t('addClientRequest')}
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
            form="ch-client-request-form"
            disabled={submitting}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] disabled:opacity-60"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form
        id="ch-client-request-form"
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('requestTitle')} <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            type="text"
            data-testid="request-title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('requestTitlePh')}
            className="ch-input"
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('requestKind')}
            </label>
            <AppSelect
              value={kind}
              onValueChange={(v) => setKind(v as ClientRequestKind)}
              options={[
                { value: 'file_upload', label: t('reqKind.file_upload') },
                { value: 'confirm_only', label: t('reqKind.confirm_only') },
              ]}
            />
          </div>

          <div className="min-w-0 space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('requestDueDate')}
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
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 pt-0.5 text-[13px] text-[var(--text)]">
          <span className="flex h-5 items-center">
            <input
              type="checkbox"
              checked={required}
              onChange={(e) => setRequired(e.target.checked)}
              className="h-4 w-4 rounded accent-[var(--brand)]"
            />
          </span>
          <span className="leading-5">{t('requestRequiredLabel')}</span>
        </label>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('requestDesc')}
          </label>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('requestDescPh')}
            className="ch-textarea"
          />
        </div>
      </form>
    </Drawer>
  )
}
