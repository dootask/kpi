import { formatDateTimeFull } from '@/lib/domain'
import type {
  CostRecord,
  CostRecordType,
  TripRequest,
  TripStatus,
  VehicleCondition,
  VehicleMonthlyCost,
} from '@/lib/types'

function displayWidth(value: unknown): number {
  const str = value == null ? '' : String(value)
  let w = 0
  for (const ch of str) {
    w += ch.charCodeAt(0) > 255 ? 2 : 1
  }
  return w
}

function autoCols(aoa: Array<Array<unknown>>): Array<{ wch: number }> {
  const colCount = aoa[0]?.length ?? 0
  return Array.from({ length: colCount }, (_, colIdx) => {
    let maxW = 0
    for (const row of aoa) {
      const w = displayWidth(row[colIdx])
      if (w > maxW) maxW = w
    }
    return { wch: Math.min(44, Math.max(10, maxW + 3)) }
  })
}

const TRIP_STATUS_ZH: Record<TripStatus, string> = {
  pending: '待审批',
  approved: '已派车',
  in_use: '出车中',
  returned: '已还车',
  rejected: '已驳回',
  cancelled: '已取消',
}

const COND_ZH: Record<VehicleCondition, string> = {
  normal: '车况良好',
  minor_issue: '轻微异常',
  damaged: '受损需维修',
}

const COST_TYPE_ZH: Record<CostRecordType, string> = {
  fuel: '加油',
  charge: '充电',
  maintenance: '保养维修',
  violation: '违章罚款',
  insurance: '保险年检',
  other: '其他费用',
}

/**
 * 动态按需加载 SheetJS（xlsx），构造双工作表真 Excel (.xlsx)：
 * - 工作表 1：「用车派车与里程明细」
 * - 工作表 2：「车辆运营成本与维保油电汇总」
 */
export async function buildFleetXlsxBase64(params: {
  trips: Array<TripRequest>
  summary: Array<VehicleMonthlyCost>
  costRecords: Array<CostRecord>
}): Promise<string> {
  const XLSX = await import('xlsx')

  // Sheet 1: 用车派车与里程明细
  const tripAoa: Array<Array<string | number>> = [
    [
      '派车单号',
      '状态',
      '车牌号',
      '品牌车型',
      '申请人',
      '部门',
      '驾驶人',
      '需专职司机',
      '开始时间',
      '结束时间',
      '出发地',
      '目的地',
      '用车事由',
      '随行人数',
      '关联项目',
      '起始里程(km)',
      '结束里程(km)',
      '本次里程(km)',
      '停车费(元)',
      '过路费(元)',
      '途中油电费(元)',
      '还车车况',
      '还车备注',
    ],
  ]

  for (const t of params.trips) {
    tripAoa.push([
      t.requestNo,
      TRIP_STATUS_ZH[t.status] ?? t.status,
      t.plateNo,
      `${t.vehicleBrand} ${t.vehicleModel}`.trim(),
      t.applicantName,
      t.department,
      t.driverName,
      t.needDriver ? '是' : '否',
      formatDateTimeFull(t.startAt),
      formatDateTimeFull(t.endAt),
      t.origin,
      t.destination,
      t.purpose,
      t.passengers,
      t.projectName,
      t.startOdometer,
      t.endOdometer,
      t.tripDistanceKm,
      t.parkingFee,
      t.tollFee,
      t.fuelFee,
      t.status === 'returned' ? (COND_ZH[t.vehicleCondition] ?? t.vehicleCondition) : '',
      t.returnNote,
    ])
  }

  // Sheet 2: 车辆运营成本与维保油电汇总（上半段按车汇总，下半段维保/油电/违章台账明细）
  const costAoa: Array<Array<string | number>> = [
    [
      '统计月份',
      '车牌号',
      '车型',
      '当前总里程(km)',
      '已还车次数',
      '统计行驶里程(km)',
      '油电费用(元)',
      '保养维修费(元)',
      '违章罚款(元)',
      '违章扣分',
      '保险及其他(元)',
      '派车停车过路费(元)',
      '运营总成本(元)',
      '百公里成本(元/100km)',
    ],
  ]

  for (const s of params.summary) {
    costAoa.push([
      s.month,
      s.plateNo,
      s.vehicleLabel,
      s.currentOdometer,
      s.tripCount,
      s.totalDistanceKm,
      s.fuelCost,
      s.maintenanceCost,
      s.violationCost,
      s.violationPoints,
      s.otherCost,
      s.tripFeesCost,
      s.totalCost,
      s.costPer100Km,
    ])
  }

  costAoa.push([])
  costAoa.push([
    '台账明细日期',
    '车牌号',
    '费用类型',
    '金额(元)',
    '里程读数(km)',
    '油量(L)/电量(kWh)',
    '服务商/油站',
    '责任驾驶人',
    '违章扣分',
    '备注说明',
  ])

  for (const r of params.costRecords) {
    costAoa.push([
      r.recordDate,
      r.plateNo,
      COST_TYPE_ZH[r.recordType] ?? r.recordType,
      r.amount,
      r.odometer,
      r.energyQty,
      r.vendor,
      r.driverName,
      r.violationPoints,
      r.notes,
    ])
  }

  const wb = XLSX.utils.book_new()

  const wsTrips = XLSX.utils.aoa_to_sheet(tripAoa)
  wsTrips['!cols'] = autoCols(tripAoa)
  XLSX.utils.book_append_sheet(wb, wsTrips, '用车派车与里程明细')

  const wsCosts = XLSX.utils.aoa_to_sheet(costAoa)
  wsCosts['!cols'] = autoCols(costAoa)
  XLSX.utils.book_append_sheet(wb, wsCosts, '车辆运营成本与维保油电汇总')

  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string
}
