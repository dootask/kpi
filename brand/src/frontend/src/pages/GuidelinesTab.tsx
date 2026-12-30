import { useState } from 'react'
import {
  Ban,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Palette,
  Plus,
} from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api, fetchAuthorizedBlob, triggerBlobDownload } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { GuidelineVersion } from '@/lib/types'

export function GuidelinesTab({
  guidelines,
  onOpenNewGuideline,
  onRefresh,
}: {
  guidelines: GuidelineVersion[]
  onOpenNewGuideline: () => void
  onRefresh: () => void
}) {
  const { locale, t } = useI18n()
  const [copiedHex, setCopiedHex] = useState('')
  const [busyId, setBusyId] = useState('')

  const active =
    guidelines.find((g) => g.status === 'published') ?? guidelines[0] ?? null

  const copyColor = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex)
      setCopiedHex(hex)
      await showToast('success', `已复制色值 ${hex}`)
      window.setTimeout(() => setCopiedHex(''), 1400)
    } catch {
      await showToast('info', hex)
    }
  }

  const handlePublish = async (g: GuidelineVersion) => {
    const ok = await confirmAction({
      title: '发布此 VI 规范版本？',
      content: `发布「${g.title}」(v${g.version_no}) 后，当前已发布规范将自动标记为已替代，新版本立即作为全员推荐标准生效。`,
    })
    if (!ok) return
    setBusyId(g.id)
    try {
      await api.publishGuideline(g.id)
      await showToast('success', 'VI 规范版本已发布生效')
      onRefresh()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setBusyId('')
    }
  }

  const handleDownloadPdf = async (fileId: string) => {
    try {
      const { blob, fileName } = await fetchAuthorizedBlob(
        `/api/files/${fileId}/download`,
      )
      triggerBlobDownload(blob, fileName)
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text)]">
            {locale === 'zh' ? '品牌视觉规范（VI）与版本历史' : 'Brand VI Guidelines'}
          </h2>
          <p className="text-xs text-[var(--text-3)]">
            统一管理 Logo 正负形、安全留白、品牌色值、禁用样例与官方手册版本
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenNewGuideline}
          className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white dam-hover-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('newGuideline')}</span>
        </button>
      </div>

      {active && (
        <div className="space-y-4">
          {/* Active Guideline Overview Card */}
          <div className="rounded-2xl bg-[var(--block)] p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <BookOpen className="h-4 w-4 text-[var(--primary-text)]" />
                  <h3 className="text-base font-semibold text-[var(--text)]">
                    {active.title}
                  </h3>
                  <StatusBadge status={active.status} />
                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)] tabular-nums">
                    v{active.version_no}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-3)]">
                  品牌：{active.brand_title} · 起草：{active.author_name}
                  {active.publisher_name ? ` · 发布：${active.publisher_name}` : ''}
                </p>
              </div>
              {active.file_id && (
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(active.file_id!)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] dam-hover-fill"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>下载 VI 规范手册 PDF</span>
                </button>
              )}
            </div>

            {/* Color Palette */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <Palette className="h-3.5 w-3.5 text-[var(--primary-text)]" />
                <span>品牌标准色板（点击色块复制 HEX）</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(active.rules.colors || []).map((c) => (
                  <button
                    key={c.hex + c.name}
                    type="button"
                    onClick={() => copyColor(c.hex)}
                    className="flex flex-col overflow-hidden rounded-xl bg-[var(--block-2)] text-left transition-transform active:scale-[0.99]"
                  >
                    <div
                      className="h-16 w-full flex items-end justify-end p-2"
                      style={{ backgroundColor: c.hex }}
                    >
                      <span className="inline-flex items-center gap-1 rounded-md bg-black/35 px-2 py-0.5 font-mono text-[11px] font-medium text-white backdrop-blur-sm">
                        {copiedHex === c.hex ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {c.hex}
                      </span>
                    </div>
                    <div className="p-3 space-y-0.5">
                      <div className="text-xs font-semibold text-[var(--text)]">
                        {c.name}{' '}
                        <span className="font-normal text-[var(--text-3)]">
                          · {c.role}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-3)]">
                        RGB {c.rgb} · CMYK {c.cmyk}
                      </div>
                      <div className="text-[11px] text-[var(--text-2)] pt-0.5">
                        {c.usage}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Clear Space & Logo Variants */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-2">
                <div className="text-xs font-semibold text-[var(--text)]">
                  安全留白与最小尺寸
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-2)]">
                  {active.rules.clear_space}
                </p>
                <p className="text-xs leading-relaxed text-[var(--text-2)]">
                  {active.rules.min_size}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(active.rules.logo_variants || []).map((v, i) => (
                    <span
                      key={i}
                      className="rounded-md bg-[var(--block)] px-2 py-1 text-[11px] text-[var(--text-2)]"
                    >
                      {v}
                    </span>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[var(--block-2)] p-4 space-y-2">
                <div className="text-xs font-semibold text-[var(--text)]">
                  字体与排版红线
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-2)]">
                  {active.rules.typography_note}
                </p>
              </div>
            </div>

            {/* Do & Don't */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl bg-[var(--primary-soft)] p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--primary-text)]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>推荐规范（Do）</span>
                </div>
                <ul className="space-y-1.5 text-xs text-[var(--text)]">
                  {(active.rules.do_rules || []).map((item, idx) => (
                    <li key={idx}>• {item}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl bg-[var(--danger-soft)] p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--danger-text)]">
                  <Ban className="h-4 w-4" />
                  <span>禁用样例（Don't）</span>
                </div>
                <ul className="space-y-1.5 text-xs text-[var(--text)]">
                  {(active.rules.dont_rules || []).map((item, idx) => (
                    <li key={idx}>• {item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Version History */}
      <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="text-xs font-semibold text-[var(--text)]">
          全部 VI 规范版本（历史版本冻结不可覆写）
        </div>
        <div className="divide-y divide-[var(--separator)]">
          {guidelines.map((g) => (
            <div
              key={g.id}
              className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-1 last:pb-1"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
                  <span className="tabular-nums">v{g.version_no}</span>
                  <span>{g.title}</span>
                  <StatusBadge status={g.status} />
                </div>
                <div className="text-[11px] text-[var(--text-3)]">
                  起草：{g.author_name} · 更新于 {g.updated_at.slice(0, 10)}
                </div>
              </div>
              {g.status === 'draft' && (
                <button
                  type="button"
                  disabled={busyId === g.id}
                  onClick={() => handlePublish(g)}
                  className="h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white dam-hover-primary disabled:opacity-50"
                >
                  {t('publish')}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
