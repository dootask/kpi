import { useState } from 'react'
import { Check, Code2, Copy, ExternalLink, Link2, RefreshCw, ShieldOff } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CenterModal, QrCodeCanvas, StatusPill } from '@/components/CommonUI'
import { issueOrderInviteApi, revokeOrderInviteApi } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import {
  buildPortalIframeCode,
  buildPortalUrl,
  type EmbedTheme,
} from '@/lib/embed'
import { useLocale } from '@/lib/i18n'
import type { OrderRecord } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

export function SharePortalModal({
  open,
  onClose,
  order,
  onOrderUpdated,
}: {
  open: boolean
  onClose: () => void
  order: OrderRecord | null
  onOrderUpdated: (updated: OrderRecord) => void
}) {
  const { locale, t } = useLocale()
  const frozenOrder = useFrozenSnapshot(order, open)
  const [tab, setTab] = useState<'link' | 'embed'>('link')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Embed options
  const [hideHeader, setHideHeader] = useState(false)
  const [embedTheme, setEmbedTheme] = useState<EmbedTheme>('auto')
  const [embedLang, setEmbedLang] = useState<'zh' | 'en' | ''>('')

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://example.com'

  const hasActiveInvite = Boolean(
    frozenOrder?.inviteToken && !frozenOrder?.inviteRevoked,
  )
  const shareUrl = hasActiveInvite
    ? buildPortalUrl(origin, frozenOrder?.inviteToken)
    : buildPortalUrl(origin)

  const iframeCode = buildPortalIframeCode(
    origin,
    hasActiveInvite ? frozenOrder?.inviteToken : undefined,
    { hideHeader, theme: embedTheme, lang: embedLang },
  )

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      void showToast('success', t('已复制到剪贴板', 'Copied to clipboard'))
      setTimeout(() => setCopiedKey(null), 1600)
    } catch {
      void showToast('error', t('复制失败，请手动复制', 'Copy failed'))
    }
  }

  async function handleIssueInvite() {
    if (!frozenOrder) return
    setBusy(true)
    try {
      const updated = await issueOrderInviteApi(frozenOrder.id)
      onOrderUpdated(updated)
      void showToast(
        'success',
        t('已生成新的订单专属自助邀请链接', 'New order invite link issued'),
      )
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  async function handleRevokeInvite() {
    if (!frozenOrder) return
    const ok = await confirmAction({
      title: t('撤销邀请链接', 'Revoke Invite Link'),
      content: t(
        `确定撤销订单 ${frozenOrder.orderNo} 的自助邀请链接吗？撤销后原链接与已建立的邀请会话将立即失效。`,
        `Revoke the self-service invite link for ${frozenOrder.orderNo}? Existing invite sessions will be invalidated immediately.`,
      ),
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      const updated = await revokeOrderInviteApi(frozenOrder.id)
      onOrderUpdated(updated)
      void showToast('success', t('邀请链接已立即撤销', 'Invite link revoked'))
    } catch (err) {
      void showToast('error', String((err as Error).message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <CenterModal
      open={open}
      onClose={onClose}
      title={t('客户自助退换门户 · 分享与嵌入', 'Customer Portal · Share & Embed')}
      subtitle={
        frozenOrder
          ? `${frozenOrder.orderNo} · ${frozenOrder.customerName}`
          : t('通用自助验证入口（订单号 + 独立验证码）', 'General self-service portal (Order # + Verification Code)')
      }
      maxWidthClass="max-w-xl"
    >
      {/* Concentric Segmented Tabs (rounded-[12px] p-0.5 + rounded-[10px] h-[28px]) */}
      <div className="mb-4 inline-flex w-full items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
        <button
          type="button"
          onClick={() => setTab('link')}
          className={`flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
            tab === 'link'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)] hover:text-[var(--text)]'
          }`}
          style={
            tab === 'link' ? { boxShadow: 'var(--segment-shadow)' } : undefined
          }
        >
          <Link2 className="h-3.5 w-3.5" />
          <span>{t('链接与二维码', 'Link & QR Code')}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('embed')}
          className={`flex h-[28px] flex-1 items-center justify-center gap-1.5 rounded-[10px] text-xs font-medium transition-colors ${
            tab === 'embed'
              ? 'bg-[var(--segment)] text-[var(--text)]'
              : 'text-[var(--text-2)] hover:text-[var(--text)]'
          }`}
          style={
            tab === 'embed' ? { boxShadow: 'var(--segment-shadow)' } : undefined
          }
        >
          <Code2 className="h-3.5 w-3.5" />
          <span>{t('嵌入网站', 'Embed Website')}</span>
        </button>
      </div>

      {tab === 'link' ? (
        <div className="space-y-4">
          {frozenOrder ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[var(--text-2)]">
                  {t('专属邀请状态', 'Invite Token Status')}:
                </span>
                {hasActiveInvite ? (
                  <StatusPill tone="primary">
                    {t('已生效', 'Active')}
                  </StatusPill>
                ) : (
                  <StatusPill tone="neutral">
                    {t('已关闭 / 未签发', 'Inactive / Revoked')}
                  </StatusPill>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleIssueInvite()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] rma-hover-fill"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>
                    {hasActiveInvite
                      ? t('重签令牌', 'Rotate Token')
                      : t('签发专属链接', 'Issue Invite')}
                  </span>
                </button>
                {hasActiveInvite ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRevokeInvite()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-2.5 text-xs font-medium text-[var(--danger-text)]"
                  >
                    <ShieldOff className="h-3.5 w-3.5" />
                    <span>{t('立即撤销', 'Revoke')}</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col items-center gap-3 rounded-xl bg-[var(--block-2)] p-4">
            <QrCodeCanvas value={shareUrl} size={168} />
            <p className="text-center text-xs text-[var(--text-3)]">
              {hasActiveInvite
                ? t(
                    '客户扫码或打开专属链接即可直接验证本单并自助提交退换货（仅投影本人订单，不暴露内部备注或他人数据）',
                    'Customers scan or open this link to submit returns for this order only (internal notes and other orders are never exposed).',
                  )
                : t(
                    '通用门户需同时输入「订单号 + 独立验证码」校验身份，严禁仅凭订单号公开查询',
                    'General portal requires both Order # and independent verification code.',
                  )}
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('分享链接', 'Share URL')}
            </label>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={shareUrl}
                className="rma-input flex-1 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => void copyText('url', shareUrl)}
                className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white rma-hover-primary"
              >
                {copiedKey === 'url' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{t('复制', 'Copy')}</span>
              </button>
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 md:h-8 w-10 md:w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] rma-hover-fill hover:text-[var(--text)]"
                title={t('新窗口预览', 'Open in new tab')}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('主题模式', 'Theme')}
              </label>
              <AppSelect
                value={embedTheme}
                onValueChange={(v) => setEmbedTheme(v as EmbedTheme)}
                options={[
                  { value: 'auto', label: t('跟随系统', 'Auto') },
                  { value: 'light', label: t('浅色 Light', 'Light') },
                  { value: 'dark', label: t('深色 Dark', 'Dark') },
                ]}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('显示语言', 'Language')}
              </label>
              <AppSelect
                value={embedLang}
                onValueChange={(v) => setEmbedLang(v as 'zh' | 'en' | '')}
                options={[
                  { value: '', label: t('自动检测', 'Auto') },
                  { value: 'zh', label: '中文 (zh)' },
                  { value: 'en', label: 'English (en)' },
                ]}
              />
            </div>
            <div className="flex items-end">
              <label className="flex h-10 md:h-8 w-full cursor-pointer items-center gap-2 rounded-lg bg-[var(--fill)] px-3 text-xs text-[var(--text)] select-none">
                <input
                  type="checkbox"
                  checked={hideHeader}
                  onChange={(e) => setHideHeader(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand)]"
                />
                <span>{t('隐藏页头', 'Hide Header')}</span>
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--text-2)]">
                {t('iframe 嵌入代码（已同步 color-scheme 与透明画布）', 'iframe Embed Code (transparent + color-scheme synced)')}
              </label>
              <button
                type="button"
                onClick={() => void copyText('iframe', iframeCode)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary-text)] hover:opacity-80"
              >
                {copiedKey === 'iframe' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{t('一键复制', 'Copy Snippet')}</span>
              </button>
            </div>
            <textarea
              readOnly
              rows={4}
              value={iframeCode}
              className="rma-textarea font-mono text-xs"
            />
          </div>

          <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs text-[var(--text-2)]">
            <p className="font-medium text-[var(--text)]">
              {t('自动高度同步事件', 'Auto-Height Resize Protocol')}
            </p>
            <p className="mt-1 leading-relaxed text-[var(--text-3)]">
              {locale === 'zh'
                ? '嵌入页内置 ResizeObserver，在首帧及高度变化时向父页面发送 { type: "dootask:returns:resize", height }，父页面校验 event.origin 与 event.source 后即可同步 iframe 高度。'
                : 'Embedded portal automatically emits { type: "dootask:returns:resize", height } via postMessage on mount and resize.'}
            </p>
          </div>
        </div>
      )}
    </CenterModal>
  )
}
