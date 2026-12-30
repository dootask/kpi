import { useEffect, useMemo, useRef, useState } from 'react'
import { Pipette, Search } from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { CopyBtn, FileDropZone, SegmentedTabs, ToolBlock } from '@/tools/tool-ui'
import { useI18n } from '@/lib/i18n'
import { showToast } from '@/lib/dootask'
import type { ToolRuntimeContext } from '@/lib/types'

// ============================================================
// 19. 颜色提取与色值转换 (HEX/RGB/HSL/OKLCH + WCAG + 图片吸管/主色盘)
// ============================================================
function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ]
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ]
  }
  return null
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  let h = 0, s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h *= 60
  }
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)]
}

function srgbToLinear(c: number): number {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function rgbToOklch(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r)
  const lg = srgbToLinear(g)
  const lb = srgbToLinear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bk = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const C = Math.sqrt(a * a + bk * bk)
  let H = (Math.atan2(bk, a) * 180) / Math.PI
  if (H < 0) H += 360
  return [Number(L.toFixed(3)), Number(C.toFixed(3)), Number(H.toFixed(1))]
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b)
}

function contrastRatio(c1: [number, number, number], c2: [number, number, number]): number {
  const l1 = relativeLuminance(c1)
  const l2 = relativeLuminance(c2)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

export function ColorConverterTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [hex, setHex] = useState('#84C56A')
  const [bgHex, setBgHex] = useState('#FFFFFF')
  const [palette, setPalette] = useState<Array<string>>([])
  const [hasImage, setHasImage] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    ctx.registerPresetExtractor(() => ({ hex, bgHex }))
    return () => ctx.registerPresetExtractor(null)
  }, [ctx, hex, bgHex])

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.hex === 'string') setHex(p.hex)
    if (typeof p.bgHex === 'string') setBgHex(p.bgHex)
  }, [ctx.appliedPreset])

  const rgb = useMemo(() => hexToRgb(hex) ?? [132, 197, 106] as [number, number, number], [hex])
  const bgRgb = useMemo(() => hexToRgb(bgHex) ?? [255, 255, 255] as [number, number, number], [bgHex])
  const hsl = useMemo(() => rgbToHsl(...rgb), [rgb])
  const oklch = useMemo(() => rgbToOklch(...rgb), [rgb])
  const ratio = useMemo(() => contrastRatio(rgb, bgRgb), [rgb, bgRgb])

  const formats = [
    { label: 'HEX', value: rgbToHex(...rgb) },
    { label: 'RGB', value: `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})` },
    { label: 'HSL', value: `hsl(${hsl[0]}deg ${hsl[1]}% ${hsl[2]}%)` },
    { label: 'OKLCH', value: `oklch(${oklch[0]} ${oklch[1]} ${oklch[2]})` },
  ]

  const loadImageForPicker = (files: Array<File>) => {
    const f = files[0]
    if (!f) return
    const url = URL.createObjectURL(f)
    const img = new Image()
    img.onload = () => {
      setHasImage(true)
      requestAnimationFrame(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const maxW = 560
        const scale = Math.min(1, maxW / img.naturalWidth)
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
        const c2d = canvas.getContext('2d')!
        c2d.drawImage(img, 0, 0, canvas.width, canvas.height)
        URL.revokeObjectURL(url)

        // Extract top 6 dominant quantized buckets
        const imgData = c2d.getImageData(0, 0, canvas.width, canvas.height).data
        const buckets = new Map<string, { r: number; g: number; b: number; count: number }>()
        const step = Math.max(4, Math.floor(imgData.length / 4 / 3000) * 4)
        for (let i = 0; i < imgData.length; i += step) {
          if (imgData[i + 3] < 128) continue
          const r = imgData[i], g = imgData[i + 1], b = imgData[i + 2]
          const key = `${r >> 5}-${g >> 5}-${b >> 5}`
          const cur = buckets.get(key)
          if (cur) {
            cur.r += r
            cur.g += g
            cur.b += b
            cur.count++
          } else {
            buckets.set(key, { r, g, b, count: 1 })
          }
        }
        const top = Array.from(buckets.values())
          .sort((a, b) => b.count - a.count)
          .slice(0, 6)
          .map((b) => rgbToHex(b.r / b.count, b.g / b.count, b.b / b.count))
        setPalette(top)
        if (top[0]) setHex(top[0])
      })
    }
    img.src = url
  }

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * canvas.width)
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * canvas.height)
    const px = canvas.getContext('2d')!.getImageData(x, y, 1, 1).data
    const picked = rgbToHex(px[0], px[1], px[2])
    setHex(picked)
    void showToast('info', `${t('已取色', 'Picked')}: ${picked}`)
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ToolBlock title={t('色值转换', 'Color Converter')}>
          <div className="mb-4 flex items-center gap-3">
            <input
              type="color"
              value={rgbToHex(...rgb)}
              onChange={(e) => setHex(e.target.value.toUpperCase())}
              className="h-12 w-16 cursor-pointer rounded-xl border-0 bg-transparent"
            />
            <input
              type="text"
              value={hex}
              onChange={(e) => setHex(e.target.value)}
              className="tb-input flex-1 font-mono text-sm uppercase"
            />
          </div>
          <div className="space-y-2">
            {formats.map((f) => (
              <div
                key={f.label}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] text-[var(--text-3)]">{f.label}</div>
                  <div className="break-all font-mono text-xs font-medium text-[var(--text)]">{f.value}</div>
                </div>
                <CopyBtn text={f.value} label="" />
              </div>
            ))}
          </div>
        </ToolBlock>

        <ToolBlock title={t('WCAG 2.1 对比度检测', 'WCAG 2.1 Contrast Checker')}>
          <div className="mb-3 flex items-center gap-3">
            <div className="flex-1">
              <label className="mb-1 block text-xs text-[var(--text-2)]">{t('文字/前景色', 'Foreground')}</label>
              <input type="text" value={hex} onChange={(e) => setHex(e.target.value)} className="tb-input font-mono text-xs" />
            </div>
            <div className="flex-1">
              <label className="mb-1 block text-xs text-[var(--text-2)]">{t('背景色', 'Background')}</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={rgbToHex(...bgRgb)}
                  onChange={(e) => setBgHex(e.target.value.toUpperCase())}
                  className="h-8 w-8 shrink-0 cursor-pointer border-0 bg-transparent"
                />
                <input type="text" value={bgHex} onChange={(e) => setBgHex(e.target.value)} className="tb-input font-mono text-xs" />
              </div>
            </div>
          </div>

          <div
            className="mb-3 rounded-xl p-5 text-center transition-colors"
            style={{ backgroundColor: rgbToHex(...bgRgb), color: rgbToHex(...rgb) }}
          >
            <div className="text-xl font-bold">Aa 实用工具箱 Preview</div>
            <div className="mt-1 text-xs">
              {t('正文可读性示例文本 14px Regular', 'Regular body text legibility sample 14px')}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-4 py-3">
            <div>
              <div className="text-[11px] text-[var(--text-3)]">{t('对比度比值', 'Contrast Ratio')}</div>
              <div className="text-lg font-semibold tabular-nums text-[var(--text)]">
                {ratio.toFixed(2)} : 1
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs font-medium">
              {[
                ['AA Normal (4.5)', ratio >= 4.5],
                ['AA Large (3.0)', ratio >= 3.0],
                ['AAA (7.0)', ratio >= 7.0],
              ].map(([lbl, pass]) => (
                <span
                  key={String(lbl)}
                  className={`rounded-full px-2.5 py-0.5 ${
                    pass
                      ? 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
                      : 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
                  }`}
                >
                  {String(lbl)} {pass ? '✓' : '✗'}
                </span>
              ))}
            </div>
          </div>
        </ToolBlock>
      </div>

      <ToolBlock
        title={
          <span className="inline-flex items-center gap-1.5">
            <Pipette className="h-3.5 w-3.5 text-[var(--primary-text)]" />
            {t('图片吸管取色与主色盘提取', 'Image Eyedropper & Dominant Palette')}
          </span>
        }
      >
        {!hasImage ? (
          <FileDropZone
            accept="image/*"
            label={t('上传图片以点击吸管取色并自动提取 6 个主色', 'Upload an image to pick pixels & extract 6 dominant colors')}
            onFiles={loadImageForPicker}
          />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {palette.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setHex(c)}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--fill)] px-2.5 py-1 text-xs font-mono text-[var(--text)]"
                  >
                    <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: c }} />
                    {c}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setHasImage(false)
                  setPalette([])
                }}
                className="shrink-0 whitespace-nowrap text-xs text-[var(--text-3)] hover:text-[var(--text)]"
              >
                {t('重新选图', 'Change Image')}
              </button>
            </div>
            <div className="flex justify-center overflow-auto rounded-xl bg-[var(--block-2)] p-3">
              <canvas
                ref={canvasRef}
                onClick={handleCanvasClick}
                className="max-w-full cursor-crosshair rounded-lg"
                title={t('点击任意像素取色', 'Click any pixel to pick color')}
              />
            </div>
          </div>
        )}
      </ToolBlock>
    </div>
  )
}

