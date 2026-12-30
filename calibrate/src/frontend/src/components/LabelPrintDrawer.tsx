import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, Printer, ShieldCheck, ShieldAlert } from 'lucide-react'
import { DrawerShell } from '@/components/DrawerShell'
import { StatusBadge } from '@/components/StatusBadge'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import { encodeQrMatrix } from '@/lib/qr'
import type { LabelPrintPayload } from '@/lib/types'
import { useFrozenSnapshot } from '@/lib/use-animated-presence'

interface Props {
  open: boolean
  instrumentId: string | null
  onClose: () => void
  onPreviewScan: (code: string) => void
}

export default function LabelPrintDrawer({
  open,
  instrumentId,
  onClose,
  onPreviewScan,
}: Props) {
  const { locale } = useI18n()
  const zh = locale === 'zh'
  const activeId = useFrozenSnapshot(instrumentId, open)
  const [payload, setPayload] = useState<LabelPrintPayload | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open || !activeId) return
    let cancelled = false
    setLoading(true)
    api
      .getLabelPrint(activeId)
      .then((res) => {
        if (!cancelled) setPayload(res)
      })
      .catch((err) => {
        if (!cancelled) void showToast('error', (err as Error).message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, activeId])

  const qrMatrix = useMemo(() => {
    if (!payload) return null
    const fullUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${payload.qrUrl}`
        : payload.qrUrl
    return encodeQrMatrix(fullUrl)
  }, [payload])

  return (
    <DrawerShell
      open={open}
      onClose={onClose}
      title={zh ? '量检具二维码标签打印' : 'Calibration QR Label Print'}
      subtitle={
        payload
          ? `${payload.label.code} · ${payload.template.name}`
          : zh
            ? '分页防截断标签模板与扫码权限隔离预览'
            : 'Pagination-safe print label & scoped scan preview'
      }
      widthClass="md:max-w-[520px]"
      footer={
        payload ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onClose()
                onPreviewScan(payload.label.code)
              }}
              className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {zh ? '模拟现场扫码' : 'Simulate Scan'}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-10 md:h-8 items-center gap-1.5 rounded-[10px] md:rounded-lg bg-[var(--brand)] px-4 text-xs font-medium text-white transition-colors cal-hover-primary"
              >
                <Printer className="h-3.5 w-3.5" />
                {zh ? '打印标签' : 'Print Label'}
              </button>
            </div>
          </div>
        ) : null
      }
    >
      {loading || !payload ? (
        <div className="py-12 text-center text-xs text-[var(--text-3)]">
          {zh ? '正在生成二维码标签…' : 'Generating QR label...'}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="cal-print-label rounded-2xl border border-[var(--separator)] bg-[var(--block-2)] p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-bold text-[var(--text)]">
                    {payload.label.code}
                  </span>
                  <StatusBadge status={payload.label.status} />
                </div>
                <p className="text-sm font-medium text-[var(--text)]">
                  {payload.label.name}
                </p>
                <div className="space-y-1 text-xs text-[var(--text-2)]">
                  <div>
                    {zh ? '量程：' : 'Range: '}
                    <span className="text-[var(--text)]">
                      {payload.label.rangeDisplay || '-'}
                    </span>
                  </div>
                  <div>
                    {zh ? '有效期至：' : 'Valid Until: '}
                    <span className="font-medium tabular-nums text-[var(--text)]">
                      {payload.label.nextDueDate || '-'}
                    </span>
                  </div>
                  <div>
                    {zh ? '位置：' : 'Location: '}
                    <span className="text-[var(--text)]">
                      {payload.label.location || '-'}
                    </span>
                  </div>
                </div>
              </div>

              {qrMatrix ? (
                <div className="shrink-0 rounded-xl bg-white p-2 shadow-xs">
                  <svg
                    width={112}
                    height={112}
                    viewBox={`0 0 ${qrMatrix.length + 2} ${qrMatrix.length + 2}`}
                    shapeRendering="crispEdges"
                    aria-label="Calibration QR Code"
                  >
                    <rect
                      width={qrMatrix.length + 2}
                      height={qrMatrix.length + 2}
                      fill="#FFFFFF"
                    />
                    {qrMatrix.map((row, r) =>
                      row.map((dark, c) =>
                        dark ? (
                          <rect
                            key={`${r}-${c}`}
                            x={c + 1}
                            y={r + 1}
                            width={1}
                            height={1}
                            fill="#111111"
                          />
                        ) : null,
                      ),
                    )}
                  </svg>
                </div>
              ) : null}
            </div>

            <div className="mt-3 flex items-center gap-2 border-t border-[var(--separator)] pt-2.5 text-xs">
              {payload.label.usable ? (
                <span className="inline-flex items-center gap-1 font-medium text-[var(--primary-text)]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {payload.label.tempReleaseUntil
                    ? zh
                      ? `限定临时放行至 ${payload.label.tempReleaseUntil}`
                      : `Temp release until ${payload.label.tempReleaseUntil}`
                    : zh
                      ? '扫码核验：允许使用'
                      : 'Authorized for use'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-[var(--danger-text)]">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {zh ? '扫码核验：禁止投入使用' : 'Blocked from use'}
                </span>
              )}
            </div>

            {payload.label.restrictions.length > 0 ? (
              <div className="mt-2 rounded-lg bg-[var(--warning-soft)] px-2.5 py-1.5 text-xs text-[var(--warning-text)]">
                {payload.label.restrictions.join('；')}
              </div>
            ) : null}
          </div>

          <div className="space-y-1.5 text-xs text-[var(--text-2)]">
            <p className="font-medium text-[var(--text)]">
              {zh ? '扫码权限隔离说明' : 'Scan Permission Isolation'}
            </p>
            <p>
              {zh
                ? '现场扫描该二维码仅展示设备编号、名称、校准状态、有效期、存放位置与限制条件，不暴露外送费用、实验室联系方式、证书原件或内部审计记录。'
                : 'Scanning this QR code displays only code, name, status, expiry, location, and restrictions—hiding lab costs, contacts, certificates, and internal audit trails.'}
            </p>
            <p className="font-mono text-[11px] text-[var(--text-3)]">
              {payload.qrUrl}
            </p>
          </div>
        </div>
      )}
    </DrawerShell>
  )
}
