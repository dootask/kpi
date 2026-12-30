import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, PackageCheck } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api, fetchAuthorizedBlobUrl } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ChannelRuleVersion, Product, ValidationResult } from '@/lib/types'

export default function ExportDrawer({
  open,
  onOpenChange,
  products,
  rules,
  initialProductId,
  initialSkuFilter,
  onExported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  products: Product[]
  rules: ChannelRuleVersion[]
  initialProductId?: string
  initialSkuFilter?: string[]
  onExported: () => void
}) {
  const { t, locale } = useI18n()
  const publishedProducts = products.filter((p) => p.current_revision_id)
  const publishedRules = rules.filter((r) => r.status === 'published')

  const [productId, setProductId] = useState('')
  const [channelCode, setChannelCode] = useState('')
  const [format, setFormat] = useState<'zip' | 'json' | 'csv'>('zip')
  const [skuFilterText, setSkuFilterText] = useState('')
  const [preview, setPreview] = useState<{
    can_export: boolean
    sku_count: number
    revision_no: number
    validation: ValidationResult
  } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setPreview(null)
    if (initialProductId) {
      setProductId(initialProductId)
    } else if (publishedProducts.length > 0) {
      setProductId(publishedProducts[0].id)
    }
    if (publishedRules.length > 0 && !channelCode) {
      setChannelCode(publishedRules[0].channel_code)
    }
    setSkuFilterText((initialSkuFilter || []).join(', '))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialProductId, initialSkuFilter])

  const parsedFilter = () =>
    skuFilterText
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)

  const handlePreview = async () => {
    if (!productId || !channelCode) return
    setBusy(true)
    try {
      const res = await api.previewChannelExport({
        product_id: productId,
        channel_code: channelCode,
        format,
        sku_filter: parsedFilter(),
      })
      setPreview(res)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Preview failed')
    } finally {
      setBusy(false)
    }
  }

  const handleBuild = async () => {
    if (!productId || !channelCode) return
    const ok = await confirmAction({
      title: t('exportPkg'),
      content: locale === 'zh'
        ? `确认为所选已发布版本构建 ${format.toUpperCase()} 渠道导出包？导出就绪仅表示文件生成，不代表平台已上架。`
        : `Build ${format.toUpperCase()} channel export package from the frozen published revision?`,
    })
    if (!ok) return
    setBusy(true)
    try {
      const exp = await api.createChannelExport({
        product_id: productId,
        channel_code: channelCode,
        format,
        sku_filter: parsedFilter(),
      })
      void showToast('success', locale === 'zh' ? '渠道导出包构建就绪' : 'Channel export package ready')
      onExported()
      if (exp.download_url) {
        const blobUrl = await fetchAuthorizedBlobUrl(exp.download_url)
        const a = document.createElement('a')
        a.href = blobUrl
        a.download = `${exp.product_code || 'catalog'}_${exp.channel_code}.${exp.format}`
        a.click()
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10000)
      }
      onOpenChange(false)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('exportPkg')}
      description={locale === 'zh' ? '仅基于冻结发布版构建流式 CSV / JSON / 图片 ZIP 包' : 'Builds streaming CSV/JSON/ZIP from frozen revisions'}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] cat-hover-fill"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={busy || !productId || !channelCode}
            onClick={() => void handlePreview()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] cat-hover-fill disabled:opacity-50"
          >
            <PackageCheck className="h-3.5 w-3.5" />
            <span>{locale === 'zh' ? '导出前校验' : 'Pre-flight Check'}</span>
          </button>
          <button
            type="button"
            disabled={busy || !preview?.can_export}
            onClick={() => void handleBuild()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cat-hover-primary disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{locale === 'zh' ? '生成并下载包' : 'Build & Download'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '已发布商品（仅允许导出已冻结发布版）' : 'Published Product'}
          </label>
          <AppSelect
            value={productId}
            onValueChange={(v) => {
              setProductId(v)
              setPreview(null)
            }}
            options={publishedProducts.map((p) => ({
              value: p.id,
              label: `${p.code} ${p.title} (v${p.current_revision_no})`,
            }))}
            placeholder={locale === 'zh' ? '暂无已发布商品' : 'No published products'}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '目标渠道（已发布规则版）' : 'Target Channel'}
            </label>
            <AppSelect
              value={channelCode}
              onValueChange={(v) => {
                setChannelCode(v)
                setPreview(null)
              }}
              options={publishedRules.map((r) => ({
                value: r.channel_code,
                label: `${r.channel_name} (${r.channel_code} v${r.version_no})`,
              }))}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '导出格式' : 'Format'}
            </label>
            <AppSelect
              value={format}
              onValueChange={(v) => setFormat(v as 'zip' | 'json' | 'csv')}
              options={[
                { value: 'zip', label: 'ZIP (manifest.json + CSV + 图片)' },
                { value: 'json', label: 'JSON (含映射与摘要清单)' },
                { value: 'csv', label: 'CSV (UTF-8 BOM / 保前导零)' },
              ]}
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '限定导出 SKU（可选，用于平台部分拒绝后局部重导）' : 'SKU Filter (optional, for targeted re-export)'}
          </label>
          <input
            type="text"
            value={skuFilterText}
            onChange={(e) => {
              setSkuFilterText(e.target.value)
              setPreview(null)
            }}
            placeholder="MUG-CL-320"
            className="cat-input font-mono"
          />
        </div>

        {preview && (
          <div className="space-y-2.5 rounded-xl bg-[var(--block-2)] p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {preview.can_export ? (
                  <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-[var(--danger-text)]" />
                )}
                <span className="font-semibold">
                  {preview.can_export
                    ? (locale === 'zh' ? '校验通过，允许构建导出包' : 'Validation passed — ready to build')
                    : (locale === 'zh' ? '存在阻断项，已阻止渠道导出' : 'Blocked by validation or license issues')}
                </span>
              </div>
              <StatusBadge tone={preview.can_export ? 'primary' : 'danger'}>
                {preview.validation.satisfied_count}/{preview.validation.total_count} (
                {preview.validation.completeness_pct.toFixed(2)}%)
              </StatusBadge>
            </div>
            {preview.validation.issues.length > 0 && (
              <ul className="space-y-1 text-[var(--danger-text)]">
                {preview.validation.issues.map((iss, idx) => (
                  <li key={idx}>• {iss.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Drawer>
  )
}
