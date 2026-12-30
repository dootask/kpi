import { useEffect, useState } from 'react'
import { ArrowLeft, Plus, Trash2, X } from 'lucide-react'
import { UserPicker } from '@/components/UserPicker'
import { createProjectApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Project } from '@/lib/types'

export default function ProjectFormDrawer({
  open,
  onClose,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  onSaved: (project: Project) => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)

  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [sectionName, setSectionName] = useState('')
  const [timezone, setTimezone] = useState('Asia/Shanghai')
  const [weatherSource, setWeatherSource] = useState('当地气象自动站')
  const [managerId, setManagerId] = useState(0)
  const [managerName, setManagerName] = useState('')
  const [supervisorId, setSupervisorId] = useState(0)
  const [supervisorName, setSupervisorName] = useState('')
  const [areas, setAreas] = useState<Array<string>>(['A1 楼标准层', 'B1 地下室'])
  const [saving, setSaving] = useState(false)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    setName('')
    setCode('')
    setSectionName('')
    setTimezone('Asia/Shanghai')
    setWeatherSource(locale === 'zh' ? '当地气象自动站' : 'Local Met Station')
    setManagerId(0)
    setManagerName('')
    setSupervisorId(0)
    setSupervisorName('')
    setAreas(locale === 'zh' ? ['A1 楼标准层', 'B1 地下室'] : ['Tower A Floor 1', 'Basement B1'])
  }, [open, locale])

  async function handleSave() {
    if (!name.trim()) {
      void showToast(
        'warning',
        locale === 'zh' ? '请填写项目名称' : 'Project name is required',
      )
      return
    }
    setSaving(true)
    try {
      const res = await createProjectApi({
        name: name.trim(),
        code: code.trim(),
        sectionName: sectionName.trim(),
        timezone: timezone.trim() || 'Asia/Shanghai',
        weatherSource: weatherSource.trim(),
        managerId,
        managerName,
        supervisorId,
        supervisorName,
        areas: areas.map((a) => a.trim()).filter(Boolean),
      })
      void showToast(
        'success',
        locale === 'zh' ? '项目已创建' : 'Project created',
      )
      onSaved(res.project)
      onClose()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  if (!rendered) return null

  return (
    <div
      className="fixed inset-0 flex justify-end"
      style={{ zIndex: drawerZ }}
      data-drawer-z={drawerZ}
      data-drawer-open={open ? 'true' : 'false'}
      data-back-managed="true"
    >
      <div
        className="sl-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        data-back-managed="true"
        className="sl-drawer-panel relative z-10 flex h-full w-full max-w-[520px] flex-col bg-[var(--block)]"
        style={{ boxShadow: 'var(--drawer-shadow)' }}
      >
        <div className="sl-drawer-header">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-2)] sl-hover-fill hover:text-[var(--text)]"
          >
            <ArrowLeft className="size-4 md:hidden" />
            <X className="hidden size-4 md:block" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold text-[var(--text)]">
              {t('newProject')}
            </h2>
            <p className="truncate text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '配置项目标段、项目时区、天气来源与楼栋区域'
                : 'Configure section, timezone, weather source, and building areas'}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '项目名称 *' : 'Project Name *'}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={locale === 'zh' ? '例如：天河智谷三期' : 'Project title'}
                className="sl-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '项目编码' : 'Project Code'}
              </label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="PRJ-THZG-03"
                className="sl-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '标段名称' : 'Bid Section'}
              </label>
              <input
                type="text"
                value={sectionName}
                onChange={(e) => setSectionName(e.target.value)}
                placeholder={locale === 'zh' ? '一标段主体结构' : 'Section 1 Structure'}
                className="sl-input"
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '项目时区' : 'Timezone'}
              </label>
              <input
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="sl-input"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '天气数据源' : 'Weather Source'}
            </label>
            <input
              type="text"
              value={weatherSource}
              onChange={(e) => setWeatherSource(e.target.value)}
              className="sl-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '项目经理' : 'Project Manager'}
              </label>
              <UserPicker
                userid={managerId}
                name={managerName}
                placeholder={locale === 'zh' ? '选择项目经理' : 'Select manager'}
                onChange={(u) => {
                  setManagerId(u.userid)
                  setManagerName(u.name)
                }}
              />
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '总监理工程师' : 'Lead Supervisor'}
              </label>
              <UserPicker
                userid={supervisorId}
                name={supervisorName}
                placeholder={locale === 'zh' ? '选择监理负责人' : 'Select supervisor'}
                onChange={(u) => {
                  setSupervisorId(u.userid)
                  setSupervisorName(u.name)
                }}
              />
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '楼栋 / 区域清单' : 'Buildings / Areas'}
              </label>
              <button
                type="button"
                onClick={() => setAreas((prev) => [...prev, ''])}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)]"
              >
                <Plus className="size-3.5" />
                <span>{locale === 'zh' ? '添加区域' : 'Add Area'}</span>
              </button>
            </div>
            <div className="space-y-2">
              {areas.map((a, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={a}
                    onChange={(e) => {
                      const next = [...areas]
                      next[idx] = e.target.value
                      setAreas(next)
                    }}
                    placeholder={locale === 'zh' ? '如：A3 楼 12 层' : 'e.g. Tower A Floor 12'}
                    className="sl-input flex-1"
                  />
                  {areas.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAreas((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-3)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-4 pt-3 pb-[calc(20px+var(--safe-area-bottom,0px))] md:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] sl-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sl-hover-primary disabled:opacity-50"
          >
            {saving ? t('loading') : t('save')}
          </button>
        </div>
      </div>
    </div>
  )
}
