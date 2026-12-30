import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Grid, Table as TableIcon } from 'lucide-react'
import { useI18n } from '@/lib/i18n'
import type {
  DisplayItem,
  Fixture,
  PlanPlacement,
  PlanValidationResult,
  VisitCheck,
} from '@/lib/types'

interface PlanogramShelfViewProps {
  fixture?: Fixture | null
  placements: PlanPlacement[]
  itemsMap: Record<string, DisplayItem>
  selectedSlotKey: string
  onSelectSlot: (slotKey: string) => void
  onAdjustFacings?: (slotKey: string, delta: number) => void
  validation?: PlanValidationResult | null
  checksBySlot?: Record<string, VisitCheck>
  editable?: boolean
}

function orientedWidth(item: DisplayItem | undefined, orient: string): number {
  if (!item) return 0
  if (orient === 'side') return item.depth_mm
  if (orient === 'rotated') return item.height_mm
  return item.width_mm
}

export function PlanogramShelfView({
  fixture,
  placements,
  itemsMap,
  selectedSlotKey,
  onSelectSlot,
  onAdjustFacings,
  validation,
  checksBySlot,
  editable = false,
}: PlanogramShelfViewProps) {
  const { t } = useI18n()
  const [mode, setMode] = useState<'svg' | 'table'>('svg')

  const placementMap = useMemo(() => {
    const m: Record<string, PlanPlacement> = {}
    for (const p of placements) m[p.slot_key] = p
    return m
  }, [placements])

  const orderedSlots = useMemo(() => {
    if (!fixture) return []
    const out: Array<{
      level: number
      usableWidth: number
      clearHeight: number
      slotKey: string
      xMM: number
      widthMM: number
      heightMM: number
    }> = []
    for (const sh of fixture.shelves) {
      for (const sl of sh.slots) {
        out.push({
          level: sh.level,
          usableWidth: sh.usable_width_mm,
          clearHeight: sh.clear_height_mm,
          slotKey: sl.slot_key,
          xMM: sl.x_mm,
          widthMM: sl.width_mm,
          heightMM: sl.height_mm,
        })
      }
    }
    return out
  }, [fixture])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (orderedSlots.length === 0) return
    const idx = orderedSlots.findIndex((s) => s.slotKey === selectedSlotKey)
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault()
      const next = orderedSlots[(idx + 1 + orderedSlots.length) % orderedSlots.length]
      onSelectSlot(next.slotKey)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault()
      const prev = orderedSlots[(idx - 1 + orderedSlots.length) % orderedSlots.length]
      onSelectSlot(prev.slotKey)
    } else if ((e.key === '+' || e.key === '=') && editable && onAdjustFacings && selectedSlotKey) {
      e.preventDefault()
      onAdjustFacings(selectedSlotKey, 1)
    } else if (e.key === '-' && editable && onAdjustFacings && selectedSlotKey) {
      e.preventDefault()
      onAdjustFacings(selectedSlotKey, -1)
    }
  }

  if (!fixture) {
    return (
      <div className="rounded-xl bg-[var(--fill)] p-6 text-center text-xs text-[var(--text-3)]">
        {t('noData')}
      </div>
    )
  }

  const shelves = fixture.shelves || []
  const svgW = 860
  const padX = 36
  const shelfGap = 24
  const shelfH = 96
  const svgH = Math.max(160, shelves.length * (shelfH + shelfGap) + 32)
  const innerW = svgW - padX * 2

  return (
    <div
      className="space-y-3 outline-none"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label={`${fixture.code} ${fixture.name}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[var(--text-2)]">
          <span className="font-medium text-[var(--text)]">
            {fixture.code} · {fixture.name}
          </span>
          <span className="tabular-nums text-[var(--text-3)]">
            {fixture.width_mm} × {fixture.height_mm} × {fixture.depth_mm} mm
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden text-[11px] text-[var(--text-3)] sm:inline">
            {t('keyboardHint')}
          </span>
          <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5 select-none">
            <button
              type="button"
              onClick={() => setMode('svg')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                mode === 'svg'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={mode === 'svg' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <Grid className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('svgView')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('table')}
              className={`inline-flex h-[28px] items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-medium transition-colors ${
                mode === 'table'
                  ? 'bg-[var(--segment)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
              style={mode === 'table' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
            >
              <TableIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{t('tableView')}</span>
            </button>
          </div>
        </div>
      </div>

      {mode === 'svg' ? (
        <div className="overflow-x-auto rounded-xl bg-[var(--block-2)] p-3 select-none">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="h-auto w-full min-w-[540px]"
            role="img"
            aria-label={`${fixture.name} planogram diagram`}
          >
            {/* Fixture outer frame */}
            <rect
              x={14}
              y={10}
              width={svgW - 28}
              height={svgH - 20}
              rx={12}
              fill="none"
              stroke="var(--separator)"
              strokeWidth={2}
            />

            {shelves.map((sh, sIdx) => {
              const yTop = 22 + sIdx * (shelfH + shelfGap)
              const scale = innerW / Math.max(1, sh.usable_width_mm)
              const summary = validation?.shelf_summary?.find(
                (x) => x.level === sh.level,
              )
              const usedW =
                summary?.used_width_mm ??
                sh.slots.reduce((acc, sl) => {
                  const p = placementMap[sl.slot_key]
                  if (!p) return acc
                  const it = p.item || itemsMap[p.item_id]
                  const ow = orientedWidth(it, p.orientation)
                  return acc + p.facings * ow + Math.max(0, p.facings - 1) * (p.gap_mm || 0)
                }, 0)
              const isOverflow = usedW > sh.usable_width_mm

              return (
                <g key={sh.id}>
                  {/* Level label & capacity */}
                  <text
                    x={padX}
                    y={yTop - 5}
                    fontSize={11}
                    fontWeight={600}
                    fill={isOverflow ? 'var(--danger-text)' : 'var(--text-2)'}
                  >
                    {`L${sh.level} · ${usedW}/${sh.usable_width_mm}mm (H ${sh.clear_height_mm}mm)`}
                    {isOverflow ? ` · ${t('overflowWarning')}` : ''}
                  </text>

                  {/* Shelf background track */}
                  <rect
                    x={padX}
                    y={yTop}
                    width={innerW}
                    height={shelfH - 10}
                    rx={8}
                    fill="var(--block)"
                    stroke={isOverflow ? 'var(--danger)' : 'var(--separator)'}
                    strokeWidth={isOverflow ? 1.5 : 1}
                  />

                  {/* Shelf base bar */}
                  <rect
                    x={padX - 4}
                    y={yTop + shelfH - 10}
                    width={innerW + 8}
                    height={7}
                    rx={3.5}
                    fill="var(--text-4)"
                    opacity={0.55}
                  />

                  {/* Slots */}
                  {sh.slots.map((sl) => {
                    const p = placementMap[sl.slot_key]
                    const it = p ? p.item || itemsMap[p.item_id] : undefined
                    const sx = padX + sl.x_mm * scale
                    const sw = Math.max(28, sl.width_mm * scale)
                    const selected = selectedSlotKey === sl.slot_key
                    const ow = orientedWidth(it, p?.orientation || 'front')
                    const pUsed = p
                      ? p.facings * ow + Math.max(0, p.facings - 1) * (p.gap_mm || 0)
                      : 0
                    const slotOverflow = pUsed > sl.width_mm
                    const unverifiedSize =
                      p && (!it || it.dimension_status !== 'verified')

                    const check = checksBySlot?.[sl.slot_key]
                    let strokeColor = selected
                      ? 'var(--brand)'
                      : slotOverflow || unverifiedSize
                        ? 'var(--danger)'
                        : 'var(--separator)'
                    if (check && !selected) {
                      if (check.result === 'pass') strokeColor = 'var(--brand)'
                      else if (check.result === 'fail') strokeColor = 'var(--danger)'
                      else if (check.result === 'unverified') strokeColor = 'var(--warning)'
                    }

                    const fillAccent = it?.color || '#0F766E'
                    const facingsToDraw = p ? Math.min(p.facings, 16) : 0
                    const unitPx =
                      facingsToDraw > 0
                        ? Math.max(6, (sw - 12) / facingsToDraw - 2)
                        : 0

                    return (
                      <g
                        key={sl.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`${sl.slot_key} ${it?.name || ''}`}
                        onClick={() => onSelectSlot(sl.slot_key)}
                        style={{ cursor: 'pointer' }}
                      >
                        <rect
                          x={sx + 2}
                          y={yTop + 4}
                          width={sw - 4}
                          height={shelfH - 18}
                          rx={6}
                          fill={selected ? 'var(--primary-soft)' : 'var(--fill-subtle)'}
                          stroke={strokeColor}
                          strokeWidth={selected ? 2 : 1.2}
                        />

                        {/* Facing bottle silhouettes */}
                        {p && facingsToDraw > 0 ? (
                          <g opacity={unverifiedSize ? 0.45 : 0.88}>
                            {Array.from({ length: facingsToDraw }).map((_, fIdx) => (
                              <rect
                                key={fIdx}
                                x={sx + 6 + fIdx * (unitPx + 2)}
                                y={yTop + 26}
                                width={Math.max(4, unitPx)}
                                height={shelfH - 44}
                                rx={3}
                                fill={fillAccent}
                              />
                            ))}
                          </g>
                        ) : null}

                        {/* Slot key badge */}
                        <text
                          x={sx + 8}
                          y={yTop + 17}
                          fontSize={10.5}
                          fontWeight={700}
                          fill="var(--text)"
                        >
                          {sl.slot_key}
                          {p?.required ? ' *' : ''}
                        </text>

                        {/* Item name / facings caption */}
                        <text
                          x={sx + 8}
                          y={yTop + shelfH - 20}
                          fontSize={10}
                          fontWeight={600}
                          fill="var(--text)"
                        >
                          {it
                            ? `${it.name.slice(0, 12)} · ${p?.facings ?? 0}F`
                            : `${sl.width_mm}mm`}
                        </text>

                        {/* Check status dot if in visit mode */}
                        {check ? (
                          <circle
                            cx={sx + sw - 12}
                            cy={yTop + 14}
                            r={5}
                            fill={
                              check.result === 'pass'
                                ? 'var(--brand)'
                                : check.result === 'fail'
                                  ? 'var(--danger)'
                                  : check.result === 'unverified'
                                    ? 'var(--warning)'
                                    : 'var(--text-3)'
                            }
                          />
                        ) : null}
                      </g>
                    )
                  })}
                </g>
              )
            })}
          </svg>
        </div>
      ) : (
        <div className="min-w-0 overflow-x-auto rounded-xl bg-[var(--block-2)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--separator)] text-[var(--text-3)]">
                <th className="py-2.5 pl-3 pr-2 font-medium whitespace-nowrap">槽位</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">坐标/槽宽</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">商品</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">{t('facings')}</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">占宽</th>
                <th className="py-2.5 pl-2 pr-3 font-medium whitespace-nowrap">校验</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--separator)]">
              {orderedSlots.map((sl) => {
                const p = placementMap[sl.slotKey]
                const it = p ? p.item || itemsMap[p.item_id] : undefined
                const ow = orientedWidth(it, p?.orientation || 'front')
                const used = p
                  ? p.facings * ow + Math.max(0, p.facings - 1) * (p.gap_mm || 0)
                  : 0
                const overflow = used > sl.widthMM
                const unverified = p && (!it || it.dimension_status !== 'verified')
                const selected = selectedSlotKey === sl.slotKey
                return (
                  <tr
                    key={sl.slotKey}
                    onClick={() => onSelectSlot(sl.slotKey)}
                    className={`cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--primary-soft)]'
                        : 'pg-hover-block'
                    }`}
                  >
                    <td className="py-2.5 pl-3 pr-2 font-semibold whitespace-nowrap text-[var(--text)]">
                      {sl.slotKey}
                      {p?.required ? (
                        <span className="ml-1.5 rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[10px] text-[var(--warning-text)]">
                          {t('requiredSlot')}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                      x={sl.xMM} / {sl.widthMM}mm
                    </td>
                    <td className="px-2 py-2.5 text-[var(--text)]">
                      {it ? it.name : '—'}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums whitespace-nowrap text-[var(--text)]">
                      {p ? `${p.facings}` : '0'}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums whitespace-nowrap text-[var(--text-2)]">
                      {used}mm
                    </td>
                    <td className="py-2.5 pl-2 pr-3 whitespace-nowrap">
                      {overflow || unverified ? (
                        <span className="inline-flex items-center gap-1 text-[var(--danger-text)]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{unverified ? t('dimensionUnverified') : t('overflowWarning')}</span>
                        </span>
                      ) : p ? (
                        <span className="inline-flex items-center gap-1 text-[var(--primary-text)]">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          <span>OK</span>
                        </span>
                      ) : (
                        <span className="text-[var(--text-3)]">—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Validation issues summary if any */}
      {validation && validation.issues && validation.issues.length > 0 ? (
        <div className="space-y-1.5 rounded-xl bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {validation.blocking_count} 项阻断校验未通过
            </span>
          </div>
          <ul className="list-disc space-y-0.5 pl-5">
            {validation.issues.map((iss, i) => (
              <li key={i}>{iss.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
