import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, Link2, Code2, X } from 'lucide-react'
import { QrCodeBox } from '@/components/QrCodeBox'
import { useBackLayer } from '@/lib/back-intercept'
import { useHost, showToast } from '@/lib/dootask'
import { useLocale, useT } from '@/lib/i18n'
import { useAnimatedPresence, useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { PickupGrant } from '@/lib/types'

/**
 * Dual-tab share modal per UI_GUIDELINES.md §7 (Link & QR / Embed Code).
 * Invited voucher link only exposes site + masked parcel number.
 */
export function ShareGrantModal({
  open,
  grant,
  onOpenChange,
}: {
  open: boolean
  grant: PickupGrant | null
  onOpenChange: (open: boolean) => void
}) {
  const t = useT()
  const locale = useLocale()
  const { theme } = useHost()
  const { rendered, state } = useAnimatedPresence(open, 180)
  const snap = useFrozenSnapshot(grant, open)
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [copied, setCopied] = useState(false)

  const close = () => onOpenChange(false)
  useBackLayer(open, close)

  if (!rendered || !snap || typeof document === 'undefined') return null

  const origin = window.location.origin
  const voucherUrl = `${origin}/apps/mailroom/?voucher=${encodeURIComponent(snap.share_token)}&theme=${theme}&lang=${locale}`
  const embedSelfUrl = `${origin}/apps/mailroom/?embed=1&hideHeader=1&theme=${theme}&lang=${locale}`
  const iframeSnippet = `<iframe src="${embedSelfUrl}" style="width:100%;min-height:460px;border:0;color-scheme:${theme}" allow="camera"></iframe>`

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      void showToast('success', t('已复制到剪贴板', 'Copied to clipboard'))
      setTimeout(() => setCopied(false), 1800)
    } catch {
      void showToast('error', t('复制失败，请手动选中复制', 'Copy failed'))
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)]">
      <div
        data-state={state}
        onClick={close}
        className="mr-backdrop fixed inset-0 bg-[var(--mask)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className="mr-modal-panel relative z-10 flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--block)] text-[var(--text)]"
        style={{ boxShadow: 'var(--overlay-shadow)' }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--separator)] px-4 py-3">
          <h3 className="text-[15px] font-semibold">
            {t('代领凭据与嵌入分享', 'Proxy Voucher & Embed')}
          </h3>
          <button
            type="button"
            onClick={close}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] mr-hover-fill"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <div className="inline-flex w-full rounded-[12px] bg-[var(--fill)] p-0.5">
            <button
              type="button"
              onClick={() => setTab('link')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'link'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Link2 className="size-3.5" />
              <span>{t('代领链接与二维码', 'Voucher Link & QR')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('embed')}
              className={`inline-flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
                tab === 'embed'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Code2 className="size-3.5" />
              <span>{t('自助台嵌入', 'Self-Service Embed')}</span>
            </button>
          </div>

          {tab === 'link' ? (
            <div className="space-y-3 text-center">
              <p className="text-xs text-[var(--text-2)]">
                {t(
                  '受邀代领凭据页仅展示站点名称、遮蔽件号与一次性短码，绝不暴露部门或完整运单。',
                  'The invited voucher page shows only site name, masked parcel number, and the one-time short code.',
                )}
              </p>
              <div className="flex justify-center">
                <QrCodeBox value={voucherUrl} size={156} />
              </div>
              <div className="rounded-xl bg-[var(--fill)] px-3 py-2.5">
                <div className="text-[11px] text-[var(--text-3)]">
                  {t('一次性代领短码', 'One-Time Proxy Code')}
                </div>
                <div className="mt-0.5 font-mono text-xl font-bold tracking-[0.2em] text-[var(--primary-text)]">
                  {snap.short_code}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={voucherUrl}
                  className="mr-input flex-1 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => copyText(voucherUrl)}
                  className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white mr-hover-primary"
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  <span>{t('复制链接', 'Copy')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-2)]">
                {t(
                  '可将「我的包裹」登录自助台以透明紧凑 iframe 嵌入内部门户（仅限已登录成员查看本人包裹，不开放公共包裹列表）。',
                  'Embed the authenticated self-service parcel desk into internal portals. Public parcel lists are never exposed.',
                )}
              </p>
              <textarea
                readOnly
                value={iframeSnippet}
                className="mr-textarea font-mono text-xs"
                rows={4}
              />
              <button
                type="button"
                onClick={() => copyText(iframeSnippet)}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white mr-hover-primary"
              >
                <Copy className="size-3.5" />
                <span>{t('复制嵌入代码', 'Copy Embed Code')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
