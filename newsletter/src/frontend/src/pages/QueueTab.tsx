import { useEffect, useState } from 'react'
import { AlertTriangle, Pause, Play, RefreshCw, XCircle } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { Modal } from '@/components/Modal'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { Campaign, Delivery } from '@/lib/types'

export function QueueTab({
  campaigns,
  onChanged,
}: {
  campaigns: Campaign[]
  onChanged: () => void
}) {
  const { t } = useI18n()
  const [selectedCampaignId, setSelectedCampaignId] = useState(
    campaigns[0]?.id ?? '',
  )
  const [deliveries, setDeliveries] = useState<Delivery[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  // Manual retry-uncertain modal state
  const [retryTarget, setRetryTarget] = useState<Delivery | null>(null)
  const [ackRisk, setAckRisk] = useState(false)
  const [retryReason, setRetryReason] = useState('')

  useEffect(() => {
    if (!selectedCampaignId && campaigns.length > 0) {
      setSelectedCampaignId(campaigns[0].id)
    }
  }, [campaigns, selectedCampaignId])

  const activeCamp = campaigns.find((c) => c.id === selectedCampaignId) ?? null

  const loadDeliveries = async (cid: string) => {
    if (!cid) return
    setLoading(true)
    try {
      const res = await api.listDeliveries(cid)
      setDeliveries(res.items)
    } catch {
      setDeliveries([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (selectedCampaignId) {
      void loadDeliveries(selectedCampaignId)
    }
  }, [selectedCampaignId])

  const handleDispatch = async () => {
    if (!activeCamp) return
    const ok = await confirmAction({
      title: '执行投递队列',
      content: `将处理活动 ${activeCamp.code} 中所有排队项。提交 SMTP 前会再次实时复核订户同意代次、退订与抑制状态。`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.dispatchCampaign(activeCamp.id, 100)
      void showToast(
        'success',
        `队列处理完成：提交中继 ${res.submitted_to_relay_count}，运行时抑制 ${res.suppressed_count}，不确定 ${res.uncertain_count}`,
      )
      await loadDeliveries(activeCamp.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '执行失败')
    } finally {
      setBusy(false)
    }
  }

  const handlePause = async () => {
    if (!activeCamp) return
    const ok = await confirmAction({
      title: '暂停未开始的投递项',
      content: `仅暂停尚未开始投递的排队项；已提交中继的邮件不可撤回。`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.pauseCampaign(activeCamp.id)
      void showToast('success', '已暂停未开始项')
      onChanged()
      await loadDeliveries(activeCamp.id)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '暂停失败')
    } finally {
      setBusy(false)
    }
  }

  const handleResume = async () => {
    if (!activeCamp) return
    setBusy(true)
    try {
      await api.resumeCampaign(activeCamp.id)
      void showToast('success', '已恢复队列并重新核验所有剩余项资格')
      onChanged()
      await loadDeliveries(activeCamp.id)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '恢复失败')
    } finally {
      setBusy(false)
    }
  }

  const handleCancel = async () => {
    if (!activeCamp) return
    const ok = await confirmAction({
      title: '取消剩余未发送项（已提交项不可撤回）',
      content: `将把活动 ${activeCamp.code} 中所有未开始排队项标记为已取消；已提交至中继的邮件无法撤回，并在报告中与取消项分列统计。`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.cancelCampaign(activeCamp.id, '运维人工取消未发部分')
      void showToast('success', '已取消未发送项')
      onChanged()
      await loadDeliveries(activeCamp.id)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '取消失败')
    } finally {
      setBusy(false)
    }
  }

  const handleRetrySubmit = async () => {
    if (!retryTarget) return
    if (!ackRisk || !retryReason.trim()) {
      void showToast('warning', '请勾选确认重复投递风险并填写人工审查理由')
      return
    }
    setBusy(true)
    try {
      await api.retryUncertain(retryTarget.id, true, retryReason.trim())
      void showToast('success', '已完成人工确认重试')
      setRetryTarget(null)
      setAckRisk(false)
      setRetryReason('')
      if (selectedCampaignId) await loadDeliveries(selectedCampaignId)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '重试失败')
    } finally {
      setBusy(false)
    }
  }

  const delTone = (st: Delivery['status']) => {
    if (st === 'delivered' || st === 'submitted_to_relay') return 'primary' as const
    if (st === 'queued' || st === 'leased') return 'info' as const
    if (st === 'uncertain') return 'warning' as const
    return 'danger' as const
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <AppSelect
            variant="pill"
            value={selectedCampaignId}
            onValueChange={setSelectedCampaignId}
            options={campaigns.map((c) => ({
              value: c.id,
              label: `${c.code} · ${c.title} (${c.status})`,
            }))}
            placeholder="选择活动"
          />
          {activeCamp && (
            <span className="text-xs text-[var(--text-3)]">
              计划：{activeCamp.schedule_at || '未排期'} ({activeCamp.timezone})
            </span>
          )}
        </div>

        {activeCamp && (
          <div className="flex flex-wrap items-center gap-2">
            {(activeCamp.status === 'scheduled' || activeCamp.status === 'sending') && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDispatch()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white nl-hover-primary disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{t('dispatchNow')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePause()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)] nl-hover-block"
                >
                  <Pause className="h-3.5 w-3.5" />
                  <span>{t('pauseQueue')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancel()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  <span>{t('cancelQueue')}</span>
                </button>
              </>
            )}
            {activeCamp.status === 'paused' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResume()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white nl-hover-primary"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t('resumeQueue')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancel()}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)]"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  <span>{t('cancelQueue')}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Desktop Deliveries Table */}
      <div className="hidden overflow-hidden rounded-2xl bg-[var(--block)] md:block">
        {loading ? (
          <div className="py-10 text-center text-xs text-[var(--text-3)]">{t('loading')}</div>
        ) : deliveries.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-3)]">
            该活动尚未冻结收件人快照或暂无投递队列项
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                  <th className="py-3 pl-4 pr-3 font-medium whitespace-nowrap">收件人</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">投递状态</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">尝试 / SMTP</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">Message-ID</th>
                  <th className="px-3 py-3 font-medium whitespace-nowrap">说明 / 时间线</th>
                  <th className="py-3 pl-3 pr-4 text-right font-medium whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {deliveries.map((d) => (
                  <tr key={d.id} className="nl-hover-block">
                    <td className="py-3 pl-4 pr-3">
                      <div className="font-medium text-[var(--text)]">{d.display_name || '—'}</div>
                      <div className="font-mono text-[11px] text-[var(--text-3)]">
                        {d.email_original || d.email_masked}
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <StatusBadge tone={delTone(d.status)}>{d.status}</StatusBadge>
                    </td>
                    <td className="px-3 py-3 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                      #{d.attempt_count} {d.last_smtp_code > 0 ? `· SMTP ${d.last_smtp_code}` : ''}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-[var(--text-3)]">
                      {d.message_id}
                    </td>
                    <td className="px-3 py-3 text-[var(--text-2)]">
                      {d.uncertain_reason || d.last_error || (d.status === 'submitted_to_relay' ? '中继已接收（250 OK 不等于已送达）' : '待提交前实时复核')}
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      {d.status === 'uncertain' && (
                        <button
                          type="button"
                          onClick={() => setRetryTarget(d)}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-2.5 text-xs font-medium text-[var(--warning-text)]"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>{t('retryUncertain')}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Mobile Cards */}
      <div className="space-y-2.5 md:hidden">
        {deliveries.map((d) => (
          <div key={d.id} className="rounded-2xl bg-[var(--block)] p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-[var(--text)]">{d.display_name}</div>
                <div className="truncate font-mono text-xs text-[var(--text-3)]">
                  {d.email_original || d.email_masked}
                </div>
              </div>
              <StatusBadge tone={delTone(d.status)}>{d.status}</StatusBadge>
            </div>
            <div className="mt-2 truncate font-mono text-[11px] text-[var(--text-3)]">
              {d.message_id}
            </div>
            {d.status === 'uncertain' && (
              <button
                type="button"
                onClick={() => setRetryTarget(d)}
                className="mt-2.5 inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{t('retryUncertain')}</span>
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Manual Retry Uncertain Modal */}
      <Modal
        open={retryTarget !== null}
        onOpenChange={(o) => {
          if (!o) setRetryTarget(null)
        }}
        title="人工确认重试不确定（uncertain）投递"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRetryTarget(null)}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy || !ackRisk || !retryReason.trim()}
              onClick={() => void handleRetrySubmit()}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--warning)] px-3.5 text-xs font-medium text-white disabled:opacity-50"
            >
              确认接受风险并重试
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-[var(--warning-soft)] p-3 text-[var(--warning-text)]">
            该邮件在 SMTP DATA 阶段后响应丢失，状态为 uncertain。重启不会自动重发；尽管保留稳定 Message-ID，但对方邮件服务器不保证去重，人工重试可能导致收件人收到两封邮件。
          </div>
          <div>
            <label className="mb-1 block font-medium text-[var(--text-2)]">人工审查理由 *</label>
            <textarea
              value={retryReason}
              onChange={(e) => setRetryReason(e.target.value)}
              placeholder="例如：已核对中继服务器日志，确认未入队"
              rows={3}
              className="nl-textarea"
            />
          </div>
          <label className="flex items-start gap-2 cursor-pointer text-[var(--text)]">
            <span className="flex h-5 items-center">
              <input
                type="checkbox"
                checked={ackRisk}
                onChange={(e) => setAckRisk(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
            </span>
            <span className="leading-5">我已知悉并接受潜在重复发送风险，同意对本条记录发起人工补发。</span>
          </label>
        </div>
      </Modal>
    </div>
  )
}
