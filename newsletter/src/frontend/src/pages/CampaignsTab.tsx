import { Download, Eye, Mail, Plus } from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Campaign } from '@/lib/types'

export function CampaignsTab({
  campaigns,
  onSelectCampaign,
  onNewCampaign,
  onChanged,
}: {
  campaigns: Campaign[]
  onSelectCampaign: (id: string) => void
  onNewCampaign: () => void
  onChanged: () => void
}) {
  const { t } = useI18n()

  const statusTone = (st: Campaign['status']) => {
    if (st === 'completed' || st === 'approved') return 'primary' as const
    if (st === 'scheduled' || st === 'sending') return 'info' as const
    if (st === 'cancelled') return 'danger' as const
    return 'warning' as const
  }

  const quickExportEML = async (e: React.MouseEvent, c: Campaign) => {
    e.stopPropagation()
    try {
      const res = await api.exportCampaignEML(c.id, '')
      const blob = new Blob([res.eml], { type: 'message/rfc822;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = res.filename
      a.click()
      URL.revokeObjectURL(url)
      void showToast('success', `已导出 ${res.filename}（绝不计入真实中继提交数）`)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '导出失败')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text)]">邮件活动与双格式版本管理</h2>
          <p className="text-xs text-[var(--text-3)]">
            HTML + 纯文本双格式编辑、变量白名单回退、作者与复核人分离审批，未配置 SMTP 也可导出 EML 验收
          </p>
        </div>
        <button
          type="button"
          onClick={onNewCampaign}
          data-testid="new-campaign-btn"
          className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white nl-hover-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t('newCampaign')}</span>
        </button>
      </div>

      {campaigns.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] py-12 text-center text-xs text-[var(--text-3)]">
          <Mail className="mx-auto mb-2 h-8 w-8 opacity-40" />
          <p>{t('emptyList')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {campaigns.map((c) => (
            <div
              key={c.id}
              onClick={() => onSelectCampaign(c.id)}
              data-testid={`campaign-card-${c.code}`}
              className="cursor-pointer rounded-2xl bg-[var(--block)] p-4 nl-card-hover"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--info-text)]">
                      {c.code}
                    </span>
                    <StatusBadge tone={statusTone(c.status)}>{c.status}</StatusBadge>
                    <span className="text-[11px] text-[var(--text-3)]">v{c.current_version_no}</span>
                  </div>
                  <h3 className="mt-1 truncate text-sm font-semibold text-[var(--text)]">
                    {c.title}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-[var(--text-2)]">
                    主题：{c.current_version?.subject || '—'}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
                <span>编辑：{c.author_name || '—'}</span>
                <span>复核：{c.reviewer_name || '待指派'}</span>
                <span>时区：{c.timezone}</span>
                {c.frozen_eligible_count > 0 && (
                  <span className="text-[var(--primary-text)]">
                    冻结快照：{c.frozen_eligible_count} 合格 / 排除 {c.frozen_excluded_count}
                  </span>
                )}
              </div>

              <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--separator)] pt-3">
                <button
                  type="button"
                  onClick={(e) => void quickExportEML(e, c)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-2.5 text-xs font-medium text-[var(--text)] nl-hover-fill"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{t('exportEml')}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectCampaign(c.id)
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 text-xs font-medium text-[var(--primary-text)]"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>预览与审批</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
