import { useEffect, useState } from 'react'
import { Check, Code2, Copy, Link2, ShieldOff } from 'lucide-react'
import QRCode from 'qrcode'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Project, ReviewRound, ShareLink } from '@/lib/types'

export interface ShareDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  project: Project
  round: ReviewRound
}

export function ShareDrawer({
  open,
  onOpenChange,
  project,
  round,
}: ShareDrawerProps) {
  const { t, locale } = useI18n()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [links, setLinks] = useState<ShareLink[]>([])
  const [freshLink, setFreshLink] = useState<ShareLink | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [label, setLabel] = useState(`${round.name} · External`)
  const [allowComment, setAllowComment] = useState(true)
  const [allowDownload, setAllowDownload] = useState(false)
  const [singleUse, setSingleUse] = useState(false)
  const [passcode, setPasscode] = useState('')
  const [expiresHours, setExpiresHours] = useState(72)
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>('light')
  const [hideHeader, setHideHeader] = useState(true)
  const [creating, setCreating] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const loadLinks = async () => {
    try {
      const res = await api.listShareLinks(project.id, round.id)
      setLinks(res.share_links)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!open) return
    void loadLinks()
  }, [open, round.id])

  const fullShareUrl = freshLink?.share_path
    ? `${window.location.origin}${freshLink.share_path}`
    : ''

  useEffect(() => {
    if (!fullShareUrl) {
      setQrDataUrl('')
      return
    }
    void QRCode.toDataURL(fullShareUrl, { width: 180, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''))
  }, [fullShareUrl])

  const embedSrc = fullShareUrl
    ? `${fullShareUrl}?embed=1${hideHeader ? '&hideHeader=1' : ''}&theme=${embedTheme}&lang=${locale}`
    : ''

  const embedCode = embedSrc
    ? `<iframe src="${embedSrc}" width="100%" height="680" style="border:0;border-radius:12px;color-scheme:${embedTheme};background:transparent;" allow="fullscreen"></iframe>`
    : ''

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      await showToast('success', t('copied'))
      setTimeout(() => setCopiedKey(null), 1800)
    } catch {
      await showToast('error', t('clipboardUnavailable'))
    }
  }

  const handleGenerate = async () => {
    setCreating(true)
    try {
      const res = await api.createShareLink({
        round_id: round.id,
        label: label.trim() || round.name,
        allow_comment: allowComment,
        allow_download:
          project.download_policy === 'all_reviewers' ? allowDownload : false,
        single_use: singleUse,
        passcode: passcode.trim(),
        expires_in_hours: expiresHours,
      })
      setFreshLink(res.share_link)
      await loadLinks()
      await showToast('success', t('generateLink'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setCreating(false)
    }
  }

  const handleRevoke = async (item: ShareLink) => {
    const ok = await confirmAction({
      title: t('revoke'),
      content: t('revokeConfirmDesc'),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.revokeShareLink(item.id)
      if (freshLink?.id === item.id) setFreshLink(null)
      await loadLinks()
      await showToast('success', t('revoked'))
    } catch (err) {
      await showToast('error', err instanceof Error ? err.message : 'Revoke failed')
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('shareGovernance')}
      description={`${round.code} · v${round.version_num}`}
    >
      <div className="space-y-5">
        {/* Dual-Tab Share Mode (UI_GUIDELINES §7) */}
        <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
              tab === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" />
            {t('tabLinkQr')}
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
              tab === 'embed'
                ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                : 'text-[var(--text-2)]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            {t('tabEmbed')}
          </button>
        </div>

        {/* Create New Share Link Controls */}
        <div className="space-y-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('shareLinkLabel')}
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="pf-input"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('expiresHours')}
              </label>
              <input
                type="number"
                min={0}
                value={expiresHours}
                onChange={(e) => setExpiresHours(Number(e.target.value) || 0)}
                className="pf-input tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {t('passcodeOptional')}
              </label>
              <input
                type="text"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={t('optionalPlaceholder')}
                className="pf-input"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1 text-xs">
            <label className="flex items-start gap-2 cursor-pointer">
              <span className="flex h-5 items-center">
                <input
                  type="checkbox"
                  checked={allowComment}
                  onChange={(e) => setAllowComment(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
              </span>
              <span className="leading-5 text-[var(--text)]">{t('allowComment')}</span>
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <span className="flex h-5 items-center">
                <input
                  type="checkbox"
                  disabled={project.download_policy !== 'all_reviewers'}
                  checked={
                    project.download_policy === 'all_reviewers' && allowDownload
                  }
                  onChange={(e) => setAllowDownload(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
              </span>
              <span className="leading-5 text-[var(--text)]">
                {t('allowDownload')}
              </span>
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <span className="flex h-5 items-center">
                <input
                  type="checkbox"
                  checked={singleUse}
                  onChange={(e) => setSingleUse(e.target.checked)}
                  className="accent-[var(--brand)]"
                />
              </span>
              <span className="leading-5 text-[var(--text)]">{t('singleUse')}</span>
            </label>
          </div>

          <button
            type="button"
            disabled={creating}
            onClick={handleGenerate}
            className="inline-flex h-10 md:h-8 pointer-coarse:h-10 w-full items-center justify-center rounded-lg bg-[var(--brand)] px-4 text-[13px] font-medium text-white pf-hover-primary disabled:opacity-50"
          >
            {t('generateLink')}
          </button>
        </div>

        {/* Newly Generated Link / QR / Embed Preview */}
        {freshLink && fullShareUrl && (
          <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
            {tab === 'link' ? (
              <>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={fullShareUrl}
                    className="pf-input font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void copyText('url', fullShareUrl)}
                    className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pf-hover-primary"
                  >
                    {copiedKey === 'url' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {t('copy')}
                  </button>
                </div>
                {qrDataUrl && (
                  <div className="flex justify-center pt-1">
                    <img
                      src={qrDataUrl}
                      alt="QR Code"
                      className="h-40 w-40 rounded-xl bg-white p-2 shadow-sm"
                    />
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <AppSelect
                    value={embedTheme}
                    onValueChange={(v) => setEmbedTheme(v as 'light' | 'dark')}
                    options={[
                      { value: 'light', label: t('themeLight') },
                      { value: 'dark', label: t('themeDark') },
                    ]}
                  />
                  <label className="flex items-center gap-2 text-xs text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={hideHeader}
                      onChange={(e) => setHideHeader(e.target.checked)}
                      className="accent-[var(--brand)]"
                    />
                    <span>{t('hideHeaderLabel')}</span>
                  </label>
                </div>
                <textarea
                  readOnly
                  value={embedCode}
                  rows={4}
                  className="pf-textarea font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => void copyText('embed', embedCode)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pf-hover-primary"
                >
                  {copiedKey === 'embed' ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {t('copy')} iframe
                </button>
              </>
            )}
          </div>
        )}

        {/* Active / Revoked Share Links Audit Table */}
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-[var(--text-2)]">
            {t('issuedLinks')} ({links.length})
          </h4>
          {links.length === 0 ? (
            <p className="text-xs text-[var(--text-3)]">{t('noIssuedLinks')}</p>
          ) : (
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {links.map((lk) => {
                const isRevoked = Boolean(lk.revoked_at)
                return (
                  <div
                    key={lk.id}
                    className="flex items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-[var(--text)]">
                          {lk.label || lk.token_prefix}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                            isRevoked
                              ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                              : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          }`}
                        >
                          {isRevoked ? t('revoked') : t('active')}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                        {lk.token_prefix}… · {t('usesLabel')}: {lk.use_count}
                        {lk.single_use ? ` (${t('singleUseShort')})` : ''}
                        {lk.expires_at ? ` · ${t('expiresShort')} ${lk.expires_at.slice(0, 10)}` : ''}
                      </p>
                    </div>
                    {!isRevoked && (
                      <button
                        type="button"
                        onClick={() => void handleRevoke(lk)}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[var(--danger-text)] hover:bg-[var(--danger-soft)]"
                      >
                        <ShieldOff className="h-3.5 w-3.5" />
                        {t('revoke')}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  )
}
