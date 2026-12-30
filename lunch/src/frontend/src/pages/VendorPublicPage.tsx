import { useEffect, useRef, useState } from 'react'
import { Printer, UtensilsCrossed } from 'lucide-react'
import { api } from '@/lib/api'
import {
  attachEmbedResizeReporter,
  parseEmbedSearchParams,
} from '@/lib/embed'
import { applyDocumentTheme } from '@/lib/dootask'
import { mealTypeText, setAppLocale, useI18n } from '@/lib/i18n'
import { formatDateTimeShort, formatYuan } from '@/lib/utils'

export function VendorPublicPage({ token }: { token: string }) {
  const { isZh } = useI18n()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const embedParams = parseEmbedSearchParams(window.location.search)

  const [data, setData] = useState<Awaited<
    ReturnType<typeof api.getPublicVendorBatch>
  > | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (embedParams.theme) applyDocumentTheme(embedParams.theme)
    if (embedParams.lang) setAppLocale(embedParams.lang)
  }, [])

  useEffect(() => {
    return attachEmbedResizeReporter(rootRef.current, embedParams.embed)
  }, [embedParams.embed, data, error])

  useEffect(() => {
    let active = true
    api
      .getPublicVendorBatch(token)
      .then((res) => {
        if (active) setData(res)
      })
      .catch(() => {
        if (active) {
          setError(
            isZh
              ? '该供应商备餐链接无效、已过期或已被撤销'
              : 'This vendor prep link is invalid, expired, or revoked',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [token])

  return (
    <div
      ref={rootRef}
      className={
        embedParams.embed
          ? 'w-full bg-transparent p-2 text-[var(--text)]'
          : 'mx-auto min-h-screen max-w-3xl bg-transparent px-4 py-6 text-[var(--text)]'
      }
    >
      {loading ? (
        <div className="h-56 animate-pulse rounded-2xl bg-[var(--block)]" />
      ) : error || !data ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--block)] py-16 text-center">
          <UtensilsCrossed className="mb-3 h-10 w-10 text-[var(--text-4)]" />
          <p className="text-sm font-medium text-[var(--text-2)]">{error}</p>
        </div>
      ) : (
        <div className="space-y-4 rounded-2xl bg-[var(--block)] p-5">
          {!embedParams.hideHeader && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--separator)] pb-4">
              <div>
                <h1 className="text-lg font-bold text-[var(--text)]">
                  {data.vendorName} · {isZh ? '备餐汇总单' : 'Prep Sheet'}
                </h1>
                <p className="mt-0.5 text-xs text-[var(--text-3)] tabular-nums">
                  {data.serviceDate} · {mealTypeText(data.mealType, isZh)} · {data.siteName} · {data.batchNo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="ln-no-print inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ln-hover-button"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>{isZh ? '打印备餐单' : 'Print'}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-[var(--block-2)] p-4">
              <div className="text-xs text-[var(--text-3)]">{isZh ? '本批总份数' : 'Total Portions'}</div>
              <div className="mt-1 text-3xl font-bold text-[var(--primary-text)] tabular-nums">
                {data.totalPortions}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--block-2)] p-4">
              <div className="text-xs text-[var(--text-3)]">{isZh ? '备餐总额' : 'Total Amount'}</div>
              <div className="mt-1 text-3xl font-bold text-[var(--text)] tabular-nums">
                {formatYuan(data.totalAmountCents)}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--separator)] text-xs text-[var(--text-3)]">
                  <th className="py-2.5 pr-3 font-medium whitespace-nowrap">{isZh ? '取餐点位' : 'Pickup Point'}</th>
                  <th className="py-2.5 pr-3 font-medium whitespace-nowrap">{isZh ? '餐品名称' : 'Dish'}</th>
                  <th className="py-2.5 pr-3 font-medium whitespace-nowrap">{isZh ? '口味规格' : 'Option'}</th>
                  <th className="py-2.5 text-right font-medium whitespace-nowrap">{isZh ? '份数' : 'Qty'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)]">
                {data.snapshot.map((row, idx) => (
                  <tr key={idx}>
                    <td className="py-3 pr-3 font-medium text-[var(--text-2)]">{row.pickupPointName}</td>
                    <td className="py-3 pr-3 font-semibold text-[var(--text)]">{row.itemName}</td>
                    <td className="py-3 pr-3 text-[var(--text-3)]">{row.optionSelected || '标准'}</td>
                    <td className="py-3 text-right text-lg font-bold text-[var(--primary-text)] tabular-nums">
                      {row.qty}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--separator)] pt-3 text-xs text-[var(--text-3)]">
            <span>{isZh ? '仅展示聚合数量，已隐藏个人隐私信息' : 'Aggregated counts only (no PII)'}</span>
            {data.expiresAt > 0 && (
              <span className="tabular-nums">
                {isZh ? '链接有效期至 ' : 'Valid until '}
                {formatDateTimeShort(data.expiresAt)}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
