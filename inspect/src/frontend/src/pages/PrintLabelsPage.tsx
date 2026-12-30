import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Printer, ShieldCheck } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { buildPublicScanUrl, fetchPoints } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import type { InspectionPoint } from '@/lib/types'

export function PrintLabelsPage() {
  const { t } = useLocale()
  const [points, setPoints] = useState<Array<InspectionPoint>>([])
  const [qrMap, setQrMap] = useState<Record<string, string>>({})
  const [perPage, setPerPage] = useState<'6' | '9'>('6')
  const [showVerifyCode, setShowVerifyCode] = useState(true)
  const [loading, setLoading] = useState(true)

  const selectedIds = useMemo(() => {
    const raw = new URLSearchParams(window.location.search).get('ids') ?? ''
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  }, [])

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      try {
        const res = await fetchPoints()
        if (cancelled) return
        const filtered =
          selectedIds.length > 0
            ? res.items.filter((p) => selectedIds.includes(p.id))
            : res.items
        setPoints(filtered)

        const QR = await import('qrcode')
        const generated: Record<string, string> = {}
        await Promise.all(
          filtered.map(async (pt) => {
            generated[pt.id] = await QR.toDataURL(
              buildPublicScanUrl(pt.scanToken),
              {
                width: 420,
                margin: 1,
                errorCorrectionLevel: 'M',
                color: { dark: '#111827', light: '#ffffff' },
              },
            )
          }),
        )
        if (!cancelled) setQrMap(generated)
      } catch (err) {
        if (!cancelled) await showToast('error', (err as Error).message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [selectedIds])

  const pageSize = perPage === '9' ? 9 : 6
  const pages = useMemo(() => {
    const out: Array<Array<InspectionPoint>> = []
    for (let i = 0; i < points.length; i += pageSize) {
      out.push(points.slice(i, i + pageSize))
    }
    return out
  }, [points, pageSize])

  return (
    <div className="min-h-screen bg-[var(--canvas)] pb-12">
      {/* 顶部控制条（打印自动隐藏） */}
      <div className="ins-no-print sticky top-0 z-20 border-b border-[var(--separator)] bg-[var(--block)] px-4 py-3 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (window.history.length > 1) window.history.back()
                else window.location.href = '/apps/inspect/'
              }}
              className="inline-flex h-10 md:h-8 items-center gap-1 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] ins-hover-fill"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回
            </button>
            <div>
              <h1 className="text-sm font-semibold text-[var(--text)]">
                A4 巡检二维码贴纸排版打印（共 {points.length} 张 / {pages.length} 页）
              </h1>
              <p className="text-[11px] text-[var(--text-3)]">
                建议使用 A4 不干胶贴纸或普通 A4 纸打印后沿虚线裁切粘贴至设备显著位置
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <AppSelect
              variant="pill"
              value={perPage}
              onValueChange={(v) => setPerPage(v === '9' ? '9' : '6')}
              className="max-w-[180px]"
              options={[
                { value: '6', label: '每页 6 贴（2×3 大贴）' },
                { value: '9', label: '每页 9 贴（3×3 标准）' },
              ]}
            />

            <label className="inline-flex h-10 md:h-8 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--fill)] px-3 text-xs text-[var(--text)]">
              <input
                type="checkbox"
                checked={showVerifyCode}
                onChange={(e) => setShowVerifyCode(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--brand)]"
              />
              印制防伪校验码
            </label>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={points.length === 0}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-full bg-[var(--brand)] px-4 text-xs font-semibold text-white ins-hover-primary disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              立即打印 / 另存 PDF
            </button>
          </div>
        </div>
      </div>

      {/* A4 纸张排版预览与打印区 */}
      <div className="mx-auto mt-6 max-w-[210mm] space-y-6 px-4 print:m-0 print:max-w-none print:space-y-0 print:px-0">
        {loading ? (
          <div className="h-[260mm] animate-pulse rounded-2xl bg-[var(--block)]" />
        ) : pages.length === 0 ? (
          <div className="rounded-2xl bg-[var(--block)] py-16 text-center text-sm text-[var(--text-3)]">
            没有可打印的巡检点位
          </div>
        ) : (
          pages.map((pageItems, pageIdx) => (
            <div
              key={pageIdx}
              className="ins-print-page rounded-2xl bg-white p-6 text-[#1f2329] shadow-sm print:rounded-none print:p-0 print:shadow-none"
            >
              <div
                className={`grid gap-4 ${
                  perPage === '9' ? 'grid-cols-3' : 'grid-cols-2'
                }`}
              >
                {pageItems.map((pt) => (
                  <div
                    key={pt.id}
                    className={`flex flex-col items-center justify-between rounded-xl border border-dashed border-slate-300 bg-white text-center ${
                      perPage === '9' ? 'min-h-[82mm] p-3' : 'min-h-[86mm] p-4'
                    }`}
                  >
                    <div className="w-full">
                      <div className="flex items-center justify-center gap-1 text-[11px] font-semibold text-[#347d1a]">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        设备巡检码 · {t(`freq_${pt.frequency}`)}
                      </div>
                      <div
                        className={`mt-1 line-clamp-1 font-bold text-[#111827] ${
                          perPage === '9' ? 'text-xs' : 'text-sm'
                        }`}
                      >
                        {pt.name}
                      </div>
                      <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-600">
                        编号：{pt.code}
                        {pt.area ? ` · ${pt.area}` : ''}
                      </div>
                      {pt.location && (
                        <div className="line-clamp-1 text-[10px] text-slate-500">
                          位置：{pt.location}
                        </div>
                      )}
                    </div>

                    <div
                      className={`my-2 flex items-center justify-center ${
                        perPage === '9' ? 'h-32 w-32' : 'h-40 w-40'
                      }`}
                    >
                      {qrMap[pt.id] ? (
                        <img
                          src={qrMap[pt.id]}
                          alt={pt.code}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <div className="h-full w-full animate-pulse rounded bg-slate-100" />
                      )}
                    </div>

                    <div className="w-full space-y-1">
                      <div className="text-[10px] font-medium text-slate-600">
                        {pt.publicScanEnabled
                          ? '微信 / 浏览器 / 工作台扫码 3 秒打卡'
                          : '请使用工作台客户端扫码巡检'}
                      </div>
                      {showVerifyCode && pt.verifyCode && (
                        <div className="inline-block rounded bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          校验码：{pt.verifyCode}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
