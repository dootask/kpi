import { useEffect, useState } from 'react'
import { AlertTriangle, Upload } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Brand, FileRecord } from '@/lib/types'

interface AssetFormDrawerProps {
  open: boolean
  brands: Brand[]
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}

export function AssetFormDrawer({
  open,
  brands,
  onOpenChange,
  onCreated,
}: AssetFormDrawerProps) {
  const { locale } = useI18n()
  const [brandId, setBrandId] = useState('')
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [type, setType] = useState('photo')
  const [series, setSeries] = useState('')
  const [campaignTag, setCampaignTag] = useState('')
  const [tagsRaw, setTagsRaw] = useState('')
  const [colorMode, setColorMode] = useState('RGB')
  const [sourceOrigin, setSourceOrigin] = useState('')
  const [externalKey, setExternalKey] = useState('')
  const [notes, setNotes] = useState('')
  const [uploadedFile, setUploadedFile] = useState<FileRecord | null>(null)
  const [previewFile, setPreviewFile] = useState<FileRecord | null>(null)
  const [dupCode, setDupCode] = useState('')
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setBrandId((prev) => prev || brands[0]?.id || '')
    }
  }, [open, brands])

  const resetForm = () => {
    setCode('')
    setTitle('')
    setType('photo')
    setSeries('')
    setCampaignTag('')
    setTagsRaw('')
    setColorMode('RGB')
    setSourceOrigin('')
    setExternalKey('')
    setNotes('')
    setUploadedFile(null)
    setPreviewFile(null)
    setDupCode('')
  }

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    category: 'original' | 'preview',
  ) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const res = await api.uploadFile(file, category)
      if (category === 'original') {
        setUploadedFile(res.file)
        setDupCode(res.duplicate_digest ? res.duplicate_asset_code : '')
        if (!title) {
          setTitle(file.name.replace(/\.[^.]+$/, ''))
        }
      } else {
        setPreviewFile(res.file)
      }
      await showToast('success', locale === 'zh' ? '文件安全校验通过并已上传' : 'File validated & uploaded')
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setUploading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim() || !title.trim()) {
      await showToast('warning', locale === 'zh' ? '请填写素材编码与标题' : 'Code and title are required')
      return
    }
    setSaving(true)
    try {
      await api.createAssetDraft({
        brand_id: brandId,
        code: code.trim(),
        title: title.trim(),
        type,
        series: series.trim(),
        campaign_tag: campaignTag.trim(),
        tags: tagsRaw
          .split(/[,，|]/)
          .map((s) => s.trim())
          .filter(Boolean),
        color_mode: colorMode,
        source_origin: sourceOrigin.trim() || '内部设计',
        external_source: externalKey.trim() ? 'catalog' : '',
        external_key: externalKey.trim(),
        file_id: uploadedFile?.id || '',
        preview_file_id: previewFile?.id || '',
        notes: notes.trim(),
      })
      await showToast('success', locale === 'zh' ? '素材草稿已创建' : 'Asset draft created')
      resetForm()
      onOpenChange(false)
      onCreated()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={locale === 'zh' ? '收录新品牌素材草稿' : 'New Brand Asset Draft'}
      description={
        locale === 'zh'
          ? '支持安全 SVG/PNG/JPEG/PSD/AI/字体原件，自动检测同域摘要去重'
          : 'Supports safe SVG/PNG/JPEG/PSD/AI/Fonts with same-domain SHA-256 dedup'
      }
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] dam-hover-fill"
          >
            {locale === 'zh' ? '取消' : 'Cancel'}
          </button>
          <button
            type="submit"
            form="dam-asset-form"
            disabled={saving || uploading}
            className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
          >
            {saving
              ? '提交中…'
              : locale === 'zh'
                ? '保存素材草稿'
                : 'Save Draft'}
          </button>
        </>
      }
    >
      <form id="dam-asset-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '所属品牌' : 'Brand'}
            </label>
            <AppSelect
              value={brandId}
              onValueChange={setBrandId}
              options={brands.map((b) => ({
                value: b.id,
                label: `${b.title} (${b.code})`,
              }))}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '素材类型' : 'Type'}
            </label>
            <AppSelect
              value={type}
              onValueChange={setType}
              options={[
                { value: 'logo', label: 'Logo 标识' },
                { value: 'photo', label: '产品 / 场景图' },
                { value: 'poster', label: '海报源文件' },
                { value: 'font', label: '字体包' },
                { value: 'vector', label: '矢量原件' },
                { value: 'source_file', label: '设计源文件' },
                { value: 'guideline', label: 'VI 规范文档' },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '素材编码 *' : 'Asset Code *'}
            </label>
            <input
              className="dam-input"
              placeholder="例如 BR-SUMMER-01"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '素材标题 *' : 'Title *'}
            </label>
            <input
              className="dam-input"
              placeholder="例如 夏季随行杯主视觉图"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '系列 / 活动' : 'Series / Campaign'}
            </label>
            <input
              className="dam-input"
              placeholder="例如 2027夏季焕新"
              value={campaignTag}
              onChange={(e) => setCampaignTag(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '色彩模式' : 'Color Mode'}
            </label>
            <AppSelect
              value={colorMode}
              onValueChange={setColorMode}
              options={[
                { value: 'RGB', label: 'RGB（数字屏显）' },
                { value: 'CMYK', label: 'CMYK（印刷专用）' },
                { value: 'RGB/CMYK', label: 'RGB / CMYK 双规范' },
                { value: 'N/A', label: '不适用（字体/文档）' },
              ]}
            />
          </div>
        </div>

        {/* File uploads */}
        <div className="space-y-2 border-t border-[var(--separator)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '上传原件（安全魔数与 SVG 校验）' : 'Upload Master File'}
            </span>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] dam-hover-fill">
              <Upload className="h-3.5 w-3.5" />
              <span>{uploading ? '校验上传中…' : '选择原件'}</span>
              <input
                type="file"
                className="hidden"
                onChange={(e) => handleFileChange(e, 'original')}
                disabled={uploading}
              />
            </label>
          </div>
          {uploadedFile && (
            <div className="rounded-lg bg-[var(--block-2)] px-3 py-2 text-xs text-[var(--text-2)]">
              已上传：{uploadedFile.original_name} ({uploadedFile.detected_kind.toUpperCase()}
              {uploadedFile.width ? ` · ${uploadedFile.width}×${uploadedFile.height}` : ''})
            </div>
          )}
          {dupCode && (
            <div className="flex items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning-text)]">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                同域 SHA-256 摘要去重提示：已存在相同文件摘要（{dupCode}），建议核实是否需归并版本。
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs text-[var(--text-3)]">
              {locale === 'zh'
                ? '可选：为 PSD/AI 源文件上传独立 PNG/JPEG 预览图'
                : 'Optional: separate PNG/JPEG preview for PSD/AI'}
            </span>
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] dam-hover-fill">
              <Upload className="h-3.5 w-3.5" />
              <span>{previewFile ? previewFile.original_name : '上传预览图'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg"
                className="hidden"
                onChange={(e) => handleFileChange(e, 'preview')}
                disabled={uploading}
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 border-t border-[var(--separator)] pt-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '标签（逗号分隔）' : 'Tags'}
            </label>
            <input
              className="dam-input"
              placeholder="主图, 电商, 高清"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '关联外部商品号（选填）' : 'External Product Ref'}
            </label>
            <input
              className="dam-input"
              placeholder="例如 SPU-CUP-001"
              value={externalKey}
              onChange={(e) => setExternalKey(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '来源与版本备注' : 'Origin & Notes'}
          </label>
          <textarea
            className="dam-textarea"
            placeholder="说明素材来源、拍摄批次或使用注意事项…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </form>
    </Drawer>
  )
}
