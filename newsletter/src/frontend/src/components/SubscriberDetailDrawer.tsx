import { useEffect, useState } from 'react'
import { ShieldAlert, Trash2 } from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { ConsentEvent, Subscriber } from '@/lib/types'

export default function SubscriberDetailDrawer({
  open,
  onOpenChange,
  subscriber,
  onChanged,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  subscriber: Subscriber | null
  onChanged: () => void
}) {
  const display = useFrozenSnapshot(subscriber, open)
  const [events, setEvents] = useState<ConsentEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !subscriber) return
    setLoading(true)
    api
      .listConsentEvents(subscriber.id)
      .then((res) => setEvents(res.items))
      .catch(() => setEvents([]))
      .finally(() => setLoading(false))
  }, [open, subscriber])

  const handlePrivacyDelete = async () => {
    if (!display) return
    const ok = await confirmAction({
      title: '确认执行隐私退出（擦除邮箱）',
      content: `将匿名擦除订户 ${display.display_name || display.email_masked} 的个人邮箱与称呼，并保留最小不可逆抑制摘要以防后续导入误发。此操作不可撤销。`,
      okType: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.privacyDeleteSubscriber(display.id, '管理员响应订户隐私退出请求')
      void showToast('success', '已完成隐私擦除并保留最小抑制摘要')
      onOpenChange(false)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={display ? display.display_name || display.email_masked : '订户详情'}
      description={
        display
          ? `${display.email_original || display.email_masked} · 同意代次 G${display.consent_generation}`
          : undefined
      }
      footer={
        display && display.status !== 'suppressed' ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePrivacyDelete()}
            className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] hover:opacity-90 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>隐私退出并保留抑制摘要</span>
          </button>
        ) : undefined
      }
    >
      {display && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[var(--text-3)]">同意状态</div>
              <div className="mt-1">
                <StatusBadge
                  tone={
                    display.status === 'active'
                      ? 'primary'
                      : display.status === 'pending' || display.status === 'quarantined'
                        ? 'warning'
                        : 'danger'
                  }
                >
                  {display.status}
                </StatusBadge>
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">隐私声明版本</div>
              <div className="mt-1 font-medium text-[var(--text)]">
                {display.policy_version || '—'}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">来源渠道</div>
              <div className="mt-1 font-medium text-[var(--text)]">{display.source}</div>
            </div>
            <div>
              <div className="text-[var(--text-3)]">同意依据编号</div>
              <div className="mt-1 break-all font-mono text-[11px] text-[var(--text-2)]">
                {display.proof_ref || '（无依据）'}
              </div>
            </div>
          </div>

          {display.quarantine_reason && (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{display.quarantine_reason}</span>
            </div>
          )}

          {display.suppressed_reasons.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                工作区最高优先抑制生效中（{display.suppressed_reasons.join('、')}），不会被名单偏好或 CSV 导入覆盖。
              </span>
            </div>
          )}

          <div className="space-y-2 border-t border-[var(--separator)] pt-4">
            <h3 className="text-xs font-semibold text-[var(--text-2)]">
              追加写同意与退订事件时间线
            </h3>
            {loading ? (
              <div className="text-xs text-[var(--text-3)]">加载中…</div>
            ) : events.length === 0 ? (
              <div className="text-xs text-[var(--text-3)]">暂无事件记录</div>
            ) : (
              <div className="space-y-2">
                {events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl bg-[var(--fill-subtle)] px-3 py-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text)]">
                        {ev.kind} · G{ev.generation}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                        {ev.occurred_at.replace('T', ' ').slice(0, 19)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--text-2)]">
                      来源：{ev.source || '—'} · 政策：{ev.policy_version || '—'} · 证明：{ev.proof_ref || '—'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  )
}
