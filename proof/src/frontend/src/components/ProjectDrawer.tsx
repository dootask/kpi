import { useEffect, useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Department, Project } from '@/lib/types'

export interface ProjectDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  project: Project | null
  departments: Department[]
  onSaved: (project: Project) => void
}

export function ProjectDrawer({
  open,
  onOpenChange,
  project,
  departments,
  onSaved,
}: ProjectDrawerProps) {
  const { t } = useI18n()
  const displayProject = useFrozenSnapshot(project, open)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [deptId, setDeptId] = useState('')
  const [watermarkEnabled, setWatermarkEnabled] = useState(true)
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL · REVIEW ONLY')
  const [downloadPolicy, setDownloadPolicy] = useState<'internal_only' | 'all_reviewers' | 'disabled'>('internal_only')
  const [storageQuotaMB, setStorageQuotaMB] = useState(2048)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (project) {
      setName(project.name)
      setDescription(project.description)
      setDeptId(project.department_ids[0] ? String(project.department_ids[0]) : '')
      setWatermarkEnabled(project.watermark_enabled)
      setWatermarkText(project.watermark_text || '')
      setDownloadPolicy(project.download_policy)
      setStorageQuotaMB(project.storage_quota_mb || 2048)
    } else {
      setName('')
      setDescription('')
      setDeptId('')
      setWatermarkEnabled(true)
      setWatermarkText('CONFIDENTIAL · REVIEW ONLY')
      setDownloadPolicy('internal_only')
      setStorageQuotaMB(2048)
    }
  }, [open, project])

  const handleSave = async () => {
    if (!name.trim()) {
      await showToast('warning', t('projectNameRequired'))
      return
    }
    setSaving(true)
    try {
      const deptIds = deptId ? [Number(deptId)] : []
      if (project) {
        const res = await api.updateProject(project.id, {
          name: name.trim(),
          description: description.trim(),
          department_ids: deptIds,
          watermark_enabled: watermarkEnabled,
          watermark_text: watermarkText.trim(),
          download_policy: downloadPolicy,
          storage_quota_mb: storageQuotaMB,
        })
        onSaved(res.project)
      } else {
        const res = await api.createProject({
          name: name.trim(),
          description: description.trim(),
          department_ids: deptIds,
          watermark_enabled: watermarkEnabled,
          watermark_text: watermarkText.trim(),
          download_policy: downloadPolicy,
          storage_quota_mb: storageQuotaMB,
        })
        onSaved(res.project)
      }
      onOpenChange(false)
      await showToast('success', t('save'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={displayProject ? `${t('projectSettings')} · ${displayProject.code}` : t('newProject')}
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
            onClick={handleSave}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white pf-hover-primary disabled:opacity-50"
          >
            {displayProject ? t('save') : t('create')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('projectNameLabel')}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('projectNamePlaceholder')}
            className="pf-input"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('descriptionLabel')}
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="pf-textarea"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('departmentScopeLabel')}
            </label>
            <AppSelect
              value={deptId}
              onValueChange={setDeptId}
              options={[
                { value: '', label: t('allWorkspaceMembers') },
                ...departments.map((d) => ({
                  value: String(d.id),
                  label: `${'  '.repeat(d.level)}${d.name}`,
                })),
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('storageQuota')} (MB)
            </label>
            <input
              type="number"
              min={100}
              value={storageQuotaMB}
              onChange={(e) => setStorageQuotaMB(Number(e.target.value) || 2048)}
              className="pf-input tabular-nums"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {t('downloadPolicy')}
          </label>
          <AppSelect
            value={downloadPolicy}
            onValueChange={(v) =>
              setDownloadPolicy(v as 'internal_only' | 'all_reviewers' | 'disabled')
            }
            options={[
              { value: 'internal_only', label: t('dlInternalOnly') },
              { value: 'all_reviewers', label: t('dlAllReviewers') },
              { value: 'disabled', label: t('dlDisabled') },
            ]}
          />
        </div>

        <div className="space-y-2 pt-1">
          <label className="flex items-start gap-2 cursor-pointer">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={watermarkEnabled}
                onChange={(e) => setWatermarkEnabled(e.target.checked)}
                className="accent-[var(--brand)]"
              />
            </span>
            <span className="text-sm leading-5 text-[var(--text)]">
              {t('watermarkLabel')}
            </span>
          </label>
          <p className="text-xs text-[var(--text-3)]">{t('watermarkHint')}</p>
          {watermarkEnabled && (
            <input
              type="text"
              value={watermarkText}
              onChange={(e) => setWatermarkText(e.target.value)}
              placeholder="CONFIDENTIAL · REVIEW ONLY"
              className="pf-input"
            />
          )}
        </div>
      </div>
    </Drawer>
  )
}
