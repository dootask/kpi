import { useCallback, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import jsQR from 'jsqr'
import { ArrowDown, ArrowUp, Download, RefreshCw, Share2, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import {
  ActionBtn,
  CopyBtn,
  DownloadIconLabel,
  FileDropZone,
  SegmentedTabs,
  ToolBlock,
  formatBytes,
} from '@/tools/tool-ui'
import { downloadBlob, downloadTextFile, showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { ToolRuntimeContext } from '@/lib/types'

function loadImageFromFile(file: File): Promise<{ img: HTMLImageElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => resolve({ img, url })
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Invalid image'))
    }
    img.src = url
  })
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Export failed'))),
      mime,
      quality,
    )
  })
}

// ============================================================
// 1. 图片压缩 (Image Compressor)
// ============================================================
export function ImageCompressorTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [sourceFile, setSourceFile] = useState<File | null>(null)
  const [sourceUrl, setSourceUrl] = useState('')
  const [origDims, setOrigDims] = useState<{ w: number; h: number } | null>(null)
  const [quality, setQuality] = useState(0.82)
  const [maxWidth, setMaxWidth] = useState(1600)
  const [format, setFormat] = useState<'image/webp' | 'image/jpeg' | 'image/png'>('image/webp')
  const [resultBlob, setResultBlob] = useState<Blob | null>(null)
  const [resultUrl, setResultUrl] = useState('')
  const [resultDims, setResultDims] = useState<{ w: number; h: number } | null>(null)

  useEffect(() => {
    ctx.registerPresetExtractor(() => ({ quality, maxWidth, format }))
    return () => ctx.registerPresetExtractor(null)
  }, [ctx, quality, maxWidth, format])

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.quality === 'number') setQuality(Math.min(1, Math.max(0.1, p.quality)))
    if (typeof p.maxWidth === 'number') setMaxWidth(Math.max(100, Math.round(p.maxWidth)))
    if (p.format === 'image/webp' || p.format === 'image/jpeg' || p.format === 'image/png') {
      setFormat(p.format)
    }
  }, [ctx.appliedPreset])

  const compress = useCallback(
    async (file: File, q: number, maxW: number, mime: string) => {
      try {
        const { img, url } = await loadImageFromFile(file)
        setOrigDims({ w: img.naturalWidth, h: img.naturalHeight })
        const scale = maxW > 0 && img.naturalWidth > maxW ? maxW / img.naturalWidth : 1
        const w = Math.max(1, Math.round(img.naturalWidth * scale))
        const h = Math.max(1, Math.round(img.naturalHeight * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const c2d = canvas.getContext('2d')!
        if (mime === 'image/jpeg') {
          c2d.fillStyle = '#FFFFFF'
          c2d.fillRect(0, 0, w, h)
        }
        c2d.drawImage(img, 0, 0, w, h)
        URL.revokeObjectURL(url)
        const blob = await canvasToBlob(canvas, mime, q)
        setResultBlob(blob)
        setResultDims({ w, h })
        setResultUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev)
          return URL.createObjectURL(blob)
        })
      } catch {
        void showToast('error', t('图片处理失败，请检查文件格式', 'Failed to process image'))
      }
    },
    [t],
  )

  useEffect(() => {
    if (!sourceFile) return
    void compress(sourceFile, quality, maxWidth, format)
  }, [sourceFile, quality, maxWidth, format, compress])

  const handleFile = (files: Array<File>) => {
    const f = files[0]
    if (!f) return
    setSourceFile(f)
    setSourceUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return URL.createObjectURL(f)
    })
  }

  const savedPercent =
    sourceFile && resultBlob
      ? Math.round(((sourceFile.size - resultBlob.size) / Math.max(1, sourceFile.size)) * 100)
      : 0

  const ext = format === 'image/webp' ? 'webp' : format === 'image/jpeg' ? 'jpg' : 'png'

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('压缩参数', 'Compression Settings')}
        extra={
          resultBlob && sourceFile && (
            <ActionBtn
              variant="primary"
              onClick={() => {
                const base = sourceFile.name.replace(/\.[^.]+$/, '')
                downloadBlob(resultBlob, `${base}-compressed.${ext}`)
              }}
            >
              <DownloadIconLabel label={t('下载压缩图', 'Download')} />
            </ActionBtn>
          )
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-[var(--text-2)]">
              <span>{t('输出质量', 'Quality')}</span>
              <span className="tabular-nums text-[var(--text)]">{Math.round(quality * 100)}%</span>
            </label>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.02}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="w-full accent-[var(--brand)]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('最大宽度 (px，0 为原尺寸)', 'Max Width (px, 0 = original)')}
            </label>
            <input
              type="number"
              min={0}
              max={8000}
              step={100}
              value={maxWidth}
              onChange={(e) => setMaxWidth(Math.max(0, Number(e.target.value) || 0))}
              className="tb-input tabular-nums"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('输出格式', 'Output Format')}
            </label>
            <AppSelect
              value={format}
              onValueChange={(v) => setFormat(v as 'image/webp' | 'image/jpeg' | 'image/png')}
              options={[
                { value: 'image/webp', label: 'WebP (体积最优)' },
                { value: 'image/jpeg', label: 'JPEG' },
                { value: 'image/png', label: 'PNG (无损)' },
              ]}
            />
          </div>
        </div>
      </ToolBlock>

      {!sourceFile ? (
        <ToolBlock>
          <FileDropZone
            accept="image/*"
            label={t('点击或拖拽图片到此处进行本地压缩', 'Click or drop an image to compress locally')}
            hint={t('支持 PNG / JPEG / WebP / GIF，全程浏览器离线处理', 'Supports PNG / JPEG / WebP / GIF, 100% offline')}
            onFiles={handleFile}
          />
        </ToolBlock>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <ToolBlock className="!py-3.5">
              <div className="text-xs text-[var(--text-3)]">{t('原始体积', 'Original Size')}</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--text)]">
                {formatBytes(sourceFile.size)}
              </div>
              {origDims && (
                <div className="text-xs tabular-nums text-[var(--text-3)]">
                  {origDims.w} × {origDims.h}
                </div>
              )}
            </ToolBlock>
            <ToolBlock className="!py-3.5">
              <div className="text-xs text-[var(--text-3)]">{t('压缩后体积', 'Compressed Size')}</div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--primary-text)]">
                {resultBlob ? formatBytes(resultBlob.size) : '...'}
              </div>
              {resultDims && (
                <div className="text-xs tabular-nums text-[var(--text-3)]">
                  {resultDims.w} × {resultDims.h}
                </div>
              )}
            </ToolBlock>
            <ToolBlock className="!py-3.5">
              <div className="text-xs text-[var(--text-3)]">{t('体积变化', 'Savings')}</div>
              <div
                className={`mt-1 text-lg font-semibold tabular-nums ${
                  savedPercent >= 0 ? 'text-[var(--primary-text)]' : 'text-[var(--warning-text)]'
                }`}
              >
                {savedPercent >= 0 ? `-${savedPercent}%` : `+${Math.abs(savedPercent)}%`}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSourceFile(null)
                  setResultBlob(null)
                }}
                className="mt-0.5 shrink-0 whitespace-nowrap text-xs text-[var(--text-3)] hover:text-[var(--text)]"
              >
                {t('更换图片', 'Choose another')}
              </button>
            </ToolBlock>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <ToolBlock title={t('原图预览', 'Original Preview')}>
              <div className="flex max-h-80 items-center justify-center overflow-hidden rounded-xl bg-[var(--block-2)] p-2">
                <img src={sourceUrl} alt="Original" className="max-h-72 max-w-full object-contain" />
              </div>
            </ToolBlock>
            <ToolBlock title={t('压缩后预览', 'Compressed Preview')}>
              <div className="flex max-h-80 items-center justify-center overflow-hidden rounded-xl bg-[var(--block-2)] p-2">
                {resultUrl && (
                  <img src={resultUrl} alt="Compressed" className="max-h-72 max-w-full object-contain" />
                )}
              </div>
            </ToolBlock>
          </div>
        </div>
      )}
    </div>
  )
}

