// 工资条统计聚合（纯函数，无 DB / 无 window）：在客户端从管理员已取回的全量 rows 直接计算，
// 故无需新增统计端点。金额一律「分」整数参与计算，展示层再 ÷100。
import type { Payslip } from '#/lib/types'

// 仅「已发放」(issued) 计入发放统计。
export function issuedOnly(rows: Array<Payslip>): Array<Payslip> {
  return rows.filter((p) => p.status === 'issued')
}

export interface ItemStat {
  key: string // label + type，作分布项唯一键
  label: string
  type: 'earning' | 'deduction'
  total: number // 分（该明细项当期合计金额，绝对值）
  count: number // 出现次数
}

export interface PeriodStats {
  period: string // YYYY-MM
  count: number // 当期工资条条数
  headcount: number // 去重人数
  grossTotal: number // 应发合计 分
  deductionTotal: number // 扣除合计 分
  netTotal: number // 实发合计 分
  items: Array<ItemStat> // 明细项分布（按 total 降序）
}

// 按月份聚合（issued），period 降序（最近在前）。
export function summarizeByPeriod(rows: Array<Payslip>): Array<PeriodStats> {
  const issued = issuedOnly(rows)
  const byPeriod = new Map<string, Array<Payslip>>()
  for (const p of issued) {
    const arr = byPeriod.get(p.period) ?? []
    arr.push(p)
    byPeriod.set(p.period, arr)
  }
  const out: Array<PeriodStats> = []
  for (const [period, list] of byPeriod) {
    const users = new Set<number>()
    let grossTotal = 0
    let deductionTotal = 0
    let netTotal = 0
    const itemMap = new Map<string, ItemStat>()
    for (const p of list) {
      users.add(p.userId)
      grossTotal += p.gross
      deductionTotal += p.deduction
      netTotal += p.net
      for (const it of p.items) {
        const key = `${it.type}:${it.label}`
        const cur = itemMap.get(key) ?? {
          key,
          label: it.label,
          type: it.type,
          total: 0,
          count: 0,
        }
        cur.total += Math.abs(it.amount)
        cur.count += 1
        itemMap.set(key, cur)
      }
    }
    out.push({
      period,
      count: list.length,
      headcount: users.size,
      grossTotal,
      deductionTotal,
      netTotal,
      items: [...itemMap.values()].sort((a, b) => b.total - a.total),
    })
  }
  return out.sort((a, b) => (a.period < b.period ? 1 : -1))
}

export interface PeriodDelta {
  grossPct: number | null // 环比百分比；上月为 0 或无上月 → null
  deductionPct: number | null
  netPct: number | null
  headcountDelta: number | null // 人数环比（绝对差）
  prevPeriod: string | null
}

function pct(curr: number, prev: number): number | null {
  if (!prev) return null
  return ((curr - prev) / prev) * 100
}

// 当期相对「上一存在的月份」的环比。
export function deltaForPeriod(
  all: Array<PeriodStats>,
  period: string,
): PeriodDelta {
  const idx = all.findIndex((s) => s.period === period)
  const curr = idx >= 0 ? all[idx] : null
  const prev = idx >= 0 && idx + 1 < all.length ? all[idx + 1] : null // 降序，下一个=更早
  if (!curr || !prev) {
    return {
      grossPct: null,
      deductionPct: null,
      netPct: null,
      headcountDelta: null,
      prevPeriod: prev?.period ?? null,
    }
  }
  return {
    grossPct: pct(curr.grossTotal, prev.grossTotal),
    deductionPct: pct(curr.deductionTotal, prev.deductionTotal),
    netPct: pct(curr.netTotal, prev.netTotal),
    headcountDelta: curr.headcount - prev.headcount,
    prevPeriod: prev.period,
  }
}

// ---- 人力成本预警 ----

export interface CostThresholds {
  // 月总成本（应发合计）上限；null=未启用。人力成本以「应发合计」为口径（见 NOTES 阶段6）。
  monthlyTotalCents: number | null
  // 单人当月实发合计上限；null=未启用。
  perPersonNetCents: number | null
}

export const EMPTY_THRESHOLDS: CostThresholds = {
  monthlyTotalCents: null,
  perPersonNetCents: null,
}

export interface CostBreach {
  period: string
  totalBreach: boolean
  totalCents: number // 当期应发合计
  limitTotalCents: number | null
  perPerson: Array<{ userId: number; name: string; netCents: number }> // 超单人上限者
}

// 评估单个 period 是否超阈值；未超返回 null。
export function evaluateBreach(
  rows: Array<Payslip>,
  period: string,
  th: CostThresholds,
): CostBreach | null {
  const list = issuedOnly(rows).filter((p) => p.period === period)
  if (list.length === 0) return null
  let totalGross = 0
  const netByUser = new Map<number, { net: number; name: string }>()
  for (const p of list) {
    totalGross += p.gross
    const cur = netByUser.get(p.userId) ?? {
      net: 0,
      name: p.employeeName || `用户#${p.userId}`,
    }
    cur.net += p.net
    netByUser.set(p.userId, cur)
  }
  const totalBreach =
    th.monthlyTotalCents != null && totalGross > th.monthlyTotalCents
  const perPerson: CostBreach['perPerson'] = []
  if (th.perPersonNetCents != null) {
    for (const [userId, v] of netByUser) {
      if (v.net > th.perPersonNetCents)
        perPerson.push({ userId, name: v.name, netCents: v.net })
    }
  }
  perPerson.sort((a, b) => b.netCents - a.netCents)
  if (!totalBreach && perPerson.length === 0) return null
  return {
    period,
    totalBreach,
    totalCents: totalGross,
    limitTotalCents: th.monthlyTotalCents,
    perPerson,
  }
}

// 评估所有 period 的超阈值情况（用于全局红色横幅/发放后提示）。
export function evaluateAllBreaches(
  rows: Array<Payslip>,
  th: CostThresholds,
): Array<CostBreach> {
  if (th.monthlyTotalCents == null && th.perPersonNetCents == null) return []
  const periods = [...new Set(issuedOnly(rows).map((p) => p.period))]
  const out: Array<CostBreach> = []
  for (const period of periods) {
    const b = evaluateBreach(rows, period, th)
    if (b) out.push(b)
  }
  return out.sort((a, b) => (a.period < b.period ? 1 : -1))
}
