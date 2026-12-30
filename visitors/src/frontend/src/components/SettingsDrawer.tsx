import { useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Tablet } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { ApiError, visitorsApi } from '@/lib/api'
import { copyToClipboard, showToast } from '@/lib/dootask'
import { buildPublicUrl } from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { VisitorSettings } from '@/lib/types'

export function SettingsDrawer({
  open,
  onOpenChange,
  settings,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: VisitorSettings | null
  onSaved: (next: VisitorSettings) => void
}) {
  const { t } = useLocale()
  const [publicRegisterEnabled, setPublicRegisterEnabled] = useState(true)
  const [publicRequireApproval, setPublicRequireApproval] = useState(true)
  const [kioskEnabled, setKioskEnabled] = useState(true)
  const [kioskAutoApprove, setKioskAutoApprove] = useState(true)
  const [overstayEnabled, setOverstayEnabled] = useState(true)
  const [overstayMaxHours, setOverstayMaxHours] = useState(4)
  const [overstayCutoffTime, setOverstayCutoffTime] = useState('19:00')
  const [defaultRequireNda, setDefaultRequireNda] = useState(true)
  const [defaultLocation, setDefaultLocation] = useState('')
  const [ndaTitle, setNdaTitle] = useState('')
  const [ndaContent, setNdaContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [copiedKiosk, setCopiedKiosk] = useState(false)

  useEffect(() => {
    if (!open || !settings) return
    setPublicRegisterEnabled(settings.publicRegisterEnabled)
    setPublicRequireApproval(settings.publicRequireApproval)
    setKioskEnabled(settings.kioskEnabled)
    setKioskAutoApprove(settings.kioskAutoApprove)
    setOverstayEnabled(settings.overstayEnabled)
    setOverstayMaxHours(settings.overstayMaxHours || 4)
    setOverstayCutoffTime(settings.overstayCutoffTime || '19:00')
    setDefaultRequireNda(settings.defaultRequireNda)
    setDefaultLocation(settings.defaultLocation)
    setNdaTitle(settings.ndaTitle)
    setNdaContent(settings.ndaContent)
  }, [open, settings])

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:2222'
  const kioskUrl = buildPublicUrl(origin, '/public/kiosk')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await visitorsApi.saveSettings({
        publicRegisterEnabled,
        publicRequireApproval,
        kioskEnabled,
        kioskAutoApprove,
        overstayEnabled,
        overstayMaxHours: Math.max(1, Math.min(48, overstayMaxHours || 4)),
        overstayCutoffTime: overstayCutoffTime.trim() || '19:00',
        defaultRequireNda,
        defaultLocation: defaultLocation.trim(),
        ndaTitle: ndaTitle.trim(),
        ndaContent: ndaContent.trim(),
      })
      void showToast('success', t('toastSettingsSaved'))
      onSaved(res.settings)
      onOpenChange(false)
    } catch (err) {
      void showToast(
        'error',
        err instanceof ApiError ? err.message : '保存失败',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('settingsTitle')}
      description={t('settingsSubtitle')}
      sizeClassName="md:max-w-[560px]"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="vs-settings-form"
            disabled={saving}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white vs-hover-primary disabled:opacity-50"
          >
            {saving ? t('saving') : t('save')}
          </button>
        </>
      }
    >
      <form id="vs-settings-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text)]">
                {t('settingPublicEnabled')}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('settingPublicEnabledDesc')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={publicRegisterEnabled}
              onClick={() => setPublicRegisterEnabled((v) => !v)}
              className="vs-switch"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text)]">
                {t('settingPublicApproval')}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('settingPublicApprovalDesc')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={publicRequireApproval}
              onClick={() => setPublicRequireApproval((v) => !v)}
              className="vs-switch"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text)]">
                {t('settingKioskEnabled')}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('settingKioskEnabledDesc')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={kioskEnabled}
              onClick={() => setKioskEnabled((v) => !v)}
              className="vs-switch"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text)]">
                {t('settingKioskAutoApprove')}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('settingKioskAutoApproveDesc')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={kioskAutoApprove}
              onClick={() => setKioskAutoApprove((v) => !v)}
              className="vs-switch"
            />
          </div>

          {/* Kiosk 快捷地址复制 */}
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-[var(--primary-text)]">
              <Tablet className="h-4 w-4 shrink-0" />
              <span className="truncate font-mono text-[11px]">{kioskUrl}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyToClipboard(kioskUrl)
                  if (ok) {
                    setCopiedKiosk(true)
                    void showToast('success', t('copied'))
                    setTimeout(() => setCopiedKiosk(false), 1600)
                  }
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--text)]"
              >
                {copiedKiosk ? (
                  <Check className="h-3 w-3 text-[var(--primary-text)]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKiosk ? t('copied') : '复制'}</span>
              </button>
              <a
                href={kioskUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--block)] px-2.5 text-[11px] font-medium text-[var(--link)]"
              >
                <ExternalLink className="h-3 w-3" />
                <span>打开</span>
              </a>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text)]">
                {t('settingOverstayEnabled')}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('settingOverstayEnabledDesc')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={overstayEnabled}
              onClick={() => setOverstayEnabled((v) => !v)}
              className="vs-switch"
            />
          </div>

          {overstayEnabled ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('settingOverstayMaxHours')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={48}
                  value={overstayMaxHours}
                  onChange={(e) =>
                    setOverstayMaxHours(Math.max(1, Number(e.target.value) || 4))
                  }
                  className="vs-input tabular-nums"
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-2)]">
                  {t('settingOverstayCutoff')}
                </label>
                <input
                  type="time"
                  value={overstayCutoffTime}
                  onChange={(e) => setOverstayCutoffTime(e.target.value)}
                  className="vs-input"
                />
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3.5 py-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--text)]">
                {t('settingDefaultNda')}
              </div>
              <div className="text-[11px] text-[var(--text-3)]">
                {t('settingDefaultNdaDesc')}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={defaultRequireNda}
              onClick={() => setDefaultRequireNda((v) => !v)}
              className="vs-switch"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('settingDefaultLocation')}
          </label>
          <input
            type="text"
            value={defaultLocation}
            onChange={(e) => setDefaultLocation(e.target.value)}
            className="vs-input"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('settingNdaTitle')}
          </label>
          <input
            type="text"
            value={ndaTitle}
            onChange={(e) => setNdaTitle(e.target.value)}
            className="vs-input"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {t('settingNdaContent')}
          </label>
          <textarea
            value={ndaContent}
            onChange={(e) => setNdaContent(e.target.value)}
            rows={8}
            className="vs-textarea leading-relaxed"
          />
        </div>
      </form>
    </Drawer>
  )
}
