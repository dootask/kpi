import { useEffect, useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { Modal } from '@/components/Modal'
import { AppSelect } from '@/components/AppSelect'
import { QRCodeImage } from '@/components/QRCodeCanvas'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ScreenGrant } from '@/lib/types'

export function GrantDrawer({
  open,
  onOpenChange,
  siteId,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  onCreated: (grant: ScreenGrant) => void
}) {
  const { t } = useI18n()
  const [grantType, setGrantType] = useState<'screen' | 'kiosk'>('screen')
  const [name, setName] = useState('')
  const [zone, setZone] = useState('')
  const [passcode, setPasscode] = useState('')
  const [origins, setOrigins] = useState('')
  const [expiresHours, setExpiresHours] = useState('0')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open) {
      setGrantType('screen')
      setName('')
      setZone('')
      setPasscode('')
      setOrigins('')
      setExpiresHours('0')
    }
  }, [open])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    try {
      const res = await api.createGrant(siteId, {
        grant_type: grantType,
        name: name.trim() || (grantType === 'screen' ? t('grantTypeScreen') : t('grantTypeKiosk')),
        zone: zone.trim(),
        passcode: passcode.trim(),
        allowed_origins: origins.trim(),
        expires_hours: Math.max(0, Number(expiresHours) || 0),
      })
      void showToast('success', t('grantCreated'))
      onCreated(res.grant)
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('grantDrawerTitle')}
      description={t('grantDrawerDesc')}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] qd-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="grant-create-form"
            disabled={submitting}
            className="h-10 md:h-8 pointer-coarse:h-10 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
          >
            {submitting ? t('saving') : t('create')}
          </button>
        </>
      }
    >
      <form id="grant-create-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('grantTypeLabel')}
          </label>
          <AppSelect
            value={grantType}
            onValueChange={(v) => setGrantType(v as 'screen' | 'kiosk')}
            options={[
              { value: 'screen', label: t('grantTypeScreen') },
              { value: 'kiosk', label: t('grantTypeKiosk') },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('grantNameLabel')}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={grantType === 'screen' ? '大厅东区 TV-01' : '入口取号终端'}
            className="qd-input"
          />
        </div>

        {grantType === 'screen' && (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('grantZoneLabel')}
            </label>
            <input
              type="text"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              placeholder="大厅东区"
              className="qd-input"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('grantPasscodeLabel')}
            </label>
            <input
              type="text"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              className="qd-input"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-2)]">
              {t('grantExpiresLabel')}
            </label>
            <input
              type="number"
              min={0}
              value={expiresHours}
              onChange={(e) => setExpiresHours(e.target.value)}
              className="qd-input"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--text-2)]">
            {t('grantOriginsLabel')}
          </label>
          <input
            type="text"
            value={origins}
            onChange={(e) => setOrigins(e.target.value)}
            placeholder="https://portal.example.com"
            className="qd-input"
          />
        </div>
      </form>
    </Drawer>
  )
}

export function ShareEmbedModal({
  open,
  onOpenChange,
  grant,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  grant: ScreenGrant | null
}) {
  const { t, locale } = useI18n()
  const snap = useFrozenSnapshot(grant, open)
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>('light')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en'>(locale)
  const [hideHeader, setHideHeader] = useState(true)
  const [copied, setCopied] = useState<'link' | 'embed' | null>(null)

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const pathSegment = snap?.grant_type === 'kiosk' ? 'kiosk' : 'screen'
  const directUrl = snap?.raw_token
    ? `${origin}/apps/queue/${pathSegment}/${snap.raw_token}?lang=${embedLang}`
    : ''
  const embedUrl = snap?.raw_token
    ? `${origin}/apps/queue/${pathSegment}/${snap.raw_token}?embed=1${hideHeader ? '&hideHeader=1' : ''}&theme=${embedTheme}&lang=${embedLang}`
    : ''
  const iframeCode = `<iframe src="${embedUrl}" width="100%" height="640" frameborder="0" style="border:0;background:transparent;color-scheme:${embedTheme};" allow="autoplay"></iframe>`

  const copyText = async (val: string, which: 'link' | 'embed') => {
    try {
      await navigator.clipboard.writeText(val)
      setCopied(which)
      void showToast('success', t('copied'))
      window.setTimeout(() => setCopied(null), 1500)
    } catch {
      void showToast('error', 'Clipboard unavailable')
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={snap ? `${t('shareModalTitle')} · ${snap.name}` : t('shareModalTitle')}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              tab === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={
              tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined
            }
          >
            {t('shareTabLink')}
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`h-[28px] rounded-[10px] px-3 text-xs font-medium transition-colors ${
              tab === 'embed'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={
              tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined
            }
          >
            {t('shareTabEmbed')}
          </button>
        </div>

        {tab === 'link' ? (
          <div className="flex flex-col items-center gap-4">
            <QRCodeImage value={directUrl} size={188} />
            <div className="w-full rounded-xl bg-[var(--fill)] px-3 py-2 font-mono text-xs break-all text-[var(--text-2)]">
              {directUrl || snap?.token_preview}
            </div>
            <div className="flex w-full items-center gap-2">
              <button
                type="button"
                disabled={!directUrl}
                onClick={() => copyText(directUrl, 'link')}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
              >
                {copied === 'link' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {t('copyLink')}
              </button>
              {directUrl && (
                <a
                  href={directUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] qd-hover-fill"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {t('openNew')}
                </a>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs text-[var(--text-2)]">
                  {t('embedTheme')}
                </label>
                <AppSelect
                  value={embedTheme}
                  onValueChange={(v) => setEmbedTheme(v as 'light' | 'dark')}
                  options={[
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-[var(--text-2)]">
                  {t('embedLang')}
                </label>
                <AppSelect
                  value={embedLang}
                  onValueChange={(v) => setEmbedLang(v as 'zh' | 'en')}
                  options={[
                    { value: 'zh', label: '中文' },
                    { value: 'en', label: 'English' },
                  ]}
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
              <input
                type="checkbox"
                checked={hideHeader}
                onChange={(e) => setHideHeader(e.target.checked)}
                className="size-4 accent-[var(--brand)]"
              />
              {t('embedHideHeader')}
            </label>

            <pre className="overflow-x-auto rounded-xl bg-[var(--fill)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text)] whitespace-pre-wrap break-all">
              {iframeCode}
            </pre>
            <p className="text-[11px] text-[var(--text-3)]">
              {t('embedCodeHint')}
            </p>
            <button
              type="button"
              disabled={!embedUrl}
              onClick={() => copyText(iframeCode, 'embed')}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white qd-hover-primary disabled:opacity-50"
            >
              {copied === 'embed' ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {t('copyEmbed')}
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
