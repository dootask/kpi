import React, { createContext, useContext } from 'react'

export type Lang = 'zh' | 'en'

const dict = {
  zh: {
    appTitle: '客户忠诚',
    tabOverview: '概览与报表',
    tabMembers: '会员与账本',
    tabCoupons: '券包与兑换',
    tabRules: '规则与权益',
    tabRisk: '风控与审批',
    btnEarn: '入账/冲正',
    btnNewMember: '新增会员',
    btnNewCoupon: '新建礼遇券',
    btnRedeem: '立即兑换',
    btnRevoke: '撤销',
    btnApprove: '审批通过',
    btnReject: '驳回',
    btnSubmitAdj: '发起人工补偿',
    btnFlagFraud: '标记刷分风险',
    btnNewRule: '新建积分规则',
    btnRunExpiry: '执行过期结算',
    btnExportCsv: '导出 CSV',
    btnImportCsv: 'CSV 导入',
    btnReset: '重置',
    btnSaveView: '保存视图',
    btnRefresh: '刷新',
    btnCancel: '取消',
    btnConfirm: '确认提交',
    btnPreview: '试算预览',
    kpiActiveMembers: '活跃会员',
    kpiLiability: '积分负债估算',
    kpiRedemptionRate: '积分兑换率',
    kpiRiskQueue: '待审与风控',
    allTiers: '全部等级',
    allStatuses: '全部状态',
    allStores: '全部门店',
    tierBronze: '青铜会员',
    tierSilver: '白银会员',
    tierGold: '黄金会员',
    tierPlatinum: '铂金会员',
    statusActive: '正常',
    statusFrozen: '已冻结',
    statusSuspended: '已停用',
    statusIssued: '可兑换',
    statusRevoked: '已撤销',
    statusExpired: '已过期',
    statusPending: '待审批',
    statusApproved: '已通过',
    statusRejected: '已驳回',
    statusOpen: '待复核',
    statusCleared: '已解除',
    statusConfirmedFraud: '确认刷分',
    placeholderMemberNo: '按授权会员号筛选（如 M-TH-000728）',
    placeholderPhone4: '手机号后 4 位',
    emptyMembers: '暂无符合条件的会员记录',
    emptyCoupons: '暂无优惠券记录',
    emptyLedger: '暂无积分流水',
    balanceConserved: '账本余额守恒已校验',
    ptsUnit: '分',
  },
  en: {
    appTitle: 'Customer Loyalty',
    tabOverview: 'Overview',
    tabMembers: 'Members & Ledger',
    tabCoupons: 'Coupons',
    tabRules: 'Rules & Benefits',
    tabRisk: 'Risk & Approvals',
    btnEarn: 'Earn / Reverse',
    btnNewMember: 'New Member',
    btnNewCoupon: 'New Coupon',
    btnRedeem: 'Redeem',
    btnRevoke: 'Revoke',
    btnApprove: 'Approve',
    btnReject: 'Reject',
    btnSubmitAdj: 'Request Adjustment',
    btnFlagFraud: 'Flag Fraud',
    btnNewRule: 'New Point Rule',
    btnRunExpiry: 'Run Expiry Job',
    btnExportCsv: 'Export CSV',
    btnImportCsv: 'CSV Import',
    btnReset: 'Reset',
    btnSaveView: 'Save View',
    btnRefresh: 'Refresh',
    btnCancel: 'Cancel',
    btnConfirm: 'Confirm',
    btnPreview: 'Preview',
    kpiActiveMembers: 'Active Members',
    kpiLiability: 'Point Liability Est.',
    kpiRedemptionRate: 'Redemption Rate',
    kpiRiskQueue: 'Approvals & Risk',
    allTiers: 'All Tiers',
    allStatuses: 'All Statuses',
    allStores: 'All Stores',
    tierBronze: 'Bronze',
    tierSilver: 'Silver',
    tierGold: 'Gold',
    tierPlatinum: 'Platinum',
    statusActive: 'Active',
    statusFrozen: 'Frozen',
    statusSuspended: 'Suspended',
    statusIssued: 'Active',
    statusRevoked: 'Revoked',
    statusExpired: 'Expired',
    statusPending: 'Pending',
    statusApproved: 'Approved',
    statusRejected: 'Rejected',
    statusOpen: 'Open',
    statusCleared: 'Cleared',
    statusConfirmedFraud: 'Confirmed Fraud',
    placeholderMemberNo: 'Filter by Member No (e.g. M-TH-000728)',
    placeholderPhone4: 'Last 4 digits',
    emptyMembers: 'No matching members found',
    emptyCoupons: 'No coupons available',
    emptyLedger: 'No ledger entries',
    balanceConserved: 'Ledger balance conservation verified',
    ptsUnit: 'pts',
  },
} as const

export type DictKey = keyof (typeof dict)['zh']

interface I18nCtx {
  lang: Lang
  t: (key: DictKey) => string
}

const I18nContext = createContext<I18nCtx>({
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
  const value: I18nCtx = {
    lang,
    t: (k) => dict[lang][k] ?? dict.zh[k],
  }
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nCtx {
  return useContext(I18nContext)
}
