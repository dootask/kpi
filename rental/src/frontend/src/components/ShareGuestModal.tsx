import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Code2, Copy, Link2, Plus, ShieldOff } from 'lucide-react'
import { api } from '@/lib/api'
import { hostConfirm, hostToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Depot, ShareGrant } from '@/lib/types'
import { AppSelect } from './AppSelect'
import { CenterModal, PrimaryButton, SecondaryButton, StatusPill } from './CommonUI'

export function ShareGuestModal({
  open,
  onClose,
  depots,
  initialBookingId = '',
  initialLabel = '',
}: {
  open: boolean
  onClose: () => void
  depots: Depot[]
  initialBookingId?: string
  initialLabel?: string
}) {
  const { lang } = useI18n()
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [grants, setGrants] = useState<ShareGrant[]>([])
  const [depotId, setDepotId] = useState('')
  const [label, setLabel] = useState(initialLabel || (lang === 'zh' ? '外客预约门户' : 'Guest Rental Portal'))
  const [passcode, setPasscode] = useState('')
  const [expiresHours, setExpiresHours] = useState('168')
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>('light')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en'>(lang)
  const [hideHeader, setHideHeader] = useState(true)
  const [latestToken, setLatestToken] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [busy, setBusy] = useState(false)

  const loadGrants = async () => {
    try {
      const res = await api.getShareGrants()
      setGrants(res.grants || [])
    } catch {
      // Ignore
    }
  }

  useEffect(() => {
    if (!open) return
    setLabel(initialLabel || (lang === 'zh' ? '外客预约门户' : 'Guest Rental Portal'))
    loadGrants()
  }, [open, initialLabel, lang])

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const paramKey = initialBookingId ? 'guest' : 'portal'
  const shareUrl = latestToken
    ? `${origin}/apps/rental/?${paramKey}=${encodeURIComponent(latestToken)}&theme=${embedTheme}&lang=${embedLang}`
    : ''
  const embedUrl = latestToken
    ? `${origin}/apps/rental/?${paramKey}=${encodeURIComponent(latestToken)}&embed=1${hideHeader ? '&hideHeader=1' : ''}&theme=${embedTheme}&lang=${embedLang}`
    : ''
  const iframeCode = embedUrl
    ? `<iframe src="${embedUrl}" width="100%" height="680" frameborder="0" style="border:0;background:transparent;color-scheme:${embedTheme};" allowtransparency="true"></iframe>`
    : ''

  useEffect(() => {
    if (!shareUrl) {
      setQrDataUrl('')
      return
    }
    QRCode.toDataURL(shareUrl, { width: 180, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''))
  }, [shareUrl])

  const handleCreate = async () => {
    setBusy(true)
    try {
      const res = await api.createShareGrant({
        grantType: initialBookingId ? 'guest_booking' : 'guest_portal',
        depotId,
        bookingId: initialBookingId,
        label,
        passcode,
        expiresHours: Number(expiresHours) || 168,
      })
      setLatestToken(res.token)
      await loadGrants()
      await hostToast('success', lang === 'zh' ? '外客访问凭证已签发' : 'Guest link created')
    } catch (err) {
      await hostToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleRevoke = async (g: ShareGrant) => {
    const ok = await hostConfirm({
      title: lang === 'zh' ? '撤销外客链接' : 'Revoke Guest Link',
      content:
        lang === 'zh'
          ? `确认撤销「${g.label}」？撤销后外部页面将立即失效且无法重放。`
          : `Revoke "${g.label}"? External access will stop immediately.`,
    })
    if (!ok) return
    try {
      await api.revokeShareGrant(g.id)
      await loadGrants()
      await hostToast('success', lang === 'zh' ? '已撤销访问凭证' : 'Access revoked')
    } catch (err) {
      await hostToast('error', (err as Error).message)
    }
  }

  const copyText = async (txt: string) => {
    if (!txt) return
    try {
      await navigator.clipboard.writeText(txt)
      await hostToast('success', lang === 'zh' ? '已复制到剪贴板' : 'Copied')
    } catch {
      await hostToast('info', txt)
    }
  }

  return (
    <CenterModal
      open={open}
      onClose={onClose}
      title={lang === 'zh' ? '外客访问与网页嵌入' : 'Guest Portal & Embed'}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4 pb-2">
        <p className="rounded-xl bg-[var(--fill)] px-3 py-2 text-xs text-[var(--text-2)]">
          {lang === 'zh'
            ? '外客门户严格脱敏：仅展示开放外租的品类可借数量与计价规则，不泄露任何内部人员日程、单号或内部备注。'
            : 'Guest projection is strictly redacted: only external-enabled category availability & pricing are exposed; zero internal schedules or remarks are visible.'}
        </p>

        {/* Dual Tab Switch (UI_GUIDELINES §7) */}
        <div className="inline-flex h-8 items-center rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              tab === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Link2 className="h-3.5 w-3.5" />
            {lang === 'zh' ? '链接与二维码' : 'Link & QR'}
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              tab === 'embed'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Code2 className="h-3.5 w-3.5" />
            {lang === 'zh' ? '嵌入网站' : 'Embed Website'}
          </button>
        </div>

        {/* Grant Creator */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {lang === 'zh' ? '标签名称' : 'Label'}
            </label>
            <input
              className="rn-input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {lang === 'zh' ? '限定库点' : 'Depot Scope'}
            </label>
            <AppSelect
              value={depotId}
              onValueChange={setDepotId}
              options={[
                { value: '', label: lang === 'zh' ? '全部开放外租库点' : 'All External Depots' },
                ...depots.map((d) => ({ value: d.id, label: d.name })),
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {lang === 'zh' ? '访问口令（可选）' : 'Passcode (Optional)'}
            </label>
            <input
              className="rn-input"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={lang === 'zh' ? '留空则无需口令' : 'Leave empty for none'}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {lang === 'zh' ? '有效期（小时）' : 'Expires (Hours)'}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                className="rn-input"
                value={expiresHours}
                onChange={(e) => setExpiresHours(e.target.value)}
              />
              <PrimaryButton onClick={handleCreate} disabled={busy}>
                <Plus className="h-3.5 w-3.5" />
                {lang === 'zh' ? '签发' : 'Issue'}
              </PrimaryButton>
            </div>
          </div>
        </div>

        {latestToken ? (
          tab === 'link' ? (
            <div className="flex flex-col items-center gap-3 rounded-xl bg-[var(--block-2)] p-3 sm:flex-row">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Guest QR"
                  className="h-28 w-28 shrink-0 rounded-lg bg-white p-1.5"
                />
              ) : null}
              <div className="min-w-0 flex-1 space-y-2">
                <div className="text-xs font-medium text-[var(--primary-text)]">
                  {lang === 'zh' ? '新凭证仅展示一次，请妥善保存：' : 'Token shown once:'}
                </div>
                <div className="break-all rounded-lg bg-[var(--fill)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text)]">
                  {shareUrl}
                </div>
                <SecondaryButton size="sm" onClick={() => copyText(shareUrl)}>
                  <Copy className="h-3.5 w-3.5" />
                  {lang === 'zh' ? '复制链接' : 'Copy Link'}
                </SecondaryButton>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5">
                  <span className="text-[var(--text-2)]">{lang === 'zh' ? '主题' : 'Theme'}</span>
                  <AppSelect
                    variant="pill"
                    value={embedTheme}
                    onValueChange={(v) => setEmbedTheme(v as 'light' | 'dark')}
                    options={[
                      { value: 'light', label: 'Light' },
                      { value: 'dark', label: 'Dark' },
                    ]}
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span className="text-[var(--text-2)]">{lang === 'zh' ? '语言' : 'Lang'}</span>
                  <AppSelect
                    variant="pill"
                    value={embedLang}
                    onValueChange={(v) => setEmbedLang(v as 'zh' | 'en')}
                    options={[
                      { value: 'zh', label: '中文' },
                      { value: 'en', label: 'English' },
                    ]}
                  />
                </label>
                <label className="flex items-center gap-1.5 text-[var(--text-2)]">
                  <input
                    type="checkbox"
                    checked={hideHeader}
                    onChange={(e) => setHideHeader(e.target.checked)}
                    className="accent-[var(--brand)]"
                  />
                  hideHeader=1
                </label>
              </div>
              <pre className="overflow-x-auto rounded-lg bg-[var(--fill)] p-2.5 font-mono text-[11px] text-[var(--text)]">
                {iframeCode}
              </pre>
              <SecondaryButton size="sm" onClick={() => copyText(iframeCode)}>
                <Copy className="h-3.5 w-3.5" />
                {lang === 'zh' ? '复制嵌入代码' : 'Copy Embed Code'}
              </SecondaryButton>
            </div>
          )
        ) : null}

        {/* Existing grants */}
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[var(--text-2)]">
            {lang === 'zh' ? '已签发凭证列表' : 'Issued Grants'} ({grants.length})
          </div>
          <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
            {grants.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-[var(--text-3)]">
                {lang === 'zh' ? '尚未签发外客访问凭证' : 'No guest grants yet'}
              </div>
            ) : (
              grants.slice(0, 8).map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium text-[var(--text)]">
                        {g.label}
                      </span>
                      <StatusPill
                        label={
                          g.revoked
                            ? lang === 'zh'
                              ? '已撤销'
                              : 'Revoked'
                            : lang === 'zh'
                              ? '生效中'
                              : 'Active'
                        }
                        tone={g.revoked ? 'danger' : 'success'}
                      />
                    </div>
                    <div className="text-[11px] text-[var(--text-3)]">
                      {g.grantType} · {g.expiresAtIso ? g.expiresAtIso.slice(0, 16).replace('T', ' ') : '—'}
                    </div>
                  </div>
                  {!g.revoked ? (
                    <SecondaryButton
                      size="sm"
                      danger
                      onClick={() => handleRevoke(g)}
                    >
                      <ShieldOff className="h-3 w-3" />
                      {lang === 'zh' ? '撤销' : 'Revoke'}
                    </SecondaryButton>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </CenterModal>
  )
}
