import React, { createContext, useContext, useMemo } from 'react'

export type Lang = 'zh' | 'en'

const dict = {
  zh: {
    appName: '物品借还',
    tabAvailability: '可借档期',
    tabMyRentals: '我的借还',
    tabHandoff: '交接台',
    tabPools: '资源池',
    tabDeposits: '押金结算',
    newBooking: '新建预约',
    guestPortal: '外客分享',
    searchPlaceholder: '搜索单号、器材、借用人…（按 / 聚焦）',
    allDepots: '全部库点',
    allCategories: '全部分类',
    allStatus: '全部状态',
    reset: '重置',
    refresh: '刷新',
    cancel: '取消',
    confirm: '确认',
    save: '保存',
    close: '关闭',
    printSlip: '打印交接单',
    exportCsv: '导出 CSV',
    importCsv: 'CSV 导入',
    internalFree: '内部免费',
    externalPaid: '外租计价',
    available: '可借',
    unavailable: '时段冲突',
    bufferHint: '含取还缓冲',
    bookNow: '立即预约',
    joinWaitlist: '加入候补',
    overdueAlert: '超期未还预警',
    impactedAlert: '下一单受影响（不自动顶掉）',
    swapUnit: '改配替换机',
    extendBooking: '续租/改期',
    checkout: '出借交接',
    returnItem: '归还验收',
    inspectRelease: '复检放行',
    quarantineMaint: '隔离维修',
    reportDamage: '登记缺损',
    createTask: '转跟进任务',
    depositCollect: '收押金',
    depositRefund: '退押金',
    depositDeduction: '申请抵扣',
    extraReceivable: '额外应收',
    approveDeduction: '复核通过',
    rejectDeduction: '驳回',
    depositNote: '默认内借免费、外租记账不代收；押金余额严禁为负且不计入租金收入。',
    assetHubNote: '资产权属/折旧归属资产中心，纳入本池实物执行唯一借还入口锁定。',
    emptyList: '暂无符合条件的记录',
    loading: '加载中…',
    status_hold: '临时占位',
    status_pending_approval: '待审批',
    status_reserved: '已预订',
    status_staging: '备货中',
    status_partially_out: '部分出借',
    status_checked_out: '已出借',
    status_partially_returned: '部分归还',
    status_returned: '已归还',
    status_pending_inspect: '待复检',
    status_pending_settlement: '待结算',
    status_closed: '已关闭',
    status_cancelled: '已取消',
    status_no_show: '已失约',
    unit_available: '可用',
    unit_out: '在外',
    unit_pending_inspect: '待检',
    unit_maintenance: '维修封锁',
    unit_in_transit: '异地转运',
    unit_lost: '已遗失',
    type_serialized: '序列号单件',
    type_quantity: '数量池',
    type_bundle: '组合套装',
    dep_collect: '实收押金',
    dep_refund: '退还押金',
    dep_deduction: '押金抵扣',
    dep_extra_receivable: '额外应收',
    dep_pending_approval: '待复核',
    dep_posted: '已入账',
    dep_rejected: '已驳回',
  },
  en: {
    appName: 'Item Rental',
    tabAvailability: 'Availability',
    tabMyRentals: 'My Rentals',
    tabHandoff: 'Handoff Desk',
    tabPools: 'Pools',
    tabDeposits: 'Deposits',
    newBooking: 'New Booking',
    guestPortal: 'Guest Share',
    searchPlaceholder: 'Search booking, item, borrower… (press /)',
    allDepots: 'All Depots',
    allCategories: 'All Categories',
    allStatus: 'All Statuses',
    reset: 'Reset',
    refresh: 'Refresh',
    cancel: 'Cancel',
    confirm: 'Confirm',
    save: 'Save',
    close: 'Close',
    printSlip: 'Print Slip',
    exportCsv: 'Export CSV',
    importCsv: 'Import CSV',
    internalFree: 'Internal Free',
    externalPaid: 'External Paid',
    available: 'Available',
    unavailable: 'Conflict',
    bufferHint: 'Buffer incl.',
    bookNow: 'Book Now',
    joinWaitlist: 'Waitlist',
    overdueAlert: 'Overdue Alert',
    impactedAlert: 'Next Booking Impacted (No Auto-Bump)',
    swapUnit: 'Swap Replacement',
    extendBooking: 'Extend / Reschedule',
    checkout: 'Check Out',
    returnItem: 'Check In',
    inspectRelease: 'Pass Inspection',
    quarantineMaint: 'Quarantine',
    reportDamage: 'Report Damage',
    createTask: 'Create Task',
    depositCollect: 'Collect Deposit',
    depositRefund: 'Refund Deposit',
    depositDeduction: 'Request Deduction',
    extraReceivable: 'Extra Receivable',
    approveDeduction: 'Approve',
    rejectDeduction: 'Reject',
    depositNote:
      'Internal loans default to free; external rentals are recordkeeping only. Deposit balance is never negative and never counted as rental revenue.',
    assetHubNote:
      'Asset ownership stays in the asset hub; pooled physical units enforce a single exclusive rental entry lock.',
    emptyList: 'No matching records found',
    loading: 'Loading…',
    status_hold: 'Hold',
    status_pending_approval: 'Pending Approval',
    status_reserved: 'Reserved',
    status_staging: 'Staging',
    status_partially_out: 'Partially Out',
    status_checked_out: 'Checked Out',
    status_partially_returned: 'Partially Returned',
    status_returned: 'Returned',
    status_pending_inspect: 'Pending Inspect',
    status_pending_settlement: 'Pending Settlement',
    status_closed: 'Closed',
    status_cancelled: 'Cancelled',
    status_no_show: 'No-Show',
    unit_available: 'Available',
    unit_out: 'Checked Out',
    unit_pending_inspect: 'Pending Inspect',
    unit_maintenance: 'Maintenance',
    unit_in_transit: 'In Transit',
    unit_lost: 'Lost',
    type_serialized: 'Serialized',
    type_quantity: 'Quantity Pool',
    type_bundle: 'Bundle Kit',
    dep_collect: 'Collected',
    dep_refund: 'Refunded',
    dep_deduction: 'Deduction',
    dep_extra_receivable: 'Extra Receivable',
    dep_pending_approval: 'Pending Review',
    dep_posted: 'Posted',
    dep_rejected: 'Rejected',
  },
} as const

export type DictKey = keyof typeof dict.zh

interface I18nCtx {
  lang: Lang
  t: (key: DictKey) => string
}

const Ctx = createContext<I18nCtx>({
  lang: 'zh',
  t: (k) => dict.zh[k],
})

export function I18nProvider({
  lang,
  children,
}: {
  lang: Lang
  children: React.ReactNode
}) {
  const val = useMemo<I18nCtx>(
    () => ({
      lang,
      t: (k) => dict[lang][k] ?? dict.zh[k] ?? k,
    }),
    [lang],
  )
  return <Ctx.Provider value={val}>{children}</Ctx.Provider>
}

export function useI18n(): I18nCtx {
  return useContext(Ctx)
}

export function formatMoney(cents: number, currency = 'CNY'): string {
  const sym = currency === 'CNY' ? '¥' : `${currency} `
  return `${sym}${(cents / 100).toFixed(2)}`
}
