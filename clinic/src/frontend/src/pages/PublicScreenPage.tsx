import { useEffect, useRef, useState } from 'react'
import { Monitor, RefreshCw } from 'lucide-react'
import { clinicApi, ApiError } from '@/lib/api'
import { useT } from '@/lib/i18n'
import type { WaitingScreenPayload } from '@/lib/types'

export function PublicScreenPage({ token }: { token: string }) {
  const { t, locale } = useT()
  const [data, setData] = useState<WaitingScreenPayload | null>(null)
  const [error, setError] = useState('')
  const rootRef = useRef<HTMLDivElement | null>(null)

  const sp = new URLSearchParams(window.location.search)
  const isEmbed = sp.get('embed') === '1'
  const hideHeader = sp.get('hideHeader') === '1'

  const load = async () => {
    try {
      const res = await clinicApi.getPublicScreen(token)
      setData(res)
      setError('')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    }
  }

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 15000)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  // Auto-sync iframe height when embedded (?embed=1)
  useEffect(() => {
    if (!isEmbed || window.parent === window || !rootRef.current) return
    let lastHeight = 0
    let debounce = 0
    const report = () => {
      if (!rootRef.current) return
      const h = Math.ceil(rootRef.current.getBoundingClientRect().height)
      if (h > 0 && h !== lastHeight) {
        lastHeight = h
        window.parent.postMessage({ type: 'dootask:clinic:resize', height: h }, '*')
      }
    }
    report()
    const ro = new ResizeObserver(() => {
      window.clearTimeout(debounce)
      debounce = window.setTimeout(report, 50)
    })
    ro.observe(rootRef.current)
    return () => {
      window.clearTimeout(debounce)
      ro.disconnect()
    }
  }, [isEmbed])

  return (
    <div
      ref={rootRef}
      className={`min-h-full w-full ${isEmbed ? 'bg-transparent p-3' : 'bg-[var(--canvas)] p-4 md:p-6'}`}
    >
      <div className="mx-auto max-w-5xl space-y-4">
        {!hideHeader && (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0D9488] text-white">
                <Monitor className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-base font-semibold text-[var(--text)]">
                  {data?.clinic_name || t('appTitle')} · {t('waitingScreen')}
                </h1>
                <p className="text-xs text-[var(--text-3)]">
                  {locale === 'zh'
                    ? '匿名短号叫号公示（不显示患者姓名与病种）'
                    : 'Anonymous Ticket Display (No patient names or clinical info)'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={load}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--block)] px-3 text-xs font-medium text-[var(--text)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {t('refresh')}
            </button>
          </div>
        )}

        {error ? (
          <div className="rounded-2xl bg-[var(--danger-soft)] p-6 text-center text-sm text-[var(--danger-text)]">
            {error}
          </div>
        ) : !data ? (
          <div className="rounded-2xl bg-[var(--block)] p-8 text-center text-xs text-[var(--text-3)]">
            {t('loading')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl bg-[var(--block)] p-5">
              <div className="mb-3 text-sm font-semibold text-[var(--primary-text)]">
                {locale === 'zh' ? '请前往诊室就诊' : 'Now Serving'}
              </div>
              {data.now_serving.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
              ) : (
                <div className="space-y-2.5">
                  {data.now_serving.map((item) => (
                    <div
                      key={item.queue_ticket}
                      className="flex items-center justify-between rounded-xl bg-[var(--primary-soft)] px-4 py-3"
                    >
                      <span className="text-2xl font-bold tabular-nums text-[var(--primary-text)]">
                        {item.queue_ticket}
                      </span>
                      <span className="text-sm font-semibold text-[var(--text)]">
                        {item.room_label || item.department}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-[var(--block)] p-5">
              <div className="mb-3 text-sm font-semibold text-[var(--text)]">
                {locale === 'zh' ? '候诊队列' : 'Waiting'}
              </div>
              {data.waiting.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--text-3)]">{t('noData')}</div>
              ) : (
                <div className="grid grid-cols-3 gap-2.5">
                  {data.waiting.map((item) => (
                    <div
                      key={item.queue_ticket}
                      className="rounded-xl bg-[var(--block-2)] p-3 text-center"
                    >
                      <div className="text-lg font-bold tabular-nums text-[var(--text)]">
                        {item.queue_ticket}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-3)]">
                        {item.department}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