// ============================================================
// 20. 单位 / 进制转换
// ============================================================
function parseBigIntRadix(str: string, radix: number): bigint | null {
  const clean = str.trim().replace(/^0[xXbBoO]/, '').replace(/[_\s]/g, '').toLowerCase()
  if (!clean) return null
  const neg = clean.startsWith('-')
  const digits = neg ? clean.slice(1) : clean
  if (!digits) return null
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'
  let acc = 0n
  const base = BigInt(radix)
  for (const ch of digits) {
    const idx = alphabet.indexOf(ch)
    if (idx < 0 || idx >= radix) return null
    acc = acc * base + BigInt(idx)
  }
  return neg ? -acc : acc
}

export function UnitBaseConverterTool() {
  const { t } = useI18n()
  const [tab, setTab] = useState<'radix' | 'storage'>('radix')
  const [radixInput, setRadixInput] = useState('255')
  const [sourceRadix, setSourceRadix] = useState('10')
  const [customRadix, setCustomRadix] = useState(36)

  const [storageVal, setStorageVal] = useState('1024')
  const [storageUnit, setStorageUnit] = useState('MiB')

  const parsedBig = useMemo(
    () => parseBigIntRadix(radixInput, Number(sourceRadix) || 10),
    [radixInput, sourceRadix],
  )

  const storageBytes = useMemo(() => {
    const n = Number(storageVal)
    if (!Number.isFinite(n)) return null
    const map: Record<string, number> = {
      bit: 1 / 8,
      B: 1,
      KB: 1e3,
      MB: 1e6,
      GB: 1e9,
      TB: 1e12,
      KiB: 1024,
      MiB: 1024 ** 2,
      GiB: 1024 ** 3,
      TiB: 1024 ** 4,
    }
    return n * (map[storageUnit] ?? 1)
  }, [storageVal, storageUnit])

  const formatNum = (n: number) =>
    Math.abs(n) >= 1e12 || (n > 0 && n < 1e-4)
      ? n.toExponential(4)
      : Number(n.toFixed(6)).toString()

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <SegmentedTabs
          value={tab}
          onChange={setTab}
          options={[
            { value: 'radix', label: t('进制转换 (2/8/10/16)', 'Radix Base (2/8/10/16)') },
            { value: 'storage', label: t('存储字节换算', 'Storage Bytes') },
          ]}
        />
      </ToolBlock>

      {tab === 'radix' ? (
        <ToolBlock title={t('大整数进制互转', 'BigInt Radix Converter')}>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs text-[var(--text-2)]">{t('输入数值', 'Value')}</label>
              <input
                type="text"
                value={radixInput}
                onChange={(e) => setRadixInput(e.target.value)}
                className="tb-input font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs text-[var(--text-2)]">{t('输入进制', 'Input Base')}</label>
              <AppSelect
                value={sourceRadix}
                onValueChange={setSourceRadix}
                options={[
                  { value: '2', label: t('二进制 (Base 2)', 'Binary (2)') },
                  { value: '8', label: t('八进制 (Base 8)', 'Octal (8)') },
                  { value: '10', label: t('十进制 (Base 10)', 'Decimal (10)') },
                  { value: '16', label: t('十六进制 (Base 16)', 'Hex (16)') },
                ]}
              />
            </div>
          </div>

          {parsedBig === null ? (
            <div className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
              {t('输入不符合所选进制格式', 'Invalid number for selected radix')}
            </div>
          ) : (
            <div className="space-y-2">
              {[
                [t('二进制 (Base 2)', 'Binary (2)'), parsedBig.toString(2)],
                [t('八进制 (Base 8)', 'Octal (8)'), parsedBig.toString(8)],
                [t('十进制 (Base 10)', 'Decimal (10)'), parsedBig.toString(10)],
                [t('十六进制 (Base 16)', 'Hex (16)'), parsedBig.toString(16).toUpperCase()],
                [t(`自定义进制 (Base ${customRadix})`, `Custom (Base ${customRadix})`), parsedBig.toString(customRadix).toUpperCase()],
              ].map(([lbl, val]) => (
                <div
                  key={lbl}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-4 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-[var(--text-3)]">{lbl}</div>
                    <div className="break-all font-mono text-xs font-medium text-[var(--text)]">{val}</div>
                  </div>
                  <CopyBtn text={val} label="" />
                </div>
              ))}
              <div className="flex items-center gap-2 pt-1 text-xs text-[var(--text-2)]">
                <span>{t('自定义目标进制 (2-36):', 'Custom radix (2-36):')}</span>
                <input
                  type="number"
                  min={2}
                  max={36}
                  value={customRadix}
                  onChange={(e) => setCustomRadix(Math.min(36, Math.max(2, Number(e.target.value) || 36)))}
                  className="tb-input w-24 tabular-nums"
                />
              </div>
            </div>
          )}
        </ToolBlock>
      ) : (
        <ToolBlock title={t('SI 十进制 (1000) 与 IEC 二进制 (1024) 存储换算', 'Storage Byte Converter')}>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs text-[var(--text-2)]">{t('数值', 'Amount')}</label>
              <input
                type="number"
                value={storageVal}
                onChange={(e) => setStorageVal(e.target.value)}
                className="tb-input font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs text-[var(--text-2)]">{t('单位', 'Unit')}</label>
              <AppSelect
                value={storageUnit}
                onValueChange={setStorageUnit}
                options={['bit', 'B', 'KB', 'MB', 'GB', 'TB', 'KiB', 'MiB', 'GiB', 'TiB'].map((u) => ({
                  value: u,
                  label: u,
                }))}
              />
            </div>
          </div>

          {storageBytes !== null && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {[
                ['Bits (b)', storageBytes * 8],
                ['Bytes (B)', storageBytes],
                ['Kilobytes (KB, 10³)', storageBytes / 1e3],
                ['Kibibytes (KiB, 2¹⁰)', storageBytes / 1024],
                ['Megabytes (MB, 10⁶)', storageBytes / 1e6],
                ['Mebibytes (MiB, 2²⁰)', storageBytes / 1024 ** 2],
                ['Gigabytes (GB, 10⁹)', storageBytes / 1e9],
                ['Gibibytes (GiB, 2³⁰)', storageBytes / 1024 ** 3],
                ['Terabytes (TB, 10¹²)', storageBytes / 1e12],
                ['Tebibytes (TiB, 2⁴⁰)', storageBytes / 1024 ** 4],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-[var(--text-3)]">{label}</div>
                    <div className="break-all font-mono text-xs font-medium tabular-nums text-[var(--text)]">
                      {formatNum(Number(val))}
                    </div>
                  </div>
                  <CopyBtn text={formatNum(Number(val))} label="" />
                </div>
              ))}
            </div>
          )}
        </ToolBlock>
      )}
    </div>
  )
}

