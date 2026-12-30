import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Code2, Copy, Link2, QrCode, RefreshCw, ShieldOff } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { ModalShell, StatusPill } from '@/components/CommonUI'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import {
  buildEmbedIframeCode,
  buildPublicPodUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { ShareGrant } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export function SharePodModal({
  open,
  stopId,
  stopNo,
  customerName,
  onClose,
}: {
  open: boolean
  stopId: string | null
  stopNo: string
  customerName: string
  onClose: () => void
}) {
  const { locale, L } = useLocale()
  const activeStop = useFrozenSnapshot(
    stopId ? { stopId, stopNo, customerName } : null,
    open,
  )
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [shares, setShares] = useState<Array<ShareGrant>>([])
  const [latestToken, setLatestToken] = useState('')
  const [latestVerifyCode, setLatestVerifyCode] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [ttlHours, setTtlHours] = useState('24')
  const [customCode, setCustomCode] = useState('')
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('light')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en'>(locale)
  const [hideHeader, setHideHeader] = useState(true)
  const [busy, setBusy] = useState(false)
  const [copiedKey, setCopiedKey] = useState('')

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://example.com'

  async function loadShares(sid: string) {
    try {
      const res = await api.listShares(sid)
      setShares(res.shares)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!open || !stopId) return
    setLatestToken('')
    setQrDataUrl('')
    setEmbedLang(locale)
    void loadShares(stopId)
  }, [open, stopId, locale])

  const publicUrl = latestToken
    ? buildPublicPodUrl(origin, latestToken, { theme: embedTheme, lang: embedLang })
    : ''
  const embedCode = latestToken
    ? buildEmbedIframeCode(origin, latestToken, {
        hideHeader,
        theme: embedTheme,
        lang: embedLang,
      })
    : ''

  useEffect(() => {
    if (!publicUrl) {
      setQrDataUrl('')
      return
    }
    QRCode.toDataURL(publicUrl, { width: 200, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''))
  }, [publicUrl])

  async function handleGenerate() {
    if (!activeStop) return
    setBusy(true)
    try {
      const res = await api.createShare(activeStop.stopId, {
        ttlHours: Number(ttlHours) || 24,
        maxUses: 20,
        verifyCode: customCode.trim(),
      })
      setLatestToken(res.token)
      setLatestVerifyCode(res.share.verifyCode)
      await loadShares(activeStop.stopId)
      await showToast(
        'success',
        L('已签发单站限时客户二维码与链接', 'Issued time-limited single-stop QR & link'),
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleRevoke(share: ShareGrant) {
    if (!activeStop) return
    const ok = await confirmAction({
      title: L('撤销客户访问令牌', 'Revoke Customer Share Token'),
      content: L(
        `撤销令牌 ${share.tokenPreview} 后，原二维码与嵌入页将立即失效并显示统一中性失效提示，确认继续？`,
        `Revoking ${share.tokenPreview} immediately invalidates the QR code and embedded view with a neutral notice. Continue?`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.revokeShare(share.id)
      setLatestToken('')
      setQrDataUrl('')
      await loadShares(activeStop.stopId)
      await showToast(
        'success',
        L('分享令牌已撤销，外部链接立即失效', 'Share token revoked'),
      )
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(''), 1500)
      await showToast('success', L('已复制到剪贴板', 'Copied to clipboard'))
    } catch {
      await showToast('warning', L('请手动全选复制', 'Please copy manually'))
    }
  }

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={`${L('客户专属签收与回单通道', 'Customer POD & Sign-off Portal')} · ${activeStop?.stopNo ?? ''}`}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4 pb-2">
        <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
          <div className="font-medium text-[var(--text)]">
            {activeStop?.customerName}
          </div>
          <p className="mt-1">
            {L(
              '该通道严格隔离为单站投影，外部客户仅可见本站进度与商品明细，绝不泄露同线路其他站点或内部备注；签收需核验验证码。',
              'Strictly isolated to this single stop. Customers only see their own delivery progress and items—never sibling stops or internal notes. Signing requires a verification code.',
            )}
          </p>
        </div>

        {/* Dual-Tab Switcher per UI_GUIDELINES.md §7 */}
        <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
          <button
            type="button"
            onClick={() => setTab('link')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              tab === 'link'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{L('链接与二维码', 'Link & QR')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('embed')}
            className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              tab === 'embed'
                ? 'bg-[var(--segment)] text-[var(--text)]'
                : 'text-[var(--text-2)]'
            }`}
            style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>{L('嵌入网站', 'Embed')}</span>
          </button>
        </div>

        {/* Issue Controls */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {L('有效期', 'Expires In')}
            </label>
            <AppSelect
              value={ttlHours}
              onValueChange={setTtlHours}
              options={[
                { value: '4', label: L('4 小时', '4 Hours') },
                { value: '24', label: L('24 小时', '24 Hours') },
                { value: '72', label: L('3 天', '3 Days') },
                { value: '168', label: L('7 天', '7 Days') },
              ]}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-2)]">
              {L('签收核验码（留空取手机后4位）', 'Verify Code (default last 4 phone digits)')}
            </label>
            <input
              value={customCode}
              onChange={(e) => setCustomCode(e.target.value)}
              placeholder={L('例如 8001', 'e.g. 8001')}
              className="del-input"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGenerate()}
              className="inline-flex h-10 md:h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white del-hover-primary disabled:opacity-50"
            >
              {busy ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <QrCode className="h-3.5 w-3.5" />
              )}
              <span>{L('签发新限时码', 'Generate Token')}</span>
            </button>
          </div>
        </div>

        {tab === 'link' ? (
          latestToken ? (
            <div className="flex flex-col items-center gap-3 rounded-xl bg-[var(--block-2)] p-4 sm:flex-row">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Customer POD QR"
                  className="h-36 w-36 shrink-0 rounded-xl bg-white p-1.5"
                />
              ) : null}
              <div className="min-w-0 flex-1 space-y-2 w-full">
                <div className="text-xs font-medium text-[var(--text)]">
                  {L('客户签收核验码：', 'Verification Code: ')}
                  <span className="ml-1 rounded bg-[var(--primary-soft)] px-2 py-0.5 font-mono text-[var(--primary-text)]">
                    {latestVerifyCode}
                  </span>
                </div>
                <div className="rounded-lg bg-[var(--fill)] p-2 font-mono text-[11px] break-all text-[var(--text-2)]">
                  {publicUrl}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText('url', publicUrl)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white del-hover-primary"
                  >
                    {copiedKey === 'url' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{L('复制链接', 'Copy Link')}</span>
                  </button>
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                  >
                    {L('新窗口预览', 'Open Preview')}
                  </a>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-[var(--block-2)] p-4 text-center text-xs text-[var(--text-3)]">
              {L(
                '点击上方「签发新限时码」生成高熵随机客户二维码（服务端仅存 SHA-256 摘要，不留明文）',
                'Click "Generate Token" above to create a high-entropy QR link (server stores SHA-256 digest only).',
              )}
            </div>
          )
        ) : (
          <div className="space-y-3 rounded-xl bg-[var(--block-2)] p-4">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {L('主题', 'Theme')}
                </label>
                <AppSelect
                  value={embedTheme}
                  onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                  options={[
                    { value: 'light', label: L('浅色 Light', 'Light') },
                    { value: 'dark', label: L('深色 Dark', 'Dark') },
                    { value: 'auto', label: L('跟随系统', 'Auto') },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">
                  {L('语言', 'Language')}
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
              <div className="flex items-end">
                <label className="flex h-10 md:h-8 cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={hideHeader}
                    onChange={(e) => setHideHeader(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>{L('隐藏顶栏', 'Hide Header')}</span>
                </label>
              </div>
            </div>
            {latestToken ? (
              <>
                <pre className="overflow-x-auto rounded-lg bg-[var(--fill)] p-2.5 font-mono text-[11px] whitespace-pre-wrap break-all text-[var(--text)]">
                  {embedCode}
                </pre>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-3)]">
                    {L(
                      '支持 postMessage 自动高度同步：dootask:delivery:resize',
                      'Auto-height postMessage: dootask:delivery:resize',
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('iframe', embedCode)}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white del-hover-primary"
                  >
                    {copiedKey === 'iframe' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{L('复制 iframe 代码', 'Copy Embed Code')}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="text-center text-xs text-[var(--text-3)]">
                {L(
                  '请先签发限时令牌以生成嵌入式 iframe 代码',
                  'Generate a token first to get the iframe embed snippet.',
                )}
              </div>
            )}
          </div>
        )}

        {/* Active & Revoked Token List */}
        {shares.length > 0 ? (
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-2)]">
              {L(`已签发令牌记录（${shares.length}）`, `Issued Tokens (${shares.length})`)}
            </div>
            <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
              {shares.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[var(--text)]">
                        {s.tokenPreview}
                      </span>
                      <StatusPill tone={s.isRevoked ? 'danger' : 'primary'}>
                        {s.isRevoked ? L('已撤销', 'Revoked') : L('有效', 'Active')}
                      </StatusPill>
                      <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                        {L('使用', 'Uses')} {s.usedCount}/{s.maxUses}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                      {L('核验码', 'Code')} {s.verifyCode} · {L('到期', 'Expires')}{' '}
                      {s.expiresAt.slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                  {!s.isRevoked ? (
                    <button
                      type="button"
                      onClick={() => void handleRevoke(s)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      <span>{L('撤销', 'Revoke')}</span>
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </ModalShell>
  )
}
