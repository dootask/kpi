import { AlertTriangle, CheckCircle2, ClipboardList, ExternalLink } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { createGapTaskSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ChannelRuleVersion, GapItem } from '@/lib/types'

export function MissingDataTab({
  gaps,
  rules,
  channelFilter,
  setChannelFilter,
  onOpenProduct,
}: {
  gaps: GapItem[]
  rules: ChannelRuleVersion[]
  channelFilter: string
  setChannelFilter: (v: string) => void
  onOpenProduct: (productId: string) => void
}) {
  const { t, locale } = useI18n()
  const publishedRules = rules.filter((r) => r.status === 'published')

  const handleEscalateTask = async (g: GapItem) => {
    const res = await createGapTaskSafe({
      productCode: g.product_code,
      productTitle: g.product_title,
      channelName: g.channel_name,
      issues: g.issues.map((i) => i.message),
    })
    if (!res) {
      void showToast(
        'info',
        locale === 'zh'
          ? '请在工作台宿主内确认创建任务，或点击商品详情直接补齐资料'
          : 'Open inside workspace host to create a linked task, or edit directly in drawer',
      )
      return
    }
    try {
      await api.linkProductTask(g.product_id, res.taskId, res.taskName)
      void showToast('success', locale === 'zh' ? `已关联任务 #${res.taskId}` : `Linked task #${res.taskId}`)
    } catch {
      void showToast('warning', locale === 'zh' ? '任务已创建，但关联记录保存失败' : 'Task created, link save failed')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AppSelect
            variant="pill"
            value={channelFilter}
            onValueChange={setChannelFilter}
            options={[
              { value: 'all', label: locale === 'zh' ? '全部渠道规则' : 'All Channels' },
              ...publishedRules.map((r) => ({
                value: r.channel_code,
                label: `${r.channel_name} (${r.channel_code})`,
              })),
            ]}
          />
        </div>
        <span className="text-xs text-[var(--text-3)]">
          {locale === 'zh'
            ? '精确完整度 = 已满足适用必填项 / 全部适用必填项（回退语言不计入分子）'
            : 'Exact completeness = satisfied applicable required items / total applicable required items'}
        </span>
      </div>

      {gaps.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--block)] py-16 text-center">
          <CheckCircle2 className="h-9 w-9 text-[var(--primary-text)]" />
          <p className="text-sm text-[var(--text-2)]">{t('emptyGaps')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {gaps.map((g) => (
            <div
              key={`${g.product_id}-${g.channel_code}`}
              className="cat-card-hover flex flex-col justify-between gap-3 rounded-2xl bg-[var(--block)] p-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--text)]">{g.product_title}</span>
                      <StatusBadge tone="info">{g.channel_name}</StatusBadge>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-[var(--text-3)]">
                      <span className="font-mono">{g.product_code}</span>
                      {g.style_code && <span className="font-mono">#{g.style_code}</span>}
                      <span>{g.owner_name}</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-sm font-semibold tabular-nums text-[var(--warning-text)]">
                      {g.completeness_pct.toFixed(2)}%
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-[var(--text-3)]">
                      {g.satisfied_count} / {g.total_count}
                    </div>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--fill)]">
                  <div
                    className="h-full rounded-full bg-[var(--warning)] transition-all"
                    style={{ width: `${Math.min(100, Math.max(4, g.completeness_pct))}%` }}
                  />
                </div>

                {/* Pinpoint blocking issues */}
                <div className="space-y-1.5">
                  {g.issues.map((iss, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--danger-text)]" />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[var(--text)]">{iss.message}</div>
                        <div className="mt-0.5 flex flex-wrap gap-x-2 font-mono text-[11px] text-[var(--text-3)]">
                          {iss.sku_code && <span>SKU: {iss.sku_code}</span>}
                          {iss.locale && <span>Locale: {iss.locale}</span>}
                          {iss.field && <span>Field: {iss.field}</span>}
                          {iss.asset_ref && <span>Asset: {iss.asset_ref}</span>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleEscalateTask(g)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text-2)] cat-hover-fill hover:text-[var(--text)]"
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  <span>{t('escalateTask')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProduct(g.product_id)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white cat-hover-primary"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{locale === 'zh' ? '去补齐资料' : 'Fix Missing Data'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
