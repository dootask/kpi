import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react'

export type Locale = 'zh' | 'en'

const ZH: Record<string, string> = {
  appTitle: '巡检维保',
  tabPoints: '点位总览',
  tabRecords: '巡检记录',
  tabTickets: '异常整改',
  tabSettings: '模板与设置',
  newPoint: '新建点位',
  newPointShort: '点位',
  newTemplate: '新建模板',
  newTemplateShort: '模板',
  printStickers: '批量打印贴纸',
  exportExcel: '导出 Excel',
  kpiPassRate: '巡检完好率',
  kpiPoints: '巡检点位',
  kpiOverdue: '超期漏检',
  kpiOpenTickets: '待整改异常',
  kpiTodayChecks: '今日已检',
  trendTitle: '近 7 天巡检与异常趋势',
  trendNormal: '正常',
  trendAbnormal: '异常',
  overdueAlertBanner: '当前有 {n} 个点位超期未检，请及时安排现场巡检',
  filterAllAreas: '全部区域',
  filterAllStatus: '全部状态',
  filterAllFreq: '全部频次',
  statusNormal: '正常',
  statusAbnormal: '异常',
  statusOverdue: '超期漏检',
  statusNever: '未巡检',
  freq_daily: '每日一次',
  freq_weekly: '每周一次',
  freq_monthly: '每月一次',
  ticket_pending: '待整改',
  ticket_in_progress: '整改中',
  ticket_pending_review: '待复检',
  ticket_closed: '已销项',
  severity_high: '高风险',
  severity_medium: '中风险',
  severity_low: '低风险',
  itemType_status: '正常/异常单选',
  itemType_number: '数值区间判异',
  itemType_checkbox: '勾选确认',
  itemType_text: '文本备注',
  searchPointsPlaceholder: '搜索点位名称、编号、区域或责任人...',
  searchRecordsPlaceholder: '搜索点位、巡检人或备注...',
  searchTicketsPlaceholder: '搜索工单号、点位或异常摘要...',
  noPoints: '暂无符合条件的巡检点位',
  noRecords: '暂无巡检打卡记录',
  noTickets: '暂无异常整改工单',
  scanNow: '扫码打卡',
  viewQr: '二维码',
  edit: '编辑',
  delete: '删除',
  cancel: '取消',
  save: '保存',
  confirm: '确认',
  close: '关闭',
  loading: '加载中...',
  saving: '保存中...',
  selectAll: '全选',
  selectedCount: '已选 {n} 个点位',
  publicScanOn: '免登扫码',
  publicScanOff: '仅内部扫码',
  verifyCodeOn: '含校验码',
  cooldownLabel: '冷却 {n}m',
  overdueHours: '超期 {n}h',
  lastChecked: '上次巡检',
  owner: '责任人',
  template: '检查模板',
  area: '所属区域',
  location: '安装位置',
  assetCode: '设备/点位编号',
  pointName: '点位名称',
  category: '设备分类',
  frequency: '巡检频次',
  cooldownMinutes: '防重复冷却（分钟）',
  verifyCode: '防伪校验码（可选）',
  publicScanEnabled: '开启免登录扫码打卡',
  activeStatus: '启用该点位',
  source_public_qr: '外部扫码',
  source_internal: '工作台内检',
  abnormalCountBadge: '{n} 项异常',
  allNormalBtn: '一键全部正常',
  submitScan: '提交巡检打卡',
  submitting: '提交中...',
  takePhoto: '拍摄 / 上传带水印现场照',
  watermarkHint: '照片将自动烧录点位、编号、时间与巡检人水印',
  photoRequiredHint: '存在异常项时必须上传至少 1 张现场照片',
  forceCameraHint: '该模板要求强制调用现场相机拍摄',
  verifyCodePlaceholder: '请输入设备贴纸上的防伪校验码',
  inspectorNamePlaceholder: '请输入您的姓名（将烧录至照片水印）',
  remarkPlaceholder: '补充现场情况说明（可选）',
  scanSuccessTitle: '巡检打卡成功',
  scanAbnormalTitle: '巡检已提交，已自动生成异常整改单',
  rectifyStart: '开始整改',
  rectifySubmit: '提交整改待复检',
  reviewApprove: '复检通过并销项',
  reviewReject: '退回重新整改',
  reopenTicket: '重新打开',
  createDooTaskTask: '一键创建维修任务',
  issuePhotosTitle: '异常现场照',
  rectifyPhotosTitle: '整改复检照',
  noPhotos: '暂无现场照片',
  rectifyNoteLabel: '整改处理说明',
  reviewNoteLabel: '复检确认意见',
  settingsAlertTitle: '告警与漏检预警设置',
  defaultAlertGroup: '默认异常/漏检告警群',
  pickGroup: '选择告警群聊',
  clearGroup: '清除群组',
  scanOverdueNow: '立即扫描漏检点位',
  sendTestAlert: '发送测试告警',
  templatesTitle: '检查表模板管理',
  copyScanLink: '复制扫码链接',
  downloadQrPng: '下载高清二维码',
  printThisSticker: 'A4 贴纸打印',
  regenerateToken: '重置二维码',
  prevReading: '上次读数',
  deltaLabel: '较上次',
  outOfRange: '超限异常',
  normalRange: '正常区间',
}