// ============================================================
// 21. IPv4 CIDR 子网掩码计算器
// ============================================================
function intToIpv4(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
}

function intToBinaryIpv4(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
    .map((o) => o.toString(2).padStart(8, '0'))
    .join('.')
}

function parseIpv4(ip: string): number | null {
  const parts = ip.trim().split('.')
  if (parts.length !== 4) return null
  let acc = 0
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null
    const n = Number(p)
    if (n < 0 || n > 255) return null
    acc = (acc * 256 + n) >>> 0
  }
  return acc >>> 0
}

export function CidrCalculatorTool({ ctx }: { ctx: ToolRuntimeContext }) {
  const { t } = useI18n()
  const [cidr, setCidr] = useState('192.168.10.42/24')

  useEffect(() => {
    if (!ctx.appliedPreset) return
    const p = ctx.appliedPreset.payload
    if (typeof p.cidr === 'string') setCidr(p.cidr)
  }, [ctx.appliedPreset])

  const result = useMemo(() => {
    const [ipStr, prefixStr] = cidr.trim().split('/')
    const ipInt = parseIpv4(ipStr || '')
    const prefix = prefixStr !== undefined ? Number(prefixStr) : 24
    if (ipInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      return null
    }
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
    const wildcard = (~mask) >>> 0
    const network = (ipInt & mask) >>> 0
    const broadcast = (network | wildcard) >>> 0
    const totalHosts = Math.pow(2, 32 - prefix)
    const usableHosts = prefix >= 31 ? totalHosts : Math.max(0, totalHosts - 2)
    const firstHost = prefix >= 31 ? network : (network + 1) >>> 0
    const lastHost = prefix >= 31 ? broadcast : (broadcast - 1) >>> 0
    const firstOctet = (ipInt >>> 24) & 255
    const secondOctet = (ipInt >>> 16) & 255
    const ipClass =
      firstOctet < 128 ? 'A' : firstOctet < 192 ? 'B' : firstOctet < 224 ? 'C' : firstOctet < 240 ? 'D' : 'E'
    const isPrivate =
      firstOctet === 10 ||
      (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31) ||
      (firstOctet === 192 && secondOctet === 168) ||
      firstOctet === 127

    return {
      prefix,
      network: intToIpv4(network),
      broadcast: intToIpv4(broadcast),
      mask: intToIpv4(mask),
      wildcard: intToIpv4(wildcard),
      firstHost: intToIpv4(firstHost),
      lastHost: intToIpv4(lastHost),
      totalHosts,
      usableHosts,
      ipClass,
      isPrivate,
      ipBin: intToBinaryIpv4(ipInt),
      maskBin: intToBinaryIpv4(mask),
    }
  }, [cidr])

  return (
    <div className="space-y-4">
      <ToolBlock
        title={t('IPv4 CIDR 网段', 'IPv4 CIDR Block')}
        extra={
          <div className="flex flex-wrap gap-1.5">
            {['10.0.0.0/8', '172.16.0.0/16', '192.168.1.0/24', '10.24.0.18/28', '198.51.100.1/30'].map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setCidr(ex)}
                className="h-7 shrink-0 whitespace-nowrap rounded-lg bg-[var(--fill)] px-2.5 font-mono text-xs text-[var(--text-2)] tb-hover-fill hover:text-[var(--text)]"
              >
                {ex}
              </button>
            ))}
          </div>
        }
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={cidr}
            onChange={(e) => setCidr(e.target.value)}
            placeholder="192.168.1.0/24"
            className="tb-input flex-1 font-mono text-sm"
          />
          <CopyBtn text={cidr} />
        </div>
        {!result && (
          <div className="mt-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
            {t('请输入合法的 IPv4 CIDR（如 192.168.1.0/24）', 'Enter a valid IPv4 CIDR like 192.168.1.0/24')}
          </div>
        )}
      </ToolBlock>

      {result && (
        <ToolBlock title={t('子网明细', 'Subnet Details')}>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {[
              [t('网络地址', 'Network Address'), `${result.network}/${result.prefix}`],
              [t('广播地址', 'Broadcast Address'), result.broadcast],
              [t('子网掩码', 'Subnet Mask'), result.mask],
              [t('通配符掩码', 'Wildcard Mask'), result.wildcard],
              [t('可用主机范围', 'Usable Host Range'), `${result.firstHost} ~ ${result.lastHost}`],
              [t('可用主机数 / 总地址数', 'Usable / Total'), `${result.usableHosts.toLocaleString()} / ${result.totalHosts.toLocaleString()}`],
              [t('地址类别与属性', 'Class & Scope'), `Class ${result.ipClass} · ${result.isPrivate ? t('私有/内网', 'Private') : t('公网', 'Public')}`],
              [t('IP 二进制', 'IP Binary'), result.ipBin],
              [t('掩码二进制', 'Mask Binary'), result.maskBin],
            ].map(([label, val]) => (
              <div
                key={label}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] text-[var(--text-3)]">{label}</div>
                  <div className="truncate font-mono text-xs font-medium text-[var(--text)]" title={val}>
                    {val}
                  </div>
                </div>
                <CopyBtn text={val} label="" />
              </div>
            ))}
          </div>
        </ToolBlock>
      )}
    </div>
  )
}

