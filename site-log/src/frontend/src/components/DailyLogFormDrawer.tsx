import { useEffect, useState } from 'react'
import { ArrowLeft, GitMerge, X } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ApiError, createDailyLogApi } from '@/lib/api'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useDrawerZIndex } from '@/lib/drawer-stack'
import { holdDrawerCapsule } from '@/lib/host-layout'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'
import type { DailyLog, Project, WeatherCondition } from '@/lib/types'

function todayIso(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export default function DailyLogFormDrawer({
  open,
  projects,
  defaultProjectId,
  onClose,
  onSaved,
}: {
  open: boolean
  projects: Array<Project>
  defaultProjectId: string
  onClose: () => void
  onSaved: (log: DailyLog) => void
}) {
  const { locale, t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 200)
  const drawerZ = useDrawerZIndex(open)

  const [projectId, setProjectId] = useState('')
  const [logDate, setLogDate] = useState(todayIso())
  const [weatherCondition, setWeatherCondition] =
    useState<WeatherCondition>('cloudy')
  const [tempMinC, setTempMinC] = useState('20')
  const [tempMaxC, setTempMaxC] = useState('28')
  const [windLevel, setWindLevel] = useState('3级')
  const [workStartTime, setWorkStartTime] = useState('07:30')
  const [workEndTime, setWorkEndTime] = useState('17:30')
  const [summary, setSummary] = useState('')
  const [safetyNotes, setSafetyNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [conflictMsg, setConflictMsg] = useState<string | null>(null)

  useBackLayer(open, onClose)

  useEffect(() => {
    if (!open) return
    return holdDrawerCapsule()
  }, [open])

  useEffect(() => {
    if (!open) return
    setConflictMsg(null)
    setProjectId(
      defaultProjectId && defaultProjectId !== 'all'
        ? defaultProjectId
        : projects[0]?.id || '',
    )
    setLogDate(todayIso())
    setWeatherCondition('cloudy')
    setTempMinC('20')
    setTempMaxC('28')
    setWindLevel(locale === 'zh' ? '3级' : 'Level 3')
    setWorkStartTime('07:30')
    setWorkEndTime('17:30')
    setSummary('')
    setSafetyNotes('')
  }, [open, defaultProjectId, projects, locale])

  async function handleSubmit(mergeDraft = false) {
    if (!projectId) {
      void showToast('warning', locale === 'zh' ? '请选择项目' : 'Select a project')
      return
    }
    if (!logDate) {
      void showToast('warning', locale === 'zh' ? '请选择日志日期' : 'Select log date')
      return
    }
    setSaving(true)
    setConflictMsg(null)
    try {
      const idemKey = mergeDraft
        ? undefined
        : `create_${projectId}_${logDate}_${Date.now()}`
      const res = await createDailyLogApi(
        {
          projectId,
          logDate,
          weatherCondition,
          tempMinC: Number(tempMinC) || 20,
          tempMaxC: Number(tempMaxC) || 28,
          windLevel,
          workStartTime,
          workEndTime,
          summary,
          safetyNotes,
          mergeDraft,
        },
        idemKey,
      )
      void showToast(
        'success',
        res.merged
          ? locale === 'zh'
            ? `已协同合并至主日报 v${res.log.version}`
            : `Merged into primary log v${res.log.version}`
          : locale === 'zh'
            ? '施工日报草稿已创建'
            : 'Daily log draft created',
      )
      onSaved(res.log)
      onClose()
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'DUPLICATE_LOG_DATE') {
        setConflictMsg(err.message)
      } else {
        void showToast(
          'error',
          err instanceof Error ? err.message : String(err),
        )
      }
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
        className="sl-drawer-panel relative z-10 flex h-full w-full max-w-[540px] flex-col bg-[var(--block)]"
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
              {t('newLog')}
            </h2>
            <p className="truncate text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '同项目同日期仅保留一份主日志，支持多人草稿协同合并'
                : 'One primary log per project per date; supports collaborative draft merge'}
            </p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 md:px-5">
          {conflictMsg && (
            <div className="mb-4 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
              <div className="font-medium">{conflictMsg}</div>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSubmit(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white sl-hover-primary disabled:opacity-50"
                >
                  <GitMerge className="size-3.5" />
                  <span>
                    {locale === 'zh'
                      ? '合并至当日草稿并递增版本'
                      : 'Merge into Existing Draft'}
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '所属项目 *' : 'Project *'}
                </label>
                <AppSelect
                  value={projectId}
                  onValueChange={setProjectId}
                  options={projects.map((p) => ({
                    value: p.id,
                    label: `${p.name} (${p.sectionName || p.code})`,
                  }))}
                  placeholder={locale === 'zh' ? '选择项目' : 'Select project'}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '项目当地日期 *' : 'Local Log Date *'}
                </label>
                <input
                  type="date"
                  value={logDate}
                  onChange={(e) => setLogDate(e.target.value)}
                  className="sl-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '天气状况' : 'Weather'}
                </label>
                <AppSelect
                  value={weatherCondition}
                  onValueChange={(v) => setWeatherCondition(v as WeatherCondition)}
                  options={[
                    { value: 'sunny', label: t('weatherSunny') },
                    { value: 'cloudy', label: t('weatherCloudy') },
                    { value: 'rain', label: t('weatherRain') },
                    { value: 'heavy_rain', label: t('weatherHeavyRain') },
                    { value: 'storm', label: t('weatherStorm') },
                    { value: 'typhoon', label: t('weatherTyphoon') },
                    { value: 'high_temp', label: t('weatherHighTemp') },
                    { value: 'snow', label: t('weatherSnow') },
                  ]}
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '最低/最高温 (°C)' : 'Temp Min / Max (°C)'}
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    value={tempMinC}
                    onChange={(e) => setTempMinC(e.target.value)}
                    placeholder="20"
                    className="sl-input"
                  />
                  <input
                    type="number"
                    value={tempMaxC}
                    onChange={(e) => setTempMaxC(e.target.value)}
                    placeholder="28"
                    className="sl-input"
                  />
                </div>
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '风力等级' : 'Wind'}
                </label>
                <input
                  type="text"
                  value={windLevel}
                  onChange={(e) => setWindLevel(e.target.value)}
                  className="sl-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '开工时间' : 'Start Time'}
                </label>
                <input
                  type="time"
                  value={workStartTime}
                  onChange={(e) => setWorkStartTime(e.target.value)}
                  className="sl-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '收工时间' : 'End Time'}
                </label>
                <input
                  type="time"
                  value={workEndTime}
                  onChange={(e) => setWorkEndTime(e.target.value)}
                  className="sl-input"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '当日施工摘要' : 'Daily Work Summary'}
              </label>
              <textarea
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder={
                  locale === 'zh'
                    ? '例如：A3 楼 12 层核心筒及梁板钢筋验收、混凝土浇筑准备…'
                    : 'Key milestones, concrete pours, inspections...'
                }
                className="sl-textarea"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '安全文明施工与班前交底' : 'Safety & Site Notes'}
              </label>
              <textarea
                rows={3}
                value={safetyNotes}
                onChange={(e) => setSafetyNotes(e.target.value)}
                placeholder={
                  locale === 'zh'
                    ? '临边防护检查、临电防雨、动火监护等情况…'
                    : 'Pre-shift safety briefing, PPE checks, fall protection...'
                }
                className="sl-textarea"
              />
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
            onClick={() => void handleSubmit(false)}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white sl-hover-primary disabled:opacity-50"
          >
            {saving
              ? locale === 'zh'
                ? '保存中…'
                : 'Saving...'
              : locale === 'zh'
                ? '创建日报草稿'
                : 'Create Draft'}
          </button>
        </div>
      </div>
    </div>
  )
}
