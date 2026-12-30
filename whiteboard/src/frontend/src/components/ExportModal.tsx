import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, FileCode2, FileImage, FileText, Loader2, X } from 'lucide-react'
import { exportToBlob, exportToSvg } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import { useBackLayer } from '@/lib/back-intercept'
import { showToast } from '@/lib/dootask'
import { useLocale } from '@/lib/i18n'
import { useAnimatedPresence } from '@/lib/use-animated-presence'

export type ExportFormat = 'png' | 'svg' | 'pdf'

interface ExportModalProps {
  open: boolean
  boardTitle: string
  defaultTheme: 'light' | 'dark'
  getApi: () => ExcalidrawImperativeAPI | null
  onClose: () => void
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function ExportModal({
  open,
  boardTitle,
  defaultTheme,
  getApi,
  onClose,
}: ExportModalProps) {
  const { t } = useLocale()
  const { rendered, state } = useAnimatedPresence(open, 180)

  const [format, setFormat] = useState<ExportFormat>('png')
  const [transparentBg, setTransparentBg] = useState(false)
  const [exportTheme, setExportTheme] = useState<'light' | 'dark'>(defaultTheme)
  const [scale, setScale] = useState<1 | 2 | 3>(2)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) {
      setExportTheme(defaultTheme)
    }
  }, [open, defaultTheme])

  useBackLayer(open, onClose)

  if (!rendered || typeof document === 'undefined') return null

  const safeFilename = (boardTitle || 'whiteboard').replace(/[/\\:*?"<>|]/g, '_')

  const handleExport = async () => {
    const api = getApi()
    if (!api || busy) return
    const elements = api.getSceneElements()
    if (!elements.length) {
      await showToast('warning', t('exportFailed'))
      return
    }
    setBusy(true)
    try {
      const baseState = api.getAppState()
      const files = api.getFiles()
      const darkMode = exportTheme === 'dark'

      if (format === 'png') {
        const blob = await exportToBlob({
          elements,
          appState: {
            ...baseState,
            exportWithDarkMode: darkMode,
            exportBackground: !transparentBg,
            exportScale: scale,
          },
          files,
          mimeType: 'image/png',
        })
        triggerDownload(blob, `${safeFilename}.png`)
      } else if (format === 'svg') {
        const svg = await exportToSvg({
          elements,
          appState: {
            ...baseState,
            exportWithDarkMode: darkMode,
            exportBackground: !transparentBg,
          },
          files,
        })
        const xml = new XMLSerializer().serializeToString(svg)
        const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' })
        triggerDownload(blob, `${safeFilename}.svg`)
      } else {
        // Local browser HD PDF generation via pdf-lib (zero server upload)
        const pngBlob = await exportToBlob({
          elements,
          appState: {
            ...baseState,
            exportWithDarkMode: darkMode,
            exportBackground: true,
            exportScale: scale,
          },
          files,
          mimeType: 'image/png',
        })
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer())
        const { PDFDocument, rgb } = await import('pdf-lib')
        const pdfDoc = await PDFDocument.create()
        const pngImage = await pdfDoc.embedPng(pngBytes)

        const imgW = pngImage.width
        const imgH = pngImage.height
        const isLandscape = imgW >= imgH

        // A4 points: 595.28 x 841.89
        const pageW = isLandscape ? 841.89 : 595.28
        const pageH = isLandscape ? 595.28 : 841.89
        const margin = 28
        const availW = pageW - margin * 2
        const availH = pageH - margin * 2
        const ratio = Math.min(availW / imgW, availH / imgH)
        const drawW = imgW * ratio
        const drawH = imgH * ratio

        const page = pdfDoc.addPage([pageW, pageH])
        if (darkMode) {
          page.drawRectangle({
            x: 0,
            y: 0,
            width: pageW,
            height: pageH,
            color: rgb(0.07, 0.07, 0.08),
          })
        }
        page.drawImage(pngImage, {
          x: (pageW - drawW) / 2,
          y: (pageH - drawH) / 2,
          width: drawW,
          height: drawH,
        })

        const pdfBytes = await pdfDoc.save()
        const pdfBuffer = new ArrayBuffer(pdfBytes.byteLength)
        new Uint8Array(pdfBuffer).set(pdfBytes)
        const pdfBlob = new Blob([pdfBuffer], { type: 'application/pdf' })
        triggerDownload(pdfBlob, `${safeFilename}.pdf`)
      }

      await showToast('success', t('exportDone'))
      onClose()
    } catch {
      await showToast('error', t('exportFailed'))
    } finally {
      setBusy(false)
    }
  }

  const isVisible = state === 'open'

  return createPortal(
    <div
      className={`fixed inset-0 z-[70] flex items-center justify-center bg-[var(--mask)] px-4 pt-[calc(var(--overlay-top)+12px)] pb-[calc(var(--safe-area-bottom)+12px)] transition-opacity duration-180 motion-reduce:transition-none ${
        isVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-state={state}
        className={`flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-2xl bg-[var(--overlay)] text-[var(--text)] transition-all duration-180 motion-reduce:transition-none ${
          isVisible
            ? 'opacity-100 scale-100 translate-y-0'
            : 'opacity-0 scale-95 translate-y-2'
        }`}
        style={{ boxShadow: 'var(--overlay-shadow)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--separator)] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--fill)] text-[var(--text-2)] wb-hover-fill"
            aria-label={t('close')}
          >
            <X className="h-4 w-4" />
          </button>
          <h2 className="truncate text-[15px] font-semibold">
            {t('exportTitle')}
          </h2>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5">
          {/* Format selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[var(--text-2)]">
              {t('exportFormatLabel')}
            </label>
            <div className="grid grid-cols-3 rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
              {(
                [
                  ['png', 'PNG', <FileImage key="png" className="h-3.5 w-3.5 shrink-0" />],
                  ['svg', 'SVG', <FileCode2 key="svg" className="h-3.5 w-3.5 shrink-0" />],
                  ['pdf', 'PDF', <FileText key="pdf" className="h-3.5 w-3.5 shrink-0" />],
                ] as const
              ).map(([val, label, icon]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setFormat(val)}
                  className={`inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[10px] px-2 font-medium whitespace-nowrap transition-colors ${
                    format === val
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Background option (PNG & SVG) */}
          {format !== 'pdf' && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2">
              <span className="text-xs font-medium text-[var(--text)]">
                {t('exportBgLabel')}
              </span>
              <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setTransparentBg(false)}
                  className={`inline-flex h-[28px] items-center rounded-[10px] px-2.5 font-medium whitespace-nowrap transition-colors ${
                    !transparentBg
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  {t('exportBgSolid')}
                </button>
                <button
                  type="button"
                  onClick={() => setTransparentBg(true)}
                  className={`inline-flex h-[28px] items-center rounded-[10px] px-2.5 font-medium whitespace-nowrap transition-colors ${
                    transparentBg
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  {t('exportBgTransparent')}
                </button>
              </div>
            </div>
          )}

          {/* Color theme */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2">
            <span className="text-xs font-medium text-[var(--text)]">
              {t('exportThemeLabel')}
            </span>
            <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
              {(
                [
                  ['light', t('embedThemeLight')],
                  ['dark', t('embedThemeDark')],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setExportTheme(val)}
                  className={`inline-flex h-[28px] items-center rounded-[10px] px-2.5 font-medium whitespace-nowrap transition-colors ${
                    exportTheme === val
                      ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Resolution scale for PNG & PDF */}
          {format !== 'svg' && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--block-2)] px-3 py-2">
              <span className="text-xs font-medium text-[var(--text)]">
                {t('exportScaleLabel')}
              </span>
              <div className="inline-flex rounded-[12px] bg-[var(--fill)] p-0.5 text-xs">
                {([1, 2, 3] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setScale(s)}
                    className={`inline-flex h-[28px] items-center rounded-[10px] px-3 font-medium tabular-nums whitespace-nowrap transition-colors ${
                      scale === s
                        ? 'bg-[var(--segment)] text-[var(--text)] shadow-[var(--segment-shadow)]'
                        : 'text-[var(--text-2)]'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExport()}
            className="inline-flex h-9 pointer-coarse:h-10 w-full items-center justify-center gap-1.5 rounded-lg pointer-coarse:rounded-[10px] bg-[var(--brand)] px-4 text-[13px] font-medium text-white whitespace-nowrap wb-hover-primary disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4 shrink-0" />
            )}
            <span>{busy ? t('exporting') : t('exportNow')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
