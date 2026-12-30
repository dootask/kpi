import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpLeft,
  Camera,
  Clock,
  GitBranch,
  History,
  PackageCheck,
  RefreshCcw,
  Search,
} from 'lucide-react'
import { AppSelect } from '@/components/AppSelect'
import { DataQualityBadge, LotStatusBadge, LotTypeBadge } from '@/components/Badges'
import { api } from '@/lib/api'
import { showToast } from '@/lib/dootask'
import { useI18n } from '@/lib/i18n'
import type { TraceResult, TraceSnapshot } from '@/lib/types'

interface GenealogyTabProps {
  initialTarget: string
  initialDirection: 'downstream' | 'upstream'
  initialSnapshotId?: string | null
  onSelectLot: (id: string) => void
  onChanged: () => void
}

const DEMO_SHORTCUTS = [
  { label: 'LOT-AL-260401-08 (来料铝材)', value: 'LOT-AL-260401-08', dir: 'downstream' as const },
  { label: 'SN-DR-000101 (出货序列)', value: 'SN-DR-000101', dir: 'upstream' as const },
  { label: 'LOT-BRKT-260410-01 (苏州精铣)', value: 'LOT-BRKT-260410-01', dir: 'downstream' as const },
  { label: 'LOT-MOTOR-260408-05 (不完整预警)', value: 'LOT-MOTOR-260408-05', dir: 'downstream' as const },
]

