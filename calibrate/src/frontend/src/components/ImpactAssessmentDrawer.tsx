import { useState } from 'react'
import { CheckCircle2, PlusCircle, ShieldAlert } from 'lucide-react'
import { DrawerShell } from '@/components/DrawerShell'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { confirmAction, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { AuthUser, ImpactAssessment } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface Props {
  open: boolean
  assessment: ImpactAssessment | null
  me: AuthUser | null
  onClose: () => void
  onUpdated: (ia: ImpactAssessment) => void
}

export default function ImpactAssessmentDrawer({
  open,
  assessment,
  me,
  onClose,
  onUpdated,
}: Props) {
  const { locale } = useI18n()
  const zh = locale === 'zh'
  const item = useFrozenSnapshot(assessment, open)
  const [conclusion, setConclusion] = useState('')
  const [recheckResult, setRecheckResult] = useState(zh ? '复检合格' : 'Recheck Passed')
  const [busy, setBusy] = useState(false)

  const canReviewQuality = Boolean(me?.isAdmin || me?.isQuality)

  async function handleAppend(e: React.FormEvent) {
    e.preventDefault()
    if (!item || !conclusion.trim()) return
    setBusy(true)
    try {
      const res = await api.appendConclusion(item.id, {
        conclusion: conclusion.trim(),
        recheckResult: recheckResult.trim() || (zh ? '已复检' : 'Rechecked'),
      })
      setConclusion('')
      void showToast(
        'success',
        zh ? '已追加评估结论（历史记录不可覆盖）' : 'Conclusion appended',
      )
      onUpdated(res.assessment)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handleApprove() {
    if (!item) return
    const ok = await confirmAction({
      title: zh ? '批准并关闭影响评估' : 'Approve Impact Assessment',
      content: zh
        ? `确认批准影响评估单 ${item.assessmentNo}（受影响使用记录 ${item.affectedUsageCount} 次）并完成质量签核？`
        : `Approve impact assessment ${item.assessmentNo} covering ${item.affectedUsageCount} usage logs?`,
      okType: 'primary',
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await api.approveAssessment(
        item.id,
        conclusion.trim() || (zh ? '质量负责人审核确认产品复检闭环' : 'Quality approved closure'),
      )
      setConclusion('')
      void showToast('success', zh ? '影响评估已批准闭环' : 'Assessment approved')
      onUpdated(res.assessment)
    } catch (err) {
      void showToast('error', (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={item ? `${item.assessmentNo} · ${item.instrumentCode}` : ''}
      subtitle={item ? `${item.instrumentName} · ${zh ? '追加式超差影响评估' : 'Append-only OOT Impact Assessment'}` : ''}
      badge={item ? <StatusBadge status={item.status} prefix="ia_" /> : null}
      widthClass="md:max-w-[640px]"
      footer={
        item && item.status !== 'approved' && item.status !== 'closed' && canReviewQuality ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleApprove}
              disabled={busy}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors cal-hover-primary disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {zh ? '质量负责人批准闭环' : 'Approve & Close'}
            </button>
          </div>
        ) : null
      }
    >
      {item ? (
        <div className="space-y-5">
          <div className="rounded-xl bg-[var(--danger-soft)] p-3.5 text-xs text-[var(--danger-text)]">
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{zh ? '超差初判与影响区间（已冻结不可覆盖）' : 'Frozen OOT Window & Initial Finding'}</span>
            </div>
            <p className="mt-1.5 leading-relaxed">{item.initialFinding}</p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] opacity-90">
              <span>
                {zh ? '追溯起点（上次合格）：' : 'Last Passed: '}
                <strong className="tabular-nums">{item.windowStart || '-'}</strong>
              </span>
              <span>
                {zh ? '发现时间：' : 'Discovered: '}
                <strong className="tabular-nums">{item.windowEnd.slice(0, 16).replace('T', ' ')}</strong>
              </span>
              <span>
                {zh ? '受影响使用次数：' : 'Affected Usages: '}
                <strong className="tabular-nums">{item.affectedUsageCount}</strong>
              </span>
            </div>
          </div>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-[var(--text-2)]">
              {zh ? '产品复检任务与受影响工单' : 'Product Recheck Task & Affected Work Orders'}
            </h3>
            <p className="text-xs leading-relaxed text-[var(--text)]">
              {item.recheckTaskSummary}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {item.affectedWorkOrders.length > 0 ? (
                item.affectedWorkOrders.map((wo) => (
                  <span
                    key={wo}
                    className="rounded-md bg-[var(--fill)] px-2 py-1 font-mono text-xs text-[var(--text)]"
                  >
                    {wo}
                  </span>
                ))
              ) : (
                <span className="text-xs text-[var(--text-3)]">
                  {zh ? '区间内无关联工单号' : 'No linked work orders'}
                </span>
              )}
            </div>
          </section>

          <div className="border-t border-[var(--separator)]" />

          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-[var(--text-2)]">
              {zh
                ? `追加式处置结论（${item.conclusions.length} 条）`
                : `Append-Only Conclusions (${item.conclusions.length})`}
            </h3>
            {item.conclusions.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">
                {zh ? '暂无追加结论，请在下方录入产品复检与处置结果。' : 'No conclusions appended yet.'}
              </p>
            ) : (
              <div className="space-y-2">
                {item.conclusions.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl bg-[var(--fill-subtle)] px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-[var(--text)]">
                        {c.author}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                          {c.recheckResult}
                        </span>
                        <span className="tabular-nums text-[11px] text-[var(--text-3)]">
                          {c.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1.5 text-[var(--text-2)]">{c.conclusion}</p>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAppend} className="space-y-2.5 pt-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  className="cal-input sm:col-span-1"
                  placeholder={zh ? '复检结果标签' : 'Recheck status'}
                  value={recheckResult}
                  onChange={(e) => setRecheckResult(e.target.value)}
                />
                <input
                  className="cal-input sm:col-span-2"
                  placeholder={
                    zh
                      ? '输入新的复检发现或批次处置结论（仅追加不覆盖）…'
                      : 'Append re-inspection conclusion...'
                  }
                  value={conclusion}
                  onChange={(e) => setConclusion(e.target.value)}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy || !conclusion.trim()}
                  className="inline-flex h-9 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] disabled:opacity-50"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  {zh ? '追加结论' : 'Append Conclusion'}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </DrawerShell>
  )
}