// ============================================================
// 22. HTTP 状态码与常用 MIME / ASCII 速查表
// ============================================================
const HTTP_STATUSES = [
  { code: 100, name: 'Continue', zh: '继续发送请求体', en: 'Client should continue with request' },
  { code: 101, name: 'Switching Protocols', zh: '切换协议（如 WebSocket）', en: 'Switching to upgraded protocol' },
  { code: 200, name: 'OK', zh: '请求成功', en: 'Standard successful HTTP response' },
  { code: 201, name: 'Created', zh: '资源已成功创建', en: 'New resource created successfully' },
  { code: 204, name: 'No Content', zh: '成功处理但无返回内容', en: 'Success with no response body' },
  { code: 206, name: 'Partial Content', zh: '分片/断点续传部分内容', en: 'Range request partial payload' },
  { code: 301, name: 'Moved Permanently', zh: '永久重定向', en: 'Resource permanently moved' },
  { code: 302, name: 'Found', zh: '临时重定向', en: 'Temporary redirect' },
  { code: 304, name: 'Not Modified', zh: '资源未修改，使用缓存', en: 'Cached copy is still valid' },
  { code: 307, name: 'Temporary Redirect', zh: '保持方法的临时重定向', en: 'Temporary redirect preserving method' },
  { code: 308, name: 'Permanent Redirect', zh: '保持方法的永久重定向', en: 'Permanent redirect preserving method' },
  { code: 400, name: 'Bad Request', zh: '请求参数或语法错误', en: 'Malformed request syntax or params' },
  { code: 401, name: 'Unauthorized', zh: '未认证或身份令牌无效', en: 'Authentication required or failed' },
  { code: 403, name: 'Forbidden', zh: '已认证但无权限访问', en: 'Authenticated but lacking permissions' },
  { code: 404, name: 'Not Found', zh: '请求的资源不存在', en: 'Target resource not found' },
  { code: 405, name: 'Method Not Allowed', zh: '请求方法不被允许', en: 'HTTP method not supported' },
  { code: 408, name: 'Request Timeout', zh: '请求超时', en: 'Server timed out waiting for request' },
  { code: 409, name: 'Conflict', zh: '资源状态冲突', en: 'Conflict with current resource state' },
  { code: 410, name: 'Gone', zh: '资源已永久移除/过期', en: 'Resource permanently gone' },
  { code: 413, name: 'Payload Too Large', zh: '请求体超过限制大小', en: 'Request payload exceeds limit' },
  { code: 415, name: 'Unsupported Media Type', zh: '不支持的 Content-Type', en: 'Unsupported media format' },
  { code: 422, name: 'Unprocessable Entity', zh: '语法正确但语义校验失败', en: 'Semantic validation error' },
  { code: 429, name: 'Too Many Requests', zh: '触发限流频率限制', en: 'Rate limit exceeded' },
  { code: 500, name: 'Internal Server Error', zh: '服务器内部错误', en: 'Unexpected server error' },
  { code: 502, name: 'Bad Gateway', zh: '上游网关返回无效响应', en: 'Invalid response from upstream' },
  { code: 503, name: 'Service Unavailable', zh: '服务过载或维护中', en: 'Service temporarily unavailable' },
  { code: 504, name: 'Gateway Timeout', zh: '上游网关响应超时', en: 'Upstream gateway timed out' },
]

