import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Code2, Copy, ExternalLink, Link2, ShieldAlert } from 'lucide-react'
import { Modal } from './Modal'
import { AppSelect } from './AppSelect'
import { api } from '@/lib/api'
import { buildEmbedIframeCode, buildShareUrl, type EmbedTheme } from '@/lib/embed'
import { showToast } from '@/lib/host'
import type { FunnelSpec, ReportGrant } from '@/lib/types'
import type { Dict, Lang } from '@/lib/i18n'

export function ShareModal({
  open,
  onOpenChange,
  siteId,
  siteName,
  dateFrom,
  dateTo,
  funnels,
  existingGrant,
  dict,
  lang,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  siteId: string
  siteName: string
  dateFrom: string
  dateTo: string
  funnels: FunnelSpec[]
  existingGrant: ReportGrant | null
  dict: Dict
  lang: Lang
  onCreated: () => void
}) {
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [grant, setGrant] = useState<ReportGrant | null>(null)
  const [title, setTitle] = useState('')
  const [passcode, setPasscode] = useState('')
  const [expiresInDays, setExpiresInDays] = useState('14')
  const [funnelId, setFunnelId] = useState('')
  const [includeCohort, setIncludeCohort] = useState(true)
  const [creating, setCreating] = useState(false)

  // Embed tab options
  const [hideHeader, setHideHeader] = useState(true)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>(lang)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [copiedKey, setCopiedKey] = useState('')

  useEffect(() => {
    if (!open) return
    setTab('link')
    if (existingGrant) {
      setGrant(existingGrant)
    } else {
      setGrant(null)
      setTitle(`${siteName} (${dateFrom} ~ ${dateTo})`)
      setPasscode('')
      setExpiresInDays('14')
      setFunnelId(funnels[0]?.id || '')
      setIncludeCohort(true)
    }
  }, [open, existingGrant, siteName, dateFrom, dateTo, funnels])

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const shareUrl = grant?.shareToken
    ? buildShareUrl(origin, grant.shareToken, { lang: embedLang || undefined })
    : ''
  const iframeCode = grant?.shareToken
    ? buildEmbedIframeCode(origin, grant.shareToken, {
        hideHeader,
        theme: embedTheme,
        lang: embedLang,
      })
    : ''

  useEffect(() => {
    if (!shareUrl) {
      setQrDataUrl('')
      return
    }
    QRCode.toDataURL(shareUrl, { width: 172, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''))
  }, [shareUrl])

  const createFrozen = async () => {
    setCreating(true)
    try {
      const created = await api.createShare(siteId, {
        title: title.trim() || `${siteName} (${dateFrom} ~ ${dateTo})`,
        dateFrom,
        dateTo,
        funnelId: funnelId || undefined,
        includeCohort,
        expiresInDays: Number(expiresInDays) || 14,
        passcode: passcode.trim() || undefined,
      })
      setGrant(created)
      onCreated()
      showToast('success', dict.common.create)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to create share')
    } finally {
      setCreating(false)
    }
  }

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      showToast('success', dict.common.copied)
      setTimeout(() => setCopiedKey(''), 1800)
    } catch {
      showToast('error', 'Copy failed')
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={dict.reports.shareModalTitle}
      description={`${dateFrom} ~ ${dateTo}`}
      closeLabel={dict.common.close}
      footer={
        !grant ? (
          <>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] pa-hover-button"
            >
              {dict.common.cancel}
            </button>
            <button
              type="button"
              disabled={creating}
              onClick={createFrozen}
              className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pa-hover-primary disabled:opacity-60"
            >
              {creating ? dict.common.saving : dict.reports.newShare}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 pointer-coarse:h-10 items-center justify-center rounded-lg bg-[var(--fill-button)] px-3.5 text-xs font-medium text-[var(--text)] pa-hover-button"
          >
            {dict.common.close}
          </button>
        )
      }
    >
      {!grant ? (
        <div className="space-y-3.5">
          <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{dict.reports.kAnonGuarantee}</span>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[var(--text-2)]">Title</span>
            <input
              className="pa-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">{dict.reports.expiryLabel}</span>
              <AppSelect
                value={expiresInDays}
                onValueChange={setExpiresInDays}
                options={[
                  { value: '7', label: '7 days' },
                  { value: '14', label: '14 days' },
                  { value: '30', label: '30 days' },
                  { value: '90', label: '90 days' },
                ]}
              />
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">{dict.reports.passcodeLabel}</span>
              <input
                className="pa-input"
                placeholder="Optional"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
              />
            </label>
          </div>

          {funnels.length > 0 && (
            <div className="space-y-1">
              <span className="text-xs font-medium text-[var(--text-2)]">{dict.reports.includeFunnel}</span>
              <AppSelect
                value={funnelId}
                onValueChange={setFunnelId}
                options={[
                  { value: '', label: 'None' },
                  ...funnels.map((f) => ({ value: f.id, label: f.name })),
                ]}
              />
            </div>
          )}

          <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[var(--text)]">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={includeCohort}
                onChange={(e) => setIncludeCohort(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span className="leading-5">{dict.reports.includeCohort}</span>
          </label>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Dual-Tab segmented control (concentric rounded-[12px] p-0.5 + rounded-[10px]) */}
          <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              {dict.reports.shareTabLink}
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              {dict.reports.shareTabEmbed}
            </button>
          </div>

          {tab === 'link' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input readOnly className="pa-input font-mono text-xs" value={shareUrl} />
                <button
                  type="button"
                  onClick={() => copyText('link', shareUrl)}
                  className="inline-flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pa-hover-primary"
                >
                  {copiedKey === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'link' ? dict.common.copied : dict.common.copy}
                </button>
                <a
                  href={shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--fill-button)] text-[var(--text-2)] pa-hover-button"
                  aria-label="Open"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>

              {qrDataUrl && (
                <div className="flex flex-col items-center gap-2 rounded-xl bg-[var(--block-2)] py-4">
                  <img
                    src={qrDataUrl}
                    alt="Report QR Code"
                    className="h-40 w-40 rounded-lg bg-white p-2"
                  />
                  <span className="text-[11px] text-[var(--text-3)]">
                    {dict.reports.kAnonGuarantee}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <span className="text-xs text-[var(--text-2)]">{dict.reports.embedTheme}</span>
                  <AppSelect
                    value={embedTheme}
                    onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                    options={[
                      { value: 'auto', label: 'Auto' },
                      { value: 'light', label: 'Light' },
                      { value: 'dark', label: 'Dark' },
                    ]}
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-[var(--text-2)]">{dict.reports.embedLang}</span>
                  <AppSelect
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as 'zh' | 'en' | '')}
                    options={[
                      { value: '', label: 'Auto' },
                      { value: 'zh', label: '中文' },
                      { value: 'en', label: 'English' },
                    ]}
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[var(--text)]">
                <span className="flex h-5 items-center">
                  <input
                    type="checkbox"
                    checked={hideHeader}
                    onChange={(e) => setHideHeader(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                </span>
                <span className="leading-5">{dict.reports.embedHideHeader}</span>
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-2)]">HTML iframe</span>
                  <button
                    type="button"
                    onClick={() => copyText('embed', iframeCode)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text-2)] pa-hover-fill"
                  >
                    {copiedKey === 'embed' ? <Check className="h-3.5 w-3.5 text-[var(--primary-text)]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedKey === 'embed' ? dict.common.copied : dict.common.copy}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text)]">
                  {iframeCode}
                </pre>
                <p className="text-[11px] text-[var(--text-3)]">{dict.reports.embedCodeHint}</p>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
