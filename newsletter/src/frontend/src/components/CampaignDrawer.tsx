import { useEffect, useState } from 'react'
import {
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  MailCheck,
  RotateCcw,
  Send,
  ShieldAlert,
} from 'lucide-react'
import { Drawer } from '@/components/Drawer'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'
import type { Campaign, CampaignPreview } from '@/lib/types'

export default function CampaignDrawer({
  open,
  onOpenChange,
  campaignId,
  onChanged,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  campaignId: string | null
  onChanged: () => void
}) {
  const activeId = useFrozenSnapshot(campaignId, open)
  const [camp, setCamp] = useState<Campaign | null>(null)
  const [preview, setPreview] = useState<CampaignPreview | null>(null)
  const [sampleName, setSampleName] = useState('')
  const [testRecipient, setTestRecipient] = useState('shenzhi@qingshan.invalid')
  const [scheduleAt, setScheduleAt] = useState('2027-03-15T09:00')
  const [timezone, setTimezone] = useState('Asia/Shanghai')
  const [viewMode, setViewMode] = useState<'html' | 'text'>('html')
  const [busy, setBusy] = useState(false)

  const load = async (id: string) => {
    try {
      const c = await api.getCampaign(id)
      setCamp(c)
      setTimezone(c.timezone || 'Asia/Shanghai')
      const p = await api.previewCampaign(id, sampleName)
      setPreview(p)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!open || !campaignId) return
    void load(campaignId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, campaignId])

  const handleRefreshPreview = async () => {
    if (!activeId) return
    setBusy(true)
    try {
      const p = await api.previewCampaign(activeId, sampleName)
      setPreview(p)
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '预览失败')
    } finally {
      setBusy(false)
    }
  }

  const handleExportEML = async () => {
    if (!activeId) return
    setBusy(true)
    try {
      const res = await api.exportCampaignEML(activeId, sampleName)
      const blob = new Blob([res.eml], { type: 'message/rfc822;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = res.filename
      a.click()
      URL.revokeObjectURL(url)
      void showToast('success', `已导出 ${res.filename}（不计入真实中继提交数）`)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '导出失败')
    } finally {
      setBusy(false)
    }
  }

  const handleSendTest = async () => {
    if (!activeId) return
    setBusy(true)
    try {
      await api.sendCampaignTest(activeId, testRecipient, sampleName)
      void showToast('success', '测试邮件已写入本地模拟收件箱/测试通道')
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '测试发送失败')
    } finally {
      setBusy(false)
    }
  }

  const handleSubmitReview = async () => {
    if (!camp) return
    setBusy(true)
    try {
      await api.submitCampaign(camp.id, camp.version)
      void showToast('success', '已提交独立复核')
      await load(camp.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '提交复核失败')
    } finally {
      setBusy(false)
    }
  }

  const handleReview = async (decision: 'approve' | 'return') => {
    if (!camp) return
    const ok = await confirmAction({
      title: decision === 'approve' ? '确认独立复核批准' : '确认退回草稿',
      content:
        decision === 'approve'
          ? `您正在以独立复核人身份批准活动 ${camp.code}（作者为 ${camp.author_name}）。`
          : `将把活动 ${camp.code} 退回草稿修改。`,
      okType: decision === 'approve' ? 'primary' : 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.reviewCampaign(camp.id, decision, decision === 'approve' ? '独立复核通过' : '需调整文案后重提', camp.version)
      void showToast('success', decision === 'approve' ? '已复核批准' : '已退回草稿')
      await load(camp.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '复核失败')
    } finally {
      setBusy(false)
    }
  }

  const handleSchedule = async () => {
    if (!camp) return
    const est = preview?.segment_estimate
    const ok = await confirmAction({
      title: '确认冻结收件人并定时排期（不可撤回警告）',
      content: `活动 ${camp.code} 将冻结版本 v${camp.current_version_no} 与当前合格快照（预计合格 ${est?.eligible_count ?? 0} 人，已自动排除未确认/退订/抑制 ${(est?.total_matched ?? 0) - (est?.eligible_count ?? 0)} 人），计划时间 ${scheduleAt} (${timezone})。邮件一旦提交至中继即不可撤回。`,
      okType: 'warning',
    })
    if (!ok) return
    setBusy(true)
    try {
      await api.scheduleCampaign(camp.id, {
        schedule_at: scheduleAt,
        timezone,
        rate_limit_per_min: camp.rate_limit_per_min || 60,
        expected_version: camp.version,
        confirm_irreversible: true,
      })
      void showToast('success', '已冻结内容与收件人快照，进入发送队列')
      await load(camp.id)
      onChanged()
    } catch (err) {
      void showToast('error', err instanceof Error ? err.message : '定时排期失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title={camp ? `${camp.code} · ${camp.title}` : '活动详情与双格式预览'}
      description={
        camp
          ? `版本 v${camp.current_version_no} · 作者 ${camp.author_name || '—'} · 时区 ${camp.timezone}`
          : undefined
      }
      sizeClassName="md:max-w-[740px]"
      footer={
        camp && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExportEML()}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] nl-hover-fill"
            >
              <Download className="h-3.5 w-3.5" />
              <span>导出 EML</span>
            </button>
            {camp.status === 'draft' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSubmitReview()}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white nl-hover-primary"
              >
                <MailCheck className="h-3.5 w-3.5" />
                <span>提交独立复核</span>
              </button>
            )}
            {camp.status === 'in_review' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReview('return')}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--warning-soft)] px-3 text-xs font-medium text-[var(--warning-text)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>退回草稿</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReview('approve')}
                  className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white nl-hover-primary"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>独立复核批准</span>
                </button>
              </>
            )}
            {camp.status === 'approved' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSchedule()}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3.5 text-xs font-medium text-white nl-hover-primary"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                <span>冻结快照并定时</span>
              </button>
            )}
          </>
        )
      }
    >
      {camp && (
        <div className="space-y-5">
          {/* Status & Meta */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StatusBadge
              tone={
                camp.status === 'completed' || camp.status === 'approved'
                  ? 'primary'
                  : camp.status === 'scheduled' || camp.status === 'sending'
                    ? 'info'
                    : camp.status === 'cancelled'
                      ? 'danger'
                      : 'warning'
              }
            >
              {camp.status}
            </StatusBadge>
            <span className="text-[var(--text-2)]">
              发件人：{camp.sender_address || '—'}
            </span>
            <span className="text-[var(--text-2)]">
              分群：{camp.segment_name || '—'} (v{camp.segment_version})
            </span>
            <span className="text-[var(--text-2)]">
              速率上限：{camp.rate_limit_per_min}/分钟
            </span>
          </div>

          {/* Readiness Checklist */}
          {preview && (
            <div className="space-y-2 rounded-xl bg-[var(--fill-subtle)] p-3.5 text-xs">
              <div className="font-semibold text-[var(--text)]">发前合规与通道就绪检查</div>
              <div className="space-y-1.5">
                {preview.readiness_checks.map((chk) => (
                  <div key={chk.key} className="flex items-start gap-2">
                    {chk.ok ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary-text)]" />
                    ) : (
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warning-text)]" />
                    )}
                    <div>
                      <span className="font-medium text-[var(--text)]">{chk.label}：</span>
                      <span className="text-[var(--text-2)]">{chk.message}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Variable Fallback Live Preview */}
          <div className="space-y-3 border-t border-[var(--separator)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[var(--text-2)]">
                变量回退与双格式预览（留空测试 &#123;&#123;name|朋友&#125;&#125; 回退）
              </h3>
              <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('html')}
                  className={`h-[26px] rounded-[10px] px-2.5 text-xs font-medium ${viewMode === 'html' ? 'bg-[var(--segment)] text-[var(--text)]' : 'text-[var(--text-2)]'}`}
                >
                  HTML 预览
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('text')}
                  className={`h-[26px] rounded-[10px] px-2.5 text-xs font-medium ${viewMode === 'text' ? 'bg-[var(--segment)] text-[var(--text)]' : 'text-[var(--text-2)]'}`}
                >
                  纯文本
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                value={sampleName}
                onChange={(e) => setSampleName(e.target.value)}
                placeholder="输入样例订户姓名（留空则触发回退：朋友）"
                className="nl-input flex-1"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRefreshPreview()}
                className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] nl-hover-fill"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>渲染</span>
              </button>
            </div>

            {preview && (
              <div className="space-y-2 rounded-xl bg-[var(--block-2)] p-4">
                <div className="border-b border-[var(--separator)] pb-2 text-xs">
                  <span className="text-[var(--text-3)]">渲染主题：</span>
                  <span className="font-semibold text-[var(--text)]">
                    {preview.rendered_subject}
                  </span>
                </div>
                {viewMode === 'html' ? (
                  <div
                    className="nl-prose pt-1"
                    dangerouslySetInnerHTML={{ __html: preview.rendered_html }}
                  />
                ) : (
                  <pre className="whitespace-pre-wrap font-mono text-xs text-[var(--text-2)]">
                    {preview.rendered_text}
                  </pre>
                )}
              </div>
            )}
          </div>

          {/* Schedule Inputs when Approved */}
          {camp.status === 'approved' && (
            <div className="grid grid-cols-1 gap-3 border-t border-[var(--separator)] pt-4 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  计划发送时间
                </label>
                <input
                  type="datetime-local"
                  value={scheduleAt}
                  onChange={(e) => setScheduleAt(e.target.value)}
                  className="nl-input"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-[var(--text-2)]">
                  IANA 站点时区
                </label>
                <input
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="nl-input"
                />
              </div>
            </div>
          )}

          {/* Authorized Test Send */}
          <div className="space-y-2 border-t border-[var(--separator)] pt-4">
            <label className="block text-xs font-semibold text-[var(--text-2)]">
              发送测试邮件（仅限授权白名单或 .invalid 测试地址）
            </label>
            <div className="flex items-center gap-2">
              <input
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                className="nl-input flex-1"
                placeholder="shenzhi@qingshan.invalid"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSendTest()}
                className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] nl-hover-fill"
              >
                <Send className="h-3.5 w-3.5" />
                <span>发测试件</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </Drawer>
  )
}
