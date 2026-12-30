import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Globe,
  Image as ImageIcon,
  Layers,
  Plus,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api, fetchAuthorizedBlobUrl } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  Category,
  ProductDetail,
  ProductShare,
  VariantPreviewResponse,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

type Section = 'basics' | 'variants' | 'locales' | 'media' | 'revisions'

export default function ProductDetailDrawer({
  open,
  onOpenChange,
  productId,
  initialSection = 'basics',
  categories,
  onChanged,
  onOpenShare,
  onOpenExport,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  productId: string | null
  initialSection?: Section
  categories: Category[]
  onChanged: () => void
  onOpenShare: (share: ProductShare) => void
  onOpenExport: (productId: string, revisionId?: string) => void
}) {
  const { t, locale } = useI18n()
  const activeId = useFrozenSnapshot(productId, open)
  const [section, setSection] = useState<Section>(initialSection)
  const [detail, setDetail] = useState<ProductDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [previewLocale, setPreviewLocale] = useState<string>('en-US')

  // Basics form state
  const [title, setTitle] = useState('')
  const [styleCode, setStyleCode] = useState('')
  const [brand, setBrand] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [procNote, setProcNote] = useState('')

  // Variant builder state
  const [axisColors, setAxisColors] = useState('砂白, 松绿')
  const [axisCaps, setAxisCaps] = useState('350ml, 500ml')
  const [variantPreview, setVariantPreview] = useState<VariantPreviewResponse | null>(null)

  // Locale form state
  const [editLocale, setEditLocale] = useState('en-US')
  const [locTitle, setLocTitle] = useState('')
  const [locSubtitle, setLocSubtitle] = useState('')
  const [locHtml, setLocHtml] = useState('')
  const [locStatus, setLocStatus] = useState('draft')

  // Media upload state
  const [targetSkuId, setTargetSkuId] = useState('')
  const [mediaUsage, setMediaUsage] = useState('primary')
  const [mediaAlt, setMediaAlt] = useState('')
  const [blobThumbs, setBlobThumbs] = useState<Record<string, string>>({})

  const loadDetail = useCallback(async () => {
    if (!activeId) return
    setLoading(true)
    try {
      const res = await api.getProduct(activeId, previewLocale)
      setDetail(res)
      setTitle(res.product.title)
      setStyleCode(res.product.style_code)
      setBrand(res.product.brand)
      setCategoryId(res.product.category_id)
      setProcNote(res.product.procurement_note || '')
      const matchedLoc = res.locales.find((l) => l.locale === editLocale && !l.is_fallback)
      if (matchedLoc) {
        setLocTitle(matchedLoc.title)
        setLocSubtitle(matchedLoc.subtitle)
        setLocHtml(matchedLoc.description_html)
        setLocStatus(matchedLoc.translation_status)
      }
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Load failed')
    } finally {
      setLoading(false)
    }
  }, [activeId, previewLocale, editLocale])

  useEffect(() => {
    if (open) {
      setSection(initialSection)
    }
  }, [open, productId, initialSection])

  useEffect(() => {
    if (open && activeId) {
      void loadDetail()
    }
  }, [open, activeId, loadDetail])

  // Load authorized thumbnails cleanly
  useEffect(() => {
    if (!open || !detail?.media?.length) return
    let cancelled = false
    const created: string[] = []
    ;(async () => {
      for (const m of detail.media) {
        if (!m.download_url || blobThumbs[m.id]) continue
        try {
          const url = await fetchAuthorizedBlobUrl(m.download_url)
          if (cancelled) {
            URL.revokeObjectURL(url)
            return
          }
          created.push(url)
          setBlobThumbs((prev) => ({ ...prev, [m.id]: url }))
        } catch {
          // ignore
        }
      }
    })()
    return () => {
      cancelled = true
      for (const u of created) URL.revokeObjectURL(u)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, detail?.media])

  const handleSaveBasics = async () => {
    if (!detail) return
    setBusy(true)
    try {
      await api.updateProductDraft(detail.product.id, {
        expected_version: detail.product.version,
        title,
        style_code: styleCode,
        brand,
        category_id: categoryId,
        procurement_note: procNote,
      })
      void showToast('success', locale === 'zh' ? '草稿已保存' : 'Draft saved')
      await loadDetail()
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  const handlePreviewVariants = async () => {
    if (!detail) return
    const colors = axisColors.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    const caps = axisCaps.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    const axes = []
    if (colors.length) axes.push({ code: 'color', name: '颜色', values: colors })
    if (caps.length) axes.push({ code: 'capacity', name: '容量', values: caps })
    setBusy(true)
    try {
      const res = await api.previewVariants(detail.product.id, { axes })
      setVariantPreview(res)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Preview failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCommitVariants = async () => {
    if (!detail || !variantPreview) return
    const colors = axisColors.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    const caps = axisCaps.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    const axes = []
    if (colors.length) axes.push({ code: 'color', name: '颜色', values: colors })
    if (caps.length) axes.push({ code: 'capacity', name: '容量', values: caps })
    setBusy(true)
    try {
      await api.commitVariants(detail.product.id, { axes })
      void showToast('success', locale === 'zh' ? '已原子生成新规格 SKU' : 'New SKU variants committed')
      setVariantPreview(null)
      await loadDetail()
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Commit failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSaveLocale = async () => {
    if (!detail) return
    setBusy(true)
    try {
      await api.saveLocaleDraft(detail.product.id, editLocale, {
        title: locTitle,
        subtitle: locSubtitle,
        description_html: locHtml,
        translation_status: locStatus,
      })
      void showToast('success', locale === 'zh' ? `${editLocale} 语言草稿已保存` : `${editLocale} locale saved`)
      await loadDetail()
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !detail) return
    setBusy(true)
    try {
      const fm = await api.uploadFile(file)
      await api.assignMedia(detail.product.id, [
        {
          sku_id: targetSkuId || undefined,
          file_id: fm.id,
          usage: mediaUsage,
          locale: 'all',
          alt_text: mediaAlt.trim() || file.name,
          license_status: 'valid',
          license_holder: detail.product.brand || '自有素材',
        },
      ])
      setMediaAlt('')
      void showToast('success', locale === 'zh' ? '媒体已上传并绑定' : 'Media uploaded and attached')
      await loadDetail()
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitRevision = async () => {
    if (!detail) return
    const ok = await confirmAction({
      title: t('submitReview'),
      content: locale === 'zh'
        ? `确认将 ${detail.product.code} 当前草稿快照提交独立审核？作者不可自审。`
        : `Submit current draft snapshot of ${detail.product.code} for independent review?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.submitRevision(detail.product.id, '提交商品资料审核')
      void showToast('success', locale === 'zh' ? '已送审，等待独立审核人复核' : 'Submitted for independent review')
      await loadDetail()
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Submit failed')
    } finally {
      setBusy(false)
    }
  }

  const handleReviewRevision = async (revId: string, decision: 'approve' | 'return') => {
    const ok = await confirmAction({
      title: decision === 'approve' ? t('approveRev') : t('returnRev'),
      content: decision === 'approve'
        ? (locale === 'zh' ? '确认批准该版本？批准后可冻结发布。' : 'Approve this revision for publishing?')
        : (locale === 'zh' ? '确认退回该版本让维护人修订？' : 'Return this revision for edits?'),
      okType: decision === 'approve' ? 'primary' : 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reviewRevision(revId, decision, decision === 'approve' ? '独立审核通过' : '请补齐缺项后重新送审')
      void showToast('success', decision === 'approve' ? (locale === 'zh' ? '审核已通过' : 'Approved') : (locale === 'zh' ? '已退回修订' : 'Returned'))
      await loadDetail()
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Review failed')
    } finally {
      setBusy(false)
    }
  }

  const handlePublishRevision = async (revId: string, ver: number) => {
    const ok = await confirmAction({
      title: t('publishRev'),
      content: locale === 'zh'
        ? '发布后将冻结该版本的 SKU、多语言内容与媒体摘要清单且不可篡改，旧发布版自动标记为已替代。'
        : 'Publishing freezes SKUs, locales, and media manifests immutably.',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.publishRevision(revId, ver)
      void showToast('success', locale === 'zh' ? '已冻结发布新版本' : 'Revision published and frozen')
      await loadDetail()
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Publish failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateShare = async (revId: string) => {
    if (!detail) return
    setBusy(true)
    try {
      const sh = await api.createShare(revId, {
        title: `${detail.product.title} · 公开商品资料`,
      })
      void showToast('success', locale === 'zh' ? '已生成受控公开商品页' : 'Public share created')
      await loadDetail()
      onChanged()
      onOpenShare(sh)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Create share failed')
    } finally {
      setBusy(false)
    }
  }

  const handleArchive = async () => {
    if (!detail) return
    const ok = await confirmAction({
      title: t('archiveProduct'),
      content: locale === 'zh'
        ? `归档 ${detail.product.code} 后将停用所有规格并撤销生效公开页，但历史 SKU 编码永久保留不释放。确认继续？`
        : `Archiving ${detail.product.code} revokes active shares and permanently retains historical SKU codes. Continue?`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.archiveProduct(detail.product.id, '人工确认停产归档')
      void showToast('success', locale === 'zh' ? '商品已归档，旧 SKU 编码继续保留' : 'Product archived')
      await loadDetail()
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Archive failed')
    } finally {
      setBusy(false)
    }
  }

  const sections: Array<{ id: Section; label: string; icon: React.ReactNode }> = [
    { id: 'basics', label: t('detailBasics'), icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: 'variants', label: t('detailVariants'), icon: <Layers className="h-3.5 w-3.5" /> },
    { id: 'locales', label: t('detailLocales'), icon: <Globe className="h-3.5 w-3.5" /> },
    { id: 'media', label: t('detailMedia'), icon: <ImageIcon className="h-3.5 w-3.5" /> },
    { id: 'revisions', label: t('detailRevisions'), icon: <CheckCircle2 className="h-3.5 w-3.5" /> },
  ]

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[720px]"
      title={detail ? `${detail.product.title}` : t('viewDetail')}
      description={
        detail
          ? `${detail.product.code} · ${t('styleCode')} ${detail.product.style_code || '—'} · ${detail.product.brand}`
          : undefined
      }
      footer={
        detail && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {detail.product.status !== 'archived' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleArchive()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] hover:opacity-90 disabled:opacity-50"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>{t('archiveProduct')}</span>
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {detail.product.current_revision_id && (
                <button
                  type="button"
                  onClick={() => onOpenExport(detail.product.id, detail.product.current_revision_id)}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cat-hover-fill"
                >
                  <span>{t('exportPkg')}</span>
                </button>
              )}
              {detail.product.status !== 'archived' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSubmitRevision()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white cat-hover-primary disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{t('submitReview')}</span>
                </button>
              )}
            </div>
          </div>
        )
      }
    >
      {loading && !detail ? (
        <div className="space-y-3 py-6">
          <div className="h-8 w-2/3 animate-pulse rounded-lg bg-[var(--fill)]" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-[var(--fill)]" />
        </div>
      ) : detail ? (
        <div className="space-y-5">
          {/* Channel validation strip */}
          {detail.validations.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {detail.validations.map((v) => (
                <div
                  key={v.rule_version_id}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs ${
                    v.pass
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                  }`}
                >
                  <span className="font-semibold">{v.channel_name}</span>
                  <span className="tabular-nums font-mono">
                    {v.satisfied_count}/{v.total_count} ({v.completeness_pct.toFixed(2)}%)
                  </span>
                  {!v.pass && (
                    <span className="font-medium">
                      · {v.blocking_count} {t('missingItems')}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Concentric Segmented Section Switcher */}
          <div className="cat-no-scrollbar flex overflow-x-auto">
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
              {sections.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSection(s.id)}
                  className={`inline-flex h-[28px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                    section === s.id
                      ? 'bg-[var(--segment)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                  style={section === s.id ? { boxShadow: 'var(--segment-shadow)' } : undefined}
                >
                  {s.icon}
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Section 1: Basics */}
          {section === 'basics' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('productCode')}
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={detail.product.code}
                    className="cat-input font-mono opacity-75"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('styleCode')}
                  </label>
                  <input
                    type="text"
                    value={styleCode}
                    onChange={(e) => setStyleCode(e.target.value)}
                    className="cat-input font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '商品名称' : 'Title'}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="cat-input"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('brand')}
                  </label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="cat-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                    {t('category')}
                  </label>
                  <AppSelect
                    value={categoryId}
                    onValueChange={setCategoryId}
                    options={categories.map((c) => ({
                      value: c.id,
                      label: locale === 'zh' ? c.name : c.name_en || c.name,
                    }))}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {t('procurementNote')}
                </label>
                <textarea
                  rows={2}
                  value={procNote}
                  onChange={(e) => setProcNote(e.target.value)}
                  className="cat-textarea"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-[var(--text-3)]">{t('refPriceHint')}</span>
                <button
                  type="button"
                  disabled={busy || detail.product.status === 'archived'}
                  onClick={() => void handleSaveBasics()}
                  className="inline-flex h-10 md:h-8 shrink-0 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white cat-hover-primary disabled:opacity-50"
                >
                  {busy ? t('saving') : t('saveDraft')}
                </button>
              </div>
            </div>
          )}

          {/* Section 2: Variants & SKUs */}
          {section === 'variants' && (
            <div className="space-y-4">
              <div className="overflow-x-auto rounded-xl bg-[var(--block-2)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-2.5 pl-3 pr-2 font-medium whitespace-nowrap">SKU</th>
                      <th className="px-2 py-2.5 font-medium whitespace-nowrap">{locale === 'zh' ? '规格组合' : 'Variant'}</th>
                      <th className="px-2 py-2.5 font-medium whitespace-nowrap">{locale === 'zh' ? '条码' : 'Barcode'}</th>
                      <th className="px-2 py-2.5 font-medium whitespace-nowrap">{locale === 'zh' ? '参考价' : 'Ref Price'}</th>
                      <th className="py-2.5 pl-2 pr-3 font-medium whitespace-nowrap">{locale === 'zh' ? '主图' : 'Primary Img'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {detail.skus.map((sk) => (
                      <tr key={sk.id}>
                        <td className="py-2.5 pl-3 pr-2 font-mono font-medium whitespace-nowrap">{sk.sku_code}</td>
                        <td className="px-2 py-2.5 text-[var(--text-2)] whitespace-nowrap">
                          {Object.entries(sk.variant_attrs).map(([k, v]) => `${k}:${v}`).join(' / ')}
                        </td>
                        <td className="px-2 py-2.5 font-mono tabular-nums whitespace-nowrap">
                          {sk.barcode || '—'}
                        </td>
                        <td className="px-2 py-2.5 font-mono tabular-nums whitespace-nowrap">
                          {sk.ref_price_cents > 0 ? `¥${(sk.ref_price_cents / 100).toFixed(2)}` : '—'}
                        </td>
                        <td className="py-2.5 pl-2 pr-3 whitespace-nowrap">
                          {sk.primary_media ? (
                            <StatusBadge tone={sk.primary_media.license_status === 'valid' ? 'primary' : 'danger'}>
                              {sk.primary_media.license_status === 'valid'
                                ? (locale === 'zh' ? '已配图' : 'Ready')
                                : t('licenseRisk')}
                            </StatusBadge>
                          ) : (
                            <StatusBadge tone="warning">
                              {locale === 'zh' ? '缺主图' : 'Missing'}
                            </StatusBadge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {detail.product.status !== 'archived' && (
                <div className="space-y-3 border-t border-[var(--separator)] pt-4">
                  <h4 className="text-xs font-semibold text-[var(--text)]">
                    {t('generateVariants')}
                  </h4>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-2)]">
                        {locale === 'zh' ? '颜色规格值（逗号分隔）' : 'Color Values (comma separated)'}
                      </label>
                      <input
                        type="text"
                        value={axisColors}
                        onChange={(e) => setAxisColors(e.target.value)}
                        className="cat-input"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-2)]">
                        {locale === 'zh' ? '容量规格值（逗号分隔）' : 'Capacity Values (comma separated)'}
                      </label>
                      <input
                        type="text"
                        value={axisCaps}
                        onChange={(e) => setAxisCaps(e.target.value)}
                        className="cat-input"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePreviewVariants()}
                      className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] cat-hover-fill"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{locale === 'zh' ? '预览组合矩阵' : 'Preview Combinations'}</span>
                    </button>
                    {variantPreview && variantPreview.new_count > 0 && variantPreview.conflict_count === 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCommitVariants()}
                        className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cat-hover-primary"
                      >
                        <span>
                          {locale === 'zh'
                            ? `原子生成 ${variantPreview.new_count} 个新 SKU`
                            : `Commit ${variantPreview.new_count} New SKUs`}
                        </span>
                      </button>
                    )}
                  </div>
                  {variantPreview && (
                    <div className="rounded-xl bg-[var(--block-2)] p-3 text-xs space-y-1.5">
                      <div className="text-[var(--text-2)]">
                        {locale === 'zh'
                          ? `共 ${variantPreview.total_combos} 组合：新增 ${variantPreview.new_count} / 已有(不改旧码) ${variantPreview.existing_count} / 冲突 ${variantPreview.conflict_count}`
                          : `Total ${variantPreview.total_combos}: ${variantPreview.new_count} new / ${variantPreview.existing_count} existing / ${variantPreview.conflict_count} conflicts`}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {variantPreview.items.map((it) => (
                          <StatusBadge
                            key={it.variant_key}
                            tone={it.status === 'new' ? 'primary' : it.status === 'conflict' ? 'danger' : 'neutral'}
                          >
                            {it.sku_code} ({it.status})
                          </StatusBadge>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Section 3: Locales & Honest Fallback */}
          {section === 'locales' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="w-44">
                  <AppSelect
                    value={editLocale}
                    onValueChange={(v) => {
                      setEditLocale(v)
                      setPreviewLocale(v)
                      const found = detail.locales.find((l) => l.locale === v && !l.is_fallback)
                      setLocTitle(found?.title || '')
                      setLocSubtitle(found?.subtitle || '')
                      setLocHtml(found?.description_html || '')
                      setLocStatus(found?.translation_status || 'draft')
                    }}
                    options={[
                      { value: 'zh-CN', label: '简体中文 (zh-CN)' },
                      { value: 'en-US', label: 'English (en-US)' },
                    ]}
                  />
                </div>
                <div className="w-36">
                  <AppSelect
                    value={locStatus}
                    onValueChange={setLocStatus}
                    options={[
                      { value: 'draft', label: locale === 'zh' ? '翻译草稿' : 'Draft' },
                      { value: 'in_review', label: locale === 'zh' ? '待审校' : 'In Review' },
                      { value: 'approved', label: locale === 'zh' ? '已核准' : 'Approved' },
                    ]}
                  />
                </div>
              </div>

              {detail.locales.some((l) => l.locale === editLocale && l.is_fallback) && (
                <div className="flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{t('fallbackTag')}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '语言标题' : 'Localized Title'}
                </label>
                <input
                  type="text"
                  value={locTitle}
                  onChange={(e) => setLocTitle(e.target.value)}
                  className="cat-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '卖点副标题' : 'Subtitle'}
                </label>
                <input
                  type="text"
                  value={locSubtitle}
                  onChange={(e) => setLocSubtitle(e.target.value)}
                  className="cat-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  {locale === 'zh' ? '安全富文本详情（服务端白名单净化）' : 'Sanitized HTML Description'}
                </label>
                <textarea
                  rows={4}
                  value={locHtml}
                  onChange={(e) => setLocHtml(e.target.value)}
                  className="cat-textarea font-mono text-xs"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busy || detail.product.status === 'archived'}
                  onClick={() => void handleSaveLocale()}
                  className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white cat-hover-primary disabled:opacity-50"
                >
                  {busy ? t('saving') : t('saveDraft')}
                </button>
              </div>
            </div>
          )}

          {/* Section 4: Media & Licenses */}
          {section === 'media' && (
            <div className="space-y-4">
              {detail.product.status !== 'archived' && (
                <div className="grid grid-cols-1 gap-2.5 rounded-xl bg-[var(--block-2)] p-3 sm:grid-cols-3">
                  <AppSelect
                    value={targetSkuId}
                    onValueChange={setTargetSkuId}
                    options={[
                      { value: '', label: locale === 'zh' ? 'SPU 通用主图' : 'SPU Shared Media' },
                      ...detail.skus.map((sk) => ({ value: sk.id, label: sk.sku_code })),
                    ]}
                    placeholder="SKU"
                  />
                  <AppSelect
                    value={mediaUsage}
                    onValueChange={setMediaUsage}
                    options={[
                      { value: 'primary', label: locale === 'zh' ? '主图 (primary)' : 'Primary' },
                      { value: 'detail', label: locale === 'zh' ? '细节图 (detail)' : 'Detail' },
                      { value: 'manual', label: locale === 'zh' ? '说明书 (manual)' : 'Manual' },
                    ]}
                  />
                  <label className="inline-flex h-10 md:h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cat-hover-primary">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{t('uploadMedia')}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      onChange={handleUploadImage}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {detail.media.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center gap-3 rounded-xl bg-[var(--block-2)] p-3"
                  >
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--fill)]">
                      {blobThumbs[m.id] ? (
                        <img
                          src={blobThumbs[m.id]}
                          alt={m.alt_text}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="h-5 w-5 text-[var(--text-3)]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-[var(--text)]">
                          {m.sku_code || 'SPU'} · {m.usage}
                        </span>
                        <StatusBadge tone={m.license_status === 'valid' ? 'primary' : 'danger'}>
                          {m.license_status}
                        </StatusBadge>
                      </div>
                      <p className="truncate text-[11px] text-[var(--text-3)]">
                        {m.alt_text || m.external_asset_ref || m.file_id}
                      </p>
                      <p className="font-mono text-[10px] text-[var(--text-3)]">
                        {m.width > 0 ? `${m.width}×${m.height} · ` : ''}
                        {m.sha256.slice(0, 10)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section 5: Revisions & Public Shares */}
          {section === 'revisions' && (
            <div className="space-y-4">
              {detail.revisions.length === 0 ? (
                <div className="rounded-xl bg-[var(--block-2)] p-6 text-center text-xs text-[var(--text-3)]">
                  {locale === 'zh'
                    ? '尚无提交审核的版本，请补齐渠道资料后点击底部“送审”。'
                    : 'No revisions submitted yet.'}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {detail.revisions.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold">v{r.revision_no}</span>
                          <StatusBadge
                            tone={
                              r.status === 'published'
                                ? 'primary'
                                : r.status === 'in_review'
                                  ? 'info'
                                  : r.status === 'returned'
                                    ? 'danger'
                                    : 'neutral'
                            }
                          >
                            {r.status}
                          </StatusBadge>
                          <span className="text-xs text-[var(--text-3)]">
                            {locale === 'zh' ? '作者' : 'Author'}: {r.author_name}
                            {r.reviewer_name ? ` · ${locale === 'zh' ? '审核' : 'Reviewer'}: ${r.reviewer_name}` : ''}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.allowed_actions.includes('approve') && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleReviewRevision(r.id, 'approve')}
                                className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white"
                              >
                                {t('approveRev')}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleReviewRevision(r.id, 'return')}
                                className="inline-flex h-7 items-center rounded-lg bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning-text)]"
                              >
                                {t('returnRev')}
                              </button>
                            </>
                          )}
                          {r.allowed_actions.includes('publish') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handlePublishRevision(r.id, r.version)}
                              className="inline-flex h-7 items-center rounded-lg bg-[var(--brand)] px-2.5 text-xs font-medium text-white"
                            >
                              {t('publishRev')}
                            </button>
                          )}
                          {r.status === 'published' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleCreateShare(r.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
                            >
                              <Share2 className="h-3 w-3" />
                              <span>{t('createShare')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                      {r.review_note && (
                        <p className="text-xs text-[var(--text-2)]">{r.review_note}</p>
                      )}
                      {r.status === 'in_review' && !r.allowed_actions.includes('approve') && (
                        <p className="flex items-center gap-1 text-[11px] text-[var(--text-3)]">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          <span>
                            {locale === 'zh'
                              ? '作者与审核人必须分离，请由独立审核人复核批准。'
                              : 'Author cannot self-review; requires an independent reviewer.'}
                          </span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {detail.shares.length > 0 && (
                <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                  <h4 className="text-xs font-semibold text-[var(--text)]">
                    {locale === 'zh' ? '已创建的公开商品投影' : 'Public Product Shares'}
                  </h4>
                  {detail.shares.map((sh) => (
                    <div
                      key={sh.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--text)]">{sh.title}</span>
                        <span className="ml-2 font-mono text-[11px] text-[var(--text-3)]">
                          {sh.token_preview}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={sh.active ? 'primary' : 'neutral'}>
                          {sh.active ? (locale === 'zh' ? '生效中' : 'Active') : (locale === 'zh' ? '已撤销' : 'Revoked')}
                        </StatusBadge>
                        {sh.active && (
                          <button
                            type="button"
                            onClick={() => onOpenShare(sh)}
                            className="inline-flex h-7 items-center rounded-lg bg-[var(--fill-button)] px-2.5 text-xs font-medium text-[var(--text)]"
                          >
                            {t('shareTabLink')}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}
    </Drawer>
  )
}
