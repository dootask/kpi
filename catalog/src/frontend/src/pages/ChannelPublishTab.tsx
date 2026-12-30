import { useState } from 'react'
import {
  CheckCircle2,
  Download,
  FileCheck2,
  Plus,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import { StatusBadge } from '@/components/StatusBadge'
import { api, fetchAuthorizedBlobUrl } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ChannelExport, ChannelRuleVersion, ProductShare } from '@/lib/types'

export function ChannelPublishTab({
  rules,
  exportsList,
  shares,
  onNewRule,
  onOpenExport,
  onOpenShare,
  onChanged,
}: {
  rules: ChannelRuleVersion[]
  exportsList: ChannelExport[]
  shares: ProductShare[]
  onNewRule: () => void
  onOpenExport: (productId?: string, skuFilter?: string[]) => void
  onOpenShare: (share: ProductShare) => void
  onChanged: () => void
}) {
  const { t, locale } = useI18n()
  const [receiptExport, setReceiptExport] = useState<ChannelExport | null>(null)
  const [receiptBatch, setReceiptBatch] = useState('')
  const [receiptStatus, setReceiptStatus] = useState<'accepted' | 'partial' | 'rejected'>('accepted')
  const [rejectedSkus, setRejectedSkus] = useState('')
  const [receiptReason, setReceiptReason] = useState('')
  const [busy, setBusy] = useState(false)

  const handlePublishRule = async (r: ChannelRuleVersion) => {
    const ok = await confirmAction({
      title: t('publishRule'),
      content: locale === 'zh'
        ? `冻结并发布渠道规则 ${r.channel_name} v${r.version_no}？旧生效版本将自动标记为 superseded。`
        : `Freeze and publish ${r.channel_name} v${r.version_no}?`,
    })
    if (!ok) return
    try {
      await api.publishChannelRule(r.id)
      void showToast('success', locale === 'zh' ? '渠道规则已发布' : 'Channel rule published')
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    }
  }

  const handleDownload = async (exp: ChannelExport) => {
    if (!exp.download_url) return
    try {
      const url = await fetchAuthorizedBlobUrl(exp.download_url)
      const a = document.createElement('a')
      a.href = url
      a.download = `${exp.product_code || 'catalog'}_${exp.channel_code}.${exp.format}`
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Download failed')
    }
  }

  const handleSaveReceipt = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!receiptExport || !receiptBatch.trim()) return
    setBusy(true)
    try {
      await api.recordReceipt(receiptExport.id, {
        external_batch: receiptBatch.trim(),
        status: receiptStatus,
        accepted_skus: [],
        rejected_skus: rejectedSkus.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean),
        reason: receiptReason.trim(),
      })
      void showToast('success', locale === 'zh' ? '已登记平台回执' : 'Platform receipt recorded')
      setReceiptExport(null)
      setReceiptBatch('')
      setRejectedSkus('')
      setReceiptReason('')
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleRevokeShare = async (sh: ProductShare) => {
    const ok = await confirmAction({
      title: t('revokeShare'),
      content: locale === 'zh'
        ? `确认立即撤销公开页“${sh.title}”？撤链后新访问与已打开页面的再次取图将立即被拒绝。`
        : `Immediately revoke "${sh.title}"? Subsequent page and image loads will fail immediately.`,
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.revokeShare(sh.id)
      void showToast('success', locale === 'zh' ? '公开链接已立即撤销' : 'Share revoked')
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Revoke failed')
    }
  }

  const platformStatusLabel = (st: string) => {
    switch (st) {
      case 'accepted':
        return { text: t('accepted'), tone: 'primary' as const }
      case 'partial':
        return { text: t('partialRejected'), tone: 'warning' as const }
      case 'rejected':
        return { text: t('rejected'), tone: 'danger' as const }
      default:
        return { text: t('pendingReceipt'), tone: 'info' as const }
    }
  }

  return (
    <div className="space-y-5">
      {/* Section 1: Channel Rules */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text)]">
            {locale === 'zh' ? '版本化渠道规则' : 'Versioned Channel Rules'}
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onNewRule}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] cat-hover-block"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('newRule')}</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenExport()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cat-hover-primary"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('exportPkg')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {rules.map((r) => (
            <div key={r.id} className="cat-card-hover rounded-2xl bg-[var(--block)] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[var(--text)]">{r.channel_name}</span>
                  <span className="font-mono text-xs text-[var(--text-3)]">
                    {r.channel_code} v{r.version_no}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge tone={r.status === 'published' ? 'primary' : 'neutral'}>
                    {r.status}
                  </StatusBadge>
                  {r.status === 'draft' && (
                    <button
                      type="button"
                      onClick={() => void handlePublishRule(r)}
                      className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white"
                    >
                      {t('publishRule')}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs text-[var(--text-2)]">
                <StatusBadge tone="neutral">
                  Locales: {(r.schema.required_locales || []).join(', ') || 'any'}
                </StatusBadge>
                <StatusBadge tone="neutral">
                  SKU Fields: {(r.schema.required_sku_fields || []).join(', ') || 'none'}
                </StatusBadge>
                {r.schema.require_primary_image && (
                  <StatusBadge tone="info">
                    Primary Img ≥{r.schema.min_image_width}px
                  </StatusBadge>
                )}
                {r.schema.require_valid_license && (
                  <StatusBadge tone="primary">License Check</StatusBadge>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section 2: Channel Exports & Receipts */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text)]">
          {locale === 'zh' ? '渠道导出包与平台回执' : 'Channel Export Packages & Receipts'}
        </h3>
        {exportsList.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
            {t('emptyExports')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {exportsList.map((e) => {
              const pst = platformStatusLabel(e.platform_status)
              const latestReceipt = e.receipts?.[0]
              return (
                <div
                  key={e.id}
                  className="rounded-2xl bg-[var(--block)] p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--text)]">
                        {e.product_code} {e.product_title}
                      </span>
                      <StatusBadge tone="neutral">
                        v{e.revision_no} · {e.channel_name || e.channel_code} · {e.format.toUpperCase()}
                      </StatusBadge>
                      <StatusBadge tone={pst.tone}>{pst.text}</StatusBadge>
                      {e.risk_flag && (
                        <StatusBadge tone="danger">
                          <ShieldAlert className="h-3 w-3" />
                          <span>{t('licenseRisk')}</span>
                        </StatusBadge>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-3)]">
                      {e.created_by_name} · {e.created_at.slice(0, 19).replace('T', ' ')}
                      {latestReceipt && (
                        <span className="ml-2 text-[var(--text-2)]">
                          · Batch {latestReceipt.external_batch}
                          {latestReceipt.rejected_skus.length > 0 &&
                            ` (Rejected: ${latestReceipt.rejected_skus.join(', ')})`}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {e.status === 'ready' && e.download_url && (
                      <button
                        type="button"
                        onClick={() => void handleDownload(e)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] cat-hover-fill"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{locale === 'zh' ? '下载包' : 'Download'}</span>
                      </button>
                    )}
                    {e.status === 'ready' && (
                      <button
                        type="button"
                        onClick={() => setReceiptExport(e)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] cat-hover-fill"
                      >
                        <FileCheck2 className="h-3.5 w-3.5" />
                        <span>{t('recordReceipt')}</span>
                      </button>
                    )}
                    {latestReceipt && latestReceipt.rejected_skus.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onOpenExport(e.product_id, latestReceipt.rejected_skus)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{t('reexportRejected')}</span>
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Section 3: Public Product Shares */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text)]">
          {locale === 'zh' ? '公开商品投影分享' : 'Public Product Projection Shares'}
        </h3>
        {shares.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-10 text-center text-xs text-[var(--text-3)]">
            {t('emptyShares')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {shares.map((sh) => (
              <div
                key={sh.id}
                className="rounded-2xl bg-[var(--block)] p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[var(--text)]">{sh.title}</span>
                    <StatusBadge tone={sh.active ? 'primary' : 'neutral'}>
                      {sh.active ? (
                        <>
                          <CheckCircle2 className="h-3 w-3" />
                          <span>{locale === 'zh' ? '生效中' : 'Active'}</span>
                        </>
                      ) : (
                        <span>{locale === 'zh' ? '已撤销' : 'Revoked'}</span>
                      )}
                    </StatusBadge>
                  </div>
                  <div className="flex flex-wrap gap-x-3 text-xs text-[var(--text-3)]">
                    <span className="font-mono">{sh.product_code} v{sh.revision_no}</span>
                    <span className="font-mono">{sh.token_preview}</span>
                    <span>{sh.view_count} {locale === 'zh' ? '次访问' : 'views'}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {sh.active && (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenShare(sh)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)] cat-hover-fill"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        <span>{t('shareTabLink')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRevokeShare(sh)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{t('revokeShare')}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Receipt Modal */}
      <Modal
        open={receiptExport !== null}
        onOpenChange={(o) => {
          if (!o) setReceiptExport(null)
        }}
        title={t('recordReceipt')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setReceiptExport(null)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              form="cat-receipt-form"
              disabled={busy}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white"
            >
              {t('confirm')}
            </button>
          </>
        }
      >
        <form id="cat-receipt-form" onSubmit={handleSaveReceipt} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '平台导入批次号 *' : 'External Platform Batch ID *'}
            </label>
            <input
              type="text"
              required
              value={receiptBatch}
              onChange={(e) => setReceiptBatch(e.target.value)}
              placeholder="PLAT-202701-01"
              className="cat-input font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '平台回执结果' : 'Receipt Outcome'}
            </label>
            <AppSelect
              value={receiptStatus}
              onValueChange={(v) => setReceiptStatus(v as 'accepted' | 'partial' | 'rejected')}
              options={[
                { value: 'accepted', label: t('accepted') },
                { value: 'partial', label: t('partialRejected') },
                { value: 'rejected', label: t('rejected') },
              ]}
            />
          </div>
          {(receiptStatus === 'partial' || receiptStatus === 'rejected') && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '被拒 SKU 编码（逗号分隔）' : 'Rejected SKU Codes'}
              </label>
              <input
                type="text"
                value={rejectedSkus}
                onChange={(e) => setRejectedSkus(e.target.value)}
                placeholder="MUG-CL-320"
                className="cat-input font-mono"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '回执备注' : 'Reason / Notes'}
            </label>
            <textarea
              rows={2}
              value={receiptReason}
              onChange={(e) => setReceiptReason(e.target.value)}
              className="cat-textarea"
            />
          </div>
        </form>
      </Modal>
    </div>
  )
}
