import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

export type AppLocale = 'zh' | 'en'

const MESSAGES: Record<AppLocale, Record<string, string>> = {
  zh: {
    appTitle: '车队管理',
    tabSchedule: '调度看板',
    tabVehicles: '车辆档案',
    tabCosts: '油电维保',
    tabSettings: '预警设置',
    newTrip: '申请用车',
    newTripShort: '用车',
    exportXlsx: '导出台账',
    exporting: '导出中...',
    exportSuccess: '已导出双工作表车队台账 (.xlsx)',

    // KPI
    kpiPending: '待审批派车',
    kpiPendingSub: '{n} 辆今日已排班',
    kpiInUse: '当前出车中',
    kpiInUseSub: '可用 {a} / 共 {t} 辆',
    kpiAlerts: '证照与保养预警',
    kpiAlertsSub: '{n} 项 30 天/里程预警',
    kpiMonthCost: '本月运营成本',
    kpiMonthCostSub: '本月行驶 {km} km',

    // Timeline
    timelineTitle: '车队调度时间轴',
    timelineHint: '点击空闲时段发起用车申请，点击色块查看派车详情',
    dayView: '日视图',
    weekView: '周视图',
    today: '今天',
    maintenanceLocked: '维修停运中 · 禁止预约',
    retiredLocked: '已停用 · 禁止预约',
    clickToBook: '点击预约',

    // Filters
    scopeAll: '全部派车',
    scopeMine: '我的申请',
    scopeToApprove: '待我审批',
    statusAll: '全部状态',
    vehicleAll: '全部车辆',
    searchPlaceholder: '搜索单号 / 车牌 / 用车人 / 目的地...',
    resetFilters: '重置',

    // Status labels
    trip_pending: '待审批',
    trip_approved: '已派车',
    trip_in_use: '出车中',
    trip_returned: '已还车',
    trip_rejected: '已驳回',
    trip_cancelled: '已取消',

    veh_available: '可用',
    veh_in_use: '出车中',
    veh_maintenance: '维修中',
    veh_retired: '已停用',

    vtype_mpv: '商务 MPV',
    vtype_sedan: '轿车',
    vtype_suv: 'SUV',
    vtype_van: '物流面包车',
    vtype_other: '其他',

    fuel_petrol: '燃油',
    fuel_ev: '纯电',
    fuel_hybrid: '混动/增程',
    fuel_diesel: '柴油',

    cond_normal: '车况良好',
    cond_minor_issue: '轻微异常',
    cond_damaged: '受损需维修',

    cost_fuel: '加油',
    cost_charge: '充电',
    cost_maintenance: '保养维修',
    cost_violation: '违章罚款',
    cost_insurance: '保险年检',
    cost_other: '其他费用',

    alert_inspection: '年检',
    alert_compulsory_insurance: '交强险',
    alert_commercial_insurance: '商业险',
    alert_maintenance_date: '定期保养',
    alert_maintenance_km: '里程保养',

    // Actions
    approveDispatch: '审批派车',
    rejectTrip: '驳回',
    cancelTrip: '取消申请',
    checkoutKey: '出车领钥匙',
    returnVehicle: '归还登记',
    addVehicle: '新增车辆',
    editVehicle: '编辑车辆',
    deleteVehicle: '删除',
    addCost: '记一笔',
    editCost: '编辑',
    createTask: '建年检/保养任务',
    pushAlertsNow: '推送预警到群',
    pickGroup: '选择群聊',
    pickUser: '选人',
    saveSettings: '保存设置',
    save: '保存',
    submit: '提交',
    cancel: '取消',
    close: '关闭',
    uploadPhoto: '上传车况照片',
    previewPhoto: '查看原图',
    noTrips: '暂无符合条件的派车单',
    noVehicles: '暂无车辆档案',
    noCosts: '本月暂无油电、维保或违章记录',
    noAlerts: '当前车队证照与保养均处于健康状态，无到期预警',
    seatsUnit: '座',
    needDriverBadge: '需专职司机',
    selfDriveBadge: '自驾',
    distanceUnit: '公里',
    per100Km: '元/百公里',
  },
  en: {
    appTitle: 'Fleet',
    tabSchedule: 'Schedule',
    tabVehicles: 'Vehicles',
    tabCosts: 'Fuel & Maint.',
    tabSettings: 'Alerts & Config',
    newTrip: 'Book Vehicle',
    newTripShort: 'Book',
    exportXlsx: 'Export XLSX',
    exporting: 'Exporting...',
    exportSuccess: 'Exported dual-sheet fleet workbook (.xlsx)',

    kpiPending: 'Pending Approval',
    kpiPendingSub: '{n} scheduled today',
    kpiInUse: 'Active On Road',
    kpiInUseSub: '{a} available / {t} total',
    kpiAlerts: 'Compliance Alerts',
    kpiAlertsSub: '{n} expiring / mileage alerts',
    kpiMonthCost: 'Monthly Cost',
    kpiMonthCostSub: '{km} km driven this month',

    timelineTitle: 'Fleet Dispatch Timeline',
    timelineHint: 'Click an open slot to request a vehicle, or click a block for details',
    dayView: 'Day',
    weekView: 'Week',
    today: 'Today',
    maintenanceLocked: 'In Maintenance · Booking Disabled',
    retiredLocked: 'Retired · Booking Disabled',
    clickToBook: 'Book slot',

    scopeAll: 'All Trips',
    scopeMine: 'My Requests',
    scopeToApprove: 'To Approve',
    statusAll: 'All Statuses',
    vehicleAll: 'All Vehicles',
    searchPlaceholder: 'Search no. / plate / requester / destination...',
    resetFilters: 'Reset',

    trip_pending: 'Pending',
    trip_approved: 'Dispatched',
    trip_in_use: 'In Use',
    trip_returned: 'Returned',
    trip_rejected: 'Rejected',
    trip_cancelled: 'Cancelled',

    veh_available: 'Available',
    veh_in_use: 'In Use',
    veh_maintenance: 'Maintenance',
    veh_retired: 'Retired',

    vtype_mpv: 'Business MPV',
    vtype_sedan: 'Sedan',
    vtype_suv: 'SUV',
    vtype_van: 'Cargo Van',
    vtype_other: 'Other',

    fuel_petrol: 'Petrol',
    fuel_ev: 'EV',
    fuel_hybrid: 'Hybrid',
    fuel_diesel: 'Diesel',

    cond_normal: 'Normal',
    cond_minor_issue: 'Minor Issue',
    cond_damaged: 'Damaged',

    cost_fuel: 'Fuel',
    cost_charge: 'EV Charge',
    cost_maintenance: 'Maintenance',
    cost_violation: 'Violation',
    cost_insurance: 'Insurance',
    cost_other: 'Other',

    alert_inspection: 'Inspection',
    alert_compulsory_insurance: 'Compulsory Ins.',
    alert_commercial_insurance: 'Commercial Ins.',
    alert_maintenance_date: 'Scheduled Maint.',
    alert_maintenance_km: 'Mileage Maint.',

    approveDispatch: 'Approve & Dispatch',
    rejectTrip: 'Reject',
    cancelTrip: 'Cancel',
    checkoutKey: 'Checkout & Keys',
    returnVehicle: 'Return Vehicle',
    addVehicle: 'Add Vehicle',
    editVehicle: 'Edit Vehicle',
    deleteVehicle: 'Delete',
    addCost: 'Add Record',
    editCost: 'Edit',
    createTask: 'Create Task',
    pushAlertsNow: 'Push Alerts to Group',
    pickGroup: 'Pick Group Chat',
    pickUser: 'Pick User',
    saveSettings: 'Save Settings',
    save: 'Save',
    submit: 'Submit',
    cancel: 'Cancel',
    close: 'Close',
    uploadPhoto: 'Upload Photo',
    previewPhoto: 'Preview',
    noTrips: 'No trip requests match your filters',
    noVehicles: 'No vehicles registered yet',
    noCosts: 'No fuel, maintenance, or violation records for this month',
    noAlerts: 'All vehicles are compliant with no upcoming expiry or mileage alerts',
    seatsUnit: 'seats',
    needDriverBadge: 'Driver Requested',
    selfDriveBadge: 'Self-drive',
    distanceUnit: 'km',
    per100Km: '/100km',
  },
}

