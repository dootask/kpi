import { AlertTriangle, Plus, ShieldAlert } from 'lucide-react'
import { RecallStatusBadge } from '@/components/Badges'
import { useI18n } from '@/lib/i18n'
import type { RecallCase } from '@/lib/types'

interface RecallsTabProps {
  recalls: RecallCase[]
  onCreateRecall: () => void
  onSelectRecall: (id: string) => void
}

export function RecallsTab({
  recalls,
  onCreateRecall,
  onSelectRecall,
}: RecallsTabProps) {
  const { locale, t } = useI18n()

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-[var(--text-2)]">
          {locale === 'zh'
            ? '支持先在沙盒生成影响清单、逐条证据链与客户通知草稿；正式冻结与批准须由质量负责人复核。'
            : 'Run sandbox impact drills with evidence chains and notice drafts; formal approval and quarantine require quality lead review.'}
        </div>
        <button
          type="button"
          onClick={onCreateRecall}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)] whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{locale === 'zh' ? '新建召回演练' : 'New Recall Drill'}</span>
        </button>
      </div>

      {recalls.length === 0 ? (
        <div className="rounded-2xl bg-[var(--block)] py-14 text-center text-sm text-[var(--text-3)]">
          {t.common.empty}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {recalls.map((rc) => (
            <button
              key={rc.id}
              type="button"
              onClick={() => onSelectRecall(rc.id)}
              className="trace-card-hover rounded-2xl bg-[var(--block)] p-4 text-left"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold tabular-nums text-[var(--text-3)]">
                      {rc.recall_no}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                        rc.mode === 'formal'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                          : 'bg-[var(--info-soft)] text-[var(--info-text)]'
                      }`}
                    >
                      {rc.mode === 'formal'
                        ? locale === 'zh'
                          ? '正式召回'
                          : 'Formal'
                        : locale === 'zh'
                          ? '沙盒演练'
                          : 'Sandbox'}
                    </span>
                    <span className="rounded-md bg-[var(--fill)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-2)]">
                      {rc.severity}
                    </span>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-[var(--text)]">{rc.title}</div>
                </div>
                <RecallStatusBadge status={rc.status} />
              </div>

              <div className="mt-2 line-clamp-2 text-xs text-[var(--text-2)]">{rc.reason}</div>

              <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[var(--block-2)] p-2.5 text-center tabular-nums">
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '受影响出货' : 'Shipped'}</div>
                  <div className="text-sm font-semibold text-[var(--danger-text)]">{rc.affected_shipped_qty}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '受影响客户' : 'Customers'}</div>
                  <div className="text-sm font-semibold text-[var(--text)]">{rc.affected_customers_count}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '成品在库' : 'FG Stock'}</div>
                  <div className="text-sm font-semibold text-[var(--text)]">{rc.affected_fg_qty}</div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-3)]">
                <div className="flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span className="tabular-nums">{rc.root_lot_no}</span>
                </div>
                {rc.incomplete_warnings.length > 0 ? (
                  <span className="inline-flex items-center gap-1 text-[var(--warning-text)]">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>
                      {locale === 'zh'
                        ? `${rc.incomplete_warnings.length} 项预警`
                        : `${rc.incomplete_warnings.length} warnings`}
                    </span>
                  </span>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