export function GenealogyTab({
  initialTarget,
  initialDirection,
  initialSnapshotId,
  onSelectLot,
  onChanged,
}: GenealogyTabProps) {
  const { locale, t } = useI18n()
  const [target, setTarget] = useState(initialTarget || 'LOT-AL-260401-08')
  const [direction, setDirection] = useState<'downstream' | 'upstream'>(initialDirection)
  const [asOf, setAsOf] = useState('')
  const [maxDepth, setMaxDepth] = useState('10')
  const [loading, setLoading] = useState(false)
  const [freezing, setFreezing] = useState(false)
  const [result, setResult] = useState<TraceResult | null>(null)
  const [snapshots, setSnapshots] = useState<TraceSnapshot[]>([])
  const [viewingSnap, setViewingSnap] = useState<TraceSnapshot | null>(null)

  const runTrace = useCallback(
    async (lotOrSn: string, dir: 'downstream' | 'upstream', cutoff: string, depth: number) => {
      if (!lotOrSn.trim()) return
      setLoading(true)
      setViewingSnap(null)
      try {
        const res =
          dir === 'upstream'
            ? await api.traceUpstream(lotOrSn.trim(), cutoff || undefined, depth)
            : await api.traceDownstream(lotOrSn.trim(), cutoff || undefined, depth)
        setResult(res)
      } catch (err) {
        await showToast('error', (err as Error).message)
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  const loadSnapshots = useCallback(async () => {
    try {
      const res = await api.listSnapshots()
      setSnapshots(res.snapshots)
    } catch {
      // ignore
    }
  }, [])

  const handleOpenSnapshot = useCallback(async (id: string) => {
    try {
      const res = await api.getSnapshot(id)
      setViewingSnap(res.snapshot)
      if (res.snapshot.result) {
        setResult(res.snapshot.result)
      }
    } catch (err) {
      await showToast('error', (err as Error).message)
    }
  }, [])

  useEffect(() => {
    setTarget(initialTarget || 'LOT-AL-260401-08')
    setDirection(initialDirection)
    void loadSnapshots()
    if (initialSnapshotId) {
      void handleOpenSnapshot(initialSnapshotId)
    } else {
      void runTrace(initialTarget || 'LOT-AL-260401-08', initialDirection, '', 10)
    }
  }, [initialTarget, initialDirection, initialSnapshotId, runTrace, loadSnapshots, handleOpenSnapshot])

  const handleFreezeSnapshot = async () => {
    if (!target.trim()) return
    setFreezing(true)
    try {
      const res = await api.createSnapshot({
        root_lot_id: target.trim(),
        direction,
        as_of: asOf || undefined,
        max_depth: Number(maxDepth) || 10,
      })
      await showToast(
        'success',
        locale === 'zh'
          ? `已冻结可重现快照 ${res.snapshot.snapshot_no}`
          : `Frozen snapshot ${res.snapshot.snapshot_no}`,
      )
      await loadSnapshots()
      onChanged()
    } catch (err) {
      await showToast('error', (err as Error).message)
    } finally {
      setFreezing(false)
    }
  }

  // Group nodes by BFS depth
  const depthMap = new Map<number, TraceResult['nodes']>()
  if (result) {
    for (const n of result.nodes) {
      const arr = depthMap.get(n.depth) ?? []
      arr.push(n)
      depthMap.set(n.depth, arr)
    }
  }
  const depths = Array.from(depthMap.keys()).sort((a, b) => a - b)

  return (
    <div className="space-y-4">
      {/* Query Controls Card */}
      <div className="rounded-2xl bg-[var(--block)] p-4 space-y-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-3)]" />
            <input
              type="text"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  void runTrace(target, direction, asOf, Number(maxDepth) || 10)
                }
              }}
              placeholder={locale === 'zh' ? '输入批次号或序列号（如 LOT-AL-260401-08 / SN-DR-000101）' : 'Enter Lot No or Serial No'}
              className="trace-input pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Direction Segmented Control (concentric 12px/10px) */}
            <div className="inline-flex items-center rounded-[12px] bg-[var(--fill)] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setDirection('downstream')
                  void runTrace(target, 'downstream', asOf, Number(maxDepth) || 10)
                }}
                className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  direction === 'downstream'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={direction === 'downstream' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <ArrowDownRight className="h-3.5 w-3.5" />
                <span>{t.common.traceForward}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDirection('upstream')
                  void runTrace(target, 'upstream', asOf, Number(maxDepth) || 10)
                }}
                className={`inline-flex h-[28px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  direction === 'upstream'
                    ? 'bg-[var(--segment)] text-[var(--text)]'
                    : 'text-[var(--text-2)]'
                }`}
                style={direction === 'upstream' ? { boxShadow: 'var(--segment-shadow)' } : undefined}
              >
                <ArrowUpLeft className="h-3.5 w-3.5" />
                <span>{t.common.traceBackward}</span>
              </button>
            </div>

            <div className="w-48 min-w-0">
              <input
                type="text"
                value={asOf}
                onChange={(e) => setAsOf(e.target.value)}
                placeholder="as_of (UTC, e.g. 2026-04-23T00:00:00Z)"
                className="trace-input text-xs"
              />
            </div>

            <div className="w-24">
              <AppSelect
                value={maxDepth}
                onValueChange={setMaxDepth}
                options={[
                  { value: '5', label: `${locale === 'zh' ? '深度' : 'Depth'} 5` },
                  { value: '10', label: `${locale === 'zh' ? '深度' : 'Depth'} 10` },
                  { value: '20', label: `${locale === 'zh' ? '深度' : 'Depth'} 20` },
                ]}
              />
            </div>

            <button
              type="button"
              onClick={() => void runTrace(target, direction, asOf, Number(maxDepth) || 10)}
              disabled={loading}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white transition-colors hover:bg-[var(--brand-hover)] whitespace-nowrap disabled:opacity-60"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>{locale === 'zh' ? '执行追溯' : 'Trace'}</span>
            </button>

            <button
              type="button"
              onClick={handleFreezeSnapshot}
              disabled={freezing}
              className="inline-flex h-8 pointer-coarse:h-10 items-center gap-1.5 rounded-lg bg-[var(--fill-button)] px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--fill-button-hover)] whitespace-nowrap disabled:opacity-60"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{locale === 'zh' ? '冻结快照' : 'Freeze Snapshot'}</span>
            </button>
          </div>
        </div>

        {/* Demo Quick Shortcuts & Point-in-time preset */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
          <span className="text-[var(--text-3)]">{locale === 'zh' ? '快捷样本：' : 'Presets:'}</span>
          {DEMO_SHORTCUTS.map((sc) => (
            <button
              key={sc.value}
              type="button"
              onClick={() => {
                setTarget(sc.value)
                setDirection(sc.dir)
                setAsOf('')
                void runTrace(sc.value, sc.dir, '', Number(maxDepth) || 10)
              }}
              className="rounded-full bg-[var(--fill)] px-2.5 py-1 text-xs text-[var(--text-2)] transition-colors hover:bg-[var(--fill-hover)] hover:text-[var(--text)]"
            >
              {sc.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setTarget('LOT-AL-260401-08')
              setDirection('downstream')
              setAsOf('2026-04-23T00:00:00Z')
              void runTrace('LOT-AL-260401-08', 'downstream', '2026-04-23T00:00:00Z', 10)
            }}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--info-soft)] px-2.5 py-1 text-xs font-medium text-[var(--info-text)]"
          >
            <Clock className="h-3 w-3" />
            <span>{locale === 'zh' ? '截至 04-23（45台历史口径）' : 'As of Apr 23 (45 units)'}</span>
          </button>
        </div>
      </div>

      {/* Snapshot Banner when viewing a frozen snapshot */}
      {viewingSnap ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--info-soft)] px-4 py-3 text-xs text-[var(--info-text)]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold">
              {locale === 'zh' ? `当前正在查看冻结快照 ${viewingSnap.snapshot_no}` : `Viewing Frozen Snapshot ${viewingSnap.snapshot_no}`}
            </span>
            <span>as_of: {viewingSnap.as_of}</span>
            <span className="font-mono">SHA-256: {viewingSnap.sha256.slice(0, 16)}…</span>
          </div>
          <button
            type="button"
            onClick={() => void runTrace(target, direction, asOf, Number(maxDepth) || 10)}
            className="rounded-md bg-[var(--block)] px-2.5 py-1 font-medium text-[var(--text)]"
          >
            {locale === 'zh' ? '返回实时计算' : 'Back to Live'}
          </button>
        </div>
      ) : null}

      {/* Incomplete / Source Conflict Warnings Banner (Yellow alert per PRD) */}
      {result && result.incomplete_warnings.length > 0 ? (
        <div className="rounded-2xl bg-[var(--warning-soft)] p-3.5 text-xs text-[var(--warning-text)]">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {locale === 'zh'
                ? `数据完整性与冲突预警（${result.incomplete_warnings.length} 项）`
                : `Incomplete / Conflict Warnings (${result.incomplete_warnings.length})`}
            </span>
          </div>
          <ul className="mt-1.5 space-y-1 pl-5 list-disc">
            {result.incomplete_warnings.map((w, idx) => (
              <li key={idx}>
                {w.lot_no ? <span className="font-semibold mr-1">[{w.lot_no}]</span> : null}
                {w.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Trace Result Summary + Layered Graph */}
      {result ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            {/* Calculation Meta & KPIs */}
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--separator)] pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text)]">
                      {result.root_lot.lot_no}
                    </span>
                    {result.matched_serial ? (
                      <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-medium text-[var(--primary-text)]">
                        {locale === 'zh' ? '命中序列' : 'Serial'}: {result.matched_serial}
                      </span>
                    ) : null}
                    {result.rework_cycles_found > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-xs font-medium text-[var(--warning-text)]">
                        <RefreshCcw className="h-3 w-3" />
                        <span>
                          {locale === 'zh'
                            ? `检测到 ${result.rework_cycles_found} 处返工环（已安全终止）`
                            : `${result.rework_cycles_found} rework cycle(s) safely bounded`}
                        </span>
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-3)]">
                    <span>as_of: {result.as_of}</span>
                    <span>{locale === 'zh' ? '数据源' : 'Sources'}: {result.data_sources.join(', ') || '—'}</span>
                    <span>{locale === 'zh' ? '计算时间' : 'Computed'}: {result.computed_at.slice(0, 19).replace('T', ' ')} UTC</span>
                  </div>
                </div>
                <div className="flex items-center gap-4 text-right tabular-nums">
                  <div>
                    <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '涉及批次' : 'Lots'}</div>
                    <div className="text-base font-semibold text-[var(--text)]">{result.total_nodes}</div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '已出货' : 'Shipped'}</div>
                    <div className="text-base font-semibold text-[var(--primary-text)]">
                      {result.total_shipped_qty}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--text-3)]">{locale === 'zh' ? '客户数' : 'Customers'}</div>
                    <div className="text-base font-semibold text-[var(--text)]">{result.customers.length}</div>
                  </div>
                </div>
              </div>

              {/* Layered Genealogy Nodes */}
              <div className="mt-4 space-y-4">
                {depths.map((d) => {
                  const layerNodes = depthMap.get(d) ?? []
                  return (
                    <div key={d} className="space-y-2">
                      <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-3)]">
                        <span className="inline-flex h-5 items-center rounded-md bg-[var(--fill)] px-2 text-[11px] font-semibold text-[var(--text-2)]">
                          L{d}
                        </span>
                        <span>
                          {d === 0
                            ? locale === 'zh'
                              ? '起点批次'
                              : 'Root Lot'
                            : direction === 'downstream'
                              ? locale === 'zh'
                                ? `下游第 ${d} 层`
                                : `Downstream Level ${d}`
                              : locale === 'zh'
                                ? `上游第 ${d} 层`
                                : `Upstream Level ${d}`}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {layerNodes.map((n) => (
                          <button
                            key={n.lot_id}
                            type="button"
                            onClick={() => onSelectLot(n.lot_id)}
                            className={`trace-card-hover rounded-xl p-3 text-left transition-colors ${
                              n.data_quality !== 'complete'
                                ? 'bg-[var(--warning-soft)]/50'
                                : 'bg-[var(--block-2)]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="truncate text-sm font-semibold tabular-nums text-[var(--text)]">
                                  {n.lot_no}
                                </div>
                                <div className="truncate text-xs text-[var(--text-2)]">
                                  {n.item_name} ({n.item_code})
                                </div>
                              </div>
                              <LotStatusBadge status={n.status} />
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                              <LotTypeBadge lotType={n.lot_type} />
                              <DataQualityBadge quality={n.data_quality} />
                              <span className="tabular-nums text-[var(--text-2)]">
                                {locale === 'zh' ? '结存' : 'Bal'} {n.closing_qty} {n.uom}
                              </span>
                              {n.shipped_qty > 0 ? (
                                <span className="tabular-nums font-medium text-[var(--primary-text)]">
                                  {locale === 'zh' ? '出货' : 'Ship'} {n.shipped_qty} {n.uom}
                                </span>
                              ) : null}
                            </div>
                            {n.supplier_name ? (
                              <div className="mt-1.5 truncate text-[11px] text-[var(--text-3)]">
                                {n.supplier_name} · {n.factory_name}
                              </div>
                            ) : null}
                          </button>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Directed Lineage Edges */}
              {result.edges.length > 0 ? (
                <div className="mt-5 border-t border-[var(--separator)] pt-4">
                  <div className="mb-2 text-xs font-semibold text-[var(--text-2)]">
                    {locale === 'zh' ? `谱系流转边（${result.edges.length} 条）` : `Lineage Edges (${result.edges.length})`}
                  </div>
                  <div className="space-y-1.5">
                    {result.edges.map((e) => (
                      <div
                        key={e.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--block-2)] px-3 py-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold tabular-nums text-[var(--text)]">{e.input_lot_no}</span>
                          <span className="text-[var(--text-3)]">→</span>
                          <span className="font-semibold tabular-nums text-[var(--text)]">{e.output_lot_no}</span>
                          <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                            {e.edge_type}
                          </span>
                          {e.is_rework ? (
                            <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--warning-text)]">
                              {e.cycle_detected
                                ? locale === 'zh'
                                  ? '返工环（已截断）'
                                  : 'Rework Cycle (Bounded)'
                                : locale === 'zh'
                                  ? '返工'
                                  : 'Rework'}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 tabular-nums text-[var(--text-2)]">
                          <span className="font-medium text-[var(--text)]">
                            {e.qty} {e.uom}
                          </span>
                          <span className="text-[var(--text-3)]">{e.occurred_at.slice(0, 10)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Affected Customer Shipments */}
            <div className="rounded-2xl bg-[var(--block)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                  <PackageCheck className="h-4 w-4 text-[var(--primary-text)]" />
                  <span>
                    {locale === 'zh'
                      ? `关联客户出货单（共 ${result.total_shipped_qty} 台 / ${result.shipments.length} 笔订单）`
                      : `Impacted Shipments (${result.total_shipped_qty} units / ${result.shipments.length} orders)`}
                  </span>
                </div>
              </div>
              {result.shipments.length === 0 ? (
                <div className="py-6 text-center text-xs text-[var(--text-3)]">
                  {locale === 'zh' ? '该截止时刻及谱系范围内暂无客户出货记录' : 'No customer shipments within this cutoff'}
                </div>
              ) : (
                <div className="space-y-2">
                  {result.shipments.map((sh) => (
                    <div
                      key={sh.id}
                      className="flex flex-col gap-1.5 rounded-xl bg-[var(--block-2)] p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--text)]">{sh.customer_name}</span>
                          <span className="text-xs text-[var(--text-2)] tabular-nums">{sh.sales_order_no}</span>
                          <span className="text-xs text-[var(--text-3)] tabular-nums">{sh.shipment_no}</span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-3)]">
                          <span>{locale === 'zh' ? '批次' : 'Lot'}: {sh.lot_no}</span>
                          {sh.serial_sample && sh.serial_sample.length > 0 ? (
                            <span className="font-mono text-[var(--text-2)]">
                              {sh.serial_sample.length === 2
                                ? `${sh.serial_sample[0]} ~ ${sh.serial_sample[1]}`
                                : sh.serial_sample[0]}
                            </span>
                          ) : null}
                          <span>{sh.shipped_at.slice(0, 10)}</span>
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <span className="text-base font-semibold text-[var(--primary-text)]">{sh.qty}</span>{' '}
                        <span className="text-xs text-[var(--text-3)]">{sh.uom}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Rail: Point-in-Time Reproducible Snapshots */}
          <div className="rounded-2xl bg-[var(--block)] p-4">
            <div className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
              <History className="h-4 w-4 text-[var(--info-text)]" />
              <span>{locale === 'zh' ? '截至时刻可重现快照' : 'Frozen Snapshots'}</span>
            </div>
            {snapshots.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-3)]">
                {t.common.empty}
              </div>
            ) : (
              <div className="space-y-2">
                {snapshots.map((sn) => {
                  const active = viewingSnap?.id === sn.id
                  return (
                    <button
                      key={sn.id}
                      type="button"
                      onClick={() => void handleOpenSnapshot(sn.id)}
                      className={`w-full rounded-xl p-3 text-left transition-colors ${
                        active
                          ? 'bg-[var(--primary-soft)]'
                          : 'bg-[var(--block-2)] hover:bg-[var(--block-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold tabular-nums text-[var(--text)]">
                          {sn.snapshot_no}
                        </span>
                        <span className="rounded bg-[var(--fill)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)]">
                          {sn.direction === 'upstream' ? t.common.traceBackward : t.common.traceForward}
                        </span>
                      </div>
                      <div className="mt-1 text-xs font-medium text-[var(--text)]">{sn.root_lot_no}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)] tabular-nums">
                        <span>as_of: {sn.as_of.slice(0, 10)}</span>
                        <span>{locale === 'zh' ? `出货 ${sn.shipped_units}` : `Shipped ${sn.shipped_units}`}</span>
                        <span>{locale === 'zh' ? `节点 ${sn.node_count}` : `${sn.node_count} nodes`}</span>
                      </div>
                      <div className="mt-1 truncate font-mono text-[10px] text-[var(--text-3)]">
                        sha256: {sn.sha256.slice(0, 20)}…
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
