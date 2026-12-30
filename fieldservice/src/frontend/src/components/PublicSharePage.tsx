import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, FileText, MapPin, ShieldCheck, Wrench } from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { fetchPublicShare } from '@/lib/api'
import { useEmbedAutoResize } from '@/lib/embed'
import { formatTimeInZone, useT } from '@/lib/i18n'
import type { PublicShareView } from '@/lib/types'

interface PublicSharePageProps {
  token: string
  embed: boolean
  hideHeader: boolean
}

export default function PublicSharePage({
  token,
  embed,
  hideHeader,
}: PublicSharePageProps) {
  const { t, locale } = useT()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [data, setData] = useState<PublicShareView | null>(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)

  useEmbedAutoResize(rootRef, embed)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchPublicShare(token)
      .then((res) => {
        if (!cancelled) {
          setData(res)
          setErr('')
        }
      })
      .catch((e) => {
        if (!cancelled) setErr(String(e?.message || e))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  return (
    <div
      ref={rootRef}
      className={embed ? 'bg-transparent p-2' : 'min-h-full bg-transparent px-4 py-6'}
    >
      <div className="mx-auto max-w-2xl space-y-4">
        {!hideHeader && (
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F766E] text-white">
              <Wrench className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-semibold text-[var(--text)]">
                {t('publicTitle')}
              </h1>
            </div>
          </div>
        )}

        {loading ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center text-sm text-[var(--text-3)]">
            {t('loading')}
          </div>
        ) : err || !data ? (
          <div className="rounded-2xl bg-[var(--block)] p-6 text-center">
            <div className="text-sm font-semibold text-[var(--danger-text)]">
              {locale === 'zh' ? '链接已关闭、已过期或无权访问' : 'Share link is disabled, expired, or unavailable'}
            </div>
            <p className="mt-1 text-xs text-[var(--text-3)]">{err}</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[var(--block)] p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-xs text-[var(--text-3)]">{data.orderNo}</div>
                  <h2 className="mt-0.5 text-base font-semibold text-[var(--text)]">{data.title}</h2>
                </div>
                <StatusBadge status={data.status} />
              </div>

              <div className="grid grid-cols-1 gap-2 rounded-xl bg-[var(--block-2)] p-3 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '客户：' : 'Customer: '}</span>
                  <span className="font-medium text-[var(--text)]">{data.customerName}</span>
                </div>
                <div className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[var(--text-3)]" />
                  <span className="text-[var(--text)]">{data.siteName}</span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '设备：' : 'Equipment: '}</span>
                  <span className="font-medium text-[var(--text)]">{data.equipmentCode} {data.equipmentName}</span>
                </div>
                <div>
                  <span className="text-[var(--text-3)]">{locale === 'zh' ? '主执行技师：' : 'Technician: '}</span>
                  <span className="font-medium text-[var(--text)]">{data.technician || '—'}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-xl bg-[var(--block-2)] p-2.5">
                  <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '出发' : 'Depart'}</div>
                  <div className="mt-0.5 font-medium tabular-nums">{formatTimeInZone(data.departAt, data.timezone)}</div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-2.5">
                  <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '到场' : 'Arrive'}</div>
                  <div className="mt-0.5 font-medium tabular-nums">{formatTimeInZone(data.arrivalAt, data.timezone)}</div>
                </div>
                <div className="rounded-xl bg-[var(--block-2)] p-2.5">
                  <div className="text-[11px] text-[var(--text-3)]">{locale === 'zh' ? '完工离场' : 'Leave'}</div>
                  <div className="mt-0.5 font-medium tabular-nums">{formatTimeInZone(data.leaveAt, data.timezone)}</div>
                </div>
              </div>
            </div>

            {data.reports.length > 0 && (
              <div className="rounded-2xl bg-[var(--block)] p-5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  <FileText className="h-4 w-4 text-[var(--primary-text)]" />
                  {locale === 'zh' ? '服务报告快照版本' : 'Service Report Snapshots'}
                </div>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {data.reports.map((rep) => (
                    <div key={rep.id} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">v{rep.version} · {rep.status}</span>
                        <span className="tabular-nums text-[var(--text-3)]">
                          {formatTimeInZone(rep.generatedAt, data.timezone)}
                        </span>
                      </div>
                      {rep.revisionReason && (
                        <div className="mt-1 text-[var(--text-2)]">{rep.revisionReason}</div>
                      )}
                      <div className="mt-1 truncate font-mono text-[11px] text-[var(--text-3)]">
                        SHA-256: {rep.sha256}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.signoffs.length > 0 && (
              <div className="rounded-2xl bg-[var(--block)] p-5 space-y-2.5">
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-[var(--primary-text)]" />
                  {locale === 'zh' ? '客户签字确认记录' : 'Customer Sign-Off History'}
                </div>
                <div className="divide-y divide-[var(--separator)] rounded-xl bg-[var(--block-2)]">
                  {data.signoffs.map((s) => (
                    <div key={s.id} className="px-3.5 py-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">
                          {s.signerName} {s.signerRole ? `(${s.signerRole})` : ''} · v{s.reportVersion}
                        </span>
                        <span
                          className={
                            s.decision === 'signed'
                              ? 'text-[var(--primary-text)] font-medium'
                              : 'text-[var(--danger-text)] font-medium'
                          }
                        >
                          {s.decision === 'signed'
                            ? locale === 'zh'
                              ? '已签字确认'
                              : 'Signed'
                            : locale === 'zh'
                              ? '已拒签'
                              : 'Rejected'}
                        </span>
                      </div>
                      {s.rejectReason && (
                        <div className="mt-1 text-[var(--danger-text)]">{s.rejectReason}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 px-1 text-[11px] text-[var(--text-3)]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>{t('publicScopeNote')}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
