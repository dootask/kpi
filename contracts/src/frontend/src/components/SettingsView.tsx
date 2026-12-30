import { useEffect, useState } from 'react'
import { Bell, Play, ShieldCheck, Sparkles } from 'lucide-react'
import {
  scanAlertsNowApi,
  sendTestAlertApi,
  updateSettingsApi,
} from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AlertSettings, MeResponse } from '@/lib/types'

interface SettingsViewProps {
  me: MeResponse | null
  onUpdated: (next: AlertSettings) => void
}

export function SettingsView({ me, onUpdated }: SettingsViewProps) {
  const { t } = useLocale()
  const isAdmin = Boolean(me?.user.isAdmin)

  const [settings, setSettings] = useState<AlertSettings>(
    me?.alertSettings ?? {
      enabled: true,
      expiryAlertsEnabled: true,
      overdueAlertsEnabled: true,
      defaultRemindDays: 30,
      tiers: [30, 15, 7],
    },
  )
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [scanning, setScanning] = useState(false)

  useEffect(() => {
    if (me?.alertSettings) {
      setSettings(me.alertSettings)
    }
  }, [me?.alertSettings])

  async function savePatch(patch: Partial<AlertSettings>) {
    if (!isAdmin) return
    const optimistic = { ...settings, ...patch }
    setSettings(optimistic)
    setSaving(true)
    try {
      const res = await updateSettingsApi(patch)
      setSettings(res.alertSettings)
      onUpdated(res.alertSettings)
      await showToast('success', t('savedSuccess'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleTestAlert() {
    setTesting(true)
    try {
      const res = await sendTestAlertApi()
      await showToast(res.sent ? 'success' : 'warning', res.message)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setTesting(false)
    }
  }

  async function handleScanNow() {
    setScanning(true)
    try {
      const res = await scanAlertsNowApi()
      const r = res.result
      await showToast(
        'success',
        `已扫描 ${r.scannedContracts} 份履约中合同：发送到期预警 ${r.expiryAlerts} 条、逾期预警 ${r.overdueAlerts} 条`,
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setScanning(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* 自动预警配置 */}
      <div className="rounded-2xl bg-[var(--block)] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-[var(--brand)]" />
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('settingsAlertTitle')}
          </h3>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-4 py-3">
            <span className="text-xs font-medium text-[var(--text)]">
              {t('settingsAlertEnabled')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.enabled}
              disabled={!isAdmin || saving}
              onClick={() => void savePatch({ enabled: !settings.enabled })}
              className="ct-switch disabled:opacity-50"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-4 py-3">
            <span className="text-xs font-medium text-[var(--text)]">
              {t('settingsExpiryEnabled')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.expiryAlertsEnabled}
              disabled={!isAdmin || saving || !settings.enabled}
              onClick={() =>
                void savePatch({
                  expiryAlertsEnabled: !settings.expiryAlertsEnabled,
                })
              }
              className="ct-switch disabled:opacity-50"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-4 py-3">
            <span className="text-xs font-medium text-[var(--text)]">
              {t('settingsOverdueEnabled')}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.overdueAlertsEnabled}
              disabled={!isAdmin || saving || !settings.enabled}
              onClick={() =>
                void savePatch({
                  overdueAlertsEnabled: !settings.overdueAlertsEnabled,
                })
              }
              className="ct-switch disabled:opacity-50"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-4 py-3">
            <span className="text-xs font-medium text-[var(--text)]">
              {t('settingsDefaultRemind')}
            </span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={365}
                disabled={!isAdmin || saving}
                value={settings.defaultRemindDays}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    defaultRemindDays: Number(e.target.value) || 30,
                  }))
                }
                onBlur={() =>
                  void savePatch({
                    defaultRemindDays: settings.defaultRemindDays,
                  })
                }
                className="ct-input !w-24 text-center"
              />
              <span className="text-xs text-[var(--text-3)]">天</span>
            </div>
          </div>
        </div>
      </div>

      {/* 机器人通道与测试 */}
      <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--brand)]" />
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('settingsBotTitle')}
          </h3>
        </div>
        <p className="text-xs text-[var(--text-2)] leading-relaxed">
          {me?.botReady
            ? t('botReadyDesc', { name: me.botName || '合同台账' })
            : t('botPendingDesc')}
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleTestAlert()}
            className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-sm md:text-[13px] font-medium text-white ct-hover-primary disabled:opacity-60"
          >
            <Bell className="h-3.5 w-3.5 shrink-0" />
            {t('btnTestAlert')}
          </button>
          {isAdmin && (
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleScanNow()}
              className="inline-flex h-10 md:h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-sm md:text-[13px] font-medium text-[var(--text)] ct-hover-fill disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5 shrink-0" />
              {t('btnScanNow')}
            </button>
          )}
        </div>
      </div>

      {/* 权限模型说明 */}
      <div className="rounded-2xl bg-[var(--block)] p-5 space-y-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[var(--brand)]" />
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {t('settingsRoleTitle')}
          </h3>
        </div>
        <p className="text-xs font-medium text-[var(--text)]">
          {isAdmin ? t('settingsRoleAdmin') : t('settingsRoleMember')}
        </p>
        <p className="text-xs text-[var(--text-3)] leading-relaxed">
          {t('settingsAdminHint')}
        </p>
      </div>
    </div>
  )
}
