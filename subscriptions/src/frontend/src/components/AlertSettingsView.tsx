import { useCallback, useEffect, useState } from 'react'
import {
  BellRing,
  CheckCircle2,
  Clock,
  Play,
  Save,
  Send,
  ShieldAlert,
} from 'lucide-react'
import { GroupPickerButton } from '@/components/SubscriptionBadges'
import {
  fetchAlertSettings,
  runAlertScanApi,
  sendTestAlertApi,
  updateAlertSettingsApi,
} from '@/lib/api'
import { formatDateTime } from '@/lib/domain'
import { pickHostGroup, showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { AlertLog, AlertSettings } from '@/lib/types'

interface AlertSettingsViewProps {
  isAdmin: boolean
  onSelectSubscription: (id: string) => void
}

const PRESET_TIERS = [60, 30, 15, 7, 3, 1]

export function AlertSettingsView({
  isAdmin,
  onSelectSubscription,
}: AlertSettingsViewProps) {
  const { t } = useLocale()
  const [settings, setSettings] = useState<AlertSettings>({
    enabled: true,
    tiers: [30, 7, 1],
    notifyOwnerDm: true,
    notifyGroup: true,
    defaultDialogId: 0,
    defaultDialogName: '',
    zombieWarningDays: 14,
    updatedAt: '',
  })
  const [logs, setLogs] = useState<Array<AlertLog>>([])
  const [saving, setSaving] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [testing, setTesting] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetchAlertSettings()
      setSettings(res.settings)
      setLogs(res.logs ?? [])
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function toggleTier(day: number) {
    if (!isAdmin) return
    setSettings((prev) => {
      const exists = prev.tiers.includes(day)
      const next = exists
        ? prev.tiers.filter((d) => d !== day)
        : [...prev.tiers, day]
      if (next.length === 0) return prev
      next.sort((a, b) => b - a)
      return { ...prev, tiers: next }
    })
  }

  async function handlePickDefaultGroup() {
    if (!isAdmin) return
    const picked = await pickHostGroup(settings.defaultDialogId)
    if (!picked) return
    setSettings((prev) => ({
      ...prev,
      defaultDialogId: picked.dialogId,
      defaultDialogName: picked.name,
    }))
  }

  async function handleSave() {
    setSaving(true)
    try {
      const res = await updateAlertSettingsApi(settings)
      setSettings(res.settings)
      await showToast('success', t('toast.settingsSaved'))
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleScanNow() {
    setScanning(true)
    try {
      const res = await runAlertScanApi()
      setLogs(res.logs ?? [])
      await showToast(
        'success',
        t('toast.scanDone', {
          scanned: res.result.scannedCount,
          triggered: res.result.alertsTriggered,
          skipped: res.result.skippedDuplicateCount,
        }),
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setScanning(false)
    }
  }

  async function handleTestAlert() {
    setTesting(true)
    try {
      const res = await sendTestAlertApi()
      setLogs(res.logs ?? [])
      await showToast(res.delivered ? 'success' : 'info', res.message)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setTesting(false)
    }
  }

  function channelLabel(ch: string): string {
    if (ch === 'dm+group') return t('alerts.channelBoth')
    if (ch === 'group') return t('alerts.channelGroup')
    if (ch === 'dm') return t('alerts.channelDm')
    return t('alerts.channelLog')
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Rules configuration card */}
      <div className="rounded-2xl bg-[var(--block)] p-5 lg:col-span-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BellRing className="size-4 shrink-0 text-[var(--primary-text)]" />
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                {t('alerts.rulesTitle')}
              </h2>
            </div>
            <p className="mt-1 text-[12px] text-[var(--text-3)]">
              {t('alerts.rulesDesc')}
            </p>
          </div>
        </div>

        {!isAdmin && (
          <div className="mt-4 flex items-start gap-2 rounded-xl bg-[var(--info-soft)] px-3 py-2.5 text-[12px] text-[var(--info-text)]">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            <span>{t('alerts.adminOnlyHint')}</span>
          </div>
        )}

        <div className="mt-5 space-y-5">
          {/* Master toggle */}
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--text)]">
                {t('alerts.enabled')}
              </div>
              <div className="text-[12px] text-[var(--text-3)]">
                {t('alerts.enabledHint')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              disabled={!isAdmin}
              aria-checked={settings.enabled}
              onClick={() =>
                setSettings((p) => ({ ...p, enabled: !p.enabled }))
              }
              className="sub-switch"
            />
          </div>

          {/* Tiers */}
          <div className="space-y-2 border-t border-[var(--separator)] pt-4">
            <div className="text-[13px] font-medium text-[var(--text)]">
              {t('alerts.tiersLabel')}
            </div>
            <div className="text-[12px] text-[var(--text-3)]">
              {t('alerts.tiersHint')}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {PRESET_TIERS.map((day) => {
                const selected = settings.tiers.includes(day)
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={!isAdmin}
                    onClick={() => toggleTier(day)}
                    className={`inline-flex h-8 items-center rounded-lg px-3 text-[13px] font-medium tabular-nums transition-colors disabled:opacity-60 ${
                      selected
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)] ring-1 ring-inset ring-[var(--brand)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)] hover:bg-[var(--fill-hover)]'
                    }`}
                  >
                    {day} {t('alerts.daySuffix')}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Channels */}
          <div className="space-y-3.5 border-t border-[var(--separator)] pt-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text)]">
                  {t('alerts.notifyDm')}
                </div>
                <div className="text-[12px] text-[var(--text-3)]">
                  {t('alerts.notifyDmHint')}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                disabled={!isAdmin}
                aria-checked={settings.notifyOwnerDm}
                onClick={() =>
                  setSettings((p) => ({
                    ...p,
                    notifyOwnerDm: !p.notifyOwnerDm,
                  }))
                }
                className="sub-switch"
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text)]">
                  {t('alerts.notifyGroup')}
                </div>
                <div className="text-[12px] text-[var(--text-3)]">
                  {t('alerts.notifyGroupHint')}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                disabled={!isAdmin}
                aria-checked={settings.notifyGroup}
                onClick={() =>
                  setSettings((p) => ({ ...p, notifyGroup: !p.notifyGroup }))
                }
                className="sub-switch"
              />
            </div>

            <div className="space-y-1.5 pt-1">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('alerts.defaultGroup')}
              </label>
              <GroupPickerButton
                dialogId={settings.defaultDialogId}
                dialogName={settings.defaultDialogName}
                placeholder={t('form.pickGroup')}
                clearLabel={t('form.clearGroup')}
                disabled={!isAdmin}
                onPick={() => void handlePickDefaultGroup()}
                onClear={() =>
                  setSettings((p) => ({
                    ...p,
                    defaultDialogId: 0,
                    defaultDialogName: '',
                  }))
                }
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[12px] font-medium text-[var(--text-2)]">
                {t('alerts.zombieDays')}
              </label>
              <input
                type="number"
                min={1}
                max={90}
                disabled={!isAdmin}
                value={settings.zombieWarningDays}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    zombieWarningDays: Math.max(
                      1,
                      Math.min(90, Number(e.target.value) || 14),
                    ),
                  }))
                }
                className="sub-input w-28 tabular-nums"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--separator)] pt-4">
            {isAdmin && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-[13px] font-medium text-white transition-colors sub-hover-primary disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="size-3.5 shrink-0" />
                <span>{saving ? t('alerts.saving') : t('alerts.saveSettings')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleScanNow()}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-60 whitespace-nowrap"
            >
              <Play className="size-3.5 shrink-0" />
              <span>{scanning ? t('alerts.scanning') : t('alerts.runScan')}</span>
            </button>
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTestAlert()}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-[13px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-60 whitespace-nowrap"
            >
              <Send className="size-3.5 shrink-0" />
              <span>{testing ? t('alerts.testing') : t('alerts.sendTest')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Deduplication alert logs */}
      <div className="flex flex-col overflow-hidden rounded-2xl bg-[var(--block)] lg:col-span-7">
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <div className="flex items-center gap-2">
            <Clock className="size-4 shrink-0 text-[var(--info-text)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              {t('alerts.logsTitle')}
            </h2>
          </div>
          <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-[var(--fill)] px-1.5 text-[11px] font-semibold leading-none text-[var(--text-2)] tabular-nums">
            <span>{logs.length}</span>
          </span>
        </div>

        {logs.length === 0 ? (
          <div className="px-5 py-12 text-center text-[13px] text-[var(--text-3)]">
            {t('alerts.logsEmpty')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {logs.map((lg) => {
              const tierTone =
                lg.tier === 'overdue' || lg.tier === '1d'
                  ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  : lg.tier === '7d'
                    ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                    : lg.tier === 'test'
                      ? 'bg-[var(--info-soft)] text-[var(--info-text)]'
                      : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
              return (
                <div
                  key={lg.id}
                  onClick={() => {
                    if (lg.subscriptionId) {
                      onSelectSubscription(lg.subscriptionId)
                    }
                  }}
                  className={`flex flex-col gap-1.5 px-5 py-3 transition-colors ${
                    lg.subscriptionId ? 'cursor-pointer sub-hover-block' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold leading-none ${tierTone}`}
                      >
                        {lg.tier}
                      </span>
                      <span className="truncate text-[13px] font-medium text-[var(--text)]">
                        {lg.subscriptionName}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-[11px]">
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[var(--text-2)]">
                        {channelLabel(lg.channel)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          lg.delivered
                            ? 'text-[var(--primary-text)]'
                            : 'text-[var(--text-3)]'
                        }`}
                      >
                        <CheckCircle2 className="size-3" />
                        {lg.delivered ? t('alerts.delivered') : t('alerts.logged')}
                      </span>
                    </div>
                  </div>
                  <div className="text-[12px] text-[var(--text-2)]">
                    {lg.messageSummary}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                    <span>{lg.targetDesc}</span>
                    <span>{formatDateTime(lg.sentAt)}</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