const MIME_TYPES = [
  { ext: '.json', mime: 'application/json', cat: 'Data' },
  { ext: '.yaml / .yml', mime: 'application/yaml', cat: 'Data' },
  { ext: '.xml', mime: 'application/xml', cat: 'Data' },
  { ext: '.csv', mime: 'text/csv', cat: 'Data' },
  { ext: '.html', mime: 'text/html', cat: 'Web' },
  { ext: '.css', mime: 'text/css', cat: 'Web' },
  { ext: '.js / .mjs', mime: 'text/javascript', cat: 'Web' },
  { ext: '.wasm', mime: 'application/wasm', cat: 'Web' },
  { ext: '.txt', mime: 'text/plain', cat: 'Text' },
  { ext: '.md', mime: 'text/markdown', cat: 'Text' },
  { ext: '.png', mime: 'image/png', cat: 'Image' },
  { ext: '.jpg / .jpeg', mime: 'image/jpeg', cat: 'Image' },
  { ext: '.webp', mime: 'image/webp', cat: 'Image' },
  { ext: '.svg', mime: 'image/svg+xml', cat: 'Image' },
  { ext: '.gif', mime: 'image/gif', cat: 'Image' },
  { ext: '.pdf', mime: 'application/pdf', cat: 'Document' },
  { ext: '.zip', mime: 'application/zip', cat: 'Archive' },
  { ext: '.gz', mime: 'application/gzip', cat: 'Archive' },
  { ext: '.mp4', mime: 'video/mp4', cat: 'Media' },
  { ext: '.mp3', mime: 'audio/mpeg', cat: 'Media' },
  { ext: '.woff2', mime: 'font/woff2', cat: 'Font' },
  { ext: 'form-data', mime: 'multipart/form-data', cat: 'HTTP' },
  { ext: 'urlencoded', mime: 'application/x-www-form-urlencoded', cat: 'HTTP' },
  { ext: 'SSE', mime: 'text/event-stream', cat: 'HTTP' },
  { ext: 'binary', mime: 'application/octet-stream', cat: 'Binary' },
]

