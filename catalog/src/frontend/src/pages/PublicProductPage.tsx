import { useEffect, useRef, useState } from 'react'
import { Globe, Package, ShieldAlert } from 'lucide-react'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { isEmbedMode, isHideHeaderMode, useEmbedResize } from '@/lib/embed'
import type { PublicProductView } from '@/lib/types'

export function PublicProductPage({ token }: { token: string }) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEmbedResize(rootRef)

  const embed = isEmbedMode()
  const hideHeader = isHideHeaderMode()
  const initialLang =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('lang') || 'zh'
      : 'zh'

  const [lang, setLang] = useState(initialLang)
  const [data, setData] = useState<PublicProductView | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let aborted = false
    setLoading(true)
    setError('')
    api
      .getPublicProduct(token, lang)
      .then((res) => {
        if (!aborted) setData(res)
      })
      .catch(() => {
        if (!aborted) setError('该商品分享链接已失效或已撤销 / This shared product link is unavailable or revoked.')
      })
      .finally(() => {
        if (!aborted) setLoading(false)
      })
    return () => {
      aborted = true
    }
  }, [token, lang])

  return (
    <div
      ref={rootRef}
      className={`min-h-full w-full ${embed ? 'bg-transparent p-2' : 'bg-[var(--canvas)] px-4 py-6 md:px-8'}`}
    >
      <div className="mx-auto max-w-4xl space-y-4">
        {loading ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-sm text-[var(--text-3)]">
            Loading...
          </div>
        ) : error || !data ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-[var(--block)] p-10 text-center">
            <ShieldAlert className="h-10 w-10 text-[var(--text-3)]" />
            <p className="text-sm text-[var(--text-2)]">{error}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {!hideHeader && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--block)] px-5 py-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F766E] text-white">
                    <Package className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h1 className="truncate text-base font-semibold text-[var(--text)]">
                      {data.title}
                    </h1>
                    <p className="truncate text-xs text-[var(--text-3)]">
                      {data.brand} · {data.product_code} · v{data.revision_no}
                    </p>
                  </div>
                </div>
                {data.available_locales.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setLang(lang.startsWith('zh') ? 'en' : 'zh')}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--fill)] px-3 text-xs font-medium text-[var(--text)]"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    <span>{lang.startsWith('zh') ? 'English' : '简体中文'}</span>
                  </button>
                )}
              </div>
            )}

            <div className="rounded-2xl bg-[var(--block)] p-5 space-y-5">
              {data.subtitle && (
                <p className="text-sm font-medium text-[var(--text-2)]">{data.subtitle}</p>
              )}
              {data.description_html && (
                <div
                  className="cat-prose"
                  dangerouslySetInnerHTML={{ __html: data.description_html }}
                />
              )}

              {data.media.length > 0 && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {data.media.map((m) => (
                    <div
                      key={m.id}
                      className="overflow-hidden rounded-xl bg-[var(--block-2)]"
                    >
                      <img
                        src={m.url}
                        alt={m.alt_text}
                        className="aspect-square w-full object-cover"
                      />
                      <div className="px-2.5 py-2 text-[11px] text-[var(--text-3)] truncate">
                        {m.sku_code || 'SPU'} · {m.alt_text}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto rounded-xl bg-[var(--block-2)]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                      <th className="py-2.5 pl-3 pr-2 font-medium whitespace-nowrap">SKU</th>
                      <th className="px-2 py-2.5 font-medium whitespace-nowrap">Specs</th>
                      <th className="py-2.5 pl-2 pr-3 font-medium whitespace-nowrap">Ref Price</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--separator)]">
                    {data.skus.map((sk) => (
                      <tr key={sk.sku_code}>
                        <td className="py-2.5 pl-3 pr-2 font-mono font-medium whitespace-nowrap">{sk.sku_code}</td>
                        <td className="px-2 py-2.5 text-[var(--text-2)]">
                          {Object.entries(sk.variant_attrs || {}).map(([k, v]) => (
                            <StatusBadge key={k} tone="neutral" className="mr-1">
                              {k}: {v}
                            </StatusBadge>
                          ))}
                        </td>
                        <td className="py-2.5 pl-2 pr-3 font-mono tabular-nums whitespace-nowrap">
                          {sk.ref_price ? `${sk.currency || 'CNY'} ${sk.ref_price}` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] text-[var(--text-3)]">{data.notice}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
