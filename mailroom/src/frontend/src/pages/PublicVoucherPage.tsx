import { useEffect, useState } from 'react'
import { MapPin, Package, ShieldCheck, Snowflake, XCircle } from 'lucide-react'
import { QrCodeBox } from '@/components/QrCodeBox'
import { apiFetch } from '@/lib/api'
import { useT } from '@/lib/i18n'
import type { PublicGrantVoucher } from '@/lib/types'

/**
 * Public sanitized invited proxy voucher page (`?voucher=<token>`).
 * Strictly exposes ONLY site name, masked parcel/tracking number, remaining units, and one-time short code.
 * Never reveals department tree, full recipient name, phone number, or internal notes.
 */
export function PublicVoucherPage({ token }: { token: string }) {
  const t = useT()
  const [voucher, setVoucher] = useState<PublicGrantVoucher | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    apiFetch<PublicGrantVoucher>(`/public/grants/${encodeURIComponent(token)}`, {
      skipAuth: true,
    })
      .then((v) => {
        if (!cancelled) setVoucher(v)
      })
      .catch(() => {
        if (!cancelled) {
          setVoucher({
            valid: false,
            status: 'invalid',
            message: '代领凭据无效、已使用、已撤回或已过期',
          })
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [token])

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--canvas)] p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[var(--block)] p-6 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#D47A2A] text-white">
          <Package className="size-6" />
        </div>
        <h1 className="text-base font-semibold text-[var(--text)]">
          {t('收发室受邀代领凭据', 'Mailroom Proxy Pickup Voucher')}
        </h1>

        {loading ? (
          <div className="mt-6 space-y-3">
            <div className="mx-auto h-36 w-36 animate-pulse rounded-xl bg-[var(--fill)]" />
            <div className="mx-auto h-5 w-40 animate-pulse rounded bg-[var(--fill)]" />
          </div>
        ) : voucher?.valid && voucher.short_code ? (
          <div className="mt-4 space-y-4">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--primary-soft)] px-3 py-1 text-xs font-medium text-[var(--primary-text)]">
              <ShieldCheck className="size-3.5" />
              <span>{t('一次有效 · 现场核验即用即废', 'One-Time Valid Voucher')}</span>
            </div>

            <div className="flex justify-center">
              <QrCodeBox value={voucher.short_code} size={168} />
            </div>

            <div className="rounded-xl bg-[var(--fill)] px-4 py-3">
              <div className="text-[11px] text-[var(--text-3)]">
                {t('向收发室前台出示此代领短码', 'Present this short code at the desk')}
              </div>
              <div className="mt-0.5 font-mono text-2xl font-bold tracking-[0.22em] text-[var(--primary-text)]">
                {voucher.short_code}
              </div>
            </div>

            <div className="space-y-1.5 rounded-xl bg-[var(--fill-subtle)] p-3 text-left text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-3)]">{t('领取站点', 'Site')}</span>
                <span className="inline-flex items-center gap-1 font-medium">
                  <MapPin className="size-3 text-[var(--primary-text)]" />
                  {voucher.depot_name}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-3)]">{t('遮蔽件号', 'Masked Parcel')}</span>
                <span className="font-mono font-medium">{voucher.parcel_no_masked}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-3)]">{t('承运商 / 尾号', 'Carrier')}</span>
                <span className="font-mono">
                  {voucher.carrier} · {voucher.tracking_no_masked}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-3)]">{t('待领件数', 'Remaining Units')}</span>
                <span className="font-semibold tabular-nums">{voucher.remaining_units}</span>
              </div>
              {voucher.is_cold && (
                <div className="flex items-center gap-1 pt-1 text-[var(--info-text)]">
                  <Snowflake className="size-3.5" />
                  <span>{t('冷藏件，请尽快现场领取', 'Cold-chain parcel — pick up promptly')}</span>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-2 py-4">
            <XCircle className="mx-auto size-10 text-[var(--danger-text)] opacity-80" />
            <div className="text-sm font-medium text-[var(--text)]">
              {t('凭据已失效或不存在', 'Voucher Unavailable')}
            </div>
            <p className="text-xs text-[var(--text-3)]">
              {t(
                '该代领凭据可能已被使用、已由授权人撤回或已超过有效期，请联系收件人重新授权。',
                'This voucher may have been used, revoked, or expired.',
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
