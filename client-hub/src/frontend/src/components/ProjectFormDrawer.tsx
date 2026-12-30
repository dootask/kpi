import { useEffect, useMemo, useState } from 'react'
import { Building2, Calendar, Lock, Mail, Sparkles, User } from 'lucide-react'
import { clientHubApi } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  AuthUser,
  ProjectRecord,
  ProjectStatus,
  ProjectTemplateRecord,
} from '@/lib/types'
import { ACCENT_PRESETS } from '@/lib/utils'
import { AppSelect } from './AppSelect'
import { Drawer } from './Drawer'
import { OwnerPicker } from './OwnerPicker'

export function ProjectFormDrawer({
  open,
  project,
  templates = [],
  initialTemplateId = '',
  currentUser,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  project: ProjectRecord | null
  templates?: ProjectTemplateRecord[]
  initialTemplateId?: string
  currentUser: AuthUser | null
  onOpenChange: (open: boolean) => void
  onSaved: (saved: ProjectRecord) => void
}) {
  const { t } = useI18n()
  const displayProject = useFrozenSnapshot(project, open)
  const isEdit = Boolean(displayProject)

  const [templateId, setTemplateId] = useState('')
  const [name, setName] = useState('')
  const [clientName, setClientName] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [description, setDescription] = useState('')
  const [welcomeMessage, setWelcomeMessage] = useState('')
  const [accentColor, setAccentColor] = useState('#2A74E8')
  const [status, setStatus] = useState<ProjectStatus>('delivering')
  const [ownerId, setOwnerId] = useState<number>(0)
  const [ownerName, setOwnerName] = useState('')
  const [portalEnabled, setPortalEnabled] = useState(true)
  const [passcode, setPasscode] = useState('')
  const [clearPasscode, setClearPasscode] = useState(false)
  const [expiresAt, setExpiresAt] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const selectedTemplate = useMemo(
    () => templates.find((tpl) => tpl.id === templateId) ?? null,
    [templates, templateId],
  )

  useEffect(() => {
    if (!open) return
    if (project) {
      setTemplateId('')
      setName(project.name)
      setClientName(project.clientName)
      setContactName(project.contactName)
      setContactEmail(project.contactEmail)
      setDescription(project.description)
      setWelcomeMessage(project.welcomeMessage)
      setAccentColor(project.accentColor || '#2A74E8')
      setStatus(project.status)
      setOwnerId(project.ownerId)
      setOwnerName(project.ownerName)
      setPortalEnabled(project.portalEnabled)
      setPasscode('')
      setClearPasscode(false)
      setExpiresAt(project.expiresAt ? project.expiresAt.slice(0, 10) : '')
    } else {
      const initialTpl = initialTemplateId
        ? templates.find((tpl) => tpl.id === initialTemplateId) ?? null
        : null
      setTemplateId(initialTpl ? initialTpl.id : '')
      setName('')
      setClientName('')
      setContactName('')
      setContactEmail('')
      setDescription(initialTpl ? initialTpl.description : '')
      setWelcomeMessage(initialTpl ? initialTpl.welcomeMessage : '')
      setAccentColor(initialTpl?.accentColor || '#2A74E8')
      setStatus('delivering')
      setOwnerId(currentUser?.userid ?? 0)
      setOwnerName(currentUser?.nickname ?? '')
      setPortalEnabled(true)
      setPasscode('')
      setClearPasscode(false)
      setExpiresAt('')
    }
  }, [open, project, initialTemplateId, templates, currentUser])

  function handleSelectTemplate(nextId: string) {
    setTemplateId(nextId)
    const tpl = templates.find((x) => x.id === nextId)
    if (tpl) {
      setAccentColor(tpl.accentColor || '#2A74E8')
      setWelcomeMessage(tpl.welcomeMessage || '')
      if (!description.trim()) {
        setDescription(tpl.description || '')
      }
    }
  }

  const statusOptions = [
    { value: 'preparing', label: t('status.preparing') },
    { value: 'delivering', label: t('status.delivering') },
    { value: 'accepting', label: t('status.accepting') },
    { value: 'completed', label: t('status.completed') },
    { value: 'archived', label: t('status.archived') },
  ]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) {
      showToast(t('fieldProjectNamePh'), 'error')
      return
    }
    if (!clientName.trim()) {
      showToast(t('fieldClientNamePh'), 'error')
      return
    }
    setSubmitting(true)
    try {
      const payload = {
        name: name.trim(),
        clientName: clientName.trim(),
        contactName: contactName.trim(),
        contactEmail: contactEmail.trim(),
        description: description.trim(),
        welcomeMessage: welcomeMessage.trim(),
        accentColor,
        status,
        ownerId,
        ownerName,
        portalEnabled,
        passcode: passcode.trim(),
        clearPasscode,
        expiresAt: expiresAt.trim(),
        ...(!project && templateId ? { templateId } : {}),
      }
      const res = project
        ? await clientHubApi.updateProject(project.id, payload)
        : await clientHubApi.createProject(payload)
      showToast(project ? t('projectUpdated') : t('projectCreated'), 'success')
      onSaved(res.project)
      onOpenChange(false)
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Save failed',
        'error',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? t('editProjectTitle') : t('createProjectTitle')}
      description={t('projectFormDesc')}
      sizeClassName="md:max-w-lg"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg px-3.5 text-[13px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--fill)] hover:text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="ch-project-form"
            disabled={submitting}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--brand-hover)] active:bg-[var(--brand-pressed)] disabled:opacity-60"
          >
            {submitting ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form
        id="ch-project-form"
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        {!isEdit && templates.length > 0 && (
          <div className="space-y-1.5 rounded-xl bg-[var(--block-2)] p-3.5">
            <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-2)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--primary-text)]" />
              <span>{t('templateFromSelect')}</span>
            </label>
            <AppSelect
              value={templateId}
              onValueChange={handleSelectTemplate}
              options={[
                { value: '', label: t('templateNoneOption') },
                ...templates.map((tpl) => ({
                  value: tpl.id,
                  label: `${tpl.name} (${tpl.milestones.length}/${tpl.requests.length})`,
                })),
              ]}
            />
            {selectedTemplate && (
              <p className="text-[11px] text-[var(--primary-text)]">
                {t('templateAutoCreateHint', {
                  ms: selectedTemplate.milestones.length,
                  req: selectedTemplate.requests.length,
                })}
              </p>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldProjectName')} <span className="text-[var(--danger-text)]">*</span>
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('fieldProjectNamePh')}
            className="ch-input"
            required
          />
        </div>

        {/* Icon-prefixed input directly aligned above OwnerPicker (20px avatar vs 16px icon = 0px center alignment) */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldClientName')} <span className="text-[var(--danger-text)]">*</span>
          </label>
          <div className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]">
            <Building2
              data-testid="client-name-icon"
              className="h-4 w-4 shrink-0 text-[var(--text-3)]"
            />
            <input
              type="text"
              data-testid="client-name-input"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder={t('fieldClientNamePh')}
              className="w-full min-w-0 bg-transparent text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none placeholder:text-[var(--text-3)]"
              required
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldOwner')}
          </label>
          <OwnerPicker
            ownerId={ownerId}
            ownerName={ownerName}
            onChange={({ ownerId: nextId, ownerName: nextName }) => {
              setOwnerId(nextId)
              setOwnerName(nextName)
            }}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldContactName')}
            </label>
            <div className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]">
              <User className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder={t('fieldContactNamePh')}
                className="w-full min-w-0 bg-transparent text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none placeholder:text-[var(--text-3)]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldContactEmail')}
            </label>
            <div className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]">
              <Mail className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder={t('fieldContactEmailPh')}
                className="w-full min-w-0 bg-transparent text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none placeholder:text-[var(--text-3)]"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldStatus')}
            </label>
            <AppSelect
              value={status}
              onValueChange={(v) => setStatus(v as ProjectStatus)}
              options={statusOptions}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('fieldAccentColor')}
            </label>
            <div className="flex h-8 pointer-coarse:h-10 items-center gap-2.5">
              {ACCENT_PRESETS.map((color) => {
                const active =
                  accentColor.toLowerCase() === color.toLowerCase()
                return (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setAccentColor(color)}
                    aria-label={color}
                    className={`h-6 w-6 rounded-full transition-transform ${
                      active
                        ? 'scale-105 ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--block)]'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                )
              })}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldDescription')}
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('fieldDescriptionPh')}
            className="ch-textarea"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('fieldWelcomeMessage')}
          </label>
          <textarea
            rows={2}
            value={welcomeMessage}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            placeholder={t('fieldWelcomeMessagePh')}
            className="ch-textarea"
          />
        </div>

        {/* Security control section (flat divider, no nested card) */}
        <div className="border-t border-[var(--separator)] pt-4 space-y-3.5">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            {t('sectionAccessControl')}
          </div>

          <label className="flex cursor-pointer items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--text)]">
                {t('fieldPortalEnabled')}
              </div>
              <div className="text-xs text-[var(--text-3)]">
                {t('fieldPortalEnabledHint')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={portalEnabled}
              onClick={() => setPortalEnabled((v) => !v)}
              className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                portalEnabled ? 'bg-[var(--brand)]' : 'bg-[var(--fill-strong)]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                  portalEnabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                }`}
              />
            </button>
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldPasscode')}
              </label>
              <div className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]">
                <Lock className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <input
                  type="text"
                  value={passcode}
                  disabled={clearPasscode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder={t('fieldPasscodePh')}
                  className="w-full min-w-0 bg-transparent text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none placeholder:text-[var(--text-3)] disabled:opacity-50"
                />
              </div>
              {displayProject?.hasPasscode && (
                <div className="space-y-1.5 pt-0.5">
                  <p className="text-[11px] text-[var(--text-3)]">
                    {t('fieldPasscodeSetHint')}
                  </p>
                  <label className="flex cursor-pointer items-start gap-2 text-xs text-[var(--text-2)]">
                    <span className="flex h-4 items-center">
                      <input
                        type="checkbox"
                        checked={clearPasscode}
                        onChange={(e) => setClearPasscode(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-[var(--brand)]"
                      />
                    </span>
                    <span className="leading-4">{t('fieldClearPasscode')}</span>
                  </label>
                </div>
              )}
            </div>

            <div className="min-w-0 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-2)]">
                {t('fieldExpiresAt')}
              </label>
              <div className="flex h-8 pointer-coarse:h-10 w-full min-w-0 items-center gap-2 rounded-lg pointer-coarse:rounded-[10px] border-[1.5px] border-transparent bg-[var(--fill)] px-3 transition-colors hover:border-[var(--input-border-hover)] focus-within:border-[var(--input-border-focus)] focus-within:bg-[var(--block)]">
                <Calendar className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <input
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                  className="w-full min-w-0 bg-transparent text-[13px] pointer-coarse:text-[16px] text-[var(--text)] outline-none"
                />
              </div>
              <p className="text-[11px] text-[var(--text-3)]">
                {t('fieldExpiresAtHint')}
              </p>
            </div>
          </div>
        </div>
      </form>
    </Drawer>
  )
}