const EN: Record<string, string> = {
  appTitle: 'Inspect',
  tabPoints: 'Points',
  tabRecords: 'Records',
  tabTickets: 'Issues',
  tabSettings: 'Templates & Settings',
  newPoint: 'New Point',
  newPointShort: 'Point',
  newTemplate: 'New Template',
  newTemplateShort: 'Template',
  printStickers: 'Print A4 Labels',
  exportExcel: 'Export Excel',
  kpiPassRate: 'Pass Rate',
  kpiPoints: 'Active Points',
  kpiOverdue: 'Overdue',
  kpiOpenTickets: 'Open Issues',
  kpiTodayChecks: 'Today Checks',
  trendTitle: '7-Day Inspection & Issue Trend',
  trendNormal: 'Normal',
  trendAbnormal: 'Abnormal',
  overdueAlertBanner: '{n} inspection point(s) are overdue — action required',
  filterAllAreas: 'All Areas',
  filterAllStatus: 'All Statuses',
  filterAllFreq: 'All Frequencies',
  statusNormal: 'Normal',
  statusAbnormal: 'Abnormal',
  statusOverdue: 'Overdue',
  statusNever: 'Never Checked',
  freq_daily: 'Daily',
  freq_weekly: 'Weekly',
  freq_monthly: 'Monthly',
  ticket_pending: 'Pending',
  ticket_in_progress: 'In Progress',
  ticket_pending_review: 'Pending Review',
  ticket_closed: 'Closed',
  severity_high: 'High',
  severity_medium: 'Medium',
  severity_low: 'Low',
  itemType_status: 'Normal / Abnormal',
  itemType_number: 'Numeric Range',
  itemType_checkbox: 'Checkbox',
  itemType_text: 'Text Note',
  searchPointsPlaceholder: 'Search point name, code, area, or owner...',
  searchRecordsPlaceholder: 'Search point, inspector, or remark...',
  searchTicketsPlaceholder: 'Search ticket no, point, or summary...',
  noPoints: 'No inspection points found',
  noRecords: 'No inspection records found',
  noTickets: 'No abnormal tickets found',
  scanNow: 'Check In',
  viewQr: 'QR Code',
  edit: 'Edit',
  delete: 'Delete',
  cancel: 'Cancel',
  save: 'Save',
  confirm: 'Confirm',
  close: 'Close',
  loading: 'Loading...',
  saving: 'Saving...',
  selectAll: 'Select All',
  selectedCount: '{n} selected',
  publicScanOn: 'Public QR',
  publicScanOff: 'Internal Only',
  verifyCodeOn: 'Verify Code',
  cooldownLabel: 'Cooldown {n}m',
  overdueHours: 'Overdue {n}h',
  lastChecked: 'Last Checked',
  owner: 'Owner',
  template: 'Template',
  area: 'Area',
  location: 'Location',
  assetCode: 'Asset Code',
  pointName: 'Point Name',
  category: 'Category',
  frequency: 'Frequency',
  cooldownMinutes: 'Anti-duplicate Cooldown (min)',
  verifyCode: 'Verify Code (Optional)',
  publicScanEnabled: 'Enable Public No-Login QR Scan',
  activeStatus: 'Active',
  source_public_qr: 'Public QR',
  source_internal: 'Workspace',
  abnormalCountBadge: '{n} abnormal',
  allNormalBtn: 'Mark All Normal',
  submitScan: 'Submit Inspection',
  submitting: 'Submitting...',
  takePhoto: 'Capture / Upload Watermarked Photo',
  watermarkHint: 'Auto-burns point, code, timestamp & inspector watermark',
  photoRequiredHint: 'At least 1 on-site photo is required when abnormal',
  forceCameraHint: 'This template requires live camera capture',
  verifyCodePlaceholder: 'Enter verification code on the sticker',
  inspectorNamePlaceholder: 'Your name (burned into photo watermark)',
  remarkPlaceholder: 'Additional notes (optional)',
  scanSuccessTitle: 'Inspection Submitted',
  scanAbnormalTitle: 'Submitted & Abnormal Ticket Created',
  rectifyStart: 'Start Rectification',
  rectifySubmit: 'Submit for Review',
  reviewApprove: 'Approve & Close',
  reviewReject: 'Reject to Rework',
  reopenTicket: 'Reopen',
  createDooTaskTask: 'Create Repair Task',
  issuePhotosTitle: 'Issue Scene Photos',
  rectifyPhotosTitle: 'Rectification Photos',
  noPhotos: 'No photos attached',
  rectifyNoteLabel: 'Rectification Notes',
  reviewNoteLabel: 'Review Comment',
  settingsAlertTitle: 'Alert & Overdue Warning Settings',
  defaultAlertGroup: 'Default Alert Group',
  pickGroup: 'Pick Group Chat',
  clearGroup: 'Clear Group',
  scanOverdueNow: 'Scan Overdue Now',
  sendTestAlert: 'Send Test Alert',
  templatesTitle: 'Checklist Templates',
  copyScanLink: 'Copy Scan URL',
  downloadQrPng: 'Download QR PNG',
  printThisSticker: 'Print A4 Labels',
  regenerateToken: 'Regenerate QR',
  prevReading: 'Last',
  deltaLabel: 'Delta',
  outOfRange: 'Out of Range',
  normalRange: 'Normal Range',
}

