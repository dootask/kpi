import { useEffect, useState } from 'react'
import {
  BellRing,
  ClipboardPlus,
  Download,
  MessageSquare,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { AlertBadge } from '@/components/FleetBadges'
import {
  fetchAlertsApi,
  fetchSettingsApi,
  pushAlertsApi,
  updateSettingsApi,
} from '@/lib/api'
import {
  openDooTaskAddTask,
  pickDooTaskGroups,
  showToast,
} from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { FleetSettings, VehicleAlert } from '@/lib/types'

export interface SettingsViewProps {
  isAdmin: boolean
  exporting: boolean
  onExportXlsx: () => void
  onChanged: () => void
}

export function SettingsView({
  isAdmin,
  exporting,
  onExportXlsx,
  onChanged,
}: SettingsViewProps) {
  const { t } = useLocale()
  const [alerts, setAlerts] = useState<Array<VehicleAlert>>([])
  const [settings, setSettings] = useState<FleetSettings>({
    alertDialogId: 0,
    alertDialogName: '',
    alertDaysBefore: 30,
    alertKmBefore: 1000,
    lastAlertDigestDate: '',
  })
  const [dialogIdInput, setDialogIdInput] = useState('')
  const [dialogNameInput, setDialogNameInput] = useState('')
  const [daysInput, setDaysInput] = useState('30')
  const [kmInput, setKmInput] = useState('1000')
  const [saving, setSaving] = useState(false)
  const [pushing, setPushing] = useState(false)

  async function loadAll() {
    const [alRes, stRes] = await Promise.all([
      fetchAlertsApi().catch(() => ({ items: [], vehicleCount: 0 })),
      fetchSettingsApi().catch(() => null),
    ])
    setAlerts(alRes.items ?? [])
    if (stRes) {
      setSettings(stRes)
      setDialogIdInput(stRes.alertDialogId > 0 ? String(stRes.alertDialogId) : '')
      setDialogNameInput(stRes.alertDialogName || '')
      setDaysInput(String(stRes.alertDaysBefore || 30))
      setKmInput(String(stRes.alertKmBefore || 1000))
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  async function handlePickGroup() {
    const res = await pickDooTaskGroups({
      selected: Number(dialogIdInput) > 0 ? [Number(dialogIdInput)] : [],
      existing:
        Number(dialogIdInput) > 0
          ? [{ dialogId: Number(dialogIdInput), name: dialogNameInput }]
          : [],
    })
    if (res.status === 'picked' && res.groups.length > 0) {
      setDialogIdInput(String(res.groups[0].dialogId))
      setDialogNameInput(res.groups[0].name)
    } else if (res.status === 'unsupported') {
      await showToast('info', '请在工作台内选群，或直接填写群会话 ID')
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault()
    if (!isAdmin) return
    setSaving(true)
    try {
      const updated = await updateSettingsApi({
        alertDialogId: Math.max(0, Number(dialogIdInput) || 0),
        alertDialogName: dialogNameInput.trim(),
        alertDaysBefore: Math.max(1, Number(daysInput) || 30),
        alertKmBefore: Math.max(100, Number(kmInput) || 1000),
      })
      setSettings(updated)
      await loadAll()
      onChanged()
      await showToast('success', '预警配置已保存')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handlePushAlerts() {
    if (!isAdmin) return
    setPushing(true)
    try {
      const res = await pushAlertsApi()
      if (res.alertCount === 0) {
        await showToast('info', '当前暂无需要推送的到期预警')
      } else if (res.pushed) {
        await showToast('success', `已将 ${res.alertCount} 项预警推送至车务预警群`)
      } else {
        await showToast(
          'warning',
          '未能推送到群，请检查是否已配置有效预警群 ID 及应用服务权限',
        )
      }
      await loadAll()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setPushing(false)
    }
  }

  async function handleAlertAddTask(a: VehicleAlert) {
    const res = await openDooTaskAddTask({
      name: `[车务预警] ${a.plateNo} ${t(`alert_${a.kind}`)}处理`,
      content: [
        `车辆：${a.vehicleLabel}`,
        `预警类型：${t(`alert_${a.kind}`)}`,
        `预警详情：${a.message}`,
        a.dueDate ? `到期日期：${a.dueDate}` : '',
        a.thresholdKm > 0
          ? `当前里程 / 保养阈值：${a.currentKm} km / ${a.thresholdKm} km`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    })
    if (res === 'unsupported') {
      await showToast('info', '请在工作台内使用一键创建年检/保养任务')
    }
  }

  return (
    <div className="space-y-4">
      {/* Compliance & Maintenance Alerts Section */}
      <section className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[var(--danger)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              证照到期与里程保养预警看板 ({alerts.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={onExportXlsx}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? t('exporting') : t('exportXlsx')}
            </button>
            {isAdmin && (
              <button
                type="button"
                disabled={pushing}
                onClick={handlePushAlerts}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-medium text-primary-foreground transition fl-hover-primary disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {pushing ? '推送中...' : t('pushAlertsNow')}
              </button>
            )}
          </div>
        </div>

        {alerts.length === 0 ? (
          <div className="flex items-center justify-center gap-2 rounded-xl bg-[var(--block-2)] py-8 text-xs text-[var(--primary-text)]">
            <ShieldCheck className="h-4 w-4" />
            <span>{t('noAlerts')}</span>
          </div>
        ) : (
          <div className="space-y-2">
            {alerts.map((a, idx) => (
              <div
                key={`${a.vehicleId}-${a.kind}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--text)]">
                      {a.vehicleLabel}
                    </span>
                    <AlertBadge
                      severity={a.severity}
                      label={t(`alert_${a.kind}`)}
                    />
                  </div>
                  <div className="text-xs text-[var(--text-2)]">{a.message}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleAlertAddTask(a)}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] transition fl-hover-fill"
                >
                  <ClipboardPlus className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  {t('createTask')}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Alert Group & Threshold Configuration */}
      <section className="rounded-2xl bg-[var(--block)] p-4">
        <div className="mb-3 flex items-center gap-2">
          <BellRing className="h-4 w-4 text-[var(--primary-text)]" />
          <h2 className="text-sm font-semibold text-[var(--text)]">
            定时巡检与车务预警群设置
          </h2>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-2)]">
                车务预警群 ID（群组会话 ID）
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  disabled={!isAdmin}
                  value={dialogIdInput}
                  onChange={(e) => setDialogIdInput(e.target.value)}
                  placeholder="点击右侧选群或输入群 ID"
                  className="fl-input flex-1 tabular-nums"
                />
                {isAdmin && (
                  <button
                    type="button"
                    onClick={handlePickGroup}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition hover:bg-[var(--fill-button-hover)]"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    {t('pickGroup')}
                  </button>
                )}
              </div>
              {dialogNameInput && (
                <div className="mt-1 text-[11px] text-[var(--primary-text)]">
                  已选群组：{dialogNameInput} (#{dialogIdInput})
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  证照/保养提前预警 (天)
                </label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  disabled={!isAdmin}
                  value={daysInput}
                  onChange={(e) => setDaysInput(e.target.value)}
                  className="fl-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  里程保养提前预警 (km)
                </label>
                <input
                  type="number"
                  min={100}
                  max={10000}
                  step={100}
                  disabled={!isAdmin}
                  value={kmInput}
                  onChange={(e) => setKmInput(e.target.value)}
                  className="fl-input tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--text-3)]">
            <span>
              后台每 5 分钟自动巡检并同步应用角标，存在到期项时每日自动推送一次预警日报。
              {settings.lastAlertDigestDate
                ? `（最近推送：${settings.lastAlertDigestDate}）`
                : ''}
            </span>
            {isAdmin && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-9 md:h-8 items-center rounded-full bg-primary px-4 text-xs font-medium text-primary-foreground transition fl-hover-primary disabled:opacity-50"
              >
                {saving ? '保存中...' : t('saveSettings')}
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  )
}
