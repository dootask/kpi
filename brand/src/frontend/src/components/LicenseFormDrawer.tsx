import { useState } from 'react'
import { Drawer } from '@/components/Drawer'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'

export function LicenseFormDrawer({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: () => void
}) {
  const { locale } = useI18n()
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [holder, setHolder] = useState('')
  const [validFrom, setValidFrom] = useState('2027-01-01')
  const [validTo, setValidTo] = useState('2028-03-31')
  const [territory, setTerritory] = useState('CN, APAC')
  const [media, setMedia] = useState('digital, ecommerce, print')
  const [projectScope, setProjectScope] = useState('')
  const [seatLimit, setSeatLimit] = useState('0')
  const [commercial, setCommercial] = useState(true)
  const [redistribution, setRedistribution] = useState(false)
  const [embedding, setEmbedding] = useState(false)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim() || !title.trim() || !holder.trim()) return
    setSaving(true)
    try {
      await api.createLicenseDraft({
        code: code.trim(),
        title: title.trim(),
        holder: holder.trim(),
        valid_from: validFrom,
        valid_to: validTo,
        territory: territory
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        media: media
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        project_scope: projectScope.trim(),
        commercial_allowed: commercial,
        redistribution_allowed: redistribution,
        embedding_allowed: embedding,
        seat_limit: Number(seatLimit) || 0,
      })
      await showToast(
        'success',
        locale === 'zh'
          ? '许可证草稿已录入（须经独立版权复核后方可外发）'
          : 'License draft created (requires independent review)',
      )
      setCode('')
      setTitle('')
      setHolder('')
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
      title={locale === 'zh' ? '登记新版权 / 字体许可证' : 'Register New License'}
      description={
        locale === 'zh'
          ? '新登记许可默认为待复核状态，须由非创建人的版权复核人核验原件后生效'
          : 'Starts unverified; requires independent copyright reviewer verification'
      }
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
            form="dam-license-form"
            disabled={saving}
            className="h-10 md:h-8 rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存许可草稿'}
          </button>
        </>
      }
    >
      <form id="dam-license-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">许可编码 *</label>
            <input
              className="dam-input"
              placeholder="LIC-SUMMER-2027"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">权利方 *</label>
            <input
              className="dam-input"
              placeholder="例如 青石商业摄影工作室"
              value={holder}
              onChange={(e) => setHolder(e.target.value)}
              required
            />
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-[var(--text-2)]">许可名称 *</label>
          <input
            className="dam-input"
            placeholder="例如 2027 夏季主视觉摄影商用授权"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1 min-w-0">
            <label className="text-xs font-medium text-[var(--text-2)]">生效日期 *</label>
            <input
              type="date"
              className="dam-input"
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1 min-w-0">
            <label className="text-xs font-medium text-[var(--text-2)]">截止日期 *</label>
            <input
              type="date"
              className="dam-input"
              value={validTo}
              onChange={(e) => setValidTo(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">授权地域</label>
            <input
              className="dam-input"
              value={territory}
              onChange={(e) => setTerritory(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">授权媒介</label>
            <input
              className="dam-input"
              value={media}
              onChange={(e) => setMedia(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">
              具名席位上限（0 = 不限）
            </label>
            <input
              type="number"
              min={0}
              className="dam-input tabular-nums"
              value={seatLimit}
              onChange={(e) => setSeatLimit(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-2)]">项目范围说明</label>
            <input
              className="dam-input"
              placeholder="例如 仅限春季经销商包"
              value={projectScope}
              onChange={(e) => setProjectScope(e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-2 border-t border-[var(--separator)] pt-3 text-xs">
          <label className="flex items-start gap-2 cursor-pointer">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                className="accent-[var(--brand)] h-4 w-4"
                checked={commercial}
                onChange={(e) => setCommercial(e.target.checked)}
              />
            </span>
            <span className="leading-5 text-[var(--text)]">允许商业传播使用</span>
          </label>
          <label className="flex items-start gap-2 cursor-pointer">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                className="accent-[var(--brand)] h-4 w-4"
                checked={redistribution}
                onChange={(e) => setRedistribution(e.target.checked)}
              />
            </span>
            <span className="leading-5 text-[var(--text)]">
              允许通过安全外链向经销商/外部伙伴再分发（字体类通常严禁勾选）
            </span>
          </label>
          <label className="flex items-start gap-2 cursor-pointer">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                className="accent-[var(--brand)] h-4 w-4"
                checked={embedding}
                onChange={(e) => setEmbedding(e.target.checked)}
              />
            </span>
            <span className="leading-5 text-[var(--text)]">允许嵌入数字端/PDF 文档</span>
          </label>
        </div>
      </form>
    </Drawer>
  )
}