export function normalizeLocale(raw?: string | null): AppLocale {
  if (!raw) return 'zh'
  const lower = raw.trim().toLowerCase()
  return lower.startsWith('zh') ? 'zh' : 'en'
}

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let currentLocale: AppLocale = readInitialLocale()
const listeners = new Set<() => void>()

export function setAppLocale(next: AppLocale): void {
  if (next === currentLocale) return
  currentLocale = next
  for (const fn of listeners) fn()
}

interface LocaleContextValue {
  locale: AppLocale
  setLocale: (l: AppLocale) => void
  t: (key: string, params?: Record<string, string | number>) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  setLocale: () => {},
  t: (k) => k,
})

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AppLocale>(() => currentLocale)

  useEffect(() => {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'
  }, [locale])

  useEffect(() => {
    const sync = () => setLocaleState(currentLocale)
    listeners.add(sync)
    return () => {
      listeners.delete(sync)
    }
  }, [])

  const t = (key: string, params?: Record<string, string | number>) => {
    let text = MESSAGES[locale]?.[key] ?? MESSAGES.zh[key] ?? key
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replaceAll(`{${k}}`, String(v))
      }
    }
    return text
  }

  return (
    <LocaleContext.Provider
      value={{
        locale,
        setLocale: (next) => setAppLocale(next),
        t,
      }}
    >
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
