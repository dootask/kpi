import { useEffect, useState } from 'react'
import { ArrowLeft, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { useI18n } from '@/lib/i18n'
import type { LabelScanInfo } from '@/lib/types'

interface Props {
  code: string
  embed: boolean
  onBack: () => void
}

export function ScanView({ code, embed, onBack }: Props) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh'
  const [info, setInfo] = useState<LabelScanInfo | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    api
      .getLabelScan(code)
      .then((res) => {
        if (!cancelled) setInfo(res)
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [code])

  return (
    <div
      className={`mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center ${
        embed ? 'p-3' : 'px-4 py-8'
      }`}
    >
      <div className="rounded-2xl bg-[var(--block)] p-5 shadow-xs">
        <div className="flex items-center justify-between gap-2 pb-4">
          <div className="flex items-center gap-2">
            {!embed ? (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-2)] cal-hover-fill"
                aria-label={t('backToWorkspace')}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : null}
            <h1 className="text-[15px] font-semibold text-[var(--text)]">
              {t('scanTitle')}
            </h1>
          </div>
          {info ? <StatusBadge status={info.status} /> : null}
        </div>

        {loading ? (
          <div className="py-10 text-center text-xs text-[var(--text-3)]">
            {t('loading')}
          </div>
        ) : error || !info ? (
          <div className="rounded-xl bg-[var(--danger-soft)] p-4 text-xs text-[var(--danger-text)]">
            {error || (zh ? '未找到对应量检具' : 'Instrument not found')}
          </div>
        ) : (
          <div className="space-y-4">
            <div
              className={`flex items-center gap-3 rounded-xl p-3.5 ${
                info.usable
                  ? info.tempReleaseUntil
                    ? 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
                    : 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                  : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
              }`}
            >
              {info.usable ? (
                <ShieldCheck className="h-6 w-6 shrink-0" />
              ) : (
                <ShieldAlert className="h-6 w-6 shrink-0" />
              )}
              <div>
                <div className="text-sm font-semibold">
                  {info.usable
                    ? info.tempReleaseUntil
                      ? t('usableTemp')
                      : t('usableYes')
                    : t('usableNo')}
                </div>
                <div className="text-xs opacity-90">
                  {info.code} · {info.name}
                </div>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-[var(--fill-subtle)] p-3.5 text-xs">
              <div>
                <dt className="text-[var(--text-3)]">
                  {zh ? '校准有效期至' : 'Valid Until'}
                </dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-[var(--text)]">
                  {info.nextDueDate || '-'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--text-3)]">
                  {zh ? '量程规格' : 'Range'}
                </dt>
                <dd className="mt-0.5 font-medium text-[var(--text)]">
                  {info.rangeDisplay || '-'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[var(--text-3)]">
                  {zh ? '存放/使用位置' : 'Location'}
                </dt>
                <dd className="mt-0.5 flex items-center gap-1 text-[var(--text)]">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--text-3)]" />
                  <span>{info.location || '-'}</span>
                </dd>
              </div>
            </dl>

            {info.restrictions.length > 0 ? (
              <div className="space-y-1.5 rounded-xl bg-[var(--warning-soft)] p-3 text-xs text-[var(--warning-text)]">
                <div className="font-semibold">
                  {zh ? '限制与放行条件' : 'Restrictions'}
                </div>
                {info.restrictions.map((r, i) => (
                  <p key={i}>• {r}</p>
                ))}
              </div>
            ) : null}

            <p className="text-[11px] text-[var(--text-3)]">
              {t('scanOnlyNotice')} ({info.checkedAsOf})
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
