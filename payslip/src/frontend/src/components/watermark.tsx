import { useEffect, useMemo, useState } from 'react'
import { cn } from '#/lib/utils'
import { watermarkSvgDataUrl, watermarkText } from '#/lib/watermark'
import type { WatermarkOptions } from '#/lib/watermark'

function useIsDark(): boolean {
  const [dark, setDark] = useState(
    () =>
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark'),
  )
  useEffect(() => {
    const root = document.documentElement
    const update = () => setDark(root.classList.contains('dark'))
    update()
    const obs = new MutationObserver(update)
    obs.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])
  return dark
}

/**
 * 平铺水印覆盖层：覆盖在 `relative` 父容器之上，不拦截点击（pointer-events:none）。
 * 内容为「机密 · 姓名 · 日期」，浅/深双色下自动切换柔和对比度，既防截屏又不遮挡金额。
 */
export function Watermark({
  name,
  date,
  className,
  options,
}: {
  name: string
  date?: string
  className?: string
  options?: WatermarkOptions
}) {
  const isDark = useIsDark()
  const url = useMemo(() => {
    const resolvedOpts: WatermarkOptions = {
      color: isDark
        ? 'rgba(242, 242, 242, 0.08)'
        : 'rgba(31, 35, 41, 0.08)',
      ...options,
    }
    return watermarkSvgDataUrl(watermarkText(name, date), resolvedOpts)
  }, [name, date, options, isDark])

  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute inset-0 z-10 overflow-hidden select-none',
        className,
      )}
      style={{
        backgroundImage: `url("${url}")`,
        backgroundRepeat: 'repeat',
      }}
    />
  )
}
