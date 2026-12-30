import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Inbox,
  PlugZap,
  Server,
  ShieldCheck,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type {
  AuditEvent,
  Campaign,
  CampaignMetrics,
  DashboardSummary,
  SMTPChannel,
  SenderIdentity,
  SimulatedInboxItem,
} from '@/lib/types'

export function ChannelsReportsTab({
  dashboard,
  campaigns,
  senders,
  channels,
  inbox,
  audits,
  onConfigureSmtp,
  onSelectInboxItem,
  onChanged,
}: {
  dashboard: DashboardSummary | null
  campaigns: Campaign[]
  senders: SenderIdentity[]
  channels: SMTPChannel[]
  inbox: SimulatedInboxItem[]
  audits: AuditEvent[]
  onConfigureSmtp: () => void
  onSelectInboxItem: (item: SimulatedInboxItem) => void
  onChanged: () => void
}) {
  const { t } = useI18n()
  const [metricCampId, setMetricCampId] = useState(campaigns[0]?.id ?? '')
  const [metrics, setMetrics] = useState<CampaignMetrics | null>(null)
  const [testingId, setTestingId] = useState('')

  useEffect(() => {
    if (!metricCampId && campaigns.length > 0) {
      setMetricCampId(campaigns[0].id)
    }
  }, [campaigns, metricCampId])

  useEffect(() => {
    if (!metricCampId) return
    api
      .getCampaignMetrics(metricCampId)
      .then(setMetrics)
      .catch(() => setMetrics(null))
  }, [metricCampId, campaigns])

  const handleTestChannel = async (ch: SMTPChannel) => {
    setTestingId(ch.id)
    try {
      const res = await api.testSMTP(ch.id, 'moyan@qingshan.invalid')
      void showToast(res.ok ? 'success' : 'error', `连通测试 (${res.smtp_code})：${res.message}`)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '测试失败')
    } finally {
      setTestingId('')
    }
  }

  return (
    <div className="space-y-4">
      {/* Zero-SMTP Out-of-the-Box Notice */}
      {!dashboard?.has_external_smtp && (
        <div className="flex items-start gap-2.5 rounded-2xl bg-[var(--info-soft)] px-4 py-3 text-xs text-[var(--info-text)]">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t('noExternalSmtpBanner')}</span>
        </div>
      )}

      {/* Local Simulated Inbox & EML Acceptance */}
      <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Inbox className="h-4 w-4 text-[var(--info-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">
              {t('simulatedInboxTitle')}
            </h2>
          </div>
          <span className="text-xs text-[var(--text-3)]">共 {inbox.length} 封本地模拟邮件</span>
        </div>

        {inbox.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--text-3)]">
            暂无模拟收件箱记录；可在“发送队列”执行本地投递或在“活动编辑”发送测试件
          </div>
        ) : (
          <div className="divide-y divide-[var(--separator)]">
            {inbox.map((item) => (
              <div
                key={item.id}
                onClick={() => onSelectInboxItem(item)}
                className="flex cursor-pointer flex-col gap-1 py-2.5 transition-colors nl-hover-block sm:flex-row sm:items-center sm:justify-between px-2 -mx-2 rounded-lg"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={item.kind === 'confirmation' ? 'warning' : 'info'}>
                      {item.kind}
                    </StatusBadge>
                    <span className="truncate text-xs font-medium text-[var(--text)]">
                      {item.subject}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-3)]">
                    To: {item.recipient_email} · {item.message_id}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] text-[var(--primary-text)]">
                  查看 HTML / EML →
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Honest Campaign Metrics Breakdown */}
      <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text)]">{t('metricsTitle')}</h2>
          <AppSelect
            variant="pill"
            value={metricCampId}
            onValueChange={setMetricCampId}
            options={campaigns.map((c) => ({ value: c.id, label: `${c.code} · ${c.title}` }))}
          />
        </div>

        {metrics && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8 text-center text-xs">
              <div className="rounded-xl bg-[var(--fill-subtle)] p-2.5">
                <div className="text-base font-semibold tabular-nums text-[var(--text)]">
                  {metrics.frozen_eligible_baseline}
                </div>
                <div className="text-[var(--text-3)]">冻结基线</div>
              </div>
              <div className="rounded-xl bg-[var(--info-soft)] p-2.5 text-[var(--info-text)]">
                <div className="text-base font-semibold tabular-nums">{metrics.queued_count}</div>
                <div>排队中</div>
              </div>
              <div className="rounded-xl bg-[var(--primary-soft)] p-2.5 text-[var(--primary-text)]">
                <div className="text-base font-semibold tabular-nums">
                  {metrics.submitted_to_relay_count}
                </div>
                <div>中继已收(250)</div>
              </div>
              <div className="rounded-xl bg-[var(--primary-soft)] p-2.5 text-[var(--primary-text)]">
                <div className="text-base font-semibold tabular-nums">
                  {metrics.delivered_count}
                </div>
                <div>可信已送达</div>
              </div>
              <div className="rounded-xl bg-[var(--warning-soft)] p-2.5 text-[var(--warning-text)]">
                <div className="text-base font-semibold tabular-nums">
                  {metrics.uncertain_count}
                </div>
                <div>不确定</div>
              </div>
              <div className="rounded-xl bg-[var(--danger-soft)] p-2.5 text-[var(--danger-text)]">
                <div className="text-base font-semibold tabular-nums">{metrics.failed_count}</div>
                <div>确定失败</div>
              </div>
              <div className="rounded-xl bg-[var(--danger-soft)] p-2.5 text-[var(--danger-text)]">
                <div className="text-base font-semibold tabular-nums">
                  {metrics.suppressed_count + metrics.cancelled_count}
                </div>
                <div>抑制/取消</div>
              </div>
              <div className="rounded-xl bg-[var(--fill)] p-2.5 text-[var(--text-2)]">
                <div className="text-base font-semibold tabular-nums">
                  {metrics.eml_export_count}
                </div>
                <div>EML导出(不计提交)</div>
              </div>
            </div>

            <ul className="space-y-1 text-[11px] text-[var(--text-3)]">
              {metrics.honest_notes.map((n, i) => (
                <li key={i}>• {n}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* SMTP Channels & Sender Identities */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[var(--text-2)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">SMTP 通道与模拟中继</h2>
            </div>
            <button
              type="button"
              onClick={onConfigureSmtp}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white nl-hover-primary"
            >
              <PlugZap className="h-3.5 w-3.5" />
              <span>{t('configureSmtp')}</span>
            </button>
          </div>
          <div className="space-y-2">
            {channels.map((ch) => (
              <div key={ch.id} className="rounded-xl bg-[var(--fill-subtle)] p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text)]">{ch.name}</span>
                  <StatusBadge tone={ch.mode === 'smtp' ? 'primary' : 'info'}>
                    {ch.mode === 'smtp' ? 'SMTP' : '本地模拟'}
                  </StatusBadge>
                </div>
                <div className="text-[var(--text-2)]">
                  {ch.mode === 'smtp'
                    ? `${ch.host}:${ch.port} (${ch.tls_mode}) · 凭据：${ch.has_credentials ? ch.credential_masked : '未设置'}`
                    : '零外部依赖模式，投递结果写入本地模拟收件箱'}
                </div>
                {ch.last_test_result && (
                  <div className="text-[11px] text-[var(--text-3)]">{ch.last_test_result}</div>
                )}
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={testingId === ch.id}
                    onClick={() => void handleTestChannel(ch)}
                    className="rounded-lg bg-[var(--fill-button)] px-2.5 py-1 text-xs font-medium text-[var(--text)] nl-hover-fill disabled:opacity-50"
                  >
                    {testingId === ch.id ? '测试中…' : t('testChannel')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--primary-text)]" />
            <h2 className="text-sm font-semibold text-[var(--text)]">发件身份与 DNS 校验提示</h2>
          </div>
          <div className="space-y-2">
            {senders.map((si) => (
              <div key={si.id} className="rounded-xl bg-[var(--fill-subtle)] p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--text)]">
                    {si.name} &lt;{si.address}&gt;
                  </span>
                  <StatusBadge tone={si.verification_status === 'verified' ? 'primary' : 'warning'}>
                    {si.verification_status}
                  </StatusBadge>
                </div>
                <div className="text-[11px] text-[var(--text-2)]">Reply-To：{si.reply_to}</div>
                <div className="text-[11px] text-[var(--text-3)]">SPF：{si.spf_hint}</div>
                <div className="text-[11px] text-[var(--text-3)]">DKIM：{si.dkim_hint}</div>
                <div className="text-[11px] text-[var(--text-3)]">DMARC：{si.dmarc_hint}</div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Audit Events */}
      <section className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <h2 className="text-sm font-semibold text-[var(--text)]">{t('auditTitle')}</h2>
        <div className="space-y-1.5">
          {audits.slice(0, 12).map((a) => (
            <div
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--fill-subtle)] px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <span className="font-medium text-[var(--text)]">{a.actor_name}</span>
                <span className="mx-1.5 font-mono text-[11px] text-[var(--info-text)]">
                  {a.action}
                </span>
                <span className="text-[var(--text-2)]">{a.reason || a.target_id}</span>
              </div>
              <span className="text-[11px] text-[var(--text-3)] tabular-nums">
                {a.occurred_at.replace('T', ' ').slice(0, 19)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
