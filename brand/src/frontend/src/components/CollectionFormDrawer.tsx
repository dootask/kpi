import { useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { BrandAsset, RenditionPreset } from '@/lib/types'

export function CollectionFormDrawer({
  open,
  assets,
  presets,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  assets: BrandAsset[]
  presets: RenditionPreset[]
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}) {
  const { locale } = useI18n()
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [campaignName, setCampaignName] = useState('')
  const [description, setDescription] = useState('')
  const [selected, setSelected] = useState<
    Record<string, { presetId: string; includeOriginal: boolean }>
  >({})
  const [saving, setSaving] = useState(false)

  const toggleAsset = (a: BrandAsset) => {
    if (!a.current_version_id) return
    const vid = a.current_version_id
    setSelected((prev) => {
      if (prev[vid]) {
        const next = { ...prev }
        delete next[vid]
        return next
      }
      return {
        ...prev,
        [vid]: {
          presetId: a.type === 'photo' ? presets[0]?.id || '' : '',
          includeOriginal: a.type !== 'photo',
        },
      }
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const items = Object.entries(selected).map(([vid, cfg]) => ({
      asset_version_id: vid,
      preset_id: cfg.presetId,
      include_original: cfg.includeOriginal,
    }))
    if (!code.trim() || !title.trim() || items.length === 0) {
      await showToast('warning', '请填写编码、标题并至少选择 1 个固定素材版本')
      return
    }
    setSaving(true)
    try {
      await api.createCollection({
        code: code.trim(),
        title: title.trim(),
        campaign_name: campaignName.trim(),
        description: description.trim(),
        items,
      })
      await showToast('success', locale === 'zh' ? '精选集已创建' : 'Collection created')
      setCode('')
      setTitle('')
      setCampaignName('')
      setDescription('')
      setSelected({})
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
      title={locale === 'zh' ? '新建活动分发精选集' : 'New Campaign Collection'}
      description="精选集锁定具体素材版本与预设，外发前系统将逐项复核版权与字体限制"
      footer={
        <>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 md:h-8 rounded-lg bg-[var(--fill-button)] px-4 text-xs font-medium text-[var(--text)] dam-hover-fill"
          >
            取消
          </button>
          <button
            type="submit"
            form="dam-collection-form"
            disabled={saving}
            className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
          >
            {saving ? '创建中…' : '创建精选集'}
          </button>
        </>
      }
    >
      <form id="dam-collection-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">精选集编码 *</label>
            <input
              className="dam-input"
              placeholder="例如 BR-SUMMER-002"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">活动名称</label>
            <input
              className="dam-input"
              placeholder="例如 2027 夏季渠道焕新"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">精选集标题 *</label>
          <input
            className="dam-input"
            placeholder="例如 夏季媒体与经销商推广包"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">说明</label>
          <textarea
            className="dam-textarea"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="border-t border-[var(--separator)] pt-3 space-y-2">
          <div className="text-xs font-semibold text-[var(--text)]">
            选择固定素材版本（已选 {Object.keys(selected).length} 项）
          </div>
          <div className="space-y-2">
            {assets
              .filter((a) => a.current_version_id)
              .map((a) => {
                const vid = a.current_version_id!
                const checked = Boolean(selected[vid])
                return (
                  <div
                    key={a.id}
                    className="rounded-xl bg-[var(--block-2)] p-3 space-y-2"
                  >
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <span className="flex h-5 items-center">
                        <input
                          type="checkbox"
                          className="accent-[var(--brand)] h-4 w-4"
                          checked={checked}
                          onChange={() => toggleAsset(a)}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[var(--text)]">
                          <span>
                            {a.code} · {a.title} (v{a.current_version_no})
                          </span>
                          <StatusBadge status={a.license_status} />
                        </div>
                        <p className="text-[11px] text-[var(--text-3)]">
                          {a.license_summary}
                        </p>
                      </div>
                    </label>
                    {checked && a.type === 'photo' && (
                      <div className="pl-6">
                        <AppSelect
                          value={selected[vid].presetId}
                          onValueChange={(pid) =>
                            setSelected((prev) => ({
                              ...prev,
                              [vid]: { ...prev[vid], presetId: pid },
                            }))
                          }
                          options={[
                            { value: '', label: '仅使用原件' },
                            ...presets.map((p) => ({
                              value: p.id,
                              label: `衍生预设：${p.title}`,
                            })),
                          ]}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
          </div>
        </div>
      </form>
    </Drawer>
  )
}
