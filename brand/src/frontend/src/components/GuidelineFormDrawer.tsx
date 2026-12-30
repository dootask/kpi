import { useState } from 'react'
import { AppSelect } from '@/components/AppSelect'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Brand } from '@/lib/types'

export function GuidelineFormDrawer({
  open,
  brands,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  brands: Brand[]
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}) {
  const { locale } = useI18n()
  const [brandId, setBrandId] = useState(brands[0]?.id || '')
  const [title, setTitle] = useState('')
  const [clearSpace, setClearSpace] = useState(
    'Logo 四周最小安全留白不小于 2x 图形基准高度',
  )
  const [minSize, setMinSize] = useState('印刷 >= 24mm；数字端 >= 96px')
  const [primaryHex, setPrimaryHex] = useState('#2E6B4E')
  const [primaryName, setPrimaryName] = useState('品牌松绿')
  const [dontText, setDontText] = useState(
    '禁止非等比拉伸变形\n禁止用低清位图放大冒充矢量\n禁止私自替换授权字体',
  )
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    setSaving(true)
    try {
      await api.createGuidelineDraft({
        brand_id: brandId || brands[0]?.id,
        title: title.trim(),
        rules: {
          colors: [
            {
              name: primaryName.trim() || '主色',
              role: '品牌主色',
              hex: primaryHex.trim() || '#2E6B4E',
              rgb: '46, 107, 78',
              cmyk: '78, 30, 68, 22',
              usage: '主视觉与包装主色',
            },
          ],
          clear_space: clearSpace.trim(),
          min_size: minSize.trim(),
          logo_variants: ['横版标准色', '横版反白色', '竖版组合标'],
          do_rules: ['优先使用审核激活的矢量原件', '保持安全留白与高对比度'],
          dont_rules: dontText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          typography_note: '严格遵循字体席位授权范围，对外交付须转曲。',
        },
      })
      await showToast('success', locale === 'zh' ? 'VI 规范草稿已创建' : 'Guideline draft created')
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
      title={locale === 'zh' ? '新建品牌 VI 规范版本' : 'New VI Guideline Draft'}
      description={
        locale === 'zh'
          ? '草稿经品牌负责人发布后生效，旧版自动标为已替代'
          : 'Draft takes effect after publishing; older versions remain immutable'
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
            form="dam-guideline-form"
            disabled={saving}
            className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
          >
            {saving ? '保存中…' : '创建规范草稿'}
          </button>
        </>
      }
    >
      <form id="dam-guideline-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">所属品牌</label>
          <AppSelect
            value={brandId || brands[0]?.id || ''}
            onValueChange={setBrandId}
            options={brands.map((b) => ({ value: b.id, label: b.title }))}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">规范版本标题 *</label>
          <input
            className="dam-input"
            placeholder="例如 禾光生活 VI 规范 2028 修订版"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">品牌主色名称</label>
            <input
              className="dam-input"
              value={primaryName}
              onChange={(e) => setPrimaryName(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">主色 HEX</label>
            <input
              className="dam-input font-mono"
              value={primaryHex}
              onChange={(e) => setPrimaryHex(e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">最小安全留白规范</label>
          <input
            className="dam-input"
            value={clearSpace}
            onChange={(e) => setClearSpace(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">最小应用尺寸</label>
          <input
            className="dam-input"
            value={minSize}
            onChange={(e) => setMinSize(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">禁用样例（每行一条）</label>
          <textarea
            className="dam-textarea"
            rows={4}
            value={dontText}
            onChange={(e) => setDontText(e.target.value)}
          />
        </div>
      </form>
    </Drawer>
  )
}
