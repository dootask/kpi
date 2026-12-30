import { useEffect, useState } from 'react'
import { Drawer } from './Drawer'
import { AppSelect } from './AppSelect'
import { t, type Lang } from '@/lib/i18n'
import type { Project } from '@/lib/types'
import { createProject, updateProject } from '@/lib/api'
import { isInHost, pickGroupFromHost, setBeforeCloseDirty, showToast } from '@/lib/host'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface ProjectDrawerProps {
  open: boolean
  editingProject: Project | null
  lang: Lang
  onClose: () => void
  onSaved: (createdKey?: string) => void
}

export function ProjectDrawer({
  open,
  editingProject,
  lang,
  onClose,
  onSaved,
}: ProjectDrawerProps) {
  const displayProj = useFrozenSnapshot(editingProject, open)
  const isEdit = Boolean(displayProj)

  const [slug, setSlug] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [platform, setPlatform] = useState('web')
  const [envsText, setEnvsText] = useState('production, staging')
  const [originsText, setOriginsText] = useState('')
  const [dailyQuota, setDailyQuota] = useState('50000')
  const [sampleRate, setSampleRate] = useState('10')
  const [sampleRetDays, setSampleRetDays] = useState('14')
  const [hourlyRetDays, setHourlyRetDays] = useState('90')
  const [notifyDialogId, setNotifyDialogId] = useState(0)
  const [notifyDialogName, setNotifyDialogName] = useState('')
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    if (editingProject) {
      setSlug(editingProject.slug)
      setName(editingProject.name)
      setDescription(editingProject.description)
      setPlatform(editingProject.platform || 'web')
      setEnvsText((editingProject.environments ?? []).join(', '))
      setOriginsText((editingProject.allowedOrigins ?? []).join('\n'))
      setDailyQuota(String(editingProject.dailyQuota || 50000))
      setSampleRate(String(editingProject.sampleRatePerHour || 10))
      setSampleRetDays(String(editingProject.sampleRetentionDays || 14))
      setHourlyRetDays(String(editingProject.hourlyRetentionDays || 90))
      setNotifyDialogId(editingProject.notifyDialogId || 0)
      setNotifyDialogName(editingProject.notifyDialogName || '')
    } else {
      setSlug('')
      setName('')
      setDescription('')
      setPlatform('web')
      setEnvsText('production, staging')
      setOriginsText('')
      setDailyQuota('50000')
      setSampleRate('10')
      setSampleRetDays('14')
      setHourlyRetDays('90')
      setNotifyDialogId(0)
      setNotifyDialogName('')
    }
    setDirty(false)
  }, [open, editingProject])

  useEffect(() => {
    if (!open || !dirty) return
    return setBeforeCloseDirty(
      true,
      lang === 'zh' ? '项目配置尚未保存，确认离开？' : 'Unsaved project settings. Leave anyway?',
    )
  }, [open, dirty, lang])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || (!isEdit && !slug.trim())) {
      showToast('error', lang === 'zh' ? '请填写项目名称与标识' : 'Project name and slug are required')
      return
    }
    const environments = envsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const allowedOrigins = originsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    const payload = {
      slug: slug.trim(),
      name: name.trim(),
      description: description.trim(),
      platform,
      environments: environments.length > 0 ? environments : ['production'],
      allowedOrigins,
      dailyQuota: Math.max(100, Number(dailyQuota) || 50000),
      sampleRatePerHour: Math.max(1, Number(sampleRate) || 10),
      sampleRetentionDays: Math.max(1, Number(sampleRetDays) || 14),
      hourlyRetentionDays: Math.max(7, Number(hourlyRetDays) || 90),
      notifyDialogId,
      notifyDialogName,
    }
    setBusy(true)
    try {
      if (isEdit && displayProj) {
        await updateProject(displayProj.id, payload)
        setDirty(false)
        showToast('success', lang === 'zh' ? '项目配置已保存' : 'Project updated')
        onSaved()
        onClose()
      } else {
        const res = await createProject(payload)
        setDirty(false)
        showToast('success', lang === 'zh' ? '项目已创建' : 'Project created')
        onSaved(res.ingestKey)
        onClose()
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Save failed')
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
      title={isEdit ? t(lang, 'editProject') : t(lang, 'newProject')}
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
            type="submit"
            form="err-project-form"
            disabled={busy}
            className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white err-hover-primary disabled:opacity-50"
          >
            {t(lang, 'save')}
          </button>
        </>
      }
    >
      <form id="err-project-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '项目名称 *' : 'Project Name *'}
            </label>
            <input
              type="text"
              className="err-input"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setDirty(true)
              }}
              placeholder={lang === 'zh' ? '如：订单核心服务' : 'e.g. Order Core Service'}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '项目标识 (slug) *' : 'Project Slug *'}
            </label>
            <input
              type="text"
              className="err-input font-mono"
              value={slug}
              disabled={isEdit}
              onChange={(e) => {
                setSlug(e.target.value)
                setDirty(true)
              }}
              placeholder="order-core"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '项目说明' : 'Description'}
          </label>
          <input
            type="text"
            className="err-input"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value)
              setDirty(true)
            }}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '运行平台' : 'Platform'}
            </label>
            <AppSelect
              value={platform}
              onValueChange={(v) => {
                setPlatform(v)
                setDirty(true)
              }}
              options={[
                { value: 'web', label: 'Web / Browser' },
                { value: 'go', label: 'Go Backend' },
                { value: 'node', label: 'Node.js / TS' },
                { value: 'python', label: 'Python' },
                { value: 'mobile', label: 'Mobile App' },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '环境列表（逗号分隔）' : 'Environments (comma-separated)'}
            </label>
            <input
              type="text"
              className="err-input"
              value={envsText}
              onChange={(e) => {
                setEnvsText(e.target.value)
                setDirty(true)
              }}
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '来源 Origin 白名单（每行一个，留空允许全部）' : 'Allowed Origins (one per line, empty = allow all)'}
          </label>
          <textarea
            rows={3}
            className="err-textarea font-mono text-xs"
            value={originsText}
            onChange={(e) => {
              setOriginsText(e.target.value)
              setDirty(true)
            }}
            placeholder="https://order.example.internal"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '日事件配额' : 'Daily Event Quota'}
            </label>
            <input
              type="number"
              className="err-input tabular-nums"
              value={dailyQuota}
              onChange={(e) => {
                setDailyQuota(e.target.value)
                setDirty(true)
              }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '每问题每小时采样上限' : 'Samples / Issue / Hour'}
            </label>
            <input
              type="number"
              className="err-input tabular-nums"
              value={sampleRate}
              onChange={(e) => {
                setSampleRate(e.target.value)
                setDirty(true)
              }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '样本留存天数' : 'Sample Retention (days)'}
            </label>
            <input
              type="number"
              className="err-input tabular-nums"
              value={sampleRetDays}
              onChange={(e) => {
                setSampleRetDays(e.target.value)
                setDirty(true)
              }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {lang === 'zh' ? '小时汇总留存天数' : 'Hourly Retention (days)'}
            </label>
            <input
              type="number"
              className="err-input tabular-nums"
              value={hourlyRetDays}
              onChange={(e) => {
                setHourlyRetDays(e.target.value)
                setDirty(true)
              }}
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '默认通知群（仅推送脱敏类别与计数）' : 'Default Alert Group (sanitized summary only)'}
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                if (!isInHost()) {
                  showToast('info', lang === 'zh' ? '请在宿主工作台内选群' : 'Open inside host to pick a group')
                  return
                }
                const g = await pickGroupFromHost()
                if (g) {
                  setNotifyDialogId(g.dialogId)
                  setNotifyDialogName(g.name)
                  setDirty(true)
                }
              }}
              className="inline-flex h-8 pointer-coarse:h-10 flex-1 items-center justify-between rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text)] hover:bg-[var(--fill-hover)]"
            >
              <span>
                {notifyDialogId > 0
                  ? notifyDialogName || `Group #${notifyDialogId}`
                  : lang === 'zh'
                    ? '选择群聊...'
                    : 'Select group...'}
              </span>
            </button>
            {notifyDialogId > 0 && (
              <button
                type="button"
                onClick={() => {
                  setNotifyDialogId(0)
                  setNotifyDialogName('')
                  setDirty(true)
                }}
                className="inline-flex h-8 pointer-coarse:h-10 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs text-[var(--text-2)]"
              >
                {t(lang, 'reset')}
              </button>
            )}
          </div>
        </div>
      </form>
    </Drawer>
  )
}
