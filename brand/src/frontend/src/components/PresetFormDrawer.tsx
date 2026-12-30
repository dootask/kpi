import { useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'

export function PresetFormDrawer({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}) {
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [width, setWidth] = useState('1080')
  const [height, setHeight] = useState('1080')
  const [fit, setFit] = useState('crop')
  const [format, setFormat] = useState('jpeg')
  const [background, setBackground] = useState('#FFFFFF')
  const [quality, setQuality] = useState('90')
  const [watermark, setWatermark] = useState('none')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim() || !title.trim()) return
    setSaving(true)
    try {
      await api.createPreset({
        code: code.trim(),
        title: title.trim(),
        width: Number(width) || 800,
        height: Number(height) || 800,
        fit,
        focal_x: 0.5,
        focal_y: 0.5,
        format,
        background,
        quality: Number(quality) || 90,
        watermark_policy: watermark,
      })
      await showToast('success', '衍生规格预设已创建')
      setCode('')
      setTitle('')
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
      title="新建本地衍生图预设"
      description="仅处理白名单 PNG/JPEG，严格限制像素与内存预算，按参数摘要自动去重"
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
            form="dam-preset-form"
            disabled={saving}
            className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
          >
            {saving ? '保存中…' : '创建预设'}
          </button>
        </>
      }
    >
      <form id="dam-preset-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">预设编码 *</label>
            <input
              className="dam-input"
              placeholder="SOCIAL-1080"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">预设名称 *</label>
            <input
              className="dam-input"
              placeholder="社媒方图 1080×1080"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">宽度 (px)</label>
            <input
              type="number"
              min={16}
              max={4096}
              className="dam-input tabular-nums"
              value={width}
              onChange={(e) => setWidth(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">高度 (px)</label>
            <input
              type="number"
              min={16}
              max={4096}
              className="dam-input tabular-nums"
              value={height}
              onChange={(e) => setHeight(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">裁切 / 适配模式</label>
            <AppSelect
              value={fit}
              onValueChange={setFit}
              options={[
                { value: 'crop', label: '中心焦点裁切 (crop)' },
                { value: 'contain', label: '等比完整适配 (contain)' },
                { value: 'cover', label: '铺满覆盖 (cover)' },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">输出格式</label>
            <AppSelect
              value={format}
              onValueChange={setFormat}
              options={[
                { value: 'jpeg', label: 'JPEG' },
                { value: 'png', label: 'PNG' },
              ]}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">背景填充色</label>
            <input
              className="dam-input font-mono"
              value={background}
              onChange={(e) => setBackground(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">水印策略</label>
            <AppSelect
              value={watermark}
              onValueChange={setWatermark}
              options={[
                { value: 'none', label: '无水印' },
                { value: 'corner_tag', label: '右下角轻标' },
                { value: 'subtle_text', label: '全图微淡斜纹' },
              ]}
            />
          </div>
        </div>
      </form>
    </Drawer>
  )
}