const ASCII_CTRL: Record<number, string> = {
  0: 'NUL', 7: 'BEL', 8: 'BS', 9: 'TAB', 10: 'LF (\\n)', 13: 'CR (\\r)', 27: 'ESC', 32: 'SPACE', 127: 'DEL',
}

export function HttpReferenceTool() {
  const { locale, t } = useI18n()
  const [tab, setTab] = useState<'http' | 'mime' | 'ascii'>('http')
  const [search, setSearch] = useState('')

  const q = search.trim().toLowerCase()

  const filteredHttp = useMemo(
    () =>
      HTTP_STATUSES.filter(
        (s) =>
          !q ||
          String(s.code).includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.zh.toLowerCase().includes(q) ||
          s.en.toLowerCase().includes(q),
      ),
    [q],
  )

  const filteredMime = useMemo(
    () =>
      MIME_TYPES.filter(
        (m) =>
          !q ||
          m.ext.toLowerCase().includes(q) ||
          m.mime.toLowerCase().includes(q) ||
          m.cat.toLowerCase().includes(q),
      ),
    [q],
  )

  const asciiRows = useMemo(() => {
    const out: Array<{ dec: number; hex: string; oct: string; bin: string; ch: string }> = []
    for (let i = 0; i < 128; i++) {
      const ch = ASCII_CTRL[i] ?? (i >= 33 && i <= 126 ? String.fromCharCode(i) : `CTRL-${i}`)
      const hex = '0x' + i.toString(16).toUpperCase().padStart(2, '0')
      if (
        !q ||
        String(i) === q ||
        hex.toLowerCase().includes(q) ||
        ch.toLowerCase().includes(q)
      ) {
        out.push({
          dec: i,
          hex,
          oct: i.toString(8).padStart(3, '0'),
          bin: i.toString(2).padStart(8, '0'),
          ch,
        })
      }
    }
    return out
  }, [q])

  const badgeClass = (code: number) => {
    if (code < 200) return 'bg-[var(--info-soft)] text-[var(--info-text)]'
    if (code < 300) return 'bg-[var(--primary-soft)] text-[var(--primary-text)]'
    if (code < 400) return 'bg-[var(--info-soft)] text-[var(--info-text)]'
    if (code < 500) return 'bg-[var(--warning-soft)] text-[var(--warning-text)]'
    return 'bg-[var(--danger-soft)] text-[var(--danger-text)]'
  }

  return (
    <div className="space-y-4">
      <ToolBlock className="!py-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <SegmentedTabs
            value={tab}
            onChange={setTab}
            options={[
              { value: 'http', label: t('HTTP 状态码', 'HTTP Status') },
              { value: 'mime', label: t('常用 MIME', 'MIME Types') },
              { value: 'ascii', label: 'ASCII' },
            ]}
          />
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('过滤状态码 / MIME / ASCII...', 'Filter status / MIME / ASCII...')}
              className="tb-input pl-9"
            />
          </div>
        </div>
      </ToolBlock>

      <ToolBlock className="!p-0 overflow-hidden">
        {tab === 'http' && (
          <div className="divide-y divide-[var(--separator)]">
            {filteredHttp.map((s) => (
              <div
                key={s.code}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 tb-hover-block transition-colors"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className={`rounded-lg px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${badgeClass(s.code)}`}>
                    {s.code}
                  </span>
                  <span className="font-mono text-xs font-medium text-[var(--text)]">
                    {s.name}
                  </span>
                  <span className="text-xs text-[var(--text-2)]">
                    {locale === 'zh' ? s.zh : s.en}
                  </span>
                </div>
                <CopyBtn text={`${s.code} ${s.name}`} label="" />
              </div>
            ))}
          </div>
        )}

        {tab === 'mime' && (
          <div className="divide-y divide-[var(--separator)]">
            {filteredMime.map((m) => (
              <div
                key={m.mime}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 tb-hover-block transition-colors"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-24 shrink-0 font-mono text-xs font-medium text-[var(--primary-text)]">
                    {m.ext}
                  </span>
                  <span className="font-mono text-xs text-[var(--text)]">{m.mime}</span>
                  <span className="rounded-full bg-[var(--fill)] px-2 py-0.5 text-[11px] text-[var(--text-3)]">
                    {m.cat}
                  </span>
                </div>
                <CopyBtn text={m.mime} label="" />
              </div>
            ))}
          </div>
        )}

        {tab === 'ascii' && (
          <div className="max-h-[520px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--block-2)] text-[var(--text-3)]">
                <tr>
                  <th className="py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">DEC</th>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">HEX</th>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">OCT</th>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">BIN</th>
                  <th className="py-2.5 pl-3 pr-4 font-medium whitespace-nowrap">{t('字符', 'Char')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--separator)] font-mono">
                {asciiRows.map((row) => (
                  <tr key={row.dec} className="tb-hover-block">
                    <td className="py-2 pl-4 pr-3 tabular-nums text-[var(--text-2)]">{row.dec}</td>
                    <td className="px-3 py-2 tabular-nums text-[var(--text)]">{row.hex}</td>
                    <td className="px-3 py-2 tabular-nums text-[var(--text-2)]">{row.oct}</td>
                    <td className="px-3 py-2 tabular-nums text-[var(--text-3)]">{row.bin}</td>
                    <td className="py-2 pl-3 pr-4 font-semibold text-[var(--primary-text)]">{row.ch}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ToolBlock>
    </div>
  )
}
