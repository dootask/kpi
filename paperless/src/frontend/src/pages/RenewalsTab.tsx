import { useEffect, useState } from 'react'
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Printer,
  RefreshCw,
} from 'lucide-react'
import { CustodyBadge, ExpiryBadge, SecurityBadge } from '@/components/Badges'
import { api } from '@/lib/api'
import { createRenewalTaskSafe, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { DocumentItem, ExpiringGroup } from '@/lib/types'

export interface RenewalsTabProps {
  onOpenDetail: (docId: string) => void
  onOpenRenewal: (doc: DocumentItem) => void
  onPrintExpiry: (docs: DocumentItem[]) => void
  refreshNonce: number
  onChanged: () => void
}

export function RenewalsTab({
  onOpenDetail,
  onOpenRenewal,
  onPrintExpiry,
  refreshNonce,
  onChanged,
}: RenewalsTabProps) {
  const { t, locale } = useI18n()
  const [group, setGroup] = useState<ExpiringGroup | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setLoading(true)
    api
      .getExpiring()
      .then((res) => setGroup(res))
      .catch((err) => void showToast('error', (err as Error).message))
      .finally(() => setLoading(false))
  }, [refreshNonce])

  const handleTask = async (d: DocumentItem) => {
    const deepLink = `${window.location.origin}/apps/paperless/?doc=${d.id}`
    const res = await createRenewalTaskSafe({
      docNo: d.doc_no,
      title: d.title,
      certNo: d.cert_no,
      expiryDate: d.expiry_date,
      legalEntity: d.legal_entity,
      deepLink,
      owner: d.owner_id > 0 ? [d.owner_id] : undefined,
    })
    if (!res) {
      void showToast(
        'warning',
        locale === 'zh'
          ? '未创建续证任务（已取消或非宿主环境）'
          : 'Renewal task not created',
      )
      return
    }
    try {
      await api.linkRenewalTask(d.id, res.taskId)
      void showToast(
        'success',
        locale === 'zh'
          ? `已关联任务 #${res.taskId}`
          : `Linked task #${res.taskId}`,
      )
      onChanged()
    } catch (err) {
      void showToast('error', (err as Error).message)
    }
  }

  const allActionable = [
    ...(group?.expired ?? []),
    ...(group?.within_7d ?? []),
    ...(group?.within_30d ?? []),
    ...(group?.within_60d ?? []),
  ]

  const sections: Array<{
    key: string
    title: string
    tone: string
    items: DocumentItem[]
  }> = [
    {
      key: 'expired',
      title: t('bucketExpired'),
      tone: 'text-[var(--danger-text)]',
      items: group?.expired ?? [],
    },
    {
      key: '7d',
      title: t('bucket7d'),
      tone: 'text-[var(--danger-text)]',
      items: group?.within_7d ?? [],
    },
    {
      key: '30d',
      title: t('bucket30d'),
      tone: 'text-[var(--warning-text)]',
      items: group?.within_30d ?? [],
    },
    {
      key: '60d',
      title: t('bucket60d'),
      tone: 'text-[var(--info-text)]',
      items: group?.within_60d ?? [],
    },
    {
      key: 'permanent',
      title: t('bucketPermanent'),
      tone: 'text-[var(--text-2)]',
      items: group?.permanent ?? [],
    },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--block)] p-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5 text-[var(--danger-text)]">
            <AlertCircle className="h-4 w-4" />
            <span className="font-semibold tabular-nums">
              {(group?.expired.length ?? 0) + (group?.within_7d.length ?? 0)}
            </span>
            <span>{locale === 'zh' ? '已过期 / 7日内急办' : 'Expired / ≤7d'}</span>
          </div>
          <div className="text-[var(--text-2)] tabular-nums">
            {locale === 'zh' ? '30日内' : '≤30d'}:{' '}
            <strong>{group?.within_30d.length ?? 0}</strong> ·{' '}
            {locale === 'zh' ? '60日内' : '≤60d'}:{' '}
            <strong>{group?.within_60d.length ?? 0}</strong>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            onPrintExpiry(
              allActionable.length > 0 ? allActionable : group?.permanent ?? [],
            )
          }
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>{t('printExpiryList')}</span>
        </button>
      </div>

      {loading && !group ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">
          {t('loading')}
        </div>
      ) : (
        sections.map((sec) => {
          if (sec.items.length === 0) return null
          return (
            <div key={sec.key} className="space-y-2">
              <h3 className={`px-1 text-xs font-semibold ${sec.tone}`}>
                {sec.title} ({sec.items.length})
              </h3>
              <div className="divide-y divide-[var(--separator)] overflow-hidden rounded-2xl bg-[var(--block)]">
                {sec.items.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-col gap-3 p-4 transition-colors pl-hover-block md:flex-row md:items-center md:justify-between"
                  >
                    <div
                      onClick={() => onOpenDetail(d.id)}
                      className="min-w-0 flex-1 cursor-pointer space-y-1"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] text-[var(--text-3)]">
                          {d.doc_no}
                        </span>
                        <SecurityBadge level={d.security_level} />
                        <ExpiryBadge
                          expiryDate={d.expiry_date}
                          isPermanent={d.is_permanent}
                          daysUntilExpiry={d.days_until_expiry}
                        />
                        <CustodyBadge status={d.custody_status} />
                        {d.renewal_task_id ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--primary-text)]">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>
                              {t('taskLinked')} #{d.renewal_task_id}
                            </span>
                          </span>
                        ) : null}
                      </div>
                      <div className="text-sm font-semibold text-[var(--text)]">
                        {d.title}
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-2)]">
                        <span>{d.fond_name || d.legal_entity}</span>
                        <span className="font-mono">{d.cert_no || '—'}</span>
                        <span>
                          {locale === 'zh' ? '责任人' : 'Owner'}: {d.owner_name}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleTask(d)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--fill-button-hover)]"
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                        <span>{t('createRenewalTask')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenRenewal(d)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white pl-hover-primary"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{t('renewRevision')}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        })
      )}
    </div>
  )
}
