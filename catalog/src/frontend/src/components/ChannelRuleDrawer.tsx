import { useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'

export default function ChannelRuleDrawer({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}) {
  const { t, locale } = useI18n()
  const [channelCode, setChannelCode] = useState('')
  const [channelName, setChannelName] = useState('')
  const [maxTitle, setMaxTitle] = useState('80')
  const [reqPrimary, setReqPrimary] = useState(true)
  const [reqLicense, setReqLicense] = useState(true)
  const [reqEn, setReqEn] = useState(false)
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!channelCode.trim() || !channelName.trim()) return
    setBusy(true)
    try {
      await api.createChannelRuleDraft({
        channel_code: channelCode.trim().toUpperCase(),
        channel_name: channelName.trim(),
        schema: {
          required_locales: reqEn ? ['en-US'] : ['zh-CN'],
          required_sku_fields: reqEn ? ['en_title', 'en_material'] : ['zh_material', 'barcode'],
          required_spu_fields: reqEn ? [] : ['title_zh'],
          require_primary_image: reqPrimary,
          min_image_width: 600,
          min_image_height: 600,
          max_title_length: parseInt(maxTitle, 10) || 80,
          require_valid_barcode: true,
          require_valid_license: reqLicense,
          forbidden_fields: ['internal_cost_cents', 'procurement_note'],
        },
        mappings: [
          { source_field: 'sku_code', target_field: 'channel_sku', transform_rule: 'upper' },
          { source_field: 'barcode', target_field: 'ean_barcode', transform_rule: 'prefix_zero_text' },
        ],
      })
      void showToast('success', locale === 'zh' ? '渠道规则草稿已创建' : 'Channel rule draft created')
      setChannelCode('')
      setChannelName('')
      onOpenChange(false)
      onCreated()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : 'Failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={t('newRule')}
      description={locale === 'zh' ? '定义渠道必填、图片尺寸与有限安全映射规则' : 'Define channel completeness & finite field mappings'}
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)]"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            form="cat-channel-rule-form"
            disabled={busy}
            className="inline-flex h-10 md:h-8 items-center rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white cat-hover-primary"
          >
            {busy ? t('saving') : t('saveDraft')}
          </button>
        </>
      }
    >
      <form id="cat-channel-rule-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '渠道编码 *' : 'Channel Code *'}
            </label>
            <input
              type="text"
              required
              value={channelCode}
              onChange={(e) => setChannelCode(e.target.value)}
              placeholder="MINI_PROGRAM"
              className="cat-input font-mono"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {locale === 'zh' ? '渠道名称 *' : 'Channel Name *'}
            </label>
            <input
              type="text"
              required
              value={channelName}
              onChange={(e) => setChannelName(e.target.value)}
              placeholder={locale === 'zh' ? '微信小程序商城' : 'Mini Program Store'}
              className="cat-input"
            />
          </div>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
            {locale === 'zh' ? '标题最大字符数' : 'Max Title Length'}
          </label>
          <input
            type="number"
            value={maxTitle}
            onChange={(e) => setMaxTitle(e.target.value)}
            className="cat-input font-mono"
          />
        </div>
        <div className="space-y-2.5 pt-1 text-xs text-[var(--text)]">
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={reqPrimary} onChange={(e) => setReqPrimary(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
            <span>{locale === 'zh' ? '要求每个活跃 SKU 具备主图（≥600×600）' : 'Require primary image per active SKU (≥600×600)'}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={reqLicense} onChange={(e) => setReqLicense(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
            <span>{locale === 'zh' ? '分发前强制校验媒体版权许可有效' : 'Require valid media license before distribution'}</span>
          </label>
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={reqEn} onChange={(e) => setReqEn(e.target.checked)} className="h-4 w-4 accent-[var(--brand)]" />
            <span>{locale === 'zh' ? '英文渠道（要求 en-US 标题与材质，不接受中文回退）' : 'English channel (requires en-US title & material, no fallback)'}</span>
          </label>
        </div>
      </form>
    </Drawer>
  )
}
