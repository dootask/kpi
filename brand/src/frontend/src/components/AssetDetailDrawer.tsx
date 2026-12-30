import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { AuthImage } from '@/components/AuthImage'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import {
  api,
  fetchAuthorizedBlob,
  triggerBlobDownload,
} from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AssetVersion,
  BrandAsset,
  DownloadGrant,
  License,
  RenditionPreset,
  RenditionPreviewResult,
} from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface AssetDetailDrawerProps {
  open: boolean
  assetId: string | null
  presets: RenditionPreset[]
  licenses: License[]
  onOpenChange: (open: boolean) => void
  onChanged: () => void
}

function formatBytes(n?: number): string {
  if (!n) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export function AssetDetailDrawer({
  open,
  assetId,
  presets,
  licenses,
  onOpenChange,
  onChanged,
}: AssetDetailDrawerProps) {
  const { locale } = useI18n()
  const [asset, setAsset] = useState<BrandAsset | null>(null)
  const [history, setHistory] = useState<DownloadGrant[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Download purpose selector (mandatory before download)
  const [dlPurpose, setDlPurpose] = useState('internal_design')
  const [dlTerritory, setDlTerritory] = useState('CN')
  const [dlMedia, setDlMedia] = useState('digital')

  // Rendition preview/create state
  const [selectedPresetId, setSelectedPresetId] = useState('')
  const [rendPreview, setRendPreview] = useState<RenditionPreviewResult | null>(
    null,
  )

  // Bind license quick selector
  const [bindLicId, setBindLicId] = useState('')

  // New version upload state
  const [uploadingVer, setUploadingVer] = useState(false)
  const [verNotes, setVerNotes] = useState('')

  const displayAsset = useFrozenSnapshot(asset, open)

  const loadDetail = async (id: string) => {
    setLoading(true)
    try {
      const [detail, dlHist] = await Promise.all([
        api.getAsset(id),
        api.listDownloadHistory(id),
      ])
      setAsset(detail)
      setHistory(dlHist.items || [])
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open && assetId) {
      setRendPreview(null)
      setSelectedPresetId(presets[0]?.id ?? '')
      void loadDetail(assetId)
    }
  }, [open, assetId])

  const activeVer: AssetVersion | undefined =
    displayAsset?.versions?.find((v) => v.id === displayAsset.current_version_id) ??
    displayAsset?.versions?.[0]

  const handleDownload = async (ver: AssetVersion, presetId = '') => {
    if (!displayAsset) return
    setBusy(true)
    try {
      const grant = await api.requestDownloadGrant(displayAsset.id, {
        asset_version_id: ver.id,
        preset_id: presetId,
        purpose: dlPurpose,
        territory: dlTerritory,
        media_channel: dlMedia,
      })
      if (grant.download_url) {
        const { blob, fileName } = await fetchAuthorizedBlob(grant.download_url)
        triggerBlobDownload(blob, fileName)
        await showToast(
          'success',
          locale === 'zh'
            ? `已核验版权并开始下载 v${ver.version_no}`
            : `Rights verified, downloading v${ver.version_no}`,
        )
        if (assetId) void loadDetail(assetId)
        onChanged()
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handlePreviewRendition = async (ver: AssetVersion) => {
    if (!selectedPresetId) return
    setBusy(true)
    try {
      const res = await api.previewRendition(ver.id, selectedPresetId)
      setRendPreview(res)
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleCreateRendition = async (ver: AssetVersion) => {
    if (!selectedPresetId) return
    setBusy(true)
    try {
      const res = await api.createRendition(ver.id, selectedPresetId)
      await showToast(
        'success',
        res.deduplicated
          ? locale === 'zh'
            ? '命中同参数摘要去重，已复用现有衍生图'
            : 'Deduplicated: reused existing rendition'
          : locale === 'zh'
            ? `衍生图生成完成 (${res.rendition.width}×${res.rendition.height})`
            : `Rendition ready (${res.rendition.width}×${res.rendition.height})`,
      )
      setRendPreview(null)
      if (assetId) void loadDetail(assetId)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleVersionAction = async (
    ver: AssetVersion,
    action: 'submit' | 'approve' | 'return' | 'activate' | 'withdraw',
  ) => {
    if (!assetId) return
    if (action === 'withdraw') {
      const ok = await confirmAction({
        title: locale === 'zh' ? '确认撤回该素材版本？' : 'Withdraw this version?',
        content:
          locale === 'zh'
            ? `撤回 v${ver.version_no} 后，引用该版本的外链将立即拒绝新下载并提示管理员替代（不会静默替换）；已离线下载的副本无法远程收回。`
            : `Withdrawing v${ver.version_no} immediately blocks future downloads on linked portals without silent swap. Offline copies cannot be recalled.`,
        okType: 'danger',
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      if (action === 'submit') {
        await api.submitVersion(ver.id, ver.row_version)
      } else if (action === 'approve' || action === 'return') {
        await api.reviewVersion(ver.id, action, '', ver.row_version)
      } else if (action === 'activate') {
        await api.activateVersion(ver.id, ver.row_version)
      } else if (action === 'withdraw') {
        await api.withdrawVersion(ver.id, '品牌规范更新撤回')
      }
      await showToast('success', locale === 'zh' ? '版本状态已更新' : 'Version updated')
      await loadDetail(assetId)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleBindLicense = async (ver: AssetVersion) => {
    if (!bindLicId || !assetId) return
    setBusy(true)
    try {
      const existing = (ver.licenses || []).map((l) => ({
        license_id: l.license_id,
        scope_note: l.scope_note,
      }))
      if (!existing.some((x) => x.license_id === bindLicId)) {
        existing.push({ license_id: bindLicId, scope_note: '人工复核关联' })
      }
      await api.assignVersionLicenses(ver.id, existing)
      await showToast('success', locale === 'zh' ? '已关联版权许可' : 'License linked')
      setBindLicId('')
      await loadDetail(assetId)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const handleUploadNewVersion = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !displayAsset) return
    setUploadingVer(true)
    try {
      const up = await api.uploadFile(file, 'original')
      if (up.duplicate_digest) {
        await showToast(
          'warning',
          locale === 'zh'
            ? `同域摘要去重提示：该文件与素材 ${up.duplicate_asset_code} 摘要一致`
            : `Same-domain digest match with ${up.duplicate_asset_code}`,
        )
      }
      await api.createAssetVersion(displayAsset.id, {
        file_id: up.file.id,
        notes: verNotes || `上传新版本：${file.name}`,
      })
      setVerNotes('')
      await showToast('success', locale === 'zh' ? '新版本草稿已上传' : 'New version uploaded')
      await loadDetail(displayAsset.id)
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploadingVer(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      sizeClassName="md:max-w-[680px]"
      title={
        displayAsset ? `${displayAsset.code} · ${displayAsset.title}` : '素材详情'
      }
      description={
        displayAsset
          ? `${displayAsset.brand_title || ''} · ${displayAsset.series || displayAsset.type} · ${displayAsset.license_summary}`
          : undefined
      }
    >
      {loading && !displayAsset ? (
        <div className="space-y-3 py-6">
          <div className="h-44 rounded-xl bg-[var(--fill)] animate-pulse" />
          <div className="h-20 rounded-xl bg-[var(--fill)] animate-pulse" />
        </div>
      ) : displayAsset ? (
        <div className="space-y-5">
          {/* Preview + Core Metadata */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-5">
            <div className="sm:col-span-2 overflow-hidden rounded-xl bg-[var(--block-2)] aspect-[4/3] flex items-center justify-center p-2">
              <AuthImage
                fileId={displayAsset.preview_file_id}
                alt={displayAsset.title}
                assetType={displayAsset.type}
                className="h-full w-full rounded-lg"
              />
            </div>
            <div className="sm:col-span-3 space-y-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge status={displayAsset.status} />
                <StatusBadge status={displayAsset.license_status} />
                {displayAsset.current_version_no ? (
                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)] tabular-nums">
                    v{displayAsset.current_version_no}
                  </span>
                ) : null}
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-2)]">
                {displayAsset.license_summary}
              </p>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                <div>
                  <dt className="text-[var(--text-3)]">
                    {locale === 'zh' ? '尺寸 / 色彩' : 'Dimensions'}
                  </dt>
                  <dd className="font-medium text-[var(--text)] tabular-nums">
                    {displayAsset.width && displayAsset.height
                      ? `${displayAsset.width}×${displayAsset.height}px`
                      : '—'}{' '}
                    · {displayAsset.color_mode}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-3)]">
                    {locale === 'zh' ? '格式 / 大小' : 'Format / Size'}
                  </dt>
                  <dd className="font-medium text-[var(--text)] uppercase tabular-nums">
                    {displayAsset.detected_kind || '—'} ·{' '}
                    {formatBytes(displayAsset.byte_size)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-3)]">
                    {locale === 'zh' ? '原作者 / 来源' : 'Author / Source'}
                  </dt>
                  <dd className="font-medium text-[var(--text)] truncate">
                    {displayAsset.author_name || '—'} /{' '}
                    {displayAsset.source_origin || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-3)]">
                    {locale === 'zh' ? '活动 / 系列' : 'Campaign'}
                  </dt>
                  <dd className="font-medium text-[var(--text)] truncate">
                    {displayAsset.campaign_tag || displayAsset.series || '—'}
                  </dd>
                </div>
              </dl>
              {displayAsset.relations && displayAsset.relations.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {displayAsset.relations.map((rel) => (
                    <span
                      key={rel.id}
                      className="inline-flex items-center gap-1 rounded-md bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--info-text)]"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {rel.source}: {rel.external_key}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Rights-Verified Download Bar (Authorization restriction sits right beside Download) */}
          {activeVer && (
            <div className="rounded-xl bg-[var(--block-2)] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  {displayAsset.external_allowed ? (
                    <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 text-[var(--warning-text)]" />
                  )}
                  <span>
                    {locale === 'zh'
                      ? '选择使用用途并核验版权下载'
                      : 'Select Purpose for Rights-Verified Download'}
                  </span>
                </div>
                <span className="text-[11px] text-[var(--text-3)]">
                  {displayAsset.license_summary}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <AppSelect
                  value={dlPurpose}
                  onValueChange={setDlPurpose}
                  options={[
                    { value: 'internal_design', label: locale === 'zh' ? '内部设计使用' : 'Internal Design' },
                    { value: 'marketing_digital', label: locale === 'zh' ? '数字媒体投放' : 'Digital Marketing' },
                    { value: 'print_collateral', label: locale === 'zh' ? '印刷物料制作' : 'Print Collateral' },
                    { value: 'partner_distribution', label: locale === 'zh' ? '外部渠道再分发' : 'Partner Redistribution' },
                  ]}
                />
                <AppSelect
                  value={dlTerritory}
                  onValueChange={setDlTerritory}
                  options={[
                    { value: 'CN', label: locale === 'zh' ? '中国大陆 (CN)' : 'China (CN)' },
                    { value: 'APAC', label: locale === 'zh' ? '亚太 (APAC)' : 'APAC' },
                    { value: 'GLOBAL', label: locale === 'zh' ? '全球 (GLOBAL)' : 'GLOBAL' },
                  ]}
                />
                <AppSelect
                  value={dlMedia}
                  onValueChange={setDlMedia}
                  options={[
                    { value: 'digital', label: locale === 'zh' ? '数字渠道' : 'Digital' },
                    { value: 'ecommerce', label: locale === 'zh' ? '电商平台' : 'E-commerce' },
                    { value: 'print', label: locale === 'zh' ? '线下印刷' : 'Print' },
                    { value: 'social', label: locale === 'zh' ? '社交媒体' : 'Social' },
                  ]}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <p className="text-[11px] text-[var(--text-3)]">
                  {activeVer.detected_kind === 'psd' || activeVer.detected_kind === 'ai'
                    ? locale === 'zh'
                      ? '源文件仅提供原件受控下载与配套预览，不做虚假格式转换'
                      : 'Source file supports original download + separate preview only'
                    : locale === 'zh'
                      ? '下载响应强制 attachment 与 nosniff，记录审计与版本快照'
                      : 'Downloads enforce attachment + nosniff and audit logging'}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDownload(activeVer)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {locale === 'zh'
                      ? `核验并下载原件 v${activeVer.version_no}`
                      : `Verify & Download v${activeVer.version_no}`}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Font Seat Policy Panel */}
          {activeVer?.font_policy && (
            <div className="border-t border-[var(--separator)] pt-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[var(--text)]">
                  {locale === 'zh' ? '字体使用策略与内部具名席位' : 'Font Usage Policy & Named Seats'}
                </h4>
                <span className="text-xs font-semibold text-[var(--primary-text)] tabular-nums">
                  {activeVer.font_policy.seats_used} / {activeVer.font_policy.seat_limit}{' '}
                  {locale === 'zh' ? '席位已分配' : 'seats'}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                <div
                  className="h-full rounded-full bg-[var(--brand)] transition-all"
                  style={{
                    width: `${Math.min(100, activeVer.font_policy.seat_limit > 0 ? (activeVer.font_policy.seats_used / activeVer.font_policy.seat_limit) * 100 : 0)}%`,
                  }}
                />
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <StatusBadge
                  status={activeVer.font_policy.internal_use_allowed ? 'active' : 'revoked'}
                  label={activeVer.font_policy.internal_use_allowed ? '允许内部设计使用' : '禁止内部使用'}
                />
                <StatusBadge
                  status={activeVer.font_policy.external_file_allowed ? 'active' : 'withdrawn'}
                  label={activeVer.font_policy.external_file_allowed ? '允许外发字体原件' : '禁止对外分发字体原件'}
                />
              </div>
              {activeVer.font_policy.seats && activeVer.font_policy.seats.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {activeVer.font_policy.seats.map((seat) => (
                    <span
                      key={seat.id}
                      className="rounded-md bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                    >
                      {seat.user_name} (#{seat.user_id})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Local Safe Renditions (PNG/JPEG) */}
          {activeVer && (
            <div className="border-t border-[var(--separator)] pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                  <span>
                    {locale === 'zh'
                      ? '本地安全衍生图预设'
                      : 'Local Safe Rendition Presets'}
                  </span>
                </h4>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <AppSelect
                    value={selectedPresetId}
                    onValueChange={(v) => {
                      setSelectedPresetId(v)
                      setRendPreview(null)
                    }}
                    placeholder={locale === 'zh' ? '选择衍生规格预设' : 'Select preset'}
                    options={presets.map((p) => ({
                      value: p.id,
                      label: `${p.title} (${p.width}×${p.height} ${p.format.toUpperCase()})`,
                    }))}
                  />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || !selectedPresetId}
                    onClick={() => handlePreviewRendition(activeVer)}
                    className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] dam-hover-fill disabled:opacity-50"
                  >
                    {locale === 'zh' ? '预检边界' : 'Preview'}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !selectedPresetId}
                    onClick={() => handleCreateRendition(activeVer)}
                    className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
                  >
                    {locale === 'zh' ? '生成衍生图' : 'Render'}
                  </button>
                </div>
              </div>

              {rendPreview && (
                <div
                  className={`rounded-xl p-3 text-xs space-y-1 ${
                    rendPreview.eligible
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  }`}
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    {rendPreview.eligible ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {rendPreview.eligible
                        ? `可安全渲染 ${rendPreview.target_width}×${rendPreview.target_height}（源图 ${rendPreview.source_width}×${rendPreview.source_height}）`
                        : '当前素材不满足本地衍生条件'}
                    </span>
                  </div>
                  {rendPreview.block_reasons.map((r, i) => (
                    <p key={i}>• {r}</p>
                  ))}
                  {rendPreview.warnings.map((w, i) => (
                    <p key={i} className="opacity-85">
                      提示：{w}
                    </p>
                  ))}
                </div>
              )}

              {activeVer.renditions && activeVer.renditions.length > 0 && (
                <div className="space-y-1.5">
                  {activeVer.renditions.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text)] truncate">
                          {r.preset_title || r.preset_code}
                        </div>
                        <div className="text-[11px] text-[var(--text-3)] tabular-nums">
                          {r.width}×{r.height} · {(r.format || '').toUpperCase()} ·{' '}
                          {formatBytes(r.byte_size)}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <StatusBadge status={r.status} />
                        {r.status === 'ready' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDownload(activeVer, r.preset_id)}
                            className="inline-flex h-7 items-center gap-1 rounded-md bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] dam-hover-fill"
                          >
                            <Download className="h-3 w-3" />
                            <span>{locale === 'zh' ? '下载' : 'Get'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Version History & Lifecycle */}
          <div className="border-t border-[var(--separator)] pt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <Layers className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                <span>
                  {locale === 'zh'
                    ? '不可变版本历史与版权绑定'
                    : 'Immutable Versions & Licenses'}
                </span>
              </h4>
              <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] dam-hover-fill">
                <Upload className="h-3 w-3" />
                <span>
                  {uploadingVer
                    ? '上传中…'
                    : locale === 'zh'
                      ? '上传新版本'
                      : 'New Version'}
                </span>
                <input
                  type="file"
                  className="hidden"
                  onChange={handleUploadNewVersion}
                  disabled={uploadingVer}
                />
              </label>
            </div>

            <div className="space-y-2.5">
              {(displayAsset.versions || []).map((v) => (
                <div
                  key={v.id}
                  className="rounded-xl bg-[var(--block-2)] p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--text)] tabular-nums">
                        v{v.version_no}
                      </span>
                      <StatusBadge status={v.status} />
                      <span className="text-[11px] text-[var(--text-3)]">
                        {v.author_name}
                        {v.reviewer_name ? ` · 审核：${v.reviewer_name}` : ''}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--text-3)]">
                      SHA256: {v.digest.slice(0, 12)}…
                    </span>
                  </div>
                  {v.notes && (
                    <p className="text-[var(--text-2)]">{v.notes}</p>
                  )}
                  {v.withdrawn_reason && (
                    <p className="text-[var(--danger-text)]">
                      撤回原因：{v.withdrawn_reason}
                    </p>
                  )}
                  {/* Bound licenses */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(v.licenses || []).map((l) => (
                      <span
                        key={l.license_id}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--block)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                      >
                        {l.license_code} ({l.valid_to})
                        <StatusBadge status={l.status} />
                      </span>
                    ))}
                    {(!v.licenses || v.licenses.length === 0) && (
                      <span className="text-[11px] text-[var(--warning-text)]">
                        未绑定许可（禁止外发）
                      </span>
                    )}
                  </div>
                  {/* Actions row */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {v.allowed_actions?.includes('submit') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleVersionAction(v, 'submit')}
                        className="h-7 rounded-md bg-[var(--info-soft)] px-2.5 text-[11px] font-medium text-[var(--info-text)]"
                      >
                        送审
                      </button>
                    )}
                    {v.allowed_actions?.includes('review') && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleVersionAction(v, 'approve')}
                          className="h-7 rounded-md bg-[var(--primary-soft)] px-2.5 text-[11px] font-medium text-[var(--primary-text)]"
                        >
                          审核通过
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleVersionAction(v, 'return')}
                          className="h-7 rounded-md bg-[var(--warning-soft)] px-2.5 text-[11px] font-medium text-[var(--warning-text)]"
                        >
                          退回
                        </button>
                      </>
                    )}
                    {v.allowed_actions?.includes('activate') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleVersionAction(v, 'activate')}
                        className="h-7 rounded-md bg-[var(--brand)] px-2.5 text-[11px] font-medium text-white"
                      >
                        激活推荐版
                      </button>
                    )}
                    {v.allowed_actions?.includes('withdraw') && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleVersionAction(v, 'withdraw')}
                        className="h-7 rounded-md bg-[var(--danger-soft)] px-2.5 text-[11px] font-medium text-[var(--danger-text)]"
                      >
                        撤回版本
                      </button>
                    )}
                    {v.allowed_actions?.includes('assign_licenses') &&
                      licenses.length > 0 && (
                        <div className="ml-auto flex items-center gap-1.5">
                          <div className="w-40">
                            <AppSelect
                              value={bindLicId}
                              onValueChange={setBindLicId}
                              placeholder="关联许可…"
                              options={licenses.map((l) => ({
                                value: l.id,
                                label: `${l.code} (${l.status})`,
                              }))}
                            />
                          </div>
                          <button
                            type="button"
                            disabled={busy || !bindLicId}
                            onClick={() => handleBindLicense(v)}
                            className="h-8 rounded-md bg-[var(--fill-button)] px-2.5 text-[11px] font-medium text-[var(--text)] disabled:opacity-40"
                          >
                            绑定
                          </button>
                        </div>
                      )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Historical Download Audit Trail (BR-05) */}
          <div className="border-t border-[var(--separator)] pt-4 space-y-2">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
              <History className="h-3.5 w-3.5 text-[var(--text-3)]" />
              <span>
                {locale === 'zh'
                  ? '历史下载追溯（锁定当时版本）'
                  : 'Immutable Download Trail'}
              </span>
            </h4>
            {history.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">暂无内部下载记录</p>
            ) : (
              <div className="space-y-1.5">
                {history.slice(0, 8).map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[var(--text)]">
                        {h.user_name}
                      </span>
                      <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums">
                        v{h.version_no}
                      </span>
                      <span className="text-[var(--text-2)]">{h.purpose}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge
                        status={h.granted ? 'verified' : 'revoked'}
                        label={h.granted ? '已放行' : '已阻断'}
                      />
                      <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                        {h.created_at.slice(0, 10)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </Drawer>
  )
}