export function normalizeLocale(raw?: string | null): Locale {
  if (!raw) return 'zh'
  const lower = raw.toLowerCase()
  return lower.startsWith('zh') ? 'zh' : 'en'
}

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  const qp = new URLSearchParams(window.location.search).get('lang')
  if (qp) return normalizeLocale(qp)
  return normalizeLocale(navigator.language)
}

let globalSetLocale: ((l: Locale) => void) | null = null

export function setAppLocale(locale: Locale): void {
  globalSetLocale?.(locale)
}

interface LocaleContextValue {
  locale: Locale
  t: (key: string, params?: Record<string, string | number>) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'zh',
  t: (k) => k,
})

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>(detectInitialLocale)

  useEffect(() => {
    globalSetLocale = setLocale
    return () => {
      if (globalSetLocale === setLocale) globalSetLocale = null
    }
  }, [])

  const t = useCallback(
    (key: string, params?: Record<string, string | number>): string => {
      const dict = locale === 'en' ? EN : ZH
      let text = dict[key] ?? ZH[key] ?? key
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          text = text.replaceAll(`{${k}}`, String(v))
        }
      }
      return text
    },
    [locale],
  )

  return (
    <LocaleContext.Provider value={{ locale, t }}>
      {children}
    </LocaleContext.Provider>
  )
}

export function useLocale(): LocaleContextValue {
  return useContext(LocaleContext)
}
