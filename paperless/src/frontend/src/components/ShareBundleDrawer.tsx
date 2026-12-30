import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Link2,
  Lock,
  Package,
  Trash2,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { QRCodeCanvas } from '@/components/QRCodeCanvas'
import { api, downloadBlob } from '@/lib/api'
import { confirmAction, showToast, useHost } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type {
  BundleRecord,
  DocumentItem,
  Fond,
  ShareGrant,
} from '@/lib/types'

export interface ShareBundleDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'share' | 'bundle'
  doc: DocumentItem | null
  fonds: Fond[]
  onChanged: () => void
}

const DEFAULT_CATEGORIES = [
  { key: 'business_license', zh: '营业执照', en: 'Business License' },
  { key: 'iso_cert', zh: 'ISO 体系认证', en: 'ISO Certification' },
  { key: 'industry_license', zh: '行业经营资质', en: 'Industry License' },
  { key: 'ip_secret', zh: '知识产权 / 批件', en: 'IP & Permits' },
]

export function ShareBundleDrawer({
  open,
  onOpenChange,
  mode,
  doc,
  fonds,
  onChanged,
}: ShareBundleDrawerProps) {
  const { t, locale } = useI18n()
  const { theme } = useHost()
  const displayMode = useFrozenSnapshot(mode, open) ?? 'share'
  const displayDoc = useFrozenSnapshot(doc, open)

  // Share state (Dual Tab per §7: link_qr | embed)
  const [shareTab, setShareTab] = useState<'link_qr' | 'embed'>('link_qr')
  const [label, setLabel] = useState('')
  const [watermark, setWatermark] = useState('')
  const [passcode, setPasscode] = useState('')
  const [expireHours, setExpireHours] = useState('72')
  const [maxUses, setMaxUses] = useState('20')
  const [allowEmbed, setAllowEmbed] = useState(true)
  const [embedTheme, setEmbedTheme] = useState<'light' | 'dark'>(theme)
  const [createdShare, setCreatedShare] = useState<ShareGrant | null>(null)
  const [existingShares, setExistingShares] = useState<ShareGrant[]>([])

  // Bundle state
  const [bundleName, setBundleName] = useState('')
  const [bundleFondId, setBundleFondId] = useState('')
  const [selectedCats, setSelectedCats] = useState<string[]>([
    'business_license',
    'iso_cert',
    'industry_license',
  ])
  const [previewBundle, setPreviewBundle] = useState<BundleRecord | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setCreatedShare(null)
    setShareTab('link_qr')
    setEmbedTheme(theme)
    setLabel('')
    setWatermark('')
    setPasscode('')
    setExpireHours('72')
    setMaxUses('20')
    setAllowEmbed(true)

    if (mode === 'share' && doc) {
      api
        .getDocument(doc.id)
        .then((det) => setExistingShares(det.share_grants ?? []))
        .catch(() => setExistingShares([]))
    }
    if (mode === 'bundle') {
      const defFond = fonds[0]?.id ?? ''
      setBundleFondId(defFond)
      setBundleName(
        locale === 'zh' ? '招投标资质有效版合集' : 'Active Qualification Bundle',
      )
      setPreviewBundle(null)
    }
  }, [open, mode, doc, fonds, theme, locale])

  const isClassified =
    displayDoc?.security_level === 'confidential' ||
    displayDoc?.security_level === 'secret'

  const shareUrl = createdShare?.share_token
    ? `${window.location.origin}/apps/paperless/public/share/${createdShare.share_token}?theme=${embedTheme}&lang=${locale}`
    : ''

  const embedUrl = createdShare?.share_token
    ? `${window.location.origin}/apps/paperless/public/share/${createdShare.share_token}?embed=1&hideHeader=1&theme=${embedTheme}&lang=${locale}`
    : ''

  const embedIframeCode = embedUrl
    ? `<iframe src="${embedUrl}" style="width:100%;min-height:480px;border:0;background:transparent;color-scheme:${embedTheme};" allowtransparency="true" loading="lazy"></iframe>`
    : ''

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      void showToast('success', t('copied'))
    } catch {
      void showToast('error', 'Clipboard unavailable')
    }
  }

  const handleCreateShare = async () => {
    if (!displayDoc) return
    setSubmitting(true)
    try {
      const res = await api.createShare({
        document_id: displayDoc.id,
        label: label.trim() || `${displayDoc.title} 查验副本`,
        watermark_text: watermark.trim(),
        passcode: passcode.trim(),
        expire_hours: Number(expireHours) || 72,
        max_uses: Number(maxUses) || 0,
        allow_embed: allowEmbed,
      })
      setCreatedShare(res.share)
      setExistingShares((prev) => [res.share, ...prev])
      void showToast(
        'success',
        locale === 'zh' ? '外部水印分享链接已生成' : 'Watermarked share link created',
      )
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleRevokeShare = async (shareId: string) => {
    const ok = await confirmAction({
      title: t('revoke'),
      content:
        locale === 'zh'
          ? '撤销后外部链接与嵌入式 iframe 将立即失效，确认撤权？'
          : 'Revoking immediately invalidates this external share link and embed. Proceed?',
      okType: 'danger',
    })
    if (!ok) return
    try {
      await api.revokeShare(shareId)
      setExistingShares((prev) =>
        prev.map((s) => (s.id === shareId ? { ...s, is_active: false } : s)),
      )
      void showToast('success', locale === 'zh' ? '分享已撤销' : 'Share revoked')
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const toggleCat = (cat: string) => {
    setSelectedCats((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    )
  }

  const handlePreviewBundle = async () => {
    setSubmitting(true)
    try {
      const res = await api.previewBundle({
        name: bundleName.trim(),
        fond_id: bundleFondId,
        categories: selectedCats,
      })
      setPreviewBundle(res.bundle)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleCreateAndDownloadBundle = async () => {
    setSubmitting(true)
    try {
      const res = await api.createBundle({
        name: bundleName.trim() || 'Qualification Bundle',
        fond_id: bundleFondId,
        categories: selectedCats,
      })
      void showToast(
        'success',
        locale === 'zh'
          ? `资质包 ${res.bundle.bundle_no} 已生成，正在下载 ZIP…`
          : `Bundle ${res.bundle.bundle_no} ready, downloading ZIP…`,
      )
      onChanged()
      await downloadBlob(
        `/bundles/${res.bundle.id}/download`,
        `${res.bundle.bundle_no}.zip`,
      )
      onOpenChange(false)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={
        displayMode === 'share'
          ? `${t('externalShare')} · ${displayDoc?.doc_no ?? ''}`
          : t('bundleBuilder')
      }
      description={
        displayMode === 'share'
          ? displayDoc?.title
          : locale === 'zh'
            ? '按资质清单自动挑选最新有效版，缺失/过期即时标红，导出 ZIP + SHA256 清单'
            : 'Auto-select latest active revisions per checklist, flag gaps, and export ZIP + SHA256 manifest'
      }
      footer={
        displayMode === 'bundle' ? (
          <>
            <button
              type="button"
              disabled={submitting || selectedCats.length === 0}
              onClick={() => void handlePreviewBundle()}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
            >
              {locale === 'zh' ? '预检资质清单' : 'Preview Checklist'}
            </button>
            <button
              type="button"
              disabled={submitting || selectedCats.length === 0}
              onClick={() => void handleCreateAndDownloadBundle()}
              className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pl-hover-primary disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{t('downloadZip')}</span>
            </button>
          </>
        ) : undefined
      }
    >
      {displayMode === 'share' ? (
        isClassified ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-[var(--danger-soft)] p-6 text-center text-[var(--danger-text)]">
            <Lock className="h-8 w-8" />
            <div className="text-sm font-semibold">{t('confidentialNoShare')}</div>
            <p className="max-w-sm text-xs opacity-90">
              {locale === 'zh'
                ? '仅密级为「公开」或「内部」的指定副本允许生成外部限时水印分享链接；涉密档案仅限工作台内部按授权查阅。'
                : 'Only public or internal copies may generate external watermarked share links. Confidential and secret records are strictly restricted to authenticated workspace access.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Dual Tab per §7 */}
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              <button
                type="button"
                onClick={() => setShareTab('link_qr')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  shareTab === 'link_qr'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  shareTab === 'link_qr'
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '链接与二维码' : 'Link & QR'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShareTab('embed')}
                className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
                  shareTab === 'embed'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={
                  shareTab === 'embed'
                    ? { boxShadow: 'var(--segment-shadow)' }
                    : undefined
                }
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>{locale === 'zh' ? '嵌入网站' : 'Embed Code'}</span>
              </button>
            </div>

            {!createdShare ? (
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '分享用途标签' : 'Share Label'}
                  </label>
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder={
                      locale === 'zh'
                        ? '例如：华东大区招标方资质查验'
                        : 'e.g. Vendor qualification verification'
                    }
                    className="pl-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '水印文案' : 'Watermark Overlay'}
                  </label>
                  <input
                    type="text"
                    value={watermark}
                    onChange={(e) => setWatermark(e.target.value)}
                    placeholder={
                      locale === 'zh'
                        ? '留空默认生成用途+日期水印'
                        : 'Auto-generated if empty'
                    }
                    className="pl-input"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                      {locale === 'zh' ? '有效期（小时）' : 'Expires (h)'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={expireHours}
                      onChange={(e) => setExpireHours(e.target.value)}
                      className="pl-input tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                      {locale === 'zh' ? '访问次数上限' : 'Max Views'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={maxUses}
                      onChange={(e) => setMaxUses(e.target.value)}
                      className="pl-input tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                      {locale === 'zh' ? '查验口令（可选）' : 'Passcode'}
                    </label>
                    <input
                      type="text"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="4-12 chars"
                      className="pl-input"
                    />
                  </div>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={allowEmbed}
                    onChange={(e) => setAllowEmbed(e.target.checked)}
                    className="accent-[var(--brand)]"
                  />
                  <span>
                    {locale === 'zh'
                      ? '允许低密副本通过 iframe 透明嵌入外部页面'
                      : 'Allow transparent iframe embedding (?embed=1)'}
                  </span>
                </label>
                <div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleCreateShare()}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 items-center justify-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white pl-hover-primary disabled:opacity-50"
                  >
                    {locale === 'zh' ? '生成限时水印链接' : 'Generate Share Link'}
                  </button>
                </div>
              </div>
            ) : shareTab === 'link_qr' ? (
              <div className="space-y-4 rounded-xl bg-[var(--fill-subtle)] p-4">
                <div className="flex flex-col items-center gap-3">
                  <QRCodeCanvas value={shareUrl} size={164} />
                  <div className="text-xs font-mono text-[var(--text-2)]">
                    {locale === 'zh' ? '短码' : 'Short Code'}:{' '}
                    <strong className="text-[var(--text)]">
                      {createdShare.short_code}
                    </strong>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    className="pl-input flex-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy(shareUrl)}
                    className="inline-flex h-10 md:h-8 pointer-coarse:h-10 shrink-0 items-center gap-1 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t('copy')}</span>
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-3)]">
                  {locale === 'zh'
                    ? '高熵随机凭证仅本次展示，服务端仅存 SHA-256 摘要；禁止公共缓存与来源泄露。'
                    : 'High-entropy token is displayed once and stored server-side as SHA-256 digest only.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl bg-[var(--fill-subtle)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {locale === 'zh' ? '嵌入主题色' : 'Embed Theme'}
                  </span>
                  <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                    {(['light', 'dark'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setEmbedTheme(m)}
                        className={`h-[26px] rounded-[10px] px-2.5 text-xs font-medium ${
                          embedTheme === m
                            ? 'bg-[var(--segment)] text-[var(--text)]'
                            : 'text-[var(--text-2)]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  readOnly
                  value={embedIframeCode}
                  rows={4}
                  className="pl-textarea font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy(embedIframeCode)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '复制嵌入代码' : 'Copy Iframe Code'}</span>
                </button>
              </div>
            )}

            {/* Existing share grants */}
            {existingShares.length > 0 && (
              <div className="space-y-2 border-t border-[var(--separator)] pt-4">
                <div className="text-xs font-semibold text-[var(--text-2)]">
                  {locale === 'zh' ? '已签发的外部分享' : 'Issued External Shares'}
                </div>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                  {existingShares.map((sg) => (
                    <div
                      key={sg.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-[var(--text)]">
                          {sg.label || sg.short_code} ({sg.short_code})
                        </div>
                        <div className="text-[11px] tabular-nums text-[var(--text-3)]">
                          {sg.used_count}
                          {sg.max_uses > 0 ? `/${sg.max_uses}` : ''} views ·{' '}
                          {sg.expires_at.slice(0, 10)}
                        </div>
                      </div>
                      {sg.is_active ? (
                        <button
                          type="button"
                          onClick={() => void handleRevokeShare(sg.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--danger-soft)] px-2 text-xs font-medium text-[var(--danger-text)]"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{t('revoke')}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-[var(--text-3)]">
                          {t('grantRevoked')}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '资质包名称' : 'Bundle Name'}
              </label>
              <input
                type="text"
                value={bundleName}
                onChange={(e) => setBundleName(e.target.value)}
                className="pl-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                {locale === 'zh' ? '目标法人卷宗' : 'Target Fond'}
              </label>
              <AppSelect
                value={bundleFondId}
                onValueChange={setBundleFondId}
                options={[
                  { value: '', label: t('allFonds') },
                  ...fonds.map((f) => ({ value: f.id, label: f.name })),
                ]}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh'
                ? '勾选资质清单必备项（自动匹配最新有效版）'
                : 'Select Required Qualification Categories (Auto-picks Latest Active)'}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DEFAULT_CATEGORIES.map((c) => {
                const checked = selectedCats.includes(c.key)
                return (
                  <label
                    key={c.key}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-colors ${
                      checked
                        ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                        : 'bg-[var(--fill)] text-[var(--text-2)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCat(c.key)}
                      className="accent-[var(--brand)]"
                    />
                    <span>{locale === 'zh' ? c.zh : c.en}</span>
                  </label>
                )
              })}
            </div>
          </div>

          {previewBundle && (
            <div className="space-y-2.5 border-t border-[var(--separator)] pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '资质包预检结果' : 'Bundle Checklist Preview'}
                </span>
                <span className="tabular-nums text-[var(--text-2)]">
                  {locale === 'zh'
                    ? `就绪 ${previewBundle.file_count} · 缺失 ${previewBundle.missing_count} · 过期 ${previewBundle.expired_count}`
                    : `Ready ${previewBundle.file_count} · Missing ${previewBundle.missing_count} · Expired ${previewBundle.expired_count}`}
                </span>
              </div>
              <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--fill-subtle)] px-3">
                {previewBundle.items.map((it, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                        <Package className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                        <span className="truncate">
                          {it.title || it.requirement}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {it.doc_no || '—'} · {it.cert_no || '—'}
                      </div>
                    </div>
                    {it.status === 'ok' ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>OK</span>
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)]">
                        <AlertTriangle className="h-3 w-3" />
                        <span>{it.status}</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