// ============================================================
// 2. 图片裁剪与尺寸调整 (Image Crop & Resize)
// ============================================================
export function ImageCropperTool() {
  const { t } = useI18n()
  const [file, setFile] = useState<File | null>(null)
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null)
  const [imgUrl, setImgUrl] = useState('')
  const [ratio, setRatio] = useState<'free' | '1:1' | '16:9' | '4:3' | '3:2' | '9:16'>('free')
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 400, h: 400 })
  const [outW, setOutW] = useState(400)
  const [outH, setOutH] = useState(400)
  const [lockOut, setLockOut] = useState(true)
  const [format, setFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png')
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const handleFiles = async (files: Array<File>) => {
    const f = files[0]
    if (!f) return
    try {
      const { img, url } = await loadImageFromFile(f)
      setFile(f)
      setImgEl(img)
      setImgUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return url
      })
      setCrop({ x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight })
      setOutW(img.naturalWidth)
      setOutH(img.naturalHeight)
    } catch {
      void showToast('error', t('无法读取该图片', 'Unable to load image'))
    }
  }

  const applyAspectRatio = (next: typeof ratio) => {
    setRatio(next)
    if (!imgEl || next === 'free') return
    const [rw, rh] = next.split(':').map(Number)
    const targetRatio = rw / rh
    let nw = imgEl.naturalWidth
    let nh = Math.round(nw / targetRatio)
    if (nh > imgEl.naturalHeight) {
      nh = imgEl.naturalHeight
      nw = Math.round(nh * targetRatio)
    }
    const nx = Math.round((imgEl.naturalWidth - nw) / 2)
    const ny = Math.round((imgEl.naturalHeight - nh) / 2)
    setCrop({ x: nx, y: ny, w: nw, h: nh })
    setOutW(nw)
    setOutH(nh)
  }

  useEffect(() => {
    if (!imgEl || !previewCanvasRef.current) return
    const canvas = previewCanvasRef.current
    const maxPreview = 520
    const scale = Math.min(1, maxPreview / Math.max(imgEl.naturalWidth, imgEl.naturalHeight))
    canvas.width = Math.max(1, Math.round(imgEl.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(imgEl.naturalHeight * scale))
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height)
    // Dim outside crop region
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const sx = crop.x * scale
    const sy = crop.y * scale
    const sw = crop.w * scale
    const sh = crop.h * scale
    ctx.drawImage(imgEl, crop.x, crop.y, crop.w, crop.h, sx, sy, sw, sh)
    ctx.strokeStyle = '#84C56A'
    ctx.lineWidth = 2
    ctx.strokeRect(sx, sy, sw, sh)
  }, [imgEl, crop, imgUrl])

  const handleExport = async () => {
    if (!imgEl || !file) return
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(outW))
    canvas.height = Math.max(1, Math.round(outH))
    const ctx = canvas.getContext('2d')!
    if (format === 'image/jpeg') {
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }
    ctx.drawImage(
      imgEl,
      crop.x,
      crop.y,
      crop.w,
      crop.h,
      0,
      0,
      canvas.width,
      canvas.height,
    )
    const blob = await canvasToBlob(canvas, format, 0.92)
    const ext = format === 'image/png' ? 'png' : format === 'image/webp' ? 'webp' : 'jpg'
    const base = file.name.replace(/\.[^.]+$/, '')
    downloadBlob(blob, `${base}-${canvas.width}x${canvas.height}.${ext}`)
    void showToast('success', t('已导出裁剪后的图片', 'Exported cropped image'))
  }

  return (
    <div className="space-y-4">
      {!imgEl ? (
        <ToolBlock>
          <FileDropZone
            accept="image/*"
            label={t('选择或拖入需要裁剪/调整尺寸的图片', 'Choose or drop an image to crop & resize')}
            hint={t('支持比例锁定（1:1 / 16:9 / 4:3 等）与自定义输出分辨率', 'Aspect ratio lock & exact output resolution')}
            onFiles={(f) => void handleFiles(f)}
          />
        </ToolBlock>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <ToolBlock
            title={`${t('裁剪预览', 'Crop Preview')} (${imgEl.naturalWidth} × ${imgEl.naturalHeight})`}
            extra={
              <ActionBtn variant="ghost" onClick={() => { setImgEl(null); setFile(null) }}>
                {t('重新选图', 'Change Image')}
              </ActionBtn>
            }
            className="lg:col-span-7"
          >
            <div className="flex items-center justify-center overflow-hidden rounded-xl bg-[var(--block-2)] p-3">
              <canvas ref={previewCanvasRef} className="max-w-full rounded-lg" />
            </div>
          </ToolBlock>

          <ToolBlock title={t('裁切与输出尺寸', 'Crop & Output Size')} className="lg:col-span-5">
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('比例预设', 'Aspect Ratio')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(['free', '1:1', '16:9', '4:3', '3:2', '9:16'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => applyAspectRatio(r)}
                      className={`h-7 shrink-0 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors ${
                        ratio === r
                          ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                          : 'bg-[var(--fill)] text-[var(--text-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      {r === 'free' ? t('自由', 'Free') : r}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">X (px)</label>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, imgEl.naturalWidth - 1)}
                    value={crop.x}
                    onChange={(e) => {
                      const x = Math.max(0, Math.min(imgEl.naturalWidth - 1, Number(e.target.value) || 0))
                      setCrop((c) => ({ ...c, x, w: Math.min(c.w, imgEl.naturalWidth - x) }))
                    }}
                    className="tb-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">Y (px)</label>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, imgEl.naturalHeight - 1)}
                    value={crop.y}
                    onChange={(e) => {
                      const y = Math.max(0, Math.min(imgEl.naturalHeight - 1, Number(e.target.value) || 0))
                      setCrop((c) => ({ ...c, y, h: Math.min(c.h, imgEl.naturalHeight - y) }))
                    }}
                    className="tb-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('裁切宽', 'Crop W')}</label>
                  <input
                    type="number"
                    min={1}
                    max={imgEl.naturalWidth - crop.x}
                    value={crop.w}
                    onChange={(e) => {
                      const w = Math.max(1, Math.min(imgEl.naturalWidth - crop.x, Number(e.target.value) || 1))
                      setCrop((c) => ({ ...c, w }))
                      setOutW(w)
                    }}
                    className="tb-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('裁切高', 'Crop H')}</label>
                  <input
                    type="number"
                    min={1}
                    max={imgEl.naturalHeight - crop.y}
                    value={crop.h}
                    onChange={(e) => {
                      const h = Math.max(1, Math.min(imgEl.naturalHeight - crop.y, Number(e.target.value) || 1))
                      setCrop((c) => ({ ...c, h }))
                      setOutH(h)
                    }}
                    className="tb-input tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-2 border-t border-[var(--separator)] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-2)]">
                    {t('导出分辨率', 'Output Size')}
                  </span>
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-2)]">
                    <input
                      type="checkbox"
                      checked={lockOut}
                      onChange={(e) => setLockOut(e.target.checked)}
                      className="accent-[var(--brand)]"
                    />
                    {t('锁定比例', 'Lock Ratio')}
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="number"
                    min={1}
                    value={outW}
                    onChange={(e) => {
                      const w = Math.max(1, Number(e.target.value) || 1)
                      setOutW(w)
                      if (lockOut && crop.w > 0) {
                        setOutH(Math.max(1, Math.round((w * crop.h) / crop.w)))
                      }
                    }}
                    className="tb-input tabular-nums"
                    placeholder="Width"
                  />
                  <input
                    type="number"
                    min={1}
                    value={outH}
                    onChange={(e) => {
                      const h = Math.max(1, Number(e.target.value) || 1)
                      setOutH(h)
                      if (lockOut && crop.h > 0) {
                        setOutW(Math.max(1, Math.round((h * crop.w) / crop.h)))
                      }
                    }}
                    className="tb-input tabular-nums"
                    placeholder="Height"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('导出格式', 'Format')}
                </label>
                <AppSelect
                  value={format}
                  onValueChange={(v) => setFormat(v as 'image/png' | 'image/jpeg' | 'image/webp')}
                  options={[
                    { value: 'image/png', label: 'PNG' },
                    { value: 'image/webp', label: 'WebP' },
                    { value: 'image/jpeg', label: 'JPEG' },
                  ]}
                />
              </div>

              <ActionBtn variant="primary" onClick={() => void handleExport()} className="w-full">
                <DownloadIconLabel label={t('导出裁切图片', 'Export Cropped Image')} />
              </ActionBtn>
            </div>
          </ToolBlock>
        </div>
      )}
    </div>
  )
}

// ============================================================
// 3. 图片格式互转 (Image Format Converter)
// ============================================================
interface ConvertItem {
  id: string
  file: File
  origSize: number
  width: number
  height: number
  outBlob: Blob | null
  outUrl: string
}

export function ImageConverterTool() {
  const { t } = useI18n()
  const [targetFormat, setTargetFormat] = useState<'image/webp' | 'image/png' | 'image/jpeg'>('image/webp')
  const [quality, setQuality] = useState(0.9)
  const [items, setItems] = useState<Array<ConvertItem>>([])

  const convertFile = async (file: File, fmt: string, q: number): Promise<ConvertItem> => {
    const { img, url } = await loadImageFromFile(file)
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const c2d = canvas.getContext('2d')!
    if (fmt === 'image/jpeg') {
      c2d.fillStyle = '#FFFFFF'
      c2d.fillRect(0, 0, canvas.width, canvas.height)
    }
    c2d.drawImage(img, 0, 0)
    URL.revokeObjectURL(url)
    const outBlob = await canvasToBlob(canvas, fmt, q)
    return {
      id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      origSize: file.size,
      width: img.naturalWidth,
      height: img.naturalHeight,
      outBlob,
      outUrl: URL.createObjectURL(outBlob),
    }
  }

  const handleFiles = async (files: Array<File>) => {
    const next: Array<ConvertItem> = []
    for (const f of files) {
      try {
        next.push(await convertFile(f, targetFormat, quality))
      } catch {
        // skip unreadable
      }
    }
    setItems((prev) => [...prev, ...next])
  }

  const reconvertAll = async (fmt: 'image/webp' | 'image/png' | 'image/jpeg', q: number) => {
    setTargetFormat(fmt)
    setQuality(q)
    const updated: Array<ConvertItem> = []
    for (const item of items) {
      if (item.outUrl) URL.revokeObjectURL(item.outUrl)
      updated.push(await convertFile(item.file, fmt, q))
    }
    setItems(updated)
  }

  const ext = targetFormat === 'image/webp' ? 'webp' : targetFormat === 'image/png' ? 'png' : 'jpg'

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('批量格式转换配置', 'Batch Conversion Settings')}
        extra={
          items.length > 0 && (
            <>
              <ActionBtn
                variant="ghost"
                onClick={() => {
                  items.forEach((i) => i.outUrl && URL.revokeObjectURL(i.outUrl))
                  setItems([])
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('清空', 'Clear')}</span>
              </ActionBtn>
              <ActionBtn
                variant="primary"
                onClick={() => {
                  items.forEach((i) => {
                    if (i.outBlob) {
                      const base = i.file.name.replace(/\.[^.]+$/, '')
                      downloadBlob(i.outBlob, `${base}.${ext}`)
                    }
                  })
                  void showToast('success', t(`已触发 ${items.length} 张图片下载`, `Downloaded ${items.length} images`))
                }}
              >
                <DownloadIconLabel label={t(`全部下载 (${items.length})`, `Download All (${items.length})`)} />
              </ActionBtn>
            </>
          )
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
              {t('目标格式', 'Target Format')}
            </label>
            <AppSelect
              value={targetFormat}
              onValueChange={(v) =>
                void reconvertAll(v as 'image/webp' | 'image/png' | 'image/jpeg', quality)
              }
              options={[
                { value: 'image/webp', label: 'WebP' },
                { value: 'image/png', label: 'PNG' },
                { value: 'image/jpeg', label: 'JPEG' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-[var(--text-2)]">
              <span>{t('编码质量 (JPEG / WebP)', 'Quality (JPEG / WebP)')}</span>
              <span className="tabular-nums text-[var(--text)]">{Math.round(quality * 100)}%</span>
            </label>
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={quality}
              onChange={(e) => void reconvertAll(targetFormat, Number(e.target.value))}
              className="w-full accent-[var(--brand)]"
            />
          </div>
        </div>
      </ToolBlock>

      <ToolBlock>
        <FileDropZone
          accept="image/*"
          multiple
          label={t('选择或批量拖入多张图片（PNG / JPEG / WebP / SVG）', 'Drop one or more images (PNG / JPEG / WebP / SVG)')}
          hint={t('全部在本地浏览器内完成转换，不上传任何图片', '100% client-side conversion')}
          onFiles={(f) => void handleFiles(f)}
        />

        {items.length > 0 && (
          <div className="mt-4 divide-y divide-[var(--separator)]">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <img
                    src={item.outUrl}
                    alt={item.file.name}
                    className="h-11 w-11 shrink-0 rounded-lg bg-[var(--block-2)] object-cover"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[var(--text)]">
                      {item.file.name.replace(/\.[^.]+$/, '')}.{ext}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 text-xs tabular-nums text-[var(--text-3)]">
                      <span>{item.width} × {item.height}</span>
                      <span>
                        {formatBytes(item.origSize)} → {item.outBlob ? formatBytes(item.outBlob.size) : '...'}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <ActionBtn
                    onClick={() => {
                      if (!item.outBlob) return
                      const base = item.file.name.replace(/\.[^.]+$/, '')
                      downloadBlob(item.outBlob, `${base}.${ext}`)
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t('下载', 'Download')}</span>
                  </ActionBtn>
                </div>
              </div>
            ))}
          </div>
        )}
      </ToolBlock>
    </div>
  )
}

// ============================================================
// 4. 二维码生成与解码 (QR Code Generator & Decoder)
// ============================================================
export function QrCodecTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'generate' | 'decode'>('generate')
  const [text, setText] = useState('https://example.com')
  const [size, setSize] = useState(280)
  const [margin, setMargin] = useState(2)
  const [level, setLevel] = useState<'L' | 'M' | 'Q' | 'H'>('M')
  const [fgColor, setFgColor] = useState('#1F2329')
  const [bgColor, setBgColor] = useState('#FFFFFF')
  const [pngUrl, setPngUrl] = useState('')
  const [svgStr, setSvgStr] = useState('')
  const [decoded, setDecoded] = useState('')
  const [decodeErr, setDecodeErr] = useState('')

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.text === 'string') {
      setTab('generate')
      setText(p.text)
    }
  }, [ctx.appliedPreset])

  useEffect(() => {
    if (!text.trim()) {
      setPngUrl('')
      setSvgStr('')
      return
    }
    let cancelled = false
    const opts = {
      width: size,
      margin,
      errorCorrectionLevel: level,
      color: { dark: fgColor, light: bgColor },
    }
    Promise.all([QRCode.toDataURL(text, opts), QRCode.toString(text, { ...opts, type: 'svg' })])
      .then(([dataUrl, svg]) => {
        if (!cancelled) {
          setPngUrl(dataUrl)
          setSvgStr(svg)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPngUrl('')
          setSvgStr('')
        }
      })
    return () => {
      cancelled = true
    }
  }, [text, size, margin, level, fgColor, bgColor])

  const decodeFile = useCallback(
    async (file: File) => {
      setDecodeErr('')
      setDecoded('')
      try {
        const { img, url } = await loadImageFromFile(file)
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const c2d = canvas.getContext('2d')!
        c2d.drawImage(img, 0, 0)
        URL.revokeObjectURL(url)
        const imgData = c2d.getImageData(0, 0, canvas.width, canvas.height)
        const result = jsQR(imgData.data, imgData.width, imgData.height)
        if (result?.data) {
          setDecoded(result.data)
          void showToast('success', t('二维码解码成功', 'QR code decoded'))
        } else {
          setDecodeErr(t('未在图片中识别到有效二维码', 'No QR code detected in image'))
        }
      } catch {
        setDecodeErr(t('读取图片失败', 'Failed to read image'))
      }
    },
    [t],
  )

  useEffect(() => {
    if (tab !== 'decode') return
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile()
          if (f) void decodeFile(f)
          break
        }
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [tab, decodeFile])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: 'generate', label: t('生成二维码', 'Generate QR') },
            { value: 'decode', label: t('识别解码二维码', 'Decode QR') },
          ]}
        />
      </div>

      {tab === 'generate' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <ToolBlock title={t('内容与外观设置', 'Content & Style')} className="lg:col-span-7">
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                  {t('文本或链接内容', 'Text or URL')}
                </label>
                <textarea
                  rows={4}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t('输入要编码的文本、URL、Wi-Fi 配置等...', 'Enter text, URL, or payload...')}
                  className="tb-textarea"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('容错等级', 'Error Correction')}
                  </label>
                  <AppSelect
                    value={level}
                    onValueChange={(v) => setLevel(v as 'L' | 'M' | 'Q' | 'H')}
                    options={[
                      { value: 'L', label: 'L (7%)' },
                      { value: 'M', label: 'M (15%)' },
                      { value: 'Q', label: 'Q (25%)' },
                      { value: 'H', label: 'H (30%)' },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('尺寸 (px)', 'Size (px)')}
                  </label>
                  <input
                    type="number"
                    min={120}
                    max={1024}
                    step={20}
                    value={size}
                    onChange={(e) => setSize(Math.min(1024, Math.max(120, Number(e.target.value) || 280)))}
                    className="tb-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--text-2)]">
                    {t('留白边距', 'Margin')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={margin}
                    onChange={(e) => setMargin(Math.min(10, Math.max(0, Number(e.target.value) || 0)))}
                    className="tb-input tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex items-center justify-between rounded-xl bg-[var(--fill)] px-3 py-2 text-xs text-[var(--text-2)]">
                  <span>{t('前景色', 'Foreground')}</span>
                  <input
                    type="color"
                    value={fgColor}
                    onChange={(e) => setFgColor(e.target.value)}
                    className="h-6 w-8 cursor-pointer border-0 bg-transparent"
                  />
                </label>
                <label className="flex items-center justify-between rounded-xl bg-[var(--fill)] px-3 py-2 text-xs text-[var(--text-2)]">
                  <span>{t('背景色', 'Background')}</span>
                  <input
                    type="color"
                    value={bgColor}
                    onChange={(e) => setBgColor(e.target.value)}
                    className="h-6 w-8 cursor-pointer border-0 bg-transparent"
                  />
                </label>
              </div>
            </div>
          </ToolBlock>

          <ToolBlock title={t('实时预览与导出', 'Preview & Export')} className="lg:col-span-5">
            <div className="flex flex-col items-center gap-4">
              <div className="flex min-h-[240px] w-full items-center justify-center rounded-xl bg-[var(--block-2)] p-4">
                {pngUrl ? (
                  <img src={pngUrl} alt="QR Code" className="max-h-60 max-w-full rounded-lg" />
                ) : (
                  <span className="text-xs text-[var(--text-3)]">
                    {t('请输入内容生成二维码', 'Enter content to generate QR code')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <ActionBtn
                  variant="primary"
                  disabled={!pngUrl}
                  onClick={() => {
                    const a = document.createElement('a')
                    a.href = pngUrl
                    a.download = 'qrcode.png'
                    a.click()
                  }}
                >
                  <DownloadIconLabel label="PNG" />
                </ActionBtn>
                <ActionBtn
                  disabled={!svgStr}
                  onClick={() => downloadTextFile(svgStr, 'qrcode.svg', 'image/svg+xml')}
                >
                  <DownloadIconLabel label="SVG" />
                </ActionBtn>
                <CopyBtn text={pngUrl} label={t('复制 DataURL', 'Copy DataURL')} />
              </div>
            </div>
          </ToolBlock>
        </div>
      ) : (
        <ToolBlock title={t('上传或直接粘贴（Ctrl+V / ⌘V）二维码图片', 'Upload or Paste (Ctrl+V / ⌘V) QR Image')}>
          <FileDropZone
            accept="image/*"
            label={t('点击选择、拖入图片或直接按 Ctrl+V 粘贴截图', 'Click, drop image, or press Ctrl+V to paste')}
            hint={t('使用本地 jsQR 引擎离线解码', 'Decoded offline locally with jsQR')}
            onFiles={(f) => f[0] && void decodeFile(f[0])}
          />
          {decodeErr && (
            <div className="mt-4 rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
              {decodeErr}
            </div>
          )}
          {decoded && (
            <div className="mt-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--primary-text)]">
                  {t('解码结果', 'Decoded Result')}
                </span>
                <div className="flex items-center gap-1.5">
                  <CopyBtn text={decoded} />
                  <ActionBtn
                    onClick={() =>
                      ctx.openCreateSnippet({
                        title: t('二维码解码内容', 'Decoded QR Content'),
                        content: decoded,
                        language: 'plaintext',
                      })
                    }
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>{t('生成片段', 'Share')}</span>
                  </ActionBtn>
                  <ActionBtn variant="ghost" onClick={() => setDecoded('')}>
                    <RefreshCw className="h-3.5 w-3.5" />
                  </ActionBtn>
                </div>
              </div>
              <textarea readOnly rows={4} value={decoded} className="tb-textarea font-mono text-xs" />
            </div>
          )}
        </ToolBlock>
      )}
    </div>
  )
}

// ============================================================
// 28. 批量图片加文字水印 & 长图无缝拼接
// ============================================================
interface BatchImgItem {
  id: string
  file: File
  img: HTMLImageElement
  url: string
}

export function ImageWatermarkStitchTool() {
  const { t } = useI18n()
  const [tab, setTab] = useState<'watermark' | 'stitch'>('watermark')
  const [items, setItems] = useState<Array<BatchImgItem>>([])

  // Watermark settings
  const [wmText, setWmText] = useState('仅供内部使用 · Confidential')
  const [wmPos, setWmPos] = useState<'tile' | 'br' | 'bl' | 'tr' | 'tl' | 'center'>('tile')
  const [wmSize, setWmSize] = useState(28)
  const [wmOpacity, setWmOpacity] = useState(0.28)
  const [wmAngle, setWmAngle] = useState(-28)
  const [wmColor, setWmColor] = useState('#1F2329')
  const [wmFormat, setWmFormat] = useState<'image/webp' | 'image/jpeg' | 'image/png'>('image/webp')
  const [wmQuality, setWmQuality] = useState(0.86)
  const wmCanvasRef = useRef<HTMLCanvasElement | null>(null)

  // Stitch settings
  const [stitchDir, setStitchDir] = useState<'vertical' | 'horizontal'>('vertical')
  const [stitchAlign, setStitchAlign] = useState<'max' | 'min' | 'custom'>('max')
  const [stitchCustomPx, setStitchCustomPx] = useState(1080)
  const [stitchGap, setStitchGap] = useState(12)
  const [stitchPad, setStitchPad] = useState(16)
  const [stitchRadius, setStitchRadius] = useState(8)
  const [stitchBg, setStitchBg] = useState('#FFFFFF')
  const [stitchFormat, setStitchFormat] = useState<'image/png' | 'image/webp'>('image/png')
  const stitchCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const addFiles = async (files: Array<File>) => {
    const loaded: Array<BatchImgItem> = []
    for (const f of files) {
      try {
        const { img, url } = await loadImageFromFile(f)
        loaded.push({ id: `${f.name}-${Date.now()}-${Math.random()}`, file: f, img, url })
      } catch {
        // skip
      }
    }
    setItems((prev) => [...prev, ...loaded])
  }

  const moveItem = (idx: number, delta: -1 | 1) => {
    setItems((prev) => {
      const target = idx + delta
      if (target < 0 || target >= prev.length) return prev
      const copy = [...prev]
      ;[copy[idx], copy[target]] = [copy[target], copy[idx]]
      return copy
    })
  }

  const removeItem = (id: string) => {
    setItems((prev) => {
      const found = prev.find((i) => i.id === id)
      if (found) URL.revokeObjectURL(found.url)
      return prev.filter((i) => i.id !== id)
    })
  }

  const renderWatermarked = useCallback(
    (img: HTMLImageElement, canvas: HTMLCanvasElement, scaleMax = 0) => {
      const scale =
        scaleMax > 0 && Math.max(img.naturalWidth, img.naturalHeight) > scaleMax
          ? scaleMax / Math.max(img.naturalWidth, img.naturalHeight)
          : 1
      const w = Math.max(1, Math.round(img.naturalWidth * scale))
      const h = Math.max(1, Math.round(img.naturalHeight * scale))
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, w, h)
      if (!wmText.trim()) return

      const fontSize = Math.max(12, Math.round(wmSize * scale))
      ctx.save()
      ctx.globalAlpha = wmOpacity
      ctx.fillStyle = wmColor
      ctx.font = `600 ${fontSize}px "Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif`
      ctx.textBaseline = 'middle'

      if (wmPos === 'tile') {
        const rad = (wmAngle * Math.PI) / 180
        const textW = Math.max(ctx.measureText(wmText).width, 80)
        const stepX = textW + fontSize * 3.2
        const stepY = fontSize * 4.5
        const diag = Math.hypot(w, h)
        ctx.translate(w / 2, h / 2)
        ctx.rotate(rad)
        for (let y = -diag; y <= diag; y += stepY) {
          for (let x = -diag; x <= diag; x += stepX) {
            ctx.fillText(wmText, x, y)
          }
        }
      } else {
        const margin = Math.max(16, Math.round(fontSize * 0.9))
        const textW = ctx.measureText(wmText).width
        let x = margin
        let y = h - margin
        if (wmPos === 'br') {
          x = w - textW - margin
          y = h - margin
        } else if (wmPos === 'bl') {
          x = margin
          y = h - margin
        } else if (wmPos === 'tr') {
          x = w - textW - margin
          y = margin
        } else if (wmPos === 'tl') {
          x = margin
          y = margin
        } else if (wmPos === 'center') {
          x = (w - textW) / 2
          y = h / 2
        }
        ctx.fillText(wmText, x, y)
      }
      ctx.restore()
    },
    [wmText, wmPos, wmSize, wmOpacity, wmAngle, wmColor],
  )

  useEffect(() => {
    if (tab !== 'watermark' || !items[0] || !wmCanvasRef.current) return
    renderWatermarked(items[0].img, wmCanvasRef.current, 640)
  }, [tab, items, renderWatermarked])

  const renderStitched = useCallback(
    (canvas: HTMLCanvasElement, previewMax = 0) => {
      if (items.length === 0) return
      const vertical = stitchDir === 'vertical'
      const rawRef = vertical
        ? stitchAlign === 'max'
          ? Math.max(...items.map((i) => i.img.naturalWidth))
          : stitchAlign === 'min'
            ? Math.min(...items.map((i) => i.img.naturalWidth))
            : Math.max(200, stitchCustomPx)
        : stitchAlign === 'max'
          ? Math.max(...items.map((i) => i.img.naturalHeight))
          : stitchAlign === 'min'
            ? Math.min(...items.map((i) => i.img.naturalHeight))
            : Math.max(200, stitchCustomPx)

      const dims = items.map((i) => {
        if (vertical) {
          const w = rawRef
          const h = Math.max(1, Math.round((i.img.naturalHeight * w) / i.img.naturalWidth))
          return { w, h }
        }
        const h = rawRef
        const w = Math.max(1, Math.round((i.img.naturalWidth * h) / i.img.naturalHeight))
        return { w, h }
      })

      const totalW = vertical
        ? rawRef + stitchPad * 2
        : dims.reduce((s, d) => s + d.w, 0) + stitchGap * (dims.length - 1) + stitchPad * 2
      const totalH = vertical
        ? dims.reduce((s, d) => s + d.h, 0) + stitchGap * (dims.length - 1) + stitchPad * 2
        : rawRef + stitchPad * 2

      const scale =
        previewMax > 0 && Math.max(totalW, totalH) > previewMax
          ? previewMax / Math.max(totalW, totalH)
          : 1
      canvas.width = Math.max(1, Math.round(totalW * scale))
      canvas.height = Math.max(1, Math.round(totalH * scale))
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = stitchBg
      ctx.fillRect(0, 0, canvas.width, canvas.height)

      let cursor = stitchPad * scale
      items.forEach((item, idx) => {
        const w = dims[idx].w * scale
        const h = dims[idx].h * scale
        const x = vertical ? stitchPad * scale : cursor
        const y = vertical ? cursor : stitchPad * scale
        const r = Math.min(stitchRadius * scale, w / 2, h / 2)

        ctx.save()
        if (r > 0) {
          ctx.beginPath()
          ctx.roundRect(x, y, w, h, r)
          ctx.clip()
        }
        ctx.drawImage(item.img, x, y, w, h)
        ctx.restore()
        cursor += (vertical ? h : w) + stitchGap * scale
      })
    },
    [items, stitchDir, stitchAlign, stitchCustomPx, stitchGap, stitchPad, stitchRadius, stitchBg],
  )

  useEffect(() => {
    if (tab !== 'stitch' || items.length === 0 || !stitchCanvasRef.current) return
    renderStitched(stitchCanvasRef.current, 720)
  }, [tab, items, renderStitched])

  const exportAllWatermarked = async () => {
    const ext = wmFormat === 'image/webp' ? 'webp' : wmFormat === 'image/jpeg' ? 'jpg' : 'png'
    for (const item of items) {
      const c = document.createElement('canvas')
      renderWatermarked(item.img, c, 0)
      const blob = await canvasToBlob(c, wmFormat, wmQuality)
      const base = item.file.name.replace(/\.[^.]+$/, '')
      downloadBlob(blob, `${base}-watermark.${ext}`)
    }
    void showToast('success', t(`已导出 ${items.length} 张水印图片`, `Exported ${items.length} watermarked images`))
  }

  const exportStitched = async () => {
    const c = document.createElement('canvas')
    renderStitched(c, 0)
    const blob = await canvasToBlob(c, stitchFormat, 0.94)
    const ext = stitchFormat === 'image/webp' ? 'webp' : 'png'
    downloadBlob(blob, `stitched-${items.length}imgs.${ext}`)
    void showToast('success', t('高清长图已导出', 'Stitched image exported'))
  }

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            options={[
              { value: 'watermark', label: t('批量文字水印与压缩', 'Batch Watermark') },
              { value: 'stitch', label: t('长图无缝拼接', 'Long Image Stitch') },
            ]}
          />
          {items.length > 0 && (
            <div className="flex items-center gap-1.5">
              <ActionBtn
                variant="ghost"
                onClick={() => {
                  items.forEach((i) => URL.revokeObjectURL(i.url))
                  setItems([])
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t('清空', 'Clear')}</span>
              </ActionBtn>
              {tab === 'watermark' ? (
                <ActionBtn variant="primary" onClick={() => void exportAllWatermarked()}>
                  <DownloadIconLabel label={t(`批量导出 (${items.length})`, `Export All (${items.length})`)} />
                </ActionBtn>
              ) : (
                <ActionBtn variant="primary" onClick={() => void exportStitched()}>
                  <DownloadIconLabel label={t('导出高清长图', 'Export Stitched')} />
                </ActionBtn>
              )}
            </div>
          )}
        </div>
      </ToolBlock>

      <ToolBlock>
        <FileDropZone
          accept="image/*"
          multiple
          label={t('选择或批量拖入多张图片（可追加）', 'Choose or drop multiple images')}
          hint={t('全程浏览器本地 Canvas 处理，适合敏感文档加水印与多张聊天/页面截图拼接', '100% local Canvas processing')}
          onFiles={(f) => void addFiles(f)}
        />
        {items.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className="flex items-center gap-2 rounded-xl bg-[var(--block-2)] p-2 pr-2.5"
              >
                <img src={item.url} alt={item.file.name} className="h-10 w-10 rounded-lg object-cover" />
                <div className="max-w-[120px] min-w-0">
                  <div className="truncate text-xs font-medium text-[var(--text)]">{item.file.name}</div>
                  <div className="text-[10px] tabular-nums text-[var(--text-3)]">
                    {item.img.naturalWidth}×{item.img.naturalHeight}
                  </div>
                </div>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveItem(idx, -1)}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-2)] tb-hover-fill disabled:opacity-30"
                    title={t('前移', 'Move Up')}
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1}
                    onClick={() => moveItem(idx, 1)}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-2)] tb-hover-fill disabled:opacity-30"
                    title={t('后移', 'Move Down')}
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-2)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger-text)]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </ToolBlock>

      {tab === 'watermark' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <ToolBlock title={t('水印与压缩配置', 'Watermark & Export Settings')} className="lg:col-span-5">
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-2)]">{t('水印文字', 'Watermark Text')}</label>
                <input
                  type="text"
                  value={wmText}
                  onChange={(e) => setWmText(e.target.value)}
                  className="tb-input"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('排布位置', 'Layout')}</label>
                  <AppSelect
                    value={wmPos}
                    onValueChange={(v) => setWmPos(v as typeof wmPos)}
                    options={[
                      { value: 'tile', label: t('全图斜向平铺', 'Diagonal Tile') },
                      { value: 'br', label: t('右下角', 'Bottom Right') },
                      { value: 'bl', label: t('左下角', 'Bottom Left') },
                      { value: 'tr', label: t('右上角', 'Top Right') },
                      { value: 'tl', label: t('左上角', 'Top Left') },
                      { value: 'center', label: t('居中', 'Center') },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('输出格式', 'Format')}</label>
                  <AppSelect
                    value={wmFormat}
                    onValueChange={(v) => setWmFormat(v as typeof wmFormat)}
                    options={[
                      { value: 'image/webp', label: 'WebP' },
                      { value: 'image/jpeg', label: 'JPEG' },
                      { value: 'image/png', label: 'PNG' },
                    ]}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 flex justify-between text-xs text-[var(--text-2)]">
                    <span>{t('字号', 'Font Size')}</span>
                    <span className="tabular-nums">{wmSize}px</span>
                  </label>
                  <input type="range" min={12} max={72} value={wmSize} onChange={(e) => setWmSize(Number(e.target.value))} className="w-full accent-[var(--brand)]" />
                </div>
                <div>
                  <label className="mb-1 flex justify-between text-xs text-[var(--text-2)]">
                    <span>{t('透明度', 'Opacity')}</span>
                    <span className="tabular-nums">{Math.round(wmOpacity * 100)}%</span>
                  </label>
                  <input type="range" min={0.05} max={0.9} step={0.05} value={wmOpacity} onChange={(e) => setWmOpacity(Number(e.target.value))} className="w-full accent-[var(--brand)]" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 flex justify-between text-xs text-[var(--text-2)]">
                    <span>{t('旋转角度', 'Angle')}</span>
                    <span className="tabular-nums">{wmAngle}°</span>
                  </label>
                  <input type="range" min={-60} max={60} value={wmAngle} onChange={(e) => setWmAngle(Number(e.target.value))} className="w-full accent-[var(--brand)]" />
                </div>
                <div>
                  <label className="mb-1 flex justify-between text-xs text-[var(--text-2)]">
                    <span>{t('压缩质量', 'Quality')}</span>
                    <span className="tabular-nums">{Math.round(wmQuality * 100)}%</span>
                  </label>
                  <input type="range" min={0.3} max={1} step={0.02} value={wmQuality} onChange={(e) => setWmQuality(Number(e.target.value))} className="w-full accent-[var(--brand)]" />
                </div>
              </div>
              <label className="flex items-center justify-between rounded-xl bg-[var(--fill)] px-3 py-2 text-xs text-[var(--text-2)]">
                <span>{t('文字颜色', 'Text Color')}</span>
                <input type="color" value={wmColor} onChange={(e) => setWmColor(e.target.value)} className="h-6 w-8 cursor-pointer border-0 bg-transparent" />
              </label>
            </div>
          </ToolBlock>

          <ToolBlock title={t('实时效果预览（首张）', 'Live Preview (First Image)')} className="lg:col-span-7">
            <div className="flex min-h-[280px] items-center justify-center overflow-auto rounded-xl bg-[var(--block-2)] p-3">
              {items[0] ? (
                <canvas ref={wmCanvasRef} className="max-h-96 max-w-full rounded-lg" />
              ) : (
                <span className="text-xs text-[var(--text-3)]">
                  {t('请先添加图片预览水印效果', 'Add images above to preview watermark')}
                </span>
              )}
            </div>
          </ToolBlock>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <ToolBlock title={t('长图拼接配置', 'Stitch Settings')} className="lg:col-span-5">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('拼接方向', 'Direction')}</label>
                  <AppSelect
                    value={stitchDir}
                    onValueChange={(v) => setStitchDir(v as 'vertical' | 'horizontal')}
                    options={[
                      { value: 'vertical', label: t('纵向长图', 'Vertical') },
                      { value: 'horizontal', label: t('横向长图', 'Horizontal') },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('尺寸对齐', 'Align Size')}</label>
                  <AppSelect
                    value={stitchAlign}
                    onValueChange={(v) => setStitchAlign(v as typeof stitchAlign)}
                    options={[
                      { value: 'max', label: t('按最大边等比缩放', 'Match Max') },
                      { value: 'min', label: t('按最小边等比缩放', 'Match Min') },
                      { value: 'custom', label: t('指定固定像素', 'Custom px') },
                    ]}
                  />
                </div>
              </div>
              {stitchAlign === 'custom' && (
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('统一宽度/高度 (px)', 'Target Size (px)')}</label>
                  <input type="number" min={200} max={4000} value={stitchCustomPx} onChange={(e) => setStitchCustomPx(Number(e.target.value) || 1080)} className="tb-input tabular-nums" />
                </div>
              )}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('间距', 'Gap')}</label>
                  <input type="number" min={0} max={100} value={stitchGap} onChange={(e) => setStitchGap(Math.max(0, Number(e.target.value) || 0))} className="tb-input tabular-nums" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('外边距', 'Padding')}</label>
                  <input type="number" min={0} max={100} value={stitchPad} onChange={(e) => setStitchPad(Math.max(0, Number(e.target.value) || 0))} className="tb-input tabular-nums" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-2)]">{t('圆角', 'Radius')}</label>
                  <input type="number" min={0} max={48} value={stitchRadius} onChange={(e) => setStitchRadius(Math.max(0, Number(e.target.value) || 0))} className="tb-input tabular-nums" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex items-center justify-between rounded-xl bg-[var(--fill)] px-3 py-2 text-xs text-[var(--text-2)]">
                  <span>{t('背景色', 'Background')}</span>
                  <input type="color" value={stitchBg} onChange={(e) => setStitchBg(e.target.value)} className="h-6 w-8 cursor-pointer border-0 bg-transparent" />
                </label>
                <AppSelect
                  value={stitchFormat}
                  onValueChange={(v) => setStitchFormat(v as 'image/png' | 'image/webp')}
                  options={[
                    { value: 'image/png', label: 'PNG (高清无损)' },
                    { value: 'image/webp', label: 'WebP (体积更小)' },
                  ]}
                />
              </div>
            </div>
          </ToolBlock>

          <ToolBlock title={t('长图拼接预览', 'Stitched Preview')} className="lg:col-span-7">
            <div className="flex max-h-[460px] min-h-[280px] items-start justify-center overflow-auto rounded-xl bg-[var(--block-2)] p-3">
              {items.length > 0 ? (
                <canvas ref={stitchCanvasRef} className="max-w-full rounded-lg" />
              ) : (
                <span className="self-center text-xs text-[var(--text-3)]">
                  {t('添加 2 张及以上图片即可无缝拼接长图', 'Add 2+ images above to stitch')}
                </span>
              )}
            </div>
          </ToolBlock>
        </div>
      )}
    </div>
  )
}
