import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { createProjectApi, createWorkhourApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { Project } from '@/lib/types'

export default function WorkhoursModal({
  open,
  mode,
  onClose,
  projects,
  defaultProjectId,
  onSaved,
}: {
  open: boolean
  mode: 'workhours' | 'project'
  onClose: () => void
  projects: Array<Project>
  defaultProjectId?: string
  onSaved: () => void
}) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)
  useBackLayer(open, onClose)

  const [projectId, setProjectId] = useState('')
  const [periodMonth, setPeriodMonth] = useState('2026-05')
  const [crewName, setCrewName] = useState('')
  const [hoursWorked, setHoursWorked] = useState('24000')
  const [headcount, setHeadcount] = useState('40')
  const [note, setNote] = useState('')

  const [projName, setProjName] = useState('')
  const [projCode, setProjCode] = useState('')
  const [projLocation, setProjLocation] = useState('')
  const [projCrews, setProjCrews] = useState('土建一班,机电班,安全班')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setProjectId(
      (defaultProjectId && defaultProjectId !== 'all' ? defaultProjectId : '') ||
        projects[0]?.id ||
        '',
    )
    setPeriodMonth('2026-05')
    setCrewName('')
    setHoursWorked('24000')
    setHeadcount('40')
    setNote('')
    setProjName('')
    setProjCode('')
    setProjLocation('')
  }, [open, defaultProjectId, projects])

  if (!rendered) return null

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      if (mode === 'workhours') {
        await createWorkhourApi({
          projectId,
          periodMonth,
          crewName,
          hoursWorked: Number(hoursWorked),
          headcount: Number(headcount) || 0,
          note,
        })
        void showToast('success', t('工时分母已登记', 'Workhours recorded'))
      } else {
        await createProjectApi({
          name: projName.trim(),
          code: projCode.trim(),
          location: projLocation.trim(),
          crews: projCrews
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean),
        })
        void showToast('success', t('项目已创建', 'Project created'))
      }
      onSaved()
      onClose()
    } catch (err) {
      void showToast('error', (err as Error)?.message || t('保存失败', 'Failed'))
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]"
      data-back-managed="true"
    >
      <div
        className="sf-backdrop fixed inset-0 bg-[var(--mask)]"
        data-state={state}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="sf-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-5 py-3.5">
          <h3 className="text-[15px] font-semibold text-[var(--text)]">
            {mode === 'workhours'
              ? t('登记可用工时分母', 'Record Workhours Denominator')
              : t('新建工地项目', 'Create Project')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-2)] sf-hover-fill"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          id="sf-wh-modal-form"
          onSubmit={(e) => void handleSubmit(e)}
          className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-3.5"
        >
          {mode === 'workhours' ? (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('项目 *', 'Project *')}
                </label>
                <AppSelect
                  value={projectId}
                  onValueChange={setProjectId}
                  options={projects.map((p) => ({ value: p.id, label: p.name }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('统计月份 *', 'Period (YYYY-MM) *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={periodMonth}
                    onChange={(e) => setPeriodMonth(e.target.value)}
                    placeholder="2026-05"
                    className="sf-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('班组（可选）', 'Crew (Optional)')}
                  </label>
                  <input
                    type="text"
                    value={crewName}
                    onChange={(e) => setCrewName(e.target.value)}
                    placeholder={t('如：土建三班', 'e.g., Civil Crew 3')}
                    className="sf-input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('可用总工时（小时）*', 'Total Hours *')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    required
                    value={hoursWorked}
                    onChange={(e) => setHoursWorked(e.target.value)}
                    className="sf-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('在岗人数', 'Headcount')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={headcount}
                    onChange={(e) => setHeadcount(e.target.value)}
                    className="sf-input tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('备注', 'Note')}
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="sf-input"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('项目名称 *', 'Project Name *')}
                </label>
                <input
                  type="text"
                  required
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  className="sf-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('项目编号', 'Project Code')}
                </label>
                <input
                  type="text"
                  value={projCode}
                  onChange={(e) => setProjCode(e.target.value)}
                  placeholder="SZ-2026"
                  className="sf-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('工地地址', 'Site Address')}
                </label>
                <input
                  type="text"
                  value={projLocation}
                  onChange={(e) => setProjLocation(e.target.value)}
                  className="sf-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('施工班组（逗号分隔）', 'Crews (comma separated)')}
                </label>
                <input
                  type="text"
                  value={projCrews}
                  onChange={(e) => setProjCrews(e.target.value)}
                  className="sf-input"
                />
              </div>
            </>
          )}
        </form>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--separator)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 md:h-8 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-[13px] font-medium text-[var(--text)] sf-hover-fill"
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="submit"
            form="sf-wh-modal-form"
            disabled={saving}
            className="inline-flex h-10 md:h-8 items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white sf-hover-primary disabled:opacity-60"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{t('保存', 'Save')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
