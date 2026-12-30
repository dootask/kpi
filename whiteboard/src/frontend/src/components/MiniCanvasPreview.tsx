import { useMemo } from 'react'
import { Shapes } from 'lucide-react'
import type { PreviewShape } from '@/lib/types'

export function MiniCanvasPreview({
  shapes,
  dark,
  heightClassName = 'h-32',
  roundedClassName = 'rounded-t-2xl',
}: {
  shapes?: PreviewShape[]
  dark?: boolean
  heightClassName?: string
  roundedClassName?: string
}) {
  const normalized = useMemo(() => {
    if (!shapes || shapes.length === 0) return null
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity

    for (const s of shapes) {
      const x1 = s.x
      const y1 = s.y
      const x2 = s.x + s.width
      const y2 = s.y + s.height
      minX = Math.min(minX, x1, x2)
      minY = Math.min(minY, y1, y2)
      maxX = Math.max(maxX, x1, x2)
      maxY = Math.max(maxY, y1, y2)
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null
    const pad = 28
    const w = Math.max(120, maxX - minX + pad * 2)
    const h = Math.max(80, maxY - minY + pad * 2)
    return {
      viewBox: `${minX - pad} ${minY - pad} ${w} ${h}`,
      shapes,
    }
  }, [shapes])

  const dotColor = dark ? 'rgba(255,255,255,0.08)' : 'rgba(8,20,56,0.08)'

  return (
    <div
      className={`relative flex ${heightClassName} w-full items-center justify-center overflow-hidden ${roundedClassName} bg-[var(--block-2)] select-none`}
      style={{
        backgroundImage: `radial-gradient(${dotColor} 1px, transparent 1px)`,
        backgroundSize: '14px 14px',
      }}
    >
      {normalized ? (
        <svg
          viewBox={normalized.viewBox}
          className="h-full w-full p-2.5"
          preserveAspectRatio="xMidYMid meet"
        >
          {normalized.shapes.map((s, idx) => {
            const stroke =
              !s.strokeColor ||
              s.strokeColor === '#1e1e1e' ||
              s.strokeColor === '#1f2329'
                ? dark
                  ? '#d4d4d8'
                  : '#4b5563'
                : s.strokeColor
            const fill =
              !s.backgroundColor || s.backgroundColor === 'transparent'
                ? 'none'
                : dark
                  ? `${s.backgroundColor}33`
                  : s.backgroundColor

            if (s.type === 'arrow' || s.type === 'line') {
              return (
                <line
                  key={idx}
                  x1={s.x}
                  y1={s.y}
                  x2={s.x + s.width}
                  y2={s.y + s.height}
                  stroke={stroke}
                  strokeWidth={6}
                  strokeLinecap="round"
                  opacity={0.75}
                />
              )
            }
            if (s.type === 'ellipse') {
              return (
                <ellipse
                  key={idx}
                  cx={s.x + s.width / 2}
                  cy={s.y + s.height / 2}
                  rx={Math.abs(s.width) / 2}
                  ry={Math.abs(s.height) / 2}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={5}
                />
              )
            }
            if (s.type === 'diamond') {
              const cx = s.x + s.width / 2
              const cy = s.y + s.height / 2
              const pts = `${cx},${s.y} ${s.x + s.width},${cy} ${cx},${s.y + s.height} ${s.x},${cy}`
              return (
                <polygon
                  key={idx}
                  points={pts}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={5}
                  strokeLinejoin="round"
                />
              )
            }
            if (s.type === 'text') {
              return (
                <rect
                  key={idx}
                  x={s.x}
                  y={s.y + Math.max(0, s.height * 0.25)}
                  width={Math.max(24, Math.abs(s.width))}
                  height={Math.max(10, Math.min(20, Math.abs(s.height) * 0.45))}
                  rx={4}
                  fill={stroke}
                  opacity={0.28}
                />
              )
            }
            return (
              <rect
                key={idx}
                x={Math.min(s.x, s.x + s.width)}
                y={Math.min(s.y, s.y + s.height)}
                width={Math.max(8, Math.abs(s.width))}
                height={Math.max(8, Math.abs(s.height))}
                rx={12}
                fill={fill}
                stroke={stroke}
                strokeWidth={5}
              />
            )
          })}
        </svg>
      ) : (
        <div className="flex flex-col items-center gap-1.5 text-[var(--text-4)]">
          <Shapes className="h-7 w-7 stroke-[1.5]" />
        </div>
      )}
    </div>
  )
}
